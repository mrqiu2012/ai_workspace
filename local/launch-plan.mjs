import path from 'node:path';
import os from 'node:os';
import {createRequire} from 'node:module';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {readFile,readdir,realpath,stat,access} from 'node:fs/promises';
import {constants} from 'node:fs';
import {excerpt} from './project-info.mjs';

export const exec=promisify(execFile);
export const env={...process.env,PATH:[path.dirname(process.execPath),process.env.PATH,path.join(os.homedir(),'.local/bin'),path.join(os.homedir(),'bin'),'/opt/homebrew/bin','/usr/local/bin','/usr/bin','/usr/sbin'].filter(Boolean).join(path.delimiter)};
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
  // Only redirect a client when its own configuration documents the local API origin.
  const example=await excerpt(root,'.env.example');
  for(const service of services){
    const bindings=[...example.matchAll(/^(NEXT_PUBLIC_[A-Z0-9_]+)=["']?http:\/\/(?:localhost|127\.0\.0\.1):(\d+)[\/]?["']?[ \t]*\r?$/gm)]
      .filter(match=>Number(match[2])===service.port).map(match=>match[1]);
    if(bindings.length){service.alternatePort=true;service.clientOriginKeys=bindings}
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
// A PHP web server may expose only a verified web root below the project.
async function phpService(root,dir,args,port){
  const [serve,bind,flag,relative,router]=args;
  const address=/^(?:127\.0\.0\.1|localhost):(\{port\}|[1-9]\d{0,4})$/.exec(bind||'');
  if(serve!=='-S'||!address||flag!=='-t'||!relative||relative.startsWith('-')||args.length>5)
    throw Error('PHP 方案需要回环地址和项目的网页目录');
  if(address[1]!=='{port}'&&Number(address[1])!==port)throw Error('PHP 监听端口与方案不一致');
  const docRoot=await inside(root,path.relative(root,path.resolve(dir,relative)));
  if(docRoot===root||!(await stat(await inside(docRoot,'index.php'))).isFile())
    throw Error('未核实 PHP 网页目录及其入口文件');
  const launchArgs=['-S','127.0.0.1:{port}','-t',docRoot];
  if(router){
    const file=await inside(root,path.relative(root,path.resolve(dir,router)));
    if(!file.endsWith('.php')||!(await stat(file)).isFile())throw Error('PHP 路由文件无法核实');
    launchArgs.push(file);
  }
  return {cwd:path.relative(root,dir)||'.',exe:await executable('php'),args:launchArgs,port,label:'PHP 本地服务'};
}

export async function documentedPhpPlan(root){
  const doc=await excerpt(root,'README.md');
  const commands=[...doc.matchAll(/^\s*php[ \t]+-S[ \t]+(?:localhost|127\.0\.0\.1):\d{1,5}[ \t]+-t[ \t]+([\w./-]+)[ \t]*\r?$/gm)];
  const roots=[...new Set(commands.map(match=>match[1]))];
  if(roots.length!==1)return null;
  return [await phpService(root,root,['-S','127.0.0.1:{port}','-t',roots[0]],0)];
}
export async function validateServices(root,plan){
  if(!Array.isArray(plan.services)||!plan.services.length||plan.services.length>8)throw Error(String(plan.reason||'未找到可核验的本地网页入口').slice(0,400));
  const list=[];
  for(const s of plan.services){
    const dir=await inside(root,s.cwd||'.');
    let args=s.args,tool=s.command,explicitPython;
    const venvBins=[dir,root].flatMap(base=>['.venv','venv'].map(v=>path.join(base,v,process.platform==='win32'?'Scripts':'bin')));
    if(typeof tool==='string' && tool!==path.basename(tool)){
      const file=path.resolve(dir,tool),bin=path.dirname(file);
      const pythonName=path.basename(file,process.platform==='win32'?'.exe':'');
      if(venvBins.includes(bin) && ['python','python3'].includes(pythonName)){
        // A venv interpreter often links to the system Python. Spawn the venv path itself.
        await inside(root,bin);
        const config=await inside(root,path.join(bin,'..','pyvenv.cfg')).catch(()=>null);
        if(!config || !(await stat(config)).isFile())throw Error('未找到项目 Python 虚拟环境配置');
        if(!(await stat(file).catch(()=>null))?.isFile())throw Error('项目虚拟环境缺少 Python 解释器');
        await access(file,constants.X_OK);
        explicitPython=file;
        tool=pythonName;
      }
    }
    if(!Array.isArray(args)||!args.every(a=>typeof a==='string'&&a.length<300)||!Number.isInteger(s.port)||s.port<0||s.port>65535)throw Error('Agent 返回的启动参数不完整');
    if(['npm','pnpm','yarn'].includes(tool)){
      if((tool==='npm'&&args[0]==='start')||(tool!=='npm'&&/^(dev|start|serve)(:[\w-]+)?$/.test(args[0])))args=['run',...args];
      const extra=args.slice(2);
      if(extra[0]==='--')extra.shift();
      if(extra.some(a=>!['--host','--hostname','-H','--port','-p','--strictPort','127.0.0.1','localhost','{port}'].includes(a)&&!/^\d{1,5}$/.test(a)) || args[0]!=='run'|| !/^(dev|start|serve)(:[\w-]+)?$/.test(args[1])||!(await manifest(dir)).scripts?.[args[1]])throw Error('未找到项目声明的本地启动脚本');
    }else if(tool==='php'){
      list.push(await phpService(root,dir,args,s.port));
      continue;
    }else if(['node','python','python3'].includes(tool)){
      const pythonModule=tool!=='node' && args[0]==='-m' && ['uvicorn','flask','streamlit','http.server'].includes(args[1]);
      if(!pythonModule){
        if(!/^[\w./-]+\.(?:[mc]?js|py)$/.test(args[0]||''))throw Error('Agent 未返回项目内的启动文件');
        await inside(root,path.relative(root,path.resolve(dir,args[0])));
      }
    }else if(!['flask','uvicorn','streamlit'].includes(tool))throw Error('本机执行器尚未支持该启动工具：'+tool);
    const venv=['python','python3','flask','uvicorn','streamlit'].includes(tool)?venvBins:[];
    list.push({exe:explicitPython||(tool==='node'?process.execPath:await executable(tool,venv)),args,cwd:path.relative(root,dir)||'.',port:s.port,label:String(s.label||tool)});
  }
  return list;
}
export function executable(name,preferred=[]){
  return findExecutables(name,preferred,false);
}
export function codexExecutables(){
  return findExecutables('codex',[],true);
}
async function findExecutables(name,preferred,all){
  const dirs=[...preferred];
  if(name==='codex'){
    // Finder launches do not inherit the interactive shell's CLI installation paths.
    dirs.push(...(process.env.PATH||'').split(path.delimiter).filter(Boolean));
    dirs.push(path.join(process.env.CODEX_HOME||path.join(os.homedir(),'.codex'),'packages','standalone','current','bin'));
  }
  dirs.push(...env.PATH.split(path.delimiter));
  if(name==='codex'&&process.platform==='darwin'){
    for(const apps of [path.join(os.homedir(),'Applications'),'/Applications']){
      for(const app of ['Codex.app','ChatGPT.app']){
        const resources=path.join(apps,app,'Contents','Resources');
        dirs.push(path.join(resources,'codex-cli','bin'),resources);
      }
    }
  }
  if(process.env.NVM_BIN)dirs.push(process.env.NVM_BIN);
  if(name==='codex' && process.platform==='win32' && process.env.APPDATA)dirs.push(path.join(process.env.APPDATA,'npm'));
  if(['npm','pnpm','yarn','codex'].includes(name)){
    const versions=path.join(process.env.NVM_DIR||path.join(os.homedir(),'.nvm'),'versions','node');
    const installed=await readdir(versions).catch(()=>[]);
    dirs.push(...installed.filter(v=>/^v\d+\.\d+\.\d+$/.test(v))
      .sort((a,b)=>b.localeCompare(a,'en',{numeric:true})).map(v=>path.join(versions,v,'bin')));
  }
  const matches=new Map();
  for(const dir of new Set(dirs)){
    if(!path.isAbsolute(dir))continue;
    for(const suffix of process.platform==='win32'?['.exe','.cmd','']:['']){
      const file=path.join(dir,name+suffix);
      try{
        await access(file,constants.X_OK);
        if(!(await stat(file)).isFile())continue;
        if(!all)return file;
        const actual=await realpath(file);
        if(!matches.has(actual))matches.set(actual,file);
      }catch{}
    }
  }
  if(matches.size)return [...matches.values()];
  if(name==='codex')throw Error('工作台找不到 Codex CLI。请安装 Codex CLI，确认在终端运行 codex --version 能看到版本号，再重新打开工作台。');
  throw Error('找不到本机工具 '+name);
}
