import path from 'node:path';
import { open, realpath, readdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { pipeline } from 'node:stream/promises';
import { imageSize } from 'image-size';
import { excerpt } from './project-info.mjs';
import { articleShelf } from './categories.mjs';

const mime={jpg:'image/jpeg',png:'image/png',webp:'image/webp',gif:'image/gif',avif:'image/avif'};
const delivery=/^(?:最终成品|成片|发布三件套|发布资料|发布包|发布|exports?|deliverables|release)$/i;
const covers=/^(?:封面(?:图|候选)?|横版封面|封面与发布文案|covers?|thumbnails?)$/i;
const horizontal=/横版|横屏|横向|landscape|16[比x×_-]9|4[比x×_-]3/i;
const skip=/竖[版屏向]|portrait|参考|模板|预览|复核|抽帧|对比|contact[-_ ]?sheet|preview|template|reference/i;
const normalize=s=>s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');

async function dimensions(root,file){
  let fh;
  try{
    if(await realpath(file)!==file || !file.startsWith(root+path.sep))return null;
    fh=await open(file);
    const stat=await fh.stat();
    if(!stat.isFile() || !stat.size)return null;
    const bytes=Buffer.alloc(Math.min(stat.size,256*1024));
    const {bytesRead}=await fh.read(bytes,0,bytes.length,0);
    const {width,height,type,orientation}=imageSize(bytes.subarray(0,bytesRead));
    const landscape=orientation>=5 && orientation<=8 ? height>width : width>height;
    if(!landscape || !mime[type])return null;
    return {file,size:stat.size,mtime:stat.mtimeMs,type:mime[type]};
  }catch{return null;}finally{await fh?.close();}
}

async function candidates(root){
  const images=[],records=[];
  async function visit(dir,level,rank,inCoverFolder){
    const entries=await readdir(dir,{withFileTypes:true}).catch(()=>[]);
    for(const entry of entries){
      const {name}=entry;
      const file=path.join(dir,name);
      if(entry.isDirectory() && level<3 && !name.startsWith('.')){
        if(covers.test(name))await visit(file,level+1,rank+2,true);
        else if(delivery.test(name))await visit(file,level+1,rank+4,inCoverFolder);
        else if(!level && /^制作资料$/.test(name))await visit(file,level+1,-1,false);
        continue;
      }
      if(!entry.isFile())continue;
      if(/(?:发布文案|投稿记录|制作状态|发布记录).*\.(?:md|txt)$/i.test(name)){
        records.push(await excerpt(dir,name));continue;
      }
      if(!/\.(png|jpe?g|webp|gif|avif)$/i.test(name)||skip.test(name))continue;
      if(!(inCoverFolder || /封面|cover|thumbnail/i.test(name) || (rank>0 && horizontal.test(name))))continue;
      const image=await dimensions(root,file);
      if(image)images.push({...image,name,rank});
    }
  }
  await visit(root,0,0,false);
  for(const img of images){
    img.referenced=records.some(r=>r.includes(img.name));
    img.version=Number(img.name.match(/[-_ ]v(\d+)(?:[. _-]|$)/i)?.[1]||0);
  }
  return images;
}

// An abbreviated cover title in a shared export folder must distinguish one issue from all its siblings.
export function titleScore(title,filename){
  const text=normalize(title);
  const stem=normalize(path.parse(filename).name.replace(/封面|cover|thumbnail|横[版屏向]|landscape|(?:16[比x×_-]9|4[比x×_-]3)/gi,''));
  if(!stem||!text)return 0;
  if(stem.includes(text))return text.length;
  if(text.includes(stem))return stem.length;
  for(let len=Math.min(text.length,stem.length);len>=4;len--){
    for(let i=0;i<=text.length-len;i++)if(stem.includes(text.slice(i,i+len)))return len;
  }
  return 0;
}
function compare(a,b){
  return Number(b.referenced)-Number(a.referenced) || b.rank-a.rank || Number(horizontal.test(b.name))-Number(horizontal.test(a.name)) ||
    b.version-a.version || b.mtime-a.mtime || a.file.localeCompare(b.file);
}
export async function findEpisodeCovers(projects){
  const folders=new Map(), selected=new Map(), assets=new Map();
  for(const project of projects.filter(p=>p.type==='自媒体')){
    for(const root of project.coverRoots){
      if(!folders.has(root))folders.set(root,[]);
      folders.get(root).push(project);
    }
  }
  for(const [root,owners] of folders){
    for(const image of await candidates(root)){
      let owner=owners[0];
      if(owners.length>1 || articleShelf(path.basename(root))){
        const scores=owners.map(p=>({p,score:titleScore(p.name,image.name)})).sort((a,b)=>b.score-a.score);
        if(!scores[0].score || scores[0].score===(scores[1]?.score??0))continue;
        owner=scores[0].p;
      }
      const previous=selected.get(owner);
      if(!previous || compare(image,previous)<0)selected.set(owner,image);
    }
  }
  for(const [p,image] of selected){
    const key=createHash('sha256').update(JSON.stringify([image.file,image.size,image.mtime])).digest('hex');
    assets.set(key,image);
    p.coverUrl='/episode-covers/'+key;
  }
  return assets;
}
export async function serveCover(req,res,image){
  let file;
  try{
    if(!image || !['GET','HEAD'].includes(req.method) || await realpath(image.file)!==image.file)return res.writeHead(404).end();
    file=await open(image.file);
    const stat=await file.stat();
    if(!stat.isFile() || stat.size!==image.size || stat.mtimeMs!==image.mtime)return res.writeHead(404).end();
    res.writeHead(200,{'Content-Type':image.type,'Content-Length':image.size,'Cache-Control':'private, max-age=86400, immutable','X-Content-Type-Options':'nosniff','Cross-Origin-Resource-Policy':'same-origin'});
    if(req.method==='HEAD')res.end();
    else await pipeline(file.createReadStream(),res);
  }catch{if(!res.headersSent)res.writeHead(404);res.end();}finally{await file?.close();}
}
