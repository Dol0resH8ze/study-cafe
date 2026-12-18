/* Study Cafe: fun (owner: FUN agent).
   - Arcade high score boards: every cabinet keeps its own top 10 per game (SC.cloud), shown over the arcade
     screen on the title and game over screens.
   - Sound choices next to the rain: a small mixer behind the #snd button (see js/ambience.js).
   - The power cut easter egg: a shared, rare blackout where only candles light the cafe.
   Registers with SC.mods.add('fun', { ...hooks }); see js/mods.js and PLAN.md. */
window.SC = window.SC || {};
(function (SC) {
  'use strict';
  if (!SC.mods) return;
  let api = null;
  const A = () => api || (SC.main && SC.main.api) || null;
  SC.fun = SC.fun || {};
  function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }

  /* ================================ arcade high score boards ================================ */
  const board = { seq: 0, last: null };
  function playerName() {
    const a = A(), me = a && a.me;
    return (me && me.name) || (SC.cloud && SC.cloud.user && SC.cloud.user.name) || 'Player';
  }
  function boardNote() {
    if (SC.net && SC.cloud && !SC.cloud.online) return 'Sign in to put your score on the class board';
    if (!SC.net) return 'Scores saved on this device';
    return '';
  }
  function renderBoard(b, rows, hi, head) {
    b.textContent = '';
    const list = el('ol', 'arcb-l');
    if (!rows) list.append(el('li', 'arcb-e', 'Loading scores...'));
    else if (!rows.length) list.append(el('li', 'arcb-e', 'No scores yet. Be the first!'));
    else rows.slice(0, 10).forEach((r, k) => {
      const li = el('li', (k === hi ? 'new' : '') + (r.mine ? ' mine' : '') + (k === 0 ? ' gold' : ''));
      li.append(el('span', 'r', String(k + 1)), el('span', 'n', String(r.name || 'Player')), el('span', 's', String(Math.max(0, Math.floor(+r.score || 0)))));
      list.append(li);
    });
    b.append(el('div', 'arcb-h', head || 'Top 10 on this machine'), list);
    const note = boardNote();
    if (note) b.append(el('div', 'arcb-note', note));
    b.hidden = false;
  }
  // which row is the score that was just played (rank comes from the cloud; check it really is that score)
  function newRow(rows, res, score) {
    if (!(score > 0) || !Array.isArray(rows)) return -1;
    const k = res && res.rank > 0 ? res.rank - 1 : -1;
    if (k >= 0 && rows[k] && rows[k].score === score && rows[k].mine !== false) return k;
    return rows.findIndex((r) => r.mine && r.score === score);
  }
  function onArcade(ev) {
    const b = SC.arcade && SC.arcade.board;
    if (!b || !ev) return;
    if (ev.type === 'start' || ev.type === 'close') { board.seq++; b.hidden = true; b.textContent = ''; return; }
    if ((ev.type !== 'open' && ev.type !== 'over') || !SC.cloud) return;
    const seq = ++board.seq, machine = ev.machine || 'arcade', game = String(ev.id || ''), score = Math.max(0, Math.floor(+ev.score || 0));
    const still = () => seq === board.seq && SC.arcade.isOpen();
    renderBoard(b, null);
    const submit = ev.type === 'over' && score > 0;
    const p = submit ? Promise.resolve(SC.cloud.submitScore(machine, game, score, playerName())) : Promise.resolve(null);
    p.then((res) => Promise.resolve(SC.cloud.topScores(machine, game)).then((rows) => [Array.isArray(rows) ? rows : [], res]))
      .then(([rows, res]) => {
        board.last = { machine, game, score, res, rows };
        if (!still()) return;
        const hi = submit ? newRow(rows, res, score) : -1;
        renderBoard(b, rows, hi, hi >= 0 ? 'You made #' + (hi + 1) + ' on this machine!' : null);
      })
      .catch(() => { if (still()) renderBoard(b, [], -1, 'The score board is out of reach right now'); });
  }
  if (SC.arcade && typeof SC.arcade.on === 'function') SC.arcade.on(onArcade);

  /* ================================ sound mixer ================================ */
  // The sound button by the zoom keys opens a small mixer: rain (a soft winter wind while the winter decorations
  // are up), fireplace and cafe chatter, each on or off with its own volume. Saved in SC.store (studycafe.v5.sounds).
  const K_SND = 'studycafe.v5.sounds';
  const SND = [['rain', 'Rain'], ['fire', 'Fireplace'], ['chatter', 'Cafe chatter']];
  const snd = { rain: { on: true, vol: 0.55 }, fire: { on: false, vol: 0.5 }, chatter: { on: false, vol: 0.5 } };
  const mixer = { el: null, btn: null, rows: {} };
  const amb = () => (SC.ambience && typeof SC.ambience.setChannel === 'function' ? SC.ambience : null);
  const sndOn = () => SND.some(([k]) => snd[k].on);
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const winterNow = () => !!(SC.world && SC.world.season === 'winter');
  function loadSounds() {
    const st = SC.store;
    let o = null;
    try { o = st ? st.get(K_SND, null) : null; } catch (e) { o = null; }
    if (!o || typeof o !== 'object') {                      // the first time: keep the old rain on/off choice
      let rain = true;
      try { const p = JSON.parse((st ? st.getRaw('studycafe.v2.pref') : window.localStorage.getItem('studycafe.v2.pref')) || 'null'); if (p && p.rain === false) rain = false; } catch (e) { /* */ }
      o = { rain: { on: rain } };
    }
    for (const [k] of SND) {
      const c = o[k];
      if (!c || typeof c !== 'object') continue;
      if (typeof c.on === 'boolean') snd[k].on = c.on;
      if (c.vol != null && isFinite(+c.vol)) snd[k].vol = clamp(+c.vol, 0, 1);
    }
  }
  function saveSounds() {
    const o = {}; for (const [k] of SND) o[k] = { on: snd[k].on, vol: Math.round(snd[k].vol * 100) / 100 };
    try { if (SC.store) SC.store.set(K_SND, o); } catch (e) { /* */ }
  }
  function pushSounds() { const a = amb(); if (a) for (const [k] of SND) a.setChannel(k, snd[k].on, snd[k].vol); }
  function syncMixer() {
    const b = mixer.btn, open = !!(mixer.el && !mixer.el.hidden);
    if (b) {
      b.classList.toggle('off', !sndOn()); b.title = 'Sounds';
      b.setAttribute('aria-label', 'Sounds: rain, fireplace and cafe chatter'); b.setAttribute('aria-expanded', open ? 'true' : 'false'); b.removeAttribute('aria-pressed');
    }
    for (const [k, name] of SND) {
      const r = mixer.rows[k]; if (!r) continue;
      const nm = k === 'rain' && winterNow() ? 'Winter wind' : name;
      r.name.textContent = nm; r.range.setAttribute('aria-label', nm + ' volume');
      r.cb.checked = snd[k].on; r.range.value = String(Math.round(snd[k].vol * 100)); r.row.classList.toggle('off', !snd[k].on);
    }
  }
  function buildMixer() {
    if (mixer.el) return mixer.el;
    const m = mixer.el = el('div', 'snd-mix'); m.id = 'sndMix'; m.hidden = true; m.setAttribute('role', 'dialog'); m.setAttribute('aria-label', 'Sounds');
    const head = el('div', 'snd-h'), x = el('button', 'snd-x', '×');
    x.type = 'button'; x.setAttribute('aria-label', 'Close sounds'); x.addEventListener('click', () => closeMixer(true));
    head.append(el('h3', '', 'Sounds'), x); m.append(head);
    for (const [k, name] of SND) {
      const row = el('div', 'snd-row'), lab = el('label', 'snd-tg'), cb = el('input'), nm = el('span', 'snd-name', name), range = el('input');
      cb.type = 'checkbox'; range.type = 'range'; range.min = '0'; range.max = '100'; range.step = '1';
      lab.append(cb, el('span', 'snd-sw'), nm); row.append(lab, range); m.append(row);
      cb.addEventListener('change', () => { snd[k].on = cb.checked; pushSounds(); if (cb.checked && amb()) amb().start(); saveSounds(); syncMixer(); });
      range.addEventListener('input', () => {
        snd[k].vol = clamp(+range.value / 100, 0, 1);
        if (!snd[k].on && snd[k].vol > 0) { snd[k].on = true; if (amb()) amb().start(); syncMixer(); }   // moving a slider turns it on
        pushSounds();
      });
      range.addEventListener('change', saveSounds);
      mixer.rows[k] = { row, cb, range, name: nm };
    }
    m.append(el('p', 'snd-note', 'Just the cafe, never music.'));
    document.body.append(m);
    m.addEventListener('keydown', (ev) => { if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); closeMixer(true); } });
    document.addEventListener('pointerdown', (ev) => {
      if (mixer.el && !mixer.el.hidden && !mixer.el.contains(ev.target) && !(mixer.btn && mixer.btn.contains(ev.target))) closeMixer(false);
    }, true);
    window.addEventListener('resize', () => { if (mixer.el && !mixer.el.hidden) placeMixer(); });
    return m;
  }
  function placeMixer() {                                   // beside the button if there is room, else above it
    const b = mixer.btn, m = mixer.el; if (!b || !m) return;
    const r = b.getBoundingClientRect(), w = m.offsetWidth, h = m.offsetHeight, vw = window.innerWidth, vh = window.innerHeight;
    let x, y;
    if (r.left < vw / 2 && r.right + 8 + w <= vw - 6) { x = r.right + 8; y = r.bottom - h; } else { x = r.right - w; y = r.top - 8 - h; }
    m.style.left = Math.round(clamp(x, 6, Math.max(6, vw - w - 6))) + 'px'; m.style.top = Math.round(clamp(y, 6, Math.max(6, vh - h - 6))) + 'px';
  }
  function openMixer() {
    buildMixer(); mixer.el.hidden = false; syncMixer(); placeMixer();
    const f = mixer.el.querySelector('input'); if (f) { try { f.focus({ preventScroll: true }); } catch (e) { /* */ } }
  }
  function closeMixer(focusBtn) {
    if (!mixer.el || mixer.el.hidden) return false;
    mixer.el.hidden = true; syncMixer();
    if (focusBtn && mixer.btn) { try { mixer.btn.focus({ preventScroll: true }); } catch (e) { /* */ } }
    return true;
  }
  function setupSound(b) {
    if (!b || !amb()) return false;
    mixer.btn = b; b.setAttribute('aria-haspopup', 'dialog');
    b.onclick = (ev) => { if (ev) ev.preventDefault(); if (mixer.el && !mixer.el.hidden) closeMixer(false); else openMixer(); };
    loadSounds(); amb().setSeason(winterNow() ? 'winter' : 'none'); pushSounds(); syncMixer();
    const kick = () => { if (sndOn() && amb()) amb().start(); };   // browsers only allow sound after a click or a key
    window.addEventListener('pointerdown', kick, true); window.addEventListener('keydown', kick, true);
    return true;
  }
  document.addEventListener('cafe:season', (ev) => {
    const s = ev && ev.detail && ev.detail.season === 'winter' ? 'winter' : 'none';
    if (amb()) amb().setSeason(s);
    syncMixer();
  });

  /* ================================ the power cut ================================ */
  // Now and then the power goes out and only candles light the cafe. Everyone sees the same cut: it rides on
  // presence (pc = when it started, pf = when someone fixed it, both ms) and on a wall-clock schedule (a seeded
  // chance per half hour, so every screen agrees without talking). The secret trigger is the fuse box on the
  // lobby wall: pull its big lever to cut the power, push it back up to fix it. Otherwise the power comes back
  // by itself after about four minutes, with a flicker. Ground floor only; the attic keeps its string lights.
  const DUR = 4 * 60 * 1000, SLOT = 30 * 60 * 1000, COOL = 12;
  const FUSE = { i: 11, j: 23, x: 11.7, u0: 0.16, u1: 0.62, z0: 27, z1: 50, lu: 0.8, lz: 38 };   // lobby west wall, by the night alarm
  const FUSE_ITEM = { id: 'fusebox', kind: 'fusebox', label: 'Fuse box', i: 11, j: 23, approach: [12, 23] };
  const pc = { start: 0, fix: 0, was: false, lastT: -99, mine: false, cutAt: -99, endAt: -99, by: '', fixBy: '', thunderAt: 0, flashAt: -99, flipAt: -99, lever: 1, candles: null, show: 1 };
  // tests run the cafe from test/*.html: keep the scheduled cuts out of other scenarios' screenshots
  const schedOn = () => !(typeof location !== 'undefined' && /\/test\/[^/]*\.html$/.test(location.pathname || '') && !/^#funpower/.test(location.hash || ''));
  function hash32(n) { let x = (n ^ 0x5bd1e995) >>> 0; x = Math.imul(x ^ (x >>> 15), 0x2c1b3c6d) >>> 0; x = Math.imul(x ^ (x >>> 12), 0x297a2d39) >>> 0; return (x ^ (x >>> 15)) >>> 0; }
  // the scheduled cut that covers 'now', or 0: about one half hour in four has one, somewhere inside it
  function schedAt(now) {
    if (!schedOn()) return 0;
    const n = Math.floor(now / SLOT);
    if (hash32(n) % 4 !== 0) return 0;
    const s = n * SLOT + hash32(n * 7 + 3) % (SLOT - DUR - 60000);
    return now >= s && now < s + DUR ? s : 0;
  }
  const startOf = (now) => Math.max(pc.start, schedAt(now));
  function powerOut(now) { now = now || Date.now(); const s = startOf(now); return s > 0 && s > pc.fix && now < s + DUR; }
  const reduced = () => { const a = A(); return !!(a && (typeof a.reduceMotion === 'function' ? a.reduceMotion() : a.reduceMotion)); };
  const sfx = (k, v, p) => { const am = SC.ambience; if (am && am.sfx) { try { am.sfx(k, v, p); } catch (e) { /* */ } } };
  const nowClock = () => { const a = A(); return a ? a.clock : 0; };
  const groundView = () => { const a = A(); return !a || typeof a.viewFloor !== 'function' || a.viewFloor() === 0; };

  // how dark it is, 0..1, with a few flickers as the lights die and again as they come back
  function darkness() {
    const t = nowClock(), red = reduced();
    if (pc.was) {
      const e = t - pc.cutAt;
      if (e < 0) return 1;
      if (red) return Math.min(1, e / 0.6);
      return e < 0.14 ? 0.85 : e < 0.3 ? 0.2 : e < 0.62 ? 1 : e < 0.74 ? 0.35 : 1;
    }
    const e = t - pc.endAt;
    if (e < 0 || e >= 1.3) return 0;
    if (red) return Math.max(0, 1 - e / 0.8);
    return e < 0.18 ? 0.25 : e < 0.42 ? 1 : e < 0.58 ? 0.1 : e < 0.8 ? 0.8 : Math.max(0, 0.8 - (e - 0.8) * 1.6);
  }
  function setOut(on, who) {
    const now = Date.now();
    if (on) { pc.start = Math.max(now, pc.fix + 1); pc.by = who || ''; }
    else pc.fix = Math.max(now, startOf(now) + 1, pc.fix);
    const a = A(); if (a && a.pushPresence) a.pushPresence(true);
    tickPower();
  }
  // candles: one on each study table (a single one per table, not per tile) and a few along the counter
  function candleSpots() {
    if (pc.candles) return pc.candles;
    const a = A(), out = [];
    const ok = (x, y) => { const z = a && a.zoneAt ? a.zoneAt(x, y) : null, id = z && z.id; return id !== 'garden' && id !== 'attic' && (!SC.world || !SC.world.floorAt || SC.world.floorAt(x, y) === 0); };
    const add = (x, y, z) => { if (ok(x, y) && !out.some((c) => Math.abs(c.x - x) + Math.abs(c.y - y) < 1.6)) out.push({ x, y, z, ph: (x * 7.13 + y * 3.71) % 6.28 }); };
    if (a) for (const s of a.seats()) if (s && s.table && isFinite(s.table.x) && isFinite(s.table.y)) add(Math.floor(s.table.x) + 0.5, Math.floor(s.table.y) + 0.5, +s.table.z || SC.Z.table);
    for (const i of [12, 16, 18]) add(i + 0.5, 2.5, SC.Z.counter);   // the front counter's plain tiles
    return (pc.candles = out);
  }
  function tickPower() {
    const now = Date.now(), out = powerOut(now), t = nowClock(), a0 = A(), a = a0 && a0.me ? a0 : null;   // quiet until you are in
    // the lights change at most once every few seconds, whatever classmates send (no strobing)
    if (out !== pc.was && (pc.mine || t - pc.lastT >= 6 || t < pc.lastT)) {
      pc.was = out; pc.lastT = t; pc.mine = false;
      if (out) {
        pc.cutAt = t; pc.thunderAt = t + 2.5 + Math.random() * 2; pc.flipAt = t;
        sfx('powerdown', 0.8, -0.2);
        const line = pc.by === 'you' ? 'You pull the big lever down. Clunk! The power is out.' : pc.by ? pc.by + ' pulled the big lever. The power is out!' : 'The power went out! Someone lit the candles.';
        if (a) { a.toast(line, 'rank'); a.addLog('', pc.by === 'you' ? 'You cut the power. Candles flicker on the tables.' : 'The power went out. Candles flicker on the tables.', { sys: true }); }
      } else {
        pc.endAt = t; pc.flipAt = t;
        sfx('powerup', 0.7, -0.2);
        const line = pc.fixBy === 'you' ? 'You push the big lever back up. The lights are back!' : pc.fixBy ? pc.fixBy + ' fixed the fuse box. The lights are back!' : 'The power is back on.';
        if (a) { a.toast(line, 'good'); a.addLog('', pc.fixBy && pc.fixBy !== 'you' ? pc.fixBy + ' fixed the power.' : 'The lights are back on.', { sys: true }); }
        pc.by = ''; pc.fixBy = '';
      }
      if (a0 && a0.pushPresence) a0.pushPresence(true);
    }
    if (out && t >= pc.thunderAt) {                   // far-off thunder now and then, a faint flash first
      pc.flashAt = t; setTimeout(() => sfx('thunder', 0.55 + Math.random() * 0.3, -0.4 + Math.random() * 0.8), 900 + Math.random() * 1400);
      pc.thunderAt = t + 35 + Math.random() * 40;
    }
    const want = out ? 0 : 1;                         // the lever follows the power
    pc.lever += (want - pc.lever) * 0.35; if (Math.abs(want - pc.lever) < 0.01) pc.lever = want;
  }
  function flipLever() {
    const a = A(), t = nowClock();
    if (t - pc.flipAt < COOL && pc.flipAt > 0) { if (a) a.toast('The lever is still warm. Give it a few seconds.'); return; }
    pc.flipAt = t; pc.mine = true;
    if (powerOut()) { pc.fixBy = 'you'; setOut(false); } else setOut(true, 'you');
  }

  /* ---- the fuse box on the lobby wall (drawn here, so world.js stays as it is) ---- */
  const F_ = (x, y, z) => SC.isoF(x, y, z);
  function wallQuad(c, u0, u1, z0, z1, col, dx) {
    const X = FUSE.x + (dx || 0), y0 = FUSE.j + u0, y1 = FUSE.j + u1;
    const p = [F_(X, y0, z0), F_(X, y1, z0), F_(X, y1, z1), F_(X, y0, z1)];
    c.fillStyle = col; c.beginPath(); c.moveTo(p[0][0], p[0][1]); for (let k = 1; k < 4; k++) c.lineTo(p[k][0], p[k][1]); c.closePath(); c.fill();
  }
  function drawFuse(c) {
    const al = pc.show; if (al <= 0.01) return;
    c.globalAlpha = al;
    wallQuad(c, FUSE.u0 - 0.02, FUSE.u1 + 0.02, FUSE.z0 - 1, FUSE.z1 + 1, '#2b2d31');
    wallQuad(c, FUSE.u0, FUSE.u1, FUSE.z0, FUSE.z1, '#6b7078');
    wallQuad(c, FUSE.u0, FUSE.u1, FUSE.z1 - 2, FUSE.z1, '#8d939b');
    wallQuad(c, FUSE.u0 + 0.21, FUSE.u0 + 0.23, FUSE.z0 + 2, FUSE.z1 - 3, '#4a4e55');                 // door seam
    wallQuad(c, FUSE.u0 + 0.05, FUSE.u0 + 0.19, FUSE.z1 - 12, FUSE.z1 - 5, '#e2b23a');               // warning sticker
    wallQuad(c, FUSE.u0 + 0.1, FUSE.u0 + 0.13, FUSE.z1 - 11, FUSE.z1 - 8, '#24262a');
    wallQuad(c, FUSE.u0 + 0.12, FUSE.u0 + 0.15, FUSE.z1 - 9, FUSE.z1 - 6, '#24262a');
    wallQuad(c, FUSE.u0 + 0.3, FUSE.u0 + 0.34, FUSE.z0 + 12, FUSE.z0 + 16, '#c9ccd0');                // latch
    const on = !pc.was, led = on ? '#8fe08a' : (Math.floor(nowClock() * 2) % 2 ? '#e8643c' : '#5a2418');
    wallQuad(c, FUSE.u0 + 0.06, FUSE.u0 + 0.1, FUSE.z0 + 3, FUSE.z0 + 5, led);                         // status light
    wallQuad(c, FUSE.lu - 0.08, FUSE.lu + 0.08, FUSE.lz - 8, FUSE.lz + 8, '#2b2d31');                // the lever's plate
    wallQuad(c, FUSE.lu - 0.06, FUSE.lu + 0.06, FUSE.lz + 4, FUSE.lz + 7, '#8fbf98');                // ON up top
    wallQuad(c, FUSE.lu - 0.06, FUSE.lu + 0.06, FUSE.lz - 7, FUSE.lz - 4, '#c8322c');                // OFF below
    // the big lever: a handle out from the wall, pointing up when the power is on
    const ang = (pc.lever * 2 - 1) * 1.05, len = 12, bx = FUSE.x, by = FUSE.j + FUSE.lu, bz = FUSE.lz;
    const tip = F_(bx + Math.cos(ang) * 0.3, by, bz + Math.sin(ang) * len), base = F_(bx + 0.02, by, bz);
    c.strokeStyle = '#1c1d20'; c.lineWidth = 3; c.lineCap = 'round'; c.beginPath(); c.moveTo(base[0], base[1]); c.lineTo(tip[0], tip[1]); c.stroke();
    c.strokeStyle = '#b8bec6'; c.lineWidth = 1.4; c.beginPath(); c.moveTo(base[0], base[1]); c.lineTo(tip[0], tip[1]); c.stroke();
    c.fillStyle = '#1c1d20'; c.fillRect(Math.round(tip[0]) - 3, Math.round(tip[1]) - 3, 6, 5);
    c.fillStyle = '#d8352c'; c.fillRect(Math.round(tip[0]) - 2, Math.round(tip[1]) - 2, 4, 3); c.fillStyle = '#ff8a7a'; c.fillRect(Math.round(tip[0]) - 2, Math.round(tip[1]) - 2, 2, 1);
    c.globalAlpha = 1;
  }
  function fuseBox() {                                // its screen box in world pixels
    const pts = [F_(FUSE.x, FUSE.j + FUSE.u0, FUSE.z0), F_(FUSE.x, FUSE.j + FUSE.lu + 0.12, FUSE.z1), F_(FUSE.x + 0.35, FUSE.j + FUSE.lu, FUSE.lz + 13), F_(FUSE.x + 0.35, FUSE.j + FUSE.lu, FUSE.lz - 13)];
    const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
    return [Math.min(...xs) - 3, Math.min(...ys) - 3, Math.max(...xs) + 3, Math.max(...ys) + 3];
  }
  // the wall it hangs on fades out while you are in the table games room behind it; so does the box
  function fuseVisible() {
    const a = A(), me = a && a.me; if (!me || !groundView()) return false;
    const z = a.zoneAt ? a.zoneAt(me.x, me.y) : null;
    return !(z && z.id === 'tabletop');
  }
  function drawCandle(c, cd, t) {
    const [px, py] = SC.iso(cd.x, cd.y, cd.z), x = Math.round(px), y = Math.round(py);
    const fl = Math.sin(t * 9.1 + cd.ph) + Math.sin(t * 15.7 + cd.ph * 2) * 0.5, fh = fl > 0.6 ? 4 : 3, sway = fl < -0.9 ? -1 : 0;
    c.fillStyle = '#7a5a2a'; c.fillRect(x - 3, y - 1, 6, 2); c.fillStyle = '#b08a4a'; c.fillRect(x - 3, y - 1, 6, 1);   // a little brass dish
    c.fillStyle = '#efe4cc'; c.fillRect(x - 1, y - 7, 3, 6); c.fillStyle = '#fff6e4'; c.fillRect(x - 1, y - 7, 1, 6);   // wax
    c.fillStyle = '#c9b48e'; c.fillRect(x + 1, y - 7, 1, 6);
    c.fillStyle = '#3a2a1a'; c.fillRect(x, y - 8, 1, 1);                                                          // wick
    c.fillStyle = '#f2a04b'; c.fillRect(x - 1 + sway, y - 8 - fh, 3, fh);
    c.fillStyle = '#ffe9a8'; c.fillRect(x + sway, y - 8 - fh, 1, fh - 1); c.fillStyle = '#fffbe8'; c.fillRect(x + sway, y - 8 - fh + 1, 1, 1);
  }
  // moonlight comes in through the back windows (north wall y = 0 and west wall x = 0; see OUTER in world.js)
  const MOON = { n: [[3.2, 6.8], [21.75, 26.9], [28.4, 30.6], [32.4, 34.6], [36.4, 38.6]], w: [[5.2, 8.8], [14.6, 17.4], [20.3, 22.9], [25.1, 27.7]] };
  function quad(c, pts) { c.beginPath(); c.moveTo(pts[0][0], pts[0][1]); for (let k = 1; k < pts.length; k++) c.lineTo(pts[k][0], pts[k][1]); c.closePath(); c.fill(); }
  function moonShapes(c, alpha, grow) {
    for (const [a0, a1] of MOON.n) {
      c.fillStyle = 'rgba(0,0,0,' + alpha.toFixed(3) + ')';
      quad(c, [F_(a0 + 0.2 - grow, 0.3, 0), F_(a1 + 0.2 + grow, 0.3, 0), F_(a1 + 1.3 + grow, 3.1 + grow, 0), F_(a0 + 1.3 - grow, 3.1 + grow, 0)]);
      quad(c, [F_(a0, 0.02, 24), F_(a1, 0.02, 24), F_(a1, 0.02, 62), F_(a0, 0.02, 62)]);
    }
    for (const [b0, b1] of MOON.w) {
      c.fillStyle = 'rgba(0,0,0,' + alpha.toFixed(3) + ')';
      quad(c, [F_(0.3, b0 + 0.2 - grow, 0), F_(0.3, b1 + 0.2 + grow, 0), F_(3.1 + grow, b1 + 1.3 + grow, 0), F_(3.1 + grow, b0 + 1.3 - grow, 0)]);
      quad(c, [F_(0.02, b0, 24), F_(0.02, b1, 24), F_(0.02, b1, 62), F_(0.02, b0, 62)]);
    }
  }
  let dk = null, dkx = null;
  function drawDark(b, view) {
    const k = darkness(); if (k <= 0.002 || view.floor) return;
    const W = b.canvas.width, H = b.canvas.height, t = nowClock(), red = reduced();
    if (!dk) { dk = document.createElement('canvas'); dkx = dk.getContext('2d'); }
    if (dk.width !== W || dk.height !== H) { dk.width = W; dk.height = H; }
    const c = dkx;
    c.setTransform(1, 0, 0, 1, 0, 0); c.globalCompositeOperation = 'source-over'; c.clearRect(0, 0, W, H);
    c.fillStyle = 'rgba(7,9,24,' + (0.8 * k).toFixed(3) + ')'; c.fillRect(0, 0, W, H);
    c.setTransform(1, 0, 0, 1, -view.x0, -view.y0); c.globalCompositeOperation = 'destination-out';
    const flash = red ? 0 : Math.max(0, 1 - (t - pc.flashAt) / 0.22) + Math.max(0, 0.6 - Math.abs(t - pc.flashAt - 0.4) * 5);
    moonShapes(c, 0.16 + 0.3 * flash, 0.35); moonShapes(c, 0.22 + 0.35 * flash, 0);
    const lit = [], cand = pc.was || t - pc.endAt < 1.3 ? candleSpots() : [];
    const vis = (x, y, r) => x + r > view.x0 && x - r < view.x1 && y + r > view.y0 && y - r < view.y1;
    for (const cd of cand) {
      const [x, y] = SC.iso(cd.x, cd.y, cd.z + 6), fl = red ? 1 : 0.93 + 0.05 * Math.sin(t * 7.3 + cd.ph) + 0.03 * Math.sin(t * 13.1 + cd.ph * 2), r = 50 * fl;
      if (!vis(x, y, r)) continue;
      lit.push([x, y, r, fl]);
      c.save(); c.translate(x, y + 4); c.scale(1, 0.78);
      const g = c.createRadialGradient(0, 0, 0, 0, 0, r);
      g.addColorStop(0, 'rgba(0,0,0,0.96)'); g.addColorStop(0.42, 'rgba(0,0,0,0.7)'); g.addColorStop(0.75, 'rgba(0,0,0,0.25)'); g.addColorStop(1, 'rgba(0,0,0,0)');
      c.fillStyle = g; c.fillRect(-r, -r, r * 2, r * 2); c.restore();
    }
    const a = A(), me = a && a.me;
    if (me && (!SC.world || !SC.world.floorAt || SC.world.floorAt(me.x, me.y) === 0)) {   // your eyes get used to the dark
      const [x, y] = SC.iso(me.x, me.y, 22), g = c.createRadialGradient(x, y, 0, x, y, 30);
      g.addColorStop(0, 'rgba(0,0,0,0.38)'); g.addColorStop(1, 'rgba(0,0,0,0)'); c.fillStyle = g; c.fillRect(x - 30, y - 30, 60, 60);
    }
    b.save(); b.setTransform(1, 0, 0, 1, 0, 0); b.globalAlpha = 1; b.globalCompositeOperation = 'source-over'; b.drawImage(dk, 0, 0); b.restore();
    // warm candle glow and a cold touch of moonlight on top
    b.save(); b.globalCompositeOperation = 'lighter';
    for (const [x, y, r, fl] of lit) {
      const g = b.createRadialGradient(x, y, 0, x, y, r * 0.75);
      g.addColorStop(0, 'rgba(255,170,80,' + (0.24 * k * fl).toFixed(3) + ')'); g.addColorStop(0.5, 'rgba(255,140,60,' + (0.08 * k).toFixed(3) + ')'); g.addColorStop(1, 'rgba(255,120,40,0)');
      b.fillStyle = g; b.fillRect(x - r, y - r, r * 2, r * 2);
    }
    b.globalAlpha = Math.min(1, (0.6 + flash) * k); moonTint(b); b.restore();
  }
  function moonTint(b) {
    b.fillStyle = 'rgba(90,120,220,0.07)';
    for (const [a0, a1] of MOON.n) quad(b, [F_(a0 + 0.2, 0.3, 0), F_(a1 + 0.2, 0.3, 0), F_(a1 + 1.3, 3.1, 0), F_(a0 + 1.3, 3.1, 0)]);
    for (const [b0, b1] of MOON.w) quad(b, [F_(0.3, b0 + 0.2, 0), F_(0.3, b1 + 0.2, 0), F_(3.1, b1 + 1.3, 0), F_(3.1, b0 + 1.3, 0)]);
  }
  Object.defineProperty(SC.fun, 'powerOut', { get: () => pc.was, enumerable: true, configurable: true });   // what everyone sees
  SC.fun.power = { cut: () => { pc.mine = true; setOut(true, ''); }, fix: () => { pc.mine = true; setOut(false); }, flip: flipLever, state: () => ({ out: powerOut(), start: startOf(Date.now()), fix: pc.fix, sched: schedAt(Date.now()), dark: darkness(), lever: pc.lever, candles: candleSpots().length }), schedAt, fuseBox, item: FUSE_ITEM, _pc: pc };
  /* ---- arcade cabinet screens: little attract loops for the new games (world.js knows the first three), and
     dark screens while the power is out. The screen sits on the cabinet's front face, like world.js screenArt. */
  const NEW_ART = { stack: 1, drip: 1, hop: 1 };
  let cabs = null;
  function cabinetList() {
    if (cabs) return cabs;
    const a = A(); cabs = [];
    if (a) for (const it of a.inters()) if (it && it.kind === 'arcade' && isFinite(it.i) && isFinite(it.j)) cabs.push({ i: it.i, j: it.j, game: String(it.game || ''), E: !!(it.approach && it.approach[0] > it.i) });
    return cabs;
  }
  function drawScreen(c, cb, fr, dark) {
    const f = (u0, u1, v0, v1, col) => {               // u across the screen, v from its bottom (0) to its top (1)
      const a0 = 0.22 + 0.56 * u0, a1 = 0.22 + 0.56 * u1, z0 = 31 + 17 * v0, z1 = 31 + 17 * v1;
      const P = cb.E ? [F_(cb.i + 0.8, cb.j + a0, z0), F_(cb.i + 0.8, cb.j + a1, z0), F_(cb.i + 0.8, cb.j + a1, z1), F_(cb.i + 0.8, cb.j + a0, z1)]
        : [F_(cb.i + a0, cb.j + 0.8, z0), F_(cb.i + a1, cb.j + 0.8, z0), F_(cb.i + a1, cb.j + 0.8, z1), F_(cb.i + a0, cb.j + 0.8, z1)];
      c.fillStyle = col; quad(c, P);
    };
    if (dark) { f(0, 1, 0, 1, '#060508'); f(0.12, 0.3, 0.55, 0.88, 'rgba(255,255,255,0.05)'); return; }
    if (cb.game === 'stack') {                         // Layer Cake: a cake on its stand and a layer sliding over it
      f(0, 1, 0, 1, '#1a1410'); f(0.12, 0.88, 0.04, 0.1, '#f6ead8');
      [['#e8c27a', 0.24, 0.76], ['#7a4a2e', 0.27, 0.73], ['#e89aa6', 0.3, 0.7], ['#a8c47a', 0.32, 0.68]].forEach(([col, u0, u1], k) => f(u0, u1, 0.1 + k * 0.13, 0.22 + k * 0.13, col));
      const sx = [0.04, 0.3, 0.58, 0.3][fr]; f(sx, sx + 0.36, 0.72, 0.84, '#d69a4a');
    } else if (cb.game === 'drip') {                   // Drip Drop: a leaky pipe, falling drips, a glass sliding under them
      f(0, 1, 0, 1, '#140c08'); f(0, 1, 0.84, 0.95, '#8a5a3a');
      const y1 = [0.7, 0.52, 0.34, 0.16][fr], y2 = [0.3, 0.74, 0.56, 0.4][fr];
      f(0.3, 0.38, y1, y1 + 0.09, '#6b3b22'); f(0.64, 0.72, y2, y2 + 0.09, fr === 1 ? '#bfe0f0' : '#6b3b22');
      const gx = [0.2, 0.26, 0.3, 0.24][fr]; f(gx, gx + 0.24, 0.04, 0.3, '#d8e6ee'); f(gx + 0.04, gx + 0.2, 0.07, 0.17, '#6b3b22');
    } else if (cb.game === 'hop') {                    // Marshmallow Hop: saucers in the night sky and a bouncing marshmallow
      f(0, 1, 0, 1, '#0e0b1e'); f(0.8, 0.84, 0.86, 0.9, '#9a98c8'); f(0.12, 0.15, 0.6, 0.64, '#4a4870');
      f(0.08, 0.36, 0.16, 0.21, '#e6dcc8'); f(0.56, 0.86, 0.42, 0.47, '#e6dcc8'); f(0.2, 0.46, 0.68, 0.73, '#e89aa6');
      const my = [0.22, 0.4, 0.5, 0.36][fr], mx = [0.16, 0.24, 0.34, 0.44][fr]; f(mx, mx + 0.12, my, my + 0.13, '#fff4f0');
    } else return;
    f(0, 1, 0.92, 1, 'rgba(255,255,255,0.06)');
  }
  function goFuse() {
    const a = A(), me = a && a.me; if (!a || !me) return;
    const [i, j] = FUSE_ITEM.approach;
    if (Math.floor(me.x) === i && Math.floor(me.y) === j && !(me.path && me.path.length)) { me.dir = SC.dirFromWorld(-1, 0); flipLever(); return; }
    if (!a.routeTo(me, i, j, { type: 'inter', item: FUSE_ITEM })) a.toast('Can\'t get to the fuse box from here.');
  }

  /* ================================ module ================================ */
  SC.fun.board = board;
  SC.fun.sounds = { get: () => JSON.parse(JSON.stringify(snd)), open: openMixer, close: () => closeMixer(false), get panel() { return mixer.el; },
    _load() { loadSounds(); pushSounds(); syncMixer(); } };
  SC.mods.add('fun', {
    init(a) { api = a; },
    soundButton(b) { return setupSound(b); },
    escape() { return closeMixer(true); },
    step() {
      tickPower();
      const tg = fuseVisible() ? 1 : 0; pc.show += (tg - pc.show) * 0.25; if (Math.abs(tg - pc.show) < 0.01) pc.show = tg;
    },
    drawables(list) {
      if (!groundView()) return;
      if (pc.show > 0.01) list.push({ d: FUSE.i + FUSE.j + 1.05, layer: 2, draw: drawFuse });
      const t = nowClock(), dark = pc.was || darkness() > 0.5, fr = Math.floor(t * 1000 / 420) % 4;
      for (const cb of cabinetList()) if (dark || NEW_ART[cb.game]) list.push({ d: cb.i + cb.j + 1.01, layer: 1, draw: (c) => drawScreen(c, cb, (fr + cb.i * 3 + cb.j) % 4, dark) });
      if (pc.was || t - pc.endAt < 1.3) for (const cd of candleSpots()) list.push({ d: Math.floor(cd.x) + Math.floor(cd.y) + 1.5, layer: 2, draw: (c) => drawCandle(c, cd, t) });
    },
    lighting(b, view) { if (groundView()) drawDark(b, view); },
    hit(wx, wy, consider) {
      if (!groundView() || pc.show < 0.5) return;
      const bx = fuseBox(); if (wx < bx[0] || wx > bx[2] || wy < bx[1] || wy > bx[3]) return;
      consider({ type: 'mod', depth: FUSE.x + FUSE.j + 0.8, pri: 6, act: goFuse });
    },
    interact(it) { if (it && it.kind === 'fusebox') { flipLever(); return true; } return false; },
    presence(c) {
      const now = Date.now();
      if (powerOut(now)) c.pc = startOf(now);
      if (pc.fix && now - pc.fix < 15 * 60000) c.pf = pc.fix;
    },
    peer(e, d) {
      if (!d || typeof d !== 'object') return;
      const now = Date.now(), num = (v) => (typeof v === 'number' && isFinite(v) ? v : 0), s = num(d.pc), f = num(d.pf);
      const name = e && e.seenFirst && typeof e.name === 'string' ? e.name.slice(0, 24) : '';
      if (f > pc.fix && f <= now + 60000 && f > now - DUR - 15 * 60000) {
        const was = powerOut(now); pc.fix = f;
        if (was && !powerOut(now)) pc.fixBy = name;
      }
      if (s > pc.start && s > pc.fix && s <= now + 60000 && s > now - DUR) {
        const was = powerOut(now); pc.start = s;
        if (!was && powerOut(now)) pc.by = s === schedAt(now) ? '' : name;
      }
    },
  });
})(window.SC);
