import path from 'node:path';
import os from 'node:os';
import {constants} from 'node:fs';
import {open,readdir,realpath,lstat,rename,unlink} from 'node:fs/promises';
import {createHash,randomUUID} from 'node:crypto';

const limit=512*1024;
const envFile=/^\.env(?:\.[a-z\d_-]+)*$/i;
const template=/(?:^|\.)(?:example|template|sample|dist|bak|backup|old)(?:\.|$)/i;
const namePattern=/^(?:[A-Z][A-Z0-9_]*_)?API_?KEY(?:_[A-Z0-9_]+)?$/;
const tokenNames=new Set(['ANTHROPIC_AUTH_TOKEN','HF_TOKEN','HUGGINGFACEHUB_API_TOKEN','REPLICATE_API_TOKEN','CLOUDFLARE_API_TOKEN']);
const providers={OPENAI:'OpenAI',ANTHROPIC:'Anthropic',GEMINI:'Google Gemini',GOOGLE:'Google',DEEPSEEK:'DeepSeek',OPENROUTER:'OpenRouter',DASHSCOPE:'阿里云百炼',ARK:'火山方舟',MINIMAX:'MiniMax',MOONSHOT:'月之暗面',ZHIPU:'智谱',AZURE:'Azure',HF:'Hugging Face',HUGGINGFACEHUB:'Hugging Face'};
const idFor=(source,name)=>createHash('sha256').update(JSON.stringify([source,name])).digest('hex');
const version=s=>[s.dev,s.ino,s.size,s.mtimeMs,s.ctimeMs].join(':');

