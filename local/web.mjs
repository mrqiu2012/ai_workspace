import { createReadStream } from 'node:fs';
import { realpath, stat } from 'node:fs/promises';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';

const types = { '.htm':'text/html; charset=utf-8', '.html':'text/html; charset=utf-8', '.js':'text/javascript', '.mjs':'text/javascript', '.css':'text/css', '.svg':'image/svg+xml', '.png':'image/png', '.jpg':'image/jpeg', '.jpeg':'image/jpeg', '.gif':'image/gif', '.ico':'image/x-icon', '.webp':'image/webp', '.woff':'font/woff', '.woff2':'font/woff2', '.wasm':'application/wasm', '.mp3':'audio/mpeg', '.mp4':'video/mp4', '.webmanifest':'application/manifest+json' };
export function publicFiles(root) {
  return async (req, res) => {
    try {
      if (!['GET','HEAD'].includes(req.method)) { res.writeHead(405).end(); return; }
      const url = new URL(req.url, 'http://localhost');
      let name = decodeURIComponent(url.pathname);
      if (name.endsWith('/')) name += 'index.html';
      const parts = name.split('/');
      if (parts.some(part => part.startsWith('.') || part === 'node_modules' || part.includes('\\') || part.includes(':'))) throw Error();
      const type = types[path.extname(name).toLowerCase()];
      if (!type) throw Error();
      const file = await realpath(path.join(root, name));
      const relative = path.relative(root, file);
      if (relative.startsWith('..') || path.isAbsolute(relative) || relative.split(path.sep).some(part => part.startsWith('.') || part === 'node_modules') || !types[path.extname(file).toLowerCase()]) throw Error();
      const info = await stat(file);
      if (!info.isFile()) throw Error();
      res.writeHead(200, {'Content-Type':type,'Content-Length':info.size,'X-Content-Type-Options':'nosniff','Cache-Control':'no-cache'});
      if (req.method === 'HEAD') res.end();
      else await pipeline(createReadStream(file), res);
    } catch { if (!res.headersSent) res.writeHead(404); res.end(); }
  };
}
