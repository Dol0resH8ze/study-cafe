/* Scenario #mods: the feature-module hooks in main.js fire. */
(function () {
  'use strict';
  if (location.hash !== '#mods') return;
  const T = SC.main._test, A = SC.main.api;
  const log = (...a) => console.log('DRIVE ' + a.map((x) => typeof x === 'string' ? x : JSON.stringify(x)).join(' '));
  const seen = {};
  const hit = (k) => { seen[k] = (seen[k] || 0) + 1; };
  SC.mods.add('probe', {
    step() { hit('step'); }, drawables(list, st) { hit('drawables'); if (st && st.probe) hit('worldState'); },
    worldState(st) { st.probe = true; }, lighting() { hit('lighting'); }, overlay() { hit('overlay'); },
    aboveHead(e, ctx, sx, u, top) { hit('aboveHead'); return top - 2; },
    presence(c) { c.pr = 1; hit('presence'); }, peer(e, d) { if (d.pr === 7) hit('peer'); }, peerLeft(e, g) { hit('peerLeft'); },
    pickBed(e) { hit('pickBed'); return null; }, slept() { hit('slept'); }, woke() { hit('woke'); },
    key(k) { if (k === 'j') { hit('key'); return true; } return false; },
  });
  SC.mods.add('broken', { step() { throw new Error('boom (expected once)'); } });
  try {
    const errs = [], ce = console.error;            // a throwing mod is reported once and the game keeps going
    console.error = (...a) => { errs.push(a.join(' ')); };
    T.step(1 / 30, 3); T.render();
    console.error = ce;
    log('brokenReportedOnce', errs.filter((m) => m.indexOf('broken.step') >= 0).length === 1);
    log('api', typeof A.toast, A.MW > 0, A.seats().length > 0, !!A.me, A.beans, A.addBeans(5) === T.beans);
    log('presencePr', T.presence().cafe.pr === 1);
    T.peer('peer-p', { cafe: { v: 2, n: 'Pia', l: {}, x: 6.5, y: 7.5, s: 'idle', pr: 7 }, g: null }); T.peerLeave('peer-p');
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'j' }));
    T.logOff(); let t = 0; while (T.me.pose !== 'sleep' && t < 60) { T.skip(0.5); t += 0.5; } T.wake();
    T.render();
    log('hooks', Object.keys(seen).sort().join(','));
  } catch (e) { console.error('DRIVE fail ' + (e && e.stack || e)); }
})();
