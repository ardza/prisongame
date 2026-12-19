// Greywater — inventory / item icons. Procedural vector art on a 128×128 canvas, in the house style of the
// props and cast: clean shapes, a soft top-left light, dark outlines, muted grounded colours, one soft drop
// shadow under the whole silhouette. `itemIcon(id)` and `cashIcon()` return cached dataURLs.
import { ITEMS } from '../data/items';

const S = 128;
const TAU = Math.PI * 2;
const INK = '#15171a';
const cache: Record<string, string> = {};

// ───────── colour helpers ─────────
const rgb = (c: string): number[] => {
  let h = c.replace('#', '');
  if (h.length === 3) h = h.split('').map((x) => x + x).join('');
  const n = parseInt(h, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
const mix = (a: string, b: string, t: number) => {
  const A = rgb(a), B = rgb(b);
  return '#' + A.map((v, i) => Math.round(v + (B[i] - v) * t).toString(16).padStart(2, '0')).join('');
};
const lt = (c: string, t: number) => mix(c, '#ffffff', t);
const dk = (c: string, t: number) => mix(c, '#000000', t);
const inkOf = (c: string) => mix(c, INK, 0.74);

// ───────── drawing kit (operates on the current layer `g`) ─────────
let g!: CanvasRenderingContext2D;
let rot = 0; // accumulated rotation, so gradients keep the light top-left whatever the local frame

function grad(col: string, a: number, b: number) {
  const c = Math.cos(-rot), s = Math.sin(-rot);
  const p = (x: number, y: number) => [x * c - y * s, x * s + y * c];
  const [x0, y0] = p(-36, -42), [x1, y1] = p(36, 42);
  const gr = g.createLinearGradient(x0, y0, x1, y1);
  gr.addColorStop(0, lt(col, a)); gr.addColorStop(1, dk(col, b));
  return gr;
}
type Path = () => void;
interface O { lw?: number; ink?: string; flat?: boolean; a?: number; b?: number }
/** Filled shape with soft top-left gradient and a dark outline. */
function fill(path: Path, col: string, o: O = {}) {
  g.beginPath(); path();
  g.fillStyle = o.flat ? col : grad(col, o.a ?? 0.16, o.b ?? 0.22); g.fill();
  const lw = o.lw ?? 3;
  if (lw > 0) { g.lineWidth = lw; g.strokeStyle = o.ink ?? inkOf(col); g.stroke(); }
}
/** Outlined stroke (a "tube"): wire, rope, handle. */
function line(path: Path, w: number, col: string, ink: string | null = inkOf(col)) {
  if (ink) { g.beginPath(); path(); g.lineWidth = w + 3.4; g.strokeStyle = ink; g.stroke(); }
  g.beginPath(); path(); g.lineWidth = w; g.strokeStyle = col; g.stroke();
}
/** Thin un-outlined stroke: highlight, crease, print. */
function hi(path: Path, w = 2, a = 0.55, col = '#ffffff') {
  g.beginPath(); path(); g.lineWidth = w; g.strokeStyle = col; g.globalAlpha = a; g.stroke(); g.globalAlpha = 1;
}
function flat(path: Path, col: string, a = 1) { g.beginPath(); path(); g.fillStyle = col; g.globalAlpha = a; g.fill(); g.globalAlpha = 1; }
const rr = (x: number, y: number, w: number, h: number, r: number | number[] = 0): Path => () => g.roundRect(x, y, w, h, r);
const poly = (...p: number[]): Path => () => { g.moveTo(p[0], p[1]); for (let i = 2; i < p.length; i += 2) g.lineTo(p[i], p[i + 1]); g.closePath(); };
const pl = (...p: number[]): Path => () => { g.moveTo(p[0], p[1]); for (let i = 2; i < p.length; i += 2) g.lineTo(p[i], p[i + 1]); };
const circ = (x: number, y: number, r: number): Path => () => { g.moveTo(x + r, y); g.arc(x, y, r, 0, TAU); };
const ell = (x: number, y: number, rx: number, ry: number, a = 0): Path => () => { g.ellipse(x, y, rx, ry, a, 0, TAU); };
function R(a: number, fn: () => void, dx = 0, dy = 0) {
  g.save(); g.translate(dx, dy); g.rotate(a); const pr = rot; rot += a; fn(); rot = pr; g.restore();
}
function clip(path: Path, fn: () => void) { g.save(); g.beginPath(); path(); g.clip(); fn(); g.restore(); }
function cut(path: Path) { g.save(); g.globalCompositeOperation = 'destination-out'; g.beginPath(); path(); g.fill(); g.restore(); }
function glint(x: number, y: number, s: number) {
  g.save(); g.translate(x, y); g.fillStyle = '#ffffff'; g.globalAlpha = 0.95;
  g.beginPath(); g.moveTo(0, -s); g.quadraticCurveTo(0, 0, s, 0); g.quadraticCurveTo(0, 0, 0, s); g.quadraticCurveTo(0, 0, -s, 0); g.quadraticCurveTo(0, 0, 0, -s); g.fill();
  g.restore();
}
const bez = (p: number[], t: number) => {
  const u = 1 - t;
  return [0, 1].map((k) => u * u * u * p[k] + 3 * u * u * t * p[2 + k] + 3 * u * t * t * p[4 + k] + t * t * t * p[6 + k]);
};
/** Tape wrap bands across a horizontal grip [x0..x1] of half-height h. */
function wraps(x0: number, x1: number, h: number, col: string) {
  clip(rr(x0, -h, x1 - x0, h * 2, 4), () => {
    for (let x = x0 - 4; x < x1; x += 7) { hi(pl(x, -h, x + 6, h), 2, 0.45, dk(col, 0.45)); hi(pl(x + 2, -h, x + 8, h), 1.2, 0.35); }
  });
}

// ───────── icons ─────────
const STEEL = '#a9b2b8';
const D: Record<string, () => void> = {
  spoon: () => R(-Math.PI / 4, () => {
    const c = '#c9d2da';
    fill(() => { g.moveTo(-50, -4); g.quadraticCurveTo(-20, -5, 6, -3); g.lineTo(6, 3); g.quadraticCurveTo(-20, 5, -50, 5); g.quadraticCurveTo(-55, 0, -50, -4); }, c);
    fill(ell(24, 0, 22, 15), c);
    fill(ell(25, 1, 15, 9.5), dk(c, 0.1), { lw: 1.6, ink: dk(c, 0.38), a: -0.1, b: -0.1 });
    hi(pl(-46, -1.4, 0, -1.2), 1.8, 0.75);
    hi(() => g.ellipse(20, -2, 10, 5, 0, Math.PI * 1.05, Math.PI * 1.7), 2.5, 0.85);
    glint(32, 4, 4);
  }),

  toothbrush: () => R(-Math.PI / 4, () => {
    const c = '#5bb5e0';
    fill(() => { g.moveTo(-50, -5); g.lineTo(10, -4); g.quadraticCurveTo(18, -2, 24, -4); g.lineTo(48, -4); g.quadraticCurveTo(53, 0, 48, 5); g.lineTo(24, 5); g.quadraticCurveTo(18, 3, 10, 5); g.lineTo(-50, 6); g.quadraticCurveTo(-56, 0, -50, -5); }, c);
    fill(rr(23, -18, 26, 14, 2), '#eef1f2');
    for (let i = 0; i < 6; i++) hi(pl(27 + i * 4, -16, 27 + i * 4, -5), 1.3, 0.5, '#7d9aa8');
    hi(pl(-46, -2, 8, -1.5), 1.8, 0.6);
    flat(ell(-40, 0.5, 4.5, 2.2), dk(c, 0.45));
  }),

  soap: () => {
    const c = '#f1e6c6';
    fill(rr(-42, -26, 84, 54, 17), c, { b: 0.18 });
    fill(rr(-33, -19, 66, 38, 12), lt(c, 0.28), { lw: 0, a: 0.2, b: 0.05 });
    hi(() => g.ellipse(0, 0, 18, 9, 0, 0, TAU), 2, 0.35, dk(c, 0.35));
    hi(() => g.ellipse(0, 0, 18, 9, 0, Math.PI * 1.1, Math.PI * 1.6), 2, 0.9);
    for (const [x, y, r] of [[32, -32, 6], [42, -22, 3.5], [-38, -32, 4], [24, -40, 3]]) { hi(circ(x, y, r), 1.6, 0.8, '#dfeef4'); glint(x - r * 0.35, y - r * 0.35, 1.6); }
  },

  impression: () => {
    const c = '#f1e6c6';
    fill(rr(-48, -30, 96, 62, 17), c, { b: 0.18 });
    fill(rr(-39, -22, 78, 46, 12), lt(c, 0.25), { lw: 0, a: 0.15, b: 0.05 });
    const key = () => {
      g.moveTo(-12, -4.5); g.lineTo(30, -4.5); g.lineTo(30, 4.5); g.lineTo(26, 4.5); g.lineTo(26, 12); g.lineTo(21, 12); g.lineTo(21, 4.5);
      g.lineTo(16, 4.5); g.lineTo(16, 9); g.lineTo(11, 9); g.lineTo(11, 4.5); g.lineTo(-12, 4.5); g.closePath();
      g.moveTo(-9, 1); g.arc(-21, 1, 12, 0, TAU);
    };
    g.save(); g.translate(-1.6, -1.6); flat(key, dk(c, 0.42)); g.restore();
    g.save(); g.translate(0.8, 0.8); flat(key, dk(c, 0.18)); g.restore();
    fill(circ(-20.5, 1.5, 4.5), lt(c, 0.2), { lw: 1.5, ink: dk(c, 0.35) });
    hi(pl(-8, 6, 30, 6), 1.4, 0.7);
  },

  comb: () => R(-0.38, () => {
    const c = '#4a4a55';
    fill(() => {
      g.moveTo(-48, -18); g.lineTo(48, -18); g.lineTo(48, -6);
      for (let i = 15; i >= 0; i--) { const x = -46 + i * 6; if (i === 4 || i === 11) continue; g.lineTo(x + 3.6, -6); g.lineTo(x + 3.6, 16); g.lineTo(x, 16); g.lineTo(x, -6); }
      g.lineTo(-48, -6); g.closePath();
    }, c, { lw: 2.4 });
    hi(pl(-44, -15, 44, -15), 2, 0.45);
  }),

  tape: () => {
    const c = '#9aa2a8';
    fill(poly(26, 16, 48, 40, 45, 43, 42, 39, 38, 44, 34, 40, 15, 25), dk(c, 0.08));
    fill(circ(-2, -4, 41), c);
    for (const r of [34, 28, 23]) hi(circ(-2, -4, r), 1, 0.3, dk(c, 0.4));
    fill(circ(-2, -4, 19), '#c8a46a', { lw: 2 });
    cut(circ(-2, -4, 14));
    hi(circ(-2, -4, 14), 2.4, 1, inkOf('#c8a46a'));
    hi(() => g.arc(-2, -4, 37, Math.PI * 1.05, Math.PI * 1.45), 3, 0.55);
  },

  scrap: () => {
    const c = '#8d969c';
    fill(poly(10, -36, 28, -30, 46, -12, 38, 0, 46, 14, 30, 30, 12, 38, 2, 4), dk(c, 0.22));
    fill(poly(-46, -6, -34, -34, -18, -30, -6, -44, 10, -36, 2, 4, -14, 10, -28, 34, -44, 26, -38, 8), c);
    hi(pl(10, -34, 3, 2), 2, 0.6);
    for (const [x, y] of [[-30, -14], [-14, -22], [-26, 14], [24, 8]]) { fill(circ(x, y, 4.5), '#1d2023', { lw: 1.5, ink: '#0d0e10', flat: true }); hi(() => g.arc(x, y, 5.5, 0.2, 1.8), 1.5, 0.7); }
    hi(pl(-38, 0, -20, -6), 1.2, 0.5); hi(pl(-20, 20, -6, 0), 1.2, 0.4);
    flat(ell(-10, 22, 7, 4, 0.5), '#8a5a32', 0.35); flat(ell(36, 18, 5, 3, -0.3), '#8a5a32', 0.4);
  },

  shiv: () => R(-Math.PI / 4, () => {
    const c = '#b8c0c6';
    fill(() => { g.moveTo(-6, -8); g.lineTo(18, -7.5); g.lineTo(34, -4.5); g.lineTo(54, 0); g.lineTo(34, 5); g.lineTo(22, 6); g.lineTo(14, 8.5); g.lineTo(-6, 8.5); g.closePath(); }, c);
    flat(poly(2, -7, 34, -4.5, 54, 0, 30, -1, 2, -2.5), lt(c, 0.45), 0.9);
    hi(pl(6, 3, 30, 3), 1, 0.35, '#3a4044');
    const t = '#8a9096';
    fill(rr(-50, -11, 48, 22, 5), t);
    wraps(-50, -2, 11, t);
    fill(poly(-6, -12, 0, -10, -2, -6, 1, 0, -2, 6, 0, 10, -6, 12), t, { lw: 2 });
    glint(36, -3, 7);
  }),

  wire: () => {
    const c = '#d98a3d';
    line(() => { g.moveTo(-26, -12); g.quadraticCurveTo(-40, -22, -46, -42); }, 4, c);
    line(pl(-46, -42, -48, -47), 2.4, '#f3c88a', null);
    for (let i = 0; i < 6; i++) line(ell(-4 + i * 2.4, 0 + i * 1.6, 32 - i * 1.2, 22 - i * 0.6, -0.35), 3.6, i % 2 ? lt(c, 0.08) : c);
    hi(() => g.ellipse(6, 8, 19, 20, -0.35, Math.PI * 1.05, Math.PI * 1.45), 1.6, 0.6);
    line(() => { g.moveTo(24, 16); g.quadraticCurveTo(42, 24, 44, 44); }, 4, c);
    line(pl(44, 44, 45, 50), 2.4, '#f3c88a', null);
  },

  file: () => R(-Math.PI / 4, () => {
    const c = '#6f7a80';
    const blade = poly(-12, -7, 44, -5.5, 52, 0, 44, 5.5, -12, 7);
    fill(blade, c);
    clip(blade, () => { for (let x = -14; x < 54; x += 3.6) { hi(pl(x, -8, x + 5, 8), 1.1, 0.5, '#2c3236'); hi(pl(x + 1.2, -8, x + 6.2, 8), 0.8, 0.3); } });
    hi(pl(-10, -4.5, 44, -3.5), 1.5, 0.45);
    const w = '#7a4a28';
    fill(() => { g.moveTo(-50, -9); g.quadraticCurveTo(-56, 0, -50, 9); g.lineTo(-18, 9.5); g.lineTo(-18, -9.5); g.closePath(); }, w);
    hi(() => { g.moveTo(-48, -4); g.quadraticCurveTo(-34, -6, -20, -3); }, 1.2, 0.35); hi(() => { g.moveTo(-46, 4); g.quadraticCurveTo(-32, 2, -20, 5); }, 1.2, 0.25, '#2a160a');
    fill(rr(-20, -10.5, 9, 21, 2), '#b9a46a', { lw: 2.4 });
  }),

  pliers: () => R(0.32, () => {
    const red = '#b8402f';
    line(() => { g.moveTo(-4, 4); g.quadraticCurveTo(-16, 22, -24, 50); }, 11, red);
    line(() => { g.moveTo(4, 4); g.quadraticCurveTo(16, 22, 24, 50); }, 11, red);
    line(pl(-21, 38, -24, 50), 11, dk(red, 0.35), null); line(pl(21, 38, 24, 50), 11, dk(red, 0.35), null);
    hi(() => { g.moveTo(-8, 12); g.quadraticCurveTo(-16, 24, -21, 40); }, 2, 0.4); hi(() => { g.moveTo(9, 14); g.quadraticCurveTo(15, 24, 18, 36); }, 2, 0.3);
    line(pl(-3, -2, -7, 12), 8, STEEL); line(pl(3, -2, 7, 12), 8, STEEL);
    fill(poly(-9, -4, -6, -50, -1, -52, 1.5, -4), STEEL);
    fill(poly(9, -4, 6, -50, 1, -52, -1.5, -4), dk(STEEL, 0.1));
    for (let y = -44; y < -12; y += 5) hi(pl(-4, y, 4, y), 1, 0.4, '#2c3236');
    hi(pl(-6, -46, -6, -10), 1.4, 0.6);
    fill(circ(0, -2, 8.5), STEEL); fill(circ(0, -2, 3), dk(STEEL, 0.45), { lw: 0 });
    glint(-5, -36, 4);
  }),

  cutters: () => R(-0.28, () => {
    const yel = '#d9a02a', blk = '#2b2d31';
    line(() => { g.moveTo(-6, 6); g.quadraticCurveTo(-26, 24, -34, 50); }, 13, yel);
    line(() => { g.moveTo(6, 6); g.quadraticCurveTo(26, 24, 34, 50); }, 13, yel);
    line(pl(-30, 36, -34, 50), 13, blk, null); line(pl(30, 36, 34, 50), 13, blk, null);
    hi(() => { g.moveTo(-10, 14); g.quadraticCurveTo(-22, 24, -27, 34); }, 2.2, 0.45); hi(() => { g.moveTo(11, 14); g.quadraticCurveTo(20, 22, 24, 30); }, 2, 0.3);
    const s = '#9aa4aa';
    fill(() => { g.moveTo(0, -36); g.quadraticCurveTo(-24, -26, -16, 2); g.lineTo(0, 4); g.closePath(); }, s);
    fill(() => { g.moveTo(0, -36); g.quadraticCurveTo(24, -26, 16, 2); g.lineTo(0, 4); g.closePath(); }, dk(s, 0.12));
    hi(() => { g.moveTo(-2, -30); g.quadraticCurveTo(-8, -18, -4, -4); }, 2.2, 0.7);
    hi(pl(0, -34, 0, -4), 1.6, 0.8, '#1b1e21');
    fill(circ(0, -2, 10), s); hi(pl(-5, -6, 5, 2), 2.2, 0.8, '#2c3236');
    glint(-8, -22, 4);
  }),

  bedsheet: () => {
    const c = '#d5d9dc';
    fill(rr(-46, 8, 92, 28, 8), dk(c, 0.1));
    fill(rr(-46, -12, 92, 26, 8), c);
    fill(rr(-42, -32, 84, 24, 8), lt(c, 0.06));
    for (const y of [-20, 0]) hi(pl(-38, y, 38, y + 0.5), 4, 0.25, '#7f8b95');
    hi(pl(-36, -28, 30, -28), 1.6, 0.8); hi(pl(-40, -8, 36, -8), 1.4, 0.6);
    hi(() => { g.moveTo(-10, 22); g.quadraticCurveTo(0, 26, 16, 21); }, 1.4, 0.4, '#5f6b74');
  },

  rope: () => {
    const c = '#d5d9dc';
    const P = [-38, -46, 16, -40, -44, 2, 2, 6];
    const Q = [2, 6, 44, 10, -8, 42, 38, 48];
    const path = () => { g.moveTo(P[0], P[1]); g.bezierCurveTo(P[2], P[3], P[4], P[5], P[6], P[7]); g.bezierCurveTo(Q[2], Q[3], Q[4], Q[5], Q[6], Q[7]); };
    line(path, 15, c);
    g.setLineDash([2.5, 5.5]); hi(path, 13, 0.45, '#7f8b95'); g.setLineDash([]); g.setLineDash([2, 6]); g.lineDashOffset = -3; hi(path, 9, 0.5, '#ffffff'); g.setLineDash([]); g.lineDashOffset = 0;
    hi(path, 2, 0.5);
    for (const [pts, t] of [[P, 0.4], [Q, 0.0], [Q, 0.62]] as [number[], number][]) {
      const [x, y] = bez(pts, t);
      fill(poly(x + 4, y + 6, x + 14, y + 20, x + 8, y + 22, x + 1, y + 9), dk(c, 0.1), { lw: 2.2 });
      fill(ell(x, y, 13, 10.5, 0.6), lt(c, 0.04), { lw: 2.8 });
      hi(() => { g.moveTo(x - 8, y - 2); g.quadraticCurveTo(x, y + 6, x + 8, y - 1); }, 1.4, 0.55, '#6f7b85');
      hi(() => g.ellipse(x - 2, y - 3, 5, 2.5, 0.6, Math.PI, TAU), 1.6, 0.8);
    }
    for (let i = -2; i <= 2; i++) hi(pl(-38, -46, -46 + i * 3, -52 - Math.abs(i)), 1.6, 0.8, '#aab3b9');
  },

  grapple: () => {
    const rope = '#c8b07a', s = '#8d969c';
    const rp = () => { g.moveTo(14, -44); g.bezierCurveTo(-20, -60, -54, -24, -32, -2); g.bezierCurveTo(-16, 14, -48, 30, -30, 48); };
    line(rp, 6, rope);
    g.setLineDash([2.5, 4]); hi(rp, 5, 0.5, dk(rope, 0.45)); g.setLineDash([]);
    line(circ(14, -44, 7), 4, s);
    line(pl(14, -37, 14, 8), 8, s);
    hi(pl(12, -34, 12, 4), 1.8, 0.55);
    const tine = (path: Path, tip: number[]) => { line(path, 7, s); fill(poly(...tip), lt(s, 0.1), { lw: 2.2 }); };
    tine(() => { g.moveTo(14, 8); g.quadraticCurveTo(-10, 16, -14, -10); }, [-18, -8, -14, -22, -9, -8]);
    tine(() => { g.moveTo(14, 8); g.quadraticCurveTo(38, 16, 42, -10); }, [37, -8, 42, -22, 46, -8]);
    tine(() => { g.moveTo(14, 8); g.quadraticCurveTo(14, 30, 30, 30); }, [28, 25, 40, 30, 28, 35]);
    fill(circ(14, 8, 7), s);
    glint(40, -14, 3.5);
  },

  cardboard: () => {
    const c = '#b98b52';
    fill(poly(-46, -14, -28, -34, 44, -36, 46, 32, -42, 36), c);
    fill(poly(-46, -14, -28, -34, -30, -12), lt(c, 0.2), { lw: 2.4 });
    clip(poly(-46, -14, -28, -34, 44, -36, 46, 32, -42, 36), () => {
      g.beginPath(); for (let x = -44; x < 46; x += 6) { g.moveTo(x, 36); g.quadraticCurveTo(x + 1.5, 31, x + 3, 36); g.quadraticCurveTo(x + 4.5, 41, x + 6, 36); }
      g.lineWidth = 1.4; g.strokeStyle = dk(c, 0.35); g.stroke();
    });
    flat(rr(18, -38, 14, 76), '#e2cf9a', 0.45);
    for (const x of [-12, 4]) { hi(pl(x, 18, x, -2), 2.4, 0.55, '#5a3a1a'); hi(pl(x - 5, 3, x, -3, x + 5, 3), 2.4, 0.55, '#5a3a1a'); }
    hi(rr(-34, -20, 14, 12), 1.6, 0.4, '#5a3a1a');
  },

  paint: () => {
    const tin = '#b0b7bc', c = '#7b8187';
    hi(() => g.ellipse(0, -22, 38, 30, 0, Math.PI * 1.02, Math.PI * 1.98), 2.6, 1, '#3c4246');
    fill(rr(-32, -24, 64, 66, [2, 2, 8, 8]), tin);
    fill(rr(-32, -8, 64, 32), c, { lw: 2 });
    fill(rr(-22, -2, 30, 8, 2), '#e8e4da', { lw: 0, flat: true });
    hi(pl(-22, 14, 14, 14), 2, 0.4, '#e8e4da');
    fill(ell(0, -24, 32, 9), lt(tin, 0.1));
    fill(ell(0, -24, 25, 6.5), c, { lw: 1.6 });
    fill(() => { g.moveTo(16, -18); g.lineTo(23, -18); g.lineTo(23, 2); g.arc(19.5, 2, 3.5, 0, Math.PI); g.closePath(); }, c, { lw: 1.6 });
    hi(pl(-27, -16, -27, 36), 3, 0.45);
  },

  panel: () => {
    const c = '#7b8187';
    fill(poly(46, 12, 46, 44, 14, 44), '#1c1814', { flat: true, lw: 2 });
    fill(poly(-46, -42, 46, -42, 46, 12, 14, 44, -46, 44), c);
    for (let i = 0; i < 40; i++) { const x = -42 + ((i * 37) % 84), y = -38 + ((i * 53) % 78); if (x - 14 > 30 - y) continue; flat(circ(x, y, 1.1 + (i % 3) * 0.5), i % 2 ? dk(c, 0.3) : lt(c, 0.25), 0.7); }
    hi(pl(-46, 0, 30, 0), 1.6, 0.5, '#3e4448'); hi(pl(0, -42, 0, 44), 1.6, 0.5, '#3e4448');
    hi(pl(-44, -40, 44, -40), 1.6, 0.4);
    fill(poly(46, 12, 14, 44, 26, 56, 58, 24), '#b98b52');
    hi(pl(20, 46, 52, 18), 1.4, 0.5);
  },

  book: () => {
    const c = '#3d6ea8';
    fill(rr(-28, -40, 64, 86, 4), '#e8e2cf');
    for (let y = 38; y < 46; y += 2.5) hi(pl(-24, y, 32, y), 0.8, 0.5, '#9a9078');
    fill(rr(-36, -46, 64, 86, [3, 6, 6, 3]), c);
    fill(rr(-36, -46, 13, 86, [3, 0, 0, 3]), dk(c, 0.28), { lw: 2 });
    fill(rr(-14, -32, 32, 5, 1), '#d4af37', { lw: 0, flat: true });
    fill(rr(-10, -23, 24, 3, 1), '#d4af37', { lw: 0, flat: true });
    hi(rr(-18, -38, 40, 24, 2), 1.2, 0.35, '#d4af37');
    fill(rr(-34, 14, 9, 16, 1), '#f1ede2', { lw: 1.2 });
    hi(pl(-33, 19, -27, 19), 1, 0.6, '#555'); hi(pl(-33, 23, -27, 23), 1, 0.6, '#555');
    hi(pl(-20, -42, 22, -42), 1.6, 0.4);
  },

  magazine: () => {
    const c = '#c2457a';
    const cover = () => { g.moveTo(-36, -46); g.lineTo(34, -46); g.lineTo(34, 30); g.lineTo(20, 44); g.lineTo(-36, 44); g.closePath(); };
    fill(cover, c, { a: 0.1 });
    clip(cover, () => {
      flat(ell(26, -14, 26, 40, 0.2), lt(c, 0.25), 0.5);
      const m = dk(c, 0.5);
      flat(() => { g.ellipse(8, -4, 13, 15, 0, 0, TAU); g.moveTo(-6, 0); g.quadraticCurveTo(-14, 30, -18, 44); g.lineTo(-4, 44); g.closePath(); }, dk(c, 0.62));
      flat(() => { g.ellipse(8, -6, 10, 12, 0, 0, TAU); g.moveTo(3, 4); g.lineTo(2, 14); g.quadraticCurveTo(-18, 16, -22, 44); g.lineTo(34, 44); g.quadraticCurveTo(30, 16, 14, 14); g.lineTo(13, 4); g.closePath(); }, m);
      flat(rr(-36, -46, 72, 2, 0), '#fff', 0.3);
      g.save(); g.globalAlpha = 0.22; g.fillStyle = '#ffffff'; g.beginPath(); g.moveTo(-40, -10); g.lineTo(-10, -50); g.lineTo(4, -50); g.lineTo(-40, 8); g.fill(); g.restore();
    });
    fill(rr(-31, -42, 60, 13, 2), '#f4efe6', { lw: 0, flat: true });
    for (let i = 0; i < 5; i++) flat(rr(-27 + i * 11, -39, 8, 7, 1), dk(c, 0.3));
    for (let i = 0; i < 3; i++) flat(rr(-31, -20 + i * 7, 14 - i * 3, 3, 1), '#f4efe6', 0.85);
    flat(rr(-31, 28, 22, 4, 1), '#f2d04a', 0.9);
    fill(poly(34, 30, 20, 44, 22, 32), lt(c, 0.5), { lw: 2 });
  },

  cigs: () => R(-0.12, () => {
    const white = '#efece4', red = '#b0312a';
    const cig = (x: number, top: number) => {
      fill(rr(x - 6, top, 12, 44, 2), '#f6f3ec', { lw: 2.4 });
      fill(rr(x - 6, top, 12, 10, [2, 2, 0, 0]), '#d49a52', { lw: 2.4 });
      for (let i = 0; i < 3; i++) flat(circ(x - 2 + (i % 2) * 4, top + 3 + i * 2.4, 0.9), '#8a5a2a', 0.7);
      hi(pl(x - 6, top + 10, x + 6, top + 10), 1.4, 0.8, '#c9b27a');
      hi(pl(x - 3, top + 12, x - 3, top + 30), 1.4, 0.8);
    };
    cig(-9, -62); cig(6, -52);
    const pack = () => { g.moveTo(-29, -30); g.quadraticCurveTo(0, -35, 29, -30); g.quadraticCurveTo(32, 6, 30, 44); g.quadraticCurveTo(0, 48, -30, 44); g.quadraticCurveTo(-32, 6, -29, -30); g.closePath(); };
    fill(pack, white, { a: 0.1, b: 0.16 });
    clip(pack, () => {
      fill(poly(-34, -36, 34, -36, 34, -4, 0, 8, -34, -4), red, { lw: 0, a: 0.15, b: 0.15 });
      hi(pl(-34, -2, 0, 10, 34, -2), 2, 0.9, '#d4af37');
      flat(rr(-30, -36, 60, 7), '#c9ced2');
      hi(pl(-24, -30, -16, -32, -8, -29, 0, -31, 8, -29, 18, -32, 26, -30), 1.2, 0.8, '#7d858b');
      hi(() => { g.moveTo(-24, -26); g.quadraticCurveTo(-26, 10, -24, 40); }, 3, 0.4);
      flat(rr(-31, -12, 62, 4), '#e8d9a8', 0.55);
    });
    g.beginPath(); pack(); g.lineWidth = 3; g.strokeStyle = inkOf(white); g.stroke();
    fill(circ(0, 24, 8), '#d4af37', { lw: 2 });
    fill(poly(0, 18, 2, 22.5, 6.5, 23, 3, 26, 4, 30.5, 0, 28, -4, 30.5, -3, 26, -6.5, 23, -2, 22.5), '#8a2a22', { lw: 0, flat: true });
    flat(rr(-12, 36, 24, 3, 1), red, 0.7);
  }),

  chocolate: () => R(-0.22, () => {
    const c = '#6b3b1f', wrap = '#8a1f2a';
    fill(rr(-46, -22, 50, 44, 3), c);
    for (let r = 0; r < 2; r++) for (let k = 0; k < 3; k++) {
      const x = -43 + k * 15, y = -19 + r * 20;
      fill(rr(x, y, 13, 18, 2), lt(c, 0.06), { lw: 1.4, ink: dk(c, 0.45) });
      hi(pl(x + 2, y + 15, x + 2, y + 2, x + 11, y + 2), 1.4, 0.35);
    }
    fill(poly(0, -25, 6, -18, 2, -10, 8, -2, 3, 6, 8, 14, 2, 26, 14, 26, 14, -25), '#c9ced2', { lw: 2 });
    fill(rr(8, -25, 40, 50, [0, 4, 4, 0]), wrap);
    flat(rr(8, -6, 40, 6), '#d4af37', 0.9);
    flat(rr(16, 6, 24, 10, 2), '#efe6cf', 0.85);
    hi(pl(12, -21, 44, -21), 1.8, 0.4);
  }),

  apple: () => {
    const c = '#c0392b';
    fill(() => { g.moveTo(0, -24); g.bezierCurveTo(20, -40, 50, -20, 38, 12); g.bezierCurveTo(30, 40, 10, 46, 0, 38); g.bezierCurveTo(-10, 46, -30, 40, -38, 12); g.bezierCurveTo(-50, -20, -20, -40, 0, -24); }, c, { a: 0.1, b: 0.25 });
    flat(ell(16, 18, 9, 6, -0.4), '#6a2a12', 0.3);
    flat(ell(-20, -10, 7, 12, 0.5), '#ffffff', 0.35);
    flat(ell(-22, -14, 2.5, 5, 0.5), '#ffffff', 0.7);
    line(() => { g.moveTo(0, -22); g.quadraticCurveTo(0, -36, 6, -42); }, 3.4, '#5a3a22');
    fill(() => { g.moveTo(4, -32); g.quadraticCurveTo(14, -48, 30, -42); g.quadraticCurveTo(20, -28, 4, -32); }, '#6f8f3a', { lw: 2.4 });
    hi(() => { g.moveTo(8, -33); g.quadraticCurveTo(18, -38, 26, -41); }, 1, 0.5);
  },

  bread: () => {
    const c = '#d8a65a';
    fill(ell(0, 4, 46, 30, -0.1), c, { a: 0.2, b: 0.3 });
    for (const x of [-20, 0, 20]) {
      fill(ell(x, 0 - x * 0.08, 5, 17, 0.55), '#f0d9a0', { lw: 1.6, ink: dk(c, 0.4), a: 0, b: 0.05 });
    }
    flat(ell(-16, -16, 16, 6, -0.2), '#ffffff', 0.18);
    for (let i = 0; i < 9; i++) flat(circ(-30 + i * 7, 22 - (i % 3) * 4, 1), '#f6ead0', 0.7);
  },

  coffee: () => {
    const c = '#5a3a22';
    fill(rr(-28, -28, 56, 72, 10), '#cfd6d8', { a: 0.2, b: 0.1 });
    clip(rr(-28, -28, 56, 72, 10), () => {
      flat(rr(-28, -12, 56, 60), c);
      for (let i = 0; i < 26; i++) flat(circ(-24 + ((i * 17) % 48), -10 + ((i * 29) % 56), 1.3), lt(c, 0.3), 0.8);
      flat(ell(0, -12, 30, 4), lt(c, 0.2));
    });
    g.beginPath(); rr(-28, -28, 56, 72, 10)(); g.lineWidth = 3; g.strokeStyle = '#3a3f42'; g.stroke();
    fill(rr(-28, 0, 56, 28), '#efe4cc', { lw: 2 });
    fill(ell(-8, 14, 7, 9, 0.4), c, { lw: 1.4 }); hi(() => { g.moveTo(-6, 6); g.quadraticCurveTo(-12, 14, -10, 22); }, 1.4, 0.8, '#efe4cc');
    flat(rr(4, 8, 18, 3, 1), c, 0.7); flat(rr(4, 15, 14, 3, 1), c, 0.5);
    fill(rr(-31, -44, 62, 18, 4), '#a8352a');
    for (let x = -26; x <= 26; x += 5) hi(pl(x, -42, x, -28), 1.2, 0.35, '#3a0f0a');
    hi(pl(-28, -41, 28, -41), 1.6, 0.45);
    hi(pl(-22, -22, -22, 38), 3.2, 0.5);
  },

  hooch: () => {
    const c = '#b8a03a';
    const bag = () => { g.moveTo(-6, -32); g.bezierCurveTo(-30, -22, -48, 10, -36, 32); g.quadraticCurveTo(-24, 48, 0, 48); g.quadraticCurveTo(24, 48, 36, 32); g.bezierCurveTo(48, 10, 30, -22, 6, -32); g.closePath(); };
    fill(bag, mix(c, '#e8e2c8', 0.45), { lw: 0 });
    clip(bag, () => {
      fill(rr(-50, -4, 100, 60), c, { lw: 0, a: 0.1, b: 0.25 });
      flat(ell(0, -4, 44, 5), lt(c, 0.35), 0.9);
      for (let i = 0; i < 9; i++) flat(ell(-28 + ((i * 23) % 56), 8 + ((i * 31) % 34), 3.5, 2.2, i), '#8a5a22', 0.65);
      for (const [x, y, r] of [[-14, 14, 3.5], [10, 26, 2.5], [20, 4, 3], [-4, 34, 2], [-24, 28, 2.4], [4, 6, 2]]) { hi(circ(x, y, r), 1.2, 0.85, '#fff6d8'); }
      flat(ell(-22, 0, 6, 22, 0.3), '#ffffff', 0.25);
    });
    g.beginPath(); bag(); g.lineWidth = 3; g.strokeStyle = inkOf(c); g.stroke();
    fill(poly(-12, -56, -5, -38, 5, -38, 12, -56, 5, -50, 0, -58, -5, -50), '#e6e2d4', { lw: 2.2, a: 0.1, b: 0.1 });
    fill(rr(-10, -40, 20, 7, 2), '#c0392b', { lw: 2 });
    hi(() => { g.moveTo(-30, 8); g.quadraticCurveTo(-34, 22, -26, 34); }, 2.4, 0.6);
  },

  meds: () => R(-0.28, () => {
    const foil = '#c4cacf';
    fill(rr(-34, -46, 68, 92, 6), foil);
    fill(rr(-34, -46, 68, 13, [6, 6, 0, 0]), '#b8322a', { lw: 2 });
    flat(rr(-6, -43, 12, 7, 1), '#f4f0ea', 0.9); flat(rr(-1.5, -44.5, 3, 10), '#b8322a');
    for (let r = 0; r < 4; r++) for (let k = 0; k < 2; k++) {
      const x = -14 + k * 28, y = -20 + r * 18, popped = (r === 2 && k === 1) || (r === 3 && k === 0);
      if (popped) {
        fill(ell(x, y, 11, 7), '#3a3f44', { lw: 1.6, flat: true });
        fill(poly(x - 9, y - 4, x - 2, y - 1, x - 6, y + 3, x - 11, y + 1), lt(foil, 0.2), { lw: 1.2 });
      } else {
        fill(ell(x, y, 11, 7.5), '#e9eef1', { lw: 1.8, ink: dk(foil, 0.45) });
        g.save(); g.translate(x, y); g.rotate(0.15);
        fill(rr(-8, -3.5, 8, 7, [3.5, 0, 0, 3.5]), '#c0392b', { lw: 1.2 });
        fill(rr(0, -3.5, 8, 7, [0, 3.5, 3.5, 0]), '#f4f0ea', { lw: 1.2 });
        g.restore();
        hi(() => g.ellipse(x - 3, y - 3, 6, 3, 0, Math.PI, TAU), 1.4, 0.9);
      }
    }
    hi(pl(-31, -30, -31, 40), 2, 0.5);
  }),

  cards: () => {
    const back = (a: number) => R(a, () => {
      fill(rr(-24, -60, 48, 68, 5), '#8a2a2a');
      hi(rr(-19, -55, 38, 58, 3), 1.6, 0.8, '#e8dcc4');
      clip(rr(-19, -55, 38, 58, 3), () => { for (let x = -40; x < 40; x += 7) { hi(pl(x, -56, x + 40, 4), 1, 0.35, '#e8dcc4'); hi(pl(x + 40, -56, x, 4), 1, 0.35, '#e8dcc4'); } });
    }, 0, 20);
    back(-0.42); back(-0.14);
    R(0.18, () => {
      fill(rr(-24, -60, 48, 68, 5), '#f1ede2', { a: 0.05, b: 0.1 });
      const sp = (x: number, y: number, s: number) => fill(() => {
        g.moveTo(x, y - 12 * s); g.bezierCurveTo(x + 4 * s, y - 6 * s, x + 12 * s, y - 2 * s, x + 10 * s, y + 4 * s);
        g.bezierCurveTo(x + 8 * s, y + 9 * s, x + 2 * s, y + 8 * s, x + 1 * s, y + 5 * s); g.lineTo(x + 4 * s, y + 12 * s); g.lineTo(x - 4 * s, y + 12 * s); g.lineTo(x - 1 * s, y + 5 * s);
        g.bezierCurveTo(x - 2 * s, y + 8 * s, x - 8 * s, y + 9 * s, x - 10 * s, y + 4 * s); g.bezierCurveTo(x - 12 * s, y - 2 * s, x - 4 * s, y - 6 * s, x, y - 12 * s); g.closePath();
      }, '#24262a', { lw: 0, a: 0.2, b: 0 });
      sp(0, -26, 1.35); sp(-15, -49, 0.45); sp(15, 0, 0.45);
    }, 0, 20);
  },

  uniform: () => {
    const c = '#2c3d5c';
    fill(rr(-42, -30, 84, 74, 6), c, { a: 0.12 });
    flat(rr(-42, -30, 9, 74, [6, 0, 0, 6]), dk(c, 0.25)); flat(rr(33, -30, 9, 74, [0, 6, 6, 0]), dk(c, 0.3));
    fill(rr(-42, -30, 20, 7, 2), lt(c, 0.08), { lw: 2 }); fill(rr(22, -30, 20, 7, 2), lt(c, 0.08), { lw: 2 });
    fill(rr(-18, -40, 36, 12, 3), dk(c, 0.15), { lw: 2.4 });
    hi(pl(0, -20, 0, 44), 2, 0.6, dk(c, 0.55));
    for (let y = -10; y < 44; y += 13) fill(circ(4, y, 2.6), '#c9a54a', { lw: 1.2 });
    fill(poly(-20, -36, 0, -18, -4, -36), lt(c, 0.12), { lw: 2.2 });
    fill(poly(20, -36, 0, -18, 4, -36), lt(c, 0.06), { lw: 2.2 });
    fill(rr(-34, -10, 24, 22, 2), lt(c, 0.04), { lw: 1.8 });
    hi(pl(-34, -3, -10, -3), 1.6, 0.6, dk(c, 0.55));
    fill(() => { g.moveTo(22, -16); g.lineTo(32, -12); g.lineTo(30, 2); g.quadraticCurveTo(26, 10, 22, 13); g.quadraticCurveTo(18, 10, 14, 2); g.lineTo(12, -12); g.closePath(); }, '#d1ad4e', { lw: 2.2, a: 0.3 });
    fill(circ(22, -2, 3.4), '#8a6a22', { lw: 0, flat: true });
    flat(rr(-34, 26, 14, 6, 1), '#c9a54a', 0.85);
    hi(pl(-30, -24, 30, -24), 1.4, 0.3);
  },

  keycopy: () => R(-Math.PI / 4, () => {
    const c = '#d4af37';
    fill(() => { g.moveTo(-14, -5); g.lineTo(46, -5); g.lineTo(48, 0); g.lineTo(46, 5); g.lineTo(40, 5); g.lineTo(37, 13); g.lineTo(33, 8); g.lineTo(29, 15); g.lineTo(25, 8); g.lineTo(21, 13); g.lineTo(17, 5); g.lineTo(-14, 5); g.closePath(); }, c);
    hi(pl(-10, -2.4, 44, -2.4), 1.6, 0.65);
    hi(pl(-10, 1.5, 44, 1.5), 1, 0.4, dk(c, 0.5));
    fill(circ(-30, 0, 19), c);
    hi(circ(-30, 0, 13), 1.8, 0.5, dk(c, 0.4));
    cut(circ(-36, 0, 6));
    hi(circ(-36, 0, 6), 2.4, 1, inkOf(c));
    for (const x of [22, 30, 37]) hi(pl(x - 2, 9, x + 2, 8), 1, 0.8);
    glint(-22, -10, 4);
  }),

  lockpick: () => {
    const s = '#b0b8bf';
    R(-Math.PI / 4, () => {
      line(() => { g.moveTo(-18, 0); g.lineTo(38, 0); g.lineTo(42, -3); g.lineTo(46, -9); }, 3.4, s);
      fill(rr(-52, -7, 36, 14, 6), '#5bb5e0');
      hi(pl(-48, -3, -20, -3), 1.8, 0.6);
      flat(rr(-18, -5, 3, 10), dk('#5bb5e0', 0.4));
    });
    line(pl(-14, 44, 34, 16, 28, 6), 4.5, dk(s, 0.15));
    hi(pl(-10, 40, 30, 17), 1.2, 0.6);
    glint(28, -30, 3.5);
  },

  digtool: () => R(-Math.PI / 4, () => {
    const s = '#a7b0b6';
    fill(rr(-6, -5, 16, 10, 2), dk(s, 0.1));
    fill(() => { g.moveTo(6, -16); g.quadraticCurveTo(40, -16, 56, 0); g.quadraticCurveTo(40, 16, 6, 16); g.quadraticCurveTo(0, 0, 6, -16); }, s);
    hi(pl(10, 0, 48, 0), 1.6, 0.5, '#3c4246');
    hi(() => { g.moveTo(12, -13); g.quadraticCurveTo(38, -13, 52, -2); }, 1.8, 0.7);
    flat(() => { g.moveTo(36, -10); g.quadraticCurveTo(50, -6, 56, 0); g.quadraticCurveTo(48, 8, 38, 10); g.quadraticCurveTo(42, 0, 36, -10); }, '#5a3f28', 0.55);
    const t = '#8a9096';
    fill(rr(-52, -8, 48, 16, 6), t);
    wraps(-52, -4, 8, t);
  }),

  transferlist: () => R(0.06, () => {
    fill(rr(-38, -46, 76, 94, 6), '#8a6440');
    fill(rr(-31, -34, 62, 76, 1), '#f5f0e1', { lw: 2, a: 0.05, b: 0.08 });
    flat(rr(-26, -28, 34, 4, 1), '#3a3530', 0.85);
    for (let i = 0; i < 6; i++) { flat(rr(-26, -16 + i * 8, 40 - ((i * 7) % 14), 2.6, 1), '#5a544a', 0.7); }
    hi(pl(-27, 27.5, 18, 27.5), 2, 0.9, '#b8322a');
    R(-0.28, () => {
      hi(rr(-4, -8, 34, 16, 2), 2.6, 0.85, '#b8322a');
      flat(rr(0, -4, 26, 3.5, 1), '#b8322a', 0.8); flat(rr(0, 2, 18, 3, 1), '#b8322a', 0.65);
    }, 4, 8);
    fill(rr(-17, -52, 34, 14, 3), STEEL);
    fill(rr(-8, -56, 16, 7, 3), dk(STEEL, 0.1), { lw: 2 });
    hi(pl(-13, -48, 13, -48), 1.6, 0.7);
  }),

  letter: () => R(-0.1, () => {
    const c = '#efe6cf';
    fill(rr(-48, -30, 96, 62, 3), c, { a: 0.08 });
    hi(pl(-48, 32, -6, 4), 1.4, 0.35, '#7a6a4a'); hi(pl(48, 32, 6, 4), 1.4, 0.35, '#7a6a4a');
    fill(poly(-47, -29, 47, -29, 0, 6), lt(c, 0.12), { lw: 2, ink: dk(c, 0.45) });
    fill(() => { const n = 12; for (let i = 0; i <= n; i++) { const a = (i / n) * TAU, r = 12 + (i % 2 ? 1.6 : -0.6); if (i === 0) g.moveTo(r * Math.cos(a), 6 + r * Math.sin(a)); else g.lineTo(r * Math.cos(a), 6 + r * Math.sin(a)); } g.closePath(); }, '#9e2420', { lw: 2.2 });
    hi(circ(0, 6, 7.5), 1.6, 0.6, '#5a0f0c');
    hi(() => g.arc(0, 6, 7.5, Math.PI * 1.1, Math.PI * 1.6), 1.6, 0.6);
    flat(rr(-3, 1, 6, 10, 1), '#5a0f0c', 0.55);
  }),

  photo: () => R(0.12, () => {
    fill(rr(-38, -46, 76, 92, 2), '#f2ecdc', { a: 0.05, b: 0.12 });
    const pic = rr(-31, -39, 62, 62);
    clip(pic, () => {
      const sky = g.createLinearGradient(0, -39, 0, 0); sky.addColorStop(0, '#9fb3bd'); sky.addColorStop(1, '#e0d3b4');
      g.fillStyle = sky; g.fillRect(-31, -39, 62, 40);
      flat(rr(-31, -2, 62, 26), '#5f7f8f');
      hi(pl(-31, -2, 31, -2), 1, 0.6, '#d9e0e0');
      flat(poly(-31, 23, -31, 10, 10, -2, 18, -2, 0, 23), '#6a4a30');
      for (let i = 0; i < 4; i++) hi(pl(-31 + i * 2, 12 + i * 3.5, 12 - i * 3, -1 + i * 6), 0.8, 0.5, '#3a2818');
      const fig = (x: number, y: number, h: number, hair: boolean) => {
        flat(circ(x, y - h, h * 0.22), '#3a2a20');
        if (hair) flat(ell(x + 1.5, y - h + 2, h * 0.24, h * 0.34), '#3a2a20');
        flat(() => { g.moveTo(x - h * 0.22, y - h * 0.72); g.lineTo(x + h * 0.22, y - h * 0.72); g.lineTo(x + h * 0.26, y); g.lineTo(x - h * 0.26, y); g.closePath(); }, '#3a2a20');
      };
      fig(-6, 14, 24, false); fig(8, 14, 17, true);
      flat(pic, '#f3e3c0', 0.18);
    });
    hi(pic, 1.2, 0.6, '#8a8270');
    hi(() => { g.moveTo(-22, 34); g.bezierCurveTo(-16, 30, -12, 38, -6, 33); g.bezierCurveTo(0, 29, 6, 37, 14, 32); }, 1.6, 0.7, '#3a4f7a');
  }),

  ledger: () => {
    const c = '#5b1f1f';
    fill(rr(-30, -42, 70, 88, 4), '#e6dcc2');
    for (let y = 36; y < 46; y += 2.5) hi(pl(-26, y, 36, y), 0.8, 0.5, '#9a9078');
    fill(rr(-40, -48, 72, 88, 5), c, { a: 0.2, b: 0.25 });
    fill(rr(-40, -48, 14, 88, [5, 0, 0, 5]), dk(c, 0.3), { lw: 2 });
    for (const y of [-34, -8, 18]) fill(rr(-41, y, 16, 5, 2), dk(c, 0.15), { lw: 1.6 });
    hi(rr(-22, -42, 48, 76, 3), 1.2, 0.5, '#e8c9a0');
    g.setLineDash([2.5, 3]); hi(rr(-20, -40, 44, 72, 3), 1, 0.5, '#e8c9a0'); g.setLineDash([]);
    hi(rr(-12, -30, 28, 14, 1), 1.6, 0.85, '#d4af37');
    fill(poly(32, -48, 32, -36, 20, -48), '#d4af37', { lw: 1.6 }); fill(poly(32, 40, 32, 28, 20, 40), '#d4af37', { lw: 1.6 });
    fill(rr(10, -9, 34, 16, 3), '#3a1414');
    hi(pl(12, -6, 40, -6), 1.2, 0.35);
    hi(rr(18, -12, 11, 22, 2), 2.6, 1, '#d4af37');
    hi(pl(23.5, -12, 23.5, 10), 1.6, 1, '#d4af37');
  },

  package: () => brick('#a07c48', '#e6d4a0', 'twine'),
  parcel: () => brick('#6e2a24', '#9aa2a8', 'tape'),
  dropbag: () => brick('#3e5064', '#d8c89a', 'cord'),
};

function brick(wrap: string, band: string, kind: 'twine' | 'tape' | 'cord') {
  const top = poly(-44, -12, -12, -34, 46, -22, 14, 0);
  const front = poly(-44, -12, 14, 0, 14, 38, -44, 24);
  const side = poly(14, 0, 46, -22, 46, 14, 14, 38);
  fill(front, wrap, { a: 0.05 }); fill(side, dk(wrap, 0.22)); fill(top, lt(wrap, 0.16));
  if (kind === 'twine') { hi(pl(-30, 6, -20, 12), 1.2, 0.4, dk(wrap, 0.5)); hi(pl(26, 4, 36, -4), 1.2, 0.4, dk(wrap, 0.5)); flat(poly(-44, 4, -30, 7, -30, 16, -44, 13), '#d8c89a', 0.55); }
  if (kind === 'tape') { clip(front, () => { for (let x = -40; x < 14; x += 5) hi(pl(x, -14, x, 40), 1.2, 0.08); }); }
  if (kind === 'cord') { clip(front, () => { for (let x = -42; x < 14; x += 4) hi(pl(x, 16, x + 1, 30), 1.2, 0.3, dk(wrap, 0.5)); }); hi(pl(-44, 17, 14, 29), 1.4, 0.5, dk(wrap, 0.5)); }
  const w = kind === 'tape' ? 7 : 2.6;
  const b1 = () => { g.moveTo(-28, -23); g.lineTo(30, -11); g.lineTo(30, 26); };
  const b2 = () => { g.moveTo(17, -28); g.lineTo(-15, -6); g.lineTo(-15, 31); };
  line(b1, w, band); line(b2, w, band);
  if (kind === 'tape') { hi(pl(-26, -24.5, 30, -12.5), 1.2, 0.5); hi(pl(15, -29, -17, -7.5), 1.2, 0.5); return; }
  fill(ell(-6, -24, 7, 4, -0.5), band, { lw: 2.2 });
  fill(ell(8, -22, 7, 4, 0.4), band, { lw: 2.2 });
  line(() => { g.moveTo(0, -20); g.quadraticCurveTo(-4, -10, -10, -6); }, 2.2, band);
  line(() => { g.moveTo(2, -20); g.quadraticCurveTo(8, -12, 6, -4); }, 2.2, band);
  fill(circ(1, -21, 3.2), band, { lw: 2 });
}

// icon-key fallbacks for items added later by other modules
const BY_KEY: Record<string, string> = {
  brush: 'toothbrush', soapkey: 'impression', sheet: 'bedsheet', card: 'cardboard', choc: 'chocolate', key: 'keycopy',
  pick: 'lockpick', dig: 'digtool', paper: 'transferlist',
};

function generic(col: string) {
  fill(() => { g.moveTo(-30, -20); g.quadraticCurveTo(0, -30, 30, -20); g.quadraticCurveTo(40, 20, 26, 40); g.quadraticCurveTo(0, 46, -26, 40); g.quadraticCurveTo(-40, 20, -30, -20); }, col);
  fill(rr(-14, -34, 28, 10, 4), dk(col, 0.2), { lw: 2 });
  hi(() => { g.moveTo(-22, -8); g.quadraticCurveTo(-26, 12, -20, 30); }, 3, 0.4);
}

/** Renders `draw` on a 128² layer, then composites it with one soft drop shadow. */
function render(draw: () => void, contraband = false): string {
  const layer = document.createElement('canvas'); layer.width = S; layer.height = S;
  g = layer.getContext('2d')!; rot = 0;
  g.translate(S / 2, S / 2); g.lineCap = 'round'; g.lineJoin = 'round';
  draw();
  const out = document.createElement('canvas'); out.width = S; out.height = S;
  const o = out.getContext('2d')!;
  o.shadowColor = 'rgba(0,0,0,0.5)'; o.shadowBlur = 7; o.shadowOffsetX = 2; o.shadowOffsetY = 4;
  o.drawImage(layer, 0, 0);
  o.shadowColor = 'transparent';
  if (contraband) {
    // contraband marker: small red diagonal corner notch, top-right
    const n = 22;
    o.beginPath(); o.moveTo(S - n, 0); o.lineTo(S, 0); o.lineTo(S, n); o.closePath();
    o.fillStyle = '#c0392b'; o.fill();
    o.beginPath(); o.moveTo(S - n, 0); o.lineTo(S, n); o.lineWidth = 3; o.strokeStyle = '#5a1610'; o.stroke();
    o.beginPath(); o.moveTo(S - n + 7, 1.5); o.lineTo(S - 1.5, n - 7); o.lineWidth = 1.5; o.strokeStyle = 'rgba(255,220,200,.45)'; o.stroke();
  }
  return out.toDataURL();
}

export function itemIcon(id: string): string {
  if (cache[id]) return cache[id];
  const it = ITEMS[id];
  const fn = D[id] || (it && (D[it.icon] || D[BY_KEY[it.icon]])) || (() => generic(it?.color || '#8d969c'));
  cache[id] = render(fn, !!it?.contraband);
  return cache[id];
}

/** Folded wad of bills with a rubber band (HUD money, Inmate File). */
export function cashIcon(): string {
  if (cache.__cash) return cache.__cash;
  cache.__cash = render(() => R(-0.14, () => {
    const c = '#6f8f5a';
    fill(rr(-46, -10, 92, 40, [4, 4, 4, 14]), dk(c, 0.22));
    fill(rr(-46, -18, 92, 40, [4, 4, 4, 14]), dk(c, 0.1));
    fill(rr(-46, -26, 92, 40, [4, 4, 4, 14]), c, { a: 0.18 });
    hi(rr(-40, -21, 80, 30, 3), 1.4, 0.55, '#d8e4c4');
    fill(ell(-4, -6, 11, 12), dk(c, 0.18), { lw: 1.6 });
    flat(circ(-4, -9, 4), dk(c, 0.45)); flat(() => { g.ellipse(-4, 2, 7, 5, 0, Math.PI, TAU); }, dk(c, 0.45));
    fill(circ(-32, -16, 4.5), lt(c, 0.25), { lw: 1.2 }); fill(circ(30, 4, 4.5), lt(c, 0.25), { lw: 1.2 });
    hi(pl(-46, 22, 44, 22), 1.4, 0.6, '#d8e4c4'); hi(pl(-46, 28, 44, 28), 1.2, 0.45, '#d8e4c4');
    hi(() => { g.moveTo(-46, -22); g.quadraticCurveTo(-52, 2, -42, 30); }, 2.4, 0.35);
    fill(rr(14, -32, 11, 68, 4), '#b8503a', { a: 0.2 });
    hi(pl(17, -28, 17, 30), 1.6, 0.5);
  }));
  return cache.__cash;
}

export type ItemCat = 'tool' | 'contra' | 'food' | 'doc';
/** Loose category used for the faint inventory-grid tint. */
export function itemCategory(id: string): ItemCat {
  const it = ITEMS[id];
  if (!it) return 'tool';
  if (['paper', 'photo', 'ledger', 'book'].includes(it.icon) || id === 'magazine') return 'doc';
  if (it.food || it.energy || id === 'cigs' || id === 'hooch' || id === 'meds') return 'food';
  if (it.contraband) return 'contra';
  return 'tool';
}
