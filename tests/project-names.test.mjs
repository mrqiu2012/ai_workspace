import test from 'node:test';
import assert from 'node:assert/strict';
import {catalogPresentation,inspectProjectInfo} from '../local/project-names.mjs';

const issue={id:'issue',name:'黎曼猜想',type:'自媒体',path:process.cwd(),description:'本期已找到文稿。',descriptionSource:'本期文稿.md'};

test('首页使用已有资料，首次发现不会请求命名或伪造核验时间',()=>{
  assert.deepEqual(catalogPresentation(issue),{chineseName:'黎曼猜想'});
  const app={name:'workspace',type:'应用'};
  assert.equal(catalogPresentation(app).chineseName,'workspace');
  assert.equal(catalogPresentation(app,{chineseName:'workspace（应用）'}).chineseName,'workspace');
  assert.equal(catalogPresentation(app,{chineseName:'工作台'}).chineseName,'工作台');
  const verified={chineseName:'本地工作台',description:'管理本地项目。',descriptionSource:'README.md',infoVerifiedAt:'2026-12-04T08:00:00Z'};
  assert.deepEqual(catalogPresentation(app,null,verified),verified);
});

test('打开项目时 Agent 读取当前资料后才能提交，保留本期标题及文件依据',async()=>{
  let reads=0;
  const metadata={chineseName:issue.name,description:'介绍黎曼猜想。',source:issue.descriptionSource};
  const run=async({dispatch})=>{
    await assert.rejects(dispatch('submit_project_info',metadata),/先核对/);
    const info=await dispatch('inspect_project_info',{});
    assert.deepEqual(info.materials,[{source:issue.descriptionSource,text:issue.description}]);
    await assert.rejects(dispatch('submit_project_info',{...metadata,chineseName:'别的选题'}),/原标题/);
    await assert.rejects(dispatch('submit_project_info',{...metadata,source:'别期.md'}),/依据文件/);
    await dispatch('submit_project_info',metadata);
    return {agent:'测试执行器'};
  };
  const result=await inspectProjectInfo(issue,async()=>{reads++;return {project:issue}},run);
  assert.equal(reads,1);
  assert.equal(result.project.id,issue.id);
  assert.equal(result.project.description,metadata.description);
  assert.ok(result.project.infoVerifiedAt);
  assert.equal(issue.description,'本期已找到文稿。');
});
