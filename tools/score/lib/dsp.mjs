// Greywater trailer score: DSP core.
// Pure JavaScript, no dependencies. Everything runs on Float32Array buffers at 48 kHz.

export const SR = 48000;
const TAU = Math.PI * 2;

/** Seeded PRNG (mulberry32), same family as src/core/sfxRecipes.ts. */
export function rng(seed) {
  let s = seed >>> 0;
  return () => {
    let t = (s += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);
export const dbToGain = (db) => Math.pow(10, db / 20);
export const gainToDb = (g) => 20 * Math.log10(Math.max(1e-12, g));
export const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
export const smoothstep = (x) => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };

export class Stereo {
  constructor(n) { this.n = n; this.L = new Float32Array(n); this.R = new Float32Array(n); }
}

/** Equal-power pan, p in [-1, 1]. */
export function panGains(p) {
  const a = (clamp(p, -1, 1) + 1) * Math.PI / 4;
  return [Math.cos(a), Math.sin(a)];
}

// ---------------------------------------------------------------------------
// Filters
// ---------------------------------------------------------------------------

/** RBJ biquad, transposed direct form II. */
export class Biquad {
  constructor(type = 'lp', f = 1000, q = 0.707, gainDb = 0) {
    this.z1 = 0; this.z2 = 0; this.set(type, f, q, gainDb);
  }
  set(type, f, q = 0.707, gainDb = 0) {
    f = clamp(f, 5, SR * 0.49);
    const w = TAU * f / SR, cw = Math.cos(w), sw = Math.sin(w);
    const alpha = sw / (2 * q);
    const A = Math.pow(10, gainDb / 40);
    let b0, b1, b2, a0, a1, a2;
    switch (type) {
      case 'lp': b0 = (1 - cw) / 2; b1 = 1 - cw; b2 = b0; a0 = 1 + alpha; a1 = -2 * cw; a2 = 1 - alpha; break;
      case 'hp': b0 = (1 + cw) / 2; b1 = -(1 + cw); b2 = b0; a0 = 1 + alpha; a1 = -2 * cw; a2 = 1 - alpha; break;
      case 'bp': b0 = alpha; b1 = 0; b2 = -alpha; a0 = 1 + alpha; a1 = -2 * cw; a2 = 1 - alpha; break;
      case 'notch': b0 = 1; b1 = -2 * cw; b2 = 1; a0 = 1 + alpha; a1 = -2 * cw; a2 = 1 - alpha; break;
      case 'peak': b0 = 1 + alpha * A; b1 = -2 * cw; b2 = 1 - alpha * A; a0 = 1 + alpha / A; a1 = -2 * cw; a2 = 1 - alpha / A; break;
      case 'lowshelf': {
        const s = 2 * Math.sqrt(A) * alpha;
        b0 = A * ((A + 1) - (A - 1) * cw + s); b1 = 2 * A * ((A - 1) - (A + 1) * cw); b2 = A * ((A + 1) - (A - 1) * cw - s);
        a0 = (A + 1) + (A - 1) * cw + s; a1 = -2 * ((A - 1) + (A + 1) * cw); a2 = (A + 1) + (A - 1) * cw - s; break;
      }
      case 'highshelf': {
        const s = 2 * Math.sqrt(A) * alpha;
        b0 = A * ((A + 1) + (A - 1) * cw + s); b1 = -2 * A * ((A - 1) + (A + 1) * cw); b2 = A * ((A + 1) + (A - 1) * cw - s);
        a0 = (A + 1) - (A - 1) * cw + s; a1 = 2 * ((A - 1) - (A + 1) * cw); a2 = (A + 1) - (A - 1) * cw - s; break;
      }
      default: throw new Error('biquad type ' + type);
    }
    this.b0 = b0 / a0; this.b1 = b1 / a0; this.b2 = b2 / a0; this.a1 = a1 / a0; this.a2 = a2 / a0;
    return this;
  }
  p(x) {
    const y = this.b0 * x + this.z1;
    this.z1 = this.b1 * x - this.a1 * y + this.z2;
    this.z2 = this.b2 * x - this.a2 * y;
    return y;
  }
}

/** Run a static biquad over an array in place. */
export function filt(a, type, f, q = 0.707, g = 0) {
  const b = new Biquad(type, f, q, g);
  for (let i = 0; i < a.length; i++) a[i] = b.p(a[i]);
  return a;
}
export function filtS(s, type, f, q = 0.707, g = 0) { filt(s.L, type, f, q, g); filt(s.R, type, f, q, g); return s; }

/** Time-varying filter: fn(tSeconds) -> cutoff; coefficients updated every 32 samples. */
export function sweep(a, type, fn, q = 0.707, g = 0) {
  const b = new Biquad(type, fn(0), q, g);
  for (let i = 0; i < a.length; i++) {
    if ((i & 31) === 0) b.set(type, fn(i / SR), q, g);
    a[i] = b.p(a[i]);
  }
  return a;
}

// ---------------------------------------------------------------------------
// Oscillators and noise
// ---------------------------------------------------------------------------

function blep(t, dt) {
  if (t < dt) { t /= dt; return t + t - t * t - 1; }
  if (t > 1 - dt) { t = (t - 1) / dt; return t * t + t + t + 1; }
  return 0;
}

/** Band-limited saw with per-sample frequency from fFn (array or constant). */
export function sawInto(out, f, phase0 = 0, gain = 1) {
  let ph = phase0;
  const isArr = typeof f !== 'number';
  for (let i = 0; i < out.length; i++) {
    const dt = (isArr ? f[i] : f) / SR;
    out[i] += gain * (2 * ph - 1 - blep(ph, dt));
    ph += dt; if (ph >= 1) ph -= 1;
  }
  return out;
}

export function noise(n, r, gain = 1) {
  const a = new Float32Array(n);
  for (let i = 0; i < n; i++) a[i] = (r() * 2 - 1) * gain;
  return a;
}

/** Pink-ish noise (Paul Kellet economy). */
export function pink(n, r) {
  const a = new Float32Array(n);
  let b0 = 0, b1 = 0, b2 = 0;
  for (let i = 0; i < n; i++) {
    const w = r() * 2 - 1;
    b0 = 0.99765 * b0 + w * 0.0990460; b1 = 0.96300 * b1 + w * 0.2965164; b2 = 0.57000 * b2 + w * 1.0526913;
    a[i] = (b0 + b1 + b2 + w * 0.1848) * 0.2;
  }
  return a;
}

/** Brown noise, normalised to roughly unit peak. */
export function brown(n, r) {
  const a = new Float32Array(n);
  let b = 0;
  for (let i = 0; i < n; i++) { b = (b + 0.02 * (r() * 2 - 1)) * 0.997; a[i] = b * 3.5; }
  return a;
}

/** Smooth random control signal (values roughly in [-1, 1]) varying at about `rate` Hz. */
export function drift(n, r, rate) {
  const a = new Float32Array(n);
  const step = Math.max(1, Math.floor(SR / rate));
  let prev = r() * 2 - 1, next = r() * 2 - 1;
  for (let i = 0; i < n; i++) {
    const k = i % step;
    if (k === 0 && i > 0) { prev = next; next = r() * 2 - 1; }
    const x = k / step;
    a[i] = prev + (next - prev) * (x * x * (3 - 2 * x));
  }
  return a;
}

// ---------------------------------------------------------------------------
// Envelopes and helpers
// ---------------------------------------------------------------------------

/** ADSR-ish envelope with curved attack, returns Float32Array of length n. */
export function envASR(n, a, r, opts = {}) {
  const { curve = 2, hold = n / SR - r } = opts;
  const e = new Float32Array(n);
  const A = Math.max(1, a * SR), H = Math.max(A, hold * SR), R = Math.max(1, r * SR);
  for (let i = 0; i < n; i++) {
    let v;
    if (i < A) { const x = i / A; v = curve === 2 ? Math.sin(x * Math.PI / 2) ** 2 : x; } else v = 1;
    if (i >= H) v *= Math.max(0, 1 - (i - H) / R) ** 2;
    e[i] = v;
  }
  return e;
}

/** Exponential decay envelope with a short linear attack. */
export function envPerc(n, a, decay) {
  const e = new Float32Array(n);
  const A = Math.max(1, a * SR), k = 1 / (decay * SR);
  for (let i = 0; i < n; i++) e[i] = (i < A ? i / A : 1) * Math.exp(-(Math.max(0, i - A)) * k * 6.91);
  return e;
}

export function mul(a, b) { for (let i = 0; i < a.length; i++) a[i] *= b[i]; return a; }
export function scale(a, g) { for (let i = 0; i < a.length; i++) a[i] *= g; return a; }

/** Soft saturation (tanh), drive > 0; output normalised so small signals keep unity gain. */
export function saturate(a, drive) {
  const k = 1 / drive;
  for (let i = 0; i < a.length; i++) a[i] = Math.tanh(a[i] * drive) * k;
  return a;
}

/** Short fades in and out to remove clicks. */
export function fadeEdges(a, inS = 0.003, outS = 0.01) {
  const fi = Math.min(a.length, Math.floor(inS * SR)), fo = Math.min(a.length, Math.floor(outS * SR));
  for (let i = 0; i < fi; i++) a[i] *= i / fi;
  for (let i = 0; i < fo; i++) a[a.length - 1 - i] *= i / fo;
  return a;
}

/** Add a mono signal at time t (seconds) to a Stereo buffer with gain and pan. */
export function addMono(dst, src, t, gain = 1, pan = 0) {
  const [gl, gr] = panGains(pan);
  const s0 = Math.round(t * SR);
  const L = dst.L, R = dst.R;
  for (let i = 0; i < src.length; i++) {
    const j = s0 + i;
    if (j < 0) continue;
    if (j >= dst.n) break;
    const v = src[i] * gain;
    L[j] += v * gl; R[j] += v * gr;
  }
}
export function addStereo(dst, l, r, t, gain = 1) {
  const s0 = Math.round(t * SR);
  for (let i = 0; i < l.length; i++) {
    const j = s0 + i;
    if (j < 0) continue;
    if (j >= dst.n) break;
    dst.L[j] += l[i] * gain; dst.R[j] += r[i] * gain;
  }
}

/** Ensemble chorus: three modulated delay taps per channel, mixed with the dry signal. */
export function chorus(s, { mix = 0.35, base = 0.014, depth = 0.004, rates = [0.21, 0.33, 0.47] } = {}) {
  const n = s.n, maxD = Math.ceil((base + depth * 2) * SR) + 4;
  for (const [ci, ch] of [[0, s.L], [1, s.R]]) {
    const src = Float32Array.from(ch);
    for (let i = 0; i < n; i++) {
      let acc = 0;
      for (let k = 0; k < rates.length; k++) {
        const ph = TAU * rates[k] * i / SR + k * 2.1 + ci * 1.3;
        const d = (base + k * 0.004 + depth * Math.sin(ph)) * SR;
        const p = i - d;
        if (p < 1) continue;
        const p0 = Math.floor(p), fr = p - p0;
        acc += src[p0] * (1 - fr) + src[p0 + 1] * fr;
      }
      ch[i] = src[i] * (1 - mix * 0.5) + acc * (mix / rates.length) * 1.2;
    }
    void maxD;
  }
  return s;
}

/** Mid/side width: w=1 unchanged, >1 wider, <1 narrower. */
export function width(s, w) {
  for (let i = 0; i < s.n; i++) {
    const m = (s.L[i] + s.R[i]) * 0.5, d = (s.L[i] - s.R[i]) * 0.5 * w;
    s.L[i] = m + d; s.R[i] = m - d;
  }
  return s;
}

// ---------------------------------------------------------------------------
// FFT and convolution
// ---------------------------------------------------------------------------

const fftCache = new Map();
function fftTables(N) {
  let t = fftCache.get(N);
  if (t) return t;
  const cos = new Float64Array(N / 2), sin = new Float64Array(N / 2);
  for (let i = 0; i < N / 2; i++) { cos[i] = Math.cos(TAU * i / N); sin[i] = Math.sin(TAU * i / N); }
  const rev = new Uint32Array(N);
  const bits = Math.log2(N);
  for (let i = 0; i < N; i++) {
    let r = 0;
    for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b);
    rev[i] = r;
  }
  t = { cos, sin, rev };
  fftCache.set(N, t);
  return t;
}

