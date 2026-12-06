import React,{useEffect,useRef,useState} from 'react';
import {Btn,Icon} from './shared';

function changeLabel(xy){
  if(xy==='??')return '新增';
  if(['DD','AU','UD','UA','DU','AA','UU'].includes(xy))return '冲突';
  if(xy.includes('R'))return '重命名';
  if(xy.includes('D'))return '删除';
  if(xy.includes('A'))return '新增';
  if(xy.includes('C'))return '复制';
  return '修改';
}

export function GitChanges({call,git,onRead}){
  const [data,setData]=useState(null),[error,setError]=useState(''),[reload,setReload]=useState(0);
  const [selected,select]=useState(null),[preview,setPreview]=useState(null);
  const serial=useRef(0);
  useEffect(()=>{
    let live=true;
    serial.current++;select(null);setPreview(null);setData(null);setError('');
    call('git-changes',null).then(value=>{if(live){setData(value);onRead({git,count:value.files.length})}},e=>{if(live)setError(e.message)});
    return ()=>{live=false;serial.current++};
  },[call,git,reload,onRead]);
  async function show(file){
    const id=++serial.current;
    if(selected===file){select(null);return}
    select(file);setPreview(null);
    try{
      const value=await call('git-diff?file='+encodeURIComponent(file),null);
      if(id===serial.current)setPreview(value);
    }catch(e){if(id===serial.current)setPreview({message:e.message})}
  }
  return <div className="git-inspection">
    <section className="git-files">
    <div className="git-list-heading"><h3>文件变更{data&&<span className="git-count">{data.files.length}</span>}</h3><Btn onClick={()=>setReload(n=>n+1)}>刷新</Btn></div>
    {error&&<p role="alert">{error}</p>}
    {!error&&!data&&<p role="status">正在读取 Git 记录…</p>}
    {data&&<>
      {data.files.length===0?<p>工作区干净</p>:<ul className="git-change-list">{data.files.map(f=><li key={f.path}>
        <button aria-expanded={selected===f.path} onClick={()=>show(f.path)}><small>{changeLabel(f.xy)}</small><span>{f.from&&f.from+' → '}{f.path}</span><Icon name="caret-right" size={12}/></button>
        {selected===f.path&&<div className="git-diff">{!preview?<p>正在读取差异…</p>:<>
          {preview.message&&<p>{preview.message}</p>}
          {preview.parts?.map(part=><section key={part.label}><b>{part.label}</b><pre>{part.text}</pre>{part.truncated&&<small>仅显示前 64 KiB</small>}</section>)}
        </>}</div>}
      </li>)}</ul>}
    </>}
    </section>
    <section className="git-recent"><h3>最近提交</h3>
    {data?<>
      {data.commits.length?<ul className="git-history">{data.commits.map(c=><li key={c.hash}><strong>{c.subject}</strong><small><code>{c.hash.slice(0,8)}</code> · <time dateTime={c.at}>{new Date(c.at).toLocaleDateString('zh-CN')}</time></small></li>)}</ul>:<p>暂无提交</p>}
    </>:<p>{error?'记录未加载':'正在读取…'}</p>}
    </section>
    {!!git.worktrees?.length&&<details className="git-refs"><summary>分支与工作树</summary>
      {git.branches?.filter(b=>b.ref.startsWith('refs/heads/')).map(b=><p key={b.ref}>{b.name} · <code>{b.oid.slice(0,8)}</code></p>)}
      {git.worktrees.map(t=><p key={t.path}>{t.branch} · {t.path}</p>)}
    </details>}
  </div>;
}
