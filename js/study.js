/* Study Cafe: study tools (owner: STUDY agent).
   The "Study" tab in the side panel (key T) holds three things:
   - a personal to-do list: ticking a task plays a small cheer above your head (confetti and a check mark)
   - a daily study goal (30 min to 4 hours) with a progress bar; reaching it pays bonus beans once a day
   - a shared focus timer for a study table: everyone sitting there starts and takes breaks together
   Saved in SC.store: studycafe.v5.todo = [{ id, t, d }] (d = when it was ticked, 0 = still to do),
                      studycafe.v5.goal = { min, paid, got, bonus } (paid = the day the bonus was paid).
   Presence (the 'cafe' object): td = id of my latest ticked to-do (a timestamp, sent for a few seconds, never the
   text), gl = the goal minutes I reached today, tt = [tableId, startTs, focusMin, breakMin] while I'm on a table
   timer. A table timer's phases come from its shared start time; if two start at once, the earliest start wins. */
window.SC = window.SC || {};
(function (SC) {
  'use strict';
  if (!SC.mods) return;
  const K_TODO = 'studycafe.v5.todo', K_GOAL = 'studycafe.v5.goal';
  const GOALS = [[30, 5], [60, 10], [120, 25], [180, 40], [240, 60]];   // goal minutes, bonus beans
  const PRESETS = [[25, 5], [50, 10]];                                     // table timer: focus, break minutes
  const MAX_TODO = 40, TODO_LEN = 80, CHEER_T = 2.2, TD_SEND = 8, TT_MAX_AGE = 12 * 3600e3;
  const clk = { skew: 0 };                    // tests move the study clock along with the simulation
  const now = () => Date.now() + clk.skew;
  const pad2 = (n) => String(n).padStart(2, '0');
  const today = () => { const d = new Date(); return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); };
  const goalName = (m) => (m < 60 ? m + ' minutes' : m === 60 ? '1 hour' : m / 60 + ' hours');
  const goalShort = (m) => (m < 60 ? m + 'm' : m / 60 + 'h');
  const bonusOf = (m) => { const g = GOALS.find((x) => x[0] === m); return g ? g[1] : 0; };
  const fmtMin = (sec) => { const m = Math.floor(sec / 60); return m < 60 ? m + 'm' : Math.floor(m / 60) + 'h' + (m % 60 ? ' ' + (m % 60) + 'm' : ''); };
  const fmtClock = (s) => { s = Math.max(0, Math.floor(s)); return Math.floor(s / 60) + ':' + pad2(s % 60); };
  const rid = () => Math.random().toString(36).slice(2, 9);
  const hash = (x) => { const s = Math.sin(x * 12.9898) * 43758.5453; return s - Math.floor(s); };
  const $ = (id) => document.getElementById(id);
  let api = null;

  function sget(k, fb) { try { return SC.store ? SC.store.get(k, fb) : fb; } catch (e) { return fb; } }
  function sset(k, v) { try { if (SC.store) SC.store.set(k, v); } catch (e) { /* not saved */ } }
  const clean = (t) => (api && api.cleanText ? api.cleanText(String(t == null ? '' : t), TODO_LEN) : String(t == null ? '' : t).replace(/\s+/g, ' ').trim().slice(0, TODO_LEN));

  /* ------------------------------------------------------------------ to-do list */
  let todos = [];
  function loadTodos() {
    const a = sget(K_TODO, []);
    todos = (Array.isArray(a) ? a : []).filter((o) => o && typeof o.t === 'string' && clean(o.t)).slice(0, MAX_TODO)
      .map((o) => ({ id: String(o.id || rid()).slice(0, 12), t: clean(o.t), d: +o.d > 0 ? Math.floor(+o.d) : 0 }));
  }
  const saveTodos = () => sset(K_TODO, todos);
  function addTodo(text) {
    const t = clean(text); if (!t) return false;
    if (todos.length >= MAX_TODO) { api.toast('Your list is full. Clear the finished tasks first.'); return false; }
    todos.push({ id: rid(), t, d: 0 }); saveTodos(); renderTodos(); return true;
  }
  function tickTodo(id, on) {
    const o = todos.find((x) => x.id === id); if (!o) return false;
    if (on === undefined) on = !o.d;
    if (!!o.d === !!on) return false;
    o.d = on ? Date.now() : 0; saveTodos(); renderTodos();
    if (on) cheerMe();
    return true;
  }
  function delTodo(id) { const k = todos.findIndex((x) => x.id === id); if (k < 0) return false; todos.splice(k, 1); saveTodos(); renderTodos(); return true; }
  function clearDone() { const n = todos.length; todos = todos.filter((x) => !x.d); if (todos.length !== n) { saveTodos(); renderTodos(); } }

  /* ------------------------------------------------------------------ the cheer above your head */
  let tdTs = 0, tdAt = -1e9;
  function cheer(e, k) { if (e) e.stCheer = { t: api.clock, k, s: Math.random() * 1000 }; }
  function cheerMe() {
    const me = api.me; if (!me) return;
    cheer(me, 'todo'); tdTs = (Date.now() % 1e9) + 1; tdAt = api.clock;
    api.pushPresence(true);
  }
  // 11x11 pixel icons, drawn like the reaction icons (k outline, g/G green, y/Y gold)
  const ICONS = {
    todo: ['...........', '........kkk', '.......kGgk', '......kGgk.', '.kkk.kGgk..', 'kGggkGgk...', '.kGgggk....', '..kGgk.....',
      '...kk......', '...........', '...........'],
    goal: ['.....k.....', '....kYk....', '....kyk....', 'kkkkyyykkkk', 'kYyyyyyyyyk', '.kyyyyyyyk.', '..kyyyyyk..', '..kyykyyk..',
      '.kyyk.kyyk.', '.kyk...kyk.', '.kk.....kk.'],
  };
  const ICOL = { k: '#120b08', g: '#4f9a5e', G: '#8fd19a', y: '#f2b33d', Y: '#fff1a8' };
  const CONF = ['#e8643c', '#8fbf98', '#f2c14b', '#93c3ea', '#eba5b8', '#fff8ec'];
  function drawIcon(c, rows, x, y, cell) {
    for (let r = 0; r < rows.length; r++) for (let q = 0; q < rows[r].length; q++) {
      const col = ICOL[rows[r][q]]; if (col) { c.fillStyle = col; c.fillRect(x + q * cell, y + r * cell, cell, cell); }
    }
  }
  function drawCheer(e, ctx, sx, u, top) {
    const ch = e.stCheer; if (!ch) return top;
    const age = api.clock - ch.t;
    if (age > CHEER_T || age < 0) { if (age > CHEER_T) e.stCheer = null; return top; }
    const cell = Math.max(1, Math.round(2 * u)), sz = 11 * cell, pad = Math.round(4 * u);
    const rise = Math.round(Math.min(1, age / 0.25) * 4 * u), a = age > CHEER_T - 0.6 ? (CHEER_T - age) / 0.6 : Math.min(1, age / 0.12);
    const bw = sz + pad * 2, bh = bw, bx = Math.round(sx - bw / 2), by = Math.round(top - bh - rise);
    ctx.globalAlpha = Math.max(0, a);
    api.pxBox(bx, by, bw, bh, '#fff8ec', '#120b08');
    ctx.fillStyle = '#120b08'; ctx.fillRect(Math.round(sx - 2 * u), by + bh - u, Math.round(4 * u), Math.round(3 * u));
    ctx.fillStyle = '#fff8ec'; ctx.fillRect(Math.round(sx - u), by + bh - u, Math.round(2 * u), Math.round(2 * u));
    drawIcon(ctx, ICONS[ch.k] || ICONS.todo, bx + pad, by + pad, cell);
    if (!api.reduceMotion) {                  // a burst of pixel confetti that flutters down
      const cx = bx + bw / 2, cy = by + bh / 2, t = Math.min(age, 2);
      ctx.globalAlpha = Math.max(0, Math.min(1, (CHEER_T - age) / 0.9));
      for (let k = 0; k < 18; k++) {
        const r1 = hash(ch.s + k * 7.13), r2 = hash(ch.s + k * 3.71 + 1), r3 = hash(ch.s * 1.3 + k);
        const ang = -Math.PI / 2 + (r1 - 0.5) * 2.8, sp = (55 + r2 * 60) * u, drag = 1 - Math.min(0.6, t * 0.35);
        const px = cx + Math.cos(ang) * sp * t * drag, py = cy + Math.sin(ang) * sp * t * drag + 26 * u * t * t;
        const flip = (Math.floor(age * 9 + r3 * 4) & 1) === 1;
        ctx.fillStyle = CONF[k % CONF.length];
        ctx.fillRect(Math.round(px), Math.round(py), flip ? cell : cell * 2, flip ? cell * 2 : cell);
      }
    }
    ctx.globalAlpha = 1;
    return by - Math.round(3 * u);
  }

  /* ------------------------------------------------------------------ daily goal */
  let goal = { min: 0, paid: '', got: 0, bonus: 0 };
  function loadGoal() {
    const g = sget(K_GOAL, null) || {};
    goal = {
      min: GOALS.some((x) => x[0] === g.min) ? g.min : 0,
      paid: typeof g.paid === 'string' ? g.paid.slice(0, 10) : '',
      got: GOALS.some((x) => x[0] === g.got) ? g.got : 0,
      bonus: Math.max(0, Math.min(60, Math.floor(+g.bonus || 0))),
    };
  }
  const saveGoal = () => sset(K_GOAL, goal);
  const paidToday = () => goal.paid === today();
  function setGoal(m) {
    if (!GOALS.some((x) => x[0] === m)) return false;
    goal.min = m; saveGoal(); renderGoal(); goalTick();
    return true;
  }
  function goalTick() {
    if (!api || !api.me || !goal.min || paidToday()) return;
    if ((api.todaySec || 0) < goal.min * 60) return;
    const b = bonusOf(goal.min);
    goal.paid = today(); goal.got = goal.min; goal.bonus = b; saveGoal();
    api.addBeans(b);
    cheer(api.me, 'goal');
    api.toast('Goal reached: ' + goalName(goal.min) + ' of focus today! +' + b + ' beans', 'rank');
    api.addLog('', 'You reached your study goal: ' + goalName(goal.min) + ' today. +' + b + ' bonus beans!', { sys: true });
    api.pushPresence(true); renderGoal();
  }

  /* ------------------------------------------------------------------ study tables */
  let tables = null;                          // table id -> { id, seats, x, y, z }
  const seatTable = new Map();                // seat id -> table
  function buildTables() {
    tables = new Map(); seatTable.clear();
    const ss = (api.seats() || []).filter((s) => s && s.study && s.table && !s.gameTable && s.kind !== 'stool');
    const fl = (p) => (SC.world && SC.world.floorAt ? SC.world.floorAt(p.x, p.y) : 0);
    const par = ss.map((_, k) => k), find = (k) => (par[k] === k ? k : (par[k] = find(par[k])));
    for (let a = 0; a < ss.length; a++) for (let b = a + 1; b < ss.length; b++) {
      const A = ss[a].table, B = ss[b].table;   // seats whose table spots touch share a table
      if (Math.abs(A.x - B.x) <= 1.05 && Math.abs(A.y - B.y) <= 1.05 && fl(A) === fl(B)) par[find(a)] = find(b);
    }
    const groups = new Map();
    ss.forEach((s, k) => { const r = find(k); if (!groups.has(r)) groups.set(r, []); groups.get(r).push(s); });
    for (const g of groups.values()) {
      if (g.length < 2) continue;             // a desk for one is not a shared table
      g.sort((p, q) => (String(p.id) < String(q.id) ? -1 : 1));
      let x = 0, y = 0, z = 0;
      for (const s of g) { x += s.table.x; y += s.table.y; z = Math.max(z, +s.table.z || 0); }
      const t = { id: String(g[0].id), seats: g, x: x / g.length, y: y / g.length, z };
      tables.set(t.id, t); for (const s of g) seatTable.set(String(s.id), t);
    }
  }
  const tableOf = (seat) => { if (!tables) buildTables(); return seat ? seatTable.get(String(seat.id)) || null : null; };
  function myTable() { const me = api && api.me; return me && me.pose === 'sit' && me.seat && !api.sleptOpen ? tableOf(me.seat) : null; }

  /* ------------------------------------------------------------------ table timer */
  const tt = { cur: null, off: null, key: '', signs: new Map(), acc: 0 };
  const cmpTT = (a, b) => (a.start - b.start) || (a.f - b.f);
  const sameTT = (a, b) => (!a && !b) || (!!a && !!b && a.table === b.table && a.start === b.start && a.f === b.f && a.b === b.b);
  function validTT(v) {
    if (!Array.isArray(v) || v.length !== 4 || typeof v[0] !== 'string') return null;
    if (!tables) buildTables();
    const id = v[0].slice(0, 60), s = Math.round(+v[1]), f = v[2], b = v[3];
    if (!tables.has(id) || !isFinite(s) || !PRESETS.some((p) => p[0] === f && p[1] === b)) return null;
    const n = now(); if (s > n + 600e3 || s < n - TT_MAX_AGE) return null;
    return { table: id, start: s, f, b };
  }
  function phaseOf(t, at) {
    const fm = t.f * 60e3, per = (t.f + t.b) * 60e3, el = Math.max(0, at - t.start);
    const n = Math.floor(el / per), r = el - n * per;
    return r < fm ? { phase: 'focus', left: (fm - r) / 1000, n, frac: r / fm } : { phase: 'break', left: (per - r) / 1000, n, frac: (r - fm) / (per - fm) };
  }
  function earliestAt(id, skipStart) {        // the table's running timer, as everyone else there sees it
    let best = null;
    for (const e of api.ents.values()) {
      const p = e !== api.me ? e.stTt : null;
      if (p && p.table === id && p.start !== skipStart && (!best || cmpTT(p, best) < 0)) best = p;
    }
    return best;
  }
  function onTimer() { if (!tt.cur) return 0; let n = 1; for (const e of api.ents.values()) if (e !== api.me && sameTT(e.stTt, tt.cur)) n++; return n; }
  function focusOn() { if (api.mode !== 'focus' && typeof api.setMode === 'function') api.setMode('focus', true); }
  function startTimer(f, b) {
    const table = myTable(); if (!table) { api.toast('Sit at a study table first.'); return false; }
    const pre = PRESETS.find((p) => p[0] === f && p[1] === b) || PRESETS[0];
    audio(true);
    tt.off = null;
    const run = earliestAt(table.id, null);  // a timer already runs here: join it instead
    const prev = tt.cur;
    tt.cur = run ? { table: run.table, start: run.start, f: run.f, b: run.b } : { table: table.id, start: now(), f: pre[0], b: pre[1] };
    tt.key = '';
    if (!sameTT(prev, tt.cur)) joined(!run);
    ttUpdate(); api.pushPresence(true); render();
    return true;
  }
  function leaveTimer() {
    if (!tt.cur) return false;
    tt.off = { table: tt.cur.table, start: tt.cur.start }; tt.cur = null; tt.key = '';
    api.toast('You left the table timer. Your own focus timer is back.');
    ttUpdate(); api.pushPresence(true); render();
    return true;
  }
  function joined(mine) {
    const c = tt.cur; if (!c) return;
    focusOn();
    api.toast(mine ? 'Table timer started: ' + c.f + ' min focus, ' + c.b + ' min break. Everyone at this table is on it.'
      : 'You joined the table timer: ' + c.f + ' min focus, ' + c.b + ' min break, together.', 'good');
    chime('start');
  }
  function switched(p) {
    chime(p.phase);
    if (p.phase === 'break') api.toast('Break time for the whole table! ' + tt.cur.b + ' minutes. You can get up and stretch.', 'good');
    else { api.toast('Break\'s over. Focus time, together!', 'good'); if (myTable()) focusOn(); }
  }
  function ttUpdate() {
    const me = api && api.me; if (!me) return;
    if (!tables) buildTables();
    const n = now(), table = myTable(), prev = tt.cur;
    if (tt.off && (!table || table.id !== tt.off.table)) tt.off = null;
    let next = null;
    if (table) {
      next = earliestAt(table.id, tt.off ? tt.off.start : null);
      if (prev && prev.table === table.id && (!next || cmpTT(prev, next) <= 0)) next = prev;
    } else if (prev && me.pose !== 'sit' && !api.sleptOpen && phaseOf(prev, n).phase === 'break') next = prev;   // stretching your legs on a break
    if (next && n - next.start > TT_MAX_AGE) next = null;
    if (!sameTT(prev, next)) {
      tt.cur = next ? { table: next.table, start: next.start, f: next.f, b: next.b } : null; tt.key = '';
      if (next && !prev) joined(false);
      else if (!next && prev) api.toast(!table && phaseOf(prev, n).phase === 'focus' ? 'The break is over and you were away from the table, so you left its timer.' : 'You left the table timer.');
      else if (next && prev && next.table === prev.table) api.toast('Two timers started at once here, so everyone follows the one that started first.');
      else if (next && prev) joined(false);
      api.pushPresence(true); render();
    }
    if (tt.cur) {
      const p = phaseOf(tt.cur, n), key = p.n + p.phase;
      if (tt.key && key !== tt.key) switched(p);
      tt.key = key;
    }
    tt.signs.clear();                         // a sign floats over every table that has a timer
    for (const e of api.ents.values()) {
      const p = e === me ? tt.cur : e.stTt; if (!p) continue;
      const s = tt.signs.get(p.table); if (!s || cmpTT(p, s) < 0) tt.signs.set(p.table, p);
    }
    document.body.classList.toggle('st-tt', !!tt.cur);
  }

  /* a soft two-tone chime (Web Audio, no music) */
  let ac = null;
  function audio(create) {
    try {
      if (!ac && create) { const AC = window.AudioContext || window.webkitAudioContext; if (AC) ac = new AC(); }
      if (ac && ac.state === 'suspended') ac.resume();
    } catch (e) { ac = null; }
    return ac;
  }
  function chime(kind) {
    const a = audio(true); if (!a || a.state === 'closed') return;
    try {
      const t0 = a.currentTime + 0.03, notes = kind === 'break' ? [880, 659.25] : kind === 'focus' ? [659.25, 880] : [783.99];
      const out = a.createGain(); out.gain.value = 1; out.connect(a.destination);
      notes.forEach((f, k) => {
        const t = t0 + k * 0.3;
        for (const [mul, vol] of [[1, 0.06], [2.76, 0.01]]) {    // the note and a faint bell overtone
          const o = a.createOscillator(), g = a.createGain();
          o.type = 'sine'; o.frequency.value = f * mul;
          g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.015); g.gain.exponentialRampToValueAtTime(0.0001, t + 1.4);
          o.connect(g); g.connect(out); o.start(t); o.stop(t + 1.5);
        }
      });
      tt.chimes = (tt.chimes || 0) + 1;
    } catch (e) { /* no sound */ }
  }

  /* the timer sign floating over a table: drawn after the lighting, so it glows a little like a real timer */
  const DIG = { 0: '111101101101111', 1: '010110010010111', 2: '111001111100111', 3: '111001111001111', 4: '101101111001001',
    5: '111100111001111', 6: '111100111101111', 7: '111001010010010', 8: '111101111101111', 9: '111101111001111' };
  const SIGN_ICON = {
    focus: ['..g..', '.rgr.', 'rrwrr', 'rrrrr', '.rrr.'],
    break: ['.s.s.', '..s..', 'cccc.', 'ccccc', '.ccc.'],
  };
  const SCOL = { g: '#4f9a5e', r: '#e8643c', w: '#ffd2bd', s: '#c9b9a6', c: '#8fbf98' };
  function drawSign(b, cx, cy, p) {
    const txt = fmtClock(p.left), ink = '#3b2417';
    let tw = 0; for (const ch of txt) tw += (ch === ':' ? 1 : 3) + 1; tw -= 1;
    const w = 5 + 3 + tw + 6, h = 12, x = Math.round(cx - w / 2), y = Math.round(cy - h);
    b.fillStyle = 'rgba(0,0,0,.28)'; b.fillRect(x + 1, y + h, w - 2, 1);
    b.fillStyle = '#120b08'; b.fillRect(x + 1, y, w - 2, h); b.fillRect(x, y + 1, w, h - 2);
    b.fillStyle = '#fff8ec'; b.fillRect(x + 1, y + 1, w - 2, h - 2);
    const ic = SIGN_ICON[p.phase];
    for (let r = 0; r < 5; r++) for (let q = 0; q < 5; q++) { const c = SCOL[ic[r][q]]; if (c) { b.fillStyle = c; b.fillRect(x + 3 + q, y + 2 + r, 1, 1); } }
    let tx = x + 3 + 5 + 3;
    b.fillStyle = ink;
    for (const ch of txt) {
      if (ch === ':') { b.fillRect(tx, y + 3, 1, 1); b.fillRect(tx, y + 5, 1, 1); tx += 2; continue; }
      const m = DIG[ch]; for (let k = 0; k < 15; k++) if (m[k] === '1') b.fillRect(tx + (k % 3), y + 2 + Math.floor(k / 3), 1, 1);
      tx += 4;
    }
    const bw = w - 6;                         // how far into this focus block or break we are
    b.fillStyle = '#e9d6bb'; b.fillRect(x + 3, y + h - 3, bw, 1);
    b.fillStyle = p.phase === 'focus' ? '#e8643c' : '#5f8f6a'; b.fillRect(x + 3, y + h - 3, Math.max(1, Math.round(bw * p.frac)), 1);
  }

  /* ------------------------------------------------------------------ the Study tab */
  let ui = null, timerKey = '';
  const GOAL_TXT = { 30: '30m', 60: '1h', 120: '2h', 180: '3h', 240: '4h' };
  function buildUI() {
    const side = $('side'); if (!side || $('studyCard')) return;
    const tabs = side.querySelector('.tabs');
    const btn = document.createElement('button');
    btn.type = 'button'; btn.id = 'studyTab'; btn.setAttribute('role', 'tab'); btn.dataset.tab = 'study'; btn.setAttribute('aria-selected', 'false');
    btn.title = 'Study: to-dos, today\'s goal and a table timer (T)'; btn.textContent = 'Study';
    btn.addEventListener('click', () => api.setTab('study', true));
    if (tabs) tabs.append(btn);
    const sec = document.createElement('section');
    sec.className = 'card sec study'; sec.dataset.sec = 'study'; sec.id = 'studyCard';
    sec.innerHTML =
      '<div class="st-blk"><h3>To-do list <small id="stTodoN"></small></h3>' +
      '<form class="st-add" id="stAdd"><input id="stIn" maxlength="' + TODO_LEN + '" placeholder="Add a task…" autocomplete="off" aria-label="New task"><button type="submit">Add</button></form>' +
      '<ul class="st-list" id="stList"></ul><p class="st-note" id="stEmpty">Add what you want to get done, then tick it off for a little cheer.</p>' +
      '<button type="button" class="st-clear" id="stClear" hidden>Clear finished</button></div>' +
      '<div class="st-blk"><h3>Today\'s goal <small id="stGoalN"></small></h3>' +
      '<div class="st-goals" id="stGoals" role="group" aria-label="Daily study goal">' +
      GOALS.map((g) => '<button type="button" data-min="' + g[0] + '" aria-pressed="false" title="' + goalName(g[0]) + ' a day: +' + g[1] + ' beans">' + GOAL_TXT[g[0]] + '</button>').join('') + '</div>' +
      '<div class="bar st-bar" role="progressbar" aria-label="Progress to today\'s goal" aria-valuemin="0" aria-valuemax="100" id="stGoalBarW"><i id="stGoalBar"></i></div>' +
      '<p class="st-note" id="stGoalNote"></p></div>' +
      '<div class="st-blk"><h3>Table timer <small id="stTimerN"></small></h3><div id="stTimer" class="st-timer"></div></div>';
    side.insertBefore(sec, $('rankCard') || side.firstElementChild.nextSibling);
    ui = sec;
    try {                                     // the ticked box uses the same pixel check as the cheer
      const c = document.createElement('canvas'); c.width = 22; c.height = 22; drawIcon(c.getContext('2d'), ICONS.todo, 0, 0, 2);
      sec.style.setProperty('--st-check', 'url(' + c.toDataURL() + ')');
    } catch (e) { /* plain box */ }
    $('stAdd').addEventListener('submit', (ev) => { ev.preventDefault(); const i = $('stIn'); if (addTodo(i.value)) i.value = ''; });
    $('stList').addEventListener('click', (ev) => {
      const li = ev.target.closest && ev.target.closest('li[data-id]'); if (!li) return;
      if (ev.target.closest('.st-del')) delTodo(li.dataset.id);
      else if (ev.target.closest('.st-chk,.st-txt')) tickTodo(li.dataset.id);
    });
    $('stClear').addEventListener('click', clearDone);
    $('stGoals').addEventListener('click', (ev) => { const b = ev.target.closest && ev.target.closest('button[data-min]'); if (b) setGoal(+b.dataset.min); });
    $('stTimer').addEventListener('click', (ev) => {
      const b = ev.target.closest && ev.target.closest('button[data-tt]'); if (!b) return;
      const v = b.dataset.tt;
      if (v === 'leave') leaveTimer();
      else if (v === 'join') { tt.off = null; audio(true); ttUpdate(); render(); }
      else { const p = PRESETS.find((x) => String(x[0]) === v); if (p) startTimer(p[0], p[1]); }
    });
    render();
  }
  function renderTodos() {
    if (!ui) return;
    const list = $('stList'); list.textContent = '';
    for (const o of todos) {
      const li = document.createElement('li'); li.dataset.id = o.id; if (o.d) li.className = 'done';
      const c = document.createElement('button'); c.type = 'button'; c.className = 'st-chk'; c.setAttribute('role', 'checkbox');
      c.setAttribute('aria-checked', String(!!o.d)); c.setAttribute('aria-label', (o.d ? 'Done: ' : 'To do: ') + o.t);
      const s = document.createElement('span'); s.className = 'st-txt'; s.textContent = o.t;
      const x = document.createElement('button'); x.type = 'button'; x.className = 'st-del'; x.setAttribute('aria-label', 'Delete ' + o.t); x.title = 'Delete'; x.textContent = '×';
      li.append(c, s, x); list.append(li);
    }
    const done = todos.filter((o) => o.d).length;
    $('stTodoN').textContent = todos.length ? done + ' of ' + todos.length + ' done' : '';
    $('stEmpty').hidden = todos.length > 0;
    $('stClear').hidden = !done;
  }
  function renderGoal() {
    if (!ui) return;
    const sec = api.todaySec || 0, m = goal.min, paid = paidToday();
    for (const b of $('stGoals').children) b.setAttribute('aria-pressed', String(+b.dataset.min === m));
    const f = m ? Math.min(1, sec / (m * 60)) : 0;
    $('stGoalBar').style.width = Math.round(f * 100) + '%';
    $('stGoalBarW').setAttribute('aria-valuenow', String(Math.round(f * 100)));
    $('stGoalBarW').hidden = !m;
    $('stGoalN').textContent = m ? fmtMin(sec) + ' of ' + goalShort(m) : fmtMin(sec) + ' today';
    $('stGoalNote').textContent = !m ? 'Pick a goal for today. Reach it to earn bonus beans.'
      : paid && goal.got === m ? 'Goal reached today! You earned +' + goal.bonus + ' bonus beans.'
        : paid ? 'You already earned today\'s bonus (+' + goal.bonus + ' beans). Keep going!'
          : 'Focus at a study seat to fill the bar. +' + bonusOf(m) + ' beans when you reach it.';
    ui.classList.toggle('st-won', paid && goal.got === m);
  }
  function renderTimer() {
    if (!ui) return;
    const box = $('stTimer'), table = myTable(), n = now();
    const run = table && !tt.cur ? earliestAt(table.id, null) : null;
    const key = tt.cur ? 'on' : !table ? 'away' : run ? 'join' : 'start';
    if (key !== timerKey) {
      timerKey = key;
      box.innerHTML = key === 'away' ? '<p class="st-note">Sit at a study table to start a shared timer. Everyone sitting there starts and takes breaks together.</p>'
        : key === 'start' ? '<p class="st-note">Start a timer for this table. Anyone who sits here joins it.</p><div class="st-row"><button type="button" data-tt="25">Start 25/5</button><button type="button" data-tt="50">Start 50/10</button></div>'
          : key === 'join' ? '<p class="st-note" id="stRun"></p><div class="st-row"><button type="button" data-tt="join" class="pri">Join the timer</button></div>'
            : '<div class="st-clock" id="stClock"><span id="stPhase">Focus</span><b id="stLeft">0:00</b></div><div class="bar st-bar"><i id="stTBar"></i></div><p class="st-note" id="stWho"></p><div class="st-row"><button type="button" data-tt="leave">Leave timer</button></div>';
    }
    if (key === 'join') { const p = phaseOf(run, n); $('stRun').textContent = 'This table has a ' + run.f + '/' + run.b + ' timer running (' + (p.phase === 'focus' ? 'focus' : 'break') + ', ' + fmtClock(p.left) + ' left).'; }
    if (key === 'on') {
      const p = phaseOf(tt.cur, n), k = onTimer();
      $('stClock').classList.toggle('brk', p.phase === 'break');
      $('stPhase').textContent = p.phase === 'focus' ? 'Focus together' : 'Break together';
      $('stLeft').textContent = fmtClock(p.left);
      $('stTBar').style.width = Math.round(p.frac * 100) + '%';
      $('stWho').textContent = (k > 1 ? k + ' people on this timer' : 'Just you so far') + ' · ' + tt.cur.f + ' min focus, ' + tt.cur.b + ' min break';
    }
    $('stTimerN').textContent = tt.cur ? (phaseOf(tt.cur, n).phase === 'focus' ? 'focus' : 'break') : '';
  }
  function render() { renderTodos(); renderGoal(); renderTimer(); }
  const tabOn = () => !!(ui && ui.classList.contains('on'));
  function toggleTab() {
    if (!ui) return;
    if (tabOn()) { if (api.isMobile()) api.setTab('study', true); else api.setTab('rank'); }
    else api.setTab('study');
  }

  /* ------------------------------------------------------------------ hooks */
  let liveT = 0;
  const mod = {
    init(a) {
      api = a;
      loadTodos(); loadGoal(); buildTables(); buildUI();
      if (SC.store && typeof SC.store.onChange === 'function') SC.store.onChange((k) => {
        if (!k || k === K_TODO) { loadTodos(); renderTodos(); }
        if (!k || k === K_GOAL) { loadGoal(); renderGoal(); }
      });
      const unlock = () => { if (tt.cur || ac) audio(true); };
      document.addEventListener('pointerdown', unlock, true); document.addEventListener('keydown', unlock, true);
    },
    enter() { render(); },
    step(dt) {
      tt.acc += dt; liveT += dt;
      if (tt.acc >= 0.25) { tt.acc = 0; ttUpdate(); }
      if (liveT >= 1) { liveT = 0; goalTick(); renderGoal(); renderTimer(); }
    },
    presence(c) {
      if (tdTs && api.clock - tdAt < TD_SEND) c.td = tdTs;
      if (paidToday() && goal.got) c.gl = goal.got;
      if (tt.cur) c.tt = [tt.cur.table, tt.cur.start, tt.cur.f, tt.cur.b];
    },
    peer(e, d) {
      const td = d.td;
      if (typeof td === 'number' && isFinite(td) && td !== e.stTd) { e.stTd = td; if (e.seenFirst) cheer(e, 'todo'); }
      const gl = Number.isInteger(d.gl) && d.gl > 0 && d.gl <= 1440 ? d.gl : 0;
      if (gl !== (e.stGl || 0)) {
        if (gl && e.seenFirst) { cheer(e, 'goal'); api.addLog('', e.name + ' reached their study goal: ' + goalName(gl) + ' today!', { sys: true }); }
        e.stGl = gl;
      }
      e.stTt = validTT(d.tt);
    },
    aboveHead(e, ctx, sx, u, top) { return drawCheer(e, ctx, sx, u, top); },
    lighting(b, view) {
      if (!tt.signs.size || !tables) return;
      const vf = typeof api.viewFloor === 'function' ? api.viewFloor() : 0, n = now();
      for (const [id, t] of tt.signs) {
        const tb = tables.get(id); if (!tb) continue;
        if (SC.world && SC.world.floorAt && SC.world.floorAt(tb.x, tb.y) !== vf) continue;
        const bob = api.reduceMotion ? 0 : Math.round(Math.sin(api.clock * 2.2) * 0.8);
        const [px, py] = SC.iso(tb.x, tb.y, tb.z + 58);
        if (px < view.x0 - 60 || px > view.x1 + 60 || py < view.y0 - 40 || py > view.y1 + 60) continue;
        drawSign(b, px, py + bob, phaseOf(t, n));
      }
    },
    focusTimer() {
      if (!tt.cur) return null;
      const p = phaseOf(tt.cur, now());
      return { phase: p.phase, left: p.left, label: p.phase === 'focus' ? 'Table focus' : 'Table break' };
    },
    key(k) { if (k !== 't' || !api || !api.me) return false; toggleTab(); return true; },
  };
  SC.mods.add('study', mod);

  SC.study = {
    get todos() { return todos.map((o) => Object.assign({}, o)); }, addTodo, tickTodo, delTodo, clearDone,
    get goal() { return Object.assign({}, goal); }, setGoal, goals: GOALS.map((g) => g.slice()),
    tables: () => { if (!tables) buildTables(); return tables; }, tableOf, myTable,
    get timer() { return tt.cur ? Object.assign({}, tt.cur) : null; }, phase: () => (tt.cur ? phaseOf(tt.cur, now()) : null),
    startTimer, leaveTimer, joinTimer() { tt.off = null; ttUpdate(); render(); }, get signs() { return new Map(tt.signs); },
    get chimes() { return tt.chimes || 0; }, now, toggleTab, update() { ttUpdate(); render(); },
    _clk: clk,
  };
})(window.SC);
