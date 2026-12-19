// Greywater trailer score: synthesised sound effects.
// Each recipe renders into the sfx stem ({ dry, send }) at time t. Some recipes
// have a pre-roll (cell_door slides in before its clang at t) so the impact lands on t.

import {
  SR, rng, mtof, Biquad, sweep, filt, noise, pink, brown, drift, saturate,
  fadeEdges, panGains, clamp,
} from './dsp.mjs';
import { place, placeMono, metal, heartbeat as hb, drum, whoosh } from './instruments.mjs';

const TAU = Math.PI * 2;

const VOWELS = [[730, 1090], [270, 2290], [530, 1840], [300, 870], [570, 840], [440, 1020], [660, 1720], [490, 1350], [400, 1900]];

/** One babbling voice: glottal saw through two moving formants, syllable envelope and pauses. */
function voice(n, r, { pitch = 130, effort = 0.5, rate = 4.5, busy = 0.75, shout = false }) {
  const env = new Float32Array(n), f1 = new Float32Array(n), f2 = new Float32Array(n);
  let i = shout ? 0 : Math.floor(r() * 0.4 * SR);
  let v0 = VOWELS[Math.floor(r() * VOWELS.length)];
  while (i < n) {
    if (!shout && r() > busy) { i += Math.floor((0.15 + r() * 0.5) * SR); continue; }
    const len = Math.floor((shout ? 0.5 + r() * 0.6 : 1 / (rate * (0.6 + 0.8 * r()))) * SR);
    const v1 = VOWELS[Math.floor(r() * VOWELS.length)];
    const a = 0.45 + 0.55 * r();
    for (let k = 0; k < len && i + k < n; k++) {
      const u = k / len;
      env[i + k] = a * Math.pow(Math.sin(Math.PI * u), shout ? 0.4 : 0.8);
      const m = Math.min(1, u * 3);
      f1[i + k] = (v0[0] + (v1[0] - v0[0]) * m) * (1 + effort * 0.35);
      f2[i + k] = v0[1] + (v1[1] - v0[1]) * m;
    }
    v0 = v1;
    i += len;
  }
  const out = new Float32Array(n);
  const pd = drift(n, r, 1.8);
  const bp1 = new Biquad('bp', 500, 4), bp2 = new Biquad('bp', 1500, 7), bp3 = new Biquad('bp', 2700, 6);
  let ph = r();
  const nz = noise(n, r);
  for (let k = 0; k < n; k++) {
    if ((k & 31) === 0) {
      bp1.set('bp', f1[k] || 500, 4); bp2.set('bp', f2[k] || 1500, 7); bp3.set('bp', 2600 + effort * 600, 5);
    }
    const contour = shout ? (1 + 0.35 * Math.sin(Math.PI * Math.min(1, k / n * 1.2))) : 1;
    const f = pitch * contour * (1 + 0.12 * pd[k]);
    const dt = f / SR;
    let s = 2 * ph - 1;
    if (ph < dt) { const x = ph / dt; s -= x + x - x * x - 1; } else if (ph > 1 - dt) { const x = (ph - 1) / dt; s -= x * x + x + x + 1; }
    ph += dt; if (ph >= 1) ph -= 1;
    const src = s + nz[k] * (0.15 + 0.2 * effort);
    out[k] = (bp1.p(src) * 1.0 + bp2.p(src) * (0.45 + 0.5 * effort) + bp3.p(src) * 0.25 * effort) * env[k];
  }
  if (shout) saturate(out, 2.5);
  return out;
}

