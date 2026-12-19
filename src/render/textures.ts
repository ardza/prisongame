import { T, TILE } from '../world/map';
import { hash2, shade, RNG } from '../core/util';

/** Procedural textures. Everything is generated once and cached in offscreen canvases. */
export const RES = 2; // texture pixels per world unit
const S = TILE * RES;
const cache = new Map<string, HTMLCanvasElement>();

export function mkCanvas(w: number, h: number, res = RES): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas'); c.width = Math.max(1, Math.ceil(w * res)); c.height = Math.max(1, Math.ceil(h * res));
  const g = c.getContext('2d')!; g.scale(res, res);
  return [c, g];
}
function mk(): [HTMLCanvasElement, CanvasRenderingContext2D] { return mkCanvas(TILE, TILE); }

/** soft blob that wraps around the tile edges so textures stay seamless */
function wrapBlob(g: CanvasRenderingContext2D, x: number, y: number, rx: number, ry: number, rot = 0) {
  for (const ox of [-TILE, 0, TILE]) for (const oy of [-TILE, 0, TILE]) {
    const cx = x + ox, cy = y + oy;
    if (cx + rx < 0 || cx - rx > TILE || cy + ry < 0 || cy - ry > TILE) continue;
    g.beginPath(); g.ellipse(cx, cy, rx, ry, rot, 0, Math.PI * 2); g.fill();
  }
}
function mottle(g: CanvasRenderingContext2D, rng: RNG, base: string, n: number, amt: number, r0: number, r1: number, alpha = 0.18) {
  for (let i = 0; i < n; i++) {
    g.fillStyle = shade(base, rng.range(-amt, amt)); g.globalAlpha = rng.range(alpha * 0.4, alpha);
    const r = rng.range(r0, r1);
    wrapBlob(g, rng.range(0, TILE), rng.range(0, TILE), r, r * rng.range(0.6, 1), rng.range(0, 3));
  }
  g.globalAlpha = 1;
}
function speck(g: CanvasRenderingContext2D, rng: RNG, base: string, n: number, amt: number, size: number, alpha = 0.5) {
  for (let i = 0; i < n; i++) {
    g.fillStyle = shade(base, rng.range(-amt, amt)); g.globalAlpha = rng.range(alpha * 0.3, alpha);
    g.fillRect(rng.range(0, TILE), rng.range(0, TILE), size, size);
  }
  g.globalAlpha = 1;
}

export const FLOOR_COLORS: Partial<Record<T, string>> = {
  [T.WATER]: '#1c3a4b', [T.SAND]: '#c4b38e', [T.GRASS]: '#5f7446', [T.DIRT]: '#8b7355', [T.ASPHALT]: '#4c4f52',
  [T.CONCRETE]: '#8e8b84', [T.TILEFLOOR]: '#b9bcb4', [T.WOOD]: '#86603d', [T.CARPET]: '#5a2b2d', [T.LINO]: '#a9bdb6',
  [T.CELLFLOOR]: '#7a776f', [T.ROCK]: '#5d5f5e', [T.DOCK]: '#7a5b3e', [T.ROAD]: '#3e4144', [T.COURT]: '#46676f', [T.DRAIN]: '#4c4f52',
};

/** Per-room floor styling (keyed by room id). */
const STYLE_BASE: Record<string, string> = {
  cellblock: '#8b8982', hall: '#8d8b85', solitary: '#6f6d68', storage: '#878580', yardway: '#8b8983', guardroom: '#7f8486', workshop: '#8a8781',
  shed: '#85827b', cell: '#7a776f',
};

