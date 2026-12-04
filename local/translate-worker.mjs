// Run the packaged Bergamot Web Worker and its bundled model in an isolated Node worker.
import { readFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { runInThisContext } from 'node:vm';
import { parentPort, workerData } from 'node:worker_threads';

const runtime=new URL('./worker/',import.meta.resolve('@browsermt/bergamot-translator'));
const modelDir=new URL('./translation-data/',import.meta.url);
let dispatch, response;
globalThis.self={
  location:runtime,
  fetch:async()=>new Response(await readFile(new URL('bergamot-translator-worker.wasm',runtime)),{headers:{'Content-Type':'application/wasm'}}),
  importScripts:()=>loadScript('bergamot-translator-worker.js'),
  addEventListener:(_,callback)=>{dispatch=callback;},
  postMessage:message=>{response=message;}
};
function loadScript(name){
  runInThisContext(readFileSync(new URL(name,runtime),'utf8'),{filename:name});
}
async function call(name,...args){
  await dispatch({data:{id:1,name,args}});
  if(response.error)throw Error(response.error.message);
  return response.result;
}
loadScript('translator-worker.js');
const pair={from:'en',to:'zh'};
const binary=name=>readFile(new URL(name,modelDir));
await call('initialize',{useNativeIntGemm:false});
await call('loadTranslationModel',pair,{
  model:await binary('model.enzh.intgemm.alphas.bin'),
  shortlist:await binary('lex.50.50.enzh.s2t.bin'),
  vocabs:await Promise.all(['srcvocab.enzh.spm','trgvocab.enzh.spm'].map(binary))
});
const results=await call('translate',{models:[pair],texts:workerData.map(text=>({text,html:false,qualityScores:false}))});
parentPort.postMessage(results.map(r=>r.target.text));
