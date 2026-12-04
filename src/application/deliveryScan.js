// Browser fixtures stand in for the project files read by the local Agent.
const projectFiles={
 flow:{webBuild:'package.json',serverDeploy:'README.md'},
 quiz:{webBuild:'quiz-pc/package.json',clientBuild:'AI-Quiz/manifest.json',clientUpdate:'DEPLOY.md',serverDeploy:'DEPLOY.md'}
};

export function scanDelivery(p){
 const files=projectFiles[p.id]||{};
 const operations=[];
 const packages=[];
 if(files.webBuild)packages.push({kind:'web',label:'网站构建包',definition_path:files.webBuild});
 if(files.clientBuild)packages.push({kind:'client',label:'客户端安装包',definition_path:files.clientBuild});
 function add(id,kind,definition_path,input_kind,targets,expected_output){
  operations.push({id,kind,definition_path,input_kind,targets,expected_output});
 }
 if(packages.length)add('build','打包',packages[0].definition_path,'源码',['本地'],'构建包和指纹');
 if(files.clientBuild&&files.clientUpdate)add('publish','发布客户端更新',files.clientUpdate,'客户端安装包',['测试更新渠道','正式更新渠道'],'渠道回执');
 if(files.serverDeploy){
  const title=files.clientBuild?'部署服务端':'部署';
  add('deploy-source',title,files.serverDeploy,'源码',['测试环境','正式环境'],'目标服务运行版本');
  if(files.webBuild)add('deploy-artifact',title,files.serverDeploy,'网站构建包',['测试环境','正式环境'],'目标服务运行版本');
 }
 return {packages,operations};
}

export function artifactKind(build){
 // Earlier builds in this prototype were web ZIPs.
 return build.kind||(build.name?.endsWith('.zip')?'web':null);
}
