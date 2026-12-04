export const MIB = 1024 ** 2;
export const HEAD = 'a54c5e2';
export const OLD = '93d2f40';
export const revision = (s) => s.merge.head || HEAD;
export const branch = 'fix/report-sync';
export const oldTree = p => p.path + '-review';

export const cleanTargets = [
  {path:'.cache/browser', size:268, name:'过期浏览器测试缓存', eligible:true},
  {path:'dist/history', size:96, name:'未引用的历史构建', eligible:true},
  {path:'dist/current', size:24, name:'本地服务正在使用', eligible:false},
];
const leaves = [
  ['node_modules/runtime','运行依赖',940,300],['node_modules/tools','构建依赖',260,18],
  ['src/api','接口',18,0],['src/pages','页面',36,1],['src/shared','公共模块',10,0],
  ['dist/history','历史构建',96,24],['dist/current','当前构建',24,0],
  ['.cache/browser','测试缓存',268,0],['.git/objects','版本库',84,0]
];
export function disk(s){
  const nodes = [];
  const root = s.root;
  for(const [path,kind,size,delta] of leaves){
    const removed = s.cleaned.includes(path);
    const bytes = removed ? 0 : size*MIB;
    const diff = (removed ? delta-size : delta)*MIB;
    const parent = path.split('/')[0];
    let group = nodes.find(n=>n.path===parent);
    if(!group){group={path:parent,parent:root,kind:({'src':'源码','node_modules':'依赖','dist':'构建','.cache':'缓存','.git':'Git'})[parent],allocated_bytes:0,delta_bytes:0};nodes.push(group)}
    group.allocated_bytes+=bytes;
    group.delta_bytes+=diff;
    if(!removed)nodes.push({path,parent,kind,allocated_bytes:bytes,delta_bytes:diff});
  }
  const total=nodes.filter(n=>n.parent===root).reduce((sum,n)=>sum+n.allocated_bytes,0);
  return {root,scan_id:'demo-scan-'+s.cleaned.length,baseline_id:'demo-previous',metric:'allocated_bytes',total_bytes:total,nodes:nodes.map(n=>({...n,share_of_root:n.allocated_bytes/total,coverage:'complete'})),excluded:[]};
}
export function git(p,s){
 const treeRemoved=s.merge.retired||s.merge.treeRemoved;
 const removed=s.merge.removedBranches||[];
 return {head:revision(s),is_repo:true,last_fetch_at:s.created,
   branches:[{ref:'master',oid:revision(s),upstream:'origin/master',worktree_paths:[p.path]},
     ...(!s.merge.retired&&!removed.includes(branch)?[{ref:branch,oid:'b62fe19',upstream:null,worktree_paths:treeRemoved?[]:[oldTree(p)]}]:[]),
     ...(!removed.includes('chore/build-check')?[{ref:'chore/build-check',oid:HEAD,upstream:null,worktree_paths:[]}]:[]),
     {ref:'origin/master',oid:HEAD,upstream:null,worktree_paths:[]}],
   worktrees:[{path:p.path,head:revision(s),branch:'master',staged:[],unstaged:['src/config/local.ts'],untracked:[],status:'有本地修改'},
   ...(!treeRemoved?[{path:oldTree(p),head:'b62fe19',branch,staged:[],unstaged:['src/api/report.ts'],untracked:['tests/report.spec.ts'],status:'有独有文件'}]:[])]};
}
export function localService(p,s){
 const port=p.id==='flow'?18867:5173;
 const running=s.localRunning!==false;
 return {services:[{id:'web',state:running?'运行中':'已停止',pid:running?4821:null,listen:running?'127.0.0.1':null,port:running?port:null,access_url:'http://127.0.0.1:'+port+'/',cwd:p.path,worktree_path:p.path,observed_version:running?s.localVersion:null,association_evidence:running?'模拟进程的 cwd 与正式目录匹配':'模拟检查未发现该项目的服务进程'}]};
}
export function remoteService(p,s,env){
 const r=s.servers[env];
 const production={flow:'https://flowops.fanqie-keji.com/',quiz:'https://quiz.mstts.com/'};
 const url=s.runtimeUrls?.[env]||(env==='正式环境'?production[p.id]:null);
 return {environment:env,connection_state:r.state,services:[{id:'web',access_url:url||null,state:r.state==='可达'?'运行中':'未知',port:r.state==='可达'?443:null,release_path:r.state==='可达'?'/srv/web/current':null,observed_version:r.state==='可达'?r.version:null,version_source:'模拟服务 /version',checked_at:r.checked}]};
}
export const sources=[
 {id:'worktree',kind:'已有工作树',name:branch},
 {id:'stash',kind:'stash',name:'stash@{0} · 81bc923'},
 {id:'copy',kind:'普通副本',name:'历史源码快照'}
];
export const changes=[
 {id:'C1',source:'worktree',layer:'已提交',path:'src/api/sync.ts',oid:'f21ab91',text:'修复空批次重复同步',proof:'skipEmpty(batch)'},
 {id:'C2',source:'worktree',layer:'已提交',path:'src/shared/retry.ts',oid:'b62fe19',text:'重试次数设置上限',proof:'limitRetries(3)'},
 {id:'W1',source:'worktree',layer:'未暂存',path:'src/api/report.ts',text:'校正日报日期边界',proof:'reportDay(localTime)'},
 {id:'U1',source:'worktree',layer:'未跟踪',path:'tests/report.spec.ts',text:'跨日对账回归测试',proof:'expect(day).toEqual(localDay)'},
 {id:'S1',source:'stash',layer:'已暂存的暂存栈内容',path:'src/api/query.ts',text:'查询增加时间范围',proof:'range: [from, to]'},
 {id:'F1',source:'copy',layer:'普通副本',path:'assets/status.png',text:'独有二进制图标',proof:'blob:89a44a0'}
];
export const dispositions={pending:'未核对',merged:'已合入',kept:'原处保留',archived:'已归档',discarded:'明确舍弃'};
export const methods={pending:'待决定',merged:'合入目标',kept:'原处保留',archived:'归档',discarded:'明确舍弃'};
export function initialState(p){
 const created=new Date().toISOString();
 return {root:p.path,created,cleaned:[],cleanupPlan:null,cleanResult:null,localVersion:HEAD,localRunning:true,
  servers:Object.fromEntries(['测试环境','正式环境'].map(e=>[e,{state:'可达',version:OLD,checked:created}])),
  builds:[{id:'build-001',name:p.id+'-web.zip',version:HEAD,digest:'demo:pkg-001',bytes:24*MIB}],
  releases:[],deployments:[],merge:{phase:'idle',head:HEAD,retired:false,ledger:[],sourceFiles:Object.fromEntries(changes.map(i=>[i.id,i.proof])),targetFiles:{},archive:{},decisions:{},receipts:{},sourceRev:1,conflicts:[],unread:[],report:null},tasks:[],pending:null};
}
export function formatBytes(value){
 if(value===null||value===undefined)return '未知';
 return Math.abs(value)>=1024*MIB?(value/(1024*MIB)).toFixed(2)+' GiB':(value/MIB).toLocaleString('zh-CN',{maximumFractionDigits:1})+' MiB';
}

