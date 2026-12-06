import {codexFailure} from './codex-error.mjs';
import {projectPrompt} from './agent-prompt.mjs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {mkdir,readdir,realpath,stat} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {runCodex} from './codex-model.mjs';

const schema=fileURLToPath(new URL('./package-result.json',import.meta.url));
export async function packageApplication(project){
  const root=await realpath(project.path);
  if(root!==project.path)throw Error('项目目录已变化');
  const output=path.join('dist','workbench-packages',randomUUID());
  // Reserve a new, empty output folder so reconciliation cannot pick up a previous build.
  let parent=root;
  for(const part of ['dist','workbench-packages']){
    parent=path.join(parent,part);
    await mkdir(parent).catch(error=>{if(error.code!=='EEXIST')throw error});
    if(await realpath(parent)!==parent)throw Error('打包输出目录指向其他位置');
  }
  await mkdir(path.join(root,output));
  const prompt=projectPrompt({root,type:project.type,outputDirectory:output},'把当前版本打成可交付的本地包，成品放进指定输出目录。');
  const started=Date.now();
  const job=runCodex(['exec','--ephemeral','--skip-git-repo-check','--sandbox','workspace-write','--output-schema',schema,'-C',root,'-'],{cwd:root,timeout:900000,maxBuffer:8*1024*1024},prompt);
  let report;
  try{report=JSON.parse((await job).stdout.trim())}catch(e){throw codexFailure(e,'未收到 Codex 的打包回执')}
  const artifacts=await packageReceiptFiles(root,output,report.files,started);
  return {key:'打包',outcome:artifacts.length?'已打包':'未取得产物',verification:artifacts.length||!report.files.length?report.summary:'本次输出目录中没有核验到可交付文件：'+output,artifacts,at:new Date().toISOString()};
}

const checksumFile=name=>/^(?:sha(?:1|256|512)sums?(?:\.txt)?|checksums?(?:\.txt)?|.+\.(?:sha1|sha256|sha512|md5))$/i.test(name);
const packagedFile=name=>/\.(?:zip|tar(?:\.(?:gz|bz2|xz|zst))?|tgz|dmg|pkg|exe|msi|msix|apk|aab|ipa|deb|rpm|appimage|jar|war|whl|nupkg|vsix)$/i.test(name);

export async function packageReceiptFiles(root,output,names,started){
  if(!names.length)return [];
  const reported=await verifiedPackageFiles(root,output,names,started);
  const products=reported.filter(file=>!checksumFile(file.name));
  const checksums=reported.filter(file=>checksumFile(file.name));
  if(products.length)return [...products,...checksums];

  // Some agents describe the contents of the archive or return display links.
  // Only reconcile final packages placed directly in this operation's reserved directory.
  const dir=path.join(root,output);
  if(await realpath(dir).catch(()=>null)!==dir)return [];
  const entries=await readdir(dir,{withFileTypes:true});
  const files=entries.filter(e=>e.isFile()&&!e.name.startsWith('.')&&packagedFile(e.name)).map(e=>e.name).sort();
  const packages=await verifiedPackageFiles(root,output,files,started);
  return packages.length?[...packages,...checksums]:[];
}

export async function verifiedPackageFiles(root,output,names,started){
  const directory=path.resolve(root,output),artifacts=[];
  const seen=new Set();
  for(const name of names){
    if(typeof name!=='string'||!name||name.includes('\0')||name.split(path.sep).includes('..'))continue;
    const fromRoot=path.resolve(root,name);
    const file=fromRoot.startsWith(directory+path.sep)?fromRoot:path.resolve(directory,name);
    if(!file.startsWith(directory+path.sep)||seen.has(file)||await realpath(file).catch(()=>null)!==file)continue;
    seen.add(file);
    const info=await stat(file).catch(()=>null);
    if(info?.isFile()&&info.size>0&&info.ctimeMs>=started-1000)artifacts.push({name:path.basename(file),path:path.relative(root,file),bytes:info.size});
  }
  return artifacts;
}
