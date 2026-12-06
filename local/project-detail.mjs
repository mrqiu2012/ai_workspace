import path from 'node:path';
import {lstat,readdir,realpath} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {packages,documentedPlan,inside,exec,env,executable} from './launch-plan.mjs';
import {discoverReleases,publishRelease} from './release-agent.mjs';
import {inspect} from './discovery.mjs';
import {inspectTarget,removeTarget} from './cleanup-target.mjs';
import {analyzeCleanup} from './cleanup-agent.mjs';
import {serverAddresses} from './server-addresses.mjs';
import {localizeDescriptions} from './chinese-descriptions.mjs';

const stamp=()=>new Date().toISOString();
function git(cwd,...args){
  const options={...env,LC_ALL:'C',GIT_TERMINAL_PROMPT:'0'};
  // Bind Git to the selected project even when the launcher inherited Git routing variables.
  for(const key of ['GIT_DIR','GIT_COMMON_DIR','GIT_WORK_TREE','GIT_INDEX_FILE','GIT_OBJECT_DIRECTORY','GIT_ALTERNATE_OBJECT_DIRECTORIES','GIT_NAMESPACE'])delete options[key];
  return exec('git',['--no-optional-locks','-C',cwd,...args],{env:options,maxBuffer:8*1024*1024,timeout:30000}).then(r=>r.stdout);
}
export async function disk(root,scope='.'){
  const dir=await inside(root,scope);
  const names=await readdir(dir,{withFileTypes:true});
  const rows=names.map(n=>({name:n.name,path:path.relative(root,path.join(dir,n.name)),directory:n.isDirectory(),bytes:null}));
  let total=null,partial=false;
  // du does not follow symlinks. Use paths solely as operands; never interpolate filenames into a shell.
  if(process.platform!=='win32'){
    let output;
    try{output=(await exec('du',['-k','-d','1','.'],{cwd:dir,timeout:90000,maxBuffer:16*1024*1024})).stdout}catch(e){output=e.stdout||'';partial=true}
    const map=new Map(rows.map(r=>['./'+r.name,r]));
    for(const line of output.split('\n')){
      const m=line.match(/^(\d+)\s+(.+)$/);if(!m)continue;
      if(m[2]==='.')total=Number(m[1])*1024;
      else if(map.has(m[2]))map.get(m[2]).bytes=Number(m[1])*1024;
    }
    for(const r of rows.filter(r=>!r.directory && r.bytes===null)){
      try{const st=await lstat(path.join(dir,r.name));r.bytes=st.blocks*512}catch{partial=true}
    }
  }else{
    async function size(file){const s=await lstat(file);if(!s.isDirectory())return s.size;let sum=0;for(const n of await readdir(file))sum+=await size(path.join(file,n));return sum}
    total=0;for(const r of rows){try{r.bytes=await size(path.join(root,r.path));total+=r.bytes}catch{partial=true}}
  }
  return {scope,total,partial:partial||rows.some(r=>r.bytes===null),rows:rows.sort((a,b)=>(b.bytes||0)-(a.bytes||0)),at:stamp()};
}
export async function gitInfo(root){
  let top;
  try{top=await git(root,'rev-parse','--show-toplevel')}catch(e){
    if(e.code==='ENOENT')return {available:false,reason:'本机未安装 Git'};
    if(!/not a git repository/i.test(e.stderr||''))return {available:false,reason:'Git 无法读取此工作区'};
    // Git may report "not a repository" for damaged metadata or a broken worktree link.
    for(let dir=root;;dir=path.dirname(dir)){
      try{
        await lstat(path.join(dir,'.git'));
        return {available:false,reason:'已有 Git 元数据，请先检查仓库状态'};
      }catch(error){if(error.code!=='ENOENT')return {available:false,reason:'无法检查 Git 目录权限'}}
      if(dir===path.dirname(dir)||env.GIT_CEILING_DIRECTORIES?.split(path.delimiter).includes(path.dirname(dir)))break;
    }
    return {available:false,canInit:true,reason:'当前项目尚未建立 Git 仓库'};
  }
  if(await realpath(top.trim())!==root)return {available:false,reason:'项目位于上级仓库中，整理请进入仓库根目录'};
  const [head,branch,refs,trees,stash]=await Promise.all([git(root,'rev-parse','--verify','HEAD').then(s=>s.trim()).catch(()=>''),git(root,'branch','--show-current').then(s=>s.trim()),git(root,'for-each-ref','--format=%(refname)%09%(objectname)','refs/heads','refs/remotes'),git(root,'worktree','list','--porcelain','-z'),git(root,'stash','list','--format=%gd%x09%H')]);
  const branches=refs.trim().split('\n').filter(Boolean).map(line=>{const [ref,oid]=line.split('\t');return {ref,oid,name:ref.replace(/^refs\/(heads|remotes)\//,'')}});
  const worktrees=[];
  for(const block of trees.split('\0\0').filter(Boolean)){
    const attrs=block.split('\0'),dir=attrs[0].slice(9),label=attrs.find(s=>s.startsWith('branch '))?.slice(18)||'分离 HEAD';
    let changes=[],error='';
    try{const raw=await git(dir,'status','--porcelain=v1','-z','--untracked-files=all','--ignore-submodules=none');changes=raw.split('\0').filter(Boolean)}catch{error='工作树无法完整读取'}
    worktrees.push({path:dir,branch:label,changes,error,locked:attrs.some(s=>s.startsWith('locked'))});
  }
  return {available:true,head,branch,branches,worktrees,stashes:stash.trim().split('\n').filter(Boolean).map(s=>s.split('\t')[0])};
}
export async function initRepository(root){
  if(await realpath(root)!==root)throw Error('项目路径已变化，请重新扫描');
  const before=await gitInfo(root);
  if(before.available)return before;
  if(!before.canInit)throw Error(before.reason);
  try{await git(root,'init','--quiet')}catch{throw Error('未能初始化 Git 仓库，请检查项目目录的写入权限')}
  const after=await gitInfo(root);
  if(!after.available)throw Error('已执行初始化，但未能读取 Git 状态，请重新扫描');
  return after;
}
export async function delivery(root){
  const [main]=await packages(root),scripts=main?.pkg.scripts||{};
  const defs=[['build','打包构建'],['package','生成安装包'],['package:local','生成本机安装包'],['deploy','部署服务端'],['deploy:server','部署服务端'],['deploy:production','部署正式环境'],['publish:client','发布客户端更新'],['release:client','发布客户端更新']];
  const ops=defs.filter(([key])=>Object.hasOwn(scripts,key)).map(([key,label])=>({key,label,command:scripts[key]}));
  const deployFiles=(await readdir(path.join(root,'deploy')).catch(()=>[])).filter(n=>/\.(service|conf|ya?ml|sh)$/i.test(n));
  const server=await serverAddresses(root,deployFiles);
  return {ops,deployFiles,server};
}
export async function details(p,cached){
  if(await realpath(p.path)!==p.path)throw Error('项目目录已移动，请重新发现项目');
  if(p.type==='自媒体'){
    const {discover}=await import('./discovery.mjs');
    const res=await discover(p.coverRoots||[p.path],path.join(p.path,'.workbench-no-codex'));
    const issue=res.projects.find(x=>x.id===p.id);
    if(!issue)throw Error('本期制作材料或归属已变化，请返回首页重新扫描');
    return {project:{...p,...issue,coverUrl:p.coverUrl,sources:p.sources},at:stamp()};
  }
  if(cached){
    const {identity}=await inspect(p.path,undefined,p);
    if(!identity)throw Error('未能重新确认项目资料');
    const project={...cached.project,...identity};
    await localizeDescriptions([project]);
    return {...cached,project};
  }
  const [info,usage,gitState,release]=await Promise.all([inspect(p.path,undefined,p),disk(p.path),gitInfo(p.path).catch(()=>({available:false,reason:'Git 信息读取失败'})),delivery(p.path)]);
  if(!info.identity)throw Error('未能重新确认项目说明和目录，请返回首页重新扫描');
  const items=await packages(p.path);
  const next=items.some(item=>/^next dev(?:\s|$)/.test(item.pkg.scripts?.dev||''));
  const adapter=info.adapter||(next?'next':null);
  const documented=adapter?null:await documentedPlan(p.path);
  const project={...p,...info.identity,adapter,launchLabel:documented?.[0]?.label,reason:info.reason};
  await localizeDescriptions([project]);
  return {project,disk:usage,git:gitState,delivery:release,at:stamp()};
}
const plans=new Map();
function remember(root,kind,data){
  for(const [id,p] of plans)if(p.expires<Date.now())plans.delete(id);
  const id=randomUUID();plans.set(id,{root,kind,data,expires:Date.now()+900000});return id;
}
export function cleanupPlanExpiry(root,id){
  const plan=plans.get(id);
  return plan?.root===root&&plan.kind==='clean'&&plan.expires>Date.now()?plan.expires:null;
}
function consume(root,kind,id){
  const p=plans.get(id);
  if(!p||p.root!==root||p.kind!==kind||p.expires<Date.now())throw Error('方案已失效，请重新检测');
  plans.delete(id);return p.data;
}
export async function prepareRelease(root){
  const {summary,targets}=await discoverReleases(root);
  return {summary,targets:targets.map(target=>({...target,id:remember(root,'release',target)}))};
}
export async function confirmRelease(root,id){
  const target=consume(root,'release',id);
  let receipt;
  try{receipt=await publishRelease(root,target)}
  catch(e){receipt={outcome:'待核验',brief:'尚未取得目标端回执',verification:e.message}}
  return {...receipt,key:target.label,at:stamp(),destination:target.destination};
}
function safeScope(scope){
  return !scope.split(/[\\/]/).some(n=>['.git','node_modules','vendor'].includes(n));
}
const cacheName=name=>['.DS_Store','.eslintcache'].includes(name);
export async function cleanPlan(root,scope='.',analyze=analyzeCleanup){
  const dir=await inside(root,scope);
  scope=path.relative(root,dir)||'.';
  const usage=await disk(root,scope);
  const sample=rows=>rows.filter((r,i)=>i<24||cacheName(r.name));
  const candidates=sample(usage.rows);
  const pending=candidates.filter(r=>r.directory);
  let expanded=0,partial=usage.partial;
  while(pending.length&&expanded<6){
    pending.sort((a,b)=>(b.bytes||0)-(a.bytes||0));
    const row=pending.shift();
    if(row.bytes<16*1024*1024||!safeScope(row.path)||/^(?:pg|pgdata|postgres|databases?)$/i.test(row.name))continue;
    const relative=path.relative(dir,path.join(root,row.path));
    if(relative.split(path.sep).length>2)continue;
    expanded++;
    try{
      const nested=await disk(root,row.path);
      partial||=nested.partial;
      const children=sample(nested.rows);
      candidates.push(...children);
      pending.push(...children.filter(r=>r.directory));
    }catch{partial=true}
  }
  const report=await analyze(dir,scope,candidates,root);
  const rows=[],seen=new Set(),proofs=new Map();
  for(const item of report.items.slice(0,24)){
    if(!Number.isInteger(item.id)||!candidates[item.id]||!['清理','保留','复核'].includes(item.advice)||typeof item.reason!=='string'||!item.reason.trim())continue;
    let r=candidates[item.id];
    if(item.relativePath!=null){
      const sub=item.relativePath;
      if(!r.directory||typeof sub!=='string'||!sub||path.isAbsolute(sub)||sub.split(/[\\/]/).some(part=>!part||part==='.'||part==='..'))continue;
      const file=path.resolve(root,r.path,sub);
      if(!file.startsWith(path.join(root,r.path)+path.sep)||await realpath(file).catch(()=>null)!==file)continue;
      const info=await lstat(file).catch(()=>null);
      if(!info||(!info.isDirectory()&&!info.isFile()))continue;
      const rel=path.relative(root,file);
      r={path:rel,name:path.basename(file),directory:info.isDirectory(),bytes:info.isDirectory()?(await disk(root,rel)).total:(info.blocks==null?info.size:info.blocks*512)};
    }
    if(seen.has(r.path))continue;
    seen.add(r.path);
    let advice=item.advice, reason=item.reason.slice(0,800);
    if(advice==='清理'){
      try{
        if(!cacheName(r.name)&&!item.recovery?.trim())throw Error('尚未核实恢复方式');
        const proof=await inspectTarget(root,r.path,git);
        proofs.set(r.path,proof.entries);
        r={...r,bytes:proof.bytes};
      }catch(e){advice='复核';reason=e.code?'无法核实目标（'+e.code+'）':e.message}
    }
    rows.push({path:r.path,bytes:r.bytes,clean:advice==='清理',advice,reason});
  }
  // Never include a retained descendant in a parent deletion, or count nested clean items twice.
  for(const row of rows.filter(r=>r.clean).sort((a,b)=>b.path.length-a.path.length)){
    if(rows.some(child=>child.path.startsWith(row.path+path.sep)&&!child.clean)){
      Object.assign(row,{advice:'复核',clean:false,reason:'目录中包含需要保留或复核的项目'});
    }
  }
  const selected=rows.filter(r=>r.clean);
  for(let i=rows.length-1;i>=0;i--){
    if(rows[i].clean&&selected.some(parent=>rows[i].path.startsWith(parent.path+path.sep)))rows.splice(i,1);
  }
  if(candidates.length&&!rows.length)throw Error('Codex 返回的路径未通过核对，请重新检测。');
  const priority=r=>r.clean?0:r.advice==='复核'?1:2;
  rows.sort((a,b)=>priority(a)-priority(b));
  const id=rows.some(r=>r.clean)?remember(root,'clean',{scope,rows,proofs}):null;
  return {scope,rows,id,expires:cleanupPlanExpiry(root,id),agent:'本机 Codex',at:report.at,prompt:report.prompt,reason:'已核对 '+rows.length+' 项建议，测量范围含 '+expanded+' 个展开的子目录。'+(partial?'部分路径占用未能完整测量。':'')};
}
export async function clean(root,id){
  const {rows,scope,proofs}=consume(root,'clean',id);
  const before=await disk(root,scope);
  const done=[],skipped=[];
  for(const row of rows.filter(r=>r.clean)){
    try{
      await removeTarget(root,row,proofs.get(row.path),git);
      done.push(row);
    }catch(e){skipped.push({path:row.path,reason:e.code?'执行时无法访问（'+e.code+'）':e.message})}
  }
  const usage=await disk(root,scope);
  return {done,skipped,usage,reduced:before.partial||usage.partial?null:before.total-usage.total};
}
export async function review(root,apply=false){
  const info=await gitInfo(root),pending=[],integrated=[],eligible=[];
  if(!info.available||!info.head||!info.branch)throw Error(info.reason||'需要有提交且已检出目标分支');
  const main=info.worktrees.find(t=>t.path===root);
  for(const tree of info.worktrees){
    if(tree.error||tree.changes.length||tree.branch==='分离 HEAD')pending.push({source:tree.path,files:tree.changes,reason:tree.error||'存在工作文件或分离的提交',suggestion:'在对应工作树确认文件归属并提交，再继续核对'});
  }
  for(const stash of info.stashes)pending.push({source:stash,files:(await git(root,'stash','show','--name-only','--include-untracked',stash)).trim().split('\n').filter(Boolean),reason:'暂存的改动尚未逐项核对',suggestion:'在原项目确认这些改动的去向，然后重新核对'});
  for(const remote of info.branches.filter(b=>b.ref.startsWith('refs/remotes/'))){
    if(info.branches.some(b=>b.ref.startsWith('refs/heads/')&&b.oid===remote.oid)||await ancestor(root,remote.oid,info.head))continue;
    pending.push({source:remote.name,files:(await git(root,'diff','--name-only',info.head,remote.oid)).trim().split('\n').filter(Boolean),reason:'远程跟踪分支含本地未覆盖的提交',suggestion:'在 Codex 确认远程改动的归属，再继续核对'});
  }
  for(const b of info.branches.filter(b=>b.ref.startsWith('refs/heads/')&&b.name!==info.branch)){
    if(await ancestor(root,b.oid,info.head)){integrated.push(b.name);continue}
    const files=(await git(root,'diff','--name-only',info.head+'...'+b.oid)).trim().split('\n').filter(Boolean);
    const ff=await ancestor(root,info.head,b.oid);
    eligible.push({...b,ff,files});
  }
  if(apply && !pending.length && main && eligible.length===1 && eligible[0].ff){
    const b=eligible[0];
    if((await git(root,'rev-parse','HEAD')).trim()!==info.head||(await git(root,'branch','--show-current')).trim()!==info.branch)throw Error('目标分支已变化，请重新核对');
    await git(root,'merge','--ff-only',b.oid);
    const next=await review(root);return {...next,merged:b.name};
  }
  for(const b of eligible)pending.push({source:b.name,files:b.files,reason:b.ff?'目标尚未包含这个分支的提交':'分支历史已分叉',suggestion:b.ff?'处理工作树及其他来源后继续核对':'在 Codex 确认分叉代码的合并方式后继续核对'});
  const removable=[],retained=[];
  if(!pending.length)for(const name of integrated){
    const tree=info.worktrees.find(t=>t.branch===name);
    let reason='';
    if(['main','master','develop','development','release','production'].includes(name))reason='保留长期分支';
    else if(tree?.locked)reason='工作树已锁定';
    else if(tree && (await git(tree.path,'ls-files','--others','--ignored','--exclude-standard','--directory').catch(()=>'无法完整读取')))reason='工作树中存在忽略文件或未能完整读取';
    if(reason){retained.push({name,reason});continue}
    removable.push({name,tree:tree?.path||null,oid:info.branches.find(b=>b.ref==='refs/heads/'+name).oid});
  }
  return {target:info.branch,head:info.head,pending,integrated,retained,removable,id:removable.length?remember(root,'git',{items:removable,head:info.head,branch:info.branch}):null};
}
async function ancestor(root,a,b){try{await git(root,'merge-base','--is-ancestor',a,b);return true}catch(e){if(e.code===1)return false;throw e}}
export async function prune(root,id){
  const plan=consume(root,'git',id),out=[];
  for(const item of plan.items){
    const fresh=await review(root);
    if(fresh.head!==plan.head||fresh.target!==plan.branch||!fresh.removable.some(r=>r.name===item.name&&r.oid===item.oid&&r.tree===item.tree)){out.push(item.name+'：状态变化，已保留');continue}
    try{if(item.tree)await git(root,'worktree','remove',item.tree);await git(root,'branch','-d','--',item.name);out.push(item.name+'：已清理')}catch{out.push(item.name+'：未完成清理，请查看工作树')}
  }
  return out;
}
export async function deliver(root,key){
  const d=await delivery(root);
  if(!d.ops.some(op=>op.key===key))throw Error('交付脚本已变化，请重新扫描');
  const pkg=(await packages(root))[0].pkg;
  const manager=pkg.packageManager?.split('@')[0] || ((await readdir(root)).includes('pnpm-lock.yaml')?'pnpm':(await readdir(root)).includes('yarn.lock')?'yarn':'npm');
  if(!['npm','pnpm','yarn'].includes(manager))throw Error('尚未接入该项目的包管理器');
  let stdout;
  try{({stdout}=await exec(await executable(manager),['run',key],{cwd:root,env,timeout:600000,maxBuffer:8*1024*1024}))}
  catch(e){throw Error(e.message?.startsWith('找不到')?e.message:'交付脚本执行失败，退出码 '+(e.code??'未知'))}
  if(key.startsWith('deploy')){
    const marker=stdout.split(/\r?\n/).findLast(line=>line.startsWith('WORKBENCH_DEPLOY_RESULT='));
    if(marker){
      let proof;
      try{proof=JSON.parse(marker.slice('WORKBENCH_DEPLOY_RESULT='.length))}catch{}
      const trusted=d.server?.addresses.find(s=>s.url===proof?.url);
      if(trusted&&typeof proof.version==='string'&&/^[a-zA-Z0-9._-]{6,100}$/.test(proof.version)){
        try{
          const response=await fetch(trusted.url,{redirect:'error',signal:AbortSignal.timeout(12000)});
          const page=response.ok?await response.text():'';
          if(page.includes(proof.version)||page.includes('<!--'+proof.version.replaceAll('-','_')+'-->'))
            return {key,at:stamp(),url:trusted.url,version:proof.version,outcome:'已部署到服务器',verification:'正式入口已返回本次构建 '+proof.version};
        }catch{}
        return {key,at:stamp(),url:trusted.url,outcome:'部署脚本已完成',verification:'尚未从正式入口核实本次构建 '+proof.version};
      }
    }
  }
  return {key,at:stamp(),outcome:'项目脚本执行成功',verification:key.includes('deploy')||key.includes('publish')?'目标版本需在发布渠道核验':'已核验命令退出码为 0'};
}
