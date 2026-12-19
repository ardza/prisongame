// Ardza Studios launch ident: skywriting.
// A little retro rocket lifts off a moon and its exhaust smoke writes ARDZA, then STUDIOS underneath,
// before it shoots off. The smoke lettering hangs and drifts; a tiny alien pops over the horizon to wave.
// Everything is drawn procedurally on one canvas (no image files). The lettering is not a font and does not
// fade in: it exists only as smoke puffs dropped along the rocket's real flight path.
//
// When it plays (see shouldPlayStudioIntro):
//   ?forceintro          always play (overrides everything below; used for keyframe/video capture)
//   ?nointro             never play
//   navigator.webdriver  never play, so Playwright tests (tests/*.cjs) land straight on the menu
//   settings.skipIntro   the "Skip studio intro" setting (default off)
// Extra URL params: ?reducedintro forces the reduced-motion version; ?introcapture stops the
// real-time clock and exposes window.__ardzaIntro.step(dt) so frames can be rendered deterministically.
//
// Sound: the intro is silent. Hook audio with onCue(); INTRO_TIMELINE lists every cue and its time.

import { RNG, clamp, lerp } from '../core/util';
import { padSwallow } from './padnav';

export type IntroCue = 'ignite' | 'launch' | 'trail' | 'studios' | 'zip' | 'reveal' | 'alien' | 'end';

