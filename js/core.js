/* Study Cafe v2 — shared core: constants, projection, pixel helpers.
   Owned by the integrator. Other modules READ this; do not edit it (ask instead). */
window.SC = window.SC || {};
(function (SC) {
  'use strict';
  const TW = 48, TH = 24;           // iso tile size in world pixels (2:1)
  SC.TW = TW; SC.TH = TH;

  // Heights in world pixels (1 tile edge ~ 1 metre ~ 27 px vertical)
  SC.Z = { seat: 12, sofa: 11, table: 20, desk: 20, counter: 26, bed: 13, wall: 72, wallCut: 8, person: 48 };

  // World coords (x,y in tiles, continuous; tile (i,j) spans [i,i+1)x[j,j+1)), z in px up.
  SC.isoF = (x, y, z = 0) => [(x - y) * TW / 2, (x + y) * TH / 2 - z];
  SC.iso = (x, y, z = 0) => [Math.round((x - y) * TW / 2), Math.round((x + y) * TH / 2 - z)];
  SC.unIso = (px, py) => { const a = px / (TW / 2), b = py / (TH / 2); return [(a + b) / 2, (b - a) / 2]; };

  // 8 SCREEN directions. 0=S (toward viewer) 1=SW 2=W 3=NW 4=N (away) 5=NE 6=E 7=SE
  SC.DIR_NAMES = ['S', 'SW', 'W', 'NW', 'N', 'NE', 'E', 'SE'];
  SC.dirFromScreen = (sx, sy) => {
    const k = Math.round(Math.atan2(sy, sx) / (Math.PI / 4));
    return [6, 7, 0, 1, 2, 3, 4, 5][((k % 8) + 8) % 8];
  };
  // World movement delta -> screen direction. World +x = screen down-right (SE), world +y = screen down-left (SW).
  SC.dirFromWorld = (dx, dy) => SC.dirFromScreen(dx - dy, (dx + dy) / 2);
  // World facing letters (used by seats/beds) -> screen direction
  SC.FACE = { S: 1, E: 7, N: 5, W: 3 };
  SC.FACE_VEC = { S: [0, 1], E: [1, 0], N: [0, -1], W: [-1, 0] };

  // Deterministic RNG for decor variety
  SC.rng = (seed) => { let s = (seed >>> 0) || 1; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); };

  const P = SC.px = {};
  P.shade = (hex, a) => {
    const n = parseInt(hex.slice(1), 16), r = n >> 16, g = (n >> 8) & 255, b = n & 255;
    const f = (v) => Math.max(0, Math.min(255, Math.round(a < 0 ? v * (1 + a) : v + (255 - v) * a)));
    return '#' + ((1 << 24) | (f(r) << 16) | (f(g) << 8) | f(b)).toString(16).slice(1);
  };
  P.mix = (h1, h2, t) => {
    const a = parseInt(h1.slice(1), 16), b = parseInt(h2.slice(1), 16);
    const m = (s) => Math.round(((a >> s) & 255) * (1 - t) + ((b >> s) & 255) * t);
    return '#' + ((1 << 24) | (m(16) << 16) | (m(8) << 8) | m(0)).toString(16).slice(1);
  };
  P.rect = (c, x, y, w, h, col) => { c.fillStyle = col; c.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h)); };
  P.dot = (c, x, y, col) => { c.fillStyle = col; c.fillRect(Math.round(x), Math.round(y), 1, 1); };

  // Crisp (no anti-aliasing) scanline fill of a simple polygon; pts = [[x,y],...] in pixel coords.
  P.poly = (c, pts, col) => {
    c.fillStyle = col;
    let minY = Infinity, maxY = -Infinity;
    for (const p of pts) { if (p[1] < minY) minY = p[1]; if (p[1] > maxY) maxY = p[1]; }
    const y0 = Math.ceil(minY - 0.5), y1 = Math.floor(maxY - 0.5);
    const xs = [];
    for (let y = y0; y <= y1; y++) {
      const yc = y + 0.5; xs.length = 0;
      for (let k = 0; k < pts.length; k++) {
        const a = pts[k], b = pts[(k + 1) % pts.length];
        if ((a[1] <= yc && b[1] > yc) || (b[1] <= yc && a[1] > yc)) xs.push(a[0] + (yc - a[1]) / (b[1] - a[1]) * (b[0] - a[0]));
      }
      xs.sort((m, n) => m - n);
      for (let k = 0; k + 1 < xs.length; k += 2) { const xa = Math.round(xs[k]), xb = Math.round(xs[k + 1]); if (xb > xa) c.fillRect(xa, y, xb - xa, 1); }
    }
  };
  // Crisp filled ellipse / disc
  P.ellipse = (c, cx, cy, rx, ry, col) => {
    c.fillStyle = col;
    for (let y = Math.ceil(cy - ry - 0.5); y <= Math.floor(cy + ry - 0.5); y++) {
      const t = (y + 0.5 - cy) / ry, w = rx * Math.sqrt(Math.max(0, 1 - t * t));
      const xa = Math.round(cx - w), xb = Math.round(cx + w); if (xb > xa) c.fillRect(xa, y, xb - xa, 1);
    }
  };
  // Floor diamond of tile (i,j) at height z
  P.tile = (c, i, j, col, z = 0) => P.poly(c, [SC.isoF(i, j, z), SC.isoF(i + 1, j, z), SC.isoF(i + 1, j + 1, z), SC.isoF(i, j + 1, z)], col);
  // Iso box: footprint x..x+w, y..y+d (tiles), from height z0 to z0+h (px).
  // Visible faces: top, "left" = the +y face (front-left), "right" = the +x face (front-right).
  P.box = (c, x, y, w, d, h, z0, col, o = {}) => {
    const I = SC.isoF;
    const A = I(x, y + d, z0), B = I(x + w, y + d, z0), C = I(x + w, y, z0);
    const A2 = I(x, y + d, z0 + h), B2 = I(x + w, y + d, z0 + h), C2 = I(x + w, y, z0 + h), D2 = I(x, y, z0 + h);
    if (h > 0) {
      P.poly(c, [A, B, B2, A2], o.left || P.shade(col, -0.16));
      P.poly(c, [B, C, C2, B2], o.right || P.shade(col, -0.32));
    }
    P.poly(c, [D2, C2, B2, A2], o.top || col);
  };
  // Sprite cache: draw once into an offscreen canvas. ox,oy = anchor inside the sprite.
  const cache = new Map();
  P.sprite = (key, w, h, ox, oy, drawFn) => {
    let s = cache.get(key);
    if (!s) {
      const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
      const cx = cv.getContext('2d'); cx.imageSmoothingEnabled = false;
      cx.translate(ox, oy); drawFn(cx);
      s = { cv, ox, oy }; cache.set(key, s);
    }
    return s;
  };
  P.blit = (c, s, x, y) => c.drawImage(s.cv, Math.round(x) - s.ox, Math.round(y) - s.oy);
})(window.SC);
