import path from 'node:path';
import os from 'node:os';
import {readFile} from 'node:fs/promises';
import {exec,env,executable} from './launch-plan.mjs';
import {codexFailure} from './codex-error.mjs';
import {withThreadClient} from './codex-threads.mjs';

const recent=new Map();
const probing=new Map();

async function availableModels(){
  try{
    const models=await withThreadClient(async rpc=>{
      const all=[];
      let cursor=null;
      do{
        const page=await rpc('model/list',{cursor,limit:100,includeHidden:false});
        all.push(...page.data.map(item=>item.model));
        cursor=page.nextCursor;
      }while(cursor);
      return all;
    });
    if(models.length)return models;
  }catch{/* Earlier CLIs may only provide the local model catalog. */}
  const home=process.env.CODEX_HOME||path.join(os.homedir(),'.codex');
  const catalog=await readFile(path.join(home,'models_cache.json'),'utf8').then(JSON.parse).catch(()=>null);
  return (catalog?.models||[]).filter(m=>m.visibility==='list').map(m=>m.slug);
}

export async function chooseModel(check,list,preferred){
  try{await check(preferred);return {model:preferred}}
  catch(error){
    const initial=codexFailure(error,'');
    if(initial.code!=='CODEX_MODEL_UNAVAILABLE')throw error;
    const skipped=new Set([preferred,initial.model]);
    const tried=[];
    for(const model of new Set(await list())){
      if(typeof model!=='string'||!model||skipped.has(model))continue;
      tried.push(model);
      try{await check(model);return {model,reason:initial.reason}}
      catch(next){if(codexFailure(next,'').code!=='CODEX_MODEL_UNAVAILABLE')throw next}
    }
    const why=tried.length?'已尝试的其他模型也不可用。':'当前账号未列出其他可用模型。';
    throw Object.assign(new Error(initial.reason+'。'+why+'请更新 Codex CLI，或运行 codex login status 核对账号后重试。'),{workbenchCodex:true});
  }
}

function invoke(bin,args,options,input){
  const child=exec(bin,args,{...options,env});
  child.child.stdin.on('error',()=>{});
  child.child.stdin.end(input);
  return child;
}

export async function runCodex(args,options,input){
  const bin=await executable('codex');
  const root=options.cwd;
  const key=JSON.stringify([bin,root]);
  const saved=recent.get(key);
  const preferred=saved?.expires>Date.now()?saved.model:null;
  // Resolve compatibility with a read-only request that receives no business prompt or tools.
  // Concurrent operations in the same project can share this check, never the operation itself.
  let check=probing.get(key);
  if(!check){
    check=chooseModel(model=>invoke(bin,['exec','--ephemeral','--skip-git-repo-check','--sandbox','read-only',
      ...(model?['--model',model]:[]),'-C',root,'只回复 OK，不调用任何工具。'],{cwd:root,timeout:60000,maxBuffer:2*1024*1024}),
      availableModels,preferred).finally(()=>probing.delete(key));
    probing.set(key,check);
  }
  const {model}=await check;
  if(model){
    recent.set(key,{model,expires:Date.now()+600000});
  }
  return invoke(bin,model?[args[0],'--model',model,...args.slice(1)]:args,options,input);
}
