import { readFile, readdir, realpath, stat } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { collectionName, describe, excludedRoot, temporaryHint } from './project-info.mjs';
import { mediaLibrary, mediaGroup, sharedMedia, articleShelf, articleDrafts, episodeFolders, softwareType, groupIssues } from './categories.mjs';
import { localizeDescriptions } from './chinese-descriptions.mjs';
import { createHash } from 'node:crypto';

const ignored = new Set(['node_modules', 'vendor', 'dist', 'build', 'target', 'coverage', '__pycache__', 'Library', 'Applications']);
const markers = ['.git', 'package.json', 'index.html', 'pyproject.toml', 'requirements.txt', 'go.mod', 'Cargo.toml', 'pom.xml', 'project.godot'];
export const projectId = root => createHash('sha256').update(process.platform === 'win32' ? root.toLowerCase() : root).digest('hex').slice(0, 24);

async function viteEntry(root,dir,pkg){
  if(!['dev','start'].some(key=>pkg?.scripts?.[key]?.trim()==='vite'))return false;
  const binary=path.join(root,dir,'node_modules/vite/dist/node/index.js');
  return (await stat(binary).catch(()=>null))?.isFile()===true;
}

async function childWebRoot(root,files,identity){
  const sourceDir=path.dirname(identity.descriptionSource||'.');
  const folders=files.filter(e=>e.isDirectory()&&!excludedRoot(e.name)&&!e.name.startsWith('.'));
  const preferred=folders.find(e=>e.name===sourceDir);
  const candidates=preferred?[preferred]:folders.filter(e=>/^(?:.*[-_])?(?:web|frontend|pc)$/i.test(e.name));
  const matches=[];
  for(const {name} of candidates){
    const pkg=await readFile(path.join(root,name,'package.json'),'utf8').then(JSON.parse).catch(()=>null);
    if(await viteEntry(root,name,pkg)&&(await stat(path.join(root,name,'index.html')).catch(()=>null))?.isFile())matches.push(name);
  }
  return matches.length===1?matches[0]:null;
}

export async function inspect(root, files, reviewed) {
  files ??= await readdir(root,{withFileTypes:true});
  const entries = new Set(files.map(file=>file.name));
  let adapter = null, reason = '尚未识别可启动的 Web 服务';
  if (entries.has('package.json')) {
    try {
      const pkg = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
      if (pkg.localWorkbench === true) adapter = 'workbench';
      else if (['dev', 'start'].some(key => pkg.scripts?.[key]?.trim() === 'vite')) {
        if (await viteEntry(root,'.',pkg)) adapter = 'vite';
        else reason = '已识别 Vite，请先在项目中安装其依赖';
      } else if (/^next dev(?:\s|$)/.test(pkg.scripts?.dev||'')) adapter='next';
      else reason = '运行时由本机 Agent 分析项目脚本';
    } catch { reason = '无法读取 package.json'; }
  } else if (entries.has('index.html') && !markers.slice(3).some(name => entries.has(name)) && !files.some(file=>/\.php$|^(?:app|main|server)\.(?:py|js|mjs)$/i.test(file.name))) {
    adapter = 'static';
  }
  let identity=await describe(root,files);
  if(reviewed?.catalogCategory==='临时项目' && reviewed.entry && files.some(f=>f.isFile() && f.name===reviewed.entry)){
    const directPage=/\.html?$/i.test(reviewed.entry) && !entries.has('package.json');
    identity={...identity,chineseName:reviewed.chineseName,description:reviewed.description,descriptionSource:reviewed.entry,
      catalogCategory:reviewed.catalogCategory,temporaryKind:reviewed.temporaryKind,...(directPage?{staticPage:reviewed.entry}:{})};
  }
  if(identity?.staticPage)adapter='static';
  const runtimeDir=identity&&!adapter&&!entries.has('package.json')?await childWebRoot(root,files,identity):null;
  if(runtimeDir)adapter='vite';
  return { identity, runtimeDir, type:identity?softwareType(root,[...entries],identity.description):null, boundary:markers.some(name=>entries.has(name)), adapter, reason:adapter?'':reason };
}

export async function registered(home) {
  const roots = new Set();
  let available = false;
  try {
    const state = JSON.parse(await readFile(path.join(home, '.codex-global-state.json'), 'utf8'));
    for (const [key, values] of Object.entries(state)) {
      if (/(?:^|:)electron-saved-workspace-roots(?::|$)/.test(key) && Array.isArray(values)) {
        available = true;
        for (const value of values) if (typeof value === 'string' && path.isAbsolute(value)) roots.add(value);
      }
    }
  } catch {}
  try {
    const config = await readFile(path.join(home, 'config.toml'), 'utf8');
    available = true;
    for (const match of config.matchAll(/^\s*\[projects\.(?:"((?:\\.|[^"\\])*)"|'([^']*)')\]\s*(?:#.*)?$/gm)) {
      try {
        const value = match[2] ?? JSON.parse('"'+match[1]+'"');
        if (path.isAbsolute(value)) roots.add(value);
      } catch {}
    }
  } catch {}
  return { roots: [...roots], available };
}

