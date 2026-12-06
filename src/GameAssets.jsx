import React,{useEffect,useRef,useState} from 'react';
import {Btn} from './shared';

const importFormats={地图:'.png,.jpg,.jpeg,.webp,.tmx,.tmj,.ldtk,.json',图片:'.png,.jpg,.jpeg,.webp,.svg',动效:'.gif,.png,.webp,.mp4,.webm,.json',音乐:'.mp3,.ogg,.wav,.m4a,.flac',音效:'.mp3,.ogg,.wav,.m4a,.flac'};
const pageSize=24;
const fileName=item=>item.title||item.path.split('/').at(-1);
const fileUrl=(id,item)=>'/game-asset-file/'+id+'/'+item.id+'?v='+encodeURIComponent(item.revision);
const size=bytes=>bytes<1024*1024?Math.ceil(bytes/1024)+' KB':(bytes/1024/1024).toFixed(1)+' MB';

const referenceLabels={used:'已引用','not-found':'未发现引用',possible:'待核实',unknown:'待核实',pending:'待检测'};
function ReferenceTag({item}){
  const status=item.reference?.status||'pending';
  return <span className={'asset-reference '+status}>{referenceLabels[status]}</span>;
}
function applyReferences(items,updates){
  return updates?items.map(i=>updates[i.id]?{...i,reference:updates[i.id]}:i):items;
}

function AssetDialog({id,item,onClose,onSaved,onDeleted}){
  const dialog=useRef(null),picker=useRef(null),lock=useRef(false);
  const [file,setFile]=useState(null),[busy,setBusy]=useState(false),[note,setNote]=useState(''),[error,setError]=useState('');
  const [excerpt,setExcerpt]=useState(''),[mode,setMode]=useState(''),[goal,setGoal]=useState('');

  const url=fileUrl(id,item);
  useEffect(()=>{const el=dialog.current;el.showModal();return ()=>el.close()},[]);
  useEffect(()=>{
    if(item.kind!=='text')return;
    const controller=new AbortController();
    fetch(url,{headers:{Range:'bytes=0-8191'},signal:controller.signal}).then(async r=>{
      if(!r.ok)throw Error('预览读取失败，请重新扫描。');
      return r.text();
    }).then(setExcerpt,e=>{if(!controller.signal.aborted)setError(e.message)});
    return ()=>controller.abort();
  },[url,item.kind]);
  function choose(mode){
    setMode(mode);setNote('');setError('');setFile(null);
  }
  async function apply(action){
    if(lock.current)return;
    lock.current=true;setBusy(true);setError('');setNote('');
    try{
      const params=new URLSearchParams({id:item.id,revision:item.revision});
      const upload=action==='replace';
      const endpoint=action==='delete'?'trash-asset':action+'-asset';
      const r=await fetch('/api/projects/'+id+'/'+endpoint+'?'+params,{method:'POST',
        headers:{'X-Workbench':'local','Content-Type':upload?'application/octet-stream':'application/json'},
        body:upload?file:JSON.stringify(action==='edit'?{goal:goal.trim()}:{})});
      const result=await r.json();
      if(!r.ok)throw Error(result.error||'操作失败');
      if(action==='delete'){onDeleted(result.referenceUpdates);return}
      onSaved(result.item,result.referenceUpdates);setMode('');setFile(null);setGoal('');
      setNote(action==='edit'?'已保存并核验。'+result.summary:'已替换并核验。');
    }catch(e){setError(e.message)}finally{lock.current=false;setBusy(false)}
  }
  return <dialog ref={dialog} className="game-asset-dialog" aria-labelledby="asset-title" onCancel={e=>{e.preventDefault();if(!lock.current)onClose()}}>
    <header><h2 id="asset-title">{fileName(item)}</h2><Btn disabled={busy} onClick={onClose}>关闭</Btn></header>
    <small>{item.path}{item.kind==='record'?' · 第 '+item.line+' 行':' · '+size(item.size)}</small>
    {item.kind!=='record'&&<div className="asset-reference-detail">
      <ReferenceTag item={item}/>
      {item.reference?.sources?.length>0?<details><summary>查看引用线索</summary>{item.reference.sources.map(s=><p key={s.path+':'+s.line}><code>{s.path}</code> · 第 {s.line} 行</p>)}</details>
        :<small>{!item.reference?'重新扫描素材可核对引用。':item.reference.status==='unknown'?'部分来源未能核对。':'已检查的源码与配置中未找到明确引用，运行时仍可能动态加载。'}</small>}
    </div>}
    <div className="asset-preview" key={url}>
      {item.kind==='record'?<div><p>{item.description}</p><pre>{item.evidence}</pre></div>:item.kind==='image'?<img src={url} alt={fileName(item)}/>:item.kind==='audio'?<audio controls preload="metadata" src={url}/>:item.kind==='video'?<video controls preload="metadata" src={url}/>:<pre>{excerpt}</pre>}
    </div>
    {item.linkedRoot&&<p className="notice">共享素材，修改会影响使用此文件的游戏。</p>}
    {item.kind!=='record'&&<footer className="asset-controls">
      <input hidden ref={picker} type="file" accept={'.'+item.ext} onChange={e=>{
        const chosen=e.target.files[0];e.target.value='';
        if(!chosen)return;
        choose('replace');
        if(!chosen.name.toLowerCase().endsWith('.'+item.ext)||chosen.size>64*1024*1024){setError('请选择相同扩展名、64 MB 以内的文件。');return}
        setFile(chosen);
      }}/>
      {!mode&&<>
        <Btn disabled={busy} onClick={()=>choose('edit')}>编辑素材</Btn>
        <Btn disabled={busy} onClick={()=>picker.current.click()}>上传替换</Btn>
        <Btn kind="asset-delete" disabled={busy} onClick={()=>choose('delete')}>删除素材</Btn>
      </>}
      {mode&&<div className="asset-operation">
        {mode==='edit'&&<label>编辑要求<textarea autoFocus rows={3} maxLength={3000} value={goal} disabled={busy}
          onChange={e=>setGoal(e.target.value)} placeholder="描述你希望怎样修改这份素材"/></label>}
        {mode==='replace'&&file&&<p>用 {file.name} 替换当前素材？</p>}
        {mode==='delete'&&<p>将「{fileName(item)}」移入回收站？</p>}
        <div className="asset-actions"><Btn disabled={busy} onClick={()=>choose('')}>取消</Btn>
        <Btn kind="primary" disabled={busy||(mode==='edit'&&!goal.trim())||(mode==='replace'&&!file)} onClick={()=>apply(mode)}>
          {busy?(mode==='delete'?'正在移入回收站…':'Codex 执行中…'):mode==='edit'?'交给 Codex 执行':mode==='replace'?'确认替换':'确认删除'}</Btn></div>
      </div>}
    </footer>}
    {note&&<p className="asset-result" role="status">{note}</p>}
    {error&&<p role="alert">{error}</p>}
  </dialog>;
}

