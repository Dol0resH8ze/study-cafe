/* FUN scenarios (round 5): arcade high score boards, the sound mixer, the power cut.
   Run one with test/tools/drive.sh <name> /tmp/out.png; each logs DRIVE lines and ends with "DRIVE fun-ok <name>". */
(function () {
  'use strict';
  const NAMES = ['funcabs', 'funscores', 'funguest', 'funsigned', 'funmixer', 'funwinter', 'funpower', 'funpower4', 'funpowerpeer', 'funpowerfix', 'funpowersched'];
  const h = (location.hash || '').slice(1);
  if (NAMES.indexOf(h) < 0) return;
  const T = SC.main._test, A = SC.main.api, AT = SC.arcade && SC.arcade._test;
  const log = (...a) => console.log('DRIVE ' + a.map((x) => typeof x === 'string' ? x : JSON.stringify(x)).join(' '));
  const me = () => A.me;
  const waitFor = (cond, max) => { let t = 0; while (!cond() && t < (max || 60)) { T.skip(0.25); t += 0.25; } return cond(); };
  let fails = 0;
  const fail = (m) => { fails++; console.error('DRIVE fail ' + m); };
  const expect = (ok, m) => { if (!ok) fail(m); return ok; };
  const tick = (n) => new Promise((r) => { let k = n || 3; const f = () => (--k > 0 ? setTimeout(f, 0) : r()); setTimeout(f, 0); });
  const board = () => SC.arcade.board;
  const rows = () => [...board().querySelectorAll('.arcb-l li')].filter((li) => !li.classList.contains('arcb-e')).map((li) => li.textContent.replace(/\s+/g, ' ').trim() + (li.classList.contains('new') ? ' *' : ''));
  const boardText = () => (board().hidden ? '(hidden)' : board().textContent.replace(/\s+/g, ' ').trim());
  // Layer Cake: drop a layer every 0.45 s until the cake topples (a whole layer misses)
  function playCake() {
    AT.press(' '); AT.step(1 / 60, 1);
    for (let n = 0; AT.state === 'play' && n < 60 * 150; n += 27) { AT.step(1 / 60, 27); if (AT.state === 'play') AT.press(' '); }
    AT.step(1 / 60, 10);
    return AT.game.score;
  }
  // a stand-in for the Supabase client: just enough of the score functions
  function fakeNet(rows) {
    const db = rows.slice();
    SC.net = { room: 'main', id: 'me', config: {}, client: async () => ({
      rpc: async (fn, args) => {
        if (fn === 'cafe_top_scores') return { data: db.filter((r) => r.m === args.p_machine && r.g === args.p_game).sort((a, b) => b.score - a.score).slice(0, 10) };
        if (fn === 'cafe_submit_score') {
          db.push({ uid: 'abc123', name: args.p_name, score: args.p_score, at: Date.now(), m: args.p_machine, g: args.p_game });
          const top = db.filter((r) => r.m === args.p_machine && r.g === args.p_game).sort((a, b) => b.score - a.score);
          return { data: { ok: true, rank: top.findIndex((r) => r.uid === 'abc123' && r.score === args.p_score) + 1, best: args.p_score } };
        }
        return { data: null };
      },
    }) };
    return db;
  }
  const pres = (o) => ({ cafe: Object.assign({ v: 2, n: 'Lena', l: { body: 'f', hair: 'bob', topC: '#2f6a67' }, x: 6.5, y: 7.5, s: 'idle', seat: null, bed: null, d: 0, mode: 'chill' }, o), g: null });
  const classRows = (m, g) => [['5a1b2c', 'Mira', 260], ['6b2c3d', 'Theo', 140], ['7c3d4e', 'Jun', 30]].map(([uid, name, score], k) => ({ uid, name, score, at: 1000 + k, m, g }));

  (async () => {
    try {
      if (h === 'funcabs') {                         // the cabinets in the gaming room, with the new games' screens
        T.walkTo(21, 21); waitFor(() => !me().path.length, 60); T.setZoom(4); T.skip(0.5);
        const cabs = A.inters().filter((it) => it.kind === 'arcade');
        log('cabinets', cabs.map((it) => it.label).join(', '));
        expect(cabs.length === 7 && new Set(cabs.map((it) => it.game)).size === 6, 'six games on seven cabinets');
      }
      if (h === 'funscores' || h === 'funguest' || h === 'funsigned') {
        if (h === 'funguest') fakeNet(classRows('cab-23-19', 'stack'));
        if (h === 'funsigned') { fakeNet(classRows('cab-23-19', 'stack')); SC.cloud._setSession('tok', { id: 'abc123', name: 'Alex' }); }
        log('cabinets', A.inters().filter((it) => it.kind === 'arcade').map((it) => it.game + '@' + it.i + ',' + it.j).join(' '));
        expect(T.interact('arcade', 'Layer Cake'), 'no Layer Cake cabinet');
        expect(waitFor(() => SC.arcade.isOpen(), 40), 'arcade did not open');
        const cur = SC.arcade.current();
        log('open', cur && cur.id, 'pres', T.presence().cafe.ac, 'status', document.getElementById('status').textContent);
        expect(cur && cur.id === 'stack' && T.presence().cafe.ac === 'stack', 'Layer Cake not in presence');
        await tick();
        log('title board', boardText());
        expect(!board().hidden && /Top 10 on this machine/.test(board().textContent), 'no board on the title screen');
        AT.step(1 / 60, 1); T.render();
        const sc = playCake();
        log('played', AT.state, 'score', sc, 'board while over (sync)', boardText().slice(0, 40));
        await tick(6);
        log('over board', rows().join(' | '), 'head', board().querySelector('.arcb-h').textContent, 'note', (board().querySelector('.arcb-note') || {}).textContent || '');
        expect(AT.state === 'over' && sc > 0, 'cake did not end with a score');
        expect(rows().some((r) => / \*$/.test(r) && r.indexOf(String(sc)) >= 0), 'new entry not highlighted');
        if (h === 'funguest') expect(/Sign in to put your score on the class board/.test(board().textContent), 'no sign-in note for a guest');
        if (h === 'funguest') expect(rows().some((r) => /Mira/.test(r)), 'class rows missing');
        if (h === 'funscores') expect(/Scores saved on this device/.test(board().textContent), 'no local note');
        if (h === 'funsigned') expect(!board().querySelector('.arcb-note') && rows().some((r) => /Alex/.test(r)), 'signed-in board wrong');
        if (h !== 'funguest') {               // a new game hides the board (funguest leaves it up for the screenshot)
          AT.step(1 / 60, 40); AT.press(' '); AT.step(1 / 60, 2);
          log('replay', AT.state, 'board', boardText());
          expect(AT.state === 'play' && board().hidden, 'board stays up while playing');
          SC.arcade.close(); T.skip(0.5);
        }
        // the other machines keep their own boards
        const top1 = await SC.cloud.topScores('cab-23-19', 'stack'), top2 = await SC.cloud.topScores('cab-20-19', 'stack');
        log('machine boards', top1.length, top2.length);
        expect(top1.some((r) => r.score === sc) && !top2.some((r) => r.score === sc), 'scores leaked between machines');
        if (h === 'funscores') {
          expect(T.interact('arcade', 'Bean Maze'), 'no Bean Maze');
          waitFor(() => SC.arcade.isOpen(), 40); await tick();
          log('maze title', SC.arcade.current().id, boardText());
          T.render();
          expect(/No scores yet/.test(board().textContent), 'maze machine should be empty');
        }
      }
      if (h === 'funmixer' || h === 'funwinter') {
        const S = SC.fun.sounds, btn = document.getElementById('snd'), st = () => SC.store.get('studycafe.v5.sounds', null);
        // the first time, the old rain on/off choice carries over
        SC.store.setRaw('studycafe.v2.pref', JSON.stringify({ pomo: false, rain: false })); SC.store.set('studycafe.v5.sounds', null); S._load();
        log('migrated', S.get().rain.on, 'btn', btn.className, btn.title, btn.getAttribute('aria-expanded'));
        expect(S.get().rain.on === false && btn.classList.contains('off'), 'old rain pref ignored');
        btn.click();
        const p = S.panel, r = p && p.getBoundingClientRect();
        log('panel', !!p && !p.hidden, p && [...p.querySelectorAll('.snd-name')].map((e) => e.textContent).join(','), 'box', r && [Math.round(r.left), Math.round(r.top), Math.round(r.right), Math.round(r.bottom)], 'vw', innerWidth, innerHeight);
        expect(p && !p.hidden && r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight, 'mixer not on screen');
        const rows = [...p.querySelectorAll('.snd-row')], cb = (k) => rows[k].querySelector('input[type=checkbox]'), rg = (k) => rows[k].querySelector('input[type=range]');
        cb(1).click();                                     // fireplace on
        rg(2).value = '30'; rg(2).dispatchEvent(new Event('input', { bubbles: true })); rg(2).dispatchEvent(new Event('change', { bubbles: true }));   // chatter at 30 turns it on
        cb(0).click();                                     // rain back on
        log('after', JSON.stringify(S.get()), 'amb', JSON.stringify(SC.ambience.channels()), 'saved', JSON.stringify(st()), 'btn off', btn.classList.contains('off'));
        expect(S.get().fire.on && S.get().chatter.on && S.get().chatter.vol === 0.3 && S.get().rain.on, 'mixer clicks did not stick');
        expect(SC.ambience.channels().fire.on && SC.ambience.channels().chatter.vol === 0.3, 'ambience not told');
        expect(st() && st().fire.on === true && st().chatter.vol === 0.3, 'not saved');
        T.render();
        if (h === 'funmixer') {
          window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
          log('escape closes', p.hidden, 'expanded', btn.getAttribute('aria-expanded'));
          expect(p.hidden, 'Escape did not close the mixer');
          SC.store.setRaw('studycafe.v2.pref', JSON.stringify({ pomo: false, rain: true })); S._load();   // saved choices win over the old pref now
          log('reload', JSON.stringify(S.get()));
          expect(S.get().fire.on && S.get().chatter.vol === 0.3, 'saved sounds not loaded');
          btn.click(); T.render();                         // leave it open for the screenshot
        } else {
          SC.ambience.start();                             // as after a click: the audio graph exists
          if (SC.world && SC.world.setSeason) SC.world.setSeason('winter'); else try { SC.world.season = 'winter'; } catch (e) { /* */ }
          document.dispatchEvent(new CustomEvent('cafe:season', { detail: { season: 'winter' } }));
          const nm = () => p.querySelector('.snd-name').textContent;
          log('winter', SC.ambience.season, nm(), JSON.stringify(SC.ambience.state()));
          expect(SC.ambience.season === 'winter' && nm() === 'Winter wind' && SC.ambience.state().wind, 'no winter wind');
          if (SC.world && SC.world.setSeason) SC.world.setSeason('none'); else try { SC.world.season = 'none'; } catch (e) { /* */ }
          document.dispatchEvent(new CustomEvent('cafe:season', { detail: { season: 'none' } }));
          log('none', SC.ambience.season, nm());
          expect(SC.ambience.season === 'none' && nm() === 'Rain', 'rain did not come back');
        }
      }
      if (/^funpower/.test(h)) {
        const P = SC.fun.power, st = () => P.state();
        const realNow = Date.now.bind(Date); let skew = 0; Date.now = () => realNow() + skew;   // lets a test move the wall clock
        const cafeSeat = () => A.seats().find((s) => s.study && s.table && A.zoneId(s) === 'cafe' && !A.seatUser(s, me()));
        const sitCafe = () => { const s = cafeSeat(); A.goSeat(me(), s); return waitFor(() => me().pose === 'sit', 40); };
        log('before', JSON.stringify(st()), 'powerOut', SC.fun.powerOut);
        expect(!SC.fun.powerOut, 'power out at the start');
        if (h === 'funpower' || h === 'funpowerfix') {
          // the secret: click the fuse box on the lobby wall, walk there, pull the lever
          const bx = P.fuseBox(), cx = (bx[0] + bx[2]) / 2, cy = (bx[1] + bx[3]) / 2, [fx, fy] = SC.unIso(cx, cy);
          T.walkTo(13, 22); waitFor(() => !me().path.length, 40);
          const hit = T.hit(fx, fy, 0);
          log('fuse hit', hit && hit.type, 'at', fx.toFixed(2), fy.toFixed(2));
          expect(hit && hit.type === 'mod', 'fuse box not clickable');
          if (hit) hit.act();
          waitFor(() => SC.fun.powerOut, 30);
          log('cut', SC.fun.powerOut, 'me at', me().x.toFixed(1), me().y.toFixed(1), 'pres pc', T.presence().cafe.pc, JSON.stringify(st()));
          expect(SC.fun.powerOut && T.presence().cafe.pc > 0, 'lever did not cut the power');
          T.skip(1.5); log('dark', st().dark.toFixed(2), 'lever', st().lever.toFixed(2), 'candles', st().candles);
          expect(st().dark === 1 && st().lever < 0.05 && st().candles >= 8, 'not dark, lever up, or too few candles');
        }
        if (h === 'funpower') { sitCafe(); T.setZoom(2); T.skip(2); }
        if (h === 'funpower4') { sitCafe(); P.cut(); T.setZoom(4); T.skip(2); log('cut4', SC.fun.powerOut, st().dark); expect(SC.fun.powerOut, 'no cut'); }
        if (h === 'funpowerpeer') {
          const t0 = Date.now() - 5000;
          T.peer('peer-pc', pres({ n: 'Mira', x: 14.5, y: 6.5, pc: t0 }));
          T.peer('peer-pc', pres({ n: 'Mira', x: 14.5, y: 6.5, pc: t0 })); T.skip(1);
          log('peer cut', SC.fun.powerOut, 'start', st().start === t0, 'my pc', T.presence().cafe.pc === t0);
          expect(SC.fun.powerOut && T.presence().cafe.pc === t0, 'peer pc ignored');
          T.peer('peer-bad', pres({ n: 'Bad', x: 15.5, y: 6.5, pc: Date.now() + 3600e3, pf: 'x' })); T.skip(0.5);
          expect(st().start === t0, 'a far-future pc was accepted');
          T.peer('peer-pc', pres({ n: 'Mira', x: 14.5, y: 6.5, pf: Date.now() })); T.skip(1);
          log('lights wait a moment (no strobing)', SC.fun.powerOut); expect(SC.fun.powerOut, 'flipped back too fast');
          T.skip(6);
          log('peer fix', SC.fun.powerOut, 'dark', st().dark, 'toast', (document.getElementById('toast') || {}).textContent || '');
          expect(!SC.fun.powerOut && st().dark === 0, 'peer pf ignored');
        }
        if (h === 'funpowerfix') {
          T.skip(5); P.flip(); T.skip(0.5); log('too soon', SC.fun.powerOut);
          expect(SC.fun.powerOut, 'lever cooldown missing');
          SC.arcade.open('maze', { machine: 'cab-test' }); SC.arcade._test.press(' '); SC.arcade._test.step(1 / 60, 3);
          log('arcade in the dark', SC.arcade.current().state);
          expect(SC.arcade.current().state === 'title', 'arcade ran without power');
          SC.arcade.close();
          T.skip(10); P.flip(); T.skip(0.2);
          log('fixed', SC.fun.powerOut, 'pf', T.presence().cafe.pf > 0, 'pc', T.presence().cafe.pc);
          expect(!SC.fun.powerOut && T.presence().cafe.pf > 0 && T.presence().cafe.pc == null, 'fix not shared');
          T.skip(1.5); expect(st().dark === 0 && st().lever > 0.95, 'still dark after the fix');
          // left alone, the power comes back by itself after about four minutes
          P.cut(); T.skip(6); expect(SC.fun.powerOut, 'second cut');
          skew += 4 * 60 * 1000 + 2000; T.skip(0.3);
          log('auto back', SC.fun.powerOut, 'dark during flicker', st().dark.toFixed(2));
          T.skip(1.5); log('after flicker', st().dark);
          expect(!SC.fun.powerOut && st().dark === 0, 'power did not come back by itself');
        }
        if (h === 'funpowersched') {
          // find the next scheduled cut and jump the clock into it: every screen computes the same one
          let t = Math.floor(realNow() / 60000) * 60000, at = 0;
          for (let k = 0; k < 60 * 24 * 3 && !at; k++, t += 60000) at = P.schedAt(t);
          log('next scheduled cut', new Date(at).toISOString(), 'in', Math.round((at - realNow()) / 60000), 'min');
          expect(at > 0, 'no scheduled cut in three days');
          let n = 0; for (let k = 0, tt = Math.floor(realNow() / 1800000) * 1800000; k < 48 * 30; k++, tt += 1800000) { for (let m = 0; m < 30; m += 2) if (P.schedAt(tt + m * 60000)) { n++; break; } }
          log('half hours with a cut over 30 days', n, 'of', 48 * 30);
          expect(n > 48 * 30 * 0.15 && n < 48 * 30 * 0.35, 'schedule rate is off');
          skew = at + 60000 - realNow(); T.skip(1.2);
          log('sched out', SC.fun.powerOut, 'pc', T.presence().cafe.pc === at, JSON.stringify(st()));
          expect(SC.fun.powerOut && T.presence().cafe.pc === at, 'scheduled cut did not happen');
          P.fix(); T.skip(1.5); expect(!SC.fun.powerOut, 'scheduled cut could not be fixed');
          skew = at + 4 * 60000 + 5000 - realNow(); T.skip(0.5); expect(!SC.fun.powerOut, 'cut came back');
          log('sched fixed', SC.fun.powerOut);
        }
        T.render();
      }
      T.render(); T.render();
      log(fails ? 'fun-failed ' + fails : 'fun-ok ' + h);
    } catch (e) { console.error('DRIVE fail ' + (e && e.stack || e)); }
  })();
})();
