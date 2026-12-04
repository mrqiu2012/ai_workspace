// Serve the updated installation while the previous backend still owns active services.
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {once} from 'node:events';

const host='127.0.0.1',port=4788,oldPort=4787;
const previous='http://'+host+':'+oldPort,origin='http://'+host+':'+port;
const headers={'X-Workbench':'local'};
const oldApi=async route=>{
  const response=await fetch(previous+'/api/'+route,{headers,signal:AbortSignal.timeout(5000)});
  if(!response.ok)throw Error('原后台无法读取 '+route);
  return response.json();
};
if((await oldApi('identity')).app!=='local-project-workbench')throw Error('原端口未运行项目工作台');
const owners=new Set();
const {projects}=await oldApi('projects');
await Promise.all(projects.filter(p=>p.type!=='自媒体').map(async p=>{
  if((await oldApi('projects/'+p.id+'/runtime')).pid)owners.add(p.id);
}));
const reserve=http.createServer().listen(0,host);
await once(reserve,'listening');const fresh=reserve.address().port;
await new Promise(r=>reserve.close(r));
const resources=process.argv[2]||path.join(os.homedir(),'Applications/项目工作台.app/Contents/Resources');
const child=spawn(path.join(resources,'node'),[path.join(resources,'local/server.mjs')],{env:{...process.env,WORKBENCH_PORT:String(fresh)},stdio:['ignore','pipe','inherit']});
process.on('exit',()=>child.kill());
child.once('exit',code=>process.exit(code||0));
await once(child.stdout,'data');
const gateway=http.createServer(async(req,res)=>{
  if(req.headers.host!==host+':'+port)return res.writeHead(403).end();
  if(req.url==='/.workbench-preview' && req.method==='GET' && req.headers.origin===previous)
    return res.writeHead(200,{'Access-Control-Allow-Origin':previous,'Cache-Control':'no-store'}).end('local-project-workbench-preview');
  if(req.headers.origin && req.headers.origin!==origin)return res.writeHead(403).end();
  const runtime=req.url.match(/^\/api\/projects\/([a-f0-9]{24})\/(runtime|start|stop)$/);
  // Shared catalog, state and delivery receipts stay with the original owner during the transition.
  let legacy=/^\/(?:api\/(?:projects|scan|choose-directory)$|episode-covers\/|project-icons\/)/.test(req.url)||req.url.endsWith('/deliver');
  if(runtime && owners.has(runtime[1])){
    try{legacy=Boolean((await oldApi('projects/'+runtime[1]+'/runtime')).pid)}catch{return res.writeHead(503).end()}
    if(!legacy)owners.delete(runtime[1]);
  }
  const target=legacy?oldPort:fresh,forward={...req.headers,host:host+':'+target};
  if(forward.origin)forward.origin='http://'+forward.host;
  const upstream=http.request({host,port:target,path:req.url,method:req.method,headers:forward},reply=>{res.writeHead(reply.statusCode,reply.headers);reply.pipe(res)});
  upstream.on('error',()=>{if(!res.headersSent)res.writeHead(503);res.end()});
  req.pipe(upstream);
});
process.on('SIGTERM',()=>gateway.close(()=>process.exit()));
gateway.listen(port,host,()=>console.log(origin+' · 保留 '+owners.size+' 个旧后台服务'));
