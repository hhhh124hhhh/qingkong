/*
 * 《清空》 V0.1 — core/audio.js — runtime-synthesised foley. No samples, no network.
 * one-shots -> voiceBus | ambience -> ambGain -+-> duckGain | motifs -> musicBus -+
 * all -> busIn -> hp30 -> compressor -> master(0.70) -> destination + streamDest; shared reverb send.
 * Cues are authored quiet (design peaks 0.006-0.26 at the voice input): this is a room of nothing happening.
 * Cue name -> method is `'_'+camelCase(name)`; an unmapped name is a silent no-op.
 */

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const cueMethod = (name) => '_' + String(name).replace(/_(\w)/g, (_, c) => c.toUpperCase());
const EARLY = [[0.011, 0.42], [0.019, 0.31], [0.031, 0.27], [0.047, 0.2], [0.068, 0.17], [0.093, 0.12], [0.128, 0.09]]; // taps (s, amp): a bedroom, not a cathedral
const AMB_EVENTS = [['cloth_rustle', 0.3], ['paper', 0.26], ['wood_knock', 0.22], ['plastic_bag', 0.16], ['ceramic', 0.12], ['clock_tick', 0.5]]; // the clock outlives everything else
// Pitch sets by motif id (0..11) — pentatonic, no leading tones, no resolution.
const MOTIF_SETS = [
  [293.66, 349.23, 392.0, 440.0, 523.25], [220.0, 261.63, 293.66, 329.63, 392.0],
  [261.63, 311.13, 349.23, 392.0, 466.16], [196.0, 233.08, 293.66, 349.23, 392.0],
  [246.94, 293.66, 329.63, 369.99, 493.88], [174.61, 220.0, 261.63, 293.66, 349.23],
];
export class Foley {
  constructor() {
    this.ctx = null; this._failed = false; this._masterVol = 0.7; this.progress = 0;
    this._wet = 0.09; this._irBucket = -1; this._ambOn = false; this._ambNodes = null; this._ambTimer = null;
    this._noiseCache = {}; this._timers = new Set(); this._live = new Set(); this._streamDest = null; this._sat = null;
  }

