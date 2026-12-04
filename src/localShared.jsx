import React,{useState} from 'react';
import {Icon,Panel,Row} from './shared';

export async function api(route, method='GET', body) {
  const response=await fetch('/api/'+route,{method,headers:{'X-Workbench':'local','Content-Type':'application/json'},body:body && JSON.stringify(body)});
  const value=await response.json();
  if (!response.ok) throw Error(value.error || '本机服务请求失败');
  return value;
}
function projectInitials(name) {
  const words=name.replace(/([a-z])([A-Z])/g,'$1 $2').match(/[\p{L}\p{N}]+/gu)||[];
  const first=Array.from(words[0]||name.trim());
  if (/^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(words[0]||'')) return first.slice(0,2).join('');
  return (words.slice(0,2).map(word=>Array.from(word)[0]).join('') || first[0] || '项').toLocaleUpperCase();
}
export function ProjectIcon({project}) {
  const [failed,setFailed]=useState(false);
  if(project.coverUrl && !failed)return <img className="episode-cover" src={project.coverUrl} alt={project.name+'横版封面'} loading="lazy" decoding="async" onError={()=>setFailed(true)}/>;
  return <span className="local-project-icon" aria-hidden="true">{project.iconUrl && !failed
    ? <img src={project.iconUrl} alt="" onError={()=>setFailed(true)}/>
    : projectInitials(project.name)}</span>;
}
export function MediaIssue({project}){
  return <main className="detail"><nav className="crumb"><a href="#/">项目</a><Icon name="caret-right" size={13}/>自媒体</nav>
    <div className="detailhead"><ProjectIcon key={project.coverUrl||project.iconUrl} project={project}/><h1>{project.name}</h1></div>
    <Panel title="选题概览"><Row label="项目说明">{project.description}</Row><Row label="项目目录">{project.path}</Row>
    {project.materials.map(file=><Row key={file} label="选题依据">{file}</Row>)}</Panel></main>;
}
