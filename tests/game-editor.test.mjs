import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,writeFile,rm,symlink} from 'node:fs/promises';
import path from 'node:path';
import {createRequire} from 'node:module';
import {renderGameForms,saveGameRecord} from '../local/game-editor.mjs';

const field=(label,path,extra={})=>({label,path,unit:'',min:null,max:null,options:[],...extra});
const group=(source,symbol,records,fields)=>({title:'游戏设置',source,symbol,records,fields,nameField:'name',effect:'新开一局生效'});
async function root(t){
  const dir=await mkdtemp(path.resolve('tests/.game-editor-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  return dir;
}
test('读取不同对象的真值，精确修改指定角色；旧表单禁止覆盖新内容',async t=>{
  const dir=await root(t),file=path.join(dir,'rules.cjs');
  const source="// keep formatting\nconst roles={a:{name:'雪人',hp:80},b:{name:'雪怪',hp:90}}; module.exports=roles;";
  await writeFile(file,source);
  const groups=[group('rules.cjs','roles','/*',[field('生命值','/hp',{min:1,max:100})])];
  const [view]=await renderGameForms(dir,groups);
  assert.deepEqual(view.rows.map(r=>r.name),['雪人','雪怪']);
  const action={group:'0',row:'b',revision:view.revision,changes:[{id:'0',value:101}]};
  await assert.rejects(saveGameRecord(dir,groups,action),/范围/);
  action.changes[0].value=97;await saveGameRecord(dir,groups,action);
  assert.equal(await readFile(file,'utf8'),source.replace('hp:90','hp:97'));
  assert.equal(createRequire(import.meta.url)(file).b.hp,97);
  await assert.rejects(saveGameRecord(dir,groups,action),/变化/);
});
test('只有实际存在的绑定可写，拒绝越界和文件链接',async t=>{
  const dir=await root(t);
  await writeFile(path.join(dir,'settings.json'),'{"levels":[{"name":"初雪","enabled":true}]}');
  await symlink(path.join(dir,'settings.json'),path.join(dir,'alias.json'));
  const defs=['settings.json','alias.json','../settings.json'].map(s=>group(s,'$','/levels/*',[field('开放','/enabled'),field('未定义','/other')]));
  const views=await renderGameForms(dir,defs);
  assert.equal(views.length,1);assert.equal(views[0].rows[0].fields.length,1);
  await saveGameRecord(dir,defs,{group:'0',row:'0',revision:views[0].revision,changes:[{id:'0',value:false}]});
  assert.equal(JSON.parse(await readFile(path.join(dir,'settings.json'))).levels[0].enabled,false);
});
test('内嵌脚本和非 JS 的具名参数、唯一数值片段均按原位置保存',async t=>{
  const dir=await root(t);
  for(const [file,content,symbol,pointer] of [
    ['play.html','<title>8</title><script>const settings={speed:8}</script>','settings','/speed'],
    ['game.vue','<script>export default {data(){return {speed:8}}}</script>','data()','/speed'],
    ['player.gd','const SPEED: float = 8\n','$constants','/SPEED'],
    ['level.cfg','[round]\nscore.limit = 8 # end\n','$literals','score.limit = {{value}} # end']
  ]){
    await writeFile(path.join(dir,file),content);
    const groups=[group(file,symbol,'',[field('速度',pointer)])];const [view]=await renderGameForms(dir,groups);
    assert.equal(view.rows[0].fields[0].value,8);
    await saveGameRecord(dir,groups,{group:'0',row:'',revision:view.revision,changes:[{id:'0',value:12}]});
    assert.equal(await readFile(path.join(dir,file),'utf8'),content.replace(/8(?!<\/title>)/,'12'));
  }
});

test('地图玩法复选框保存已识别的模式，拒绝未知玩法',async t=>{
  const dir=await root(t),file=path.join(dir,'maps.json');
  await writeFile(file,'{"forest":{"name":"雪林","modes":["solo","duo"]}}');
  const groups=[group('maps.json','$','/*',[field('开放玩法','/modes',{options:['solo','duo']})])];
  const [view]=await renderGameForms(dir,groups),input={group:'0',row:'forest',revision:view.revision};
  assert.deepEqual(view.rows[0].fields[0].value,['solo','duo']);
  await assert.rejects(saveGameRecord(dir,groups,{...input,changes:[{id:'0',value:['unknown']}]}),/选项/);
  await saveGameRecord(dir,groups,{...input,changes:[{id:'0',value:['duo']}]});
  assert.deepEqual(JSON.parse(await readFile(file,'utf8')).forest.modes,['duo']);
});
