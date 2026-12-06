import {codexFailure} from './codex-error.mjs';
import {projectPrompt} from './agent-prompt.mjs';
import {fileURLToPath} from 'node:url';
import {runCodex} from './codex-model.mjs';

export function cleanupPrompt(scope,items,root='.'){
  const measured=items.map((r,id)=>({id,path:r.path,bytes:r.bytes}));
  return projectPrompt({root,scope,measured},'看看这个目录里哪些东西可以清理，能腾出多少空间。');
}
export async function analyzeCleanup(dir,scope,items,root=dir){
  const prompt=cleanupPrompt(scope,items,root);

  const schema=fileURLToPath(new URL('./cleanup-schema.json',import.meta.url));
  const job=runCodex(['exec','--ephemeral','--skip-git-repo-check','--sandbox','read-only','-c','model_reasoning_effort="medium"','--output-schema',schema,'-C',root,'-'],{cwd:root,timeout:360000,maxBuffer:4*1024*1024},prompt);
  let data;
  try{const {stdout}=await job;data=JSON.parse(stdout.trim())}catch(e){throw codexFailure(e,e.killed?'本机 Codex 分析超时，请重新检测。':'本机 Codex 调用失败，请检查登录和连接后重新检测。')}
  if(!Array.isArray(data.items)||items.length&&!data.items.length)throw Error('本机 Codex 未返回可核对的建议，请重新检测。');
  return {prompt,items:data.items,at:new Date().toISOString()};
}
