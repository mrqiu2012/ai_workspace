import React,{useState,useRef} from 'react';
import {Btn,Panel,Row,ServiceLink,Tabs,Icon} from './shared';
import {ProjectIcon,ActivityBadge} from './localShared';
import {GitChanges} from './GitChanges';
import {OverviewCommit} from './OverviewCommit';

import {GameAdminTab} from './GameAdmin';

const appPages={overview:'概览',disk:'项目目录',git:'Git管理',delivery:'版本交付'};
const gamePages={...appPages,admin:'游戏管理'};
function releaseStatus(receipt){
  if(receipt.outcome==='已发布并核验'){
    // Older receipts used the same outcome for a deployment and a read-only check.
    if(!Object.hasOwn(receipt,'brief')){
      return /本次仅做只读核验/.test(receipt.verification)?'上次核验：版本已在线':'上次发布状态已核验';
    }
    return receipt.outcome;
  }
  return [receipt.outcome,receipt.brief].filter(Boolean).join(' · ');
}
function ReleaseHistory({history}){
  return <ol className="release-history" aria-label="历史发布记录">{history.map(r=>{
    const status=releaseStatus(r);
    const note=r.brief&&status.includes(' · ')?r.brief:null;
    const title=note?r.outcome:status;
    const heading=<span className="release-entry-heading"><strong>{title}</strong><time dateTime={r.at}>{new Date(r.at).toLocaleString('zh-CN')}</time></span>;
    const target=r.destination||r.url;
    return <li key={r.at+r.key}>
      {target||r.version?<details>
        <summary>{heading}<span className="release-disclosure">详情<Icon name="caret-right" size={12}/></span></summary>
        <dl>{target&&<><dt>发布目标</dt><dd>{target}</dd></>}{r.version&&<><dt>线上版本</dt><dd><code>{r.version}</code></dd></>}</dl>
      </details>:heading}
      {note&&<p className="release-note">{note}</p>}
    </li>;
  })}</ol>;
}
function PackageOrUpdate({pack,call,snapshot,overview,server,client,openDelivery}){
  const [result,setResult]=useState(null),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  const lock=useRef(false);
  const [artifactError,setArtifactError]=useState('');
  const [revealed,setRevealed]=useState('');
  const [recent,setRecent]=useState([]);
  const matches=r=>pack?Array.isArray(r.artifacts)||/^(build|package)(:|$)/.test(r.key):Boolean(r.destination)||/^(deploy|publish|release)(:|$)/.test(r.key);
  const history=[...recent,...(snapshot?.delivery?.history||[]).filter(matches)]
    .filter((r,i,all)=>i===all.findIndex(other=>other.at===r.at&&other.key===r.key))
    .sort((a,b)=>b.at.localeCompare(a.at)).slice(0,10);
  async function execute(target){
    if(lock.current)return;
    lock.current=true;setBusy(true);setError('');setResult(null);
    try{
      const value=pack?await call('package-app'):target?await call('confirm-release',{id:target.id}):await call('update-app',{serverOnly:Boolean(server)});
      if(value.at&&value.outcome)setRecent(items=>[value,...items].slice(0,10));
      else {setResult(value);if(overview&&value.targets?.length)openDelivery()}
    }
    catch(e){setError(e.message)}finally{lock.current=false;setBusy(false)}
  }
  const action=pack?'开始打包':server?'更新服务器':client?'发布客户端更新':'发布更新';
  async function reveal(file){
    setArtifactError('');
    try{const receipt=await call('reveal-artifact',{file:file.path});setRevealed(receipt?.demoFile||'')}catch(e){setArtifactError(e.message)}
  }
  const latest=history[0];
  return <Panel title={pack?'打包产物':'发布记录'} action={<Btn kind="primary" disabled={busy} onClick={()=>execute()}>{busy?(pack?'打包中…':'更新中…'):action}</Btn>}>
    {!overview&&!pack&&(server||busy)&&<div className="release-current">
      {server&&<div><span>服务器</span><ServiceLink url={server.url} label="服务器地址"/></div>}
      {busy&&<span role="status">正在更新并核验…</span>}
    </div>}
    {busy&&(pack||overview)&&<p role="status">{pack?'Codex 正在打包并检查产物。':'正在更新并核验…'}</p>}
    {error&&<p role="alert">{error}</p>}
    {!latest&&<p>{pack?'暂无打包记录':'暂无发布记录'}</p>}
    {overview&&latest&&<Row label={pack?'最近产物':'上次更新'}>{pack?(latest.artifacts?.length?latest.artifacts[0].name+' · '+(latest.artifacts[0].bytes/1_000_000).toFixed(1)+' MB':latest.outcome):releaseStatus(latest)}</Row>}
    {!overview&&!pack&&latest&&<ReleaseHistory history={history}/>}
    {!overview&&pack&&history.map(r=><section className="delivery-record" key={r.at+r.key}>
      <div><strong>{r.outcome}</strong><small>{new Date(r.at).toLocaleString('zh-CN')}</small></div>
      {Boolean(r.artifacts?.length)&&<ul className="package-files" aria-label="本次打包文件">
        {r.artifacts.map(file=><li key={file.path}>
          <button type="button" className="package-file" title={'在文件夹中查看 '+file.name} onClick={()=>reveal(file)}>
            <span className="package-file-icon"><Icon name={/\.(zip|tgz|gz|dmg|pkg|exe|msi|apk)$/i.test(file.name)?'cube':'file'} size={17}/></span>
            <span className="package-file-name">{file.name}</span>
            <span className="package-file-size">{(file.bytes/1_000_000).toFixed(1)} MB</span>
            <span className="package-file-folder"><Icon name="folder" size={15}/></span>
          </button>
        </li>)}
      </ul>}
      {pack&&!r.artifacts?.length&&r.verification&&<p>{r.verification}</p>}
    </section>)}
    {revealed&&<Row label="演示产物位置">{revealed}</Row>}
    {result?.summary&&<p role="status">{result.summary}</p>}
    {artifactError&&<p role="alert">{artifactError}</p>}
    {result?.targets&&<><p>{result.targets.length?(result.summary?'发布目标':'选择更新目标'):'未找到可用的发布入口'}</p>{result.targets.map(t=><section key={t.id} className="release-target">
      <h3>{t.label}</h3><Row label="更新到">{t.destination}</Row>
      <Btn disabled={busy} onClick={()=>execute(t)}>{result.summary?'确认更新':'更新'}{t.label}</Btn></section>)}</>}
  </Panel>;
}
function Commit({git,projectPath,call,update,refresh,overview,visible,openGit}){
  const [error,setError]=useState(''),[busy,setBusy]=useState(false);
  async function init(){setBusy(true);setError('');try{const g=await call('git-init');update(s=>({...s,git:g}))}catch(e){setError(e.message)}finally{setBusy(false)}}
  const [observed,setObserved]=useState(null);
  const tree=git.worktrees?.find(t=>t.path===projectPath);
  let changed=null;
  if(Array.isArray(tree?.changes)&&!tree.error){
    changed=0;
    for(let i=0;i<tree.changes.length;i++){changed++;if(/[RC]/.test(tree.changes[i].slice(0,2)))i++}
  }
  if(observed?.git===git)changed=observed.count;
  return <Panel title="Git 版本">{git.available?<>
    {overview&&<Row label={git.branch||'分离 HEAD'}>{changed==null?'变更数待核实':changed?changed+' 个文件待提交':'工作区干净'}</Row>}
    <OverviewCommit workspace={!overview} summary={overview} openGit={openGit} git={git} call={call} refresh={refresh}/>
    {visible&&<GitChanges call={call} git={git} onRead={setObserved}/>}
  </>:<><p>{git.reason}</p>{git.canInit&&<Btn disabled={busy} onClick={()=>{if(overview)openGit();init()}}>新建 Git 仓库</Btn>}{error&&<p role="alert">{error}</p>}</>}</Panel>;
}
export function ApplicationActions({project,section,snapshot,update,call,error,retry,Disk,Runtime,detector,detect,deleteAction}){
  const pages=project.type==='游戏'?gamePages:appPages;
  const assets=project.type==='游戏'&&['assets','admin/assets'].includes(section);
  const page=assets?'admin':section==='package'?'delivery':Object.hasOwn(pages,section)?section:'overview';
  const server=snapshot?.delivery?.server||(project.websiteUrl?{url:project.websiteUrl}:null);
  const client=project.runtimeKind==='desktop'||snapshot?.delivery?.ops?.some(op=>op.key?.endsWith(':client'));
  const adminOrigin=useRef(null);
  function select(label){
    const key=Object.keys(pages).find(k=>pages[k]===label);
    adminOrigin.current=key==='admin'&&page!=='admin'
      ? {hash:location.hash,historyLength:window.history.length} : null;
    location.hash='/'+project.id+'/'+key;
  }
  function closeAdmin(){
    const origin=adminOrigin.current;
    adminOrigin.current=null;
    if(origin&&window.history.length===origin.historyLength+1)window.history.back();
    else location.replace(origin?.hash||'#/'+project.id+'/overview');
  }
  const wait=<Panel title="项目详情">{error?<><p role="alert">{error}</p><Btn onClick={retry}>重新扫描</Btn></>:<p role="status">正在读取项目信息…</p>}</Panel>;
  return <main className="detail local-detail app-detail"><nav className="crumb"><a href="#/">项目</a><Icon name="caret-right" size={13}/>{project.chineseName||project.name}{deleteAction}</nav>
    <div className="detailhead"><ProjectIcon project={project}/><div><div className="app-title-line"><h1>{project.chineseName||project.name}</h1><ActivityBadge timestamp={project.lastCodeUpdatedAt}/></div><p className="app-description">{project.description}</p></div></div>
    <Tabs items={Object.values(pages)} value={pages[page]} onChange={select} label={project.type+"管理"}/>
    <div className={page==='overview'?'app-overview-grid':page==='delivery'?'app-delivery-sections':'app-page-panels'}>
      {page==='admin'&&<GameAdminTab key={project.id} project={project} assets={assets} onClose={closeAdmin}/>}
      <div hidden={page!=='overview'} className="app-run-panel"><Runtime call={call} localOnly summary appOverview server={server} detector={detector} detect={detect} detection={snapshot?.detection} savedCheck={snapshot?.remoteCheck} visible={page==='overview'}/></div>
      <div hidden={page!=='git'&&page!=='overview'}>{snapshot?<Commit openGit={()=>select(pages.git)} visible={page==='git'} overview={page==='overview'} projectPath={project.path} git={snapshot.git} call={call} update={update} refresh={async()=>update(await call('details'))}/>:wait}</div>
      <div hidden={page!=='disk'&&page!=='overview'}>{snapshot?<Disk key={snapshot.at} overview={page==='overview'} openDisk={()=>select(pages.disk)} savedPlan={snapshot.cleanup} compact data={snapshot.disk} call={call} onChange={disk=>update(s=>({...s,disk,cleanup:null}))}/>:page==='disk'?wait:null}</div>
      <div hidden={page!=='delivery'&&page!=='overview'}><PackageOrUpdate openDelivery={()=>select(pages.delivery)} server={server} client={client} overview={page==='overview'} pack call={call} snapshot={snapshot}/></div>
      <div hidden={page!=='delivery'&&page!=='overview'}><PackageOrUpdate openDelivery={()=>select(pages.delivery)} server={server} client={client} overview={page==='overview'} call={call} snapshot={snapshot}/></div>
    </div>
  </main>;
}
