/* Study Cafe v2 — main (owner: MAIN agent).
   Loop, low-res buffer + integer upscale, camera, input, A* pathfinding, entities (me, demo bots,
   remote peers, ghosts, barista), sit/bed transitions, presence networking, chat, Focus/Chill
   modes, focus ranks, barista ordering, games panel host, character creator, HUD.
   Only global: SC.main. Every call into SC.world / SC.games / SC.chars is guarded. */
window.SC = window.SC || {};
(function (SC) {
  'use strict';

  /* ================================ helpers ================================ */
  const $ = (id) => document.getElementById(id);
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const num = (v, d) => (typeof v === 'number' && isFinite(v) ? v : d);
  const pick = (a) => a[Math.floor(Math.random() * a.length)];
  const warned = new Set();
  function warn(tag, e) { if (warned.has(tag)) return; warned.add(tag); try { console.error('[main] ' + tag + ': ' + (e && e.stack || e)); } catch (_) { /* */ } }
  function tryf(tag, fn, dflt) { try { return fn(); } catch (e) { warn(tag, e); return dflt; } }
  // Saved data goes through SC.store (js/store.js) so a signed-in player's progress can follow them; plain
  // localStorage is only the fallback when store.js is missing.
  const LS = {
    get(k) { if (SC.store) return tryf('store.get', () => SC.store.getRaw(k), null); try { return window.localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { if (SC.store) { tryf('store.set', () => SC.store.setRaw(k, v)); return; } try { window.localStorage.setItem(k, v); } catch (e) { /* storage blocked */ } },
  };
  // feature modules (js/mods.js): main calls their hooks at fixed points; all calls are guarded
  const mods = (hook, ...a) => { if (SC.mods) SC.mods.call(hook, ...a); };
  const modsFirst = (hook, ...a) => (SC.mods ? SC.mods.first(hook, ...a) : null);
  const K_CHAR = 'studycafe.v2.char', K_FOCUS = 'studycafe.v2.focus', K_PREF = 'studycafe.v2.pref', K_BEANS = 'studycafe.v3.beans';
  const K_WEEK = 'studycafe.v4.week', K_STREAK = 'studycafe.v4.streak', K_OWN = 'studycafe.v4.owned';
  // local calendar helpers: weeks start on Monday, a streak day needs 10 focus minutes
  const ymd = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  const todayId = () => ymd(new Date());
  const weekOf = (d) => { const m = new Date(d.getFullYear(), d.getMonth(), d.getDate()); m.setDate(m.getDate() - ((m.getDay() + 6) % 7)); return ymd(m); };
  const dayBefore = (id) => { const q = String(id).split('-').map(Number); const d = new Date(q[0], (q[1] || 1) - 1, q[2] || 1); d.setDate(d.getDate() - 1); return ymd(d); };
  const STREAK_SEC = 600;
  const cleanText = (s, n) => (typeof s === 'string' ? s.replace(/[\u0000-\u001f\u007f\u2028\u2029]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n) : '');
  const PXF = '"Pixelify Sans","Trebuchet MS",system-ui,sans-serif';
  const BODYF = 'Nunito,system-ui,-apple-system,"Segoe UI",sans-serif';
  const reduceMotion = tryf('mq', () => window.matchMedia('(prefers-reduced-motion: reduce)').matches, false);

  /* ================================ constants ================================ */
  const DRINK_TIME = 600, BREW_TIME = 5, SLIDE_T = 0.3, WALK_SPEED = 2.6, SNACK_TIME = 180;
  const GRACE = 180;                    // seconds you can step away from a study seat before the focus session resets
  const RANKS = [
    { n: 'Decaf', m: 0, c: '#b9a48f' }, { n: 'Drip', m: 15, c: '#c08a5a' }, { n: 'Americano', m: 60, c: '#8a5a36' },
    { n: 'Cappuccino', m: 180, c: '#d6a66a' }, { n: 'Latte Artist', m: 360, c: '#efd2a2' }, { n: 'Espresso', m: 720, c: '#6b3b22' },
    { n: 'Double Shot', m: 1500, c: '#e8643c' }, { n: 'Cold Brew Sage', m: 3000, c: '#8fbf98' },
  ];
  const rankOf = (min) => { let r = 0; for (let k = 0; k < RANKS.length; k++) if (min >= RANKS[k].m) r = k; return r; };
  const MENU = [
    { id: 'espresso', n: 'Espresso', d: 'Short and strong' }, { id: 'latte', n: 'Latte', d: 'Silky steamed milk' },
    { id: 'cappuccino', n: 'Cappuccino', d: 'Big foamy classic' }, { id: 'flatwhite', n: 'Flat white', d: 'Velvety double shot' },
    { id: 'matcha', n: 'Matcha latte', d: 'Earthy and green' }, { id: 'chai', n: 'Chai', d: 'Spiced and sweet' },
    { id: 'cocoa', n: 'Hot chocolate', d: 'With marshmallows' }, { id: 'iced', n: 'Iced coffee', d: 'Cold and bright' },
    { id: 'croissant', n: 'Croissant', d: 'Buttery, flaky', food: true }, { id: 'cookie', n: 'Cookie', d: 'Choc chip, still warm', food: true },
  ];
  const MENU_BY_ID = new Map(MENU.map((m) => [m.id, m]));
  const SNACKS = [
    { id: 'chips', n: 'Sea salt chips', p: 3, c: '#e0b04a' }, { id: 'choc', n: 'Choc bar', p: 4, c: '#7a3b2e' },
    { id: 'gummy', n: 'Gummy bears', p: 3, c: '#e86a8a' }, { id: 'cookie', n: 'Oat cookie', p: 2, c: '#c98a4a' },
    { id: 'soda', n: 'Cherry soda', p: 3, c: '#c0453a' }, { id: 'juice', n: 'Orange juice', p: 3, c: '#e8843c' },
    { id: 'nuts', n: 'Trail mix', p: 2, c: '#b8864a' }, { id: 'mochi', n: 'Strawberry mochi', p: 5, c: '#f2c8d8' },
  ];
  const SNACK_BY_ID = new Map(SNACKS.map((m) => [m.id, m]));
  const SNACK_COL = Object.assign({ croissant: '#e3a245' }, ...SNACKS.map((m) => ({ [m.id]: m.c })));
  const snackName = (id) => (SNACK_BY_ID.get(id) || MENU_BY_ID.get(id) || { n: 'snack' }).n;
  // Eating and drinking: barista drinks go in the cup hand, food and machine snacks in the snack hand.
  const DRINKS = new Set(MENU.filter((m) => !m.food).map((m) => m.id).concat(['soda', 'juice']));
  const isDrink = (id) => DRINKS.has(id);
  const validItem = (id) => typeof id === 'string' && (MENU_BY_ID.has(id) || SNACK_BY_ID.has(id));
  const slotFor = (id) => { const m = MENU_BY_ID.get(id); return m && !m.food ? 'hold' : 'snack'; };
  const portions = (id) => (isDrink(id) ? (MENU_BY_ID.has(id) ? 5 : 4) : (MENU_BY_ID.has(id) ? 4 : 3));
  const aOrAn = (w) => (/^[aeiou]/i.test(w) ? 'an ' : 'a ') + w;
  const ARC_NAME = (() => { const o = Object.create(null), G = SC.arcade && SC.arcade.GAMES; if (G) for (const k of Object.keys(G)) o[k] = String(G[k].name); return Object.keys(o).length ? o : Object.assign(o, { maze: 'Bean Maze', snake: 'Latte Line', bricks: 'Saucer Smash' }); })();
  const NOTICES = ['Stats study group, Thursday 6pm in the library.', 'Lost: a green scarf, probably near the sofas.', 'Chess club meets in the table games room every Friday.',
    'Quiet hours in the library: all day, every day.', 'Free cookie with every 10 focus hours (just kidding, ask Rosa).', 'Garden tables are open for studying until sunset.'];
  const BOT_LINES = ['anyone else on the stats problem set?', 'this playlist is so good', 'question 4 is brutal', 'pomodoro break in 5',
    'who has the lecture notes from tuesday?', 'ok back to it', 'the lamps in here are so cosy', 'anyone up for chess later?',
    'just finished the reading, finally', 'flashcards time'];
  const STATUS_COL = { study: '#8fbf98', chill: '#f2a04b', play: '#8fb4e8', order: '#e8643c', sleep: '#a9b6e8' };

  /* ================================ world access ================================ */
  const world = () => SC.world || null;
  let MW = 20, MH = 16, walkGrid = new Uint8Array(0);
  let SEATS = [], BEDS = [], GTABLES = [], BAR = null, SPAWN = [5.5, 5.5], INTER = [];
  const interAtTile = new Map();
  const seatById = new Map(), bedById = new Map(), gtById = new Map(), seatAtTile = new Map(), bedAtTile = new Map(), tableAtTile = new Map();
  const apCache = new Map();
  const tk = (i, j) => i + ',' + j;
  const walk = (i, j) => i >= 0 && j >= 0 && i < MW && j < MH && walkGrid[j * MW + i] === 1;
  const isInt = (v) => typeof v === 'number' && isFinite(v) && Math.floor(v) === v;
  const pt2 = (a) => Array.isArray(a) && a.length >= 2 && isFinite(+a[0]) && isFinite(+a[1]) ? [+a[0], +a[1]] : null;
  // floors (round 5: the attic). SC.world.floorAt(x, y) is 0 downstairs, 1 upstairs; portals join a tile on each floor.
  let PORTALS = [];
  const portalAt = new Map();
  const flAt = (x, y) => { const w = world(); return w && typeof w.floorAt === 'function' ? (tryf('world.floorAt', () => w.floorAt(x, y), 0) ? 1 : 0) : 0; };
  const floorOf = (e) => (e ? flAt(e.x, e.y) : 0);
  const viewFloor = () => floorOf(me);

  function indexWorld() {
    const w = world();
    MW = w && isInt(w.W) ? clamp(w.W, 4, 256) : 20; MH = w && isInt(w.H) ? clamp(w.H, 4, 256) : 16;
    walkGrid = new Uint8Array(MW * MH);
    for (let j = 0; j < MH; j++) for (let i = 0; i < MW; i++) {
      walkGrid[j * MW + i] = w && typeof w.walkable === 'function' ? (tryf('world.walkable', () => !!w.walkable(i, j), false) ? 1 : 0) : (i > 0 && j > 0 && i < MW - 1 && j < MH - 1 ? 1 : 0);
    }
    SEATS = (w && Array.isArray(w.seats) ? w.seats : []).filter((s) => s && s.id != null && isInt(s.i) && isInt(s.j));
    BEDS = (w && Array.isArray(w.beds) ? w.beds : []).filter((b) => b && b.id != null && isInt(b.i) && isInt(b.j));
    GTABLES = (w && Array.isArray(w.gameTables) ? w.gameTables : []).filter((t) => t && t.id != null && Array.isArray(t.seats));
    for (const s of SEATS) {
      seatById.set(String(s.id), s); seatAtTile.set(tk(s.i, s.j), s);
      if (s.table && isFinite(+s.table.x) && isFinite(+s.table.y)) {
        const k = tk(Math.floor(s.table.x), Math.floor(s.table.y));
        if (!tableAtTile.has(k)) tableAtTile.set(k, { seats: [], game: null });
        tableAtTile.get(k).seats.push(s);
      }
    }
    for (const b of BEDS) {
      bedById.set(String(b.id), b); bedAtTile.set(tk(b.i, b.j), b);
      bedAtTile.set(b.dir === 'E' ? tk(b.i + 1, b.j) : tk(b.i, b.j + 1), b);
    }
    for (const t of GTABLES) {
      gtById.set(String(t.id), t);
      const ss = t.seats.map((id) => seatById.get(String(id))).filter(Boolean);
      if (isInt(t.i) && isInt(t.j)) tableAtTile.set(tk(t.i, t.j), { seats: ss, game: t });
    }
    const b = w && w.barista;
    if (b && pt2(b.home) && pt2(b.machine) && pt2(b.till) && pt2(b.orderSpot)) {
      BAR = { home: pt2(b.home), machine: pt2(b.machine), till: pt2(b.till), orderSpot: pt2(b.orderSpot).map(Math.floor),
        counter: b.counter && isInt(b.counter.i) && isInt(b.counter.j) ? { i: b.counter.i, j: b.counter.j } : null };
    } else BAR = null;
    INTER = (w && Array.isArray(w.interactables) ? w.interactables : []).filter((o) => o && isInt(o.i) && isInt(o.j));
    interAtTile.clear(); for (const o of INTER) interAtTile.set(tk(o.i, o.j), o);
    PORTALS = (w && Array.isArray(w.portals) ? w.portals : []).filter((p) => p && pt2(p.a) && pt2(p.b)).map((p) => ({ a: pt2(p.a).map(Math.floor), b: pt2(p.b).map(Math.floor) }));
    portalAt.clear(); for (const p of PORTALS) { portalAt.set(tk(p.a[0], p.a[1]), p); portalAt.set(tk(p.b[0], p.b[1]), p); }
    const sp = w && pt2(w.spawn);
    if (sp && walk(Math.floor(sp[0]), Math.floor(sp[1]))) SPAWN = sp;
    else { outer: for (let j = 0; j < MH; j++) for (let i = 0; i < MW; i++) if (walk(i, j)) { SPAWN = [i + 0.5, j + 0.5]; break outer; } }
  }
  function approachOf(spot) {
    if (apCache.has(spot)) return apCache.get(spot);
    let a = pt2(spot.approach); if (a) a = [Math.floor(a[0]), Math.floor(a[1])];
    if (!a || !walk(a[0], a[1])) {
      a = null;
      for (const [di, dj] of [[0, 1], [1, 0], [0, -1], [-1, 0], [1, 1], [-1, 1], [1, -1], [-1, -1]]) if (walk(spot.i + di, spot.j + dj)) { a = [spot.i + di, spot.j + dj]; break; }
    }
    apCache.set(spot, a); return a;
  }
  function zoneAt(x, y) {
    const w = world();
    const z = w && typeof w.zoneAt === 'function' ? tryf('world.zoneAt', () => w.zoneAt(x, y), null) : null;
    return z && typeof z === 'object' ? z : { id: '', name: 'Study Cafe', quiet: false };
  }
  const bedPos = (b) => [b.i + 0.5, b.j + 0.5];

  /* ================================ A* (8-way, no corner cutting) ================================ */
  function findPath(sx, sy, gi, gj) {          // another floor: walk to the stairs, then on from their other end
    const fs = flAt(sx, sy), fg = flAt(gi + 0.5, gj + 0.5);
    if (fs === fg || !PORTALS.length) return findPath1(sx, sy, gi, gj);
    for (const p of PORTALS) {
      const u = flAt(p.a[0] + 0.5, p.a[1] + 0.5) === fs ? p.a : p.b, v = u === p.a ? p.b : p.a;
      if (flAt(v[0] + 0.5, v[1] + 0.5) !== fg) continue;
      const p1 = findPath1(sx, sy, u[0], u[1]), p2 = p1 && findPath1(v[0] + 0.5, v[1] + 0.5, gi, gj);
      if (p2) return p1.concat([[v[0] + 0.5, v[1] + 0.5]], p2);
    }
    return null;
  }
  const HOP_OUT = 0.3, HOP_IN = 0.35;          // a quick fade when someone takes the stairs to another floor
  function hopWait(e, p) {                     // true while e fades out before jumping to p on another floor
    if (Math.hypot(p[0] - e.x, p[1] - e.y) < 2.5 || flAt(p[0], p[1]) === floorOf(e)) { e.hopOut = null; return false; }
    if (e.hopOut == null) e.hopOut = clock;
    if (clock - e.hopOut < HOP_OUT) return true;
    e.hopOut = null; e.x = e.tx = p[0]; e.y = e.ty = p[1]; e.hopT = clock;
    return false;
  }
  const hopAlpha = (e) => {
    if (e.hopOut != null) { if (clock - e.hopOut > HOP_OUT + 0.25) e.hopOut = null; else return Math.max(0, 1 - (clock - e.hopOut) / HOP_OUT); }   // (a fade that was cut short)
    return e.hopT != null && clock - e.hopT < HOP_IN ? Math.max(0, (clock - e.hopT) / HOP_IN) : 1;
  };
  function findPath1(sx, sy, gi, gj) {
    const si = Math.floor(sx), sj = Math.floor(sy);
    if (!walk(gi, gj)) return null;
    if (si === gi && sj === gj) return [[gi + 0.5, gj + 0.5]];
    const N = MW * MH, start = sj * MW + si, goal = gj * MW + gi;
    if (start < 0 || start >= N) return null;
    const g = new Float32Array(N).fill(Infinity), from = new Int32Array(N).fill(-1), closed = new Uint8Array(N);
    const h = (k) => { const dx = Math.abs(k % MW - gi), dy = Math.abs(((k / MW) | 0) - gj); return Math.max(dx, dy) + 0.414 * Math.min(dx, dy); };
    const heap = [];
    const push = (f, v) => { heap.push([f, v]); let i = heap.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; const t = heap[p]; heap[p] = heap[i]; heap[i] = t; i = p; } };
    const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === i) break; const t = heap[m]; heap[m] = heap[i]; heap[i] = t; i = m; } } return top; };
    g[start] = 0; push(h(start), start);
    let it = 0;
    while (heap.length && it++ < 20000) {
      const cur = pop()[1];
      if (closed[cur]) continue;
      if (cur === goal) {
        const out = []; let k = goal;
        while (k !== start && k >= 0) { out.push([k % MW + 0.5, ((k / MW) | 0) + 0.5]); k = from[k]; }
        return out.reverse();
      }
      closed[cur] = 1;
      const ci = cur % MW, cj = (cur / MW) | 0;
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
        if (!di && !dj) continue;
        const ni = ci + di, nj = cj + dj;
        if (!walk(ni, nj)) continue;
        if (di && dj && (!walk(ci + di, cj) || !walk(ci, cj + dj))) continue;
        const nk = nj * MW + ni; if (closed[nk]) continue;
        const ng = g[cur] + (di && dj ? 1.414 : 1);
        if (ng < g[nk]) { g[nk] = ng; from[nk] = cur; push(ng + h(nk), nk); }
      }
    }
    return null;
  }

  /* ================================ state ================================ */
  let clock = 0;                       // simulation seconds (advanced by step)
  const ents = new Map();
  let me = null, myPeer = 'me', mode = 'chill', games = null;
  let focusSec = 0, sessionSec = 0, grace = 0, lastRank = 0, focusSaveT = 0, unread = 0, peek = false;
  const pomo = { on: false, phase: 'focus', t: 0 };
  let room = null, connected = false, lastSent = '', lastPushT = -1, sleptOpen = false;
  let beans = 10, beanM = 0, vendDrop = null, cardFor = null;
  const owned = new Set();                  // bean-shop items you bought, as 'hat:party' / 'tag:mint'
  let rainSnd = true;                   // rain ambience sound on/off (saved with the other prefs)
  let weekSec = 0, weekId = '', calT = 0;          // focus this week (resets Monday)
  const streak = { n: 0, last: '', day: '', daySec: 0 };
  let hoverCat = null;                  // id of the cat under the mouse (shows its name)

  function mkEnt(id, kind, name, look, x, y) {
    const e = { id, kind, name, look, x, y, tx: x, ty: y, path: [], goal: null, pose: 'stand', seat: null, bed: null, slide: null,
      dir: 0, pdir: 0, moving: false, t: Math.random() * 3, msg: '', msgT: -1e9, mode: 'chill', fm: 0, hold: null, snack: null,
      ordering: false, since: clock, speed: WALK_SPEED, brain: 1 + Math.random() * 3, game: null, lastMt: undefined, seenFirst: false };
    ents.set(id, e); return e;
  }
  const lookOf = (l) => (SC.chars && SC.chars.cleanLook ? tryf('chars.cleanLook', () => SC.chars.cleanLook(l), {}) : (l && typeof l === 'object' ? l : {}));
  const randLook = () => (SC.chars && SC.chars.randomLook ? tryf('chars.randomLook', () => SC.chars.randomLook(), {}) : {});
  /* ---- bean shop: hats and name tags (from SC.chars.OPTIONS entries with shop: true; p = price in beans) */
  const shopOpts = () => (SC.chars && Array.isArray(SC.chars.OPTIONS) ? SC.chars.OPTIONS.filter((o) => o && o.shop && Array.isArray(o.values)) : []);
  function shopItemOf(k) {                  // 'hat:party' -> { o, it } for priced items only
    const i = String(k).indexOf(':'); if (i < 1) return null;
    const o = shopOpts().find((x) => x.key === k.slice(0, i)); if (!o) return null;
    const it = o.values.find((v) => v && v.id === k.slice(i + 1));
    return it && it.p > 0 ? { o, it } : null;
  }
  const itemName = (o, it) => (o.key === 'tag' ? it.label + ' name tag' : it.label).toLowerCase();
  const ownsItem = (key, id) => { const sh = shopItemOf(key + ':' + id); return !sh || owned.has(key + ':' + id); };
  function wearable(L, prev) {              // swaps anything not bought back to what you wore before (or the free default)
    const out = Object.assign({}, L), tried = [];
    for (const o of shopOpts()) {
      const v = out[o.key];
      if (ownsItem(o.key, v)) continue;
      const sh = shopItemOf(o.key + ':' + v); if (sh) tried.push(itemName(o, sh.it));
      const pv = prev && prev[o.key];
      out[o.key] = pv && ownsItem(o.key, pv) ? pv : o.values[0].id;
    }
    return { look: out, tried };
  }
  const saveOwned = () => LS.set(K_OWN, JSON.stringify([...owned]));
  function buyItem(key, id) {
    const sh = shopItemOf(key + ':' + id);
    if (!sh || owned.has(key + ':' + id)) return false;
    if (beans < sh.it.p) { const need = sh.it.p - beans; toast('You need ' + need + ' more bean' + (need === 1 ? '' : 's') + '. You earn 1 for every minute in Focus mode.'); return false; }
    beans -= sh.it.p; owned.add(key + ':' + id); saveOwned(); saveBeans(); hudBeans();
    toast('You bought the ' + itemName(sh.o, sh.it) + '! It\'s yours to keep.', 'good');
    addLog('', 'You bought the ' + itemName(sh.o, sh.it) + ' for ' + sh.it.p + ' beans.', { sys: true });
    return true;
  }
  const gcall = (fn, ...a) => { if (!games || typeof games[fn] !== 'function') return undefined; try { return games[fn](...a); } catch (e) { warn('games.' + fn, e); return undefined; } };

  /* ================================ occupancy + movement ================================ */
  function seatUser(s, not) { for (const e of ents.values()) if (e !== not && (e.seat === s || (e.goal && e.goal.seat === s))) return e; return null; }
  function bedUser(b, not) { for (const e of ents.values()) if (e !== not && (e.bed === b || (e.goal && e.goal.bed === b) || e.bedClaim === b)) return e; return null; }
  function freeBed(e) {
    let best = null, bd = 1e9;
    for (const b of BEDS) { if (bedUser(b, e)) continue; const ap = approachOf(b); if (!ap) continue; const d = Math.hypot(ap[0] + 0.5 - e.x, ap[1] + 0.5 - e.y); if (d < bd) { bd = d; best = b; } }
    return best;
  }
  function startSlide(e, tx, ty, then) { e.slide = { fx: e.x, fy: e.y, tx, ty, t: 0, dur: SLIDE_T, then }; e.path = []; }
  function getUp(e, then) {
    const spot = e.seat || e.bed;
    if (!spot) { e.pose = 'stand'; if (then) then(); return; }
    const ap = approachOf(spot) || [Math.floor(e.x), Math.floor(e.y)];
    if (e === me && e.seat && e.seat.gameTable != null) gcall('stand');
    if (e.bed === spot && e.pose === 'sleep') { const p = bedPos(spot); e.x = p[0]; e.y = p[1]; }
    e.seat = null; e.bed = null; e.pose = 'stand';
    startSlide(e, ap[0] + 0.5, ap[1] + 0.5, then);
  }
  function routeTo(e, i, j, goal) {
    if (e === me && me.loggingOff && !(goal && goal.type === 'bed')) cancelLogoff();
    if (e.seat || e.bed || e.slide) {
      const spot = e.seat || e.bed;
      const from = spot ? approachOf(spot) : [Math.floor(e.slide ? e.slide.tx : e.x), Math.floor(e.slide ? e.slide.ty : e.y)];
      if (from && !findPath(from[0] + 0.5, from[1] + 0.5, i, j)) return false;
      if (spot) { e.goal = goal || null; getUp(e, () => { const g = e.goal; e.goal = null; route2(e, i, j, g); }); return true; }
      const prev = e.slide.then; e.goal = goal || null;
      e.slide.then = () => { if (prev) prev(); if (e.pose !== 'stand') return; const g = e.goal; e.goal = null; route2(e, i, j, g); };
      return true;
    }
    return route2(e, i, j, goal);
  }
  function route2(e, i, j, goal) {
    const p = findPath(e.x, e.y, i, j);
    if (!p) { e.goal = null; return false; }
    e.path = p; e.goal = goal || null;
    if (p.length === 1 && Math.hypot(p[0][0] - e.x, p[0][1] - e.y) < 0.02) { e.path = []; arrive(e); }
    return true;
  }
  function goSeat(e, s) {
    if (!s) return false;
    if (e.seat === s) return true;
    if (seatUser(s, e)) return false;
    const ap = approachOf(s); if (!ap) return false;
    return routeTo(e, ap[0], ap[1], { type: 'seat', seat: s });
  }
  function goBed(e, b) {
    if (!b || bedUser(b, e)) return false;
    const ap = approachOf(b); if (!ap) return false;
    return routeTo(e, ap[0], ap[1], { type: 'bed', bed: b });
  }
  function placeSeat(e, s) { e.seat = s; e.pose = 'sit'; e.x = e.tx = s.i + 0.5; e.y = e.ty = s.j + 0.5; e.since = clock; e.path = []; e.goal = null; }
  function placeBed(e, b) { e.bed = b; e.pose = 'sleep'; const p = bedPos(b); e.x = e.tx = p[0]; e.y = e.ty = p[1]; e.since = clock; e.path = []; e.goal = null; }
  function arrive(e) {
    const g = e.goal; e.goal = null;
    if (!g) return;
    if (g.type === 'seat') {
      const s = g.seat;
      if (seatUser(s, e)) { if (e === me) toast('Someone just took that seat.'); return; }
      e.seat = s; e.dir = SC.FACE[s.facing] != null ? SC.FACE[s.facing] : e.dir;
      startSlide(e, s.i + 0.5, s.j + 0.5, () => { if (e.seat !== s) return; e.pose = 'sit'; e.since = clock; onSat(e); });
    } else if (g.type === 'bed') {
      const b = g.bed;
      if (bedUser(b, e)) {                    // someone got there first (e.g. a classmate logging off at the same time): try the next bed
        const nb = freeBed(e);
        if (nb && goBed(e, nb)) return;
        if (e === me) { toast('Every bed is taken right now.'); if (me.loggingOff) cancelLogoff(); }
        return;
      }
      e.bed = b; const p = bedPos(b);
      startSlide(e, p[0], p[1], () => { if (e.bed !== b) return; e.pose = 'sleep'; e.since = clock; onSlept(e); });
    } else if (g.type === 'order') onOrderSpot(e);
    else if (g.type === 'cat' && e === me) petCat(g.cat, true);
    else if (g.type === 'inter' && e === me) {
      const it = g.item; e.dir = SC.dirFromWorld(it.i + 0.5 - e.x, it.j + 0.5 - e.y);
      if (it.kind === 'arcade') openArcade(it);
      else if (it.kind === 'vending') openVend();
      else if (it.kind === 'whiteboard') openBoard(it);
      else if (it.kind === 'alarm') pressAlarm();
      else if (modsFirst('interact', it)) { /* a feature module handled it */ }
      else toast(interLine(it));
    }
  }
  function interLine(it) {
    const lbl = cleanText(String(it.label || it.kind || 'that'), 40), k = String(it.kind || '');
    if (/arcade|cabinet/.test(k)) return 'You play a quick round on the ' + lbl.toLowerCase() + '.';
    if (/tv|console/.test(k)) return 'You flick through the games on the ' + lbl.toLowerCase() + '. Nobody has the second controller.';
    if (k === 'claw') return pick(['The claw grabs a plush croissant… and drops it. So close!', 'The claw wobbles over a plush cactus and comes up empty.', 'Almost had the little coffee-cup plush. Next time.']);
    if (k === 'foosball') return 'You spin the foosball rods. Grab a friend for a real match!';
    if (k === 'hockey') return 'The air hockey table hums. It needs a second player.';
    if (k === 'noticeboard') return 'Notice: ' + pick(NOTICES);
    if (k === 'gameshelf') return 'Chess and checkers sets live here. Sit at a table to play.';
    if (/shelf|book/.test(k)) return 'You browse the ' + lbl.toLowerCase() + '.';
    return lbl;
  }
  function stepWalker(e, dt) {
    e.moving = false;
    if (e.slide) {
      const s = e.slide; s.t += dt;
      const k = Math.min(1, s.t / s.dur), q = k * k * (3 - 2 * k);
      e.x = s.fx + (s.tx - s.fx) * q; e.y = s.fy + (s.ty - s.fy) * q;
      if (k >= 1) { e.slide = null; if (s.then) s.then(); }
      e.t += dt; return;
    }
    if (e.path.length) {
      let left = e.speed * dt;
      if (hopWait(e, e.path[0])) { e.t += dt; return; }
      while (left > 0 && e.path.length) {
        const p = e.path[0], dx = p[0] - e.x, dy = p[1] - e.y, d = Math.hypot(dx, dy);
        if (d > 2.5 && flAt(p[0], p[1]) !== floorOf(e)) break;
        if (d > 0.04) e.dir = SC.dirFromWorld(dx, dy);
        if (d <= left) { e.x = p[0]; e.y = p[1]; e.path.shift(); left -= d; } else { e.x += dx / d * left; e.y += dy / d * left; left = 0; }
      }
      e.moving = true;
      if (!e.path.length) arrive(e);
    }
    e.t += dt;
  }
  function stepPeer(e, dt) {
    if (e.pose !== 'stand') { e.moving = false; e.ppath = null; e.t += dt; return; }
    if (e.ppath && e.ppath.length) {        // they clicked somewhere: walk their route locally at walking speed
      let left = WALK_SPEED * dt; e.moving = true;
      if (hopWait(e, e.ppath[0])) { e.moving = false; e.t += dt; return; }
      while (left > 0 && e.ppath.length) {
        const p = e.ppath[0], dx = p[0] - e.x, dy = p[1] - e.y, d = Math.hypot(dx, dy);
        if (d > 2.5 && flAt(p[0], p[1]) !== floorOf(e)) break;
        if (d > 0.04) e.dir = SC.dirFromWorld(dx, dy);
        if (d <= left) { e.x = p[0]; e.y = p[1]; e.ppath.shift(); left -= d; } else { e.x += dx / d * left; e.y += dy / d * left; left = 0; }
      }
      e.t += dt; return;
    }
    const dx = e.tx - e.x, dy = e.ty - e.y, d = Math.hypot(dx, dy);
    if (d > 4) { if (flAt(e.tx, e.ty) !== floorOf(e)) e.hopT = clock; e.x = e.tx; e.y = e.ty; }
    else if (d > 0.02) {                    // keyboard walking: glide at a steady pace toward the latest spot
      const sp = Math.max(WALK_SPEED * 1.05, d * 3) * dt, k = Math.min(1, sp / d);
      e.x += dx * k; e.y += dy * k;
    }
    e.moving = d > 0.06;
    e.dir = e.moving ? SC.dirFromWorld(dx, dy) : e.pdir;
    e.t += dt;
  }

  /* ================================ chat + toasts ================================ */
  const logEl = $('log');
  function addLog(name, text, o) {
    o = o || {};
    const p = document.createElement('p');
    if (o.sys) { const em = document.createElement('em'); em.textContent = text; p.append(em); }
    else { const b = document.createElement('b'); b.textContent = name + ': '; p.append(b, document.createTextNode(text)); if (o.mine) p.className = 'mine'; }
    logEl.append(p);
    while (logEl.children.length > 120) logEl.firstChild.remove();
    logEl.scrollTop = 1e9;
    if (o.other && !o.sys) {
      if (mode === 'focus' && !peek) unread++;
      else if (isMobile() && activeTab !== 'chat') unread++;
      hudChat();
    }
  }
  function say(e, text) {
    text = cleanText(text, 120); if (!text) return;
    e.msg = text; e.msgT = clock;
    if (e === me) { me.msgMt = Date.now(); addLog(me.name, text, { mine: true }); pushPresence(true); }
    else if (e.kind === 'bot') addLog(e.name + ' (demo)', text, { other: true });
  }
  const toastsEl = $('toasts'); let keepToasts = false;
  function toast(text, kind) {
    const d = document.createElement('div'); d.className = 'toast' + (kind ? ' ' + kind : ''); d.textContent = String(text).slice(0, 160);
    toastsEl.append(d); while (toastsEl.children.length > 3) toastsEl.firstChild.remove();
    if (!keepToasts) setTimeout(() => d.remove(), kind === 'rank' ? 5200 : 3600);
  }

  /* ================================ barista ================================ */
  const bar = { e: null, queue: [], cur: null, phase: 'idle', timer: 0, idleT: 0, waiting: new Map(), greeted: false };
  const BARISTA_LOOK = { body: 'f', skin: '#c38a63', hair: 'bun', hairC: '#3d281b', top: 'shirt', topC: '#f0ece4', bottom: 'pants', botC: '#26262b', shoes: '#2c2928', acc: 'none', accC: '#2f3138' };
  function setupBarista() {
    if (!BAR) return;
    const e = mkEnt('staff', 'staff', 'Rosa', lookOf(BARISTA_LOOK), BAR.home[0], BAR.home[1]);
    e.speed = 2.0; e.dir = 0; bar.e = e;
  }
  const atPt = (e, p) => Math.hypot(e.x - p[0], e.y - p[1]) < 0.06;
  const moveStraight = (e, p) => { e.path = [[p[0], p[1]]]; };
  const nearOrderSpot = (e) => BAR && e.pose === 'stand' && !e.slide && Math.hypot(e.x - (BAR.orderSpot[0] + 0.5), e.y - (BAR.orderSpot[1] + 0.5)) < 0.8;
  function enqueueOrder(cust, item, visualOnly, forE) {
    if (!bar.e) return;
    const busy = bar.cur || bar.queue.length;
    bar.queue.push({ cid: cust.id, name: cust.name, item: item.id, label: item.n, visual: !!visualOnly, forId: forE ? forE.id : null, forName: forE ? forE.name : '' });
    say(bar.e, busy ? 'Got it! You\'re next in line.' : 'Coming right up!');
  }
  function stepBarista(dt) {
    const e = bar.e; if (!e || !BAR) return;
    stepWalker(e, dt);
    if (e.path.length) return;
    if (bar.phase === 'idle') {
      if (bar.queue.length) { bar.cur = bar.queue.shift(); bar.phase = 'toMachine'; moveStraight(e, BAR.machine); return; }
      const waiting = [...ents.values()].some((c) => c !== e && c.kind !== 'staff' && nearOrderSpot(c));
      if (waiting) { bar.idleT = 0; if (!atPt(e, BAR.till)) moveStraight(e, BAR.till); else e.dir = SC.dirFromWorld(BAR.orderSpot[0] + 0.5 - e.x, BAR.orderSpot[1] + 0.5 - e.y); return; }
      bar.idleT += dt;
      if (bar.idleT > 4 && !atPt(e, BAR.home)) moveStraight(e, BAR.home); else if (atPt(e, BAR.home)) e.dir = 0;
    } else if (bar.phase === 'toMachine') {
      bar.phase = 'brew'; bar.timer = BREW_TIME;
      e.dir = 4;                                         // back to the room, working the machine
    } else if (bar.phase === 'brew') {
      bar.timer -= dt;
      if (bar.timer <= 0) { bar.phase = 'toServe'; moveStraight(e, BAR.till); }
    } else if (bar.phase === 'toServe') {
      const o = bar.cur; bar.cur = null; bar.phase = 'idle'; bar.idleT = 0;
      e.dir = SC.dirFromWorld(BAR.orderSpot[0] + 0.5 - e.x, BAR.orderSpot[1] + 0.5 - e.y);
      if (o) serve(o);
    }
  }
  function serve(o) {
    if (o.forId && !o.visual) {
      say(bar.e, o.label + ' for ' + o.forName + ', from ' + o.name + '!');
      const c = ents.get(o.cid); if (c) c.ordering = false;
      if (c === me) { pushPresence(true); sendGift(o.forId, o.item, portions(o.item), true); }
      return;
    }
    say(bar.e, o.label + ' for ' + o.name + '!');
    if (o.visual) return;
    const c = ents.get(o.cid);
    if (!c) return;
    if (nearOrderSpot(c)) give(c, o);
    else { bar.waiting.set(o.cid, o); if (c === me) { toast('Your ' + o.label.toLowerCase() + ' is waiting on the counter.'); addLog('', 'Your ' + o.label.toLowerCase() + ' is ready on the counter. Walk back to the till to grab it.', { sys: true }); } }
  }
  function give(c, o) {
    const it = MENU_BY_ID.get(o.item); if (!it) return;
    c.ordering = false;
    c[slotFor(it.id)] = newItem(c, it.id);
    if (c === me) { toast(it.food ? 'Enjoy your ' + it.n.toLowerCase() + '!' : 'Here\'s your ' + it.n.toLowerCase() + '. Enjoy!', 'good'); pushPresence(true); }
    if (c.kind === 'bot') c.brain = 1 + Math.random() * 2;
  }
  function checkCounter() {
    for (const [cid, o] of bar.waiting) {
      const c = ents.get(cid);
      if (!c) { bar.waiting.delete(cid); continue; }
      if (nearOrderSpot(c)) { bar.waiting.delete(cid); give(c, o); }
    }
  }
  function goOrder(e) {
    if (!BAR) { if (e === me) toast('The barista is on a break.'); return false; }
    const os = BAR.orderSpot;
    if (e === me && nearOrderSpot(e)) { onOrderSpot(e); return true; }
    const ok = routeTo(e, os[0], os[1], { type: 'order' });
    if (!ok && e === me) toast('Can\'t reach the counter from here.');
    return ok;
  }
  function onOrderSpot(e) {
    if (e === me) {
      if (bar.waiting.has(me.id)) return;               // checkCounter hands it over
      if (me.ordering) { toast('Your order is on its way.'); return; }
      openMenu();
      if (bar.e && bar.phase === 'idle' && !bar.queue.length) say(bar.e, 'Hi ' + me.name + '! What can I get you?');
    } else if (e.kind === 'bot') {
      const it = pick(MENU.filter((m) => !m.food || Math.random() < 0.3));
      e.ordering = it.id; say(e, pick(['one ' + it.n.toLowerCase() + ' please', 'could I get ' + (/^[aeiou]/i.test(it.n) ? 'an ' : 'a ') + it.n.toLowerCase() + '?', it.n.toLowerCase() + ' please!']));
      enqueueOrder(e, it);
    }
  }

  /* ================================ demo bots ================================ */
  const BOT_DEFS = [
    { name: 'Maya', role: 'library', mode: 'focus', fm: 1620, look: { body: 'f', skin: '#a76e49', hair: 'curly', hairC: '#221a16', top: 'sweater', topC: '#c69f45', bottom: 'pants', botC: '#28314b', shoes: '#2c2928', acc: 'headphones', accC: '#2f3138', hat: 'catears', tag: 'mint' } },
    { name: 'Jonah', role: 'cafe', mode: 'chill', fm: 240, hold: 'latte', look: { body: 'm', skin: '#f2d6c2', hair: 'short', hairC: '#7b4b2b', top: 'hoodie', topC: '#3e5b47', bottom: 'pants', botC: '#26262b', shoes: '#e9e5dc', acc: 'glasses', accC: '#2f3138', hat: 'sprout' } },
    { name: 'Ines', role: 'social', mode: 'chill', fm: 70, look: { body: 'f', skin: '#e8c1a0', hair: 'pony', hairC: '#8f4026', top: 'tee', topC: '#f0ece4', bottom: 'skirt', botC: '#5f2b31', shoes: '#983e35', acc: 'none', accC: '#2f3138' } },
    { name: 'Theo', role: 'sleepy', mode: 'focus', fm: 410, look: { body: 'm', skin: '#6a4029', hair: 'buzz', hairC: '#221a16', top: 'jacket', topC: '#4f6d8d', bottom: 'pants', botC: '#a8956c', shoes: '#2c2928', acc: 'cap', accC: '#8c3232' } },
    { name: 'Sam', role: 'asleep', mode: 'chill', fm: 3120, look: { body: 'f', skin: '#d8a682', hair: 'long', hairC: '#3d281b', top: 'hoodie', topC: '#867aa0', bottom: 'pants', botC: '#5b4433', shoes: '#6b4a33', acc: 'none', accC: '#2f3138', hat: 'crown', tag: 'gold' } },
    { name: 'Priya', role: 'lounge', mode: 'chill', fm: 25, look: { body: 'f', skin: '#885437', hair: 'braids', hairC: '#221a16', top: 'shirt', topC: '#c78e90', bottom: 'longskirt', botC: '#555b3b', shoes: '#a37a52', acc: 'scarf', accC: '#c6a043', hat: 'flowers', tag: 'rose' } },
  ];
  const zid = (s) => zoneAt(s.i + 0.5, s.j + 0.5).id;
  function seatsFor(role) {
    const free = (s) => s.gameTable == null;
    let pool;
    if (role === 'library') pool = SEATS.filter((s) => free(s) && s.study && zid(s) === 'library');
    else if (role === 'lounge') pool = SEATS.filter((s) => free(s) && !s.study && /sofa|armchair|beanbag/.test(s.kind));
    else if (role === 'social') pool = SEATS.filter((s) => free(s) && (zid(s) === 'cafe' || /sofa|beanbag/.test(s.kind)));
    else pool = SEATS.filter((s) => free(s) && s.study && s.table && zid(s) === 'cafe');
    if (!pool.length) pool = SEATS.filter((s) => free(s) && s.study);
    if (!pool.length) pool = SEATS.filter(free);
    return pool;
  }
  function setupBots() {
    for (const d of BOT_DEFS) {
      const e = mkEnt('bot-' + d.name.toLowerCase(), 'bot', d.name, lookOf(d.look), SPAWN[0], SPAWN[1]);
      e.role = d.role; e.mode = d.mode; e.fm = d.fm;
      e.wk = Math.round(d.fm * 0.12 + 20 + Math.random() * 60); e.sk = Math.max(0, Math.round(d.fm / 300 + Math.random() * 3));
      if (d.hold) e.hold = { item: d.hold, until: clock + 300 };
      if (d.role === 'asleep') { const b = freeBed(e); if (b) placeBed(e, b); continue; }
      if (d.role === 'social') {
        if (BAR) { const os = BAR.orderSpot; e.x = os[0] + 0.5; e.y = os[1] + 2.5; if (!walk(os[0], os[1] + 2)) { e.x = os[0] + 0.5; e.y = os[1] + 0.5; } goOrder(e); }
        continue;
      }
      const pool = seatsFor(d.role).filter((s) => !seatUser(s, e));
      if (pool.length) placeSeat(e, d.role === 'library' ? pool[0] : pool[Math.floor(pool.length / 2) % pool.length]);
      else { const ap = SPAWN; e.x = ap[0]; e.y = ap[1]; }
      if (d.role === 'sleepy') e.logoffAt = 40 + Math.random() * 15;
      e.brain = 8 + Math.random() * 10;
    }
  }
  function wander(e) {
    const cx = Math.floor(e.x), cy = Math.floor(e.y);
    for (let n = 0; n < 30; n++) {
      const i = cx + Math.floor(Math.random() * 13) - 6, j = cy + Math.floor(Math.random() * 13) - 6;
      if (walk(i, j) && !seatAtTile.has(tk(i, j)) && !portalAt.has(tk(i, j)) && route2(e, i, j, null)) return true;
    }
    return false;
  }
  function botThink(e, dt) {
    if (e.role === 'asleep' || e.slide || e.path.length || e.ordering) return;
    if (e.logoffAt && clock > e.logoffAt && e.pose !== 'sleep' && !(e.goal && e.goal.type === 'bed')) {
      e.logoffAt = 0; const b = freeBed(e);
      if (b) { say(e, 'gotta log off, night all!'); goBed(e, b); e.wakeAt = clock + 55 + Math.random() * 25; }
      return;
    }
    if (e.pose === 'sleep') {
      if (e.wakeAt && clock > e.wakeAt) { e.wakeAt = 0; e.logoffAt = clock + 120 + Math.random() * 90; say(e, 'morning! back to studying'); getUp(e); e.brain = 1.5; }
      return;
    }
    e.brain -= dt; if (e.brain > 0) return;
    const sitting = e.pose === 'sit';
    e.brain = sitting ? (e.role === 'library' ? 45 : 16) + Math.random() * 25 : 2 + Math.random() * 4;
    const r = Math.random();
    if (sitting) {
      if (r < (e.role === 'library' ? 0.9 : 0.68)) { if (e.mode !== 'focus' && Math.random() < 0.4) say(e, pick(BOT_LINES)); return; }
    }
    if (!e.hold && BAR && e.role !== 'library' && r < 0.82 && Math.random() < 0.45) { goOrder(e); return; }
    const pool = seatsFor(e.role).filter((s) => !seatUser(s, e) && s !== e.seat);
    if (pool.length && Math.random() < 0.75) { if (goSeat(e, pick(pool))) return; }
    if (e.pose === 'sit') getUp(e, () => wander(e)); else wander(e);
  }

  /* ================================ me ================================ */
  let draft = { name: '', look: null };
  function loadSaved() {                    // runs at boot, once SC.store has this player's data
    let saved = null; try { saved = JSON.parse(LS.get(K_CHAR) || 'null'); } catch (e) { saved = null; }
    draft.name = saved && typeof saved.name === 'string' ? cleanText(saved.name, 20) : '';
    try { const o = JSON.parse(LS.get(K_OWN) || '[]'); if (Array.isArray(o)) for (const k of o.slice(0, 200)) if (typeof k === 'string' && shopItemOf(k)) owned.add(k); } catch (e) { /* */ }
    draft.look = saved && saved.look ? wearable(lookOf(saved.look), null).look : randLook();
    try { const f = JSON.parse(LS.get(K_FOCUS) || 'null'); if (f && isFinite(+f.sec)) focusSec = clamp(+f.sec, 0, 1e8); } catch (e) { /* */ }
    try { const p = JSON.parse(LS.get(K_PREF) || 'null'); if (p && p.pomo) pomo.on = true; if (p && p.rain === false) rainSnd = false; } catch (e) { /* */ }
    try { const w = JSON.parse(LS.get(K_WEEK) || 'null'); if (w && typeof w.wk === 'string') { weekId = w.wk.slice(0, 10); weekSec = clamp(+w.s || 0, 0, 7 * 86400); } } catch (e) { /* */ }
    try { const k = JSON.parse(LS.get(K_STREAK) || 'null'); if (k) { streak.n = clamp(Math.floor(+k.n || 0), 0, 9999); streak.last = String(k.last || '').slice(0, 10); streak.day = String(k.day || '').slice(0, 10); streak.daySec = clamp(+k.ds || 0, 0, 86400); } } catch (e) { /* */ }
    lastRank = rankOf(focusSec / 60);
    beanM = Math.floor(focusSec / 60);
    try { const b = JSON.parse(LS.get(K_BEANS) || 'null'); if (b && isFinite(+b.b) && isFinite(+b.m)) { beans = clamp(Math.floor(+b.b), 0, 1e7); beanM = Math.min(beanM, clamp(Math.floor(+b.m), 0, 1e7)); } } catch (e) { /* */ }
  }
  const saveBeans = () => LS.set(K_BEANS, JSON.stringify({ b: beans, m: beanM }));
  const saveCal = () => { LS.set(K_WEEK, JSON.stringify({ wk: weekId, s: Math.floor(weekSec) })); LS.set(K_STREAK, JSON.stringify({ n: streak.n, last: streak.last, day: streak.day, ds: Math.floor(streak.daySec) })); };
  const saveFocus = () => { LS.set(K_FOCUS, JSON.stringify({ sec: Math.floor(focusSec) })); saveBeans(); saveCal(); };
  const curStreak = () => (streak.last && (streak.last === todayId() || streak.last === dayBefore(todayId())) ? streak.n : 0);
  function rollCal(quiet) {                 // a new week resets the weekly board; a new day restarts today's minutes
    const w = weekOf(new Date()), t = todayId();
    let changed = false;
    if (w !== weekId) { const had = weekSec >= 60 && weekId; weekId = w; weekSec = 0; changed = true; if (had && !quiet) toast('New week! The weekly focus board has reset.', 'rank'); }
    if (streak.day !== t) { streak.day = t; streak.daySec = 0; changed = true; }
    if (changed) { saveCal(); rankKey = ''; whoKey = ''; }
  }
  function enter(name) {
    name = cleanText(name != null ? name : $('nm').value, 20) || 'Student';
    const w = wearable(lookOf(draft.look), Object.assign({}, me ? me.look : {}, shopFallback));
    if (w.tried.length) toast((w.tried.length === 1 ? 'The ' + w.tried[0] + ' was' : 'The ' + w.tried.join(' and ') + ' were') + ' only a try-on. Buy ' + (w.tried.length === 1 ? 'it' : 'them') + ' in the bean shop to wear ' + (w.tried.length === 1 ? 'it' : 'them') + '.');
    draft.name = name; draft.look = w.look;
    LS.set(K_CHAR, JSON.stringify({ name, look: draft.look }));
    if (!me) {
      me = mkEnt('me', 'me', name, draft.look, SPAWN[0], SPAWN[1]);
      me.mode = mode; me.fm = Math.floor(focusSec / 60);
      rollCal(true); me.wk = Math.floor(weekSec / 60); me.sk = curStreak();
      const [cx, cy] = SC.iso(me.x, me.y, 24); camX = cx; camY = cy;
      addLog('', 'You walked into the cafe. Pick a seat, order a coffee, get studying.', { sys: true });
      mods('enter', me);
    } else { me.name = name; me.look = draft.look; }
    $('create').hidden = true;
    lastSent = ''; pushPresence(true); hudAll();
  }
  function onSat(e) {
    if (e !== me) return;
    const s = e.seat;
    if (s.gameTable != null) {
      const t = gtById.get(String(s.gameTable));
      const idx = t ? t.seats.map(String).indexOf(String(s.id)) : -1;
      if (t && idx >= 0) gcall('sit', t.id, idx);
      if (mode === 'focus') toast('Switch to Chill mode to play.');
    } else if (s.study) {
      if (mode !== 'focus') toast('Switch to Focus mode to count study time.');
      else if (grace > 0 && sessionSec >= 1) toast('Welcome back! Your focus session picks up at ' + fmtClock(sessionSec) + '.', 'good');
      else toast('Focus timer started. Good luck!');
    }
    pushPresence(true);
  }
  function onSlept(e) {
    if (e === me) { if (me.loggingOff) { me.loggingOff = false; showSlept(true); } pushPresence(true); hudAll(); mods('slept', me); }
  }
  function logOff() {
    if (!me) return;
    if (me.pose === 'sleep') { showSlept(true); return; }
    closeMenu();
    const pb = modsFirst('pickBed', me), b = pb && !bedUser(pb, me) ? pb : freeBed(me);
    if (!b || !goBed(me, b)) { toast('No free bed right now.'); return; }
    me.loggingOff = true; say(me, 'logging off, good night!');
    const off = $('off'); off.disabled = true; off.textContent = 'Walking to bed…';
  }
  function cancelLogoff() { me.loggingOff = false; const off = $('off'); off.disabled = false; off.textContent = 'Log off'; }
  function showSlept(v) {
    sleptOpen = v; $('slept').hidden = !v; zmSlept();
    const off = $('off'); off.disabled = false; off.textContent = 'Log off';
    if (v) setTimeout(() => tryf('focus', () => $('wake').focus()), 0);
  }
  function wake() {
    showSlept(false);
    if (me && (me.pose === 'sleep' || me.bed)) { getUp(me); say(me, 'morning! back to work'); }
    if (me) mods('woke', me);
  }

  /* ================================ modes / focus / ranks ================================ */
  function setMode(m, quiet) {
    mode = m === 'focus' ? 'focus' : 'chill';
    if (me) me.mode = mode;
    $('mFocus').setAttribute('aria-pressed', String(mode === 'focus'));
    $('mChill').setAttribute('aria-pressed', String(mode === 'chill'));
    document.body.classList.toggle('focus', mode === 'focus');
    const resume = mode === 'focus' && grace > 0 && sessionSec >= 1;
    if (mode === 'chill') { unread = 0; peek = false; } else { peek = false; if (!resume) { sessionSec = 0; grace = 0; pomo.phase = 'focus'; pomo.t = 0; } }
    if (!quiet) toast(mode === 'focus' ? (resume ? 'Focus mode again. Sit at a study seat within ' + fmtClock(grace) + ' to keep your session.' : 'Focus mode: chat muted, no game invites. Sit at a study seat to start the timer.') : (sessionSec >= 1 ? 'Chill mode: chat and games are on. Your focus session stays paused for ' + Math.round(GRACE / 60) + ' minutes.' : 'Chill mode: chat and games are on.'));
    gcall('refresh'); hudChat(); hudTimer(); pushPresence(true); renderWho(true);
  }
  function focusTick(dt) {
    if (!me) return;
    const studying = me.pose === 'sit' && me.seat && me.seat.study && mode === 'focus' && !sleptOpen;
    const shared = modsFirst('focusTimer');   // a shared table timer (js/study.js) replaces the pomodoro; its breaks count like pomodoro breaks
    if (shared) { pomo.phase = 'focus'; pomo.t = 0; if (shared.phase === 'break' && mode === 'focus' && !sleptOpen) { grace = 0; return; } }
    // pomodoro breaks run whether you stay seated or stretch your legs
    if (pomo.on && pomo.phase === 'break' && mode === 'focus' && sessionSec >= 1 && !sleptOpen) {
      grace = 0; pomo.t += dt;
      if (pomo.t >= 300) { pomo.phase = 'focus'; pomo.t = 0; toast(studying ? 'Break\'s over. Back to it!' : 'Break\'s over. Get back to a study seat within ' + Math.round(GRACE / 60) + ' minutes to keep your session.', 'good'); }
      return;
    }
    if (!studying) {
      // stood up / switched mode: the session pauses, and only resets if you stay away past the grace window
      if (sessionSec >= 1) {
        if (!grace) { grace = GRACE; return; }
        grace -= dt;
        if (grace <= 0) {
          grace = 0; sessionSec = 0; pomo.phase = 'focus'; pomo.t = 0;
          if (mode === 'focus' && !sleptOpen) toast('You were away for ' + Math.round(GRACE / 60) + ' minutes, so your focus session reset.');
        }
      } else grace = 0;
      return;
    }
    grace = 0;
    sessionSec += dt; focusSec += dt; me.fm = Math.floor(focusSec / 60);
    calT += dt; if (calT > 5) { calT = 0; rollCal(false); }
    weekSec += dt; streak.daySec += dt; me.wk = Math.floor(weekSec / 60);
    if (streak.daySec >= STREAK_SEC && streak.last !== streak.day) {
      streak.n = streak.last === dayBefore(streak.day) ? streak.n + 1 : 1; streak.last = streak.day; me.sk = streak.n; saveCal(); rankKey = '';
      toast(streak.n > 1 ? 'Day ' + streak.n + ' of your focus streak! Come back tomorrow to keep it going.' : 'Streak started! Focus 10 minutes tomorrow to make it 2 days.', 'rank');
      addLog('', streak.n > 1 ? 'Focus streak: ' + streak.n + ' days in a row.' : 'You started a focus streak.', { sys: true });
    }
    if (me.fm > beanM) { beans += me.fm - beanM; beanM = me.fm; saveBeans(); hudBeans(); }
    if (pomo.on) { pomo.t += dt; if (pomo.t >= 1500) { pomo.phase = 'break'; pomo.t = 0; toast('Pomodoro done! Take a 5-minute break. You can get up.', 'good'); } }
    const r = rankOf(focusSec / 60);
    if (r > lastRank) { lastRank = r; toast('Rank up! You\'re now ' + RANKS[r].n + '.', 'rank'); addLog('', 'You reached the ' + RANKS[r].n + ' focus rank.', { sys: true }); hudRank(); }
    focusSaveT += dt; if (focusSaveT > 15) { focusSaveT = 0; saveFocus(); }
  }
  const fmtMin = (m) => { m = Math.floor(m); return m < 60 ? m + 'm' : Math.floor(m / 60) + 'h ' + (m % 60 ? (m % 60) + 'm' : ''); };
  const fmtClock = (s) => { s = Math.max(0, Math.floor(s)); const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, ss = s % 60; return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(ss).padStart(2, '0'); };

  /* ================================ networking ================================ */
  function routeSnap() {                    // while walking a clicked route, send the route once instead of a stream of positions
    if (!me.path.length || me.slide) { me.pwSnap = null; return null; }
    const end = me.path[me.path.length - 1], r2 = (v) => Math.round(v * 100) / 100;
    const s = me.pwSnap;
    if (!s || s.ex !== end[0] || s.ey !== end[1]) me.pwSnap = { ex: end[0], ey: end[1], v: [r2(me.x), r2(me.y)].concat(...me.path.slice(0, 24).map((q) => [r2(q[0]), r2(q[1])])) };
    return me.pwSnap.v;
  }
  function presencePayload() {
    if (!me) return null;
    const c = {
      v: 2, n: me.name, l: me.look, x: Math.round(me.x * 100) / 100, y: Math.round(me.y * 100) / 100,
      s: me.pose === 'sit' ? 'sit' : me.pose === 'sleep' ? 'sleep' : (me.moving || me.path.length) ? 'walk' : 'idle',
      seat: me.pose === 'sit' && me.seat ? me.seat.id : null, bed: me.pose === 'sleep' && me.bed ? me.bed.id : null,
      d: me.dir | 0, mode: mode === 'focus' ? 'f' : 'c', rank: rankOf(focusSec / 60), fm: Math.floor(focusSec / 60),
      m: me.msg || '', mt: me.msgMt || 0, hold: me.hold ? me.hold.item : '', o: me.ordering ? String(me.ordering) : '',
      sn: me.snack ? me.snack.item : '', ac: me.arcade || '',
      wk: Math.floor(weekSec / 60), wid: weekId, sk: curStreak(),
      pw: routeSnap(),
      bg: me.goal && me.goal.type === 'bed' && me.goal.bed ? me.goal.bed.id : null,     // the bed I'm walking to
    };
    if (c.pw) { c.x = c.pw[0]; c.y = c.pw[1]; } else delete c.pw;
    if (me.sip && clock < me.sip.until) c.sp = me.sip.slot === 'hold' ? 1 : 2;
    if (me.rx && clock - me.rx.t < RX_TIME) c.rx = [me.rx.id, me.rxTs];
    if (gift.out.length) c.gf = gift.out.slice(0, 4).map((o) => [o.to, o.g, o.it, o.left]);
    if (wb.e || wb.next > 1) c.wb = wbPresence();
    if (zmOn()) c.zm = zm.start;
    if (zm.kill) c.zk = zm.kill;             // once you've drawn, keep sending it so undo and clears reach everyone
    mods('presence', c);
    if (gift.acks.size) c.ga = [...gift.acks.values()].slice(-8).map((a) => [a[0], a[1]]);
    if (dm.ok) {
      c.pk = dm.pk;
      if (dm.out.length) c.pm = dm.out.map((o) => [o.to, o.i, o.v, o.c]);
      const acks = [...dm.acks].filter(([pid]) => ents.has(pid)).slice(-8);
      if (acks.length) c.pa = acks;
    }
    const out = { cafe: c, g: gcall('myPresence') || null };
    const bytes = (o) => tryf('bytes', () => unescape(encodeURIComponent(JSON.stringify(o))).length, 9999);
    while (c.wb && c.wb[3].length && bytes(out) > 3900) { c.wb[3].shift(); c.wb[2] = c.wb[3].length ? c.wb[3][0][0] : wb.next; wb.lo = c.wb[2]; }
    while (c.pm && c.pm.length > 1 && bytes(out) > 3900) c.pm.shift();
    if (bytes(out) > 3900) c.m = '';
    if (bytes(out) > 3900) out.g = null;
    if (bytes(out) > 3900) { delete c.pm; delete c.pa; }
    return out;
  }
  function pushPresence(force) {
    if (!room || !me || typeof room.presence !== 'function') return;
    const t = (typeof performance !== 'undefined' ? performance.now() : Date.now());
    if (!force && t - lastPushT < 100) return;
    const p = presencePayload(), s = JSON.stringify(p);
    if (s === lastSent) return;
    lastSent = s; lastPushT = t;
    try { const r = room.presence(p); if (r && r.catch) r.catch(() => {}); } catch (e) { warn('room.presence', e); }
  }
  const humans = () => { let n = 0; for (const e of ents.values()) if (e.kind === 'peer') n++; return n + (me ? 1 : 0); };
  function yieldSpot(spot, owner, isBed) {
    const u = isBed ? bedUser(spot, owner) : seatUser(spot, owner);
    if (!u || u === owner) return;
    if (u.kind === 'bot') { u.goal = null; getUp(u); u.brain = 1; }
    else if (u.kind === 'ghost' && isBed) { getUp(u, () => { const b = freeBed(u); if (b) goBed(u, b); }); }
  }
  function applyPeer(p) {
    const pid = String(p.peer == null ? '' : p.peer).slice(0, 80);
    if (!pid || pid === myPeer || pid === 'me' || pid === 'staff' || pid.startsWith('bot-') || pid.startsWith('ghost-')) return;
    const pres = p.presence && typeof p.presence === 'object' ? p.presence : {};
    const d = pres.cafe && typeof pres.cafe === 'object' ? pres.cafe : null;
    if (!d) { gcall('ingest', pid, pres.g && typeof pres.g === 'object' ? pres.g : null); return; }
    const name = cleanText(d.n, 20) || 'Classmate';
    let e = ents.get(pid);
    const x = clamp(num(d.x, SPAWN[0]), 0, MW), y = clamp(num(d.y, SPAWN[1]), 0, MH);
    if (!e) {
      for (const [gid, ge] of ents) if (ge.kind === 'ghost' && ge.name === name) ents.delete(gid);
      e = mkEnt(pid, 'peer', name, lookOf(d.l), x, y);
      addLog('', name + ' came into the cafe', { sys: true });
      if (humans() >= 5) dismissBots();
    }
    e.name = name; e.look = lookOf(d.l); e.tx = x; e.ty = y;
    if (Array.isArray(d.pw) && d.pw.length >= 4 && d.pw.length <= 52 && d.pw.every((v) => typeof v === 'number' && isFinite(v))) {
      const key = d.pw.join(',');
      if (key !== e.pwKey) {
        e.pwKey = key;
        const pts = []; for (let k = 2; k + 1 < d.pw.length; k += 2) pts.push([clamp(d.pw[k], 0, MW), clamp(d.pw[k + 1], 0, MH)]);
        if (Math.hypot(e.x - x, e.y - y) > 3) { e.x = x; e.y = y; }          // too far off: start from where they started
        e.ppath = pts;
      }
      const last = e.ppath && e.ppath.length ? e.ppath[e.ppath.length - 1] : null;
      if (last) { e.tx = last[0]; e.ty = last[1]; }
    } else { e.ppath = null; e.pwKey = ''; }
    e.mode = d.mode === 'f' ? 'focus' : 'chill';
    e.fm = clamp(Math.floor(num(d.fm, 0)), 0, 1e7);
    e.wk = d.wid === weekId ? clamp(Math.floor(num(d.wk, 0)), 0, 10080) : 0;
    e.sk = clamp(Math.floor(num(d.sk, 0)), 0, 9999);
    e.pdir = isInt(d.d) ? clamp(d.d, 0, 7) : e.pdir;
    const st = ['idle', 'walk', 'sit', 'sleep'].includes(d.s) ? d.s : 'idle';
    const seat = st === 'sit' && d.seat != null ? seatById.get(String(d.seat).slice(0, 60)) || null : null;
    const bed = st === 'sleep' && d.bed != null ? bedById.get(String(d.bed).slice(0, 60)) || null : null;
    if (seat && seat !== e.seat) yieldSpot(seat, e, false);
    if (bed && bed !== e.bed) yieldSpot(bed, e, true);
    e.seat = seat; e.bed = bed;
    e.bedClaim = !bed && d.bg != null ? bedById.get(String(d.bg).slice(0, 60)) || null : null;
    e.pose = seat ? 'sit' : bed ? 'sleep' : 'stand';
    if (seat) { e.x = e.tx = seat.i + 0.5; e.y = e.ty = seat.j + 0.5; e.dir = SC.FACE[seat.facing] || 0; }
    else if (bed) { const bp = bedPos(bed); e.x = e.tx = bp[0]; e.y = e.ty = bp[1]; }
    const h = typeof d.hold === 'string' ? MENU_BY_ID.get(d.hold) : null;
    e.hold = h && !h.food ? { item: h.id, until: Infinity } : null;
    e.snack = typeof d.sn === 'string' && SNACK_COL[d.sn] ? { item: d.sn, until: Infinity } : null;
    e.arcade = typeof d.ac === 'string' && ARC_NAME[d.ac] ? d.ac : null;
    if (d.sp === 1 || d.sp === 2) e.sip = { slot: d.sp === 1 ? 'hold' : 'snack', until: clock + 1.4 };
    if (Array.isArray(d.rx) && REACT_BY_ID.has(d.rx[0]) && isFinite(+d.rx[1]) && +d.rx[1] !== e.rxTs) { e.rxTs = +d.rx[1]; if (e.seenFirst) e.rx = { id: d.rx[0], t: clock }; }
    if (Array.isArray(d.gf)) tryf('gift.in', () => giftIngest(e, d.gf));
    if (Array.isArray(d.ga)) tryf('gift.acks', () => giftAcks(e, d.ga));
    if (Array.isArray(d.wb)) tryf('wb.in', () => wbIngest(e, d.wb));
    if (d.zm != null || d.zk != null) tryf('zm.in', () => zmIngest(e, d));
    e.pk = typeof d.pk === 'string' && /^[A-Za-z0-9+/=]{40,120}$/.test(d.pk) ? d.pk : '';
    if (e.pk && Array.isArray(d.pm)) tryf('dm.ingest', () => dmIngest(e, d.pm));
    if (Array.isArray(d.pa)) tryf('dm.acks', () => dmAcks(e, d.pa));
    const o = typeof d.o === 'string' ? MENU_BY_ID.get(d.o) : null;
    if (o && e.ordering !== o.id) { e.ordering = o.id; if (e.seenFirst) enqueueOrder(e, o, true); }
    else if (!o) e.ordering = false;
    const gp = pres.g && typeof pres.g === 'object' ? pres.g : null;
    e.game = gp && (gp.k === 'chess' || gp.k === 'checkers') ? { k: gp.k, playing: Array.isArray(gp.p) && !!gp.p[0] && !!gp.p[1] && !gp.r } : null;
    if (typeof d.m === 'string' && d.m && d.mt !== e.lastMt) {
      e.lastMt = d.mt;
      if (e.seenFirst) { const m = cleanText(d.m, 120); if (m) { e.msg = m; e.msgT = clock; addLog(name, m, { other: true }); } }
    }
    mods('peer', e, d, pres);
    e.seenFirst = true;
    gcall('ingest', pid, gp);
  }
  function peerLeft(pidRaw) {
    const pid = String(pidRaw == null ? '' : pidRaw).slice(0, 80);
    gcall('ingest', pid, null);
    const e = ents.get(pid); if (!e || e.kind !== 'peer') return;
    ents.delete(pid);
    const g = mkEnt('ghost-' + pid, 'ghost', e.name, e.look, e.x, e.y);
    g.mode = e.mode; g.fm = e.fm;
    if (e.pose === 'sleep' && e.bed && !bedUser(e.bed, g)) placeBed(g, e.bed);
    else {
      if (e.seat) { const ap = approachOf(e.seat); if (ap) { g.x = ap[0] + 0.5; g.y = ap[1] + 0.5; } }
      else { g.x = Math.floor(e.tx) + 0.5; g.y = Math.floor(e.ty) + 0.5; }
      if (!walk(Math.floor(g.x), Math.floor(g.y))) { g.x = SPAWN[0]; g.y = SPAWN[1]; }
      const b = freeBed(g); if (b) goBed(g, b);
    }
    mods('peerLeft', e, g);
    addLog('', e.name + ' logged off and is heading to bed', { sys: true });
    dm.out = dm.out.filter((o) => o.to !== pid);
    for (const o of gift.out.filter((q) => q.to === pid)) giftBack(o, e.name + ' left before getting it.');
    if (dm.convs.has(pid)) { dm.convs.get(pid).gone = true; dmRender(); }
    if (cardFor === pid) closeCard();
  }
  function dismissBots() {
    for (const [id, e] of ents) if (e.kind === 'bot') ents.delete(id);
    bar.queue = bar.queue.filter((o) => ents.has(o.cid));
  }
  function onPeers(ch) {
    let joined = [], left = [];
    if (Array.isArray(ch)) {                                 // full list form
      joined = ch; const ids = new Set(ch.map((p) => String(p && p.peer)));
      for (const e of ents.values()) if (e.kind === 'peer' && !ids.has(e.id)) left.push(e.id);
    } else if (ch && typeof ch === 'object') {
      const arr = (a) => (a && typeof a.length === 'number' ? Array.from(a) : []);
      joined = arr(ch.joined).concat(arr(ch.updated));
      left = (ch.left && typeof ch.left.length === 'number' ? Array.from(ch.left) : []).filter((p) => p && !p.sameTab).map((p) => p.peer);
    }
    for (const p of joined) {
      if (!p || typeof p !== 'object') continue;
      if (p.sameTab) { const id = String(p.peer == null ? '' : p.peer).slice(0, 80); if (id && id !== myPeer) { myPeer = id; lastSent = ''; } continue; }
      if (p.kind && p.kind !== 'viewer') continue;
      tryf('applyPeer', () => applyPeer(p));
    }
    for (const id of left) tryf('peerLeft', () => peerLeft(id));
    hudNet(); renderWho();
  }
  function setNet(s) { connected = s === 'live'; hudNet(s); }
  async function connect() {
    try {
      if (!(window.claude && typeof window.claude.use === 'function')) return;
      const r = await window.claude.use('room'); if (!r) return;
      room = r; setNet('wait');
      if (typeof r.onConnection === 'function') r.onConnection((ok) => { setNet(ok ? 'live' : 'wait'); if (ok) { lastSent = ''; pushPresence(true); } }, () => { room = null; setNet('solo'); });
      else setNet('live');
      if (typeof r.onPeers === 'function') r.onPeers((ch) => onPeers(ch), () => {});
      if (typeof r.peers === 'function') { const ps = await r.peers(); if (ps && typeof ps.length === 'number' && ps.length) onPeers({ joined: Array.from(ps), updated: [], left: [] }); }
      lastSent = ''; pushPresence(true);
    } catch (e) { warn('room', e); }
  }

  /* ================================ games ================================ */
  function setupGames() {
    if (!SC.games || typeof SC.games.create !== 'function') return;
    games = tryf('games.create', () => SC.games.create({
      me: () => myPeer,
      nameOf: (id) => { id = String(id); const e = id === myPeer ? me : ents.get(id); return e ? e.name : null; },
      canPlay: () => mode !== 'focus',
      onChange: () => pushPresence(true),
      toast: (t) => toast(t),
      panel: $('gamePanel'),
      onLeave: () => { if (me && me.seat && me.seat.gameTable != null) getUp(me); else gcall('stand'); },
      onPanel: (v) => { document.body.classList.toggle('game-open', !!v); if (v) closeMenu(); },
    }), null);
  }
  function gameOf(e) {
    if (e === me) {
      const st = gcall('status');
      if (st && st.kind && (st.phase === 'playing' || st.phase === 'waiting' || st.phase === 'ended')) return { k: st.kind, playing: st.phase === 'playing', waiting: st.phase === 'waiting' };
      return null;
    }
    return e.game;
  }
  function statusOf(e) {
    if (e.pose === 'sleep') return ['Asleep', 'sleep'];
    if (e.kind === 'ghost') return ['Heading to bed', 'sleep'];
    if (e.arcade && ARC_NAME[e.arcade]) return ['Playing ' + ARC_NAME[e.arcade], 'play'];
    const gm = gameOf(e);
    if (gm) return [gm.playing ? 'Playing ' + gm.k : 'Waiting for ' + gm.k, 'play'];
    if (e.ordering || (e.goal && e.goal.type === 'order') || (e === me && !$('order').hidden)) return ['Ordering', 'order'];
    if (e.pose === 'sit' && e.seat) return e.seat.study ? ['Studying', 'study'] : ['Chilling', 'chill'];
    return ['Chilling', 'chill'];
  }

  /* ================================ rendering ================================ */
  const cv = $('g'), ctx = cv.getContext('2d');
  const buf = document.createElement('canvas'), bctx = buf.getContext('2d');
  let dpr = 1, cw = 0, chh = 0, zoom = 2, dS = 2, bufW = 1, bufH = 1, x0 = 0, y0 = 0, camX = 0, camY = 0, freeC = [0, 0], camFloor = 0;
  let hover = null;
  const isMobile = () => cw <= 760;
  function resize() {
    dpr = window.devicePixelRatio || 1; cw = window.innerWidth; chh = window.innerHeight;
    cv.width = Math.max(1, Math.round(cw * dpr)); cv.height = Math.max(1, Math.round(chh * dpr));
    computeScale(); layoutFree();
  }
  function computeScale() {
    dS = Math.max(1, Math.round(zoom * dpr));
    bufW = Math.ceil(cv.width / dS) + 1; bufH = Math.ceil(cv.height / dS) + 1;
    if (buf.width !== bufW || buf.height !== bufH) { buf.width = bufW; buf.height = bufH; }
    bctx.imageSmoothingEnabled = false;
  }
  function layoutFree() {
    if (!isMobile()) { freeC = [Math.max(160, (cw - 320) / 2), chh / 2 + 24]; return; }
    const side = $('side'); const sh = side ? side.offsetHeight : 0;
    freeC = [cw / 2, Math.max(100, (chh - sh) / 2 + 30)];
  }
  function setZoom(z) { zoom = clamp(Math.round(z), 1, 4); computeScale(); }

  function buildState() {
    const sitters = new Map(), sleepers = new Map();
    for (const e of ents.values()) {
      const sipping = e.sip && clock < e.sip.until ? e.sip.slot : '';
      if (e.pose === 'sit' && e.seat) sitters.set(e.seat.id, { studying: !!e.seat.study, item: e.hold && e.seat.table && sipping !== 'hold' ? 'cup' : null, snack: e.snack && e.seat.table && sipping !== 'snack' ? e.snack.item : null });
      if (e.pose === 'sleep' && e.bed) sleepers.set(e.bed.id, { look: e.look });
    }
    const gk = gcall('tableKinds');
    const state = { viewer: me ? { x: me.x, y: me.y } : null, sitters, sleepers, games: gk instanceof Map ? gk : new Map(), board: wb.tex };
    mods('worldState', state);
    return state;
  }
  function fallbackPerson(c, px, py, e, sit) {
    const L = e.look || {}, P = SC.px, top = sit ? py - 12 - 30 : py - 46;
    P.rect(c, px - 5, top + 12, 10, sit ? 16 : 20, L.topC || '#c66'); P.rect(c, px - 4, top, 8, 10, L.skin || '#e8c1a0'); P.rect(c, px - 4, top, 8, 3, L.hairC || '#3d281b');
    if (!sit) P.rect(c, px - 4, top + 32, 8, 14, L.botC || '#334');
  }
  function busySeats() {                   // seats people sit on or are walking to: cats leave those
    const s = new Set();
    for (const e of ents.values()) { if (e.seat) s.add(String(e.seat.id)); if (e.goal && e.goal.type === 'seat' && e.goal.seat) s.add(String(e.goal.seat.id)); }
    return s;
  }
  function charDrawables(list, state) {
    mods('drawables', list, state);
    const vf = viewFloor();
    if (SC.pets && vf === 0) tryf('pets.draw', () => SC.pets.drawables(list));
    if (vf === 0) tryf('zm.draw', () => zmDrawables(list));
    const hasChars = SC.chars && typeof SC.chars.drawCharacter === 'function';
    for (const e of ents.values()) {
      if (floorOf(e) !== vf) continue;
      if (e.pose === 'sleep') { if (!world()) list.push({ d: e.x + e.y, layer: 1, draw: (c) => { const [px, py] = SC.iso(e.x, e.y); if (SC.chars && SC.chars.drawLying) SC.chars.drawLying(c, e.look, px, py, { dir: e.bed && e.bed.dir === 'E' ? 'E' : 'S', z: SC.Z.bed, t: e.t }); } }); continue; }
      const sit = e.pose === 'sit' && e.seat;
      const seat = e.seat;
      let px, py, d, dir = e.dir;
      if (sit) { [px, py] = SC.iso(seat.i + 0.5, seat.j + 0.5); d = seat.i + seat.j + 1; dir = SC.FACE[seat.facing] != null ? SC.FACE[seat.facing] : e.dir; }
      else { [px, py] = SC.iso(e.x, e.y); d = e.x + e.y; }
      let holding = null, snackC = null;
      if (e.hold && !(sit && seat.table)) holding = 'cup';
      if (e.snack && !(sit && seat.table) && !(holding && sit)) { holding = 'snack'; snackC = SNACK_COL[e.snack.item] || '#e0b04a'; }
      if (e.kind === 'staff' && bar.phase === 'toServe') holding = 'cup';
      if (e.sip && clock < e.sip.until) {
        if (e.sip.slot === 'hold' && e.hold) holding = 'sip';
        else if (e.sip.slot === 'snack' && e.snack) { holding = 'bite'; snackC = SNACK_COL[e.snack.item] || '#e0b04a'; }
      }
      const o = { pose: sit ? 'sit' : 'stand', dir, moving: !sit && e.moving, t: e.t, seatZ: sit ? num(seat.seatZ, SC.Z.seat) : 0, holding, snackC, alpha: (e.kind === 'ghost' ? 0.82 : 1) * hopAlpha(e) };
      list.push({ d, layer: 1, draw: (c) => { if (hasChars) SC.chars.drawCharacter(c, e.look, px, py, o); else fallbackPerson(c, px, py, e, sit); } });
    }
    if (BAR && BAR.counter && bar.waiting.size) {
      const ci = BAR.counter.i, cj = BAR.counter.j; let k = 0;
      for (const o of bar.waiting.values()) {
        const kk = k++;
        list.push({ d: ci + cj + 1, layer: 3, draw: (c) => { const [x, y] = SC.iso(ci + 0.28 + kk * 0.18, cj + 0.62 - kk * 0.05, SC.Z.counter); drawCupPx(c, x, y, o.item); } });
      }
    }
  }
  function drawCupPx(c, x, y, item) {
    const P = SC.px, iced = item === 'iced';
    P.rect(c, x - 3, y - 7, 6, 7, '#3b2417');
    P.rect(c, x - 2, y - 6, 4, 6, iced ? '#cfe3ea' : '#fbf6ec');
    P.rect(c, x - 2, y - 6, 4, 1, iced ? '#8a5a36' : '#f2e2c4');
    P.rect(c, x - 2, y - 4, 4, 2, iced ? '#8a5a36' : '#e8643c');
    if (iced) P.rect(c, x + 1, y - 9, 1, 3, '#e8643c'); else { P.rect(c, x - 1, y - 9, 1, 2, 'rgba(240,230,220,.55)'); }
  }
  function drawFloorMarks() {
    const P = SC.px;
    if (hover && !sleptOpen) {
      const [i, j] = hover, s = seatAtTile.get(tk(i, j)), b = bedAtTile.get(tk(i, j));
      let col = null;
      if (s) col = seatUser(s, me) ? '#e8643c' : '#8fbf98';
      else if (b) col = bedUser(b, me) ? '#e8643c' : '#a9b6e8';
      else if (walk(i, j) && flAt(i + 0.5, j + 0.5) === viewFloor()) col = '#fff4e0';
      if (col) {
        bctx.globalAlpha = 0.28; P.tile(bctx, i, j, col); bctx.globalAlpha = 0.9;
        const A = SC.iso(i, j), B = SC.iso(i + 1, j), C = SC.iso(i + 1, j + 1), D = SC.iso(i, j + 1);
        for (const [p, q] of [[A, B], [B, C], [C, D], [D, A]]) {
          const n = Math.max(Math.abs(q[0] - p[0]), Math.abs(q[1] - p[1]));
          for (let k = 0; k <= n; k += 1) P.dot(bctx, p[0] + (q[0] - p[0]) * k / n, p[1] + (q[1] - p[1]) * k / n, col);
        }
        bctx.globalAlpha = 1;
      }
    }
    if (me && me.path.length && flAt(me.path[me.path.length - 1][0], me.path[me.path.length - 1][1]) === viewFloor()) {
      const g = me.path[me.path.length - 1], [x, y] = SC.iso(g[0], g[1]);
      const r = reduceMotion ? 6 : 6 + Math.round((Math.sin(clock * 6) + 1));
      bctx.globalAlpha = 0.85;
      for (let k = -r; k <= r; k++) { const h = Math.round((r - Math.abs(k)) / 2); P.dot(bctx, x + k, y - h, '#e8643c'); P.dot(bctx, x + k, y + h, '#e8643c'); }
      bctx.globalAlpha = 1;
    }
  }
  function fallbackFloor() {
    for (let j = 0; j < MH; j++) for (let i = 0; i < MW; i++) if (walk(i, j)) SC.px.tile(bctx, i, j, (i + j) & 1 ? '#9b6b45' : '#a27350');
  }
  function render() {
    if (!cv.width) resize();
    x0 = Math.round(camX - freeC[0] * dpr / dS); y0 = Math.round(camY - freeC[1] * dpr / dS);
    bctx.setTransform(1, 0, 0, 1, 0, 0); bctx.globalAlpha = 1; bctx.globalCompositeOperation = 'source-over';
    bctx.fillStyle = (world() && typeof world().bg === 'string' && world().bg) || '#1b120e'; bctx.fillRect(0, 0, bufW, bufH);
    bctx.setTransform(1, 0, 0, 1, -x0, -y0);
    const view = { x0, y0, x1: x0 + bufW, y1: y0 + bufH, floor: viewFloor() };
    const w = world(), wnow = clock * 1000;          // 'now' passed to SC.world in milliseconds (simulation clock)
    if (w && typeof w.drawFloor === 'function') { bctx.save(); tryf('world.drawFloor', () => w.drawFloor(bctx, view)); bctx.restore(); } else fallbackFloor();
    drawFloorMarks();
    const state = buildState();
    let list = [];
    if (w && typeof w.drawables === 'function') { const r = tryf('world.drawables', () => w.drawables(bctx, wnow, state), null); if (Array.isArray(r)) list = r.filter((it) => it && typeof it.draw === 'function'); }
    charDrawables(list, state);
    list.sort((a, b) => (num(a.d, 0) - num(b.d, 0)) || (num(a.layer, 0) - num(b.layer, 0)));
    for (const it of list) { bctx.save(); try { it.draw(bctx); } catch (e) { warn('drawable', e); } bctx.restore(); }
    if (w && typeof w.drawLighting === 'function') { bctx.save(); tryf('world.drawLighting', () => w.drawLighting(bctx, wnow, view)); bctx.restore(); }
    if (SC.mods) { bctx.save(); mods('lighting', bctx, view); bctx.restore(); }
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.imageSmoothingEnabled = false; ctx.globalAlpha = 1;
    ctx.drawImage(buf, 0, 0, bufW, bufH, 0, 0, bufW * dS, bufH * dS);
    tryf('overlays', drawOverlays);
    if (!$('create').hidden) tryf('preview', drawPreview);
  }

  /* ---------- crisp overlays on the full-res canvas ---------- */
  const toScr = (wx, wy) => [Math.round((wx - x0) * dS), Math.round((wy - y0) * dS)];
  function pxBox(x, y, w, h, fill, edge) {
    const u = Math.max(1, Math.round(dpr));
    x = Math.round(x); y = Math.round(y); w = Math.round(w); h = Math.round(h);
    ctx.fillStyle = edge; ctx.fillRect(x + u, y, w - 2 * u, h); ctx.fillRect(x, y + u, w, h - 2 * u);
    ctx.fillStyle = fill; ctx.fillRect(x + u, y + u, w - 2 * u, h - 2 * u);
  }
  function liftOf(e) {                      // a tall hat pushes the name tag up a little
    if (e._lk !== e.look) { e._lk = e.look; e._lift = SC.chars && SC.chars.tagLift ? tryf('chars.tagLift', () => SC.chars.tagLift(e.look), 0) : 0; }
    return e._lift || 0;
  }
  function anchorOf(e) {
    if (e.pose === 'sleep' && e.bed) { const b = e.bed; const [x, y] = SC.iso(b.i + 0.5, b.j + 0.5, SC.Z.bed + 16); return [x, y]; }
    if (e.pose === 'sit' && e.seat) { const [x, y] = SC.iso(e.seat.i + 0.5, e.seat.j + 0.5); return [x, y - num(e.seat.seatZ, SC.Z.seat) - 37 - liftOf(e)]; }
    const [x, y] = SC.iso(e.x, e.y); return [x, y - 54 - liftOf(e)];
  }
  // bought name tag colours: [fill, name, label]
  const TAGC = { mint: ['#86cdb0', '#10301f', '#2f6b52'], rose: ['#eba5b8', '#3d1220', '#8a3d55'], sky: ['#93c3ea', '#0f2840', '#3a6a96'],
    lilac: ['#bca7e6', '#241645', '#5f4a91'], gold: ['#ecc85e', '#3a2704', '#8a6514'] };
  function drawOverlays() {
    tryf('zm.tint', zmTint);
    const arr = [], vf = viewFloor();
    for (const e of ents.values()) { if (floorOf(e) !== vf || hopAlpha(e) < 0.5) continue; const a = anchorOf(e); arr.push([a[1], e, a]); }
    arr.sort((a, b) => a[0] - b[0]);
    const u = dpr;
    for (const [, e, a] of arr) {
      let [sx, sy] = toScr(a[0], a[1]);
      if (sx < -200 || sy < -100 || sx > cv.width + 200 || sy > cv.height + 200) continue;
      // name tag
      const fs = Math.round(12 * u);
      ctx.font = '600 ' + fs + 'px ' + PXF; ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
      const extra = e.kind === 'bot' ? 'demo' : e.kind === 'staff' ? 'barista' : e.kind === 'me' ? 'you' : e.kind === 'ghost' ? 'away' : '';
      const nw = ctx.measureText(e.name).width;
      ctx.font = '500 ' + Math.round(10 * u) + 'px ' + PXF; const ew = extra ? ctx.measureText(extra).width + 5 * u : 0;
      const pip = e.kind === 'staff' ? 0 : 8 * u;
      const h = Math.round(17 * u), w = Math.round(nw + ew + pip + (pip ? 5 * u : 0) + 12 * u);
      const tx = sx - w / 2, ty = sy - h;
      const mine = e === me, alpha = e.pose === 'sleep' || e.kind === 'ghost' ? 0.72 : 1;
      const tc = e.look && TAGC[e.look.tag] && e.kind !== 'staff' ? TAGC[e.look.tag] : null;
      ctx.globalAlpha = alpha;
      pxBox(tx, ty, w, h, tc ? tc[0] : mine ? '#e8643c' : e.kind === 'staff' ? '#3e5b47' : 'rgba(36,24,18,.88)', '#120b08');
      if (tc && e.look.tag === 'gold') { ctx.fillStyle = '#fff1b8'; ctx.fillRect(Math.round(tx + 2 * u), Math.round(ty + u), Math.round(w - 4 * u), Math.round(u)); }
      let cx = tx + 6 * u;
      if (pip) { const rc = RANKS[rankOf(e.fm || 0)].c; ctx.fillStyle = '#120b08'; ctx.fillRect(Math.round(cx), Math.round(sy - h / 2 - 4 * u), Math.round(8 * u), Math.round(8 * u)); ctx.fillStyle = rc; ctx.fillRect(Math.round(cx + u), Math.round(sy - h / 2 - 3 * u), Math.round(6 * u), Math.round(6 * u)); cx += pip + 5 * u; }
      ctx.font = '600 ' + fs + 'px ' + PXF; ctx.fillStyle = tc ? tc[1] : mine ? '#2a0f06' : '#f6ead8'; ctx.fillText(e.name, Math.round(cx), Math.round(sy - h / 2 + u));
      if (extra) { ctx.font = '500 ' + Math.round(10 * u) + 'px ' + PXF; ctx.fillStyle = tc ? tc[2] : mine ? '#5a1f0c' : '#b89c82'; ctx.fillText(extra, Math.round(cx + nw + 5 * u), Math.round(sy - h / 2 + u)); }
      let top = ty - 3 * u;
      // focus badge
      if (e.mode === 'focus' && e.kind !== 'staff' && e.pose !== 'sleep' && e.kind !== 'ghost') {
        ctx.font = '600 ' + Math.round(10 * u) + 'px ' + PXF;
        const fw = ctx.measureText('FOCUS').width + 18 * u, fh = Math.round(14 * u);
        pxBox(sx - fw / 2, top - fh, fw, fh, '#8fbf98', '#120b08');
        ctx.fillStyle = '#1f3a26'; ctx.fillRect(Math.round(sx - fw / 2 + 5 * u), Math.round(top - fh / 2 - 2 * u), Math.round(4 * u), Math.round(4 * u));
        ctx.fillText('FOCUS', Math.round(sx - fw / 2 + 12 * u), Math.round(top - fh / 2 + u));
        top -= fh + 3 * u;
      }
      // barista progress
      if (e.kind === 'staff' && bar.phase === 'brew' && bar.cur) {
        ctx.font = '600 ' + Math.round(10 * u) + 'px ' + PXF;
        const lbl = 'Brewing ' + bar.cur.label.toLowerCase();
        const bw = Math.round(Math.max(70 * u, ctx.measureText(lbl).width + 14 * u)), bh = Math.round(24 * u);
        pxBox(sx - bw / 2, top - bh, bw, bh, '#f6ead8', '#120b08');
        ctx.fillStyle = '#3b2417'; ctx.textAlign = 'center';
        ctx.fillText(lbl, Math.round(sx), Math.round(top - bh + 8 * u));
        const f = clamp(1 - bar.timer / BREW_TIME, 0, 1), iw = bw - 12 * u;
        ctx.fillStyle = '#3b2417'; ctx.fillRect(Math.round(sx - iw / 2), Math.round(top - 9 * u), Math.round(iw), Math.round(5 * u));
        ctx.fillStyle = '#e8643c'; ctx.fillRect(Math.round(sx - iw / 2 + u), Math.round(top - 8 * u), Math.round((iw - 2 * u) * f), Math.round(3 * u));
        ctx.textAlign = 'left'; top -= bh + 3 * u;
      }
      // sleeping z's
      if (e.pose === 'sleep') {
        const ph = reduceMotion ? 0.5 : ((clock * 0.6 + e.id.length * 0.37) % 1);
        ctx.globalAlpha = alpha * (1 - ph * 0.8); ctx.fillStyle = '#c9d2ff'; ctx.font = '600 ' + Math.round((11 + ph * 5) * u) + 'px ' + PXF;
        ctx.fillText('z', Math.round(sx + 16 * u + ph * 10 * u), Math.round(top - 4 * u - ph * 16 * u));
      }
      ctx.globalAlpha = 1;
      top = drawRx(e, sx, top, u);
      if (SC.mods) { ctx.save(); top = SC.mods.reduce('aboveHead', top, e, ctx, sx, u); ctx.restore(); }
      // chat bubble
      const showMsg = e.msg && clock - e.msgT < 6 && e.pose !== 'sleep' && (e === me || e.kind === 'staff' || mode !== 'focus');
      if (showMsg) bubble(sx, top, e.msg, e.kind === 'staff');
    }
    if (hoverCat && SC.pets) tryf('cat.tag', catTag);
    ctx.textBaseline = 'alphabetic'; ctx.textAlign = 'left';
    if (SC.mods) { ctx.save(); mods('overlay', ctx); ctx.restore(); ctx.textBaseline = 'alphabetic'; ctx.textAlign = 'left'; }
  }
  function catTag() {
    const c = SC.pets.cats().find((q) => q.id === hoverCat); if (!c) return;
    const u = dpr, [wx, wy] = SC.iso(c.x, c.y, c.z + 24), [sx, sy] = toScr(wx, wy);
    ctx.font = '600 ' + Math.round(11 * u) + 'px ' + PXF; ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
    const lbl = c.name + (c.pose === 'sleep' ? ' · asleep' : ''), w = Math.round(ctx.measureText(lbl).width + 12 * u), h = Math.round(16 * u);
    pxBox(sx - w / 2, sy - h, w, h, 'rgba(36,24,18,.9)', '#120b08');
    ctx.fillStyle = '#f6ead8'; ctx.fillText(lbl, Math.round(sx - w / 2 + 6 * u), Math.round(sy - h / 2 + u));
  }
  function bubble(x, y, text, staff) {
    const u = dpr, fs = Math.round(12.5 * u);
    ctx.font = '700 ' + fs + 'px ' + BODYF;
    const words = text.split(' '), lines = []; let cur = '';
    for (const wd of words) { const t = cur ? cur + ' ' + wd : wd; if (ctx.measureText(t).width > 170 * u && cur) { lines.push(cur); cur = wd; } else cur = t; }
    lines.push(cur); if (lines.length > 4) { lines.length = 4; lines[3] += '…'; }
    const w = Math.round(Math.max(...lines.map((l) => ctx.measureText(l).width)) + 16 * u), lh = Math.round(15 * u), h = lines.length * lh + Math.round(10 * u);
    const bx = Math.round(x - w / 2), by = Math.round(y - h - 7 * u);
    pxBox(bx, by, w, h, staff ? '#e3f1e4' : '#fff8ec', '#120b08');
    ctx.fillStyle = '#120b08'; ctx.fillRect(Math.round(x - 4 * u), by + h - u, Math.round(8 * u), Math.round(3 * u)); ctx.fillRect(Math.round(x - 2 * u), by + h + 2 * u, Math.round(4 * u), Math.round(3 * u));
    ctx.fillStyle = staff ? '#e3f1e4' : '#fff8ec'; ctx.fillRect(Math.round(x - 3 * u), by + h - 2 * u, Math.round(6 * u), Math.round(3 * u)); ctx.fillRect(Math.round(x - u), by + h + u, Math.round(2 * u), Math.round(3 * u));
    ctx.fillStyle = '#2a1a12'; ctx.textBaseline = 'top'; ctx.textAlign = 'center';
    lines.forEach((l, k) => ctx.fillText(l, x, by + Math.round(6 * u) + k * lh));
    ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
  }

  /* ================================ input ================================ */
  function screenToWorldPx(clientX, clientY) { return [x0 + (clientX * dpr) / dS, y0 + (clientY * dpr) / dS]; }
  function hitTest(wx, wy) {
    let best = null;
    const vf = viewFloor();
    const consider = (h) => { if (!best || h.depth > best.depth || (h.depth === best.depth && h.pri > best.pri)) best = h; };
    if (SC.pets && vf === 0) { const c = tryf('pets.hit', () => SC.pets.hit(wx, wy), null); if (c) consider({ type: 'cat', cat: c, depth: c.depth, pri: 7 }); }
    if (bar.e && vf === floorOf(bar.e)) {
      const [bx, by] = SC.iso(bar.e.x, bar.e.y);
      if (wx >= bx - 11 && wx <= bx + 11 && wy >= by - 52 && wy <= by + 2) consider({ type: 'barista', depth: bar.e.x + bar.e.y + 0.6, pri: 5 });
    }
    for (const e of ents.values()) {
      if (e === me || e.kind === 'staff' || e.pose === 'sleep' || floorOf(e) !== vf) continue;
      let px, py, top, depth;
      if (e.pose === 'sit' && e.seat) { const q = SC.iso(e.seat.i + 0.5, e.seat.j + 0.5), z = num(e.seat.seatZ, SC.Z.seat); px = q[0]; top = q[1] - z - 40; py = q[1] - z + 6; depth = e.seat.i + e.seat.j + 1.2; }
      else { const q = SC.iso(e.x, e.y); px = q[0]; top = q[1] - 50; py = q[1] + 2; depth = e.x + e.y + 0.6; }
      if (wx >= px - 9 && wx <= px + 9 && wy >= top && wy <= py) consider({ type: 'person', ent: e, depth, pri: 6 });
    }
    const seen = new Set();
    for (let z = 0; z <= 60; z += 2) {
      const [fx, fy] = SC.unIso(wx, wy + z), i = Math.floor(fx), j = Math.floor(fy), k = tk(i, j);
      if (flAt(i + 0.5, j + 0.5) !== vf) continue;
      if (seen.has(k + '|' + (z > 28 ? 2 : z > 14 ? 1 : 0))) continue;
      seen.add(k + '|' + (z > 28 ? 2 : z > 14 ? 1 : 0));
      const s = seatAtTile.get(k);
      if (s && z <= num(s.seatZ, 12) + 34) consider({ type: 'seat', seat: s, depth: i + j + 1, pri: 3 });
      const b = bedAtTile.get(k);
      if (b && z <= 26) consider({ type: 'bed', bed: b, depth: i + j + 1, pri: 2 });
      const t = tableAtTile.get(k);
      if (t && z <= 26) consider({ type: 'table', table: t, depth: i + j + 1, pri: 2 });
      const ia = interAtTile.get(k);
      if (ia && z <= 56) consider({ type: 'inter', item: ia, depth: i + j + 1, pri: 1 });
      if (BAR) {
        const os = BAR.orderSpot, onStaff = [BAR.home, BAR.machine, BAR.till].some((p) => Math.floor(p[0]) === i && Math.floor(p[1]) === j);
        const onCounter = BAR.counter && BAR.counter.i === i && BAR.counter.j === j;
        if ((onCounter && z <= 40) || (onStaff && z <= 50)) consider({ type: 'barista', depth: i + j + 1, pri: 4 });
        if (z === 0 && os[0] === i && os[1] === j) consider({ type: 'barista', depth: i + j + 0.5, pri: 1 });
      }
    }
    mods('hit', wx, wy, consider);
    return best;
  }
  function clickAt(clientX, clientY) {
    if (!me || sleptOpen || !$('create').hidden) return;
    if (cardFor) closeCard();
    closeGive(); closeReactPick();
    const [wx, wy] = screenToWorldPx(clientX, clientY);
    const hit = hitTest(wx, wy);
    if (hit) { act(hit); return; }
    const [fx, fy] = SC.unIso(wx, wy), i = Math.floor(fx), j = Math.floor(fy);
    if (walk(i, j) && flAt(i + 0.5, j + 0.5) === viewFloor()) { closeMenu(); if (!routeTo(me, i, j, null)) toast('Can\'t get there from here.'); }
  }
  function act(hit) {
    if (hit.type === 'seat') {
      const s = hit.seat;
      if (me.seat === s) return;
      if (seatUser(s, me)) { toast('That seat is taken.'); return; }
      closeMenu(); if (!goSeat(me, s)) toast('Can\'t reach that seat.');
    } else if (hit.type === 'bed') {
      const b = hit.bed;
      if (me.bed === b) return;
      if (bedUser(b, me)) { toast('Someone is sleeping there.'); return; }
      closeMenu(); if (goBed(me, b)) say(me, 'quick nap…');
    } else if (hit.type === 'table') {
      const t = hit.table;
      if (t.game) {
        const kinds = gcall('tableKinds'), info = kinds instanceof Map ? (kinds.get(t.game.id) || kinds.get(String(t.game.id))) : null;
        const mineHere = me.seat && t.seats.includes(me.seat);
        if (info && info.state === 'playing' && !mineHere) { gcall('watch', t.game.id); return; }
        if (mineHere) { gcall('sit', t.game.id, t.game.seats.map(String).indexOf(String(me.seat.id))); return; }
      }
      const free = t.seats.filter((s) => !seatUser(s, me));
      if (!free.length) { if (t.game) gcall('watch', t.game.id); else toast('That table is full.'); return; }
      free.sort((a, b) => Math.hypot(a.i - me.x, a.j - me.y) - Math.hypot(b.i - me.x, b.j - me.y));
      closeMenu(); goSeat(me, free[0]);
    } else if (hit.type === 'cat') petCat(hit.cat);
    else if (hit.type === 'barista') goOrder(me);
    else if (hit.type === 'person') openCard(hit.ent);
    else if (hit.type === 'mod' && typeof hit.act === 'function') tryf('mod.act', () => hit.act());
    else if (hit.type === 'inter') {
      const it = hit.item; let ap = pt2(it.approach); if (ap) ap = [Math.floor(ap[0]), Math.floor(ap[1])];
      if (!ap || !walk(ap[0], ap[1])) ap = approachOf(it);
      closeMenu(); if (!ap || !routeTo(me, ap[0], ap[1], { type: 'inter', item: it })) toast(interLine(it));
    }
  }
  cv.addEventListener('pointermove', (ev) => {
    if (ev.pointerType !== 'mouse') { hover = null; return; }
    const [wx, wy] = screenToWorldPx(ev.clientX, ev.clientY), [fx, fy] = SC.unIso(wx, wy);
    const h = hitTest(wx, wy);
    hoverCat = h && h.type === 'cat' ? h.cat.cat : null;
    if (h && (h.type === 'person' || h.type === 'cat')) hover = null; else if (h && h.seat) hover = [h.seat.i, h.seat.j]; else if (h && h.bed) hover = [h.bed.i, h.bed.j]; else hover = [Math.floor(fx), Math.floor(fy)];
    cv.style.cursor = h ? 'pointer' : hover && walk(hover[0], hover[1]) ? 'pointer' : 'default';
  });
  cv.addEventListener('pointerleave', () => { hover = null; hoverCat = null; });
  cv.addEventListener('click', (ev) => clickAt(ev.clientX, ev.clientY));
  let wheelAcc = 0;
  cv.addEventListener('wheel', (ev) => { ev.preventDefault(); wheelAcc += ev.deltaY; if (Math.abs(wheelAcc) > 60) { setZoom(zoom + (wheelAcc < 0 ? 1 : -1)); wheelAcc = 0; } }, { passive: false });
  $('zi').onclick = () => setZoom(zoom + 1);
  $('zo').onclick = () => setZoom(zoom - 1);
  const keys = new Set();
  const MOVE_KEYS = ['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'];
  window.addEventListener('keydown', (ev) => {
    const tag = ev.target && ev.target.tagName;
    const typing = tag === 'INPUT' || tag === 'TEXTAREA' || (ev.target && ev.target.isContentEditable);
    const k = (ev.key || '').toLowerCase();
    if (k === 'escape') {
      if (typing) { ev.target.blur(); return; }
      if (closeGive()) return;
      if (closeReactPick()) return;
      if (closeBoard()) return;
      if (modsFirst('escape')) return;
      if (cardFor) { closeCard(); return; }
      if (!$('order').hidden || !$('vend').hidden) { closeMenu(); return; }
      if (!$('dm').hidden) { closeDm(); return; }
      if (!$('create').hidden && me) { closeCreator(); return; }
      if (gcall('isOpen')) { gcall('close'); return; }
      return;
    }
    if (typing || !$('create').hidden || sleptOpen) return;
    if (ev.target && ev.target.closest && ev.target.closest('#gamePanel')) return;
    if (MOVE_KEYS.includes(k)) { keys.add(k); ev.preventDefault(); return; }
    if (modsFirst('key', k, ev)) { ev.preventDefault(); return; }
    if (/^[1-8]$/.test(k) && !ev.ctrlKey && !ev.metaKey && !ev.altKey && me) { react(REACTS[+k - 1].id); ev.preventDefault(); return; }
    if (k === 'enter' && !(ev.target && ev.target.tagName === 'BUTTON')) { ev.preventDefault(); openChat(); }
  });
  window.addEventListener('keyup', (ev) => keys.delete((ev.key || '').toLowerCase()));
  window.addEventListener('blur', () => keys.clear());
  function keyMove(dt) {
    if (!me || sleptOpen || !keys.size) return false;
    let sx = 0, sy = 0;
    if (keys.has('w') || keys.has('arrowup')) sy--; if (keys.has('s') || keys.has('arrowdown')) sy++;
    if (keys.has('a') || keys.has('arrowleft')) sx--; if (keys.has('d') || keys.has('arrowright')) sx++;
    if (!sx && !sy) return false;
    if (me.slide) return false;
    if (me.seat || me.bed) { getUp(me); return false; }
    me.path = []; me.goal = null; closeMenu(); if (me.loggingOff) cancelLogoff();
    let dx = sx + sy, dy = sy - sx; const n = Math.hypot(dx, dy); dx /= n; dy /= n;
    me.dir = SC.dirFromWorld(dx, dy);
    const sp = WALK_SPEED * dt, R = 0.22;
    const ok = (x, y) => [[-R, -R], [R, -R], [-R, R], [R, R]].every(([a, b]) => walk(Math.floor(x + a), Math.floor(y + b)));
    if (ok(me.x + dx * sp, me.y + dy * sp)) { me.x += dx * sp; me.y += dy * sp; }
    else if (ok(me.x + dx * sp, me.y)) me.x += dx * sp;
    else if (ok(me.x, me.y + dy * sp)) me.y += dy * sp;
    me.moving = true; me.t += dt;
    return true;
  }

  /* ================================ HUD ================================ */
  let activeTab = 'people';
  function setTab(t, toggle) {
    const side = $('side');
    if (toggle && t === activeTab && isMobile()) { side.classList.toggle('collapsed'); document.body.classList.toggle('sheet-min', side.classList.contains('collapsed')); layoutFree(); return; }
    activeTab = t; side.classList.remove('collapsed'); document.body.classList.remove('sheet-min');
    for (const b of side.querySelectorAll('.tabs button')) b.setAttribute('aria-selected', String(b.dataset.tab === t));
    for (const s of side.querySelectorAll('.sec')) s.classList.toggle('on', s.dataset.sec === t);
    if (t === 'chat' && mode !== 'focus') { unread = 0; }
    hudChat(); layoutFree();
    if (t === 'chat') logEl.scrollTop = 1e9;
  }
  for (const b of document.querySelectorAll('#side .tabs button')) b.addEventListener('click', () => setTab(b.dataset.tab, true));
  function openChat() { if (isMobile()) setTab('chat'); if (mode === 'focus') peek = true; hudChat(); $('msg').focus(); }
  $('cf').addEventListener('submit', (ev) => {
    ev.preventDefault();
    const i = $('msg'), t = cleanText(i.value, 120);
    if (t && me && me.pose !== 'sleep') say(me, t);
    i.value = ''; i.blur();
  });
  $('peek').onclick = () => { peek = !peek; if (peek) unread = 0; hudChat(); };
  function hudChat() {
    const muted = mode === 'focus' && !peek;
    $('muted').hidden = mode !== 'focus';
    $('mutedText').textContent = mode !== 'focus' ? '' : peek ? 'Focus mode: showing chat.' : unread ? 'Focus mode: ' + unread + ' new message' + (unread === 1 ? '' : 's') + '.' : 'Focus mode: chat is muted.';
    $('peek').textContent = peek ? 'Hide' : 'Show';
    logEl.classList.toggle('hide', muted);
    const tu = $('tabUnread'); tu.hidden = !unread; tu.textContent = unread > 99 ? '99+' : String(unread);
  }
  function hudNet(s) {
    const el = $('net'), txt = $('netText');
    const st = s || (room ? (connected ? 'live' : 'wait') : 'solo');
    el.className = 'net ' + st;
    txt.textContent = st === 'live' ? (isMobile() ? humans() + ' here' : 'Live with your class · ' + humans() + ' here') : st === 'wait' ? 'Connecting…' : 'Solo preview';
    el.title = st === 'live' ? 'Live with your class: ' + humans() + ' here' : st === 'wait' ? 'Connecting…' : 'Solo preview: classmates appear when the page is shared';
  }
  function rankIcon(canvas, r) {
    const c = canvas.getContext('2d'), R = (x, y, w, h, col) => { c.fillStyle = col; c.fillRect(x, y, w, h); };
    c.clearRect(0, 0, 16, 16);
    const col = RANKS[r].c;
    R(2, 14, 12, 1, '#120b08'); R(3, 6, 9, 8, '#120b08'); R(4, 7, 7, 6, '#fbf6ec'); R(4, 7, 7, 2, col); R(12, 8, 2, 1, '#120b08'); R(13, 8, 1, 3, '#120b08'); R(12, 10, 2, 1, '#120b08');
    for (let k = 0; k < Math.min(r, 6); k++) R(4 + k, 12, 1, 1, k % 2 ? col : P2(col));
    if (r >= 1) { R(6, 2, 1, 3, '#d9cbb5'); } if (r >= 3) R(9, 1, 1, 4, '#d9cbb5');
    if (r >= 7) { R(1, 1, 2, 2, '#8fbf98'); R(13, 2, 2, 2, '#8fbf98'); }
  }
  const P2 = (c) => (SC.px && SC.px.shade ? SC.px.shade(c, -0.3) : c);
  let rankKey = '';
  function hudRank() {
    const min = focusSec / 60, r = rankOf(min), nx = RANKS[r + 1];
    const key = r + '|' + Math.floor(min) + '|' + Math.floor(weekSec / 60) + '|' + curStreak() + '|' + Math.floor(streak.daySec / 60) + '|' + weekId;
    if (key === rankKey) return; rankKey = key;
    tryf('cal.hud', () => {
      const wl = $('weekLine'), sl = $('streakLine'); if (!wl || !sl) return;
      wl.querySelector('b').textContent = fmtMin(weekSec / 60).trim();
      const days = 7 - ((new Date().getDay() + 6) % 7);
      wl.querySelector('small').textContent = days <= 1 ? 'board resets tonight at midnight' : 'board resets Monday (' + days + ' days)';
      const n = curStreak(), done = streak.last === todayId(), left = Math.max(1, Math.ceil((STREAK_SEC - streak.daySec) / 60));
      sl.querySelector('b').textContent = n ? n + ' day' + (n === 1 ? '' : 's') : 'No streak yet';
      sl.querySelector('small').textContent = done ? 'today counts, see you tomorrow' : n ? left + ' more focus min today to keep it' : 'focus ' + left + ' min today to start one';
      sl.classList.toggle('done', done); sl.classList.toggle('cold', !n);
      const fc = sl.querySelector('canvas'); if (fc && !fc.dataset.drawn) { flameIcon(fc); fc.dataset.drawn = '1'; }
      const h = $('boardH'); if (h) h.firstChild.textContent = 'This week ';
    });
    $('rankName').textContent = RANKS[r].n;
    $('rankMin').textContent = fmtMin(min);
    const f = nx ? clamp((min - RANKS[r].m) / (nx.m - RANKS[r].m), 0, 1) : 1;
    $('rankBar').style.width = Math.round(f * 100) + '%';
    $('rankBarWrap').setAttribute('aria-valuenow', String(Math.round(f * 100)));
    $('rankNext').textContent = nx ? fmtMin(nx.m - min).trim() + ' more focus to ' + nx.n : 'Top rank. You are the cafe legend.';
    let cvs = $('rankCup').querySelector('canvas');
    if (!cvs) { cvs = document.createElement('canvas'); cvs.width = 16; cvs.height = 16; $('rankCup').append(cvs); }
    rankIcon(cvs, r);
    $('rankCup').title = RANKS[r].n;
  }
  function hudTimer() {
    const el = $('timer'); el.hidden = mode !== 'focus' || !me;
    if (el.hidden) return;
    const studying = me.pose === 'sit' && me.seat && me.seat.study && !sleptOpen;
    const sh = modsFirst('focusTimer');       // a shared table timer shows here instead of the pomodoro
    if (sh && (studying || sh.phase === 'break')) { el.classList.remove('idle', 'paused'); el.classList.toggle('brk', sh.phase === 'break'); $('timerLabel').textContent = String(sh.label || ''); $('timerVal').textContent = fmtClock(sh.left); el.title = ''; return; }
    const brk = pomo.on && pomo.phase === 'break' && sessionSec >= 1;
    const paused = !studying && !brk && grace > 0 && sessionSec >= 1;
    el.classList.toggle('idle', !studying && !brk && !paused); el.classList.toggle('brk', brk); el.classList.toggle('paused', paused);
    if (brk) { $('timerLabel').textContent = 'Break'; $('timerVal').textContent = fmtClock(300 - pomo.t); }
    else if (paused) { $('timerLabel').textContent = 'Paused ' + fmtClock(sessionSec); $('timerVal').textContent = 'back in ' + fmtClock(grace); }
    else if (!studying) { $('timerLabel').textContent = 'Focus'; $('timerVal').textContent = 'sit at a study seat'; }
    else { $('timerLabel').textContent = pomo.on ? 'Pomodoro' : 'Focus'; $('timerVal').textContent = pomo.on ? fmtClock(1500 - pomo.t) : fmtClock(sessionSec); }
    $('timer').title = paused ? 'Your session is paused. Sit at a study seat before the countdown ends to keep it.' : '';
    $('pomo').setAttribute('aria-pressed', String(pomo.on));
  }
  $('pomo').onclick = () => { pomo.on = !pomo.on; pomo.phase = 'focus'; pomo.t = 0; savePref(); toast(pomo.on ? 'Pomodoro on: 25 min focus, 5 min break.' : 'Pomodoro off.'); hudTimer(); };
  let whoKey = '';
  function people() {
    const arr = [...ents.values()].filter((e) => e.kind !== 'staff');
    return arr.sort((a, b) => (b === me) - (a === me) || (a.kind === 'bot') - (b.kind === 'bot') || a.name.localeCompare(b.name));
  }
  function renderWho(force) {
    const arr = people();
    const rows = arr.map((e) => { const st = statusOf(e); return [e, st, rankOf(e.fm || 0)]; });
    const key = rows.map(([e, st, r]) => e.id + st[0] + e.name + e.mode + r + (e.wk || 0) + '.' + (e === me ? curStreak() : e.sk || 0) + (dm.convs.has(e.id) ? dm.convs.get(e.id).unread : '-')).join('|') + mode + (modsFirst('boardKey') || '');
    if (key !== whoKey || force) {
      whoKey = key;
      const ul = $('who'); ul.textContent = '';
      for (const [e, st, r] of rows) {
        const li = document.createElement('li'); if (e === me) li.className = 'me';
        const pip = document.createElement('i'); pip.className = 'pip'; pip.style.background = RANKS[r].c; pip.title = RANKS[r].n + ' rank';
        const nm = document.createElement('span'); nm.className = 'nm'; nm.textContent = e.name;
        li.append(pip, nm);
        const tg = e === me ? 'you' : e.kind === 'bot' ? 'demo' : e.kind === 'ghost' ? 'away' : '';
        if (tg) { const t = document.createElement('span'); t.className = 'tag'; t.textContent = tg; li.append(t); }
        const s = document.createElement('span'); s.className = 'st';
        if (e.mode === 'focus' && e.kind !== 'ghost') { const m = document.createElement('span'); m.className = 'mi mi-focus'; m.title = 'Focus mode (do not disturb)'; s.append(m); }
        const dot = document.createElement('i'); dot.style.background = STATUS_COL[st[1]] || '#999';
        s.append(dot, document.createTextNode(st[0]));
        li.append(s);
        if (e !== me && e.kind !== 'ghost') {
          const cv_ = dm.convs.get(e.id), b = document.createElement('button');
          b.type = 'button'; b.className = 'dmb'; b.title = 'Talk privately with ' + e.name; b.setAttribute('aria-label', 'Talk privately with ' + e.name);
          const ic = document.createElement('span'); ic.className = 'mi mi-dm'; b.append(ic);
          if (cv_ && cv_.unread) { const n = document.createElement('span'); n.className = 'cnt hot'; n.textContent = String(cv_.unread); b.append(n); }
          b.onclick = () => openDm(e.id);
          li.append(b);
        }
        ul.append(li);
      }
      const n = rows.length;
      $('hereN').textContent = String(n); $('tabN').textContent = String(n);
      // leaderboard
      const ol = $('board'); ol.textContent = '';
      const ranked = rows.concat(modsFirst('boardRows', rows) || []).sort((a, b) => (b[0].wk || 0) - (a[0].wk || 0) || (b[0].fm || 0) - (a[0].fm || 0));
      const topN = ranked.slice(0, 5); const mi = ranked.findIndex((x) => x[0] === me);
      if (mi >= 5) topN[4] = ranked[mi];
      for (const [e, , r] of topN) {
        const li = document.createElement('li'); if (e === me) li.className = 'me'; else if (e.away) li.className = 'away';
        li.dataset.pos = String(ranked.findIndex((x) => x[0] === e) + 1);
        const pip = document.createElement('i'); pip.className = 'pip'; pip.style.background = RANKS[r].c; pip.title = RANKS[r].n;
        const b = document.createElement('b'); b.textContent = e.name + (e.kind === 'bot' ? ' (demo)' : '');
        const sm = document.createElement('small'); sm.textContent = fmtMin(e.wk || 0).trim();
        sm.title = RANKS[r].n + ' rank · ' + fmtMin(e.fm || 0).trim() + ' total';
        li.append(pip, b);
        const sk = e === me ? curStreak() : (e.sk || 0);
        if (sk >= 2) { const f = document.createElement('span'); f.className = 'fl'; f.title = sk + '-day focus streak'; const c = document.createElement('canvas'); c.width = 7; c.height = 9; flameIcon(c); f.append(c, document.createTextNode(String(sk))); li.append(f); }
        li.append(sm); ol.append(li);
      }
    }
  }
  function hudStatus() {
    if (!me) return;
    const st = statusOf(me)[0];
    let s = st;
    if (me.pose === 'sit' && me.seat && me.seat.study) s += ' · ' + Math.floor((mode === 'focus' && sessionSec >= 1 ? sessionSec : clock - me.since) / 60) + ' min';
    if (me.hold) { const it = MENU_BY_ID.get(me.hold.item); if (it) s += ' · ' + it.n.toLowerCase() + ' in hand'; }
    else if (me.snack) s += ' · ' + snackName(me.snack.item).toLowerCase();
    $('status').textContent = s;
    const z = zoneAt(me.x, me.y);
    $('zone').textContent = (cleanText(z.name, 30) || 'Study Cafe') + (z.quiet ? ' · quiet' : '');
  }
  function hudAll() { hudNet(); hudRank(); hudTimer(); hudChat(); renderWho(); hudStatus(); hudBeans(); hudDm(); }
  let hudT = 0;

  /* ================================ order menu ================================ */
  function drawItemIcon(c, id) {
    const R = (x, y, w, h, col) => { c.fillStyle = col; c.fillRect(x, y, w, h); }, O = '#3b2417';
    c.clearRect(0, 0, 16, 16);
    const mug = (liq, foam, body) => {
      R(2, 14, 12, 1, O); R(3, 13, 10, 1, '#d9c7a8');
      R(3, 6, 9, 8, O); R(4, 7, 7, 6, body || '#fbf6ec'); R(4, 7, 7, 2, liq); if (foam) R(5, 7, 5, 1, foam);
      R(12, 8, 2, 1, O); R(13, 8, 1, 4, O); R(12, 11, 2, 1, O);
    };
    const steam = () => { R(6, 2, 1, 3, '#c9b79c'); R(9, 1, 1, 4, '#c9b79c'); };
    switch (id) {
      case 'espresso': R(4, 14, 9, 1, O); R(5, 13, 7, 1, '#d9c7a8'); R(5, 8, 6, 5, O); R(6, 9, 4, 3, '#fbf6ec'); R(6, 9, 4, 1, '#4a2412'); R(11, 9, 2, 1, O); R(12, 9, 1, 3, O); R(7, 4, 1, 3, '#c9b79c'); break;
      case 'latte': R(5, 2, 6, 13, O); R(6, 3, 4, 11, '#efe4d0'); R(6, 9, 4, 5, '#b07a48'); R(6, 7, 4, 2, '#d8b48a'); R(6, 3, 4, 2, '#fffaf0'); break;
      case 'cappuccino': mug('#a06a3c', null); R(4, 4, 7, 3, '#fffaf0'); R(5, 3, 5, 1, '#fffaf0'); R(6, 4, 2, 1, '#b07a48'); break;
      case 'flatwhite': mug('#c79a6a', null); R(6, 7, 3, 1, '#fffaf0'); R(7, 8, 1, 1, '#fffaf0'); steam(); break;
      case 'matcha': mug('#8fbf5a', '#dff0c8', '#f3efe2'); steam(); break;
      case 'chai': mug('#c8915a', '#ecd2ac', '#e8643c'); R(4, 10, 7, 1, '#c24f2c'); steam(); break;
      case 'cocoa': mug('#5a2e17', null, '#e9d7c0'); R(5, 6, 2, 2, '#fffaf0'); R(8, 5, 2, 2, '#fffaf0'); R(7, 7, 2, 1, '#f3e6d6'); break;
      case 'iced': R(4, 3, 8, 12, O); R(5, 4, 6, 10, '#d7eaf0'); R(5, 7, 6, 7, '#9a6a40'); R(6, 8, 2, 2, '#e8f6fa'); R(8, 10, 2, 2, '#e8f6fa'); R(9, 1, 1, 6, '#e8643c'); R(10, 1, 2, 1, '#e8643c'); break;
      case 'croissant': R(2, 9, 12, 4, O); R(3, 8, 10, 1, O); R(1, 11, 1, 2, O); R(14, 11, 1, 2, O); R(3, 9, 10, 3, '#e3a245'); R(5, 9, 1, 3, '#b8742a'); R(8, 8, 1, 4, '#b8742a'); R(11, 9, 1, 3, '#b8742a'); R(4, 9, 8, 1, '#f3c56a'); break;
      case 'cookie': R(4, 4, 8, 9, O); R(3, 5, 10, 7, O); R(4, 5, 8, 7, '#d49a52'); R(5, 4, 6, 1, '#d49a52'); R(5, 12, 6, 1, '#d49a52'); R(5, 6, 2, 2, '#4a2412'); R(9, 7, 2, 1, '#4a2412'); R(7, 9, 2, 2, '#4a2412'); R(10, 10, 1, 1, '#4a2412'); R(5, 5, 3, 1, '#e8b97a'); break;
      default: mug('#a06a3c', null);
    }
  }
  function buildMenu() {
    const grid = $('menuGrid'); grid.textContent = '';
    for (const it of MENU) {
      const b = document.createElement('button'); b.type = 'button'; b.dataset.item = it.id;
      const c = document.createElement('canvas'); c.width = 16; c.height = 16; drawItemIcon(c.getContext('2d'), it.id);
      const sp = document.createElement('span'); sp.textContent = it.n; const sm = document.createElement('small'); sm.textContent = it.d; sp.append(sm);
      b.append(c, sp); b.onclick = () => chooseItem(it.id); grid.append(b);
    }
  }
  function openMenu() { buildFor('orderFor'); $('order').hidden = false; gcall('close'); setTimeout(() => { const b = $('menuGrid').querySelector('button'); if (b && !isMobile()) b.focus(); }, 0); }
  function closeMenu() { if (!$('order').hidden) $('order').hidden = true; if (!$('vend').hidden) $('vend').hidden = true; }
  $('orderX').onclick = closeMenu;
  function chooseItem(id) {
    const it = MENU_BY_ID.get(id); if (!it || !me) return;
    closeMenu();
    if (me.ordering) { toast('Your order is on its way.'); return; }
    const fe = forPick && ents.get(forPick);
    me.ordering = it.id; enqueueOrder(me, it, false, fe && canReceive(fe) ? fe : null); pushPresence(true);
    if (fe && canReceive(fe)) toast('Ordered ' + aOrAn(it.n.toLowerCase()) + ' for ' + fe.name + '. The barista will send it over.');
    forPick = null;
  }

  /* ================================ arcade cabinets ================================ */
  function openArcade(it) {
    const id = ARC_NAME[it.game] ? it.game : 'maze';
    if (!SC.arcade || typeof SC.arcade.open !== 'function') { toast(interLine(it)); return; }
    closeMenu(); closeDm(); closeCard(); keys.clear();
    const ok = tryf('arcade.open', () => SC.arcade.open(id, {
      machine: 'cab-' + it.i + '-' + it.j,     // each cabinet keeps its own high score board
      onClose: () => { if (me) me.arcade = null; pushPresence(true); renderWho(true); hudStatus(); },
      onBest: (best) => toast('New best on ' + ARC_NAME[id] + ': ' + best + ' points!', 'rank'),
    }), false);
    if (ok && me) { me.arcade = id; pushPresence(true); renderWho(true); if (mode === 'focus') toast('Arcade time doesn\'t count as focus. Your session waits ' + Math.round(GRACE / 60) + ' minutes.'); }
  }

  /* ================================ snack machine ================================ */
  function drawSnackIcon(c, id) {
    const R = (x, y, w, h, col) => { c.fillStyle = col; c.fillRect(x, y, w, h); }, O = '#2a1a12';
    c.clearRect(0, 0, 16, 16);
    const sn = SNACK_BY_ID.get(id), col = sn ? sn.c : '#e0b04a', lt = SC.px && SC.px.shade ? SC.px.shade(col, 0.25) : col, dk = SC.px && SC.px.shade ? SC.px.shade(col, -0.3) : col;
    const bag = (lbl) => { R(3, 2, 10, 13, O); R(4, 3, 8, 11, col); R(4, 3, 8, 2, lt); R(4, 12, 8, 2, dk); R(5, 6, 6, 4, lbl); };
    switch (id) {
      case 'chips': bag('#fff4e0'); R(6, 7, 2, 2, '#e8a64b'); R(8, 8, 2, 1, '#e8a64b'); break;
      case 'gummy': bag('#fff4e0'); R(6, 7, 1, 2, '#e8643c'); R(8, 7, 1, 2, '#8fbf98'); R(10, 7, 1, 2, '#f2a04b'); break;
      case 'nuts': bag('#f3e5cc'); R(6, 7, 2, 1, '#8a5a36'); R(8, 8, 2, 1, '#c79a6a'); R(7, 9, 2, 1, '#6b3b22'); break;
      case 'choc': R(1, 5, 14, 7, O); R(2, 6, 12, 5, '#7a3b2e'); R(2, 6, 5, 5, '#e8643c'); R(3, 7, 3, 3, '#f6ead8'); R(8, 7, 2, 1, '#9a5a44'); R(11, 7, 2, 1, '#9a5a44'); R(8, 9, 2, 1, '#9a5a44'); R(11, 9, 2, 1, '#9a5a44'); break;
      case 'cookie': R(3, 3, 10, 10, O); R(2, 4, 12, 8, O); R(3, 4, 10, 8, '#c98a4a'); R(4, 3, 8, 1, '#c98a4a'); R(4, 12, 8, 1, '#c98a4a'); R(5, 5, 2, 1, '#e8b97a'); R(6, 7, 1, 1, '#7a4a2a'); R(9, 6, 1, 1, '#7a4a2a'); R(8, 9, 1, 1, '#7a4a2a'); R(10, 9, 1, 1, '#7a4a2a'); break;
      case 'soda': R(4, 1, 8, 14, O); R(5, 2, 6, 12, '#c0453a'); R(5, 2, 6, 1, '#d9d4cc'); R(5, 13, 6, 1, '#d9d4cc'); R(6, 6, 4, 4, '#f6ead8'); R(7, 7, 2, 2, '#c0453a'); R(5, 3, 1, 10, '#e0675c'); break;
      case 'juice': R(3, 2, 10, 13, O); R(4, 3, 8, 11, '#e8843c'); R(4, 3, 8, 2, '#f6ead8'); R(6, 7, 4, 4, '#f2a04b'); R(7, 6, 2, 1, '#5f8f6a'); R(10, 0, 1, 3, '#f6ead8'); break;
      case 'mochi': R(2, 6, 12, 8, O); R(3, 5, 10, 8, O); R(3, 6, 10, 7, '#f2c8d8'); R(4, 6, 8, 2, '#fbe4ec'); R(4, 11, 8, 1, '#d9a0b4'); R(7, 4, 2, 2, '#5f8f6a'); R(9, 3, 1, 2, '#5f8f6a'); break;
      default: bag('#fff4e0');
    }
  }
  function buildVend() {
    const grid = $('vendGrid'); grid.textContent = '';
    for (const it of SNACKS) {
      const b = document.createElement('button'); b.type = 'button'; b.dataset.item = it.id;
      const c = document.createElement('canvas'); c.width = 16; c.height = 16; drawSnackIcon(c.getContext('2d'), it.id);
      const sp = document.createElement('span'); sp.textContent = it.n;
      const sm = document.createElement('small'); sm.textContent = it.p + ' beans'; sp.append(sm);
      b.append(c, sp);
      if (beans < it.p) b.classList.add('poor');
      b.onclick = () => buyVend(it.id); grid.append(b);
    }
    $('vendBeans').textContent = String(beans);
  }
  function openVend() {
    if (!me) return;
    closeMenu(); closeDm(); closeCard(); gcall('close');
    buildVend(); buildFor('vendFor'); $('vend').hidden = false;
    setTimeout(() => { const b = $('vendGrid').querySelector('button'); if (b && !isMobile()) b.focus(); }, 0);
  }
  function closeVend() { if (!$('vend').hidden) $('vend').hidden = true; }
  $('vendX').onclick = closeVend;
  function buyVend(id) {
    const sn = SNACK_BY_ID.get(id); if (!sn || !me) return;
    if (vendDrop) { toast('The machine is still dropping your last snack.'); return; }
    if (beans < sn.p) { const need = sn.p - beans; toast('You need ' + need + ' more bean' + (need === 1 ? '' : 's') + '. You earn 1 for every minute in Focus mode.'); return; }
    beans -= sn.p; saveBeans(); hudBeans(); closeVend();
    vendDrop = { id, at: clock + 1.1, forId: forPick || null }; forPick = null;
    toast('Whirr… clunk!');
  }
  function vendDone() {
    const id = vendDrop.id, fid = vendDrop.forId; vendDrop = null;
    if (!me) return;
    if (fid && ents.get(fid) && sendGift(fid, id, portions(id), true)) { hudStatus(); return; }
    if (me.snack) { const q = { from: 'machine', name: '', it: id, left: portions(id) }; if (gift.q.length < 3) gift.q.push(q); toast('Your ' + snackName(id).toLowerCase() + ' is waiting until your hands are free.'); return; }
    me.snack = newItem(me, id);
    toast('You grabbed the ' + snackName(id).toLowerCase() + '. Use Eat or Drink at the bottom left.', 'good');
    pushPresence(true); hudStatus();
  }
  function hudBeans() {
    const n = String(beans);
    if ($('beanN').textContent !== n) $('beanN').textContent = n;
    if (!$('vend').hidden) $('vendBeans').textContent = n;
    const cb = $('ccBeans'); if (cb && cb.textContent !== n) cb.textContent = n;
  }

  /* ================================ person card ================================ */
  function openCard(e) {
    if (!e || e === me) return;
    cardFor = e.id;
    tryf('card.give', () => {
      const gb = $('pcGive'), slot = me && (me.hold ? 'hold' : me.snack ? 'snack' : null);
      if (!gb) return;
      gb.hidden = !(slot && canReceive(e));
      if (!gb.hidden) { gb.textContent = 'Give your ' + snackName(me[slot].item).toLowerCase(); gb.onclick = () => { closeCard(); giveHeld(slot, e); }; }
    });
    const st = statusOf(e), r = rankOf(e.fm || 0);
    $('pcName').textContent = e.name;
    $('pcPip').style.background = RANKS[r].c;
    const bits = [st[0]];
    if (e.kind === 'bot') bits.push('demo classmate');
    else if (e.kind === 'ghost') bits.push('logged off');
    else bits.push(e.mode === 'focus' ? 'Focus mode' : 'Chill mode');
    bits.push(RANKS[r].n + ' rank');
    if (e.wk) bits.push(fmtMin(e.wk).trim() + ' focus this week');
    if ((e.sk || 0) >= 2) bits.push(e.sk + '-day streak');
    $('pcInfo').textContent = bits.join(' · ');
    const talk = $('pcTalk'), canTalk = e.kind === 'bot' || (e.kind === 'peer' && !!e.pk && dm.ok);
    talk.disabled = !canTalk;
    talk.title = canTalk ? '' : e.kind === 'ghost' ? e.name + ' has logged off.' : !dm.ok ? 'Private chat needs a newer browser.' : e.name + ' needs to reload the cafe to chat privately.';
    const gt = e.seat && e.seat.gameTable != null ? e.seat.gameTable : null;
    $('pcWatch').hidden = gt == null || !(e.game && e.game.playing);
    $('pcWatch').onclick = () => { closeCard(); gcall('watch', gt); };
    mods('card', e);                         // feature modules add their bits to the person card (voice: volume / mute)
    $('pcard').hidden = false; placeCard();
    setTimeout(() => { if (!isMobile() && !talk.disabled) talk.focus(); }, 0);
  }
  function closeCard() { cardFor = null; $('pcard').hidden = true; }
  function placeCard() {
    const e = cardFor && ents.get(cardFor);
    if (!e) { closeCard(); return; }
    const el = $('pcard'), a = anchorOf(e), sp = toScr(a[0], a[1]);
    const w = el.offsetWidth || 250, h = el.offsetHeight || 120;
    const maxY = isMobile() ? chh * 0.56 - h : chh - h - 10;
    const maxX = cw - w - 8 - (isMobile() ? 0 : 320);
    el.style.left = Math.round(clamp(sp[0] / dpr - w / 2, 8, Math.max(8, maxX))) + 'px';
    el.style.top = Math.round(clamp(sp[1] / dpr - h - 26, 60, Math.max(60, maxY))) + 'px';
  }
  $('pcX').onclick = closeCard;
  $('pcTalk').onclick = () => { const id = cardFor; closeCard(); if (id) openDm(id); };

  /* ================================ private chat ================================
     One-on-one messages ride on presence like everything else, so they are end-to-end encrypted:
     each tab makes an ECDH P-256 key pair, publishes the public key (cafe.pk), and sends each
     message AES-GCM encrypted for one peer (cafe.pm = [to, id, iv, ciphertext]). The receiver
     acknowledges with cafe.pa = [[from, lastId]] and the sender then drops it. Nobody else in the
     room can read them, and nothing is stored anywhere. */
  const DM_MAX_OUT = 6;
  const dm = { ok: false, kp: null, pk: '', seq: 0, out: [], convs: new Map(), keys: new Map(), seen: new Map(), acks: new Map(), open: null };
  const dmLater = [];
  const enc = (t) => new TextEncoder().encode(t);
  const b64 = (buf) => { const u = new Uint8Array(buf); let s = ''; for (let k = 0; k < u.length; k++) s += String.fromCharCode(u[k]); return btoa(s); };
  const unb64 = (s) => { const bin = atob(s); const u = new Uint8Array(bin.length); for (let k = 0; k < bin.length; k++) u[k] = bin.charCodeAt(k); return u; };
  async function dmInit() {
    try {
      const cs = window.crypto && window.crypto.subtle;
      if (!cs || typeof TextEncoder === 'undefined') return;
      dm.kp = await cs.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveKey']);
      dm.pk = b64(await cs.exportKey('raw', dm.kp.publicKey));
      dm.ok = true; lastSent = ''; pushPresence(true);
    } catch (e) { warn('dm.init', e); }
  }
  function dmKey(pid, pk) {
    const k = pid + '|' + pk;
    if (!dm.keys.has(k)) {
      if (dm.keys.size > 64) dm.keys.clear();
      dm.keys.set(k, (async () => {
        const cs = window.crypto.subtle;
        const pub = await cs.importKey('raw', unb64(pk), { name: 'ECDH', namedCurve: 'P-256' }, false, []);
        return cs.deriveKey({ name: 'ECDH', public: pub }, dm.kp.privateKey, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
      })());
    }
    return dm.keys.get(k);
  }
  function dmConv(pid, name) {
    let c = dm.convs.get(pid);
    if (!c) { c = { id: pid, name: name || 'Classmate', log: [], unread: 0, gone: false }; dm.convs.set(pid, c); }
    if (name) c.name = name;
    return c;
  }
  const dmPush = (c, entry) => { c.log.push(entry); while (c.log.length > 80) c.log.shift(); };
  async function dmSend(pid, text) {
    text = cleanText(text, 160); if (!text || !me) return null;
    const e = ents.get(pid); if (!e || e === me) return null;
    const c = dmConv(pid, e.name), id = ++dm.seq;
    const entry = { mine: true, text, at: Date.now(), id, st: 'sending' };
    dmPush(c, entry); dmRender();
    if (e.kind === 'bot') { entry.st = 'seen'; botDmReply(e, text); dmRender(); return entry; }
    if (e.kind !== 'peer' || !e.pk || !dm.ok) { entry.st = 'failed'; dmRender(); return entry; }
    try {
      const key = await dmKey(pid, e.pk);
      const iv = window.crypto.getRandomValues(new Uint8Array(12));
      const ct = await window.crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc(id + '|' + pid) }, key, enc(text));
      dm.out.push({ to: pid, i: id, v: b64(iv), c: b64(ct), e: entry });
      while (dm.out.length > DM_MAX_OUT) { const o = dm.out.shift(); if (o.e.st === 'sent') o.e.st = 'unsure'; }
      entry.st = 'sent';
    } catch (err) { warn('dm.send', err); entry.st = 'failed'; }
    dmRender(); pushPresence(true);
    return entry;
  }
  function dmIngest(e, pm) {
    if (!dm.ok || myPeer === 'me') return;
    const pid = e.id, pk = e.pk, sk = pid + '|' + pk, last = dm.seen.get(sk) || 0;
    const fresh = pm.filter((m) => Array.isArray(m) && m[0] === myPeer && isInt(m[1]) && m[1] > last && m[1] < 1e9 &&
      typeof m[2] === 'string' && m[2].length <= 24 && typeof m[3] === 'string' && m[3].length <= 1400).sort((a, b) => a[1] - b[1]).slice(-DM_MAX_OUT);
    if (!fresh.length) return;
    const top = fresh[fresh.length - 1][1];
    dm.seen.set(sk, top); dm.acks.set(pid, top);
    Promise.all(fresh.map(async (m) => {
      try {
        const key = await dmKey(pid, pk);
        const pt = await window.crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(m[2]), additionalData: enc(m[1] + '|' + myPeer) }, key, unb64(m[3]));
        return cleanText(new TextDecoder().decode(pt), 160);
      } catch (err) { return ''; }
    })).then((texts) => {
      for (const t of texts) if (t) dmReceive(pid, e.name, t);
      pushPresence(true);
    });
  }
  function dmAcks(e, pa) {
    let n = 0;
    for (const a of pa) {
      if (!Array.isArray(a) || a[0] !== myPeer || !isInt(a[1])) continue;
      dm.out = dm.out.filter((o) => { if (o.to === e.id && o.i <= a[1]) { o.e.st = 'seen'; n++; return false; } return true; });
    }
    if (n) { dmRender(); pushPresence(true); }
  }
  function dmReceive(pid, name, text) {
    const c = dmConv(pid, name); c.gone = false;
    dmPush(c, { mine: false, text, at: Date.now() });
    const looking = !$('dm').hidden && dm.open === pid;
    if (!looking) {
      c.unread++;
      if (mode !== 'focus') toast(c.name + ' sent you a private message.');
    }
    dmRender(); renderWho(); hudDm();
  }
  const BOT_DM = {
    hi: ['hey! how\'s it going?', 'hi :) studying hard?', 'heyy, what\'s up?'],
    q: ['hmm good question. maybe the lecture notes cover it?', 'not sure! want to figure it out together later?', 'no idea honestly, ask me after this chapter'],
    play: ['sure! meet you at the chess tables after this', 'I\'m terrible at checkers but let\'s go', 'the arcade? I\'m unbeatable at Latte Line'],
    def: ['haha yes', 'same honestly', 'this latte is keeping me alive', 'good luck with your studying!', 'ok back to my notes, talk later!', 'lol true'],
  };
  function botDmReply(e, text) {
    const t = text.toLowerCase();
    let line;
    if (e.mode === 'focus' && Math.random() < 0.6) line = 'in focus mode right now, talk at my break!';
    else if (/chess|checkers|play|game|arcade/.test(t)) line = pick(BOT_DM.play);
    else if (/\b(hi|hey|hello|yo|sup)\b/.test(t)) line = pick(BOT_DM.hi);
    else if (t.includes('?')) line = pick(BOT_DM.q);
    else line = pick(BOT_DM.def);
    dmLater.push({ at: clock + 1.6 + Math.random() * 2.4, pid: e.id, text: line });
  }
  function dmTick() {
    for (let k = dmLater.length - 1; k >= 0; k--) {
      const d = dmLater[k];
      if (clock < d.at) continue;
      dmLater.splice(k, 1);
      const e = ents.get(d.pid); if (e) dmReceive(d.pid, e.name, d.text);
    }
  }
  function openDm(pid) {
    const e = pid != null ? ents.get(pid) : null;
    if (e && e !== me) { dmConv(pid, e.name); dm.open = pid; }
    else if (pid != null && dm.convs.has(pid)) dm.open = pid;
    else if (!dm.open || !dm.convs.has(dm.open)) { let lastC = null; for (const c of dm.convs.values()) lastC = c; dm.open = lastC ? lastC.id : null; }
    closeMenu(); closeCard();
    $('dm').hidden = false;
    const c = dm.open && dm.convs.get(dm.open); if (c) c.unread = 0;
    dmRender(); renderWho(); hudDm();
    if (isMobile()) layoutFree();
    setTimeout(() => { const i = $('dmMsg'); if (!isMobile() && i && !i.disabled && !$('dmForm').hidden) i.focus(); }, 0);
  }
  function closeDm() { if ($('dm').hidden) return; $('dm').hidden = true; hudDm(); }
  const hhmm = (t) => { const d = new Date(t); return d.getHours() + ':' + String(d.getMinutes()).padStart(2, '0'); };
  const ST_LABEL = { sending: 'sending…', sent: 'sent', seen: 'delivered', failed: 'not sent', unsure: 'may not have arrived' };
  function dmRender() {
    hudDm();
    if ($('dm').hidden) return;
    const chips = $('dmConvs'); chips.textContent = '';
    for (const c of dm.convs.values()) {
      const b = document.createElement('button'); b.type = 'button'; b.textContent = c.name;
      b.setAttribute('aria-pressed', String(c.id === dm.open));
      if (c.unread) { const n = document.createElement('span'); n.className = 'cnt hot'; n.textContent = String(c.unread); b.append(n); }
      b.onclick = () => openDm(c.id); chips.append(b);
    }
    chips.hidden = dm.convs.size < 2;
    const c = dm.open && dm.convs.get(dm.open), e = c && ents.get(c.id);
    $('dmEmpty').hidden = !!c; $('dmLog').hidden = !c; $('dmForm').hidden = !c; $('dmNote').hidden = !c;
    $('dmTitle').textContent = c ? c.name : 'Private chat';
    if (!c) return;
    const live = e && (e.kind === 'bot' || (e.kind === 'peer' && e.pk && dm.ok));
    $('dmNote').textContent = !e || e.kind === 'ghost' || c.gone ? c.name + ' logged off, so new messages can\'t reach them.'
      : e.kind === 'bot' ? 'Demo classmate: replies are automatic.'
      : !dm.ok ? 'Private chat needs a newer browser.'
      : !e.pk ? c.name + ' needs to reload the cafe to chat privately.'
      : 'Only you and ' + c.name + ' can read this.' + (e.mode === 'focus' ? ' They\'re in Focus mode, so they\'ll see it later.' : '');
    const log = $('dmLog'); log.textContent = '';
    for (const m of c.log) {
      const p = document.createElement('p'); p.className = m.mine ? 'mine' : 'them';
      const b = document.createElement('span'); b.textContent = m.text;
      const sm = document.createElement('small'); sm.textContent = hhmm(m.at) + (m.mine ? ' · ' + (ST_LABEL[m.st] || '') : '');
      p.append(b, sm); log.append(p);
    }
    if (!c.log.length) { const p = document.createElement('p'); p.className = 'hint0'; p.textContent = 'Say hi to ' + c.name + '. Nobody else in the cafe will see this conversation.'; log.append(p); }
    log.scrollTop = 1e9;
    $('dmMsg').disabled = !live; $('dmSend').disabled = !live;
    $('dmMsg').placeholder = live ? 'Message ' + c.name + '…' : 'Can\'t send right now';
  }
  function hudDm() {
    let n = 0; for (const c of dm.convs.values()) n += c.unread;
    const el = $('dmN'); el.hidden = !n; el.textContent = n > 99 ? '99+' : String(n);
    $('dmBtn').setAttribute('aria-expanded', String(!$('dm').hidden));
    $('dmBtn').title = n ? n + ' unread private message' + (n === 1 ? '' : 's') : 'Private messages';
  }
  $('dmBtn').onclick = () => { if (!$('dm').hidden) closeDm(); else openDm(null); };
  $('dmX').onclick = closeDm;
  $('dmForm').addEventListener('submit', (ev) => {
    ev.preventDefault();
    const i = $('dmMsg'), t = i.value;
    if (dm.open && cleanText(t, 160)) { dmSend(dm.open, t); i.value = ''; }
  });

  /* ================================ character creator ================================ */
  const OPTS = () => (SC.chars && Array.isArray(SC.chars.OPTIONS) ? SC.chars.OPTIONS : []);
  let pvDir = 0, pvWalk = true;
  function buildOpts() {
    const box = $('opts'); box.textContent = ''; shopPaint.length = 0;
    for (const o of OPTS()) {
      if (!o || !o.key || !Array.isArray(o.values) || o.shop) continue;
      const row = document.createElement('div'); row.className = 'row';
      const lab = document.createElement('div'); lab.className = 'lb'; lab.textContent = o.label || o.key; row.append(lab);
      const chips = document.createElement('div'); chips.className = 'chips'; chips.setAttribute('role', 'group'); chips.setAttribute('aria-label', o.label || o.key);
      for (const v of o.values) {
        const isColor = o.type === 'color', val = isColor ? v : v && v.id;
        const b = document.createElement('button'); b.type = 'button';
        if (isColor) { b.className = 'sw'; b.style.background = String(v); b.setAttribute('aria-label', (o.label || o.key) + ' ' + v); }
        else b.textContent = (v && v.label) || String(val);
        b.setAttribute('aria-pressed', String(draft.look && draft.look[o.key] === val));
        b.onclick = () => { draft.look = Object.assign({}, draft.look, { [o.key]: val }); for (const s of chips.children) s.setAttribute('aria-pressed', 'false'); b.setAttribute('aria-pressed', 'true'); };
        chips.append(b);
      }
      row.append(chips); box.append(row);
    }
    buildShop(box);
  }
  /* Bean shop rows: try anything on in the preview; Buy keeps it. Saving swaps back anything not bought. */
  function buildShop(box) {
    const opts = shopOpts();
    if (!opts.length) return;
    const head = document.createElement('div'); head.className = 'shophead';
    const h = document.createElement('h2'); h.textContent = 'Bean shop';
    const wal = document.createElement('span'); wal.className = 'wallet';
    const bi = document.createElement('i'); bi.className = 'bean'; bi.setAttribute('aria-hidden', 'true');
    const bn = document.createElement('b'); bn.id = 'ccBeans'; bn.textContent = String(beans);
    wal.append(bi, bn, document.createTextNode(' beans'));
    head.append(h, wal); box.append(head);
    const sub = document.createElement('p'); sub.className = 'shopsub'; sub.textContent = 'Try anything on in the preview. Buy it to wear it in the cafe. You earn 1 bean for every minute in Focus mode.';
    box.append(sub);
    for (const o of opts) {
      const row = document.createElement('div'); row.className = 'row shop';
      const lab = document.createElement('div'); lab.className = 'lb'; lab.textContent = o.label || o.key; row.append(lab);
      const chips = document.createElement('div'); chips.className = 'chips'; chips.setAttribute('role', 'group'); chips.setAttribute('aria-label', o.label || o.key);
      const bar = document.createElement('div'); bar.className = 'buybar';
      const paint = () => {
        for (const b of chips.children) {
          const id = b.dataset.id, it = o.values.find((v) => v.id === id), mine = ownsItem(o.key, id);
          b.setAttribute('aria-pressed', String(draft.look && draft.look[o.key] === id));
          b.classList.toggle('locked', !mine);
          const pr = b.querySelector('.pr');
          if (pr) pr.hidden = mine;
          b.setAttribute('aria-label', it.label + (mine ? (it.p > 0 ? ', owned' : '') : ', ' + it.p + ' beans'));
        }
        const cur = draft.look ? draft.look[o.key] : null, sh = shopItemOf(o.key + ':' + cur);
        bar.textContent = '';
        if (!sh || owned.has(o.key + ':' + cur)) { bar.hidden = true; return; }
        bar.hidden = false;
        const t = document.createElement('span');
        const poor = beans < sh.it.p;
        t.textContent = poor ? 'Trying on the ' + itemName(o, sh.it) + '. You need ' + (sh.it.p - beans) + ' more beans.' : 'Trying on the ' + itemName(o, sh.it) + '.';
        const bb = document.createElement('button'); bb.type = 'button'; bb.className = 'pri';
        const bi2 = document.createElement('i'); bi2.className = 'bean'; bi2.setAttribute('aria-hidden', 'true');
        bb.append(document.createTextNode('Buy for '), bi2, document.createTextNode(' ' + sh.it.p));
        if (poor) bb.classList.add('poor');
        bb.onclick = () => { if (buyItem(o.key, cur)) { shopFallback[o.key] = cur; const w = $('ccBeans'); if (w) w.textContent = String(beans); paintAll(); } };
        bar.append(t, bb);
      };
      for (const v of o.values) {
        if (!v || !v.id) continue;
        const b = document.createElement('button'); b.type = 'button'; b.dataset.id = v.id;
        if (v.c) { const dot = document.createElement('i'); dot.className = 'tagdot'; dot.style.background = v.c; b.append(dot); }
        b.append(document.createTextNode(v.label || v.id));
        if (v.p > 0) {
          const pr = document.createElement('small'); pr.className = 'pr';
          const bi3 = document.createElement('i'); bi3.className = 'bean'; bi3.setAttribute('aria-hidden', 'true');
          pr.append(bi3, document.createTextNode(String(v.p))); b.append(pr);
        }
        b.onclick = () => { draft.look = Object.assign({}, draft.look, { [o.key]: v.id }); if (ownsItem(o.key, v.id)) shopFallback[o.key] = v.id; paint(); };
        chips.append(b);
      }
      shopPaint.push(paint);
      paint();
      row.append(chips, bar); box.append(row);
    }
  }
  const shopPaint = [];
  let shopFallback = {};                    // the last thing you picked (or bought) that you own, per slot
  const paintAll = () => { for (const f of shopPaint) tryf('shop.paint', f); };
  function openCreator() {
    shopFallback = {};
    $('nm').value = me ? me.name : draft.name;
    draft.look = lookOf(me ? me.look : draft.look);
    buildOpts();
    $('ccCancel').hidden = !me; $('go').textContent = me ? 'Save changes' : 'Enter the cafe';
    $('create').hidden = false; closeMenu();
    setTimeout(() => tryf('focus', () => { if (!isMobile()) $('nm').focus(); }), 0);
  }
  function closeCreator() { if (me) $('create').hidden = true; }
  function drawPreview() {
    const pv = $('pv'), c = pv.getContext('2d');
    c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, pv.width, pv.height); c.imageSmoothingEnabled = false;
    if (SC.chars && SC.chars.drawCharacter) SC.chars.drawCharacter(c, draft.look, 28, 63, { pose: 'stand', dir: pvDir, moving: pvWalk && !reduceMotion, t: clock });
  }
  $('rot').onclick = () => { pvDir = (pvDir + 1) % 8; };
  $('walkT').onclick = () => { pvWalk = !pvWalk; $('walkT').setAttribute('aria-pressed', String(pvWalk)); };
  $('rnd').onclick = () => {                // a new random look, but keep your hat and name tag
    const keep = {}; for (const o of shopOpts()) if (draft.look && draft.look[o.key] != null) keep[o.key] = draft.look[o.key];
    draft.look = Object.assign(randLook(), keep); buildOpts();
  };
  $('go').onclick = () => enter();
  $('ccCancel').onclick = closeCreator;
  $('nm').addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); enter(); } });
  $('edit').onclick = openCreator;
  $('off').onclick = logOff;
  $('wake').onclick = wake;
  $('mFocus').onclick = () => setMode('focus');
  $('mChill').onclick = () => setMode('chill');

  /* ================================ shared whiteboard ================================ */
  // Drawings live on an 80 x 50 grid. Each person sends their own strokes in presence (cafe.wb = [epoch, killBelow,
  // lowestListed, strokes]); everyone keeps what they have seen, so a drawing stays up after its artist leaves, until
  // someone wipes the board (which raises the epoch for everybody). Strokes too old to fit in presence are kept by
  // whoever already has them.
  const WB_W = 80, WB_H = 50, WB_TW = 41, WB_TH = 25, WB_SURF = '#eef1ec', WB_ERASE = 6, WB_BUDGET = 1400;
  const WB_COLS = [['#262a36', 'Black'], ['#2d5db5', 'Blue'], ['#cc3f36', 'Red'], ['#2c8a4c', 'Green'], ['#e27a26', 'Orange'], ['#7b48b3', 'Purple']];
  const WB_B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  const wb = { e: 0, k: 0, lo: 1, next: 1, mine: [], others: new Map(), dirty: true, tex: null, col: 0, size: 1, cur: null, wipeArm: 0, item: null };
  const wbNow = () => Math.floor(Date.now() / 100) - 17e9;            // deciseconds, for drawing order
  function wbEncode(p) { let s = ''; for (const q of p) { const i = q[1] * WB_W + q[0]; s += WB_B64[i >> 6] + WB_B64[i & 63]; } return s; }
  function wbDecode(s) {
    if (typeof s !== 'string' || s.length < 2 || s.length > 400 || s.length % 2) return null;
    const out = [];
    for (let k = 0; k < s.length; k += 2) {
      const a = WB_B64.indexOf(s[k]), b = WB_B64.indexOf(s[k + 1]);
      if (a < 0 || b < 0) return null;
      const i = a * 64 + b; if (i >= WB_W * WB_H) return null;
      out.push([i % WB_W, Math.floor(i / WB_W)]);
    }
    return out;
  }
  function wbSimplify(p, tol) {             // Ramer-Douglas-Peucker on grid points
    if (p.length < 3) return p.slice();
    const keep = new Uint8Array(p.length); keep[0] = keep[p.length - 1] = 1;
    const st = [[0, p.length - 1]];
    while (st.length) {
      const [a, b] = st.pop(); let dm = 0, im = -1;
      const ax = p[a][0], ay = p[a][1], dx = p[b][0] - ax, dy = p[b][1] - ay, L = Math.hypot(dx, dy) || 1;
      for (let i = a + 1; i < b; i++) { const d = Math.abs(dy * (p[i][0] - ax) - dx * (p[i][1] - ay)) / L; if (d > dm) { dm = d; im = i; } }
      if (dm > tol && im > 0) { keep[im] = 1; st.push([a, im], [im, b]); }
    }
    return p.filter((q, i) => keep[i]);
  }
  function wbAll() {                        // every live stroke, oldest first
    const all = wb.mine.map((s) => Object.assign({ who: '' }, s));
    for (const [pid, o] of wb.others) for (const s of o.s.values()) all.push(Object.assign({ who: pid }, s));
    all.sort((a, b) => a.t - b.t || (a.who < b.who ? -1 : a.who > b.who ? 1 : a.id - b.id));
    return all;
  }
  function wbAdd(points, c, size) {
    let p = []; for (const q of points) { const x = clamp(Math.round(q[0]), 0, WB_W - 1), y = clamp(Math.round(q[1]), 0, WB_H - 1); const l = p[p.length - 1]; if (!l || l[0] !== x || l[1] !== y) p.push([x, y]); }
    if (!p.length) return null;
    p = wbSimplify(p, 0.7);
    const made = [];
    for (let k = 0; k < p.length; k += 149) {   // very long strokes are split (sharing one point) so each fits comfortably
      const part = p.slice(k, k + 150);
      if (!part.length || (k && part.length < 2)) continue;
      const s = { id: wb.next++, c: clamp(c | 0, 0, WB_ERASE), s: size === 2 ? 2 : 1, t: wbNow(), p: part };
      s.enc = wbEncode(s.p); wb.mine.push(s); made.push(s);
    }
    if (wb.mine.length > 300) wb.mine.splice(0, wb.mine.length - 300);
    wb.dirty = true; pushPresence(true);
    mods('wbStroke', made);                 // account.js saves a signed-in player's strokes
    return made;
  }
  function wbPresence() {                   // newest strokes that fit the budget; older ones stay with whoever has them
    const list = []; let n = 0, lo = wb.next;
    for (let k = wb.mine.length - 1; k >= 0; k--) {
      const s = wb.mine[k], r = [s.id, s.c * 2 + (s.s - 1), s.t, s.enc], len = s.enc.length + 26;
      if (n + len > WB_BUDGET) break;
      n += len; list.unshift(r); lo = s.id;
    }
    wb.lo = lo;
    return [wb.e, wb.k, lo, list];
  }
  function wbEpoch(e) {                     // the board was wiped
    wb.e = e; wb.k = wb.next; wb.lo = wb.next; wb.mine = [];
    for (const o of wb.others.values()) o.s.clear();
    wb.dirty = true;
  }
  function wbIngest(e, w) {
    if (!Array.isArray(w) || w.length < 4) return;
    const ep = clamp(Math.floor(num(w[0], 0)), 0, 1e6), k = clamp(Math.floor(num(w[1], 0)), 0, 1e9), lo = clamp(Math.floor(num(w[2], 0)), 0, 1e9);
    if (ep > wb.e) {
      wbEpoch(ep);
      if (e.seenFirst) { addLog('', e.name + ' wiped the whiteboard clean.', { sys: true }); if (wbOpen()) toast(e.name + ' wiped the whiteboard.'); mods('wbWipe', e); }
      pushPresence(true);
    }
    if (ep < wb.e) return;                  // they have not seen the wipe yet
    let o = wb.others.get(e.id); if (!o) { o = { name: e.name, s: new Map() }; wb.others.set(e.id, o); }
    o.name = e.name;
    const listed = new Set(); let changed = false;
    for (const r of Array.isArray(w[3]) ? w[3].slice(0, 160) : []) {
      if (!Array.isArray(r) || r.length < 4) continue;
      const id = Math.floor(num(r[0], -1)); if (!(id >= 0 && id < 1e9)) continue;
      listed.add(id);
      if (o.s.has(id) || id < k) continue;
      const cs = Math.floor(num(r[1], -1)); if (!(cs >= 0 && cs <= WB_ERASE * 2 + 1)) continue;
      const p = wbDecode(r[3]); if (!p) continue;
      o.s.set(id, { id, c: cs >> 1, s: (cs & 1) + 1, t: num(r[2], 0), p }); changed = true;
    }
    for (const id of [...o.s.keys()]) if (id < k || (id >= lo && !listed.has(id))) { o.s.delete(id); changed = true; }
    if (o.s.size > 400) { const ids = [...o.s.keys()].sort((a, b) => a - b); for (const id of ids.slice(0, o.s.size - 400)) o.s.delete(id); changed = true; }
    if (changed) wb.dirty = true;
  }
  // world texture: 1 px per board pixel, drawn onto the whiteboard by world.js
  function wbPaintTex() {
    if (!wb.tex) { wb.tex = document.createElement('canvas'); wb.tex.width = WB_TW; wb.tex.height = WB_TH; }
    const c = wb.tex.getContext('2d'); c.clearRect(0, 0, WB_TW, WB_TH);
    const sx = (WB_TW - 1) / (WB_W - 1), sy = (WB_TH - 1) / (WB_H - 1);
    for (const s of wbAll()) {
      c.fillStyle = s.c === WB_ERASE ? WB_SURF : WB_COLS[s.c][0];
      const w = s.c === WB_ERASE ? s.s + 1 : s.s;
      const dot = (x, y) => c.fillRect(Math.round(x * sx) - (w > 1 ? 1 : 0), Math.round(y * sy) - (w > 2 ? 1 : 0), w, w);
      for (let i = 0; i < s.p.length; i++) {
        const a = s.p[i], b = s.p[i + 1] || a, n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) * 0.7));
        for (let k = 0; k <= n; k++) dot(a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n);
      }
    }
  }
  function wbPaintEditor() {
    const cv = $('wbCv'); if (!cv) return;
    const c = cv.getContext('2d'), S = cv.width / WB_W;
    c.setTransform(1, 0, 0, 1, 0, 0); c.fillStyle = WB_SURF; c.fillRect(0, 0, cv.width, cv.height);
    c.lineCap = 'round'; c.lineJoin = 'round';
    const line = (s) => {
      c.strokeStyle = s.c === WB_ERASE ? WB_SURF : WB_COLS[s.c][0];
      c.lineWidth = (s.c === WB_ERASE ? (s.s === 2 ? 5 : 2.6) : (s.s === 2 ? 2.2 : 1.05)) * S;
      const P = s.p.map((q) => [(q[0] + 0.5) * S, (q[1] + 0.5) * S]), n = P.length, near = 2.6 * S;
      c.beginPath(); c.moveTo(P[0][0], P[0][1]);
      if (n === 1) c.lineTo(P[0][0] + 0.01, P[0][1]);
      for (let i = 1; i < n - 1; i++) {      // round off runs of short steps (grid stair-steps), keep real corners sharp
        const a = P[i - 1], b = P[i], d = P[i + 1];
        if (Math.hypot(b[0] - a[0], b[1] - a[1]) <= near && Math.hypot(d[0] - b[0], d[1] - b[1]) <= near) c.quadraticCurveTo(b[0], b[1], (b[0] + d[0]) / 2, (b[1] + d[1]) / 2);
        else c.lineTo(b[0], b[1]);
      }
      if (n > 1) c.lineTo(P[n - 1][0], P[n - 1][1]);
      c.stroke();
    };
    for (const s of wbAll()) line(s);
    if (wb.cur && wb.cur.p.length) line(wb.cur);
  }
  function wbTick() {
    if (!wb.dirty) return;
    wb.dirty = false;
    tryf('wb.tex', wbPaintTex);
    if (wbOpen()) { tryf('wb.editor', wbPaintEditor); wbInfo(); }
  }
  const wbOpen = () => !$('wbPanel').hidden;
  function wbInfo() {
    const names = []; if (wb.mine.length) names.push('you');
    for (const o of wb.others.values()) if (o.s.size && names.length < 4) names.push(o.name);
    $('wbInfo').textContent = names.length ? 'Drawn by ' + (names.length > 1 ? names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1] : names[0]) : 'The board is blank';
    $('wbUndo').disabled = !wb.mine.some((s) => s.id >= wb.lo);
    $('wbMine').disabled = !wb.mine.length;
    $('wbAll').disabled = !wbAll().length;
  }
  function openBoard(it) {
    if (!me) return;
    closeMenu(); closeDm(); closeCard(); gcall('close'); closeGive(); closeReactPick();
    wb.item = it || wb.item;
    $('wbPanel').hidden = false; wbArmWipe(false); wbTools();
    wb.dirty = true; wbTick();
  }
  function closeBoard() { if (wbOpen()) { $('wbPanel').hidden = true; wb.cur = null; return true; } return false; }
  function wbTools() {
    for (const b of $('wbCols').children) b.setAttribute('aria-pressed', String(+b.dataset.c === wb.col));
    for (const b of $('wbSize').children) b.setAttribute('aria-pressed', String(+b.dataset.s === wb.size));
  }
  function wbArmWipe(on) {
    wb.wipeArm = on ? clock + 3 : 0;
    $('wbAll').textContent = on ? 'Tap again to wipe' : 'Wipe board';
    $('wbAll').classList.toggle('armed', !!on);
  }
  (function wbSetup() {
    const cols = $('wbCols');
    WB_COLS.concat([[WB_SURF, 'Eraser']]).forEach(([hex, name], i) => {
      const b = document.createElement('button'); b.type = 'button'; b.dataset.c = String(i); b.className = i === WB_ERASE ? 'wbc er' : 'wbc';
      b.setAttribute('aria-label', name); b.title = name;
      if (i !== WB_ERASE) b.style.setProperty('--c', hex);
      b.onclick = () => { wb.col = i; wbTools(); };
      cols.append(b);
    });
    for (const b of $('wbSize').children) b.onclick = () => { wb.size = +b.dataset.s === 2 ? 2 : 1; wbTools(); };
    $('wbUndo').onclick = () => {
      for (let k = wb.mine.length - 1; k >= 0; k--) if (wb.mine[k].id >= wb.lo) { mods('wbUndo', wb.mine.splice(k, 1)[0]); break; }
      wb.dirty = true; pushPresence(true);
    };
    $('wbMine').onclick = () => { wb.k = wb.next; wb.mine = []; wb.dirty = true; pushPresence(true); mods('wbMine'); toast('Your drawings are off the board.'); };
    $('wbAll').onclick = () => {
      if (!(wb.wipeArm && clock < wb.wipeArm)) { wbArmWipe(true); return; }
      wbArmWipe(false); wbEpoch(wb.e + 1); pushPresence(true); mods('wbWipe', me);
      addLog('', 'You wiped the whiteboard clean.', { sys: true }); toast('Board wiped for everyone.');
    };
    $('wbX').onclick = closeBoard;
    const cv = $('wbCv');
    const gp = (ev) => { const r = cv.getBoundingClientRect(); return [clamp((ev.clientX - r.left) / r.width * WB_W - 0.5, 0, WB_W - 1), clamp((ev.clientY - r.top) / r.height * WB_H - 0.5, 0, WB_H - 1)]; };
    cv.addEventListener('pointerdown', (ev) => {
      if (ev.button > 0) return;
      ev.preventDefault(); try { cv.setPointerCapture(ev.pointerId); } catch (e) { /* */ }
      wb.cur = { c: wb.col, s: wb.size, p: [gp(ev)] }; wb.dirty = true;
    });
    cv.addEventListener('pointermove', (ev) => {
      if (!wb.cur) return;
      const q = gp(ev), l = wb.cur.p[wb.cur.p.length - 1];
      if (Math.hypot(q[0] - l[0], q[1] - l[1]) >= 0.45) { wb.cur.p.push(q); tryf('wb.editor', wbPaintEditor); }
    });
    const end = () => { if (!wb.cur) return; const s = wb.cur; wb.cur = null; wbAdd(s.p, s.c, s.s); };
    cv.addEventListener('pointerup', end); cv.addEventListener('pointercancel', end);
  })();

  function wbWalkAway() {
    if (wb.wipeArm && clock > wb.wipeArm) wbArmWipe(false);
    if (!wbOpen() || !me || !wb.item) return;
    if (Math.hypot(me.x - (wb.item.i + 0.5), me.y - (wb.item.j + 0.5)) > 3.2) closeBoard();
  }

  /* ================================ zombie night (easter egg) ================================ */
  // When every real person here has been asleep for ZM_DELAY seconds, zombies shuffle out of the dark and bang on
  // the outside walls. It keeps going, even after people wake up, until someone presses the Night alarm in the lobby.
  // Loosely synced through presence: zm = when it started (ms), zk = when the alarm was last pressed (ms).
  // Zombie positions are a pure function of (start time, seconds since), so every screen shows the same night.
  const ZM_DELAY = 25, ZM_N = 12;
  const zm = { start: 0, kill: 0, sleepT: 0, armed: true, z: [], fade: 0, nextGroan: 0, by: '' };
  const zmOn = () => zm.start > zm.kill;
  function allAsleep() {
    if (!me || me.pose !== 'sleep') return false;
    for (const e of ents.values()) if ((e.kind === 'peer' || e.kind === 'ghost') && e.pose !== 'sleep') return false;
    return true;
  }
  function zmBuild() {
    const rnd = SC.rng ? SC.rng(zm.start % 2147483647) : Math.random, z = [];
    for (let k = 0; k < ZM_N; k++) {
      const south = rnd() < 0.62;          // the two sides that face the camera
      const BW = isInt(world() && world().BW) ? world().BW : MW, BH = isInt(world() && world().BH) ? world().BH : MH;   // the building, not the whole grid
      const tx = south ? 1.5 + rnd() * (BW - 3) : BW + 0.5;
      const ty = south ? (tx > 12.5 && tx < 18.5 ? BH + 1.4 : BH + 0.5) : 1.5 + rnd() * (BH - 3);   // stay out on the step by the front door
      const far = 6 + rnd() * 4, side = (rnd() - 0.5) * 6;
      const sx = south ? tx + side : tx + far, sy = south ? ty + far : ty + side;
      const d = Math.hypot(tx - sx, ty - sy);
      z.push({ n: k, sx, sy, tx, ty, d, delay: rnd() * 14, sp: 0.45 + rnd() * 0.25, per: 1.5 + rnd() * 1.1, ph: rnd(), face: south ? SC.dirFromWorld(0, -1) : SC.dirFromWorld(-1, 0), lastHit: -1 });
    }
    zm.z = z;
  }
  function zmPos(q, el) {                   // where zombie q is el seconds into the night
    const w = el - q.delay;
    if (w <= 0) return null;
    const f = Math.min(1, (w * q.sp) / q.d);
    const x = q.sx + (q.tx - q.sx) * f, y = q.sy + (q.ty - q.sy) * f;
    if (f < 1) return { x, y, walk: true, dir: SC.dirFromWorld(q.tx - q.sx, q.ty - q.sy), alpha: Math.min(1, w / 2.5), t: w };
    const b = w - q.d / q.sp, cyc = b / q.per + q.ph, hit = Math.floor(cyc);
    return { x, y, walk: false, dir: q.face, bash: cyc - hit < 0.28, hit, alpha: 1, t: w };
  }
  function zmStart(ts, quiet) {
    zm.start = ts; zm.armed = false; zm.fade = 0; zmBuild();
    zm.nextGroan = clock + 6;
    if (!quiet) { addLog('', 'Something is moving outside in the dark…', { sys: true }); toast('You hear shuffling outside…'); }
    zmSlept(); pushPresence(true);
  }
  function zmKill(ts, who) {
    zm.kill = Math.max(zm.kill, ts); zm.fade = clock; zm.by = who || '';
    const amb = SC.ambience; if (amb && amb.sfx) tryf('zap', () => amb.sfx('zap', 0.8, 0));
    zmSlept(); pushPresence(true);
  }
  function zmSlept() { const el = $('sleptZ'); if (el) el.hidden = !zmOn(); }
  function pressAlarm() {
    if (!zmOn()) { toast(pick(['The night alarm is quiet. Nothing out there… yet.', 'You hover over the big red button. Better save it for a real emergency.'])); return; }
    zmKill(Date.now(), me.name);
    toast('Night alarm! Floodlights blaze and the zombies scatter.', 'good');
    addLog('', 'You hit the night alarm. The zombies are gone.', { sys: true });
  }
  function zmIngest(e, d) {
    const now = Date.now();
    const zk = num(d.zk, 0), zs = num(d.zm, 0);
    if (zk > zm.kill && zk < now + 60000) {
      const was = zmOn(); zm.kill = zk;
      if (was && !zmOn()) { zm.fade = clock; addLog('', e.name + ' hit the night alarm. The zombies are gone.', { sys: true }); toast(e.name + ' hit the night alarm!', 'good'); const amb = SC.ambience; if (amb && amb.sfx) tryf('zap', () => amb.sfx('zap', 0.6, 0)); zmSlept(); }
    }
    if (zs > zm.start && zs > zm.kill && zs < now + 60000) zmStart(zs, !e.seenFirst);
  }
  function zmTick(dt) {
    if (!allAsleep()) { zm.sleepT = 0; zm.armed = true; }
    else if (!zmOn() && zm.armed) { zm.sleepT += dt; if (zm.sleepT >= ZM_DELAY) zmStart(Date.now()); }
    if (!zmOn() || !zm.z.length || !me) return;
    const el = (Date.now() - zm.start) / 1000, amb = SC.ambience, snd = amb && amb.sfx;
    let n = 0;
    for (const q of zm.z) {
      const p = zmPos(q, el); if (!p || p.walk) continue;
      if (p.hit !== q.lastHit) {
        const fresh = q.lastHit >= 0; q.lastHit = p.hit;
        if (fresh && snd && n < 3) {
          const dist = Math.hypot(p.x - me.x, p.y - me.y), v = clamp(1.15 - dist / 26, 0.12, 1) * 0.55;
          const pan = clamp((SC.iso(p.x, p.y)[0] - SC.iso(me.x, me.y)[0]) / 420, -0.9, 0.9);
          tryf('zsfx', () => amb.sfx(Math.random() < 0.45 ? 'bash' : 'thump', v, pan)); n++;
        }
      }
    }
    if (snd && clock > zm.nextGroan) { zm.nextGroan = clock + 5 + Math.random() * 7; if (el > 6) tryf('groan', () => amb.sfx('groan', 0.35, (Math.random() - 0.5) * 1.4)); }
  }
  function zmDrawables(list) {
    const fading = !zmOn() && zm.fade && clock - zm.fade < 1.6;
    if ((!zmOn() && !fading) || !zm.z.length || !(SC.chars && SC.chars.drawZombie)) return;
    const el = ((fading ? zm.kill : Date.now()) - zm.start) / 1000, fa = fading ? 1 - (clock - zm.fade) / 1.6 : 1;
    for (const q of zm.z) {
      const p = zmPos(q, el); if (!p) continue;
      const a = p.alpha * fa;
      list.push({ d: p.x + p.y, layer: 1, draw: (c) => { const [px, py] = SC.iso(p.x, p.y); SC.chars.drawZombie(c, q.n, Math.round(px), Math.round(py), { dir: p.dir, moving: p.walk, t: p.t, bash: p.bash, alpha: a }); } });
    }
    if (zmOn()) {                            // the night alarm pulses so people know where to go
      const k = 0.5 + 0.5 * Math.sin(clock * 5);
      list.push({ d: 12 + 25.5 + 0.2, layer: 3, draw: (c) => { const [px, py] = SC.iso(12.02, 25.5, 39.5); const pa = c.globalAlpha; c.globalAlpha = pa * (0.25 + 0.45 * k); c.fillStyle = '#ff4a3a'; c.beginPath(); c.ellipse(px, py, 7 + 3 * k, 6 + 3 * k, 0, 0, 6.283); c.fill(); c.globalAlpha = pa; } });
    }
  }
  function zmTint() {                        // a cold green vignette while they're out there
    if (!zmOn()) return;
    const w = cv.width, h = cv.height, k = 0.85 + 0.15 * Math.sin(clock * 1.3);
    const g = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.2, w / 2, h / 2, Math.max(w, h) * 0.62);
    g.addColorStop(0, 'rgba(20,70,30,0.06)'); g.addColorStop(1, 'rgba(12,60,24,' + (0.62 * k).toFixed(3) + ')');
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
  }

  /* ================================ loop ================================ */
  function step(dt) {
    clock += dt;
    const keyed = tryf('keyMove', () => keyMove(dt), false);
    for (const e of [...ents.values()]) {
      if (!ents.has(e.id)) continue;
      if (e.kind === 'staff') continue;
      if (e.kind === 'peer') stepPeer(e, dt);
      else if (!(e === me && keyed)) tryf('step.' + e.kind, () => stepWalker(e, dt));
      if (e.kind === 'bot') tryf('bot', () => botThink(e, dt));
      if (e.hold && clock > e.hold.until) { e.hold = null; if (e === me) { toast('You finished your drink.'); pushPresence(true); } }
      if (e.snack && clock > e.snack.until) e.snack = null;
      if (e.sip && clock >= e.sip.until) tryf('sip', () => endSip(e));
      if (e.kind === 'bot' && !e.sip && (e.hold || e.snack) && Math.random() < dt / 22) e.sip = { slot: e.hold ? 'hold' : 'snack', until: clock + 1.3 };
    }
    tryf('barista', () => { stepBarista(dt); checkCounter(); });
    if (SC.pets) tryf('pets', () => SC.pets.update(dt, busySeats()));
    if (vendDrop && clock >= vendDrop.at) tryf('vend', vendDone);
    if (dmLater.length) tryf('dm.later', dmTick);
    focusTick(dt);
    if (me) {
      const [tx, ty] = SC.iso(me.x, me.y, 24), k = 1 - Math.exp(-dt * 6), mf = floorOf(me);
      if (mf !== camFloor) { camFloor = mf; camX = tx; camY = ty; }
      camX += (tx - camX) * k; camY += (ty - camY) * k;
      pushPresence(false);
    } else { const [tx, ty] = SC.iso(SPAWN[0], SPAWN[1], 24); camX = tx; camY = ty; }
    hudT += dt;
    if (hudT > 0.25) { hudT = 0; tryf('hud', () => { hudTimer(); hudRank(); renderWho(); hudStatus(); if (cardFor) placeCard(); if (isMobile()) layoutFree(); }); tryf('ambience', ambTick); tryf('gifts', giftTick); tryf('rx', rxTick); tryf('items', () => renderItems(false)); tryf('wb.walk', wbWalkAway); }
    tryf('wb', wbTick);
    tryf('zm', () => zmTick(dt));
    mods('step', dt);
  }
  let lastTs = 0;
  function frame(ts) {
    const dt = lastTs ? Math.min(0.05, Math.max(0, (ts - lastTs) / 1000)) : 0.016; lastTs = ts;
    tryf('step', () => step(dt));
    tryf('render', render);
    window.requestAnimationFrame(frame);
  }

  function flameIcon(c) {                   // 7x9 pixel flame
    const x = c.getContext('2d'), F = (a, b, w, h, col) => { x.fillStyle = col; x.fillRect(a, b, w, h); };
    x.clearRect(0, 0, 7, 9);
    F(3, 0, 1, 1, '#e8643c'); F(2, 1, 3, 1, '#e8643c'); F(1, 2, 4, 1, '#e8643c'); F(1, 3, 5, 1, '#e8643c'); F(0, 4, 7, 3, '#e8643c'); F(1, 7, 5, 1, '#e8643c'); F(2, 8, 3, 1, '#b8442a');
    F(2, 4, 3, 3, '#f6cf4f'); F(3, 3, 1, 1, '#f6cf4f'); F(3, 5, 1, 2, '#fff3c0');
  }
  /* ================================ eating, drinking and gifts ================================ */
  // What you hold stays until you finish it with the Eat / Drink button (bottom left). You can hand it to a
  // classmate, or order / buy something for them. Gifts to classmates travel in presence and are confirmed.
  let forPick = null, itemsSig = '';                     // who the next order / machine snack is for (null = me)
  const gift = { out: [], acks: new Map(), seen: new Set(), q: [], n: 0 };
  function newItem(e, id, left) {
    const n = portions(id);
    return { item: id, until: e && e.kind === 'bot' ? clock + 240 + Math.random() * 240 : Infinity, left: clamp(Math.floor(left || n), 1, n), max: n };
  }
  function consume(slot) {
    const it = me && me[slot]; if (!it) return;
    if (me.sip && clock < me.sip.until) return;
    it.left = Math.max(0, (it.left == null ? portions(it.item) : it.left) - 1);
    me.sip = { slot, until: clock + 1.3, finish: it.left <= 0 };
    pushPresence(true); renderItems(true);
  }
  function endSip(e) {
    const s = e.sip; e.sip = null;
    if (e === me) renderItems(true);
    if (!s || !s.finish || !e[s.slot]) return;
    const nm = snackName(e[s.slot].item).toLowerCase(); e[s.slot] = null;
    if (e === me) { toast('You finished your ' + nm + '.'); pushPresence(true); renderItems(true); hudStatus(); }
  }
  const canReceive = (e) => !!e && e !== me && (e.kind === 'peer' || e.kind === 'bot') && e.pose !== 'sleep';
  function giftId() { gift.n = (gift.n + 1) % 1e6; return (Date.now() % 1e9).toString(36) + gift.n.toString(36); }
  function sendGift(toId, id, left, fresh) {
    const e = ents.get(toId); if (!me || !validItem(id) || !canReceive(e)) return false;
    const nm = snackName(id).toLowerCase();
    if (e.kind === 'bot') {
      e[slotFor(id)] = newItem(e, id, left);
      toast('You gave ' + e.name + ' ' + aOrAn(nm) + '.', 'good');
      setTimeout(() => { if (ents.has(e.id) && me) say(e, pick(['aww thank you ' + me.name + '!', 'you\'re the best, thanks!', 'omg thank you', 'thanks!! I needed that'])); }, 900);
      return true;
    }
    if (gift.out.length >= 4) { toast('Wait a moment, you\'re already handing out a few things.'); return false; }
    gift.out.push({ to: e.id, g: giftId(), it: id, left: clamp(Math.floor(left || portions(id)), 1, portions(id)), t: clock, name: e.name });
    toast((fresh ? 'Sending ' : 'Handing ') + e.name + ' ' + aOrAn(nm) + '…');
    pushPresence(true);
    return true;
  }
  function giftBack(o, why) {
    gift.out = gift.out.filter((q) => q !== o);
    const slot = slotFor(o.it);
    if (me && !me[slot]) { me[slot] = newItem(me, o.it, o.left); toast(why + ' You keep the ' + snackName(o.it).toLowerCase() + '.'); }
    else toast(why);
    pushPresence(true); renderItems(true);
  }
  function giftIngest(from, list) {
    for (const r of list.slice(0, 6)) {
      if (!Array.isArray(r) || r[0] !== myPeer) continue;
      const gid = String(r[1] == null ? '' : r[1]).slice(0, 16), id = String(r[2] == null ? '' : r[2]);
      if (!gid || !validItem(id)) continue;
      const key = from.id + '|' + gid;
      gift.acks.set(key, [from.id, gid, clock]);
      if (gift.seen.has(key)) continue;
      gift.seen.add(key);
      const left = clamp(Math.floor(num(r[3], portions(id))), 1, portions(id)), nm = snackName(id).toLowerCase(), slot = slotFor(id);
      if (me && !me[slot]) { me[slot] = newItem(me, id, left); toast(from.name + ' gave you ' + aOrAn(nm) + '!', 'good'); addLog('', from.name + ' gave you ' + aOrAn(nm) + '.', { sys: true }); }
      else if (gift.q.length < 3) { gift.q.push({ from: from.id, name: from.name, it: id, left }); toast(from.name + ' sent you ' + aOrAn(nm) + '. It\'s waiting until your hands are free.'); }
      pushPresence(true); renderItems(true);
    }
  }
  function giftAcks(from, list) {
    for (const r of list.slice(0, 10)) {
      if (!Array.isArray(r) || r[0] !== myPeer) continue;
      const o = gift.out.find((q) => q.to === from.id && q.g === String(r[1]));
      if (!o) continue;
      gift.out = gift.out.filter((q) => q !== o);
      toast(from.name + ' got your ' + snackName(o.it).toLowerCase() + '.', 'good');
      pushPresence(true);
    }
  }
  function giftTick() {
    for (const o of gift.out.slice()) if (clock - o.t > 90) giftBack(o, 'Couldn\'t reach ' + o.name + '.');
    for (const [k, a] of gift.acks) if (clock - a[2] > 60) gift.acks.delete(k);
    if (gift.q.length && me) {
      const g = gift.q[0], slot = slotFor(g.it);
      if (!me[slot]) {
        gift.q.shift(); me[slot] = newItem(me, g.it, g.left);
        toast(g.name ? 'Here\'s the ' + snackName(g.it).toLowerCase() + ' from ' + g.name + '.' : 'You grabbed the ' + snackName(g.it).toLowerCase() + '.', 'good');
        pushPresence(true); renderItems(true);
      }
    }
  }
  function renderItems(force) {
    const box = $('items'); if (!box) return;
    const rows = me && !sleptOpen ? ['hold', 'snack'].filter((k) => me[k]) : [];
    const busy = !!(me && me.sip && clock < me.sip.until);
    const sig = rows.map((k) => k + me[k].item + me[k].left).join('|') + (busy ? '*' : '');
    if (!force && sig === itemsSig) return;
    itemsSig = sig;
    box.hidden = !rows.length; box.textContent = '';
    if (!rows.length) { const gp = $('givePick'); if (gp) gp.hidden = true; }
    for (const k of rows) {
      const it = me[k], drink = isDrink(it.item), left = it.left == null ? portions(it.item) : it.left;
      const row = document.createElement('div'); row.className = 'it-row';
      const c = document.createElement('canvas'); c.width = 16; c.height = 16; (MENU_BY_ID.has(it.item) ? drawItemIcon : drawSnackIcon)(c.getContext('2d'), it.item);
      const tx = document.createElement('span'); tx.className = 'it-t';
      const b = document.createElement('b'); b.textContent = snackName(it.item);
      const sm = document.createElement('small'); sm.textContent = left + (drink ? (left === 1 ? ' sip' : ' sips') : (left === 1 ? ' bite' : ' bites')) + ' left';
      tx.append(b, sm);
      const use = document.createElement('button'); use.type = 'button'; use.className = 'pri'; use.textContent = drink ? 'Drink' : 'Eat'; use.disabled = busy;
      use.onclick = () => consume(k);
      const gv = document.createElement('button'); gv.type = 'button'; gv.textContent = 'Give'; gv.setAttribute('aria-haspopup', 'dialog');
      gv.onclick = () => openGive(k);
      row.append(c, tx, use, gv); box.append(row);
    }
  }
  function giveTargets() {
    return [...ents.values()].filter(canReceive).sort((a, b) => Math.hypot(a.x - me.x, a.y - me.y) - Math.hypot(b.x - me.x, b.y - me.y));
  }
  function openGive(slot) {
    const box = $('givePick'); if (!box || !me || !me[slot]) return;
    if (!box.hidden && box.dataset.slot === slot) { box.hidden = true; return; }
    box.dataset.slot = slot; box.textContent = '';
    const h = document.createElement('p'); h.textContent = 'Give your ' + snackName(me[slot].item).toLowerCase() + ' to'; box.append(h);
    const list = giveTargets();
    if (!list.length) { const q = document.createElement('p'); q.className = 'none'; q.textContent = 'Nobody else is here right now.'; box.append(q); }
    for (const e of list.slice(0, 8)) {
      const b = document.createElement('button'); b.type = 'button'; b.textContent = e.name + (e.kind === 'bot' ? ' (demo)' : '');
      b.onclick = () => { box.hidden = true; giveHeld(slot, e); };
      box.append(b);
    }
    box.hidden = false;
    const ib = $('items'); if (ib && !ib.hidden) box.style.bottom = Math.round(window.innerHeight - ib.getBoundingClientRect().top + 8) + 'px';
  }
  function closeGive() { const b = $('givePick'); if (b && !b.hidden) { b.hidden = true; return true; } return false; }
  function giveHeld(slot, e) {
    const it = me && me[slot]; if (!it) return;
    if (sendGift(e.id, it.item, it.left, false)) { me[slot] = null; if (me.sip && me.sip.slot === slot) me.sip = null; pushPresence(true); renderItems(true); hudStatus(); }
  }
  function buildFor(elId) {
    const el = $(elId); if (!el) return;
    el.textContent = ''; forPick = null;
    const list = me ? giveTargets() : [];
    if (!list.length) { el.hidden = true; return; }
    el.hidden = false;
    const lb = document.createElement('span'); lb.textContent = 'For'; el.append(lb);
    const chip = (id, label) => {
      const b = document.createElement('button'); b.type = 'button'; b.textContent = label; b.setAttribute('aria-pressed', String(id === null));
      b.onclick = () => { forPick = id; for (const x of el.querySelectorAll('button')) x.setAttribute('aria-pressed', String(x === b)); };
      el.append(b);
    };
    chip(null, 'Me');
    for (const e of list.slice(0, 6)) chip(e.id, e.name);
  }

  /* ================================ reactions above heads ================================ */
  // Pick one from the smiley button by the zoom keys, or press 1-8. Others see it above your head for a few
  // seconds (hidden for people in Focus mode, like chat).
  // reaction icons: 11x11 pixel maps ('.' clear, 'o' outline, letters = palette)
  const REACT_PAL = { o: '#2a1a12', w: '#fffaf0', r: '#e8506a', y: '#f6cf4f', s: '#f2c9a0', d: '#c99a70', b: '#8fb4e8', l: '#c9d2ff', c: '#6b3b22', k: '#e8643c', g: '#b8b2a4', m: '#8a2a2a', h: '#ffd0dc' };
  const REACTS = [
    { id: 'wave', n: 'Wave', map: ['.....o.....', '..o.osooo..', '.oso.osoo..', '.osoososos.', '.ososososo.', '.osssssso..', '..ossssso..', '..osssssoo.', '...osssso..', '....oooo...', '...........'] },
    { id: 'heart', n: 'Heart', map: ['...........', '.ooo...ooo.', 'orrro.orrro', 'orhrrorrrro', 'orrrrrrrrro', 'orrrrrrrrro', '.orrrrrrro.', '..orrrrro..', '...orrro...', '....oro....', '.....o.....'] },
    { id: 'thumb', n: 'Thumbs up', map: ['....oo.....', '...oso.....', '...osso....', '...osso....', 'ooo.ossooo.', 'obboosssso.', 'obboossdso.', 'obboosssso.', 'obboossdso.', 'obbooossso.', 'oooo.oooo..'] },
    { id: 'laugh', n: 'Haha', map: ['...ooooo...', '..oyyyyyo..', '.oyyyyyyyo.', 'oyoyoyoyoyo', 'oyyyyyyyyyo', 'oyyyyyyyyyo', 'oyommmmmoyo', 'oyomwwwmoyo', '.oyommmoyo.', '..oyoooyo..', '...ooooo...'] },
    { id: 'coffee', n: 'Coffee?', map: ['..g..g.....', '...g..g....', '..g..g.....', 'oooooooo...', 'owwwwwwooo.', 'owwkkwwo.o.', 'owwkkwwo.o.', 'owwwwwwooo.', '.owwwwwo...', 'ooooooooo..', '...........'] },
    { id: 'star', n: 'Nice!', map: ['.....o.....', '....oyo....', '....oyo....', 'oooooyooooo', '.oyyywyyyo.', '..oyyyyyo..', '..oyyyyyo..', '.oyyyoyyyo.', '.oyyo.oyyo.', 'oyoo...ooyo', 'oo.......oo'] },
    { id: 'q', n: 'Question', map: ['...ooooo...', '..obbbbbo..', '.obboooobo.', '.oboo..obo.', '..o...obbo.', '.....obbo..', '....obbo...', '....obo....', '....ooo....', '....obo....', '....ooo....'] },
    { id: 'zz', n: 'Tired', map: ['......oooo.', '......ollo.', '.......olo.', '......ollo.', 'ooooooooo..', 'olllllo....', 'oooollo....', '..ollo.....', '.olloooo...', 'olllllo....', 'ooooooo....'] },
  ];
  const REACT_BY_ID = new Map(REACTS.map((r) => [r.id, r]));
  function drawReact(c, id, x, y, cell) {
    const r = REACT_BY_ID.get(id); if (!r) return;
    for (let j = 0; j < 11; j++) { const row = r.map[j]; for (let i = 0; i < 11; i++) { const ch = row[i]; if (ch === '.' || !REACT_PAL[ch]) continue; c.fillStyle = REACT_PAL[ch]; c.fillRect(Math.round(x + i * cell), Math.round(y + j * cell), Math.ceil(cell), Math.ceil(cell)); } }
  }
  const RX_TIME = 4.2;
  let rxLast = -9;
  function react(id, who) {
    const e = who || me; if (!e || !REACT_BY_ID.has(id)) return false;
    if (e === me) {
      if (sleptOpen || clock - rxLast < 0.6) return false;
      rxLast = clock; me.rxTs = (Date.now() % 1e9) + 1;
      closeReactPick();
      pushPresence(true);
      tryf('bot.react', () => botsAnswer(id));
    }
    e.rx = { id, t: clock };
    return true;
  }
  function botsAnswer(id) {
    let best = null;
    for (const e of ents.values()) if (e.kind === 'bot' && e.pose !== 'sleep' && e.mode !== 'focus') { const d = Math.hypot(e.x - me.x, e.y - me.y); if (d < 6 && (!best || d < best[1])) best = [e, d]; }
    if (!best) return;
    const reply = { wave: 'wave', heart: 'heart', thumb: 'thumb', laugh: 'laugh', coffee: 'thumb', star: 'heart', q: 'thumb', zz: 'coffee' }[id];
    const b = best[0]; b.rxAt = clock + 0.7 + Math.random() * 0.8; b.rxNext = reply;
  }
  function rxTick() {
    for (const e of ents.values()) {
      if (e.kind !== 'bot') continue;
      if (e.rxNext && clock >= e.rxAt) { react(e.rxNext, e); e.rxNext = null; }
      else if (!e.rxNext && Math.random() < 0.25 / 60) { e.rxNext = e.pose === 'sit' && e.seat && e.seat.study ? pick(['star', 'zz', 'coffee', 'thumb']) : pick(['wave', 'laugh', 'heart', 'coffee']); e.rxAt = clock; }
    }
  }
  function drawRx(e, sx, top, u) {
    const r = e.rx; if (!r) return top;
    const age = clock - r.t; if (age > RX_TIME || age < 0) return top;
    if (e !== me && mode === 'focus') return top;
    const cell = Math.max(1, Math.round(2 * u)), sz = 11 * cell, pad = Math.round(4 * u);
    const rise = Math.round(Math.min(1, age / 0.25) * 4 * u), a = age > RX_TIME - 0.8 ? (RX_TIME - age) / 0.8 : Math.min(1, age / 0.15);
    const bw = sz + pad * 2, bh = sz + pad * 2, bx = Math.round(sx - bw / 2), by = Math.round(top - bh - rise);
    ctx.globalAlpha = Math.max(0, a);
    pxBox(bx, by, bw, bh, '#fff8ec', '#120b08');
    ctx.fillStyle = '#120b08'; ctx.fillRect(Math.round(sx - 2 * u), by + bh - u, Math.round(4 * u), Math.round(3 * u));
    ctx.fillStyle = '#fff8ec'; ctx.fillRect(Math.round(sx - u), by + bh - u, Math.round(2 * u), Math.round(2 * u));
    drawReact(ctx, r.id, bx + pad, by + pad, cell);
    ctx.globalAlpha = 1;
    return by - Math.round(3 * u);
  }
  function buildReactPick() {
    const box = $('reactPick'); if (!box || box.childElementCount) return;
    REACTS.forEach((r, k) => {
      const b = document.createElement('button'); b.type = 'button'; b.title = r.n + ' (' + (k + 1) + ')'; b.setAttribute('aria-label', r.n);
      const c = document.createElement('canvas'); c.width = 22; c.height = 22; drawReact(c.getContext('2d'), r.id, 0, 0, 2);
      b.append(c); b.onclick = () => react(r.id); box.append(b);
    });
  }
  function closeReactPick() { const b = $('reactPick'); if (b && !b.hidden) { b.hidden = true; const t = $('rxBtn'); if (t) t.setAttribute('aria-expanded', 'false'); return true; } return false; }
  function toggleReactPick() {
    const box = $('reactPick'); if (!box) return;
    buildReactPick();
    if (!box.hidden) { closeReactPick(); return; }
    box.hidden = false; $('rxBtn').setAttribute('aria-expanded', 'true');
  }

  /* ================================ cafe cats ================================ */
  function petCat(c, arrived) {
    if (!me || !SC.pets || !c) return;
    const cur = (SC.pets.cats() || []).find((q) => q.id === c.cat) || c;
    const d = Math.hypot(cur.x - me.x, cur.y - me.y);
    if (d > 1.9 && !arrived && !me.seat && !me.bed) {
      // walk to a free tile next to the cat, then pet it
      const ci = Math.floor(cur.x), cj = Math.floor(cur.y); let best = null;
      for (const [a, b] of [[0, 1], [1, 0], [0, -1], [-1, 0], [1, 1], [-1, 1], [1, -1], [-1, -1], [0, 0]]) { const i = ci + a, j = cj + b; if (walk(i, j)) { const k = Math.hypot(i + 0.5 - me.x, j + 0.5 - me.y); if (!best || k < best[2]) best = [i, j, k]; } }
      closeMenu();
      if (best && routeTo(me, best[0], best[1], { type: 'cat', cat: { cat: c.cat, name: c.name } })) return;
    }
    if (d > 3.2) { toast(c.name + ' is too far away to pet.'); return; }
    me.dir = SC.dirFromWorld(cur.x - me.x, cur.y - me.y);
    const line = SC.pets.pet(c.cat); if (line) toast(line);
  }

  /* ================================ rain ambience ================================ */
  // The rain sound starts on the first click or key press (browsers block audio before that). It is muffled
  // indoors, louder by an open door, and clear outside or in the garden. The button by the zoom keys mutes it.
  function savePref() { LS.set(K_PREF, JSON.stringify({ pomo: pomo.on, rain: rainSnd })); }
  const amb = () => SC.ambience || null;
  function ambKick() { if (rainSnd && amb()) amb().start(); }
  function ambInit() {
    if (modsFirst('soundButton', $('snd'))) return;     // a mod (fun.js) turns the button into a sound mixer
    const b = $('snd');
    const sync = () => { if (!b) return; b.setAttribute('aria-pressed', rainSnd ? 'true' : 'false'); b.title = rainSnd ? 'Rain sound on (click to mute)' : 'Rain sound off (click to turn on)'; b.setAttribute('aria-label', b.title); b.classList.toggle('off', !rainSnd); };
    if (b) b.onclick = () => { rainSnd = !rainSnd; savePref(); sync(); if (amb()) amb().setOn(rainSnd); toast(rainSnd ? 'Rain sound on.' : 'Rain sound off.'); };
    sync();
    if (amb() && !rainSnd) amb().setOn(false);
    window.addEventListener('pointerdown', ambKick, true); window.addEventListener('keydown', ambKick, true);
  }
  function outdoorness() {
    const w = world(); if (!me || !w || typeof w.openAir !== 'function') return 0;
    if (w.openAir(me.x, me.y) > 0) return 1;
    let near = 0;
    for (const [dx, dy] of [[1.2, 0], [-1.2, 0], [0, 1.2], [0, -1.2], [0.9, 0.9], [-0.9, 0.9], [0.9, -0.9], [-0.9, -0.9]]) if (w.openAir(me.x + dx, me.y + dy) > 0) near++;
    return near ? 0.35 : 0;
  }
  function ambTick() { if (amb()) amb().setOutdoor(sleptOpen ? 0 : outdoorness()); }

  /* ================================ boot ================================ */
  function boot() {
    tryf('loadSaved', loadSaved);
    tryf('indexWorld', indexWorld);
    resize(); window.addEventListener('resize', resize);
    buildMenu();
    setupGames();
    tryf('barista', setupBarista);
    tryf('bots', setupBots);
    mods('init', API);
    setMode('chill', true);
    hudAll();
    if (draft.name) { enter(draft.name); } else openCreator();
    window.addEventListener('pagehide', saveFocus);
    document.addEventListener('visibilitychange', () => { if (document.hidden) saveFocus(); });
    dmInit();
    tryf('ambience', ambInit);
    if ($('rxBtn')) $('rxBtn').onclick = toggleReactPick;
    connect();
    window.requestAnimationFrame(frame);
  }

  /* ================================ API for feature modules ================================ */
  // Passed to every mod's init(api) and available as SC.main.api. Getters read live state.
  const API = {
    get me() { return me; }, get ents() { return ents; }, get clock() { return clock; }, get mode() { return mode; },
    get focusSec() { return focusSec; }, get sessionSec() { return sessionSec; }, get weekSec() { return weekSec; }, get weekId() { return weekId; },
    get streak() { return curStreak(); }, get beans() { return beans; },
    get todaySec() { return streak.day === todayId() ? streak.daySec : 0; }, setTab: (t, toggle) => setTab(t, toggle),
    addBeans(n) { n = Math.floor(+n || 0); if (!n) return beans; beans = clamp(beans + n, 0, 1e7); saveBeans(); hudBeans(); return beans; },
    spendBeans(n) { n = Math.floor(+n || 0); if (n < 0 || beans < n) return false; beans -= n; saveBeans(); hudBeans(); return true; },
    get room() { return room; }, get myPeer() { return myPeer; }, get connected() { return connected; }, get sleptOpen() { return sleptOpen; },
    get MW() { return MW; }, get MH() { return MH; }, get spawn() { return SPAWN; },
    seats: () => SEATS, beds: () => BEDS, gameTables: () => GTABLES, inters: () => INTER, barista: () => BAR,
    seatById: (id) => seatById.get(String(id)) || null, bedById: (id) => bedById.get(String(id)) || null,
    walk, findPath, approachOf, zoneAt, zoneId: (s) => zid(s), viewFloor, floorOf, floorAt: flAt,
    routeTo: (e, i, j, goal) => routeTo(e, i, j, goal || null), goSeat, goBed, getUp, placeBed, placeSeat, freeBed, seatUser, bedUser, mkEnt, lookOf,
    toast, say, addLog, pushPresence, react: (id) => react(id), people: () => people(), cleanText, rankOf, RANKS,
    gcall, openCreator, setMode, logOff, wake, saveFocus: () => saveFocus(),
    get cv() { return cv; }, get ctx() { return ctx; }, get bctx() { return bctx; },
    get x0() { return x0; }, get y0() { return y0; }, get dS() { return dS; }, get dpr() { return dpr; }, get zoom() { return zoom; },
    toScr: (wx, wy) => toScr(wx, wy), screenToWorldPx: (cx, cy) => screenToWorldPx(cx, cy), pxBox, bubble, isMobile: () => isMobile(),
    PXF, BODYF, reduceMotion, $, clamp, warn,
    get wb() { return wb; }, wbEncode, wbDecode,    // whiteboard state + stroke codec (account.js saves strokes)
  };

  /* ================================ public + test hook ================================ */
  SC.main = {
    api: API,
    _test: {
      step(dt, n) { dt = dt || 1 / 30; n = n || 1; for (let k = 0; k < n; k++) step(dt); },
      skip(sec, dt) { dt = dt || 1 / 20; const n = Math.ceil(sec / dt); for (let k = 0; k < n; k++) step(dt); },
      render() { resize(); render(); },
      enter(name) { enter(name || 'Alex'); },
      get me() { return me; }, get ents() { return ents; }, get clock() { return clock; }, get bar() { return bar; },
      get mode() { return mode; }, get games() { return games; }, get room() { return room; },
      get sessionSec() { return sessionSec; }, get grace() { return grace; }, get focusSec() { return focusSec; },
      seats: () => SEATS, beds: () => BEDS, gameTables: () => GTABLES, barista: () => BAR, zoneId: (s) => zid(s),
      sit(seat) { const s = typeof seat === 'object' ? seat : seatById.get(String(seat)); return goSeat(me, s); },
      bed(bed) { const b = typeof bed === 'object' ? bed : bedById.get(String(bed)); return goBed(me, b); },
      walkTo(i, j) { return routeTo(me, i, j, null); },
      orderWalk() { return goOrder(me); },
      choose(id) { chooseItem(id); },
      openMenu, closeMenu, logOff, wake, setMode, openCreator, closeCreator, setTab, setZoom,
      say(t) { if (me) say(me, t); },
      clickWorld(x, y, z) { const [wx, wy] = SC.iso(x, y, z || 0); clickAt((wx - x0) * dS / dpr, (wy - y0) * dS / dpr); },
      hit(x, y, z) { const [wx, wy] = SC.iso(x, y, z || 0); return hitTest(wx, wy); },
      hover(i, j) { hover = [i, j]; },
      addFocusMinutes(m) { focusSec += m * 60; if (me) me.fm = Math.floor(focusSec / 60); },
      peer(id, presence, sameTab) { onPeers({ joined: [{ peer: id, presence, sameTab: !!sameTab, kind: 'viewer' }], updated: [], left: [] }); },
      peerLeave(id) { onPeers({ joined: [], updated: [], left: [{ peer: id }] }); },
      bot(name) { return ents.get('bot-' + String(name).toLowerCase()); },
      findPath, keepToasts(v) { keepToasts = !!v; }, toast,
      get beans() { return beans; }, setBeans(n) { beans = n; hudBeans(); },
      interact(kind, label) { const it = INTER.find((o) => o.kind === kind && (!label || o.label === label)); if (!it || !me) return false; act({ type: 'inter', item: it }); return true; },
      presence: () => presencePayload(), get myPeer() { return myPeer; },
      dm, dmSend, openDm, closeDm, openCard, closeCard, openVend, buyVend, placeCard,
      outdoorness, get rainSnd() { return rainSnd; }, petCat, busySeats, hoverCatSet(id) { hoverCat = id; },
      consume, giveHeld, sendGift, gift, openGive, renderItems, setFor(id) { forPick = id; }, newItem, react, toggleReactPick,
      zm, zmStart, zmKill, allAsleep, pressAlarm, zmPos, zmOn,
      wb, wbAdd, wbIngest, wbPresence, openBoard, closeBoard, wbTick() { wbTick(); }, wbPaintTex,
      owned, buyItem, wearable, liftOf, anchorOf, get shopFallback() { return shopFallback; }, get draft() { return draft; },
      streak, get weekSec() { return weekSec; }, get weekId() { return weekId; }, setWeek(id, sec) { weekId = id; weekSec = sec; }, rollCal, curStreak, hudRank() { rankKey = ''; hudRank(); },
    },
  };
  const start = () => {                    // the login screen (store not ready yet) holds the boot until the player is in
    if (SC.store && SC.store.isReady === false && typeof SC.store.ready === 'function') SC.store.ready().then(boot, boot); else boot();
  };
  if (document.getElementById('side') || document.readyState !== 'loading') start(); else document.addEventListener('DOMContentLoaded', start);
})(window.SC);
