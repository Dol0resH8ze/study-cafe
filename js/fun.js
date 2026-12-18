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

  /* ================================ module ================================ */
  SC.fun = SC.fun || {};
  SC.fun.board = board;
  SC.fun.sounds = { get: () => JSON.parse(JSON.stringify(snd)), open: openMixer, close: () => closeMixer(false), get panel() { return mixer.el; },
    _load() { loadSounds(); pushSounds(); syncMixer(); } };
  SC.mods.add('fun', {
    init(a) { api = a; },
    soundButton(b) { return setupSound(b); },
    escape() { return closeMixer(true); },
  });
})(window.SC);
