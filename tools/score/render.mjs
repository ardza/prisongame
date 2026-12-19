#!/usr/bin/env node
// Greywater trailer score renderer.
//
//   node tools/score/render.mjs --edl tools/score/edl.example.json --out /path/to/outdir
//
// Options:
//   --lufs -14.5     integrated loudness target for mix.wav (the trailer mux adds the intro on top)
//   --tp -1.2        true-peak ceiling (dBTP) for mix.wav
//   --sfx-gain 1     extra gain on the SFX stem in the mix
//   --no-analyze     skip the analysis report
//
// Writes (48 kHz stereo):
//   stems/strings.wav stems/brass.wav stems/perc.wav stems/keys.wav stems/fx.wav  (32-bit float)
//   score.wav  (music only, ducked under dialogue; 32-bit float)
//   sfx.wav    (sound effects only; 32-bit float)
//   mix.wav    (score + sfx, mastered to -14.5 LUFS / -1.2 dBTP; 24-bit PCM)
//   beats.json (beat/bar grid, chords and motif for the editor)
//   report.json (loudness, peaks, hit-timing check)
//
// Stems and score/sfx carry the same gain as the mix before its bus compressor
// and limiter, so stems summed ~= mix. Everything is synthesised; no samples.

import fs from 'node:fs';
import path from 'node:path';
import {
  SR, Stereo, Biquad, filtS, chorus, width, convolve, makeHall, compress, limit, loudness,
  dbToGain, gainToDb, wavFloat, wav24, peakDb, truePeakTrack,
} from './lib/dsp.mjs';
import { compose, resolveSilences, sectionMood } from './lib/compose.mjs';
import { renderSfx } from './lib/sfx.mjs';
import { analyze } from './lib/analyze.mjs';

const args = process.argv.slice(2);
const opt = (name, def) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : def; };
const edlPath = opt('--edl');
const outDir = opt('--out');
if (!edlPath || !outDir) {
  console.error('usage: node tools/score/render.mjs --edl <edl.json> --out <dir> [--lufs -14] [--tp -1.2] [--sfx-gain 1]');
  process.exit(1);
}
const TARGET = +opt('--lufs', -14.5), CEIL = +opt('--tp', -1.2), SFX_GAIN = +opt('--sfx-gain', 1);
const edl = JSON.parse(fs.readFileSync(edlPath, 'utf8'));
fs.mkdirSync(path.join(outDir, 'stems'), { recursive: true });

const t0 = Date.now();
const lap = (m) => console.log(`[${((Date.now() - t0) / 1000).toFixed(1)}s] ${m}`);
const N = Math.ceil((edl.duration + 0.05) * SR);
const STEMS = ['strings', 'brass', 'perc', 'keys', 'fx', 'sfx'];
const MUSIC = STEMS.filter((s) => s !== 'sfx');

// Reverbs: a concert hall for the orchestra, a bigger space for brass and FX, a concrete yard for SFX.
lap('building impulse responses');
const halls = {
  hall: makeHall({ seconds: 4.5, rt60: 3.4, predelay: 0.024, dark: 0.45, seed: 11 }),
  big: makeHall({ seconds: 6.5, rt60: 5.2, predelay: 0.035, dark: 0.35, seed: 23 }),
  yard: makeHall({ seconds: 2.8, rt60: 1.7, predelay: 0.012, dark: 0.6, seed: 31, bright: 7000 }),
};

// Eras: everything before a "silence" hit lives in one set of stems, everything after
// in the next, so reverb tails from before the cut cannot leak into the title.
const silenceTimes = resolveSilences(edl).silences.map((w) => w.t);
const eras = [];
function era(t) {
  let k = 0;
  while (k < silenceTimes.length && t >= silenceTimes[k] - 1e-6) k++;
  if (!eras[k]) {
    eras[k] = {};
    for (const s of STEMS) eras[k][s] = { dry: new Stereo(N), send: new Stereo(N) };
  }
  return eras[k];
}
era(0);

