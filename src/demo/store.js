// Each recording has its own browser-only state. Preview tabs share only that recording.
const params=new URLSearchParams(location.search);
export const demoMode=params.get('mode')==='demo';
const run=params.get('run');
const key='workbench.recording.'+run;
export const preview=params.get('preview');
export function previewURL(name){
  const url=new URL(location.pathname,location.origin);
  url.search=new URLSearchParams({mode:'demo',run,preview:name});
  return url.href;
}
const definitions=[
  ['radio','AI 陪伴电台','应用','按听众的心情点歌，收听 AI 主播节目。','demo/radio-logo.png'],
  ['quiz','刷题喵','应用','管理题库、错题与复习进度。','demo/quiz-logo.png'],
  ['subscribe','智订阅','应用','集中查看订阅与续费提醒。','demo/subscribe-brand.png'],
  ['arena','词斗擂台','游戏','在单词对战中匹配对手，挑战擂台。','demo/arena-logo.webp'],
  ['family','家庭成长平台交互原型','临时项目','体验家庭成长档案与任务协作。','demo/family-brand.svg']
];
function fixture(id){
  const [,name,category,description,icon]=definitions.find(row=>row[0]===id);
  return {id,name,chineseName:name,description,type:category==='游戏'?'游戏':'应用',catalogCategory:category,
    path:'~/演示项目/'+name,iconUrl:'/assets/'+icon,runtimeKind:id==='subscribe'?'desktop':'web',
    websiteUrl:({radio:'https://radio.mstts.com/',quiz:previewURL('quiz-online')})[id]??null,
    lastCodeUpdatedAt:new Date(Date.now()-definitions.findIndex(r=>r[0]===id)*86400000).toISOString()};
}
const at=()=>new Date().toISOString();
const MiB=1048576;
const files=[{path:'src/review.js',xy:' M'},{path:'src/quiz.css',xy:' M'}];
const original={hash:'a54c5e28',subject:'保存题库基础版本',at:'2026-12-01T09:00:00+08:00'};
const rows=[
  {id:'video',provider:'Seedance',name:'SEEDANCE_API_KEY',scope:'智订阅',status:'已配置'},
  {id:'audio',provider:'音频服务',name:'RADIO_AUDIO_KEY',scope:'AI 陪伴电台',status:'已配置'}
];
function initial(){return {deleted:[],running:{},cleaned:{},plans:{},commits:{},delivery:{},pinned:{},metal:false}}
export function state(){return JSON.parse(localStorage.getItem(key)||'null')||initial()}
export function change(fn){const data=state();fn(data);localStorage.setItem(key,JSON.stringify(data));return data}
export function service(id,s){
  const p=fixture(id),active=!!s.running[id];
  return {kind:p.runtimeKind,status:active?'运行中':'已停止',url:active&&p.runtimeKind==='web'?previewURL(id):null,websiteUrl:p.websiteUrl,history:[]};
}
function usage(s,id,scope='.'){
  const bytes=s.cleaned[id]?0:364*MiB;
  const entries=scope==='.'?[['下载缓存',bytes+24*MiB,true],['src',64*MiB,true]]:scope==='下载缓存'?[...(bytes?[['旧资源包.zip',bytes,false]]:[]),['当前版本.zip',24*MiB,false]]:[['review.js',64*MiB,false]];
  return {scope,total:entries.reduce((sum,e)=>sum+e[1],0),rows:entries.map(([name,bytes,directory])=>({name,path:scope==='.'?name:scope+'/'+name,bytes,directory}))};
}
const target={id:'online',label:'服务器',destination:'刷题喵 · 正式环境（模拟）'};
export async function demoApi(route,method='GET',body={}){
  const [pathname,query]=route.split('?'), [group,id,action]=pathname.split('/');
  if(method!=='GET')await new Promise(resolve=>setTimeout(resolve,320));
  let s=state();
  const projects=definitions.filter(r=>!s.deleted.includes(r[0])).map(r=>fixture(r[0]));
  if(route==='projects'||route==='scan')return {projects,scannedAt:at(),packageReceiptVersion:1};
  if(group==='project-sizes')return {sizes:Object.fromEntries(projects.map(p=>[p.id,usage(s,p.id).total]))};
  if(group==='runtimes')return Object.fromEntries(projects.map(p=>[p.id,service(p.id,s)]));
  if(group==='keys'){
    if(id==='pin')s=change(d=>{d.pinned[body.id]=!d.pinned[body.id]});
    return {rows:rows.map(r=>({...r,pinned:!!s.pinned[r.id]})),at:at()};
  }
  const p=projects.find(item=>item.id===id);
  if(group!=='projects'||!p)throw Error('演示项目不存在');
  const commits=s.commits[id]||[],head=commits[0]?.hash||original.hash;
  const changes=commits.length?[]:files;
  const git={available:true,branch:'main',head,worktrees:[{path:p.path,branch:'main',changes:changes.map(f=>f.xy+' '+f.path)}],branches:[]};
  switch(action){
    case 'details':return {at:at(),project:p,disk:usage(s,id),git,delivery:{history:s.delivery[id]||[],ops:[],server:p.websiteUrl?{url:p.websiteUrl}:null}};
    case 'runtime':return service(id,s);
    case 'start':case 'stop':return service(id,change(d=>{d.running[id]=action==='start'}));
    case 'detect-address':return {detection:{at:at(),addresses:p.websiteUrl?[{url:p.websiteUrl}]:[]},server:p.websiteUrl?{url:p.websiteUrl}:null};
    case 'disk':return usage(s,id,body.scope);
    case 'clean-plan':{
      const can=!s.cleaned[id]&&['.','下载缓存'].includes(body.scope);
      const plan={id:can?'cleanup-'+id:null,at:at(),scope:body.scope,agent:'模拟分析',reason:can?'可释放 364 MiB，当前使用的资源包将保留。':'当前目录无需清理。',
        rows:body.scope==='src'?[{path:'src/review.js',advice:'保留',reason:'项目源代码',bytes:64*MiB}]:[
          ...(can?[{path:'下载缓存/旧资源包.zip',reason:'旧版本已解压，可重新下载。',clean:true,advice:'建议清理',bytes:364*MiB}]:[]),
          {path:'下载缓存/当前版本.zip',reason:'正在使用的资源包。',advice:'保留',bytes:24*MiB}]};
      change(d=>{d.plans[id]=plan});return plan;
    }
    case 'clean':{
      const plan=s.plans[id];if(!plan?.id||plan.id!==body.id)throw Error('请先检测清理建议');
      s=change(d=>{d.cleaned[id]=true;delete d.plans[id]});
      return {usage:usage(s,id,plan.scope),done:plan.rows.filter(f=>f.clean),reduced:364*MiB,skipped:plan.rows.filter(f=>!f.clean)};
    }
    case 'git-changes':return {files:changes,commits:[...commits,original]};
    case 'git-diff':return {parts:[{label:'未暂存差异',text:new URLSearchParams(query).get('file')===files[0].path?'@@ -12,2 +12,2 @@\n-const dailyLimit = 10;\n+const dailyLimit = 20;\n export { dailyLimit };':'@@ -8 +8 @@\n-  gap: 8px;\n+  gap: 12px;'}]};
    case 'commit-plan':return {token:'demo',files:changes,branch:'main',message:'调整每日复习数量与题目间距',reason:changes.length?'':'工作区干净'};
    case 'commit':{
      const hash='c30e92a1';change(d=>{d.commits[id]=[{hash,at:at(),subject:body.message}]});return {head:hash,branch:'main'};
    }
    case 'update-app':return {summary:'上线预检通过 · 已核对本地版本 '+head+' 与发布目标。',targets:[{...target,destination:p.name+' · 正式环境（模拟）'}]};
    case 'confirm-release':case 'package-app':{
      const client=p.runtimeKind==='desktop',name=client?'智订阅-macOS-arm64.dmg':p.name+'-web.zip';
      const receipt=action==='package-app'?{at:at(),key:'build',outcome:'已打包',artifacts:[{name,path:'release/'+name,bytes:client?77267697:5800000}]}:
        {at:at(),key:'deploy',outcome:'已更新服务器',destination:p.name+' · 模拟服务器',version:head,brief:'线上版本已核验'};
      change(d=>{d.delivery[id]=[receipt,...(d.delivery[id]||[])]});return receipt;
    }
    case 'reveal-artifact':return {demoFile:body.file};
    case 'delete-preview':return {entries:[id],threads:['模拟会话'],token:'demo-delete'};
    case 'delete-confirm':change(d=>d.deleted.push(id));return {removedProjects:1,removed:1,trashed:body.mode==='codex-project-folder'};
    default:throw Error('该演示操作不可用');
  }
}

export function addressText(url){
  if(!demoMode||!url)return url;
  const link=new URL(url,location.href);
  const key=link.searchParams.get('preview');
  if(!key)return url;
  const name=key.replace(/-online$/,'');
  return key.endsWith('-online')?'https://'+name+'.example.test/':'http://127.0.0.1:'+({radio:5173,quiz:5174,arena:5175,family:5176}[name]||5173)+'/';
}
