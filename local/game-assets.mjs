import {codexFailure} from './codex-error.mjs';
import {SaxesParser} from 'saxes';
import {fileURLToPath} from 'node:url';
import {tmpdir} from 'node:os';
import {projectPrompt} from './agent-prompt.mjs';
import {runCodex} from './codex-model.mjs';
import {trashPath} from './project-deletion.mjs';
import path from 'node:path';
import {constants} from 'node:fs';
import {lstat,open,readdir,realpath,rename,unlink,readFile,mkdir,link,mkdtemp,rm,writeFile} from 'node:fs/promises';
import {createHash,randomUUID} from 'node:crypto';
import {pipeline} from 'node:stream/promises';
import {imageSize} from 'image-size';

const mime={
  png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',webp:'image/webp',gif:'image/gif',svg:'image/svg+xml',
  mp3:'audio/mpeg',ogg:'audio/ogg',wav:'audio/wav',m4a:'audio/mp4',flac:'audio/flac',
  mp4:'video/mp4',webm:'video/webm',tmx:'text/plain',tmj:'text/plain',ldtk:'text/plain',json:'text/plain'
};
const ignored=/^(?:node_modules|vendor|dist|build|out|coverage|qa|tests?|backups?|saves?|profiles?|credentials?|secrets?|Library|Temp|obj)$/i;
const mapName=/(?:^|[\/_. -])(?:maps?|levels?|tilemaps?|minimap|layout|overview|navigation|full-scene)(?:[\/_. -]|\d|$)|地图|关卡/i;
const fxName=/(?:^|[\/_. -])(?:fx|vfx|effects?|animations?|anim|particles?)(?:[\/_. -]|$)|动效|特效/i;
const soundName=/(?:^|[\/_. -])(?:sfx|sound(?:s)?|soundeffects?|btnclick|btnover)(?:[\/_. -]|$)|音效/i;
const digest=value=>createHash('sha256').update(value).digest('hex');
const revision=s=>[s.ino,s.size,s.mtimeMs,s.ctimeMs].join(':');
const maxUpload=64*1024*1024;

function classify(relative){
  const ext=path.posix.extname(relative).slice(1).toLowerCase(),type=mime[ext];
  if(!Object.hasOwn(mime,ext))return;
  const kind=type.split('/')[0];
  let category;
  if(kind==='audio')category=/(?:^|\/)music\//i.test(relative)?'音乐':soundName.test(relative)?'音效':'音乐';
  else if(mapName.test(relative)||['tmx','tmj','ldtk'].includes(ext))category='地图';
  else if(fxName.test(relative)||ext==='gif'||kind==='video')category='动效';
  else if(kind==='image')category='图片';
  if(category)return {category,ext,kind};
}

export async function scanGameAssets(root){
  const items=[];
  let skipped=0;
  async function walk(dir){
    let entries;
    try{entries=await readdir(path.join(root,dir),{withFileTypes:true})}catch(e){if(!dir)throw e;skipped++;return}
    for(const entry of entries){
      if(entry.name.startsWith('.')||entry.isSymbolicLink())continue;
      const relative=path.posix.join(dir,entry.name);
      if(entry.isDirectory()){if(!ignored.test(entry.name))await walk(relative);continue}
      const info=classify(relative);
      if(!entry.isFile()||!info)continue;
      const stat=await lstat(path.join(root,relative)).catch(()=>null);
      if(!stat?.isFile()||stat.nlink!==1)continue;
      items.push({...info,id:digest(relative),path:relative,size:stat.size,revision:revision(stat)});
    }
  }
  await walk('');
  items.sort((a,b)=>a.path.localeCompare(b.path,'zh-CN',{numeric:true}));
  return {items,skipped,at:new Date().toISOString()};
}

async function checked(root,item,expected){
  const file=path.resolve(root,item.path);
  if(!file.startsWith(root+path.sep)||await realpath(file)!==file)throw Error('素材路径已变化，请重新扫描。');
  const handle=await open(file,constants.O_RDONLY|(constants.O_NOFOLLOW||0));
  try{
    const stat=await handle.stat();
    if(!stat.isFile()||stat.nlink!==1||revision(stat)!==expected)throw Error('素材已变化，请重新扫描。');
    return {handle,file,stat};
  }catch(e){await handle.close();throw e}
}

