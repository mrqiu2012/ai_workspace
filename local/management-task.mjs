import {projectPrompt} from './agent-prompt.mjs';
import {runAgentTools} from './runtime-codex.mjs';

const goals={
  'key-scan':'看看本机和各项目都配了哪些 API Key。',
  'key-replace':'把选中的配置换成新 Key。',
  'key-pin':'更新这条 Key 的常用标记。',
  'game-asset-import':'把选中的素材加到游戏里。',
  'game-asset-replace':'用新文件替换选中的游戏素材。',
  'game-save':'保存这次改好的游戏参数。',
  'delete-confirm':'按我选的范围删除这个项目。',
  scan:'找出本机的项目，按类型整理好。',
  remote:'看看项目的线上地址能不能打开。',
  'git-init':'给这个项目建一个 Git 仓库。',
  'commit-plan':'看看这次会提交哪些文件，提交到哪个分支。',
  commit:'按确认的范围和说明提交到本地 Git。',
  review:'把能合并的代码合进来，列出还需要处理的改动。',
  prune:'清理已确认的旧分支和工作树。',
  clean:'清理选中的内容，看看腾出了多少空间。',
  deliver:'完成选中的交付操作。'
};
const empty={type:'object',properties:{},additionalProperties:false};
function receipt(action,result){
  if(action.startsWith('key-'))return {completed:true,count:result.rows.length};
  if(action==='scan')return {projects:result.projects.length,roots:result.roots.length,gaps:result.gaps.length};
  if(action==='review')return {merged:result.merged,head:result.head,pending:result.pending?.map(p=>({source:p.source,reason:p.reason}))};
  if(action==='clean')return {removed:result.done.length,skipped:result.skipped};
  if(action==='commit-plan')return {branch:result.branch,files:result.files?.length,reason:result.reason};
  if(action==='git-init')return {available:result.available,branch:result.branch};
  if(action==='prune')return {result:result.out};
  return result;
}
export async function managementTask(root,action,execute,context='',project=root){
  const goal=goals[action];
  const name=action.replaceAll('-','_');
  const prompt=projectPrompt(context?{project,selection:context}:project,goal);
  let result,attempted=false;
  const oneShot=['key-replace','key-pin','clean','commit','deliver','prune','review','delete-confirm','game-save','game-asset-replace','game-asset-import'].includes(action);
  // This button has one bound operation. Its tool returns the result displayed on the page.
  const trace=await runAgentTools({root,prompt,toolOnly:true,tools:[{name,description:goal,inputSchema:empty}],timeout:action==='deliver'?720000:240000,
    done:()=>true,dispatch:async()=>{
      if(oneShot&&attempted)throw Error('已执行过本次确认的操作，不能重复执行');
      attempted=true;result=await execute();
      return receipt(action,result);
    }});
  return {...result,agentTask:trace};
}
