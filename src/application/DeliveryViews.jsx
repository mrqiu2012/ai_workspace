import React, {useState} from 'react';
import {Btn, Icon, Panel, Pill, Row} from '../shared';
import {formatBytes, revision} from './fixtures';

import {artifactKind} from './deliveryScan';

const verdicts = {matched:'验证通过', mismatch:'版本不匹配', unknown:'未能核验', pending:'待验证'};

function RecentRecords({items,children}){
  if(!items.length)return <p className="aw-muted">暂无记录</p>;
  return <>{children(items[0])}{items.length>1&&<details><summary>更早记录 · {items.length-1}</summary>{items.slice(1).map(children)}</details>}</>;
}

function Build({p,s,run,base,initialKind,canPublish,canDeployPackage}) {
  const packages=s.deliveryScan.packages;
  const [kind,setKind]=useState(initialKind||packages[0]?.kind);
  return <div className="aw-pair"><Panel title="打包">
    <Row label="来源工作区">{p.path}</Row><Row label="分支 / 提交">master · {revision(s)}</Row>
    {packages.length>1&&<label>构建类型<select value={kind} onChange={e=>setKind(e.target.value)}>{packages.map(pkg=><option key={pkg.kind} value={pkg.kind}>{pkg.label}</option>)}</select></label>}
    <div className="controls"><Btn kind="dark" onClick={()=>run('delivery.build',{operation_id:'build',package_kind:kind,source_state:revision(s)})}>开始打包</Btn></div>
  </Panel><Panel title="构建产物"><RecentRecords items={s.builds}>{b=><article className="aw-block" key={b.id}>
    <b>{b.name}</b><small>{b.version} · {formatBytes(b.bytes)}</small>
    <div className="ship-links">{canPublish&&artifactKind(b)==='client'&&<a href={base+'/release/'+b.id}>发布客户端更新</a>}{canDeployPackage&&artifactKind(b)==='web'&&<a href={base+'/deploy/'+b.id}>部署此包</a>}</div>
  </article>}</RecentRecords></Panel></div>;
}

function ArtifactField({builds,artifact,select,base,kind,canBuild}) {
  if (!builds.length) return <p>暂无{kind==='client'?'客户端安装包':'网站构建包'}。{canBuild&&<a href={base+'/build/'+kind}>前往打包</a>}</p>;
  return <label>构建包<select value={artifact?.id||''} onChange={e=>select(e.target.value)}>
    {!artifact&&<option value="" disabled>原构建包不可用，请重新选择</option>}
    {builds.map(b=><option key={b.id} value={b.id}>{b.name} · {b.version}</option>)}
  </select></label>;
}

function Release({s,artifact,select,base,run,builds,canBuild,targets}) {
  const [channel,setChannel]=useState(targets[0]);
  return <div className="aw-pair"><Panel title="发布客户端更新">
    <ArtifactField kind="client" {...{builds,artifact,select,base,canBuild}}/>
    <label>发布渠道<select value={channel} onChange={e=>setChannel(e.target.value)}>{targets.map(target=><option key={target}>{target}</option>)}</select></label>
    <div className="controls"><Btn kind="dark" disabled={!artifact} onClick={()=>run('delivery.publish',{operation_id:'publish',artifact_id:artifact.id,version:artifact.version,channel,target_ref:channel})}>开始发布</Btn></div>
  </Panel><Panel title="发布记录"><RecentRecords items={s.releases}>{r=><article key={r.release_id} className="aw-block"><b>{r.channel}</b><small>{r.artifact_name||s.builds.find(b=>b.digest===r.artifact_digest)?.name} · {r.version}</small><details><summary>渠道回执</summary><code>{r.receipt}</code></details></article>}</RecentRecords></Panel></div>;
}

