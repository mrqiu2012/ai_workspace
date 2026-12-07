import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {mkdtemp, mkdir, writeFile, rm, realpath} from 'node:fs/promises';
import {discover} from '../local/discovery.mjs';

test('扫描区分独立演示、临时测试、单页面和正式应用，并跳过内部用例和产物',async t=>{
  const root=await realpath(await mkdtemp(path.resolve('.discovery-')));
  t.after(()=>rm(root,{recursive:true,force:true}));
  async function file(relative,text){
    const dest=path.join(root,relative);
    await mkdir(path.dirname(dest),{recursive:true});
    await writeFile(dest,text);
  }
  await file('日历/index.html','<title>团队日历</title>');
  await file('日历/package.json','{"name":"calendar","scripts":{"dev":"vite"}}');
  await file('日历/tests/main.py','print(1)');
  await file('日历/dist/index.html','<title>团队日历</title>');
  await file('对照/交互预览.htm','<title>颜色对照</title>');
  await file('shop-demo/index.html','<title>商店展示</title>');
  await file('传输测试/check.py','print(1)');
  await file('小工具/package.json','{"description":"Payment demo","scripts":{"start":"node main.js"}}');
  await file('旧备份/index.html','<title>历史文件</title>');
  await file('empty-demo/notes.txt','备忘录');
  const r=await discover([root,path.join(root,'日历/tests'),path.join(root,'日历/dist'),path.join(root,'对照')],path.join(root,'.unused'));
  assert.deepEqual(r.projects.filter(p=>p.catalogCategory).map(p=>p.name).sort(),['shop-demo','传输测试','小工具','对照'].sort());
  assert.deepEqual(r.projects.filter(p=>!p.catalogCategory).map(p=>p.name),['日历']);
  assert.equal(r.projects.find(p=>p.name==='对照').staticPage,'交互预览.htm');
  assert.equal(r.projects.find(p=>p.name==='对照').adapter,'static');
});

test('Codex 按批次查阅中性目录的内容证据，选中的入口可在详情重新检查',async t=>{
  const {scanCatalog}=await import('../local/scan-catalog.mjs');
  const {inspect}=await import('../local/discovery.mjs');
  const root=await realpath(await mkdtemp(path.resolve('scan-review-')));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const shelf=path.join(root,'Codex','2026-12-01','普通资料');
  const inputs=[
    ['甲/工作笔记/交互.htm','<title>角度对照</title><button>旋转</button>'],
    ['甲/工作笔记/README.md','运行方式：在浏览器中打开交互页。'],
    ['Applications/工具/记录/计算.py','"""实验：核对两种取整结果"""\nassert round(2.1)==2'],
    ['丙/普通说明.txt','只有说明'],
    ['甲/工作笔记/dist/index.html','<title>旧副本</title>']
  ];
  for(const [rel,body] of inputs){
    const file=path.join(shelf,rel);await mkdir(path.dirname(file),{recursive:true});await writeFile(file,body);
  }
  const home=path.join(root,'registry');await mkdir(home);
  await writeFile(path.join(home,'config.toml'),[shelf,path.join(shelf,'Applications','工具')].map(dir=>'[projects.'+JSON.stringify(dir)+']').join('\n'));
  const result=await scanCatalog([],home,async({dispatch,done})=>{
    const batch=await dispatch('scan_candidates',{});
    assert.equal(batch.total,2);
    const projects=batch.items.map(item=>{
      const e=item.entries[0];
      if(e.file.endsWith('.py'))assert.match(e.purpose,/实验/);
      else assert.equal(e.title,'角度对照');
      return {id:item.id,file:e.file,name:'内容验证',kind:e.file.endsWith('.py')?'临时测试':'单页面',description:'可独立执行的练习项目'};
    });
    await assert.rejects(dispatch('classify_candidates',{batch:batch.batch,projects:[{...projects[0],file:'../其他.py'}]}));
    const receipt=await dispatch('classify_candidates',{batch:batch.batch,projects});
    assert.ok(done('classify_candidates',receipt));
    return {steps:[]};
  });
  assert.deepEqual(result.temporaryReview,{candidates:2,selected:2});
  for(const p of result.projects){
    const detail=await inspect(p.path,undefined,p);
    assert.equal(detail.identity.descriptionSource,p.entry);
    if(p.temporaryKind==='单页面')assert.equal(detail.adapter,'static');
  }
});

