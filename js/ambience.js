/* Study Cafe — ambience, made live with Web Audio. No music, no samples, ever.
   Channels: a calm, steady rain (muffled indoors, like rain on the roof and the windows; brighter outside), or in
   its place a soft winter wind while the winter decorations are up; a fireplace (a low warm rumble, soft crackles
   and pops); far-off cafe chatter (a murmur of voices with no words, the odd clink of a cup). Each channel has its
   own on/off and volume (the mixer behind the sound button lives in js/fun.js) and is only built once it is needed.
   API: SC.ambience = {
     start()                        make or wake the audio context (call it from a user gesture)
     setChannel(name, on, vol)      name 'rain' | 'fire' | 'chatter', vol 0..1; channels() -> { rain: { on, vol }, ... }
     setSeason('none' | 'winter')   winter swaps the rain for the wind
     setOn(bool), isOn(), setVolume(0..1)   the rain channel, as before
     setOutdoor(0..1), sfx(kind, v, pan), state()
   } */
window.SC = window.SC || {};
(function (SC) {
  'use strict';
  let ac = null, built = false, outdoor = 0, season = 'none';
  const mix = { rain: { on: true, vol: 0.55 }, fire: { on: false, vol: 0.5 }, chatter: { on: false, vol: 0.5 } };
  let master = null, hissLP = null, hissG = null, patLP = null, patG = null, bodyG = null, tapG = null;   // the rain
  let fire = null, chat = null, wind = null, clinkT = 0;
  const FX = 0.55;                                 // level of the one-shot effects
  const clamp01 = (v) => Math.max(0, Math.min(1, +v || 0));
  function rng(seed) {
    let a = seed >>> 0;
    return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }

  function pinkNoise(ctx, sec, sr, chs) {       // Paul Kellet's pink noise (stereo unless chs says otherwise)
    sr = sr || ctx.sampleRate; chs = chs || 2;
    const n = Math.floor(sr * sec), buf = ctx.createBuffer(chs, n, sr);
    for (let ch = 0; ch < chs; ch++) {
      const d = buf.getChannelData(ch); let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
      for (let i = 0; i < n; i++) {
        const w = Math.random() * 2 - 1;
        b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759; b2 = 0.969 * b2 + w * 0.153852;
        b3 = 0.8665 * b3 + w * 0.3104856; b4 = 0.55 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.016898;
        d[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11; b6 = w * 0.115926;
      }
    }
    return buf;
  }
  function brownNoise(ctx, sec, sr, chs) {
    sr = sr || ctx.sampleRate; chs = chs || 2;
    const n = Math.floor(sr * sec), buf = ctx.createBuffer(chs, n, sr);
    for (let ch = 0; ch < chs; ch++) { const d = buf.getChannelData(ch); let l = 0; for (let i = 0; i < n; i++) { l = (l + 0.02 * (Math.random() * 2 - 1)) / 1.02; d[i] = l * 3.2; } }
    return buf;
  }
  // many tiny drop sounds scattered over a few seconds, looped (two loops of different length never line up)
  function dropBuffer(ctx, sec, rate, f0, f1, amp) {
    const sr = ctx.sampleRate, n = Math.floor(sr * sec), buf = ctx.createBuffer(2, n, sr), L = buf.getChannelData(0), R = buf.getChannelData(1);
    const count = Math.round(sec * rate);
    for (let k = 0; k < count; k++) {
      const start = Math.floor(Math.random() * n), len = Math.floor(sr * (0.004 + Math.random() * 0.018));
      const a = amp * (0.15 + Math.random() * Math.random() * 0.85), f = f0 + Math.random() * (f1 - f0), pan = Math.random();
      const decay = 1 / (len * (0.25 + Math.random() * 0.2));
      let ph = Math.random() * 6.28;
      for (let i = 0; i < len; i++) {
        const e = Math.exp(-i * decay), s = (Math.sin(ph) * 0.6 + (Math.random() * 2 - 1) * 0.4) * e * a;
        ph += 6.2832 * f * (1 - i / len * 0.3) / sr;
        const j = (start + i) % n; L[j] += s * (1 - pan * 0.7); R[j] += s * (0.3 + pan * 0.7);
      }
    }
    return buf;
  }
  function loop(buf, dest, rate) { const s = ac.createBufferSource(); s.buffer = buf; s.loop = true; if (rate) s.playbackRate.value = rate; s.connect(dest); s.start(ac.currentTime + Math.random() * 0.05); return s; }
  function filt(type, f, q) { const b = ac.createBiquadFilter(); b.type = type; b.frequency.value = f; if (q != null) b.Q.value = q; return b; }
  function gain(v) { const g = ac.createGain(); g.gain.value = v; return g; }

  function build() {
    if (built) return; built = true;
    master = gain(0); master.connect(ac.destination);
    // steady hiss of rain on everything
    hissG = gain(0.0); hissLP = filt('lowpass', 1500, 0.4);
    const hp = filt('highpass', 380, 0.5);
    loop(pinkNoise(ac, 7.3), hp); hp.connect(hissLP); hissLP.connect(hissG); hissG.connect(master);
    // a soft low body (the rain on the street and the roof)
    bodyG = gain(0.0); const blp = filt('lowpass', 420, 0.3);
    loop(brownNoise(ac, 6.1), blp); blp.connect(bodyG); bodyG.connect(master);
    // patter: individual drops close by
    patG = gain(0.0); patLP = filt('lowpass', 2400, 0.5);
    const php = filt('highpass', 700, 0.6);
    loop(dropBuffer(ac, 4.7, 70, 1600, 5200, 0.42), php); loop(dropBuffer(ac, 6.3, 45, 900, 3200, 0.36), php, 0.97);
    php.connect(patLP); patLP.connect(patG); patG.connect(master);
    // taps on the windows and the roof, heard from inside
    tapG = gain(0.0); const tbp = filt('bandpass', 1900, 1.1);
    loop(dropBuffer(ac, 5.9, 12, 1400, 2800, 0.6), tbp); tbp.connect(tapG); tapG.connect(master);
    // a very slow swell so it never feels like a loop
    const lfo = ac.createOscillator(), lg = gain(0.05); lfo.frequency.value = 0.045; lfo.connect(lg); lg.connect(hissG.gain); lfo.start();
    apply(true);
  }
  /* ---------------- the fireplace: a low warm rumble, the soft roar of the flames, crackles and pops ---------------- */
  // tiny clicks in little clusters, a few lone ticks, and now and then a pop with a short woody ring (mono, looped)
  function crackleBuffer(sec, seed) {
    const sr = 22050, n = Math.floor(sr * sec), buf = ac.createBuffer(1, n, sr), d = buf.getChannelData(0), r = rng(seed);
    const click = (at, amp, len) => { for (let i = 0; i < len; i++) d[(at + i) % n] += (r() * 2 - 1) * amp * Math.exp(-i / (len * 0.3)); };
    for (let k = 0, m = Math.round(sec * 5); k < m; k++) click(Math.floor(r() * n), 0.03 + r() * 0.08, 4 + Math.floor(r() * 16));
    for (let k = 0, m = Math.round(sec * 0.8); k < m; k++) {
      const at = Math.floor(r() * n), cnt = 3 + Math.floor(r() * 12), span = sr * (0.08 + r() * 0.5);
      for (let c = 0; c < cnt; c++) click(at + Math.floor(r() * span), 0.06 + r() * r() * 0.42, 6 + Math.floor(r() * 36));
    }
    for (let k = 0, m = Math.max(1, Math.round(sec / 6)); k < m; k++) {
      const at = Math.floor(r() * n), f = 160 + r() * 260, len = Math.floor(sr * (0.03 + r() * 0.03)), amp = 0.45 + r() * 0.3;
      click(at, amp, 10 + Math.floor(r() * 30));
      for (let i = 0; i < len; i++) d[(at + i) % n] += Math.sin(6.2832 * f * i / sr) * amp * 0.35 * Math.exp(-i / (len * 0.25));
    }
    let pk = 0; for (let i = 0; i < n; i++) pk = Math.max(pk, Math.abs(d[i]));
    if (pk > 0.95) for (let i = 0; i < n; i++) d[i] *= 0.95 / pk;
    return buf;
  }
  function lfo(hz, depth, param, type) { const o = ac.createOscillator(), g = gain(depth); if (type) o.type = type; o.frequency.value = hz; o.connect(g); g.connect(param); o.start(); return o; }
  function makeFire() {
    const bus = gain(0); bus.connect(ac.destination);
    const rumG = gain(0.28), rlp = filt('lowpass', 170, 0.6);        // the warm rumble, breathing slowly
    loop(brownNoise(ac, 6.7, 8000, 1), rlp); rlp.connect(rumG); rumG.connect(bus);
    lfo(0.11, 0.1, rumG.gain); lfo(0.27, 0.05, rumG.gain);
    const roarG = gain(0.07), rbp = filt('bandpass', 650, 0.6);     // the soft roar of the flames
    loop(pinkNoise(ac, 5.3, 16000, 1), rbp); rbp.connect(roarG); roarG.connect(bus); lfo(0.19, 0.025, roarG.gain);
    [[7.7, 11, -0.3], [10.3, 23, 0.3]].forEach(([sec, seed, pan]) => {   // crackles: two loops that never line up
      const hp = filt('highpass', 700, 0.5), lo = filt('lowpass', 5200, 0.5), cg = gain(1.5);
      loop(crackleBuffer(sec, seed), hp); hp.connect(lo); lo.connect(cg);
      if (ac.createStereoPanner) { const pn = ac.createStereoPanner(); pn.pan.value = pan; cg.connect(pn); pn.connect(bus); } else cg.connect(bus);
    });
    return { bus };
  }

  /* ---------------- cafe chatter: a far-off murmur of several voices (no words) and the odd clink of a cup ---------------- */
  const VOWELS = [[730, 1090], [530, 1840], [300, 2200], [570, 840], [330, 900], [500, 1500], [660, 1700]];
  const reso = (fc, bw, sr) => { const q = Math.exp(-Math.PI * bw / sr); return { a1: 2 * q * Math.cos(2 * Math.PI * fc / sr), a2: -q * q, g: 1 - q }; };
  // voices made of a buzzy source through two formant resonators, in phrases of syllables on a falling pitch,
  // rendered at a low sample rate (it is heard through a wall anyway); each voice wraps around so the loop is seamless
  function murmurBuffer(sec, voices, seed) {
    const sr = 8000, n = Math.floor(sr * sec), buf = ac.createBuffer(2, n, sr), L = buf.getChannelData(0), R = buf.getChannelData(1), r = rng(seed);
    for (let v = 0; v < voices; v++) {
      const high = r() < 0.5, f0b = high ? 190 + r() * 40 : 100 + r() * 30, fs = high ? 1.15 : 1, amp = 0.45 + r() * 0.55, pan = 0.15 + r() * 0.7;
      let i = Math.floor(r() * sr * 1.5), ph = r(), y1 = 0, y2 = 0, z1 = 0, z2 = 0, nz = seed * 7919 + v;
      while (i < n) {
        const syl = 3 + Math.floor(r() * 9), p0 = f0b * (1.05 + r() * 0.15), p1 = f0b * (0.85 + r() * 0.08);
        for (let s = 0; s < syl; s++) {
          const len = Math.floor(sr * (0.1 + r() * 0.18)), vw = VOWELS[Math.floor(r() * VOWELS.length)], acc = 1 + (r() - 0.5) * 0.12, a = amp * (0.6 + r() * 0.4);
          const c1 = reso(vw[0] * fs, 90, sr), c2 = reso(Math.min(vw[1] * fs, sr * 0.4), 130, sr);
          for (let k = 0; k < len; k++, i++) {
            const u = k / len, f0 = (p0 + (p1 - p0) * ((s + u) / syl)) * acc;
            ph += f0 / sr; if (ph >= 1) ph -= 1;
            nz = (nz * 1103515245 + 12345) & 0x7fffffff;
            const src = 2 * ph - 1 + (nz / 0x3fffffff - 1) * 0.15, e = Math.sin(Math.PI * u);
            const o1 = c1.g * src + c1.a1 * y1 + c1.a2 * y2; y2 = y1; y1 = o1;
            const o2 = c2.g * src + c2.a1 * z1 + c2.a2 * z2; z2 = z1; z1 = o2;
            const out = (o1 + o2 * 0.5) * a * e * e, j = i % n;
            L[j] += out * (1 - pan); R[j] += out * pan;
          }
        }
        i += Math.floor(sr * (0.25 + r() * r() * 2.2));       // a pause, sometimes a long one
      }
    }
    let ss = 0; for (let j = 0; j < n; j++) ss += L[j] * L[j] + R[j] * R[j];
    const k = 0.1 / Math.max(1e-6, Math.sqrt(ss / (2 * n)));        // even out the level, then soften any peaks
    for (let j = 0; j < n; j++) { L[j] = Math.tanh(L[j] * k * 1.4) / 1.4; R[j] = Math.tanh(R[j] * k * 1.4) / 1.4; }
    return buf;
  }
  function makeChatter() {
    const bus = gain(0); bus.connect(ac.destination);
    const hp = filt('highpass', 110, 0.5), lo = filt('lowpass', 820, 0.5), mg = gain(1);
    hp.connect(lo); lo.connect(mg); mg.connect(bus);
    loop(murmurBuffer(11.3, 4, 5), hp); loop(murmurBuffer(17.9, 3, 9), hp, 0.985);
    lfo(0.031, 0.12, mg.gain);                                      // the room swells and settles
    const fx = filt('lowpass', 6500, 0.5); fx.connect(bus);
    // a cup or a spoon somewhere: a few inharmonic partials that ring briefly, sometimes a second tap
    function clink(t, rr) {
      rr = rr || Math.random;
      const base = 2300 + rr() * 1400, amp = 0.012 + rr() * 0.014;
      let out = gain(1);
      if (ac.createStereoPanner) { const pn = ac.createStereoPanner(); pn.pan.value = (rr() * 2 - 1) * 0.6; out.connect(pn); pn.connect(fx); } else out.connect(fx);
      const hit = (at, a) => [[1, 0.28], [2.41, 0.12], [4.13, 0.06]].forEach(([m, dec], k) => {
        const o = ac.createOscillator(), og = gain(0); o.frequency.value = base * m * (1 + (rr() - 0.5) * 0.01);
        og.gain.setValueAtTime(0.0001, at); og.gain.exponentialRampToValueAtTime(a / (k + 1), at + 0.003); og.gain.exponentialRampToValueAtTime(0.0001, at + dec);
        o.connect(og); og.connect(out); o.start(at); o.stop(at + dec + 0.05);
      });
      hit(t, amp); if (rr() < 0.4) hit(t + 0.09 + rr() * 0.08, amp * 0.6);
    }
    return { bus, clink };
  }
  function clinks() {                                               // the next clink in 5 to 16 seconds, while chatter is on
    clearTimeout(clinkT); clinkT = 0;
    if (!chat || !mix.chatter.on) return;
    clinkT = setTimeout(() => {
      if (chat && mix.chatter.on && ac && ac.state === 'running' && !(typeof document !== 'undefined' && document.hidden)) chat.clink(ac.currentTime + 0.03);
      clinks();
    }, 5000 + Math.random() * 11000);
  }

  /* ---------------- a soft winter wind (in place of the rain while the winter decorations are up) ---------------- */
  function makeWind() {
    const bus = gain(0), lp = filt('lowpass', 900, 0.4); lp.connect(bus); bus.connect(ac.destination);
    const bp = filt('bandpass', 420, 0.8), bg = gain(0.55);          // the body of the wind, in slow gusts
    loop(pinkNoise(ac, 6.1, 22050, 1), bp); bp.connect(bg); bg.connect(lp);
    lfo(0.067, 150, bp.frequency); lfo(0.113, 80, bp.frequency); lfo(0.049, 0.25, bg.gain); lfo(0.127, 0.12, bg.gain);
    const wb = filt('bandpass', 1050, 8), wg = gain(0.03);          // a faint whistle around the windows
    loop(pinkNoise(ac, 4.3, 22050, 1), wb); wb.connect(wg); wg.connect(lp);
    lfo(0.083, 140, wb.frequency); lfo(0.059, 0.025, wg.gain);
    return { bus, lp };
  }

  function ensure() {                                               // build a channel the first time it is needed
    if (!ac || !built) return;
    if (!fire && mix.fire.on) fire = makeFire();
    if (!chat && mix.chatter.on) chat = makeChatter();
    if (!wind && season === 'winter' && mix.rain.on) wind = makeWind();
    if (chat && mix.chatter.on && !clinkT) clinks();
  }
  function apply(now) {
    if (!ac || !built) return;
    const t = ac.currentTime, k = now ? 0.05 : 0.9, o = outdoor, winter = season === 'winter', rn = mix.rain;
    hissLP.frequency.setTargetAtTime(1300 + o * 4200, t, k);
    hissG.gain.setTargetAtTime(0.42 + o * 0.3, t, k);
    bodyG.gain.setTargetAtTime(0.3 + o * 0.15, t, k);
    patLP.frequency.setTargetAtTime(1500 + o * 4500, t, k);
    patG.gain.setTargetAtTime(0.14 + o * 0.72, t, k);
    tapG.gain.setTargetAtTime(0.42 * (1 - o), t, k);
    master.gain.setTargetAtTime(rn.on && !winter ? rn.vol : 0, t, now ? 0.6 : 0.5);
    if (wind) { wind.lp.frequency.setTargetAtTime(800 + o * 1800, t, k); wind.bus.gain.setTargetAtTime(rn.on && winter ? rn.vol * (0.8 + o * 0.3) : 0, t, now ? 0.6 : 0.5); }
    if (fire) fire.bus.gain.setTargetAtTime(mix.fire.on ? mix.fire.vol * 0.9 * (1 - o * 0.6) : 0, t, 0.35);
    if (chat) chat.bus.gain.setTargetAtTime(mix.chatter.on ? mix.chatter.vol * 0.32 * (1 - o * 0.65) : 0, t, 0.35);
  }
  const anyOn = () => mix.rain.on || mix.fire.on || mix.chatter.on;
  function start() {                        // makes the audio context (needs a user gesture); a channel that is off is silent
    try {
      if (!ac) { const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return false; ac = new AC(); }
      build(); ensure();
      if (ac.state === 'suspended' && anyOn()) ac.resume();
      apply(false);
      return true;
    } catch (e) { return false; }
  }
  function changed() { if (ac && built) { ensure(); apply(false); if (anyOn() && ac.state === 'suspended') { try { ac.resume(); } catch (e) { /* */ } } } }

  /* One-shot sound effects. kind: 'thump' | 'bash' | 'groan' | 'zap' (zombie night), 'powerdown' | 'thunder' |
     'powerup' (the power cut); v 0..1; pan -1..1. */
  let noiseBuf = null, rumbleBuf = null;
  function sfx(kind, v, pan) {
    if (!ac || ac.state !== 'running') return false;
    if (!noiseBuf) { const n = Math.floor(ac.sampleRate * 0.6); noiseBuf = ac.createBuffer(1, n, ac.sampleRate); const d = noiseBuf.getChannelData(0); for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1; }
    const t = ac.currentTime + 0.01, out = gain(Math.max(0, Math.min(1, +v || 0)) * FX * 1.6);
    let tail = out;
    if (ac.createStereoPanner) { const pn = ac.createStereoPanner(); pn.pan.value = Math.max(-1, Math.min(1, +pan || 0)); out.connect(pn); tail = pn; }
    tail.connect(ac.destination);
    const env = (g, a, peak, dec) => { g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + a + dec); };
    const noise = (f, q, type, peak, dec) => { const src = ac.createBufferSource(); src.buffer = noiseBuf; const bf = filt(type, f, q), g = gain(0); env(g, 0.004, peak, dec); src.connect(bf); bf.connect(g); g.connect(out); src.start(t); src.stop(t + 0.6); };
    const tone = (type, f0, f1, peak, dur, lp) => {
      const o = ac.createOscillator(), g = gain(0); o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur);
      env(g, 0.006, peak, dur); let n = o; if (lp) { const l = filt('lowpass', lp, 0.7); o.connect(l); n = l; } n.connect(g); g.connect(out); o.start(t); o.stop(t + dur + 0.05);
    };
    if (kind === 'thump') { tone('sine', 120 + Math.random() * 30, 42, 0.9, 0.32); noise(380, 0.7, 'lowpass', 0.55, 0.14); }
    else if (kind === 'bash') { tone('sine', 150, 48, 0.8, 0.28); noise(900 + Math.random() * 500, 1.1, 'bandpass', 0.9, 0.09); noise(2600, 0.8, 'bandpass', 0.25, 0.05); }
    else if (kind === 'groan') {
      const o = ac.createOscillator(), g = gain(0), l = filt('lowpass', 520, 1.2), lf = ac.createOscillator(), lg = gain(6);
      o.type = 'sawtooth'; const f = 68 + Math.random() * 30; o.frequency.setValueAtTime(f, t); o.frequency.linearRampToValueAtTime(f * 0.78, t + 1.4);
      lf.frequency.value = 5.5; lf.connect(lg); lg.connect(o.frequency);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.22, t + 0.35); g.gain.exponentialRampToValueAtTime(0.0001, t + 1.5);
      o.connect(l); l.connect(g); g.connect(out); o.start(t); lf.start(t); o.stop(t + 1.6); lf.stop(t + 1.6);
    } else if (kind === 'zap') { tone('square', 220, 1500, 0.35, 0.5, 2400); tone('sine', 880, 2200, 0.3, 0.35); noise(5000, 0.8, 'highpass', 0.3, 0.4); }
    else if (kind === 'powerdown' || kind === 'powerup') {
      // the breaker: a heavy clunk, then the fridge and lamp hum sinks away (or comes back up)
      const up = kind === 'powerup';
      tone('sine', up ? 70 : 95, up ? 50 : 38, 0.75, 0.3); noise(up ? 2400 : 1600, 1, 'bandpass', 0.35, 0.03);
      const o = ac.createOscillator(), g = gain(0), l = filt('lowpass', 420, 0.7); o.type = 'sawtooth';
      o.frequency.setValueAtTime(up ? 40 : 100, t + 0.05); o.frequency.exponentialRampToValueAtTime(up ? 100 : 32, t + (up ? 0.7 : 1.6));
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.09, t + 0.08);
      if (up) { g.gain.setValueAtTime(0.09, t + 0.7); g.gain.exponentialRampToValueAtTime(0.0001, t + 1.2); } else g.gain.exponentialRampToValueAtTime(0.0001, t + 1.7);
      o.connect(l); l.connect(g); g.connect(out); o.start(t); o.stop(t + 1.8);
    } else if (kind === 'thunder') {
      // far away: a low rolling rumble that swells and dies over a few seconds
      if (!rumbleBuf) rumbleBuf = brownNoise(ac, 5, 8000, 1);
      const src = ac.createBufferSource(), l = filt('lowpass', 150 + Math.random() * 90, 0.5), g = gain(0);
      src.buffer = rumbleBuf; src.playbackRate.value = 0.8 + Math.random() * 0.3;
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.8, t + 0.5); g.gain.exponentialRampToValueAtTime(0.4, t + 1.2);
      g.gain.exponentialRampToValueAtTime(0.65, t + 1.7); g.gain.exponentialRampToValueAtTime(0.0001, t + 4.6);
      src.connect(l); l.connect(g); g.connect(out); src.start(t); src.stop(t + 4.8);
    } else return false;
    return true;
  }
  SC.ambience = {
    start, sfx,
    // the rain channel (main.js uses these)
    setOn(v) { mix.rain.on = !!v; if (mix.rain.on) start(); else apply(false); },
    isOn: () => mix.rain.on,
    setVolume(v) { mix.rain.vol = clamp01(v); apply(false); },
    // name: 'rain' | 'fire' | 'chatter'
    setChannel(name, on, vol) {
      const c = mix[name]; if (!c) return false;
      if (on != null) c.on = !!on;
      if (vol != null && isFinite(+vol)) c.vol = clamp01(vol);
      changed(); return true;
    },
    channels: () => ({ rain: Object.assign({}, mix.rain), fire: Object.assign({}, mix.fire), chatter: Object.assign({}, mix.chatter) }),
    setSeason(s) { const v = s === 'winter' ? 'winter' : 'none'; if (v !== season) { season = v; changed(); } },
    get season() { return season; },
    setOutdoor(f) { const v = clamp01(f); if (Math.abs(v - outdoor) > 0.01) { outdoor = v; apply(false); } },
    state: () => ({ on: mix.rain.on, vol: mix.rain.vol, outdoor, season, running: !!(ac && ac.state === 'running'), built, fire: !!fire, chatter: !!chat, wind: !!wind, mix: SC.ambience.channels() }),
    _test: { clink(t) { if (chat) chat.clink(t); return !!chat; }, ctx: () => ac },
  };
})(window.SC);
