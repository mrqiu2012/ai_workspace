import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,realpath,mkdir,rm,writeFile,readFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {gitInfo,initRepository} from '../local/project-detail.mjs';

test('原地建库、重复点击与上级仓库保护',async t=>{
  const root=await realpath(await mkdtemp(path.join(path.dirname(fileURLToPath(import.meta.url)),'.init-')));
  t.after(()=>rm(root,{recursive:true,force:true}));
  // Isolate repository discovery from any future repository containing this test suite.
  const {env}=await import('../local/launch-plan.mjs');
  const ceiling=env.GIT_CEILING_DIRECTORIES;env.GIT_CEILING_DIRECTORIES=path.dirname(root);
  t.after(()=>{if(ceiling===undefined)delete env.GIT_CEILING_DIRECTORIES;else env.GIT_CEILING_DIRECTORIES=ceiling});
  await writeFile(path.join(root,'note.txt'),'已有工作');
  assert.equal((await gitInfo(root)).canInit,true);
  const repo=await initRepository(root);
  assert.equal(repo.available,true);assert.equal(repo.head,'');assert.ok(repo.branch);
  assert.deepEqual(repo.worktrees[0].changes,['?? note.txt']);
  assert.equal((await initRepository(root)).branch,repo.branch);
  assert.equal(await readFile(path.join(root,'note.txt'),'utf8'),'已有工作');
  const sub=path.join(root,'inner');await mkdir(sub);
  await assert.rejects(initRepository(sub),/上级仓库/);
  await writeFile(path.join(sub,'.git'),'gitdir: missing');
  await assert.rejects(initRepository(sub));
});
