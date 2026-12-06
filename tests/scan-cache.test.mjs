import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {mkdtemp,rm,writeFile} from 'node:fs/promises';
import {scanCache} from '../local/scan-cache.mjs';

test('本机缓存跨实例复用且按项目隔离，操作结果只更新相应字段',async t=>{
  const dir=await mkdtemp(path.resolve('tests','.scan-cache-'));
  t.after(()=>rm(dir,{force:true,recursive:true}));
  const p={id:'a',path:process.cwd(),type:'应用'};
  const store=scanCache(dir);
  const snapshot={project:p,at:'上次成功扫描',git:{head:'old'},disk:{total:12}};
  store.write(p.id,{snapshot,scopes:[]});
  const reopened=scanCache(dir);
  assert.deepEqual(reopened.detail(p).snapshot,snapshot);
  assert.equal(reopened.detail({...p,type:'游戏'}),null);
  assert.equal(reopened.detail({...p,path:dir}),null);
  reopened.patch(p,saved=>{saved.snapshot.git.head='new'});
  assert.deepEqual(store.detail(p).snapshot,{...snapshot,git:{head:'new'}});
  await writeFile(path.join(dir,'scan-v1-a.json'),'{');
  assert.equal(store.detail(p),null);
});
