import {DemoGameFrame} from './demo/Scenes';
import {demoMode} from './demo/store';
import React,{useCallback,useEffect,useRef,useState} from 'react';
import {Btn} from './shared';
import {api} from './localShared';
import {GameAssets} from './GameAssets';
import {GameEditor} from './GameEditor';

function frameAddress(address,base){
  if(!address)return '';
  try{
    const url=address.startsWith('/')?new URL(address,base):new URL(address);
    return ['http:','https:'].includes(url.protocol)&&url.origin!==location.origin?url.href:'';
  }catch{return ''}
}

export function GameAdminTab({project,assets,onClose}){
  const dialog=useRef(null);
  useEffect(()=>{
    const el=dialog.current;
    el.showModal();
    return ()=>el.close();
  },[]);
  return <dialog ref={dialog} className="game-admin-modal" aria-label="游戏管理"
    onCancel={event=>{event.preventDefault();onClose()}}>
    <header><strong>游戏管理</strong><Btn autoFocus onClick={onClose}>关闭</Btn></header>
    {demoMode?<DemoGameFrame title={project.name+'管理后台'}/>:<iframe className="game-admin-frame" title={(project.chineseName||project.name)+'管理后台'}
      src={'/game-admin/'+project.id+(assets?'?section=assets':'')} referrerPolicy="no-referrer"/>}
  </dialog>;
}

export function ManagedGameAdmin({id}){
  const [settings,setSettings]=useState(null),[runtime,setRuntime]=useState(null);
  const [busy,setBusy]=useState(true),[error,setError]=useState('');
  const [assets,setAssets]=useState(()=>new URLSearchParams(location.search).get('section')==='assets');
  const call=useCallback((action,args={})=>api('projects/'+id+'/'+action,args===null?'GET':'POST',args),[id]);
  useEffect(()=>{
    let live=true;
    async function load(){
      try{
        let state=await call('game-admin',null);
        if(!live)return;
        if(!state.at&&!state.override)state=await call('game-admin',{action:'detect'});
        if(!live)return;
        setSettings(state);
        if((state.override||state.address||'').startsWith('/')){
          const service=await call('runtime',null);
          if(live)setRuntime(service);
        }
      }catch(e){if(live)setError(e.message)}
      finally{if(live)setBusy(false)}
    }
    load();
    return ()=>{live=false};
  },[call]);
  async function start(){
    setBusy(true);setError('');
    try{setRuntime(await call('start'))}catch(e){setError(e.message)}finally{setBusy(false)}
  }
  const address=settings?.override||settings?.address||'';
  const url=frameAddress(address,runtime?.url);
  if(!settings&&busy)return <main className="managed-game-admin game-editor"><p role="status">正在读取当前游戏的管理入口…</p></main>;
  if(settings&&!address)return <GameEditor id={id} assetCall={call} assets={assets} setAssets={setAssets}/>;
  return <main className="managed-game-admin game-editor">
    <header><h1>{settings?.project?.name||'游戏管理'}</h1></header>
    <div className="game-editor-layout"><nav aria-label="后台管理分类">
      <button aria-current={!assets?'page':undefined} onClick={()=>setAssets(false)}>游戏后台</button>
      <button aria-current={assets?'page':undefined} onClick={()=>setAssets(true)}>素材管理</button>
    </nav>
    <section hidden={assets}>
      {busy&&<p role="status">正在读取当前游戏的管理入口…</p>}
      {error&&<p role="alert">{error}</p>}
      {!busy&&address&&!url&&<p>{address.startsWith('/')?'启动游戏的本地网页服务后可打开后台。':'此地址无法作为游戏后台打开。'} {address.startsWith('/')&&<Btn onClick={start}>启动游戏</Btn>}</p>}
      {url&&<iframe className="game-admin-frame" src={url} title="游戏自带后台" referrerPolicy="no-referrer"
        sandbox="allow-forms allow-scripts allow-same-origin allow-downloads allow-popups"/>}
    </section>
    {assets&&<GameAssets id={id} call={call}/>}
    </div>
  </main>;
}
