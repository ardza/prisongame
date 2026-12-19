/**
 * Greywater in-world sound recipes (footsteps, doors, fights, alarms, yard, riot, story beats).
 *
 * Everything is synthesised with the Web Audio API: seeded noise buffers, oscillators, filters and
 * envelopes. Nothing is downloaded. The runtime (src/audio/world.ts) adds position, distance,
 * occlusion, voice limits and variation; this file only knows how a sound is built.
 *
 * Rules: no imports, no DOM, no game state, so the calibration script can bundle it on its own
 * (scripts/world-calibrate.mjs renders every recipe offline, levels it and writes WAVs).
 *
 * Levels: WORLD_TRIMS (written by the calibration script) brings every recipe to its TARGET peak at
 * distance 0. One-shot events sit at about -9 dBFS like the UI sounds; frequent sounds (steps, tool
 * ticks, dribbles) 10-15 dB under that; loops are measured by peak over two seconds.
 */

type Ctx = BaseAudioContext;

export type Cat = 'step' | 'tick' | 'event' | 'big' | 'alarm' | 'story' | 'body';

export interface WorldDef {
  /** target peak in dBFS for the calibrated recipe at distance 0 */
  peak: number;
  cat: Cat;
  /** beyond this distance (px) the sound is not played at all */
  maxDist: number;
  /** minimum seconds between two plays of this sound (whole world) */
  gap: number;
  /** 0..3: higher steals voices from lower when the voice cap is hit */
  prio: number;
  /** most voices of this sound at once */
  max: number;
  /** a sustained loop (world.loop) instead of a one-shot */
  loop?: boolean;
  label: string;
}