export function floorTex(t: T, variant: number, style = ''): HTMLCanvasElement {
  const key = `${t}_${variant}_${style}`;
  const hit = cache.get(key); if (hit) return hit;
  const [c, g] = mk();
  const rng = new RNG(t * 977 + variant * 131 + 7 + style.length * 31);
  let base = FLOOR_COLORS[t] || '#888';
  const fill = (col: string) => { g.fillStyle = col; g.fillRect(0, 0, TILE, TILE); };
  switch (t) {
    case T.GRASS: {
      fill(base);
      mottle(g, rng, base, 12, 0.08, 6, 13, 0.4);
      // blades: two tones, short and directional, low contrast
      for (let i = 0; i < 26; i++) {
        const x = rng.range(0, 32), y = rng.range(0, 32), dark = rng.chance(0.55);
        g.strokeStyle = dark ? '#53683d' : '#6f8552'; g.globalAlpha = rng.range(0.25, 0.6); g.lineWidth = 0.7;
        g.beginPath(); g.moveTo(x, y); g.lineTo(x + rng.range(-1.2, 1.2), y - rng.range(1.6, 3.2)); g.stroke();
      }
      g.globalAlpha = 1;
      break;
    }
    case T.SAND: {
      fill(base); mottle(g, rng, base, 8, 0.06, 5, 12, 0.3); speck(g, rng, base, 40, 0.15, 0.8, 0.5);
      g.strokeStyle = 'rgba(120,100,70,0.12)'; g.lineWidth = 0.6;
      for (let i = 0; i < 2; i++) { const y = rng.range(6, 26); g.beginPath(); g.moveTo(0, y); g.bezierCurveTo(10, y - 2, 20, y + 2, 32, y); g.stroke(); }
      for (let i = 0; i < 3; i++) { g.fillStyle = rng.chance(0.5) ? '#e7dcc4' : '#8f8068'; g.beginPath(); g.ellipse(rng.range(3, 29), rng.range(3, 29), 0.9, 0.6, 0, 0, 7); g.fill(); }
      break;
    }
    case T.DIRT: {
      fill(base); mottle(g, rng, base, 10, 0.12, 4, 10, 0.35); speck(g, rng, base, 50, 0.25, 0.9, 0.5);
      for (let i = 0; i < 4; i++) { const x = rng.range(3, 29), y = rng.range(3, 29); g.fillStyle = '#6b5842'; g.beginPath(); g.ellipse(x, y + 0.6, 1.4, 0.9, 0, 0, 7); g.fill(); g.fillStyle = '#a99273'; g.beginPath(); g.ellipse(x, y, 1.2, 0.8, 0, 0, 7); g.fill(); }
      break;
    }
    case T.WATER: fill(base); break;
    case T.ROCK: break; // drawn as boulders over the water by the baker
    case T.ASPHALT: case T.ROAD: case T.DRAIN: {
      base = t === T.ROAD ? FLOOR_COLORS[T.ROAD]! : FLOOR_COLORS[T.ASPHALT]!;
      fill(base); mottle(g, rng, base, 8, 0.1, 5, 12, 0.3); speck(g, rng, base, 110, 0.35, 0.7, 0.45);
      if (variant === 2) { g.strokeStyle = 'rgba(20,20,22,0.35)'; g.lineWidth = 0.6; g.beginPath(); g.moveTo(rng.range(0, 32), 0); g.lineTo(rng.range(10, 22), rng.range(12, 20)); g.lineTo(rng.range(0, 32), 32); g.stroke(); }
      if (t === T.DRAIN) { g.fillStyle = '#26282a'; g.fillRect(6, 6, 20, 20); g.fillStyle = '#6a6e72'; for (let i = 0; i < 5; i++) g.fillRect(6, 7 + i * 4, 20, 1.6); }
      break;
    }
    case T.COURT: fill(base); mottle(g, rng, base, 6, 0.04, 8, 14, 0.25); speck(g, rng, base, 40, 0.08, 0.8, 0.3); break;
    case T.CONCRETE: case T.CELLFLOOR: {
      base = STYLE_BASE[style] || base;
      fill(base); mottle(g, rng, base, 9, 0.07, 6, 13, 0.3); speck(g, rng, base, 50, 0.12, 0.8, 0.35);
      if (variant === 2) { g.strokeStyle = shade(base, -0.28); g.globalAlpha = 0.6; g.lineWidth = 0.5; g.beginPath(); const x = rng.range(4, 28); g.moveTo(x, rng.range(0, 10)); g.lineTo(x + rng.range(-5, 5), rng.range(10, 20)); g.lineTo(x + rng.range(-6, 6), rng.range(20, 28)); g.stroke(); g.globalAlpha = 1; }
      break;
    }
    case T.TILEFLOOR: {
      const P: Record<string, [string, string, string, number]> = {
        canteen: ['#c6c0ae', '#a9ae9e', '#8d8c82', 16], kitchen: ['#d7dad3', '#ccd0c9', '#9fa49e', 8], showers: ['#a3b6bb', '#97abb0', '#73878c', 8],
        laundry: ['#c2c9c4', '#b5bdb8', '#909893', 16], visitation: ['#c8bea8', '#bcb29c', '#958c78', 16],
      };
      const [a, b, grout, n] = P[style] || ['#bfc2b9', '#b2b5ac', '#8f938b', 16];
      fill(grout);
      for (let j = 0; j < 32 / n; j++) for (let i = 0; i < 32 / n; i++) {
        const col = n === 16 ? ((i + j) % 2 ? b : a) : (rng.chance(0.5) ? a : b);
        g.fillStyle = shade(col, rng.range(-0.035, 0.035)); g.fillRect(i * n + 0.45, j * n + 0.45, n - 0.9, n - 0.9);
        g.fillStyle = 'rgba(255,255,255,0.10)'; g.fillRect(i * n + 0.45, j * n + 0.45, n - 0.9, 0.6);
      }
      mottle(g, rng, a, 5, 0.1, 6, 12, 0.12);
      break;
    }
    case T.LINO: {
      fill(base); mottle(g, rng, base, 6, 0.04, 8, 14, 0.3);
      for (let i = 0; i < 26; i++) { g.fillStyle = rng.pick(['#8ea39c', '#c7d6d0', '#93a7b4']); g.globalAlpha = 0.5; g.fillRect(rng.range(0, 32), rng.range(0, 32), rng.range(0.6, 1.4), 0.6); }
      g.globalAlpha = 1; break;
    }
    case T.WOOD: {
      fill('#4a3322');
      for (let i = 0; i < 4; i++) {
        const c2 = shade(base, rng.range(-0.1, 0.08));
        g.fillStyle = c2; g.fillRect(0, i * 8 + 0.35, 32, 7.3);
        g.fillStyle = 'rgba(255,230,190,0.07)'; g.fillRect(0, i * 8 + 0.35, 32, 1);
        g.strokeStyle = shade(c2, -0.12); g.lineWidth = 0.4; g.globalAlpha = 0.6;
        for (let k = 0; k < 2; k++) { const yy = i * 8 + 2.5 + k * 2.5 + rng.range(-0.5, 0.5); g.beginPath(); g.moveTo(0, yy); g.bezierCurveTo(10, yy + rng.range(-0.8, 0.8), 22, yy + rng.range(-0.8, 0.8), 32, yy); g.stroke(); }
        g.globalAlpha = 1;
        const off = (variant * 11 + i * 13) % 32; g.fillStyle = '#4a3322'; g.fillRect(off, i * 8, 0.6, 8);
      }
      break;
    }
    case T.CARPET: {
      fill(base); speck(g, rng, base, 160, 0.12, 0.7, 0.6); mottle(g, rng, base, 5, 0.06, 6, 12, 0.2); break;
    }
    case T.DOCK: {
      fill('#3a2b1f');
      for (let i = 0; i < 4; i++) {
        const c2 = shade(base, rng.range(-0.14, 0.08)); g.fillStyle = c2; g.fillRect(0, i * 8 + 0.5, 32, 7);
        g.fillStyle = 'rgba(255,240,210,0.08)'; g.fillRect(0, i * 8 + 0.5, 32, 0.8);
        g.strokeStyle = shade(c2, -0.15); g.lineWidth = 0.35; g.beginPath(); g.moveTo(0, i * 8 + 4); g.bezierCurveTo(12, i * 8 + 3.4, 20, i * 8 + 4.6, 32, i * 8 + 4); g.stroke();
        g.fillStyle = '#2a2420'; g.fillRect(2, i * 8 + 2, 0.9, 0.9); g.fillRect(2, i * 8 + 5, 0.9, 0.9); g.fillRect(29, i * 8 + 2, 0.9, 0.9); g.fillRect(29, i * 8 + 5, 0.9, 0.9);
      }
      break;
    }
    default: fill(base); speck(g, rng, base, 50, 0.1, 1.5);
  }
  cache.set(key, c);
  return c;
}

