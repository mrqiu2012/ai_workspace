import test from 'node:test';
import assert from 'node:assert/strict';
import { softwareType, groupIssues, sharedMedia } from '../local/categories.mjs';

test('区分可玩的游戏、游戏管理工具和一般应用',()=>{
  assert.equal(softwareType('/code/snow', ['game.js'],'雪战公园'),'游戏');
  assert.equal(softwareType('/code/教育产品',['project.godot'],'日常词汇练习'),'游戏');
  assert.equal(softwareType('/code/游戏/资源库',[],'游戏美术资源库'),'应用');
  assert.equal(softwareType('/code/topic-studio',[],'自媒体选题管理工具'),'应用');
});
test('同一选题的横竖版及独立稿件归并，同一目录可有两个不同选题',()=>{
  const base={library:'/channel',origin:'指定目录',kind:'production',root:'/channel/mixed',description:'已发现成片'};
  const rows=[
    {...base,name:'春季展览',source:'成片/春季展览-横版.mp4'},
    {...base,name:'春季展览',root:'/channel/春季展览-竖版',source:'字幕.srt'},
    {...base,name:'春季展览',kind:'draft',root:'/channel/文章',source:'01_春季展览.md'},
    {...base,name:'书店访谈',source:'成片/书店访谈-横版.mp4'},
    {...base,name:'春季展览',library:'/another',root:'/another/展览',source:'口播稿.txt'}
  ];
  const issues=groupIssues(rows,x=>x);
  assert.equal(issues.length,3);
  assert.equal(issues.find(p=>p.materials.length===3).type,'自媒体');
  assert.equal(new Set(issues.map(p=>p.id)).size,3);
  assert.ok(sharedMedia('频道关注片尾'));
});
