import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline';
import {codexCommand} from './codex-environment.mjs';
import {env,executable} from './launch-plan.mjs';

// Use the installed Codex protocol so Codex owns its indexes, transcripts and deletion semantics.
export async function withThreadClient(work,options={}){
  const command=options.command||await codexCommand(await executable('codex'));
  const child=spawn(command.bin,[...command.prefix,'app-server','--stdio'],{env:{...env,...options.env},stdio:['pipe','pipe','ignore'],windowsHide:true});
  const finished=new Promise(resolve=>child.once('close',resolve));
  const pending=new Map();
  let sequence=0,closed=false;
  function fail(){
    closed=true;
    for(const request of pending.values())request.reject(Error('本机 Codex 连接已断开，请重新核对。'));
  }
  child.once('error',fail);child.once('exit',fail);child.stdin.on('error',fail);
  const lines=createInterface({input:child.stdout});
  lines.on('line',line=>{
    let data;
    try{data=JSON.parse(line)}catch{return}
    const request=pending.get(data.id);
    if(!request)return;
    if(data.error)request.reject(Error(data.error.message||'Codex 操作失败'));else request.resolve(data.result);
  });
  async function rpc(method,params){
    if(closed)throw Error('本机 Codex 不可用');
    const id=++sequence;
    let timer;
    try{
      return await new Promise((resolve,reject)=>{
        pending.set(id,{resolve,reject});
        timer=setTimeout(()=>reject(Error('Codex 响应超时，请重新核对。')),30000);
        child.stdin.write(JSON.stringify({id,method,params})+'\n');
      });
    }finally{clearTimeout(timer);pending.delete(id)}
  }
  try{
    await rpc('initialize',{clientInfo:{name:'project_workbench',version:'1.0'},capabilities:{experimentalApi:true}});
    child.stdin.write('{"method":"initialized"}\n');
    return await work(rpc);
  }finally{
    lines.close();child.stdin.end();
    const timeout=setTimeout(()=>child.kill(),1000);
    try{await finished}finally{clearTimeout(timeout)}
  }
}

const sources=['cli','vscode','exec','appServer','subAgent','subAgentReview','subAgentCompact','subAgentThreadSpawn','subAgentOther','unknown'];
async function list(rpc,filter){
  const rows=[];
  for(const archived of [false,true]){
    let cursor=null;
    do{
      const page=await rpc('thread/list',{...filter,archived,cursor,limit:100,sourceKinds:sources,modelProviders:[],useStateDbOnly:!filter.cwd});
      rows.push(...page.data);
      cursor=page.nextCursor;
    }while(cursor);
  }
  return rows;
}

export async function listCodexProjects(rpc){
  let cursor=null;
  const projects=[];
  do{
    const page=await rpc('project/list',{cursor,limit:100});
    projects.push(...page.data);
    cursor=page.nextCursor;
  }while(cursor);
  return projects;
}

export async function matchingProjects(rpc,roots){
  const entries=await listCodexProjects(rpc);
  return entries.filter(p=>p.roots.some(r=>roots.includes(r.path)))
    .map(p=>({id:p.id,name:p.name,paths:p.roots.map(r=>r.path).sort()}))
    .sort((a,b)=>a.id.localeCompare(b.id));
}

export async function projectThreads(rpc,roots,projectIds=[]){
  const found=new Set(), ordered=[];
  const visit=async t=>{
    if(found.has(t.id)||t.ephemeral)return;
    if(t.projectId?!projectIds.includes(t.projectId):!roots.includes(t.cwd))throw Error('有关联子会话属于其他目录，无法单独删除本项目会话。');
    if(t.status?.type==='active')throw Error('项目有会话正在执行，请待其结束后再删除。');
    found.add(t.id);
    for(const filter of [{parentThreadId:t.id},{attachedToThreadId:t.id}]){
      for(const child of await list(rpc,filter))await visit(child);
    }
    ordered.push({id:t.id,title:(t.name||t.preview||'未命名会话').slice(0,100),updatedAt:t.updatedAt});
  };
  for(const projectId of projectIds){
    for(const thread of await list(rpc,{projectId}))await visit(thread);
  }
  for(const thread of await list(rpc,{cwd:roots})){
    if(!thread.projectId||projectIds.includes(thread.projectId))await visit(thread);
  }
  return ordered;
}
