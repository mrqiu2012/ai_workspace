import test from 'node:test';
import assert from 'node:assert/strict';
import {initialState} from '../src/application/fixtures.js';
import {mergeAction,audit} from '../src/application/merge.js';

function fixture(ids=['worktree'],unread=false){
  const project={id:'test',path:'/example/app'};
  const state=initialState(project);
  let seq=0;
  const run=(action,params={})=>mergeAction(project,state,'merge.'+action,params,'task-'+(++seq));
  run('inventory',{source_ids:ids,unread});
  run('compare');
  const apply=(decisions,scenario='正常执行')=>{
    const plan=run('plan',{decisions});
    return run('apply',{plan_id:plan.plan_id,scenario});
  };
  return {state,run,apply};
}
test('合并两个提交后保留工作区差异，原处保留测试会阻止移除来源',()=>{
  const {run,apply}=fixture();
  apply({C1:'merged',C2:'merged'});
  assert.deepEqual(run('verify').unmapped_ids,['W1','U1']);
  apply({W1:'merged',U1:'kept'});
  const report=run('verify');
  assert.equal(report.scope_verdict,'reconciled');
  assert.equal(report.counts.merged,3);
  assert.equal(report.counts.kept,1);
  assert.equal(run('retire',{mode:'preview'}).source_results.find(row=>row.id==='tree:/example/app-review').eligible,false);
});
test('再核验读取实际目标内容；返回成功的历史记录不能掩盖丢失代码',()=>{
  const {state,run,apply}=fixture();
  apply({C1:'merged',C2:'merged',W1:'merged',U1:'archived'});
  assert.equal(run('verify').scope_verdict,'reconciled');
  delete state.merge.targetFiles.C2;
  assert.deepEqual(run('verify').unmapped_ids,['C2']);
});
test('未读来源即使没有已知缺项也不可标成已对账',()=>{
  const {run,apply}=fixture(['worktree','copy'],true);
  apply({C1:'merged',C2:'merged',W1:'merged',U1:'archived'});
  const report=run('verify');
  assert.equal(report.counts.pending,0);
  assert.deepEqual(report.unread_sources,['copy']);
  assert.equal(report.scope_verdict,'incomplete');
});
test('基线漂移阻止执行并要求重新比较，冲突保留已执行项',()=>{
  const {state,run,apply}=fixture();
  assert.equal(apply({C1:'merged'},'基线变化').baseline_check,'changed');
  assert.equal(state.merge.phase,'stale');
  assert.equal(audit(state.merge).new_or_changed.length,1);
  run('compare');
  apply({C1:'archived',C2:'merged'},'遇到冲突');
  const report=run('verify');
  assert.equal(report.counts.archived,1);
  assert.equal(report.conflicts.length,1);
  assert.equal(report.unmapped_ids.includes('C2'),true);
});

test('核对完成后分别评估分支与工作树，仅清理本轮确认的对象',()=>{
 const {state,run,apply}=fixture();
 apply({C1:'merged',C2:'merged',W1:'merged',U1:'merged'});
 run('verify');
 const preview=run('retire',{mode:'preview'});
 const tree=preview.source_results.find(row=>row.kind==='工作树'&&row.eligible);
 const safe=preview.source_results.find(row=>row.kind==='本地分支'&&row.eligible);
 assert.ok(tree&&safe);
 assert.equal(preview.source_results.find(row=>row.name==='fix/report-sync').eligible,false);
 assert.throws(()=>run('retire',{mode:'confirm',preview_id:preview.preview_id,source_ids:['branch:master']}));
 run('retire',{mode:'confirm',preview_id:preview.preview_id,source_ids:[tree.id]});
 assert.equal(state.merge.treeRemoved,true);
 assert.equal(state.merge.removedBranches,undefined);
 const again=run('retire',{mode:'preview'});
 assert.ok(!again.source_results.some(row=>row.id===tree.id));
 assert.ok(again.source_results.some(row=>row.name==='fix/report-sync'&&!row.eligible));
 run('retire',{mode:'confirm',preview_id:again.preview_id,source_ids:[safe.id]});
 assert.deepEqual(state.merge.removedBranches,[safe.name]);
});
test('预览后来源内容变化，确认时跳过清理',()=>{
 const {state,run,apply}=fixture();
 apply({C1:'merged',C2:'merged',W1:'merged',U1:'merged'});
 run('verify');
 const preview=run('retire',{mode:'preview'});
 const ids=preview.source_results.filter(row=>row.eligible).map(row=>row.id);
 state.merge.sourceFiles.U1+=' changed';
 const result=run('retire',{mode:'confirm',preview_id:preview.preview_id,source_ids:ids});
 assert.ok(ids.length&&result.source_results.filter(row=>ids.includes(row.id)).every(row=>row.outcome==='跳过'));
 assert.ok(!state.merge.treeRemoved&&!state.merge.removedBranches);
});
