import React, {useCallback, useEffect, useState} from 'react';
import {LocalProject} from './LocalProject';
import {asset, Btn, Icon, Tabs} from './shared';

import {api,ProjectIcon} from './localShared';
const categories=['全部','应用','游戏','自媒体'];
export function LocalWorkbench(){
  const [catalog,setCatalog]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[add,setAdd]=useState(false);
  const [revision,setRevision]=useState(0);
  const [root,setRoot]=useState(''),[query,setQuery]=useState(''),[category,setCategory]=useState('全部'),[hash,setHash]=useState(location.hash);
  const scan=useCallback(async(input)=>{
    setBusy(true);setError('');
    try {
      const result=await api('scan','POST',input?{root:input}:{});
      setCatalog(result);
      if(input){setAdd(false);setRoot('');}
    } catch(e){setError(e.message);} finally{setBusy(false);}
  },[]);
  useEffect(()=>{scan();const change=()=>setHash(location.hash);window.addEventListener('hashchange',change);return()=>window.removeEventListener('hashchange',change);},[scan]);
  async function pick(){
    setAdd(true);setBusy(true);setError('');
    try { const chosen=await api('choose-directory','POST'); if(chosen.root) await scan(chosen.root); }
    catch(e){setError(e.message);} finally{setBusy(false);}
  }
  const [id,section]=hash.replace(/^#\/?/,'').split('/');
  const project=catalog?.projects.find(p=>p.id===id);
  const list=catalog?.projects.filter(p=>(category==='全部'||category===p.type) && (p.name+' '+p.path+' '+p.description).toLowerCase().includes(query.trim().toLowerCase()))||[];
  return <><header className="topbar"><a href="#/" className="brand"><img src={asset('brand.png')} alt=""/>项目工作台</a><div className="topactions">
    {!project&&<label className="search"><Icon name="magnifying-glass"/><input aria-label="搜索项目" placeholder="搜索项目" value={query} onChange={e=>setQuery(e.target.value)}/></label>}
    <Btn icon="arrows-clockwise" disabled={busy} onClick={()=>project?setRevision(n=>n+1):scan()}>{busy?'扫描中…':'重新扫描'}</Btn></div></header>
    {error&&<p className="local-message" role="alert">{error}</p>}
    {project?<LocalProject key={project.id} project={project} section={section} revision={revision}/>:<main className="home"><div className="local-heading"><h1>本机项目</h1><Btn disabled={busy} onClick={()=>add?setAdd(false):pick()}>{add?'收起':'添加目录'}</Btn></div>
    {add&&<form className="local-add" onSubmit={e=>{e.preventDefault();scan(root);}}><label>项目或代码目录<input autoFocus required placeholder="输入完整目录路径" value={root} onChange={e=>setRoot(e.target.value)}/></label><Btn kind="primary" disabled={busy||!root.trim()}>扫描目录</Btn></form>}
    <Tabs items={categories} value={category} label="项目分类" onChange={setCategory}/>
    {catalog&&<details className="local-sources"><summary>{list.length} 个项目 · 扫描来源</summary><p>Codex 项目登记 · {catalog.codexAvailable?'已读取':'未找到，可添加目录'}</p>{catalog.roots.map(r=><p key={r}>{r}</p>)}{catalog.gaps.length>0&&<details><summary>{catalog.gaps.length} 个目录未能完整读取</summary>{catalog.gaps.map((g,i)=><p key={i}>{g.path} · {g.reason}</p>)}</details>}</details>}
    <div className="cards local-cards">{list.map(p=><a key={p.id} className="card" href={'#/'+p.id} title={p.path}><div className="cardtop"><ProjectIcon key={p.coverUrl||p.iconUrl} project={p}/><span className="type">{p.type}</span></div><h2>{p.name}</h2><p className="local-description">{p.description}</p><div className="cardfoot"><span>{p.type==='自媒体'?'查看选题':p.adapter?'可本地运行':'查看项目信息'}</span><span className="enter"><Icon name="arrow-right"/></span></div></a>)}</div>
    {!list.length&&<p className="empty">{busy?'正在读取真实目录…':query||category!=='全部'?'没有符合条件的项目':'添加项目或代码目录，开始扫描。'}</p>}
    </main>}</>;
}
