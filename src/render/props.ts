import { TILE, Obj, Deco, WallDeco } from '../world/map';
import { hash2, shade, RNG } from '../core/util';

/**
 * Furniture, props and wall-mounted details. Everything shares one projection:
 * a footprint (x, y, w, d) on the floor, raised by h; top faces catch light from the
 * upper-left, front faces are darker, and every object sits on a soft contact shadow.
 */
type C = CanvasRenderingContext2D;
const OUT = 'rgba(18,16,14,0.5)';
const rr = (c: C, x: number, y: number, w: number, h: number, r = 2) => { c.beginPath(); c.roundRect(x, y, w, h, Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2)); };
const fr = (c: C, col: string, x: number, y: number, w: number, h: number, r = 0) => { c.fillStyle = col; if (r) { rr(c, x, y, w, h, r); c.fill(); } else c.fillRect(x, y, w, h); };
const ell = (c: C, col: string, x: number, y: number, rx: number, ry: number) => { c.fillStyle = col; c.beginPath(); c.ellipse(x, y, Math.max(0.1, rx), Math.max(0.1, ry), 0, 0, Math.PI * 2); c.fill(); };
const line = (c: C, col: string, lw: number, ...p: number[]) => { c.strokeStyle = col; c.lineWidth = lw; c.beginPath(); c.moveTo(p[0], p[1]); for (let i = 2; i < p.length; i += 2) c.lineTo(p[i], p[i + 1]); c.stroke(); };

