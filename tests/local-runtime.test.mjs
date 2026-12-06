import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { discover } from '../local/discovery.mjs';

const project=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const site=await realpath(project);

test('缺少 Codex 仍可发现实际目录，重复来源只显示一个项目',async()=>{
  const result=await discover([site,site], path.join(project,'tests','no-such-codex-directory'));
  assert.equal(result.codexAvailable,false);
  assert.deepEqual(result.projects.map(p=>[p.path,p.adapter]),[[site,'workbench']]);
});

test('安装后台通过实际 HTTP 核验、重复运行、停止与重新打开',async(t)=>{
  const data=await mkdtemp(path.join(project,'tests','.runtime-'));
  t.after(()=>rm(data,{force:true,recursive:true}));
  const other=http.createServer((req,res)=>res.end('other service'));
  other.listen(0,'127.0.0.1');
  await once(other,'listening');
  t.after(()=>other.close());
  const otherUrl='http://127.0.0.1:'+other.address().port;
  const portProbe=http.createServer().listen(0,'127.0.0.1');
  await once(portProbe,'listening');
  const port=portProbe.address().port;
  await new Promise(r=>portProbe.close(r));
  const base='http://127.0.0.1:'+port+'/api/';
  const api=async(route,method='GET',body)=>{
    const res=await fetch(base+route,{method,headers:{'X-Workbench':'local'},body:body&&JSON.stringify(body)});
    const result=await res.json();
    assert.equal(res.status,200,JSON.stringify(result));return result;
  };
  async function boot(){
    const proc=spawn(process.execPath,[path.join(project,'local/server.mjs')],{env:{...process.env,WORKBENCH_DATA:data,WORKBENCH_PORT:String(port)},stdio:['ignore','pipe','inherit']});
    const exit=once(proc,'exit');
    await Promise.race([once(proc.stdout,'data'),exit.then(()=>{throw Error('后台提前退出');})]);
    async function close(){
      if(proc.exitCode===null && proc.signalCode===null) proc.kill();
      await exit;
    }
    t.after(close);
    return close;
  }
  // Existing installations can retain scan sources registered before manual entry was removed.
  await writeFile(path.join(data,'state.json'),JSON.stringify({roots:[site],history:[]}));
  const close=await boot();
  const headers={'X-Workbench':'local','Content-Type':'application/json'};
  assert.equal((await fetch(base+'choose-directory',{method:'POST',headers})).status,404);
  assert.equal((await fetch(base+'scan',{method:'POST',headers,body:JSON.stringify({root:site})})).status,400);
  const catalog=await api('scan','POST',{});
  const selected=catalog.projects.find(p=>p.path===site);
  assert.equal(selected.adapter,'workbench');
  const route='projects/'+selected.id+'/';
  const detail=await api(route+'details','POST');
  assert.equal(detail.project.path,site);
  assert.ok(detail.disk.total>0);
  assert.ok(detail.disk.rows.some(row=>row.path==='src'&&row.directory));
  assert.ok(detail.delivery.ops.some(op=>op.key==='build'));
  const repeat=await api(route+'details','POST');
  assert.notEqual(repeat.at,detail.at);
  const [a,b]=await Promise.all([api(route+'start','POST'),api(route+'start','POST')]);
  assert.equal(a.pid,b.pid);
  const service=await api(route+'runtime');
  assert.equal(service.status,'运行中');
  const launched=await fetch(service.url);
  assert.equal(launched.url,new URL('/',base).href);
  assert.match(await launched.text(), /name="workbench-local"/);
  const identity=await fetch(new URL('/api/identity', service.url)).then(r=>r.json());
  assert.equal(identity.instance,(await api('identity')).instance);
  assert.equal((await fetch(base+route+'stop',{method:'POST'})).status,403);
  const stopped=await api(route+'stop','POST');
  assert.equal(stopped.url,null);
  assert.equal(stopped.history[0].reachable,false);
  await assert.rejects(fetch(service.url));
  assert.equal(await (await fetch(otherUrl)).text(),'other service');
  const again=await api(route+'start','POST');
  await close();
  for(let i=0;i<30;i++){
    try { await fetch(again.url); await delay(30); } catch {break;}
  }
  await assert.rejects(fetch(again.url));
  await boot();
  const reopened=await api('projects');
  assert.ok(reopened.roots.includes(site));
  const restored=await api(route+'runtime');
  assert.equal(restored.pid,null);
  assert.ok(restored.history.some(item=>item.action==='stop' && item.pid===service.pid));
});

test('测试、样例、旧会话路径和自称演示的项目不进入正式清单',async()=>{
  const {excludedRoot,sampleMetadata}=await import('../local/project-info.mjs');
  for(const root of ['code/game_test','code/Demo/shop','code/fixtures/pay','Documents/Codex/2026-08-26/30','code/dist/client','code/实验/示例项目']) assert.equal(excludedRoot(root),true,root);
  assert.equal(excludedRoot('code/contest-manager'),false);
  assert.equal(sampleMetadata('Payment Demo'),true);
  assert.equal(sampleMetadata('This is a demo project for managing payments'),true);
  assert.equal(sampleMetadata('支付管理系统，包含自动化测试'),false);
  const real=await discover([site],path.join(project,'tests','no-such-codex-directory'));
  assert.ok(real.projects[0].description.includes('真实工程'));
  assert.equal(real.projects[0].descriptionSource,'package.json');
});
