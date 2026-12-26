import http from 'node:http';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { handle } from './lib/handler.js';
const TYPE = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' };
// a public link needs a limit: 30 messages in five minutes for one visitor, and three model calls at a time
const hits = new Map(); let running = 0; const queue = [];
function tooMany(q) {
  const who = q.headers['cf-connecting-ip'] ?? q.socket.remoteAddress, now = Date.now(), list = (hits.get(who) ?? []).filter(t => now - t < 3e5);
  list.push(now); hits.set(who, list); if (hits.size > 5000) hits.clear();
  return list.length > 30;
}
const turn = async f => { if (running >= 3) await new Promise(r => queue.push(r)); running++; try { return await f(); } finally { running--; queue.shift()?.(); } };
const root = new URL('./public/', import.meta.url).pathname;
// Cloudflare keeps scripts for hours, so a changed file needs a new address
const version = createHash('sha1').update(await readFile(root + 'app.js')).update(await readFile(root + 'style.css')).digest('hex').slice(0, 8);
http.createServer(async (q, s) => {
  const send = (code, o) => { s.writeHead(code, { 'content-type': 'application/json' }); s.end(JSON.stringify(o)); };
  try {
    const path = new URL(q.url, 'http://x').pathname;
    if (q.method === 'POST') {
      let raw = ''; for await (const c of q) { raw += c; if (raw.length > 50000) return send(413, { error: 'Too long' }); }
      let body; try { body = JSON.parse(raw); } catch { return send(400, { error: 'Could not read that' }); }
      if (path !== '/api/turn') return send(...await handle(path, body ?? {}));
      if (tooMany(q)) return send(429, { error: 'That was a lot of messages, please wait a few minutes' });
      return send(...await turn(() => handle(path, body ?? {})));
    }
    const file = join(root, normalize(path === '/' ? '/index.html' : path));
    if (!file.startsWith(root)) return send(404, { error: 'Not found' });
    let data = await readFile(file).catch(() => null);
    if (!data) return send(404, { error: 'Not found' });
    if (data && file.endsWith('index.html')) data = String(data).replace(/"(app\.js|style\.css)"/g, `"$1?v=${version}"`);
    s.writeHead(200, { 'cache-control': extname(file) === '.woff2' ? 'max-age=604800' : 'no-cache', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'content-security-policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'", 'content-type': TYPE[extname(file)] ?? 'application/octet-stream' }); s.end(data);
  } catch (e) { console.error(e); send(500, { error: 'Something broke on our side, please send it again' }); }
}).listen(process.env.PORT ?? 4319, () => console.log('http://localhost:' + (process.env.PORT ?? 4319)));
