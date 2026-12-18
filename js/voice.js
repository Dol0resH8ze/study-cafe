/* Study Cafe: voice chat (owner: VOICE agent).
   Proximity voice over WebRTC: audio only, peer to peer in a small mesh.
   - You hear the people near you in the same room, louder the closer they are (full within 3 tiles, silent by 9).
     Quiet rooms (zone.quiet: the library, the dorm) only carry a whisper: about 2 tiles, the same table.
   - Sleeping students, students on another floor (SC.world.floorAt) and anyone in Focus mode are never connected.
     Focus mode is do not disturb: your own mic goes off and every voice goes silent.
   - At most the 8 nearest people are connected. A connection opens when someone comes into range and closes once
     they have been out of range for a few seconds, so walking along a doorway doesn't flap.
   Signaling: its own broadcast channel (Supabase Realtime 'studycafe-voice:<room>', or a BroadcastChannel in tests),
   messages addressed by peer id (SC.net.id), "perfect negotiation" so offers that cross resolve. Presence key 'vc' is
   1 (mic on) or 2 (muted / listening) while you are in voice, so people only connect to people who joined.
   Without Supabase (inside Claude, test pages) the voice UI is hidden and nothing runs.
   UI: a mic button in the top bar (off until clicked), M mutes, hold V to talk while muted, a marker and sound bars
   above heads (levels measured locally with an AnalyserNode, no extra traffic), volume / mute on the person card.
   API: SC.voice = { available, state, muted, join(), leave(), toggleMute(), setMuted(b), inVoice(e), speaking(e),
   transports }; main.js calls the 'card' hook when the person card opens. */