/** A crowd of voices spread across the field. */
function crowd(stem, { t, dur, voices = 20, effort = 0.4, shouts = 0, vel = 1, lp = 3500, send = 0.4, seed }) {
  const r = rng(seed);
  const n = Math.floor(dur * SR);
  const L = new Float32Array(n), R = new Float32Array(n);
  for (let v = 0; v < voices; v++) {
    const male = r() < 0.85;
    const x = voice(n, r, { pitch: (male ? 95 : 180) + r() * 60, effort: effort * (0.6 + 0.8 * r()), rate: 3.5 + r() * 2.5, busy: 0.6 + r() * 0.3 });
    const dist = r();
    filt(x, 'lp', lp * 0.65 * (1 - 0.6 * dist), 0.7);
    const [gl, gr] = panGains(r() * 1.8 - 0.9);
    const g = (0.35 + 0.65 * (1 - dist)) / Math.sqrt(voices);
    for (let i = 0; i < n; i++) { L[i] += x[i] * g * gl; R[i] += x[i] * g * gr; }
  }
  for (let s = 0; s < shouts; s++) {
    const len = Math.floor((0.6 + r() * 0.8) * SR);
    const st = Math.floor(r() * Math.max(1, n - len));
    const x = voice(len, r, { pitch: 190 + r() * 160, effort: 1, shout: true });
    filt(x, 'lp', 3200, 0.7);
    fadeEdges(x, 0.02, 0.08);
    const [gl, gr] = panGains(r() * 1.6 - 0.8);
    const g = 0.3 + 0.2 * r();
    for (let i = 0; i < len && st + i < n; i++) { L[st + i] += x[i] * g * gl; R[st + i] += x[i] * g * gr; }
  }
  // Distance: no close-mic low end or air; most of what is heard is the yard's reflections.
  filt(L, 'hp', 250, 0.7); filt(R, 'hp', 250, 0.7);
  filt(L, 'peak', 1200, 0.8, -3); filt(R, 'peak', 1200, 0.8, -3);
  fadeEdges(L, 0.4, 0.8); fadeEdges(R, 0.4, 0.8);
  place(stem, L, R, t, 0.5 * vel, Math.min(1.4, send * 2));
}

