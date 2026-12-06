import path from 'node:path';
import {lstat} from 'node:fs/promises';
import {exec} from './launch-plan.mjs';
import {articleShelf} from './categories.mjs';
import {disk} from './project-detail.mjs';

async function allocatedBytes(target){
  const info=await lstat(target);
  if(!info.isDirectory())return info.blocks==null?info.size:info.blocks*512;
  if(process.platform==='win32'){
    const result=await disk(target);
    return result.partial?null:result.total;
  }
  const {stdout}=await exec('du',['-sk','.'],{cwd:target,timeout:90000});
  const match=stdout.match(/^(\d+)\s/);
  return match?Number(match[1])*1024:null;
}

export function spaceTargets(project,projects){
  if(project.type!=='自媒体')return [project.path];
  const roots=new Set([project.path,...(project.coverRoots||[])]);
  const dirs=[],files=new Set();
  for(const root of roots){
    const shared=articleShelf(path.basename(root))||projects.some(p=>p.id!==project.id&&(p.path===root||p.coverRoots?.includes(root)));
    if(shared){
      for(const file of project.materials||[])if(file.startsWith(root+path.sep))files.add(file);
    }else dirs.push(root);
  }
  return [...dirs,...files].filter(target=>!dirs.some(dir=>dir!==target&&target.startsWith(dir+path.sep)));
}

export function projectSpace(cache){
  const jobs=new Map();
  return function read(catalog,category){
    const key='space-'+category,version=catalog.scannedAt,jobKey=key+version;
    if(jobs.has(jobKey))return jobs.get(jobKey);
    const job=(async()=>{
      const saved=cache.read(key);
      const sizes=saved?.version===version?{...saved.sizes}:{};
      const pending=[];
      for(const project of catalog.projects.filter(p=>(p.catalogCategory||p.type)===category)){
        const usage=project.type!=='自媒体'&&cache.detail(project)?.snapshot?.disk;
        if(usage?.scope==='.'&&!usage.partial&&usage.at>=version&&Number.isFinite(usage.total)){
          sizes[project.id]=usage.total;
        }else if(!Number.isFinite(sizes[project.id]))pending.push(project);
      }
      async function measure(){
        while(pending.length){
          const project=pending.shift();
          try{
            const targets=spaceTargets(project,catalog.projects);
            let total=0;
            for(const target of targets){
              const bytes=await allocatedBytes(target);
              if(bytes===null)throw Error('未能完整测量');
              total+=bytes;
            }
            sizes[project.id]=targets.length?total:null;
          }catch{sizes[project.id]=null}
        }
      }
      await Promise.all([measure(),measure()]);
      const latest=cache.read(key);
      if(!latest||latest.version<=version)cache.write(key,{version,sizes});
      return {version,sizes};
    })().finally(()=>jobs.delete(jobKey));
    jobs.set(jobKey,job);
    return job;
  };
}
