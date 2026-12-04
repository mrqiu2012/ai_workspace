import path from 'node:path';
import { readdir } from 'node:fs/promises';
import { excerpt } from './project-info.mjs';

export const mediaLibrary=name=>/(?:自媒体|self[-_ ]?media|creator[-_ ]?projects|content[-_ ]?studio)$/i.test(name);
export const mediaGroup=name=>/^(?:选题|各期选题|每期选题|分期|栏目|系列|episodes|topics|第[一二三四五六七八九十\d]+季|season[-_ ]?\d+)$/i.test(name);
export const articleShelf=name=>/^(?:文章|稿件库|articles)$/i.test(name);
export const sharedMedia=name=>/^(?:共用|公用|公共|共享|通用|shared[-_ ]|头像|配音$|备选选题|模板|templates?$|素材库|参考资料|素材$|封面$)|(?:关注片尾|通用片头|通用片尾)$/.test(name);

function mediaBase(name) {
  // Only remove production variants. Episode numbers and story subtitles distinguish issues.
  return name.replace(/(?:[-_ ]+(?:横[屏版]|竖[屏版]|横向版|竖向版|普通话版|方言版|独立制作|口播视频|粗剪版|精剪版|定稿版|v\d+(?:\.\d+)*|landscape|portrait|rough[- ]?cut))+$/i,'').trim() || name;
}
const comparable=name=>name.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,'');
const stageFolder=/^(?:最终成品|成片|发布三件套|发布记录|文稿|稿件|输入素材|粗剪复核|exports?|deliverables|scripts?)$/i;
const outputFolder=/^(?:最终成品|成片|exports?|deliverables)$/i;
const video=/\.(?:mp4|mov|webm|mkv)$/i;
const script=/(?:口播|定稿|逐字稿|原稿|稿件|分镜|旁白稿|script|narration|storyboard).*\.(?:md|txt|docx)$/i;
const productionStatus=/^(?:制作状态|制作记录|episode|production-status)\.(?:txt|md|json)$/i;
const concreteOutput=/(?:横屏|竖屏|成片|粗剪|审片|final|rough.cut)/i;
const editions=/[-_ ]+(?=(?:横屏|竖屏|横版|竖版|普通话|方言|\d{3,4}p|v\d+\b|landscape|portrait))/i;

export function softwareType(root, names, description) {
  const name=path.basename(root);
  if(names.some(n=>/^(?:project\.godot|game\.[cm]?js|battle-rules\.[cm]?js)$|\.uproject$/i.test(n)) ||
     (names.includes('Assets')&&names.includes('ProjectSettings')))return '游戏';
  if(/管理|工具|编辑器|资源库|素材库|发行平台|关卡后台|editor|manager|toolkit/i.test(name+' '+description)) return '应用';
  if(/游戏|^games$/i.test(path.basename(path.dirname(root))))return '游戏';
  return /游戏|玩法|试玩|每局|对战|围棋|贪吃蛇|格斗|雪战|竞速|红色警戒|\b(?:game|gameplay|rpg|platformer)\b/i.test(name+' '+description)?'游戏':'应用';
}

