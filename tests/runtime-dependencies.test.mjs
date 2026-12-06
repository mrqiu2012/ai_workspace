import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {once} from 'node:events';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {dependencyPlan,listening,startDependencies} from '../local/runtime-dependencies.mjs';

async function listener(handler){
  const server=http.createServer(handler).listen(0,'127.0.0.1');
  await once(server,'listening');return server;
}
const close=server=>new Promise(resolve=>server.close(resolve));

test('启动依赖后检查 HTTP 就绪，回收自建进程并保留复用的服务',async t=>{
  const root=await mkdtemp(fileURLToPath(new URL('.dependencies-',import.meta.url)));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const external=await listener((req,res)=>res.writeHead(req.url==='/health'?200:404).end());
  t.after(()=>close(external));
  const reserve=await listener(()=>{}),port=reserve.address().port;await close(reserve);
  await writeFile(path.join(root,'api.cjs'),"let ready=false;setTimeout(()=>ready=true,500);require('http').createServer((req,res)=>res.writeHead(ready&&req.url==='/health'?200:503).end()).listen(process.env.PORT,'127.0.0.1')");
  const spec={cwd:'.',label:'接口',port,healthPath:'/health',command:'node',args:['api.cjs']};
  const plan=await dependencyPlan(root,[spec,{...spec,port:external.address().port}]);
  const group=await startDependencies(root,plan);
  try{assert.deepEqual((await group.check()).map(x=>x.httpStatus),[200,200])}
  finally{await group.stop()}
  assert.equal(await listening(port),false);
  assert.equal(await listening(external.address().port),true);
  await assert.rejects(startDependencies(root,[plan[0],{...plan[1],healthPath:'/wrong'}]),/HTTP 404/);
  assert.equal(await listening(port),false);
  assert.equal(await listening(external.address().port),true);
});

test('Next.js 后端默认端口已占用时，网页收到实际分配的 API 地址',async t=>{
  const {fork}=await import('node:child_process');
  const root=await mkdtemp(fileURLToPath(new URL('.port-retry-',import.meta.url)));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const occupied=await listener((req,res)=>res.end('other'));
  t.after(()=>close(occupied));
  await writeFile(path.join(root,'api.cjs'),"require('http').createServer((req,res)=>res.end('project-api')).listen(process.env.PORT,'127.0.0.1')");
  await writeFile(path.join(root,'web.cjs'),"require('http').createServer((req,res)=>res.end(process.env.NEXT_PUBLIC_API_BASE)).listen(process.env.PORT,'127.0.0.1')");
  const fixed=occupied.address().port;
  const plan=[{exe:process.execPath,args:['api.cjs'],cwd:'.',port:fixed,alternatePort:true,clientOriginKeys:['NEXT_PUBLIC_API_BASE']},
    {exe:process.execPath,args:['web.cjs'],cwd:'.',port:0}];
  const child=fork(new URL('../local/service.mjs',import.meta.url),['planned',JSON.stringify(plan)],{cwd:root,stdio:['ignore','ignore','ignore','ipc']});
  const exited=once(child,'exit');
  try{
    const [msg]=await once(child,'message');assert.ok(msg.port,msg.error);
    const actual=await (await fetch('http://127.0.0.1:'+msg.port)).text();
    assert.notEqual(actual,'http://127.0.0.1:'+fixed);
    assert.equal(await (await fetch(actual)).text(),'project-api');
    assert.equal(await (await fetch('http://127.0.0.1:'+fixed)).text(),'other');
  }finally{child.kill('SIGTERM');await exited}
});

test('提前退出时显示缺失模块，不回显启动日志里的配置值',async t=>{
  const root=await mkdtemp(fileURLToPath(new URL('.startup-error-',import.meta.url)));
  t.after(()=>rm(root,{recursive:true,force:true}));
  await writeFile(path.join(root,'fail.cjs'),"console.error(\"private-test-config\\nModuleNotFoundError: No module named 'pymysql'\");process.exitCode=1");
  const service={cwd:'.',exe:process.execPath,args:['fail.cjs'],label:'测试服务',port:0};
  await assert.rejects(startDependencies(root,[service]),error=>
    error.message.includes('缺少 Python 模块 pymysql')&&!error.message.includes('private-test-config'));
});

test('macOS Python 原生扩展架构冲突时按扩展架构重试', {skip:process.platform!=='darwin'},async t=>{
  const root=await mkdtemp(fileURLToPath(new URL('.python-arch-',import.meta.url)));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const arch=process.arch==='arm64'?'arm64':'x86_64',other=arch==='arm64'?'x86_64':'arm64';
  const probe=await listener(()=>{}),port=probe.address().port;await close(probe);
  await writeFile(path.join(root,'serve.py'),[
    'from pathlib import Path',
    'import platform, sys',
    'from http.server import HTTPServer, SimpleHTTPRequestHandler',
    "flag=Path('first-attempt')",
    'if not flag.exists():',
    "    flag.touch()",
    `    sys.exit("incompatible architecture (have '${arch}', need '${other}')")`,
    `assert platform.machine()=='${arch}'`,
    `HTTPServer(('127.0.0.1',${port}),SimpleHTTPRequestHandler).serve_forever()`
  ].join('\n'));
  const service={exe:'/usr/bin/python3',cwd:'.',args:['serve.py'],port,label:'Python 服务',healthPath:'/'};
  const group=await startDependencies(root,[service]);
  try{assert.equal((await group.check())[0].httpStatus,200)}finally{await group.stop()}
});