export function GameAssets({id,call}){
  const [data,setData]=useState(null),[busy,setBusy]=useState(true),[error,setError]=useState('');
  const [category,setCategory]=useState(''),[search,setSearch]=useState(''),[page,setPage]=useState(0),[selected,setSelected]=useState(null);
  const [refresh,rescan]=useState(0),[importing,setImporting]=useState(false),[importNote,setImportNote]=useState('');
  const [chooseType,setChooseType]=useState(false),[importType,setImportType]=useState('图片');
  const importPicker=useRef(null),importLock=useRef(false);
  useEffect(()=>{
    let live=true;
    setBusy(true);setError('');
    (async()=>{
      let value=refresh?null:await call('game-assets',null);
      if(!value?.contentVersion&&live)value=await call('game-assets');
      if(live)setData(value);
    })().catch(e=>{if(live)setError(e.message)}).finally(()=>{if(live)setBusy(false)});
    return ()=>{live=false};
  },[call,refresh]);
  const items=data?.items||[];
  const sectionOf=i=>i.section||i.category;
  const categories=[...new Set(items.map(sectionOf))];
  const active=categories.includes(category)?category:categories[0];
  const filtered=items.filter(i=>sectionOf(i)===active&&(fileName(i)+' '+i.path).toLowerCase().includes(search.trim().toLowerCase()));
  const pages=Math.max(1,Math.ceil(filtered.length/pageSize)),current=Math.min(page,pages-1);
  const item=items.find(i=>i.id===selected);
  function chooseImport(){
    const types=[...new Set(items.filter(i=>sectionOf(i)===active&&i.category).map(i=>i.category))];
    if(types.length===1){
      setImportType(types[0]);setChooseType(false);
      importPicker.current.accept=importFormats[types[0]];
      importPicker.current.click();
    }else setChooseType(v=>!v);
  }
  async function add(file){
    if(!file||importLock.current)return;
    setError('');setImportNote('');
    if(file.size>64*1024*1024){setError('单个素材最大为 64 MB。');return}
    importLock.current=true;setImporting(true);
    try{
      const params=new URLSearchParams({category:importType,name:file.name,section:active||''});
      const r=await fetch('/api/projects/'+id+'/import-asset?'+params,{method:'POST',headers:{'X-Workbench':'local','Content-Type':'application/octet-stream'},body:file});
      const result=await r.json();
      if(!r.ok)throw Error(result.error||'导入失败');
      setData(d=>({...d,items:[result.item,...applyReferences(d.items.filter(i=>i.id!==result.item.id),result.referenceUpdates)]}));
      setCategory(sectionOf(result.item));setChooseType(false);setPage(0);setSearch('');setImportNote('已导入 '+result.item.path);
    }catch(e){setError(e.message)}finally{importLock.current=false;setImporting(false)}
  }
  return <section className="panel game-assets"><header><h2>素材管理</h2><div className="asset-actions"><Btn disabled={busy||importing} onClick={()=>rescan(n=>n+1)}>{busy?'扫描中…':'重新扫描素材'}</Btn><Btn kind="primary" disabled={!data||busy||importing} onClick={chooseImport}>{importing?'导入中…':'导入素材'}</Btn></div></header>
    {chooseType&&<div className="asset-actions"><label>导入类型 <select value={importType} onChange={e=>setImportType(e.target.value)}>{Object.keys(importFormats).map(type=><option key={type}>{type}</option>)}</select></label><Btn disabled={importing} onClick={()=>importPicker.current.click()}>选择文件</Btn></div>}
    <input hidden ref={importPicker} type="file" accept={importFormats[importType]} onChange={e=>{add(e.target.files[0]);e.target.value=''}}/>
    {importNote&&<p role="status">{importNote}</p>}
    {busy&&<p role="status">Codex 正在核对游戏资源并整理分类…</p>}{error&&<p role="alert">{error}</p>}
    {data&&items.length>0&&<><div className="asset-toolbar"><nav aria-label="素材分类">{categories.map(c=><button type="button" key={c} disabled={importing} aria-pressed={c===active} onClick={()=>{setCategory(c);setPage(0)}}>{c}<small>{items.filter(i=>sectionOf(i)===c).length}</small></button>)}</nav>
      <input aria-label="查找素材" type="search" placeholder="查找名称或路径" value={search} onChange={e=>{setSearch(e.target.value);setPage(0)}}/></div>
      {data.skipped>0&&<p className="notice">{data.skipped} 个目录未能读取</p>}
      <div className="asset-grid">{filtered.slice(current*pageSize,(current+1)*pageSize).map(i=><button key={i.id} onClick={()=>setSelected(i.id)} title={i.path}>
        <span className="asset-thumbnail">{i.kind==='image'?<img src={fileUrl(id,i)} alt="" loading="lazy"/>:<span>{i.kind==='record'?'配置':i.ext.toUpperCase()}</span>}</span>
        <strong>{fileName(i)}</strong>{i.kind==='record'?<small>{i.description}</small>:<span className="asset-card-meta"><small>{size(i.size)}</small><ReferenceTag item={i}/></span>}
      </button>)}</div>
      {!filtered.length&&<p className="notice">{search?'没有匹配的素材':'该分类暂无内容'}</p>}
      {pages>1&&<footer className="asset-pages"><Btn disabled={!current} onClick={()=>setPage(current-1)}>上一页</Btn><span>{current+1} / {pages}</span><Btn disabled={current===pages-1} onClick={()=>setPage(current+1)}>下一页</Btn></footer>}
    </>}
    {!busy&&!error&&data&&!items.length&&<p className="notice">已完成扫描，未找到可核实的素材或玩法配置。</p>}
    {item&&<AssetDialog key={item.id} id={id} item={item} onClose={()=>setSelected(null)} onDeleted={updates=>{
      setData(d=>({...d,items:applyReferences(d.items.filter(v=>v.id!==item.id),updates)}));setSelected(null);setImportNote(fileName(item)+' 已移入回收站。');
    }} onSaved={(updated,updates)=>setData(d=>({...d,items:applyReferences(d.items.map(i=>i.id===updated.id?updated:i),updates)}))}/>}
  </section>;
}
