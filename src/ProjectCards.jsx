import {addressText} from './demo/store';
import React,{useEffect,useRef,useState} from 'react';
import {api,ProjectIcon,ActivityBadge} from './localShared';
import {Icon} from './shared';

function AddressRow({label,url,empty}){
  return <div><dt>{label}</dt><dd>{url
    ?<a href={url} target="_blank" rel="noopener noreferrer" title={addressText(url)} aria-label={label+' '+addressText(url)}>{addressText(url)}</a>
    :empty}</dd></div>;
}

function RuntimeFooter({project,service,working,act,error}){
  const active=service?.status==='运行中';
  const desktop=service?.kind==='desktop';
  const transition=working||(['启动中','停止中'].includes(service?.status)?service.status:'');
  const websiteUrl=service&&Object.hasOwn(service,'websiteUrl')?service.websiteUrl:project.websiteUrl;
  const state=(transition==='启动中'&&service?.stage)||transition||(!service?'读取中…':active?'运行中':error?'操作未完成':service.failed?'启动失败':service.status==='已停止'?'已停止':'未由工作台启动');
  return <><dl className="project-addresses">
    <AddressRow label="本地地址" url={service?.url} empty={desktop?'桌面客户端':!service?'待读取':transition||'暂无地址'}/>
    <AddressRow label="线上地址" url={websiteUrl} empty="未识别"/>
  </dl><div className="cardfoot home-runtime">
    <span className="home-status" data-active={active} role="status" title={error||(service?.failed&&service.reason)||state}>{state}</span>
    <div className="home-run-actions">
      <button className="home-run" disabled={!service||Boolean(transition)} onClick={()=>act(project.id,active?'stop':'start')}>
        {transition|| (active?'停止':desktop?'启动客户端':'启动')}
      </button>
    </div>
  </div></>;
}

function spaceLabel(bytes){
  if(!Number.isFinite(bytes))return '占用未知';
  if(bytes>=1024**3)return (bytes/1024**3).toFixed(2)+' GiB';
  if(bytes>=1024**2)return (bytes/1024**2).toFixed(1)+' MiB';
  return Math.ceil(bytes/1024)+' KiB';
}
export function ProjectCards({projects,revision,sizes}){
  const [services,setServices]=useState({});
  const [actions,setActions]=useState({});
  const [errors,setErrors]=useState({});
  const [offline,setOffline]=useState(false);
  const pending=useRef(new Set());
  const epoch=useRef(0);
  useEffect(()=>{
    let live=true,timer;
    async function read(){
      const before=epoch.current;
      try{
        const current=await api('runtimes');
        if(live&&before===epoch.current){setServices(current);setOffline(false)}
      }catch{if(live)setOffline(true)}
      if(live)timer=setTimeout(read,4000);
    }
    read();
    return ()=>{live=false;clearTimeout(timer)};
  },[revision]);
  async function act(id,action){
    if(pending.current.has(id))return;
    pending.current.add(id);epoch.current++;
    setActions(prev=>({...prev,[id]:action==='stop'?'停止中':'启动中'}));
    setErrors(prev=>({...prev,[id]:''}));
    try{
      const current=await api('projects/'+id+'/'+action,'POST',{},action==='start'?{Prefer:'respond-async'}:{});
      setServices(prev=>({...prev,[id]:{...prev[id],...current,failed:false}}));
    }catch(e){setErrors(prev=>({...prev,[id]:e.message}))}
    finally{
      epoch.current++;pending.current.delete(id);
      setActions(prev=>({...prev,[id]:''}));
    }
  }
  return <>{offline&&<p role="status" className="notice">运行状态暂不可用，正在重新连接…</p>}
    <div className="cards local-cards">{projects.map(p=>{
      const href='#/'+p.id,media=p.type==='自媒体';
      return <article key={p.id} className={media ? "card home-project episode-card" : "card home-project"} data-type={p.type}>
        <div className="cardtop">
          {media ? <div className="episode-art"><ProjectIcon key={p.coverUrl||p.iconUrl} project={p}/></div>
            : <ProjectIcon key={p.iconUrl} project={p}/>}
          <div className="card-labels">
            {sizes&&<span className="card-space" title="磁盘占用">{spaceLabel(sizes[p.id])}</span>}
            <ActivityBadge href={href} timestamp={p.lastCodeUpdatedAt} title={p.lastCodeUpdatedAt?'最近代码更新：'+new Date(p.lastCodeUpdatedAt).toLocaleString('zh-CN')+(p.codeActivityPartial?'（部分目录未能读取）':''):p.codeActivityPartial?'未能完整读取代码更新时间':'未发现代码文件'}/>
            <span className="type">{p.temporaryKind||p.type}</span>
          </div>
        </div>
        <h2><a className="home-project-link" href={href} title={'查看项目详情 · '+(p.chineseName||p.name)}>{p.chineseName||p.name}</a></h2>
        {media?<div className="cardfoot"><span>查看选题</span><span className="enter"><Icon name="arrow-right"/></span></div>:
          <RuntimeFooter project={p} service={offline?null:services[p.id]} working={actions[p.id]} error={errors[p.id]} act={act}/>}
      </article>;
    })}</div></>;
}
