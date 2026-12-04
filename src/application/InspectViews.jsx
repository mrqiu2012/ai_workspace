import React,{useState} from 'react';
import {Btn,Icon,Panel,Row,ServiceLink,LocalServiceControl} from '../shared';
import {MergeView} from './MergeView';
import {disk,git,localService,remoteService,formatBytes} from './fixtures';

export function DiskView({p,s,run,go,activePath,setPath}){
 const scope=activePath||p.path;
 const data=disk(s),[opened,expand]=useState(()=>scope!==p.path?[scope.split('/')[0]]:[]),[sort,setSort]=useState('占用');
 function analyze(path){
  setPath(path);
  run('cleanup.plan',{path,selected_paths:[path]});
 }
 function choose(node){
  if(node.parent===p.path)expand(opened.includes(node.path)?opened.filter(v=>v!==node.path):[...opened,node.path]);
  setPath(node.path);
 }
 const roots=data.nodes.filter(n=>n.parent===p.path).sort((a,b)=>sort==='增长'?b.delta_bytes-a.delta_bytes:b.allocated_bytes-a.allocated_bytes);
 function treeRow(n,child){
  return <button key={n.path} className={'aw-tree-row '+(child?'child ':'')+(activePath===n.path?'picked':'')} aria-pressed={scope===n.path} onClick={()=>choose(n)}>
   <span>{!child&&<span className={opened.includes(n.path)?'turn':''}><Icon name="caret-right" size={13}/></span>}<Icon name={child?'file':'folder'} size={17}/><b>{n.path.split('/').pop()}</b></span>
   <span className="amount">{formatBytes(n.allocated_bytes)}<i style={{width:Math.max(1,n.share_of_root*100)+'%'}}/></span><span>{n.delta_bytes>0?'+':''}{formatBytes(n.delta_bytes)}</span></button>
 }
 return <div className="aw-disk aw-pair"><Panel title="目录与磁盘" action={<Btn icon="arrows-clockwise" onClick={()=>run('disk.inspect',{path:p.path})}>刷新占用</Btn>}>
 <button className="aw-path" title="查看整个工作区" onClick={()=>setPath(p.path)}><Icon name="folder"/><code>{p.path}</code></button><div className="aw-total"><strong>{formatBytes(data.total_bytes)}</strong><span>目录总占用</span><label>排序 <select value={sort} onChange={e=>setSort(e.target.value)}><option>占用</option><option>增长</option></select></label></div>
 <div className="aw-tree-row head"><span>目录</span><span>占用</span><span>较基线变化</span></div>
 {roots.map(n=><React.Fragment key={n.path}>{treeRow(n,false)}{opened.includes(n.path)&&data.nodes.filter(c=>c.parent===n.path).map(c=>treeRow(c,true))}</React.Fragment>)}
 </Panel>
 <Cleanup key={scope} {...{p,s,run,go,scope,analyze,setPath}}/>
 </div>
}

export function GitView({p,s,run,locate}){
 const info=git(p,s);
 return <div className="aw-pair aw-git">
  <Panel title="分支与工作树" action={<Btn onClick={()=>run('git.inspect')}>刷新 Git</Btn>}>
   {info.branches.map(branch=>{
    const trees=info.worktrees.filter(tree=>branch.worktree_paths.includes(tree.path));
    return <details key={branch.ref} className="aw-git-ref">
     <summary><strong>{branch.ref}</strong><span>{trees.length?trees.map(tree=>tree.status).join(' · '):branch.ref.startsWith('origin/')?'远程引用':'未检出'}</span></summary>
     <Row label="当前提交">{branch.oid}</Row>
     {trees.map(tree=><div className="aw-git-tree" key={tree.path}>
      <Row label="工作树目录">{tree.path}</Row>
      {[[tree.staged,'已暂存'],[tree.unstaged,'未暂存'],[tree.untracked,'未跟踪']].map(([files,label])=>files.length>0&&<Row key={label} label={label}>{files.join('、')}</Row>)}
      {tree.path===p.path&&<Btn onClick={locate}>定位正式目录</Btn>}
     </div>)}
    </details>;
   })}
  </Panel>
  <MergeView p={p} s={s} run={run}/>
 </div>;
}