/** In-place complex FFT. inverse=true computes the unscaled inverse. */
export function fft(re, im, inverse = false) {
  const N = re.length, { cos, sin, rev } = fftTables(N);
  for (let i = 0; i < N; i++) {
    const j = rev[i];
    if (j > i) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
  }
  const sgn = inverse ? 1 : -1;
  for (let size = 2; size <= N; size <<= 1) {
    const half = size >> 1, step = N / size;
    for (let i = 0; i < N; i += size) {
      for (let j = 0, k = 0; j < half; j++, k += step) {
        const wr = cos[k], wi = sgn * sin[k];
        const a = i + j, b = a + half;
        const xr = re[b] * wr - im[b] * wi, xi = re[b] * wi + im[b] * wr;
        re[b] = re[a] - xr; im[b] = im[a] - xi;
        re[a] += xr; im[a] += xi;
      }
    }
  }
}

/** Precompute a stereo impulse response's spectrum for block convolution. */
export function prepareIR(irL, irR) {
  const M = irL.length;
  let N = 1 << 16;
  while (N < 2 * M) N <<= 1;
  const re = new Float64Array(N), im = new Float64Array(N);
  re.set(irL); im.set(irR);
  fft(re, im);
  // Split packed spectrum into the two real spectra.
  const HLr = new Float64Array(N), HLi = new Float64Array(N), HRr = new Float64Array(N), HRi = new Float64Array(N);
  for (let k = 0; k < N; k++) {
    const nk = (N - k) & (N - 1);
    HLr[k] = (re[k] + re[nk]) / 2; HLi[k] = (im[k] - im[nk]) / 2;
    HRr[k] = (im[k] + im[nk]) / 2; HRi[k] = -(re[k] - re[nk]) / 2;
  }
  return { N, M, B: N - M + 1, HLr, HLi, HRr, HRi };
}

