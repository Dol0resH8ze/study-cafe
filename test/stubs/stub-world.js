/* Crude SC.world stub for testing main.js before the real world.js exists.
   Implements the CONTRACT.md "WORLD agent" API with plain boxes and floor diamonds. */
window.SC = window.SC || {};
(function (SC) {
  'use strict';
  const P = SC.px, Z = SC.Z;
  const W = 26, H = 20;
  // tile kinds: 0 floor, 1 wall, 2 blocked furniture, 3 staff tile (not walkable)
  const g = new Uint8Array(W * H);
  const K = (i, j) => j * W + i;
  const set = (i, j, v) => { if (i >= 0 && j >= 0 && i < W && j < H) g[K(i, j)] = v; };
  const get = (i, j) => (i < 0 || j < 0 || i >= W || j >= H) ? 1 : g[K(i, j)];
  for (let i = 0; i < W; i++) { set(i, 0, 1); set(i, H - 1, 1); }
  for (let j = 0; j < H; j++) { set(0, j, 1); set(W - 1, j, 1); }
  for (let j = 0; j < H; j++) if (j !== 6 && j !== 15) set(13, j, 1);       // cafe|library, dorm|tabletop
  for (let i = 0; i < 13; i++) if (i !== 6 && i !== 7) set(i, 10, 1);       // cafe / dorm
  for (let i = 14; i < W; i++) if (i !== 19 && i !== 20) set(i, 9, 1);      // library / tabletop

  const furn = [];   // {i,j,w,d,h,col,top,kind}
  const seats = [], beds = [], gameTables = [];
  const addF = (o) => { furn.push(o); for (let a = 0; a < (o.w || 1); a++) for (let b = 0; b < (o.d || 1); b++) set(o.i + a, o.j + b, 2); };

  // --- cafe: back counter j=1, staff lane j=2, front counter j=3 (i 1..6) ---
  for (let i = 1; i <= 6; i++) { addF({ i, j: 1, h: Z.counter, col: '#6b4630', top: '#d9cbb5', kind: 'counter' }); set(i, 2, 3); addF({ i, j: 3, h: Z.counter, col: '#7a5236', top: '#e6d8c0', kind: 'counter' }); }
  furn.push({ i: 2, j: 1, kind: 'machine' });
  furn.push({ i: 4, j: 3, kind: 'till' });
  const barista = { home: [5.5, 2.5], machine: [2.5, 2.5], till: [4.5, 2.5], orderSpot: [4, 4], counter: { i: 4, j: 3 } };

  const seat = (id, i, j, facing, kind, table, study, gameTable) => {
    const v = SC.FACE_VEC[facing];
    const s = { id, i, j, kind: kind || 'chair', facing, seatZ: kind === 'sofa' ? Z.sofa : Z.seat,
      approach: null, table: table ? { x: i + v[0] + 0.5, y: j + v[1] + 0.5, z: Z.table } : null, study: !!study, gameTable: gameTable || null };
    seats.push(s); set(i, j, 2); return s;
  };
  // cafe tables
  addF({ i: 3, j: 7, h: Z.table, col: '#7a5236', top: '#9a6b47', kind: 'table' });
  seat('c1', 2, 7, 'E', 'chair', true, true).approach = [2, 8];
  seat('c2', 4, 7, 'W', 'chair', true, true).approach = [4, 8];
  addF({ i: 9, j: 6, h: Z.table, col: '#7a5236', top: '#9a6b47', kind: 'table' });
  seat('c3', 9, 5, 'S', 'chair', true, true).approach = [8, 5];
  seat('c4', 9, 7, 'N', 'chair', true, true).approach = [8, 7];
  seat('s1', 9, 1, 'S', 'sofa', false, false).approach = [9, 2];
  seat('s2', 10, 1, 'S', 'sofa', false, false).approach = [10, 2];
  // library desks
  for (const [k, i] of [[1, 16], [2, 18], [3, 20], [4, 22]]) {
    addF({ i, j: 2, h: Z.desk, col: '#5c3d28', top: '#83593a', kind: 'desk' });
    seat('l' + k, i, 3, 'N', 'chair', true, true).approach = [i, 4];
  }
  for (let i = 14; i <= 23; i++) if (get(i, 1) === 0) addF({ i, j: 1, h: 58, col: '#5a3b27', top: '#6e4a31', kind: 'shelf' });
  seat('a1', 23, 6, 'W', 'armchair', false, true).approach = [22, 6];
  // table games
  const gt = (id, i, j, s1, s2) => { addF({ i, j, h: Z.table, col: '#6b4a35', top: '#8d6446', kind: 'gtable', gid: id }); gameTables.push({ id, i, j, seats: [s1.id, s2.id] }); s1.gameTable = id; s2.gameTable = id; };
  { const a = seat('g1a', 16, 13, 'E', 'chair', true, false); a.approach = [16, 12]; const b = seat('g1b', 18, 13, 'W', 'chair', true, false); b.approach = [18, 12]; gt('t1', 17, 13, a, b); }
  { const a = seat('g2a', 21, 12, 'S', 'chair', true, false); a.approach = [20, 12]; const b = seat('g2b', 21, 14, 'N', 'chair', true, false); b.approach = [20, 14]; gt('t2', 21, 13, a, b); }
  // dorm beds (head tile i,j; 2 long)
  const bed = (id, i, j, dir, ap) => { beds.push({ id, i, j, dir, approach: ap }); set(i, j, 2); if (dir === 'S') set(i, j + 1, 2); else set(i + 1, j, 2); };
  bed('b1', 2, 12, 'S', [2, 14]); bed('b2', 4, 12, 'S', [4, 14]); bed('b3', 6, 12, 'S', [6, 14]); bed('b4', 8, 12, 'S', [8, 14]);
  bed('b5', 9, 16, 'E', [9, 17]);
  // plants
  for (const [i, j] of [[12, 9], [1, 9], [24, 8], [14, 18], [12, 11], [24, 10]]) addF({ i, j, kind: 'plant' });

  const walkable = (i, j) => get(Math.floor(i), Math.floor(j)) === 0;
  const zoneAt = (x, y) => {
    const i = Math.floor(x), j = Math.floor(y);
    if (i < 13 && j < 10) return { id: 'cafe', name: 'The Cafe', quiet: false };
    if (i < 13 && j > 10) return { id: 'dorm', name: 'Dorm', quiet: true };
    if (i > 13 && j < 9) return { id: 'library', name: 'Library', quiet: true };
    if (i > 13 && j > 9) return { id: 'tabletop', name: 'Table Games', quiet: false };
    return { id: 'hall', name: 'Hallway', quiet: false };
  };

  // ---- floor cache ----
  let floorCv = null, fox = 0, foy = 0;
  function buildFloor() {
    const x0 = -H * SC.TW / 2 - 4, x1 = W * SC.TW / 2 + 4, y0 = -4, y1 = (W + H) * SC.TH / 2 + 4;
    floorCv = document.createElement('canvas'); floorCv.width = x1 - x0; floorCv.height = y1 - y0;
    const c = floorCv.getContext('2d'); c.imageSmoothingEnabled = false; c.translate(-x0, -y0); fox = x0; foy = y0;
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
      if (get(i, j) === 1) continue;
      const z = zoneAt(i + 0.5, j + 0.5).id;
      const pal = { cafe: ['#9b6b45', '#a27350'], library: ['#7d5a3c', '#83603f'], dorm: ['#5c6378', '#626a80'], tabletop: ['#8a6e52', '#927558'], hall: ['#7d5638', '#7d5638'] }[z];
      P.tile(c, i, j, pal[(i + j) & 1]);
    }
    // rug
    P.poly(c, [SC.iso(7, 3.5), SC.iso(11, 3.5), SC.iso(11, 5), SC.iso(7, 5)], '#7a3b3b');
  }
  function drawFloor(ctx) { if (!floorCv) buildFloor(); ctx.drawImage(floorCv, fox, foy); }

  function wallH(i, j, viewer) {
    const front = i === W - 1 || j === H - 1;
    if (front) return Z.wallCut;
    if (viewer) { const ds = (i + j) - (viewer.x + viewer.y), dd = Math.abs((i - j) - (viewer.x - viewer.y)); if (ds > -1 && ds < 7 && dd < 7 && i > 0 && j > 0) return Z.wallCut; }
    return Z.wall;
  }

  function drawChair(c, s, layerBack) {
    const v = SC.FACE_VEC[s.facing];
    if (s.kind === 'sofa') {
      if (!layerBack) P.box(c, s.i + 0.05, s.j + 0.15, 0.9, 0.8, s.seatZ, 0, '#8e5879');
      else P.box(c, s.i + 0.05, s.j + 0.02, 0.9, 0.18, 26, 0, '#7d4b6a');
      return;
    }
    if (!layerBack) { P.box(c, s.i + 0.25, s.j + 0.25, 0.5, 0.5, s.seatZ, 0, s.kind === 'armchair' ? '#5f7a5c' : '#b4733f'); return; }
    // back on the side opposite the facing
    const bx = v[0] === 1 ? [s.i + 0.18, s.j + 0.25, 0.08, 0.5] : v[0] === -1 ? [s.i + 0.74, s.j + 0.25, 0.08, 0.5] : v[1] === 1 ? [s.i + 0.25, s.j + 0.18, 0.5, 0.08] : [s.i + 0.25, s.j + 0.74, 0.5, 0.08];
    P.box(c, bx[0], bx[1], bx[2], bx[3], 26, 0, s.kind === 'armchair' ? '#4e6a4b' : '#9a5f33');
  }

  function drawables(ctx, now, state) {
    const out = [], st = state || {}, viewer = st.viewer || null;
    const sitters = st.sitters || new Map(), sleepers = st.sleepers || new Map(), games = st.games || new Map();
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) if (get(i, j) === 1) {
      const h = wallH(i, j, viewer);
      out.push({ d: i + j + 1, layer: 0, draw: (c) => P.box(c, i, j, 1, 1, h, 0, '#cdb89a', { top: '#e2d2b8' }) });
    }
    for (const f of furn) {
      const d = f.i + f.j + 1;
      if (f.kind === 'machine') { out.push({ d, layer: 2, draw: (c) => { P.box(c, f.i + 0.2, f.j + 0.25, 0.6, 0.5, 18, Z.counter, '#3a3a3e'); P.box(c, f.i + 0.3, f.j + 0.3, 0.4, 0.2, 4, Z.counter + 18, '#c0c4c8'); } }); continue; }
      if (f.kind === 'till') { out.push({ d, layer: 2, draw: (c) => P.box(c, f.i + 0.3, f.j + 0.3, 0.4, 0.35, 8, Z.counter, '#2b2b30', { top: '#7fc8a9' }) }); continue; }
      if (f.kind === 'plant') { out.push({ d, layer: 0, draw: (c) => { P.box(c, f.i + 0.32, f.j + 0.32, 0.36, 0.36, 12, 0, '#b5653e'); const [x, y] = SC.iso(f.i + 0.5, f.j + 0.5, 12); P.ellipse(c, x, y - 10, 9, 8, '#3f7f4f'); P.ellipse(c, x - 4, y - 16, 6, 5, '#4f9a5e'); P.ellipse(c, x + 4, y - 18, 6, 5, '#5aa86a'); } }); continue; }
      out.push({ d, layer: 0, draw: (c) => {
        P.box(c, f.i + 0.08, f.j + 0.08, 0.84, 0.84, f.h, 0, f.col, { top: f.top });
        if (f.kind === 'gtable' && games.has(f.gid)) {
          const k = games.get(f.gid).kind;
          for (let a = 0; a < 4; a++) for (let b = 0; b < 4; b++) {
            const x = f.i + 0.25 + a * 0.125, y = f.j + 0.25 + b * 0.125;
            P.poly(c, [SC.isoF(x, y, f.h), SC.isoF(x + 0.125, y, f.h), SC.isoF(x + 0.125, y + 0.125, f.h), SC.isoF(x, y + 0.125, f.h)], (a + b) & 1 ? (k === 'chess' ? '#3a2a1e' : '#7a1f1f') : '#efe3c8');
          }
        }
      } });
    }
    for (const s of seats) {
      const d = s.i + s.j + 1, v = SC.FACE_VEC[s.facing];
      const backInFront = s.facing === 'N' || s.facing === 'W';
      out.push({ d, layer: 0, draw: (c) => drawChair(c, s, false) });
      out.push({ d, layer: backInFront ? 2 : 0, draw: (c) => drawChair(c, s, true) });
      const si = sitters.get(s.id);
      if (si && s.table) {
        out.push({ d: Math.floor(s.table.x) + Math.floor(s.table.y) + 1, layer: 2, draw: (c) => {
          const tx = s.table.x - v[0] * 0.15, ty = s.table.y - v[1] * 0.15;
          if (si.studying) { const [x, y] = SC.iso(tx + v[1] * 0.12, ty + v[0] * 0.12, s.table.z); P.rect(c, x - 5, y - 3, 10, 4, '#d8dde3'); P.rect(c, x - 5, y - 9, 10, 6, '#3c4450'); }
          if (si.item === 'cup') { const [x, y] = SC.iso(tx - v[1] * 0.2, ty - v[0] * 0.2, s.table.z); P.rect(c, x - 2, y - 5, 4, 5, '#f3ede4'); P.rect(c, x - 2, y - 5, 4, 1, '#5a3a26'); P.dot(c, x + 2, y - 3, '#f3ede4'); }
        } });
      }
    }
    for (const b of beds) {
      const fi = b.dir === 'E' ? b.i + 1 : b.i, fj = b.dir === 'S' ? b.j + 1 : b.j;
      out.push({ d: fi + fj + 1, layer: 0, draw: (c) => {
        const w = b.dir === 'E' ? 1.84 : 0.84, dd = b.dir === 'S' ? 1.84 : 0.84;
        P.box(c, b.i + 0.08, b.j + 0.08, w, dd, Z.bed, 0, '#6b4630', { top: '#efe9df' });
        P.box(c, b.i + 0.2, b.j + 0.14, b.dir === 'E' ? 0.32 : 0.6, b.dir === 'E' ? 0.6 : 0.32, 3, Z.bed, '#fbf8f2');
        const sl = sleepers.get(b.id);
        if (sl && SC.chars) { const [px, py] = b.dir === 'S' ? SC.iso(b.i + 0.5, b.j + 0.3) : SC.iso(b.i + 0.3, b.j + 0.5); SC.chars.drawLying(c, sl.look, px, py, { dir: b.dir, z: Z.bed, t: now / 1000 }); }
        else P.box(c, b.i + (b.dir === 'E' ? 0.6 : 0.12), b.j + (b.dir === 'S' ? 0.6 : 0.12), b.dir === 'E' ? 1.28 : 0.76, b.dir === 'S' ? 1.28 : 0.76, 3, Z.bed, '#5b6fa8');
      } });
    }
    return out;
  }
  function drawLighting(ctx, now) {
    const a = ctx.globalAlpha; ctx.globalAlpha = 0.08;
    for (const [x, y] of [[3.5, 7.5], [9.5, 6.5], [18, 3], [19, 13]]) { const [px, py] = SC.iso(x, y); P.ellipse(ctx, px, py, 60, 30, '#ffd59a'); }
    ctx.globalAlpha = a;
  }
  SC.world = { W, H, walkable, zoneAt, spawn: [6.5, 8.5], seats, beds, gameTables, barista, interactables: [], drawFloor, drawables, drawLighting };
})(window.SC);