function ServiceCard({title,environment,service,onCheck,secondary}){
 const url=service.access_url;
 return <section className="panel aw-service-card">
  <header><h2>{title}</h2>{environment}</header>
  <Row label="服务状态">{service.state}</Row>
  <Row label="访问地址">{url?<ServiceLink url={url} label={title}/>:'尚未配置'}</Row>
  <Row label="运行版本">{service.observed_version||(service.state==='已停止'?'—':'未知')}</Row>
  <footer><Btn aria-label={'检查'+title} onClick={onCheck}>检查状态</Btn>{secondary}</footer>
 </section>;
}
function AddressEditor({env,url,run,close}){
 function save(event){
  event.preventDefault();
  const input=event.currentTarget.elements.address;
  let value;
  try{value=new URL(input.value)}catch{}
  if(!value||!['http:','https:'].includes(value.protocol)||value.username||value.password){
   input.setCustomValidity('请输入不含账号密码的 HTTP 或 HTTPS 地址');input.reportValidity();return;
  }
  run('runtime.remote',{env,access_url:value.href,target_ref:env+'/web'});
  close();
 }
 return <form className="panel" onSubmit={save}><label>{env}访问地址<input name="address" type="url" autoFocus required defaultValue={url||''} placeholder="https://" onInput={e=>e.target.setCustomValidity('')}/></label>
  <div className="controls"><Btn>保存地址</Btn><Btn type="button" onClick={close}>取消</Btn></div></form>;
}
export function Runtime({p,s,run,locate}){
 const [env,setEnv]=useState('正式环境'),[editing,setEditing]=useState(false);
 const local=localService(p,s).services[0],remote=remoteService(p,s,env);
 const server=remote.services[0];
 const environment=<select aria-label="服务器环境" value={env} onChange={e=>{setEditing(false);setEnv(e.target.value)}}><option>正式环境</option><option>测试环境</option></select>;
 return <><div className="aw-runtime">
  <ServiceCard title="本地服务" environment={<LocalServiceControl service={local} run={run}/>} service={local} onCheck={()=>run('runtime.local')} secondary={<button onClick={locate}>定位目录</button>}/>
  <ServiceCard title="服务器服务" environment={environment} service={remote.connection_state==='不可达'?{...server,state:'不可达'}:server} onCheck={()=>run('runtime.remote',{env,target_ref:env+'/web'})} secondary={<button onClick={()=>setEditing(true)}>{server.access_url?'编辑地址':'设置地址'}</button>}/>
 </div>{editing&&<AddressEditor env={env} url={server.access_url} run={run} close={()=>setEditing(false)}/>}</>;
}
function Cleanup({p,s,run,go,scope,analyze,setPath}){
 const plan=s.cleanupPlan?.scope===scope?s.cleanupPlan:null;
 const result=s.cleanResult?.scope===scope?s.cleanResult:null;
 const candidates=plan?.items.filter(item=>item.eligible)||[];
 const bytes=candidates.reduce((total,item)=>total+item.bytes,0);
 const skipped=result?.items.filter(item=>item.outcome==='跳过')||[];
 const working=s.pending?.action==='cleanup.plan'||s.pending?.action==='cleanup.apply';
 return <section className="panel aw-clean" aria-label="清理空间">
  <header><h2>清理空间</h2>{scope!==p.path&&<button className="aw-root-link" onClick={()=>setPath(p.path)}>查看整个工作区</button>}</header>
  <p className="aw-muted">当前范围 · <code>{scope===p.path?'整个工作区':scope}</code></p>
  {working?<p role="status">{s.pending.action==='cleanup.plan'?'正在检测所选目录…':'正在清理并复测占用…'}</p>:result?<div>
   <strong role="status">实际释放 {formatBytes(result.volume_free_delta_bytes)}</strong>
   <p>目录占用减少 {formatBytes(-result.directory_delta_bytes||0)}</p>
   {skipped.length?<><h4>已跳过 · {skipped.length} 项</h4>{skipped.map(item=><div className="aw-block" key={item.id}><code>{item.id}</code><small>{item.reason}</small></div>)}</>:<p>本次没有跳过项。</p>}
   {result.items.some(item=>item.outcome==='已清理')&&<details><summary>已清理的路径</summary>{result.items.filter(item=>item.outcome==='已清理').map(item=><Row key={item.id} label={item.id}>{formatBytes(item.before_bytes-item.after_bytes)}</Row>)}</details>}
   <Btn onClick={()=>analyze(scope)}>重新检测</Btn>
  </div>:plan?<div className="aw-clean-plan">
   <h4>检测建议</h4>
   <p role="status">{candidates.length?'建议清理 '+candidates.length+' 项，预计释放 '+formatBytes(bytes)+'。':'当前范围无需清理。'}</p>
   {plan.items.length>0&&<ul className="aw-clean-items">{plan.items.map(item=><li key={item.id}>
    <div><code>{item.path}</code><span>{formatBytes(item.bytes)}</span></div>
    <small>{item.eligible?'建议清理':'建议保留'} · {item.reason}</small>
   </li>)}</ul>}
   {bytes>0&&<Btn kind="dark" onClick={()=>run('cleanup.apply',{plan_id:plan.plan_id,path:scope,selected_ids:candidates.map(item=>item.id)})}>确认清理 {formatBytes(bytes)}</Btn>}
  </div>:<Btn onClick={()=>analyze(scope)}>检测可清理内容</Btn>}
  {(scope===p.path||scope==='.git')&&!s.merge.retired&&!s.merge.treeRemoved&&<p className="aw-muted">已有工作树含独有文件。<button className="aw-root-link" onClick={()=>go('Git 工作区')}>前往 Git 工作区核对</button></p>}
 </section>;
}
