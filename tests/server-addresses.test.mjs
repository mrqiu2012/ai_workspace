import test from 'node:test';
import assert from 'node:assert/strict';
import {documentAddresses} from '../local/server-addresses.mjs';

test('部署表分别提取网页和 API，保留路径与行号',()=>{
  const doc=['## 部署环境','| H5 站点 | https://app.product.test/web/ → 站点根目录 |','| API 站点 | https://api.product.test |','| SSH 服务器 | user@host |'].join('\n');
  assert.deepEqual(documentAddresses(doc,'DEPLOY.md').map(a=>[a.label,a.url,a.line]),[
    ['网页地址','https://app.product.test/web/',2],['API 地址','https://api.product.test/',3]]);
});
test('组件生产入口下的正文可识别，示例链接和命令不参与',()=>{
  const doc=['## 生产入口','电脑和手机共用 https://app.product.test/ 。','```sh','生产地址：https://unused.product.test/','```','## 参考资料','[托管说明](https://gitee.com/enterprises)','测试地址：https://staging.product.test','Production URL: https://app.product.test/site'].join('\n');
  assert.deepEqual(documentAddresses(doc,'client/README.md').map(a=>a.url),['https://app.product.test/','https://app.product.test/site']);
});