export function tileVariant(x: number, y: number) { return Math.floor(hash2(x, y) * 4); }

// ───────────────────────── wall faces ─────────────────────────
export type FaceStyle = 'cellblock' | 'cell' | 'hall' | 'canteen' | 'kitchen' | 'guard' | 'warden' | 'laundry' | 'workshop' | 'library' | 'infirmary' | 'showers' | 'solitary' | 'visit' | 'plain' | 'brick' | 'perimeter' | 'perimeterOut';

export function faceStyleFor(roomId: string | null, indoor: boolean, perimeter: boolean, outside: boolean): FaceStyle {
  if (perimeter) return outside ? 'perimeterOut' : 'perimeter';
  if (!roomId || !indoor) return 'brick';
  if (roomId.startsWith('cellblock')) return 'cellblock';
  if (roomId.startsWith('cell')) return 'cell';
  const m: Record<string, FaceStyle> = {
    cellblock: 'cellblock', hall: 'hall', canteen: 'canteen', kitchen: 'kitchen', guardroom: 'guard', warden: 'warden', laundry: 'laundry',
    workshop: 'workshop', library: 'library', infirmary: 'infirmary', showers: 'showers', solitary: 'solitary', visitation: 'visit', storage: 'plain', yardway: 'hall', shed: 'plain',
  };
  return m[roomId] || 'plain';
}

