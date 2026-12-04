import path from 'node:path';
import {createHash} from 'node:crypto';
import {access,copyFile,mkdtemp,open,realpath,rename,rm,stat,writeFile} from 'node:fs/promises';
import {exec,env} from './launch-plan.mjs';

const git=(root,args,extra={})=>exec('git',['--no-optional-locks','-C',root,...args],{
  env:{...env,GIT_TERMINAL_PROMPT:'0',...extra},timeout:120000,maxBuffer:16*1024*1024
}).then(result=>result.stdout);
const exists=async name=>{try{await access(name);return true}catch(e){if(e.code==='ENOENT')return false;throw e}};
const stoppedStates=['MERGE_HEAD','rebase-merge','rebase-apply','CHERRY_PICK_HEAD','REVERT_HEAD','sequencer','BISECT_START'];
const unresolved=new Set(['DD','AU','UD','UA','DU','AA','UU']);

export function statusEntries(raw){
  const records=raw.split('\0'),entries=[];
  for(let i=0;i<records.length && records[i];i++){
    const record=records[i],xy=record.slice(0,2);
    const item={xy,path:record.slice(3)};
    if(/[RC]/.test(xy))item.from=records[++i];
    entries.push(item);
  }
  return entries;
}

export async function commitPlan(root){
  const top=(await git(root,['rev-parse','--show-toplevel'])).trimEnd();
  if(await realpath(top)!==root)throw Error('请在仓库根目录提交');
  const dir=(await git(root,['rev-parse','--absolute-git-dir'])).trimEnd();
  const [head,ref,raw]=await Promise.all([
    git(root,['rev-parse','--verify','--quiet','HEAD']).then(s=>s.trim(),e=>{if(e.code===1)return '';throw e}),
    git(root,['symbolic-ref','--quiet','--short','HEAD']).then(s=>s.trim(),e=>{if(e.code===1)return '';throw e}),
    git(root,['status','--porcelain=v1','-z','--untracked-files=all','--ignore-submodules=none'])
  ]);
  const entries=statusEntries(raw);
  const staged=entries.filter(f=>f.xy[0]!==' '&&f.xy[0]!=='?');
  const files=staged.length?staged:entries;
  let reason='';
  if(!ref)reason='当前处于分离 HEAD，请先切换到要提交的分支。';
  else if(entries.some(f=>unresolved.has(f.xy)) || (await Promise.all(stoppedStates.map(s=>exists(path.join(dir,s))))).some(Boolean))reason='Git 操作尚未结束，请先在项目中完成冲突处理或正在进行的操作。';
  else if(!files.length)reason='工作区干净，已是最新版本。';
  // A partially staged file must keep its unstaged edits outside the commit.
  const index=staged.length?await git(root,['ls-files','--stage','-z']):'';
  const token=createHash('sha256').update(JSON.stringify([root,ref,head,raw,index])).digest('hex');
  return {branch:ref,head,token,reason,mode:staged.length?'staged':'working',files,
    message:'更新'+path.basename(root)+'（'+files.length+' 个文件）'};
}

export async function commitVersion(root,{token,message}){
  if(typeof message!=='string'||!message.trim()||message.length>500||message.includes('\0'))throw Error('请输入 1 至 500 字的提交说明。');
  const gitPath=(await git(root,['rev-parse','--git-path','index'])).trimEnd();
  const index=path.resolve(root,gitPath),lock=index+'.lock';
  let handle;
  try{handle=await open(lock,'wx',(await stat(index).catch(()=>null))?.mode??0o600)}catch(e){if(e.code==='EEXIST')throw Error('另一个 Git 操作正在进行，请稍后重试。');throw e}
  let temp,oid,published=false,ownsLock=true;
  try{
    const plan=await commitPlan(root);
    if(plan.reason)throw Error(plan.reason);
    if(token!==plan.token)throw Error('分支或待提交文件已变化，请重新查看提交范围。');
    // Use a private index. A hook, failed commit or interrupted staging cannot replace the user's staged edits.
    temp=await mkdtemp(path.join(path.dirname(index),'workbench-commit-'));
    const tempIndex=path.join(temp,'index');
    if(await exists(index))await copyFile(index,tempIndex);
    const extra={GIT_INDEX_FILE:tempIndex};
    if(plan.mode==='working'){
      const approved=new Set(plan.files.flatMap(f=>f.from?[f.path,f.from]:[f.path]));
      const paths=path.join(temp,'paths');
      await writeFile(paths,[...approved].join('\0')+'\0');
      await git(root,['--literal-pathspecs','add','--all','--pathspec-file-nul','--pathspec-from-file='+paths],extra);
      const added=(await git(root,['diff','--cached','--no-renames','--name-only','-z'],extra)).split('\0').filter(Boolean);
      if(added.length && (added.length!==approved.size||added.some(f=>!approved.has(f))))throw Error('实际可提交的文件与预览不一致，请检查工作区并刷新。');
      if(!added.length)throw Error('没有可提交到当前仓库的文件，子模块改动需在子模块中提交。');
    }
    await git(root,['commit','-m',message.trim()],extra);
    published=true;
    oid=(await git(root,['rev-parse','--verify','HEAD^{commit}'])).trim();
    // Keep the real index locked through ref update and index publication.
    await handle.close();handle=null;
    await copyFile(tempIndex,lock);
    await rename(lock,index);ownsLock=false;
    return {branch:plan.branch,head:oid,message:message.trim()};
  }catch(e){
    if(published)throw Error('Git 已创建提交'+(oid?' '+oid.slice(0,10):'')+'，请刷新并核对工作区。');
    if(e.stderr){
      if(/Author identity unknown|tell me who you are|auto-detect email/i.test(e.stderr))throw Error('Git 尚未配置提交人。请先在项目中配置 user.name 和 user.email。');
      throw Error('Git 未完成提交：'+e.stderr.trim().slice(-600));
    }
    if(typeof e.code==='number')throw Error('Git 拒绝了本次提交，请检查项目的提交钩子或签名配置。');
    throw e;
  }finally{
    await handle?.close();
    // Once renamed, the lock path may already belong to a subsequent Git process.
    if(ownsLock)await rm(lock,{force:true});
    if(temp)await rm(temp,{recursive:true,force:true});
  }
}
