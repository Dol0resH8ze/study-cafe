/* Study Cafe — the cafe cats. Four cats wander the rooms, loaf on the floor, groom, and nap curled up on
   sofas, armchairs and beanbags. They stay indoors (it is raining) and keep out of the dorm.
   Where each cat wants to be comes from the clock, so every classmate sees the cats in the same places;
   how a cat walks there is worked out locally. If a person sits on (or heads for) a cat's seat, the cat
   hops down and finds another one.
   API: SC.pets = { update(dt, busySeatIds), drawables(list, clock), hit(wx, wy), pet(id), near(x, y, r), cats() } */
window.SC = window.SC || {};
(function (SC) {
  'use strict';
  const P = SC.px;
  const hash = (a, b) => { let h = Math.imul(a | 0, 374761393) ^ Math.imul((b | 0) + 0x9e37, 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
  const CATS = [
    { id: 'mocha', name: 'Mocha', home: ['cafe', 'lobby'], coat: { k: 'tabby', b: '#8a5d3b', d: '#563722', l: '#d6b28a', e: '#1c1610', o: '#24160d' } },
    { id: 'biscuit', name: 'Biscuit', home: ['arcade', 'hall'], coat: { k: 'tabby', b: '#e39443', d: '#b0602a', l: '#f7e2c0', e: '#2a1c0c', o: '#3a1f0a' } },
    { id: 'pepper', name: 'Pepper', home: ['library', 'hall'], coat: { k: 'solid', b: '#2f2a2d', d: '#1d191b', l: '#4f474b', e: '#e8cf50', o: '#0b090a' } },
    { id: 'miso', name: 'Miso', home: ['cafe', 'tabletop', 'board'], coat: { k: 'calico', b: '#f3ece0', d: '#2f2a2d', l: '#e08a3a', e: '#28323c', o: '#3a2e26' } },
  ];
  const SLOT = 210, SPEED = 1.15, HOP = 0.42, NOGO = new Set(['garden', 'dorm', 'attic']), PINK = '#e8949c';
  let W = 0, H = 0, okT = null, napAll = [], floorAll = [], ready = false, tOverride = null;
  const zoneOfSeat = (s) => { const z = SC.world.zoneAt(s.i + 0.5, s.j + 0.5); return z ? z.id : ''; };

  function setup() {
    if (ready) return true;
    const w = SC.world;
    if (!w || typeof w.walkable !== 'function' || !Array.isArray(w.seats)) return false;
    W = w.W; H = w.H; okT = new Uint8Array(W * H);
    const zid = new Array(W * H);
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
      const z = w.zoneAt(i + 0.5, j + 0.5), id = z ? z.id : '';
      zid[j * W + i] = id;
      okT[j * W + i] = w.walkable(i, j) && !(w.isStaff && w.isStaff(i, j)) && !NOGO.has(id) && !(w.portalAt && w.portalAt(i, j)) ? 1 : 0;   // cats stay downstairs, off the stairs
    }
    const ok = (i, j) => i >= 0 && j >= 0 && i < W && j < H && okT[j * W + i] === 1;
    napAll = w.seats.filter((s) => (s.kind === 'sofa' || s.kind === 'armchair' || s.kind === 'beanbag') && Array.isArray(s.approach) && ok(s.approach[0], s.approach[1]));
    floorAll = [];
    const byZone = new Map();
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
      if (!ok(i, j)) continue;
      let n = 0; for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) if ((a || b) && ok(i + a, j + b)) n++;
      if (n < 6) continue;                               // open floor, not a doorway or a corner behind furniture
      floorAll.push([i, j]);
      const id = zid[j * W + i]; if (!byZone.has(id)) byZone.set(id, []); byZone.get(id).push([i, j]);
    }
    for (const c of CATS) {
      c.naps = napAll.filter((s) => c.home.includes(zoneOfSeat(s)));
      if (!c.naps.length) c.naps = napAll.slice();
      c.floor = [].concat(...c.home.map((h) => byZone.get(h) || []));
      if (!c.floor.length) c.floor = floorAll.slice();
    }
    ready = floorAll.length > 0;
    return ready;
  }

  /* ---------- the plan: what a cat wants to be doing in each 3.5 minute slot ---------- */
  function plan(ci, n) {
    const c = CATS[ci], r = hash(ci * 7919 + 11, n);
    if (r < 0.58 && c.naps.length) return { k: 'nap', idx: Math.floor(hash(ci * 31 + 5, Math.floor((n + ci) / 2)) * c.naps.length) };
    const roam = r > 0.9, pool = roam ? floorAll : c.floor;
    return { k: r < 0.78 ? 'loaf' : roam ? 'sit' : 'groom', tile: pool[Math.floor(hash(ci * 17 + 3, n * 13 + 1) * pool.length)], face: hash(n, ci + 99) < 0.5 ? 1 : -1 };
  }
  function goals(now, busy) {
    const taken = new Set();
    return CATS.map((c, ci) => {
      const n = Math.floor((now + ci * 53) / SLOT);
      let g = plan(ci, n);
      if (g.k === 'nap') {
        let s = null;
        for (let q = 0; q < c.naps.length && !s; q++) { const cand = c.naps[(g.idx + q) % c.naps.length]; if (!busy.has(String(cand.id)) && !taken.has(cand.id)) s = cand; }
        if (s) { taken.add(s.id); g = { k: 'nap', seat: s }; } else g = { k: 'loaf', tile: c.floor[Math.floor(hash(ci, n) * c.floor.length)], face: 1 };
      }
      return g;
    });
  }

  /* ---------- walking ---------- */
  function bfs(si, sj, gi, gj) {
    if (si === gi && sj === gj) return [];
    const ok = (i, j) => i >= 0 && j >= 0 && i < W && j < H && okT[j * W + i] === 1;
    const prev = new Int32Array(W * H).fill(-1), q = [sj * W + si];
    if (si < 0 || sj < 0 || si >= W || sj >= H) return null;
    prev[sj * W + si] = sj * W + si;
    const N = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
    for (let h = 0; h < q.length; h++) {
      const cur = q[h], ci = cur % W, cj = (cur / W) | 0;
      if (ci === gi && cj === gj) { const path = []; let k = cur; while (k !== sj * W + si) { path.push([k % W, (k / W) | 0]); k = prev[k]; } return path.reverse(); }
      for (const [a, b] of N) {
        const ni = ci + a, nj = cj + b; if (!ok(ni, nj) || prev[nj * W + ni] !== -1) continue;
        if (a && b && (!ok(ci + a, cj) || !ok(ci, cj + b))) continue;       // no cutting corners past furniture
        prev[nj * W + ni] = cur; q.push(nj * W + ni);
      }
    }
    return null;
  }
  const agents = CATS.map((c) => ({ c, x: 0, y: 0, z: 0, placed: false, path: [], key: '', pose: 'stand', dir: 1, seat: null, hop: null, t: Math.random() * 10, heart: 0, pause: 0 }));
  const faceDir = (dx, dy) => ((dx - dy) >= 0 ? 1 : -1);          // screen right or left
  const seatDir = (s) => (s.facing === 'E' || s.facing === 'S' ? 1 : -1);
  function place(a, g) {
    a.placed = true; a.path = []; a.hop = null;
    if (g.k === 'nap') { a.seat = g.seat; a.x = g.seat.i + 0.5; a.y = g.seat.j + 0.5; a.z = g.seat.seatZ || 11; a.pose = 'sleep'; a.dir = seatDir(g.seat); }
    else { a.seat = null; a.x = g.tile[0] + 0.5; a.y = g.tile[1] + 0.5; a.z = 0; a.pose = g.k; a.dir = g.face; }
  }
  function stepCat(a, g, dt) {
    a.t += dt; if (a.heart > 0) a.heart = Math.max(0, a.heart - dt);
    if (!a.placed) { place(a, g); return; }
    if (a.hop) {
      const h = a.hop; h.t += dt; const k = Math.min(1, h.t / HOP);
      a.x = h.from[0] + (h.to[0] - h.from[0]) * k; a.y = h.from[1] + (h.to[1] - h.from[1]) * k;
      a.z = h.from[2] + (h.to[2] - h.from[2]) * k + Math.sin(k * Math.PI) * 9; a.pose = 'hop';
      if (k >= 1) { a.hop = null; a.z = h.to[2]; if (h.seat) { a.seat = h.seat; a.pose = 'sleep'; a.dir = seatDir(h.seat); } else a.pose = 'stand'; }
      return;
    }
    if (a.seat && (g.k !== 'nap' || g.seat !== a.seat)) {                 // someone wants this seat (or nap time is over): hop down
      const s = a.seat, ap = s.approach; a.seat = null;
      a.hop = { from: [s.i + 0.5, s.j + 0.5, s.seatZ || 11], to: [ap[0] + 0.5, ap[1] + 0.5, 0], t: 0, seat: null }; a.dir = faceDir(ap[0] - s.i, ap[1] - s.j);
      return;
    }
    if (a.seat) { a.pose = 'sleep'; return; }
    if (a.pause > 0) { a.pause -= dt; a.pose = 'sit'; a.path = []; a.key = ''; return; }
    const tgt = g.k === 'nap' ? g.seat.approach : g.tile, key = g.k === 'nap' ? 'n' + g.seat.id : 't' + tgt[0] + ',' + tgt[1];
    const tx = tgt[0] + 0.5, ty = tgt[1] + 0.5;
    if (Math.hypot(tx - a.x, ty - a.y) > 0.06) {
      if (a.key !== key || !a.path.length) {
        a.key = key; a.path = bfs(Math.floor(a.x), Math.floor(a.y), tgt[0], tgt[1]) || [];
        if (!a.path.length) a.path = [[tgt[0], tgt[1]]];
      }
      const nx = a.path[0][0] + 0.5, ny = a.path[0][1] + 0.5, dx = nx - a.x, dy = ny - a.y, d = Math.hypot(dx, dy), st = SPEED * dt;
      if (d <= st) { a.x = nx; a.y = ny; a.path.shift(); } else { a.x += dx / d * st; a.y += dy / d * st; }
      if (d > 0.001) a.dir = faceDir(dx, dy);
      a.pose = 'walk';
      return;
    }
    a.path = []; a.key = key;
    if (g.k === 'nap') { a.hop = { from: [a.x, a.y, 0], to: [g.seat.i + 0.5, g.seat.j + 0.5, g.seat.seatZ || 11], t: 0, seat: g.seat }; a.dir = faceDir(g.seat.i - tgt[0], g.seat.j - tgt[1]); return; }
    a.pose = g.k; a.dir = g.face;
  }
  const NOBODY = new Set();
  function update(dt, busy) {
    if (!setup()) return;
    const now = tOverride != null ? tOverride : Date.now() / 1000;
    const G = goals(now, busy instanceof Set ? busy : NOBODY);
    for (let k = 0; k < agents.length; k++) stepCat(agents[k], G[k], Math.min(0.1, Math.max(0, dt)));
  }

  /* ---------- pixel art: right-facing, anchored at the feet; mirrored for left ---------- */
  function shape(c, rects, coat) {         // 1px plus-shaped outline, then the fills
    for (const [x, y, w, h] of rects) { P.rect(c, x - 1, y, w + 2, h, coat.o); P.rect(c, x, y - 1, w, h + 2, coat.o); }
    for (const [x, y, w, h, col] of rects) P.rect(c, x, y, w, h, col);
  }
  function catArt(c, coat, pose, f) {
    const b = coat.b, d = coat.d, l = coat.l, tab = coat.k === 'tabby', cal = coat.k === 'calico', blk = coat.k === 'solid';
    const belly = cal ? b : l, R = [];
    if (pose === 'sleep') {                                    // curled up like a cinnamon bun
      const ry = f ? 3.9 : 3.5;
      P.ellipse(c, 0, -3, 7.2, ry + 1, coat.o); P.ellipse(c, 0, -3, 6.2, ry, b);
      if (blk) P.ellipse(c, -1, -4, 4, 1.6, l);
      if (tab) { for (const x of [-4, -1, 2]) P.rect(c, x, -6, 1, 2, d); }
      if (cal) { P.ellipse(c, -2, -4, 2.6, 1.8, d); P.ellipse(c, 2, -5, 2, 1.3, l); }
      for (const [x, y] of [[-5, -1], [-4, 0], [-3, 0], [-2, 0], [-1, 0], [0, 0]]) P.rect(c, x, y, 1, 1, cal ? l : d);   // tail wrapped round
      P.ellipse(c, 3.6, -2.4, 3.2, 2.6, coat.o); P.ellipse(c, 3.6, -2.4, 2.4, 1.9, cal ? l : b);                       // head tucked in
      P.rect(c, 2, -5, 1, 1, cal ? d : b); P.rect(c, 5, -5, 1, 1, cal ? l : b); P.rect(c, 2, -6, 1, 1, coat.o); P.rect(c, 5, -6, 1, 1, coat.o);
      P.rect(c, 3, -2, 2, 1, blk ? '#151213' : coat.e);                                                                // closed eyes
      if (!blk) P.rect(c, 5, -1, 1, 1, PINK);
      return;
    }
    if (pose === 'walk' || pose === 'stand' || pose === 'hop') {
      const legs = pose === 'hop' ? [-5, -3, 2, 4] : pose === 'stand' ? [-5, -3, 1, 3] : (f % 2 ? [-5, -4, 1, 2] : [-6, -3, 0, 3]);
      const tail = pose === 'walk' && f % 2 ? [[-7, -7], [-8, -8], [-8, -9], [-8, -10], [-7, -11]] : [[-7, -7], [-8, -8], [-9, -9], [-9, -10], [-8, -11]];
      for (const [x, y] of tail) R.push([x, y, 1, 1, b]);
      R.push([-6, -8, 10, 4, b]);
      legs.forEach((x, k) => R.push([x, -4, 1, 4, k % 2 ? b : d]));
      R.push([3, -11, 5, 4, b], [3, -12, 1, 1, b], [6, -12, 1, 1, b], [8, -9, 1, 2, cal ? b : l]);
      shape(c, R, coat);
      P.rect(c, -5, -5, 8, 1, belly);
      if (tab) { for (const x of [-4, -1, 2]) P.rect(c, x, -8, 1, 2, d); P.rect(c, 5, -11, 1, 1, d); P.rect(c, -8, -9, 1, 1, d); }
      if (blk) P.rect(c, -5, -8, 7, 1, l);
      if (cal) { P.rect(c, -5, -8, 3, 2, d); P.rect(c, 0, -8, 3, 2, l); P.rect(c, 3, -11, 2, 2, l); P.rect(c, 6, -12, 1, 1, d); P.rect(c, -8, -11, 1, 2, l); }
      for (const x of legs) P.rect(c, x, -1, 1, 1, cal ? b : l);
      P.rect(c, 6, -10, 1, 1, coat.e); P.rect(c, 8, -10, 1, 1, PINK);
      return;
    }
    // sitting family: sit / groom / loaf
    if (pose === 'loaf') {
      R.push([-6, -6, 10, 5, b], [-5, -7, 8, 1, b], [-7, -2, 3, 2, b], [2, -10, 5, 4, b], [2, -11, 1, 1, b], [5, -11, 1, 1, b], [7, -8, 1, 2, cal ? b : l]);
      shape(c, R, coat);
      P.rect(c, -5, -2, 8, 1, belly);
      if (tab) { for (const x of [-3, 0]) P.rect(c, x, -7, 1, 2, d); P.rect(c, 4, -10, 1, 1, d); P.rect(c, -7, -2, 1, 1, d); }
      if (blk) P.rect(c, -4, -7, 6, 1, l);
      if (cal) { P.rect(c, -4, -7, 3, 2, d); P.rect(c, 0, -6, 3, 2, l); P.rect(c, 2, -10, 2, 2, l); P.rect(c, 5, -11, 1, 1, d); P.rect(c, -7, -2, 2, 1, l); }
      if (f) P.rect(c, 4, -9, 2, 1, blk ? '#151213' : coat.e); else P.rect(c, 5, -9, 1, 1, coat.e);   // slow blink
      P.rect(c, 7, -9, 1, 1, PINK);
      return;
    }
    const groom = pose === 'groom', up = groom && f;
    R.push([-4, -6, 5, 5, b], [-3, -7, 3, 1, b], [0, -10, 3, 9, b], [-1, up ? -13 : -14, 5, 4, b], [-1, up ? -14 : -15, 1, 1, b], [2, up ? -14 : -15, 1, 1, b], [4, up ? -11 : -12, 1, 2, cal ? b : l]);
    R.push([-5, -1, 8, 1, cal ? l : b]);
    if (groom) R.push([3, up ? -12 : -9, 1, up ? 3 : 2, cal ? b : l]);
    shape(c, R, coat);
    P.rect(c, 1, -8, 2, 5, belly); P.rect(c, 1, -1, 1, 1, cal ? b : l); P.rect(c, 3, -1, 1, 1, cal ? b : l);
    if (tab) { P.rect(c, -3, -5, 1, 2, d); P.rect(c, -1, -6, 1, 2, d); P.rect(c, 1, up ? -13 : -14, 1, 1, d); P.rect(c, -4, -1, 1, 1, d); P.rect(c, 0, -1, 1, 1, d); }
    if (blk) P.rect(c, -3, -6, 3, 1, l);
    if (cal) { P.rect(c, -3, -6, 3, 2, d); P.rect(c, -1, up ? -13 : -14, 2, 2, l); P.rect(c, 2, up ? -14 : -15, 1, 1, d); }
    if (groom && up) P.rect(c, 2, -12, 1, 1, blk ? '#151213' : coat.e); else P.rect(c, 2, up ? -12 : -13, 1, 1, coat.e);
    P.rect(c, 4, up ? -11 : -12, 1, 1, PINK);
    if (!groom && f) P.rect(c, -6, -2, 1, 1, cal ? l : b);                                            // tail tip flick
  }
  function sprite(coat, id, pose, f, dir) {
    return P.sprite('cat|' + id + '|' + pose + '|' + f + '|' + dir, 30, 26, 15, 22, (c) => { if (dir < 0) c.scale(-1, 1); catArt(c, coat, pose, f); });
  }
  function frameOf(a) {
    switch (a.pose) {
      case 'walk': return Math.floor(a.t * 7) % 2;
      case 'sleep': return Math.floor(a.t * 0.55) % 2;
      case 'loaf': return (a.t % 6) > 5.7 ? 1 : 0;
      case 'groom': return Math.floor(a.t * 2.5) % 4 < 3 && (a.t % 9) < 6 ? Math.floor(a.t * 2.5) % 2 : 0;
      case 'sit': return (a.t % 4) > 3.6 ? 1 : 0;
      default: return 0;
    }
  }
  function heart(c, x, y, al) {
    c.globalAlpha = al; P.rect(c, x - 2, y, 2, 2, '#ff7a9a'); P.rect(c, x + 1, y, 2, 2, '#ff7a9a'); P.rect(c, x - 2, y + 1, 5, 2, '#ff7a9a'); P.rect(c, x - 1, y + 3, 3, 1, '#ff7a9a'); P.rect(c, x, y + 4, 1, 1, '#ff7a9a'); P.rect(c, x - 1, y, 1, 1, '#ffd0dc'); c.globalAlpha = 1;
  }
  function screenOf(a) { const p = SC.iso(a.x, a.y); return [p[0], p[1] - Math.round(a.z)]; }
  function drawables(list) {
    if (!ready) return;
    for (const a of agents) {
      if (!a.placed) continue;
      const g = SC.iso(a.x, a.y), [px, py] = screenOf(a), onSeat = a.seat || (a.hop && a.hop.seat && a.hop.t / HOP > 0.6);
      const d = a.seat ? a.seat.i + a.seat.j + 1 : a.x + a.y;
      list.push({ d, layer: a.seat ? 1.3 : 1, draw: (c) => {
        if (!a.seat && a.z < 6) { c.globalAlpha = 0.28; P.ellipse(c, g[0], g[1], 7, 2.5, '#0c0806'); c.globalAlpha = 1; }
        P.blit(c, sprite(a.c.coat, a.c.id, a.pose, frameOf(a), a.dir), px, py);
        if (a.pose === 'sleep' && onSeat) { const ph = (a.t * 0.4) % 1; c.globalAlpha = 0.7 * (1 - ph); P.rect(c, px + 6 + Math.round(ph * 4), py - 9 - Math.round(ph * 8), 3, 1, '#c9d2ff'); P.rect(c, px + 7 + Math.round(ph * 4), py - 10 - Math.round(ph * 8), 1, 1, '#c9d2ff'); P.rect(c, px + 6 + Math.round(ph * 4), py - 11 - Math.round(ph * 8), 3, 1, '#c9d2ff'); c.globalAlpha = 1; }
        if (a.heart > 0) { const k = 1 - a.heart / 1.8; heart(c, px, py - 22 - Math.round(k * 10), Math.min(1, a.heart * 1.5)); }
      } });
    }
  }
  function hit(wx, wy) {
    let best = null;
    for (const a of agents) {
      if (!a.placed) continue;
      const [px, py] = screenOf(a), tall = a.pose === 'sit' || a.pose === 'groom' ? 17 : 13;
      if (wx < px - 10 || wx > px + 10 || wy < py - tall || wy > py + 3) continue;
      const depth = (a.seat ? a.seat.i + a.seat.j + 1 : a.x + a.y) + 0.3;
      if (!best || depth > best.depth) best = { cat: a.c.id, name: a.c.name, depth, x: a.x, y: a.y, seat: a.seat ? a.seat.id : null };
    }
    return best;
  }
  const LINES = {
    sleep: ['{n} stretches one paw, purrs, and goes back to sleep.', '{n} is fast asleep. A gentle scratch behind the ears gets a sleepy purr.', '{n} opens one eye, then curls up tighter.'],
    loaf: ['{n} purrs and leans into your hand.', '{n} slow-blinks at you. That means you are friends now.', '{n} kneads the floor happily.'],
    walk: ['{n} stops for a scratch behind the ears.', '{n} weaves around your ankles.', '{n} headbutts your hand.'],
    groom: ['{n} pauses mid-wash to let you scratch their chin.', '{n} purrs, then goes back to grooming.'],
    sit: ['{n} rolls over for a belly rub. It is a trap.', '{n} purrs loudly.'],
  };
  function pet(id) {
    const a = agents.find((q) => q.c.id === id); if (!a) return '';
    a.heart = 1.8;
    const k = a.pose === 'hop' || a.pose === 'stand' ? 'walk' : a.pose, opts = LINES[k] || LINES.loaf;
    if (a.pose === 'walk') a.pause = 2.5;
    return opts[Math.floor(Math.random() * opts.length)].replace('{n}', a.c.name);
  }
  SC.pets = {
    update, drawables, hit, pet,
    near(x, y, r) { return agents.filter((a) => a.placed && Math.hypot(a.x - x, a.y - y) < r).map((a) => a.c.id); },
    cats: () => agents.map((a) => ({ id: a.c.id, name: a.c.name, x: a.x, y: a.y, z: a.z, pose: a.pose, seat: a.seat ? a.seat.id : null, placed: a.placed })),
    _test: { setTime(s) { tOverride = s; }, goals: (now, busy) => (setup() ? goals(now, busy || NOBODY) : []), plan, agents, sprite, CATS },
  };
})(window.SC);
