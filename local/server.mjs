import http from 'node:http';
import {detectAddresses,verifiedAddresses,withDetected} from './address-agent.mjs';
import {commitPlan,commitVersion} from './git-commit.mjs';
import { fork, spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { realpath, stat } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { discover, inspect } from './discovery.mjs';
import { chooseDirectory } from './choose-directory.mjs';
import { findEpisodeCovers, serveCover } from './episode-covers.mjs';
import { projectIcon } from './project-icon.mjs';
import { publicFiles } from './web.mjs';

import {packages,nextPlan,documentedPlan,agentPlan,plannerPrompt} from './launch-plan.mjs';
import {details,initRepository,gitInfo,disk,cleanPlan,clean,review,prune,deliver,delivery} from './project-detail.mjs';
const pendingStarts=new Map(), operations=new Set();
const here = path.dirname(fileURLToPath(import.meta.url));
const ui = await realpath(process.env.WORKBENCH_UI || path.join(here, '../dist/client'));
const index = readFileSync(path.join(ui,'index.html'),'utf8').replace('</head>','<meta name="workbench-local" content="1"></head>');
const userData = process.env.WORKBENCH_DATA || path.join(os.homedir(), '.project-workbench');
mkdirSync(userData, {recursive:true,mode:0o700});
const db = path.join(userData, 'state.json');
const state = existsSync(db) ? JSON.parse(readFileSync(db,'utf8')) : {roots:[], history:[]};
const detecting=new Map();
const addressFile=id=>path.join(userData,'addresses-'+id+'.json');
async function detected(p){
  try{
    const saved=JSON.parse(readFileSync(addressFile(p.id),'utf8'));
    const addresses=await verifiedAddresses(p.path,saved.addresses);
    return {at:saved.at,addresses};
  }catch{return null}
}
function detect(p){
  if(!detecting.has(p.id)){
    const job=detectAddresses(p.path).then(async result=>{
      const basic=await delivery(p.path);
      const file=addressFile(p.id),tmp=file+'.'+randomUUID()+'.tmp';
      writeFileSync(tmp,JSON.stringify(result),{mode:0o600});renameSync(tmp,file);
      return {server:withDetected(basic.server,result.addresses),detection:result};
    }).finally(()=>detecting.delete(p.id));
    detecting.set(p.id,job);
  }
  return detecting.get(p.id);
}
function save() {
  const temp = db + '.' + process.pid + '.tmp';
  writeFileSync(temp, JSON.stringify(state), {mode:0o600});
  renameSync(temp, db);
}
let catalog, scanning;
let icons=new Map(), episodeCovers=new Map();
async function scan() {
  if (!scanning) scanning = discover([...state.roots]).then(async value => {
    const images=new Map();
    for(const project of value.projects){
      const icon=project.type==='自媒体'?null:await projectIcon(project);
      project.iconUrl=icon?'/project-icons/'+icon.key:null;
      if(icon)images.set(icon.key,icon);
    }
    episodeCovers=await findEpisodeCovers(value.projects);
    icons=images;
    catalog=value;
    return value;
  }).finally(()=>{scanning=null;});
  return scanning;
}
const running = new Map();
const instructions = {
  deliver:'复查项目交付入口并执行所选脚本，记录退出状态。',
  start:'在已登记项目目录内复查运行入口，启动独立本地服务，通过子进程监听地址和 HTTP 回读核验。',
  stop:'核对登记的项目和本次启动句柄，只停止该子进程，回读监听地址并记录结果。'
};
function record(project, action, data) {
  const item={id:randomUUID(),project:project.id,action,prompt:instructions[action],at:new Date().toISOString(),...data};
  if(action==='start'||action==='stop'){
    const file=runtimeFile(project),tmp=file+'.'+randomUUID()+'.tmp';
    writeFileSync(tmp,JSON.stringify([item,...storedRuntime(project)].slice(0,12)),{mode:0o600});renameSync(tmp,file);
    return;
  }
  state.history.unshift(item);
  state.history.length = Math.min(state.history.length, 150);
  save();
}
const runtimeFile=project=>path.join(userData,'runtime-'+project.id+'.json');
function storedRuntime(project){
  const file=runtimeFile(project);
  return existsSync(file)?JSON.parse(readFileSync(file,'utf8')):[];
}
function runtime(project) {
  const history=[...storedRuntime(project),...state.history.filter(item=>item.project===project.id && ['start','stop'].includes(item.action))];
  const task = running.get(project.id);
  return {status:task?.status || (pendingStarts.has(project.id)?'启动中':null) || (history[0]?.action==='stop'?'已停止':'未由工作台启动'), pid:task?.child.pid || null, url:task?.status==='运行中'?task.url:null,
    history:history.slice(0,6)};
}
async function probe(url,timeout=2500) {
  const result = await fetch(url, {signal:AbortSignal.timeout(timeout),redirect:'manual'});
  await result.body?.cancel();
  return result.status;
}
function start(project){
  if(pendingStarts.has(project.id))return pendingStarts.get(project.id);
  const work=startService(project).catch(error=>{record(project,'start',{outcome:'失败',reason:error.message});throw error}).finally(()=>pendingStarts.delete(project.id));
  pendingStarts.set(project.id,work);return work;
}
async function startService(project,previousFailure) {
  if(project.type==='自媒体')throw Error('选题项目没有本地服务入口');
  if (running.has(project.id)) return runtime(project);
  const root = await realpath(project.path);
  if (root !== project.path) throw Error('项目目录已变化，请重新扫描');
  const {identity,adapter} = await inspect(root);
  if (!identity) throw Error('项目材料已变化，请重新扫描');
  let plan,planner='内置执行器';
  if (!['vite','static'].includes(adapter)){
    if(!previousFailure){
      plan=await nextPlan(root,await packages(root));
      if(!plan){
        plan=await documentedPlan(root);
        if(plan)planner='项目启动文档';
      }
    }
    if(!plan){planner='Codex';plan=await agentPlan(root,previousFailure)}
  }
  if (running.has(project.id)) return runtime(project);
  const child = fork(path.join(here,'service.mjs'),plan?['planned',JSON.stringify(plan)]:[adapter],{cwd:root,stdio:['ignore','ignore','ignore','ipc'],execArgv:[]});
  const task = {child,project,status:'启动中'};
  running.set(project.id, task);
  const exited = new Promise(resolve => {
    child.once('exit',(code,signal)=>{
      if (running.get(project.id)===task) running.delete(project.id);
      if (task.status==='运行中') record(project,'stop',{outcome:'进程已退出',pid:child.pid,code,signal});
      resolve();
    });
  });
  task.exited=exited;
  let timer;
  try {
    const port = await new Promise((resolve,reject)=>{
      timer=setTimeout(()=>reject(Error('启动超时，未取得监听地址')),plan?(plan.length+1)*65000:30000);
      child.once('error',reject);
      child.once('message',m=>m.error?reject(Error(m.error)):resolve(m.port));
      child.once('exit',()=>reject(Error('服务在启动阶段退出')));
    });
    task.url='http://127.0.0.1:'+port+'/';
    const status=await probe(task.url,60000);
    if (status<200 || status>=400 || child.exitCode!==null || !child.connected) throw Error('访问地址核验失败，HTTP '+status);
    task.status='运行中';
    record(project,'start',{outcome:'已核验',root,adapter:plan?'项目启动方案':adapter,planner,prompt:planner==='Codex'?plannerPrompt:instructions.start,services:plan?.map(s=>({cwd:s.cwd,label:s.label})),url:task.url,pid:child.pid,httpStatus:status});
  } catch (error) {
    task.status='启动失败';
    if (child.pid && child.exitCode===null) { child.kill('SIGTERM'); await exited; }
    if (running.get(project.id)===task) running.delete(project.id);
    if(planner==='Codex'&&!previousFailure){
      record(project,'start',{outcome:'正在调整启动方案',reason:error.message,planner,prompt:plannerPrompt});
      return startService(project,error.message);
    }
    throw error;
  } finally {clearTimeout(timer);}
  return runtime(project);
}
async function stop(project) {
  const task = running.get(project.id);
  if (!task) return runtime(project);
  if (task.status==='启动中') throw Error('服务正在启动');
  if (task.stopping) return task.stopping;
  task.status='停止中';
  task.stopping=(async()=>{
    const timer=setTimeout(()=>task.child.kill('SIGKILL'),3000);
    try {
      if (task.child.connected) task.child.send('stop',()=>{});
      await task.exited;
    } finally {clearTimeout(timer);}
    let reachable;
    try {await probe(task.url); reachable=true;} catch {reachable=false;}
    record(project,'stop',{outcome:reachable?'进程已退出，原地址仍响应':'进程已退出，原地址已关闭',pid:task.child.pid,url:task.url,reachable});
    return runtime(project);
  })();
  return task.stopping;
}
const port = Number(process.env.WORKBENCH_PORT || 4787);
const origin='http://127.0.0.1:'+port;
const files=publicFiles(ui);
const json=(res,status,value)=>res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}).end(JSON.stringify(value));
async function body(req) {
  let raw='';
  for await (const chunk of req) {
    raw+=chunk;
    if(raw.length>12000) throw Error('输入过长');
  }
  return JSON.parse(raw || '{}');
}
const server=http.createServer(async(req,res)=>{
  try {
    if(req.headers.host!==new URL(origin).host) return json(res,403,{error:'仅接受本机地址'});
    const route=new URL(req.url,origin).pathname;
    if(route.startsWith('/episode-covers/'))return await serveCover(req,res,episodeCovers.get(route.slice('/episode-covers/'.length)));
    if(route.startsWith('/project-icons/')){
      const icon=icons.get(route.slice('/project-icons/'.length));
      if(!icon || req.method!=='GET') return res.writeHead(404).end();
      res.writeHead(200,{'Content-Type':icon.type,'Content-Length':icon.bytes.length,'Cache-Control':'private, max-age=86400, immutable','Cross-Origin-Resource-Policy':'same-origin','X-Content-Type-Options':'nosniff','Content-Security-Policy':"sandbox; default-src 'none'; style-src 'unsafe-inline'"});
      return res.end(icon.bytes);
    }
    if(route.startsWith('/api/')) {
      if(req.headers.origin && req.headers.origin!==origin) return json(res,403,{error:'请求来源不匹配'});
      if(req.method==='GET' && route==='/api/identity') return json(res,200,{app:'local-project-workbench',version:1});
      if (req.headers['x-workbench']!=='local') return json(res,403,{error:'需要工作台页面'});
      if(req.method==='POST' && route==='/api/choose-directory') return json(res,200,{root:await chooseDirectory()});
      if(req.method==='GET' && route==='/api/projects') return json(res,200,catalog || await scan());
      if(req.method==='POST' && route==='/api/scan') {
        const {root}=await body(req);
        if(root!==undefined) {
          if(typeof root!=='string') throw Error('请输入完整目录路径');
          const input=root.trim().replace(/^~(?=[/\\])/,os.homedir());
          if(!path.isAbsolute(input)) throw Error('请输入完整目录路径');
          const actual=await realpath(input);
          if(!(await stat(actual)).isDirectory()) throw Error('请选择目录');
          if(!state.roots.includes(actual)){state.roots.push(actual);save();}
          if(scanning) await scanning;
        }
        return json(res,200,await scan());
      }
      const match=route.match(/^\/api\/projects\/([a-f0-9]{24})\/(runtime|start|stop|details|disk|clean-plan|clean|review|prune|deliver|remote|detect-address|git-init|commit-plan|commit)$/);
      if(match) {
        let p=(catalog || await scan()).projects.find(item=>item.id===match[1]);
        p ||= running.get(match[1])?.project;
        if(!p) return json(res,404,{error:'项目未登记，请重新扫描'});
        const action=match[2];
        if(req.method==='POST' && action==='detect-address')return json(res,200,await detect(p));
        if(req.method==='POST' && action==='remote'){
          const remote=withDetected((await delivery(p.path)).server,(await detected(p))?.addresses||[]);
          if(!remote)throw Error('项目没有服务器地址');
          try{
            const status=await probe(remote.url,6500);
            return json(res,200,{status:'HTTP '+status,at:new Date().toISOString()});
          }catch{return json(res,200,{status:'连接失败或超时',at:new Date().toISOString()})}
        }
        if(req.method==='POST' && action==='details'){
          const snapshot=await details(p);
          if(snapshot.delivery){
            snapshot.detection=await detected(p);
            snapshot.delivery.server=withDetected(snapshot.delivery.server,snapshot.detection?.addresses||[]);
          }
          if(snapshot.delivery)snapshot.delivery.history=state.history.filter(h=>h.project===p.id && h.action==='deliver').slice(0,10);
          return json(res,200,snapshot);
        }
        if(req.method==='POST' && ['disk','clean-plan','clean','review','prune','deliver','commit-plan','commit','git-init'].includes(action)){
          if(p.type==='自媒体'||await realpath(p.path)!==p.path)throw Error('项目类型或目录已变化');
          const data=await body(req);
          const key=p.id;
          if(operations.has(key))throw Error('项目操作进行中，请稍后重试');
          operations.add(key);
          try {
            const handlers={'git-init':()=>initRepository(p.path),'commit-plan':()=>commitPlan(p.path),commit:()=>commitVersion(p.path,data),disk:()=>disk(p.path,data.scope),'clean-plan':()=>cleanPlan(p.path,data.scope),clean:()=>clean(p.path,data.id),review:async()=>({...await review(p.path,true),git:await gitInfo(p.path)}),prune:async()=>({out:await prune(p.path,data.id),git:await gitInfo(p.path)}),deliver:async()=>{const result=await deliver(p.path,data.key);record(p,'deliver',result);return result}};
            return json(res,200,await handlers[action]());
          }finally{operations.delete(key)}
        }
        if(req.method==='GET' && match[2]==='runtime') return json(res,200,runtime(p));
        if(req.method==='POST' && match[2]==='start') return json(res,200,await start(p));
        if(req.method==='POST' && match[2]==='stop') return json(res,200,await stop(p));
      }
      return json(res,404,{error:'未知操作'});
    }
    res.setHeader('X-Frame-Options','DENY');
    res.setHeader('Content-Security-Policy',"frame-ancestors 'none'");
    if((route==='/' || route==='/index.html') && req.method==='GET') return res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'}).end(index);
    await files(req,res);
  } catch(error){json(res,400,{error:error.message});}
});
function openBrowser() {
  if(!process.argv.includes('--open')) return;
  const [cmd,...args]=process.platform==='darwin'?['open',origin]:process.platform==='win32'?['rundll32','url.dll,FileProtocolHandler',origin]:['xdg-open',origin];
  const opener=spawn(cmd,args,{stdio:'ignore',detached:true});
  opener.on('error',e=>console.error(e.message));opener.unref();
}
server.once('error',async err=>{
  if(err.code==='EADDRINUSE'){
    try {
      const id=await (await fetch(origin+'/api/identity',{signal:AbortSignal.timeout(1500)})).json();
      if(id.app==='local-project-workbench'){openBrowser();return;}
    } catch {}
  }
  console.error('工作台启动失败：'+err.message);process.exitCode=1;
});
server.listen(port,'127.0.0.1',()=>{console.log(origin);openBrowser();});
