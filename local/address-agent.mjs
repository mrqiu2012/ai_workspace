import path from 'node:path';
import {readFile,realpath,stat} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {env,exec,executable} from './launch-plan.mjs';

const prompt='只读查找当前项目自己的正式服务器 HTTP(S) 访问地址。检查 README 的完整说明、子项目文档、部署和反向代理配置、源代码中指向生产后端的默认地址。比如本地开发代理 target 的生产上游也可作为 API 地址。仅检查项目内普通文本，不读密钥、.env、备份和依赖，不联网、不运行项目、不修改文件。忽略本地端口、第三方服务、仓库和示例地址。返回每个正式网页或 API 入口一次，必须附带明确写有该 URL 的项目相对路径和准确的从 1 开始的行号，不附查询参数，不猜地址。没有可核对的地址时返回空数组。';

export async function verifiedAddresses(root,items){
  const rows=new Map();
  for(const item of Array.isArray(items)?items.slice(0,24):[]){
    if(!item||typeof item.source!=='string'||typeof item.url!=='string'||!Number.isInteger(item.line)||item.line<1)continue;
    const parts=item.source.split(/[\\/]/);
    if(path.isAbsolute(item.source)||parts.some(p=>!p||p.startsWith('.')||/^(?:node_modules|vendor|backups?|secrets?|credentials?)$/i.test(p))||!/\.(?:md|rst|txt|[cm]?jsx?|tsx?|vue|php|py|go|rb|rs|sh|conf|json|yml|yaml|toml|ini|properties|xml|service|html|cs|java|kt|gradle)$/i.test(item.source))continue;
    let url;
    try{url=new URL(item.url)}catch{continue}
    if(!['http:','https:'].includes(url.protocol)||url.username||url.password||url.search||url.hash||!url.hostname.includes('.')||/^(?:127\.|0\.0\.0\.0$)|\.localhost$|(?:^|\.)example\.(?:com|net|org)$/i.test(url.hostname))continue;
    const target=path.resolve(root,...parts);
    try{
      if(await realpath(target)!==target||!target.startsWith(root+path.sep))continue;
      const info=await stat(target);if(!info.isFile()||info.size>2*1024*1024)continue;
      const line=(await readFile(target,'utf8')).split('\n')[item.line-1]||'';
      // Compare whole URL tokens, including path. A shared host or a longer lookalike is insufficient.
      const tokens=line.match(/https?:\/\/[^\s<>"'`|()[\]{},，。；]+/gi)||[];
      if(!tokens.some(token=>{try{return new URL(token.replace(/[.;]+$/,'')).href===url.href}catch{return false}}))continue;
      if(!rows.has(url.href))rows.set(url.href,{url:url.href,source:parts.join('/'),line:item.line,label:['网页地址','API 地址'].includes(item.label)?item.label:'访问地址'});
    }catch{continue}
  }
  return [...rows.values()].sort((a,b)=>Number(b.label==='网页地址')-Number(a.label==='网页地址'));
}

export async function detectAddresses(root){
  if(await realpath(root)!==root)throw Error('项目目录已变化，请重新扫描。');
  const bin=await executable('codex').catch(()=>{throw Error('找不到本机 Codex，请配置后重新检测。')});
  const schema=fileURLToPath(new URL('./address-schema.json',import.meta.url));
  const result=exec(bin,['exec','--ephemeral','--skip-git-repo-check','--sandbox','read-only','--output-schema',schema,'-C',root,prompt],{cwd:root,env,timeout:120000,maxBuffer:4*1024*1024});
  result.child.stdin.end();
  let data;
  try{const {stdout}=await result;data=JSON.parse(stdout.trim())}catch(e){throw Error(e.killed?'Agent 查找超时，请重试。':'本机 Codex 未能完成检测，请检查登录和连接后重试。')}
  if(!Array.isArray(data.addresses))throw Error('Agent 的返回格式有误，请重试。');
  const addresses=await verifiedAddresses(root,data.addresses);
  return {at:new Date().toISOString(),addresses};
}

export function withDetected(server,addresses){
  if(!addresses.length)return server;
  const rows=new Map((server?.addresses||(server?[server]:[])).map(s=>[s.url,s]));
  for(const s of addresses)if(!rows.has(s.url))rows.set(s.url,s);
  const all=[...rows.values()].sort((a,b)=>Number(b.label==='网页地址')-Number(a.label==='网页地址'));
  return {...all[0],addresses:all};
}