export async function articleDrafts(root) {
  const files=await readdir(root,{withFileTypes:true});
  const drafts=[];
  for(const f of files){
    if(!f.isFile()||! /\.(?:md|txt)$/i.test(f.name)||/^(?:readme|index|目录|备选|模板)/i.test(f.name))continue;
    const raw=await excerpt(root,f.name);
    const lines=raw.split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
    if(!lines.length)continue;
    const heading=lines[0].match(/^#\s+(.+)$/)?.[1];
    const name=heading||path.parse(f.name).name.replace(/^\d+[_.、 -]+/,'');
    const body=lines.slice(heading?1:0).find(s=>s.length>=8 && !s.startsWith('#'));
    if(body)drafts.push({name,root,source:f.name,description:body.slice(0,100),passages:comparable(lines.slice(heading?1:0).join('')).slice(0,900).match(/.{16}/gu)||[],kind:'draft'});
  }
  return drafts;
}
export async function episodeFolders(root, entries, inMedia) {
  const folder=path.basename(root);
  if(sharedMedia(folder))return [];
  const local=entries.filter(e=>e.isFile()).map(e=>e.name);
  const stages=entries.filter(e=>e.isDirectory()&&stageFolder.test(e.name));
  const status=local.find(n=>productionStatus.test(n));
  if(!inMedia && !(status && stages.length || stages.some(e=>outputFolder.test(e.name))&&entries.some(e=>e.name==='工程')))return [];
  const files=[...local];
  for(const entry of stages){
    for(const f of await readdir(path.join(root,entry.name),{withFileTypes:true}))
      if(f.isFile() && !f.name.startsWith('.'))files.push(path.join(entry.name,f.name));
  }
  const movies=files.filter(f=>video.test(f) && (outputFolder.test(path.dirname(f)) || concreteOutput.test(path.basename(f))));
  const scripts=files.filter(f=>script.test(path.basename(f)));
  const subtitle=files.find(f=>/\.(srt|vtt)$/i.test(f));
  const release=files.find(f=>/(?:发布文案|投稿记录|发布记录|选题库快照)\.(?:md|txt|json)$/i.test(f));
  const source=status || scripts[0] || movies[0] || subtitle || release;
  if(!source){
    if(!inMedia)return [];
    for(const doc of ['README.md','使用说明.txt']){
      if(!local.includes(doc))continue;
      const text=await excerpt(root,doc);
      const description=text.split(/\r?\n/).find(line=>/\d+[- ]second (?:film|short)|\d+\s*秒(?:的)?(?:程序化|三维|动画|短片)/i.test(line));
      if(description)return [{name:text.split(/\r?\n/)[0].replace(/^#+\s*/, '').trim()||folder,root,source:doc,description:(description.match(/^.*?[.!?](?=\s|$)/)?.[0]||description).replace(/^内容[：:]\s*/,'').replace(/\*/g,'').slice(0,130),kind:'production'}];
    }
    return [];
  }
  async function transcript(file){
    if(!file)return '';
    const raw=await excerpt(root,file);
    return comparable(raw.replace(/^\d+\s*$|^.*-->.*$/gm,''));
  }
  const movieGroups=new Map();
  for(const file of movies){
    const stem=path.parse(file).name;
    const split=stem.search(editions);
    if(split<1)continue;
    const title=stem.slice(0,split);
    if(!/^(?:成片|最终版|final|export)$/i.test(title))movieGroups.set(title,file);
  }
  if(movieGroups.size>1)return Promise.all([...movieGroups].map(async ([name,file])=>{
    const sub=files.find(f=>path.basename(f).startsWith(name)&&/\.(srt|vtt)$/i.test(f));
    return {name,root,source:file,description:'已找到本期导出的视频。',transcript:await transcript(sub),kind:'production'};
  }));
  const name=mediaBase(folder);
  const materials=[scripts.length&&'文稿',subtitle&&'字幕',movies.length&&'成片',release&&'选题或发布资料'].filter(Boolean);
  return [{name,root,source,description:materials.length?'本期已找到'+materials.join('、')+'。':'本期已有制作记录。',kind:'production',transcript:(await Promise.all(scripts.slice(0,6).concat(subtitle||[]).map(transcript))).join(' '),aliases:[...movieGroups.keys()]}];
}

// Production directories establish identity. Drafts can attach to one uniquely matching issue in the same collection.
export function groupIssues(records, makeId) {
  const groups=new Map();
  const sorted=[...records].sort((a,b)=>(a.kind==='draft')-(b.kind==='draft') || (a.name!==path.basename(a.root))-(b.name!==path.basename(b.root)) || a.root.localeCompare(b.root));
  for(const item of sorted){
    const title=comparable(item.name);
    let key=item.library+'\0'+title;
    if(item.kind==='draft'&&!groups.has(key)){
      const candidates=[...groups].filter(([,g])=>{
        if(g.library!==item.library || !g.production)return false;
        const titleMatch=g.aliases.some(alias=>alias===title || (alias.length>=5 && title.includes(alias)));
        const textMatch=g.transcripts.some(text=>new Set(item.passages?.filter(part=>text.includes(part))).size>=3);
        return titleMatch || textMatch;
      });
      if(candidates.length===1)key=candidates[0][0];
    }
    if(!groups.has(key))groups.set(key,{id:makeId('episode:'+key),type:'自媒体',name:item.name,path:item.root,description:item.description,descriptionSource:item.source,adapter:null,reason:'',worktrees:[],sources:[],materials:[],coverRoots:[],transcripts:[],library:item.library,production:item.kind!=='draft',aliases:[title,...(item.aliases||[]).map(comparable)]});
    const group=groups.get(key);
    if(!group.coverRoots.includes(item.root))group.coverRoots.push(item.root);
    if(item.transcript)group.transcripts.push(item.transcript);
    if(!group.sources.includes(item.origin))group.sources.push(item.origin);
    const material=path.join(item.root,item.source);
    if(!group.materials.includes(material))group.materials.push(material);
  }
  return [...groups.values()].map(({library,production,aliases,transcripts,...project})=>project);
}
