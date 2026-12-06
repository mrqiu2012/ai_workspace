import {demoMode,demoApi} from './demo/store';
import {projectDisplayName} from '../local/project-display-name.mjs';
import React,{useState} from 'react';
import {activityLabel} from './activity.mjs';
import {Icon,Panel,Row} from './shared';

export async function api(route, method='GET', body, headers={}) {
  if(demoMode)return demoApi(route,method,body);
  const response=await fetch('/api/'+route,{method,headers:{'X-Workbench':'local','Content-Type':'application/json',...headers},body:body && JSON.stringify(body)});
  const value=await response.json();
  if (!response.ok) throw Object.assign(Error(value.error || '本机服务请求失败'),{code:value.code,status:response.status});
  // Installed backends can keep serving an older catalog while a project is running.
  if(route==='projects'||route==='scan'){
    for(const project of value.projects)project.chineseName=projectDisplayName(project);
  }else if(value?.project && route.includes('/details')){
    value.project.chineseName=projectDisplayName(value.project);
  }
  return value;
}
function projectInitials(name) {
  const words=name.replace(/([a-z])([A-Z])/g,'$1 $2').match(/[\p{L}\p{N}]+/gu)||[];
  const first=Array.from(words[0]||name.trim());
  if (/^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(words[0]||'')) return first.slice(0,2).join('');
  return (words.slice(0,2).map(word=>Array.from(word)[0]).join('') || first[0] || '项').toLocaleUpperCase();
}
export function ActivityBadge({timestamp,href,title}){
  const label=activityLabel(timestamp), Tag=href?'a':'span';
  return <Tag href={href} title={title} className="activity-label" data-activity={label}>{label}</Tag>;
}
export function ProjectIcon({project}) {
  const [failed,setFailed]=useState(false);
  if(project.coverUrl && !failed)return <img className="episode-cover" src={project.coverUrl} alt={(project.chineseName||project.name)+'横版封面'} loading="lazy" decoding="async" onError={()=>setFailed(true)}/>;
  if(project.type==='自媒体')return <span className="episode-placeholder" role="img" aria-label={(project.chineseName||project.name)+'暂无封面'}>
    <Icon name="film-strip" size={32}/>
  </span>;
  return <span className="local-project-icon" aria-hidden="true">{project.iconUrl && !failed
    ? <img src={project.iconUrl} alt="" onError={()=>setFailed(true)}/>
    : projectInitials(project.chineseName||project.name)}</span>;
}
export function MediaIssue({project,children,deleteAction}){
  return <main className="detail"><nav className="crumb"><a href="#/">项目</a><Icon name="caret-right" size={13}/>自媒体{deleteAction}</nav>
    <div className="detailhead"><ProjectIcon key={project.coverUrl||project.iconUrl} project={project}/><h1>{project.chineseName||project.name}</h1></div>
    <Panel title="选题概览"><Row label="项目说明">{project.description}</Row><Row label="项目目录">{project.path}</Row>
    {project.materials.map(file=><Row key={file} label="选题依据">{file}</Row>)}</Panel>{children}</main>;
}