function keyName(name){return namePattern.test(name)||tokenNames.has(name)}
function status(raw){
  const value=raw.trim();
  if(!value)return '未填写';
  if(/\$[({\w]|`/.test(value))return '变量引用';
  if(/^(?:<[^>]*>|(?:your|replace|insert|example|placeholder|change[-_]?me)(?:[-_ ].*)?|x{3,}|\*+)$/i.test(value))return '示例值';
  return '已配置';
}

// Only offer in-place edits for simple single-line dotenv assignments.
function assignments(text){
  const found=new Map();
  const lines=text.split(/\r?\n/);
  for(let i=0;i<lines.length;i++){
    const m=lines[i].match(/^(\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*)(.*)$/);
    if(!m)continue;
    const start=i,quote=/^["'`]/.test(m[3])?m[3][0]:'';
    let raw=m[3],suffix='';
    if(quote){
      const endQuote=s=>{
        for(let j=0;j<s.length;j++){
          if(s[j]==='\\'&&quote!=="'"){j++;continue}
          if(s[j]===quote)return j;
        }
        return -1;
      };
      let part=raw.slice(1),end=endQuote(part);
      while(end<0&&i+1<lines.length){part=lines[++i];end=endQuote(part)}
      if(end<0)break;
      suffix=part.slice(end+1);raw=start===i?part.slice(0,end):'multiline';
    }else{
      const comment=raw.indexOf('#');
      if(comment>=0){suffix=raw.slice(comment);raw=raw.slice(0,comment)}
      const padding=raw.match(/\s*$/)[0];raw=raw.trimEnd();suffix=padding+suffix;
    }
    if(!keyName(m[2]))continue;
    const editable=start===i&&!found.has(m[2])&&/^\s*(?:#.*)?$/.test(suffix)&&!raw.includes('$(')&&quote!=='`'&&(quote||!raw.endsWith('\\'));
    found.set(m[2],{line:start,prefix:m[1],quote,suffix,status:status(raw),editable});
  }
  return found;
}

async function readConfig(file){
  if(await realpath(file)!==file)throw Error('来源路径已变化');
  const h=await open(file,constants.O_RDONLY|(constants.O_NOFOLLOW||0));
  try{
    const stat=await h.stat();
    if(!stat.isFile()||stat.nlink!==1||stat.size>limit)throw Error('不支持此配置文件');
    const bytes=await h.readFile();
    const text=bytes.toString('utf8');
    if(text.includes('\0')||!Buffer.from(text).equals(bytes))throw Error('不是 UTF-8 文本配置');
    return {text,stat};
  }finally{await h.close()}
}

export async function scanKeys(projects,{home=os.homedir(),environment=process.env}={}){
  const rows=[],visited=new Set();
  let skipped=0;
  function add(source,scope,name,state,fields={}){
    const prefix=name.replace(/^(?:VITE_|NEXT_PUBLIC_|REACT_APP_)/,'').split('_')[0];
    rows.push({id:idFor(source,name),provider:providers[prefix]||(prefix==='API'?'其他':prefix),name,source,scope,status:state,...fields});
  }
  for(const name of Object.keys(environment))if(keyName(name))add('工作台进程环境','本机',name,status(environment[name]||''));
  async function inspect(file,scope,kind){
    if(visited.has(file))return;
    visited.add(file);
    try{
      const {text,stat}=await readConfig(file);
      if(kind==='codex'){
        // Codex provider declarations point to environment variables by name.
        let provider='';
        const declared=new Set();
        for(const [index,line] of text.split(/\r?\n/).entries()){
          if(/^\s*\[/.test(line))provider=line.match(/^\s*\[model_providers\.["']?([a-zA-Z0-9_-]+)["']?\]\s*(?:#.*)?$/)?.[1]||'';
          const name=provider&&line.match(/^\s*env_key\s*=\s*["']([A-Z_][A-Z0-9_]*)["']\s*(?:#.*)?$/)?.[1];
          if(name&&!declared.has(name)){
            declared.add(name);
            add(file,scope,name,'变量引用',{line:index+1,provider});
          }
        }
      }else if(kind==='claude'){
        for(const [name,v] of Object.entries(JSON.parse(text).env||{}))if(keyName(name)&&typeof v==='string')add(file,scope,name,status(v));
      }else for(const [name,m] of assignments(text)){
        const writable=kind==='dotenv'&&m.editable;
        add(file,scope,name,m.status,{line:m.line+1,...(writable?{editable:true,revision:version(stat)}:{})});
      }
    }catch(e){if(e.code!=='ENOENT'&&e.code!=='ENOTDIR')skipped++}
  }
  for(const file of ['.zshrc','.zprofile','.bashrc','.bash_profile','.profile'])await inspect(path.join(home,file),'本机','shell');
  await inspect(path.join(environment.CODEX_HOME||path.join(home,'.codex'),'config.toml'),'本机','codex');
  await inspect(path.join(home,'.claude/settings.json'),'本机','claude');
  const dirs=new Set();
  async function scanDir(dir,scope){
    if(dirs.has(dir))return;
    dirs.add(dir);
    try{
      if(await realpath(dir)!==dir)return;
      for(const e of await readdir(dir,{withFileTypes:true}))if(e.isFile()&&envFile.test(e.name)&&!template.test(e.name))await inspect(path.join(dir,e.name),scope,'dotenv');
    }catch(e){if(e.code!=='ENOENT'&&e.code!=='ENOTDIR')skipped++}
  }
  for(const p of projects.filter(p=>p.type!=='自媒体')){
    const root=p.path,scope=p.chineseName||p.name;
    await scanDir(root,scope);
    for(const sub of ['server','client','api','web','backend','frontend','config'])await scanDir(path.join(root,sub),scope);
    for(const sub of ['apps','packages','services']){
      const parent=path.join(root,sub);
      try{
        if(await realpath(parent)!==parent)continue;
        for(const e of await readdir(parent,{withFileTypes:true}))if(e.isDirectory()&&!e.name.startsWith('.'))await scanDir(path.join(parent,e.name),scope);
      }catch(e){if(e.code!=='ENOENT'&&e.code!=='ENOTDIR')skipped++}
    }
  }
  return {rows,skipped,at:new Date().toISOString()};
}

export async function replaceKey(row,revision,value){
  if(!row?.editable||!envFile.test(path.basename(row.source))||!keyName(row.name))throw Error('此来源只支持查看');
  if(typeof value!=='string'||!/^[-A-Za-z0-9_./+:=~]{1,4096}$/.test(value))throw Error('请输入单行 API Key，可使用字母、数字和常见密钥符号');
  const {text,stat}=await readConfig(row.source);
  const field=assignments(text).get(row.name);
  if(!field?.editable||revision!==row.revision||version(stat)!==revision)throw Error('配置文件已变化，请重新扫描');
  const parts=text.split(/(\r?\n)/);
  parts[field.line*2]=field.prefix+field.quote+value+field.quote+field.suffix;
  const next=parts.join('');
  const tmp=path.join(path.dirname(row.source),'.workbench-key-'+randomUUID());
  const handle=await open(tmp,'wx',0o600);
  try{
    try{await handle.writeFile(next);await handle.chmod(stat.mode&0o777);await handle.sync()}finally{await handle.close()}
    if(await realpath(row.source)!==row.source||version(await lstat(row.source))!==revision)throw Error('配置文件已变化，请重新扫描');
    await rename(tmp,row.source);
    const checked=await readConfig(row.source);
    if(checked.text!==next)throw Error('配置已写入，回读结果有变化，请重新扫描');
    return {revision:version(checked.stat),status:status(value)};
  }finally{await unlink(tmp).catch(e=>{if(e.code!=='ENOENT')throw e})}
}
