import React,{useEffect,useRef,useState} from 'react';
import {Btn,Pill,Tabs,status} from './shared';
import {boot,finish,newTask,labels} from './application/agent';
import {ProjectOverview} from './application/ProjectOverview';
import {DiskView,GitView,Runtime} from './application/InspectViews';
import {Shipping} from './application/DeliveryViews';
import './application/workspace.css';

const sections=['概览','目录与磁盘','Git 工作区','运行信息','版本交付'];
const sectionPaths=['','disk','git','runtime','delivery'];
function load(p,key){
 try{const value=JSON.parse(localStorage.getItem(key));if(value?.root===p.path&&value.merge&&value.tasks){
  const previousPlan=value.tasks.find(t=>t.action==='cleanup.plan'&&t.result?.status==='completed');
  for(const record of [value.cleanupPlan,value.cleanResult]){
   if(record&&!record.scope)record.scope=previousPlan?.params.path||p.path;
  }
  if(!value.deliveryScan){
   const refreshed=finish(p,value,newTask(p,value,'delivery.discover'));
   return {...refreshed,pending:value.pending};
  }
  return value;
 }}catch{}
 return boot(p);
}
function Trace({s,close}){
 const [picked,setPicked]=useState(''),[view,setView]=useState('提示词');
 const items=[...(s.pending?[s.pending]:[]),...s.tasks];
 const entry=items.find(i=>i.id===picked)||items[0];
 const closeRef=useRef(null);
 useEffect(()=>{
  const previous=document.activeElement;closeRef.current?.focus();
  const esc=e=>{if(e.key==='Escape')close()};
  window.addEventListener('keydown',esc);return()=>{window.removeEventListener('keydown',esc);previous?.focus()};
 },[]);
 return <div className="scrim aw-trace-scrim" onClick={close}><section className="aw-trace" role="dialog" aria-modal="true" aria-label="Agent 调用记录" onClick={e=>e.stopPropagation()}><header><div><small>浏览器模拟 · 本机 Agent</small><h2>调用记录</h2></div><button className="btn" ref={closeRef} onClick={close}>关闭</button></header>
 <div className="aw-trace-body"><div className="aw-events">{items.map(t=><button key={t.id} className={t.id===entry?.id?'picked':''} onClick={()=>setPicked(t.id)}><b>{labels[t.action]}</b><small>{new Date(t.at).toLocaleTimeString()} · {t.result?.status||'运行中'}</small><code>{t.action}</code></button>)}</div>
 {entry&&<article><h3>{labels[entry.action]}</h3><small>任务 {entry.id}</small>{entry.parent&&<p><small>关联任务 {entry.parent}</small></p>}<Tabs label="任务详情" items={['提示词','结构化返回','执行步骤']} value={view} onChange={setView}/>
 {view==='执行步骤'?<ol>{entry.events?.map(e=><li key={e.seq}><code>{new Date(e.observed_at).toLocaleTimeString()}</code> · {e.message}</li>)||<li>已保存本次任务结果</li>}</ol>:<pre>{view==='提示词'?entry.prompt:entry.result?JSON.stringify(entry.result,null,2):'Agent 正在执行，等待结构化返回…'}</pre>}</article>}</div></section></div>
}

export function Delivery({p,page}){
 const key='pw.application.agent.v1.'+p.id;
 const [s,setState]=useState(()=>load(p,key)),[trace,setTrace]=useState(false),[activePath,setPath]=useState(()=>s.pending?.action==='cleanup.plan'?s.pending.params.path:s.cleanupPlan?.scope||s.cleanResult?.scope||p.path);
 const legacyMerge=page[0]==='merge',legacyCleanup=page[0]==='cleanup';
 const section=legacyMerge?'Git 工作区':legacyCleanup?'目录与磁盘':sections[sectionPaths.indexOf(page[0]||'')]||sections[0];
 useEffect(()=>{if(legacyMerge||legacyCleanup)location.replace('#/'+p.id+(legacyMerge?'/git':'/disk'))},[legacyMerge,legacyCleanup,p.id]);
 const inFlight=useRef(false);
 const [storageError,setStorageError]=useState(false);
 useEffect(()=>{try{localStorage.setItem(key,JSON.stringify(s));setStorageError(false)}catch{setStorageError(true)}},[s,key]);
 useEffect(()=>{
  if(!s.pending){inFlight.current=false;return}
  const t=setTimeout(()=>setState(current=>{
   if(current.pending?.id!==s.pending.id)return current;
   return finish(p,current,current.pending);
  }),240);
  return()=>clearTimeout(t);
 },[p.id,s.pending?.id]);
 useEffect(()=>{
  const t=s.tasks[0],d=t?.result?.data;
  if(t?.action==='delivery.verify')status(p.id,d.verdict==='matched'?'部署已验证':d.verdict==='mismatch'?'版本不匹配':'部署待验证');
  if(t?.result?.status!=='completed')return;
  if(t?.action==='delivery.build')status(p.id,'已打包');
  if(t?.action==='delivery.publish')status(p.id,'已发布客户端更新');
 },[s.tasks,p.id]);
 function run(action,params={}){
  if(inFlight.current||s.pending)return;
  inFlight.current=true;setState(current=>({...current,pending:newTask(p,current,action,params)}));
 }
 function go(name){
  const path=sectionPaths[sections.indexOf(name)];
  location.hash='/'+p.id+(path?'/'+path:'');
  if(name==='Git 工作区')run('git.inspect');
  if(name==='运行信息')run('runtime.local');
  if(name==='版本交付')run('delivery.discover');
 }
 const args={p,s,run,go,activePath,setPath,locate:()=>{setPath('');go('目录与磁盘')}};
 return <section className="aw"><Tabs label="应用工作台" items={sections} value={section} onChange={go}/>
 <div className="aw-agent"><span className={'aw-indicator '+(s.pending?'busy':'')}/><b>本机 Agent 模拟</b><span role="status">{s.pending&&labels[s.pending.action]}</span><Btn onClick={()=>setTrace(true)}>调用记录 · {s.tasks.length+(s.pending?1:0)}</Btn></div>
 {storageError&&<p role="alert">浏览器存储空间不足，本次任务仅保存在当前页面。刷新可能丢失最新记录。</p>}
 <fieldset className="aw-body" disabled={Boolean(s.pending)}>
 {section==='概览'&&<ProjectOverview {...args}/>}
 {section==='目录与磁盘'&&<DiskView {...args}/>}
 {section==='Git 工作区'&&<GitView {...args}/>}
 {section==='运行信息'&&<Runtime {...args}/>}
 {section==='版本交付'&&<Shipping {...args} page={page.slice(1)}/>}
 </fieldset>{trace&&<Trace s={s} close={()=>setTrace(false)}/>}</section>
}
