import {addressText} from './demo/store';
import React, { useState } from 'react';

export const homeCategories = ['应用', '游戏', '临时项目'];
export const projects = [
  {id:'flow',name:'番茄FlowOps后台管理',type:'应用',status:'部署待验证',path:'~/Desktop/code/FlowOps'},
  {id:'quiz',name:'刷题喵',type:'应用',status:'已打包',path:'~/Desktop/code/myproject/quiz'},
  {id:'word',name:'词斗擂台',type:'游戏',status:'技能参数待试玩'},
  {id:'door',name:'今晚谁来敲门',type:'游戏',status:'关卡调整中'},
  {id:'gmail',name:'Gmail 注册教程',type:'自媒体',status:'竖版待审'},
  {id:'skill',name:'题库导入 Skill',type:'自媒体',status:'粗剪中'}
];
export const stages=['定稿','录制与粗剪','字幕和操作画面','审片','封面与发布文案','导出与发布记录'];
export const asset=name=>'/assets/'+name;
export const stamp=()=>new Date().toLocaleTimeString('zh-CN',{hour12:false});
export function useStored(key,initial){
  const full='pw.prototype.v1.'+key;
  const [v,setV]=useState(()=>{try{return JSON.parse(localStorage.getItem(full))??initial}catch{return initial}});
  function save(next){setV(next);try{localStorage.setItem(full,JSON.stringify(next))}catch{}}
  return [v,save];
}
export function Icon({name,size=18}){return <img className="icon" width={size} height={size} alt="" src={asset(name+'.svg')}/>}
export function Btn({children,icon,kind='',...props}){return <button className={'btn '+kind} {...props}>{icon&&<Icon name={icon}/>} {children}</button>}
export function Pill({children,tone=''}){return <span className={'pill '+tone}>{children}</span>}
export function Tabs({items,value,onChange,label}){return <nav className="tabs" aria-label={label}>{items.map((x,i)=><button type="button" key={x} aria-current={value===x?'page':undefined} className={value===x?'on':''} onClick={()=>onChange(x)}>{x}</button>)}</nav>}
export function Panel({title,action,children}){return <section className="panel"><header><h2>{title}</h2>{action}</header>{children}</section>}
export function LocalServiceControl({service,run}){
 const running=service.state==='运行中';
 const text=running?'停止':'运行';
 return <Btn aria-label={text+'本地服务'} onClick={()=>run(running?'runtime.local.stop':'runtime.local.start',{service_ids:[service.id]})}>{text}</Btn>;
}
export function ServiceLink({url,label}){return <a className="aw-service-link" href={url} target="_blank" rel="noopener noreferrer" aria-label={'打开'+label+'（新标签页）· '+addressText(url)}>{addressText(url)} ↗</a>}
export function Row({label,children}){return <div className="kv"><span>{label}</span><strong>{children}</strong></div>}
export function Steps({items,active}){return <ol className="steps">{items.map((s,i)=><li key={s} className={i===active?'current':i<active?'done':''}><b>{i<active?<Icon name="check" size={13}/>:i+1}</b>{s}</li>)}</ol>}
export function projectStatus(id,defaultStatus){try{return JSON.parse(localStorage.getItem('pw.prototype.v1.status.'+id))||defaultStatus}catch{return defaultStatus}}
export function status(id,s){try{localStorage.setItem('pw.prototype.v1.status.'+id,JSON.stringify(s))}catch{}}

