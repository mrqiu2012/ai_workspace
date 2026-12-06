import path from 'node:path';
import { open, realpath, readdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';

const formats = new Map(Object.entries({
  '.png':'image/png', '.svg':'image/svg+xml', '.ico':'image/x-icon', '.webp':'image/webp',
  '.jpeg':'image/jpeg', '.jpg':'image/jpeg', '.gif':'image/gif', '.avif':'image/avif'
}));

async function readInside(root, file, limit, prefixOnly=false) {
  let handle;
  try {
    const actual = await realpath(file);
    const relative = path.relative(root, actual);
    if (!relative || relative.startsWith('..'+path.sep) || path.isAbsolute(relative) || relative==='..') return null;
    handle = await open(actual);
    const stat = await handle.stat();
    if (!stat.isFile() || (!prefixOnly && stat.size>limit)) return null;
    const buffer=Buffer.alloc(Math.min(limit,stat.size));
    const {bytesRead}=await handle.read(buffer,0,buffer.length,0);
    return buffer.subarray(0,bytesRead);
  } catch { return null; } finally { await handle?.close(); }
}
function links(html) {
  return [...html.matchAll(/<link\b(?:[^>"']|"[^"]*"|'[^']*')*>/gi)].map(([tag])=>{
    const attrs={};
    for(const [,key,dq,sq,plain] of tag.matchAll(/\s([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g))
      attrs[key.toLowerCase()]=(dq??sq??plain).replace(/&amp;/gi,'&');
    return attrs;
  });
}
function pathsFor(ref, base, docDir) {
  if(typeof ref!=='string' || /^(?:[a-z][\w+.-]*:|\/\/)|[\\\0]/i.test(ref)) return [];
  try {
    const local=decodeURIComponent(ref.split(/[?#]/)[0]).replace(/^\/+/, '');
    return [path.resolve(ref.startsWith('/')?base:docDir,local),path.resolve(base,'public',local)];
  } catch { return []; }
}
function embedded(ref) {
  const match=ref.match(/^data:(image\/[\w.+-]+)(;base64)?,([\s\S]+)$/i);
  if (!match || ![...formats.values()].includes(match[1].toLowerCase())) return null;
  try {
    const bytes=match[2]?Buffer.from(match[3],'base64'):Buffer.from(decodeURIComponent(match[3]));
    return bytes.length ? {bytes,type:match[1].toLowerCase()} : null;
  } catch { return null; }
}
async function fileIcon(root,file) {
  const type=formats.get(path.extname(file).toLowerCase());
  if(!type)return null;
  const bytes=await readInside(root,file,1024*1024);
  return bytes?.length?{type,bytes}:null;
}
async function iconAt(root,base) {
  const manifests=new Set();
  for(const entry of ['index.html','public/index.html']){
    const document=path.join(base,entry);
    const content=await readInside(root,document,64*1024,true);
    if(!content) continue;
    for(const {rel='',href=''} of links(content.toString())){
      const tokens=rel.toLowerCase().split(/\s+/);
      const candidates=pathsFor(href,base,path.dirname(document));
      if(tokens.includes('manifest')) for(const file of candidates) manifests.add(file);
      if(!tokens.some(t=>['icon','apple-touch-icon','apple-touch-icon-precomposed'].includes(t)))continue;
      const inline=embedded(href);
      if(inline)return inline;
      for(const file of candidates){const icon=await fileIcon(root,file);if(icon)return icon;}
    }
  }
  for(const prefix of ['', 'public/']) for(const name of ['manifest.webmanifest','site.webmanifest','manifest.json']) manifests.add(path.join(base,prefix+name));
  for(const file of manifests){
    const content=await readInside(root,file,128*1024);
    if(!content)continue;
    let manifest;
    try {manifest=JSON.parse(content.toString());}catch{continue;}
    if(!Array.isArray(manifest?.icons))continue;
    for(const item of manifest.icons.slice(0,24)){
      if(typeof item?.src!=='string')continue;
      for(const candidate of pathsFor(item.src,base,path.dirname(file))){const icon=await fileIcon(root,candidate);if(icon)return icon;}
    }
  }
  const pkg=await readInside(root,path.join(base,'package.json'),256*1024);
  if(pkg){
    let build;
    try {build=JSON.parse(pkg.toString())?.build;} catch {}
    for(const ref of [build?.icon,build?.win?.icon,build?.linux?.icon,build?.mac?.icon]){
      for(const file of pathsFor(ref,base,base)){const icon=await fileIcon(root,file);if(icon)return icon;}
    }
  }
  for(const folder of ['','public','app','src/app','static','assets','src/assets','build','src-tauri/icons','public/pwa-icons']){
    const files=await readdir(path.join(base,folder)).catch(()=>[]);
    for(const stem of ['apple-touch-icon','favicon','app-icon','appicon','icon-192','icon','logo']){
      const name=files.find(f=>path.parse(f).name.toLowerCase()===stem && formats.has(path.extname(f).toLowerCase()));
      if(name){const icon=await fileIcon(root,path.join(base,folder,name));if(icon)return icon;}
    }
  }
  // Electron Packager accepts an extensionless icon stem and selects the platform file.
  // Use the browser-readable brand asset alongside the native macOS icon.
  for(const name of ['brand.png','brand.svg','brand.ico','icon.png','icon.ico']){
    const icon=await fileIcon(root,path.join(base,'icons',name));
    if(icon)return icon;
  }
  return null;
}
export async function projectIcon(project) {
  const root=project.path;
  const bases=new Set([root,path.dirname(path.join(root,project.descriptionSource))]);
  for(const sub of ['apps/web','web','frontend','client','desktop']) bases.add(path.join(root,sub));
  // uni-app repositories often keep the branded client one directory below the project root.
  const children=await readdir(root,{withFileTypes:true}).catch(()=>[]);
  for(const dir of children.filter(d=>d.isDirectory()&&!/[.]/.test(d.name)&& !['node_modules','dist','build','tests','vendor'].includes(d.name)).slice(0,64)){
    const child=path.join(root,dir.name);
    if(await readInside(root,path.join(child,'App.vue'),1,true) || await readInside(root,path.join(child,'App.uvue'),1,true))bases.add(child);
  }
  for(const base of bases){
    const icon=await iconAt(root,base);
    if(icon) return {...icon,key:createHash('sha256').update(icon.type).update(icon.bytes).digest('hex')};
  }
  return null;
}
