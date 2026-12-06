import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {mkdtemp,writeFile,rm,readFile,realpath} from 'node:fs/promises';
import {env as processEnv} from '../local/launch-plan.mjs';
import {commitPlan,commitVersion,gitChanges,gitFileDiff} from '../local/git-commit.mjs';

test('概览提交覆盖首次提交、部分暂存、过期预览和钩子拒绝',async t=>{
  const root=await realpath(fileURLToPath(new URL('../',import.meta.url)));
  const dir=await mkdtemp(path.join(root,'tests/.commit-')),db=path.join(dir,'objects.git');
  t.after(()=>rm(dir,{recursive:true,force:true}));
  // Exercise real Git with the existing workspace as its working directory.
  // Only disposable metadata and the two test files are used; no project checkout or branch is created.
  Object.assign(processEnv,{GIT_DIR:db,GIT_WORK_TREE:root,GIT_CONFIG_GLOBAL:os.devNull,GIT_CONFIG_NOSYSTEM:'1',
    GIT_AUTHOR_NAME:'工作台测试',GIT_AUTHOR_EMAIL:'test@localhost',GIT_COMMITTER_NAME:'工作台测试',GIT_COMMITTER_EMAIL:'test@localhost'});
  delete processEnv.GIT_INDEX_FILE;
  const git=(...args)=>execFileSync('git',args,{cwd:root,env:processEnv,encoding:'utf8'});
  execFileSync('git',['init','--quiet','--bare',db],{env:{...process.env,GIT_CONFIG_GLOBAL:os.devNull}});
  git('symbolic-ref','HEAD','refs/workbench/commit-check');
  const relative=path.relative(root,dir).split(path.sep).join('/');
  await writeFile(path.join(db,'info/exclude'),['*','!/tests/','!/'+relative+'/','!/'+relative+'/*.txt',''].join('\n'));
  const a=relative+'/说明 [1].txt',b=relative+'/下一版.txt';
  await writeFile(path.join(root,a),'第一版');
  const first=await commitPlan(root);
  assert.equal(first.head,'');
  assert.deepEqual(first.files.map(f=>f.path),[a]);
  const receipt=await commitVersion(root,{token:first.token,message:'保存首版'});
  assert.equal(receipt.head,git('rev-parse','HEAD').trim());
  assert.equal(git('show','HEAD:'+a),'第一版');
  assert.equal((await commitPlan(root)).files.length,0);
  await writeFile(path.join(root,a),'暂存版');git('--literal-pathspecs','add','--',a);
  await writeFile(path.join(root,a),'继续编辑');
  await writeFile(path.join(root,b),'新增');
  const staged=await commitPlan(root);
  assert.equal(staged.mode,'staged');assert.deepEqual(staged.files.map(f=>f.path),[a]);
  const view=await gitChanges(root);
  assert.equal(view.commits[0].subject,'保存首版');
  assert.deepEqual(view.files.map(f=>f.path),[a,b]);
  const diff=await gitFileDiff(root,a);
  assert.deepEqual(diff.parts.map(p=>p.label),['已暂存','未暂存']);
  assert.match(diff.parts[1].text,/继续编辑/);
  assert.match((await gitFileDiff(root,b)).parts[0].text,/新增/);
  await assert.rejects(gitFileDiff(root,'../outside'),/文件变更已更新/);
  await commitVersion(root,{token:staged.token,message:'保存暂存版'});
  assert.equal(git('show','HEAD:'+a),'暂存版');
  assert.equal(await readFile(path.join(root,a),'utf8'),'继续编辑');
  const pending=await commitPlan(root);assert.equal(pending.files.length,2);
  git('add','--',b);
  await assert.rejects(commitVersion(root,{token:pending.token,message:'过期'}),/已变化/);
  const before=git('ls-files','--stage'),head=git('rev-parse','HEAD');
  if(process.platform!=='win32'){
    await writeFile(path.join(db,'hooks/pre-commit'),'#!/bin/sh\nexit 1\n',{mode:0o755});
    await assert.rejects(commitVersion(root,{token:(await commitPlan(root)).token,message:'钩子拒绝'}));
    assert.equal(git('ls-files','--stage'),before);assert.equal(git('rev-parse','HEAD'),head);
  }
  assert.equal(git('for-each-ref','refs/heads'), '');
});
