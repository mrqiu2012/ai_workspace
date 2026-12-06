import React,{useEffect,useRef,useState} from 'react';
import {api} from './localShared';
import {Btn} from './shared';

export function DeleteProject({project,onClose,onDeleted}){
  const [mode,setMode]=useState(''),[phase,setPhase]=useState(''),[error,setError]=useState('');
  const dialog=useRef(null),lock=useRef(false);
  const waiting='等待项目任务结束…';
  useEffect(()=>{
    const el=dialog.current;el.showModal();return ()=>el.close();
  },[]);
  async function requestWhenReady(action,data,label){
    const route='projects/'+project.id+'/'+action;
    while(dialog.current?.open){
      setPhase(label);
      try{return await api(route,'POST',data)}
      catch(e){
        // Older running backends return this exact rejection before consuming the ticket.
        const legacyBusy=e.status===400&&e.message==='项目任务正在执行，请稍后重试。';
        if(e.code!=='DELETE_WAIT_FOR_TASK'&&!legacyBusy)throw e;
        setPhase(waiting);
        await new Promise(resolve=>setTimeout(resolve,2000));
      }
    }
  }
  async function confirm(){
    if(lock.current||!mode)return;
    lock.current=true;setPhase('正在核对…');setError('');
    try{
      const plan=await requestWhenReady('delete-preview',{},'正在核对…');
      if(!dialog.current?.open)return;
      if(!Array.isArray(plan.entries)||!Array.isArray(plan.threads)||!plan.token)throw Error('当前工作台后台版本较旧，请重新打开最新版。');
      if(plan.projectReason)throw Error(plan.projectReason);
      if(mode==='codex-project-folder'&&plan.folderReason)throw Error(plan.folderReason);
      if(mode==='codex-project'&&!plan.entries.length&&!plan.threads.length)throw Error('没有可删除的 Codex 项目或会话。');
      const result=await requestWhenReady('delete-confirm',{mode,token:plan.token},'正在删除…');
      if(result)onDeleted(project,result);
    }catch(e){setError(e.message)}
    finally{lock.current=false;setPhase('')}
  }
  const canClose=!phase||phase===waiting;
  return <dialog ref={dialog} className="delete-project" aria-labelledby="delete-title" onCancel={e=>{e.preventDefault();if(canClose)onClose()}}>
    <h2 id="delete-title">删除 · {project.chineseName||project.name}</h2>
    <fieldset disabled={!!phase}><legend>选择删除范围</legend>
      <label><input type="radio" name="remove-scope" checked={mode==='codex-project'} onChange={()=>{setMode('codex-project');setError('')}}/>删除 Codex 项目和会话，保留本地文件夹</label>
      <label><input type="radio" name="remove-scope" checked={mode==='codex-project-folder'} onChange={()=>{setMode('codex-project-folder');setError('')}}/>删除 Codex 项目和会话，并将本地文件夹移入回收站</label>
    </fieldset>
    {error&&<p role="alert">{error}</p>}
    <footer><Btn disabled={!canClose} onClick={onClose}>取消</Btn><Btn kind="primary" disabled={!mode||!!phase} onClick={confirm}>{phase||'确认删除'}</Btn></footer>
  </dialog>;
}
