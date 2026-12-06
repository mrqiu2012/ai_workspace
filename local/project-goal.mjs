import {codexFailure} from './codex-error.mjs';
import {projectPrompt} from './agent-prompt.mjs';
import path from 'node:path';
import {realpath,lstat,mkdir} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {runCodex} from './codex-model.mjs';

const schema=fileURLToPath(new URL('./project-goal-schema.json',import.meta.url));
export async function projectGoal(project,input,sharedRoot){
  const change=input.mode==='execute';
  const goal=typeof input.goal==='string'?input.goal.trim():'';
  if(change&&(!goal||goal.length>3000))throw Error('请写明本次具体管理目标');
  const root=await realpath(project.path);
  if(root!==project.path)throw Error('项目目录已变化');
  let workingDir=root;
  if(change&&sharedRoot){
    workingDir=path.join(root,'.workbench-episode-'+project.id);
    await mkdir(workingDir,{mode:0o700}).catch(e=>{if(e.code!=='EEXIST')throw e});
    if(await realpath(workingDir)!==workingDir||!(await lstat(workingDir)).isDirectory())throw Error('本期输出目录已变化');
  }
  const scope={name:project.name,root};
  if(project.materials?.length)scope.materials=project.materials;
  if(workingDir!==root)scope.outputDirectory=workingDir;
  if(typeof input.source==='string'&&input.source)scope.source=input.source;
  const prompt=projectPrompt(scope,goal.slice(0,3000)||'看看项目做到哪一步了，接下来做什么。');

  const job=runCodex(['exec','--ephemeral','--skip-git-repo-check','--sandbox',change?'workspace-write':'read-only','--output-schema',schema,'-C',workingDir,'-'],{cwd:workingDir,timeout:600000,maxBuffer:8*1024*1024},prompt);
  let output;
  try{output=JSON.parse((await job).stdout.trim())}catch(e){throw codexFailure(e,e.killed?'Codex 本次任务执行超时':'Codex 未返回可读取的任务结果')}
  const evidence=[];
  for(const item of output.evidence){
    if(typeof item.file!=='string'||!item.file||path.isAbsolute(item.file))continue;
    const f=await realpath(path.join(root,item.file)).catch(()=>null);
    if(f&&f.startsWith(root+path.sep)&&(await lstat(f)).isFile())evidence.push({file:path.relative(root,f),observed:item.observed});
  }
  return {agent:'本机 Codex',at:new Date().toISOString(),goal:goal||'核对项目进度',prompt,...output,evidence};
}