/** A 64-wide face strip (two tiles, so patterns can stagger), height h. Sample with x offset (worldX % 64). */
export function wallFace(style: FaceStyle, h: number, variant = 0): HTMLCanvasElement {
  const key = `wf2_${style}_${h}_${variant}`;
  const hit = cache.get(key); if (hit) return hit;
  const W = 64;
  const [c, g] = mkCanvas(W, h);
  const rng = new RNG(style.length * 101 + h * 7 + variant * 977);
  const painted = (upper: string, lower: string, split: number, stripe: string | null, course = 5.5, blockW = 16) => {
    // upper: painted cinder block, lower: darker gloss paint
    g.fillStyle = upper; g.fillRect(0, 0, W, h);
    for (let row = 0; row * course < h; row++) {
      const off = row % 2 ? blockW / 2 : 0;
      for (let x = -off; x < W; x += blockW) { g.fillStyle = shade(upper, rng.range(-0.035, 0.03)); g.fillRect(x + 0.5, row * course + 0.5, blockW - 1, course - 1); }
    }
    const sy = h * split;
    g.fillStyle = lower; g.fillRect(0, sy, W, h - sy);
    g.fillStyle = 'rgba(0,0,0,0.10)';
    for (let row = Math.ceil(sy / course); row * course < h; row++) g.fillRect(0, row * course, W, 0.5);
    g.fillStyle = 'rgba(255,255,255,0.10)'; g.fillRect(0, sy + 0.8, W, 0.8);
    if (stripe) { g.fillStyle = stripe; g.fillRect(0, sy - 1.6, W, 1.6); }
  };
  const tiles = (col: string, grout: string, n: number, band: string | null, bandY: number) => {
    g.fillStyle = grout; g.fillRect(0, 0, W, h);
    for (let y = 0; y < h; y += n) for (let x = 0; x < W; x += n) { g.fillStyle = shade(col, rng.range(-0.03, 0.03)); g.fillRect(x + 0.4, y + 0.4, n - 0.8, n - 0.8); g.fillStyle = 'rgba(255,255,255,0.18)'; g.fillRect(x + 0.4, y + 0.4, n - 0.8, 0.5); }
    if (band) { g.fillStyle = band; g.fillRect(0, h * bandY, W, n); }
  };
  switch (style) {
    case 'cellblock': painted('#b7b2a4', '#56707a', 0.52, '#c79a3e'); break;
    case 'cell': painted('#a9a595', '#6f6c60', 0.55, null); break;
    case 'hall': painted('#bcb7a8', '#5f7062', 0.5, '#c79a3e'); break;
    case 'guard': painted('#b4b6b0', '#33405a', 0.5, '#c9a54a'); break;
    case 'solitary': painted('#8d8b84', '#3f4345', 0.5, null); break;
    case 'plain': painted('#aaa59a', '#787266', 0.55, null); break;
    case 'workshop': painted('#aba79b', '#6c6a5a', 0.5, '#d1a234'); break;
    case 'visit': painted('#c2baa6', '#7d6f5a', 0.55, '#a0583e'); break;
    case 'canteen': tiles('#cfc7ad', '#9c9581', 5.5, '#b3893f', 0.55); g.fillStyle = '#b8ad8e'; g.fillRect(0, h * 0.55 + 5.5, W, h); tiles2(g, rng, '#a99c78', '#8a7f60', 5.5, h * 0.55 + 5.5, h, W); break;
    case 'kitchen': tiles('#dfe2dc', '#a8ada6', 5, '#4f7f87', 0.5); break;
    case 'showers': tiles('#b7c9cd', '#829398', 4, '#5d8a95', 0.45); break;
    case 'laundry': tiles('#cdd5d1', '#9aa39e', 5.5, '#6a8a9e', 0.5); break;
    case 'infirmary': tiles('#dbe6e3', '#a8b7b3', 5.5, '#5e9c9a', 0.5); break;
    case 'library': case 'warden': {
      const wp = style === 'library' ? '#8a7558' : '#3f5446', wood = style === 'library' ? '#5e4129' : '#4a3020';
      g.fillStyle = wp; g.fillRect(0, 0, W, h);
      g.fillStyle = 'rgba(255,240,200,0.06)'; for (let x = 0; x < W; x += 4) g.fillRect(x, 0, 1.2, h);
      const sy = h * 0.5;
      g.fillStyle = wood; g.fillRect(0, sy, W, h - sy);
      for (let x = 0; x < W; x += 16) { g.fillStyle = shade(wood, 0.08); g.fillRect(x + 2, sy + 3, 12, h - sy - 6); g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(x + 2, h - 3.6, 12, 0.6); g.fillRect(x + 13.4, sy + 3, 0.6, h - sy - 6); }
      g.fillStyle = style === 'warden' ? '#b89a4e' : shade(wood, 0.25); g.fillRect(0, sy - 1.5, W, 1.8);
      break;
    }
    case 'brick': {
      g.fillStyle = '#8f857a'; g.fillRect(0, 0, W, h);
      const bh = 4.2;
      for (let row = 0; row * bh < h; row++) {
        const off = row % 2 ? 5 : 0;
        for (let x = -off; x < W; x += 10) { g.fillStyle = shade(rng.pick(['#7c5a4b', '#83604e', '#76574a', '#8a6a55']), rng.range(-0.06, 0.05)); g.fillRect(x + 0.45, row * bh + 0.45, 9.1, bh - 0.9); }
      }
      g.fillStyle = 'rgba(0,0,0,0.10)'; g.fillRect(0, h - 6, W, 6);
      break;
    }
    case 'perimeter': case 'perimeterOut': {
      const base = '#8f8d86';
      g.fillStyle = base; g.fillRect(0, 0, W, h);
      // poured panels: 64 wide, formwork lines, tie holes
      mottleRect(g, rng, base, W, h, 30);
      g.fillStyle = 'rgba(0,0,0,0.22)'; g.fillRect(0, 0, 0.8, h); g.fillStyle = 'rgba(255,255,255,0.12)'; g.fillRect(0.8, 0, 0.6, h);
      g.fillStyle = 'rgba(0,0,0,0.06)'; for (let y = 10; y < h; y += 11) g.fillRect(0, y, W, 0.6);
      g.fillStyle = 'rgba(30,30,30,0.35)'; for (let y = 6; y < h - 4; y += 11) for (let x = 8; x < W; x += 16) { g.beginPath(); g.arc(x, y, 0.7, 0, 7); g.fill(); }
      // rust / rain streaks from the top
      for (let i = 0; i < 7; i++) { const x = rng.range(2, W - 2), len = rng.range(h * 0.2, h * 0.7); const gr = g.createLinearGradient(0, 0, 0, len); gr.addColorStop(0, `rgba(${rng.chance(0.3) ? '110,70,40' : '50,50,45'},${rng.range(0.12, 0.25)})`); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(x, 0, rng.range(1, 3), len); }
      // band near base
      g.fillStyle = 'rgba(0,0,0,0.12)'; g.fillRect(0, h - 7, W, 7);
      if (style === 'perimeterOut') { for (let i = 0; i < 14; i++) { g.fillStyle = `rgba(70,95,50,${rng.range(0.15, 0.35)})`; g.beginPath(); g.ellipse(rng.range(0, W), h - rng.range(0, 4), rng.range(1.5, 4), rng.range(1, 2.5), 0, 0, 7); g.fill(); } }
      break;
    }
  }
  // grime: darker near the floor, light falloff toward the floor
  const grd = g.createLinearGradient(0, 0, 0, h);
  grd.addColorStop(0, 'rgba(255,250,235,0.06)'); grd.addColorStop(0.6, 'rgba(0,0,0,0)'); grd.addColorStop(1, 'rgba(20,18,15,0.30)');
  g.fillStyle = grd; g.fillRect(0, 0, W, h);
  // skirting
  if (style !== 'brick' && !style.startsWith('perimeter')) { g.fillStyle = 'rgba(0,0,0,0.28)'; g.fillRect(0, h - 1.6, W, 1.6); }
  // shadow under the cap lip
  const lip = g.createLinearGradient(0, 0, 0, 4); lip.addColorStop(0, 'rgba(0,0,0,0.35)'); lip.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = lip; g.fillRect(0, 0, W, 4);
  // occasional scuffs
  for (let i = 0; i < 3; i++) { g.fillStyle = `rgba(30,25,20,${rng.range(0.05, 0.12)})`; g.beginPath(); g.ellipse(rng.range(0, W), h - rng.range(2, 6), rng.range(2, 6), rng.range(0.8, 2), 0, 0, 7); g.fill(); }
  cache.set(key, c);
  return c;
}
function tiles2(g: CanvasRenderingContext2D, rng: RNG, col: string, grout: string, n: number, y0: number, h: number, W: number) {
  g.fillStyle = grout; g.fillRect(0, y0, W, h - y0);
  for (let y = y0; y < h; y += n) for (let x = 0; x < W; x += n) { g.fillStyle = shade(col, rng.range(-0.04, 0.04)); g.fillRect(x + 0.4, y + 0.4, n - 0.8, n - 0.8); }
}
function mottleRect(g: CanvasRenderingContext2D, rng: RNG, base: string, w: number, h: number, n: number) {
  for (let i = 0; i < n; i++) { g.fillStyle = shade(base, rng.range(-0.08, 0.06)); g.globalAlpha = rng.range(0.15, 0.35); g.beginPath(); g.ellipse(rng.range(0, w), rng.range(0, h), rng.range(3, 9), rng.range(2, 6), 0, 0, 7); g.fill(); }
  g.globalAlpha = 1;
}

