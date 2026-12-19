// Render the trailer score and sound-design stems (48 kHz WAV) from the timing table, offline in headless Chromium.
// Usage: node tools/trailer/score.cjs --out <dir> [--url http://localhost:5187/]
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { layout, TOTAL } = require('./timeline.cjs');

const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const OUT = opt('--out', path.resolve(__dirname, '../../shots/trailer'));
const URL = opt('--url', 'http://localhost:5187/');

const cues = [];
for (const s of layout()) for (const [at, name, ...a] of s.cues || []) cues.push({ t: +(s.start + at).toFixed(4), name, args: a });
cues.sort((a, b) => a.t - b.t);

(async () => {
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const page = await browser.newPage();
  await page.goto(URL + 'tools/trailer/score.html');
  const res = await page.evaluate(([c, t]) => window.renderStems(c, t), [cues, TOTAL + 0.5]);
  const dir = path.join(OUT, 'stems'); fs.mkdirSync(dir, { recursive: true });
  for (const k of Object.keys(res)) { fs.writeFileSync(path.join(dir, `${k}.wav`), Buffer.from(res[k].b64, 'base64')); console.log(k, 'peak', res[k].peak.toFixed(3)); }
  fs.writeFileSync(path.join(dir, 'cues.json'), JSON.stringify(cues, null, 1));
  await browser.close();
})();