lap('composing');
const { log, silences, meta } = compose(edl, era, halls);
log.forEach((l) => console.log(l));
lap('rendering sfx');
(edl.sfx ?? []).forEach((ev, i) => renderSfx(era(ev.t).sfx, ev, 9000 + i * 17));

// ---------------------------------------------------------------------------
// Bus processing
// ---------------------------------------------------------------------------
const BUS = {
  strings: { eq: [['hp', 38, 0.7], ['peak', 290, 0.9, -3.5], ['peak', 650, 1.2, 1.5], ['peak', 2900, 0.9, 1.5], ['highshelf', 9500, 0.7, -2]], chorus: true, width: 1.3, ir: 'hall', sendHp: 240 },
  brass: { eq: [['hp', 30, 0.7], ['peak', 330, 0.9, -3]], width: 1.15, ir: 'big', sendHp: 160 },
  perc: { eq: [['hp', 30, 0.7], ['peak', 380, 1, -3]], width: 1.1, ir: 'hall', sendHp: 150 },
  keys: { eq: [['hp', 55, 0.7], ['peak', 300, 0.9, -2]], width: 1.2, ir: 'hall', sendHp: 200 },
  fx: { eq: [['hp', 22, 0.7], ['peak', 330, 0.9, -2]], width: 1.2, ir: 'big', sendHp: 150 },
  sfx: { eq: [['hp', 40, 0.7]], width: 1.0, ir: 'yard', sendHp: 200 },
};

// Gates: era k is audible from the previous silence's resume time until its own silence.
function eraGate(k) {
  const g = new Float32Array(N).fill(1);
  const fadeIn = Math.floor(0.05 * SR), cut = Math.floor(0.004 * SR);
  const pre = Math.floor(((edl.introEnd ?? 0) - 0.95) * SR);
  for (let i = 0; i < Math.min(N, pre + fadeIn); i++) g[i] = i < pre ? 0 : (i - pre) / fadeIn;
  if (k > 0) { const r = Math.floor(silences[k - 1].resume * SR); for (let i = 0; i < Math.min(N, r); i++) g[i] = 0; }
  if (k < silences.length) {
    const c = Math.floor(silences[k].t * SR);
    for (let i = Math.max(0, c - cut); i < N; i++) g[i] *= i >= c ? 0 : (c - i) / cut;
  }
  const fo = Math.floor(1.8 * SR);
  for (let i = Math.max(0, N - fo); i < N; i++) g[i] *= (N - i) / fo;
  return g;
}

function sectionMask(moods, fade) {
  const m = new Float32Array(N);
  for (const s of edl.sections ?? []) {
    if (!moods.includes(sectionMood(s).mood)) continue;
    for (let i = Math.max(0, Math.floor((s.start - fade) * SR)); i < Math.min(N, Math.ceil((s.end + fade) * SR)); i++) {
      const t = i / SR;
      m[i] = Math.max(m[i], Math.min(1, (t - (s.start - fade)) / fade, ((s.end + fade) - t) / fade));
    }
  }
  return m;
}

lap('mixing buses (EQ, chorus, convolution reverb)');
const out = {};
for (const name of STEMS) out[name] = new Stereo(N);
eras.forEach((e, k) => {
  const gate = eraGate(k);
  for (const name of STEMS) {
    const b = BUS[name], st = e[name];
    for (const [type, f, q, g] of b.eq) filtS(st.dry, type, f, q, g ?? 0);
    if (b.chorus) chorus(st.dry, { mix: 0.3 });
    filtS(st.send, 'hp', b.sendHp, 0.7);
    filtS(st.send, 'peak', 350, 0.8, -3);
    const wet = convolve(st.send, halls[b.ir].prep);
    for (let i = 0; i < N; i++) {
      out[name].L[i] += (st.dry.L[i] + wet.L[i]) * gate[i];
      out[name].R[i] += (st.dry.R[i] + wet.R[i]) * gate[i];
    }
  }
  lap(`  era ${k} done`);
});
// Fog sections: trim the 200-400 Hz build-up (drone harmonics, wind, foghorn) on every stem.
{
  const mask = sectionMask(['fog'], 0.6);
  for (const name of STEMS) {
    const s = out[name];
    for (const ch of [s.L, s.R]) {
      const b1 = new Biquad('peak', 290, 0.9, -4), b2 = new Biquad('lowshelf', 160, 0.7, -1.5);
      for (let i = 0; i < N; i++) { const y = b2.p(b1.p(ch[i])); ch[i] += (y - ch[i]) * mask[i]; }
    }
  }
}

