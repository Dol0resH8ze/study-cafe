/* Study Cafe: the player's saved data (owner: ACCOUNTS agent).
   Everything a player keeps between visits (look, focus minutes, beans, streak, week, shop items, prefs, to-dos,
   goals, bed decor...) goes through SC.store, never straight to localStorage, so it can follow a signed-in
   player to any device.

   API (synchronous; values are strings for getRaw/setRaw, JSON for get/set):
     SC.store.getRaw(key)          -> string | null
     SC.store.setRaw(key, string)
     SC.store.get(key, fallback)   -> parsed JSON value, or fallback
     SC.store.set(key, value)      -> saves JSON.stringify(value)
     SC.store.remove(key)
     SC.store.onChange(fn)         -> fn(key) after any set/remove; fn('*') after a sign-in loads a whole account
     SC.store.ready()              -> Promise that resolves when the player's data is loaded (main.js boots after it)
     SC.store.isReady              -> false while the login screen is up
     SC.store.mode                 -> 'guest' | 'account'
   Keys are the existing 'studycafe.vN.*' names. New features use 'studycafe.v5.<feature>'.
   Read your saved data in your mod's init() (or after ready()), not when your file loads: before that the
   signed-in player's data is not there yet.

   Where the data lives
     guest   : plain localStorage keys, exactly as before accounts existed.
     account : (js/account.js signs in and calls useAccount) the account's data is loaded into memory, mirrored to a
               per-account cache in localStorage ('studycafe.v5.acct.<id>', so a slow network or a closed tab loses
               nothing) and saved to Supabase as small patches of the keys that changed: a few seconds after a change,
               and with a keepalive request when the page is hidden or closed.
   SC.store.device.get/set/remove: this device only, never synced (session token, account caches). */
