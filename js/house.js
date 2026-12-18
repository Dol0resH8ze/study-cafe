/* Study Cafe: house (owner: WORLD agent).
   House features outside world.js: the secret attic stairs and bed decorating.
   Registers with SC.mods.add('house', { ...hooks }); see js/mods.js and PLAN.md.

   The attic: a library bookcase with one book sticking out. The first click pulls the book, the bookcase swings open
   and you climb a narrow staircase (the discovery is saved in SC.store 'studycafe.v5.attic'). Once you know, the
   bookcase stands ajar for you and swings wide when someone goes through; everyone else just sees people slip behind
   it. Upstairs, "Stairs down" brings you back. Floors and the stairs themselves are in world.js and main.js.

   My bed: claim a free dorm bed ("Make this my bed"), pick a blanket colour and a poster, with a live preview. Saved in
   SC.store 'studycafe.v5.bed' = { bed, blanket, poster }; shared as presence bd = [bedId, blanketId, posterId] and set as
   e.bedDecor on every entity (ACCOUNTS sets it on saved sleepers); worldState builds state.bedDecor for world.js.
   Logging off walks you to your own bed (pickBed). One bed per person; beds other people claimed stay theirs. */
window.SC = window.SC || {};
(function (SC) {
  'use strict';
  if (!SC.mods) return;
  const K_ATTIC = 'studycafe.v5.attic';
  let api = null, known = false, openT = -1e9, climbAt = 0, hudT = 0;
  const store = () => SC.store || null;
  const portal = () => { const w = SC.world; return w && Array.isArray(w.portals) && w.portals[0] ? w.portals[0] : null; };
  function loadKnown() { const s = store(), v = s ? s.get(K_ATTIC, null) : null; known = !!(v && v.found); }
  function goUp() {
    const p = portal(), me = api && api.me; if (!p || !me) return false;
    openT = api.clock;
    if (!api.routeTo(me, p.b[0], p.b[1], null)) { api.toast('The stairs are blocked right now.'); return false; }
    return true;
  }
  function goDown() {
    const p = portal(), me = api && api.me; if (!p || !me) return false;
    return api.routeTo(me, p.a[0] + 1, p.a[1], null);           // step out in front of the bookcase
  }
  const attic = {
    get known() { return known; },
    discover() {
      if (!known) { known = true; const s = store(); if (s) s.set(K_ATTIC, { found: Date.now() }); }
    },
    goUp, goDown,
  };

  /* ---------------- my bed ---------------- */
  const K_BED = 'studycafe.v5.bed';
  let mine = null, panel = null, btn = null, view = null, draft = null;   // view: the bed shown in the panel, draft: its unsaved look
  const DEC = () => (SC.world && SC.world.decor) || { blankets: [], posters: [] };
  const okBlanket = (id) => DEC().blankets.some((b) => b.id === id);
  const okPoster = (id) => id === 'none' || DEC().posters.some((p) => p.id === id);
  const bedOf = (id) => (api && id != null ? api.bedById(String(id).slice(0, 40)) : null);
  const bedName = (b) => 'Bed ' + String(b.id).replace(/^bed-/, '');
  function cleanDecor(v) {                          // anything read from storage or from a peer
    if (!v || typeof v !== 'object') return null;
    const b = bedOf(v.bed); if (!b) return null;
    const bl = String(v.blanket || '').slice(0, 20), po = String(v.poster || '').slice(0, 20);
    return { bed: b.id, blanket: okBlanket(bl) ? bl : (DEC().blankets[0] || { id: '' }).id, poster: okPoster(po) ? po : 'none' };
  }
  function claimedBy(id, not) { for (const e of api.ents.values()) if (e !== not && e.bedDecor && e.bedDecor.bed === id) return e; return null; }
  const takenBy = (b) => claimedBy(b.id, api.me) || api.bedUser(b, api.me);
  function applyMine() {
    const me = api && api.me; if (!me) return;
    me.bedDecor = mine ? Object.assign({}, mine) : null;
    me.bedClaim = mine ? bedOf(mine.bed) : null;     // bots and other people's ghosts leave a claimed bed alone
  }
  function loadBed() { mine = api ? cleanDecor(store() && store().get(K_BED, null)) : null; applyMine(); }
  function saveBed() { const s = store(); if (s) s.set(K_BED, mine); applyMine(); api.pushPresence(true); }
  function nearestFree(e) {
    let best = null, bd = 1e9;
    for (const b of api.beds()) { if (api.bedUser(b, e) || claimedBy(b.id, e)) continue; const d = Math.hypot(b.i + 0.5 - e.x, b.j + 0.5 - e.y); if (d < bd) { bd = d; best = b; } }
    return best;
  }
  const el = (tag, cls, txt) => { const d = document.createElement(tag); if (cls) d.className = cls; if (txt != null) d.textContent = txt; return d; };
  function buildUI() {
    if (panel || !document.body) return;
    btn = el('button', 'bedbtn', 'Decorate my bed'); btn.type = 'button'; btn.hidden = true;
    btn.addEventListener('click', () => { const me = api.me; if (!me) return; openPanel(mine ? bedOf(mine.bed) : nearestFree(me)); });
    panel = el('div', 'card bedp'); panel.hidden = true; panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-label', 'Decorate your bed');
    panel.innerHTML = '<div class="bedp-head"><h2>Your bed</h2><button type="button" class="x" aria-label="Close">×</button></div>'
      + '<div class="bedp-top"><canvas class="bedp-prev" width="72" height="84"></canvas><p class="bedp-note"></p></div>'
      + '<h3>Blanket</h3><div class="bedp-sw"></div><h3>Poster</h3><div class="bedp-po"></div><div class="bedp-act"></div>';
    panel.querySelector('.x').addEventListener('click', closePanel);
    const sw = panel.querySelector('.bedp-sw');
    for (const b of DEC().blankets) {
      const k = el('button', 'sw'); k.type = 'button'; k.style.background = b.color; k.title = b.name; k.setAttribute('aria-label', b.name + ' blanket'); k.dataset.id = b.id;
      k.addEventListener('click', () => { if (draft) { draft.blanket = b.id; refresh(); } }); sw.append(k);
    }
    const po = panel.querySelector('.bedp-po');
    for (const p of [{ id: 'none', name: 'No poster' }].concat(DEC().posters)) {
      const k = el('button', 'po'); k.type = 'button'; k.title = p.name; k.setAttribute('aria-label', p.name); k.dataset.id = p.id;
      if (p.id === 'none') k.textContent = 'none'; else if (SC.world.posterCanvas) k.append(SC.world.posterCanvas(p.id, 2));
      k.addEventListener('click', () => { if (draft) { draft.poster = p.id; refresh(); } }); po.append(k);
    }
    document.body.append(btn, panel);
  }
  function openPanel(b) {
    buildUI(); if (!panel || !api.me) return;
    if (!b) { api.toast('Every bed is taken right now.'); return; }
    const own = mine && mine.bed === b.id, who = !own && takenBy(b);
    if (who) { api.toast(b && who.name ? 'That bed belongs to ' + who.name + '.' : 'That bed is taken.'); return; }
    view = b; draft = own ? Object.assign({}, mine) : { bed: b.id, blanket: mine ? mine.blanket : (DEC().blankets[(Math.random() * DEC().blankets.length) | 0] || {}).id, poster: mine ? mine.poster : 'none' };
    panel.hidden = false; refresh();
  }
  function closePanel() { if (panel) panel.hidden = true; view = null; draft = null; }
  function refresh() {
    if (!panel || !view || !draft) return;
    const own = mine && mine.bed === view.id;
    panel.querySelector('h2').textContent = own ? 'Your bed' : 'A free bed';
    panel.querySelector('.bedp-note').textContent = own ? bedName(view) + ' is yours. Pick a blanket and a poster.'
      : (mine ? bedName(view) + ' is free. Make it yours instead of ' + bedName(bedOf(mine.bed) || view) + '?' : bedName(view) + ' is free. Make it yours, then pick a blanket and a poster. Click another bed to look at that one.');
    panel.querySelectorAll('.sw').forEach((k) => k.classList.toggle('on', k.dataset.id === draft.blanket));
    panel.querySelectorAll('.po').forEach((k) => k.classList.toggle('on', k.dataset.id === draft.poster));
    const act = panel.querySelector('.bedp-act'); act.textContent = '';
    const add = (txt, cls, fn) => { const k = el('button', cls, txt); k.type = 'button'; k.addEventListener('click', fn); act.append(k); };
    if (own) {
      add('Save', 'pri', () => { mine = cleanDecor(draft); saveBed(); api.toast('Your bed looks lovely.'); closePanel(); });
      add('Take a nap', '', () => { const b = view; mine = cleanDecor(draft); saveBed(); closePanel(); api.goBed(api.me, b); });
      add('Give it back', '', () => { mine = null; saveBed(); api.toast(bedName(view) + ' is free again.'); closePanel(); });
    } else {
      add('Make this my bed', 'pri', () => {
        const who = takenBy(view); if (who) { api.toast('Someone just took that bed.'); closePanel(); return; }
        mine = cleanDecor(draft); saveBed(); api.toast(bedName(view) + ' is yours now. Logging off walks you here.'); refresh();
      });
    }
    drawPreview(panel.querySelector('.bedp-prev'));
  }
  function drawPreview(cv) {                         // a little front view: the poster on the wall, the bed below it
    const c = cv.getContext('2d'), bl = (DEC().blankets.find((b) => b.id === draft.blanket) || { color: '#7d9b66' }).color;
    c.imageSmoothingEnabled = false; c.clearRect(0, 0, cv.width, cv.height);
    c.fillStyle = '#8c7d8c'; c.fillRect(0, 0, 72, 60); c.fillStyle = '#5e4a42'; c.fillRect(0, 42, 72, 18); c.fillStyle = '#6a5a52'; c.fillRect(0, 60, 72, 24);
    if (draft.poster !== 'none' && SC.world.posterCanvas) { const p = SC.world.posterCanvas(draft.poster, 1); c.fillStyle = 'rgba(30,20,16,.45)'; c.fillRect(27, 5, 18, 26); c.drawImage(p, 28, 6, 16, 24); }
    c.fillStyle = '#6b4630'; c.fillRect(10, 36, 52, 26); c.fillStyle = '#e6ddcc'; c.fillRect(12, 44, 48, 12); c.fillStyle = '#fffcf4'; c.fillRect(16, 41, 40, 7);
    c.fillStyle = bl; c.fillRect(12, 50, 48, 14); c.fillStyle = 'rgba(0,0,0,.18)'; c.fillRect(12, 62, 48, 2); c.fillStyle = '#f2ede2'; c.fillRect(12, 50, 48, 2);
    c.fillStyle = '#5c3d2a'; c.fillRect(8, 62, 56, 6); c.fillRect(10, 68, 4, 8); c.fillRect(58, 68, 4, 8);
  }
  function hudTick() {
    const me = api && api.me; if (!btn || !me) return;
    const show = !!SC.world && me.pose !== 'sleep' && api.zoneAt(me.x, me.y).id === 'dorm' && (!panel || panel.hidden);
    if (btn.hidden === show) btn.hidden = !show;
    if (panel && !panel.hidden && view && api.zoneAt(me.x, me.y).id !== 'dorm' && me.path && me.path.length) closePanel();
  }
  function bedAtClick(wx, wy) {                     // the bed under a click (beds are downstairs)
    if (typeof SC.unIso !== 'function' || (api.viewFloor && api.viewFloor() !== 0)) return null;
    for (let z = 0; z <= 26; z += 2) {
      const q = SC.unIso(wx, wy + z), i = Math.floor(q[0]), j = Math.floor(q[1]);
      for (const b of api.beds()) if ((b.i === i && b.j === j) || (b.dir === 'E' ? b.i + 1 === i && b.j === j : b.i === i && b.j + 1 === j)) return b;
    }
    return null;
  }

  SC.house = attic;
  attic.bed = { get mine() { return mine ? Object.assign({}, mine) : null; }, open: (b) => openPanel(typeof b === 'string' ? bedOf(b) : b), close: closePanel,
    get draft() { return draft; }, choose(k, id) { if (draft && (k === 'blanket' || k === 'poster')) { draft[k] = id; refresh(); } }, get panel() { return panel; } };
  /* winter decorations toggle: a snowflake button in the floating toolbar (the season lives in world.js) */
  function buildWinterBtn() {
    const bar = document.getElementById('zoom'), W = SC.world;
    if (!bar || document.getElementById('winterBtn') || !W || typeof W.setSeason !== 'function') return;
    const b = document.createElement('button'); b.type = 'button'; b.id = 'winterBtn';
    const c = document.createElement('canvas'); c.width = 18; c.height = 18; c.style.cssText = 'width:18px;height:18px;image-rendering:pixelated';
    const g = c.getContext('2d'); g.fillStyle = '#e6eeff';
    ['....#....', '.#..#..#.', '..#.#.#..', '...###...', '#########', '...###...', '..#.#.#..', '.#..#..#.', '....#....']
      .forEach((r, y) => [...r].forEach((v, x) => { if (v === '#') g.fillRect(x * 2, y * 2, 2, 2); }));
    b.append(c);
    const sync = () => {
      const on = W.season === 'winter';
      b.setAttribute('aria-pressed', String(on));
      b.title = on ? 'Winter decorations on (click to turn off)' : 'Winter decorations: snow outside and a tree in the lobby';
      b.setAttribute('aria-label', on ? 'Winter decorations on' : 'Winter decorations off');
      b.style.background = on ? '#3d5677' : ''; c.style.opacity = on ? '1' : '0.75';
    };
    b.addEventListener('click', () => {
      const on = W.season !== 'winter';
      W.setSeason(on ? 'winter' : 'none'); sync();
      if (api) api.toast(on ? 'Winter decorations on: snow outside and a tree in the lobby.' : 'Winter decorations off. The rain is back.');
    });
    document.addEventListener('cafe:season', sync);
    const snd = document.getElementById('snd'); bar.insertBefore(b, snd && snd.parentNode === bar ? snd : null);
    sync();
  }
  SC.mods.add('house', {
    init(a) {
      api = a; loadKnown(); loadBed();
      const s = store(); if (s && typeof s.onChange === 'function') s.onChange((k) => { if (!k || k === K_ATTIC) loadKnown(); if (!k || k === K_BED) loadBed(); });
      buildUI(); buildWinterBtn();
    },
    enter() { loadBed(); },
    presence(c) { if (mine) c.bd = [mine.bed, mine.blanket, mine.poster]; },
    peer(e, d) { e.bedDecor = Array.isArray(d && d.bd) ? cleanDecor({ bed: d.bd[0], blanket: d.bd[1], poster: d.bd[2] }) : null; },
    peerLeft(e, g) { if (g && e && e.bedDecor) g.bedDecor = e.bedDecor; },
    pickBed(e) {
      if (!api || e !== api.me) return null;
      const b = mine && bedOf(mine.bed);
      if (b && !api.bedUser(b, e) && !claimedBy(b.id, e)) return b;
      return nearestFree(e);                           // not someone else's bed
    },
    hit(wx, wy, consider) {
      if (!api || !api.me || api.me.pose === 'sleep') return;
      const b = bedAtClick(wx, wy); if (!b) return;
      const own = mine && mine.bed === b.id;
      if (own || (panel && !panel.hidden && !takenBy(b))) consider({ type: 'mod', depth: b.i + b.j + 1, pri: 3, act: () => openPanel(b) });
    },
    interact(it) {
      if (!it || !api || !api.me) return false;
      if (it.kind === 'secret') {
        if (!known) {
          attic.discover(); openT = api.clock; climbAt = api.clock + 1.2;     // let the shelf swing open first
          api.toast('One book sticks out. You pull it… and the bookcase swings open onto a narrow staircase!');
          api.say(api.me, 'whoa…');
          return true;
        }
        goUp(); return true;
      }
      if (it.kind === 'stairs') { goDown(); return true; }
      return false;
    },
    step() {
      if (climbAt && api && api.clock >= climbAt) { climbAt = 0; goUp(); }
      if (api && api.me && (api.me.bedDecor ? !mine || api.me.bedDecor.bed !== mine.bed : !!mine)) applyMine();
      hudT = (hudT || 0) + 1; if (hudT % 8 === 0) hudTick();
    },
    escape() { if (climbAt) { climbAt = 0; return true; } if (panel && !panel.hidden) { closePanel(); return true; } return false; },
    worldState(st) {
      // for people who know the secret the bookcase stands ajar, and swings wide while someone goes through it
      let s = 0;
      if (known && api) {
        s = 0.3;
        const p = portal();
        if (api.clock - openT < 2.6) s = 1;
        else if (p) for (const e of api.ents.values()) { if (e.hopOut != null || Math.hypot(e.x - p.a[0] - 0.5, e.y - p.a[1] - 0.5) < 1.2) { s = 1; break; } }
      }
      st.secret = s;
      const m = new Map();
      if (api) for (const e of api.ents.values()) if (e.bedDecor && e.bedDecor.bed) m.set(String(e.bedDecor.bed), e.bedDecor);
      if (mine) m.set(mine.bed, mine);
      if (draft) m.set(draft.bed, draft);            // live preview while the panel is open
      st.bedDecor = m;
    },
  });
})(window.SC);