test('登记集合内识别三类工程入口；复扫只复核证据变化的候选，排除网页快照',async t=>{
  const {scanCatalog}=await import('../local/scan-catalog.mjs');
  const base=await realpath(await mkdtemp(path.resolve('scan-review-')));
  t.after(()=>rm(base,{recursive:true,force:true}));
  const shelf=path.join(base,'材料集合'),home=path.join(base,'registry');
  async function put(rel,body){
    const file=path.join(shelf,rel);
    await mkdir(path.dirname(file),{recursive:true});await writeFile(file,body);
  }
  await mkdir(home);
  await writeFile(path.join(home,'config.toml'),'[projects.'+JSON.stringify(shelf)+']');
  await put('演播工具/src/main.js','export default 1;');
  await put('演播工具/package.json','{"name":"studio","scripts":{"dev":"vite"}}');
  await put('演播工具/server/index.js','console.log(1)');
  await put('演播工具/index.html','<title>演播工具</title>');
  await put('移动端/manifest.json','{"name":"阅读课堂"}');
  await put('移动端/pages.json','{"pages":[{"path":"pages/home"}]}');
  await put('移动端/pages/home.vue','<template>课本</template>');
  await put('engine-demo/project.godot','[application]\nconfig/name="守卫家园"\nrun/main_scene="res://world.tscn"');
  await put('engine-demo/world.tscn','[gd_scene format=3]');
  await put('art-packs/作品/project.godot','config/name="美术预览"\nrun/main_scene="res://preview.tscn"');
  await put('art-packs/作品/preview.tscn','[gd_scene format=3]');
  await put('归集/网页.basic.html','<title>页面结构还原</title>');
  await put('归集/网页.md','> 原文链接: https://example.org/');
  const captured='<title>外部视频</title><link rel="canonical" href="https://example.org/v/movie">';
  await put('采集/index.html',captured);await put('采集/index_video.m4s','data');
  await put('实验/下载.html','<!-- saved from url=(0020)https://example.org/ --><title>保存页面</title>');
  await put('实验/作品.html','<title>色彩实验</title><button>换色</button>');
  await put('资料/note.py','# 输入文件记录');
  const batches=[];
  async function run({dispatch,done}){
    const b=await dispatch('scan_candidates',{});batches.push(b.items);
    if(!done('scan_candidates',b)){
      const rows=b.items.filter(i=>i.entries.some(e=>e.title)).map(i=>({
        id:i.id,name:'色彩实验',kind:'单页面',file:'作品.html',description:'可运行的色彩实验'
      }));
      assert.ok(done('classify_candidates',await dispatch('classify_candidates',{batch:b.batch,projects:rows})));
    }
    return {steps:[]};
  }
  const first=await scanCatalog([],home,run);
  const categories=r=>r.projects.map(p=>[p.name,p.catalogCategory||p.type]).sort();
  assert.deepEqual(categories(first),[['engine-demo','游戏'],['实验','临时项目'],['演播工具','应用'],['移动端','应用']].sort());
  assert.equal(first.projects.find(p=>p.type==='游戏').chineseName,'守卫家园');
  assert.equal(first.projects.find(p=>p.name==='移动端').chineseName,'阅读课堂');
  assert.deepEqual(batches[0].flatMap(i=>i.entries.map(e=>e.file)).sort(),['作品.html','note.py'].sort());
  const second=await scanCatalog([],home,run,first.classificationDecisions);
  assert.deepEqual(categories(second),categories(first));
  assert.deepEqual(batches[1],[]);
  await put('资料/note.py','# 验证新的实验结果\nassert 1');
  await rm(path.join(shelf,'实验'),{recursive:true});
  const changed=await scanCatalog([],home,run,second.classificationDecisions);
  assert.deepEqual(batches[2].map(i=>path.basename(i.directory)),['资料']);
  assert.ok(!changed.projects.some(p=>p.name==='实验'));
  assert.equal(changed.classificationDecisions.rows.length,1);
});

test('首次运行且没有登记目录时显示空清单，无需调用 Codex',async t=>{
  const {scanCatalog}=await import('../local/scan-catalog.mjs');
  const home=await mkdtemp(path.resolve('.discovery-'));
  t.after(()=>rm(home,{recursive:true,force:true}));
  const result=await scanCatalog([],home,()=>assert.fail('没有目录可供分析'));
  assert.deepEqual(result.projects,[]);
  assert.equal(result.noRegisteredProjects,true);
});
