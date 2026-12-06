// Bind confirmation to the exact entries measured during detection.
import path from 'node:path';
import {lstat,readdir,realpath,rmdir,unlink} from 'node:fs/promises';
import {exec,env} from './launch-plan.mjs';

const protectedName=/^(?:\.git|\.hg|\.svn|\.ssh|\.env(?:\..*)?|pgdata|pg_wal|pg_version|id_rsa|id_ed25519)$|\.(?:key|pem|p12|pfx|db|sqlite3?|sql|dump)$/i;
const stamp=s=>[s.dev,s.ino,s.size,s.mtimeNs,s.ctimeNs,s.mode,s.nlink].join(':');
const fail=message=>{throw Error(message)};

async function checkUse(file,directory){
  if(process.platform==='win32')return; // Windows also checks sharing restrictions when unlinking.
  try{
    const args=directory?['+D',file]:['--',file];
    const {stdout}=await exec('lsof',['-nP','-F','p',...args],{env,timeout:30000});
    if(stdout.trim())fail('当前有进程正在使用');
  }catch(e){
    if(e.code===1&&!e.stderr?.trim()&&!e.stdout?.trim())return;
    if(!e.code&&!e.killed)throw e;
    fail('未能核实文件占用状态');
  }
}

export async function inspectTarget(root,rel,git){
  const file=path.resolve(root,rel);
  if(!file.startsWith(root+path.sep)||await realpath(file)!==file)fail('目标路径已变化或指向链接');
  if(rel.split(path.sep).some(name=>protectedName.test(name)))fail('包含项目数据、凭据或版本库');
  for(let dir=path.dirname(file);dir!==root;dir=path.dirname(dir)){
    if((await lstat(path.join(dir,'pyvenv.cfg')).catch(()=>null))?.isFile())
      fail('属于 Python 虚拟环境，单独清理会破坏解释器或依赖');
  }
  if((await lstat(path.join(root,'pyvenv.cfg')).catch(()=>null))?.isFile())fail('不能单独清理虚拟环境组件');
  const parent=path.dirname(file),name=path.basename(file);
  try{
    await git(parent,'rev-parse','--git-dir');
    const args=['--literal-pathspecs','ls-files','--cached','--',name];
    if(await git(parent,...args))fail('包含 Git 跟踪的文件');
    const head=await git(parent,'rev-parse','--verify','--quiet','HEAD').catch(e=>{if(e.code!==1)throw e;return ''});
    if(head&&await git(parent,'--literal-pathspecs','ls-tree','HEAD','--',name))fail('包含已提交的文件');
  }catch(e){if(!/not a git repository/i.test(e.stderr||''))throw e}
  const entries=[];
  const device=(await lstat(root,{bigint:true})).dev;
  let bytes=0;
  async function walk(target){
    const s=await lstat(target,{bigint:true});
    if(s.dev!==device||protectedName.test(path.basename(target)))fail('包含挂载点、项目数据、凭据或版本库');
    const directory=s.isDirectory();
    if(directory){
      for(const child of (await readdir(target)).sort())await walk(path.join(target,child));
    }else if(!s.isSymbolicLink()&&(!s.isFile()||s.nlink!==1n))fail('包含特殊文件或共享硬链接');
    bytes+=Number(s.blocks!=null?s.blocks*512n:s.size);
    entries.push({target,directory,stamp:stamp(s)});
  }
  await walk(file);
  await checkUse(file,entries.at(-1).directory);
  return {entries,bytes};
}

export async function removeTarget(root,row,expected,git){
  const {entries}=await inspectTarget(root,row.path,git);
  if(entries.length!==expected.length||entries.some((e,i)=>e.target!==expected[i].target||e.stamp!==expected[i].stamp))fail('检测后内容已变化');
  let removed=0;
  try{
    for(const e of entries){
      const parent=path.dirname(e.target);
      if(await realpath(parent)!==parent)fail('父目录已变化');
      const s=await lstat(e.target,{bigint:true});
      // Removing agreed children changes directory timestamps. rmdir only accepts an empty directory.
      const unchanged=e.directory?e.stamp.startsWith(s.dev+':'+s.ino+':')&&s.isDirectory():stamp(s)===e.stamp;
      if(!unchanged)fail('执行时内容已变化');
      if(e.directory)await rmdir(e.target);else await unlink(e.target);
      removed++;
    }
  }catch(e){throw Error((removed?'已移除 '+removed+' 个条目，其余已跳过：':'')+(e.code||e.message))}
}
