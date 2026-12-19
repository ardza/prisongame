// Greywater trailer score: self-check analysis of the final mix.
// Hit timing (onset detection near each EDL hit), silence check, DC offset,
// clipping, per-section loudness and low-mid (200-400 Hz) share.

import { SR, Biquad, loudness, gainToDb } from './dsp.mjs';

export function analyze(mix, edl, silences, extra = {}) {
  const n = mix.n;
  // 2 ms energy envelope.
  const hop = Math.floor(0.002 * SR), F = Math.floor(n / hop);
  const env = new Float64Array(F);
  for (let f = 0; f < F; f++) {
    let e = 0;
    for (let i = f * hop; i < (f + 1) * hop; i++) e += mix.L[i] * mix.L[i] + mix.R[i] * mix.R[i];
    env[f] = 10 * Math.log10(e / hop + 1e-12);
  }
  const hits = [];
  for (const h of edl.hits ?? []) {
    if (h.kind === 'silence') {
      const w = silences.find((s) => (s.hits ?? [s.t]).includes(h.t));
      if (!w) { hits.push({ kind: h.kind, t: h.t, note: 'ignored (inside a shot, no black nearby)' }); continue; }
      let e = 0, c = 0;
      const a = Math.floor((w.t + 0.002) * SR), b = Math.floor((w.resume - 0.002) * SR);
      for (let i = a; i < b; i++) { e += mix.L[i] * mix.L[i] + mix.R[i] * mix.R[i]; c++; }
      // Energy just before the cut, to prove it is a hard cut.
      let eb = 0;
      for (let i = a - Math.floor(0.2 * SR); i < a - Math.floor(0.01 * SR); i++) eb += mix.L[i] * mix.L[i] + mix.R[i] * mix.R[i];
      hits.push({ kind: h.kind, t: h.t, window: [w.t, w.resume], rmsDb: e === 0 ? -Infinity : +(10 * Math.log10(e / c)).toFixed(1), beforeDb: +(10 * Math.log10(eb / (0.19 * SR))).toFixed(1), silenceSec: +(w.resume - w.t).toFixed(2) });
      continue;
    }
    if (h.kind === 'riser_to') {
      // A riser should peak right before t.
      const f0 = Math.floor((h.t - 1.0) * SR / hop), f1 = Math.floor((h.t + 0.05) * SR / hop);
      let best = f0;
      for (let f = f0; f < f1; f++) if (env[f] > env[best]) best = f;
      hits.push({ kind: h.kind, t: h.t, peakAtMs: Math.round(((best * hop) / SR - h.t) * 1000) });
      continue;
    }
    const f0 = Math.max(6, Math.floor((h.t - 0.15) * SR / hop)), f1 = Math.min(F - 1, Math.floor((h.t + 0.15) * SR / hop));
    // Candidate onsets: frames where energy rises > 6 dB over 10 ms. Take the one nearest t.
    const tf = (h.t * SR) / hop;
    let best = -1, bestD = 0;
    for (let f = f0; f < f1; f++) {
      const d = env[f] - env[f - 5];
      if (d < 6) continue;
      // First frame of this rise.
      let on = f - 5;
      while (on < f && env[on + 1] - env[on] < 1) on++;
      if (best < 0 || Math.abs(on - tf) < Math.abs(best - tf)) { best = on; bestD = d; }
    }
    hits.push({ kind: h.kind, t: h.t, offsetMs: best < 0 ? null : Math.round(((best * hop) / SR - h.t) * 1000), riseDb: +bestD.toFixed(1) });
  }
  // Sections: short-term loudness and 200-400 Hz share.
  const lm = new Float64Array(n);
  {
    const a = new Biquad('hp', 200, 0.7), b = new Biquad('lp', 400, 0.7), c = new Biquad('hp', 200, 0.7), d = new Biquad('lp', 400, 0.7);
    for (let i = 0; i < n; i++) lm[i] = (b.p(a.p(mix.L[i])) + d.p(c.p(mix.R[i]))) * 0.5;
  }
  const sections = [];
  for (const s of edl.sections ?? []) {
    const a = Math.floor(s.start * SR), b = Math.min(n, Math.floor(s.end * SR));
    const seg = { n: b - a, L: mix.L.subarray(a, b), R: mix.R.subarray(a, b) };
    let et = 0, el = 0;
    for (let i = a; i < b; i++) { const m = (mix.L[i] + mix.R[i]) * 0.5; et += m * m; el += lm[i] * lm[i]; }
    const lu = seg.n > 0.5 * SR ? loudness(seg).integrated : NaN;
    sections.push({ name: s.name, mood: s.mood, lufs: +lu.toFixed(1), lowMidSharePct: +(100 * el / Math.max(1e-12, et)).toFixed(1) });
  }
  // Per-second RMS, and every shot/card span checked for dead air (100 ms frames below -60 dBFS).
  const perSecondRmsDb = [];
  for (let s = 0; s + SR <= n; s += SR) {
    let e = 0;
    for (let i = s; i < s + SR; i++) e += mix.L[i] * mix.L[i] + mix.R[i] * mix.R[i];
    perSecondRmsDb.push(e === 0 ? -Infinity : +(10 * Math.log10(e / (2 * SR))).toFixed(1));
  }
  const spans = [];
  for (const sh of edl.shots ?? []) {
    if (sh.kind === 'intro') continue;
    const fr = Math.floor(0.1 * SR);
    let run = 0, maxRun = 0, et = 0, cnt = 0;
    for (let s = Math.floor(sh.start * SR); s + fr <= Math.min(n, Math.floor(sh.end * SR)); s += fr) {
      let e = 0;
      for (let i = s; i < s + fr; i++) e += mix.L[i] * mix.L[i] + mix.R[i] * mix.R[i];
      et += e; cnt += fr;
      const db = 10 * Math.log10(e / (2 * fr) + 1e-30);
      run = db < -60 ? run + 1 : 0; if (run > maxRun) maxRun = run;
    }
    const rms = et === 0 ? -Infinity : +(10 * Math.log10(et / (2 * cnt))).toFixed(1);
    const silentSec = +(maxRun * 0.1).toFixed(1);
    spans.push({ start: sh.start, end: sh.end, kind: sh.kind, id: sh.id, rmsDb: rms, longestSilentRunSec: silentSec, ok: sh.kind === 'black' ? true : silentSec < 0.3 });
  }
  let dcL = 0, dcR = 0, clips = 0;
  for (let i = 0; i < n; i++) { dcL += mix.L[i]; dcR += mix.R[i]; if (Math.abs(mix.L[i]) >= 0.999 || Math.abs(mix.R[i]) >= 0.999) clips++; }
  let preIntroPeak = 0;
  for (let i = 0; i < Math.floor(((edl.introEnd ?? 0) - 1.0) * SR); i++) preIntroPeak = Math.max(preIntroPeak, Math.abs(mix.L[i]), Math.abs(mix.R[i]));
  return {
    lufs: +extra.lufs.toFixed(2), truePeakDb: +extra.truePeakDb.toFixed(2), samplePeakDb: +extra.samplePeakDb.toFixed(2),
    compressorMaxGrDb: +extra.compressorMaxGrDb.toFixed(1), limiterMaxGrDb: +extra.limiterMaxGrDb.toFixed(1),
    dcOffset: [+(dcL / n).toExponential(2), +(dcR / n).toExponential(2)], clippedSamples: clips,
    preIntroPeakDb: +gainToDb(preIntroPeak).toFixed(1),
    sections, hits, spans, perSecondRmsDb,
  };
}
