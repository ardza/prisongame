// Starts a fresh game in a deterministic-clock page and installs trailer helpers on window.__T.
const { launch, patchCamera, shoot } = require('./harness.cjs');

async function newSession(url, opts = {}) {
  const s = await launch({ url });
  const { page } = s;
  await page.waitForTimeout(600);
  await page.click('text=New Sentence');
  if (opts.name) { await page.fill('.creator input', opts.name); }
  await page.click('text=Begin Sentence');
  if (opts.ferry) { // stay on the night-ferry intro backdrop
    await page.evaluate(() => { const c = document.querySelector('#ui .card'); if (c) c.style.display = 'none'; window.__cap.begin(); });
    s.shoot = (file, o) => shoot(s.cdp, file, o);
    return s;
  }
  await page.keyboard.press('Escape'); // intro cards
  await page.waitForTimeout(400);
  await page.keyboard.press('Escape'); // arrival scene
  await page.waitForTimeout(300);
  await patchCamera(page);
  await page.evaluate(installHelpers);
  await page.evaluate(() => window.__cap.begin());
  await page.evaluate(() => window.__cap.step(1000 / 30));
  s.shoot = (file, o) => shoot(s.cdp, file, o);
  return s;
}

// runs in the page
async function installHelpers() {
  const g = window.__game, R = window.__renderer;
  const inp = { down: () => false, hit: () => false, keys: new Set(), pressed: new Set(), move: { x: 0, y: 0 }, padKeys: new Set(), padPressed: new Set(), clicked: false, wheel: 0, endFrame() {}, clear() {} };
  const T = (window.__T = { g, R, inp, TILE: 32 });
  T.story = await import('/src/data/story.ts');
  T.scenes = await import('/src/game/scenes.ts');
  T.setTime = (min, dayAdd = 0) => {
    const { periodAt } = T.story;
    g.time = Math.floor(g.time / 1440) * 1440 + dayAdd * 1440 + min; g.day += dayAdd; g.lastMinute = Math.floor(g.time);
    g.period = periodAt(g.time); g.applySchedule();
  };
  T.ff = (sec, dt = 1 / 30) => { const n = Math.round(sec / dt); for (let i = 0; i < n; i++) g.update(dt, inp); };
  T.hud = (on) => { document.body.classList.toggle('trailer-nohud', !on); };
  const st = document.createElement('style');
  st.textContent = `body.trailer-nohud .hud, body.trailer-nohud .notes, body.trailer-nohud .chapter, body.trailer-nohud .toast, body.trailer-nohud .prompt, body.trailer-nohud .notif, body.trailer-nohud .missions, body.trailer-nohud .hotbar, body.trailer-nohud .keys, body.trailer-nohud .hud-root, body.trailer-nohud .scn .skip, body.trailer-nohud .scn .bar, body.trailer-nohud .scn .sub, body.trailer-nohud .scn .ttl, body.trailer-nohud .ending { display: none !important; }`;
  st.textContent += ` body.trailer-dlgonly .hud, body.trailer-dlgonly .chapter { display: none !important; }`;
  document.head.appendChild(st);
  T.px = (t) => t * 32 + 16;
  // staging: frozen people skip their AI (the cutscene "owns" them) and can be walked by puppet movers
  T.frozen = new Set();
  const owns = g.scene.owns.bind(g.scene);
  g.scene.owns = (p) => owns(p) || T.frozen.has(p);
  T.tickers = []; T.post = []; // post: run after the game's own update (e.g. to steer a searchlight)
  const upd = g.update.bind(g);
  g.update = (dt, input) => { for (const f of T.tickers) f(dt); upd(dt, input); for (const f of T.post) f(dt); };
  T.movers = [];
  T.tickers.push((dt) => {
    for (const m of T.movers) {
      const p = m.p; if (!m.pts.length) { p.moving = false; continue; }
      const [tx, ty] = m.pts[0]; const X = tx * 32 + 16, Y = ty * 32 + 20;
      const dx = X - p.x, dy = Y - p.y, d = Math.hypot(dx, dy), st = m.spd * dt;
      if (d <= st) { p.x = X; p.y = Y; m.pts.shift(); } else { p.x += dx / d * st; p.y += dy / d * st; p.dir = Math.atan2(dy, dx); }
      p.moving = true; p.walk += dt * 9;
      if (!m.pts.length) { p.moving = false; p.walk = 0; if (m.endDir !== undefined) p.dir = m.endDir; }
    }
  });
  T.place = (p, tx, ty, dir, freeze = true) => { p.x = tx * 32 + 16; p.y = ty * 32 + 20; p.path = []; p.goal = undefined; p.hidden = false; p.sleeping = false; if (dir !== undefined) p.dir = dir; if (freeze) T.frozen.add(p); p.moving = false; return p; };
  T.walk = (p, pts, spd = 60, endDir) => { T.frozen.add(p); T.movers = T.movers.filter((m) => m.p !== p); T.movers.push({ p, pts: pts.slice(), spd, endDir }); };
  T.face = (p, q) => { p.dir = Math.atan2(q.y - p.y, q.x - p.x); };
  T.bark = (p, text, s = 2.5) => { p.bark = text; p.barkT = s; };
  T.inmates = () => g.people.filter((p) => p.kind === 'inmate' && !p.hidden && !p.key);
  T.guards = () => g.people.filter((p) => p.kind === 'guard' && !p.hidden && !p.key);
  let seed = 1234567;
  T.rand = () => { seed |= 0; seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  // no objective markers / guide arrows in trailer footage
  Object.defineProperty(g.guide, 'target', { get: () => null, set() {}, configurable: true });
  g.guide.tip = () => {};
  // calm: no alarms or chases unless a shot asks for them
  T.calm = () => (window.__noChase = true) && T.tickers.push(() => { g.alarm = 0; g.heat = 0; for (const p of g.people) if (p.kind === 'guard' && p.gstate === 'chase') { p.gstate = 'patrol'; p.alert = 0; } });
  T.free = (tx, ty) => !g.map.solidAt(Math.floor(tx), Math.floor(ty));
  T.cam = (x, y, zoom) => { window.__camOv = { x, y, zoom }; };
  T.follow = () => { window.__camOv = null; };
  // alarm strobe: a red pulse over the picture, driven by game time so captures stay deterministic
  T.redPulse = (hz = 1.4, amt = 0.5) => {
    const d = document.createElement('div');
    d.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:50;mix-blend-mode:screen;background:radial-gradient(ellipse at 50% 50%, rgba(255,20,10,0.10) 30%, rgba(255,24,12,0.85) 100%)';
    document.body.appendChild(d); let t = 0;
    T.post.push((dt) => { t += dt; d.style.opacity = String(amt * Math.pow(0.5 + 0.5 * Math.cos(t * hz * Math.PI * 2), 2)); });
  };
  // aim a tower searchlight at someone (after the game moves it)
  T.spot = (sl, p, lag = 0.12, dx = 0, dy = 0) => { const P = { x: p.x + dx * 32, y: p.y + dy * 32 }; T.post.push(() => { P.x += (p.x + dx * 32 - P.x) * lag; P.y += (p.y + dy * 32 - P.y) * lag; sl.cx = P.x; sl.cy = P.y; }); };
}

module.exports = { newSession };
