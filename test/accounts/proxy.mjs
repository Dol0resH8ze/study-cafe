// Local stand-in for the Supabase API gateway (test only).
//   API_PORT    : /rest/v1/* -> PostgREST (the publishable key maps to the anon role, like Supabase's gateway)
//   STATIC_PORT : serves the repo (a different origin, so CORS and keepalive behave like Vercel -> supabase.co)
// Control: POST /__down (API answers with dropped connections), POST /__up, GET /__log (recent API calls),
//          POST /__delay?ms=N (slow every API call down).
// usage: node proxy.mjs  (env: API_PORT=54321 STATIC_PORT=54322 PGRST=http://127.0.0.1:54330 ROOT=<repo> SUPABASE_UMD=<path>)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const ROOT = process.env.ROOT || path.resolve(here, '..', '..');
const API_PORT = +(process.env.API_PORT || 54321), STATIC_PORT = +(process.env.STATIC_PORT || 54322);
const PGRST = new URL(process.env.PGRST || 'http://127.0.0.1:54330');
const UMD = process.env.SUPABASE_UMD || '';
let down = false, delay = 0;
const log = [];
const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization, apikey, content-type, x-client-info, content-profile, accept-profile, prefer, range',
  'access-control-allow-methods': 'GET, POST, PATCH, PUT, DELETE, OPTIONS',
  'access-control-max-age': '600',
};

const api = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  if (u.pathname === '/__down') { down = true; res.writeHead(200, CORS); return res.end('down'); }
  if (u.pathname === '/__up') { down = false; res.writeHead(200, CORS); return res.end('up'); }
  if (u.pathname === '/__delay') { delay = +(u.searchParams.get('ms') || 0); res.writeHead(200, CORS); return res.end('delay ' + delay); }
  if (u.pathname === '/__log') { res.writeHead(200, { ...CORS, 'content-type': 'application/json' }); return res.end(JSON.stringify(log.slice(-200))); }
  if (req.method === 'OPTIONS') { res.writeHead(204, CORS); return res.end(); }
  if (!u.pathname.startsWith('/rest/v1/')) { res.writeHead(404, { ...CORS, 'content-type': 'application/json' }); return res.end('{"message":"not here"}'); }
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const body = Buffer.concat(chunks);
    const entry = { at: Date.now(), method: req.method, path: u.pathname, keepalive: false, headers: { apikey: req.headers.apikey || null, authorization: req.headers.authorization || null, 'content-type': req.headers['content-type'] || null, origin: req.headers.origin || null }, body: body.toString('utf8').slice(0, 2000) };
    log.push(entry); if (log.length > 500) log.shift();
    if (down) { req.socket.destroy(); return; }
    const key = req.headers.apikey || u.searchParams.get('apikey');
    if (!key) { res.writeHead(401, { ...CORS, 'content-type': 'application/json' }); return res.end('{"message":"No API key found in request"}'); }
    const headers = { ...req.headers, host: PGRST.host };
    delete headers.apikey;
    if (String(headers.authorization || '').startsWith('Bearer sb_publishable_')) delete headers.authorization;  // publishable key = anon role
    const go = () => {
      const p = http.request({ hostname: PGRST.hostname, port: PGRST.port, method: req.method, path: u.pathname.slice('/rest/v1'.length) + u.search, headers }, (pr) => {
        const h = { ...pr.headers, ...CORS }; delete h['access-control-allow-origin']; Object.assign(h, CORS);
        res.writeHead(pr.statusCode, h); pr.pipe(res);
      });
      p.on('error', (e) => { res.writeHead(502, CORS); res.end(String(e)); });
      p.end(body);
    };
    if (delay) setTimeout(go, delay); else go();
  });
});

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.json': 'application/json', '.svg': 'image/svg+xml' };
const stat = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  let f;
  if (u.pathname === '/vendor/supabase.js' && UMD) f = UMD;
  else f = path.join(ROOT, decodeURIComponent(u.pathname));
  if (!f.startsWith(ROOT) && f !== UMD) { res.writeHead(403); return res.end(); }
  if (fs.existsSync(f) && fs.statSync(f).isDirectory()) f = path.join(f, 'index.html');
  fs.readFile(f, (err, data) => {
    if (err) { res.writeHead(404); return res.end('not found'); }
    res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream', 'cache-control': 'no-store' });
    res.end(data);
  });
});
api.listen(API_PORT, '127.0.0.1', () => console.log('api on ' + API_PORT + ' -> ' + PGRST.href));
stat.listen(STATIC_PORT, '127.0.0.1', () => console.log('static on ' + STATIC_PORT + ' from ' + ROOT));
