import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {mkdir,mkdtemp,rm,writeFile,stat,rename} from 'node:fs/promises';
import {deletionService} from '../local/project-deletion.mjs';
import {withThreadClient} from '../local/codex-threads.mjs';

async function fixture(t){
  const base=await mkdtemp(path.resolve(process.env.WORKBENCH_DELETION_TEST_DIR||'tests','.delete-qa-'));
  t.after(()=>rm(base,{recursive:true,force:true,maxRetries:4}));
  const root=path.join(base,'project'),home=path.join(base,'codex-home');
  const sessions=path.join(home,'sessions/2026/12/04');
  await mkdir(root);await mkdir(sessions,{recursive:true});
  async function add(cwd){
    const id=randomUUID(),timestamp='2026-12-04T10:05:01.000Z';
    const lines=[
      {type:'session_meta',payload:{id,cwd,timestamp,originator:'codex_cli_rs',cli_version:'0.167.0',source:'cli',model_provider:'openai'}},
      {type:'response_item',payload:{type:'message',role:'user',content:[{type:'input_text',text:'工作台删除流程测试'}]}},
      {type:'event_msg',payload:{type:'user_message',message:'工作台删除流程测试',images:[],local_images:[],text_elements:[]}}
    ];
    await writeFile(path.join(sessions,'rollout-2026-12-04T10-05-01-'+id+'.jsonl'),lines.map(x=>JSON.stringify({timestamp,...x})).join('\n')+'\n');
    return id;
  }
  const project={id:'fixture',path:root};
  const client=work=>withThreadClient(work,{env:{CODEX_HOME:home}});
  const recycled=path.join(base,'recycled');
  return {project,add,client,recycled,service:deletionService({client,trash:folder=>rename(folder,recycled)})};
}

test('预览只读、确认范围绑定、会话变化需重新核对，两种删除分别执行',async t=>{
  const {project:p,add,client,recycled,service}=await fixture(t);
  async function register(dir){
    return (await client(rpc=>rpc('project/create',{idempotencyKey:randomUUID(),name:'QA',roots:[{path:dir}]}))).project.id;
  }
  const entry=await register(p.path),otherEntry=await register(path.dirname(p.path));
  const first=await add(p.path),outside=await add(path.dirname(p.path));
  const preview=()=>service.plan(p,[p]);
  const confirm=(token,mode)=>service.confirm(p,[p],token,mode);
  const a=await preview();assert.deepEqual(a.entries.map(e=>e.id),[entry]);assert.deepEqual(a.threads.map(t=>t.id),[first]);
  await assert.rejects(service.confirm({...p,id:'other'},[p],a.token,'codex-project-folder'));
  await assert.rejects(confirm(a.token,'invalid'));
  await add(p.path);
  await assert.rejects(confirm(a.token,'codex-project-folder'),/会话已变化/);
  const b=await preview();
  assert.deepEqual(await confirm(b.token,'codex-project'),{removed:2,removedProjects:1,trashed:false});
  assert.ok((await stat(p.path)).isDirectory());
  const entries=await client(rpc=>rpc('project/list',{}));
  assert.deepEqual(entries.data.map(e=>e.id),[otherEntry]);
  await register(p.path);
  const empty=await preview();assert.equal(empty.threads.length,0);
  assert.deepEqual(await confirm(empty.token,'codex-project'),{removed:0,removedProjects:1,trashed:false});
  assert.equal((await preview()).threads.length,0);
  await assert.rejects(confirm(b.token,'codex-project-folder'));
  await add(p.path);
  const c=await preview();assert.deepEqual(await confirm(c.token,'codex-project-folder'),{removed:1,removedProjects:0,trashed:true});
  assert.ok((await stat(recycled)).isDirectory());
  await assert.rejects(stat(p.path),{code:'ENOENT'});
  await client(async rpc=>assert.equal((await rpc('thread/read',{threadId:outside})).thread.id,outside));
});

test('共用选题目录无法确认删除',async t=>{
  const {project:p,service}=await fixture(t);
  const projects=[p,{...p,id:'another'}];
  const plan=await service.plan(p,projects);
  assert.ok(plan.folderReason);assert.deepEqual(plan.threads,[]);
  await assert.rejects(service.confirm(p,projects,plan.token,'codex-project-folder'),/共用/);
});

test('跨目录的 Codex 项目受保护，旧确认不能用于新登记',async t=>{
  const {project:p,client,service}=await fixture(t);
  const register=dirs=>client(rpc=>rpc('project/create',{idempotencyKey:randomUUID(),name:'QA',roots:dirs.map(path=>({path}))}));
  await register([p.path]);
  const before=await service.plan(p,[p]);
  await assert.rejects(service.confirm(p,[p],before.token,'threads'),/范围/);
  await register([p.path,path.dirname(p.path)]);
  await assert.rejects(service.confirm(p,[p],before.token,'codex-project'),/登记已变化/);
  const shared=await service.plan(p,[p]);
  assert.match(shared.projectReason,/其他工作目录/);
  await assert.rejects(service.confirm(p,[p],shared.token,'codex-project-folder'),/其他工作目录/);
  assert.equal((await client(rpc=>rpc('project/list',{}))).data.length,2);
});
