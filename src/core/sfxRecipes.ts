/**
 * Greywater UI sound recipes: the single source of truth.
 *
 * Every sound is synthesised with the Web Audio API (oscillators, seeded
 * noise buffers, filters, envelopes and a generated "concrete room" impulse
 * response). No audio files are downloaded or shipped.
 *
 * This file is shared by:
 *   - src/core/sfx.ts          (the game engine module; imports it normally)
 *   - soundlab/index.html      (the sound board; a compiled copy is INLINED
 *                               between the @@SFX_RECIPES markers)
 *
 * Keeping them in sync: after editing this file run
 *     node scripts/build-soundlab.mjs
 * which compiles this file with esbuild (bundled with Vite) to a plain IIFE
 * and rewrites the inlined block in soundlab/index.html. To re-level the
 * sounds after changing a recipe run
 *     NODE_PATH=$(npm root -g) node scripts/sfx-calibrate.mjs
 * which renders every recipe offline in headless Chromium, rewrites TRIMS
 * below, and rebuilds the lab.
 *
 * Rules for this file: no imports, no DOM access, no game state. It must
 * stay self-contained so it can be inlined into a standalone HTML page.
 */

export type SfxEvent =
  | 'hover' | 'click' | 'back' | 'tab' | 'open' | 'close' | 'error'
  | 'info' | 'good' | 'bad' | 'pickup' | 'craft' | 'type' | 'save'
  | 'slider' | 'pauseIn' | 'pauseOut';

export type SfxVariant = 'A' | 'B' | 'C' | 'D';

export const VARIANTS: SfxVariant[] = ['A', 'B', 'C', 'D'];

export const FAMILIES: Record<SfxVariant, string> = {
  A: 'Steel & Concrete',
  B: 'Paper & Ink',
  C: 'Muted Electronic',
  D: 'Keys & Locks',
};

export const EVENTS: { key: SfxEvent; label: string }[] = [
  { key: 'hover', label: 'Menu hover / focus move' },
  { key: 'click', label: 'Button click / confirm' },
  { key: 'back', label: 'Back / cancel' },
  { key: 'tab', label: 'Tab switch (journal tabs)' },
  { key: 'open', label: 'Open panel (inventory / journal / map)' },
  { key: 'close', label: 'Close panel' },
  { key: 'error', label: "Error / can't do that" },
  { key: 'info', label: 'Notification: info' },
  { key: 'good', label: 'Notification: good (reward, money)' },
  { key: 'bad', label: 'Notification: bad (infraction, warning)' },
  { key: 'pickup', label: 'Item pickup' },
  { key: 'craft', label: 'Craft success' },
  { key: 'type', label: 'Typewriter tick (dialogue text)' },
  { key: 'save', label: 'Save game' },
  { key: 'slider', label: 'Slider tick (settings)' },
  { key: 'pauseIn', label: 'Pause in' },
  { key: 'pauseOut', label: 'Pause out' },
];

// ---------------------------------------------------------------------------
// Synth kit
// ---------------------------------------------------------------------------

type Ctx = BaseAudioContext;

