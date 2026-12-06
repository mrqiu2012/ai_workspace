import React from 'react';
import {Icon, Panel} from './shared';
import {OverviewCommit} from './OverviewCommit';

function SectionLink({label, value, onClick}) {
  return <button className="app-section-link" onClick={onClick}>
    <span>{label}</span><strong>{value}</strong><Icon name="caret-right" size={14}/>
  </button>;
}

export function AppSummary({snapshot, go, call, refresh, diskSize}) {
  const {git, delivery, disk} = snapshot;
  const last = delivery.history?.[0];
  const lastLabel = last && (delivery.ops.find(op => op.key === last.key)?.label || last.key);
  return <div className="local-panels app-summary">
    <Panel title="代码版本">
      <SectionLink label="Git 工作区" value={git.available ? git.branch || '分离 HEAD' : git.reason} onClick={() => go('Git 工作区')}/>
      <OverviewCommit git={git} call={call} refresh={refresh}/>
    </Panel>
    <Panel title="项目状态">
      <SectionLink label="目录占用" value={diskSize + (disk.partial ? '（部分统计）' : '')} onClick={() => go('目录与磁盘')}/>
      <SectionLink label="最近交付" value={last ? lastLabel + ' · ' + last.outcome : '暂无记录'} onClick={() => go('版本交付')}/>
    </Panel>
  </div>;
}
