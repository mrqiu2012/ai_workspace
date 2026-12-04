import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { findEpisodeCovers } from '../local/episode-covers.mjs';

test('横版封面按实际尺寸筛选，共用成品目录的两期分别取图',async t=>{
  const root=await mkdtemp(path.resolve('tests','.cover-'));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const dir=path.join(root,'最终成品');
  await mkdir(dir);
  const gif=Buffer.from('R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==','base64');
  const files=[['春日故事-横版封面.gif',4,3],['春日故事-横版封面-v2.gif',3,4],['封面-海岛旅行.gif',16,9],['封面.gif',4,3]];
  for(const [name,width,height] of files){
    const bytes=Buffer.from(gif);
    bytes.writeUInt16LE(width,6);bytes.writeUInt16LE(height,8);
    await writeFile(path.join(dir,name),bytes);
  }
  const issues=['春日故事','海岛旅行','另一选题'].map(name=>({type:'自媒体',name,coverRoots:[root]}));
  const images=await findEpisodeCovers(issues);
  assert.equal(images.size,2);
  assert.equal(images.get(issues[0].coverUrl.split('/').pop()).name,files[0][0]);
  assert.equal(images.get(issues[1].coverUrl.split('/').pop()).name,files[2][0]);
  assert.equal(issues[2].coverUrl,undefined);
});
