/* Voice chat scenarios (owner: VOICE agent): what headless Chrome can check without a second browser.
     #voice       hidden without Supabase; the top bar button (join, M, hold V, click), presence vc, Focus pauses voice, leave
     #voicemic    a refused mic (friendly message, stays off) and no mic at all (joins to listen)
     #voicerange  who gets connected: distance, rooms, the quiet library, floors, sleepers, Focus, not in voice, the cap
                  of 8 nearest, hysteresis along the edge, cleanup when someone leaves range or voice
     #voicecard   the person card's voice row (volume, mute) and the marker / sound bars above heads (see the screenshot)
   Each check logs 'DRIVE pass <name>' or 'DRIVE fail <name>'. The two-browser WebRTC check is test/tools/voice-rtc.mjs. */
(function () {
  'use strict';
  const H = (location.hash || '').slice(1);
  if (!/^voice/.test(H)) return;
  const T = SC.main._test, A = SC.main.api, VT = SC.voice && SC.voice._test, V = VT && VT.V;
  const log = (...a) => console.log('DRIVE ' + a.map((x) => typeof x === 'string' ? x : JSON.stringify(x)).join(' '));
  let fails = 0;
  const check = (name, ok, extra) => { if (ok) log('pass', name); else { fails++; console.error('DRIVE fail ' + name + (extra !== undefined ? ' ' + JSON.stringify(extra) : '')); } };
  const $ = (id) => document.getElementById(id);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  async function until(f, ms) { for (let t = 0; t < (ms || 3000) && !f(); t += 20) await sleep(20); return f(); }
  const key = (k, up) => window.dispatchEvent(new KeyboardEvent(up ? 'keyup' : 'keydown', { key: k, bubbles: true }));
  const vc = () => T.presence().cafe.vc;
  const sent = [];
  const recorder = (n, onMsg, onState) => { setTimeout(() => onState('ready'), 0); return { send(m) { sent.push(m); }, close() {} }; };
  let fakeNow = 1e6;
  function fakeMic() {                       // an oscillator stands in for a microphone
    const ac = new (window.AudioContext || window.webkitAudioContext)(), o = ac.createOscillator(), d = ac.createMediaStreamDestination();
    o.connect(d); o.start(); return Promise.resolve(d.stream);
  }
  function setup(o) { VT.setup(Object.assign({ net: { room: 'drive', id: T.myPeer, config: {} }, transport: recorder, media: fakeMic, manual: true }, o || {})); }
  function peer(id, x, y, o) {               // a classmate at (x, y); o overrides presence fields (vc: 1 = in voice by default)
    T.peer(id, { cafe: Object.assign({ v: 2, n: id.replace(/^peer-/, ''), l: {}, x, y, s: 'idle', seat: null, bed: null, d: 0, mode: 'c', rank: 1, fm: 0, m: '', mt: 0, vc: 1 }, o || {}), g: null });
    const e = T.ents.get(id); e.x = e.tx = x; e.y = e.ty = y; e.path = []; return e;
  }
  function place(e, x, y) { e.x = e.tx = x; e.y = e.ty = y; e.path = []; }
  // walkable tile centres in a zone, and the one closest to being d tiles from (x, y)
  function tiles(zone) { const out = []; for (let i = 0; i < A.MW; i++) for (let j = 0; j < A.MH; j++) if (A.walk(i, j) && A.zoneAt(i + 0.5, j + 0.5).id === zone) out.push([i + 0.5, j + 0.5]); return out; }
  function at(list, x, y, d, used) {
    let best = null, bd = 1e9;
    for (const p of list) { if (used && used.has(p.join())) continue; const k = Math.abs(Math.hypot(p[0] - x, p[1] - y) - d); if (k < bd) { bd = k; best = p; } }
    if (best && used) used.add(best.join());
    return best;
  }
  function centre(list) {                    // the tile with the most room-mates within 9 tiles
    let best = list[0], bn = -1;
    for (const p of list) { let n = 0; for (const q of list) if (Math.hypot(p[0] - q[0], p[1] - q[1]) < 9) n++; if (n > bn) { bn = n; best = p; } }
    return best;
  }
  function longest() {                      // the loud room with the longest stretch, and one end of it
    let best = null;
    for (const z of ['cafe', 'lobby', 'garden', 'arcade', 'tabletop', 'hall', 'board']) {
      const L = tiles(z); if (!L.length) continue;
      const far = (p) => L.reduce((a, q) => (Math.hypot(q[0] - p[0], q[1] - p[1]) > Math.hypot(a[0] - p[0], a[1] - p[1]) ? q : a), p);
      const a = far(L[0]), d = Math.hypot(far(a)[0] - a[0], far(a)[1] - a[1]);
      if (!best || d > best.d) best = { z, L, a, d };
    }
    return best;
  }
  function clearPeers() { for (const e of [...T.ents.values()]) if (e.kind === 'peer') T.peerLeave(e.id); for (const e of [...T.ents.values()]) if (e.kind === 'peer' || e.kind === 'ghost') T.ents.delete(e.id); }

  /* ---------------------------------------------------------------- #voice */
  async function scVoice() {
    check('hiddenWithoutSupabase', !$('vcBtn') && SC.voice.available === false && !('vc' in T.presence().cafe));
    setup();
    const btn = $('vcBtn'), box = $('vcBox');
    check('buttonBeforeMessages', !!(box && box.nextElementSibling === $('dmBtn')));
    check('offByDefault', SC.voice.state === 'off' && btn.className === 'off' && !('vc' in T.presence().cafe) && !VT.micTrack);
    btn.click();
    check('joiningState', SC.voice.state === 'joining' && btn.disabled);
    await until(() => SC.voice.state === 'on');
    check('joined', SC.voice.state === 'on' && btn.className === 'live' && vc() === 1 && !!VT.micTrack && VT.micTrack.enabled && !$('vcX').hidden, VT.summary());
    key('m'); check('mMutes', SC.voice.muted && btn.className === 'muted' && vc() === 2 && !VT.micTrack.enabled);
    key('v'); check('holdVTalks', V.ptt && VT.micTrack.enabled && vc() === 1 && btn.className === 'live');
    key('v', true); check('releaseVMutesAgain', !V.ptt && !VT.micTrack.enabled && vc() === 2);
    btn.click(); check('clickUnmutes', !SC.voice.muted && VT.micTrack.enabled && vc() === 1);
    key('v'); check('vDoesNothingWhenLive', !V.ptt); key('v', true);
    T.setMode('focus', true); T.step(1 / 30, 2);
    check('focusPauses', SC.voice.paused === 'focus' && btn.className === 'dnd' && !VT.micTrack.enabled && VT.master._g === 0 && vc() === 2, VT.summary());
    key('m'); key('v'); check('focusKeepsMicOff', !VT.micTrack.enabled && !SC.voice.muted); key('v', true);
    T.setMode('chill', true); T.step(1 / 30, 2);
    check('chillResumes', SC.voice.paused === '' && btn.className === 'live' && VT.micTrack.enabled && VT.master._g === 1);
    const track = VT.micTrack;
    $('vcX').click();
    check('leave', SC.voice.state === 'off' && btn.className === 'off' && !('vc' in T.presence().cafe) && !VT.micTrack && track.readyState === 'ended' && $('vcX').hidden);
    btn.click(); await until(() => SC.voice.state === 'on');
    check('rejoin', SC.voice.state === 'on' && vc() === 1);
    T.render();
  }

  /* ---------------------------------------------------------------- #voicemic */
  async function scMic() {
    const toasts = () => [...document.querySelectorAll('.toast')].map((d) => d.textContent).join(' | ');
    setup({ media: () => Promise.reject(Object.assign(new Error('denied'), { name: 'NotAllowedError' })) });
    await SC.voice.join();
    check('deniedStaysOff', SC.voice.state === 'off' && $('vcBtn').className === 'off' && !('vc' in T.presence().cafe));
    check('deniedFriendly', /Allow it in your browser/.test(toasts()), toasts());
    setup({ media: () => Promise.reject(Object.assign(new Error('none'), { name: 'NotFoundError' })) });
    await SC.voice.join();
    check('noMicListens', SC.voice.state === 'on' && V.listen && vc() === 2 && /Listening/.test($('vcBtn').textContent) && /No microphone/.test(toasts()), VT.summary());
    key('m'); check('listenMNoCrash', SC.voice.state === 'on');
    SC.voice.leave();
    setup();                                 // a mic that works again
    await SC.voice.join();
    check('micAfterAll', SC.voice.state === 'on' && !V.listen && vc() === 1);
  }

  /* ---------------------------------------------------------------- #voicerange */
  async function scRange() {
    setup({ now: () => fakeNow });
    await SC.voice.join();
    clearPeers();
    const big = longest(), cafe = big.L, lib = tiles('library'), me = T.me, ZN = big.z;
    log('room', ZN, 'stretch', +big.d.toFixed(1));
    const c0 = big.a; place(me, c0[0], c0[1]);
    const aud = (p) => VT.audibility(c0[0], c0[1], p[0], p[1]);
    const near = at(cafe, c0[0], c0[1], 2), mid = at(cafe, c0[0], c0[1], 6), edge = at(cafe, c0[0], c0[1], 8.6);
    const far = at(cafe, c0[0], c0[1], 14);
    check('fullWithin3', aud(near) === 1 && VT.audibility(c0[0], c0[1], c0[0] + 3, c0[1]) === 1);
    check('fadesWithDistance', aud(mid) > 0.2 && aud(mid) < 0.9 && aud(edge) < aud(mid), [aud(mid), aud(edge)]);
    check('silentBy9', VT.audibility(c0[0], c0[1], c0[0] + 9.01, c0[1]) === 0 && aud(far) === 0);
    // another room right next door is silent
    let other = null, od = 1e9;
    for (let i = 0; i < A.MW; i++) for (let j = 0; j < A.MH; j++) {
      const x = i + 0.5, y = j + 0.5, d = Math.hypot(x - c0[0], y - c0[1]);
      if (A.walk(i, j) && A.zoneAt(x, y).id !== ZN && d < od) { od = d; other = [x, y]; }
    }
    check('otherRoomSilent', other && od < 9 && aud(other) === 0, [other, od]);
    // the library only carries a whisper
    const l0 = centre(lib), l1 = at(lib, l0[0], l0[1], 1.6), l2 = at(lib, l0[0], l0[1], 2.8), l3 = at(lib, l0[0], l0[1], 4);
    const la = (p) => VT.audibility(l0[0], l0[1], p[0], p[1]);
    check('libraryWhisper', A.zoneAt(l0[0], l0[1]).quiet && la(l1) === 1 && la(l2) > 0 && la(l2) < 1 && la(l3) === 0, [la(l1), la(l2), la(l3)]);
    // who gets connected
    const used = new Set([c0.join()]);
    const pNear = at(cafe, c0[0], c0[1], 2, used), pMid = at(cafe, c0[0], c0[1], 7, used), pFar = at(cafe, c0[0], c0[1], 12, used);
    const pSleep = at(cafe, c0[0], c0[1], 2.5, used), pFocus = at(cafe, c0[0], c0[1], 3, used), pNone = at(cafe, c0[0], c0[1], 3.5, used), pUp = at(cafe, c0[0], c0[1], 1.5, used);
    peer('peer-near', ...pNear); peer('peer-mid', ...pMid); peer('peer-far', ...pFar);
    peer('peer-other', ...other); peer('peer-sleep', ...pSleep).pose = 'sleep';
    peer('peer-focus', ...pFocus, { mode: 'f' }); peer('peer-novoice', ...pNone, { vc: 0 }); peer('peer-attic', ...pUp);
    const W = SC.world, floorAt = W.floorAt;
    W.floorAt = (x, y) => (Math.abs(x - pUp[0]) < 0.01 && Math.abs(y - pUp[1]) < 0.01 ? 1 : 0);
    try {
      const want = VT.plan().want.slice().sort();
      check('connectsOnlyHearable', want.join() === 'peer-mid,peer-near', want);
    } finally { if (floorAt) W.floorAt = floorAt; else delete W.floorAt; }
    // the 8 nearest
    clearPeers();
    const spots = []; for (let k = 0; k < 12; k++) spots.push(at(cafe, c0[0], c0[1], 1 + k * 0.6, used));
    spots.forEach((p, k) => peer('peer-c' + k, p[0], p[1]));
    const w2 = VT.plan().want, d2 = spots.map((p) => Math.hypot(p[0] - c0[0], p[1] - c0[1])).sort((a, b) => a - b);
    const maxIn = Math.max(...w2.map((id) => { const e = T.ents.get(id); return Math.hypot(e.x - c0[0], e.y - c0[1]); }));
    check('cap8Nearest', w2.length === 8 && maxIn <= d2[7] + 1e-9, [w2.length, maxIn, d2[7]]);
    // hysteresis: connect a little past the edge, keep a little longer, close after lingering out of range
    clearPeers(); sent.length = 0;
    const dir = (d) => { const p = at(cafe, c0[0], c0[1], d); return [p, Math.hypot(p[0] - c0[0], p[1] - c0[1])]; };
    const [pa, da] = dir(9.5);
    const e = peer('peer-edge', pa[0], pa[1]);
    VT.tick();
    const c = VT.conns.get('peer-edge');
    check('connectsNearEdge', !!c && da > 9 && da <= 10, da);
    if (c) c.up = true;                       // pretend the call went through (no second browser here)
    let flaps = 0;
    for (let k = 0; k < 12; k++) {           // walking back and forth along the edge
      const [p] = dir(k % 2 ? 9.4 : 11.4); place(e, p[0], p[1]); fakeNow += 900; VT.tick();
      if (VT.conns.get('peer-edge') !== c) flaps++;
    }
    check('noFlapAlongEdge', flaps === 0 && !c.closed, flaps);
    const [pout] = dir(13.5); place(e, pout[0], pout[1]);
    fakeNow += 400; VT.tick(); const stillOpen = !c.closed;
    fakeNow += 3000; VT.tick(); const lingered = !c.closed;
    fakeNow += 1500; VT.tick();
    check('closesAfterLinger', stillOpen && lingered && c.closed && !VT.conns.has('peer-edge') && sent.some((m) => m.t === 'bye' && m.to === 'peer-edge' && m.why === 'range'));
    // switching to Focus, falling asleep or leaving voice ends their call
    place(e, pNear[0], pNear[1]); VT.tick();
    const c2 = VT.conns.get('peer-edge'); if (c2) c2.up = true;
    peer('peer-edge', pNear[0], pNear[1], { mode: 'f' }); VT.tick();
    const byFocus = !!c2 && c2.closed;
    peer('peer-edge', pNear[0], pNear[1]); VT.tick();
    const c3 = VT.conns.get('peer-edge');
    peer('peer-edge', pNear[0], pNear[1], { vc: 0 }); fakeNow += 8000; VT.tick();
    check('closesOnFocusOrLeave', byFocus && !!c3 && c3.closed && !VT.conns.has('peer-edge'));
    // my own Focus mode closes everything and stops new calls
    peer('peer-edge', pNear[0], pNear[1]); VT.tick();
    const hadOne = VT.conns.size === 1;
    T.setMode('focus', true); T.step(1 / 30, 1); VT.tick();
    check('myFocusClosesAll', hadOne && VT.conns.size === 0 && VT.plan().want.length === 0);
    T.setMode('chill', true); T.step(1 / 30, 1); VT.tick();
    check('chillReconnects', VT.conns.size === 1);
    // an offer from someone out of range is turned down; from someone in range it is answered
    peer('peer-x', ...at(cafe, c0[0], c0[1], 16, used));
    VT.onSignal({ v: 1, fr: 'peer-x', to: T.myPeer, sid: 'abc', t: 'desc', desc: { type: 'offer', sdp: 'v=0' } });
    check('refusesFarOffer', !VT.conns.has('peer-x') && sent.some((m) => m.to === 'peer-x' && m.t === 'bye'));
    VT.onSignal({ v: 1, fr: 'bad id!', to: T.myPeer, sid: 'abc', t: 'desc', desc: { type: 'offer', sdp: 'v=0' } });
    VT.onSignal({ v: 1, fr: 'peer-x', to: 'someone-else', sid: 'abc', t: 'desc', desc: { type: 'offer', sdp: 'v=0' } });
    VT.onSignal(null); VT.onSignal({ t: 'ice', fr: 'peer-near', to: T.myPeer, sid: 'q', c: 'nope' });
    check('ignoresJunk', !VT.conns.has('bad id!') && !VT.conns.has('peer-x'));
    await sleep(300);
    check('sendsOffers', sent.some((m) => m.t === 'desc' && m.desc && m.desc.type === 'offer' && m.to === 'peer-edge' && m.fr === T.myPeer));
    SC.voice.leave('quiet');
    check('leaveClosesAll', VT.conns.size === 0 && sent.some((m) => m.t === 'bye' && m.why === 'leave'));
  }

  /* ---------------------------------------------------------------- #voicecard */
  async function scCard() {
    setup();
    await SC.voice.join();
    clearPeers();
    const cafe = tiles('cafe'), c0 = centre(cafe), me = T.me, used = new Set([c0.join()]);
    place(me, c0[0], c0[1]);
    const p1 = at(cafe, c0[0], c0[1], 2.2, used), p2 = at(cafe, c0[0], c0[1], 3.5, used);
    const lena = peer('peer-lena', p1[0], p1[1], { n: 'Lena' }), sam = peer('peer-sam', p2[0], p2[1], { n: 'Sam', vc: 0 });
    VT.tick();
    const c = VT.conns.get('peer-lena');
    check('dialsLena', !!c);
    T.openCard(sam);
    check('noRowWhenNotInVoice', $('vcCard').hidden);
    T.closeCard(); T.openCard(lena);
    const row = $('vcCard');
    check('rowOnCard', !row.hidden && $('vcVol').value === '100' && $('vcMute').textContent === 'Mute' && /Connecting/.test($('vcCardSt').textContent), $('vcCardSt').textContent);
    // pretend the call is up and Lena is talking
    c.up = true; c.lvl = 0.08;
    VT.updateGains(); VT.renderCard();
    check('statusTalking', /Talking/.test($('vcCardSt').textContent), $('vcCardSt').textContent);
    const vol = $('vcVol'); vol.value = '50'; vol.dispatchEvent(new Event('input'));
    check('volumeSet', VT.prefOf(lena).vol === 0.5 && /50%/.test(row.textContent));
    $('vcMute').click();
    check('muteForMe', VT.prefOf(lena).mute && $('vcMute').getAttribute('aria-pressed') === 'true' && $('vcVol').disabled && !SC.voice.speaking(lena));
    $('vcMute').click();
    check('unmute', !VT.prefOf(lena).mute && SC.voice.speaking(lena));
    T.closeCard(); T.openCard(lena);
    check('remembersVolume', $('vcVol').value === '50');
    lena.voice.muted = true; c.lvl = 0;
    T.peer('peer-lena', { cafe: { v: 2, n: 'Lena', l: {}, x: p1[0], y: p1[1], s: 'idle', mode: 'c', rank: 1, fm: 0, vc: 2 }, g: null });
    place(lena, p1[0], p1[1]); VT.renderCard();
    check('theirMicMuted', /muted/.test($('vcCardSt').textContent), $('vcCardSt').textContent);
    T.peer('peer-lena', { cafe: { v: 2, n: 'Lena', l: {}, x: p1[0], y: p1[1], s: 'idle', mode: 'c', rank: 1, fm: 0, vc: 1 }, g: null });
    place(lena, p1[0], p1[1]); c.lvl = 0.08;
    check('inVoiceApi', SC.voice.inVoice(lena) && SC.voice.inVoice(me) && !SC.voice.inVoice(sam));
    // markers: me talking, Lena talking, Sam not in voice
    V.micLvl = 0.1;
    const mm = VT.markerOf(me), ml = VT.markerOf(lena), ms = VT.markerOf(sam);
    check('markers', mm && mm.speaking && ml && ml.speaking && ms === null, [mm, ml, ms]);
    T.setZoom(3); T.skip(2);                  // let the camera catch up, then freeze the levels for the screenshot
    c.up = true; c.aud = 1; c.lvl = 0.08; V.micLvl = 0.1; T.render();
  }

  /* ---------------------------------------------------------------- #voicertc: one side of the real WebRTC test.
     test/tools/voice-rtc.mjs opens two of these (?id=pA&other=pB and the reverse) in one Chrome with a fake mic and
     drives them through window.vcrtc. Signaling goes over a BroadcastChannel, audio over real RTCPeerConnections. */
  function scRtc() {
    const q = new URLSearchParams(location.search), id = q.get('id'), other = q.get('other'), room = 'rtc' + (q.get('room') || '');
    const sends = [];
    if (q.get('tr') === 'supa') {           // the production transport on a stand-in Supabase client (BroadcastChannel inside)
      const client = {
        channel(name, o) {
          const bc = new BroadcastChannel('fake-supa:' + name), subs = [];
          const ch = {
            name, opts: o, bc,
            on(type, f, cb) { if (type === 'broadcast') subs.push([f.event, cb]); return ch; },
            subscribe(cb) { setTimeout(() => cb('SUBSCRIBED'), 40); return ch; },
            send(m) { sends.push(Date.now()); bc.postMessage({ event: m.event, payload: m.payload }); return Promise.resolve('ok'); },
          };
          bc.onmessage = (ev) => { for (const [e, cb] of subs) if (e === ev.data.event) cb({ type: 'broadcast', event: e, payload: ev.data.payload }); };
          window.__vcChannel = name;
          return ch;
        },
        removeChannel(ch) { ch.bc.close(); },
      };
      VT.setup({ net: { room, id, config: {}, client: () => Promise.resolve(client) } });
    } else VT.setup({ net: { room, id, config: {} }, transport: 'broadcast' });
    const burst = () => { let m = 0; for (let i = 0, j = 0; i < sends.length; i++) { while (sends[i] - sends[j] >= 1000) j++; m = Math.max(m, i - j + 1); } return m; };
    const big = longest(), a = big.a, used = new Set([a.join()]);
    const spots = { near: [a, at(big.L, a[0], a[1], 2, used)], far: at(big.L, a[0], a[1], 15, used) };
    const mine = id < other ? 0 : 1;
    const max = {};
    setInterval(() => {
      for (const c of VT.conns.values()) max[c.id] = Math.max(max[c.id] || 0, c.lvl);
      max.me = Math.max(max.me || 0, V.micLvl);
    }, 50);
    let otherPres = { mode: 'c', vc: 1 };
    const keepMe = () => { const p = spots.near[mine]; if (Math.hypot(T.me.x - p[0], T.me.y - p[1]) > 0.01 && !window.vcrtc.away) place(T.me, p[0], p[1]); };
    window.vcrtc = {
      away: false,
      start() { place(T.me, ...spots.near[mine]); peer(other, ...spots.near[1 - mine], otherPres); setInterval(keepMe, 200); return 'ok'; },
      join: () => SC.voice.join().then(() => SC.voice.state),
      me(where) { this.away = where === 'far'; const p = this.away ? spots.far : spots.near[mine]; place(T.me, p[0], p[1]); return 'ok'; },
      other(where, o) { if (o) otherPres = Object.assign(otherPres, o); const p = where === 'far' ? spots.far : spots.near[1 - mine]; peer(other, p[0], p[1], otherPres); return 'ok'; },
      mode(m) { T.setMode(m, true); return 'ok'; },
      leave() { SC.voice.leave(); return SC.voice.state; },
      reset() { for (const k of Object.keys(max)) delete max[k]; return 'ok'; },
      state() {
        const s = VT.summary();
        return JSON.stringify({ st: s.st, paused: s.paused, mic: s.mic, master: s.master, actx: VT.actx && VT.actx.state, conns: s.conns, max,
          audio: document.querySelectorAll('#vcAudio audio').length, hidden: document.hidden, ch: window.__vcChannel || '', sent: sends.length, burst: burst() });
      },
    };
    log('rtc-ready', id);
  }

  (async () => {
    try {
      if (H === 'voicertc') { scRtc(); return; }
      if (!VT) { console.error('DRIVE fail no SC.voice._test'); return; }
      T.keepToasts(true);
      if (H === 'voice') await scVoice();
      else if (H === 'voicemic') await scMic();
      else if (H === 'voicerange') await scRange();
      else if (H === 'voicecard') await scCard();
      else return;
      log(fails ? 'voice-failures ' + fails : 'voice-all-pass', H);
    } catch (e) { console.error('DRIVE fail ' + (e && e.stack || e)); }
  })();
})();
