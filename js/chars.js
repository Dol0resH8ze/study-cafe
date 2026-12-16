/* Study Cafe v2 — characters (owner: CHARS agent).  Exposes SC.chars only.
   Each person is a tiny 3D figure (ellipsoids, capsules, boxes and a lathed torso) that is
   ray-cast once per pixel into crisp pixel art: 3-tone light from the upper-left, contact
   shading between parts, a 1 px outline in a darker version of the local colour, then a few
   hand-placed face pixels.  Every rendered frame is cached with SC.px.sprite and blitted. */
(function (SC) {
  'use strict';
  const P = SC.px;
  const S2 = Math.SQRT1_2;

  /* ------------------------------------------------------------------ options */
  const ch = (pairs) => pairs.map((p) => ({ id: p[0], label: p[1] }));
  const shop = (rows) => rows.map((p) => Object.assign({ id: p[0], label: p[1], p: p[2] }, p[3] ? { c: p[3] } : {}));
  const OPTIONS = [
    { key: 'body', label: 'Body', type: 'choice', values: ch([['m', 'Man'], ['f', 'Woman']]) },
    { key: 'skin', label: 'Skin tone', type: 'color',
      values: ['#f2d6c2', '#e8c1a0', '#d8a682', '#c38a63', '#a76e49', '#885437', '#6a4029', '#4b2d1f'] },
    { key: 'hair', label: 'Hair', type: 'choice', values: ch([['short', 'Short'], ['swept', 'Swept fringe'],
      ['buzz', 'Buzz cut'], ['bob', 'Bob'], ['long', 'Long'], ['pony', 'Ponytail'], ['bun', 'Bun'],
      ['braids', 'Braids'], ['curly', 'Curly'], ['afro', 'Afro'], ['bald', 'Bald']]) },
    { key: 'hairC', label: 'Hair colour', type: 'color',
      values: ['#221a16', '#3d281b', '#5b3a23', '#7b4b2b', '#8f4026', '#b56a37', '#9d7c4c', '#d0ae70',
        '#e2d6bc', '#8e8a85', '#3d6669', '#6a3c5c'] },
    { key: 'top', label: 'Top', type: 'choice', values: ch([['tee', 'T-shirt'], ['tank', 'Tank top'],
      ['hoodie', 'Hoodie'], ['sweater', 'Sweater'], ['shirt', 'Shirt'], ['jacket', 'Jacket']]) },
    { key: 'topC', label: 'Top colour', type: 'color',
      values: ['#e6ddca', '#f0ece4', '#3b3d43', '#2f3b54', '#3e5b47', '#879877', '#6e6a3d', '#c69f45',
        '#a8562f', '#c47c5c', '#6d2f3a', '#c78e90', '#867aa0', '#4f6d8d', '#b08a5d', '#2f6a67'] },
    { key: 'bottom', label: 'Bottoms', type: 'choice', values: ch([['pants', 'Trousers'], ['shorts', 'Shorts'],
      ['skirt', 'Skirt'], ['longskirt', 'Long skirt']]) },
    { key: 'botC', label: 'Bottoms colour', type: 'color',
      values: ['#3b5172', '#28314b', '#26262b', '#4b4c52', '#a8956c', '#5b4433', '#555b3b', '#8c8e92',
        '#5f2b31', '#d3c8af'] },
    { key: 'shoes', label: 'Shoes', type: 'color',
      values: ['#e9e5dc', '#2c2928', '#6b4a33', '#a37a52', '#7e8288', '#983e35', '#2f3a53', '#4c6146'] },
    { key: 'acc', label: 'Extra', type: 'choice', values: ch([['none', 'None'], ['glasses', 'Glasses'],
      ['headphones', 'Headphones'], ['beanie', 'Beanie'], ['cap', 'Cap'], ['scarf', 'Scarf']]) },
    { key: 'accC', label: 'Extra colour', type: 'color',
      values: ['#2f3138', '#8c3232', '#c6a043', '#3f6b53', '#3d5173', '#ddd6c6', '#b76c7d', '#6b4b7b'] },
    // bean shop: p = price in beans (0 = free). main.js keeps track of what you own.
    { key: 'hat', label: 'Hat', type: 'choice', shop: true, values: shop([['none', 'None', 0], ['sprout', 'Sprout', 15],
      ['bow', 'Bow', 25], ['catears', 'Cat ears', 40], ['beret', 'Beret', 50], ['flowers', 'Flower crown', 60],
      ['party', 'Party hat', 75], ['chef', 'Chef hat', 90], ['halo', 'Halo', 120], ['crown', 'Crown', 150]]) },
    { key: 'tag', label: 'Name tag', type: 'choice', shop: true, nodraw: true, values: shop([['plain', 'Classic', 0, '#3a2a20'],
      ['mint', 'Mint', 20, '#86cdb0'], ['rose', 'Rose', 20, '#eba5b8'], ['sky', 'Sky', 20, '#93c3ea'],
      ['lilac', 'Lilac', 30, '#bca7e6'], ['gold', 'Gold', 80, '#ecc85e']]) },
  ];
  const OPT = {};
  for (const o of OPTIONS) OPT[o.key] = o.type === 'color' ? o.values.slice() : o.values.map((v) => v.id);

  const pick = (a) => a[Math.floor(Math.random() * a.length) % a.length];
  const wpick = (pairs) => {        // [[value, weight], ...]
    let tot = 0; for (const p of pairs) tot += p[1];
    let r = Math.random() * tot;
    for (const p of pairs) { r -= p[1]; if (r < 0) return p[0]; }
    return pairs[0][0];
  };

  function randomLook() {
    const f = Math.random() < 0.5;
    const L = {};
    L.body = f ? 'f' : 'm';
    L.skin = pick(OPT.skin);
    L.hair = f
      ? wpick([['long', 4], ['pony', 3], ['bun', 3], ['bob', 3], ['braids', 2], ['curly', 2], ['afro', 1], ['swept', 1], ['short', 1], ['buzz', 0.3]])
      : wpick([['short', 4], ['swept', 3], ['buzz', 2], ['curly', 2], ['afro', 1], ['bald', 1], ['long', 0.6], ['pony', 0.5], ['bun', 0.4], ['braids', 0.6], ['bob', 0.2]]);
    L.hairC = wpick(OPT.hairC.map((c, i) => [c, i < 9 ? 3 : 1]));
    L.top = pick(OPT.top);
    if (!f && L.top === 'tank' && Math.random() < 0.5) L.top = 'tee';
    L.topC = pick(OPT.topC);
    L.bottom = f ? wpick([['pants', 4], ['shorts', 1.5], ['skirt', 2.5], ['longskirt', 1.5]])
      : wpick([['pants', 6], ['shorts', 2], ['skirt', 0.15], ['longskirt', 0.1]]);
    L.botC = pick(OPT.botC);
    if (L.botC === L.topC) L.botC = OPT.botC[0];
    L.shoes = pick(OPT.shoes);
    L.acc = wpick([['none', 5], ['glasses', 2], ['headphones', 1.2], ['beanie', 1], ['cap', 1], ['scarf', 1]]);
    L.accC = pick(OPT.accC);
    L.hat = 'none'; L.tag = 'plain';          // shop items are never handed out at random
    return L;
  }

  function cleanLook(x) {
    const L = {};
    let src = null;
    try { if (x && typeof x === 'object' && !Array.isArray(x)) src = x; } catch (e) { src = null; }
    for (const o of OPTIONS) {
      const ok = OPT[o.key];
      let v;
      try { v = src ? src[o.key] : undefined; } catch (e) { v = undefined; }
      if (typeof v === 'string') {
        if (o.type === 'color') v = v.toLowerCase();
        if (ok.indexOf(v) < 0) v = undefined;
      } else v = undefined;
      L[o.key] = v === undefined ? ok[0] : v;
    }
    return L;
  }

  /* ------------------------------------------------------------------ vectors */
  const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
  const madd = (a, b, s) => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const vlen = (a) => Math.sqrt(dot(a, a));
  const nrm = (a) => { const l = vlen(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const lerp = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

  /* ------------------------------------------------------------------ colours */
  const RGB = new Map();
  const rgb = (hex) => {
    let c = RGB.get(hex);
    if (!c) { const n = parseInt(hex.slice(1), 16); c = [n >> 16, (n >> 8) & 255, n & 255]; RGB.set(hex, c); }
    return c;
  };
  const RAMPS = new Map();
  // tones: 0 light, 1 base, 2 shadow, 3 deep (contact) ; .o = outline
  function ramp(base, kind) {
    const key = base + (kind || '');
    let r = RAMPS.get(key);
    if (r) return r;
    let hi, lo, dp, ol;
    if (kind === 'skin') {
      hi = P.mix(P.shade(base, 0.13), '#fff0e2', 0.10);
      lo = P.mix(P.shade(base, -0.16), '#8a3a30', 0.12);
      dp = P.mix(P.shade(base, -0.30), '#5c2422', 0.18);
      ol = P.mix(P.shade(base, -0.56), '#2a1210', 0.30);
    } else {
      hi = P.mix(P.shade(base, 0.16), '#fff2d8', 0.08);
      lo = P.mix(P.shade(base, -0.22), '#2b2442', 0.10);
      dp = P.mix(P.shade(base, -0.40), '#1f1830', 0.16);
      ol = P.mix(P.shade(base, -0.62), '#170f1d', 0.30);
    }
    r = { c: [rgb(hi), rgb(base), rgb(lo), rgb(dp)], o: rgb(ol), hex: base };
    RAMPS.set(key, r);
    return r;
  }

  /* ------------------------------------------------------------------ ray casting
     Ground frame: X = screen right, Y = toward the viewer (screen y = 0.5*Y - Z), Z = up.
     A pixel's ray runs into the scene along RD; the nearest hit wins.                        */
  const RL = Math.sqrt(1.25), RD = [0, -1 / RL, -0.5 / RL], Y0 = 220;
  const LIGHT = nrm([-0.62, 0.40, 0.68]);
  let HF = 0;     // set by hit functions: 1 = hit the inside (back) of a clipped shell

  function mkEll(c, u, r, ramp_, o) {
    const d = [0, 1, 2].map((k) => (RD[1] * u[k][1] + RD[2] * u[k][2]) / r[k]);
    return Object.assign({ k: 0, c, u, r, d, ramp: ramp_, bc: c, bR: Math.max(r[0], r[1], r[2]) }, o);
  }
  function mkCap(a, b, r, ramp_, o) {
    const ba = sub(b, a);
    return Object.assign({ k: 1, a, b, r, ba, baba: dot(ba, ba) || 1e-6, ramp: ramp_, bc: lerp(a, b, 0.5), bR: vlen(ba) / 2 + r }, o);
  }
  function mkBox(c, u, h, ramp_, o) {
    return Object.assign({ k: 2, c, u, h, ramp: ramp_, bc: c, bR: vlen(h) }, o);
  }
  function mkLathe(org, u, keys, ramp_, o) {
    const h0 = keys[0][0], h1 = keys[keys.length - 1][0];
    let m = 0; for (const k of keys) m = Math.max(m, k[1], k[2], k[3]);
    const bc = madd(org, u[2], (h0 + h1) / 2);
    return Object.assign({ k: 3, o: org, u, keys, h0, h1, ramp: ramp_, bc, bR: Math.sqrt(((h1 - h0) / 2) ** 2 + m * m) + 0.3 }, o);
  }

  function hitEll(p, ro) {
    const c = p.c, u = p.u, r = p.r, d = p.d;
    const qx = ro[0] - c[0], qy = ro[1] - c[1], qz = ro[2] - c[2];
    const o0 = (qx * u[0][0] + qy * u[0][1] + qz * u[0][2]) / r[0];
    const o1 = (qx * u[1][0] + qy * u[1][1] + qz * u[1][2]) / r[1];
    const o2 = (qx * u[2][0] + qy * u[2][1] + qz * u[2][2]) / r[2];
    const A = d[0] * d[0] + d[1] * d[1] + d[2] * d[2];
    const B = o0 * d[0] + o1 * d[1] + o2 * d[2];
    const C = o0 * o0 + o1 * o1 + o2 * o2 - 1;
    const h = B * B - A * C;
    if (h < 0) return -1;
    const s = Math.sqrt(h), t1 = (-B - s) / A;
    if (!p.clip) return t1;
    if (p.clip(o0 + t1 * d[0], o1 + t1 * d[1], o2 + t1 * d[2])) return t1;
    const t2 = (-B + s) / A;
    if (p.inner !== false && p.clip(o0 + t2 * d[0], o1 + t2 * d[1], o2 + t2 * d[2])) { HF = 1; return t2; }
    return -1;
  }
  function hitSphere(ro, c, r) {
    const ox = ro[0] - c[0], oy = ro[1] - c[1], oz = ro[2] - c[2];
    const b = oy * RD[1] + oz * RD[2], cc = ox * ox + oy * oy + oz * oz - r * r, h = b * b - cc;
    return h > 0 ? -b - Math.sqrt(h) : -1;
  }
  function hitCap(p, ro) {     // capsule, after Inigo Quilez
    const a = p.a, ba = p.ba, baba = p.baba, r = p.r;
    const oa0 = ro[0] - a[0], oa1 = ro[1] - a[1], oa2 = ro[2] - a[2];
    const bard = ba[1] * RD[1] + ba[2] * RD[2];
    const baoa = ba[0] * oa0 + ba[1] * oa1 + ba[2] * oa2;
    const rdoa = RD[1] * oa1 + RD[2] * oa2;
    const oaoa = oa0 * oa0 + oa1 * oa1 + oa2 * oa2;
    const A = baba - bard * bard;
    if (A < 1e-7) {
      const t1 = hitSphere(ro, a, r), t2 = hitSphere(ro, p.b, r);
      if (t1 < 0) return t2; if (t2 < 0) return t1; return Math.min(t1, t2);
    }
    const B = baba * rdoa - baoa * bard;
    const C = baba * oaoa - baoa * baoa - r * r * baba;
    const h = B * B - A * C;
    if (h < 0) return -1;
    const t = (-B - Math.sqrt(h)) / A;
    const y = baoa + t * bard;
    if (y > 0 && y < baba) return t;
    return hitSphere(ro, y <= 0 ? a : p.b, r);
  }
  function hitBox(p, ro) {
    let tn = -1e9, tf = 1e9;
    for (let k = 0; k < 3; k++) {
      const u = p.u[k];
      const o = (ro[0] - p.c[0]) * u[0] + (ro[1] - p.c[1]) * u[1] + (ro[2] - p.c[2]) * u[2];
      const d = RD[1] * u[1] + RD[2] * u[2], h = p.h[k];
      if (Math.abs(d) < 1e-9) { if (o < -h || o > h) return -1; continue; }
      let t1 = (-h - o) / d, t2 = (h - o) / d;
      if (t1 > t2) { const s = t1; t1 = t2; t2 = s; }
      if (t1 > tn) tn = t1;
      if (t2 < tf) tf = t2;
      if (tn > tf) return -1;
    }
    return tn > 0 ? tn : -1;
  }
  let PA = 0, PF = 0, PB = 0;
  function prof(p, h) {
    const K = p.keys;
    let i = 1;
    while (i < K.length - 1 && K[i][0] < h) i++;
    const a = K[i - 1], b = K[i], t = clamp((h - a[0]) / ((b[0] - a[0]) || 1), 0, 1);
    PA = a[1] + (b[1] - a[1]) * t; PF = a[2] + (b[2] - a[2]) * t; PB = a[3] + (b[3] - a[3]) * t;
  }
  function latheF(p, x, y, z) {   // implicit: <= 0 inside
    const q0 = x - p.o[0], q1 = y - p.o[1], q2 = z - p.o[2], u = p.u;
    const h = q0 * u[2][0] + q1 * u[2][1] + q2 * u[2][2];
    if (h < p.h0) return (p.h0 - h) + 0.001;
    if (h > p.h1) return (h - p.h1) + 0.001;
    const lx = q0 * u[0][0] + q1 * u[0][1] + q2 * u[0][2];
    const ly = q0 * u[1][0] + q1 * u[1][1] + q2 * u[1][2];
    prof(p, h);
    const b = ly > 0 ? PF : PB;
    return (lx * lx) / (PA * PA) + (ly * ly) / (b * b) - 1;
  }
  function hitLathe(p, ro) {
    const c = p.bc;
    const ox = ro[0] - c[0], oy = ro[1] - c[1], oz = ro[2] - c[2];
    const b = oy * RD[1] + oz * RD[2], cc = ox * ox + oy * oy + oz * oz - p.bR * p.bR, h = b * b - cc;
    if (h < 0) return -1;
    const s = Math.sqrt(h), tEnd = -b + s, step = 0.2;
    for (let t = -b - s; t <= tEnd; t += step) {
      if (latheF(p, ro[0], ro[1] + RD[1] * t, ro[2] + RD[2] * t) <= 0) {
        let lo = t - step, hi = t;
        for (let k = 0; k < 6; k++) {
          const m = (lo + hi) / 2;
          if (latheF(p, ro[0], ro[1] + RD[1] * m, ro[2] + RD[2] * m) <= 0) hi = m; else lo = m;
        }
        return hi;
      }
    }
    return -1;
  }
  const HIT = [hitEll, hitCap, hitBox, hitLathe];

  function local(p, pt) {        // point in a prim's local frame (ell: normalised)
    const c = p.k === 3 ? p.o : p.c, u = p.u;
    const q = sub(pt, c);
    const l = [dot(q, u[0]), dot(q, u[1]), dot(q, u[2])];
    if (p.k === 0) { l[0] /= p.r[0]; l[1] /= p.r[1]; l[2] /= p.r[2]; }
    return l;
  }
  function capS(p, pt) { return clamp(dot(sub(pt, p.a), p.ba) / p.baba, 0, 1); }

  function normal(p, pt) {
    if (p.k === 0) {
      const l = local(p, pt), u = p.u, r = p.r;
      return nrm(add(add(mul(u[0], l[0] / r[0]), mul(u[1], l[1] / r[1])), mul(u[2], l[2] / r[2])));
    }
    if (p.k === 1) return nrm(sub(pt, madd(p.a, p.ba, capS(p, pt))));
    if (p.k === 2) {
      const l = local(p, pt);
      let best = 0, bv = -1;
      for (let k = 0; k < 3; k++) { const v = Math.abs(l[k]) / p.h[k]; if (v > bv) { bv = v; best = k; } }
      return mul(p.u[best], l[best] < 0 ? -1 : 1);
    }
    const e = 0.3;
    const g = [latheF(p, pt[0] + e, pt[1], pt[2]) - latheF(p, pt[0] - e, pt[1], pt[2]),
      latheF(p, pt[0], pt[1] + e, pt[2]) - latheF(p, pt[0], pt[1] - e, pt[2]),
      latheF(p, pt[0], pt[1], pt[2] + e) - latheF(p, pt[0], pt[1], pt[2] - e)];
    return nrm(g);
  }

  /* raster: prims -> RGBA pixels (with outline), returns {img, ox, oy, w, h} cropped */
  function raster(scene, W, H, ox, oy) {
    const prims = scene.prims, N = W * H;
    const pid = new Int16Array(N).fill(-1), tb = new Float32Array(N), fl = new Uint8Array(N);
    const ro = [0, 0, 0];
    for (let k = 0; k < prims.length; k++) {
      const pr = prims[k];
      const cx = pr.bc[0], cy = 0.5 * pr.bc[1] - pr.bc[2], R = pr.bR;
      const i0 = Math.max(0, Math.floor(cx - R + ox) - 1), i1 = Math.min(W - 1, Math.ceil(cx + R + ox) + 1);
      const j0 = Math.max(0, Math.floor(cy - R * 1.12 + oy) - 1), j1 = Math.min(H - 1, Math.ceil(cy + R * 1.12 + oy) + 1);
      const hit = HIT[pr.k];
      for (let j = j0; j <= j1; j++) {
        const sy = j - oy + 0.5;
        for (let i = i0; i <= i1; i++) {
          ro[0] = i - ox + 0.5; ro[1] = Y0; ro[2] = 0.5 * Y0 - sy;
          HF = 0;
          const t = hit(pr, ro);
          if (t > 0) {
            const n = j * W + i;
            if (pid[n] < 0 || t < tb[n]) { pid[n] = k; tb[n] = t; fl[n] = HF; }
          }
        }
      }
    }
    // shade
    const rp = new Array(N), tone = new Int8Array(N);
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
      const n = j * W + i, k = pid[n];
      if (k < 0) continue;
      const pr = prims[k], t = tb[n], sy = j - oy + 0.5;
      const pt = [i - ox + 0.5, Y0 + RD[1] * t, 0.5 * Y0 - sy + RD[2] * t];
      let nn = normal(pr, pt);
      if (fl[n]) nn = mul(nn, -1);
      const r = pr.paint ? pr.paint(pr, pt, nn) : pr.ramp;
      rp[n] = r;
      if (pr.flat != null) { tone[n] = pr.flat; continue; }
      const d = dot(nn, LIGHT) + (pr.lit || 0);
      tone[n] = d > 0.56 ? 0 : d > 0.02 ? 1 : 2;
      if (r.tone != null) tone[n] = Math.min(3, Math.max(0, tone[n] + r.tone));
    }
    // contact shading: a pixel next to a clearly nearer, different part gets one step darker
    const t2 = new Int8Array(tone);
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
      const n = j * W + i, k = pid[n];
      if (k < 0) continue;
      const g = prims[k].g, t = tb[n];
      let occ = false;
      const nb = [i > 0 ? n - 1 : -1, i < W - 1 ? n + 1 : -1, j > 0 ? n - W : -1, j < H - 1 ? n + W : -1];
      for (const m of nb) {
        if (m < 0 || pid[m] < 0) continue;
        const q = prims[pid[m]];
        if (q.g !== g && tb[m] < t - 2.2) { occ = true; break; }
      }
      if (occ) t2[n] = Math.min(3, Math.max(2, tone[n] + 1));
    }
    // decals (face pixels etc.)
    const col = new Array(N);
    if (scene.decals) {
      for (const d of scene.decals) {
        const i = d[0] + ox, j = d[1] + oy;
        if (i < 0 || j < 0 || i >= W || j >= H) continue;
        const n = j * W + i, k = pid[n];
        const mode = d[3] || 0;
        if (mode === 0 && (k < 0 || !prims[k].face)) continue;
        if (mode === 1 && k < 0) continue;
        if (mode === 3 && (k < 0 || !prims[k].face && !prims[k].hairp)) continue;
        if (mode === 2 && k < 0) { pid[n] = d[4]; tb[n] = 1; rp[n] = prims[d[4]].ramp; }
        if (typeof d[2] === 'number') t2[n] = d[2];
        else if (d[2] && d[2].c) { rp[n] = d[2]; t2[n] = d[5] != null ? d[5] : 1; }
        else col[n] = rgb(d[2]);
      }
    }
    // compose + outline
    const out = new Uint8ClampedArray(N * 4);
    let x0 = W, y0 = H, x1 = -1, y1 = -1;
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
      const n = j * W + i;
      let c = null;
      if (pid[n] >= 0) c = col[n] || rp[n].c[t2[n]];
      else {
        let best = -1, bt = 1e9;
        const nb = [j < H - 1 ? n + W : -1, i > 0 ? n - 1 : -1, i < W - 1 ? n + 1 : -1, j > 0 ? n - W : -1];
        for (const m of nb) if (m >= 0 && pid[m] >= 0 && tb[m] < bt) { bt = tb[m]; best = m; }
        if (best >= 0) c = rp[best].o;
      }
      if (!c) continue;
      out[n * 4] = c[0]; out[n * 4 + 1] = c[1]; out[n * 4 + 2] = c[2]; out[n * 4 + 3] = 255;
      if (i < x0) x0 = i; if (i > x1) x1 = i; if (j < y0) y0 = j; if (j > y1) y1 = j;
    }
    if (x1 < 0) return { img: null, w: 1, h: 1, ox: 0, oy: 0 };
    const w = x1 - x0 + 1, h = y1 - y0 + 1;
    const img = new ImageData(w, h);
    for (let j = 0; j < h; j++) {
      const s = ((j + y0) * W + x0) * 4;
      img.data.set(out.subarray(s, s + w * 4), j * w * 4);
    }
    return { img, w, h, ox: ox - x0, oy: oy - y0 };
  }

  /* ------------------------------------------------------------------ rig */
  // screen dir -> facing vector in the ground frame (X right, Y toward viewer)
  const FV = [[0, 1], [-S2, S2], [-1, 0], [-S2, -S2], [0, -1], [S2, -S2], [1, 0], [S2, S2]];
  // face view class + mirror per screen dir
  const VIEW = [[0, 1], [1, -1], [2, -1], [3, -1], [4, 1], [3, 1], [2, 1], [1, 1]];

  const DIM = {
    m: { zs: 1, sh: 5.2, hip: 2.3, upR: 1.55, foR: 1.35, handR: 1.25, thR: 2.15, shR: 1.6, footR: 1.35, neckR: 1.5,
      head: [3.45, 3.7, 3.75], jaw: [2.75, 2.6, 1.9], abd: 0.13,
      torso: [[0, 2.6, 2.0, 2.2], [1.2, 4.2, 2.5, 2.8], [4.5, 4.4, 2.6, 2.7], [8, 4.2, 2.5, 2.4], [11.5, 4.9, 2.9, 2.6],
        [14, 5.4, 2.8, 2.6], [15.6, 4.8, 2.4, 2.4], [16.7, 2.8, 1.8, 1.8]] },
    f: { zs: 0.975, sh: 4.5, hip: 2.45, upR: 1.35, foR: 1.2, handR: 1.15, thR: 2.2, shR: 1.55, footR: 1.2, neckR: 1.3,
      head: [3.35, 3.6, 3.65], jaw: [2.3, 2.4, 1.7], abd: 0.11,
      torso: [[0, 2.8, 2.1, 2.4], [1.2, 4.6, 2.6, 3.1], [4.2, 4.8, 2.6, 3.0], [7.8, 3.5, 2.3, 2.2], [10.2, 4.0, 3.3, 2.3],
        [11.8, 4.15, 3.35, 2.3], [13.8, 4.5, 2.4, 2.3], [15.4, 4.1, 2.1, 2.1], [16.4, 2.6, 1.7, 1.7]] },
  };
  const HEM = { tee: 3.4, tank: 3.8, hoodie: 2.6, sweater: 3.0, shirt: 5.6, jacket: 1.0 };
  const PANTS_TOP = 5.2;

  const hairline = (y, front, side, back) => (y >= 0 ? side + (front - side) * Math.min(1, y * 1.3) : side + (back - side) * Math.min(1, -y * 1.3));
  const hash3 = (x, y, z) => { let h = (Math.floor(x) * 73856093) ^ (Math.floor(y) * 19349663) ^ (Math.floor(z) * 83492791); h = (h ^ (h >>> 13)) * 1274126177; return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };

  function palette(L) {
    const lightHair = ['#d0ae70', '#e2d6bc', '#8e8a85', '#9d7c4c'].indexOf(L.hairC) >= 0;
    const darkShoe = ['#2c2928', '#2f3a53', '#6b4a33', '#4c6146', '#983e35'].indexOf(L.shoes) >= 0;
    return {
      skin: ramp(L.skin, 'skin'),
      hair: ramp(L.hairC),
      hairD: ramp(P.shade(L.hairC, -0.14)),
      buzz: ramp(P.mix(L.hairC, L.skin, 0.38)),
      top: ramp(L.topC),
      topD: ramp(P.mix(P.shade(L.topC, -0.13), '#2b2442', 0.05)),
      topL: ramp(P.shade(L.topC, 0.14)),
      bot: ramp(L.botC),
      shoe: ramp(L.shoes),
      sole: ramp(darkShoe ? '#ddd5c6' : (L.shoes === '#e9e5dc' ? '#b9b2a5' : '#3a3431')),
      acc: ramp(L.accC),
      accD: ramp(P.shade(L.accC, -0.16)),
      accL: ramp(P.shade(L.accC, 0.2)),
      inner: ramp('#e4ddcf'),
      belt: ramp('#4a3426'),
      metal: ramp('#c9b98a'),
      string: ramp(P.mix(L.topC, '#f2ece0', 0.6)),
      cup: ramp('#e7e1d6'), lid: ramp('#f4f0e8'), sleeve: ramp('#b0835a'),
      cover: ramp('#7c3b35'), pages: ramp('#efe6d2'),
      eye: L.zombie ? '#e8473a' : '#211816',
      brow: lightHair ? P.shade(L.hairC, -0.38) : (L.hair === 'bald' ? P.shade(L.skin, -0.45) : P.shade(L.hairC, -0.2)),
      lip: P.mix(P.shade(L.skin, -0.22), '#8c3a3a', L.body === 'f' ? 0.35 : 0.18),
      frame: '#2b272c', lens: '#b9c8cf',
      // shop hats
      leaf: ramp('#79b24f'), stem: ramp('#4e8a3c'), pink: ramp('#eba2a8'), earB: ramp('#3a3236'),
      bow: ramp('#d8475a'), bowD: ramp('#a63044'), beret: ramp('#9a2f3d'), beretD: ramp('#74202f'),
      fl1: ramp('#f28cab'), fl2: ramp('#f6efe2'), fl3: ramp('#f3c74e'), fl4: ramp('#b69ae0'),
      party1: ramp('#4ea3d4'), party2: ramp('#f4c64c'), pom: ramp('#ef6b8e'),
      chef: ramp('#f2eee6'), gold: ramp('#e0b13e'), goldL: ramp('#f8dc7a'), goldD: ramp('#9c7020'), jewel: ramp('#cf3843'),
      halo: ramp('#f7de7c'),
    };
  }

  /* Builds the hair / head-accessory prims around a head.
     hc: head centre (ground), hR/hF/hU: head axes (ground), D: dims. */
  function headPrims(prims, L, C, D, hc, hR, hF, hU, opt) {
    const [a, b, c] = D.head;
    const HB = [hR, hF, hU];
    const at = (x, y, z) => add(add(add(hc, mul(hR, x)), mul(hF, y)), mul(hU, z));
    const lying = !!opt.lying;
    const G_HEAD = 3, G_HAIR = 4;
    prims.push(mkEll(hc, HB, [a, b, c], C.skin, { g: G_HEAD, face: 1 }));
    const jc = at(0, b - D.jaw[1] - 0.35, -c + D.jaw[2] + 0.15);
    prims.push(mkEll(jc, HB, D.jaw, C.skin, { g: G_HEAD, face: 1 }));
    for (const s of [-1, 1]) prims.push(mkEll(at(s * (a - 0.15), -0.4, -0.5), HB, [0.75, 1.0, 1.3], C.skin, { g: G_HEAD, face: 1 }));
    const st = L.hair;
    const shell = (sc, off, clip, rmp, extra) => {
      prims.push(mkEll(at(off[0], off[1], off[2]), HB, [a * sc[0], b * sc[1], c * sc[2]], rmp || C.hair,
        Object.assign({ g: G_HAIR, clip, hairp: 1 }, extra)));
    };
    const curlPaint = (pr, pt) => (hash3(pt[0] * 0.75 + 0.3, pt[1] * 0.75, pt[2] * 0.75) < 0.38 ? C.hairD : C.hair);
    const faceOpen = (x, y, z, w, top) => y > 0.1 && z < top && Math.abs(x) < w;
    const shopHat = L.hat && L.hat !== 'none' && !lying;          // hats come off in bed
    const acc = shopHat && (L.acc === 'beanie' || L.acc === 'cap') ? 'none' : L.acc;   // a shop hat replaces a beanie or cap
    const hatOn = acc === 'beanie' || acc === 'cap';
    if (st === 'short') shell([1.1, 1.08, 1.08], [0, -0.1, 0.25], (x, y, z) => z > hairline(y, 0.42, -0.02, -0.6) || (Math.abs(x) > 0.8 && y > -0.2 && y < 0.35 && z > -0.3));
    else if (st === 'swept') shell([1.12, 1.1, 1.1], [0, 0, 0.3], (x, y, z) => z > hairline(y, 0.22 + 0.3 * x, -0.02, -0.6) || (Math.abs(x) > 0.8 && y > -0.2 && y < 0.35 && z > -0.3));
    else if (st === 'buzz') shell([1.04, 1.04, 1.04], [0, 0, 0.05], (x, y, z) => z > hairline(y, 0.45, 0.02, -0.55), C.buzz);
    else if (st === 'bob') shell([1.2, 1.16, 1.12], [0, -0.2, 0.2], (x, y, z) => z > -0.72 && !faceOpen(x, y, z, 0.8, 0.3));
    else if (st === 'long') {
      shell([1.17, 1.13, 1.1], [0, -0.2, 0.2], (x, y, z) => z > -0.85 && !faceOpen(x, y, z, 0.8, 0.32));
      if (!lying) prims.push(mkEll(at(0, -1.6, -6.2), HB, [a * 1.22, 2.3, 7.6], C.hair, { g: G_HAIR, hairp: 1 }));
      else prims.push(mkEll(at(0, -2.0, 2.6), HB, [a * 1.45, 1.6, 4.6], C.hair, { g: G_HAIR, hairp: 1 }));
    } else if (st === 'pony' || st === 'bun' || st === 'braids') {
      shell([1.06, 1.06, 1.07], [0, -0.05, 0.15], (x, y, z) => z > hairline(y, 0.5, 0.0, -0.55));
      if (st === 'pony') {
        const p0 = at(0, -b * 1.02, 0.9), p1 = lying ? at(0, -b * 1.25, 4) : at(0, -b * 1.3, -3.6), p2 = lying ? at(0, -b * 1.4, 7) : at(0, -b * 1.15, -7.6);
        prims.push(mkCap(p0, p1, 1.45, C.hair, { g: G_HAIR, hairp: 1 }));
        prims.push(mkCap(p1, p2, 1.05, C.hair, { g: G_HAIR, hairp: 1 }));
        prims.push(mkEll(p0, HB, [1.1, 0.7, 0.9], C.accD, { g: G_HAIR }));
      } else if (st === 'bun') {
        prims.push(mkEll(at(0, -b * 0.62, c * 0.88), HB, [2.15, 2.0, 2.0], C.hair, { g: G_HAIR, hairp: 1 }));
      } else if (!lying) {
        for (const s of [-1, 1]) {
          const e0 = at(s * (a - 0.2), -0.9, -1.8), e1 = opt.braidMid(s), e2 = opt.braidEnd(s);
          const band = (pr, pt) => (Math.floor(capS(pr, pt) * pr.nb) % 2 ? C.hairD : C.hair);
          prims.push(mkCap(e0, e1, 1.05, C.hair, { g: G_HAIR, hairp: 1, paint: band, nb: Math.round(vlen(sub(e1, e0)) / 1.4) }));
          prims.push(mkCap(e1, e2, 1.0, C.hair, { g: G_HAIR, hairp: 1, paint: band, nb: Math.round(vlen(sub(e2, e1)) / 1.4) }));
        }
      }
    } else if (st === 'curly') {
      shell([1.28, 1.24, 1.2], [0, -0.35, 0.55], (x, y, z) => z > -0.55 && !faceOpen(x, y, z, 0.74, 0.28), C.hair, { paint: curlPaint });
    } else if (st === 'afro') {
      shell(hatOn ? [1.3, 1.26, 1.2] : [1.5, 1.42, 1.38], [0, -0.45, 1.1], (x, y, z) => z > -0.5 && !faceOpen(x, y, z, 0.64, 0.12), C.hair, { paint: curlPaint });
    }
    // head accessories
    if (acc === 'headphones') {
      const pts = [];
      for (let k = 0; k <= 6; k++) { const th = Math.PI * k / 6; pts.push(at(Math.cos(th) * (a + 1.0), -0.3, Math.sin(th) * (c + 1.5) - 0.2)); }
      for (let k = 0; k < 6; k++) prims.push(mkCap(pts[k], pts[k + 1], 0.62, C.acc, { g: 9 }));
      for (const s of [-1, 1]) prims.push(mkEll(at(s * (a + 0.55), -0.2, -0.4), HB, [0.95, 1.7, 1.95], C.acc, { g: 9 }));
    } else if (acc === 'beanie') {
      shell([1.18, 1.16, 1.16], [0, -0.05, 0.45], (x, y, z) => z > hairline(y, 0.12, 0.0, -0.1), C.acc,
        { g: 9, hairp: 0, paint: (pr, pt) => (local(pr, pt)[2] < 0.32 ? C.accD : C.acc) });
    } else if (acc === 'cap') {
      shell([1.14, 1.13, 1.12], [0, -0.05, 0.4], (x, y, z) => z > hairline(y, 0.28, 0.12, 0.05), C.acc, { g: 9, hairp: 0 });
      prims.push(mkEll(at(0, b * 0.98, c * 0.33), HB, [2.6, 2.7, 0.5], C.accD, { g: 9 }));
    }
    if (shopHat) hatPrims(prims, L, C, at, HB, HAIRS[st] || HAIRS.short, [a, b, c]);
  }

  /* ------------------------------------------------------------------ shop hats
     Each hair style's outer shell: [scale x, y, z, offset y, offset z] around the head centre,
     so a hat can find the top of the hair, the hair surface and a ring around it. */
  const HAIRS = { short: [1.1, 1.08, 1.08, -0.1, 0.25], swept: [1.12, 1.1, 1.1, 0, 0.3], buzz: [1.04, 1.04, 1.04, 0, 0.05],
    bob: [1.2, 1.16, 1.12, -0.2, 0.2], long: [1.17, 1.13, 1.1, -0.2, 0.2], pony: [1.06, 1.06, 1.07, -0.05, 0.15],
    bun: [1.06, 1.06, 1.07, -0.05, 0.15], braids: [1.06, 1.06, 1.07, -0.05, 0.15], curly: [1.28, 1.24, 1.2, -0.35, 0.55],
    afro: [1.5, 1.42, 1.38, -0.45, 1.1], bald: [1, 1, 1, 0, 0] };
  // how far each hat reaches above the top of the hair (used to lift the name tag)
  const HAT_UP = { none: 0, sprout: 3.7, bow: 1.5, catears: 2.4, beret: 0.9, flowers: 0, party: 5.8, chef: 3.5, halo: 2.8, crown: 2.1 };
  const rotB = (B, i, j, t) => {         // turn axes i and j of a basis by t radians
    const cs = Math.cos(t), sn = Math.sin(t), n = B.slice();
    n[i] = add(mul(B[i], cs), mul(B[j], sn)); n[j] = sub(mul(B[j], cs), mul(B[i], sn));
    return n;
  };
  function hatPrims(prims, L, C, at, HB, hs, D3) {
    const [a, b, c] = D3, [sx, sy, sz, hy, hz] = hs;
    const A = a * sx, B = b * sy, Cz = c * sz, top = hz + Cz, G = 10;
    const surf = (x, y) => hz + Cz * Math.sqrt(Math.max(0, 1 - (x / A) ** 2 - ((y - hy) / B) ** 2));
    const ring = (z) => { const q = clamp((z - hz) / Cz, -1, 1), k = Math.sqrt(1 - q * q); return [A * k, B * k]; };
    const hat = L.hat;
    if (hat === 'sprout') {
      const z0 = surf(0.3, hy + 0.2) - 0.5, tip = at(0.5, hy + 0.3, z0 + 2.5);
      prims.push(mkCap(at(0.3, hy + 0.2, z0), tip, 0.45, C.stem, { g: G }));
      const tl = 0.55, lx = 1.5 * Math.cos(tl), lz = 1.5 * Math.sin(tl);
      prims.push(mkEll(at(0.5 - lx, hy + 0.3, z0 + 2.55 + lz), rotB(HB, 0, 2, -tl), [1.55, 0.62, 0.62], C.leaf, { g: G + 1 }));
      prims.push(mkEll(at(0.5 + lx, hy + 0.3, z0 + 2.35 + lz), rotB(HB, 0, 2, tl), [1.55, 0.62, 0.62], C.leaf, { g: G + 1 }));
    } else if (hat === 'catears') {
      const ear = L.hair === 'bald' ? C.earB : (L.hair === 'buzz' ? C.buzz : C.hair), h = 1.95, d = 0.5;
      for (const s of [-1, 1]) {
        const x = s * A * 0.47, y = hy + 0.25, z = surf(x, y) + 0.2;
        const inner = (pr, pt) => {
          const l = local(pr, pt);
          return l[1] > d - 0.14 && l[0] < h - 0.62 && l[2] < h - 0.62 && l[0] + l[2] > 0.55 ? C.pink : pr.ramp;
        };
        prims.push(mkBox(at(x, y, z), rotB(HB, 0, 2, Math.PI / 4 - s * 0.2), [h, d, h], ear, { g: G + (s > 0 ? 1 : 0), paint: inner }));
      }
    } else if (hat === 'bow') {
      const x0 = A * 0.4, y0 = hy - 0.2, Bt = rotB(HB, 0, 2, -0.38);
      const cen = at(x0, y0, surf(x0, y0) + 0.2);
      prims.push(mkEll(madd(cen, Bt[0], -1.45), Bt, [1.5, 0.75, 1.05], C.bow, { g: G }));
      prims.push(mkEll(madd(cen, Bt[0], 1.45), Bt, [1.5, 0.75, 1.05], C.bow, { g: G }));
      prims.push(mkEll(cen, Bt, [0.62, 0.85, 0.7], C.bowD, { g: G + 1 }));
    } else if (hat === 'beret') {
      const Bt = rotB(rotB(HB, 0, 2, -0.22), 1, 2, 0.12);           // leans right and a little back
      const cen = at(0.45, hy - 0.25, top - 0.5);
      prims.push(mkEll(cen, Bt, [A * 1.06, B * 1.04, 1.35], C.beret, { g: G }));
      prims.push(mkEll(madd(cen, Bt[2], 1.45), Bt, [0.36, 0.36, 0.5], C.beretD, { g: G + 1 }));
    } else if (hat === 'flowers') {
      const z = hz + Cz * 0.7, rr = ring(z), rx = rr[0] + 0.3, ry = rr[1] + 0.3, pts = [], N = 16;
      const P3 = (th, o) => at(Math.cos(th) * (rx + o), hy + Math.sin(th) * (ry + o), z + 0.8 * Math.sin(th));   // higher at the front, clear of the brows
      for (let k = 0; k <= N; k++) pts.push(P3(k / N * Math.PI * 2, 0));
      for (let k = 0; k < N; k++) prims.push(mkCap(pts[k], pts[k + 1], 0.34, C.stem, { g: G }));
      const cols = [C.fl1, C.fl2, C.fl3, C.fl4];
      for (let k = 0; k < 8; k++) {
        const th = (k + 0.25) / 8 * Math.PI * 2;
        if (Math.abs(th - Math.PI / 2) < 0.45) continue;                 // no flower right over the face
        prims.push(mkEll(P3(th, 0.25), HB, [0.82, 0.82, 0.72], cols[k % 4], { g: G + 1 + (k % 2) }));
      }
    } else if (hat === 'party') {
      const Bt = rotB(HB, 0, 2, -0.2), x0 = 0.4, base = at(x0, hy, surf(x0, hy) - 0.75);
      const stripe = (pr, pt) => (Math.floor(dot(sub(pt, pr.o), pr.u[2]) / 1.3) % 2 ? C.party2 : C.party1);
      prims.push(mkLathe(base, Bt, [[0, 2.3, 2.3, 2.3], [5.9, 0.2, 0.2, 0.2]], C.party1, { g: G, paint: stripe }));
      prims.push(mkEll(madd(base, Bt[2], 6.0), HB, [0.82, 0.82, 0.82], C.pom, { g: G + 1 }));
    } else if (hat === 'chef') {
      const zb = top - 1.8, rr = ring(zb), R0 = Math.max(rr[0], 2.4) + 0.3, R1 = Math.max(rr[1], 2.4) + 0.3;
      prims.push(mkLathe(at(0, hy, zb), HB, [[0, R0, R1, R1], [2.0, R0 + 0.1, R1 + 0.1, R1 + 0.1]], C.chef, { g: G }));
      prims.push(mkEll(at(0, hy - 0.15, zb + 3.3), HB, [R0 + 0.8, R1 + 0.7, 1.95], C.chef, { g: G + 1 }));
    } else if (hat === 'crown') {
      const zb = top - 1.15, rr = ring(zb), R0 = Math.max(1.9, rr[0] * 0.92), R1 = Math.max(1.9, rr[1] * 0.92);
      const inside = (pr, pt, nn) => (dot(nn, pr.u[2]) > 0.6 ? C.goldD : C.gold);
      prims.push(mkLathe(at(0, hy, zb), HB, [[0, R0, R1, R1], [1.6, R0 + 0.25, R1 + 0.25, R1 + 0.25]], C.gold, { g: G, paint: inside }));
      for (let k = 0; k < 5; k++) {
        const th = Math.PI / 2 + k * Math.PI * 2 / 5, px = Math.cos(th) * (R0 + 0.05), py = hy + Math.sin(th) * (R1 + 0.05);
        prims.push(mkCap(at(px, py, zb + 1.2), at(px * 0.97, py, zb + 2.6), 0.42, C.gold, { g: G }));
        prims.push(mkEll(at(px * 0.97, py, zb + 2.95), HB, [0.5, 0.5, 0.5], C.goldL, { g: G + 1 }));
      }
      prims.push(mkEll(at(0, hy + R1 + 0.3, zb + 0.8), HB, [0.55, 0.35, 0.55], C.jewel, { g: G + 2 }));
    } else if (hat === 'halo') {
      const z = top + 2.3, R0 = Math.max(2.4, A * 0.62), R1 = Math.max(2.4, B * 0.62), pts = [], N = 14;
      for (let k = 0; k <= N; k++) { const th = k / N * Math.PI * 2; pts.push(at(Math.cos(th) * R0, hy + Math.sin(th) * R1, z)); }
      for (let k = 0; k < N; k++) prims.push(mkCap(pts[k], pts[k + 1], 0.42, C.halo, { g: G, lit: 0.45 }));
    }
  }
  /* Pixels to raise a name tag so it clears a tall hat (0 for most looks). */
  function tagLift(look) {
    const L = cleanLook(look);
    if (L.hat === 'none') return 0;
    const hs = HAIRS[L.hair] || HAIRS.short;
    return Math.max(0, Math.round(hs[4] + 3.7 * hs[2] + (HAT_UP[L.hat] || 0) - 6.2));
  }

  /* Standing / sitting figure.  st = {dir, sit, seatZ, walk (-1 or 0..7), breath 0|1, holding} */
  function rigPerson(L, st) {
    const fem = L.body === 'f', D = fem ? DIM.f : DIM.m, zs = D.zs;
    const C = palette(L);
    const F = FV[st.dir], R = [-F[1], F[0]];
    const G = (v) => [v[0] * R[0] + v[1] * F[0], v[0] * R[1] + v[1] * F[1], v[2]];   // local -> ground
    const prims = [], decals = [];
    const sit = !!st.sit, walking = st.walk >= 0;
    const br = st.breath ? 1 : 0;
    const top = L.top, bottom = L.bottom;

    // ---- legs + pelvis placement
    const thighL = 10.75 * zs, shinL = 10.15 * zs;
    let drop = 0, lean = 0, pelvis, legs = [];
    const ph = walking ? (st.walk / 8) * Math.PI * 2 : 0;
    if (!sit) {
      const hipZ = 23.5 * zs;
      for (const s of [1, -1]) {
        let p = 0, k = 0.03;
        if (walking) {
          const lp = s > 0 ? ph + Math.PI : ph;
          p = 0.4 * Math.sin(lp);
          k = 0.95 * Math.pow(Math.max(0, Math.cos(lp)), 1.5) + 0.04;
        }
        legs.push({ s, p, k });
      }
      if (walking) {
        let hmax = 0;
        for (const lg of legs) hmax = Math.max(hmax, thighL * Math.cos(lg.p) + shinL * Math.cos(lg.p - lg.k));
        drop = (thighL + shinL) - hmax;
        lean = 0.05;
      }
      pelvis = [0, 0, hipZ - drop];
      for (const lg of legs) {
        const hip = [lg.s * D.hip, 0, pelvis[2]];
        const abd = 0.035;
        const td = nrm([lg.s * Math.sin(abd), Math.sin(lg.p), -Math.cos(lg.p)]);
        lg.hip = hip; lg.knee = madd(hip, td, thighL);
        const sp = lg.p - lg.k;
        lg.ankle = madd(lg.knee, nrm([lg.s * Math.sin(abd) * 0.4, Math.sin(sp), -Math.cos(sp)]), shinL);
      }
    } else {
      const hipF = -2.6, hipZ = st.seatZ + 2.4;
      lean = 0.1;
      pelvis = [0, hipF, hipZ];
      for (const s of [1, -1]) {
        const hip = [s * D.hip, hipF, hipZ];
        const target = [s * D.hip * 1.12, hipF + 11.2, Math.max(2.6, hipZ - shinL - 2.4)];
        const df = target[1] - hip[1], dz = target[2] - hip[2];
        let d = Math.sqrt(df * df + dz * dz);
        const dmax = (thighL + shinL) * 0.995;
        const base = Math.atan2(df, -dz);
        if (d > dmax) d = dmax;
        const ca = clamp((thighL * thighL + d * d - shinL * shinL) / (2 * thighL * d), -1, 1);
        const pth = base + Math.acos(ca);
        const knee = [hip[0] + (target[0] - hip[0]) * 0.6, hip[1] + thighL * Math.sin(pth), hip[2] - thighL * Math.cos(pth)];
        const ankle = [target[0], hip[1] + d * Math.sin(base), hip[2] - d * Math.cos(base)];
        legs.push({ s, hip, knee, ankle });
      }
    }
    // ---- torso frame (local)
    const U = [0, Math.sin(lean), Math.cos(lean)], FW = [0, Math.cos(lean), -Math.sin(lean)], RT = [1, 0, 0];
    const torsoO = sit ? [0, pelvis[1] - 0.2, pelvis[2] - 1.5] : [0, 0, 22 * zs - drop];
    const TP = (x, y, h) => add(add(add(torsoO, mul(RT, x)), mul(FW, y)), mul(U, h));
    const keys = D.torso.map((k) => {
      const h = k[0] * zs + (k[0] > 9 ? br * (k[0] - 9) / 7.7 : 0);
      return [h, k[1], k[2], k[3]];
    });
    const hTop = keys[keys.length - 1][0];
    const hem = HEM[top] * zs, pantsTop = PANTS_TOP * zs;

    const torsoPaint = (pr, pt) => {
      const l = local(pr, pt), x = l[0], y = l[1], h = l[2], ax = Math.abs(x), ht = hTop - h;
      if (top === 'shirt') { if (h < 4.6 * zs) return C.bot; if (h < hem) return ax < 0.7 && y > 0 ? C.metal : C.belt; }
      else if (h < hem) return C.bot;
      switch (top) {
        case 'tee': if (ht < 0.8) return C.topD; break;
        case 'tank':
          if (ht < 3.4 && ((y > 0 && ax < 2.4) || ax > (fem ? 2.9 : 3.3))) return C.skin;
          break;
        case 'hoodie':
          if (h < hem + 0.9 || ht < 0.7) return C.topD;
          if (y > 1 && h > hem + 1.6 && h < hem + 5.4 && ax < 2.9) return C.topD;
          if (y > 1 && ht > 1.2 && ht < 4.2 && ax > 0.55 && ax < 1.45) return C.string;
          break;
        case 'sweater': if (h < hem + 1.0 || ht < 0.9) return C.topD; break;
        case 'shirt':
          if (ht < 1.3) return C.topL;
          if (y > 0 && ax < 0.45) return C.topD;
          break;
        case 'jacket':
          if (y > 0 && ax < 1.25) return ht < 1.2 ? C.skin : C.inner;
          if (y > 0 && ax < 2.2 && ht < 5.5) return C.topD;
          if (ht < 1.1) return C.topD;
          break;
      }
      return C.top;
    };
    const tb = [G(RT), G(FW), G(U)];
    prims.push(mkLathe(G(torsoO), tb, keys, C.top, { g: 1, paint: torsoPaint }));

    // ---- neck + head
    let hc = G(TP(0, 0.75, 22.6 * zs + br));
    // snap head centre to a pixel centre (keeps faces crisp and symmetric)
    const sxh = Math.floor(hc[0]) + 0.5, syh = Math.floor(0.5 * hc[1] - hc[2]) + 0.5;
    hc = [sxh, hc[1], 0.5 * hc[1] - syh];
    const hR = G(RT), hF = G([0, 1, 0]), hU = [0, 0, 1];
    prims.push(mkCap(G(TP(0, 0.15, 15.2 * zs + br)), madd(madd(hc, hU, -2.4), hF, -0.4), D.neckR, C.skin, { g: 2 }));
    if (top === 'hoodie') prims.push(mkEll(G(TP(0, -1.9, 15.6 * zs + br)), tb, [3.3, 1.9, 2.1], C.topD, { g: 12 }));
    if (top === 'shirt' || top === 'jacket') {
      for (const s of [-1, 1]) prims.push(mkCap(G(TP(s * 0.9, -0.8, 16.2 * zs + br)), G(TP(s * 1.25, 1.2, 15.3 * zs + br)), 0.7, top === 'shirt' ? C.topL : C.topD, { g: 12 }));
    }
    if (L.acc === 'scarf') {
      const stripe = (pr, pt) => (Math.floor(pt[2] * 0.6) % 2 ? C.accL : C.acc);
      prims.push(mkEll(G(TP(0, 0.3, 16.6 * zs + br)), tb, [2.9, 2.6, 1.45], C.acc, { g: 9 }));
      prims.push(mkCap(G(TP(-1.3, 2.2, 16.0 * zs + br)), G(TP(-1.6, 2.9, 9.8 * zs + br)), 1.0, C.acc, { g: 9, paint: stripe }));
    }
    headPrims(prims, L, C, D, hc, hR, hF, hU, {
      braidMid: (s) => G(TP(s * 3.1, 1.7, 16.5 * zs + br)),
      braidEnd: (s) => G(TP(s * 3.0, 3.2, 9.6 * zs + br)),
    });

    // ---- arms
    const hold = st.holding;
    const upL = 9.3 * zs, foL = 7.9 * zs;
    const hands = {};
    for (const s of [1, -1]) {
      const sh = TP(s * D.sh, 0, 15 * zs + br);
      let p, abd = D.abd, fl, inw = 0;
      if (sit) { p = 0.5; fl = 1.0; abd = 0.12; inw = 0.12; }
      else if (walking) { p = -0.34 * Math.sin(ph) * s; fl = 0.18 + 0.32 * Math.max(0, p / 0.34); }
      else { p = 0.04; fl = 0.14; }
      if ((hold === 'cup' || hold === 'snack') && s === 1) { p = 0.2; fl = 1.45; abd = 0.1; inw = 0.3; }
      if ((hold === 'sip' || hold === 'bite') && s === 1) { p = 1.15; fl = 1.75; abd = 0.05; inw = 0.62; }   // raised to the mouth
      if (hold === 'book') { p = 0.32; fl = 1.2; abd = 0.04; inw = 0.55; }
      if (hold === 'zombie') { p = 1.42 + s * 0.07; fl = 0.1; abd = 0.07; inw = 0.04; }                 // arms out in front
      if (hold === 'zbash') { p = s === 1 ? 2.05 : 1.15; fl = s === 1 ? 0.35 : 0.1; abd = 0.08; inw = 0.08; }   // one arm raised to bang
      const ud = nrm([s * Math.sin(abd), Math.sin(p) * Math.cos(abd), -Math.cos(p) * Math.cos(abd)]);
      const el = madd(sh, ud, upL);
      const fp = p + fl;
      const fd = nrm([s * Math.sin(abd * 0.5) - s * Math.sin(inw), Math.sin(fp), -Math.cos(fp)]);
      const wr = madd(el, fd, foL);
      const hand = madd(wr, fd, 1.0);
      hands[s] = { hand, fd };
      const g = s > 0 ? 5 : 6;
      const longSleeve = top === 'hoodie' || top === 'sweater' || top === 'shirt' || top === 'jacket';
      const armC = longSleeve ? C.top : C.skin;
      const cuff = (top === 'hoodie' || top === 'sweater') ? C.topD : top === 'jacket' ? C.topD : C.top;
      const foreC = longSleeve ? cuff : C.skin;
      prims.push(mkCap(G(sh), G(el), D.upR, armC, { g }));
      prims.push(mkCap(G(el), G(wr), D.foR, longSleeve ? C.top : C.skin,
        longSleeve ? { g, paint: (pr, pt) => (capS(pr, pt) > 0.82 ? foreC : C.top) } : { g }));
      if (top === 'tee') prims.push(mkCap(G(madd(sh, ud, -0.2)), G(madd(sh, ud, upL * 0.5)), D.upR + 0.35, C.top, { g }));
      prims.push(mkEll(G(hand), [G(RT), G(FW), [0, 0, 1]], [D.handR, D.handR, D.handR * 1.15], C.skin, { g }));
    }
    // ---- held items
    if (hold === 'cup' || hold === 'sip') {
      const h = hands[1].hand;
      const o = G(add(h, [-0.3, 0.6, -1.6]));
      const cupPaint = (pr, pt) => { const z = local(pr, pt)[2]; return z > 3.7 ? C.lid : (z > 1.3 && z < 2.9 ? C.sleeve : C.cup); };
      prims.push(mkLathe(o, [G([1, 0, 0]), G([0, 1, 0]), [0, 0, 1]], [[0, 1.05, 1.05, 1.05], [3.6, 1.35, 1.35, 1.35], [3.7, 1.5, 1.5, 1.5], [4.4, 1.35, 1.35, 1.35]], C.cup, { g: 10, paint: cupPaint }));
    } else if (hold === 'snack' || hold === 'bite') {
      // a small snack packet held upright: crimped top, cream label band
      const h = hands[1].hand, col = st.snackC || '#e0b04a';
      const SN = ramp(col), SNL = ramp(P.shade(col, 0.24)), LB = ramp('#f4efe4');
      const pk = (pr, pt) => { const z = local(pr, pt)[2]; return z > 1.45 ? SNL : (Math.abs(z + 0.1) < 0.5 ? LB : SN); };
      prims.push(mkBox(G(add(h, [-0.3, 0.55, 0.55])), [G([1, 0, 0]), G([0, 1, 0]), [0, 0, 1]], [1.45, 0.55, 2.05], SN, { g: 10, paint: pk }));
    } else if (hold === 'book') {
      const m = lerp(hands[1].hand, hands[-1].hand, 0.5);
      const tilt = 0.95;
      const bu = [[1, 0, 0], [0, Math.cos(tilt), Math.sin(tilt)], [0, -Math.sin(tilt), Math.cos(tilt)]];
      const c = add(m, mul(bu[2], 0.9));
      const bookPaint = (pr, pt) => { const l = local(pr, pt); if (l[2] > 0.25) return Math.abs(l[0]) < 0.4 ? C.cover : C.pages; return C.cover; };
      prims.push(mkBox(G(c), bu.map(G), [3.6, 2.6, 0.55], C.cover, { g: 10, paint: bookPaint }));
    }

    // ---- legs / bottoms / shoes
    const skirt = bottom === 'skirt' || bottom === 'longskirt';
    for (const lg of legs) {
      const g = lg.s > 0 ? 7 : 8;
      const legC = bottom === 'pants' ? C.bot : C.skin;
      const rT = bottom === 'pants' ? D.thR : D.thR - 0.2, rS = bottom === 'pants' ? D.shR : D.shR - 0.2;
      prims.push(mkCap(G(lg.hip), G(lg.knee), rT, legC, { g }));
      prims.push(mkCap(G(lg.knee), G(lg.ankle), rS, legC, { g }));
      if (bottom === 'shorts') prims.push(mkCap(G(madd(lg.hip, [0, 0, 1], 0.4)), G(lerp(lg.hip, lg.knee, 0.58)), D.thR + 0.3, C.bot, { g }));
      const heel = add(lg.ankle, [0, -0.9, -1.25]), toe = add(lg.ankle, [0, 3.0, -1.35]);
      const fr = D.footR;
      prims.push(mkCap(G(heel), G(toe), fr, C.shoe, {
        g, paint: (pr, pt) => {
          const ax = madd(pr.a, pr.ba, capS(pr, pt));
          return pt[2] < ax[2] - fr * 0.55 ? C.sole : C.shoe;
        },
      }));
    }
    if (skirt) {
      const long = bottom === 'longskirt';
      if (!sit) {
        const z0 = (long ? 4.2 : 14.2) * zs - drop, ztop = 26.6 * zs - drop, Hh = ztop - z0;
        const wide = fem ? 0 : -0.2;
        const k = long
          ? [[0, 6.0, 5.2, 5.4], [Hh * 0.45, 5.6, 4.4, 4.7], [Hh * 0.8, 5.0, 3.1, 3.5], [Hh, 4.7, 2.8, 3.1]]
          : [[0, 5.7 + wide, 4.6, 4.8], [Hh * 0.45, 5.3 + wide, 3.9, 4.3], [Hh * 0.85, 5.0 + wide, 3.0, 3.4], [Hh, 4.7 + wide, 2.8, 3.1]];
        prims.push(mkLathe(G([0, 0, z0]), [G([1, 0, 0]), G([0, 1, 0]), [0, 0, 1]], k, C.bot, { g: 11 }));
      } else {
        const hm = lerp(legs[0].hip, legs[1].hip, 0.5), km = lerp(legs[0].knee, legs[1].knee, 0.5);
        const ax = nrm(sub(km, hm)), upv = nrm(cross([1, 0, 0], ax));
        const ln = vlen(sub(km, hm)) + 2.2;
        const c = madd(madd(hm, ax, ln / 2 - 1.3), upv, 0.25);
        prims.push(mkBox(G(c), [G([1, 0, 0]), G(ax), G(upv)], [D.hip + D.thR + 0.45, ln / 2, D.thR + 0.35], C.bot, { g: 11 }));
        if (long) {
          const am = lerp(legs[0].ankle, legs[1].ankle, 0.5);
          const ax2 = nrm(sub(am, km));
          const c2 = madd(lerp(km, am, 0.45), [0, 1, 0], 0.6);
          const up2 = nrm(cross([1, 0, 0], ax2));
          prims.push(mkBox(G(c2), [G([1, 0, 0]), G(ax2), G(up2)], [D.hip + D.shR + 0.6, vlen(sub(am, km)) * 0.45, D.shR + 0.3], C.bot, { g: 11 }));
        }
      }
    }

    // ---- face pixels (screen offsets from the head centre pixel)
    const hx = Math.floor(hc[0]), hy = Math.floor(0.5 * hc[1] - hc[2]);
    const [v, m] = VIEW[st.dir];
    const put = (dx, dy, c, mode, extra) => decals.push([hx + dx * m, hy + dy, c, mode || 0, extra]);
    const nose = 2;
    if (v === 0) {
      put(-2, 0, C.eye); put(2, 0, C.eye);
      put(-2, -1, C.brow); put(2, -1, C.brow);
      put(0, 1, nose); put(0, 2, C.lip);
    } else if (v === 1) {
      put(0, 0, C.eye); put(2, 0, C.eye);
      put(0, -1, C.brow); put(2, -1, C.brow);
      put(3, 1, nose); put(1, 2, C.lip); put(2, 2, C.lip);
    } else if (v === 2) {
      put(2, 0, C.eye); put(2, -1, C.brow);
      put(3, 2, C.lip);
    }
    if (L.acc === 'glasses') {
      if (v === 0) { for (const dx of [-3, -1, 0, 1, 3]) put(dx, 0, C.frame, 1); put(-2, 0, C.lens); put(2, 0, C.lens); }
      else if (v === 1) { for (const dx of [-2, -1, 1, 3]) put(dx, 0, C.frame, 1); put(0, 0, C.lens); put(2, 0, C.lens); }
      else if (v === 2) { for (const dx of [-1, 0, 1, 3]) put(dx, 0, C.frame, 1); put(2, 0, C.lens); }
    }
    return { prims, decals };
  }

  /* Lying in bed, face up.  dirL 'S'|'E' = where the feet point. */
  function rigLying(L, dirL, z, breath, blanketHex) {
    const fem = L.body === 'f', D = fem ? DIM.f : DIM.m;
    const C = palette(L);
    const A = dirL === 'E' ? [S2, S2, 0] : [-S2, S2, 0];
    const X = [A[1], -A[0], 0];                         // across the bed
    const Zu = [0, 0, 1];
    const at = (a, x, h) => [A[0] * a + X[0] * a * 0 + X[0] * x, A[1] * a + X[1] * x, z + h];
    const prims = [], decals = [];
    const bl = ramp(blanketHex);
    const sheet = ramp('#e9e3d6');
    const b = breath ? 1 : 0;
    // head: crown toward the headboard, face up and slightly toward the feet
    const hU = nrm(add(mul(A, -0.92), mul(Zu, 0.38)));
    const hF = nrm(cross(X, hU)[2] > 0 ? cross(X, hU) : cross(hU, X));
    const hR = cross(hF, hU);
    const hc = at(0, 0, 4.2);
    headPrims(prims, L, C, D, hc, hR, hF, hU, { lying: true });
    prims.push(mkCap(madd(hc, hU, -2.6), at(5.5, 0, 2.6), D.neckR, C.skin, { g: 2 }));
    const BB = [X, A, Zu];
    // shoulders / upper chest (top colour) peeking above the fold
    prims.push(mkEll(at(8.6, 0, 2.2 + b * 0.3), BB, [fem ? 5.6 : 6.4, 3.4, 2.6], C.top, { g: 1 }));
    // blanket: flat quilt + body shape underneath + turned-down sheet at the chest
    const quilt = (pr, pt) => {
      const a = dot(sub(pt, at(0, 0, 0)), A);
      return (Math.floor((a + 1.5) / 6) % 2) ? bl : bl;
    };
    prims.push(mkBox(at(29, 0, -1.0), BB, [13.9, 19.5, 2.6], bl, { g: 20, paint: quilt }));
    prims.push(mkEll(at(19, 0, 1.3), BB, [fem ? 6.2 : 6.8, 10.5, 3.3 + b * 0.7], bl, { g: 20 }));
    for (const s of [-1, 1]) {
      prims.push(mkCap(at(25, s * 2.6, 1.1), at(42, s * 2.3, 1.1), 2.7, bl, { g: 20 }));
      prims.push(mkEll(at(44.5, s * 2.5, 2.3), BB, [1.8, 2.0, 2.6], bl, { g: 20 }));
    }
    prims.push(mkEll(at(10.6, 0, 2.3 + b * 0.4), BB, [14.3, 1.9, 3.1], sheet, { g: 21 }));
    // arms resting on the blanket
    const longSleeve = ['hoodie', 'sweater', 'shirt', 'jacket'].indexOf(L.top) >= 0;
    for (const s of [-1, 1]) {
      const sh = at(8.5, s * 6.0, 3.0 + b * 0.3), el = at(16.5, s * 7.0, 2.7 + b * 0.3), hd = at(22.5, s * 3.4, 4.6 + b * 0.6);
      prims.push(mkCap(sh, el, D.upR, longSleeve ? C.top : (L.top === 'tank' ? C.skin : C.top), { g: 5 }));
      prims.push(mkCap(el, hd, D.foR, longSleeve ? C.top : C.skin, { g: 5 }));
      prims.push(mkEll(madd(hd, A, 0.9), BB, [D.handR, D.handR * 1.2, D.handR * 0.8], C.skin, { g: 5 }));
    }
    // closed eyes etc: project head-local anchors
    const [ha, hb, hcz] = D.head;
    const proj = (x, y, zz) => {
      const p = add(add(add(hc, mul(hR, x)), mul(hF, y)), mul(hU, zz));
      return [Math.floor(p[0]), Math.floor(0.5 * p[1] - p[2])];
    };
    const put = (pp, c) => decals.push([pp[0], pp[1], c, 0]);
    for (const s of [-1, 1]) { put(proj(s * 1.55, hb * 0.86, 0.1), C.lip === null ? C.eye : P.shade(L.skin, -0.42)); put(proj(s * 1.6, hb * 0.8, 1.2), C.brow); }
    put(proj(0, hb * 0.86, -2.1), C.lip);
    void ha; void hcz;
    return { prims, decals };
  }

  /* ------------------------------------------------------------------ sprite cache */
  const KNOWN = new Map();
  let budgetT = 0, budgetUsed = 0;
  const BUDGET_MS = 6;
  const lookKey = (L) => {
    if (!L || typeof L !== 'object') return '?';
    let s = '';
    for (const o of OPTIONS) { if (o.nodraw) continue; const v = L[o.key]; s += (typeof v === 'string' ? v.slice(0, 12) : '') + ','; }
    return s;
  };
  function getSprite(key, fallbacks, build) {
    let s = KNOWN.get(key);
    if (s) return s;
    const now = (typeof performance !== 'undefined' ? performance.now() : Date.now());
    if (now - budgetT > 12) { budgetT = now; budgetUsed = 0; }
    if (budgetUsed > BUDGET_MS && fallbacks) {
      for (const f of fallbacks) { s = KNOWN.get(f); if (s) return s; }
    }
    const r = build();
    const img = r.img;
    s = P.sprite(key, r.w, r.h, r.ox, r.oy, (cx) => { if (img) cx.putImageData(img, 0, 0); });
    KNOWN.set(key, s);
    budgetUsed += ((typeof performance !== 'undefined' ? performance.now() : Date.now()) - now);
    return s;
  }

  function drawCharacter(ctx, look, px, py, opts) {
    const o = opts || {};
    const L = o.raw ? look : cleanLook(look);
    const lk = lookKey(L);
    const sit = o.pose === 'sit';
    const dir = (((Math.round(+o.dir) || 0) % 8) + 8) % 8;
    const t = +o.t || 0;
    const hold = ['cup', 'book', 'snack', 'sip', 'bite', 'zombie', 'zbash'].indexOf(o.holding) >= 0 ? o.holding : null;
    const snackC = (hold === 'snack' || hold === 'bite') && typeof o.snackC === 'string' && /^#[0-9a-fA-F]{6}$/.test(o.snackC) ? o.snackC.toLowerCase() : '#e0b04a';
    const seatZ = sit ? clamp(Math.round(o.seatZ != null && isFinite(+o.seatZ) ? +o.seatZ : SC.Z.seat), 2, 30) : 0;
    const walking = !sit && !!o.moving;
    let fr, walk = -1, breath = 0;
    if (walking) { walk = Math.floor(t * 10) % 8; fr = 'w' + walk; }
    else { const ph = ((t % 3.4) + 3.4) % 3.4; breath = ph > 1.9 ? 1 : 0; fr = 'b' + breath; }
    const base = 'C|' + lk + '|' + (sit ? 's' + seatZ : 'st') + '|' + (hold === 'snack' || hold === 'bite' ? hold + snackC : hold || '-') + '|' + dir + '|';
    const key = base + fr;
    const W = 56, H = sit ? seatZ + 66 : 76, ox = 28, oy = sit ? 70 : 64;   // room above the head for tall hats
    const spr = getSprite(key, [base + 'b0', base + 'w0'], () => raster(
      rigPerson(L, { dir, sit, seatZ, walk, breath, holding: hold, snackC }), W, H, ox, oy));
    const a = o.alpha == null ? 1 : clamp(+o.alpha || 0, 0, 1);
    if (a <= 0) return;
    const pa = ctx.globalAlpha;
    if (a < 1) ctx.globalAlpha = pa * a;
    if (!sit && o.shadow !== false) {
      ctx.globalAlpha = pa * a * 0.22;
      P.ellipse(ctx, Math.round(px), Math.round(py), 7.5, 2.6, '#1a1210');
      ctx.globalAlpha = pa * a;
    }
    P.blit(ctx, spr, px, py);
    ctx.globalAlpha = pa;
  }

  function drawLying(ctx, look, px, py, opts) {
    const o = opts || {};
    const L = cleanLook(look);
    const dirL = o.dir === 'E' ? 'E' : 'S';
    const z = clamp(Math.round(o.z != null && isFinite(+o.z) ? +o.z : SC.Z.bed), 0, 40);
    const t = +o.t || 0;
    const breath = (((t % 4.2) + 4.2) % 4.2) > 2.1 ? 1 : 0;
    let bh = typeof o.blanket === 'string' && /^#[0-9a-fA-F]{6}$/.test(o.blanket) ? o.blanket.toLowerCase() : null;
    if (!bh) bh = P.mix(P.mix(L.topC, '#9a8f84', 0.45), '#6f7a86', 0.12);
    const base = 'L|' + lookKey(L) + '|' + dirL + z + '|' + bh + '|';
    const spr = getSprite(base + breath, [base + '0', base + '1'], () => raster(rigLying(L, dirL, z, breath, bh), 110, 80, 55, 30 + z));
    const a = o.alpha == null ? 1 : clamp(+o.alpha || 0, 0, 1);
    const pa = ctx.globalAlpha;
    if (a < 1) ctx.globalAlpha = pa * a;
    P.blit(ctx, spr, px, py);
    ctx.globalAlpha = pa;
  }

  /* Zombie easter egg: shuffling night visitors with grey-green skin, red eyes and drab clothes. */
  const ZLOOKS = [];
  for (let k = 0; k < 8; k++) {
    const r = (n) => (k * 7 + n * 13) % n;
    const L = cleanLook({ body: k % 3 === 1 ? 'f' : 'm', hair: ['short', 'buzz', 'long', 'bald', 'curly', 'bob', 'swept', 'pony'][k], hairC: ['#3d281b', '#221a16', '#5b3a23', '#8e8a85'][r(4)],
      top: ['tee', 'shirt', 'hoodie', 'jacket', 'sweater'][r(5)], topC: ['#4b4c52', '#555b3b', '#6e6a3d', '#5b4433', '#3b3d43', '#879877'][r(6)],
      bottom: 'pants', botC: ['#26262b', '#4b4c52', '#5b4433', '#28314b'][r(4)], shoes: '#2c2928', acc: 'none' });
    L.skin = ['#93a77f', '#7f9671', '#a3ab88', '#8a9c7c'][k % 4]; L.zombie = true;
    ZLOOKS.push(L);
  }
  function drawZombie(ctx, n, px, py, o) {
    o = o || {};
    drawCharacter(ctx, ZLOOKS[((n | 0) % ZLOOKS.length + ZLOOKS.length) % ZLOOKS.length], px, py,
      { raw: true, dir: o.dir, moving: !!o.moving, t: (+o.t || 0) * 0.45, holding: o.bash ? 'zbash' : 'zombie', alpha: o.alpha });
  }
  SC.chars = { OPTIONS, randomLook, cleanLook, drawCharacter, drawLying, tagLift, drawZombie };
})(window.SC);
