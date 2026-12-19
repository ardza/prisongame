// Greywater trailer score: instruments.
// Every function renders one musical event into a stem: { dry: Stereo, send: Stereo }.
// `send` is the amount fed to that stem's hall reverb.

import {
  SR, rng, mtof, Biquad, sweep, filt, noise, pink, brown, drift, envPerc, saturate,
  fadeEdges, addMono, addStereo, panGains, clamp, convolve, Stereo,
} from './dsp.mjs';

const TAU = Math.PI * 2;
let seedCounter = 1000;
const nextSeed = () => (seedCounter = (seedCounter * 1103515245 + 12345) >>> 0);

/** Put a stereo signal into a stem (dry plus reverb send). */
export function place(stem, L, R, t, gain = 1, send = 0.3) {
  addStereo(stem.dry, L, R, t, gain);
  if (send > 0) addStereo(stem.send, L, R, t, gain * send);
}
export function placeMono(stem, x, t, gain = 1, pan = 0, send = 0.3) {
  addMono(stem.dry, x, t, gain, pan);
  if (send > 0) addMono(stem.send, x, t, gain * send, pan);
}

// ---------------------------------------------------------------------------
// Strings
// ---------------------------------------------------------------------------

/**
 * One string-section note: many detuned band-limited saws with slow, individually
 * phased vibrato and pitch drift, spread across the stereo field, a dynamic
 * low-pass that opens with bow pressure, and a bow-noise (rosin) layer.
 */
export function stringNote(stem, o) {
  const {
    t, dur, midi, vel = 0.5, voices = 7, detune = 12, attack = 0.5, release = 0.9,
    bright = 1, vib = 0.0055, pan = 0, spread = 0.7, send = 0.4, tremolo = 0, swell = 0,
    bow = 1, short = false, seed = nextSeed(), cutoffMax = 12000,
  } = o;
  const r = rng(seed);
  const f0 = mtof(midi);
  const n = Math.floor((dur + release) * SR);
  const L = new Float32Array(n), R = new Float32Array(n);
  const vg = 1 / Math.sqrt(voices);
  for (let v = 0; v < voices; v++) {
    const det = voices > 1 ? ((v / (voices - 1)) - 0.5) * 2 * detune + (r() - 0.5) * 4 : 0;
    const fv = f0 * Math.pow(2, det / 1200);
    const vr = 4.4 + r() * 1.4, vph = r() * TAU;
    const dr = 0.07 + r() * 0.2, dph = r() * TAU;
    const vibOn = short ? 0 : 1;
    const [gl, gr] = panGains(pan + (voices > 1 ? ((v / (voices - 1)) - 0.5) * 2 * spread : 0) * (v % 2 ? 1 : -1));
    let ph = r();
    const dt0 = fv / SR;
    for (let i = 0; i < n; i++) {
      const tt = i / SR;
      const vibAmt = vibOn * vib * Math.min(1, Math.max(0, (tt - 0.25) / 0.8));
      const ratio = 1 + vibAmt * Math.sin(TAU * vr * tt + vph) + 0.0012 * Math.sin(TAU * dr * tt + dph);
      const dt = dt0 * ratio;
      let s = 2 * ph - 1;
      if (ph < dt) { const x = ph / dt; s -= x + x - x * x - 1; } else if (ph > 1 - dt) { const x = (ph - 1) / dt; s -= x * x + x + x + 1; }
      ph += dt; if (ph >= 1) ph -= 1;
      L[i] += s * gl * vg; R[i] += s * gr * vg;
    }
  }
  // Amplitude envelope.
  const env = new Float32Array(n);
  const A = Math.max(1, attack * SR), H = dur * SR, Rl = release * SR;
  for (let i = 0; i < n; i++) {
    let e;
    if (short) {
      e = (i < A ? i / A : 1) * Math.exp(-Math.max(0, i - A) / (dur * SR * 0.45));
      if (i > H) e *= Math.max(0, 1 - (i - H) / Rl);
    } else {
      e = i < A ? Math.sin((i / A) * Math.PI / 2) ** 2 : 1;
      e *= 1 + swell * Math.min(1, i / H);
      if (i > H) { const x = Math.min(1, (i - H) / Rl); e *= (1 - x) * (1 - x); }
    }
    if (tremolo > 0) e *= 1 - tremolo * 0.5 * (1 + Math.sin(TAU * 11.5 * i / SR + Math.sin(TAU * 0.7 * i / SR)));
    env[i] = e;
  }
  // Dynamic low-pass (two cascaded 12 dB stages per channel).
  const fl = [new Biquad('lp', 1000, 0.6), new Biquad('lp', 1000, 0.6)];
  const fr = [new Biquad('lp', 1000, 0.6), new Biquad('lp', 1000, 0.6)];
  const hp = [new Biquad('hp', Math.max(30, f0 * 0.6), 0.7), new Biquad('hp', Math.max(30, f0 * 0.6), 0.7)];
  const swellMax = 1 + swell;
  for (let i = 0; i < n; i++) {
    if ((i & 31) === 0) {
      const pressure = clamp(env[i] / swellMax, 0, 1);
      const fc = Math.min(cutoffMax, 500 + f0 * 1.5 + (short ? 7000 : 5600) * bright * (0.35 + 0.65 * vel) * pressure);
      fl[0].set('lp', fc, 0.6); fl[1].set('lp', fc * 1.2, 0.6); fr[0].set('lp', fc, 0.6); fr[1].set('lp', fc * 1.2, 0.6);
    }
    L[i] = hp[0].p(fl[1].p(fl[0].p(L[i]))) * env[i];
    R[i] = hp[1].p(fr[1].p(fr[0].p(R[i]))) * env[i];
  }
  // Bow / rosin noise: a scrape at the attack, then a faint constant hiss.
  if (bow > 0) {
    const nz = noise(n, r);
    const bp1 = new Biquad('bp', Math.min(7000, 1800 + f0 * 3), 0.9), bp2 = new Biquad('bp', Math.min(9000, 3500 + f0 * 4), 1.2);
    const bowAtk = short ? 0.03 : Math.min(0.35, attack * 0.6);
    for (let i = 0; i < n; i++) {
      const tt = i / SR;
      const scrape = Math.exp(-Math.pow((tt - bowAtk * 0.6) / (bowAtk + 0.01), 2)) * (short ? 1.4 : 1);
      const g = (0.05 * scrape + 0.012) * bow * env[i] * (short ? 1 : 1) + (short ? 0 : 0.03 * scrape * bow);
      const x = (bp1.p(nz[i]) + 0.5 * bp2.p(nz[i])) * g;
      L[i] += x; R[i] += x * 0.8;
    }
  }
  fadeEdges(L, 0.002, 0.02); fadeEdges(R, 0.002, 0.02);
  place(stem, L, R, t, vel * 0.5, send);
}

