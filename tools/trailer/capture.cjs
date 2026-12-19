// Capture trailer footage frame by frame from the running dev server.
// Usage: node tools/trailer/capture.cjs --out <dir> [--url http://localhost:5187/] [--fps 30] [--still] [shot ids...]
// Frames land in <out>/frames/<id>/00000.jpg ...; --still writes <out>/stills/<id>.jpg (middle frame) only.
const fs = require('fs');
const path = require('path');
const { newSession } = require('./session.cjs');
const { SHOTS } = require('./shots.cjs');

const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args.splice(i, 2)[1] : d; };
const flag = (k) => { const i = args.indexOf(k); if (i >= 0) { args.splice(i, 1); return true; } return false; };
const OUT = opt('--out', path.resolve(__dirname, '../../shots/trailer'));
const URL = opt('--url', 'http://localhost:5187/');
const FPS = +opt('--fps', 30);
const STILL = flag('--still');
const AT = opt('--at', '');  // with --still: comma list of fractions, e.g. 0.1,0.5,0.9
const ids = args.length ? args : Object.keys(SHOTS);

const ease = (u) => u * u * (3 - 2 * u);
function camAt(keys, t) {
  if (!keys) return null;
  if (t <= keys[0][0]) return keys[0].slice(1);
  for (let i = 0; i < keys.length - 1; i++) {
    const [t0, ...a] = keys[i], [t1, ...b] = keys[i + 1];
    if (t <= t1) { const u = ease((t - t0) / (t1 - t0)); return a.map((v, k) => v + (b[k] - v) * u); }
  }
  return keys[keys.length - 1].slice(1);
}

(async () => {
  for (const id of ids) {
    const S = SHOTS[id]; if (!S) { console.error('no shot', id); continue; }
    const t0 = Date.now();
    let s = null;
    for (let k = 0; k < 3 && !s; k++) s = await newSession(URL, { ferry: !!S.ferry }).catch((e) => { console.log('retry', id, e.message.split('\n')[0]); return null; });
    if (!s) { console.log('FAIL', id, 'could not start a session'); continue; }
    const { page } = s;
    try {
      if (!S.ferry) {
        await page.evaluate((on) => window.__T.hud(on), !!S.hud);
        if (S.setup) await page.evaluate(`(${S.setup.toString().replace(/^async setup|^setup/, 'async function')})()`);
        if (S.pre) await page.evaluate((p) => window.__T.ff(p), S.pre);
      }
      const N = Math.round(S.dur * FPS);
      const dir = path.join(OUT, STILL ? 'stills' : 'frames/' + id);
      fs.mkdirSync(dir, { recursive: true });
      // warm-up frame so the camera / lighting settle before frame 0
      const c0 = camAt(S.cam, 0);
      if (c0) await page.evaluate(([x, y, z]) => window.__T.cam(x * 32 + 16, y * 32 + 16, z), c0);
      await page.evaluate((ms) => window.__cap.step(ms), 1000 / FPS);
      for (let i = 0; i < N; i++) {
        const t = i / FPS;
        if (S.frame) await page.evaluate(`(${S.frame.toString().replace(/^frame/, 'function')})(${t}, ${S.dur})`);
        let c = camAt(S.cam, t);
        if (S.camFn) { const d = await page.evaluate(`(${S.camFn.toString().replace(/^camFn/, 'function')})(${t})`); if (d) c = d; }
        if (c) await page.evaluate(([x, y, z]) => window.__T.cam(x * 32 + 16, y * 32 + 16, z), c);
        await page.evaluate((ms) => window.__cap.step(ms), 1000 / FPS);
        if (STILL) {
          const at = AT ? AT.split(',').map(Number) : [S.stillAt ?? 0.5], k = at.findIndex((f) => i === Math.floor(N * f));
          if (k >= 0) await s.shoot(path.join(dir, id + (AT ? '_' + k : '') + '.jpg'));
          if (i >= Math.max(...at.map((f) => Math.floor(N * f)))) break;
        }
        else await s.shoot(path.join(dir, String(i).padStart(5, '0') + '.jpg'));
      }
      console.log(`${s.errors.length ? 'ERR ' : 'ok  '} ${id} ${N} frames ${((Date.now() - t0) / 1000).toFixed(1)}s ${s.errors.join(' | ')}`);
    } catch (e) { console.log('FAIL', id, e.message.split('\n')[0], s.errors.join(' | ')); }
    await s.browser.close();
  }
})();
