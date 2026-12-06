import React,{useState,useRef} from 'react';
import {Btn,Panel} from './shared';
import {api} from './localShared';

const actions={
  游戏:[
    ['核对关卡','看看哪些关卡能玩，哪些还没接上。'],
    ['检查玩法参数','看看游戏现在用的是哪些玩法参数。'],
    ['核对素材','看看游戏用了哪些素材，哪些缺失或闲置。']
  ],
  自媒体:[
    ['定稿','把这期文案定稿。'],
    ['录制与粗剪','用这期原片做一版粗剪；还没录的内容列个清单。'],
    ['字幕和操作画面','给这期做字幕，排好操作画面的时间。'],
    ['审片','看看这期剪辑哪里需要改。'],
    ['封面与发布文案','做这期的横版封面和发布文案。'],
    ['导出与发布记录','导出这期成片，整理已有的发布记录。']
  ]
};
export function ProjectGoal({project,previous,gameItems,title}){
  const [goal,setGoal]=useState(''),[result,setResult]=useState(previous),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const lock=useRef(false);
  async function run(mode,objective=goal,source){
    if(lock.current)return;
    lock.current=true;setBusy(true);setError('');
    try{setResult(await api('projects/'+project.id+'/goal','POST',{mode,goal:objective,source}));}
    catch(e){setError(e.message)}finally{lock.current=false;setBusy(false)}
  }
  const shortcuts=project.type==='游戏'&&gameItems?.length?gameItems.map(item=>[item.label,item.goal,item.source]):actions[project.type];
  return <Panel title={title||(project.type==='游戏'?'游戏管理':project.type==='自媒体'?'本期制作':'项目管理任务')}
    action={<Btn disabled={busy} onClick={()=>run('inspect','')}>核对进度</Btn>}>
    {shortcuts&&<div className="project-goal-actions">{shortcuts.map(([label,task,source])=><Btn key={label} disabled={busy} onClick={()=>run(project.type==='游戏'?'inspect':'execute',task,source)}>{label}</Btn>)}</div>}
    {(result||previous)&&<GoalResult result={result||previous} busy={busy} run={run}/>}
    <label>本次管理目标<input value={goal} onChange={e=>setGoal(e.target.value)} maxLength={3000} placeholder={project.type==='游戏'?'例如，调整指定关卡的参数并验证读取结果':project.type==='自媒体'?'例如，用定稿生成本期发布文案的新版本':'输入要在本项目内完成的管理操作'}/></label>
    <Btn kind="primary" disabled={busy||!goal.trim()} onClick={()=>run('execute')}>交给 Codex 执行</Btn>
    {busy&&<p role="status">本机 Codex 正在执行并核验…</p>}{error&&<p role="alert">{error}</p>}
  </Panel>;
}

function GoalResult({result,busy,run}){
  return <><strong>{result.status}</strong><p>{result.summary}</p>
      {result.evidence.length>0&&<details><summary>核验依据 · {result.evidence.length} 项</summary>{result.evidence.map((e,i)=><p key={i}><code>{e.file}</code> · {e.observed}</p>)}</details>}
      {result.next&&<><p>下一步 · {result.next}</p>{result.status!=='需要用户输入'&&<Btn disabled={busy} onClick={()=>run('execute',result.next)}>执行这一步</Btn>}</>}</>;
}
