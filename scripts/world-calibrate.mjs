// Levels every in-world sound recipe (src/audio/worldRecipes.ts) by rendering it offline in headless
// Chromium, rewrites WORLD_TRIMS so each recipe peaks at its WORLD_DEFS target, and prints a loudness table.
//
//   NODE_PATH=$(npm root -g) node scripts/world-calibrate.mjs                measure only
//   NODE_PATH=$(npm root -g) node scripts/world-calibrate.mjs --write        re-level (rewrites WORLD_TRIMS)
//   ... --wav DIR     also write DIR/<name>.wav (calibrated, distance 0, dry)
//   ... --tour FILE   also write a "sound tour" WAV (every sound in catalogue order, short gaps) and FILE.cues.json
//   ... --json FILE   write the measurements as JSON
//
// Needs Playwright with Chromium (not a project dependency). esbuild ships with Vite.
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve, join } from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const esbuild = require(resolve(root, 'node_modules/esbuild'));
const recipesPath = resolve(root, 'src/audio/worldRecipes.ts');
const args = process.argv.slice(2);
const argVal = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : null; };
const WRITE = args.includes('--write');
const WAV = argVal('--wav'), TOUR = argVal('--tour'), JSON_OUT = argVal('--json');
const SR = 48000;
const db = (x) => (x > 0 ? 20 * Math.log10(x) : -Infinity);
const dec = (b) => { const u = Buffer.from(b, 'base64'); return new Float32Array(u.buffer, u.byteOffset, u.byteLength / 4); };

function analyse(ch) {
  let peak = 0, clip = 0;
  for (const c of ch) for (const x of c) { const a = Math.abs(x); if (a > peak) peak = a; if (a >= 0.999) clip++; }
  const thr = peak * 1e-3;
  let first = Infinity, last = 0;
  for (const c of ch) c.forEach((x, i) => { if (Math.abs(x) > thr) { if (i < first) first = i; if (i > last) last = i; } });
  let sum = 0, n = 0, dc = 0;
  for (const c of ch) for (let i = first; i <= last; i++) { sum += c[i] * c[i]; dc += c[i]; n++; }
  const W = 2400; let best = 0, acc = 0;
  const m = Array.from(ch[0], (x, i) => (x + ch[1][i]) / 2);
  for (let i = 0; i < m.length; i++) { acc += m[i] * m[i]; if (i >= W) acc -= m[i - W] * m[i - W]; best = Math.max(best, acc); }
  // click check: the first and last 2 ms of the active region must be quiet relative to the peak
  const edge = Math.abs(m[Math.max(0, first)] || 0);
  return { peak, rms: Math.sqrt(sum / Math.max(1, n)), rms50: Math.sqrt(best / W), dc: dc / Math.max(1, n), clip, dur: (last - first) / SR, first, last, edgeDb: db(edge / (peak || 1)) };
}

function wav(ch, len) {
  const n = Math.min(len, ch[0].length);
  const buf = Buffer.alloc(44 + n * 4);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + n * 4, 4); buf.write('WAVE', 8);
  buf.write('fmt ', 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(2, 22);
  buf.writeUInt32LE(SR, 24); buf.writeUInt32LE(SR * 4, 28); buf.writeUInt16LE(4, 32); buf.writeUInt16LE(16, 34);
  buf.write('data', 36); buf.writeUInt32LE(n * 4, 40);
  for (let i = 0; i < n; i++) for (let c = 0; c < 2; c++) buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, ch[c][i])) * 32767), 44 + (i * 2 + c) * 2);
  return buf;
}

async function bundle() {
  const r = await esbuild.build({ entryPoints: [recipesPath], bundle: true, format: 'iife', globalName: 'GWWorld', write: false, target: 'es2020' });
  return r.outputFiles[0].text;
}

async function measure(page, raw) {
  return page.evaluate(async ([raw]) => {
    const W = window.GWWorld;
    const enc = (f) => { const u = new Uint8Array(f.buffer); let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); };
    const out = [];
    for (const name of W.WORLD_NAMES) {
      const def = W.WORLD_DEFS[name];
      const saved = W.WORLD_TRIMS[name];
      if (raw) W.WORLD_TRIMS[name] = 1;
      const len = def.loop ? 2.6 : 7.5;
      const seeds = raw ? [11, 23, 37, 51] : [11];
      let best = null;
      for (const seed of seeds) {
        const ctx = new OfflineAudioContext(2, Math.ceil(48000 * len), 48000);
        if (def.loop) { const h = W.startLoop(ctx, ctx.destination, name, 0.01); h.stop(2.4); }
        else W.renderWorld(ctx, ctx.destination, name, 0.01, 1, 1, seed);
        const buf = await ctx.startRendering();
        const ch = [buf.getChannelData(0), buf.getChannelData(1)];
        let pk = 0; for (const c of ch) for (const x of c) pk = Math.max(pk, Math.abs(x));
        if (!best || pk > best.pk) best = { pk, ch: ch.map(enc) };
      }
      if (raw) W.WORLD_TRIMS[name] = saved;
      out.push({ name, def, ch: best.ch });
    }
    return out;
  }, [raw]);
}

