import React,{useCallback,useEffect,useRef,useState} from 'react';
import {Btn,Icon,Panel,Row,ServiceLink,Tabs} from './shared';
import {OverviewCommit} from './OverviewCommit';
import {api,ProjectIcon,MediaIssue} from './localShared';

const sections={overview:'概览',disk:'目录与磁盘',git:'Git 工作区',runtime:'运行信息',delivery:'版本交付'};
const size=n=>n==null?'未测得':n>=1073741824?(n/1073741824).toFixed(2)+' GiB':n>=1048576?(n/1048576).toFixed(1)+' MiB':Math.round(n/1024)+' KiB';
const when=s=>new Date(s).toLocaleTimeString('zh-CN');
function useOperation(){
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  const lock=useRef(false);
  async function run(fn){if(lock.current)return;lock.current=true;setBusy(true);setError('');try{await fn()}catch(e){setError(e.message)}finally{lock.current=false;setBusy(false)}}
  return {busy,error,run};
}
function Disk({data,call,onChange}){
  const [tree,T]=useState(data),[root,R]=useState(data),[operation,setOperation]=useState('browse'),[plan,P]=useState(null),[result,Q]=useState(null);
  const {busy,error,run}=useOperation();
  const scope=tree.scope;
  async function select(nextScope){
    setOperation('browse');
    const usage=nextScope===root.scope?root:await call('disk',{scope:nextScope});
    T(usage);P(null);Q(null);
  }
  async function detect(){
    setOperation('detect');
    const advice=await call('clean-plan',{scope});
    P(advice);Q(null);
  }
  async function confirm(){setOperation('clean');const res=await call('clean',{id:plan.id});P(null);const usage=await call('disk',{scope});const all=scope==='.'?usage:await call('disk',{scope:'.'});T(usage);R(all);onChange(all);Q({...res,reduced:tree.partial||usage.partial||tree.total==null||usage.total==null?null:tree.total-usage.total})}
  return <div className="local-panels"><Panel title="目录树与磁盘占用"><Row label="项目总占用">{size(root.total)}</Row><div className="local-controls"><Btn disabled={busy} onClick={()=>run(()=>select('.'))}>项目根目录</Btn>{tree.scope!=='.'&&<Btn disabled={busy} onClick={()=>run(()=>select(tree.scope.replace(/[\\/][^\\/]+$/,'')===tree.scope?'.':tree.scope.replace(/[\\/][^\\/]+$/,'')))}>上一级</Btn>}</div>
    <Row label="当前目录">{tree.scope} · {size(tree.total)}</Row>{busy&&operation==='browse'&&<p role="status">正在读取目录占用…</p>}{error&&operation==='browse'&&<p role="alert">{error}</p>}{tree.partial&&<p>部分文件无法统计</p>}
    <div className="local-scroll">{tree.rows.map(n=><div className="local-dir" key={n.path}>{n.directory?<button disabled={busy} onClick={()=>run(()=>select(n.path))}><Icon name="folder"/>{n.name}</button>:<span>{n.name}</span>}<span>{size(n.bytes)}</span></div>)}</div></Panel>
    <Panel title="清理空间"><Row label="检测范围">{scope==='.'?'整个项目':scope}</Row>{!plan&&!result&&<Btn disabled={busy} onClick={()=>run(detect)}>检测清理建议</Btn>}{plan&&<><p>{plan.reason}</p>{plan.rows.map(r=><Row key={r.path} label={r.path}>{r.advice} · {size(r.bytes)}<br/>{r.reason}</Row>)}<details><summary>{plan.agent} 调用记录 · {when(plan.at)}</summary><p>只读分析 · {plan.scope}</p><pre>{plan.prompt}</pre><pre>{JSON.stringify(plan.rows.map(({path,advice,reason,bytes})=>({path,advice,reason,bytes})),null,2)}</pre></details>{plan.id?<Btn kind="primary" disabled={busy} onClick={()=>run(confirm)}>确认清理 {size(plan.rows.filter(r=>r.clean).reduce((n,r)=>n+r.bytes,0))}</Btn>:<p>本次没有可直接清理的文件。</p>}</>}
    {result&&<><Row label="实测目录占用减少">{size(result.reduced)}</Row><Row label="已清理">{result.done.length} 项</Row>{result.skipped.map(r=><Row key={r.path} label={r.path}>{r.reason}</Row>)}<Btn disabled={busy} onClick={()=>run(detect)}>重新检测</Btn></>}{busy&&operation!=='browse'&&<p role="status">{operation==='clean'?'正在复查文件并清理…':'正在请求本机 Codex 分析清理建议…'}</p>}{error&&operation!=='browse'&&<p role="alert">{error}</p>}</Panel></div>;
}
function Git({data,call,onChange}){
  const [g,G]=useState(data),[audit,A]=useState(null),[removed,D]=useState(null);
  const {busy,error,run}=useOperation();
  async function initialize(){const value=await call('git-init');G(value);onChange(value)}
  async function check(){const value=await call('review');A(value);D(null);G(value.git);onChange(value.git)}
  return <div className="local-panels"><Panel title="分支与工作树" action={g.canInit&&<Btn kind="primary" disabled={busy} onClick={()=>run(initialize)}>{busy?'创建中…':'新建 Git 仓库'}</Btn>}>{g.available?<><Row label="当前分支">{g.branch||'分离 HEAD'} · {g.head.slice(0,8)||'暂无提交'}</Row><details open><summary>分支 · {g.branches.length}</summary>{g.branches.map(b=><Row key={b.ref} label={b.name}>{b.oid.slice(0,8)}</Row>)}</details><details open><summary>工作树 · {g.worktrees.length}</summary>{g.worktrees.map(t=><Row key={t.path} label={t.branch}>{t.path}<br/>{t.error||('工作区变更 '+t.changes.length+' 项')}</Row>)}</details></>:<p>{g.reason}</p>}{!g.available&&error&&<p role="alert">{error}</p>}</Panel>
    <Panel title="整理与合并代码" action={g.available&&g.head&&<Btn kind="primary" disabled={busy} onClick={()=>run(check)}>{busy?'核对中…':audit?'继续核对':'开始'}</Btn>}>{!audit?<p>{g.available?(g.head?'核对本地分支、工作树及暂存记录，可快进且工作区干净时自动合并。':<>已建立本地仓库。<button className="aw-service-link" onClick={()=>{location.hash=location.hash.replace(/\/git$/,'')}}>去概览创建首次提交</button></>):'没有可整理的本地仓库。'}</p>:<><Row label="目标分支">{audit.target} · {audit.head.slice(0,8)}</Row>{audit.merged&&<Row label="本次已合并">{audit.merged}</Row>}<Row label="已被目标包含的分支">{audit.integrated.join('、')||'无'}</Row><h3>尚未核对 · {audit.pending.length} 项来源</h3>{audit.pending.map((r,i)=><details key={i}><summary>{r.source} · {r.reason}</summary><p>{r.suggestion}</p><pre>{r.files.join('\n')||'尚未取得文件明细'}</pre></details>)}{audit.retained?.map(r=><Row key={r.name} label={r.name}>{r.reason}</Row>)}{audit.removable.length>0&&<><p>以下分支的提交已包含在目标中，对应工作树已核验干净。</p>{audit.removable.map(r=><Row key={r.name} label={r.name}>{r.tree||'无工作树'}</Row>)}<Btn disabled={busy} onClick={()=>run(async()=>{const res=await call('prune',{id:audit.id});D(res.out);G(res.git);onChange(res.git);A(null)})}>确认清理已核对的来源</Btn></>}</>}{removed?.map(s=><p key={s}>{s}</p>)}{g.available&&error&&<p role="alert">{error}</p>}</Panel></div>;
}
function Delivery({data,call,onChange}){
  const [result,R]=useState(null);const {busy,error,run}=useOperation();
  return <div className="local-panels">{data.ops.map(op=><Panel key={op.key} title={op.label}><Row label="项目脚本">{op.key}</Row><Row label="执行内容">{op.command}</Row><Btn disabled={busy} onClick={()=>run(async()=>{R(null);const receipt=await call('deliver',{key:op.key});R(receipt);onChange({...data,history:[receipt,...data.history].slice(0,10)})})}>{op.label}</Btn>{result?.key===op.key&&<p>{result.outcome} · {result.verification}</p>}</Panel>)}{!data.ops.length&&<Panel title="交付入口"><p>此项目尚未识别到可执行的交付脚本。</p></Panel>}{data.deployFiles.length>0&&<Panel title="部署配置">{data.deployFiles.map(f=><Row key={f} label="配置文件">{'deploy/'+f}</Row>)}{!data.ops.some(o=>o.key==='deploy')&&<p>已找到部署配置，项目尚未声明一键部署脚本。</p>}</Panel>}{busy&&<p role="status">正在执行交付脚本…</p>}{error&&<p role="alert">{error}</p>}</div>;
}
function Runtime({call,server,detect,detection,detector}){
  const [service,V]=useState(null),[remote,setRemote]=useState(null);
  const remoteOp=useOperation();
  const {busy,error,run}=useOperation();const [network,E]=useState('');
  useEffect(()=>{let live=true;async function read(){try{const v=await call('runtime',null);if(live){V(v);E('')}}catch(e){if(live)E(e.message)}}if(!busy)read();const timer=!busy&&setInterval(read,3000);return()=>{live=false;clearInterval(timer)}},[call,busy]);
  const active=service?.status==='运行中',pending=['启动中','停止中'].includes(service?.status);
  return <><Panel title="本地服务" action={<Btn kind="primary" disabled={busy||pending} onClick={()=>run(async()=>{V(await call(active?'stop':'start'))})}>{busy?(active?'正在停止…':'正在分析并启动…'):active?'停止':'运行'}</Btn>}><Row label="服务状态">{busy&&!active?'Agent 正在查找入口并启动':service?.status||'检查中…'}</Row>
    {service?.url&&<Row label="访问地址"><ServiceLink label="本地服务" url={service.url}/></Row>}{service?.history?.[0]&&<Row label="最近核验">{service.history[0].reason||service.history[0].outcome}</Row>}{(error||network)&&<p role="alert">{error||network}</p>}
    {service?.history?.length>0&&<details><summary>启动与停止记录</summary>{service.history.map(h=><section key={h.id}><p>{when(h.at)} · {h.prompt}</p><pre>{JSON.stringify(h,null,2)}</pre></section>)}</details>}</Panel>
    <Panel title="服务器服务" action={<Btn disabled={detector.busy} onClick={detect}>{detector.busy?'检测中…':'检测'}</Btn>}>
      {server?(server.addresses||[server]).map(s=><Row key={s.url} label={s.label||'访问地址'}><ServiceLink url={s.url} label={s.label||'服务器'}/><small className="endpoint-source">{s.source}{s.line?' · 第 '+s.line+' 行':''}</small></Row>):!detector.busy&&!detection&&<p>尚未发现服务器地址。</p>}
      {detector.busy?<p role="status">本机 Agent 正在查找项目中的部署地址…</p>:detection&&<p role="status">{when(detection.at)} · {detection.addresses.length?'Agent 已核对 '+detection.addresses.length+' 个地址':'Agent 未找到有文件依据的服务器地址'}</p>}
      {server&&<Row label={server.addresses?.length>1?'主入口访问状态':'访问状态'}><span>{remote?remote.status+' · '+when(remote.at):'尚未在线核验'} </span><button className="aw-service-link" disabled={remoteOp.busy||detector.busy} onClick={()=>remoteOp.run(async()=>setRemote(await call('remote')))}>{remoteOp.busy?'检查中…':'检查连接'}</button></Row>}
      {(detector.error||remoteOp.error)&&<p role="alert">{detector.error||remoteOp.error}</p>}
    </Panel></>;
}
export function LocalProject({project,section,revision}){
  const [snapshot,update]=useState(null),[error,E]=useState(''),[attempt,again]=useState(0);
  const call=useCallback((action,args={})=>api('projects/'+project.id+'/'+action,args===null?'GET':'POST',args),[project.id]);
  useEffect(()=>{let live=true;update(null);E('');call('details').then(value=>{if(live)update(value)},e=>{if(live)E(e.message)});return()=>{live=false}},[call,revision,attempt]);
  const detector=useOperation();
  const detect=()=>detector.run(async()=>{
    const value=await call('detect-address');
    update(previous=>previous?{...previous,detection:value.detection,delivery:{...previous.delivery,server:value.server}}:previous);
  });
  const p=snapshot?.project||project;
  if(snapshot&&p.type==='自媒体')return <MediaIssue project={p}/>;
  const tab=sections[section]||'概览';
  const go=label=>{const key=Object.keys(sections).find(k=>sections[k]===label);location.hash='/'+p.id+(key==='overview'?'':'/'+key)};
  return <main className="detail local-detail"><nav className="crumb"><a href="#/">项目</a><Icon name="caret-right" size={13}/>{p.name}</nav><div className="detailhead"><ProjectIcon project={p}/><h1>{p.name}</h1></div>
    {p.type!=='自媒体'&&<Tabs items={Object.values(sections)} value={tab} label={p.type+'工作台'} onChange={go}/>}
    {!snapshot?<Panel title="项目详情">{error?<><p role="alert">{error}</p><Btn onClick={()=>again(n=>n+1)}>重新扫描此项目</Btn></>:<p role="status">本机 Agent 正在扫描当前项目…</p>}</Panel>:<>
    {tab==='概览'&&<div className="local-panels"><Panel title="项目概览"><p>{p.description}</p><Row label="说明来源">{p.descriptionSource}</Row><Row label="项目目录">{p.path}</Row><Row label="运行入口">{({next:'Next.js 网页',vite:'Vite 网页',static:'静态网站'})[p.adapter]||p.launchLabel||'运行时由 Agent 分析'}</Row></Panel><Panel title="工作区"><Row label="目录占用">{size(snapshot.disk.total)}</Row><Row label="Git 分支">{snapshot.git.branch||snapshot.git.reason||'暂无分支'}</Row><OverviewCommit git={snapshot.git} call={call} refresh={async()=>{const latest=await call('details');update(latest)}}/><Row label="版本交付">{snapshot.delivery.ops.map(o=>o.label).join('、')||'暂无交付脚本'}</Row>{snapshot.delivery.history?.[0]&&<Row label="最近交付">{snapshot.delivery.history[0].key} · {snapshot.delivery.history[0].outcome}</Row>}</Panel><Runtime call={call} server={snapshot.delivery.server} detection={snapshot.detection} detector={detector} detect={detect}/></div>}
    {tab==='运行信息'&&<div className="local-panels"><Runtime call={call} server={snapshot.delivery.server} detection={snapshot.detection} detector={detector} detect={detect}/></div>}
    <div hidden={tab!=='目录与磁盘'}><Disk data={snapshot.disk} call={call} onChange={disk=>update(s=>({...s,disk}))}/></div>
    <div hidden={tab!=='Git 工作区'}><Git key={snapshot.git.head} data={snapshot.git} call={call} onChange={git=>update(s=>({...s,git}))}/></div>
    <div hidden={tab!=='版本交付'}><Delivery data={snapshot.delivery} call={call} onChange={delivery=>update(s=>({...s,delivery}))}/></div>
    <details className="discover-trace"><summary>本次项目扫描 · {when(snapshot.at)}</summary><p>{snapshot.prompt}</p><pre>{JSON.stringify(snapshot,null,2)}</pre></details></>}
    </main>;
}
