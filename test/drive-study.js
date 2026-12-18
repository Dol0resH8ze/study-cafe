/* STUDY scenarios (round 5): to-dos and the cheer, the daily goal, the shared table timer, the Study tab.
   Run one with test/tools/drive.sh <name> /tmp/out.png (phones: test/tools/mdrive.sh <name> out.png 390 844);
   each logs DRIVE lines and ends with "DRIVE study-ok <name>". */
(function () {
  'use strict';
  const NAMES = ['studytodo', 'studypeer', 'studygoal', 'studytable', 'studyjoin', 'studytab', 'studywinter', 'studytree', 'studysky', 'studysaved', 'studygarland'];
  const h = (location.hash || '').slice(1);
  if (NAMES.indexOf(h) < 0) return;
  const T = SC.main._test, A = SC.main.api, S = SC.study;
  const log = (...a) => console.log('DRIVE ' + a.map((x) => typeof x === 'string' ? x : JSON.stringify(x)).join(' '));
  const me = () => A.me;
  const $ = (id) => document.getElementById(id);
  const waitFor = (cond, max) => { let t = 0; while (!cond() && t < (max || 60)) { T.skip(0.25); t += 0.25; } return cond(); };
  const fail = (m) => console.error('DRIVE fail ' + m);
  const expect = (ok, m) => { if (!ok) fail(m); return ok; };
  const later = (sec) => { S._clk.skew += sec * 1000; T.skip(0.5); };      // jump the study clock, then step
  const pres = (o) => ({ cafe: Object.assign({ v: 2, n: 'Lena', l: { body: 'f', hair: 'bob', topC: '#2f6a67' }, x: 6.5, y: 7.5, s: 'idle', seat: null, bed: null, d: 0, mode: 'f' }, o), g: null });
  // a free cafe table with two chairs
  const cafeTable = () => [...S.tables().values()].find((t) => t.seats.length === 2 && A.zoneId(t.seats[0]) === 'cafe' && t.seats.every((s) => !A.seatUser(s, null)));
  const sitAt = (s) => { T.sit(s); return waitFor(() => me().pose === 'sit' && me().seat === s, 40); };
  try {
    if (h === 'studysaved') {                 // winter saved last time: it is back after a reload, and listeners hear about it
      if (!sessionStorage.getItem('stSaved')) { sessionStorage.setItem('stSaved', '1'); SC.store.set('studycafe.v5.season', 'winter'); location.reload(); return; }
      const ev = []; document.addEventListener('cafe:season', (e) => ev.push(e.detail.season));
      setTimeout(() => {
        log('after reload', SC.world.season, 'event', ev, 'button', $('winterBtn').getAttribute('aria-pressed'));
        expect(SC.world.season === 'winter' && $('winterBtn').getAttribute('aria-pressed') === 'true', 'saved winter');
        SC.world.setSeason('none'); sessionStorage.removeItem('stSaved'); log('study-ok', h);
      }, 0);
      return;
    }
    localStorage.removeItem('studycafe.v5.todo'); localStorage.removeItem('studycafe.v5.goal');
    if (h === 'studytodo' || h === 'studytab') {
      T.setTab('rank'); window.dispatchEvent(new KeyboardEvent('keydown', { key: 't' }));
      log('tab on', $('studyCard').classList.contains('on'), 'visible', $('studyCard').offsetHeight > 0, 'rank hidden', $('rankCard').offsetHeight === 0);
      const add = (t) => { $('stIn').value = t; $('stAdd').requestSubmit(); };
      add('Read chapter 4 of biology'); add('  Finish   the math   worksheet  '); add('Flashcards: 20 Spanish verbs'); add('');
      log('todos', S.todos.map((o) => o.t), 'stored', (SC.store.get('studycafe.v5.todo', []) || []).length);
      expect(S.todos.length === 3 && S.todos[1].t === 'Finish the math worksheet', 'add/clean');
      const chk = (k) => $('stList').children[k].querySelector('.st-chk');
      chk(1).click();
      const c = T.presence().cafe;
      log('ticked', S.todos[1].d > 0, 'cheer', !!me().stCheer && me().stCheer.k, 'td', typeof c.td === 'number', 'no text in presence', JSON.stringify(c).indexOf('math') < 0);
      expect(S.todos[1].d > 0 && me().stCheer && typeof c.td === 'number', 'tick');
      log('label', $('stTodoN').textContent, 'clear shown', !$('stClear').hidden);
      chk(1).click(); log('untick', S.todos[1].d === 0, 'stored', SC.store.get('studycafe.v5.todo', [])[1].d === 0);
      chk(1).click(); chk(0).click();
      T.skip(9); log('td dropped', T.presence().cafe.td === undefined);
      // persist: the saved list comes back after a reload of the module's data
      SC.store.setRaw('studycafe.v5.todo', SC.store.getRaw('studycafe.v5.todo'));
      log('persist', JSON.stringify(SC.store.get('studycafe.v5.todo', []).map((o) => [o.t.slice(0, 6), !!o.d])));
      $('stList').children[2].querySelector('.st-del').click();
      log('deleted', S.todos.length === 2);
      $('stClear').click(); log('cleared', S.todos.length === 0, 'empty note', !$('stEmpty').hidden);
      add('Review notes for the quiz'); add('Email my lab partner'); add('Practice problems 1 to 12');
      $('stList').children[0].querySelector('.st-chk').click();
      if (h === 'studytab') {
        S.setGoal(120);
        const t = cafeTable(); sitAt(t.seats[0]); S.startTimer(25, 5); T.skip(2);
        $('stList').children[1].querySelector('.st-chk').click();
      }
      T.skip(0.6);
      // the t key closes it again (desktop: back to Rank)
      if (h === 'studytodo') { window.dispatchEvent(new KeyboardEvent('keydown', { key: 't' })); log('t again', !$('studyCard').classList.contains('on'), 'rank shown', $('rankCard').offsetHeight > 0); window.dispatchEvent(new KeyboardEvent('keydown', { key: 't' })); }
    } else if (h === 'studypeer') {
      const t = cafeTable(), s = t.seats[1];
      T.peer('peer-l', pres({ s: 'sit', seat: s.id, x: s.i + 0.5, y: s.j + 0.5 }));
      const L = T.ents.get('peer-l');
      log('peer seated', L.pose, L.seat && L.seat.id === s.id, 'cheer on first sight', !!L.stCheer);
      T.peer('peer-l', pres({ s: 'sit', seat: s.id, td: 123456 }));
      log('peer cheer', L.stCheer && L.stCheer.k);
      expect(L.stCheer && L.stCheer.k === 'todo', 'peer td cheer');
      const c0 = L.stCheer.t; T.skip(3); log('cheer over', A.clock - c0 > 2.2);
      T.peer('peer-l', pres({ s: 'sit', seat: s.id, td: 123456 })); log('same td again, no new cheer', L.stCheer.t === c0);
      T.peer('peer-l', pres({ s: 'sit', seat: s.id, gl: 120 }));
      const lines = [...document.querySelectorAll('#log p')].map((p) => p.textContent);
      log('goal line', lines.filter((x) => x.indexOf('study goal') >= 0));
      expect(lines.some((x) => x.indexOf('Lena reached their study goal: 2 hours today!') >= 0), 'goal chat line');
      // hostile input is ignored
      T.peer('peer-l', pres({ s: 'sit', seat: s.id, gl: 120, td: 'x', tt: ['nope', Date.now(), 25, 5] })); log('bad tt', L.stTt);
      T.peer('peer-l', pres({ s: 'sit', seat: s.id, gl: 120, tt: [t.id, Date.now(), 25, 6] })); log('odd preset', L.stTt);
      T.peer('peer-l', pres({ s: 'sit', seat: s.id, gl: 120, tt: [t.id, S.now() - 60e3, 25, 5] }));
      log('peer timer', !!L.stTt, 'sign', S.signs.has(t.id) || (T.skip(0.5), S.signs.has(t.id)));
      T.peer('peer-l', pres({ s: 'sit', seat: s.id, td: 999 }));
      me().x = s.i - 0.5; me().y = s.j + 1.5; T.setZoom(3); T.skip(0.4);
    } else if (h === 'studygoal') {
      const t = cafeTable(); sitAt(t.seats[0]); A.setMode('focus', true);
      {
        S.setGoal(30);
        T.streak.day = new Date().getFullYear() + '-' + String(new Date().getMonth() + 1).padStart(2, '0') + '-' + String(new Date().getDate()).padStart(2, '0');
        T.streak.daySec = 29 * 60 + 50;
        const b0 = T.beans;
        T.skip(3); log('not yet', T.beans === b0 || T.beans - b0 < 5, 'note', $('stGoalNote').textContent);
        T.skip(10);
        const got = T.beans - b0;
        log('reached', S.goal.paid !== '', 'bonus', got, 'gl', T.presence().cafe.gl, 'cheer', me().stCheer && me().stCheer.k);
        expect(S.goal.got === 30 && got >= 5 && got <= 6 && T.presence().cafe.gl === 30, 'goal bonus once');
        S.setGoal(60); T.streak.daySec = 3600; T.skip(2);
        const b1 = T.beans; S.setGoal(30); T.skip(2);
        log('no second bonus', T.beans - b1 <= 1, 'note', $('stGoalNote').textContent);
        expect(T.beans - b1 <= 1, 'paid twice');
        log('stored', JSON.stringify(SC.store.get('studycafe.v5.goal', null)));
        log('lines', [...document.querySelectorAll('#log p')].map((p) => p.textContent).filter((x) => x.indexOf('goal') >= 0));
      }
      T.setTab('study'); S.setGoal(120); T.streak.daySec = 50 * 60; T.skip(1.2);
    } else if (h === 'studytable' || h === 'studyjoin') {
      const t = cafeTable(), [s0, s1] = t.seats;
      log('tables', S.tables().size, 'this', t.id, 'seats', t.seats.length);
      if (h === 'studytable') {
        log('desk alone is not a table', S.tableOf(A.seats().find((s) => s.study && !s.gameTable && A.zoneId(s) === 'library' && s.kind === 'chair' && !S.tableOf(s))) === null);
        sitAt(s0); A.setMode('chill', true); T.setTab('study'); T.skip(1);
        log('start buttons', $('stTimer').querySelectorAll('button[data-tt]').length);
        $('stTimer').querySelector('button[data-tt="25"]').click();
        const mine = S.timer;
        log('started', mine && mine.f, mine && mine.b, 'mode', A.mode, 'presence tt', JSON.stringify(T.presence().cafe.tt), 'chimes', S.chimes);
        expect(mine && A.mode === 'focus' && T.presence().cafe.tt[0] === t.id, 'start');
        // a classmate sits down at the same table having started one a moment earlier: the earlier start wins
        T.peer('peer-l', pres({ s: 'sit', seat: s1.id, tt: [t.id, mine.start - 2000, 25, 5] })); T.skip(0.5);
        log('earliest wins', S.timer.start === mine.start - 2000);
        expect(S.timer.start === mine.start - 2000, 'earliest start');
        const fh = A.me && SC.mods.first('focusTimer');
        log('hook', fh && fh.phase, fh && Math.round(fh.left), 'top bar', $('timerLabel').textContent, $('timerVal').textContent, 'pomo hidden', getComputedStyle($('pomo')).display === 'none');
        later(25 * 60 - 3); log('still focus', S.phase().phase); later(4);
        const ch = S.chimes;
        log('break', S.phase().phase, 'hook', SC.mods.first('focusTimer').phase, 'top', $('timerLabel').textContent, 'chimes', ch);
        expect(S.phase().phase === 'break' && $('timerLabel').textContent === 'Table break', 'break phase');
        // stretch your legs on the break: still on the timer, focus session kept
        T.walkTo(s0.i, s0.j + 3); waitFor(() => !me().path.length && me().pose !== 'sit', 20);
        log('walk on break', !!S.timer, 'grace', T.grace, 'session', Math.round(T.sessionSec));
        later(5 * 60); log('focus again, away -> left', !S.timer, 'phase was', 'focus');
        expect(!S.timer, 'left after break while away');
        sitAt(s0); T.skip(0.5);
        log('back at the table: rejoined', !!S.timer, S.timer && S.timer.start === mine.start - 2000);
        // leave with the button, stay seated: not pulled back in
        S.leaveTimer(); T.skip(1); log('left by button', !S.timer, 'join offered', !!$('stTimer').querySelector('[data-tt=join]'));
        S.joinTimer(); T.skip(0.5); log('joined again', !!S.timer);
        // standing up in a focus block leaves it at once
        T.walkTo(s0.i, s0.j + 3); T.skip(1); log('stood up in focus', !S.timer);
        T.peerLeave('peer-l'); T.skip(1); log('sign gone', !S.signs.size);
        sitAt(s0); S.startTimer(50, 10); later(10); T.setZoom(3); T.skip(0.5);
        log('own 50/10', S.timer && S.timer.f, S.phase().phase);
      } else {
        // a classmate has had a timer running for ten minutes; I sit down and join it
        T.peer('peer-l', pres({ s: 'sit', seat: s1.id, tt: [t.id, S.now() - 10 * 60e3, 25, 5] }));
        A.setMode('chill', true); sitAt(s0); T.skip(1);
        const p = S.phase();
        log('joined', !!S.timer, 'left min', p && Math.round(p.left / 60), 'mode', A.mode, 'toast', [...document.querySelectorAll('#toasts .toast')].map((d) => d.textContent).slice(-1));
        expect(S.timer && Math.round(p.left / 60) === 15 && A.mode === 'focus', 'late join');
        T.setTab('study'); T.skip(0.6);
        log('panel', $('stPhase').textContent, $('stLeft').textContent, $('stWho').textContent);
      }
    }
    if (h === 'studywinter' || h === 'studytree' || h === 'studysky' || h === 'studygarland') {
      const W = SC.world, ev = [];
      document.addEventListener('cafe:season', (e) => ev.push(e.detail && e.detail.season));
      log('season before', W.season, 'button', !!$('winterBtn'), $('winterBtn') && $('winterBtn').getAttribute('aria-pressed'));
      $('winterBtn').click();
      log('season', W.season, 'stored', SC.store.get('studycafe.v5.season', null), 'event', ev, 'pressed', $('winterBtn').getAttribute('aria-pressed'));
      expect(W.season === 'winter' && SC.store.get('studycafe.v5.season', null) === 'winter' && ev[0] === 'winter', 'winter on');
      if (h === 'studywinter') {
        $('winterBtn').click(); T.render();
        log('off', W.season, ev, 'stored', SC.store.get('studycafe.v5.season', null));
        expect(W.season === 'none' && ev[1] === 'none', 'winter off');
        let t0 = performance.now(); W.setSeason('winter'); T.render(); log('rebuild ms', Math.round(performance.now() - t0));
        SC.store.setRaw('studycafe.v5.season', JSON.stringify('none')); log('synced off', W.season, ev.slice(-1));     // e.g. another device
        SC.store.setRaw('studycafe.v5.season', JSON.stringify('winter')); log('synced on', W.season, ev.slice(-1));
        expect(W.season === 'winter', 'store sync');
        T.walkTo(21, 27); waitFor(() => !me().path.length, 40); T.setZoom(2); T.skip(2);
        log('at', me().x.toFixed(1), me().y.toFixed(1), 'open air', W.openAir(15, 33));
      } else if (h === 'studygarland') {
        T.walkTo(11, 7); waitFor(() => !me().path.length, 60); T.setZoom(2); T.skip(1);
        log('at', A.zoneAt(me().x, me().y).name);
      } else if (h === 'studytree') {
        T.walkTo(14, 22); waitFor(() => !me().path.length, 40); T.setZoom(4); T.skip(1.5);
        log('in the lobby', A.zoneAt(me().x, me().y).name);
      } else {
        SC.house.discover(); SC.house.goUp(); waitFor(() => A.viewFloor() === 1 && !me().path.length, 60);
        T.walkTo(SC.world.attic.x0 + 3, SC.world.attic.y0 + 2); waitFor(() => !me().path.length, 30); T.setZoom(3); T.skip(1);
        log('attic floor', A.viewFloor());
      }
    }
    if (h.indexOf('studyw') === 0 || h === 'studytree' || h === 'studysky' || h === 'studygarland') document.querySelectorAll('#toasts .toast').forEach((d) => d.remove());
    T.render(); T.render();
    log('study-ok', h);
  } catch (e) { console.error('DRIVE fail ' + (e && e.stack || e)); }
})();