function mulberry32(seed: number) {
  let s = seed >>> 0;
  return () => {
    let t = (s += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Shared { noise: AudioBuffer; room: AudioBuffer; hall: AudioBuffer; long: AudioBuffer; brown: AudioBuffer; crackle: AudioBuffer }
const sharedCache = new WeakMap<Ctx, Shared>();

/** One second of seeded white noise and a short concrete-room impulse response, cached per context. */
function shared(ctx: Ctx): Shared {
  let s = sharedCache.get(ctx);
  if (s) return s;
  const sr = ctx.sampleRate;
  const rnd = mulberry32(0x6e01);
  const noise = ctx.createBuffer(1, sr, sr);
  const nd = noise.getChannelData(0);
  for (let i = 0; i < nd.length; i++) nd[i] = rnd() * 2 - 1;
  // Concrete room: a few early reflections, then a dark exponential tail.
  const len = Math.floor(sr * 0.7);
  const room = ctx.createBuffer(2, len, sr);
  for (let ch = 0; ch < 2; ch++) {
    const d = room.getChannelData(ch);
    let lp = 0;
    for (let i = 0; i < len; i++) {
      const t = i / sr;
      const white = rnd() * 2 - 1;
      lp += (white - lp) * (0.35 - 0.25 * Math.min(1, t / 0.5)); // darkens over time
      d[i] = lp * Math.exp(-t * 7.5) * Math.min(1, t / 0.004);
    }
    const refl = [0.011, 0.019, 0.027, 0.041, 0.053];
    for (let r = 0; r < refl.length; r++) {
      const i = Math.floor((refl[r] + ch * 0.0017 * (r + 1)) * sr);
      if (i < len) d[i] += (0.5 / (r + 1)) * (r % 2 ? -1 : 1);
    }
    // Unit energy: a send of 0.2 puts the room about 14 dB under the dry sound.
    let e = 0;
    for (let i = 0; i < len; i++) e += d[i] * d[i];
    const norm = 1 / Math.sqrt(e);
    for (let i = 0; i < len; i++) d[i] *= norm;
  }
  // Hall: a long, smooth tail for the studio intro (no prison reflections).
  const hlen = Math.floor(sr * 2.6);
  const hall = ctx.createBuffer(2, hlen, sr);
  for (let ch = 0; ch < 2; ch++) {
    const d = hall.getChannelData(ch);
    let lp = 0, e = 0;
    for (let i = 0; i < hlen; i++) {
      const t = i / sr;
      lp += (rnd() * 2 - 1 - lp) * (0.5 - 0.35 * Math.min(1, t / 2));
      d[i] = lp * Math.exp(-t * 2.6) * Math.min(1, t / 0.02);
      e += d[i] * d[i];
    }
    const norm = 1 / Math.sqrt(e);
    for (let i = 0; i < hlen; i++) d[i] *= norm;
  }
  // Three-second loops for long beds (rocket roar, smoke hiss): white, brown and "crackle".
  const L3 = sr * 3;
  const long = ctx.createBuffer(1, L3, sr);
  const brown = ctx.createBuffer(1, L3, sr);
  const crackle = ctx.createBuffer(1, L3, sr);
  {
    const wd = long.getChannelData(0), bd = brown.getChannelData(0), cd = crackle.getChannelData(0);
    let b = 0, bpk = 0, cpk = 0, burst = 0;
    for (let i = 0; i < L3; i++) {
      const w = rnd() * 2 - 1;
      wd[i] = w;
      b = (b + 0.02 * w) * 0.995; bd[i] = b; bpk = Math.max(bpk, Math.abs(b));
      // Crackle: sparse shock-wave spikes with a skewed size distribution, some in clusters.
      if (rnd() < 0.0035) burst = (rnd() < 0.5 ? -1 : 1) * Math.pow(rnd(), 2.5);
      cd[i] = burst * (0.6 + 0.4 * w);
      burst *= 0.82;
    }
    for (let i = 0; i < L3; i++) cpk = Math.max(cpk, Math.abs(cd[i]));
    for (let i = 0; i < L3; i++) { bd[i] /= bpk; cd[i] /= cpk; }
    // Fade the loop seams so the 3 s loops don't click.
    const F = 256;
    for (const d of [wd, bd, cd]) for (let i = 0; i < F; i++) { d[i] *= i / F; d[L3 - 1 - i] *= i / F; }
  }
  s = { noise, room, hall, long, brown, crackle };
  sharedCache.set(ctx, s);
  return s;
}

/** Envelope: always starts at 0, short linear attack, exponential decay, then 0. Returns end time. */
function env(p: AudioParam, t: number, g: number, a: number, d: number): number {
  a = Math.max(0.0008, a);
  d = Math.max(0.004, d);
  p.setValueAtTime(0, t);
  p.linearRampToValueAtTime(g, t + a);
  p.exponentialRampToValueAtTime(Math.max(1e-4, g * 1e-3), t + a + d);
  p.linearRampToValueAtTime(0, t + a + d + 0.004);
  return t + a + d + 0.006;
}

export interface Kit {
  ctx: Ctx;
  /** Absolute start time of the sound. */
  t: number;
  rnd: () => number;
  /** Random value in [a, b). */
  r: (a: number, b: number) => number;
  noise(o: {
    at?: number; dur: number; f: number; f2?: number; q?: number;
    type?: BiquadFilterType; g: number; a?: number; send?: number; pan?: number;
    /** Amplitude modulation rate in Hz (rips, rattles). */
    am?: number;
  }): void;
  tone(o: {
    at?: number; f: number; f2?: number; glide?: number; dur: number;
    wave?: OscillatorType; g: number; a?: number; lp?: number; send?: number; pan?: number;
    /** Vibrato rate (Hz) and depth (Hz). */
    vib?: number; vibDepth?: number;
  }): void;
  /** Inharmonic struck-metal partials. */
  metal(o: { at?: number; f: number; ratios?: number[]; dur: number; g: number; send?: number; pan?: number }): void;
  /** Low sine with a fast pitch drop: thumps, stamps, slams. */
  thunk(o: { at?: number; f: number; f2: number; dur: number; g: number; send?: number; pan?: number }): void;
  /**
   * Sustained chord / drone: detuned oscillators per note, attack, hold,
   * release, optional low-pass sweep lp -> lp2 and vibrato.
   */
  pad(o: {
    at?: number; freqs: number[]; dur: number; g: number; a?: number; r?: number;
    wave?: OscillatorType; lp?: number; lp2?: number; q?: number; detune?: number;
    vib?: number; vibDepth?: number; send?: number; pan?: number;
  }): void;
  /**
   * Long automated bed from a looped buffer: gain, filter and playback-rate
   * breakpoints (seconds after `at`), optional tanh saturation and pan.
   * Gain must start at 0 and end at 0.
   */
  layer(o: {
    at?: number; src: 'white' | 'brown' | 'crackle'; type?: BiquadFilterType; q?: number;
    g: [number, number][]; f: [number, number][]; rate?: [number, number][];
    drive?: number; pan?: number; send?: number;
  }): void;
  /** Very short band-passed noise transient. */
  click(o: { at?: number; f: number; q?: number; g: number; dur?: number; send?: number; pan?: number }): void;
}

/** Attack, hold, exponential release envelope for sustained sounds. Returns end time. */
function envHold(p: AudioParam, t: number, g: number, a: number, dur: number, r: number): number {
  a = Math.max(0.002, a);
  r = Math.max(0.02, Math.min(r, dur - a));
  p.setValueAtTime(0, t);
  p.linearRampToValueAtTime(g, t + a);
  p.setValueAtTime(g, t + dur - r);
  p.exponentialRampToValueAtTime(Math.max(1e-4, g * 1e-3), t + dur);
  p.linearRampToValueAtTime(0, t + dur + 0.005);
  return t + dur + 0.008;
}

function makeKit(ctx: Ctx, dry: AudioNode, wet: AudioNode, t0: number, seed: number, defSend: number): Kit {
  const rnd = mulberry32(seed);
  const { noise } = shared(ctx);
  const route = (node: AudioNode, send: number | undefined, pan?: number) => {
    if (pan) {
      const p = ctx.createStereoPanner();
      p.pan.value = Math.max(-1, Math.min(1, pan));
      node.connect(p);
      node = p;
    }
    node.connect(dry);
    const s = send ?? defSend;
    if (s > 0) {
      const sg = ctx.createGain();
      sg.gain.value = s;
      node.connect(sg);
      sg.connect(wet);
    }
  };
  const kit: Kit = {
    ctx, t: t0, rnd,
    r: (a, b) => a + rnd() * (b - a),
    noise(o) {
      const t = t0 + (o.at ?? 0);
      const src = ctx.createBufferSource();
      src.buffer = noise;
      const f = ctx.createBiquadFilter();
      f.type = o.type ?? 'bandpass';
      f.Q.value = o.q ?? 1;
      f.frequency.setValueAtTime(o.f, t);
      if (o.f2) f.frequency.exponentialRampToValueAtTime(o.f2, t + (o.a ?? 0.002) + o.dur);
      const g = ctx.createGain();
      const end = env(g.gain, t, o.g, o.a ?? 0.002, o.dur);
      src.connect(f);
      let last: AudioNode = f;
      if (o.am) {
        const amG = ctx.createGain();
        amG.gain.value = 0.5;
        const lfo = ctx.createOscillator();
        lfo.type = 'square';
        lfo.frequency.value = o.am;
        const depth = ctx.createGain();
        depth.gain.value = 0.5;
        lfo.connect(depth);
        depth.connect(amG.gain);
        lfo.start(t);
        lfo.stop(end);
        f.connect(amG);
        last = amG;
      }
      last.connect(g);
      route(g, o.send, o.pan);
      const maxOff = Math.max(0, 1 - o.dur - 0.05);
      src.start(t, rnd() * maxOff);
      src.stop(end);
    },
    tone(o) {
      const t = t0 + (o.at ?? 0);
      const osc = ctx.createOscillator();
      osc.type = o.wave ?? 'sine';
      osc.frequency.setValueAtTime(o.f, t);
      if (o.f2) osc.frequency.exponentialRampToValueAtTime(o.f2, t + (o.glide ?? o.dur));
      if (o.vib) {
        const lfo = ctx.createOscillator();
        lfo.frequency.value = o.vib;
        const depth = ctx.createGain();
        depth.gain.value = o.vibDepth ?? o.f * 0.02;
        lfo.connect(depth);
        depth.connect(osc.frequency);
        lfo.start(t);
        lfo.stop(t + (o.a ?? 0.003) + o.dur + 0.02);
      }
      const g = ctx.createGain();
      const end = env(g.gain, t, o.g, o.a ?? 0.003, o.dur);
      if (o.lp) {
        const f = ctx.createBiquadFilter();
        f.type = 'lowpass';
        f.frequency.value = o.lp;
        f.Q.value = 0.5;
        osc.connect(f);
        f.connect(g);
      } else osc.connect(g);
      route(g, o.send, o.pan);
      osc.start(t);
      osc.stop(end);
    },
    metal(o) {
      const t = t0 + (o.at ?? 0);
      const ratios = o.ratios ?? [1, 2.76, 5.4, 8.93];
      const bus = ctx.createGain();
      bus.gain.value = o.g;
      ratios.forEach((r, i) => {
        const fr = o.f * r * (1 + (rnd() - 0.5) * 0.004);
        if (fr > ctx.sampleRate * 0.45) return; // above Nyquist-ish: skip, avoids aliasing
        const osc = ctx.createOscillator();
        osc.frequency.value = fr;
        const g = ctx.createGain();
        const end = env(g.gain, t, 1 / (1 + i * 0.8), 0.0012, o.dur / (1 + i * 0.6));
        osc.connect(g);
        g.connect(bus);
        osc.start(t);
        osc.stop(end);
      });
      route(bus, o.send, o.pan);
    },
    thunk(o) {
      const t = t0 + (o.at ?? 0);
      const osc = ctx.createOscillator();
      osc.frequency.setValueAtTime(o.f, t);
      osc.frequency.exponentialRampToValueAtTime(o.f2, t + o.dur * 0.6);
      const g = ctx.createGain();
      const end = env(g.gain, t, o.g, 0.002, o.dur);
      osc.connect(g);
      route(g, o.send, o.pan);
      osc.start(t);
      osc.stop(end);
    },
    pad(o) {
      const t = t0 + (o.at ?? 0);
      const g = ctx.createGain();
      const end = envHold(g.gain, t, o.g, o.a ?? 0.05, o.dur, o.r ?? o.dur * 0.4);
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.Q.value = o.q ?? 0.7;
      f.frequency.setValueAtTime(o.lp ?? 4000, t);
      if (o.lp2) f.frequency.exponentialRampToValueAtTime(o.lp2, t + o.dur * 0.7);
      f.connect(g);
      let lfoDepth: GainNode | null = null;
      if (o.vib) {
        const lfo = ctx.createOscillator();
        lfo.frequency.value = o.vib;
        lfoDepth = ctx.createGain();
        lfoDepth.gain.value = o.vibDepth ?? 8; // cents
        lfo.connect(lfoDepth);
        lfo.start(t);
        lfo.stop(end);
      }
      const det = o.detune ?? 7;
      const per = 1 / Math.sqrt(o.freqs.length * 2);
      for (const fr of o.freqs) for (const sgn of [-1, 1]) {
        const osc = ctx.createOscillator();
        osc.type = o.wave ?? 'sawtooth';
        osc.frequency.value = fr;
        osc.detune.value = sgn * det + (rnd() - 0.5) * 2;
        if (lfoDepth) lfoDepth.connect(osc.detune);
        const og = ctx.createGain();
        og.gain.value = per;
        osc.connect(og);
        og.connect(f);
        osc.start(t);
        osc.stop(end);
      }
      route(g, o.send, o.pan);
    },
    layer(o) {
      const t = t0 + (o.at ?? 0);
      const sh = shared(ctx);
      const src = ctx.createBufferSource();
      src.buffer = o.src === 'brown' ? sh.brown : o.src === 'crackle' ? sh.crackle : sh.long;
      src.loop = true;
      if (o.rate) {
        src.playbackRate.setValueAtTime(o.rate[0][1], t + o.rate[0][0]);
        for (const [tt, v] of o.rate.slice(1)) src.playbackRate.linearRampToValueAtTime(v, t + tt);
      }
      const f = ctx.createBiquadFilter();
      f.type = o.type ?? 'lowpass';
      f.Q.value = o.q ?? 0.7;
      f.frequency.setValueAtTime(o.f[0][1], t + o.f[0][0]);
      for (const [tt, v] of o.f.slice(1)) f.frequency.exponentialRampToValueAtTime(v, t + tt);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, t);
      for (const [tt, v] of o.g) g.gain.linearRampToValueAtTime(v, t + Math.max(tt, 0.001));
      const end = t + o.g[o.g.length - 1][0];
      g.gain.setValueAtTime(0, end + 0.001);
      src.connect(f);
      f.connect(g);
      let out: AudioNode = g;
      if (o.drive) {
        const ws = ctx.createWaveShaper();
        const n = 1024, curve = new Float32Array(n), k = o.drive, norm = Math.tanh(k);
        for (let i = 0; i < n; i++) { const x = (i / (n - 1)) * 2 - 1; curve[i] = Math.tanh(k * x) / norm; }
        ws.curve = curve;
        ws.oversample = '2x';
        g.connect(ws);
        out = ws;
      }
      route(out, o.send, o.pan);
      src.start(t, rnd() * 2.9);
      src.stop(end + 0.02);
    },
    click(o) {
      kit.noise({ at: o.at, dur: o.dur ?? 0.007, f: o.f, q: o.q ?? 2, g: o.g, a: 0.0008, send: o.send, pan: o.pan });
    },
  };
  return kit;
}

// ---------------------------------------------------------------------------
// Recipes
// ---------------------------------------------------------------------------

export interface Recipe { name: string; desc: string; play: (k: Kit) => void }

/** Default reverb send per family: concrete rooms for steel, dry paper, dry terminal, a little for keys. */
const FAMILY_SEND: Record<SfxVariant, number> = { A: 0.22, B: 0.06, C: 0.04, D: 0.12 };

export const RECIPES: Record<SfxEvent, Record<SfxVariant, Recipe>> = {
  hover: {
    A: { name: 'Steel tick', desc: 'short filtered noise burst, like a fingernail tapping a railing', play: k => {
      k.click({ f: 3600, q: 3, g: 0.9, dur: 0.012 });
      k.metal({ f: 2350, ratios: [1, 2.76], dur: 0.06, g: 0.12 });
    } },
    B: { name: 'Paper flick', desc: 'the soft brush of a page corner under a thumb', play: k => {
      k.noise({ dur: 0.035, f: 2200, f2: 4200, q: 0.8, g: 0.8, a: 0.004 });
    } },
    C: { name: 'CRT tick', desc: 'a muted square blip through a dull low-pass, like an old cursor', play: k => {
      k.tone({ f: 880, dur: 0.028, wave: 'square', lp: 1700, g: 0.5, a: 0.002 });
    } },
    D: { name: 'Key tap', desc: 'one key touching the ring, tiny and bright', play: k => {
      k.click({ f: 4200, q: 3, g: 0.4, dur: 0.005 });
      k.metal({ f: 3100, ratios: [1, 2.3, 3.9], dur: 0.1, g: 0.35 });
    } },
  },
  click: {
    A: { name: 'Bolt thunk', desc: 'a low thump with a short steel ring, like slapping a cell door bar', play: k => {
      k.thunk({ f: 150, f2: 60, dur: 0.12, g: 0.9 });
      k.noise({ dur: 0.05, f: 900, type: 'lowpass', g: 0.5 });
      k.metal({ f: 520, dur: 0.22, g: 0.12 });
    } },
    B: { name: 'Rubber stamp', desc: 'a dull stamp thunk onto paper and ink pad', play: k => {
      k.noise({ dur: 0.02, f: 3200, type: 'highpass', g: 0.25 });
      k.thunk({ f: 115, f2: 55, dur: 0.1, g: 0.9 });
      k.noise({ dur: 0.05, f: 1200, q: 0.7, g: 0.6 });
    } },
    C: { name: 'Relay clack', desc: 'a terminal relay closing, then a short low beep', play: k => {
      k.click({ f: 2500, q: 1.5, g: 0.7, dur: 0.008 });
      k.tone({ at: 0.015, f: 440, dur: 0.06, wave: 'square', lp: 1200, g: 0.35 });
    } },
    D: { name: 'Lock turn', desc: 'two tumbler clicks and a latch dropping', play: k => {
      k.click({ f: 3000, q: 4, g: 0.6 });
      k.click({ at: 0.045, f: 2500, q: 4, g: 0.6 });
      k.thunk({ at: 0.05, f: 220, f2: 90, dur: 0.06, g: 0.6 });
      k.metal({ at: 0.05, f: 1800, dur: 0.08, g: 0.15 });
    } },
  },
  back: {
    A: { name: 'Railing step-down', desc: 'two descending steel taps', play: k => {
      k.click({ f: 3000, q: 3, g: 0.5 });
      k.metal({ f: 1600, dur: 0.08, g: 0.3 });
      k.click({ at: 0.065, f: 2400, q: 3, g: 0.4 });
      k.metal({ at: 0.065, f: 1150, dur: 0.1, g: 0.3 });
    } },
    B: { name: 'Clip release', desc: 'a clipboard clip lifting and paper sliding out', play: k => {
      k.click({ f: 3200, q: 3, g: 0.6 });
      k.metal({ f: 2600, ratios: [1, 2.1], dur: 0.04, g: 0.15 });
      k.noise({ at: 0.02, dur: 0.08, f: 1800, f2: 900, q: 0.8, g: 0.5, a: 0.01 });
    } },
    C: { name: 'CRT step-down', desc: 'a two-step falling blip, muffled', play: k => {
      k.tone({ f: 660, dur: 0.04, wave: 'square', lp: 1400, g: 0.4 });
      k.tone({ at: 0.055, f: 440, dur: 0.05, wave: 'square', lp: 1200, g: 0.4 });
    } },
    D: { name: 'Key withdrawn', desc: 'a key scraping out of a lock, ending in a click', play: k => {
      k.noise({ dur: 0.08, f: 5000, f2: 2500, q: 4, g: 0.6, a: 0.008 });
      k.click({ at: 0.09, f: 2800, q: 4, g: 0.6 });
    } },
  },
  tab: {
    A: { name: 'Sliding plate', desc: 'a short steel slide that stops on a click, like a door hatch', play: k => {
      k.noise({ dur: 0.06, f: 1800, f2: 3200, q: 2, g: 0.6, a: 0.01 });
      k.click({ at: 0.07, f: 2200, q: 3, g: 0.7 });
      k.metal({ at: 0.07, f: 900, dur: 0.08, g: 0.1 });
    } },
    B: { name: 'Page turn', desc: 'a quick paper flip in a journal', play: k => {
      k.noise({ dur: 0.08, f: 1500, f2: 5000, q: 0.6, g: 0.8, a: 0.012 });
      k.noise({ at: 0.07, dur: 0.03, f: 300, type: 'lowpass', g: 0.4 });
    } },
    C: { name: 'Channel flip', desc: 'a CRT channel click with a breath of static', play: k => {
      k.click({ f: 1800, q: 1.2, g: 0.6 });
      k.noise({ dur: 0.05, f: 5000, type: 'highpass', g: 0.15 });
      k.tone({ at: 0.006, f: 1200, dur: 0.02, lp: 2400, g: 0.25 });
    } },
    D: { name: 'Ring shift', desc: 'keys shifting over on the ring', play: k => {
      const fs = [2800, 3400, 4100];
      fs.forEach((f, i) => k.metal({ at: i * 0.025 + k.r(0, 0.01), f: f * k.r(0.97, 1.03), ratios: [1, 2.3, 3.9], dur: 0.09, g: 0.25 }));
    } },
  },
  open: {
    A: { name: 'Locker door', desc: 'a latch releases and a hollow steel door swings', play: k => {
      k.click({ f: 2000, q: 3, g: 0.6 });
      k.metal({ at: 0.02, f: 310, ratios: [1, 2.32, 4.25, 6.63], dur: 0.35, g: 0.3, send: 0.35 });
      k.noise({ at: 0.02, dur: 0.18, f: 600, type: 'lowpass', g: 0.35, a: 0.02 });
    } },
    B: { name: 'Folder open', desc: 'a cardboard flap lifts and paper settles', play: k => {
      k.thunk({ f: 180, f2: 120, dur: 0.05, g: 0.4 });
      k.noise({ dur: 0.16, f: 800, f2: 2400, q: 0.7, g: 0.7, a: 0.02 });
    } },
    C: { name: 'Terminal wake', desc: 'a soft rising tone with a hiss of CRT warm-up', play: k => {
      k.tone({ f: 220, f2: 440, dur: 0.18, wave: 'triangle', lp: 1500, g: 0.6, a: 0.015 });
      k.noise({ dur: 0.15, f: 6000, type: 'highpass', g: 0.08, a: 0.02 });
    } },
    D: { name: 'Padlock open', desc: 'a key turns and the shackle pops free', play: k => {
      k.click({ f: 3500, q: 4, g: 0.5 });
      k.metal({ f: 2200, dur: 0.05, g: 0.15 });
      k.thunk({ at: 0.035, f: 300, f2: 150, dur: 0.05, g: 0.5 });
      k.metal({ at: 0.035, f: 1400, ratios: [1, 2.6, 4.7], dur: 0.15, g: 0.3 });
    } },
  },
  close: {
    A: { name: 'Locker shut', desc: 'a hollow steel slam, damped by a hand', play: k => {
      k.thunk({ f: 120, f2: 50, dur: 0.15, g: 0.9, send: 0.35 });
      k.metal({ f: 260, ratios: [1, 2.32, 4.25], dur: 0.2, g: 0.2 });
      k.noise({ dur: 0.07, f: 1500, type: 'lowpass', g: 0.4 });
    } },
    B: { name: 'Folder clap', desc: 'a cardboard folder clapped shut', play: k => {
      k.noise({ dur: 0.055, f: 900, q: 0.8, g: 0.8, a: 0.002 });
      k.thunk({ f: 140, f2: 80, dur: 0.08, g: 0.6 });
    } },
    C: { name: 'Terminal sleep', desc: 'a falling tone into a soft relay click', play: k => {
      k.tone({ f: 440, f2: 180, dur: 0.15, wave: 'triangle', lp: 1400, g: 0.6 });
      k.click({ at: 0.15, f: 2200, q: 1.5, g: 0.3 });
    } },
    D: { name: 'Padlock snap', desc: 'a shackle pressed home and clicked shut', play: k => {
      k.click({ f: 4000, q: 4, g: 0.5 });
      k.click({ at: 0.02, f: 2200, q: 3, g: 0.6 });
      k.metal({ at: 0.02, f: 2600, dur: 0.07, g: 0.15 });
      k.thunk({ at: 0.02, f: 250, f2: 120, dur: 0.06, g: 0.5 });
    } },
  },
  error: {
    A: { name: 'Dead bolt', desc: 'two dull knocks of a handle that will not give', play: k => {
      [0, 0.09].forEach(at => {
        k.thunk({ at, f: 95, f2: 60, dur: 0.08, g: 0.9 });
        k.noise({ at, dur: 0.04, f: 800, type: 'lowpass', g: 0.5 });
        k.metal({ at, f: 400, dur: 0.07, g: 0.1 });
      });
    } },
    B: { name: 'Rejected', desc: 'a double stamp on a denied form', play: k => {
      [0, 0.11].forEach(at => {
        k.thunk({ at, f: 100, f2: 50, dur: 0.08, g: 0.9 });
        k.noise({ at, dur: 0.04, f: 900, q: 0.7, g: 0.5 });
      });
    } },
    C: { name: 'Terminal buzz', desc: 'a low muted square-wave buzz with a slight beat', play: k => {
      k.tone({ f: 110, dur: 0.17, wave: 'square', lp: 700, g: 0.45, a: 0.006 });
      k.tone({ f: 116.5, dur: 0.17, wave: 'square', lp: 700, g: 0.45, a: 0.006 });
    } },
    D: { name: 'Locked handle', desc: 'a handle jiggled against a locked latch', play: k => {
      [0, 0.05, 0.1].forEach((at, i) => {
        k.click({ at, f: 1500 + i * 120, q: 3, g: 0.6 });
        k.metal({ at, f: 900 * k.r(0.95, 1.05), dur: 0.05, g: 0.15 });
      });
      k.thunk({ at: 0.1, f: 140, f2: 80, dur: 0.06, g: 0.4 });
    } },
  },
  info: {
    A: { name: 'Pipe knock', desc: 'one soft knock on a steel pipe down the hall', play: k => {
      k.thunk({ f: 210, f2: 150, dur: 0.05, g: 0.3 });
      k.metal({ f: 700, ratios: [1, 2.0, 2.98, 4.1], dur: 0.4, g: 0.3, send: 0.35 });
    } },
    B: { name: 'Muted bell', desc: 'a typewriter margin bell, dulled with a thumb', play: k => {
      k.click({ f: 2400, q: 2, g: 0.2 });
      k.metal({ f: 2100, ratios: [1, 2.76, 5.4], dur: 0.45, g: 0.3 });
    } },
    C: { name: 'Terminal notice', desc: 'two soft low beeps from an old terminal', play: k => {
      k.tone({ f: 660, dur: 0.06, wave: 'triangle', lp: 1800, g: 0.45 });
      k.tone({ at: 0.09, f: 880, dur: 0.08, wave: 'triangle', lp: 1800, g: 0.45 });
    } },
    D: { name: 'Key on hook', desc: 'a key hung on a hook, a brief ring', play: k => {
      k.click({ f: 3000, q: 3, g: 0.3 });
      k.metal({ f: 1900, ratios: [1, 2.6, 4.7], dur: 0.28, g: 0.3 });
      k.metal({ at: 0.035, f: 2700, ratios: [1, 2.3], dur: 0.15, g: 0.15 });
    } },
  },
  good: {
    A: { name: 'Coin on steel', desc: 'a coin dropped on a steel tray, bouncing twice', play: k => {
      [0, 0.075, 0.125].forEach((at, i) =>
        k.metal({ at, f: 4200 * (1 + i * 0.01), ratios: [1, 1.51, 2.31], dur: 0.3 / (i + 1), g: 0.4 / (i + 1) }));
    } },
    B: { name: 'Cash count', desc: 'banknotes riffled, then squared on the desk', play: k => {
      for (let i = 0; i < 4; i++) k.noise({ at: i * 0.045, dur: 0.028, f: 3500 * k.r(0.9, 1.1), q: 1, g: 0.6, a: 0.003 });
      k.thunk({ at: 0.19, f: 160, f2: 90, dur: 0.06, g: 0.5 });
      k.noise({ at: 0.19, dur: 0.03, f: 1500, q: 0.7, g: 0.4 });
    } },
    C: { name: 'Terminal accept', desc: 'a soft rising major third, muffled and short', play: k => {
      k.tone({ f: 523, dur: 0.08, wave: 'triangle', lp: 2000, g: 0.45 });
      k.tone({ at: 0.09, f: 659, dur: 0.18, wave: 'triangle', lp: 2000, g: 0.45 });
    } },
    D: { name: 'Key-ring jingle', desc: 'a short jingle of a guard\'s key ring', play: k => {
      for (let i = 0; i < 7; i++) k.metal({ at: k.r(0, 0.17), f: k.r(2500, 5200), ratios: [1, 2.3, 3.9], dur: k.r(0.08, 0.16), g: 0.22 });
      k.noise({ dur: 0.18, f: 6000, q: 1, g: 0.1, a: 0.02 });
    } },
  },
  bad: {
    A: { name: 'Bars struck', desc: 'a low knock on steel bars with a long cold ring', play: k => {
      k.thunk({ f: 85, f2: 50, dur: 0.15, g: 0.8 });
      k.metal({ f: 180, ratios: [1, 2.76, 5.4, 8.93], dur: 0.9, g: 0.35, send: 0.45 });
    } },
    B: { name: 'Write-up', desc: 'a heavy stamp, then a hard pen scratch', play: k => {
      k.thunk({ f: 90, f2: 45, dur: 0.14, g: 0.9 });
      k.noise({ dur: 0.04, f: 900, q: 0.7, g: 0.4 });
      k.noise({ at: 0.13, dur: 0.17, f: 2000, f2: 3500, q: 2, g: 0.45, a: 0.01, am: 38 });
    } },
    C: { name: 'Warning blip', desc: 'a muted, low two-tone warning', play: k => {
      k.tone({ f: 330, dur: 0.1, wave: 'square', lp: 900, g: 0.45 });
      k.tone({ at: 0.12, f: 247, dur: 0.16, wave: 'square', lp: 900, g: 0.45 });
    } },
    D: { name: 'Cell bolt', desc: 'a heavy bolt slid and thrown home', play: k => {
      k.noise({ dur: 0.09, f: 1200, type: 'lowpass', g: 0.5, a: 0.03 });
      k.click({ at: 0.09, f: 2200, q: 2, g: 0.6 });
      k.thunk({ at: 0.09, f: 75, f2: 45, dur: 0.2, g: 0.9, send: 0.3 });
      k.metal({ at: 0.09, f: 600, dur: 0.3, g: 0.15 });
    } },
  },
  pickup: {
    A: { name: 'Pocketed', desc: 'a cloth rustle with a small metal tick', play: k => {
      k.noise({ dur: 0.09, f: 1500, q: 0.7, g: 0.6, a: 0.02 });
      k.metal({ at: 0.05, f: 3000, ratios: [1, 2.4], dur: 0.05, g: 0.2 });
    } },
    B: { name: 'Paper slip', desc: 'a folded note slid into a pocket', play: k => {
      k.noise({ dur: 0.11, f: 3500, f2: 1800, q: 0.6, g: 0.8, a: 0.015 });
    } },
    C: { name: 'Item logged', desc: 'a quick upward terminal blip', play: k => {
      k.tone({ f: 523, f2: 784, glide: 0.04, dur: 0.06, wave: 'square', lp: 1600, g: 0.4 });
    } },
    D: { name: 'Keys grabbed', desc: 'a small jangle closed in the hand', play: k => {
      for (let i = 0; i < 3; i++) k.metal({ at: i * 0.02 + k.r(0, 0.01), f: k.r(2600, 4200), ratios: [1, 2.3, 3.9], dur: 0.06, g: 0.25 });
      k.noise({ at: 0.04, dur: 0.05, f: 1500, q: 0.8, g: 0.35 });
    } },
  },
  craft: {
    A: { name: 'Workbench', desc: 'two hammer taps on a steel bench', play: k => {
      [0, 0.12].forEach(at => {
        k.thunk({ at, f: 220, f2: 120, dur: 0.05, g: 0.6 });
        k.metal({ at, f: 1300, ratios: [1, 2.76, 5.4], dur: 0.15, g: 0.25 });
        k.click({ at, f: 3000, q: 2, g: 0.3 });
      });
    } },
    B: { name: 'Taped up', desc: 'a strip of tape ripped, then pressed down', play: k => {
      k.noise({ dur: 0.16, f: 3000, f2: 2200, q: 0.5, g: 0.7, a: 0.01, am: 55 });
      k.thunk({ at: 0.2, f: 150, f2: 90, dur: 0.06, g: 0.5 });
      k.noise({ at: 0.2, dur: 0.04, f: 1200, q: 0.7, g: 0.3 });
    } },
    C: { name: 'Assembled', desc: 'a three-step soft rising terminal tone', play: k => {
      [392, 523, 659].forEach((f, i) => k.tone({ at: i * 0.07, f, dur: i === 2 ? 0.16 : 0.06, wave: 'triangle', lp: 1900, g: 0.4 }));
    } },
    D: { name: 'Rigged', desc: 'a screw ratcheted tight, then a latch snapped', play: k => {
      for (let i = 0; i < 4; i++) k.click({ at: i * 0.032, f: 3200 + i * 150, q: 5, g: 0.45 });
      k.click({ at: 0.17, f: 2000, q: 3, g: 0.6 });
      k.thunk({ at: 0.17, f: 260, f2: 130, dur: 0.05, g: 0.5 });
      k.metal({ at: 0.17, f: 1700, dur: 0.1, g: 0.15 });
    } },
  },
  type: {
    A: { name: 'Steel key', desc: 'a tiny tick with a low body, like a cash-register key', play: k => {
      k.click({ f: 3500 * k.r(0.92, 1.08), q: 2, g: 0.6 });
      k.thunk({ f: 260 * k.r(0.95, 1.05), f2: 160, dur: 0.03, g: 0.4 });
    } },
    B: { name: 'Typewriter key', desc: 'a type bar striking the platen, slightly varied each letter', play: k => {
      k.click({ f: 2600 * k.r(0.9, 1.1), q: 2, g: 0.6 });
      k.noise({ dur: 0.022, f: 1200 * k.r(0.9, 1.1), q: 1, g: 0.35 });
      k.thunk({ f: 180 * k.r(0.95, 1.05), f2: 120, dur: 0.03, g: 0.35 });
    } },
    C: { name: 'Teletype', desc: 'a muted terminal tick, very quiet in the mix', play: k => {
      k.tone({ f: 1400 * k.r(0.97, 1.03), dur: 0.012, wave: 'square', lp: 2500, g: 0.35, a: 0.001 });
      k.click({ f: 5000, q: 1, g: 0.15, dur: 0.004 });
    } },
    D: { name: 'Key tooth', desc: 'a tiny metallic tink, like keys brushed together', play: k => {
      k.click({ f: 5000, q: 3, g: 0.3, dur: 0.004 });
      k.metal({ f: 4000 * k.r(0.9, 1.1), ratios: [1, 2.3], dur: 0.04, g: 0.3 });
    } },
  },
  save: {
    A: { name: 'Filing cabinet', desc: 'a steel drawer rolls shut and thuds home', play: k => {
      k.noise({ dur: 0.22, f: 900, f2: 1400, q: 1.5, g: 0.45, a: 0.04, am: 24 });
      k.thunk({ at: 0.25, f: 110, f2: 60, dur: 0.12, g: 0.9, send: 0.3 });
      k.metal({ at: 0.25, f: 400, ratios: [1, 2.32, 4.25], dur: 0.2, g: 0.15 });
    } },
    B: { name: 'Ledger entry', desc: 'a carriage return ratchet, a muted bell and a stamp', play: k => {
      for (let i = 0; i < 6; i++) k.click({ at: i * 0.025, f: 2600, q: 3, g: 0.35 });
      k.metal({ at: 0.02, f: 2100, ratios: [1, 2.76, 5.4], dur: 0.25, g: 0.15 });
      k.thunk({ at: 0.22, f: 110, f2: 55, dur: 0.1, g: 0.8 });
      k.noise({ at: 0.22, dur: 0.04, f: 1200, q: 0.7, g: 0.4 });
    } },
    C: { name: 'Tape write', desc: 'soft drive-head chatter, then a confirm beep', play: k => {
      for (let i = 0; i < 6; i++) k.click({ at: i * 0.035 + k.r(0, 0.012), f: k.r(1500, 3000), q: 1.5, g: 0.4 });
      k.tone({ at: 0.27, f: 880, dur: 0.07, wave: 'triangle', lp: 1800, g: 0.45 });
    } },
    D: { name: 'Lockbox', desc: 'a key turned twice and a steel box locked', play: k => {
      k.click({ f: 3000, q: 4, g: 0.5 });
      k.click({ at: 0.06, f: 2700, q: 4, g: 0.5 });
      k.thunk({ at: 0.12, f: 200, f2: 90, dur: 0.08, g: 0.7 });
      k.metal({ at: 0.12, f: 1100, ratios: [1, 2.6, 4.7], dur: 0.2, g: 0.2 });
      for (let i = 0; i < 3; i++) k.metal({ at: 0.15 + k.r(0, 0.08), f: k.r(2800, 4500), ratios: [1, 2.3], dur: 0.06, g: 0.1 });
    } },
  },
  slider: {
    A: { name: 'Detent', desc: 'a tiny steel detent click', play: k => {
      k.click({ f: 3000, q: 4, g: 0.6, dur: 0.008 });
      k.metal({ f: 2600, ratios: [1], dur: 0.02, g: 0.1 });
    } },
    B: { name: 'Pencil tick', desc: 'a pencil tapped on paper', play: k => {
      k.click({ f: 1800, q: 1, g: 0.6 });
      k.noise({ dur: 0.015, f: 900, q: 1, g: 0.3 });
    } },
    C: { name: 'Knob step', desc: 'a muted CRT dial step', play: k => {
      k.tone({ f: 1000, dur: 0.014, wave: 'square', lp: 1800, g: 0.45, a: 0.001 });
    } },
    D: { name: 'Dial tumbler', desc: 'a combination-lock dial tick', play: k => {
      k.click({ f: 4500, q: 6, g: 0.6, dur: 0.006 });
      k.metal({ f: 3600, ratios: [1, 2.3], dur: 0.02, g: 0.12 });
    } },
  },
  pauseIn: {
    A: { name: 'Shutter down', desc: 'a heavy steel shutter muffling down onto concrete', play: k => {
      k.noise({ dur: 0.22, f: 2000, f2: 300, type: 'lowpass', q: 1, g: 0.6, a: 0.03 });
      k.thunk({ at: 0.2, f: 100, f2: 50, dur: 0.14, g: 0.8, send: 0.35 });
    } },
    B: { name: 'Clipboard down', desc: 'a clipboard set face down on a desk', play: k => {
      k.click({ f: 2600, q: 1.5, g: 0.4 });
      k.thunk({ f: 160, f2: 90, dur: 0.08, g: 0.7 });
      k.noise({ dur: 0.05, f: 1500, q: 0.7, g: 0.45 });
    } },
    C: { name: 'Screen dim', desc: 'a falling CRT tone over a faint mains hum', play: k => {
      k.tone({ f: 520, f2: 260, dur: 0.24, wave: 'triangle', lp: 1500, g: 0.45, a: 0.01 });
      k.tone({ f: 120, dur: 0.28, wave: 'sine', g: 0.2, a: 0.03 });
    } },
    D: { name: 'Key in', desc: 'a key slides into a lock and turns', play: k => {
      k.noise({ dur: 0.07, f: 3000, f2: 5000, q: 3, g: 0.5, a: 0.01 });
      k.click({ at: 0.09, f: 3000, q: 4, g: 0.55 });
      k.click({ at: 0.14, f: 2500, q: 4, g: 0.55 });
      k.thunk({ at: 0.14, f: 220, f2: 100, dur: 0.06, g: 0.5 });
    } },
  },
  pauseOut: {
    A: { name: 'Shutter up', desc: 'a steel shutter lifting, ending on a catch', play: k => {
      k.noise({ dur: 0.2, f: 300, f2: 2500, type: 'lowpass', q: 1, g: 0.5, a: 0.06 });
      k.click({ at: 0.24, f: 2200, q: 3, g: 0.6 });
      k.metal({ at: 0.24, f: 800, dur: 0.12, g: 0.12 });
    } },
    B: { name: 'Clipboard up', desc: 'a clip snaps and a page lifts', play: k => {
      k.click({ f: 3200, q: 3, g: 0.6 });
      k.metal({ f: 2600, ratios: [1, 2.1], dur: 0.04, g: 0.15 });
      k.noise({ at: 0.02, dur: 0.08, f: 2000, f2: 3500, q: 0.7, g: 0.5, a: 0.03 });
    } },
    C: { name: 'Screen wake', desc: 'a rising CRT tone, warming up', play: k => {
      k.tone({ f: 260, f2: 520, dur: 0.2, wave: 'triangle', lp: 1500, g: 0.5, a: 0.02 });
      k.noise({ dur: 0.18, f: 6000, type: 'highpass', g: 0.06, a: 0.05 });
    } },
    D: { name: 'Key out', desc: 'a key turned back and pulled out', play: k => {
      k.click({ f: 2500, q: 4, g: 0.55 });
      k.click({ at: 0.05, f: 3000, q: 4, g: 0.55 });
      k.noise({ at: 0.08, dur: 0.07, f: 5000, f2: 2800, q: 3, g: 0.5, a: 0.008 });
    } },
  },
};

/**
 * Loudness trims (linear gain) per recipe, so every sound peaks at about the
 * same level. Generated by scripts/sfx-calibrate.mjs; do not hand-edit.
 */
// @@TRIMS_START
export const TRIMS: Record<string, number> = {
  hover_A: 0.9003,
  hover_B: 0.6996,
  hover_C: 0.6481,
  hover_D: 0.5503,
  click_A: 0.344,
  click_B: 0.4172,
  click_C: 0.919,
  click_D: 0.4809,
  back_A: 0.5481,
  back_B: 1.5767,
  back_C: 0.7799,
  back_D: 1.7383,
  tab_A: 1.3653,
  tab_B: 1.0962,
  tab_C: 1.1473,
  tab_D: 0.7639,
  open_A: 0.6125,
  open_B: 1.0657,
  open_C: 0.5613,
  open_D: 0.3954,
  close_A: 0.3163,
  close_B: 0.5185,
  close_C: 0.6174,
  close_D: 0.5353,
  error_A: 0.3645,
  error_B: 0.3936,
  error_C: 0.2921,
  error_D: 0.7363,
  info_A: 0.4767,
  info_B: 0.6473,
  info_C: 0.8283,
  info_D: 0.6474,
  good_A: 0.4862,
  good_B: 0.6667,
  good_C: 0.8129,
  good_D: 0.5516,
  bad_A: 0.2805,
  bad_B: 0.4469,
  bad_C: 0.6429,
  bad_D: 0.2815,
  pickup_A: 1.14,
  pickup_B: 0.6199,
  pickup_C: 0.7586,
  pickup_D: 0.775,
  craft_A: 0.4321,
  craft_B: 0.6565,
  craft_C: 0.9217,
  craft_D: 0.5872,
  type_A: 0.9638,
  type_B: 0.9575,
  type_C: 0.8394,
  type_D: 0.8126,
  save_A: 0.3397,
  save_B: 0.4854,
  save_C: 0.842,
  save_D: 0.4075,
  slider_A: 2.407,
  slider_B: 1.7237,
  slider_C: 0.7116,
  slider_D: 1.8134,
  pauseIn_A: 0.3696,
  pauseIn_B: 0.5109,
  pauseIn_C: 0.7466,
  pauseIn_D: 0.7988,
  pauseOut_A: 1.5068,
  pauseOut_B: 1.0773,
  pauseOut_C: 0.7433,
  pauseOut_D: 2.0226,
};
// @@TRIMS_END

/**
 * Mix offset per event in dB, applied on top of the trims. Frequent, tiny
 * sounds (hover, typing, slider) sit lower; alerts sit at full level. The
 * calibration measures recipes with this offset switched off.
 */
export const EVENT_LEVEL_DB: Partial<Record<SfxEvent, number>> = {
  hover: -5, type: -7, slider: -5, tab: -2, pickup: -1,
};

/** Peak level, in dBFS, that every recipe is trimmed to at volume 1. */
export const TARGET_PEAK_DB = -9;

/** Longest any recipe rings, in seconds (including the room tail). */
export const MAX_DURATION = 1.8;

/**
 * Render one recipe into `dest` on `ctx`, starting at `when`.
 * The chain is: recipe -> (dry + concrete-room send) -> trim (x event mix level) -> 30 Hz DC-blocking high-pass -> dest.
 * Pass mix = false to skip EVENT_LEVEL_DB (calibration does this).
 */
export function renderRecipe(
  ctx: BaseAudioContext, dest: AudioNode, event: SfxEvent, variant: SfxVariant,
  when = ctx.currentTime, seed = (Math.random() * 2 ** 31) | 0, mix = true,
): void {
  const recipe = RECIPES[event]?.[variant];
  if (!recipe) return;
  const trim = ctx.createGain();
  const levelDb = mix ? EVENT_LEVEL_DB[event] ?? 0 : 0;
  trim.gain.value = (TRIMS[`${event}_${variant}`] ?? 1) * Math.pow(10, levelDb / 20);
  const hp = ctx.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.value = 30;
  hp.Q.value = 0.7;
  trim.connect(hp);
  hp.connect(dest);
  const conv = ctx.createConvolver();
  conv.normalize = false;
  conv.buffer = shared(ctx).room;
  conv.connect(trim);
  const kit = makeKit(ctx, trim, conv, when, seed, FAMILY_SEND[variant]);
  recipe.play(kit);
  // Let the graph be garbage-collected once the tail has passed.
  if (typeof AudioContext !== 'undefined' && ctx instanceof AudioContext) {
    setTimeout(() => { try { hp.disconnect(); conv.disconnect(); } catch { /* already gone */ } }, (when - ctx.currentTime + MAX_DURATION) * 1000 + 200);
  }
}

// ---------------------------------------------------------------------------
// Ardza Studios launch intro ("through the smoke")
// ---------------------------------------------------------------------------
//
// src/ui/intro.ts fires these cues from its animation clock; the game passes
// each one to sfx.introCue(). Every stinger sells the rocket launch first
// (ignition crackle and pops, a building roar with sub-bass, turbulence and
// shock-wave crackle, then a low-passed recede and a thunder tail), then adds
// its own musical logo moment. Each cue's sound is pre-shaped to the known
// gaps between cues, so the roar started at 'launch' already recedes after
// 'zip' without needing a further message.

export type IntroCue = 'ignite' | 'launch' | 'zip' | 'reveal' | 'clear' | 'end';

export const INTRO_CUES: IntroCue[] = ['ignite', 'launch', 'zip', 'reveal', 'clear', 'end'];

/**
 * When each cue fires, in seconds from the first frame. MUST match
 * INTRO_TIMELINE in src/ui/intro.ts (scripts/build-soundlab.mjs checks this).
 */
export const INTRO_TIMELINE: Record<IntroCue, number> = {
  ignite: 0.25, launch: 0.9, zip: 2.3, reveal: 2.7, clear: 5.5, end: 7.9,
};

/** The glint sweeps across the logo over this window (seconds). */
export const INTRO_GLINT: [number, number] = [5.5, 6.25];

/** Render length of the full stinger, with a short ring-out past the 7.9 s hand-over. */
export const INTRO_LENGTH = 8.4;

export const INTRO_CUE_LABELS: Record<IntroCue, string> = {
  ignite: 'Ignite', launch: 'Lift-off roar', zip: 'Zip out + thunder', reveal: 'Smoke / reveal', clear: 'Clear + glint', end: 'End',
};

export interface IntroStinger {
  name: string; desc: string; send: number;
  /** Per-cue balance in dB. */
  level?: Partial<Record<IntroCue, number>>;
  cues: Record<IntroCue, (k: Kit) => void>;
}

/** Launch flavour knobs shared by the four stingers. */
interface RoarStyle {
  /** Overall roar level. */
  g: number;
  /** Extra sub-bass level. */
  sub: number;
  /** Shock-wave crackle level. */
  crackle: number;
  /** tanh saturation amount. */
  drive: number;
  /** Brightest low-pass of the roar at full thrust. */
  bright: number;
  /** Synth engine (detuned saws) instead of pure noise turbulence. */
  synth?: boolean;
}

const ROAR: Record<SfxVariant, RoarStyle> = {
  A: { g: 1, sub: 0.9, crackle: 0.55, drive: 1.6, bright: 5200 },
  B: { g: 0.95, sub: 0.9, crackle: 0.45, drive: 1.4, bright: 4600 },
  C: { g: 0.85, sub: 0.7, crackle: 0.2, drive: 2.2, bright: 3800, synth: true },
  D: { g: 1.05, sub: 1.2, crackle: 0.5, drive: 3.0, bright: 3400 },
};

// Cue gaps (seconds): ignite -> launch 0.65, launch -> zip 1.4, zip -> reveal 0.4, reveal -> clear 2.8, clear -> end 2.4.

function ignite(k: Kit, st: RoarStyle) {
  // Igniter pops and crackle, then the flame catches with a whoomph.
  [0, 0.06, 0.13, 0.19, 0.3].forEach((at, i) => {
    k.click({ at: at + k.r(0, 0.02), f: k.r(900, 2600), q: 0.8, g: 0.5 + i * 0.08, dur: 0.012, pan: k.r(-0.4, 0.4) });
    k.thunk({ at, f: k.r(160, 240), f2: 70, dur: 0.07, g: 0.35 + i * 0.08 });
  });
  k.layer({ src: 'crackle', type: 'bandpass', q: 0.6, f: [[0, 2500], [0.6, 1800]], g: [[0, 0], [0.08, 0.5], [0.5, 0.7], [0.9, 0]], pan: -0.3 });
  k.layer({ src: 'crackle', type: 'bandpass', q: 0.6, f: [[0, 2200], [0.6, 1600]], g: [[0, 0], [0.1, 0.45], [0.5, 0.65], [0.9, 0]], pan: 0.3 });
  k.layer({ src: 'white', type: 'lowpass', q: 1, f: [[0, 300], [0.35, 1800], [0.9, 1200]], g: [[0, 0], [0.25, 0.3], [0.6, 0.35], [0.95, 0]], drive: st.drive });
  k.layer({ src: 'brown', type: 'lowpass', f: [[0, 120], [0.8, 200]], g: [[0, 0], [0.3, 0.35 * st.sub], [0.65, 0.5 * st.sub], [1.0, 0]] });
  k.thunk({ at: 0.32, f: 70, f2: 35, dur: 0.6, g: 0.5 * st.sub });
  if (st.synth) k.pad({ freqs: [33, 33.4], dur: 0.95, g: 0.35, a: 0.4, r: 0.3, wave: 'sawtooth', lp: 200, lp2: 500 });
}

function launch(k: Kit, st: RoarStyle) {
  // 0..1.4 s: thrust builds as it climbs; 1.4 s = zip (rocket leaves frame) -> low-pass recede, slower "doppler".
  const G = st.g;
  const env: [number, number][] = [[0, 0], [0.15, 0.3 * G], [0.7, 0.6 * G], [1.2, 0.95 * G], [1.4, 1.0 * G], [1.8, 0.55 * G], [2.8, 0.2 * G], [4.0, 0.05 * G], [4.4, 0]];
  const lpCurve: [number, number][] = [[0, 1800], [0.9, st.bright], [1.4, st.bright * 0.8], [2.0, 900], [3.0, 400], [4.4, 180]];
  const rate: [number, number][] = [[0, 1], [1.4, 1], [3.5, 0.7]];
  // Turbulence: two decorrelated noise beds for width.
  k.layer({ src: 'white', type: 'lowpass', q: 0.8, f: lpCurve, g: env.map(([t, v]) => [t, v * 0.55] as [number, number]), rate, drive: st.drive, pan: -0.45 });
  k.layer({ src: 'white', type: 'lowpass', q: 0.8, f: lpCurve, g: env.map(([t, v]) => [t, v * 0.55] as [number, number]), rate, drive: st.drive, pan: 0.45 });
  // Body: brown noise in the 80-500 Hz roar region.
  k.layer({ src: 'brown', type: 'lowpass', q: 1.2, f: [[0, 400], [1.4, 700], [2.6, 250], [4.4, 120]], g: env.map(([t, v]) => [t, v * 0.9] as [number, number]), rate, drive: st.drive * 0.8 });
  // Sub-bass: stays longest, the ground still shaking.
  k.layer({ src: 'brown', type: 'lowpass', q: 0.7, f: [[0, 90], [3.6, 60]], g: [[0, 0], [0.3, 0.45 * st.sub], [1.4, 0.95 * st.sub], [2.2, 0.45 * st.sub], [3.6, 0]] });
  k.pad({ freqs: [34], dur: 2.8, g: 0.35 * st.sub, a: 0.4, r: 1.4, wave: 'sine' });
  // Shock-wave crackle: strongest as it accelerates, gone once it recedes.
  if (st.crackle > 0) {
    for (const pan of [-0.5, 0.5]) {
      k.layer({ src: 'crackle', type: 'highpass', q: 0.5, f: [[0, 700], [1.4, 900], [2.2, 300]], g: [[0, 0], [0.3, 0.35 * st.crackle], [1.3, 0.9 * st.crackle], [2.0, 0.2 * st.crackle], [2.6, 0]], rate, pan });
    }
  }
  if (st.synth) {
    // 80s sci-fi engine: detuned saws rising in pitch with thrust, resonant filter sweep.
    k.pad({ freqs: [41.2, 41.7, 82.4], dur: 3.4, g: 0.5, a: 0.3, r: 1.8, wave: 'sawtooth', lp: 300, lp2: 2200, q: 6, detune: 18 });
    k.tone({ f: 110, f2: 330, glide: 1.4, dur: 2.2, wave: 'sawtooth', lp: 1400, g: 0.25, a: 0.3 });
    k.tone({ f: 111, f2: 333, glide: 1.4, dur: 2.2, wave: 'square', lp: 1100, g: 0.15, a: 0.3 });
  }
}

function zip(k: Kit, st: RoarStyle, thunder = 1) {
  // A fast airy whoosh as it leaves the frame, then a distant rolling thunder tail.
  k.layer({ src: 'white', type: 'bandpass', q: 1.5, f: [[0, 3500], [0.5, 700]], g: [[0, 0], [0.08, 0.35], [0.6, 0]], pan: 0.2 });
  k.layer({ src: 'brown', type: 'lowpass', q: 0.9, f: [[0, 260], [1.5, 140], [3.2, 70]], g: [[0, 0], [0.5, 0.5 * thunder], [1.2, 0.35 * thunder], [1.8, 0.3 * thunder], [2.7, 0]], drive: st.drive * 0.6 });
  [0.6, 1.3, 1.9].forEach((at, i) => k.noise({ at, dur: 0.8, f: 160 - i * 25, type: 'lowpass', q: 1, g: 0.35 * thunder / (i + 1), a: 0.25, pan: i % 2 ? 0.4 : -0.4 }));
}

function smoke(k: Kit, g = 1) {
  // Soft airy hiss of the smoke cloud, thinning out (2.7 -> ~7.2 s).
  k.layer({ src: 'white', type: 'bandpass', q: 0.7, f: [[0, 900], [2.0, 1400], [4.5, 2200]], g: [[0, 0], [0.8, 0.22 * g], [2.8, 0.18 * g], [4.5, 0]], pan: -0.3 });
  k.layer({ src: 'white', type: 'bandpass', q: 0.7, f: [[0, 1100], [2.0, 1700], [4.5, 2600]], g: [[0, 0], [1.0, 0.2 * g], [2.8, 0.16 * g], [4.5, 0]], pan: 0.3 });
}

/** The glint: a sweep of soft pings left to right across 5.5 -> 6.25 s. */
function glint(k: Kit, notes: number[], o: { g?: number; ratios?: number[]; dur?: number } = {}) {
  notes.forEach((m, i) => {
    const u = i / Math.max(1, notes.length - 1);
    k.metal({ at: 0.02 + u * 0.7, f: mtof(m), ratios: o.ratios ?? [1, 4.0], dur: o.dur ?? 0.7, g: (o.g ?? 0.12) * (1 - u * 0.3), pan: -0.8 + 1.6 * u });
  });
  k.noise({ at: 0.05, dur: 0.6, f: 7000, f2: 11000, type: 'bandpass', q: 1.5, g: 0.05, a: 0.25 });
}

const mtof = (m: number) => 440 * Math.pow(2, (m - 69) / 12);

export const INTRO_STINGERS: Record<SfxVariant, IntroStinger> = {
  A: {
    name: 'Realistic launch', send: 0.25,
    desc: 'NASA-style: igniter pops, a huge crackling roar that builds and then rolls away into the sky, smoke hiss, and a subtle warm pad that settles as the logo clears',
    cues: {
      ignite: k => ignite(k, ROAR.A),
      launch: k => launch(k, ROAR.A),
      zip: k => zip(k, ROAR.A, 1),
      reveal: k => {
        smoke(k, 1);
        k.pad({ at: 0.4, freqs: [53, 60, 65, 69].map(mtof), dur: 2.6, g: 0.18, a: 2.2, r: 0.3, wave: 'triangle', lp: 700, lp2: 1200 });
      },
      clear: k => {
        k.thunk({ f: 70, f2: 45, dur: 0.6, g: 0.45 });
        k.pad({ freqs: [48, 55, 64, 67, 72].map(mtof), dur: 2.4, g: 0.4, a: 0.15, r: 1.9, wave: 'triangle', lp: 1400, lp2: 700, detune: 5 });
        glint(k, [84, 88, 91, 96], { g: 0.07 });
      },
      end: () => {},
    },
  },
  B: {
    name: 'Cinematic', send: 0.35,
    desc: 'the full launch roar, then an orchestral string swell through the smoke and a brass, timpani and cymbal hit as the logo clears, with glockenspiel on the glint',
    cues: {
      ignite: k => ignite(k, ROAR.B),
      launch: k => {
        launch(k, ROAR.B);
        for (let i = 0; i < 10; i++) k.thunk({ at: 0.3 + i * 0.1, f: 90, f2: 65, dur: 0.16, g: 0.08 + i * 0.025 });
      },
      zip: k => zip(k, ROAR.B, 0.9),
      reveal: k => {
        smoke(k, 0.8);
        // Strings: A minor swell rising to the dominant, vibrato, slow bow.
        k.pad({ at: 0.2, freqs: [45, 57, 60, 64].map(mtof), dur: 1.6, g: 0.3, a: 1.2, r: 0.35, wave: 'sawtooth', lp: 1200, lp2: 2200, vib: 5.2, vibDepth: 9, detune: 8 });
        k.pad({ at: 1.5, freqs: [43, 55, 59, 62, 67].map(mtof), dur: 1.35, g: 0.38, a: 0.9, r: 0.15, wave: 'sawtooth', lp: 1500, lp2: 3000, vib: 5.5, vibDepth: 10, detune: 8 });
        for (let i = 0; i < 12; i++) k.thunk({ at: 2.0 + i * 0.065, f: 95, f2: 70, dur: 0.12, g: 0.06 + i * 0.03 });
      },
      clear: k => {
        // Brass + timpani + cymbal on C major, strings sustain.
        k.thunk({ f: 85, f2: 55, dur: 0.9, g: 0.85 });
        k.thunk({ at: 0.02, f: 65, f2: 45, dur: 1.0, g: 0.5 });
        k.noise({ dur: 2.0, f: 6500, type: 'highpass', g: 0.22, a: 0.004 });
        k.pad({ freqs: [36, 48, 55, 60, 64, 67].map(mtof), dur: 2.3, g: 0.6, a: 0.04, r: 1.8, wave: 'sawtooth', lp: 600, lp2: 2600, q: 1.1, detune: 6, vib: 5, vibDepth: 5 });
        k.pad({ freqs: [60, 64, 67, 72].map(mtof), dur: 2.3, g: 0.22, a: 0.3, r: 1.8, wave: 'sawtooth', lp: 2400, vib: 5.5, vibDepth: 9 });
        glint(k, [84, 88, 91, 96, 100], { g: 0.1, ratios: [1, 4.0, 10.1] });
      },
      end: () => {},
    },
  },
  C: {
    name: 'Retro synth', send: 0.3,
    desc: 'an 80s synth launch: detuned saw engine that rises in pitch with a resonant filter sweep over filtered noise, then a big analog chord that blooms through the smoke and an arpeggio sparkle on the glint',
    cues: {
      ignite: k => {
        ignite(k, ROAR.C);
        k.tone({ at: 0.05, f: 1200, f2: 300, glide: 0.3, dur: 0.3, wave: 'square', lp: 2500, g: 0.12 });
      },
      launch: k => launch(k, ROAR.C),
      zip: k => {
        zip(k, ROAR.C, 0.7);
        k.tone({ f: 1800, f2: 200, glide: 0.6, dur: 0.6, wave: 'sawtooth', lp: 3000, g: 0.15, pan: 0.3 });
      },
      reveal: k => {
        smoke(k, 0.7);
        k.pad({ at: 0.3, freqs: [50, 57, 62, 65, 69].map(mtof), dur: 2.55, g: 0.4, a: 2.0, r: 0.2, wave: 'sawtooth', lp: 300, lp2: 2400, q: 4, detune: 14 });
      },
      clear: k => {
        k.thunk({ f: 110, f2: 45, dur: 0.4, g: 0.7 });
        k.noise({ dur: 0.25, f: 4000, q: 0.6, g: 0.2 });
        k.pad({ freqs: [38, 50, 57, 61, 64, 69].map(mtof), dur: 2.3, g: 0.55, a: 0.02, r: 1.9, wave: 'sawtooth', lp: 3500, lp2: 600, q: 3, detune: 16 });
        [74, 78, 81, 85, 86, 90, 93, 97].forEach((m, i) =>
          k.tone({ at: 0.02 + i * 0.09, f: mtof(m), dur: 0.1, wave: 'square', lp: 4000, g: 0.08, pan: -0.8 + 0.23 * i }));
      },
      end: () => {},
    },
  },
  D: {
    name: 'Dark and gritty', send: 0.4,
    desc: 'a heavy, saturated roar with extra sub, a low ominous drone that hangs in the smoke, and a cold metallic hit on clear that rings out into the prison menu',
    cues: {
      ignite: k => ignite(k, ROAR.D),
      launch: k => launch(k, ROAR.D),
      zip: k => zip(k, ROAR.D, 1.2),
      reveal: k => {
        smoke(k, 0.9);
        k.pad({ at: 0.2, freqs: [26, 33, 38].map(mtof), dur: 2.7, g: 0.5, a: 1.8, r: 0.2, wave: 'sawtooth', lp: 160, lp2: 520, q: 2, detune: 12 });
        [86, 87].forEach((m, i) => k.tone({ at: 0.8 + i * 0.4, f: mtof(m), dur: 1.8, wave: 'sine', g: 0.035, a: 1.0, vib: 0.6 + i * 0.3, vibDepth: 5 }));
        k.noise({ at: 2.2, dur: 0.6, f: 300, f2: 2500, type: 'bandpass', q: 1, g: 0.18, a: 0.55 });
      },
      clear: k => {
        k.thunk({ f: 60, f2: 32, dur: 1.0, g: 0.9 });
        k.noise({ dur: 0.12, f: 1500, type: 'lowpass', g: 0.5 });
        k.metal({ f: 140, ratios: [1, 2.76, 5.4, 8.93, 13.3], dur: 2.2, g: 0.45, send: 0.55 });
        k.metal({ at: 0.01, f: 410, ratios: [1, 2.32, 4.25], dur: 1.2, g: 0.15 });
        k.pad({ freqs: [26, 38].map(mtof), dur: 2.3, g: 0.35, a: 0.05, r: 2.0, wave: 'sawtooth', lp: 400, lp2: 140, detune: 10 });
        glint(k, [88, 91, 95, 98], { g: 0.06, ratios: [1, 2.76, 5.4], dur: 0.5 });
      },
      end: () => {},
    },
  },
};

/**
 * Level trims per stinger so every full stinger peaks at INTRO_PEAK_DB.
 * Generated by scripts/sfx-calibrate.mjs; do not hand-edit.
 */
// @@INTRO_TRIMS_START
export const INTRO_TRIMS: Record<string, number> = {
  A: 0.2889,
  B: 0.2927,
  C: 0.2544,
  D: 0.1726,
};
// @@INTRO_TRIMS_END

/** The intro may be louder than UI sounds. */
export const INTRO_PEAK_DB = -6;

/** Play one intro cue now (or at `when`), with the hall reverb, into `dest`. */
export function renderIntroCue(
  ctx: BaseAudioContext, dest: AudioNode, cue: IntroCue, variant: SfxVariant,
  when = ctx.currentTime, seed = (Math.random() * 2 ** 31) | 0,
): void {
  const st = INTRO_STINGERS[variant];
  if (!st || !st.cues[cue]) return;
  const trim = ctx.createGain();
  trim.gain.value = (INTRO_TRIMS[variant] ?? 1) * Math.pow(10, (st.level?.[cue] ?? 0) / 20);
  const hp = ctx.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.value = 22;
  trim.connect(hp);
  hp.connect(dest);
  const conv = ctx.createConvolver();
  conv.normalize = false;
  conv.buffer = shared(ctx).hall;
  conv.connect(trim);
  st.cues[cue](makeKit(ctx, trim, conv, when, seed, st.send));
}

/** Schedule the whole stinger on INTRO_TIMELINE, t = 0 at `when` (previews and offline renders). */
export function renderIntro(
  ctx: BaseAudioContext, dest: AudioNode, variant: SfxVariant, when = ctx.currentTime, seed = 7,
): void {
  INTRO_CUES.forEach((c, i) => renderIntroCue(ctx, dest, c, variant, when + INTRO_TIMELINE[c], seed + i));
}
