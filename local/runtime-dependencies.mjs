import {fork} from 'node:child_process';
import net from 'node:net';
import path from 'node:path';
import {access} from 'node:fs/promises';
import {constants} from 'node:fs';
import {inside,validateServices} from './launch-plan.mjs';
import {excerpt} from './project-info.mjs';

export async function dependencyPlan(root,items){
  if(!Array.isArray(items)||items.length>12)throw Error('请先核对本机依赖并提供 dependencies');
  const plan=[],ports=new Set();
  for(const item of items){
    const {port,healthPath,command,args}=item;
    if(!Number.isInteger(port)||port<1||port>65535||ports.has(port))throw Error('依赖服务需要各自实际使用的固定端口');
    ports.add(port);
    if(typeof healthPath!=='string'||(healthPath&&!/^\/(?!\/)[^\\\s#]*$/.test(healthPath)))throw Error('依赖核验需要本机服务的相对路径');
    let service;
    if(/^\.\/(?:[\w.-]+\/)*[\w.-]+\.sh$/.test(command)){
      const cwd=await inside(root,item.cwd||'.');
      const exe=await inside(root,path.resolve(cwd,command));
      const relative=path.relative(root,exe).split(path.sep).join('/');
      const docs=await Promise.all([excerpt(root,'README.md'),excerpt(cwd,'README.md')]);
      if(!Array.isArray(args)||args.length||!docs.some(text=>text.split(/\r?\n/).some(line=>[command,'./'+relative].includes(line.trim()))))
        throw Error('未核实项目文档中的独立启动脚本');
      await access(exe,constants.X_OK);
      service={exe,args:[],cwd:path.relative(root,cwd),label:item.label,port};
    }else [service]=await validateServices(root,{services:[item]});
    plan.push({...service,healthPath});
  }
  return plan;
}

export async function listening(port){
  return new Promise(resolve=>{
    const socket=net.connect(port,'127.0.0.1');
    const finish=value=>{socket.destroy();resolve(value)};
    socket.setTimeout(800);socket.once('connect',()=>finish(true)).once('error',()=>finish(false)).once('timeout',()=>finish(false));
  });
}
export async function checkDependency({port,healthPath,label}){
  if(!healthPath){
    if(!await listening(port))throw Error(label+' 未监听 '+port);
    return {label,port};
  }
  const url='http://127.0.0.1:'+port+healthPath;
  const response=await fetch(url,{redirect:'manual',signal:AbortSignal.timeout(1800)}).catch(()=>null);
  await response?.body?.cancel();
  if(!response?.ok)throw Error(label+' 未就绪：'+url+(response?' HTTP '+response.status:''));
  return {label,url,httpStatus:response.status};
}

export async function startDependencies(root,plan){
  const child=fork(new URL('./service.mjs',import.meta.url),['dependencies',JSON.stringify(plan)],{cwd:root,stdio:['ignore','ignore','ignore','ipc'],execArgv:[]});
  const exited=new Promise(resolve=>child.once('close',resolve));
  const stop=async()=>{if(child.connected)child.send('stop',()=>{});await exited};
  try{
    await new Promise((resolve,reject)=>{
      child.once('error',reject);
      child.once('close',()=>reject(Error('依赖服务进程已退出')));
      child.once('message',m=>m.error?reject(Error(m.error)):resolve());
    });
    return {exited,stop,check:()=>Promise.all(plan.map(checkDependency))};
  }catch(e){await stop();throw e}
}