/**
 * Stereo convolution: wetL = L * irL, wetR = R * irR (overlap-add, one complex
 * FFT per block for both channels). Output has the same length as the input.
 */
export function convolve(s, ir) {
  const { N, B, HLr, HLi, HRr, HRi } = ir;
  const n = s.n, out = new Stereo(n);
  const re = new Float64Array(N), im = new Float64Array(N);
  for (let start = 0; start < n; start += B) {
    re.fill(0); im.fill(0);
    let any = false;
    const len = Math.min(B, n - start);
    for (let i = 0; i < len; i++) {
      re[i] = s.L[start + i]; im[i] = s.R[start + i];
      if (!any && (re[i] !== 0 || im[i] !== 0)) any = true;
    }
    if (!any) continue;
    fft(re, im);
    // Separate, multiply, recombine as Y = YL + i*YR.
    const yr = new Float64Array(N), yi = new Float64Array(N);
    for (let k = 0; k < N; k++) {
      const nk = (N - k) & (N - 1);
      const XLr = (re[k] + re[nk]) / 2, XLi = (im[k] - im[nk]) / 2;
      const XRr = (im[k] + im[nk]) / 2, XRi = -(re[k] - re[nk]) / 2;
      const YLr = XLr * HLr[k] - XLi * HLi[k], YLi = XLr * HLi[k] + XLi * HLr[k];
      const YRr = XRr * HRr[k] - XRi * HRi[k], YRi = XRr * HRi[k] + XRi * HRr[k];
      yr[k] = YLr - YRi; yi[k] = YLi + YRr;
    }
    fft(yr, yi, true);
    const lim = Math.min(N, n - start);
    for (let i = 0; i < lim; i++) { out.L[start + i] += yr[i] / N; out.R[start + i] += yi[i] / N; }
  }
  return out;
}