// ---------------------------------------------------------------------------
// Low brass "braam"
// ---------------------------------------------------------------------------

/** Stacked detuned saws, a pitch scoop, distortion, and a low-pass that blooms open and closes. */
export function braam(stem, { t, root = 26, vel = 1, dur = 3.5, send = 0.45, seed = nextSeed(), minor = false }) {
  const r = rng(seed);
  const n = Math.floor((dur + 1.2) * SR);
  const notes = [root, root + 12, root + 19, root + 24, root + (minor ? 27 : 31)];
  const amps = [0.55, 1.0, 0.75, 0.6, 0.25 * vel];
  const out = [new Float32Array(n), new Float32Array(n)];
  for (let ch = 0; ch < 2; ch++) {
    const raw = new Float32Array(n);
    notes.forEach((m, k) => {
      const f = mtof(m);
      for (let v = 0; v < 5; v++) {
        const det = (v - 2) * 7 + (r() - 0.5) * 5;
        let ph = r();
        for (let i = 0; i < n; i++) {
          const tt = i / SR;
          const scoop = Math.pow(2, (-0.45 * Math.exp(-tt / 0.05) + det / 100) / 12);
          const dt = f * scoop / SR;
          let s = 2 * ph - 1;
          if (ph < dt) { const x = ph / dt; s -= x + x - x * x - 1; } else if (ph > 1 - dt) { const x = (ph - 1) / dt; s -= x * x + x + x + 1; }
          ph += dt; if (ph >= 1) ph -= 1;
          raw[i] += s * amps[k] * 0.2;
        }
      }
    });
    // Brass "blat": filter opens fast with the bloom, then closes over the decay.
    const fcFn = (tt) => {
      const open = 1 - Math.exp(-tt / 0.06);
      const close = Math.exp(-Math.max(0, tt - 0.25) / (dur * 0.45));
      return 140 + (450 + 2400 * vel) * open * (0.25 + 0.75 * close);
    };
    sweep(raw, 'lp', fcFn, 1.1);
    saturate(raw, 2.2 + vel);
    sweep(raw, 'lp', (tt) => fcFn(tt) * 1.8 + 200, 0.7);
    filt(raw, 'hp', 32, 0.7);
    filt(raw, 'peak', 300, 0.9, -4);
    const A = 0.012 * SR, H = dur * SR;
    for (let i = 0; i < n; i++) {
      let e = i < A ? i / A : Math.exp(-(i - A) / (dur * SR * 0.55));
      if (i > H) e *= Math.max(0, 1 - (i - H) / (1.2 * SR));
      raw[i] *= e;
    }
    out[ch] = raw;
  }
  // Clean sub under the braam.
  const sub = new Float32Array(n);
  const fs = mtof(root + 12);
  let ph = 0;
  for (let i = 0; i < n; i++) {
    ph += TAU * fs * (1 + 0.04 * Math.exp(-i / SR / 0.05)) / SR;
    sub[i] = Math.sin(ph) * Math.exp(-i / (SR * dur * 0.5)) * Math.min(1, i / (0.01 * SR));
  }
  for (let i = 0; i < n; i++) { out[0][i] += sub[i] * 0.35; out[1][i] += sub[i] * 0.35; }
  fadeEdges(out[0], 0.001, 0.05); fadeEdges(out[1], 0.001, 0.05);
  place(stem, out[0], out[1], t, 0.55 * vel, send);
}

