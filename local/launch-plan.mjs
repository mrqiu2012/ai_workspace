import path from 'node:path';
import os from 'node:os';
import {createRequire} from 'node:module';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {readFile,readdir,realpath,stat,access} from 'node:fs/promises';
import {constants} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {excerpt} from './project-info.mjs';

export const exec=promisify(execFile);
export const env={...process.env,PATH:[path.dirname(process.execPath),process.env.PATH,path.join(os.homedir(),'.local/bin'),'/opt/homebrew/bin','/usr/local/bin','/usr/bin','/usr/sbin'].filter(Boolean).join(path.delimiter)};
export async function inside(root,relative){
  const actual=await realpath(path.resolve(root,relative));
  if(actual!==root && !actual.startsWith(root+path.sep))throw Error('路径已超出项目目录');
  return actual;
}
const manifest=async dir=>JSON.parse(await readFile(path.join(dir,'package.json'),'utf8'));
export async function packages(root){
  const main=await manifest(root).catch(()=>null);
  if(!main)return [];
  const result=[{cwd:'.',pkg:main}];
  const patterns=main.workspaces?.packages??main.workspaces;
  for(const pattern of Array.isArray(patterns)?patterns:[]){
    if(!/^[\w@./-]+(?:\/\*)?$/.test(pattern))continue;
    const glob=pattern.endsWith('/*');
    const base=await inside(root,glob?pattern.slice(0,-2):pattern).catch(()=>null);
    if(!base)continue;
    const dirs=glob?(await readdir(base,{withFileTypes:true})).filter(d=>d.isDirectory()).map(d=>path.join(base,d.name)):[base];
    for(const dir of dirs){const pkg=await manifest(dir).catch(()=>null);if(pkg)result.push({cwd:path.relative(root,dir)||'.',pkg});}
  }
  return result;
}
export async function nextPlan(root,items){
  const frontends=items.filter(({pkg})=>/^next dev(?:\s|$)/.test(pkg.scripts?.dev||''));
  if(frontends.length!==1)return null;
  const {cwd}=frontends[0],require=createRequire(path.join(root,cwd,'package.json'));
  let binary;try{binary=require.resolve('next/dist/bin/next')}catch{throw Error('已识别 Next.js 网页，但项目缺少 next 依赖')}
  const services=[];
  const readme=await excerpt(root,'README.md');
  for(const item of items){
    const entry=item.pkg.scripts?.dev?.match(/^node (?:--watch )?([\w./-]+\.(?:c?js|mjs))$/)?.[1];
    if(!entry || !item.pkg.name || !Object.entries(items[0].pkg.scripts||{}).some(([key,cmd])=>cmd.includes('--workspace '+item.pkg.name)&&readme.includes('npm run '+key)))continue;
    const source=await excerpt(path.join(root,item.cwd),entry);
    const port=Number(source.match(/process\.env\.PORT\s*(?:\?\?|\|\|)\s*(\d+)/)?.[1]);
    if(port>0 && port<=65535)services.push({cwd:item.cwd,exe:process.execPath,args:[await inside(root,path.join(item.cwd,entry))],port,label:item.pkg.name});
  }
  services.push({cwd,exe:process.execPath,args:[binary,'dev','--hostname','127.0.0.1','--port','{port}'],port:0,label:'Next.js 网页'});
  return services;
}
// Accept only a directly executable launcher documented in a local startup section.
export async function documentedPlan(root){
  if(process.platform==='win32')return null;
  const doc=await excerpt(root,'README.md');
  const headings=[...doc.matchAll(/^(#{1,6})[ \t]+(.+)$/gm)];
  for(const [index,h] of headings.entries()){
    if(!/^(?:本地启动|启动|本地运行|Local development|Getting started|Quick start|Running locally)\s*$/i.test(h[2].trim()))continue;
    const end=headings.slice(index+1).find(n=>n[1].length<=h[1].length)?.index;
    const section=doc.slice(h.index,end);
    const blocks=[...section.matchAll(/^```(?:sh|bash|shell|zsh)?[ \t]*\r?\n([\s\S]*?)^```/gm)];
    const entries=blocks.flatMap(b=>[...b[1].matchAll(/^[ \t]*(\.\/(?:[\w.-]+\/)*[\w.-]+\.sh)[ \t]+(serve|start)(?:[ \t]+--port[ \t]+(\d{1,5}))?[ \t]*\r?$/gm)]);
    const urls=[...section.matchAll(/http:\/\/(?:127\.0\.0\.1|localhost):(\d{1,5})(?=[\s/`。，)]|$)/gi)];
    if(entries.length!==1 || !urls.length)continue;
    const [,script,verb,explicit]=entries[0];
    const port=Number(explicit||urls[0][1]);
    if(!port||port>65535||urls.some(u=>Number(u[1])!==port)||script.split('/').includes('..'))continue;
    const exe=await inside(root,script).catch(()=>null);
    if(!exe||!(await stat(exe)).isFile())continue;
    try{await access(exe,constants.X_OK)}catch{continue}
    const configurable=Boolean(explicit)||section.includes(verb+' --port ');
    return [{cwd:'.',exe,args:configurable?[verb,'--port','{port}']:[verb],port,alternatePort:configurable,label:script+' '+verb}];
  }
  return null;
}
export const plannerPrompt='只读分析当前项目的 README、启动脚本、工作区和可用工具，规划本地 Web 服务的启动顺序。不要执行启动、安装、部署、读取密钥或改变文件。只返回 JSON 对象，services 数组每项含 cwd（相对目录）、command、args（字符串数组）、port（本地监听端口）、label。最后一个是浏览器入口；port 填实际端口整数，仅在能用 PORT 环境变量或参数中的 {port} 指定端口时填 0。使用回环地址。包管理器的 args 使用 ["run","dev"] 或项目声明的 start、serve 等本地脚本及必要端口参数；没有必要时不用附加参数。也可用 node 的本地入口、python 的本地服务入口、flask、uvicorn、streamlit。无法启动时返回空数组和中文 reason。';
export async function agentPlan(root,lastFailure){
  const instruction=lastFailure?plannerPrompt+' 上次本地启动未完成。根据以下执行结果重新检查端口、目录、脚本与本机依赖：'+String(lastFailure).slice(0,400):plannerPrompt;
  const bin=await executable('codex').catch(()=>{throw Error('当前项目需要本机 Codex 分析启动方式，请安装或配置 Codex 后重试')});
  let stdout;
  try{
    const schema=fileURLToPath(new URL('./launch-schema.json',import.meta.url));
    const result=exec(bin,['exec','--ephemeral','--skip-git-repo-check','--sandbox','read-only','--output-schema',schema,'-C',root,instruction],{cwd:root,env,timeout:180000,maxBuffer:4*1024*1024});
    result.child.stdin.end();
    ({stdout}=await result);
  }catch(err){throw Error(err.killed?'Codex 分析超时，请重试':'本机 Codex 未完成分析，请检查登录和连接后重试')}
  const plan=JSON.parse(stdout.trim().replace(/^```(?:json)?\s*|\s*```$/g,''));
  if(!Array.isArray(plan.services)||!plan.services.length||plan.services.length>8)throw Error(String(plan.reason||'未找到可核验的本地网页入口').slice(0,400));
  const list=[];
  for(const s of plan.services){
    const dir=await inside(root,s.cwd||'.');
    let args=s.args;const tool=s.command;
    if(!Array.isArray(args)||!args.every(a=>typeof a==='string'&&a.length<300)||!Number.isInteger(s.port)||s.port<0||s.port>65535)throw Error('Agent 返回的启动参数不完整');
    if(['npm','pnpm','yarn'].includes(tool)){
      if((tool==='npm'&&args[0]==='start')||(tool!=='npm'&&/^(dev|start|serve)(:[\w-]+)?$/.test(args[0])))args=['run',...args];
      const extra=args.slice(2);
      if(extra[0]==='--')extra.shift();
      if(extra.some(a=>!['--host','--hostname','-H','--port','-p','127.0.0.1','localhost','{port}'].includes(a)&&!/^\d{1,5}$/.test(a)) || args[0]!=='run'|| !/^(dev|start|serve)(:[\w-]+)?$/.test(args[1])||!(await manifest(dir)).scripts?.[args[1]])throw Error('未找到项目声明的本地启动脚本');
    }else if(['node','python','python3'].includes(tool)){
      const pythonModule=tool!=='node' && args[0]==='-m' && ['uvicorn','flask','streamlit','http.server'].includes(args[1]);
      if(!pythonModule){
        if(!/^[\w./-]+\.(?:[mc]?js|py)$/.test(args[0]||''))throw Error('Agent 未返回项目内的启动文件');
        await inside(root,path.relative(root,path.resolve(dir,args[0])));
      }
    }else if(!['flask','uvicorn','streamlit'].includes(tool))throw Error('本机执行器尚未支持该启动工具：'+tool);
    const venv=['python','python3','flask','uvicorn','streamlit'].includes(tool)?[dir,root].flatMap(base=>['.venv','venv'].map(v=>path.join(base,v,process.platform==='win32'?'Scripts':'bin'))):[];
    list.push({exe:tool==='node'?process.execPath:await executable(tool,venv),args,cwd:path.relative(root,dir)||'.',port:s.port,label:String(s.label||tool)});
  }
  return list;
}
export async function executable(name,preferred=[]){
  const dirs=[...preferred,...env.PATH.split(path.delimiter)];
  if(process.env.NVM_BIN)dirs.push(process.env.NVM_BIN);
  for(const dir of dirs){
    for(const suffix of process.platform==='win32'?['.exe','.cmd','']:['']){
      const file=path.join(dir,name+suffix);
      try{await access(file,constants.X_OK);if((await stat(file)).isFile())return file}catch{}
    }
  }
  throw Error('找不到本机工具 '+name);
}