/** Full-motion cue sheet, seconds from the first frame. Line music up against these. */
export const INTRO_TIMELINE: ReadonlyArray<{ cue: IntroCue; t: number; what: string }> = [
  { cue: 'ignite', t: 0.15, what: 'engine lights on the pad, smoke bursts out' },
  { cue: 'launch', t: 0.45, what: 'lift-off, rocket climbs' },
  { cue: 'trail', t: 1.3, what: 'smoke trail starts writing ARDZA' },
  { cue: 'studios', t: 4.2, what: 'ARDZA done; rocket swoops down and writes STUDIOS' },
  { cue: 'zip', t: 6.0, what: 'STUDIOS done; rocket shoots off-screen' },
  { cue: 'reveal', t: 6.4, what: 'rocket gone; smoke name hangs and drifts' },
  { cue: 'alien', t: 7.3, what: 'alien pops over the horizon, waves, ducks (optional gag, ~1s)' },
  { cue: 'end', t: 8.9, what: 'faded to black, hand over to the menu' },
];
/** Reduced-motion version (prefers-reduced-motion): the smoke name simply fades up, still. */
export const INTRO_TIMELINE_REDUCED: ReadonlyArray<{ cue: IntroCue; t: number; what: string }> = [
  { cue: 'reveal', t: 0.3, what: 'smoke name fades up' },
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

// ───────────────────────── timing + geometry ─────────────────────────
const END_T = 8.9, FADE_OUT_T = 8.3;
const R_END_T = 4.6, R_FADE_T = 4.0;
const T_LIFT = 0.45, T_WRITE = 1.3, T_STUDIOS = 4.2, T_EXIT = 6.0;
const ALIEN = '#8bf26c';
const INK = '#140b33';
const SLANT = 0.12;          // forward lean of the lettering, in cap heights
const SMALL = 0.34;          // STUDIOS cap height relative to ARDZA
const TRAVEL_COST = 0.5;     // pen-up hops are flown faster than pen-down strokes

const smooth = (a: number, b: number, x: number) => { const u = clamp((x - a) / (b - a), 0, 1); return u * u * (3 - 2 * u); };

type Pt = [number, number];
const arc = (cx: number, cy: number, r: number, a0: number, a1: number, n = 20, ry = r): Pt[] => {
  const out: Pt[] = [];
  for (let i = 0; i <= n; i++) { const a = ((a0 + (a1 - a0) * (i / n)) * Math.PI) / 180; out.push([cx + Math.cos(a) * r, cy + Math.sin(a) * ry]); }
  return out;
};
// Single-line skywriting glyphs on a 1-unit cap height (y down, 0 = cap line, 1 = baseline).
// Each glyph is a list of pen-down strokes in flying order; the rocket hops between them with the smoke off.
type Glyph = { w: number; strokes: Pt[][] };
const G: Record<string, Glyph> = {
  A: { w: 0.82, strokes: [[[0, 1], [0.41, 0], [0.82, 1]], [[0.21, 0.63], [0.61, 0.63]]] },
  R: { w: 0.72, strokes: [[[0, 1], [0, 0], [0.34, 0], ...arc(0.34, 0.26, 0.26, -90, 90), [0.14, 0.52], [0.72, 1]]] },
  D: { w: 0.8, strokes: [[[0, 0], [0, 1], [0.3, 1], ...arc(0.3, 0.5, 0.5, 90, -90, 26), [0, 0]]] },
  Z: { w: 0.74, strokes: [[[0, 0], [0.74, 0], [0, 1], [0.74, 1]]] },
  S: { w: 0.6, strokes: [[...arc(0.3, 0.25, 0.27, -25, -270, 22, 0.25), ...arc(0.3, 0.75, 0.3, -90, 150, 22, 0.25)]] },
  T: { w: 0.62, strokes: [[[0, 0], [0.62, 0]], [[0.31, 0], [0.31, 1]]] },
  U: { w: 0.66, strokes: [[[0, 0], [0, 0.64], ...arc(0.33, 0.64, 0.33, 180, 0, 18, 0.35), [0.66, 0]]] },
  d: { w: 0.72, strokes: [[[0, 0], [0, 1], [0.24, 1], ...arc(0.24, 0.5, 0.48, 90, -90, 22, 0.5), [0, 0]]] },
  I: { w: 0.02, strokes: [[[0, 0], [0, 1]]] },
  O: { w: 0.7, strokes: [[...arc(0.35, 0.5, 0.35, -90, -455, 36, 0.5)]] },
};

interface Node { x: number; y: number; pen: boolean; small: boolean; len: number; cost: number }
/** Build the whole flight route in word units (origin = lockup centre, 1 unit = ARDZA cap height). */
function buildRoute() {
  const nodes: Node[] = [];
  const add = (x: number, y: number, pen: boolean, small: boolean) => {
    const p = nodes[nodes.length - 1];
    const d = p ? Math.hypot(x - p.x, y - p.y) : 0;
    if (p && d < 1e-6) return;
    nodes.push({ x, y, pen, small, len: (p?.len ?? 0) + d, cost: (p?.cost ?? 0) + d * (pen ? 1 : TRAVEL_COST) });
  };
  const hop = (x: number, y: number, small: boolean, dip = false) => {
    const p = nodes[nodes.length - 1];
    if (!p) { add(x, y, false, small); return; }
    const d = Math.hypot(x - p.x, y - p.y);
    const mx = (p.x + x) / 2, my = dip ? Math.max(p.y, y) + 0.55 : (p.y + y) / 2 - 0.32 * d - 0.08;
    for (let i = 1; i <= 16; i++) { const u = i / 16; add((1 - u) ** 2 * p.x + 2 * u * (1 - u) * mx + u * u * x, (1 - u) ** 2 * p.y + 2 * u * (1 - u) * my + u * u * y, false, small); }
  };
  const write = (word: string, scale: number, gap: number, top: number, small: boolean) => {
    const width = [...word].reduce((s, c) => s + G[c].w, 0) * scale + gap * scale * (word.length - 1) + SLANT * scale;
    let ox = -width / 2;
    let first = true;
    for (const c of word) {
      for (const s of G[c].strokes) {
        const P = s.map(([x, y]) => [ox + (x + (1 - y) * SLANT) * scale, top + y * scale] as Pt);
        hop(P[0][0], P[0][1], small, small && first);
        first = false;
        for (const [x, y] of P) add(x, y, true, small);
      }
      ox += (G[c].w + gap) * scale;
    }
    return width;
  };
  const bigW = write('ARDZA', 1, 0.32, -0.62, false);
  const splitCost = nodes[nodes.length - 1].cost;
  const smallW = write('STUdIOS', SMALL, 0.55, 0.72, true);
  return { nodes, splitCost, bigW, smallW, start: nodes[0] };
}
const ROUTE = buildRoute();
const COST_END = ROUTE.nodes[ROUTE.nodes.length - 1].cost;

/** Route position at a cost value (binary search, linear interpolation). */
function routeAt(c: number): { x: number; y: number; i: number; len: number } {
  const n = ROUTE.nodes;
  c = clamp(c, 0, COST_END);
  let lo = 0, hi = n.length - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (n[m].cost <= c) lo = m; else hi = m; }
  const a = n[lo], b = n[hi];
  const f = b.cost > a.cost ? (c - a.cost) / (b.cost - a.cost) : 0;
  return { x: lerp(a.x, b.x, f), y: lerp(a.y, b.y, f), i: hi, len: lerp(a.len, b.len, f) };
}
/** Flight time to route cost: constant pace within each word. */
function costAt(t: number): number {
  if (t <= T_WRITE) return 0;
  if (t <= T_STUDIOS) return ((t - T_WRITE) / (T_STUDIOS - T_WRITE)) * ROUTE.splitCost;
  return ROUTE.splitCost + (clamp(t, T_STUDIOS, T_EXIT) - T_STUDIOS) / (T_EXIT - T_STUDIOS) * (COST_END - ROUTE.splitCost);
}
const PACE_BIG = ROUTE.splitCost / (T_STUDIOS - T_WRITE);
const PACE_SMALL = (COST_END - ROUTE.splitCost) / (T_EXIT - T_STUDIOS);

interface Key { t: number; x: number; y: number; v?: Pt }
interface Particle { x: number; y: number; vx: number; vy: number; age: number; life: number; r0: number; r1: number; kind: 0 | 1; drag: number; a: number; g: number }
/** A smoke puff of the lettering, in word units. */
interface Puff { x: number; y: number; vx: number; vy: number; born: number; r0: number; r1: number; a: number; grow: number }

