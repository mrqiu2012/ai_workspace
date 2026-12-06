import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {readFileSync,writeFileSync,renameSync} from 'node:fs';

export function scanCache(directory){
  const file=key=>path.join(directory,'scan-v1-'+key+'.json');
  function read(key){
    try{return JSON.parse(readFileSync(file(key),'utf8'))}catch{return null}
  }
  function write(key,value){
    const tmp=file(key)+'.'+randomUUID()+'.tmp';
    writeFileSync(tmp,JSON.stringify(value),{mode:0o600});
    renameSync(tmp,file(key));
  }
  function detail(project){
    const value=read(project.id);
    return value?.snapshot?.project?.path===project.path&&value.snapshot.project.type===project.type?value:null;
  }
  function patch(project,mutate){
    const value=detail(project);
    if(value){mutate(value);write(project.id,value)}
  }
  return {read,write,detail,patch};
}