/** Mono convolution helper for short one-off sounds (reverse swells). */
export function convolveMono(x, ir) {
  const n = x.length + ir.irL.length;
  const s = new Stereo(n);
  s.L.set(x); s.R.set(x);
  return convolve(s, ir.prep);
}

/**
 * Generated hall impulse response: early reflections plus a diffuse tail of
 * exponentially decaying filtered noise that darkens over time.
 */
export function makeHall({ seconds = 5, rt60 = 3.6, predelay = 0.022, dark = 0.5, seed = 7, early = true, bright = 9000 } = {}) {
  const r = rng(seed);
  const n = Math.floor(seconds * SR);
  const irL = new Float32Array(n), irR = new Float32Array(n);
  const decay = 6.91 / rt60;
  for (const [ch, d] of [[0, irL], [1, irR]]) {
    const lp1 = new Biquad('lp', bright), lp2 = new Biquad('lp', bright);
    const hp = new Biquad('hp', 90);
    const p0 = Math.floor(predelay * SR);
    for (let i = 0; i < n; i++) {
      if ((i & 255) === 0) {
        const t = i / SR;
        const fc = bright * Math.pow(dark * 0.25 + 0.05, Math.min(1, t / rt60)) + 600;
        lp1.set('lp', fc, 0.6); lp2.set('lp', fc, 0.6);
      }
      if (i < p0) continue;
      const t = (i - p0) / SR;
      const w = r() * 2 - 1;
      const build = Math.min(1, t / 0.08);
      d[i] = hp.p(lp2.p(lp1.p(w))) * Math.exp(-t * decay) * build * build;
    }
    if (early) {
      // Sparse early reflections: differ per channel for width.
      for (let k = 0; k < 14; k++) {
        const t = predelay * 0.4 + 0.004 + r() * 0.085 + ch * 0.0013 * k;
        const i = Math.floor(t * SR);
        if (i < n) d[i] += (r() < 0.5 ? -1 : 1) * (0.35 + 0.4 * r()) * Math.exp(-t * 14);
      }
    }
  }
  // Normalise energy so a send of 1.0 makes the tail sit near the dry level.
  let e = 0;
  for (let i = 0; i < n; i++) e += irL[i] * irL[i] + irR[i] * irR[i];
  const g = 1 / Math.sqrt(e / 2);
  for (let i = 0; i < n; i++) { irL[i] *= g; irR[i] *= g; }
  return { irL, irR, prep: prepareIR(irL, irR) };
}

