/* FUN scenarios (round 5): arcade high score boards, the sound mixer, the power cut.
   Run one with test/tools/drive.sh <name> /tmp/out.png; each logs DRIVE lines and ends with "DRIVE fun-ok <name>". */
(function () {
  'use strict';
  const NAMES = ['funscores', 'funguest', 'funsigned', 'funmixer', 'funwinter', 'funpower', 'funpower4', 'funpowerpeer', 'funpowerfix', 'funpowersched'];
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
  const classRows = (m, g) => [['5a1b2c', 'Mira', 260], ['6b2c3d', 'Theo', 140], ['7c3d4e', 'Jun', 30]].map(([uid, name, score], k) => ({ uid, name, score, at: 1000 + k, m, g }));

  (async () => {
    try {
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
          try { SC.world.season = 'winter'; } catch (e) { /* */ }
          document.dispatchEvent(new CustomEvent('cafe:season', { detail: { season: 'winter' } }));
          const nm = () => p.querySelector('.snd-name').textContent;
          log('winter', SC.ambience.season, nm(), JSON.stringify(SC.ambience.state()));
          expect(SC.ambience.season === 'winter' && nm() === 'Winter wind' && SC.ambience.state().wind, 'no winter wind');
          try { SC.world.season = 'none'; } catch (e) { /* */ }
          document.dispatchEvent(new CustomEvent('cafe:season', { detail: { season: 'none' } }));
          log('none', SC.ambience.season, nm());
          expect(SC.ambience.season === 'none' && nm() === 'Rain', 'rain did not come back');
        }
      }
      T.render(); T.render();
      log(fails ? 'fun-failed ' + fails : 'fun-ok ' + h);
    } catch (e) { console.error('DRIVE fail ' + (e && e.stack || e)); }
  })();
})();