// ---------------------------------------------------------------------------
// Percussion
// ---------------------------------------------------------------------------

/** Taiko or tom: pitched sine with a fast drop, two body modes, a noise skin and a stick click. */
export function drum(stem, { t, f = 58, vel = 1, decay = 0.9, pan = 0, send = 0.3, seed = nextSeed(), skin = 1 }) {
  const r = rng(seed);
  const n = Math.floor((decay * 1.6 + 0.05) * SR);
  const x = new Float32Array(n);
  let p1 = 0, p2 = 0, p3 = 0;
  for (let i = 0; i < n; i++) {
    const tt = i / SR;
    const bend = 1 + 1.3 * Math.exp(-tt / 0.016) + 0.12 * Math.exp(-tt / 0.12);
    p1 += TAU * f * bend / SR; p2 += TAU * f * 1.59 * bend / SR; p3 += TAU * f * 2.31 * bend / SR;
    // Punch: a hotter first 40 ms over a shorter body tail, so fast grooves do not smear the sub.
    x[i] = (1 + 0.8 * Math.exp(-tt / 0.035)) * Math.sin(p1) * Math.exp(-tt / (decay * 0.34))
      + 0.35 * Math.sin(p2) * Math.exp(-tt / (decay * 0.16))
      + 0.15 * Math.sin(p3) * Math.exp(-tt / (decay * 0.07));
  }
  const nz = noise(n, r);
  const sk = Float32Array.from(nz);
  filt(sk, 'bp', 420 + f * 3, 0.8);
  const st = Float32Array.from(nz);
  filt(st, 'hp', 2400, 0.7);
  for (let i = 0; i < n; i++) {
    const tt = i / SR;
    x[i] += skin * (0.9 * sk[i] * Math.exp(-tt / 0.045) + 0.35 * st[i] * Math.exp(-tt / 0.004));
    x[i] *= Math.min(1, i / 24);
  }
  saturate(x, 1.4);
  fadeEdges(x, 0.0005, 0.03);
  placeMono(stem, x, t, 0.8 * vel, pan, send);
}

/** A section of taiko players: two or three drums a few ms apart. */
export function taikoEnsemble(stem, { t, vel = 1, f = 52, count = 3, send = 0.35 }) {
  for (let k = 0; k < count; k++) {
    drum(stem, { t: t + k * 0.007 + (k ? 0.003 : 0), f: f * (1 + k * 0.07), vel: vel * (k ? 0.65 : 1), decay: 1.1 - k * 0.15, pan: [0, -0.45, 0.45][k % 3], send });
  }
}

/** Col-legno / wood tick: a resonant click. */
export function tick(stem, { t, vel = 0.6, pitch = 1, pan = 0, send = 0.2, seed = nextSeed() }) {
  const r = rng(seed);
  const n = Math.floor(0.09 * SR);
  const nz = noise(n, r);
  const a = Float32Array.from(nz), b = Float32Array.from(nz);
  filt(a, 'bp', 2600 * pitch, 3);
  filt(b, 'bp', 820 * pitch, 6);
  const x = new Float32Array(n);
  let ph = 0;
  for (let i = 0; i < n; i++) {
    const tt = i / SR;
    ph += TAU * 1580 * pitch / SR;
    x[i] = a[i] * Math.exp(-tt / 0.006) * 1.6 + b[i] * Math.exp(-tt / 0.018) * 2.2 + 0.12 * Math.sin(ph) * Math.exp(-tt / 0.025);
  }
  fadeEdges(x, 0.0003, 0.01);
  placeMono(stem, x, t, vel * 1.4, pan, send);
}