function Deploy({p,s,run,artifact,base,packageMode,select,builds,canBuild,canDeploySource,canDeployPackage,title,targets}) {
  const [env,setEnv]=useState(targets[0]);
  function start() {
    run('delivery.deploy',{operation_id:packageMode?'deploy-artifact':'deploy-source',input_kind:packageMode?'已有包':'源码',artifact_id:packageMode?artifact.id:null,env,target_ref:env+'/web'});
  }
  return <div className="aw-pair"><Panel title={title}>
    {canDeploySource&&canDeployPackage&&<nav className="ship-source" aria-label="部署来源"><a href={base+'/deploy'} aria-current={!packageMode?'page':undefined}>当前源码</a><a href={base+'/deploy/'+(builds[0]?.id||'package')} aria-current={packageMode?'page':undefined}>已有构建包</a></nav>}
    {packageMode?<ArtifactField kind="web" {...{builds,artifact,select,base,canBuild}}/>:<><Row label="来源工作区">{p.path}</Row><Row label="分支 / 提交">master · {revision(s)}</Row></>}
    <label>目标环境<select value={env} onChange={e=>setEnv(e.target.value)}>{targets.map(target=><option key={target}>{target}</option>)}</select></label>
    <div className="controls"><Btn kind="dark" disabled={packageMode&&!artifact} onClick={start}>开始部署</Btn></div>
  </Panel><Panel title="部署记录"><RecentRecords items={s.deployments}>{d=><article className="aw-block" key={d.delivery_id}>
    <div className="aw-line"><b>{d.target}</b><Pill>{verdicts[d.verdict]}</Pill></div>
    <Row label="部署来源">{d.artifact_name||s.builds.find(b=>b.digest===d.artifact_digest)?.name||d.input_kind}</Row>
    {d.command_exit!==0&&<Row label="命令结果">执行失败</Row>}<Row label="期望 / 实际版本">{d.expected_version} / {d.observed_version||'未知'}</Row>
    <Btn onClick={()=>run('delivery.verify',{delivery_id:d.delivery_id,expected_version:d.expected_version,env:d.target,target_ref:d.target+'/web'})}>重新核验</Btn>
  </article>}</RecentRecords></Panel></div>;
}

function LegacyRecords({projectId}) {
  let records;
  try {records=JSON.parse(localStorage.getItem('pw.prototype.v1.delivery.'+projectId));} catch {return null;}
  if (!Array.isArray(records)||!records.length) return null;
  return <details><summary>早期交付记录（{records.length}）</summary>{records.map(r=><Row key={r.id} label={r.mode}>{r.target} · {r.time} · {r.verify}</Row>)}</details>;
}

export function Shipping({p,s,run,page}) {
  const base='#/'+p.id+'/delivery', [view,id]=page;
  const ops=s.deliveryScan?.operations||[];
  const operation=id=>ops.find(op=>op.id===id);
  const build=operation('build'),publish=operation('publish'),source=operation('deploy-source'),pack=operation('deploy-artifact');
  const entries=[
    build&&{path:'build',title:build.kind,icon:'cube',description:'从工作区生成构建包'},
    publish&&{path:'release',title:publish.kind,icon:'stack',description:'向更新渠道发布客户端安装包'},
    (source||pack)&&{path:'deploy',title:(source||pack).kind,icon:'play',description:'部署到服务器并核验版本'}
  ].filter(Boolean);
  const entry=entries.find(e=>e.path===view);
  if (!entries.length)return <Panel title="版本交付"><p>未发现已接入的交付操作。</p></Panel>;
  if (!entry) return <><nav className="ship-entries" aria-label="版本交付入口">{entries.map(e=><a key={e.path} href={base+'/'+e.path}>
    <Icon name={e.icon} size={24}/><h2>{e.title}</h2><p>{e.description}</p><Icon name="arrow-right"/>
  </a>)}</nav><LegacyRecords projectId={p.id}/></>;
  const builds=s.builds.filter(b=>artifactKind(b)===(view==='release'?'client':'web'));
  const artifact=id?builds.find(b=>b.id===id):builds[0];
  const packageMode=!!pack&&(Boolean(id)||!source);
  const targets=(view==='release'?publish:packageMode?pack:source)?.targets||[];
  const args={p,s,run,base,artifact,builds,targets,title:entry.title,canBuild:!!build,canPublish:!!publish,canDeploySource:!!source,canDeployPackage:!!pack,select:value=>{location.hash=base+'/'+view+'/'+value;}};
  return <><nav className="ship-crumb" aria-label="交付导航"><a href={base}>版本交付</a><Icon name="caret-right" size={12}/><span>{entry.title}</span></nav>
    {view==='build'?<Build {...args} initialKind={s.deliveryScan.packages.find(pkg=>pkg.kind===id)?.kind}/>:view==='release'?<Release {...args}/>:<Deploy {...args} packageMode={packageMode}/>}
  </>;
}
