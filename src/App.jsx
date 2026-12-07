import React from 'react';
import {App as Prototype} from './Workbench';
import {ManagedGameAdmin} from './GameAdmin';
import {LocalWorkbench} from './LocalWorkbench';
import {DemoPreview,DemoStart} from './demo/Scenes';
import {asset} from './shared';

export function App(){
  const installed=document.querySelector('meta[name="workbench-local"]');
  const query=new URLSearchParams(location.search),mode=query.get('mode');
  if(mode==='demo'){
    if(!query.get('run'))return <DemoStart/>;
    return query.has('preview')?<DemoPreview/>:<LocalWorkbench/>;
  }
  const game=installed&&location.pathname.match(/^\/game-admin\/([a-f0-9]{24})$/);
  if(game)return <ManagedGameAdmin id={game[1]}/>;
  if(mode==='prototype')return <Prototype/>;
  if(mode==='real'||(installed&&location.hash.length>2))return <LocalWorkbench/>;
  return <main className="mode-entry"><img src={asset('brand.png')} alt=""/><h1>项目工作台</h1><div className="mode-choices">
    <section className="mode-card">
      <a className="btn primary" href={installed?'?mode=real#/':'http://127.0.0.1:4787/?mode=real#/'}>真实运行</a>
      <p>项目整体处于测试阶段，尚未达到上线标准。如遇问题，可在 <a href="https://github.com/mrqiu2012/ai_workspace" target="_blank" rel="noopener noreferrer">GitHub</a> 提交反馈。</p>
    </section>
    <section className="mode-card">
      <a className="btn" href="?mode=demo">模拟运行</a>
      <p>使用预设项目体验工作台，操作结果仅保存在本轮演示中。</p>
    </section>
  </div></main>;
}
