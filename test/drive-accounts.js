/* Scenarios for accounts in guest mode (test/main-real.html has no Supabase, so SC.net is undefined):
   #acct-guest     no login screen, guest store on plain localStorage keys, no 'u' in presence, no top bar chip
   #acct-cloud     SC.cloud falls back to this device (scores) or [] (sleepers, weekly) and never throws
   #acct-sleepers  sleeper entities from a mocked SC.cloud.sleepers: beds, decor, limits, online / ghost rules
   #acct-u         presence 'u' from peers is validated into e.uid; a ghost keeps it
   #acct-board     the class's weekly rows join the Rank tab's board (away), people here are not repeated
   #acct-wb        saved whiteboard strokes: shown, replaced by live copies, kept through a newcomer's catch-up,
                   cleared by a wipe
   run: test/tools/regress.sh acct-guest acct-cloud acct-sleepers acct-u acct-board acct-wb */
(function () {
  'use strict';
  const NAMES = ['acct-guest', 'acct-cloud', 'acct-sleepers', 'acct-u', 'acct-board', 'acct-wb'];
  const name = location.hash.slice(1);
  if (NAMES.indexOf(name) < 0) return;
  const T = SC.main._test, A = SC.main.api;
  const log = (...a) => console.log('DRIVE ' + a.map((x) => typeof x === 'string' ? x : JSON.stringify(x)).join(' '));
  let bad = 0;
  const check = (c, label, extra) => { if (c) log('pass ' + label); else { bad++; log('fail ' + label + (extra !== undefined ? ' ' + JSON.stringify(extra).slice(0, 200) : '')); } };
  const ent = (id) => A.ents.get(id);
  const run = {
    async 'acct-guest'() {
      if (!T.me) T.enter('Gia');
      check(!SC.net && !document.getElementById('acct'), 'no Supabase: no login screen');
      check(SC.store.isReady === true && SC.store.mode === 'guest', 'guest store, ready');
      check(!document.getElementById('acctChip'), 'no account chip in the top bar');
      check(!('u' in T.presence().cafe), 'no u in presence');
      check(SC.cloud.online === false && SC.cloud.user === null, 'SC.cloud offline, no user');
      let heard = '';
      SC.store.onChange((k) => { heard = k; });
      SC.store.set('studycafe.v5.drive', { a: 1 });
      check(localStorage.getItem('studycafe.v5.drive') === '{"a":1}' && SC.store.get('studycafe.v5.drive', null).a === 1 && heard === 'studycafe.v5.drive', 'store writes plain localStorage keys');
      SC.store.remove('studycafe.v5.drive');
      check(localStorage.getItem('studycafe.v5.drive') === null && SC.store.get('studycafe.v5.drive', 'x') === 'x', 'store remove');
      A.addBeans(4);
      check(JSON.parse(localStorage.getItem('studycafe.v3.beans')).b === A.beans, 'beans saved as before');
      const g = SC.store.guestData();
      check(g['studycafe.v2.char'] && !('studycafe.v5.session' in g), 'guestData: progress only');
      check(SC.store.syncState() === null && SC.store.flushBeacon() === false, 'no account: nothing to sync');
    },
    async 'acct-cloud'() {
      if (!T.me) T.enter('Cal');
      const m = 'drive-cab-' + Math.random().toString(36).slice(2, 6);
      const a = await SC.cloud.submitScore(m, 'snake', 40, 'Cal');
      const b = await SC.cloud.submitScore(m, 'snake', 90, 'Cal');
      const top = await SC.cloud.topScores(m, 'snake');
      check(a.rank === 1 && b.rank === 1 && b.best === 90, 'submitScore ranks locally', [a, b]);
      check(top.length === 2 && top[0].score === 90 && top[0].mine === true && typeof top[0].at === 'number' && top[0].name === 'Cal', 'topScores local, best first', top);
      check((await SC.cloud.topScores(m, 'other')).length === 0, 'other game: empty');
      check(Array.isArray(await SC.cloud.sleepers()) && (await SC.cloud.sleepers()).length === 0, 'sleepers() = []');
      check(Array.isArray(await SC.cloud.weekly()) && (await SC.cloud.weekly()).length === 0, 'weekly() = []');
      check((await SC.cloud.boardLoad('main:board')) === null, 'boardLoad: null');
      const r = await SC.cloud._rpc('cafe_me', {});
      check(r && r.ok === false && r.error === 'offline', 'rpc without Supabase: offline answer');
    },
    async 'acct-sleepers'() {
      if (!T.me) T.enter('Sol');
      const beds = A.beds(); const free = beds.filter((b) => !A.bedUser(b, null));
      const mk = (i, bed) => ({ uid: 'a0000000' + String(i).padStart(2, '0'), name: 'Sleepy' + i, look: {}, bed, decor: { bed, blanket: 'mint', poster: 'moon' }, since: Date.now() - i * 1000 });
      // a classmate who is online right now must not also appear asleep
      T.peer('peer-on', { cafe: { v: 2, n: 'Ona', l: {}, x: 6.5, y: 7.5, s: 'idle', u: 'a000000001' } });
      const list = [mk(1, free[0] && free[0].id), mk(2, free[1] && free[1].id), mk(3, 'no-such-bed')];
      for (let i = 4; i < 4 + beds.length; i++) list.push(mk(i, null));
      SC.cloud.sleepers = async () => list;
      await SC.account.refreshSleepers();
      const sl = [...A.ents.values()].filter((e) => e.sleeper);
      check(!ent('sleeper-a000000001'), 'online player is not a sleeper');
      const s2 = ent('sleeper-a000000002');
      check(s2 && s2.kind === 'ghost' && s2.uid === 'a000000002' && s2.pose === 'sleep' && s2.bed && s2.bed.id === list[1].bed && s2.bedDecor.blanket === 'mint', 'sleeper in their own bed with decor', s2 && { pose: s2.pose, bed: s2.bed && s2.bed.id });
      const s3 = ent('sleeper-a000000003');
      check(s3 && s3.pose === 'sleep' && s3.bed, 'unknown bed: a free one');
      check(sl.length > 0 && sl.every((e) => e.pose === 'sleep' && e.bed) && new Set(sl.map((e) => e.bed.id)).size === sl.length, 'one sleeper per bed', sl.length);
      check(beds.every((b) => !!A.bedUser(b, null)) && sl.length < list.length - 1, 'only as many as there are free beds', [sl.length, list.length]);
      check(!sl.some((e) => +e.uid.slice(-2) > sl.length + 2), 'most recent first');
      // they come online: the sleeper goes; they leave: their ghost has the uid and no sleeper comes back
      T.peer('peer-two', { cafe: { v: 2, n: 'Sleepy2', l: {}, x: 6.5, y: 7.5, s: 'idle', u: 'a000000002' } });
      check(!ent('sleeper-a000000002') && ent('peer-two').uid === 'a000000002', 'online again: sleeper removed');
      T.peerLeave('peer-two');
      await SC.account.refreshSleepers();
      check(ent('ghost-peer-two') && ent('ghost-peer-two').uid === 'a000000002' && !ent('sleeper-a000000002'), 'ghost keeps uid, no duplicate sleeper');
      SC.cloud.sleepers = async () => [];
      await SC.account.refreshSleepers();
      check(![...A.ents.values()].some((e) => e.sleeper), 'gone from the list: sleepers removed');
      T.skip(2); T.render();
    },
    async 'acct-u'() {
      if (!T.me) T.enter('Uma');
      T.peer('peer-a', { cafe: { v: 2, n: 'Ann', l: {}, x: 6.5, y: 7.5, s: 'idle', u: '0123456789' } });
      T.peer('peer-b', { cafe: { v: 2, n: 'Bo', l: {}, x: 7.5, y: 7.5, s: 'idle', u: '<script>x' } });
      T.peer('peer-c', { cafe: { v: 2, n: 'Cid', l: {}, x: 8.5, y: 7.5, s: 'idle', u: 12345 } });
      check(ent('peer-a').uid === '0123456789', 'valid u -> e.uid');
      check(!ent('peer-b').uid && !ent('peer-c').uid, 'invalid u ignored');
      T.peer('peer-a', { cafe: { v: 2, n: 'Ann', l: {}, x: 6.5, y: 7.5, s: 'idle' } });
      check(!ent('peer-a').uid, 'u dropped -> e.uid cleared');
      T.peer('peer-a', { cafe: { v: 2, n: 'Ann', l: {}, x: 6.5, y: 7.5, s: 'idle', u: '0123456789' } });
      T.peerLeave('peer-a');
      check(ent('ghost-peer-a') && ent('ghost-peer-a').uid === '0123456789', 'peerLeft: ghost.uid');
      check(T.presence().cafe.u === undefined, 'guest sends no u');
    },
    async 'acct-board'() {
      if (!T.me) T.enter('Bea');
      T.peer('peer-h', { cafe: { v: 2, n: 'Hal', l: {}, x: 6.5, y: 7.5, s: 'idle', u: 'b000000001', wk: 5000, wid: A.weekId, fm: 5000 } });
      SC.account._useWeek([
        { uid: 'b000000001', name: 'Hal', minutes: 30, fm: 30, rank: 0 },
        { uid: 'b000000002', name: 'Far Away', minutes: 9000, fm: 9000, rank: 3 },
      ]);
      T.skip(1.5); T.render();
      const items = [...document.querySelectorAll('#board li')].map((li) => ({ t: li.querySelector('b').textContent, away: li.classList.contains('away') }));
      check(items.length && items[0].t === 'Far Away' && items[0].away, 'class row on top, marked away', items);
      check(items.filter((x) => x.t === 'Hal').length === 1 && !items.find((x) => x.t === 'Hal').away, 'someone here is listed once, with their live minutes', items);
      check(document.querySelector('#boardH small').textContent.indexOf('class') >= 0, 'heading mentions the class');
      SC.account._useWeek([]);
      T.skip(1.5);
      check(![...document.querySelectorAll('#board li')].some((li) => li.classList.contains('away')), 'no class rows: board as before');
    },
    async 'acct-wb'() {
      if (!T.me) T.enter('Wes');
      const wb = A.wb, enc = (p) => A.wbEncode(p);
      const p1 = [[2, 2], [10, 10]], p2 = [[40, 20], [50, 30]], p3 = [[60, 40], [70, 45]];
      SC.account._wbApply({ epoch: 4, strokes: [
        { id: 11, uid: 'c000000001', name: 'Ada', cs: 4, t: 100, enc: enc(p1) },
        { id: 12, uid: 'c000000001', name: 'Ada', cs: 2, t: 101, enc: enc(p2) },
        { id: 13, uid: 'c000000002', name: 'Ben', cs: 0, t: 102, enc: enc(p3) },
      ] });
      const sz = (k) => (wb.others.get(k) ? wb.others.get(k).s.size : 0);
      check(sz('saved:c000000001') === 2 && sz('saved:c000000002') === 1, 'saved strokes on the board');
      // Ada is here and sends one of them live: drawn once
      T.peer('peer-ada', { cafe: { v: 2, n: 'Ada', l: {}, x: 6.5, y: 7.5, s: 'idle', u: 'c000000001', wb: [0, 0, 5, [[5, 4, 100, enc(p1)]]] } });
      check(sz('saved:c000000001') === 1 && sz('peer-ada') === 1, 'live copy replaces the saved one');
      // a newcomer catching up with the room's board (epoch 2, not a wipe) keeps the saved strokes
      T.peer('peer-new', { cafe: { v: 2, n: 'Nia', l: {}, x: 7.5, y: 7.5, s: 'idle', wb: [2, 0, 1, []] } });
      T.step(1 / 30, 2);
      check(wb.e === 2 && sz('saved:c000000001') === 1 && sz('saved:c000000002') === 1, 'catch-up epoch keeps saved strokes', { e: wb.e });
      // a seen classmate wipes the board: saved strokes go and stay gone
      T.peer('peer-new', { cafe: { v: 2, n: 'Nia', l: {}, x: 7.5, y: 7.5, s: 'idle', wb: [3, 0, 1, []] } });
      T.step(1 / 30, 2);
      check(wb.e === 3 && sz('saved:c000000001') === 0 && sz('saved:c000000002') === 0 && SC.account._wb.saved.size === 0, 'wipe clears saved strokes');
      // guests save nothing
      T.wbAdd([[1, 1], [5, 5]], 1, 1);
      check(SC.account._wb.q.length === 0, 'guest strokes are not queued for saving');
      T.wbTick(); T.render();
    },
  };
  Promise.resolve().then(() => run[name]()).then(() => log(bad ? 'fail ' + bad + ' check(s)' : 'ok ' + name), (e) => log('fail ' + (e && e.stack || e)));
})();