// ---------------------------------------------------------------------------
// Dynamics
// ---------------------------------------------------------------------------

/** Stereo-linked feed-forward compressor with soft knee. Returns gain-reduction stats. */
export function compress(s, { threshold = -18, ratio = 2, attack = 0.03, release = 0.25, knee = 6, makeup = 0 } = {}) {
  const aA = Math.exp(-1 / (attack * SR)), aR = Math.exp(-1 / (release * SR));
  let env = 0, maxGr = 0;
  const mk = dbToGain(makeup);
  for (let i = 0; i < s.n; i++) {
    const x = Math.max(Math.abs(s.L[i]), Math.abs(s.R[i]));
    const xd = gainToDb(x);
    // Gain computer (soft knee).
    let over = xd - threshold, gr = 0;
    if (2 * over < -knee) gr = 0;
    else if (2 * Math.abs(over) <= knee) gr = (1 / ratio - 1) * (over + knee / 2) ** 2 / (2 * knee);
    else gr = (1 / ratio - 1) * over;
    const target = -gr; // positive dB of reduction
    env = target > env ? aA * env + (1 - aA) * target : aR * env + (1 - aR) * target;
    if (env > maxGr) maxGr = env;
    const g = dbToGain(-env) * mk;
    s.L[i] *= g; s.R[i] *= g;
  }
  return { maxGr };
}

