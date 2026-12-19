// Ardza Studios launch ident: "through the smoke".
// A retro rocket ignites on a little moon, climbs straight up and out of frame, leaving a thick cloud of
// exhaust smoke across the middle of the screen. As the smoke thins and drifts apart, unevenly like fog
// clearing, the ARDZA STUDIOS wordmark shows through it, then holds. Everything is drawn procedurally
// (no image files): the smoke uses pre-rendered fractal-noise cloud sprites on a low-res layer, and the
// wordmark is custom geometric paths rendered once into a cached canvas.
//
// When it plays (see shouldPlayStudioIntro):
//   ?forceintro          always play (overrides everything below; used for keyframe/video capture)
//   ?nointro             never play
//   navigator.webdriver  never play, so Playwright tests (tests/*.cjs) land straight on the menu
//   settings.skipIntro   the "Skip studio intro" setting (default off)
// Extra URL params: ?reducedintro forces the reduced-motion version; ?introcapture stops the
// real-time clock and exposes window.__ardzaIntro.step(dt) so frames can be rendered deterministically.
//
// Sound: every cue is forwarded to sfx.introCue() (synth recipes in src/core/sfxRecipes.ts, whose
// INTRO_TIMELINE must match the one below). A skip fades the intro audio out in about 120 ms. In a plain
// browser with no user gesture yet the intro is silent; the Electron build allows autoplay.

import { RNG, clamp, lerp } from '../core/util';
import { padSwallow } from './padnav';
import { sfx } from '../core/sfx';

export type IntroCue = 'ignite' | 'launch' | 'zip' | 'reveal' | 'clear' | 'end';

/** Full-motion cue sheet, seconds from the first frame. Line music up against these. */
export const INTRO_TIMELINE: ReadonlyArray<{ cue: IntroCue; t: number; what: string }> = [
  { cue: 'ignite', t: 0.25, what: 'engine lights on the pad; exhaust billows out from the base' },
  { cue: 'launch', t: 0.9, what: 'lift-off; rocket climbs straight up, accelerating, through its own smoke' },
  { cue: 'zip', t: 2.3, what: 'rocket leaves the top of the frame; smoke cloud fills the middle' },
  { cue: 'reveal', t: 2.7, what: 'smoke starts to thin; the wordmark begins to show through' },
  { cue: 'clear', t: 5.5, what: 'logo fully clear; a few wisps drift; hold' },
  { cue: 'end', t: 7.9, what: 'faded to black, hand over to the menu' },
];
/** Reduced-motion version (prefers-reduced-motion): the logo simply fades up behind a few still wisps. */
export const INTRO_TIMELINE_REDUCED: ReadonlyArray<{ cue: IntroCue; t: number; what: string }> = [
  { cue: 'reveal', t: 0.3, what: 'logo fades up' },
  { cue: 'clear', t: 1.5, what: 'logo fully up; hold' },
  { cue: 'end', t: 4.6, what: 'faded out, hand over to the menu' },
];

export interface CueInfo { t: number; skipped: boolean; reduced: boolean }
type CueFn = (cue: IntroCue, info: CueInfo) => void;
const cueListeners = new Set<CueFn>();
/** Subscribe to intro cues (for sound). Returns an unsubscribe function. On skip, 'end' fires with skipped=true. */
export function onCue(fn: CueFn): () => void { cueListeners.add(fn); return () => cueListeners.delete(fn); }

// ───────────────────────── settings ─────────────────────────
const params = () => new URLSearchParams(location.search);
export function shouldPlayStudioIntro(settings: { skipIntro?: boolean }): boolean {
  const q = params();
  if (q.has('forceintro')) return true;
  if (q.has('nointro')) return false;
  if (navigator.webdriver) return false; // automated tests go straight to the menu
  return !settings.skipIntro;
}
/** A settings row for the "Skip studio intro" toggle. */
export function introSettingRow(settings: { skipIntro?: boolean }, save: () => void): HTMLElement {
  const row = document.createElement('div');
  row.className = 'settings-row';
  row.innerHTML = `<span>Skip studio intro</span><button class="btn" id="skip-intro">${settings.skipIntro ? 'On' : 'Off'}</button>`;
  const b = row.querySelector('button')!;
  b.onclick = () => { settings.skipIntro = !settings.skipIntro; b.textContent = settings.skipIntro ? 'On' : 'Off'; save(); };
  return row;
}

// ───────────────────────── constants ─────────────────────────
const END_T = 7.9, FADE_OUT_T = 7.3;
const R_END_T = 4.6, R_FADE_T = 4.0;
const T_IGNITE = 0.25, T_LIFT = 0.9, T_GONE = 2.3;
const ALIEN = '#8bf26c';
const INK = '#140b33';
const SMOKE_SCALE = 0.25; // the smoke layer renders at a quarter of CSS resolution, then is smoothed up

const smooth = (a: number, b: number, x: number) => { const u = clamp((x - a) / (b - a), 0, 1); return u * u * (3 - 2 * u); };
const easeOut = (x: number) => 1 - Math.pow(1 - clamp(x, 0, 1), 3);

