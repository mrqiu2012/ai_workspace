import React,{useState,useEffect} from 'react';
import {projects,projectStatus,Icon,Btn,Tabs,Pill,Panel,Row,asset,stamp,useStored} from './shared';
import {Delivery} from './Delivery';
import {Game} from './Game';
import {Episode} from './Episode';
import agentTemplates from './application/prompts.json';
const types=['全部','应用','游戏','自媒体'];
function Home({category,setCategory,query,catalog}){
 const list=catalog.filter(p=>(category==='全部'||p.type===category)&&p.name.toLowerCase().includes(query.trim().toLowerCase()));
 return <main className="home"><h1>项目</h1><Tabs items={types} value={category} onChange={setCategory} label="项目分类"/><div className="cards">{list.map(p=><a className="card" href={'#/'+p.id} key={p.id} aria-label={'进入'+p.name}><div className="cardtop"><img className="projectlogo" src={asset((p.logo||p.id)+'.png')} alt=""/><span className="type">{p.type}</span></div><h2>{p.name}</h2><div className="cardfoot"><span>{projectStatus(p.id,p.status)}</span><span className="enter"><Icon name="arrow-right"/></span></div></a>)}</div>{list.length===0&&<div className="empty">没有符合条件的项目</div>}</main>
}
function Discovery({close,extra,setExtra}){
 const [phase,Q]=useState('就绪'),[stampText,T]=useStored('scan','尚未扫描'),[path,P]=useState(''),[chosen,C]=useState('应用'),[msg,M]=useState('');
 const [lastCall,remember]=useStored('discovery.trace',null);
 function startScan(){
  const id=crypto.randomUUID(),at=new Date().toISOString();
  const parameters={source_refs:['Codex 登记路径（模拟）'],scan_roots:extra.map(p=>p.path),confirmed_mappings:extra.map(p=>({root:p.path,type:p.type}))};
  const prompt=agentTemplates['projects.discover'].instruction.replace(/\{(\w+)\}/g,(_,k)=>JSON.stringify(parameters[k]));
  const source=projects.length&&projects.every(p=>p.id&&p.name&&p.type)?'可用':'不可用';
  const record={id,at,prompt:'任务 '+id+' · projects.discover · 只读模拟。\n'+prompt+'\n返回 '+agentTemplates['projects.discover'].fields,result:{
   schema_version:1,task_id:id,project_id:null,action:'projects.discover',observed_at:at,status:source==='可用'?'completed':'partial',
   data:{sources:[{id:'codex',state:source,last_success_at:source==='可用'?at:stampText},{id:'manual',state:'可用'}],
    projects:[...(source==='可用'?projects:[]),...extra].map(p=>({id:p.id,name:p.name,root:p.path||null,type:p.type,parent_id:p.type==='自媒体'?'media':null})),candidates:[]},
   evidence:[{source:'模拟项目目录清单'}],gaps:source==='可用'?[]:[{scope:'codex',reason:'来源不可用',next_check:'重新扫描'}]}};
  remember(record);if(source==='可用')T(stamp());Q('扫描中');
 }
 useEffect(()=>{if(phase!=='扫描中')return;const t=setTimeout(()=>Q('完成'),350);return()=>clearTimeout(t)},[phase]);
 useEffect(()=>{const esc=e=>{if(e.key==='Escape')close()};window.addEventListener('keydown',esc);return()=>window.removeEventListener('keydown',esc)},[]);
 function add(e){e.preventDefault();const dir=path.trim().replace(/\/+$/,'');if(!/^(\/|~\/).+/.test(dir)){M('请输入完整目录路径');return}if(extra.some(p=>p.path===dir)||projects.some(p=>p.path===dir)){M('此目录已登记');return}setExtra([...extra,{id:'local-'+crypto.randomUUID(),name:dir.split('/').pop(),path:dir,type:chosen,logo:chosen==='游戏'?'word':chosen==='自媒体'?'gmail':'flow',status:'待接入'}]);P('');M('已按指定归属登记示例项目')}
 return <div className="scrim" onClick={close}><section role="dialog" aria-modal="true" aria-label="扫描项目" className="dialog" onClick={e=>e.stopPropagation()}><header><h2>扫描项目</h2><Btn onClick={close}>关闭</Btn></header><Pill tone="neutral">本地原型 · 模拟扫描</Pill><Row label="最近成功扫描">{stampText}</Row><p aria-live="polite">{phase==='扫描中'?'扫描中…':phase==='完成'?(lastCall?.result.status==='completed'?'已核对 '+lastCall.result.data.projects.length+' 个项目，归属已保留。':'来源不可用，首页保留上次清单。'):'扫描将核对示例目录与归属。'}</p><Btn autoFocus kind="primary" disabled={phase==='扫描中'} onClick={startScan}>开始扫描</Btn>{lastCall&&phase!=='扫描中'&&<details className="discover-trace"><summary>本次扫描提示词与返回</summary><pre>{lastCall.prompt}</pre><pre>{JSON.stringify(lastCall.result,null,2)}</pre></details>}<form onSubmit={add}><h3>手动补充目录</h3><label>目录路径<input value={path} onChange={e=>P(e.target.value)} placeholder="~/Desktop/code/项目名称" required/></label><label>归属<select value={chosen} onChange={e=>C(e.target.value)}>{types.slice(1).map(t=><option key={t}>{t}</option>)}</select></label><Btn>登记目录</Btn><p aria-live="polite" className="notice">{msg}</p></form></section></div>
}
export function App(){
 const [id,I]=useState(location.hash.slice(2)),[category,C]=useState('全部'),[query,V]=useState(''),[scan,S]=useState(false),[extra,X]=useStored('extra',[]);
 useEffect(()=>{const fn=()=>{I(decodeURIComponent(location.hash.slice(2)));window.scrollTo(0,0)};window.addEventListener('hashchange',fn);return()=>window.removeEventListener('hashchange',fn)},[]);
 useEffect(()=>{
  // The prototype inventories its six bundled project fixtures on startup.
  try { if(projects.every(project=>project.id && project.type)) localStorage.setItem('pw.prototype.v1.scan', JSON.stringify(stamp())); } catch {}
 },[]);
 const [projectId,...page]=id.split('/');
 const catalog=[...projects,...extra],p=catalog.find(x=>x.id===projectId);
 return <><header className="topbar"><a className="brand" href="#/"><img src={asset('brand.png')} alt=""/>项目工作台</a><div className="topactions">{(document.querySelector('meta[name="workbench-local"]')|| (import.meta.env.DEV && ['127.0.0.1','localhost'].includes(location.hostname)))&&<a className="btn" href={document.querySelector('meta[name="workbench-local"]')?'/':'http://127.0.0.1:4787/'}>本机项目</a>}{!p&&<label className="search"><Icon name="magnifying-glass"/><input aria-label="搜索项目" placeholder="搜索项目" value={query} onChange={e=>V(e.target.value)}/></label>}<Btn icon="arrows-clockwise" onClick={()=>S(true)}>重新扫描</Btn></div></header>
 {!p?<Home category={category} setCategory={C} query={query} catalog={catalog}/>:<main className="detail" key={p.id}><nav className="crumb"><a href="#/">项目</a><Icon name="caret-right" size={13}/><button onClick={()=>{C(p.type);V('');location.hash='/'}}>{p.type}</button><Icon name="caret-right" size={13}/>{p.name}</nav><div className="detailhead"><img src={asset((p.logo||p.id)+'.png')} alt=""/><h1>{p.name}</h1><Pill>交互演示</Pill></div>{p.id.startsWith('local-')&&p.type==='应用'?<><Tabs label="应用工作台" items={['概览']} value="概览" onChange={()=>{location.hash='/'+p.id}}/><Panel title="项目概览"><Row label="项目目录">{p.path}</Row><Row label="接入状态">{p.status}</Row></Panel></>:p.id.startsWith('local-')?<Panel title="接入信息"><Row label="目录">{p.path}</Row><Row label="类型">{p.type}</Row><p>该示例目录已登记，具体项目操作待接入。</p></Panel>:p.type==='应用'?<Delivery p={p} page={page}/>:p.type==='游戏'?<Game p={p}/>:<Episode p={p}/>}</main>}
 {scan&&<Discovery close={()=>S(false)} extra={extra} setExtra={X}/>}</>
}