/** Heartbeat-like sub pulse: lub-dub. */
export function heartbeat(stem, { t, vel = 1, send = 0.05 }) {
  for (const [dt, g, f] of [[0, 1, 56], [0.27, 0.62, 50]]) {
    const n = Math.floor(0.35 * SR);
    const x = new Float32Array(n);
    let ph = 0;
    for (let i = 0; i < n; i++) {
      const tt = i / SR;
      ph += TAU * f * (1 + 0.6 * Math.exp(-tt / 0.02)) / SR;
      x[i] = Math.sin(ph) * Math.exp(-tt / 0.07) * Math.min(1, tt / 0.004);
    }
    saturate(x, 1.8);
    filt(x, 'lp', 160, 0.7);
    placeMono(stem, x, t + dt, vel * g * 0.9, 0, send);
  }
}

// ---------------------------------------------------------------------------
// Felt piano
// ---------------------------------------------------------------------------

/**
 * Modal felt piano: inharmonic partials (stiff-string stretch), two slightly
 * detuned strings per partial for beating, two-stage decay, a soft felt
 * roll-off that opens with velocity, and a hammer thump.
 */
export function piano(stem, { t, midi, vel = 0.5, dur = 4, send = 0.55, pan, seed = nextSeed() }) {
  const r = rng(seed);
  const f0 = mtof(midi);
  const B = 0.00008 * Math.pow(f0 / 130, 0.6);
  const T0 = clamp(9 * Math.pow(130 / f0, 0.55), 1.8, 16);
  const rel = 0.35;
  const n = Math.floor((Math.min(dur, T0 * 1.3) + rel) * SR);
  const x = new Float32Array(n);
  const H = Math.floor(dur * SR);
  const felt = 700 + 2600 * vel * vel;
  for (let k = 1; k <= 18; k++) {
    const fk = f0 * k * Math.sqrt(1 + B * k * k);
    if (fk > 12000) break;
    const amp = (1 / Math.pow(k, 1.05)) / (1 + Math.pow(fk / felt, 2)) * (k === 1 ? 0.8 : 1);
    if (amp < 1e-4) continue;
    const tk = T0 / (1 + 0.32 * (k - 1) + fk / 2500);
    const k1 = 6.91 / (tk * 0.35), k2 = 6.91 / tk;
    const det = (0.25 + r() * 0.5) / 1200 * Math.LN2;
    const fa = fk * (1 + det), fb = fk * (1 - det);
    let pa = r() * TAU, pb = pa;
    const da = TAU * fa / SR, db = TAU * fb / SR;
    for (let i = 0; i < n; i++) {
      const tt = i / SR;
      let e = 0.6 * Math.exp(-tt * k1) + 0.4 * Math.exp(-tt * k2);
      if (i > H) e *= Math.exp(-(i - H) / (rel * SR * 0.25));
      x[i] += amp * e * (Math.sin(pa) + Math.sin(pb)) * 0.5;
      pa += da; pb += db;
    }
  }
  // Soft felt attack and hammer thump.
  const A = Math.floor((0.004 + 0.006 * (1 - vel)) * SR);
  for (let i = 0; i < A && i < n; i++) x[i] *= i / A;
  const th = noise(Math.floor(0.06 * SR), r);
  filt(th, 'lp', 300 + vel * 900, 0.7);
  filt(th, 'hp', 60, 0.7);
  for (let i = 0; i < th.length && i < n; i++) x[i] += th[i] * Math.exp(-i / SR / 0.012) * 0.35 * vel;
  fadeEdges(x, 0.0005, 0.03);
  const p = pan ?? clamp((midi - 60) / 30, -0.6, 0.6);
  placeMono(stem, x, t, 0.32 * (0.3 + 0.7 * vel), p, send);
}

// ---------------------------------------------------------------------------
// FX
// ---------------------------------------------------------------------------

export function subDrop(stem, { t, f0 = 95, f1 = 27, dur = 2.6, vel = 1, send = 0.05 }) {
  const n = Math.floor((dur + 0.4) * SR);
  const x = new Float32Array(n);
  let ph = 0;
  for (let i = 0; i < n; i++) {
    const tt = i / SR;
    const f = f1 + (f0 - f1) * Math.exp(-tt / (dur * 0.28));
    ph += TAU * f / SR;
    x[i] = Math.sin(ph) * Math.min(1, tt / 0.003) * Math.exp(-tt / (dur * 0.42));
  }
  saturate(x, 2.0);
  filt(x, 'lp', 220, 0.7);
  filt(x, 'hp', 22, 0.7);
  fadeEdges(x, 0.0005, 0.2);
  placeMono(stem, x, t, vel * 0.85, 0, send);
}