// ── wordmark: custom heavy geometric letters on a 1-unit cap height ──
type Shape = (c: CanvasRenderingContext2D) => void;
const deg = (d: number) => (d * Math.PI) / 180;
const poly = (c: CanvasRenderingContext2D, pts: number[]) => { c.moveTo(pts[0], pts[1]); for (let i = 2; i < pts.length; i += 2) c.lineTo(pts[i], pts[i + 1]); c.closePath(); };
const LETTERS: Record<string, { w: number; fill: Shape; cut?: Shape }> = {
  A: { w: 0.94, fill: (c) => { poly(c, [0, 1, 0.35, 0, 0.59, 0, 0.94, 1, 0.7, 1, 0.47, 0.3, 0.24, 1]); c.rect(0.27, 0.62, 0.4, 0.17); } },
  R: { w: 0.86, fill: (c) => { c.rect(0, 0, 0.22, 1); c.moveTo(0.1, 0); c.lineTo(0.5, 0); c.arc(0.5, 0.31, 0.31, deg(-90), deg(90)); c.lineTo(0.1, 0.62); c.closePath(); poly(c, [0.36, 0.56, 0.61, 0.56, 0.88, 1, 0.62, 1]); },
       cut: (c) => { c.moveTo(0.22, 0.2); c.lineTo(0.49, 0.2); c.arc(0.49, 0.31, 0.11, deg(-90), deg(90)); c.lineTo(0.22, 0.42); c.closePath(); } },
  D: { w: 0.92, fill: (c) => { c.moveTo(0, 0); c.lineTo(0.42, 0); c.arc(0.42, 0.5, 0.5, deg(-90), deg(90)); c.lineTo(0, 1); c.closePath(); },
       cut: (c) => { c.moveTo(0.22, 0.2); c.lineTo(0.42, 0.2); c.arc(0.42, 0.5, 0.3, deg(-90), deg(90)); c.lineTo(0.22, 0.8); c.closePath(); } },
  Z: { w: 0.84, fill: (c) => poly(c, [0.02, 0, 0.84, 0, 0.84, 0.19, 0.31, 0.81, 0.84, 0.81, 0.84, 1, 0, 1, 0, 0.81, 0.53, 0.19, 0.02, 0.19]) },
};
const WORD = 'ARDZA', TRACK = 0.11;
const WORD_UNITS = [...WORD].reduce((s, ch) => s + LETTERS[ch].w, 0) + TRACK * (WORD.length - 1);

/** Fractal value noise cloud sprite: soft, lumpy, lit from above. Two tints share one noise field. */
function makeClouds(seed: number, size = 192): { cool: HTMLCanvasElement; warm: HTMLCanvasElement } {
  const r = new RNG(seed);
  const G = 33, grid = Array.from({ length: G * G }, () => r.next());
  const val = (x: number, y: number) => {
    const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
    const sx = xf * xf * (3 - 2 * xf), sy = yf * yf * (3 - 2 * yf);
    const g = (i: number, j: number) => grid[((j % G) + G) % G * G + (((i % G) + G) % G)];
    return lerp(lerp(g(xi, yi), g(xi + 1, yi), sx), lerp(g(xi, yi + 1), g(xi + 1, yi + 1), sx), sy);
  };
  const mk = (lit: number[], dark: number[]) => {
    const c = document.createElement('canvas'); c.width = c.height = size;
    const x = c.getContext('2d')!;
    const img = x.createImageData(size, size);
    for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
      const u = i / size, v = j / size;
      let n = 0, amp = 0.5, f = 3;
      for (let o = 0; o < 5; o++) { n += amp * val(u * f + o * 7.3, v * f + o * 3.1); amp *= 0.5; f *= 2; }
      const dx = u - 0.5, dy = v - 0.5, d = Math.sqrt(dx * dx + dy * dy) * 2;
      const fall = Math.pow(clamp(1 - d, 0, 1), 1.4);
      const a = clamp((n - 0.28) * 1.9, 0, 1) * fall;
      const light = clamp(0.55 + (n - 0.5) * 1.1 - dy * 0.6, 0, 1); // brighter on top and on dense lumps
      const k = (j * size + i) * 4;
      img.data[k] = lerp(dark[0], lit[0], light); img.data[k + 1] = lerp(dark[1], lit[1], light); img.data[k + 2] = lerp(dark[2], lit[2], light);
      img.data[k + 3] = Math.round(a * 255);
    }
    x.putImageData(img, 0, 0);
    return c;
  };
  return { cool: mk([232, 234, 244], [104, 110, 146]), warm: mk([255, 222, 168], [196, 96, 64]) };
}

interface Puff { x: number; y: number; vx: number; vy: number; born: number; r0: number; r1: number; grow: number; a: number; fadeAt: number; fadeDur: number; rot: number; spin: number; v: number; drag: number; rise: number }
interface Spark { x: number; y: number; vx: number; vy: number; age: number; life: number; r: number }

function makeSprite(r: number, g: number, b: number, core = 0.6): HTMLCanvasElement {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const x = c.getContext('2d')!;
  const gr = x.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, `rgba(${r},${g},${b},1)`); gr.addColorStop(0.45, `rgba(${r},${g},${b},${core})`); gr.addColorStop(1, `rgba(${r},${g},${b},0)`);
  x.fillStyle = gr; x.fillRect(0, 0, 128, 128);
  return c;
}

