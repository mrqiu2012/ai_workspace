// Only read source file metadata; opening the workbench must not affect activity.
import {lstat,readdir} from 'node:fs/promises';
import path from 'node:path';

const source=/\.(?:[cm]?[jt]sx?|vue|svelte|astro|html?|css|scss|sass|less|pyw?|rb|php|go|rs|swift|kt[s]?|java|groovy|scala|dart|cs|fsx?|vb|[cmh]|[ch]pp|cc|hh|cxx|mm|lua|gd|gdshader|shader|glsl|hlsl|sql|sh|bash|zsh|ps1|cmd|bat|r|jl|pl|exs?|erl|heex|clj[cs]?|sol|wasmtext|wat)$/i;
const generated=/^(?:node_modules|vendor|dist|build|out|target|coverage|cache|__generated__|obj|__pycache__|venv|site-packages|DerivedData|Pods|Carthage|Library|Temp|Logs|unpackage|artifacts|bower_components|cmake-build-.+|.+\.app)$/i;
const isCode=name=>(source.test(name)||/^(?:Makefile|Dockerfile|CMakeLists\.txt)$/i.test(name))&&!/(?:\.min\.(?:css|js)|\.generated\.\w+|\.g\.cs|\.bundle\.js)$/i.test(name);

function roots(project){
  return [...new Set([project.path,...(project.type==='自媒体'?project.coverRoots||[]:project.worktrees||[])])];
}
export async function measureCodeActivity(projects){
  const owners=new Map();
  for(const p of projects)for(const dir of roots(p))owners.set(dir,(owners.get(dir)||0)+1);
  for(const p of projects){
    let newest=0,incomplete=false;
    async function inspectFile(file){
      try{
        const s=await lstat(file);
        if(s.isFile()&&s.mtimeMs<=Date.now())newest=Math.max(newest,s.mtimeMs);
      }catch(e){if(e.code!=='ENOENT')incomplete=true}
    }
    async function walk(dir){
      let entries;
      try{entries=await readdir(dir,{withFileTypes:true})}catch{incomplete=true;return}
      const files=[];
      for(const e of entries){
        const file=path.join(dir,e.name);
        if(e.isDirectory()){
          if(!e.name.startsWith('.')&&!generated.test(e.name)&&!owners.has(file))await walk(file);
        }else if(e.isFile()&&isCode(e.name))files.push(file);
      }
      for(let i=0;i<files.length;i+=64)await Promise.all(files.slice(i,i+64).map(inspectFile));
    }
    for(const dir of roots(p)){
      if(p.type==='自媒体'&&owners.get(dir)>1){
        for(const file of p.materials||[])if(file.startsWith(dir+path.sep)&&isCode(file))await inspectFile(file);
      }else await walk(dir);
    }
    p.lastCodeUpdatedAt=newest?new Date(newest).toISOString():null;
    p.codeActivityPartial=incomplete;
  }
}