/** Hermite spline through timed keys: C1-continuous position over time. */
function spline(keys: Key[], t: number): { x: number; y: number; vx: number; vy: number } {
  const n = keys.length;
  if (t <= keys[0].t) t = keys[0].t;
  if (t >= keys[n - 1].t) t = keys[n - 1].t - 1e-6;
  let i = 0;
  while (i < n - 2 && t > keys[i + 1].t) i++;
  const k0 = keys[i], k1 = keys[i + 1];
  const tan = (j: number): Pt => {
    const k = keys[j];
    if (k.v) return k.v;
    const a = keys[Math.max(0, j - 1)], b = keys[Math.min(n - 1, j + 1)];
    return [(b.x - a.x) / (b.t - a.t), (b.y - a.y) / (b.t - a.t)];
  };
  const m0 = tan(i), m1 = tan(i + 1);
  const d = k1.t - k0.t, u = (t - k0.t) / d, u2 = u * u, u3 = u2 * u;
  const h00 = 2 * u3 - 3 * u2 + 1, h10 = u3 - 2 * u2 + u, h01 = -2 * u3 + 3 * u2, h11 = u3 - u2;
  const g00 = 6 * u2 - 6 * u, g10 = 3 * u2 - 4 * u + 1, g01 = -6 * u2 + 6 * u, g11 = 3 * u2 - 2 * u;
  return {
    x: h00 * k0.x + h10 * d * m0[0] + h01 * k1.x + h11 * d * m1[0],
    y: h00 * k0.y + h10 * d * m0[1] + h01 * k1.y + h11 * d * m1[1],
    vx: (g00 * k0.x + g10 * d * m0[0] + g01 * k1.x + g11 * d * m1[0]) / d,
    vy: (g00 * k0.y + g10 * d * m0[1] + g01 * k1.y + g11 * d * m1[1]) / d,
  };
}

function makeSprite(r: number, g: number, b: number, core = 0.55): HTMLCanvasElement {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const x = c.getContext('2d')!;
  const gr = x.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, `rgba(${r},${g},${b},1)`);
  gr.addColorStop(0.45, `rgba(${r},${g},${b},${core})`);
  gr.addColorStop(1, `rgba(${r},${g},${b},0)`);
  x.fillStyle = gr; x.fillRect(0, 0, 128, 128);
  return c;
}
/** A lumpy smoke puff sprite: a few overlapping soft blobs, lit from the upper left. */
function makePuffSprite(seed: number, lit: [number, number, number], shade: [number, number, number]): HTMLCanvasElement {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const x = c.getContext('2d')!;
  const r = new RNG(seed);
  for (let i = 0; i < 5; i++) {
    const a = r.next() * Math.PI * 2, d = i === 0 ? 0 : 10 + r.next() * 12, rr = 34 + r.next() * 14;
    const bx = 64 + Math.cos(a) * d, by = 64 + Math.sin(a) * d;
    const gr = x.createRadialGradient(bx - rr * 0.22, by - rr * 0.25, rr * 0.05, bx, by, rr);
    gr.addColorStop(0, `rgba(${lit},0.55)`); gr.addColorStop(0.5, `rgba(${shade},0.32)`); gr.addColorStop(1, `rgba(${shade},0)`);
    x.fillStyle = gr; x.beginPath(); x.arc(bx, by, rr, 0, Math.PI * 2); x.fill();
  }
  return c;
}