// Riot and climax: sidechain the low end (< 160 Hz) of strings, brass and FX under the taiko,
// so the drums punch through instead of sitting in a sustained low-frequency wash.
{
  const mask = sectionMask(['riot', 'climax'], 0.3);
  const perc = out.perc, lp1 = new Biquad('lp', 150, 0.707), lp2 = new Biquad('lp', 150, 0.707);
  const env = new Float32Array(N);
  const aA = Math.exp(-1 / (0.002 * SR)), aR = Math.exp(-1 / (0.14 * SR));
  let e = 0;
  for (let i = 0; i < N; i++) {
    const x = Math.abs(lp2.p(lp1.p((perc.L[i] + perc.R[i]) * 0.5)));
    e = x > e ? aA * e + (1 - aA) * x : aR * e + (1 - aR) * x;
    env[i] = e;
  }
  const vals = [];
  for (let i = 0; i < N; i += 64) if (mask[i] > 0.5) vals.push(env[i]);
  vals.sort((a, b) => a - b);
  const ref = vals.length ? vals[Math.floor(vals.length * 0.95)] : 1;
  const DEPTH = { strings: 0.65, brass: 0.5, fx: 0.55 };
  { let s = 0, c = 0; for (let i = 0; i < N; i += 64) if (mask[i] > 0.99) { s += Math.min(1, env[i] / ref); c++; }
    console.log(`  sidechain: ref ${ref.toExponential(2)}, mean key ${(s / Math.max(1, c)).toFixed(2)} -> strings low end avg ${(20 * Math.log10(1 - 0.65 * s / Math.max(1, c))).toFixed(1)} dB`); }
  for (const [name, depth] of Object.entries(DEPTH)) {
    for (const ch of [out[name].L, out[name].R]) {
      const c1 = new Biquad('lp', 160, 0.707), c2 = new Biquad('lp', 160, 0.707);
      for (let i = 0; i < N; i++) {
        const low = c2.p(c1.p(ch[i]));
        if (mask[i] === 0) continue;
        const g = 1 - depth * Math.min(1, env[i] / ref) * mask[i];
        ch[i] += low * (g - 1);
      }
    }
  }
}
for (const name of STEMS) width(out[name], BUS[name].width);

// Stem balance (dB), set by ear-substitute analysis: score hits on top, SFX under the hits.
const TRIM = { strings: -3, brass: 2, perc: 4, keys: 3, fx: 0, sfx: -3 };
for (const name of STEMS) { const g = dbToGain(TRIM[name]); for (let i = 0; i < N; i++) { out[name].L[i] *= g; out[name].R[i] *= g; } }

// Dialogue ducking (score only), about -6 dB with 0.3 s ramps.
const duck = new Float32Array(N).fill(1);
for (const d of edl.dialogue ?? []) {
  const a = d.t - 0.3, b = d.t + d.dur + 0.3;
  for (let i = Math.max(0, Math.floor(a * SR)); i < Math.min(N, Math.ceil(b * SR)); i++) {
    const t = i / SR;
    const x = Math.min(1, (t - a) / 0.3, (b - t) / 0.3);
    duck[i] = Math.min(duck[i], 1 - 0.5 * Math.max(0, x));
  }
}

const score = new Stereo(N), sfx = out.sfx;
for (const name of MUSIC) for (let i = 0; i < N; i++) { score.L[i] += out[name].L[i] * duck[i]; score.R[i] += out[name].R[i] * duck[i]; }
for (let i = 0; i < N; i++) { sfx.L[i] *= SFX_GAIN; sfx.R[i] *= SFX_GAIN; }

