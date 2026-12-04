import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {mkdtemp,rm,writeFile,realpath} from 'node:fs/promises';
import {documentedPlan} from '../local/launch-plan.mjs';

test('只采用文档启动段中的唯一服务命令，忽略构建与问答示例', {skip:process.platform==='win32'},async t=>{
  const dir=await realpath(await mkdtemp(path.join(path.dirname(fileURLToPath(import.meta.url)),'.launcher-')));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  await writeFile(path.join(dir,'run.sh'),'#!/bin/sh\n',{mode:0o755});
  const doc='## 启动\n```sh\n./run.sh build\n./run.sh answer\n./run.sh serve\n```\n打开 http://127.0.0.1:8765 。端口可用 `serve --port 9000`。\n## 实验\n```sh\n./other.sh serve\n```\n';
  await writeFile(path.join(dir,'README.md'),doc);
  const [s]=await documentedPlan(dir);
  assert.equal(s.exe,path.join(dir,'run.sh'));assert.equal(s.port,8765);assert.equal(s.alternatePort,true);assert.deepEqual(s.args,['serve','--port','{port}']);
  await writeFile(path.join(dir,'README.md'),doc.replace('./run.sh serve','./run.sh serve && ./run.sh build'));
  assert.equal(await documentedPlan(dir),null);
});