export async function serveGameAsset(req,res,root,item){
  const {handle,stat}=await checked(root,item,item.revision);
  try{
    const headers={'Content-Type':mime[item.ext],'X-Content-Type-Options':'nosniff','Cross-Origin-Resource-Policy':'same-origin',
      'Content-Security-Policy':"sandbox; default-src 'none'; style-src 'unsafe-inline'",'Cache-Control':'private, no-cache','Accept-Ranges':'bytes'};
    let start=0,end=stat.size-1;
    const range=req.headers.range;
    if(range){
      const m=/^bytes=(\d*)-(\d*)$/.exec(range);
      if(m){start=m[1]?Number(m[1]):Math.max(0,stat.size-Number(m[2]));end=m[1]&&m[2]?Math.min(end,Number(m[2])):end}
      if(!m||(!m[1]&&!m[2])||start>end||!Number.isSafeInteger(start)||!Number.isSafeInteger(end))
        return res.writeHead(416,{'Content-Range':'bytes */'+stat.size}).end();
      headers['Content-Range']='bytes '+start+'-'+end+'/'+stat.size;
    }
    headers['Content-Length']=end-start+1;
    res.writeHead(range?206:200,headers);
    if(req.method==='HEAD'||!stat.size)return res.end();
    await pipeline(handle.createReadStream({start,end,autoClose:false}),res);
  }finally{await handle.close()}
}

export async function receiveGameAsset(req){
  const chunks=[];let size=0;
  for await(const chunk of req){
    size+=chunk.length;
    if(size>maxUpload)throw Error('单个替换文件最大为 64 MB。');
    chunks.push(chunk);
  }
  if(!size)throw Error('文件为空。');
  return Buffer.concat(chunks);
}

// XML assets can be rendered by the game as well as by the sandboxed preview.
function validXmlAsset(ext,bytes){
  const svgElements=new Set('svg g defs symbol use path rect circle ellipse line polyline polygon text tspan title desc clipPath mask pattern linearGradient radialGradient stop image'.split(' '));
  let root=false;
  const parser=new SaxesParser({xmlns:true});
  parser.on('doctype',()=>{throw Error('doctype')});
  parser.on('processinginstruction',()=>{throw Error('processing instruction')});
  parser.on('opentag',node=>{
    if(!root){
      if(node.local!==(ext==='svg'?'svg':'map'))throw Error('root');
      root=true;
    }
    if(ext!=='svg')return;
    if(!svgElements.has(node.local)||node.uri!=='http://www.w3.org/2000/svg')throw Error('element');
    for(const attr of Object.values(node.attributes)){
      if(/^on/i.test(attr.local)||attr.local==='base'||(attr.local==='href'&&!attr.value.startsWith('#')))throw Error('attribute');
    }
  });
  try{parser.write(bytes.toString('utf8')).close();return root}catch{return false}
}

function validFormat(item,bytes){
  const ext=item.ext;
  if(ext==='svg'||ext==='tmx')return validXmlAsset(ext,bytes);
  if(item.kind==='image'){
    try{return imageSize(bytes).type===(ext==='jpeg'?'jpg':ext)}catch{return false}
  }
  if(item.kind==='text'){
    try{const data=JSON.parse(bytes.toString('utf8'));return data!==null&&typeof data==='object'}catch{return false}
  }
  const tag=(pos,n)=>bytes.toString('latin1',pos,pos+n);
  switch(ext){
    case 'wav':return tag(0,4)==='RIFF'&&tag(8,4)==='WAVE';
    case 'mp3':return tag(0,3)==='ID3'||(bytes[0]===255&&(bytes[1]&224)===224);
    case 'ogg':return tag(0,4)==='OggS';
    case 'flac':return tag(0,4)==='fLaC';
    case 'mp4':case 'm4a':return tag(4,4)==='ftyp';
    case 'webm':return bytes.subarray(0,4).toString('hex')==='1a45dfa3';
    default:return false;
  }
}
export async function replaceGameAsset(root,item,expected,bytes){
  if(!validFormat(item,bytes))throw Error('文件内容与原素材格式不符。');
  const {handle,file,stat}=await checked(root,item,expected);
  await handle.close();
  const tmp=path.join(path.dirname(file),'.workbench-'+randomUUID()+'.tmp');
  const output=await open(tmp,'wx',stat.mode&0o777);
  try{
    try{await output.writeFile(bytes);await output.chmod(stat.mode&0o777)}finally{await output.close()}
    const current=await checked(root,item,expected);await current.handle.close();
    await rename(tmp,file);
    if(digest(await readFile(file))!==digest(bytes))throw Error('写入后回读不一致。');
    const latest=await lstat(file);
    return {...item,size:latest.size,revision:revision(latest)};
  }finally{await unlink(tmp).catch(e=>{if(e.code!=='ENOENT')throw e})}
}

