// Keep managed links on the public workbench that owns the project catalog and runtime state.
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync, realpathSync, writeFileSync, renameSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';

function registration(root) {
  const key = createHash('sha256').update(realpathSync(root)).digest('hex');
  return path.join(process.env.WORKBENCH_DATA || path.join(os.homedir(), '.project-workbench'), 'instance-' + key + '.json');
}
export function registerWorkbench(root, origin, instance) {
  const file = registration(root);
  const temp = file + '.' + randomUUID() + '.tmp';
  writeFileSync(temp, JSON.stringify({origin, instance}), {mode: 0o600});
  renameSync(temp, file);
}
export async function workbenchOrigin(root, fallbackOrigin) {
  const candidates = [];
  try { candidates.push(JSON.parse(readFileSync(registration(root), 'utf8'))); } catch {}
  const parent = fallbackOrigin || process.env.WORKBENCH_PUBLIC_ORIGIN || (process.env.WORKBENCH_PORT && 'http://127.0.0.1:' + process.env.WORKBENCH_PORT);
  if (parent) candidates.push({origin: parent});
  for (const candidate of candidates) {
    const {origin, instance} = candidate || {};
    if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(origin)) continue;
    try {
      const response = await fetch(origin + '/api/identity', {redirect: 'error', signal: AbortSignal.timeout(2000)});
      const identity = await response.json();
      if (response.ok && identity.app === 'local-project-workbench' && (!instance || identity.instance === instance)) return origin;
    } catch {}
  }
  throw Error('尚未找到可用的本机项目工作台');
}
export function workbenchLink(root) {
  return async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!['GET', 'HEAD'].includes(req.method)) return res.writeHead(405).end();
    try {
      const origin = await workbenchOrigin(root);
      const target = new URL(origin);
      const incoming = new URL(req.url, 'http://localhost');
      target.pathname = incoming.pathname;
      target.search = incoming.search;
      res.writeHead(302, {Location: target.href}).end();
    } catch (error) {
      res.writeHead(503, {'Content-Type': 'text/plain; charset=utf-8'}).end(error.message);
    }
  };
}
