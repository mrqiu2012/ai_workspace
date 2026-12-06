import path from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {lstat,readFile,realpath,rename,unlink,writeFile,chmod} from 'node:fs/promises';
import {parse,parseExpression} from '@babel/parser';
import {designGameEditor} from './game-editor-design.mjs';

const hash=text=>createHash('sha256').update(text).digest('hex');
const script=/\.(?:[cm]?[jt]sx?|html?|vue|svelte)$/i;
const textConfig=/\.(?:ya?ml|ini|toml|tres|tscn|cfg|xml)$/i;
const native=/\.(?:py|gd|lua|cs|cpp|cc|h|hpp|java|rs)$/i;
const segments=pointer=>pointer===''?[]:pointer.startsWith('/')?pointer.slice(1).split('/').map(k=>k.replace(/~1/g,'/').replace(/~0/g,'~')):null;
const keyOf=node=>node?.name??node?.value;
function entries(node){
  if(node?.type==='ArrayExpression')return node.elements.map((v,i)=>[String(i),v]);
  if(node?.type==='ObjectExpression')return node.properties.filter(p=>p.type==='ObjectProperty'&&!p.computed).map(p=>[String(keyOf(p.key)),p.value]);
  return [];
}
function lookup(node,parts){
  if(!parts)return;
  for(const key of parts)node=entries(node).find(([k])=>k===key)?.[1];
  return node;
}
function literal(node){
  if(['StringLiteral','NumericLiteral','BooleanLiteral'].includes(node?.type))return node.value;
  if(node?.type==='ArrayExpression'&&node.elements.length<=32&&node.elements.every(e=>e?.type==='StringLiteral'))return node.elements.map(e=>e.value);
  if(node?.type==='UnaryExpression'&&node.operator==='-'&&node.argument.type==='NumericLiteral')return -node.argument.value;
}
function addSymbol(map,key,node){
  if(key&&node)map.set(key,map.has(key)?null:node);
}
function scriptSymbols(ast,table){
  function walk(node){
    if(!node||typeof node!=='object')return;
    if(node.type==='VariableDeclarator')addSymbol(table,node.id.name,node.init);
    if(node.type==='ExportDefaultDeclaration'){
      const definition=node.declaration;
      addSymbol(table,'export default',definition);
      const method=definition.properties?.find(p=>keyOf(p.key)==='data');
      const body=method?.body||method?.value?.body;
      for(const stmt of body?.body||[]){
        if(stmt.type==='ReturnStatement'&&stmt.argument?.type==='ObjectExpression')addSymbol(table,'data()',stmt.argument);
      }
    }
    if(node.type==='AssignmentExpression'&&node.left?.object?.name==='module'&&node.left.property?.name==='exports')addSymbol(table,'module.exports',node.right);
    // Data tables can contain hundreds of thousands of literals. Their members are resolved by pointer later.
    if(node.type==='ArrayExpression'||node.type==='ObjectExpression')return;
    for(const child of Object.values(node))if(Array.isArray(child))child.forEach(walk);else if(child?.type)walk(child);
  }
  walk(ast);
}
function symbols(source,text){
  const table=new Map();
  if(/\.json$/i.test(source)){JSON.parse(text);table.set('$',parseExpression(text));return table}
  if(textConfig.test(source))return table;
  if(native.test(source)){
    // Recognize only an entire scalar declaration, never an expression containing the same numeral.
    const pattern=/^[\t ]*(?:(?:pub |export |public |private |static |readonly |const |local |let |var |final |int |float |double |long |decimal )*?)([A-Za-z_]\w*)\s*(?::\s*[\w.]+)?\s*:?=\s*(-?\d+(?:\.\d+)?)(?=[fFdD]?\s*;?[\t ]*(?:(?:\/\/|#|--)[^\n]*)?$)/gm;
    for(const m of text.matchAll(pattern)){
      const start=m.index+m[0].length-m[2].length;
      addSymbol(table,m[1],{type:'NumericLiteral',value:Number(m[2]),start,end:start+m[2].length});
    }
    return table;
  }
  const parseScript=(code,offset)=>scriptSymbols(parse(code,{sourceType:'unambiguous',startIndex:offset,plugins:['jsx','typescript']}),table);
  if(/\.(?:html?|vue|svelte)$/i.test(source)){
    for(const m of text.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script\s*>/gi)){
      try{parseScript(m[1],m.index+m[0].indexOf('>')+1)}catch{/* e.g. an inline JSON or shader script */}
    }
  }else parseScript(text,0);
  return table;
}
// Match an exact, unique piece of game configuration. Only the numeric token is writable.
function anchoredNumber(text,template){
  const parts=template.split('{{value}}');
  if(parts.length!==2||!parts[0].trim()||template.length>300||template.includes('\n'))return;
  const escape=s=>s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
  const pattern=new RegExp(escape(parts[0])+'(-?(?:0|[1-9]\\d*)(?:\\.\\d+)?)(?![.\\d\\w])'+escape(parts[1]),'g');
  const first=pattern.exec(text);
  if(!first||pattern.exec(text))return;
  const start=first.index+parts[0].length;
  return {type:'NumericLiteral',value:Number(first[1]),start,end:start+first[1].length};
}
async function loadSource(root,source){
  if(typeof source!=='string'||!(script.test(source)||native.test(source)||textConfig.test(source)||/\.json$/i.test(source))||
    path.isAbsolute(source)||source.split(/[\\/]/).some(p=>!p||p.startsWith('.')||/^(node_modules|vendor|secrets?|credentials?|backups?|saves?|profiles?)$/i.test(p))||
    /(?:package(?:-lock)?|tsconfig|credentials?|secrets?)\.json$/i.test(source))throw Error('不是可管理的游戏数据文件。');
  const file=path.resolve(root,source);
  if(!file.startsWith(root+path.sep)||await realpath(file)!==file)throw Error('游戏配置路径已变化。');
  const info=await lstat(file);
  if(!info.isFile()||info.nlink!==1||info.size>8*1024*1024)throw Error('游戏配置文件不可编辑。');
  const text=await readFile(file,'utf8');
  return {file,info,text,revision:hash(text),symbols:symbols(source,text)};
}
function form(group,gid,doc){
  const defs=group.fields.slice(0,32),parts=segments(group.records),many=parts?.at(-1)==='*';
  const constants=group.symbol==='$constants';
  const root=doc.symbols.get(group.symbol);
  const base=lookup(root,many?parts.slice(0,-1):parts);
  const rows=[];
  for(const [key,node] of many?entries(base):[['',base]]){
    const fields=[];
    for(const [i,f] of defs.entries()){
      const parts=segments(f.path);
      const valueNode=group.symbol==='$literals'?anchoredNumber(doc.text,f.path):constants&&parts?.length===1?doc.symbols.get(parts[0]):lookup(node,parts);
      const value=literal(valueNode);
      if(value===undefined||!f.label||!Number.isFinite(value)&&typeof value==='number')continue;
      const options=(f.options||[]).filter(v=>typeof v==='string');
      if(Array.isArray(value)&&(!options.length||value.some(v=>!options.includes(v))))continue;
      fields.push({id:String(i),label:f.label,value,unit:f.unit,min:f.min,max:f.max,options:Array.isArray(value)||options.includes(value)?options:[],start:valueNode.start,end:valueNode.end});
    }
    if(fields.length){
      const name=literal(lookup(node,[group.nameField||'name']));
      rows.push({id:key,name:String(name||key||group.title),fields});
    }
  }
  return {id:gid,schema:hash(JSON.stringify(group)),title:group.title,effect:group.effect,source:group.source,revision:doc.revision,rows};
}
export async function renderGameForms(root,groups){
  const docs=new Map(),forms=[];
  for(const [i,group] of groups.slice(0,10).entries()){
    try{
      if(!docs.has(group.source))docs.set(group.source,loadSource(root,group.source));
      const view=form(group,String(i),await docs.get(group.source));
      if(view.rows.length)forms.push({...view,rows:view.rows.map(r=>({...r,fields:r.fields.map(({start,end,...field})=>field)}))});
    }catch{/* Unresolvable bindings must never appear as working controls. */}
  }
  return forms;
}
function replacement(f,value){
  if(Array.isArray(f.value)&&(!Array.isArray(value)||!value.length||value.length>f.options.length||new Set(value).size!==value.length||value.some(v=>!f.options.includes(v))))throw Error(f.label+' 的选项无效。');
  if(typeof value!==typeof f.value)throw Error(f.label+' 的值类型不匹配。');
  if(typeof value==='number'&&(!Number.isFinite(value)||(f.min!=null&&value<f.min)||(f.max!=null&&value>f.max)))throw Error(f.label+' 超出允许范围。');
  if(typeof value==='string'&&(value.length>1024||(f.options.length&&!f.options.includes(value))))throw Error(f.label+' 的选项无效或过长。');
  return JSON.stringify(value).replace(/</g,'\\u003c').replace(/\u2028/g,'\\u2028').replace(/\u2029/g,'\\u2029');
}
export async function saveGameRecord(root,groups,input){
  const group=groups.find((_,i)=>String(i)===input.group);
  if(!group||!Array.isArray(input.changes)||!input.changes.length)throw Error('请选择有效的设置项。');
  const doc=await loadSource(root,group.source);
  if(doc.revision!==input.revision)throw Error('游戏配置已变化，请刷新后再保存。');
  const row=form(group,input.group,doc).rows.find(r=>r.id===input.row);
  if(!row)throw Error('游戏记录已变化。');
  const edits=input.changes.map(c=>{
    const field=row.fields.find(f=>f.id===c.id);
    if(!field)throw Error('字段已变化。');
    const encoded=replacement(field,c.value);
    return {...field,text:c.value===field.value?doc.text.slice(field.start,field.end):encoded,next:c.value};
  }).sort((a,b)=>b.start-a.start);
  let text=doc.text,previous=text.length;
  for(const edit of edits){
    if(edit.end>previous)throw Error('字段重复或重叠。');
    text=text.slice(0,edit.start)+edit.text+text.slice(edit.end);previous=edit.start;
  }
  const verify=contents=>{
    const verified=form(group,input.group,{...doc,text:contents,symbols:symbols(group.source,contents)}).rows.find(r=>r.id===input.row);
    if(edits.some(e=>JSON.stringify(verified?.fields.find(f=>f.id===e.id)?.value)!==JSON.stringify(e.next)))throw Error('保存内容未通过回读核验。');
  };
  verify(text);
  if(text!==doc.text){
    const tmp=doc.file+'.'+randomUUID()+'.tmp';
    try{
      await writeFile(tmp,text,{flag:'wx',mode:doc.info.mode});await chmod(tmp,doc.info.mode&0o777);
      if(await realpath(doc.file)!==doc.file||hash(await readFile(doc.file))!==doc.revision)throw Error('游戏配置已变化，请刷新后再保存。');
      await rename(tmp,doc.file);
      verify(await readFile(doc.file,'utf8'));
    }finally{await unlink(tmp).catch(e=>{if(e.code!=='ENOENT')throw e})}
  }
  return {saved:edits.length,effect:group.effect};
}

export function gameEditorStore(cache){
  const pending=new Map();
  const key=p=>'game-editor-'+p.id;
  function saved(p){
    const record=cache.read(key(p));
    return record?.root===p.path&&record.version===1?record:null;
  }
  async function load(p,refresh=false){
    if(pending.has(p.id))return pending.get(p.id);
    const job=(async()=>{
      const old=saved(p);
      if(!refresh&&old){
        const forms=await renderGameForms(p.path,old.groups);
        if(forms.length)return {forms};
      }
      let hint='';
      for(let attempt=0;attempt<2;attempt++){
        const groups=await designGameEditor(p.path,hint);
        const forms=await renderGameForms(p.path,groups);
        if(forms.length){
          cache.write(key(p),{root:p.path,version:1,groups});
          return {forms};
        }
        hint=JSON.stringify(groups.map(g=>[g.source,g.symbol,g.records])).slice(0,1500)||'尝试从入口追踪其他数据文件或命名数值常量。';
      }
      throw Error('没有找到当前游戏实际读取且可保存的设置。');
    })().finally(()=>pending.delete(p.id));
    pending.set(p.id,job);return job;
  }
  async function save(p,input){
    const record=saved(p);
    if(!record||pending.has(p.id))throw Error('后台配置正在更新，请刷新后再保存。');
    const group=record.groups.find((_,i)=>String(i)===input.group);
    if(!group||input.schema!==hash(JSON.stringify(group)))throw Error('表单已更新，请刷新后再保存。');
    return saveGameRecord(p.path,record.groups,input);
  }
  return {load,save};
}