// ───────────────────────── the ident ─────────────────────────
export function playStudioIntro(host: HTMLElement): Promise<void> {
  const q = params();
  const reduced = q.has('reducedintro') || (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false);
  const capture = q.has('introcapture');
  const timeline = reduced ? INTRO_TIMELINE_REDUCED : INTRO_TIMELINE;
  const endT = reduced ? R_END_T : END_T;

  // Sound: the rocket stinger follows the full-motion cues; the reduced version only gets the logo hit.
  sfx.tryAutoUnlock();
  const offSound = onCue((c, info) => {
    if (info.skipped) return sfx.stopIntro();
    if (info.reduced && c !== 'clear') return;
    sfx.introCue(c);
  });

  const wrap = document.createElement('div');
  wrap.className = 'ardza-intro';
  wrap.style.cssText = 'position:fixed;inset:0;z-index:500;background:#000;cursor:none;opacity:1;transition:opacity .4s ease';
  const canvas = document.createElement('canvas');
  canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block';
  wrap.appendChild(canvas);
  host.appendChild(wrap);
  const ctx = canvas.getContext('2d')!;
  const smokeCv = document.createElement('canvas');
  const sctx = smokeCv.getContext('2d')!;

  const rng = new RNG(0xa2d2a);
  const R = () => rng.next();
  const sprSpark = makeSprite(255, 150, 60);
  const CLOUD_N = 5;
  const clouds = Array.from({ length: CLOUD_N }, (_, i) => makeClouds(101 + i * 17));

  // ── layout ──
  let w = 0, h = 0, dpr = 1, H = 0, cx = 0, cy = 0, L = 0, padX = 0, horizonY = 0, planetR = 0;
  let sky: HTMLCanvasElement | null = null, vignette: HTMLCanvasElement | null = null;
  let logo: HTMLCanvasElement | null = null, logoMask: HTMLCanvasElement | null = null;
  let logoBox = { x: 0, y: 0, w: 0, h: 0 };
  type Star = { x: number; y: number; r: number; ph: number; f: number; c: string };
  let stars: Star[][] = [];
  const groundY = (x: number) => horizonY + planetR - Math.sqrt(Math.max(0, planetR * planetR - (x - w / 2) ** 2));
  const horizonShift = (_t: number) => 0;

  function layout() {
    dpr = Math.min(window.devicePixelRatio || 1, 3);
    w = Math.max(320, window.innerWidth); h = Math.max(200, window.innerHeight);
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
    smokeCv.width = Math.max(64, Math.round(w * SMOKE_SCALE)); smokeCv.height = Math.max(36, Math.round(h * SMOKE_SCALE));
    H = Math.min((w * 0.5) / WORD_UNITS, h * 0.19);
    cx = w / 2; cy = h * 0.42;
    L = 0.13 * h;
    horizonY = h * 0.9; planetR = Math.max(w, h) * 1.6;
    padX = cx;
    const area = (w * h) / (1920 * 1080);
    const srng = new RNG(77);
    stars = [220, 110, 34].map((n, layer) => Array.from({ length: Math.round(n * area) }, () => {
      const warm = srng.next() < 0.18;
      return { x: srng.next(), y: srng.next() * 0.95, r: (0.5 + srng.next() * 0.8) * (1 + layer * 0.55), ph: srng.next() * 6.28, f: 0.6 + srng.next() * 2.2,
        c: warm ? '255,226,190' : srng.next() < 0.3 ? '190,210,255' : '235,240,255' };
    }));
    buildBackdrops();
    buildLogo();
  }

  function offscreen(): [HTMLCanvasElement, CanvasRenderingContext2D] {
    const c = document.createElement('canvas'); c.width = canvas.width; c.height = canvas.height;
    const x = c.getContext('2d')!; x.setTransform(dpr, 0, 0, dpr, 0, 0); return [c, x];
  }
  function buildBackdrops() {
    let [c, x] = offscreen();
    const g = x.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#03040c'); g.addColorStop(0.55, '#08102b'); g.addColorStop(1, '#141c4a');
    x.fillStyle = g; x.fillRect(0, 0, w, h);
    const blob = (bx: number, by: number, r: number, col: string, a: number) => {
      const rg = x.createRadialGradient(bx, by, 0, bx, by, r);
      rg.addColorStop(0, `rgba(${col},${a})`); rg.addColorStop(1, `rgba(${col},0)`);
      x.fillStyle = rg; x.fillRect(0, 0, w, h);
    };
    blob(w * 0.82, h * 0.2, h * 0.6, '92,40,150', 0.2);
    blob(w * 0.7, h * 0.1, h * 0.35, '200,70,140', 0.07);
    blob(w * 0.14, h * 0.6, h * 0.55, '20,110,140', 0.14);
    blob(w * 0.5, h * 0.95, h * 0.5, '70,90,220', 0.18);
    const pcx = w / 2, pcy = horizonY + planetR;
    x.save();
    x.beginPath(); x.arc(pcx, pcy, planetR, 0, Math.PI * 2); x.clip();
    const pg = x.createLinearGradient(0, horizonY - 10, 0, h);
    pg.addColorStop(0, '#2a2c5a'); pg.addColorStop(0.18, '#17183a'); pg.addColorStop(1, '#07071a');
    x.fillStyle = pg; x.fillRect(0, horizonY - 40, w, h);
    const crng = new RNG(9);
    for (let i = 0; i < 26; i++) {
      const kx = crng.next() * w, ky = groundY(kx) + 6 + crng.next() * (h - horizonY) * 0.9;
      const kr = (4 + crng.next() * 22) * (h / 1080) * (0.5 + (ky - horizonY) / (h - horizonY + 1));
      x.fillStyle = 'rgba(5,5,20,.45)'; x.beginPath(); x.ellipse(kx, ky, kr, kr * 0.32, 0, 0, Math.PI * 2); x.fill();
      x.strokeStyle = 'rgba(120,130,220,.12)'; x.lineWidth = 1; x.beginPath(); x.ellipse(kx, ky + kr * 0.05, kr, kr * 0.32, 0, 0.1, Math.PI - 0.1); x.stroke();
    }
    x.restore();
    x.save(); x.globalCompositeOperation = 'lighter';
    for (const [lw, a] of [[14, 0.05], [6, 0.12], [2, 0.5]] as const) {
      x.strokeStyle = `rgba(120,140,255,${a})`; x.lineWidth = lw * (h / 1080);
      x.beginPath(); x.arc(pcx, pcy, planetR, Math.PI * 1.1, Math.PI * 1.9); x.stroke();
    }
    x.restore();
    sky = c;
    [c, x] = offscreen();
    const vg = x.createRadialGradient(w / 2, h * 0.46, Math.min(w, h) * 0.35, w / 2, h * 0.46, Math.hypot(w, h) * 0.62);
    vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,6,.6)');
    x.fillStyle = vg; x.fillRect(0, 0, w, h);
    vignette = c;
  }

  /** Render the ARDZA STUDIOS lockup once: letters, warm metallic gradient, bevel highlight, soft glow. */
  function buildLogo() {
    const pad = 0.5 * H;
    const studSize = 0.2 * H;
    const bw = WORD_UNITS * H + pad * 2, bh = H * 1.75 + pad * 2;
    logoBox = { x: cx - bw / 2, y: cy - H / 2 - pad, w: bw, h: bh };
    const mk = () => { const c = document.createElement('canvas'); c.width = Math.ceil(bw * dpr); c.height = Math.ceil(bh * dpr); const x = c.getContext('2d')!; x.setTransform(dpr, 0, 0, dpr, 0, 0); return [c, x] as const; };
    const letterPath = (x: CanvasRenderingContext2D, which: 'fill' | 'cut') => {
      let ox = pad;
      x.beginPath();
      for (const ch of WORD) {
        const Lr = LETTERS[ch];
        x.save(); x.translate(ox, pad); x.scale(H, H);
        if (which === 'fill') Lr.fill(x); else Lr.cut?.(x);
        x.restore();
        ox += (Lr.w + TRACK) * H;
      }
    };
    const drawLetters = (x: CanvasRenderingContext2D, style: string | CanvasGradient) => {
      x.save();
      letterPath(x, 'fill'); x.fillStyle = style; x.fill();
      x.globalCompositeOperation = 'destination-out'; letterPath(x, 'cut'); x.fill();
      x.restore();
    };
    // mask (solid letters) for the glint
    const [mc, mx] = mk();
    drawLetters(mx, '#fff');
    // letters with gradient + bevel
    const [lc, lx] = mk();
    const grad = lx.createLinearGradient(0, pad, 0, pad + H);
    grad.addColorStop(0, '#fff7e6'); grad.addColorStop(0.46, '#ffd88c'); grad.addColorStop(0.5, '#f4a24a'); grad.addColorStop(1, '#d4582a');
    drawLetters(lx, grad);
    // top highlight: mask shifted down cut away from a white fill = thin rim along the top edges
    const [hc, hx] = mk();
    hx.drawImage(mc, 0, 0, bw, bh);
    hx.globalCompositeOperation = 'destination-out'; hx.drawImage(mc, 0, 0.022 * H, bw, bh);
    const [dc, dx] = mk(); // bottom shade rim
    dx.drawImage(mc, 0, 0, bw, bh);
    dx.globalCompositeOperation = 'destination-out'; dx.drawImage(mc, 0, -0.03 * H, bw, bh);
    dx.globalCompositeOperation = 'source-in'; dx.fillStyle = 'rgba(90,24,24,.55)'; dx.fillRect(0, 0, bw, bh);
    // assemble
    const [c, x] = mk();
    // glow
    x.save(); x.filter = `blur(${0.12 * H}px)`; x.globalAlpha = 0.55; x.drawImage(lc, 0, 0, bw, bh); x.restore();
    x.save(); x.filter = `blur(${0.35 * H}px)`; x.globalAlpha = 0.35; x.drawImage(lc, 0, 0, bw, bh); x.restore();
    // shadow tint: draw mask as dark shape
    const [sc, sxx] = mk();
    sxx.drawImage(mc, 0.025 * H, 0.055 * H, bw, bh); sxx.globalCompositeOperation = 'source-in'; sxx.fillStyle = '#0b0620'; sxx.fillRect(0, 0, bw, bh);
    x.globalAlpha = 0.75; x.drawImage(sc, 0, 0, bw, bh); x.globalAlpha = 1;
    x.drawImage(lc, 0, 0, bw, bh);
    x.drawImage(dc, 0, 0, bw, bh);
    x.globalAlpha = 0.85; x.drawImage(hc, 0, 0, bw, bh); x.globalAlpha = 1;
    // STUDIOS, letter-spaced, with flanking rules
    const sy = pad + H + 0.42 * H;
    x.font = `500 ${studSize}px Oswald, 'Arial Narrow', 'Segoe UI', Arial, sans-serif`;
    x.textBaseline = 'middle';
    const text = 'STUDIOS', track = studSize * 0.75;
    const ws = [...text].map((ch) => x.measureText(ch).width);
    const total = ws.reduce((a, b) => a + b, 0) + track * (text.length - 1);
    let tx = bw / 2 - total / 2;
    x.fillStyle = '#d9dcef';
    x.shadowColor = 'rgba(255,170,90,.35)'; x.shadowBlur = 0.08 * H * dpr;
    [...text].forEach((ch, i) => { x.fillText(ch, tx, sy); tx += ws[i] + track; });
    x.shadowBlur = 0;
    const rl = 0.7 * H, gap = 0.32 * H;
    const lg = (x0: number, x1: number) => { const g2 = x.createLinearGradient(x0, 0, x1, 0); g2.addColorStop(0, 'rgba(255,200,130,0)'); g2.addColorStop(1, 'rgba(255,200,130,.75)'); return g2; };
    x.lineWidth = Math.max(1.2, 0.012 * H);
    x.strokeStyle = lg(bw / 2 - total / 2 - gap - rl, bw / 2 - total / 2 - gap); x.beginPath(); x.moveTo(bw / 2 - total / 2 - gap - rl, sy); x.lineTo(bw / 2 - total / 2 - gap, sy); x.stroke();
    x.strokeStyle = lg(bw / 2 + total / 2 + gap + rl, bw / 2 + total / 2 + gap); x.beginPath(); x.moveTo(bw / 2 + total / 2 + gap, sy); x.lineTo(bw / 2 + total / 2 + gap + rl, sy); x.stroke();
    logo = c; logoMask = mc;
  }

  // ── rocket ──
  function drawRocket(x: number, y: number, ang: number, sx: number, sy: number, flame: number, tt: number) {
    ctx.save();
    ctx.translate(x, y); ctx.rotate(ang); ctx.scale(L * sx, L * sy);
    const ol = 0.022;
    if (flame > 0) {
      const fl = (0.32 + 0.28 * flame) * (0.82 + 0.12 * Math.sin(tt * 53) + 0.1 * Math.sin(tt * 91 + 1.3)), wd = 0.08;
      const tear = (len: number, wid: number, col: string) => {
        ctx.fillStyle = col; ctx.beginPath(); ctx.moveTo(-0.44, -wid);
        ctx.quadraticCurveTo(-0.44 - len * 0.45, -wid * 1.5, -0.44 - len, 0);
        ctx.quadraticCurveTo(-0.44 - len * 0.45, wid * 1.5, -0.44, wid); ctx.closePath(); ctx.fill();
      };
      tear(fl, wd * 1.25, 'rgba(255,84,46,.9)');
      tear(fl * 0.72, wd * 0.95, 'rgba(255,168,60,.95)');
      tear(fl * 0.4, wd * 0.6, 'rgba(255,250,222,1)');
    }
    ctx.lineJoin = 'round'; ctx.strokeStyle = INK; ctx.lineWidth = ol;
    // fins
    const fin = (s: number) => {
      ctx.beginPath(); ctx.moveTo(-0.06, -0.155 * s); ctx.lineTo(-0.34, -0.34 * s); ctx.quadraticCurveTo(-0.45, -0.37 * s, -0.43, -0.27 * s); ctx.lineTo(-0.38, -0.115 * s); ctx.closePath();
      const fg = ctx.createLinearGradient(0, -0.1 * s, 0, -0.36 * s); fg.addColorStop(0, '#ff4f5e'); fg.addColorStop(1, '#a8102c');
      ctx.fillStyle = fg; ctx.fill(); ctx.stroke();
    };
    fin(1); fin(-1);
    // nozzle
    ctx.fillStyle = '#4a4f72'; ctx.beginPath(); ctx.moveTo(-0.37, -0.075); ctx.lineTo(-0.455, -0.1); ctx.lineTo(-0.455, 0.1); ctx.lineTo(-0.37, 0.075); ctx.closePath(); ctx.fill(); ctx.stroke();
    // body
    const body = new Path2D();
    body.moveTo(0.52, 0); body.bezierCurveTo(0.4, -0.13, 0.16, -0.185, -0.1, -0.175); body.lineTo(-0.38, -0.125); body.lineTo(-0.38, 0.125); body.lineTo(-0.1, 0.175);
    body.bezierCurveTo(0.16, 0.185, 0.4, 0.13, 0.52, 0); body.closePath();
    const bg = ctx.createLinearGradient(0, -0.18, 0, 0.18); bg.addColorStop(0, '#fffaf0'); bg.addColorStop(0.38, '#efe5d4'); bg.addColorStop(1, '#a79bbb');
    ctx.fillStyle = bg; ctx.fill(body);
    ctx.save(); ctx.clip(body);
    const ng = ctx.createLinearGradient(0, -0.18, 0, 0.18); ng.addColorStop(0, '#ff7a7f'); ng.addColorStop(0.45, '#e8344a'); ng.addColorStop(1, '#8e0f28');
    ctx.fillStyle = ng; ctx.beginPath(); ctx.moveTo(0.27, -0.3); ctx.quadraticCurveTo(0.24, 0, 0.27, 0.3); ctx.lineTo(0.6, 0.3); ctx.lineTo(0.6, -0.3); ctx.fill();
    ctx.fillRect(-0.31, -0.3, 0.06, 0.6);
    ctx.strokeStyle = 'rgba(255,255,255,.55)'; ctx.lineWidth = 0.022; ctx.beginPath(); ctx.moveTo(-0.33, -0.095); ctx.quadraticCurveTo(0.05, -0.16, 0.36, -0.1); ctx.stroke();
    ctx.restore();
    ctx.strokeStyle = INK; ctx.lineWidth = ol; ctx.stroke(body);
    // centre fin (edge-on)
    ctx.fillStyle = '#b8183a'; ctx.beginPath(); ctx.moveTo(-0.14, -0.022); ctx.lineTo(-0.46, -0.03); ctx.lineTo(-0.46, 0.03); ctx.lineTo(-0.14, 0.022); ctx.closePath(); ctx.fill(); ctx.stroke();
    // porthole with the pilot
    ctx.fillStyle = '#8a8fb2'; ctx.beginPath(); ctx.arc(0.09, 0, 0.088, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    const gl = ctx.createRadialGradient(0.07, -0.025, 0.005, 0.09, 0, 0.07); gl.addColorStop(0, '#b8f4ff'); gl.addColorStop(1, '#1f4f95');
    ctx.fillStyle = gl; ctx.beginPath(); ctx.arc(0.09, 0, 0.066, 0, Math.PI * 2); ctx.fill();
    ctx.save(); ctx.translate(0.09, 0); ctx.rotate(-ang); // keep the little pilot upright
    ctx.fillStyle = ALIEN; ctx.beginPath(); ctx.ellipse(0, 0.014, 0.034, 0.04, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#0a0d14'; ctx.beginPath(); ctx.ellipse(-0.014, 0.008, 0.011, 0.007, 0.4, 0, Math.PI * 2); ctx.ellipse(0.014, 0.008, 0.011, 0.007, -0.4, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
    ctx.strokeStyle = 'rgba(255,255,255,.75)'; ctx.lineWidth = 0.014; ctx.beginPath(); ctx.arc(0.09, 0, 0.048, Math.PI * 1.1, Math.PI * 1.5); ctx.stroke();
    ctx.restore();
    if (flame > 0) {
      const nx = x - Math.cos(ang) * 0.5 * L * sx, ny = y - Math.sin(ang) * 0.5 * L * sx, s = L * (0.7 + 0.5 * flame);
      ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = 0.55;
      ctx.drawImage(sprSpark, nx - s / 2, ny - s / 2, s, s); ctx.restore();
    }
  }

  function drawPad(tt: number) {
    const gy = groundY(padX) + horizonShift(tt);
    const s = L * 1.6;
    ctx.save();
    ctx.fillStyle = '#0d0e26'; ctx.strokeStyle = '#2b2f63'; ctx.lineWidth = Math.max(1, 0.01 * s);
    // platform
    ctx.beginPath(); ctx.moveTo(padX - 0.36 * s, gy + 0.02 * s); ctx.lineTo(padX - 0.28 * s, gy - 0.07 * s); ctx.lineTo(padX + 0.28 * s, gy - 0.07 * s); ctx.lineTo(padX + 0.36 * s, gy + 0.02 * s); ctx.closePath(); ctx.fill(); ctx.stroke();
    // gantry tower
    const gx = padX - 0.42 * s, top = gy - 0.95 * s, tw = 0.13 * s;
    ctx.fillStyle = '#0b0c22'; ctx.fillRect(gx - tw / 2, top, tw, gy - top - 0.02 * s);
    ctx.beginPath();
    for (let yy = top; yy < gy - 0.1 * s; yy += 0.13 * s) { ctx.moveTo(gx - tw / 2, yy); ctx.lineTo(gx + tw / 2, yy + 0.13 * s); ctx.moveTo(gx + tw / 2, yy); ctx.lineTo(gx - tw / 2, yy + 0.13 * s); }
    ctx.rect(gx - tw / 2, top, tw, gy - top - 0.02 * s);
    ctx.stroke();
    // swing arm retracts at ignition
    const arm = 1 - smooth(0.6, 1.0, tt);
    ctx.fillStyle = '#2b2f63'; ctx.fillRect(gx + tw / 2, top + 0.3 * s, 0.25 * s * arm, 0.035 * s);
    // beacon
    const on = Math.sin(tt * 7) > 0.2 ? 1 : 0.25;
    ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = on;
    const bs = 0.22 * s; ctx.drawImage(sprSpark, gx - bs / 2, top - 0.04 * s - bs / 2, bs, bs);
    ctx.fillStyle = '#ff5a4a'; ctx.beginPath(); ctx.arc(gx, top - 0.04 * s, 0.022 * s, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }

  // ── simulation ──
  let t = 0;
  const puffs: Puff[] = [];
  let sparks: Spark[] = [];
  let lastNozzle: [number, number] | null = null;

  const addPuff = (p: Partial<Puff> & { x: number; y: number; r1: number }) => {
    const wisp = R() < 0.14;
    puffs.push({
      vx: 0, vy: 0, born: t, r0: 0.04 * h, grow: 0.7 + R() * 0.6, drag: 1.2, rise: -0.01 * h, rot: R() * Math.PI * 2, spin: (R() - 0.5) * 0.5, v: Math.floor(R() * CLOUD_N),
      a: wisp ? 0.2 + R() * 0.12 : 0.55 + R() * 0.3,
      fadeAt: wisp ? 6.3 + R() * 0.8 : 2.7 + R() * 1.3, fadeDur: wisp ? 1.2 : 0.9 + R() * 0.6,
      ...p,
    });
  };

  const padTop = () => groundY(padX) - 0.07 * L * 1.6;
  const climbA = () => (2 * (padTop() + 1.2 * L)) / ((T_GONE - T_LIFT) ** 2);
  function rocketPose(tt: number): { x: number; y: number; ang: number; sx: number; sy: number; speed: number } | null {
    const base = padTop() - L / 2;
    if (tt < T_LIFT) {
      const s = 1 - 0.1 * smooth(T_IGNITE, T_LIFT, tt);
      return { x: padX, y: padTop() - (L * s) / 2, ang: -Math.PI / 2, sx: s, sy: 1 / Math.sqrt(s), speed: 0 };
    }
    const u = tt - T_LIFT;
    const A = climbA();
    const y = base - 0.5 * A * u * u;
    if (y < -L * 1.2) return null;
    const speed = A * u;
    const s = 1 + Math.min(0.32, speed / (h * 3.5)) + 0.18 * Math.exp(-u * 6);
    return { x: padX + Math.sin(u * 3.2) * 0.004 * w * u, y, ang: -Math.PI / 2 + Math.cos(u * 3.2) * 0.02, sx: s, sy: 1 / Math.sqrt(s), speed };
  }
  const flameAt = (tt: number) => (tt < T_IGNITE ? 0 : tt < T_LIFT ? 0.2 + 0.6 * smooth(T_IGNITE, T_LIFT, tt) : 1.1);

  function advance(dt: number) {
    const prev = t;
    t += dt;
    for (const c of timeline) if (prev < c.t && t >= c.t) cue(c.cue, false);
    if (reduced) return;
    const pose = rocketPose(t);
    const nozzle: [number, number] | null = pose ? [pose.x, pose.y + pose.sx * L * 0.47] : null;
    // ignition billow: spreads out along the ground from the base
    if (t > T_IGNITE && t < 1.7) {
      const rate = 45 * smooth(T_IGNITE, 0.45, t) * (1 - smooth(1.3, 1.7, t));
      for (let n = rate * dt; n > 0; n--) if (R() < n) {
        const side = R() < 0.5 ? -1 : 1;
        addPuff({ x: padX + side * R() * 0.03 * w, y: padTop() - R() * 0.03 * h, vx: side * (0.08 + R() * 0.42) * w, vy: -(R() * 0.06) * h, drag: 1.3,
          r0: 0.045 * h, r1: (0.13 + R() * 0.14) * h, fadeAt: 2.2 + R() * 1.6 });
      }
    }
    // climbing: a thick column, plus a wide plume where it crosses the logo
    if (nozzle && t >= T_LIFT && nozzle[1] > -0.1 * h) {
      const from = lastNozzle ?? nozzle;
      const inBand = Math.abs(nozzle[1] - (cy + 0.35 * H)) < 0.9 * H + 0.1 * h;
      const rate = 80 + (inBand ? 160 : 0);
      for (let n = rate * dt; n > 0; n--) if (R() < n) {
        const f = R(), x = lerp(from[0], nozzle[0], f), y = lerp(from[1], nozzle[1], f);
        const wide = inBand && R() < 0.62;
        const side = R() < 0.5 ? -1 : 1;
        addPuff(wide
          ? { x, y: y + (R() - 0.5) * 0.1 * h, vx: side * (0.1 + R() * 0.62) * w, vy: (R() - 0.5) * 0.14 * h, drag: 1.7, r0: 0.05 * h, r1: (0.15 + R() * 0.15) * h, a: 0.72 + R() * 0.25 }
          : { x, y, vx: (R() - 0.5) * 0.14 * w, vy: (0.02 + R() * 0.1) * h, drag: 1.1, r0: 0.045 * h, r1: (0.13 + R() * 0.16) * h });
      }
      lastNozzle = nozzle;
    } else if (nozzle && t > T_IGNITE) {
      for (let n = 60 * dt; n > 0; n--) if (R() < n) sparks.push({ x: nozzle[0] + (R() - 0.5) * 0.02 * h, y: nozzle[1], vx: (R() - 0.5) * 0.3 * h, vy: -(R() * 0.05) * h, age: 0, life: 0.2 + R() * 0.25, r: 0.006 * h });
    } else lastNozzle = null;
    for (const p of puffs) {
      const k = Math.exp(-p.drag * dt);
      p.vx *= k; p.vy *= k;
      p.x += (p.vx + 0.006 * w) * dt; p.y += (p.vy + p.rise) * dt;
      p.rot += p.spin * dt;
    }
    for (const s of sparks) { s.vx *= Math.exp(-2 * dt); s.vy *= Math.exp(-2 * dt); s.vy += 0.15 * h * dt; s.x += s.vx * dt; s.y += s.vy * dt; s.age += dt; }
    sparks = sparks.filter((s) => s.age < s.life);
  }

  function drawSmoke() {
    const k = smokeCv.width / w;
    sctx.setTransform(1, 0, 0, 1, 0, 0);
    sctx.clearRect(0, 0, smokeCv.width, smokeCv.height);
    const pose = reduced ? null : rocketPose(t);
    const fl = reduced ? 0 : flameAt(t);
    const nz = pose ? [pose.x, pose.y + pose.sx * L * 0.47] : [padX, padTop()];
    for (const p of puffs) {
      const age = t - p.born;
      const r = (p.r0 + (p.r1 - p.r0) * (1 - Math.exp(-age * p.grow)) + Math.max(0, age) * 0.008 * h) * k;
      const a = p.a * Math.min(1, age / 0.18 + 0.1) * (1 - smooth(p.fadeAt, p.fadeAt + p.fadeDur, t));
      if (a < 0.004 || r < 0.5) continue;
      const warm = pose || t < T_LIFT ? clamp(fl * 0.9 * Math.exp(-Math.hypot(p.x - nz[0], p.y - nz[1]) / (0.14 * h)), 0, 1) : 0;
      sctx.save();
      sctx.translate(p.x * k, p.y * k); sctx.rotate(p.rot);
      const cl = clouds[p.v];
      if (warm < 0.97) { sctx.globalAlpha = a * (1 - warm); sctx.drawImage(cl.cool, -r, -r, r * 2, r * 2); }
      if (warm > 0.03) { sctx.globalAlpha = a * warm; sctx.drawImage(cl.warm, -r, -r, r * 2, r * 2); }
      sctx.restore();
    }
    ctx.save();
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(smokeCv, 0, 0, w, h);
    ctx.restore();
  }

  let glintCv: HTMLCanvasElement | null = null;
  function drawLogo(alpha: number) {
    if (!logo || alpha <= 0) return;
    ctx.save(); ctx.globalAlpha = alpha;
    ctx.drawImage(logo, logoBox.x, logoBox.y, logoBox.w, logoBox.h);
    ctx.restore();
  }
  function drawGlint() {
    const g0 = 5.5, g1 = 6.25;
    if (reduced || t < g0 || t > g1 || !logoMask) return;
    if (!glintCv) glintCv = document.createElement('canvas');
    if (glintCv.width !== logoMask.width || glintCv.height !== logoMask.height) { glintCv.width = logoMask.width; glintCv.height = logoMask.height; }
    const gx = glintCv.getContext('2d')!;
    gx.setTransform(1, 0, 0, 1, 0, 0); gx.globalCompositeOperation = 'source-over';
    gx.clearRect(0, 0, glintCv.width, glintCv.height);
    gx.drawImage(logoMask, 0, 0);
    gx.globalCompositeOperation = 'source-in';
    const u = (t - g0) / (g1 - g0), W = glintCv.width, bx = -0.2 * W + u * 1.4 * W;
    const gr = gx.createLinearGradient(bx - 0.08 * W, 0, bx + 0.08 * W, glintCv.height);
    gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.5, 'rgba(255,250,235,.85)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    gx.fillStyle = gr; gx.fillRect(0, 0, W, glintCv.height);
    ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = 0.55 * Math.sin(u * Math.PI);
    ctx.drawImage(glintCv, logoBox.x, logoBox.y, logoBox.w, logoBox.h);
    ctx.restore();
  }

  function draw() {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
    ctx.drawImage(sky!, 0, 0, w, h);
    const shake = reduced ? 0 : 0.004 * h * smooth(T_IGNITE, T_LIFT, t) * (1 - smooth(T_LIFT, 1.5, t));
    ctx.save();
    if (shake > 0.1) ctx.translate(Math.sin(t * 97) * shake, Math.cos(t * 83) * shake);
    stars.forEach((layer, li) => {
      const drift = reduced ? 0 : t * (0.003 + li * 0.005) * w;
      for (const s of layer) {
        let x = (s.x * w - drift) % w; if (x < 0) x += w;
        const y = s.y * h * 0.92;
        if (y > groundY(x) - 2) continue;
        const tw = reduced ? 0.85 : 0.62 + 0.38 * Math.sin(t * s.f * 2 + s.ph);
        ctx.fillStyle = `rgba(${s.c},${tw})`;
        if (s.r < 1.2) ctx.fillRect(x, y, s.r, s.r);
        else { ctx.beginPath(); ctx.arc(x, y, s.r * 0.6, 0, Math.PI * 2); ctx.fill(); if (li === 2 && s.ph < 1.2) { ctx.globalAlpha = 0.35 * tw; ctx.fillRect(x - s.r * 3, y - 0.4, s.r * 6, 0.8); ctx.fillRect(x - 0.4, y - s.r * 3, 0.8, s.r * 6); ctx.globalAlpha = 1; } }
      }
    });
    // logo sits behind the smoke; it only comes up once the cloud is covering it
    drawLogo(reduced ? smooth(0.3, 1.5, t) : smooth(2.3, 3.6, t));
    drawGlint();
    drawPad(reduced ? 0 : t);
    // ignition light on the ground
    const fl = reduced ? 0 : flameAt(t) * (1 - smooth(T_LIFT, 1.6, t));
    if (fl > 0.01) {
      ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = 0.5 * fl;
      ctx.drawImage(sprSpark, padX - 0.3 * w, padTop() - 0.12 * h, 0.6 * w, 0.24 * h); ctx.restore();
    }
    const pose = reduced ? null : rocketPose(t);
    if (reduced) drawRocket(padX, padTop() - L / 2, -Math.PI / 2, 1, 1, 0, 0);
    drawSmoke();
    if (pose) {
      const jx = t > T_IGNITE && t < T_LIFT ? Math.sin(t * 131) * 0.0025 * h : 0;
      drawRocket(pose.x + jx, pose.y, pose.ang, pose.sx, pose.sy, flameAt(t), t);
    }
    if (sparks.length) {
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      for (const s of sparks) { const u = s.age / s.life; ctx.globalAlpha = 0.9 * (1 - u); const r = s.r * 2 * (1 - u * 0.5); ctx.drawImage(sprSpark, s.x - r, s.y - r, r * 2, r * 2); }
      ctx.restore();
    }
    ctx.restore();
    ctx.drawImage(vignette!, 0, 0, w, h);
    const fadeIn = reduced ? smooth(0, 0.6, t) : smooth(0, 0.35, t);
    const fadeOut = reduced ? smooth(R_FADE_T, R_END_T, t) : smooth(FADE_OUT_T, END_T, t);
    const black = Math.max(1 - fadeIn, fadeOut);
    if (black > 0.001) { ctx.fillStyle = `rgba(0,0,0,${black})`; ctx.fillRect(0, 0, w, h); }
  }

  // ── lifecycle ──
  let resolveFn: () => void = () => {};
  const done = new Promise<void>((r) => (resolveFn = r));
  let finished = false, raf = 0;
  const wallStart = performance.now();
  let padPrev: boolean[] | null = null;

  function cue(c: IntroCue, skipped: boolean) {
    for (const fn of cueListeners) { try { fn(c, { t, skipped, reduced }); } catch (e) { console.warn('intro cue listener failed', e); } }
  }
  function finish(skipped: boolean) {
    if (finished) return;
    finished = true;
    if (skipped) cue('end', true);
    wrap.style.opacity = '0';
    // Hand over after a few frames, so the pad poller has already seen (and spent) the skip press on an empty screen.
    setTimeout(() => { padSwallow(); resolveFn(); }, skipped ? 120 : 0);
    setTimeout(cleanup, 450);
  }
  function cleanup() {
    offSound();
    cancelAnimationFrame(raf);
    window.removeEventListener('keydown', onKey, true);
    window.removeEventListener('resize', layout);
    wrap.removeEventListener('pointerdown', onPointer);
    wrap.remove();
    if (capture) delete (window as any).__ardzaIntro;
  }
  const armed = () => performance.now() - wallStart > 300;
  const IGNORE = new Set(['Shift', 'Control', 'Alt', 'Meta', 'OS', 'F11', 'F12', 'AltGraph', 'CapsLock', 'Tab']);
  const onKey = (e: KeyboardEvent) => { if (e.repeat || IGNORE.has(e.key) || !armed()) return; e.preventDefault(); finish(true); };
  const onPointer = () => { if (armed()) finish(true); };
  function pollPad() {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    const now: boolean[] = [];
    for (const p of pads) if (p) p.buttons.forEach((b, i) => { now[p.index * 32 + i] = b.pressed || b.value > 0.5; });
    // skip only on a fresh press, so a button held since launch does not skip
    if (padPrev && armed()) for (let i = 0; i < now.length; i++) if (now[i] && !padPrev[i]) { finish(true); break; }
    padPrev = now;
  }

  window.addEventListener('keydown', onKey, true);
  window.addEventListener('resize', layout);
  wrap.addEventListener('pointerdown', onPointer);
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, canvas.width, canvas.height);

  // the STUDIOS line uses the bundled Oswald; wait briefly for it so the cached logo is drawn with it
  const fontReady = Promise.race([
    document.fonts?.load(`500 40px Oswald`).catch(() => undefined) ?? Promise.resolve(),
    new Promise((r) => setTimeout(r, 700)),
  ]);
  fontReady.then(() => {
    if (finished) return;
    layout();
    if (reduced) {
      // a few still wisps around the logo
      for (let i = 0; i < 14; i++) addPuff({ x: cx + (R() - 0.5) * 0.8 * w, y: cy + (R() - 0.3) * 0.4 * h, r1: (0.1 + R() * 0.1) * h, r0: (0.1 + R() * 0.1) * h, born: -10, a: 0.14 + R() * 0.1, fadeAt: 99, fadeDur: 1, rise: 0 });
    }
    if (capture) {
      (window as any).__ardzaIntro = {
        step(dt: number) { if (finished) return true; advance(dt); draw(); if (t >= endT) finish(false); return finished; },
        get t() { return t; }, get done() { return finished; },
      };
      draw();
      return;
    }
    let last = performance.now();
    const frame = (now: number) => {
      if (finished && !wrap.isConnected) return;
      const dt = Math.min(0.05, Math.max(0, (now - last) / 1000)); last = now;
      pollPad();
      if (!finished) { advance(dt); if (t >= endT) finish(false); }
      draw();
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
  });
  return done;
}
