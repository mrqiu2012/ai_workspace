import {spawn,execFileSync} from 'node:child_process';
import net from 'node:net';
import path from 'node:path';
import {setTimeout as wait} from 'node:timers/promises';
import {env} from './launch-plan.mjs';

async function reserve(port){
  const listener=net.createServer();
  await new Promise((resolve,reject)=>listener.once('error',reject).listen(port,'127.0.0.1',resolve));
  const actual=listener.address().port;
  await new Promise(r=>listener.close(r));return actual;
}
const children=[];
function terminate(){
  for(const child of children){
    try{if(process.platform==='win32')execFileSync('taskkill',['/pid',String(child.pid),'/T','/F'],{stdio:'ignore'});else process.kill(-child.pid,'SIGKILL')}catch{}
  }
}
process.on('exit',terminate);
process.on('SIGTERM',()=>process.exit());
export async function launch(root,plan){
  let last;
  for(const s of plan){
    const port=await reserve(s.port).catch(err=>{
      if(err.code==='EADDRINUSE' && s.alternatePort)return reserve(0);
      throw Error(s.label+' 无法使用端口 '+s.port+'（'+err.code+'）');
    });
    const child=spawn(s.exe,s.args.map(a=>a.replaceAll('{port}',String(port))),{cwd:path.resolve(root,s.cwd),env:{...env,HOST:'127.0.0.1',PORT:String(port),NEXT_TELEMETRY_DISABLED:'1'},detached:process.platform!=='win32',stdio:'ignore'});
    await new Promise((ok,fail)=>child.once('spawn',ok).once('error',fail));
    children.push(child);
    const deadline=Date.now()+60000;
    for(;;){
      if(child.exitCode!==null||child.signalCode)throw Error(s.label+' 进程提前退出，退出码 '+child.exitCode);
      const open=await new Promise(resolve=>{const socket=net.connect(port,'127.0.0.1');socket.setTimeout(500);function finish(v){socket.destroy();resolve(v)}socket.once('connect',()=>finish(true)).once('error',()=>finish(false)).once('timeout',()=>finish(false))});
      if(open)break;
      if(Date.now()>deadline)throw Error(s.label+' 在 60 秒内没有监听预期端口');
      await wait(200);
    }
    child.once('exit',()=>process.exit(1));
    last=port;
  }
  return last;
}
