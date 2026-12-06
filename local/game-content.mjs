import {projectPrompt} from './agent-prompt.mjs';
import path from 'node:path';
import {lstat,readFile,realpath} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {runAgentTools} from './runtime-codex.mjs';
import {annotateAssetReferences} from './game-asset-references.mjs';
import {scanGameAssets} from './game-assets.mjs';

const text={type:'string'};
const array=items=>({type:'array',items});
const object=properties=>({type:'object',properties,required:Object.keys(properties),additionalProperties:false});
const idFor=value=>createHash('sha256').update(value).digest('hex');
const forbidden=/(?:^|\/)(?:\.|node_modules(?:\/|$)|vendor(?:\/|$)|tests?(?:\/|$)|测试|备份|credentials?|secrets?|private(?:\/|$)|accounts?(?:\/|$)|saves?(?:\/|$))/i;
const sourceExt=/\.(?:[cm]?[jt]sx?|json|md|html?|vue|tscn|tres|gd|cs|go|py|lua|ya?ml|csv|toml)$/i;
const safeRelative=s=>typeof s==='string'&&s.length<500&&!path.isAbsolute(s)&&!s.includes('\\')&&s.split('/').every(x=>x&&x!=='.'&&x!=='..')&&!forbidden.test(s);

async function sourceText(root,file){
  if(!safeRelative(file)||!sourceExt.test(file))throw Error('请选择当前项目内游戏实际使用的配置、源码或说明');
  const full=path.join(root,file);
  if(await realpath(full)!==full)throw Error('来源路径已变化');
  const st=await lstat(full);
  if(!st.isFile()||st.nlink!==1||st.size>5*1024*1024)throw Error('来源文件无法核验');
  return readFile(full,'utf8');
}

// Only follow a sibling directory explicitly joined to the entry file's own directory.
async function linkedAssets(root,{source,reference,subpath}){
  const body=await sourceText(root,source);
  if(!reference.startsWith('../')||!safeRelative(reference.slice(3))||(subpath&&!safeRelative(subpath)))throw Error('引用路径无效');
  const refs=[...body.matchAll(/(?:path\.(?:join|resolve))\(\s*__dirname\s*,\s*(["'])([^"'\r\n]+)\1\s*\)/g)].map(m=>m[2]);
  if(!refs.includes(reference))throw Error('入口文件没有该目录引用');
  const dir=path.resolve(root,path.dirname(source),reference,subpath);
  const parent=path.dirname(root);
  if(!dir.startsWith(parent+path.sep)||dir.startsWith(root+path.sep)||dir===root||await realpath(dir)!==dir)throw Error('素材目录无法核实');
  if(!(await lstat(dir)).isDirectory())throw Error('引用目标不是目录');
  return dir;
}

const scanTool={name:'inspect_game_assets',description:'扫描项目本身，以及从源码核实的共享素材目录，返回文件样例、数量和类型',inputSchema:object({
  links:array(object({source:text,reference:{...text,description:'源码引用的相邻目录原文'},subpath:{...text,description:'该引用下的素材子目录，可为空'}}))
})};
const submitTool={name:'organize_game_assets',description:'用中文按游戏用途整理实际文件和可核实的配置条目',inputSchema:object({
  groups:array(object({name:text,patterns:array({...text,description:'文件路径中的普通子串'})})),
  records:array(object({category:text,title:text,description:text,source:text,evidence:text}))
})};
const goal='把这款游戏的素材和配置按玩法整理到工作台素材库，标出用在哪里。';

export async function gameContent(root,run=runAgentTools){
  let inventory,result;
  const agentTask=await run({root,prompt:projectPrompt(root,goal),tools:[scanTool,submitTool],done:name=>name===submitTool.name,dispatch:async(name,args)=>{
    if(name===scanTool.name){
      const local=await scanGameAssets(root);
      const files=new Map(local.items.map(i=>[i.id,i]));
      let skipped=local.skipped;
      const sourceRoots=new Set([root]);
      for(const link of args.links.slice(0,10)){
        const dir=await linkedAssets(root,link);
        sourceRoots.add(await linkedAssets(root,{...link,subpath:''}));
        const linked=await scanGameAssets(dir);skipped+=linked.skipped;
        for(const item of linked.items){
          const relative=path.relative(root,path.join(dir,item.path)).split(path.sep).join('/');
          const id=idFor(relative);
          files.set(id,{...item,path:relative,id,linkedRoot:dir,linkedPath:item.path,readOnly:true});
        }
      }
      inventory={items:await annotateAssetReferences(root,[...files.values()],sourceRoots),referenceRoots:[...sourceRoots],skipped,at:local.at};
      const dirs=new Map();
      for(const item of inventory.items){
        const key=path.posix.dirname(item.path)+' · '+item.category;
        if(!dirs.has(key))dirs.set(key,{directory:key,count:0,examples:[]});
        const row=dirs.get(key);row.count++;if(row.examples.length<12)row.examples.push(path.posix.basename(item.path));
      }
      return {total:files.size,directories:[...dirs.values()].sort((a,b)=>b.count-a.count).slice(0,100)};
    }
    if(!inventory)throw Error('请先扫描实际素材');
    const groups=args.groups.slice(0,30).filter(g=>g.name.trim()&&g.patterns.length);
    const items=inventory.items.map(item=>{
      const file='/'+item.path.toLowerCase();
      const group=groups.find(g=>g.patterns.some(p=>p.trim()&&file.includes(p.toLowerCase())));
      return {...item,section:group?.name||item.category};
    });
    const sources=new Map(),ids=new Set();
    for(const rec of args.records.slice(0,100)){
      const {category,title,description,source,evidence}=rec;
      if(!category.trim()||!title.trim()||!evidence.trim())throw Error('内容条目缺少名称或依据');
      if(!sources.has(source))sources.set(source,await sourceText(root,source));
      const offset=sources.get(source).indexOf(evidence);
      if(offset<0)throw Error(source+' 中找不到「'+title+'」的原文，请修正依据');
      const recordId=idFor([source,category,title].join('\0'));
      if(ids.has(recordId))continue;ids.add(recordId);
      items.push({id:recordId,kind:'record',readOnly:true,path:source,title,description,section:category,
        line:sources.get(source).slice(0,offset).split('\n').length,evidence:evidence.slice(0,400)});
    }
    result={...inventory,items,contentVersion:2};
    return {items:items.length,sections:[...new Set(items.map(i=>i.section))]};
  }});
  return {...result,agentTask};
}
