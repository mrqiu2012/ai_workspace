import {codexFailure} from './codex-error.mjs';
import {projectPrompt} from './agent-prompt.mjs';
import http from 'node:http';
import {randomUUID} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {runCodex} from './codex-model.mjs';

const empty={type:'object',properties:{},additionalProperties:false};
const inspect={name:'inspect_project',description:'只读检查项目运行入口、依赖和当前受管进程',inputSchema:empty};
const dependency={type:'object',properties:{
  cwd:{type:'string'},command:{type:'string'},args:{type:'array',items:{type:'string'}},port:{type:'integer'},
  label:{type:'string'},healthPath:{type:'string',description:'项目实际提供的只读 HTTP 就绪路径；非 HTTP 服务填空字符串'}
},required:['cwd','command','args','port','label','healthPath'],additionalProperties:false};
const launch={name:'start_project',description:'按顺序启动 dependencies，再启动客户端或网页主入口。services 是替代网页主入口的方案。',inputSchema:{
  type:'object',additionalProperties:false,required:['dependencies'],properties:{dependencies:{type:'array',items:dependency},services:{type:'array',items:{type:'object',properties:{
    cwd:{type:'string'},command:{type:'string'},args:{type:'array',items:{type:'string'}},port:{type:'integer'},label:{type:'string'}
  },required:['cwd','command','args','port','label'],additionalProperties:false}}}
}};
const stop={name:'stop_project',description:'停止当前项目已登记的进程',inputSchema:empty};
const verify={name:'verify_result',description:'回读实际进程及访问地址，核验操作是否完成',inputSchema:empty};

export async function runRuntimeCodex({root,action,dispatch,onStep,managedEntry=false}){
  const tools=[inspect,action==='start'?launch:stop,verify];
  const prompt=projectPrompt(root,action==='start'
    ?'帮我用工作台把这个项目跑起来，确认能正常打开。'
    :'帮我停掉工作台启动的这个项目。');
  let inspected=false,acted=false,actionError,actionResult;
  const options={root,prompt,tools,done:name=>name==='verify_result',dispatch:async(name,args)=>{
    if(name!=='inspect_project'&&!inspected)throw Error('请先检查当前项目');
    if(name==='verify_result'&&!acted)throw actionError||Error('请先执行本次操作');
    onStep(name);
    if(name==='start_project'||name==='stop_project'){
      if(acted)return actionResult;
      try{
        const value=await dispatch(name,args);
        actionResult=value;
        acted=true;
        actionError=null;
        return value;
      }catch(error){actionError=error;throw error}
    }
    const value=await dispatch(name,args);
    if(name==='inspect_project')inspected=true;
    return value;
  }};
  try{return await runAgentTools({...options,toolOnly:managedEntry})}
  catch(error){
    const steps=error.runtimeTrace?.steps;
    if(!steps||(!steps.length&&!error.message.startsWith('Codex 未返回工具核验结果')))throw error;
    // If the agent could not finish with its first tool set, retry through the other route.
    try{
      const trace=await runAgentTools({...options,toolOnly:acted||!managedEntry});
      trace.steps=[...steps,...trace.steps];
      return trace;
    }catch(retryError){
      if(retryError.runtimeTrace)retryError.runtimeTrace.steps=[...steps,...retryError.runtimeTrace.steps];
      throw retryError;
    }
  }
}

export async function runAgentTools({root,prompt,tools,done,dispatch,toolOnly=false,timeout=300000}){
  const token=randomUUID();
  let verified=false,busy=false,lastError='';
  const evidence=[];
  let inFlight;
  const server=http.createServer(async(req,res)=>{
    if(req.method!=='POST'||req.headers.authorization!=='Bearer '+token)return res.writeHead(403).end();
    const send=x=>res.writeHead(200,{'content-type':'application/json'}).end(JSON.stringify(x));
    let name;
    try{
      let raw='';for await(const chunk of req){raw+=chunk;if(raw.length>24000)throw Error('工具参数过长')}
      const body=JSON.parse(raw);
      if(body.list)return send({tools});
      name=body.name;
      if(!tools.some(t=>t.name===name)||busy||verified)throw Error('当前任务无法执行此步骤');
      busy=true;
      let value;
      try{inFlight=Promise.resolve().then(()=>dispatch(name,body.args||{}));value=await inFlight;}finally{busy=false;inFlight=null}
      verified=done(name,value);
      evidence.push({tool:name,at:new Date().toISOString(),result:value});
      send({content:[{type:'text',text:JSON.stringify(value)}]});
    }catch(e){
      lastError=e.message;
      evidence.push({tool:name,at:new Date().toISOString(),error:lastError});
      send({isError:true,content:[{type:'text',text:lastError}]});
    }
  });
  try{
    await new Promise((ok,fail)=>server.once('error',fail).listen(0,'127.0.0.1',ok));
    const cfg='mcp_servers.project_runtime={command='+JSON.stringify(process.execPath)+',args='+JSON.stringify([fileURLToPath(new URL('./runtime-mcp.mjs',import.meta.url)),String(server.address().port),token])+',required=true,default_tools_approval_mode="approve",tool_timeout_sec='+Math.ceil(timeout/1000)+'}';

    const job=runCodex(['exec','--ephemeral','--skip-git-repo-check','--sandbox','read-only',...(toolOnly?['--disable','shell_tool','--disable','unified_exec']:[]),'-c',cfg,'-c','model_reasoning_effort="low"','-C',root,prompt],{cwd:root,timeout,maxBuffer:8*1024*1024});
    let output='';
    try{output=(await job).stdout.trim().slice(-2000)}catch(e){if(!verified)throw codexFailure(e,lastError||(e.killed?'Codex 执行超时':'Codex 未完成本次执行'))}
    if(!verified)throw Error(lastError||'Codex 未返回工具核验结果'+(output&&!toolOnly?'：'+output.slice(0,200):''));
    return {agent:'本机 Codex',prompt,steps:evidence,summary:output};
  }catch(e){e.runtimeTrace={prompt,steps:evidence};throw e}
  finally{server.close();server.closeIdleConnections();await inFlight?.catch(()=>{})}
}
