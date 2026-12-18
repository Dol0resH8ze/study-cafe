/* Rules self-test for js/games.js — runs in the browser (test/games-rules.html) and in node
   (node test/games-rules-node.js). Exposes runGamesRulesTests(SC, log, opts) -> {pass, fail}. */
(function (root) {
  'use strict';
  function runGamesRulesTests(SC, log, opts) {
    opts = opts || {};
    const R = SC.games.rules, CH = R.chess, CK = R.checkers;
    let pass = 0, fail = 0;
    const ok = (cond, name, extra) => {
      if (cond) pass++; else fail++;
      log((cond ? 'PASS ' : 'FAIL ') + name + (extra ? '  ' + extra : ''), cond);
    };
    const t0 = Date.now();

    /* ---------------- chess perft ---------------- */
    const KIWI = 'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1';
    const perfts = [
      ['start', CH.START, [20, 400, 8902].concat(opts.deep ? [197281] : [])],
      ['kiwipete', KIWI, [48, 2039].concat(opts.deep ? [97862] : [])],
      // extra standard positions (CPW perft results 3, 4, 5)
      ['pos3', '8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1', [14, 191, 2812].concat(opts.deep ? [43238] : [])],
      ['pos4', 'r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1', [6, 264, 9467]],
      ['pos5', 'rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8', [44, 1486]],
    ];
    for (const [name, fen, exp] of perfts) {
      const pos = CH.parse(fen);
      ok(!!pos && CH.valid(pos), 'chess parse+validate ' + name);
      exp.forEach((n, i) => {
        const t = Date.now(), got = CH.perft(pos, i + 1);
        ok(got === n, 'perft ' + name + ' depth ' + (i + 1) + ' = ' + n, '(got ' + got + ', ' + (Date.now() - t) + ' ms)');
      });
    }
    ok(CH.fen(CH.parse(KIWI)) === KIWI, 'FEN round trip (kiwipete)');

    /* ---------------- chess rules details ---------------- */
    const play = (fen, ucis) => {
      let p = CH.parse(fen);
      for (const u of ucis) {
        const m = CH.moves(p).find((x) => CH.uci(x) === u);
        if (!m) return { err: 'illegal ' + u, pos: p };
        p = CH.apply(p, m);
      }
      return { pos: p };
    };
    let r = play(CH.START, ['e2e4', 'e7e5', 'd1h5', 'b8c6', 'f1c4', 'g8f6', 'h5f7']);
    ok(!r.err && CH.status(r.pos) && CH.status(r.pos).e === 'mate' && CH.status(r.pos).win === 0, "scholar's mate is checkmate, white wins");
    r = play(CH.START, ['f2f3', 'e7e5', 'g2g4', 'd8h4']);
    ok(!r.err && CH.status(r.pos).e === 'mate' && CH.status(r.pos).win === 1, "fool's mate, black wins");
    // stalemate
    let p = CH.parse('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1');
    ok(CH.status(p) && CH.status(p).e === 'stalemate', 'stalemate detected');
    // castling: not through check (f1 attacked by bishop on a6... use rook on f8)
    p = CH.parse('5r1k/8/8/8/8/8/8/R3K2R w KQ - 0 1');
    let ucis = CH.moves(p).map(CH.uci);
    ok(ucis.indexOf('e1g1') < 0 && ucis.indexOf('e1c1') >= 0, 'cannot castle through an attacked square (f1), queenside ok');
    p = CH.parse('4r2k/8/8/8/8/8/8/R3K2R w KQ - 0 1');
    ucis = CH.moves(p).map(CH.uci);
    ok(ucis.indexOf('e1g1') < 0 && ucis.indexOf('e1c1') < 0, 'cannot castle out of check');
    p = CH.parse('1r5k/8/8/8/8/8/8/R3K2R w KQ - 0 1');
    ucis = CH.moves(p).map(CH.uci);
    ok(ucis.indexOf('e1c1') >= 0, 'queenside castling allowed when only b1 is attacked');
    p = CH.parse('r3k2r/8/8/8/8/8/8/RN2K2R w KQkq - 0 1');
    ucis = CH.moves(p).map(CH.uci);
    ok(ucis.indexOf('e1c1') < 0 && ucis.indexOf('e1g1') >= 0, 'cannot castle with a piece in between');
    r = play(CH.START, ['e2e4', 'a7a6', 'g1f3', 'a6a5', 'f1e2', 'a5a4', 'e1g1']);
    ok(!r.err && r.pos.b[6] === 'K' && r.pos.b[5] === 'R' && !(r.pos.castle & 3), 'castling moves the rook and clears rights');
    r = play(CH.START, ['h2h4', 'a7a6', 'h1h3', 'a6a5', 'h3h1']);
    ok(!r.err && !(r.pos.castle & 1) && (r.pos.castle & 2), 'rook move clears only its castling right');
    // en passant
    r = play(CH.START, ['e2e4', 'a7a6', 'e4e5', 'd7d5']);
    ok(!r.err && CH.fen(r.pos).split(' ')[3] === 'd6', 'double push sets e.p. square');
    const ep = CH.moves(r.pos).find((m) => CH.uci(m) === 'e5d6');
    ok(!!ep && ep.ep, 'en passant capture available');
    const after = CH.apply(r.pos, ep);
    ok(!after.b[CH.sqParse('d5')] && after.b[CH.sqParse('d6')] === 'P', 'en passant removes the captured pawn');
    r = play(CH.START, ['e2e4', 'a7a6', 'e4e5', 'd7d5', 'a2a3', 'a6a5']);
    ok(!CH.moves(r.pos).some((m) => CH.uci(m) === 'e5d6'), 'en passant expires after one move');
    // en passant that would expose the king is illegal
    p = CH.parse('8/8/8/K2pP2r/8/8/8/7k w - d6 0 1');
    ok(!CH.moves(p).some((m) => CH.uci(m) === 'e5d6'), 'en passant exposing own king on the rank is illegal');
    // promotion
    p = CH.parse('8/P6k/8/8/8/8/8/K7 w - - 0 1');
    const promos = CH.moves(p).filter((m) => m.from === CH.sqParse('a7')).map(CH.uci).sort();
    ok(promos.join(',') === 'a7a8b,a7a8n,a7a8q,a7a8r', 'promotion offers Q/R/B/N', promos.join(','));
    ok(CH.apply(p, CH.moves(p).find((m) => CH.uci(m) === 'a7a8n')).b[56] === 'N', 'under-promotion to knight');
    // insufficient material & 50-move rule
    ok(CH.status(CH.parse('8/8/8/4k3/8/8/8/4K3 w - - 0 1')).e === 'material', 'K v K is a draw');
    ok(CH.status(CH.parse('8/8/8/4k3/8/8/8/4KN2 w - - 0 1')).e === 'material', 'K+N v K is a draw');
    ok(CH.status(CH.parse('8/8/8/3bk3/8/8/8/4KB2 w - - 0 1')).e === 'material', 'K+B v K+B same colour is a draw');
    ok(CH.status(CH.parse('8/8/8/2b1k3/8/8/8/4KB2 w - - 0 1')) === null, 'K+B v K+B opposite colours plays on');
    ok(CH.status(CH.parse('8/8/8/4k3/8/8/8/4KR2 w - - 0 1')) === null, 'K+R v K plays on');
    ok(CH.status(CH.parse('8/8/8/4k3/8/8/8/R3K3 w - - 100 80')).e === 'fifty', '50-move rule draw at 100 plies');
    // SAN
    p = CH.parse(KIWI);
    const sanOf = (u) => CH.san(p, CH.moves(p).find((m) => CH.uci(m) === u));
    ok(sanOf('e1g1') === 'O-O' && sanOf('e1c1') === 'O-O-O' && sanOf('e5f7') === 'Nxf7' && sanOf('d5e6') === 'dxe6', 'SAN basics', [sanOf('e1g1'), sanOf('e5f7'), sanOf('d5e6')].join(' '));
    // validation of untrusted positions
    const bad = [
      ['two white kings', 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBKKBNR w KQkq - 0 1'],
      ['pawn on rank 8', 'Pnbqkbnr/pppppppp/8/8/8/8/1PPPPPPP/RNBQKBNR w KQkq - 0 1'],
      ['side not to move in check', '4k3/8/8/8/8/8/8/4KR1r w - - 0 1'.replace('4KR1r', '4K2R').replace('4k3', '4k2R')],
      ['castle right without rook', 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBN1 w KQkq - 0 1'],
      ['bad e.p. square', 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq e3 0 1'],
      ['garbage', 'hello world'],
      ['9 files', 'rnbqkbnr/pppppppp/9/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'],
    ];
    for (const [n, f] of bad) { const q = CH.parse(f); ok(!q || !CH.valid(q), 'reject invalid FEN: ' + n); }

    /* ---------------- checkers ---------------- */
    const ck = (s) => CK.parse(s);
    const st0 = ck(CK.START);
    ok(!!st0 && CK.valid(st0) && CK.moves(st0).length === 7, 'checkers start: 7 moves for dark', String(CK.moves(st0).length));
    ok(CK.moves(st0).map(CK.notation).indexOf('11-15') >= 0 && CK.moves(st0).map(CK.notation).indexOf('9-13') >= 0, 'checkers opening moves 9-13 / 11-15 exist');
    // board builder: pieces by square number (1..32)
    const mk = (pieces, turn) => { const b = new Array(32).fill('.'); for (const k in pieces) b[+k - 1] = pieces[k]; return b.join('') + ' ' + turn + ' 0'; };
    // forced capture: dark man on 14 (row 3), light man on 18 diagonally in front, empty 23
    let s = ck(mk({ 14: 'b', 18: 'w', 1: 'b', 32: 'w' }, 'b'));
    let ms = CK.moves(s);
    ok(ms.length > 0 && ms.every((m) => m.cap.length > 0), 'forced capture: only capture moves offered', ms.map(CK.notation).join(' '));
    // multi-jump: dark man 1 jumps 6 then 15 (land 10 then 19)
    s = ck(mk({ 1: 'b', 6: 'w', 15: 'w', 32: 'w' }, 'b'));
    ms = CK.moves(s);
    ok(ms.length === 1 && ms[0].path.length === 3 && ms[0].cap.length === 2, 'multi-jump is one move with two captures', ms.map(CK.notation).join(' '));
    const aj = CK.apply(s, ms[0]);
    ok(aj.b[5] === '.' && aj.b[14] === '.' && aj.b[ms[0].path[2]] === 'b' && aj.turn === 'w', 'multi-jump removes both pieces, turn passes');
    // kinging by a simple move
    s = ck(mk({ 26: 'b', 1: 'w' }, 'b'));
    const kmv = CK.moves(s).find((m) => m.path[1] >= 28);
    ok(!!kmv && CK.apply(s, kmv).b[kmv.path[1]] === 'B', 'dark man reaching row 8 is crowned', kmv && CK.notation(kmv));
    // light kinging
    s = ck(mk({ 6: 'w', 32: 'b' }, 'w'));
    const lk = CK.moves(s).find((m) => m.path[1] < 4);
    ok(!!lk && CK.apply(s, lk).b[lk.path[1]] === 'W', 'light man reaching row 1 is crowned');
    // crowning during a jump ends the move (no continuation as a king)
    s = ck(mk({ 22: 'b', 26: 'w', 23: 'w', 31: '.', 27: 'w' }, 'b'));
    ms = CK.moves(s);
    const crownJ = ms.find((m) => m.path[m.path.length - 1] >= 28);
    ok(!!crownJ && crownJ.cap.length === 1, 'crowning on a capture ends the turn', ms.map(CK.notation).join(' '));
    // men cannot capture backwards; kings can
    s = ck(mk({ 18: 'b', 14: 'w', 1: 'w' }, 'b'));
    ok(CK.moves(s).every((m) => m.cap.length === 0), 'dark man cannot capture backwards');
    s = ck(mk({ 18: 'B', 14: 'w', 1: 'w' }, 'b'));
    ok(CK.moves(s).some((m) => m.cap.length === 1), 'dark king can capture backwards');
    // win conditions
    s = ck(mk({ 5: 'w' }, 'b'));
    ok(CK.status(s) && CK.status(s).e === 'nopieces' && CK.status(s).win === 1, 'no pieces left -> other side wins');
    s = ck(mk({ 29: 'w', 25: 'b', 22: 'b' }, 'w'));
    ok(CK.status(s) && CK.status(s).e === 'blocked' && CK.status(s).win === 0, 'no legal moves -> loses', CK.moves(s).map(CK.notation).join(' '));
    ok(!CK.valid(ck(mk({ 30: 'b' }, 'w'))) && !CK.valid(ck(mk({ 2: 'w' }, 'b'))) && !ck('bbbb x 0'), 'reject invalid checkers states');

    /* ---------------- presence record validation ---------------- */
    const base = { t: 'T1', id: 'abc123', k: 'chess', p: ['pA', 'pB'], f: 0, seq: 3, s: CH.START, r: null, m: 0, lm: '' };
    ok(!!R.clean(base, 'pA'), 'clean accepts a good record');
    ok(!R.clean(base, 'pX'), 'clean rejects a record published by a non-participant');
    ok(!R.clean(Object.assign({}, base, { k: 'constructor' }), 'pA'), 'clean rejects unknown kind');
    ok(!R.clean(Object.assign({}, base, { r: { w: 0, e: 'mate' } }), 'pA'), 'clean rejects a fake checkmate');
    ok(!R.clean(Object.assign({}, base, { s: 'x'.repeat(2000) }), 'pA'), 'clean rejects oversize');
    const o = R.clean(base, 'pA');
    const mv = R.kinds.chess.next(CH.START).find((x) => x.lm === 'e2e4');
    const good = R.clean(Object.assign({}, base, { seq: 4, s: mv.s2, lm: 'e2e4' }), 'pA');
    ok(R.step(o, good, 'pA'), 'step: legal move by the player to move');
    ok(!R.step(o, good, 'pB'), 'step: same move claimed by the other player is rejected');
    const twice = R.clean(Object.assign({}, base, { seq: 4, s: 'rnbqkbnr/pppppppp/8/8/4P3/4P3/PPP2PPP/RNBQKBNR b KQkq - 0 1', lm: 'e2e4' }), 'pA');
    ok(!twice || !R.step(o, twice, 'pA'), 'step: impossible position after one move is rejected');
    const mvBlack = R.kinds.chess.next(good.s).find((x) => x.lm === 'e7e5');
    const res = R.clean(Object.assign({}, good, { seq: 5, s: good.s, r: { w: 0, e: 'resign' } }), 'pB');
    ok(R.step(good, res, 'pB') && !R.step(good, res, 'pA'), 'step: resignation only by the resigning player');
    ok(!!mvBlack, 'black reply exists');
    const ng = R.nextGame(Object.assign({}, res, { m: 3 }));
    ok(ng.f === 1 && ng.seq === 6 && ng.s === CH.START && ng.id === R.nextGame(res).id, 'rematch game is deterministic and swaps colours');

    log('---- ' + pass + ' passed, ' + fail + ' failed (' + (Date.now() - t0) + ' ms)', fail === 0);
    return { pass, fail };
  }
  root.runGamesRulesTests = runGamesRulesTests;
  if (typeof module !== 'undefined' && module.exports) module.exports = runGamesRulesTests;
})(typeof window !== 'undefined' ? window : globalThis);
