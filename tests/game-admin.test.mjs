import test from 'node:test';
import assert from 'node:assert/strict';
import {adminAddress,gameAdminStore} from '../local/game-admin.mjs';

test('每款游戏分别绑定入口，重新检测保留正在使用的手动绑定',async()=>{
  const data=new Map(),cache={read:key=>data.get(key),write:(key,value)=>data.set(key,value)};
  let finish,calls=0;
  const store=gameAdminStore(cache,()=>{calls++;return new Promise(resolve=>{finish=resolve})});
  const a={id:'one',path:'/one'},b={id:'two',path:'/two'};
  const scan=store.detect(a),again=store.detect(a);
  store.bind(a,'https://game-a.invalid/settings');
  store.bind(b,'/studio');
  finish({address:'/levels',items:[{label:'关卡一'}],at:'now'});
  await Promise.all([scan,again]);
  assert.equal(calls,1);
  assert.equal(store.read(a).override,'https://game-a.invalid/settings');
  assert.equal(store.read(a).address,'/levels');
  assert.equal(store.read(b).override,'/studio');
  assert.deepEqual(store.read(b).items,[]);
  assert.equal(store.bind(a,'').address,'/levels');
  assert.equal(store.read({...a,path:'/changed'}).at,null);
});
test('独立后台支持本机端口与游戏路由，排除非网页和带凭据地址',()=>{
  for(const value of ['http://127.0.0.1:8123/admin','https://example.org/control','/editor/levels'])assert.equal(adminAddress(value),value);
  for(const value of ['//evil.invalid','file:///anything','javascript:1','http://user:pw@host.com','./admin','/','/\\example.org'])assert.equal(adminAddress(value),'');
});
