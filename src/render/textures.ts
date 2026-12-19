import { T, TILE } from '../world/map';
import { hash2, shade, RNG } from '../core/util';

const RES = 2; // texture pixels per world unit
const S = TILE * RES;
const cache = new Map<string, HTMLCanvasElement>();

function mk(): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas'); c.width = S; c.height = S;
  const g = c.getContext('2d')!; g.scale(RES, RES);
  return [c, g];
}
function noise(g: CanvasRenderingContext2D, rng: RNG, base: string, n: number, amt: number, size = 1.5) {
  g.fillStyle = base; g.fillRect(0, 0, TILE, TILE);
  for (let i = 0; i < n; i++) {
    g.fillStyle = shade(base, rng.range(-amt, amt));
    g.globalAlpha = rng.range(0.25, 0.7);
    g.fillRect(rng.range(0, TILE), rng.range(0, TILE), size, size);
  }
  g.globalAlpha = 1;
}

export const FLOOR_COLORS: Partial<Record<T, string>> = {
  [T.WATER]: '#1d3f55', [T.SAND]: '#c9b48a', [T.GRASS]: '#58703f', [T.DIRT]: '#8a7052', [T.ASPHALT]: '#4a4d50',
  [T.CONCRETE]: '#8c8a84', [T.TILEFLOOR]: '#b9bdb8', [T.WOOD]: '#7a5534', [T.CARPET]: '#5e2a2a', [T.LINO]: '#a9c0bc',
  [T.CELLFLOOR]: '#77756f', [T.ROCK]: '#55585a', [T.DOCK]: '#6e5236', [T.ROAD]: '#3b3d40', [T.COURT]: '#3f5d6e', [T.DRAIN]: '#4a4d50',
};

export function floorTex(t: T, variant: number): HTMLCanvasElement {
  const key = `${t}_${variant}`;
  const hit = cache.get(key); if (hit) return hit;
  const [c, g] = mk();
  const rng = new RNG(t * 977 + variant * 131 + 7);
  const base = FLOOR_COLORS[t] || '#888';
  switch (t) {
    case T.GRASS: {
      noise(g, rng, base, 140, 0.18, 1.5);
      for (let i = 0; i < 26; i++) { g.strokeStyle = shade(base, rng.range(-0.25, 0.25)); g.lineWidth = 0.8; const x = rng.range(0, 32), y = rng.range(0, 32); g.beginPath(); g.moveTo(x, y); g.lineTo(x + rng.range(-1.5, 1.5), y - rng.range(2, 4)); g.stroke(); }
      if (variant === 3) { g.fillStyle = '#d9d27a'; g.fillRect(rng.range(4, 28), rng.range(4, 28), 1.6, 1.6); }
      break;
    }
    case T.SAND: noise(g, rng, base, 180, 0.12, 1); break;
    case T.DIRT: noise(g, rng, base, 160, 0.2, 1.5); for (let i = 0; i < 5; i++) { g.fillStyle = shade(base, -0.3); g.fillRect(rng.range(0, 30), rng.range(0, 30), 2, 1.5); } break;
    case T.WATER: noise(g, rng, base, 60, 0.12, 2); break;
    case T.ROCK: { noise(g, rng, '#3b5a6a', 40, 0.1, 2); g.fillStyle = base; g.beginPath(); g.ellipse(16, 17, 13, 11, 0.3, 0, 7); g.fill(); g.fillStyle = shade(base, 0.2); g.beginPath(); g.ellipse(13, 13, 8, 5, 0.3, 0, 7); g.fill(); break; }
    case T.ASPHALT: case T.ROAD: noise(g, rng, base, 200, 0.18, 1); if (t === T.ROAD && variant < 2) { g.fillStyle = 'rgba(230,200,90,0.5)'; g.fillRect(15, 4, 2, 10); } break;
    case T.COURT: noise(g, rng, base, 100, 0.08, 1); break;
    case T.DRAIN: { noise(g, rng, '#4a4d50', 100, 0.15, 1); g.fillStyle = '#1a1c1e'; g.fillRect(6, 6, 20, 20); g.fillStyle = '#6a6e72'; for (let i = 0; i < 5; i++) g.fillRect(6, 7 + i * 4, 20, 1.6); break; }
    case T.CONCRETE: case T.CELLFLOOR: {
      noise(g, rng, base, 120, 0.08, 1.2);
      g.strokeStyle = shade(base, -0.18); g.lineWidth = 0.6; g.strokeRect(0.3, 0.3, 31.4, 31.4);
      if (variant === 2) { g.strokeStyle = shade(base, -0.25); g.beginPath(); g.moveTo(rng.range(0, 32), 0); g.lineTo(rng.range(8, 24), rng.range(10, 20)); g.lineTo(rng.range(0, 32), 32); g.stroke(); }
      if (variant === 3) { g.fillStyle = 'rgba(40,30,20,0.12)'; g.beginPath(); g.ellipse(rng.range(8, 24), rng.range(8, 24), rng.range(4, 9), rng.range(3, 6), 0, 0, 7); g.fill(); }
      break;
    }
    case T.TILEFLOOR: {
      g.fillStyle = base; g.fillRect(0, 0, 32, 32);
      for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) { g.fillStyle = (i + j) % 2 ? shade(base, -0.06) : shade(base, 0.04); g.fillRect(i * 16 + 0.5, j * 16 + 0.5, 15, 15); }
      g.strokeStyle = shade(base, -0.25); g.lineWidth = 0.7; for (let i = 0; i <= 32; i += 16) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i, 32); g.moveTo(0, i); g.lineTo(32, i); g.stroke(); }
      break;
    }
    case T.LINO: { noise(g, rng, base, 60, 0.05, 2); g.strokeStyle = shade(base, -0.12); g.lineWidth = 0.5; g.strokeRect(0, 0, 32, 32); break; }
    case T.WOOD: {
      g.fillStyle = base; g.fillRect(0, 0, 32, 32);
      for (let i = 0; i < 4; i++) {
        const c2 = shade(base, rng.range(-0.15, 0.12)); g.fillStyle = c2; g.fillRect(0, i * 8 + 0.4, 32, 7.4);
        g.strokeStyle = shade(base, -0.35); g.lineWidth = 0.5; const off = (variant * 7 + i * 13) % 32; g.beginPath(); g.moveTo(off, i * 8); g.lineTo(off, i * 8 + 8); g.stroke();
        g.strokeStyle = shade(c2, -0.1); g.beginPath(); g.moveTo(0, i * 8 + 4 + rng.range(-1, 1)); g.bezierCurveTo(10, i * 8 + 3, 20, i * 8 + 5, 32, i * 8 + 4); g.stroke();
      }
      break;
    }
    case T.CARPET: { noise(g, rng, base, 200, 0.1, 1); g.strokeStyle = 'rgba(200,160,80,0.18)'; g.lineWidth = 1; g.strokeRect(3, 3, 26, 26); break; }
    case T.DOCK: { g.fillStyle = base; g.fillRect(0, 0, 32, 32); for (let i = 0; i < 4; i++) { g.fillStyle = shade(base, rng.range(-0.15, 0.1)); g.fillRect(i * 8 + 0.5, 0, 7, 32); } g.fillStyle = '#2a2a2a'; g.fillRect(3, 3, 1.2, 1.2); g.fillRect(27, 27, 1.2, 1.2); break; }
    default: noise(g, rng, base, 50, 0.1, 2);
  }
  cache.set(key, c);
  return c;
}

