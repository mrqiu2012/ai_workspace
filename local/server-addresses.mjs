import path from 'node:path';
import {readdir} from 'node:fs/promises';
import {excerpt} from './project-info.mjs';

const production=/生产|线上|正式|production|live site/i;
const endpoint=/站点|入口|地址|网址|域名|环境|官网|homepage|website|url|endpoint|site/i;
const auxiliary=/第三方|供应商|依赖服务|示例|测试|预发|旧地址|third.party|example|staging|localhost/i;
const deployDoc=/^(?:deploy(?:ment)?|部署(?:说明|文档|指南)?|生产部署)(?:[._-]zh(?:-cn)?)?\.md$/i;
function role(label){
  if(/\bapi\b|接口|后端/i.test(label))return 'API 地址';
  if(/\bh5\b|\bweb\b|网页|网站|前端|官网|电脑|手机/i.test(label))return '网页地址';
  return '访问地址';
}
function webUrl(raw){
  try{
    const url=new URL(raw);
    if(!['https:','http:'].includes(url.protocol)||url.username||url.password||url.search||url.hash||
      !url.hostname.includes('.')||/^(?:127\.|0\.0\.0\.0$)|(?:^|\.)example\.(?:com|net|org)$|\.localhost$/i.test(url.hostname))return null;
    return url.href;
  }catch{return null}
}
// URLs in a command, a changelog entry or an unrelated Markdown link do not establish a deployment target.
export function documentAddresses(text,source){
  const lines=text.split(/\r?\n/),found=[];
  let section='',fence='';
  for(const [i,line] of lines.entries()){
    const trim=line.trim();
    const marker=trim.match(/^(`{3,}|~{3,})/);
    if(marker){if(!fence)fence=marker[1];else if(marker[1].startsWith(fence))fence='';continue}
    if(fence)continue;
    if(/^#{1,6}\s/.test(trim)){section=trim;continue}
    const cell=trim.match(/^\|\s*([^|]+)\|\s*([^|]+)/);
    const inline=trim.match(/^[-*\s]*(.{1,48}?)[：:]\s*(?=\[|`|https?:)/i);
    const label=(cell?.[1]||inline?.[1]||'').replace(/[*`]/g,'').trim();
    if(auxiliary.test(label)||auxiliary.test(section)||/^[-*]?\s*(?:curl|wget|export)\b/i.test(trim))continue;
    const explicit=endpoint.test(label)&&(production.test(label)||role(label)!=='访问地址'||deployDoc.test(path.basename(source)));
    const sectionEntry=production.test(section)&&endpoint.test(section)&&!cell&&!inline;
    if(!explicit&&!sectionEntry)continue;
    const value=cell?.[2]||trim;
    const match=value.match(/https?:\/\/[^\s|`<>()[\]，。；]+/i);
    if(!match)continue;
    const url=webUrl(match[0]);if(!url)continue;
    found.push({url,label:role(label||section+' '+trim.split(match[0])[0]),source,line:i+1});
  }
  return found;
}
async function docsIn(root,dir){
  const entries=await readdir(path.join(root,dir),{withFileTypes:true}).catch(()=>[]);
  return entries.filter(e=>e.isFile()&&(deployDoc.test(e.name)||/^README(?:[._-]zh(?:-cn)?)?\.md$/i.test(e.name)))
    .sort((a,b)=>Number(deployDoc.test(b.name))-Number(deployDoc.test(a.name))||a.name.localeCompare(b.name))
    .map(e=>path.join(dir,e.name));
}
export async function serverAddresses(root,deployFiles){
  const found=[];
  for(const name of deployFiles.filter(n=>n.endsWith('.conf')).sort()){
    const source=path.join('deploy',name),config=await excerpt(root,source);
    const host=config.match(/^\s*server_name\s+([\w.-]+\.[\w-]+)\s*;/m)?.[1];
    const url=host&&webUrl((/listen\s+443\b/.test(config)?'https://':'http://')+host+'/');
    if(url)found.push({url,label:'访问地址',source});
  }
  const entries=await readdir(root,{withFileTypes:true});
  const components=entries.filter(e=>e.isDirectory()&&/(?:^|[-_])(?:web|client|frontend|pc|server|backend|api)(?:$|[-_])/i.test(e.name)).map(e=>e.name).sort();
  const docs=(await Promise.all(['','docs','deploy',...components.slice(0,24)].map(d=>docsIn(root,d)))).flat();
  for(const file of docs)found.push(...documentAddresses(await excerpt(root,file),file));
  const distinct=new Map();
  for(const addr of found){
    const existing=distinct.get(addr.url);
    if(!existing)distinct.set(addr.url,addr);
    else if(existing.label==='访问地址'&&addr.label!=='访问地址')existing.label=addr.label;
  }
  const rank={'网页地址':0,'访问地址':1,'API 地址':2};
  const addresses=[...distinct.values()].sort((a,b)=>rank[a.label]-rank[b.label]);
  return addresses.length?{...addresses[0],addresses}:null;
}
