import React,{useCallback,useEffect,useRef,useState} from 'react';
import {Btn,Icon,Panel,Row,ServiceLink,Tabs} from './shared';
import {ProjectGoal} from './ProjectGoal';
import {ReleasePanel} from './ReleasePanel';
import {ApplicationActions} from './ApplicationActions';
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
function Disk({data,call,onChange,compact=false,overview=false,openDisk,savedPlan}){
  const [tree,T]=useState(data),[root,R]=useState(data),[operation,setOperation]=useState('browse'),[plan,P]=useState(null),[result,Q]=useState(null);
  const {busy,error,run}=useOperation();
  const scope=tree.scope;
  const latest=plan||(!result&&savedPlan);
  const reusable=latest?.id&&latest.expires>Date.now();
  async function fromOverview(){
    openDisk();
    if(latest?.id&&latest.expires>Date.now()){
      if(scope!==latest.scope)await select(latest.scope);
      P(latest);Q(null);
    }else{
      if(scope!=='.')await select('.');
      await detect('.');
    }
  }
  if(overview)return <Panel title="项目空间" action={<Btn disabled={busy} onClick={()=>run(fromOverview)}>{busy?'处理中…':reusable?'查看清理清单':'检测清理'}</Btn>}>
    <Row label="目录占用">{size(root.total)}{root.partial?'（部分统计）':''}</Row>
    {latest&&<><Row label="上次检测">{new Date(latest.at).toLocaleString('zh-CN')} · {latest.scope==='.'?'整个项目':latest.scope}</Row>
      <Row label="预计可清理">{size(latest.rows.filter(r=>r.clean).reduce((n,r)=>n+r.bytes,0))}</Row></>}
    {result&&<Row label="上次清理减少">{size(result.reduced)}</Row>}
  </Panel>;
  async function select(nextScope){
    setOperation('browse');
    const usage=nextScope===root.scope?root:await call('disk',{scope:nextScope});
    T(usage);P(null);Q(null);
  }
  async function detect(target=scope){
    setOperation('detect');
    const advice=await call('clean-plan',{scope:target});
    P(advice);Q(null);
  }
  async function confirm(){
    setOperation('clean');
    const receipt=await call('clean',{id:plan.id});
    P(null);Q(receipt);T(receipt.usage);
    const all=scope==='.'?receipt.usage:await call('disk',{scope:'.',fresh:true});
    R(all);onChange(all);
  }
  return <div className="local-panels disk-panels"><Panel title="目录树与磁盘占用"><Row label="项目总占用">{size(root.total)}</Row>{(!compact||scope!=='.')&&<div className="local-controls"><Btn disabled={busy} onClick={()=>run(()=>select('.'))}>项目根目录</Btn>{tree.scope!=='.'&&<Btn disabled={busy} onClick={()=>run(()=>select(tree.scope.replace(/[\\/][^\\/]+$/,'')===tree.scope?'.':tree.scope.replace(/[\\/][^\\/]+$/,'')))}>上一级</Btn>}</div>}
    {(!compact||scope!=='.')&&<Row label="当前目录">{tree.scope} · {size(tree.total)}</Row>}{busy&&operation==='browse'&&<p role="status">正在读取目录占用…</p>}{error&&operation==='browse'&&<p role="alert">{error}</p>}{tree.partial&&<p>部分文件无法统计</p>}
    <div className="disk-scroll" role="region" aria-label="目录明细" tabIndex={0}>{compact&&!tree.rows.length&&<p>当前目录为空</p>}{tree.rows.map(n=><div className="local-dir" key={n.path}>{n.directory?<button disabled={busy} onClick={()=>run(()=>select(n.path))}><Icon name="folder"/>{n.name}</button>:<span>{n.name}</span>}<span>{size(n.bytes)}</span></div>)}</div></Panel>
    <Panel title="清理空间">
      <Row label="检测范围">{scope==='.'?'整个项目':scope}</Row>
      {!plan&&!result&&<div className="disk-action"><Btn disabled={busy} onClick={()=>run(detect)}>检测清理建议</Btn></div>}
      {plan&&<p className="cleanup-summary">{plan.reason}</p>}
      {result&&<><Row label="实测目录占用减少">{size(result.reduced)}</Row><Row label="已清理">{result.done.length} 项</Row></>}
      {(plan||result)&&<div className="disk-scroll" role="region" aria-label="清理明细" tabIndex={0}>
        {plan&&<>
          <ul className="cleanup-list">{plan.rows.map(r=><li key={r.path}>
            <div className="cleanup-item-head"><strong>{r.path}</strong><span>{r.advice} · {size(r.bytes)}</span></div>
            <p>{r.reason}</p>
          </li>)}</ul>
          <details><summary>{plan.agent} 调用记录 · {when(plan.at)}</summary><p>只读分析 · {plan.scope}</p><pre>{plan.prompt}</pre><pre>{JSON.stringify(plan.rows.map(({path,advice,reason,bytes})=>({path,advice,reason,bytes})),null,2)}</pre></details>
        </>}
        {result&&<ul className="cleanup-list">{result.done.map(r=><li key={r.path}><div className="cleanup-item-head"><strong>{r.path}</strong><span>已清理</span></div></li>)}{result.skipped.map(r=><li key={r.path}>
          <div className="cleanup-item-head"><strong>{r.path}</strong><span>已跳过</span></div><p>{r.reason}</p>
        </li>)}</ul>}
      </div>}
      {plan&&<div className="disk-action">{plan.id
        ? <Btn kind="primary" disabled={busy} onClick={()=>run(confirm)}>确认清理 {size(plan.rows.filter(r=>r.clean).reduce((n,r)=>n+r.bytes,0))}</Btn>
        : <p>当前范围没有可直接清理的内容。</p>}
        {(!plan.id||error)&&<Btn disabled={busy} onClick={()=>run(detect)}>重新检测</Btn>}
      </div>}
      {result&&<div className="disk-action"><Btn disabled={busy} onClick={()=>run(detect)}>重新检测</Btn></div>}
      {busy&&operation!=='browse'&&<p role="status">{operation==='clean'?'正在复查文件并清理…':'正在请求本机 Codex 分析清理建议…'}</p>}
      {error&&operation!=='browse'&&<p role="alert">{error}</p>}
    </Panel>
  </div>;
}
function Git({data,call,onChange,compact=false}){
  const g=data;
  const [review,A]=useState(null),[removed,D]=useState(null);
  const audit=review?.head===g.head && review?.target===g.branch ? review : null;
  const {busy,error,run}=useOperation();
  async function initialize(){const value=await call('git-init');onChange(value)}
  async function check(){const value=await call('review');A(value);D(null);onChange(value.git)}
  return <div className="local-panels"><Panel title="分支与工作树" action={g.canInit&&<Btn kind="primary" disabled={busy} onClick={()=>run(initialize)}>{busy?'创建中…':'新建 Git 仓库'}</Btn>}>{g.available?<><Row label="当前分支">{g.branch||'分离 HEAD'} · {g.head.slice(0,8)||'暂无提交'}</Row><details open={!compact}><summary>分支 · {g.branches.length}</summary>{g.branches.map(b=><Row key={b.ref} label={b.name}>{b.oid.slice(0,8)}</Row>)}</details><details open={!compact}><summary>工作树 · {g.worktrees.length}</summary>{g.worktrees.map(t=><Row key={t.path} label={t.branch}>{t.path}<br/>{t.error||('工作区变更 '+t.changes.length+' 项')}</Row>)}</details></>:<p>{g.reason}</p>}{!g.available&&error&&<p role="alert">{error}</p>}</Panel>
    <Panel title="整理与合并代码" action={g.available&&g.head&&<Btn kind="primary" disabled={busy} onClick={()=>run(check)}>{busy?'核对中…':audit?'继续核对':'开始'}</Btn>}>{!audit?<p>{g.available?(g.head?'核对本地分支、工作树及暂存记录，可快进且工作区干净时自动合并。':<>已建立本地仓库。<button className="aw-service-link" onClick={()=>{location.hash=location.hash.replace(/\/git$/,'')}}>去概览创建首次提交</button></>):'没有可整理的本地仓库。'}</p>:<><Row label="目标分支">{audit.target} · {audit.head.slice(0,8)}</Row>{audit.merged&&<Row label="本次已合并">{audit.merged}</Row>}{(!compact||audit.integrated.length>0)&&<details><summary>已包含的分支 · {audit.integrated.length}</summary><p>{audit.integrated.join('、')||'无'}</p></details>}<h3>尚未核对 · {audit.pending.length} 项来源</h3>{audit.pending.map((r,i)=><details key={i}><summary>{r.source} · {r.reason}</summary><p>{r.suggestion}</p><pre>{r.files.join('\n')||'尚未取得文件明细'}</pre></details>)}{audit.retained?.map(r=><Row key={r.name} label={r.name}>{r.reason}</Row>)}{audit.removable.length>0&&<><p>以下分支的提交已包含在目标中，对应工作树已核验干净。</p>{audit.removable.map(r=><Row key={r.name} label={r.name}>{r.tree||'无工作树'}</Row>)}<Btn disabled={busy} onClick={()=>run(async()=>{const res=await call('prune',{id:audit.id});D(res.out);onChange(res.git);A(null)})}>确认清理已核对的来源</Btn></>}</>}{removed?.map(s=><p key={s}>{s}</p>)}{g.available&&error&&<p role="alert">{error}</p>}</Panel></div>;
}
function Delivery({data,call,onChange,compact=false}){
  const [result,R]=useState(null);const {busy,error,run}=useOperation();
  const [active,setActive]=useState('');
  function execute(op){
    return run(async()=>{
      setActive(op.key);R(null);
      const receipt=await call('deliver',{key:op.key});
      R(receipt);onChange({...data,history:[receipt,...data.history].slice(0,10)});
    });
  }
  function receiptFor(op){
    const receipt=result?.key===op.key?result:data.history.find(row=>row.key===op.key);
    if(!receipt)return <p>暂无执行记录</p>;
    return <><p role="status">{receipt.outcome} · {receipt.verification}</p>
      {receipt.url&&<ServiceLink url={receipt.url} label="正式环境"/>}</>;
  }
  if(compact)return <div className="local-panels app-delivery">
    {data.ops.map(op=><Panel key={op.key} title={op.label}
      action={<Btn disabled={busy} onClick={()=>execute(op)}>{busy&&active===op.key?'执行中…':'开始'+op.label}</Btn>}>
      {receiptFor(op)}
      {error&&active===op.key&&<p role="alert">{error}</p>}
      <details><summary>执行脚本</summary><pre>{op.key}{'\n'}{op.command}</pre></details>
    </Panel>)}

    {(data.deployFiles.length>0||data.history.length>0)&&<details className="app-delivery-details"><summary>交付记录与配置</summary>
      {data.history.map((r,i)=><p key={r.id||i}>{new Date(r.at).toLocaleString('zh-CN')} · {data.ops.find(o=>o.key===r.key)?.label||r.key} · {r.outcome} · {r.verification}</p>)}
      {data.deployFiles.map(f=><p key={f}>deploy/{f}</p>)}</details>}
  </div>;
  return <div className="local-panels">{data.ops.map(op=><Panel key={op.key} title={op.label}><Row label="项目脚本">{op.key}</Row><Row label="执行内容">{op.command}</Row><Btn disabled={busy} onClick={()=>execute(op)}>{op.label}</Btn>{result?.key===op.key&&<p>{result.outcome} · {result.verification}</p>}</Panel>)}{data.deployFiles.length>0&&<Panel title="部署配置">{data.deployFiles.map(f=><Row key={f} label="配置文件">{'deploy/'+f}</Row>)}{!data.ops.some(o=>o.key==='deploy')&&<p>已找到部署配置，项目尚未声明一键部署脚本。</p>}</Panel>}{busy&&<p role="status">正在执行交付脚本…</p>}{error&&<p role="alert">{error}</p>}</div>;
}
function Runtime({call,server,detect,detection,detector,summary=false,visible=true,localOnly=false,appOverview=false,savedCheck}){
  const [service,V]=useState(null),[remote,setRemote]=useState(null);
  const remoteOp=useOperation();
  const {busy,error,run}=useOperation();const [network,E]=useState('');
  useEffect(()=>{let live=true;async function read(){try{const v=await call('runtime',null);if(live){V(v);E('')}}catch(e){if(live)E(e.message)}}if(!visible||busy)return;read();const timer=setInterval(read,3000);return()=>{live=false;clearInterval(timer)}},[call,busy,visible]);
  const active=service?.status==='运行中',pending=['启动中','停止中'].includes(service?.status);
  const last=service?.history?.[0];
  const failed=!busy&&!pending&&!active&&last?.action==='start'&&last.outcome==='失败';
  const checking=busy&&!active||service?.status==='启动中';
  const desktop=service?.kind==='desktop';
  const check=remote?.url===server?.url&&remote?remote:savedCheck?.url===server?.url?savedCheck:null;
  return <><Panel title={desktop?'桌面客户端':'本地服务'} action={<Btn kind="primary" disabled={busy||pending||!service} onClick={()=>run(async()=>{V(await call(active?'stop':'start'))})}>{busy?(active?'正在停止…':'正在分析并启动…'):active?'停止':desktop?'启动客户端':'启动'}</Btn>}><Row label="服务状态">{checking?'正在准备并核验服务':failed?'暂未启动成功':service?.status||'检查中…'}</Row>
    {!desktop&&service?.url&&<Row label="访问地址"><ServiceLink label="本地服务" url={service.url}/></Row>}{last&&!summary&&!checking&&!failed&&<Row label="最近核验">{last.outcome}</Row>}
    {appOverview&&!server&&!desktop&&<Row label="线上地址">{detection&&!detector.busy&&'未发现 · '}<button disabled={detector.busy} className="aw-service-link" onClick={detect}>{detector.busy?'正在检测…':'检测线上地址'}</button></Row>}
    {appOverview&&detector.error&&<p role="alert">{detector.error}</p>}
    {appOverview&&server?.url&&<>
      <Row label="线上地址"><ServiceLink url={server.url} label="线上服务"/></Row>
      <Row label="线上核验">{check?check.status+' · '+new Date(check.at).toLocaleString('zh-CN'):'尚未核验'}{' '}
        <button className="aw-service-link" disabled={remoteOp.busy} onClick={()=>remoteOp.run(async()=>setRemote(await call('remote')))}>{remoteOp.busy?'核验中…':'检查连接'}</button>
      </Row>{remoteOp.error&&<p role="alert">{remoteOp.error}</p>}
    </>}
    {(failed||error)&&!checking&&<details><summary>查看本次启动结果</summary><p>{error||last.reason}</p></details>}
    {network&&<p role="alert">{network}</p>}
    {!summary&&service?.history?.length>0&&<details><summary>启动与停止记录</summary>{service.history.map(h=><section key={h.id}><p>{when(h.at)} · {h.prompt}</p><pre>{JSON.stringify(h,null,2)}</pre></section>)}</details>}</Panel>
    {!localOnly&&<Panel title="服务器服务" action={<Btn disabled={detector.busy} onClick={detect}>{detector.busy?'检测中…':'检测'}</Btn>}>
      {server?(summary?(server.addresses||[server]).slice(0,1):(server.addresses||[server])).map(s=><Row key={s.url} label={s.label||'访问地址'}><ServiceLink url={s.url} label={s.label||'服务器'}/>{!summary&&<small className="endpoint-source">{s.source}{s.line?' · 第 '+s.line+' 行':''}</small>}</Row>):!detector.busy&&!detection&&<p>尚未发现服务器地址。</p>}
      {detector.busy?<p role="status">本机 Agent 正在查找项目中的部署地址…</p>:detection&&<p role="status">{when(detection.at)} · {detection.addresses.length?'Agent 已核对 '+detection.addresses.length+' 个地址':'Agent 未找到有文件依据的服务器地址'}</p>}
      {server&&!summary&&<Row label={server.addresses?.length>1?'主入口访问状态':'访问状态'}><span>{remote?.url===server.url?remote.status+' · '+when(remote.at):'尚未在线核验'} </span><button className="aw-service-link" disabled={remoteOp.busy||detector.busy} onClick={()=>remoteOp.run(async()=>setRemote({...await call('remote'),url:server.url}))}>{remoteOp.busy?'检查中…':'检查连接'}</button></Row>}
      {(detector.error||remoteOp.error)&&<p role="alert">{detector.error||remoteOp.error}</p>}
    </Panel>}</>;
}
export function LocalProject({project,section,revision,onBusy,onTime,onError,onProfile,deleteAction}){
  const [snapshot,update]=useState(null),[error,E]=useState(''),[attempt,again]=useState(0);
  const [lastTask,setLastTask]=useState(null);
  const call=useCallback(async(action,args={})=>{
    const value=await api('projects/'+project.id+'/'+action,args===null?'GET':'POST',args);
    if(args!==null){
      const reply=value.agentTask||value.history?.find(h=>h.steps&&h.summary);
      if(reply)setLastTask(reply);
    }
    return value;
  },[project.id]);
  const openedRevision=useRef(revision);
  useEffect(()=>{
    let live=true,received=false;
    E('');onError('');onBusy(true);
    call('details?cached=1',null).then(cached=>{
      if(live&&!received&&cached){update(cached);onTime(cached.at)}
    }).catch(()=>{});
    const action=revision===openedRevision.current&&!attempt?'details?open=1':'details';
    call(action,{}).then(value=>{
      received=true;
      onProfile(value.project);
      if(live){update(value);onTime(value.at)}
    },e=>{if(live){E(e.message);onError(e.message)}}).finally(()=>{if(live)onBusy(false)});
    return ()=>{live=false;onBusy(false)};
  },[call,revision,attempt,onBusy,onTime,onError,onProfile]);
  useEffect(()=>()=>onTime(null),[onTime]);
  const detector=useOperation();
  const detect=()=>detector.run(async()=>{
    const value=await call('detect-address');
    update(previous=>previous?{...previous,detection:value.detection,delivery:{...previous.delivery,server:value.server}}:previous);
  });
  const p=snapshot?.project||project;
  if(snapshot&&p.type==='自媒体')return <MediaIssue project={p} deleteAction={deleteAction}><ProjectGoal project={p} previous={snapshot.lastGoal}/></MediaIssue>;
  const tab=sections[section]||'概览';
  const go=label=>{const key=Object.keys(sections).find(k=>sections[k]===label);location.hash='/'+p.id+(key==='overview'?'':'/'+key)};
  if(['应用','游戏'].includes(p.type))return <ApplicationActions deleteAction={deleteAction} project={{...project,...p,lastCodeUpdatedAt:project.lastCodeUpdatedAt}} detect={detect} detector={detector} section={section} snapshot={snapshot} update={update} call={call} error={error} retry={()=>again(n=>n+1)} Disk={Disk} Runtime={Runtime}/>;
  const overview=tab==='概览';
  return <main className="detail local-detail"><nav className="crumb"><a href="#/">项目</a><Icon name="caret-right" size={13}/>{p.chineseName||p.name}{deleteAction}</nav><div className="detailhead"><ProjectIcon project={p}/><h1>{p.chineseName||p.name}</h1></div>
    {p.type!=='自媒体'&&<Tabs items={Object.values(sections)} value={tab} label={p.type+'工作台'} onChange={go}/>}
    {p.type!=='自媒体'&&<div hidden={tab!=='版本交付'}><div className="local-panels release-panel"><ReleasePanel call={call} onReceipt={r=>update(s=>s?{...s,delivery:{...s.delivery,history:[r,...s.delivery.history]}}:s)}/></div></div>}
    {!snapshot?<Panel title="项目详情">{error?<><p role="alert">{error}</p><Btn onClick={()=>again(n=>n+1)}>重新扫描此项目</Btn></>:<p role="status">本机 Agent 正在扫描当前项目…</p>}</Panel>:<>
    {tab==='概览'&&<div className="local-panels"><Panel title="项目概览"><p>{p.description}</p><Row label="说明来源">{p.descriptionSource}</Row><Row label="项目目录">{p.path}</Row><Row label="运行入口">{({next:'Next.js 网页',vite:'Vite 网页',static:'静态网站'})[p.adapter]||p.launchLabel||'运行时由 Agent 分析'}</Row></Panel><Panel title="工作区"><Row label="目录占用">{size(snapshot.disk.total)}</Row><Row label="Git 分支">{snapshot.git.branch||snapshot.git.reason||'暂无分支'}</Row><OverviewCommit git={snapshot.git} call={call} refresh={async()=>{const latest=await call('details',null);update(latest)}}/><Row label="版本交付">{snapshot.delivery.ops.map(o=>o.label).join('、')||'暂无交付脚本'}</Row>{snapshot.delivery.history?.[0]&&<Row label="最近交付">{snapshot.delivery.history[0].key} · {snapshot.delivery.history[0].outcome}</Row>}</Panel><Runtime call={call} server={snapshot.delivery.server} detection={snapshot.detection} detector={detector} detect={detect}/></div>}
    {tab==='运行信息'&&<div className="local-panels"><Runtime call={call} server={snapshot.delivery.server} detection={snapshot.detection} detector={detector} detect={detect}/></div>}
    <div hidden={tab!=='目录与磁盘'}><Disk key={snapshot.at} data={snapshot.disk} call={call} onChange={disk=>update(s=>({...s,disk}))}/></div>
    <div hidden={tab!=='Git 工作区'}><Git key={snapshot.at} data={snapshot.git} call={call} onChange={git=>update(s=>({...s,git}))}/></div>
    <div hidden={tab!=='版本交付'}><Delivery data={snapshot.delivery} call={call} onChange={delivery=>update(s=>({...s,delivery}))}/></div>
    {overview&&<ProjectGoal project={p} previous={snapshot.lastGoal}/>}
    {lastTask&&<details><summary>最近 Codex 执行结果</summary><p>{lastTask.summary}</p><pre>{JSON.stringify(lastTask.steps,null,2)}</pre></details>}
    {<details className="discover-trace"><summary>本次项目扫描 · {when(snapshot.at)}</summary><p>{snapshot.prompt}</p><pre>{JSON.stringify(snapshot,null,2)}</pre></details>}</>}
    </main>;
}
