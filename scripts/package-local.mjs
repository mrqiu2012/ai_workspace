// Build the native distribution on the matching OS and architecture.
import { cpSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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
  const mac=process.platform==='darwin',win=process.platform==='win32';
  const product=mac?'项目工作台.app':'ProjectWorkbench';
  const bundle=path.join(build,product);
  const resources=mac?path.join(bundle,'Contents','Resources'):bundle;
  mkdirSync(resources,{recursive:true});
  const runtime=path.join(resources,win?'node.exe':'node');
  copyFileSync(process.execPath,runtime);
  const license=[process.env.NODE_LICENSE,path.resolve(path.dirname(process.execPath),'../LICENSE'),path.join(path.dirname(process.execPath),'LICENSE'),'/usr/share/doc/nodejs/copyright'].find(f=>f&&existsSync(f)&&readFileSync(f,'utf8').includes('Node'));
  if(!license) throw Error('请通过 NODE_LICENSE 指定与内置 Node 版本匹配的许可证文件');
  copyFileSync(license,path.join(resources,'NODE-LICENSE.txt'));
  cpSync(path.join(root,'node_modules','@browsermt','bergamot-translator'),path.join(resources,'node_modules','@browsermt','bergamot-translator'),{recursive:true});
  for(const pkg of ['image-size','saxes','xmlchars'])cpSync(path.join(root,'node_modules',pkg),path.join(resources,'node_modules',pkg),{recursive:true});
  cpSync(path.join(root,'node_modules','@babel','parser'),path.join(resources,'node_modules','@babel','parser'),{recursive:true});
  cpSync(path.join(root,'local'),path.join(resources,'local'),{recursive:true});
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
  const archive=path.join(base,'ProjectWorkbench-'+process.platform+'-'+process.arch+(mac||win?'.zip':'.tar.gz'));
  if(mac)execFileSync('ditto',['-c','-k','--keepParent',bundle,archive]);
  else if(win)execFileSync('tar.exe',['-a','-cf',archive,'-C',build,product]);
  else execFileSync('tar',['-czf',archive,'-C',build,product]);
  console.log(archive);
}