// ---------------------------------------------------------------------------
// Master
// ---------------------------------------------------------------------------
lap('mastering');
const pre = new Stereo(N);
for (let i = 0; i < N; i++) { pre.L[i] = score.L[i] + sfx.L[i]; pre.R[i] = score.R[i] + sfx.R[i]; }
filtS(pre, 'hp', 28, 0.7);
filtS(pre, 'hp', 28, 0.7);
filtS(pre, 'lowshelf', 70, 0.7, -1.5);
filtS(pre, 'highshelf', 8000, 0.7, 2);
const l0 = loudness(pre).integrated;
const preGain = dbToGain(-17 - l0);
for (let i = 0; i < N; i++) { pre.L[i] *= preGain; pre.R[i] *= preGain; }
const comp = compress(pre, { threshold: -12, ratio: 2, attack: 0.03, release: 0.3, knee: 8 });
// Gentle tape-style saturation for glue (mostly affects the loudest hits).
for (let i = 0; i < N; i++) { pre.L[i] = Math.tanh(pre.L[i] * 1.1) / 1.1; pre.R[i] = Math.tanh(pre.R[i] * 1.1) / 1.1; }

let gainDb = TARGET - loudness(pre).integrated, mix, lim, lufs;
for (let it = 0; it < 4; it++) {
  mix = new Stereo(N);
  const g = dbToGain(gainDb);
  for (let i = 0; i < N; i++) { mix.L[i] = pre.L[i] * g; mix.R[i] = pre.R[i] * g; }
  lim = limit(mix, { ceilingDb: CEIL - 0.1 });
  lufs = loudness(mix).integrated;
  console.log(`  master pass ${it + 1}: gain ${gainDb.toFixed(2)} dB, limiter ${lim.maxGrDb.toFixed(2)} dB, ${lufs.toFixed(2)} LUFS`);
  if (Math.abs(lufs - TARGET) < 0.08) break;
  gainDb += TARGET - lufs;
}
// Keep silence truly silent.
for (const w of silences) for (let i = Math.floor(w.t * SR); i < Math.min(N, Math.floor(w.resume * SR)); i++) { mix.L[i] = 0; mix.R[i] = 0; }

// Stems at the mix's pre-dynamics gain.
const stemGain = preGain * dbToGain(gainDb);
const writeF = (file, s, g) => {
  const c = new Stereo(N);
  for (let i = 0; i < N; i++) { c.L[i] = s.L[i] * g; c.R[i] = s.R[i] * g; }
  fs.writeFileSync(path.join(outDir, file), wavFloat(c));
};
lap('writing files');
for (const name of MUSIC) writeF(`stems/${name}.wav`, out[name], stemGain * 1);
writeF('score.wav', score, stemGain);
writeF('sfx.wav', sfx, stemGain);
fs.writeFileSync(path.join(outDir, 'mix.wav'), wav24(mix));
fs.writeFileSync(path.join(outDir, 'beats.json'), JSON.stringify(meta, null, 1));

if (!args.includes('--no-analyze')) {
  lap('analysing');
  const tp = Math.max(...[mix.L, mix.R].map((a) => { const t = truePeakTrack(a); let m = 0; for (const v of t) if (v > m) m = v; return m; }));
  const rep = analyze(mix, edl, silences, { lufs, truePeakDb: gainToDb(tp), samplePeakDb: peakDb(mix), compressorMaxGrDb: comp.maxGr, limiterMaxGrDb: lim.maxGrDb });
  const stemLufs = {};
  for (const name of STEMS) { const c = new Stereo(N); for (let i = 0; i < N; i++) { c.L[i] = out[name].L[i] * stemGain; c.R[i] = out[name].R[i] * stemGain; } stemLufs[name] = +loudness(c).integrated.toFixed(1); }
  rep.stemLufs = stemLufs;
  fs.writeFileSync(path.join(outDir, 'report.json'), JSON.stringify(rep, null, 1));
  console.log(JSON.stringify({ lufs: rep.lufs, truePeakDb: rep.truePeakDb, stemLufs, sections: rep.sections, hits: rep.hits.map((h) => `${h.kind}@${h.t}:${h.offsetMs ?? h.rmsDb}`) }, null, 1));
}
lap('done');
