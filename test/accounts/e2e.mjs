// End-to-end check of accounts in the real page against the local Supabase stand-in (start.sh first).
// usage: node test/accounts/e2e.mjs [shotDir]
// Drives headless Chrome over CDP with a fresh profile: sign-up, cloud save, heartbeat, sleepers, weekly board,
// scores, whiteboard save/load, a remembered session, keepalive on pagehide, sign out / in, guest, offline start.
import { spawn, execFileSync } from 'node:child_process';
import { writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const API = 'http://127.0.0.1:54321', SITE = 'http://127.0.0.1:54322', KEY = 'sb_publishable_localtest';
const shots = process.argv[2] || '';
const rnd = Math.random().toString(36).slice(2, 7);
const ROOM = 'e2e' + rnd, URL_ = `${SITE}/test/accounts/e2e.html?room=${ROOM}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const ok = (c, label, extra) => { if (c) console.log('ok   ' + label); else { fails++; console.log('FAIL ' + label + (extra !== undefined ? ' ' + JSON.stringify(extra).slice(0, 300) : '')); } };
const rpc = async (fn, args) => (await fetch(`${API}/rest/v1/rpc/${fn}`, { method: 'POST', headers: { apikey: KEY, 'content-type': 'application/json' }, body: JSON.stringify(args) })).json();
const ctl = (p) => fetch(API + p, { method: 'POST' });
const sql = (q) => execFileSync('su', ['postgres', '-c', `psql -h /tmp -p 54329 -d postgres -Atc "${q.replace(/"/g, '\\"')}"`]).toString().trim();

execFileSync('python3', [path.join(path.dirname(new URL(import.meta.url).pathname), 'gen-e2e.py')]);
const prof = mkdtempSync(path.join(os.tmpdir(), 'acct-e2e-'));
const port = 9800 + Math.floor(Math.random() * 150);
const ch = spawn('/usr/bin/google-chrome', ['--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars', `--user-data-dir=${prof}`,
  `--remote-debugging-port=${port}`, '--window-size=1280,800', 'about:blank'], { stdio: 'ignore' });
let tabs = null;
for (let k = 0; k < 50 && !tabs; k++) { await sleep(200); try { tabs = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); } catch (e) { /* */ } }
const ws = new WebSocket(tabs.find((t) => t.type === 'page').webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r));
let id = 0; const pend = new Map(), logs = [];
ws.addEventListener('message', (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); }
  else if (m.method === 'Runtime.exceptionThrown') logs.push('EXC ' + ((m.params.exceptionDetails.exception || {}).description || m.params.exceptionDetails.text));
  else if (m.method === 'Runtime.consoleAPICalled' && /error|warn/.test(m.params.type)) logs.push(m.params.type + ' ' + m.params.args.map((a) => a.value !== undefined ? a.value : a.description).join(' '));
});
const send = (method, params) => new Promise((r) => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params: params || {} })); });
await send('Runtime.enable'); await send('Page.enable');
const view = (w, h, mobile) => send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: !!mobile });
await view(1280, 800);
const ev = async (expr) => {
  const r = await send('Runtime.evaluate', { expression: `(async () => { ${expr} })()`, returnByValue: true, awaitPromise: true });
  if (r.result && r.result.exceptionDetails) return { __err: (r.result.exceptionDetails.exception || {}).description || r.result.exceptionDetails.text };
  return r.result && r.result.result ? r.result.result.value : undefined;
};
const until = async (expr, ms = 15000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const v = await ev(expr); if (v && !v.__err) return v; await sleep(200); } return null; };
const go = async (u) => { await send('Page.navigate', { url: u || URL_ }); await sleep(400); };
const shot = async (name) => { if (!shots) return; const r = await send('Page.captureScreenshot', { format: 'png' }); writeFileSync(path.join(shots, name + '.png'), Buffer.from(r.result.data, 'base64')); };
const login = async (mode, user, pass) => ev(`
  const ov = document.getElementById('acct'); ov.querySelector('.acct-tabs [data-m=${mode}]').click();
  ov.querySelector('#acctUser').value = ${JSON.stringify(user)}; ov.querySelector('#acctPass').value = ${JSON.stringify(pass)};
  ov.querySelector('#acctGo').click(); return true;`);

