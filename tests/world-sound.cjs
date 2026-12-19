// World-sound hook coverage (src/audio/world.ts): plays scenarios (a day, a fight, a chase, a riot, basketball, an escape,
// story scenes, death) and prints which world sounds fired as requested/started, plus world.update() cost. Fails on page errors.
// Usage: npx vite --port 5190 --strictPort &  then  node tests/world-sound.cjs [out.json]   (ONLY=<scenario> to run one)
const { chromium } = require('playwright');
const URL = process.env.GW_URL || 'http://localhost:5190/';
const OUTFILE = process.argv[2] || process.env.OUT || 'shots/world-sound.json';
const only = process.env.ONLY;

async function newGame(browser, watchArrival = false) {
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  await page.goto(URL);
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.click('#adv-ok');
  await page.click('text=New Sentence');
  await page.click('text=Begin Sentence');
  await page.waitForTimeout(2500);
  if (watchArrival) { await page.evaluate(() => { const w = window.__world; window.__base = {}; window.__baseP = {}; }); await page.keyboard.press('Escape'); await page.waitForFunction(() => window.__game && window.__game.scene.active, null, { timeout: 10000 }); await page.waitForFunction(() => !window.__game.scene.active, null, { timeout: 60000 }); return { page, errors }; }
  for (let i = 0; i < 20 && await page.evaluate(() => !window.__game || window.__game.scene.active); i++) { await page.keyboard.press('Escape'); await page.waitForTimeout(300); }
  await page.waitForTimeout(500);
  await page.evaluate(() => { const w = window.__world; window.__base = { ...w.counts }; window.__baseP = { ...w.played }; });
  return { page, errors };
}
const until = (page, fn, timeout = 60000) => page.waitForFunction(fn, null, { timeout });
const setT = (page, t, dayAdd = 0) => page.evaluate(([t, d]) => { const g = window.__game; g.time = Math.floor(g.time / 1440) * 1440 + d * 1440 + t; g.lastMinute = Math.floor(g.time); }, [t, dayAdd]);
const hold = async (page, key, ms) => { await page.keyboard.down(key); await page.waitForTimeout(ms); await page.keyboard.up(key); };

