import {demoMode} from './demo/store';
import React,{useEffect,useState} from 'react';
import {api} from './localShared';
import {Btn} from './shared';

export function ApiKeys(){
  const [data,setData]=useState(null),[busy,setBusy]=useState(true),[error,setError]=useState(''),[message,setMessage]=useState('');
  const [query,setQuery]=useState(''),[filter,setFilter]=useState('全部'),[editing,setEditing]=useState(null),[value,setValue]=useState('');
  useEffect(()=>{
    let live=true;
    (async()=>{
      const cached=await api('keys');
      if(!live)return;
      const result=cached||await api('keys/scan','POST',{});
      if(live)setData(result);
    })().catch(e=>{if(live)setError(e.message)}).finally(()=>{if(live)setBusy(false)});
    return ()=>{live=false};
  },[]);
  async function run(operation,input,success){
    if(busy)return;
    setBusy(true);setError('');setMessage('');
    try{
      setData(await api('keys/'+operation,'POST',input));
      setEditing(null);setValue('');setMessage(success);
    }catch(e){setError(e.message)}finally{setBusy(false)}
  }
  function edit(id){setEditing(id);setValue('');setError('');setMessage('')}
  const matches=(data?.rows||[]).filter(r=>(filter!=='常用'||r.pinned)&&(filter!=='项目'||r.scope!=='本机')&&(filter!=='本机'||r.scope==='本机')&&
    [r.provider,r.name,r.scope].join(' ').toLowerCase().includes(query.trim().toLowerCase()))
    .sort((a,b)=>Number(b.pinned)-Number(a.pinned)||a.provider.localeCompare(b.provider)||a.name.localeCompare(b.name));
  return <section className="keys-page">
    <div className="keys-heading"><div><h1>API Key 管理</h1>{data&&<small>{data.rows.length} 条配置 · 上次扫描 {new Date(data.at).toLocaleString('zh-CN')}</small>}</div>
      <Btn disabled={busy||!!editing} onClick={()=>run('scan',{},'配置清单已更新')}>{busy?'处理中…':'重新扫描'}</Btn></div>
    <p className="notice">{demoMode?'以下为演示配置。':'扫描工作台环境变量、常用 Shell 配置、Codex 提供方、Claude Code 设置和项目 .env 文件。状态表示本地配置情况。'}</p>
    <div className="keys-tools"><input type="search" aria-label="搜索 Key 配置" placeholder="搜索提供方、变量或项目" value={query} onChange={e=>setQuery(e.target.value)} disabled={!!editing}/>
      <select aria-label="筛选配置" value={filter} onChange={e=>setFilter(e.target.value)} disabled={!!editing}>{['全部','常用','本机','项目'].map(f=><option key={f}>{f}</option>)}</select></div>
    {error&&<p role="alert">{error}</p>}{message&&<p role="status">{message}</p>}
    {!!data?.skipped&&<p className="notice">本次有 {data.skipped} 个来源未能读取。</p>}
    {busy&&!data&&<p role="status">正在读取 API Key 配置清单…</p>}
    {data&&!matches.length&&<p className="empty">{data.rows.length?'没有符合筛选条件的配置':'在本次扫描范围内未发现 API Key 配置'}</p>}
    {!!matches.length&&<div className="keys-list"><table aria-label="API Key 配置列表">
      <thead><tr>{['提供方','变量名','所属项目','状态','操作'].map(label=><th key={label} scope="col">{label}</th>)}</tr></thead>
      <tbody>{matches.map(r=><React.Fragment key={r.id}><tr className="key-row">
        <td data-label="提供方">{r.provider}</td><th scope="row" data-label="变量名">{r.name}</th>
        <td data-label="所属项目">{r.scope}</td>
        <td data-label="状态"><span className={'key-state'+(r.status==='已配置'?' configured':'')}>{r.status}</span></td>
        <td><div className="key-actions"><Btn disabled={busy||!!editing} aria-pressed={r.pinned} onClick={()=>run('pin',{id:r.id,pinned:!r.pinned},r.pinned?'已取消常用':'已标为常用')}>{r.pinned?'★ 常用':'☆ 常用'}</Btn>
          {r.editable&&<Btn disabled={busy||!!editing} onClick={()=>edit(r.id)}>更换 Key</Btn>}</div></td>
      </tr>{editing===r.id&&<tr><td colSpan={5}><form className="key-editor" onSubmit={e=>{e.preventDefault();if(value)run('replace',{id:r.id,revision:r.revision,value},'新 Key 已写入配置文件并核验')}}>
        <label>新 API Key<input type="password" autoComplete="new-password" autoFocus required maxLength={4096} value={value} onChange={e=>setValue(e.target.value)} disabled={busy}/></label>
        <Btn type="button" disabled={busy} onClick={()=>edit(null)}>取消</Btn><Btn kind="primary" type="submit" disabled={busy||!value}>确认更换</Btn>
      </form></td></tr>}</React.Fragment>)}</tbody>
    </table></div>}
  </section>;
}