/** Subtle concrete grain for wall caps (tileable 64x64). */
export function capPattern(kind: 'wall' | 'perimeter'): HTMLCanvasElement {
  const key = `cap_${kind}`;
  const hit = cache.get(key); if (hit) return hit;
  const [c, g] = mkCanvas(64, 64);
  const rng = new RNG(kind === 'wall' ? 5 : 9);
  const base = kind === 'wall' ? '#5b5751' : '#7a7871';
  g.fillStyle = base; g.fillRect(0, 0, 64, 64);
  for (let i = 0; i < 26; i++) { g.fillStyle = shade(base, rng.range(-0.08, 0.07)); g.globalAlpha = rng.range(0.2, 0.5); g.beginPath(); g.ellipse(rng.range(0, 64), rng.range(0, 64), rng.range(3, 9), rng.range(2, 6), rng.range(0, 3), 0, 7); g.fill(); }
  for (let i = 0; i < 140; i++) { g.fillStyle = shade(base, rng.range(-0.2, 0.15)); g.globalAlpha = rng.range(0.2, 0.5); g.fillRect(rng.range(0, 64), rng.range(0, 64), 0.7, 0.7); }
  g.globalAlpha = 1;
  cache.set(key, c);
  return c;
}

/** Razor-wire coil along a perimeter cap (one tile long). */
export function razorCoil(vertical: boolean): HTMLCanvasElement {
  const key = `coil_${vertical}`;
  const hit = cache.get(key); if (hit) return hit;
  const [c, g] = mkCanvas(32, 32, 3);
  const draw = (col: string, lw: number, dx: number, dy: number) => {
    g.strokeStyle = col; g.lineWidth = lw;
    for (let i = -1; i < 7; i++) {
      g.beginPath();
      if (vertical) g.ellipse(16 + dx, i * 5 + 2 + dy, 7, 3.4, 0, 0, Math.PI * 2);
      else g.ellipse(i * 5 + 2 + dx, 16 + dy, 3.4, 7, 0, 0, Math.PI * 2);
      g.stroke();
    }
  };
  draw('rgba(0,0,0,0.35)', 0.9, 1.2, 1.6);
  draw('#8b9196', 0.7, 0, 0);
  draw('rgba(235,240,245,0.55)', 0.35, -0.3, -0.3);
  // barbs
  g.fillStyle = '#c8cdd1';
  for (let i = 0; i < 12; i++) { const a = i * 0.9, r = 6; const x = vertical ? 16 + Math.cos(a) * r : (i * 2.7) % 32, y = vertical ? (i * 2.7) % 32 : 16 + Math.cos(a) * r; g.fillRect(x - 0.6, y - 0.2, 1.2, 0.4); }
  cache.set(key, c);
  return c;
}