  /* ---- graph ---- */
  init() {
    if (this.ctx) return this.ctx;
    if (this._failed) return null;
    const AC = typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext);
    if (!AC) { this._failed = true; return null; }
    let ctx;
    try { ctx = new AC({ latencyHint: 'interactive' }); }
    catch (e) { try { ctx = new AC(); } catch (e2) { this._failed = true; return null; } }
    const c = (this.ctx = ctx);
    this.busIn = c.createGain();
    this.hp = c.createBiquadFilter(); this.hp.type = 'highpass'; this.hp.frequency.value = 30; // a quiet room still gathers sub-rumble
    this.comp = c.createDynamicsCompressor();
    this.comp.threshold.value = -14; this.comp.knee.value = 9; this.comp.ratio.value = 3.2; this.comp.attack.value = 0.004; this.comp.release.value = 0.22;
    this.master = c.createGain(); this.master.gain.value = this._masterVol;
    this.busIn.connect(this.hp).connect(this.comp).connect(this.master); this.master.connect(c.destination);
    this.voiceBus = c.createGain(); this.voiceBus.connect(this.busIn);
    this.ambGain = c.createGain(); this.musicBus = c.createGain(); this.duckGain = c.createGain();
    this.ambGain.connect(this.duckGain); this.musicBus.connect(this.duckGain); this.duckGain.connect(this.busIn);
    this._revIn = c.createGain(); this._revIn.gain.value = 0.85; this._revOut = c.createGain();
    this._convA = c.createConvolver(); this._convB = c.createConvolver();
    this._wetA = c.createGain(); this._wetB = c.createGain();
    this._wetA.gain.value = this._wet; this._wetB.gain.value = 0.0001; this._convActive = 'A';
    this._revIn.connect(this._convA).connect(this._wetA).connect(this._revOut);
    this._revIn.connect(this._convB).connect(this._wetB).connect(this._revOut);
    this._revOut.connect(this.busIn);
    this._convA.buffer = this._makeIR(this.progress); this._convB.buffer = this._convA.buffer;
    this._irBucket = this._bucket(this.progress);
    return ctx;
  }
  ready() { return !!this.ctx && !!this.master && !this._failed; }
  resume() {
    try { if (!this.init()) return Promise.resolve(); if (this.ctx.state !== 'running') return this.ctx.resume(); } catch (e) { /* stay silent */ }
    return Promise.resolve();
  }
  setMasterVolume(v) {
    this._masterVol = clamp(typeof v === 'number' ? v : 0.7, 0, 1);
    if (!this.ready()) return;
    try { this.master.gain.setTargetAtTime(this._masterVol, this.ctx.currentTime, 0.02); }
    catch (e) { this.master.gain.value = this._masterVol; }
  }
  /* ---- reverb ---- */
  _bucket(t) { return clamp(Math.round(t * 10), 0, 10); }
  // Synthetic IR: filtered decaying noise + early taps. Fuller room => shorter and darker.
  _makeIR(t) {
    const c = this.ctx, sr = c.sampleRate, q = this._bucket(t);
    const dur = clamp(0.75 + 0.9 * t + 2.6 * t * t, 0.7, 4.4), len = Math.max(64, Math.floor(sr * dur));
    const buf = c.createBuffer(2, len, sr), damp = 0.5 - 0.4 * t;
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch), r = mulberry32(0x9e37 + q * 131 + ch * 7919);
      const pre = Math.floor(sr * (0.004 + ch * 0.0009));
      let y = 0;
      for (let i = 0; i < len; i++) {
        const x = r() * 2 - 1, u = i / len;
        y += damp * (x - y); // one-pole LP standing in for air + fabric absorption
        d[i] = i < pre ? 0 : (i < pre + 40 ? x * 0.7 : y) * Math.pow(1 - u, 1.6 + 1.4 * t) * Math.exp(-2.1 * u);
      }
      for (let e = 0; e < EARLY.length; e++) {
        const idx = Math.floor(EARLY[e][0] * sr * (1 + (ch ? 0.041 : -0.033)));
        if (idx < len) d[idx] += EARLY[e][1] * (0.55 + 0.6 * t);
      }
    }
    return buf;
  }
  // Crossfading two convolvers so raising the tail never chops the one already ringing.
  _swapIR() {
    const now = this.ctx.currentTime, toA = this._convActive === 'B';
    const conv = toA ? this._convA : this._convB, wet = toA ? this._wetA : this._wetB, old = toA ? this._wetB : this._wetA;
    conv.buffer = this._makeIR(this.progress);
    wet.gain.cancelScheduledValues(now); old.gain.cancelScheduledValues(now);
    wet.gain.setValueAtTime(0.0001, now); wet.gain.setTargetAtTime(this._wet, now, 0.6);
    old.gain.setTargetAtTime(0.0001, now, 0.9);
    this._convActive = toA ? 'A' : 'B';
  }
  duck(seconds = 0.4) { this._duckTo(0.3, clamp(seconds, 0.05, 6), 0.4); }
  _duckTo(low, hold, release) {
    if (!this.ready()) return;
    const g = this.duckGain.gain, now = this.ctx.currentTime;
    try {
      if (g.cancelAndHoldAtTime) g.cancelAndHoldAtTime(now); else g.cancelScheduledValues(now);
      g.setTargetAtTime(clamp(low, 0.02, 1), now, 0.05);
      g.setTargetAtTime(1, now + hold, Math.max(0.08, release / 3));
    } catch (e) { g.value = 1; }
  }
  /* ---- primitives ---- */
  _noiseBuf(kind) {
    if (this._noiseCache[kind]) return this._noiseCache[kind];
    const c = this.ctx, sr = c.sampleRate, len = Math.floor(sr * 3);
    const buf = c.createBuffer(1, len, sr), d = buf.getChannelData(0), r = mulberry32(0xbeef + len);
    if (kind === 'white') {
      for (let i = 0; i < len; i++) d[i] = r() * 2 - 1;
    } else if (kind === 'pink') {
      let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
      for (let i = 0; i < len; i++) {
        const w = r() * 2 - 1;
        b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759; b2 = 0.969 * b2 + w * 0.1538522;
        b3 = 0.8665 * b3 + w * 0.3104856; b4 = 0.55 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.016898;
        d[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.16; b6 = w * 0.115926;
      }
    } else {
      let last = 0;
      for (let i = 0; i < len; i++) { last = (last + 0.02 * (r() * 2 - 1)) / 1.02; d[i] = last * 3.2; }
    }
    return (this._noiseCache[kind] = buf);
  }
  // Deterministic when the caller pins a rate or seed, organic otherwise.
  _randFor(opts) {
    if (opts.rate != null || opts.seed != null)
      return mulberry32((((opts.seed | 0) * 2654435761) ^ Math.round((opts.rate || 1) * 4096) ^ 0x51ed) >>> 0);
    return Math.random;
  }
  _open(opts, name) {
    const c = this.ctx;
    const v = { name, t: c.currentTime + (opts.delay || 0), nodes: [], srcs: [], rate: clamp(opts.rate || 1, 0.25, 4), q: opts.q, detune: opts.detune || 0, rand: this._randFor(opts) };
    const head = c.createGain();
    head.gain.value = clamp(opts.gain == null ? 1 : opts.gain, 0, 4);
    v.in = head; v.nodes.push(head);
    let tail = head;
    if (opts.pan && c.createStereoPanner) {
      const p = c.createStereoPanner(); p.pan.value = clamp(opts.pan, -1, 1);
      tail.connect(p); v.nodes.push(p); tail = p;
    }
    tail.connect(opts.bus || this.voiceBus);
    const send = opts.send == null ? 0.12 : opts.send;
    if (send > 0) { const s = c.createGain(); s.gain.value = send; tail.connect(s); s.connect(this._revIn); v.nodes.push(s); }
    this._live.add(v);
    return v;
  }
  _hz(v, f) { return clamp(f * v.rate, 12, this.ctx.sampleRate * 0.45); }
  _env(p, t, atk, hold, dur, peak) {
    const hi = Math.max(0.0002, peak);
    p.setValueAtTime(0.0001, t);
    p.exponentialRampToValueAtTime(hi, t + Math.max(0.001, atk));
    if (hold) p.setValueAtTime(hi, t + atk + hold);
    p.exponentialRampToValueAtTime(0.0001, t + Math.max(dur, atk + (hold || 0) + 0.01));
  }
  _go(src, t, dur, sustain, offset) {
    const at = Math.max(t, this.ctx.currentTime);
    if (sustain) { src.__stopAt = -1; src.start(at, offset || 0); }
    else { const st = t + dur + 0.03; src.start(at, offset || 0); src.stop(st); src.__stopAt = st; } // start must precede stop
    return src;
  }
  // Noise voice. sustain:true leaves the loop running for a handle to release.
  _nz(v, o) {
    const c = this.ctx, t = v.t + (o.at || 0), dur = Math.max(0.004, (o.dur || 0.05) / v.rate);
    const src = c.createBufferSource();
    src.buffer = this._noiseBuf(o.kind || 'white'); src.loop = true;
    if (o.playbackRate) src.playbackRate.value = clamp(o.playbackRate, 0.1, 6);
    const f = c.createBiquadFilter();
    f.type = o.type || 'bandpass'; f.Q.value = clamp(o.q == null ? (v.q == null ? 1 : v.q) : o.q, 0.0001, 30);
    f.frequency.setValueAtTime(this._hz(v, o.f0 || 1000), t);
    if (o.f1) f.frequency.exponentialRampToValueAtTime(this._hz(v, o.f1), t + dur);
    const g = c.createGain();
    this._env(g.gain, t, o.atk == null ? Math.min(0.008, dur * 0.3) : o.atk, o.hold, dur, o.gain == null ? 0.1 : o.gain);
    src.connect(f).connect(g).connect(o.dest || v.in);
    v.nodes.push(src, f, g);
    v.srcs.push(this._go(src, t, dur, o.sustain, v.rand() * Math.max(0.02, src.buffer.duration - dur - 0.05)));
    return { src, f, g };
  }
  _tn(v, o) {
    const c = this.ctx, t = v.t + (o.at || 0), dur = Math.max(0.005, (o.dur || 0.1) / v.rate);
    const osc = c.createOscillator();
    osc.type = o.type || 'sine';
    osc.frequency.setValueAtTime(this._hz(v, o.f0 == null ? 440 : o.f0), t);
    if (o.f1) osc.frequency.exponentialRampToValueAtTime(this._hz(v, o.f1), t + dur);
    const dt = v.detune + (o.detune || 0);
    if (dt) osc.detune.value = dt;
    const g = c.createGain();
    this._env(g.gain, t, o.atk == null ? Math.min(0.006, dur * 0.15) : o.atk, o.hold, dur, o.gain == null ? 0.05 : o.gain);
    osc.connect(g).connect(o.dest || v.in);
    v.nodes.push(osc, g);
    v.srcs.push(this._go(osc, t, dur, o.sustain));
    return { osc, g };
  }
  // depth -> param: wow/flutter, hinge wobble, AM flutter, runner squeal.
  _lfo(v, o) {
    const c = this.ctx, t = v.t + (o.at || 0), dur = Math.max(0.02, (o.dur || 0.3) / v.rate);
    const l = c.createOscillator();
    l.type = o.type || 'sine'; l.frequency.value = clamp(o.rate || 5, 0.05, 400);
    const g = c.createGain(); g.gain.value = o.depth == null ? 10 : o.depth;
    l.connect(g).connect(o.target);
    v.nodes.push(l, g); v.srcs.push(this._go(l, t, dur, o.sustain));
    return l;
  }
  /* ---- composites ---- */
  _thud(v, o) {
    const f = o.f || 110, g = o.gain || 0.1, d = o.dur || 0.16;
    this._tn(v, { at: o.at, dur: d, gain: g * 0.7, f0: f, f1: f * 0.62 });
    this._nz(v, { at: o.at, dur: d * 0.6, gain: g * 0.9, kind: o.kind || 'brown', type: 'lowpass', f0: f * 6, f1: f * 1.8, q: 0.7 });
  }
  _ping(v, o) {
    const ratios = o.ratios || [1, 2.02, 3.41, 5.62, 8.1];
    for (let i = 0; i < ratios.length; i++) {
      const f = (o.base || 800) * ratios[i] * (1 + (v.rand() - 0.5) * (o.jitter || 0.04));
      if (f > this.ctx.sampleRate * 0.45) continue;
      this._tn(v, { at: (o.at || 0) + i * 0.0012, dur: (o.dur || 0.5) * (1 - i * 0.13), gain: (o.gain || 0.05) / (1 + i * (o.rolloff == null ? 1.5 : o.rolloff)), f0: f, type: o.type || 'sine', detune: i * 3 });
    }
    if (o.transient !== false) this._nz(v, { at: o.at, dur: 0.013, gain: (o.gain || 0.05) * 0.8, type: 'highpass', f0: (o.base || 800) * 1.6, q: 0.4 });
  }
  _rattle(v, o) {
    const n = o.n || 4, gap = o.gap || 0.02;
    let t = o.at || 0;
    for (let i = 0; i < n; i++) {
      this._nz(v, {
        at: t, dur: (o.dur || 0.02) * (0.6 + v.rand() * 0.8), gain: (o.gain || 0.04) * (0.5 + v.rand() * 0.7) * (1 - i / (n + 2)),
        kind: o.kind || 'white', type: o.type || 'bandpass', f0: (o.f0 || 2400) * (0.75 + v.rand() * 0.5),
        f1: o.f1 ? o.f1 * (0.8 + v.rand() * 0.4) : undefined, q: o.q == null ? 1.4 : o.q,
      });
      t += gap * (0.45 + v.rand() * 1.1);
    }
    return t;
  }
  /* ---- voice lifecycle ---- */
  _arm(v) {
    const c = this.ctx;
    let done = false;
    const kill = () => {
      if (done) return;
      done = true;
      this._live.delete(v);
      if (v._t != null) { clearTimeout(v._t); this._timers.delete(v._t); v._t = null; }
      for (let i = 0; i < v.nodes.length; i++) { try { v.nodes[i].onended = null; v.nodes[i].disconnect(); } catch (e) { /* already gone */ } }
      v.nodes.length = 0;
    };
    v.kill = kill;
    let last = null, best = -Infinity;
    for (const s of v.srcs) { const st = s.__stopAt == null ? -1 : s.__stopAt; if (st > best) { best = st; last = s; } }
    if (last && best > 0) last.onended = kill; // teardown rides the last source to finish
    v._t = setTimeout(kill, best > 0 ? Math.max(160, (best - c.currentTime) * 1000 + 300) : 40000);
    this._timers.add(v._t);
  }  _release(v, fade) {
    const now = this.ctx.currentTime, f = Math.max(0.004, fade || 0.05);
    try { v.in.gain.cancelScheduledValues(now); v.in.gain.setTargetAtTime(0.0001, now, f / 3); }
    catch (e) { v.in.gain.value = 0; }
    for (const s of v.srcs) { try { s.__stopAt = now + f + 0.02; s.stop(s.__stopAt); } catch (e) { /* never started */ } }
    this._timers.add(setTimeout(() => { if (v.kill) v.kill(); }, (f + 0.35) * 1000)); // a loop has no natural 'ended'
  }
  _close(v, sustain) {
    this._arm(v);
    const self = this;
    const h = { name: v.name, get playing() { return self._live.has(v); }, stop(fade) { self._release(v, fade == null ? 0.06 : fade); return h; } };
    if (sustain) this._timers.add(setTimeout(() => h.stop(0.08), 20000)); // a dropped handle must not leak a source
    return h;
  }
  /* ---- one-shots ---- */
  _stepSoft(o) {
    const v = this._open(o, 'step_soft'), r = v.rand, g = 0.13 * (0.78 + r() * 0.45);
    this._thud(v, { dur: 0.085, gain: g * 0.55, f: 78 * (0.9 + r() * 0.22) });
    this._nz(v, { at: 0.001, dur: 0.09, gain: g * 0.7, kind: 'pink', type: 'lowpass', f0: 780 + r() * 420, f1: 240, q: 0.6 });
    this._rattle(v, { at: 0.004, n: 3, gap: 0.016, dur: 0.014, gain: g * 0.14, f0: 2600, q: 1.1 }); // cloth shifts underfoot
    return this._close(v);
  }
  _stepWood(o) {
    const v = this._open(o, 'step_wood'), r = v.rand, g = 0.15 * (0.8 + r() * 0.4), f = 168 * (0.88 + r() * 0.26);
    this._thud(v, { dur: 0.1, gain: g, f });
    this._ping(v, { dur: 0.13, gain: g * 0.3, base: f * 2.9, jitter: 0.05, rolloff: 1.9, transient: false });
    this._nz(v, { at: 0.001, dur: 0.05, gain: g * 0.5, f0: 1500 + r() * 900, f1: 620, q: 1.1 });
    return this._close(v);
  }
  _pick(o) {
    const v = this._open({ ...o, send: o.send == null ? 0.16 : o.send }, 'pick'), r = v.rand;
    this._nz(v, { dur: 0.055, gain: 0.05 * (0.7 + r() * 0.6), f0: 2100, f1: 900, q: 1.5 });
    this._nz(v, { at: 0.03, dur: 0.02, gain: 0.025, kind: 'pink', type: 'highpass', f0: 3200, q: 0.5 }); // contact releases
    this._tn(v, { at: 0.001, dur: 0.06, gain: 0.02, f0: 430 * (0.94 + r() * 0.12), f1: 380 });
    return this._close(v);
  }
  _place(o) {
    const v = this._open({ ...o, send: o.send == null ? 0.18 : o.send }, 'place'), r = v.rand, g = 0.12 * (0.8 + r() * 0.4);
    this._thud(v, { dur: 0.075, gain: g, f: 150 * (0.9 + r() * 0.2) });
    this._nz(v, { at: 0.004, dur: 0.045, gain: g * 0.4, f0: 1200, f1: 500, q: 1.2 });
    return this._close(v);
  }
  // Hollow cardboard: two membrane-ish partials, a fast air thump, then paper.
  _boxDrop(o) {
    const v = this._open({ ...o, send: o.send == null ? 0.24 : o.send }, 'box_drop'), r = v.rand, g = 0.16 * (0.82 + r() * 0.4);
    this._tn(v, { dur: 0.2, gain: g * 0.55, f0: 178, f1: 132 }); this._tn(v, { dur: 0.16, gain: g * 0.32, f0: 265, f1: 214, type: 'triangle' });
    this._nz(v, { dur: 0.09, gain: g * 0.8, kind: 'brown', f0: 430, f1: 180, q: 2.4 });
    this._rattle(v, { at: 0.006, n: 6, gap: 0.014, dur: 0.03, gain: g * 0.3, kind: 'pink', type: 'highpass', f0: 2200, f1: 3600, q: 0.7 });
    this._nz(v, { at: 0.02, dur: 0.14, gain: g * 0.22, f0: 1700, f1: 700, q: 1.1 }); // flap swings back
    return this._close(v);
  }
  _clothRustle(o) {
    const v = this._open({ ...o, send: o.send == null ? 0.1 : o.send }, 'cloth_rustle'), r = v.rand;
    for (let i = 0; i < 7; i++) this._nz(v, { at: i * 0.028 + r() * 0.014, dur: 0.03 + r() * 0.05, gain: 0.075 * (0.35 + r() * 0.8), kind: 'pink', f0: 1100 + r() * 1500, f1: 500 + r() * 500, q: 0.8 });
    return this._close(v);
  }
  _clothShift(o) {
    const v = this._open({ ...o, send: o.send == null ? 0.06 : o.send, gain: (o.gain == null ? 1 : o.gain) * 0.55 }, 'cloth_shift');
    this._nz(v, { dur: 0.11, gain: 0.05, kind: 'pink', type: 'lowpass', f0: 1500, f1: 500, q: 0.6, atk: 0.04 });
    this._nz(v, { at: 0.05, dur: 0.07, gain: 0.028, f0: 2300, f1: 1200, q: 0.9, atk: 0.02 });
    return this._close(v);
  }
  _paper(o) {
    const v = this._open({ ...o, send: o.send == null ? 0.1 : o.send }, 'paper');
    this._rattle(v, { n: 7, gap: 0.021, dur: 0.022, gain: 0.055, type: 'highpass', f0: 2600, q: 0.6 });
    this._nz(v, { at: 0.02, dur: 0.13, gain: 0.022, kind: 'pink', f0: 4200, f1: 1800, q: 0.8, atk: 0.05 });
    return this._close(v);
  }
  _journal(o) {
    const v = this._open({ ...o, send: o.send == null ? 0.2 : o.send }, 'journal'), r = v.rand;
    this._nz(v, { dur: 0.2, gain: 0.045, kind: 'pink', f0: 1600 + r() * 800, f1: 3400, q: 0.7, atk: 0.06 });
    this._rattle(v, { at: 0.03, n: 4, gap: 0.045, dur: 0.02, gain: 0.035, type: 'highpass', f0: 2800, q: 0.6 });
    this._nz(v, { at: 0.17, dur: 0.09, gain: 0.04, kind: 'pink', type: 'lowpass', f0: 2600, f1: 900, q: 0.6, atk: 0.01 }); // page lands
    return this._close(v);
  }
  _glassClink(o) {
    const v = this._open({ ...o, send: o.send == null ? 0.34 : o.send }, 'glass_clink'), r = v.rand;
    this._ping(v, { dur: 0.55, gain: 0.05, base: 1850 * (0.82 + r() * 0.5), ratios: [1, 2.71, 5.43, 8.9], jitter: 0.03, rolloff: 2.2 });
    this._nz(v, { dur: 0.014, gain: 0.03, type: 'highpass', f0: 4200, q: 0.4 });
    return this._close(v);
  }
  _ceramic(o) {
    const v = this._open({ ...o, send: o.send == null ? 0.26 : o.send }, 'ceramic'), r = v.rand, b = 620 * (0.85 + r() * 0.35);
    this._thud(v, { dur: 0.06, gain: 0.055, f: b * 0.36 });
    this._ping(v, { dur: 0.26, gain: 0.05, base: b, ratios: [1, 2.16, 3.61], jitter: 0.04, rolloff: 1.8, type: 'triangle' });
    this._nz(v, { dur: 0.02, gain: 0.035, kind: 'pink', f0: 2600, f1: 1400, q: 1.1 });
    return this._close(v);
  }
  _metal(o) {
    const v = this._open({ ...o, send: o.send == null ? 0.3 : o.send }, 'metal'), r = v.rand, b = 940 * (0.8 + r() * 0.5);
    this._ping(v, { dur: 0.7, gain: 0.045, base: b, ratios: [1, 1.62, 2.41, 3.17, 4.83], jitter: 0.02, rolloff: 1.35 });
    this._tn(v, { dur: 0.5, gain: 0.014, f0: b * 1.03 }); // a beating pair reads as alloy, not a bell
    this._nz(v, { dur: 0.02, gain: 0.04, f0: 3800, q: 0.8 });
    return this._close(v);
  }
  _woodKnock(o) {
    const v = this._open({ ...o, send: o.send == null ? 0.22 : o.send }, 'wood_knock'), r = v.rand, g = 0.12 * (0.8 + r() * 0.4), f = 210 * (0.85 + r() * 0.35);
    this._thud(v, { dur: 0.12, gain: g, f });
    this._ping(v, { dur: 0.09, gain: g * 0.35, base: f * 3.2, ratios: [1, 2.34, 4.1], jitter: 0.05, rolloff: 2, transient: false });
    this._nz(v, { dur: 0.026, gain: g * 0.55, f0: 1700, f1: 700, q: 1.6 });
    return this._close(v);
  }
  _plasticBag(o) {
    const v = this._open({ ...o, send: o.send == null ? 0.1 : o.send }, 'plastic_bag'), r = v.rand, g = 0.05;
    for (let i = 0; i < 12; i++) this._nz(v, { at: i * 0.019 + r() * 0.012, dur: 0.008 + r() * 0.02, gain: g * (0.3 + r() * 0.9), type: 'highpass', f0: 3200 + r() * 2600, q: 0.5 });
    this._nz(v, { at: 0.03, dur: 0.18, gain: g * 0.4, kind: 'pink', f0: 5200, f1: 2400, q: 0.9, atk: 0.06 });
    return this._close(v);
  }
  _drawerSlide(o) {
    const v = this._open({ ...o, send: o.send == null ? 0.2 : o.send }, 'drawer_slide'), r = v.rand, g = 0.09;
    this._nz(v, { dur: 0.42, gain: g, kind: 'pink', f0: 620, f1: 1500, q: 2.2, atk: 0.05 });
    this._nz(v, { at: 0.02, dur: 0.38, gain: g * 0.35, type: 'highpass', f0: 2800, f1: 4200, q: 0.7, atk: 0.08 });
    const s = this._tn(v, { at: 0.1, dur: 0.28, gain: 0.012, f0: 1180 * (0.9 + r() * 0.3), f1: 1500, type: 'triangle', atk: 0.09 });
    this._lfo(v, { at: 0.1, dur: 0.28, rate: 7.5 + r() * 5, depth: 90, target: s.osc.frequency }); // dry-runner squeal
    this._thud(v, { at: 0.4, dur: 0.1, gain: g * 0.7, f: 128 }); // runner meets the end stop
    return this._close(v);
  }
  _drawerOpen(o) {
    const v = this._open({ ...o, send: o.send == null ? 0.22 : o.send }, 'drawer_open'), r = v.rand;
    this._nz(v, { dur: 0.02, gain: 0.06, f0: 2400, q: 2 }); this._tn(v, { dur: 0.03, gain: 0.02, f0: 1250, f1: 1100, type: 'triangle' }); // latch breaks
    this._nz(v, { at: 0.02, dur: 0.3, gain: 0.08, kind: 'pink', f0: 900, f1: 1900, q: 2.4, atk: 0.04 });
    const s = this._tn(v, { at: 0.06, dur: 0.2, gain: 0.009, f0: 1450 * (0.9 + r() * 0.25), f1: 1150, type: 'triangle', atk: 0.07 });
    this._lfo(v, { at: 0.06, dur: 0.2, rate: 9 + r() * 6, depth: 110, target: s.osc.frequency });
    this._rattle(v, { at: 0.24, n: 3, gap: 0.02, dur: 0.02, gain: 0.02, f0: 1800, q: 1.6 }); // contents shift
    this._thud(v, { at: 0.31, dur: 0.09, gain: 0.07, f: 118 });
    return this._close(v);
  }
  _drawerClose(o) {
    const v = this._open({ ...o, send: o.send == null ? 0.24 : o.send }, 'drawer_close'), r = v.rand;
    this._nz(v, { dur: 0.26, gain: 0.07, kind: 'pink', f0: 1700, f1: 620, q: 2.1, atk: 0.03 });
    this._rattle(v, { at: 0.05, n: 3, gap: 0.03, dur: 0.018, gain: 0.018, f0: 2100 * (0.8 + r() * 0.5), q: 1.8 });
    this._thud(v, { at: 0.24, dur: 0.13, gain: 0.13, f: 105 });
    this._nz(v, { at: 0.25, dur: 0.03, gain: 0.05, kind: 'brown', type: 'lowpass', f0: 900, f1: 260, q: 0.7 });
    return this._close(v);
  }
  _doorLatch(o) {
    const v = this._open({ ...o, send: o.send == null ? 0.28 : o.send }, 'door_latch'), r = v.rand, g = 0.07 * (0.85 + r() * 0.3);
    this._nz(v, { dur: 0.02, gain: g, f0: 2200 * (0.85 + r() * 0.4), q: 3 });
    this._tn(v, { dur: 0.045, gain: g * 0.45, f0: 1650, f1: 1450, type: 'triangle' });
    this._thud(v, { at: 0.002, dur: 0.05, gain: g * 0.5, f: 240 });
    return this._close(v);
  }
  _doorOpen(o) {
    const v = this._open({ ...o, send: o.send == null ? 0.3 : o.send }, 'door_open'), r = v.rand;
    this._doorLatch({ ...o, gain: (o.gain == null ? 1 : o.gain) * 0.6, delay: 0 });
    // creak: a narrow band whose centre creeps upward while an LFO wobbles it
    const a = this._nz(v, { at: 0.06, dur: 0.6, gain: 0.05, kind: 'pink', f0: 520, f1: 1250, q: 7.5, atk: 0.09 });
    this._lfo(v, { at: 0.06, dur: 0.6, rate: 4.2 + r() * 2.5, depth: 190, target: a.f.frequency });
    const b = this._tn(v, { at: 0.1, dur: 0.5, gain: 0.007, f0: 760, f1: 1010, type: 'triangle', atk: 0.12 });
    this._lfo(v, { at: 0.1, dur: 0.5, rate: 6.1, depth: 60, target: b.osc.frequency });
    this._nz(v, { at: 0.6, dur: 0.1, gain: 0.03, kind: 'brown', type: 'lowpass', f0: 500, f1: 180, q: 0.8, atk: 0.03 });
    return this._close(v);
  }
  _doorClose(o) {
    const v = this._open({ ...o, send: o.send == null ? 0.4 : o.send }, 'door_close'), r = v.rand;
    this._thud(v, { dur: 0.24, gain: 0.2, f: 74 * (0.95 + r() * 0.1) });
    this._nz(v, { dur: 0.07, gain: 0.12, kind: 'brown', type: 'lowpass', f0: 1200, f1: 200, q: 0.8 });
    this._ping(v, { at: 0.005, dur: 0.22, gain: 0.02, base: 1100, ratios: [1, 1.83, 3.2], rolloff: 2.4, transient: false });
    this._doorLatch({ ...o, gain: (o.gain == null ? 1 : o.gain) * 0.5, delay: 0.06 });
    this._nz(v, { at: 0.09, dur: 0.16, gain: 0.03, kind: 'pink', f0: 900, f1: 400, q: 3.5 }); // the frame flexes
    return this._close(v);
  }
  // The last door. Heavier, and the room keeps talking after it.
  _doorShutEnd(o) {
    const v = this._open({ ...o, send: o.send == null ? 0.6 : o.send }, 'door_shut_end');
    this._thud(v, { dur: 0.42, gain: 0.26, f: 62 });
    this._tn(v, { at: 0.02, dur: 1.5, gain: 0.05, f0: 88, f1: 70, atk: 0.03 }); this._tn(v, { at: 0.02, dur: 1.2, gain: 0.03, f0: 132, f1: 121, type: 'triangle', atk: 0.05 }); // room modes
    this._nz(v, { dur: 0.12, gain: 0.16, kind: 'brown', type: 'lowpass', f0: 1500, f1: 180, q: 0.7 });
    this._doorLatch({ ...o, gain: (o.gain == null ? 1 : o.gain) * 0.7, delay: 0.12 });
    this._nz(v, { at: 0.18, dur: 0.5, gain: 0.02, kind: 'pink', f0: 700, f1: 320, q: 2.5, atk: 0.1 });
    return this._close(v);
  }
  _keyInsert(o) {
    const v = this._open({ ...o, send: o.send == null ? 0.2 : o.send }, 'key_insert');
    this._rattle(v, { n: 6, gap: 0.012, dur: 0.012, gain: 0.028, f0: 3400, q: 4 }); // bit against the pin
    this._nz(v, { at: 0.03, dur: 0.1, gain: 0.03, kind: 'pink', f0: 2000, f1: 3000, q: 3.5, atk: 0.02 });
    this._tn(v, { at: 0.13, dur: 0.05, gain: 0.02, f0: 1500, f1: 1300, type: 'triangle' });
    return this._close(v);
  }
  _keyJingle(o) {
    const v = this._open({ ...o, send: o.send == null ? 0.32 : o.send }, 'key_jingle'), r = v.rand;
    for (let i = 0; i < 7; i++) this._ping(v, { at: r() * 0.16, dur: 0.14 + r() * 0.22, gain: 0.016 + r() * 0.014, base: 1500 * (0.7 + r() * 0.9), ratios: [1, 2.31, 4.02], rolloff: 1.9 });
    return this._close(v);
  }
  _lockOpen(o) {
    const v = this._open({ ...o, send: o.send == null ? 0.3 : o.send }, 'lock_open'), r = v.rand;
    this._keyJingle({ ...o, gain: (o.gain == null ? 1 : o.gain) * 0.45 });
    this._nz(v, { at: 0.08, dur: 0.02, gain: 0.05, f0: 2600 * (0.9 + r() * 0.3), q: 4 });
    this._nz(v, { at: 0.18, dur: 0.16, gain: 0.035, kind: 'pink', f0: 1400, f1: 2600, q: 5, atk: 0.03 }); // cylinder turns
    this._tn(v, { at: 0.19, dur: 0.09, gain: 0.014, f0: 620, f1: 520, type: 'triangle' });
    this._thud(v, { at: 0.34, dur: 0.1, gain: 0.09, f: 140 });
    return this._close(v);
  }
  // Sustained scrape: returns a handle, call .stop() when the drag ends.
  _furnitureDrag(o) {
    const v = this._open({ ...o, send: o.send == null ? 0.26 : o.send }, 'furniture_drag'), r = v.rand;
    const body = this._nz(v, { dur: 90, gain: 0.1, kind: 'pink', f0: 480, q: 3.2, sustain: true, atk: 0.12 });
    this._lfo(v, { dur: 90, rate: 1.7 + r() * 1.2, depth: 190, target: body.f.frequency, sustain: true });
    const grit = this._nz(v, { at: 0.05, dur: 90, gain: 0.03, type: 'highpass', f0: 2600, q: 0.8, sustain: true, atk: 0.2 });
    this._lfo(v, { at: 0.05, dur: 90, rate: 0.9, depth: 700, target: grit.f.frequency, sustain: true });
    this._tn(v, { dur: 90, gain: 0.04, f0: 58, sustain: true, atk: 0.25 }); // floor rumble
    return this._close(v, true);
  }
  _furnitureStop(o) {
    const v = this._open({ ...o, send: o.send == null ? 0.3 : o.send }, 'furniture_stop');
    this._nz(v, { dur: 0.12, gain: 0.06, kind: 'pink', f0: 1600, f1: 500, q: 2.2 });
    this._thud(v, { at: 0.005, dur: 0.16, gain: 0.1, f: 96 });
    return this._close(v);
  }
  _furnitureSettle(o) {
    const v = this._open({ ...o, send: o.send == null ? 0.35 : o.send }, 'furniture_settle'), r = v.rand;
    const a = this._tn(v, { at: 0.02, dur: 0.3, gain: 0.014, f0: 300 * (0.7 + r() * 0.9), f1: 210, type: 'triangle', atk: 0.14 });
    this._lfo(v, { at: 0.02, dur: 0.3, rate: 5.5 + r() * 4, depth: 40, target: a.osc.frequency }); // a joist slips
    this._nz(v, { at: 0.05, dur: 0.22, gain: 0.02, kind: 'pink', f0: 700, f1: 1500, q: 5, atk: 0.1 });
    this._thud(v, { at: 0.26, dur: 0.1, gain: 0.05, f: 175 }); // and breaks
    return this._close(v);
  }
  _lampSwitch(o) {
    const v = this._open({ ...o, send: o.send == null ? 0.14 : o.send }, 'lamp_switch');
    this._nz(v, { dur: 0.012, gain: 0.07, f0: 2800, q: 2.5 }); this._tn(v, { dur: 0.03, gain: 0.02, f0: 1700, f1: 1200, type: 'triangle' });
    this._nz(v, { at: 0.035, dur: 0.012, gain: 0.05, f0: 2200, q: 2.5 }); // second contact
    this._tn(v, { at: 0.05, dur: 0.5, gain: 0.006, f0: 100, atk: 0.12 }); this._tn(v, { at: 0.05, dur: 0.5, gain: 0.004, f0: 300, atk: 0.16 }); // filament hum
    return this._close(v);
  }
  _clockTick(o) {
    const v = this._open({ ...o, send: o.send == null ? 0.16 : o.send }, 'clock_tick'), r = v.rand;
    this._nz(v, { dur: 0.011, gain: 0.045 * (0.85 + r() * 0.3), f0: 2400 * (0.92 + r() * 0.18), q: 3.5 });
    this._tn(v, { dur: 0.022, gain: 0.014, f0: 1250, f1: 1100, type: 'triangle' });
    return this._close(v);
  }
  _clockChimeFar(o) {
    const v = this._open({ ...o, send: o.send == null ? 0.7 : o.send }, 'clock_chime_far'), b = 262;
    [1, 2.01, 3.02].forEach((m, i) => {
      this._tn(v, { at: i * 0.05, dur: 1.6 - i * 0.25, gain: 0.03 / (1 + i * 1.6), f0: b * m, atk: 0.06 });
      this._tn(v, { at: i * 0.05, dur: 1.2 - i * 0.2, gain: 0.014 / (1 + i), f0: b * m * 2.01, type: 'triangle', atk: 0.08 });
    });
    this._nz(v, { dur: 0.3, gain: 0.008, kind: 'brown', type: 'lowpass', f0: 700, q: 0.6, atk: 0.1 });
    return this._close(v);
  }
  _radioStatic(o) {
    const v = this._open({ ...o, send: o.send == null ? 0.2 : o.send }, 'radio_static'), r = v.rand, d = 0.55;
    const a = this._nz(v, { dur: d, gain: 0.06, f0: 900, f1: 2100, q: 1.1, atk: 0.02 });
    this._lfo(v, { dur: d, rate: 3.4 + r() * 3, depth: 900, target: a.f.frequency });
    this._nz(v, { dur: d, gain: 0.02, kind: 'pink', type: 'highpass', f0: 3000, q: 0.6, atk: 0.05 });
    this._rattle(v, { at: 0.04, n: 5, gap: 0.09, dur: 0.015, gain: 0.03, f0: 3200, q: 2 });
    return this._close(v);
  }
  _radioTone(o) {
    const v = this._open({ ...o, send: o.send == null ? 0.25 : o.send }, 'radio_tone'), r = v.rand, d = 0.9;
    // valve radio: phone-bandwidth carrier with AM flutter, 50 Hz mains hum, valve hiss
    const carrier = this._tn(v, { dur: d, gain: 0.045, f0: 640 * (0.9 + r() * 0.3), f1: 660, type: 'triangle', atk: 0.05 });
    this._lfo(v, { dur: d, rate: 5.5, depth: 0.4, target: carrier.g.gain });
    this._lfo(v, { dur: d, rate: 0.7, depth: 9, target: carrier.osc.detune });
    this._tn(v, { dur: d, gain: 0.012, f0: 1280, atk: 0.09 }); this._tn(v, { dur: d, gain: 0.02, f0: 50, atk: 0.02 });
    this._nz(v, { dur: d, gain: 0.012, kind: 'pink', f0: 1200, q: 0.7, atk: 0.04 });
    this._rattle(v, { at: 0.1, n: 3, gap: 0.22, dur: 0.02, gain: 0.02, f0: 2600, q: 3 });
    return this._close(v);
  }
  // Two notes, falling. Recognition, not victory.
  _discover(o) {
    const v = this._open({ ...o, send: o.send == null ? 0.5 : o.send }, 'discover'), r = v.rand, f1 = 392 * (1 + (r() - 0.5) * 0.01);
    [[0, f1, 1], [0.42, f1 * 0.84, 0.9]].forEach(([at, f, gg]) => {
      this._tn(v, { at, dur: 0.85, gain: 0.03 * gg, f0: f, atk: 0.06 });
      this._tn(v, { at, dur: 0.55, gain: 0.008 * gg, f0: f * 2, type: 'triangle', atk: 0.09 });
    });
    return this._close(v);
  }
  _breath(o) {
    const v = this._open({ ...o, send: o.send == null ? 0.05 : o.send, gain: (o.gain == null ? 1 : o.gain) * 0.6 }, 'breath'), r = v.rand, d = 0.75 + r() * 0.25;
    this._nz(v, { dur: d, gain: 0.03, kind: 'brown', f0: 480, f1: 900, q: 0.6, atk: d * 0.35 });
    this._nz(v, { at: d * 0.55, dur: d * 0.5, gain: 0.018, kind: 'pink', type: 'lowpass', f0: 1500, f1: 500, q: 0.5, atk: 0.06 });
    return this._close(v);
  }
  _uiTick(o) {
    const v = this._open({ ...o, send: o.send == null ? 0 : o.send, gain: (o.gain == null ? 1 : o.gain) * 0.85 }, 'ui_tick');
    this._tn(v, { dur: 0.018, gain: 0.05, f0: 1600, f1: 1450, type: 'triangle' });
    this._nz(v, { dur: 0.006, gain: 0.02, type: 'highpass', f0: 4200, q: 0.5 });
    return this._close(v);
  }
  /* ---- public ---- */
  play(name, opts = {}) {
    try {
      if (typeof name !== 'string' || !name) return null;
      const fn = this[cueMethod(name)];
      if (typeof fn !== 'function') return null; // unknown cue: silent no-op
      if (!this.init()) return null;
      if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
      return fn.call(this, opts || {}) || null;
    } catch (e) { return null; }
  }
  // Deterministic per id, 1.5-3 s, sine/triangle only, played off tape.
  motif(id) {
    try {
      if (!this.init()) return null;
      const n = ((Math.round(Number(id) || 0) % 12) + 12) % 12;
      const r = mulberry32((0x7a57 + n * 2654435761) >>> 0);
      const set = MOTIF_SETS[n % MOTIF_SETS.length];
      const len = 1.5 + r() * 1.5, count = 3 + Math.floor(r() * 3), c = this.ctx;
      const v = this._open({ bus: this.musicBus, send: 0, delay: 0 }, 'motif_' + n);
      const pre = c.createGain(); pre.gain.value = 1.7;
      const shaper = c.createWaveShaper(); shaper.curve = this._satCurve(); shaper.oversample = '2x';
      const band = c.createBiquadFilter(); band.type = 'bandpass'; band.frequency.value = 1150; band.Q.value = 0.55;
      const tilt = c.createBiquadFilter(); tilt.type = 'lowpass'; tilt.frequency.value = 3100;
      const snd = c.createGain(); snd.gain.value = 0.5;
      v.in.disconnect(); // was wired straight to musicBus
      v.in.connect(pre).connect(shaper).connect(band).connect(tilt).connect(this.musicBus);
      tilt.connect(snd).connect(this._revIn);
      v.nodes.push(pre, shaper, band, tilt, snd);
      const wow = c.createOscillator(); wow.frequency.value = 0.65 + r() * 0.5; // one slow LFO -> every note's detune
      const wowG = c.createGain(); wowG.gain.value = 7;
      wow.connect(wowG); v.nodes.push(wow, wowG); v.srcs.push(this._go(wow, v.t, len + 0.5));
      let t = 0.05;
      for (let i = 0; i < count; i++) {
        const f = set[Math.floor(r() * set.length)] * (r() < 0.25 ? 0.5 : 1);
        const d = Math.min(len - t, 0.28 + r() * 0.55);
        if (d <= 0.06) break;
        const amp = 0.055 * (0.7 + r() * 0.5);
        const a = this._tn(v, { at: t, dur: d, gain: amp, f0: f, atk: 0.05 + r() * 0.05 });
        const b = this._tn(v, { at: t + 0.012, dur: d * 0.8, gain: amp * 0.3, f0: f, type: 'triangle', atk: 0.08 });
        wowG.connect(a.osc.detune); wowG.connect(b.osc.detune);
        t += d * (0.7 + r() * 0.7);
        if (t > len - 0.2) break;
      }
      this._nz(v, { dur: len, gain: 0.006, kind: 'pink', f0: 2200, q: 0.6, atk: 0.2 }); // hiss bed
      this._duckTo(0.55, len + 0.2, 0.8);
      return this._close(v);
    } catch (e) { return null; }
  }
  _satCurve() {
    if (this._sat) return this._sat;
    const n = 1024, curve = new Float32Array(n);
    for (let i = 0; i < n; i++) curve[i] = Math.tanh(((i / (n - 1)) * 2 - 1) * 1.8) * 0.82;
    return (this._sat = curve);
  }
  /* ---- ambience ---- */
  startAmbience() {
    if (!this.init() || this._ambOn) return;
    try {
      const c = this.ctx, now = c.currentTime;
      if (c.state === 'suspended') c.resume().catch(() => {});
      // 6 persistent nodes: two loops, two filters, two gains. Nothing oscillates.
      const a = c.createBufferSource(); a.buffer = this._noiseBuf('brown'); a.loop = true;
      const la = c.createBiquadFilter(); la.type = 'lowpass'; la.Q.value = 0.4;
      const ga = c.createGain(); a.connect(la).connect(ga).connect(this.ambGain);
      const b = c.createBufferSource(); b.buffer = this._noiseBuf('pink'); b.loop = true; b.playbackRate.value = 0.87;
      const lb = c.createBiquadFilter(); lb.type = 'bandpass'; lb.Q.value = 0.6;
      const gb = c.createGain(); b.connect(lb).connect(gb).connect(this.ambGain);
      a.start(now, Math.random() * 2); b.start(now, Math.random() * 2);
      this._ambNodes = [a, la, ga, b, lb, gb];
      this._ambLP = la; this._ambGA = ga; this._ambBP = lb; this._ambGB = gb;
      this._ambOn = true;
      this.ambGain.gain.cancelScheduledValues(now);
      this.ambGain.gain.setValueAtTime(0.0001, now);
      this.ambGain.gain.setTargetAtTime(1, now, 0.8);
      this.setProgress(this.progress);
      this._scheduleAmbEvent();
    } catch (e) { this._ambOn = false; }
  }
  stopAmbience() {
    if (!this._ambOn) return;
    this._ambOn = false;
    if (this._ambTimer) { clearTimeout(this._ambTimer); this._ambTimer = null; }
    if (!this.ctx) { this._ambNodes = null; return; }
    const now = this.ctx.currentTime;
    try { this.ambGain.gain.cancelScheduledValues(now); this.ambGain.gain.setTargetAtTime(0.0001, now, 0.25); } catch (e) { /* ignore */ }
    const nodes = this._ambNodes;
    this._ambNodes = null;
    this._timers.add(setTimeout(() => {
      for (const n of nodes || []) {
        try { if (n.stop) n.stop(); } catch (e) { /* ignore */ }
        try { n.disconnect(); } catch (e) { /* ignore */ }
      }
    }, 1400));
  }
  _scheduleAmbEvent() {
    if (!this._ambOn || !this.ctx) return;
    const t = this.progress, min = 2.4 + 9 * t, max = 7 + 24 * t;
    this._ambTimer = setTimeout(() => { if (this._ambOn) { this._ambEvent(t); this._scheduleAmbEvent(); } }, (min + (max - min) * Math.random()) * 1000);
  }
  // A full room murmurs with things; an empty one only keeps the clock going.
  _ambEvent(t) {
    let sum = 0;
    const weights = AMB_EVENTS.map(([name, w], i) => {
      const x = i === AMB_EVENTS.length - 1 ? 0.2 + 0.7 * t : w * Math.pow(1 - t, 1.7);
      sum += x; return x;
    });
    let x = Math.random() * sum, name = 'clock_tick';
    for (let i = 0; i < weights.length; i++) { x -= weights[i]; if (x <= 0) { name = AMB_EVENTS[i][0]; break; } }
    this.play(name, { gain: 0.25 + 0.3 * (1 - t), pan: (Math.random() * 2 - 1) * 0.65, send: 0.12 + 0.45 * t, rate: 0.85 + Math.random() * 0.3 });
  }
  // The emotional core: a full room is soft and dead, an empty one is hard and echoey.
  setProgress(t) {
    this.progress = clamp(typeof t === 'number' && isFinite(t) ? t : 0, 0, 1);
    if (!this.ready()) return;
    const p = this.progress, now = this.ctx.currentTime;
    this._wet = 0.09 + 0.36 * p;
    const q = this._bucket(p);
    if (q !== this._irBucket) { this._irBucket = q; try { this._swapIR(); } catch (e) { /* keep the old IR */ } }
    try {
      this._wetA.gain.setTargetAtTime(this._convActive === 'A' ? this._wet : 0.0001, now, 0.7);
      this._wetB.gain.setTargetAtTime(this._convActive === 'B' ? this._wet : 0.0001, now, 0.7);
      if (this._ambOn && this._ambLP) {
        this._ambLP.frequency.setTargetAtTime(200 + 780 * p, now, 1.2); // fabric stops muffling the floor
        this._ambGA.gain.setTargetAtTime(0.5 - 0.22 * p, now, 1);
        this._ambBP.frequency.setTargetAtTime(340 + 620 * p, now, 1.2); // the HVAC sounds harder, closer
        this._ambGB.gain.setTargetAtTime(0.055 + 0.075 * p, now, 1);
      }
    } catch (e) { /* ignore */ }
  }
  /* ---- output ---- */
  getAudioStream() {
    try {
      if (!this.init()) return null;
      if (!this._streamDest) {
        if (!this.ctx.createMediaStreamDestination) return null;
        this._streamDest = this.ctx.createMediaStreamDestination();
        this.master.connect(this._streamDest);
      }
      if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
      return this._streamDest.stream;
    } catch (e) { return null; }
  }
  dispose() {
    this.stopAmbience(); this._ambOn = false;
    for (const t of this._timers) clearTimeout(t);
    this._timers.clear();
    for (const v of Array.from(this._live)) { try { this._release(v, 0.001); if (v.kill) v.kill(); } catch (e) { /* ignore */ } }
    this._live.clear();
    const all = [this.voiceBus, this.ambGain, this.musicBus, this.duckGain, this._revIn, this._convA, this._convB,
      this._wetA, this._wetB, this._revOut, this.busIn, this.hp, this.comp, this.master].concat(this._ambNodes || []);
    for (const n of all) { try { if (n) n.disconnect(); } catch (e) { /* ignore */ } }
    const ctx = this.ctx;
    this.ctx = null; this.master = null; this._ambNodes = null; this._streamDest = null; this._noiseCache = {};
    if (ctx && ctx.state !== 'closed') { try { const p = ctx.close(); if (p && p.catch) p.catch(() => {}); } catch (e) { /* ignore */ } }
  }
}

export default Foley;
