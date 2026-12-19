// Measures every UI sound recipe by rendering it offline in headless Chromium,
// then (optionally) rewrites TRIMS in src/core/sfxRecipes.ts so every recipe
// peaks at TARGET_PEAK_DB, and/or writes each render to a WAV file.
//
//   NODE_PATH=$(npm root -g) node scripts/sfx-calibrate.mjs            measure only
//   NODE_PATH=$(npm root -g) node scripts/sfx-calibrate.mjs --write    re-level and rebuild the lab
//   NODE_PATH=$(npm root -g) node scripts/sfx-calibrate.mjs --wav DIR  also write DIR/<event>_<variant>.wav
//   ... --json FILE  write the measurements as JSON
//
// Needs Playwright with Chromium (not a project dependency).
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, resolve, join } from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const recipesPath = resolve(root, 'src/core/sfxRecipes.ts');
const args = process.argv.slice(2);
const argVal = k => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : null; };
const WRITE = args.includes('--write');
const WAV = argVal('--wav');
const JSON_OUT = argVal('--json');
const db = x => (x > 0 ? 20 * Math.log10(x) : -Infinity);

const dec = b => { const u = Buffer.from(b, 'base64'); return new Float32Array(u.buffer, u.byteOffset, u.byteLength / 4); };

function analyse(ch) {
  let peak = 0, sum = 0, n = 0, dc = 0, clip = 0;
  for (const c of ch) for (const x of c) { const a = Math.abs(x); if (a > peak) peak = a; if (a >= 0.999) clip++; }
  // Active region: from first to last sample above -60 dB re peak.
  const thr = peak * 1e-3;
  let first = Infinity, last = 0;
  for (const c of ch) c.forEach((x, i) => { if (Math.abs(x) > thr) { if (i < first) first = i; if (i > last) last = i; } });
  for (const c of ch) for (let i = first; i <= last; i++) { sum += c[i] * c[i]; dc += c[i]; n++; }
  // Loudest 50 ms window (short-term RMS), mono sum.
  const W = 2400; let best = 0, acc = 0;
  const m = Array.from(ch[0], (x, i) => (x + ch[1][i]) / 2);
  for (let i = 0; i < m.length; i++) { acc += m[i] * m[i]; if (i >= W) acc -= m[i - W] * m[i - W]; best = Math.max(best, acc); }
  return { peak, rms: Math.sqrt(sum / n), rms50: Math.sqrt(best / W), dc: dc / n, clip, dur: (last - first) / 48000, lastSample: last };
}

function wav(ch, sr, len) {
  const n = Math.min(len, ch[0].length);
  const buf = Buffer.alloc(44 + n * 4);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + n * 4, 4); buf.write('WAVE', 8);
  buf.write('fmt ', 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(2, 22);
  buf.writeUInt32LE(sr, 24); buf.writeUInt32LE(sr * 4, 28); buf.writeUInt16LE(4, 32); buf.writeUInt16LE(16, 34);
  buf.write('data', 36); buf.writeUInt32LE(n * 4, 40);
  for (let i = 0; i < n; i++) for (let c = 0; c < 2; c++) {
    const v = Math.max(-1, Math.min(1, ch[c][i]));
    buf.writeInt16LE(Math.round(v * 32767), 44 + (i * 2 + c) * 2);
  }
  return buf;
}

