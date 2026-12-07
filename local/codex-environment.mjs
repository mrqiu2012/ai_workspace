import path from 'node:path';
import {access} from 'node:fs/promises';
import {codexExecutables,env,exec} from './launch-plan.mjs';

// Windows npm launchers are cmd shims. Run their installed JS entry directly.
export async function codexCommand(file){
  if(process.platform==='win32' && /\.cmd$/i.test(file)){
    const script=path.join(path.dirname(file),'node_modules','@openai','codex','bin','codex.js');
    await access(script);
    return {bin:process.execPath,prefix:[script]};
  }
  return {bin:file,prefix:[]};
}

export function macProxyEnvironment(base,settings){
  if(Object.entries(base).some(([key,value])=>/^(https?|all)_proxy$/i.test(key)&&value))return base;
  const field=key=>settings.match(new RegExp('^\\s*'+key+'\\s*:\\s*(.+?)\\s*$','m'))?.[1];
  const result={...base};
  for(const [scheme,key] of [['HTTP','HTTP_PROXY'],['HTTPS','HTTPS_PROXY']]){
    if(field(scheme+'Enable')!=='1')continue;
    const host=field(scheme+'Proxy'),port=Number(field(scheme+'Port'));
    if(!host||!/^[\w.:[\]-]+$/.test(host)||!Number.isInteger(port)||port<1||port>65535)continue;
    result[key]='http://'+(host.includes(':')&&!host.startsWith('[')?'['+host+']':host)+':'+port;
  }
  if(!result.HTTP_PROXY&&!result.HTTPS_PROXY)return base;
  const exceptions=settings.match(/ExceptionsList\s*:\s*<array>\s*\{([^}]*)\}/)?.[1]||'';
  const bypass=[...exceptions.matchAll(/^\s*\d+\s*:\s*(\S+)/gm)].map(m=>m[1]);
  result.NO_PROXY=[base.no_proxy||base.NO_PROXY,...bypass,'localhost','127.0.0.1','::1'].filter(Boolean).join(',');
  result.no_proxy=result.NO_PROXY;
  return result;
}

export async function codexEnvironments(){
  if(process.platform==='darwin'){
    const settings=await exec('/usr/sbin/scutil',['--proxy'],{timeout:2000}).catch(()=>null);
    const system=macProxyEnvironment(env,settings?.stdout||'');
    if(system!==env)return [system,env];
  }
  return [env];
}

export async function rankedCodexCommands(){
  const paths=await codexExecutables();
  const commands=await Promise.all(paths.map(async file=>{
    try{
      const command=await codexCommand(file);
      const {stdout}=await exec(command.bin,[...command.prefix,'--version'],{env,timeout:4000,windowsHide:true});
      const version=stdout.match(/\bcodex(?:-cli)?\s+(\d+\.\d+\.\d+)/i)?.[1];
      return version?{...command,version}:null;
    }catch{return null}
  }));
  const usable=commands.filter(Boolean).sort((a,b)=>b.version.localeCompare(a.version,'en',{numeric:true}));
  if(!usable.length)throw Error('检测到的 Codex CLI 均无法启动，请检查本机 Codex 安装。');
  return usable;
}
