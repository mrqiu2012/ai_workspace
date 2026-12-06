import React,{useEffect,useState} from 'react';
import {createPortal} from 'react-dom';
import {Btn,Panel,Row,asset} from '../shared';
import {preview,state,change} from './store';

const image=name=>asset('demo/'+name+'.webp');
function usePlate(){
  const [metal,setMetal]=useState(()=>state().metal);
  useEffect(()=>{const sync=()=>setMetal(state().metal);window.addEventListener('storage',sync);return()=>window.removeEventListener('storage',sync)},[]);
  return [metal,setMetal];
}
function Match({metal}){
  return <img className="demo-match" src={image('match-'+(metal?'metal':'wood'))} alt={'词斗擂台完整匹配画面，1P 名字下方为'+(metal?'金属牌':'木牌')}/>;
}
function GameStudio(){
  const [metal,setMetal]=usePlate();
  const [area,setArea]=useState('match'),[category,C]=useState(''),[selected,S]=useState(false),[edit,E]=useState(false),[text,T]=useState(''),[busy,B]=useState(false);
  const [result,R]=useState('');
  async function apply(){
    if(!text.trim()||busy)return;
    B(true);await new Promise(r=>setTimeout(r,420));
    change(s=>{s.metal=true});setMetal(true);E(false);B(false);R('已替换 art-plate.webp，1P 名字牌已更新。');
  }
  return <main className="managed-game-admin game-editor"><header><h1>词斗擂台</h1></header>
    <div className="game-editor-layout"><nav aria-label="后台管理分类">
      <button aria-current={area==='match'?'page':undefined} onClick={()=>setArea('match')}>匹配界面</button>
      <button aria-current={area==='assets'?'page':undefined} onClick={()=>setArea('assets')}>素材管理</button>
    </nav><section>{area==='match'?<><h2>匹配界面</h2><Match metal={metal}/>{metal&&<details className="demo-compare"><summary>查看替换前后对比</summary><div>{[false,true].map(v=><figure key={String(v)}><Match metal={v}/><figcaption>{v?'替换后 · 金属':'替换前 · 木纹'}</figcaption></figure>)}</div></details>}</>:
      <><h2>素材管理</h2><Btn onClick={()=>C('对战界面与结算')}>对战界面与结算</Btn>
        {category&&<section className="demo-asset"><button className="demo-asset-card" onClick={()=>S(true)}><img src={image(metal?'plate-metal':'art-plate')} alt="1P 名字牌"/><strong>art-plate.webp</strong><small>已引用 · 1P 名字牌</small></button>
          {selected&&<Panel title="art-plate.webp" action={<Btn onClick={()=>E(true)}>编辑素材</Btn>}><Row label="引用位置">匹配界面 · 1P 名字下方</Row>
          {edit&&<form onSubmit={e=>{e.preventDefault();apply()}}><label>修改要求<textarea autoFocus value={text} onChange={e=>T(e.target.value)} placeholder="把这块木质牌板改成金属质感"/></label><Btn kind="primary" disabled={!text.trim()||busy}>{busy?'正在编辑…':'执行编辑'}</Btn></form>}
          {result&&<p role="status">{result}</p>}<Btn onClick={()=>setArea('match')}>返回匹配界面</Btn></Panel>}</section>}</>}
    </section></div></main>;
}
export function DemoGameFrame({title}){
  const [frame,setFrame]=useState(null);
  function ready(event){
    const doc=event.currentTarget.contentDocument;
    for(const css of document.head.querySelectorAll('link[rel="stylesheet"],style'))doc.head.append(css.cloneNode(true));
    setFrame(doc.body);
  }
  return <><iframe className="game-admin-frame" title={title} srcDoc={'<!doctype html><html lang="zh-CN"><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body></body></html>'} onLoad={ready}/>
    {frame&&createPortal(<GameStudio/>,frame)}</>;
}
export function DemoPreview(){
  const [metal]=usePlate();
  const id=preview.replace(/-online$/,'');
  const [active,A]=useState(()=>state().running[id]);
  useEffect(()=>{const sync=()=>A(state().running[id]);window.addEventListener('storage',sync);return()=>window.removeEventListener('storage',sync)},[id]);
  if(preview==='admin')return <GameStudio/>;
  const online=preview.endsWith('-online');
  return <main className="demo-preview"><header><h1>{{arena:'词斗擂台',radio:'AI 陪伴电台',quiz:'刷题喵',family:'家庭成长平台交互原型'}[id]}</h1><small>模拟项目 · {online?'线上':'本地'}</small></header>
    {!online&&!active?<p>本地服务已停止</p>:id==='arena'?<Match metal={metal}/>:id==='radio'?<img className="demo-match" src={image('radio')} alt="AI 陪伴电台欢迎页"/>:<Panel title={id==='quiz'?'我的题库':'家庭成长档案'}><p>{id==='quiz'?'今日复习 · 20 道题':'今日家庭任务 · 阅读与运动'}</p></Panel>}</main>;
}
export function DemoStart(){
  const [busy,B]=useState(false);
  async function scan(){B(true);await new Promise(r=>setTimeout(r,420));const url=new URL(location.href);url.search=new URLSearchParams({mode:'demo',run:crypto.randomUUID()});url.hash='/';location.replace(url.href)}
  return <main className="mode-entry"><img src={asset('brand.png')} alt=""/><h1>模拟运行</h1><Btn kind="primary" icon="arrows-clockwise" disabled={busy} onClick={scan}>{busy?'扫描中…':'扫描项目'}</Btn><a href="/">返回入口</a></main>;
}
