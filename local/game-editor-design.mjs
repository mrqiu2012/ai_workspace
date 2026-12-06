import {codexFailure} from './codex-error.mjs';
import {projectPrompt} from './agent-prompt.mjs';
import {fileURLToPath} from 'node:url';
import {runCodex} from './codex-model.mjs';

const schema=fileURLToPath(new URL('./game-editor-schema.json',import.meta.url));
export async function designGameEditor(root,hint=''){
  const prompt=projectPrompt(hint?{root,上次未匹配的绑定:hint}:root,'给这款游戏做一个能修改玩法参数的中文管理后台。');
  const job=runCodex(['exec','--ephemeral','--skip-git-repo-check','--sandbox','read-only','-c','model_reasoning_effort="low"','--output-schema',schema,'-C',root,'-'],{cwd:root,timeout:240000,maxBuffer:8*1024*1024},prompt);
  try{return JSON.parse((await job).stdout.trim()).groups}catch(e){throw codexFailure(e,'游戏配置识别未完成，请重新生成后台。')}
}
