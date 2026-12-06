import path from 'node:path';
import os from 'node:os';
import {realpath,lstat} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {exec} from './launch-plan.mjs';
import {withThreadClient,projectThreads,matchingProjects} from './codex-threads.mjs';

const inside=(root,item)=>item===root||item.startsWith(root.endsWith(path.sep)?root:root+path.sep);

export async function trashPath(folder){
  // Each platform delegates to its native trash facility, with no permanent-delete fallback.
  if(process.platform==='darwin'){
    await exec('/usr/bin/osascript',['-l','JavaScript','-e',
      'ObjC.import("Foundation"); function run(a){const e=Ref(); if (!$.NSFileManager.defaultManager.trashItemAtURLResultingItemURLError($.NSURL.fileURLWithPath(a[0]),null,e)) throw Error(ObjC.unwrap(e[0].localizedDescription));}',folder]);
  }else if(process.platform==='win32'){
    await exec('powershell.exe',['-NoProfile','-NonInteractive','-Command',
      '$ErrorActionPreference="Stop"; Add-Type -AssemblyName Microsoft.VisualBasic; $item=Get-Item -LiteralPath $env:WORKBENCH_TRASH_TARGET; if($item.PSIsContainer){$method="DeleteDirectory"}else{$method="DeleteFile"}; [Microsoft.VisualBasic.FileIO.FileSystem]::$method($env:WORKBENCH_TRASH_TARGET,"OnlyErrorDialogs","SendToRecycleBin","ThrowException")'],{env:{...process.env,WORKBENCH_TRASH_TARGET:folder},windowsHide:true});
  }else await exec('gio',['trash','--',folder]);
  try{await lstat(folder)}catch(e){if(e.code==='ENOENT')return;throw e}
  throw Error('目标仍在原路径，未能确认移入回收站。');
}

export function deletionService({protectedPaths=[],client=withThreadClient,trash=trashPath,isRunning=async()=>false}={}){
  const tickets=new Map();
  async function scope(p,projects){
    if(!path.isAbsolute(p.path)||await realpath(p.path)!==p.path)throw Error('项目路径已变化，请重新扫描。');
    const stat=await lstat(p.path,{bigint:true});
    if(!stat.isDirectory())throw Error('项目目录已变化，请重新扫描。');
    const shares=(other,root)=>[other.path,...(other.coverRoots||[]),...(other.worktrees||[])].some(target=>inside(root,target));
    const others=projects.filter(o=>o.id!==p.id);
    const sharedRoot=others.some(o=>shares(o,p.path));
    const threadRoots=[p.path,...(p.worktrees||[])].filter(root=>!others.some(o=>[o.path,...(o.coverRoots||[]),...(o.worktrees||[])].includes(root)));
    const protectedRoot=[os.homedir(),process.cwd(),...protectedPaths].some(target=>inside(p.path,target))||p.path===path.parse(p.path).root;
    const folderReason=sharedRoot?'此目录包含其他项目或由多个选题共用。':protectedRoot?'工作台或系统正在使用这个目录。':await isRunning(p)?'请先停止该项目，再移入回收站。':'';
    return {folderReason,threadRoots,identity:stat.dev+':'+stat.ino};
  }
  async function plan(p,projects){
    for(const [key,t] of tickets)if(t.expires<=Date.now())tickets.delete(key);
    const {folderReason,threadRoots,identity}=await scope(p,projects);
    const {entries,threads,projectReason}=threadRoots.length?await client(async rpc=>{
      const entries=await matchingProjects(rpc,threadRoots);
      const projectReason=entries.some(e=>e.paths.some(dir=>!threadRoots.includes(dir)))?'此 Codex 项目还关联其他工作目录。':'';
      const threads=projectReason?[]:await projectThreads(rpc,threadRoots,entries.map(e=>e.id));
      return {entries,threads,projectReason};
    }):{entries:[],threads:[],projectReason:'此目录由多个项目共用。'};
    const token=randomUUID();
    tickets.set(token,{id:p.id,path:p.path,identity,entries,threads,projectReason,folderReason,expires:Date.now()+600000});
    return {token,path:p.path,entries,projectReason,folderReason,threads:threads.map(({id,title})=>({id,title}))};
  }
  async function confirm(p,projects,token,mode){
    const ticket=tickets.get(token);
    if(!ticket||ticket.id!==p.id||ticket.path!==p.path||ticket.expires<=Date.now())throw Error('确认信息已过期，请重新打开删除窗口。');
    if(!['codex-project','codex-project-folder'].includes(mode))throw Error('请选择删除范围。');
    tickets.delete(token);
    const recycle=mode==='codex-project-folder';
    const check=async()=>{
      const current=await scope(p,projects);
      if(current.identity!==ticket.identity)throw Error('目录已被替换，请重新核对。');
      if(recycle&&(ticket.folderReason||current.folderReason))throw Error(current.folderReason||ticket.folderReason);
      if(ticket.projectReason)throw Error(ticket.projectReason);
      return current.threadRoots;
    };
    const roots=await check();
    if(!roots.length)throw Error('无法确认此项目独享的会话或目录。');
    let removed=0,removedProjects=0;
    try{
      await client(async rpc=>{
        const checkEntries=async()=>{
          const entries=await matchingProjects(rpc,roots);
          if(JSON.stringify(entries)!==JSON.stringify(ticket.entries))throw Error('Codex 项目登记已变化，请重新核对。');
        };
        await checkEntries();
        const ids=ticket.entries.map(e=>e.id);
        const now=await projectThreads(rpc,roots,ids);
        const stamp=rows=>JSON.stringify(rows.map(t=>[t.id,t.updatedAt]).sort(([a],[b])=>a.localeCompare(b)));
        if(stamp(now)!==stamp(ticket.threads))throw Error('关联会话已变化，请重新核对后确认。');
        if(!recycle&&!now.length&&!ids.length)throw Error('没有可删除的 Codex 项目或会话。');
        for(const t of now){await rpc('thread/delete',{threadId:t.id});removed++}
        if((await projectThreads(rpc,roots,ids)).length)throw Error('仍有会话存在，请重新核对。');
        await checkEntries();
        for(const projectId of ids){await rpc('project/delete',{projectId});removedProjects++}
        if((await matchingProjects(rpc,roots)).length)throw Error('仍有 Codex 项目登记，请重新核对。');
        if(recycle){await check();await trash(p.path)}
      });
    }catch(e){throw Error((removedProjects||removed?'已删除 '+removedProjects+' 个 Codex 项目、'+removed+' 个会话。':'')+e.message)}
    return {removed,removedProjects,trashed:recycle};
  }
  return {plan,confirm};
}
