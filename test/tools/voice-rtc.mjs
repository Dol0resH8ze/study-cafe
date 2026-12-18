// Real WebRTC check for voice chat (owner: VOICE agent): two cafe pages in one headless Chrome with a fake microphone,
// signaling over a BroadcastChannel, audio over real RTCPeerConnections (loopback host candidates are enough).
// usage: node test/tools/voice-rtc.mjs [supabase]   -> one PASS / FAIL line per check, exit code 1 on any failure
//   supabase: signal through the production Supabase transport on a stand-in client (BroadcastChannel inside)
// Checks: both connect (perfect negotiation through the glare of both calling at once) and each hears the other
// (non-zero level on the remote stream), walking out of range hangs up and walking back reconnects, Focus mode
// silences (mic off, voices muted, no redial), leaving voice hangs up on the other side.
import { spawn, execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { mkdtempSync, rmSync } from 'node:fs';
import { join, extname, dirname, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';

const SUPA = process.argv.includes('supabase');
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
execFileSync('python3', [join(ROOT, 'test', 'tools', 'gen-real.py')]);
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json', '.svg': 'image/svg+xml' };
const srv = createServer(async (req, res) => {
  const p = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^([/\\]*\.\.)+/, '');
  try { const b = await readFile(join(ROOT, p)); res.writeHead(200, { 'content-type': TYPES[extname(p)] || 'application/octet-stream' }); res.end(b); } catch (e) { res.writeHead(404); res.end(); }
});
await new Promise((r) => srv.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${srv.address().port}/test/main-real.html`;
const port = 9300 + Math.floor(Math.random() * 500), prof = mkdtempSync(join(tmpdir(), 'vc-rtc-'));
const chrome = spawn('/usr/bin/google-chrome', ['--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars',
  '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required',
  `--user-data-dir=${prof}`, `--remote-debugging-port=${port}`, '--window-size=1000,700', 'about:blank'], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const check = (name, ok, info) => { if (!ok) fails++; console.log((ok ? 'PASS ' : 'FAIL ') + name + (info !== undefined && !ok ? '  ' + (typeof info === 'string' ? info : JSON.stringify(info)) : '')); };
function finish(code) { try { chrome.kill('SIGKILL'); } catch (e) { /* */ } srv.close(); setTimeout(() => { try { rmSync(prof, { recursive: true, force: true }); } catch (e) { /* */ } process.exit(code); }, 300); }
setTimeout(() => { console.log('FAIL timeout'); finish(1); }, 150000);

function cdp(url) {                          // a minimal CDP session on one websocket
  const ws = new WebSocket(url);
  let id = 0; const pend = new Map(), logs = [];
  ws.addEventListener('message', (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); }
    else if (m.method === 'Runtime.consoleAPICalled') logs.push(m.params.args.map((a) => (a.value !== undefined ? a.value : a.description)).join(' '));
    else if (m.method === 'Runtime.exceptionThrown') { const d = m.params.exceptionDetails; logs.push('EXC ' + ((d.exception && d.exception.description) || d.text)); }
  });
  const send = (method, params) => new Promise((r) => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params: params || {} })); });
  const open = new Promise((r) => ws.addEventListener('open', r));
  return { open, send, logs, close: () => ws.close() };
}
let ver = null;
for (let k = 0; k < 60 && !ver; k++) { await sleep(200); try { ver = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json(); } catch (e) { /* not up yet */ } }
if (!ver) { console.log('FAIL chrome did not start'); finish(1); }
const browser = cdp(ver.webSocketDebuggerUrl); await browser.open;
async function page(q) {                     // each page in its own window, so neither is a hidden background tab
  const r = await browser.send('Target.createTarget', { url: 'about:blank', newWindow: true });
  const s = cdp(`ws://127.0.0.1:${port}/devtools/page/${r.result.targetId}`); await s.open;
  await s.send('Runtime.enable'); await s.send('Page.enable');
  await s.send('Page.navigate', { url: `${base}?${q}#voicertc` });
  s.ev = async (expr) => {
    const r2 = await s.send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
    if (r2.result && r2.result.exceptionDetails) throw new Error(expr + ': ' + JSON.stringify(r2.result.exceptionDetails).slice(0, 300));
    return r2.result && r2.result.result ? r2.result.result.value : undefined;
  };
  s.st = async () => JSON.parse(await s.ev('window.vcrtc ? vcrtc.state() : "{}"') || '{}');
  return s;
}
async function until(f, ms) { const t0 = Date.now(); let v; while (Date.now() - t0 < ms) { v = await f(); if (v) return v; await sleep(250); } return v; }
const up = (s, id) => !!(s.conns && s.conns[id] && s.conns[id].up);
const none = (s) => !!(s.conns && Object.keys(s.conns).length === 0);

try {
  const room = Math.random().toString(36).slice(2, 7);
  const tr = SUPA ? '&tr=supa' : '';
  console.log('     signaling: ' + (SUPA ? 'Supabase transport (stand-in client)' : 'BroadcastChannel transport'));
  const A = await page(`id=pA&other=pB&room=${room}${tr}`), B = await page(`id=pB&other=pA&room=${room}${tr}`);
  const ready = await until(async () => (await A.ev('!!window.vcrtc')) && (await B.ev('!!window.vcrtc')), 20000);
  check('pagesReady', ready);
  await A.ev('vcrtc.start()'); await B.ev('vcrtc.start()');
  const [ja, jb] = await Promise.all([A.ev('vcrtc.join()'), B.ev('vcrtc.join()')]);
  let a = await A.st(), b = await B.st();
  check('bothJoined', ja === 'on' && jb === 'on' && a.mic === true && b.mic === true, { ja, jb, a, b });
  check('audioRunning', a.actx === 'running' && b.actx === 'running', [a.actx, b.actx]);

  // 1. both call at once (glare), perfect negotiation sorts it out
  const t0 = Date.now();
  const conn = await until(async () => { a = await A.st(); b = await B.st(); return up(a, 'pB') && up(b, 'pA'); }, 20000);
  check('connected', conn, { a: a.conns, b: b.conns });
  console.log('     connected in ' + (Date.now() - t0) + ' ms; glare A/B: ' + (a.conns.pB && a.conns.pB.glare) + '/' + (b.conns.pA && b.conns.pA.glare) + '; polite A/B: ' + (a.conns.pB && a.conns.pB.polite) + '/' + (b.conns.pA && b.conns.pA.polite));

  // 2. each hears the other: the remote stream has sound and its gain is up (2 tiles apart = full volume)
  await A.ev('vcrtc.reset()'); await B.ev('vcrtc.reset()');
  await sleep(3500);
  a = await A.st(); b = await B.st();
  console.log('     levels A hears B ' + (a.max.pB || 0).toFixed(4) + ', B hears A ' + (b.max.pA || 0).toFixed(4) + ', own mics ' + (a.max.me || 0).toFixed(4) + ' / ' + (b.max.me || 0).toFixed(4));
  check('aHearsB', (a.max.pB || 0) > 0.002 && a.conns.pB.g > 0.9 && a.master === 1, a);
  check('bHearsA', (b.max.pA || 0) > 0.002 && b.conns.pA.g > 0.9 && b.master === 1, b);
  check('mutedAudioElements', a.audio === 1 && b.audio === 1, [a.audio, b.audio]);

  // 3. B walks far away (same room, 15 tiles): both hang up after lingering a few seconds
  await B.ev('vcrtc.me("far")'); await A.ev('vcrtc.other("far")');
  const t1 = Date.now();
  const gone = await until(async () => { a = await A.st(); b = await B.st(); return none(a) && none(b); }, 15000);
  check('outOfRangeHangsUp', gone, { a: a.conns, b: b.conns });
  console.log('     hung up after ' + (Date.now() - t1) + ' ms out of range');

  // 4. back in range: they reconnect
  await B.ev('vcrtc.me("near")'); await A.ev('vcrtc.other("near")');
  const back = await until(async () => { a = await A.st(); b = await B.st(); return up(a, 'pB') && up(b, 'pA'); }, 20000);
  check('reconnects', back, { a: a.conns, b: b.conns });

  // 5. A switches to Focus mode: A's mic goes off, A hears nothing, both hang up, and B does not call again
  await A.ev('vcrtc.mode("focus")'); await B.ev('vcrtc.other("near", { mode: "f" })');
  const quiet = await until(async () => { a = await A.st(); b = await B.st(); return none(a) && none(b); }, 8000);
  check('focusHangsUp', quiet && a.paused === 'focus' && a.mic === false && a.master === 0, { a, b: b.conns });
  await sleep(3000);
  a = await A.st(); b = await B.st();
  check('focusStaysQuiet', none(a) && none(b), { a: a.conns, b: b.conns });

  // 6. back to Chill: they talk again
  await A.ev('vcrtc.mode("chill")'); await B.ev('vcrtc.other("near", { mode: "c" })');
  const again = await until(async () => { a = await A.st(); b = await B.st(); return up(a, 'pB') && up(b, 'pA'); }, 20000);
  check('chillReconnects', again && a.mic === true && a.master === 1, { a: a.conns, b: b.conns });

  // 7. A leaves voice: B's side of the call closes too
  await A.ev('vcrtc.leave()'); await B.ev('vcrtc.other("near", { vc: 0 })');
  const left = await until(async () => { a = await A.st(); b = await B.st(); return a.st === 'off' && none(b); }, 8000);
  check('leaveHangsUp', left && a.audio === 0 && b.audio === 0, { a, b: b.conns });

  if (SUPA) {
    check('supabaseChannel', a.ch === 'studycafe-voice:rtc' + room, a.ch);
    check('signalRateLimited', a.burst <= 10 && b.burst <= 10 && a.sent > 0, { a: [a.sent, a.burst], b: [b.sent, b.burst] });
  }
  for (const [n, s] of [['A', A], ['B', B]]) for (const l of s.logs) if (/EXC|Error|\[voice\]|\[mod|DRIVE fail/.test(l)) console.log('     log ' + n + ': ' + String(l).slice(0, 240));
} catch (e) { fails++; console.log('FAIL ' + (e && e.stack || e)); }
console.log('voice-rtc: ' + (fails ? fails + ' failure(s)' : 'all passed'));
finish(fails ? 1 : 0);
