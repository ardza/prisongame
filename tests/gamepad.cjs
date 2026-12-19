// Controller smoke test: stubs navigator.getGamepads with a fake DualSense and plays the opening with the pad only,
// then checks keyboard + mouse still work. Fails on page errors.
// Usage: npx vite --port 5184 --strictPort &  then  node tests/gamepad.cjs [outDir]
const { chromium } = require('playwright');
const fs = require('fs');
const URL = process.env.GW_URL || 'http://localhost:5184/';
const OUT = (process.argv[2] || 'shots/pad').replace(/\/?$/, '/');
fs.mkdirSync(OUT, { recursive: true });

const FAKE_PAD = () => {
  const s = (window.__pad = { buttons: new Array(18).fill(0), axes: [0, 0, 0, 0], connected: true, ts: 1, rumbles: [] });
  const act = { type: 'dual-rumble', playEffect: (t, o) => { s.rumbles.push({ t, ...o }); return Promise.resolve('complete'); }, reset: () => Promise.resolve('complete') };
  navigator.getGamepads = () => {
    if (!s.connected) return [null, null, null, null];
    return [{ id: 'DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)', index: 0, connected: true, mapping: 'standard', timestamp: s.ts,
      axes: s.axes.slice(), buttons: s.buttons.map((v) => ({ pressed: v > 0.5, touched: v > 0, value: v })), vibrationActuator: act }, null, null, null];
  };
};
const BTN = { cross: 0, circle: 1, square: 2, triangle: 3, L1: 4, R1: 5, L2: 6, R2: 7, create: 8, options: 9, L3: 10, R3: 11, up: 12, down: 13, left: 14, right: 15, ps: 16, touchpad: 17 };

