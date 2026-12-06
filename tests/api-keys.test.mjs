import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {mkdtemp,mkdir,writeFile,readFile,realpath,rm,symlink} from 'node:fs/promises';
import {scanKeys,replaceKey} from '../local/api-keys.mjs';

test('仅返回配置元数据，排除模板与链接，保留重复来源及类型',async t=>{
  const home=await realpath(await mkdtemp(fileURLToPath(new URL('.key-inventory-',import.meta.url))));
  t.after(()=>rm(home,{recursive:true,force:true}));
  const root=path.join(home,'project'),dir=path.join(root,'apps','web');
  await mkdir(dir,{recursive:true});
  await writeFile(path.join(dir,'.env.local'),'OPENAI_API_KEY=private-fixture-value\nCUSTOM_API_KEY=\n');
  await writeFile(path.join(root,'.env.example'),'EXAMPLE_API_KEY=ignore');
  await writeFile(path.join(home,'.zshrc'),'export OPENAI_API_KEY="$PROVIDER_KEY"\n');
  await mkdir(path.join(home,'.codex'));
  await writeFile(path.join(home,'.codex','config.toml'),'[model_providers.local]\nenv_key = "LOCAL_TOKEN"\n');
  if(process.platform!=='win32')await symlink(path.join(dir,'.env.local'),path.join(root,'.env'));
  const inventory=await scanKeys([{path:root,name:'测试应用',type:'应用'}],{home,environment:{OPENAI_API_KEY:'private-environment-value',PASSWORD:'other-private'}});
  assert.equal(inventory.rows.length,5);
  assert.equal(inventory.rows.find(r=>r.name==='LOCAL_TOKEN').status,'变量引用');
  assert.equal(new Set(inventory.rows.map(r=>r.id)).size,5);
  assert.equal(inventory.rows.filter(r=>r.editable).length,2);
  assert.equal(inventory.rows.find(r=>r.source.endsWith('.zshrc')).status,'变量引用');
  assert.doesNotMatch(JSON.stringify(inventory),/private-|PROVIDER_KEY|PASSWORD/);
});

test('更换只更新指定的单行字段，保留注释换行并拒绝旧版本',async t=>{
  const root=await realpath(await mkdtemp(fileURLToPath(new URL('.key-edit-',import.meta.url))));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const file=path.join(root,'.env');
  const original='export ALPHA_API_KEY = "fixture-before" # note\r\nBETA_API_KEY=other-fixture\r\n';
  await writeFile(file,original);
  const scan=()=>scanKeys([{path:root,name:'测试',type:'应用'}],{home:root,environment:{}});
  const row=(await scan()).rows.find(r=>r.name==='ALPHA_API_KEY');
  const saved=await replaceKey(row,row.revision,'fixture-after');
  assert.notEqual(saved.revision,row.revision);
  assert.doesNotMatch(JSON.stringify(saved),/fixture/);
  assert.equal(await readFile(file,'utf8'),original.replace('fixture-before','fixture-after'));
  await assert.rejects(replaceKey(row,row.revision,'stale'),/已变化/);
  await writeFile(file,'ALPHA_API_KEY=first\nALPHA_API_KEY=second\n');
  assert.equal((await scan()).rows[0].editable,undefined);
});