const recipes = {
  /** Distant two-tone diaphone in D, with the characteristic low "grunt" at the end. */
  foghorn(stem, { t, dur = 4.2, vel = 1, seed }) {
    const r = rng(seed);
    const n = Math.floor(dur * SR);
    const L = new Float32Array(n), R = new Float32Array(n);
    for (const [ch, out] of [[0, L], [1, R]]) {
      const x = new Float32Array(n);
      for (let layer = 0; layer < 3; layer++) {
        let ph = r();
        const det = 1 + (layer - 1) * 0.004 + ch * 0.002;
        for (let i = 0; i < n; i++) {
          const tt = i / SR;
          const u = tt / dur;
          const grunt = u > 0.78 ? 1 - 0.2 * Math.min(1, (u - 0.78) / 0.08) : 1;
          const f = mtof(38) * det * grunt * (1 + 0.004 * Math.sin(TAU * 5 * tt));
          const dt = f / SR;
          let s = 2 * ph - 1;
          if (ph < dt) { const z = ph / dt; s -= z + z - z * z - 1; } else if (ph > 1 - dt) { const z = (ph - 1) / dt; s -= z * z + z + z + 1; }
          ph += dt; if (ph >= 1) ph -= 1;
          x[i] += s * 0.33;
        }
      }
      const a = Float32Array.from(x), b = Float32Array.from(x);
      filt(a, 'bp', 410, 2.5); filt(b, 'bp', 760, 3);
      for (let i = 0; i < n; i++) {
        const tt = i / SR;
        const e = Math.min(1, tt / 0.35) * Math.min(1, (dur - tt) / 0.5);
        out[i] = (a[i] * 1.6 + b[i] * 0.8 + x[i] * 0.15) * e * e;
      }
      saturate(out, 1.6);
      filt(out, 'lp', 1400, 0.7);
      filt(out, 'hp', 50, 0.7);
    }
    place(stem, L, R, t, 0.26 * vel, 1.2);
  },

  /** Diesel ferry: firing pulses, hull hum and wash. */
  ferry_engine(stem, { t, dur = 6, vel = 1, seed }) {
    const r = rng(seed);
    const n = Math.floor(dur * SR);
    const x = new Float32Array(n);
    const fire = 8.5;
    let p1 = 0, p2 = 0, pf = 0;
    const wash = pink(n, r);
    filt(wash, 'lp', 700, 0.7);
    const wd = drift(n, r, 0.4);
    const nz = noise(n, r);
    filt(nz, 'lp', 300, 0.7);
    for (let i = 0; i < n; i++) {
      const tt = i / SR;
      pf += fire / SR;
      const pulse = Math.exp(-((pf % 1) * 7));
      p1 += TAU * 48 / SR; p2 += TAU * 96.5 / SR;
      x[i] = (Math.sin(p1) * 0.7 + Math.sin(p2) * 0.35) * (0.45 + 0.55 * pulse) + nz[i] * 3 * pulse + wash[i] * (0.8 + 0.4 * wd[i]);
      x[i] *= Math.min(1, tt / 1.2) * Math.min(1, (dur - tt) / 1.5);
    }
    saturate(x, 1.5);
    filt(x, 'hp', 35, 0.7);
    placeMono(stem, x, t, 0.25 * vel, 0, 0.25);
  },

  /** Coastal wind with distant gulls. */
  gulls_wind(stem, { t, dur = 6, vel = 1, seed }) {
    const r = rng(seed);
    const n = Math.floor(dur * SR);
    for (let ch = 0; ch < 2; ch++) {
      const w = pink(n, r), d = drift(n, r, 0.3);
      const b = new Biquad('bp', 600, 1.2);
      for (let i = 0; i < n; i++) { if ((i & 63) === 0) b.set('bp', 520 + 300 * d[i], 1.2); w[i] = b.p(w[i]) * (0.6 + 0.4 * d[i]) * 1.6; }
      fadeEdges(w, 1, 1.2);
      placeMono(stem, w, t, 0.18 * vel, ch ? 0.8 : -0.8, 0.1);
    }
    for (let g = 0; g < 4; g++) {
      const st = t + 0.3 + r() * (dur - 1.8);
      const calls = 2 + Math.floor(r() * 3);
      const pan = r() * 1.6 - 0.8;
      for (let c = 0; c < calls; c++) {
        const len = 0.22 + r() * 0.12, m = Math.floor(len * SR);
        const x = new Float32Array(m);
        let ph = 0;
        const base = 1350 + r() * 400;
        for (let i = 0; i < m; i++) {
          const u = i / m;
          const f = base * (1 + 0.65 * Math.sin(Math.PI * Math.min(1, u * 1.6)) - 0.25 * u);
          ph += TAU * f / SR;
          const s = Math.sin(ph) + 0.5 * Math.sin(2 * ph) + 0.25 * Math.sin(3 * ph);
          x[i] = s * Math.sin(Math.PI * u) * (0.8 + 0.2 * Math.sin(TAU * 55 * i / SR));
        }
        filt(x, 'bp', 2400, 1.2);
        placeMono(stem, x, st + c * (len + 0.05), 0.14 * vel, pan, 0.9);
      }
    }
  },

  crowd_murmur(stem, o) { crowd(stem, { ...o, dur: o.dur ?? 5, voices: 20, effort: 0.3, shouts: 0, lp: 2600, send: 0.5 }); },
  yard_crowd(stem, o) { crowd(stem, { ...o, dur: o.dur ?? 6, voices: 26, effort: 0.55, shouts: 4, lp: 4000, send: 0.55 }); },
  riot_crowd(stem, o) {
    const dur = o.dur ?? 6;
    crowd(stem, { ...o, dur, voices: 32, effort: 0.95, shouts: 12, lp: 5000, send: 0.5, vel: (o.vel ?? 1) * 1.0 });
    const r = rng((o.seed ?? 1) + 7);
    for (let k = 0; k < 6; k++) metal(stem, { t: o.t + 0.3 + r() * (dur - 1), f: 160 + r() * 200, vel: 0.35 * (o.vel ?? 1), decay: 0.8, send: 0.5, thud: 0.6 });
    const rumble = brown(Math.floor(dur * SR), r);
    filt(rumble, 'lp', 200, 0.7); filt(rumble, 'hp', 40, 0.7);
    fadeEdges(rumble, 0.5, 1);
    placeMono(stem, rumble, o.t, 0.6 * (o.vel ?? 1), 0, 0.2);
  },

  /** Sliding cell door: wheel rumble with a squeal before t, steel clang at t, latch after. */
  cell_door(stem, { t, vel = 1, seed }) {
    const r = rng(seed);
    const pre = 0.85, n = Math.floor(pre * SR);
    const x = noise(n, r);
    filt(x, 'bp', 230, 1.2);
    const sq = new Float32Array(n);
    let ph = 0;
    for (let i = 0; i < n; i++) {
      const tt = i / SR;
      const u = tt / pre;
      ph += TAU * (1750 + 60 * Math.sin(TAU * 7 * tt)) / SR;
      sq[i] = Math.sin(ph) * 0.025 * Math.sin(Math.PI * u);
      x[i] = (x[i] * 2.2 * (0.6 + 0.4 * Math.sin(TAU * 23 * tt)) + sq[i]) * Math.min(1, u * 4) * (0.6 + 0.4 * u);
    }
    fadeEdges(x, 0.05, 0.01);
    placeMono(stem, x, t - pre, 0.7 * vel, -0.2, 0.3);
    metal(stem, { t, f: 118, vel: 1.4 * vel, decay: 2.2, send: 0.5, seed: seed + 1, thud: 1.2 });
    metal(stem, { t: t + 0.13, f: 640, vel: 0.35 * vel, decay: 0.25, send: 0.3, seed: seed + 2, thud: 0 });
  },

  /** A ring of keys jingling. */
  keys(stem, { t, dur = 0.9, vel = 1, seed }) {
    const r = rng(seed);
    const hits = 14;
    for (let k = 0; k < hits; k++) {
      const st = t + Math.pow(r(), 1.4) * dur;
      const m = Math.floor(0.25 * SR);
      const x = new Float32Array(m);
      const fs = [2600 + r() * 3000, 4100 + r() * 3000, 6900 + r() * 2500];
      for (const f of fs) { let ph = r() * TAU; const d = 0.04 + r() * 0.1; for (let i = 0; i < m; i++) { ph += TAU * f / SR; x[i] += Math.sin(ph) * Math.exp(-i / SR / d) * 0.33; } }
      const nz = noise(Math.floor(0.01 * SR), r);
      for (let i = 0; i < nz.length; i++) x[i] += nz[i] * 0.3 * (1 - i / nz.length);
      fadeEdges(x, 0.0003, 0.02);
      placeMono(stem, x, st, 0.09 * vel * (0.5 + r()), (r() - 0.5) * 0.4, 0.3);
    }
  },

  /** Guard boots on concrete with keys on the belt. */
  footsteps_patrol(stem, { t, dur = 4, vel = 1, seed }) {
    const r = rng(seed);
    for (let k = 0, st = t; st < t + dur; k++, st += 0.56 + (r() - 0.5) * 0.04) {
      const m = Math.floor(0.25 * SR);
      const x = noise(m, r), y = noise(m, r);
      filt(x, 'lp', 500, 0.8); filt(y, 'bp', 3200, 1.5);
      let ph = 0;
      for (let i = 0; i < m; i++) {
        const tt = i / SR;
        ph += TAU * 85 / SR;
        x[i] = x[i] * Math.exp(-tt / 0.03) * 2.2 + Math.sin(ph) * Math.exp(-tt / 0.04) * 0.6 + y[i] * Math.exp(-Math.max(0, tt - 0.035) / 0.03) * (tt > 0.03 ? 0.8 : 0);
      }
      fadeEdges(x, 0.0005, 0.02);
      placeMono(stem, x, st, 0.35 * vel, k % 2 ? 0.12 : -0.12, 0.45);
      if (k % 2 === 1) recipes.keys(stem, { t: st + 0.02, dur: 0.25, vel: 0.35 * vel, seed: seed + k });
    }
  },

  /** Guard radio: band-limited, distorted voice with squelch tails. */
  radio_chatter(stem, { t, dur = 2.6, vel = 1, seed }) {
    const r = rng(seed);
    const n = Math.floor(dur * SR);
    const v = voice(n, r, { pitch: 115, effort: 0.8, rate: 5.5, busy: 0.95 });
    const sq = noise(n, r);
    for (let i = 0; i < n; i++) {
      const tt = i / SR;
      const sql = (tt < 0.09 ? 1 : 0) + (tt > dur - 0.18 ? 1 : 0);
      v[i] = v[i] * (tt > 0.1 && tt < dur - 0.2 ? 1.4 : 0) + sq[i] * 0.25 * sql;
    }
    saturate(v, 4);
    filt(v, 'hp', 450, 0.9); filt(v, 'lp', 2800, 0.9); filt(v, 'peak', 1500, 1.5, 5);
    fadeEdges(v, 0.003, 0.01);
    placeMono(stem, v, t, 0.4 * vel, 0.35, 0.45);
  },

  /** Prison alarm: a wailing two-stage whoop through a horn, distant, plus a near klaxon pulse. */
  alarm_siren(stem, { t, dur = 7, vel = 1, seed }) {
    const r = rng(seed);
    const n = Math.floor(dur * SR);
    const L = new Float32Array(n), R = new Float32Array(n);
    for (const [ch, out] of [[0, L], [1, R]]) {
      let ph = r();
      const off = ch * 0.21;
      for (let i = 0; i < n; i++) {
        const tt = i / SR + off;
        const cyc = (tt % 2.4) / 2.4;
        const f = cyc < 0.6 ? 480 + 620 * Math.sin((cyc / 0.6) * Math.PI / 2) : 1100 - 620 * ((cyc - 0.6) / 0.4) ** 1.5;
        ph += f / SR; if (ph >= 1) ph -= 1;
        // Square-ish horn tone with a few harmonics.
        out[i] = Math.sin(TAU * ph) + 0.33 * Math.sin(3 * TAU * ph) + 0.18 * Math.sin(5 * TAU * ph);
      }
      saturate(out, 2.2);
      filt(out, 'bp', 1100, 0.8);
      filt(out, 'lp', 3800, 0.7);
      fadeEdges(out, 0.4, 0.6);
    }
    place(stem, L, R, t, 0.16 * vel, 0.8);
  },

  /** Searchlight: mains hum and buzz with a servo whir. */
  searchlight_hum(stem, { t, dur = 5, vel = 1, seed }) {
    const r = rng(seed);
    const n = Math.floor(dur * SR);
    const x = new Float32Array(n);
    const d = drift(n, r, 0.5);
    for (let i = 0; i < n; i++) {
      const tt = i / SR;
      let s = 0;
      for (let h = 1; h <= 7; h++) s += Math.sin(TAU * 60 * h * tt) / h;
      const whir = Math.sin(TAU * (420 + 120 * d[i]) * tt) * 0.12 * (0.5 + 0.5 * d[i]);
      x[i] = (s * 0.5 + whir) * Math.min(1, tt / 0.6) * Math.min(1, (dur - tt) / 0.8);
    }
    saturate(x, 3);
    filt(x, 'hp', 100, 0.7);
    placeMono(stem, x, t, 0.12 * vel, -0.3, 0.3);
  },

  fire_crackle(stem, { t, dur = 5, vel = 1, seed }) {
    const r = rng(seed);
    const n = Math.floor(dur * SR);
    const L = new Float32Array(n), R = new Float32Array(n);
    const roar = brown(n, r);
    filt(roar, 'lp', 380, 0.7);
    const rd = drift(n, r, 1.5);
    let burst = 0, pan = 0;
    const nz = noise(n, r);
    const bp = new Biquad('bp', 2500, 0.7);
    for (let i = 0; i < n; i++) {
      if (r() < 0.0012) { burst = (r() < 0.5 ? -1 : 1) * Math.pow(r(), 2); pan = r() - 0.5; }
      const c = bp.p(nz[i] * burst);
      burst *= 0.993;
      const ro = roar[i] * (0.7 + 0.3 * rd[i]) * 0.8;
      L[i] = ro + c * 3 * (0.5 - pan); R[i] = ro + c * 3 * (0.5 + pan);
    }
    fadeEdges(L, 0.5, 1); fadeEdges(R, 0.5, 1);
    place(stem, L, R, t, 0.6 * vel, 0.25);
  },

  /** Three body punches with short swishes. */
  punches(stem, { t, vel = 1, seed }) {
    const r = rng(seed);
    [0, 0.34, 0.62].forEach((dt, k) => {
      whoosh(stem, { t: t + dt, len: 0.16, vel: 0.35 * vel, panFrom: -0.2, panTo: 0.2, send: 0.1, seed: seed + k });
      const m = Math.floor(0.3 * SR);
      const a = noise(m, r), b = noise(m, r);
      filt(a, 'lp', 700, 0.8); filt(b, 'bp', 2300, 1.2);
      let ph = 0;
      for (let i = 0; i < m; i++) {
        const tt = i / SR;
        ph += TAU * (70 + 40 * Math.exp(-tt / 0.02)) / SR;
        a[i] = a[i] * Math.exp(-tt / 0.04) * 2.5 + Math.sin(ph) * Math.exp(-tt / 0.07) + b[i] * Math.exp(-tt / 0.012) * 1.5;
      }
      saturate(a, 2);
      fadeEdges(a, 0.0003, 0.02);
      placeMono(stem, a, t + dt, 0.55 * vel * (k === 2 ? 1.25 : 1), (r() - 0.5) * 0.3, 0.25);
    });
  },

  basketball_dribble(stem, { t, dur = 3, vel = 1, seed }) {
    const r = rng(seed);
    for (let st = t, k = 0; st < t + dur; st += 0.43, k++) {
      const m = Math.floor(0.3 * SR);
      const x = new Float32Array(m);
      const ping = noise(m, r);
      filt(ping, 'bp', 820, 9);
      let ph = 0;
      for (let i = 0; i < m; i++) {
        const tt = i / SR;
        ph += TAU * 115 * (1 + 0.5 * Math.exp(-tt / 0.01)) / SR;
        x[i] = Math.sin(ph) * Math.exp(-tt / 0.06) + ping[i] * Math.exp(-tt / 0.05) * 3;
      }
      fadeEdges(x, 0.0003, 0.02);
      placeMono(stem, x, st, 0.35 * vel, 0.4, 0.6);
    }
  },

  /** Chain-link fence rattle. */
  chain_fence(stem, { t, dur = 1.4, vel = 1, seed }) {
    const r = rng(seed);
    const n = Math.floor(dur * SR);
    const x = new Float32Array(n);
    for (let k = 0; k < 90; k++) {
      const st = Math.floor(Math.pow(r(), 1.8) * (n - 0.05 * SR));
      const f = 1400 + r() * 3200, d = 0.01 + r() * 0.03;
      let ph = r() * TAU;
      const a = 0.3 + r() * 0.7;
      for (let i = 0; i < 0.06 * SR && st + i < n; i++) { ph += TAU * f / SR; x[st + i] += Math.sin(ph) * Math.exp(-i / SR / d) * a; }
    }
    const rattle = noise(n, r);
    filt(rattle, 'bp', 1800, 1);
    for (let i = 0; i < n; i++) x[i] = x[i] * 0.4 + rattle[i] * 0.5 * Math.exp(-i / n * 3) * (0.5 + 0.5 * Math.sin(TAU * 19 * i / SR));
    fadeEdges(x, 0.002, 0.2);
    placeMono(stem, x, t, 0.35 * vel, -0.3, 0.3);
  },

  /** Body hitting water: impact, spray and bubbles. */
  splash(stem, { t, vel = 1, seed }) {
    const r = rng(seed);
    const n = Math.floor(2 * SR);
    const x = noise(n, r);
    sweep(x, 'lp', (tt) => 800 + 7000 * Math.exp(-tt / 0.15), 0.7);
    let ph = 0;
    for (let i = 0; i < n; i++) {
      const tt = i / SR;
      ph += TAU * (60 + 40 * Math.exp(-tt / 0.03)) / SR;
      x[i] = x[i] * (Math.exp(-tt / 0.35) * 1.4) + Math.sin(ph) * Math.exp(-tt / 0.1) * 0.8;
    }
    for (let b = 0; b < 30; b++) {
      const st = Math.floor((0.1 + Math.pow(r(), 1.5) * 1.6) * SR), f = 350 + r() * 900, m = Math.floor(0.04 * SR);
      let p = 0;
      for (let i = 0; i < m && st + i < n; i++) { p += TAU * f * (1 + i / m * 1.5) / SR; x[st + i] += Math.sin(p) * Math.exp(-i / m * 4) * 0.12; }
    }
    fadeEdges(x, 0.001, 0.2);
    placeMono(stem, x, t, 0.55 * vel, 0, 0.35);
  },

  /** Dry office room tone: air handling, a faint mains hum, very little room. */
  room_tone(stem, { t, dur = 4, vel = 1, seed }) {
    const r = rng(seed);
    const n = Math.floor(dur * SR);
    const x = pink(n, r);
    filt(x, 'lp', 900, 0.7); filt(x, 'hp', 90, 0.7);
    for (let i = 0; i < n; i++) x[i] = x[i] * 1.2 + 0.02 * Math.sin(2 * Math.PI * 120 * i / SR);
    fadeEdges(x, 0.08, 0.004);
    placeMono(stem, x, t, 0.25 * vel, 0, 0.05);
  },

  /** Wall clock: tick-tock once a second, dry. */
  clock_tick(stem, { t, dur = 4, vel = 1, seed }) {
    const r = rng(seed);
    for (let k = 0, st = t; st < t + dur; k++, st += 1) {
      const m = Math.floor(0.06 * SR);
      const x = noise(m, r);
      filt(x, 'bp', k % 2 ? 2300 : 3100, 4);
      for (let i = 0; i < m; i++) x[i] *= Math.exp(-i / SR / 0.006);
      fadeEdges(x, 0.0002, 0.01);
      placeMono(stem, x, st, 0.8 * vel, 0.3, 0.06);
    }
  },

  /** A hard open-hand smack: skin slap crack plus a body thump. */
  smack(stem, { t, vel = 1, seed }) {
    const r = rng(seed);
    const m = Math.floor(0.25 * SR);
    const a = noise(m, r), b = noise(m, r);
    filt(a, 'bp', 2600, 0.9); filt(a, 'peak', 5500, 1, 4);
    filt(b, 'lp', 500, 0.7);
    let ph = 0;
    for (let i = 0; i < m; i++) {
      const tt = i / SR;
      ph += 2 * Math.PI * 140 * (1 + 0.6 * Math.exp(-tt / 0.01)) / SR;
      a[i] = a[i] * Math.exp(-tt / 0.012) * 3 + b[i] * Math.exp(-tt / 0.03) * 1.5 + Math.sin(ph) * Math.exp(-tt / 0.04) * 0.5;
    }
    saturate(a, 2.5);
    fadeEdges(a, 0.0002, 0.02);
    placeMono(stem, a, t, 1.6 * vel, 0, 0.25);
  },

  /** Sea at dawn: slow breaking swells and backwash hiss. */
  sea_waves(stem, { t, dur = 6, vel = 1, seed }) {
    const r = rng(seed);
    const n = Math.floor(dur * SR);
    for (let ch = 0; ch < 2; ch++) {
      const x = pink(n, r), hiss = noise(n, r);
      const d = drift(n, r, 0.6);
      const lp = new Biquad('lp', 800, 0.7), hp = new Biquad('hp', 2500, 0.7);
      const per = 4.6 + ch * 0.7, off = r() * per;
      for (let i = 0; i < n; i++) {
        const tt = i / SR + off;
        const u = (tt % per) / per;
        const swell = Math.pow(Math.sin(Math.PI * Math.min(1, u * 1.4)), 2);
        if ((i & 63) === 0) lp.set('lp', 400 + 2200 * swell, 0.7);
        x[i] = lp.p(x[i]) * (0.35 + 0.65 * swell) * (0.8 + 0.2 * d[i]) * 1.6 + hp.p(hiss[i]) * 0.12 * swell;
      }
      fadeEdges(x, 0.5, 0.004);
      placeMono(stem, x, t, 0.4 * vel, ch ? 0.7 : -0.7, 0.2);
    }
  },

  heartbeat(stem, { t, dur = 4, vel = 1 }) {
    for (let st = t; st < t + dur; st += 0.86) hb(stem, { t: st, vel: vel * 0.9, send: 0.02 });
  },
};
recipes.siren = recipes.alarm_siren;
recipes.foghorn_distant = recipes.foghorn;
recipes.spank = recipes.smack;
recipes.waves = recipes.sea_waves;

export const SFX_NAMES = Object.keys(recipes);

export function renderSfx(stem, ev, seed) {
  const fn = recipes[ev.name];
  if (!fn) { console.warn(`  ! unknown sfx "${ev.name}", skipped`); return; }
  fn(stem, { ...ev, seed, vel: ev.gain ?? ev.vel ?? 1 });
}

export { drum };