async function measure() {
  execFileSync('node', [resolve(root, 'scripts/build-soundlab.mjs')], { stdio: 'inherit' });
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const page = await browser.newPage();
  await page.goto(pathToFileURL(resolve(root, 'soundlab/index.html')).href);
  const meta = await page.evaluate(() => ({
    events: GreywaterSfx.EVENTS.map(e => e.key), variants: GreywaterSfx.VARIANTS,
    target: GreywaterSfx.TARGET_PEAK_DB, trims: GreywaterSfx.TRIMS,
    introTarget: GreywaterSfx.INTRO_PEAK_DB, introTrims: GreywaterSfx.INTRO_TRIMS,
  }));
  const rows = [];
  for (const ev of meta.events) for (const v of meta.variants) {
    const r = await page.evaluate(([e, vv]) => window.__renderOffline(e, vv, 1), [ev, v]);
    r.ch = r.ch.map(dec);
    const a = analyse(r.ch);
    rows.push({ key: `${ev}_${v}`, ev, v, trim: meta.trims[`${ev}_${v}`] ?? 1, ...a, ch: r.ch, sr: r.sr });
  }
  for (const v of meta.variants) {
    const r = await page.evaluate(vv => window.__renderIntroOffline(vv), v);
    r.ch = r.ch.map(dec);
    rows.push({ key: `intro_${v}`, ev: 'intro', v, intro: true, trim: meta.introTrims[v] ?? 1, ...analyse(r.ch), ch: r.ch, sr: r.sr });
  }
  await browser.close();
  return { meta, rows };
}

let { meta, rows } = await measure();
if (WRITE) {
  for (let pass = 0; pass < 2; pass++) {
    const trims = {}, itrims = {};
    for (const r of rows) {
      if (r.intro) itrims[r.v] = +(r.trim * Math.pow(10, (meta.introTarget - db(r.peak)) / 20)).toFixed(4);
      else trims[r.key] = +(r.trim * Math.pow(10, (meta.target - db(r.peak)) / 20)).toFixed(4);
    }
    const block = (name, o) => `export const ${name}: Record<string, number> = {\n` +
      Object.entries(o).map(([k, v]) => `  ${k}: ${v},`).join('\n') + '\n};';
    const src = readFileSync(recipesPath, 'utf8');
    const next = src
      .replace(/\/\/ @@TRIMS_START\n[\s\S]*?\/\/ @@TRIMS_END/, `// @@TRIMS_START\n${block('TRIMS', trims)}\n// @@TRIMS_END`)
      .replace(/\/\/ @@INTRO_TRIMS_START\n[\s\S]*?\/\/ @@INTRO_TRIMS_END/, `// @@INTRO_TRIMS_START\n${block('INTRO_TRIMS', itrims)}\n// @@INTRO_TRIMS_END`);
    writeFileSync(recipesPath, next);
    ({ meta, rows } = await measure());
  }
}

const f = x => (x === -Infinity ? '-inf' : x.toFixed(1)).padStart(6);
console.log('sound        peak dBFS  RMS dB  RMS50ms dB   DC        clip  dur s');
for (const r of rows) {
  console.log(`${r.key.padEnd(12)} ${f(db(r.peak))}    ${f(db(r.rms))}  ${f(db(r.rms50))}     ${r.dc.toExponential(1).padStart(8)}  ${String(r.clip).padStart(4)}  ${r.dur.toFixed(2)}`);
}
const peaks = rows.filter(r => !r.intro).map(r => db(r.peak));
console.log(`UI peak spread: ${Math.min(...peaks).toFixed(2)} .. ${Math.max(...peaks).toFixed(2)} dBFS (target ${meta.target})`);
const ip = rows.filter(r => r.intro).map(r => db(r.peak));
console.log(`intro peak spread: ${Math.min(...ip).toFixed(2)} .. ${Math.max(...ip).toFixed(2)} dBFS (target ${meta.introTarget})`);
if (WAV) {
  mkdirSync(WAV, { recursive: true });
  for (const r of rows) writeFileSync(join(WAV, `${r.key}.wav`), wav(r.ch, r.sr, r.lastSample + Math.round(r.sr * 0.02)));
  console.log(`wrote ${rows.length} WAVs to ${WAV}`);
}
if (JSON_OUT) writeFileSync(JSON_OUT, JSON.stringify(rows.map(({ ch, ...r }) => ({ ...r, peakDb: db(r.peak), rmsDb: db(r.rms), rms50Db: db(r.rms50) })), null, 1));