// ───────────────────────── the ident ─────────────────────────
export function playStudioIntro(host: HTMLElement): Promise<void> {
  const q = params();
  const reduced = q.has('reducedintro') || (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false);
  const capture = q.has('introcapture');
  const timeline = reduced ? INTRO_TIMELINE_REDUCED : INTRO_TIMELINE;
  const endT = reduced ? R_END_T : END_T;

  const wrap = document.createElement('div');
  wrap.className = 'ardza-intro';
  wrap.style.cssText = 'position:fixed;inset:0;z-index:500;background:#000;cursor:none;opacity:1;transition:opacity .4s ease';
  const canvas = document.createElement('canvas');
  canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block';
  wrap.appendChild(canvas);
  host.appendChild(wrap);
  const ctx = canvas.getContext('2d')!;

  const rng = new RNG(0xa2d2a);
  const R = () => rng.next();
  const sprSmoke = makeSprite(160, 160, 190), sprSpark = makeSprite(255, 150, 60, 0.6), sprGreen = makeSprite(140, 255, 110, 0.6);
  const PUFF_N = 6;
  const puffCool = Array.from({ length: PUFF_N }, (_, i) => makePuffSprite(11 + i, [238, 240, 248], [168, 174, 204]));
  const puffWarm = Array.from({ length: PUFF_N }, (_, i) => makePuffSprite(11 + i, [255, 222, 160], [232, 130, 78]));

  // ── layout (recomputed on resize) ──
  let w = 0, h = 0, dpr = 1, H = 0, cx = 0, cy = 0, L = 0;
  let padX = 0, horizonY = 0, planetR = 0;
  let sky: HTMLCanvasElement | null = null, vignette: HTMLCanvasElement | null = null;
  type Star = { x: number; y: number; r: number; ph: number; f: number; c: string };
  let stars: Star[][] = [];
  const groundY = (x: number) => horizonY + planetR - Math.sqrt(Math.max(0, planetR * planetR - (x - w / 2) ** 2));
  const sx_ = (u: number) => cx + u * H, sy_ = (v: number) => cy + v * H;

  function layout() {
    dpr = Math.min(window.devicePixelRatio || 1, 3);
    w = Math.max(320, window.innerWidth); h = Math.max(200, window.innerHeight);
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
    H = Math.min((w * 0.6) / (ROUTE.bigW + 0.4), h * 0.21);
    cx = w / 2; cy = h * 0.42;
    L = 0.36 * H;
    horizonY = h * 0.9; planetR = Math.max(w, h) * 1.6;
    padX = sx_(ROUTE.start.x - 0.35);
    const area = (w * h) / (1920 * 1080);
    const srng = new RNG(77);
    stars = [220, 110, 34].map((n, layer) => Array.from({ length: Math.round(n * area) }, () => {
      const warm = srng.next() < 0.18;
      return { x: srng.next(), y: srng.next() * 0.95, r: (0.5 + srng.next() * 0.8) * (1 + layer * 0.55), ph: srng.next() * 6.28, f: 0.6 + srng.next() * 2.2,
        c: warm ? '255,226,190' : srng.next() < 0.3 ? '190,210,255' : '235,240,255' };
    }));
    buildBackdrops();
  }
  const horizonShift = (_t: number) => 0;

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
    blob(w * 0.8, h * 0.2, h * 0.6, '92,40,150', 0.2);
    blob(w * 0.68, h * 0.1, h * 0.35, '200,70,140', 0.07);
    blob(w * 0.15, h * 0.62, h * 0.55, '20,110,140', 0.14);
    blob(w * 0.5, h * 0.95, h * 0.5, '70,90,220', 0.18);
    // moon horizon (same canvas: stars are culled below it)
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
    const vg = x.createRadialGradient(w / 2, h * 0.48, Math.min(w, h) * 0.35, w / 2, h * 0.48, Math.hypot(w, h) * 0.62);
    vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,6,.6)');
    x.fillStyle = vg; x.fillRect(0, 0, w, h);
    vignette = c;
  }

  // ── simulation ──
  let t = 0;
  let parts: Particle[] = [];   // transient: launch burst, flight smoke, sparks (screen px)
  const puffs: Puff[] = [];     // the lettering (word units)
  let emitLen = 0;              // route length already written
  let heading = -Math.PI / 2;
  let lastNozzle: Pt | null = null;

  const emit = (p: Partial<Particle> & { x: number; y: number }) => {
    if (parts.length > 1500) return;
    parts.push({ vx: 0, vy: 0, age: 0, life: 1, r0: 0.05 * H, r1: 0.3 * H, kind: 0, drag: 1, a: 0.3, g: 0, ...p });
  };

  /** Drop lettering puffs along the route up to length `upto`, born between tPrev and tNow. */
  function writeTo(upto: number, tPrev: number, tNow: number) {
    const n = ROUTE.nodes;
    const startLen = emitLen;
    while (emitLen < upto) {
      // find the segment holding emitLen
      let lo = 0, hi = n.length - 1;
      while (hi - lo > 1) { const m = (lo + hi) >> 1; if (n[m].len <= emitLen) lo = m; else hi = m; }
      const a = n[lo], b = n[hi];
      const small = b.small;
      const step = small ? 0.0075 : 0.016;
      if (b.pen) {
        const f = b.len > a.len ? (emitLen - a.len) / (b.len - a.len) : 0;
        const k = small ? SMALL * 1.15 : 1;
        const jx = (R() - 0.5) * 0.02 * k, jy = (R() - 0.5) * 0.02 * k;
        const born = upto > startLen ? lerp(tPrev, tNow, (emitLen - startLen) / (upto - startLen)) : tNow;
        puffs.push({
          x: lerp(a.x, b.x, f) + jx, y: lerp(a.y, b.y, f) + jy,
          vx: (R() - 0.5) * 0.008, vy: (R() - 0.5) * 0.008,
          born, r0: k * (0.045 + R() * 0.012), r1: k * (0.1 + R() * 0.03), a: 0.75 + R() * 0.2, grow: 0.5 + R() * 0.35,
        });
        // now and then a bigger, fainter billow so the edges stay lumpy like real exhaust
        if (R() < 0.16) puffs.push({
          x: lerp(a.x, b.x, f) + jx * 3, y: lerp(a.y, b.y, f) + jy * 3, vx: (R() - 0.5) * 0.012, vy: (R() - 0.5) * 0.012,
          born, r0: k * 0.06, r1: k * (0.15 + R() * 0.05), a: 0.28 + R() * 0.12, grow: 0.35 + R() * 0.25,
        });
      }
      emitLen += step;
    }
  }

  function flightPose(tt: number): { x: number; y: number; ang: number; sx: number; sy: number } | null {
    const padTop = groundY(padX) - 0.07 * H;
    if (tt < T_LIFT) {
      const squat = 0.12 * smooth(0.15, T_LIFT, tt);
      const s = 1 - squat;
      return { x: padX, y: padTop - (L * s) / 2, ang: -Math.PI / 2, sx: s, sy: 1 / Math.sqrt(s) };
    }
    if (tt < T_WRITE) {
      // climb from the pad straight into the first stroke of the A
      const a0 = ROUTE.nodes[0], a1 = ROUTE.nodes.find((n) => n.pen)!;
      const st = ROUTE.nodes[ROUTE.nodes.indexOf(a1) - 1];
      const dl = Math.hypot(a1.x - st.x, a1.y - st.y);
      const dir: Pt = [(a1.x - st.x) / dl, (a1.y - st.y) / dl];
      const sp = PACE_BIG * H;
      const nozzle = spline([
        { t: T_LIFT, x: padX, y: padTop, v: [0, 0] },
        { t: 0.95, x: padX + 0.08 * H, y: sy_(a0.y + 1.0) },
        { t: T_WRITE, x: sx_(a0.x), y: sy_(a0.y), v: [dir[0] * sp, dir[1] * sp] },
      ], tt);
      const ang = Math.atan2(nozzle.vy, nozzle.vx || 1e-6);
      const speed = Math.hypot(nozzle.vx, nozzle.vy);
      const kick = 0.3 * Math.exp(-(tt - T_LIFT) * 5);
      const s = 1 + Math.min(0.3, speed / (H * 30)) + kick;
      return { x: nozzle.x + Math.cos(ang) * 0.47 * L * s, y: nozzle.y + Math.sin(ang) * 0.47 * L * s, ang: Math.abs(speed) < 1 ? -Math.PI / 2 : ang, sx: s, sy: 1 / Math.sqrt(s) };
    }
    if (tt < T_EXIT) {
      const c = costAt(tt), p = routeAt(c);
      const s = 1.12, nx = sx_(p.x), ny = sy_(p.y);
      return { x: nx + Math.cos(heading) * 0.47 * L * s, y: ny + Math.sin(heading) * 0.47 * L * s, ang: heading, sx: s, sy: 1 / Math.sqrt(s) };
    }
    if (tt < 6.55) {
      const e = ROUTE.nodes[ROUTE.nodes.length - 1];
      const sp = PACE_SMALL * H;
      const nozzle = spline([
        { t: T_EXIT, x: sx_(e.x), y: sy_(e.y), v: [Math.cos(heading) * sp, Math.sin(heading) * sp] },
        { t: 6.22, x: sx_(e.x + 0.9), y: sy_(e.y - 0.9) },
        { t: 6.55, x: w + 1.5 * H, y: -1.2 * H },
      ], tt);
      const ang = Math.atan2(nozzle.vy, nozzle.vx);
      const speed = Math.hypot(nozzle.vx, nozzle.vy);
      const s = 1 + Math.min(0.45, speed / (H * 18));
      return { x: nozzle.x + Math.cos(ang) * 0.47 * L * s, y: nozzle.y + Math.sin(ang) * 0.47 * L * s, ang, sx: s, sy: 1 / Math.sqrt(s) };
    }
    return null;
  }

  function advance(dt: number) {
    const prev = t;
    t += dt;
    for (const c of timeline) if (prev < c.t && t >= c.t) cue(c.cue, false);
    if (reduced) return;
    // steer: look a little ahead along the route so the rocket banks into corners
    if (t >= T_WRITE && t < T_EXIT) {
      const c = costAt(t), pace = t < T_STUDIOS ? PACE_BIG : PACE_SMALL;
      const a = routeAt(c - pace * 0.02), b = routeAt(c + pace * 0.045);
      if (Math.hypot(b.x - a.x, b.y - a.y) > 1e-4) {
        const target = Math.atan2(b.y - a.y, b.x - a.x);
        let d = target - heading; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2;
        heading += d * (1 - Math.exp(-dt * 30));
      }
      writeTo(routeAt(c).len, prev, t);
    } else if (t < T_WRITE) {
      const p = flightPose(t);
      if (p) heading = p.ang;
    } else if (emitLen < ROUTE.nodes[ROUTE.nodes.length - 1].len) writeTo(ROUTE.nodes[ROUTE.nodes.length - 1].len, prev, t);
    simulate(dt);
  }

  function simulate(dt: number) {
    // launch burst on the pad
    if (t > 0.15 && t < 1.2) {
      const rate = 260 * smooth(0.15, 0.35, t) * (1 - smooth(0.8, 1.2, t));
      const gy = groundY(padX) - 0.04 * H;
      for (let n = rate * dt; n > 0; n--) if (R() < n) {
        const side = R() < 0.5 ? -1 : 1, sz = R();
        emit({ x: padX + side * R() * 0.15 * H, y: gy - R() * 0.05 * H, vx: side * (0.4 + R() * 2.6) * H, vy: -(0.02 + R() * 0.22) * H, drag: 1.7, life: 1.5 + R() * 1.4, r0: 0.06 * H, r1: (0.16 + sz * sz * 0.5) * H, a: 0.22 + R() * 0.2, g: -0.03 * H });
      }
    }
    // flight smoke (transient; the lettering is separate) + sparks at the nozzle
    const pose = flightPose(t);
    if (pose && t > 0.2) {
      const nx = pose.x - Math.cos(pose.ang) * 0.47 * L * pose.sx, ny = pose.y - Math.sin(pose.ang) * 0.47 * L * pose.sx;
      const from = lastNozzle ?? [nx, ny];
      const writing = t >= T_WRITE && t < T_EXIT;
      const smokeRate = writing ? 0 : t < T_LIFT ? 25 : 120;
      const bx = -Math.cos(pose.ang), by = -Math.sin(pose.ang);
      for (let n = smokeRate * dt; n > 0; n--) if (R() < n) {
        const f = R();
        emit({ x: lerp(from[0], nx, f), y: lerp(from[1], ny, f), vx: bx * (0.3 + R() * 0.5) * H + (R() - 0.5) * 0.3 * H, vy: by * (0.3 + R() * 0.5) * H + (R() - 0.5) * 0.3 * H,
          drag: 2.2, life: 0.9 + R() * 0.8, r0: 0.04 * H, r1: (0.16 + R() * 0.16) * H, a: 0.3, g: -0.04 * H });
      }
      const sparkRate = t < T_LIFT ? 50 : writing ? 70 : 140;
      for (let n = sparkRate * dt; n > 0; n--) if (R() < n) {
        const f = R(), sp = (0.8 + R() * 1.8) * H;
        emit({ x: lerp(from[0], nx, f), y: lerp(from[1], ny, f), vx: bx * sp + (R() - 0.5) * 1.0 * H, vy: by * sp + (R() - 0.5) * 1.0 * H,
          kind: 1, drag: 3, life: 0.15 + R() * 0.3, r0: (0.025 + R() * 0.025) * H, r1: 0, a: 0.9, g: 1.0 * H });
      }
      lastNozzle = [nx, ny];
    } else lastNozzle = null;
    for (const p of parts) {
      const k = Math.exp(-p.drag * dt);
      p.vx *= k; p.vy *= k; p.vy += p.g * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.age += dt;
    }
    parts = parts.filter((p) => p.age < p.life);
    for (const p of puffs) {
      // a gentle shared breeze with slow swirls, so the lettering drifts as one cloud instead of scattering
      const wx = 0.018 + 0.012 * Math.sin(p.y * 4.1 + t * 0.7), wy = -0.008 + 0.01 * Math.cos(p.x * 2.7 + t * 0.6);
      p.x += (p.vx + wx) * dt; p.y += (p.vy + wy) * dt;
    }
  }

  // ── smoke lettering ──
  function drawPuffs(alpha: number) {
    if (!puffs.length) return;
    ctx.save();
    // pass 1: soft cool shadow underneath for volume
    ctx.globalCompositeOperation = 'source-over';
    for (let i = 0; i < puffs.length; i++) {
      const p = puffs[i], age = Math.max(0, t - p.born);
      const r = (p.r0 + (p.r1 - p.r0) * (1 - Math.exp(-age * p.grow))) * H;
      const thin = 1 - 0.3 * smooth(0, 5, age);
      ctx.globalAlpha = 0.28 * p.a * thin * alpha * Math.min(1, age / 0.12 + 0.3);
      const s = puffCool[i % PUFF_N];
      ctx.drawImage(s, sx_(p.x) - r * 1.1 + r * 0.12, sy_(p.y) - r * 1.1 + r * 0.18, r * 2.2, r * 2.2);
    }
    // pass 2: the lit puff, warm while near the flame, cooling to grey-white
    for (let i = 0; i < puffs.length; i++) {
      const p = puffs[i], age = Math.max(0, t - p.born);
      const r = (p.r0 + (p.r1 - p.r0) * (1 - Math.exp(-age * p.grow))) * H;
      const thin = 1 - 0.3 * smooth(0, 5, age);
      const a = p.a * thin * alpha * Math.min(1, age / 0.08 + 0.35);
      const warm = Math.exp(-age * 2.6);
      const x = sx_(p.x) - r, y = sy_(p.y) - r;
      if (warm < 0.98) { ctx.globalAlpha = a * (1 - warm); ctx.drawImage(puffCool[i % PUFF_N], x, y, r * 2, r * 2); }
      if (warm > 0.02) { ctx.globalAlpha = a * warm; ctx.drawImage(puffWarm[i % PUFF_N], x, y, r * 2, r * 2); }
    }
    ctx.restore();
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
    const s = H;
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

  // ── alien pilot ──
  function drawAlien(x: number, y: number, a: number, o: { stretch: number; blink: number; arm: number; armShow: number; wob: number; dazed: number; tilt: number }) {
    ctx.save();
    ctx.translate(x, y); ctx.rotate(o.tilt); ctx.scale(1 / Math.sqrt(o.stretch), o.stretch);
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    // waving arm (behind head)
    if (o.armShow > 0) {
      const ang = lerp(2.7, o.arm, o.armShow);
      const shx = 0.27 * a, shy = 0.1 * a, len = 0.62 * a;
      const ex = shx + Math.sin(ang) * len * 0.55 + 0.06 * a, ey = shy - Math.cos(ang) * len * 0.5 + 0.02 * a;
      const hx = shx + Math.sin(ang) * len, hy = shy - Math.cos(ang) * len;
      ctx.strokeStyle = '#0d2a14'; ctx.lineWidth = 0.13 * a;
      ctx.beginPath(); ctx.moveTo(shx, shy); ctx.quadraticCurveTo(ex, ey, hx, hy); ctx.stroke();
      ctx.strokeStyle = '#6fd653'; ctx.lineWidth = 0.075 * a; ctx.stroke();
      ctx.save(); ctx.translate(hx, hy); ctx.rotate(ang);
      ctx.fillStyle = '#7be35a'; ctx.strokeStyle = '#0d2a14'; ctx.lineWidth = 0.03 * a;
      for (const fa of [-0.6, 0, 0.6]) { ctx.beginPath(); ctx.ellipse(Math.sin(fa) * 0.1 * a, -Math.cos(fa) * 0.1 * a, 0.038 * a, 0.075 * a, fa, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); }
      ctx.beginPath(); ctx.arc(0, 0, 0.085 * a, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.restore();
    }
    // antennae
    for (const s of [-1, 1]) {
      const bx = s * 0.13 * a, by = -0.86 * a, tx = s * 0.3 * a + o.wob * a * (s > 0 ? 1 : 0.7), ty = -1.22 * a;
      ctx.strokeStyle = '#0d2a14'; ctx.lineWidth = 0.05 * a; ctx.beginPath(); ctx.moveTo(bx, by); ctx.quadraticCurveTo(s * 0.12 * a, -1.1 * a, tx, ty); ctx.stroke();
      ctx.strokeStyle = '#6fd653'; ctx.lineWidth = 0.025 * a; ctx.stroke();
      ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = 0.8; const gs = 0.32 * a; ctx.drawImage(sprGreen, tx - gs / 2, ty - gs / 2, gs, gs); ctx.restore();
      ctx.fillStyle = '#d8ffb8'; ctx.strokeStyle = '#0d2a14'; ctx.lineWidth = 0.025 * a; ctx.beginPath(); ctx.arc(tx, ty, 0.055 * a, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }
    // head
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.bezierCurveTo(-0.24 * a, 0, -0.44 * a, -0.42 * a, -0.42 * a, -0.68 * a);
    ctx.bezierCurveTo(-0.4 * a, -1.0 * a, 0.4 * a, -1.0 * a, 0.42 * a, -0.68 * a);
    ctx.bezierCurveTo(0.44 * a, -0.42 * a, 0.24 * a, 0, 0, 0);
    ctx.closePath();
    const hg = ctx.createRadialGradient(-0.14 * a, -0.72 * a, 0.02 * a, 0, -0.5 * a, 0.75 * a);
    hg.addColorStop(0, '#dcffaa'); hg.addColorStop(0.45, '#7be35a'); hg.addColorStop(1, '#2c8f3a');
    ctx.fillStyle = hg; ctx.fill(); ctx.strokeStyle = '#0d2a14'; ctx.lineWidth = 0.04 * a; ctx.stroke();
    // eyes
    for (const s of [-1, 1]) {
      ctx.save(); ctx.translate(s * 0.175 * a, -0.5 * a); ctx.rotate(-s * 0.42);
      ctx.scale(1, Math.max(0.08, 1 - o.blink));
      ctx.fillStyle = '#0a0d14'; ctx.beginPath(); ctx.ellipse(0, 0, 0.14 * a, 0.08 * a, 0, 0, Math.PI * 2); ctx.fill();
      if (o.blink < 0.5) {
        if (o.dazed > 0.3) { ctx.strokeStyle = 'rgba(255,255,255,.85)'; ctx.lineWidth = 0.018 * a; ctx.beginPath(); ctx.arc(0, 0, 0.045 * a, 0, Math.PI * 1.6); ctx.stroke(); }
        else { ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(-0.045 * a, -0.025 * a, 0.026 * a, 0, Math.PI * 2); ctx.fill(); ctx.fillStyle = 'rgba(255,255,255,.5)'; ctx.beginPath(); ctx.arc(0.04 * a, 0.02 * a, 0.012 * a, 0, Math.PI * 2); ctx.fill(); }
      }
      ctx.restore();
    }
    // mouth
    ctx.strokeStyle = '#0d2a14'; ctx.lineWidth = 0.03 * a;
    ctx.beginPath();
    if (o.dazed > 0.3) ctx.ellipse(0, -0.24 * a, 0.03 * a, 0.04 * a, 0, 0, Math.PI * 2);
    else ctx.arc(0, -0.27 * a, 0.08 * a, 0.25 * Math.PI, 0.75 * Math.PI);
    ctx.stroke();
    ctx.restore();
    // dazed stars
    if (o.dazed > 0) {
      ctx.save(); ctx.translate(x, y);
      for (let i = 0; i < 3; i++) {
        const ang = t * 6.5 + (i * Math.PI * 2) / 3, sx = Math.cos(ang) * 0.42 * a, sy = -1.08 * a + Math.sin(ang) * 0.1 * a, r = 0.06 * a * (0.8 + 0.3 * Math.sin(ang));
        ctx.globalAlpha = o.dazed * (Math.sin(ang) > -0.2 ? 1 : 0.55);
        ctx.fillStyle = '#ffe27a'; ctx.beginPath();
        for (let k = 0; k < 8; k++) { const rr = k % 2 ? r * 0.4 : r, aa = (k * Math.PI) / 4; ctx.lineTo(sx + Math.cos(aa) * rr, sy + Math.sin(aa) * rr); }
        ctx.closePath(); ctx.fill();
      }
      ctx.restore();
    }
  }
  function alienState(tt: number) {
    const a = 0.34 * H;
    const x = cx + (ROUTE.bigW / 2 + 0.2) * H;
    const ground = groundY(x);
    const rest = ground + 0.06 * a;
    const tp = tt - 7.3;
    if (tp < 0 || tt > 8.4) return null;
    const A = 1.35 * a, k = 7, w0 = 13;
    let off = A * Math.exp(-k * tp) * Math.cos(w0 * tp);
    let vel = A * Math.exp(-k * tp) * (-k * Math.cos(w0 * tp) - w0 * Math.sin(w0 * tp));
    const duck = smooth(8.05, 8.32, tt);
    off += duck * 1.5 * a; if (duck > 0 && duck < 1) vel = 6 * a;
    const stretch = clamp(1 - vel / (a * 30), 0.82, 1.25);
    const waveT = tt - 7.5;
    const arm = 0.55 + 0.45 * Math.sin(waveT * Math.PI * 2 * 2.6);
    const armShow = smooth(7.4, 7.55, tt) * (1 - smooth(7.95, 8.1, tt));
    const bl = tt > 7.78 && tt < 7.9 ? Math.sin(((tt - 7.78) / 0.12) * Math.PI) : 0;
    const wob = 0.12 * Math.exp(-4 * tp) * Math.sin(18 * tp) + 0.025 * Math.sin(waveT * Math.PI * 2 * 2.6 - 0.8) * armShow;
    const tilt = 0.06 * Math.sin(tt * 4) * armShow;
    return { a, x, y: rest + off, ground, o: { stretch, blink: bl, arm, armShow, wob, dazed: 0, tilt } };
  }

  // ── frame ──
  function drawParticles() {
    ctx.save();
    for (const p of parts) {
      const u = p.age / p.life;
      const r = p.r0 + (p.r1 - p.r0) * Math.pow(u, 0.6);
      if (r <= 0.2) continue;
      if (p.kind === 1) { ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = p.a * (1 - u); ctx.drawImage(sprSpark, p.x - r, p.y - r, r * 2, r * 2); }
      else { ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = p.a * Math.pow(1 - u, 1.3) * Math.min(1, p.age / 0.08); ctx.drawImage(sprSmoke, p.x - r, p.y - r, r * 2, r * 2); }
    }
    ctx.restore();
  }

  function draw() {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
    ctx.drawImage(sky!, 0, 0, w, h);
    const shake = reduced ? 0 : 0.012 * H * smooth(0.15, T_LIFT, t) * (1 - smooth(T_LIFT, 0.9, t));
    ctx.save();
    if (shake > 0.1) ctx.translate(Math.sin(t * 97) * shake, Math.cos(t * 83) * shake);
    // stars: slow parallax drift + twinkle
    stars.forEach((layer, li) => {
      const drift = reduced ? 0 : t * (0.004 + li * 0.006) * w;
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
    drawPad(reduced ? 0 : t);
    if (reduced) drawRocket(padX, groundY(padX) - 0.07 * H - L / 2, -Math.PI / 2, 1, 1, 0, 0);
    // alien peeking over the horizon (clipped by the ground)
    const al = reduced ? null : alienState(t);
    if (al) {
      ctx.save(); ctx.beginPath(); ctx.rect(0, 0, w, al.ground); ctx.clip();
      drawAlien(al.x, al.y, al.a, al.o);
      ctx.restore();
    }
    drawParticles();
    drawPuffs(reduced ? smooth(0.3, 1.5, t) : 1);
    if (!reduced) {
      const pose = flightPose(t);
      if (pose) {
        const flame = t < 0.15 ? 0 : t < T_LIFT ? 0.15 + 0.5 * smooth(0.15, T_LIFT, t) : 1 + (t > T_EXIT ? 0.7 : 0) + 0.25 * Math.exp(-(t - T_LIFT) * 4);
        const jx = t > 0.15 && t < T_LIFT ? Math.sin(t * 131) * 0.006 * H : 0;
        drawRocket(pose.x + jx, pose.y, pose.ang, pose.sx, pose.sy, flame, t);
      }
    }
    ctx.restore();
    ctx.drawImage(vignette!, 0, 0, w, h);
    const fadeIn = reduced ? smooth(0, 0.6, t) : smooth(0, 0.4, t);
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
  layout();
  if (reduced) { writeTo(ROUTE.nodes[ROUTE.nodes.length - 1].len, -10, -10); for (const p of puffs) { p.vx = 0; p.vy = 0; } }

  if (capture) {
    (window as any).__ardzaIntro = {
      step(dt: number) { if (finished) return true; advance(dt); draw(); if (t >= endT) finish(false); return finished; },
      get t() { return t; }, get done() { return finished; },
    };
    draw();
    return done;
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
  return done;
}