// 4x oversampling interpolator for true-peak estimates (windowed sinc, 12 taps per phase).
const TP_TAPS = 12;
const tpPhases = (() => {
  const ph = [];
  for (let p = 1; p < 4; p++) {
    const frac = p / 4, h = new Float64Array(TP_TAPS);
    let sum = 0;
    for (let k = 0; k < TP_TAPS; k++) {
      const x = k - TP_TAPS / 2 + 1 - frac;
      const sinc = x === 0 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x);
      const w = 0.5 + 0.5 * Math.cos(Math.PI * x / (TP_TAPS / 2 + 0.5));
      h[k] = sinc * w; sum += h[k];
    }
    for (let k = 0; k < TP_TAPS; k++) h[k] /= sum;
    ph.push(h);
  }
  return ph;
})();

/** Per-sample peak (max of sample and the three interpolated points after it), absolute value. */
export function truePeakTrack(a) {
  const n = a.length, out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let m = Math.abs(a[i]);
    for (const h of tpPhases) {
      let acc = 0;
      for (let k = 0; k < TP_TAPS; k++) {
        const j = i + k - TP_TAPS / 2 + 1;
        if (j >= 0 && j < n) acc += a[j] * h[k];
      }
      const v = Math.abs(acc);
      if (v > m) m = v;
    }
    out[i] = m;
  }
  return out;
}

/** Look-ahead true-peak limiter. ceilingDb in dBTP. */
export function limit(s, { ceilingDb = -1.3, lookahead = 0.005, release = 0.12 } = {}) {
  const n = s.n, L = Math.max(2, Math.floor(lookahead * SR));
  const c = dbToGain(ceilingDb);
  const pl = truePeakTrack(s.L), pr = truePeakTrack(s.R);
  const req = new Float32Array(n);
  for (let i = 0; i < n; i++) { const p = Math.max(pl[i], pr[i]); req[i] = p > c ? c / p : 1; }
  // Sliding minimum over [i, i+L] (monotonic deque).
  const a = new Float32Array(n);
  const dq = new Int32Array(n); let h = 0, t = 0;
  let j = 0;
  for (let i = 0; i < n; i++) {
    while (j < n && j <= i + L) { while (t > h && req[dq[t - 1]] >= req[j]) t--; dq[t++] = j; j++; }
    while (dq[h] < i) h++;
    a[i] = req[dq[h]];
  }
  // Moving average of the past L values: guarantees gain <= requirement.
  const b = new Float32Array(n);
  let acc = 0;
  for (let i = 0; i < n; i++) {
    acc += a[i]; if (i >= L) acc -= a[i - L];
    b[i] = acc / Math.min(i + 1, L);
    if (b[i] > a[i] && i < L) b[i] = a[i];
  }
  const rc = 1 - Math.exp(-1 / (release * SR));
  let g = 1, minG = 1;
  for (let i = 0; i < n; i++) {
    g = b[i] < g ? b[i] : g + (b[i] - g) * rc;
    if (g < minG) minG = g;
    s.L[i] *= g; s.R[i] *= g;
  }
  return { maxGrDb: -gainToDb(minG) };
}

// ---------------------------------------------------------------------------
// Loudness (ITU-R BS.1770-4) and analysis
// ---------------------------------------------------------------------------

function kWeight(a) {
  const out = new Float64Array(a.length);
  // 48 kHz coefficients from BS.1770.
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  const s1b = [1.53512485958697, -2.69169618940638, 1.19839281085285], s1a = [-1.69065929318241, 0.73248077421585];
  for (let i = 0; i < a.length; i++) {
    const x = a[i];
    const y = s1b[0] * x + s1b[1] * x1 + s1b[2] * x2 - s1a[0] * y1 - s1a[1] * y2;
    x2 = x1; x1 = x; y2 = y1; y1 = y; out[i] = y;
  }
  x1 = x2 = y1 = y2 = 0;
  const s2a = [-1.99004745483398, 0.99007225036621];
  for (let i = 0; i < a.length; i++) {
    const x = out[i];
    const y = x - 2 * x1 + x2 - s2a[0] * y1 - s2a[1] * y2;
    x2 = x1; x1 = x; y2 = y1; y1 = y; out[i] = y;
  }
  return out;
}

