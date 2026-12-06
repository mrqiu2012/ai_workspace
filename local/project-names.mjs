import {projectDisplayName} from './project-display-name.mjs';
import {projectPrompt} from './agent-prompt.mjs';
import {excerpt} from './project-info.mjs';
import {runAgentTools} from './runtime-codex.mjs';

const hasChinese=text=>typeof text==='string' && /\p{Script=Han}/u.test(text);
const inspectTool={name:'inspect_project_info',description:'读取当前项目的实际资料和管理详情',inputSchema:{type:'object',properties:{},additionalProperties:false}};
const submitTool={name:'submit_project_info',description:'返回本项目的中文名称、一句话用途和依据文件',inputSchema:{
  type:'object',additionalProperties:false,properties:{chineseName:{type:'string'},description:{type:'string'},source:{type:'string'}},required:['chineseName','description','source']
}};
export function catalogPresentation(project,previous,verified){
  if(verified?.infoVerifiedAt){
    const {chineseName,description,descriptionSource,infoVerifiedAt}=verified;
    return {chineseName:projectDisplayName(project,chineseName),description,descriptionSource,infoVerifiedAt};
  }
  const chineseName=previous?.chineseName||project.chineseName||(project.type==='应用'||hasChinese(project.name)?project.name:project.name+'（'+(project.type==='自媒体'?'选题':project.type)+'）');
  return {chineseName:projectDisplayName(project,chineseName)};
}

export async function inspectProjectInfo(project,readDetails,run=runAgentTools){
  const prompt=projectPrompt({root:project.path,name:project.name,type:project.type},project.type==='自媒体'?'用本期标题和一句话介绍这期内容。':'找出项目的中文名，用一句话介绍它。');
  let snapshot,evidence,profile;
  const trace=await run({root:project.path,prompt,toolOnly:true,tools:[inspectTool,submitTool],done:name=>name===submitTool.name,dispatch:async(name,args)=>{
    if(name===inspectTool.name){
      snapshot??=await readDetails();
      const p=snapshot.project;
      evidence=[{source:p.descriptionSource,text:p.description}].filter(item=>item.source&&item.text);
      if(p.type!=='自媒体'){
        const html=await excerpt(p.path,'index.html');
        const title=html.match(/<title[^>]*>([^<]{1,160})<\/title>/i)?.[1]?.trim();
        if(title)evidence.push({source:'index.html',text:title});
      }
      return {name:p.name,type:p.type,previousName:project.chineseName,materials:evidence};
    }
    if(!snapshot)throw Error('请先核对当前项目资料');
    const chineseName=args.chineseName?.trim(),description=args.description?.trim();
    if(!hasChinese(chineseName)||chineseName.length>120||!hasChinese(description)||description.length>320)throw Error('请返回中文名称和一句简明的中文说明');
    if(project.type==='自媒体'&&hasChinese(project.name)&&chineseName!==project.name)throw Error('请保留本期原标题：'+project.name);
    if(!evidence.some(item=>item.source===args.source))throw Error('请从本次 materials 中选择依据文件');
    profile={chineseName,description,descriptionSource:args.source,infoVerifiedAt:new Date().toISOString()};
    return profile;
  }});
  return {...snapshot,prompt:trace.prompt,project:{...snapshot.project,...profile},agentTask:trace};
}
