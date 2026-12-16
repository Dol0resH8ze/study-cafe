/* Study Cafe v2 — table games: chess + checkers synced over presence. Owned by the GAMES agent.
   Public API: see CONTRACT.md ("GAMES agent") plus the notes below.

   const g = SC.games.create(opts)   opts: { me, nameOf, canPlay, onChange, toast, panel, onLeave?, onPanel? }
   g.myPresence() g.ingest(peer, g) g.sit(t, seat) g.stand() g.watch(t) g.close() g.tableKinds() g.isBusy()
   extras: g.status(), g.refresh(), g.isOpen(), g.destroy();  SC.games.rules (pure engines, no DOM).

   Presence record (published under key 'g', ~190–260 bytes, hard cap 1.5 KB):
     t    table id (string ≤ 40 chars or integer) as passed to sit()
     id   game id, [a-z0-9]{1,12}; random on "Start", derived deterministically on rematch
     k    'chess' | 'checkers'
     p    [peer in seat 0 | null, peer in seat 1 | null]   (indexed by SEAT; the creator fills their own seat)
     f    0|1  seat that moves first (White in chess, Dark in checkers). 0 for a new game, flips each rematch
     seq  integer ≥ 1, bumped by every transition (create, join, move, resign, left, rematch flag, rematch)
     s    position: chess FEN; checkers "<32 chars .bBwW> <b|w> <quiet plies>" (b = dark, moves first)
     r    null | { w: winner seat 0|1 or -1 for a draw,
                   e: 'mate'|'stalemate'|'material'|'fifty'|'nopieces'|'blocked'|'forty'|'resign'|'left' }
     m    rematch flags bitmask (bit = seat) — only while r != null
     lm   last move: chess UCI 'e2e4' / 'e7e8q', checkers '11-15' / '22x15x6' (squares 1..32), '' at start
*/
window.SC = window.SC || {};
(function (SC) {
  'use strict';

  /* ================================ CHESS RULES ================================ */
  // Board: array[64] of '' | 'PNBRQK' (white) | 'pnbrqk' (black); square = rank*8 + file, a1 = 0, h8 = 63.
  const CH = (() => {
    const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
    const NOFF = [[1, 2], [2, 1], [2, -1], [1, -2], [-1, -2], [-2, -1], [-2, 1], [-1, 2]];
    const KOFF = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]];
    const DIAG = [[1, 1], [1, -1], [-1, 1], [-1, -1]], ORTH = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    const isW = (p) => p < 'a';                       // only for non-empty pieces
    const sqName = (s) => 'abcdefgh'[s & 7] + ((s >> 3) + 1);
    const sqParse = (n) => /^[a-h][1-8]$/.test(n) ? (n.charCodeAt(1) - 49) * 8 + (n.charCodeAt(0) - 97) : -1;

    function parse(fen) {
      if (typeof fen !== 'string' || fen.length > 100) return null;
      const parts = fen.split(' ');
      if (parts.length !== 6) return null;
      const rows = parts[0].split('/');
      if (rows.length !== 8) return null;
      const b = new Array(64).fill('');
      for (let i = 0; i < 8; i++) {
        const r = 7 - i; let f = 0;
        for (const ch of rows[i]) {
          if (ch >= '1' && ch <= '8') f += ch.charCodeAt(0) - 48;
          else if ('pnbrqkPNBRQK'.indexOf(ch) >= 0) { if (f > 7) return null; b[r * 8 + f] = ch; f++; }
          else return null;
          if (f > 8) return null;
        }
        if (f !== 8) return null;
      }
      const turn = parts[1];
      if (turn !== 'w' && turn !== 'b') return null;
      let castle = 0;
      if (parts[2] !== '-') {
        if (!/^K?Q?k?q?$/.test(parts[2]) || !parts[2]) return null;
        for (const c of parts[2]) castle |= { K: 1, Q: 2, k: 4, q: 8 }[c];
      }
      let ep = -1;
      if (parts[3] !== '-') { ep = sqParse(parts[3]); if (ep < 0) return null; }
      if (!/^\d{1,3}$/.test(parts[4]) || !/^\d{1,4}$/.test(parts[5])) return null;
      const half = +parts[4], full = +parts[5];
      if (full < 1) return null;
      return { b, turn, castle, ep, half, full };
    }

    function fen(pos) {
      let s = '';
      for (let r = 7; r >= 0; r--) {
        let e = 0;
        for (let f = 0; f < 8; f++) {
          const p = pos.b[r * 8 + f];
          if (!p) e++; else { if (e) { s += e; e = 0; } s += p; }
        }
        if (e) s += e;
        if (r) s += '/';
      }
      let c = '';
      if (pos.castle & 1) c += 'K'; if (pos.castle & 2) c += 'Q'; if (pos.castle & 4) c += 'k'; if (pos.castle & 8) c += 'q';
      return s + ' ' + pos.turn + ' ' + (c || '-') + ' ' + (pos.ep >= 0 ? sqName(pos.ep) : '-') + ' ' + pos.half + ' ' + pos.full;
    }

    function kingSq(b, white) { const k = white ? 'K' : 'k'; for (let s = 0; s < 64; s++) if (b[s] === k) return s; return -1; }

    // Is square `sq` attacked by side `byW` (true = white)?
    function attacked(b, sq, byW) {
      const f = sq & 7, r = sq >> 3;
      const P = byW ? 'P' : 'p', N = byW ? 'N' : 'n', B = byW ? 'B' : 'b', R = byW ? 'R' : 'r', Q = byW ? 'Q' : 'q', K = byW ? 'K' : 'k';
      const pr = byW ? r - 1 : r + 1;
      if (pr >= 0 && pr < 8) {
        if (f > 0 && b[pr * 8 + f - 1] === P) return true;
        if (f < 7 && b[pr * 8 + f + 1] === P) return true;
      }
      for (const o of NOFF) { const ff = f + o[0], rr = r + o[1]; if (ff >= 0 && ff < 8 && rr >= 0 && rr < 8 && b[rr * 8 + ff] === N) return true; }
      for (const o of KOFF) { const ff = f + o[0], rr = r + o[1]; if (ff >= 0 && ff < 8 && rr >= 0 && rr < 8 && b[rr * 8 + ff] === K) return true; }
      for (const o of DIAG) {
        let ff = f + o[0], rr = r + o[1];
        while (ff >= 0 && ff < 8 && rr >= 0 && rr < 8) { const p = b[rr * 8 + ff]; if (p) { if (p === B || p === Q) return true; break; } ff += o[0]; rr += o[1]; }
      }
      for (const o of ORTH) {
        let ff = f + o[0], rr = r + o[1];
        while (ff >= 0 && ff < 8 && rr >= 0 && rr < 8) { const p = b[rr * 8 + ff]; if (p) { if (p === R || p === Q) return true; break; } ff += o[0]; rr += o[1]; }
      }
      return false;
    }

    const inCheck = (pos) => attacked(pos.b, kingSq(pos.b, pos.turn === 'w'), pos.turn !== 'w');

    // Structural + legality checks for a position received from someone else.
    function valid(pos) {
      if (!pos) return false;
      const b = pos.b;
      let K = 0, k = 0, nw = 0, nb = 0, pw = 0, pb = 0;
      for (let s = 0; s < 64; s++) {
        const p = b[s]; if (!p) continue;
        if (isW(p)) nw++; else nb++;
        if (p === 'K') K++; else if (p === 'k') k++;
        else if (p === 'P' || p === 'p') { if (p === 'P') pw++; else pb++; const r = s >> 3; if (r === 0 || r === 7) return false; }
      }
      if (K !== 1 || k !== 1 || nw > 16 || nb > 16 || pw > 8 || pb > 8) return false;
      const c = pos.castle;
      if ((c & 1) && !(b[4] === 'K' && b[7] === 'R')) return false;
      if ((c & 2) && !(b[4] === 'K' && b[0] === 'R')) return false;
      if ((c & 4) && !(b[60] === 'k' && b[63] === 'r')) return false;
      if ((c & 8) && !(b[60] === 'k' && b[56] === 'r')) return false;
      if (pos.ep >= 0) {
        const r = pos.ep >> 3, e = pos.ep;
        if (pos.turn === 'w') { if (r !== 5 || b[e] || b[e + 8] || b[e - 8] !== 'p') return false; }
        else if (r !== 2 || b[e] || b[e - 8] || b[e + 8] !== 'P') return false;
      }
      if (pos.half > 100 || pos.full > 9999) return false;
      // the side that just moved must not have left its king in check
      return !attacked(b, kingSq(b, pos.turn !== 'w'), pos.turn === 'w');
    }

    function apply(pos, m) {
      const b = pos.b.slice(), w = pos.turn === 'w', p = b[m.from];
      const cap = b[m.to] || (m.ep ? 'x' : '');
      b[m.to] = m.promo ? (w ? m.promo.toUpperCase() : m.promo) : p;
      b[m.from] = '';
      if (m.ep) b[m.to + (w ? -8 : 8)] = '';
      if (m.castle) {
        if (m.to === 6) { b[5] = b[7]; b[7] = ''; } else if (m.to === 2) { b[3] = b[0]; b[0] = ''; }
        else if (m.to === 62) { b[61] = b[63]; b[63] = ''; } else if (m.to === 58) { b[59] = b[56]; b[56] = ''; }
      }
      let c = pos.castle;
      if (p === 'K') c &= ~3; else if (p === 'k') c &= ~12;
      if (m.from === 7 || m.to === 7) c &= ~1;
      if (m.from === 0 || m.to === 0) c &= ~2;
      if (m.from === 63 || m.to === 63) c &= ~4;
      if (m.from === 56 || m.to === 56) c &= ~8;
      return {
        b, turn: w ? 'b' : 'w', castle: c, ep: m.dbl ? (m.from + m.to) >> 1 : -1,
        half: (p === 'P' || p === 'p' || cap) ? 0 : pos.half + 1, full: pos.full + (w ? 0 : 1)
      };
    }

    // All legal moves: [{from, to, promo?, ep?, dbl?, castle?}]
    function moves(pos) {
      const b = pos.b, w = pos.turn === 'w', out = [];
      const own = (p) => p && isW(p) === w;
      const foe = (p) => p && isW(p) !== w;
      for (let s = 0; s < 64; s++) {
        const p = b[s];
        if (!own(p)) continue;
        const t = p.toLowerCase(), f = s & 7, r = s >> 3;
        if (t === 'p') {
          const dr = w ? 1 : -1, r1 = r + dr, last = w ? 7 : 0;
          if (r1 < 0 || r1 > 7) continue;
          const push = (to, x) => {
            if ((to >> 3) === last) for (const q of 'qrbn') out.push({ from: s, to, promo: q });
            else out.push(Object.assign({ from: s, to }, x));
          };
          const to = r1 * 8 + f;
          if (!b[to]) {
            push(to);
            if (r === (w ? 1 : 6) && !b[to + dr * 8]) out.push({ from: s, to: to + dr * 8, dbl: 1 });
          }
          for (const df of [-1, 1]) {
            const ff = f + df;
            if (ff < 0 || ff > 7) continue;
            const t2 = r1 * 8 + ff;
            if (foe(b[t2])) push(t2);
            else if (t2 === pos.ep && !b[t2]) out.push({ from: s, to: t2, ep: 1 });
          }
        } else if (t === 'n' || t === 'k') {
          for (const o of (t === 'n' ? NOFF : KOFF)) {
            const ff = f + o[0], rr = r + o[1];
            if (ff < 0 || ff > 7 || rr < 0 || rr > 7) continue;
            const q = b[rr * 8 + ff];
            if (!own(q)) out.push({ from: s, to: rr * 8 + ff });
          }
        } else {
          const dirs = t === 'b' ? DIAG : t === 'r' ? ORTH : DIAG.concat(ORTH);
          for (const o of dirs) {
            let ff = f + o[0], rr = r + o[1];
            while (ff >= 0 && ff < 8 && rr >= 0 && rr < 8) {
              const q = b[rr * 8 + ff];
              if (own(q)) break;
              out.push({ from: s, to: rr * 8 + ff });
              if (q) break;
              ff += o[0]; rr += o[1];
            }
          }
        }
      }
      // castling: rights, pieces in place, path empty, king not in / through / into check
      const c = pos.castle, opp = !w;
      if (w && b[4] === 'K' && !attacked(b, 4, opp)) {
        if ((c & 1) && b[7] === 'R' && !b[5] && !b[6] && !attacked(b, 5, opp) && !attacked(b, 6, opp)) out.push({ from: 4, to: 6, castle: 1 });
        if ((c & 2) && b[0] === 'R' && !b[3] && !b[2] && !b[1] && !attacked(b, 3, opp) && !attacked(b, 2, opp)) out.push({ from: 4, to: 2, castle: 1 });
      }
      if (!w && b[60] === 'k' && !attacked(b, 60, opp)) {
        if ((c & 4) && b[63] === 'r' && !b[61] && !b[62] && !attacked(b, 61, opp) && !attacked(b, 62, opp)) out.push({ from: 60, to: 62, castle: 1 });
        if ((c & 8) && b[56] === 'r' && !b[59] && !b[58] && !b[57] && !attacked(b, 59, opp) && !attacked(b, 58, opp)) out.push({ from: 60, to: 58, castle: 1 });
      }
      return out.filter((m) => { const n = apply(pos, m); return !attacked(n.b, kingSq(n.b, w), opp); });
    }

    // Dead positions: K v K, K+minor v K, K+B v K+B... with all bishops on one square colour.
    function insufficient(b) {
      const minors = [];
      for (let s = 0; s < 64; s++) {
        const p = b[s]; if (!p) continue;
        const t = p.toLowerCase();
        if (t === 'k') continue;
        if (t === 'p' || t === 'r' || t === 'q') return false;
        minors.push([t, ((s & 7) + (s >> 3)) & 1]);
      }
      if (minors.length <= 1) return true;
      return minors.every((m) => m[0] === 'b' && m[1] === minors[0][1]);
    }

    // null while the game goes on, else { e, win: 0 white | 1 black | -1 draw }
    function status(pos, ms) {
      ms = ms || moves(pos);
      if (!ms.length) return inCheck(pos) ? { e: 'mate', win: pos.turn === 'w' ? 1 : 0 } : { e: 'stalemate', win: -1 };
      if (insufficient(pos.b)) return { e: 'material', win: -1 };
      if (pos.half >= 100) return { e: 'fifty', win: -1 };
      return null;
    }

    const uci = (m) => sqName(m.from) + sqName(m.to) + (m.promo || '');

    function san(pos, m, all) {
      all = all || moves(pos);
      const p = pos.b[m.from], t = p.toUpperCase();
      let s;
      if (m.castle) s = (m.to & 7) === 6 ? 'O-O' : 'O-O-O';
      else {
        const cap = pos.b[m.to] || m.ep;
        if (t === 'P') s = (cap ? 'abcdefgh'[m.from & 7] + 'x' : '') + sqName(m.to) + (m.promo ? '=' + m.promo.toUpperCase() : '');
        else {
          const others = all.filter((o) => o.to === m.to && o.from !== m.from && pos.b[o.from] === p);
          let d = '';
          if (others.length) {
            const sameF = others.some((o) => (o.from & 7) === (m.from & 7)), sameR = others.some((o) => (o.from >> 3) === (m.from >> 3));
            d = !sameF ? 'abcdefgh'[m.from & 7] : !sameR ? String((m.from >> 3) + 1) : sqName(m.from);
          }
          s = t + d + (cap ? 'x' : '') + sqName(m.to);
        }
      }
      const n = apply(pos, m);
      if (inCheck(n)) s += moves(n).length ? '+' : '#';
      return s;
    }

    function perft(pos, d) {
      if (d === 0) return 1;
      const ms = moves(pos);
      if (d === 1) return ms.length;
      let n = 0;
      for (const m of ms) n += perft(apply(pos, m), d - 1);
      return n;
    }

    return { START, parse, valid, fen, moves, apply, attacked, inCheck, insufficient, status, san, uci, perft, sqName, sqParse, kingSq };
  })();

  /* =============================== CHECKERS RULES =============================== */
  // English draughts. 32 dark squares, index 0..31 (= standard square numbers 1..32), row 0 at the top.
  // 'b' dark man, 'B' dark king (starts on 1–12, moves DOWN, moves first); 'w' light man, 'W' light king.
  const CK = (() => {
    const START = 'bbbbbbbbbbbb........wwwwwwwwwwww b 0';
    const rc = (i) => { const r = i >> 2; return [r, ((i & 3) << 1) + ((r & 1) ? 0 : 1)]; };
    const idx = (r, c) => (r < 0 || r > 7 || c < 0 || c > 7 || ((r + c) & 1) === 0) ? -1 : (r << 2) + (c >> 1);
    const KDIRS = [[1, -1], [1, 1], [-1, -1], [-1, 1]];
    const dirsOf = (p) => p === 'b' ? KDIRS.slice(0, 2) : p === 'w' ? KDIRS.slice(2) : KDIRS;

    function parse(s) {
      if (typeof s !== 'string' || !/^[.bBwW]{32} [bw] \d{1,3}$/.test(s)) return null;
      return { b: s.slice(0, 32).split(''), turn: s[33], n: +s.slice(35) };
    }
    const str = (st) => st.b.join('') + ' ' + st.turn + ' ' + st.n;

    function valid(st) {
      if (!st) return false;
      let nb = 0, nw = 0;
      for (let i = 0; i < 32; i++) {
        const p = st.b[i];
        if (p === 'b' || p === 'B') nb++; else if (p === 'w' || p === 'W') nw++;
        if (p === 'b' && i >= 28) return false;     // would have been crowned
        if (p === 'w' && i < 4) return false;
      }
      return nb <= 12 && nw <= 12 && st.n <= 80;
    }

    // Legal moves [{path:[i0,i1,...], cap:[...]}]. Captures are mandatory and the whole chain is one move;
    // a man that reaches the far row is crowned and the move ends there.
    function moves(st) {
      const side = st.turn, b = st.b;
      const mine = (p) => p !== '.' && p.toLowerCase() === side;
      const foe = (p) => p !== '.' && p.toLowerCase() !== side;
      const caps = [];
      for (let i = 0; i < 32; i++) {
        const p = b[i];
        if (!mine(p)) continue;
        const board = b.slice(); board[i] = '.';
        const king = p === 'B' || p === 'W';
        const dfs = (at, path, cap) => {
          const [r, c] = rc(at);
          let any = false;
          for (const d of dirsOf(p)) {
            const mi = idx(r + d[0], c + d[1]), li = idx(r + 2 * d[0], c + 2 * d[1]);
            if (mi < 0 || li < 0 || !foe(board[mi]) || cap.indexOf(mi) >= 0 || board[li] !== '.') continue;
            any = true;
            const np = path.concat(li), nc = cap.concat(mi);
            const crown = !king && ((p === 'b' && (li >> 2) === 7) || (p === 'w' && (li >> 2) === 0));
            if (crown) caps.push({ path: np, cap: nc }); else dfs(li, np, nc);
          }
          if (!any && path.length > 1) caps.push({ path, cap });
        };
        dfs(i, [i], []);
      }
      if (caps.length) return caps;
      const out = [];
      for (let i = 0; i < 32; i++) {
        const p = b[i];
        if (!mine(p)) continue;
        const [r, c] = rc(i);
        for (const d of dirsOf(p)) { const t = idx(r + d[0], c + d[1]); if (t >= 0 && b[t] === '.') out.push({ path: [i, t], cap: [] }); }
      }
      return out;
    }

    function apply(st, m) {
      const b = st.b.slice(), from = m.path[0], to = m.path[m.path.length - 1], p = b[from];
      b[from] = '.';
      for (const c of m.cap) b[c] = '.';
      b[to] = (p === 'b' && (to >> 2) === 7) ? 'B' : (p === 'w' && (to >> 2) === 0) ? 'W' : p;
      return { b, turn: st.turn === 'b' ? 'w' : 'b', n: (m.cap.length || p === 'b' || p === 'w') ? 0 : st.n + 1 };
    }

    // null, or { e, win: 0 dark | 1 light | -1 draw }. 40-move rule: 80 plies with only king moves, no captures.
    function status(st, ms) {
      ms = ms || moves(st);
      if (!ms.length) {
        const any = st.b.some((p) => p !== '.' && p.toLowerCase() === st.turn);
        return { e: any ? 'blocked' : 'nopieces', win: st.turn === 'b' ? 1 : 0 };
      }
      if (st.n >= 80) return { e: 'forty', win: -1 };
      return null;
    }

    const notation = (m) => m.path.map((i) => i + 1).join(m.cap.length ? 'x' : '-');

    return { START, parse, str, valid, moves, apply, status, notation, rc, idx };
  })();

  /* ====================== uniform kind interface (memoised) ====================== */
  function memo(fn) {
    const c = new Map();
    return (s) => {
      if (c.has(s)) return c.get(s);
      const v = fn(s);
      if (c.size > 96) c.delete(c.keys().next().value);
      c.set(s, v);
      return v;
    };
  }
  const KINDS = {
    chess: {
      label: 'Chess', sides: ['White', 'Black'],
      init: () => CH.START,
      canon: memo((s) => { const p = CH.parse(s); return p && CH.valid(p) ? CH.fen(p) : null; }),
      side: (s) => (s.split(' ')[1] === 'w' ? 0 : 1),
      next: memo((s) => { const p = CH.parse(s), ms = CH.moves(p); return ms.map((m) => ({ m, s2: CH.fen(CH.apply(p, m)), lm: CH.uci(m) })); }),
      status: memo((s) => { const p = CH.parse(s); return CH.status(p); }),
    },
    checkers: {
      label: 'Checkers', sides: ['Dark', 'Light'],
      init: () => CK.START,
      canon: memo((s) => { const p = CK.parse(s); return p && CK.valid(p) ? CK.str(p) : null; }),
      side: (s) => (s[33] === 'b' ? 0 : 1),
      next: memo((s) => { const p = CK.parse(s), ms = CK.moves(p); return ms.map((m) => ({ m, s2: CK.str(CK.apply(p, m)), lm: CK.notation(m) })); }),
      status: memo((s) => CK.status(CK.parse(s))),
    }
  };
  const isKind = (k) => k === 'chess' || k === 'checkers';

  /* ============================ records & validation ============================ */
  const RES = ['mate', 'stalemate', 'material', 'fifty', 'nopieces', 'blocked', 'forty', 'resign', 'left'];
  const seatOfSide = (rec, side) => (side < 0 ? -1 : side === 0 ? rec.f : 1 - rec.f);
  const sideOfSeat = (rec, seat) => (seat === rec.f ? 0 : 1);
  const tkey = (t) => (typeof t === 'string' && t.length > 0 && t.length <= 40) ? t : (Number.isSafeInteger(t) && t >= 0 && t < 1e9) ? t : null;
  const sameR = (a, b) => (!a && !b) || (!!a && !!b && a.w === b.w && a.e === b.e);
  const canonRec = (r) => JSON.stringify([r.t, r.id, r.k, r.p, r.f, r.seq, r.s, r.r ? [r.r.w, r.r.e] : null, r.m, r.lm]);
  const wire = (r) => ({ t: r.t, id: r.id, k: r.k, p: r.p.slice(), f: r.f, seq: r.seq, s: r.s, r: r.r ? { w: r.r.w, e: r.r.e } : null, m: r.m, lm: r.lm });
  // Merge order: higher seq first, then lower game id, then lower canonical string (deterministic fork break).
  function cmp(a, b) {
    if (a.seq !== b.seq) return b.seq - a.seq;
    if (a.id !== b.id) return a.id < b.id ? -1 : 1;
    const x = canonRec(a), y = canonRec(b);
    return x < y ? -1 : x > y ? 1 : 0;
  }
  function randId() {
    let s = '';
    try {
      const a = new Uint32Array(2); (window.crypto || {}).getRandomValues(a);
      s = a[0].toString(36) + a[1].toString(36);
    } catch (e) { s = Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2); }
    return (s + '00000000').slice(0, 8);
  }
  function hashId(str) {      // deterministic id (FNV-1a) — both players derive the same rematch id
    let h = 0x811c9dc5;
    for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
    return ('r' + h.toString(36) + '0000000').slice(0, 8);
  }
  const nextGame = (r) => ({ t: r.t, id: hashId(r.id + ':' + r.seq), k: r.k, p: r.p.slice(), f: 1 - r.f, seq: r.seq + 1, s: KINDS[r.k].init(), r: null, m: 0, lm: '' });

  // Result field must agree with the position; waiting games are pristine.
  function consistent(rec) {
    const K = KINDS[rec.k];
    if (rec.p[0] === null || rec.p[1] === null) return rec.s === K.init() && !rec.r && rec.m === 0 && rec.lm === '';
    if (!rec.r && rec.m) return false;
    const st = K.status(rec.s);
    if (st) return !!rec.r && rec.r.e === st.e && rec.r.w === seatOfSide(rec, st.win);
    if (!rec.r) return true;
    return (rec.r.e === 'resign' || rec.r.e === 'left') && rec.r.w !== -1;
  }

  // Sanitise an untrusted presence record from peer `from`. Returns a fresh normalised record or null.
  function clean(g, from) {
    try {
      if (!g || typeof g !== 'object' || Array.isArray(g)) return null;
      if (JSON.stringify(g).length > 1500) return null;
    } catch (e) { return null; }
    const t = tkey(g.t);
    if (t === null) return null;
    if (typeof g.id !== 'string' || !/^[a-z0-9]{1,12}$/.test(g.id)) return null;
    if (!isKind(g.k)) return null;
    if (!Array.isArray(g.p) || g.p.length !== 2) return null;
    const p = g.p.map((x) => (x === null || x === undefined) ? null : (typeof x === 'string' && x.length > 0 && x.length <= 80) ? x : undefined);
    if (p[0] === undefined || p[1] === undefined) return null;
    if ((p[0] === null && p[1] === null) || p[0] === p[1]) return null;
    if (p.indexOf(from) < 0) return null;                 // only seated participants publish a game
    if (!Number.isSafeInteger(g.seq) || g.seq < 1 || g.seq > 1e9) return null;
    const f = g.f === undefined ? 0 : g.f;
    if (f !== 0 && f !== 1) return null;
    const s = KINDS[g.k].canon(g.s);
    if (!s) return null;
    const m = g.m === undefined ? 0 : g.m;
    if (m !== 0 && m !== 1 && m !== 2 && m !== 3) return null;
    const lm = g.lm === undefined ? '' : g.lm;
    if (typeof lm !== 'string' || lm.length > 60 || !/^[a-h0-9qrbnx-]*$/.test(lm)) return null;
    let r = null;
    if (g.r !== null && g.r !== undefined) {
      if (typeof g.r !== 'object' || RES.indexOf(g.r.e) < 0 || [-1, 0, 1].indexOf(g.r.w) < 0) return null;
      r = { w: g.r.w, e: g.r.e };
    }
    const rec = { t, id: g.id, k: g.k, p, f, seq: g.seq, s, r, m, lm };
    return consistent(rec) ? rec : null;
  }

  // Is `c` exactly one legal transition after `o`, made by peer `from`?
  function step(o, c, from) {
    if (c.id !== o.id || c.k !== o.k || c.f !== o.f || c.seq !== o.seq + 1) return false;
    const fs = c.p.indexOf(from);
    if (fs < 0) return false;
    if (c.p[0] !== o.p[0] || c.p[1] !== o.p[1]) {              // join: an empty seat taken by the sender
      if (o.r || o.p.indexOf(from) >= 0 || o.p[fs] !== null || c.p[1 - fs] !== o.p[1 - fs]) return false;
      return c.s === o.s && !c.r && c.m === 0 && c.lm === o.lm;
    }
    if (o.r) {                                                // after the end only rematch flags change
      return sameR(c.r, o.r) && c.s === o.s && c.lm === o.lm && c.m === (o.m | (1 << fs)) && c.m !== o.m;
    }
    if (o.p[0] === null || o.p[1] === null || c.m !== 0) return false;
    if (c.s === o.s) {                                        // resign / opponent-left claim
      if (!c.r || c.lm !== o.lm) return false;
      if (c.r.e === 'resign') return c.r.w === 1 - fs;
      if (c.r.e === 'left') return c.r.w === fs;
      return false;
    }
    const K = KINDS[c.k];
    if (seatOfSide(o, K.side(o.s)) !== fs) return false;      // only the player to move may move
    const nx = K.next(o.s).find((x) => x.s2 === c.s);
    if (!nx || nx.lm !== c.lm) return false;
    const st = K.status(c.s);
    return sameR(c.r, st ? { w: seatOfSide(c, st.win), e: st.e } : null);
  }

  // Accept a jump of more than one transition: same game, seats compatible, results final.
  function jumpOk(o, c) {
    if (c.k !== o.k || c.f !== o.f) return false;
    for (let i = 0; i < 2; i++) if (o.p[i] !== null && c.p[i] !== o.p[i]) return false;
    if (o.r) return sameR(c.r, o.r) && c.s === o.s && (c.m & o.m) === o.m;
    return true;                                              // c already passed clean() + consistent()
  }

  /* ================================== styles ================================== */
  const CSS = `
.scg-root{box-sizing:border-box;width:min(400px,calc(100vw - 16px));max-width:100%;max-height:calc(100vh - 16px);overflow:auto;
 background:#231915;color:#f4e8da;border:2px solid #0f0a07;border-radius:6px;
 box-shadow:inset 0 0 0 2px #3a2b23,0 4px 0 rgba(0,0,0,.35),0 12px 28px rgba(0,0,0,.35);
 padding:10px 12px 12px;font:500 13px/1.35 Nunito,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;text-align:left;
 -webkit-user-select:none;user-select:none;-webkit-tap-highlight-color:transparent}
.scg-root *{box-sizing:border-box;min-width:0}
.scg-root [hidden]{display:none!important}
.scg-root canvas{image-rendering:pixelated;image-rendering:crisp-edges}
.scg-head{display:flex;align-items:center;gap:8px;margin:0 0 8px}
.scg-title{font-weight:800;font-size:16px;letter-spacing:.02em;white-space:nowrap}
.scg-sub{color:#b9a493;font-size:12px;flex:1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.scg-root .scg-x{flex:none;width:30px;height:30px;min-height:0;padding:0;font:800 18px/1 system-ui,sans-serif;color:#f4e8da;background:#3a2a22;
 border:2px solid #0f0a07;border-radius:4px;box-shadow:inset 0 -2px 0 #24170f;cursor:pointer}
.scg-root .scg-x:hover{background:#4a352a}
.scg-pl{display:flex;align-items:center;flex-wrap:wrap;gap:4px 7px;min-height:34px;padding:4px 7px;border-radius:4px;background:#2b1f19;border:2px solid #34261e}
.scg-pl.scg-on{border-color:#e7a94e;background:#33241b}
.scg-chip{width:24px;height:24px;flex:none}
.scg-name{font-weight:800;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:60%}
.scg-name.scg-empty{color:#b9a493;font-weight:600;font-style:italic}
.scg-adv{color:#a9d9a8;font-size:12px;font-weight:800}
.scg-turn{font-size:10px;font-weight:900;text-transform:uppercase;letter-spacing:.08em;color:#24150c;background:#efb352;padding:2px 6px 1px;border-radius:3px;box-shadow:inset 0 -2px 0 #c98a2b}
.scg-cap{height:24px;margin-left:auto;flex:none}
.scg-wrap{position:relative;margin:7px 0;display:flex;justify-content:center}
.scg-board{display:block;touch-action:manipulation;cursor:pointer;width:252px;height:252px}
.scg-banner{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);min-width:62%;max-width:92%;text-align:center;cursor:pointer;
 background:#3b2518;border:2px solid #0f0a07;border-radius:4px;box-shadow:inset 0 0 0 2px #7a4f31,0 4px 0 rgba(0,0,0,.45);padding:8px 14px 9px}
.scg-banner-t{font-weight:900;font-size:18px;color:#ffe1a3;letter-spacing:.04em;text-shadow:0 2px 0 #1b0f08}
.scg-banner-s{font-size:12px;color:#ead7be;margin-top:2px}
.scg-promo{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;background:rgba(18,10,6,.6)}
.scg-promo-t{font-weight:800;color:#ffe1a3;text-shadow:0 2px 0 #1b0f08}
.scg-promo-r{display:flex;gap:6px;background:#3b2518;border:2px solid #0f0a07;box-shadow:inset 0 0 0 2px #7a4f31;padding:8px;border-radius:4px}
.scg-root .scg-pbtn{width:48px;height:48px;min-height:0;padding:0;display:grid;place-items:center;background:#e3c08f;border:2px solid #0f0a07;border-radius:3px;
 box-shadow:inset 0 -3px 0 #b88d5c;cursor:pointer}
.scg-root .scg-pbtn:hover{background:#f0d3a6}
.scg-pbtn canvas{width:36px;height:36px}
.scg-status{min-height:20px;margin:4px 2px 2px;font-weight:700;color:#f4e8da}
.scg-status small{display:block;font-weight:600;color:#b9a493;font-size:12px}
.scg-note{background:#3a2a1a;border:2px dashed #8a6a3a;color:#ffd9a0;padding:6px 8px;border-radius:4px;margin:6px 0 2px;font-weight:700}
.scg-btns{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}
.scg-root .scg-btn{flex:1 1 auto;min-height:36px;padding:6px 12px;font:800 13px/1.1 Nunito,system-ui,sans-serif;color:#fbefdc;background:#6b4429;
 border:2px solid #0f0a07;border-radius:4px;box-shadow:inset 0 -3px 0 #45291a,inset 0 2px 0 #8c5c3a;cursor:pointer;text-shadow:0 1px 0 #2a170c}
.scg-root .scg-btn:hover{background:#7a4f31}
.scg-root .scg-btn:active{transform:translateY(1px);box-shadow:inset 0 -1px 0 #45291a}
.scg-root .scg-btn.scg-pri{background:#d2693c;color:#2a120a;text-shadow:none;box-shadow:inset 0 -3px 0 #96401c,inset 0 2px 0 #ef9466}
.scg-root .scg-btn.scg-pri:hover{background:#e07a4c}
.scg-root .scg-btn.scg-armed{background:#a8322a;color:#fff;box-shadow:inset 0 -3px 0 #6d1a14,inset 0 2px 0 #d2564b}
.scg-root .scg-btn:disabled{opacity:.42;cursor:not-allowed;transform:none}
`;
  function injectCss() {
    if (typeof document === 'undefined' || document.getElementById('scg-style')) return;
    const st = document.createElement('style');
    st.id = 'scg-style';
    st.textContent = CSS;
    (document.head || document.documentElement).appendChild(st);
  }

  /* ============================== pixel art sprites ============================== */
  // 12x12 maps. o = outline, h = highlight, b = base, s = shade, . = transparent.
  const SPR = {
    p: [
      '............',
      '............',
      '............',
      '.....oo.....',
      '....ohbo....',
      '....obso....',
      '.....oo.....',
      '....ohso....',
      '....obso....',
      '...ohbbso...',
      '..ohbbbsso..',
      '..oooooooo..'],
    r: [
      '............',
      '..oo.oo.oo..',
      '..obooboso..',
      '..ohbbbbso..',
      '..oooooooo..',
      '...ohbbso...',
      '...ohbbso...',
      '...ohbbso...',
      '...ohbbso...',
      '..ohbbbbso..',
      '.ohbbbbbbso.',
      '.oooooooooo.'],
    n: [
      '............',
      '.....o.o....',
      '....obobo...',
      '...ohbbbbo..',
      '..obobbbbso.',
      '.ohbbbbbbso.',
      '.obboobbbso.',
      '..oo.obbbso.',
      '....obbbso..',
      '...ohbbbbso.',
      '..ohbbbbbbso',
      '..oooooooooo'],
    b: [
      '.....oo.....',
      '....ohbo....',
      '.....oo.....',
      '....ohbo....',
      '...ohbo.o...',
      '...ohboso...',
      '...ohbbso...',
      '....obso....',
      '...oooooo...',
      '...ohbbso...',
      '..ohbbbbso..',
      '.oooooooooo.'],
    q: [
      '.o...oo...o.',
      'oho.ohbo.oso',
      '.oo..oo..oo.',
      '.ohoohbooso.',
      '.ohbbbbbbso.',
      '..ohbbbbso..',
      '...oooooo...',
      '...ohbbso...',
      '...ohbbso...',
      '..ohbbbbso..',
      '.ohbbbbbbso.',
      '.oooooooooo.'],
    k: [
      '.....oo.....',
      '...oohboo...',
      '..ohhhbsso..',
      '...oohsoo...',
      '.oooohsoooo.',
      '.ohhbbbbbso.',
      '..ohbbbbso..',
      '...oooooo...',
      '...ohbbso...',
      '..ohbbbbso..',
      '.ohbbbbbbso.',
      '.oooooooooo.'],
    man: [
      '............',
      '............',
      '...oooooo...',
      '.oohhhbbboo.',
      'ohhbbbbbbbso',
      'ohbbbbbbbsso',
      'oobbbbbbssoo',
      'osoooooooozo',
      'oszzzzzzzzzo',
      '.oozzzzzzoo.',
      '...oooooo...',
      '............'],
    king: [
      '..o.oooo.o..',
      '..ohohhohs..',
      '.oohhhbbboo.',
      'ohhbbbbbbbso',
      'oobbbbbbssoo',
      'osoooooooozo',
      'oszzzzzzzzzo',
      'oooooooooooo',
      'oszzzzzzzzzo',
      '.oozzzzzzoo.',
      '...oooooo...',
      '............'],
  };
  // Palettes: chess white/black and checkers light/dark share the same materials (ivory + espresso wood).
  const PAL = {
    w: { o: '#3a2418', h: '#fffaf0', b: '#efdcb8', s: '#c9a97e', z: '#b8946a' },
    k: { o: '#120b08', h: '#86695a', b: '#4b3930', s: '#2e221c', z: '#241a15' },
  };
  const spriteCache = new Map();
  function sprite(key, dark) {
    const ck = key + (dark ? '1' : '0');
    let cv = spriteCache.get(ck);
    if (cv) return cv;
    cv = document.createElement('canvas'); cv.width = 12; cv.height = 12;
    const c = cv.getContext('2d'), pal = dark ? PAL.k : PAL.w, map = SPR[key];
    for (let y = 0; y < 12; y++) for (let x = 0; x < 12; x++) {
      const ch = map[y][x];
      if (ch === '.') continue;
      c.fillStyle = pal[ch] || pal.b;
      c.fillRect(x, y, 1, 1);
    }
    spriteCache.set(ck, cv);
    return cv;
  }
  // 3x5 pixel font for board coordinates
  const FONT = {
    a: '010101111101101', b: '110101110101110', c: '011100100100011', d: '110101101101110',
    e: '111100110100111', f: '111100110100100', g: '011100101101011', h: '101101111101101',
    1: '010110010010111', 2: '110001010100111', 3: '110001010001110', 4: '101101111001001',
    5: '111100110001110', 6: '011100110101010', 7: '111001010010010', 8: '010101010101010'
  };
  function glyph(c, ch, x, y, col) {
    const g = FONT[ch]; if (!g) return;
    c.fillStyle = col;
    for (let i = 0; i < 15; i++) if (g[i] === '1') c.fillRect(x + (i % 3), y + ((i / 3) | 0), 1, 1);
  }
  function mix(h1, h2, t) {
    const a = parseInt(h1.slice(1), 16), b = parseInt(h2.slice(1), 16);
    const m = (s) => Math.round(((a >> s) & 255) * (1 - t) + ((b >> s) & 255) * t);
    return '#' + ((1 << 24) | (m(16) << 16) | (m(8) << 8) | m(0)).toString(16).slice(1);
  }

  // Board geometry (art pixels): 7 px frame + 8 squares of 14 px.
  const SQ = 14, FR = 7, BW = SQ * 8 + FR * 2;
  const WOOD = {
    light: '#dcb27c', lightG: ['#d3a771', '#e4bd8a'], dark: '#93603c', darkG: ['#875636', '#9d6a45'],
    frame: '#5c3b26', frameHi: '#7a4f33', frameLo: '#3d2617', edge: '#1e120b', coord: '#e9cf9f',
    last: '#f2cf55', sel: '#ffe27a', check: '#e0483a', dot: '#2a170c', movable: '#f6d98b'
  };
  function hash2(x, y) { let h = (x * 374761393 + y * 668265263) >>> 0; h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0; return h; }

  /* ================================= instance ================================= */
  function create(opts) {
    opts = opts || {};
    injectCss();
    const me = () => { try { return String(opts.me()); } catch (e) { return ''; } };
    const nameOf = (id) => {
      let n = null;
      try { n = opts.nameOf ? opts.nameOf(id) : null; } catch (e) { n = null; }
      n = (typeof n === 'string' && n.trim()) ? n.trim() : 'Player';
      return n.slice(0, 24);
    };
    const canPlay = () => { try { return !opts.canPlay || opts.canPlay() !== false; } catch (e) { return true; } };
    const toast = (s) => { try { if (opts.toast) opts.toast(s); } catch (e) { /* ignore */ } };
    const panel = opts.panel || document.createElement('div');

    const tables = new Map();   // tableId -> { cur: record, prev: record|null (the record cur was derived from) }
    const copies = new Map();   // peerId -> cleaned record they publish
    const ptab = new Map();     // peerId -> table id they publish a game for (presence check, even if invalid)
    let seat = null;            // { t, i } local player's game seat
    let view = null;            // table shown in the panel
    let open = false;
    let lastPub = 'null';
    let destroyed = false;
    let sel = { key: '', from: -1, path: [], promo: null, hint: '' };
    let bannerOff = '';         // game key whose result banner was dismissed
    let resignArmed = 0, resignTimer = 0, lastCanPlay = null;

    /* ---------------- sync core ---------------- */
    const curOf = (t) => { const e = tables.get(t); return e ? e.cur : null; };
    function myRec() {
      if (!seat) return null;
      const c = curOf(seat.t);
      return c && c.p[seat.i] === me() ? c : null;
    }
    function publishes(pid, rec) {
      if (pid === me()) { const m = myRec(); return !!m && m.id === rec.id; }
      const c = copies.get(pid);
      return !!c && c.id === rec.id;
    }
    const protectedLive = (c) => !c.r && c.p[0] !== null && c.p[1] !== null && (publishes(c.p[0], c) || publishes(c.p[1], c));

    // Decide whether candidate copy `c` (from peer `from`) replaces the table's current record.
    function consider(e, c, from) {
      const cur = e.cur;
      if (!cur) return { rec: c, prev: null };
      if (c.id !== cur.id) {
        if (cmp(c, cur) >= 0 || protectedLive(cur)) return null;
        const m = me(), ms = cur.p.indexOf(m);
        if (ms >= 0 && c.p.indexOf(m) >= 0) {                 // a new game that includes me: only an agreed rematch
          if (!cur.r || !(cur.m & (1 << ms))) return null;
          return canonRec(c) === canonRec(nextGame(cur)) ? { rec: c, prev: null } : null;
        }
        return { rec: c, prev: null };
      }
      if (c.k !== cur.k || c.f !== cur.f || c.seq < cur.seq) return null;
      if (c.seq === cur.seq) {
        if (canonRec(c) === canonRec(cur)) return null;
        // both players flagged a rematch at the same time: union the flags
        if (cur.r && sameR(c.r, cur.r) && c.s === cur.s && c.p[0] === cur.p[0] && c.p[1] === cur.p[1] && c.lm === cur.lm) {
          const u = c.m | cur.m;
          if (u === cur.m) return null;
          if (e.prev && !step(e.prev, c, from)) return null;
          const merged = Object.assign({}, cur, { m: u });
          return u === 3 ? { rec: nextGame(merged), prev: null } : { rec: merged, prev: e.prev };
        }
        // a fork (two different transitions from the same record): deterministic tie break
        if (!e.prev || e.prev.id !== c.id || e.prev.seq !== c.seq - 1 || cmp(c, cur) >= 0) return null;
        return step(e.prev, c, from) ? { rec: c, prev: e.prev } : null;
      }
      if (c.seq === cur.seq + 1) return step(cur, c, from) ? { rec: c, prev: cur } : null;
      return jumpOk(cur, c) ? { rec: c, prev: null } : null;
    }

    function resolve(t) {
      let e = tables.get(t);
      const cands = [];
      for (const [pid, c] of copies) if (c.t === t) cands.push({ c, from: pid });
      const iPub = !!seat && seat.t === t && !!myRec();
      if (!cands.length && !iPub) { if (e) { tables.delete(t); changedTables.add(t); } return; }
      if (!e) e = { cur: null, prev: null };
      cands.sort((a, b) => cmp(a.c, b.c));
      for (let guard = 0; guard < 8; guard++) {
        let adopted = false;
        for (const x of cands) {
          const res = consider(e, x.c, x.from);
          if (res) { const old = e.cur; e.cur = res.rec; e.prev = res.prev; events(old, res.rec); adopted = true; break; }
        }
        if (!adopted) break;
      }
      if (e.cur) { tables.set(t, e); changedTables.add(t); }
    }
    const changedTables = new Set();

    // Toasts for the local player about things the opponent did.
    function events(old, rec) {
      if (!seat || seat.t !== rec.t) return;
      const m = me(), i = rec.p.indexOf(m);
      if (i < 0 || i !== seat.i) return;
      const opp = rec.p[1 - i], K = KINDS[rec.k];
      const color = K.sides[sideOfSeat(rec, i)];
      if (!old || old.id !== rec.id) {
        if (old && old.r && old.p.indexOf(m) >= 0) toast('Rematch! You play ' + color + '.');
        return;
      }
      if (old.p[1 - i] === null && opp) toast(nameOf(opp) + ' joined — you play ' + color + '.');
      if (!old.r && rec.r) {
        const won = rec.r.w === i;
        if (rec.r.e === 'resign') toast(nameOf(opp) + ' resigned — you win!');
        else if (rec.r.e === 'mate') toast(won ? 'Checkmate — you win!' : 'Checkmate — ' + nameOf(opp) + ' wins.');
        else if (rec.r.e === 'left') toast('The game ended.');
        else if (rec.r.w === -1) toast('Draw!');
        else toast(won ? 'You win!' : nameOf(opp) + ' wins.');
      }
      if (old.r && rec.r && (rec.m & (1 << (1 - i))) && !(old.m & (1 << (1 - i))) && !(rec.m & (1 << i))) toast(nameOf(opp) + ' wants a rematch.');
    }

    // If my opponent stopped publishing this table, end the game ("Opponent left").
    function checkOpp() {
      const c = myRec();
      if (!c || c.r || c.p[0] === null || c.p[1] === null) return;
      const opp = c.p[1 - seat.i];
      if (ptab.get(opp) === c.t) return;
      const n = Object.assign({}, c, { seq: c.seq + 1, r: { w: seat.i, e: 'left' }, m: 0 });
      const e = tables.get(c.t);
      e.prev = c; e.cur = n;
      changedTables.add(c.t);
      toast(nameOf(opp) + ' left — game over.');
    }

    function notify() {
      let j;
      try { j = JSON.stringify(api.myPresence()); } catch (e) { j = 'null'; }
      if (j === lastPub) return;
      lastPub = j;
      try { if (opts.onChange) opts.onChange(); } catch (e) { /* main's problem */ }
    }
    function after() {
      if (destroyed) return;
      checkOpp();
      const sk = selKey();
      if (sk !== sel.key) sel = { key: sk, from: -1, path: [], promo: null, hint: '' };
      changedTables.clear();
      render();
      notify();
    }
    function commit(rec) {
      const e = tables.get(rec.t) || { cur: null, prev: null };
      const old = e.cur;
      e.prev = old && old.id === rec.id && rec.seq === old.seq + 1 ? old : null;
      e.cur = rec;
      tables.set(rec.t, e);
      after();
    }
    function maxSeq(t) {
      let s = 0;
      const c = curOf(t); if (c) s = c.seq;
      for (const x of copies.values()) if (x.t === t && x.seq > s) s = x.seq;
      return s;
    }

    /* ---------------- local actions ---------------- */
    function phase() {
      const t = view;
      if (t === null) return { phase: 'none', t: null, rec: null, mine: -1 };
      const rec = curOf(t);
      const seated = !!seat && seat.t === t;
      if (!seated) return { phase: rec ? 'watch' : 'empty', t, rec, mine: -1 };
      const i = seat.i, m = me();
      if (!rec) return { phase: 'choose', t, rec, mine: i };
      if (rec.p[i] === m) {
        if (rec.r) return { phase: 'ended', t, rec, mine: i };
        if (rec.p[1 - i] === null) return { phase: 'waiting', t, rec, mine: i };
        return { phase: 'playing', t, rec, mine: i };
      }
      if (rec.r) return { phase: 'choose', t, rec, mine: i, old: true };
      if (rec.p[i] === null && rec.p.indexOf(m) < 0) return { phase: 'joinable', t, rec, mine: i };
      return { phase: 'taken', t, rec, mine: i };
    }
    function act(a) {
      const ph = phase(), rec = ph.rec, i = ph.mine;
      if (a === 'leave') { if (opts.onLeave) { try { opts.onLeave(); } catch (e) { /* */ } } else api.stand(); return; }
      if (a === 'close') { api.close(); return; }
      if (!seat || ph.t !== seat.t) return;
      if (a === 'cancel' && ph.phase === 'waiting') {
        const e = tables.get(ph.t); tables.delete(ph.t);
        if (e) resolve(ph.t);
        after(); return;
      }
      if (!canPlay()) { render(); return; }
      if (a === 'start-chess' || a === 'start-checkers') {
        if (ph.phase !== 'choose' && ph.phase !== 'ended') return;
        if (ph.phase === 'ended' && rec.p[1 - i] && ptab.get(rec.p[1 - i]) === rec.t && (rec.m & (1 << (1 - i)))) { /* still allowed */ }
        const k = a === 'start-chess' ? 'chess' : 'checkers';
        const p = [null, null]; p[i] = me();
        commit({ t: ph.t, id: randId(), k, p, f: 0, seq: maxSeq(ph.t) + 1, s: KINDS[k].init(), r: null, m: 0, lm: '' });
        return;
      }
      if (a === 'join' && ph.phase === 'joinable') {
        const p = rec.p.slice(); p[i] = me();
        const n = Object.assign({}, rec, { p, seq: rec.seq + 1 });
        commit(n);
        toast('You joined — you play ' + KINDS[n.k].sides[sideOfSeat(n, i)] + '.');
        return;
      }
      if (a === 'resign' && ph.phase === 'playing') {
        if (!resignArmed) {
          resignArmed = 1; clearTimeout(resignTimer);
          resignTimer = setTimeout(() => { resignArmed = 0; render(); }, 3500);
          render(); return;
        }
        resignArmed = 0; clearTimeout(resignTimer);
        commit(Object.assign({}, rec, { seq: rec.seq + 1, r: { w: 1 - i, e: 'resign' } }));
        return;
      }
      if (a === 'rematch' && ph.phase === 'ended') {
        if (rec.m & (1 << i)) return;
        const n = Object.assign({}, rec, { seq: rec.seq + 1, m: rec.m | (1 << i) });
        if (n.m === 3) { const ng = nextGame(Object.assign({}, rec, { m: 3 })); commit(ng); toast('Rematch! You play ' + KINDS[ng.k].sides[sideOfSeat(ng, i)] + '.'); }
        else commit(n);
      }
    }

    function myTurn(ph) {
      if (ph.phase !== 'playing') return false;
      const K = KINDS[ph.rec.k];
      return seatOfSide(ph.rec, K.side(ph.rec.s)) === ph.mine;
    }
    function selKey() { const r = view !== null ? curOf(view) : null; return r ? r.id + ':' + r.seq : ''; }

    function playMove(ph, nx) {
      const rec = ph.rec, K = KINDS[rec.k];
      const st = K.status(nx.s2);
      commit(Object.assign({}, rec, { seq: rec.seq + 1, s: nx.s2, lm: nx.lm, r: st ? { w: seatOfSide(rec, st.win), e: st.e } : null }));
    }

    /* ---------------- board geometry ---------------- */
    function orient(ph) {
      // the local player's colour at the bottom; spectators see seat 0 at the bottom
      const rec = ph.rec;
      if (!rec) return { flip: false };
      const seatBottom = ph.mine >= 0 ? ph.mine : 0;
      const side = sideOfSeat(rec, seatBottom);
      return { flip: rec.k === 'chess' ? side === 1 : side === 0 };   // checkers: dark (side 0) starts at the top
    }
    // internal square -> display cell [x, y]
    function cellOf(kind, flip, sq) {
      if (kind === 'chess') { const f = sq & 7, r = sq >> 3; return flip ? [7 - f, r] : [f, 7 - r]; }
      const rc = CK.rc(sq); return flip ? [7 - rc[1], 7 - rc[0]] : [rc[1], rc[0]];
    }
    function sqOf(kind, flip, x, y) {
      if (kind === 'chess') return flip ? y * 8 + (7 - x) : (7 - y) * 8 + x;
      return flip ? CK.idx(7 - y, 7 - x) : CK.idx(y, x);
    }

    /* ---------------- DOM ---------------- */
    const el = (tag, cls, parent, text) => {
      const e = document.createElement(tag);
      if (cls) e.className = cls;
      if (text != null) e.textContent = text;
      if (parent) parent.appendChild(e);
      return e;
    };
    const root = el('div', 'scg-root');
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-label', 'Table game');
    panel.appendChild(root);
    const head = el('div', 'scg-head', root);
    const titleEl = el('div', 'scg-title', head, 'Game table');
    const subEl = el('div', 'scg-sub', head);
    const xBtn = el('button', 'scg-x', head, '×');
    xBtn.type = 'button'; xBtn.title = 'Close'; xBtn.setAttribute('aria-label', 'Close'); xBtn.dataset.act = 'close';
    xBtn.addEventListener('click', () => act('close'));
    function mkRow() {
      const r = el('div', 'scg-pl', root);
      const chip = el('canvas', 'scg-chip', r); chip.width = chip.height = 12;
      const nm = el('span', 'scg-name', r);
      const adv = el('span', 'scg-adv', r);
      const turn = el('span', 'scg-turn', r, 'to move');
      const cap = el('canvas', 'scg-cap', r); cap.width = 8; cap.height = 12;
      return { r, chip, nm, adv, turn, cap };
    }
    const rowTop = mkRow();
    const wrap = el('div', 'scg-wrap', root);
    const cv = el('canvas', 'scg-board', wrap);
    cv.width = BW; cv.height = BW;
    cv.setAttribute('aria-label', 'Game board');
    const ctx = cv.getContext('2d');
    const banner = el('div', 'scg-banner', wrap); banner.hidden = true;
    const bannerT = el('div', 'scg-banner-t', banner), bannerS = el('div', 'scg-banner-s', banner);
    banner.title = 'Hide';
    banner.addEventListener('click', () => { bannerOff = selKey(); render(); });
    const promo = el('div', 'scg-promo', wrap); promo.hidden = true;
    el('div', 'scg-promo-t', promo, 'Promote to…');
    const promoRow = el('div', 'scg-promo-r', promo);
    const promoBtns = [];
    for (const q of 'qrbn') {
      const b = el('button', 'scg-pbtn', promoRow);
      b.type = 'button'; b.dataset.promo = q; b.title = { q: 'Queen', r: 'Rook', b: 'Bishop', n: 'Knight' }[q];
      b.setAttribute('aria-label', b.title);
      const c = el('canvas', '', b); c.width = c.height = 12;
      b.addEventListener('click', () => choosePromo(q));
      promoBtns.push({ b, c, q });
    }
    const promoX = el('button', 'scg-x', promoRow, '×'); promoX.type = 'button'; promoX.title = 'Cancel';
    promoX.addEventListener('click', () => { sel.promo = null; render(); });
    const rowBot = mkRow();
    const statusEl = el('div', 'scg-status', root);
    const noteEl = el('div', 'scg-note', root, "You're in Focus mode — switch to Chill mode to play"); noteEl.hidden = true;
    const btns = el('div', 'scg-btns', root);
    const B = {};
    const mkBtn = (a, label, pri) => { const b = el('button', 'scg-btn' + (pri ? ' scg-pri' : ''), btns, label); b.type = 'button'; b.dataset.act = a; b.addEventListener('click', () => act(a)); B[a] = b; return b; };
    mkBtn('start-chess', 'Start chess', 1); mkBtn('start-checkers', 'Start checkers', 1); mkBtn('join', 'Join', 1);
    mkBtn('rematch', 'Rematch', 1); mkBtn('resign', 'Resign'); mkBtn('cancel', 'Cancel'); mkBtn('leave', 'Leave');
    cv.addEventListener('click', onBoardClick);

    let scale = 0;
    function fit() {
      const w = wrap.clientWidth;
      let s = 2;
      if (w > 0) {
        const ws = Math.floor(w / BW);
        const hs = Math.floor(((typeof window !== 'undefined' && window.innerHeight) || 800) - 250) / BW | 0;
        s = Math.max(1, Math.min(4, ws, Math.max(2, hs)));
      }
      if (s !== scale) { scale = s; cv.style.width = cv.style.height = BW * s + 'px'; }
    }
    let ro = null;
    try { ro = new ResizeObserver(() => fit()); ro.observe(wrap); } catch (e) { ro = null; }
    const onResize = () => fit();
    try { window.addEventListener('resize', onResize); } catch (e) { /* */ }
    const pollTimer = setInterval(() => { if (open && canPlay() !== lastCanPlay) render(); }, 500);

    /* ---------------- input ---------------- */
    function onBoardClick(ev) {
      const ph = phase();
      if (ph.phase !== 'playing' || !canPlay() || !myTurn(ph) || sel.promo) return;
      const rect = cv.getBoundingClientRect();
      if (!rect.width) return;
      const ax = (ev.clientX - rect.left) * BW / rect.width - FR, ay = (ev.clientY - rect.top) * BW / rect.height - FR;
      const x = Math.floor(ax / SQ), y = Math.floor(ay / SQ);
      const o = orient(ph);
      const sq = (x < 0 || x > 7 || y < 0 || y > 7) ? -1 : sqOf(ph.rec.k, o.flip, x, y);
      if (ph.rec.k === 'chess') chessClick(ph, sq); else checkersClick(ph, sq);
      render();
    }
    function chessClick(ph, sq) {
      const legal = KINDS.chess.next(ph.rec.s);
      sel.hint = '';
      if (sel.from >= 0 && sq >= 0) {
        const ms = legal.filter((x) => x.m.from === sel.from && x.m.to === sq);
        if (ms.length) {
          if (ms[0].m.promo) { sel.promo = { from: sel.from, to: sq }; return; }
          playMove(ph, ms[0]); return;
        }
      }
      if (sq >= 0 && sq !== sel.from && legal.some((x) => x.m.from === sq)) { sel.from = sq; return; }
      sel.from = -1;
    }
    function choosePromo(q) {
      const ph = phase();
      if (!sel.promo || ph.phase !== 'playing' || !myTurn(ph) || !canPlay()) { sel.promo = null; render(); return; }
      const nx = KINDS.chess.next(ph.rec.s).find((x) => x.m.from === sel.promo.from && x.m.to === sel.promo.to && x.m.promo === q);
      sel.promo = null;
      if (nx) playMove(ph, nx); else render();
    }
    function checkersClick(ph, sq) {
      const legal = KINDS.checkers.next(ph.rec.s);
      sel.hint = '';
      const P = sel.path;
      if (P.length && sq >= 0) {
        const cand = legal.filter((x) => x.m.path.length > P.length && P.every((v, k) => x.m.path[k] === v) && x.m.path[P.length] === sq);
        if (cand.length) {
          const np = P.concat(sq);
          const full = cand.find((x) => x.m.path.length === np.length);
          if (full) { playMove(ph, full); return; }
          sel.path = np; return;
        }
      }
      if (P.length > 1) { sel.path = []; return; }          // abandon an unfinished chain (nothing was sent)
      if (sq >= 0 && sq !== P[0] && legal.some((x) => x.m.path[0] === sq)) { sel.path = [sq]; return; }
      if (sq >= 0) {
        const st = CK.parse(ph.rec.s), p = st.b[sq];
        if (p !== '.' && p.toLowerCase() === st.turn && legal.length && legal[0].m.cap.length) sel.hint = 'A capture is available — you must take it.';
      }
      sel.path = [];
    }

    /* ---------------- drawing ---------------- */
    function drawFrame(kind, flip) {
      const c = ctx;
      c.fillStyle = WOOD.edge; c.fillRect(0, 0, BW, BW);
      c.fillStyle = WOOD.frame; c.fillRect(1, 1, BW - 2, BW - 2);
      c.fillStyle = WOOD.frameHi; c.fillRect(1, 1, BW - 2, 1); c.fillRect(1, 1, 1, BW - 2);
      c.fillStyle = WOOD.frameLo; c.fillRect(1, BW - 2, BW - 2, 1); c.fillRect(BW - 2, 1, 1, BW - 2);
      for (let i = 0; i < 40; i++) {                     // a little grain in the frame
        const h = hash2(i, 7), x = 2 + h % (BW - 6), y = 2 + (h >>> 8) % (BW - 4);
        if (x > FR - 2 && x < BW - FR + 1 && y > FR - 2 && y < BW - FR + 1) continue;
        c.fillStyle = (h & 1) ? '#55361f' : '#664229'; c.fillRect(x, y, 3, 1);
      }
      c.fillStyle = WOOD.edge; c.fillRect(FR - 1, FR - 1, SQ * 8 + 2, SQ * 8 + 2);
      if (kind === 'chess') {
        for (let i = 0; i < 8; i++) {
          const file = 'abcdefgh'[flip ? 7 - i : i], rank = String(flip ? i + 1 : 8 - i);
          glyph(c, file, FR + i * SQ + 5, BW - FR + 1, WOOD.coord);
          glyph(c, rank, 2, FR + i * SQ + 5, WOOD.coord);
        }
      }
    }
    function sqBase(x, y) { return ((x + y) & 1) ? WOOD.dark : WOOD.light; }
    function drawSquare(x, y, tint, amt) {
      const dark = (x + y) & 1, px = FR + x * SQ, py = FR + y * SQ;
      let base = dark ? WOOD.dark : WOOD.light;
      const g = dark ? WOOD.darkG : WOOD.lightG;
      if (tint) base = mix(base, tint, amt);
      ctx.fillStyle = base; ctx.fillRect(px, py, SQ, SQ);
      for (let k = 0; k < 3; k++) {                       // deterministic wood grain streaks
        const h = hash2(x * 8 + y, k);
        const gx = h % (SQ - 4), gy = (h >>> 5) % SQ, len = 2 + (h >>> 10) % 4;
        ctx.fillStyle = tint ? mix(g[k & 1], tint, amt) : g[k & 1];
        ctx.fillRect(px + gx, py + gy, Math.min(len, SQ - gx), 1);
      }
    }
    function drawPiece(spr, dark, x, y, dx, dy, alpha) {
      const px = FR + x * SQ + 1 + (dx || 0), py = FR + y * SQ + 1 + (dy || 0);
      const sh = mix(sqBase(x, y), '#1a0e08', 0.35);
      ctx.globalAlpha = alpha == null ? 1 : alpha;
      ctx.fillStyle = sh; ctx.fillRect(px + 2, py + 12, 8, 1); ctx.fillRect(px + 1, py + 11, 10, 1);
      ctx.drawImage(sprite(spr, dark), px, py);
      ctx.globalAlpha = 1;
    }
    function drawDot(x, y, capture) {
      const px = FR + x * SQ, py = FR + y * SQ;
      ctx.fillStyle = mix(sqBase(x, y), WOOD.dot, 0.55);
      if (capture) {
        for (const [ox, oy, sx, sy] of [[0, 0, 1, 1], [SQ - 1, 0, -1, 1], [0, SQ - 1, 1, -1], [SQ - 1, SQ - 1, -1, -1]]) {
          for (let k = 0; k < 3; k++) { ctx.fillRect(px + ox + sx * k, py + oy, 1, 1); ctx.fillRect(px + ox, py + oy + sy * k, 1, 1); }
          ctx.fillRect(px + ox + sx, py + oy + sy, 1, 1);
        }
      } else {
        ctx.fillRect(px + 5, py + 6, 4, 2); ctx.fillRect(px + 6, py + 5, 2, 4);
      }
    }

    function drawBoard(ph) {
      const rec = ph.rec, kind = rec ? rec.k : 'chess';
      const o = orient(ph);
      drawFrame(kind, o.flip);
      const tints = new Map();
      const addT = (sq, col, amt) => { const c = cellOf(kind, o.flip, sq); tints.set(c[0] + ',' + c[1], [col, amt]); };
      const interactive = ph.phase === 'playing' && myTurn(ph) && canPlay();
      if (!rec) {
        for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) drawSquare(x, y);
        return;
      }
      if (kind === 'chess') {
        const pos = CH.parse(rec.s);
        if (rec.lm) { const a = CH.sqParse(rec.lm.slice(0, 2)), b = CH.sqParse(rec.lm.slice(2, 4)); if (a >= 0) addT(a, WOOD.last, 0.42); if (b >= 0) addT(b, WOOD.last, 0.5); }
        if (CH.inCheck(pos)) addT(CH.kingSq(pos.b, pos.turn === 'w'), WOOD.check, 0.62);
        if (interactive && sel.from >= 0) addT(sel.from, WOOD.sel, 0.62);
        for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) { const t = tints.get(x + ',' + y); drawSquare(x, y, t && t[0], t && t[1]); }
        for (let s = 0; s < 64; s++) {
          const p = pos.b[s]; if (!p) continue;
          const c = cellOf(kind, o.flip, s);
          drawPiece(p.toLowerCase(), p >= 'a', c[0], c[1]);
        }
        if (interactive && sel.from >= 0) {
          for (const x of KINDS.chess.next(rec.s)) {
            if (x.m.from !== sel.from || (x.m.promo && x.m.promo !== 'q')) continue;
            const c = cellOf(kind, o.flip, x.m.to);
            drawDot(c[0], c[1], !!(pos.b[x.m.to] || x.m.ep));
          }
        }
      } else {
        const st = CK.parse(rec.s);
        const legal = interactive ? KINDS.checkers.next(rec.s) : [];
        if (rec.lm) for (const n of rec.lm.split(/[-x]/)) { const i = +n - 1; if (i >= 0 && i < 32) addT(i, WOOD.last, 0.45); }
        const P = interactive ? sel.path : [];
        if (interactive && !P.length && legal.length && legal[0].m.cap.length) for (const x of legal) addT(x.m.path[0], WOOD.movable, 0.35);
        if (P.length) addT(P[P.length - 1], WOOD.sel, 0.62);
        for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) { const t = tints.get(x + ',' + y); drawSquare(x, y, t && t[0], t && t[1]); }
        // pieces (with an unfinished multi-jump shown in place)
        const b = st.b.slice(), dim = new Set();
        if (P.length > 1) {
          const piece = b[P[0]]; b[P[0]] = '.';
          for (let k = 1; k < P.length; k++) {
            const a = CK.rc(P[k - 1]), z = CK.rc(P[k]);
            dim.add(CK.idx((a[0] + z[0]) / 2, (a[1] + z[1]) / 2));
          }
          b[P[P.length - 1]] = piece;
        }
        for (let i = 0; i < 32; i++) {
          const p = b[i]; if (p === '.') continue;
          const c = cellOf(kind, o.flip, i);
          drawPiece(p === 'B' || p === 'W' ? 'king' : 'man', p === 'b' || p === 'B', c[0], c[1], 0, 0, dim.has(i) ? 0.35 : 1);
        }
        if (P.length) {
          for (const x of legal) {
            if (x.m.path.length > P.length && P.every((v, k) => x.m.path[k] === v)) {
              const c = cellOf(kind, o.flip, x.m.path[P.length]);
              drawDot(c[0], c[1], false);
            }
          }
        }
      }
    }

    // captured pieces + material for a seat
    function drawCaps(row, rec, seatI) {
      const c = row.cap.getContext('2d');
      const side = sideOfSeat(rec, seatI);                 // pieces this seat CAPTURED are the other colour
      let list = [], adv = 0;
      if (rec.k === 'chess') {
        const b = CH.parse(rec.s).b, cnt = {};
        for (const p of b) if (p) cnt[p] = (cnt[p] || 0) + 1;
        const init = { p: 8, n: 2, b: 2, r: 2, q: 1 }, val = { p: 1, n: 3, b: 3, r: 5, q: 9 };
        const theirs = (t) => side === 0 ? t : t.toUpperCase(), mine = (t) => side === 0 ? t.toUpperCase() : t;
        for (const t of ['q', 'r', 'b', 'n', 'p']) {
          const miss = Math.max(0, init[t] - (cnt[theirs(t)] || 0));
          for (let k = 0; k < miss; k++) list.push(t);
          adv += val[t] * ((cnt[mine(t)] || 0) - (cnt[theirs(t)] || 0));
        }
      } else {
        const st = CK.parse(rec.s);
        const other = side === 0 ? 'w' : 'b';
        const n = st.b.filter((p) => p.toLowerCase() === other).length;
        for (let k = 0; k < 12 - n; k++) list.push('man');
      }
      const stepX = 6, w = list.length ? 12 + (list.length - 1) * stepX : 1;
      if (row.cap.width !== w) { row.cap.width = w; row.cap.style.width = (w * 2) + 'px'; }
      c.clearRect(0, 0, w, 12);
      list.forEach((t, k) => c.drawImage(sprite(t, side === 0), k * stepX, 0));
      row.cap.hidden = !list.length;
      row.adv.textContent = adv > 0 ? '+' + adv : '';
    }
    function drawChip(row, rec, seatI) {
      const c = row.chip.getContext('2d');
      c.clearRect(0, 0, 12, 12);
      if (!rec) return;
      const dark = sideOfSeat(rec, seatI) === 1 ? rec.k === 'chess' : rec.k !== 'chess';
      c.drawImage(sprite(rec.k === 'chess' ? 'k' : 'man', dark), 0, 0);
    }

    const RESULT_TEXT = {
      mate: 'Checkmate', stalemate: 'Stalemate', material: 'Draw', fifty: 'Draw', nopieces: 'No pieces left',
      blocked: 'No moves left', forty: 'Draw', resign: 'Resigned', left: 'Opponent left'
    };
    function resultLines(rec) {
      const r = rec.r, winner = r.w >= 0 ? nameOf(rec.p[r.w]) : '', loser = r.w >= 0 ? nameOf(rec.p[1 - r.w]) : '';
      const sub = {
        mate: winner + ' wins by checkmate', stalemate: 'Draw by stalemate', material: 'Draw — insufficient material',
        fifty: 'Draw — 50-move rule', nopieces: winner + ' wins — ' + loser + ' has no pieces left',
        blocked: winner + ' wins — ' + loser + ' has no moves', forty: 'Draw — 40-move rule',
        resign: loser + ' resigned — ' + winner + ' wins', left: loser + ' left — ' + winner + ' wins'
      }[r.e];
      let title = RESULT_TEXT[r.e];
      if (r.e === 'resign') title = loser + ' resigned';
      if (r.e === 'left') title = loser + ' left';
      return [title, sub];
    }

    function render() {
      if (destroyed) return;
      lastCanPlay = canPlay();
      root.hidden = !open;
      if (!open) return;
      fit();
      const ph = phase(), rec = ph.rec, K = rec ? KINDS[rec.k] : null;
      const playable = canPlay();
      // header
      titleEl.textContent = K ? K.label : 'Game table';
      subEl.textContent = (ph.mine < 0 ? 'Watching' : 'Seat ' + (ph.mine + 1)) + (ph.t !== null ? ' · table ' + ph.t : '');
      xBtn.hidden = !!seat && seat.t === ph.t;
      // rows: bottom = me (or seat 0 for spectators)
      const bottomSeat = ph.mine >= 0 ? ph.mine : 0;
      const o = orient(ph);
      const sideToMove = rec && !rec.r && rec.p[0] && rec.p[1] ? seatOfSide(rec, K.side(rec.s)) : -2;
      for (const [row, si] of [[rowBot, bottomSeat], [rowTop, 1 - bottomSeat]]) {
        const pid = rec ? rec.p[si] : null;
        row.r.hidden = !rec;
        if (!rec) continue;
        row.nm.textContent = pid ? nameOf(pid) + (pid === me() ? ' (you)' : '') : 'Empty seat';
        row.nm.classList.toggle('scg-empty', !pid);
        row.turn.hidden = sideToMove !== si;
        row.r.classList.toggle('scg-on', sideToMove === si);
        row.r.title = K.sides[sideOfSeat(rec, si)];
        drawChip(row, rec, si);
        drawCaps(row, rec, si);
      }
      void o;
      drawBoard(ph);
      // banner
      const gk = rec ? rec.id + ':' + rec.seq : '';
      if (rec && rec.r && ph.phase !== 'choose' && bannerOff !== gk) {
        const [t, s] = resultLines(rec);
        bannerT.textContent = t; bannerS.textContent = s; banner.hidden = false;
      } else banner.hidden = true;
      // promotion picker
      promo.hidden = !sel.promo;
      if (sel.promo) {
        const dark = CH.parse(rec.s).turn === 'b';
        for (const pb of promoBtns) { const c = pb.c.getContext('2d'); c.clearRect(0, 0, 12, 12); c.drawImage(sprite(pb.q, dark), 0, 0); }
      }
      // status line
      let st = '', small = '';
      const opp = ph.mine >= 0 && rec ? rec.p[1 - ph.mine] : null;
      switch (ph.phase) {
        case 'empty': st = 'No game at this table yet.'; small = 'Sit down at it to start chess or checkers.'; break;
        case 'choose':
          st = 'Pick a game to start.';
          small = ph.old ? 'Last game: ' + resultLines(rec)[1] + '.' : 'Then someone needs to sit in the other seat.';
          break;
        case 'waiting': st = 'Waiting for an opponent — someone needs to sit in the other seat'; small = 'You play ' + K.sides[sideOfSeat(rec, ph.mine)] + '.'; break;
        case 'joinable': st = nameOf(rec.p[1 - ph.mine]) + ' wants to play ' + K.label.toLowerCase() + '.'; small = 'Join to play ' + K.sides[sideOfSeat(rec, ph.mine)] + '.'; break;
        case 'taken': st = 'This seat belongs to ' + nameOf(rec.p[ph.mine]) + ' in the current game.'; break;
        case 'playing': {
          const mine = myTurn(ph);
          st = mine ? 'Your move' : nameOf(opp) + ' is thinking…';
          if (rec.k === 'chess' && CH.inCheck(CH.parse(rec.s))) st += mine ? ' — you are in check!' : ' — check!';
          small = sel.hint || lastMoveText(rec);
          if (!small && rec.k === 'checkers' && mine && KINDS.checkers.next(rec.s)[0].m.cap.length) small = 'Capturing is mandatory.';
          break;
        }
        case 'ended': {
          st = resultLines(rec)[1];
          const here = opp && ptab.get(opp) === rec.t;
          if (!here) small = 'Opponent left the table.';
          else if (rec.m & (1 << ph.mine)) small = 'Rematch offered — waiting for ' + nameOf(opp) + '.';
          else if (rec.m & (1 << (1 - ph.mine))) small = nameOf(opp) + ' wants a rematch!';
          else small = lastMoveText(rec);
          break;
        }
        case 'watch':
          if (rec.r) st = resultLines(rec)[1];
          else if (!rec.p[0] || !rec.p[1]) st = nameOf(rec.p[0] || rec.p[1]) + ' is waiting for an opponent.';
          else st = nameOf(rec.p[sideToMove]) + ' to move';
          small = lastMoveText(rec);
          break;
        default: st = '';
      }
      statusEl.textContent = st;
      if (small) el('small', '', statusEl, small);
      // focus mode
      const seatedHere = !!seat && seat.t === ph.t;
      noteEl.hidden = !(seatedHere && !playable);
      // buttons
      const show = {
        'start-chess': ph.phase === 'choose' || (ph.phase === 'ended' && !(opp && ptab.get(opp) === rec.t)),
        'start-checkers': false, join: ph.phase === 'joinable', rematch: false, resign: ph.phase === 'playing',
        cancel: ph.phase === 'waiting', leave: seatedHere
      };
      show['start-checkers'] = show['start-chess'];
      if (ph.phase === 'ended' && opp && ptab.get(opp) === rec.t) {
        show.rematch = true;
        B.rematch.textContent = (rec.m & (1 << ph.mine)) ? 'Rematch offered' : (rec.m & (1 << (1 - ph.mine))) ? 'Accept rematch' : 'Rematch';
      }
      B.resign.textContent = resignArmed ? 'Really resign?' : 'Resign';
      B.resign.classList.toggle('scg-armed', !!resignArmed);
      for (const k in B) {
        B[k].hidden = !show[k];
        B[k].disabled = (k !== 'leave' && k !== 'cancel' && !playable) || (k === 'rematch' && !!(rec && (rec.m & (1 << ph.mine))));
      }
      btns.hidden = !Object.keys(show).some((k) => show[k]);
      cv.style.cursor = (ph.phase === 'playing' && myTurn(ph) && playable) ? 'pointer' : 'default';
    }
    function lastMoveText(rec) {
      if (!rec.lm) return '';
      if (rec.k === 'checkers') return 'Last move: ' + rec.lm;
      const e = tables.get(rec.t);
      if (e && e.prev && e.prev.id === rec.id && e.prev.lm !== rec.lm) {
        try {
          const pos = CH.parse(e.prev.s), m = CH.moves(pos).find((x) => CH.uci(x) === rec.lm);
          if (m) return 'Last move: ' + CH.san(pos, m);
        } catch (err) { /* fall through */ }
      }
      return 'Last move: ' + rec.lm.slice(0, 2) + '–' + rec.lm.slice(2);
    }
    function setOpen(v) {
      if (open === v) { render(); return; }
      open = v;
      panel.hidden = !v;
      try { if (opts.onPanel) opts.onPanel(v); } catch (e) { /* */ }
      render();
    }

    /* ---------------- public API ---------------- */
    const api = {
      myPresence() { const r = myRec(); return r ? wire(r) : null; },
      ingest(peerId, g) {
        if (destroyed) return;
        peerId = String(peerId);
        if (!peerId || peerId === me()) return;
        const old = copies.get(peerId), oldT = ptab.get(peerId);
        const raw = g && typeof g === 'object' ? g : null;
        if (raw && tkey(raw.t) !== null) ptab.set(peerId, tkey(raw.t)); else ptab.delete(peerId);
        const c = raw ? clean(raw, peerId) : null;
        if (c) copies.set(peerId, c); else copies.delete(peerId);
        const touched = new Set();
        if (old) touched.add(old.t);
        if (c) touched.add(c.t);
        if (oldT !== undefined) touched.add(oldT);
        for (const t of touched) resolve(t);
        after();
      },
      sit(tableId, seatIndex) {
        const t = tkey(tableId);
        if (t === null || (seatIndex !== 0 && seatIndex !== 1)) return;
        if (seat && (seat.t !== t || seat.i !== seatIndex)) api.stand();
        seat = { t, i: seatIndex };
        view = t;
        resignArmed = 0;
        resolve(t);
        setOpen(true);
        after();
      },
      stand() {
        if (!seat) { if (open) setOpen(false); return; }
        const t = seat.t;
        seat = null;
        resignArmed = 0;
        resolve(t);                      // drops my waiting/ended game unless someone else still publishes it
        if (view === t) view = null;
        setOpen(false);
        after();
      },
      watch(tableId) {
        const t = tkey(tableId);
        if (t === null) return;
        view = t;
        setOpen(true);
        after();
      },
      close() {
        if (seat && view !== seat.t) view = seat.t; else view = seat ? seat.t : null;
        setOpen(false);
      },
      tableKinds() {
        const m = new Map();
        for (const [t, e] of tables) if (e.cur) m.set(t, { kind: e.cur.k, state: e.cur.r ? 'ended' : (e.cur.p[0] && e.cur.p[1]) ? 'playing' : 'waiting' });
        return m;
      },
      isBusy() { const r = myRec(); return !!r && !r.r && r.p[0] !== null && r.p[1] !== null; },
      // ---- extras (not in the contract; optional for main) ----
      status() {
        const ph = phase();
        return {
          phase: ph.phase, table: ph.t, seat: seat ? seat.i : -1, kind: ph.rec ? ph.rec.k : null,
          opponent: ph.mine >= 0 && ph.rec ? ph.rec.p[1 - ph.mine] : null, myTurn: myTurn(ph), open
        };
      },
      refresh() { render(); },
      isOpen() { return open; },
      destroy() {
        destroyed = true; clearInterval(pollTimer); clearTimeout(resignTimer);
        if (ro) ro.disconnect();
        try { window.removeEventListener('resize', onResize); } catch (e) { /* */ }
        if (root.parentNode) root.parentNode.removeChild(root);
      },
    };
    panel.hidden = true;
    render();
    return api;
  }

  SC.games = {
    create,
    rules: { chess: CH, checkers: CK, kinds: KINDS, clean, step, cmp, nextGame },
  };
})(window.SC);