let failures = 0;
const check = (ok, msg) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${msg}`); if (!ok) failures++; };

(async () => {
  const browser = await chromium.launch();
  // ───────── pad-only run ─────────
  {
    const page = await browser.newPage({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 });
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
    await page.addInitScript(FAKE_PAD);
    await page.goto(URL);
    await page.evaluate(() => localStorage.clear());
    await page.reload();
    await page.waitForTimeout(400);
    const press = async (b, hold = 70) => {
      await page.evaluate((i) => { window.__pad.buttons[i] = 1; window.__pad.ts++; }, BTN[b]);
      await page.waitForTimeout(hold);
      await page.evaluate((i) => { window.__pad.buttons[i] = 0; window.__pad.ts++; }, BTN[b]);
      await page.waitForTimeout(90);
    };
    const stick = (x, y, rx = 0, ry = 0) => page.evaluate(([x, y, rx, ry]) => { window.__pad.axes = [x, y, rx, ry]; window.__pad.ts++; }, [x, y, rx, ry]);
    const focused = () => page.evaluate(() => { const f = document.querySelector('.padfocus'); return f ? (f.textContent || f.className).trim().slice(0, 40) : null; });
    const shot = (n) => page.screenshot({ path: OUT + n + '.png' });

    // first launch: the content advisory sits over the main menu; Cross dismisses it
    check(await page.evaluate(() => !!document.querySelector('.advisory')), 'content advisory shown on first launch');
    await shot('00_advisory');
    await press('cross');
    check(await page.evaluate(() => !document.querySelector('.advisory') && !!localStorage.getItem('greywater_advisory_seen')), 'Cross dismisses the advisory and remembers it');
    // main menu
    await press('down'); await press('up');
    check(await page.evaluate(() => document.body.classList.contains('dev-ps')), 'DualSense detected -> PlayStation glyphs');
    check((await focused()) === 'New Sentence', `main menu focus on New Sentence (got ${await focused()})`);
    await shot('01_main_menu_focus');
    // settings via pad
    await press('down'); await press('cross');
    check(await page.evaluate(() => !!document.querySelector('#pad-rumble') && !!document.querySelector('#pad-dz')), 'settings shows controller options');
    for (let i = 0; i < 4; i++) await press('down');
    await shot('07_settings_controller');
    await press('circle');
    check(await page.evaluate(() => !document.querySelector('.modal-back')), 'circle closes settings');
    // New Sentence (menu rebuilt -> focus back on New Sentence)
    check((await focused()) === 'New Sentence', 'focus returns to New Sentence');
    await press('cross');
    await page.waitForTimeout(300);
    check(await page.evaluate(() => !!document.querySelector('.creator')), 'creator opened with pad');
    check(await page.evaluate(() => document.querySelector('.padfocus')?.tagName === 'INPUT'), 'creator focuses name field first');
    // on-screen keyboard
    await press('cross');
    check(await page.evaluate(() => !!document.querySelector('.pad-osk')), 'cross on name opens on-screen keyboard');
    await press('triangle'); // space
    await press('square'); // delete it again
    for (let i = 0; i < 6; i++) await press('square');
    await press('down'); await press('right'); await press('cross'); // a letter
    await shot('02b_creator_osk');
    await press('options'); // done
    const nm = await page.evaluate(() => document.querySelector('.creator input').value);
    check(nm.length > 0, `name after OSK: "${nm}"`);
    // move through creator: backstory, swatches, stepper
    for (let i = 0; i < 3; i++) await press('down');
    await press('cross');
    await stick(0, 1); await page.waitForTimeout(600); await stick(0, 0); await page.waitForTimeout(100);
    await press('right'); await press('cross');
    await shot('02_creator_pad');
    await press('options'); // Begin Sentence
    await page.waitForTimeout(400);
    check(await page.evaluate(() => !!document.querySelector('.card')), 'intro card showing');
    await press('cross'); // next intro line
    await press('circle'); // skip intro
    await page.waitForTimeout(500);
    check(await page.evaluate(() => !!window.__game), 'game started');
    await press('square'); // skip arrival scene
    await page.waitForTimeout(500);
    check(await page.evaluate(() => !window.__game.scene.active), 'arrival cutscene skipped with square');
    await page.waitForTimeout(5000); // chapter card
    // move with stick: half tilt vs full tilt from the same spot in the yard
    const home = () => page.evaluate(() => { const g = window.__game, r = g.map.rooms.find((r) => r.id === 'yard'); g.player.x = (r.x + r.w / 2) * 32; g.player.y = (r.y + r.h / 2) * 32; return [g.player.x, g.player.y]; });
    const run = async (x) => { const a = await home(); await stick(x, 0); await page.waitForTimeout(400); await stick(0, 0); await page.waitForTimeout(80); const b = await page.evaluate(() => [window.__game.player.x, window.__game.player.y]); return Math.hypot(b[0] - a[0], b[1] - a[1]); };
    const d1 = await run(0.55), d2 = await run(1);
    check(d1 > 2 && d2 > d1 * 1.5, `analog movement scales with tilt (half ${d1.toFixed(1)}px, full ${d2.toFixed(1)}px)`);
    // walk up to Jonah and talk
    await page.evaluate(() => { const g = window.__game, j = g.npc('jonah'); j.path = []; g.player.x = j.x - 26; g.player.y = j.y; g.player.dir = 0; });
    await page.waitForTimeout(200);
    await shot('03_hud_ps_prompts');
    const promptHtml = await page.evaluate(() => document.querySelector('.prompt').innerHTML);
    check(/Cross/.test(promptHtml), 'interact prompt carries the Cross glyph');
    await press('cross');
    await page.waitForTimeout(400);
    check(await page.evaluate(() => !!document.querySelector('.dlg')), 'cross talks to the cellmate');
    await page.waitForTimeout(800);
    await press('down');
    await shot('04_dialogue_glyphs');
    const before = await page.evaluate(() => document.querySelector('.dlg .txt').textContent);
    await press('cross');
    await page.waitForTimeout(900);
    const after = await page.evaluate(() => document.querySelector('.dlg .txt')?.textContent || '(closed)');
    check(before !== after, 'dialogue choice taken with cross');
    for (let i = 0; i < 6 && (await page.evaluate(() => !!document.querySelector('.dlg'))); i++) { await press('circle'); await page.waitForTimeout(150); }
    check(await page.evaluate(() => !document.querySelector('.dlg') && !window.__game.inMenu), 'circle leaves dialogue');
    // inventory
    await page.evaluate(() => { window.__game.give('coffee'); window.__game.give('tape'); });
    await press('triangle'); await page.waitForTimeout(200);
    check(await page.evaluate(() => !!document.querySelector('.inv-grid')), 'triangle opens inventory');
    await press('cross'); await page.waitForTimeout(150);
    await shot('05_inventory_pad');
    await press('circle'); await page.waitForTimeout(150);
    check(await page.evaluate(() => !document.querySelector('.inv-grid') && !window.__game.inMenu), 'circle closes inventory');
    // hotbar select + use
    await press('R1'); await page.waitForTimeout(100);
    check(await page.evaluate(() => !!document.querySelector('.hotbar .slot.padsel')), 'R1 highlights a hotbar slot');
    // journal tabs
    await press('create'); await page.waitForTimeout(200);
    check(await page.evaluate(() => document.querySelector('.panel h2')?.textContent === 'Journal'), 'Create opens the journal');
    const tabs = [];
    for (let i = 0; i < 4; i++) { await press('R1'); await page.waitForTimeout(120); tabs.push(await page.evaluate(() => document.querySelector('.tab.on').textContent)); }
    check(tabs.includes('Factions'), `R1 cycles journal tabs (${tabs.join(' > ')})`);
    await press('L1'); await page.waitForTimeout(120);
    await press('circle'); await page.waitForTimeout(150);
    // map
    await press('touchpad'); await page.waitForTimeout(200);
    check(await page.evaluate(() => !!document.querySelector('.mapwrap')), 'touchpad opens the map');
    await press('touchpad'); await page.waitForTimeout(150);
    check(await page.evaluate(() => !document.querySelector('.mapwrap')), 'touchpad closes the map again');
    // punch someone: rumble
    await page.evaluate(() => { const g = window.__game, j = g.npc('jonah'); g.player.x = j.x - 22; g.player.y = j.y; g.player.dir = 0; window.__pad.rumbles.length = 0; });
    await press('square'); await page.waitForTimeout(150);
    check(await page.evaluate(() => window.__pad.rumbles.length > 0), `punch landed rumbles (${await page.evaluate(() => JSON.stringify(window.__pad.rumbles[0] || null))})`);
    // pause
    await press('options'); await page.waitForTimeout(200);
    check(await page.evaluate(() => document.querySelector('.panel h2')?.textContent === 'Paused'), 'Options pauses');
    await shot('06_pause');
    await press('cross'); await page.waitForTimeout(200);
    check(await page.evaluate(() => !document.querySelector('.panel') && !window.__game.inMenu), 'cross on Resume resumes');
    // disconnect mid-game
    await page.evaluate(() => { window.__pad.connected = false; });
    await page.waitForTimeout(300);
    check(await page.evaluate(() => document.querySelector('.pad-banner.on')?.textContent.includes('Controller disconnected') && document.querySelector('.panel h2')?.textContent === 'Paused'), 'disconnect pauses + shows banner');
    await shot('08_disconnected');
    await page.evaluate(() => { window.__pad.connected = true; window.__pad.ts++; });
    await press('cross'); await page.waitForTimeout(200);
    check(await page.evaluate(() => !window.__game.inMenu), 'reconnect + cross resumes');
    check(errors.length === 0, `no page errors (${errors.join(' | ')})`);
    await page.close();
  }
  // ───────── keyboard + mouse still work ─────────
  {
    const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.goto(URL);
    await page.evaluate(() => localStorage.clear());
    await page.reload();
    await page.keyboard.press('Enter'); // dismiss the first-launch content advisory with the keyboard
    check(await page.evaluate(() => !document.querySelector('.advisory')), 'Enter dismisses the advisory');
    await page.click('text=New Sentence');
    await page.fill('.creator input', 'Kay Board');
    await page.click('text=Begin Sentence');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(500);
    await page.keyboard.press('Escape'); // skip arrival
    await page.waitForTimeout(400);
    check(await page.evaluate(() => window.__game.profile.name === 'Kay Board'), 'keyboard name entry kept');
    check(await page.evaluate(() => !document.body.classList.contains('dev-pad')), 'keyboard glyphs without a pad');
    const k = await page.evaluate(() => getComputedStyle(document.querySelector('.keys .g-kb')).display !== 'none');
    check(k, 'keyboard controls hint visible');
    const p0 = await page.evaluate(() => window.__game.player.x);
    await page.keyboard.down('d'); await page.waitForTimeout(400); await page.keyboard.up('d');
    check((await page.evaluate(() => window.__game.player.x)) > p0 + 5, 'WASD still moves');
    await page.keyboard.press('i'); await page.waitForTimeout(150);
    check(await page.evaluate(() => !!document.querySelector('.inv-grid')), 'I opens inventory');
    await page.click('.close-x'); await page.waitForTimeout(150);
    check(await page.evaluate(() => !document.querySelector('.inv-grid')), 'mouse closes inventory');
    await page.keyboard.press('Escape'); await page.waitForTimeout(150);
    await page.click('text=Settings'); await page.waitForTimeout(150);
    await page.click('#del'); await page.waitForTimeout(150);
    check(await page.evaluate(() => !!document.querySelector('[data-pad-default]')), 'confirm dialog replaces window.confirm');
    await page.keyboard.press('Escape'); await page.waitForTimeout(100);
    check(await page.evaluate(() => !document.querySelector('[data-pad-default]') && !!localStorage.getItem('greywater_saves')), 'Esc cancels confirm, save kept');
    await page.click('text=Done');
    check(errors.length === 0, `no page errors (keyboard) (${errors.join(' | ')})`);
  }
  await browser.close();
  console.log(failures ? `${failures} FAILED` : 'ALL PASSED');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
