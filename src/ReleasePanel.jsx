import React,{useRef,useState} from 'react';
import {Btn,Panel,Row} from './shared';

export function ReleasePanel({call,onReceipt}){
  const [plan,setPlan]=useState(null),[receipt,setReceipt]=useState(null);
  const [busy,setBusy]=useState(''),[error,setError]=useState('');
  const lock=useRef(false);
  async function act(target){
    if(lock.current)return;
    lock.current=true;setError('');setReceipt(null);setBusy(target?'发布中…':'正在准备…');setPlan(null);
    try{
      if(target){
        const result=await call('confirm-release',{id:target.id});
        setReceipt(result);onReceipt(result);
      }else setPlan(await call('prepare-release'));
    }catch(e){setError(e.message)}finally{lock.current=false;setBusy('')}
  }
  return <Panel title="发布版本" action={<Btn kind="primary" disabled={!!busy} onClick={()=>act()}>{busy||'准备发布'}</Btn>}>
    {busy&&<p role="status">{busy==='发布中…'?'Codex 正在执行并核验发布结果。':'Codex 正在核对变更、发布目标和部署说明。'}</p>}
    {!plan&&!receipt&&!busy&&!error&&<p>先核对发布内容和目标，确认后执行。</p>}
    {error&&<p role="alert">{error}</p>}
    {plan&&<><p>{plan.summary}</p>{plan.targets.map(t=><section className="release-target" key={t.id}>
      <h3>{t.label}</h3><Row label="发布到">{t.destination}</Row><p>{t.scope}</p>
      <details><summary>核验方式与依据</summary><p>{t.verification}</p><code>{t.source}</code></details>
      <Btn onClick={()=>act(t)}>确认发布 · {t.label}</Btn>
    </section>)}</>}
    {receipt&&<div role="status"><strong>{receipt.outcome}</strong><p>{receipt.destination} · {receipt.verification}</p></div>}
  </Panel>;
}
