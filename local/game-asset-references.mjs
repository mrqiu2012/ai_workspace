import path from 'node:path';
import {readdir,lstat,readFile,realpath} from 'node:fs/promises';
import {parse} from '@babel/parser';

const sourceFile=/\.(?:[cm]?[jt]sx?|html?|css|vue|svelte|json|tmj|tmx|tsx|ldtk|atlas|tscn|tres|gd|cs|lua|py|ya?ml|xml|prefab|unity|asset|shader)$/i;
const ignored=/^(?:node_modules|vendor|build|dist|out|coverage|docs?|tests?|__tests__|fixtures?|backups?|library|temp|obj|\.git|测试.*|备份.*)$/i;
const script=/\.(?:[cm]?[jt]sx?)$/i;

function literals(file,body,visit){
  if(script.test(file)){
    try{
      const ast=parse(body,{sourceType:'unambiguous',plugins:['jsx','typescript'],tokens:true});
      for(const [index,token] of ast.tokens.entries()){
        const template=token.type.label==='template';
        if(!template&&token.type.label!=='string')continue;
        const previous=ast.tokens[index-1],next=ast.tokens[index+1];
        const composed=template?(previous?.type.label!=='`'||next?.type.label!=='`'||ast.tokens[index-2]?.value==='+'||ast.tokens[index+2]?.value==='+')
          :(previous?.value==='+'||next?.value==='+');
        visit(token.value,token.loc.start.line,composed);
      }
      return true;
    }catch{return false}
  }
  // Keep line numbers while discarding XML and stylesheet comments.
  const clean=body.replace(/<!--[\s\S]*?-->|\/\*[\s\S]*?\*\//g,s=>s.replace(/[^\n]/g,' '));
  let n=0;
  for(const line of clean.split('\n')){
    n++;
    if(/^\s*(?:\/\/|#|--)/.test(line))continue;
    for(const m of line.matchAll(/"([^"\n]*)"|'([^'\n]*)'|url\(\s*([^'"()\s]+)\s*\)/g))visit(m[1]??m[2]??m[3],n);
  }
  return true;
}

// Map concrete source references to exact asset paths. Bare identifiers can indicate
// runtime composition, but cannot by themselves establish a file reference.
export async function annotateAssetReferences(root,items,sourceRoots=[root]){
  const byPath=new Map(),byStem=new Map(),matches=new Map();
  for(const item of items){
    if(item.kind==='record')continue;
    byPath.set(path.resolve(root,item.path),item);
    const stem=path.parse(item.path).name;
    if(!byStem.has(stem))byStem.set(stem,[]);
    byStem.get(stem).push(item);
  }
  let partial=false,files=0,bytes=0;
  const seen=new Set();
  function add(item,status,source,line){
    const old=matches.get(item.id);
    if(old?.status==='used'&&status!=='used')return;
    const ref=old?.status===status?old:{status,sources:[]};
    if(ref.sources.length<4&&!ref.sources.some(s=>s.path===source&&s.line===line))ref.sources.push({path:source,line});
    matches.set(item.id,ref);
  }
  async function walk(dir,base){
    if(seen.has(dir))return;
    seen.add(dir);
    let entries;
    try{entries=await readdir(dir,{withFileTypes:true})}catch{partial=true;return}
    for(const entry of entries){
      if(entry.name.startsWith('.')||entry.isSymbolicLink()||ignored.test(entry.name))continue;
      const file=path.join(dir,entry.name);
      if(entry.isDirectory()){await walk(file,base);continue}
      if(!entry.isFile()||!sourceFile.test(file)||/(?:\.min\.[cm]?js|\.map|lock\.json|(?:测试|校验)\.[cm]?js|\.(test|spec)\.[jt]sx?)$/i.test(file))continue;
      if(files>=6000||bytes>=64*1024*1024){partial=true;return}
      try{
        const st=await lstat(file);
        if(st.size>3*1024*1024||!st.isFile()||await realpath(file)!==file){partial=true;continue}
        files++;bytes+=st.size;
        const source=path.relative(root,file);
        const complete=literals(file,await readFile(file,'utf8'),(literal,line,composed=false)=>{
          if(typeof literal!=='string'||!literal||literal.length>600||literal.includes('\n')||literal.includes('${')||/^(?:https?:|data:|\/\/)/i.test(literal))return;
          const token=literal.split(/[?#]/,1)[0];
          if(!token)return;
          if(byStem.has(token))for(const item of byStem.get(token))add(item,'possible',source,line);
          const local=token.replace(/^(?:res:\/\/|\/)/,'');
          const candidates=new Set();
          if(local===token)candidates.add(path.resolve(dir,local));
          if(!local.startsWith('.')){
            candidates.add(path.resolve(base,local));
            candidates.add(path.resolve(base,'public',local));
          }
          const targets=[...candidates].filter(f=>f!==file&&byPath.has(f));
          for(const target of targets)add(byPath.get(target),targets.length===1&&!composed?'used':'possible',source,line);
        });
        if(!complete)partial=true;
      }catch{partial=true}
    }
  }
  for(const base of new Set(sourceRoots)){
    if((base!==root&&!base.startsWith(path.dirname(root)+path.sep))||await realpath(base).catch(()=>null)!==base){partial=true;continue}
    await walk(base,base);
  }
  return items.map(item=>item.kind==='record'?item:{...item,reference:matches.get(item.id)||{status:partial?'unknown':'not-found',sources:[]}});
}