/** Noise sweep + rising detuned saws + Shepard tone, with accelerating tremolo. Ends exactly at t. */
export function riser(stem, { t, len = 4, vel = 1, send = 0.35, root = 38, seed = nextSeed() }) {
  const r = rng(seed);
  const n = Math.floor(len * SR);
  const out = [new Float32Array(n), new Float32Array(n)];
  const shape = (i) => Math.pow(i / n, 2.3);
  for (let ch = 0; ch < 2; ch++) {
    const nz = noise(n, r);
    sweep(nz, 'bp', (tt) => 350 * Math.pow(26, Math.pow(tt / len, 1.6)), 1.4);
    for (let i = 0; i < n; i++) out[ch][i] += nz[i] * 0.9;
  }
  // Rising saws (two octaves).
  const saw = new Float32Array(n);
  for (let v = 0; v < 4; v++) {
    let ph = r();
    const det = (v - 1.5) * 9;
    for (let i = 0; i < n; i++) {
      const f = mtof(root) * Math.pow(4, Math.pow(i / n, 1.4)) * Math.pow(2, det / 1200);
      const dt = f / SR;
      let s = 2 * ph - 1;
      if (ph < dt) { const x = ph / dt; s -= x + x - x * x - 1; } else if (ph > 1 - dt) { const x = (ph - 1) / dt; s -= x * x + x + x + 1; }
      ph += dt; if (ph >= 1) ph -= 1;
      saw[i] += s * 0.12;
    }
  }
  sweep(saw, 'lp', (tt) => 300 + 5000 * Math.pow(tt / len, 2), 1.5);
  // Shepard tone: octave-spaced sines rising 1.5 octaves under a fixed bell curve.
  const shep = new Float32Array(n);
  const phs = new Float64Array(9);
  for (let i = 0; i < n; i++) {
    const p = 1.5 * (i / n);
    let s = 0;
    for (let k = 0; k < 9; k++) {
      let oct = (k + p) % 9;
      const f = 30 * Math.pow(2, oct);
      const w = Math.exp(-Math.pow((Math.log2(f) - Math.log2(500)) / 1.4, 2));
      phs[k] += TAU * f / SR;
      s += Math.sin(phs[k]) * w;
    }
    shep[i] = s * 0.18;
  }
  let trem = 0;
  for (let i = 0; i < n; i++) {
    const x = i / n;
    trem += TAU * (3 + 15 * x * x) / SR;
    const am = 1 - 0.3 * x * (0.5 + 0.5 * Math.sin(trem));
    const e = shape(i) * am;
    out[0][i] = (out[0][i] + saw[i] + shep[i]) * e;
    out[1][i] = (out[1][i] + saw[i] * 0.95 + shep[i]) * e;
  }
  fadeEdges(out[0], 0.01, 0.004); fadeEdges(out[1], 0.01, 0.004);
  place(stem, out[0], out[1], t - len, 0.5 * vel, send);
}

/** Moving air: band-passed noise that sweeps up and down while panning across. t is the peak. */
export function whoosh(stem, { t, len = 1.3, vel = 1, panFrom = -0.8, panTo = 0.8, send = 0.3, seed = nextSeed() }) {
  const r = rng(seed);
  const n = Math.floor(len * SR), pk = 0.7;
  const x = pink(n, r);
  sweep(x, 'bp', (tt) => { const u = tt / len; return u < pk ? 250 + 2600 * Math.pow(u / pk, 2) : 2850 - 2100 * ((u - pk) / (1 - pk)); }, 1.3);
  const lo = brown(n, r);
  filt(lo, 'lp', 260, 0.7);
  const L = new Float32Array(n), R = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const u = i / n;
    const e = u < pk ? Math.pow(u / pk, 2.5) : Math.pow(1 - (u - pk) / (1 - pk), 1.6);
    const [gl, gr] = panGains(panFrom + (panTo - panFrom) * u);
    const s = (x[i] * 3 + lo[i] * 0.4) * e;
    L[i] = s * gl; R[i] = s * gr;
  }
  place(stem, L, R, t - len * pk, 0.55 * vel, send);
}

