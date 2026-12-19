// Renders the music and ambience offline in headless Chromium (the exact engine
// code the game runs, compiled from src/audio/musicRecipes.ts), writes WAVs and
// prints loudness, peak and DC for each.
//
//   NODE_PATH=$(npm root -g) node scripts/music-render.mjs OUTDIR [--secs 30] [--only name,name] [--png] [--tour]
//
// Levels are reported "as heard": the engine output times the default bus
// volumes (src/audio/mixer.ts DEFAULT_VOLUMES, squared like the sliders).
// Needs Playwright with Chromium and ffmpeg (not project dependencies).
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve, join } from 'node:path';
import { build } from 'esbuild';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const OUT = resolve(args.find((a) => !a.startsWith('--') && !/^\d/.test(a)) ?? 'music-renders');
const argVal = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : null; };
const SECS = Number(argVal('--secs') ?? 30);
const ONLY = argVal('--only')?.split(',');
mkdirSync(OUT, { recursive: true });

const SR = 48000;
const VOL = { music: 0.8 ** 2, ambience: 0.85 ** 2 };

const js = (await build({ entryPoints: [resolve(root, 'src/audio/musicRecipes.ts')], bundle: true, format: 'iife', globalName: 'GreywaterMusic', target: 'es2020', write: false })).outputFiles[0].text;

const base = { minute: 600, period: 'work', daylight: 1, lightsOn: true, rain: 0, fog: false, riot: false, lockdown: false };
const SCENES = [
  { name: 'menu_theme', kind: 'music', mode: 'menu', secs: Math.max(SECS, 90) },
  { name: 'pause_thin', kind: 'music', mode: 'thin', secs: SECS },
  { name: 'tension_chase', kind: 'music', tension: [0.95, true], secs: 20 },
  { name: 'tension_suspicion', kind: 'music', tension: [0.55, false], secs: 20 },
  { name: 'chapter_motif', kind: 'music', cue: 'chapter', secs: 22 },
  { name: 'game_over_sting', kind: 'music', cue: 'gameOver', secs: 10 },
  { name: 'ending_released', kind: 'music', cue: 'released', secs: 55 },
  { name: 'ending_escaped', kind: 'music', cue: 'escaped', secs: 55 },
  { name: 'bed_cellblock_day', kind: 'amb', state: { ...base, area: 'block', period: 'free', minute: 1150 } },
  { name: 'bed_night_block', kind: 'amb', state: { ...base, area: 'block', period: 'lockdown', minute: 120, daylight: 0, lightsOn: false } },
  { name: 'bed_yard_day', kind: 'amb', state: { ...base, area: 'outside', period: 'yard', minute: 840 } },
  { name: 'bed_outdoors_night', kind: 'amb', state: { ...base, area: 'outside', period: 'lockdown', minute: 60, daylight: 0 } },
  { name: 'bed_outdoors_night_fog', kind: 'amb', state: { ...base, area: 'outside', period: 'lockdown', minute: 60, daylight: 0, fog: true } },
  { name: 'bed_canteen_meal', kind: 'amb', state: { ...base, area: 'canteen', period: 'meal', minute: 730 } },
  { name: 'bed_showers', kind: 'amb', state: { ...base, area: 'showers', period: 'shower', minute: 1030 } },
  { name: 'bed_laundry', kind: 'amb', state: { ...base, area: 'laundry', period: 'work', minute: 600 } },
  { name: 'bed_workshop', kind: 'amb', state: { ...base, area: 'workshop', period: 'work', minute: 600 } },
  { name: 'bed_interior_hall', kind: 'amb', state: { ...base, area: 'interior', period: 'work', minute: 600 } },
  { name: 'bed_rain_block', kind: 'amb', state: { ...base, area: 'block', period: 'free', minute: 1150, rain: 1 } },
  { name: 'bed_rain_yard', kind: 'amb', state: { ...base, area: 'outside', period: 'yard', minute: 840, rain: 1 } },
  { name: 'bed_riot_yard', kind: 'amb', state: { ...base, area: 'outside', period: 'yard', minute: 840, riot: true } },
  { name: 'bed_lockdown_block', kind: 'amb', state: { ...base, area: 'block', period: 'free', minute: 900, lockdown: true } },
].filter((s) => !ONLY || ONLY.includes(s.name));

function wav(ch, sr) {
  const n = ch[0].length;
  const buf = Buffer.alloc(44 + n * 4);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + n * 4, 4); buf.write('WAVE', 8);
  buf.write('fmt ', 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(2, 22);
  buf.writeUInt32LE(sr, 24); buf.writeUInt32LE(sr * 4, 28); buf.writeUInt16LE(4, 32); buf.writeUInt16LE(16, 34);
  buf.write('data', 36); buf.writeUInt32LE(n * 4, 40);
  for (let i = 0; i < n; i++) for (let c = 0; c < 2; c++) buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, ch[c][i])) * 32767), 44 + (i * 2 + c) * 2);
  return buf;
}
const dec = (b) => { const u = Buffer.from(b, 'base64'); return new Float32Array(u.buffer, u.byteOffset, u.byteLength / 4); };

