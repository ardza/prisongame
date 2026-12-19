// Deterministic frame-stepping harness for trailer capture.
// Replaces requestAnimationFrame + performance.now with a manual clock (init script, no game code changes),
// patches the camera through the Vite-served fx module, and screenshots each stepped frame over CDP.
const { chromium } = require('playwright');
const fs = require('fs');

const INIT = () => {
  localStorage.setItem('greywater_advisory_seen', '1');
  const realNow = performance.now.bind(performance);
  const realRaf = window.requestAnimationFrame.bind(window);
  const C = (window.__cap = { manual: false, clock: 0, q: [] });
  performance.now = () => (C.manual ? C.clock : realNow());
  window.requestAnimationFrame = (cb) => { if (!C.manual) return realRaf(cb); C.q.push(cb); return 1e6 + C.q.length; };
  const realCancel = window.cancelAnimationFrame.bind(window);
  window.cancelAnimationFrame = (id) => { if (id >= 1e6) { const i = id - 1e6 - 1; if (C.q[i]) C.q[i] = () => {}; } else realCancel(id); };
  C.begin = () => { C.manual = true; C.clock = realNow(); };
  C.step = (ms) => { C.clock += ms; const q = C.q; C.q = []; for (const cb of q) cb(C.clock); };
};

async function launch({ url, w = 1920, h = 804 }) {
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required', '--mute-audio'] });
  const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.addInitScript(INIT);
  await page.goto(url);
  const cdp = await page.context().newCDPSession(page);
  return { browser, page, cdp, errors };
}

/** Patch fx.camera so window.__camOv = {x,y,zoom} (world px) overrides the follow cam after shake is computed. */
async function patchCamera(page) {
  await page.evaluate(async () => {
    const m = await import('/src/render/fx.ts');
    const fx = m.fx; if (fx.__patched) return; fx.__patched = true;
    const orig = fx.camera.bind(fx);
    fx.camera = (g, v, dt) => {
      const r = orig(g, v, dt);
      if (window.__noChase) fx.chaseI = 0;
      const o = window.__camOv;
      if (o) { v.cam.x = o.x; v.cam.y = o.y; v.cam.zoom = o.zoom; fx.zLast = o.zoom; fx.zTarget = o.zoom; }
      return r;
    };
  });
}

async function shoot(cdp, file, { jpeg = true } = {}) {
  const r = await cdp.send('Page.captureScreenshot', jpeg ? { format: 'jpeg', quality: 93 } : { format: 'png' });
  fs.writeFileSync(file, Buffer.from(r.data, 'base64'));
}

module.exports = { launch, patchCamera, shoot };
