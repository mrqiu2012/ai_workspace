import {fileURLToPath} from 'node:url';
import {build} from 'vite';

const root = fileURLToPath(new URL('..', import.meta.url));
await build({root});
process.argv.push('--open');
await import('../local/server.mjs');
