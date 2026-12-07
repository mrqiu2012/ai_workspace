import http from 'node:http';
import { registerWorkbench, workbenchOrigin } from './workbench-entry.mjs';
import {withThreadClient,listCodexProjects} from './codex-threads.mjs';
import {deletionService} from './project-deletion.mjs';
import {packageApplication} from './package-app.mjs';
import {scanCatalog,reviewVersion} from './scan-catalog.mjs';
import {catalogPresentation,inspectProjectInfo} from './project-names.mjs';
import {projectSpace} from './project-space.mjs';
import {measureCodeActivity} from './code-activity.mjs';
import {scanKeys,replaceKey} from './api-keys.mjs';
import {scanCache} from './scan-cache.mjs';
import {annotateAssetReferences} from './game-asset-references.mjs';
import {gameContent} from './game-content.mjs';
import {serveGameAsset,replaceGameAsset,importGameAsset,receiveGameAsset,editGameAsset,deleteGameAsset,assetLocation} from './game-assets.mjs';
import {gameEditorStore} from './game-editor.mjs';
import {gameAdminStore} from './game-admin.mjs';
import {projectGoal} from './project-goal.mjs';
import {managementTask} from './management-task.mjs';
import {runRuntimeCodex} from './runtime-codex.mjs';
import {setTimeout as delay} from 'node:timers/promises';
import {dependencyPlan,startDependencies} from './runtime-dependencies.mjs';
import {desktopTarget,prepareDesktopLaunch} from './desktop.mjs';
import {serverAddresses} from './server-addresses.mjs';
import {detectAddresses,verifiedAddresses,withDetected} from './address-agent.mjs';
import {commitPlan,commitVersion,gitChanges,gitFileDiff} from './git-commit.mjs';
import { fork, spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { realpath, stat, readdir } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { inspect } from './discovery.mjs';
import { findEpisodeCovers, serveCover } from './episode-covers.mjs';
import { projectIcon } from './project-icon.mjs';
import { publicFiles } from './web.mjs';

import {exec,packages,nextPlan,documentedPlan,documentedPhpPlan,validateServices} from './launch-plan.mjs';
import {details,initRepository,gitInfo,disk,cleanPlan,cleanupPlanExpiry,clean,review,prune,deliver,delivery,prepareRelease,confirmRelease} from './project-detail.mjs';
const pendingStarts=new Map(), operations=new Set();
const releasePreparations=new Map();
const instance = randomUUID();
const here = path.dirname(fileURLToPath(import.meta.url));
const ui = await realpath(process.env.WORKBENCH_UI || path.join(here, '../dist/client'));
function localIndex(){return readFileSync(path.join(ui,'index.html'),'utf8').replace('</head>','<meta name="workbench-local" content="1"></head>')}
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
      const server=withDetected(basic.server,result.addresses);
      p.websiteUrl=server?.url||null;
      return {server,detection:result};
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
const cache=scanCache(userData);
let keyInventory=cache.read('api-keys'),keyScan=null,keyWrite=false;
function saveInventory(next){
  cache.write('api-keys',next);
  keyInventory=next;
  return next;
}
async function rescanKeys(){
  if(keyWrite)throw Error('正在更新配置，请稍后扫描');
  if(!keyScan)keyScan=(async()=>{
    const {projects}=await getCatalog();
    await managementTask(here,'key-scan',async()=>{
      const found=await scanKeys(projects);
      const pins=new Set(keyInventory?.rows.filter(r=>r.pinned).map(r=>r.id));
      return saveInventory({...found,rows:found.rows.map(r=>({...r,pinned:pins.has(r.id)}))});
    },'','本机 API Key 配置');
    return keyInventory;
  })().finally(()=>{keyScan=null});
  return keyScan;
}
async function manageKey(action,input){
  if(keyScan||keyWrite)throw Error('配置正在更新，请稍后重试');
  const row=keyInventory?.rows.find(r=>r.id===input.id);
  if(!row)throw Error('配置记录已变化，请重新扫描');
  if(action==='key-pin'&&typeof input.pinned!=='boolean')throw Error('常用标记无效');
  keyWrite=true;
  try{
    await managementTask(here,action,async()=>{
      const rows=keyInventory.rows;
      if(action==='key-pin')return saveInventory({...keyInventory,rows:rows.map(r=>r.id===row.id?{...r,pinned:input.pinned}:r)});
      const updated=await replaceKey(row,input.revision,input.value);
      return saveInventory({...keyInventory,rows:rows.map(r=>r.id===row.id?{...r,...updated}:
        r.editable&&r.source===row.source?{...r,revision:updated.revision}:r)});
    },row.name,'本机 API Key 配置');
    return keyInventory;
  }finally{keyWrite=false}
}
const assetLibraries=new Map(),assetScans=new Map(),assetWrites=new Set();
function assetLibrary(p){
  if(!assetLibraries.has(p.id)){
    const saved=cache.read('game-assets-'+p.id);
    if(saved?.root===p.path)assetLibraries.set(p.id,saved);
  }
  return assetLibraries.get(p.id);
}
function storeLibrary(p,data){
  const library={...data,root:p.path};
  cache.write('game-assets-'+p.id,library);
  assetLibraries.set(p.id,library);
}
async function scanAssets(p){
  if(assetScans.has(p.id))return assetScans.get(p.id);
  if(operations.has(p.id))throw Error('项目操作进行中，请稍后扫描。');
  operations.add(p.id);
  const job=gameContent(p.path).then(({agentTask,...data})=>{
    storeLibrary(p,data);return {...data,agentTask};
  }).finally(()=>{assetScans.delete(p.id);operations.delete(p.id)});
  assetScans.set(p.id,job);return job;
}
const gameAdmins=gameAdminStore(cache);
const gameEditors=gameEditorStore(cache);
const readSpace=projectSpace(cache);
let catalog, catalogTask;
let icons=new Map(), episodeCovers=new Map();
const previousCatalog=cache.read('catalog');
if(Array.isArray(previousCatalog?.value?.projects)&&Array.isArray(previousCatalog.icons)&&Array.isArray(previousCatalog.covers)){
  catalog=previousCatalog.value;
  icons=new Map(previousCatalog.icons.map(([key,img])=>[key,{type:img.type,bytes:Buffer.from(img.data,'base64')}]));
  episodeCovers=new Map(previousCatalog.covers);
}
function restorePresentations(projects){
  const old=new Map(catalog?.projects.map(p=>[p.id,p]));
  for(const p of projects){
    Object.assign(p,catalogPresentation(p,old.get(p.id),cache.detail(p)?.snapshot.project));
  }
}
if(catalog){
  restorePresentations(catalog.projects);
  if(catalog.projects.some(p=>!Object.hasOwn(p,'lastCodeUpdatedAt'))){
    await measureCodeActivity(catalog.projects);
    cache.write('catalog',{...previousCatalog,value:catalog});
  }
}
function getCatalog(){
  return catalog?.scanEvidence?.version===reviewVersion?Promise.resolve(catalog):refreshCatalog();
}
function refreshCatalog(){
  if(catalogTask)return catalogTask;
  const roots=[...state.roots];
  let images,covers,decisions;
  catalogTask=scanCatalog(roots,undefined,undefined,cache.read('catalog')?.decisions).then(async result=>{
    const {classificationDecisions,...value}=result;
    decisions=classificationDecisions;
    const removed=new Set(cache.read('removed-projects')||[]);
    if(removed.size){
      const entries=await withThreadClient(listCodexProjects);
      for(const entry of entries)for(const root of entry.roots)removed.delete(root.path);
      value.projects=value.projects.filter(p=>!removed.has(p.path));
      cache.write('removed-projects',[...removed]);
    }
    await measureCodeActivity(value.projects);
    images=new Map();
    for(const project of value.projects){
      const icon=project.type==='自媒体'?null:await projectIcon(project);
      if(project.type!=='自媒体'){
        const client=project.adapter==='workbench'?null:await desktopTarget(project.path).catch(()=>null);
        project.runtimeKind=client?'desktop':'web';
        if(!client){
          const configs=await readdir(path.join(project.path,'deploy')).catch(()=>[]);
          const server=await serverAddresses(project.path,configs).catch(()=>null);
          project.websiteUrl=(await detected(project))?.addresses?.[0]?.url||server?.url||null;
        }
      }
      project.iconUrl=icon?'/project-icons/'+icon.key:null;
      if(icon)images.set(icon.key,icon);
    }
    covers=await findEpisodeCovers(value.projects);
    return value;
  }).then(value=>{
    restorePresentations(value.projects);
    cache.write('catalog',{value,decisions,icons:[...images].map(([key,img])=>[key,{type:img.type,data:img.bytes.toString('base64')}]),covers:[...covers]});
    catalog=value;icons=images;episodeCovers=covers;
    return catalog;
  }).finally(()=>{catalogTask=null});
  return catalogTask;
}
const detailTasks=new Map();
async function getDetail(p,mode){
  const cached=cache.detail(p)?.snapshot;
  if(mode==='cached'&&cached)return cached;
  const full=mode==='scan'||!cached||p.type==='自媒体';
  const active=detailTasks.get(p.id);
  if(active){
    if(full&&!active.full){await active.job;return getDetail(p,mode)}
    return active.job;
  }
  const job=inspectProjectInfo(p,()=>details(p,full?null:cached)).then(async snapshot=>{
    const stored=cache.detail(p);
    if(!full&&stored){
      // Preserve operational results written while Codex was checking the profile.
      snapshot={...stored.snapshot,project:{...stored.snapshot.project,...catalogPresentation(p,null,snapshot.project)},prompt:snapshot.prompt,agentTask:snapshot.agentTask};
    }else if(snapshot.delivery){
      snapshot.detection=await detected(p);
      snapshot.delivery.server=withDetected(snapshot.delivery.server,snapshot.detection?.addresses||[]);
    }
    cache.write(p.id,{...stored,snapshot,scopes:stored?.scopes||[]});
    const current=catalog?.projects.find(item=>item.id===p.id);
    if(current)Object.assign(current,catalogPresentation(current,null,snapshot.project));
    return snapshot;
  }).finally(()=>detailTasks.delete(p.id));
  detailTasks.set(p.id,{job,full});
  return job;
}
const running = new Map();
function recentDeliveries(records){
  let packages=0,releases=0;
  return records.filter(r=>Array.isArray(r.artifacts)||/^(build|package)(:|$)/.test(r.key)?++packages<=10:++releases<=10);
}
function record(project, action, data) {
  const item={id:randomUUID(),project:project.id,action,at:new Date().toISOString(),...data};
  if(action==='start'||action==='stop'){
    const file=runtimeFile(project),tmp=file+'.'+randomUUID()+'.tmp';
    writeFileSync(tmp,JSON.stringify([item,...storedRuntime(project)].slice(0,12)),{mode:0o600});renameSync(tmp,file);
    return;
  }
  const file=deliveryFile(project),tmp=file+'.'+randomUUID()+'.tmp';
  writeFileSync(tmp,JSON.stringify(recentDeliveries([item,...storedDelivery(project)])),{mode:0o600});renameSync(tmp,file);
}
const deliveryFile=project=>path.join(userData,'deliveries-'+project.id+'.json');
function storedDelivery(project){
  const file=deliveryFile(project);
  return existsSync(file)?JSON.parse(readFileSync(file,'utf8')):[];
}
const runtimeFile=project=>path.join(userData,'runtime-'+project.id+'.json');
function storedRuntime(project){
  const file=runtimeFile(project);
  return existsSync(file)?JSON.parse(readFileSync(file,'utf8')):[];
}
function runtime(project) {
  const history=[...storedRuntime(project),...state.history.filter(item=>item.project===project.id && ['start','stop'].includes(item.action))];
  const task = running.get(project.id);
  return {stage:startupStage.get(project.id),kind:task?.kind||project.runtimeKind||'web',status:task?.status || (pendingStarts.has(project.id)?'启动中':null) || (history[0]?.action==='stop'?'已停止':'未由工作台启动'), pid:task?.child.pid || null, url:task?.status==='运行中'?task.url||null:null,
    history:history.slice(0,6)};
}
async function probe(url,timeout=2500) {
  const result = await fetch(url, {signal:AbortSignal.timeout(timeout),redirect:'manual'});
  await result.body?.cancel();
  return result.status;
}
async function checkManagedEntry(task,timeout){
  const status=await probe(task.url,timeout);
  if(task.adapter==='workbench'){
    const expected=await workbenchOrigin(task.project.path,process.env.WORKBENCH_PUBLIC_ORIGIN||origin);
    const redirect=await fetch(task.url,{method:'HEAD',redirect:'manual',signal:AbortSignal.timeout(timeout)});
    if(redirect.headers.get('location')!==expected+'/')throw Error('访问地址未指向已核验的工作台');
  }
  return status;
}
async function launchClient(project,client){
  if(client.manager)startupStage.set(project.id,'正在构建当前源码');
  await prepareDesktopLaunch(project.path,client);
  const child=spawn(client.exe,client.args,{cwd:client.cwd,stdio:'ignore',env:process.env});
  const task={kind:'desktop',status:'启动中',child,project};
  running.set(project.id,task);
  task.exited=new Promise(resolve=>{
    child.once('close',(code,signal)=>{
      if(running.get(project.id)===task)running.delete(project.id);
      if(task.status==='运行中')record(project,'stop',{outcome:'客户端已退出',pid:child.pid,code,signal});
      resolve();
    });
  });
  try{
    await new Promise((ok,fail)=>child.once('spawn',ok).once('error',fail));
    if(await Promise.race([task.exited.then(()=>true),delay(1000,false)]))throw Error('客户端在启动时退出');
    task.status='运行中';
    record(project,'start',{outcome:'客户端进程已启动',pid:child.pid,adapter:'桌面客户端',cwd:client.cwd,entry:client.entry||client.args[0]||client.exe,build:client.manager?client.manager+' run build':undefined});
    return runtime(project);
  }catch(error){
    if(running.get(project.id)===task)running.delete(project.id);
    throw error;
  }
}
const startupStage=new Map();
const pendingStops=new Map();
function start(project){return runtimeAction(project,'start')}
function stop(project){return runtimeAction(project,'stop')}
function runtimeAction(project,action){
  const pending=action==='start'?pendingStarts:pendingStops;
  if(pending.has(project.id))return pending.get(project.id);
  if((action==='start'?pendingStops:pendingStarts).has(project.id))throw Error('上一次运行操作仍在执行');
  startupStage.set(project.id,'等待本机 Codex 执行');
  const job=executeRuntime(project,action).catch(error=>{
    record(project,action,{planner:'Codex',outcome:'失败',reason:error.message,...error.runtimeTrace});
    throw error;
  }).finally(()=>{pending.delete(project.id);startupStage.delete(project.id)});
  pending.set(project.id,job);
  return job;
}
async function executeRuntime(project,action){
  if(project.type==='自媒体')throw Error('选题项目没有本地服务入口');
  const root=await realpath(project.path);
  if(root!==project.path)throw Error('项目目录已变化');
  let info,client,defaultPlan,stopped,triedWorkspacePlan=false;
  const stages={inspect_project:'Codex 正在检查项目',start_project:'Codex 正在启动',stop_project:'Codex 正在停止',verify_result:'Codex 正在核验'};
  async function inspectEntry(){
    info=await inspect(root,undefined,project);
    if(!info.identity)throw Error('项目材料已变化');
    client=info.adapter==='workbench'?null:await desktopTarget(root);
    if(action==='start'&&!client&&!['workbench','vite','static'].includes(info.adapter)){
      try{defaultPlan=await nextPlan(root,await packages(root))||await documentedPlan(root)||await documentedPhpPlan(root)}catch(e){return {project:project.name,entry:null,diagnostic:e.message}}
    }
    return {project:project.name,workingDirectory:info.runtimeDir||'.',entry:client?'桌面客户端':info.adapter||defaultPlan?.map(s=>s.label)||null,managed:running.has(project.id)};
  }
  const entry=await inspectEntry();
  const trace=await runRuntimeCodex({root,action,managedEntry:action==='stop'||Boolean(entry.entry),onStep:name=>startupStage.set(project.id,stages[name]),dispatch:async(name,args)=>{
    if(name==='inspect_project')return {...entry,managed:running.has(project.id)};
    if(name==='start_project'){
      // Try the verified workspace services together before accepting a replacement plan.
      const useWorkspacePlan=!triedWorkspacePlan&&defaultPlan?.length>1;
      const dependencySpecs=useWorkspacePlan&&Array.isArray(args.dependencies)
        ?args.dependencies.filter(d=>!defaultPlan.some(s=>s.port>0&&s.port===d.port)):args.dependencies;
      const dependencies=await dependencyPlan(root,dependencySpecs);
      let task=running.get(project.id),group=task?.dependencies;
      if(group){
        try{await group.check()}catch{await group.stop();task.dependencies=null;group=null}
      }
      let created;
      try{
        if(!group&&dependencies.length){
          startupStage.set(project.id,'正在启动并核验依赖服务');
          created=await startDependencies(root,dependencies);
          group=created;
        }
        if(!task){
          if(client)await launchClient(project,client);
          else{
            const plan=info.adapter==='workbench'?null:useWorkspacePlan?defaultPlan:args.services?await validateServices(root,{services:args.services}):defaultPlan;
            if(useWorkspacePlan)triedWorkspacePlan=true;
            if(!plan&&!['workbench','vite','static'].includes(info.adapter))throw Error('请检查项目启动文档，提供 services 参数并再次执行');
            await launchAttempt(project,root,info.adapter,info.runtimeDir,plan,info.identity?.staticPage);
          }
          task=running.get(project.id);
        }
        if(!task)throw Error('主程序启动后已退出');
        if(created){
          task.dependencies=created;
          task.exited.then(()=>created.stop()).catch(()=>{});
          created.exited.then(()=>{
            if(task.dependencies===created && running.get(project.id)===task && task.status==='运行中')task.status='依赖已退出';
          });
        }
        const checks=group?await group.check():[];
        task.status='运行中';
        const {url,pid}=runtime(project);return {url,pid,dependencies:checks};
      }catch(e){
        if(created)await created.stop();
        throw e;
      }
    }
    if(name==='stop_project'){
      stopped??=running.get(project.id);
      await stopManaged(project);
      return {previousPid:stopped?.child.pid||null,managed:running.has(project.id)};
    }
    if(action==='stop'){
      if(running.has(project.id))throw Error('受管进程仍在运行');
      const recent=storedRuntime(project)[0];
      return {exited:true,previousPid:stopped?.child.pid||null,reachable:recent?.action==='stop'?recent.reachable:null};
    }
    const task=running.get(project.id);
    if(!task||task.child.exitCode!==null||task.child.signalCode)throw Error('未检测到启动的进程');
    const status=task.url?await checkManagedEntry(task,8000):null;
    if(status!==null&&(status<200||status>=400))throw Error('入口核验返回 HTTP '+status);
    return {pid:task.child.pid,url:task.url||null,httpStatus:status,dependencies:task.dependencies?await task.dependencies.check():[]};
  }});
  const evidence=trace.steps.at(-1).result;
  record(project,action,{planner:'Codex',outcome:action==='start'?'已核验':'已核验停止',pid:evidence.pid||evidence.previousPid,url:evidence.url,reachable:evidence.reachable,...trace});
  return runtime(project);
}
async function launchAttempt(project,root,adapter,runtimeDir,plan,staticPage){
  if (running.has(project.id)) return runtime(project);
  const cwd=plan||!runtimeDir?root:await realpath(path.join(root,runtimeDir));
  if(cwd!==root&&!cwd.startsWith(root+path.sep))throw Error('网页目录已变化');
  startupStage.set(project.id,'正在启动服务');
  const child = fork(path.join(here,'service.mjs'),plan?['planned',JSON.stringify(plan)]:[adapter],{cwd,stdio:['ignore','ignore','ignore','ipc'],execArgv:[],env:adapter==='workbench'?{...process.env,WORKBENCH_PUBLIC_ORIGIN:process.env.WORKBENCH_PUBLIC_ORIGIN||origin}:process.env});
  const task = {child,project,adapter,status:'启动中'};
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
    task.url='http://127.0.0.1:'+port+'/'+(!plan && adapter==='static' && staticPage ? encodeURIComponent(staticPage) : '');
    startupStage.set(project.id,'正在核验地址');
    const status=await checkManagedEntry(task,60000);
    if (status<200 || status>=400 || child.exitCode!==null || !child.connected) throw Error('访问地址核验失败，HTTP '+status);
    task.status='运行中';
    record(project,'start',{outcome:'已核验',root,cwd,adapter:plan?'项目启动方案':adapter,planner:'Codex',services:plan?.map(s=>({cwd:s.cwd,label:s.label})),url:task.url,pid:child.pid,httpStatus:status});
  } catch (error) {
    task.status='启动失败';
    if (child.pid && child.exitCode===null) { child.kill('SIGTERM'); await exited; }
    if (running.get(project.id)===task) running.delete(project.id);
    throw error;
  } finally {clearTimeout(timer);}
  return runtime(project);
}
async function stopManaged(project) {
  const task = running.get(project.id);
  if (!task) return runtime(project);
  if (task.status==='启动中') throw Error('服务正在启动');
  if (task.stopping) return task.stopping;
  task.status='停止中';
  task.stopping=(async()=>{
    if(task.kind==='desktop'){
      task.child.kill('SIGTERM');
      if(!await Promise.race([task.exited.then(()=>true),delay(4000,false)])){
        task.status='运行中';task.stopping=null;
        throw Error('客户端尚未退出，请检查客户端窗口');
      }
      await task.dependencies?.stop();
      record(project,'stop',{outcome:'客户端进程已退出',pid:task.child.pid});
      return runtime(project);
    }
    const timer=setTimeout(()=>task.child.kill('SIGKILL'),3000);
    try {
      if (task.child.connected) task.child.send('stop',()=>{});
      await task.exited;
    } finally {clearTimeout(timer);}
    await task.dependencies?.stop();
    let reachable;
    try {await probe(task.url); reachable=true;} catch {reachable=false;}
    record(project,'stop',{outcome:reachable?'进程已退出，原地址仍响应':'进程已退出，原地址已关闭',pid:task.child.pid,url:task.url,reachable});
    return runtime(project);
  })();
  return task.stopping;
}
const port = Number(process.env.WORKBENCH_PORT || 4787);
let origin='http://127.0.0.1:'+port;
const deleting=new Set();
function deletionBlocked(id){
  return Boolean(catalogTask||operations.has(id)||detailTasks.has(id)||pendingStarts.has(id)||pendingStops.has(id));
}
const deleteBusy={code:'DELETE_WAIT_FOR_TASK',error:'正在等待项目任务结束…'};
const deletion=deletionService({protectedPaths:[path.dirname(here),userData,process.env.CODEX_HOME||path.join(os.homedir(),'.codex')],isRunning:async p=>{
  if(running.has(p.id)||pendingStarts.has(p.id))return true;
  if(!process.env.WORKBENCH_PUBLIC_ORIGIN)return false;
  const response=await fetch(new URL('/api/projects/'+p.id+'/runtime',process.env.WORKBENCH_PUBLIC_ORIGIN),{headers:{'X-Workbench':'local'},signal:AbortSignal.timeout(5000)});
  if(!response.ok)throw Error('未能核对项目运行状态。');
  const service=await response.json();
  return Boolean(service.pid||['启动中','停止中'].includes(service.status));
}});
const files=publicFiles(ui);
const json=(res,status,value)=>{
  res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}).end(JSON.stringify(value));
};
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
    const assetFile=route.match(/^\/game-asset-file\/([a-f0-9]{24})\/([a-f0-9]{64})$/);
    if(assetFile&&['GET','HEAD'].includes(req.method)){
      const p=(await getCatalog()).projects.find(v=>v.id===assetFile[1]&&v.type==='游戏');
      const item=p&&assetLibrary(p)?.items.find(v=>v.id===assetFile[2]);
      if(!item||item.kind==='record')return json(res,404,{error:'未找到登记的游戏素材'});
      if(item.linkedRoot)return await serveGameAsset(req,res,item.linkedRoot,{...item,path:item.linkedPath});
      return await serveGameAsset(req,res,p.path,item);
    }
    if(route.startsWith('/episode-covers/'))return await serveCover(req,res,episodeCovers.get(route.slice('/episode-covers/'.length)));
    if(route.startsWith('/project-icons/')){
      const icon=icons.get(route.slice('/project-icons/'.length));
      if(!icon || req.method!=='GET') return res.writeHead(404).end();
      res.writeHead(200,{'Content-Type':icon.type,'Content-Length':icon.bytes.length,'Cache-Control':'private, max-age=86400, immutable','Cross-Origin-Resource-Policy':'same-origin','X-Content-Type-Options':'nosniff','Content-Security-Policy':"sandbox; default-src 'none'; style-src 'unsafe-inline'"});
      return res.end(icon.bytes);
    }
    if(route.startsWith('/api/')) {
      if(req.headers.origin && req.headers.origin!==origin) return json(res,403,{error:'请求来源不匹配'});
      if(req.method==='GET' && route==='/api/identity') return json(res,200,{app:'local-project-workbench',version:1,instance});
      if (req.headers['x-workbench']!=='local') return json(res,403,{error:'需要工作台页面'});
      if(route==='/api/keys'&&req.method==='GET')return json(res,200,keyInventory);
      if(route==='/api/keys/scan'&&req.method==='POST')return json(res,200,await rescanKeys());
      if(['/api/keys/replace','/api/keys/pin'].includes(route)&&req.method==='POST'){
        return json(res,200,await manageKey(route.endsWith('/pin')?'key-pin':'key-replace',await body(req)));
      }
      if(req.method==='GET' && route==='/api/runtimes'){
        const {projects}=await getCatalog();
        const summary={};
        for(const project of projects.filter(p=>p.type!=='自媒体')){
          const {kind,status,url,pid,history,stage}=runtime(project);
          summary[project.id]={kind,status,url,pid,stage,failed:history[0]?.outcome==='失败',reason:history[0]?.reason,websiteUrl:project.websiteUrl};
        }
        return json(res,200,summary);
      }
      if(req.method==='GET'&&route==='/api/project-sizes'){
        const category=new URL(req.url,origin).searchParams.get('category');
        if(!['应用','游戏','临时项目','自媒体'].includes(category))return json(res,400,{error:'未知项目分类'});
        return json(res,200,await readSpace(await getCatalog(),category));
      }
      if(req.method==='GET' && route==='/api/projects') return json(res,200,{...await getCatalog(),temporaryReviewVersion:reviewVersion,packageReceiptVersion:1,scanCacheVersion:1,cleanupAnalysisVersion:3,overviewVersion:2,projectSorting:true,gameAdmin:true,gameAssets:true,gameContentVersion:2,directAssetTrash:true,apiKeyManager:true});
      if(req.method==='POST' && route==='/api/scan') {
        if(deleting.size)throw Error('删除操作进行中，请稍后重新扫描。');
        const input=await body(req);
        if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).length)
          return json(res,400,{error:'重新扫描仅使用已登记的扫描来源。'});
        return json(res,200,await refreshCatalog());
      }
      const match=route.match(/^\/api\/projects\/([a-f0-9]{24})\/(delete-preview|delete-confirm|game-assets|replace-asset|import-asset|delete-asset|trash-asset|edit-asset|game-admin|git-changes|git-diff|reveal-artifact|package-app|update-app|prepare-release|confirm-release|goal|runtime|start|stop|details|disk|clean-plan|clean|review|prune|deliver|remote|detect-address|git-init|commit-plan|commit)$/);
      if(match) {
        let p=(await getCatalog()).projects.find(item=>item.id===match[1]);
        p ||= running.get(match[1])?.project;
        if(!p) return json(res,404,{error:'项目未登记，请重新扫描'});
        const action=match[2];
        const goalFile=path.join(userData,'goal-'+p.id+'.json');
        if(deleting.has(p.id)&&req.method==='POST')throw Error('此项目的删除操作正在执行。');
        if(req.method==='POST'&&action==='delete-preview'){
          if(deletionBlocked(p.id))return json(res,409,deleteBusy);
          return json(res,200,await deletion.plan(p,catalog.projects));
        }
        if(req.method==='POST'&&action==='delete-confirm'){
          const {token,mode}=await body(req);
          if(deleting.has(p.id))throw Error('此项目的删除操作正在执行。');
          if(deletionBlocked(p.id))return json(res,409,deleteBusy);
          deleting.add(p.id);
          try{
            const result=await managementTask(path.dirname(here),'delete-confirm',async()=>{
              const receipt=await deletion.confirm(p,catalog.projects,token,mode);
              if(!receipt.trashed){
                cache.write('removed-projects',[...new Set([...(cache.read('removed-projects')||[]),p.path])]);
              }
              catalog={...catalog,projects:catalog.projects.filter(item=>item.id!==p.id)};
              cache.write('catalog',{...cache.read('catalog'),value:catalog});
              return receipt;
            },mode,p.path);
            return json(res,200,result);
          }finally{deleting.delete(p.id)}
        }
        if(['game-assets','import-asset','replace-asset','delete-asset','trash-asset','edit-asset'].includes(action)){
          if(p.type!=='游戏'||await realpath(p.path)!==p.path)return json(res,404,{error:'未找到当前游戏'});
          if(action==='game-assets'){
            if(req.method==='GET')return json(res,200,assetLibrary(p)||null);
            if(req.method==='POST')return json(res,200,await scanAssets(p));
          }else if(req.method==='POST'){
            if(operations.has(p.id))throw Error('项目操作进行中，请稍后替换。');
            const params=new URL(req.url,origin).searchParams, library=assetLibrary(p);
            const item=library?.items.find(v=>v.id===params.get('id'));
            const importing=action==='import-asset';
            if(!library)throw Error('请先扫描游戏素材。');
            if(!importing&&(!item||item.revision!==params.get('revision')))throw Error('素材已变化，请重新扫描。');
            const target=importing?null:assetLocation(p.path,item);
            const file=target&&path.resolve(target.root,target.item.path);
            if(file&&assetWrites.has(file))throw Error('此素材正在修改，请稍后重试。');
            operations.add(p.id);
            if(file)assetWrites.add(file);
            try{
              let result;
              if(action==='edit-asset'){
                const {goal}=await body(req);
                result=await editGameAsset(p.path,target.root,target.item,item.revision,goal);
              }else if(action==='trash-asset'||action==='delete-asset'){
                await deleteGameAsset(target.root,target.item,item.revision);
                result={removed:item.id,summary:'已移入回收站。'};
              }else{
                const bytes=await receiveGameAsset(req);
                result=await managementTask(p.path,importing?'game-asset-import':'game-asset-replace',async()=>{
                  const updated=importing?await importGameAsset(p.path,library.items,params.get('category'),params.get('name'),bytes)
                    :await replaceGameAsset(target.root,target.item,item.revision,bytes);
                  return {item:updated};
                },importing?params.get('name'):item.path);
              }
              let items=library.items;
              if(result.removed)items=items.filter(v=>v.id!==item.id);
              else if(importing){
                const section=params.get('section');
                if(library.items.some(v=>v.section===section&&v.category===result.item.category))result.item.section=section;
                items=[result.item,...items.filter(v=>v.id!==result.item.id)];
              }else{
                result.item={...item,size:result.item.size,revision:result.item.revision};
                items=items.map(v=>v.id===item.id?result.item:v);
              }
              if(library.contentVersion>=2){
                const previous=new Map(items.map(v=>[v.id,v.reference]));
                items=await annotateAssetReferences(p.path,items,library.referenceRoots);
                result.referenceUpdates=Object.fromEntries(items.filter(v=>v.reference&&JSON.stringify(previous.get(v.id))!==JSON.stringify(v.reference)).map(v=>[v.id,v.reference]));
                if(result.item)result.item=items.find(v=>v.id===result.item.id);
              }
              storeLibrary(p,{...library,items});
              return json(res,200,result);
            }finally{operations.delete(p.id);if(file)assetWrites.delete(file)}
          }
          return json(res,405,{error:'不支持此请求'});
        }
        if(action==='game-admin'){
          if(p.type!=='游戏'||await realpath(p.path)!==p.path)return json(res,404,{error:'未找到当前游戏'});
          let record;
          if(req.method==='GET')record=gameAdmins.read(p);
          else if(req.method==='POST'){
            const input=await body(req);
            if(input.action==='editor'||input.action==='regenerate'){
              const data=await gameEditors.load(p,input.action==='regenerate');
              return json(res,200,{...data,name:p.chineseName||p.name});
            }
            if(input.action==='save-record'){
              if(operations.has(p.id))throw Error('游戏设置正在保存，请稍后重试。');
              operations.add(p.id);
              try{
                const result=await managementTask(p.path,'game-save',()=>gameEditors.save(p,input));
                return json(res,200,{saved:result.saved,effect:result.effect});
              }finally{operations.delete(p.id)}
            }
            if(input.action==='detect')record=await gameAdmins.detect(p);
            else if(input.action==='bind')record=gameAdmins.bind(p,input.address);
            else throw Error('未知后台操作');
          }else return json(res,405,{error:'不支持此请求'});
          const {root,...settings}=record;
          return json(res,200,{...settings,project:{id:p.id,type:p.type,name:p.chineseName||p.name}});
        }
        if(req.method==='GET'&&['git-changes','git-diff'].includes(action)){
          if(!['应用','游戏'].includes(p.type)||await realpath(p.path)!==p.path)throw Error('项目类型或目录已变化');
          const result=action==='git-changes'?await gitChanges(p.path):await gitFileDiff(p.path,new URL(req.url,origin).searchParams.get('file'));
          return json(res,200,result);
        }
        if(req.method==='POST'&&action==='reveal-artifact'){
          const {file}=await body(req);
          const receipt=storedDelivery(p).flatMap(h=>h.artifacts||[]).find(a=>a.path===file);
          if(!receipt)throw Error('没有找到对应的打包记录');
          const target=path.resolve(p.path,file);
          if(!target.startsWith(p.path+path.sep)||await realpath(target).catch(()=>null)!==target||!(await stat(target)).isFile())throw Error('产物已移动或删除');
          if(process.platform==='darwin')await exec('open',['-R',target]);
          else if(process.platform==='win32')await exec('explorer.exe',[path.dirname(target)]).catch(e=>{if(e.code!==1)throw e});
          else await exec('xdg-open',[path.dirname(target)]);
          return json(res,200,{opened:true});
        }
        if(req.method==='POST' && action==='goal'){
          const input=await body(req);
          if(!['execute','inspect'].includes(input.mode))throw Error('未知管理目标');
          if(operations.has(p.id))throw Error('项目操作正在执行');
          operations.add(p.id);
          try{
            const otherIssue=p.type==='自媒体'&&catalog.projects.some(other=>other.id!==p.id&&other.path===p.path);
            const result=await projectGoal(p,input,otherIssue);
            const tmp=goalFile+'.'+randomUUID()+'.tmp';
            writeFileSync(tmp,JSON.stringify(result),{mode:0o600});renameSync(tmp,goalFile);
            return json(res,200,result);
          }finally{operations.delete(p.id)}
        }
        if(req.method==='POST' && action==='detect-address'){
          const result=await detect(p);
          cache.patch(p,({snapshot})=>{if(snapshot.delivery){snapshot.delivery.server=result.server;snapshot.detection=result.detection}});
          return json(res,200,result);
        }
        if(req.method==='POST' && action==='remote'){
          const result=await managementTask(p.path,action,async()=>{
          const remote=withDetected((await delivery(p.path)).server,(await detected(p))?.addresses||[])||(await detect(p)).server;
          if(!remote)throw Error('项目没有服务器地址');
          try{
            const status=await probe(remote.url,6500);
            return {url:remote.url,status:'HTTP '+status,at:new Date().toISOString()};
          }catch{return {url:remote.url,status:'连接失败或超时',at:new Date().toISOString()}}
          });
          const {url,status,at}=result;
          cache.patch(p,saved=>{saved.remoteCheck={url,status,at}});
          return json(res,200,result);
        }
        if(['GET','POST'].includes(req.method) && action==='details'){
          const params=new URL(req.url,origin).searchParams;
          const cacheOnly=req.method==='GET'&&params.get('cached')==='1';
          const mode=req.method==='GET'?'cached':params.get('open')==='1'?'open':'scan';
          const loaded=cacheOnly?cache.detail(p)?.snapshot:await getDetail(p,mode);
          if(!loaded)return json(res,200,null);
          const snapshot={...loaded,project:{...loaded.project,chineseName:loaded.project.infoVerifiedAt?loaded.project.chineseName:p.chineseName,iconUrl:p.iconUrl,coverUrl:p.coverUrl}};
          if(loaded.delivery)snapshot.delivery={...loaded.delivery};
          const savedDetail=cache.detail(p);
          if(savedDetail?.cleanup){
            const saved=savedDetail.cleanup;
            snapshot.cleanup={...saved,expires:cleanupPlanExpiry(p.path,saved.id)};
          }
          snapshot.remoteCheck=savedDetail?.remoteCheck;
          if(existsSync(goalFile))snapshot.lastGoal=JSON.parse(readFileSync(goalFile,'utf8'));
          if(snapshot.delivery)snapshot.delivery.history=recentDeliveries([...storedDelivery(p),...state.history.filter(h=>h.project===p.id && h.action==='deliver')].sort((a,b)=>b.at.localeCompare(a.at)));
          return json(res,200,snapshot);
        }
        if(req.method==='POST' && ['package-app','update-app'].includes(action)){
          if(!['应用','游戏'].includes(p.type)||await realpath(p.path)!==p.path)throw Error('项目类型或目录已变化');
          if(operations.has(p.id))throw Error('当前项目有操作正在执行');
          const input=await body(req);
          operations.add(p.id);
          try{
            if(action==='package-app'){
              const receipt=await packageApplication(p);record(p,'deliver',receipt);return json(res,200,receipt);
            }
            const plan=await prepareRelease(p.path);
            const servers=plan.targets.filter(t=>t.kind==='server');
            const targets=servers.length||input.serverOnly?servers:plan.targets;
            if(!targets.length)return json(res,200,{...plan,targets,summary:input.serverOnly?'尚未核对到可更新的服务器。'+plan.summary:plan.summary});
            if(targets.length>1||targets[0].environment==='local-test')return json(res,200,{...plan,targets});
            const receipt=await confirmRelease(p.path,targets[0].id);
            record(p,'deliver',receipt);return json(res,200,receipt);
          }finally{operations.delete(p.id)}
        }
        if(req.method==='POST' && action==='prepare-release'){
          if(p.type==='自媒体'||await realpath(p.path)!==p.path)throw Error('项目类型或目录已变化');
          const existing=releasePreparations.get(p.id);
          if(existing)return json(res,200,await existing);
          if(operations.has(p.id))throw Error('当前项目有其他操作正在执行');
          operations.add(p.id);
          const job=prepareRelease(p.path).finally(()=>{
            operations.delete(p.id);releasePreparations.delete(p.id);
          });
          releasePreparations.set(p.id,job);
          return json(res,200,await job);
        }
        if(req.method==='POST' && ['confirm-release','disk','clean-plan','clean','review','prune','deliver','commit-plan','commit','git-init'].includes(action)){
          if(p.type==='自媒体'||await realpath(p.path)!==p.path)throw Error('项目类型或目录已变化');
          const data=await body(req);
          const key=p.id;
          if(operations.has(key))throw Error('项目操作进行中，请稍后重试');
          operations.add(key);
          try {
            const handlers={
              'confirm-release':async()=>{const receipt=await confirmRelease(p.path,data.id);record(p,'deliver',receipt);return receipt},
              'git-init':()=>initRepository(p.path),'commit-plan':()=>commitPlan(p.path),commit:()=>commitVersion(p.path,data),disk:()=>disk(p.path,data.scope),'clean-plan':()=>cleanPlan(p.path,data.scope),clean:()=>clean(p.path,data.id),review:async()=>({...await review(p.path,true),git:await gitInfo(p.path)}),prune:async()=>({out:await prune(p.path,data.id),git:await gitInfo(p.path)}),deliver:async()=>{const result=await deliver(p.path,data.key);record(p,'deliver',result);return result}};
            const direct=['disk','clean-plan','confirm-release'].includes(action);
            if(action==='disk'&&!data.fresh){
              const saved=cache.detail(p);
              const usage=data.scope==='.'?saved?.snapshot.disk:new Map(saved?.scopes).get(data.scope);
              if(usage)return json(res,200,usage);
            }
            const result=direct?await handlers[action]():await managementTask(p.path,action,handlers[action],action==='deliver'?data.key:'');
            if(action==='clean-plan'){
              cache.patch(p,saved=>{saved.cleanup=result});
            }else if(action==='clean'){
              const usage=result.usage.scope==='.'?result.usage:await disk(p.path,'.');
              cache.patch(p,saved=>{saved.snapshot.disk=usage;saved.scopes=[];delete saved.cleanup});
            }else if(action==='disk'){
              cache.patch(p,saved=>{
                if(result.scope==='.')saved.snapshot.disk=result;
                else saved.scopes=[...new Map(saved.scopes).set(result.scope,result)].slice(-100);
              });
            }else if(action==='git-init'||result.git||action==='commit'){
              cache.patch(p,({snapshot})=>{
                snapshot.git=action==='git-init'?result:result.git||{...snapshot.git,branch:result.branch,head:result.head};
              });
            }
            return json(res,200,result);
          }finally{operations.delete(key)}
        }
        if(req.method==='GET' && match[2]==='runtime') return json(res,200,runtime(p));
        if(req.method==='POST' && action==='start'){
          const job=start(p);
          if(req.headers.prefer==='respond-async'){
            job.catch(()=>{}); // The recorded result is available through the runtime endpoints.
            return json(res,202,runtime(p));
          }
          return json(res,200,await job);
        }
        if(req.method==='POST' && match[2]==='stop') return json(res,200,await stop(p));
      }
      return json(res,404,{error:'未知操作'});
    }
    if(req.method==='GET'&&/^\/game-admin\/[a-f0-9]{24}$/.test(route)){
      return res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','X-Frame-Options':'SAMEORIGIN','Content-Security-Policy':"frame-ancestors 'self'"}).end(localIndex());
    }
    res.setHeader('X-Frame-Options','DENY');
    res.setHeader('Content-Security-Policy',"frame-ancestors 'none'");
    if((route==='/' || route==='/index.html') && req.method==='GET') return res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'}).end(localIndex());
    await files(req,res);
  } catch(error){if(!res.headersSent&&!res.destroyed)json(res,400,{error:error.message});else res.destroy();}
});
function openBrowser() {
  if(!process.argv.includes('--open')) return;
  const [cmd,...args]=process.platform==='darwin'?['open',origin]:process.platform==='win32'?['rundll32','url.dll,FileProtocolHandler',origin]:['xdg-open',origin];
  const opener=spawn(cmd,args,{stdio:'ignore',detached:true});
  opener.on('error',e=>console.error(e.message));opener.unref();
}
async function reuseWorkbench(){
  if(!process.argv.includes('--open'))return false;
  const current=await workbenchOrigin(path.dirname(here)).catch(()=>null);
  if(!current)return false;
  origin=current;
  console.log(origin);openBrowser();
  return true;
}
server.on('error',async err=>{
  if(err.code==='EADDRINUSE' && process.argv.includes('--open') && !process.env.WORKBENCH_PORT){
    if(!await reuseWorkbench())server.listen(0,'127.0.0.1');
    return;
  }
  console.error('工作台启动失败：'+err.message);process.exitCode=1;
});
server.once('listening',()=>{
  origin='http://127.0.0.1:'+server.address().port;
  registerWorkbench(path.dirname(here),process.env.WORKBENCH_PUBLIC_ORIGIN||origin,instance);
  console.log(origin);openBrowser();
});
if(!await reuseWorkbench())server.listen(port,'127.0.0.1');
