/**
 * Greywater music and ambience: the single source of truth for every musical
 * sample, ambience loop and ambience one-shot, plus the two playback engines.
 *
 * Everything is synthesised. Samples are rendered once, off the main thread,
 * with OfflineAudioContext (one small render per asset, awaited in turn, so
 * the page never stalls) and then played back with plain buffer sources, so
 * the running cost is a handful of looping sources, gains and filters.
 *
 * Shared by:
 *   - src/audio/music.ts, src/audio/ambience.ts   (game glue; imports this)
 *   - soundlab/index.html                          (a compiled copy is inlined
 *     between the @@MUSIC_RECIPES markers by scripts/build-soundlab.mjs, as
 *     window.GreywaterMusic)
 *   - scripts/music-render.mjs                     (offline WAV renders)
 *
 * Rules for this file: no imports, no DOM access, no game state. Engines take
 * a BaseAudioContext and an output node, and every method that schedules takes
 * an explicit `now`, so an OfflineAudioContext can render a whole scene ahead.
 *
 * The theme: D minor, 64 BPM, chords i - VI - iv - v (Dm, Bb, Gm, Am), two bars
 * each. The motif is the trailer's: D - A - Bb - G | A, answered by
 * D - A - Bb - C | D.
 */

// ───────────────────────────────────────────────────────────────────────────
// Basics
// ───────────────────────────────────────────────────────────────────────────

export const BPM = 64;
export const BEAT = 60 / BPM;
export const BAR = BEAT * 4;
/** One chord lasts two bars. */
export const SLOT = BAR * 2;

export type Chord = 'Dm' | 'Bb' | 'Gm' | 'Am' | 'A' | 'D' | 'D5';
export const PROG: Chord[] = ['Dm', 'Bb', 'Gm', 'Am'];
/** String voicings (MIDI), low to high, with smooth voice leading. */
const VOICING: Record<Chord, number[]> = {
  Dm: [38, 45, 50, 53, 57],
  Bb: [34, 41, 50, 53, 58],
  Gm: [31, 43, 50, 55, 58],
  Am: [33, 45, 48, 52, 57],
  A: [33, 45, 49, 52, 57],
  D: [38, 45, 50, 54, 57],
  D5: [38, 45, 50, 57, 62],
};
/** High "air" layer: violins doubling two chord tones an octave or two up. */
const AIR: Record<Chord, number[]> = {
  Dm: [65, 69], Bb: [65, 70], Gm: [67, 70], Am: [64, 69], A: [64, 69], D: [66, 69], D5: [69, 74],
};
/** The motif and its answer: [midi offset from D, beats]. */
export const MOTIF: [number, number][] = [[0, 1.5], [7, 0.5], [8, 1.5], [5, 0.5], [7, 4]];
export const ANSWER: [number, number][] = [[0, 1.5], [7, 0.5], [8, 1.5], [10, 0.5], [12, 4]];
/** Felt-piano pitches in the bank (D natural minor plus a few low anchors). */
const PIANO_NOTES = [38, 45, 50, 52, 53, 55, 57, 58, 60, 62, 64, 65, 67, 69, 70, 72, 74, 77];
const CHORD_TONES: Record<Chord, number[]> = {
  Dm: [50, 53, 57, 62, 65, 69, 74, 77], Bb: [50, 53, 58, 62, 65, 70, 74, 77], Gm: [50, 55, 58, 62, 67, 70, 74],
  Am: [52, 57, 60, 64, 69, 72], A: [52, 57, 64, 69], D: [50, 57, 62, 69, 74], D5: [50, 57, 62, 69, 74],
};

const mtof = (m: number) => 440 * Math.pow(2, (m - 69) / 12);
const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));
const db = (x: number) => Math.pow(10, x / 20);

