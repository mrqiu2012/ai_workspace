import path from 'node:path';
import {createRequire} from 'node:module';
import {readFile,readdir,stat} from 'node:fs/promises';
import {env,exec,inside,executable} from './launch-plan.mjs';
import {excerpt} from './project-info.mjs';

const entries=dir=>readdir(dir,{withFileTypes:true}).catch(()=>[]);
const file=p=>stat(p).then(s=>s.isFile(),()=>false);

async function packagedClient(base,root){
  const dirs=[base];
  for(const name of ['out','release','dist','build','src-tauri/target/release/bundle/macos']){
    const output=path.join(base,name);
    const items=await entries(output);
    if(!items.length)continue;
    dirs.push(output);
    dirs.push(...items.filter(e=>e.isDirectory()&&
      (e.name.endsWith(process.platform+'-'+process.arch)||e.name===(process.platform==='darwin'?(process.arch==='arm64'?'mac-arm64':'mac'):process.platform==='win32'?'win-unpacked':'linux-unpacked')))
      .map(e=>path.join(output,e.name)));
  }
  for(const dir of dirs){
    const options=(await entries(dir)).filter(e=>process.platform==='darwin'?e.isDirectory()&&e.name.endsWith('.app'):
      e.isFile()&&(process.platform==='win32'?dir!==base&&/\.exe$/i.test(e.name)&&!/(?:setup|install|crashpad|helper|elevate)/i.test(e.name):e.name.endsWith('.AppImage')));
    if(options.length!==1)continue;
    const candidate=await inside(root,path.join(dir,options[0].name));
    if(process.platform!=='darwin')return {cwd:base,exe:candidate,args:[]};
    const plist=path.join(candidate,'Contents','Info.plist');
    const {stdout}=await exec('/usr/bin/plutil',['-extract','CFBundleExecutable','raw','-o','-',plist],{timeout:2000}).catch(()=>({stdout:''}));
    const name=stdout.trim();
    if(!name||name!==path.basename(name))continue;
    const exe=await inside(root,path.join(candidate,'Contents','MacOS',name)).catch(()=>null);
    if(exe&&await file(exe))return {cwd:base,exe,args:[]};
  }
  return null;
}

export async function desktopTarget(root){
  const bases=[];
  const locations=['desktop','apps/desktop','', 'client'];
  // A workspace README can point to the actual desktop project in a named child.
  if(!await file(path.join(root,'package.json'))){
    const readme=await excerpt(root,'README.md');
    const linked=new Set([...readme.matchAll(/\]\((?:\.\/)?([\p{L}\p{N}_-][\p{L}\p{N}_. -]*)\/README\.md\)/giu)].map(match=>match[1]));
    const clients=[];
    for(const sub of linked){
      if(locations.includes(sub))continue;
      const dir=await inside(root,sub).catch(()=>null);
      const pkg=dir&&await readFile(path.join(dir,'package.json'),'utf8').then(JSON.parse).catch(()=>null);
      if((pkg?.devDependencies?.electron||pkg?.dependencies?.electron)&&pkg.main&&/^electron\s+\.(?:\s|$)/.test(pkg.scripts?.start||''))clients.push(sub);
    }
    if(clients.length===1)locations.push(clients[0]);
  }
  for(const sub of locations){
    const base=await inside(root,sub).catch(()=>null);
    if(!base)continue;
    bases.push(base);
    const manifest=path.join(base,'package.json');
    const pkg=await readFile(manifest,'utf8').then(JSON.parse,()=>null).catch(()=>null);
    if(pkg?.devDependencies?.electron||pkg?.dependencies?.electron){
      const entry=path.resolve(base,pkg.main||'index.js');
      // Read Electron's installed binary marker without executing project modules during discovery.
      const require=createRequire(manifest);
      const dir=await Promise.resolve().then(()=>path.dirname(require.resolve('electron/package.json'))).catch(()=>null);
      const bin=dir&&await readFile(path.join(dir,'path.txt'),'utf8').catch(()=>'');
      const exe=bin&&await inside(root,path.join(dir,'dist',bin.trim())).catch(()=>null);
      if(exe&&await file(exe)){
        const build=Boolean(pkg.scripts?.build);
        let manager;
        if(build){
          manager=pkg.packageManager?.split('@')[0];
          if(!manager){
            for(const dir of new Set([base,root])){
              if(await file(path.join(dir,'pnpm-lock.yaml'))){manager='pnpm';break}
              if(await file(path.join(dir,'yarn.lock'))){manager='yarn';break}
              if(await file(path.join(dir,'package-lock.json'))){manager='npm';break}
            }
          }
          manager||='npm';
        }
        return {cwd:base,exe,args:[base],entry,manager};
      }
      return {reason:'已识别 Electron 客户端，尚未找到构建入口或本机运行程序'};
    }
    const main=path.join(base,'main.py');
    if(await file(main)){
      const source=await readFile(main,'utf8');
      if(/^\s*(?:from|import)\s+(?:PySide[26]|PyQt[56]|tkinter|wx)\b/m.test(source)){
        const bins=['.venv','venv','.venv312'].map(v=>path.join(base,v,process.platform==='win32'?'Scripts':'bin'));
        const exe=await executable(process.platform==='win32'?'python':'python3',bins).catch(()=>null);
        return exe?{cwd:base,exe,args:[main]}:{reason:'已识别 Python 客户端，本机缺少解释器'};
      }
    }
  }
  for(const base of bases){
    const bundle=await packagedClient(base,root);
    if(bundle)return bundle;
  }
  return null;
}

export async function prepareDesktopLaunch(root,client){
  if(client.reason)throw Error(client.reason);
  if(client.manager){
    const manager=client.manager;
    if(!['npm','pnpm','yarn','bun'].includes(manager))throw Error('无法识别项目的构建工具：'+manager);
    // Windows npm-family shims are batch files. The command contains only an allowed manager and a fixed script.
    const windows=process.platform==='win32';
    const exe=windows?process.env.ComSpec:await executable(manager);
    const args=windows?['/d','/s','/c',manager+' run build']:['run','build'];
    try{
      await exec(exe,args,{cwd:client.cwd,env,timeout:240000,maxBuffer:8*1024*1024});
    }catch(e){
      const detail=String(e.stderr?.trim()||e.stdout?.trim()||e.message).slice(-1000);
      throw Error('当前源码构建失败：'+detail);
    }
  }
  if(client.entry && !await inside(root,client.entry).then(file,()=>false))
    throw Error('未找到当前项目的 Electron 启动文件');
}
