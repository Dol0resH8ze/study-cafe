/* Test driver for main.js: rAF does not advance in headless Chrome, so scenarios are
   driven synchronously through SC.main._test, selected by the URL hash. */
(function () {
  'use strict';
  const T = window.SC && SC.main && SC.main._test;
  const log = (...a) => console.log('DRIVE ' + a.map((x) => typeof x === 'string' ? x : JSON.stringify(x)).join(' '));
  if (!T) { console.error('DRIVE: no test hook'); return; }
  const h = (location.hash || '#sit').slice(1);
  const taken = (s) => [...T.ents.values()].some((e) => e.seat === s || (e.goal && e.goal.seat === s));
  const freeSeat = (pred) => T.seats().find((s) => pred(s) && !taken(s));
  const cafeSeat = () => freeSeat((s) => s.study && s.table && !s.gameTable && T.zoneId(s) === 'cafe') || freeSeat((s) => s.study && s.table && !s.gameTable);
  const libSeat = () => freeSeat((s) => s.study && !s.gameTable && T.zoneId(s) === 'library') || cafeSeat();
  const peerPres = (o) => ({ cafe: Object.assign({ v: 2, n: 'Lena', l: { body: 'f', hair: 'bob', topC: '#2f6a67' }, x: 6.5, y: 7.5, s: 'idle', seat: null, bed: null, d: 0, mode: 'c', rank: 2, fm: 95, m: '', mt: 0, hold: '' }, o.cafe || {}), g: o.g || null });
  function waitFor(cond, max) { let t = 0; while (!cond() && t < (max || 60)) { T.skip(0.5); t += 0.5; } return cond(); }
  try {
    T.keepToasts(true);
    T.enter('Alex');
    const me = () => T.me;
    if (h === 'sit' || h === 'mobile' || h === 'mobilechat' || h === 'mobilerank') {
      const s = cafeSeat(); log('seat', s && s.id, T.sit(s));
      waitFor(() => me().pose === 'sit', 30);
      T.skip(3);
      if (h === 'mobilechat') { T.say('anyone want to do flashcards?'); T.setTab('chat'); }
      if (h === 'mobilerank') { T.setTab('rank'); }
      log('pose', me().pose, 'seat', me().seat && me().seat.id, 'x', me().x.toFixed(2), me().y.toFixed(2));
    } else if (h === 'order') {
      T.orderWalk(); waitFor(() => !document.getElementById('order').hidden, 30);
      log('menuOpen', !document.getElementById('order').hidden, 'at', me().x.toFixed(2), me().y.toFixed(2));
    } else if (h === 'brew') {
      T.skip(9);                         // let the demo bot's order clear
      T.orderWalk(); waitFor(() => !document.getElementById('order').hidden, 30);
      T.choose('latte'); waitFor(() => T.bar.phase === 'brew' && T.bar.cur && T.bar.cur.cid === 'me', 40); T.skip(2.4);
      log('phase', T.bar.phase, T.bar.cur && T.bar.cur.label, 'timer', T.bar.timer.toFixed(2));
    } else if (h === 'cup') {
      T.orderWalk(); waitFor(() => !document.getElementById('order').hidden, 30);
      T.choose('cappuccino'); waitFor(() => !!me().hold, 60);
      log('hold', me().hold && me().hold.item);
      const s = cafeSeat(); T.sit(s); waitFor(() => me().pose === 'sit', 30); T.skip(2);
      log('pose', me().pose, 'seat', me().seat && me().seat.id);
    } else if (h === 'counter') {
      T.orderWalk(); waitFor(() => !document.getElementById('order').hidden, 30);
      T.choose('iced'); T.skip(0.5);
      const os = T.barista().orderSpot; T.walkTo(os[0] + 3, os[1] + 2);
      waitFor(() => T.bar.waiting.size > 0, 60); T.skip(1);
      log('waiting', T.bar.waiting.size, 'hold', !!me().hold);
    } else if (h === 'offmany') {
      const tries = [['spawn', null], ['cafeSeat', cafeSeat], ['libSeat', libSeat], ['garden', () => { T.walkTo(35, 26); waitFor(() => !me().path.length, 60); return null; }], ['arcade', () => { T.walkTo(27, 5); waitFor(() => !me().path.length, 60); return null; }]];
      for (const [nm, f] of tries) {
        if (me().pose === 'sleep') { T.wake(); T.skip(3); }
        const st = f && f(); if (st) { T.sit(st); waitFor(() => me().pose === 'sit', 40); }
        T.logOff(); const ok = waitFor(() => me().pose === 'sleep', 90);
        log(nm, 'slept', ok, 'pose', me().pose, 'bed', me().bed && me().bed.id, 'goal', me().goal && me().goal.type, 'path', me().path.length, 'at', me().x.toFixed(2), me().y.toFixed(2), 'toast', [...document.querySelectorAll('#toasts > *')].map((x) => x.textContent).slice(-1)[0]);
        document.getElementById('slept').hidden = true;
      }
    } else if (h === 'offrace') {
      T.logOff(); const b = me().goal && me().goal.bed; waitFor(() => me().path.length < 3, 60);
      T.peer('tab-self', {}, true);
      T.peer('peer-lena', peerPres({ cafe: { n: 'Lena', s: 'sleep', bed: b.id } }));    // Lena grabbed my bed just before I arrived
      waitFor(() => me().pose === 'sleep', 60);
      log('race', 'wanted', b.id, 'got', me().bed && me().bed.id, me().pose);
      T.peer('peer-omar', peerPres({ cafe: { n: 'Omar', bg: 'bed-3' } })); log('omarClaim', T.ents.get('peer-omar').bedClaim && T.ents.get('peer-omar').bedClaim.id);
    } else if (h === 'smooth') {
      T.walkTo(20, 20); T.skip(0.3); const p1 = T.presence().cafe; T.skip(0.6); const p2 = T.presence().cafe;
      log('sender', 'pwLen', p1.pw && p1.pw.length, 'xyStable', p1.x === p2.x && p1.y === p2.y, 'same', JSON.stringify(p1.pw) === JSON.stringify(p2.pw));
      waitFor(() => !me().path.length, 60); T.skip(0.3); log('arrived', 'pw', T.presence().cafe.pw === undefined, T.presence().cafe.x);
      T.peer('tab-self', {}, true);
      T.peer('peer-lena', peerPres({ cafe: { n: 'Lena', x: 14.5, y: 21.5, s: 'walk', pw: [14.5, 21.5, 15.5, 21.5, 16.5, 21.5, 17.5, 22.5, 18.5, 23.5] } }));
      const L = T.ents.get('peer-lena'), xs = [];
      for (let k = 0; k < 20; k++) { T.step(1 / 30); xs.push(+L.x.toFixed(3)); if (k === 6) T.peer('peer-lena', peerPres({ cafe: { n: 'Lena', x: 14.5, y: 21.5, s: 'walk', pw: [14.5, 21.5, 15.5, 21.5, 16.5, 21.5, 17.5, 22.5, 18.5, 23.5] } })); }
      const st = xs.slice(1).map((v, i) => +(v - xs[i]).toFixed(3));
      log('peerSteps', st.join(' '));
      T.skip(3); log('peerEnd', L.x.toFixed(2), L.y.toFixed(2), L.moving);
    } else if (h === 'zombie' || h === 'zshot' || h === 'zkill') {
      T.logOff(); waitFor(() => me().pose === 'sleep', 60);
      T.skip(10); log('early', T.zmOn());
      T.skip(20); log('started', T.zmOn(), 'pres', T.presence().cafe.zm > 0, 'overlayLine', !document.getElementById('sleptZ').hidden);
      T.skip(30);
      const el = (Date.now() - T.zm.start) / 1000;
      const ps = T.zm.z.map((q) => T.zmPos(q, el + 40)).filter(Boolean);
      log('zombies', T.zm.z.length, 'atWall+40s', ps.filter((p) => !p.walk).length);
      if (h === 'zshot') { document.getElementById('slept').hidden = true; T.wake(); T.skip(0.5); T.walkTo(15, 27); waitFor(() => !me().path.length, 60); T.zm.start -= 40000; T.setZoom(2); T.skip(0.5); }
      else {
        T.wake(); T.skip(3); log('stillOnAwake', T.zmOn());
        T.interact('alarm'); waitFor(() => !T.zmOn(), 60);
        log('killed', !T.zmOn(), 'zk', T.presence().cafe.zk > 0, 'zmGone', T.presence().cafe.zm === undefined, [...document.querySelectorAll('#toasts > *')].map((x) => x.textContent).slice(-1)[0]);
        T.interact('alarm'); waitFor(() => !me().path.length, 20); T.skip(0.5); log('quietPress', [...document.querySelectorAll('#toasts > *')].map((x) => x.textContent).slice(-1)[0]);
        // a classmate's night arrives through presence, then another classmate's alarm ends it
        T.peer('tab-self', {}, true);
        T.peer('peer-lena', peerPres({ cafe: { n: 'Lena' } })); T.peer('peer-lena', peerPres({ cafe: { n: 'Lena', zm: Date.now() - 5000, zk: T.zm.kill } }));
        log('peerNight', T.zmOn());
        T.peer('peer-omar', peerPres({ cafe: { n: 'Omar' } })); T.peer('peer-omar', peerPres({ cafe: { n: 'Omar', zk: Date.now() } })); log('peerAlarm', !T.zmOn());
        T.peer('peer-omar', peerPres({ cafe: { n: 'Omar', zm: Date.now() + 9e9 } })); log('futureIgnored', !T.zmOn());
      }
    } else if (h === 'logoff' || h === 'bed') {
      T.logOff(); waitFor(() => me().pose === 'sleep', 60); T.skip(1);
      log('pose', me().pose, 'bed', me().bed && me().bed.id, 'overlay', !document.getElementById('slept').hidden);
      if (h === 'bed') document.getElementById('slept').hidden = true;
    } else if (h === 'focus') {
      T.addFocusMinutes(70);
      T.setMode('focus');
      const s = libSeat(); T.sit(s); waitFor(() => me().pose === 'sit', 40);
      T.peer('peer-lena', peerPres({ cafe: { mt: 1, m: 'old message' } }));
      T.skip(1);
      T.peer('peer-lena', peerPres({ cafe: { mt: 2, m: 'hey, anyone up for chess?' } }));
      T.peer('peer-lena', peerPres({ cafe: { mt: 3, m: 'I am in the games room' } }));
      T.skip(64);
      log('mode', T.mode, 'pose', me().pose, 'seat', me().seat && me().seat.id, 'fm', me().fm);
    } else if (h === 'creator') {
      T.openCreator();
    } else if (h === 'game') {
      const gt = T.gameTables()[0];
      const s0 = T.seats().find((s) => String(s.id) === String(gt.seats[0]));
      const s1 = T.seats().find((s) => String(s.id) === String(gt.seats[1]));
      T.sit(s0); waitFor(() => me().pose === 'sit', 40); T.skip(0.5);
      const btn = document.querySelector('#gamePanel [data-act="start-chess"]');
      log('panelOpen', !document.getElementById('gamePanel').hidden, 'startBtn', !!btn);
      if (btn) btn.click();
      const mine = T.games && T.games.myPresence();
      log('myG', mine);
      if (mine) {
        const g = Object.assign({}, mine, { p: [mine.p[0], 'peer-ben'], seq: mine.seq + 1 });
        T.peer('peer-ben', peerPres({ cafe: { n: 'Ben', l: { body: 'm', hair: 'short', topC: '#a8562f' }, s: 'sit', seat: s1.id, x: s1.i + 0.5, y: s1.j + 0.5, mt: 0 }, g }));
      }
      T.skip(1);
      log('status', T.games && T.games.status());
    } else if (h === 'ghost') {
      T.peer('peer-kai', peerPres({ cafe: { n: 'Kai', x: 7.5, y: 8.5 } }));
      T.skip(1); T.peerLeave('peer-kai'); T.skip(2.5);
      const gh = [...T.ents.values()].find((e) => e.kind === 'ghost');
      log('ghost', gh && gh.name, gh && gh.goal && gh.goal.type, gh && gh.pose);
    } else if (h === 'room') {
      setTimeout(() => {
        try {
          T.skip(1);
          const R = window.__room;
          R.update(R.P('peer-zoe', false, { cafe: { v: 2, n: 'Zoe', l: { body: 'f', hair: 'afro', topC: '#3e5b47' }, x: 9.5, y: 7.5, s: 'sit', seat: 'c3', d: 1, mode: 'c', fm: 200, m: 'hi Alex! want to study together?', mt: 6, hold: 'latte', o: '' } }));
          T.skip(1);
          const last = window.__sent[window.__sent.length - 1];
          log('room', !!T.room, 'net', document.getElementById('netText').textContent, 'sent', window.__sent.length, 'bytes', JSON.stringify(last).length);
          log('lastPresence', last);
          const ev = T.ents.get('peer-evil');
          log('evil', ev && { name: ev.name, x: ev.x, y: ev.y, pose: ev.pose, seat: ev.seat, fm: ev.fm, mode: ev.mode, hold: ev.hold, msgLen: ev.msg.length });
          log('agentPresent', T.ents.has('agent-1'), 'zoe', T.ents.get('peer-zoe') && T.ents.get('peer-zoe').pose);
          R.leave(R.P('peer-evil', false, {})); T.skip(2);
          log('ghost', [...T.ents.values()].filter((e) => e.kind === 'ghost').map((e) => e.name + ':' + (e.goal && e.goal.type)));
          T.render(); T.render();
        } catch (e) { console.error('DRIVE fail ' + (e && e.stack || e)); }
      }, 30);
    } else if (h === 'grace') {
      T.setMode('focus', true);
      const s = libSeat(); T.sit(s); waitFor(() => me().pose === 'sit', 40);
      T.skip(90);
      const s1 = T.sessionSec;
      T.walkTo(Math.floor(me().x) + 0, Math.floor(me().y) + 2) || T.walkTo(5, 7); T.skip(60);
      const paused = { session: Math.round(T.sessionSec), grace: Math.round(T.grace), label: document.getElementById('timerLabel').textContent, val: document.getElementById('timerVal').textContent, pose: me().pose };
      T.sit(s); waitFor(() => me().pose === 'sit', 40); T.skip(5);
      const resumed = Math.round(T.sessionSec);
      T.walkTo(5, 7); T.skip(200);
      log('grace', { s1: Math.round(s1), paused, resumed, afterLong: Math.round(T.sessionSec), grace: T.grace });
      if (location.search.includes('pausedshot')) { T.sit(s); waitFor(() => me().pose === 'sit', 40); T.skip(30); T.walkTo(5, 7); T.skip(20); }
    } else if (h === 'vend' || h === 'vendmenu' || h === 'snack') {
      T.setBeans(12);
      log('interact', T.interact('vending'));
      waitFor(() => !document.getElementById('vend').hidden, 40);
      log('vendOpen', !document.getElementById('vend').hidden, 'at', me().x.toFixed(2), me().y.toFixed(2), 'buttons', document.querySelectorAll('#vendGrid button').length);
      if (h !== 'vendmenu') {
        T.buyVend('mochi'); T.skip(2);
        log('snack', me().snack && me().snack.item, 'beans', T.beans, 'pres', T.presence().cafe.sn);
        T.buyVend('mochi'); T.skip(0.2);
        if (h === 'snack') { T.setZoom(4); T.skip(1); }
      }
    } else if (h === 'arcade' || h === 'arcadeplay') {
      log('interact', T.interact('arcade', location.search.includes('bricks') ? 'Saucer Smash' : location.search.includes('snake') ? 'Latte Line' : 'Bean Maze'));
      waitFor(() => SC.arcade && SC.arcade.isOpen(), 40);
      log('arcadeOpen', SC.arcade.isOpen(), 'cur', SC.arcade.current(), 'status', document.getElementById('status').textContent, 'pres', T.presence().cafe.ac);
      if (h === 'arcadeplay') { SC.arcade._test.press(' '); SC.arcade._test.step(1 / 60, 90); SC.arcade._test.press('arrowleft'); SC.arcade._test.step(1 / 60, 60); }
      else { SC.arcade.close(); T.skip(0.5); log('afterClose', SC.arcade.isOpen(), 'pres', T.presence().cafe.ac); }
    } else if (h === 'card') {
      const b = T.bot('Jonah') || [...T.ents.values()].find((e) => e.kind === 'bot');
      T.skip(2);
      const hit = b.pose === 'sit' ? T.hit(b.seat.i + 0.5, b.seat.j + 0.5, 30) : T.hit(b.x, b.y, 24);
      log('hit', hit && hit.type, hit && hit.ent && hit.ent.name);
      if (hit) T.openCard(hit.ent);
      log('cardOpen', !document.getElementById('pcard').hidden, document.getElementById('pcName').textContent, document.getElementById('pcInfo').textContent);
      T.render(); T.placeCard(); const pc = document.getElementById('pcard'), r = pc.getBoundingClientRect();
      log('cardPos', pc.style.left, pc.style.top, Math.round(r.left), Math.round(r.right), 'vw', innerWidth);
    } else if (h === 'dmbot') {
      const b = T.bot('Ines') || [...T.ents.values()].find((e) => e.kind === 'bot');
      T.openDm(b.id);
      T.dmSend(b.id, 'hey! want to play chess later?');
      T.skip(5);
      T.dmSend(b.id, 'cool, see you in the games room');
      T.skip(0.5);
      const c = T.dm.convs.get(b.id);
      log('dmbot', c && c.log.map((m) => (m.mine ? 'me' : 'them') + ':' + m.text + (m.st ? '[' + m.st + ']' : '')));
    } else if (h === 'dm') {
      // end-to-end: a fake classmate with its own ECDH keys
      (async () => {
        try {
          const cs = crypto.subtle, enc = (t) => new TextEncoder().encode(t);
          const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
          const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
          for (let k = 0; k < 50 && !T.dm.ok; k++) await new Promise((r) => setTimeout(r, 20));
          log('dmReady', T.dm.ok, 'pkLen', T.dm.pk.length);
          T.peer('tab-self', {}, true);                      // learn my own peer id
          const kp = await cs.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveKey']);
          const pk = b64(await cs.exportKey('raw', kp.publicKey));
          const pres = (extra) => peerPres({ cafe: Object.assign({ n: 'Lena', pk }, extra || {}) });
          T.peer('peer-lena', pres()); T.skip(0.2);
          const mine = await cs.importKey('raw', unb64(T.dm.pk), { name: 'ECDH', namedCurve: 'P-256' }, false, []);
          const key = await cs.deriveKey({ name: 'ECDH', public: mine }, kp.privateKey, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
          // me -> Lena
          await T.dmSend('peer-lena', 'meet at the garden tables?');
          const pm = T.presence().cafe.pm;
          log('outgoing', pm && pm.length, 'plaintextVisible', JSON.stringify(T.presence()).includes('garden'));
          const m = pm[0];
          const pt = new TextDecoder().decode(await cs.decrypt({ name: 'AES-GCM', iv: unb64(m[2]), additionalData: enc(m[1] + '|' + 'peer-lena') }, key, unb64(m[3])));
          log('lenaDecrypts', pt);
          // a third person cannot read it
          const kp3 = await cs.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveKey']);
          const key3 = await cs.deriveKey({ name: 'ECDH', public: mine }, kp3.privateKey, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
          let eve = 'blocked'; try { await cs.decrypt({ name: 'AES-GCM', iv: unb64(m[2]), additionalData: enc(m[1] + '|' + 'peer-lena') }, key3, unb64(m[3])); eve = 'READ IT'; } catch (e) { /* expected */ }
          log('eve', eve);
          // Lena -> me (and ack of my message)
          const iv = crypto.getRandomValues(new Uint8Array(12));
          const ct = await cs.encrypt({ name: 'AES-GCM', iv, additionalData: enc('1|' + T.myPeer) }, key, enc('yes! 5 minutes'));
          T.peer('peer-lena', pres({ pm: [[T.myPeer, 1, b64(iv), b64(ct)], ['someone-else', 1, b64(iv), b64(ct)]], pa: [[T.myPeer, m[1]]] }));
          for (let k = 0; k < 50 && !(T.dm.convs.get('peer-lena').log.some((x) => !x.mine)); k++) await new Promise((r) => setTimeout(r, 20));
          const c = T.dm.convs.get('peer-lena');
          log('conv', c.log.map((x) => (x.mine ? 'me' : 'them') + ':' + x.text + (x.st ? '[' + x.st + ']' : '')), 'unread', c.unread);
          log('afterAck', 'pm', (T.presence().cafe.pm || []).length, 'pa', T.presence().cafe.pa);
          // replay is ignored
          T.peer('peer-lena', pres({ pm: [[T.myPeer, 1, b64(iv), b64(ct)]] }));
          await new Promise((r) => setTimeout(r, 60));
          log('replayIgnored', T.dm.convs.get('peer-lena').log.filter((x) => !x.mine).length === 1);
          // garbage is ignored
          T.peer('peer-lena', pres({ pm: [[T.myPeer, 2, 'zz', 'not base64!!'], 'junk', [T.myPeer, 'x']], pa: 'junk' }));
          await new Promise((r) => setTimeout(r, 60));
          log('garbageIgnored', T.dm.convs.get('peer-lena').log.length);
          // room-level privacy: no other bubble / public log
          log('publicLogHasIt', document.getElementById('log').textContent.includes('5 minutes'));
          T.openDm('peer-lena'); T.render();
          log('ok', 'dm-async');
        } catch (e) { console.error('DRIVE fail ' + (e && e.stack || e)); }
      })();
    } else if (h === 'zoom') {
      T.setZoom(3); const s = cafeSeat(); T.sit(s); waitFor(() => me().pose === 'sit', 30); T.skip(1);
    } else if (h === 'cats' || h === 'catpet' || h === 'catseat' || h === 'catlib' || h === 'catarc') {
      const Pt = SC.pets._test;
      T.skip(1);
      log('cats', SC.pets.cats().map((c) => c.name + ':' + c.pose + (c.seat ? '@' + c.seat : '') + ' ' + c.x.toFixed(1) + ',' + c.y.toFixed(1)));
      // the plan is the same for everyone: same clock -> same goals
      const g1 = JSON.stringify(Pt.goals(1765880000).map((g) => g.k + (g.seat ? g.seat.id : g.tile))), g2 = JSON.stringify(Pt.goals(1765880000).map((g) => g.k + (g.seat ? g.seat.id : g.tile)));
      log('deterministic', g1 === g2, g1);
      // over a simulated day, how often are cats napping, and on which kinds of seats
      const tally = { nap: 0, loaf: 0, groom: 0, sit: 0 }, seatsUsed = new Set();
      for (let t = 0; t < 86400; t += 210) for (const g of Pt.goals(1765880000 + t)) { tally[g.k]++; if (g.seat) seatsUsed.add(g.seat.id); }
      log('dayTally', tally, 'distinct nap seats', seatsUsed.size);
      if (h === 'catseat') {
        // find a sleeping cat, send me to its seat: the cat should hop off and go elsewhere
        let napper = SC.pets.cats().find((c) => c.seat);
        if (!napper) { for (let t = 0; t < 4000 && !napper; t += 210) { Pt.setTime(1765880000 + t); T.skip(6); napper = SC.pets.cats().find((c) => c.seat); } }
        log('napper', napper && napper.name, napper && napper.seat);
        const seat = T.seats().find((s) => s.id === (napper && napper.seat));
        T.sit(seat); T.skip(0.6);
        log('busy', [...T.busySeats()]);
        waitFor(() => me().pose === 'sit', 40); T.skip(2);
        const after = SC.pets.cats().find((c) => c.name === napper.name);
        log('afterSit', 'me on', me().seat && me().seat.id, 'cat', after.pose, after.seat, after.x.toFixed(1), after.y.toFixed(1));
        T.setZoom(3);
      }
      if (h === 'catpet') {
        const c = SC.pets.cats()[0];
        T.petCat({ cat: c.id, name: c.name }); waitFor(() => !me().path.length && !me().goal, 40); T.skip(0.5);
        const c2 = SC.pets.cats()[0];
        log('pet', c.name, 'dist', Math.hypot(c2.x - me().x, c2.y - me().y).toFixed(2), document.getElementById('toasts').textContent.slice(-90));
        T.hoverCatSet(c.id); T.setZoom(3);
      }
      if (h === 'cats') { T.walkTo(12, 12); waitFor(() => !me().path.length, 40); T.setZoom(2); }
      if (h === 'catlib') { T.walkTo(5, 4); waitFor(() => !me().path.length, 60); T.setZoom(3); }
      if (h === 'catarc') { T.walkTo(23, 24); waitFor(() => !me().path.length, 60); T.setZoom(3); }
      T.skip(0.4);
    } else if (h === 'eat' || h === 'eatshot' || h === 'sipshot') {
      T.setBeans(12);
      T.interact('vending'); waitFor(() => !document.getElementById('vend').hidden, 40);
      T.buyVend('chips'); T.skip(1.5);
      const bar = () => [...document.querySelectorAll('#items .it-row')].map((r) => r.textContent.replace(/\s+/g, ' ').trim());
      log('holding', me().snack && me().snack.item, me().snack && me().snack.left, 'bar', bar(), 'hidden', document.getElementById('items').hidden);
      T.consume('snack'); T.skip(0.2); log('afterBite', me().snack && me().snack.left, 'sip', me().sip && me().sip.slot, 'pres.sp', T.presence().cafe.sp);
      T.consume('snack'); log('spam ignored', me().snack.left);
      T.skip(1.4); T.consume('snack'); T.skip(1.4); T.consume('snack'); T.skip(1.5);
      log('finished', me().snack, document.getElementById('toasts').textContent.slice(-60));
      // a drink from the barista: Drink button
      T.orderWalk(); waitFor(() => !document.getElementById('order').hidden, 30); T.choose('latte'); waitFor(() => !!me().hold, 80);
      log('latte', me().hold && me().hold.item, me().hold && me().hold.left, 'until', me().hold && me().hold.until, 'bar', bar());
      if (h === 'sipshot') { const s = T.seats().find((q) => q.table && q.study && T.zoneId(q) === 'cafe' && ![...T.ents.values()].some((e) => e.seat === q)); T.sit(s); waitFor(() => me().pose === 'sit', 30); T.skip(1); T.consume('hold'); T.skip(0.5); }
      else { T.consume('hold'); T.skip(0.5); }
      T.setZoom(3); T.renderItems(true);
    } else if (h === 'gift' || h === 'giftshot') {
      T.peer('tab-self', {}, true);
      const lena = (extra) => peerPres({ cafe: Object.assign({ n: 'Lena', x: 16.5, y: 6.5 }, extra || {}) });
      T.peer('peer-lena', lena());
      T.orderWalk(); waitFor(() => !document.getElementById('order').hidden, 30); T.choose('mocha' in {} ? 'x' : 'chai'); waitFor(() => !!me().hold, 80);
      log('mine', me().hold && me().hold.item);
      // give it to Lena (a classmate): goes out in presence until she confirms
      T.giveHeld('hold', T.ents.get('peer-lena'));
      const gf = T.presence().cafe.gf; log('gf', gf, 'held now', me().hold);
      T.peer('peer-lena', lena({ ga: [[T.myPeer, gf[0][1]]] })); T.skip(0.3);
      log('afterAck', T.presence().cafe.gf || 'none', document.getElementById('toasts').textContent.slice(-50));
      // Lena gives me a croissant; replayed presence must not give it twice
      T.peer('peer-lena', lena({ gf: [[T.myPeer, 'zz1', 'croissant', 2], ['someone-else', 'zz2', 'latte', 5], [T.myPeer, 'bad', 'diamond', 1]] }));
      log('got', me().snack && me().snack.item, me().snack && me().snack.left, 'ga', T.presence().cafe.ga);
      me().snack = null;
      T.peer('peer-lena', lena({ gf: [[T.myPeer, 'zz1', 'croissant', 2]] }));
      log('replay', me().snack ? 'GOT TWICE' : 'ignored');
      // hands full: a second gift waits
      T.peer('peer-lena', lena({ gf: [[T.myPeer, 'zz3', 'cookie', 4]] })); T.skip(0.3); log('queued?', me().snack && me().snack.item);
      // a bot: given right away, and it thanks you
      const bot = [...T.ents.values()].find((e) => e.kind === 'bot');
      log('botGift', T.sendGift(bot.id, 'cocoa', 5, true), bot.name, bot.hold && bot.hold.item); T.skip(1.5); log('botSays', bot.msg);
      // order for someone: the barista sends it to them
      T.orderWalk(); waitFor(() => !document.getElementById('order').hidden, 30);
      log('forChips', [...document.querySelectorAll('#orderFor button')].map((b) => b.textContent + (b.getAttribute('aria-pressed') === 'true' ? '*' : '')));
      T.setFor('peer-lena'); T.choose('matcha'); waitFor(() => !T.ents.get('me').ordering, 80); T.skip(0.5);
      log('forLena', T.presence().cafe.gf, 'myHold', me().hold && me().hold.item);
      // unanswered gifts come back after 90s
      T.skip(95); log('timeout', T.presence().cafe.gf || 'none', 'myHold', me().hold && me().hold.item);
      if (h === 'giftshot') { T.openGive('hold'); }
      T.setZoom(2);
    } else if (h === 'react') {
      const bot = [...T.ents.values()].find((e) => e.kind === 'bot' && e.pose === 'sit');
      const ap = bot.seat && bot.seat.approach; log('walk', T.walkTo(ap[0], ap[1])); waitFor(() => !me().path.length, 60); T.skip(0.3);
      log('dist', Math.hypot(bot.x - me().x, bot.y - me().y).toFixed(1), bot.name);
      log('react', T.react('wave'), 'pres', T.presence().cafe.rx, 'spam', T.react('heart'));
      T.skip(2); log('botReply', [...T.ents.values()].filter((e) => e.rx).map((e) => e.name + ':' + e.rx.id));
      // a classmate's reaction arrives through presence
      T.peer('tab-self', {}, true);
      T.peer('peer-lena', peerPres({ cafe: { n: 'Lena', x: me().x + 1.2, y: me().y + 0.4 } }));
      T.peer('peer-lena', peerPres({ cafe: { n: 'Lena', x: me().x + 1.2, y: me().y + 0.4, rx: ['laugh', 123] } })); T.skip(0.2);
      log('lena', T.ents.get('peer-lena').rx && T.ents.get('peer-lena').rx.id);
      T.peer('peer-lena', peerPres({ cafe: { n: 'Lena', x: me().x + 1.2, y: me().y + 0.4, rx: ['bogus', 124] } })); log('bogusIgnored', T.ents.get('peer-lena').rx.id);
      T.skip(0.3); T.react('heart'); T.skip(0.25); T.toggleReactPick(); T.setZoom(3);
    } else if (h === 'streak') {
      const ymd = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
      const y = new Date(); y.setDate(y.getDate() - 1); const lastWeek = new Date(); lastWeek.setDate(lastWeek.getDate() - 7);
      T.streak.n = 2; T.streak.last = ymd(y); T.streak.day = ymd(y); T.streak.daySec = 900;
      T.setWeek('2000-01-03', 5000); T.rollCal(false);
      log('afterRoll', 'week', T.weekId, T.weekSec, 'streak', T.curStreak(), T.streak.day, T.streak.daySec, document.getElementById('toasts').textContent.slice(-50));
      T.setMode('focus'); const s = libSeat(); T.sit(s); waitFor(() => me().pose === 'sit', 40);
      T.skip(605, 0.5);
      log('afterFocus', 'week', Math.round(T.weekSec), 'streak', T.curStreak(), 'pres', T.presence().cafe.wk, T.presence().cafe.wid === T.weekId, T.presence().cafe.sk);
      log('toast', [...document.querySelectorAll('#toasts > *')].map((x) => x.textContent).filter((x) => /streak|Streak/.test(x)));
      T.hudRank(); T.setTab('rank'); T.skip(0.5);
      log('rankCard', document.getElementById('streakLine').textContent, '|', document.getElementById('weekLine').textContent);
      log('board', [...document.querySelectorAll('#board li')].map((li) => li.dataset.pos + ' ' + li.textContent));
      // a classmate from last week shows 0 this week
      T.peer('tab-self', {}, true);
      T.peer('peer-lena', peerPres({ cafe: { n: 'Lena', wk: 999, wid: '2000-01-03', sk: 4 } })); T.peer('peer-omar', peerPres({ cafe: { n: 'Omar', wk: 30, wid: T.weekId, sk: 5 } }));
      log('peers', T.ents.get('peer-lena').wk, T.ents.get('peer-omar').wk, T.ents.get('peer-omar').sk);
      T.skip(0.5);
    } else if (h === 'shop' || h === 'shopshot' || h === 'hatshot') {
      const q = (sel) => document.querySelector(sel);
      const chip = (key, id) => [...document.querySelectorAll('#opts .row.shop')].find((r) => r.querySelector('.lb').textContent === (key === 'hat' ? 'Hat' : 'Name tag')).querySelector('[data-id="' + id + '"]');
      const bar = (key) => chip(key, 'none' === key ? 'none' : (key === 'hat' ? 'none' : 'plain')).closest('.row').querySelector('.buybar');
      T.setBeans(30); localStorage.removeItem('studycafe.v4.owned');
      T.openCreator();
      log('shopRows', document.querySelectorAll('#opts .row.shop').length, 'wallet', q('#ccBeans') && q('#ccBeans').textContent, 'locked', document.querySelectorAll('#opts .locked').length);
      chip('hat', 'party').click();
      log('tryParty', T.draft.look.hat, 'bar', !bar('hat').hidden, bar('hat').textContent);
      bar('hat').querySelector('button').click();
      log('buyPoor', T.owned.has('hat:party'), T.beans, [...document.querySelectorAll('#toasts > *')].map((x) => x.textContent).slice(-1)[0]);
      chip('hat', 'bow').click(); bar('hat').querySelector('button').click();
      log('buyBow', T.owned.has('hat:bow'), 'beans', T.beans, 'wallet', q('#ccBeans').textContent, 'bow locked', chip('hat', 'bow').classList.contains('locked'), 'barHidden', bar('hat').hidden);
      chip('hat', 'party').click(); chip('tag', 'gold').click();
      document.getElementById('go').click();
      log('saved', T.me.look.hat, T.me.look.tag, 'toast', [...document.querySelectorAll('#toasts > *')].map((x) => x.textContent).slice(-1)[0]);
      log('stored', JSON.parse(localStorage.getItem('studycafe.v2.char')).look.hat, localStorage.getItem('studycafe.v4.owned'));
      T.skip(0.5); log('presence', T.presence().cafe.l.hat, T.presence().cafe.l.tag);
      T.setBeans(200); T.openCreator(); chip('tag', 'gold').click(); bar('tag').querySelector('button').click(); chip('hat', 'crown').click(); bar('hat').querySelector('button').click();
      document.getElementById('go').click();
      log('gold', T.me.look.tag, T.me.look.hat, 'beans', T.beans, 'lift', T.liftOf(T.me));
      // classmates' hats come through presence; junk is dropped
      T.peer('tab-self', {}, true);
      T.peer('peer-lena', peerPres({ cafe: { n: 'Lena', x: T.me.x + 1.5, y: T.me.y + 0.3, l: { body: 'f', hair: 'bob', topC: '#2f6a67', hat: 'party', tag: 'sky' } } }));
      T.peer('peer-omar', peerPres({ cafe: { n: 'Omar', x: T.me.x - 0.8, y: T.me.y + 1.4, l: { body: 'm', hair: 'afro', hat: 'bogus', tag: '<b>' } } }));
      log('peers', T.ents.get('peer-lena').look.hat, T.ents.get('peer-lena').look.tag, T.ents.get('peer-omar').look.hat, T.ents.get('peer-omar').look.tag);
      const bots = [...T.ents.values()].filter((e) => e.kind === 'bot').map((e) => e.name + ':' + e.look.hat + '/' + e.look.tag);
      log('bots', bots);
      // randomize keeps your hat
      T.openCreator(); document.getElementById('rnd').click(); log('rnd keeps', T.draft.look.hat, T.draft.look.tag);
      if (h === 'shopshot') { chip('hat', 'halo').click(); const r = q('#opts .shophead'); r.scrollIntoView(); T.skip(0.3); log('wallet', q('#ccBeans').textContent, T.beans, q('#beanN').textContent); }
      else { document.getElementById('ccCancel').click(); T.setZoom(3); T.skip(0.5); }
    } else if (h === 'wb' || h === 'wbshot' || h === 'wbworld' || h === 'wbmobile') {
      log('interact', T.interact('whiteboard'));
      waitFor(() => !document.getElementById('wbPanel').hidden, 80);
      log('open', !document.getElementById('wbPanel').hidden, 'at', me().x.toFixed(2), me().y.toFixed(2), 'tools', document.querySelectorAll('#wbCols button').length);
      // draw a little house and a word, the way a pointer would (grid units)
      const line = (pts, c, sz) => T.wbAdd(pts, c, sz);
      line([[10, 30], [10, 44], [26, 44], [26, 30], [18, 22], [10, 30], [26, 30]], 0, 2);
      line([[16, 44], [16, 37], [20, 37], [20, 44]], 2, 1);
      const sun = []; for (let k = 0; k <= 24; k++) sun.push([60 + 6 * Math.cos(k / 24 * 6.283), 12 + 6 * Math.sin(k / 24 * 6.283)]);
      line(sun, 4, 2);
      const wave = []; for (let x = 34; x <= 76; x += 0.5) wave.push([x, 40 + 3 * Math.sin(x / 3)]); line(wave, 1, 1);
      T.wbTick();
      const pr = T.presence().cafe.wb;
      log('pres', pr && pr[0], pr && pr[1], pr && pr[2], pr && pr[3].length, 'bytes', JSON.stringify(pr).length, 'mine', T.wb.mine.length);
      // a classmate's strokes arrive, then one is undone
      T.peer('tab-self', {}, true);
      const enc = (pts) => pts.map(([x, y]) => { const i = y * 80 + x, B = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'; return B[i >> 6] + B[i & 63]; }).join('');
      const lenaWb = (list, e, k, lo) => peerPres({ cafe: { n: 'Lena', x: me().x + 0.4, y: me().y + 1.6, wb: [e || 0, k || 0, lo || 1, list] } });
      const s1 = [1, 6, 100, enc([[40, 8], [46, 20], [52, 8]])], s2 = [2, 3, 101, enc([[34, 26], [44, 26]])];
      T.peer('peer-lena', lenaWb([s1, s2]));
      log('lena', T.wb.others.get('peer-lena') && T.wb.others.get('peer-lena').s.size);
      T.peer('peer-lena', lenaWb([s1])); log('lenaUndo', T.wb.others.get('peer-lena').s.size);
      T.peer('peer-lena', lenaWb([s1, [3, 99, 102, 'x'], [4, 2, 103, '!!'], 'junk', [5, 2, 104, enc([[1, 1]]) + 'A']])); log('junkIgnored', T.wb.others.get('peer-lena').s.size);
      // archived strokes stay when they fall out of Lena's presence (lo moves up), clear-mine (k) removes them
      T.peer('peer-lena', lenaWb([[6, 2, 105, enc([[30, 4], [36, 4]])]], 0, 0, 6)); log('archived', [...T.wb.others.get('peer-lena').s.keys()]);
      // my undo
      const before = T.wb.mine.length; document.getElementById('wbUndo').click(); log('undo', before, '->', T.wb.mine.length);
      line(wave.map(([x, y]) => [x, y - 6]), 1, 1); T.wbTick();
      log('info', document.getElementById('wbInfo').textContent);
      if (h === 'wb') {
        // wipe needs two taps
        document.getElementById('wbAll').click(); log('armed', document.getElementById('wbAll').textContent, T.wb.e);
        document.getElementById('wbAll').click(); log('wiped', T.wb.e, T.wb.mine.length, T.wb.others.get('peer-lena').s.size, JSON.stringify(T.presence().cafe.wb));
        // Lena's old-epoch strokes are ignored until she catches up; Omar wipes again
        T.peer('peer-lena', lenaWb([s1], 0)); log('staleIgnored', T.wb.others.get('peer-lena').s.size);
        T.peer('peer-lena', lenaWb([[7, 0, 200, enc([[5, 5], [9, 9]])]], 1, 7, 7)); log('lenaNewEpoch', T.wb.others.get('peer-lena').s.size);
        T.peer('peer-omar', peerPres({ cafe: { n: 'Omar', wb: [2, 0, 1, []] } })); log('omarWipe', T.wb.e, T.wb.others.get('peer-lena').s.size, [...document.querySelectorAll('#toasts > *')].map((x) => x.textContent).slice(-1)[0]);
        // walking away closes it
        T.walkTo(30, 22); waitFor(() => !me().path.length, 60); T.skip(0.5); log('walkedAway', document.getElementById('wbPanel').hidden);
        // big drawings stay under the presence budget
        T.openBoard(); for (let n = 0; n < 40; n++) { const pts = []; for (let k = 0; k < 40; k++) pts.push([2 + (k * 1.9) % 76, 2 + n + (k % 2) * 3]); T.wbAdd(pts, n % 6, 1); }
        const big = T.presence(); log('budget', JSON.stringify(big.cafe.wb).length, 'listed', big.cafe.wb[3].length, 'lo', big.cafe.wb[2], 'mine', T.wb.mine.length, 'total', JSON.stringify(big).length);
      } else if (h === 'wbworld') {
        T.closeBoard(); T.setZoom(4); T.skip(0.4);
      } else T.skip(0.3);
    } else if (h === 'rain' || h === 'rainout') {
      const A = SC.ambience;
      log('ambience', !!A, A && A.state());
      log('indoor', T.outdoorness(), 'zone', T.zoneId({ i: Math.floor(me().x), j: Math.floor(me().y) }));
      T.walkTo(16, 27); waitFor(() => !me().path.length, 30); log('byDoor', T.outdoorness(), me().x.toFixed(1), me().y.toFixed(1));
      T.walkTo(35, 26); waitFor(() => !me().path.length, 60); log('garden', T.outdoorness(), me().x.toFixed(1), me().y.toFixed(1));
      const b = document.getElementById('snd');
      log('btn', b.getAttribute('aria-pressed'), b.title);
      b.click(); log('afterClick', b.getAttribute('aria-pressed'), T.rainSnd, A && A.isOn(), localStorage.getItem('studycafe.v2.pref'));
      if (h === 'rain') { b.click(); log('again', b.getAttribute('aria-pressed'), T.rainSnd); }
      T.setZoom(3); T.skip(0.3);
    }
    T.render(); T.render();
    log('ok', h, 'ents', T.ents.size, 'clock', T.clock.toFixed(1));
  } catch (e) { console.error('DRIVE fail ' + (e && e.stack || e)); }
})();
