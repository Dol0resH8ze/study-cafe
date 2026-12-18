/* Study Cafe: accounts (owner: ACCOUNTS agent).
   When the cafe runs on Supabase (SC.net exists), players sign in with a username and password (no email; the
   checks live in the database functions of supabase/schema.sql) or play as a guest. This file:
   - shows the login screen before the character creator, remembers the session on this device
     ('studycafe.v5.session') so returning players skip it, and puts the name + Sign out in the top bar;
   - binds SC.store to the account (js/store.js keeps a per-account copy here and saves changes to Supabase);
   - sends a heartbeat every minute (and "asleep" when the tab closes) so classmates see you asleep in your bed;
   - shows saved sleepers (players whose tab is closed) in free beds, newest first, never anyone online or yourself;
   - saves a signed-in player's whiteboard strokes, loads the saved ones at start, clears them on a wipe;
   - adds the class's top signed-in players this week to the Rank tab's weekly board;
   - adds presence 'u' (public account id) and e.uid on entities.
   With no Supabase (inside Claude, test pages, offline copies) none of this runs: the player is a guest as before. */
window.SC = window.SC || {};
(function (SC) {
  'use strict';
  if (!SC.mods || !SC.store || !SC.cloud) return;
  const K_SESSION = 'studycafe.v5.session', K_GUEST = 'studycafe.v5.guest', K_BED = 'studycafe.v5.bed';
  const PID = /^[0-9a-f]{10}$/, TOKEN = /^[0-9a-f]{40,64}$/, ID = /^[A-Za-z0-9_:.-]{1,40}$/;
  const net = SC.net || null, store = SC.store, cloud = SC.cloud, dev = store.device;
  const rpc = (fn, args, ms) => cloud._rpc(fn, args, ms);
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  let api = null, sess = null, inGame = false, pendingNote = '', signedOut = false;
  const say = (text, kind) => { if (api) api.toast(text, kind); else pendingNote = text; };

  /* ------------------------------------------------------------------ session on this device */
  function readSession() {
    try {
      const o = JSON.parse(dev.get(K_SESSION) || 'null');
      if (o && TOKEN.test(String(o.t)) && PID.test(String(o.id))) return { t: o.t, id: o.id, n: String(o.n || '').slice(0, 20) };
    } catch (e) { /* */ }
    return null;
  }
  const writeSession = (s) => { if (s) dev.set(K_SESSION, JSON.stringify({ t: s.t, id: s.id, n: s.n })); else dev.remove(K_SESSION); };

  /* ------------------------------------------------------------------ keepalive requests (page closing) */
  let clientInfo = 'supabase-js-web';
  function beacon(fn, body) {               // the same request supabase-js makes, but it outlives the page
    const cfg = (net && net.config) || {}, url = String(cfg.supabaseUrl || '').replace(/\/+$/, ''), key = String(cfg.supabaseAnonKey || '');
    if (!url || !key || typeof fetch !== 'function') return false;
    const text = JSON.stringify(body);
    if (text.length > 56000) return false;  // keepalive bodies share a 64 KB budget
    try {
      fetch(url + '/rest/v1/rpc/' + fn, {
        method: 'POST', keepalive: true, mode: 'cors', credentials: 'omit', body: text,
        headers: { apikey: key, Authorization: 'Bearer ' + key, 'Content-Type': 'application/json', 'Content-Profile': 'public', 'X-Client-Info': clientInfo },
      }).catch(() => {});
      return true;
    } catch (e) { return false; }
  }

  /* ------------------------------------------------------------------ signing in */
  const ERR = {
    bad_username: 'Usernames are 3 to 20 letters, numbers, _ or . (no spaces).',
    short_password: 'Passwords need at least 6 characters.',
    long_password: 'That password is too long. Try a shorter one.',
    taken: 'That username is taken. Try another one.',
    bad_login: 'That username and password do not match. Check them and try again.',
    busy: 'Lots of people are signing up right now. Try again in a minute.',
    network: 'Can\'t reach the cafe server. Check your connection and try again, or play as a guest.',
    setup: 'Accounts are not set up on the server yet. Play as a guest for now.',
    server: 'The cafe server had a hiccup. Try again in a moment.',
  };
  const errText = (r) => {
    if (r && r.error === 'locked') { const m = Math.max(1, Math.ceil((+r.wait || 300) / 60)); return 'Too many wrong passwords. Wait ' + m + ' minute' + (m === 1 ? '' : 's') + ' and try again.'; }
    return ERR[r && r.error] || ERR.server;
  };
  function bindStore(s, me) {               // me = the server's answer (null: offline, use this device's copy)
    return store.useAccount({
      uid: s.id, data: me ? me.data : null, rev: me ? me.rev : null,
      save: (patch) => rpc('cafe_save', { p_token: s.t, p_data: patch }, 12000).then((r) => (r && r.ok ? { ok: true, rev: r.rev } : { ok: false, error: (r && r.error) || 'network' })),
      beacon: (patch) => beacon('cafe_save', { p_token: s.t, p_data: patch }),
      onError: syncError,
    });
  }
  function begin(s, me, note) {             // the player is in: boot the cafe with their data
    if (!bindStore(s, me)) return false;
    sess = s; signedOut = false;
    cloud._setSession(s.t, { id: s.id, name: s.n });
    if (!me) cloud.online = false;
    if (note) pendingNote = note;
    closeLogin();
    store.release();
    return true;
  }
  async function resume(s) {                // a remembered session: load the account (or this device's copy when offline)
    const slow = setTimeout(() => showLogin({ loading: true }), 450);
    const r = await rpc('cafe_me', { p_token: s.t }, 8000);
    clearTimeout(slow);
    if (r && r.ok && r.user && r.user.id === s.id) { s.n = String(r.user.name || s.n).slice(0, 20); writeSession(s); if (begin(s, r)) return; }
    if (r && (r.ok || r.error === 'signed_out')) { writeSession(null); showLogin({ msg: 'You were signed out. Please sign in again.', user: s.n }); return; }
    if (store.hasCache(s.id) && begin(s, null, 'You are offline. Your progress is kept on this device and syncs when you are back.')) return;
    showLogin({ msg: r && r.error === 'setup' ? ERR.setup : ERR.network, user: s.n });
  }
  async function submit(mode, user, pass) {
    user = String(user || '').trim();
    if (!/^[A-Za-z0-9_.]{3,20}$/.test(user)) return { ok: false, error: 'bad_username' };
    if (String(pass || '').length < 6) return { ok: false, error: mode === 'up' ? 'short_password' : 'bad_login' };
    if (mode === 'in') return rpc('cafe_login', { p_username: user, p_password: pass }, 15000);
    if (inGame && api) { try { api.saveFocus(); } catch (e) { /* */ } }
    const carry = store.mode === 'guest' ? store.guestData() : {};
    const has = Object.keys(carry).length > 0;
    let r = await rpc('cafe_signup', { p_username: user, p_password: pass, p_data: has ? carry : null }, 15000);
    if (r && !r.ok && has && /^(too_big|too_many_keys|bad_key|bad_value|bad_data)$/.test(r.error)) {
      r = await rpc('cafe_signup', { p_username: user, p_password: pass, p_data: null }, 15000);
      if (r && r.ok) r.note = 'Your account is ready, but the progress on this device was too big to bring along.';
    } else if (r && r.ok && has) {
      // the progress moved into the account: this device's guest copy goes, so it is not counted twice
      for (const k of Object.keys(carry)) if (r.data && r.data[k] === carry[k]) dev.remove(k);
      r.note = 'Your progress on this device is now saved to your account.';
    }
    if (r && r.ok) r.signup = true;
    return r;
  }
  function signedIn(r) {
    const s = { t: String(r.token), id: String(r.user.id), n: String(r.user.name || '').slice(0, 20) };
    if (!TOKEN.test(s.t) || !PID.test(s.id)) return { ok: false, error: 'server' };
    writeSession(s); dev.remove(K_GUEST);
    const hi = (r.note ? r.note + ' ' : '') + 'Welcome, ' + s.n + '!';
    if (inGame) {
      // main.js saves once more as the page unloads: after a sign-up that belongs to the new account (not a new guest copy)
      if (r.signup) bindStore(s, r);
      dev.set('studycafe.v5.hello', hi); location.reload(); return { ok: true };
    }
    if (!begin(s, r, hi)) return { ok: false, error: 'server' };
    return { ok: true };
  }
  function playGuest() {
    dev.set(K_GUEST, '1');
    if (inGame) { closeLogin(); return; }
    closeLogin(); store.release();
  }
  async function signOut() {
    const btn = document.getElementById('acctOut'); if (btn) { btn.disabled = true; btn.textContent = 'Signing out...'; }
    const s = sess;
    if (api) { try { api.saveFocus(); } catch (e) { /* */ } }
    await Promise.race([store.flush(), wait(5000)]);
    if (s) {
      await Promise.race([heartbeat(true), wait(3000)]);
      await Promise.race([rpc('cafe_logout', { p_token: s.t }, 4000), wait(4000)]);
    }
    const st = store.syncState();
    store.signOut(!!(st && !st.unsaved));   // nothing waiting to sync: no copy of the account left on this device
    writeSession(null); dev.remove(K_GUEST);
    location.reload();
  }
  function syncError(code, fails) {
    if (code === 'signed_out') { lostSession(); return; }
    cloud.online = false; chip();
    if (fails === 3) say('Can\'t reach the cafe server right now. Your progress is safe on this device and syncs when you are back.');
  }
  function lostSession() {
    if (signedOut) return; signedOut = true;
    cloud.online = false; chip();
    say('You were signed out. Sign in again to keep saving your progress.');
  }
  cloud.onSignedOut = lostSession;

  /* ------------------------------------------------------------------ login screen */
  let ov = null;
  function el(tag, attrs, kids) {
    const n = document.createElement(tag);
    for (const k in attrs || {}) { if (k === 'text') n.textContent = attrs[k]; else if (k === 'cls') n.className = attrs[k]; else n.setAttribute(k, attrs[k]); }
    for (const c of kids || []) if (c) n.append(c);
    return n;
  }
  function showLogin(o) {
    o = o || {};
    if (!document.body) { document.addEventListener('DOMContentLoaded', () => showLogin(o), { once: true }); return; }
    if (!ov) build();
    const busy = !!o.loading;
    ov.hidden = false; ov.classList.toggle('loading', busy);
    ov.querySelector('.acct-wait').hidden = !busy;
    ov.querySelector('form').hidden = busy; ov.querySelector('.acct-tabs').hidden = busy; ov.querySelector('.acct-guest').hidden = busy;
    if (busy) return;
    const hasGuest = store.mode === 'guest' && Object.keys(store.guestData()).length > 0;
    tab(o.tab || (hasGuest && !o.user ? 'up' : 'in'));
    if (o.user) ov.querySelector('#acctUser').value = o.user;
    ov.querySelector('.acct-guest').firstChild.textContent = inGame ? 'Keep playing as a guest ' : 'Play as a guest ';
    err(o.msg || '');
    const f = ov.querySelector(o.user ? '#acctPass' : '#acctUser');
    setTimeout(() => { try { f.focus(); } catch (e) { /* */ } }, 30);
  }
  function closeLogin() { if (ov) ov.hidden = true; }
  const err = (t) => { const p = ov.querySelector('.acct-err'); p.textContent = t || ''; p.hidden = !t; };
  function tab(m) {
    ov.dataset.mode = m;
    for (const b of ov.querySelectorAll('.acct-tabs button')) b.setAttribute('aria-selected', String(b.dataset.m === m));
    const up = m === 'up';
    ov.querySelector('#acctGo').textContent = up ? 'Create account' : 'Sign in';
    ov.querySelector('#acctPass').setAttribute('autocomplete', up ? 'new-password' : 'current-password');
    ov.querySelector('#acctUserHint').hidden = !up; ov.querySelector('#acctPassHint').hidden = !up;
    ov.querySelector('.acct-carry').hidden = !(up && store.mode === 'guest' && Object.keys(store.guestData()).length);
    err('');
  }
  function build() {
    const user = el('input', { id: 'acctUser', name: 'username', autocomplete: 'username', autocapitalize: 'off', spellcheck: 'false', maxlength: '20', placeholder: 'Your username' });
    const pass = el('input', { id: 'acctPass', name: 'password', type: 'password', autocomplete: 'current-password', maxlength: '72', placeholder: 'Your password' });
    const show = el('button', { type: 'button', id: 'acctShow', 'aria-pressed': 'false', text: 'Show', title: 'Show the password' });
    const go = el('button', { type: 'submit', cls: 'pri', id: 'acctGo', text: 'Sign in' });
    const form = el('form', { novalidate: '' }, [
      el('label', { for: 'acctUser', text: 'Username' }), user,
      el('small', { cls: 'acct-hint', id: 'acctUserHint', text: '3 to 20 letters, numbers, _ or .' }),
      el('label', { for: 'acctPass', text: 'Password' }), el('div', { cls: 'acct-pw' }, [pass, show]),
      el('small', { cls: 'acct-hint', id: 'acctPassHint', text: 'At least 6 characters. There is no email to reset it, so keep it somewhere safe.' }),
      el('p', { cls: 'acct-carry', text: 'Your beans, rank, streak and hats on this device come with you to the new account.' }),
      el('p', { cls: 'acct-err', role: 'alert' }), go,
    ]);
    const guest = el('button', { type: 'button', cls: 'acct-guest' }, [document.createTextNode('Play as a guest '), el('small', { text: '(progress stays on this device)' })]);
    const card = el('div', { cls: 'acct-card', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'acctTitle' }, [
      el('div', { cls: 'acct-cup', 'aria-hidden': 'true' }),
      el('h1', { id: 'acctTitle', text: 'Study Cafe' }),
      el('p', { cls: 'sub', text: 'Sign in to keep your beans, rank, streak and hats on any device.' }),
      el('div', { cls: 'acct-tabs', role: 'tablist' }, [
        el('button', { type: 'button', role: 'tab', 'data-m': 'in', text: 'Sign in' }),
        el('button', { type: 'button', role: 'tab', 'data-m': 'up', text: 'Create account' }),
      ]),
      el('p', { cls: 'acct-wait', text: 'Opening your cafe...' }), form, guest,
    ]);
    ov = el('div', { cls: 'ov acct-ov', id: 'acct' }, [card]);
    document.body.append(ov);
    for (const b of ov.querySelectorAll('.acct-tabs button')) b.onclick = () => tab(b.dataset.m);
    show.onclick = () => { const on = pass.type === 'password'; pass.type = on ? 'text' : 'password'; show.textContent = on ? 'Hide' : 'Show'; show.setAttribute('aria-pressed', String(on)); };
    guest.onclick = playGuest;
    form.onsubmit = async (ev) => {
      ev.preventDefault();
      if (go.disabled) return;
      const m = ov.dataset.mode; go.disabled = true; err(''); go.textContent = m === 'up' ? 'Creating...' : 'Signing in...';
      let r = null;
      try { r = await submit(m, user.value, pass.value); if (r && r.ok && r.token) r = signedIn(r); } catch (e) { r = { ok: false, error: 'server' }; }
      go.disabled = false; go.textContent = m === 'up' ? 'Create account' : 'Sign in';
      if (!r || !r.ok) { err(errText(r)); if (r && (r.error === 'bad_login' || r.error === 'short_password')) pass.select(); }
    };
    ov.addEventListener('keydown', (ev) => { if (ev.key === 'Escape' && inGame) { ev.stopPropagation(); closeLogin(); } });
  }

  /* ------------------------------------------------------------------ top bar: who you are, sign out */
  let chipEl = null;
  function chip() {
    if (!net || !api) return;
    const top = document.getElementById('top'); if (!top) return;
    if (!chipEl) {
      chipEl = el('div', { cls: 'acct-chip', id: 'acctChip' }, [
        el('button', { type: 'button', id: 'acctBtn', 'aria-haspopup': 'true', 'aria-expanded': 'false' }, [el('span', { cls: 'acct-ico', 'aria-hidden': 'true' }), el('span', { cls: 'acct-nm' })]),
        el('div', { cls: 'acct-pop', id: 'acctPop', hidden: '' }, [
          el('small', { text: 'Signed in as' }), el('b', { cls: 'acct-who' }), el('p', { cls: 'acct-sync' }),
          el('button', { type: 'button', id: 'acctOut', text: 'Sign out' }),
        ]),
      ]);
      const before = document.getElementById('edit');
      if (before && before.parentNode === top) top.insertBefore(chipEl, before); else top.append(chipEl);
      chipEl.querySelector('#acctBtn').onclick = () => { if (!sess || signedOut) { inGame = true; showLogin({ user: sess && sess.n }); return; } pop(chipEl.querySelector('.acct-pop').hidden); };
      chipEl.querySelector('#acctOut').onclick = signOut;
      document.addEventListener('pointerdown', (ev) => { if (chipEl && !chipEl.contains(ev.target)) pop(false); }, true);
    }
    const guest = !sess || signedOut;
    chipEl.classList.toggle('guest', guest); chipEl.classList.toggle('off', !!sess && !cloud.online);
    const b = chipEl.querySelector('#acctBtn');
    b.querySelector('.acct-nm').textContent = guest ? 'Sign in' : sess.n;
    b.title = guest ? (signedOut ? 'Sign in again to keep saving' : 'Playing as a guest: sign in to save your progress online') : 'Signed in as ' + sess.n;
    if (sess) { chipEl.querySelector('.acct-who').textContent = sess.n; chipEl.querySelector('.acct-sync').textContent = syncText(); }
  }
  function syncText() {
    const st = store.syncState(); if (!st) return '';
    if (st.unsaved && (st.error === 'network' || st.error === 'server' || !cloud.online)) return 'Offline: progress is kept on this device and syncs later.';
    if (st.unsaved) return 'Saving your progress...';
    return 'All progress saved.';
  }
  function pop(on) {
    if (!chipEl) return;
    const p = chipEl.querySelector('.acct-pop'); if (on) chip();
    p.hidden = !on; chipEl.querySelector('#acctBtn').setAttribute('aria-expanded', String(!!on));
  }

  /* ------------------------------------------------------------------ heartbeat: last seen, asleep, bed */
  const decorOf = (d) => {
    if (!d || typeof d !== 'object') return null;
    const o = {}; for (const k of ['bed', 'blanket', 'poster']) if (typeof d[k] === 'string' && ID.test(d[k])) o[k] = d[k];
    return Object.keys(o).length ? o : null;
  };
  function hbInfo(asleep) {
    const me = api && api.me; if (!me || !net) return null;
    const decor = decorOf(store.get(K_BED, null)), inBed = me.pose === 'sleep' && me.bed;
    return {
      room: net.room, name: me.name, look: me.look, asleep: !!(asleep || inBed),
      bed: inBed ? String(me.bed.id) : (decor && decor.bed) || null, decor,
      week: api.weekId, wm: Math.floor(api.weekSec / 60), fm: Math.floor(api.focusSec / 60),
    };
  }
  function heartbeat(asleep) {
    const i = hbInfo(asleep); if (!sess || signedOut || !i) return Promise.resolve(null);
    return rpc('cafe_heartbeat', { p_token: sess.t, p_info: i }, 9000).then((r) => {
      if (r && r.ok) { cloud.online = true; chip(); } else if (r && r.error === 'signed_out') lostSession(); else if (r && r.error === 'network') { cloud.online = false; chip(); }
      return r;
    });
  }

  /* ------------------------------------------------------------------ sleepers: classmates whose tab is closed */
  let slBusy = false, slTimer = 0;
  function sleepersSoon(ms) { if (!net || !api) return; clearTimeout(slTimer); slTimer = setTimeout(refreshSleepers, ms); }
  async function refreshSleepers() {
    if (!api || slBusy) return;
    slBusy = true;
    try { placeSleepers(await cloud.sleepers()); } catch (e) { SC.mods.warn('account.sleepers', e); }
    slBusy = false;
  }
  function placeSleepers(list) {
    const ents = api.ents, here = new Set(), keep = new Set();
    for (const e of ents.values()) if (e.uid && !e.sleeper) here.add(e.uid);      // online now, or walking to bed
    if (sess) here.add(sess.id);
    for (const s of Array.isArray(list) ? list : []) {
      if (!s || !PID.test(String(s.uid)) || here.has(s.uid)) continue;
      const id = 'sleeper-' + s.uid;
      let e = ents.get(id);
      if (e) { e.name = s.name; e.bedDecor = decorOf(s.decor); keep.add(id); continue; }
      const sp = api.spawn || [api.MW / 2, api.MH / 2];
      e = api.mkEnt(id, 'ghost', String(s.name || 'Student').slice(0, 20), api.lookOf(s.look || {}), sp[0], sp[1]);
      e.sleeper = true; e.uid = s.uid; e.bedDecor = decorOf(s.decor);
      const own = s.bed ? api.bedById(s.bed) : null, b = own && !api.bedUser(own, e) ? own : api.freeBed(e);
      if (!b) { ents.delete(id); break; }   // no free bed left: only the most recent sleepers fit
      api.placeBed(e, b); keep.add(id);
      const w = week.find((x) => x.uid === s.uid); if (w) { e.wk = w.minutes; e.fm = w.fm; }
    }
    for (const [id, e] of [...ents]) if (e.sleeper && !keep.has(id)) ents.delete(id);
  }

  /* ------------------------------------------------------------------ weekly board: the whole class */
  let week = [], weekKey = '', wkBusy = false;
  async function refreshWeek() {
    if (!api || wkBusy) return;
    wkBusy = true;
    try { useWeek(await cloud.weekly()); } catch (e) { SC.mods.warn('account.weekly', e); }
    wkBusy = false;
  }
  function useWeek(rows) {
    week = Array.isArray(rows) ? rows : [];
    weekKey = week.map((w) => w.uid + ':' + w.minutes).join(',');
    for (const e of api.ents.values()) if (e.uid && e.kind === 'ghost') { const w = week.find((x) => x.uid === e.uid); if (w) { e.wk = w.minutes; e.fm = e.fm || w.fm; } }
    const h = document.getElementById('boardH'), sm = h && h.querySelector('small');
    if (sm) sm.textContent = week.length ? '· class and people here' : '· people here';
  }

  /* ------------------------------------------------------------------ saved whiteboard */
  // Saved strokes (from people who are not drawing live right now) are shown as wb.others entries 'saved:<uid>'.
  // A saved stroke that also arrives live (same colour, size, time and points) is dropped: the live copy rules, so
  // undo and "clear mine" keep working through presence. The database has its own wipe counter (epoch).
  const board = () => (net ? net.room : 'main') + ':board';
  const wbs = { epoch: null, saved: new Map(), liveE: 0, wiped: false, loads: 0, q: [], pumping: false, ids: new WeakMap() };
  const keyOf = (cs, t, enc) => cs + '|' + t + '|' + enc;
  function liveKeys() {
    const w = api.wb, keys = new Set();
    for (const s of w.mine) keys.add(keyOf(s.c * 2 + s.s - 1, s.t, s.enc));
    for (const [pid, o] of w.others) if (!pid.startsWith('saved:')) for (const s of o.s.values()) keys.add(keyOf(s.c * 2 + s.s - 1, s.t, s.enc || api.wbEncode(s.p)));
    return keys;
  }
  function wbShow() {
    const w = api.wb; if (!w) return;
    const live = liveKeys();
    for (const pid of [...w.others.keys()]) if (pid.startsWith('saved:')) w.others.delete(pid);
    for (const s of [...wbs.saved.values()]) {
      if (live.has(s.key)) { wbs.saved.delete(s.id); continue; }
      let o = w.others.get('saved:' + s.uid); if (!o) { o = { name: s.name, s: new Map() }; w.others.set('saved:' + s.uid, o); }
      o.s.set(s.id, { id: s.id, c: s.c, s: s.s, t: s.t, p: s.p });
    }
    w.dirty = true;
  }
  async function wbLoad(tries) {
    if (!net || !api || !api.wb || !api.wbDecode) return;
    const n = ++wbs.loads;
    const r = await cloud.boardLoad(board());
    if (n !== wbs.loads) return;            // a wipe happened meanwhile
    if (!r) { if ((tries || 0) < 4) setTimeout(() => wbLoad((tries || 0) + 1), 20000); return; }
    wbApply(r);
  }
  function wbApply(r) {                     // r = { epoch, strokes } from the database
    wbs.epoch = r.epoch; wbs.saved.clear();
    for (const s of r.strokes) {
      const cs = s.cs | 0; if (cs < 0 || cs > 13) continue;
      const p = api.wbDecode(s.enc); if (!p || !p.length) continue;
      wbs.saved.set(+s.id, { id: +s.id, uid: s.uid, name: String(s.name || 'Classmate').slice(0, 20), c: cs >> 1, s: (cs & 1) + 1, t: +s.t, p, key: keyOf(cs, +s.t, s.enc) });
    }
    wbShow();
  }
  function wbDropSaved(pred) {
    let hit = false;
    for (const s of [...wbs.saved.values()]) if (pred(s)) { wbs.saved.delete(s.id); const o = api.wb.others.get('saved:' + s.uid); if (o) o.s.delete(s.id); hit = true; }
    if (hit) api.wb.dirty = true;
  }
  async function wipeDb() {                 // one step up for the saved board; a second report of the same wipe changes nothing
    let ep = wbs.epoch;
    if (ep == null) { const r = await cloud.boardLoad(board()); ep = r ? r.epoch : 0; }
    wbs.epoch = ep + 1;
    const r = await cloud.boardWipe(board(), ep + 1);
    if (r && r.ok && isFinite(+r.epoch)) wbs.epoch = +r.epoch;
  }
  async function pump() {                   // save my finished strokes one at a time, in order
    if (wbs.pumping) return; wbs.pumping = true;
    let fails = 0;
    while (wbs.q.length && sess && !signedOut) {
      const s = wbs.q[0];
      if (wbs.epoch == null) { await wbLoad(9); if (wbs.epoch == null) wbs.epoch = 0; }
      const r = await cloud.boardAdd(board(), wbs.epoch, s.c * 2 + s.s - 1, s.t, s.enc, api.me ? api.me.name : '');
      if (wbs.q[0] !== s) continue;         // the queue was cleared (wipe, clear mine) while this was on its way
      if (r && r.ok) {
        wbs.q.shift(); fails = 0; wbs.ids.set(s, +r.id);
        if (s.gone) cloud.boardDel(board(), [+r.id]);
      } else if (r && r.error === 'stale' && isFinite(+r.epoch) && +r.epoch !== wbs.epoch) wbs.epoch = +r.epoch;
      else if (r && (r.error === 'network' || r.error === 'server' || r.error === 'slow_down') && ++fails < 5) await wait(4000 * fails);
      else { wbs.q.shift(); if (r && r.error === 'signed_out') lostSession(); }
    }
    wbs.pumping = false;
  }

  /* ------------------------------------------------------------------ boot: login screen or straight in */
  if (net) {
    try {
      store.hold();
      const lib = net.client();
      lib.then((c) => { const h = c && c.rest && c.rest.headers; const v = h && (typeof h.get === 'function' ? h.get('X-Client-Info') : h['X-Client-Info']); if (v) clientInfo = String(v).slice(0, 80); }, () => {});
      const s = readSession();
      if (s) resume(s).catch(() => { closeLogin(); store.release(); });
      else if (dev.get(K_GUEST)) store.release();
      else {
        showLogin({});
        // no connection at all (supabase-js can't even load): just play, as a guest, like the cafe without Supabase
        lib.catch(() => { if (ov && !ov.hidden && store.isReady === false && !ov.querySelector('#acctGo').disabled) { closeLogin(); pendingNote = 'You are offline, so you are playing as a guest on this device.'; store.release(); } });
      }
    } catch (e) { SC.mods.warn('account.boot', e); store.release(); }
  }

  /* ------------------------------------------------------------------ hooks */
  let tHeart = 0, tSleep = 0, tWeek = 0;
  SC.mods.add('account', {
    init(a) {
      api = a;
      if (!net) return;
      chip();
      const hi = dev.get('studycafe.v5.hello'); if (hi) { dev.remove('studycafe.v5.hello'); pendingNote = hi; }
      if (pendingNote) { const t = pendingNote; pendingNote = ''; setTimeout(() => api.toast(t), 900); }
      setTimeout(() => wbLoad(0), 1500);
      tSleep = setInterval(refreshSleepers, 60000); sleepersSoon(2500);
      tWeek = setInterval(refreshWeek, 120000); setTimeout(refreshWeek, 3000);
      if (sess) tHeart = setInterval(() => heartbeat(false), 60000);
      window.addEventListener('pagehide', () => {
        if (!sess || signedOut || !api.me) return;
        try { api.saveFocus(); } catch (e) { /* */ }
        const i = hbInfo(true); if (i) beacon('cafe_heartbeat', { p_token: sess.t, p_info: i });
        store.flushBeacon();
      });
      window.addEventListener('pageshow', (ev) => { if (ev.persisted) { heartbeat(false); sleepersSoon(1000); } });
      document.addEventListener('visibilitychange', () => {
        if (!sess || signedOut) return;
        if (document.hidden) { try { api.saveFocus(); } catch (e) { /* */ } store.flush(); } else heartbeat(false);
      });
    },
    enter() { if (sess) heartbeat(false); },
    slept(e) { if (sess && e === api.me) heartbeat(true); },
    woke(e) { if (sess && e === api.me) heartbeat(false); },
    presence(c) { if (sess && !signedOut) c.u = sess.id; },
    peer(e, d) {
      const u = typeof d.u === 'string' && PID.test(d.u) ? d.u : null;
      if (u !== e.uid) {
        e.uid = u;
        if (u) {                            // they are online: no sleeper or ghost of them
          for (const [id, g] of [...api.ents]) if (g !== e && g.kind === 'ghost' && g.uid === u) api.ents.delete(id);
          sleepersSoon(5000);
        }
      }
      if (Array.isArray(d.wb) && d.wb.length >= 4) {
        if (wbs.saved.size && Array.isArray(d.wb[3])) {
          const keys = new Set(); for (const r of d.wb[3].slice(0, 160)) if (Array.isArray(r) && r.length >= 4) keys.add(keyOf(r[1], r[2], r[3]));
          wbDropSaved((s) => keys.has(s.key));
        }
        const ep = +d.wb[0] || 0, k = +d.wb[1] || 0;
        if (u && e.wbE === ep && e.wbK != null && k > e.wbK) wbDropSaved((s) => s.uid === u);   // they cleared their drawings
        e.wbE = ep; e.wbK = k;
      }
    },
    peerLeft(e, ghost) {
      if (ghost) { ghost.uid = e.uid || null; if (e.wk) ghost.wk = e.wk; if (e.bedDecor) ghost.bedDecor = e.bedDecor; }
      sleepersSoon(20000);
    },
    step() {
      const w = api && api.wb; if (!w) return;
      if (w.e !== wbs.liveE) {             // a wipe, or a newcomer catching up with the room's board
        const up = w.e > wbs.liveE; wbs.liveE = w.e;
        if (wbs.wiped) wbs.wiped = false; else if (up && wbs.saved.size) wbShow();
      }
    },
    wbStroke(made) {
      if (!net || !sess || signedOut || !Array.isArray(made)) return;
      for (const s of made) if (s && typeof s.enc === 'string') wbs.q.push(s);
      if (wbs.q.length > 300) wbs.q.splice(0, wbs.q.length - 300);
      pump();
    },
    wbUndo(s) {
      if (!s || !net || !sess) return;
      const i = wbs.q.indexOf(s);
      if (i > 0) wbs.q.splice(i, 1); else if (i === 0) s.gone = true;
      else if (wbs.ids.has(s)) cloud.boardDel(board(), [wbs.ids.get(s)]);
    },
    wbMine() {
      if (!net || !sess) return;
      const cur = wbs.pumping ? wbs.q[0] : null;
      wbs.q.length = 0;
      if (cur) { cur.gone = true; wbs.q.push(cur); }   // on its way: delete it once it lands
      cloud.boardDel(board(), null);
      wbDropSaved((s) => s.uid === sess.id);
    },
    wbWipe() {                              // I wiped the board, or saw someone here do it
      wbs.wiped = true; wbs.q.length = 0; wbs.loads++;
      wbs.saved.clear();
      if (net) wipeDb().catch(() => {});
    },
    boardKey() { return weekKey; },
    boardRows(rows) {
      if (!week.length) return null;
      const here = new Set(); for (const r of rows) if (r[0] && r[0].uid) here.add(r[0].uid);
      if (sess) here.add(sess.id);
      const out = [];
      for (const w of week) if (!here.has(w.uid)) out.push([{ id: 'wk-' + w.uid, uid: w.uid, name: w.name, wk: w.minutes, fm: w.fm, sk: 0, away: true, kind: 'class' }, ['', ''], w.rank | 0]);
      return out;
    },
    escape() { if (chipEl && !chipEl.querySelector('.acct-pop').hidden) { pop(false); return true; } if (ov && !ov.hidden && inGame) { closeLogin(); return true; } return false; },
  });

  // for tests and the console
  SC.account = {
    get session() { return sess ? { id: sess.id, name: sess.n } : null; },
    get mode() { return store.mode; },
    showLogin: (o) => { inGame = !!api; showLogin(o || {}); },
    refreshSleepers, refreshWeek, placeSleepers, heartbeat, wbLoad, signOut,
    _wb: wbs, _wbApply: (r) => wbApply(r), _useWeek: (rows) => useWeek(rows),
  };
  void tHeart; void tSleep; void tWeek;
})(window.SC);
