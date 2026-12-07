import { Worker } from 'node:worker_threads';

const han=/\p{Script=Han}/u;
const otherScript=/[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Cyrillic}\p{Script=Arabic}]/u;
const englishSentence=/\b(?:[a-z][a-z'-]*[ ,]+){3,}(?:the|with|for|from|and|that|of|to|in|using|is|on|can)\b|\b(?:the|this|that|with|for|from|which|a|an|to|lets|offers|includes|supports|provides|allows|helps|used|designed)(?:[ ,]+[a-z][a-z'-]*){3,}/i;
export function chineseProse(text){
  return han.test(text) && !otherScript.test(text) && !englishSentence.test(text);
}

const cache=new Map();
function fallback(project){
  if(project.type==='自媒体')return '已发现本期制作材料，原文说明暂未译出。';
  return (project.adapter?'已识别本地运行入口，':'已识别项目目录，')+'原文说明暂未译出。';
}
function translateBatch(texts){
  return new Promise((resolve,reject)=>{
    const worker=new Worker(new URL('./translate-worker.mjs',import.meta.url),{workerData:texts,execArgv:[]});
    const timer=setTimeout(()=>{
      reject(Error('本机翻译超时'));
      worker.terminate();
    },30000);
    worker.once('message',result=>{clearTimeout(timer);resolve(result);worker.terminate();});
    worker.once('error',error=>{clearTimeout(timer);reject(error);});
    worker.once('exit',code=>{clearTimeout(timer);reject(Error('本机翻译进程已退出 '+code));});
  });
}
export async function localizeDescriptions(projects){
  const pending=new Map();
  for(const p of projects){
    if(chineseProse(p.description))continue;
    const source=p.description.trim();
    if(cache.has(source)){
      p.description=cache.get(source);
    }else if(!otherScript.test(source) && /[a-z]/i.test(source)){
      if(!pending.has(source))pending.set(source,[]);
      pending.get(source).push(p);
    }else p.description=fallback(p);
  }
  if(!pending.size)return;
  const texts=[...pending.keys()];
  let translations=[];
  try {translations=await translateBatch(texts);}catch(error){console.error('本机说明翻译失败',error.message);}
  for(const [i,source] of texts.entries()){
    const zh=translations[i]?.trim();
    if(zh && chineseProse(zh)){
      if(cache.size>=2000)cache.delete(cache.keys().next().value);
      cache.set(source,zh);
    }
    for(const p of pending.get(source))p.description=cache.get(source)??fallback(p);
  }
}
