// Registration is a discovery hint. A card needs product evidence in the directory itself.
import { open, readdir, lstat } from 'node:fs/promises';
import path from 'node:path';
import { chineseProse } from './chinese-descriptions.mjs';

export const collectionName=name=>/^(?:code|projects?|repositories|repos|workspace|myproject|QProject|游戏|应用|项目|工作项目|开发项目)$/i.test(name);
const materialDirectory=/^(?:art[-_ ]?packs?|(?:open[-_ ]?source[-_ ]+)?references?|third[-_ ]party|apk[-_ ]analysis|decompiled|smali(?:_classes\d+)?|runtime[-_]dumps(?:[-_].+)?|runtime[-_]captures)$/i;
const nonProject = /(?:^|[\s_.-])(?:tests?|testing|demos?|examples?|samples?|fixtures?|playground|sandbox|tutorials?|tmp|temp|backups?|hello(?:[-_ ]?world)?)(?:\d+)?(?:$|[\s_.-])|^(?:dist|build|target|coverage|node_modules|vendor|__tests__|__fixtures__|__pycache__|new project|new chat|node_modules|unpackage|__mocks__|out)$|(?:美术样板|测试|演示|示例|临时|备份)(?:项目|工程|目录|副本)?$|^(?:独立版本|备份|副本)[-_ ]?\d{4}[-_]\d{2}[-_]\d{2}$/i;
const temporaryName = /(?:^|[\s_.-])(?:tests?|testing|demos?|examples?|samples?|playgrounds?|sandboxes|sandbox|tutorials?|tmp|temp|prototype|hello[-_ ]?world)\d*(?:$|[\s_.-])|临时|示例|演示|练习|原型|^(?:测试|实验)|测试(?:项目|工程)?$/i;
export const temporaryHint = name => temporaryName.test(name.replace(/([a-z])([A-Z])/g,'$1-$2'));
export function excludedRoot(root, allowTemporary=false, inspectWorkspaceContents=false) {
  const parts=root.split(/[\\/]/);
  return parts.some((part,i)=>materialDirectory.test(part) || (nonProject.test(part.replace(/([a-z])([A-Z])/g,'$1-$2')) && !(inspectWorkspaceContents && /^(?:new project|new chat)$/i.test(part)) && !(allowTemporary && temporaryHint(part) && !/backup|备份|副本|fixture|__tests__/i.test(part))) || (!inspectWorkspaceContents && part.toLowerCase()==='codex' && /^\d{4}-\d{2}-\d{2}$/.test(parts[i+1]||'')));
}
export async function excerpt(root,name) {
  const file=path.join(root,name);
  let fd;
  try {
    if (!(await lstat(file)).isFile()) return '';
    fd=await open(file);
    const buffer=Buffer.alloc(16384);
    const {bytesRead}=await fd.read(buffer,0,buffer.length,0);
    return buffer.toString('utf8',0,bytesRead);
  } catch{return '';} finally{await fd?.close();}
}
function clean(text='') {
  return text.replace(/!\[[^\]]*\]\([^)]*\)/g,'').replace(/\[([^\]]+)\]\([^)]*\)/g,'$1').replace(/<[^>]+>/g,'').replace(/[*`#]/g,'').replace(/&amp;/g,'&').replace(/\s+/g,' ').trim();
}
const generic=/^(?:readme|首页|主页|欢迎|web app|vite(?: app)?|index|home|welcome|untitled|未命名|介绍|项目介绍|新建项目|document|vue app|electron app|app)$/i;
const sample=/^(?:[\w.+-]+\s*\+\s*)?(?:vite|vue|react)(?:\s*\+\s*(?:vite|vue|react|typescript|ts))*$|^(?:hello[ -]?world|welcome to (?:vue|vite|react)|create next app)|(?:^|[ -])(?:demo|example|sample|starter template|starter kit)(?:$|[ :—-])|^(?:这是)?(?:一个)?(?:测试|演示|示例)(?:工程|项目)|(?:示例|演示|测试)项目$/i;
const boiler=/^ThinkPHP\s*\d+(?:\.\d+)*\s*(?:=+|$)|Gitee 平台说明|Gitee 是 OSCHINA|This template should help|Currently, two official plugins|This project was bootstrapped|This is a .+ project bootstrapped|official starter template/i;
export function sampleMetadata(value='') {
  return sample.test(value) || /^(?:this (?:project|repo(?:sitory)?) is |an? |this is an? ).{0,45}\b(?:demo|sample|example|starter) (?:app|project|repository)\b|^(?:本项目|这个项目|这是).{0,45}(?:用于演示|练习用|演示项目|示例工程|测试工程)/i.test(value);
}
function usable(text) {
  return text.length>=3 && !generic.test(text) && !sample.test(text) && !boiler.test(text)
    && !/https?:\/\/|localhost|127\.0\.0\.1|sk-[\w-]{12,}|[\w.-]+@[\w.-]+\.[a-z]{2,}|(?:password|secret|token|api[_-]?key)\s*[:=]/i.test(text);
}
function summary(text) {
  const line=clean(text);
  const first=line.match(/^.{10,}?[。！？](?:\s|$|[^」”])/u);
  const sentence=first?first[0].replace(/([。！？]).*$/u,'$1'):line;
  return sentence.length>135 ? sentence.slice(0,134)+'…' : sentence;
}
function readmeInfo(raw) {
  const text=raw.replace(/^﻿/,'').replace(/```[\s\S]*?(?:```|$)/g,'');
  const heading=clean(text.match(/^#\s+(.+)/m)?.[1]);
  if (boiler.test(text.slice(0,900))) return {heading:'',description:''};
  const paragraphs=text.split(/^(?=#{2,4}\s)/m);
  const overview=paragraphs.find(part=>/^#{2,4}[^\n]{0,18}(?:简介|介绍|概述|Overview|About)\s*$/im.test(part.split('\n')[0]));
  const intro=overview || paragraphs[0];
  const lines=intro.split(/\r?\n/).map(s=>s.trim()).filter(s=>s&&!/^[#|<>![\]`-]|^\d+[.)、]/.test(s)).map(clean);
  const menu=intro.match(/^\|\s*(?:菜单分类|功能模块|模块名称)\s*\|[^\n]*\n\|[- :|]+\n((?:\|[^\n]+\n?)+)/m);
  if(menu){
    const modules=menu[1].trim().split('\n').map(row=>clean(row.split('|')[1])).filter(usable).slice(0,5);
    if(modules.length>1)return {heading,description:'管理'+modules.join('、')+'。'};
  }
  const useful=lines.filter(s=>usable(s)&&s.length>=12&&!/^(?:\d{4}-\d{2}-\d{2}|中文$|English$|npm |pnpm |yarn |python\d?\s|cd |在此目录|当前版本|技术栈|本地启动|本基线|同一入口|分支[：:]|历史代码|运行与构建|两个目录|各项目目录|本目录尚未|Docker|git )/i.test(s));
  let description=useful[0]||'';
  if(description.startsWith('本仓库拆成'))description=description.split('，').slice(1).join('，').replace(/[：:]$/,'');
  if(description.startsWith('Windows 和 Mac 共用'))description=description.split('。').slice(1).join('。').replace(/^此版本打通/,'支持');
  if(description.startsWith('默认页面为'))description=description.split('。').slice(1).join('。');
  return {heading,description};
}
async function childEvidence(root,entries) {
  // A parent repository may legitimately contain several independently packaged apps.
  const names=entries.filter(e=>e.isDirectory()&&!e.name.startsWith('.')&&!excludedRoot(e.name));
  const order=/^(?:apps?|client|server|backend|frontend|desktop|web|.*-(?:pc|server))$/i;
  names.sort((a,b)=>Number(order.test(b.name))-Number(order.test(a.name)));
  for(const child of names.slice(0,28)){
    const folder=path.join(root,child.name);
    const files=await readdir(folder).catch(()=>[]);
    if (!files.some(n=>['package.json','go.mod','pom.xml','manifest.json','pyproject.toml','composer.json'].includes(n))) continue;
    const html=files.includes('index.html')?await excerpt(folder,'index.html'):'';
    const title=clean(html.match(/<title[^>]*>([^<]+)/i)?.[1]);
    if(usable(title))return {text:title,source:child.name+'/index.html'};
    const doc=files.find(n=>/^readme\.(md|txt)$/i.test(n));
    if(doc){
      const r=readmeInfo(await excerpt(folder,doc));
      if(usable(r.heading) && !/^[\w.-]+$/.test(r.heading))return {text:r.heading,source:child.name+'/'+doc};
    }
  }
  return null;
}