function loudness(file) {
  const r = execFileSync('ffmpeg', ['-hide_banner', '-nostats', '-i', file, '-af', 'ebur128=peak=true', '-f', 'null', '-'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).toString();
  return r;
}
function ebur(file) {
  const out = execFileSync('bash', ['-c', `ffmpeg -hide_banner -nostats -i "${file}" -af ebur128=peak=true -f null - 2>&1`], { encoding: 'utf8' });
  const I = Number(/I:\s+(-?[\d.]+) LUFS/.exec(out.slice(out.lastIndexOf('Summary')))?.[1]);
  const TP = Number(/Peak:\s+(-?[\d.]+) dBFS/.exec(out.slice(out.lastIndexOf('Summary')))?.[1]);
  const S = [...out.matchAll(/S:\s*(-?[\d.]+)/g)].map((m) => Number(m[1])).filter((x) => x > -70);
  const sMax = Math.max(...S), sMed = S.sort((a, b) => a - b)[Math.floor(S.length / 2)];
  return { I, TP, sMax, sMed };
}

const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage();
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') console.log('page:', m.text()); });
page.on('pageerror', (e) => console.log('pageerror:', e));
await page.setContent('<html><body></body></html>');
await page.addScriptTag({ content: js });
await page.evaluate(() => {
  window.b64 = (f32) => { const u8 = new Uint8Array(f32.buffer, f32.byteOffset, f32.byteLength); let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); };
});

console.log('rendering music bank...');
const bankInfo = await page.evaluate(async () => {
  const M = window.GreywaterMusic;
  const t0 = performance.now();
  window.bank = await M.renderMusicBank();
  return { wallMs: performance.now() - t0, ...window.bank.stats };
});
console.log(`music bank: ${bankInfo.items} items, ${(bankInfo.bytes / 1048576).toFixed(1)} MB, render ${bankInfo.wallMs.toFixed(0)} ms wall`);

const report = [];
for (const sc of SCENES) {
  const secs = sc.secs ?? SECS;
  const res = await page.evaluate(async ({ sc, secs, SR }) => {
    const M = window.GreywaterMusic;
    const oc = new OfflineAudioContext(2, Math.ceil(secs * SR), SR);
    const t0 = performance.now();
    let prepMs = 0, schedMs = 0, extra = {};
    if (sc.kind === 'music') {
      const e = new M.MusicEngine(oc, oc.destination, 12345);
      e.setBank(window.bank);
      if (sc.cue === 'released' || sc.cue === 'escaped') await e.ending(() => 0, sc.cue);
      const s0 = performance.now();
      if (sc.mode) e.setMode(sc.mode, 0, 0.3);
      if (sc.tension) e.setTension(sc.tension[0], sc.tension[1], 0);
      if (sc.cue === 'chapter') e.chapterMotif(0, 1);
      if (sc.cue === 'gameOver') e.gameOver(0);
      for (let t = 0; t < secs; t += 0.12) e.tick(t);
      schedMs = performance.now() - s0;
    } else {
      const e = new M.AmbienceEngine(oc, oc.destination, 777);
      const p0 = performance.now();
      await e.prepare([sc.state]);
      prepMs = performance.now() - p0;
      const s0 = performance.now();
      e.setState(sc.state, 0);
      e.start(0, 0.3);
      for (let t = 0; t < secs; t += 0.1) e.tick(t);
      schedMs = performance.now() - s0;
      extra = { bed: e.bedName(), loops: e.activeLoops().map((l) => `${l.name} ${l.gain.toFixed(2)}`), bytes: e.stats.bytes };
    }
    const r0 = performance.now();
    const buf = await oc.startRendering();
    const renderMs = performance.now() - r0;
    return { ch: [window.b64(buf.getChannelData(0)), window.b64(buf.getChannelData(1))], prepMs, schedMs, renderMs, ...extra };
  }, { sc, secs, SR });
  const g = sc.kind === 'music' ? VOL.music : VOL.ambience;
  const ch = res.ch.map(dec).map((a) => a.map((x) => x * g));
  let pk = 0, dc = 0, clip = 0;
  for (const c of ch) for (const x of c) { pk = Math.max(pk, Math.abs(x)); dc += x; if (Math.abs(x) >= 0.999) clip++; }
  dc /= ch[0].length * 2;
  const file = join(OUT, `${sc.name}.wav`);
  writeFileSync(file, wav(ch, SR));
  const L = ebur(file);
  const row = { name: sc.name, secs, I: L.I, sMax: L.sMax, sMed: L.sMed, TP: L.TP, peakDb: 20 * Math.log10(pk || 1e-9), dc, clip, renderX: secs * 1000 / res.renderMs, schedMs: res.schedMs, prepMs: res.prepMs, bed: res.bed, loops: res.loops };
  report.push(row);
  console.log(`${sc.name.padEnd(24)} I ${L.I.toFixed(1)} LUFS  S max ${L.sMax.toFixed(1)} med ${L.sMed.toFixed(1)}  TP ${L.TP.toFixed(1)}  dc ${dc.toExponential(1)}  clip ${clip}  render ${row.renderX.toFixed(0)}x realtime  sched ${res.schedMs.toFixed(1)} ms${res.prepMs ? `  prep ${res.prepMs.toFixed(0)} ms` : ''}${res.loops ? `  [${res.bed}: ${res.loops.join(', ')}]` : ''}`);
  if (args.includes('--png')) execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', file, '-lavfi', `showspectrumpic=s=1200x480:legend=1:scale=log:fscale=log:color=intensity:stop=16000`, join(OUT, `${sc.name}.png`)]);
}
writeFileSync(join(OUT, 'report.json'), JSON.stringify({ bank: bankInfo, scenes: report }, null, 1));
await browser.close();
