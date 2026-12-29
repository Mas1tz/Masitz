// Kør siden på din egen computer:  npm install  og så  npm start
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
if (!process.env.KV_REST_API_URL) process.env.LANDBRUG_LAGER ||= path.resolve('.lager');
const api = (await import('./server/api.mjs')).default;
const PORT = Number(process.env.PORT || 8888), ROD = path.resolve('public');
const TYPE = { html: 'text/html; charset=utf-8', css: 'text/css', js: 'text/javascript', webmanifest: "application/manifest+json", webp: 'image/webp', jpg: 'image/jpeg', png: 'image/png', woff2: 'font/woff2', txt: 'text/plain; charset=utf-8' };
const CSP = JSON.parse(await readFile('vercel.json', 'utf8')).headers[0].headers.find((h) => h.key === 'Content-Security-Policy').value;
http.createServer(async (q, r) => {
  const url = new URL(q.url, `http://${q.headers.host}`);
  if (url.pathname.startsWith('/api/')) {
    const dele = []; for await (const d of q) dele.push(d);
    const s = await api(new Request(url, { method: q.method, headers: q.headers, body: ['GET', 'HEAD'].includes(q.method) ? undefined : Buffer.concat(dele) }), { ip: q.socket.remoteAddress });
    const h = Object.fromEntries(s.headers), c = s.headers.getSetCookie(); if (c.length) h['set-cookie'] = c;
    r.writeHead(s.status, h); if (s.body) for await (const d of s.body) r.write(d); return r.end();
  }
  const send = async (f) => { const b = await readFile(f); r.writeHead(200, { 'content-type': TYPE[f.split('.').pop()] || 'application/octet-stream', 'content-security-policy': CSP }); r.end(b); };
  const f = path.join(ROD, decodeURIComponent(url.pathname)); if (!f.startsWith(ROD)) { r.writeHead(403); return r.end(); }
  try { await send(f); } catch { await send(path.join(ROD, 'index.html')); }
}).listen(PORT, () => console.log(`Åbn http://localhost:${PORT}`));
