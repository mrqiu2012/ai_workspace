import {codexFailure} from './codex-error.mjs';
import {projectPrompt} from './agent-prompt.mjs';
import path from 'node:path';
import {realpath,stat} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {runCodex} from './codex-model.mjs';

async function ask(root,mode,prompt){
  if(await realpath(root)!==root)throw Error('项目目录已变化，请重新准备发布');
  const publish=mode==='publish';
  const schema=fileURLToPath(new URL('./release-'+mode+'.json',import.meta.url));
  const args=['exec','--ephemeral','--skip-git-repo-check','--sandbox',publish?'workspace-write':'read-only'];
  if(publish)args.push('-c','sandbox_workspace_write.network_access=true');
  args.push('--output-schema',schema,'-C',root,'-');
  const job=runCodex(args,{cwd:root,timeout:publish?900000:240000,maxBuffer:8*1024*1024},prompt);
  try{return JSON.parse((await job).stdout.trim())}
  catch(e){
    if(publish)throw Error('尚未取得发布回执，请先核对目标端状态。'+codexFailure(e,'').message);
    throw codexFailure(e,'本机 Codex 未完成发布检查，可以重新准备。');
  }
}

async function evidenceFile(root,source){
  const within=file=>file.startsWith(root.endsWith(path.sep)?root:root+path.sep);
  const links=source.matchAll(/\[[^\]\n]*\]\((?:<([^>\n]+)>|([^()\n]+))\)/g);
  const names=new Set();
  for(const reference of [source,...Array.from(links,match=>match[1]||match[2])]){
    // Prefer the literal filename before interpreting a citation's line suffix.
    const name=reference.trim();
    names.add(name);
    names.add(name.replace(/(?::\d+(?::\d+)?|#L\d+(?:-L?\d+)?)$/i,''));
  }
  for(const name of names){
    if(!name||/^\w+:\/\//.test(name))continue;
    const candidate=path.resolve(root,name);
    if(!within(candidate))continue;
    const file=await realpath(candidate).catch(()=>null);
    if(!file||!within(file))continue;
    const info=await stat(file).catch(()=>null);
    if(info?.isFile())return path.relative(root,file);
  }
  return null;
}

export async function verifyReleasePlan(root,result){
  const targets=[];
  for(const target of result.targets){
    const source=await evidenceFile(root,target.source);
    // Dropping a candidate here could turn a multi-target choice into an automatic publish.
    if(!source)throw Error('发布预检未通过：「'+target.label+'」的依据未能定位到项目内的文件，请重新预检。');
    if(!target.destination.trim()||!target.scope.trim())throw Error('发布预检未通过：「'+target.label+'」缺少发布位置或交付范围。');
    if(target.environment==='local-test'){
      const url=URL.canParse(target.destination)?new URL(target.destination):null;
      if(target.kind!=='server'||!url||!['http:','https:'].includes(url.protocol)||!['localhost','127.0.0.1','[::1]'].includes(url.hostname)||url.username||url.password)
        throw Error('本机测试部署缺少有效的本机访问地址，请重新预检。');
    }
    targets.push({...target,source});
  }
  return {summary:result.summary,targets};
}

export async function discoverReleases(root){
  const result=await ask(root,'plan',projectPrompt(root,'看看这个版本可以发布到哪里。'));
  return verifyReleasePlan(root,result);
}

export async function publishRelease(root,target){
  const goal=target.environment==='local-test'
    ? '我已确认在这台电脑部署这个测试环境。用项目的部署配置准备本地所需配置，实际启动整套服务，仅通过回环地址开放入口，核验网页、接口和部署版本。'
    : '把当前版本发布到选中的目标，看看是否已经生效。';
  return ask(root,'publish',projectPrompt({root,target},goal));
}