export async function savedWebPage(root,file,html,names) {
  if(/<!--\s*(?:saved from url=\(\d+\)https?:\/\/|Page saved with SingleFile\b)|<meta\b[^>]+name=["']savepage-url["']/i.test(html))return true;
  const external=/<(?:link|meta)\b(?=[^>]*(?:rel=["']canonical["']|property=["']og:url["']))(?=[^>]*(?:href|content)=["']https?:\/\/)[^>]*>/i.test(html);
  const stem=path.parse(file).name.toLowerCase();
  if(/\.(?:basic|snapshot|archive|saved)\.html?$/i.test(file)){
    const source=file.replace(/\.(?:basic|snapshot|archive|saved)\.html?$/i,'.md');
    if(names.includes(source) && /^\s*>?\s*(?:原文链接|原始网址|source url)\s*[:：]\s*https?:\/\//im.test(await excerpt(root,source)))return true;
  }
  return external && names.some(name=>{
    const lower=name.toLowerCase();
    return lower.startsWith(stem) && /^(?:_files|\.files|_(?:audio|video)\.m4s|_playurl(?:_legacy)?\.json)$/.test(lower.slice(stem.length));
  });
}

async function localEntry(root,file){
  if(!file || path.isAbsolute(file) || file.split(/[\\/]/).some(part=>part==='..'))return false;
  return (await lstat(path.join(root,file)).catch(()=>null))?.isFile()===true;
}

async function nativeIdentity(root,names){
  if(names.includes('project.godot')){
    const config=await excerpt(root,'project.godot');
    const name=config.match(/^config\/name\s*=\s*"([^"\n]+)"/m)?.[1];
    const scene=config.match(/^run\/main_scene\s*=\s*"res:\/\/([^"\n]+)"/m)?.[1];
    if(name && await localEntry(root,scene))return {chineseName:name,entry:scene,description:name+'，Godot 游戏工程。',descriptionSource:'project.godot'};
  }
  if(names.includes('manifest.json')&&names.includes('pages.json')){
    const config=await excerpt(root,'manifest.json');
    const name=config.match(/"name"\s*:\s*"([^"\n]+)"/)?.[1];
    const route=(await excerpt(root,'pages.json')).match(/"pages"\s*:\s*\[\s*\{\s*"path"\s*:\s*"([^"\n]+)"/)?.[1];
    if(name && route)for(const ext of ['.vue','.nvue','.uvue']){
      const entry=route+ext;
      if(await localEntry(root,entry))return {chineseName:name,entry,description:name+'，包含已配置的本地应用页面。',descriptionSource:'manifest.json'};
    }
  }
  return null;
}

export async function describe(root,entries) {
  const names=entries.map(e=>e.name);
  if(collectionName(path.basename(root))) return null;
  const native=await nativeIdentity(root,names);
  if(native)return native;
  const localReadme=names.find(n=>/^readme[._-](?:zh(?:[-_]?(?:cn|hans))?|cn|中文)\.md$/i.test(n));
  const doc=names.find(n=>/^readme\.md$/i.test(n)) || names.find(n=>/^readme\.(txt|rst)$/i.test(n)) || localReadme;
  const readmeText=doc?await excerpt(root,doc):'';
  if(/两个目录各自是一个|各子目录分别是独立项目/.test(readmeText.slice(0,400)))return null;
  const readme=doc?readmeInfo(readmeText):{};
  const pages=[];
  let html='';
  for(const page of entries.filter(e=>e.isFile() && /\.html?$/i.test(e.name)).sort((a,b)=>a.name.localeCompare(b.name))){
    const content=await excerpt(root,page.name);
    if(await savedWebPage(root,page.name,content,names))continue;
    pages.push(page);
    if(page.name==='index.html')html=content;
  }
  const title=clean(html.match(/<title[^>]*>([^<]+)/i)?.[1]);
  let pkg={};
  try{pkg=JSON.parse(await excerpt(root,'package.json'));}catch{}
  const projectDoc=names.filter(n=>/(?:需求(?:说明|文档)?|(?:概要|总体)技术方案设计书).*\.(md|docx)$/i.test(n) && !/示例|测试|报告|疑问/.test(n)).sort((a,b)=>a.length-b.length)[0];
  const source=names.some(n=>/^(?:src|apps|server|desktop|index\.html|App\.vue|pyproject\.toml|go\.mod|Cargo\.toml|pom\.xml|composer\.json|project\.godot|app\.py|main\.py)$|\.(?:csproj|xcodeproj|sln)$/i.test(n))
    || Boolean(names.includes('package.json') && (pkg.main || pkg.scripts)) || Boolean(projectDoc);
  const sampleSource=[[readme.heading,doc],[readme.description,doc],[title,'index.html'],[pkg.name,'package.json'],[pkg.description,'package.json']]
    .find(([value])=>typeof value==='string' && sampleMetadata(value));
  const singlePage=pages.length===1 && !doc && !projectDoc && !names.some(n=>/^(?:\.git|package\.json|src|server|deploy|apps|public|CNAME|manifest\.json|pyproject\.toml|go\.mod|Cargo\.toml|pom\.xml)$/i.test(n))
    && !entries.some(e=>e.isFile() && /\.(?:py|php|rb|go|rs|java|cs|swift|sh)$/i.test(e.name))
    && entries.every(e=>!e.isDirectory() || e.name.startsWith('.') || /^(?:assets?|images?|img|css|js|fonts?|media|scripts?|styles?)$/i.test(e.name));
  const namedTemporary=root.split(path.sep).some((part,i,parts)=>temporaryHint(part) && !(i<=2 && part==='tmp' && i<parts.length-1));
  if(sampleSource || singlePage || namedTemporary){
    const page=pages.find(e=>e.name==='index.html')||pages[0];
    const pageText=page && (page.name==='index.html'?html:await excerpt(root,page.name));
    const executablePage=pageText && /<(?:!doctype\s+html|html|head|body|title|script|canvas)\b/i.test(pageText);
    const entry=names.find(n=>/^(?:project\.godot|pyproject\.toml|go\.mod|Cargo\.toml|pom\.xml|composer\.json|main\.(?:py|go|js|cpp)|app\.py|index\.[cm]?js)$/i.test(n))
      || (pkg.scripts || pkg.main ? 'package.json' : null)
      || (namedTemporary && entries.find(e=>e.isFile() && /\.(?:py|[cm]?js|tsx?|sh)$/i.test(e.name) && !/(?:^test_|[._-](?:test|spec)\.)/i.test(e.name))?.name);
    if(executablePage || entry){
      const kind=sampleSource || namedTemporary ? (/测试|test(?:ing)?(?:$|[-_ ])/i.test(path.basename(root))?'临时测试':'演示项目') : '单页面';
      const source=executablePage?page.name:entry;
      const pageTitle=executablePage && clean(pageText.match(/<title[^>]*>([^<]+)/i)?.[1]);
      return {
        catalogCategory:'临时项目',temporaryKind:kind,
        ...(singlePage && executablePage ? {staticPage:page.name} : {}),
        ...(pageTitle && chineseProse(pageTitle) ? {chineseName:pageTitle.slice(0,80)} : {}),
        description:'本地'+kind+'，入口为 '+source+'。',descriptionSource:sampleSource?.[1]||source
      };
    }
    if(sampleSource || namedTemporary)return null;
  }
  const meta=html.match(/<meta\b(?=[^>]*\bname=["']description["'])(?=[^>]*\bcontent=["']([^"']+)["'])[^>]*>/i)?.[1];
  const candidates=[[readme.description,doc],[meta,'index.html'],[pkg.description && (pkg.name!==pkg.description && entries.some(e=>e.name==='src'))?pkg.description:null,'package.json'],[title,'index.html'],[pkg.description,'package.json'],[readme.heading,doc]];
  const valid=candidates.filter(([value])=>typeof value==='string' && usable(clean(value)) && !/^[@\w./-]+$/.test(clean(value)));
  let evidence=valid.find(([value])=>chineseProse(clean(value)))||valid[0];
  if(!evidence || !chineseProse(clean(evidence[0]))){
    const translatedDocs=[localReadme, 'docs/i18n/README.zh-CN.md','docs/README.zh-CN.md'].filter(Boolean);
    for(const file of translatedDocs){
      const raw=await excerpt(root,file);
      // Some multilingual READMEs put their introduction inside a centered HTML header.
      const intro=readmeInfo(raw).description;
      const line=[intro,...raw.split(/\r?\n/).slice(0,60).filter(s=>!s.trim().startsWith('<a ') && !s.trim().startsWith('[')).map(clean)]
        .find(s=>s&&s.length>=12&&usable(s)&&chineseProse(s)&&!s.includes('|'));
      if(line){evidence=[line,file];break;}
    }
  }
  if (!evidence && doc && (names.includes('.git')||names.includes('pnpm-workspace.yaml'))){
    const child=await childEvidence(root,entries);
    if(child)evidence=[child.text,child.source];
  }
  if(!evidence && projectDoc)evidence=[projectDoc.replace(/\.(?:md|docx)$/i,'').replace(/[_-]?V?\d+(?:\.\d+)*$/i,''),projectDoc];
  if(!evidence || (!source && !evidence[1]?.includes('/') && !(names.includes('.git')&&readme.description)))return null;
  const productTitle=readme.heading||title;
  const chineseName=/^feishu teleprompter$/i.test(productTitle)?'飞书提词器':null;
  return {description:summary(evidence[0]),descriptionSource:evidence[1],...(chineseName?{chineseName}: {})};
}