const folders=new Map([['地图','maps'],['图片','images'],['动效','effects'],['音乐','music'],['音效','sfx']]);
export async function importGameAsset(root,items,category,name,bytes){
  const folder=folders.get(category);
  if(!folder||!name||/[\\/:*?"<>|\x00-\x1f]/.test(name)||name.startsWith('.')||name.endsWith('.')||name!==name.trim()||Buffer.byteLength(name)>240)
    throw Error('素材分类或文件名无效。');
  const candidates=['assets','public/assets','src/assets','Assets','resources'];
  const base=candidates.find(dir=>items.some(item=>item.path.startsWith(dir+'/')))||'assets';
  const dir=path.posix.join(base,folder),relative=path.posix.join(dir,name);
  const info=classify(relative);
  if(!info||info.category!==category||!validFormat(info,bytes))throw Error('文件格式与所选素材分类不符。');
  let parent=root;
  for(const part of dir.split('/')){
    parent=path.join(parent,part);
    try{await mkdir(parent)}catch(e){if(e.code!=='EEXIST')throw e}
    if(await realpath(parent)!==parent||!(await lstat(parent)).isDirectory())throw Error('素材目录已变化。');
  }
  const tmp=path.join(parent,'.workbench-'+randomUUID()+'.tmp'),target=path.join(parent,name);
  const handle=await open(tmp,'wx');
  try{
    try{await handle.writeFile(bytes)}finally{await handle.close()}
    if(digest(await readFile(tmp))!==digest(bytes)||await realpath(parent)!==parent)throw Error('导入核验失败。');
    try{await link(tmp,target)}catch(e){if(e.code==='EEXIST')throw Error('已有同名素材，请使用替换功能。');throw e}
  }finally{await unlink(tmp)}
  const stat=await lstat(target);
  return {...info,id:digest(relative),path:relative,size:stat.size,revision:revision(stat)};
}


export function assetLocation(root,item){
  if(!item || item.kind==='record' || !item.revision)throw Error('请选择一个素材文件。');
  if(!item.linkedRoot)return {root,item};
  const owner=path.dirname(root)+path.sep;
  if(!item.linkedRoot.startsWith(owner)||path.resolve(root,item.path)!==path.resolve(item.linkedRoot,item.linkedPath))
    throw Error('共享素材路径已变化，请重新扫描。');
  return {root:item.linkedRoot,item:{...item,path:item.linkedPath}};
}

export async function deleteGameAsset(root,item,expected){
  const current=await checked(root,item,expected);
  await current.handle.close();
  await trashPath(current.file);
}

async function runAssetEdit(work,context,goal){
  const job=runCodex(['exec','--ephemeral','--skip-git-repo-check','--sandbox','workspace-write','--output-schema',fileURLToPath(new URL('./game-asset-edit-result.json',import.meta.url)),'-C',work,'-'],
    {cwd:work,timeout:360000,maxBuffer:8*1024*1024},projectPrompt(context,goal));
  try{return JSON.parse((await job).stdout.trim()).change}catch(e){throw codexFailure(e,e.killed?'素材编辑超时。':'Codex 未完成本次素材编辑。')}
}

export async function editGameAsset(project,root,item,expected,goal,run=runAssetEdit){
  if(typeof goal!=='string'||!goal.trim()||goal.length>3000)throw Error('请输入 1 至 3000 字的编辑要求。');
  const current=await checked(root,item,expected);
  let original;
  try{
    if(current.stat.size>maxUpload)throw Error('单次编辑支持 64 MB 以内的素材。');
    original=await current.handle.readFile();
  }finally{await current.handle.close()}
  const work=await realpath(await mkdtemp(path.join(tmpdir(),'workbench-asset-')));
  try{
    const name=path.basename(item.path),candidate=path.join(work,name);
    await writeFile(candidate,original,{flag:'wx',mode:0o600});
    const summary=await run(work,{项目:project,素材:item.path,待编辑文件:name},goal.trim());
    const output=await open(candidate,constants.O_RDONLY|(constants.O_NOFOLLOW||0));
    let bytes;
    try{
      const stat=await output.stat();
      if(!stat.isFile()||stat.nlink!==1||!stat.size||stat.size>maxUpload)throw Error('编辑结果不是有效素材文件。');
      bytes=await output.readFile();
    }finally{await output.close()}
    if(bytes.equals(original))throw Error('素材没有发生变化。'+(summary||'').slice(0,400));
    const updated=await replaceGameAsset(root,item,expected,bytes);
    return {item:updated,summary:summary||'素材已编辑并回读核验。'};
  }finally{await rm(work,{recursive:true,force:true})}
}
