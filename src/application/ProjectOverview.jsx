import React from 'react';
import {Icon,Panel,Row,ServiceLink,LocalServiceControl} from '../shared';
import {disk,formatBytes,git,localService,remoteService} from './fixtures';

function SummaryCard({title,go,children}){
 return <Panel title={title} action={<button className="aw-summary-link" aria-label={'查看'+title} onClick={()=>go(title)}><Icon name="arrow-right" size={17}/></button>}>{children}</Panel>;
}

function ServiceSummary({label,service,state=service.state,children}){
 return <Row label={<span className="aw-summary-endpoint">{label}
  {service.access_url&&<ServiceLink url={service.access_url} label={label}/>}
 </span>}><span className="aw-service-actions"><span>{state}{state!=='已停止'&&' · '+(service.observed_version||'版本未知')}</span>{children}</span></Row>;
}

export function ProjectOverview({p,s,go,run}){
 const storage=disk(s);
 const largest=storage.nodes.filter(node=>node.parent===p.path).sort((a,b)=>b.allocated_bytes-a.allocated_bytes)[0];
 const repo=git(p,s);
 const current=repo.worktrees.find(tree=>tree.path===p.path);
 const local=localService(p,s).services[0], production=remoteService(p,s,'正式环境');
 const server=production.services[0];
 const report=s.merge.report;
 const ops=s.deliveryScan?.operations||[];
 const canBuild=ops.some(op=>op.id==='build'),canPublish=ops.some(op=>op.id==='publish'),canDeploy=ops.some(op=>op.id.startsWith('deploy-'));
 const build=s.builds[0],release=canPublish&&s.releases[0],deploy=canDeploy&&s.deployments[0];
 const verdict={matched:'验证通过',mismatch:'版本不匹配',unknown:'未能核验',pending:'待验证'};
 return <section aria-label="项目概览">
  <div className="aw-summary-path"><Icon name="folder"/><span>项目目录</span><code>{p.path}</code></div>
  <div className="aw-summary-grid">
   <SummaryCard title="目录与磁盘" go={go}>
    <Row label="总占用">{formatBytes(storage.total_bytes)}</Row>
    <Row label="占用最大">{largest?largest.path+' · '+formatBytes(largest.allocated_bytes):'暂无目录'}</Row>
   </SummaryCard>
   <SummaryCard title="Git 工作区" go={go}>
    <Row label="当前分支">{current?.branch||'未知'}</Row>
    <Row label="工作树">{repo.worktrees.length} 个 · {current?.status||'状态未知'}</Row>
    {report&&<Row label="合并核对">{report.scope_verdict==='reconciled'?'已核对':report.rows.some(r=>!r.verified)?report.rows.filter(r=>!r.verified).length+' 项代码待核对':'来源待复查'}</Row>}
   </SummaryCard>
   <SummaryCard title="运行信息" go={go}>
    <ServiceSummary label="本地服务" service={local}><LocalServiceControl service={local} run={run}/></ServiceSummary>
    <ServiceSummary label="正式环境" service={server} state={production.connection_state==='不可达'?'不可达':server.state}/>
   </SummaryCard>
   <SummaryCard title="版本交付" go={go}>
    {canBuild&&<Row label="最近构建">{build?build.name+' · '+build.version:'暂无构建'}</Row>}
    {release&&<Row label="客户端更新">{release.channel} · {release.version}</Row>}
    {deploy&&<Row label="最近部署">{deploy.target} · {verdict[deploy.verdict]}</Row>}
    {!release&&!deploy&&(canPublish||canDeploy)&&<Row label={canPublish&&canDeploy?'客户端更新与部署':canPublish?'客户端更新':'最近部署'}>暂无记录</Row>}
   </SummaryCard>
  </div>
 </section>;
}
