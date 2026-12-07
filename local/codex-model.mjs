import path from 'node:path';
import os from 'node:os';
import {readFile} from 'node:fs/promises';
import {exec} from './launch-plan.mjs';
import {rankedCodexCommands,codexEnvironments} from './codex-environment.mjs';
import {codexFailure} from './codex-error.mjs';
import {withThreadClient} from './codex-threads.mjs';

const recent=new Map();
const probing=new Map();

async function availableModels(command,env){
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
    },{command,env});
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

function invoke(command,env,args,options,input){
  const child=exec(command.bin,[...command.prefix,...args],{...options,env});
  child.child.stdin.on('error',()=>{});
  child.child.stdin.end(input);
  return child;
}

export async function selectCodex(commands,environments,probe){
  let lastError;
  for(const command of commands){
    for(const env of environments){
      try{return {command,env,...await probe(command,env)}}
      catch(error){lastError=error}
    }
  }
  throw lastError;
}

async function resolveCodex(root){
  const [commands,environments]=await Promise.all([rankedCodexCommands(),codexEnvironments()]);
  return selectCodex(commands,environments,(command,env)=>chooseModel(
    model=>invoke(command,env,['exec','--ephemeral','--skip-git-repo-check','--sandbox','read-only',
      ...(model?['--model',model]:[]),'-C',root,'只回复 OK，不调用任何工具。'],{cwd:root,timeout:60000,maxBuffer:2*1024*1024}),
    ()=>availableModels(command,env),null
  ));
}

export async function runCodex(args,options,input){
  const root=options.cwd;
  let selected=recent.get(root);
  if(!selected || selected.expires<=Date.now()){
    let check=probing.get(root);
    if(!check){
      check=resolveCodex(root).then(result=>{
        const verified={...result,expires:Date.now()+600000};
        recent.set(root,verified);
        return verified;
      }).finally(()=>probing.delete(root));
      probing.set(root,check);
    }
    selected=await check;
  }
  const {model,command,env}=selected;
  try{
    return await invoke(command,env,model?[args[0],'--model',model,...args.slice(1)]:args,options,input);
  }catch(error){
    if(recent.get(root)===selected)recent.delete(root);
    throw error;
  }
}