const S = {
  async arrival() {},
  async day(page) {
    // walk about (footsteps), push against the locked cell door before 6:00
    await setT(page, 299.5, 1);
    await page.waitForTimeout(2000); // let the period roll over to lights-out (locks the cell doors)
    await page.evaluate(() => { const g = window.__game; g.player.x = 24 * 32 + 16; g.player.y = 13 * 32 + 16; });
    await hold(page, 's', 1200);
    await setT(page, 359.6, 0);
    for (let i = 0; i < 6; i++) { if (process.env.DBG) console.log(JSON.stringify(await page.evaluate(() => { const g = window.__game; return { t: g.time % 1440, p: g.period.id, menu: g.inMenu, paused: g.paused, bell: window.__world.counts.bell }; }))); await page.waitForTimeout(750); } // bell, lights, count whistle, cell unlock ripple
    await hold(page, 'd', 1500); await hold(page, 'w', 800); await hold(page, 'a', 900);
    await setT(page, 419.6); await page.waitForTimeout(1200);
    await page.evaluate(() => { const g = window.__game; g.give('apple'); g.give('cigs'); g.give('coffee'); g.give('book'); g.give('meds'); g.money += 0; });
    for (const id of ['apple', 'cigs', 'coffee', 'meds']) { await page.evaluate((id) => { const g = window.__game; const i = g.inv.indexOf(id); if (i >= 0) g.useSlot(i); }, id); await page.waitForTimeout(500); }
    await page.evaluate(() => { const g = window.__game; g.useSlot(g.inv.indexOf('book')); }); await page.waitForTimeout(4500);
    await page.evaluate(() => { const g = window.__game; g.action('Eating', 2.5, () => {}); }); await page.waitForTimeout(3000);
    await page.evaluate(() => { const g = window.__game; g.action('Searching', 2, () => {}, false); }); await page.waitForTimeout(2600);
    await page.evaluate(() => { const g = window.__game; g.money += 12; }); await page.waitForTimeout(300);
    await setT(page, 479.6); await page.waitForTimeout(1200);
    await page.evaluate(() => { const g = window.__game; g.player.job = 'workshop'; g.action('Working', 3, () => {}); }); await page.waitForTimeout(3300);
    await page.evaluate(() => { const g = window.__game; g.action('Crafting', 3, () => {}); }); await page.waitForTimeout(3300);
    await setT(page, 779.6); await page.waitForTimeout(1500); // yard: chime + buzzer + yard doors buzz
    await page.evaluate(() => { const g = window.__game; g.player.x = 30 * 32 + 16; g.player.y = 49 * 32 + 16; }); await page.waitForTimeout(800);
    await page.evaluate(() => { const g = window.__game; g.action('Lifting', 4, () => {}); }); await page.waitForTimeout(4300);
    await hold(page, 'd', 800);
    await setT(page, 1019.6); await page.waitForTimeout(1200);
    await page.evaluate(() => { const g = window.__game; const s = g.map.objs.find((o) => o.kind === 'shower'); g.player.x = s.x * 32 + 16; g.player.y = s.y * 32 + 24; g.action('Showering', 2.5, () => {}); }); await page.waitForTimeout(2800);
    await page.evaluate(() => { const g = window.__game; g.action('...', 1, () => {}); }); await page.waitForTimeout(1300);
    await setT(page, 1289.6); await page.waitForTimeout(3000);
    await page.evaluate(() => { const g = window.__game; const c = g.map.cells[(g.player.cell || 3) - 1]; g.player.x = (c.x + 2) * 32 + 16; g.player.y = (c.y + 1) * 32 + 16; });
    await setT(page, 1319.6); await page.waitForTimeout(4500); // lights out: chime, breaker, slam ripple
    await page.evaluate(() => { window.__game.sleep(); }); await page.waitForTimeout(2500);
    await page.evaluate(() => { window.__game.player.sleeping = false; }); await page.waitForTimeout(800);
    await page.evaluate(() => { const g = window.__game; g.player.hp = 18; }); await page.waitForTimeout(3000);
    await page.evaluate(() => { const g = window.__game; g.player.hp = 100; });
  },
  async fight(page) {
    await page.evaluate(() => {
      const g = window.__game, pl = g.player;
      pl.x = 50 * 32 + 16; pl.y = 24 * 32 + 16;
      const foes = g.people.filter((p) => p.kind === 'inmate' && !p.key && !p.hidden).slice(0, 2);
      foes.forEach((f, i) => { f.x = pl.x + 22 + i * 6; f.y = pl.y + i * 8; f.hostile = true; f.hp = 30; f.path = []; });
      pl.dir = 0;
    });
    for (let i = 0; i < 12; i++) { await page.keyboard.press(' '); await page.waitForTimeout(260); }
    await page.waitForTimeout(3000);
    await page.evaluate(() => { const g = window.__game; g.player.hp = 100; g.player.ko = 0; for (const p of g.people) p.hostile = false; });
  },
  async chase(page) {
    await setT(page, 1400, 1);
    await page.waitForTimeout(800);
    await page.evaluate(() => {
      const g = window.__game, pl = g.player;
      pl.x = 50 * 32 + 16; pl.y = 24 * 32 + 16;
      const gd = g.people.find((p) => p.kind === 'guard' && !p.key && !p.hidden);
      gd.x = pl.x + 120; gd.y = pl.y; gd.dir = Math.PI; gd.alert = 0.5; gd.gstate = 'investigate'; gd.lastSeen = { x: pl.x, y: pl.y };
    });
    await page.waitForTimeout(2500);
    await page.evaluate(() => { const g = window.__game; const gd = g.people.find((p) => p.kind === 'guard' && p.gstate !== 'chase' && !p.hidden && !p.key); gd.x = g.player.x + 200; gd.y = g.player.y; gd.gstate = 'chase'; gd.idle = 0.2; gd.lastSeen = { x: g.player.x, y: g.player.y }; g.alarm = 3; });
    await hold(page, 'a', 2500);
    await page.waitForTimeout(3000);
  },
  async riot(page) {
    await setT(page, 789.4, 1);
    await page.waitForTimeout(2000);
    await page.evaluate(() => { const g = window.__game; g.player.x = 50 * 32 + 16; g.player.y = 16 * 32 + 16; g.riot.start('prison'); });
    await page.waitForTimeout(16000);
    await page.evaluate(() => { const g = window.__game, c = g.riot.cur; if (!c) return; const r = [...c.rioters.values()].find((r) => !r.cuffed); if (r) { r.p.x = g.player.x + 40; r.p.y = g.player.y; } c.fires.push({ x: g.player.x + 60, y: g.player.y + 20, t: 0, life: 40 }); c.t = 27; });
    await page.waitForTimeout(20000);
    await page.evaluate(() => { const c = window.__game.riot.cur; window.__riotInfo = c ? { fires: c.fires.length, gas: c.gas.length, phase: c.phase } : null; });
  },
  async hoops(page) {
    await setT(page, 799.4, 1);
    await page.waitForTimeout(2000);
    await page.evaluate(() => {
      const g = window.__game, pl = g.player;
      pl.x = 71 * 32 + 16; pl.y = 51 * 32 + 16;
      const picks = g.people.filter((p) => p.kind === 'inmate' && !p.key && !p.hidden).slice(0, 3);
      picks.forEach((p, i) => { p.x = (69 + i) * 32 + 16; p.y = 49 * 32 + 16; });
      g.hoops.start('pickup', { kind: 'cash', amt: 5, mult: 1, offered: false, pre: [0, 0], post: [0, 0], book: 'gaff' }, picks);
    });
    for (let i = 0; i < 10; i++) { await page.waitForTimeout(900); await page.keyboard.down(' '); await page.waitForTimeout(420); await page.keyboard.up(' '); await page.waitForTimeout(1500); }
  },
  async escape(page) {
    await page.evaluate(() => { const g = window.__game; g.time = Math.floor(g.time / 1440) * 1440 + 1440 + 60; g.lastMinute = Math.floor(g.time); g.flags.grappled = false; g.player.x = 50 * 32 + 16; g.player.y = 64 * 32 + 26; g.escape('wall'); });
    await until(page, () => window.__game.ended);
    await page.waitForTimeout(1500);
  },
  async scenes(page) {
    // the warden's lesson (three smacks on RiotSystem.spankTick's beat) and the laundry getaway
    await page.evaluate(() => { const g = window.__game; g.riot.spankBegin(); });
    for (let i = 0; i < 3; i++) { await page.evaluate(() => window.__game.riot.spankSwing()); await page.waitForTimeout(900); }
    await page.evaluate(() => window.__game.riot.spankEnd());
    await page.evaluate(() => { const g = window.__game; g.give('ledger'); g.escape('laundry'); });
    await until(page, () => window.__game.ended, 60000);
  },

  async extras(page) {
    // timed actions with their own sounds
    const act = async (label, secs, setup = '') => { await page.evaluate(([l, s, su]) => { const g = window.__game; if (su) (new Function('g', su))(g); g.action(l, s, () => {}, false); }, [label, secs, setup]); await page.waitForTimeout(secs * 1000 + 400); };
    await act('Digging', 2.5); await act('Cutting the fence', 2.5); await act('Picking the lock', 2.5); await act('Turning the dial', 2.5);
    await act('Keistering', 1.5); await act('Taking pills', 1); await act('On the phone', 1); await act('Throwing the hook', 1.5); await act('Gardening', 2);
    await act('Working', 2.5, "g.player.job = 'laundry'"); await act('Working', 2.5, "g.player.job = 'kitchen'");
    await page.evaluate(() => { const g = window.__game; const l = g.map.objs.find((o) => o.kind === 'locker'); g.player.x = l.x * 32 + 16; g.player.y = (l.y + 1) * 32 + 16; g.player.dir = -Math.PI / 2; g.action('Searching', 1.5, () => {}, false); }); await page.waitForTimeout(1900);
    await page.evaluate(() => { const g = window.__game; g.give('uniform'); g.useSlot(g.inv.indexOf('uniform')); g.useSlot(g.inv.indexOf('uniform')); }); await page.waitForTimeout(500);
    await page.evaluate(() => { const g = window.__game; g.riot.keister.s.item = 'cigs'; g.riot.keister.strip(g.people.find((p) => p.kind === 'guard')); }); await page.waitForTimeout(500);
    // fence cut done, safe opened (explicit call sites)
    await page.evaluate(() => { window.__world.play('safe.open', window.__game.player.x, window.__game.player.y); });
    // combat: a guard's baton, a riot shield, a knockout
    await page.evaluate(() => {
      const g = window.__game, pl = g.player; pl.x = 50 * 32 + 16; pl.y = 24 * 32 + 16; pl.dir = 0;
      const gd = g.people.find((p) => p.kind === 'guard' && !p.key && !p.hidden); gd.x = pl.x - 18; gd.y = pl.y; gd.dir = 0; gd.attackCd = 0; g.punch(gd);
      const sh = g.people.find((p) => p.kind === 'inmate' && !p.key && !p.hidden); sh.ap = { ...sh.ap, outfit: 'riot' }; sh.x = pl.x + 20; sh.y = pl.y; sh.hp = 200;
    });
    await page.keyboard.press(' '); await page.waitForTimeout(800);
    await page.evaluate(() => { const g = window.__game, pl = g.player; const v = g.people.filter((p) => p.kind === 'inmate' && !p.key && !p.hidden)[1]; v.x = pl.x + 20; v.y = pl.y; v.hp = 2; pl.attackCd = 0; });
    await page.keyboard.press(' '); await page.waitForTimeout(1200);
    await page.evaluate(() => { const g = window.__game; g.player.hp = 100; for (const p of g.people) p.hostile = false; });
    // story stingers: the 2 AM transfer (sting, diesel), the ledger (reveal, radio, chair), the drain
    await page.evaluate(() => { const g = window.__game; Object.assign(g.flags, { ch: 3, met_jonah: true, got_list: true, warned_jonah: true, warn_day: -1 }); g.rels.jonah = 30; g.time = Math.floor(g.time / 1440) * 1440 + 1440 + 119.8; g.lastMinute = Math.floor(g.time); });
    await until(page, () => window.__game.scene.active, 8000); await until(page, () => !window.__game.scene.active, 90000);
    await page.evaluate(() => { const g = window.__game; Object.assign(g.flags, { ch: 4, jonah_taken: true, safe_hint: true, entered_office: true }); g.give('photo'); g.time = Math.floor(g.time / 1440) * 1440 + 1440 + 60; g.lastMinute = Math.floor(g.time); g.applySchedule(); g.player.x = 82 * 32 + 16; g.player.y = 12 * 32 + 6; g.player.dir = -Math.PI / 2; });
    await page.waitForTimeout(500); await page.keyboard.press('e');
    await until(page, () => window.__game.scene.active, 8000); await until(page, () => !window.__game.scene.active, 60000);
    await page.evaluate(() => { const g = window.__game; g.escape('drain'); }); await until(page, () => window.__game.ended, 60000);
  },
  async daylight(page) {
    await page.evaluate(() => { const g = window.__game; Object.assign(g.flags, { ch: 5, met_jonah: true, jonah_taken: true, ledger: true, letter_given: true, letter_day: -1 }); g.time = Math.floor(g.time / 1440) * 1440 + 1440 + 479.5; g.lastMinute = Math.floor(g.time); });
    await until(page, () => window.__game.scene.active, 8000); await until(page, () => window.__game.ended, 90000);
  },
  async death(page) {
    await page.evaluate(() => window.__game.die('test'));
    await page.waitForTimeout(2500);
  },
};

