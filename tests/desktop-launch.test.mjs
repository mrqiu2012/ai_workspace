import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {mkdtemp,mkdir,readFile,realpath,rm,writeFile} from 'node:fs/promises';
import {desktopTarget,prepareDesktopLaunch} from '../local/desktop.mjs';

test('发现客户端不构建，每次启动从当前源码构建，失败时不使用上次产物',async t=>{
  const root=await realpath(await mkdtemp(fileURLToPath(new URL('.desktop-',import.meta.url))));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const cwd=path.join(root,'client');
  const electron=path.join(cwd,'node_modules/electron');
  await mkdir(path.join(electron,'dist'),{recursive:true});
  await writeFile(path.join(electron,'package.json'),'{"name":"electron"}');
  await writeFile(path.join(electron,'path.txt'),'electron');
  await writeFile(path.join(electron,'dist/electron'),'');
  const manifest={main:'main.js',scripts:{build:'node build.cjs'},devDependencies:{electron:'1'}};
  await writeFile(path.join(cwd,'package.json'),JSON.stringify(manifest));
  await writeFile(path.join(cwd,'build.cjs'),"require('node:fs').copyFileSync('source','main.js')");
  // The package can live above the actual source project and still be out of date.
  const out=path.join(root,'desktop','out');
  await mkdir(out,{recursive:true});
  if(process.platform==='darwin'){
    const contents=path.join(out,'Old.app','Contents');
    await mkdir(path.join(contents,'MacOS'),{recursive:true});
    await writeFile(path.join(contents,'Info.plist'),'<?xml version="1.0"?><plist version="1.0"><dict><key>CFBundleExecutable</key><string>old</string></dict></plist>');
    await writeFile(path.join(contents,'MacOS/old'),'');
  }else{
    await writeFile(path.join(out,process.platform==='win32'?'old.exe':'old.AppImage'),'');
  }
  const target=await desktopTarget(root);
  assert.equal(target.cwd,cwd);
  assert.deepEqual(target.args,[cwd]);
  const main=path.join(cwd,'main.js');
  await assert.rejects(readFile(main),{code:'ENOENT'});
  for(const version of ['first','second']){
    await writeFile(path.join(cwd,'source'),version);
    await prepareDesktopLaunch(root,target);
    assert.equal(await readFile(main,'utf8'),version);
  }
  await writeFile(path.join(cwd,'build.cjs'),'process.exit(1)');
  await assert.rejects(prepareDesktopLaunch(root,target),/当前源码构建失败/);
});
