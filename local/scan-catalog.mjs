import os from 'node:os';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {opendir,readdir} from 'node:fs/promises';
import {discover,registered,projectId,inspect} from './discovery.mjs';
import {collectTemporary} from './temporary-discovery.mjs';
import {softwareType} from './categories.mjs';
import {runAgentTools} from './runtime-codex.mjs';
import {projectPrompt} from './agent-prompt.mjs';

export const reviewVersion=3;
const kinds=['单页面','临时测试','演示项目'];
const empty={type:'object',properties:{},additionalProperties:false};
const inspectTool={name:'scan_candidates',description:'读取登记范围内下一批项目的文件证据',inputSchema:empty};
const submitTool={name:'classify_candidates',description:'提交当前批次中确认为独立临时项目的条目，其他目录略过；有下一批时继续扫描',inputSchema:{
  type:'object',properties:{batch:{type:'integer'},projects:{type:'array',items:{type:'object',properties:{
    id:{type:'integer'},kind:{type:'string',enum:kinds},file:{type:'string'},name:{type:'string'},description:{type:'string'}
  },required:['id','kind','file','name','description'],additionalProperties:false}}},required:['batch','projects'],additionalProperties:false
}};

// macOS can hold the first directory open until the user answers a Finder privacy prompt.
// Request access to registered folders before starting the time-limited Codex operation.
async function waitForMacFolderAccess(roots){
  for(const folder of ['Desktop','Documents','Downloads']){
    const base=path.join(os.homedir(),folder);
    for(const root of roots){
      if(root!==base&&!root.startsWith(base+path.sep))continue;
      try{
        const dir=await opendir(root);
        await dir.close();
        break;
      }catch(error){
        if(error.code==='EPERM'||error.code==='EACCES')break;
        // Stale registrations are common. Try the next directory in the same scope.
      }
    }
  }
}

export async function scanCatalog(manual,home=process.env.CODEX_HOME||path.join(os.homedir(),'.codex'),run=runAgentTools,previous){
  const registration=await registered(home);
  if (!registration.roots.length && !manual.length) {
    return {
      projects:[], roots:[], codexAvailable:registration.available, gaps:[], scannedAt:new Date().toISOString(),
      noRegisteredProjects:true, classificationDecisions:{version:reviewVersion,rows:[]},
      scanEvidence:{version:reviewVersion,reviewed:0,reused:0}, temporaryReview:{candidates:0,selected:0}
    };
  }
  if(process.platform==='darwin')await waitForMacFolderAccess([...registration.roots,...manual]);
  let catalogue,candidates,pending,offset=0,inspected=false;
  const accepted=new Map(),batchSize=14;
  const decisions=new Map();
  const prior=new Map(previous?.version===reviewVersion?previous.rows:[]);
  const trace=await run({
    root:path.dirname(fileURLToPath(import.meta.url)),toolOnly:true,timeout:900000,
    prompt:projectPrompt('本机 Codex 登记目录和工作台扫描目录','找出本机的项目，把独立的小样和测试项目归到临时项目。'),
    tools:[inspectTool,submitTool],done:(name,value)=>(name===submitTool.name||name===inspectTool.name) && value.complete===true,
    dispatch:async(name,args)=>{
      if(!catalogue){
        catalogue=await discover(manual,home);
        candidates=await collectTemporary([...registration.roots,...manual],catalogue.projects,catalogue.gaps,manual);
        pending=[];
        for(const item of candidates){
          const hash=createHash('sha256').update(JSON.stringify(item.evidence)).digest('hex');
          const saved=prior.get(item.root);
          if(saved?.hash===hash){
            decisions.set(item.root,saved);
            if(saved.classification)accepted.set(item.root,saved.classification);
          }else{
            decisions.set(item.root,{hash,classification:null});
            pending.push(item);
          }
        }
      }
      const batch=pending.slice(offset,offset+batchSize);
      if(name===inspectTool.name){
        inspected=true;
        return {batch:offset,total:pending.length,complete:pending.length===0,items:batch.map(({root,evidence},i)=>({
          id:offset+i,directory:root,readme:evidence.purpose,intent:evidence.notes,manifest:evidence.packageName,
          folders:evidence.dirs,entries:evidence.entries
        }))};
      }
      if(!inspected || args.batch!==offset || !Array.isArray(args.projects))throw Error('请先读取并提交当前批次');
      const rows=args.projects.map(row=>{
        const item=batch[row.id-offset];
        if(!Number.isInteger(row.id)||!item||!kinds.includes(row.kind)||!item.evidence.entries.some(e=>e.file===row.file)
          ||![row.name,row.description].every(s=>typeof s==='string' && /[\u3400-\u9fff]/.test(s)))throw Error('请提交本批候选的有效编号、入口文件和中文名称、用途');
        return [item.root,{entry:row.file,chineseName:row.name.slice(0,80),description:row.description.slice(0,200),descriptionSource:row.file,catalogCategory:'临时项目',temporaryKind:row.kind}];
      });
      for(const [dir,info] of rows){accepted.set(dir,info);decisions.get(dir).classification=info;}
      offset+=batch.length;inspected=false;
      return {complete:offset===pending.length,reviewed:offset,total:pending.length,temporary:accepted.size};
    }});
  const lookup=new Map(catalogue.projects.filter(p=>p.type!=='自媒体').map(p=>[p.path,p]));
  const reviewed=new Set(candidates.map(c=>c.root));
  catalogue.projects=catalogue.projects.filter(p=>!p.catalogCategory || !reviewed.has(p.path) || accepted.has(p.path));
  for(const {root} of candidates){
    const classification=accepted.get(root);
    if(!classification)continue;
    const existing=lookup.get(root);
    const files=await readdir(root,{withFileTypes:true});
    const capability=await inspect(root,files,classification);
    const p=existing||{id:projectId(root),name:path.basename(root),path:root,sources:manual.some(d=>root===d||root.startsWith(d+path.sep))?['指定目录']:['Codex'],worktrees:[],type:softwareType(root,files.map(f=>f.name),classification.description)};
    Object.assign(p,classification,{adapter:capability.adapter,reason:capability.reason});
    if(capability.identity?.staticPage)p.staticPage=capability.identity.staticPage;
    if(!existing)catalogue.projects.push(p);
  }
  catalogue.classificationDecisions={version:reviewVersion,rows:[...decisions]};
  catalogue.scanEvidence={version:reviewVersion,reviewed:pending.length,reused:candidates.length-pending.length};
  catalogue.temporaryReview={candidates:candidates.length,selected:accepted.size};
  catalogue.agentTask={...trace,steps:trace.steps.map(step=>step.tool===inspectTool.name&&step.result?{...step,result:{batch:step.result.batch,count:step.result.items.length}}:step)};
  return catalogue;
}
