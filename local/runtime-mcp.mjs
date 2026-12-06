// The MCP process has access to one short-lived operation on one registered project.
import {createInterface} from 'node:readline';

const [port,token]=process.argv.slice(2);
async function request(body){
  const response=await fetch('http://127.0.0.1:'+port,{method:'POST',headers:{Authorization:'Bearer '+token},body:JSON.stringify(body)});
  if(!response.ok)throw Error('工作台任务连接已关闭');
  return response.json();
}
for await(const line of createInterface({input:process.stdin})){
  let msg;
  try{msg=JSON.parse(line)}catch{continue}
  if(msg.id==null)continue;
  let result,error;
  try{
    switch(msg.method){
      case 'initialize':
        result={protocolVersion:msg.params.protocolVersion,capabilities:{tools:{}},instructions:'这里的工具连接当前工作台页面，工具回执会更新页面，聊天回复仅作摘要。',serverInfo:{name:'project_runtime',version:'1.0'}};break;
      case 'ping':result={};break;
      case 'tools/list':result=await request({list:true});break;
      case 'tools/call':result=await request({name:msg.params.name,args:msg.params.arguments||{}});break;
      default:error={code:-32601,message:'Unknown method'};
    }
  }catch(e){error={code:-32603,message:e.message}}
  process.stdout.write(JSON.stringify({jsonrpc:'2.0',id:msg.id,...(error?{error}:{result})})+'\n');
}