export async function mainTree(root) {
  try {
    const link = await readFile(path.join(root, '.git'), 'utf8');
    if (!link.startsWith('gitdir: ')) return root;
    const dir = path.resolve(root, link.slice(8).trim());
    const common = await realpath(path.resolve(dir, (await readFile(path.join(dir, 'commondir'), 'utf8')).trim()));
    if (path.basename(common) === '.git') return path.dirname(common);
  } catch {}
  return root;
}

export async function discover(manual, codexDirectory=process.env.CODEX_HOME || path.join(os.homedir(), '.codex')) {
  const codex = await registered(codexDirectory), found = new Map(), gaps = [], issues=[];
  async function visit(input, source, depth, visited, budget, library=null) {
    let root;
    try {
      if (visited.has(input) || excludedRoot(input,true)) return;
      root = await realpath(input);
      if (visited.has(root) || excludedRoot(root,true)) return;
      visited.add(root);
      if (++budget.count > 400) { budget.limited = true; return; }
      const name=path.basename(root);
      const files=await readdir(root,{withFileTypes:true});
      const container=mediaLibrary(name) || mediaGroup(name) || files.some(f=>f.name==='选题目录.md');
      if(library && sharedMedia(name))return;
      const articles=library && articleShelf(name);
      if(!container){
        const rows=articles?await articleDrafts(root):await episodeFolders(root,files,Boolean(library));
        if(rows.length || articles){
          for(const row of rows)issues.push({...row,library:library||path.dirname(root),origin:source});
          return;
        }
      }
      const info=container?{identity:null,boundary:false}:await inspect(root,files);
      if (info.identity) {
        const canonical = await mainTree(root);
        let p = found.get(canonical);
        if (!p) {
          const capability = canonical === root ? info : await inspect(canonical);
          if(!capability.identity) return;
          p = { ...capability.identity, type:capability.type, id: projectId(canonical), name: path.basename(canonical), path: canonical, sources: [], worktrees: [], adapter: capability.adapter, reason: capability.reason };
          found.set(canonical, p);
        }
        if (!p.sources.includes(source)) p.sources.push(source);
        if (canonical !== root && !p.worktrees.includes(root)) p.worktrees.push(root);
        return;
      }
      if (container || (depth > 0 && (!info.boundary || collectionName(name) || /游戏$|^games$/i.test(name)))) {
        for (const entry of files) {
          if (budget.limited) break;
          if (entry.isDirectory() && !entry.name.startsWith('.') && !ignored.has(entry.name))
            await visit(path.join(root, entry.name), source, container?0:depth-1, visited, budget, container?root:library);
        }
      }
    } catch (error) { gaps.push({ path: input, reason: error.code || error.message }); }
  }
  // Directly registered edit/export subdirectories resolve to their owning issue too.
  async function fromSource(input, source, depth, budget){
    const absolute=await realpath(input).catch(()=>input);
    let owner=absolute;
    while(path.dirname(owner)!==owner){
      const parent=path.dirname(owner);
      if(mediaLibrary(path.basename(parent)) || mediaGroup(path.basename(parent))){
        return visit(owner,source,0,new Set(),budget,parent);
      }
      owner=parent;
    }
    // An explicitly registered test or example folder inside a real repository is not a separate project.
    let ancestor=path.dirname(absolute);
    while(ancestor!==path.dirname(ancestor)){
      const relative=path.relative(ancestor,absolute).split(path.sep);
      if(relative.some(part=>/^(?:tests?|examples?|demos?|samples?|fixtures?)$/i.test(part))
        && (await Promise.all(['.git','package.json','pyproject.toml','go.mod','Cargo.toml'].map(file=>stat(path.join(ancestor,file)).catch(()=>null)))).some(Boolean))return;
      ancestor=path.dirname(ancestor);
    }
    return visit(absolute,source,Math.max(depth,temporaryHint(path.basename(absolute))?1:0),new Set(),budget);
  }
  for (const root of codex.roots) await fromSource(root,'Codex',collectionName(path.basename(root)) || /游戏$|^games$/i.test(path.basename(root))?1:0,{count:0});
  for (const root of manual) {
    const budget = { count: 0 };
    await fromSource(root,'指定目录',3,budget);
    if (budget.limited) gaps.push({ path: root, reason: '达到单次扫描 400 个目录的上限' });
  }
  const projects=[...found.values(),...groupIssues(issues,projectId)].sort((a,b)=>a.name.localeCompare(b.name));
  await localizeDescriptions(projects);
  return { projects, roots: manual, codexAvailable: codex.available, gaps, scannedAt: new Date().toISOString() };
}
