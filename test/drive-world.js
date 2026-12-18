/* WORLD scenarios (round 5): the secret attic, the library whiteboard, decorated dorm beds.
   Run one with test/tools/drive.sh <name> /tmp/out.png; each logs DRIVE lines and ends with "DRIVE world-ok <name>". */
(function () {
  'use strict';
  const NAMES = ['attic', 'attic4', 'atticsit', 'atticoff', 'atticpeer', 'secret', 'secretshut', 'wbcorner', 'mybed', 'mybedoff', 'mybedpeer'];
  const h = (location.hash || '').slice(1);
  if (NAMES.indexOf(h) < 0) return;
  const T = SC.main._test, A = SC.main.api;
  const log = (...a) => console.log('DRIVE ' + a.map((x) => typeof x === 'string' ? x : JSON.stringify(x)).join(' '));
  const me = () => A.me;
  const waitFor = (cond, max) => { let t = 0; while (!cond() && t < (max || 60)) { T.skip(0.25); t += 0.25; } return cond(); };
  const fail = (m) => console.error('DRIVE fail ' + m);
  const expect = (ok, m) => { if (!ok) fail(m); return ok; };
  const P = () => SC.world.portals[0];
  const upstairs = () => { SC.house.discover(); SC.house.goUp(); return waitFor(() => A.viewFloor() === 1 && !me().path.length, 60); };
  const atticSeat = () => A.seats().find((s) => A.zoneId(s) === 'attic' && s.study && s.table && !A.seatUser(s, me()));
  const pres = (o) => ({ cafe: Object.assign({ v: 2, n: 'Lena', l: { body: 'f', hair: 'bob', topC: '#2f6a67' }, x: 6.5, y: 7.5, s: 'idle', seat: null, bed: null, d: 0, mode: 'chill' }, o), g: null });
  try {
    if (h === 'attic' || h === 'attic4' || h === 'atticsit') {
      // find the secret: the first click on the bookcase pulls the book and opens the way up
      log('known before', SC.house.known, 'stored', SC.store.get('studycafe.v5.attic', null));
      expect(T.interact('secret'), 'no secret bookcase');
      waitFor(() => SC.house.known, 40);
      log('found', SC.house.known, 'stored', !!(SC.store.get('studycafe.v5.attic', null) || {}).found, 'at', me().x.toFixed(1), me().y.toFixed(1));
      expect(waitFor(() => A.viewFloor() === 1, 40), 'did not reach the attic');
      waitFor(() => !me().path.length, 20);
      const z = A.zoneAt(me().x, me().y);
      log('upstairs floor', A.viewFloor(), 'zone', z.name, 'quiet', z.quiet, 'at', me().x.toFixed(1), me().y.toFixed(1));
      expect(z.name === 'The Attic', 'zone name');
      // nobody from downstairs is drawn or clickable up here; bots and cats stay downstairs
      const below = [...A.ents.values()].filter((e) => e !== me() && A.floorOf(e) === 0).length;
      const bot = [...A.ents.values()].find((e) => e.kind === 'bot');
      log('downstairs people', below, 'bot clickable from attic', !!(bot && T.hit(bot.x, bot.y, 20) && T.hit(bot.x, bot.y, 20).type === 'person'));
      if (h !== 'attic') {
        const s = atticSeat(); expect(s && T.sit(s), 'no attic seat');
        waitFor(() => me().pose === 'sit', 30);
        log('sat', me().seat && me().seat.id, 'study', me().seat && me().seat.study, 'table', !!(me().seat && me().seat.table));
        T.skip(2);
      }
      if (h === 'attic4') T.setZoom(4);
      T.skip(1); T.render();
    } else if (h === 'secret') {
      // downstairs view of the open bookcase (someone who knows the secret), then going back down the stairs
      upstairs();
      log('up', A.viewFloor());
      expect(T.interact('stairs'), 'no stairs');
      waitFor(() => A.viewFloor() === 0, 30);
      waitFor(() => !me().path.length, 20);
      log('down floor', A.viewFloor(), 'zone', A.zoneAt(me().x, me().y).id, 'at', me().x.toFixed(1), me().y.toFixed(1));
      expect(A.viewFloor() === 0 && A.zoneAt(me().x, me().y).id === 'library', 'stairs down');
      T.setZoom(4); T.skip(0.5); T.render();
    } else if (h === 'secretshut') {
      // someone who doesn't know the secret: a bookcase like the others, one book sticking out
      T.walkTo(1, 5); waitFor(() => !me().path.length, 40);
      log('known', SC.house.known, 'at', me().x.toFixed(1), me().y.toFixed(1));
      T.setZoom(4); T.skip(0.5); T.render();
    } else if (h === 'atticoff') {
      upstairs(); const s = atticSeat(); T.sit(s); waitFor(() => me().pose === 'sit', 30);
      log('sitting upstairs', me().seat.id, A.viewFloor());
      T.logOff();
      let hopped = false; waitFor(() => { if (A.viewFloor() === 0) hopped = true; return me().pose === 'sleep'; }, 90);
      log('asleep', me().pose === 'sleep', 'bed', me().bed && me().bed.id, 'zone', A.zoneAt(me().x, me().y).id, 'floor', A.viewFloor(), 'came down', hopped);
      expect(me().pose === 'sleep' && A.zoneAt(me().x, me().y).id === 'dorm', 'log off from the attic');
      T.wake(); T.render();
    } else if (h === 'atticpeer') {
      // a classmate in the attic is hidden downstairs (not drawn, no name tag, not clickable) and visible upstairs
      const at = P().b, x = at[0] + 0.5, y = at[1] + 1.5;
      T.peer('peer-up', pres({ n: 'Uma', x, y }));
      const u = A.ents.get('peer-up');
      const hitDown = T.hit(x, y, 20);
      log('peer floor', A.floorOf(u), 'my floor', A.viewFloor(), 'hit downstairs', hitDown && hitDown.type);
      expect(!hitDown || hitDown.type !== 'person', 'peer upstairs clickable from downstairs');
      upstairs();
      const hitUp = T.hit(x, y, 20);
      log('my floor', A.viewFloor(), 'hit upstairs', hitUp && hitUp.type, hitUp && hitUp.ent && hitUp.ent.name);
      expect(hitUp && hitUp.type === 'person', 'peer not clickable upstairs');
      // they walk down: their route goes through the stairs (a quick fade, no slide across the map)
      T.peer('peer-up', pres({ n: 'Uma', x: 1.5, y: 3.5 }));
      T.skip(0.1);
      log('peer after move', u.x.toFixed(1), u.y.toFixed(1), 'floor', A.floorOf(u), 'hopT', u.hopT != null);
      T.render();
    } else if (h === 'wbcorner') {
      expect(T.interact('whiteboard'), 'no whiteboard');
      waitFor(() => !document.getElementById('wbPanel').hidden, 40);
      log('board open', !document.getElementById('wbPanel').hidden, 'zone', A.zoneAt(me().x, me().y).id, 'at', me().x.toFixed(1), me().y.toFixed(1));
      expect(A.zoneAt(me().x, me().y).id === 'library', 'whiteboard not in the library');
      T.render();
    } else if (h === 'mybed') {
      // walk into the dorm, open "Decorate my bed", claim the bed, pick a blanket and a poster
      T.walkTo(33, 10); waitFor(() => !me().path.length, 40); T.skip(1);
      const btn = document.querySelector('.bedbtn');
      log('in dorm', A.zoneAt(me().x, me().y).id, 'button shown', !!btn && !btn.hidden);
      expect(btn && !btn.hidden, 'no Decorate my bed button in the dorm');
      btn.click();
      const panel = SC.house.bed.panel;
      log('panel open', !panel.hidden, 'title', panel.querySelector('h2').textContent, 'bed', SC.house.bed.draft && SC.house.bed.draft.bed);
      panel.querySelector('.bedp-sw .sw[data-id="teal"]').click(); panel.querySelector('.bedp-po .po[data-id="cat"]').click();
      panel.querySelector('.bedp-act .pri').click();
      const saved = SC.store.get('studycafe.v5.bed', null);
      log('saved', saved, 'presence bd', T.presence().cafe.bd, 'me.bedDecor', me().bedDecor && me().bedDecor.poster);
      expect(saved && saved.blanket === 'teal' && saved.poster === 'cat' && Array.isArray(T.presence().cafe.bd), 'bed not saved');
      // clicking my own bed opens the panel instead of a nap
      const b = A.bedById(saved.bed); panel.querySelector('.x').click();
      const hb = T.hit(b.i + 0.5, b.j + 0.5, 14);
      log('click own bed ->', hb && hb.type);
      if (hb && hb.type === 'mod') hb.act();
      log('panel again', !panel.hidden, panel.querySelector('h2').textContent);
      SC.house.bed.choose('poster', 'cheer');
      T.setZoom(3); T.skip(0.5); T.render();
    } else if (h === 'mybedoff') {
      // my bed is far from the attic; logging off up there still walks me down to my own bed
      const b = A.beds()[A.beds().length - 1];
      SC.store.set('studycafe.v5.bed', { bed: b.id, blanket: 'lilac', poster: 'planet' }); T.skip(0.2);
      log('mine', SC.house.bed.mine);
      upstairs(); log('up', A.viewFloor());
      T.logOff(); waitFor(() => me().pose === 'sleep', 90);
      log('asleep', me().pose === 'sleep', 'in', me().bed && me().bed.id, 'mine', b.id);
      expect(me().bed === b, 'did not sleep in my own bed');
      T.render();
    } else if (h === 'mybedpeer') {
      // a classmate's claimed bed is theirs: it shows their blanket, I can't claim it, my log-off skips it
      const theirs = A.beds()[0];
      T.peer('peer-bd', pres({ n: 'Rafi', x: 33.5, y: 10.5, bd: [theirs.id, 'honey', 'peaks'] }));
      T.peer('peer-bad', pres({ n: 'Bo', x: 34.5, y: 10.5, bd: ['bed-999', '<b>', 'x'.repeat(500)] }));
      const r = A.ents.get('peer-bd'), bad = A.ents.get('peer-bad');
      log('their decor', r.bedDecor, 'bad decor', bad.bedDecor);
      expect(r.bedDecor && r.bedDecor.bed === theirs.id && bad.bedDecor === null, 'peer bd validation');
      SC.house.bed.open(theirs);
      log('open theirs ->', SC.house.bed.panel.hidden ? 'refused' : 'opened');
      expect(SC.house.bed.panel.hidden, 'opened a bed someone else claimed');
      const pick = SC.mods.get('house').pickBed(me());
      log('my log-off bed', pick && pick.id, 'not theirs', pick !== theirs);
      expect(pick && pick !== theirs, 'pickBed chose a claimed bed');
      T.walkTo(30, 3); waitFor(() => !me().path.length, 40); T.setZoom(3); T.skip(0.5); T.render();
    }
    log('world-ok', h);
  } catch (e) { fail((e && e.stack) || e); }
})();
