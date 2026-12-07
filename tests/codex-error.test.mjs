import assert from 'node:assert/strict';
import test from 'node:test';
import {codexFailure} from '../local/codex-error.mjs';
import {chooseModel} from '../local/codex-model.mjs';

test('模型不兼容显示实际 CLI 版本、模型和可执行的解决办法',()=>{
  const stderr='OpenAI Codex v0.144.6 (research preview)\nERROR: '+JSON.stringify({
    type:'error',status:400,error:{code:'model_not_found',message:"The 'gpt-6.1-sol' model is not supported when using Codex with a ChatGPT account."}
  });
  const message=codexFailure({stderr},'扫描失败').message;
  assert.match(message,/0\.144\.6/);
  assert.match(message,/ChatGPT 账号/);
  assert.match(message,/gpt-6\.1-sol/);
  assert.match(message,/config\.toml/);
});

test('参数版本问题和未登录分别给出对应的处理办法',()=>{
  assert.match(codexFailure({stderr:"error: unexpected argument '--output-schema' found"},'失败').message,/更新这份 Codex CLI/);
  assert.match(codexFailure({stderr:'ERROR: unexpected status 401 Unauthorized'},'失败').message,/codex login status/);
});

test('普通警告、业务错误和敏感的命令行不会进入界面',()=>{
  const error={stderr:'warning: Model metadata not found.\nERROR: failed to read a file: PRIVATE_DATA',cmd:'PRIVATE_DATA'};
  assert.equal(codexFailure(error,'执行超时').message,'执行超时');
});

const unavailable=name=>({stderr:'ERROR: '+JSON.stringify({error:{code:'model_not_found',message:"The '"+name+"' model is not supported when using Codex with a ChatGPT account."}})});
test('默认模型被拒后，跳过重复型号，选用第一个实际可用的模型',async()=>{
  const attempts=[];
  const choice=await chooseModel(async name=>{
    attempts.push(name);
    if(name!=='working')throw unavailable(name||'original');
  },async()=>['original','denied','denied','working'],null);
  assert.deepEqual(attempts,[null,'denied','working']);
  assert.equal(choice.model,'working');
  assert.match(choice.reason,/original/);
});
test('候选用尽保留原因与处理办法，普通故障不触发切换',async()=>{
  await assert.rejects(chooseModel(async()=>{throw unavailable('original')},async()=>['alternate'],null),/其他模型也不可用.*更新 Codex CLI/);
  const network=Error('network');
  await assert.rejects(chooseModel(async()=>{throw network},()=>assert.fail('不应查询候选'),null),e=>e===network);
});

test('扫描依次核验网络和 CLI，实际请求成功才采用',async()=>{
  const {selectCodex}=await import('../local/codex-model.mjs');
  const calls=[];
  const choice=await selectCodex(['new','other'],['system','shell'],async(cli,network)=>{
    calls.push([cli,network]);
    if(cli==='new'||network==='shell')throw Error('probe failed');
    return {model:'available'};
  });
  assert.deepEqual(calls,[['new','system'],['new','shell'],['other','system']]);
  assert.deepEqual(choice,{command:'other',env:'system',model:'available'});
});

test('读系统代理并保留本机直连，已有代理配置优先',async()=>{
  const {macProxyEnvironment}=await import('../local/codex-environment.mjs');
  const settings='HTTPSEnable : 1\n HTTPSProxy : localhost\n HTTPSPort : 3128\n ExceptionsList : <array> {\n 0 : *.local\n }';
  const result=macProxyEnvironment({},settings);
  assert.equal(result.HTTPS_PROXY,'http://localhost:3128');
  assert.match(result.NO_PROXY,/127\.0\.0\.1/);
  assert.match(result.NO_PROXY,/\*\.local/);
  const explicit={https_proxy:'http://other:8080'};
  assert.equal(macProxyEnvironment(explicit,settings),explicit);
  const direct={};
  assert.equal(macProxyEnvironment(direct,'HTTPEnable : 0'),direct);
});
