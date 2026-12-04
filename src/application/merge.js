import {changes,sources,revision,branch,oldTree,dispositions,git,localService} from './fixtures.js';

const suggestions={
 W1:{reason:'日报日期修正只在工作树中，尚未暂存，之前合入的提交未包含这段改动。',method:'merged',advice:'将日期边界修正合入 master，再回读目标文件核对改动。'},
 U1:{reason:'跨日回归测试是未跟踪文件，没有进入任何提交。',method:'merged',advice:'将测试文件加入 master，核对目标中是否包含原测试内容。'},
 S1:{reason:'查询时间范围改动只保存在 stash 中，尚未确认要并入当前版本。',method:'kept',advice:'保留这份 stash，回读其中的查询改动并记录引用。'},
 F1:{reason:'历史源码快照含有独有的二进制图标，提交记录无法说明它的去向。',method:'archived',advice:'将图标复制到归档区，核对内容指纹并保留原件。'}
};

export function audit(m){
 const rows=m.ledger.map(item=>{
   const receipt=m.receipts[item.id];
   let found=null,ref=null;
   switch(receipt?.method){
    case 'merged': found=m.targetFiles[item.id];ref='master:'+item.path;break;
    case 'kept': found=m.sourceFiles[item.id];ref=item.source+':'+item.path;break;
    case 'archived': found=m.archive[item.id];ref='archive/'+item.path;break;
    case 'discarded': found=receipt.approvedProof;ref='用户决定 '+receipt.plan;break;
   }
   const verified=Boolean(receipt && item.proof!=null && found===item.proof);
   let suggestion=suggestions[item.id];
   if(m.conflicts.includes(item.path)||!item.proof||m.sourceFiles[item.id]!==item.proof||receipt&&!verified){
    suggestion={reason:'来源、目标或已有回执与本轮基线不一致。',advice:'保留现场，重新盘点并比较差异。'};
   }
   return {item_id:item.id,path:item.path,layer:item.layer,disposition:verified?receipt.method:'pending',verified,evidence_ref:verified?ref:null,reason:verified?null:suggestion?.reason||item.layer+'尚未核实去向',recommendation:verified?null:suggestion};
 });
 const counts=Object.fromEntries(Object.keys(dispositions).map(k=>[k,rows.filter(row=>row.disposition===k).length]));
 const unmapped=rows.filter(r=>!r.verified).map(r=>r.item_id);
 const drift=m.ledger.filter(i=>m.sourceFiles[i.id]!==i.proof).map(i=>i.path);
 return {ledger_id:m.ledgerId,rows,counts:{total:rows.length,...counts},unmapped_ids:unmapped,new_or_changed:drift,unread_sources:m.unread,conflicts:m.conflicts,unexpected_target_changes:[],scope_verdict:unmapped.length||drift.length||m.conflicts.length||m.unread.length?'incomplete':'reconciled'};
}
function retirementRows(p,s){
 const m=s.merge,repo=git(p,s),report=audit(m);
 const ready=m.report&&m.ledgerId&&report.scope_verdict==='reconciled';
 const unsafe=ready?[]:['代码尚未全部核对或来源已变化'];
 const treeItems=m.ledger.filter(item=>item.source==='worktree');
 const verifiedElsewhere=new Set(report.rows.filter(row=>row.verified&&['merged','archived'].includes(row.disposition)).map(row=>row.item_id));
 const rows=[];
 for(const tree of repo.worktrees){
  const blockers=[...unsafe];
  if(tree.path===p.path)blockers.push('当前项目的正式工作区');
  else{
   if(!m.scope?.includes('worktree')||changes.some(i=>i.source==='worktree'&&!treeItems.some(item=>item.id===i.id)))blockers.push('本轮未覆盖此工作树');
   if(treeItems.some(item=>!verifiedElsewhere.has(item.id)))blockers.push('工作树内仍有仅在原处保留或未核实的改动');
   const files=[...tree.staged,...tree.unstaged,...tree.untracked];
   if(files.some(path=>!treeItems.some(item=>item.path===path&&verifiedElsewhere.has(item.id))))blockers.push('存在未在目标或归档中核实的文件');
   if(Object.keys(m.sourceFiles).some(key=>!changes.some(item=>item.id===key)))blockers.push('来源出现盘点清单外的新内容');
   if(localService(p,s).services.some(svc=>svc.state==='运行中'&&(svc.cwd===tree.path||svc.cwd.startsWith(tree.path+'/'))))blockers.push('本地服务正在使用此目录');
  }
  rows.push({id:'tree:'+tree.path,kind:'工作树',name:tree.path,oid:tree.head,eligible:!blockers.length,blockers,reason:blockers.join('；')||'独有改动已在目标或归档中回读核实，此目录没有运行服务。'});
 }
 for(const ref of repo.branches.filter(b=>!b.ref.startsWith('origin/'))){
  const blockers=[...unsafe];
  if(ref.ref==='master')blockers.push('当前合并目标分支');
  else{
   if(ref.worktree_paths.length)blockers.push('仍有工作树检出此分支');
   if(!repo.branches.some(other=>['master','origin/master'].includes(other.ref)&&other.oid===ref.oid))blockers.push('改动去向已核对，但原提交历史尚无完整覆盖证明');
  }
  rows.push({id:'branch:'+ref.ref,kind:'本地分支',name:ref.ref,oid:ref.oid,eligible:!blockers.length,blockers,reason:blockers.join('；')||'分支顶端提交已有主线引用保留，且没有工作树检出。'});
 }
 return rows;
}