/** Tileable soft wave highlight texture for animated water. */
export function waveTexture(seed: number): HTMLCanvasElement {
  const key = `wave_${seed}`;
  const hit = cache.get(key); if (hit) return hit;
  const N = 256; // represents 128 world units
  const c = document.createElement('canvas'); c.width = N; c.height = N;
  const g = c.getContext('2d')!;
  const rng = new RNG(seed);
  g.lineCap = 'round';
  for (let i = 0; i < 46; i++) {
    const x = rng.range(0, N), y = rng.range(0, N), len = rng.range(10, 34), a = rng.range(0.12, 0.35);
    for (const ox of [-N, 0, N]) for (const oy of [-N, 0, N]) {
      const px = x + ox, py = y + oy;
      if (px + len < 0 || px - len > N || py < -6 || py > N + 6) continue;
      g.strokeStyle = `rgba(200,230,240,${a})`; g.lineWidth = rng.range(1.2, 2.4);
      g.beginPath(); g.moveTo(px - len / 2, py); g.quadraticCurveTo(px, py - 3, px + len / 2, py); g.stroke();
    }
  }
  cache.set(key, c);
  return c;
}

/** Chain-link mesh for one fence tile (horizontal run). */
export function fenceMesh(h: number, cut: boolean): HTMLCanvasElement {
  const key = `mesh_${h}_${cut}`;
  const hit = cache.get(key); if (hit) return hit;
  const [c, g] = mkCanvas(32, h, 3);
  g.strokeStyle = 'rgba(190,198,204,0.55)'; g.lineWidth = 0.45;
  for (let i = -h; i < 32 + h; i += 3.2) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i + h * 0.55, h); g.moveTo(i, 0); g.lineTo(i - h * 0.55, h); g.stroke(); }
  if (cut) { g.globalCompositeOperation = 'destination-out'; g.beginPath(); g.moveTo(8, h); g.lineTo(11, h * 0.35); g.lineTo(18, h * 0.3); g.lineTo(22, h); g.closePath(); g.fill(); g.globalCompositeOperation = 'source-over'; g.strokeStyle = 'rgba(200,205,210,0.8)'; g.lineWidth = 0.5; for (let i = 0; i < 6; i++) { g.beginPath(); g.moveTo(10 + i * 2, h * 0.32); g.lineTo(9 + i * 2.2 + (i % 2 ? 2 : -2), h * 0.42); g.stroke(); } }
  cache.set(key, c);
  return c;
}
export { S as TEX_SIZE };
