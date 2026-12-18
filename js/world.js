/* Study Cafe v3 — world: map, rooms, furniture, floors, walls, outdoors, lighting.  Owner: WORLD.
   Exposes SC.world (see CONTRACT.md). Original pixel art, drawn at world-pixel resolution. */
window.SC = window.SC || {};
(function (SC) {
  'use strict';
  const P = SC.px, Z = SC.Z, isoF = SC.isoF, iso = SC.iso;
  const W = 40, H = 29;                          // the building (ground floor)
  // The attic (floor 1) is its own walled-off region of the tile grid, east of everything drawn downstairs; the grid
  // is GW x GH. inb() still means "inside the building"; inA() is the attic; ing() is either.
  const AX0 = 54, AY0 = 4, AW = 14, AD = 9, GW = AX0 + AW, GH = H;
  const idx = (i, j) => j * GW + i;
  const inb = (i, j) => i >= 0 && j >= 0 && i < W && j < H;
  const inA = (i, j) => i >= AX0 && j >= AY0 && i < AX0 + AW && j < AY0 + AD;
  const ing = (i, j) => inb(i, j) || inA(i, j);

  /* ------------------------------------------------------------------ zones */
  const ZONES = [null,
    { id: 'cafe', name: 'Cafe', quiet: false },
    { id: 'library', name: 'Library', quiet: true },
    { id: 'arcade', name: 'Gaming Room', quiet: false },
    { id: 'tabletop', name: 'Table Games', quiet: false },
    { id: 'dorm', name: 'Dorm', quiet: true },
    { id: 'hall', name: 'Hall', quiet: false },
    { id: 'lobby', name: 'Lobby', quiet: false },
    { id: 'garden', name: 'Garden', quiet: false },
    { id: 'attic', name: 'The Attic', quiet: true }];
  ZONES.forEach((z) => z && Object.freeze(z));
  const ZC = 1, ZL = 2, ZA = 3, ZT = 4, ZD = 5, ZH = 6, ZB = 7, ZG = 8, ZW = 9;
  const zone = new Uint8Array(GW * GH);
  const kind = new Uint8Array(GW * GH);          // 0 floor, 1 wall, 2 furniture, 3 staff-only, 4 door
  const K_FLOOR = 0, K_WALL = 1, K_BLOCK = 2, K_STAFF = 3, K_DOOR = 4;
  const fillZone = (z, i0, j0, i1, j1) => { for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) zone[idx(i, j)] = z; };
  fillZone(ZL, 0, 0, 9, 12); fillZone(ZC, 11, 0, 26, 12); fillZone(ZD, 28, 0, 39, 12);
  fillZone(ZH, 0, 14, 39, 17); fillZone(ZB, 12, 18, 17, 28);
  fillZone(ZT, 0, 19, 10, 28); fillZone(ZA, 19, 19, 30, 28); fillZone(ZG, 32, 19, 39, 28);
  const wallLine = (i0, j0, i1, j1) => { for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { kind[idx(i, j)] = K_WALL; zone[idx(i, j)] = 0; } };
  wallLine(0, 13, 39, 13); wallLine(10, 0, 10, 12); wallLine(27, 0, 27, 12);
  wallLine(0, 18, 11, 18); wallLine(18, 18, 39, 18);
  wallLine(11, 19, 11, 28); wallLine(18, 19, 18, 28); wallLine(31, 19, 31, 28);
  const DOORS = [[4, 13, ZL], [5, 13, ZL], [17, 13, ZC], [18, 13, ZC], [19, 13, ZC], [33, 13, ZD], [34, 13, ZD],
    [10, 8, ZC], [10, 9, ZC], [5, 18, ZT], [6, 18, ZT], [11, 23, ZT], [11, 24, ZT],
    [27, 18, ZA], [28, 18, ZA], [18, 23, ZA], [18, 24, ZA], [33, 18, ZG], [34, 18, ZG]];
  for (const [i, j, z] of DOORS) { kind[idx(i, j)] = K_DOOR; zone[idx(i, j)] = z; }
  const isWallT = (i, j) => inb(i, j) && kind[idx(i, j)] === K_WALL;
  const isDoorT = (i, j) => inb(i, j) && kind[idx(i, j)] === K_DOOR;
  const ENTRANCE = [14, 16];                     // gap in the south outer wall (x range)

  /* ------------------------------------------------------------------ placement */
  const OB = [], occ = new Array(GW * GH).fill(null);
  function put(t, i, j, o) {
    const ob = Object.assign({ t, i, j, w: 1, h: 1, v: 0, f: 'S' }, o || {});
    OB.push(ob);
    if (!ob.free) for (let jj = j; jj < j + ob.h; jj++) for (let ii = i; ii < i + ob.w; ii++) { kind[idx(ii, jj)] = K_BLOCK; occ[idx(ii, jj)] = ob; }
    return ob;
  }
  const seats = [], beds = [], gameTables = [], interactables = [];
  const SEATZ = { chair: Z.seat, armchair: Z.sofa, sofa: Z.sofa, stool: 18, beanbag: 6 };
  let sn = 0;
  function seat(k, i, j, f, o) {
    o = o || {};
    const zid = ZONES[zone[idx(i, j)]].id;
    const s = { id: zid + '-' + k + '-' + (++sn), i, j, kind: k, facing: f, seatZ: SEATZ[k], approach: null, table: null, study: !!o.study, gameTable: o.gt || null };
    put(k, i, j, { f, v: o.v || 0, seat: s, arms: o.arms || 'mp' });
    seats.push(s); return s;
  }
  function sofaRun(i, j, f, n, v) {
    const along = (f === 'N' || f === 'S') ? [1, 0] : [0, 1];
    for (let k = 0; k < n; k++) seat('sofa', i + along[0] * k, j + along[1] * k, f, { v, arms: (k === 0 ? 'm' : '') + (k === n - 1 ? 'p' : '') || '-' });
  }
  function run(t, i, j, ax, n, o) {           // furniture made of per-tile slices
    for (let k = 0; k < n; k++) put(t, i + (ax === 'x' ? k : 0), j + (ax === 'y' ? k : 0),
      Object.assign({ ends: (k === 0 ? 'm' : '') + (k === n - 1 ? 'p' : ''), ax, k }, o || {}));
  }
  function bed(i, j, dir) {
    const b = { id: 'bed-' + (beds.length + 1), i, j, dir, approach: null };
    put('bed', i, j, { w: dir === 'E' ? 2 : 1, h: dir === 'S' ? 2 : 1, dir, bed: b, v: beds.length });
    beds.push(b);
  }
  function gtable(i, j, axis) {
    const id = 'table-' + (gameTables.length + 1);
    put('gtable', i, j, { v: gameTables.length % 3, gt: id, axis, tz: Z.table });
    const a = axis === 'NS' ? seat('chair', i, j - 1, 'S', { gt: id, v: 2 }) : seat('chair', i - 1, j, 'E', { gt: id, v: 2 });
    const b = axis === 'NS' ? seat('chair', i, j + 1, 'N', { gt: id, v: 2 }) : seat('chair', i + 1, j, 'W', { gt: id, v: 2 });
    gameTables.push({ id, i, j, seats: [a.id, b.id] });
  }
  const inter = (k, label, i, j, ap, extra) => interactables.push(Object.assign({ id: k + '-' + (interactables.length + 1), i, j, kind: k, label, approach: ap }, extra || {}));
  // decorations painted on wall faces: key "i,j,ax" -> {k, v}
  const WDECO = new Map();
  const deco = (i, j, ax, k, v) => WDECO.set(i + ',' + j + ',' + ax, { k, v: v || 0 });

  /* ===== CAFE  i 11..26, j 0..12 */
  ['plant', 'grinder', 'machine', 'cups', 'syrup', 'cake', 'sink', 'tea', 'jars', 'milk', 'books'].forEach((v, k) => put('bcounter', 11 + k, 0, { v }));
  for (let i = 11; i <= 20; i++) kind[idx(i, 1)] = K_STAFF;
  ['napkin', 'plain', 'case', 'case', 'dome', 'plain', 'pickup', 'plain', 'till', 'tips'].forEach((v, k) => put('fcounter', 11 + k, 2, { v, tz: Z.counter, k }));
  put('fcounter', 21, 2, { v: 'corner', tz: Z.counter }); put('fcounter', 21, 1, { v: 'end', tz: Z.counter });
  for (let i = 22; i <= 26; i++) { put('bar', i, 0, { tz: 28, k: i - 22 }); seat('stool', i, 1, 'N', { study: true, v: i & 1 }); }
  [[13, 6], [16, 6], [19, 6], [22, 6], [16, 10], [19, 10]].forEach(([x, y], k) => {
    put('ctable', x, y, { tz: Z.table, v: k % 3 });
    seat('chair', x, y - 1, 'S', { study: true, v: k & 1 }); seat('chair', x, y + 1, 'N', { study: true, v: k & 1 });
  });
  sofaRun(11, 10, 'E', 2, 0); run('coffee', 12, 10, 'y', 2, { tz: 10 });
  seat('armchair', 13, 10, 'W', { v: 1 }); seat('armchair', 13, 11, 'W', { v: 1 });
  seat('armchair', 24, 10, 'E', { v: 2 }); seat('armchair', 24, 11, 'E', { v: 2 });
  run('coffee', 25, 10, 'y', 2, { tz: 10 }); sofaRun(26, 10, 'W', 2, 3);
  put('plantTall', 11, 5, { v: 0 }); put('plantTall', 26, 4, { v: 1 }); put('plant', 26, 6, { v: 2 });
  put('lampFloor', 15, 12); put('plant', 22, 12, { v: 1 }); put('plant', 11, 3, { v: 3 });
  deco(10, 2, 'x', 'frame', 1); deco(10, 3, 'x', 'hang', 0); deco(10, 4, 'x', 'shelf', 0); deco(10, 5, 'x', 'hang', 2); deco(10, 6, 'x', 'frame', 2);
  deco(10, 7, 'x', 'sconce'); deco(10, 10, 'x', 'hang', 1); deco(10, 11, 'x', 'sconce'); deco(10, 12, 'x', 'hang', 3);

  /* ===== LIBRARY  i 0..9, j 0..12  (cosier: two reading tables, four desks, a window nook) */
  for (const i of [0, 1, 2, 7]) put('shelf', i, 0, { f: 'S', v: i, ladder: i === 1 });
  for (const j of [1, 2, 10, 11, 12]) put('shelf', 0, j, { f: 'E', v: 50 + j });
  put('secret', 0, 3, { f: 'E', v: 53, free: true });       // the bookcase with one book sticking out (stairs to the attic)
  put('plantTall', 3, 0, { v: 2 }); put('plantTall', 6, 0, { v: 0 }); put('plant', 4, 0, { v: 1 }); put('plant', 5, 0, { v: 3 });
  seat('armchair', 4, 1, 'S', { v: 4 }); seat('armchair', 5, 1, 'S', { v: 4 });
  for (const x0 of [2, 6]) for (let k = 0; k < 3; k++) {
    const x = x0 + k;
    put('ltable', x, 5, { tz: Z.desk, ends: (k === 0 ? 'm' : '') + (k === 2 ? 'p' : ''), lamp: k === 1 });
    seat('chair', x, 4, 'S', { study: true, v: 3 }); seat('chair', x, 6, 'N', { study: true, v: 3 });
  }
  put('lampFloor', 0, 4); seat('armchair', 0, 6, 'E', { v: 0 }); put('globe', 0, 8);
  for (const x of [2, 4, 6, 8]) { put('desk', x, 9, { tz: Z.desk, v: x }); seat('chair', x, 10, 'N', { study: true, v: 3 }); }
  seat('armchair', 9, 11, 'W', { v: 3 }); put('sidetable', 9, 12, { lamp: true });
  inter('bookshelf', 'Bookshelf', 1, 0, [1, 1]); inter('bookshelf', 'Bookshelf', 7, 0, [7, 1]); inter('bookshelf', 'Bookshelf', 0, 2, [1, 2]);

  /* ===== DORM  i 28..39, j 0..12 */
  [28, 30, 32, 34, 36, 38].forEach((x) => bed(x, 0, 'S')); [29, 33, 37].forEach((x) => put('nightstand', x, 0));
  put('wardrobe', 39, 0);
  [4, 6, 9, 11].forEach((y) => bed(28, y, 'E')); put('nightstand', 28, 5); put('nightstand', 28, 10);
  run('divider', 32, 6, 'x', 7);
  [32, 34, 36, 38].forEach((x) => bed(x, 7, 'S')); put('nightstand', 33, 7); put('nightstand', 37, 7);
  put('plant', 39, 12, { v: 2 }); put('plant', 31, 12, { v: 0 }); put('plant', 39, 6, { v: 1 });
  deco(27, 1, 'x', 'hang', 2); deco(27, 10, 'x', 'hang', 0); deco(27, 3, 'x', 'frame', 3); deco(27, 8, 'x', 'frame', 4); deco(27, 5, 'x', 'sconce'); deco(27, 12, 'x', 'sconce');

  /* ===== HALL  i 0..39, j 14..17 */
  put('plantTall', 0, 14, { v: 0 }); run('bench', 1, 14, 'x', 2, { f: 'S' }); put('plant', 7, 14, { v: 1 });
  run('bench', 8, 14, 'x', 2, { f: 'S' }); put('plantTall', 12, 14, { v: 2 }); run('bench', 14, 14, 'x', 2, { f: 'S' });
  put('plant', 24, 14, { v: 0 }); run('bench', 25, 14, 'x', 2, { f: 'S' }); put('plantTall', 28, 14, { v: 1 });
  run('bench', 30, 14, 'x', 2, { f: 'S' }); run('bench', 36, 14, 'x', 2, { f: 'S' }); put('plantTall', 39, 14, { v: 2 });
  put('plant', 0, 17, { v: 2 }); put('plant', 11, 17, { v: 1 }); put('plant', 18, 17, { v: 3 }); put('plantTall', 39, 17, { v: 0 });
  deco(2, 13, 'y', 'frame', 0); deco(3, 13, 'y', 'sconce'); deco(7, 13, 'y', 'frame', 5); deco(9, 13, 'y', 'sconce');
  deco(12, 13, 'y', 'hang', 1); deco(14, 13, 'y', 'frame', 2); deco(16, 13, 'y', 'sconce'); deco(20, 13, 'y', 'hang', 0);
  deco(21, 13, 'y', 'notice', 21); deco(22, 13, 'y', 'notice', 22); deco(24, 13, 'y', 'frame', 4); deco(26, 13, 'y', 'sconce');
  deco(29, 13, 'y', 'frame', 3); deco(31, 13, 'y', 'clock'); deco(32, 13, 'y', 'hang', 2); deco(35, 13, 'y', 'hang', 3);
  deco(37, 13, 'y', 'frame', 1); deco(38, 13, 'y', 'sconce');
  inter('noticeboard', 'Noticeboard', 21, 13, [21, 14]);

  /* ===== LOBBY  i 12..17, j 18..28  (front door at the bottom) */
  put('plantTall', 12, 19, { v: 1 }); put('plantTall', 17, 19, { v: 2 });
  run('bench', 12, 20, 'y', 2, { f: 'E' }); put('lampFloor', 17, 21); put('plant', 17, 26, { v: 3 });
  put('umbrella', 12, 28); put('coatrack', 17, 28); put('plant', 12, 26, { v: 0 });
  deco(11, 19, 'x', 'hang', 3); deco(11, 20, 'x', 'frame', 0); deco(11, 21, 'x', 'notice', 3); deco(11, 22, 'x', 'sconce');
  deco(11, 25, 'x', 'alarm'); deco(11, 26, 'x', 'mirror');
  inter('alarm', 'Night alarm', 11, 25, [12, 25]); deco(11, 27, 'x', 'hooks'); deco(11, 28, 'x', 'hooks', 1);

  /* ===== TABLE GAMES  i 0..10, j 19..28  (four tables, shelves of games) */
  gtable(3, 22, 'NS'); gtable(7, 22, 'NS'); gtable(3, 26, 'EW'); gtable(7, 26, 'EW');
  for (const i of [0, 1, 2, 3, 8, 9, 10]) put('gshelf', i, 19, { f: 'S', v: i });
  put('plant', 4, 19, { v: 2 }); put('lampFloor', 7, 19);
  put('lampFloor', 0, 22); put('plantTall', 0, 24, { v: 0 }); put('plant', 0, 28, { v: 1 }); put('plant', 10, 28, { v: 2 }); put('plantTall', 5, 28, { v: 1 });
  deco(1, 18, 'y', 'frame', 2); deco(4, 18, 'y', 'hang', 0); deco(7, 18, 'y', 'sconce'); deco(9, 18, 'y', 'hang', 2);
  inter('gameshelf', 'Board games', 1, 19, [1, 20]);

  /* ===== GAMING ROOM  i 19..30, j 19..28  (seven playable cabinets, TV nook, claw, snack machine) */
  const CAB = [['maze', 'Bean Maze'], ['snake', 'Latte Line'], ['bricks', 'Saucer Smash'], ['stack', 'Layer Cake'], ['drip', 'Drip Drop'], ['hop', 'Marshmallow Hop']];
  const cabinet = (i, j, g, f) => {
    put('arcade', i, j, { v: g, f: f || 'S' });
    inter('arcade', CAB[g][1], i, j, f === 'E' ? [i + 1, j] : [i, j + 1], { game: CAB[g][0] });
  };
  [1, 0, 4, 2, 3].forEach((g, k) => cabinet(19 + k, 19, g));            // back wall row
  cabinet(19, 21, 5, 'E'); cabinet(19, 22, 0, 'E');                       // west wall, screens facing the room
  run('tvstand', 24, 19, 'x', 3, { f: 'S' }); inter('tv', 'Console TV', 25, 19, [25, 20]);
  seat('beanbag', 24, 22, 'N', { v: 0 }); seat('beanbag', 25, 22, 'N', { v: 1 }); seat('beanbag', 26, 22, 'N', { v: 2 });
  put('claw', 29, 19); inter('claw', 'Claw machine', 29, 19, [29, 20]);
  put('vending', 30, 19); inter('vending', 'Snack machine', 30, 19, [30, 20]);
  put('lampFloor', 19, 25); sofaRun(19, 26, 'E', 3, 5);
  run('foos', 22, 26, 'x', 2); inter('foosball', 'Foosball', 22, 26, [22, 27]);
  run('hockey', 26, 26, 'x', 2); inter('hockey', 'Air hockey', 26, 26, [26, 27]);
  put('lampFloor', 30, 21); put('plant', 30, 23, { v: 1 }); put('plantTall', 30, 28, { v: 0 });
  deco(19, 18, 'y', 'poster', 3); deco(21, 18, 'y', 'neon', 0); deco(23, 18, 'y', 'poster', 0); deco(25, 18, 'y', 'neon', 1);
  deco(30, 18, 'y', 'poster', 1);
  deco(18, 20, 'x', 'poster', 5); deco(18, 26, 'x', 'neon', 2); deco(18, 27, 'x', 'poster', 4);

  /* ===== GARDEN  i 32..39, j 19..28  (outdoors: patio tables, a tree, flower beds, a lantern-lit bench nook) */
  put('ptable', 33, 21, { tz: Z.table, v: 0 }); seat('chair', 33, 20, 'S', { study: true, v: 10 }); seat('chair', 33, 22, 'N', { study: true, v: 10 });
  put('ptable', 37, 26, { tz: Z.table, v: 1 }); seat('chair', 37, 25, 'S', { study: true, v: 11 }); seat('chair', 37, 27, 'N', { study: true, v: 11 });
  run('planter', 32, 24, 'y', 4, { f: 'E' }); put('glamp', 34, 23); put('birdbath', 34, 26); put('glamp', 39, 25);
  put('tree', 39, 24, { v: 0 }); run('bench', 39, 27, 'y', 2, { f: 'W' });
  deco(32, 18, 'y', 'ivy', 0);
  deco(31, 20, 'x', 'ivy', 2); deco(31, 23, 'x', 'sconce'); deco(31, 27, 'x', 'ivy', 3);

  // the garden's quiet corner (where the whiteboard room was): a bench under the ivy, a lantern, pots of herbs
  run('bench', 37, 19, 'x', 2, { f: 'S' }); put('glamp', 36, 19); put('plantTall', 39, 19, { v: 1 }); put('plant', 39, 21, { v: 3 });
  run('planter', 36, 22, 'x', 3, { f: 'S' });
  deco(36, 18, 'y', 'ivy', 1); deco(38, 18, 'y', 'sconce'); deco(39, 18, 'y', 'ivy', 0);

  /* ===== LIBRARY WHITEBOARD  (wall-mounted in the library's north-east corner, two chairs facing it) */
  put('wboardw', 8, 0, { w: 2, f: 'S' });
  inter('whiteboard', 'Whiteboard', 8, 0, [8, 1]); inter('whiteboard', 'Whiteboard', 9, 0, [9, 1]);
  seat('chair', 8, 3, 'N', { v: 3 }); seat('chair', 9, 3, 'N', { v: 3 });
  inter('secret', 'Bookshelf', 0, 3, [1, 3]);

  /* ===== THE ATTIC  i AX0..AX0+13, j AY0..AY0+8  (second floor under a pitched roof: one big secret study table) */
  fillZone(ZW, AX0, AY0, AX0 + AW - 1, AY0 + AD - 1);
  const at = (t, u, v, o) => put(t, AX0 + u, AY0 + v, o);
  // the back row sits under the low eaves: trunks, crates, books and plants (nobody stands there)
  [['plant', { v: 1 }], ['trunk', { v: 0 }], ['crate', { v: 0 }], ['trunk', { v: 1 }], ['bookpile', { v: 0 }], ['plant', { v: 3 }], ['trunk', { v: 2 }],
    ['crate', { v: 1 }], ['bookpile', { v: 1 }], ['trunk', { v: 0 }], ['plant', { v: 2 }], ['crate', { v: 2 }]].forEach(([t, o], u) => at(t, u, 0, o));
  for (let u = 12; u < AW; u++) kind[idx(AX0 + u, AY0)] = K_BLOCK;
  // the stairwell comes up in the north-east corner; you step off it facing the table
  at('stairs', 12, 1, { h: 3, dd: 2 });
  inter('stairs', 'Stairs down', AX0 + 12, AY0 + 3, [AX0 + 12, AY0 + 4]);
  for (const v of [2, 1]) inter('stairs', 'Stairs down', AX0 + 12, AY0 + v, [AX0 + 11, AY0 + v]);
  // the gable end: bookshelves either side of the round window, a lamp below it
  at('plant', 0, 1, { v: 0 }); at('shelf', 0, 2, { f: 'E', v: 71 }); at('sidetable', 0, 3, { lamp: true }); at('shelf', 0, 4, { f: 'E', v: 72 });
  at('crate', 0, 5, { v: 1 }); at('trunk', 0, 6, { v: 2, f: 'E' }); at('plantTall', 0, 7, { v: 2 }); at('plant', 0, 8, { v: 1 });
  // the big table: six tiles long, twelve study chairs and an armchair at its head
  for (let k = 0; k < 6; k++) {
    at('ltable', 4 + k, 4, { tz: Z.desk, ends: (k === 0 ? 'm' : '') + (k === 5 ? 'p' : ''), lamp: k === 1 || k === 4 });
    seat('chair', AX0 + 4 + k, AY0 + 3, 'S', { study: true, v: 3 }); seat('chair', AX0 + 4 + k, AY0 + 5, 'N', { study: true, v: 3 });
  }
  seat('armchair', AX0 + 3, AY0 + 4, 'E', { study: true, v: 4 });
  // the front (cut-away) side: a few old things along the eaves
  at('trunk', 3, 8, { v: 1 }); at('plant', 7, 8, { v: 3 }); at('bookpile', 8, 8, { v: 2 }); at('crate', 11, 8, { v: 0 }); at('plantTall', 13, 8, { v: 0 });
  at('globe', 13, 6); at('lampFloor', 1, 7);

  /* ------------------------------------------------------------------ derived data */
  const walkableT = (i, j) => ing(i, j) && (kind[idx(i, j)] === K_FLOOR || kind[idx(i, j)] === K_DOOR);
  const FV = SC.FACE_VEC;
  for (const ob of OB) {
    if (!ob.seat) continue;
    const s = ob.seat, F = FV[s.facing], fi = s.i + F[0], fj = s.j + F[1];
    const tob = ing(fi, fj) ? occ[idx(fi, fj)] : null;
    if (tob && tob.tz && !tob.seat) {
      s.table = { x: s.i + 0.5 + F[0] * 0.8, y: s.j + 0.5 + F[1] * 0.8, z: tob.tz };
      (tob.tseats = tob.tseats || []).push(s);
    }
    const back = [s.i - F[0], s.j - F[1]], front = [fi, fj];
    const side1 = [s.i + F[1], s.j - F[0]], side2 = [s.i - F[1], s.j + F[0]];
    const cand = (s.kind === 'chair' || s.kind === 'stool') ? [back, side1, side2, front] : [front, side1, side2, back];
    for (const c of cand) if (walkableT(c[0], c[1])) { s.approach = c; break; }
  }
  for (const b of beds) {
    const c = b.dir === 'S'
      ? [[b.i + 1, b.j + 1], [b.i - 1, b.j + 1], [b.i, b.j + 2], [b.i + 1, b.j], [b.i - 1, b.j]]
      : [[b.i + 1, b.j + 1], [b.i + 1, b.j - 1], [b.i + 2, b.j], [b.i, b.j + 1], [b.i, b.j - 1]];
    for (const a of c) if (walkableT(a[0], a[1])) { b.approach = a; break; }
  }
  const barista = { home: [16.5, 1.5], machine: [13.5, 1.5], till: [19.5, 1.5], orderSpot: [19, 3], counter: { i: 19, j: 2 } };
  const spawn = [15, 28.4];

  /* ================================================================== art helpers */
  const hash = (a, b) => { let h = Math.imul(a | 0, 374761393) ^ Math.imul((b | 0) + 0x9e37, 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
  const sh = P.shade, mix = P.mix;
  // face plane: ax 'y' -> plane y=k spanning x a0..a1 ; ax 'x' -> plane x=k spanning y a0..a1
  const F = (c, ax, k, a0, a1, z0, z1, col) => P.poly(c, ax === 'y'
    ? [isoF(a0, k, z0), isoF(a1, k, z0), isoF(a1, k, z1), isoF(a0, k, z1)]
    : [isoF(k, a0, z0), isoF(k, a1, z0), isoF(k, a1, z1), isoF(k, a0, z1)], col);
  const TOP = (c, x0, y0, x1, y1, z, col) => P.poly(c, [isoF(x0, y0, z), isoF(x1, y0, z), isoF(x1, y1, z), isoF(x0, y1, z)], col);
  const B = (c, x, y, w, d, h, z0, col, o) => P.box(c, x, y, w, d, h, z0, col, o);
  const ELL = (c, x, y, z, r, col) => { const p = isoF(x, y, z); P.ellipse(c, p[0], p[1], r * 34, r * 17, col); };
  const LINE = (c, p0, p1, col, th) => {           // crisp 1px line between screen points
    c.fillStyle = col; let x0 = Math.round(p0[0]), y0 = Math.round(p0[1]); const x1 = Math.round(p1[0]), y1 = Math.round(p1[1]);
    const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1; let e = dx + dy;
    for (let n = 0; n < 4000; n++) { c.fillRect(x0, y0, th || 1, th || 1); if (x0 === x1 && y0 === y1) break; const e2 = 2 * e; if (e2 >= dy) { e += dy; x0 += sx; } if (e2 <= dx) { e += dx; y0 += sy; } }
  };
  const PX = (c, x, y, col) => { c.fillStyle = col; c.fillRect(Math.round(x), Math.round(y), 1, 1); };

  /* ================================================================== palettes */
  const WS = {
    [ZC]: { paper: '#c9a57a', paper2: '#bf9a6e', pat: 'stripe', wain: '#7b5234', rail: '#5c3b25', base: '#4a2f1f' },
    [ZL]: { paper: '#5f6e53', paper2: '#56644b', pat: 'damask', wain: '#5a3b26', rail: '#3f2919', base: '#33221a' },
    [ZH]: { paper: '#d3bf9b', paper2: '#c9b48f', pat: 'stripe', wain: '#8a6142', rail: '#6b4a32', base: '#54392a' },
    [ZT]: { paper: '#b98a6c', paper2: '#ae7f62', pat: 'dots', wain: '#6e4a33', rail: '#523523', base: '#3f291c' },
    [ZA]: { paper: '#4d4059', paper2: '#463951', pat: 'grid', wain: '#2f2634', rail: '#6a4a7e', base: '#221b26' },
    [ZD]: { paper: '#8c7d8c', paper2: '#837485', pat: 'dots', wain: '#5e4a42', rail: '#4a3a33', base: '#3a2d28' },
    [ZB]: { paper: '#9fae8a', paper2: '#95a480', pat: 'stripe', wain: '#6e4a33', rail: '#523523', base: '#3f291c' },
    [ZG]: { brick: true, paper: '#8d4c3b', paper2: '#7a4032', pat: 'brick', wain: '#7a7066', rail: '#b5a58c', base: '#5a524a' },
    [ZW]: { paper: '#b4c2bc', paper2: '#abb9b3', pat: 'grid', wain: '#5c6d67', rail: '#46544f', base: '#38433f' },
  };
  const CAP = '#dccbab', CAPE = '#a48d6d', EXT = '#7d5d4a';
  const WOOD = ['#b08254', '#8f6440', '#6b4630', '#4f3324'];
  const LEAF = ['#7fa055', '#5f8445', '#4d6b3a', '#3b5230', '#91b062'];
  const zoneStyle = (i, j, fb) => { const z = inb(i, j) ? zone[idx(i, j)] : 0; return WS[z && kind[idx(i, j)] !== K_WALL ? z : fb] || WS[ZH]; };

  /* exterior brick: stone plinth, staggered courses, a light cornice */
  const BRICK = '#8d4c3b', MORTAR = '#5b3a30', PLINTH = '#7a7066', CORNICE = '#b5a58c';
  function brickFace(c, ax, k, a0, a1, h, dark, seed, base) {
    const S = (col) => dark ? sh(col, dark) : col;
    const f = (u, v, za, zb, col) => F(c, ax, k, u, v, za, zb, S(col));
    const b0 = base || 0, top = b0 + (h > 24 ? h - 5 : h), z1 = b0 ? b0 : 7;
    h += b0;
    if (!b0) { f(a0, a1, 0, Math.min(h, 7), PLINTH); if (h > 7) f(a0, a1, 6, 7, sh(PLINTH, 0.2)); }
    if (top > z1) {
      f(a0, a1, z1, top, MORTAR);
      for (let z = z1, r = 0; z < top; z += 4, r++) {
        const zt = Math.min(top, z + 3), off = (r & 1) * 0.125;
        for (let a = Math.floor((a0 - off) * 4) / 4 + off; a < a1 - 0.001; a += 0.25) {
          const u = Math.max(a0, a), v = Math.min(a1, a + 0.25 - 1 / 24); if (v <= u + 0.001) continue;
          const n = hash(Math.round(a * 8) + (seed || 0) * 131, r * 7 + Math.round(k * 5));
          f(u, v, z, zt, sh(BRICK, (n - 0.5) * 0.18 + (n > 0.93 ? -0.14 : 0)));
        }
      }
    }
    if (h > 24) { f(a0, a1, h - 5, h, CORNICE); f(a0, a1, h - 5, h - 4, sh(CORNICE, -0.32)); f(a0, a1, h - 1, h, sh(CORNICE, 0.15)); }
  }
  /* paint the interior finish of a wall face: wainscot, rail, wallpaper, crown */
  function dress(c, ax, k, a0, a1, h, st, dark) {
    if (st.brick) { brickFace(c, ax, k, a0, a1, h, dark, 0); return; }
    const S = (col) => dark ? sh(col, dark) : col;
    if (h > 24) {
      F(c, ax, k, a0, a1, 24, h, S(st.paper));
      if (st.pat === 'stripe') for (let a = Math.floor(a0 * 4) / 4; a < a1; a += 0.25) { const u = Math.max(a0, a), v = Math.min(a1, a + 0.125); if (v > u) F(c, ax, k, u, v, 26, h, S(st.paper2)); }
      else if (st.pat === 'grid') { for (let a = Math.ceil(a0 * 2) / 2; a < a1; a += 0.5) F(c, ax, k, a, a + 1 / 24, 26, h, S(st.paper2)); for (let z = 38; z < h - 4; z += 14) F(c, ax, k, a0, a1, z, z + 1, S(st.paper2)); }
      else for (let z = 30, r = 0; z < h - 6; z += 8, r++) for (let a = Math.floor(a0 * 6) / 6 + (r & 1) / 12; a < a1 - 0.02; a += 1 / 6) {
        if (a < a0) continue;
        if (st.pat === 'dots') F(c, ax, k, a, a + 1 / 24, z, z + 1, S(st.paper2));
        else { F(c, ax, k, a, a + 1 / 24, z, z + 3, S(st.paper2)); F(c, ax, k, a - 1 / 24, a + 2 / 24, z + 1, z + 2, S(st.paper2)); }
      }
      F(c, ax, k, a0, a1, h - 3, h, S(sh(st.paper, -0.22)));
      F(c, ax, k, a0, a1, h - 4, h - 3, S(sh(st.paper, 0.12)));
    }
    const wz = Math.min(h, 23);
    F(c, ax, k, a0, a1, 0, wz, S(st.wain));
    for (let a = Math.ceil(a0 * 3) / 3; a < a1 - 0.01; a += 1 / 3) F(c, ax, k, a, a + 1 / 24, 3, wz - 3, S(sh(st.wain, -0.18)));
    if (wz > 8) { F(c, ax, k, a0, a1, wz - 3, wz - 2, S(sh(st.wain, 0.14))); }
    if (h > 24) { F(c, ax, k, a0, a1, 23, 26, S(st.rail)); F(c, ax, k, a0, a1, 25, 26, S(sh(st.rail, 0.25))); }
    F(c, ax, k, a0, a1, 0, 3, S(st.base));
  }

  /* windows (dusk outside), with optional curtains */
  const SKY = ['#3d4366', '#4c4a72', '#6a5579', '#91607a', '#bd7570', '#dc976c', '#e9b277'];
  function windowArt(c, ax, k, a0, a1, z0, z1, o) {
    o = o || {};
    const frame = o.frame || '#5a3b27', f = (u, v, za, zb, col) => F(c, ax, k, u, v, za, zb, col);
    f(a0 - 0.06, a1 + 0.06, z0 - 3, z1 + 3, sh(frame, -0.2));
    f(a0, a1, z0, z1, SKY[0]);
    const n = SKY.length, gh = (z1 - z0);
    for (let b = 1; b < n; b++) f(a0, a1, z0, z0 + Math.round(gh * (n - b) / n), SKY[b]);
    const rr = SC.rng(Math.round(a0 * 97 + k * 13 + z0));
    for (let s = 0; s < (a1 - a0) * 5; s++) { const a = a0 + 0.05 + rr() * (a1 - a0 - 0.1), z = z1 - 2 - rr() * gh * 0.3; f(a, a + 1 / 24, z, z + 1, '#f3e7c8'); }
    // distant skyline / trees
    for (let a = a0; a < a1 - 0.01; a += 1 / 12) { const hh = 2 + Math.floor(rr() * rr() * 9); f(a, Math.min(a1, a + 1 / 12 + 0.002), z0, z0 + hh, '#3a2f3c'); if (hh > 6 && rr() < 0.5) f(a + 1 / 48, a + 2 / 48, z0 + hh - 4, z0 + hh - 3, '#f2c46a'); }
    if (o.moon) { const p = isoF(ax === 'y' ? (a0 + a1) / 2 + 0.25 : k, ax === 'y' ? k : (a0 + a1) / 2 - 0.25, z1 - 8); P.ellipse(c, p[0], p[1], 3, 3, '#f3e9cf'); P.ellipse(c, p[0] + 1, p[1] - 1, 2.2, 2.2, SKY[1]); }
    // glare streaks
    f(a0 + (a1 - a0) * 0.18, a0 + (a1 - a0) * 0.18 + 0.05, z0 + gh * 0.45, z1 - 4, 'rgba(255,240,220,0.13)');
    // mullions + sill
    const mz = Math.round((z0 + z1) / 2) + 4;
    const panes = Math.max(1, Math.round((a1 - a0) / 0.9));
    for (let q = 1; q < panes; q++) { const a = a0 + (a1 - a0) * q / panes; f(a - 1 / 32, a + 1 / 32, z0, z1, frame); }
    f(a0, a1, mz, mz + 2, frame);
    f(a0 - 0.1, a1 + 0.1, z0 - 4, z0, sh(frame, 0.25)); f(a0 - 0.1, a1 + 0.1, z0 - 1, z0, sh(frame, 0.45));
    if (o.curtain) {
      const cc = o.curtain, cw = Math.min(0.35, (a1 - a0) * 0.22);
      for (const [u, v] of [[a0 - 0.14, a0 + cw], [a1 - cw, a1 + 0.14]]) {
        f(u, v, z0 - 6, z1 + 5, cc);
        for (let a = u + 0.06; a < v - 0.02; a += 0.09) f(a, a + 1 / 24, z0 - 6, z1 + 4, sh(cc, -0.22));
        f(u, v, z0 + gh * 0.45, z0 + gh * 0.45 + 2, sh(cc, -0.35));
      }
      f(a0 - 0.2, a1 + 0.2, z1 + 5, z1 + 7, '#4a3324');
    }
  }

  /* small wall decorations (frames, posters, notice boards, sconces...) on face (ax,k) of a 1-tile span [a0,a0+1] */
  function paintDeco(c, ax, k, a0, d) {
    const f = (u, v, za, zb, col) => F(c, ax, k, a0 + u, a0 + v, za, zb, col);
    const rr = SC.rng(1 + d.v * 31 + Math.round(a0 * 7));
    const pt = (u, z) => isoF(ax === 'y' ? a0 + u : k, ax === 'y' ? k : a0 + u, z);
    switch (d.k) {
      case 'frame': {
        const fc = ['#5a3a24', '#b08a4a', '#2e2a28', '#7a4a32', '#9a7a4a', '#4a3a2e'][d.v % 6];
        f(0.2, 0.8, 31, 55, fc); f(0.22, 0.78, 32, 54, sh(fc, 0.3)); f(0.24, 0.76, 33, 53, '#e8dcc2');
        const A = [['#8fb0c2', '#c8b07a', '#6f8a4f'], ['#c46a4a', '#e2b75a', '#4f6f8a'], ['#d9cdb0', '#5f8445', '#3b5230'], ['#3e3b45', '#c9a07a', '#7a4a3a'], ['#6f93a8', '#e8dcc2', '#3e5a6e'], ['#a9b6c2', '#6b6f7a', '#f2e6cc']][d.v % 6];
        f(0.27, 0.73, 35, 51, A[0]);
        if (d.v % 6 === 1) { f(0.3, 0.48, 37, 46, A[1]); f(0.5, 0.7, 41, 50, A[2]); f(0.36, 0.6, 36, 39, '#2e2a28'); }
        else if (d.v % 6 === 2) { for (let q = 0; q < 5; q++) { const u = 0.32 + q * 0.08; f(u, u + 0.05, 37 + (q & 1) * 3, 48 - (q % 3) * 2, A[1 + (q & 1)]); } }
        else if (d.v % 6 === 3) { const p = pt(0.5, 43); P.ellipse(c, p[0], p[1], 3.5, 5, A[1]); P.ellipse(c, p[0], p[1] - 4, 2.5, 2.5, A[2]); }
        else { f(0.27, 0.73, 35, 41, A[2]); f(0.27, 0.73, 41, 44, A[1]); const p = pt(0.6, 47); P.ellipse(c, p[0], p[1], 2, 2, '#f2d27a'); }
        break;
      }
      case 'poster': {
        const pal = [['#e0b04a', '#3a2f4a', '#d8573f'], ['#3fb8b0', '#2a2238', '#f07a8a'], ['#f2e3c0', '#c0453a', '#2f3e5a'], ['#7a5ac2', '#f2c05a', '#1f1a2a'], ['#e86a4a', '#f2e3c0', '#2a3a4a'], ['#5ab06a', '#1f2a2a', '#f2d06a']][d.v % 6];
        f(0.18, 0.82, 26, 58, pal[1]); f(0.22, 0.78, 28, 56, pal[0]);
        const p = pt(0.5, 46); P.ellipse(c, p[0], p[1], 5, 5, pal[2]); P.ellipse(c, p[0], p[1], 3, 3, pal[1]);
        f(0.28, 0.72, 31, 33, pal[1]); f(0.32, 0.6, 35, 36, pal[2]); f(0.3, 0.7, 52, 54, pal[2]);
        break;
      }
      case 'notice': {
        f(0.04, 0.96, 27, 55, '#6b4a2e'); f(0.07, 0.93, 28.5, 53.5, '#b58a5a');
        for (let q = 0; q < 7; q++) {
          const u = 0.1 + rr() * 0.62, z = 30 + rr() * 16, w = 0.14 + rr() * 0.08, hh = 5 + rr() * 4;
          const col = ['#f2ecd9', '#f0d77a', '#e9a5a0', '#a8c6d8', '#bcd69a'][(rr() * 5) | 0];
          f(u, u + w, z, z + hh, col); f(u, u + w, z, z + 1, sh(col, -0.15));
          for (let l = 2; l < hh - 1; l += 2) f(u + 0.03, u + w - 0.04, z + l, z + l + 0.6, '#8a7a6a');
          const p = pt(u + w / 2, z + hh - 1); PX(c, p[0], p[1], ['#c0392b', '#2e6da4', '#e0b030'][q % 3]);
        }
        break;
      }
      case 'alarm': {                     // a night alarm box: hazard-striped plate with a big red button
        f(0.2, 0.8, 30, 50, '#3a3d42'); f(0.22, 0.78, 31, 49, '#e2b23a');
        for (let q = 0; q < 6; q++) { const u = 0.22 + q * 0.1; f(u, u + 0.05, 31, 33, '#24262a'); f(u + 0.03, u + 0.08, 47, 49, '#24262a'); }
        f(0.28, 0.72, 33.5, 46.5, '#5d6168'); f(0.28, 0.72, 46, 46.5, '#8a8f96');
        const p = pt(0.5, 39.5); P.ellipse(c, p[0], p[1] + 1, 4.2, 3.6, '#2a1414'); P.ellipse(c, p[0], p[1], 4, 3.4, '#c8322c'); P.ellipse(c, p[0] - 1, p[1] - 1, 1.6, 1.2, '#f08a7a');
        f(0.3, 0.7, 51, 54, '#f2ecd9'); f(0.34, 0.66, 52, 53, '#c8322c');
        break;
      }
      case 'sconce': {
        f(0.46, 0.54, 40, 47, '#5a3d27'); f(0.38, 0.62, 47, 55, '#e8c486'); f(0.38, 0.62, 47, 48, '#fff1cc'); f(0.36, 0.64, 55, 56, '#b08a4a');
        break;
      }
      case 'clock': {
        const p = pt(0.5, 50); P.ellipse(c, p[0], p[1], 6, 6, '#4a3324'); P.ellipse(c, p[0], p[1], 5, 5, '#efe6d0');
        P.rect(c, p[0], p[1] - 4, 1, 4, '#2a2220'); P.rect(c, p[0], p[1], 3, 1, '#2a2220'); PX(c, p[0], p[1], '#a33');
        break;
      }
      case 'shelf': {
        f(0.12, 0.88, 40, 42, '#6b4630'); f(0.12, 0.88, 39, 40, '#4f3324');
        for (let q = 0; q < 6; q++) { const u = 0.16 + q * 0.07; f(u, u + 0.06, 42, 48 + (q % 3), ['#7a3b2e', '#3e5a6e', '#c9a04a', '#5f7a4a', '#8a5a7a', '#d9cdb0'][q]); }
        const p = pt(0.72, 42); P.ellipse(c, p[0], p[1] - 3, 4, 3, '#a8603f');
        for (let q = 0; q < 9; q++) { const u = 0.6 + rr() * 0.26; f(u, u + 1 / 24, 30 + rr() * 8, 44, LEAF[q % 4]); }
        P.ellipse(c, p[0], p[1] - 6, 6, 3, LEAF[1]); P.ellipse(c, p[0] - 1, p[1] - 7, 4, 2, LEAF[0]);
        break;
      }
      case 'neon': {
        const col = ['#ff7ab0', '#6fe6ff', '#ffc45a'][d.v % 3], hi = '#fff4f8';
        if (d.v % 3 === 0) {           // game pad
          f(0.2, 0.8, 38, 40, col); f(0.2, 0.8, 50, 52, col); f(0.18, 0.22, 40, 50, col); f(0.78, 0.82, 40, 50, col);
          f(0.3, 0.4, 44, 46, col); f(0.34, 0.36, 41, 49, col); const p = pt(0.66, 46); P.ellipse(c, p[0], p[1], 1.6, 1.6, col); P.ellipse(c, p[0] + 4, p[1] + 1, 1.6, 1.6, col);
        } else if (d.v % 3 === 1) {    // bolt / star
          f(0.45, 0.62, 52, 54, col); f(0.42, 0.48, 44, 53, col); f(0.42, 0.62, 43, 45, col); f(0.56, 0.62, 35, 44, col); f(0.42, 0.6, 34, 36, col);
        } else {                       // heart
          for (let q = 0; q < 8; q++) { f(0.5 - q * 0.04, 0.5 - q * 0.04 + 0.05, 36 + q * 2, 38 + q * 2, col); f(0.5 + q * 0.04 - 0.05, 0.5 + q * 0.04, 36 + q * 2, 38 + q * 2, col); }
          f(0.22, 0.36, 52, 54, col); f(0.64, 0.78, 52, 54, col); f(0.36, 0.64, 50, 52, col);
        }
        f(0.47, 0.49, 45, 46, hi);
        break;
      }
      case 'hooks': {
        f(0.06, 0.94, 46, 48, '#5a3b27');
        const coats = ['#6b4a3a', '#3e4f6b', '#7a3b35', '#5f6a4a'];
        for (let q = 0; q < 2; q++) { const u = 0.22 + q * 0.45, cc = coats[(d.v + q + Math.round(a0)) % 4]; f(u - 0.02, u + 0.02, 44, 47, '#c9a04a'); f(u - 0.1, u + 0.12, 22, 44, cc); f(u - 0.1, u + 0.12, 40, 44, sh(cc, 0.15)); f(u, u + 0.02, 24, 42, sh(cc, -0.3)); }
        break;
      }
      case 'hang': {
        const w0 = pt(0.5, 62), hp = isoF(ax === 'y' ? a0 + 0.5 : k + 0.28, ax === 'y' ? k + 0.28 : a0 + 0.5, 62);
        LINE(c, w0, hp, '#3a2a20'); P.rect(c, w0[0] - 1, w0[1] - 1, 2, 3, '#3a2a20');
        P.rect(c, hp[0], hp[1], 1, 7, '#6b5a4a');
        P.rect(c, hp[0] - 4, hp[1] + 7, 9, 5, POTS[d.v % 4]); P.rect(c, hp[0] + 2, hp[1] + 7, 3, 5, sh(POTS[d.v % 4], -0.2)); P.rect(c, hp[0] - 4, hp[1] + 7, 9, 1, sh(POTS[d.v % 4], 0.2));
        leafy(c, hp[0], hp[1] + 5, 7, 3, 14, d.v * 7 + Math.round(a0), false);
        for (let q = 0; q < 5; q++) { const x = hp[0] - 5 + q * 2.5, len = 8 + ((d.v * 5 + q * 7 + Math.round(a0)) % 13); for (let z = 0; z < len; z += 2) P.rect(c, x + ((z >> 2) & 1), hp[1] + 11 + z, 2, 2, LEAF[(q + (z >> 1)) % 4]); }
        break;
      }
      case 'ivy': {
        const r2 = SC.rng(7 + d.v * 13 + Math.round(a0 * 3) + Math.round(k * 7));
        for (let q = 0; q < 3; q++) {
          let u = 0.18 + q * 0.3 + (r2() - 0.5) * 0.1, z = 2;
          const top = 26 + r2() * 38;
          while (z < top) {
            f(u, u + 1 / 24, z, z + 2, '#3b4a2a');
            if (r2() < 0.75) { const p = pt(u + (r2() - 0.5) * 0.1, z + 1); P.ellipse(c, p[0], p[1], 1.6 + r2(), 1.2, LEAF[(r2() * 4) | 0]); }
            u = Math.max(0.04, Math.min(0.92, u + (r2() - 0.5) * 0.07)); z += 2;
          }
        }
        break;
      }
      case 'mirror': {
        const p = pt(0.5, 42); P.ellipse(c, p[0], p[1], 7, 13, '#b08a4a'); P.ellipse(c, p[0], p[1], 6, 12, '#a9b8bf'); P.ellipse(c, p[0] - 1, p[1] - 3, 3, 6, '#c6d2d6');
        break;
      }
      default: break;
    }
  }

  /* ================================================================== FLOOR (cached once) */
  const hx3 = (h) => { const n = parseInt(h.slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255]; };
  const PAL = (a) => a.map(hx3);
  const FL = {
    cafe: PAL(['#a87a4f', '#9e7047', '#b2845a', '#a37449', '#ad7d50']),
    lib: PAL(['#7a5236', '#704a30', '#83593a', '#6c4730']),
    tab: PAL(['#c29a6a', '#b88e60', '#caa375', '#b3895c']),
    hallA: hx3('#d8c6a3'), hallB: hx3('#b46b4b'), grout: hx3('#94806a'),
    arc: hx3('#463a4f'), arc2: hx3('#3f9a94'), arc3: hx3('#9a7a3e'),
    dorm: hx3('#7d695f'), staffA: hx3('#d6cdbc'), staffB: hx3('#6f6359'),
    wb: PAL(['#c6ad84', '#bea57c', '#ccb48c', '#b89f77']),
  };
  // rugs: x0,y0,x1,y1 (world), type, colours [field, border, accent, accent2]
  const RUGS = [
    [11.25, 9.35, 14.75, 12.75, 'oriental', ['#9c4a3a', '#4a2f3a', '#e0b46a', '#6e3a34']],
    [23.25, 9.35, 26.75, 12.75, 'oriental', ['#3f6466', '#2b3a3e', '#d9b06a', '#2f4f52']],
    [12.2, 3.2, 23.8, 3.95, 'runner', ['#7a4a3a', '#4a2f2a', '#d0a060', '#5e3a30']],
    [1.35, 3.35, 9.65, 7.65, 'oriental', ['#7a2f32', '#2f3a52', '#d6ad62', '#5a2a2e']],
    [3.3, 1.25, 6.7, 2.75, 'round', ['#5f6a4a', '#3d4a32', '#c9a45a', '#7a8a5a']],
    [7.4, 10.4, 9.95, 12.95, 'round', ['#8a5a3a', '#5a3524', '#d6b06a', '#a06a42']],
    [0.4, 4.3, 1.9, 8.7, 'stripe', ['#b98a52', '#6a4a30', '#e2c890', '#8a3a2e']],
    [30.2, 2.2, 39.6, 5.45, 'oriental', ['#6a5a74', '#3e3446', '#c9a46a', '#54485e']],
    [30.2, 9.3, 39.6, 12.7, 'oriental', ['#7a5a5a', '#46323a', '#d0aa70', '#5e4248']],
    [0.6, 15.3, 39.4, 16.7, 'runner', ['#8a3e34', '#3e2a2a', '#d9a85a', '#6a2e2a']],
    [13.3, 18.6, 16.7, 27.4, 'runner', ['#3f5a6e', '#2a2f3e', '#d6ad62', '#2f4658']],
    [14.05, 27.75, 15.95, 28.95, 'mat', ['#9a7a4a', '#5a4330', '#c9a45a', '#7a5e3a']],
    [1.3, 20.35, 9.7, 23.65, 'oriental', ['#5a6a3e', '#33402a', '#d6ad62', '#46542e']],
    [1.3, 24.75, 9.7, 27.25, 'oriental', ['#8a4a30', '#4a2a22', '#e0b46a', '#6e3a28']],
    [23.3, 20.3, 27.7, 23.7, 'round', ['#3f8a86', '#24403e', '#e0b04a', '#2f6a66']],
    [21.6, 25.4, 28.4, 27.6, 'runner', ['#6a3a5a', '#2a2030', '#e0b04a', '#3fb8b0']],
    [19.2, 25.3, 21.0, 28.8, 'stripe', ['#5a4a8a', '#2a2240', '#3fb8b0', '#e08a5a']],
  ].map((r) => ({ x0: r[0], y0: r[1], x1: r[2], y1: r[3], t: r[4], c: r[5].map(hx3) }));

  function rugColor(r, x, y) {
    const out = (x < r.x0 || x >= r.x1 || y < r.y0 || y >= r.y1);
    const long = (r.x1 - r.x0) >= (r.y1 - r.y0);
    if (out) {   // fringe on the short ends
      if (r.t !== 'oriental' && r.t !== 'runner') return null;
      const a = long ? x : y, b = long ? y : x, a0 = long ? r.x0 : r.y0, a1 = long ? r.x1 : r.y1, b0 = long ? r.y0 : r.x0, b1 = long ? r.y1 : r.x1;
      if (b < b0 + 0.05 || b > b1 - 0.05) return null;
      if ((a < a0 && a > a0 - 0.08) || (a >= a1 && a < a1 + 0.08)) return (Math.floor(b * 24) & 1) ? [hx3('#e6dcc4'), 1] : null;
      return null;
    }
    const C = r.c, n = 1 + (hash(Math.floor(x * 48), Math.floor(y * 48)) - 0.5) * 0.07;
    const e = Math.min(x - r.x0, r.x1 - x, y - r.y0, r.y1 - y);
    const cx = (r.x0 + r.x1) / 2, cy = (r.y0 + r.y1) / 2, hw = (r.x1 - r.x0) / 2, hh = (r.y1 - r.y0) / 2;
    if (r.t === 'round') {
      const d = Math.hypot((x - cx) / hw, (y - cy) / hh);
      if (d > 1) return null;
      if (d > 0.9) return [C[1], n]; if (d > 0.84) return [C[2], n]; if (d > 0.6) return [C[0], n];
      if (d > 0.54) return [C[3], n]; if (d > 0.25) return [C[0], n * 0.96]; return [C[2], n];
    }
    if (r.t === 'mat') { if (e < 0.08) return [C[1], n]; return [C[0], n * ((Math.floor(y * 24 + x * 24) & 1) ? 1 : 0.92)]; }
    if (r.t === 'stripe') { const a = long ? y - r.y0 : x - r.x0; if (e < 0.07) return [C[1], n]; const s = Math.floor(a * 6) % 4; return [[C[0], C[2], C[0], C[3]][s], n]; }
    if (e < 0.09) return [C[1], n * ((Math.floor((x + y) * 12) & 1) ? 1 : 0.9)];
    if (e < 0.13) return [C[2], n];
    if (e < 0.2) return [C[3], n];
    if (e < 0.235) return [C[2], n];
    if (r.t === 'runner') {
      const a = long ? x : y, b = long ? (y - cy) / hh : (x - cx) / hw;
      const m = Math.abs(((a * 1.5) % 1 + 1) % 1 - 0.5) * 2 + Math.abs(b) * 1.2;
      if (m < 0.35) return [C[2], n]; if (m < 0.55) return [C[3], n]; return [C[0], n];
    }
    const m = Math.abs(x - cx) / hw + Math.abs(y - cy) / hh;
    if (m < 0.18) return [C[2], n]; if (m < 0.3) return [C[3], n]; if (m < 0.36) return [C[2], n];
    const lat = Math.abs((((x + y) * 2.5) % 1 + 1) % 1 - 0.5) < 0.05 || Math.abs((((x - y) * 2.5) % 1 + 1) % 1 - 0.5) < 0.05;
    return [lat ? C[3] : C[0], n];
  }
  function planks(x, y, pal, pw, L, alongY) {
    const a = alongY ? y : x, b = alongY ? x : y;
    const bp = b / pw, p = Math.floor(bp), fb = bp - p;
    const sa = a / L + hash(p, 17), seg = Math.floor(sa), fa = (sa - seg) * L;
    const col = pal[(hash(p * 31 + 7, seg) * pal.length) | 0];
    let k = 1 + (hash(p * 131 + seg, Math.floor(a * 24)) - 0.5) * 0.05;
    if (hash(p * 53 + seg * 7, Math.floor(a * 5)) > 0.8 && Math.abs(fb - 0.55) < 0.16) k *= 0.94;
    const e = (1 / 24) / pw;
    if (fb < e) k *= 0.72; else if (fb < 2 * e) k *= 1.05;
    if (fa < 0.035) k *= 0.78;
    return [col, k];
  }
  /* ---- garden + outdoors (dusk palette) */
  const GR = PAL(['#557245', '#5c7a4a', '#4f6a40', '#62804e']), LAWN = PAL(['#3f5a3a', '#44603e', '#3a5436', '#4a6741']);
  const PAVE = PAL(['#a59a88', '#9a8f7e', '#b0a594', '#958a7a']), SIDE = PAL(['#8e8b86', '#85827d', '#97948e', '#7f7c78']);
  const JOINT = hx3('#625a50'), SOIL = hx3('#4a3626'), STONE2 = hx3('#b4ab9a'), STEPC = hx3('#b8ad9a');
  const ASPH = hx3('#3b3e46'), CURB = hx3('#aaa59c'), LINE_Y = hx3('#d8c27a'), ZEBRA = hx3('#d9d6cc'), GRATE = hx3('#5a5650');
  const BGC = '#141a1b', BG = hx3(BGC), M = 10;                 // night background + outdoor margin (tiles)
  const STEPS = [[33.6, 23.5], [34.6, 24.3], [35.6, 24.8], [35.9, 25.9], [35.6, 27.0], [35.9, 28.0]];
  const TREES_S = [[2.5, 30.9], [9.5, 30.9], [22.5, 30.9], [29.5, 30.9], [36.5, 30.9]];
  function grassAt(x, y, pal) {
    const h1 = hash(Math.floor(x * 24) + 7, Math.floor(y * 24) + 3), h2 = hash(Math.floor(x * 3) + 17, Math.floor(y * 3) + 5);
    if (h1 > 0.988) return [hx3(['#e8d36a', '#e89ab0', '#f2efe2', '#b8a0e8'][(h2 * 4) | 0]), 0.95];
    let k = 0.9 + h1 * 0.13 + (h2 - 0.5) * 0.07; if (h1 < 0.07) k *= 0.84;
    return [pal[(hash(Math.floor(x * 6) + 91, Math.floor(y * 6) + 7) * pal.length) | 0], k];
  }
  function paver(x, y, s, pal) {
    const u = x / s, v = y / s, ti = Math.floor(u), tj = Math.floor(v), fu = (u - ti) * s, fv = (v - tj) * s;
    if (fu < 1 / 24 || fv < 1 / 24) return [JOINT, 1];
    return [pal[(hash(ti * 5 + 1, tj * 3 + 2) * pal.length) | 0], 0.94 + hash(Math.floor(x * 30), Math.floor(y * 30)) * 0.08 + (fu < 2 / 24 || fv < 2 / 24 ? 0.05 : 0)];
  }
  function gardenFloor(x, y) {
    if (y < 22.6) return paver(x, y, 0.5, PAVE);
    for (const [sx, sy] of STEPS) { const d = Math.hypot(x - sx, (y - sy) * 1.25); if (d < 0.34) return [STONE2, d > 0.28 ? 0.8 : 0.95 + hash(Math.floor(x * 30), Math.floor(y * 30)) * 0.07]; }
    const g = grassAt(x, y, GR);
    if (y > 28.55 || x > 39.55) g[1] *= 0.8;                     // under the hedge
    return g;
  }
  function outdoor(x, y) {
    const dx = x < 0 ? -x : x > W ? x - W : 0, dy = y < 0 ? -y : y > H ? y - H : 0, dist = Math.max(dx, dy);
    let r;
    if (y >= H) {                                   // front: sidewalk, curb, street, far side
      const t = y - H;
      if (t < 2.75) {
        if (x >= ENTRANCE[0] && x < ENTRANCE[1] && t < OT + 0.25) r = [STEPC, t < OT ? 1 : 0.86];
        else {
          for (const [tx, ty] of TREES_S) { const ax = Math.abs(x - tx), ay = Math.abs(y - ty); if (ax < 0.42 && ay < 0.42) { r = (ax > 0.36 || ay > 0.36) ? [GRATE, 1] : [SOIL, 0.8 + hash(Math.floor(x * 24), Math.floor(y * 24)) * 0.3]; break; } }
          if (!r) r = paver(x, y, 1, SIDE);
          if (t < 0.55 && x > -0.4 && x < W + 0.4) r = [r[0], r[1] * (0.74 + t * 0.47)];   // contact shadow at the facade
        }
      } else if (t < 3.0) r = [CURB, t < 2.8 ? 1.12 : 0.95];
      else if (t < 3.12) r = [ASPH, 0.7];
      else if (t < 7.0) {
        const n = 0.9 + hash(Math.floor(x * 24), Math.floor(y * 24)) * 0.14;
        if (Math.abs(t - 5.06) < 0.06 && ((x * 0.5) % 1 + 1) % 1 < 0.55) r = [LINE_Y, 0.95];
        else if (x > 13.6 && x < 16.4 && t > 3.35 && t < 6.75 && ((x * 2.4) % 1 + 1) % 1 < 0.5) r = [ZEBRA, n * 0.92];
        else r = [ASPH, n];
      } else if (t < 7.25) r = [CURB, 1];
      else if (t < 9.0) r = paver(x, y, 1, SIDE);
      else r = grassAt(x, y, LAWN);
    } else if (x >= W) {                            // east: lawn with a footpath
      const t = x - W;
      r = (t > 2.0 && t < 3.4) ? paver(x, y, 0.7, SIDE) : grassAt(x, y, LAWN);
      if (t < 0.55 && y > -0.4) r = [r[0], r[1] * (0.74 + t * 0.47)];
    } else r = grassAt(x, y, LAWN);                 // back lawns (north / west)
    const fade = dist < 6.5 ? 1 : Math.max(0, 1 - (dist - 6.5) / (M - 6.5));
    return [r[0], r[1], fade * fade * (3 - 2 * fade)];
  }
  function baseFloor(z, x, y) {
    switch (z) {
      case ZG: return gardenFloor(x, y);
      case ZC: return planks(x, y, FL.cafe, 0.25, 1.6, false);
      case ZL: return planks(x, y, FL.lib, 0.2, 1.3, true);
      case ZT: return planks(x, y, FL.tab, 0.25, 1.4, true);
      case ZW: return planks(x, y, FL.wb, 0.25, 1.5, false);
      case ZD: return [FL.dorm, 1 + (hash(Math.floor(x * 40), Math.floor(y * 40)) - 0.5) * 0.08 + (((Math.floor(x * 8) + Math.floor(y * 8)) & 1) ? 0.015 : -0.015)];
      case ZA: {
        const u = ((x * 2) % 1 + 1) % 1, v = ((y * 2) % 1 + 1) % 1, d = Math.abs(u - 0.5) + Math.abs(v - 0.5);
        const n = 1 + (hash(Math.floor(x * 40), Math.floor(y * 40)) - 0.5) * 0.1;
        if (d < 0.09) return [FL.arc2, n]; if (Math.abs(d - 0.36) < 0.03) return [FL.arc3, n * 0.8]; return [FL.arc, n];
      }
      default: {
        const s = 0.5, u = x / s, v = y / s, ti = Math.floor(u), tj = Math.floor(v), fu = (u - ti) * s, fv = (v - tj) * s;
        if (fu < 0.035 || fv < 0.035) return [FL.grout, 1];
        return [((ti + tj) & 1) ? FL.hallA : FL.hallB, 1 + (hash(ti * 7 + 3, tj) - 0.5) * 0.07 + (fu < 0.07 || fv < 0.07 ? 0.05 : 0)];
      }
    }
  }
  const SHADOW = { chair: 0.25, stool: 0.27, armchair: 0.08, sofa: 0.06, beanbag: 0.12, ctable: 0.12, ptable: 0.12, coffee: 0.1, plant: 0.25, plantTall: 0.18, lampFloor: 0.3, globe: 0.25, coatrack: 0.3, umbrella: 0.3, sidetable: 0.2, nightstand: 0.15, tree: 0.38, glamp: 0.36, birdbath: 0.26, planter: 0.03 };
  const OT = 0.35;                                  // outer wall thickness (outside the map)
  const FX0 = -(H + 2 * M) * 24 - 8, FY0 = -2 * M * 12 - 4, FWID = (W + H + 4 * M) * 24 + 16, FHEI = (W + H + 4 * M) * 12 + 10;
  let floorCv = null;
  function buildFloor() {
    buildRefl();
    const cv = document.createElement('canvas'); cv.width = FWID; cv.height = FHEI;
    const c = cv.getContext('2d'), img = c.createImageData(FWID, FHEI), D = img.data;
    const rugAt = new Array(GW * GH).fill(null).map(() => []);
    for (const r of RUGS) for (let j = Math.max(0, Math.floor(r.y0 - 0.1)); j <= Math.min(H - 1, Math.floor(r.y1 + 0.1)); j++) for (let i = Math.max(0, Math.floor(r.x0 - 0.1)); i <= Math.min(W - 1, Math.floor(r.x1 + 0.1)); i++) rugAt[idx(i, j)].push(r);
    for (let py = 0; py < FHEI; py++) for (let px = 0; px < FWID; px++) {
      const a = (px + FX0 + 0.5) / 24, b = (py + FY0 + 0.5) / 12, x = (a + b) / 2, y = (b - a) / 2;
      if (x < -M || y < -M || x >= W + M || y >= H + M) continue;
      if (x < 0 || y < 0 || x >= W || y >= H) {
        const r = outdoor(x, y), f = r[2], o = (py * FWID + px) * 4;
        wetPx(r[0], r[1], x, y, px + FX0 + 0.5, py + FY0 + 0.5);
        D[o] = BG[0] + (Math.min(255, WETC[0]) - BG[0]) * f; D[o + 1] = BG[1] + (Math.min(255, WETC[1]) - BG[1]) * f;
        D[o + 2] = BG[2] + (Math.min(255, WETC[2]) - BG[2]) * f; D[o + 3] = 255;
        continue;
      }
      const i = x | 0, j = y | 0, t = idx(i, j), fx = x - i, fy = y - j;
      let z = zone[t], dark = 1;
      if (kind[t] === K_WALL) {   // floor strips beside a wall body: neighbour room's floor, shaded
        const row = isWallT(i - 1, j) || isWallT(i + 1, j) || i === 0 || i === W - 1;
        const nz = row ? (fy < 0.5 ? (inb(i, j - 1) ? zone[idx(i, j - 1)] : 0) : (inb(i, j + 1) ? zone[idx(i, j + 1)] : 0))
          : (fx < 0.5 ? (inb(i - 1, j) ? zone[idx(i - 1, j)] : 0) : (inb(i + 1, j) ? zone[idx(i + 1, j)] : 0));
        z = nz || ZH; const dd = row ? Math.abs(fy - 0.5) - 0.2 : Math.abs(fx - 0.5) - 0.2;
        dark = 0.62 + Math.max(0, dd) * 0.9;
      }
      let col, k;
      if (kind[t] === K_STAFF) { const u = Math.floor(x * 4), v = Math.floor(y * 4); col = ((u + v) & 1) ? FL.staffA : FL.staffB; k = 1 + (hash(u, v) - 0.5) * 0.06; }
      else { const r = baseFloor(z, x, y); col = r[0]; k = r[1]; }
      if (kind[t] === K_DOOR) {   // threshold strip under the doorway
        const row = isWallT(i - 1, j) || isWallT(i + 1, j) || isDoorT(i - 1, j) || isDoorT(i + 1, j);
        const q = row ? fy : fx; if (q > 0.3 && q < 0.7) { col = hx3('#8a6040'); k = (q < 0.34 || q > 0.66) ? 0.7 : 1 + (hash(Math.floor(x * 30), Math.floor(y * 30)) - 0.5) * 0.08; }
      }
      for (const r of rugAt[t]) { const rc = rugColor(r, x, y); if (rc) { col = rc[0]; k = rc[1]; } }
      k *= dark;
      if (y < 0.18) k *= 0.7 + y * 1.6; if (x < 0.18) k *= 0.7 + x * 1.6;
      const ob = occ[t];
      if (ob) { const ins = SHADOW[ob.t] != null ? SHADOW[ob.t] : 0.04; if (x > ob.i + ins && x < ob.i + ob.w - ins && y > ob.j + ins && y < ob.j + ob.h - ins) k *= 0.74; }
      const o = (py * FWID + px) * 4;
      if (z === ZG && kind[t] !== K_WALL && kind[t] !== K_DOOR) { wetPx(col, k, x, y, px + FX0 + 0.5, py + FY0 + 0.5); col = WETC; k = 1; }
      D[o] = Math.min(255, col[0] * k); D[o + 1] = Math.min(255, col[1] * k); D[o + 2] = Math.min(255, col[2] * k); D[o + 3] = 255;
    }
    c.putImageData(img, 0, 0);
    // soft canopy shadows for trees, lamp posts and other outdoor props
    c.save(); c.translate(-FX0, -FY0);
    for (const o of OUTS_PROPS) if (o.shadow) { const p = isoF(o.x + 0.5, o.y + 0.5, 0); P.ellipse(c, p[0] + o.shadow[2], p[1] + o.shadow[3], o.shadow[0], o.shadow[1], 'rgba(8,12,10,0.22)'); }
    for (const o of OB) if (o.t === 'tree') { const p = isoF(o.i + 0.5, o.j + 0.5, 0); P.ellipse(c, p[0] + 6, p[1] + 3, 30, 14, 'rgba(8,12,10,0.2)'); }
    c.restore();
    floorCv = cv;
  }

  /* ================================================================== WALLS */
  function mkCv(x0, y0, x1, y1) {
    const cv = document.createElement('canvas'); cv.width = Math.ceil(x1 - x0); cv.height = Math.ceil(y1 - y0);
    const c = cv.getContext('2d'); c.imageSmoothingEnabled = false; c.translate(-Math.floor(x0), -Math.floor(y0));
    return { cv, c, x0: Math.floor(x0), y0: Math.floor(y0) };
  }
  function blitPart(ctx, o, view) {
    if (!view) { ctx.drawImage(o.cv, o.x0, o.y0); return; }
    const sx = Math.max(0, Math.floor(view.x0) - o.x0), sy = Math.max(0, Math.floor(view.y0) - o.y0);
    const ex = Math.min(o.cv.width, Math.ceil(view.x1) - o.x0), ey = Math.min(o.cv.height, Math.ceil(view.y1) - o.y0);
    if (ex > sx && ey > sy) ctx.drawImage(o.cv, sx, sy, ex - sx, ey - sy, o.x0 + sx, o.y0 + sy, ex - sx, ey - sy);
  }
  // outer back-wall features: [ax, a0, a1, kind, opts]
  const OUTER = [
    ['y', 3.2, 6.8, 'win', { z0: 18, z1: 62 }],
    ['y', 12.7, 19.3, 'menu'],
    ['y', 21.75, 26.9, 'win', { z0: 32, z1: 64 }],
    ['y', 28.4, 30.6, 'win', { z0: 30, z1: 62, curtain: '#9a6a62' }],
    ['y', 32.4, 34.6, 'win', { z0: 30, z1: 62, curtain: '#7a866a', moon: true }],
    ['y', 36.4, 38.6, 'win', { z0: 30, z1: 62, curtain: '#6f7a92' }],
    ['x', 5.2, 8.8, 'win', { z0: 18, z1: 62 }],
    ['x', 14.6, 17.4, 'win', { z0: 22, z1: 62 }],
    ['x', 20.3, 22.9, 'win', { z0: 22, z1: 62 }],
    ['x', 25.1, 27.7, 'win', { z0: 22, z1: 62 }],
  ];
  const OUTER_DECO = [['y', 11, 'shelf', 1], ['y', 20, 'sconce', 0], ['y', 21.05, 'hang', 1], ['y', 26.2, 'hang', 2], ['y', 4.4, 'hang', 1],
    ['y', 31, 'frame', 4], ['y', 35, 'frame', 0],
    ['x', 4.1, 'sconce', 0], ['x', 9.0, 'hang', 3], ['x', 19.2, 'hang', 3], ['x', 23.4, 'frame', 3], ['x', 28.0, 'sconce', 0]];
  function menuBoard(c, a0, a1) {
    const f = (u, v, za, zb, col) => F(c, 'y', 0, u, v, za, zb, col);
    f(a0 - 0.08, a1 + 0.08, 35, 66, '#5a3b27'); f(a0, a1, 37, 64, '#2f3430'); f(a0, a1, 63, 64, '#3a403b');
    const rr = SC.rng(77), cols = ['#efe8d6', '#efe8d6', '#e8c46a', '#e89a8a', '#a8d0c0'];
    const cw = (a1 - a0) / 3;
    for (let k = 0; k < 3; k++) {
      const u0 = a0 + k * cw + 0.15;
      f(u0, u0 + cw * 0.55, 58, 60, cols[2 + k]);
      for (let l = 0; l < 6; l++) { const z = 53 - l * 3.2, w = cw * (0.35 + rr() * 0.35); f(u0, u0 + w, z, z + 1, cols[l & 1]); f(u0 + cw * 0.72, u0 + cw * 0.8, z, z + 1, cols[2]); }
      if (k < 2) f(a0 + (k + 1) * cw - 1 / 48, a0 + (k + 1) * cw + 1 / 48, 39, 61, '#59605a');
    }
    const p = isoF(a0 + 0.35, 0, 42); P.rect(c, p[0], p[1] - 3, 5, 4, '#efe8d6'); P.rect(c, p[0] + 5, p[1] - 2, 1, 2, '#efe8d6');
    const q = isoF(a1 - 0.4, 0, 42); P.rect(c, q[0] - 2, q[1] - 4, 2, 5, '#e8c46a'); P.rect(c, q[0] + 1, q[1] - 6, 2, 7, '#e89a8a');
  }
  let northW = null, westW = null;
  function buildOuter() {
    // north wall: x -OT..W, y -OT..0 ; west wall: x -OT..0, y 0..H  (back walls, never cut)
    northW = mkCv(-OT * 24 - 4, -Z.wall - OT * 24 - 6, (W + OT) * 24 + 4, W * 12 + 4);
    let c = northW.c;
    B(c, -OT, -OT, W + OT, OT, Z.wall, 0, CAP, { top: CAP, left: CAP, right: EXT });
    for (let i = 0; i < W; i++) {
      const z = zone[idx(i, 0)];
      if (z) dress(c, 'y', 0, i, i + 1, Z.wall, WS[z]);
      else { dress(c, 'y', 0, i, i + 0.5, Z.wall, zoneStyle(i - 1, 0, ZH)); dress(c, 'y', 0, i + 0.5, i + 1, Z.wall, zoneStyle(i + 1, 0, ZH)); }
    }
    westW = mkCv(-(H + OT) * 24 - 4, -Z.wall - OT * 12 - 6, 4, H * 12 + 4);
    const cw = westW.c;
    B(cw, -OT, 0, OT, H, Z.wall, 0, CAP, { top: CAP, left: EXT, right: CAP });
    for (let j = 0; j < H; j++) {
      const z = zone[idx(0, j)];
      if (z) dress(cw, 'x', 0, j, j + 1, Z.wall, WS[z], -0.1);
      else { dress(cw, 'x', 0, j, j + 0.5, Z.wall, zoneStyle(0, j - 1, ZH), -0.1); dress(cw, 'x', 0, j + 0.5, j + 1, Z.wall, zoneStyle(0, j + 1, ZH), -0.1); }
    }
    for (const [ax, a0, a1, k, o] of OUTER) {
      const cc = ax === 'y' ? c : cw;
      if (k === 'win') windowArt(cc, ax, 0, a0, a1, o.z0, o.z1, o); else if (k === 'menu') menuBoard(cc, a0, a1);
    }
    for (const [ax, a, k, v] of OUTER_DECO) paintDeco(ax === 'y' ? c : cw, ax, 0, a, { k, v });
    LINE(c, isoF(0, 0, Z.wall), isoF(W, 0, Z.wall), CAPE); LINE(cw, isoF(0, 0, Z.wall), isoF(0, H, Z.wall), CAPE);
  }

  /* front (south / east) outer walls: one segment per tile. Seen from outside they are a brick facade with
     lit windows; they drop to a low stub only while you are inside the room right behind them.
     The garden edge is a low hedge instead. */
  const WIN_S = { 2: 'w', 5: 'w', 8: 'w', 12: 'w', 17: 'w', 20: 'n', 23: 'n', 26: 'n', 29: 'n' };
  const WIN_E = { 2: 'd', 6: 'd', 10: 'd', 15: 'w', 16: 'w' };
  const GLOW = { w: ['#f8dd9c', '#eaa95c'], n: ['#e9a6e6', '#7d6ae2'], d: ['#dcae7c', '#a8704a'] };
  const CURT = { d: '#7a5a6a' };
  function extWindow(c, ax, k, a0, a1, z0, z1, g, dark, curtain, box) {
    const S = (col) => dark ? sh(col, dark) : col, f = (u, v, za, zb, col) => F(c, ax, k, u, v, za, zb, col);
    f(a0 - 0.06, a1 + 0.06, z1, z1 + 4, S('#b9a88c')); f(a0 - 0.06, a1 + 0.06, z1 + 3, z1 + 4, S('#d8cab0'));
    f(a0, a1, z0, z1, S('#3a2a22'));
    f(a0 + 0.05, a1 - 0.05, z0 + 2, z1 - 2, g[1]); f(a0 + 0.05, a1 - 0.05, z0 + Math.round((z1 - z0) * 0.45), z1 - 2, g[0]);
    f(a0 + 0.05, a1 - 0.05, z0 + 2, z0 + 6, sh(g[1], -0.35));                        // furniture silhouettes inside
    if (curtain) { f(a0 + 0.05, a0 + 0.17, z0 + 2, z1 - 2, curtain); f(a1 - 0.17, a1 - 0.05, z0 + 2, z1 - 2, curtain); f(a0 + 0.05, a1 - 0.05, z1 - 5, z1 - 2, sh(curtain, -0.2)); }
    const m = (a0 + a1) / 2, mz = z0 + Math.round((z1 - z0) * 0.62);
    f(m - 1 / 48, m + 1 / 48, z0 + 2, z1 - 2, S('#3a2a22')); f(a0 + 0.05, a1 - 0.05, mz, mz + 1, S('#3a2a22'));
    f(a0 + 0.1, a0 + 0.16, mz + 3, z1 - 4, 'rgba(255,255,255,0.22)');
    f(a0 - 0.09, a1 + 0.09, z0 - 3, z0, S('#c9b89a')); f(a0 - 0.09, a1 + 0.09, z0 - 1, z0, S('#e2d6be'));
    if (SEASON === 'winter') { f(a0 - 0.09, a1 + 0.09, z0, z0 + 2, SN.mid); f(a0 - 0.08, a1 + 0.08, z0 + 1, z0 + 2, SN.top); f(a0 - 0.06, a1 + 0.06, z1 + 4, z1 + 6, SN.top); }
    if (box) {                                                                         // flower box under the sill
      if (ax === 'y') B(c, a0 - 0.04, k, a1 - a0 + 0.08, 0.16, 6, z0 - 10, '#6b4630', { top: '#4a3226' });
      else B(c, k, a0 - 0.04, 0.16, a1 - a0 + 0.08, 6, z0 - 10, '#6b4630', { top: '#4a3226' });
      const rr = SC.rng(Math.round(a0 * 31 + k * 7));
      for (let q = 0; q < 9; q++) { const u = a0 + 0.02 + rr() * (a1 - a0 - 0.04), qq = ax === 'y' ? isoF(u, k + 0.08, z0 - 4) : isoF(k + 0.08, u, z0 - 4); P.ellipse(c, qq[0], qq[1] - 1, 2, 1.6, LEAF[(q % 3) + 1]); if (q % 2) PX(c, qq[0] + (q % 3) - 1, qq[1] - 2, ['#f2d06a', '#e87a9a', '#f4efe4', '#c86a4a'][q % 4]); }
      if (SEASON === 'winter') for (let q = 0; q < 6; q++) { const u = a0 + 0.05 + q * (a1 - a0 - 0.1) / 5, qq = ax === 'y' ? isoF(u, k + 0.08, z0 - 3) : isoF(k + 0.08, u, z0 - 3); P.ellipse(c, qq[0], qq[1] - 1, 2.6, 1.3, SN.top); }
    }
  }
  function hedgeBox(c, x0, y0, x1, y1, seed) {
    const hh = 18;
    B(c, x0, y0, x1 - x0, y1 - y0, hh, 0, '#3f5f34', { top: '#4c6e3e', left: '#3a5730', right: '#2f4a28' });
    const rr = SC.rng(seed);
    for (let q = 0; q < 30; q++) { const p = isoF(x0 + rr() * (x1 - x0), y0 + rr() * (y1 - y0), hh); P.ellipse(c, p[0], p[1], 2.4, 1.5, LEAF[[0, 4, 1, 0][(rr() * 4) | 0]]); }
    for (let q = 0; q < 26; q++) { const p = isoF(x0 + rr() * (x1 - x0), y1, 2 + rr() * (hh - 4)); P.ellipse(c, p[0], p[1], 2, 1.5, LEAF[1 + ((rr() * 3) | 0)]); }
    for (let q = 0; q < 18; q++) { const p = isoF(x1, y0 + rr() * (y1 - y0), 2 + rr() * (hh - 4)); P.ellipse(c, p[0], p[1], 2, 1.5, LEAF[2 + ((rr() * 2) | 0)]); }
    if (SEASON === 'winter') hedgeSnow(c, x0, y0, x1, y1, hh, seed);
    else for (let q = 0; q < 5; q++) { const p = isoF(x0 + rr() * (x1 - x0), y1, 4 + rr() * 10); PX(c, p[0], p[1], ['#f2efe2', '#e8d36a', '#e89ab0'][q % 3]); }
  }
  function outerSprite(sg, cut) {
    const wide = sg.k === 'door' || sg.x1 > 1.2;
    return P.sprite('O|' + sg.side + sg.n + '|' + sg.k + '|' + (cut ? 1 : 0) + '|' + SEASON, wide ? 112 : 72, 150, 40, 110, (c) => {
      const h = cut ? Z.wallCut : Z.wall, S = sg.side === 'S';
      if (sg.k === 'hedge') { if (S) hedgeBox(c, sg.x0, 0, sg.x1, 0.5, 71 + sg.n); else hedgeBox(c, 0, sg.y0, 0.5, 1, 171 + sg.n); return; }
      const cap = { top: CAP, left: sh(BRICK, -0.08), right: sh(BRICK, -0.28) };
      if (sg.k === 'door') {
        for (const [u0, u1] of [[0, 0.16], [1.84, 2]]) { B(c, u0, 0, u1 - u0, OT, h, 0, CAP, cap); brickFace(c, 'y', OT, u0, u1, h, 0, 14); }
        if (cut) return;
        B(c, 0.16, 0, 1.68, OT, h - 50, 50, CAP, cap); brickFace(c, 'y', OT, 0.16, 1.84, h - 50, 0, 15, 50);
        F(c, 'y', OT, 0.16, 0.22, 0, 50, '#4a3122'); F(c, 'y', OT, 1.78, 1.84, 0, 50, '#4a3122'); F(c, 'y', OT, 0.16, 1.84, 47, 50, '#4a3122');
        F(c, 'y', OT, 0.4, 1.6, 61, 70, '#2f3430'); F(c, 'y', OT, 0.4, 1.6, 61, 62, '#c9a04a'); F(c, 'y', OT, 0.4, 1.6, 69, 70, '#c9a04a');
        for (let q = 0; q < 4; q++) { F(c, 'y', OT, 0.5 + q * 0.07, 0.55 + q * 0.07, 64, 67, '#efe6d0'); F(c, 'y', OT, 1.22 + q * 0.07, 1.27 + q * 0.07, 64, 67, '#efe6d0'); }
        const ic = isoF(1, OT, 66); P.rect(c, ic[0] - 3, ic[1] - 2, 5, 4, '#e8c46a'); P.rect(c, ic[0] + 2, ic[1] - 1, 1, 2, '#e8c46a'); P.rect(c, ic[0] - 2, ic[1] - 5, 1, 2, '#f4efe4'); P.rect(c, ic[0], ic[1] - 6, 1, 2, '#f4efe4');
        for (const u of [-0.22, 2.06]) { const q = isoF(u + 0.08, OT + 0.04, 36); P.rect(c, q[0] - 1, q[1] - 2, 3, 8, '#3a2a20'); P.rect(c, q[0] - 2, q[1] + 6, 5, 6, '#f2c97a'); P.rect(c, q[0] - 2, q[1] + 6, 5, 1, '#fff2cc'); P.rect(c, q[0] - 2, q[1] + 12, 5, 1, '#3a2a20'); }
        const AW = [OT + 0.72, 50, 60];                                       // awning: depth, low z, high z
        for (let u = -0.12, n = 0; u < 2.1; u += 0.2, n++) {
          const v = Math.min(2.12, u + 0.2), col = n & 1 ? '#b8573f' : '#efe2c6';
          P.poly(c, [isoF(u, OT, AW[2]), isoF(v, OT, AW[2]), isoF(v, AW[0], AW[1]), isoF(u, AW[0], AW[1])], col);
          F(c, 'y', AW[0], u, v, AW[1] - 5, AW[1], sh(col, -0.12));
          const m = isoF((u + v) / 2, AW[0], AW[1] - 6); P.rect(c, m[0] - 2, m[1], 4, 1, sh(col, -0.12));
        }
        LINE(c, isoF(-0.12, AW[0], AW[1] - 5), isoF(2.12, AW[0], AW[1] - 5), 'rgba(40,24,18,0.5)');
        if (SEASON === 'winter') doorWinter(c, h);
        return;
      }
      if (S) {
        B(c, sg.x0, 0, sg.x1 - sg.x0, OT, h, 0, CAP, cap); brickFace(c, 'y', OT, sg.x0, sg.x1, h, 0, sg.n);
        if (!cut) LINE(c, isoF(sg.x0, OT, h), isoF(sg.x1, OT, h), CAPE);
        if (!cut && sg.k === 'win') extWindow(c, 'y', OT, 0.22, 0.78, 22, 54, GLOW[sg.g], 0, CURT[sg.g], sg.g === 'w');
        if (!cut && SEASON === 'winter') snowCap(c, sg.x0, 0, sg.x1, OT, h, sg.n, 'S');
      } else {
        B(c, 0, sg.y0, OT, 1 - sg.y0, h, 0, CAP, { top: CAP, left: sh(BRICK, -0.2), right: sh(BRICK, -0.16) }); brickFace(c, 'x', OT, sg.y0, 1, h, XD, sg.n + 100);
        if (!cut) LINE(c, isoF(OT, sg.y0, h), isoF(OT, 1, h), CAPE);
        if (!cut && sg.k === 'win') extWindow(c, 'x', OT, 0.22, 0.78, 22, 54, GLOW[sg.g], XD, CURT[sg.g], false);
        if (!cut && SEASON === 'winter') snowCap(c, 0, sg.y0, OT, 1, h, sg.n + 500, 'E');
      }
    });
  }

  /* interior walls: one sprite per (shape, face styles, decoration, cut) */
  const WT0 = 0.3, WT1 = 0.7;
  const conn = (i, j) => !inb(i, j) || isWallT(i, j) || isDoorT(i, j);
  const zOf = (i, j) => (inb(i, j) && kind[idx(i, j)] !== K_WALL) ? zone[idx(i, j)] : 0;
  const pickZ = (...c) => { for (const [i, j] of c) { const z = zOf(i, j); if (z) return z; } return ZH; };
  function wallShape(i, j) {
    const s = { n: conn(i, j - 1), s: conn(i, j + 1), w: conn(i - 1, j), e: conn(i + 1, j) };
    s.zCy = pickZ([i, j + 1], [i - 1, j + 1], [i + 1, j + 1]); s.zCx = pickZ([i + 1, j], [i + 1, j + 1], [i + 1, j - 1]);
    s.zWy = pickZ([i - 1, j + 1], [i, j + 1]); s.zEy = pickZ([i + 1, j + 1], [i, j + 1]);
    s.zNx = pickZ([i + 1, j - 1], [i + 1, j]); s.zSx = pickZ([i + 1, j + 1], [i + 1, j]);
    const dy = WDECO.get(i + ',' + j + ',y'), dx = WDECO.get(i + ',' + j + ',x');
    s.dy = (s.w && s.e && !s.n && !s.s && dy) ? dy : null; s.dx = (s.n && s.s && !s.w && !s.e && dx) ? dx : null;
    s.key = [+s.n, +s.s, +s.w, +s.e, s.zCy, s.zCx, s.zWy, s.zEy, s.zNx, s.zSx, s.dy ? s.dy.k + s.dy.v : '', s.dx ? s.dx.k + s.dx.v : ''].join('|');
    return s;
  }
  const XD = -0.12;   // +x faces are a little darker (light from upper-left)
  function wallSprite(s, cut) {
    return P.sprite('W|' + s.key + '|' + (cut ? 1 : 0), 64, 132, 32, 96, (c) => {
      const h = cut ? Z.wallCut : Z.wall;
      const box = (x0, y0, x1, y1) => B(c, x0, y0, x1 - x0, y1 - y0, h, 0, CAP, { top: CAP, left: WS[ZH].wain, right: sh(WS[ZH].wain, -0.2) });
      if (s.n) { box(WT0, 0, WT1, WT0); dress(c, 'x', WT1, 0, WT0, h, WS[s.zNx], XD); }
      if (s.w) { box(0, WT0, WT0, WT1); dress(c, 'y', WT1, 0, WT0, h, WS[s.zWy]); }
      box(WT0, WT0, WT1, WT1);
      if (!s.s) dress(c, 'y', WT1, WT0, WT1, h, WS[s.zCy]);
      if (!s.e) dress(c, 'x', WT1, WT0, WT1, h, WS[s.zCx], XD);
      if (s.e) { box(WT1, WT0, 1, WT1); dress(c, 'y', WT1, WT1, 1, h, WS[s.zEy]); }
      if (s.s) { box(WT0, WT1, WT1, 1); dress(c, 'x', WT1, WT1, 1, h, WS[s.zSx], XD); }
      if (!cut && s.dy) paintDeco(c, 'y', WT1, 0, s.dy);
      if (!cut && s.dx) paintDeco(c, 'x', WT1, 0, s.dx);
      // cap edge highlight
      const e0 = s.w ? 0 : WT0, e1 = s.e ? 1 : WT1, n0 = s.n ? 0 : WT0, n1 = s.s ? 1 : WT1;
      if (!s.s) LINE(c, isoF(e0, WT1, h), isoF(e1, WT1, h), CAPE);
      if (!s.e) LINE(c, isoF(WT1, n0, h), isoF(WT1, n1, h), CAPE);
    });
  }
  const SIGNS = { '18,13': 'cup', '5,13': 'book', '34,13': 'moon', '6,18': 'pawn', '28,18': 'pad', '34,18': 'leaf' };
  function lintelSprite(i, j) {
    const row = conn(i - 1, j) && conn(i + 1, j) && !(conn(i, j - 1) && conn(i, j + 1));
    const sg = SIGNS[i + ',' + j] || '', z = zone[idx(i, j)];
    return P.sprite('L|' + (row ? 1 : 0) + '|' + sg + '|' + z, 64, 132, 32, 96, (c) => {
      const tr = '#6b4630';
      if (row) { B(c, 0, WT0, 1, WT1 - WT0, 14, 58, CAP, { top: CAP, left: tr, right: sh(tr, -0.2) }); F(c, 'y', WT1, 0, 1, 58, 60, sh(tr, -0.25)); }
      else { B(c, WT0, 0, WT1 - WT0, 1, 14, 58, CAP, { top: CAP, left: tr, right: sh(tr, -0.25) }); F(c, 'x', WT1, 0, 1, 58, 60, sh(tr, -0.35)); }
      if (sg) {
        const f = (u, v, za, zb, col) => F(c, 'y', WT1, u, v, za, zb, col);
        f(-0.3, 0.3, 59, 71, '#4a3122'); f(-0.27, 0.27, 60, 70, '#e8d9b8');
        const p = isoF(0, WT1, 65);
        if (sg === 'cup') { P.rect(c, p[0] - 3, p[1] - 2, 5, 4, '#6b4630'); P.rect(c, p[0] + 2, p[1] - 1, 1, 2, '#6b4630'); P.rect(c, p[0] - 2, p[1] - 4, 1, 1, '#9a8a7a'); P.rect(c, p[0], p[1] - 5, 1, 2, '#9a8a7a'); }
        else if (sg === 'book') { P.rect(c, p[0] - 4, p[1] - 2, 4, 5, '#7a2f32'); P.rect(c, p[0], p[1] - 2, 4, 5, '#3e5a6e'); P.rect(c, p[0], p[1] - 2, 1, 5, '#e8d9b8'); }
        else if (sg === 'pawn') { P.ellipse(c, p[0], p[1] - 3, 1.8, 1.8, '#3a2a20'); P.rect(c, p[0] - 1, p[1] - 2, 3, 3, '#3a2a20'); P.rect(c, p[0] - 3, p[1] + 1, 6, 2, '#3a2a20'); }
        else if (sg === 'pad') { P.rect(c, p[0] - 5, p[1] - 2, 10, 5, '#5a4a8a'); P.rect(c, p[0] - 4, p[1], 3, 1, '#e8d9b8'); P.rect(c, p[0] - 3, p[1] - 1, 1, 3, '#e8d9b8'); PX(c, p[0] + 2, p[1], '#e86a8a'); PX(c, p[0] + 3, p[1] + 1, '#3fb8b0'); }
        else if (sg === 'leaf') { P.ellipse(c, p[0], p[1], 4, 2.2, '#5f8445'); P.rect(c, p[0] - 3, p[1], 6, 1, '#3b5230'); PX(c, p[0] + 4, p[1] + 1, '#3b5230'); }
        else if (sg === 'board') { P.rect(c, p[0] - 5, p[1] - 3, 10, 6, '#8a9094'); P.rect(c, p[0] - 4, p[1] - 2, 8, 4, '#f4f6f2'); P.rect(c, p[0] - 3, p[1] - 1, 3, 1, '#3e5a8e'); P.rect(c, p[0], p[1], 3, 1, '#c0453a'); }
        else { P.ellipse(c, p[0], p[1], 3.5, 3.5, '#d9a84a'); P.ellipse(c, p[0] + 2, p[1] - 1, 3, 3, '#e8d9b8'); }
      }
    });
  }

  /* ================================================================== FURNITURE SPRITES */
  // map a seat-local box (s = across, t = back(0)..front(1)) to a world-axis box for facing f
  const sbox = (f, s0, s1, t0, t1) => {
    const m = (s, t) => f === 'S' ? [s, t] : f === 'N' ? [1 - s, 1 - t] : f === 'E' ? [t, 1 - s] : [1 - t, s];
    const a = m(s0, t0), b = m(s1, t1); return [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1])];
  };
  const FAB = ['#8a5a44', '#6f7d5c', '#b98a5e', '#5e6f86', '#9c5b52', '#6a4a7a'];
  function seatParts(o) {
    const f = o.f, L = [];
    const add = (s0, s1, t0, t1, z0, h, col, up) => L.push({ b: sbox(f, s0, s1, t0, t1), z0, h, col, up });
    if (o.t === 'chair') {
      const wc = o.v >= 10 ? ['#2f4a3c', '#3a3d44'][o.v % 2] : ['#7a5236', '#5c3d2a', '#8a6a48', '#5a3826'][o.v % 4], cush = o.v >= 10 ? null : [null, null, '#5f7a4a', '#7a3b2e'][o.v % 4];
      for (const [s, t] of [[0.29, 0.29], [0.66, 0.29], [0.29, 0.67], [0.66, 0.67]]) add(s, s + 0.05, t, t + 0.05, 0, 10, sh(wc, -0.2));
      add(0.27, 0.73, 0.27, 0.74, 10, 2, wc);
      if (cush) add(0.3, 0.7, 0.31, 0.71, 12, 1, cush);
      add(0.28, 0.33, 0.25, 0.3, 12, 20, wc, true); add(0.67, 0.72, 0.25, 0.3, 12, 20, wc, true);
      add(0.33, 0.67, 0.26, 0.29, 17, 2, sh(wc, -0.1), true);
      add(0.27, 0.73, 0.24, 0.31, 26, 6, sh(wc, 0.08), true);
    } else {
      const fab = FAB[o.v % 6], isS = o.t === 'sofa', flip = f === 'N' || f === 'E';
      const lo = isS ? o.arms.indexOf(flip ? 'p' : 'm') >= 0 : true, hi = isS ? o.arms.indexOf(flip ? 'm' : 'p') >= 0 : true;
      const s0 = isS ? 0 : 0.1, s1 = isS ? 1 : 0.9;
      add(s0 + 0.02, s1 - 0.02, 0.16, 0.84, 0, 3, '#3a2a22');
      add(s0, s1, 0.14, 0.86, 3, 5, sh(fab, -0.22));
      add(s0 + (lo ? 0.13 : 0.015), s1 - (hi ? 0.13 : 0.015), 0.3, 0.88, 8, 3, sh(fab, 0.1));
      add(s0, s1, 0.14, 0.31, 8, 21, fab, true);
      add(s0 + 0.02, s1 - 0.02, 0.15, 0.26, 29, 2, sh(fab, 0.14), true);
      if (lo) add(s0, s0 + 0.13, 0.2, 0.88, 8, 10, sh(fab, 0.04), true);
      if (hi) add(s1 - 0.13, s1, 0.2, 0.88, 8, 10, sh(fab, 0.04), true);
    }
    return L;
  }
  function drawSeat(c, o, layer) {
    if (o.t === 'beanbag') {
      const col = ['#c0703f', '#4f7c7a', '#8a5a9a'][o.v % 3], bk = sbox(o.f, 0.5, 0.5, 0.24, 0.24), front = bk[0] + bk[1] > 1.05;
      if (layer === 0) { ELL(c, 0.5, 0.5, 0, 0.4, 'rgba(30,18,12,0.3)'); for (let z = 0; z <= 6; z += 2) ELL(c, 0.5, 0.52, z, 0.37 - z * 0.006, z < 6 ? sh(col, -0.28 + z * 0.04) : col); ELL(c, 0.5, 0.52, 6.5, 0.22, sh(col, -0.06)); }
      if ((layer === 2) === front) for (let z = 4; z <= 16; z += 2) ELL(c, bk[0], bk[1], z, 0.26 - (z - 4) * 0.01, z < 16 ? sh(col, -0.14 + (z - 4) * 0.01) : sh(col, 0.1));
      return;
    }
    if (o.t === 'stool') {
      if (layer) return;
      const wc = '#3e2b20', lc = o.v ? '#7a3b2e' : '#5c3d2a';
      for (const [x, y] of [[0.37, 0.37], [0.59, 0.37], [0.37, 0.59], [0.59, 0.59]]) B(c, x, y, 0.04, 0.04, 16, 0, wc);
      B(c, 0.39, 0.6, 0.22, 0.02, 1, 6, wc); B(c, 0.6, 0.39, 0.02, 0.22, 1, 6, wc);
      ELL(c, 0.5, 0.5, 15, 0.21, sh(lc, -0.35)); ELL(c, 0.5, 0.5, 17, 0.21, lc); ELL(c, 0.47, 0.47, 18, 0.11, sh(lc, 0.18));
      return;
    }
    const L = seatParts(o);
    const cs = (p) => p.b[0] + p.b[2] / 2 + p.b[1] + p.b[3] / 2;
    L.sort((a, b) => a.z0 - b.z0 || cs(a) - cs(b));
    for (const p of L) { if (((p.up && cs(p) > 1.12) ? 2 : 0) !== layer) continue; B(c, p.b[0], p.b[1], p.b[2], p.b[3], p.h, p.z0, p.col); }
  }
  const seatHasFront = (o) => o.t === 'beanbag' ? (o.f === 'N' || o.f === 'W') : (o.t !== 'stool' && seatParts(o).some((p) => p.up && (p.b[0] + p.b[2] / 2 + p.b[1] + p.b[3] / 2) > 1.12));

  /* beds: base (frame, mattress, pillow), made blanket, footboard */
  const QUILT = ['#9c5b52', '#5e6f86', '#6f7d5c', '#b98a5e', '#7a5a7a', '#8a6a4a', '#4f6e78'];
  function bedSprites(o, qc) {                     // qc: a chosen blanket colour (decorated beds)
    const S = o.dir === 'S', key = 'bed|' + o.dir + '|' + (o.v % 7);
    const R = (x, y, w, d) => S ? [x, y, w, d] : [y, x, d, w];
    const fr = ['#6b4630', '#7a5236', '#5c3d2a'][o.v % 3], q = qc || QUILT[o.v % 7];
    const bx = (r, h, z0, col, op) => B(c0, r[0], r[1], r[2], r[3], h, z0, col, op);
    let c0 = null;
    const mk = (part, fn) => P.sprite(key + '|' + part, 128, 110, 64, 60, (c) => { c0 = c; fn(c); });
    return {
      base: mk('b', (c) => {
        bx(R(0.05, 0.0, 0.9, 0.1), 31, 0, fr, { top: sh(fr, 0.22) });
        if (S) { F(c, 'y', 0.1, 0.14, 0.86, 16, 27, sh(fr, 0.12)); F(c, 'y', 0.1, 0.18, 0.82, 18, 25, sh(fr, -0.1)); }
        else { F(c, 'x', 0.1, 0.14, 0.86, 16, 27, sh(fr, -0.08)); F(c, 'x', 0.1, 0.18, 0.82, 18, 25, sh(fr, -0.3)); }
        bx(R(0.06, 0.1, 0.88, 1.84), 9, 0, fr);
        bx(R(0.09, 0.11, 0.82, 1.79), 4, 9, '#e6ddcc', { top: '#f0e9da' });
        bx(R(0.17, 0.13, 0.66, 0.3), 4, 13, '#f3efe6', { top: '#fffcf4' });
        const p = R(0.2, 0.17, 0.6, 0.02); TOP(c, p[0], p[1], p[0] + p[2], p[1] + p[3], 17, '#e2dccf');
      }),
      blanket: mk('k' + (qc || ''), (c) => {
        bx(R(0.07, 0.5, 0.86, 1.38), 3, 12, q, { top: q });
        for (const yy of [0.8, 1.1, 1.4, 1.7]) { const r = R(0.07, yy, 0.86, 0.025); TOP(c, r[0], r[1], r[0] + r[2], r[1] + r[3], 15, sh(q, -0.18)); }
        for (const xx of [0.36, 0.64]) { const r = R(xx, 0.62, 0.02, 1.26); TOP(c, r[0], r[1], r[0] + r[2], r[1] + r[3], 15, sh(q, -0.12)); }
        bx(R(0.075, 0.45, 0.85, 0.14), 4, 12, '#f2ede2', { top: '#faf6ee' });
      }),
      foot: mk('f', (c) => { bx(R(0.05, 1.86, 0.9, 0.09), 20, 0, fr, { top: sh(fr, 0.22) }); }),
    };
  }

  /* small helpers for props */
  const leafy = (c, cx, cy, rx, ry, n, seed, big) => {
    const rr = SC.rng(seed), L = [];
    for (let k = 0; k < n; k++) { const a = rr() * Math.PI * 2, r = Math.sqrt(rr()); L.push([cx + Math.cos(a) * rx * r, cy + Math.sin(a) * ry * r]); }
    L.sort((p, q) => (p[0] - p[1]) - (q[0] - q[1]));
    for (const [x, y] of L) {
      const lt = ((cx - x) / rx + (cy - y) / ry) * 0.5;
      const col = lt > 0.35 ? LEAF[4] : lt > 0 ? LEAF[0] : lt > -0.4 ? LEAF[1] : LEAF[2];
      P.ellipse(c, x, y, big ? 3.2 : 2.4, big ? 2.2 : 1.6, col);
      if (big && lt > -0.2) P.rect(c, x - 1, y - 1, 1, 1, sh(col, 0.2));
    }
  };
  const pot = (c, p, r, hgt, col) => {
    P.ellipse(c, p[0], p[1], r, r * 0.5, sh(col, -0.35)); P.rect(c, p[0] - r, p[1] - hgt, r * 2, hgt, col);
    P.rect(c, p[0] + Math.round(r * 0.35), p[1] - hgt, Math.round(r * 0.65), hgt, sh(col, -0.18)); P.rect(c, p[0] - r, p[1] - hgt, 1, hgt, sh(col, 0.15));
    P.ellipse(c, p[0], p[1] - hgt, r + 0.6, r * 0.5, sh(col, 0.14)); P.ellipse(c, p[0], p[1] - hgt, r - 1, r * 0.38, '#3a2a20');
  };
  const POTS = ['#b3603f', '#d9d0c0', '#4f6e78', '#8a5a3a'];
  function bankerLamp(c, x, y, z) {
    const p = isoF(x, y, z); P.ellipse(c, p[0], p[1], 3, 1.5, '#a8843e'); P.rect(c, p[0], p[1] - 8, 1, 8, '#b8944e');
    P.poly(c, [[p[0] - 5, p[1] - 9], [p[0] + 5, p[1] - 9], [p[0] + 4, p[1] - 12], [p[0] - 4, p[1] - 12]], '#2f6a46');
    P.rect(c, p[0] - 4, p[1] - 12, 3, 1, '#4f9a6a'); P.rect(c, p[0] - 5, p[1] - 9, 10, 1, '#fff0c0');
  }
  function shadeLamp(c, x, y, z, col) {
    const p = isoF(x, y, z); P.ellipse(c, p[0], p[1], 3, 1.5, '#4a3324'); P.rect(c, p[0], p[1] - 7, 1, 7, '#6b5a4a');
    P.poly(c, [[p[0] - 6, p[1] - 7], [p[0] + 6, p[1] - 7], [p[0] + 4, p[1] - 14], [p[0] - 4, p[1] - 14]], col || '#e9cf9a');
    P.rect(c, p[0] + 1, p[1] - 13, 3, 6, sh(col || '#e9cf9a', -0.12)); P.rect(c, p[0] - 6, p[1] - 7, 12, 1, '#fff2cc');
  }
  const cupAt = (c, p, col) => { P.rect(c, p[0] - 1, p[1] - 3, 3, 3, col || '#f2ede4'); P.rect(c, p[0] - 1, p[1] - 3, 3, 1, '#6b4228'); P.rect(c, p[0] + 2, p[1] - 2, 1, 1, col || '#d8d2c8'); P.rect(c, p[0] + 1, p[1] - 3, 1, 3, '#d8d2c8'); };
  const bottle = (c, p, col, hgt) => { P.rect(c, p[0] - 1, p[1] - hgt, 3, hgt, col); P.rect(c, p[0], p[1] - hgt - 2, 1, 2, sh(col, -0.3)); P.rect(c, p[0] - 1, p[1] - hgt + 1, 1, hgt - 2, sh(col, 0.3)); };

  const DRAW = {
    ctable(c, o) {
      const top = ['#7a4f33', '#e3dacb', '#a0703f'][o.v], edge = ['#563823', '#b08a4a', '#6b4630'][o.v];
      ELL(c, 0.5, 0.5, 0, 0.17, '#33241c'); ELL(c, 0.5, 0.5, 1, 0.14, '#4a3428');
      B(c, 0.47, 0.47, 0.06, 0.06, 18, 0, '#3a2a22');
      ELL(c, 0.5, 0.5, 17, 0.41, edge); ELL(c, 0.5, 0.5, 19, 0.41, top); ELL(c, 0.42, 0.42, 19.5, 0.12, sh(top, 0.1));
      if (o.v === 1) { const p = isoF(0.6, 0.4, 19); P.rect(c, p[0] - 4, p[1], 3, 1, '#cfc4b2'); P.rect(c, p[0] - 1, p[1] + 1, 4, 1, '#cfc4b2'); }
      const rr = SC.rng(o.i * 9 + o.j); if (rr() < 0.6) { const p = isoF(0.5, 0.5, 19); P.rect(c, p[0] - 1, p[1] - 5, 2, 5, '#d9d0c0'); P.rect(c, p[0] - 2, p[1] - 8, 1, 3, LEAF[0]); P.rect(c, p[0] + 1, p[1] - 9, 1, 4, LEAF[1]); P.rect(c, p[0], p[1] - 10, 1, 2, '#e28a7a'); }
    },
    ltable(c, o) {
      const wc = '#5f3e28', top = '#8a5a3a', m = o.ends.indexOf('m') >= 0, p = o.ends.indexOf('p') >= 0;
      if (m) { B(c, 0.05, 0.18, 0.06, 0.06, 17, 0, wc); B(c, 0.05, 0.76, 0.06, 0.06, 17, 0, wc); B(c, 0.06, 0.24, 0.04, 0.52, 2, 4, wc); }
      if (p) { B(c, 0.89, 0.18, 0.06, 0.06, 17, 0, wc); B(c, 0.89, 0.76, 0.06, 0.06, 17, 0, wc); B(c, 0.9, 0.24, 0.04, 0.52, 2, 4, wc); }
      const x0 = m ? 0.02 : 0, x1 = p ? 0.98 : 1;
      B(c, x0, 0.12, x1 - x0, 0.76, 3, 17, top, { top: '#93603d' });
      LINE(c, isoF(x0, 0.88, 20), isoF(x1, 0.88, 20), '#a8744c');
      if (o.lamp) bankerLamp(c, 0.5, 0.5, 20);
    },
    desk(c, o) {
      const wc = '#6e4a30';
      B(c, 0.1, 0.18, 0.3, 0.64, 17, 0, wc);
      for (const z of [5, 11]) F(c, 'y', 0.82, 0.12, 0.38, z, z + 1, sh(wc, -0.35));
      for (const z of [8, 14]) { const q = isoF(0.25, 0.82, z); P.rect(c, q[0], q[1], 2, 1, '#c9a04a'); }
      B(c, 0.84, 0.2, 0.05, 0.05, 17, 0, wc); B(c, 0.84, 0.75, 0.05, 0.05, 17, 0, wc);
      B(c, 0.07, 0.14, 0.86, 0.72, 3, 17, sh(wc, 0.08), { top: sh(wc, 0.16) });
      bankerLamp(c, 0.25, 0.28, 20);
      B(c, 0.66, 0.2, 0.18, 0.13, 3, 20, ['#7a2f32', '#3e5a6e', '#5f7a4a'][o.v % 3]); B(c, 0.67, 0.21, 0.16, 0.11, 2, 23, '#c9a04a');
    },
    gtable(c, o) {
      const wc = ['#6b4630', '#7a5236', '#5c3d2a'][o.v % 3];
      for (const [x, y] of [[0.15, 0.15], [0.79, 0.15], [0.15, 0.79], [0.79, 0.79]]) B(c, x, y, 0.06, 0.06, 17, 0, sh(wc, -0.2));
      B(c, 0.1, 0.1, 0.8, 0.8, 3, 17, wc, { top: sh(wc, 0.12) });
      TOP(c, 0.18, 0.18, 0.82, 0.82, 20, '#4a6a48'); TOP(c, 0.2, 0.2, 0.8, 0.8, 20, '#557a52');
    },
    coffee(c, o) {
      const wc = '#6b4630', m = o.ends.indexOf('m') >= 0, p = o.ends.indexOf('p') >= 0, y0 = m ? 0.1 : 0, y1 = p ? 0.9 : 1;
      for (const yy of [m ? 0.12 : -1, p ? 0.82 : -1]) if (yy >= 0) { B(c, 0.2, yy, 0.05, 0.05, 8, 0, wc); B(c, 0.75, yy, 0.05, 0.05, 8, 0, wc); }
      B(c, 0.17, y0, 0.66, y1 - y0, 2, 8, '#8a5a3a', { top: '#9a6a44' });
      if (m) { B(c, 0.3, 0.3, 0.3, 0.2, 2, 10, '#3e5a6e'); B(c, 0.32, 0.32, 0.26, 0.16, 1, 12, '#c9b07a'); cupAt(c, isoF(0.62, 0.62, 10)); }
      if (p) { const q = isoF(0.5, 0.45, 10); P.rect(c, q[0] - 2, q[1] - 4, 4, 4, '#efe6d0'); P.rect(c, q[0], q[1] - 6, 1, 2, '#3a2a20'); PX(c, q[0], q[1] - 8, '#ffd27a'); PX(c, q[0], q[1] - 7, '#ffb04a'); }
    },
    sidetable(c, o) {
      ELL(c, 0.5, 0.5, 0, 0.13, '#3a2a22'); B(c, 0.47, 0.47, 0.06, 0.06, 15, 0, '#4a3324');
      ELL(c, 0.5, 0.5, 14, 0.26, '#563823'); ELL(c, 0.5, 0.5, 16, 0.26, '#7a5236');
      if (o.lamp) shadeLamp(c, 0.45, 0.45, 16, '#e6c88e');
    },
    nightstand(c, o) {
      const wc = '#6b4a34', y0 = o.j === 0 ? 0.08 : 0.18;
      B(c, 0.2, y0, 0.6, 0.6, 16, 0, wc, { top: sh(wc, 0.16) });
      F(c, 'y', y0 + 0.6, 0.24, 0.76, 9, 10, sh(wc, -0.35)); const q = isoF(0.5, y0 + 0.6, 12); P.rect(c, q[0], q[1], 2, 1, '#c9a04a');
      shadeLamp(c, 0.42, y0 + 0.24, 16, ['#e9cf9a', '#e2b8a0', '#d8d0a0'][(o.i + o.j) % 3]);
      const p = isoF(0.62, y0 + 0.42, 16); P.rect(c, p[0] - 2, p[1] - 2, 4, 2, ['#7a2f32', '#3e5a6e'][o.i & 1]);
    },
    lampFloor(c) {
      const p = isoF(0.5, 0.5, 0); P.ellipse(c, p[0], p[1], 5, 2.5, '#3a2a22'); P.rect(c, p[0], p[1] - 50, 1, 50, '#5a4636'); P.rect(c, p[0] - 1, p[1] - 50, 1, 50, '#3a2a22');
      P.poly(c, [[p[0] - 7, p[1] - 49], [p[0] + 8, p[1] - 49], [p[0] + 5, p[1] - 61], [p[0] - 4, p[1] - 61]], '#e2c48a');
      P.poly(c, [[p[0] + 2, p[1] - 49], [p[0] + 8, p[1] - 49], [p[0] + 5, p[1] - 61], [p[0] + 2, p[1] - 61]], '#cfae72');
      P.rect(c, p[0] - 7, p[1] - 49, 15, 1, '#fff0c8'); P.rect(c, p[0] - 4, p[1] - 61, 9, 1, '#b8945a');
    },
    globe(c) {
      const p = isoF(0.5, 0.5, 0); P.ellipse(c, p[0], p[1], 6, 3, '#4a3122'); P.rect(c, p[0] - 1, p[1] - 14, 2, 14, '#5a3b27');
      P.ellipse(c, p[0], p[1] - 22, 9, 9, '#b08a4a'); P.ellipse(c, p[0], p[1] - 22, 8, 8, '#3f6a8a');
      for (const [dx, dy, rx, ry] of [[-3, -3, 3, 2], [2, 1, 3, 3], [-1, 4, 2, 1.5], [4, -4, 1.5, 1]]) P.ellipse(c, p[0] + dx, p[1] - 22 + dy, rx, ry, '#8a9a5a');
      P.ellipse(c, p[0] - 3, p[1] - 26, 2, 1.5, '#7aa0bc'); P.rect(c, p[0] - 9, p[1] - 23, 18, 1, '#c9a45a');
    },
    plant(c, o) {
      const v = o.v % 4, p = isoF(0.5, 0.5, 0);
      pot(c, p, 6, 9, POTS[v]);
      if (v === 2) { for (let k = 0; k < 9; k++) { const dx = -6 + k * 1.5, hgt = 10 + ((k * 7) % 5) * 2; P.rect(c, p[0] + dx, p[1] - 9 - hgt, 2, hgt, k & 1 ? LEAF[1] : LEAF[2]); P.rect(c, p[0] + dx, p[1] - 9 - hgt, 1, 2, '#c9c06a'); } }
      else leafy(c, p[0], p[1] - 17, 9, 7, 26, o.i * 13 + o.j * 7 + v, v === 1);
    },
    plantTall(c, o) {
      const v = o.v % 3, p = isoF(0.5, 0.5, 0);
      pot(c, p, 8, 12, POTS[(v + 1) % 4]);
      if (v === 0) { P.rect(c, p[0], p[1] - 40, 2, 28, '#5a4030'); P.rect(c, p[0] - 3, p[1] - 30, 3, 1, '#5a4030'); leafy(c, p[0], p[1] - 46, 11, 15, 30, o.i * 31 + o.j, true); leafy(c, p[0] - 4, p[1] - 28, 6, 4, 6, o.j * 17 + 3, true); }
      else if (v === 1) {
        const rr = SC.rng(o.i * 7 + o.j * 3 + 1);
        const Lv = [];
        for (let k = 0; k < 12; k++) { const a = -Math.PI * (0.08 + rr() * 0.84), r = 7 + rr() * 13; Lv.push([p[0] + Math.cos(a) * r * 1.15, p[1] - 13 + Math.sin(a) * r * 1.35]); }
        Lv.sort((u, v) => u[1] - v[1]);
        for (const [x, y] of Lv) LINE(c, [p[0] + (x > p[0] ? 1 : -1), p[1] - 12], [x, y + 2], LEAF[3]);
        Lv.forEach(([x, y], k) => { P.ellipse(c, x, y, 6, 3.6, k & 1 ? LEAF[1] : LEAF[2]); P.ellipse(c, x - 1, y - 1, 3.4, 2, LEAF[0]); P.rect(c, x, y - 3, 1, 6, LEAF[3]); P.rect(c, x - 3, y, 2, 1, LEAF[3]); });
      } else {
        for (let k = 0; k < 13; k++) { const dx = -8 + k * 1.3, hgt = 22 + ((k * 7) % 6) * 4, lean = (k - 6) * 0.25; for (let z = 0; z < hgt; z += 2) P.rect(c, p[0] + dx + lean * z / 8, p[1] - 12 - z - 2, 2, 2, (k % 3) === 0 ? LEAF[2] : z > hgt - 6 ? LEAF[4] : LEAF[1]); }
      }
    },
    coatrack(c) {
      const p = isoF(0.5, 0.5, 0); P.ellipse(c, p[0], p[1], 6, 3, '#3a2a22'); P.rect(c, p[0], p[1] - 56, 2, 56, '#5a3b27');
      P.rect(c, p[0] - 5, p[1] - 52, 12, 1, '#5a3b27');
      P.rect(c, p[0] - 7, p[1] - 50, 6, 22, '#6b4a3a'); P.rect(c, p[0] - 7, p[1] - 50, 6, 3, '#7d5c4a'); P.rect(c, p[0] + 3, p[1] - 50, 6, 18, '#3e4f6b'); P.rect(c, p[0] + 7, p[1] - 50, 2, 18, '#2f3c52');
      P.ellipse(c, p[0] + 1, p[1] - 57, 5, 2, '#7a3b35'); P.rect(c, p[0] - 2, p[1] - 61, 6, 4, '#7a3b35'); P.rect(c, p[0] - 4, p[1] - 30, 2, 9, '#c9a04a');
    },
    umbrella(c) {
      const p = isoF(0.5, 0.5, 0); P.rect(c, p[0] - 4, p[1] - 12, 8, 12, '#4a5a5e'); P.ellipse(c, p[0], p[1] - 12, 4, 2, '#2a3438');
      for (const [dx, col, hgt] of [[-2, '#7a2f32', 24], [1, '#2f4f6a', 21], [3, '#3a3a3a', 26]]) { P.rect(c, p[0] + dx, p[1] - hgt, 1, hgt - 10, col); P.rect(c, p[0] + dx - 1, p[1] - hgt - 1, 2, 1, '#5a3b27'); }
    },
    wardrobe(c) {
      const wc = '#6b4a34'; B(c, 0.06, 0.02, 0.88, 0.56, 62, 0, wc, { top: sh(wc, 0.15) });
      F(c, 'y', 0.58, 0.49, 0.51, 4, 58, sh(wc, -0.35)); F(c, 'y', 0.58, 0.1, 0.9, 59, 60, sh(wc, -0.25));
      for (const a of [0.42, 0.56]) { const q = isoF(a, 0.58, 32); P.rect(c, q[0], q[1], 1, 4, '#c9a04a'); }
      const q = isoF(0.4, 0.3, 62); P.rect(c, q[0] - 5, q[1] - 4, 10, 4, '#b98a5e'); P.rect(c, q[0] - 4, q[1] - 7, 8, 3, '#5e6f86');
    },
    divider(c, o) {
      const wc = '#5e4232', m = o.ends.indexOf('m') >= 0, p = o.ends.indexOf('p') >= 0;
      B(c, m ? 0.04 : 0, 0.34, 1 - (m ? 0.04 : 0) - (p ? 0.04 : 0), 0.6, 30, 0, wc, { top: sh(wc, 0.18) });
      F(c, 'y', 0.94, m ? 0.04 : 0, p ? 0.96 : 1, 14, 15, sh(wc, -0.3));
      const rr = SC.rng(o.i * 5 + 3);
      if (o.k % 2 === 0) { const q = isoF(0.5, 0.62, 30); pot(c, q, 4, 5, POTS[o.k % 4]); leafy(c, q[0], q[1] - 9, 6, 4, 12, o.i, false); for (let k = 0; k < 5; k++) P.rect(c, q[0] - 4 + k * 2, q[1] - 5, 1, 4 + rr() * 8, LEAF[2]); }
      else for (let k = 0; k < 6; k++) { const q = isoF(0.2 + k * 0.1, 0.62, 30); P.rect(c, q[0] - 1, q[1] - 7, 2, 7, ['#7a2f32', '#3e5a6e', '#c9a04a', '#5f7a4a', '#8a5a7a', '#d9cdb0'][(k + o.i) % 6]); }
    },
    bench(c, o) {
      const wc = '#7a5236', m = o.ends.indexOf('m') >= 0, p = o.ends.indexOf('p') >= 0;
      const add = (s0, s1, t0, t1, z0, h, col) => { const b = sbox(o.f, s0, s1, t0, t1); B(c, b[0], b[1], b[2], b[3], h, z0, col); };
      if (m) { add(0.04, 0.1, 0.3, 0.36, 0, 12, sh(wc, -0.2)); add(0.04, 0.1, 0.62, 0.68, 0, 12, sh(wc, -0.2)); }
      if (p) { add(0.9, 0.96, 0.3, 0.36, 0, 12, sh(wc, -0.2)); add(0.9, 0.96, 0.62, 0.68, 0, 12, sh(wc, -0.2)); }
      add(m ? 0.02 : 0, p ? 0.98 : 1, 0.22, 0.72, 12, 2, wc);
      add(m ? 0.02 : 0, p ? 0.98 : 1, 0.12, 0.2, 14, 16, sh(wc, -0.05));
      if (o.k === 0) { const b = sbox(o.f, 0.5, 0.5, 0.5, 0.5); const q = isoF(b[0], b[1], 14); P.rect(c, q[0] - 5, q[1] - 4, 9, 4, '#8a5a44'); P.rect(c, q[0] - 5, q[1] - 4, 9, 1, '#a87a5c'); }
    },
  };
  const BOOKC = ['#7a2f32', '#3e5a6e', '#5f7a4a', '#c9a04a', '#8a5a7a', '#d9cdb0', '#4a3a5a', '#a8603f', '#2f4a3e', '#b8a06a', '#6e3a2e', '#4f6e78'];
  const BOXC = ['#c0453a', '#2f6a8a', '#e0b04a', '#5f8a4a', '#8a4a7a', '#e08a4a', '#3a4a6a', '#d9cdb0', '#3fa09a'];
  const STONE = '#d6cec0', BUTCHER = '#c4955f';
  function shelfDraw(c, o, games) {
    const ax = o.f === 'S' ? 'y' : 'x', D = 0.42, Ht = games ? 52 : 68, wc = games ? '#6b4a34' : '#553826';
    if (ax === 'y') B(c, 0.02, 0, 0.96, D, Ht, 0, wc, { top: sh(wc, 0.15) }); else B(c, 0, 0.02, D, 0.96, Ht, 0, wc, { top: sh(wc, 0.15), left: sh(wc, -0.1) });
    const dk = ax === 'x' ? -0.12 : 0, S = (col) => (dk ? sh(col, dk) : col);
    const f = (u, v, za, zb, col) => F(c, ax, D, u, v, za, zb, S(col));
    const pt = (u, z) => isoF(ax === 'y' ? u : D, ax === 'y' ? D : u, z);
    f(0.02, 0.98, 0, Ht, wc); f(0.07, 0.93, 4, Ht - 4, '#2a1c14');
    const rows = games ? 4 : 5, rh = (Ht - 8) / rows, rr = SC.rng(o.v * 977 + 13 + (games ? 5 : 0));
    for (let r = 0; r < rows; r++) {
      const z0 = 4 + Math.round(r * rh), zt = 4 + Math.round((r + 1) * rh) - 2;
      let a = 0.08;
      while (a < 0.9) {
        const q = rr();
        if (games) {
          if (q < 0.55) {      // stack of flat boxes
            const w = (5 + Math.floor(rr() * 4)) / 24; if (a + w > 0.92) break; let z = z0;
            for (let n = 0; n < 2 + Math.floor(rr() * 2) && z + 3 <= zt; n++) { const col = BOXC[(rr() * BOXC.length) | 0], ww = w - rr() * 0.04; f(a, a + ww, z, z + 3, col); f(a, a + ww, z + 2, z + 3, sh(col, 0.25)); PX(c, pt(a + ww / 2, z + 1.5)[0], pt(a + ww / 2, z + 1.5)[1], '#f2ecd9'); z += 3; }
            a += w + 1 / 24;
          } else { const w = (3 + Math.floor(rr() * 2)) / 24, hh = Math.min(zt - z0, 7 + Math.floor(rr() * 3)), col = BOXC[(rr() * BOXC.length) | 0]; if (a + w > 0.92) break; f(a, a + w, z0, z0 + hh, col); f(a, a + 1 / 24, z0, z0 + hh, sh(col, 0.2)); f(a, a + w, z0 + hh - 3, z0 + hh - 2, '#f2ecd9'); a += w; }
        } else {
          if (q < 0.06) { a += 2 / 24; continue; }
          if (q < 0.1) { const w = 6 / 24; if (a + w > 0.92) break; f(a, a + w, z0, z0 + 2, BOOKC[(rr() * 12) | 0]); f(a, a + w - 0.03, z0 + 2, z0 + 4, BOOKC[(rr() * 12) | 0]); a += w + 1 / 24; continue; }
          const w = (2 + Math.floor(rr() * 2.2)) / 24, hh = Math.min(zt - z0, 7 + Math.floor(rr() * 4)), col = BOOKC[(rr() * 12) | 0];
          if (a + w > 0.92) break;
          f(a, a + w, z0, z0 + hh, col); f(a, a + 1 / 24, z0, z0 + hh, sh(col, 0.18));
          if (rr() < 0.5) f(a, a + w, z0 + hh - 3, z0 + hh - 2, rr() < 0.5 ? '#d9b45a' : sh(col, -0.35));
          a += w;
        }
      }
      f(0.05, 0.95, z0 - 2, z0, sh(wc, 0.18));
    }
    f(0.02, 0.07, 0, Ht, sh(wc, 0.06)); f(0.93, 0.98, 0, Ht, sh(wc, -0.12)); f(0.02, 0.98, Ht - 4, Ht, sh(wc, 0.1)); f(0.02, 0.98, 0, 3, sh(wc, -0.25));
    if (o.v % 3 === 0 || (games && o.v % 4 === 1)) {   // trailing plant on top
      const q = isoF(ax === 'y' ? 0.5 : D / 2, ax === 'y' ? D / 2 : 0.5, Ht);
      pot(c, q, 4, 5, POTS[o.v % 4]); leafy(c, q[0], q[1] - 8, 6, 3, 10, o.v + 5, false);
      for (let k = 0; k < 4; k++) { const p = pt(0.3 + k * 0.13, Ht); const len = 6 + ((o.v * 7 + k * 5) % 15); for (let z = 0; z < len; z += 2) P.rect(c, p[0] + ((z >> 2) & 1), p[1] + z, 2, 2, LEAF[(k + z) % 3]); }
    } else if (!games && o.v % 3 === 1) { const q = isoF(ax === 'y' ? 0.35 : D / 2, ax === 'y' ? D / 2 : 0.35, Ht); P.rect(c, q[0] - 2, q[1] - 7, 4, 7, '#c9b07a'); P.rect(c, q[0] + 4, q[1] - 5, 5, 5, '#7a4a3a'); }
    if (o.ladder) {
      const a = pt(0.12, -5), b = pt(0.32, Ht + 2);
      LINE(c, a, b, '#b8885a'); LINE(c, [a[0] + 6, a[1]], [b[0] + 6, b[1]], '#a07448');
      for (let k = 1; k < 9; k++) { const t = k / 9, x = a[0] + (b[0] - a[0]) * t, y = a[1] + (b[1] - a[1]) * t; P.rect(c, x, y, 7, 1, '#c99a6a'); }
    }
  }
  DRAW.shelf = (c, o) => shelfDraw(c, o, false);
  DRAW.gshelf = (c, o) => shelfDraw(c, o, true);
  DRAW.bcounter = (c, o) => {
    const wc = '#6e4a30';
    B(c, 0, 0.02, 1, 0.58, 24, 0, wc);
    F(c, 'y', 0.6, 0, 1, 0, 3, '#3a2a20'); F(c, 'y', 0.6, 0.49, 0.51, 4, 21, sh(wc, -0.35)); F(c, 'y', 0.6, 0.05, 0.95, 21, 22, sh(wc, -0.3));
    for (const a of [0.42, 0.58]) { const q = isoF(a, 0.6, 15); P.rect(c, q[0], q[1], 1, 3, '#c9a04a'); }
    B(c, 0, 0, 1, 0.64, 2, 24, STONE, { top: STONE });
    const z = 26, at = (x, y, zz) => isoF(x, y, zz == null ? z : zz);
    switch (o.v) {
      case 'plant': { const q = at(0.5, 0.3); pot(c, q, 4, 6, POTS[2]); leafy(c, q[0], q[1] - 11, 7, 5, 16, 3, true); break; }
      case 'grinder': { B(c, 0.36, 0.14, 0.28, 0.3, 12, z, '#3a3a3e', { top: '#5a5a5e' }); const q = at(0.5, 0.29, z + 12); P.poly(c, [[q[0] - 4, q[1] - 10], [q[0] + 4, q[1] - 10], [q[0] + 2, q[1]], [q[0] - 2, q[1]]], 'rgba(200,215,215,0.55)'); P.rect(c, q[0] - 2, q[1] - 5, 4, 5, '#4a2c1c'); P.rect(c, q[0] - 3, q[1] - 6, 5, 1, '#6a4028'); break; }
      case 'machine': {
        B(c, 0.06, 0.04, 0.88, 0.42, 18, z, '#bdb7ac', { top: '#d8d2c6', left: '#a8a296', right: '#8e887d' });
        F(c, 'y', 0.46, 0.1, 0.9, z + 8, z + 16, '#2e2c2e'); F(c, 'y', 0.46, 0.1, 0.9, z + 16, z + 17, '#e0dad0');
        for (const x of [0.22, 0.58]) { B(c, x, 0.46, 0.18, 0.08, 4, z + 7, '#d8d2c6'); B(c, x + 0.04, 0.52, 0.1, 0.12, 2, z + 5, '#2a2a2a'); }
        B(c, 0.1, 0.46, 0.8, 0.1, 2, z, '#5a5a5e'); cupAt(c, at(0.3, 0.5, z + 2)); cupAt(c, at(0.66, 0.5, z + 2));
        for (const x of [0.25, 0.45, 0.65]) cupAt(c, at(x, 0.2, z + 18)); const q = at(0.84, 0.46, z + 12); PX(c, q[0], q[1], '#e04a3a'); PX(c, q[0] - 3, q[1] + 1, '#6fe0a0');
        break;
      }
      case 'cups': for (const [x, y, n] of [[0.3, 0.2, 3], [0.55, 0.22, 4], [0.75, 0.35, 2]]) for (let k = 0; k < n; k++) { const q = at(x, y, z + k * 3); P.rect(c, q[0] - 2, q[1] - 3, 5, 3, k % 2 ? '#e9e3d8' : '#f6f1e8'); P.rect(c, q[0] + 2, q[1] - 3, 1, 3, '#cfc8bc'); } break;
      case 'syrup': [['#7a2f32', 0.2], ['#c98a3a', 0.35], ['#e0c27a', 0.5], ['#5a3a2a', 0.65], ['#8a5a7a', 0.8]].forEach(([col, x]) => bottle(c, at(x, 0.25), col, 9)); break;
      case 'cake': { const q = at(0.5, 0.3); P.rect(c, q[0], q[1] - 5, 1, 5, '#c9c2b5'); P.ellipse(c, q[0], q[1] - 5, 8, 3, '#e8e2d6'); P.rect(c, q[0] - 6, q[1] - 11, 12, 6, '#8a4a2e'); P.rect(c, q[0] - 6, q[1] - 9, 12, 1, '#f2e6d0'); P.ellipse(c, q[0], q[1] - 11, 6, 2.5, '#f2e6d0'); PX(c, q[0], q[1] - 13, '#c0392b'); break; }
      case 'sink': { TOP(c, 0.2, 0.12, 0.8, 0.5, z + 0.5, '#9aa0a4'); TOP(c, 0.24, 0.16, 0.76, 0.46, z + 0.5, '#6e767c'); const q = at(0.5, 0.1); P.rect(c, q[0], q[1] - 9, 1, 9, '#c0c4c6'); P.rect(c, q[0], q[1] - 9, 4, 1, '#c0c4c6'); break; }
      case 'tea': [['#3e5a6e', 0.2], ['#c9a04a', 0.38], ['#7a2f32', 0.56], ['#5f7a4a', 0.74]].forEach(([col, x]) => { const q = at(x, 0.25); P.rect(c, q[0] - 2, q[1] - 7, 5, 7, col); P.rect(c, q[0] - 2, q[1] - 7, 5, 1, sh(col, 0.3)); P.rect(c, q[0] - 1, q[1] - 4, 3, 2, '#f2ecd9'); }); break;
      case 'jars': [0.25, 0.5, 0.75].forEach((x, k) => { const q = at(x, 0.25); P.rect(c, q[0] - 3, q[1] - 8, 6, 8, 'rgba(210,225,225,0.55)'); P.rect(c, q[0] - 2, q[1] - 5, 4, 5, ['#b07a3a', '#d9b07a', '#5a3a2a'][k]); P.rect(c, q[0] - 3, q[1] - 9, 6, 1, '#6b4630'); }); break;
      case 'milk': { for (const x of [0.3, 0.5]) { const q = at(x, 0.25); P.rect(c, q[0] - 2, q[1] - 6, 4, 6, '#c8ccce'); P.rect(c, q[0] + 2, q[1] - 5, 1, 3, '#a8acae'); } const q = at(0.72, 0.25); P.rect(c, q[0] - 3, q[1] - 4, 6, 4, '#3a3a3e'); P.rect(c, q[0] - 2, q[1] - 12, 4, 8, 'rgba(210,225,230,0.6)'); break; }
      case 'books': { [0.2, 0.28, 0.36].forEach((x, k) => { const q = at(x, 0.3); P.rect(c, q[0] - 1, q[1] - 9, 3, 9, BOOKC[k + 3]); }); const q = at(0.65, 0.3); pot(c, q, 4, 5, POTS[0]); leafy(c, q[0], q[1] - 9, 6, 4, 12, 9, false); break; }
      default: break;
    }
  };
  DRAW.fcounter = (c, o) => {
    const wc = '#7b5234', z = 27;
    const planksF = (ax, k, a0, a1) => { F(c, ax, k, a0, a1, 0, 3, '#3a2a20'); for (let a = Math.ceil(a0 * 6) / 6; a < a1 - 0.01; a += 1 / 6) F(c, ax, k, a, a + 1 / 24, 3, 21, sh(wc, -0.28)); F(c, ax, k, a0, a1, 21, 22, sh(wc, 0.15)); F(c, ax, k, a0, a1, 6, 7, '#b89a5a'); };
    if (o.v === 'end') { B(c, 0.18, 0, 0.64, 1, 24, 0, wc); planksF('x', 0.82, 0, 1); B(c, 0.12, 0, 0.76, 1, 3, 24, BUTCHER, { top: '#cfa06a' }); return; }
    const x1 = o.v === 'corner' ? 0.82 : 1;
    B(c, 0, 0.18, x1, 0.64, 24, 0, wc); planksF('y', 0.82, 0, x1);
    if (o.v === 'corner') { planksF('x', 0.82, 0.18, 0.82); B(c, 0.12, 0, 0.76, 0.2, 3, 24, BUTCHER, { top: '#cfa06a' }); }
    B(c, 0, 0.12, o.v === 'corner' ? 0.88 : 1, 0.76, 3, 24, BUTCHER, { top: '#cfa06a' });
    LINE(c, isoF(0, 0.88, 27), isoF(o.v === 'corner' ? 0.88 : 1, 0.88, 27), '#ddb27a');
    const at = (x, y, zz) => isoF(x, y, zz == null ? z : zz);
    switch (o.v) {
      case 'case': {
        const L = o.k === 2, x0 = L ? 0.06 : 0, xe = L ? 1 : 0.94;
        B(c, x0, 0.22, xe - x0, 0.56, 2, z, '#e8e0d0', { top: '#efe9dc' });
        TOP(c, x0, 0.22, xe, 0.78, z + 8, '#d9d0c0'); 
        const rr = SC.rng(o.i);
        for (let k = 0; k < 4; k++) { const q = at(x0 + 0.12 + k * 0.2, 0.55, z + 2); P.ellipse(c, q[0], q[1] - 1, 3, 1.6, '#d49a46'); P.rect(c, q[0] - 1, q[1] - 2, 2, 1, '#e8b866'); }
        for (let k = 0; k < 4; k++) { const q = at(x0 + 0.12 + k * 0.2, 0.4, z + 10); const t = (rr() * 3) | 0; if (t === 0) { P.rect(c, q[0] - 2, q[1] - 3, 4, 3, '#8a5a3a'); P.ellipse(c, q[0], q[1] - 3, 2.6, 1.5, '#5a3424'); } else if (t === 1) { P.ellipse(c, q[0], q[1] - 1, 2.5, 1.2, '#d0a060'); PX(c, q[0], q[1] - 1, '#6a3a22'); } else { P.rect(c, q[0] - 2, q[1] - 3, 5, 3, '#f0e2c8'); P.rect(c, q[0] - 2, q[1] - 3, 5, 1, '#c0392b'); } }
        F(c, 'y', 0.78, x0, xe, z, z + 16, 'rgba(205,228,235,0.20)'); TOP(c, x0, 0.22, xe, 0.78, z + 16, 'rgba(225,238,240,0.28)');
        LINE(c, at(x0, 0.78, z + 16), at(xe, 0.78, z + 16), '#e8f0f0'); LINE(c, at(x0, 0.22, z + 16), at(x0, 0.78, z + 16), L ? '#cfd8da' : 'rgba(0,0,0,0)');
        if (L) { const a = at(x0, 0.78, z), b = at(x0, 0.78, z + 16); P.rect(c, a[0], b[1], 1, a[1] - b[1], '#8a7a6a'); }
        else { const a = at(xe, 0.78, z), b = at(xe, 0.78, z + 16); P.rect(c, a[0] - 1, b[1], 1, a[1] - b[1], '#8a7a6a'); }
        const g = at(x0 + 0.3, 0.78, z + 12); P.rect(c, g[0], g[1], 6, 1, 'rgba(255,255,255,0.45)');
        break;
      }
      case 'till': {
        B(c, 0.24, 0.32, 0.5, 0.34, 6, z, '#3a3a3e', { top: '#4e4e54' }); B(c, 0.3, 0.34, 0.36, 0.06, 9, z + 6, '#2a2a2e', { left: '#7fc6b4' });
        const q = at(0.38, 0.4, z + 10); P.rect(c, q[0] - 3, q[1] - 1, 4, 1, '#d8f0e8'); B(c, 0.72, 0.6, 0.1, 0.12, 4, z, '#1e1e22'); PX(c, at(0.77, 0.66, z + 4)[0], at(0.77, 0.66, z + 4)[1], '#6fe0a0');
        break;
      }
      case 'tips': { const q = at(0.35, 0.5); P.rect(c, q[0] - 3, q[1] - 7, 6, 7, 'rgba(210,225,225,0.6)'); P.rect(c, q[0] - 2, q[1] - 3, 4, 3, '#c9a04a'); P.rect(c, q[0] - 1, q[1] - 5, 2, 1, '#7aa05a'); const r = at(0.7, 0.4); pot(c, r, 3, 4, POTS[1]); leafy(c, r[0], r[1] - 7, 5, 3, 9, 4, false); break; }
      case 'napkin': { B(c, 0.25, 0.35, 0.2, 0.25, 7, z, '#b8bcc0'); TOP(c, 0.27, 0.37, 0.43, 0.58, z + 7, '#f6f2ea'); const q = at(0.66, 0.45); P.rect(c, q[0] - 2, q[1] - 5, 4, 5, '#6b4630'); for (let k = 0; k < 4; k++) P.rect(c, q[0] - 2 + k, q[1] - 10 + (k & 1), 1, 5, ['#e8e2d6', '#c0453a'][k & 1]); break; }
      case 'dome': { const q = at(0.5, 0.5); P.ellipse(c, q[0], q[1], 9, 4, '#d8d2c6'); P.rect(c, q[0] - 6, q[1] - 6, 12, 5, '#e6c890'); P.ellipse(c, q[0], q[1] - 6, 6, 2.5, '#f4e8d0'); P.rect(c, q[0] - 1, q[1] - 8, 2, 2, '#c0392b'); P.ellipse(c, q[0], q[1] - 6, 8.5, 9, 'rgba(215,232,236,0.22)'); P.rect(c, q[0] - 5, q[1] - 12, 2, 4, 'rgba(255,255,255,0.4)'); break; }
      case 'pickup': { for (const x of [0.35, 0.6]) { const q = at(x, 0.55); P.rect(c, q[0] - 2, q[1] - 7, 5, 7, '#e8dcc6'); P.rect(c, q[0] - 2, q[1] - 5, 5, 2, '#8a5a3a'); P.rect(c, q[0] - 2, q[1] - 8, 5, 1, '#3a2a20'); } break; }
      case 'corner': { const q = at(0.45, 0.45); pot(c, q, 4, 6, POTS[3]); leafy(c, q[0], q[1] - 12, 7, 6, 16, 21, true); break; }
      default: { if ((o.k || 0) % 2) { const q = at(0.5, 0.45); P.rect(c, q[0] - 1, q[1] - 6, 3, 6, 'rgba(210,225,225,0.6)'); P.rect(c, q[0], q[1] - 10, 1, 5, LEAF[1]); PX(c, q[0] - 1, q[1] - 10, '#e8b0a0'); PX(c, q[0] + 1, q[1] - 11, '#f2d27a'); } }
    }
  };
  DRAW.bar = (c, o) => {
    B(c, 0.47, 0.04, 0.06, 0.5, 4, 21, '#4a3324');
    B(c, 0, 0.0, 1, 0.8, 3, 25, '#8a5a3a', { top: '#9a6a44' }); LINE(c, isoF(0, 0.8, 28), isoF(1, 0.8, 28), '#b07a4c');
    if (o.k === 0 || o.k === 4) { const q = isoF(0.5, 0.25, 28); pot(c, q, 3, 5, POTS[o.k ? 1 : 3]); leafy(c, q[0], q[1] - 8, 5, 4, 10, o.k + 2, false); }
    if (o.k === 2) { const q = isoF(0.5, 0.2, 28); P.rect(c, q[0] - 2, q[1] - 5, 4, 5, 'rgba(215,228,230,0.6)'); P.rect(c, q[0] - 2, q[1] - 2, 4, 2, '#efe8dc'); }
  };
  DRAW.arcade = (c, o) => {
    // drawn for a south-facing cabinet; east-facing ones swap the x/y axes
    const E = o.f === 'E', side = ['#7a2f4a', '#2f4f7a', '#2f6a4a'][o.v % 3], acc = ['#e0b04a', '#3fb8b0', '#e86a8a'][o.v % 3];
    const ax = E ? 'x' : 'y', ox = E ? 'y' : 'x';
    const BB = (u, v, w, d, h, z, col, op) => {
      if (!E) return B(c, u, v, w, d, h, z, col, op);
      const q = op ? Object.assign({}, op, { left: op.right, right: op.left }) : op;
      return B(c, v, u, d, w, h, z, col, q);
    };
    const at = (u, v, z) => (E ? isoF(v, u, z) : isoF(u, v, z));
    BB(0.14, 0.18, 0.72, 0.62, 58, 0, side, { top: sh(side, 0.15), left: '#26202c', right: side });
    const f = (u, v, za, zb, col) => F(c, ax, 0.8, u, v, za, zb, col);
    f(0.14, 0.86, 0, 58, '#2a2430'); f(0.14, 0.18, 0, 58, sh(side, -0.2)); f(0.82, 0.86, 0, 58, sh(side, -0.2));
    f(0.36, 0.64, 7, 19, '#3a3440'); f(0.43, 0.47, 12, 16, acc); f(0.53, 0.57, 12, 16, acc);
    BB(0.16, 0.8, 0.68, 0.13, 4, 23, '#3a3440', { top: '#4c4654' });
    const j = at(0.32, 0.86, 27); P.rect(c, j[0], j[1] - 3, 1, 3, '#222'); P.ellipse(c, j[0], j[1] - 4, 1.6, 1.4, '#d83a3a');
    [['#e8d04a', 0.52], ['#3ab0e0', 0.62], ['#e85a8a', 0.72]].forEach(([col, a]) => { const q = at(a, 0.86, 27); P.rect(c, q[0], q[1], 2, 1, col); });
    f(0.17, 0.83, 29, 50, '#121016'); f(0.22, 0.78, 31, 48, '#0a0a14');
    f(0.15, 0.85, 51, 58, acc); for (let a = 0.2; a < 0.8; a += 0.1) f(a, a + 0.05, 53, 56, sh(acc, -0.35));
    F(c, ox, 0.86, 0.24, 0.74, 22, 25, sh(acc, -0.15)); F(c, ox, 0.86, 0.24, 0.74, 27, 28, sh(acc, -0.3)); F(c, ox, 0.86, 0.3, 0.7, 40, 50, sh(side, 0.18));
  };
  DRAW.wboard = (c, o) => {
    // rolling whiteboard facing east, two tiles long (y 0..2): feet, posts, aluminium frame, tray of markers
    const FR = '#9aa1a6', FRD = '#6f767b', SURF = '#eef1ec';
    for (const y of [0.18, 1.82]) {
      B(c, 0.2, y - 0.05, 0.62, 0.1, 2, 0, '#4a5054', { top: '#5c6367' });
      for (const x of [0.22, 0.78]) { const q = isoF(x, y, 0); P.ellipse(c, q[0], q[1], 1.6, 0.9, '#2a2e30'); }
      B(c, 0.47, y - 0.04, 0.08, 0.08, 52, 2, FRD, { top: FR });
    }
    B(c, 0.5, 0.08, 0.12, 1.84, 31, 19, FR, { top: '#c4cacd', left: FRD, right: FR });
    F(c, 'x', 0.62, 0.12, 1.88, 21, 48, SURF);
    F(c, 'x', 0.62, 0.12, 1.88, 47, 48, '#d9ded9'); F(c, 'x', 0.62, 0.12, 0.16, 21, 48, '#dfe4df');
    for (let k = 0; k < 7; k++) { const q = isoF(0.62, 0.3 + k * 0.23, 40 - (k % 3) * 6); PX(c, q[0], q[1], 'rgba(150,160,165,0.35)'); }
    B(c, 0.62, 0.35, 0.09, 1.3, 2, 18, '#8a9094', { top: '#a7adb1' });
    [['#2a2e3a', 0.5], ['#3e5a8e', 0.7], ['#c0453a', 0.9], ['#3f8a55', 1.1]].forEach(([col, y]) => { const a = isoF(0.66, y, 20), b = isoF(0.66, y + 0.12, 20); P.rect(c, b[0], b[1] - 1, Math.max(1, a[0] - b[0]), 1, col); });
    const e = isoF(0.66, 1.4, 20); P.rect(c, e[0] - 2, e[1] - 2, 4, 2, '#3a3f44'); P.rect(c, e[0] - 2, e[1] - 2, 4, 1, '#c9c2b4');
  };
  DRAW.wboardw = (c) => {
    // whiteboard hung on the back wall, two tiles wide: aluminium frame, marker tray, a magnet or two
    const FR = '#9aa1a6', FRD = '#6f767b', SURF = '#eef1ec';
    B(c, 0.06, 0.0, 1.88, 0.1, 37, 22, FRD, { top: '#c4cacd', left: FRD, right: FR });
    F(c, 'y', 0.1, 0.06, 1.94, 22, 59, FR); F(c, 'y', 0.1, 0.06, 1.94, 58, 59, '#c4cacd');
    F(c, 'y', 0.1, 0.11, 1.89, 25, 57, SURF); F(c, 'y', 0.1, 0.11, 1.89, 56, 57, '#d9ded9');
    for (const x of [0.06, 1.9]) F(c, 'y', 0.1, x, x + 0.04, 22, 59, FRD);
    B(c, 0.28, 0.1, 1.44, 0.1, 2, 20, '#8a9094', { top: '#a7adb1' });
    [['#2a2e3a', 0.4], ['#3e5a8e', 0.58], ['#c0453a', 0.76], ['#3f8a55', 0.94]].forEach(([col, x]) => { const a = isoF(x, 0.15, 22), b = isoF(x + 0.12, 0.15, 22); P.rect(c, a[0], a[1] - 1, Math.max(1, b[0] - a[0]), 1, col); });
    const e = isoF(1.3, 0.15, 22); P.rect(c, e[0] - 2, e[1] - 2, 4, 2, '#3a3f44'); P.rect(c, e[0] - 2, e[1] - 2, 4, 1, '#c9c2b4');
    for (const [x, z, col] of [[0.2, 55, '#e8643c'], [1.78, 54, '#3f8a55']]) { const q = isoF(x, 0.1, z); P.rect(c, q[0] - 1, q[1] - 1, 2, 2, col); }
  };
  DRAW.tvstand = (c, o) => {
    const wc = '#4a3a34', E = o.f === 'E', m = o.ends.indexOf('m') >= 0, p = o.ends.indexOf('p') >= 0, a0 = m ? 0.04 : 0, a1 = p ? 0.96 : 1;
    const ax = E ? 'x' : 'y';
    if (E) B(c, 0.06, a0, 0.44, a1 - a0, 12, 0, wc, { top: sh(wc, 0.18) }); else B(c, a0, 0.06, a1 - a0, 0.44, 12, 0, wc, { top: sh(wc, 0.18) });
    F(c, ax, 0.5, a0 + 0.08, a1 - 0.08, 3, 10, '#1e1a1a'); F(c, ax, 0.5, a0, a1, 0, 2, '#2a2220');
    if (o.k === 1) {
      if (E) { B(c, 0.14, -0.22, 0.07, 1.44, 25, 15, '#18161a', { right: '#18161a' }); B(c, 0.12, 0.42, 0.14, 0.16, 3, 12, '#222'); }
      else { B(c, -0.22, 0.14, 1.44, 0.07, 25, 15, '#18161a', { left: '#18161a' }); B(c, 0.42, 0.12, 0.16, 0.14, 3, 12, '#222'); }
    } else {
      const cx = E ? 0.25 : 0.4, cy = E ? 0.4 : 0.25, col = o.k ? '#e8e4dc' : '#2a2a30';
      B(c, cx, cy, E ? 0.2 : 0.3, E ? 0.3 : 0.2, 4, 12, col, { top: sh(col, 0.08) }); const q = isoF(cx + 0.1, cy + 0.1, 16); PX(c, q[0], q[1], '#6fe0ff');
      const r = isoF(E ? 0.3 : 0.75, E ? 0.75 : 0.3, 12); P.ellipse(c, r[0], r[1] - 1, 3, 1.5, o.k ? '#3a3a40' : '#c84a4a');
    }
  };
  DRAW.claw = (c) => {
    const col = '#d8708a', col2 = '#3fb8b0';
    B(c, 0.12, 0.16, 0.76, 0.66, 24, 0, col, { top: sh(col, 0.2) });
    F(c, 'y', 0.82, 0.58, 0.8, 4, 13, '#2a1a22'); F(c, 'y', 0.82, 0.12, 0.88, 19, 22, col2); F(c, 'y', 0.82, 0.2, 0.4, 8, 14, '#f2e3c0');
    B(c, 0.14, 0.18, 0.72, 0.62, 28, 24, '#33384a', { top: '#3a4256', left: '#2e3446', right: '#262b3a' });
    const rr = SC.rng(41); for (let k = 0; k < 10; k++) { const q = isoF(0.2 + rr() * 0.6, 0.25 + rr() * 0.5, 24); P.ellipse(c, q[0], q[1] - 3, 3, 2.6, ['#e8b04a', '#e87aa0', '#7ac0e0', '#9ad07a', '#f2ecd9'][k % 5]); PX(c, q[0] - 1, q[1] - 4, '#2a2020'); }
    const q = isoF(0.55, 0.5, 52); P.rect(c, q[0], q[1], 1, 12, '#b8bcc0'); P.rect(c, q[0] - 3, q[1] + 12, 7, 1, '#b8bcc0'); P.rect(c, q[0] - 3, q[1] + 12, 1, 3, '#b8bcc0'); P.rect(c, q[0] + 3, q[1] + 12, 1, 3, '#b8bcc0');
    F(c, 'y', 0.8, 0.14, 0.86, 24, 52, 'rgba(190,220,235,0.14)'); F(c, 'y', 0.8, 0.22, 0.3, 30, 50, 'rgba(255,255,255,0.22)');
    B(c, 0.12, 0.16, 0.76, 0.66, 7, 52, col2, { top: sh(col2, 0.2) }); for (let a = 0.18; a < 0.86; a += 0.12) F(c, 'y', 0.82, a, a + 0.05, 54, 57, '#fff2c0');
  };
  DRAW.vending = (c) => {
    const col = '#b8463a';
    B(c, 0.1, 0.12, 0.8, 0.68, 62, 0, col, { top: sh(col, 0.2) });
    const f = (u, v, za, zb, cc) => F(c, 'y', 0.8, u, v, za, zb, cc);
    f(0.14, 0.64, 16, 58, '#1e2a36'); f(0.16, 0.62, 18, 56, '#2f4458');
    for (let r = 0; r < 4; r++) for (let k = 0; k < 5; k++) f(0.19 + k * 0.085, 0.19 + k * 0.085 + 0.05, 21 + r * 9, 26 + r * 9, BOXC[(r * 5 + k) % BOXC.length]);
    for (let r = 0; r < 4; r++) f(0.16, 0.62, 20 + r * 9, 21 + r * 9, '#8a9aa8');
    f(0.68, 0.86, 30, 50, '#2a2a2e'); for (let r = 0; r < 3; r++) for (let k = 0; k < 2; k++) f(0.71 + k * 0.07, 0.74 + k * 0.07, 34 + r * 4, 36 + r * 4, '#c8c8c0');
    f(0.18, 0.6, 5, 11, '#141418'); f(0.68, 0.86, 53, 58, '#f2e3c0'); f(0.16, 0.62, 18, 56, 'rgba(255,255,255,0.06)');
  };
  DRAW.foos = (c, o) => {
    const m = o.ends.indexOf('m') >= 0, p = o.ends.indexOf('p') >= 0, x0 = m ? 0.08 : 0, x1 = p ? 0.92 : 1, wc = '#6b4630';
    if (m) { B(c, 0.12, 0.26, 0.06, 0.06, 14, 0, wc); B(c, 0.12, 0.68, 0.06, 0.06, 14, 0, wc); }
    if (p) { B(c, 0.82, 0.26, 0.06, 0.06, 14, 0, wc); B(c, 0.82, 0.68, 0.06, 0.06, 14, 0, wc); }
    B(c, x0, 0.22, x1 - x0, 0.56, 9, 14, wc, { top: '#7a5236' });
    TOP(c, x0 + (m ? 0.03 : 0), 0.25, x1 - (p ? 0.03 : 0), 0.75, 23, '#3f7a44'); TOP(c, m ? 0.5 : 0.98, 0.25, m ? 0.52 : 1, 0.75, 23.1, '#d8e0c8');
    for (const [x, col] of [[0.3, '#c0453a'], [0.7, '#2f6a9a']]) { LINE(c, isoF(x, 0.16, 26), isoF(x, 0.88, 26), '#c0c4c6'); for (const y of [0.35, 0.5, 0.65]) { const q = isoF(x, y, 24); P.rect(c, q[0] - 1, q[1] - 3, 2, 4, col); } const h = isoF(x, 0.9, 26); P.rect(c, h[0] - 1, h[1], 3, 2, '#1e1a1a'); }
  };
  DRAW.hockey = (c, o) => {
    const m = o.ends.indexOf('m') >= 0, p = o.ends.indexOf('p') >= 0, x0 = m ? 0.08 : 0, x1 = p ? 0.92 : 1;
    B(c, x0 + 0.06, 0.3, x1 - x0 - 0.12, 0.4, 12, 0, '#2a3a4a');
    B(c, x0, 0.2, x1 - x0, 0.6, 5, 12, '#c0453a', { top: '#d0554a' }); TOP(c, x0 + (m ? 0.04 : 0), 0.24, x1 - (p ? 0.04 : 0), 0.76, 17.1, '#e6eef0');
    if (p) TOP(c, 0, 0.24, 0.03, 0.76, 17.2, '#c0453a'); if (m) { const q = isoF(0.55, 0.5, 17); P.ellipse(c, q[0], q[1], 2, 1, '#1e1a1a'); }
    const q = isoF(m ? 0.3 : 0.7, 0.5, 17); P.ellipse(c, q[0], q[1] - 1, 3, 1.6, m ? '#2f6a9a' : '#c0453a'); P.rect(c, q[0] - 1, q[1] - 3, 2, 2, '#f2f2f2');
    TOP(c, m ? 0.98 : 0, 0.24, m ? 1 : 0.02, 0.76, 17.2, '#5a9ad0');
  };

  /* ---- garden + outdoor props */
  const FLOWERS = ['#e87a9a', '#f2d06a', '#f4efe4', '#c86ae0', '#e8643c', '#9ac0f0'];
  const ring = (c, cx, cy, r, col) => { for (let a = 0; a < 6.284; a += 0.45 / r) PX(c, cx + Math.cos(a) * r, cy + Math.sin(a) * r * 0.9, col); };
  const dusk = (c, a) => { c.save(); c.globalCompositeOperation = 'source-atop'; c.fillStyle = 'rgba(26,34,72,' + a + ')'; c.fillRect(-300, -300, 600, 600); c.restore(); };
  function treeArt(c, x, y, seed, s) {
    s = s || 1; const p = isoF(x, y, 0), tr = '#5a3f2e';
    P.rect(c, p[0] - 2, p[1] - 34 * s, 4, 34 * s, tr); P.rect(c, p[0] + 1, p[1] - 34 * s, 1, 34 * s, sh(tr, -0.3)); P.rect(c, p[0] - 2, p[1] - 34 * s, 1, 34 * s, sh(tr, 0.18));
    P.rect(c, p[0] - 4, p[1] - 2, 8, 2, sh(tr, -0.2));
    LINE(c, [p[0], p[1] - 26 * s], [p[0] - 9 * s, p[1] - 40 * s], tr); LINE(c, [p[0] + 1, p[1] - 28 * s], [p[0] + 10 * s, p[1] - 41 * s], tr);
    const cl = [[0, -60, 22, 15], [-13, -50, 15, 11], [13, -49, 15, 10], [-6, -70, 15, 10], [8, -68, 14, 10], [0, -45, 13, 7]];
    for (const [dx, dy, rx, ry] of cl) P.ellipse(c, p[0] + dx * s + 1, p[1] + dy * s + 2, rx * s, ry * s, '#2c4026');
    for (const [dx, dy, rx, ry] of cl) leafy(c, p[0] + dx * s, p[1] + dy * s, rx * s, ry * s, Math.round(rx * ry * 0.2 * s * s), seed + dx * 3 + dy, true);
  }
  DRAW.ptable = (c, o) => {
    const m = ['#2f4a3c', '#3a3d44'][o.v % 2];
    ELL(c, 0.5, 0.5, 0, 0.15, sh(m, -0.35)); B(c, 0.48, 0.48, 0.04, 0.04, 18, 0, m);
    for (const [dx, dy] of [[-0.13, 0], [0.13, 0], [0, -0.13], [0, 0.13]]) LINE(c, isoF(0.5, 0.5, 6), isoF(0.5 + dx, 0.5 + dy, 0), m);
    ELL(c, 0.5, 0.5, 18, 0.36, sh(m, -0.15)); ELL(c, 0.5, 0.5, 19, 0.36, '#d6d0c2'); ELL(c, 0.47, 0.47, 19.5, 0.2, '#e4ded0');
    const q = isoF(0.26, 0.5, 19); P.rect(c, q[0] - 2, q[1] - 6, 4, 6, 'rgba(220,235,235,0.55)'); P.rect(c, q[0] - 1, q[1] - 4, 2, 3, '#f2c97a'); PX(c, q[0], q[1] - 5, '#fff2cc'); P.rect(c, q[0] - 2, q[1] - 7, 4, 1, '#6b5a4a');
  };
  DRAW.tree = (c, o) => treeArt(c, 0.5, 0.5, o.i * 7 + o.j, 1.05);
  DRAW.planter = (c, o) => {
    const wc = '#7a5236', m = o.ends.indexOf('m') >= 0, pe = o.ends.indexOf('p') >= 0, y0 = m ? 0.06 : 0, y1 = pe ? 0.94 : 1;
    B(c, 0.1, y0, 0.72, y1 - y0, 10, 0, wc, { top: '#5a3c28' }); TOP(c, 0.16, y0 + (m ? 0.06 : 0), 0.76, y1 - (pe ? 0.06 : 0), 10, '#3a2a1e');
    F(c, 'x', 0.82, y0, y1, 4, 5, sh(wc, -0.35));
    const rr = SC.rng(o.j * 17 + 5);
    for (let q = 0; q < 11; q++) {
      const x = 0.2 + rr() * 0.5, y = y0 + 0.08 + rr() * (y1 - y0 - 0.16), pp = isoF(x, y, 10), hh = 3 + ((rr() * 5) | 0);
      P.rect(c, pp[0], pp[1] - hh, 1, hh, LEAF[2]); P.ellipse(c, pp[0] - 1, pp[1] - 2, 2, 1.2, LEAF[1]);
      P.ellipse(c, pp[0], pp[1] - hh - 1, 1.8, 1.5, FLOWERS[(rr() * FLOWERS.length) | 0]);
    }
  };
  DRAW.glamp = (c) => {
    const p = isoF(0.5, 0.5, 0);
    P.ellipse(c, p[0], p[1], 4, 2, '#26282c'); P.rect(c, p[0] - 1, p[1] - 40, 2, 40, '#2f3236'); P.rect(c, p[0], p[1] - 40, 1, 40, '#474b51');
    P.rect(c, p[0] - 4, p[1] - 50, 8, 10, '#2f3236'); P.rect(c, p[0] - 3, p[1] - 49, 6, 8, '#f6d48a'); P.rect(c, p[0] - 3, p[1] - 49, 6, 1, '#fff2cc'); P.rect(c, p[0], p[1] - 49, 1, 8, '#2f3236');
    P.poly(c, [[p[0] - 5, p[1] - 50], [p[0] + 5, p[1] - 50], [p[0], p[1] - 55]], '#2f3236');
  };
  DRAW.birdbath = (c) => {
    const p = isoF(0.5, 0.5, 0);
    P.ellipse(c, p[0], p[1], 5, 2.5, '#7a7468'); P.rect(c, p[0] - 2, p[1] - 14, 4, 14, '#a8a294'); P.rect(c, p[0] + 1, p[1] - 14, 1, 14, '#8a8478');
    P.ellipse(c, p[0], p[1] - 15, 9, 4, '#8f897c'); P.ellipse(c, p[0], p[1] - 16, 8, 3.4, '#b8b2a4'); P.ellipse(c, p[0], p[1] - 16, 6, 2.4, '#5f7f98'); PX(c, p[0] - 2, p[1] - 17, '#cfe0ea');
    P.rect(c, p[0] + 4, p[1] - 21, 3, 2, '#6b4a3a'); PX(c, p[0] + 7, p[1] - 21, '#e0a040'); PX(c, p[0] + 5, p[1] - 22, '#6b4a3a'); PX(c, p[0] + 4, p[1] - 19, '#e0a040');
  };
  const ODRAW = {
    stree(c, o) { treeArt(c, 0.5, 0.5, 900 + o.v * 37, 1); dusk(c, 0.2); },
    btree(c, o) { treeArt(c, 0.5, 0.5, 500 + o.v * 41, 1.15); dusk(c, 0.3); },
    lamppost(c) {
      const p = isoF(0.5, 0.5, 0);
      P.ellipse(c, p[0], p[1], 4, 2, '#1f2226'); P.rect(c, p[0] - 2, p[1] - 6, 4, 6, '#2a2d32');
      P.rect(c, p[0] - 1, p[1] - 66, 2, 62, '#2a2d32'); P.rect(c, p[0], p[1] - 66, 1, 62, '#40454c');
      P.rect(c, p[0] - 5, p[1] - 76, 10, 10, '#2a2d32'); P.poly(c, [[p[0] - 6, p[1] - 76], [p[0] + 6, p[1] - 76], [p[0], p[1] - 82]], '#2a2d32');
      P.rect(c, p[0] - 4, p[1] - 75, 8, 8, '#f8dc96'); P.rect(c, p[0] - 4, p[1] - 75, 8, 1, '#fff4d0'); P.rect(c, p[0], p[1] - 75, 1, 8, '#2a2d32');
    },
    bench(c, o) { DRAW.bench(c, o); dusk(c, 0.18); },
    bikerack(c) {
      for (const x of [0.22, 0.78]) { const a = isoF(x, 0.32, 0), b = isoF(x, 0.68, 0); LINE(c, a, [a[0], a[1] - 11], '#8a8e94'); LINE(c, b, [b[0], b[1] - 11], '#8a8e94'); LINE(c, [a[0], a[1] - 11], [b[0], b[1] - 11], '#9aa0a6'); }
      const w1 = isoF(0.12, 0.56, 6), w2 = isoF(0.88, 0.56, 6), fc = '#3f8a86';
      ring(c, w1[0], w1[1], 5.5, '#1e1e22'); ring(c, w2[0], w2[1], 5.5, '#1e1e22'); PX(c, w1[0], w1[1], '#9aa0a6'); PX(c, w2[0], w2[1], '#9aa0a6');
      const sp = isoF(0.4, 0.56, 16), hb = isoF(0.76, 0.56, 19), cr = isoF(0.45, 0.56, 6);
      LINE(c, w1, cr, fc); LINE(c, cr, sp, fc); LINE(c, sp, hb, fc); LINE(c, hb, w2, fc); LINE(c, cr, [hb[0] - 2, hb[1] + 3], fc); LINE(c, w1, sp, fc);
      P.rect(c, sp[0] - 2, sp[1] - 1, 4, 1, '#2a2220'); P.rect(c, hb[0] - 1, hb[1] - 2, 3, 1, '#2a2220');
      dusk(c, 0.16);
    },
    mailbox(c) {
      B(c, 0.36, 0.38, 0.28, 0.24, 18, 0, '#2f5a8a', { top: '#3f6a9a' }); ELL(c, 0.5, 0.5, 18, 0.15, '#3f6a9a');
      F(c, 'y', 0.62, 0.4, 0.6, 12, 13, '#1e2a3a'); const q = isoF(0.5, 0.62, 8); P.rect(c, q[0] - 2, q[1], 4, 2, '#e8e2d6');
      dusk(c, 0.16);
    },
    aboard(c) {
      const a = isoF(0.3, 0.5, 0), b = isoF(0.7, 0.5, 0), t = isoF(0.5, 0.5, 26);
      P.poly(c, [[a[0], a[1]], [b[0], b[1]], [t[0] + 4, t[1]], [t[0] - 4, t[1]]], '#5a3b27');
      P.poly(c, [[a[0] + 2, a[1] - 3], [b[0] - 2, b[1] - 3], [t[0] + 3, t[1] + 3], [t[0] - 3, t[1] + 3]], '#2f3430');
      for (let k = 0; k < 4; k++) P.rect(c, t[0] - 2 - (k & 1), t[1] + 7 + k * 4, 5 + (k & 1) * 2, 1, k ? '#efe6d0' : '#e8c46a');
      const q = [t[0] - 1, t[1] + 6]; P.rect(c, q[0] - 1, q[1] - 2, 3, 2, '#e89a8a');
    },
    shrub(c, o) {
      const p = isoF(0.5, 0.5, 0); pot(c, p, 6, 8, POTS[o.v % 4]); leafy(c, p[0], p[1] - 16, 9, 8, 30, 77 + o.v, true);
      for (let k = 0; k < 4; k++) PX(c, p[0] - 5 + k * 3, p[1] - 18 + (k & 1) * 4, FLOWERS[(k + o.v) % FLOWERS.length]);
      dusk(c, 0.12);
    },
    bin(c) {
      const p = isoF(0.5, 0.5, 0); P.ellipse(c, p[0], p[1], 5, 2.5, '#1e2a24'); P.rect(c, p[0] - 5, p[1] - 15, 10, 15, '#2f4a3c'); P.rect(c, p[0] + 2, p[1] - 15, 3, 15, '#263c30');
      P.ellipse(c, p[0], p[1] - 15, 5.5, 2.6, '#3f5a4c'); P.ellipse(c, p[0], p[1] - 15, 4, 1.8, '#1a1e1c'); dusk(c, 0.14);
    },
  };

  /* animated screens (cabinets, TVs) */
  function screenArt(c, ax, k, a0, a1, z0, z1, kd, fr) {
    const f = (u, v, za, zb, col) => F(c, ax, k, a0 + (a1 - a0) * u, a0 + (a1 - a0) * v, z0 + (z1 - z0) * za, z0 + (z1 - z0) * zb, col);
    const rr = SC.rng(kd * 7 + 3);
    if (kd === 0) {            // Bean Maze: caramel maze, sugar cubes, a coffee bean and a milk blob
      f(0, 1, 0, 1, '#1a120e');
      for (const [u, v, w, h] of [[0.05, 0.05, 0.9, 0.06], [0.05, 0.89, 0.9, 0.06], [0.05, 0.05, 0.06, 0.9], [0.89, 0.05, 0.06, 0.9], [0.25, 0.32, 0.18, 0.06], [0.57, 0.32, 0.18, 0.06], [0.25, 0.6, 0.06, 0.2], [0.69, 0.6, 0.06, 0.2], [0.44, 0.52, 0.12, 0.06]]) f(u, u + w, v, v + h, '#c98a4a');
      for (let n = 0; n < 6; n++) if ((n + fr) % 6) f(0.17 + n * 0.12, 0.2 + n * 0.12, 0.18, 0.22, '#f4efe4');
      const px = 0.14 + ((fr * 0.18) % 0.7); f(px, px + 0.1, 0.15, 0.25, '#8a5430'); f(px + 0.045, px + 0.055, 0.15, 0.25, '#3a2014');
      const gx = 0.74 - fr * 0.05; f(gx, gx + 0.1, 0.72, 0.84, '#f2ede0'); f(gx + 0.02, gx + 0.04, 0.77, 0.8, '#3a3a6a'); f(gx + 0.06, gx + 0.08, 0.77, 0.8, '#3a3a6a');
    } else if (kd === 1) {     // Latte Line: a creamy line that grows as it sips coffee beans
      f(0, 1, 0, 1, '#14241c');
      const body = [[0.18, 0.3], [0.28, 0.3], [0.38, 0.3], [0.48, 0.3], [0.48, 0.42], [0.48, 0.54], [0.58, 0.54], [0.68, 0.54]].slice(0, 5 + fr);
      body.forEach(([u, v], n) => f(u, u + 0.09, v, v + 0.1, n === body.length - 1 ? '#f4efe4' : (n & 1 ? '#c9a06a' : '#e2c89a')));
      f(0.78, 0.86, 0.54, 0.64, '#7a4a2a'); f(0.815, 0.825, 0.54, 0.64, '#3a2014');
      f(0.1, 0.4, 0.86, 0.9, '#3a6a4a'); f(0.6, 0.9, 0.86, 0.9, '#3a6a4a');
    } else if (kd === 2) {     // Saucer Smash: rows of biscuits, a saucer paddle, a sugar-cube ball
      f(0, 1, 0, 1, '#1c1630');
      for (let r = 0; r < 3; r++) for (let n = 0; n < 5; n++) if ((r * 5 + n + fr) % 7) f(0.07 + n * 0.175, 0.22 + n * 0.175, 0.7 - r * 0.11, 0.78 - r * 0.11, ['#e86a4a', '#e0b04a', '#5ab06a'][r]);
      const bx = 0.32 + 0.12 * Math.sin(fr * 1.6); f(bx, bx + 0.3, 0.06, 0.1, '#e8e2d6'); f(bx + 0.06, bx + 0.24, 0.1, 0.13, '#b8b0a2');
      f(0.46 + (fr & 1) * 0.08, 0.52 + (fr & 1) * 0.08, 0.28 + fr * 0.06, 0.34 + fr * 0.06, '#f4efe4');
    } else if (kd === 3) {
      f(0, 1, 0, 1, '#4a9a4a'); f(0, 1, 0.66, 1, '#86b8e0'); f(0, 1, 0.62, 0.68, '#5a7a4a');
      for (let b = 0; b < 6; b++) { const w = 0.12 + b * 0.07; f(0.5 - w, 0.5 + w, 0.6 - b * 0.1, 0.66 - b * 0.1, '#6e6e74'); if ((b + fr) % 2) f(0.49, 0.51, 0.6 - b * 0.1, 0.64 - b * 0.1, '#f2f2f2'); }
      f(0.38 + (fr & 1) * 0.03, 0.48 + (fr & 1) * 0.03, 0.1, 0.2, '#d83a3a'); f(0.55 - (fr & 2) * 0.02, 0.63, 0.32, 0.4, '#3a7ad8'); f(0.45, 0.5, 0.42, 0.47, '#f2d04a');
    } else {
      f(0, 1, 0, 1, '#c07a5a'); f(0, 1, 0.5, 1, '#e0a070'); f(0, 1, 0, 0.2, '#5a3a3a');
      f(0.05, 0.45, 0.88, 0.94, '#f2d04a'); f(0.55, 0.95 - fr * 0.04, 0.88, 0.94, '#f2d04a');
      const d = (fr & 1) * 0.05; f(0.25 + d, 0.37 + d, 0.2, 0.62, '#2f4a8a'); f(0.27 + d, 0.35 + d, 0.62, 0.72, '#f2c8a0'); f(0.6 - d, 0.72 - d, 0.2, 0.62, '#a83a3a'); f(0.62 - d, 0.7 - d, 0.62, 0.72, '#c89870');
      if (fr % 2) f(0.37 + d, 0.5, 0.45, 0.5, '#2f4a8a');
    }
    f(0, 1, 0.92, 1, 'rgba(255,255,255,0.06)');
  }
  const screenSprite = (o, fr) => {
    const tv = o.t === 'tvstand', E = o.f === 'E', kd = tv ? (E ? 3 : 4) : o.v % 3;
    return P.sprite('scr|' + o.t + o.f + kd + '|' + fr, 64, 132, 32, 96, (c) => {
      if (!tv) screenArt(c, E ? 'x' : 'y', 0.8, 0.22, 0.78, 31, 48, kd, fr);
      else if (E) screenArt(c, 'x', 0.21, -0.18, 1.18, 17, 39, kd, fr); else screenArt(c, 'y', 0.21, -0.18, 1.18, 17, 39, kd, fr);
    });
  };

  /* things on tables: laptops, books, cups; game boards */
  function laptopSprite(f, v) {
    return P.sprite('lap|' + f + v, 40, 40, 20, 28, (c) => {
      const col = ['#a3a7ad', '#4a4c54', '#c9b8a8', '#8a9aa0'][v % 4], ns = f === 'N' || f === 'S';
      const bw = ns ? 0.26 : 0.18, bd = ns ? 0.18 : 0.26, scr = '#bfe0ee';
      const base = () => { B(c, -bw / 2, -bd / 2, bw, bd, 1, 0, sh(col, -0.15), { top: col }); TOP(c, -bw / 2 + 0.03, -bd / 2 + 0.03, bw / 2 - 0.03, bd / 2 - 0.03, 1, sh(col, -0.22)); };
      if (f === 'S') { base(); B(c, -bw / 2, bd / 2 - 0.02, bw, 0.025, 10, 1, col, { left: col }); const q = isoF(0, bd / 2, 6); PX(c, q[0], q[1], '#f2f2f2'); }
      else if (f === 'E') { base(); B(c, bw / 2 - 0.02, -bd / 2, 0.025, bd, 10, 1, col, { right: sh(col, -0.1) }); const q = isoF(bw / 2, 0, 6); PX(c, q[0], q[1], '#f2f2f2'); }
      else if (f === 'N') { B(c, -bw / 2, -bd / 2, bw, 0.025, 10, 1, col, { left: scr }); F(c, 'y', -bd / 2 + 0.025, -bw / 2 + 0.03, bw / 2 - 0.03, 3, 10, '#9fd0e4'); for (let z = 4; z < 10; z += 2) F(c, 'y', -bd / 2 + 0.025, -bw / 2 + 0.05, bw / 2 - 0.08 - (z % 4) * 0.02, z, z + 1, '#e8f6fa'); base(); }
      else { B(c, -bw / 2, -bd / 2, 0.025, bd, 10, 1, col, { right: scr }); F(c, 'x', -bw / 2 + 0.025, -bd / 2 + 0.03, bd / 2 - 0.03, 3, 10, '#9fd0e4'); for (let z = 4; z < 10; z += 2) F(c, 'x', -bw / 2 + 0.025, -bd / 2 + 0.05, bd / 2 - 0.08 - (z % 4) * 0.02, z, z + 1, '#e8f6fa'); base(); }
    });
  }
  function booksSprite(f, v) {
    return P.sprite('bk|' + f + v, 40, 30, 20, 18, (c) => {
      const ns = f === 'N' || f === 'S', w = ns ? 0.26 : 0.18, d = ns ? 0.18 : 0.26, cv = BOOKC[v % 12];
      B(c, -w / 2, -d / 2, w, d, 1, 0, cv, { top: cv }); TOP(c, -w / 2 + 0.015, -d / 2 + 0.015, w / 2 - 0.015, d / 2 - 0.015, 1.5, '#f4efe2');
      if (ns) TOP(c, -0.008, -d / 2 + 0.015, 0.008, d / 2 - 0.015, 1.6, '#cfc6b4'); else TOP(c, -w / 2 + 0.015, -0.008, w / 2 - 0.015, 0.008, 1.6, '#cfc6b4');
      const ox = ns ? 0.2 : 0, oy = ns ? 0 : 0.2; B(c, ox - 0.07, oy - 0.05, 0.14, 0.1, 2, 0, BOOKC[(v + 4) % 12]); B(c, ox - 0.06, oy - 0.045, 0.12, 0.09, 2, 2, BOOKC[(v + 7) % 12]);
    });
  }
  function boardSprite(kd, axis) {
    return P.sprite('brd|' + kd + axis, 48, 32, 24, 16, (c) => {
      const S = 0.27, chess = kd !== 'checkers';
      const L = chess ? ['#ead9b4', '#8a5a3a'] : ['#d9c49a', '#3a2c26'];
      for (let py = -12; py < 12; py++) for (let px = -20; px < 20; px++) {
        const a = (px + 0.5) / 24, b = (py + 0.5) / 12, x = (a + b) / 2, y = (b - a) / 2;
        if (Math.abs(x) > S + 0.035 || Math.abs(y) > S + 0.035) continue;
        let col = '#4a2e1e';
        if (Math.abs(x) <= S && Math.abs(y) <= S) { const cx = Math.min(7, Math.floor((x + S) / (2 * S) * 8)), cy = Math.min(7, Math.floor((y + S) / (2 * S) * 8)); col = L[(cx + cy) & 1]; }
        c.fillStyle = col; c.fillRect(px, py, 1, 1);
      }
      for (let r = 0; r < 8; r++) for (let q = 0; q < 8; q++) {
        const rank = r, file = q; let side = -1;
        if (chess) { if (rank <= 1) side = 0; else if (rank >= 6) side = 1; }
        else if ((rank + file) & 1) { if (rank <= 2) side = 0; else if (rank >= 5) side = 1; }
        if (side < 0) continue;
        const u = -S + (file + 0.5) * (2 * S / 8), v = -S + (rank + 0.5) * (2 * S / 8);
        const x = axis === 'NS' ? u : v, y = axis === 'NS' ? v : u, p = isoF(x, y, 0);
        const dark = side === 0, col = chess ? (dark ? '#2b2320' : '#f4ecda') : (dark ? '#241c1c' : '#c0392b');
        if (chess) { P.rect(c, p[0], p[1] - 2, 1, 2, col); if (rank === 0 || rank === 7) P.rect(c, p[0], p[1] - 3, 1, 1, col); }
        else { P.rect(c, p[0] - 1, p[1] - 1, 2, 1, col); PX(c, p[0], p[1] - 1, sh(col, 0.35)); }
      }
    });
  }

  /* ================================================================== OUTDOOR PROPS */
  const OUTS_PROPS = [];
  const oprop = (t, x, y, o) => OUTS_PROPS.push(Object.assign({ t, x, y, i: Math.floor(x), j: Math.floor(y), v: 0 }, o || {}));
  TREES_S.forEach(([x, y], k) => oprop('stree', x - 0.5, y - 0.5, { v: k, shadow: [26, 12, 6, 3] }));
  for (const x of [6, 18.7, 26, 33]) oprop('lamppost', x - 0.5, H + 1.95, { shadow: [5, 2.5, 0, 0], light: true });
  oprop('bench', 9.9, H + 0.6, { f: 'S', ends: 'm', k: 0 }); oprop('bench', 10.9, H + 0.6, { f: 'S', ends: 'p', k: 1 });
  oprop('bikerack', 19.2, H + 0.55); oprop('mailbox', 4.0, H + 0.55); oprop('bin', 24.1, H + 1.85);
  oprop('shrub', 13.05, H + 0.2, { v: 0 }); oprop('shrub', 15.95, H + 0.2, { v: 2 }); oprop('aboard', 16.9, H + 0.6);
  [[43.6, 3.5], [44.2, 11.6], [43.3, 21.8], [44.6, 27.2]].forEach(([x, y], k) => oprop('btree', x - 0.5, y - 0.5, { v: k, shadow: [30, 14, 6, 3] }));
  for (const y of [7.5, 17.5]) oprop('lamppost', W + 2.2, y - 0.5, { shadow: [5, 2.5, 0, 0], light: true });
  oprop('bench', W + 1.05, 12.6, { f: 'E', ends: 'm', k: 0 }); oprop('bench', W + 1.05, 13.6, { f: 'E', ends: 'p', k: 1 });
  [[4.5, -3.6], [15.5, -4.2], [25.5, -3.4], [34.5, -4.4], [-3.6, 3.5], [-4.2, 12.5], [-3.4, 23.5]].forEach(([x, y], k) => oprop('btree', x - 0.5, y - 0.5, { v: 10 + k, back: true, shadow: [30, 14, 6, 3] }));

  /* ================================================================== DRAWABLES */
  const EMPTY = { viewer: null, sitters: null, sleepers: null, games: null };
  let ST = EMPTY, NOW = 0, lastView = null, ready = false;
  const getM = (m, k) => (m ? (typeof m.get === 'function' ? m.get(k) : m[k]) : null);
  const ALL = [], ALL_A = [];                    // drawables downstairs / in the attic
  let TGT = null;                                 // where addD puts drawables: ALL (downstairs) or ALL_A (attic)
  const addD = (d, layer, px, py, ex, draw) => (TGT || ALL).push({ d, layer, draw, bx0: px - ex[0], by0: py - ex[1], bx1: px + ex[2], by1: py + ex[3] });
  const TEXT = [32, 96, 32, 36], BEXT = [64, 60, 64, 50], TREX = [56, 112, 56, 30], OEXT = [40, 110, 72, 40];

  /* ---- wall cut-away. Walls drop to a stub only while you are in a room they would hide (never by
     distance), with a short fade and a little hysteresis in doorways so nothing pops while you walk.
     In the long hall only the stretch of wall next to you drops. */
  const zF = (i, j) => (inb(i, j) && kind[idx(i, j)] !== K_WALL && kind[idx(i, j)] !== K_DOOR) ? zone[idx(i, j)] : 0;
  const frontOf = (i, j) => {
    const s = new Set(), own = [zF(i, j + 1), zF(i + 1, j)];
    for (const [a, b] of [[i, j - 1], [i - 1, j], [i - 1, j - 1]]) { const z = zF(a, b); if (z) s.add(z); }
    for (const [a, b] of [[1, 2], [2, 1], [2, 2]]) { const z = zF(i - a, j - b); if (z && own.indexOf(z) < 0) s.add(z); }
    return s;
  };
  function frontOfOuter(side, n) {
    const s = new Set(), pts = side === 'S' ? [[n, H - 1], [n - 1, H - 1], [n - 1, H - 2], [n - 2, H - 2], [n - 2, H - 3], [n - 3, H - 3]]
      : [[W - 1, n], [W - 1, n - 1], [W - 2, n - 1], [W - 2, n - 2], [W - 3, n - 2], [W - 3, n - 3]];
    for (const [a, b] of pts) { const z = zF(a, b); if (z) s.add(z); }
    return s;
  }
  const HALL_SEGS = [[0, 11], [18, 31], [32, 35], [36, 39]];
  const hallSeg = (i) => { for (const sg of HALL_SEGS) if (i >= sg[0] && i <= sg[1]) return sg; return [i, i]; };
  const CUTS = [], CUTAT = new Map(), FADE = 0.22;
  const mkCut = (key, fo, seg) => { const w = { fo, seg, t: 0, on: false }; CUTS.push(w); if (key) CUTAT.set(key, w); return w; };
  let cutRoom = 0, lastNow = -1, lastVX = 0, lastVY = 0;
  function roomAt(x, y) {                 // the room you are clearly inside (0 while in a doorway / on a boundary)
    let z = 0;
    for (const [dx, dy] of [[-0.28, -0.28], [0.28, -0.28], [-0.28, 0.28], [0.28, 0.28]]) {
      const i = Math.floor(x + dx), j = Math.floor(y + dy);
      if (!inb(i, j)) continue;
      const k = kind[idx(i, j)];
      if (k === K_WALL) continue;
      if (k === K_DOOR) return 0;
      const q = zone[idx(i, j)];
      if (!q || (z && q !== z)) return 0;
      z = q;
    }
    return z;
  }
  function updateCuts(now) {
    const v = ST.viewer;
    let dt = lastNow < 0 ? 1 : (now - lastNow) / 1000; lastNow = now;
    if (!(dt >= 0)) dt = 0; if (dt > 0.25) dt = 0.25;
    let snap = false;
    if (!v || !isFinite(v.x) || !isFinite(v.y)) cutRoom = 0;
    else {
      if (!cutRoom || Math.abs(v.x - lastVX) + Math.abs(v.y - lastVY) > 2.5) snap = true;
      lastVX = v.x; lastVY = v.y;
      const z = roomAt(v.x, v.y);
      if (z) cutRoom = z; else if (snap || !cutRoom) cutRoom = zoneIdx(v.x, v.y);
    }
    for (const w of CUTS) {
      let on = false;
      if (cutRoom && w.fo.has(cutRoom)) {
        if (cutRoom !== ZH) on = true;
        else { const m = w.on ? 1 : 0; on = v.x >= w.seg[0] - 5.5 - m && v.x <= w.seg[1] + 1.5 + m; }
      }
      w.on = on;
      const tg = on ? 1 : 0;
      w.t = snap ? tg : w.t < tg ? Math.min(tg, w.t + dt / FADE) : Math.max(tg, w.t - dt / FADE);
    }
  }
  function fadeBlit(ctx, w, full, cut, px, py) {
    const t = w.t;
    if (t <= 0.002) { P.blit(ctx, full(), px, py); return; }
    if (cut) P.blit(ctx, cut(), px, py);
    if (t < 0.998) { const a = ctx.globalAlpha; ctx.globalAlpha = a * (1 - t); P.blit(ctx, full(), px, py); ctx.globalAlpha = a; }
  }
  // tree canopies go see-through while you stand behind them
  function seeThrough(bx, by, d) {
    const v = ST.viewer; if (!v || v.x + v.y >= d) return 1;
    const q = iso(v.x, v.y);
    return (q[0] + 8 > bx - 34 && q[0] - 8 < bx + 34 && q[1] > by - 92 && q[1] - 46 < by - 26) ? 0.45 : 1;
  }
  const spr = (key, fn) => P.sprite(key, 64, 132, 32, 96, fn);
  const SNACKC = { chips: '#e0b04a', choc: '#7a3b2e', gummy: '#e86a8a', cookie: '#c98a4a', soda: '#c0453a', juice: '#e8843c', nuts: '#b8864a', mochi: '#f2c8d8' };
  function snackAt(ctx, q, id) {
    const col = SNACKC[id] || '#d9a84a';
    P.rect(ctx, q[0] - 2, q[1] - 4, 5, 4, col); P.rect(ctx, q[0] - 2, q[1] - 4, 5, 1, sh(col, 0.3)); P.rect(ctx, q[0] + 2, q[1] - 4, 1, 4, sh(col, -0.25)); PX(ctx, q[0], q[1] - 2, '#f4efe4');
  }
  function itemsFor(ctx, s) {
    const si = getM(ST.sitters, s.id); if (!si || !s.table) return;
    const t = s.table, Fv = FV[s.facing], h = hash(s.i * 7 + 1, s.j * 13 + 5);
    if (si.studying) { const p = iso(t.x, t.y, t.z); P.blit(ctx, h < 0.62 ? laptopSprite(s.facing, (h * 40) | 0) : booksSprite(s.facing, (h * 97) | 0), p[0], p[1]); }
    if (si.item === 'cup') { const q = iso(t.x - Fv[1] * 0.22, t.y + Fv[0] * 0.22, t.z); cupAt(ctx, q, h < 0.5 ? '#f2ede4' : '#e8dcc6'); }
    if (si.snack) { const q = iso(t.x + Fv[1] * 0.24, t.y - Fv[0] * 0.24, t.z); snackAt(ctx, q, si.snack); }
  }
  function buildDrawables() {
    for (const o of OB) {
      const [px, py] = iso(o.i, o.j);
      TGT = inA(o.i, o.j) ? ALL_A : ALL;
      if (o.t === 'secret') { secretDrawable(); continue; }
      if (o.t === 'stairs') { let ss = null; addD(o.i + o.j + 1 + (o.dd || 0), 0, px, py, [90, 50, 40, 140], (ctx) => P.blit(ctx, ss || (ss = P.sprite('obj|stairs', 130, 190, 90, 50, stairsArt)), px, py)); continue; }
      if (o.seat) {
        const k = 'seat|' + o.t + '|' + o.f + '|' + o.v + '|' + o.arms, d = o.i + o.j + 1;
        let s0 = null, s2 = null;
        addD(d, 0, px, py, TEXT, (ctx) => P.blit(ctx, s0 || (s0 = spr(k + '|0', (c) => drawSeat(c, o, 0))), px, py));
        if (seatHasFront(o)) addD(d, 2, px, py, TEXT, (ctx) => P.blit(ctx, s2 || (s2 = spr(k + '|2', (c) => drawSeat(c, o, 2))), px, py));
        continue;
      }
      if (o.t === 'bed') {
        const S = bedSprites(o), b = o.bed;
        const hx = b.dir === 'S' ? b.i + 0.5 : b.i + 0.3, hy = b.dir === 'S' ? b.j + 0.3 : b.j + 0.5, hp = iso(hx, hy);
        const BK = new Map(), spot = posterSpot(b);
        addD(o.i + o.j + 2 - 0.02, 0, px, py, BEXT, (ctx) => {
          P.blit(ctx, S.base, px, py);
          const sl = getM(ST.sleepers, b.id), dc = getM(ST.bedDecor, b.id), bc = dc ? BLANKET_C.get(dc.blanket) : null;
          if (sl && SC.chars && SC.chars.drawLying) SC.chars.drawLying(ctx, sl.look, hp[0], hp[1], bc ? { dir: b.dir, z: Z.bed, t: NOW / 1000, blanket: bc } : { dir: b.dir, z: Z.bed, t: NOW / 1000 });
          else P.blit(ctx, bc ? (BK.get(bc) || BK.set(bc, bedSprites(o, bc).blanket).get(bc)) : S.blanket, px, py);
          P.blit(ctx, S.foot, px, py);
        });
        addD(spot.d, 0, px, py, [40, 80, 40, 10], (ctx) => {          // the poster above a decorated bed (fades with a cut wall)
          const dc = getM(ST.bedDecor, b.id); if (!dc || !POSTER_BY.has(dc.poster)) return;
          const w = spot.cut ? CUTAT.get(spot.cut) : null, a = w ? 1 - w.t : 1; if (a < 0.03) return;
          const pa = ctx.globalAlpha; ctx.globalAlpha = pa * a; P.blit(ctx, posterSprite(dc.poster, spot.type), px, py); ctx.globalAlpha = pa;
        });
        continue;
      }
      if (o.t === 'wboardw') {          // wall board: frame sprite, then the live drawing (state.board) on the y-plane
        let ws = null;
        const wsp = () => ws || (ws = P.sprite('obj|wboardw', 112, 132, 40, 96, (c) => DRAW.wboardw(c, o)));
        const Y = o.j + 0.1, xa = o.i + 0.11, xb = o.i + 1.89, z0 = 25, z1 = 57;
        addD(o.i + o.j + 1, 0, px, py, BEXT, (ctx) => {
          P.blit(ctx, wsp(), px, py);
          const tex = ST.board;
          if (!tex || !tex.width) return;
          ctx.save();
          ctx.transform((xb - xa) * 24 / tex.width, (xb - xa) * 12 / tex.width, 0, (z1 - z0) / tex.height, Math.round((xa - Y) * 24), Math.round((xa + Y) * 12 - z1));
          ctx.imageSmoothingEnabled = false; ctx.drawImage(tex, 0, 0);
          ctx.restore();
        });
        continue;
      }
      if (o.t === 'wboard') {
        let ws = null;
        const wsp = () => ws || (ws = P.sprite('obj|wboard', 112, 132, 64, 96, (c) => DRAW.wboard(c, o)));
        const X = o.i + 0.62, y0 = o.j + 0.14, y1 = o.j + 1.86, z0 = 22, z1 = 47;
        addD(o.i + o.j + 2, 0, px, py, BEXT, (ctx) => {
          P.blit(ctx, wsp(), px, py);
          const tex = ST.board;
          if (!tex || !tex.width) return;
          ctx.save();
          ctx.transform((y1 - y0) * 24 / tex.width, -(y1 - y0) * 12 / tex.width, 0, (z1 - z0) / tex.height, Math.round((X - y1) * 24), Math.round((X + y1) * 12 - z1));
          ctx.imageSmoothingEnabled = false; ctx.drawImage(tex, 0, 0);
          ctx.restore();
        });
        continue;
      }
      if (o.t === 'plantTall' && o.i === 12 && o.j === 19) {          // the lobby corner: a decorated tree in winter
        let ts = null; treeAt = o;
        const tsp = () => ts || (ts = spr('obj|plantTall|12,19', (c) => DRAW[o.t](c, o)));
        addD(o.i + o.j + 1, 0, px, py, TREX, (ctx) => { if (SEASON === 'winter') drawWinterTree(ctx, o); else P.blit(ctx, tsp(), px, py); });
        continue;
      }
      const key = 'obj|' + o.t + '|' + o.i + ',' + o.j;
      let sc = null;
      const sp = () => sc || (sc = spr(key, (c) => DRAW[o.t](c, o)));
      const d = o.i + o.j + 1 + (o.dd || 0);
      if (o.t === 'tree') {
        const tsp = () => sc || (sc = P.sprite(key, 112, 150, 56, 120, (c) => DRAW.tree(c, o)));
        addD(d, 0, px, py, TREX, (ctx) => { const a = seeThrough(px, py + 12, d), pa = ctx.globalAlpha; ctx.globalAlpha = pa * a; P.blit(ctx, tsp(), px, py); ctx.globalAlpha = pa; });
      } else if (o.gt) {
        const gt = gameTables.find((g) => g.id === o.gt);
        addD(d, 0, px, py, TEXT, (ctx) => {
          P.blit(ctx, sp(), px, py);
          const g = getM(ST.games, gt.id);
          if (g) { const q = iso(o.i + 0.5, o.j + 0.5, 20); P.blit(ctx, boardSprite(g.kind === 'checkers' ? 'checkers' : 'chess', o.axis), q[0], q[1]); }
          for (const s of (o.tseats || [])) itemsFor(ctx, s);
        });
      } else if (o.tseats) {
        addD(d, 0, px, py, TEXT, (ctx) => { P.blit(ctx, sp(), px, py); for (const s of o.tseats) itemsFor(ctx, s); });
      } else if (o.t === 'arcade' || (o.t === 'tvstand' && o.k === 1)) {
        const ph = (o.i * 3 + o.j) % 4, fr = [];
        addD(d, 0, px, py, TEXT, (ctx) => { P.blit(ctx, sp(), px, py); const f = (Math.floor(NOW / 420) + ph) % 4; P.blit(ctx, fr[f] || (fr[f] = screenSprite(o, f)), px, py); });
      } else addD(d, 0, px, py, TEXT, (ctx) => P.blit(ctx, sp(), px, py));
    }
    TGT = null;
    // interior walls + door lintels
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
      const t = kind[idx(i, j)];
      if (t !== K_WALL && t !== K_DOOR) continue;
      const [px, py] = iso(i, j), w = mkCut(i + ',' + j, frontOf(i, j), hallSeg(i));
      if (t === K_WALL) {
        const s = wallShape(i, j), ws = [null, null];
        const full = () => ws[0] || (ws[0] = wallSprite(s, false)), cut = () => ws[1] || (ws[1] = wallSprite(s, true));
        addD(i + j + 1, 0, px, py, TEXT, (ctx) => fadeBlit(ctx, w, full, cut, px, py));
      } else { let ls = null; const full = () => ls || (ls = lintelSprite(i, j)); addD(i + j + 1, 0, px, py, TEXT, (ctx) => fadeBlit(ctx, w, full, null, px, py)); }
    }
    // front outer walls (south + east), one segment per tile
    const seg = (sg, px, py, d) => {
      const full = () => outerSprite(sg, false), cut = () => outerSprite(sg, true);      // cached by key, which has the season
      if (sg.k === 'hedge') { addD(d, 0, px, py, OEXT, (ctx) => P.blit(ctx, full(), px, py)); return; }
      const w = mkCut('O' + sg.side + sg.n, sg.fo, sg.side === 'E' ? [W - 1, W] : [sg.n, sg.n]);
      addD(d, 0, px, py, OEXT, (ctx) => fadeBlit(ctx, w, full, cut, px, py));
    };
    for (let i = 0; i < W; i++) {
      if (i === ENTRANCE[0] + 1) continue;
      const k = i >= 32 ? 'hedge' : i === ENTRANCE[0] ? 'door' : WIN_S[i] ? 'win' : 'brick';
      const sg = { side: 'S', n: i, x0: i === 0 ? -OT : 0, x1: i === W - 1 ? 1.5 : 1, k, g: WIN_S[i] };
      sg.fo = frontOfOuter('S', i); if (k === 'door') for (const z of frontOfOuter('S', i + 1)) sg.fo.add(z);
      const [px, py] = iso(i, H);
      seg(sg, px, py, k === 'door' ? ENTRANCE[1] + H + 0.5 : i + H + 1);
    }
    for (let j = 0; j < H; j++) {
      const k = j >= 24 ? 'hedge' : WIN_E[j] ? 'win' : 'brick';
      const sg = { side: 'E', n: j, y0: j === 0 ? -OT : 0, x1: 1, k, g: WIN_E[j], fo: frontOfOuter('E', j) };
      const [px, py] = iso(W, j);
      seg(sg, px, py, W + j + 1);
    }
    // outdoor props (street, lawns); the ones behind the back walls draw first
    for (const o of OUTS_PROPS) {
      const [px, py] = iso(o.x, o.y), d = o.back ? -2e6 + o.x + o.y : o.x + o.y + 1, tall = o.t === 'stree' || o.t === 'btree';
      let sc = null;
      const sp = () => sc || (sc = P.sprite('out|' + o.t + '|' + o.x + ',' + o.y, tall ? 112 : 72, 150, tall ? 56 : 36, 120, (c) => ODRAW[o.t](c, o)));
      if (tall && !o.back) addD(d, 0, px, py, TREX, (ctx) => { const a = seeThrough(px, py + 12, d), pa = ctx.globalAlpha; ctx.globalAlpha = pa * a; P.blit(ctx, sp(), px, py); ctx.globalAlpha = pa; });
      else addD(d, 0, px, py, tall ? TREX : OEXT, (ctx) => P.blit(ctx, sp(), px, py));
    }
    TGT = null; atticDrawables();
    const big = (o, d) => ALL.push({ d, layer: 0, draw: (ctx) => blitPart(ctx, o, lastView), bx0: o.x0, by0: o.y0, bx1: o.x0 + o.cv.width, by1: o.y0 + o.cv.height });
    big(northW, -1e6); big(westW, -1e6 + 1);
  }

  /* ================================================================== LIGHTING */
  const WARM = '255,200,120', LX0 = -(H + 1) * 24 - 8, LY0 = -110, LX1 = (W + 2) * 24 + 48, LY1 = (W + H + 4) * 12;
  let lightCv = null;
  const POOLS = [], HALOS = [], STRANDS = [], BULBS = [], DYN = [], STRANDCV = [];
  const rgbOf = (h) => { const n = parseInt(h.slice(1), 16); return (n >> 16) + ',' + ((n >> 8) & 255) + ',' + (n & 255); };
  function pool(c, x, y, r, rgb, a) { const p = isoF(x, y, 0); for (let b = 0; b < 4; b++) { const k = 1 - b * 0.24; P.ellipse(c, p[0], p[1], r * 34 * k, r * 17 * k, 'rgba(' + rgb + ',' + a + ')'); } }
  function halo(c, sx, sy, r, rgb, a) { for (let b = 0; b < 3; b++) { const k = 1 - b * 0.3; P.ellipse(c, sx, sy, r * k, r * k * 0.8, 'rgba(' + rgb + ',' + a + ')'); } }
  function collectLights() {
    for (const o of OB) {
      if (inA(o.i, o.j)) continue;                 // the attic has its own light (buildAtticLight)
      const cx = o.i + 0.5, cy = o.j + 0.5;
      switch (o.t) {
        case 'lampFloor': POOLS.push([cx, cy, 1.9, WARM, 0.068]); HALOS.push([cx, cy, 56, 12, WARM, 0.07]); break;
        case 'ltable': if (o.lamp) { POOLS.push([cx, cy, 1.15, '255,226,150', 0.05]); HALOS.push([cx, cy, 30, 7, '255,236,170', 0.08]); } break;
        case 'desk': POOLS.push([o.i + 0.35, o.j + 0.45, 0.9, '255,226,150', 0.055]); HALOS.push([o.i + 0.25, o.j + 0.28, 30, 7, '255,236,170', 0.08]); break;
        case 'sidetable': case 'nightstand': POOLS.push([cx, cy + 0.1, 1.4, WARM, 0.075]); HALOS.push([o.i + 0.42, o.j + (o.t === 'nightstand' && o.j === 0 ? 0.32 : 0.45), 27, 9, WARM, 0.09]); break;
        case 'ctable': POOLS.push([cx, cy, 1.25, WARM, 0.045]); break;
        case 'gtable': POOLS.push([cx, cy, 1.5, WARM, 0.05]); break;
        case 'arcade': {
          const col = ['255,120,170', '110,230,255', '255,200,90'][o.v % 3], E = o.f === 'E';
          DYN.push({ x: E ? o.i + 1.4 : cx, y: E ? cy : o.j + 1.4, r: 1.25, rgb: '150,190,255', ph: o.i + o.j });
          HALOS.push([E ? o.i + 0.8 : cx, E ? cy : o.j + 0.8, 54, 12, col, 0.08]); break;
        }
        case 'wboard': POOLS.push([o.i + 1.2, o.j + 1, 1.3, '235,245,255', 0.04]); break;
        case 'wboardw': POOLS.push([o.i + 1, o.j + 1, 1.3, '235,245,255', 0.05]); break;
        case 'tvstand': if (o.k === 1) DYN.push({ x: o.f === 'E' ? o.i + 1.6 : cx, y: o.f === 'E' ? cy : o.j + 1.6, r: 1.7, rgb: '140,180,255', ph: o.j }); break;
        case 'claw': HALOS.push([cx, cy, 56, 13, '110,230,220', 0.08]); POOLS.push([cx, o.j + 1.3, 1.1, '255,150,190', 0.06]); break;
        case 'vending': POOLS.push([cx, o.j + 1.3, 1.2, '190,220,255', 0.06]); HALOS.push([cx, o.j + 0.8, 38, 14, '190,220,255', 0.05]); break;
        case 'fcounter': if (o.v === 'case') POOLS.push([cx, o.j + 1.0, 0.8, '255,230,170', 0.05]); break;
        case 'glamp': POOLS.push([cx, cy, 2.1, '255,222,160', 0.07]); HALOS.push([cx, cy, 46, 12, '255,226,170', 0.1]); break;
        case 'ptable': POOLS.push([o.i + 0.3, cy, 0.9, WARM, 0.06]); HALOS.push([o.i + 0.26, cy, 23, 6, '255,214,140', 0.08]); break;
        default: break;
      }
    }
    const sconce = (ax, k, a) => { if (ax === 'y') { HALOS.push([a + 0.5, k, 51, 11, WARM, 0.09]); POOLS.push([a + 0.5, k + 0.6, 1.2, WARM, 0.04]); } else { HALOS.push([k, a + 0.5, 51, 11, WARM, 0.09]); POOLS.push([k + 0.6, a + 0.5, 1.2, WARM, 0.04]); } };
    for (const [key, dd] of WDECO) {
      const [i, j, ax] = key.split(','), ii = +i, jj = +j;
      if (!isWallT(ii, jj)) continue;
      if (dd.k === 'sconce') sconce(ax, ax === 'y' ? jj + WT1 : ii + WT1, ax === 'y' ? ii : jj);
      if (dd.k === 'neon') { const col = ['255,122,176', '111,230,255', '255,196,90'][dd.v % 3]; if (ax === 'y') HALOS.push([ii + 0.5, jj + WT1, 45, 22, col, 0.07]); else HALOS.push([ii + WT1, jj + 0.5, 45, 22, col, 0.07]); }
    }
    for (const [ax, a, k] of OUTER_DECO) if (k === 'sconce') sconce(ax, 0, a);
    // string lights: [x0,y0,z0, x1,y1,z1, sag(px), bulbs, palette]
    const W8 = ['#ffe2a0', '#ffd27a', '#fff0c8'], ARC = ['#ff7ab0', '#6fe6ff', '#ffc45a', '#9aff9a'];
    STRANDS.push([21.8, 0.04, 66, 26.95, 0.04, 66, 3, 14, W8], [10.75, 3.5, 67, 27.2, 8.2, 67, 12, 34, W8], [10.75, 8.4, 67, 27.2, 3.2, 67, 12, 34, W8]);
    STRANDS.push([0.04, 19.9, 66, 11.2, 25.6, 66, 10, 22, W8], [0.04, 27.6, 66, 11.2, 20.4, 66, 10, 22, W8]);
    for (let x = 0; x < 39; x += 4) STRANDS.push([x + 0.3, 13.72, 64, Math.min(39.9, x + 4.2), 13.72, 64, 5, 9, W8]);
    for (let x = 19; x < 31; x += 3) STRANDS.push([x, 18.72, 63, x + 3, 18.72, 63, 5, 7, ARC]);
    for (let x = 32; x < 35; x += 1.5) STRANDS.push([x, 18.72, 60, x + 1.5, 18.72, 60, 4, 4, W8]);
    for (let x = 35.3; x < 39.9; x += 2.3) STRANDS.push([x, 23.72, 60, Math.min(39.95, x + 2.3), 23.72, 60, 5, 5, W8]);
    for (let x = 28; x < 39.5; x += 2) STRANDS.push([x, 0.04, 61, Math.min(39.95, x + 2), 0.04, 61, 4, 5, ['#ffd9a0', '#ffe8c0']]);
  }
  function buildLight() {
    collectLights();
    const o = mkCv(LX0, LY0, LX1, LY1), c = o.c;
    // dorm: dimmer floor
    P.poly(c, [isoF(28, 0, 0), isoF(W, 0, 0), isoF(W, 13, 0), isoF(28, 13, 0)], 'rgba(24,16,40,0.26)');
    // window light patches on the floor
    for (const [ax, a0, a1, k] of OUTER) {
      if (k !== 'win') continue;
      for (let b = 0; b < 2; b++) {
        const dep = b ? 1.1 : 1.8, sh2 = b ? 0.3 : 0.5, ins = b ? 0.15 : 0;
        const pts = ax === 'y' ? [isoF(a0 + ins, 0.02, 0), isoF(a1 - ins, 0.02, 0), isoF(a1 - ins + sh2, dep, 0), isoF(a0 + ins + sh2, dep, 0)]
          : [isoF(0.02, a0 + ins, 0), isoF(0.02, a1 - ins, 0), isoF(dep, a1 - ins + sh2, 0), isoF(dep, a0 + ins + sh2, 0)];
        P.poly(c, pts, 'rgba(255,178,120,0.05)');
      }
    }
    for (const [x, y, r, rgb, a] of POOLS) pool(c, x, y, r, rgb, a);
    for (const [x, y, z, r, rgb, a] of HALOS) { const p = isoF(x, y, z); halo(c, p[0], p[1], r, rgb, a); }
    // keep light inside the building (crisp mask)
    c.globalCompositeOperation = 'destination-in';
    P.poly(c, [isoF(0, 0, 100), isoF(W, 0, 100), isoF(W + 0.3, 0, 0), isoF(W + 0.3, H + 0.3, 0), isoF(0, H + 0.3, 0), isoF(0, H, 100)], '#000');
    c.globalCompositeOperation = 'source-over';
    // outdoors: street lamps, window light spilling onto the pavement, the glow around the front door
    for (const q of OUTS_PROPS) if (q.light) { pool(c, q.x + 0.5, q.y + 0.5, 2.4, '255,222,160', 0.07); const h = isoF(q.x + 0.5, q.y + 0.5, 71); halo(c, h[0], h[1], 30, '255,226,170', 0.09); }
    const spill = { w: '255,196,120', n: '200,140,255', d: '230,170,120' };
    for (const n in WIN_S) { const i = +n; P.poly(c, [isoF(i + 0.22, H + OT, 0), isoF(i + 0.78, H + OT, 0), isoF(i + 1.15, H + 1.9, 0), isoF(i + 0.55, H + 1.9, 0)], 'rgba(' + spill[WIN_S[n]] + ',0.07)'); }
    for (const n in WIN_E) { const j = +n; P.poly(c, [isoF(W + OT, j + 0.22, 0), isoF(W + OT, j + 0.78, 0), isoF(W + 1.9, j + 1.15, 0), isoF(W + 1.9, j + 0.55, 0)], 'rgba(' + spill[WIN_E[n]] + ',0.06)'); }
    pool(c, 15, H + 1.0, 1.7, '255,214,150', 0.08);
    lightCv = o;
    STRANDS.forEach(([x0, y0, z0, x1, y1, z1, sag, n, pal], si) => {
      const pt = (t) => { const p = isoF(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, z0 + (z1 - z0) * t); return [p[0], p[1] + sag * 4 * t * (1 - t)]; };
      const a = pt(0), b = pt(1), s = mkCv(Math.min(a[0], b[0]) - 6, Math.min(a[1], b[1]) - 6, Math.max(a[0], b[0]) + 7, Math.max(a[1], b[1]) + sag + 9), sc = s.c;
      let prev = a;
      for (let k = 1; k <= 24; k++) { const q = pt(k / 24); LINE(sc, prev, q, 'rgba(58,40,30,0.6)'); prev = q; }
      for (let k = 0; k < n; k++) {
        const q = pt((k + 0.5) / n), col = pal[k % pal.length], x = Math.round(q[0]), y = Math.round(q[1]) + 1;
        halo(sc, x, y + 1, 4, rgbOf(col), 0.12); P.rect(sc, x, y, 1, 2, col); PX(sc, x, y, '#fffaf0');
        BULBS.push([x, y, col, si]);
      }
      const mx = Math.floor((x0 + x1) / 2), my = Math.floor((y0 + y1) / 2);
      s.wall = CUTAT.get(mx + ',' + my) || null;
      STRANDCV.push(s);
    });
  }
  const glowSprites = new Map(), HID = [];
  function glowSprite(rgb, r) {
    const k = rgb + r; let s = glowSprites.get(k); if (s) return s;
    s = P.sprite('glow|' + k, Math.ceil(r * 70) + 4, Math.ceil(r * 36) + 4, Math.ceil(r * 35) + 2, Math.ceil(r * 18) + 2, (c) => { for (let b = 0; b < 4; b++) { const q = 1 - b * 0.24; P.ellipse(c, 0, 0, r * 34 * q, r * 17 * q, 'rgba(' + rgb + ',0.07)'); } });
    glowSprites.set(k, s); return s;
  }
  function drawLighting(ctx, now, view) {
    init();
    view = view || lastView;
    if (viewFloorOf(view, null) === 1) {
      atticInit(); blitPart(ctx, aLight, view);
      const pa = ctx.globalAlpha, tk = Math.floor((now || 0) / 1000 * 1.6);
      for (let b = 0; b < ABULBS.length; b++) { const [x, y, col] = ABULBS[b]; if (hash(b + 7, tk) < 0.8) continue; ctx.globalAlpha = pa * 0.5; P.rect(ctx, x - 1, y - 1, 3, 4, col); ctx.globalAlpha = pa; P.rect(ctx, x, y, 1, 2, '#ffffff'); }
      ctx.globalAlpha = pa;
      return;
    }
    blitPart(ctx, lightCv, view);
    const t = (now || 0) / 1000, pa = ctx.globalAlpha;
    const inV = (x, y, m) => !view || (x > view.x0 - m && x < view.x1 + m && y > view.y0 - m && y < view.y1 + m);
    for (const g of DYN) {
      const p = iso(g.x, g.y); if (!inV(p[0], p[1], 80)) continue;
      ctx.globalAlpha = pa * (0.55 + 0.45 * Math.sin(t * 2.3 + g.ph) * Math.sin(t * 0.7 + g.ph * 1.3));
      P.blit(ctx, glowSprite(g.rgb, g.r), p[0], p[1]);
    }
    ctx.globalAlpha = pa;
    const hid = HID; for (let k = 0; k < STRANDCV.length; k++) { const s = STRANDCV[k]; hid[k] = s.wall ? s.wall.t : 0; }
    STRANDCV.forEach((s, k) => { if (hid[k] < 0.999) { ctx.globalAlpha = pa * (1 - hid[k]); blitPart(ctx, s, view); } });
    ctx.globalAlpha = pa;
    const tk = Math.floor(t * 1.6);
    for (let b = 0; b < BULBS.length; b++) {
      const [x, y, col, si] = BULBS[b];
      if (hid[si] > 0.5 || hash(b, tk) < 0.82 || !inV(x, y, 4)) continue;
      ctx.globalAlpha = pa * 0.5; P.rect(ctx, x - 1, y - 1, 3, 4, col); ctx.globalAlpha = pa; P.rect(ctx, x, y, 1, 2, '#ffffff');
    }
    if (SEASON === 'winter' && treeAt) {                     // the lobby tree glows softly, the star a little brighter
      const q = isoF(treeAt.i + 0.5, treeAt.j + 0.5, 0);
      if (inV(q[0], q[1] - 50, 90)) {
        ctx.globalAlpha = pa * (0.8 + 0.2 * Math.sin(t * 1.7)); P.blit(ctx, glowSprite('255,214,140', 0.5), q[0], q[1] - 34);
        ctx.globalAlpha = pa * 0.85; P.blit(ctx, glowSprite('255,226,150', 0.22), q[0], q[1] - 78); ctx.globalAlpha = pa;
      }
    }
    // espresso steam
    const m = iso(13.5, 0.3, 46);
    if (inV(m[0], m[1], 20)) for (let k = 0; k < 3; k++) {
      const ph = ((t * 0.6 + k / 3) % 1), y = m[1] - ph * 16, x = m[0] + Math.sin(ph * 6 + k) * 2;
      ctx.globalAlpha = pa * 0.35 * (1 - ph); P.ellipse(ctx, x, y, 2 + ph * 2, 1.5 + ph, '#f4f0ea');
    }
    ctx.globalAlpha = pa;
  }

  /* ================================================================== RAIN (it stays night; a calm, steady rain) */
  // Open air = outside the building, or the walled garden. Everything here is stateless: drops are a function of time.
  const RZ = 124, RSPD = 330, RFALL = RZ / RSPD, RSPL = 0.36, RCYC = RFALL + RSPL, RSL = 0.17;
  const REDUCED = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  let rainOn = true;

  /* ---- winter (round 5): snow instead of rain; snow on the ground outside, the hedges, window sills and wall tops;
     a decorated tree in the lobby, a garland in the cafe, wreaths on the front door and in the library.
     Saved per player in SC.store 'studycafe.v5.season'. The floor is a cached canvas, so a change rebuilds it; the
     facade sprites carry the season in their cache keys, and everything else for winter is drawn live. */
  const K_SEASON = 'studycafe.v5.season';
  let SEASON = 'none', seasonRead = false, seasonHooked = false, treeAt = null;
  const storedSeason = () => { try { return SC.store && SC.store.get(K_SEASON, 'none') === 'winter' ? 'winter' : 'none'; } catch (e) { return 'none'; } };
  function readSeason() {
    if (!seasonRead && SC.store) {
      seasonRead = true; SEASON = storedSeason();
      if (SEASON === 'winter') setTimeout(() => { try { document.dispatchEvent(new CustomEvent('cafe:season', { detail: { season: SEASON } })); } catch (e) { /* */ } }, 0);   // let listeners know the saved season
    }
    if (!seasonHooked && SC.store && typeof SC.store.onChange === 'function') {
      seasonHooked = true;
      SC.store.onChange((k) => { if (!k || k === K_SEASON) { const v = storedSeason(); if (v !== SEASON) applySeason(v); } });
    }
    return SEASON;
  }
  function applySeason(s) {
    SEASON = s;
    if (ready) buildFloor();
    try { document.dispatchEvent(new CustomEvent('cafe:season', { detail: { season: s } })); } catch (e) { /* no events here */ }
  }
  function setSeason(s) {
    s = s === 'winter' ? 'winter' : 'none'; readSeason();
    try { if (SC.store) SC.store.set(K_SEASON, s); } catch (e) { /* not saved */ }
    if (s !== SEASON) applySeason(s);
    return SEASON;
  }
  const SNOWC = [150, 162, 192], SNOWB = [212, 222, 244], ICE = [66, 80, 108];
  const SN = { top: '#d5ddef', mid: '#bdc7e0', side: '#a6b1ce', dim: '#929dbb' };
  function snoise(x, y) {                          // smooth value noise, 0..1
    const i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j, u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
    const a = hash(i, j), b = hash(i + 1, j), c = hash(i, j + 1), d = hash(i + 1, j + 1);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  }
  function snowPx(col, k, x, y, sx, sy) {          // floor colour of an open-air pixel under snow -> WETC
    let r = col[0] * k, g = col[1] * k, b = col[2] * k;
    const hs = hardAt(x, y), n = snoise(x * 1.7, y * 1.7) * 0.6 + snoise(x * 5.3 + 7, y * 5.3) * 0.4;
    let cov = hs === 1 ? 0.5 + n * 0.36 : 0.8 + n * 0.18;
    if (hs === 1 && y > H + 3.12 && y < H + 7) {     // the street: slushy tyre tracks in both lanes
      const t = y - H; for (const c of [3.7, 4.4, 5.7, 6.4]) if (Math.abs(t - c) < 0.12) cov *= 0.3;
    }
    if (hs === 1 && puddleAt(x, y) > 0) { r += (ICE[0] - r) * 0.8; g += (ICE[1] - g) * 0.8; b += (ICE[2] - b) * 0.8; cov *= 0.15; }   // frozen puddles
    const S = hash(Math.floor(sx) * 3 + 1, Math.floor(sy) * 7 + 2) > 0.992 ? SNOWB : SNOWC, sd = 0.86 + n * 0.14;   // drifts and a few glints
    r += (S[0] * sd - r) * cov; g += (S[1] * sd - g) * cov; b += (S[2] * sd - b) * cov;
    WETC[0] = r; WETC[1] = g; WETC[2] = b;
  }
  // gentle snowfall, laid out like the rain (per tile, stateless) but slow, drifting, and with no splashes
  const SSPD = 20, SFALL = RZ / SSPD, SLAND = 1.4, SCYC = SFALL + SLAND, SSTY = [[], []];
  for (let a = 0; a < 6; a++) { SSTY[0].push('rgba(226,232,250,' + (0.25 + a * 0.13).toFixed(2) + ')'); SSTY[1].push('rgba(255,236,206,' + (0.3 + a * 0.13).toFixed(2) + ')'); }
  function snowDrawables(out, v) {
    rainLights();
    const t = NOW / 1000, dens = REDUCED ? 0.06 : 0.22;
    for (const b of BANDS.values()) b.list.length = 0;
    const a0 = Math.floor((v.x0 - 30) / 24) - 1, a1 = Math.ceil((v.x1 + 30) / 24) + 1;
    const b0 = Math.floor((v.y0 - 8) / 12) - 1, b1 = Math.ceil((v.y1 + RZ + 8) / 12) + 1;
    for (let bb = b0; bb <= b1; bb++) for (let aa = a0; aa <= a1; aa++) {
      if ((aa + bb) & 1) continue;
      const i = (aa + bb) >> 1, j = (bb - aa) >> 1, cap = rainCap(i, j);
      if (!cap) continue;
      for (let s = 0; s < 2; s++) {
        const h0 = hash(i * 31 + s * 17 + 3, j * 57 + 11), u = t / SCYC + h0, c = Math.floor(u), f = (u - c) * SCYC;
        if (hash(i * 131 + c * 7 + 1, j * 71 + s * 13 + c) > dens) continue;
        const x = i + hash(i * 37 + c * 11 + 5, j * 29 + s * 3), y = j + hash(i + c * 3 + 9, j * 5 + s * 7 + c);
        const fa = openAir(x, y); if (!fa) continue;
        const gx = (x - y) * 24, gy = (x + y) * 12;
        let lit = 0;
        for (const L of RLIGHT) { const dd = Math.hypot(x - L[0], y - L[1]); if (dd < L[2]) lit = Math.max(lit, 1 - dd / L[2]); }
        const back = (x < -0.05 && y < H + 0.5) || (y < -0.05 && x < W + 0.5);
        const list = back ? band('b', -1.5e6) : band(Math.floor(x + y), Math.floor(x + y) + 0.95);
        if (f < SFALL) {
          const z = RZ - f * SSPD; if (z > cap) continue;
          const sx = gx + z * 0.06 + (REDUCED ? 0 : Math.sin(t * (0.8 + h0 * 0.9) + h0 * 40) * 3), sy = gy - z;
          if (sx < v.x0 - 4 || sx > v.x1 + 4 || sy < v.y0 - 4 || sy > v.y1 + 4) continue;
          list.push(0, sx, sy, h0 > 0.55 ? 2 : 1, Math.min(5, Math.round((0.5 + h0 * 0.5) * fa * 5 + lit * 2)), lit > 0.3 ? 1 : 0);
        } else {
          if (gx < v.x0 - 4 || gx > v.x1 + 4 || gy < v.y0 - 4 || gy > v.y1 + 4 || hardAt(x, y) < 0) continue;
          list.push(1, gx, gy, (f - SFALL) / SLAND, fa, lit > 0.3 ? 1 : 0);
        }
      }
    }
    for (const b of BANDS.values()) if (b.list.length) out.push({ d: b.d, layer: 3, draw: (ctx) => drawSnow(ctx, b.list) });
  }
  function drawSnow(ctx, L) {
    for (let n = 0; n < L.length; n += 6) {
      const k = L[n], x = Math.round(L[n + 1]), y = Math.round(L[n + 2]);
      if (k === 0) {
        const a = L[n + 4]; if (a <= 0) continue;
        ctx.fillStyle = SSTY[L[n + 5]][a]; ctx.fillRect(x, y, L[n + 3], L[n + 3]);
      } else {                                       // a flake that just landed, melting into the snow
        const p = L[n + 3]; if (p > 0.6) continue;
        ctx.fillStyle = 'rgba(236,242,255,' + ((1 - p / 0.6) * 0.45 * L[n + 4]).toFixed(2) + ')'; ctx.fillRect(x, y - 1, 1, 1);
      }
    }
  }
  // seen from inside: flakes drifting down past the back windows
  function windowSnow(out, v) {
    const t = NOW / 1000;
    for (const w of DRIPS) {
      if (w.bx1 < v.x0 || w.bx0 > v.x1 || w.by1 < v.y0 || w.by0 > v.y1) continue;
      out.push({ d: -1e6 + 1.5, layer: 0, draw: (ctx) => {
        const span = w.z1 - w.z0;
        for (let q = 0; q < w.n; q++) {
          const sp = 4 + hash(q, 7) * 5, ph = t * sp / span + hash(q * 7, 3), z = w.z1 - (ph - Math.floor(ph)) * span;
          const a = w.a0 + 0.06 + hash(q * 13 + 1, Math.round(w.a0 * 97)) * (w.a1 - w.a0 - 0.12) + (REDUCED ? 0 : Math.sin(t * 1.1 + q) * 0.04);
          const p = w.ax === 'y' ? isoF(a, 0, z) : isoF(0, a, z);
          ctx.fillStyle = q % 3 ? 'rgba(232,238,255,0.6)' : 'rgba(255,255,255,0.85)'; ctx.fillRect(Math.round(p[0]), Math.round(p[1]), 1, 1);
        }
      } });
    }
  }
  // the back walls in winter (drawn live over their cached canvas): snow on the wall tops, a drift at the foot of
  // each window, a garland in the cafe and a wreath in the library
  function winterBack(out) {
    out.push({ d: -1e6 + 1.2, layer: 0, draw: (ctx) => {
      B(ctx, -OT, -OT, W + OT, OT, 2, Z.wall, SN.mid, { top: SN.top, left: SN.mid, right: SN.side });
      B(ctx, -OT, 0, OT, H, 2, Z.wall, SN.mid, { top: SN.top, left: SN.side, right: SN.mid });
      for (const [ax, a0, a1, k, o] of OUTER) {
        if (k !== 'win') continue;
        for (let a = a0; a < a1 - 0.01; a += 1 / 24) { const hh = 1 + Math.round(hash(Math.round(a * 48), o.z0) * 2); F(ctx, ax, 0.01, a, Math.min(a1, a + 1 / 24 + 0.002), o.z0, o.z0 + hh, a % 0.25 < 0.05 ? SN.top : SN.mid); }
      }
      garland(ctx, 'y', 0.02, 11.3, 26.7, 69, 9);
      wreath(ctx, 'y', 0.02, 8.4, 46);
    } });
  }
  function garland(c, ax, k, a0, a1, z, n) {         // evergreen swags between little red bows, a few warm beads
    const at = (u, zz) => (ax === 'y' ? isoF(u, k, zz) : isoF(k, u, zz)), step = (a1 - a0) / n;
    for (let s = 0; s < n; s++) {
      for (let q = 0; q <= 24; q++) {
        const t = q / 24, p = at(a0 + (s + t) * step, z - Math.sin(t * Math.PI) * 4);
        P.rect(c, p[0], p[1], 2, 2, q % 3 ? '#2f5a3a' : '#467a4e');
        if (q % 6 === 3) PX(c, p[0] + 1, p[1] + 2, ['#ffd27a', '#e8643c', '#fff0c8'][(s + q) % 3]);
      }
      const h = at(a0 + s * step, z); P.rect(c, h[0] - 1, h[1] - 2, 3, 2, '#c8402f');
    }
    const h = at(a1, z); P.rect(c, h[0] - 1, h[1] - 2, 3, 2, '#c8402f');
  }
  function wreath(c, ax, k, a, z) {                   // a small evergreen wreath with red berries and a bow, flat on a wall
    const at = (u, zz) => (ax === 'y' ? isoF(u, k, zz) : isoF(k, u, zz));
    for (let t = 0; t < 6.2832; t += 0.3) { const p = at(a + Math.cos(t) * 0.2, z + Math.sin(t) * 5); P.ellipse(c, p[0], p[1], 2, 1.8, ((t * 10) | 0) % 3 ? '#2f5a3a' : '#467a4e'); }
    for (let t = 0.3; t < 6.2832; t += 1.1) { const p = at(a + Math.cos(t) * 0.2, z + Math.sin(t) * 5); PX(c, p[0], p[1], '#e0503f'); }
    const b = at(a, z - 5); P.rect(c, b[0] - 2, b[1] - 1, 4, 2, '#c8402f'); PX(c, b[0] - 2, b[1] + 1, '#a8352a'); PX(c, b[0] + 1, b[1] + 1, '#a8352a');
  }
  function hedgeSnow(c, x0, y0, x1, y1, hh, seed) {  // a soft cap of snow, drooping a little over the edges
    TOP(c, x0 + 0.02, y0 + 0.02, x1 - 0.02, y1 - 0.02, hh + 1, SN.mid);
    const rs = SC.rng(seed * 3 + 11);
    for (let q = 0; q < 18; q++) { const p = isoF(x0 + 0.05 + rs() * (x1 - x0 - 0.1), y0 + 0.05 + rs() * (y1 - y0 - 0.1), hh + 1); P.ellipse(c, p[0], p[1] - 1, 2.6, 1.4, q & 1 ? SN.top : SN.mid); }
    for (let q = 0; q < 12; q++) { const p = isoF(x0 + rs() * (x1 - x0), y1, hh - rs() * 2); P.ellipse(c, p[0], p[1], 2.1, 1.3, SN.side); }
    for (let q = 0; q < 8; q++) { const p = isoF(x1, y0 + rs() * (y1 - y0), hh - rs() * 2); P.ellipse(c, p[0], p[1], 2, 1.3, SN.dim); }
  }
  function snowCap(c, x0, y0, x1, y1, h, seed, side) {   // snow along a wall top, a few icicles on the street side
    B(c, x0, y0, x1 - x0, y1 - y0, 2, h, SN.mid, { top: SN.top, left: SN.mid, right: SN.side });
    const rr = SC.rng(seed * 7 + 3);
    for (let q = 0; q < 4; q++) { const u = rr(), p = side === 'S' ? isoF(x0 + u * (x1 - x0), (y0 + y1) / 2, h + 2) : isoF((x0 + x1) / 2, y0 + u * (y1 - y0), h + 2); P.ellipse(c, p[0], p[1], 2.4, 1.2, SN.top); }
    for (let q = 0; q < 3; q++) {
      const u = 0.1 + rr() * 0.8, p = side === 'S' ? isoF(x0 + u * (x1 - x0), y1, h) : isoF(x1, y0 + u * (y1 - y0), h), L = 2 + Math.floor(rr() * 4);
      P.rect(c, p[0], p[1], 1, L, 'rgba(206,220,244,0.8)'); PX(c, p[0], p[1] + L, 'rgba(240,246,255,0.9)');
    }
  }
  function atticSnow(ctx, t) {                        // the attic in winter: drifts on the skylight and the round window, slow flakes
    for (let x = ASKY.x0 + 0.02; x < ASKY.x1 - 0.02; x += 1 / 24) {
      const p = slopeP(x, ASKY.s0 + 0.02), hh = 1 + Math.round(hash(Math.round(x * 24), 5) * 2);
      P.rect(ctx, p[0], p[1] - hh, 1, hh, hh > 2 ? SN.top : SN.mid);
    }
    for (let a = -0.75; a <= 0.75; a += 0.04) {
      const p = isoF(AX0 + 0.01, AWIN.y + a * AWIN.ry, AWIN.z - Math.sqrt(1 - a * a) * AWIN.rz);
      P.rect(ctx, p[0], p[1] - 2, 1, 2 + (Math.abs(a) < 0.4 ? 1 : 0), SN.mid);
    }
    if (REDUCED || !rainOn) return;
    const pa = ctx.globalAlpha; ctx.globalAlpha = pa * 0.85;
    for (let k = 0; k < 12; k++) {
      const ph = (t * 0.16 + k * 0.371) % 1, u = ((k * 0.618) % 1) * 1.7 - 0.85 + Math.sin(t * 1.3 + k * 2) * 0.07, v = 0.95 - ph * 1.9;
      if (u * u + v * v > 0.8) continue;
      const p = isoF(AX0 + 0.01, AWIN.y + u * AWIN.ry, AWIN.z + v * AWIN.rz); P.rect(ctx, p[0], p[1], 1, 1, k % 3 ? '#dfe6f8' : '#ffffff');
    }
    for (let k = 0; k < 9; k++) {
      const ph = (t * 0.07 + k * 0.29) % 1, x = ASKY.x0 + 0.12 + ((k * 0.618) % 1) * 1.4, s = ASKY.s1 - 0.02 - ph * (ASKY.s1 - ASKY.s0 - 0.04);
      const p = slopeP(x, s); P.rect(ctx, p[0], p[1], 1, 1, k & 1 ? '#e8eeff' : '#b8c4e4');
    }
    ctx.globalAlpha = pa;
  }
  // the lobby tree: a cached sprite (tub, four tiers of branches, tinsel, baubles, a star, two presents) and live lights
  const TIERS = [[-12, -40, 17], [-26, -53, 14], [-39, -65, 10], [-51, -75, 6]], TBULBS = [];
  let treeSpr = null;
  function treeSprite() {
    if (treeSpr) return treeSpr;
    treeSpr = P.sprite('winter|tree', 84, 124, 42, 112, (c) => {
      P.ellipse(c, 0, -1, 11, 5, 'rgba(10,6,4,0.35)');
      for (let y = -9; y <= 0; y++) { const w = 7 + (y + 9) * 0.12; P.rect(c, -w, y - 1, w * 2, 1, y === -6 || y === -2 ? '#c9a04a' : y < -7 ? '#8a5a3a' : '#7a4c30'); }
      P.ellipse(c, 0, -10, 7, 3, '#5a3a26'); P.rect(c, -2, -16, 4, 7, '#5a3a26');
      for (const [yb, yt, rb] of TIERS) {
        for (let y = yt; y <= yb; y++) {
          const w = rb * (y - yt) / (yb - yt), xa = Math.round(-w), xb = Math.round(w);
          P.rect(c, xa, y, xb - xa + 1, 1, '#2c5536');
          P.rect(c, xa, y, Math.max(1, Math.round((xb - xa) * 0.42)), 1, '#3a6b45');        // lit from the upper left
          if (y % 3 === 0 && w > 2) PX(c, xa + Math.round(w * 0.3), y, '#4f8a58');
        }
        for (let x = -rb + 1; x < rb; x += 3) P.ellipse(c, x + 0.5, yb + 0.5, 1.8, 1.2, x < 0 ? '#3a6b45' : '#24472d');
      }
      const swag = (x0, y0, x1, y1, sag) => { for (let q = 0; q <= 16; q += 2) { const t = q / 16; PX(c, x0 + (x1 - x0) * t, y0 + (y1 - y0) * t + Math.sin(t * Math.PI) * sag, '#e8c46a'); } };
      for (let k = 0; k < 3; k++) { const [yb, yt, rb] = TIERS[k], y = yt + (yb - yt) * 0.62, w = rb * 0.62 - 1; swag(-w, y - 2, w, y + 1, 3 - (k >> 1)); }
      const rr = SC.rng(1225), BC = ['#d2463c', '#e8c04a', '#5b8fd6', '#dfe6f0', '#c94f8a'];
      for (let q = 0; q < 14; q++) {
        const T = TIERS[q % 4], y = Math.round(T[1] + (T[0] - T[1]) * (0.45 + rr() * 0.5)), w = T[2] * (y - T[1]) / (T[0] - T[1]) - 2, x = Math.round((rr() * 2 - 1) * Math.max(0, w));
        const col = BC[q % BC.length]; P.rect(c, x, y, 2, 2, col); PX(c, x, y, sh(col, 0.5));
      }
      for (const [dx, dy] of [[0, -4], [-1, -3], [0, -3], [1, -3], [-4, -2], [-3, -2], [-2, -2], [-1, -2], [0, -2], [1, -2], [2, -2], [3, -2], [4, -2],
        [-2, -1], [-1, -1], [0, -1], [1, -1], [2, -1], [-2, 0], [-1, 0], [1, 0], [2, 0], [-3, 1], [-2, 1], [2, 1], [3, 1]]) PX(c, dx, -78 + dy, '#f2c14b');
      PX(c, 0, -80, '#fff6c8'); PX(c, 0, -81, '#fff6c8'); PX(c, -1, -80, '#ffe28a');
      P.box(c, 0.14, 0.18, 0.22, 0.22, 7, 0, '#b8423a', { top: '#d0574c', left: '#a33a32', right: '#8a2f29' });
      F(c, 'y', 0.4, 0.23, 0.27, 0, 7, '#e8c46a'); F(c, 'x', 0.36, 0.27, 0.31, 0, 7, '#d2ad55'); TOP(c, 0.23, 0.18, 0.27, 0.4, 7.2, '#f0d27a');
      P.box(c, -0.44, 0.22, 0.16, 0.16, 5, 0, '#3f7a5a', { top: '#4f9068', left: '#376b4f', right: '#2c5a41' });
      TOP(c, -0.44, 0.28, -0.28, 0.32, 5.2, '#d84a3c');
    });
    const rb = SC.rng(77), BL = ['#fff1c4', '#ffc35a', '#ff7a66', '#8fe39a', '#86c2ff'];
    TBULBS.length = 0;
    for (const [yb, yt, r] of TIERS) {
      const n = Math.max(2, Math.round(r / 2.6));
      for (let q = 0; q < n; q++) { const f = 0.55 + rb() * 0.4, y = Math.round(yt + (yb - yt) * f), w = r * f - 1.5; TBULBS.push([Math.round((q / (n - 1) * 2 - 1) * w), y, BL[(q + TBULBS.length) % 5]]); }
    }
    return treeSpr;
  }
  function drawWinterTree(ctx, o) {
    const p = isoF(o.i + 0.5, o.j + 0.5, 0), x = Math.round(p[0]), y = Math.round(p[1]);
    P.blit(ctx, treeSprite(), x, y);
    const tk = Math.floor(NOW / 450);
    for (let b = 0; b < TBULBS.length; b++) {
      const [bx, by, col] = TBULBS[b], on = REDUCED || hash(b * 7 + 3, tk + (b % 4)) > 0.28;
      P.rect(ctx, x + bx, y + by, 1, 1, on ? col : '#4a4036');
      if (on) PX(ctx, x + bx, y + by - 1, 'rgba(255,250,235,0.5)');
    }
  }
  function doorWinter(c, h) {                         // snow on the door's lintel and pillars, a garland under the awning
    snowCap(c, -0.02, 0, 2.02, OT, h, 999, 'S');
    garland(c, 'y', OT + 0.74, -0.08, 2.08, 45, 3);
  }
  function gardenOpen(x, y) { const t = idx(x | 0, y | 0); return zone[t] === ZG && (kind[t] === K_FLOOR || kind[t] === K_BLOCK); }
  function openAir(x, y) {                         // 0 under a roof / in a wall; otherwise 1 (fading out with the outdoor margin)
    if (floorAt(x, y)) return 0;                     // the attic
    if (x >= 0 && y >= 0 && x < W && y < H) return gardenOpen(x, y) ? 1 : 0;
    if (x > -OT - 0.05 && y > -OT - 0.05 && x < W + 0.55 && y < H + 0.55) return 0;      // outer walls and the garden hedge
    const dx = x < 0 ? -x : x > W ? x - W : 0, dy = y < 0 ? -y : y > H ? y - H : 0, dist = Math.max(dx, dy);
    return dist >= M ? 0 : dist < 6.5 ? 1 : 1 - (dist - 6.5) / (M - 6.5);
  }
  function roofed(x, y) {                          // part of the building that rises a full storey (not the garden or its hedge)
    if (x <= -OT || y <= -OT || x >= W + OT || y >= H + OT) return false;
    if (x >= 0 && y >= 0 && x < W && y < H) return !gardenOpen(x, y);
    if (y >= H && x >= 32) return false;
    if (x >= W && y >= 24) return false;
    return true;
  }
  // a drop that starts close in front of the building would be drawn over the rooms behind it, so it only
  // appears once it has dropped below the roof line (per tile, computed once)
  const RG = W + 2 * M, RCAP = new Float32Array(RG * (H + 2 * M)).fill(-1);
  function rainCap(i, j) {
    if (i < -M || j < -M || i >= W + M || j >= H + M) return 0;
    const k = (i + M) + (j + M) * RG;
    if (RCAP[k] >= 0) return RCAP[k];
    let cap = 0;
    if (openAir(i + 0.5, j + 0.5)) {
      cap = RZ;
      if (!(i < 0 && j < H) && !(j < 0 && i < W)) {          // behind the building the back walls hide drops anyway
        for (let s = 0.25; s < 6.5; s += 0.25) if (roofed(i + 0.5 - s, j + 0.5 - s)) { cap = Math.min(RZ, Math.max(30, 24 * (s - 0.8) + Z.wall)); break; }
      }
    }
    RCAP[k] = cap; return cap;
  }
  // ground under an open-air point: 1 hard (wet and shiny), 0 soft (grass, soil)
  function hardAt(x, y) {
    if (x >= 0 && y >= 0 && x < W && y < H) {
      if (!gardenOpen(x, y)) return -1;
      if (y < 22.6) return 1;
      for (const [sx, sy] of STEPS) if (Math.hypot(x - sx, (y - sy) * 1.25) < 0.3) return 1;
      return 0;
    }
    if (y >= H) {
      const t = y - H;
      if (t < 2.75) { for (const [tx, ty] of TREES_S) if (Math.abs(x - tx) < 0.42 && Math.abs(y - ty) < 0.42) return 0; return 1; }
      return t < 9 ? 1 : 0;
    }
    if (x >= W) { const t = x - W; return t > 2.0 && t < 3.4 ? 1 : 0; }
    return 0;
  }
  const vnoise = (x, y, s) => {
    const i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j, u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy), o = s * 7919;
    const a = hash(i + o, j), b = hash(i + 1 + o, j), c = hash(i + o, j + 1), d = hash(i + 1 + o, j + 1);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  };
  function puddleAt(x, y) {                        // > 0 inside a puddle (only meaningful on hard ground)
    let thr = 0.745;
    if (y >= H) { const t = y - H; if ((t > 2.95 && t < 3.75) || (t > 6.4 && t < 7.05)) thr = 0.655; else if (t < 2.75 || t > 7.25) thr = 0.765; }
    else if (x < W) thr = 0.72;
    return vnoise(x * 0.85 + 3.7, y * 1.15 + 11.3, 41) * 0.7 + vnoise(x * 2.2 + 5.1, y * 2.2 + 1.7, 43) * 0.3 - thr;
  }
  // light mirrored in the wet ground: street lamps, garden lamps, the door lamps and the lit front windows
  const REFB = new Map(), LAMPR = [];
  function buildRefl() {
    REFB.clear(); LAMPR.length = 0;
    const add = (s) => { for (let b = Math.floor(s.x0) >> 4; b <= Math.floor(s.x1) >> 4; b++) { let a = REFB.get(b); if (!a) REFB.set(b, a = []); a.push(s); } };
    const lamp = (gx, gy, hz, st) => {
      LAMPR.push([gx, gy, hz, st]);
      add({ x0: gx - 14, x1: gx + 14, y0: gy + 4, y1: gy + hz * 2.2, rgb: [255, 212, 150], f: (sx, sy, pud) => {
        const dx = sx - gx, m = sy - gy - hz;
        if (pud) return (Math.exp(-((m / 15) ** 2)) + Math.exp(-((m / 50) ** 2)) * 0.25) * Math.exp(-((dx / (1.6 + Math.abs(m) * 0.012)) ** 2)) * 0.9 * st;
        return Math.exp(-((m / 48) ** 2)) * Math.exp(-((dx / (1.7 + Math.abs(m) * 0.03)) ** 2)) * (0.3 + 0.7 * hash(Math.floor(sy) + 911, Math.floor((sx + 4000) / 2))) * 0.45 * st;
      } });
    };
    for (const q of OUTS_PROPS) if (q.light) { const g = isoF(q.x + 0.5, q.y + 0.5, 0); lamp(g[0], g[1], 71, 1); }
    for (const o of OB) if (o.t === 'glamp') { const g = isoF(o.i + 0.5, o.j + 0.5, 0); lamp(g[0], g[1], 45, 0.7); }
    for (const u of [-0.14, 2.14]) { const g = isoF(ENTRANCE[0] + u, H + OT + 0.04, 0); lamp(g[0], g[1], 30, 0.5); }
    const win = (ax, a0, a1, g) => {
      const A = ax === 'S' ? isoF(a0, H + OT, 0) : isoF(W + OT, a0, 0), Bq = ax === 'S' ? isoF(a1, H + OT, 0) : isoF(W + OT, a1, 0);
      for (const [za, zb, hx] of [[22, 36, g[1]], [36, 54, g[0]]]) {
        add({ x0: Math.min(A[0], Bq[0]) - 2, x1: Math.max(A[0], Bq[0]) + 2, y0: Math.min(A[1], Bq[1]) + za - 6, y1: Math.max(A[1], Bq[1]) + zb + 6, rgb: hx3(hx), f: (sx, sy, pud) => {
          const u = ax === 'S' ? sx / 24 + H + OT : W + OT - sx / 24;           // facade coordinate straight above this pixel
          if (u < a0 - 0.04 || u > a1 + 0.04) return 0;
          const m = sy - (ax === 'S' ? (u + H + OT) * 12 : (W + OT + u) * 12);
          if (m < za - 5 || m > zb + 5) return 0;
          const e = Math.max(0, Math.min(1, (m - za + 5) / 6, (zb + 5 - m) / 6, (u - a0 + 0.04) / 0.1, (a1 + 0.04 - u) / 0.1));
          return e * (pud ? 0.42 : 0.17 * (0.35 + 0.65 * hash(Math.floor(sy) + 77, Math.floor((sx + 4000) / 2))));
        } });
      }
    };
    for (const n in WIN_S) win('S', +n + 0.22, +n + 0.78, GLOW[WIN_S[n]]);
    for (const n in WIN_E) win('E', +n + 0.22, +n + 0.78, GLOW[WIN_E[n]]);
  }
  const WETC = [0, 0, 0], PUD = [27, 32, 44];
  function wetPx(col, k, x, y, sx, sy) {           // floor colour of an open-air pixel in the rain -> WETC
    if (SEASON === 'winter') { snowPx(col, k, x, y, sx, sy); return; }
    let r = col[0] * k, g = col[1] * k, b = col[2] * k;
    if (hardAt(x, y) === 1) {
      r *= 0.86; g *= 0.88; b *= 0.93;
      const pd = puddleAt(x, y), pud = pd > 0;
      if (pud) {
        const e = 0.5 + 0.4 * Math.min(1, pd / 0.03); r += (PUD[0] - r) * e; g += (PUD[1] - g) * e; b += (PUD[2] - b) * e;
        if (puddleAt(x - 0.05, y - 0.05) <= 0) { r += (96 - r) * 0.55; g += (106 - g) * 0.55; b += (126 - b) * 0.55; }   // the far lip catches the light
      }
      else if (pd > -0.012) { r *= 0.9; g *= 0.9; b *= 0.92; }                         // damp rim around a puddle
      const L = REFB.get(Math.floor(sx) >> 4);
      if (L) for (const s of L) {
        if (sx < s.x0 || sx > s.x1 || sy < s.y0 || sy > s.y1) continue;
        const I = s.f(sx, sy, pud); if (I > 0.003) { r += s.rgb[0] * I; g += s.rgb[1] * I; b += s.rgb[2] * I; }
      }
    }
    WETC[0] = r; WETC[1] = g; WETC[2] = b;
  }
  // lights that make nearby drops glint: [x, y, radius]
  const RLIGHT = [];
  function rainLights() {
    if (RLIGHT.length) return;
    for (const q of OUTS_PROPS) if (q.light) RLIGHT.push([q.x + 0.5, q.y + 0.5, 2.7]);
    for (const o of OB) if (o.t === 'glamp') RLIGHT.push([o.i + 0.5, o.j + 0.5, 2.0]);
    RLIGHT.push([ENTRANCE[0] + 1, H + 1.0, 1.8]);
  }
  const RSTY = [[], []];
  for (let a = 0; a < 6; a++) { RSTY[0].push('rgba(180,198,226,' + (0.2 + a * 0.09).toFixed(2) + ')'); RSTY[1].push('rgba(255,230,190,' + (0.3 + a * 0.1).toFixed(2) + ')'); }
  const BANDS = new Map();
  function band(key, d) { let b = BANDS.get(key); if (!b) { b = { d, list: [] }; BANDS.set(key, b); } return b.list; }
  function rainDrawables(out, v) {
    if (!rainOn || !v) return;
    if (SEASON === 'winter') { snowDrawables(out, v); return; }
    rainLights();
    const t = NOW / 1000, dens = (REDUCED ? 0.14 : 0.36) * (0.86 + 0.14 * Math.sin(t / 47));
    for (const b of BANDS.values()) b.list.length = 0;
    const a0 = Math.floor((v.x0 - 30) / 24) - 1, a1 = Math.ceil((v.x1 + 4) / 24) + 1;
    const b0 = Math.floor((v.y0 - 8) / 12) - 1, b1 = Math.ceil((v.y1 + RZ + 8) / 12) + 1;
    for (let bb = b0; bb <= b1; bb++) for (let aa = a0; aa <= a1; aa++) {
      if ((aa + bb) & 1) continue;
      const i = (aa + bb) >> 1, j = (bb - aa) >> 1, cap = rainCap(i, j);
      if (!cap) continue;
      for (let s = 0; s < 2; s++) {
        const h0 = hash(i * 31 + s * 17, j * 57 + 3), u = t / RCYC + h0, c = Math.floor(u), f = (u - c) * RCYC;
        if (hash(i * 131 + c * 7, j * 71 + s * 13 + c) > dens) continue;
        const x = i + hash(i * 37 + c * 11 + 5, j * 29 + s * 3), y = j + hash(i + c * 3 + 9, j * 5 + s * 7 + c);
        const fa = openAir(x, y); if (!fa) continue;
        const gx = (x - y) * 24, gy = (x + y) * 12;
        let lit = 0;
        for (const L of RLIGHT) { const dd = Math.hypot(x - L[0], y - L[1]); if (dd < L[2]) lit = Math.max(lit, 1 - dd / L[2]); }
        const back = (x < -0.05 && y < H + 0.5) || (y < -0.05 && x < W + 0.5);
        const list = back ? band('b', -1.5e6) : band(Math.floor(x + y), Math.floor(x + y) + 0.95);
        if (f < RFALL) {
          const z = RZ - f * RSPD; if (z > cap) continue;
          const sx = gx + z * RSL, sy = gy - z;
          if (sx < v.x0 - 4 || sx > v.x1 + 4 || sy < v.y0 - 12 || sy > v.y1 + 2) continue;
          list.push(0, sx, sy, 6 + ((h0 * 4) | 0), Math.min(5, Math.round((0.35 + h0 * 0.5) * fa * 5 + lit * 2)), lit > 0.3 ? 1 : 0);
        } else {
          if (gx < v.x0 - 8 || gx > v.x1 + 8 || gy < v.y0 - 8 || gy > v.y1 + 8) continue;
          const hs = hardAt(x, y); if (hs < 0) continue;
          const kind2 = hs === 1 ? (puddleAt(x, y) > 0 ? 2 : 1) : 0;
          list.push(kind2 + 1, gx, gy, (f - RFALL) / RSPL, fa, lit > 0.3 ? 1 : 0);
        }
      }
    }
    for (const b of BANDS.values()) if (b.list.length) out.push({ d: b.d, layer: 3, draw: (ctx) => drawRain(ctx, b.list) });
  }
  function drawRain(ctx, L) {
    for (let n = 0; n < L.length; n += 6) {
      const k = L[n], x = Math.round(L[n + 1]), y = Math.round(L[n + 2]), lit = L[n + 5];
      if (k === 0) {                                               // a falling streak, leaning with the wind
        const len = L[n + 3], a = L[n + 4]; if (a <= 0) continue;
        ctx.fillStyle = RSTY[lit][a]; ctx.fillRect(x, y - 3, 1, 3); ctx.fillRect(x + 1, y - len, 1, len - 3);
        continue;
      }
      const p = L[n + 3], fa = L[n + 4];
      if (k === 3) {                                               // a ring spreading in a puddle
        const rx = 1.2 + p * 5.5, ry = rx * 0.45, m = 6 + ((rx * 1.6) | 0);
        ctx.fillStyle = lit ? 'rgba(255,226,180,' + ((1 - p) * 0.6 * fa).toFixed(2) + ')' : 'rgba(196,212,236,' + ((1 - p) * 0.5 * fa).toFixed(2) + ')';
        for (let q = 0; q < m; q++) { const an = q / m * 6.2832; ctx.fillRect(Math.round(x + Math.cos(an) * rx), Math.round(y + Math.sin(an) * ry), 1, 1); }
      } else if (k === 2) {                                        // a splash on wet stone or asphalt
        if (p > 0.42) continue;
        const q = p / 0.42, al = (1 - q) * 0.6 * fa, hy = Math.round(Math.sin(q * 3.1416) * 3);
        ctx.fillStyle = lit ? 'rgba(255,230,190,' + al.toFixed(2) + ')' : 'rgba(200,214,236,' + al.toFixed(2) + ')';
        if (q < 0.35) ctx.fillRect(x - 1, y - 1, 3, 1);
        ctx.fillRect(x - 1 - Math.round(q * 3), y - 1 - hy, 1, 1); ctx.fillRect(x + 1 + Math.round(q * 3), y - 1 - hy, 1, 1);
      } else if (p < 0.25) {                                       // soaked up by grass
        ctx.fillStyle = 'rgba(190,206,228,' + ((1 - p * 4) * 0.35 * fa).toFixed(2) + ')'; ctx.fillRect(x, y - 1, 1, 1);
      }
    }
  }
  // rain running down the back windows (seen from inside)
  const DRIPS = [];
  function windowDrips(out, v) {
    if (!rainOn || !v) return;
    if (!DRIPS.length) for (const [ax, a0, a1, k, o] of OUTER) if (k === 'win') {
      const p0 = ax === 'y' ? isoF(a0, 0, o.z1) : isoF(0, a0, o.z1), p1 = ax === 'y' ? isoF(a1, 0, o.z0) : isoF(0, a1, o.z0);
      DRIPS.push({ ax, a0, a1, z0: o.z0 + 3, z1: o.z1 - 2, n: Math.round((a1 - a0) * 7), bx0: Math.min(p0[0], p1[0]), bx1: Math.max(p0[0], p1[0]), by0: Math.min(p0[1], p1[1]) - 30, by1: Math.max(p0[1], p1[1]) + 30 });
    }
    if (SEASON === 'winter') { windowSnow(out, v); return; }
    const t = NOW / 1000;
    for (const w of DRIPS) {
      if (w.bx1 < v.x0 || w.bx0 > v.x1 || w.by1 < v.y0 || w.by0 > v.y1) continue;
      out.push({ d: -1e6 + 1.5, layer: 0, draw: (ctx) => {
        const span = w.z1 - w.z0;
        for (let q = 0; q < w.n; q++) {
          const a = w.a0 + 0.05 + hash(q * 13 + 1, Math.round(w.a0 * 97)) * (w.a1 - w.a0 - 0.1), sp = 3 + hash(q, 7) * 9;
          const ph = t * sp / span + hash(q * 7, 3), z = w.z1 - (ph - Math.floor(ph)) * span;
          const p = w.ax === 'y' ? isoF(a, 0, z) : isoF(0, a, z), px = Math.round(p[0]), py = Math.round(p[1]);
          const tr = Math.min(7, Math.round(w.z1 - z));
          if (tr > 0) { ctx.fillStyle = 'rgba(205,215,240,0.16)'; ctx.fillRect(px, py - tr, 1, tr); }
          ctx.fillStyle = 'rgba(232,238,255,0.5)'; ctx.fillRect(px, py, 1, 2);
        }
        for (let q = 0; q < w.n * 2; q++) {                           // beads that sit on the glass for a while
          const ep = Math.floor(t / 7 + hash(q, 91));
          const a = w.a0 + 0.05 + hash(q * 3 + ep * 17, 5) * (w.a1 - w.a0 - 0.1), z = w.z0 + hash(q * 5 + ep * 11, 9) * span;
          const p = w.ax === 'y' ? isoF(a, 0, z) : isoF(0, a, z);
          ctx.fillStyle = 'rgba(225,232,252,0.32)'; ctx.fillRect(Math.round(p[0]), Math.round(p[1]), 1, 1);
        }
      } });
    }
  }
  // the lamp reflections shimmer as drops hit them
  function shimmer(ctx, v) {
    if (!rainOn || !v || SEASON === 'winter') return;
    const t = NOW / 1000;
    for (let n = 0; n < LAMPR.length; n++) {
      const [gx, gy, hz, st] = LAMPR[n];
      if (gx < v.x0 - 20 || gx > v.x1 + 20 || gy + hz * 2.2 < v.y0 || gy > v.y1) continue;
      for (let k = 0; k < 6; k++) {
        const tk = Math.floor(t * 6 + k * 0.37 + n * 0.11);
        const dy = hz * (0.45 + hash(tk * 3 + n, k + 3) * 1.15), m = dy - hz, dx = (hash(tk + 9, k * 7 + n) - 0.5) * 2 * (1.7 + Math.abs(m) * 0.03);
        const sx = gx + dx, sy = gy + dy, g = SC.unIso(sx, sy);
        if (hardAt(g[0], g[1]) !== 1) continue;
        const w = 2 + ((hash(tk, k) * 3) | 0);
        ctx.fillStyle = 'rgba(255,226,170,' + (0.32 * st * Math.exp(-((m / 60) ** 2))).toFixed(2) + ')';
        ctx.fillRect(Math.round(sx - w / 2), Math.round(sy), w, 1);
      }
    }
  }

  /* ================================================================== API */
  function init() {
    if (ready) return; ready = true;
    readSeason(); buildFloor(); buildOuter(); buildDrawables(); buildLight();
  }
  function drawFloor(ctx, view) {
    init(); lastView = view || null;
    curFloor = view && view.floor ? 1 : 0;
    if (curFloor === 1) { atticInit(); blitPart(ctx, aFloor, view); return; }
    blitPart(ctx, { cv: floorCv, x0: FX0, y0: FY0 }, view);
    shimmer(ctx, view || null);
  }
  const zoneIdx = (x, y) => {
    const i = Math.floor(x), j = Math.floor(y); if (!inb(i, j)) return floorAt(x, y) ? ZW : ZH;
    const z = zone[idx(i, j)]; if (z) return z;
    for (const [a, b] of [[i, j + 1], [i + 1, j], [i, j - 1], [i - 1, j]]) { const q = zOf(a, b); if (q) return q; }
    return ZH;
  };
  function drawables(ctx, now, state, view) {
    init();
    ST = state || EMPTY; NOW = now || 0;
    const v = view || (state && state.view) || lastView;
    if (view || (state && state.view)) lastView = v;
    if (viewFloorOf(view || (state && state.view), state) === 1) {
      const out = [];
      for (const it of ALL_A) if (!v || (it.bx1 >= v.x0 && it.bx0 <= v.x1 && it.by1 >= v.y0 && it.by0 <= v.y1)) out.push(it);
      return out;
    }
    updateCuts(NOW);
    const out = [];
    for (const it of ALL) if (!v || (it.bx1 >= v.x0 && it.bx0 <= v.x1 && it.by1 >= v.y0 && it.by0 <= v.y1)) out.push(it);
    rainDrawables(out, v); windowDrips(out, v);
    if (SEASON === 'winter') winterBack(out);
    return out;
  }
  /* ================================================================== decorated beds: blankets + posters */
  // state.bedDecor (bed id -> { blanket, poster }) comes from house.js; the ids are listed in SC.world.decor.
  const BLANKETS = [['rose', 'Rose', '#c4707e'], ['tomato', 'Tomato', '#cf6a43'], ['honey', 'Honey', '#d6a548'], ['sage', 'Sage', '#7d9b66'],
    ['teal', 'Teal', '#3f8a86'], ['sky', 'Sky', '#5b89c4'], ['lilac', 'Lilac', '#8c72b5'], ['night', 'Night', '#3b4766']];
  const BLANKET_C = new Map(BLANKETS.map((b) => [b[0], b[2]]));
  // posters are 8 x 12 "fat pixel" maps (2 x 2 world pixels each), top row first, plus one 16 x 24 lettered poster
  const POSTERS = [
    ['sky', 'Night sky', { n: '#1e2650', s: '#f6efd6', y: '#ffe39a', m: '#efe2b0', k: '#141a33' },
      ['nnnnnnnn', 'nnsnnymn', 'nnnnnnmm', 'nsnnnnmm', 'nnnnnnym', 'nnnysnnn', 'snnnnnns', 'nnnnnnnn', 'nnnnsnnn', 'kknnnnkk', 'kkkknkkk', 'kkkkkkkk']],
    ['peaks', 'Mountains', { s: '#9ec3d6', l: '#f3e2a0', w: '#f2f4f2', g: '#6b7a8a', d: '#4a5566', f: '#4d6b3a' },
      ['ssssssll', 'ssssssll', 'sssswsss', 'ssswgwss', 'sswggdws', 'swgggddw', 'wgggdddg', 'ggddddgg', 'gfddddff', 'ffffffff', 'ffffffff', 'ffffffff']],
    ['cat', 'Cat', { p: '#f2c9a0', k: '#2a2228', y: '#e8d24a', r: '#e88a9a' },
      ['pppppppp', 'pkppppkp', 'pkkppkkp', 'pkkkkkkp', 'pkykkykp', 'pkkkrkkp', 'ppkkkkpp', 'pppkkppp', 'ppkkkkpp', 'pkkkkkkp', 'pkkkkkkk', 'ppppppkp']],
    ['plant', 'Plant', { c: '#efe6cf', g: '#5f8445', G: '#7fa055', t: '#c0704a', T: '#9a5838' },
      ['cccccccc', 'ccccGccc', 'ccGcgGcc', 'cGgGgcGc', 'ccGggGcc', 'cGcggcGc', 'ccGggGcc', 'cccggccc', 'cTttttTc', 'ccttttcc', 'ccttttcc', 'cccccccc']],
    ['wave', 'Wave', { s: '#f1e6cf', u: '#e8a04a', f: '#ffffff', b: '#3f7fb0', d: '#2a5a86' },
      ['ssssssss', 'ssssuuss', 'sssuuuus', 'ssssuuss', 'ssffssss', 'sfbbfsss', 'fbbdbfss', 'bbdsbbff', 'bdssdbbb', 'bbbbbbbb', 'dbbdbbdb', 'dddddddd']],
    ['planet', 'Planet', { n: '#20183a', o: '#e8964a', O: '#c9703a', r: '#e8d9a0', s: '#f6efd6' },
      ['nnnnnnsn', 'nsnnnnnn', 'nnnoonnn', 'nnooOonn', 'rronOOrr', 'nrrrrrrn', 'nnoOOonn', 'nnnoonnn', 'nsnnnnnn', 'nnnnnsnn', 'snnnnnnn', 'nnnsnnnn']],
    ['coffee', 'Coffee', { t: '#3f8a86', s: '#cfe0dc', w: '#f6efe4', c: '#6b4228', r: '#e8643c' },
      ['tttttttt', 'ttsttstt', 'tttsttst', 'ttsttstt', 'tttsttst', 'twwwwwtt', 'twccccwt', 'twrrrrww', 'twwwwwtw', 'twwwwwwt', 'ttwwwwtt', 'tttttttt']],
    ['cheer', 'You got this', null, null],
  ];
  const POSTER_BY = new Map(POSTERS.map((p) => [p[0], p]));
  const FONT3 = { Y: '101101010010010', O: '111101101101111', U: '101101101101111', G: '111100101101111', T: '111010010010010', H: '101101111101101', I: '111010010010111', S: '111100111001111' };
  const posterGrid = new Map();
  function posterPx(id) {                            // -> { w, h, at(x, y) -> colour or null }
    let g = posterGrid.get(id); if (g) return g;
    const p = POSTER_BY.get(id); if (!p) return null;
    if (p[3]) { const rows = p[3], pal = p[2]; g = { w: 8, h: 12, at: (x, y) => pal[(rows[y] || '')[x]] || null }; }
    else {                                           // "YOU / GOT / THIS" in a 3x5 font on coral, a little heart below
      const cells = new Map(), put1 = (x, y, c) => cells.set(x + ',' + y, c);
      [['YOU', 2, 2], ['GOT', 2, 8], ['THIS', 0, 14]].forEach(([w, x0, y0]) => [...w].forEach((ch, k) => { const b = FONT3[ch]; for (let n = 0; n < 15; n++) if (b[n] === '1') put1(x0 + k * 4 + (n % 3) + (w.length === 3 ? 1 : 0), y0 + ((n / 3) | 0), '#fff4e0'); }));
      ['01010', '11111', '01110', '00100'].forEach((r, y) => [...r].forEach((v, x) => { if (v === '1') put1(x + 5, y + 20, '#c8404a'); }));
      g = { w: 16, h: 24, at: (x, y) => cells.get(x + ',' + y) || '#e8826a' };
    }
    posterGrid.set(id, g); return g;
  }
  function posterArt(c, id, type) {                  // on the wall above a bed: 'N' north wall, 'W' west wall, 'D' leaning on the divider
    const g = posterPx(id); if (!g) return;
    const ax = type === 'W' ? 'x' : 'y', k = type === 'W' ? 27 + WT1 + 0.012 - 28 : type === 'D' ? -0.4 : 0.03, z0 = type === 'D' ? 31 : 38;
    const a0 = 0.17, wd = 16 / 24, cw = wd / g.w, ch = 24 / g.h;
    const U = (u0, u1) => (ax === 'x' ? [a0 + wd - u1, a0 + wd - u0] : [a0 + u0, a0 + u1]);    // left to right as you look at the wall
    const fr = U(-0.03, wd + 0.03); F(c, ax, k, fr[0], fr[1], z0 - 1, z0 + 25, 'rgba(30,20,16,0.45)');
    for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) { const col = g.at(x, y); if (!col) continue; const u = U(x * cw, (x + 1) * cw); F(c, ax, k, u[0], u[1], z0 + (g.h - 1 - y) * ch, z0 + (g.h - y) * ch, col); }
    for (const t of [0.02, wd - 0.1]) { const u = U(t, t + 0.08); F(c, ax, k, u[0], u[1], z0 + 22, z0 + 25, 'rgba(240,230,200,0.85)'); }
  }
  const posterSprite = (id, type) => P.sprite('poster|' + id + '|' + type, 64, 76, 32, 72, (c) => posterArt(c, id, type));
  function posterCanvas(id, scale) {                 // flat preview for the decorating panel
    const g = posterPx(id), s = Math.max(1, scale | 0 || 2), cv = document.createElement('canvas'); cv.width = 16 * s; cv.height = 24 * s;
    if (!g) return cv;
    const c = cv.getContext('2d'), cw = 16 / g.w, ch = 24 / g.h;
    for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) { const col = g.at(x, y); if (col) { c.fillStyle = col; c.fillRect(x * cw * s, y * ch * s, cw * s, ch * s); } }
    return cv;
  }
  const posterSpot = (b) => (b.dir === 'E' ? { type: 'W', d: b.i + b.j + 0.5, cut: (b.i - 1) + ',' + b.j } : { type: b.j === 0 ? 'N' : 'D', d: b.i + b.j + 0.5 });

  /* ================================================================== THE ATTIC (floor 1) + the secret bookcase */
  // main.js draws one floor at a time: drawFloor / drawables / drawLighting switch on view.floor (else the viewer's
  // position). Upstairs only the attic is drawn, floating in the dark; downstairs never shows it.
  // a saltbox roof: a steep back slope (so it reads as a slanted ceiling in this view) up to the ridge at AMID, then a
  // long gentle front slope that is cut away like the front walls downstairs
  const AKNEE = 18, ARZ = 150, AMID = AY0 + 3.2, AX1 = AX0 + AW, AY1 = AY0 + AD;
  const roofZ = (y) => (y <= AMID ? AKNEE + (ARZ - AKNEE) * Math.max(0, (y - AY0) / (AMID - AY0)) : ARZ - (ARZ - AKNEE) * Math.min(1, (y - AMID) / (AY1 - AMID)));
  const floorAt = (x, y) => (x >= AX0 - 3 && x < AX1 + 3 && y >= AY0 - 3 && y < AY1 + 3 ? 1 : 0);
  const PORTALS = [{ id: 'attic', a: [0, 3], b: [AX0 + 12, AY0 + 4] }];     // a: library (floor 0), b: attic (floor 1)
  let curFloor = 0;
  const viewFloorOf = (view, state) => (view && view.floor != null ? (view.floor ? 1 : 0)
    : state && state.viewer && isFinite(state.viewer.x) ? floorAt(state.viewer.x, state.viewer.y) : curFloor);
  const AFX0 = (AX0 - AY1) * 24 - 8, AFY0 = (AX0 + AY0) * 12 - ARZ - 12, AFX1 = (AX1 - AY0) * 24 + 8, AFY1 = (AX1 + AY1) * 12 + 20;
  const AFL = PAL(['#6e5440', '#664c39', '#76593f', '#5f4735', '#6a4f3b']);
  const ARUGS = [[AX0 + 2.55, AY0 + 2.35, AX0 + 10.45, AY0 + 6.65, 'oriental', ['#7a3a2e', '#3a2a30', '#d9a85a', '#5a2e2a']],
    [AX0 + 0.55, AY0 + 2.2, AX0 + 2.45, AY0 + 4.8, 'round', ['#4f5a6a', '#2e3442', '#c9a45a', '#6a7a8a']]]
    .map((r) => ({ x0: r[0], y0: r[1], x1: r[2], y1: r[3], t: r[4], c: r[5].map(hx3) }));
  const AWIN = { y: AMID, z: 100, ry: 0.8, rz: 26 };                          // the round window in the gable
  const ASKY = { x0: AX0 + 5.18, x1: AX0 + 6.82, s0: 0.3, s1: 0.6 };          // skylight on the back slope (fractions of the slope)
  const slopeP = (x, s, dz) => isoF(x, AY0 + s * (AMID - AY0), roofZ(AY0 + s * (AMID - AY0)) - (dz || 0));
  let aFloor = null, aBack = null, aLight = null;
  const ABULBS = [];

  DRAW.trunk = (c, o) => {
    const col = ['#6b4a2e', '#3f4f5e', '#6a3a30'][o.v % 3], E = o.f === 'E', BR = '#c9a24a', STR = '#33251b';
    const bx = (x, y, w, d, h, z, cl, op) => (E ? B(c, y, x, d, w, h, z, cl, op) : B(c, x, y, w, d, h, z, cl, op));
    bx(0.1, 0.24, 0.8, 0.54, 13, 0, col, { top: sh(col, 0.12) });
    bx(0.12, 0.26, 0.76, 0.5, 5, 13, sh(col, 0.1), { top: sh(col, 0.22) });
    const fr = (k, a0, a1, z0, z1, cl) => F(c, E ? 'x' : 'y', k, a0, a1, z0, z1, cl);          // on the front faces
    const tp = (x0, y0, x1, y1, z, cl) => (E ? TOP(c, y0, x0, y1, x1, z, cl) : TOP(c, x0, y0, x1, y1, z, cl));
    for (const a of [0.28, 0.64]) { fr(0.78, a, a + 0.07, 0, 13, STR); fr(0.76, a, a + 0.07, 13, 18, STR); tp(a, 0.26, a + 0.07, 0.76, 18, sh(STR, 0.15)); }
    for (const a of [0.1, 0.84]) { fr(0.78, a, a + 0.06, 0, 3, BR); fr(0.78, a, a + 0.06, 10, 13, BR); }
    const q = E ? isoF(0.78, 0.5, 12) : isoF(0.5, 0.78, 12); P.rect(c, q[0] - 1, q[1] - 2, 3, 3, BR); PX(c, q[0], q[1] - 1, '#3a2a1a');
  };
  DRAW.crate = (c, o) => {
    const wc = '#9a7448';
    B(c, 0.16, 0.2, 0.68, 0.6, 14, 0, wc, { top: '#3a2a1e' });
    for (const z of [4, 9]) { F(c, 'y', 0.8, 0.16, 0.84, z, z + 1, sh(wc, -0.35)); F(c, 'x', 0.84, 0.2, 0.8, z, z + 1, sh(wc, -0.45)); }
    const rr = SC.rng(o.i * 7 + o.j * 13 + o.v), BKC = ['#7a2f32', '#3e5a6e', '#5f7a45', '#c9a24a', '#6a4a7a', '#d6c6a0'];
    if (o.v % 3 === 0) for (let k = 0; k < 6; k++) B(c, 0.22 + k * 0.095, 0.3 + rr() * 0.1, 0.07, 0.34, 4 + rr() * 5, 13, BKC[(rr() * 6) | 0]);
    else if (o.v % 3 === 1) for (let k = 0; k < 4; k++) { const q = isoF(0.3 + (k & 1) * 0.36, 0.36 + (k >> 1) * 0.26, 13); P.rect(c, q[0] - 2, q[1] - 6, 5, 6, ['#9ab8a0', '#c9a24a', '#a8c0d0', '#d09a6a'][k]); P.rect(c, q[0] - 2, q[1] - 7, 5, 1, '#5a4a3a'); }
    else for (let k = 0; k < 3; k++) { const q = isoF(0.32 + k * 0.17, 0.5, 12); P.rect(c, q[0] - 1, q[1] - 14 + k * 2, 3, 14 - k * 2, ['#e8dcc0', '#d6c6a0', '#c9b48a'][k]); PX(c, q[0], q[1] - 14 + k * 2, '#8a6a4a'); }
  };
  DRAW.bookpile = (c, o) => {
    const rr = SC.rng(o.i * 31 + o.j * 7 + o.v), BKC = ['#7a2f32', '#3e5a6e', '#5f7a45', '#8a6a3a', '#6a4a7a', '#2f3a52', '#a8453a'];
    [[0.18, 0.3, 4], [0.5, 0.42, 3], [0.3, 0.6, 2]].forEach(([x, y, n]) => {
      let z = 0;
      for (let k = 0; k < n; k++) { const w = 0.32 + rr() * 0.08, d = 0.22 + rr() * 0.05, h = 3, col = BKC[(rr() * 7) | 0]; B(c, x + rr() * 0.04, y + rr() * 0.03, w, d, h, z, col, { top: k === n - 1 ? sh(col, 0.15) : '#e8dcc0' }); z += h; }
    });
    const q = isoF(0.34, 0.42, 12);
    if (o.v % 3 === 0) { P.rect(c, q[0] - 1, q[1] - 5, 3, 5, '#efe6d0'); P.rect(c, q[0], q[1] - 7, 1, 2, '#ffd27a'); }
    else if (o.v % 3 === 1) cupAt(c, q, '#c96a4a');
  };
  function stairsArt(c) {                            // the stairwell, local x 0..1, y 0..3: steps going down to the north
    const hole = [isoF(0.08, 0.06, 0), isoF(0.92, 0.06, 0), isoF(0.92, 2.96, 0), isoF(0.08, 2.96, 0)];
    c.save(); c.beginPath(); hole.forEach((p, k) => (k ? c.lineTo(p[0], p[1]) : c.moveTo(p[0], p[1]))); c.closePath(); c.clip();
    P.poly(c, hole, '#0c0807');
    F(c, 'x', 0.08, 0.06, 2.96, -70, 0, '#1e1611'); F(c, 'y', 0.06, 0.08, 0.92, -70, 0, '#171010');
    for (let k = 7; k >= 0; k--) {
      const yb = 2.96 - k * 0.36, ya = yb - 0.36, z = -(k + 1) * 7.5, t = sh('#7a5a40', -0.07 * k);
      TOP(c, 0.08, ya, 0.92, yb, z, t); F(c, 'y', yb, 0.08, 0.92, z, z + 7.5, sh(t, -0.3));
      LINE(c, isoF(0.08, yb, z + 7.5), isoF(0.92, yb, z + 7.5), sh(t, 0.15));
    }
    P.poly(c, [isoF(0.08, 0.06, -40), isoF(0.92, 0.06, -40), isoF(0.92, 1.2, -40), isoF(0.08, 1.2, -40)], 'rgba(255,190,110,0.10)');
    c.restore();
    // trim around the opening, then a rail on each side
    TOP(c, 0, 0, 0.08, 3, 0.5, '#8a6a4a'); TOP(c, 0.92, 0, 1, 3, 0.5, '#7a5c40'); TOP(c, 0, 0, 1, 0.06, 0.5, '#8a6a4a');
    for (const x of [0.01, 0.92]) {
      for (const y of [0.04, 0.98, 1.92, 2.86]) B(c, x, y, 0.07, 0.07, 25, 0, '#4a3020', { top: '#6a4a32' });
      for (let y = 0.27; y < 2.86; y += 0.235) B(c, x + 0.02, y, 0.03, 0.03, 22, 0, '#5a3a26');
      B(c, x, 0.02, 0.07, 2.92, 3, 22, '#5a3a26', { top: '#8a623e' });
    }
  }
  // the secret bookcase: closed it is a bookshelf with one book sticking out; open it swings into the room
  function secretArt(c, q) {
    const Ht = 68, D = 0.42, wc = '#553826';
    if (q <= 0) {
      DRAW.shelf(c, { t: 'shelf', i: 0, j: 3, f: 'E', v: 53 });
      B(c, D, 0.6, 0.09, 0.08, 10, 42, '#8a2f2a', { top: '#b0503e', left: '#6e2620', right: '#5a1e1a' });
      return;
    }
    // the doorway behind it: a narrow stair climbing into the wall, warm light at the top
    F(c, 'x', 0.01, 0.1, 0.92, 0, 62, '#3a2618'); F(c, 'x', 0.01, 0.16, 0.86, 0, 58, '#0d0909');
    for (let k = 0; k < 6; k++) { const z = 3 + k * 9, y0 = 0.18 + k * 0.05; F(c, 'x', 0.01, y0, 0.84, z, z + 2, sh('#6a4a32', -0.08 * (5 - k))); F(c, 'x', 0.01, y0, 0.84, z + 2, z + 3, '#2a1c14'); }
    F(c, 'x', 0.01, 0.2, 0.84, 50, 58, 'rgba(255,196,120,0.28)'); F(c, 'x', 0.01, 0.3, 0.74, 54, 58, 'rgba(255,214,150,0.3)');
    // the bookcase itself, turned by phi around its front-south corner
    const ph = q / 8 * 1.2, cs = Math.cos(ph), sn = Math.sin(ph), Hx = D, Hy = 0.98;
    const R = (x, y) => [Hx + (x - Hx) * cs - (y - Hy) * sn, Hy + (x - Hx) * sn + (y - Hy) * cs];
    const BN = R(0.02, 0.02), FN = R(D, 0.02), FS = [Hx, Hy], BS = R(0.02, 0.98);
    const face = (a, b, col) => P.poly(c, [isoF(a[0], a[1], 0), isoF(b[0], b[1], 0), isoF(b[0], b[1], Ht), isoF(a[0], a[1], Ht)], col);
    if (ph < 0.785) face(FS, BS, sh(wc, -0.2)); else face(BN, FN, sh(wc, -0.1));
    face(FN, FS, wc);
    const L = (t) => [FN[0] + (FS[0] - FN[0]) * t, FN[1] + (FS[1] - FN[1]) * t];
    const strip = (t0, t1, z0, z1, col) => { const a = L(t0), b = L(t1); P.poly(c, [isoF(a[0], a[1], z0), isoF(b[0], b[1], z0), isoF(b[0], b[1], z1), isoF(a[0], a[1], z1)], col); };
    strip(0.05, 0.95, 4, Ht - 4, '#2a1c14');
    const rr = SC.rng(53 * 977 + 13);
    for (let r = 0; r < 5; r++) {
      const z0 = 4 + Math.round(r * 12), zt = z0 + 10; let a = 0.08;
      while (a < 0.9) { const w = (2 + Math.floor(rr() * 2.2)) / 24, col = BOOKC[(rr() * 12) | 0]; if (a + w > 0.92) break; strip(a, a + w, z0, z0 + Math.min(10, 7 + Math.floor(rr() * 4)), col); a += w; }
      strip(0.05, 0.95, z0 - 2, z0, sh(wc, 0.18));
    }
    P.poly(c, [isoF(BN[0], BN[1], Ht), isoF(FN[0], FN[1], Ht), isoF(FS[0], FS[1], Ht), isoF(BS[0], BS[1], Ht)], sh(wc, 0.15));
  }
  let secA = 0, secT = -1;
  function secretDrawable() {
    const [px, py] = iso(0, 3), sp = [];
    addD(0 + 3 + 1, 0, px, py, BEXT, (ctx) => {
      const target = Math.max(0, Math.min(1, +ST.secret || 0)), dt = secT < 0 ? 1 : Math.min(0.2, Math.max(0, (NOW - secT) / 1000)); secT = NOW;
      secA += (target - secA) * Math.min(1, dt * 5); if (Math.abs(target - secA) < 0.01) secA = target;
      const q = Math.round(secA * 8);
      P.blit(ctx, sp[q] || (sp[q] = P.sprite('obj|secret|' + q, 128, 140, 64, 104, (c) => secretArt(c, q))), px, py);
    });
  }

  function buildAtticFloor() {
    const o = mkCv(AFX0, AFY0, AFX1, AFY1), c = o.c, w = o.cv.width, h = o.cv.height, img = c.createImageData(w, h), D = img.data;
    for (let py = 0; py < h; py++) for (let px = 0; px < w; px++) {
      const a = (px + o.x0 + 0.5) / 24, b = (py + o.y0 + 0.5) / 12, x = (a + b) / 2, y = (b - a) / 2;
      if (x < AX0 || y < AY0 || x >= AX1 || y >= AY1) continue;
      let [col, k] = planks(x, y, AFL, 0.34, 2.3, false);
      for (const r of ARUGS) { const rc = rugColor(r, x, y); if (rc) { col = rc[0]; k = rc[1]; } }
      const ob = occ[idx(x | 0, y | 0)];
      if (ob && !ob.free && ob.t !== 'stairs') { const ins = SHADOW[ob.t] != null ? SHADOW[ob.t] : 0.04; if (x > ob.i + ins && x < ob.i + ob.w - ins && y > ob.j + ins && y < ob.j + ob.h - ins) k *= 0.74; }
      const dn = y - AY0, dw = x - AX0;
      if (dn < 1.3) k *= 0.66 + dn * 0.26; if (dw < 0.3) k *= 0.78 + dw * 0.7;
      const q = (py * w + px) * 4; D[q] = Math.min(255, col[0] * k); D[q + 1] = Math.min(255, col[1] * k); D[q + 2] = Math.min(255, col[2] * k); D[q + 3] = 255;
    }
    c.putImageData(img, 0, 0);
    F(c, 'y', AY1, AX0, AX1, -10, 0, '#2c1f17'); F(c, 'x', AX1, AY0, AY1, -10, 0, '#21170f');
    F(c, 'y', AY1, AX0, AX1, -1, 0, '#5a4130'); F(c, 'x', AX1, AY0, AY1, -1, 0, '#4a3628');
    aFloor = o;
  }
  function buildAtticBack() {                        // knee wall, the back slope with rafters and a skylight, the gable
    const o = mkCv(AFX0, AFY0, AFX1, AFY1), c = o.c;
    F(c, 'y', AY0, AX0, AX1, 0, AKNEE, '#4e392b'); F(c, 'y', AY0, AX0, AX1, AKNEE - 2, AKNEE, '#3a291e');
    for (let k = 0; k < 16; k++) {
      const s0 = k / 16, s1 = (k + 1) / 16, A0 = slopeP(AX0, s0), A1 = slopeP(AX1, s0), B1 = slopeP(AX1, s1), B0 = slopeP(AX0, s1);
      P.poly(c, [A0, A1, B1, B0], sh(k & 1 ? '#5e4535' : '#654b3a', -0.2 * s0)); LINE(c, A0, A1, 'rgba(28,18,12,0.55)');
    }
    // skylight: dark glass, a few stars, a frame (the rain is drawn live)
    const sk = [slopeP(ASKY.x0, ASKY.s0), slopeP(ASKY.x1, ASKY.s0), slopeP(ASKY.x1, ASKY.s1), slopeP(ASKY.x0, ASKY.s1)];
    P.poly(c, [slopeP(ASKY.x0 - 0.1, ASKY.s0 - 0.03), slopeP(ASKY.x1 + 0.1, ASKY.s0 - 0.03), slopeP(ASKY.x1 + 0.1, ASKY.s1 + 0.03), slopeP(ASKY.x0 - 0.1, ASKY.s1 + 0.03)], '#2e2018');
    P.poly(c, sk, '#1a2140');
    P.poly(c, [sk[0], sk[1], slopeP(ASKY.x1, (ASKY.s0 + ASKY.s1) / 2), slopeP(ASKY.x0, (ASKY.s0 + ASKY.s1) / 2)], '#232b52');
    const rs = SC.rng(91); for (let k = 0; k < 9; k++) { const p = slopeP(ASKY.x0 + 0.1 + rs() * 1.44, ASKY.s0 + 0.03 + rs() * 0.26); PX(c, p[0], p[1], rs() < 0.5 ? '#f4eed8' : '#9fb0e0'); }
    LINE(c, slopeP((ASKY.x0 + ASKY.x1) / 2, ASKY.s0), slopeP((ASKY.x0 + ASKY.x1) / 2, ASKY.s1), '#3a281c');
    // rafters every two tiles, the ridge beam
    for (let x = AX0 + 1; x < AX1; x += 2) {
      P.poly(c, [slopeP(x - 0.09, 0), slopeP(x + 0.09, 0), slopeP(x + 0.09, 1, 1), slopeP(x - 0.09, 1, 1)], '#3e2a1e');
      LINE(c, slopeP(x + 0.09, 0), slopeP(x + 0.09, 1, 1), '#5e4230');
    }
    B(c, AX0, AMID - 0.1, AW, 0.2, 8, ARZ - 8, '#3a281c', { top: '#3a281c', left: '#4a3426', right: '#2e2016' });
    // the west gable: vertical boards up to the roof line, the round window, a little shelf of jars under it
    for (let y = AY0; y < AY1 - 0.001; y += 0.25) {
      const ya = y, yb = y + 0.25, col = sh(hash(Math.floor(y * 4), 5) > 0.5 ? '#7a5a42' : '#71533d', -0.05);
      P.poly(c, [isoF(AX0, ya, 0), isoF(AX0, yb, 0), isoF(AX0, yb, roofZ(yb)), isoF(AX0, ya, roofZ(ya))], col);
      LINE(c, isoF(AX0, ya, 0), isoF(AX0, ya, roofZ(ya)), 'rgba(40,26,18,0.45)');
    }
    LINE(c, isoF(AX0, AY0, AKNEE), isoF(AX0, AMID, ARZ), '#2e2016'); LINE(c, isoF(AX0, AMID, ARZ), isoF(AX0, AY1, AKNEE), '#2e2016');
    LINE(c, isoF(AX0, AMID, ARZ + 1), isoF(AX0, AY1, AKNEE + 1), '#4a3426');
    const ring = (k, col) => { const pts = []; for (let a = 0; a < 6.2832; a += 0.2) pts.push(isoF(AX0 + 0.01, AWIN.y + Math.cos(a) * AWIN.ry * k, AWIN.z + Math.sin(a) * AWIN.rz * k)); P.poly(c, pts, col); };
    ring(1.2, '#3a281c'); ring(1.08, '#5a4030'); ring(1, '#1a2140');
    const rw = SC.rng(17); for (let k = 0; k < 10; k++) { const a = rw() * 6.28, r = Math.sqrt(rw()) * 0.85, p = isoF(AX0 + 0.01, AWIN.y + Math.cos(a) * AWIN.ry * r, AWIN.z + Math.sin(a) * AWIN.rz * r); PX(c, p[0], p[1], rw() < 0.6 ? '#f4eed8' : '#9fb0e0'); }
    { const m = isoF(AX0 + 0.01, AWIN.y + 0.35, AWIN.z + 12); P.ellipse(c, m[0], m[1], 4, 4, '#efe6c8'); P.ellipse(c, m[0] - 2, m[1] - 1, 3.5, 3.5, '#1a2140'); }
    F(c, 'x', AX0 + 0.01, AWIN.y - 0.03, AWIN.y + 0.03, AWIN.z - AWIN.rz, AWIN.z + AWIN.rz, '#3a281c');
    F(c, 'x', AX0 + 0.01, AWIN.y - AWIN.ry, AWIN.y + AWIN.ry, AWIN.z - 1, AWIN.z + 1, '#3a281c');
    B(c, AX0, AWIN.y - 0.6, 0.1, 1.2, 2, AWIN.z - AWIN.rz - 6, '#6a4a32', { top: '#8a6a4a' });
    // the cut-away east end: the ends of the ridge and the back slope
    LINE(c, slopeP(AX1, 0), slopeP(AX1, 1, 1), '#8a6a4a');
    aBack = o;
  }
  function buildAtticLight() {
    const o = mkCv(AFX0, AFY0, AFX1, AFY1), c = o.c;
    pool(c, AX0 + 7, AY0 + 4.5, 6.5, WARM, 0.03);
    for (const ob of OB) {
      if (!inA(ob.i, ob.j)) continue;
      if (ob.t === 'ltable' && ob.lamp) { pool(c, ob.i + 0.5, ob.j + 0.5, 1.6, '255,226,150', 0.06); const p = isoF(ob.i + 0.5, ob.j + 0.5, 30); halo(c, p[0], p[1], 30, '255,236,170', 0.09); }
      if (ob.t === 'sidetable' || ob.t === 'lampFloor') { pool(c, ob.i + 0.6, ob.j + 0.5, 1.8, WARM, 0.07); const p = isoF(ob.i + 0.45, ob.j + 0.45, ob.t === 'lampFloor' ? 56 : 27); halo(c, p[0], p[1], 34, WARM, 0.09); }
    }
    // cool light from the round window and the skylight
    pool(c, AX0 + 1.3, AMID, 1.5, '150,170,235', 0.05);
    P.poly(c, [isoF(ASKY.x0 + 0.1, AY0 + 2.2, 0), isoF(ASKY.x1 + 0.1, AY0 + 2.2, 0), isoF(ASKY.x1 + 0.4, AY0 + 3.7, 0), isoF(ASKY.x0 + 0.4, AY0 + 3.7, 0)], 'rgba(150,170,235,0.05)');
    // the eaves and the far corners stay dim
    P.poly(c, [isoF(AX0, AY0, 0), isoF(AX1, AY0, 0), isoF(AX1, AY0, ARZ), isoF(AX0, AY0, ARZ)], 'rgba(10,6,16,0.0)');
    // string lights: draped along the back slope between the rafters, and one along the ridge
    const W8 = ['#ffe2a0', '#ffd27a', '#fff0c8', '#ffc890'];
    const strand = (p0, p1, sag, n) => {
      const pt = (t) => [p0[0] + (p1[0] - p0[0]) * t, p0[1] + (p1[1] - p0[1]) * t + sag * 4 * t * (1 - t)];
      let prev = pt(0);
      for (let k = 1; k <= 20; k++) { const q = pt(k / 20); LINE(c, prev, q, 'rgba(58,40,30,0.7)'); prev = q; }
      for (let k = 0; k < n; k++) {
        const q = pt((k + 0.5) / n), col = W8[k % W8.length], x = Math.round(q[0]), y = Math.round(q[1]) + 1;
        halo(c, x, y + 1, 7, rgbOf(col), 0.1); P.rect(c, x, y, 1, 2, col); PX(c, x, y, '#fffaf0'); ABULBS.push([x, y, col]);
      }
    };
    for (let x = AX0 + 1; x < AX1 - 2; x += 2) if (x < ASKY.x0 - 1 || x > ASKY.x1) strand(slopeP(x, 0.42, 3), slopeP(x + 2, 0.42, 3), 6, 4);
    strand(isoF(AX0 + 0.3, AMID + 0.12, ARZ - 9), isoF(AX0 + 7, AMID + 0.12, ARZ - 9), 9, 8);
    strand(isoF(AX0 + 7, AMID + 0.12, ARZ - 9), isoF(AX1 - 0.4, AMID + 0.12, ARZ - 9), 9, 8);
    aLight = o;
  }
  function atticInit() { if (!aFloor) { buildAtticFloor(); buildAtticBack(); buildAtticLight(); } }
  function atticRain(ctx) {                          // live rain in the round window and on the skylight
    const t = NOW / 1000, pa = ctx.globalAlpha;
    if (SEASON === 'winter') { atticSnow(ctx, t); return; }
    if (REDUCED || !rainOn) return;
    ctx.globalAlpha = pa * 0.6;
    for (let k = 0; k < 14; k++) {
      const ph = (t * 1.3 + k * 0.371) % 1, u = ((k * 0.618) % 1) * 1.8 - 0.9 - ph * 0.12, v = 1 - ph * 2;
      if (u * u + v * v > 0.8) continue;
      const p = isoF(AX0 + 0.01, AWIN.y + u * AWIN.ry, AWIN.z + v * AWIN.rz); P.rect(ctx, p[0], p[1], 1, 3, '#a8b8e0');
    }
    for (let k = 0; k < 12; k++) {
      const ph = (t * 0.55 + k * 0.29) % 1, x = ASKY.x0 + 0.12 + ((k * 0.618) % 1) * 1.4, s = ASKY.s1 - 0.02 - ph * (ASKY.s1 - ASKY.s0 - 0.04);
      const p = slopeP(x, s); P.rect(ctx, p[0], p[1], 1, 2, k & 1 ? '#c8d4f0' : '#8a9ac8');
    }
    ctx.globalAlpha = pa;
  }
  function atticDrawables() {                        // static back + live rain first, the furniture in between, the low front edge last
    const box = [AFX0, AFY0, AFX1, AFY1];
    ALL_A.push({ d: -1e6, layer: 0, bx0: box[0], by0: box[1], bx1: box[2], by1: box[3], draw: (ctx) => { atticInit(); blitPart(ctx, aBack, lastView); atticRain(ctx); } });
    ALL_A.push({ d: 1e6, layer: 0, bx0: box[0], by0: box[1], bx1: box[2], by1: box[3], draw: (ctx) => {
      F(ctx, 'y', AY1, AX0, AX1, 0, 9, '#4a3528'); F(ctx, 'x', AX1, AY0, AY1, 0, 9, '#3e2c21');
      LINE(ctx, isoF(AX0, AY1, 9), isoF(AX1, AY1, 9), '#7a5a42'); LINE(ctx, isoF(AX1, AY0, 9), isoF(AX1, AY1, 9), '#6a4c38');
      for (let x = AX0 + 1; x < AX1; x += 2) { const p = isoF(x, AY1, 11); P.rect(ctx, p[0] - 2, p[1] - 2, 4, 3, '#3e2a1e'); PX(ctx, p[0] - 1, p[1] - 1, '#6a4a32'); }
    } });
  }

  SC.world = {
    W: GW, H: GH, BW: W, BH: H, spawn, seats, beds, gameTables, barista, interactables,
    zones: ZONES.filter(Boolean),
    walkable: (i, j) => walkableT(Math.floor(i), Math.floor(j)),
    isStaff: (i, j) => inb(Math.floor(i), Math.floor(j)) && kind[idx(Math.floor(i), Math.floor(j))] === K_STAFF,
    // floors: 0 = ground, 1 = the attic. portals join a tile downstairs (a) with one upstairs (b).
    floorAt: (x, y) => floorAt(+x, +y), portals: PORTALS.map((p) => ({ id: p.id, a: p.a.slice(), b: p.b.slice() })),
    portalAt: (i, j) => PORTALS.some((p) => (p.a[0] === i && p.a[1] === j) || (p.b[0] === i && p.b[1] === j)),
    attic: { x0: AX0, y0: AY0, x1: AX1, y1: AY1 },
    // bed decorating: ids for state.bedDecor (bed id -> { blanket, poster }), and a flat poster image for menus
    decor: { blankets: BLANKETS.map(([id, name, color]) => ({ id, name, color })), posters: POSTERS.map(([id, name]) => ({ id, name })) },
    posterCanvas: (id, scale) => posterCanvas(String(id), scale),
    zoneAt: (x, y) => ZONES[zoneIdx(x, y)],
    drawFloor, drawables, drawLighting,
    bg: BGC,
    prepare: init,
    // rain: open air is 0 indoors and 1 outside or in the garden; setRain(false) stops the drops (it stays night either way)
    openAir: (x, y) => openAir(x, y),
    setRain: (on) => { rainOn = !!on; },
    raining: () => rainOn,
    // winter decorations: 'none' | 'winter', saved per player; setSeason fires 'cafe:season' on document
    get season() { return readSeason(); },
    setSeason: (s) => setSeason(s),
    debugCut: () => ({ room: ZONES[cutRoom] ? ZONES[cutRoom].id : null, cut: CUTS.filter((w) => w.t > 0.5).length, total: CUTS.length }),
  };
})(window.SC);