const browser = await chromium.launch();
const page = await browser.newPage();
await page.setContent('<html><body></body></html>');
await page.addScriptTag({ content: await bundle() });

if (WRITE) {
  const rows = await measure(page, true);
  const trims = {};
  for (const r of rows) { const a = analyse(r.ch.map(dec)); trims[r.name] = +(Math.pow(10, (r.def.peak - db(a.peak)) / 20)).toFixed(4); }
  const block = 'export const WORLD_TRIMS: Record<string, number> = {\n' + Object.entries(trims).map(([k, v]) => `  '${k}': ${v},`).join('\n') + '\n};';
  const src = readFileSync(recipesPath, 'utf8');
  writeFileSync(recipesPath, src.replace(/\/\/ @@WORLD_TRIMS_START\n[\s\S]*?\/\/ @@WORLD_TRIMS_END/, `// @@WORLD_TRIMS_START\n${block}\n// @@WORLD_TRIMS_END`));
  await page.setContent('<html><body></body></html>');
  await page.addScriptTag({ content: await bundle() });
}

const rows = (await measure(page, false)).map((r) => { const ch = r.ch.map(dec); return { ...r, chd: ch, ...analyse(ch) }; });
await browser.close();

const f = (x, w = 6) => (x === -Infinity ? '-inf' : x.toFixed(1)).padStart(w);
console.log('sound               cat    target  peak dBFS  RMS dB  RMS50 dB  dur s  clip  label');
for (const r of rows) console.log(`${r.name.padEnd(19)} ${r.def.cat.padEnd(6)} ${f(r.def.peak)}  ${f(db(r.peak))}     ${f(db(r.rms))}  ${f(db(r.rms50))}   ${r.dur.toFixed(2)}  ${String(r.clip).padStart(4)}  ${r.def.label}`);
const off = rows.map((r) => Math.abs(db(r.peak) - r.def.peak));
console.log(`max deviation from target peak: ${Math.max(...off).toFixed(2)} dB; clipped samples: ${rows.reduce((s, r) => s + r.clip, 0)}`);

if (WAV) {
  mkdirSync(WAV, { recursive: true });
  for (const r of rows) writeFileSync(join(WAV, `${r.name}.wav`), wav(r.chd, r.last + Math.round(SR * 0.05)));
  console.log(`wrote ${rows.length} WAVs to ${WAV}`);
}
if (TOUR) {
  const gap = Math.round(SR * 0.45);
  const parts = [], cues = [];
  let total = 0;
  for (const r of rows) {
    cues.push({ name: r.name, label: r.def.label, at: total / SR });
    const n = r.last + Math.round(SR * 0.05);
    // steps and ticks are short: play them four times so they can be judged in rhythm
    const reps = r.def.cat === 'step' || r.def.cat === 'tick' ? 4 : 1;
    for (let k = 0; k < reps; k++) { parts.push([r.chd, n, k === reps - 1 ? gap : Math.round(SR * 0.32) - Math.min(n, Math.round(SR * 0.3))]); total += n + Math.max(0, k === reps - 1 ? gap : Math.round(SR * 0.32) - Math.min(n, Math.round(SR * 0.3))); }
  }
  const L = [new Float32Array(total), new Float32Array(total)];
  let at = 0;
  for (const [ch, n, g] of parts) { for (let c = 0; c < 2; c++) L[c].set(ch[c].subarray(0, n), at); at += n + Math.max(0, g); }
  writeFileSync(TOUR, wav(L, total));
  cues.forEach((c, i) => { c.end = i + 1 < cues.length ? cues[i + 1].at : total / SR; });
  writeFileSync(TOUR.replace(/\.wav$/, '') + '.cues.json', JSON.stringify(cues, null, 1));
  console.log(`wrote sound tour (${(total / SR).toFixed(1)} s) to ${TOUR}`);
}
if (JSON_OUT) writeFileSync(JSON_OUT, JSON.stringify(rows.map(({ ch, chd, ...r }) => ({ name: r.name, label: r.def.label, cat: r.def.cat, target: r.def.peak, peakDb: db(r.peak), rmsDb: db(r.rms), rms50Db: db(r.rms50), dur: r.dur, clip: r.clip })), null, 1));
