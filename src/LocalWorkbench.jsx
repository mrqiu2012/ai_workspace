import {demoMode} from './demo/store';
import React, {useCallback, useEffect, useState} from 'react';
import {ApiKeys} from './ApiKeys';
import {LocalProject} from './LocalProject';
import {asset, Btn, homeCategories, Icon, Tabs} from './shared';

import {api} from './localShared';
import {sortProjects} from './project-sort.mjs';
import {DeleteProject} from './DeleteProject';
import {ProjectCards} from './ProjectCards';
const keysTab='API Key 管理';
const homeTabs=[...homeCategories,keysTab];

async function loadCatalog(){
  const catalog=await api('projects');
  // During a rolling preview upgrade, the older backend still owns running services.
  if(!catalog.packageReceiptVersion&&location.hostname==='127.0.0.1'&&location.port){
    const next=new URL(location.href);
    next.port=String(Number(next.port)+1);
    try{
      const response=await fetch(next.origin+'/.workbench-preview',{signal:AbortSignal.timeout(1000)});
      if(response.ok&&await response.text()==='local-project-workbench-preview')location.replace(next.href);
    }catch{/* Standalone installation has no successor preview. */}
  }
  return catalog;
}
export function LocalWorkbench(){
  const [deleteId,setDeleteId]=useState(null),[receipt,setReceipt]=useState(null);
  const [order,setOrder]=useState('activity-desc');
  const [space,setSpace]=useState(null),[spaceError,setSpaceError]=useState(''),[retry,setRetry]=useState(0);
  const [catalog,setCatalog]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const [revision,setRevision]=useState(0),[detailBusy,setDetailBusy]=useState(false);
  const [detailTime,setDetailTime]=useState(null);
  const [query,setQuery]=useState(''),[category,setCategory]=useState('应用'),[hash,setHash]=useState(location.hash);
  const scan=useCallback(async()=>{
    setBusy(true);setError('');
    try {
      const result=await api('scan','POST',{});
      setCatalog(result);
    } catch(e){setError(e.message);} finally{setBusy(false);}
  },[]);
  useEffect(()=>{let live=true;setBusy(true);loadCatalog().then(value=>{if(live)setCatalog(value)},e=>{if(live)setError(e.message)}).finally(()=>{if(live)setBusy(false)});const change=()=>setHash(location.hash);window.addEventListener('hashchange',change);return()=>{live=false;window.removeEventListener('hashchange',change)};},[]);
  const acceptProfile=useCallback(info=>{
    if(!info.infoVerifiedAt)return;
    const {chineseName,description,descriptionSource,infoVerifiedAt}=info;
    setCatalog(current=>current&&({...current,projects:current.projects.map(p=>
      p.id===info.id&&!(p.infoVerifiedAt>infoVerifiedAt)?{...p,chineseName,description,descriptionSource,infoVerifiedAt}:p
    )}));
  },[]);
  const [id,...segments]=hash.replace(/^#\/?/,'').split('/');
  const section=segments.join('/');
  const keysPage=id==='api-keys';
  function selectHomeTab(tab){
    if(tab===keysTab){location.hash='/api-keys';return}
    setCategory(tab);
    if(keysPage)location.hash='/';
  }
  const project=catalog?.projects.find(p=>p.id===id);
  function deleted(p,result){
    setDeleteId(null);
    setCatalog(c=>({...c,projects:c.projects.filter(item=>item.id!==p.id)}));
    setCategory(p.catalogCategory || (homeCategories.includes(p.type)?p.type:homeCategories[0]));
    location.hash='/';
    setReceipt({scope:'',text:(p.chineseName||p.name)+'：已删除 '+result.removedProjects+' 个 Codex 项目、'+result.removed+' 个会话，'+(result.trashed?'项目已移入回收站。':'项目文件夹已保留。')});
  }
  const bySpace=order.startsWith('space');
  const scanTime=catalog?.scannedAt;
  const spaceKey=scanTime+category;
  const sizes=space?.key===spaceKey?space.sizes:null;
  useEffect(()=>{
    if(!bySpace||keysPage||project||!scanTime)return;
    let live=true;
    setSpaceError('');
    api('project-sizes?category='+encodeURIComponent(category)).then(value=>{
      if(live)setSpace({key:spaceKey,sizes:value.sizes});
    },e=>{if(live)setSpaceError(e.message)});
    return ()=>{live=false};
  },[bySpace,category,project,keysPage,scanTime,spaceKey,retry]);
  const list=catalog?.projects.filter(p=>category===(p.catalogCategory||p.type) && [p.chineseName,p.name,p.path,p.description].join(' ').toLowerCase().includes(query.trim().toLowerCase()))||[];
  return <><header className="topbar"><a href="#/" className="brand"><img src={asset('brand.png')} alt=""/>项目工作台{demoMode&&<small>模拟运行</small>}</a><div className="topactions">
    {!keysPage&&!project&&<label className="search"><Icon name="magnifying-glass"/><input aria-label="搜索项目" placeholder="搜索项目" value={query} onChange={e=>setQuery(e.target.value)}/></label>}
    {!keysPage&&(project?detailTime:catalog?.scannedAt)&&<small className="scan-time">上次扫描 {new Date(project?detailTime:catalog.scannedAt).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'})}</small>}
    {!keysPage&&<Btn icon="arrows-clockwise" disabled={busy||detailBusy} onClick={()=>project?setRevision(n=>n+1):scan()}>{detailBusy?'Codex 正在完善…':busy?'读取中…':'重新扫描'}</Btn>}</div></header>
    {error&&<p className="local-message" role="alert">{error}</p>}
    {receipt&&receipt.scope===(project?.id||'')&&<p className="local-message" role="status">{receipt.text}</p>}
    {project&&project.id===deleteId&&<DeleteProject key={'delete-'+project.id} project={project} onClose={()=>setDeleteId(null)} onDeleted={deleted}/>}
    {project?<LocalProject deleteAction={<button type="button" className="detail-delete-trigger" onClick={()=>{setReceipt(null);setDeleteId(project.id)}}><Icon name="trash" size={16}/>删除项目</button>} key={project.id} project={project} section={section} revision={revision} onBusy={setDetailBusy} onTime={setDetailTime} onError={setError} onProfile={acceptProfile}/>:<main className="home" aria-label="本机项目">
    <div className="catalog-tools"><Tabs items={homeTabs} value={keysPage?keysTab:category} label="工作台导航" onChange={selectHomeTab}/>
      {!keysPage&&<label className="catalog-sort">排序<select value={order} onChange={e=>setOrder(e.target.value)}>
        <option value="activity-desc">活跃程度 · 最近优先</option><option value="activity-asc">活跃程度 · 最早优先</option>
        <option value="space-desc">占用空间 · 从大到小</option><option value="space-asc">占用空间 · 从小到大</option>
      </select></label>}
    </div>
    {keysPage?<ApiKeys/>:<>
    {bySpace&&spaceError&&<p role="alert">{spaceError} <button onClick={()=>setRetry(n=>n+1)}>重试</button></p>}
    {bySpace&&!sizes&&!spaceError&&catalog&&<p role="status" className="notice">正在读取项目占用…</p>}
    {catalog&&<ProjectCards projects={sortProjects(list,order,sizes||{})} sizes={bySpace?sizes:null} revision={catalog.scannedAt}/>}
    {!error&&!list.length&&<p className="empty">{busy?'正在读取真实目录…':catalog?.noRegisteredProjects?'请先在本机 Codex 中打开一个项目，再点击「重新扫描」。':category==='临时项目'&&!query?'尚未发现临时项目，可点击「重新扫描」。':query||catalog?.projects.length?'没有符合条件的项目':'尚未发现项目，可点击「重新扫描」。'}</p>}
    </>}
    </main>}</>;
}
