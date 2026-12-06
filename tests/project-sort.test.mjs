import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {sortProjects} from '../src/project-sort.mjs';
import {spaceTargets} from '../local/project-space.mjs';

test('活跃程度和磁盘占用各支持两个方向，零占用与未测得分开',()=>{
  const ps=[
    {id:'a',name:'甲',lastCodeUpdatedAt:'2026-12-01T10:10:00Z'},
    {id:'b',name:'乙',lastCodeUpdatedAt:'2026-12-01T10:00:00Z'},
    {id:'c',name:'丙',lastCodeUpdatedAt:null},
  ];
  const sizes={a:2,b:0,c:null};
  const ids=k=>sortProjects(ps,k,sizes).map(p=>p.id);
  assert.deepEqual(ids('activity-desc'),['a','b','c']);
  assert.deepEqual(ids('activity-asc'),['c','b','a']);
  assert.deepEqual(ids('space-desc'),['a','b','c']);
  assert.deepEqual(ids('space-asc'),['b','a','c']);
});

test('独立选题目录与共享稿件按期计量，嵌套的输出目录只统计一次',()=>{
  const base=path.resolve('制作'),shelf=path.join(base,'稿件库'),dir=path.join(base,'第一期');
  const p={id:'a',type:'自媒体',path:dir,coverRoots:[dir,path.join(dir,'输出'),shelf],materials:[path.join(shelf,'第一期.md')]};
  const q={id:'b',type:'自媒体',path:shelf,materials:[path.join(shelf,'第二期.md')]};
  assert.deepEqual(spaceTargets(p,[p,q]),[dir,p.materials[0]]);
  assert.deepEqual(spaceTargets(q,[p,q]),q.materials);
});