/** Inharmonic struck metal (cell door, steel bar): partial bank plus impact noise and a low door-mass thud. */
export function metal(stem, { t, f = 140, vel = 1, decay = 2.4, send = 0.45, seed = nextSeed(), bright = 1, thud = 1 }) {
  const r = rng(seed);
  const n = Math.floor((decay * 1.2 + 0.1) * SR);
  const ratios = [1, 1.47, 2.09, 2.56, 3.31, 4.12, 5.43, 6.79, 8.21, 10.3, 13.1, 16.4];
  const out = [new Float32Array(n), new Float32Array(n)];
  for (let ch = 0; ch < 2; ch++) {
    const x = out[ch];
    ratios.forEach((rt, k) => {
      const fk = f * rt * (1 + (r() - 0.5) * 0.03);
      if (fk > 15000) return;
      const a = (1 / (1 + 0.45 * k)) * (k > 5 ? bright : 1);
      const d = decay / (1 + 0.38 * k);
      const beat = 0.6 + r() * 2;
      let ph = r() * TAU;
      for (let i = 0; i < n; i++) {
        const tt = i / SR;
        ph += TAU * fk / SR;
        x[i] += Math.sin(ph) * a * Math.exp(-tt / (d * 0.45)) * (0.85 + 0.15 * Math.cos(TAU * beat * tt));
      }
    });
    const nz = noise(n, r);
    const hp = Float32Array.from(nz);
    filt(hp, 'hp', 1800, 0.7);
    for (let i = 0; i < n; i++) x[i] += hp[i] * Math.exp(-i / SR / 0.025) * 0.9 * bright;
  }
  if (thud > 0) {
    let ph = 0;
    for (let i = 0; i < Math.min(n, 0.5 * SR); i++) {
      const tt = i / SR;
      ph += TAU * 58 * (1 + 0.5 * Math.exp(-tt / 0.02)) / SR;
      const s = Math.sin(ph) * Math.exp(-tt / 0.09) * thud * 1.4;
      out[0][i] += s; out[1][i] += s;
    }
  }
  for (const x of out) { saturate(x, 1.3); fadeEdges(x, 0.0004, 0.05); }
  place(stem, out[0], out[1], t, 0.16 * vel, send);
}

/** Reversed reverb swell that ends exactly at t. src is a mono source rendered by the caller. */
export function reverseSwell(stem, hall, { t, len = 2, vel = 1, src, send = 0.15 }) {
  const wet = convolve((() => { const s = new Stereo(src.length + hall.irL.length); s.L.set(src); s.R.set(src); return s; })(), hall.prep);
  // Keep the louder part of the tail (just after the source), reverse it.
  const keep = Math.min(wet.n, Math.floor(len * SR));
  const L = new Float32Array(keep), R = new Float32Array(keep);
  for (let i = 0; i < keep; i++) { L[keep - 1 - i] = wet.L[i]; R[keep - 1 - i] = wet.R[i]; }
  // Swell shape and a clean end.
  for (let i = 0; i < keep; i++) { const u = i / keep; const e = Math.pow(u, 1.5); L[i] *= e; R[i] *= e; }
  fadeEdges(L, 0.02, 0.006); fadeEdges(R, 0.02, 0.006);
  place(stem, L, R, t - keep / SR, vel, send);
}

/** Crash-like noise source for reverse swells. */
export function cymbalSource(len, seed = nextSeed()) {
  const r = rng(seed);
  const n = Math.floor(len * SR);
  const x = noise(n, r);
  filt(x, 'hp', 3000, 0.7);
  filt(x, 'peak', 6000, 1, 4);
  for (let i = 0; i < n; i++) x[i] *= Math.exp(-i / SR / (len * 0.3));
  return x;
}

/** Wind bed: two drifting band-passed noise layers with gusts. */
export function wind(stem, { t, dur, vel = 1, send = 0.1, seed = nextSeed() }) {
  const r = rng(seed);
  const n = Math.floor(dur * SR);
  const out = [new Float32Array(n), new Float32Array(n)];
  for (let ch = 0; ch < 2; ch++) {
    const x = pink(n, r), y = noise(n, r);
    const d1 = drift(n, r, 0.35), d2 = drift(n, r, 0.18), g = drift(n, r, 0.25);
    const b1 = new Biquad('bp', 500, 1.8), b2 = new Biquad('bp', 1800, 6);
    for (let i = 0; i < n; i++) {
      if ((i & 63) === 0) { b1.set('bp', 700 + 350 * d1[i], 1.6); b2.set('bp', 1500 + 500 * d2[i], 7); }
      const gust = 0.55 + 0.45 * g[i];
      out[ch][i] = (b1.p(x[i]) * 2.2 + b2.p(y[i]) * 0.35 * Math.max(0, d2[i])) * gust;
    }
    const F = Math.min(n / 2, 1.5 * SR);
    for (let i = 0; i < F; i++) { out[ch][i] *= i / F; out[ch][n - 1 - i] *= i / F; }
  }
  place(stem, out[0], out[1], t, 0.5 * vel, send);
}

/** Shaker / hat tick: bright noise burst for the high end of the percussion groove. */
export function shaker(stem, { t, vel = 0.5, pan = 0, send = 0.2, seed = nextSeed() }) {
  const r = rng(seed);
  const n = Math.floor(0.09 * SR);
  const x = noise(n, r);
  filt(x, 'hp', 5500, 0.7);
  filt(x, 'peak', 9000, 0.8, 4);
  for (let i = 0; i < n; i++) { const tt = i / SR; x[i] *= Math.min(1, tt / 0.004) * Math.exp(-Math.max(0, tt - 0.004) / 0.022); }
  fadeEdges(x, 0.0005, 0.01);
  placeMono(stem, x, t, 0.11 * vel, pan, send);
}

