import {spawn,execFileSync} from 'node:child_process';
import net from 'node:net';
import {checkDependency,listening} from './runtime-dependencies.mjs';
import path from 'node:path';
import {setTimeout as wait} from 'node:timers/promises';
import {env} from './launch-plan.mjs';

async function reserve(port){
  const listener=net.createServer();
  await new Promise((resolve,reject)=>listener.once('error',reject).listen(port,'127.0.0.1',resolve));
  const actual=listener.address().port;
  await new Promise(r=>listener.close(r));return actual;
}
const children=new Set();
function terminate(){
  for(const child of children){
    try{if(process.platform==='win32')execFileSync('taskkill',['/pid',String(child.pid),'/T','/F'],{stdio:'ignore'});else process.kill(-child.pid,'SIGKILL')}catch{}
  }
}
process.on('exit',terminate);
process.on('SIGTERM',()=>process.exit());
async function startService(root,s,port,clientOrigins,dependencies,arch){
  const args=s.args.map(a=>a.replaceAll('{port}',String(port)));
  const child=spawn(arch?'/usr/bin/arch':s.exe,arch?['-'+arch,s.exe,...args]:args,{cwd:path.resolve(root,s.cwd),env:{...env,...clientOrigins,PATH:path.dirname(s.exe)+path.delimiter+env.PATH,HOST:'127.0.0.1',PORT:String(port),NEXT_TELEMETRY_DISABLED:'1'},detached:process.platform!=='win32',stdio:['ignore','ignore','pipe']});
  let stderr='';
  child.stderr.on('data',chunk=>{stderr=(stderr+chunk.toString()).slice(-8192)});
  await new Promise((ok,fail)=>child.once('spawn',ok).once('error',fail));
  children.add(child);
  child.once('exit',()=>children.delete(child));
  const deadline=Date.now()+60000;
  for(;;){
    if(child.exitCode!==null||child.signalCode){
      // Surface a diagnostic without echoing project logs or configuration values.
      const mismatch=stderr.match(/incompatible architecture \(have '(arm64|x86_64)', need '(?:arm64|x86_64)'/);
      if(mismatch&&!arch&&process.platform==='darwin'&&/^python(?:3(?:\.\d+)?)?$/.test(path.basename(s.exe)))
        return startService(root,s,port,clientOrigins,dependencies,mismatch[1]);
      const missing=stderr.match(/ModuleNotFoundError: No module named '([a-zA-Z_][\w.]*)'/);
      const exception=stderr.match(/(?:^|\n)([\w.]+(?:Error|Exception)): ?(?:\((\d{3,5}),)?/g)?.at(-1)?.trim().replace(/[:, (]+$/,'');
      const mysql=stderr.match(/MySQL 初始化失败 \[([\w.]+(?:: [\w.]+)?(?: \(\d+\))?)\]/);
      const reason=mysql?'MySQL 初始化失败：'+mysql[1]:missing?'缺少 Python 模块 '+missing[1]:exception||(/MySQL 连接失败/.test(stderr)?'MySQL 初始化失败':'');
      throw Error(s.label+' 进程提前退出，'+(child.signalCode||'退出码 '+child.exitCode)+(reason?'（'+reason+'）':''));
    }
    const open=dependencies?await checkDependency(s).then(()=>true,()=>false):await listening(port);
    if(open){child.stderr.removeAllListeners('data');child.stderr.resume();break}
    if(Date.now()>deadline)throw Error(s.label+' 在 60 秒内未就绪：'+port+(s.healthPath||''));
    await wait(200);
  }
  return child;
}
export async function launch(root,plan,dependencies=false){
  let last;
  const clientOrigins={};
  for(const s of plan){
    if(dependencies && await listening(s.port)){
      if(!s.healthPath)throw Error(s.label+' 端口已占用，缺少可验证的接口');
      await checkDependency(s);
      last=s.port;continue;
    }
    const port=await reserve(s.port).catch(err=>{
      if(err.code==='EADDRINUSE' && s.alternatePort)return reserve(0);
      throw Error(s.label+' 无法使用端口 '+s.port+'（'+err.code+'）');
    });
    const child=await startService(root,s,port,clientOrigins,dependencies);
    for(const key of s.clientOriginKeys||[])clientOrigins[key]='http://127.0.0.1:'+port;
    child.once('exit',()=>process.exit(1));
    last=port;
  }
  return last;
}
