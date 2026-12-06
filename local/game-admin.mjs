import {codexFailure} from './codex-error.mjs';
import {projectPrompt} from './agent-prompt.mjs';
import path from 'node:path';
import {readFile,realpath,stat} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {runCodex} from './codex-model.mjs';

const schema=fileURLToPath(new URL('./game-admin-schema.json',import.meta.url));
const goal='找出这个游戏的管理后台入口。';

export function adminAddress(value){
  if(typeof value!=='string'||!value||value.length>2048||/[\s\\]/.test(value))return '';
  if(value.startsWith('/')&&!value.startsWith('//')&&value!=='/')return value;
  try{
    const url=new URL(value);
    if(['http:','https:'].includes(url.protocol)&&!url.username&&!url.password)return url.href;
  }catch{}
  return '';
}
async function evidence(root,file){
  if(typeof file!=='string'||path.isAbsolute(file)||file.split(/[\\/]/).some(s=>!s||s.startsWith('.')||/^(node_modules|vendor|secrets?|credentials?|backups?)$/i.test(s)))return '';
  const full=path.resolve(root,file);
  if(!full.startsWith(root+path.sep)||await realpath(full).catch(()=>null)!==full)return '';
  return (await stat(full)).isFile()?full:'';
}
export async function inspectGameAdmin(root){
  const job=runCodex(['exec','--ephemeral','--skip-git-repo-check','--sandbox','read-only','--output-schema',schema,'-C',root,'-'],{cwd:root,timeout:180000,maxBuffer:6*1024*1024},projectPrompt(root,goal));
  let result;
  try{result=JSON.parse((await job).stdout.trim())}catch(e){throw codexFailure(e,'Codex 暂未完成后台识别，可重新检测。')}
  const file=await evidence(root,result.source);
  let address=adminAddress(result.address);
  if(address&&(!file||(await stat(file)).size>2*1024*1024||!(await readFile(file,'utf8')).includes(result.address)))address='';
  return {address,at:new Date().toISOString()};
}

export function gameAdminStore(cache,inspect=inspectGameAdmin){
  const pending=new Map();
  const key=p=>'game-admin-'+p.id;
  function read(p){
    const saved=cache.read(key(p));
    return saved?.root===p.path?saved:{root:p.path,address:'',items:[],at:null,override:''};
  }
  function bind(p,value){
    const address=adminAddress(value);
    if(value!==''&&!address)throw Error('请输入后台的 HTTP(S) 地址或以 / 开头的游戏路由。');
    const record={...read(p),override:address};
    cache.write(key(p),record);
    return record;
  }
  async function detect(p){
    if(!pending.has(p.id)){
      pending.set(p.id,inspect(p.path).then(result=>{
        const record={...read(p),...result};
        cache.write(key(p),record);
        return record;
      }).finally(()=>pending.delete(p.id)));
    }
    return pending.get(p.id);
  }
  return {read,bind,detect};
}