/** Integrated loudness (LUFS) plus a short-term (3 s) loudness curve sampled every 0.5 s. */
export function loudness(s) {
  const kl = kWeight(s.L), kr = kWeight(s.R);
  const blk = Math.floor(0.4 * SR), hop = Math.floor(0.1 * SR);
  const powers = [];
  for (let st = 0; st + blk <= s.n; st += hop) {
    let e = 0;
    for (let i = st; i < st + blk; i++) e += kl[i] * kl[i] + kr[i] * kr[i];
    powers.push(e / blk);
  }
  const lk = (p) => -0.691 + 10 * Math.log10(Math.max(p, 1e-20));
  const abs = powers.filter((p) => lk(p) > -70);
  const mean = (arr) => arr.reduce((x, y) => x + y, 0) / Math.max(1, arr.length);
  const rel = lk(mean(abs)) - 10;
  const gated = abs.filter((p) => lk(p) > rel);
  const integrated = lk(mean(gated));
  const st = [];
  const stBlk = 3 * SR, stHop = Math.floor(0.5 * SR);
  for (let s0 = 0; s0 + stBlk <= s.n; s0 += stHop) {
    let e = 0;
    for (let i = s0; i < s0 + stBlk; i += 4) e += kl[i] * kl[i] + kr[i] * kr[i];
    st.push({ t: (s0 + stBlk) / SR, lufs: lk(e / (stBlk / 4)) });
  }
  return { integrated, shortTerm: st };
}

export function peakDb(s) {
  let m = 0;
  for (let i = 0; i < s.n; i++) m = Math.max(m, Math.abs(s.L[i]), Math.abs(s.R[i]));
  return gainToDb(m);
}

// ---------------------------------------------------------------------------
// WAV I/O
// ---------------------------------------------------------------------------

/** 32-bit float stereo WAV. */
export function wavFloat(s) {
  const n = s.n, dataBytes = n * 2 * 4;
  const buf = Buffer.alloc(44 + dataBytes);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + dataBytes, 4); buf.write('WAVE', 8);
  buf.write('fmt ', 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(3, 20); buf.writeUInt16LE(2, 22);
  buf.writeUInt32LE(SR, 24); buf.writeUInt32LE(SR * 8, 28); buf.writeUInt16LE(8, 32); buf.writeUInt16LE(32, 34);
  buf.write('data', 36); buf.writeUInt32LE(dataBytes, 40);
  let o = 44;
  for (let i = 0; i < n; i++) { buf.writeFloatLE(s.L[i], o); buf.writeFloatLE(s.R[i], o + 4); o += 8; }
  return buf;
}

/** 24-bit PCM stereo WAV with TPDF dither. */
export function wav24(s, seed = 99) {
  const r = rng(seed);
  const n = s.n, dataBytes = n * 2 * 3;
  const buf = Buffer.alloc(44 + dataBytes);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + dataBytes, 4); buf.write('WAVE', 8);
  buf.write('fmt ', 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(2, 22);
  buf.writeUInt32LE(SR, 24); buf.writeUInt32LE(SR * 6, 28); buf.writeUInt16LE(6, 32); buf.writeUInt16LE(24, 34);
  buf.write('data', 36); buf.writeUInt32LE(dataBytes, 40);
  let o = 44;
  const full = 8388607;
  for (let i = 0; i < n; i++) {
    for (const ch of [s.L, s.R]) {
      const x = ch[i];
      let v = x === 0 ? 0 : Math.round(x * full + (r() - r()));
      v = clamp(v, -full - 1, full);
      buf.writeIntLE(v, o, 3); o += 3;
    }
  }
  return buf;
}
