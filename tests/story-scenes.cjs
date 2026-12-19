// Story cutscene smoke test: drives each in-engine scene by setting flags, screenshots it, fails on page errors.
// Usage: npx vite --port 5176 --strictPort &  then  node tests/story-scenes.cjs [outDir]
const { chromium } = require('playwright');
const fs = require('fs');
const URL = process.env.GW_URL || 'http://localhost:5176/';
const OUT = (process.argv[2] || 'shots/story').replace(/\/?$/, '/');
fs.mkdirSync(OUT, { recursive: true });

async function newGame(browser) {
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  await page.goto(URL);
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.click('#adv-ok'); // first-launch content advisory
  await page.click('text=New Sentence');
  await page.click('text=Begin Sentence');
  await page.keyboard.press('Escape'); // skip intro cards
  await page.waitForTimeout(600);
  return { page, errors };
}
const shot = (page, name) => page.screenshot({ path: OUT + name + '.png' });
const until = (page, fn, timeout = 60000) => page.waitForFunction(fn, null, { timeout });
const skipArrival = async (page) => { await page.keyboard.press('Escape'); await page.waitForTimeout(300); };

const SCENES = {
  async arrival(page) {
    await page.waitForTimeout(6500); await shot(page, 'arrival_rourke');
    await page.waitForTimeout(7000); await shot(page, 'arrival_jonah');
    await until(page, () => !window.__game.scene.active);
  },
  async jonahNight(page) {
    await skipArrival(page);
    await page.evaluate(() => { const g = window.__game; Object.assign(g.flags, { ch: 3, met_jonah: true, got_list: true, warned_jonah: true, warn_day: -1 }); g.rels.jonah = 30;
      g.time = Math.floor(g.time / 1440) * 1440 + 1440 + 119.8; g.lastMinute = Math.floor(g.time); });
    await until(page, () => window.__game.scene.active, 5000);
    await page.waitForTimeout(16000); await shot(page, 'night_cell');
    await page.waitForTimeout(13000); await shot(page, 'night_rourke');
    await until(page, () => !window.__game.scene.active);
    const ok = await page.evaluate(() => { const g = window.__game; return g.flags.jonah_taken && g.npc('jonah').hidden && g.flags.ch === 4; });
    if (!ok) throw new Error('jonahNight did not set jonah_taken / advance to chapter 4');
  },
  async ledger(page) {
    await skipArrival(page);
    await page.evaluate(() => { const g = window.__game; Object.assign(g.flags, { ch: 4, met_jonah: true, jonah_taken: true, moss_after: true, safe_hint: true, entered_office: true });
      g.give('photo'); g.time = Math.floor(g.time / 1440) * 1440 + 1440 + 60; g.lastMinute = Math.floor(g.time); g.applySchedule();
      g.player.x = 82 * 32 + 16; g.player.y = 12 * 32 + 6; g.player.dir = -Math.PI / 2; });
    await page.waitForTimeout(400);
    await page.keyboard.press('e');
    await until(page, () => window.__game.scene.active, 8000);
    await page.waitForTimeout(8500); await shot(page, 'ledger_page');
    await until(page, () => !window.__game.scene.active);
    await page.waitForTimeout(2500); await shot(page, 'ledger_footsteps');
    const ok = await page.evaluate(() => window.__game.flags.ledger && window.__game.people.some((p) => p.kind === 'guard' && ['investigate', 'chase'].includes(p.gstate)));
    if (!ok) throw new Error('ledger scene: no guard investigating');
  },
  async daylight(page) {
    await skipArrival(page);
    await page.evaluate(() => { const g = window.__game; Object.assign(g.flags, { ch: 5, met_jonah: true, jonah_taken: true, ledger: true, letter_given: true, letter_day: -1 });
      g.time = Math.floor(g.time / 1440) * 1440 + 1440 + 479.5; g.lastMinute = Math.floor(g.time); });
    await until(page, () => window.__game.scene.active, 8000);
    await page.waitForTimeout(13500); await shot(page, 'daylight_calloway');
    await until(page, () => window.__game.ended);
    await page.waitForTimeout(5000); await shot(page, 'ending_daylight');
  },
};
for (const route of ['drain', 'laundry', 'disguise', 'wall']) {
  SCENES['escape_' + route] = async (page) => {
    await skipArrival(page);
    await page.evaluate((r) => { const g = window.__game; g.give('ledger');
      if (r === 'laundry') { g.time = Math.floor(g.time / 1440) * 1440 + 1440 * 2 + 850; g.day = 2; g.lastMinute = Math.floor(g.time); }
      if (r === 'wall') { g.time = Math.floor(g.time / 1440) * 1440 + 1440 + 60; g.lastMinute = Math.floor(g.time); g.flags.grappled = true; g.player.x = 50 * 32 + 16; g.player.y = 64 * 32 + 26; }
      if (r === 'disguise') { g.time = Math.floor(g.time / 1440) * 1440 + 1290; g.lastMinute = Math.floor(g.time); g.disguised = true; g.player.ap = { ...g.player.ap, outfit: 'disguised' }; }
      g.escape(r); }, route);
    await page.waitForTimeout(route === 'drain' ? 6500 : 5200); await shot(page, 'escape_' + route);
    await until(page, () => window.__game.ended);
    await page.waitForTimeout(4500); await shot(page, 'ending_' + route);
  };
}

(async () => {
  const browser = await chromium.launch();
  const only = process.env.SCENE;
  let failed = 0;
  // sequential on purpose: screenshot timings assume a page that renders at full speed
  for (const [name, fn] of Object.entries(SCENES).filter(([k]) => !only || k === only)) {
    const { page, errors } = await newGame(browser);
    try { await fn(page); } catch (e) { errors.push(String(e)); }
    console.log(`${errors.length ? 'FAIL' : 'ok  '} ${name}${errors.length ? ' — ' + errors.join(' | ') : ''}`);
    if (errors.length) failed++;
    await page.close();
  }
  await browser.close();
  process.exit(failed ? 1 : 0);
})();
