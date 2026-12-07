import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {verifyReleasePlan} from '../local/release-agent.mjs';

const root=fileURLToPath(new URL('../local',import.meta.url));
const sourceFile=path.join(root,'release-agent.mjs');
const target={label:'正式网站',kind:'server',destination:'https://example.test',scope:'网页服务',verification:'核对版本'};
const plan=(...sources)=>({summary:'预检结果',targets:sources.map(source=>({...target,source}))});

test('本机测试部署须提供完整的回环服务地址',async()=>{
  const local=plan('release-agent.mjs');
  Object.assign(local.targets[0],{environment:'local-test',destination:'http://localhost:8080/'});
  assert.deepEqual(await verifyReleasePlan(root,local),local);
  for(const destination of ['服务经 Nginx 对外提供接口','https://localhost.example.test','file:///etc/hosts','https://localhost@other.test']){
    local.targets[0].destination=destination;
    await assert.rejects(verifyReleasePlan(root,local),/本机访问地址/);
  }
});

test('正式目标保留原有字段，本地依据统一为项目相对路径',async()=>{
  for(const source of ['release-agent.mjs',sourceFile,sourceFile+':31','[发布入口](release-agent.mjs#L31-L38)']){
    const result=await verifyReleasePlan(root,plan(source));
    assert.deepEqual(result,plan('release-agent.mjs'));
  }
});

test('多条带行号的 Markdown 引用可定位到真实文件',async()=>{
  const citations='[未找到的说明](missing.md:3) · [发布入口]('+sourceFile+':31) · [目标定义](release-plan.json:4)';
  assert.deepEqual(await verifyReleasePlan(root,plan(citations)),plan('release-agent.mjs'));
});

test('目录、外部文件和远程链接不能作为依据，也不能静默降级为单目标方案',async()=>{
  for(const invalid of ['.','[外部文件](../package.json:1)','[网站](https://example.test)','不存在.md']){
    await assert.rejects(verifyReleasePlan(root,plan('release-agent.mjs',invalid)),/正式网站.*依据/);
  }
  assert.deepEqual(await verifyReleasePlan(root,plan()),plan());
});