export function mulberry32(seed: number) {
  let s = seed >>> 0;
  return () => {
    let t = (s += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Ctx = BaseAudioContext;
type OAC = OfflineAudioContext;

function OfflineCtor(): typeof OfflineAudioContext {
  const g = globalThis as any;
  return g.OfflineAudioContext ?? g.webkitOfflineAudioContext;
}

function newBuffer(ch: number, len: number, sr: number): AudioBuffer {
  return new AudioBuffer({ numberOfChannels: ch, length: Math.max(1, len), sampleRate: sr });
}

// ───────────────────────────────────────────────────────────────────────────
// Noise and impulse responses (JS, cached per sample rate)
// ───────────────────────────────────────────────────────────────────────────

type NoiseKind = 'white' | 'pink' | 'brown';
const noiseCache = new Map<string, AudioBuffer>();
/** Four seconds of looping mono noise. Four variants per kind (seed % 4) for decorrelated stereo. */
function noiseBuf(sr: number, kind: NoiseKind, seed = 0): AudioBuffer {
  const key = `${sr}:${kind}:${seed & 3}`;
  let b = noiseCache.get(key);
  if (b) return b;
  const n = sr * 4;
  b = newBuffer(1, n, sr);
  const d = b.getChannelData(0);
  const r = mulberry32(0x51ce + (seed & 3) * 7919 + (kind === 'pink' ? 101 : kind === 'brown' ? 202 : 0));
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0, br = 0, pk = 0;
  for (let i = 0; i < n; i++) {
    const w = r() * 2 - 1;
    let x = w;
    if (kind === 'pink') {
      b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759; b2 = 0.969 * b2 + w * 0.153852;
      b3 = 0.8665 * b3 + w * 0.3104856; b4 = 0.55 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.016898;
      x = b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362; b6 = w * 0.115926;
    } else if (kind === 'brown') { br = (br + 0.02 * w) * 0.996; x = br; }
    d[i] = x; pk = Math.max(pk, Math.abs(x));
  }
  // remove DC, normalise, make the loop seam continuous
  let m = 0; for (let i = 0; i < n; i++) m += d[i]; m /= n;
  for (let i = 0; i < n; i++) d[i] = (d[i] - m) / pk * 0.9;
  const F = 512; for (let i = 0; i < F; i++) { const a = i / F; d[n - F + i] = d[n - F + i] * (1 - a) + d[i] * a; }
  noiseCache.set(key, b);
  return b;
}

export type IRKind = 'hall' | 'concrete' | 'outdoor' | 'tile' | 'room' | 'cathedral';
const irCache = new Map<string, AudioBuffer>();
/** Synthetic stereo impulse responses, unit energy per channel. */
export function impulse(sr: number, kind: IRKind): AudioBuffer {
  const key = `${sr}:${kind}`;
  let b = irCache.get(key);
  if (b) return b;
  const spec = {
    hall: { len: 4.2, t60: 3.1, b0: 0.45, b1: 0.06, pre: 0.025, refl: [] as number[] },
    cathedral: { len: 6.5, t60: 5.2, b0: 0.35, b1: 0.04, pre: 0.04, refl: [] as number[] },
    concrete: { len: 2.4, t60: 1.9, b0: 0.55, b1: 0.12, pre: 0.008, refl: [0.013, 0.021, 0.034, 0.047, 0.061, 0.083] },
    outdoor: { len: 4.8, t60: 3.4, b0: 0.25, b1: 0.05, pre: 0.06, refl: [0.18, 0.41, 0.77, 1.3] },
    tile: { len: 1.4, t60: 1.1, b0: 0.8, b1: 0.35, pre: 0.004, refl: [0.007, 0.011, 0.016, 0.023] },
    room: { len: 0.9, t60: 0.6, b0: 0.6, b1: 0.2, pre: 0.003, refl: [0.006, 0.0105, 0.017] },
  }[kind];
  const n = Math.floor(spec.len * sr);
  b = newBuffer(2, n, sr);
  const r = mulberry32(0x1e5 + kind.length * 131 + kind.charCodeAt(0));
  const k = Math.log(1000) / spec.t60;
  const pre = Math.floor(spec.pre * sr);
  for (let ch = 0; ch < 2; ch++) {
    const d = b.getChannelData(ch);
    let lp = 0, lp2 = 0;
    for (let i = pre; i < n; i++) {
      const t = (i - pre) / sr;
      const c = spec.b0 + (spec.b1 - spec.b0) * Math.min(1, t / spec.t60);
      lp += (r() * 2 - 1 - lp) * c; lp2 += (lp - lp2) * c;
      d[i] = lp2 * Math.exp(-k * t) * Math.min(1, t / 0.012 + 0.05);
    }
    spec.refl.forEach((tt, j) => {
      const i = Math.floor((tt + ch * 0.0023 * (j + 1)) * sr) + pre;
      const a = (0.6 / (j + 1.5)) * (j % 2 ? -1 : 1) * (kind === 'outdoor' ? 3 : 1);
      // smeared reflection (a few samples wide, dark)
      for (let q = 0; q < 40 && i + q < n; q++) d[i + q] += a * Math.exp(-q / 6) * (kind === 'outdoor' ? Math.exp(-tt) : 1);
    });
    let e = 0; for (let i = 0; i < n; i++) e += d[i] * d[i];
    const nm = 1 / Math.sqrt(e || 1); for (let i = 0; i < n; i++) d[i] *= nm;
  }
  irCache.set(key, b);
  return b;
}

// ───────────────────────────────────────────────────────────────────────────
// Offline synth toolkit
// ───────────────────────────────────────────────────────────────────────────

interface Tk {
  c: OAC; sr: number; out: AudioNode;
  rnd: () => number; r: (a: number, b: number) => number; pick: <T>(a: T[]) => T;
  gain(v?: number): GainNode;
  filt(type: BiquadFilterType, f: number, q?: number, g?: number): BiquadFilterNode;
  osc(type: OscillatorType, f: number, t0?: number, t1?: number): OscillatorNode;
  wave(harm: number[], f: number, t0?: number, t1?: number): OscillatorNode;
  noise(kind: NoiseKind, t0?: number, t1?: number, rate?: number): AudioBufferSourceNode;
  pan(p: number): StereoPannerNode;
  /** A node that feeds `dest` dry at `dry` and through a reverb at `wet`. */
  verb(kind: IRKind, wet: number, dry?: number, dest?: AudioNode): GainNode;
  chain(...n: AudioNode[]): AudioNode;
  /** Cheap outdoor slap-back (two dark delays) instead of a convolver: returns the input node. */
  slap(dest: AudioNode, wet?: number): GainNode;
  /** Smooth automation from a list of values spread over [t0, t0+dur]. */
  curve(p: AudioParam, t0: number, dur: number, v: ArrayLike<number>): void;
  /** Smoothed random walk of n points in [lo, hi]. */
  walk(n: number, lo: number, hi: number, smooth?: number): Float32Array;
  /** Attack / hold / release envelope on a gain param (all linear-in-time curves, no clicks). */
  ahr(p: AudioParam, t: number, peak: number, a: number, h: number, r: number): number;
  /** Percussive envelope: linear attack, exponential decay to silence. */
  perc(p: AudioParam, t: number, peak: number, a: number, d: number): number;
  /** Inharmonic struck metal into `dest`. */
  metal(dest: AudioNode, t: number, f: number, g: number, dec: number, ratios?: number[]): void;
  /** Pitch-dropping sine thump. */
  thunk(dest: AudioNode, t: number, f0: number, f1: number, g: number, d: number): void;
  /** Short filtered noise burst. */
  burst(dest: AudioNode, t: number, type: BiquadFilterType, f: number, q: number, g: number, d: number, a?: number, kind?: NoiseKind): void;
}

function toolkit(c: OAC, seed: number): Tk {
  const sr = c.sampleRate;
  const rnd = mulberry32(seed);
  const len = c.length / sr;
  let nSeed = seed;
  const tk: Tk = {
    c, sr, out: c.destination, rnd,
    r: (a, b) => a + rnd() * (b - a),
    pick: (a) => a[Math.floor(rnd() * a.length) % a.length],
    gain(v = 1) { const g = c.createGain(); g.gain.value = v; return g; },
    filt(type, f, q = 0.707, g = 0) {
      const n = c.createBiquadFilter(); n.type = type; n.frequency.value = Math.min(f, sr * 0.45); n.Q.value = q; n.gain.value = g;
      // block-rate coefficient updates: sweeps stay smooth and automated filters cost far less to render
      try { n.frequency.automationRate = 'k-rate'; n.Q.automationRate = 'k-rate'; } catch { /* older engines: a-rate */ }
      return n;
    },
    osc(type, f, t0 = 0, t1 = len) { const o = c.createOscillator(); o.type = type; o.frequency.value = f; o.start(t0); o.stop(Math.min(t1, len)); return o; },
    wave(harm, f, t0 = 0, t1 = len) {
      const o = c.createOscillator();
      const re = new Float32Array(harm.length + 1), im = new Float32Array(harm.length + 1);
      harm.forEach((h, i) => { im[i + 1] = h; });
      o.setPeriodicWave(c.createPeriodicWave(re, im, { disableNormalization: false }));
      o.frequency.value = f; o.start(t0); o.stop(Math.min(t1, len)); return o;
    },
    noise(kind, t0 = 0, t1 = len, rate = 1) {
      const s = c.createBufferSource();
      s.buffer = noiseBuf(sr, kind, nSeed++);
      s.loop = true; s.playbackRate.value = rate;
      s.start(t0, rnd() * 3.5); s.stop(Math.min(t1, len));
      return s;
    },
    pan(p) { const n = c.createStereoPanner(); n.pan.value = clamp(p, -1, 1); return n; },
    verb(kind, wet, dry = 1, dest = c.destination) {
      const inp = c.createGain();
      if (dry > 0) { const d = c.createGain(); d.gain.value = dry; inp.connect(d); d.connect(dest); }
      if (wet > 0) {
        const cv = c.createConvolver(); cv.normalize = false; cv.buffer = impulse(sr, kind);
        const w = c.createGain(); w.gain.value = wet; inp.connect(cv); cv.connect(w); w.connect(dest);
      }
      return inp;
    },
    chain(...n) { for (let i = 0; i < n.length - 1; i++) n[i].connect(n[i + 1]); return n[0]; },
    slap(dest, wet = 0.35) {
      const inp = c.createGain(); inp.connect(dest);
      const lp = tk.filt('lowpass', 1800, 0.5); inp.connect(lp);
      [[0.095, 1, -0.6], [0.23, 0.6, 0.5], [0.41, 0.35, -0.2]].forEach(([d, g, p]) => {
        const dl = c.createDelay(1); dl.delayTime.value = d;
        const gg = c.createGain(); gg.gain.value = wet * g;
        const pn = tk.pan(p);
        lp.connect(dl); dl.connect(gg); gg.connect(pn); pn.connect(dest);
      });
      return inp;
    },
    curve(p, t0, dur, v) {
      const a = Float32Array.from(v as ArrayLike<number>);
      p.setValueAtTime(a[0], t0);
      p.setValueCurveAtTime(a, t0 + 1e-4, Math.max(0.01, dur));
    },
    walk(n, lo, hi, smooth = 0.85) {
      const a = new Float32Array(n);
      let x = tk.r(lo, hi), v = 0;
      for (let i = 0; i < n; i++) { v = v * smooth + (tk.r(lo, hi) - x) * (1 - smooth) * 0.6; x = clamp(x + v, lo, hi); a[i] = x; }
      // one more smoothing pass
      for (let k = 0; k < 2; k++) for (let i = 1; i < n - 1; i++) a[i] = (a[i - 1] + 2 * a[i] + a[i + 1]) / 4;
      return a;
    },
    ahr(p, t, peak, a, h, r) {
      a = Math.max(0.002, a); r = Math.max(0.005, r);
      const N = 64, A = new Float32Array(N), R = new Float32Array(N);
      for (let i = 0; i < N; i++) { const x = i / (N - 1); A[i] = peak * Math.sin(x * Math.PI / 2) ** 2; R[i] = peak * (1 - x) * (1 - x); }
      p.setValueAtTime(0, t);
      p.setValueCurveAtTime(A, t + 1e-4, a);
      p.setValueAtTime(peak, t + a + 2e-4);
      p.setValueCurveAtTime(R, t + a + h + 3e-4, r);
      return t + a + h + r + 0.01;
    },
    perc(p, t, peak, a, d) {
      a = Math.max(0.0008, a); d = Math.max(0.004, d);
      p.setValueAtTime(0, t);
      p.linearRampToValueAtTime(peak, t + a);
      p.setTargetAtTime(0, t + a, d / 6.9);
      return t + a + d * 1.2;
    },
    metal(dest, t, f, g, dec, ratios = [1, 1.58, 2.31, 3.17, 4.12, 5.43, 6.9]) {
      const bus = c.createGain(); bus.gain.value = g; bus.connect(dest);
      ratios.forEach((ra, i) => {
        const fr = f * ra * (1 + (rnd() - 0.5) * 0.03);
        if (fr > sr * 0.42) return;
        const o = c.createOscillator(); o.frequency.value = fr;
        const e = c.createGain();
        const end = tk.perc(e.gain, t, 1 / (1 + i * 0.55), 0.0015, dec / (1 + i * 0.45));
        o.connect(e); e.connect(bus); o.start(t); o.stop(Math.min(end, len));
      });
      tk.burst(bus, t, 'bandpass', Math.min(f * 6, sr * 0.4), 1.2, 0.5, 0.02);
    },
    thunk(dest, t, f0, f1, g, d) {
      const o = c.createOscillator();
      o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + d * 0.6);
      const e = c.createGain(); const end = tk.perc(e.gain, t, g, 0.002, d);
      o.connect(e); e.connect(dest); o.start(t); o.stop(Math.min(end, len));
    },
    burst(dest, t, type, f, q, g, d, a = 0.001, kind = 'white') {
      const s = c.createBufferSource(); s.buffer = noiseBuf(sr, kind, nSeed++);
      const fl = tk.filt(type, f, q); const e = c.createGain();
      const end = tk.perc(e.gain, t, g, a, d);
      s.connect(fl); fl.connect(e); e.connect(dest);
      s.start(t, rnd() * 3); s.stop(Math.min(end, len));
    },
  };
  return tk;
}

async function renderOffline(secs: number, ch: number, sr: number, seed: number, build: (k: Tk) => void): Promise<AudioBuffer> {
  const OC = OfflineCtor();
  const c = new OC(ch, Math.ceil(secs * sr), sr);
  build(toolkit(c, seed));
  return c.startRendering();
}

/** Scale a buffer so its RMS (whole buffer) hits `rmsDb`, capped so the peak stays under `peakDb`. Removes DC. */
function level(b: AudioBuffer, rmsDb: number | null, peakDb = -1): AudioBuffer {
  let s = 0, pk = 0, n = 0;
  for (let ch = 0; ch < b.numberOfChannels; ch++) {
    const d = b.getChannelData(ch);
    let m = 0; for (let i = 0; i < d.length; i++) m += d[i]; m /= d.length;
    for (let i = 0; i < d.length; i++) { d[i] -= m; s += d[i] * d[i]; pk = Math.max(pk, Math.abs(d[i])); }
    n += d.length;
  }
  const rms = Math.sqrt(s / Math.max(1, n));
  let g = rmsDb === null ? db(peakDb) / (pk || 1) : db(rmsDb) / (rms || 1);
  g = Math.min(g, db(peakDb) / (pk || 1));
  for (let ch = 0; ch < b.numberOfChannels; ch++) { const d = b.getChannelData(ch); for (let i = 0; i < d.length; i++) d[i] *= g; }
  return b;
}

/** Fold a rendered [pre | L | X] buffer into a seamless loop of length L (equal-power crossfade of the tail into the head). */
function loopify(b: AudioBuffer, pre: number, L: number, X: number): AudioBuffer {
  const sr = b.sampleRate, P = Math.floor(pre * sr), N = Math.floor(L * sr), XN = Math.floor(X * sr);
  const out = newBuffer(b.numberOfChannels, N, sr);
  for (let ch = 0; ch < b.numberOfChannels; ch++) {
    const s = b.getChannelData(ch), d = out.getChannelData(ch);
    d.set(s.subarray(P, P + N));
    for (let i = 0; i < XN; i++) {
      const x = i / XN;
      d[i] = s[P + i] * Math.sin(x * Math.PI / 2) + s[P + N + i] * Math.cos(x * Math.PI / 2);
    }
  }
  return out;
}

/** Fade the last `secs` of a one-shot to zero and the first 2 ms in. */
function fadeTail(b: AudioBuffer, secs: number): AudioBuffer {
  const sr = b.sampleRate, F = Math.floor(secs * sr), A = Math.floor(0.002 * sr);
  for (let ch = 0; ch < b.numberOfChannels; ch++) {
    const d = b.getChannelData(ch), n = d.length;
    for (let i = 0; i < F && i < n; i++) d[n - 1 - i] *= (i / F) ** 2;
    for (let i = 0; i < A && i < n; i++) d[i] *= i / A;
  }
  return b;
}

// ───────────────────────────────────────────────────────────────────────────
// Music instruments
// ───────────────────────────────────────────────────────────────────────────

/** A string-section chord: detuned band-limited saws per note, per-voice vibrato and drift, a bow-pressure filter and rosin noise. */
function strings(k: Tk, dest: AudioNode, notes: number[], t: number, o: { hold: number; attack: number; release: number; vel: number; bright?: number; voices?: number; tremolo?: number; spread?: number }) {
  const { c, r } = k;
  const total = o.attack + o.hold + o.release;
  const bright = o.bright ?? 1;
  notes.forEach((m, ni) => {
    const f = mtof(m);
    const low = m < 46;
    const V = o.voices ?? (low ? 4 : 6);
    const bus = c.createGain();
    // bow pressure follows the envelope; low notes are darker
    const lp1 = k.filt('lowpass', 800, 0.5), lp2 = k.filt('lowpass', 800, 0.6);
    const hp = k.filt('highpass', Math.max(28, f * 0.55), 0.6);
    const body1 = k.filt('peaking', 420, 1.2, 3), body2 = k.filt('peaking', 2600, 1.5, 2.5);
    const env = c.createGain(); env.gain.value = 0;
    k.chain(bus, lp1, lp2, hp, body1, body2, env, dest);
    const N = 96, E = new Float32Array(N), Fc = new Float32Array(N), Fc2 = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      const tt = (i / (N - 1)) * total;
      let e: number;
      if (tt < o.attack) e = Math.sin((tt / o.attack) * Math.PI / 2) ** 2;
      else if (tt < o.attack + o.hold) e = 1 + 0.12 * Math.sin(((tt - o.attack) / Math.max(0.1, o.hold)) * Math.PI);
      else { const x = (tt - o.attack - o.hold) / o.release; e = (1 - x) * (1 - x) * 1.0; }
      E[i] = e * o.vel / Math.sqrt(notes.length);
      const press = clamp(e, 0, 1.1);
      const fc = (low ? 250 : 450) + f * 1.3 + (low ? 900 : 2600) * bright * (0.3 + 0.7 * o.vel) * press;
      Fc[i] = fc; Fc2[i] = fc * 1.25;
    }
    E[N - 1] = 0;
    k.curve(env.gain, t, total, E);
    k.curve(lp1.frequency, t, total, Fc);
    k.curve(lp2.frequency, t, total, Fc2);
    // two vibrato / drift generators per note (odd and even desks) and two panned sub-buses keep the node count down
    const sustained = total > 0.6;
    const vibs: AudioNode[] = [], sides: AudioNode[] = [];
    for (let h = 0; h < 2; h++) {
      const sum = c.createGain(); sum.gain.value = 1;
      if (sustained) {
        const vib = k.osc('sine', r(4.4, 5.8), t, t + total + 0.05);
        const vd = c.createGain(); vd.gain.value = 0;
        vd.gain.setValueAtTime(0, t + 0.3); vd.gain.linearRampToValueAtTime(r(5, 9), t + 1.4);
        vib.connect(vd); vd.connect(sum);
        const drift = k.osc('sine', r(0.07, 0.25), t, t + total + 0.05);
        const dd = k.gain(r(2, 4)); drift.connect(dd); dd.connect(sum);
      }
      vibs.push(sum);
      const p = k.pan((h ? 1 : -1) * (o.spread ?? 0.75) * 0.7 + (ni - notes.length / 2) * 0.05);
      p.connect(bus); sides.push(p);
    }
    for (let v = 0; v < V; v++) {
      const det = ((v / Math.max(1, V - 1)) - 0.5) * 2 * (low ? 8 : 12) + r(-2, 2);
      const osc = k.osc('sawtooth', f, t, t + total + 0.05);
      osc.detune.value = det;
      // vibrato at block rate: inaudible stepping, a fraction of the render cost
      try { osc.frequency.automationRate = 'k-rate'; osc.detune.automationRate = 'k-rate'; } catch { /* a-rate */ }
      if (sustained) vibs[v % 2].connect(osc.detune);
      const g = k.gain(1 / Math.sqrt(V));
      osc.connect(g); g.connect(sides[v % 2]);
    }
    if (o.tremolo) {
      const tr = k.osc('sine', o.tremolo, t, t + total);
      const td = k.gain(0.45); const base = c.createGain(); base.gain.value = 0.55;
      // amplitude tremolo: route bus through a modulated gain
      bus.disconnect(); bus.connect(base); tr.connect(td); td.connect(base.gain); base.connect(lp1);
    }
    // rosin / bow noise
    if (!sustained) return;
    const nz = k.noise('white', t, t + total);
    const bp = k.filt('bandpass', Math.min(7000, 1700 + f * 3), 0.9);
    const ng = c.createGain(); ng.gain.value = 0;
    const NE = new Float32Array(32);
    for (let i = 0; i < 32; i++) { const tt = (i / 31) * total; NE[i] = (tt < o.attack ? 0.02 * Math.sin((tt / o.attack) * Math.PI) + 0.006 : tt < o.attack + o.hold ? 0.006 : 0.006 * (1 - (tt - o.attack - o.hold) / o.release)) * o.vel; }
    NE[31] = 0;
    k.curve(ng.gain, t, total, NE);
    k.chain(nz, bp, ng, dest);
  });
}

/** Felt piano: inharmonic partials on two slightly detuned strings, a soft felt hammer and a damped body. */
function feltPiano(k: Tk, dest: AudioNode, m: number, t: number, vel: number, len: number) {
  const { c } = k;
  const f = mtof(m);
  const B = 0.00032;
  const bus = c.createGain(); bus.gain.value = vel;
  const lp = k.filt('lowpass', 900 + vel * 2200 + f * 1.2, 0.5);
  const body = k.filt('peaking', 180, 1, 2.5);
  k.chain(bus, lp, body, dest);
  const T1 = 4.2 * Math.pow(261 / f, 0.45);
  for (let p = 1; p <= 12; p++) {
    const fp = f * p * Math.sqrt(1 + B * p * p);
    if (fp > 9000) break;
    const amp = Math.pow(1 / p, 1.25 - 0.35 * vel) * (p === 1 ? 1 : 0.9) * (1 + 0.15 * Math.sin(p * 1.7));
    for (const sgn of [-1, 1]) {
      const o = k.osc('sine', fp * Math.pow(2, (sgn * (0.5 + p * 0.05)) / 1200), t, t + len);
      const g = c.createGain(); g.gain.value = 0;
      const a = 0.006 + 0.002 * p;
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(amp * 0.5, t + a);
      // two-stage decay: prompt sound, then the long after-sound
      g.gain.setTargetAtTime(amp * 0.5 * 0.32, t + a, 0.12 + 0.25 / p);
      g.gain.setTargetAtTime(0, t + a + 0.5, T1 / (1 + 0.55 * (p - 1)));
      g.gain.setValueAtTime(g.gain.value, t + len - 0.25);
      g.gain.linearRampToValueAtTime(0, t + len - 0.02);
      o.connect(g); g.connect(bus);
    }
  }
  // felt hammer thump and key noise
  k.burst(bus, t, 'lowpass', 700 + f, 0.7, 0.05 * (0.5 + vel), 0.05, 0.002, 'pink');
  k.thunk(bus, t, f * 2, f, 0.05, 0.05);
}

// ───────────────────────────────────────────────────────────────────────────
// Music bank
// ───────────────────────────────────────────────────────────────────────────

export interface MusicBank {
  pads: Partial<Record<Chord, AudioBuffer>>;
  air: Partial<Record<Chord, AudioBuffer>>;
  piano: Map<number, AudioBuffer>;
  metal: AudioBuffer[];
  tensionLow?: AudioBuffer;
  tensionPulse?: AudioBuffer;
  /** milliseconds spent rendering, and bytes held */
  stats: { ms: number; bytes: number; items: number };
}

export const MUSIC_SR = 32000;
const PAD_ATTACK = 1.8, PAD_RELEASE = 3.2;

export function padSecs() { return PAD_ATTACK + (SLOT - PAD_ATTACK) + PAD_RELEASE; }

async function renderPad(ch: Chord, air: boolean, sr = MUSIC_SR): Promise<AudioBuffer> {
  const hold = SLOT - PAD_ATTACK;
  const b = await renderOffline(padSecs() + 0.1, 2, sr, 1000 + ch.length * 17 + ch.charCodeAt(0) * 3 + (air ? 99 : 0), (k) => {
    // tame the low end so the theme sits above the ambience and on small speakers
    const dest = k.gain(1); const hp = k.filt('highpass', 38, 0.7); const shelf = k.filt('lowshelf', 160, 0.7, -5); const pres = k.filt('peaking', 1800, 0.8, 2.5);
    k.chain(dest, hp, shelf, pres, k.out);
    if (air) strings(k, dest, AIR[ch], 0, { hold, attack: PAD_ATTACK + 0.8, release: PAD_RELEASE, vel: 0.5, bright: 0.85, voices: 7, spread: 0.95 });
    else {
      strings(k, dest, VOICING[ch].slice(0, 2), 0, { hold, attack: PAD_ATTACK, release: PAD_RELEASE, vel: 0.5, bright: 0.8, voices: 4 });
      strings(k, dest, VOICING[ch].slice(2), 0, { hold, attack: PAD_ATTACK, release: PAD_RELEASE, vel: 0.62, bright: 1.05, voices: 6 });
    }
  });
  return level(b, air ? -24 : -18);
}

async function renderPiano(m: number, sr = MUSIC_SR): Promise<AudioBuffer> {
  const len = m < 48 ? 5 : 4;
  const b = await renderOffline(len, 1, sr, 2000 + m, (k) => feltPiano(k, k.out, m, 0.005, 0.5, len));
  return level(b, null, -6);
}

async function renderMetal(i: number, sr = MUSIC_SR): Promise<AudioBuffer> {
  const b = await renderOffline(6, 2, sr, 3000 + i * 11, (k) => {
    const lp = k.filt('lowpass', 2200, 0.6);
    const v = k.verb('cathedral', 1.0, 0.35);
    k.chain(lp, v);
    const f = [62, 87, 119][i % 3];
    k.metal(lp, 0.02, f, 0.6, 2.8, [1, 1.47, 2.09, 2.56, 3.39, 4.72, 5.93]);
    k.metal(lp, 0.02, f * 2.03, 0.25, 1.2);
    k.thunk(lp, 0.02, 90, 42, 0.5, 0.6);
    k.burst(lp, 0.02, 'lowpass', 500, 0.7, 0.4, 0.15, 0.001, 'brown');
  });
  return fadeTail(level(b, null, -3), 1.0);
}

/** Dark low cluster, bowed with tremolo: the in-game tension bed (8 s seamless loop). */
async function renderTensionLow(sr = MUSIC_SR): Promise<AudioBuffer> {
  const L = 8, X = 1.5, pre = 2;
  const b = await renderOffline(pre + L + X, 2, sr, 4001, (k) => {
    const v = k.verb('hall', 0.6, 0.8);
    strings(k, v, [26, 38, 39, 45], 0, { hold: pre + L + X, attack: 1.5, release: 0.5, vel: 0.7, bright: 0.55, voices: 5, tremolo: 6.5 });
    // a slow sub swell
    const o = k.osc('sine', mtof(26)); const g = k.gain(0.12); o.connect(g); g.connect(v);
  });
  return level(loopify(b, pre, L, X), -20);
}

/** Pulse for chases and riots: spiccato low strings ostinato, muffled taiko, ticking metal. 2 bars at 120 BPM (4 s). */
async function renderTensionPulse(sr = MUSIC_SR): Promise<AudioBuffer> {
  const L = 4, X = 0.6, pre = 4;
  const beat = 0.5;
  const b = await renderOffline(pre + L + X, 2, sr, 4002, (k) => {
    const v = k.verb('hall', 0.35, 1);
    const total = pre + L + X;
    const pat = [0, 0, 1, 0, 0, 0, 1, 2]; // D D Eb D D D Eb F (eighths)
    const notes = [38, 39, 41];
    for (let t = 0, i = 0; t < total; t += beat / 2, i++) {
      const m = notes[pat[i % 8]];
      const acc = i % 4 === 0 ? 1 : 0.6;
      strings(k, v, [m, m + 12], t, { hold: 0.05, attack: 0.012, release: 0.16, vel: 0.5 * acc, bright: 0.7, voices: 3 });
    }
    for (let t = 0, i = 0; t < total; t += beat, i++) {
      const bi = i % 8;
      if (bi === 0 || bi === 3 || bi === 4 || bi === 6) k.thunk(v, t, 75, 48, bi === 0 ? 0.55 : 0.35, 0.45);
      if (bi % 2 === 1) k.metal(v, t + beat * 0.5, 1900, 0.025, 0.12);
    }
  });
  return level(loopify(b, pre, L, X), -21);
}

/** Render the bank. Items appear in the bank as they finish (pads first), so playback can start early. */
export async function renderMusicBank(onItem?: (bank: MusicBank) => void, sr = MUSIC_SR, opts: { menuOnly?: boolean; pace?: () => Promise<void> } = {}): Promise<MusicBank> {
  const bank: MusicBank = { pads: {}, air: {}, piano: new Map(), metal: [], stats: { ms: 0, bytes: 0, items: 0 } };
  const add = async (b: AudioBuffer, t0: number) => {
    if (opts.pace) await opts.pace();
    bank.stats.ms += performance.now() - t0; bank.stats.bytes += b.length * b.numberOfChannels * 4; bank.stats.items++;
    onItem?.(bank);
  };
  for (const ch of PROG) { const t0 = performance.now(); bank.pads[ch] = await renderPad(ch, false, sr); await add(bank.pads[ch]!, t0); }
  for (const m of PIANO_NOTES) { const t0 = performance.now(); const b = await renderPiano(m, sr); bank.piano.set(m, b); await add(b, t0); }
  for (let i = 0; i < 3; i++) { const t0 = performance.now(); const b = await renderMetal(i, sr); bank.metal.push(b); await add(b, t0); }
  for (const ch of PROG) { const t0 = performance.now(); bank.air[ch] = await renderPad(ch, true, sr); await add(bank.air[ch]!, t0); }
  if (!opts.menuOnly) {
    let t0 = performance.now(); bank.tensionLow = await renderTensionLow(sr); await add(bank.tensionLow, t0);
    t0 = performance.now(); bank.tensionPulse = await renderTensionPulse(sr); await add(bank.tensionPulse, t0);
  }
  return bank;
}

/** Extra pads and notes for the ending music (rendered on demand; MusicEngine.ending() does it if needed). */
export async function extendForEnding(bank: MusicBank, sr = MUSIC_SR) {
  for (const ch of ['A', 'D', 'D5'] as Chord[]) if (!bank.pads[ch]) bank.pads[ch] = await renderPad(ch, false, sr);
  for (const ch of ['D', 'D5'] as Chord[]) if (!bank.air[ch]) bank.air[ch] = await renderPad(ch, true, sr);
  for (const m of [61, 66, 73, 78]) if (!bank.piano.has(m)) bank.piano.set(m, await renderPiano(m, sr));
}

// ───────────────────────────────────────────────────────────────────────────
// Music engine
// ───────────────────────────────────────────────────────────────────────────

export type MusicMode = 'off' | 'menu' | 'thin';

/** Output trims (dB) set by scripts/music-render.mjs measurements. */
export const MUSIC_TRIM_DB = -2.2;
/** Felt piano level against the strings. */
const PIANO_GAIN = 1.9;

interface Voice { src: AudioBufferSourceNode; g: GainNode; end: number; bus: 'theme' | 'cue' }

/**
 * Plays the menu theme (and its thinned pause variant), the in-game tension
 * stem, the chapter motif, the game-over sting and the ending music.
 *
 *   const eng = new MusicEngine(ctx, out, seed);
 *   eng.setBank(bank);                 // from renderMusicBank()
 *   eng.setMode('menu', now, 3);       // fade the theme in over 3 s
 *   eng.tick(now);                     // every ~100-250 ms (schedules ahead)
 *   eng.setTension(0.8, true, now);    // in game: 0..1 and whether the pulse plays
 */
export class MusicEngine {
  readonly ctx: Ctx;
  bank: MusicBank | null = null;
  private out: GainNode;
  private theme: GainNode;
  private cue: GainNode;
  private tension: GainNode;
  private verbSend: GainNode;
  private rnd: () => number;
  mode: MusicMode = 'off';
  private next = 0;
  private slot = 0;
  private cycle = 0;
  private pianoPlan: 'motif' | 'frag' | 'sparse' | 'rest' | 'low' = 'rest';
  private voices: Voice[] = [];
  private tLow: { src: AudioBufferSourceNode; g: GainNode } | null = null;
  private tPulse: { src: AudioBufferSourceNode; g: GainNode } | null = null;
  private tLevel = 0;
  private tPulseOn = false;
  private tIdleSince = -1;
  private cueUntil = 0;

  constructor(ctx: Ctx, dest: AudioNode, seed = (Math.random() * 2 ** 31) | 0) {
    this.ctx = ctx;
    this.rnd = mulberry32(seed);
    this.out = ctx.createGain(); this.out.gain.value = db(MUSIC_TRIM_DB);
    this.out.connect(dest);
    // one shared hall for everything musical
    const cv = ctx.createConvolver(); cv.normalize = false; cv.buffer = impulse(ctx.sampleRate, 'hall');
    this.verbSend = ctx.createGain(); this.verbSend.gain.value = 0.42;
    const wet = ctx.createGain(); wet.gain.value = 0.55;
    this.verbSend.connect(cv); cv.connect(wet); wet.connect(this.out);
    const mk = () => { const g = ctx.createGain(); g.gain.value = 0; g.connect(this.out); g.connect(this.verbSend); return g; };
    this.theme = mk(); this.cue = mk(); this.tension = mk();
    this.cue.gain.value = 1; this.tension.gain.value = 1;
  }

  setBank(b: MusicBank) { this.bank = b; }
  ready() { return !!this.bank?.pads.Dm; }

  /** Switch the theme on, to its thinned pause variant, or off, with a fade. */
  setMode(m: MusicMode, now: number, fade = 2.5) {
    if (m === this.mode) return;
    const was = this.mode;
    this.mode = m;
    const g = this.theme.gain;
    g.cancelScheduledValues(now); g.setValueAtTime(g.value, now);
    const target = m === 'menu' ? 1 : m === 'thin' ? 0.5 : 0;
    g.setTargetAtTime(target, now, fade / 3);
    if (m === 'off') {
      // stop what is already scheduled once the fade has finished
      for (const v of this.voices) if (v.bus === 'theme') this.release(v, now, fade);
      this.voices = this.voices.filter((v) => v.bus !== 'theme');
    } else if (was === 'off') {
      this.next = Math.max(this.next, now + 0.05);
      if (this.next > now + 0.5) this.next = now + 0.05;
      this.slot = 0; this.cycle = 0;
    }
  }

  private release(v: Voice, now: number, fade: number) {
    const p = v.g.gain;
    p.cancelScheduledValues(now); p.setValueAtTime(p.value, now); p.setTargetAtTime(0, now, Math.max(0.05, fade / 4));
    try { v.src.stop(now + Math.max(0.1, fade * 1.5)); } catch { /* already stopped */ }
  }

  /** Schedule ahead. Call often (every 100-250 ms); `now` is the context time (or a virtual time offline). */
  tick(now: number) {
    this.voices = this.voices.filter((v) => v.end > now);
    if (this.mode !== 'off' && this.ready()) {
      while (this.next < now + 1.2) { this.scheduleSlot(this.next); this.next += SLOT; }
    } else if (this.mode === 'off') this.next = now;
    this.tensionTick(now);
  }

  private play(buf: AudioBuffer | undefined, t: number, gain: number, pan: number, bus: 'theme' | 'cue', dur?: number, rate = 1) {
    if (!buf) return;
    const ctx = this.ctx;
    const src = ctx.createBufferSource(); src.buffer = buf; src.playbackRate.value = rate;
    const g = ctx.createGain(); g.gain.value = gain;
    let last: AudioNode = g;
    src.connect(g);
    if (pan) { const p = ctx.createStereoPanner(); p.pan.value = pan; g.connect(p); last = p; }
    last.connect(bus === 'theme' ? this.theme : this.cue);
    const len = dur ?? buf.duration / rate;
    if (dur !== undefined && dur < buf.duration / rate) {
      g.gain.setValueAtTime(gain, t + dur);
      g.gain.linearRampToValueAtTime(0, t + dur + 0.4);
      src.start(t); src.stop(t + dur + 0.45);
    } else src.start(t);
    this.voices.push({ src, g, end: t + len + 0.5, bus });
  }

  private pianoNote(m: number, t: number, vel: number, pan: number, bus: 'theme' | 'cue' = 'theme') {
    const b = this.bank!;
    let buf = b.piano.get(m), rate = 1;
    if (!buf) {
      // nearest neighbour, repitched (only for notes outside the bank)
      let best = -1; for (const k of b.piano.keys()) if (best < 0 || Math.abs(k - m) < Math.abs(best - m)) best = k;
      buf = b.piano.get(best); rate = Math.pow(2, (m - best) / 12);
    }
    this.play(buf, t, vel * PIANO_GAIN, pan, bus, undefined, rate);
  }

  private phrase(shape: [number, number][], base: number, t: number, vel: number, bus: 'theme' | 'cue' = 'theme') {
    let tt = t;
    shape.forEach(([off, beats], i) => {
      const human = i === 0 ? 0 : (this.rnd() - 0.5) * 0.04;
      this.pianoNote(base + off, tt + human, vel * (i === shape.length - 1 ? 0.85 : 1) * (0.9 + this.rnd() * 0.2), -0.1 + (off / 24));
      tt += beats * BEAT;
    });
  }

  private scheduleSlot(t: number) {
    const b = this.bank!;
    const r = this.rnd;
    const pos = this.slot % 4;
    if (pos === 0 && this.slot > 0) this.cycle++;
    // occasionally linger on iv before v
    let ch = PROG[pos];
    const thin = this.mode === 'thin';
    if (pos === 0) {
      const w = r();
      this.pianoPlan = this.cycle === 0 ? 'sparse' : this.cycle === 1 ? 'motif'
        : w < 0.32 ? 'motif' : w < 0.62 ? 'frag' : w < 0.8 ? 'sparse' : w < 0.9 ? 'low' : 'rest';
      if (thin) this.pianoPlan = w < 0.5 ? 'sparse' : 'rest';
    }
    // strings
    this.play(b.pads[ch], t, (thin ? 0.7 : 0.85) * db((r() - 0.5) * 2), 0, 'theme');
    if (!thin && this.cycle >= 1 && r() < 0.45) this.play(b.air[ch], t, 0.55 * db((r() - 0.5) * 3), (r() - 0.5) * 0.3, 'theme');
    // piano
    const tones = CHORD_TONES[ch];
    switch (this.pianoPlan) {
      case 'motif':
        if (pos === 0) this.phrase(MOTIF, 62, t, 0.5);
        else if (pos === 1) this.phrase(ANSWER, 62, t, 0.45);
        else if (pos === 2) { this.pianoNote(74, t + BEAT * 2, 0.3, 0.2); this.pianoNote(70, t + BEAT * 3.5, 0.28, 0.15); this.pianoNote(67, t + BEAT * 5, 0.3, 0.1); }
        else { this.pianoNote(69, t + BEAT * 2, 0.32, 0.1); this.pianoNote(64, t + BEAT * 6, 0.22, 0); }
        break;
      case 'frag': {
        const n = 2 + Math.floor(r() * 3);
        let beat = Math.floor(r() * 3);
        for (let i = 0; i < n && beat < 7.5; i++) {
          const m = tones[Math.floor(r() * tones.length)];
          this.pianoNote(m, t + beat * BEAT, 0.28 + r() * 0.15, (m - 62) / 30);
          beat += [1, 1.5, 2, 3][Math.floor(r() * 4)];
        }
        break;
      }
      case 'sparse':
        if (r() < (thin ? 0.55 : 0.8)) { const m = tones[2 + Math.floor(r() * (tones.length - 2))]; this.pianoNote(m, t + BEAT * Math.floor(r() * 6), thin ? 0.2 : 0.3, (m - 62) / 30); }
        break;
      case 'low':
        if (pos === 0 || pos === 2) this.phrase(MOTIF, 50, t, 0.45);
        break;
      default: break;
    }
    // distant metal
    if (!thin && this.cycle >= 1 && r() < 0.32) {
      this.play(b.metal[Math.floor(r() * b.metal.length)], t + BEAT * Math.floor(r() * 7), 0.22 + r() * 0.2, (r() - 0.5) * 1.4, 'theme');
    }
    this.slot++;
    if (pos === 3 && r() < 0.15) { /* breathe: a two-bar rest of piano next cycle */ this.pianoPlan = 'rest'; }
  }

  // ── in-game tension stem ──
  /** level 0..1 (0.15 and below is silent); pulse adds the ostinato. Smoothing is done by the caller. */
  setTension(level: number, pulse: boolean, now: number) {
    this.tLevel = clamp(level, 0, 1);
    this.tPulseOn = pulse;
    this.tensionTick(now);
  }

  private tensionTick(now: number) {
    const b = this.bank;
    if (!b?.tensionLow || !b.tensionPulse) return;
    const lowT = this.tLevel > 0.15 ? 0.25 + 0.75 * Math.pow((this.tLevel - 0.15) / 0.85, 0.8) : 0;
    const pulseT = this.tPulseOn ? 0.15 + 0.85 * this.tLevel : 0;
    const ensure = (slot: 'tLow' | 'tPulse', buf: AudioBuffer) => {
      if (this[slot]) return this[slot]!;
      const src = this.ctx.createBufferSource(); src.buffer = buf; src.loop = true;
      const g = this.ctx.createGain(); g.gain.value = 0;
      src.connect(g); g.connect(this.tension);
      src.start(now + 0.02, this.rnd() * buf.duration * 0.5);
      return (this[slot] = { src, g });
    };
    if (lowT > 0) ensure('tLow', b.tensionLow);
    if (pulseT > 0) ensure('tPulse', b.tensionPulse);
    if (this.tLow) this.tLow.g.gain.setTargetAtTime(lowT * 0.9, now, lowT > this.tLow.g.gain.value ? 0.6 : 2.2);
    if (this.tPulse) this.tPulse.g.gain.setTargetAtTime(pulseT * 0.75, now, pulseT > this.tPulse.g.gain.value ? 0.35 : 1.6);
    // free the loops after a long silence
    if (lowT === 0 && pulseT === 0) {
      if (this.tIdleSince < 0) this.tIdleSince = now;
      else if (now - this.tIdleSince > 14) {
        for (const s of [this.tLow, this.tPulse]) if (s) { try { s.src.stop(now + 0.05); } catch { /* */ } }
        this.tLow = this.tPulse = null; this.tIdleSince = -1;
      }
    } else this.tIdleSince = -1;
  }

  /** True while a cue (chapter motif, sting, ending) is playing. */
  cueBusy(now: number) { return now < this.cueUntil; }

  /** A quiet statement of the motif for a new chapter (about 15 s). */
  chapterMotif(now: number, n = 1) {
    if (!this.ready()) return;
    const b = this.bank!, t = now + 0.1;
    const base = n % 2 ? 62 : 50;
    this.play(b.pads.Dm, t, 0.45, 0, 'cue');
    this.phrase(MOTIF, base, t + BEAT, 0.42, 'cue');
    this.play(b.pads.Bb, t + SLOT, 0.38, 0, 'cue');
    this.phrase(ANSWER, base, t + SLOT + BEAT, 0.38, 'cue');
    this.cueUntil = t + SLOT * 2 + PAD_RELEASE;
  }

  /** Short game-over sting (about 7 s). */
  gameOver(now: number) {
    if (!this.ready()) return;
    const b = this.bank!, t = now + 0.05;
    this.setMode('off', now, 0.6);
    this.setTension(0, false, now);
    this.play(b.metal[0], t, 0.7, 0, 'cue');
    this.pianoNote(38, t, 0.7, -0.1, 'cue'); this.pianoNote(45, t, 0.5, 0, 'cue'); this.pianoNote(50, t + 0.01, 0.45, 0.05, 'cue');
    this.play(b.pads.Dm, t + 0.2, 0.55, 0, 'cue', 5);
    this.pianoNote(57, t + BEAT * 2, 0.4, 0.1, 'cue'); this.pianoNote(53, t + BEAT * 3, 0.36, 0.05, 'cue'); this.pianoNote(50, t + BEAT * 4.5, 0.34, 0, 'cue');
    this.cueUntil = t + 9;
  }

  /** Ending music (about 45 s): `released` resolves to D major, `escaped` to an open fifth. */
  async ending(now: () => number, kind: 'released' | 'escaped') {
    if (!this.ready()) return;
    const b = this.bank!;
    await extendForEnding(b, b.pads.Dm!.sampleRate);
    const t = now() + 0.2;
    this.setMode('off', t - 0.2, 1);
    const P = (ch: Chord, at: number, g: number, dur?: number) => this.play(b.pads[ch], at, g, 0, 'cue', dur);
    const A = (ch: Chord, at: number, g: number) => this.play(b.air[ch], at, g, 0, 'cue');
    P('Dm', t, 0.6); this.phrase(MOTIF, 62, t + BEAT, 0.42, 'cue');
    P('Bb', t + SLOT, 0.62); A('Bb', t + SLOT, 0.4); this.phrase(ANSWER, 62, t + SLOT + BEAT, 0.42, 'cue');
    P('Gm', t + SLOT * 2, 0.65); A('Gm', t + SLOT * 2, 0.45);
    this.pianoNote(74, t + SLOT * 2 + BEAT, 0.36, 0.15, 'cue'); this.pianoNote(72, t + SLOT * 2 + BEAT * 2.5, 0.33, 0.12, 'cue'); this.pianoNote(70, t + SLOT * 2 + BEAT * 3, 0.33, 0.1, 'cue'); this.pianoNote(69, t + SLOT * 2 + BEAT * 4, 0.36, 0.1, 'cue');
    P('A', t + SLOT * 3, 0.65); A('A', t + SLOT * 3, 0.42);
    this.pianoNote(73, t + SLOT * 3 + BEAT, 0.34, 0.12, 'cue'); this.pianoNote(64, t + SLOT * 3 + BEAT * 3, 0.3, 0, 'cue'); this.pianoNote(69, t + SLOT * 3 + BEAT * 5, 0.32, 0.05, 'cue');
    const fin: Chord = kind === 'released' ? 'D' : 'D5';
    const tf = t + SLOT * 4;
    P(fin, tf, 0.7); A(fin, tf, 0.45); P(fin, tf + SLOT - 0.5, 0.45);
    if (kind === 'released') { this.pianoNote(62, tf, 0.4, -0.1, 'cue'); this.pianoNote(66, tf + BEAT, 0.36, 0, 'cue'); this.pianoNote(69, tf + BEAT * 2, 0.36, 0.1, 'cue'); this.pianoNote(74, tf + BEAT * 4, 0.42, 0.15, 'cue'); this.pianoNote(78, tf + BEAT * 7, 0.3, 0.2, 'cue'); }
    else { this.pianoNote(50, tf, 0.42, -0.1, 'cue'); this.pianoNote(57, tf + BEAT * 1.5, 0.34, 0, 'cue'); this.pianoNote(62, tf + BEAT * 3, 0.34, 0.1, 'cue'); this.pianoNote(69, tf + BEAT * 6, 0.28, 0.15, 'cue'); }
    this.cueUntil = tf + SLOT * 2 + PAD_RELEASE;
  }

  /** Fade cues (chapter, sting, ending) out. */
  stopCues(now: number, fade = 1.5) {
    const g = this.cue.gain;
    g.cancelScheduledValues(now); g.setValueAtTime(g.value, now); g.linearRampToValueAtTime(0, now + fade);
    for (const v of this.voices) if (v.bus === 'cue') this.release(v, now, fade);
    this.voices = this.voices.filter((v) => v.bus !== 'cue');
    g.setValueAtTime(0, now + fade * 1.5 + 0.1);
    g.linearRampToValueAtTime(1, now + fade * 1.5 + 0.2);
    this.cueUntil = 0;
  }

  /** Everything off now (fade), including tension. */
  stopAll(now: number, fade = 1.5) {
    this.setMode('off', now, fade);
    this.stopCues(now, fade);
    this.setTension(0, false, now);
  }
}

// ───────────────────────────────────────────────────────────────────────────
// Ambience: loops
// ───────────────────────────────────────────────────────────────────────────

export type AmbLoop =
  | 'hum' | 'hvac' | 'murmur' | 'crowd' | 'wind' | 'surf' | 'clatter' | 'water' | 'machine'
  | 'workshop' | 'rain' | 'searchlight' | 'riot' | 'alarm';
export type AmbShot =
  | 'doorFar' | 'cough' | 'shoutFar' | 'snore' | 'patrol' | 'radio' | 'gull' | 'foghorn'
  | 'tray' | 'saw' | 'hammer' | 'drip';

interface LoopSpec { secs: number; ch: 1 | 2; sr: number; rms: number; label: string; outdoor?: boolean; build: (k: Tk, total: number) => void }

/** A crowd of synthetic talkers: glottal saws through moving vowel formants, gated into phrases and syllables. */
function walla(k: Tk, dest: AudioNode, total: number, o: { voices: number; f0: [number, number]; loud: number; shout?: number; talk?: number; spread?: number }) {
  const { c, r } = k;
  const VOW = [[730, 1090], [530, 1840], [270, 2290], [570, 840], [300, 870], [660, 1720], [520, 1190], [490, 1350]];
  for (let v = 0; v < o.voices; v++) {
    const shout = o.shout && k.rnd() < o.shout;
    const f0 = r(o.f0[0], o.f0[1]) * (shout ? 1.5 : 1);
    const src = k.osc('sawtooth', f0, 0, total);
    const asp = k.noise('pink', 0, total); const ag = k.gain(0.25); asp.connect(ag);
    const F1 = k.filt('bandpass', 600, 5), F2 = k.filt('bandpass', 1400, 7), F3 = k.filt('bandpass', 2600, 9);
    const g1 = k.gain(1), g2 = k.gain(0.55), g3 = k.gain(0.25);
    const mix = k.gain(1);
    for (const [F, G] of [[F1, g1], [F2, g2], [F3, g3]] as [BiquadFilterNode, GainNode][]) { src.connect(F); ag.connect(F); F.connect(G); G.connect(mix); }
    const env = c.createGain(); env.gain.value = 0;
    const pan = k.pan((k.rnd() * 2 - 1) * (o.spread ?? 0.85));
    k.chain(mix, env, pan, dest);
    // phrases and syllables at 100 Hz control rate
    const N = Math.ceil(total * 100), E = new Float32Array(N);
    let t = r(0, 2.5);
    const talk = o.talk ?? 0.55;
    while (t < total) {
      const phrase = r(0.7, 3.2) * (shout ? 0.5 : 1);
      const amp = o.loud * r(0.4, 1) * (shout ? 2 : 1);
      let s = t;
      while (s < t + phrase && s < total) {
        const sl = r(0.12, 0.26);
        const a = amp * r(0.5, 1);
        const i0 = Math.floor(s * 100), i1 = Math.min(N, Math.floor((s + sl) * 100));
        for (let i = i0; i < i1; i++) { const x = (i - i0) / Math.max(1, i1 - i0); E[i] = Math.max(E[i], a * Math.sin(x * Math.PI) ** 0.7); }
        const [a1, a2] = k.pick(VOW);
        F1.frequency.setTargetAtTime(a1 * r(0.92, 1.08), s, 0.03);
        F2.frequency.setTargetAtTime(a2 * r(0.92, 1.08), s, 0.03);
        src.frequency.setTargetAtTime(f0 * r(0.86, 1.18) * (s === t ? 1.08 : 1), s, 0.05);
        s += sl + r(0, 0.06);
      }
      t += phrase + r(0.3, 2.6) / talk;
    }
    for (let i = 1; i < N; i++) E[i] = Math.max(E[i], E[i - 1] * 0.82); // soften releases
    k.curve(env.gain, 0, total, E);
  }
}

const LOOPS: Record<AmbLoop, LoopSpec> = {
  hum: {
    secs: 8, ch: 1, sr: 32000, rms: -22, label: 'Fluorescent hum (120 Hz, ballast buzz, flicker)',
    build(k, total) {
      const w = k.wave([0.35, 1, 0.45, 0.6, 0.2, 0.25, 0.08, 0.12], 120, 0, total);
      const lvl = k.gain(0.5); w.connect(lvl);
      const buzz = k.noise('white', 0, total); const bp = k.filt('bandpass', 3800, 2.5);
      const am = k.gain(0); const amo = k.osc('sine', 120, 0, total); const amd = k.gain(0.05); amo.connect(amd); amd.connect(am.gain);
      k.chain(buzz, bp, am);
      const flick = k.gain(1);
      lvl.connect(flick); am.connect(flick); flick.connect(k.out);
      // two flicker events
      for (const at of [k.r(1.5, 3), k.r(5, 6.5)]) {
        const v = Array.from({ length: 14 }, (_, i) => (i === 0 || i === 13 ? 1 : 0.35 + k.rnd() * 1.1));
        k.curve(flick.gain, at, 0.45, v);
        k.burst(k.out, at + 0.02, 'highpass', 3000, 0.7, 0.05, 0.01);
      }
    },
  },
  hvac: {
    secs: 10, ch: 1, sr: 16000, rms: -20, label: 'HVAC rumble (ducts, fan)',
    build(k, total) {
      const br = k.noise('brown', 0, total); const lp = k.filt('lowpass', 220, 0.7);
      const sw = k.gain(1); k.curve(sw.gain, 0, total, k.walk(30, 0.7, 1.1));
      k.chain(br, lp, sw, k.out);
      const fan = k.wave([1, 0.4, 0.2], 29.5, 0, total); const fg = k.gain(0.12); k.chain(fan, fg, k.out);
      const air = k.noise('pink', 0, total); const alp = k.filt('bandpass', 900, 0.6); const ag = k.gain(0.12); k.chain(air, alp, ag, k.out);
    },
  },
  murmur: {
    secs: 14, ch: 2, sr: 16000, rms: -22, label: 'Indoor murmur (block talk, echoing)',
    build(k, total) {
      const lp = k.filt('lowpass', 1500, 0.6);
      const v = k.verb('concrete', 1.1, 0.45);
      lp.connect(v);
      walla(k, lp, total, { voices: 16, f0: [90, 190], loud: 0.5, talk: 0.5 });
    },
  },
  crowd: {
    secs: 14, ch: 2, sr: 16000, rms: -22, label: 'Yard crowd walla (outdoor, shouts)',
    build(k, total) {
      const lp = k.filt('lowpass', 2400, 0.6);
      const v = k.slap(k.out, 0.4);
      lp.connect(v);
      walla(k, lp, total, { voices: 18, f0: [95, 200], loud: 0.5, shout: 0.12, talk: 0.7 });
    },
  },
  wind: {
    secs: 16, ch: 2, sr: 32000, rms: -21, label: 'Wind with gusts, whistle and chain-link rattle', outdoor: true,
    build(k, total) {
      const gust = k.walk(80, 0.25, 1.0, 0.92);
      for (const side of [-0.6, 0.6]) {
        const n = k.noise('pink', 0, total); const bp = k.filt('bandpass', 450, 0.55);
        k.curve(bp.frequency, 0, total, k.walk(60, 250, 800, 0.9));
        const g = k.gain(0); k.curve(g.gain, 0, total, gust.map((x) => x * (0.85 + 0.15 * side)));
        k.chain(n, bp, g, k.pan(side), k.out);
      }
      const wh = k.noise('white', 0, total); const wbp = k.filt('bandpass', 1300, 14);
      k.curve(wbp.frequency, 0, total, k.walk(50, 900, 1700, 0.95));
      const wg = k.gain(0); k.curve(wg.gain, 0, total, gust.map((x) => 0.25 * x * x * x));
      k.chain(wh, wbp, wg, k.pan(0.2), k.out);
      const rb = k.noise('brown', 0, total); const rlp = k.filt('lowpass', 110, 0.7);
      const rg = k.gain(0); k.curve(rg.gain, 0, total, gust.map((x) => 0.6 * x));
      k.chain(rb, rlp, rg, k.out);
      // chain-link rattles on the stronger gusts
      const fence = k.slap(k.out, 0.3);
      for (let i = 0; i < 4; i++) {
        const at = (i + 0.3 + k.rnd() * 0.5) * (total / 4);
        const p = k.pan(k.r(-0.8, 0.8)); p.connect(fence);
        const dur = k.r(0.4, 0.9);
        for (let q = 0; q < dur * 38; q++) {
          const tt = at + q / 38 + k.r(0, 0.01);
          k.burst(p, tt, 'bandpass', k.r(2400, 4200), 2.5, 0.05 * Math.sin((q / (dur * 38)) * Math.PI), 0.018);
          if (q % 5 === 0) k.metal(p, tt, k.r(1900, 2600), 0.012, 0.09, [1, 1.41, 2.13]);
        }
      }
    },
  },
  surf: {
    secs: 16, ch: 2, sr: 24000, rms: -20, label: 'Distant sea on the rocks', outdoor: true,
    build(k, total) {
      const roar = k.noise('brown', 0, total); const rl = k.filt('lowpass', 380, 0.6); const rg = k.gain(0.45);
      k.chain(roar, rl, rg, k.out);
      let t = -2;
      while (t < total) {
        const L = k.r(4.5, 7.5);
        const n = k.noise('pink', Math.max(0, t), Math.min(total, t + L + 1));
        const bp = k.filt('bandpass', 400, 0.6);
        const g = k.gain(0);
        const N = 40, E = new Float32Array(N), F = new Float32Array(N);
        for (let i = 0; i < N; i++) {
          const x = i / (N - 1);
          const e = x < 0.35 ? Math.sin((x / 0.35) * Math.PI / 2) ** 2 : Math.exp(-(x - 0.35) * 4.5);
          E[i] = e * k.r(0.75, 1); F[i] = 280 + 1300 * e;
        }
        E[N - 1] = 0;
        if (t >= 0) { k.curve(g.gain, t, L, E); k.curve(bp.frequency, t, L, F); }
        else { g.gain.value = 0; }
        k.chain(n, bp, g, k.pan(k.r(-0.7, 0.7)), k.out);
        t += L * k.r(0.55, 0.8);
      }
      const v = k.verb('outdoor', 0.3, 0);
      rg.connect(v);
    },
  },
  clatter: {
    secs: 12, ch: 2, sr: 32000, rms: -24, label: 'Canteen trays and cutlery',
    build(k, total) {
      const v = k.verb('concrete', 0.8, 0.7);
      const lp = k.filt('lowpass', 7000, 0.6); lp.connect(v);
      // trays set down: a dull body knock with only a short, damped metal edge (no ringing tones)
      for (let i = 0; i < 10; i++) {
        const t = k.r(0, total), p = k.pan(k.r(-0.9, 0.9)); p.connect(lp);
        k.thunk(p, t, k.r(220, 320), k.r(90, 130), k.r(0.25, 0.4), k.r(0.06, 0.1));
        k.burst(p, t, 'bandpass', k.r(900, 1600), 0.9, k.r(0.12, 0.22), k.r(0.03, 0.06));
        k.metal(p, t, k.r(380, 700), k.r(0.03, 0.06), k.r(0.04, 0.08));
        if (k.rnd() < 0.4) k.burst(p, t + k.r(0.04, 0.12), 'bandpass', k.r(1200, 2000), 1, 0.08, 0.03);
      }
      // cutlery: dry, noisy clicks and scrapes rather than pitched tinkles
      for (let i = 0; i < 70; i++) {
        const t = k.r(0, total), p = k.pan(k.r(-1, 1)); p.connect(lp);
        k.burst(p, t, 'bandpass', k.r(2500, 5500), k.r(0.8, 1.6), k.r(0.04, 0.1), k.r(0.006, 0.02));
        if (k.rnd() < 0.3) k.burst(p, t + k.r(0.03, 0.09), 'bandpass', k.r(2500, 5000), 1.2, 0.04, k.r(0.006, 0.015));
      }
      // fork-on-tray scrapes
      for (let i = 0; i < 6; i++) {
        const t = k.r(0, total - 0.3), p = k.pan(k.r(-1, 1)); p.connect(lp);
        k.burst(p, t, 'bandpass', k.r(3000, 4500), 3, 0.05, k.r(0.08, 0.18), 0.02);
      }
      // scraping chairs
      for (let i = 0; i < 3; i++) {
        const t = k.r(0, total - 1);
        const n = k.noise('white', t, t + 0.7); const bp = k.filt('bandpass', k.r(500, 900), 6);
        const g = k.gain(0); k.ahr(g.gain, t, 0.12, 0.05, 0.4, 0.2);
        k.curve(bp.frequency, t, 0.6, k.walk(12, 450, 1100));
        k.chain(n, bp, g, k.pan(k.r(-0.8, 0.8)), lp);
      }
    },
  },
  water: {
    secs: 8, ch: 2, sr: 44100, rms: -21, label: 'Shower water hiss and splatter',
    build(k, total) {
      const v = k.verb('tile', 0.7, 0.8);
      for (const side of [-0.5, 0.5]) {
        const n = k.noise('white', 0, total); const bp = k.filt('bandpass', 3800, 0.6); const g = k.gain(0.5);
        k.chain(n, bp, g, k.pan(side), v);
        const s = k.noise('pink', 0, total); const sb = k.filt('bandpass', 900, 0.9); const sg = k.gain(0);
        k.curve(sg.gain, 0, total, Array.from({ length: Math.floor(total * 30) }, () => 0.15 + k.rnd() * 0.5));
        k.chain(s, sb, sg, k.pan(side * 0.6), v);
      }
      const pipe = k.osc('sine', 142, 0, total); const pg = k.gain(0.04); k.chain(pipe, pg, v);
    },
  },
  machine: {
    secs: 9.6, ch: 2, sr: 24000, rms: -21, label: 'Laundry machines (motor, tumbling drum, dryer whir)',
    build(k, total) {
      const v = k.verb('concrete', 0.5, 0.9);
      const mo = k.wave([1, 0.5, 0.3, 0.2, 0.1], 50, 0, total); const ml = k.filt('lowpass', 400, 0.7); const mg = k.gain(0.15);
      k.chain(mo, ml, mg, v);
      for (let t = 0.1; t < total; t += 1.2) {
        k.thunk(v, t, 75, 45, 0.35, 0.3);
        k.burst(v, t + 0.02, 'lowpass', 500, 0.8, 0.18, 0.12, 0.004, 'pink');
        k.burst(v, t + 0.55, 'bandpass', 900, 1.5, 0.04, 0.08);
      }
      const dr = k.noise('pink', 0, total); const db_ = k.filt('bandpass', 260, 2.2);
      const dg = k.gain(0.4); const lfo = k.osc('sine', 1 / 1.2, 0, total); const ld = k.gain(0.15); lfo.connect(ld); ld.connect(dg.gain);
      k.chain(dr, db_, dg, k.pan(0.4), v);
      const sp = k.noise('white', 0, total); const sb = k.filt('bandpass', 1800, 1); const sg = k.gain(0.05);
      k.chain(sp, sb, sg, k.pan(-0.4), v);
    },
  },
  workshop: {
    secs: 8, ch: 2, sr: 32000, rms: -22, label: 'Workshop machine room (motors, bandsaw idle)',
    build(k, total) {
      const v = k.verb('concrete', 0.6, 0.9);
      const mo = k.wave([1, 0.6, 0.4, 0.3, 0.2, 0.1], 60, 0, total); const ml = k.filt('lowpass', 600, 0.7); const mg = k.gain(0.12);
      k.chain(mo, ml, mg, k.pan(-0.3), v);
      const wh = k.noise('white', 0, total); const wb = k.filt('bandpass', 1450, 18); const wg = k.gain(0.5);
      k.chain(wh, wb, wg, k.pan(0.35), v);
      const belt = k.osc('square', 11.5, 0, total); const bl = k.filt('bandpass', 2500, 4); const bg = k.gain(0.01);
      k.chain(belt, bl, bg, k.pan(0.35), v);
      const br = k.noise('brown', 0, total); const brl = k.filt('lowpass', 160, 0.7); const brg = k.gain(0.4);
      k.chain(br, brl, brg, v);
    },
  },
  rain: {
    secs: 10, ch: 2, sr: 44100, rms: -20, label: 'Rain (hiss, patter, drips)', outdoor: true,
    build(k, total) {
      const sr = k.sr;
      for (const side of [-0.6, 0.6]) {
        const h = k.noise('white', 0, total); const hp = k.filt('highpass', 1200, 0.5); const lp = k.filt('lowpass', 8500, 0.5); const g = k.gain(0.18);
        k.chain(h, hp, lp, g, k.pan(side), k.out);
        // patter: sparse random impulses
        const N = Math.ceil(total * sr), pb = newBuffer(1, N, sr), d = pb.getChannelData(0);
        for (let i = 0; i < total * 380; i++) { const j = Math.floor(k.rnd() * N); d[j] = (k.rnd() * 2 - 1) * (0.2 + k.rnd() ** 3); }
        const s = k.c.createBufferSource(); s.buffer = pb; s.start(0);
        const pbp = k.filt('bandpass', 3200, 0.7); const pg = k.gain(2.2);
        k.chain(s, pbp, pg, k.pan(side), k.out);
      }
      for (let i = 0; i < total * 6; i++) {
        const p = k.pan(k.r(-1, 1)); p.connect(k.out);
        k.thunk(p, k.r(0, total), k.r(900, 2200), k.r(500, 900), k.r(0.02, 0.06), 0.03);
      }
      const roof = k.noise('brown', 0, total); const rl = k.filt('lowpass', 300, 0.7); const rg = k.gain(0.25);
      k.chain(roof, rl, rg, k.out);
    },
  },
  searchlight: {
    secs: 4, ch: 1, sr: 32000, rms: -22, label: 'Searchlight arc hum and motor', outdoor: true,
    build(k, total) {
      const w = k.wave([1, 0.15, 0.6, 0.08, 0.4, 0.05, 0.25, 0.03, 0.12], 60, 0, total); const wg = k.gain(0.4); k.chain(w, wg, k.out);
      const arc = k.noise('white', 0, total); const ab = k.filt('bandpass', 6500, 1.5); const am = k.gain(0);
      const lfo = k.osc('sine', 120, 0, total); const ld = k.gain(0.04); lfo.connect(ld); ld.connect(am.gain);
      k.chain(arc, ab, am, k.out);
      const motor = k.osc('triangle', 380, 0, total); const ml = k.gain(0.015); k.chain(motor, ml, k.out);
    },
  },
  riot: {
    secs: 12, ch: 2, sr: 24000, rms: -19, label: 'Riot: crowd roar and banging',
    build(k, total) {
      const lp = k.filt('lowpass', 3200, 0.6); const v = k.verb('concrete', 0.9, 0.7); lp.connect(v);
      walla(k, lp, total, { voices: 26, f0: [150, 290], loud: 0.65, shout: 0.6, talk: 2.5, spread: 1 });
      const roar = k.noise('pink', 0, total); const rb = k.filt('bandpass', 900, 0.5); const rg = k.gain(0);
      k.curve(rg.gain, 0, total, k.walk(40, 0.15, 0.4));
      k.chain(roar, rb, rg, lp);
      for (let i = 0; i < 16; i++) {
        const t = k.r(0, total), p = k.pan(k.r(-0.9, 0.9)); p.connect(lp);
        const f = k.r(90, 260);
        for (let q = 0; q < 1 + Math.floor(k.rnd() * 3); q++) {
          k.metal(p, t + q * k.r(0.18, 0.3), f, k.r(0.12, 0.25), 0.5, [1, 1.47, 2.09, 2.56, 3.39]);
          k.thunk(p, t + q * 0.25, 110, 55, 0.25, 0.2);
        }
      }
    },
  },
  alarm: {
    secs: 4, ch: 2, sr: 24000, rms: -22, label: 'Distant alarm klaxon (riot bed)',
    build(k, total) {
      const lp = k.filt('lowpass', 1400, 0.6); const v = k.verb('hall', 1.2, 0.35); lp.connect(v);
      for (let t = 0, i = 0; t < total; t += 0.5, i++) {
        const o = k.osc('square', i % 2 ? 560 : 700, t, t + 0.52);
        const g = k.gain(0); k.ahr(g.gain, t, 0.12, 0.01, 0.46, 0.02);
        k.chain(o, g, lp);
      }
    },
  },
};

export const AMB_LOOPS = Object.keys(LOOPS) as AmbLoop[];
export const AMB_LOOP_LABELS = Object.fromEntries(AMB_LOOPS.map((k) => [k, LOOPS[k].label])) as Record<AmbLoop, string>;

export async function renderAmbLoop(name: AmbLoop): Promise<AudioBuffer> { return renderLoop(name); }

async function renderLoop(name: AmbLoop): Promise<AudioBuffer> {
  const s = LOOPS[name];
  const pre = 2.5, X = Math.min(2, s.secs * 0.2);
  const total = pre + s.secs + X;
  const b = await renderOffline(total, s.ch, s.sr, 7000 + name.length * 31 + name.charCodeAt(0) * 7 + name.charCodeAt(1), (k) => s.build(k, total));
  return level(loopify(b, pre, s.secs, X), s.rms);
}

// ───────────────────────────────────────────────────────────────────────────
// Ambience: one-shots
// ───────────────────────────────────────────────────────────────────────────

interface ShotSpec { secs: number; ch: 1 | 2; sr: number; peak: number; label: string; build: (k: Tk) => void }

/** A shouted / spoken voice: saw through vowel formants with a pitch contour. */
function voiceLine(k: Tk, dest: AudioNode, t: number, syl: { v: [number, number]; d: number; f: number }[], g: number) {
  const src = k.osc('sawtooth', syl[0].f, t, t + syl.reduce((a, s) => a + s.d, 0) + 0.3);
  const n = k.noise('pink', t, t + 3); const ng = k.gain(0.2); n.connect(ng);
  const F1 = k.filt('bandpass', syl[0].v[0], 6), F2 = k.filt('bandpass', syl[0].v[1], 8), F3 = k.filt('bandpass', 2700, 10);
  const mix = k.gain(1); const env = k.gain(0);
  for (const F of [F1, F2, F3]) { src.connect(F); ng.connect(F); F.connect(mix); }
  k.chain(mix, env, dest);
  let s = t;
  env.gain.setValueAtTime(0, t);
  for (const y of syl) {
    F1.frequency.setTargetAtTime(y.v[0], s, 0.02); F2.frequency.setTargetAtTime(y.v[1], s, 0.02);
    src.frequency.setTargetAtTime(y.f, s, 0.04);
    env.gain.setTargetAtTime(g, s, 0.02);
    env.gain.setTargetAtTime(g * 0.6, s + y.d * 0.6, 0.05);
    s += y.d;
  }
  env.gain.setTargetAtTime(0, s, 0.06);
}

const SHOTS: Record<AmbShot, ShotSpec> = {
  doorFar: {
    secs: 4, ch: 2, sr: 24000, peak: -6, label: 'Distant steel door slam',
    build(k) {
      const lp = k.filt('lowpass', 1600, 0.6); const v = k.verb('hall', 1.2, 0.35); lp.connect(v);
      k.thunk(lp, 0.02, 95, 48, 0.9, 0.5);
      k.metal(lp, 0.02, k.r(160, 220), 0.5, 0.9, [1, 1.52, 2.27, 2.98, 4.1]);
      k.burst(lp, 0.02, 'lowpass', 700, 0.7, 0.5, 0.12, 0.001, 'brown');
      k.metal(lp, 0.38, 1200, 0.08, 0.15, [1, 1.5, 2.2]); // latch
    },
  },
  cough: {
    secs: 2.5, ch: 2, sr: 24000, peak: -8, label: 'Cough down the tier',
    build(k) {
      const lp = k.filt('lowpass', 2200, 0.6); const v = k.verb('concrete', 0.9, 0.6); lp.connect(v);
      const n = 2 + Math.floor(k.rnd() * 2);
      for (let i = 0; i < n; i++) {
        const t = 0.02 + i * k.r(0.28, 0.4);
        const src = k.noise('white', t, t + 0.3); const F1 = k.filt('bandpass', 550, 2.5), F2 = k.filt('bandpass', 1500, 3);
        const g = k.gain(0); k.perc(g.gain, t, 0.8 / (i + 1), 0.006, 0.22);
        src.connect(F1); src.connect(F2); F1.connect(g); F2.connect(g); g.connect(lp);
        const vo = k.osc('sawtooth', 135, t, t + 0.2); const vg = k.gain(0); k.perc(vg.gain, t, 0.12, 0.01, 0.15); vo.connect(vg); vg.connect(F1);
      }
    },
  },
  shoutFar: {
    secs: 4.5, ch: 2, sr: 24000, peak: -8, label: 'Far-off shout',
    build(k) {
      const lp = k.filt('lowpass', 1500, 0.6); const v = k.verb('hall', 1.3, 0.25); lp.connect(v);
      const f = k.r(170, 220);
      const lines: { v: [number, number]; d: number; f: number }[][] = [
        [{ v: [550, 1800], d: 0.55, f: f * 1.25 }, { v: [400, 2000], d: 0.3, f: f }],
        [{ v: [700, 1100], d: 0.25, f: f * 1.1 }, { v: [600, 900], d: 0.5, f: f * 1.3 }, { v: [500, 1500], d: 0.3, f: f * 0.95 }],
        [{ v: [300, 2200], d: 0.2, f }, { v: [730, 1090], d: 0.6, f: f * 1.35 }],
      ];
      voiceLine(k, lp, 0.05, k.pick(lines), 0.5);
      if (k.rnd() < 0.5) voiceLine(k, lp, 1.4, k.pick(lines), 0.35);
    },
  },
  snore: {
    secs: 6, ch: 1, sr: 16000, peak: -8, label: 'Snoring cellmate',
    build(k) {
      for (const t of [0.1, 3.1]) {
        const n = k.noise('pink', t, t + 1.6); const lp = k.filt('lowpass', 600, 1.5); const F = k.filt('bandpass', 350, 2);
        const flut = k.gain(0); const fo = k.osc('square', k.r(22, 30), t, t + 1.6); const fd = k.gain(0.5); fo.connect(fd); fd.connect(flut.gain);
        const g = k.gain(0); k.ahr(g.gain, t, 0.9, 0.5, 0.5, 0.5);
        k.chain(n, lp, F, flut, g, k.out);
        const ex = k.noise('pink', t + 1.7, t + 2.8); const el = k.filt('bandpass', 900, 1); const eg = k.gain(0); k.ahr(eg.gain, t + 1.7, 0.18, 0.2, 0.3, 0.5);
        k.chain(ex, el, eg, k.out);
      }
    },
  },
  patrol: {
    secs: 10, ch: 2, sr: 32000, peak: -6, label: 'Guard walking the tier (boots, keys)',
    build(k) {
      const v = k.verb('concrete', 0.8, 0.7);
      const p = k.c.createStereoPanner(); p.connect(v);
      p.pan.setValueAtTime(-0.85, 0); p.pan.linearRampToValueAtTime(0.85, 9);
      const env = k.gain(0); env.connect(p);
      k.curve(env.gain, 0, 9.6, Array.from({ length: 40 }, (_, i) => { const x = i / 39; return Math.sin(x * Math.PI) ** 1.5; }));
      for (let i = 0; i < 16; i++) {
        const t = 0.2 + i * 0.57 + k.r(-0.02, 0.02);
        k.thunk(env, t, 120, 60, 0.6, 0.12);
        k.burst(env, t, 'bandpass', 2400, 1.5, 0.25, 0.03);
        k.burst(env, t + 0.06, 'bandpass', 1200, 1, 0.08, 0.08);
        for (let q = 0; q < 3; q++) k.metal(env, t + 0.03 + q * k.r(0.02, 0.06), k.r(3000, 5200), 0.03, 0.08, [1, 1.33, 1.9]);
      }
    },
  },
  radio: {
    secs: 3, ch: 2, sr: 24000, peak: -8, label: 'Guard radio squelch and chatter',
    build(k) {
      const ws = k.c.createWaveShaper(); const cv = new Float32Array(256); for (let i = 0; i < 256; i++) { const x = i / 127.5 - 1; cv[i] = Math.tanh(x * 4); } ws.curve = cv;
      const hp = k.filt('highpass', 500, 0.7), lp = k.filt('lowpass', 2800, 0.7);
      const v = k.verb('concrete', 0.6, 0.8);
      k.chain(ws, hp, lp, v);
      k.burst(ws, 0.02, 'bandpass', 2500, 0.8, 0.5, 0.08);
      const dur = k.r(1.0, 1.7);
      const syl: { v: [number, number]; d: number; f: number }[] = [];
      for (let d = 0; d < dur; ) { const s = k.r(0.08, 0.18); syl.push({ v: [k.r(300, 750), k.r(900, 2200)], d: s, f: k.r(110, 160) }); d += s; }
      voiceLine(k, ws, 0.12, syl, 0.6);
      const hiss = k.noise('white', 0.1, 0.12 + dur); const hg = k.gain(0.06); k.chain(hiss, hg, ws);
      k.burst(ws, 0.15 + dur, 'bandpass', 2200, 0.8, 0.5, 0.12);
    },
  },
  gull: {
    secs: 3.5, ch: 2, sr: 32000, peak: -8, label: 'Gulls',
    build(k) {
      const v = k.verb('outdoor', 0.5, 0.8);
      const lp = k.filt('lowpass', 5000, 0.6); lp.connect(v);
      const n = 2 + Math.floor(k.rnd() * 3);
      const base = k.r(1250, 1700);
      for (let i = 0; i < n; i++) {
        const t = 0.05 + i * k.r(0.28, 0.42);
        const d = i === 0 ? 0.45 : k.r(0.18, 0.28);
        const o = k.osc('sawtooth', base, t, t + d + 0.05);
        o.frequency.setValueAtTime(base * 0.9, t); o.frequency.linearRampToValueAtTime(base * 1.12, t + d * 0.2); o.frequency.exponentialRampToValueAtTime(base * 0.72, t + d);
        const vib = k.osc('sine', 28, t, t + d); const vd = k.gain(40); vib.connect(vd); vd.connect(o.frequency);
        const bp = k.filt('bandpass', 2000, 1.5); const g = k.gain(0); k.ahr(g.gain, t, 0.5, 0.02, d * 0.5, d * 0.45);
        k.chain(o, bp, g, lp);
      }
    },
  },
  foghorn: {
    secs: 10, ch: 2, sr: 16000, peak: -5, label: 'Foghorn across the water',
    build(k) {
      const lp = k.filt('lowpass', 650, 0.7); const v = k.verb('outdoor', 1.4, 0.4); lp.connect(v);
      const a = k.osc('sawtooth', 110, 0.05, 4.2), b = k.osc('square', 110.4, 0.05, 4.2);
      for (const o of [a, b]) { o.frequency.setValueAtTime(110, 3.4); o.frequency.exponentialRampToValueAtTime(82, 4.0); }
      const g = k.gain(0); k.ahr(g.gain, 0.05, 0.5, 0.5, 2.9, 0.7);
      const mix = k.gain(0.5); a.connect(mix); b.connect(mix);
      k.chain(mix, g, lp);
    },
  },
  tray: {
    secs: 2.5, ch: 2, sr: 44100, peak: -8, label: 'Dropped tray',
    build(k) {
      const v = k.verb('concrete', 0.8, 0.7);
      const p = k.pan(k.r(-0.5, 0.5)); p.connect(v);
      let t = 0.02;
      for (let i = 0; i < 6; i++) { k.thunk(p, t, k.r(200, 300), 90, 0.5 / (1 + i * 0.5), 0.09); k.metal(p, t, k.r(420, 700), 0.15 / (1 + i * 0.4), 0.1); k.burst(p, t, 'bandpass', 1800, 0.8, 0.3 / (1 + i), 0.04); t += k.r(0.04, 0.16) * (1 + i * 0.3); }
    },
  },
  saw: {
    secs: 3.5, ch: 2, sr: 32000, peak: -8, label: 'Hand saw',
    build(k) {
      const v = k.verb('concrete', 0.6, 0.8);
      const p = k.pan(k.r(-0.6, 0.6)); p.connect(v);
      for (let i = 0; i < 6; i++) {
        const t = 0.05 + i * 0.48, push = i % 2 === 0;
        const n = k.noise('white', t, t + 0.45); const bp = k.filt('bandpass', push ? 2600 : 2100, 1.8);
        bp.frequency.setValueAtTime(push ? 2200 : 2500, t); bp.frequency.linearRampToValueAtTime(push ? 3000 : 1900, t + 0.4);
        const am = k.gain(0.6); const ao = k.osc('sawtooth', push ? 85 : 70, t, t + 0.45); const ad = k.gain(0.4); ao.connect(ad); ad.connect(am.gain);
        const g = k.gain(0); k.ahr(g.gain, t, push ? 0.5 : 0.32, 0.06, 0.25, 0.1);
        k.chain(n, bp, am, g, p);
      }
    },
  },
  hammer: {
    secs: 3.5, ch: 2, sr: 32000, peak: -6, label: 'Hammering on a bench',
    build(k) {
      const v = k.verb('concrete', 0.7, 0.8);
      const p = k.pan(k.r(-0.6, 0.6)); p.connect(v);
      const n = 3 + Math.floor(k.rnd() * 3);
      for (let i = 0; i < n; i++) {
        const t = 0.03 + i * k.r(0.38, 0.5);
        k.thunk(p, t, 180, 90, 0.5, 0.1);
        k.metal(p, t, k.r(900, 1300), 0.18, 0.35, [1, 2.76, 5.4, 8.9]);
        k.burst(p, t, 'bandpass', 3500, 1, 0.25, 0.02);
      }
    },
  },
  drip: {
    secs: 1.2, ch: 1, sr: 32000, peak: -12, label: 'Water drip',
    build(k) {
      const v = k.verb('tile', 0.6, 1);
      const o = k.osc('sine', 1400, 0.02, 0.2); o.frequency.setValueAtTime(900, 0.02); o.frequency.exponentialRampToValueAtTime(2300, 0.09);
      const g = k.gain(0); k.perc(g.gain, 0.02, 0.4, 0.002, 0.08);
      k.chain(o, g, v);
    },
  },
};

export const AMB_SHOTS = Object.keys(SHOTS) as AmbShot[];
export const AMB_SHOT_LABELS = Object.fromEntries(AMB_SHOTS.map((k) => [k, SHOTS[k].label])) as Record<AmbShot, string>;

async function renderShot(name: AmbShot, variant: number): Promise<AudioBuffer> {
  const s = SHOTS[name];
  const b = await renderOffline(s.secs, s.ch, s.sr, 9000 + name.length * 53 + name.charCodeAt(0) * 3 + variant * 101, (k) => s.build(k));
  return fadeTail(level(b, null, s.peak), Math.min(0.6, s.secs * 0.2));
}

// ───────────────────────────────────────────────────────────────────────────
// Ambience: beds (what plays where, when)
// ───────────────────────────────────────────────────────────────────────────

/** Areas the game maps rooms onto. */
export type AmbArea = 'block' | 'canteen' | 'showers' | 'laundry' | 'workshop' | 'interior' | 'quiet' | 'outside';
export const AMB_AREAS: AmbArea[] = ['block', 'canteen', 'showers', 'laundry', 'workshop', 'interior', 'quiet', 'outside'];
export type AmbPeriod = 'lockdown' | 'rollcall' | 'meal' | 'work' | 'yard' | 'shower' | 'free';

export interface AmbState {
  area: AmbArea;
  /** minutes since midnight, 0..1440 */
  minute: number;
  period: AmbPeriod;
  /** 0 (night) .. 1 (day) */
  daylight: number;
  /** room lights on (indoors) */
  lightsOn?: boolean;
  /** 0..1 */
  rain: number;
  fog: boolean;
  riot: boolean;
  /** post-riot lockdown: quieter, tense */
  lockdown: boolean;
  /** pause menu: duck */
  paused?: boolean;
}

export const DEFAULT_AMB_STATE: AmbState = { area: 'block', minute: 600, period: 'work', daylight: 1, lightsOn: true, rain: 0, fog: false, riot: false, lockdown: false };

type Targets = Partial<Record<AmbLoop, number>>;
type Rates = Partial<Record<AmbShot, number>>; // events per minute

const isOutdoorLoop = (l: AmbLoop) => !!LOOPS[l].outdoor;

/** Pure: the loop gains (0..1) and one-shot rates (per minute) for a state. */
/** Per-bed level (dB) so every bed sits in the same loudness window; set from scripts/music-render.mjs measurements. */
export const BED_LEVEL_DB: Record<string, number> = {
  'cell block': 6.2, 'night block': 14, canteen: 3.5, showers: 0.7, laundry: 6, workshop: 8.2, interior: 10, quiet: 9.5, yard: 5.2, 'outdoors at night': 6.4,
};

export function bedFor(s: AmbState): { loops: Targets; shots: Rates; outside: boolean; name: string; gainDb: number } {
  const night = s.period === 'lockdown' || s.daylight < 0.05;
  const day = s.daylight;
  const out = s.area === 'outside';
  const L: Targets = {}, R: Rates = {};
  let name: string = s.area;
  // the sea and the wind are always there; indoors they are muffled (handled by the outdoor filter)
  L.wind = out ? (night ? 0.55 : 0.6) : 0.22;
  L.surf = out ? (night ? 0.7 : 0.55) : 0.2;
  const busy = { lockdown: 0, rollcall: 0.35, meal: 0.6, work: 0.5, yard: 0.55, shower: 0.5, free: 0.85 }[s.period];
  switch (s.area) {
    case 'block':
      if (night) {
        name = 'night block';
        L.hum = 0.14; L.hvac = 0.5;
        R.snore = 1.4; R.patrol = 0.5; R.radio = 0.5; R.shoutFar = 0.35; R.cough = 0.8; R.doorFar = 0.15;
      } else {
        name = 'cell block';
        L.hum = 0.5; L.hvac = 0.55; L.murmur = 0.25 + 0.6 * busy;
        R.doorFar = 1.4; R.cough = 1.2; R.radio = 0.4; R.shoutFar = 0.3;
      }
      break;
    case 'canteen': {
      const meal = s.period === 'meal';
      L.hum = 0.4; L.hvac = 0.45; L.murmur = meal ? 0.9 : night ? 0 : 0.18; L.clatter = meal ? 0.85 : night ? 0 : 0.12;
      R.tray = meal ? 1.6 : 0.1; R.doorFar = 0.5;
      name = meal ? 'canteen (meal)' : 'canteen';
      break;
    }
    case 'showers': {
      const on = s.period === 'shower';
      L.hum = 0.3; L.hvac = 0.4; L.water = on ? 0.85 : 0; L.murmur = on ? 0.3 : 0;
      R.drip = on ? 4 : 6; R.cough = on ? 0.6 : 0;
      name = on ? 'showers (running)' : 'showers';
      break;
    }
    case 'laundry': {
      const on = s.period === 'work' || s.period === 'free';
      L.hum = 0.35; L.hvac = 0.4; L.machine = on && !night ? 0.85 : 0.12; L.murmur = on && !night ? 0.15 : 0;
      name = 'laundry';
      break;
    }
    case 'workshop': {
      const on = s.period === 'work';
      L.hum = 0.35; L.hvac = 0.45; L.workshop = on ? 0.8 : night ? 0 : 0.2; L.murmur = on ? 0.2 : 0;
      R.saw = on ? 1.6 : 0; R.hammer = on ? 2 : 0;
      name = on ? 'workshop (work period)' : 'workshop';
      break;
    }
    case 'quiet':
      L.hum = s.lightsOn === false ? 0.05 : 0.35; L.hvac = 0.35; R.doorFar = 0.3; R.cough = 0.3;
      break;
    case 'interior':
      L.hum = s.lightsOn === false ? 0.08 : 0.45; L.hvac = 0.55; L.murmur = night ? 0 : 0.1 + 0.25 * busy;
      R.doorFar = night ? 0.3 : 1; R.radio = 0.5; R.cough = night ? 0.2 : 0.5;
      break;
    case 'outside':
      if (night) {
        name = 'outdoors at night';
        L.searchlight = 0.45; R.shoutFar = 0.25; R.radio = 0.2;
      } else {
        name = 'yard';
        const yard = s.period === 'yard';
        L.crowd = yard ? 0.85 : 0.25 * busy;
        R.gull = 2.2 * Math.max(0.2, day); R.shoutFar = yard ? 0.6 : 0.1;
      }
      break;
  }
  if (s.rain > 0) { L.rain = s.rain * (out ? 0.5 : 0.45); if (R.gull) R.gull *= 0.2; }
  if (s.fog && night) { R.foghorn = 1.1; name += ', fog'; }
  if (s.riot) {
    L.riot = out ? 0.9 : 0.8; L.alarm = 0.45; L.murmur = 0; L.crowd = 0; L.clatter = 0;
    R.snore = 0; R.patrol = 0; R.gull = 0; R.shoutFar = (R.shoutFar ?? 0) + 2; R.doorFar = (R.doorFar ?? 0) + 2; R.radio = (R.radio ?? 0) + 2;
    name += ', riot';
  } else if (s.lockdown) {
    for (const k of Object.keys(L) as AmbLoop[]) L[k] = (L[k] ?? 0) * 0.95;
    L.murmur = s.area === 'block' ? 0.12 : 0; L.crowd = 0; L.clatter = 0; R.snore = 0; R.tray = 0; R.gull = 0; R.saw = 0; R.hammer = 0;
    R.radio = (R.radio ?? 0) + 0.8; R.patrol = (R.patrol ?? 0) + 0.4; R.doorFar = 0.2;
    name += ', lockdown';
  }
  const kind = out ? (night ? 'outdoors at night' : 'yard') : s.area === 'block' ? (night ? 'night block' : 'cell block') : s.area;
  return { loops: L, shots: R, outside: out, name, gainDb: BED_LEVEL_DB[kind] ?? 0 };
}

/** Per-loop gain trims (dB) for the final mix, set from scripts/music-render.mjs measurements. */
export const AMB_LOOP_TRIM_DB: Partial<Record<AmbLoop, number>> = { murmur: -1, crowd: -1, riot: -1.5, alarm: -9, searchlight: -8, hum: -6, hvac: -2, clatter: 0, rain: -3 };
/** One-shot trims (dB). */
export const AMB_SHOT_TRIM_DB: Partial<Record<AmbShot, number>> = { doorFar: -12, cough: -16, shoutFar: -14, snore: -18, patrol: -12, radio: -16, gull: -12, foghorn: -6, tray: -12, saw: -16, hammer: -14, drip: -14 };
/** Overall ambience output trim (dB). */
export const AMB_TRIM_DB = -8;
/** How many variants of each one-shot to render. */
const SHOT_VARIANTS: Partial<Record<AmbShot, number>> = { shoutFar: 3, gull: 3, cough: 2, hammer: 2, doorFar: 2, radio: 3 };

interface LiveLoop { srcs: AudioBufferSourceNode[]; g: GainNode; target: number; set: number; idleSince: number }

/**
 * The ambience engine. Loops crossfade by area over about 3 s; outdoor loops
 * are muffled by a low-pass indoors; one-shots fire at random (Poisson) at the
 * bed's rates with random pan, level and a small pitch spread.
 *
 *   const amb = new AmbienceEngine(ctx, out);
 *   amb.setState({...}, now);  // whenever the game state changes (cheap if unchanged)
 *   amb.tick(now);             // every ~100-250 ms
 */
export class AmbienceEngine {
  readonly ctx: Ctx;
  private out: GainNode;
  private master: GainNode;
  private outLP: BiquadFilterNode;
  private outBus: GainNode;
  private inBus: GainNode;
  private rainLP: BiquadFilterNode;
  private rnd: () => number;
  private loops = new Map<AmbLoop, AudioBuffer>();
  private shots = new Map<AmbShot, AudioBuffer[]>();
  private pending = new Set<string>();
  private live = new Map<AmbLoop, LiveLoop>();
  private next = new Map<AmbShot, number>();
  state: AmbState = { ...DEFAULT_AMB_STATE };
  private bed = bedFor(this.state);
  private key = '';
  private queue: Promise<void> = Promise.resolve();
  enabled = false;
  /** milliseconds spent rendering assets, and bytes held */
  stats = { ms: 0, bytes: 0, items: 0 };
  onAsset?: (name: string) => void;

  constructor(ctx: Ctx, dest: AudioNode, seed = (Math.random() * 2 ** 31) | 0) {
    this.ctx = ctx;
    this.rnd = mulberry32(seed);
    this.out = ctx.createGain(); this.out.gain.value = db(AMB_TRIM_DB); this.out.connect(dest);
    this.master = ctx.createGain(); this.master.gain.value = 0;
    // keep the sub rumble in check: the beds should feel heavy, not boom
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 42; hp.Q.value = 0.6;
    const shelf = ctx.createBiquadFilter(); shelf.type = 'lowshelf'; shelf.frequency.value = 110; shelf.gain.value = -3;
    this.master.connect(hp); hp.connect(shelf); shelf.connect(this.out);
    this.outLP = ctx.createBiquadFilter(); this.outLP.type = 'lowpass'; this.outLP.frequency.value = 600; this.outLP.Q.value = 0.5;
    this.outBus = ctx.createGain(); this.outBus.connect(this.outLP); this.outLP.connect(this.master);
    this.inBus = ctx.createGain(); this.inBus.connect(this.master);
    this.rainLP = ctx.createBiquadFilter(); this.rainLP.type = 'lowpass'; this.rainLP.frequency.value = 1400; this.rainLP.Q.value = 0.5;
    this.rainLP.connect(this.master);
  }

  /** Render assets in the background, one at a time (each awaited, so the main thread keeps running). */
  private need(kind: 'loop' | 'shot', name: string) {
    const key = `${kind}:${name}`;
    if (this.pending.has(key)) return;
    if (kind === 'loop' ? this.loops.has(name as AmbLoop) : this.shots.has(name as AmbShot)) return;
    this.pending.add(key);
    this.queue = this.queue.then(async () => {
      const t0 = performance.now();
      try {
        if (kind === 'loop') {
          const b = await renderLoop(name as AmbLoop);
          this.loops.set(name as AmbLoop, b); this.stats.bytes += b.length * b.numberOfChannels * 4;
        } else {
          const n = SHOT_VARIANTS[name as AmbShot] ?? 1, arr: AudioBuffer[] = [];
          for (let i = 0; i < n; i++) { const b = await renderShot(name as AmbShot, i); arr.push(b); this.stats.bytes += b.length * b.numberOfChannels * 4; }
          this.shots.set(name as AmbShot, arr);
        }
        this.stats.ms += performance.now() - t0; this.stats.items++;
        this.onAsset?.(key);
      } catch (e) { console.warn('ambience render failed', key, e); }
    });
  }

  /** Pre-render the assets for these areas (cheap to call repeatedly). Returns when they are ready. */
  prepare(states: AmbState[]): Promise<void> {
    for (const s of states) {
      const b = bedFor(s);
      for (const l of Object.keys(b.loops) as AmbLoop[]) if ((b.loops[l] ?? 0) > 0) this.need('loop', l);
      for (const r of Object.keys(b.shots) as AmbShot[]) if ((b.shots[r] ?? 0) > 0) this.need('shot', r);
    }
    return this.queue;
  }

  /** Render everything (used by the sound lab and the render script). */
  prepareAll(): Promise<void> {
    for (const l of AMB_LOOPS) this.need('loop', l);
    for (const s of AMB_SHOTS) this.need('shot', s);
    return this.queue;
  }

  hasAsset(kind: 'loop' | 'shot', name: string) { return kind === 'loop' ? this.loops.has(name as AmbLoop) : this.shots.has(name as AmbShot); }

  start(now: number, fade = 3) {
    this.enabled = true;
    const g = this.master.gain; g.cancelScheduledValues(now); g.setValueAtTime(g.value, now); g.setTargetAtTime(this.duckLevel(), now, fade / 3);
    this.key = ''; this.apply(now);
  }

  stop(now: number, fade = 2) {
    this.enabled = false;
    const g = this.master.gain; g.cancelScheduledValues(now); g.setValueAtTime(g.value, now); g.setTargetAtTime(0, now, fade / 3);
    for (const [, l] of this.live) l.target = 0;
  }

  private duckLevel() { return this.state.paused ? 0.4 : 1; }

  setState(s: Partial<AmbState>, now: number) {
    const prevPaused = this.state.paused;
    this.state = { ...this.state, ...s };
    if (this.enabled && prevPaused !== this.state.paused) {
      const g = this.master.gain; g.cancelScheduledValues(now); g.setValueAtTime(g.value, now); g.setTargetAtTime(this.duckLevel(), now, 0.25);
    }
    const st = this.state;
    const key = [st.area, st.period, Math.round(st.daylight * 4), st.lightsOn, Math.round(st.rain * 4), st.fog, st.riot, st.lockdown].join('|');
    if (key !== this.key) { this.key = key; this.apply(now); }
  }

  /** Current bed name (for the lab / debugging). */
  bedName() { return this.bed.name; }

  private apply(now: number) {
    this.bed = bedFor(this.state);
    const out = this.bed.outside;
    this.prepare([this.state]);
    // outdoor muffling
    this.outLP.frequency.setTargetAtTime(out ? 16000 : 520, now, 0.8);
    this.rainLP.frequency.setTargetAtTime(out ? 9000 : 1300, now, 0.8);
    for (const l of AMB_LOOPS) {
      const target = this.enabled ? (this.bed.loops[l] ?? 0) * db((AMB_LOOP_TRIM_DB[l] ?? 0) + this.bed.gainDb) : 0;
      const lv = this.live.get(l);
      if (lv) lv.target = target;
      else if (target > 0) this.live.set(l, { srcs: [], g: this.makeLoopGain(l), target, set: -1, idleSince: -1 });
    }
    // reschedule one-shots for the new rates (keep sooner ones)
    for (const s of AMB_SHOTS) {
      const rate = this.bed.shots[s] ?? 0;
      if (rate <= 0) { this.next.delete(s); continue; }
      const t = now + this.expo(rate) * (this.next.has(s) ? 1 : 0.6);
      if (!this.next.has(s) || this.next.get(s)! > t) this.next.set(s, t);
    }
  }

  private makeLoopGain(l: AmbLoop) {
    const g = this.ctx.createGain(); g.gain.value = 0;
    g.connect(l === 'rain' ? this.rainLP : isOutdoorLoop(l) ? this.outBus : this.inBus);
    return g;
  }

  private expo(perMin: number) { return (-Math.log(1 - this.rnd() * 0.999) * 60) / perMin; }

  tick(now: number) {
    // loops
    for (const [name, lv] of this.live) {
      const buf = this.loops.get(name);
      if (lv.target > 0 && !lv.srcs.length && buf) {
        // mono loops play twice at different offsets, panned apart: a wide, decorrelated bed from one buffer
        const pans = buf.numberOfChannels === 1 ? [-0.7, 0.7] : [0];
        for (const p of pans) {
          const s = this.ctx.createBufferSource(); s.buffer = buf; s.loop = true;
          s.playbackRate.value = 1 + (this.rnd() - 0.5) * 0.01;
          let node: AudioNode = s;
          if (pans.length > 1) { const pn = this.ctx.createStereoPanner(); pn.pan.value = p; s.connect(pn); node = pn; }
          const sg = this.ctx.createGain(); sg.gain.value = pans.length > 1 ? 0.75 : 1;
          node.connect(sg); sg.connect(lv.g);
          s.start(now + 0.02, this.rnd() * buf.duration);
          lv.srcs.push(s);
        }
        lv.g.gain.setValueAtTime(0, now); lv.set = -1;
      }
      if (lv.srcs.length) {
        if (lv.set !== lv.target) { lv.g.gain.setTargetAtTime(lv.target, now + 0.03, lv.target > lv.set ? 0.9 : 1.1); lv.set = lv.target; }
        if (lv.target <= 0) {
          if (lv.idleSince < 0) lv.idleSince = now;
          else if (now - lv.idleSince > 9) { for (const s of lv.srcs) { try { s.stop(now + 0.05); } catch { /* */ } } lv.srcs = []; lv.idleSince = -1; }
        } else lv.idleSince = -1;
      }
    }
    if (!this.enabled) return;
    // one-shots
    for (const [name, t] of this.next) {
      if (t > now + 0.25) continue;
      const rate = this.bed.shots[name] ?? 0;
      this.next.set(name, Math.max(t, now) + this.expo(Math.max(0.01, rate)) + 0.5);
      this.fire(name, Math.max(t, now + 0.02), this.bed.gainDb);
    }
  }

  /** Play one ambience one-shot now (also used by the sound lab). */
  fire(name: AmbShot, when: number, gainDb = 0) {
    const arr = this.shots.get(name);
    if (!arr?.length) { this.need('shot', name); return; }
    const buf = arr[Math.floor(this.rnd() * arr.length)];
    const s = this.ctx.createBufferSource(); s.buffer = buf;
    s.playbackRate.value = 1 + (this.rnd() - 0.5) * (name === 'patrol' || name === 'foghorn' ? 0.02 : 0.08);
    const g = this.ctx.createGain(); g.gain.value = db((AMB_SHOT_TRIM_DB[name] ?? -10) + gainDb + (this.rnd() - 0.5) * 6);
    const p = this.ctx.createStereoPanner(); p.pan.value = name === 'snore' ? (this.rnd() - 0.5) * 0.4 : name === 'patrol' ? 0 : (this.rnd() * 2 - 1) * 0.85;
    s.connect(g);
    if (name === 'patrol' && this.rnd() < 0.5) {
      // the guard walks the other way: swap the channels of the baked left-to-right pass
      const sp = this.ctx.createChannelSplitter(2), mg = this.ctx.createChannelMerger(2);
      g.connect(sp); sp.connect(mg, 0, 1); sp.connect(mg, 1, 0); mg.connect(p);
    } else g.connect(p);
    // outdoor sounds heard from inside go through the muffling filter
    const outdoorSound = name === 'gull' || name === 'foghorn';
    p.connect(outdoorSound ? this.outBus : this.inBus);
    s.start(when);
  }

  /** Loops currently audible (for the lab). */
  activeLoops(): { name: AmbLoop; gain: number }[] {
    return [...this.live].filter(([, l]) => l.srcs.length).map(([name, l]) => ({ name, gain: l.target }));
  }
}

// ───────────────────────────────────────────────────────────────────────────
// Weather (deterministic per day)
// ───────────────────────────────────────────────────────────────────────────

function dayRoll(seed: number, day: number) {
  const r = mulberry32((seed * 7919 + day * 104729 + 17) >>> 0);
  return { rainy: r() < 0.3, start: 180 + r() * 1080, len: 120 + r() * 300, amp: 0.5 + r() * 0.5, fog: r() < 0.35 };
}

/** Rain 0..1 and fog for a game day / minute, deterministic from the save seed. Fog runs 20:00 to 08:00. */
export function weatherAt(seed: number, day: number, minute: number): { rain: number; fog: boolean } {
  const d = dayRoll(seed, day);
  let rain = 0;
  if (d.rainy && minute >= d.start && minute < d.start + d.len) {
    const x = (minute - d.start) / d.len;
    rain = Math.min(1, Math.min(x, 1 - x) * 8) * d.amp;
  }
  const fog = minute >= 1200 ? d.fog : minute < 480 ? dayRoll(seed, day - 1).fog : false;
  return { rain, fog };
}
