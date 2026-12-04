import React,{useState} from 'react';
import {Btn,Panel,Row,Tabs,Pill,Steps,asset,useStored,status} from './shared';
export function Game({p}){
 const word=p.id==='word', objects=word?['不动山岳','擂台规则']:['门厅事件','客厅事件'];
 const [tab,setTab]=useState('参数与关卡'),[target,setTarget]=useState(0);
 const defaults=[{n:2,image:0},{n:3,image:1}];
 const [configs,save]=useStored('game.'+p.id,defaults);
 const [draft,setDraft]=useState(configs[0]),[message,msg]=useState(''),[trial,setTrial]=useState(null);
 const name=word?(target?'连答目标':'反伤次数'):'触发次数';
 const arts=word?['word-guard.webp','word-hit.webp']:['door-day.webp','door-night.webp'];
 function choose(i){setTarget(i);setDraft(configs[i]);msg('');setTrial(null)}
 function update(d){setDraft(d);msg('有未保存的调整');setTrial(null)}
 function submit(){if(!Number.isInteger(+draft.n)||+draft.n<1||+draft.n>9){msg('请输入 1 到 9 的整数');return}const d={...draft,n:+draft.n};save(configs.map((v,i)=>i===target?d:v));setDraft(d);msg('已保存 · 下次模拟试玩加载新配置');status(p.id,'配置待试玩');setTrial(null)}
 const dirty=+draft.n!==configs[target].n||draft.image!==configs[target].image;
 function start(){setTrial({count:0,total:configs[target].n,image:configs[target].image});msg('已载入当前保存的配置')}
 function step(){const next={...trial,count:trial.count+1};setTrial(next);if(next.count===next.total+1){msg('验证通过 · 已检查触发上限');status(p.id,'示例试玩已验证')}}
 return <><Tabs items={['参数与关卡','素材管理']} value={tab} onChange={setTab} label="游戏管理"/><Steps items={['选择对象','调整配置','保存','试玩验证']} active={trial?3:dirty?1:2}/><div className="split narrow"><Panel title={word?'角色与规则':'关卡列表'}><div className="records">{objects.map((o,i)=><button key={o} onClick={()=>choose(i)} className={target===i?'selected':''}><b>{o}</b><span>{word?(i?'通用 · 关卡':'磐石 · 角色技能'):'关卡 0'+(i+1)}</span></button>)}</div></Panel><Panel title={objects[target]} action={<Pill>示例配置</Pill>}>
 {tab==='参数与关卡'?<div className="game-fields"><div><label>{name}<input type="number" min="1" max="9" value={draft.n} onChange={e=>update({...draft,n:e.target.value})}/></label><small>可用范围 1–9 次</small><Row label="生效范围">新开的模拟试玩</Row></div><img className="sprite" alt="当前素材" src={asset(arts[draft.image])}/></div>:<div className="choices">{arts.map((art,i)=><button key={art} className={draft.image===i?'selected':''} onClick={()=>update({...draft,image:i})}><img src={asset(art)} alt={'素材 '+(i+1)}/><span>{word?['防守动作','命中动作'][i]:['日景','夜景'][i]}</span></button>)}</div>}
 <div className="controls"><Btn kind="primary" onClick={submit}>保存配置</Btn><Btn icon="play" disabled={dirty} onClick={start}>打开模拟试玩</Btn></div>
 <p aria-live="polite" className="notice">{message}</p>
 {trial&&<div className="trial"><img src={asset(arts[trial.image])} alt="试玩使用的素材"/><div><h3>试玩验证</h3><p>已触发 {Math.min(trial.count,trial.total)} / {trial.total} 次</p><p>{trial.count>trial.total?'达到上限，本次未触发':trial.count?'本次触发成功':'等待第一次触发'}</p><Btn disabled={trial.count>trial.total} onClick={step}>模拟触发一次</Btn></div></div>}</Panel></div></>
}

