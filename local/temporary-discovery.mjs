// Candidate collection is read-only. Codex decides which independent directories belong in the catalogue.
import path from 'node:path';
import os from 'node:os';
import {readdir,realpath} from 'node:fs/promises';
import {excerpt,excludedRoot,collectionName,savedWebPage} from './project-info.mjs';
import {inspect,mainTree,projectId} from './discovery.mjs';
import {localizeDescriptions} from './chinese-descriptions.mjs';
import {mediaLibrary} from './categories.mjs';

const skip=/^(?:Library|node_modules|vendor|public|__pycache__|venv|dist|build|out|coverage|target|__tests__|__fixtures__|fixtures?|archives?|backups?|cache|artifacts|Pods|DerivedData|site-packages|remote-mirror|worktrees|reference|backups?|__snapshots__|dependencies|third_party|qa|发布记录|历史版本|历史方案|原始版本|候选模型|归档|导出记录|\.cache)$/i;
const code=/\.(?:py|js|mjs|cjs|tsx?|jsx|sh|rb|go|rs|cpp)$/i;
const manifest=/^(?:package\.json|pyproject\.toml|Cargo\.toml|go\.mod|pom\.xml|project\.godot)$/i;
const intent=/实验|演示|原型|验证|复现|试验|测试|练习|草稿|交互预览|\b(?:experiment|prototype|proof.of.concept|smoke|benchmark|reproduc\w*|demo|playground|unit.?test|pytest|unittest|assert\w*)\b/i;
function brief(s=''){
  return s.split(/\r?\n/).filter(line=>!/(?:password|token|secret|api.?key|authorization|PRIVATE KEY|https?:\/\/|@\w+\.)/i.test(line)).join(' ').replace(/<[^>]+>/g,' ').replace(/[\s#*]+/g,' ').trim().slice(0,145);
}

export async function candidateEvidence(root,files){
  const names=files.filter(e=>e.isFile()&&!e.name.startsWith('.')).map(e=>e.name).sort();
  const pages=names.filter(n=>/\.html?$/i.test(n));
  const scripts=names.filter(n=>code.test(n)&&!/(?:\.min\.|[-.][\da-f]{8,}\.|\.config\.)/i.test(n));
  const doc=names.find(n=>/^readme(?:[._-].+)?$/i.test(n));
  const docs=doc?await excerpt(root,doc):'';
  const packageName=names.find(n=>manifest.test(n));
  const purpose=brief(docs.split(/\r?\n/).slice(0,12).join('\n'));
  const embeddedTest=docs.split(/\r?\n/).slice(0,35).find(l=>intent.test(l));
  const entries=[];
  for(const file of pages){
    if(entries.length>=5)break;
    const html=await excerpt(root,file);
    if(await savedWebPage(root,file,html,files.map(f=>f.name)))continue;
    if(!/<(?:!doctype\s+html|html|body|head|title|canvas|script)\b/i.test(html))continue;
    entries.push({file,title:brief(html.match(/<title[^>]*>([^<]+)/i)?.[1]),heading:brief(html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i)?.[1]),interactive:/<script\b|<canvas\b|<form\b|<button\b/i.test(html)});
  }
  for(const file of scripts.slice(0,8)){
    const content=await excerpt(root,file);
    if(!content.trim())continue;
    const line=content.split(/\r?\n/).find(l=>intent.test(l));
    // Symbols reveal what a neutral script actually does without exposing literal arguments.
    const calls=[...new Set(Array.from(content.matchAll(/\b([A-Za-z_][\w.]{1,55})\s*\(/g),m=>m[1]))]
      .filter(s=>!['if','while','for','function','return'].includes(s)).slice(0,12);
    entries.push({file,calls,purpose:brief(line||content.split(/\r?\n/).find(l=>/^\s*(?:#(?!\!)|\/\/|"""|\/\*)/.test(l))),checks:Boolean(line)});
  }
  if(!entries.length && !(packageName && embeddedTest))return null;
  if(!entries.length)entries.push({file:packageName});
  return {entries,purpose,notes:brief(embeddedTest),packageName,dirs:files.filter(f=>f.isDirectory()&&!f.name.startsWith('.')&&!skip.test(f.name)).map(f=>f.name).slice(0,12)};
}

export async function collectTemporary(roots,projects,gaps,manual=[]){
  const known=new Map(projects.map(p=>[p.path,p]));
  const promoted=[],candidates=[],seen=new Set(),scope=new Set();
  for(const input of roots){
    const root=await realpath(input).catch(()=>null);
    if(root)scope.add(root);
  }
  // Scan registered children independently before their enclosing collections.
  for(const root of [...scope].sort((a,b)=>b.length-a.length||a.localeCompare(b))){
    const todo=[root];let n=0;
    for(let i=0;i<todo.length;i++){
      const dir=todo[i];
      if(seen.has(dir))continue;
      if(++n>1600){gaps.push({path:root,reason:'临时项目扫描达到 1600 个目录的上限'});break}
      const parts=dir.split(path.sep);
      // Dated Codex workspaces may contain deliverables. Other exclusions still apply.
      if(parts.some(p=>p.startsWith('.')&&p!==path.basename(root) || skip.test(p)) || excludedRoot(dir,true,true))continue;
      seen.add(dir);
      if(dir===path.parse(dir).root)continue;
      const existing=known.get(dir);
      if(existing?.type==='自媒体'||mediaLibrary(path.basename(dir)))continue;
      let files;
      try{files=await readdir(dir,{withFileTypes:true})}catch(e){gaps.push({path:dir,reason:e.code});continue}
      const personalRoot=dir===os.homedir();
      if(personalRoot)continue;
      files.sort((a,b)=>a.name.localeCompare(b.name));
      if(existing && !existing.catalogCategory)continue;
      const names=new Set(files.map(f=>f.name));
      if(names.has('decompiled') && (names.has('smali') || names.has('apk-inspection.md')))continue;
      const engineering=names.has('project.godot') || (names.has('manifest.json') && names.has('pages.json')) ||
        (names.has('package.json') && names.has('src') && names.has('server') && names.has('index.html'));
      if(!existing && engineering){
        const info=await inspect(dir,files);
        if(info.identity && !info.identity.catalogCategory){
          const owner=await mainTree(dir);
          const main=owner===dir?info:await inspect(owner);
          if(main.identity && !known.has(owner)){
            const project={...main.identity,id:projectId(owner),name:path.basename(owner),path:owner,type:main.type,
              sources:[manual.some(r=>dir===r||dir.startsWith(r+path.sep))?'指定目录':'Codex'],
              worktrees:owner===dir?[]:[dir],adapter:main.adapter,reason:main.reason};
            projects.push(project);
            promoted.push(project);
            known.set(owner,project);
          }
          continue;
        }
      }
      const evidence=await candidateEvidence(dir,files);
      if(evidence && !collectionName(path.basename(dir)))candidates.push({root:dir,existing,evidence});
      const repo=files.some(f=>f.name==='.git') && (evidence || files.some(f=>/^(?:src|server|apps|readme\.md)$/i.test(f.name)));
      const nativeBoundary=files.some(f=>/\.xcodeproj$|^settings\.gradle(?:\.kts)?$/.test(f.name));
      if(nativeBoundary || existing || !collectionName(path.basename(dir)) && (repo || files.some(f=>manifest.test(f.name))))continue;
      for(const f of files){
        if(names.has('.git') && /^(?:frontend|backend|client|server|scripts|tests?)$/i.test(f.name))continue;
        if(!f.isDirectory()||f.name.startsWith('.')||f.name==='Applications'||skip.test(f.name))continue;
        if(/(?:snapshot|backup|备份|历史副本)/i.test(f.name))continue;
        if(dir!==root && /^(?:src|tests?|docs?|assets|resources|images|scripts)$/i.test(f.name))continue;
        todo.push(path.join(dir,f.name));
      }
    }
  }
  await localizeDescriptions(promoted);
  return candidates;
}
