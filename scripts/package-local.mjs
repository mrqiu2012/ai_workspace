// The JS payload is portable. Cross-packaging uses an explicitly supplied target Node runtime.
import { cpSync, readdirSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const base=path.join(root,'dist','packages');
mkdirSync(base,{recursive:true});
const build=mkdtempSync(path.join(base,'bundle-'));
try {
  buildArchive();
} finally {
  rmSync(build,{recursive:true,force:true});
}
function buildArchive() {
  const target=process.env.WORKBENCH_TARGET || process.platform+'-'+process.arch;
  if (!/^(darwin|win32|linux)-(arm64|x64)$/.test(target)) throw Error('不支持的目标平台');
  const mac=target.startsWith('darwin-'), win=target.startsWith('win32-');
  const cross=target!==process.platform+'-'+process.arch;
  if (cross && !(process.env.WORKBENCH_NODE && process.env.NODE_LICENSE)) throw Error('跨平台打包需要目标 Node 和配套许可证');
  const node=process.env.WORKBENCH_NODE || process.execPath;
  const product=mac?'项目工作台.app':'ProjectWorkbench';
  const bundle=path.join(build,product);
  const resources=mac?path.join(bundle,'Contents','Resources'):bundle;
  mkdirSync(resources,{recursive:true});
  const runtime=path.join(resources,win?'node.exe':'node');
  copyFileSync(node,runtime);
  const license=[process.env.NODE_LICENSE,path.resolve(path.dirname(node),'../LICENSE'),path.join(path.dirname(node),'LICENSE'),'/usr/share/doc/nodejs/copyright'].find(f=>f&&existsSync(f)&&readFileSync(f,'utf8').includes('Node'));
  if(!license) throw Error('请通过 NODE_LICENSE 指定与内置 Node 版本匹配的许可证文件');
  copyFileSync(license,path.join(resources,'NODE-LICENSE.txt'));
  for(const pkg of ['@browsermt/bergamot-translator','@babel/parser','image-size','saxes','xmlchars']) {
    cpSync(path.join(root,'node_modules',pkg),path.join(resources,'node_modules',pkg),{
      recursive:true,
      filter:file=>!/(?:\.map|\.d\.(?:ts|cts|mts)|\.log)$/.test(file) && path.basename(file)!=='.DS_Store'
    });
  }
  const backend=path.join(resources,'local');
  mkdirSync(backend,{recursive:true});
  for(const entry of readdirSync(path.join(root,'local'),{withFileTypes:true})) {
    if(entry.isFile() && /\.(mjs|json)$/.test(entry.name)) copyFileSync(path.join(root,'local',entry.name),path.join(backend,entry.name));
  }
  const models=path.join(backend,'translation-data');
  mkdirSync(models);
  for(const file of ['LICENSE','SOURCE.json',...Object.keys(JSON.parse(readFileSync(path.join(root,'local/translation-data/SOURCE.json'),'utf8')).files)]) {
    copyFileSync(path.join(root,'local/translation-data',file),path.join(models,file));
  }
  cpSync(path.join(root,'dist','client'),path.join(resources,'dist','client'),{recursive:true});
  const executable=(file,text)=>writeFileSync(file,text,{mode:0o755});
  if(mac){
    const bin=path.join(bundle,'Contents','MacOS');mkdirSync(bin);
    executable(path.join(bin,'Workbench'),'#!/bin/sh\nbase="$(cd "$(dirname "$0")/../Resources" && pwd)"\nmkdir -p "$HOME/.project-workbench"\nnohup "$base/node" "$base/local/server.mjs" --open </dev/null >>"$HOME/.project-workbench/launcher.log" 2>&1 &\n');
    writeFileSync(path.join(bundle,'Contents','Info.plist'),'<?xml version="1.0" encoding="UTF-8"?><plist version="1.0"><dict><key>CFBundleIdentifier</key><string>local.qproject.workbench</string><key>CFBundleName</key><string>项目工作台</string><key>CFBundleExecutable</key><string>Workbench</string><key>CFBundlePackageType</key><string>APPL</string><key>CFBundleVersion</key><string>1</string></dict></plist>');
  } else if(win){
    writeFileSync(path.join(bundle,'Open Workbench.cmd'),'@echo off\r\nstart "Project Workbench" /min "%~dp0node.exe" "%~dp0local\\server.mjs" --open\r\n');
  } else {
    executable(path.join(bundle,'open-workbench'),'#!/bin/sh\nbase="$(cd "$(dirname "$0")" && pwd)"\nexec "$base/node" "$base/local/server.mjs" --open\n');
  }
  const archive=path.join(base,'ProjectWorkbench-'+target+(mac||win?'.zip':'.tar.gz'));
  rmSync(archive,{force:true});
  if(mac)execFileSync('ditto',['-c','-k','--norsrc','--noextattr','--noqtn','--keepParent',bundle,archive]);
  else if(win && process.platform!=='win32')execFileSync('zip',['-q','-X','-r',archive,product],{cwd:build});
  else if(win)execFileSync('tar.exe',['-a','-cf',archive,'-C',build,product]);
  else execFileSync('tar',['-czf',archive,'-C',build,product],{env:{...process.env,COPYFILE_DISABLE:'1'}});
  console.log(archive);
}