// Rehearse the proposed decisions on isolated fixture data. The real run still
// audits its destinations and rechecks every cleanup candidate before removal.
export function forecastRetirement(p,s,decisions){
 if(!Object.keys(decisions).length)return [];
 const simulation={...s,merge:structuredClone(s.merge)};
 const apply=(act,params)=>mergeAction(p,simulation,'merge.'+act,params,'forecast-'+act);
 const plan=apply('plan',{ledger_id:s.merge.ledgerId,target_baseline:revision(s),confirmed:true,decisions});
 apply('apply',{plan_id:plan.plan_id});
 const report=apply('verify',{});
 return report.scope_verdict==='reconciled'?retirementRows(p,simulation):[];
}

export function mergeAction(p,s,act,a,id){
 const m=s.merge;
 switch(act){
 case 'merge.inventory':{
  const ids=a.source_ids.filter(v=>sources.some(k=>k.id===v)&&!((m.retired||m.treeRemoved)&&v==='worktree'));
  if(!ids.length)throw Error('请选择至少一个可读来源');
  Object.assign(m,{inventory:id,scope:ids,phase:'inventory',ledger:[],ledgerId:null,plan:null,report:null,retirePreview:null,retireResult:null,unread:ids.includes('copy')&&a.unread?['copy']:[],conflicts:[]});
  return {inventory_id:id,target_baseline:revision(s),scope:ids,sources:sources.filter(v=>ids.includes(v.id)).map(v=>({...v,path_or_ref:v.id==='worktree'?oldTree(p):v.name,coverage:m.unread.includes(v.id)?'unread':'complete',oid:v.id==='worktree'?'b62fe19':v.id==='stash'?'81bc923':null})),exclusions:sources.filter(v=>!ids.includes(v.id)).map(v=>v.name),gaps:m.unread};
 }
 case 'merge.compare':
  if(!m.inventory)throw Error('请先盘点来源');
  m.ledger=changes.filter(i=>m.scope.includes(i.source)&&!m.unread.includes(i.source)).map(i=>({...i,proof:m.sourceFiles[i.id]}));
  m.ledgerId=id;m.phase='compare';m.report=null;m.plan=null;m.conflicts=[];
  return {ledger_id:id,inventory_id:m.inventory,items:m.ledger.map(i=>({item_id:i.id,source_id:i.source,layer:i.layer,path:i.path,commit_oid:i.oid??null,source_digest:i.proof,change_kind:i.layer==='未跟踪'?'新增':'修改'})),gaps:m.unread};
 case 'merge.plan':{
  if(!m.ledgerId||!m.ledger.length)throw Error('请先比较来源差异');
  if(a.ledger_id&&a.ledger_id!==m.ledgerId||a.target_baseline&&a.target_baseline!==revision(s))throw Error('对账基线已变化，请重新盘点');
  if(a.confirmed){
   const rows=audit(m).rows;
   for(const [key,method] of Object.entries(a.decisions)){
    const row=rows.find(r=>r.item_id===key);
    if(!row||row.verified||!row.recommendation?.method||method!==row.recommendation.method)throw Error('建议已变化，请重新盘点');
   }
  }
  const dec=Object.fromEntries(m.ledger.map(i=>[i.id,a.decisions[i.id]||'pending']));
  const resolved=audit(m).rows.filter(r=>r.verified).map(r=>r.item_id);
  const selected=Object.entries(dec).filter(([k,v])=>!resolved.includes(k)&&v!=='pending');
  if(!selected.length)throw Error('请为至少一项未核对代码选择去向');
  m.plan={plan_id:id,ledger_id:m.ledgerId,revision:m.sourceRev,target_baseline:revision(s),decisions:selected.map(([item_id,method])=>({item_id,method,destination:method==='merged'?'master':method==='archived'?'模拟归档区':method==='kept'?'来源位置':'用户明确舍弃'})),undecided_ids:Object.keys(dec).filter(k=>dec[k]==='pending'&&!resolved.includes(k))};
  m.phase='plan';m.retirePreview=null;return m.plan;
 }
 case 'merge.apply':{
  if(!m.plan||m.plan.plan_id!==a.plan_id||m.phase!=='plan')throw Error('请重新预览本轮计划');
  if(a.scenario==='基线变化'){
   m.sourceRev++;
   const first=m.ledger.find(i=>!m.receipts[i.id])||m.ledger[0];
   if(first)m.sourceFiles[first.id]=first.proof+' · 来源修订 '+m.sourceRev;
  }
  if(m.plan.revision!==m.sourceRev||m.plan.target_baseline!==revision(s)||m.plan.decisions.some(d=>m.sourceFiles[d.item_id]!==m.ledger.find(i=>i.id===d.item_id)?.proof)){m.phase='stale';return {plan_id:a.plan_id,baseline_check:'changed',completed_ids:[],remaining_ids:m.plan.decisions.map(d=>d.item_id),reason:'来源基线变化，需重新比较'};}
  const results=[];m.conflicts=[];
  for(const d of m.plan.decisions){
   const i=m.ledger.find(x=>x.id===d.item_id);
   if(a.scenario==='遇到冲突'&&d.method==='merged'){m.conflicts=[i.path];break}
   if(d.method==='merged')m.targetFiles[i.id]=i.proof;
   if(d.method==='archived')m.archive[i.id]=i.proof;
   m.receipts[i.id]={method:d.method,plan:a.plan_id,approvedProof:i.proof};
   results.push({item_id:i.id,action:d.method,outcome:'executed'});
  }
  if(results.some(r=>r.action==='merged'))m.head='demo-'+id.slice(-6);
  m.phase='applied';return {attempt_id:id,plan_id:a.plan_id,baseline_check:'matched',results,completed_ids:results.map(r=>r.item_id),conflicts:m.conflicts,remaining_ids:m.ledger.filter(i=>!m.receipts[i.id]).map(i=>i.id)};
 }
 case 'merge.verify':
  if(!m.ledgerId)throw Error('尚无对账基线');
  m.report=audit(m);m.phase='verified';m.retirePreview=null;return m.report;
 case 'merge.retire':{
  const rows=retirementRows(p,s);
  if(a.mode==='preview'){
   m.retirePreview={preview_id:id,ledger_id:m.ledgerId,head:revision(s),source_rev:m.sourceRev,source_results:rows};
   return {mode:a.mode,...m.retirePreview};
  }
  const preview=m.retirePreview;
  if(a.mode!=='confirm'||!preview?.preview_id||preview.preview_id!==a.preview_id||!a.source_ids?.length)throw Error('请重新评估并确认清理对象');
  const selected=new Set(a.source_ids);
  if([...selected].some(key=>!preview.source_results.some(item=>item.id===key&&item.eligible)))throw Error('确认范围超出本次清理建议');
  const changed=preview.ledger_id!==m.ledgerId||preview.head!==revision(s)||preview.source_rev!==m.sourceRev;
  const results=preview.source_results.map(previous=>{
   const current=rows.find(item=>item.id===previous.id);
   if(!selected.has(previous.id))return {...(current||previous),outcome:previous.eligible?'未选清理':'保留'};
   if(changed||!current||current.oid!==previous.oid||!current.eligible)return {...previous,outcome:'跳过',reason:current?.blockers.join('；')||'对象或对账基线已变化，请重新评估'};
   if(current.kind==='工作树')m.treeRemoved=true;
   else m.removedBranches=[...(m.removedBranches||[]),current.name];
   return {...current,outcome:'已清理'};
  });
  const remaining=new Set(retirementRows(p,s).map(row=>row.id));
  for(const row of results){
   if(row.outcome==='已清理'&&remaining.has(row.id)){row.outcome='待核验';row.reason='复查时对象仍存在'}
  }
  m.retirePreview=null;
  m.retireResult={mode:a.mode,preview_id:a.preview_id,ledger_id:m.ledgerId,source_results:results};
  return m.retireResult;
 }
 default:throw Error('无法识别的合并动作');
 }
}

