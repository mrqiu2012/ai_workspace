// One IPC child per managed service. Closing the owning Agent also closes this listener.
import http from 'node:http';
import {workbenchLink} from './workbench-entry.mjs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { publicFiles } from './web.mjs';

process.on('disconnect', () => process.exit(0));
process.on('message', message => { if (message === 'stop') process.exit(0); });
try {
  const root = process.cwd();
  let listener;
  if (['static','workbench'].includes(process.argv[2])) {
    listener = http.createServer(process.argv[2] === 'workbench' ? workbenchLink(root) : publicFiles(root));
    await new Promise((ok, fail) => listener.once('error', fail).listen(0, '127.0.0.1', ok));
  } else if(['planned','dependencies'].includes(process.argv[2])){
    const {launch}=await import('./managed-launch.mjs');
    const port=await launch(root,JSON.parse(process.argv[3]),process.argv[2]==='dependencies');
    process.send({port});
  } else {
    const vite = await import(pathToFileURL(path.join(root, 'node_modules/vite/dist/node/index.js')).href);
    const server = await vite.createServer({ root, clearScreen:false, server:{host:'127.0.0.1',port:0,open:false,https:false,strictPort:false} });
    await server.listen();
    listener = server.httpServer;
  }
  if(listener){
  const address = listener.address();
  if (address?.address !== '127.0.0.1') throw Error('未能核验回环监听地址');
  process.send({port:address.port});
  }
} catch (error) {
  process.send({error:error.message}, () => process.exit(1));
}
