// Render subtitles, film titles (transparent PNGs) and the animated end cards (frame sequences) with the game's fonts.
// Usage: node tools/trailer/cards.cjs --out <dir> [--url http://localhost:5187/]
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { layout, FPS } = require('./timeline.cjs');

const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const OUT = opt('--out', path.resolve(__dirname, '../../shots/trailer'));
const URL = opt('--url', 'http://localhost:5187/');

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
  await page.goto(URL + 'tools/trailer/cards.html');
  const dir = path.join(OUT, 'cards'); fs.mkdirSync(dir, { recursive: true });
  for (const s of layout()) {
    for (const [k, [, , text, who]] of (s.subs || []).entries()) {
      await page.evaluate((sp) => window.render(sp), { kind: 'sub', text, who });
      await page.screenshot({ path: path.join(dir, `sub_${s.i}_${k}.png`), omitBackground: true });
    }
    for (const [k, [, , text]] of (s.title || []).entries()) {
      await page.evaluate((sp) => window.render(sp), { kind: 'big', text });
      await page.screenshot({ path: path.join(dir, `big_${s.i}_${k}.png`), omitBackground: true });
    }
    if (s.kind === 'card') {
      const fd = path.join(OUT, 'frames', 'card_' + s.id); fs.mkdirSync(fd, { recursive: true });
      await page.evaluate((sp) => window.render(sp), { kind: s.id });
      const N = Math.round(s.dur * FPS);
      for (let i = 0; i < N; i++) {
        await page.evaluate((ms) => window.seek(ms), (i / FPS) * 1000);
        await page.screenshot({ path: path.join(fd, String(i).padStart(5, '0') + '.jpg'), type: 'jpeg', quality: 95 });
      }
    }
  }
  await page.evaluate((sp) => window.render(sp), { kind: 'thumb' });
  await page.screenshot({ path: path.join(dir, 'thumb_logo.png'), omitBackground: true });
  await browser.close();
  console.log('cards ok');
})();
