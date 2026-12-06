import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {mkdtemp, mkdir, writeFile, utimes, rm, symlink} from 'node:fs/promises';
import {measureCodeActivity} from '../local/code-activity.mjs';
import {activityLabel} from '../src/activity.mjs';

test('按本地日历日分档，包括跨年和全部边界',()=>{
  const now=new Date(2026,0,1,0,1);
  for(const [age,label] of [[0,'当天活跃'],[1,'3天内活跃'],[3,'3天内活跃'],[4,'7天内活跃'],[7,'7天内活跃'],[8,'15天内活跃'],[15,'15天内活跃'],[16,'不活跃']]){
    const time=new Date(2026,0,1-age,0,0);
    assert.equal(activityLabel(time.toISOString(),now),label);
  }
  assert.equal(activityLabel(null,now),'不活跃');
});

test('以源码为准，区分关联工作树、独立子项目和共享选题目录',async t=>{
  const root=await mkdtemp(fileURLToPath(new URL('./.activity-',import.meta.url)));
  t.after(()=>rm(root,{recursive:true,force:true}));
  async function file(rel,date){
    const target=path.join(root,rel);
    await mkdir(path.dirname(target),{recursive:true});
    await writeFile(target,'');
    await utimes(target,new Date(date),new Date(date));
  }
  const day1='2020-01-01T12:00:00.000Z',day2='2020-01-02T12:00:00.000Z',day3='2020-01-03T12:00:00.000Z';
  await file('app/src/main.ts',day1);
  await file('worktree/bin/build.sh',day2);
  for(const name of ['node_modules/pkg/x.js','dist/main.js','cache/data.py','assets/x.min.js','README.md','nested/src/game.gd'])await file('app/'+name,day3);
  await symlink(path.join(root,'app/nested/src/game.gd'),path.join(root,'app/link.js'));
  await file('episodes/a.py',day1);
  await file('episodes/b.md',day3);
  const projects=[
    {path:path.join(root,'app'),worktrees:[path.join(root,'worktree')]},
    {path:path.join(root,'app/nested')},
    ...['a.py','b.md'].map(name=>({type:'自媒体',path:path.join(root,'episodes'),materials:[path.join(root,'episodes',name)]}))
  ];
  await measureCodeActivity(projects);
  assert.deepEqual(projects.map(p=>p.lastCodeUpdatedAt),[day2,day3,day1,null]);
  assert.ok(projects.every(p=>!p.codeActivityPartial));
});
