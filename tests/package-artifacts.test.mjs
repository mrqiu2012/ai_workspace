import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,symlink,rm,realpath} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {verifiedPackageFiles} from '../local/package-app.mjs';

test('打包回执支持文件名、项目相对路径与绝对路径，只接收本次目录内的真实产物',async t=>{
  const root=await realpath(await mkdtemp(fileURLToPath(new URL('.artifact-',import.meta.url))));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const output='dist/workbench-packages/test',dir=path.join(root,output),file=path.join(dir,'app.zip');
  await mkdir(dir,{recursive:true});await writeFile(file,'zip');
  await writeFile(path.join(root,'outside.zip'),'outside');
  await symlink(path.join(root,'outside.zip'),path.join(dir,'link.zip'));
  const names=['app.zip','./'+output+'/app.zip',file,'link.zip','../outside.zip',path.join(root,'outside.zip')];
  const rows=await verifiedPackageFiles(root,output,names,Date.now()-1000);
  assert.deepEqual(rows,[{name:'app.zip',path:output+'/app.zip',bytes:3}]);
});

test('回执格式不符时从本次输出目录核对主包，排除旧包、链接和只有校验文件的失败结果',async t=>{
  const {packageReceiptFiles}=await import('../local/package-app.mjs');
  const root=await realpath(await mkdtemp(fileURLToPath(new URL('.artifact-',import.meta.url))));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const out='dist/workbench-packages/new',dir=path.join(root,out);
  await mkdir(dir,{recursive:true});
  await writeFile(path.join(root,'old.zip'),'previous');
  await symlink(path.join(root,'old.zip'),path.join(dir,'link.zip'));
  await writeFile(path.join(dir,'SHA256SUMS.txt'),'hash');
  const names=['[下载](./成品.zip)','SHA256SUMS.txt'];
  assert.deepEqual(await packageReceiptFiles(root,out,names,Date.now()-500),[]);
  await writeFile(path.join(dir,'成品.zip'),'current');
  const rows=await packageReceiptFiles(root,out,names,Date.now()-500);
  assert.deepEqual(rows.map(f=>f.name),['成品.zip','SHA256SUMS.txt']);
  assert.deepEqual(await packageReceiptFiles(root,out,names,Date.now()+10000),[]);
  assert.deepEqual(await packageReceiptFiles(root,out,[],0),[]);
});