function mulberry32(seed: number) {
  let s = seed >>> 0;
  return () => {
    let t = (s += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Bufs { white: AudioBuffer; brown: AudioBuffer; crackle: AudioBuffer; room: AudioBuffer }
const cache = new WeakMap<Ctx, Bufs>();

/** Seeded noise beds (2 s, loop-safe) and a concrete-room impulse response, cached per context. */
export function bufs(ctx: Ctx): Bufs {
  let b = cache.get(ctx);
  if (b) return b;
  const sr = ctx.sampleRate, L = sr * 2, rnd = mulberry32(0x9e11);
  const white = ctx.createBuffer(1, L, sr), brown = ctx.createBuffer(1, L, sr), crackle = ctx.createBuffer(1, L, sr);
  const wd = white.getChannelData(0), bd = brown.getChannelData(0), cd = crackle.getChannelData(0);
  let br = 0, bpk = 0, burst = 0;
  for (let i = 0; i < L; i++) {
    const w = rnd() * 2 - 1;
    wd[i] = w;
    br = (br + 0.02 * w) * 0.996; bd[i] = br; bpk = Math.max(bpk, Math.abs(br));
    if (rnd() < 0.004) burst = (rnd() < 0.5 ? -1 : 1) * Math.pow(rnd(), 2.2);
    cd[i] = burst * (0.5 + 0.5 * w); burst *= 0.8;
  }
  let cpk = 0;
  for (let i = 0; i < L; i++) cpk = Math.max(cpk, Math.abs(cd[i]));
  for (let i = 0; i < L; i++) { bd[i] /= bpk; cd[i] /= cpk; }
  // the loop seam is faded so looping beds never click
  const F = 512;
  for (const d of [wd, bd, cd]) for (let i = 0; i < F; i++) { const k = i / F; d[i] *= k; d[L - 1 - i] *= k; }
  // concrete room: early reflections and a dark tail (the block, the hall, the canteen)
  const RL = Math.floor(sr * 0.9);
  const room = ctx.createBuffer(2, RL, sr);
  for (let ch = 0; ch < 2; ch++) {
    const d = room.getChannelData(ch);
    let lp = 0, e = 0;
    for (let i = 0; i < RL; i++) {
      const t = i / sr;
      lp += (rnd() * 2 - 1 - lp) * (0.32 - 0.24 * Math.min(1, t / 0.6));
      d[i] = lp * Math.exp(-t * 6.2) * Math.min(1, t / 0.005);
    }
    const refl = [0.013, 0.021, 0.033, 0.047, 0.061, 0.083];
    refl.forEach((r, k) => { const i = Math.floor((r + ch * 0.0021 * (k + 1)) * sr); if (i < RL) d[i] += (0.45 / (k + 1)) * (k % 2 ? -1 : 1); });
    for (let i = 0; i < RL; i++) e += d[i] * d[i];
    const n = 1 / Math.sqrt(e);
    for (let i = 0; i < RL; i++) d[i] *= n;
  }
  b = { white, brown, crackle, room };
  cache.set(ctx, b);
  return b;
}

function env(p: AudioParam, t: number, g: number, a: number, d: number): number {
  a = Math.max(0.001, a); d = Math.max(0.006, d);
  p.setValueAtTime(0, t);
  p.linearRampToValueAtTime(g, t + a);
  p.exponentialRampToValueAtTime(Math.max(1e-5, g * 1e-3), t + a + d);
  p.linearRampToValueAtTime(0, t + a + d + 0.005);
  return t + a + d + 0.008;
}
function envHold(p: AudioParam, t: number, g: number, a: number, dur: number, r: number): number {
  a = Math.max(0.002, a); r = Math.max(0.02, Math.min(r, dur - a));
  p.setValueAtTime(0, t);
  p.linearRampToValueAtTime(g, t + a);
  p.setValueAtTime(g, t + dur - r);
  p.exponentialRampToValueAtTime(Math.max(1e-5, g * 1e-3), t + dur);
  p.linearRampToValueAtTime(0, t + dur + 0.006);
  return t + dur + 0.01;
}

type Src = 'white' | 'brown' | 'crackle';
interface NoiseO { at?: number; dur: number; f: number; f2?: number; q?: number; type?: BiquadFilterType; g: number; a?: number; hold?: boolean; r?: number; src?: Src; am?: number; amDepth?: number; pan?: number; rate?: number }
interface ToneO { at?: number; f: number; f2?: number; glide?: number; dur: number; wave?: OscillatorType; g: number; a?: number; hold?: boolean; r?: number; lp?: number; vib?: number; vibDepth?: number; am?: number; pan?: number }

export interface WKit {
  ctx: Ctx; t: number; rnd: () => number; r: (a: number, b: number) => number;
  /** pitch multiplier for this play (variation) */
  p: number;
  /** intensity 0..1.5 (running steps, hard hits) */
  i: number;
  end: number;
  noise(o: NoiseO): void;
  tone(o: ToneO): void;
  metal(o: { at?: number; f: number; ratios?: number[]; dur: number; g: number; pan?: number }): void;
  thunk(o: { at?: number; f: number; f2: number; dur: number; g: number; pan?: number }): void;
  click(o: { at?: number; f: number; q?: number; g: number; dur?: number; pan?: number }): void;
  /** abstract non-verbal voice: a buzzy source through two formant bands (grunts, no words) */
  voice(o: { at?: number; f0: number; f1: number; f2: number; dur: number; g: number; drop?: number; breath?: number }): void;
}

function makeKit(ctx: Ctx, out: AudioNode, t0: number, seed: number, pitch: number, inten: number): WKit {
  const rnd = mulberry32(seed);
  const B = bufs(ctx);
  const k: WKit = {
    ctx, t: t0, rnd, p: pitch, i: inten, end: t0,
    r: (a, b) => a + rnd() * (b - a),
    noise(o) {
      const t = t0 + (o.at ?? 0), P = k.p;
      const src = ctx.createBufferSource();
      src.buffer = B[o.src ?? 'white'];
      src.loop = true;
      if (o.rate) src.playbackRate.value = o.rate;
      const f = ctx.createBiquadFilter();
      f.type = o.type ?? 'bandpass'; f.Q.value = o.q ?? 1;
      f.frequency.setValueAtTime(Math.min(20000, o.f * P), t);
      const a = o.a ?? 0.002;
      if (o.f2) f.frequency.exponentialRampToValueAtTime(Math.min(20000, o.f2 * P), t + a + o.dur);
      const g = ctx.createGain();
      const end = o.hold ? envHold(g.gain, t, o.g, a, o.dur, o.r ?? o.dur * 0.4) : env(g.gain, t, o.g, a, o.dur);
      src.connect(f);
      let last: AudioNode = f;
      if (o.am) {
        const amG = ctx.createGain(); const dep = o.amDepth ?? 0.5;
        amG.gain.value = 1 - dep;
        const lfo = ctx.createOscillator(); lfo.frequency.value = o.am;
        const dg = ctx.createGain(); dg.gain.value = dep;
        lfo.connect(dg); dg.connect(amG.gain); lfo.start(t); lfo.stop(end);
        f.connect(amG); last = amG;
      }
      last.connect(g);
      let node: AudioNode = g;
      if (o.pan) { const pn = ctx.createStereoPanner(); pn.pan.value = o.pan; g.connect(pn); node = pn; }
      node.connect(out);
      src.start(t, rnd() * 1.8); src.stop(end);
      k.end = Math.max(k.end, end);
    },
    tone(o) {
      const t = t0 + (o.at ?? 0), P = k.p;
      const osc = ctx.createOscillator();
      osc.type = o.wave ?? 'sine';
      osc.frequency.setValueAtTime(o.f * P, t);
      const a = o.a ?? 0.003;
      if (o.f2) osc.frequency.exponentialRampToValueAtTime(o.f2 * P, t + (o.glide ?? a + o.dur));
      const g = ctx.createGain();
      const end = o.hold ? envHold(g.gain, t, o.g, a, o.dur, o.r ?? o.dur * 0.4) : env(g.gain, t, o.g, a, o.dur);
      if (o.vib) {
        const lfo = ctx.createOscillator(); lfo.frequency.value = o.vib;
        const d = ctx.createGain(); d.gain.value = (o.vibDepth ?? o.f * 0.02) * P;
        lfo.connect(d); d.connect(osc.frequency); lfo.start(t); lfo.stop(end);
      }
      let last: AudioNode = osc;
      if (o.lp) { const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = Math.min(20000, o.lp * P); f.Q.value = 0.6; osc.connect(f); last = f; }
      if (o.am) {
        const amG = ctx.createGain(); amG.gain.value = 0.5;
        const lfo = ctx.createOscillator(); lfo.type = 'square'; lfo.frequency.value = o.am;
        const dg = ctx.createGain(); dg.gain.value = 0.5;
        lfo.connect(dg); dg.connect(amG.gain); lfo.start(t); lfo.stop(end);
        last.connect(amG); last = amG;
      }
      last.connect(g);
      let node: AudioNode = g;
      if (o.pan) { const pn = ctx.createStereoPanner(); pn.pan.value = o.pan; g.connect(pn); node = pn; }
      node.connect(out);
      osc.start(t); osc.stop(end);
      k.end = Math.max(k.end, end);
    },
    metal(o) {
      const t = t0 + (o.at ?? 0);
      const ratios = o.ratios ?? [1, 2.76, 5.4, 8.93];
      const bus = ctx.createGain(); bus.gain.value = o.g;
      let node: AudioNode = bus;
      if (o.pan) { const pn = ctx.createStereoPanner(); pn.pan.value = o.pan; bus.connect(pn); node = pn; }
      node.connect(out);
      ratios.forEach((r, i) => {
        const fr = o.f * r * k.p * (1 + (rnd() - 0.5) * 0.006);
        if (fr > ctx.sampleRate * 0.45) return;
        const osc = ctx.createOscillator(); osc.frequency.value = fr;
        const g = ctx.createGain();
        const end = env(g.gain, t, 1 / (1 + i * 0.7), 0.001, o.dur / (1 + i * 0.5));
        osc.connect(g); g.connect(bus); osc.start(t); osc.stop(end);
        k.end = Math.max(k.end, end);
      });
    },
    thunk(o) {
      const t = t0 + (o.at ?? 0);
      const osc = ctx.createOscillator();
      osc.frequency.setValueAtTime(o.f * k.p, t);
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, o.f2 * k.p), t + o.dur * 0.7);
      const g = ctx.createGain();
      const end = env(g.gain, t, o.g, 0.002, o.dur);
      osc.connect(g);
      let node: AudioNode = g;
      if (o.pan) { const pn = ctx.createStereoPanner(); pn.pan.value = o.pan; g.connect(pn); node = pn; }
      node.connect(out);
      osc.start(t); osc.stop(end);
      k.end = Math.max(k.end, end);
    },
    click(o) { k.noise({ at: o.at, dur: o.dur ?? 0.008, f: o.f, q: o.q ?? 2, g: o.g, a: 0.0006, pan: o.pan }); },
    voice(o) {
      const t = t0 + (o.at ?? 0), P = k.p;
      const osc = ctx.createOscillator(); osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(o.f0 * P, t);
      osc.frequency.exponentialRampToValueAtTime(o.f0 * P * (o.drop ?? 0.75), t + o.dur);
      const mix = ctx.createGain(); mix.gain.value = 1;
      osc.connect(mix);
      const ns = ctx.createBufferSource(); ns.buffer = B.white; ns.loop = true;
      const ng = ctx.createGain(); ng.gain.value = o.breath ?? 0.35;
      ns.connect(ng); ng.connect(mix);
      const g = ctx.createGain();
      const end = env(g.gain, t, o.g, 0.012, o.dur);
      for (const [fr, q, lvl] of [[o.f1, 5, 1], [o.f2, 7, 0.5]] as const) {
        const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = fr * P; f.Q.value = q;
        const lg = ctx.createGain(); lg.gain.value = lvl;
        mix.connect(f); f.connect(lg); lg.connect(g);
      }
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2400;
      g.connect(lp); lp.connect(out);
      osc.start(t); osc.stop(end); ns.start(t, rnd()); ns.stop(end);
      k.end = Math.max(k.end, end);
    },
  };
  return k;
}

type Recipe = (k: WKit) => void;

// ───────────────────────── recipes ─────────────────────────
const R: Record<string, Recipe> = {
  // ── movement ──
  'step.concrete': (k) => {
    k.click({ f: k.r(1600, 2200), q: 1.2, g: 0.9 * k.i, dur: 0.012 });
    k.thunk({ f: k.r(130, 160), f2: 70, dur: 0.05, g: 0.55 });
    k.noise({ at: 0.012, dur: 0.045, f: 3200, type: 'highpass', g: 0.12 * k.i });
  },
  'step.metal': (k) => {
    k.click({ f: 2600, g: 0.8 * k.i });
    k.thunk({ f: 180, f2: 90, dur: 0.05, g: 0.4 });
    k.metal({ f: k.r(380, 460), ratios: [1, 2.31, 3.93, 5.12], dur: 0.16, g: 0.32 * k.i });
  },
  'step.soft': (k) => {
    k.noise({ dur: 0.08, f: 900, f2: 380, type: 'lowpass', q: 0.7, g: 0.9, a: 0.008 });
    k.noise({ at: 0.006, dur: 0.05, f: k.r(2600, 3600), q: 0.9, g: 0.28 * k.i, am: 90, amDepth: 0.7 });
  },
  'step.wood': (k) => {
    k.thunk({ f: k.r(170, 200), f2: 105, dur: 0.07, g: 0.7 });
    k.noise({ dur: 0.04, f: 900, q: 1.4, g: 0.5 * k.i });
  },
  'step.boot': (k) => {
    k.thunk({ f: k.r(100, 120), f2: 52, dur: 0.09, g: 1 });
    k.noise({ dur: 0.045, f: 1200, q: 1.1, g: 0.75 * k.i });
    k.click({ at: 0.004, f: 2400, g: 0.5 * k.i });
    k.noise({ at: 0.02, dur: 0.05, f: 2800, type: 'highpass', g: 0.12 });
  },
  keys: (k) => {
    const n = 4 + Math.floor(k.r(0, 3));
    for (let j = 0; j < n; j++) k.metal({ at: k.r(0, 0.16), f: k.r(2400, 4200), ratios: [1, 1.63, 2.41], dur: k.r(0.06, 0.14), g: k.r(0.18, 0.35) });
  },
  // ── doors & locks ──
  'cell.slide': (k) => {
    k.click({ f: 1800, g: 0.6 });
    k.noise({ dur: 0.5, f: 320, q: 1.6, g: 0.5, a: 0.04, hold: true, r: 0.12, am: 19, amDepth: 0.6, src: 'brown', rate: 1.6 });
    k.noise({ dur: 0.5, f: 1400, q: 3, g: 0.12, a: 0.04, hold: true, r: 0.1, am: 31 });
    k.thunk({ at: 0.52, f: 90, f2: 45, dur: 0.22, g: 0.9 });
    k.metal({ at: 0.52, f: 182, ratios: [1, 2.76, 4.13, 6.2], dur: 0.8, g: 0.6 });
    k.click({ at: 0.52, f: 2400, g: 0.8 });
  },
  'cell.clang': (k) => {
    k.thunk({ f: 82, f2: 40, dur: 0.22, g: 1 });
    k.metal({ f: k.r(150, 175), ratios: [1, 2.76, 4.1, 6.2], dur: 0.95, g: 0.75 });
    k.click({ f: 2600, g: 0.9 });
    k.noise({ dur: 0.28, f: 620, q: 2, g: 0.35, am: 28, amDepth: 0.8 });
  },
  'cell.slam': (k) => {
    k.thunk({ f: 74, f2: 36, dur: 0.3, g: 1 });
    k.metal({ f: k.r(130, 165), ratios: [1, 2.71, 4.3, 6.6], dur: 1.2, g: 0.8 });
    k.click({ f: 2200, g: 1 });
    k.noise({ dur: 0.35, f: 500, q: 1.5, g: 0.45, am: 24, amDepth: 0.8 });
  },
  'cell.unlock': (k) => {
    k.thunk({ f: 150, f2: 70, dur: 0.06, g: 0.8 });
    k.click({ f: 1900, g: 0.9 });
    k.metal({ at: 0.01, f: 880, ratios: [1, 2.2, 3.4], dur: 0.12, g: 0.22 });
  },
  'door.open': (k) => {
    k.click({ f: 2200, g: 0.8 }); k.metal({ f: 1350, ratios: [1, 2.1], dur: 0.06, g: 0.25 });
    k.tone({ at: 0.04, f: 210, f2: 250, dur: 0.38, wave: 'sawtooth', lp: 1100, g: 0.09, hold: true, r: 0.15, vib: 7, vibDepth: 6 });
    k.noise({ at: 0.03, dur: 0.32, f: 480, type: 'lowpass', g: 0.25, a: 0.08 });
  },
  'door.close': (k) => {
    k.noise({ dur: 0.08, f: 400, type: 'lowpass', g: 0.25, a: 0.05 });
    k.thunk({ at: 0.07, f: 72, f2: 36, dur: 0.26, g: 1 });
    k.click({ at: 0.075, f: 2000, g: 0.7 });
    k.metal({ at: 0.075, f: 240, ratios: [1, 2.3, 3.7], dur: 0.35, g: 0.18 });
  },
  'gate.buzz': (k) => {
    k.tone({ f: 118, dur: 0.48, wave: 'square', lp: 1700, g: 0.22, hold: true, r: 0.04 });
    k.tone({ f: 236.5, dur: 0.48, wave: 'sawtooth', lp: 2600, g: 0.1, hold: true, r: 0.04, am: 59 });
    k.thunk({ at: 0.5, f: 120, f2: 55, dur: 0.12, g: 1 });
    k.click({ at: 0.5, f: 2100, g: 0.9 });
    k.metal({ at: 0.51, f: 330, ratios: [1, 2.4, 3.9], dur: 0.5, g: 0.3 });
  },
  'gate.open': (k) => {
    k.click({ f: 2000, g: 0.6 });
    k.tone({ at: 0.03, f: 290, f2: 360, dur: 0.55, wave: 'sawtooth', lp: 1500, g: 0.1, hold: true, r: 0.2, vib: 9, vibDepth: 9 });
    for (let j = 0; j < 3; j++) k.metal({ at: 0.1 + j * 0.13, f: k.r(560, 700), ratios: [1, 1.9, 3.1], dur: 0.12, g: 0.18 });
  },
  'gate.close': (k) => {
    k.thunk({ f: 110, f2: 50, dur: 0.18, g: 0.9 });
    k.metal({ f: k.r(280, 330), ratios: [1, 2.4, 3.9, 5.6], dur: 0.7, g: 0.6 });
    k.click({ f: 2400, g: 0.8 });
  },
  'door.rattle': (k) => {
    for (let j = 0; j < 4; j++) {
      const at = j * 0.075 + k.r(0, 0.015);
      k.thunk({ at, f: 125, f2: 70, dur: 0.06, g: 0.7 - j * 0.1 });
      k.metal({ at, f: k.r(190, 230), ratios: [1, 2.6, 4.4], dur: 0.16, g: 0.35 });
      k.click({ at, f: 2400, g: 0.5 });
    }
    k.noise({ dur: 0.32, f: 900, q: 2, g: 0.2, am: 26, amDepth: 0.9 });
  },
  locker: (k) => {
    k.click({ f: 2600, g: 0.6 });
    k.metal({ at: 0.03, f: k.r(240, 280), ratios: [1, 1.52, 2.31, 3.44], dur: 0.38, g: 0.55 });
    k.thunk({ at: 0.03, f: 160, f2: 80, dur: 0.08, g: 0.7 });
  },
  desk: (k) => {
    k.noise({ dur: 0.24, f: 520, q: 2, g: 0.45, a: 0.03, hold: true, r: 0.06, am: 38, amDepth: 0.6 });
    k.thunk({ at: 0.25, f: 170, f2: 90, dur: 0.07, g: 0.8 });
    k.click({ at: 0.25, f: 1800, g: 0.4 });
  },
  'safe.dial': (k) => {
    for (let j = 0; j < 7; j++) { const at = j * 0.085 + k.r(0, 0.02); k.click({ at, f: 3400, q: 6, g: 0.55 }); k.metal({ at, f: 2300, ratios: [1, 2.6], dur: 0.03, g: 0.08 }); }
  },
  'safe.open': (k) => {
    k.click({ f: 3000, q: 5, g: 0.6 });
    k.thunk({ at: 0.12, f: 95, f2: 48, dur: 0.18, g: 1 });
    k.metal({ at: 0.12, f: 470, ratios: [1, 2.2, 3.6], dur: 0.45, g: 0.35 });
    k.tone({ at: 0.3, f: 150, f2: 175, dur: 0.6, wave: 'sawtooth', lp: 900, g: 0.08, hold: true, r: 0.25, vib: 5, vibDepth: 4 });
  },
  lockpick: (k) => {
    for (let j = 0; j < 5; j++) { const at = k.r(0, 0.28); k.click({ at, f: k.r(4000, 5200), q: 8, g: 0.45 }); k.metal({ at, f: k.r(2800, 3400), ratios: [1, 1.7], dur: 0.025, g: 0.12 }); }
  },
  // ── interaction ──
  rummage: (k) => {
    const n = 4 + Math.floor(k.r(0, 3));
    for (let j = 0; j < n; j++) k.noise({ at: k.r(0, 0.32), dur: k.r(0.04, 0.09), f: k.r(900, 3400), q: 0.8, g: k.r(0.35, 0.9), a: 0.006 });
    k.thunk({ at: k.r(0, 0.25), f: 220, f2: 120, dur: 0.05, g: 0.4 });
    if (k.rnd() < 0.5) k.metal({ at: k.r(0.05, 0.3), f: k.r(900, 1600), ratios: [1, 2.3], dur: 0.08, g: 0.15 });
  },
  eat: (k) => {
    k.noise({ dur: 0.1, f: 3100, q: 4, g: 0.35, hold: true, r: 0.05, a: 0.01 });
    k.metal({ f: 2800, ratios: [1, 2.4], dur: 0.04, g: 0.12 });
    k.noise({ at: 0.2, dur: 0.14, f: 700, type: 'lowpass', g: 0.55, am: 13, amDepth: 0.8, a: 0.01 });
  },
  drink: (k) => {
    k.tone({ f: 260, f2: 180, dur: 0.07, g: 0.7, lp: 800 }); k.noise({ dur: 0.06, f: 600, type: 'lowpass', g: 0.4 });
    k.tone({ at: 0.3, f: 240, f2: 170, dur: 0.07, g: 0.6, lp: 800 }); k.noise({ at: 0.3, dur: 0.06, f: 600, type: 'lowpass', g: 0.35 });
  },
  smoke: (k) => {
    k.click({ f: 3000, g: 0.7 }); k.noise({ dur: 0.05, f: 4200, q: 1.2, g: 0.4 });
    k.noise({ at: 0.07, dur: 0.22, f: 1200, q: 0.8, g: 0.25, a: 0.02 });
    k.noise({ at: 0.85, dur: 1.1, f: 900, f2: 480, q: 0.6, g: 0.3, a: 0.25, hold: true, r: 0.7 });
  },
  pills: (k) => {
    for (let j = 0; j < 7; j++) k.click({ at: k.r(0, 0.3), f: k.r(2000, 3600), q: 5, g: k.r(0.3, 0.6) });
    k.tone({ at: 0.36, f: 520, f2: 340, dur: 0.04, g: 0.25 });
  },
  page: (k) => {
    k.noise({ dur: 0.18, f: 2600, f2: 1200, q: 0.7, g: 0.6, a: 0.025 });
    k.noise({ at: 0.14, dur: 0.05, f: 5000, type: 'highpass', g: 0.25 });
  },
  'bench.hammer': (k) => {
    k.thunk({ f: k.r(170, 200), f2: 90, dur: 0.07, g: 0.8 });
    k.metal({ f: k.r(850, 980), ratios: [1, 2.21, 3.73], dur: 0.2, g: 0.45 });
    k.click({ f: 3000, g: 0.7 });
  },
  'bench.file': (k) => { k.noise({ dur: 0.22, f: 3800, q: 3, g: 0.5, a: 0.03, hold: true, r: 0.06, am: 58, amDepth: 0.7 }); k.noise({ dur: 0.2, f: 900, q: 1, g: 0.15, a: 0.03 }); },
  'dig.chisel': (k) => {
    k.click({ f: 2500, g: 0.8 });
    k.metal({ f: k.r(1200, 1450), ratios: [1, 2.3, 3.6], dur: 0.09, g: 0.3 });
    k.thunk({ f: 230, f2: 120, dur: 0.05, g: 0.5 });
    k.noise({ dur: 0.12, f: 1600, q: 1, g: 0.5 });
    k.noise({ at: 0.06, dur: 0.18, f: 2200, type: 'lowpass', g: 0.25, am: 42, amDepth: 0.8 });
  },
  'dig.soft': (k) => { k.noise({ dur: 0.1, f: 800, type: 'lowpass', g: 0.8, a: 0.01 }); k.noise({ dur: 0.06, f: 1800, q: 1, g: 0.35 }); },
  'cutters.snip': (k) => {
    k.noise({ dur: 0.02, f: 3200, type: 'highpass', g: 0.6 });
    k.metal({ f: k.r(2900, 3300), ratios: [1, 1.8, 2.9], dur: 0.14, g: 0.4 });
    k.click({ f: 2200, g: 0.9 });
    k.metal({ at: 0.005, f: 610, ratios: [1, 2.01, 3.02], dur: 0.35, g: 0.18 });
  },
  'fence.twang': (k) => {
    k.click({ f: 2400, g: 1 });
    k.tone({ f: 182, f2: 172, dur: 1.2, wave: 'triangle', lp: 2400, g: 0.45, vib: 6, vibDepth: 2 });
    k.metal({ f: 520, ratios: [1, 2.01, 3.02, 4.05], dur: 1.1, g: 0.35 });
    k.noise({ dur: 0.3, f: 2800, q: 2, g: 0.25, am: 22, amDepth: 0.9 });
  },
  'fence.rattle': (k) => {
    k.noise({ dur: 0.5, f: 2800, q: 2, g: 0.6, am: 22, amDepth: 0.9, a: 0.005 });
    for (let j = 0; j < 3; j++) k.metal({ at: j * 0.1, f: k.r(1500, 1900), ratios: [1, 1.41, 2.2], dur: 0.25, g: 0.2 });
    k.thunk({ f: 140, f2: 80, dur: 0.08, g: 0.4 });
  },
  cash: (k) => {
    for (let j = 0; j < 3; j++) k.noise({ at: j * 0.06 + k.r(0, 0.02), dur: k.r(0.05, 0.08), f: k.r(3200, 4800), q: 0.6, g: 0.6, a: 0.004 });
    k.noise({ at: 0.2, dur: 0.04, f: 2000, q: 1, g: 0.8 });
  },
  flush: (k) => {
    k.click({ f: 1500, g: 0.6 }); k.thunk({ f: 160, f2: 90, dur: 0.06, g: 0.5 });
    k.noise({ at: 0.08, dur: 1.5, f: 650, f2: 280, q: 0.8, g: 0.6, a: 0.12, hold: true, r: 0.8 });
    for (let j = 0; j < 6; j++) k.tone({ at: 0.4 + j * 0.16 + k.r(0, 0.05), f: k.r(260, 520), f2: k.r(500, 900), dur: 0.06, g: 0.12 });
  },
  phone: (k) => {
    k.thunk({ f: 210, f2: 120, dur: 0.05, g: 0.8 }); k.click({ f: 2400, g: 0.6 });
    k.tone({ at: 0.18, f: 425, dur: 0.6, g: 0.12, lp: 1800, hold: true, r: 0.05 });
  },
  cloth: (k) => { k.noise({ dur: 0.3, f: 1500, q: 0.5, g: 0.5, a: 0.05, am: 9, amDepth: 0.6 }); },
  fold: (k) => { k.noise({ dur: 0.05, f: 1300, q: 0.8, g: 0.9, a: 0.004 }); k.noise({ at: 0.04, dur: 0.22, f: 1700, q: 0.5, g: 0.3, a: 0.04, am: 11 }); },
  stir: (k) => { k.metal({ f: k.r(1000, 1200), ratios: [1, 2.4, 3.9], dur: 0.12, g: 0.3 }); k.noise({ dur: 0.18, f: 900, type: 'lowpass', g: 0.5, am: 8, amDepth: 0.7, a: 0.03 }); },
  weights: (k) => {
    k.thunk({ f: 105, f2: 50, dur: 0.12, g: 0.9 });
    k.metal({ f: k.r(320, 360), ratios: [1, 2.76, 5.4], dur: 0.5, g: 0.8 });
    k.metal({ at: 0.04, f: k.r(360, 390), ratios: [1, 2.6, 4.9], dur: 0.35, g: 0.45 });
    k.click({ f: 2800, g: 0.6 });
  },
  grapple: (k) => {
    k.noise({ dur: 0.35, f: 400, f2: 1600, q: 1.3, g: 0.6, a: 0.12 });
    k.metal({ at: 0.55, f: 700, ratios: [1, 2.5, 4.1], dur: 0.5, g: 0.8 });
    k.thunk({ at: 0.55, f: 160, f2: 80, dur: 0.1, g: 0.6 });
    k.noise({ at: 0.6, dur: 0.3, f: 2200, q: 1.5, g: 0.2, am: 30 });
  },
  // ── combat ──
  swing: (k) => { k.noise({ dur: 0.13, f: 600, f2: 1900, q: 1.4, g: 0.7 * k.i, a: 0.045 }); },
  'hit.body': (k) => {
    k.thunk({ f: k.r(88, 104), f2: 52, dur: 0.11, g: 1 });
    k.noise({ dur: 0.07, f: 1100, type: 'lowpass', g: 0.75 });
    k.noise({ dur: 0.03, f: 2500, q: 0.9, g: 0.25 });
  },
  'hit.face': (k) => {
    k.thunk({ f: k.r(130, 150), f2: 80, dur: 0.06, g: 0.8 });
    k.noise({ dur: 0.045, f: 1800, q: 1, g: 0.95 });
    k.click({ f: 3100, g: 0.6 });
  },
  'block.shield': (k) => {
    k.thunk({ f: 120, f2: 68, dur: 0.12, g: 0.9 });
    k.noise({ dur: 0.12, f: 900, q: 2, g: 0.6 });
    k.tone({ f: 510, f2: 470, dur: 0.16, g: 0.12, lp: 1400 });
    k.click({ f: 2600, g: 0.6 });
  },
  'ko.thud': (k) => {
    k.thunk({ f: 72, f2: 34, dur: 0.38, g: 1 });
    k.noise({ dur: 0.3, f: 320, type: 'lowpass', g: 0.6, src: 'brown' });
    k.thunk({ at: 0.13, f: 110, f2: 60, dur: 0.1, g: 0.45 });
    k.noise({ at: 0.13, dur: 0.12, f: 1500, q: 0.7, g: 0.15 });
  },
  baton: (k) => {
    k.noise({ dur: 0.07, f: 700, f2: 2000, q: 1.4, g: 0.35, a: 0.05 });
    k.thunk({ at: 0.07, f: 165, f2: 90, dur: 0.07, g: 0.9 });
    k.noise({ at: 0.07, dur: 0.05, f: 2200, q: 2, g: 1 });
    k.click({ at: 0.07, f: 3600, g: 0.6 });
  },
  stab: (k) => {
    for (const at of [0, 0.19, 0.36]) { k.thunk({ at, f: 86, f2: 50, dur: 0.08, g: 0.9 }); k.noise({ at, dur: 0.06, f: 500, type: 'lowpass', g: 0.5 }); k.noise({ at, dur: 0.025, f: 1400, q: 1, g: 0.2 }); }
  },
  grunt: (k) => {
    const f0 = k.r(95, 150);
    k.voice({ f0, f1: k.r(480, 640), f2: k.r(1050, 1300), dur: k.r(0.1, 0.16), g: 0.9, drop: 0.78, breath: 0.45 });
  },
  // ── alarms & guards ──
  noticed: (k) => {
    k.tone({ f: 523, dur: 0.22, wave: 'triangle', lp: 2200, g: 0.45 });
    k.tone({ at: 0.09, f: 784, dur: 0.32, wave: 'triangle', lp: 2200, g: 0.35 });
    k.metal({ f: 1568, ratios: [1, 2.4], dur: 0.15, g: 0.06 });
  },
  klaxon: (k) => {
    k.tone({ f: 352, dur: 0.85, wave: 'sawtooth', lp: 1500, g: 0.32, hold: true, a: 0.03, r: 0.12 });
    k.tone({ f: 371, dur: 0.85, wave: 'sawtooth', lp: 1500, g: 0.26, hold: true, a: 0.03, r: 0.12 });
    k.tone({ f: 176, dur: 0.85, wave: 'square', lp: 900, g: 0.12, hold: true, a: 0.03, r: 0.12 });
  },
  siren: (k) => {
    k.tone({ f: 480, f2: 900, glide: 1.4, dur: 2.6, wave: 'sawtooth', lp: 2000, g: 0.22, hold: true, a: 0.2, r: 1.1 });
    k.tone({ f: 482, f2: 905, glide: 1.4, dur: 2.6, wave: 'triangle', g: 0.3, hold: true, a: 0.2, r: 1.1 });
  },
  whistle: (k) => {
    k.tone({ f: 2850, dur: 0.42, g: 0.5, hold: true, a: 0.015, r: 0.08, vib: 27, vibDepth: 150 });
    k.noise({ dur: 0.42, f: 2850, q: 5, g: 0.12, hold: true, a: 0.015, r: 0.08 });
  },
  'count.whistle': (k) => {
    for (const [at, d] of [[0, 0.55], [0.72, 0.9]]) { k.tone({ at, f: 2780, dur: d, g: 0.5, hold: true, a: 0.02, r: 0.1, vib: 25, vibDepth: 140 }); k.noise({ at, dur: d, f: 2780, q: 5, g: 0.12, hold: true, a: 0.02, r: 0.1 }); }
  },
  radio: (k) => {
    k.noise({ dur: 0.07, f: 1800, type: 'highpass', g: 0.6 }); k.tone({ f: 1050, dur: 0.04, wave: 'square', lp: 3000, g: 0.12 });
    const n = 5 + Math.floor(k.r(0, 4));
    let at = 0.1;
    for (let j = 0; j < n; j++) { const d = k.r(0.05, 0.14); k.noise({ at, dur: d, f: k.r(1100, 2200), q: 3, g: k.r(0.25, 0.5), a: 0.01, am: k.r(18, 40), amDepth: 0.8 }); at += d + k.r(0.01, 0.06); }
    k.noise({ at, dur: 0.12, f: 2500, type: 'highpass', g: 0.45 });
  },
  'gas.throw': (k) => {
    k.noise({ dur: 0.3, f: 500, f2: 1400, q: 1.2, g: 0.5, a: 0.1 });
    k.metal({ at: 0.6, f: 1750, ratios: [1, 2.4, 3.8], dur: 0.2, g: 0.5 });
    k.metal({ at: 0.75, f: 1900, ratios: [1, 2.4, 3.8], dur: 0.15, g: 0.3 });
    k.thunk({ at: 0.6, f: 240, f2: 130, dur: 0.05, g: 0.4 });
  },
  'gas.pop': (k) => {
    k.thunk({ f: 210, f2: 95, dur: 0.08, g: 0.9 }); k.click({ f: 2000, g: 0.8 });
    k.noise({ at: 0.02, dur: 2.6, f: 3200, type: 'highpass', g: 0.55, a: 0.04, hold: true, r: 1.6 });
    k.noise({ at: 0.02, dur: 2.4, f: 1200, q: 0.8, g: 0.2, a: 0.1, hold: true, r: 1.5 });
  },
  'shield.wall': (k) => {
    for (const off of [0, 0.018, 0.034]) { k.thunk({ at: off, f: k.r(86, 96), f2: 45, dur: 0.16, g: 0.7 }); k.noise({ at: off, dur: 0.1, f: 700, q: 1.5, g: 0.45 }); }
    k.click({ f: 2400, g: 0.4 });
  },
  zip: (k) => { for (let j = 0; j < 12; j++) k.click({ at: j * 0.022 * (1 - j * 0.03), f: 3000 + j * 60, q: 4, g: 0.5 }); },
  // ── schedule ──
  bell: (k) => {
    for (const [fr, g] of [[1250, 0.4], [2640, 0.18], [4100, 0.08]] as const) k.tone({ f: fr, dur: 1.6, g, hold: true, a: 0.01, r: 0.25, am: 22 });
    k.noise({ dur: 1.6, f: 3000, q: 3, g: 0.05, hold: true, r: 0.25, am: 22 });
  },
  buzzer: (k) => {
    k.tone({ f: 110, dur: 1.1, wave: 'square', lp: 1600, g: 0.3, hold: true, a: 0.01, r: 0.05 });
    k.tone({ f: 220.6, dur: 1.1, wave: 'sawtooth', lp: 2400, g: 0.12, hold: true, a: 0.01, r: 0.05, am: 55 });
  },
  'pa.chime': (k) => {
    const notes = [659, 523, 392];
    notes.forEach((f, j) => { k.tone({ at: j * 0.42, f, dur: 1.1, g: 0.45, lp: 3000 }); k.tone({ at: j * 0.42, f: f * 3, dur: 0.4, g: 0.08 }); k.tone({ at: j * 0.42, f: f * 2, dur: 0.7, wave: 'triangle', g: 0.1 }); });
    k.noise({ dur: 1.9, f: 2000, q: 0.4, g: 0.015, hold: true, a: 0.1, r: 0.5 }); // PA hiss
  },
  breaker: (k) => {
    k.thunk({ f: 62, f2: 30, dur: 0.5, g: 1 });
    k.metal({ f: 225, ratios: [1, 2.3, 3.1], dur: 0.6, g: 0.45 });
    k.click({ f: 1900, g: 1 });
    k.noise({ dur: 0.12, f: 2600, q: 1, g: 0.3 });
    k.tone({ at: 0.05, f: 120, f2: 38, glide: 1.9, dur: 2.0, wave: 'sawtooth', lp: 420, g: 0.14, hold: true, r: 1.2 });
    k.tone({ at: 0.05, f: 60, f2: 22, glide: 1.9, dur: 2.0, g: 0.18, hold: true, r: 1.2 });
  },
  'lights.on': (k) => {
    k.thunk({ f: 80, f2: 40, dur: 0.3, g: 0.9 }); k.click({ f: 1900, g: 0.9 });
    k.tone({ at: 0.05, f: 40, f2: 120, glide: 0.6, dur: 1.6, wave: 'sawtooth', lp: 420, g: 0.12, hold: true, a: 0.3, r: 0.8 });
    for (let j = 0; j < 4; j++) k.metal({ at: 0.15 + j * k.r(0.08, 0.2), f: k.r(2800, 3600), ratios: [1, 2.3], dur: 0.05, g: 0.12 });
  },
  // ── yard ──
  'ball.dribble': (k) => {
    k.thunk({ f: k.r(150, 170), f2: 105, dur: 0.06, g: 1 });
    k.noise({ dur: 0.035, f: 900, q: 1.5, g: 0.6 });
    k.tone({ f: 330, dur: 0.05, lp: 1200, g: 0.12 });
  },
  rim: (k) => {
    k.click({ f: 2600, g: 0.9 });
    k.thunk({ f: 210, f2: 120, dur: 0.06, g: 0.6 });
    k.metal({ f: k.r(400, 440), ratios: [1, 2.71, 5.2, 8.1], dur: 0.9, g: 0.9 });
    k.noise({ dur: 0.2, f: 3000, q: 2, g: 0.15, am: 30 }); // the chain net shivers
  },
  swish: (k) => { k.noise({ dur: 0.26, f: 2500, f2: 4200, q: 0.8, g: 0.8, a: 0.03 }); k.noise({ at: 0.03, dur: 0.16, f: 6000, type: 'highpass', g: 0.3 }); for (let j = 0; j < 4; j++) k.metal({ at: 0.02 + j * 0.04, f: k.r(3800, 5200), ratios: [1, 1.5], dur: 0.05, g: 0.06 }); },
  backboard: (k) => {
    k.thunk({ f: 150, f2: 78, dur: 0.13, g: 1 });
    k.noise({ dur: 0.18, f: 520, q: 2, g: 0.6 });
    k.metal({ f: 690, ratios: [1, 1.92], dur: 0.3, g: 0.18 });
  },
  'ball.release': (k) => { k.noise({ dur: 0.18, f: 700, f2: 1400, q: 1, g: 0.5, a: 0.06 }); },
  // ── riot ──
  'fire.whoosh': (k) => {
    k.noise({ dur: 0.75, f: 300, f2: 2200, type: 'lowpass', g: 0.9, a: 0.1, src: 'brown' });
    k.noise({ dur: 0.7, f: 1800, q: 0.7, g: 0.25, a: 0.12 });
    k.noise({ at: 0.15, dur: 0.6, f: 2500, type: 'highpass', g: 0.6, src: 'crackle' });
  },
  smash: (k) => {
    k.thunk({ f: 140, f2: 70, dur: 0.1, g: 0.9 });
    k.noise({ dur: 0.35, f: 2600, type: 'highpass', g: 0.8 });
    for (let j = 0; j < 9; j++) k.metal({ at: k.r(0, 0.32), f: k.r(2200, 6000), ratios: [1, 1.6, 2.3], dur: k.r(0.04, 0.18), g: k.r(0.1, 0.35) });
    k.noise({ at: 0.05, dur: 0.3, f: 900, q: 1, g: 0.3, am: 35 });
  },
  'crowd.surge': (k) => {
    // an abstract roar: dark noise through shifting vowel-ish bands, swelling and falling (no words)
    for (const [f, g] of [[480, 0.9], [1150, 0.55], [2400, 0.25]] as const) k.noise({ dur: 2.6, f: f * k.r(0.95, 1.05), f2: f * 1.18, q: 2.2, g, a: 0.55, hold: true, r: 1.3, am: k.r(4, 7), amDepth: 0.35 });
    k.noise({ dur: 2.6, f: 300, type: 'lowpass', g: 0.5, a: 0.6, hold: true, r: 1.3, src: 'brown' });
  },
  'gate.tear': (k) => {
    k.tone({ f: 190, f2: 118, dur: 0.75, wave: 'sawtooth', lp: 1600, g: 0.3, hold: true, a: 0.05, r: 0.3, vib: 11, vibDepth: 12 });
    k.metal({ at: 0.7, f: 140, ratios: [1, 2.2, 3.6, 5.1], dur: 1.6, g: 1 });
    k.thunk({ at: 0.7, f: 55, f2: 28, dur: 0.5, g: 1 });
    k.noise({ at: 0.7, dur: 0.4, f: 1800, q: 0.8, g: 0.4 });
  },
  applause: (k) => {
    for (let j = 0; j < 70; j++) { const at = k.r(0, 2.4) * k.r(0.3, 1); k.noise({ at, dur: 0.018, f: k.r(1200, 3200), q: 1.2, g: k.r(0.2, 0.6) * (1 - at / 3), a: 0.001 }); }
  },
  // ── body & status ──
  keister: (k) => {
    k.tone({ f: 720, f2: 1150, glide: 0.22, dur: 0.24, g: 0.35, vib: 14, vibDepth: 25 });
    k.tone({ at: 0.32, f: 1400, f2: 480, glide: 0.45, dur: 0.48, wave: 'triangle', g: 0.3, lp: 3000 });
    k.tone({ at: 0.86, f: 230, f2: 115, dur: 0.12, g: 0.55 });
  },
  glove: (k) => { k.noise({ dur: 0.03, f: 1800, q: 1, g: 1, a: 0.002 }); k.tone({ f: 420, f2: 250, dur: 0.05, g: 0.3 }); },
  heartbeat: (k) => {
    k.thunk({ f: 58, f2: 40, dur: 0.13, g: 1 }); k.noise({ dur: 0.08, f: 180, type: 'lowpass', g: 0.4, src: 'brown' });
    k.thunk({ at: 0.27, f: 62, f2: 44, dur: 0.1, g: 0.7 });
  },
  death: (k) => {
    k.thunk({ f: 52, f2: 26, dur: 1.0, g: 1 });
    k.noise({ dur: 0.9, f: 220, type: 'lowpass', g: 0.7, src: 'brown' });
    k.tone({ at: 0.05, f: 41, dur: 3.2, g: 0.35, hold: true, a: 0.2, r: 2.4 });
    k.tone({ at: 0.3, f: 3200, dur: 3.5, g: 0.012, hold: true, a: 0.5, r: 2.5 }); // faint ringing in the ears
  },
  breath: (k) => {
    k.noise({ dur: 1.3, f: 600, f2: 900, q: 0.6, g: 0.4, a: 0.6, hold: true, r: 0.5 });
    k.noise({ at: 1.4, dur: 2.2, f: 900, f2: 420, q: 0.6, g: 0.45, a: 0.2, hold: true, r: 1.8 });
  },
  spank: (k) => {
    k.noise({ dur: 0.05, f: 2300, q: 0.8, g: 1, a: 0.001 });
    k.thunk({ f: 185, f2: 120, dur: 0.06, g: 0.6 });
    k.click({ f: 3600, g: 0.6 });
    k.tone({ at: 0.08, f: 880, f2: 1320, glide: 0.1, dur: 0.12, g: 0.1, vib: 18, vibDepth: 30 }); // a tiny comic boing
  },
  // ── story ──
  'ferry.horn': (k) => {
    for (const [f, g] of [[110, 0.35], [110.8, 0.3], [165, 0.18], [220.5, 0.08]] as const) k.tone({ f, dur: 2.3, wave: 'sawtooth', lp: 800, g, hold: true, a: 0.18, r: 0.8 });
    k.noise({ dur: 2.3, f: 300, type: 'lowpass', g: 0.1, hold: true, a: 0.2, r: 0.8, src: 'brown' });
  },
  'ferry.engine': (k) => {
    k.tone({ f: 34, f2: 52, glide: 6, dur: 6.5, wave: 'sawtooth', lp: 260, g: 0.6, hold: true, a: 1.2, r: 3.5, am: 13 });
    k.noise({ dur: 6.5, f: 180, f2: 260, type: 'lowpass', g: 0.5, hold: true, a: 1.4, r: 3.5, src: 'brown', am: 13, amDepth: 0.4 });
  },
  'sting.low': (k) => {
    k.thunk({ f: 55, f2: 30, dur: 1.2, g: 1 });
    k.tone({ f: 55, dur: 2.4, wave: 'sawtooth', lp: 320, g: 0.25, hold: true, a: 0.01, r: 1.8 });
    k.metal({ f: 110, ratios: [1, 2.76, 4.2], dur: 2.5, g: 0.25 });
    k.noise({ dur: 1.5, f: 400, type: 'lowpass', g: 0.3, src: 'brown', a: 0.01 });
  },
  'sting.reveal': (k) => {
    k.tone({ f: 220, dur: 2.4, wave: 'triangle', lp: 1200, g: 0.35, hold: true, a: 0.6, r: 1.2 });
    k.tone({ f: 233, dur: 2.4, wave: 'triangle', lp: 1200, g: 0.3, hold: true, a: 0.7, r: 1.2 });
    k.tone({ f: 110, dur: 2.6, wave: 'sawtooth', lp: 400, g: 0.15, hold: true, a: 0.5, r: 1.4 });
    k.metal({ at: 0.6, f: 880, ratios: [1, 2.76], dur: 1.8, g: 0.12 });
  },
  'truck.door': (k) => {
    k.noise({ dur: 0.85, f: 520, q: 1.5, g: 0.5, a: 0.05, hold: true, r: 0.1, am: 30, amDepth: 0.7 });
    k.thunk({ at: 0.86, f: 75, f2: 38, dur: 0.3, g: 1 }); k.metal({ at: 0.86, f: 190, ratios: [1, 2.3, 3.8], dur: 0.6, g: 0.4 });
    for (const at of [1.45, 1.66]) { k.thunk({ at, f: 140, f2: 80, dur: 0.07, g: 0.7 }); k.metal({ at, f: 230, ratios: [1, 2.3, 3.8], dur: 0.35, g: 0.3 }); k.noise({ at, dur: 0.03, f: 1500, q: 1, g: 0.5 }); }
  },
  splash: (k) => {
    k.thunk({ f: 70, f2: 35, dur: 0.35, g: 0.8 });
    k.noise({ dur: 1.3, f: 3200, f2: 380, type: 'lowpass', g: 1, a: 0.015 });
    for (let j = 0; j < 8; j++) k.tone({ at: 0.2 + k.r(0, 0.9), f: k.r(400, 900), f2: k.r(900, 1600), dur: 0.05, g: 0.08 });
  },
  'chair.scrape': (k) => { k.noise({ dur: 0.38, f: 700, f2: 950, q: 4, g: 0.5, a: 0.03, hold: true, r: 0.1, am: 48, amDepth: 0.6 }); k.thunk({ at: 0.38, f: 150, f2: 80, dur: 0.06, g: 0.4 }); },
  'cart.roll': (k) => {
    k.noise({ dur: 2.2, f: 300, q: 1.2, g: 0.5, a: 0.2, hold: true, r: 0.6, am: 14, amDepth: 0.6, src: 'brown', rate: 1.5 });
    for (let j = 0; j < 6; j++) k.metal({ at: k.r(0.1, 2), f: k.r(500, 900), ratios: [1, 2.3], dur: 0.08, g: 0.15 });
  },
  'panel.lift': (k) => { k.noise({ dur: 0.35, f: 600, q: 2.5, g: 0.5, a: 0.05, hold: true, r: 0.1, am: 40 }); k.thunk({ at: 0.36, f: 130, f2: 70, dur: 0.1, g: 0.8 }); },
};

// ───────────────────────── loops (sustained beds that follow a source) ─────────────────────────
export interface LoopHandle { stop(at: number): void }
type LoopRecipe = (ctx: Ctx, out: AudioNode, t: number) => LoopHandle;

function loopNoise(ctx: Ctx, out: AudioNode, t: number, src: Src, type: BiquadFilterType, f: number, q: number, g: number, rate = 1, am = 0, amDepth = 0.4) {
  const s = ctx.createBufferSource(); s.buffer = bufs(ctx)[src]; s.loop = true; s.playbackRate.value = rate;
  const fl = ctx.createBiquadFilter(); fl.type = type; fl.frequency.value = f; fl.Q.value = q;
  const gn = ctx.createGain(); gn.gain.value = g;
  s.connect(fl);
  const nodes: AudioScheduledSourceNode[] = [s];
  if (am) {
    const ag = ctx.createGain(); ag.gain.value = 1 - amDepth;
    const lfo = ctx.createOscillator(); lfo.frequency.value = am;
    const d = ctx.createGain(); d.gain.value = amDepth; lfo.connect(d); d.connect(ag.gain);
    fl.connect(ag); ag.connect(gn); lfo.start(t); nodes.push(lfo);
  } else fl.connect(gn);
  gn.connect(out);
  s.start(t, Math.random() * 1.5);
  return nodes;
}
function loopTone(ctx: Ctx, out: AudioNode, t: number, f: number, wave: OscillatorType, lp: number, g: number) {
  const o = ctx.createOscillator(); o.type = wave; o.frequency.value = f;
  const fl = ctx.createBiquadFilter(); fl.type = 'lowpass'; fl.frequency.value = lp;
  const gn = ctx.createGain(); gn.gain.value = g;
  o.connect(fl); fl.connect(gn); gn.connect(out); o.start(t);
  return [o];
}
const stopper = (nodes: AudioScheduledSourceNode[]): LoopHandle => ({ stop: (at) => { for (const n of nodes) { try { n.stop(at); } catch { /* already stopped */ } } } });

const LOOPS: Record<string, LoopRecipe> = {
  'loop.fire': (c, o, t) => stopper([
    ...loopNoise(c, o, t, 'crackle', 'highpass', 1400, 0.7, 0.55, 0.8),
    ...loopNoise(c, o, t, 'brown', 'lowpass', 380, 0.7, 0.7, 1, 0.9, 0.35),
  ]),
  'loop.searchlight': (c, o, t) => stopper([
    ...loopTone(c, o, t, 60, 'sawtooth', 320, 0.4), ...loopTone(c, o, t, 120.4, 'sine', 600, 0.25),
    ...loopNoise(c, o, t, 'white', 'bandpass', 240, 1.5, 0.25, 1, 23, 0.3),
  ]),
  'loop.gas': (c, o, t) => stopper([...loopNoise(c, o, t, 'white', 'highpass', 2600, 0.7, 0.5, 1, 0.7, 0.25)]),
  'loop.shower': (c, o, t) => stopper([
    ...loopNoise(c, o, t, 'white', 'bandpass', 3800, 0.5, 0.55),
    ...loopNoise(c, o, t, 'crackle', 'highpass', 2000, 0.7, 0.35, 1.3),
  ]),
};

// ───────────────────────── catalogue ─────────────────────────
const d = (peak: number, cat: Cat, maxDist: number, gap: number, prio: number, max: number, label: string, loop = false): WorldDef => ({ peak, cat, maxDist, gap, prio, max, label, loop });

/** Every world sound: level target, reach, throttling, priority. */
export const WORLD_DEFS: Record<string, WorldDef> = {
  'step.concrete': d(-21, 'step', 360, 0.025, 0, 6, 'Footstep, concrete'),
  'step.metal': d(-21, 'step', 360, 0.025, 0, 6, 'Footstep, metal grating'),
  'step.soft': d(-22, 'step', 330, 0.025, 0, 6, 'Footstep, grass / dirt'),
  'step.wood': d(-22, 'step', 330, 0.025, 0, 6, 'Footstep, wood'),
  'step.boot': d(-19, 'step', 420, 0.025, 0, 6, 'Guard boot'),
  keys: d(-24, 'step', 360, 0.12, 0, 3, 'Guard keys jingle'),
  'cell.slide': d(-11, 'event', 700, 0.08, 1, 4, 'Cell door slide'),
  'cell.clang': d(-10, 'event', 700, 0.08, 1, 4, 'Cell door clang shut'),
  'cell.slam': d(-9, 'big', 1100, 0.03, 2, 10, 'Lockdown slam (ripple)'),
  'cell.unlock': d(-14, 'event', 900, 0.03, 1, 10, 'Cell lock release (ripple)'),
  'door.open': d(-15, 'event', 520, 0.12, 1, 3, 'Steel door open'),
  'door.close': d(-12, 'event', 560, 0.12, 1, 3, 'Steel door shut'),
  'gate.buzz': d(-11, 'event', 800, 0.2, 1, 3, 'Gate buzz and bolt'),
  'gate.open': d(-14, 'event', 600, 0.15, 1, 3, 'Barred gate open'),
  'gate.close': d(-11, 'event', 650, 0.15, 1, 3, 'Barred gate shut'),
  'door.rattle': d(-11, 'event', 500, 0.6, 2, 1, 'Locked door rattle'),
  locker: d(-12, 'event', 500, 0.15, 1, 2, 'Locker door'),
  desk: d(-13, 'event', 450, 0.15, 1, 2, 'Desk drawer'),
  'safe.dial': d(-15, 'tick', 400, 0.3, 1, 1, 'Safe dial'),
  'safe.open': d(-10, 'event', 450, 0.3, 2, 1, 'Safe bolt opens'),
  lockpick: d(-17, 'tick', 380, 0.2, 1, 2, 'Lockpick clicks'),
  rummage: d(-15, 'tick', 450, 0.1, 1, 3, 'Search / rummage'),
  eat: d(-17, 'tick', 380, 0.1, 0, 3, 'Eating (spoon, chew)'),
  drink: d(-13, 'event', 380, 0.3, 1, 1, 'Drink'),
  smoke: d(-14, 'event', 380, 0.3, 1, 2, 'Light up and smoke'),
  pills: d(-13, 'event', 380, 0.3, 1, 1, 'Pill bottle'),
  page: d(-19, 'tick', 330, 0.3, 0, 2, 'Page turn'),
  'bench.hammer': d(-14, 'tick', 520, 0.07, 1, 3, 'Workbench hammer'),
  'bench.file': d(-17, 'tick', 450, 0.07, 1, 3, 'Workbench file / rasp'),
  'dig.chisel': d(-13, 'tick', 450, 0.15, 1, 2, 'Chisel at concrete (tunnel)'),
  'dig.soft': d(-17, 'tick', 380, 0.1, 0, 2, 'Digging soil'),
  'cutters.snip': d(-13, 'tick', 450, 0.15, 1, 2, 'Fence cutters'),
  'fence.twang': d(-9, 'event', 700, 0.5, 2, 1, 'Fence parts'),
  'fence.rattle': d(-13, 'event', 500, 0.5, 1, 2, 'Chain-link rattle'),
  cash: d(-13, 'event', 360, 0.2, 1, 2, 'Cash rustle'),
  flush: d(-14, 'event', 450, 1, 1, 1, 'Toilet flush'),
  phone: d(-14, 'event', 380, 0.5, 1, 1, 'Phone handset'),
  cloth: d(-17, 'event', 330, 0.2, 0, 2, 'Cloth rustle (uniform)'),
  fold: d(-19, 'tick', 380, 0.12, 0, 3, 'Laundry fold'),
  stir: d(-19, 'tick', 380, 0.12, 0, 3, 'Kitchen pot stir'),
  weights: d(-13, 'tick', 520, 0.08, 1, 3, 'Weight plates clank'),
  grapple: d(-10, 'event', 600, 1, 2, 1, 'Grappling hook throw'),
  swing: d(-17, 'tick', 420, 0.03, 1, 4, 'Punch whoosh'),
  'hit.body': d(-9, 'event', 620, 0.03, 2, 4, 'Punch to the body'),
  'hit.face': d(-9, 'event', 620, 0.03, 2, 4, 'Punch to the face'),
  'block.shield': d(-10, 'event', 620, 0.05, 2, 3, 'Riot shield block'),
  'ko.thud': d(-9, 'event', 700, 0.08, 2, 3, 'Knockout body drop'),
  baton: d(-9, 'event', 640, 0.04, 2, 3, 'Baton strike'),
  stab: d(-10, 'story', 500, 0.5, 3, 1, 'Shiv (dull, non-gory)'),
  grunt: d(-15, 'tick', 450, 0.06, 1, 3, 'Grunt (abstract, non-verbal)'),
  noticed: d(-17, 'event', 99999, 1.5, 2, 1, 'Noticed sting (subtle)'),
  klaxon: d(-12, 'alarm', 99999, 0.4, 3, 2, 'Alarm klaxon'),
  siren: d(-13, 'alarm', 99999, 1, 3, 2, 'Siren'),
  whistle: d(-15, 'event', 1000, 0.6, 2, 2, 'Guard whistle'),
  'count.whistle': d(-14, 'event', 99999, 2, 2, 1, 'Count whistle'),
  radio: d(-16, 'event', 420, 1.2, 1, 2, 'Radio squelch and chatter blips'),
  'gas.throw': d(-11, 'event', 900, 0.5, 2, 2, 'Gas canister thrown'),
  'gas.pop': d(-10, 'event', 900, 0.5, 2, 2, 'Gas canister pop and hiss'),
  'shield.wall': d(-11, 'event', 900, 0.4, 2, 2, 'Shield wall thump'),
  zip: d(-12, 'event', 400, 1, 2, 1, 'Zip-tie ratchet'),
  bell: d(-11, 'big', 99999, 3, 2, 1, 'Morning bell'),
  buzzer: d(-16, 'big', 99999, 2, 2, 1, 'Block buzzer'),
  'pa.chime': d(-12, 'big', 99999, 3, 2, 1, 'PA chime'),
  breaker: d(-9, 'big', 99999, 3, 2, 1, 'Lights-out breaker, hum down'),
  'lights.on': d(-11, 'big', 99999, 3, 2, 1, 'Lights on, hum up'),
  'ball.dribble': d(-17, 'tick', 450, 0.12, 0, 3, 'Basketball dribble'),
  rim: d(-10, 'event', 650, 0.2, 1, 2, 'Rim clank'),
  swish: d(-12, 'event', 600, 0.3, 1, 1, 'Net swish'),
  backboard: d(-11, 'event', 650, 0.2, 1, 2, 'Backboard'),
  'ball.release': d(-19, 'tick', 450, 0.2, 0, 2, 'Shot release'),
  'fire.whoosh': d(-10, 'event', 900, 0.3, 2, 2, 'Fire catches'),
  smash: d(-11, 'event', 800, 0.15, 2, 3, 'Things smashing'),
  'crowd.surge': d(-12, 'big', 99999, 3, 2, 1, 'Crowd surge'),
  'gate.tear': d(-9, 'big', 1600, 3, 3, 1, 'Yard gate torn off'),
  applause: d(-14, 'story', 99999, 3, 2, 1, 'Applause'),
  keister: d(-13, 'event', 350, 1, 2, 1, 'Keister (comic, non-graphic)'),
  glove: d(-12, 'event', 400, 0.5, 2, 1, 'Rubber glove snap'),
  heartbeat: d(-15, 'body', 99999, 0.3, 3, 1, 'Heartbeat (low HP)'),
  death: d(-8, 'body', 99999, 3, 3, 1, 'Death thud'),
  breath: d(-20, 'body', 99999, 2, 2, 1, 'Sleep breath'),
  spank: d(-9, 'story', 99999, 0.2, 3, 2, 'Warden spank smack'),
  'ferry.horn': d(-11, 'story', 99999, 4, 2, 1, 'Ferry horn'),
  'ferry.engine': d(-12, 'story', 99999, 6, 2, 1, 'Diesel engine pulls away'),
  'sting.low': d(-10, 'story', 99999, 1, 3, 1, 'Cutscene stinger, low'),
  'sting.reveal': d(-12, 'story', 99999, 1, 3, 1, 'Cutscene stinger, reveal'),
  'truck.door': d(-10, 'story', 99999, 2, 2, 1, 'Truck roller door and slaps'),
  splash: d(-9, 'story', 99999, 2, 2, 1, 'Into the sea'),
  'chair.scrape': d(-14, 'story', 99999, 1, 2, 1, 'Chair scrapes back'),
  'cart.roll': d(-14, 'story', 99999, 2, 2, 1, 'Laundry cart rolls'),
  'panel.lift': d(-13, 'story', 99999, 1, 2, 1, 'Floor panel lifted'),
  'loop.fire': d(-17, 'event', 520, 0, 1, 2, 'Fire crackle (loop)', true),
  'loop.searchlight': d(-24, 'event', 520, 0, 0, 1, 'Searchlight hum (loop)', true),
  'loop.gas': d(-18, 'event', 520, 0, 1, 1, 'Tear gas hiss (loop)', true),
  'loop.shower': d(-21, 'event', 420, 0, 0, 1, 'Shower spray (loop)', true),
};

// @@WORLD_TRIMS_START
export const WORLD_TRIMS: Record<string, number> = {
  'step.concrete': 0.1601,
  'step.metal': 0.115,
  'step.soft': 0.1812,
  'step.wood': 0.1164,
  'step.boot': 0.1085,
  'keys': 0.0714,
  'cell.slide': 0.171,
  'cell.clang': 0.1604,
  'cell.slam': 0.1905,
  'cell.unlock': 0.2987,
  'door.open': 0.4204,
  'door.close': 0.2594,
  'gate.buzz': 0.3154,
  'gate.open': 0.5193,
  'gate.close': 0.2016,
  'door.rattle': 0.2542,
  'locker': 0.2217,
  'desk': 0.2775,
  'safe.dial': 0.7451,
  'safe.open': 0.2258,
  'lockpick': 0.4059,
  'rummage': 0.3191,
  'eat': 0.7572,
  'drink': 0.3229,
  'smoke': 0.6007,
  'pills': 0.9796,
  'page': 0.1333,
  'bench.hammer': 0.1422,
  'bench.file': 0.5323,
  'dig.chisel': 0.2131,
  'dig.soft': 0.5034,
  'cutters.snip': 0.2042,
  'fence.twang': 0.3507,
  'fence.rattle': 0.3523,
  'cash': 0.4173,
  'flush': 0.466,
  'phone': 0.2707,
  'cloth': 0.4689,
  'fold': 0.2623,
  'stir': 0.2079,
  'weights': 0.115,
  'grapple': 0.1516,
  'swing': 0.6946,
  'hit.body': 0.3409,
  'hit.face': 0.3349,
  'block.shield': 0.3719,
  'ko.thud': 0.3319,
  'baton': 0.3263,
  'stab': 0.3367,
  'grunt': 0.5002,
  'noticed': 0.3017,
  'klaxon': 0.3658,
  'siren': 0.4394,
  'whistle': 0.3252,
  'count.whistle': 0.3653,
  'radio': 0.1849,
  'gas.throw': 0.2568,
  'gas.pop': 0.3068,
  'shield.wall': 0.3189,
  'zip': 1.3107,
  'bell': 0.4527,
  'buzzer': 0.3715,
  'pa.chime': 0.375,
  'breaker': 0.2368,
  'lights.on': 0.3464,
  'ball.dribble': 0.1699,
  'rim': 0.1633,
  'swish': 0.345,
  'backboard': 0.2674,
  'ball.release': 0.5063,
  'fire.whoosh': 0.635,
  'smash': 0.1512,
  'crowd.surge': 0.4197,
  'gate.tear': 0.1404,
  'applause': 0.6449,
  'keister': 0.4435,
  'glove': 0.3863,
  'heartbeat': 0.226,
  'death': 0.3339,
  'breath': 0.3728,
  'spank': 0.4233,
  'ferry.horn': 0.3855,
  'ferry.engine': 0.2728,
  'sting.low': 0.2318,
  'sting.reveal': 0.3254,
  'truck.door': 0.2713,
  'splash': 0.2762,
  'chair.scrape': 0.6086,
  'cart.roll': 0.6291,
  'panel.lift': 0.3258,
  'loop.fire': 0.164,
  'loop.searchlight': 0.089,
  'loop.gas': 0.1358,
  'loop.shower': 0.1234,
};
// @@WORLD_TRIMS_END

export const WORLD_NAMES = Object.keys(WORLD_DEFS);

/** Linear gain that brings `name` to its calibrated target peak. */
export function trimOf(name: string): number {
  const def = WORLD_DEFS[name];
  return (WORLD_TRIMS[name] ?? 0.3) * (def ? 1 : 0);
}

/**
 * Build one-shot `name` into `out` starting at `t`. Returns the time the last node ends.
 * `pitch` and `inten` come from the runtime's variation; `seed` makes it repeatable offline.
 */
export function renderWorld(ctx: Ctx, out: AudioNode, name: string, t: number, pitch = 1, inten = 1, seed = (Math.random() * 2 ** 31) | 0): number {
  const rec = R[name];
  if (!rec) return t;
  const trim = ctx.createGain();
  trim.gain.value = trimOf(name);
  trim.connect(out);
  const k = makeKit(ctx, trim, t, seed, pitch, inten);
  rec(k);
  return k.end;
}

/** Start loop `name` into `out` (calibrated). */
export function startLoop(ctx: Ctx, out: AudioNode, name: string, t: number): LoopHandle | null {
  const rec = LOOPS[name];
  if (!rec) return null;
  const trim = ctx.createGain();
  trim.gain.value = trimOf(name);
  trim.connect(out);
  const h = rec(ctx, trim, t);
  return { stop: (at) => { h.stop(at); setTimeout(() => { try { trim.disconnect(); } catch { /* gone */ } }, Math.max(0, (at - ctx.currentTime) * 1000) + 200); } };
}
export function isLoop(name: string) { return !!LOOPS[name]; }
