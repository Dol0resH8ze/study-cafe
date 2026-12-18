/* Study Cafe — arcade cabinets in the gaming room.
   Six small original games drawn on a 168x144 pixel screen:
     maze   "Bean Maze"        steer a coffee bean through a caramel maze, collect sugar cubes,
                               espresso shots curdle the milk blobs so you can bump them.
     snake  "Latte Line"       pour a growing line of foam, collect beans, avoid the rim and yourself.
     bricks "Saucer Smash"     bounce a sugar cube off a saucer to clear rows of biscuits.
     stack  "Layer Cake"       one button: drop the sliding layer of sponge on the cake; what hangs over falls off.
     drip   "Drip Drop"        slide a glass under a leaky espresso pipe, catch the drips, dodge the ice cubes.
     hop    "Marshmallow Hop"  a marshmallow bounces from saucer to saucer up into the rainy night sky.
   API: SC.arcade.open(id, { machine, onClose(score, best, id), onBest(score, id) }), close(), isOpen(), current(),
        GAMES (id -> { name, help, pad }), on(fn) to hear 'open' | 'start' | 'over' | 'close' (the high score
        board in fun.js listens and fills the board element on the attract and game over screens).
   The overlay runs its own animation loop while open and captures the keyboard (Esc leaves). */
window.SC = window.SC || {};
(function (SC) {
  'use strict';

  const GW = 168, GH = 144, LSK = 'studycafe.v3.arcade';
  // pad: which touch controls show ('dpad' all four arrows, 'lr' left and right, 'go' just the big button);
  // pointer: drag or hover on the screen steers; tap: tapping the screen is the action button while playing
  const GAMES = {
    maze: { name: 'Bean Maze', help: 'Arrows or WASD steer the bean. Collect every sugar cube. Grab an espresso shot and the milk blobs curdle, so you can bump them for points.', pad: 'dpad' },
    snake: { name: 'Latte Line', help: 'Arrows or WASD turn the pour. Collect coffee beans to grow the line. Don\'t hit the rim or your own foam.', pad: 'dpad' },
    bricks: { name: 'Saucer Smash', help: 'Left and right (or drag) move the saucer. Space launches the sugar cube. Clear every biscuit.', pad: 'lr', pointer: true, tap: true },
    stack: { name: 'Layer Cake', help: 'Space, GO or a tap drops the sliding layer of sponge. Whatever hangs over the edge falls off, so line it up. Three perfect drops in a row make the cake wider again.', pad: 'go', tap: true },
    drip: { name: 'Drip Drop', help: 'Left and right (or drag) slide the glass. Catch the coffee drips to fill it, dodge the ice cubes. Three misses and your shift is over.', pad: 'lr', pointer: true },
    hop: { name: 'Marshmallow Hop', help: 'Left and right (or drag) steer the marshmallow. It bounces on every saucer, so climb as high as you can and don\'t fall off the bottom.', pad: 'lr', pointer: true },
  };
  for (const k of Object.keys(GAMES)) Object.freeze(GAMES[k]);
  Object.freeze(GAMES);
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  // personal bests per game; through SC.store when it is there so they follow a signed-in player
  const LS = {
    get() {
      try {
        const o = SC.store ? SC.store.get(LSK, {}) : JSON.parse(window.localStorage.getItem(LSK) || '{}');
        return o && typeof o === 'object' && !Array.isArray(o) ? o : {};
      } catch (e) { return {}; }
    },
    set(o) { try { if (SC.store) SC.store.set(LSK, o); else window.localStorage.setItem(LSK, JSON.stringify(o)); } catch (e) { /* storage blocked */ } },
  };
  function rng(seed) {
    let a = seed >>> 0;
    return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }

  /* ---------- tiny 3x5 pixel font ---------- */
  const FONT = {
    A: '010101111101101', B: '110101110101110', C: '011100100100011', D: '110101101101110', E: '111100110100111',
    F: '111100110100100', G: '011100101101011', H: '101101111101101', I: '111010010010111', J: '001001001101010',
    K: '101101110101101', L: '100100100100111', M: '101111111101101', N: '110101101101101', O: '010101101101010',
    P: '110101110100100', Q: '010101101110011', R: '110101110101101', S: '011100010001110', T: '111010010010010',
    U: '101101101101111', V: '101101101101010', W: '101101111111101', X: '101101010101101', Y: '101101010010010',
    Z: '111001010100111', 0: '111101101101111', 1: '010110010010111', 2: '110001010100111', 3: '110001010001110',
    4: '101101111001001', 5: '111100110001110', 6: '011100111101111', 7: '111001010010010', 8: '111101111101111',
    9: '111101111001110', ' ': '000000000000000', '!': '010010010000010', '.': '000000000000010', ':': '000010000010000',
    '-': '000000111000000', '/': '001001010100100', '?': '110001010000010', '\'': '010010000000000', '+': '000010111010000',
  };
  function txt(c, s, x, y, col, k, al, sh) {
    s = String(s).toUpperCase(); k = k || 1;
    const w = s.length * 4 * k - k;
    if (al === 'c') x -= Math.floor(w / 2); else if (al === 'r') x -= w;
    if (sh) txt(c, s, x + k, y + k, sh, k, 'l');
    c.fillStyle = col;
    for (let n = 0; n < s.length; n++) {
      const g = FONT[s[n]] || FONT['?'];
      for (let b = 0; b < 15; b++) if (g.charCodeAt(b) === 49) c.fillRect(x + n * 4 * k + (b % 3) * k, y + ((b / 3) | 0) * k, k, k);
    }
    return w;
  }
  const R = (c, x, y, w, h, col) => { c.fillStyle = col; c.fillRect(Math.round(x), Math.round(y), w, h); };
  const pad = (n, w) => String(Math.max(0, Math.floor(n))).padStart(w, '0');
  const DIRS = { u: [0, -1], d: [0, 1], l: [-1, 0], r: [1, 0] };
  const OPP = { u: 'd', d: 'u', l: 'r', r: 'l' };

  /* =====================================================================================
     Bean Maze
     ===================================================================================== */
  function BeanMaze() {
    const MWd = 19, MHt = 15, T = 8, OX = 8, OY = 16;
    const HOME = [9, 7], START = [9, 13], SHOTS = [[1, 3], [17, 3], [1, 11], [17, 11]];
    let grid, dots, left, maze = null, seed = 1, level = 1, lives = 3, score = 0, over = false;
    let bean, blobs, fright = 0, chain = 0, phase = 'play', phT = 0, t = 0, pops = [];
    function build(sd) {
      const r = rng(sd), g = [];
      for (let y = 0; y < MHt; y++) g.push(new Array(MWd).fill(1));
      const seen = new Set(['9,7']), st = [[9, 7]]; g[7][9] = 0;
      while (st.length) {
        const [x, y] = st[st.length - 1];
        const nb = [[2, 0], [-2, 0], [0, 2], [0, -2]].map(([dx, dy]) => [x + dx, y + dy, dx, dy])
          .filter(([nx, ny]) => nx >= 1 && nx <= 9 && ny >= 1 && ny <= 13 && !seen.has(nx + ',' + ny));
        if (!nb.length) { st.pop(); continue; }
        const [nx, ny, dx, dy] = nb[Math.floor(r() * nb.length)];
        g[y + dy / 2][x + dx / 2] = 0; g[ny][nx] = 0; seen.add(nx + ',' + ny); st.push([nx, ny]);
      }
      // braid: no dead ends, so the bean can always slip away
      const exits = (x, y) => [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([dx, dy]) => (x === 9 && dx === 1 ? g[y][8] === 0 : g[y + dy][x + dx] === 0)).length;
      for (let y = 1; y <= 13; y += 2) for (let x = 1; x <= 9; x += 2) {
        if (exits(x, y) > 1) continue;
        const opts = [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([dx, dy]) => {
          const wx = x + dx, wy = y + dy, cx = x + 2 * dx, cy = y + 2 * dy;
          return g[wy][wx] === 1 && cx >= 1 && cy >= 1 && cy <= 13 && cx <= 9;
        });
        if (opts.length) { const [dx, dy] = opts[Math.floor(r() * opts.length)]; g[y + dy][x + dx] = 0; }
      }
      // a few extra openings for loops
      for (let n = 0; n < 5; n++) {
        const x = 1 + 2 * Math.floor(r() * 4), y = 1 + 2 * Math.floor(r() * 7), d = r() < 0.5 ? [1, 0] : [0, 1];
        if (y + 2 * d[1] <= 13) g[y + d[1]][x + d[0]] = 0;
      }
      for (let y = 0; y < MHt; y++) for (let x = 0; x < 9; x++) g[y][MWd - 1 - x] = g[y][x];
      return g;
    }
    function bake() {
      maze = document.createElement('canvas'); maze.width = MWd * T; maze.height = MHt * T;
      const c = maze.getContext('2d');
      R(c, 0, 0, maze.width, maze.height, '#1f130d');
      for (let y = 0; y < MHt; y++) for (let x = 0; x < MWd; x++) {
        if (!grid[y][x]) { if ((x + y) % 2 === 0) R(c, x * T + 3, y * T + 3, 2, 2, '#26170f'); continue; }
        const px = x * T, py = y * T, open = (dx, dy) => { const xx = x + dx, yy = y + dy; return xx >= 0 && yy >= 0 && xx < MWd && yy < MHt && !grid[yy][xx]; };
        R(c, px, py, T, T, '#6b3b22');
        R(c, px + 1, py + 1, T - 2, T - 2, '#7d4a2b');
        if (open(0, -1)) R(c, px, py, T, 2, '#d6a66a');
        if (open(0, 1)) { R(c, px, py + T - 2, T, 2, '#3b2417'); R(c, px, py + T - 3, T, 1, '#5a3220'); }
        if (open(-1, 0)) R(c, px, py, 1, T, '#c98a4a');
        if (open(1, 0)) R(c, px + T - 1, py, 1, T, '#4a2a18');
      }
    }
    function newMaze() {
      grid = build(seed * 7919 + level * 131); bake();
      dots = []; left = 0;
      for (let y = 0; y < MHt; y++) { dots.push(new Array(MWd).fill(0)); for (let x = 0; x < MWd; x++) if (!grid[y][x]) { dots[y][x] = 1; left++; } }
      for (const [x, y] of SHOTS) { if (!grid[y][x]) dots[y][x] = 2; }
      for (const [x, y] of [HOME, START]) { if (dots[y][x]) { dots[y][x] = 0; left--; } }
      left = 0; for (const row of dots) for (const v of row) if (v) left++;
    }
    const open = (x, y) => x >= 0 && y >= 0 && x < MWd && y < MHt && !grid[y][x];
    function place() {
      bean = { x: START[0], y: START[1], d: null, want: null, p: 0, sp: 4.6 + 0.25 * (level - 1) };
      blobs = [0, 1, 2].map((k) => ({ k, x: HOME[0], y: HOME[1], d: null, p: 0, wait: 1.2 + k * 2.6, mode: 'chase' }));
      fright = 0; chain = 0;
    }
    function startGame() { seed = Math.floor(Math.random() * 1e6); level = 1; lives = 3; score = 0; over = false; newMaze(); place(); phase = 'ready'; phT = 1.4; t = 0; pops = []; }
    const posOf = (e) => (e.d ? [e.x + DIRS[e.d][0] * e.p, e.y + DIRS[e.d][1] * e.p] : [e.x, e.y]);
    function stepEntity(e, sp, dt, choose) {
      let mv = sp * dt;
      if (!e.d) { const nd = choose(e); if (!nd) return; e.d = nd; e.p = 0; }
      while (mv > 0 && e.d) {
        const need = 1 - e.p;
        if (mv < need) { e.p += mv; mv = 0; break; }
        mv -= need; e.x += DIRS[e.d][0]; e.y += DIRS[e.d][1]; e.p = 0;
        if (e === bean) eat(e.x, e.y);
        const nd = choose(e);
        if (!nd) { e.d = null; break; }
        e.d = nd;
      }
    }
    function eat(x, y) {
      const v = dots[y][x]; if (!v) return;
      dots[y][x] = 0; left--;
      if (v === 1) score += 10;
      else { score += 50; fright = Math.max(2.5, 6.5 - 0.5 * (level - 1)); chain = 0; for (const b of blobs) if (b.mode === 'chase' && b.wait <= 0) { b.mode = 'fright'; if (b.d && b.p > 0) { b.x += DIRS[b.d][0]; b.y += DIRS[b.d][1]; b.d = OPP[b.d]; b.p = 1 - b.p; } } }
      if (left <= 0) { phase = 'clear'; phT = 1.8; }
    }
    function beanChoose(e) {
      if (e.want && open(e.x + DIRS[e.want][0], e.y + DIRS[e.want][1])) return e.want;
      if (e.d && open(e.x + DIRS[e.d][0], e.y + DIRS[e.d][1])) return e.d;
      return null;
    }
    function blobChoose(b) {
      const opts = Object.keys(DIRS).filter((d) => open(b.x + DIRS[d][0], b.y + DIRS[d][1]));
      let cand = opts.filter((d) => d !== OPP[b.d]);
      if (!cand.length) cand = opts;
      if (!cand.length) return null;
      if (b.mode === 'fright') return cand[Math.floor(Math.random() * cand.length)];
      let tx, ty;
      if (b.mode === 'home') {
        if (b.x === HOME[0] && b.y === HOME[1]) { b.mode = 'chase'; b.wait = 0.8; return null; }
        tx = HOME[0]; ty = HOME[1];
      }
      else {
        const [bx, by] = [bean.x, bean.y];
        if (b.k === 0) { tx = bx; ty = by; }
        else if (b.k === 1) { const dd = DIRS[bean.d || bean.want || 'u']; tx = bx + dd[0] * 3; ty = by + dd[1] * 3; }
        else { const far = Math.abs(b.x - bx) + Math.abs(b.y - by) > 7; if (far || Math.random() < 0.35) { tx = bx; ty = by; } else return cand[Math.floor(Math.random() * cand.length)]; }
      }
      let best = cand[0], bd = 1e9;
      for (const d of cand) { const nx = b.x + DIRS[d][0], ny = b.y + DIRS[d][1], dd = (nx - tx) ** 2 + (ny - ty) ** 2; if (dd < bd) { bd = dd; best = d; } }
      return best;
    }
    function update(dt, inp) {
      t += dt;
      for (const p of pops) p.t -= dt; pops = pops.filter((p) => p.t > 0);
      if (phase === 'ready') { phT -= dt; if (inp.want) bean.want = inp.want; if (phT <= 0) phase = 'play'; return; }
      if (phase === 'dead') { phT -= dt; if (phT <= 0) { lives--; if (lives <= 0) { over = true; return; } place(); phase = 'ready'; phT = 1.2; } return; }
      if (phase === 'clear') { phT -= dt; if (phT <= 0) { level++; newMaze(); place(); phase = 'ready'; phT = 1.4; } return; }
      if (inp.want) {
        bean.want = inp.want;
        if (bean.d && inp.want === OPP[bean.d] && bean.p > 0) { bean.x += DIRS[bean.d][0]; bean.y += DIRS[bean.d][1]; bean.d = inp.want; bean.p = 1 - bean.p; }
      }
      stepEntity(bean, bean.sp, dt, beanChoose);
      if (fright > 0) { fright -= dt; if (fright <= 0) for (const b of blobs) if (b.mode === 'fright') b.mode = 'chase'; }
      const base = 3.7 + 0.35 * (level - 1);
      for (const b of blobs) {
        if (b.wait > 0) { b.wait -= dt; continue; }
        const sp = b.mode === 'fright' ? 2.4 : b.mode === 'home' ? 9 : base + b.k * 0.15;
        stepEntity(b, sp, dt, blobChoose);
      }
      const [px, py] = posOf(bean);
      for (const b of blobs) {
        if (b.wait > 0 || b.mode === 'home') continue;
        const [qx, qy] = posOf(b);
        if (Math.abs(px - qx) + Math.abs(py - qy) < 0.75) {
          if (b.mode === 'fright') { const pts = 200 * Math.pow(2, Math.min(chain, 3)); chain++; score += pts; pops.push({ x: qx, y: qy, s: pts, t: 0.9 }); b.mode = 'home'; }
          else { phase = 'dead'; phT = 1.4; return; }
        }
      }
    }
    const sx = (x) => OX + x * T + T / 2, sy = (y) => OY + y * T + T / 2;
    function drawBean(c, x, y, d, sq) {
      const vert = d === 'u' || d === 'd';
      const rows = sq ? [2, 6, 7, 7, 6, 2] : [3, 5, 7, 7, 5, 3];
      const h = rows.length, y0 = Math.round(y - h / 2);
      for (let r = 0; r < h; r++) {
        const w = rows[r];
        if (vert) { R(c, Math.round(x - h / 2) + r, Math.round(y - w / 2), 1, w, '#8a4b2a'); }
        else R(c, Math.round(x - w / 2), y0 + r, w, 1, '#8a4b2a');
      }
      if (vert) { R(c, Math.round(x - h / 2) + 1, Math.round(y - 2), 1, 2, '#c07a48'); R(c, Math.round(x), Math.round(y - 2), 1, 4, '#2e170c'); R(c, Math.round(x) - 1, Math.round(y) + 1, 1, 1, '#2e170c'); }
      else { R(c, Math.round(x - 2), y0 + 1, 2, 1, '#c07a48'); R(c, Math.round(x - 2), Math.round(y), 4, 1, '#2e170c'); R(c, Math.round(x) + 1, Math.round(y) - 1, 1, 1, '#2e170c'); }
    }
    const BLOBC = ['#fbf6ec', '#efd2a2', '#e3e8d8'];
    function drawBlob(c, b, x, y) {
      x = Math.round(x); y = Math.round(y);
      if (b.mode === 'home') {
        R(c, x - 3, y + 1, 7, 2, 'rgba(240,232,220,.55)');
        R(c, x - 2, y - 1, 2, 2, '#fff'); R(c, x + 1, y - 1, 2, 2, '#fff'); R(c, x - 1, y, 1, 1, '#2a1a12'); R(c, x + 2, y, 1, 1, '#2a1a12');
        return;
      }
      const fr = b.mode === 'fright', flash = fr && fright < 1.6 && Math.floor(t * 8) % 2 === 0;
      const col = fr ? (flash ? '#f6ead8' : '#9fb4d8') : BLOBC[b.k];
      const wob = Math.floor(t * 6 + b.k) % 2;
      R(c, x, y - 4, 1, 1, col); R(c, x - 1, y - 3, 3, 1, col); R(c, x - 2, y - 2, 5, 1, col);
      R(c, x - 3, y - 1, 7, 4, col); R(c, x - 2, y + 3, 5, 1, col);
      if (wob) { R(c, x - 3, y + 3, 1, 1, col); R(c, x + 3, y + 3, 1, 1, col); }
      R(c, x - 2, y - 2, 1, 2, 'rgba(255,255,255,.7)');
      if (fr) { R(c, x - 2, y, 1, 1, '#2a2440'); R(c, x + 2, y, 1, 1, '#2a2440'); R(c, x - 2, y + 2, 1, 1, '#2a2440'); R(c, x, y + 2, 1, 1, '#2a2440'); R(c, x - 1, y + 1, 1, 1, '#2a2440'); R(c, x + 1, y + 1, 1, 1, '#2a2440'); R(c, x + 2, y + 2, 1, 1, '#2a2440'); return; }
      const dd = DIRS[b.d || 'd'];
      R(c, x - 2, y - 1, 2, 2, '#ffffff'); R(c, x + 1, y - 1, 2, 2, '#ffffff');
      R(c, x - 2 + (dd[0] > 0 ? 1 : 0), y - 1 + (dd[1] > 0 ? 1 : 0), 1, 1, '#3b2417'); R(c, x + 1 + (dd[0] > 0 ? 1 : 0), y - 1 + (dd[1] > 0 ? 1 : 0), 1, 1, '#3b2417');
    }
    function draw(c) {
      R(c, 0, 0, GW, GH, '#140c08');
      if (!maze) return;
      c.drawImage(maze, OX, OY);
      for (let y = 0; y < MHt; y++) for (let x = 0; x < MWd; x++) {
        const v = dots[y][x]; if (!v) continue;
        const px = sx(x), py = sy(y);
        if (v === 1) { R(c, px - 1, py - 1, 2, 2, '#fff4e0'); R(c, px, py, 1, 1, '#d9c7a8'); }
        else if (Math.floor(t * 4) % 2 === 0 || phase !== 'play') { R(c, px - 2, py - 2, 5, 4, '#f6ead8'); R(c, px - 1, py - 2, 3, 1, '#3b1f12'); R(c, px + 3, py - 1, 1, 2, '#f6ead8'); R(c, px - 2, py + 2, 5, 1, '#c7a77c'); }
      }
      blobs.forEach((b, i) => {
        let [x, y] = posOf(b); x = sx(x); y = sy(y);
        if (b.wait > 0 && b.x === HOME[0] && b.y === HOME[1]) { x += (i - 1) * 5; y += Math.floor(t * 3 + i) % 2 ? -1 : 0; }
        drawBlob(c, b, x, y);
      });
      if (!(phase === 'dead' && Math.floor(t * 10) % 2 === 0)) {
        const [bx, by] = posOf(bean);
        drawBean(c, sx(bx), sy(by), bean.d || bean.want || 'r', bean.d && Math.floor(t * 8) % 2 === 0);
      }
      for (const p of pops) txt(c, String(p.s), Math.round(sx(p.x)), Math.round(sy(p.y) - 8 - (0.9 - p.t) * 8), '#ffd9a0', 1, 'c', '#140c08');
      // HUD
      txt(c, 'SCORE ' + pad(score, 5), 6, 5, '#f6ead8', 1, 'l', '#3b2417');
      txt(c, 'LV ' + level, 84, 5, '#efd2a2', 1, 'c', '#3b2417');
      for (let k = 0; k < lives - 1; k++) drawBean(c, GW - 8 - k * 9, 7, 'r', false);
      if (phase === 'ready' && phT < 50) txt(c, level === 1 ? 'READY!' : 'LEVEL ' + level, GW / 2, OY + 9 * T + 2, '#ffd9a0', 1, 'c', '#140c08');
      if (phase === 'clear' && Math.floor(t * 6) % 2 === 0) txt(c, 'ALL CUBES!', GW / 2, OY + 9 * T + 2, '#ffd9a0', 1, 'c', '#140c08');
    }
    return {
      start: startGame, update, draw,
      get score() { return score; }, get over() { return over; },
      attract() { seed = 4242; level = 1; newMaze(); place(); phase = 'ready'; phT = 1e9; t = 0; },
      _state: () => ({ bean, blobs, left, lives, level, phase, fright }),
      _openAt: (x, y) => open(x, y),
    };
  }

  /* =====================================================================================
     Latte Line
     ===================================================================================== */
  function LatteLine() {
    const CW = 20, CH = 15, T = 8, OX = 4, OY = 18;
    let body, dir, queue, food, star, starT, eaten, score, over, stepT, t, deadT;
    function freeCell() {
      for (let n = 0; n < 400; n++) {
        const x = Math.floor(Math.random() * CW), y = Math.floor(Math.random() * CH);
        if (!body.some((b) => b[0] === x && b[1] === y) && !(food && food[0] === x && food[1] === y) && !(star && star[0] === x && star[1] === y)) return [x, y];
      }
      return null;
    }
    function startGame() {
      body = [[6, 7], [5, 7], [4, 7], [3, 7]]; dir = 'r'; queue = []; food = null; star = null; starT = 0; eaten = 0; score = 0; over = false; stepT = 0; t = 0; deadT = 0;
      food = freeCell();
    }
    const interval = () => Math.max(0.06, 0.135 - body.length * 0.0018);
    function update(dt, inp) {
      t += dt;
      if (deadT > 0) { deadT -= dt; if (deadT <= 0) over = true; return; }
      if (inp.want) {
        const last = queue.length ? queue[queue.length - 1] : dir;
        if (inp.want !== last && inp.want !== OPP[last] && queue.length < 3) queue.push(inp.want);
      }
      if (star) { starT -= dt; if (starT <= 0) star = null; }
      stepT += dt;
      while (stepT >= interval() && deadT <= 0) {
        stepT -= interval();
        if (queue.length) dir = queue.shift();
        const h = body[0], nx = h[0] + DIRS[dir][0], ny = h[1] + DIRS[dir][1];
        const grow = food && nx === food[0] && ny === food[1];
        const tail = body.length - (grow ? 0 : 1);
        if (nx < 0 || ny < 0 || nx >= CW || ny >= CH || body.slice(0, tail).some((b) => b[0] === nx && b[1] === ny)) { deadT = 1.1; return; }
        body.unshift([nx, ny]);
        if (grow) { score += 10; eaten++; food = freeCell(); if (eaten % 5 === 0) { star = freeCell(); starT = 6; } }
        else body.pop();
        if (star && nx === star[0] && ny === star[1]) { score += 50; star = null; }
      }
    }
    const sx = (x) => OX + x * T, sy = (y) => OY + y * T;
    function draw(c) {
      R(c, 0, 0, GW, GH, '#140c08');
      R(c, OX - 3, OY - 3, CW * T + 6, CH * T + 6, '#c98a4a'); R(c, OX - 2, OY - 2, CW * T + 4, CH * T + 4, '#7d4a2b');
      R(c, OX - 1, OY - 1, CW * T + 2, CH * T + 2, '#3b2417');
      R(c, OX, OY, CW * T, CH * T, '#4a2a18');
      for (let y = 0; y < CH; y++) for (let x = 0; x < CW; x++) if ((x + y) % 2) R(c, sx(x), sy(y), T, T, '#50301c');
      if (food) {
        const fx = sx(food[0]) + 4, fy = sy(food[1]) + 4;
        R(c, fx - 2, fy - 3, 4, 6, '#6b3b22'); R(c, fx - 3, fy - 2, 6, 4, '#6b3b22'); R(c, fx - 2, fy - 2, 1, 2, '#a06a3c'); R(c, fx, fy - 2, 1, 4, '#2e170c');
      }
      if (star && (starT > 1.5 || Math.floor(t * 8) % 2 === 0)) {
        const fx = sx(star[0]) + 4, fy = sy(star[1]) + 4;
        R(c, fx - 1, fy - 3, 2, 6, '#e8643c'); R(c, fx - 3, fy - 1, 6, 2, '#e8643c'); R(c, fx - 2, fy - 2, 4, 4, '#f2a04b'); R(c, fx - 1, fy - 1, 1, 1, '#ffe2b8');
      }
      if (body) {
        const dead = deadT > 0 && Math.floor(t * 10) % 2 === 0;
        for (let k = body.length - 1; k >= 0; k--) {
          const [x, y] = body[k], px = sx(x), py = sy(y), col = dead ? '#c24f2c' : k === 0 ? '#fffaf0' : (k % 2 ? '#e9d3b0' : '#f3e6d0');
          R(c, px + 1, py + 1, 6, 6, col);
          const n = body[k - 1];
          if (n) { const dx = n[0] - x, dy = n[1] - y; if (dx) R(c, px + (dx > 0 ? 6 : 0), py + 1, 2, 6, col); if (dy) R(c, px + 1, py + (dy > 0 ? 6 : 0), 6, 2, col); }
          if (k > 0 && k % 2 === 0 && !dead) R(c, px + 3, py + 3, 2, 2, '#c79a6a');
        }
        const [hx, hy] = body[0], dd = DIRS[dir];
        const ex = sx(hx) + 4 + dd[0] * 1, ey = sy(hy) + 4 + dd[1] * 1;
        if (dd[0]) { R(c, ex, ey - 2, 1, 1, '#3b2417'); R(c, ex, ey + 1, 1, 1, '#3b2417'); } else { R(c, ex - 2, ey, 1, 1, '#3b2417'); R(c, ex + 1, ey, 1, 1, '#3b2417'); }
      }
      txt(c, 'SCORE ' + pad(score, 5), 6, 6, '#f6ead8', 1, 'l', '#3b2417');
      txt(c, 'LENGTH ' + (body ? body.length : 0), GW - 6, 6, '#efd2a2', 1, 'r', '#3b2417');
    }
    return { start: startGame, update, draw, get score() { return score || 0; }, get over() { return over; }, attract() { startGame(); }, _state: () => ({ body, dir, food, star }) };
  }

  /* =====================================================================================
     Saucer Smash
     ===================================================================================== */
  function SaucerSmash() {
    const COLS = 8, ROWS = 5, BW = 18, BH = 7, GAP = 2, BX0 = 5, BY0 = 24, PY = 130, L = 3, RR = GW - 3, TOP = 16;
    const ROWC = ['#c24f2c', '#e8843c', '#e0b04a', '#d6a66a', '#8fbf98'];
    let bricks, pad_, ball, lives, score, level, over, serve, t, deadT, clearT;
    function layout() {
      bricks = [];
      for (let r = 0; r < ROWS; r++) for (let k = 0; k < COLS; k++) {
        let on = true;
        if (level % 3 === 2) on = (r + k) % 4 !== 3;
        else if (level % 3 === 0) on = Math.abs(k - 3.5) <= r + 0.5;
        if (!on) continue;
        const hard = level >= 2 && r === 0;
        bricks.push({ x: BX0 + k * (BW + GAP), y: BY0 + r * (BH + GAP), r, hp: hard ? 2 : 1, hard });
      }
    }
    function resetBall() { serve = true; ball = { x: pad_.x, y: PY - 3, vx: 0, vy: 0, sp: 82 + level * 8 }; }
    function startGame() { level = 1; lives = 3; score = 0; over = false; t = 0; deadT = 0; clearT = 0; pad_ = { x: GW / 2, w: 28 }; layout(); resetBall(); }
    function launch() { if (!serve) return; serve = false; const a = (Math.random() - 0.5) * 0.7; ball.vx = Math.sin(a) * ball.sp; ball.vy = -Math.cos(a) * ball.sp; }
    function update(dt, inp) {
      t += dt;
      if (deadT > 0) { deadT -= dt; if (deadT <= 0) { if (lives <= 0) { over = true; return; } resetBall(); } return; }
      if (clearT > 0) { clearT -= dt; if (clearT <= 0) { level++; pad_.w = Math.max(20, 28 - (level - 1) * 2); layout(); resetBall(); } return; }
      const sp = 150;
      if (inp.pointerX != null) pad_.x += (inp.pointerX - pad_.x) * Math.min(1, dt * 18);
      if (inp.left) pad_.x -= sp * dt;
      if (inp.right) pad_.x += sp * dt;
      pad_.x = clamp(pad_.x, L + pad_.w / 2, RR - pad_.w / 2);
      if (inp.action) launch();
      if (serve) { ball.x = pad_.x; ball.y = PY - 3; return; }
      const dist = Math.hypot(ball.vx, ball.vy) * dt, n = Math.max(1, Math.ceil(dist / 1.5));
      for (let s = 0; s < n; s++) {
        const ox = ball.x, oy = ball.y;
        ball.x += ball.vx * dt / n; ball.y += ball.vy * dt / n;
        if (ball.x < L + 1.5) { ball.x = L + 1.5; ball.vx = Math.abs(ball.vx); }
        if (ball.x > RR - 1.5) { ball.x = RR - 1.5; ball.vx = -Math.abs(ball.vx); }
        if (ball.y < TOP + 1.5) { ball.y = TOP + 1.5; ball.vy = Math.abs(ball.vy); }
        // saucer
        if (ball.vy > 0 && ball.y + 1.5 >= PY && oy + 1.5 <= PY + 1 && Math.abs(ball.x - pad_.x) <= pad_.w / 2 + 1.5) {
          const f = clamp((ball.x - pad_.x) / (pad_.w / 2), -1, 1), a = f * 1.05, spd = Math.hypot(ball.vx, ball.vy);
          ball.vx = Math.sin(a) * spd; ball.vy = -Math.abs(Math.cos(a) * spd); ball.y = PY - 1.5;
        }
        // biscuits
        for (const b of bricks) {
          if (b.hp <= 0) continue;
          if (ball.x + 1.5 < b.x || ball.x - 1.5 > b.x + BW || ball.y + 1.5 < b.y || ball.y - 1.5 > b.y + BH) continue;
          const wasX = ox + 1.5 < b.x || ox - 1.5 > b.x + BW;
          if (wasX) ball.vx = -ball.vx; else ball.vy = -ball.vy;
          ball.x = ox; ball.y = oy;
          b.hp--;
          if (b.hp <= 0) { score += (ROWS - b.r) * 10 + (b.hard ? 20 : 0); const spd = Math.min(150, Math.hypot(ball.vx, ball.vy) + 1.6), k = spd / Math.hypot(ball.vx, ball.vy); ball.vx *= k; ball.vy *= k; }
          break;
        }
        if (ball.y > GH + 4) { lives--; deadT = 1.0; return; }
      }
      // never let the cube skim forever horizontally
      if (Math.abs(ball.vy) < 18) ball.vy = ball.vy < 0 ? -18 : 18;
      if (!bricks.some((b) => b.hp > 0)) clearT = 1.6;
    }
    function draw(c) {
      R(c, 0, 0, GW, GH, '#140c08');
      R(c, L - 3, TOP - 3, RR - L + 6, GH, '#7d4a2b'); R(c, L - 1, TOP - 1, RR - L + 2, GH, '#2a1810');
      for (let y = TOP; y < GH; y += 6) R(c, L, y, RR - L, 1, '#2e1b12');
      for (const b of bricks) {
        if (b.hp <= 0) continue;
        const col = b.hard ? (b.hp > 1 ? '#5a2e17' : '#7a4a2a') : ROWC[b.r];
        R(c, b.x, b.y, BW, BH, col);
        R(c, b.x, b.y, BW, 1, 'rgba(255,240,220,.35)'); R(c, b.x, b.y + BH - 1, BW, 1, 'rgba(0,0,0,.3)');
        R(c, b.x + 4, b.y + 3, 1, 1, 'rgba(60,30,15,.55)'); R(c, b.x + 9, b.y + 3, 1, 1, 'rgba(60,30,15,.55)'); R(c, b.x + 14, b.y + 3, 1, 1, 'rgba(60,30,15,.55)');
        if (b.hard && b.hp === 1) { R(c, b.x + 6, b.y + 1, 1, 3, '#2a1408'); R(c, b.x + 7, b.y + 3, 2, 1, '#2a1408'); R(c, b.x + 9, b.y + 4, 1, 2, '#2a1408'); }
      }
      const px = Math.round(pad_.x), w = pad_.w;
      R(c, px - w / 2 + 2, PY, w - 4, 1, '#fffaf0'); R(c, px - w / 2, PY + 1, w, 2, '#f6ead8'); R(c, px - w / 2 + 1, PY + 3, w - 2, 1, '#c7a77c'); R(c, px - w / 2 + 5, PY + 4, w - 10, 1, '#8a6a50');
      R(c, px - 4, PY, 8, 1, '#e8643c');
      if (!(deadT > 0)) { R(c, Math.round(ball.x) - 1, Math.round(ball.y) - 1, 3, 3, '#fff8ec'); R(c, Math.round(ball.x) - 1, Math.round(ball.y) + 1, 3, 1, '#c9b79c'); }
      txt(c, 'SCORE ' + pad(score, 5), 6, 5, '#f6ead8', 1, 'l', '#3b2417');
      txt(c, 'LV ' + level, 84, 5, '#efd2a2', 1, 'c', '#3b2417');
      for (let k = 0; k < Math.max(0, lives - 1); k++) { R(c, GW - 10 - k * 9, 5, 7, 2, '#f6ead8'); R(c, GW - 9 - k * 9, 7, 5, 1, '#c7a77c'); }
      if (serve && !over && Math.floor(t * 2) % 2 === 0) txt(c, 'SPACE OR TAP TO LAUNCH', GW / 2, 112, '#ffd9a0', 1, 'c', '#140c08');
      if (clearT > 0) txt(c, 'PLATE CLEARED!', GW / 2, 96, '#ffd9a0', 1, 'c', '#140c08');
    }
    return { start: startGame, update, draw, get score() { return score || 0; }, get over() { return over; }, attract() { startGame(); }, _state: () => ({ bricks: bricks.filter((b) => b.hp > 0).length, ball, pad: pad_, lives, serve, level }) };
  }

  /* =====================================================================================
     Layer Cake: one button. The next layer of sponge slides across above the cake; drop it so it lines up.
     Whatever hangs over the edge falls off and the cake gets narrower. A perfect drop keeps the width and
     three perfect drops in a row make it wider again. Every layer slides a little faster.
     ===================================================================================== */
  function LayerCake() {
    const LH = 7, BASE = 124, W0 = 60, MAXW = 72;
    const FLAV = [['#e8c27a', '#b98c4c'], ['#7a4a2e', '#4e2c18'], ['#e89aa6', '#b86a78'], ['#a8c47a', '#76924e'], ['#d69a4a', '#9e6a2a']];
    let cake, cur, bits, score, over, t, deadT, camY, streak, msg, msgT, f0;
    const yOf = (n) => BASE - (n + 1) * LH;               // top of layer n (layer 0 sits on the stand)
    const speed = () => Math.min(150, 52 + (cake.length - 1) * 4.5);
    // a layer slides between half off the left edge and half off the right one, so a careless drop can miss
    const lo = (w) => 2 - Math.round(w / 2), hi = (w) => GW - 2 - Math.round(w / 2);
    function newLayer() {
      const n = cake.length, top = cake[n - 1], fromLeft = n % 2 === 1;
      cur = { x: fromLeft ? lo(top.w) : hi(top.w), w: top.w, dir: fromLeft ? 1 : -1, f: (f0 + n) % FLAV.length };
    }
    function startGame() {
      f0 = Math.floor(Math.random() * FLAV.length);
      cake = [{ x: (GW - W0) / 2, w: W0, f: f0 }]; bits = []; score = 0; over = false; t = 0; deadT = 0; camY = 0; streak = 0; msg = ''; msgT = 0;
      newLayer();
    }
    function drop() {
      const top = cake[cake.length - 1], y = yOf(cake.length);
      let x0 = Math.max(cur.x, top.x), x1 = Math.min(cur.x + cur.w, top.x + top.w);
      if (x1 - x0 < 1) { bits.push({ x: cur.x, y, w: cur.w, f: cur.f, vy: 0 }); cur = null; deadT = 1.4; msg = 'SPLAT!'; msgT = 1.4; return; }
      if (Math.abs(cur.x - top.x) <= 1.5) {               // perfect: it snaps onto the layer below
        x0 = top.x; x1 = top.x + top.w; streak++; score += 15; msg = 'PERFECT!'; msgT = 0.8;
        if (streak >= 3 && top.w < MAXW) { const g = Math.min(8, MAXW - top.w); x0 = Math.max(2, x0 - g / 2); x1 = Math.min(GW - 2, x1 + g / 2); streak = 0; score += 25; msg = 'BIGGER CAKE!'; msgT = 1; }
      } else {
        streak = 0;
        if (cur.x < x0) bits.push({ x: cur.x, y, w: x0 - cur.x, f: cur.f, vy: 0 });
        if (cur.x + cur.w > x1) bits.push({ x: x1, y, w: cur.x + cur.w - x1, f: cur.f, vy: 0 });
      }
      cake.push({ x: x0, w: x1 - x0, f: cur.f });
      score += 10;
      newLayer();
    }
    function update(dt, inp) {
      t += dt; if (msgT > 0) msgT -= dt;
      for (const b of bits) { b.vy += 320 * dt; b.y += b.vy * dt; }
      bits = bits.filter((b) => b.y + camY < GH + 12);
      if (deadT > 0) { deadT -= dt; if (deadT <= 0) over = true; return; }
      const tgt = Math.max(0, 48 - yOf(cake.length)); camY += (tgt - camY) * Math.min(1, dt * 5);
      if (!cur) return;
      cur.x += cur.dir * speed() * dt;
      if (cur.x < lo(cur.w)) { cur.x = lo(cur.w); cur.dir = 1; } else if (cur.x > hi(cur.w)) { cur.x = hi(cur.w); cur.dir = -1; }
      if (inp.action) drop();
    }
    function layer(c, x, y, w, f) {
      const [col, dk] = FLAV[f], X = Math.round(x), Y = Math.round(y), Wd = Math.max(1, Math.round(x + w) - X);
      if (Y > GH || Y < -LH) return;
      R(c, X, Y, Wd, LH, col); R(c, X, Y, Wd, 2, '#fff3dc'); R(c, X, Y + 2, Wd, 1, 'rgba(255,243,220,.35)'); R(c, X, Y + LH - 1, Wd, 1, dk);
      for (let k = 3; k < Wd - 2; k += 6) R(c, X + k, Y + 4, 1, 1, dk);
      if (Wd > 2) { R(c, X, Y, 1, LH, 'rgba(255,255,255,.18)'); R(c, X + Wd - 1, Y, 1, LH, 'rgba(0,0,0,.25)'); }
    }
    function draw(c) {
      R(c, 0, 0, GW, GH, '#140c08');
      for (let x = 0; x < GW; x += 14) R(c, x, 0, 7, GH, '#191009');
      for (let k = 0; k < 6; k++) { const y = ((k * 30 + camY * 0.5) % 180) - 18; R(c, 0, Math.round(y), GW, 2, '#231710'); }
      const sy = BASE + camY;                              // the cake stand
      if (sy < GH) { R(c, 30, sy, 108, 2, '#f6ead8'); R(c, 34, sy + 2, 100, 2, '#c9b79c'); R(c, 78, sy + 4, 12, 8, '#a8957a'); R(c, 70, sy + 12, 28, 3, '#c9b79c'); R(c, 30, sy, 108, 1, '#fffaf0'); }
      for (let n = 0; n < cake.length; n++) layer(c, cake[n].x, yOf(n) + camY, cake[n].w, cake[n].f);
      if (cur) {
        const top = cake[cake.length - 1], ty = Math.round(yOf(cake.length - 1) + camY);
        R(c, Math.round(top.x), ty - 1, 1, 1, '#8fbf98'); R(c, Math.round(top.x + top.w) - 1, ty - 1, 1, 1, '#8fbf98');
        layer(c, cur.x, yOf(cake.length) + camY, cur.w, cur.f);
      }
      for (const b of bits) layer(c, b.x, b.y + camY, b.w, b.f);
      if (over || deadT > 0) {                              // a cherry on whatever is left
        const top = cake[cake.length - 1], cx_ = Math.round(top.x + top.w / 2), cy_ = Math.round(yOf(cake.length - 1) + camY);
        R(c, cx_ - 2, cy_ - 4, 4, 4, '#c22f3a'); R(c, cx_ - 1, cy_ - 4, 1, 1, '#ff8a8a'); R(c, cx_, cy_ - 7, 1, 3, '#5a7a3a');
      }
      txt(c, 'SCORE ' + pad(score, 5), 6, 5, '#f6ead8', 1, 'l', '#3b2417');
      txt(c, 'LAYERS ' + (cake.length - 1), GW - 6, 5, '#efd2a2', 1, 'r', '#3b2417');
      if (msgT > 0) txt(c, msg, GW / 2, 20, msg === 'SPLAT!' ? '#e8643c' : '#8fbf98', 1, 'c', '#140c08');
    }
    return { start: startGame, update, draw, get score() { return score || 0; }, get over() { return over; }, attract() { startGame(); },
      _state: () => ({ layers: cake.length - 1, cur: cur && { x: cur.x, w: cur.w, dir: cur.dir }, top: { x: cake[cake.length - 1].x, w: cake[cake.length - 1].w }, streak, speed: speed() }) };
  }

  /* =====================================================================================
     Drip Drop: a leaky espresso pipe drips coffee. Slide the glass under the drips to fill it (eight drips
     serve an order and raise the level), dodge the ice cubes. A drip on the floor or an ice cube in the glass
     costs a life; three and your shift is over. Drips come faster and fall faster every level.
     ===================================================================================== */
  function DripDrop() {
    const NOZ = [20, 52, 84, 116, 148], GY = 110, GHT = 20, FLOOR = 132, GWD = 16, FULL = 8;
    let glass, drops, splats, lives, score, level, fill, over, t, deadT, spawnT, served, msg, msgT, crackT;
    const grav = () => 120 + level * 14;
    const form = () => Math.max(0.3, 0.72 - level * 0.05);
    function startGame() { glass = { x: GW / 2 }; drops = []; splats = []; lives = 3; score = 0; level = 1; fill = 0; over = false; t = 0; deadT = 0; spawnT = 0.9; served = 0; msg = ''; msgT = 0; crackT = 0; }
    function spawn() {
      const ice = level >= 2 && Math.random() < Math.min(0.34, 0.05 + level * 0.035), gold = !ice && Math.random() < 0.07;
      let n = Math.floor(Math.random() * NOZ.length);
      for (let k = 0; k < NOZ.length && drops.some((d) => d.n === n && d.y < 44); k++) n = (n + 1) % NOZ.length;
      drops.push({ n, x: NOZ[n], y: 27, vy: 0, kind: ice ? 'ice' : gold ? 'gold' : 'coffee', t: form() });
    }
    function lose(m) { msg = m; msgT = 0.9; lives--; if (lives <= 0) deadT = 1.3; }
    function caught(d) {
      if (d.kind === 'ice') { crackT = 0.7; lose('TOO COLD!'); return; }
      fill += d.kind === 'gold' ? 2 : 1; score += d.kind === 'gold' ? 40 : 10 + (level - 1) * 2;
      if (fill >= FULL) { fill = 0; served++; level++; score += 40 + level * 10; msg = 'ORDER UP!'; msgT = 1.1; }
    }
    function update(dt, inp) {
      t += dt; if (msgT > 0) msgT -= dt; if (crackT > 0) crackT -= dt;
      for (const s of splats) s.t -= dt; splats = splats.filter((s) => s.t > 0);
      if (deadT > 0) { deadT -= dt; if (deadT <= 0) over = true; return; }
      const sp = 140 + level * 4;
      if (inp.pointerX != null) glass.x += (inp.pointerX - glass.x) * Math.min(1, dt * 16);
      if (inp.left) glass.x -= sp * dt;
      if (inp.right) glass.x += sp * dt;
      glass.x = clamp(glass.x, GWD / 2 + 2, GW - GWD / 2 - 2);
      spawnT -= dt;
      if (spawnT <= 0) { spawn(); spawnT = Math.max(0.42, 1.35 - level * 0.09) * (0.75 + Math.random() * 0.5); }
      for (const d of drops) {
        if (deadT > 0) break;
        if (d.t > 0) { d.t -= dt; continue; }               // still swelling at the nozzle
        const oy = d.y; d.vy += grav() * dt; d.y += d.vy * dt;
        if (oy < GY && d.y >= GY && Math.abs(d.x - glass.x) <= GWD / 2 + 1) { d.gone = true; caught(d); }
        else if (d.y >= FLOOR) { d.gone = true; splats.push({ x: d.x, t: 0.8, ice: d.kind === 'ice' }); if (d.kind !== 'ice') lose('MISSED ONE'); }
      }
      drops = drops.filter((d) => !d.gone);
      if (deadT > 0) drops = [];
    }
    function drip(c, d) {
      const x = Math.round(d.x), y = Math.round(d.y);
      if (d.kind === 'ice') { R(c, x - 3, y - 5, 6, 6, '#8fb8d0'); R(c, x - 2, y - 4, 4, 4, '#d8eef8'); R(c, x - 2, y - 4, 1, 1, '#ffffff'); return; }
      const col = d.kind === 'gold' ? '#e0b04a' : '#5a2e17', hi = d.kind === 'gold' ? '#fff0b0' : '#a0643c';
      if (d.t > 0) { const s = 1 - d.t / form(); R(c, x - 1, y - 1, 2, 1 + Math.round(s * 2), col); return; }
      R(c, x, y - 4, 1, 1, col); R(c, x - 1, y - 3, 3, 2, col); R(c, x - 1, y - 1, 3, 1, col); R(c, x - 1, y - 3, 1, 1, hi);
    }
    function draw(c) {
      R(c, 0, 0, GW, GH, '#140c08');
      for (let y = 30; y < FLOOR; y += 12) for (let x = (y / 12) % 2 ? 0 : 6; x < GW; x += 12) R(c, x, y, 11, 11, '#1c130d');
      R(c, 0, 15, GW, 7, '#8a5a3a'); R(c, 0, 15, GW, 1, '#c98a5a'); R(c, 0, 21, GW, 1, '#5a3520');
      for (let x = 4; x < GW; x += 32) { R(c, x, 14, 4, 9, '#a06a42'); R(c, x, 14, 4, 1, '#d8a070'); }
      for (const x of NOZ) { R(c, x - 3, 22, 6, 3, '#6b4430'); R(c, x - 2, 25, 4, 2, '#4a2e1e'); R(c, x - 1, 27, 2, 1, '#2a1810'); }
      for (let k = 0; k < 3; k++) { const ph = (t * 0.5 + k / 3) % 1, x = 10 + k * 64 + Math.sin(ph * 6 + k) * 3; R(c, Math.round(x), Math.round(13 - ph * 10), 2, 2, 'rgba(244,240,234,' + (0.3 * (1 - ph)).toFixed(2) + ')'); }
      R(c, 0, FLOOR, GW, GH - FLOOR, '#2a1810'); for (let x = 0; x < GW; x += 16) R(c, x, FLOOR, 1, GH - FLOOR, '#3b2417'); R(c, 0, FLOOR, GW, 1, '#4a2e1e');
      for (const s of splats) {
        const x = Math.round(s.x);
        if (s.ice) { R(c, x - 4, FLOOR - 2, 2, 2, '#d8eef8'); R(c, x + 2, FLOOR - 3, 2, 2, '#bfe0f0'); R(c, x - 1, FLOOR - 4, 2, 2, '#ffffff'); }
        else { R(c, x - 4, FLOOR, 9, 2, '#5a2e17'); if (s.t > 0.5) { R(c, x - 3, FLOOR - 3, 1, 2, '#5a2e17'); R(c, x + 3, FLOOR - 3, 1, 2, '#5a2e17'); } }
      }
      for (const d of drops) drip(c, d);
      const gx = Math.round(glass.x) - GWD / 2, h = Math.round(fill / FULL * (GHT - 4));
      R(c, gx + 1, GY + GHT - 2 - h, GWD - 2, h, '#6b3b22'); if (h) R(c, gx + 1, GY + GHT - 2 - h, GWD - 2, 1, '#e9d3b0');
      R(c, gx, GY, 1, GHT, '#d8e6ee'); R(c, gx + GWD - 1, GY, 1, GHT, '#a8bcc8'); R(c, gx, GY + GHT - 2, GWD, 2, '#d8e6ee');
      R(c, gx + 2, GY + 2, 1, GHT - 6, 'rgba(255,255,255,.35)');
      if (crackT > 0) { R(c, gx + 5, GY + 3, 1, 3, '#ffffff'); R(c, gx + 6, GY + 6, 1, 3, '#ffffff'); R(c, gx + 7, GY + 9, 2, 1, '#ffffff'); }
      txt(c, 'SCORE ' + pad(score, 5), 6, 4, '#f6ead8', 1, 'l', '#3b2417');
      txt(c, 'LV ' + level, 96, 4, '#efd2a2', 1, 'c', '#3b2417');
      for (let k = 0; k < lives; k++) { const x = GW - 10 - k * 9; R(c, x, 3, 6, 5, '#f6ead8'); R(c, x + 6, 4, 1, 2, '#f6ead8'); R(c, x + 1, 4, 4, 2, '#6b3b22'); }
      if (msgT > 0) txt(c, msg, GW / 2, 40, msg === 'ORDER UP!' ? '#8fbf98' : '#e8643c', 1, 'c', '#140c08');
    }
    return { start: startGame, update, draw, get score() { return score || 0; }, get over() { return over; }, attract() { startGame(); },
      _state: () => ({ glass: { x: glass.x }, drops: drops.map((d) => ({ x: d.x, y: d.y, kind: d.kind, falling: d.t <= 0 })), lives, level, fill, served }) };
  }

  /* =====================================================================================
     Marshmallow Hop: the marshmallow bounces on every saucer it lands on. Steer left and right (the screen
     wraps around) to climb into the rainy night sky; sugar cubes are a bonus, a silver spoon is a big bounce.
     Higher up the saucers drift apart, get smaller and start to slide; biscuits crumble after one bounce.
     ===================================================================================== */
  function MarshmallowHop() {
    const G = 330, JUMP = -168, SUPER = -265, Y0 = 118;     // one bounce rises about 42 px; gaps stay under 36
    let p, plats, cubes, camY, climb, bonus, over, t, deadT, nextY, squash, lastC, lastG;
    function addPlat(y) {
      const h = Y0 - y, w = Math.max(14, 22 - Math.floor(h / 500) * 2);
      const move = h > 260 && Math.random() < Math.min(0.45, h / 2400);
      const reach = 40 + (36 - lastG) * 1.2;              // sideways reach of one bounce for this gap
      const c0 = 4 + w / 2, c1 = GW - 4 - w / 2;
      let c = lastC + (Math.random() * 2 - 1) * reach;
      if (c < c0) c = Math.min(c1, 2 * c0 - c); else if (c > c1) c = Math.max(c0, 2 * c1 - c);   // bounce off the sides
      const x = c - w / 2; lastC = c;
      plats.push({ x, y, w, kind: move ? 'move' : 'saucer', vx: move ? (Math.random() < 0.5 ? -1 : 1) * (18 + Math.min(36, h / 70)) : 0, spoon: h > 120 && Math.random() < 0.06 });
      if (h > 420 && Math.random() < 0.3) { const bx = (x + 50 + Math.random() * 60) % (GW - 26) + 4; plats.push({ x: bx, y: y - 10, w: 18, kind: 'biscuit', vx: 0 }); }
      if (Math.random() < 0.2) cubes.push({ x: x + w / 2, y: y - 16 });
    }
    function gap() { const h = Y0 - nextY, lo = 14 + Math.min(14, h / 120), hi = Math.min(36, lo + 8 + Math.min(8, h / 200)); return lo + Math.random() * (hi - lo); }
    function fill() { while (nextY > camY - 30) { addPlat(nextY); lastG = gap(); nextY -= lastG; } }
    function startGame() {
      p = { x: GW / 2, y: Y0, vx: 0, vy: JUMP }; plats = [{ x: GW / 2 - 20, y: Y0, w: 40, kind: 'saucer', vx: 0 }]; cubes = [];
      camY = 0; climb = 0; bonus = 0; over = false; t = 0; deadT = 0; squash = 0; nextY = Y0 - 22; lastC = GW / 2; lastG = 22; fill();
    }
    function update(dt, inp) {
      t += dt; if (squash > 0) squash -= dt;
      for (const q of plats) if (q.fall != null) { q.fall += dt; q.y += 90 * dt; }
      if (deadT > 0) { deadT -= dt; if (deadT <= 0) over = true; return; }
      let ax = 0;
      if (inp.left) ax -= 1;
      if (inp.right) ax += 1;
      if (!ax && inp.pointerX != null) ax = clamp((inp.pointerX - p.x) / 10, -1, 1);
      p.vx += (ax * 96 - p.vx) * Math.min(1, dt * 10);
      p.x += p.vx * dt; if (p.x < -4) p.x += GW + 8; else if (p.x > GW + 4) p.x -= GW + 8;
      for (const q of plats) if (q.vx) { q.x += q.vx * dt; if (q.x < 2) { q.x = 2; q.vx = Math.abs(q.vx); } else if (q.x + q.w > GW - 2) { q.x = GW - 2 - q.w; q.vx = -Math.abs(q.vx); } }
      const oy = p.y; p.vy = Math.min(260, p.vy + G * dt); p.y += p.vy * dt;
      if (p.vy > 0) for (const q of plats) {
        if (q.fall != null || oy > q.y || p.y < q.y || p.x + 3 < q.x || p.x - 3 > q.x + q.w) continue;
        p.y = q.y; p.vy = q.spoon ? SUPER : JUMP; squash = 0.12;
        if (q.kind === 'biscuit') q.fall = 0;
        if (q.spoon) bonus += 5;
        break;
      }
      for (const k of cubes) if (!k.got && Math.abs(p.x - k.x) < 6 && Math.abs(p.y - 4 - k.y) < 8) { k.got = true; bonus += 25; }
      cubes = cubes.filter((k) => !k.got && k.y < camY + GH + 20);
      if (p.y < camY + 56) camY = p.y - 56;
      climb = Math.max(climb, Y0 - p.y);
      plats = plats.filter((q) => q.y < camY + GH + 30);
      fill();
      if (p.y > camY + GH + 14) deadT = 1.0;
    }
    const score = () => Math.floor(climb / 4) + bonus;
    function draw(c) {
      for (let k = 0; k < 6; k++) R(c, 0, k * 24, GW, 24, ['#0b0918', '#0e0b1e', '#110d24', '#140f29', '#17122c', '#1a1430'][k]);
      for (let k = 0; k < 18; k++) { const x = (k * 47 + 13) % GW, y = Math.round(((k * 71) % GH) - camY * 0.08) % GH; R(c, x, (y + GH) % GH, 1, 1, (k + Math.floor(t * 2)) % 5 ? '#4a4870' : '#9a98c8'); }
      R(c, 132, 26, 12, 12, '#e8e4cc'); R(c, 132, 26, 12, 1, '#0e0b1e'); R(c, 132, 37, 12, 1, '#0e0b1e'); R(c, 136, 29, 3, 2, '#cfcab0'); R(c, 139, 33, 2, 2, '#cfcab0');
      for (let k = 0; k < 26; k++) { const x = (k * 37 + Math.floor(t * 18)) % GW, y = (k * 53 + Math.floor(t * 150) + Math.round(-camY * 0.3)) % GH; R(c, x, (y + GH) % GH, 1, 3, 'rgba(150,170,225,.35)'); }
      const ry = Math.round(Y0 + 8 - camY);                 // the cafe roof you start from
      if (ry < GH) { R(c, 0, ry, GW, GH, '#241812'); for (let x = 6; x < GW; x += 22) { R(c, x, ry + 6, 8, 6, '#f8dd9c'); R(c, x + 3, ry + 6, 1, 6, '#3a2a22'); } R(c, 0, ry, GW, 2, '#3b2a20'); }
      for (const q of plats) {
        const x = Math.round(q.x), y = Math.round(q.y - camY), w = Math.round(q.w);
        if (y > GH + 4 || y < -6) continue;
        if (q.kind === 'biscuit') { R(c, x, y, w, 3, q.fall != null ? '#8a5a30' : '#c98a4a'); R(c, x + 3, y + 1, 1, 1, '#6b4426'); R(c, x + 9, y + 1, 1, 1, '#6b4426'); R(c, x + 14, y + 1, 1, 1, '#6b4426'); continue; }
        R(c, x + 1, y, w - 2, 1, '#fffaf0'); R(c, x, y + 1, w, 2, '#e6dcc8'); R(c, x + 2, y + 1, w - 4, 1, q.kind === 'move' ? '#e89aa6' : '#7aa0c8'); R(c, x + 4, y + 3, w - 8, 1, '#9a8a78');
        if (q.spoon) { const sx = x + (w >> 1); R(c, sx, y - 7, 1, 7, '#c8ccd0'); R(c, sx - 1, y - 9, 3, 3, '#e8ecf0'); }
      }
      for (const k of cubes) { const x = Math.round(k.x), y = Math.round(k.y - camY); R(c, x - 2, y - 2, 4, 4, '#fffaf0'); R(c, x - 2, y + 1, 4, 1, '#c9b79c'); }
      const s = squash > 0 ? 1 : 0, px = Math.round(p.x), py = Math.round(p.y - camY), w = 8 + s * 2, h = 8 - s * 2;
      if (!(deadT > 0 && Math.floor(t * 10) % 2)) {
        R(c, px - w / 2, py - h, w, h, '#fff4f0'); R(c, px - w / 2, py - 2, w, 2, '#f4c4cc'); R(c, px - w / 2 + 1, py - h, w - 2, 1, '#ffffff');
        R(c, px - 2, py - h + 3, 1, 1, '#3b2417'); R(c, px + 1, py - h + 3, 1, 1, '#3b2417'); if (p.vy < 0) R(c, px - 1, py - h + 5, 2, 1, '#c24f2c');
      }
      txt(c, 'SCORE ' + pad(score(), 5), 6, 5, '#f6ead8', 1, 'l', '#0b0918');
      txt(c, Math.floor(climb / 8) + ' M', GW - 6, 5, '#efd2a2', 1, 'r', '#0b0918');
    }
    return { start: startGame, update, draw, get score() { return p ? score() : 0; }, get over() { return over; }, attract() { startGame(); },
      _state: () => ({ p: { x: p.x, y: p.y, vx: p.vx, vy: p.vy }, plats: plats.map((q) => ({ x: q.x, y: q.y, w: q.w, kind: q.kind, falling: q.fall != null })), camY, climb, bonus }) };
  }

  const MAKERS = { maze: BeanMaze, snake: LatteLine, bricks: SaucerSmash, stack: LayerCake, drip: DripDrop, hop: MarshmallowHop };

  /* =====================================================================================
     Cabinet overlay shell
     ===================================================================================== */
  let ov = null, cv = null, cx = null, titleEl = null, helpEl = null, padEl = null, boardEl = null, game = null, gid = null, opts = {};
  let state = 'title', stT = 0, best = 0, newBest = false, raf = 0, lastTs = 0, lastScore = 0;
  const held = new Set(); let want = null, action = false, pointerX = null;
  const KEYDIR = { arrowup: 'u', w: 'u', arrowdown: 'd', s: 'd', arrowleft: 'l', a: 'l', arrowright: 'r', d: 'r' };
  const meta = () => (gid && GAMES[gid]) || {};
  // listeners hear { type: 'open' | 'start' | 'over' | 'close', id, machine, best, score?, newBest? }
  const subs = new Set();
  function on(fn) { if (typeof fn === 'function') subs.add(fn); return () => subs.delete(fn); }
  function emit(type, extra) {
    const ev = Object.assign({ type, id: gid, machine: String(opts.machine || ''), best }, extra || {});
    for (const fn of [...subs]) { try { fn(ev); } catch (e) { try { console.error('[arcade] ' + type + ' listener: ' + (e && e.stack || e)); } catch (_) { /* */ } } }
  }
  // the high score board (filled by fun.js) lies over the middle of the screen on the title and game over screens
  const boardOn = () => !!(boardEl && !boardEl.hidden && boardEl.firstChild);
  // during the power cut (js/fun.js) the machine is dark: a game in progress waits, paused, for the power
  const noPower = () => !!(SC.fun && SC.fun.powerOut);

  function el(tag, cls, txt_) { const e = document.createElement(tag); if (cls) e.className = cls; if (txt_) e.textContent = txt_; return e; }
  function build() {
    if (ov) return;
    ov = el('div', 'arc-ov'); ov.hidden = true; ov.setAttribute('role', 'dialog'); ov.setAttribute('aria-modal', 'true');
    const cab = el('div', 'arc-cab');
    const marq = el('div', 'arc-marq');
    titleEl = el('h2', '', 'Arcade'); titleEl.id = 'arcTitle'; ov.setAttribute('aria-labelledby', 'arcTitle');
    const x = el('button', 'arc-x', '×'); x.type = 'button'; x.setAttribute('aria-label', 'Leave the arcade machine'); x.onclick = () => close();
    marq.append(titleEl, x);
    const scr = el('div', 'arc-screen'), box = el('div', 'arc-box');
    cv = el('canvas'); cv.width = GW; cv.height = GH; cv.setAttribute('aria-label', 'Arcade screen'); cv.tabIndex = 0;
    cx = cv.getContext('2d'); cx.imageSmoothingEnabled = false;
    boardEl = el('div', 'arc-board'); boardEl.hidden = true; boardEl.setAttribute('aria-live', 'polite');
    box.style.position = 'relative'; boardEl.style.pointerEvents = 'none';
    box.append(cv, boardEl); scr.append(box);
    helpEl = el('p', 'arc-help');
    padEl = el('div', 'arc-pad');
    const mk = (lbl, aria, dir, cls) => {
      const b = el('button', 'arc-b ' + (cls || ''), lbl); b.type = 'button'; b.setAttribute('aria-label', aria);
      const down = (ev) => { ev.preventDefault(); if (dir) { held.add(dir); want = dir; } else action = true; b.classList.add('on'); };
      const up = () => { if (dir) held.delete(dir); b.classList.remove('on'); };
      b.addEventListener('pointerdown', down); b.addEventListener('pointerup', up); b.addEventListener('pointerleave', up); b.addEventListener('pointercancel', up);
      b.addEventListener('click', (ev) => ev.preventDefault());
      return b;
    };
    const dp = el('div', 'arc-dpad');
    dp.append(el('i'), mk('▲', 'Up', 'u', 'u'), el('i'), mk('◀', 'Left', 'l', 'l'), el('i', 'mid'), mk('▶', 'Right', 'r', 'r'), el('i'), mk('▼', 'Down', 'd', 'd'), el('i'));
    padEl.append(dp, mk('GO', 'Start or launch', null, 'go'));
    cab.append(marq, scr, padEl, helpEl);
    ov.append(cab);
    document.body.append(ov);
    // pointer games steer with a drag (or by hovering a mouse); tap games use a tap on the screen as the action
    cv.addEventListener('pointerdown', (ev) => { ev.preventDefault(); const m = meta(); if (m.pointer) pointerX = toGameX(ev.clientX); if (state !== 'play' || m.tap) action = true; });
    cv.addEventListener('pointermove', (ev) => { if (meta().pointer && (ev.pointerType === 'mouse' || ev.buttons)) pointerX = toGameX(ev.clientX); });
    const lift = (ev) => { if (ev.pointerType !== 'mouse') pointerX = null; };
    cv.addEventListener('pointerup', lift); cv.addEventListener('pointercancel', lift);
    cv.addEventListener('pointerleave', () => { pointerX = null; });
    ov.addEventListener('pointerdown', (ev) => { if (ev.target === ov) close(); });
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('keyup', (ev) => { if (!isOpen()) return; const d = KEYDIR[(ev.key || '').toLowerCase()]; if (d) held.delete(d); }, true);
    window.addEventListener('resize', () => { if (isOpen()) fit(); });
  }
  function toGameX(clientX) { const r = cv.getBoundingClientRect(); return r.width ? (clientX - r.left) / r.width * GW : null; }
  function onKey(ev) {
    if (!isOpen()) return;
    const tag = ev.target && ev.target.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;
    const k = (ev.key || '').toLowerCase();
    if (k === 'escape') { ev.preventDefault(); ev.stopImmediatePropagation(); close(); return; }
    if (k === 'tab') return;
    const d = KEYDIR[k];
    if (d) { held.add(d); want = d; }
    else if (k === ' ' || k === 'enter' || k === 'spacebar') { if (!(ev.target && ev.target.tagName === 'BUTTON' && k === 'enter')) action = true; }
    else if (k === 'p') { if (state === 'play') state = 'pause'; else if (state === 'pause') state = 'play'; }
    else return;
    ev.preventDefault(); ev.stopImmediatePropagation();
  }
  function fit() {
    const vw = window.innerWidth, vh = window.innerHeight, small = vw <= 760;
    const room = small ? vh - 250 : vh - 190;
    let k = Math.min((vw - 56) / GW, room / GH);
    k = k >= 2 ? Math.min(5, Math.floor(k)) : Math.max(1, k);
    cv.style.width = GW * k + 'px'; cv.style.height = GH * k + 'px';
    // the board covers canvas rows 31..125 and columns 6..162 (see drawShell)
    const bs = boardEl.style;
    bs.position = 'absolute'; bs.left = bs.right = (6 / GW * 100).toFixed(2) + '%'; bs.top = (31 / GH * 100).toFixed(2) + '%'; bs.bottom = (19 / GH * 100).toFixed(2) + '%';
    bs.fontSize = Math.max(8, Math.min(24, 5.4 * k)).toFixed(1) + 'px';
  }
  function loadBest() { const b = LS.get(); return Math.max(0, Math.floor(+b[gid] || 0)); }
  function open(id, o) {
    if (!MAKERS[id]) return false;
    build();
    gid = id; opts = o || {}; game = MAKERS[id]();
    titleEl.textContent = GAMES[id].name; helpEl.textContent = GAMES[id].help + ' Esc leaves.';
    padEl.classList.toggle('h', GAMES[id].pad === 'lr'); padEl.classList.toggle('g', GAMES[id].pad === 'go');
    boardEl.hidden = true; boardEl.textContent = '';
    best = loadBest(); newBest = false; state = 'title'; stT = 0; lastScore = 0;
    held.clear(); want = null; action = false; pointerX = null;
    game.attract();
    ov.hidden = false; fit();
    setTimeout(() => { try { cv.focus({ preventScroll: true }); } catch (e) { /* */ } }, 0);
    lastTs = 0; cancelAnimationFrame(raf); raf = requestAnimationFrame(loop);
    emit('open');
    return true;
  }
  function close() {
    if (!isOpen()) return;
    ov.hidden = true; cancelAnimationFrame(raf); raf = 0;
    const sc = state === 'play' || state === 'pause' || state === 'over' ? (game ? game.score : 0) : lastScore;
    emit('close', { score: sc });
    boardEl.hidden = true; boardEl.textContent = '';
    const cb = opts.onClose; opts = {};
    const id = gid; gid = null; game = null;
    if (typeof cb === 'function') { try { cb(sc, best, id); } catch (e) { /* */ } }
  }
  const isOpen = () => !!(ov && !ov.hidden);
  function inputFrame() {
    const inp = { want, left: held.has('l'), right: held.has('r'), action, pointerX };
    want = null; action = false;
    return inp;
  }
  function step(dt) {
    if (!game) return;
    if (noPower()) { inputFrame(); if (state === 'play') state = 'pause'; return; }
    stT += dt;
    const inp = inputFrame();
    const begin = () => { game.start(); state = 'play'; stT = 0; newBest = false; emit('start'); };
    if (state === 'title') { if (inp.action || (inp.want && meta().pad === 'dpad')) { begin(); if (inp.want) game.update(0, { want: inp.want }); } return; }
    if (state === 'pause') { if (inp.action) state = 'play'; return; }
    if (state === 'over') { if (inp.action && stT > 0.6) begin(); return; }
    game.update(dt, inp);
    if (game.over) {
      state = 'over'; stT = 0; lastScore = game.score;
      if (lastScore > best) {
        best = lastScore; newBest = true;
        const all = LS.get(); all[gid] = best; LS.set(all);
        if (typeof opts.onBest === 'function') { try { opts.onBest(best, gid); } catch (e) { /* */ } }
      }
      emit('over', { score: lastScore, newBest });
    }
  }
  function drawShell() {
    const c = cx;
    c.setTransform(1, 0, 0, 1, 0, 0); c.globalAlpha = 1;
    if (boardEl) boardEl.style.visibility = noPower() ? 'hidden' : '';
    if (noPower()) {
      R(c, 0, 0, GW, GH, '#050403'); R(c, 18, 14, 40, 2, 'rgba(255,255,255,.04)'); R(c, 18, 16, 2, 30, 'rgba(255,255,255,.03)');
      txt(c, 'NO POWER', GW / 2, 62, '#3a2c24', 2, 'c');
      txt(c, 'THE POWER IS OUT', GW / 2, 86, '#2e231c', 1, 'c'); txt(c, 'MAYBE CHECK THE FUSE BOX?', GW / 2, 96, '#2e231c', 1, 'c');
      return;
    }
    game.draw(c);
    if (state === 'title' || state === 'over' || state === 'pause') {
      c.fillStyle = 'rgba(20,12,8,.72)'; c.fillRect(0, 0, GW, GH);
      if (state === 'pause') { txt(c, 'PAUSED', GW / 2, 60, '#ffd9a0', 2, 'c', '#3b2417'); txt(c, 'P OR SPACE TO GO ON', GW / 2, 82, '#f6ead8', 1, 'c'); return; }
      const blink = Math.floor(stT * 2) % 2 === 0;
      if (boardOn()) {                                      // compact: the board fills the middle
        c.fillStyle = 'rgba(20,12,8,.92)'; c.fillRect(0, 0, GW, 31); c.fillRect(0, 125, GW, GH - 125);
        if (state === 'title') {
          txt(c, GAMES[gid].name, GW / 2, 6, '#ffd9a0', 2, 'c', '#7a3b2e');
          txt(c, 'YOUR BEST ' + pad(best, 5), GW / 2, 22, '#efd2a2', 1, 'c');
          if (blink) txt(c, 'PRESS SPACE OR TAP', GW / 2, 132, '#f6ead8', 1, 'c');
        } else {
          txt(c, 'GAME OVER', GW / 2, 6, '#e8643c', 2, 'c', '#3b1f12');
          txt(c, 'SCORE ' + pad(lastScore, 5) + (newBest ? '  NEW BEST!' : '  BEST ' + pad(best, 5)), GW / 2, 22, newBest ? '#8fbf98' : '#f6ead8', 1, 'c');
          if (stT > 0.6 && blink) txt(c, 'SPACE TO PLAY AGAIN', GW / 2, 132, '#ffd9a0', 1, 'c');
        }
        return;
      }
      if (state === 'title') {
        txt(c, GAMES[gid].name, GW / 2, 40, '#ffd9a0', 2, 'c', '#7a3b2e');
        txt(c, 'BEST ' + pad(best, 5), GW / 2, 66, '#efd2a2', 1, 'c');
        if (Math.floor(stT * 2) % 2 === 0) txt(c, 'PRESS SPACE OR TAP', GW / 2, 88, '#f6ead8', 1, 'c');
        txt(c, 'ESC TO LEAVE', GW / 2, 104, '#9a8270', 1, 'c');
      } else {
        txt(c, 'GAME OVER', GW / 2, 38, '#e8643c', 2, 'c', '#3b1f12');
        txt(c, 'SCORE ' + pad(lastScore, 5), GW / 2, 62, '#f6ead8', 1, 'c');
        txt(c, newBest ? 'NEW BEST!' : 'BEST ' + pad(best, 5), GW / 2, 74, newBest ? '#8fbf98' : '#efd2a2', 1, 'c');
        if (stT > 0.6 && Math.floor(stT * 2) % 2 === 0) txt(c, 'SPACE TO PLAY AGAIN', GW / 2, 96, '#ffd9a0', 1, 'c');
      }
    }
  }
  function loop(ts) {
    if (!isOpen()) return;
    const dt = lastTs ? Math.min(0.05, Math.max(0, (ts - lastTs) / 1000)) : 1 / 60; lastTs = ts;
    try { step(dt); drawShell(); } catch (e) { try { console.error('[arcade] ' + (e && e.stack || e)); } catch (_) { /* */ } }
    raf = requestAnimationFrame(loop);
  }

  SC.arcade = {
    GAMES, open, close, isOpen, on,
    get board() { build(); return boardEl; },
    current: () => (isOpen() ? { id: gid, name: GAMES[gid].name, state, score: game ? game.score : 0, best } : null),
    _test: {
      step(dt, n) { n = n || 1; for (let k = 0; k < n; k++) { step(dt || 1 / 60); } if (game) drawShell(); },
      press(k) { const d = KEYDIR[k]; if (d) { want = d; held.add(d); } else action = true; },
      release(k) { const d = KEYDIR[k]; if (d) held.delete(d); },
      pointer(x) { pointerX = x; },
      get game() { return game; }, get state() { return state; }, get canvas() { return cv; },
      makers: MAKERS,
    },
  };
})(window.SC);
