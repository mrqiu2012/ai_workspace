import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,realpath,mkdir,writeFile,readFile,rm} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {clean,cleanPlan} from '../local/project-detail.mjs';

test('只读分析选中目录，对清理建议绑定文件，确认时跳过已变化的缓存',async t=>{
  const root=await realpath(await mkdtemp(path.join(path.dirname(fileURLToPath(import.meta.url)),'.cleanup-')));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const dir=path.join(root,'assets');await mkdir(dir);
  await writeFile(path.join(dir,'.eslintcache'),'old');
  await writeFile(path.join(dir,'source.js'),'keep');
  const analyze=async (actual,scope,rows)=>{
    assert.equal(actual,dir);assert.equal(scope,'assets');
    return {prompt:'只读分析',at:new Date().toISOString(),items:rows.map((_,id)=>({id,advice:'清理',reason:'测试建议'}))};
  };
  const plan=await cleanPlan(root,'assets',analyze);
  assert.ok(plan.id);
  assert.deepEqual(plan.rows.filter(r=>r.clean).map(r=>r.path),[path.join('assets','.eslintcache')]);
  assert.equal(plan.rows.find(r=>r.path.endsWith('source.js')).advice,'复核');
  await writeFile(path.join(dir,'.eslintcache'),'new version');
  const receipt=await clean(root,plan.id);
  assert.equal(receipt.done.length,0);assert.equal(receipt.skipped.length,1);
  assert.equal(await readFile(path.join(dir,'.eslintcache'),'utf8'),'new version');
  const later=await cleanPlan(root,'assets',analyze);
  assert.equal((await clean(root,later.id)).done.length,1);
  assert.equal(await readFile(path.join(dir,'source.js'),'utf8'),'keep');
});
