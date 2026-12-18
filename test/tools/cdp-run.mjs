// tiny CDP runner: node run.mjs <url> <jsExprToPoll> [timeoutMs] [w] [h] [screenshot.png]
// launches headless chrome, loads url, polls the expression until it returns a non-empty string, prints it.
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
const [url, expr, tmo = '20000', W = '1280', H = '800', shot] = process.argv.slice(2);
const port = 9300 + Math.floor(Math.random() * 500);
const ch = spawn('/usr/bin/google-chrome', ['--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--allow-file-access-from-files',
  '--autoplay-policy=no-user-gesture-required', `--remote-debugging-port=${port}`, `--window-size=${W},${H}`, 'about:blank'], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let tabs = null;
for (let k = 0; k < 50 && !tabs; k++) { await sleep(200); try { tabs = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); } catch (e) { /* not up yet */ } }
const tab = tabs.find((t) => t.type === 'page');
const ws = new WebSocket(tab.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r));
let id = 0; const pend = new Map(), logs = [];
ws.addEventListener('message', (ev) => { const m = JSON.parse(ev.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); } else if (m.method === 'Runtime.consoleAPICalled') logs.push(m.params.args.map((a) => a.value !== undefined ? a.value : a.description).join(' ')); else if (m.method === 'Runtime.exceptionThrown') logs.push('EXC ' + (m.params.exceptionDetails.exception && m.params.exceptionDetails.exception.description || m.params.exceptionDetails.text)); });
const send = (method, params) => new Promise((r) => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params: params || {} })); });
await send('Runtime.enable'); await send('Page.enable');
await send('Emulation.setDeviceMetricsOverride', { width: +W, height: +H, deviceScaleFactor: 1, mobile: false });
await send('Page.navigate', { url });
const t0 = Date.now(); let out = '';
while (Date.now() - t0 < +tmo) {
  await sleep(250);
  const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
  const v = r.result && r.result.result && r.result.result.value;
  if (typeof v === 'string' && v) { out = v; break; }
}
if (shot) { const r = await send('Page.captureScreenshot', { format: 'png' }); writeFileSync(shot, Buffer.from(r.result.data, 'base64')); }
for (const l of logs) if (/TEST|DRIVE|EXC|Error|error/.test(l)) console.log('log: ' + l);
console.log(out || 'TIMEOUT');
ws.close(); ch.kill('SIGKILL'); process.exit(0);