/** Forward crash cymbal: decorrelated noise layers with a slow dark decay. */
export function crash(stem, { t, vel = 1, len = 3.5, send = 0.4 }) {
  const a = cymbalSource(len), b = cymbalSource(len);
  for (const x of [a, b]) { sweep(x, 'lp', (tt) => 6000 + 10000 * Math.exp(-tt / 0.6), 0.7); fadeEdges(x, 0.001, 0.3); }
  place(stem, a, b, t, 0.22 * vel, send);
}

/**
 * A played legato phrase on a string section: one continuous bow stream per
 * voice instead of separate notes. Pitch glides into each new note (portamento,
 * longer for wider leaps), the level dips briefly at each bow change with a
 * rosin scrape, vibrato stops during the shift and blooms again after a
 * per-note delay, and long notes swell slightly. Timing, velocity and vibrato
 * are humanised per note by the caller-provided seed.
 * notes: [{ t, dur, midi, vel }] (absolute times, contiguous or overlapping).
 */
export function legatoLine(stem, notes, o = {}) {
  const {
    voices = 6, detune = 8, attack = 0.14, release = 0.7, bright = 1, vib = 0.0075, pan = 0,
    spread = 0.45, send = 0.5, seed = nextSeed(), humanize = 1, cutoffMax = 12000, bow = 1,
  } = o;
  if (!notes.length) return;
  const r = rng(seed);
  // Humanise: small timing pushes (never the first note: it stays on the hit), velocity and vibrato variation.
  const ns = notes.map((nt, k) => ({
    ...nt,
    t: nt.t + (k ? (r() - 0.5) * 0.024 * humanize : 0),
    vel: nt.vel * (1 + (r() - 0.5) * 0.14 * humanize),
    vDelay: 0.12 + r() * 0.28 * humanize,
    vDepth: vib * (0.75 + r() * 0.5),
    vRate: 4.6 + r() * 1.0,
  }));
  const t0 = ns[0].t, tEnd = Math.max(...ns.map((x) => x.t + x.dur));
  const n = Math.floor((tEnd - t0 + release) * SR);
  const freq = new Float32Array(n), lev = new Float32Array(n), vamt = new Float32Array(n), vrate = new Float32Array(n), bowEnv = new Float32Array(n);
  let k = 0;
  for (let i = 0; i < n; i++) {
    const t = t0 + i / SR;
    while (k + 1 < ns.length && t >= ns[k + 1].t - 0.04) k++;
    const cur = ns[k], f1 = mtof(cur.midi);
    let f = f1;
    if (k > 0) {
      const f0 = mtof(ns[k - 1].midi);
      const leap = Math.abs(cur.midi - ns[k - 1].midi);
      const g = 0.05 + 0.006 * Math.min(12, leap);
      // Shift centred slightly before the note so the arrival is heard on time.
      const u = smooth01((t - (cur.t - g * 0.6)) / g);
      f = f0 * Math.pow(f1 / f0, u);
    }
    freq[i] = f;
    // Level: per-note velocity, a gentle swell through long notes, bow-change dip.
    const into = t - cur.t;
    const swell = 1 + 0.12 * Math.min(1, Math.max(0, into) / Math.max(0.3, cur.dur));
    let v = cur.vel * swell;
    if (k > 0) v *= 1 - 0.2 * Math.exp(-Math.pow(into / 0.035, 2));
    lev[i] = v;
    vamt[i] = cur.vDepth * smooth01((into - cur.vDelay) / 0.5);
    vrate[i] = cur.vRate;
    bowEnv[i] = Math.exp(-Math.pow((into - 0.015) / 0.03, 2)) * (k > 0 ? 1 : 1.5);
  }
  // Smooth the level so changes sound like bow pressure, not steps.
  { const a = 1 - Math.exp(-1 / (0.03 * SR)); let s = lev[0]; for (let i = 0; i < n; i++) { s += (lev[i] - s) * a; lev[i] = s; } }
  // Overall envelope.
  const A = attack * SR, H = (tEnd - t0) * SR, Rl = release * SR;
  for (let i = 0; i < n; i++) {
    let e = i < A ? Math.sin((i / A) * Math.PI / 2) ** 2 : 1;
    if (i > H) { const x = Math.min(1, (i - H) / Rl); e *= (1 - x) * (1 - x); }
    lev[i] *= e;
  }
  const L = new Float32Array(n), R = new Float32Array(n);
  const vg = 1 / Math.sqrt(voices);
  for (let v = 0; v < voices; v++) {
    const det = Math.pow(2, ((voices > 1 ? (v / (voices - 1) - 0.5) * 2 * detune : 0) + (r() - 0.5) * 4) / 1200);
    const lag = Math.floor(r() * 0.012 * SR); // players do not shift at exactly the same instant
    const vph = r() * TAU, dr = 0.07 + r() * 0.2, dph = r() * TAU;
    const [gl, gr] = panGains(pan + (voices > 1 ? (v / (voices - 1) - 0.5) * 2 * spread : 0) * (v % 2 ? 1 : -1));
    let ph = r(), vp = vph;
    for (let i = 0; i < n; i++) {
      const j = Math.max(0, i - lag);
      vp += TAU * vrate[j] / SR;
      const ratio = det * (1 + vamt[j] * Math.sin(vp) + 0.0012 * Math.sin(TAU * dr * i / SR + dph));
      const dt = freq[j] * ratio / SR;
      let s = 2 * ph - 1;
      if (ph < dt) { const x = ph / dt; s -= x + x - x * x - 1; } else if (ph > 1 - dt) { const x = (ph - 1) / dt; s -= x * x + x + x + 1; }
      ph += dt; if (ph >= 1) ph -= 1;
      L[i] += s * gl * vg; R[i] += s * gr * vg;
    }
  }
  const fl = [new Biquad('lp', 1000, 0.6), new Biquad('lp', 1000, 0.6)], fr = [new Biquad('lp', 1000, 0.6), new Biquad('lp', 1000, 0.6)];
  const hpL = new Biquad('hp', 60, 0.7), hpR = new Biquad('hp', 60, 0.7);
  const vmax = Math.max(...ns.map((x) => x.vel)) * 1.15;
  const nz = noise(n, r);
  const bp1 = new Biquad('bp', 2500, 0.9), bp2 = new Biquad('bp', 5000, 1.2);
  for (let i = 0; i < n; i++) {
    if ((i & 31) === 0) {
      const p = clamp(lev[i] / vmax, 0, 1), f0 = freq[i];
      const fc = Math.min(cutoffMax, 500 + f0 * 1.5 + 5600 * bright * (0.35 + 0.65 * p) * p);
      fl[0].set('lp', fc, 0.6); fl[1].set('lp', fc * 1.2, 0.6); fr[0].set('lp', fc, 0.6); fr[1].set('lp', fc * 1.2, 0.6);
      if ((i & 2047) === 0) { hpL.set('hp', Math.max(30, f0 * 0.6), 0.7); hpR.set('hp', Math.max(30, f0 * 0.6), 0.7); }
    }
    const x = (bp1.p(nz[i]) + 0.5 * bp2.p(nz[i])) * (0.06 * bowEnv[i] + 0.01) * bow * lev[i];
    L[i] = hpL.p(fl[1].p(fl[0].p(L[i]))) * lev[i] + x;
    R[i] = hpR.p(fr[1].p(fr[0].p(R[i]))) * lev[i] + x * 0.8;
  }
  fadeEdges(L, 0.002, 0.02); fadeEdges(R, 0.002, 0.02);
  place(stem, L, R, t0, 0.5, send);
}
function smooth01(x) { x = x < 0 ? 0 : x > 1 ? 1 : x; return x * x * (3 - 2 * x); }