try {
  const user = 'e2e_' + rnd, pass = 'pass' + rnd;
  // 1. first visit: the login screen holds the game
  await go();
  ok(await until(`const o = document.getElementById('acct'); return o && !o.hidden && !document.querySelector('#acct form').hidden;`), 'login screen shows first');
  ok(await ev(`return SC.store.isReady === false && !SC.main._test.me && document.getElementById('create').hidden;`), 'the cafe waits (no creator yet)');
  await shot('01-login');
  await login('in', 'nobody_' + rnd, 'wrongpw1');
  ok(await until(`return document.querySelector('#acct .acct-err').textContent.includes('do not match')`), 'wrong login: friendly error');
  await login('up', 'a b', 'pass1234');
  ok(await until(`return document.querySelector('#acct .acct-err').textContent.includes('letters')`), 'bad username: friendly error');
  await login('up', user, pass);
  ok(await until(`return SC.store.isReady && SC.store.mode === 'account' && !!SC.account.session`), 'create account signs in');
  ok(await until(`return !document.getElementById('create').hidden && document.getElementById('acct').hidden`), 'then the character creator (new account, no progress)');
  await ev(`SC.main._test.enter('Tess'); return 1;`);
  const me = await ev(`return SC.account.session`);
  const tok = await ev(`return JSON.parse(localStorage.getItem('studycafe.v5.session')).t`);
  ok(me && me.name === user && /^[0-9a-f]{48}$/.test(tok || ''), 'session remembered on this device', me);
  ok(await until(`return document.querySelector('#acctBtn .acct-nm').textContent === ${JSON.stringify(user)}`), 'top bar shows the name');
  ok(await ev(`return SC.main._test.presence().cafe.u === SC.account.session.id`), 'presence u = account id');
  ok(await ev(`return SC.cloud.online && SC.cloud.user && SC.cloud.user.id === SC.account.session.id`), 'SC.cloud.online / user');
  await shot('02-in');
  await ev(`document.getElementById('acctBtn').click(); return 1;`); await sleep(200); await shot('03-pop'); await ev(`document.getElementById('acctBtn').click(); return 1;`);

  // 2. cloud save
  await ev(`SC.main.api.addBeans(25); SC.store.set('studycafe.v5.test', { n: 7 }); return await SC.store.flush();`);
  let d = await rpc('cafe_me', { p_token: tok });
  const beans = d.ok ? JSON.parse(d.data['studycafe.v3.beans'] || '{}').b : -1;
  ok(beans >= 25 && d.data['studycafe.v5.test'] === '{"n":7}' && JSON.parse(d.data['studycafe.v2.char']).name === 'Tess', 'progress saved to the account', { beans });
  ok(await ev(`const c = JSON.parse(localStorage.getItem(SC.store._cacheKey(SC.account.session.id))); return c && c.data['studycafe.v5.test'] === '{"n":7}' && !c.dirty.length;`), 'per-account cache on this device');
  ok(await ev(`return localStorage.getItem('studycafe.v3.beans') === null`), 'guest keys untouched while signed in');

  // 3. heartbeat
  await ev(`await SC.account.heartbeat(false); return 1;`);
  ok(sql(`select room||'|'||name||'|'||asleep from cafe_players p join cafe_users u on u.id = p.user_id where u.pid = '${me.id}'`) === `${ROOM}|Tess|false`, 'heartbeat: room, name, awake');

  // 4. whiteboard: my stroke is saved
  await ev(`SC.main._test.wbAdd([[5, 5], [20, 20], [30, 10]], 2, 1); return 1;`);
  ok(await until(`return SC.account._wb.q.length === 0 && !SC.account._wb.pumping`), 'stroke queue drained');
  let st = await rpc('cafe_strokes', { p_board: ROOM + ':board' });
  ok(st.strokes.length === 1 && st.strokes[0].uid === me.id && st.strokes[0].cs === 4, 'my stroke saved', st);

  // 5. a classmate (Bea) who closed her tab and sleeps in a bed; another (Cy) on the weekly board
  const beds = await ev(`return SC.main.api.beds().map((b) => b.id)`);
  const wk = await ev(`return SC.main.api.weekId`);
  const bea = await rpc('cafe_signup', { p_username: 'bea_' + rnd, p_password: 'secret1' });
  const cy = await rpc('cafe_signup', { p_username: 'cy_' + rnd, p_password: 'secret1' });
  await rpc('cafe_heartbeat', { p_token: bea.token, p_info: { room: ROOM, name: 'Bea', look: {}, asleep: true, bed: beds[1], decor: { bed: beds[1], blanket: 'mint', poster: 'moon' }, week: wk, wm: 300, fm: 600 } });
  await rpc('cafe_heartbeat', { p_token: cy.token, p_info: { room: 'elsewhere', name: 'Cy', look: {}, asleep: false, week: wk, wm: 777, fm: 900 } });
  await rpc('cafe_add_stroke', { p_token: bea.token, p_board: ROOM + ':board', p_epoch: st.epoch, p_cs: 2, p_t: 123456, p_enc: 'ABAC', p_name: 'Bea' });
  await ev(`await SC.account.refreshSleepers(); return 1;`);
  const sl = await ev(`const e = SC.main.api.ents.get('sleeper-${bea.user.id}'); return e && { k: e.kind, s: e.sleeper, u: e.uid, pose: e.pose, bed: e.bed && e.bed.id, decor: e.bedDecor, name: e.name };`);
  ok(sl && sl.k === 'ghost' && sl.s === true && sl.u === bea.user.id && sl.pose === 'sleep' && sl.bed === beds[1] && sl.decor.blanket === 'mint' && sl.name === 'Bea', 'sleeper in her own bed with decor', sl);
  ok(!(await ev(`return SC.main.api.ents.has('sleeper-${me.id}')`)), 'never myself as a sleeper');
  await ev(`SC.main._test.peer('peer-bea', { cafe: { v: 2, n: 'Bea', l: {}, x: 6.5, y: 7.5, s: 'idle', u: '${bea.user.id}' } }); return 1;`);
  ok(!(await ev(`return SC.main.api.ents.has('sleeper-${bea.user.id}')`)) && (await ev(`return SC.main.api.ents.get('peer-bea').uid`)) === bea.user.id, 'online again: sleeper gone, e.uid set');
  await ev(`SC.main._test.peerLeave('peer-bea'); await SC.account.refreshSleepers(); return 1;`);
  ok(await ev(`return SC.main.api.ents.get('ghost-peer-bea').uid === '${bea.user.id}' && !SC.main.api.ents.has('sleeper-${bea.user.id}')`), 'left: her ghost has uid, no duplicate sleeper');

  // 6. weekly board: Cy is not here but shows up
  await ev(`await SC.account.refreshWeek(); return 1;`);
  ok(await until(`const li = [...document.querySelectorAll('#board li.away')]; return li.some((x) => x.textContent.includes('Cy'));`, 5000), 'class weekly board shows Cy (away)');
  ok(await ev(`return document.querySelector('#boardH small').textContent.includes('class')`), 'board heading mentions the class');

  // 7. scores
  const s1 = await ev(`return await SC.cloud.submitScore('cab-${rnd}', 'snake', 70, 'Tess')`);
  await rpc('cafe_submit_score', { p_token: bea.token, p_machine: 'cab-' + rnd, p_game: 'snake', p_score: 90, p_name: 'Bea' });
  const top = await ev(`return await SC.cloud.topScores('cab-${rnd}', 'snake')`);
  ok(s1 && s1.rank === 1 && s1.best === 70, 'submitScore -> rank 1', s1);
  ok(top && top.length === 2 && top[0].name === 'Bea' && !top[0].mine && top[1].mine && top[1].score === 70, 'topScores: class board, mine marked', top);

  // 8. come back later: no login screen, same progress, saved strokes on the board
  await go();
  ok(await until(`return SC.store.isReady && SC.main._test.me && SC.main._test.me.name === 'Tess'`), 'remembered session: straight into the cafe');
  ok(await ev(`return !document.getElementById('acct') || document.getElementById('acct').hidden`), 'no login screen');
  ok(await ev(`return SC.main.api.beans >= 25`), 'beans kept');
  ok(await until(`const o = SC.main.api.wb.others; return o.has('saved:${me.id}') && o.get('saved:${me.id}').s.size === 1 && o.has('saved:${bea.user.id}');`, 8000), 'saved strokes load at start');
  ok(await until(`return SC.main.api.ents.has('sleeper-${bea.user.id}')`, 6000), 'sleeper shows after reload');
  // a live copy of a saved stroke replaces it (no double drawing)
  await ev(`SC.main._test.peer('peer-b2', { cafe: { v: 2, n: 'Bea', l: {}, x: 6.5, y: 7.5, s: 'idle', u: '${bea.user.id}', wb: [0, 0, 1, [[1, 2, 123456, 'ABAC']]] } }); return 1;`);
  ok(await ev(`const o = SC.main.api.wb.others; return (!o.has('saved:${bea.user.id}') || o.get('saved:${bea.user.id}').s.size === 0) && o.get('peer-b2').s.size === 1;`), 'live copy replaces the saved one');
  // wipe clears the database
  await ev(`const w = SC.main.api.wb; document.getElementById('wbAll').onclick(); document.getElementById('wbAll').onclick(); return w.e;`);
  await sleep(1200);
  st = await rpc('cafe_strokes', { p_board: ROOM + ':board' });
  ok(st.strokes.length === 0 && st.epoch >= 1, 'wipe clears the saved board', st);

  // 9. closing the tab: asleep via a keepalive request
  const n0 = (await (await fetch(API + '/__log')).json()).length;
  await go('about:blank'); await sleep(1500);
  const lg = (await (await fetch(API + '/__log')).json()).slice(n0 - 500 > 0 ? 0 : 0);
  const hb = lg.filter((x) => x.path.endsWith('/cafe_heartbeat') && x.body.includes('"asleep":true'));
  ok(hb.length > 0 && hb[hb.length - 1].headers.apikey === KEY, 'pagehide sends asleep (keepalive, supabase headers)');
  ok(sql(`select asleep from cafe_players p join cafe_users u on u.id = p.user_id where u.pid = '${me.id}'`) === 't', 'asleep in the database');

  // 10. offline start: this device's copy, synced when back
  await ctl('/__down');
  await go();
  ok(await until(`return SC.store.isReady && SC.store.mode === 'account' && SC.main._test.me`, 20000), 'offline: starts from this device\'s copy');
  ok(await ev(`return !SC.cloud.online`), 'offline: SC.cloud.online false');
  await ev(`SC.main.api.addBeans(3); return 1;`);
  await ctl('/__up');
  ok(await until(`return SC.store.flush().then((ok) => ok && SC.store.syncState().unsaved === 0)`, 15000), 'back online: saves sync');
  await shot('04-offline');

  // 11. sign out, then sign in on a "new device" (cache cleared)
  await ev(`SC.account.signOut(); return 1;`);
  ok(await until(`const o = document.getElementById('acct'); return o && !o.hidden && !document.querySelector('#acct form').hidden;`, 15000), 'sign out: back to the login screen');
  ok(await ev(`return !localStorage.getItem('studycafe.v5.session') && !Object.keys(localStorage).some((k) => k.startsWith('studycafe.v5.acct.'))`), 'sign out: session and account copy removed');
  await login('in', user.toUpperCase(), pass);
  ok(await until(`return SC.store.isReady && SC.main._test.me && SC.main._test.me.name === 'Tess' && SC.main.api.beans >= 28`), 'sign in (any case): progress comes from the server');

  // 12. guest with progress makes an account: the progress comes along
  await ev(`localStorage.clear(); return 1;`);
  await go();
  await until(`return !!document.getElementById('acct')`);
  await ev(`document.querySelector('#acct .acct-guest').click(); return 1;`);
  ok(await until(`return SC.store.isReady && SC.store.mode === 'guest' && !document.getElementById('create').hidden`), 'play as a guest');
  await ev(`SC.main._test.enter('Gus'); SC.main.api.addBeans(40); SC.main.api.saveFocus(); return 1;`);
  ok(await until(`return document.querySelector('#acctBtn .acct-nm').textContent === 'Sign in'`), 'guest: top bar offers Sign in');
  await go();
  ok(await until(`return SC.store.isReady && SC.main._test.me && SC.main._test.me.name === 'Gus'`), 'guest remembered: no login screen');
  await ev(`document.getElementById('acctBtn').click(); return 1;`);
  ok(await until(`return !document.getElementById('acct').hidden && document.querySelector('#acct .acct-carry') && !document.querySelector('#acct .acct-carry').hidden`), 'in-game sign up mentions the progress coming along');
  await shot('05-carry');
  await login('up', 'gus_' + rnd, 'pass1234');
  ok(await until(`return SC.store.mode === 'account' && SC.main._test.me && SC.main._test.me.name === 'Gus' && SC.main.api.beans >= 50`, 20000), 'new account keeps the guest progress');
  ok(await ev(`return localStorage.getItem('studycafe.v3.beans') === null && localStorage.getItem('studycafe.v2.char') === null`), 'guest copy moved, not duplicated');

  // 13. phones
  await view(390, 844, true); await sleep(300); await shot('06-mobile-in');
  ok(await ev(`const b = document.getElementById('acctBtn').getBoundingClientRect(); return b.width > 0 && b.right <= innerWidth && b.top >= 0 && b.bottom < 140;`), 'mobile: account button visible in the top bar');
  await ev(`SC.account.showLogin({}); return 1;`); await sleep(200); await shot('07-mobile-login');
  ok(await ev(`const c = document.querySelector('#acct .acct-card').getBoundingClientRect(); return c.left >= 0 && c.right <= innerWidth;`), 'mobile: login card fits');
} catch (e) { fails++; console.log('FAIL exception ' + (e && e.stack || e)); }
for (const l of logs) if (!/realtime|websocket|WebSocket|ERR_CONNECTION|Failed to load resource|net::/i.test(l)) console.log('log: ' + l.slice(0, 300));
console.log(fails ? fails + ' FAILED' : 'ALL OK');
ws.close(); ch.kill('SIGKILL'); await sleep(200); try { rmSync(prof, { recursive: true, force: true }); } catch (e) { /* */ }
process.exit(fails ? 1 : 0);
