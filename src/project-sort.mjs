const names=new Intl.Collator('zh-CN',{numeric:true});
export function sortProjects(projects,order,sizes={}){
  const bySpace=order.startsWith('space');
  const direction=order.endsWith('asc')?1:-1;
  function value(p){
    if(bySpace)return sizes[p.id];
    if(p.lastCodeUpdatedAt===null&&!p.codeActivityPartial)return 0;
    return Date.parse(p.lastCodeUpdatedAt);
  }
  return [...projects].sort((a,b)=>{
    const x=value(a),y=value(b);
    const knownX=Number.isFinite(x),knownY=Number.isFinite(y);
    if(knownX!==knownY)return knownX?-1:1;
    if(knownX&&x!==y)return (x-y)*direction;
    return names.compare(a.chineseName||a.name,b.chineseName||b.name)||a.id.localeCompare(b.id);
  });
}
