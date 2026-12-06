import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {mkdir,mkdtemp,rm,writeFile,realpath,symlink} from 'node:fs/promises';
import {documentedPlan,documentedPhpPlan,executable,validateServices} from '../local/launch-plan.mjs';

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

test('PHP 文档入口使用空闲回环端口，仅服务核实过的网页目录',async t=>{
  const dir=await realpath(await mkdtemp(path.join(path.dirname(fileURLToPath(import.meta.url)),'.php-')));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  await writeFile(path.join(dir,'README.md'),'php -S localhost:8000 -t .');
  await assert.rejects(documentedPhpPlan(dir),/网页目录/);
  await mkdir(path.join(dir,'public'));
  await writeFile(path.join(dir,'public/index.php'),'<?php echo "ready";');
  await writeFile(path.join(dir,'README.md'),'php -S localhost:8000 -t public');
  const php=await executable('php').catch(()=>null);
  if(!php){await assert.rejects(documentedPhpPlan(dir),/找不到本机工具/);return}
  const [service]=await documentedPhpPlan(dir);
  assert.equal(service.exe,php);
  assert.equal(service.port,0);
  assert.deepEqual(service.args,['-S','127.0.0.1:{port}','-t',path.join(dir,'public')]);
});

test('Python 启动保留项目虚拟环境路径并校验入口', {skip:process.platform==='win32'},async t=>{
  const root=await realpath(await mkdtemp(path.join(path.dirname(fileURLToPath(import.meta.url)),'.venv-test-')));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const bin=path.join(root,'.venv/bin'),python=path.join(bin,'python');
  await mkdir(bin,{recursive:true});
  await symlink(process.execPath,python);
  await writeFile(path.join(root,'main.py'),'');
  const validate=(command,args=['main.py'])=>validateServices(root,{services:[{cwd:'.',command,args,port:0}]});
  await assert.rejects(validate(python),/虚拟环境配置/);
  await writeFile(path.join(root,'.venv/pyvenv.cfg'),'home = /usr/bin');
  for(const cmd of [python,'.venv/bin/python','python']){
    const [service]=await validate(cmd);
    assert.equal(service.exe,python);
    assert.deepEqual(service.args,['main.py']);
  }
  await assert.rejects(validate(python,['-c','print(1)']),/启动文件/);
  await assert.rejects(validate('/usr/bin/python3'),/尚未支持/);
});
