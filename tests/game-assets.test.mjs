import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {mkdtemp,mkdir,writeFile,readFile,symlink,rm,realpath} from 'node:fs/promises';
import {scanGameAssets,replaceGameAsset,importGameAsset} from '../local/game-assets.mjs';

test('归类、替换和回读素材，只操作扫描到的当前版本',async t=>{
  const root=await realpath(await mkdtemp(fileURLToPath(new URL('.assets-',import.meta.url))));
  t.after(()=>rm(root,{recursive:true,force:true}));
  for(const dir of ['maps','images','effects','music','sfx','dist'])await mkdir(path.join(root,dir));
  const paths=['maps/level.tmj','images/hero.png','effects/hit.gif','music/theme.mp3','sfx/click.wav','dist/copied.png'];
  for(const name of paths)await writeFile(path.join(root,name),name.endsWith('.tmj')?'{"layers":[]}':'fixture');
  const inventory=await scanGameAssets(root);
  assert.deepEqual(inventory.items.map(i=>i.category).sort(),['地图','图片','动效','音乐','音效'].sort());
  const map=inventory.items.find(i=>i.category==='地图');
  const imported=await importGameAsset(root,inventory.items,'地图','new.tmj',Buffer.from('{"layers":[]}'));
  assert.equal(imported.path,'assets/maps/new.tmj');
  await assert.rejects(importGameAsset(root,inventory.items,'地图','new.tmj',Buffer.from('{}')),/同名/);
  await assert.rejects(importGameAsset(root,inventory.items,'地图','../new.tmj',Buffer.from('{}')),/文件名/);
  assert.deepEqual((await scanGameAssets(root)).items.find(i=>i.id===imported.id),imported);
  const next=Buffer.from('{"layers":[1]}');
  await assert.rejects(replaceGameAsset(root,map,map.revision,Buffer.from('not JSON')),/格式/);
  const saved=await replaceGameAsset(root,map,map.revision,next);
  assert.equal(saved.path,map.path);
  assert.deepEqual(await readFile(path.join(root,map.path)),next);
  assert.notEqual(saved.revision,map.revision);
  await assert.rejects(replaceGameAsset(root,map,map.revision,next),/已变化/);
  if(process.platform!=='win32'){
    const file=path.join(root,map.path);
    await rm(file);await symlink(path.join(root,'images/hero.png'),file);
    await assert.rejects(replaceGameAsset(root,saved,saved.revision,next),/路径已变化/);
    assert.ok(!(await scanGameAssets(root)).items.some(i=>i.id===map.id));
  }
});

test('按当前游戏用途组织媒体和有依据的游戏条目，外部素材必须由入口明确引用',async t=>{
  const {gameContent}=await import('../local/game-content.mjs');
  const base=await realpath(await mkdtemp(fileURLToPath(new URL('.content-',import.meta.url))));
  t.after(()=>rm(base,{recursive:true,force:true}));
  const root=path.join(base,'room'),art=path.join(base,'art','assets');
  await mkdir(root);await mkdir(art,{recursive:true});
  await writeFile(path.join(root,'server.js'),"const dir=path.join(__dirname,'../art');\nconst book='基础词书';\n");
  await writeFile(path.join(art,'fighter.png'),'fixture');
  const result=await gameContent(root,async({dispatch})=>{
    const link={source:'server.js',reference:'../art',subpath:'assets'};
    await assert.rejects(dispatch('inspect_game_assets',{links:[{...link,reference:'../elsewhere'}]}),/没有该目录引用/);
    const count=await dispatch('inspect_game_assets',{links:[link]});assert.equal(count.total,1);
    const record={title:'基础词书',description:'用于答题',category:'对战词书',source:'server.js',evidence:"const book='基础词书'"};
    const groups=[{name:'擂台角色',patterns:['fighter']}];
    await assert.rejects(dispatch('organize_game_assets',{groups,records:[{...record,evidence:'不存在的技能'}]}),/找不到/);
    await dispatch('organize_game_assets',{groups,records:[record]});
    return {agent:'测试'};
  });
  assert.deepEqual(result.items.map(x=>x.section),['擂台角色','对战词书']);
  assert.equal(result.items[0].readOnly,true);
  assert.equal(result.items[1].line,2);
});

test('共享素材按来源路径保存，过期版本和未产生修改的编辑不覆盖原文件',async t=>{
  const {assetLocation,editGameAsset}=await import('../local/game-assets.mjs');
  const base=await realpath(await mkdtemp(fileURLToPath(new URL('.shared-',import.meta.url))));
  t.after(()=>rm(base,{recursive:true,force:true}));
  const root=path.join(base,'room'),art=path.join(base,'art');
  await mkdir(root);await mkdir(art);await writeFile(path.join(art,'battle.tmx'),'<map width="4"/>');
  const [scanned]=(await scanGameAssets(art)).items;
  const cached={...scanned,linkedRoot:art,linkedPath:scanned.path,path:'../art/battle.tmx'};
  const target=assetLocation(root,cached);
  await assert.rejects(editGameAsset(root,target.root,target.item,scanned.revision,'检查',async()=>'无修改'),/没有发生变化/);
  const result=await editGameAsset(root,target.root,target.item,scanned.revision,'扩大地图',async(work,context,goal)=>{
    assert.equal(goal,'扩大地图');
    await writeFile(path.join(work,context.待编辑文件),'<map width="8"/>');
    return '宽度改为 8';
  });
  assert.equal(await readFile(path.join(art,'battle.tmx'),'utf8'),'<map width="8"/>');
  await assert.rejects(replaceGameAsset(art,scanned,scanned.revision,Buffer.from('<map/>')),/已变化/);
  await assert.rejects(replaceGameAsset(art,result.item,result.item.revision,Buffer.from('<map>')),/格式/);
});

test('素材引用按实际路径匹配，动态名称、同名文件、注释与旧缓存独立处理',async t=>{
  const {annotateAssetReferences}=await import('../local/game-asset-references.mjs');
  const root=await realpath(await mkdtemp(fileURLToPath(new URL('.asset-refs-',import.meta.url))));
  t.after(()=>rm(root,{recursive:true,force:true}));
  for(const dir of ['images','other'])await mkdir(path.join(root,dir));
  for(const name of ['images/a.png','other/a.png','images/healer.png','other/unused.png'])await writeFile(path.join(root,name),'fixture');
  await writeFile(path.join(root,'main.js'),"const icon='./images/a.png';\nconst key='healer'; // 'other/unused.png'");
  const {items}=await scanGameAssets(root);
  const checked=Object.fromEntries((await annotateAssetReferences(root,items)).map(i=>[i.path,i.reference]));
  assert.deepEqual(checked['images/a.png'],{status:'used',sources:[{path:'main.js',line:1}]});
  assert.equal(checked['images/healer.png'].status,'possible');
  assert.equal(checked['other/a.png'].status,'not-found');
  assert.equal(checked['other/unused.png'].status,'not-found');
});
