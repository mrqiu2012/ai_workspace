import React,{useCallback,useEffect,useState} from 'react';
import {api} from './localShared';
import {Btn} from './shared';
import {GameAssets} from './GameAssets';

function Parameter({field,value,onChange,disabled}){
  const common={value,disabled,onChange:e=>onChange(e.target.value)};
  if(Array.isArray(field.value))return <fieldset className="game-choices"><legend>{field.label}</legend>{field.options.map(option=><label key={option}>
    <input type="checkbox" checked={value.includes(option)} disabled={disabled} onChange={e=>onChange(e.target.checked?[...value,option]:value.filter(v=>v!==option))}/>{option}</label>)}</fieldset>;
  return <label className="game-parameter"><span>{field.label}{field.unit&&<small>{field.unit}</small>}</span>
    {typeof field.value==='boolean'?<span className="game-toggle"><input type="checkbox" checked={value} disabled={disabled} onChange={e=>onChange(e.target.checked)}/>{value?'已开启':'已关闭'}</span>:
      field.options.length?<select {...common}>{field.options.map(v=><option key={v}>{v}</option>)}</select>:
      typeof field.value==='number'?<input {...common} type="number" required step="any" min={field.min??undefined} max={field.max??undefined}/>:
      <input {...common} maxLength={1024}/>}
  </label>;
}

function RecordForm({group,row,busy,onSave,onDirty}){
  const [draft,setDraft]=useState({});
  function change(field,value){
    const next={...draft,[field.id]:value};
    if(JSON.stringify(value)===JSON.stringify(field.value)||(typeof field.value==='number'&&value!==''&&Number(value)===field.value))delete next[field.id];
    setDraft(next);onDirty(Object.keys(next).length>0);
  }
  const modified=Object.keys(draft).length;
  return <form onSubmit={async e=>{
    e.preventDefault();
    if(busy||!modified)return;
    const changes=row.fields.filter(f=>Object.hasOwn(draft,f.id)).map(f=>({id:f.id,value:typeof f.value==='number'?Number(draft[f.id]):draft[f.id]}));
    if(await onSave(changes)){setDraft({});onDirty(false)}
  }}>
    <div className="game-parameter-grid">{row.fields.map(f=><Parameter key={f.id} field={f} disabled={busy}
      value={Object.hasOwn(draft,f.id)?draft[f.id]:f.value} onChange={v=>change(f,v)}/>)}</div>
    <div className="game-save-bar"><span>{group.effect}</span><Btn kind="primary" type="submit" disabled={!modified||busy}>{busy?'保存中…':'保存更改'}</Btn></div>
  </form>;
}

export function GameEditor({id,assetCall,assets,setAssets}){
  const [data,setData]=useState(null),[gid,setGroup]=useState(''),[rid,setRow]=useState('');
  const [loading,setLoading]=useState(true),[saving,setSaving]=useState(false),[dirty,setDirty]=useState(false);
  const [error,setError]=useState(''),[message,setMessage]=useState('');
  const call=useCallback((action,args={})=>api('projects/'+id+'/game-admin','POST',{action,...args}),[id]);
  useEffect(()=>{
    let live=true;
    call('editor').then(value=>{if(live){setData(value);document.title=value.name+' · 游戏管理'}},e=>{if(live)setError(e.message)}).finally(()=>{if(live)setLoading(false)});
    return ()=>{live=false};
  },[call]);
  const groups=data?.forms||[],group=groups.find(g=>g.id===gid)||groups[0];
  const row=group?.rows.find(r=>r.id===rid)||group?.rows[0];
  function leave(){return !dirty||window.confirm('放弃尚未保存的更改？')}
  async function refresh(generate){
    if(!leave())return;
    setLoading(true);setError('');setMessage('');
    try{setData(await call(generate?'regenerate':'editor'));setDirty(false)}catch(e){setError(e.message)}finally{setLoading(false)}
  }
  async function save(changes){
    setSaving(true);setError('');setMessage('');
    let stored=false;
    try{
      await call('save-record',{group:group.id,row:row.id,revision:group.revision,schema:group.schema,changes});
      stored=true;setMessage('已保存');
      setData(await call('editor'));return true;
    }catch(e){setError((stored?'已写入，刷新数据时出错：':'')+e.message);return stored}
    finally{setSaving(false)}
  }
  return <main className="managed-game-admin game-editor">
    <header><h1>{data?.name||'游戏管理'}</h1>{data&&!assets&&<Btn disabled={loading||saving} onClick={()=>refresh(false)}>刷新数据</Btn>}</header>
    {error&&!assets&&<p role="alert">{error} <Btn disabled={loading||saving} onClick={()=>refresh(!data)}>重试</Btn></p>}
    <div className="game-editor-layout"><nav aria-label="后台管理分类">
      {groups.map(g=><button key={g.id} aria-current={!assets&&g.id===group?.id?'page':undefined} disabled={saving}
        onClick={()=>{if(group?.id!==g.id){if(!leave())return;setGroup(g.id);setRow('');setDirty(false);setError('');setMessage('')}setAssets(false)}}>{g.title}</button>)}
      {!groups.length&&<button aria-current={!assets?'page':undefined} onClick={()=>setAssets(false)}>游戏设置</button>}
      <button aria-current={assets?'page':undefined} disabled={saving} onClick={()=>setAssets(true)}>素材管理</button>
    </nav>
    {assets&&<GameAssets id={id} call={assetCall}/>}
    {loading?!assets&&<p role="status">正在读取游戏配置，首次打开时由 Codex 生成管理页…</p>:group&&row&&
      <section hidden={assets}><header><h2>{group.title}</h2>{group.rows.length>1&&<select aria-label="选择管理对象" value={row.id} disabled={saving} onChange={e=>{if(leave()){setRow(e.target.value);setDirty(false);setError('');setMessage('')}}}>
        {group.rows.map(r=><option key={r.id} value={r.id}>{r.name}</option>)}</select>}</header>
        <RecordForm key={group.id+':'+row.id+':'+group.revision} group={group} row={row} busy={saving} onSave={save} onDirty={setDirty}/>
        {message&&<p role="status" className="game-saved">{message}</p>}
      </section>}</div>
    {data&&!loading&&!assets&&<footer><button disabled={saving} onClick={()=>refresh(true)}>重新生成管理项</button></footer>}
  </main>;
}