export function shadow(c: C, x: number, y: number, w: number, d: number, a = 0.3) {
  c.fillStyle = `rgba(8,10,16,${a * 0.45})`; rr(c, x + 1, y + 1, w + 5, d + 4, 5); c.fill();
  c.fillStyle = `rgba(8,10,16,${a})`; rr(c, x + 0.5, y + 0.5, w + 1.5, d + 1.5, 3); c.fill();
}
interface BoxOpt { r?: number; outline?: boolean; shadow?: boolean | number }
/** footprint (x,y,w,d) raised by h */
export function box(c: C, x: number, y: number, w: number, d: number, h: number, top: string, front: string, o: BoxOpt = {}) {
  if (o.shadow !== false) shadow(c, x, y, w, d, typeof o.shadow === 'number' ? o.shadow : 0.3);
  const r = o.r ?? 1.5;
  fr(c, front, x, y + d - h - 1, w, h + 1, r);
  fr(c, 'rgba(0,0,0,0.16)', x, y + d - 2, w, 2);
  fr(c, top, x, y - h, w, d, r);
  fr(c, 'rgba(255,255,255,0.16)', x + r, y - h, w - r * 2, 0.9);
  fr(c, 'rgba(0,0,0,0.14)', x, y - h + d - 0.9, w, 0.9);
  if (o.outline !== false) { c.strokeStyle = OUT; c.lineWidth = 0.7; rr(c, x, y - h, w, d + h, r); c.stroke(); }
}
function cyl(c: C, cx: number, by: number, r: number, h: number, body: string, top: string, ry = r * 0.45) {
  ell(c, 'rgba(8,10,16,0.28)', cx + 2, by + 1.5, r + 2, ry + 1.2);
  fr(c, body, cx - r, by - h, r * 2, h);
  ell(c, body, cx, by, r, ry);
  fr(c, 'rgba(255,255,255,0.14)', cx - r + 1.5, by - h, 1.6, h);
  fr(c, 'rgba(0,0,0,0.18)', cx + r - 3, by - h, 3, h);
  ell(c, top, cx, by - h, r, ry);
  c.strokeStyle = OUT; c.lineWidth = 0.6; c.beginPath(); c.ellipse(cx, by - h, r, ry, 0, 0, Math.PI * 2); c.stroke();
}
function text(c: C, s: string, x: number, y: number, size: number, col: string, weight = 600, spacing = 0.12) {
  c.font = `${weight} ${size}px Oswald, Impact, sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle';
  try { (c as any).letterSpacing = `${size * spacing}px`; } catch { /* */ }
  c.fillStyle = col; c.fillText(s, x, y);
  try { (c as any).letterSpacing = '0px'; } catch { /* */ }
}
const BLANKETS = ['#5d6f86', '#6b7458', '#7a5c4c', '#596a6e', '#6e6a7e', '#7b6f55'];
const BOOKS = ['#7d2f2b', '#2f4d6f', '#3f6a4a', '#a8823a', '#5a4370', '#2f2f33', '#8c6d4e', '#c9c0a6', '#4f6c78'];

function bedding(c: C, x: number, y: number, w: number, d: number, blanket: string, seed: number, pillow = true) {
  fr(c, '#8e979b', x, y + 1.5, w, d - 1, 3);
  fr(c, '#b9c0c2', x, y, w, d - 2, 3);
  if (pillow) { fr(c, '#cfcabb', x + 2, y + 2.5, w - 4, 9, 4); fr(c, '#efebe0', x + 2, y + 1.5, w - 4, 8, 4); line(c, 'rgba(150,140,120,0.5)', 0.5, x + 5, y + 6, x + w / 2, y + 7, x + w - 6, y + 5.5); }
  const by = y + (pillow ? 13 : 3), bh = d - (pillow ? 14 : 4);
  fr(c, shade(blanket, -0.25), x - 0.5, by + 1, w + 1, bh, 2.5);
  fr(c, blanket, x - 0.5, by, w + 1, bh - 1, 2.5);
  fr(c, '#e4e0d4', x - 0.5, by, w + 1, 3.2, 1.5);
  fr(c, 'rgba(255,255,255,0.12)', x, by + 3.2, w, 1);
  const r = new RNG(seed);
  c.lineCap = 'round';
  for (let i = 0; i < 3; i++) { const yy = by + 6 + r.range(0, bh - 10); line(c, shade(blanket, -0.22), 0.8, x + 2, yy, x + w * 0.4, yy + r.range(-2, 2), x + w - 3, yy + r.range(-3, 3)); }
  line(c, shade(blanket, 0.18), 0.6, x + 3, by + 5, x + w * 0.5, by + 6.5);
}

/** Furniture from the world map. */
export function drawProp(c: C, o: Obj, t: number, dayl: number) {
  const x = o.x * TILE, y = o.y * TILE, w = o.w * TILE, h = o.h * TILE;
  const seed = Math.floor(hash2(o.x, o.y) * 1000);
  const night = dayl < 0.5;
  switch (o.kind) {
    case 'bunk': case 'bed': {
      const bx = x + 3, bw = 26, by = y + 3, bd = h - 6;
      const blanket = o.tag === 'solbed' ? '#6c6f70' : BLANKETS[seed % BLANKETS.length];
      shadow(c, bx, by, bw, bd, 0.32);
      if (o.kind === 'bed') {
        box(c, bx, by, bw, bd, 8, '#7a7f82', '#55595c', { shadow: false });
        bedding(c, bx + 1.5, by - 9, bw - 3, bd - 2, blanket, seed);
        break;
      }
      // lower bunk
      box(c, bx, by, bw, bd, 7, '#5c656c', '#3c444b', { shadow: false });
      bedding(c, bx + 1.5, by - 8, bw - 3, bd - 2, BLANKETS[(seed + 3) % BLANKETS.length], seed + 1);
      // posts
      for (const px of [bx, bx + bw - 2.4]) { fr(c, '#3a4248', px, by - 38, 2.4, bd + 38, 1); fr(c, 'rgba(255,255,255,0.18)', px, by - 38, 0.8, bd + 38); }
      // the upper bunk shades the lower one
      fr(c, 'rgba(10,12,20,0.30)', bx, by + bd - 38, bw, 12);
      box(c, bx, by - 30, bw, bd, 7, '#5c656c', '#3c444b', { shadow: false });
      bedding(c, bx + 1.5, by - 38, bw - 3, bd - 2, blanket, seed);
      // ladder rungs on the right side
      for (let i = 0; i < 3; i++) fr(c, '#4a535a', bx + bw - 3, by + bd - 12 - i * 8, 3, 1.4);
      break;
    }
    case 'toilet': {
      shadow(c, x + 8, y + 3, 16, 22, 0.3);
      box(c, x + 8, y + 2, 16, 8, 12, '#c0c8cd', '#8f999f', { shadow: false, r: 2 });
      ell(c, '#78838a', x + 16, y - 6, 4.5, 2.2); ell(c, '#5f6b72', x + 16, y - 5.6, 3.2, 1.5); fr(c, '#d8dee2', x + 15.4, y - 10, 1.2, 3);
      ell(c, '#7d878e', x + 16, y + 18.5, 7.5, 7.5);
      ell(c, '#c7cfd4', x + 16, y + 17, 7.5, 7.5);
      ell(c, '#8d989f', x + 16, y + 17.5, 5.2, 5.3);
      ell(c, '#5b7887', x + 16, y + 18, 3.8, 3.8);
      c.strokeStyle = 'rgba(255,255,255,0.55)'; c.lineWidth = 0.8; c.beginPath(); c.ellipse(x + 16, y + 17, 6.6, 6.6, 0, Math.PI * 1.05, Math.PI * 1.6); c.stroke();
      break;
    }
    case 'sink': box(c, x + 6, y + 4, 20, 14, 8, '#cfd6da', '#9aa3a8'); ell(c, '#7d878e', x + 16, y - 3, 6, 3.5); break;
    case 'desk': {
      if (o.tag === 'wardenDesk') {
        box(c, x + 2, y + 4, w - 4, h - 8, 15, '#6e4433', '#4b2c21', { r: 2 });
        fr(c, '#3d5a45', x + 10, y - 9, w - 20, h - 14, 1.5); c.strokeStyle = '#b89a4e'; c.lineWidth = 0.6; rr(c, x + 10, y - 9, w - 20, h - 14, 1.5); c.stroke();
        for (let i = 0; i < 3; i++) fr(c, 'rgba(0,0,0,0.25)', x + 6 + i * 30, y + 8, 18, 1);
        for (let i = 0; i < 3; i++) fr(c, '#b89a4e', x + 13 + i * 30, y + 11, 4, 1.2);
        // papers, photo frame, nameplate, lamp
        fr(c, 'rgba(0,0,0,0.2)', x + 31, y - 6, 14, 10); fr(c, '#efe9da', x + 30, y - 7, 14, 10); fr(c, '#e3dccb', x + 33, y - 8, 12, 9); for (let i = 0; i < 3; i++) fr(c, '#9a9282', x + 35, y - 6 + i * 2, 8, 0.5);
        fr(c, '#2a2a2c', x + 13, y - 7, 11, 8, 1); fr(c, '#3d4c5e', x + 14, y - 6, 9, 6); fr(c, 'rgba(255,255,255,0.15)', x + 14, y - 6, 9, 1.5);
        fr(c, '#8a6a2e', x + 50, y - 12, 8, 9); fr(c, '#d9cfa8', x + 51, y - 11, 6, 7); fr(c, '#7a8c9a', x + 52, y - 10, 4, 3); ell(c, '#c9a87c', x + 54, y - 8.5, 1.4, 1.2);
        fr(c, '#b89a4e', x + 40, y + 1, 16, 3.5, 1); fr(c, '#3a2a18', x + 42, y + 2.2, 12, 1);
        ell(c, 'rgba(0,0,0,0.25)', x + 76, y - 2, 6, 2.5); fr(c, '#b89a4e', x + 75, y - 14, 2, 12); fr(c, '#8c7a3a', x + 72, y - 3, 8, 2.5, 1);
        c.fillStyle = '#2f6b45'; c.beginPath(); c.moveTo(x + 69, y - 13); c.lineTo(x + 83, y - 13); c.lineTo(x + 81, y - 18); c.lineTo(x + 71, y - 18); c.closePath(); c.fill();
        fr(c, 'rgba(255,255,255,0.25)', x + 72, y - 18, 8, 1);
        if (night) { c.save(); c.globalCompositeOperation = 'lighter'; const gr = c.createRadialGradient(x + 76, y - 8, 0, x + 76, y - 8, 26); gr.addColorStop(0, 'rgba(255,214,140,0.45)'); gr.addColorStop(1, 'rgba(255,214,140,0)'); c.fillStyle = gr; c.fillRect(x + 50, y - 34, 52, 52); c.restore(); }
        break;
      }
      if (o.tag === 'dutyDesk') {
        box(c, x + 2, y + 6, w - 4, h - 10, 13, '#8b949b', '#5e676e');
        fr(c, '#1d2124', x + 8, y - 22, 18, 13, 1); fr(c, '#2d4f63', x + 9.5, y - 20.5, 15, 10); fr(c, 'rgba(150,210,235,0.25)', x + 9.5, y - 20.5, 15, 3); fr(c, '#2a2e31', x + 15, y - 9, 4, 3);
        fr(c, '#2a2e31', x + 8, y - 4, 18, 4, 1); fr(c, '#ece6d6', x + 32, y - 6, 12, 9); fr(c, '#dcd5c3', x + 34, y - 4, 12, 9); fr(c, '#1d2124', x + 52, y - 8, 5, 9, 1); fr(c, '#7fd16a', x + 53, y - 7, 1.4, 1.2);
        cyl(c, x + 48, y + 2, 2.6, 5, '#c9c3b2', '#3a2a1e');
        break;
      }
      if (o.tag === 'libdesk') {
        box(c, x + 2, y + 6, w - 4, h - 10, 13, '#8a6440', '#5e4229');
        for (let i = 0; i < 4; i++) fr(c, BOOKS[(seed + i) % BOOKS.length], x + 8, y - 6 - i * 2.6, 13 - i, 2.6, 0.5);
        fr(c, '#efe9da', x + 28, y - 6, 12, 9); fr(c, '#2a2a2c', x + 44, y - 4, 4, 6, 1); ell(c, '#8a2f2b', x + 46, y - 5, 2, 1);
        fr(c, '#b89a4e', x + 54, y - 14, 1.6, 10); ell(c, '#2f6b45', x + 55, y - 15, 5, 2.4);
        break;
      }
      if (o.label === 'Nurse station') {
        box(c, x + 2, y + 6, w - 4, h - 10, 13, '#dde4e6', '#a9b5ba');
        fr(c, '#1d2124', x + 8, y - 20, 16, 11, 1); fr(c, '#cfe6ee', x + 9.5, y - 18.5, 13, 8); fr(c, '#5e9c9a', x + 10.5, y - 16, 6, 1); fr(c, '#5e9c9a', x + 10.5, y - 14, 9, 1);
        fr(c, '#8a6a3a', x + 30, y - 7, 10, 13, 1); fr(c, '#f4f1e8', x + 31, y - 5, 8, 10); fr(c, '#c0392b', x + 46, y - 5, 4, 4, 2); fr(c, '#f4f1e8', x + 51, y - 4, 3, 3, 1.5);
        break;
      }
      // cell desk: small bolted steel desk + a few personal things
      box(c, x + 4, y + 9, 24, 14, 12, '#8d8677', '#625c51', { r: 1 });
      const r = new RNG(seed);
      if (r.chance(0.8)) { fr(c, 'rgba(0,0,0,0.2)', x + 7, y + 0, 10, 7); fr(c, BOOKS[seed % BOOKS.length], x + 6, y - 1, 10, 7, 0.8); fr(c, 'rgba(255,255,255,0.3)', x + 6, y + 4.5, 10, 0.8); }
      if (r.chance(0.7)) cyl(c, x + 22, y + 4, 2.4, 4.5, '#d7d1c0', '#4a3424');
      if (r.chance(0.6)) { fr(c, '#efe9da', x + 15, y - 2, 7, 5); fr(c, '#9a9282', x + 16, y - 1, 5, 0.5); }
      if (r.chance(0.5)) { fr(c, '#c9b98e', x + 20, y - 3, 5, 6); fr(c, '#7a8c9a', x + 21, y - 2, 3, 3); }
      break;
    }
    case 'table': {
      if (o.label === 'Reading table') {
        box(c, x + 4, y + 6, w - 8, h - 10, 12, '#8f6843', '#5f4329', { r: 2.5 });
        const r = new RNG(seed);
        for (let i = 0; i < 4; i++) { const bx = x + 10 + r.range(0, w - 34), by = y - 4 + r.range(0, h - 22); fr(c, 'rgba(0,0,0,0.2)', bx + 1, by + 1, 14, 9); fr(c, '#efe9da', bx, by, 7, 9); fr(c, '#e5dfcc', bx + 7, by, 7, 9); line(c, '#a69c86', 0.5, bx + 7, by, bx + 7, by + 9); }
        fr(c, BOOKS[2], x + 40, y + 20, 10, 6, 0.8); fr(c, BOOKS[0], x + 41, y + 17, 9, 3, 0.8);
        ell(c, 'rgba(0,0,0,0.2)', x + 16, y + 26, 5, 2); fr(c, '#b89a4e', x + 15, y + 12, 1.6, 13); fr(c, '#8c7a3a', x + 12, y + 24, 8, 2.5, 1);
        c.fillStyle = '#2f6b45'; c.beginPath(); c.moveTo(x + 10, y + 12); c.lineTo(x + 22, y + 12); c.lineTo(x + 20, y + 7); c.lineTo(x + 12, y + 7); c.closePath(); c.fill();
        break;
      }
      if (o.label === 'Folding table') {
        box(c, x + 3, y + 5, w - 6, h - 8, 11, '#d6d8d2', '#a5a9a3');
        const stack = (sx: number, sy: number, col: string, n: number) => { for (let i = 0; i < n; i++) { fr(c, shade(col, -0.2), sx, sy - i * 2.4 + 1, 16, 10, 1.5); fr(c, col, sx, sy - i * 2.4, 16, 9.5, 1.5); } };
        stack(x + 10, y - 2, '#eceae2', 3); stack(x + 32, y + 2, '#a9bccb', 2); stack(x + 58, y - 1, '#eceae2', 4); stack(x + 66, y + 18, '#5d7f99', 2); stack(x + 14, y + 22, '#eceae2', 2);
        break;
      }
      if (o.label === 'Visitation booths') {
        box(c, x + 5, y + 2, 22, h - 4, 14, '#9d917b', '#6f6553', { r: 1 });
        for (let i = 0; i < o.h; i++) {
          const yy = y + i * TILE;
          fr(c, '#6f6553', x + 3, yy - 14, 26, 2.5);
          fr(c, '#151719', x + 8, yy - 6, 3, 8, 1); fr(c, '#151719', x + 21, yy - 6, 3, 8, 1);
        }
        fr(c, 'rgba(170,205,225,0.30)', x + 15, y - 46, 2.6, h + 4);
        fr(c, 'rgba(255,255,255,0.4)', x + 15, y - 46, 0.7, h + 4);
        fr(c, '#5a5f63', x + 14.5, y - 47, 3.6, 2);
        break;
      }
      if (o.label === 'Break table') {
        shadow(c, x + 6, y + 8, w - 12, h - 14, 0.3);
        fr(c, '#555b60', x + w / 2 - 3, y + h / 2 - 4, 6, 14);
        ell(c, '#5c6267', x + w / 2, y + h / 2 - 4, w / 2 - 4, h / 2 - 8);
        ell(c, '#8f9a9f', x + w / 2, y + h / 2 - 7, w / 2 - 4, h / 2 - 8);
        c.strokeStyle = 'rgba(255,255,255,0.2)'; c.lineWidth = 0.8; c.beginPath(); c.ellipse(x + w / 2, y + h / 2 - 7, w / 2 - 6, h / 2 - 10, 0, Math.PI, Math.PI * 1.6); c.stroke();
        fr(c, '#e8a3a8', x + 18, y + 16, 16, 11, 1); fr(c, '#f3d6c6', x + 19, y + 17, 14, 4); ell(c, '#c58a4a', x + 22, y + 22, 2.4, 2); ell(c, '#8a5232', x + 28, y + 23, 2.4, 2);
        cyl(c, x + 44, y + 22, 2.6, 5, '#e6e0d0', '#4a3424'); cyl(c, x + 40, y + 36, 2.6, 5, '#6b8fb3', '#4a3424');
        for (let i = 0; i < 4; i++) { c.save(); c.translate(x + 26 + i * 3, y + 36); c.rotate(-0.3 + i * 0.2); fr(c, '#f4f1e8', -2.5, -3.5, 5, 7, 0.6); fr(c, i % 2 ? '#c0392b' : '#222', -1, -1, 2, 2); c.restore(); }
        break;
      }
      // canteen table with attached benches
      const tx = x + 2, tw = w - 4;
      box(c, tx + 2, y - 11, tw - 4, 6, 4, '#7a8186', '#50575c', { shadow: 0.2 });
      box(c, tx, y + 6, tw, 18, 12, '#aab2b7', '#6c757b', { r: 2 });
      for (let i = 1; i < o.w; i++) fr(c, 'rgba(0,0,0,0.1)', x + i * TILE, y - 6, 1, 18);
      for (let i = 0; i < o.w; i++) {
        const k = Math.floor(hash2(o.x + i, o.y, 7) * 10);
        for (const side of [0, 1]) {
          if ((k + side * 3) % 10 < 4) continue;
          const px = x + i * TILE + 9, py = y - 5 + side * 10;
          fr(c, 'rgba(0,0,0,0.18)', px + 1, py + 1, 14, 8, 1.5); fr(c, '#8a9a8d', px, py, 14, 8, 1.5); fr(c, '#7a8a7d', px + 1, py + 1, 12, 6, 1);
          ell(c, '#e3d9bd', px + 4, py + 3.5, 2.6, 2); ell(c, '#8a5a3a', px + 9.5, py + 3, 2.4, 1.8); ell(c, '#8aa35a', px + 9, py + 5.6, 2, 1.2);
          if ((k + side) % 3 === 0) cyl(c, px + 16, py + 6, 1.8, 3.5, '#c9d3d8', '#d9a64a');
        }
      }
      box(c, tx + 2, y + 31, tw - 4, 6, 4, '#7a8186', '#50575c', { shadow: 0.2 });
      break;
    }
    case 'bench': {
      const horiz = o.w >= o.h;
      const bx = x + 3, by = y + (horiz ? 10 : 3), bw = w - 6, bd = horiz ? h - 16 : h - 6;
      shadow(c, bx, by, bw, bd, 0.28);
      const legs = horiz ? [bx + 4, bx + bw - 8] : [by + 4, by + bd - 8];
      for (const l of legs) { if (horiz) fr(c, '#3a3f43', l, by - 2, 4, bd + 2); else fr(c, '#3a3f43', bx + 2, l, bw - 4, 4); }
      const top = by - 8;
      for (let i = 0; i < 3; i++) {
        if (horiz) { fr(c, '#5f4630', bx, top + i * (bd / 3) + 1, bw, bd / 3 - 0.6, 1); fr(c, '#8b6a48', bx, top + i * (bd / 3), bw, bd / 3 - 1.2, 1); fr(c, 'rgba(255,255,255,0.12)', bx, top + i * (bd / 3), bw, 0.7); }
        else { fr(c, '#5f4630', bx + i * (bw / 3) + 0.6, top, bw / 3 - 0.6, bd + 1, 1); fr(c, '#8b6a48', bx + i * (bw / 3), top, bw / 3 - 1.2, bd, 1); }
      }
      c.strokeStyle = OUT; c.lineWidth = 0.6; rr(c, bx, top, bw, bd + 1, 1); c.stroke();
      break;
    }
    case 'chair': {
      shadow(c, x + 8, y + 10, 16, 14, 0.25);
      fr(c, '#25292c', x + 15, y + 14, 2, 8); line(c, '#25292c', 1.6, x + 9, y + 24, x + 23, y + 24); line(c, '#25292c', 1.6, x + 16, y + 20, x + 16, y + 26);
      fr(c, '#2b211c', x + 7, y + 4, 18, 12, 3); fr(c, '#3d2f27', x + 8, y + 4, 16, 10, 3);
      fr(c, '#2b211c', x + 7, y - 10, 18, 12, 3); fr(c, '#46372d', x + 8, y - 10, 16, 9, 3); fr(c, 'rgba(255,255,255,0.12)', x + 10, y - 9, 12, 1);
      fr(c, '#2b211c', x + 5, y + 2, 3, 10, 1.5); fr(c, '#2b211c', x + 24, y + 2, 3, 10, 1.5);
      break;
    }
    case 'stove': {
      box(c, x + 1, y + 4, w - 2, h - 8, 15, '#3e4347', '#2c3033', { r: 1.5 });
      fr(c, '#8d969b', x + 1, y - 11, w - 2, 3);
      for (let i = 0; i < 4; i++) {
        const bx = x + 9 + i * 15, by = y + 1;
        ell(c, '#1d2022', bx, by, 5.5, 4); c.strokeStyle = '#5a6064'; c.lineWidth = 0.9; c.beginPath(); c.ellipse(bx, by, 4.5, 3.2, 0, 0, 7); c.stroke();
        line(c, '#5a6064', 0.7, bx - 5, by, bx + 5, by); line(c, '#5a6064', 0.7, bx, by - 3.6, bx, by + 3.6);
      }
      // oven doors with handles and knobs on the front face
      for (let i = 0; i < 2; i++) { fr(c, '#24282b', x + 4 + i * 29, y + 13, 25, 13, 1); fr(c, '#9ba3a8', x + 7 + i * 29, y + 14.5, 19, 1.4, 0.7); fr(c, 'rgba(255,160,60,0.18)', x + 7 + i * 29, y + 18, 19, 6, 1); }
      for (let i = 0; i < 6; i++) ell(c, '#9ba3a8', x + 7 + i * 10, y + 10, 1.4, 1.4);
      // big stock pot with steam, a pan
      const px = x + 16 + (seed % 2) * 30;
      cyl(c, px, y + 3, 8, 11, '#a7b0b5', '#59636a', 4.6);
      ell(c, '#c9b48a', px, y - 8, 6.6, 3.4);
      c.save(); c.globalCompositeOperation = 'lighter'; ell(c, 'rgba(255,120,40,0.25)', px, y + 3, 9, 4); c.restore();
      fr(c, '#2a2d30', px + 22, y - 1, 12, 2, 1); ell(c, '#3b3f43', px + 22 - (seed % 2) * 44 + 22, y + 1, 6, 4);
      for (let i = 0; i < 4; i++) {
        const ph = (t * 0.45 + i / 4 + seed * 0.13) % 1;
        c.fillStyle = `rgba(235,240,245,${0.22 * (1 - ph)})`;
        c.beginPath(); c.arc(px + Math.sin(ph * 6 + i) * 4, y - 12 - ph * 34, 4 + ph * 7, 0, 7); c.fill();
      }
      break;
    }
    case 'counter': {
      const vert = o.h > o.w;
      box(c, x + 2, y + 3, w - 4, h - 6, 14, '#bcc4c8', '#8a9297', { r: 1.5 });
      fr(c, 'rgba(255,255,255,0.22)', x + 3, y - 10, w - 6, 1);
      if (o.label === 'Serving counter') {
        const cols = ['#c9893d', '#8fa35a', '#ddd0a8', '#9a5a3a', '#e3b84f'];
        for (let i = 0; i < o.h; i++) { const py = y + i * TILE - 9; fr(c, '#6c757a', x + 7, py, 18, 22, 1.5); fr(c, '#9aa3a8', x + 8, py + 1, 16, 20, 1); fr(c, cols[i % cols.length], x + 9, py + 2, 14, 18, 2); fr(c, 'rgba(255,255,255,0.2)', x + 10, py + 3, 8, 2, 1); line(c, '#c8ced2', 0.8, x + 18, py + 6, x + 25, py + 2); }
        // sneeze guard
        fr(c, 'rgba(180,210,225,0.28)', x + 3, y - 36, 4, h - 6); fr(c, 'rgba(255,255,255,0.4)', x + 3, y - 36, 1, h - 6); fr(c, '#8a9297', x + 2, y - 37, 6, 2);
        for (let i = 0; i < 5; i++) { fr(c, 'rgba(0,0,0,0.25)', x + 9, y + h - 34 - i * 2 + 1, 15, 10, 1.5); fr(c, '#8a9a8d', x + 8, y + h - 34 - i * 2, 15, 10, 1.5); }
      } else if (vert) {
        for (let i = 0; i < o.h; i++) {
          const py = y + i * TILE - 8, k = (i + seed) % 4;
          if (k === 0) { fr(c, '#c9a77c', x + 6, py, 20, 14, 1.5); fr(c, '#e07a3a', x + 9, py + 4, 9, 2, 1); fr(c, '#e07a3a', x + 10, py + 8, 8, 2, 1); line(c, '#dfe5e8', 1, x + 14, py + 12, x + 24, py + 3); }
          else if (k === 1) { ell(c, '#9aa3a8', x + 16, py + 7, 8, 6); ell(c, '#e6dcc0', x + 16, py + 6, 6, 4); }
          else if (k === 2) { for (let j = 0; j < 3; j++) ell(c, ['#d9c27a', '#b8643a', '#e8e2c8'][j], x + 10 + j * 6, py + 6 + (j % 2) * 3, 3, 2.6); }
        }
      } else {
        fr(c, '#c9a77c', x + 10, y - 7, 22, 14, 1.5); line(c, '#dfe5e8', 1, x + 16, y + 3, x + 30, y - 4);
        for (let j = 0; j < 4; j++) ell(c, ['#d9c27a', '#b8643a', '#7da34a', '#e8e2c8'][j], x + 46 + j * 7, y - 2 + (j % 2) * 4, 3.4, 2.8);
        fr(c, '#d8cdb2', x + 74, y - 9, 14, 12, 3); fr(c, '#efe8d6', x + 75, y - 9, 12, 4, 2);
      }
      break;
    }
    case 'shelf': {
      if (o.tag === 'archive') {
        box(c, x + 3, y + 3, w - 6, h - 6, 30, '#5a4330', '#3e2d20');
        for (let i = 0; i < o.h * 4; i++) { const by = y - 26 + i * 7.5; fr(c, BOOKS[(i * 3 + seed) % BOOKS.length], x + 5, by, w - 10, 6.4, 0.8); fr(c, 'rgba(255,255,255,0.18)', x + 5, by, w - 10, 0.8); fr(c, '#efe9da', x + 12, by + 2, 8, 2); }
        fr(c, 'rgba(200,190,170,0.12)', x + 3, y - 27, w - 6, h - 6);
        break;
      }
      const tool = o.tag === 'toolrack' || o.tag === 'shedtools', ev = o.tag === 'evidence';
      const top = tool ? '#5c6064' : ev ? '#6a6f73' : '#6a4a30', front = tool ? '#43474b' : ev ? '#4d5256' : '#4b3322';
      const H = 30, bx = x + 2, by = y + 12, bw = w - 4, bd = 16;
      box(c, bx, by, bw, bd, H, top, front);
      const fy = by + bd - H; // front face top
      if (tool) {
        fr(c, '#5a4a36', bx + 2, fy + 2, bw - 4, H - 4);
        for (let yy = fy + 4; yy < fy + H - 3; yy += 3) for (let xx = bx + 4; xx < bx + bw - 3; xx += 3) fr(c, 'rgba(0,0,0,0.25)', xx, yy, 0.8, 0.8);
        const r = new RNG(seed);
        for (let i = 0; i < o.w * 3; i++) {
          const tx = bx + 7 + i * 10, k = i % 5;
          if (k === 0) { fr(c, '#8b6a48', tx, fy + 6, 2, 16); fr(c, '#8d969b', tx - 3, fy + 4, 8, 4, 1); }
          else if (k === 1) { line(c, '#a9b1b6', 2.2, tx, fy + 5, tx, fy + 20); ell(c, '#a9b1b6', tx, fy + 5, 3, 3); }
          else if (k === 2) { fr(c, '#c0392b', tx - 1, fy + 14, 4, 9, 1); line(c, '#9aa2a8', 1.2, tx + 1, fy + 14, tx + 1, fy + 5); }
          else if (k === 3) { c.fillStyle = '#b7bec2'; c.beginPath(); c.moveTo(tx - 4, fy + 6); c.lineTo(tx + 5, fy + 6); c.lineTo(tx + 5, fy + 20); c.closePath(); c.fill(); fr(c, '#8b6a48', tx + 4, fy + 5, 3, 7, 1); }
          else { fr(c, '#d98a3d', tx - 2, fy + 8, 6, 10, 1.5); fr(c, '#333', tx, fy + 18, 2, 4); }
          void r;
        }
        // toolboxes on top
        box(c, bx + 6, by - H + 2, 22, 8, 7, '#c0392b', '#8f2a20', { shadow: false });
        box(c, bx + bw - 30, by - H + 3, 18, 7, 6, '#2f4d6f', '#223a55', { shadow: false });
      } else if (ev) {
        for (let r = 0; r < 2; r++) {
          fr(c, '#3a3f43', bx + 1, fy + 13 + r * 14, bw - 2, 1.5);
          for (let i = 0; i < o.w * 2; i++) { const bxx = bx + 3 + i * 15 + (r * 5) % 7; if (bxx + 12 > bx + bw) continue; fr(c, '#a8834f', bxx, fy + 3 + r * 14, 12, 10, 0.8); fr(c, '#8a6a3e', bxx, fy + 3 + r * 14, 12, 2); fr(c, '#f4f1e8', bxx + 3, fy + 6 + r * 14, 6, 3); fr(c, '#c0392b', bxx + 3, fy + 7 + r * 14, 3, 0.8); }
        }
      } else {
        // bookshelf: three rows of spines
        fr(c, '#2a1d14', bx + 2, fy + 2, bw - 4, H - 4);
        const r = new RNG(seed + o.y);
        for (let row = 0; row < 3; row++) {
          const ry = fy + 2 + row * 9;
          let xx = bx + 3;
          while (xx < bx + bw - 5) {
            const bwid = r.range(2, 4.2), bh = r.range(5.5, 8);
            if (r.chance(0.07)) { xx += r.range(3, 7); continue; }
            const col = BOOKS[Math.floor(r.range(0, BOOKS.length))];
            fr(c, col, xx, ry + 8.4 - bh, bwid - 0.4, bh);
            fr(c, 'rgba(255,255,255,0.14)', xx, ry + 8.4 - bh, 0.6, bh);
            if (r.chance(0.3)) fr(c, 'rgba(230,200,120,0.5)', xx, ry + 8.4 - bh + 1.5, bwid - 0.4, 0.6);
            xx += bwid;
          }
          fr(c, '#5a3d27', bx + 2, ry + 8.4, bw - 4, 1.2);
        }
        if (seed % 2) { fr(c, '#7a4a2c', bx + bw - 12, by - H - 4, 8, 6, 1); ell(c, '#4f7a42', bx + bw - 8, by - H - 6, 6, 4); }
      }
      break;
    }
    case 'washer': case 'dryer': {
      box(c, x + 3, y + 10, 26, 16, 22, '#e2e6e8', '#c2c9cd', { r: 2 });
      fr(c, '#9aa4aa', x + 4, y - 11, 24, 4, 1); ell(c, '#3a3f43', x + 9, y - 9, 1.5, 1.2); ell(c, '#3a3f43', x + 14, y - 9, 1.5, 1.2); fr(c, o.kind === 'washer' ? '#7fd16a' : '#e0a43a', x + 22, y - 10, 3, 1.6);
      const cx = x + 16, cy = y + 15;
      ell(c, '#8f999f', cx, cy, 8, 7.2); ell(c, '#b6bfc4', cx, cy - 0.5, 7, 6.4);
      if (o.kind === 'washer') {
        ell(c, '#4e7d97', cx, cy, 5.6, 5);
        c.save(); c.beginPath(); c.ellipse(cx, cy, 5.6, 5, 0, 0, 7); c.clip();
        for (let i = 0; i < 3; i++) { const a = t * 5 + i * 2.1; ell(c, 'rgba(235,245,250,0.55)', cx + Math.cos(a) * 3, cy + Math.sin(a) * 2.6, 1.8, 1.4); }
        ell(c, 'rgba(160,200,220,0.5)', cx, cy + 2.5, 5.6, 2.5);
        c.restore();
      } else {
        ell(c, '#2e3438', cx, cy, 5.6, 5);
        c.save(); c.beginPath(); c.ellipse(cx, cy, 5.6, 5, 0, 0, 7); c.clip();
        for (let i = 0; i < 3; i++) { const a = t * 3 + i * 2.1; ell(c, ['#5d7f99', '#e6e3da', '#9aa9b6'][i], cx + Math.cos(a) * 2.6, cy + Math.sin(a) * 2.2, 2.6, 2); }
        c.restore();
      }
      c.strokeStyle = 'rgba(255,255,255,0.5)'; c.lineWidth = 0.7; c.beginPath(); c.ellipse(cx, cy, 6.4, 5.8, 0, Math.PI * 1.1, Math.PI * 1.6); c.stroke();
      break;
    }
    case 'workbench': {
      box(c, x + 1, y + 6, w - 2, h - 10, 15, '#a67d52', '#6b4e33', { r: 1.5 });
      for (let i = 1; i < 4; i++) fr(c, 'rgba(60,40,25,0.25)', x + 2, y - 9 + i * 4.4, w - 4, 0.6);
      fr(c, '#3a2b1e', x + 6, y + 12, 4, 12); fr(c, '#3a2b1e', x + w - 10, y + 12, 4, 12);
      fr(c, '#5a4128', x + 20, y + 12, w - 40, 8, 1); fr(c, '#9aa2a8', x + w / 2 - 4, y + 15, 8, 1.4, 0.7);
      // vice, tools, offcuts, sawdust
      fr(c, '#4d5458', x + 4, y - 14, 12, 8, 1); fr(c, '#6d767b', x + 4, y - 14, 12, 3, 1); line(c, '#9aa2a8', 1.2, x + 2, y - 8, x + 18, y - 8);
      fr(c, '#c9a77c', x + 26, y - 6, 22, 5, 0.8); fr(c, '#b8936a', x + 30, y - 1, 16, 4, 0.8);
      fr(c, '#8b6a48', x + 56, y - 5, 2.4, 10); fr(c, '#8d969b', x + 53, y - 7, 8, 3.4, 0.8);
      fr(c, '#c0392b', x + 66, y - 2, 12, 3, 1.4); line(c, '#9aa2a8', 1, x + 78, y - 0.5, x + 86, y - 0.5);
      for (let i = 0; i < 20; i++) { const r = hash2(o.x * 9 + i, o.y); fr(c, 'rgba(225,195,140,0.6)', x + 20 + r * 50, y - 8 + hash2(i, o.y) * 12, 1, 0.8); }
      break;
    }
    case 'weights': {
      shadow(c, x + 8, y + 10, 16, h - 14, 0.3);
      fr(c, '#2b2f33', x + 13, y + 14, 6, h - 18);
      fr(c, '#1f2224', x + 10, y + 12, 12, h - 20, 3); fr(c, '#383d41', x + 10, y + 10, 12, h - 22, 3); fr(c, 'rgba(255,255,255,0.12)', x + 12, y + 11, 8, 1);
      for (const px of [x + 4, x + 26]) { fr(c, '#4a5055', px, y - 12, 2.6, 24); fr(c, 'rgba(255,255,255,0.2)', px, y - 12, 0.8, 24); }
      line(c, '#b7bec2', 1.6, x - 6, y - 10, x + 38, y - 10);
      for (const px of [x - 5, x + 33]) { fr(c, '#151719', px, y - 18, 4, 16, 1.5); fr(c, '#2b2f33', px + 0.8, y - 17, 1.2, 14); }
      for (const px of [x - 1, x + 30]) fr(c, '#25292c', px, y - 15, 3, 10, 1);
      if (seed % 2) { ell(c, 'rgba(0,0,0,0.25)', x + 30, y + 52, 7, 3); ell(c, '#1b1d1f', x + 29, y + 50, 6.5, 3.2); ell(c, '#33373a', x + 29, y + 50, 2, 1); }
      break;
    }
    case 'pullup': {
      c.fillStyle = 'rgba(8,10,16,0.18)'; c.beginPath(); c.moveTo(x + 6, y + 24); c.lineTo(x + 26, y + 24); c.lineTo(x + 56, y + 46); c.lineTo(x + 36, y + 46); c.closePath(); c.fill();
      for (const px of [x + 4, x + 26]) { ell(c, 'rgba(0,0,0,0.3)', px + 1.5, y + 24, 4, 1.6); fr(c, '#4a5055', px, y - 30, 3, 54); fr(c, 'rgba(255,255,255,0.2)', px, y - 30, 1, 54); }
      fr(c, '#5c6266', x + 4, y - 31, 25, 3); fr(c, 'rgba(255,255,255,0.25)', x + 4, y - 31, 25, 0.8);
      break;
    }
    case 'hoop': {
      const right = o.x > 67, dir = right ? -1 : 1;
      const px = x + (right ? 26 : 6), bx = x + (right ? 20 : 12), rx = x + (right ? 11 : 21);
      c.fillStyle = 'rgba(8,10,16,0.2)'; c.beginPath(); c.moveTo(px - 2, y + 24); c.lineTo(px + 2, y + 24); c.lineTo(px + 40, y + 50); c.lineTo(px + 34, y + 52); c.closePath(); c.fill();
      ell(c, 'rgba(8,10,16,0.25)', rx + 20, y + 36, 7, 3);
      ell(c, 'rgba(0,0,0,0.35)', px + 1.5, y + 24, 5, 2);
      fr(c, '#3f4549', px - 1.5, y - 40, 3.4, 64); fr(c, 'rgba(255,255,255,0.18)', px - 1.5, y - 40, 1, 64);
      line(c, '#3f4549', 2.2, px, y - 38, bx, y - 40);
      fr(c, '#d9dcdc', bx - 3, y - 56, 6, 34, 1); fr(c, '#f2f2ee', bx - 2.2, y - 55, 4.4, 32, 0.8); fr(c, '#c0392b', bx - 1, y - 46, 2.2, 12);
      // rim + net
      c.strokeStyle = '#d0601e'; c.lineWidth = 1.6; c.beginPath(); c.ellipse(rx, y - 40, 6, 3, 0, 0, 7); c.stroke();
      c.strokeStyle = 'rgba(240,240,235,0.75)'; c.lineWidth = 0.6;
      for (let i = -2; i <= 2; i++) { c.beginPath(); c.moveTo(rx + i * 2.6, y - 39); c.lineTo(rx + i * 1.4, y - 30); c.stroke(); }
      line(c, 'rgba(240,240,235,0.6)', 0.5, rx - 4.5, y - 35, rx + 4.5, y - 35); line(c, 'rgba(240,240,235,0.6)', 0.5, rx - 3, y - 31, rx + 3, y - 31);
      void dir;
      break;
    }
    case 'locker': {
      box(c, x + 1.5, y + 10, 29, 14, 42, '#7f8c95', '#5c6871', { r: 1 });
      const fy = y + 24 - 42;
      fr(c, 'rgba(0,0,0,0.3)', x + 16, fy + 1, 0.8, 40);
      for (const dx of [0, 14.5]) {
        for (let i = 0; i < 4; i++) fr(c, '#3a444b', x + 5 + dx, fy + 4 + i * 2.2, 8, 1);
        fr(c, '#c9ced1', x + 12 + dx, fy + 20, 1.4, 5, 0.6);
        fr(c, '#e6e1d3', x + 6 + dx, fy + 30, 5, 3);
      }
      fr(c, 'rgba(255,255,255,0.08)', x + 2, fy, 3, 42);
      break;
    }
    case 'cabinet': {
      if (o.tag === 'medcab') {
        box(c, x + 4, y + 3, 24, h - 6, 30, '#e6ecee', '#b9c4c8');
        fr(c, '#c0392b', x + 13, y - 22, 6, 18); fr(c, '#c0392b', x + 7, y - 16, 18, 6);
        const fy = y + h - 3 - 30;
        fr(c, 'rgba(150,190,210,0.5)', x + 6, fy + 3, 20, 22, 1);
        for (let i = 0; i < 6; i++) fr(c, ['#d9a64a', '#8fb8d0', '#f4f1e8', '#c0392b'][i % 4], x + 8 + (i % 3) * 6, fy + 5 + Math.floor(i / 3) * 10, 3.4, 7, 1);
        fr(c, 'rgba(255,255,255,0.35)', x + 6, fy + 3, 2, 22);
        break;
      }
      box(c, x + 5, y + 4, 22, h - 8, 28, '#8f9486', '#6b7063', { r: 1 });
      const fy = y + h - 4 - 28;
      for (let i = 0; i < 3; i++) { fr(c, 'rgba(0,0,0,0.25)', x + 6, fy + 9 + i * 9, 20, 0.8); fr(c, '#c9ced1', x + 13, fy + 4 + i * 9, 6, 1.6, 0.8); fr(c, '#e6e1d3', x + 14, fy + 6.5 + i * 9, 4, 1.4); }
      fr(c, '#efe9da', x + 9, y - 20, 12, 9); fr(c, '#e2dbc6', x + 11, y - 22, 12, 9);
      break;
    }
    case 'shower': {
      c.fillStyle = 'rgba(150,195,215,0.16)'; c.beginPath(); c.ellipse(x + 2, y + 18, 22, 12, 0, 0, 7); c.fill();
      c.fillStyle = 'rgba(255,255,255,0.10)'; c.beginPath(); c.ellipse(x - 2, y + 15, 10, 4, -0.2, 0, 7); c.fill();
      break;
    }
    case 'medbed': {
      const bx = x + 3, by = y + 6, bw = w - 6, bd = h - 12;
      shadow(c, bx, by, bw, bd, 0.28);
      for (const px of [bx + 3, bx + bw - 6]) ell(c, '#2a2d30', px + 1, by + bd, 2, 1.4);
      box(c, bx, by, bw, bd, 11, '#cfd8dc', '#9aa8ae', { shadow: false });
      fr(c, '#f4f6f4', bx + 2, by - 13, bw - 4, bd - 2, 3);
      fr(c, '#eef0ea', bx + 3, by - 12, 13, bd - 5, 4); line(c, '#cfd3cb', 0.6, bx + 6, by - 4, bx + 13, by - 4);
      fr(c, '#7fa9bd', bx + 18, by - 13, bw - 20, bd - 2, 2); fr(c, '#9cc3d4', bx + 18, by - 13, bw - 20, bd - 4, 2); fr(c, '#f4f6f4', bx + 18, by - 13, 3.5, bd - 3, 1);
      line(c, 'rgba(70,110,130,0.5)', 0.7, bx + 26, by - 9, bx + 40, by - 6, bx + 54, by - 8);
      // rails
      fr(c, '#8f9aa0', bx + 18, by - 15, bw - 22, 1.6, 0.8); fr(c, '#8f9aa0', bx + 18, by + bd - 13, bw - 22, 1.6, 0.8);
      // IV stand at the head
      ell(c, 'rgba(0,0,0,0.3)', x + 1, y + 24, 5, 1.8); fr(c, '#9aa3a8', x, y - 28, 1.6, 52); line(c, '#9aa3a8', 1, x - 4, y - 28, x + 5, y - 28);
      fr(c, 'rgba(215,235,240,0.75)', x - 4, y - 27, 5, 9, 1.5); fr(c, 'rgba(240,248,250,0.8)', x - 4, y - 27, 5, 2, 1); line(c, 'rgba(220,235,240,0.6)', 0.5, x - 1.5, y - 18, x + 2, y - 2, x + 6, y - 4);
      break;
    }
    case 'lamppost': {
      if (dayl > 0.3) { c.fillStyle = `rgba(8,10,16,${0.18 * dayl})`; c.beginPath(); c.moveTo(x + 14, y + 24); c.lineTo(x + 18, y + 24); c.lineTo(x + 66, y + 60); c.lineTo(x + 60, y + 62); c.closePath(); c.fill(); }
      ell(c, 'rgba(0,0,0,0.3)', x + 17, y + 25, 7, 3);
      fr(c, '#2c3034', x + 12, y + 20, 8, 5, 1.5);
      fr(c, '#41474c', x + 14.5, y - 50, 3.2, 72); fr(c, 'rgba(255,255,255,0.18)', x + 14.5, y - 50, 1, 72);
      fr(c, '#2c3034', x + 6, y - 54, 20, 3, 1);
      for (const hx of [x + 4, x + 18]) {
        fr(c, '#25292c', hx, y - 58, 10, 7, 1.5);
        fr(c, night ? '#fff3cf' : '#a9b0b5', hx + 1, y - 52, 8, 2, 1);
      }
      if (night) { c.save(); c.globalCompositeOperation = 'lighter'; const gr = c.createRadialGradient(x + 16, y - 50, 0, x + 16, y - 50, 22); gr.addColorStop(0, 'rgba(255,236,190,0.55)'); gr.addColorStop(1, 'rgba(255,236,190,0)'); c.fillStyle = gr; c.fillRect(x - 6, y - 72, 44, 44); c.restore(); }
      break;
    }
    case 'plant': drawPlant(c, x, y, seed); break;
    case 'crate': {
      if (o.tag === 'uniformBasket') {
        shadow(c, x + 4, y + 10, 24, 16);
        fr(c, '#8a7552', x + 4, y + 4, 24, 22, 3); fr(c, '#a68d62', x + 4, y + 2, 24, 18, 3);
        for (let i = 0; i < 6; i++) fr(c, 'rgba(70,55,35,0.35)', x + 5, y + 4 + i * 3, 22, 0.7);
        fr(c, '#5a4a32', x + 6, y + 3, 20, 4, 1.5);
        fr(c, '#1b2438', x + 7, y - 2, 18, 8, 2); fr(c, '#26334d', x + 8, y - 4, 16, 7, 2); fr(c, '#c9a54a', x + 14, y - 2, 4, 1.5);
        ell(c, '#1b2438', x + 20, y - 6, 4, 2.6); ell(c, '#26334d', x + 20, y - 7, 3.4, 2);
        break;
      }
      if (o.tag === 'scrap') {
        box(c, x + 4, y + 10, 24, 16, 16, '#5d666b', '#434a4f');
        for (let i = 0; i < 6; i++) { const r = hash2(i, o.x); c.save(); c.translate(x + 9 + r * 14, y - 3 + hash2(o.y, i) * 6); c.rotate(r * 3); fr(c, ['#9aa2a8', '#b07a4a', '#7d868c'][i % 3], -4, -1, 8, 2.2, 0.6); c.restore(); }
        break;
      }
      box(c, x + 4, y + 9, 24, 17, 18, '#b08a5c', '#7f6040', { r: 1 });
      for (let i = 1; i < 4; i++) fr(c, 'rgba(70,50,30,0.35)', x + 4, y - 9 + i * 4.2, 24, 0.6);
      const fy = y + 26 - 18;
      line(c, 'rgba(70,50,30,0.5)', 1.2, x + 5, fy + 1, x + 27, fy + 17); fr(c, 'rgba(70,50,30,0.35)', x + 4, fy + 8, 24, 1);
      if (o.label === 'Food crate') for (let i = 0; i < 4; i++) ell(c, ['#8fb04a', '#c9a35a', '#8fb04a', '#d0c49a'][i], x + 10 + (i % 2) * 10, y - 6 + Math.floor(i / 2) * 6, 4, 3);
      else { text(c, 'GPS', x + 16, fy + 11, 5, 'rgba(40,30,20,0.5)'); }
      break;
    }
    case 'barrel': {
      box(c, x + 6, y + 8, 20, 18, 22, '#3f6650', '#2e4c3b', { r: 2.5 });
      fr(c, '#355a45', x + 5, y - 15, 22, 5, 2); fr(c, 'rgba(255,255,255,0.14)', x + 6, y - 15, 20, 1);
      ell(c, '#1b1d1f', x + 9, y + 26, 2.6, 2); ell(c, '#1b1d1f', x + 23, y + 26, 2.6, 2);
      fr(c, 'rgba(255,255,255,0.5)', x + 13, y + 10, 6, 6, 1);
      break;
    }
    case 'tower': drawTower(c, x, y, w, h, t, dayl); break;
    case 'cart': {
      shadow(c, x + 4, y + 10, 24, 16);
      for (const px of [x + 6, x + 25]) { ell(c, '#1b1d1f', px, y + 26, 2.4, 1.6); }
      fr(c, '#7d868c', x + 4, y + 22, 24, 2);
      box(c, x + 3, y + 8, 26, 16, 18, '#4a4f44', '#c2b99f', { shadow: false, r: 2 });
      fr(c, '#d2c9ad', x + 3, y + 6, 26, 2);
      // heap of linen
      for (let i = 0; i < 5; i++) ell(c, i % 2 ? '#e6e3da' : '#d5d2c8', x + 8 + i * 4, y - 12 + (i % 2) * 3, 6, 4.5);
      ell(c, '#9fb3c4', x + 20, y - 15, 5, 3);
      break;
    }
    case 'phone': {
      ell(c, 'rgba(0,0,0,0.3)', x + 17, y + 24, 7, 2.6);
      fr(c, '#3a4045', x + 14, y + 4, 4, 20);
      box(c, x + 8, y + 2, 16, 7, 18, '#4a5258', '#2c3236', { shadow: false });
      const fy = y + 9 - 18;
      fr(c, '#9aa3a8', x + 11, fy + 3, 10, 6, 0.8); for (let i = 0; i < 9; i++) fr(c, '#3a4045', x + 12 + (i % 3) * 3, fy + 4 + Math.floor(i / 3) * 1.8, 1.6, 1.2);
      fr(c, '#151719', x + 4, fy + 1, 4, 11, 1.5); line(c, '#151719', 0.7, x + 6, fy + 12, x + 7, fy + 15, x + 9, fy + 13);
      fr(c, '#c9a54a', x + 12, fy + 12, 8, 1.6);
      break;
    }
    case 'mailbox': {
      box(c, x + 8, y + 10, 16, 14, 22, '#2f5c8f', '#244a74', { r: 3 });
      fr(c, '#151719', x + 11, y + 24 - 22 + 4, 10, 1.6); fr(c, '#e6e1d3', x + 12, y + 24 - 22 + 9, 8, 4);
      break;
    }
    case 'safe': {
      box(c, x + 4, y + 9, 24, 17, 24, '#41464a', '#2b2f32', { r: 1.5 });
      const fy = y + 26 - 24;
      ell(c, '#151719', x + 13, fy + 11, 5.2, 5.2); ell(c, '#b8bec2', x + 13, fy + 11, 4.2, 4.2); ell(c, '#6d767b', x + 13, fy + 11, 1.6, 1.6);
      for (let i = 0; i < 8; i++) { const a = i * 0.785; fr(c, '#2b2f32', x + 13 + Math.cos(a) * 3.4, fy + 11 + Math.sin(a) * 3.4, 0.6, 0.6); }
      fr(c, '#b8bec2', x + 21, fy + 6, 2, 10, 1); fr(c, '#b89a4e', x + 7, fy + 19, 12, 2);
      break;
    }
    case 'tv': {
      if (o.tag === 'cctv') {
        box(c, x + 1, y + 12, 30, 12, 12, '#5c646a', '#3e454a');
        const fy = y + 12 - 12 - 22;
        fr(c, '#151719', x + 2, fy, 28, 22, 1);
        for (let i = 0; i < 4; i++) {
          const mx = x + 3.5 + (i % 2) * 13, my = fy + 1.5 + Math.floor(i / 2) * 10;
          const fl = 0.75 + Math.sin(t * 9 + i * 2) * 0.08;
          fr(c, `rgba(${100 * fl},${135 * fl},${150 * fl},1)`, mx, my, 12, 9);
          fr(c, 'rgba(0,0,0,0.25)', mx, my + ((t * 14 + i * 3) % 9), 12, 1);
          fr(c, 'rgba(255,255,255,0.12)', mx + 2 + i, my + 3, 4, 3);
          if (Math.floor(t * 2 + i) % 2) fr(c, '#e04a3a', mx + 10, my + 1, 1, 1);
        }
        break;
      }
      shadow(c, x + 4, y + 12, 24, 12, 0.3);
      fr(c, '#2a2d30', x + 6, y + 14, 3, 12); fr(c, '#2a2d30', x + 23, y + 14, 3, 12);
      box(c, x + 4, y + 10, 24, 6, 10, '#3b3f43', '#2a2d30', { shadow: false });
      box(c, x + 2, y + 8, 28, 5, 22, '#26292c', '#1b1d1f', { shadow: false, r: 1.5 });
      const fy = y + 13 - 22;
      const k = Math.sin(t * 7) * 0.5 + 0.5, k2 = Math.sin(t * 2.3 + 1) * 0.5 + 0.5;
      fr(c, `rgb(${90 + k * 50},${120 + k2 * 40},${150 + k * 30})`, x + 4, fy + 2, 24, 17, 1);
      fr(c, `rgba(${200 * k2},${150},${90},0.35)`, x + 6, fy + 10, 10 + k * 6, 7);
      fr(c, 'rgba(255,255,255,0.12)', x + 4, fy + 2, 24, 3);
      if (dayl < 0.5) { c.save(); c.globalCompositeOperation = 'lighter'; const gr = c.createRadialGradient(x + 16, fy + 20, 0, x + 16, fy + 20, 34); gr.addColorStop(0, 'rgba(120,160,220,0.25)'); gr.addColorStop(1, 'rgba(120,160,220,0)'); c.fillStyle = gr; c.fillRect(x - 18, fy - 14, 68, 68); c.restore(); }
      break;
    }
    case 'boat': drawFerry(c, x, y, w, h, t); break;
    case 'garden': {
      for (let j = 0; j < o.h; j++) {
        const by = y + j * TILE + 6;
        fr(c, 'rgba(0,0,0,0.25)', x + 2, by + 2, w - 3, 22, 2);
        fr(c, '#6b4e33', x + 1, by, w - 2, 21, 2); fr(c, '#4f3a28', x + 3, by + 2, w - 6, 17, 1.5);
        for (let i = 0; i < 18; i++) fr(c, 'rgba(120,90,60,0.6)', x + 4 + hash2(i, j) * (w - 8), by + 3 + hash2(j, i) * 15, 1.2, 0.8);
        const kind = (j + seed) % 3;
        for (let i = 0; i < o.w * 2; i++) {
          const px = x + 10 + i * 16, py = by + 10;
          if (kind === 0) { for (let k = 0; k < 5; k++) ell(c, k % 2 ? '#7fae4e' : '#9cc463', px + Math.cos(k * 1.3) * 3, py + Math.sin(k * 1.3) * 2.4, 3.4, 2.6); ell(c, '#b6d67a', px, py, 1.8, 1.4); }
          else if (kind === 1) { fr(c, '#8b6a48', px, py - 12, 1.2, 16); for (let k = 0; k < 4; k++) ell(c, '#4f7a3a', px + (k % 2 ? 3 : -3), py - 8 + k * 3, 3, 2); if (i % 2) ell(c, '#c4452f', px + 2, py - 2, 2, 2); }
          else { for (let k = 0; k < 4; k++) line(c, '#6f9a45', 0.8, px, py + 2, px - 3 + k * 2, py - 5); }
        }
      }
      break;
    }
    case 'drain': {
      fr(c, '#3e4246', x + 4, y + 4, 24, 24, 1.5); fr(c, '#121416', x + 7, y + 7, 18, 18);
      for (let i = 0; i < 5; i++) fr(c, '#5d6266', x + 7, y + 8 + i * 3.6, 18, 1.6);
      fr(c, 'rgba(140,80,40,0.25)', x + 9, y + 9, 8, 14);
      fr(c, 'rgba(255,255,255,0.12)', x + 4, y + 4, 24, 0.8);
      break;
    }
    default: box(c, x + 4, y + 4, w - 8, h - 8, 8, '#777', '#555');
  }
}

function drawPlant(c: C, x: number, y: number, seed: number) {
  shadow(c, x + 9, y + 18, 14, 8, 0.3);
  fr(c, '#7b4a2c', x + 10, y + 12, 12, 13, 2); fr(c, '#965c37', x + 9, y + 10, 14, 4, 1.5); ell(c, '#3a2a1e', x + 16, y + 11, 6, 1.6);
  const r = new RNG(seed);
  for (let i = 0; i < 9; i++) {
    const a = -Math.PI / 2 + (i - 4) * 0.36 + r.range(-0.1, 0.1), len = r.range(10, 16);
    c.fillStyle = i % 2 ? '#3f6b3a' : '#4f8247';
    c.save(); c.translate(x + 16, y + 10); c.rotate(a); c.beginPath(); c.ellipse(len / 2, 0, len / 2, 2.6, 0, 0, 7); c.fill(); c.restore();
  }
  ell(c, 'rgba(255,255,255,0.12)', x + 13, y - 2, 3, 1.4);
}

function drawTower(c: C, x: number, y: number, w: number, h: number, t: number, dayl: number) {
  const night = dayl < 0.5;
  // long shadow toward the lower right
  c.fillStyle = `rgba(8,10,16,${0.12 + dayl * 0.1})`;
  c.beginPath(); c.moveTo(x + 6, y + h - 4); c.lineTo(x + w - 4, y + h - 4); c.lineTo(x + w + 64, y + h + 50); c.lineTo(x + 50, y + h + 58); c.closePath(); c.fill();
  shadow(c, x + 4, y + 6, w - 8, h - 10, 0.3);
  // legs + cross bracing + ladder
  const legs = [[x + 8, y + 10], [x + w - 11, y + 10], [x + 8, y + h - 6], [x + w - 11, y + h - 6]];
  const top = y - 62;
  for (const [lx, ly] of legs) { fr(c, '#3c4044', lx, top + 20, 3.4, ly - top - 20); fr(c, 'rgba(255,255,255,0.15)', lx, top + 20, 1, ly - top - 20); }
  c.strokeStyle = '#3c4044'; c.lineWidth = 1.2;
  for (let k = 0; k < 3; k++) { const y0 = top + 26 + k * 22, y1 = y0 + 22; c.beginPath(); c.moveTo(x + 9.5, y0 + 40); c.lineTo(x + w - 9.5, y1 + 40); c.moveTo(x + w - 9.5, y0 + 40); c.lineTo(x + 9.5, y1 + 40); c.stroke(); }
  for (let i = 0; i < 9; i++) fr(c, '#565b60', x + w / 2 - 5, y + h - 10 - i * 9, 10, 1.4);
  line(c, '#565b60', 1.2, x + w / 2 - 5, y + h - 8, x + w / 2 - 5, top + 30); line(c, '#565b60', 1.2, x + w / 2 + 5, y + h - 8, x + w / 2 + 5, top + 30);
  // cabin
  const cx0 = x - 4, cw = w + 8, cy = top + 22;
  box(c, cx0, cy - 4, cw, 30, 34, '#6c6f71', '#55595c', { shadow: false, r: 1 });
  const fy = cy + 26 - 34;
  // windows
  fr(c, '#2b3a44', cx0 + 4, fy + 4, cw - 8, 15, 1);
  fr(c, night ? 'rgba(255,214,140,0.75)' : 'rgba(150,185,205,0.55)', cx0 + 5, fy + 5, cw - 10, 13);
  if (!night) { c.fillStyle = 'rgba(255,255,255,0.22)'; c.beginPath(); c.moveTo(cx0 + 10, fy + 5); c.lineTo(cx0 + 20, fy + 5); c.lineTo(cx0 + 12, fy + 18); c.lineTo(cx0 + 5, fy + 18); c.closePath(); c.fill(); }
  for (let i = 1; i < 4; i++) fr(c, '#4a4e51', cx0 + 4 + i * (cw - 8) / 4, fy + 4, 1.6, 15);
  // guard silhouette
  ell(c, '#1b2438', cx0 + cw * 0.62, fy + 11, 3.2, 3.2); fr(c, '#1b2438', cx0 + cw * 0.62 - 4, fy + 13, 8, 6, 2);
  // railing ring
  fr(c, '#3c4044', cx0 - 3, fy + 22, cw + 6, 2); for (let i = 0; i <= 8; i++) fr(c, '#3c4044', cx0 - 3 + i * (cw + 6) / 8, fy + 16, 1, 7);
  // roof
  c.fillStyle = '#2f3336'; c.beginPath(); c.moveTo(cx0 - 6, cy - 38); c.lineTo(cx0 + cw + 6, cy - 38); c.lineTo(cx0 + cw + 2, cy - 31); c.lineTo(cx0 - 2, cy - 31); c.closePath(); c.fill();
  fr(c, '#44494d', cx0 - 6, cy - 46, cw + 12, 9, 1.5); fr(c, 'rgba(255,255,255,0.12)', cx0 - 6, cy - 46, cw + 12, 1);
  // searchlight housing
  fr(c, '#1f2224', x + w / 2 - 5, cy - 54, 10, 8, 2); ell(c, night ? '#fffbe8' : '#9aa3a8', x + w / 2, cy - 50, 3.2, 2.4);
  if (night) { c.save(); c.globalCompositeOperation = 'lighter'; const gr = c.createRadialGradient(x + w / 2, fy + 10, 0, x + w / 2, fy + 10, 46); gr.addColorStop(0, 'rgba(255,210,140,0.35)'); gr.addColorStop(1, 'rgba(255,210,140,0)'); c.fillStyle = gr; c.fillRect(x - 40, fy - 36, w + 80, 92); c.restore(); }
  void t;
}

function drawFerry(c: C, x: number, y: number, w: number, h: number, t: number) {
  const bob = Math.sin(t * 1.3) * 0.8;
  // wake ripples
  for (let i = 0; i < 3; i++) {
    const ph = (t * 0.4 + i / 3) % 1;
    c.strokeStyle = `rgba(220,235,240,${0.25 * (1 - ph)})`; c.lineWidth = 1.2;
    c.beginPath(); c.ellipse(x + w / 2, y + h / 2 + 4, w / 2 + 6 + ph * 14, h / 2 + 2 + ph * 8, 0, 0, 7); c.stroke();
  }
  c.save(); c.translate(0, bob);
  ell(c, 'rgba(5,15,25,0.4)', x + w / 2 + 4, y + h / 2 + 8, w / 2 + 2, h / 2 - 2);
  const hull = (ox: number, oy: number, col: string) => { c.fillStyle = col; c.beginPath(); c.moveTo(x + 4 + ox, y + 6 + oy); c.lineTo(x + w - 24 + ox, y + 6 + oy); c.quadraticCurveTo(x + w + 4 + ox, y + h / 2 + oy, x + w - 24 + ox, y + h - 6 + oy); c.lineTo(x + 4 + ox, y + h - 6 + oy); c.quadraticCurveTo(x - 2 + ox, y + h / 2 + oy, x + 4 + ox, y + 6 + oy); c.closePath(); c.fill(); };
  hull(0, 4, '#8a2a2a'); hull(0, 1, '#e9e5da'); hull(0, -6, '#d9d4c7');
  c.fillStyle = '#b8b2a2'; c.beginPath(); c.moveTo(x + 8, y + 3); c.lineTo(x + w - 26, y + 3); c.quadraticCurveTo(x + w - 6, y + h / 2 - 6, x + w - 26, y + h - 15); c.lineTo(x + 8, y + h - 15); c.closePath(); c.fill();
  // cabin
  box(c, x + 24, y + 8, 48, h - 26, 16, '#f2efe6', '#cfc9ba', { shadow: false, r: 2 });
  fr(c, '#2d4a5a', x + 27, y + 8 + h - 26 - 16 + 3, 42, 6, 1); for (let i = 1; i < 5; i++) fr(c, '#cfc9ba', x + 27 + i * 8.4, y + h - 31, 1, 6);
  fr(c, 'rgba(255,255,255,0.3)', x + 28, y + h - 31, 10, 2);
  fr(c, '#8a2a2a', x + 60, y - 6, 6, 8, 1); fr(c, '#1b1d1f', x + 60, y - 8, 6, 2);
  // rails, life ring
  c.strokeStyle = 'rgba(80,80,80,0.6)'; c.lineWidth = 0.6; c.beginPath(); c.moveTo(x + 8, y + 1); c.lineTo(x + w - 26, y + 1); c.stroke();
  c.strokeStyle = '#e0602c'; c.lineWidth = 2; c.beginPath(); c.ellipse(x + 16, y + h - 20, 4, 3, 0, 0, 7); c.stroke();
  c.font = '600 6px Oswald, sans-serif'; c.fillStyle = '#2d4a5a'; c.textAlign = 'left'; c.fillText('GREYWATER', x + 80, y + h - 10);
  c.restore();
}

// ───────────────────────── upright decorations ─────────────────────────
export function drawDeco(c: C, d: Deco, t: number, dayl: number) {
  const x = d.x * TILE, y = d.y * TILE, w = d.w * TILE, h = d.h * TILE;
  const r = new RNG(d.seed * 13 + 5);
  const night = dayl < 0.5;
  switch (d.kind) {
    case 'footlocker': box(c, x + 5, y + 12, 22, 12, 10, '#5e6a55', '#454f3f', { r: 1.5 }); fr(c, '#b8bec2', x + 14, y + 16, 4, 3, 0.8); fr(c, 'rgba(0,0,0,0.25)', x + 5, y + 6, 22, 0.8); break;
    case 'trash': cyl(c, x + 16, y + 24, 7, 15, '#5d666b', '#2a2e31'); for (let i = 0; i < 3; i++) fr(c, 'rgba(0,0,0,0.18)', x + 9, y + 13 + i * 4, 14, 0.8); ell(c, '#e6e1d3', x + 15, y + 9, 2.4, 1.2); ell(c, '#c9893d', x + 18, y + 10, 1.6, 1); break;
    case 'cooler': box(c, x + 9, y + 14, 14, 10, 18, '#dfe4e6', '#b7bfc3'); cyl(c, x + 16, y - 4, 5.5, 11, 'rgba(120,170,210,0.8)', 'rgba(170,205,230,0.9)'); fr(c, '#3a7fb8', x + 14, y + 8, 4, 2, 1); break;
    case 'sacks': for (let i = 0; i < 3; i++) { const sx = x + 4 + i * 8 + (i === 2 ? -4 : 0), sy = y + 18 - (i === 2 ? 8 : 0); ell(c, 'rgba(0,0,0,0.25)', sx + 8, sy + 8, 9, 4); fr(c, '#a48b62', sx, sy - 6, 16, 14, 6); fr(c, '#bda27a', sx + 1, sy - 6, 14, 10, 6); fr(c, '#8a744f', sx + 6, sy - 8, 4, 3, 1); } text(c, 'FLOUR', x + 16, y + 16, 4.5, 'rgba(80,60,40,0.6)'); break;
    case 'mop': cyl(c, x + 14, y + 24, 7, 10, '#d9b23a', '#5d7a88'); line(c, '#8b6a48', 1.6, x + 15, y + 14, x + 24, y - 16); ell(c, '#d8d2c0', x + 15, y + 14, 4, 2); break;
    case 'coffee': {
      box(c, x + 2, y + 12, w - 4, 14, 16, '#7a6a5a', '#5a4c40', { r: 1 });
      const ty = y + 12 - 16;
      box(c, x + 8, ty + 8, 16, 9, 16, '#2a2d30', '#1d2022', { shadow: false });
      fr(c, '#e04a3a', x + 20, ty - 5, 1.6, 1.6); cyl(c, x + 16, ty + 15, 4, 5, 'rgba(60,40,30,0.85)', '#1d2022');
      fr(c, '#e8a3a8', x + 34, ty + 2, 16, 10, 1); fr(c, '#f3d6c6', x + 35, ty + 3, 14, 3);
      cyl(c, x + 54, ty + 10, 2.6, 5, '#e6e0d0', '#4a3424'); cyl(c, x + 28, ty + 12, 2.6, 5, '#5d7f99', '#4a3424');
      for (let i = 0; i < 3; i++) { const ph = (t * 0.4 + i / 3) % 1; c.fillStyle = `rgba(240,240,240,${0.18 * (1 - ph)})`; c.beginPath(); c.arc(x + 16 + Math.sin(ph * 5) * 2, ty - 2 - ph * 14, 2 + ph * 3, 0, 7); c.fill(); }
      break;
    }
    case 'flag': {
      ell(c, 'rgba(0,0,0,0.3)', x + 16, y + 24, 6, 2.4); fr(c, '#3a2a18', x + 12, y + 20, 8, 5, 1.5);
      fr(c, '#b89a4e', x + 15, y - 46, 2, 68); ell(c, '#d8bf6a', x + 16, y - 47, 2.4, 2.4);
      const fl = (k: number) => Math.sin(t * 1.6 + k) * 1.2;
      c.fillStyle = '#2c3a5e'; c.beginPath(); c.moveTo(x + 17, y - 42); c.quadraticCurveTo(x + 22, y - 40 + fl(0), x + 25, y - 42 + fl(1)); c.lineTo(x + 24, y - 14 + fl(2)); c.quadraticCurveTo(x + 21, y - 12, x + 17, y - 14); c.closePath(); c.fill();
      fr(c, 'rgba(0,0,0,0.25)', x + 20, y - 40, 1, 26); fr(c, '#c9a54a', x + 18, y - 34, 4, 4, 2);
      break;
    }
    case 'sofa': {
      box(c, x + 2, y + 6, w - 4, 20, 9, '#4a2f24', '#36211a', { r: 3 });
      box(c, x + 2, y + 2, w - 4, 7, 20, '#553629', '#3e271e', { shadow: false, r: 3 });
      for (let i = 0; i < 3; i++) { fr(c, '#6a4434', x + 7 + i * (w - 14) / 3, y - 3, (w - 14) / 3 - 1.5, 14, 3); fr(c, 'rgba(255,255,255,0.10)', x + 8 + i * (w - 14) / 3, y - 3, (w - 14) / 3 - 3, 1.2); }
      box(c, x, y + 4, 7, 20, 13, '#5a3a2c', '#3e271e', { shadow: false, r: 3 }); box(c, x + w - 7, y + 4, 7, 20, 13, '#5a3a2c', '#3e271e', { shadow: false, r: 3 });
      break;
    }
    case 'ctable': box(c, x + 2, y + 4, w - 4, h - 6, 8, '#6e4433', '#4b2c21', { r: 2 }); fr(c, '#efe9da', x + 8, y - 3, 10, 8); fr(c, '#c0392b', x + 9, y - 2, 8, 2); break;
    case 'bookpile': for (let i = 0; i < 5; i++) { const bw = 18 - i * 1.5 + r.range(-2, 2); fr(c, 'rgba(0,0,0,0.2)', x + 8 + 1, y + 22 - i * 3.4 + 1, bw, 6, 1); fr(c, BOOKS[(i + d.seed) % BOOKS.length], x + 8 + r.range(-1.5, 1.5), y + 20 - i * 3.4, bw, 6, 1); fr(c, '#e9e3d2', x + 9, y + 24 - i * 3.4, bw - 3, 1.2); } break;
    case 'bookcart': {
      shadow(c, x + 4, y + 12, 24, 12); for (const px of [x + 6, x + 26]) ell(c, '#1b1d1f', px, y + 25, 2.2, 1.5);
      box(c, x + 3, y + 10, 26, 12, 14, '#6e5136', '#4e3a26', { shadow: false });
      for (let i = 0; i < 8; i++) fr(c, BOOKS[(i * 3 + d.seed) % BOOKS.length], x + 4 + i * 3, y - 10 + r.range(0, 3), 2.6, 9);
      break;
    }
    case 'curtain': {
      fr(c, '#9aa3a8', x, y - 34, w, 1.6);
      for (let i = 0; i < w / 4; i++) { const k = Math.sin(i * 1.7 + d.seed) * 1.5; fr(c, i % 2 ? '#a9c7bc' : '#bcd6cb', x + i * 4, y - 32, 4.2, 44 + k); }
      fr(c, 'rgba(255,255,255,0.15)', x, y - 32, w, 2); fr(c, 'rgba(0,0,0,0.12)', x, y + 6, w, 6);
      ell(c, 'rgba(8,10,16,0.2)', x + w / 2 + 3, y + 14, w / 2, 3);
      break;
    }
    case 'trolley': {
      shadow(c, x + 6, y + 12, 20, 12); for (const px of [x + 8, x + 24]) ell(c, '#1b1d1f', px, y + 25, 2, 1.4);
      box(c, x + 5, y + 10, 22, 12, 18, '#dfe6e8', '#aab6ba', { shadow: false });
      for (let i = 0; i < 3; i++) fr(c, '#8f9aa0', x + 7, y + 22 - 18 + 4 + i * 5, 18, 0.8);
      fr(c, '#c0392b', x + 9, y - 12, 6, 5, 1); fr(c, '#f4f1e8', x + 17, y - 12, 6, 6, 1); fr(c, '#8fb8d0', x + 12, y - 6, 4, 3, 1);
      break;
    }
    case 'bucket': cyl(c, x + 16, y + 22, 6, 9, '#8d969b', '#3a3020'); fr(c, 'rgba(255,255,255,0.2)', x + 11, y + 13, 1.2, 9); break;
    case 'boxes': {
      const n = 2 + (d.seed % 2);
      for (let i = 0; i < n; i++) {
        const bx = x + 4 + (i === 2 ? 5 : 0) + (i === 1 ? 2 : 0), by = y + 24 - (i === 2 ? 16 : 0) - (i === 1 ? -0 : 0), bw = i === 1 ? 14 : 20;
        box(c, i === 1 ? x + 16 : bx, by - 12, bw, 12, 14, '#c29a68', '#9c784e', { r: 1, shadow: i === 0 ? 0.3 : 0.12 });
        fr(c, 'rgba(230,215,180,0.7)', (i === 1 ? x + 16 : bx) + bw / 2 - 1.5, by - 26, 3, 12);
      }
      break;
    }
    case 'crates2': box(c, x + 3, y + 8, 26, 18, 16, '#9a7a50', '#6f5536'); box(c, x + 7, y - 6, 18, 12, 12, '#a8875a', '#7f6040', { shadow: 0.1 }); line(c, 'rgba(60,40,25,0.5)', 1, x + 4, y + 10, x + 28, y + 24); break;
    case 'linen': for (let i = 0; i < 6; i++) ell(c, i % 3 === 0 ? '#9fb3c4' : i % 2 ? '#e6e3da' : '#d2cfc5', x + 8 + (i % 3) * 8, y + 20 - Math.floor(i / 3) * 6, 8, 5.5); ell(c, 'rgba(0,0,0,0.12)', x + 16, y + 27, 14, 3); break;
    case 'rack': {
      shadow(c, x + 4, y + 20, w - 8, 4, 0.2);
      for (const px of [x + 4, x + w - 6]) fr(c, '#8d969b', px, y - 20, 2, 44);
      for (const ly of [y - 18, y - 10]) fr(c, '#9aa3a8', x + 4, ly, w - 8, 1.2);
      for (let i = 0; i < 5; i++) { const sx = x + 8 + i * 10; fr(c, i % 2 ? '#5d7f99' : '#e6e3da', sx, y - 17, 8, 16, 1.5); fr(c, 'rgba(0,0,0,0.15)', sx, y - 3, 8, 2); }
      break;
    }
    case 'lumber': for (let i = 0; i < 4; i++) { const ly = y + 20 - i * 4; fr(c, 'rgba(0,0,0,0.2)', x + 3, ly + 2, w - 6, 5); fr(c, shade('#b8936a', r.range(-0.1, 0.06)), x + 2 + r.range(0, 4), ly, w - 8, 5, 0.8); fr(c, 'rgba(255,255,255,0.15)', x + 4, ly, w - 10, 0.8); } break;
    case 'drum': cyl(c, x + 16, y + 24, 8, 20, '#2f5c8f', '#26496f'); fr(c, 'rgba(0,0,0,0.25)', x + 8, y + 10, 16, 1.4); fr(c, 'rgba(0,0,0,0.25)', x + 8, y + 17, 16, 1.4); ell(c, '#151719', x + 13, y + 3, 1.6, 0.8); break;
    case 'bleacher': drawBleacher(c, d); break;
    case 'trayrack': {
      // tray return: steel cart with a stack of dirty trays and a slop bin
      shadow(c, x + 3, y + 12, 26, 13);
      for (const px of [x + 6, x + 26]) ell(c, '#1b1d1f', px, y + 26, 2.2, 1.5);
      box(c, x + 3, y + 12, 26, 12, 13, '#b9c1c5', '#8a9499', { shadow: false });
      for (let i = 0; i < 5; i++) { const ty = y - 1 - i * 2.2, ox = (i % 2) * 1.2; fr(c, '#7f898e', x + 6 + ox, ty + 1, 13, 2); fr(c, '#a7b0b4', x + 6 + ox, ty, 13, 1.6); }
      ell(c, '#c2924c', x + 10, y - 11, 1.6, 1); ell(c, '#e6e0cc', x + 15, y - 11.5, 1.3, 0.8);
      cyl(c, x + 24, y + 3, 4.5, 8, '#5d666b', '#3a2d22');
      break;
    }
    case 'cardcrate': {
      // upturned crate used as a card table in the corridor
      box(c, x + 7, y + 12, 18, 12, 11, '#a8875a', '#7a6040', { r: 1 });
      for (let i = 0; i < 3; i++) fr(c, 'rgba(60,40,20,0.35)', x + 7, y + 2 + i * 4, 18, 0.6);
      const cards = ['#f2efe6', '#efe9dc', '#f6f2ea'];
      for (let i = 0; i < 4; i++) { c.save(); c.translate(x + 11 + i * 3, y + 4 + (i % 2)); c.rotate((r.next() - 0.5) * 0.9); fr(c, cards[i % 3], -1.6, -2.2, 3.2, 4.4, 0.5); fr(c, i % 2 ? '#b0392b' : '#2a2d30', -0.5, -0.8, 1, 1); c.restore(); }
      fr(c, '#3a5a7a', x + 19, y + 1, 4, 5, 0.8); fr(c, '#2f4a66', x + 19.5, y + 1.5, 3, 4, 0.5);
      break;
    }
    case 'platerack': {
      shadow(c, x + 8, y + 6, 16, h - 10, 0.28);
      fr(c, '#4a5055', x + 14, y - 6, 4, h - 2);
      for (let i = 0; i < 4; i++) { const py = y + i * 13; ell(c, '#151719', x + 10, py + 2, 3, 8); ell(c, '#151719', x + 22, py + 2, 3, 8); ell(c, '#2b2f33', x + 10, py + 1, 1.2, 3); ell(c, '#2b2f33', x + 22, py + 1, 1.2, 3); }
      break;
    }
    case 'fountain': box(c, x + 10, y + 14, 12, 10, 18, '#9aa3a8', '#6f777c'); ell(c, '#c9d3d8', x + 16, y - 2, 5, 3); ell(c, '#6a8fa6', x + 16, y - 2, 3, 1.6); break;
    case 'pallet': {
      shadow(c, x + 2, y + 6, 28, 20, 0.25);
      for (let i = 0; i < 3; i++) fr(c, '#6f5536', x + 3, y + 8 + i * 8, 26, 3);
      for (let i = 0; i < 5; i++) { fr(c, '#a8875a', x + 2 + i * 6, y + 2, 5, 22, 0.5); fr(c, 'rgba(255,255,255,0.12)', x + 2 + i * 6, y + 2, 5, 0.8); }
      if (d.seed % 2) box(c, x + 5, y + 6, 22, 16, 14, 'rgba(215,220,225,0.9)', 'rgba(180,186,192,0.9)', { shadow: false });
      break;
    }
    case 'cone': { ell(c, 'rgba(0,0,0,0.3)', x + 18, y + 24, 7, 2.6); fr(c, '#d95b2a', x + 9, y + 20, 14, 4, 1); c.fillStyle = '#e8692f'; c.beginPath(); c.moveTo(x + 11, y + 21); c.lineTo(x + 16, y + 4); c.lineTo(x + 21, y + 21); c.closePath(); c.fill(); fr(c, '#f2efe6', x + 13, y + 11, 6, 3); break; }
    case 'booth': {
      box(c, x + 2, y + 6, 28, 20, 26, '#cfc8b6', '#a9a18f', { r: 1 });
      const fy = y + 26 - 26;
      fr(c, '#2b3a44', x + 5, fy + 4, 13, 10, 1); fr(c, night ? 'rgba(255,214,140,0.85)' : 'rgba(150,185,205,0.6)', x + 6, fy + 5, 11, 8);
      fr(c, '#5a6066', x + 21, fy + 4, 7, 21, 1); fr(c, '#c9ced1', x + 26, fy + 14, 1, 3);
      fr(c, 'rgba(0,0,0,0.3)', x - 1, y - 18, 34, 3);
      fr(c, '#3a4045', x - 1, y - 25, 34, 7, 1.5); fr(c, 'rgba(255,255,255,0.14)', x - 1, y - 25, 34, 1);
      fr(c, '#e0a43a', x + 13, y - 27, 6, 2, 1);
      if (night) { c.save(); c.globalCompositeOperation = 'lighter'; const gr = c.createRadialGradient(x + 11, fy + 10, 0, x + 11, fy + 10, 30); gr.addColorStop(0, 'rgba(255,210,140,0.35)'); gr.addColorStop(1, 'rgba(255,210,140,0)'); c.fillStyle = gr; c.fillRect(x - 20, fy - 20, 62, 62); c.restore(); }
      break;
    }
    case 'lamp': {
      if (dayl > 0.3) { c.fillStyle = `rgba(8,10,16,${0.16 * dayl})`; c.beginPath(); c.moveTo(x + 14, y + 24); c.lineTo(x + 18, y + 24); c.lineTo(x + 60, y + 56); c.lineTo(x + 55, y + 58); c.closePath(); c.fill(); }
      ell(c, 'rgba(0,0,0,0.3)', x + 16, y + 25, 5, 2);
      fr(c, '#2f3438', x + 14.5, y - 44, 3, 69); fr(c, 'rgba(255,255,255,0.15)', x + 14.5, y - 44, 1, 69);
      c.strokeStyle = '#2f3438'; c.lineWidth = 2.4; c.beginPath(); c.moveTo(x + 16, y - 42); c.quadraticCurveTo(x + 16, y - 50, x + 26, y - 50); c.stroke();
      fr(c, '#23272a', x + 22, y - 52, 10, 5, 2); fr(c, night ? '#fff0c4' : '#a9b0b5', x + 23, y - 48, 8, 1.6, 0.8);
      if (night) { c.save(); c.globalCompositeOperation = 'lighter'; const gr = c.createRadialGradient(x + 27, y - 46, 0, x + 27, y - 46, 18); gr.addColorStop(0, 'rgba(255,220,150,0.6)'); gr.addColorStop(1, 'rgba(255,220,150,0)'); c.fillStyle = gr; c.fillRect(x + 9, y - 64, 36, 36); c.restore(); }
      break;
    }
    case 'bollard': { ell(c, 'rgba(0,0,0,0.35)', x + 17, y + 20, 7, 3); fr(c, '#26292b', x + 11, y + 6, 10, 13, 2); ell(c, '#26292b', x + 16, y + 19, 5, 2); ell(c, '#3a3e41', x + 16, y + 6, 6.5, 3); ell(c, 'rgba(255,255,255,0.15)', x + 14.5, y + 5.4, 3, 1.2); break; }
    case 'buoy': { fr(c, '#6e5136', x + 15, y - 6, 3, 30); c.strokeStyle = '#e0602c'; c.lineWidth = 3.2; c.beginPath(); c.ellipse(x + 16.5, y + 2, 6, 6, 0, 0, 7); c.stroke(); c.strokeStyle = '#f2efe6'; c.lineWidth = 3.2; for (let i = 0; i < 4; i++) { c.beginPath(); c.ellipse(x + 16.5, y + 2, 6, 6, 0, i * 1.57, i * 1.57 + 0.5); c.stroke(); } break; }
    case 'tree': drawTree(c, x, y, d.seed, t); break;
    case 'bush': drawBush(c, x, y, d.seed); break;
    case 'plant': drawPlant(c, x, y, d.seed); break;
  }
}

function drawTree(c: C, x: number, y: number, seed: number, t: number) {
  const r = new RNG(seed * 31 + 7);
  const cx = x + 16 + r.range(-5, 5), by = y + 24 + r.range(-4, 4);
  const pine = r.chance(0.35);
  const R = r.range(17, 25), H = R * 1.25;
  const sway = Math.sin(t * 0.7 + seed) * 0.8;
  // shadow cast to the lower right
  c.fillStyle = 'rgba(8,14,10,0.25)'; c.beginPath(); c.ellipse(cx + R * 0.6, by + R * 0.25, R * 0.95, R * 0.5, 0.35, 0, 7); c.fill();
  fr(c, '#4a3526', cx - 2.5, by - H * 0.6, 5, H * 0.6, 2); fr(c, 'rgba(255,255,255,0.12)', cx - 2.5, by - H * 0.6, 1.4, H * 0.6);
  ell(c, 'rgba(0,0,0,0.25)', cx, by, 5, 2);
  if (pine) {
    for (let i = 0; i < 4; i++) {
      const ty = by - H * 0.35 - i * R * 0.42, tr = R * (1 - i * 0.2);
      c.fillStyle = i % 2 ? '#2f4a33' : '#36543a';
      c.beginPath(); c.moveTo(cx - tr + sway * (i * 0.3), ty); c.lineTo(cx + sway * i * 0.4, ty - tr * 1.05); c.lineTo(cx + tr + sway * (i * 0.3), ty); c.quadraticCurveTo(cx, ty + tr * 0.25, cx - tr + sway * (i * 0.3), ty); c.closePath(); c.fill();
      c.fillStyle = 'rgba(160,200,140,0.12)'; c.beginPath(); c.moveTo(cx - tr * 0.8 + sway * i * 0.3, ty - 2); c.lineTo(cx + sway * i * 0.4, ty - tr); c.lineTo(cx - tr * 0.1, ty - 2); c.closePath(); c.fill();
    }
    return;
  }
  const top = by - H;
  const blobs: [number, number, number][] = [];
  for (let i = 0; i < 7; i++) blobs.push([cx + r.range(-R * 0.6, R * 0.6) + sway, top + r.range(-R * 0.35, R * 0.45), R * r.range(0.45, 0.65)]);
  for (const [bx, byy, br] of blobs) ell(c, '#34502f', bx + 1.5, byy + 2.5, br, br * 0.92);
  for (const [bx, byy, br] of blobs) ell(c, '#46683b', bx, byy, br * 0.92, br * 0.85);
  for (const [bx, byy, br] of blobs) ell(c, '#5d8248', bx - br * 0.25, byy - br * 0.3, br * 0.55, br * 0.45);
  for (let i = 0; i < 10; i++) ell(c, 'rgba(170,200,120,0.35)', cx + r.range(-R * 0.7, R * 0.3) + sway, top + r.range(-R * 0.5, R * 0.2), 1.6, 1.2);
}
function drawBush(c: C, x: number, y: number, seed: number) {
  const r = new RNG(seed * 17 + 3);
  const cx = x + 16 + r.range(-4, 4), by = y + 22 + r.range(-3, 3), R = r.range(8, 12);
  ell(c, 'rgba(8,14,10,0.25)', cx + 4, by + 2, R * 1.1, R * 0.45);
  for (let i = 0; i < 4; i++) { const bx = cx + r.range(-R * 0.6, R * 0.6), byy = by - R * 0.5 + r.range(-3, 2); ell(c, '#3a5634', bx + 1, byy + 1.5, R * 0.6, R * 0.5); ell(c, '#4f7442', bx, byy, R * 0.55, R * 0.46); ell(c, '#67904f', bx - 2, byy - 2, R * 0.28, R * 0.22); }
  if (r.chance(0.4)) for (let i = 0; i < 4; i++) ell(c, '#e9e4d2', cx + r.range(-R * 0.6, R * 0.6), by - R * 0.5 + r.range(-4, 2), 1, 1);
}

// ───────────────────────── wall-mounted details ─────────────────────────
export interface FaceGeom { x: number; y: number; w: number; h: number; capY: number }
/** Draws a decoration on a wall face. Returns a glow source (for windows and lamps) or null. */
export function drawWallDeco(c: C, wd: WallDeco, f: FaceGeom, t: number, minutes: number, lit: boolean, dayl: number, active = false): { x: number; y: number; r: number; c: string; a: number } | null {
  const { x, y, w, h } = f;
  const cx = x + w / 2;
  const r = new RNG(wd.seed * 3 + 1);
  const night = dayl < 0.5;
  switch (wd.kind) {
    case 'sign': {
      const sw = Math.min(w - 6, Math.max(26, (wd.text || '').length * 4.6 + 10)), sh = 9;
      fr(c, 'rgba(0,0,0,0.3)', cx - sw / 2 + 1, y + 3, sw, sh, 1);
      fr(c, wd.color || '#2e4652', cx - sw / 2, y + 2, sw, sh, 1);
      c.strokeStyle = 'rgba(240,235,220,0.55)'; c.lineWidth = 0.5; rr(c, cx - sw / 2 + 1, y + 3, sw - 2, sh - 2, 0.8); c.stroke();
      text(c, wd.text || '', cx, y + 6.8, 5.2, '#efe9da', 600, 0.16);
      break;
    }
    case 'tag': { // spray / scratched crew tag on a wall face
      const col = wd.color || '#b8322a', str = wd.text || '';
      const tw = Math.min(w - 4, Math.max(14, str.length * 11)), ty = y + h * 0.62 + r.range(-1.5, 1.5);
      c.save(); c.translate(cx, ty); c.rotate(r.range(-0.12, 0.08));
      c.globalAlpha = 0.82;
      text(c, str, 0, 0, Math.min(15, tw / Math.max(1, str.length) * 1.45), col, 800, 0.04);
      c.globalAlpha = 0.5; // paint drips
      for (let i = 0; i < 3; i++) { const dx = r.range(-tw / 2, tw / 2); fr(c, col, dx, 3, 0.8, r.range(2, 6)); }
      if (wd.cross) { c.globalAlpha = 0.9; line(c, '#e8812c', 1.6, -tw / 2, -5, tw / 2, 5); line(c, '#e8812c', 1.6, -tw / 2, 5, tw / 2, -5); }
      c.restore(); c.globalAlpha = 1;
      break;
    }
    case 'stencil': {
      c.globalAlpha = 0.28; text(c, wd.text || '', cx, y + h * 0.45, 9, '#f0ece0', 700, 0.2); c.globalAlpha = 1;
      fr(c, 'rgba(200,60,40,0.35)', x + 4, y + h * 0.45 + 7, w - 8, 1.5);
      break;
    }
    case 'poster': {
      const px = x + 9 + r.range(-2, 2), py = y + 3, pw = 13, ph = Math.min(16, h - 6);
      c.save(); c.translate(px + pw / 2, py + ph / 2); c.rotate(r.range(-0.05, 0.05));
      fr(c, 'rgba(0,0,0,0.25)', -pw / 2 + 0.8, -ph / 2 + 0.8, pw, ph);
      const k = wd.seed % 4;
      if (wd.text === 'RULES') { fr(c, '#efe9da', -pw / 2, -ph / 2, pw, ph); fr(c, '#7a2b25', -pw / 2, -ph / 2, pw, 3); for (let i = 0; i < 5; i++) fr(c, '#8a8272', -pw / 2 + 2, -ph / 2 + 5 + i * 2.2, pw - 4 - (i % 2) * 3, 0.7); }
      else if (wd.text === 'WASH') { fr(c, '#e4eef0', -pw / 2, -ph / 2, pw, ph); ell(c, '#5e9c9a', 0, -1, 3.5, 4); fr(c, '#2e4652', -pw / 2 + 1, ph / 2 - 4, pw - 2, 2); }
      else if (k === 0) { fr(c, '#d9c9a0', -pw / 2, -ph / 2, pw, ph); ell(c, '#c4703a', 0, -2, 4, 4); fr(c, '#4f6c78', -pw / 2, 2, pw, ph / 2 - 2); }
      else if (k === 1) { fr(c, '#2f3a4a', -pw / 2, -ph / 2, pw, ph); ell(c, '#e2b25a', 0, -1, 3, 3); fr(c, '#e2b25a', -pw / 2 + 2, ph / 2 - 4, pw - 4, 1.2); }
      else if (k === 2) { fr(c, '#e9e1cf', -pw / 2, -ph / 2, pw, ph); ell(c, '#b99674', 0, -2, 3, 3.6); fr(c, '#7a2b25', -3.5, 1.5, 7, 5, 2); }
      else { fr(c, '#5b7a5a', -pw / 2, -ph / 2, pw, ph); c.fillStyle = '#e6e1d3'; c.beginPath(); c.moveTo(-pw / 2, ph / 2); c.lineTo(-1, -2); c.lineTo(3, 2); c.lineTo(pw / 2, -3); c.lineTo(pw / 2, ph / 2); c.fill(); }
      fr(c, 'rgba(230,225,200,0.7)', -pw / 2 - 1, -ph / 2 - 1, 3, 2); fr(c, 'rgba(230,225,200,0.7)', pw / 2 - 2, -ph / 2 - 1, 3, 2);
      c.restore();
      break;
    }
    case 'calendar': { fr(c, 'rgba(0,0,0,0.25)', x + 11, y + 4, 10, 12); fr(c, '#efe9da', x + 10, y + 3, 10, 12); fr(c, '#7a2b25', x + 10, y + 3, 10, 3); for (let i = 0; i < 12; i++) { const gx = x + 11 + (i % 4) * 2.3, gy = y + 7.5 + Math.floor(i / 4) * 2.4; if (i < 7) line(c, '#b33a2e', 0.5, gx, gy, gx + 1.6, gy + 1.6); else fr(c, '#9a9282', gx, gy, 1.5, 1.5); } break; }
    case 'shelfsmall': { fr(c, '#6e5136', x + 6, y + 12, 20, 2); fr(c, 'rgba(0,0,0,0.25)', x + 6, y + 14, 20, 1.5); fr(c, BOOKS[wd.seed % 9], x + 8, y + 5, 3, 7); fr(c, BOOKS[(wd.seed + 2) % 9], x + 11, y + 6, 3, 6); cyl(c, x + 20, y + 12, 2.2, 4.5, '#d7d1c0', '#4a3424'); break; }
    case 'vent': { fr(c, '#3e4346', x + 9, y + 3, 14, 9, 1); fr(c, '#1d2022', x + 10, y + 4, 12, 7); for (let i = 0; i < 4; i++) fr(c, '#80888d', x + 10, y + 4.5 + i * 1.8, 12, 0.8); fr(c, 'rgba(0,0,0,0.25)', x + 9, y + 12, 14, 1.4); break; }
    case 'pipes': { for (const px of [x + 9, x + 15]) { fr(c, 'rgba(0,0,0,0.25)', px + 1.5, y, 4, h); fr(c, '#7d868c', px, y, 4, h); fr(c, 'rgba(255,255,255,0.3)', px + 0.6, y, 0.9, h); for (let k = 4; k < h; k += 9) fr(c, '#4a5055', px - 0.6, y + k, 5.2, 1.6); } fr(c, '#c0392b', x + 10, y + h * 0.5, 2, 2); break; }
    case 'window': {
      const glow = lit && dayl < 0.8;
      const ww = Math.min(22, w - 8), wh = Math.min(13, h - 8), wx = cx - ww / 2, wy = y + 3;
      fr(c, '#5a5852', wx - 2, wy - 1.5, ww + 4, wh + 4, 1);
      if (glow) { fr(c, '#f1c374', wx, wy, ww, wh); fr(c, 'rgba(255,240,200,0.5)', wx, wy, ww, wh * 0.4); }
      else { fr(c, '#233540', wx, wy, ww, wh); c.fillStyle = `rgba(170,200,220,${0.12 + dayl * 0.18})`; c.beginPath(); c.moveTo(wx + 3, wy); c.lineTo(wx + 9, wy); c.lineTo(wx + 4, wy + wh); c.lineTo(wx - 2 + 2, wy + wh); c.closePath(); c.fill(); }
      for (let i = 1; i < 5; i++) fr(c, '#2f3337', wx + (ww * i) / 5 - 0.5, wy - 0.5, 1.2, wh + 1);
      fr(c, '#2f3337', wx, wy + wh / 2 - 0.4, ww, 0.8);
      fr(c, '#a9a59a', wx - 3, wy + wh + 1.5, ww + 6, 2); fr(c, 'rgba(0,0,0,0.3)', wx - 3, wy + wh + 3.5, ww + 6, 1.2);
      if (glow) return { x: cx, y: f.y + h + 26, r: 58, c: '#ffcf80', a: 0.8 * (1 - dayl) };
      break;
    }
    case 'clock': {
      const ccx = cx, ccy = y + 8;
      ell(c, 'rgba(0,0,0,0.3)', ccx + 0.8, ccy + 1, 5.4, 5.4); ell(c, '#2a2d30', ccx, ccy, 5.4, 5.4); ell(c, '#f2efe6', ccx, ccy, 4.5, 4.5);
      const hr = (minutes / 60) % 12, mn = minutes % 60;
      line(c, '#1d1f21', 0.9, ccx, ccy, ccx + Math.sin(hr / 12 * Math.PI * 2) * 2.6, ccy - Math.cos(hr / 12 * Math.PI * 2) * 2.6);
      line(c, '#1d1f21', 0.6, ccx, ccy, ccx + Math.sin(mn / 60 * Math.PI * 2) * 3.8, ccy - Math.cos(mn / 60 * Math.PI * 2) * 3.8);
      ell(c, '#b33a2e', ccx, ccy, 0.6, 0.6);
      break;
    }
    case 'board': {
      const bw = w - 10, bh = Math.min(15, h - 6), bx = x + 5, by = y + 3;
      fr(c, 'rgba(0,0,0,0.3)', bx + 1, by + 1, bw, bh); fr(c, '#6e5136', bx, by, bw, bh, 1); fr(c, '#b08a5c', bx + 1.2, by + 1.2, bw - 2.4, bh - 2.4);
      for (let i = 0; i < bw / 7; i++) { const px = bx + 3 + i * 7 + r.range(-1, 1), py = by + 3 + r.range(0, bh - 11); fr(c, r.pick(['#efe9da', '#f2e6a0', '#e4eef0', '#efe9da']), px, py, 5.5, 7); ell(c, r.pick(['#c0392b', '#2f4d6f', '#3f6a4a']), px + 2.7, py + 0.6, 0.7, 0.7); }
      if (wd.text) { fr(c, '#2e4652', cx - 18, by - 2, 36, 4.5); text(c, wd.text, cx, by + 0.4, 3.4, '#efe9da'); }
      break;
    }
    case 'extinguisher': { fr(c, '#b33a2e', x + 13, y + 1, 7, 4); text(c, 'FIRE', x + 16.5, y + 3.2, 2.6, '#fff'); cyl(c, x + 16, y + h - 3, 3.2, 12, '#c0392b', '#8a2a20'); fr(c, '#1d1f21', x + 14.6, y + h - 17, 2.8, 2.5); line(c, '#1d1f21', 0.8, x + 18, y + h - 16, x + 20, y + h - 9); fr(c, 'rgba(255,255,255,0.3)', x + 13.4, y + h - 14, 0.8, 10); break; }
    case 'menu': {
      const bw = w - 12, bh = Math.min(15, h - 6), bx = x + 6, by = y + 3;
      fr(c, 'rgba(0,0,0,0.3)', bx + 1, by + 1, bw, bh); fr(c, '#5a4128', bx - 1, by - 1, bw + 2, bh + 2, 1); fr(c, '#26302b', bx, by, bw, bh);
      text(c, "TODAY'S MENU", cx, by + 3, 3.4, '#e9e4d2');
      for (let i = 0; i < 3; i++) { fr(c, 'rgba(233,228,210,0.65)', bx + 4, by + 6.5 + i * 2.7, bw * 0.55 - i * 4, 0.7); fr(c, 'rgba(233,228,210,0.65)', bx + bw - 10, by + 6.5 + i * 2.7, 5, 0.7); }
      break;
    }
    case 'pegboard': {
      const bx = x + 4, bw = w - 8, by = y + 2, bh = Math.min(16, h - 5);
      fr(c, 'rgba(0,0,0,0.3)', bx + 1, by + 1, bw, bh); fr(c, '#9a7a56', bx, by, bw, bh, 0.8);
      for (let yy = by + 2; yy < by + bh - 1; yy += 2.6) for (let xx = bx + 2; xx < bx + bw - 1; xx += 2.6) fr(c, 'rgba(50,35,20,0.35)', xx, yy, 0.7, 0.7);
      for (let i = 0; i < bw / 9; i++) {
        const tx = bx + 5 + i * 9, k = (i + wd.seed) % 4;
        if (k === 0) { fr(c, '#8b6a48', tx, by + 5, 1.6, 9); fr(c, '#8d969b', tx - 2.5, by + 3, 6.6, 3, 0.6); }
        else if (k === 1) { line(c, '#aeb6ba', 1.4, tx, by + 4, tx, by + 13); ell(c, '#aeb6ba', tx, by + 4, 2, 2); }
        else if (k === 2) { c.fillStyle = '#b7bec2'; c.beginPath(); c.moveTo(tx - 3, by + 4); c.lineTo(tx + 4, by + 4); c.lineTo(tx + 4, by + 13); c.closePath(); c.fill(); fr(c, '#c0392b', tx + 3, by + 3, 2, 5, 0.6); }
        else { fr(c, '#d98a3d', tx - 1, by + 6, 3.4, 6, 1); fr(c, '#333', tx, by + 12, 1.4, 2.4); }
      }
      break;
    }
    case 'shelfcans': {
      for (let row = 0; row < 2; row++) {
        const sy = y + 8 + row * 8;
        fr(c, '#7d868c', x + 4, sy, w - 8, 1.6); fr(c, 'rgba(0,0,0,0.25)', x + 4, sy + 1.6, w - 8, 1.2);
        for (let i = 0; i < (w - 10) / 5; i++) { const col = wd.color === 'soap' ? r.pick(['#e6e1d3', '#8fb8d0', '#9ac38a', '#e6e1d3']) : r.pick(['#c0392b', '#d9b23a', '#5e9c9a', '#c9c3b2', '#8a5a3a']); fr(c, col, x + 6 + i * 5, sy - 5.5, 3.6, 5.5, wd.color === 'soap' ? 1.2 : 0.5); fr(c, 'rgba(255,255,255,0.25)', x + 6 + i * 5, sy - 5.5, 0.8, 5.5); }
      }
      break;
    }
    case 'hood': {
      const top = f.capY + 2;
      c.fillStyle = '#7f888d'; c.beginPath(); c.moveTo(x + 8, top); c.lineTo(x + w - 8, top); c.lineTo(x + w - 2, y + 11); c.lineTo(x + 2, y + 11); c.closePath(); c.fill();
      c.fillStyle = '#a8b1b6'; c.beginPath(); c.moveTo(x + 8, top); c.lineTo(x + w - 8, top); c.lineTo(x + w - 5, y + 4); c.lineTo(x + 5, y + 4); c.closePath(); c.fill();
      fr(c, '#5a6266', x + 2, y + 10, w - 4, 2.4); for (let i = 0; i < (w - 8) / 4; i++) fr(c, '#3a4044', x + 5 + i * 4, y + 6, 2, 3.6);
      fr(c, 'rgba(0,0,0,0.25)', x + 3, y + 12.4, w - 6, 2.5);
      break;
    }
    case 'pots': {
      fr(c, '#7d868c', x + 3, y + 3, w - 6, 1.4);
      for (let i = 0; i < 3; i++) { const px = x + 8 + i * 8; line(c, '#5a6064', 0.6, px, y + 4, px, y + 7); ell(c, i === 1 ? '#b8673a' : '#9aa3a8', px, y + 11 + (i % 2) * 2, 3.6, 3.6); ell(c, 'rgba(255,255,255,0.25)', px - 1, y + 10 + (i % 2) * 2, 1.4, 1.2); }
      break;
    }
    case 'photo': {
      const isMap = wd.text === 'map';
      fr(c, 'rgba(0,0,0,0.3)', x + 8, y + 4, 17, 12); fr(c, '#8a6a2e', x + 7, y + 3, 17, 12); fr(c, isMap ? '#d9cfa8' : '#5a6e74', x + 8.5, y + 4.5, 14, 9);
      if (isMap) { c.strokeStyle = '#6e8a9a'; c.lineWidth = 0.6; c.beginPath(); c.ellipse(x + 15.5, y + 9, 4.5, 3, 0.3, 0, 7); c.stroke(); fr(c, '#b33a2e', x + 16, y + 8, 1, 1); }
      else { ell(c, '#e2b25a', x + 19, y + 6.5, 1.4, 1.4); c.fillStyle = '#3f5446'; c.beginPath(); c.moveTo(x + 8.5, y + 13.5); c.lineTo(x + 13, y + 8); c.lineTo(x + 16, y + 11); c.lineTo(x + 19, y + 9); c.lineTo(x + 22.5, y + 13.5); c.fill(); }
      break;
    }
    case 'diploma': { fr(c, 'rgba(0,0,0,0.3)', x + 10, y + 4, 13, 11); fr(c, '#2a2a2c', x + 9, y + 3, 13, 11); fr(c, '#efe9da', x + 10, y + 4, 11, 9); for (let i = 0; i < 3; i++) fr(c, '#9a9282', x + 12, y + 6 + i * 1.8, 7, 0.5); ell(c, '#b33a2e', x + 18, y + 11, 1.4, 1.4); break; }
    case 'tally': { for (let gI = 0; gI < 4; gI++) { const gx = x + 4 + gI * 7, gy = y + 4 + (gI % 2) * 5; for (let i = 0; i < 4; i++) line(c, 'rgba(40,35,30,0.5)', 0.5, gx + i * 1.2, gy, gx + i * 1.2, gy + 4); line(c, 'rgba(40,35,30,0.5)', 0.5, gx - 0.5, gy + 3.5, gx + 4.5, gy + 0.5); } break; }
    case 'redcross': { fr(c, 'rgba(0,0,0,0.25)', x + 10, y + 4, 13, 13, 1); fr(c, '#f4f6f4', x + 9, y + 3, 13, 13, 1); fr(c, '#c0392b', x + 14, y + 5, 3, 9); fr(c, '#c0392b', x + 11, y + 8, 9, 3); break; }
    case 'eyechart': { fr(c, 'rgba(0,0,0,0.25)', x + 11, y + 3, 11, 16); fr(c, '#f4f6f4', x + 10, y + 2, 11, 16); for (let i = 0; i < 5; i++) fr(c, '#1d1f21', x + 15.5 - (5 - i) * 0.7 + i * 0.1, y + 4 + i * 2.8, (5 - i) * 1.3 + 1, 1.2 - i * 0.12); break; }
    case 'towels': { fr(c, '#8d969b', x + 4, y + 4, w - 8, 1.2); for (let i = 0; i < (w - 10) / 9; i++) { const tx = x + 7 + i * 9; fr(c, i % 3 === 1 ? '#9fb3c4' : '#e6e3da', tx, y + 5, 6.5, 11 + (i % 2) * 2, 1); fr(c, 'rgba(0,0,0,0.12)', tx + 4.5, y + 5, 2, 11); } break; }
    case 'mirror': { for (let i = 0; i < w / 16; i++) { const mx = x + 3 + i * 16; fr(c, '#6d767b', mx, y + 3, 12, 11, 1); fr(c, '#b9c6cc', mx + 1, y + 4, 10, 9); c.fillStyle = 'rgba(255,255,255,0.4)'; c.beginPath(); c.moveTo(mx + 3, y + 4); c.lineTo(mx + 6, y + 4); c.lineTo(mx + 3, y + 13); c.lineTo(mx + 1, y + 13); c.closePath(); c.fill(); } break; }
    case 'camera': {
      fr(c, '#3a3f43', x + 14, y + 2, 4, 4); line(c, '#3a3f43', 1.4, x + 16, y + 4, x + 20, y + 8);
      c.save(); c.translate(x + 21, y + 9); c.rotate(0.35); fr(c, '#d8dcde', -4, -2.6, 9, 5.2, 1.5); fr(c, '#1d1f21', 4, -1.8, 1.6, 3.6); c.restore();
      if (Math.floor(t * 1.5) % 2) ell(c, '#ff3b2e', x + 18, y + 9, 0.8, 0.8);
      break;
    }
    case 'walllamp': {
      fr(c, '#2f3337', x + 12, y + 2, 8, 3, 1); fr(c, '#3e4347', x + 11, y + 5, 10, 6, 2);
      fr(c, night ? '#fff0c4' : '#c9ced1', x + 12.5, y + 6, 7, 4, 1.5);
      for (let i = 0; i < 3; i++) fr(c, '#2f3337', x + 13.5 + i * 2.2, y + 5.5, 0.7, 5);
      if (night) { c.save(); c.globalCompositeOperation = 'lighter'; const gr = c.createRadialGradient(x + 16, y + 8, 0, x + 16, y + 8, 16); gr.addColorStop(0, 'rgba(255,225,160,0.55)'); gr.addColorStop(1, 'rgba(255,225,160,0)'); c.fillStyle = gr; c.fillRect(x, y - 8, 32, 32); c.restore(); return { x: x + 16, y: f.y + h + 22, r: 70, c: '#ffd890', a: 0.7 }; }
      break;
    }
    case 'showerhead': {
      // on a vertical wall cap: pipe comes out of the wall's left edge
      const px = x, py = f.capY + 10;
      fr(c, '#9aa3a8', px - 8, py, 9, 2); fr(c, '#7d868c', px - 11, py - 1, 4, 5, 1.5); fr(c, '#c9ced1', px - 13, py + 3, 5, 1.6, 0.8);
      fr(c, '#b8bec2', px - 3, py + 10, 2.5, 4, 0.8);
      if (active) { for (let i = 0; i < 12; i++) { const ph = (t * 2.2 + i / 12) % 1; fr(c, `rgba(200,225,240,${0.5 * (1 - ph)})`, px - 15 + (i % 4) * 1.6 + Math.sin(i) * 2, py + 5 + ph * 34, 0.7, 2.6); } }
      break;
    }
  }
  return null;
}

// ───────────────────────── bleachers ─────────────────────────
/**
 * Aluminium-and-timber grandstand. `d.size` is the depth in tiles (d.h is kept tiny so the
 * renderer sorts the whole stand behind anyone sitting on it). `d.rot` 0 = faces south (rises
 * toward the north), 1 = faces north. Geometry is shared with NPC seating (game/ambient.ts).
 */
export function bleacherGeom(d: Deco) {
  const depth = (d.size ?? d.h) * TILE, n = 3, rowD = depth / n, south = !d.rot;
  const rows: { y: number; lift: number }[] = [];
  for (let i = 0; i < n; i++) rows.push({ y: d.y * TILE + i * rowD, lift: south ? 8 + (n - 1 - i) * 8 : 8 + i * 8 });
  return { x: d.x * TILE, w: d.w * TILE, depth, rowD, south, rows };
}
/** Where a seated NPC's feet go (p.x, p.y) for each seat, plus the facing to sit with. */
export function bleacherSeats(d: Deco): { x: number; y: number; dir: number; row: number }[] {
  const G = bleacherGeom(d), out: { x: number; y: number; dir: number; row: number }[] = [];
  G.rows.forEach((r, i) => {
    // seat plank centre in screen space; the seated rig sits ~5px (facing down) / ~21px (facing up) above its anchor
    const seatY = G.south ? r.y + G.rowD * 0.28 - r.lift : r.y + G.rowD * 0.72 - r.lift;
    for (let sx = G.x + 18; sx <= G.x + G.w - 18; sx += 24) out.push({ x: sx, y: G.south ? seatY + 6 : seatY + 20, dir: G.south ? Math.PI / 2 : -Math.PI / 2, row: i });
  });
  return out;
}
function drawBleacher(c: C, d: Deco) {
  const G = bleacherGeom(d), x = G.x, w = G.w, rd = G.rowD;
  const STEEL = '#6b7479', STEEL_D = '#3d4448', ALU = '#c3cbcf', ALU_F = '#8d979c', WOOD = '#a27b52', WOOD_F = '#6e5136';
  const yTop = d.y * TILE, yBot = yTop + G.depth;
  shadow(c, x + 2, yTop + 2, w - 4, G.depth - 2, 0.32);
  const legs: number[] = []; for (let k = x + 6; k <= x + w - 8; k += 46) legs.push(k); legs.push(x + w - 8);
  const plank = (py: number, depth: number, h: number, top: string, front: string, wood: boolean) => {
    // slatted board on the frame: top face, front lip, slat seams and a little wear
    fr(c, front, x + 2, py + depth - h - 1, w - 4, Math.max(2, Math.min(h, 3.5)) + 1, 1);
    fr(c, top, x + 2, py - h, w - 4, depth, 1.2);
    const slats = wood ? 2 : 3;
    for (let i = 1; i < slats; i++) fr(c, 'rgba(0,0,0,0.18)', x + 2, py - h + (depth * i) / slats, w - 4, 0.7);
    fr(c, 'rgba(255,255,255,0.22)', x + 3, py - h, w - 6, 0.8);
    if (wood) for (let k = 0; k < w - 10; k += 30) { fr(c, 'rgba(60,35,15,0.18)', x + 6 + k, py - h + 1, 0.8, depth - 2); fr(c, 'rgba(255,240,200,0.07)', x + 12 + k, py - h + 2, 10, 1); }
    c.strokeStyle = OUT; c.lineWidth = 0.6; rr(c, x + 2, py - h, w - 4, depth + Math.min(h, 3.5), 1.2); c.stroke();
  };
  const frame = (yFront: number, h: number) => {
    // open steel riser: legs from the ground up to the board, one diagonal brace per bay
    for (const lx of legs) { fr(c, STEEL_D, lx, yFront - h, 3, h); fr(c, 'rgba(255,255,255,0.15)', lx, yFront - h, 0.8, h); }
    if (h > 9) for (let i = 0; i + 1 < legs.length; i++) line(c, 'rgba(70,78,82,0.9)', 1.2, legs[i] + 2, yFront - 1, legs[i + 1] + 1, yFront - h + 3);
    fr(c, STEEL, x + 2, yFront - h - 1, w - 4, 1.6);
  };
  if (G.south) {
    // rows rise to the north: draw the tall back row first so lower rows overlap it
    G.rows.forEach((r) => {
      const seatD = rd * 0.5, footY = r.y + rd * 0.55, footD = rd * 0.45 - 1, footH = r.lift - 8;
      frame(r.y + seatD, r.lift);
      plank(r.y + 1, seatD - 1, r.lift, WOOD, WOOD_F, true);
      if (footH > 1) frame(footY + footD, footH);
      plank(footY, footD, Math.max(1.5, footH), ALU, ALU_F, false);
    });
    // rail along the back
    const b = G.rows[0];
    fr(c, STEEL_D, x + 2, b.y - b.lift - 12, 2, 12); fr(c, STEEL_D, x + w - 4, b.y - b.lift - 12, 2, 12);
    fr(c, STEEL, x + 2, b.y - b.lift - 13, w - 4, 2);
  } else {
    // rows rise to the south: the back (nearest the camera) shows its steel bracing
    G.rows.forEach((r) => {
      const footD = rd * 0.45 - 1, footH = r.lift - 8, seatY = r.y + rd * 0.5, seatD = rd * 0.5 - 1;
      if (footH > 1) frame(r.y + footD + 1, footH);
      plank(r.y + 1, footD, Math.max(1.5, footH), ALU, ALU_F, false);
      frame(seatY + seatD, r.lift);
      plank(seatY, seatD, r.lift, WOOD, WOOD_F, true);
    });
    const b = G.rows[G.rows.length - 1];
    for (const lx of legs) fr(c, STEEL_D, lx, yBot - b.lift - 1, 3, b.lift + 1);
    fr(c, 'rgba(20,24,28,0.35)', x + 2, yBot - b.lift + 3, w - 4, b.lift - 3);
    for (let i = 0; i + 1 < legs.length; i++) { line(c, STEEL, 1.3, legs[i] + 2, yBot - 1, legs[i + 1] + 1, yBot - b.lift + 3); line(c, STEEL, 1.3, legs[i] + 2, yBot - b.lift + 3, legs[i + 1] + 1, yBot - 1); }
  }
  void yBot;
}
