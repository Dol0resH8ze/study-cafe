/* Study Cafe — ambience: a calm, steady rain made live with Web Audio. No music, no samples.
   Outdoors it is brighter and closer; indoors it is muffled, like rain on the roof and the windows.
   API: SC.ambience = { start(), setOn(bool), isOn(), setVolume(0..1), setOutdoor(0..1), state() }
   start() must be called from a user gesture (browsers block audio until then). */
window.SC = window.SC || {};
(function (SC) {
  'use strict';
  let ac = null, master = null, on = true, vol = 0.55, outdoor = 0, built = false;
  let hissLP = null, hissG = null, patLP = null, patG = null, bodyG = null, tapG = null;

  function pinkNoise(ctx, sec) {                 // Paul Kellet's pink noise, stereo
    const n = Math.floor(ctx.sampleRate * sec), buf = ctx.createBuffer(2, n, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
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
  function brownNoise(ctx, sec) {
    const n = Math.floor(ctx.sampleRate * sec), buf = ctx.createBuffer(2, n, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) { const d = buf.getChannelData(ch); let l = 0; for (let i = 0; i < n; i++) { l = (l + 0.02 * (Math.random() * 2 - 1)) / 1.02; d[i] = l * 3.2; } }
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
  function apply(now) {
    if (!ac || !built) return;
    const t = ac.currentTime, k = now ? 0.05 : 0.9, o = outdoor;
    hissLP.frequency.setTargetAtTime(1300 + o * 4200, t, k);
    hissG.gain.setTargetAtTime(0.42 + o * 0.3, t, k);
    bodyG.gain.setTargetAtTime(0.3 + o * 0.15, t, k);
    patLP.frequency.setTargetAtTime(1500 + o * 4500, t, k);
    patG.gain.setTargetAtTime(0.14 + o * 0.72, t, k);
    tapG.gain.setTargetAtTime(0.42 * (1 - o), t, k);
    master.gain.setTargetAtTime(on ? vol : 0, t, now ? 0.6 : 0.25);
  }
  function start() {                        // makes the audio context (needs a user gesture); rain is silent while off
    try {
      if (!ac) { const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return false; ac = new AC(); }
      build();
      if (ac.state === 'suspended') ac.resume();
      apply(false);
      return true;
    } catch (e) { return false; }
  }
  /* One-shot sound effects (zombie easter egg). kind: 'thump' | 'bash' | 'groan' | 'zap'; v 0..1; pan -1..1. */
  let noiseBuf = null;
  function sfx(kind, v, pan) {
    if (!ac || ac.state !== 'running') return false;
    if (!noiseBuf) { const n = Math.floor(ac.sampleRate * 0.6); noiseBuf = ac.createBuffer(1, n, ac.sampleRate); const d = noiseBuf.getChannelData(0); for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1; }
    const t = ac.currentTime + 0.01, out = gain(Math.max(0, Math.min(1, +v || 0)) * vol * 1.6);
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
      const o = ac.createOscillator(), g = gain(0), l = filt('lowpass', 520, 1.2), lfo = ac.createOscillator(), lg = gain(6);
      o.type = 'sawtooth'; const f = 68 + Math.random() * 30; o.frequency.setValueAtTime(f, t); o.frequency.linearRampToValueAtTime(f * 0.78, t + 1.4);
      lfo.frequency.value = 5.5; lfo.connect(lg); lg.connect(o.frequency);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.22, t + 0.35); g.gain.exponentialRampToValueAtTime(0.0001, t + 1.5);
      o.connect(l); l.connect(g); g.connect(out); o.start(t); lfo.start(t); o.stop(t + 1.6); lfo.stop(t + 1.6);
    } else if (kind === 'zap') { tone('square', 220, 1500, 0.35, 0.5, 2400); tone('sine', 880, 2200, 0.3, 0.35); noise(5000, 0.8, 'highpass', 0.3, 0.4); }
    return true;
  }
  SC.ambience = {
    start, sfx,
    setOn(v) { on = !!v; if (on) start(); else apply(false); },
    isOn: () => on,
    setVolume(v) { vol = Math.max(0, Math.min(1, +v || 0)); apply(false); },
    setOutdoor(f) { const v = Math.max(0, Math.min(1, +f || 0)); if (Math.abs(v - outdoor) > 0.01) { outdoor = v; apply(false); } },
    state: () => ({ on, vol, outdoor, running: !!(ac && ac.state === 'running'), built }),
  };
})(window.SC);
