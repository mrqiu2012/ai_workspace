import { Worker } from 'node:worker_threads';

const han=/\p{Script=Han}/u;
const otherScript=/[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Cyrillic}\p{Script=Arabic}]/u;
const englishSentence=/\b(?:[a-z][a-z'-]*[ ,]+){3,}(?:the|with|for|from|and|that|of|to|in|using|is|on|can)\b|\b(?:the|this|that|with|for|from|which|a|an|to|lets|offers|includes|supports|provides|allows|helps|used|designed)(?:[ ,]+[a-z][a-z'-]*){3,}/i;
export function chineseProse(text){
  return han.test(text) && !otherScript.test(text) && !englishSentence.test(text);
}

// Reviewed translations for terms and product names that the general model misinterprets.
const reviewed=new Map([
  ['Anti-Counterfeiting Verification · BUTCHER','用于核验 BUTCHER 产品真伪。'],
  ['Anti-Counterfeiting Verification · Indian Herbal Solutions','用于核验 Indian Herbal Solutions 产品真伪。'],
  ['This is the home of the pi agent harness project including our self extensible coding agent.','pi 的智能体开发框架，包含可自行扩展功能的编程助手。'],
  ['Population-scale, persona-driven infrastructure for evaluating AI systems','通过大规模模拟不同类型的用户，评估人工智能系统。'],
  ['VibeGo Plus is a uni-app x client and local Node.js bridge server for driving Codex Desktop from a mobile or tablet interface.','通过手机或平板操作 Codex 桌面端，由 uni-app x 客户端和本地 Node.js 服务连接两端。'],
  ['A 90-second film that renders live in the browser from one 1.6 MB HTML file.','一部在浏览器中实时渲染的 90 秒短片，整个作品装在一个 1.6 MB 的 HTML 文件中。']
]);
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
    if(reviewed.has(source) || cache.has(source)){
      p.description=reviewed.get(source)??cache.get(source);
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
