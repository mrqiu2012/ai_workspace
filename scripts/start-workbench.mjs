import {existsSync} from 'node:fs';
import {fileURLToPath} from 'node:url';

if (!existsSync(new URL('../dist/client/index.html', import.meta.url))) {
  const {build} = await import('vite');
  await build({root: fileURLToPath(new URL('..', import.meta.url))});
}
process.argv.push('--open');
await import('../local/server.mjs');
