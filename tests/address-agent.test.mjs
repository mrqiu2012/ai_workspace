import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,realpath,rm} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {verifiedAddresses,withDetected} from '../local/address-agent.mjs';

test('检测结果逐行核对网址，保留路径，排除猜测、凭据和目录外文件',async t=>{
  const dir=await realpath(await mkdtemp(path.join(path.dirname(fileURLToPath(import.meta.url)),'.address-')));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  await writeFile(path.join(dir,'target.mjs'),"const upstream='https://app.product.test/api';\nconst unrelated='https://app.product.test.fake';");
  const entry={source:'target.mjs',line:1,url:'https://app.product.test/api',label:'API 地址'};
  const result=await verifiedAddresses(dir,[entry,entry,{...entry,url:'https://app.product.test'},{...entry,line:2},{...entry,source:'../target.mjs'},{...entry,url:'https://a:b@app.product.test/api'}]);
  assert.deepEqual(result,[entry]);
  const basic={url:'https://ui.product.test/',label:'网页地址',source:'README.md'};
  assert.deepEqual(withDetected(basic,result).addresses,[basic,entry]);
});