window.SC = window.SC || {};
(function (SC) {
  'use strict';
  const SAVE_DELAY = 4000;                  // ms after a change before it is sent
  const ACCT_PREFIX = 'studycafe.v5.acct.';
  const DEVICE_ONLY = /^studycafe\.v5\.(acct\.|session$|guest$|hello$|scores$)/;   // never part of a player's progress
  const subs = [];
  const notify = (k) => { for (const f of subs) { try { f(k); } catch (e) { console.warn(e); } } };
  const ls = {
    get(k) { try { return window.localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { window.localStorage.setItem(k, v); return true; } catch (e) { return false; } },
    del(k) { try { window.localStorage.removeItem(k); } catch (e) { /* */ } },
    keys() { const out = []; try { const s = window.localStorage; for (let i = 0; i < s.length; i++) { const k = s.key(i); if (k != null) out.push(k); } } catch (e) { /* */ } return out; },
  };

  /* ---------------------------------------------------------------- account backend */
  let acct = null;                          // { uid, data: Map, dirty: Set, inflight: Set, rev, save, beacon, onError, ... }
  const cacheKey = (uid) => ACCT_PREFIX + String(uid).replace(/[^a-z0-9]/gi, '').slice(0, 24);
  function readCache(uid) {
    try {
      const o = JSON.parse(ls.get(cacheKey(uid)) || 'null');
      if (!o || typeof o !== 'object' || !o.data || typeof o.data !== 'object') return null;
      return { rev: typeof o.rev === 'number' ? o.rev : null, data: o.data, dirty: Array.isArray(o.dirty) ? o.dirty.filter((k) => typeof k === 'string') : [] };
    } catch (e) { return null; }
  }
  let cacheT = 0;
  function persist(now) {                   // the per-account copy on this device (coalesced)
    if (!acct) return;
    const write = () => {
      cacheT = 0; if (!acct) return;
      const unsaved = [...new Set([...acct.dirty, ...acct.inflight])];
      ls.set(cacheKey(acct.uid), JSON.stringify({ v: 1, rev: acct.rev, at: Date.now(), data: Object.fromEntries(acct.data), dirty: unsaved }));
    };
    if (now) { if (cacheT) clearTimeout(cacheT); write(); return; }
    if (!cacheT) cacheT = setTimeout(write, 60);
  }
  function patchOf(keys) {
    const p = {};
    for (const k of keys) p[k] = acct.data.has(k) ? acct.data.get(k) : null;
    return p;
  }
  function schedule(ms) {
    if (!acct || acct.stopped) return;
    if (acct.timer) { if (acct.timerAt <= Date.now() + ms) return; clearTimeout(acct.timer); }
    acct.timerAt = Date.now() + ms;
    acct.timer = setTimeout(() => { acct.timer = 0; run(); }, ms);
  }
  function changed(k) {
    if (!acct) return;
    acct.dirty.add(k); persist(false);
    if (acct.stopped === 'too_big') acct.stopped = false;    // a smaller save might fit again
    schedule(SAVE_DELAY);
  }
  function run() {                          // send the changed keys; one request at a time
    const a = acct;
    if (!a || a.stopped) return Promise.resolve(false);
    if (a.busy) { a.again = true; return a.busy; }
    if (!a.dirty.size) return Promise.resolve(true);
    const keys = [...a.dirty];
    a.dirty.clear(); for (const k of keys) a.inflight.add(k);
    const patch = patchOf(keys);
    persist(true);
    a.busy = Promise.resolve().then(() => a.save(patch)).then((r) => r || { ok: false, error: 'no_answer' }, (e) => ({ ok: false, error: 'network', detail: e }))
      .then((r) => {
        a.busy = null;
        if (acct !== a) return false;
        if (r.ok) {
          for (const k of keys) a.inflight.delete(k);
          if (typeof r.rev === 'number') a.rev = r.rev;
          a.fails = 0; a.lastError = '';
          persist(true);
          if (a.dirty.size) schedule(a.again ? 300 : SAVE_DELAY);
          a.again = false;
          return true;
        }
        for (const k of keys) { a.inflight.delete(k); a.dirty.add(k); }
        persist(true);
        a.fails = (a.fails || 0) + 1; a.lastError = r.error || 'error';
        if (r.error === 'signed_out' || r.error === 'too_big' || r.error === 'too_many_keys') a.stopped = r.error;
        if (typeof a.onError === 'function') { try { a.onError(a.lastError, a.fails); } catch (e) { /* */ } }
        if (!a.stopped) schedule(Math.min(60000, 5000 * Math.pow(2, Math.min(a.fails - 1, 4))));
        return false;
      });
    return a.busy;
  }

  /* ---------------------------------------------------------------- public API */
  let holdP = null, holdR = null, closed = false;
  SC.store = {
    isReady: true,
    mode: 'guest',
    getRaw(k) { k = String(k); if (acct) return acct.data.has(k) ? acct.data.get(k) : null; return ls.get(k); },
    setRaw(k, v) {
      k = String(k); v = String(v);
      if (closed) return;
      if (acct) { if (acct.data.get(k) !== v) { acct.data.set(k, v); changed(k); } } else ls.set(k, v);
      notify(k);
    },
    get(k, fb) { const s = this.getRaw(k); if (s == null) return fb; try { return JSON.parse(s); } catch (e) { return fb; } },
    set(k, v) { this.setRaw(k, JSON.stringify(v)); },
    remove(k) {
      k = String(k);
      if (closed) return;
      if (acct) { if (acct.data.has(k)) { acct.data.delete(k); changed(k); } } else ls.del(k);
      notify(k);
    },
    onChange(fn) { if (typeof fn === 'function') subs.push(fn); },
    ready() { return holdP || Promise.resolve(); },

    /* ---- for js/account.js ---- */
    device: { get: (k) => ls.get(String(k)), set: (k, v) => ls.set(String(k), String(v)), remove: (k) => ls.del(String(k)) },
    hold() { if (!holdP) { this.isReady = false; holdP = new Promise((r) => { holdR = r; }); } },
    release() { this.isReady = true; if (holdR) { const r = holdR; holdR = null; r(); } },
    // this device's guest progress, to bring into a new account: { key: text }
    guestData() {
      const out = {};
      for (const k of ls.keys()) if (/^studycafe\./.test(k) && !DEVICE_ONLY.test(k) && /^[A-Za-z0-9_.:-]{1,80}$/.test(k)) { const v = ls.get(k); if (v != null) out[k] = v; }
      return out;
    },
    // switch to a signed-in account: data = the account's saved keys from the server (null when offline: use this
    // device's copy), rev = the server's revision, save(patch) -> Promise<{ ok, rev, error }>, beacon(patch) sends a
    // keepalive request, onError(code, fails) hears about failed saves
    useAccount(o) {
      const uid = String(o && o.uid || ''); if (!uid) return false;
      const cache = readCache(uid), m = new Map(), dirty = new Set();
      let rev = null;
      if (o.data && typeof o.data === 'object') {
        for (const [k, v] of Object.entries(o.data)) if (typeof v === 'string') m.set(k, v);
        rev = typeof o.rev === 'number' ? o.rev : null;
        if (cache && cache.dirty.length) {
          // changes this device made but never heard back about. If nothing else saved to the account since, they are
          // newer than the server's copy; if something did (another device), the account's values win.
          const untouched = rev != null && cache.rev === rev;
          for (const k of cache.dirty) {
            const cv = typeof cache.data[k] === 'string' ? cache.data[k] : null, sv = m.has(k) ? m.get(k) : null;
            if (cv === sv || !untouched) continue;
            if (cv == null) m.delete(k); else m.set(k, cv);
            dirty.add(k);
          }
        }
      } else if (cache) {
        for (const [k, v] of Object.entries(cache.data)) if (typeof v === 'string') m.set(k, v);
        for (const k of cache.dirty) dirty.add(k);
        rev = cache.rev;
      } else return false;
      if (acct && acct.timer) clearTimeout(acct.timer);
      acct = { uid, data: m, dirty, inflight: new Set(), rev, save: o.save, beacon: o.beacon, onError: o.onError, fails: 0, lastError: '', timer: 0, timerAt: 0, busy: null, again: false, stopped: false };
      this.mode = 'account';
      persist(true);
      if (dirty.size) schedule(1500);
      notify('*');
      return true;
    },
    hasCache(uid) { return !!readCache(uid); },
    flush() { if (!acct) return Promise.resolve(true); if (acct.timer) { clearTimeout(acct.timer); acct.timer = 0; } if (acct.stopped === 'too_big' || acct.stopped === 'too_many_keys') acct.stopped = false; return run(); },
    // page hidden or closing: send everything not yet confirmed with a keepalive request (it may outlive the page)
    flushBeacon() {
      if (!acct) return false;
      persist(true);
      const keys = [...new Set([...acct.dirty, ...acct.inflight])];
      if (!keys.length || acct.stopped === 'signed_out' || typeof acct.beacon !== 'function') return false;
      try { acct.beacon(patchOf(keys)); return true; } catch (e) { return false; }
    },
    resume() { if (acct && acct.stopped !== 'signed_out') { acct.stopped = false; schedule(500); } },
    syncState() { return acct ? { uid: acct.uid, unsaved: acct.dirty.size + acct.inflight.size, saving: !!acct.busy, error: acct.lastError, stopped: acct.stopped || '', rev: acct.rev } : null; },
    // signing out: the page reloads right after this, so later writes (main.js saves as the page unloads) are dropped
    // instead of landing in this device's guest data. forget = also delete this device's copy of the account.
    signOut(forget) {
      if (acct) {
        if (acct.timer) clearTimeout(acct.timer);
        if (cacheT) { clearTimeout(cacheT); cacheT = 0; }
        if (forget) ls.del(cacheKey(acct.uid)); else persist(true);
      }
      acct = null; closed = true; this.mode = 'guest';
    },
    _cacheKey: cacheKey,
  };
})(window.SC);
