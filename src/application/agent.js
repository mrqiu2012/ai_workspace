import {scanDelivery,artifactKind} from './deliveryScan';
import prompts from './prompts.json';
import {MIB,branch,oldTree,revision,initialState,disk,git,localService,remoteService,cleanTargets} from './fixtures';
import {audit,mergeAction} from './merge';

export const labels={
 'app.inspect':'刷新项目总览','disk.inspect':'扫描目录与磁盘','git.inspect':'检查分支与 worktree','runtime.local':'检查本地服务','runtime.local.start':'运行本地服务','runtime.local.stop':'停止本地服务','runtime.remote':'检查服务器',
 'delivery.discover':'发现交付操作','delivery.build':'打包并回读产物','delivery.publish':'发布并核对渠道回执','delivery.deploy':'部署到目标环境','delivery.verify':'核验目标版本',
 'cleanup.plan':'分析清理候选','cleanup.apply':'按清单清理并复测','merge.inventory':'盘点代码来源','merge.compare':'比较独有代码','merge.plan':'预览合并计划','merge.apply':'执行选中改动','merge.verify':'核对遗漏','merge.retire':'整理旧来源'
};
function promptFor(p,s,action,a,id){
 const template=prompts[action];
 const def={root:p.path,repo:p.path,path:p.path,depth:2,baseline_id:'demo-previous',project_paths:[p.path,oldTree(p)],service_ids:['web'],target_ref:a.env||'master',source_roots_and_refs:a.source_ids||s.merge.scope||[],inventory_id:s.merge.inventory,ledger_id:s.merge.ledgerId,target_baseline:revision(s),attempt_id:a.attempt_id,source_state:revision(s),source_state_or_artifact:a.artifact_id||revision(s),operation_id:action,selected_paths:[p.path],retirement_actions:['预览或整理旧来源'],source_ids:[branch],revision:s.merge.plan?.revision,item_ids:s.merge.plan?.decisions.map(d=>d.item_id),...a};
 const instruction=template.instruction.replace(/\{(\w+)\}/g,(_,key)=>JSON.stringify(def[key]??'未指定'));
 return ['任务 '+id+' · '+action,'项目 '+p.name+' · 正式工作区 '+p.path,'模式：本机 Agent 模拟，仅操作当前项目的浏览器样例。','输入参数：'+JSON.stringify(a),instruction,'输出 data：'+template.fields,'附检查时间、证据和未覆盖项；写入前核对对象和基线。'].join('\n');
}
function taskEvent(id,seq,phase,message,at=new Date().toISOString()){
 return {task_id:id,seq,phase,message,observed_at:at};
}
export function newTask(p,s,action,params={}){
 const id=crypto.randomUUID();
 const at=new Date().toISOString();
 return {id,action,params,at,prompt:promptFor(p,s,action,params,id),events:[
  taskEvent(id,1,'queued','收到页面请求 · '+labels[action],at),
  taskEvent(id,2,'prompt_ready','提示词已填入项目、范围与参数',at)
 ]};
}
function inspectAction(p,s,act,a,id,now){
 if(act.startsWith('merge.'))return mergeAction(p,s,act,a,id);
 const scan=s.deliveryScan;
 const deliveryOperation={'delivery.build':'build','delivery.publish':'publish','delivery.deploy':a.input_kind==='已有包'?'deploy-artifact':'deploy-source'}[act];
 if(deliveryOperation&&!scan?.operations.some(op=>op.id===deliveryOperation))throw Error('扫描结果未识别此交付操作');
 switch(act){
 case 'disk.inspect':{const d=disk(s);if(a.path&&a.path!==p.path)d.nodes=d.nodes.filter(n=>n.path===a.path||n.parent===a.path);return d}
 case 'git.inspect':return git(p,s);
 case 'runtime.local':return localService(p,s);
 case 'runtime.local.start':
 case 'runtime.local.stop':{
  const start=act==='runtime.local.start';
  if(start&&s.localRunning===false)s.localVersion=revision(s);
  s.localRunning=start;
  return localService(p,s);
 }
 case 'runtime.remote':{
  const env=a.env||'测试环境',server=s.servers[env];
  if(a.access_url){
   const url=new URL(a.access_url);
   if(!['http:','https:'].includes(url.protocol)||url.username||url.password)throw Error('请输入 HTTP 或 HTTPS 服务地址');
   s.runtimeUrls={...s.runtimeUrls,[env]:url.href};
  }
  server.checked=now;
  return remoteService(p,s,env);
 }
 case 'delivery.discover':s.deliveryScan=scanDelivery(p);return s.deliveryScan;
 case 'delivery.build':{
  const kind=a.package_kind||'web';
  if(!scan.packages.some(pkg=>pkg.kind===kind))throw Error('未识别该类构建入口');
  const build={id,kind,version:revision(s),name:p.id+'-'+id.slice(0,6)+(kind==='client'?'.apk':'.zip'),bytes:24*MIB,digest:'demo:'+id};
  s.builds.unshift(build);
  return {source:{head:revision(s),dirty:true,change_fingerprint:'local-config-demo'},command_exit:0,log_ref:'模拟打包日志/'+id,artifacts:[{...build,path:'dist/'+build.name}]};
 }
 case 'delivery.publish':{
  const b=s.builds.find(x=>x.id===a.artifact_id);if(!b)throw Error('未找到指定产物');
  if(artifactKind(b)!=='client')throw Error('请使用客户端安装包');
  const entry={release_id:id,artifact_id:b.id,artifact_name:b.name,version:b.version,artifact_digest:b.digest,channel:a.channel,receipt:'receipt-'+id.slice(0,8),command_exit:0,verdict:'matched'};
  s.releases.unshift(entry);return entry;
 }
 case 'delivery.deploy':{
  const b=s.builds.find(x=>x.id===a.artifact_id);
  if(a.input_kind==='已有包'&&(!b||artifactKind(b)!=='web'))throw Error('请重新选择产物');
  const version=b?.version||revision(s),r={delivery_id:id,artifact_id:b?.id||null,artifact_name:b?.name||null,input_kind:a.input_kind,source_ref:version,artifact_digest:b?.digest||null,target:a.env,service_ids:['web'],expected_version:version,command_exit:0,verdict:'pending'};
  s.deployments.unshift(r);
  if(s.servers[a.env].state==='可达')s.servers[a.env].version=version;
  return r;
 }
 case 'delivery.verify':{
  const r=s.deployments.find(x=>x.delivery_id===a.delivery_id);if(!r)throw Error('未找到本次交付');
  const server=s.servers[r.target];r.observed_version=server.state==='可达'?server.version:null;
  r.verdict=r.observed_version===null?'unknown':r.observed_version===r.expected_version?'matched':'mismatch';server.checked=now;
  return {...r};
 }
 case 'cleanup.plan':{
  const items=cleanTargets.filter(c=>!s.cleaned.includes(c.path)&&(!a.path||a.path===p.path||c.path.startsWith(a.path+'/')||c.path===a.path)).map(c=>({...c,id:c.path,fingerprint:'fixture:'+c.path,bytes:c.size*MIB,in_use:!c.eligible,reason:c.name,rebuild_basis:c.eligible?'已有重建入口':null}));
  s.cleanupPlan={plan_id:id,scope:a.path||p.path,scan_id:disk(s).scan_id,before_free_bytes:(8192+s.cleaned.reduce((n,path)=>n+cleanTargets.find(c=>c.path===path).size,0))*MIB,items};
  s.cleanResult=null;return s.cleanupPlan;
 }
 case 'cleanup.apply':{
  if(s.cleanupPlan?.plan_id!==a.plan_id)throw Error('计划已变化，请重新分析');
  const scope=s.cleanupPlan.scope||a.path||p.path;
  const before=disk(s).total_bytes;
  const items=s.cleanupPlan.items.filter(c=>!c.eligible||a.selected_ids.includes(c.id)).map(c=>{
   const alreadyRemoved=s.cleaned.includes(c.path);
   const current=cleanTargets.find(target=>target.path===c.path);
   let reason=null;
   if(alreadyRemoved)reason='执行前已清理';
   else if(!current||current.size*MIB!==c.bytes)reason='执行前复查发现清理对象已变化';
   else if(!current.eligible)reason=current.name;
   else if(!c.eligible)reason=c.reason;
   const beforeBytes=alreadyRemoved?0:c.bytes;
   if(!reason)s.cleaned.push(c.path);
   return {id:c.id,outcome:reason?'跳过':'已清理',reason:reason||'已按计划移除',before_bytes:beforeBytes,after_bytes:reason?beforeBytes:0};
  });
  const after=disk(s).total_bytes;
  const freeBytes=(8192+cleanTargets.filter(c=>s.cleaned.includes(c.path)).reduce((sum,c)=>sum+c.size,0))*MIB;
  s.cleanResult={scope,items,directory_delta_bytes:after-before,volume_free_delta_bytes:freeBytes-s.cleanupPlan.before_free_bytes,measured_at:now};s.cleanupPlan=null;return s.cleanResult;
 }
 default:throw Error('未知动作 '+act);
 }
}
function record(p,s,t,parent=null){
 const now=new Date().toISOString();let data={},gaps=[],failed=false;
 try{data=structuredClone(inspectAction(p,s,t.action,t.params,t.id,now));if(data.connection_state==='不可达')gaps.push({scope:data.environment,reason:'模拟连接超时',next_check:'重新检查服务器'});if(data.unread_sources?.length||data.gaps?.length)gaps.push({scope:'代码来源',reason:'部分来源未读取',next_check:'补查来源'})}
 catch(error){failed=true;gaps=[{scope:t.action,reason:error.message,next_check:'检查输入并重试'}]}
 const result={schema_version:1,task_id:t.id,project_id:p.id,action:t.action,status:failed?'failed':gaps.length?'partial':'completed',observed_at:now,data,evidence:[{id:t.id.slice(0,8),source:'浏览器模拟器 · '+labels[t.action]}],gaps};
 const events=[...(t.events||[]),taskEvent(t.id,3,'executed',failed?'执行失败，已记录原因':'已执行模拟动作 '+t.action,now),taskEvent(t.id,4,'result',gaps.length?'已记录返回和覆盖缺口':'结构化结果已记录',now)];
 s.tasks.unshift({...t,parent,events,result});return result;
}
function nextMergeTask(p,s,task,result){
 const m=s.merge;
 if(result.status==='failed')return null;
 const runId=task.params.run_id||task.id;
 function next(action,params){
  const approval=task.params.cleanupApproval;
  return newTask(p,s,action,{...(approval?{cleanupApproval:approval}:{}),...params,automatic:true,run_id:runId});
 }
 switch(task.action){
  case 'merge.inventory':
   return next('merge.compare',{inventory_id:m.inventory});
  case 'merge.compare':{
   // Only independent committed fixes can be adopted without asking for intent.
   const unresolved=new Set(audit(m).unmapped_ids);
   const candidates=m.ledger.filter(item=>
    item.layer==='已提交' && unresolved.has(item.id) && !m.receipts[item.id]
   );
   if(!candidates.length||m.unread.length)return next('merge.verify',{attempt_id:runId});
   const decisions=Object.fromEntries(candidates.map(item=>[item.id,'merged']));
   return next('merge.plan',{ledger_id:m.ledgerId,target_baseline:revision(s),decisions});
  }
  case 'merge.plan':
   return next('merge.apply',{plan_id:m.plan.plan_id});
  case 'merge.verify':{
   if(result.data.scope_verdict!=='reconciled')return null;
   const approval=task.params.cleanupApproval;
   if(!approval)return next('merge.retire',{mode:'preview'});
   if(!approval.source_ids.length){
    m.retireResult={ledger_id:m.ledgerId,source_results:approval.source_results.map(row=>({...row,outcome:row.eligible?'未选清理':'保留'}))};
    return null;
   }
   m.retirePreview={...approval,preview_id:runId,head:task.params.applied_head};
   return next('merge.retire',{mode:'confirm',preview_id:runId,source_ids:approval.source_ids});
  }
  case 'merge.apply':
   return next('merge.verify',{attempt_id:task.id,applied_head:revision(s)});
  default:
   return null;
 }
}
export function finish(p,state,t){
 const s=structuredClone(state);
 if(s.tasks.some(x=>x.id===t.id)){s.pending=null;return s}
 function sub(action,params){return record(p,s,newTask(p,s,action,params),t.id)}
 if(t.action==='app.inspect'){
  const results=['disk.inspect','git.inspect','runtime.local','runtime.remote','delivery.discover'].map(action=>sub(action,action==='runtime.remote'?{env:'测试环境'}:{}));
  const now=new Date().toISOString(),gaps=results.flatMap(r=>r.gaps);
  s.tasks.unshift({...t,events:[...(t.events||[]),taskEvent(t.id,3,'inspect','五个观测区块均已返回',now),taskEvent(t.id,4,'result','汇总当前观测及缺口',now)],result:{schema_version:1,task_id:t.id,project_id:p.id,action:t.action,status:gaps.length?'partial':'completed',observed_at:now,data:{root:p.path,sections:results.map(r=>({name:r.action,task_id:r.task_id,status:r.status,observed_at:r.observed_at,result_ref:r.task_id})),links:[{service_id:'web',worktree_path:p.path,branch:'master'}]},evidence:results.map(r=>({id:r.task_id,source:r.action})),gaps}});
 }else{
  if(t.action==='cleanup.plan')sub('disk.inspect',{path:t.params.path||p.path,depth:1});
  const r=record(p,s,t,t.params.run_id||null);
  if(t.params.automatic && t.action.startsWith('merge.')){
   s.pending=nextMergeTask(p,s,t,r);
   return s;
  }
  if(r.status==='completed'&&t.action==='delivery.deploy')sub('delivery.verify',{delivery_id:t.id,env:t.params.env,target_ref:t.params.target_ref,expected_version:r.data.expected_version});
  if(r.status==='completed'&&t.action==='merge.apply'&&r.data.baseline_check==='matched')sub('merge.verify',{attempt_id:t.id});
  if(r.status==='completed'&&t.action==='cleanup.apply')sub('disk.inspect',{path:p.path});
 }
 s.pending=null;return s;
}
export function boot(p){
 const s=initialState(p);
 return finish(p,s,newTask(p,s,'app.inspect'));
}

