import test from 'node:test';
import assert from 'node:assert/strict';
import { localizeDescriptions,chineseProse } from '../local/chinese-descriptions.mjs';

test('陌生项目的英文说明在本机翻译，保留项目名及来源',async()=>{
  const items=[
    {type:'应用',name:'Invoice Desk',description:'A simple tool for organizing invoices and tracking payments.',descriptionSource:'README.md'},
    {type:'游戏',name:'迷宫',description:'用 Godot 制作的迷宫游戏。'},
    {type:'自媒体',name:'Roads',description:'A short film about exploring mountain roads by bicycle.'}
  ];
  await localizeDescriptions(items);
  assert.match(items[0].description,/发票/);
  assert.match(items[0].description,/付|款/);
  assert.equal(items[0].name,'Invoice Desk');
  assert.equal(items[0].descriptionSource,'README.md');
  assert.equal(items[1].description,'用 Godot 制作的迷宫游戏。');
  assert.ok(chineseProse(items[2].description));
  assert.doesNotMatch(items[2].description,/暂未译出/);
  assert.equal(chineseProse('说明：A simple tool for organizing invoices and tracking payments.'),false);
});