/** Pizzicato: Karplus-Strong plucked string with a short wooden body. */
export function pizz(stem, { t, midi, vel = 0.4, pan = -0.2, send = 0.12, seed = nextSeed() }) {
  const r = rng(seed);
  const f = mtof(midi), n = Math.floor(0.7 * SR);
  const D = SR / f, Di = Math.floor(D), fr = D - Di;
  const buf = new Float32Array(Di + 2);
  for (let i = 0; i < buf.length; i++) buf[i] = (r() * 2 - 1) * (0.5 + 0.5 * Math.sin(Math.PI * i / buf.length));
  const x = new Float32Array(n);
  let idx = 0, prev = 0;
  const damp = 0.996 - 0.0008 * Math.max(0, midi - 50) / 10;
  for (let i = 0; i < n; i++) {
    const a = buf[idx % buf.length], b = buf[(idx + 1) % buf.length];
    const y = a * (1 - fr) + b * fr;
    const out = 0.5 * (y + prev) * damp;
    prev = y;
    buf[idx % buf.length] = out;
    idx++;
    x[i] = out;
  }
  filt(x, 'lp', 2200, 0.7);
  filt(x, 'peak', 420, 1.2, 3);
  filt(x, 'hp', 70, 0.7);
  for (let i = 0; i < n; i++) x[i] *= Math.exp(-i / SR / 0.22);
  fadeEdges(x, 0.0005, 0.05);
  placeMono(stem, x, t, 0.5 * vel, pan, send);
}
