import React,{useEffect,useState} from 'react';
import {audit,forecastRetirement} from './merge';
import {Btn,Panel} from '../shared';
import {sources,dispositions} from './fixtures';

const progress={
 'merge.inventory':'正在盘点代码来源',
 'merge.compare':'正在比较独有改动',
 'merge.plan':'正在生成合并计划',
 'merge.apply':'正在执行合并与处置计划',
 'merge.verify':'正在逐项核对结果',
 'merge.retire':'正在评估分支与工作树'
};

function Reconciliation({p,s,report,ledger,confirm}){
 const [deferred,setDeferred]=useState([]);

 const pending=report.rows.filter(row=>!row.verified);
 const selected=pending.filter(row=>row.recommendation?.method&&!deferred.includes(row.item_id));
 const decisions=Object.fromEntries(selected.map(row=>[row.item_id,row.recommendation.method]));
 const forecast=forecastRetirement(p,s,decisions);
 const [keep,setKeep]=useState([]);
 const cleanup=forecast.filter(row=>row.eligible);
 const cleanupIds=cleanup.filter(row=>!keep.includes(row.id)).map(row=>row.id);
 const done=report.rows.filter(row=>row.verified);
 const issues=[...report.conflicts,...report.unread_sources,...report.new_or_changed,...report.unexpected_target_changes];
 const names=Object.fromEntries(sources.map(source=>[source.id,source.name]));
 return <section className="aw-merge-result" aria-label="合并结果">
  <h3>{pending.length?'整理方案':'合并结果'}</h3>
  <p role="status" className="aw-merge-summary">已合入 {report.counts.merged} 项 · 已核对 {done.length} / {report.counts.total} 项</p>
  {issues.map((issue,index)=><p key={index}>待复查来源或差异：{issue}</p>)}
  {pending.length>0&&<><h4>未核对的代码 · {pending.length} 项</h4>{pending.map(row=>{
   const item=ledger.find(entry=>entry.id===row.item_id);
   const suggestion=row.recommendation;
   return <article className="aw-block aw-review-item" key={row.item_id}>
    <label>{suggestion?.method&&<input type="checkbox" checked={!deferred.includes(row.item_id)} onChange={e=>setDeferred(e.target.checked?deferred.filter(id=>id!==row.item_id):[...deferred,row.item_id])}/>}<b><code>{row.path}</code></b></label>
    <p>{suggestion?.advice||'重新盘点并比较差异。'}</p>
    <details><summary>未核对原因</summary><small>{names[item?.source]} · {row.reason}</small></details>
   </article>;
  })}
   {cleanup.length>0&&<div className="aw-block"><h4>核对通过后清理 · {cleanupIds.length} 项</h4>
    {cleanup.map(row=><div key={row.id} className="aw-review-item"><label><input type="checkbox" checked={!keep.includes(row.id)} onChange={e=>setKeep(e.target.checked?keep.filter(id=>id!==row.id):[...keep,row.id])}/>{row.kind} · <code>{row.name}</code></label></div>)}
    <details><summary>清理与保留依据</summary>{forecast.map(row=><div className="aw-block" key={row.id}><b>{row.name}</b><small>{row.eligible?'预计清理':'保留'} · {row.reason}</small></div>)}</details>
   </div>}
   {pending.some(row=>row.recommendation?.method)&&<Btn kind="dark" disabled={!selected.length} onClick={()=>confirm(decisions,forecast,cleanupIds)}>{cleanupIds.length?'确认整理并清理':'确认整理'}</Btn>}</>}
  {report.scope_verdict==='reconciled'&&<p>本次范围已全部核对。</p>}
  {done.length>0&&<details><summary>已核对的代码 · {done.length} 项</summary>{done.map(row=>
   <div className="aw-block" key={row.item_id}><b>{row.path}</b><small>{dispositions[row.disposition]} · {row.evidence_ref}</small></div>
  )}</details>}
 </section>;
}

function Retirement({review,result,run}){
 const [excluded,setExcluded]=useState([]);
 const rows=(review||result).source_results;
 const selected=review?rows.filter(row=>row.eligible&&!excluded.includes(row.id)).map(row=>row.id):[];
 return <section className="aw-merge-result" aria-label="分支与工作树清理">
  <h3>{review?'分支与工作树清理建议':'分支与工作树清理结果'}</h3>
  {rows.map(row=><article key={row.id} className="aw-block aw-review-item">
   <label>{review&&row.eligible&&<input type="checkbox" checked={!excluded.includes(row.id)} onChange={e=>setExcluded(e.target.checked?excluded.filter(id=>id!==row.id):[...excluded,row.id])}/>}
    <b>{row.kind} · <code>{row.name}</code></b></label>
   <small>{review?(row.eligible?'建议清理':'建议保留'):row.outcome} · {row.reason}</small>
  </article>)}
  {review&&rows.some(row=>row.eligible)&&<Btn kind="dark" disabled={!selected.length} onClick={()=>run('merge.retire',{mode:'confirm',preview_id:review.preview_id,source_ids:selected})}>确认清理（{selected.length} 项）</Btn>}
  {!review&&<Btn onClick={()=>run('merge.retire',{mode:'preview'})}>重新评估</Btn>}
 </section>;
}

export function MergeView({p,s,run}){
 function confirm(decisions,forecast,cleanupIds){
  const cleanupApproval=forecast.length?{source_ids:cleanupIds,ledger_id:s.merge.ledgerId,source_rev:s.merge.sourceRev,source_results:forecast}:undefined;
  run('merge.plan',{automatic:true,confirmed:true,cleanupApproval,ledger_id:s.merge.ledgerId,target_baseline:s.merge.head,decisions});
 }
 const active=s.pending?.params?.automatic;
 const current=s.tasks.find(task=>task.params?.automatic||task.action==='merge.retire');
 const error=!active && current?.result?.status==='failed' && current.result.gaps[0]?.reason;
 const review=s.merge.retirePreview?.source_results?s.merge.retirePreview:null;
 const result=s.merge.retireResult?.ledger_id===s.merge.ledgerId?s.merge.retireResult:null;
 const ready=s.merge.report?.scope_verdict==='reconciled';
 useEffect(()=>{
  if(ready&&!s.pending&&!review&&!result&&!error)run('merge.retire',{mode:'preview'});
 },[ready,review,result,s.pending,error,run]);
 function start(){
  const ids=sources.filter(source=>source.id!=='worktree'||!(s.merge.retired||s.merge.treeRemoved)).map(source=>source.id);
  run('merge.inventory',{automatic:true,source_ids:ids,target_ref:'master'});
 }
 return <Panel title="整理与合并代码" action={<Btn kind="dark" onClick={start} disabled={active}>{active?'进行中…':s.merge.report?'重新盘点':'开始'}</Btn>}>
   <p className="aw-muted">目标分支 <code>master</code> · 自动合并并核对遗漏</p>
   {active&&<p role="status">{progress[s.pending.action]}</p>}
   {error&&<p role="alert">{error}</p>}
  {!active&&s.merge.report&&<Reconciliation p={p} s={s} key={s.merge.ledgerId} report={audit(s.merge)} ledger={s.merge.ledger} confirm={confirm}/>}
  {!active&&(review||result)&&<Retirement key={review?.preview_id||'result'} review={review} result={result} run={run}/>}
 </Panel>;
}
