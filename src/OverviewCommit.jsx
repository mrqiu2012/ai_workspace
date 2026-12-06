import React,{useRef,useState} from 'react';
import {Btn,Row} from './shared';

const statusName={A:'新增',M:'修改',D:'删除',R:'重命名',C:'复制',T:'类型变化','?':'新增'};

export function OverviewCommit({git,call,refresh,showAction=true,workspace=false,summary=false,openGit}){
  const [plan,setPlan]=useState(null),[message,setMessage]=useState('');
  const [error,setError]=useState(''),[result,setResult]=useState(null),[busy,setBusy]=useState(false);
  const locked=useRef(false);
  if(!git.available)return null;
  async function act(task){
    if(locked.current)return;
    locked.current=true;setBusy(true);setError('');
    try{await task()}catch(e){setError(e.message)}finally{locked.current=false;setBusy(false)}
  }
  async function preview(){
    const value=await call('commit-plan');
    setPlan(value);setMessage(value.message);setResult(null);
  }
  async function submit(){
    const receipt=await call('commit',{token:plan.token,message});
    setResult(receipt);setPlan(null);
    await refresh();
  }
  if(summary)return <div className="overview-commit">
    <Btn disabled={busy} onClick={()=>{openGit();if(!plan)act(preview)}}>{busy?'读取中…':plan?'查看提交范围':'提交版本'}</Btn>
  </div>;
  const Toolbar=workspace?'div':React.Fragment;
  return <div className="overview-commit">
    <Toolbar {...(workspace?{className:'git-current'}:{})}>
      {workspace?<dl><div><dt>当前分支</dt><dd>{git.branch||'分离 HEAD'}</dd></div>
        <div><dt>本地版本</dt><dd><code>{(result?.head||git.head)?.slice(0,10)||'首次提交'}</code></dd></div></dl>
        :<Row label="本地版本">{(result?.head||git.head)?.slice(0,10)||'首次提交'}</Row>}
      {showAction&&!plan&&<Btn kind={workspace?'primary':''} disabled={busy} onClick={()=>act(preview)}>{busy?'读取中…':'提交最新版本'}</Btn>}
    </Toolbar>
    {plan&&<div className="commit-preview">
      {plan.reason?<p role="status">{plan.reason}</p>:<>
        <p>提交到 <strong>{plan.branch}</strong> · {plan.mode==='staged'?'仅提交已暂存的改动':'提交当前工作区改动，含新增文件'}</p>
        <details><summary>本次提交文件 · {plan.files.length} 个</summary><ul>{plan.files.map(f=><li key={f.path}><span>{statusName[f.xy[plan.mode==='staged'?0:1]]||'变更'}</span> {f.from&&f.from+' → '}{f.path}</li>)}</ul></details>
        <label>提交说明<input value={message} onChange={e=>setMessage(e.target.value)} maxLength={500}/></label>
      </>}
      <div className="local-controls">{!plan.reason&&<Btn kind="primary" disabled={busy||!message.trim()} onClick={()=>act(submit)}>{busy?'提交中…':'确认本地提交'}</Btn>}
      <Btn disabled={busy} onClick={()=>{setPlan(null);setError('')}}>{plan.reason?'关闭':'取消'}</Btn></div>
    </div>}
    {result&&<p role="status">已提交到 {result.branch} · <code>{result.head.slice(0,10)}</code></p>}
    {error&&<p role="alert">{error} {plan&&<button onClick={()=>act(preview)} disabled={busy}>刷新提交范围</button>}</p>}
  </div>;
}