export function tileVariant(x: number, y: number) { return Math.floor(hash2(x, y) * 4); }

/** wall texture (front face, brick or block) */
export function wallFace(kind: 'wall' | 'perimeter', w: number, h: number) {
  const key = `wf_${kind}_${w}_${h}`;
  const hit = cache.get(key); if (hit) return hit;
  const c = document.createElement('canvas'); c.width = w * RES; c.height = h * RES;
  const g = c.getContext('2d')!; g.scale(RES, RES);
  const rng = new RNG(kind === 'wall' ? 11 : 23);
  if (kind === 'wall') {
    g.fillStyle = '#9a9488'; g.fillRect(0, 0, w, h);
    const bh = 5;
    for (let row = 0; row * bh < h; row++) {
      const off = row % 2 ? 0 : 6;
      for (let x = -off; x < w; x += 12) {
        g.fillStyle = shade('#a39c8f', rng.range(-0.08, 0.06));
        g.fillRect(x + 0.6, row * bh + 0.6, 10.8, bh - 1.2);
      }
    }
    const grd = g.createLinearGradient(0, 0, 0, h); grd.addColorStop(0, 'rgba(255,255,255,0.08)'); grd.addColorStop(1, 'rgba(0,0,0,0.3)');
    g.fillStyle = grd; g.fillRect(0, 0, w, h);
  } else {
    g.fillStyle = '#8b8a86'; g.fillRect(0, 0, w, h);
    for (let x = 0; x < w; x += 16) { g.fillStyle = shade('#8b8a86', rng.range(-0.06, 0.06)); g.fillRect(x + 0.5, 0, 15, h); }
    for (let i = 0; i < 30; i++) { g.fillStyle = `rgba(40,50,40,${rng.range(0.05, 0.18)})`; g.fillRect(rng.range(0, w), rng.range(h * 0.4, h), rng.range(1, 3), rng.range(3, 12)); }
    const grd = g.createLinearGradient(0, 0, 0, h); grd.addColorStop(0, 'rgba(255,255,255,0.1)'); grd.addColorStop(1, 'rgba(0,0,0,0.35)');
    g.fillStyle = grd; g.fillRect(0, 0, w, h);
  }
  cache.set(key, c);
  return c;
}