window.SC = window.SC || {};
(function (SC) {
  'use strict';
  if (!SC.mods) return;

  /* ------------------------------------------------------------------ tuning */
  const FULL = 3, FAR = 9;                   // normal rooms: full volume within 3 tiles, silent from 9
  const Q_FULL = 2.2, Q_FAR = 3.2;           // quiet rooms: a whisper (people at the same table)
  const CONNECT_SLACK = 1, KEEP_SLACK = 3;   // connect a little before you can hear them, keep a little after
  const LINGER = 4000;                       // ms out of range before a connection closes
  const CAP = 8, HARD_CAP = 10;              // connect to the 8 nearest, never hold more than 10
  const TICK = 400, WATCHDOG = 15000, DOWN_MAX = 8000, HIDDEN_MAX = 20 * 60000, VOICE_GRACE = 6000;
  const SPEAK = 0.012;                       // RMS level that counts as talking
  const STUN = [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun.cloudflare.com:3478' }];
  const ID_RE = /^[A-Za-z0-9_-]{1,80}$/;
  const K_PREF = 'studycafe.v5.voice';

  /* ------------------------------------------------------------------ state */
  let api = null;                            // SC.main.api
  let net = null;                            // SC.net, or null: no voice at all
  let opts = {};                             // test overrides: { transport, media, PC, now, manual }
  const V = { st: 'off', muted: false, ptt: false, listen: false, paused: '', hiddenAt: 0, leftHidden: false,
    micLvl: 0, cardId: '', acc: 0, gacc: 0, uacc: 0, uiKey: '', cardKey: '', toldFail: new Set() };
  const conns = new Map();                   // peer id -> connection
  const cool = new Map();                    // peer id -> { until, fails }: don't dial them before 'until'
  const prefs = new Map();                   // 'u:<uid>' | 'p:<peer id>' -> { vol, mute }
  const rates = new Map();                   // peer id -> { t, n } signaling messages per 5 s
  const DEF = Object.freeze({ vol: 1, mute: false });
  let actx = null, master = null, sink = null, silent = null;
  let micStream = null, micTrack = null, micSrc = null, micAn = null, mbuf = null;
  let transport = null, timer = 0, joinSeq = 0, els = null, card = null, holderEl = null, listening = false;

  const now = () => (opts.now ? opts.now() : Date.now());
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const rid = () => Math.random().toString(36).slice(2, 10);
  const toast = (t, k) => { if (api) api.toast(t, k); };
  const logged = new Set();
  function log(tag, e) {                     // WebRTC hiccups are normal (glare, stale candidates): note each kind once
    if (logged.has(tag)) return; logged.add(tag);
    try { console.warn('[voice] ' + tag + ': ' + (e && (e.name + ' ' + e.message) || e)); } catch (_) { /* */ }
  }
  const supported = () => !!(opts.PC || (window.RTCPeerConnection && navigator.mediaDevices && navigator.mediaDevices.getUserMedia)) &&
    !!(window.AudioContext || window.webkitAudioContext);

  /* ------------------------------------------------------------------ rules: who can hear whom */
  function floorOf(x, y) {
    const w = SC.world; if (!w || typeof w.floorAt !== 'function') return 0;
    try { return w.floorAt(x, y) | 0; } catch (e) { return 0; }
  }
  function zoneOf(x, y) { const z = api && api.zoneAt(x, y); return z && typeof z === 'object' ? z : { id: '', quiet: false }; }
  // how loud someone at (bx, by) is for someone at (ax, ay): 0..1
  function audibility(ax, ay, bx, by) {
    if (floorOf(ax, ay) !== floorOf(bx, by)) return 0;
    const za = zoneOf(ax, ay); if (za.id !== zoneOf(bx, by).id) return 0;
    const d = Math.hypot(ax - bx, ay - by), full = za.quiet ? Q_FULL : FULL, far = za.quiet ? Q_FAR : FAR;
    if (d <= full) return 1;
    if (d >= far) return 0;
    return 0.5 + 0.5 * Math.cos(Math.PI * (d - full) / (far - full));
  }
  // same room and floor, within the audible edge plus some slack (for connecting before you can hear them)
  function inRange(ax, ay, bx, by, slack) {
    if (floorOf(ax, ay) !== floorOf(bx, by)) return false;
    const za = zoneOf(ax, ay); if (za.id !== zoneOf(bx, by).id) return false;
    return Math.hypot(ax - bx, ay - by) <= (za.quiet ? Q_FAR : FAR) + slack;
  }
  function posOf(e) {
    if (!e) return null;
    // a hidden tab doesn't animate walkers, so use where peers last said they are
    const p = e !== api.me && document.hidden && isFinite(e.tx) && isFinite(e.ty) ? [e.tx, e.ty] : [e.x, e.y];
    return isFinite(p[0]) && isFinite(p[1]) ? p : null;
  }
  const peerIn = (e) => !!(e && e.kind === 'peer' && e.voice && e.voice.on && ID_RE.test(e.id));
  const reachable = (e) => peerIn(e) && e.pose !== 'sleep' && e.mode !== 'focus';
  function pausedWhy() {
    const me = api && api.me;
    if (!me) return 'away';
    if (api.mode === 'focus') return 'focus';
    if (me.pose === 'sleep' || api.sleptOpen) return 'sleep';
    return '';
  }
  const micLive = () => V.st === 'on' && !V.listen && !V.paused && (!V.muted || V.ptt);

  /* ------------------------------------------------------------------ per-person volume */
  const keyOf = (e) => (e && e.uid ? 'u:' + String(e.uid).slice(0, 40) : 'p:' + (e ? String(e.id) : ''));
  const prefOf = (e) => prefs.get(keyOf(e)) || DEF;
  function setPref(e, p) {
    const k = keyOf(e), v = Object.assign({}, prefOf(e), p);
    v.vol = clamp(+v.vol || 0, 0, 1.5); v.mute = !!v.mute;
    if (v.vol === 1 && !v.mute) prefs.delete(k); else prefs.set(k, v);
    if (k.startsWith('u:')) savePrefs();     // signed-in classmates: remember it on this account
  }
  function loadPrefs() {
    const o = SC.store ? SC.store.get(K_PREF, null) : null;
    if (!o || typeof o.p !== 'object' || !o.p) return;
    for (const k of Object.keys(o.p).slice(0, 80)) {
      const a = o.p[k];
      if (Array.isArray(a) && isFinite(+a[0])) prefs.set('u:' + k.slice(0, 40), { vol: clamp(+a[0], 0, 1.5), mute: !!a[1] });
    }
  }
  function savePrefs() {
    if (!SC.store) return;
    const p = {};
    for (const [k, v] of prefs) if (k.startsWith('u:')) p[k.slice(2)] = [Math.round(v.vol * 100) / 100, v.mute ? 1 : 0];
    SC.store.set(K_PREF, { p });
  }

  /* ------------------------------------------------------------------ audio */
  function audioUp() {                       // call from a click: browsers only start audio after a user gesture
    if (!actx) {
      const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
      try { actx = new AC({ latencyHint: 'interactive' }); } catch (e) { try { actx = new AC(); } catch (_) { actx = null; return; } }
      master = actx.createGain(); master.gain.value = 1; master.connect(actx.destination);
      sink = actx.createGain(); sink.gain.value = 0; sink.connect(actx.destination);    // keeps analysers running, silently
    }
    if (actx.state !== 'running') { const p = actx.resume(); if (p && p.catch) p.catch(() => {}); }
  }
  function holder() {
    if (!holderEl) { holderEl = document.createElement('div'); holderEl.id = 'vcAudio'; holderEl.hidden = true; document.body.append(holderEl); }
    return holderEl;
  }
  function setMic(stream) {
    stopMic();
    micStream = stream; micTrack = stream.getAudioTracks()[0] || null;
    if (micTrack) micTrack.addEventListener('ended', onMicEnded);
    if (actx && micTrack) {
      try { micSrc = actx.createMediaStreamSource(stream); micAn = actx.createAnalyser(); micAn.fftSize = 512; micSrc.connect(micAn); micAn.connect(sink); mbuf = new Float32Array(micAn.fftSize); } catch (e) { log('mic', e); }
    }
    applyMic();
  }
  function stopMic() {
    if (micTrack) micTrack.removeEventListener('ended', onMicEnded);
    if (micStream) for (const t of micStream.getTracks()) { try { t.stop(); } catch (e) { /* */ } }
    try { if (micSrc) micSrc.disconnect(); if (micAn) micAn.disconnect(); } catch (e) { /* */ }
    micStream = micTrack = micSrc = micAn = null; V.micLvl = 0;
  }
  function onMicEnded() {
    if (V.st === 'off' || V.listen) return;
    leave('quiet');
    toast('Your microphone stopped, so you left voice chat. Click Voice to join again.');
  }
  function silentStream() {                  // listening without a mic: send silence so every connection looks the same
    if (!silent && actx && actx.createMediaStreamDestination) silent = actx.createMediaStreamDestination().stream;
    return silent;
  }
  function applyMic() { const live = micLive(); if (micTrack && micTrack.enabled !== live) micTrack.enabled = live; }
  function rms(an, buf) {
    an.getFloatTimeDomainData(buf);
    let s = 0; for (let i = 0; i < buf.length; i++) s += buf[i] * buf[i];
    return Math.sqrt(s / buf.length);
  }
  const follow = (lvl, r) => (r > lvl ? lvl + (r - lvl) * 0.6 : lvl * 0.82);
  function sampleLevels() {
    if (micAn && mbuf) V.micLvl = micLive() ? follow(V.micLvl, rms(micAn, mbuf)) : 0;
    for (const c of conns.values()) if (c.an && c.buf) c.lvl = follow(c.lvl, rms(c.an, c.buf));
  }
  const disp = (lvl) => clamp((20 * Math.log10(Math.max(lvl, 1e-5)) + 46) / 30, 0.15, 1);   // level -> 0..1 for the bars
  function updateGains() {
    const me = api && api.me, mp = me && posOf(me);
    if (master && actx) {
      const mg = V.st === 'on' && !V.paused ? 1 : 0;
      if (master._g !== mg) { master._g = mg; master.gain.setTargetAtTime(mg, actx.currentTime, 0.04); }
    }
    for (const c of conns.values()) {
      const e = api.ents.get(c.id), p = posOf(e);
      c.aud = mp && p ? audibility(mp[0], mp[1], p[0], p[1]) : 0;
      if (!c.gain || !actx) continue;
      const pr = prefOf(e), g = c.aud * (pr.mute ? 0 : pr.vol);
      if (Math.abs(g - c.g) > 0.004) { c.g = g; c.gain.gain.setTargetAtTime(g, actx.currentTime, 0.12); }
    }
  }

  /* ------------------------------------------------------------------ signaling transports */
  // A transport is made with (net, onMessage, onState) and returns { send(msg), close() }. onState('ready') once
  // messages flow, 'down' / 'error' when they don't. Messages carry 'to'; a transport only passes on ours.
  const transports = {
    supabase(n, onMsg, onState) {
      let ch = null, cl = null, ready = false, closed = false, tokens = 8, last = Date.now(), pumpT = 0;
      const q = [];
      const out = (m) => { const r = ch.send({ type: 'broadcast', event: 'sig', payload: m }); if (r && r.catch) r.catch(() => {}); };
      const pump = () => {                   // at most ~8 messages a second: the room shares this socket's rate limit
        pumpT = 0; if (!ready || !ch || closed) return;
        const t = Date.now(); tokens = Math.min(8, tokens + (t - last) * 0.008); last = t;
        while (q.length && tokens >= 1) { tokens -= 1; out(q.shift()); }
        if (q.length) pumpT = setTimeout(pump, 130);
      };
      Promise.resolve().then(() => n.client()).then((client) => {
        if (closed) return;
        cl = client;
        ch = client.channel('studycafe-voice:' + n.room, { config: { broadcast: { self: false, ack: false } } });
        ch.on('broadcast', { event: 'sig' }, (m) => { const p = m && m.payload; if (!closed && p && p.to === n.id) onMsg(p); });
        ch.subscribe((status) => {
          if (closed) return;
          if (status === 'SUBSCRIBED') { ready = true; onState('ready'); pump(); }
          else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') { ready = false; onState('down'); }
        });
      }).catch(() => { if (!closed) onState('error'); });
      return {
        send(m) { if (closed) return; q.push(m); if (q.length > 300) q.shift(); if (!pumpT) pump(); },
        close() {
          if (closed) return;
          if (ready && ch) for (const m of q.splice(0)) out(m);      // the last goodbyes go out right away
          closed = true; clearTimeout(pumpT);
          setTimeout(() => { try { if (cl && ch) cl.removeChannel(ch); } catch (e) { /* */ } }, 300);
        },
      };
    },
    broadcast(n, onMsg, onState) {           // same-browser tabs (tests, demos)
      const bc = new BroadcastChannel('studycafe-voice:' + n.room);
      let closed = false;
      bc.onmessage = (ev) => { const p = ev.data; if (!closed && p && p.to === n.id) onMsg(p); };
      setTimeout(() => { if (!closed) onState('ready'); }, 0);
      return { send(m) { if (!closed) { try { bc.postMessage(m); } catch (e) { /* */ } } }, close() { closed = true; bc.close(); } };
    },
  };
  function openTransport(seq) {
    return new Promise((ok, bad) => {
      const k = opts.transport || net.voiceTransport || 'supabase', make = typeof k === 'function' ? k : transports[k];
      if (typeof make !== 'function') { bad(new Error('no transport')); return; }
      let done = false;
      const to = setTimeout(() => { if (!done) { done = true; bad(new Error('timeout')); } }, 12000);
      const tr = make(net, (m) => { if (transport === tr) tryf('signal', () => onSignal(m)); }, (s) => {
        if (done) return;
        if (s === 'ready') { done = true; clearTimeout(to); ok(tr); } else if (s === 'error' || s === 'down') { done = true; clearTimeout(to); bad(new Error(s)); }
      });
      if (seq !== joinSeq) { tr.close(); return; }
      transport = tr;
    });
  }
  function tryf(tag, f) { try { return f(); } catch (e) { log(tag, e); return undefined; } }
  function sendTo(id, msg) { if (transport) transport.send(Object.assign({ v: 1, fr: net.id, to: id }, msg)); }
  const sig = (c, msg) => sendTo(c.id, Object.assign({ sid: c.sid }, msg));
  function rateOk(id) {
    const t = now(); let r = rates.get(id);
    if (!r || t - r.t > 5000) { r = { t, n: 0 }; rates.set(id, r); }
    return ++r.n <= 60;
  }

  /* ------------------------------------------------------------------ connections */
  function iceServers() {
    const out = STUN.slice(), cfg = (net && net.config) || window.CAFE_CONFIG || {};
    if (Array.isArray(cfg.iceServers)) {     // optional TURN server(s) from js/config.js for networks that block peer to peer
      for (const s of cfg.iceServers.slice(0, 6)) {
        if (!s || (typeof s.urls !== 'string' && !Array.isArray(s.urls))) continue;
        const o = { urls: s.urls };
        if (typeof s.username === 'string') o.username = s.username;
        if (typeof s.credential === 'string') o.credential = s.credential;
        out.push(o);
      }
    }
    return out;
  }
  async function sld(pc) {                   // implicit offer / answer, with a fallback for older browsers
    try { await pc.setLocalDescription(); } catch (e) {
      if (!e || e.name !== 'TypeError') throw e;
      await pc.setLocalDescription(pc.signalingState === 'have-remote-offer' ? await pc.createAnswer() : await pc.createOffer());
    }
  }
  const descOf = (d) => ({ type: d.type, sdp: d.sdp });
  function makeConn(id) {
    const PC = opts.PC || window.RTCPeerConnection;
    const pc = new PC({ iceServers: iceServers() });
    const c = { id, pc, sid: rid(), rsid: '', polite: String(net.id) > String(id), making: false, ignore: false, ansPending: false,
      born: now(), up: false, downSince: 0, outSince: 0, closed: false, cq: [], cqT: 0, early: [], sender: null,
      stream: null, audio: null, src: null, an: null, buf: null, gain: null, g: -1, aud: 0, lvl: 0, glare: 0 };
    const st = micStream || silentStream(), tr = micTrack || (st && st.getAudioTracks()[0]);
    try { if (tr) c.sender = pc.addTrack(tr, st); else pc.addTransceiver('audio', { direction: 'recvonly' }); } catch (e) { log('addTrack', e); }
    pc.onnegotiationneeded = async () => {
      if (c.closed) return;
      try { c.making = true; await sld(pc); if (!c.closed) sig(c, { t: 'desc', desc: descOf(pc.localDescription) }); } catch (e) { log('offer', e); } finally { c.making = false; }
    };
    pc.onicecandidate = (ev) => { if (ev.candidate && ev.candidate.candidate) queueCand(c, ev.candidate); };
    pc.ontrack = (ev) => attach(c, ev);
    pc.onconnectionstatechange = () => connState(c);
    pc.oniceconnectionstatechange = () => connState(c);
    return c;
  }
  function openConn(id) { const c = makeConn(id); conns.set(id, c); return c; }
  function queueCand(c, cand) {              // send candidates in small batches, not one message each
    if (c.closed) return;
    c.cq.push({ c: cand.candidate, m: cand.sdpMid, i: cand.sdpMLineIndex });
    if (!c.cqT) c.cqT = setTimeout(() => { c.cqT = 0; if (c.closed || !c.cq.length) return; sig(c, { t: 'ice', c: c.cq.splice(0, 20) }); if (c.cq.length) queueCand(c, { candidate: '' }); }, 120);
  }
  // "perfect negotiation": the polite side gives way when both sides send an offer at the same time
  async function onDesc(c, desc) {
    const pc = c.pc;
    try {
      const ready = !c.making && (pc.signalingState === 'stable' || c.ansPending);
      const collision = desc.type === 'offer' && !ready;
      if (collision) c.glare++;
      c.ignore = !c.polite && collision;
      if (c.ignore) return;
      c.ansPending = desc.type === 'answer';
      await pc.setRemoteDescription(desc);
      c.ansPending = false;
      if (c.closed) return;
      const early = c.early.splice(0);
      for (const q of early) if (q.sid === c.rsid) addCand(c, q.cand, q.sid);
      if (desc.type === 'offer') { await sld(pc); if (!c.closed) sig(c, { t: 'desc', desc: descOf(pc.localDescription) }); }
    } catch (e) { c.ansPending = false; if (!c.closed) log('desc', e); }
  }
  function addCand(c, cand, sid) {
    if (!c.pc.remoteDescription || c.ansPending) { c.early.push({ cand, sid }); if (c.early.length > 60) c.early.shift(); return; }
    const p = c.pc.addIceCandidate(cand); if (p && p.catch) p.catch(() => {});   // stale candidates after a glare are expected
  }
  function connState(c) {
    if (c.closed) return;
    const pc = c.pc, st = pc.connectionState || pc.iceConnectionState;
    if (st === 'connected' || st === 'completed') {
      c.downSince = 0;
      if (!c.up) { c.up = true; const cd = cool.get(c.id); if (cd) cd.fails = 0; V.toldFail.delete(c.id); }
    } else if (st === 'disconnected') { if (!c.downSince) c.downSince = now(); }
    else if (st === 'failed') { closeConn(c, 'retry'); backoff(c.id); }
  }
  function attach(c, ev) {
    if (c.closed || !ev.track || ev.track.kind !== 'audio') return;
    const stream = (ev.streams && ev.streams[0]) || new MediaStream([ev.track]);
    if (c.stream === stream) return;
    detach(c); c.stream = stream;
    // Chrome only feeds a remote WebRTC stream into Web Audio while a media element plays it, so play it muted
    const a = document.createElement('audio'); a.muted = true; a.autoplay = true; a.setAttribute('playsinline', ''); a.srcObject = stream;
    holder().append(a); c.audio = a;
    const p = a.play(); if (p && p.catch) p.catch(() => {});
    if (!actx) return;
    try {
      c.src = actx.createMediaStreamSource(stream);
      c.an = actx.createAnalyser(); c.an.fftSize = 512; c.buf = new Float32Array(c.an.fftSize);
      c.gain = actx.createGain(); c.gain.gain.value = 0; c.g = 0;
      c.src.connect(c.an); c.an.connect(sink); c.src.connect(c.gain); c.gain.connect(master);
    } catch (e) { log('audio', e); }
    updateGains();
  }
  function detach(c) {
    try { if (c.src) c.src.disconnect(); if (c.an) c.an.disconnect(); if (c.gain) c.gain.disconnect(); } catch (e) { /* */ }
    if (c.audio) { try { c.audio.pause(); c.audio.srcObject = null; } catch (e) { /* */ } c.audio.remove(); }
    c.stream = c.audio = c.src = c.an = c.gain = c.buf = null; c.g = -1; c.lvl = 0;
  }
  function closeConn(c, why) {
    if (c.closed) return;
    c.closed = true;
    if (why) sig(c, { t: 'bye', why });
    clearTimeout(c.cqT); detach(c);
    const pc = c.pc;
    pc.onnegotiationneeded = pc.onicecandidate = pc.ontrack = pc.onconnectionstatechange = pc.oniceconnectionstatechange = null;
    try { pc.close(); } catch (e) { /* */ }
    if (conns.get(c.id) === c) conns.delete(c.id);
  }
  function setCool(id, ms) { const cd = cool.get(id) || { until: 0, fails: 0 }; cd.until = Math.max(cd.until, now() + ms); cool.set(id, cd); }
  function backoff(id) {                     // failed to connect: wait longer each time (3 s, 6 s, 12 s ... 60 s)
    const cd = cool.get(id) || { until: 0, fails: 0 };
    cd.fails++; cd.until = now() + Math.min(60000, 3000 * Math.pow(2, cd.fails - 1)); cool.set(id, cd);
    const e = api.ents.get(id);
    if (cd.fails >= 3 && e && !V.toldFail.has(id)) {
      V.toldFail.add(id);
      toast('Voice can\'t reach ' + e.name + '. Some school or phone networks block voice chat.');
    }
  }
  // can this person call me? (looser than who I call myself, so small differences in where we see each other don't matter)
  function acceptable(e) {
    if (V.st !== 'on' || V.paused || !e || e.kind !== 'peer' || !ID_RE.test(e.id) || e.pose === 'sleep' || e.mode === 'focus') return false;
    if (conns.size >= HARD_CAP) return false;
    const mp = posOf(api.me), p = posOf(e);
    return !!(mp && p && inRange(mp[0], mp[1], p[0], p[1], KEEP_SLACK + 1));
  }
  function onSignal(m) {
    if (V.st !== 'on' || !m || typeof m !== 'object' || m.to !== net.id) return;
    if (typeof m.fr !== 'string' || !ID_RE.test(m.fr) || m.fr === net.id || typeof m.sid !== 'string' || m.sid.length > 24) return;
    if (!rateOk(m.fr)) return;
    const id = m.fr;
    let c = conns.get(id);
    if (m.t === 'bye') {
      if (c && (!c.rsid || c.rsid === m.sid || m.sid === '-')) { closeConn(c, null); setCool(id, m.why === 'full' ? 15000 : 5000); }
      return;
    }
    if (m.t === 'desc') {
      const d = m.desc;
      if (!d || typeof d !== 'object' || (d.type !== 'offer' && d.type !== 'answer') || typeof d.sdp !== 'string' || d.sdp.length > 20000) return;
      if (c && c.rsid && c.rsid !== m.sid) {           // they started a fresh connection
        if (d.type !== 'offer') return;
        closeConn(c, null); c = null;
      }
      if (!c) {
        if (d.type !== 'offer') return;
        if (!acceptable(api.ents.get(id))) { sendTo(id, { t: 'bye', sid: '-', why: conns.size >= HARD_CAP ? 'full' : 'range' }); return; }
        c = openConn(id);
      }
      c.rsid = m.sid;
      onDesc(c, { type: d.type, sdp: d.sdp });
      return;
    }
    if (m.t === 'ice') {
      if (!c || (c.rsid && c.rsid !== m.sid) || !Array.isArray(m.c)) return;
      for (const q of m.c.slice(0, 40)) {
        if (!q || typeof q.c !== 'string' || !q.c || q.c.length > 600) continue;
        const cand = { candidate: q.c, sdpMid: typeof q.m === 'string' ? q.m.slice(0, 16) : null, sdpMLineIndex: Number.isInteger(q.i) && q.i >= 0 && q.i < 16 ? q.i : null };
        if (cand.sdpMid == null && cand.sdpMLineIndex == null) cand.sdpMLineIndex = 0;
        addCand(c, cand, m.sid);
      }
    }
  }

  /* ------------------------------------------------------------------ the mesh: who to connect to */
  function plan() {
    const me = api.me, mp = me && posOf(me), list = [];
    if (mp && !V.paused) {
      for (const e of api.ents.values()) {
        if (!reachable(e)) continue;
        const p = posOf(e); if (!p) continue;
        list.push({ e, p, d: Math.hypot(p[0] - mp[0], p[1] - mp[1]) });
      }
      list.sort((a, b) => a.d - b.d);
    }
    const want = [], keep = new Set();
    for (const it of list) {
      if (keep.size < HARD_CAP && inRange(mp[0], mp[1], it.p[0], it.p[1], KEEP_SLACK)) keep.add(it.e.id);
      if (want.length < CAP && inRange(mp[0], mp[1], it.p[0], it.p[1], CONNECT_SLACK)) want.push(it.e.id);
    }
    return { want, keep };
  }
  function tick() {
    if (V.st !== 'on' || !api) return;
    const t = now();
    checkPaused();
    if (V.st !== 'on') return;
    if (document.hidden && V.hiddenAt && t - V.hiddenAt > HIDDEN_MAX) { V.leftHidden = true; leave('quiet'); return; }
    const { want, keep } = plan();
    for (const c of [...conns.values()]) {
      const e = api.ents.get(c.id);
      const inVoice = peerIn(e) || (e && e.kind === 'peer' && t - c.born < VOICE_GRACE);   // their presence may lag their offer
      if (V.paused || !e || !inVoice || e.pose === 'sleep' || e.mode === 'focus') { closeConn(c, 'gone'); continue; }
      if (keep.has(c.id) || (!peerIn(e) && inVoice)) c.outSince = 0;
      else if (!c.outSince) c.outSince = t;
      else if (t - c.outSince > LINGER) { closeConn(c, 'range'); continue; }
      if (!c.up && t - c.born > WATCHDOG) { closeConn(c, 'retry'); backoff(c.id); continue; }
      if (c.downSince && t - c.downSince > DOWN_MAX) { closeConn(c, 'retry'); backoff(c.id); continue; }
    }
    let opened = 0;
    for (const id of want) {
      if (conns.has(id) || conns.size >= HARD_CAP || opened >= 2) continue;
      const cd = cool.get(id); if (cd && t < cd.until) continue;
      openConn(id); opened++;
    }
    for (const [id, r] of rates) if (t - r.t > 10000) rates.delete(id);
    for (const [id, cd] of cool) if (t > cd.until + 120000 && !conns.has(id)) cool.delete(id);
    if (document.hidden) sampleLevels();
    updateGains(); renderUI(); renderCard();
  }
  function checkPaused() {
    const why = pausedWhy();
    if (why === V.paused) return;
    const was = V.paused; V.paused = why;
    if (why) { V.ptt = false; for (const c of [...conns.values()]) closeConn(c, 'dnd'); }
    applyMic(); updateGains(); if (api) api.pushPresence(true); renderUI(); renderCard();
    if (why === 'focus') toast('Focus mode: voice chat is paused. Your mic is off and voices are silent.');
    else if (was === 'focus' && !why) toast('Chill mode: voice chat is back on.');
  }
  function startTimer() { if (!timer && !opts.manual) timer = setInterval(() => tryf('tick', tick), TICK); }
  function stopTimer() { clearInterval(timer); timer = 0; }

  /* ------------------------------------------------------------------ joining and leaving */
  async function getMic() {
    if (opts.media) return opts.media();
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw Object.assign(new Error('no mediaDevices'), { name: 'NotSupportedError' });
    return navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: false });
  }
  async function join() {
    if (!net || !api || V.st !== 'off') return;
    if (!supported()) { toast('Voice chat needs a newer browser.'); return; }
    const seq = ++joinSeq;
    V.st = 'joining'; V.muted = false; V.ptt = false; V.listen = false; V.paused = ''; V.leftHidden = false; renderUI();
    audioUp();
    let stream = null;
    try { stream = await getMic(); } catch (err) {
      if (seq !== joinSeq) return;
      const n = err && err.name;
      if (n === 'NotFoundError' || n === 'OverconstrainedError' || n === 'NotReadableError' || n === 'AbortError') {
        V.listen = true;
        toast(n === 'NotFoundError' || n === 'OverconstrainedError' ? 'No microphone found, so you joined to listen. Plug one in and click the mic to talk.' : 'Your microphone is busy in another app, so you joined to listen.');
      } else {
        V.st = 'off'; renderUI();
        toast(n === 'NotSupportedError' || n === 'TypeError' ? 'Voice chat needs a newer browser.' : 'The cafe can\'t use your microphone. Allow it in your browser (the icon by the address bar), then click Voice again.');
        return;
      }
    }
    if (seq !== joinSeq) { if (stream) for (const t of stream.getTracks()) t.stop(); return; }
    if (stream) setMic(stream);
    try { await openTransport(seq); } catch (e) {
      if (seq !== joinSeq) return;
      if (transport) { transport.close(); transport = null; }
      stopMic(); V.st = 'off'; V.listen = false; renderUI();
      toast('Voice chat couldn\'t connect. Try again in a moment.');
      return;
    }
    if (seq !== joinSeq) return;
    V.st = 'on'; V.hiddenAt = document.hidden ? now() : 0;
    V.paused = pausedWhy();
    applyMic(); startTimer(); api.pushPresence(true); renderUI();
    if (V.paused === 'focus') toast('You joined voice chat, but Focus mode keeps it quiet. Switch to Chill to talk.');
    else if (!V.listen) toast('You\'re in voice chat. People near you can hear you. Press M to mute. Headphones stop echo.', 'good');
    tick();
  }
  function leave(why) {
    if (V.st === 'off') return;
    joinSeq++;
    for (const c of [...conns.values()]) closeConn(c, 'leave');
    if (transport) { transport.close(); transport = null; }
    stopMic(); stopTimer();
    V.st = 'off'; V.muted = false; V.ptt = false; V.listen = false; V.paused = '';
    cool.clear(); rates.clear();
    if (actx && actx.state === 'running') { const p = actx.suspend(); if (p && p.catch) p.catch(() => {}); }
    if (api) api.pushPresence(true);
    renderUI(); renderCard();
    if (why !== 'quiet') toast('You left voice chat.');
  }
  async function upgradeMic() {              // listening only: try the mic again and switch every connection over to it
    if (V.st !== 'on' || !V.listen) return;
    audioUp();
    let stream;
    try { stream = await getMic(); } catch (e) { toast('Still no microphone, so you can only listen. Check that one is plugged in and allowed.'); return; }
    if (V.st !== 'on') { for (const t of stream.getTracks()) t.stop(); return; }
    setMic(stream); V.listen = false; applyMic();
    for (const c of conns.values()) if (c.sender && c.sender.replaceTrack) c.sender.replaceTrack(micTrack).catch((e) => log('replaceTrack', e));
    api.pushPresence(true); renderUI();
    toast('Your mic is on. People near you can hear you.', 'good');
  }
  function setMuted(b) {
    if (V.st !== 'on') return;
    if (V.listen) { toast('You\'re listening only, with no microphone.'); return; }
    V.muted = !!b; V.ptt = false; applyMic(); api.pushPresence(true); renderUI();
  }
  function toggleMute() {
    if (V.st !== 'on') return;
    if (V.paused === 'focus') { toast('Focus mode keeps voice chat quiet. Switch to Chill to talk.'); return; }
    if (V.listen) { upgradeMic(); return; }
    setMuted(!V.muted);
    toast(V.muted ? 'Mic muted. Hold V to talk.' : 'Mic on.');
  }
  function setPtt(on) {
    if (V.ptt === !!on) return;
    V.ptt = !!on && V.st === 'on' && V.muted && !V.listen && !V.paused;
    applyMic(); if (api) api.pushPresence(true); renderUI();
  }

  /* ------------------------------------------------------------------ top bar button */
  function audibleCount() {
    let n = 0;
    for (const c of conns.values()) if (c.up && c.aud > 0.02 && !prefOf(api.ents.get(c.id)).mute) n++;
    return n;
  }
  function buildUI() {
    if (els || !net) return;
    const top = document.getElementById('top'); if (!top) return;
    const box = document.createElement('div'); box.id = 'vcBox'; box.className = 'vcbox';
    const btn = document.createElement('button'); btn.type = 'button'; btn.id = 'vcBtn';
    const ic = document.createElement('span'); ic.className = 'mi mi-mic'; ic.setAttribute('aria-hidden', 'true');
    const lbl = document.createElement('span'); lbl.className = 'lg'; lbl.textContent = 'Voice';
    const n = document.createElement('span'); n.className = 'cnt'; n.hidden = true;
    btn.append(ic, lbl, n);
    const x = document.createElement('button'); x.type = 'button'; x.id = 'vcX'; x.className = 'vcx'; x.hidden = true;
    x.textContent = '\u00d7'; x.title = 'Leave voice chat'; x.setAttribute('aria-label', 'Leave voice chat');
    box.append(btn, x);
    const dm = document.getElementById('dmBtn');
    top.insertBefore(box, dm && dm.parentNode === top ? dm : null);
    btn.addEventListener('click', () => {
      if (V.st === 'off') join();
      else if (V.st === 'on') toggleMute();
    });
    x.addEventListener('click', () => leave());
    els = { box, btn, ic, lbl, n, x };
    renderUI();
  }
  function renderUI() {
    if (!els) return;
    let icon = 'mi-mic', text = 'Voice', cls = 'off', label = 'Join voice chat';
    let title = 'Voice chat: talk with the people near you. Your mic stays off until you click.';
    const count = V.st === 'on' && !V.paused ? audibleCount() : 0;
    if (!supported()) { title = 'Voice chat needs a newer browser.'; }
    else if (V.st === 'joining') { text = 'Joining\u2026'; cls = 'joining'; label = 'Joining voice chat'; title = 'Joining voice chat\u2026'; }
    else if (V.st === 'on') {
      if (V.paused === 'focus') { icon = 'mi-focus'; text = 'Focus'; cls = 'dnd'; label = 'Voice paused by Focus mode'; title = 'Focus mode: your mic is off and voices are silent. Switch to Chill to talk.'; }
      else if (V.paused === 'sleep') { icon = 'mi-micoff'; text = 'Asleep'; cls = 'dnd'; label = 'Voice paused while you sleep'; title = 'Voice chat is paused while you sleep.'; }
      else if (V.paused) { icon = 'mi-micoff'; text = 'Paused'; cls = 'dnd'; label = 'Voice paused until you are in the cafe'; title = 'Voice chat starts once you are in the cafe.'; }
      else if (V.listen) { icon = 'mi-micoff'; text = 'Listening'; cls = 'muted'; label = 'Listening only. Click to try your microphone'; title = 'You can hear people near you but you have no microphone. Click to try again.'; }
      else if (V.muted && !V.ptt) { icon = 'mi-micoff'; text = 'Muted'; cls = 'muted'; label = 'Unmute your mic'; title = 'Your mic is muted. Click or press M to unmute, or hold V to talk.'; }
      else { text = V.ptt ? 'Talking' : 'Mic on'; cls = 'live'; label = 'Mute your mic'; title = 'Your mic is on: people near you can hear you. Click or press M to mute.'; }
      if (count) title += ' You can hear ' + count + (count === 1 ? ' person.' : ' people.');
    }
    const key = [icon, text, cls, label, title, count, V.st].join('|');
    if (key === V.uiKey) return;
    V.uiKey = key;
    const { box, btn, ic, lbl, n, x } = els;
    btn.className = cls; btn.title = title; btn.setAttribute('aria-label', label);
    btn.disabled = V.st === 'joining' || !supported();
    ic.className = 'mi ' + icon; lbl.textContent = text;
    n.hidden = !count; n.textContent = String(count);
    x.hidden = V.st !== 'on';
    box.classList.toggle('on', V.st === 'on');
  }

  /* ------------------------------------------------------------------ person card: volume and mute for one person */
  function buildCard() {
    if (card || !net) return card;
    const pc = document.getElementById('pcard'); if (!pc) return null;
    const row = document.createElement('div'); row.className = 'vc-card'; row.id = 'vcCard'; row.hidden = true;
    const head = document.createElement('div'); head.className = 'vc-ch';
    const ic = document.createElement('span'); ic.className = 'mi mi-mic'; ic.setAttribute('aria-hidden', 'true');
    const b = document.createElement('b'); b.textContent = 'Voice';
    const st = document.createElement('small'); st.id = 'vcCardSt';
    head.append(ic, b, st);
    const ctl = document.createElement('div'); ctl.className = 'vc-cc';
    const vol = document.createElement('input'); vol.type = 'range'; vol.id = 'vcVol'; vol.min = '0'; vol.max = '150'; vol.step = '10'; vol.value = '100';
    const pct = document.createElement('span'); pct.className = 'vc-pct'; pct.setAttribute('aria-hidden', 'true');
    const mute = document.createElement('button'); mute.type = 'button'; mute.id = 'vcMute'; mute.setAttribute('aria-pressed', 'false'); mute.textContent = 'Mute';
    ctl.append(vol, pct, mute); row.append(head, ctl); pc.append(row);
    const who = () => (V.cardId && api ? api.ents.get(V.cardId) : null);
    vol.addEventListener('input', () => { const e = who(); if (!e) return; setPref(e, { vol: (+vol.value || 0) / 100 }); V.cardKey = ''; renderCard(); updateGains(); });
    mute.addEventListener('click', () => {
      const e = who(); if (!e) return;
      const m = !prefOf(e).mute; setPref(e, { mute: m }); V.cardKey = ''; renderCard(); updateGains(); renderUI();
      toast(m ? 'You muted ' + e.name + '. Only you stop hearing them.' : 'You can hear ' + e.name + ' again.');
    });
    card = { row, ic, st, vol, pct, mute };
    return card;
  }
  function cardStatus(e) {
    const pr = prefOf(e), c = conns.get(e.id), cd = cool.get(e.id);
    if (V.st !== 'on') return 'Join voice chat to hear them';
    if (V.paused === 'focus') return 'You\'re in Focus mode';
    if (V.paused) return 'Voice is paused while you sleep';
    if (pr.mute) return 'You muted them';
    if (e.mode === 'focus') return 'In Focus mode, so voice is off';
    if (e.pose === 'sleep') return 'Asleep';
    if (c && c.up) return c.aud <= 0.02 ? 'Too far away to hear' : c.lvl > SPEAK ? 'Talking' : e.voice.muted ? 'Their mic is muted' : 'You can hear them';
    if (cd && cd.fails >= 3) return 'Can\'t connect. Their network may block voice';
    const mp = posOf(api.me), p = posOf(e);
    if (c || (mp && p && inRange(mp[0], mp[1], p[0], p[1], CONNECT_SLACK))) return 'Connecting\u2026';
    return 'Too far away to hear';
  }
  function renderCard(opening) {             // opening: main.js calls the 'card' hook just before it shows the card
    if (!card || !api) return;
    const pcEl = document.getElementById('pcard');
    const e = V.cardId ? api.ents.get(V.cardId) : null;
    const show = !!(net && pcEl && (opening || !pcEl.hidden) && peerIn(e));
    if (card.row.hidden === show) card.row.hidden = !show;
    if (!show) { V.cardKey = ''; return; }
    const pr = prefOf(e), st = cardStatus(e), v = Math.round(pr.vol * 100);
    const key = [e.id, st, v, pr.mute, e.name].join('|');
    if (key === V.cardKey) return;
    V.cardKey = key;
    card.st.textContent = st;
    card.ic.className = 'mi ' + (pr.mute || e.voice.muted || e.mode === 'focus' ? 'mi-micoff' : 'mi-mic');
    if (+card.vol.value !== v && document.activeElement !== card.vol) card.vol.value = String(v);
    card.vol.setAttribute('aria-label', 'Voice volume for ' + e.name);
    card.vol.setAttribute('aria-valuetext', v + ' percent');
    card.vol.disabled = pr.mute;
    card.pct.textContent = v + '%';
    card.mute.textContent = pr.mute ? 'Unmute' : 'Mute';
    card.mute.setAttribute('aria-pressed', String(pr.mute));
    card.mute.title = pr.mute ? 'Hear ' + e.name + ' again' : 'Stop hearing ' + e.name + ' (only for you)';
  }

  /* ------------------------------------------------------------------ marker and sound bars above heads */
  function markerOf(e) {
    if (!api) return null;
    if (e === api.me) {
      if (V.st !== 'on') return null;
      const live = micLive(), speaking = live && V.micLvl > SPEAK;
      return { muted: !live, dnd: !!V.paused, speaking, lvl: speaking ? disp(V.micLvl) : 0 };
    }
    if (!peerIn(e)) return null;
    const c = conns.get(e.id), pr = prefOf(e);
    const speaking = !!(c && c.up && c.aud > 0.02 && !pr.mute && V.st === 'on' && !V.paused && c.lvl > SPEAK);
    return { muted: !speaking && (e.voice.muted || e.mode === 'focus' || pr.mute), dnd: e.mode === 'focus', speaking, lvl: speaking ? disp(c.lvl) : 0 };
  }
  function drawMarker(ctx, sx, top, u, m) {
    const U = Math.max(1, Math.round(u)), h = 14 * U, w = (m.speaking ? 25 : 14) * U;
    const x = Math.round(sx - w / 2), y = Math.round(top - h);
    api.pxBox(x, y, w, h, m.dnd ? 'rgba(40,58,46,.92)' : 'rgba(36,24,18,.9)', '#120b08');
    const gx = x + 4 * U, gy = y + 3 * U, R = (a, b, cw, ch) => ctx.fillRect(gx + a * U, gy + b * U, cw * U, ch * U);
    ctx.fillStyle = m.muted ? '#9a8270' : '#8fbf98';                   // a little microphone, 6 x 8 pixels
    R(2, 0, 2, 4); R(0, 2, 1, 2); R(5, 2, 1, 2); R(1, 4, 4, 1); R(2, 5, 2, 2); R(1, 7, 4, 1);
    if (m.muted) { ctx.fillStyle = '#e8643c'; for (let k = 0; k < 8; k++) R(k - 1, k, 2, 1); }
    if (m.speaking) {                                                    // three bouncing bars
      const t = (typeof performance !== 'undefined' ? performance.now() : Date.now()) / 1000;
      for (let k = 0; k < 3; k++) {
        const f = api.reduceMotion ? 0.8 : 0.55 + 0.45 * Math.abs(Math.sin(t * 9 + k * 1.9 + (k === 1 ? 0.6 : 0)));
        const bh = Math.max(2, Math.min(8, Math.round(m.lvl * 8 * f)));
        ctx.fillStyle = '#8fbf98'; R(9 + k * 3, 8 - bh, 2, bh);
        ctx.fillStyle = '#d9f0dc'; R(9 + k * 3, 8 - bh, 2, 1);
      }
    }
    return y - 3 * U;
  }

  /* ------------------------------------------------------------------ setup */
  function listen() {
    if (listening) return; listening = true;
    window.addEventListener('keyup', (ev) => { if ((ev.key || '').toLowerCase() === 'v' && V.ptt) setPtt(false); }, true);
    window.addEventListener('blur', () => { if (V.ptt) setPtt(false); });
    window.addEventListener('pointerdown', () => { if (V.st === 'on' && actx && actx.state === 'suspended') { const p = actx.resume(); if (p && p.catch) p.catch(() => {}); } }, true);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) { V.hiddenAt = now(); return; }
      V.hiddenAt = 0;
      if (V.leftHidden) { V.leftHidden = false; toast('You left voice chat while the cafe was in the background. Click Voice to join again.'); }
      if (V.st === 'on' && actx && actx.state === 'suspended') { const p = actx.resume(); if (p && p.catch) p.catch(() => {}); }
    });
    window.addEventListener('pagehide', () => { if (V.st !== 'off') leave('quiet'); });
  }
  function enable() { if (!net) return; loadPrefs(); buildUI(); buildCard(); listen(); }

  SC.mods.add('voice', {
    init(a) {
      api = a;
      net = SC.net && typeof SC.net === 'object' && typeof SC.net.id === 'string' && SC.net.id ? SC.net : null;
      enable();                              // no Supabase: no voice UI at all
    },
    step(dt) {
      if (V.st !== 'on') return;
      checkPaused();
      V.acc += dt; if (V.acc >= 0.05) { V.acc = 0; sampleLevels(); }
      V.gacc += dt; if (V.gacc >= 0.1) { V.gacc = 0; updateGains(); }
      V.uacc += dt; if (V.uacc >= 0.25) { V.uacc = 0; renderUI(); renderCard(); }
    },
    presence(c) { if (V.st === 'on') c.vc = micLive() ? 1 : 2; },
    peer(e, d) {
      const vc = d && (d.vc === 1 || d.vc === 2) ? d.vc : 0;
      const was = e.voice ? (e.voice.muted ? 2 : 1) : 0;
      if (!vc) e.voice = null;
      else if (was !== vc) e.voice = { on: true, muted: vc === 2 };
      if (was !== vc && e.id === V.cardId) renderCard();
    },
    peerLeft(e) { const c = e && conns.get(e.id); if (c) closeConn(c, null); if (e) { cool.delete(e.id); V.toldFail.delete(e.id); } },
    card(e) { if (!net || !e) return; buildCard(); V.cardId = e.id; V.cardKey = ''; renderCard(true); },
    aboveHead(e, ctx, sx, u, top) {
      if (!net || !els) return top;
      if (typeof api.viewFloor === 'function' && floorOf(e.x, e.y) !== api.viewFloor()) return top;
      const m = markerOf(e);
      return m ? drawMarker(ctx, sx, top, u, m) : top;
    },
    key(k, ev) {
      if (V.st !== 'on' || ev.ctrlKey || ev.metaKey || ev.altKey) return false;
      if (k === 'm') { if (!ev.repeat) toggleMute(); return true; }
      if (k === 'v') { if (V.muted) setPtt(true); return true; }
      return false;
    },
    slept(e) { if (api && e === api.me && api.sleptOpen && V.st !== 'off') { leave('quiet'); api.addLog('', 'You left voice chat when you logged off.', { sys: true }); } },
  });

  SC.voice = {
    get available() { return !!net; },
    get state() { return V.st; },
    get muted() { return V.muted; },
    get paused() { return V.paused; },
    join, leave, toggleMute, setMuted,
    inVoice(e) { return !!(api && (e === api.me ? V.st === 'on' : peerIn(e))); },
    speaking(e) { const m = e ? markerOf(e) : null; return !!(m && m.speaking); },
    transports,
    _test: {
      // turn voice on in a test page without Supabase: { net: { room, id }, transport, media, PC, now, manual }
      setup(o) {
        o = o || {};
        opts = { transport: o.transport, media: o.media, PC: o.PC, now: o.now, manual: !!o.manual };
        if (o.net) net = o.net;
        if (!api && SC.main) api = SC.main.api;
        enable();
      },
      tick() { tick(); }, plan: () => plan(), audibility, inRange, sampleLevels, updateGains, renderUI, renderCard,
      conns, cool, prefs, V, markerOf, setPref, prefOf, setPtt, onSignal: (m) => onSignal(m),
      get actx() { return actx; }, get micTrack() { return micTrack; }, get master() { return master; }, get transport() { return transport; },
      levels() { sampleLevels(); const o = { me: V.micLvl }; for (const c of conns.values()) o[c.id] = c.lvl; return o; },
      summary() {
        const o = {};
        for (const c of conns.values()) o[c.id] = { up: c.up, st: c.pc.connectionState || c.pc.iceConnectionState, aud: +c.aud.toFixed(2), g: +Math.max(0, c.g).toFixed(2), lvl: +c.lvl.toFixed(4), glare: c.glare, polite: c.polite };
        return { st: V.st, muted: V.muted, ptt: V.ptt, paused: V.paused, listen: V.listen, mic: micTrack ? micTrack.enabled : null, master: master ? master._g : null, conns: o };
      },
    },
  };
})(window.SC);