(async () => {
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const all = {};
  let failed = 0;
  for (const [name, fn] of Object.entries(S).filter(([k]) => !only || k === only)) {
    const { page, errors } = await newGame(browser, name === 'arrival');
    const st = await page.evaluate(() => window.__sfx.audioContext()?.state);
    try { await fn(page); } catch (e) { errors.push(String(e)); }
    const r = await page.evaluate(() => { const w = window.__world, b = window.__base, bp = window.__baseP, d = {}; for (const k in w.counts) { const v = w.counts[k] - (b[k] || 0); const pv = (w.played[k] || 0) - (bp[k] || 0); if (v) d[k] = `${v}/${pv}`; } return { d, played: w.played, perf: w.perf, culled: w.culled, stolen: w.stolen, capped: w.capped, riot: window.__riotInfo }; });
    all[name] = r;
    console.log(`\n== ${name} (audio ${st}) ${errors.length ? 'ERRORS: ' + errors.join(' | ') : 'no errors'}`);
    console.log(Object.entries(r.d).sort().map(([k, v]) => `${k}:${v}`).join('  '));
    console.log(`perf: update ${(r.perf.updMs / Math.max(1, r.perf.frames)).toFixed(3)} ms/frame over ${r.perf.frames} frames; play() total ${r.perf.playMs.toFixed(1)} ms; max voices ${r.perf.maxVoices}; culled ${r.culled} capped ${r.capped} stolen ${r.stolen}${r.riot ? ' riot ' + JSON.stringify(r.riot) : ''}`);
    if (errors.length) failed++;
    await page.close();
  }
  require('path') && require('fs').mkdirSync(require('path').dirname(OUTFILE), { recursive: true });
  require('fs').writeFileSync(OUTFILE, JSON.stringify(all, null, 1));
  await browser.close();
  process.exit(failed ? 1 : 0);
})();
