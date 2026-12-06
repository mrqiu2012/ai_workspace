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

test('Agent 下钻到同一目录中的多个文件，仅绑定范围内核验通过的缓存',async t=>{
  const root=await realpath(await mkdtemp(path.join(path.dirname(fileURLToPath(import.meta.url)),'.cleanup-')));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const dir=path.join(root,'desktop','nested');
  await mkdir(dir,{recursive:true});
  await writeFile(path.join(dir,'.eslintcache'),'derived');
  await writeFile(path.join(dir,'old.zip'),'release');
  await writeFile(path.join(root,'.eslintcache'),'outside selected nested item');
  const plan=await cleanPlan(root,'.',async(_dir,_scope,items)=>{
    const id=items.findIndex(item=>item.path==='desktop');
    return {items:['nested/.eslintcache','nested/old.zip','../.eslintcache'].map(relativePath=>({id,relativePath,advice:'清理',reason:'已检查'}))};
  });
  assert.equal(plan.rows.length,2);
  assert.deepEqual(plan.rows.filter(r=>r.clean).map(r=>r.path),[path.join('desktop','nested','.eslintcache')]);
  assert.equal(plan.rows.find(r=>r.path.endsWith('old.zip')).advice,'复核');
  await clean(root,plan.id);
  assert.equal(await readFile(path.join(dir,'old.zip'),'utf8'),'release');
  assert.equal(await readFile(path.join(root,'.eslintcache'),'utf8'),'outside selected nested item');
  await assert.rejects(readFile(path.join(dir,'.eslintcache')),{code:'ENOENT'});
});

test('确认一次可删除 Codex 核实的下载包和缓存目录；变化、受保护目录及已保留的内容跳过',async t=>{
  const root=await realpath(await mkdtemp(path.join(path.dirname(fileURLToPath(import.meta.url)),'.cleanup-')));
  t.after(()=>rm(root,{recursive:true,force:true}));
  for(const name of ['cache','mixed','changed'])await mkdir(path.join(root,name));
  for(const name of ['cache/page.bin','mixed/admin.key','changed/old.bin','electron.zip','keep.md'])await writeFile(path.join(root,name),Buffer.alloc(32768,1));
  const plan=await cleanPlan(root,'.',async(_dir,_scope,items)=>({
    items:items.map((row,id)=>({id,advice:row.name==='keep.md'?'保留':'清理',reason:'已检查具体目标',recovery:'已核实能由构建任务重新生成或从锁定版本的下载地址取得'}))
  }));
  assert.ok(plan.id);
  assert.deepEqual(plan.rows.filter(r=>r.clean).map(r=>r.path).sort(),['cache','changed','electron.zip']);
  await writeFile(path.join(root,'changed/new.bin'),'new');
  const receipt=await clean(root,plan.id);
  assert.deepEqual(receipt.done.map(r=>r.path).sort(),['cache','electron.zip']);
  assert.equal(receipt.skipped[0].path,'changed');
  assert.ok(receipt.reduced>0);
  assert.ok(!receipt.usage.rows.some(row=>['cache','electron.zip'].includes(row.name)));
  assert.equal(await readFile(path.join(root,'changed/new.bin'),'utf8'),'new');
  assert.equal((await readFile(path.join(root,'mixed/admin.key'))).length,32768);
  await assert.rejects(clean(root,plan.id),/已失效/);
});

test('在 Python 虚拟环境内检测清理时不拆分解释器和配置',async t=>{
  const root=await realpath(await mkdtemp(path.join(path.dirname(fileURLToPath(import.meta.url)),'.cleanup-')));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const env=path.join(root,'.venv');
  await mkdir(path.join(env,'bin'),{recursive:true});
  await writeFile(path.join(env,'pyvenv.cfg'),'home = /usr/bin');
  await writeFile(path.join(env,'bin','python'),'fixture');
  const result=await cleanPlan(root,'.venv',async(_dir,_scope,rows)=>({
    items:rows.map((r,id)=>({id,advice:'清理',reason:'可重建',recovery:'使用项目锁定的依赖重新创建虚拟环境'}))
  }));
  assert.ok(result.rows.length>=2);
  assert.equal(result.rows.some(r=>r.clean),false);
});
