import { WorldMap, T, TILE, MAP_W, MAP_H, Deco } from '../world/map';
import { floorTex, tileVariant, mkCanvas } from './textures';
import { RNG, shade } from '../core/util';

/** Static ground layer, baked in chunks (floors, transitions, painted markings, shadows, decals). */
export const CH = 8;
export const WALL_B0 = 7, WALL_B1 = 25; // interior wall band within its tile (thinner than a full tile)
export const PERIM_B0 = 3, PERIM_B1 = 29;
const MAX_CHUNKS = 56;
const NATURAL = new Set([T.GRASS, T.SAND, T.WATER, T.ROCK]);
export interface Chunk { img: HTMLCanvasElement; foamA?: HTMLCanvasElement; foamB?: HTMLCanvasElement }

const isWallT = (t: T) => t === T.WALL || t === T.PERIMETER;
type Cat = 'w' | 'g' | 's' | 'd' | null;
const catOf = (t: T): Cat => (t === T.WATER || t === T.ROCK ? 'w' : t === T.GRASS ? 'g' : t === T.SAND ? 's' : t === T.DIRT ? 'd' : null);
const CAT_T: Record<string, T> = { g: T.GRASS, s: T.SAND, d: T.DIRT };
const SOFT_EDGE = new Set([T.DIRT, T.ASPHALT, T.ROAD, T.CONCRETE, T.COURT, T.DRAIN, T.DOCK]);

export class FloorBaker {
  chunks = new Map<number, Chunk>();
  macro: HTMLCanvasElement;
  pillars = new Set<number>();
  flat: Deco[];
  constructor(public m: WorldMap) {
    for (const d of m.decos) if (d.kind === 'pillar') this.pillars.add(d.y * MAP_W + d.x);
    this.flat = m.decos.filter((d) => d.flat);
    // court/track/gravel/paths first so painted lines and stains go on top of them
    const order = (d: Deco) => (['court', 'track', 'gravel', 'pebbles', 'clover', 'path'].includes(d.kind) ? 0 : d.kind === 'rug' ? 1 : 2);
    this.flat.sort((a, b) => order(a) - order(b));
    this.macro = this.buildMacro();
  }
  wallish(x: number, y: number) { return isWallT(this.m.get(x, y)) || this.pillars.has(y * MAP_W + x); }

  get(cx: number, cy: number): Chunk {
    const k = cy * 1000 + cx;
    let c = this.chunks.get(k);
    if (c) { this.chunks.delete(k); this.chunks.set(k, c); return c; }
    c = this.bake(cx, cy);
    this.chunks.set(k, c);
    if (this.chunks.size > MAX_CHUNKS) this.chunks.delete(this.chunks.keys().next().value!);
    return c;
  }

  private buildMacro() {
    const W = MAP_W * 4, H = MAP_H * 4;
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const g = c.getContext('2d')!;
    const img = g.createImageData(W, H);
    const lat = (s: number, gx: number, gy: number) => { const v = Math.sin(gx * 127.1 + gy * 311.7 + s * 74.7) * 43758.5453; return v - Math.floor(v); };
    const vn = (x: number, y: number, cell: number, s: number) => {
      const gx = Math.floor(x / cell), gy = Math.floor(y / cell), fx = x / cell - gx, fy = y / cell - gy;
      const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
      const a = lat(s, gx, gy), b = lat(s, gx + 1, gy), c2 = lat(s, gx, gy + 1), d = lat(s, gx + 1, gy + 1);
      return a + (b - a) * sx + (c2 - a) * sy + (a - b - c2 + d) * sx * sy;
    };
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const n = vn(x, y, 22, 1) * 0.6 + vn(x, y, 7, 2) * 0.4 - 0.5;
      const k = (y * W + x) * 4;
      if (n < 0) { img.data[k] = 20; img.data[k + 1] = 22; img.data[k + 2] = 10; img.data[k + 3] = Math.min(255, -n * 150); }
      else { img.data[k] = 255; img.data[k + 1] = 248; img.data[k + 2] = 210; img.data[k + 3] = Math.min(255, n * 70); }
    }
    g.putImageData(img, 0, 0);
    return c;
  }

  styleAt(x: number, y: number) {
    const ri = this.m.roomAt[y * MAP_W + x];
    if (ri < 0) return '';
    const id = this.m.rooms[ri].id;
    if (id.startsWith('cellblock')) return 'cellblock';
    if (id.startsWith('cell')) return 'cell';
    return id;
  }
  private tex(t: T, x: number, y: number) { return floorTex(t, tileVariant(x, y), t === T.TILEFLOOR || t === T.CONCRETE || t === T.CELLFLOOR ? this.styleAt(x, y) : ''); }
  private floorNear(x: number, y: number, dx: number, dy: number): [T, number, number] | null {
    const t = this.m.get(x + dx, y + dy);
    if (isWallT(t) || t === T.FENCE || t === T.BARS || t === T.WATER || t === T.ROCK) return null;
    return [t, x + dx, y + dy];
  }

  private bake(cx: number, cy: number) {
    const m = this.m;
    const [c, g] = mkCanvas(CH * TILE, CH * TILE);
    g.translate(-cx * CH * TILE, -cy * CH * TILE);
    const x0 = cx * CH, y0 = cy * CH, x1 = x0 + CH - 1, y1 = y0 + CH - 1;
    const inMap = (x: number, y: number) => x >= 0 && y >= 0 && x < MAP_W && y < MAP_H;

    // 0. coastline: smooth contours instead of tile steps
    let coast = false;
    for (let y = y0 - 1; y <= y1 + 1 && !coast; y++) for (let x = x0 - 1; x <= x1 + 1; x++) { const t = m.get(x, y); if (t === T.SAND || ((t === T.WATER || t === T.ROCK) && x >= 0 && y >= 0 && x < MAP_W && y < MAP_H && this.nearLand(x, y))) { coast = true; break; } }
    const out: Chunk = { img: c };
    if (coast) this.bakeCoast(g, x0, y0, out);
    // 1. base floor
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      if (!inMap(x, y)) continue;
      const t = m.get(x, y);
      if (coast && NATURAL.has(t)) continue;
      const bx = x * TILE, by = y * TILE;
      if (t === T.WATER || t === T.ROCK) continue;
      if (isWallT(t) || t === T.FENCE || t === T.BARS) {
        // under a wall: each half takes the floor of the side it faces
        const parts: [number, number, number, number, number, number][] = [[0, 1, 0, 16, 32, 16], [0, -1, 0, 0, 32, 16], [1, 0, 16, 0, 16, 32], [-1, 0, 0, 0, 16, 32]];
        let any = false;
        for (const [dx, dy, rx, ry, rw, rh] of parts) {
          const f = this.floorNear(x, y, dx, dy);
          if (!f) continue;
          any = true;
          const tx = this.tex(f[0], f[1], f[2]);
          g.drawImage(tx, rx * 2, ry * 2, rw * 2, rh * 2, bx + rx, by + ry, rw, rh);
        }
        if (!any) { const near = [[1, 1], [-1, 1], [1, -1], [-1, -1]].map(([dx, dy]) => this.floorNear(x, y, dx, dy)).find((f) => f); g.drawImage(this.tex(near ? near[0] : T.GRASS, x, y), bx, by, TILE, TILE); }
        continue;
      }
      g.drawImage(this.tex(t, x, y), bx, by, TILE, TILE);
    }
    // 2. concrete slab joints every two tiles
    g.lineWidth = 0.6;
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const t = m.get(x, y);
      if (t !== T.CONCRETE && t !== T.CELLFLOOR) continue;
      const bx = x * TILE, by = y * TILE;
      if (x % 2 === 0 && m.get(x - 1, y) === t) { g.fillStyle = 'rgba(0,0,0,0.16)'; g.fillRect(bx - 0.3, by, 0.7, TILE); g.fillStyle = 'rgba(255,255,255,0.06)'; g.fillRect(bx + 0.4, by, 0.5, TILE); }
      if (y % 2 === 0 && m.get(x, y - 1) === t) { g.fillStyle = 'rgba(0,0,0,0.16)'; g.fillRect(bx, by - 0.3, TILE, 0.7); g.fillStyle = 'rgba(255,255,255,0.06)'; g.fillRect(bx, by + 0.4, TILE, 0.5); }
    }
    // 3. rounded transitions between natural ground types (coast, sand/grass, dirt)
    const R = 16;
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const A = catOf(m.get(x, y));
      if (!A) continue;
      for (const [dx, dy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        const B = catOf(m.get(x + dx, y));
        if (A !== 'd' && B !== 'd') continue;
        if (!B || B === A || catOf(m.get(x, y + dy)) !== B || catOf(m.get(x + dx, y + dy)) !== B) continue;
        const bx = x * TILE + (dx > 0 ? TILE - R : 0), by = y * TILE + (dy > 0 ? TILE - R : 0);
        const ccx = dx > 0 ? bx : bx + R, ccy = dy > 0 ? by : by + R;
        g.save();
        g.beginPath(); g.rect(bx, by, R, R); g.clip(); g.beginPath(); g.rect(bx, by, R, R); g.moveTo(ccx + R, ccy); g.arc(ccx, ccy, R, 0, Math.PI * 2, true); g.clip('evenodd');
        if (B === 'w') { g.globalCompositeOperation = 'destination-out'; g.fillStyle = '#000'; g.fillRect(bx, by, R, R); }
        else g.drawImage(floorTex(CAT_T[B], tileVariant(x, y)), (bx - x * TILE) * 2, (by - y * TILE) * 2, R * 2, R * 2, bx, by, R, R);
        g.restore();
      }
    }
    // 4. low-frequency colour variation (kills the tiled look)
    g.save(); g.globalCompositeOperation = 'source-atop'; g.imageSmoothingEnabled = true;
    g.drawImage(this.macro, x0 * 4, y0 * 4, CH * 4, CH * 4, x0 * TILE, y0 * TILE, CH * TILE, CH * TILE);
    g.restore();
    // 5. ground decals (court, track, gravel, paths...)
    const bx0 = x0 * TILE - 64, by0 = y0 * TILE - 64, bx1 = (x1 + 1) * TILE + 64, by1 = (y1 + 1) * TILE + 64;
    const hits = (d: Deco) => {
      if (d.pts) { let ax = 1e9, ay = 1e9, bx = -1e9, by = -1e9; for (let i = 0; i < d.pts.length; i += 2) { ax = Math.min(ax, d.pts[i]); bx = Math.max(bx, d.pts[i]); ay = Math.min(ay, d.pts[i + 1]); by = Math.max(by, d.pts[i + 1]); } return bx * TILE >= bx0 && ax * TILE <= bx1 && by * TILE >= by0 && ay * TILE <= by1; }
      return (d.x + Math.max(d.w, 2)) * TILE >= bx0 && (d.x - 2) * TILE <= bx1 && (d.y + Math.max(d.h, 1)) * TILE >= by0 && (d.y - 1) * TILE <= by1;
    };
    for (const d of this.flat) if (hits(d) && ['court', 'track', 'gravel', 'pebbles', 'clover', 'path'].includes(d.kind)) drawFlatDeco(g, d, this.m);
    // 6. grass tufts overhanging hard-edged neighbours
    for (let y = y0 - 1; y <= y1 + 1; y++) for (let x = x0 - 1; x <= x1 + 1; x++) {
      if (m.get(x, y) !== T.GRASS) continue;
      const rng = new RNG(x * 7919 + y * 104729);
      for (const [dx, dy] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) {
        const nt = m.get(x + dx, y + dy);
        if (!SOFT_EDGE.has(nt)) continue;
        const ex = x * TILE + (dx > 0 ? TILE : 0), ey = y * TILE + (dy > 0 ? TILE : 0);
        const horiz = dy !== 0;
        g.fillStyle = 'rgba(30,35,20,0.16)';
        if (horiz) g.fillRect(x * TILE, ey + (dy > 0 ? 0 : -2), TILE, 2); else g.fillRect(ex + (dx > 0 ? 0 : -2), y * TILE, 2, TILE);
        for (let i = 0; i < 9; i++) {
          const p = rng.range(2, 30), len = rng.range(1.2, 4);
          const sx = horiz ? x * TILE + p : ex, sy = horiz ? ey : y * TILE + p;
          g.strokeStyle = rng.chance(0.5) ? '#5a703f' : '#748a52'; g.lineWidth = 0.9;
          g.beginPath(); g.moveTo(sx - dx * 1.5, sy - dy * 1.5); g.lineTo(sx + dx * len + (horiz ? rng.range(-1, 1) : 0), sy + dy * len + (horiz ? 0 : rng.range(-1, 1))); g.stroke();
        }
      }
    }
    // 7. wet sand along the waterline, shadows of walls
    for (let y = y0 - 1; y <= y1 + 1; y++) for (let x = x0 - 1; x <= x1 + 1; x++) {
      const t = m.get(x, y);
      const bx = x * TILE, by = y * TILE;
      if (this.wallish(x, y) || t === T.WATER || t === T.ROCK) continue;
      // wall above: contact shadow below the face
      if (this.wallish(x, y - 1)) {
        const per = m.get(x, y - 1) === T.PERIMETER;
        const top = by - TILE + (per ? PERIM_B1 : WALL_B1), len = per ? 22 : 12;
        const grd = g.createLinearGradient(0, top, 0, top + len); grd.addColorStop(0, `rgba(8,10,16,${per ? 0.42 : 0.34})`); grd.addColorStop(1, 'rgba(8,10,16,0)');
        g.fillStyle = grd; g.fillRect(bx, top, TILE, len);
        g.fillStyle = 'rgba(0,0,0,0.3)'; g.fillRect(bx, top, TILE, 1);
      }
      // wall to the west: cast shadow toward the east (light comes from the top-left)
      if (this.wallish(x - 1, y)) {
        const per = m.get(x - 1, y) === T.PERIMETER;
        const left = bx - TILE + (per ? PERIM_B1 : WALL_B1), len = per ? 22 : 13;
        const grd = g.createLinearGradient(left, 0, left + len, 0); grd.addColorStop(0, 'rgba(8,10,16,0.30)'); grd.addColorStop(1, 'rgba(8,10,16,0)');
        g.fillStyle = grd; g.fillRect(left, by, len, TILE);
      }
      if (this.wallish(x + 1, y)) {
        const per = m.get(x + 1, y) === T.PERIMETER;
        const right = bx + TILE + (per ? PERIM_B0 : WALL_B0);
        const grd = g.createLinearGradient(right, 0, right - 6, 0); grd.addColorStop(0, 'rgba(8,10,16,0.22)'); grd.addColorStop(1, 'rgba(8,10,16,0)');
        g.fillStyle = grd; g.fillRect(right - 6, by, 6, TILE);
      }
      // fences and cell bars throw striped shadows
      if (t === T.BARS) {
        g.strokeStyle = 'rgba(10,12,18,0.13)'; g.lineWidth = 1.4;
        for (let i = 2; i < TILE; i += 4) { g.beginPath(); g.moveTo(bx + i, by + 16); g.lineTo(bx + i + 9, by + 34); g.stroke(); }
        g.fillStyle = 'rgba(10,12,18,0.18)'; g.fillRect(bx, by + 16, TILE, 2.5);
      }
      if (t === T.FENCE) { g.fillStyle = 'rgba(10,12,18,0.12)'; g.fillRect(bx + 2, by + 17, TILE, 3); }
    }
    // 8. painted lines, stencils, rugs, stains, puddles
    for (const d of this.flat) if (hits(d) && !['court', 'track', 'gravel', 'pebbles', 'clover', 'path'].includes(d.kind)) drawFlatDeco(g, d, this.m);
    // 9. rocks in the surf, dock posts and their shadows on the water
    for (let y = y0 - 1; y <= y1 + 1; y++) for (let x = x0 - 1; x <= x1 + 1; x++) {
      const t = m.get(x, y);
      if (t === T.ROCK) drawRocks(g, x, y);
      if (t === T.WATER) {
        if (m.get(x - 1, y) === T.DOCK || m.get(x, y - 1) === T.DOCK) {
          g.fillStyle = 'rgba(5,15,25,0.35)';
          if (m.get(x - 1, y) === T.DOCK) g.fillRect(x * TILE, y * TILE, 10, TILE);
          if (m.get(x, y - 1) === T.DOCK) g.fillRect(x * TILE, y * TILE, TILE, 10);
        }
      }
      if (t === T.DOCK) {
        g.fillStyle = 'rgba(0,0,0,0.25)';
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1]]) {
          if (m.get(x + dx, y + dy) !== T.WATER) continue;
          const px = x * TILE + (dx > 0 ? TILE - 3 : dx < 0 ? 3 : 16), py = y * TILE + (dy > 0 ? TILE - 3 : 16);
          g.fillStyle = 'rgba(0,0,0,0.3)'; g.beginPath(); g.ellipse(px + 2, py + 3, 4.5, 3, 0, 0, 7); g.fill();
          g.fillStyle = '#4e3a28'; g.beginPath(); g.arc(px, py, 3.6, 0, 7); g.fill();
          g.fillStyle = '#7a5f45'; g.beginPath(); g.arc(px - 0.6, py - 0.6, 2.6, 0, 7); g.fill();
          g.strokeStyle = 'rgba(40,28,18,0.6)'; g.lineWidth = 0.4; g.beginPath(); g.arc(px - 0.6, py - 0.6, 1.4, 0, 7); g.stroke();
        }
      }
    }
    return out;
  }

  private nearLand(x: number, y: number) {
    for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) { const t = this.m.get(x + i, y + j); if (t !== T.WATER && t !== T.ROCK) return true; }
    return false;
  }

  /** Natural ground (grass / sand / sea) for one chunk, with smooth organic contours and surf masks. */
  private bakeCoast(g: CanvasRenderingContext2D, x0: number, y0: number, out: Chunk) {
    const m = this.m, N = CH * TILE, P = 3, TW = CH + P * 2;
    const land = new Float32Array(TW * TW), grass = new Float32Array(TW * TW);
    const raw = (x: number, y: number, k: 0 | 1) => {
      const t = m.get(x, y);
      if (x <= 0 || y <= 0 || x >= MAP_W - 1 || y >= MAP_H - 1) return 0; // keep the beach off the map edge
      if (k === 0) return t === T.WATER || t === T.ROCK ? 0 : 1;
      return t === T.SAND || t === T.WATER || t === T.ROCK ? 0 : 1;
    };
    for (let j = 0; j < TW; j++) for (let i = 0; i < TW; i++) {
      const x = x0 - P + i, y = y0 - P + j;
      for (const k of [0, 1] as const) {
        let s = 0;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) s += raw(x + dx, y + dy, k) * (dx === 0 && dy === 0 ? 4 : dx === 0 || dy === 0 ? 2 : 1);
        (k === 0 ? land : grass)[j * TW + i] = s / 16;
      }
    }
    const hn = (a: number, b: number) => { const v = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return v - Math.floor(v); };
    const vnoise = (x: number, y: number) => { const gx = Math.floor(x), gy = Math.floor(y), fx = x - gx, fy = y - gy; const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy); const a = hn(gx, gy), b = hn(gx + 1, gy), c2 = hn(gx, gy + 1), d = hn(gx + 1, gy + 1); return a + (b - a) * sx + (c2 - a) * sy + (a - b - c2 + d) * sx * sy; };
    const sample = (arr: Float32Array, px: number, py: number) => {
      const u = px / TILE - 0.5 + P, v = py / TILE - 0.5 + P;
      const i = Math.floor(u), j = Math.floor(v); let fu = u - i, fv = v - j;
      fu = fu * fu * (3 - 2 * fu); fv = fv * fv * (3 - 2 * fv);
      const a = arr[j * TW + i], b = arr[j * TW + i + 1], c2 = arr[(j + 1) * TW + i], d = arr[(j + 1) * TW + i + 1];
      return a + (b - a) * fu + (c2 - a) * fv + (a - b - c2 + d) * fu * fv;
    };
    const mk = () => { const cv = document.createElement('canvas'); cv.width = N; cv.height = N; return cv; };
    const gm = mk(), em = mk(), wm = mk(), fa = mk(), fb = mk();
    const gd = new ImageData(N, N), ed = new ImageData(N, N), wd = new ImageData(N, N), fad = new ImageData(N, N), fbd = new ImageData(N, N);
    let anyFoam = false;
    const ss = (e0: number, e1: number, v: number) => { const t = Math.min(1, Math.max(0, (v - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };
    for (let py = 0; py < N; py++) for (let px = 0; px < N; px++) {
      const wx = x0 * TILE + px, wy = y0 * TILE + py;
      const nz = (vnoise(wx / 11, wy / 11) - 0.5) * 0.16 + (vnoise(wx / 4, wy / 4) - 0.5) * 0.05;
      const f = sample(land, px, py) + nz + (vnoise(wx / 47 + 9, wy / 47) - 0.5) * 0.3, gr = sample(grass, px, py) + nz * 1.4;
      const k = (py * N + px) * 4;
      const landA = ss(0.47, 0.53, f);
      ed.data[k + 3] = (1 - landA) * 255;
      gd.data[k + 3] = ss(0.46, 0.54, gr) * 255;
      if (f > 0.5 && f < 0.66) { wd.data[k] = 82; wd.data[k + 1] = 70; wd.data[k + 2] = 50; wd.data[k + 3] = (1 - ss(0.5, 0.66, f)) * 120; }
      if (f < 0.5 && f > 0.3) {
        anyFoam = true;
        const a = f > 0.42 ? ss(0.42, 0.49, f) * 0.85 : 0;
        fad.data[k] = fad.data[k + 1] = fad.data[k + 2] = 240; fad.data[k + 3] = a * 255;
        const b2 = Math.max(0, 1 - Math.abs(f - 0.36) / 0.035);
        fbd.data[k] = fbd.data[k + 1] = fbd.data[k + 2] = 235; fbd.data[k + 3] = b2 * 200;
      }
    }
    gm.getContext('2d')!.putImageData(gd, 0, 0); em.getContext('2d')!.putImageData(ed, 0, 0); wm.getContext('2d')!.putImageData(wd, 0, 0);
    // sand everywhere natural, grass on top through its mask, then cut the sea out
    for (let y = y0; y < y0 + CH; y++) for (let x = x0; x < x0 + CH; x++) {
      const t = m.get(x, y);
      if (!NATURAL.has(t) && !(t === T.WALL || t === T.PERIMETER || t === T.FENCE)) continue;
      g.drawImage(floorTex(T.SAND, tileVariant(x, y)), x * TILE, y * TILE, TILE, TILE);
    }
    const [gc, gg] = mkCanvas(N, N);
    gg.translate(-x0 * TILE, -y0 * TILE);
    for (let y = y0; y < y0 + CH; y++) for (let x = x0; x < x0 + CH; x++) gg.drawImage(floorTex(T.GRASS, tileVariant(x, y)), x * TILE, y * TILE, TILE, TILE);
    gg.setTransform(1, 0, 0, 1, 0, 0); gg.globalCompositeOperation = 'destination-in'; gg.drawImage(gm, 0, 0, gc.width, gc.height);
    g.drawImage(gc, x0 * TILE, y0 * TILE, N, N);
    g.drawImage(wm, x0 * TILE, y0 * TILE, N, N);
    g.save(); g.globalCompositeOperation = 'destination-out'; g.drawImage(em, x0 * TILE, y0 * TILE, N, N); g.restore();
    // scattered shells and pebbles on the beach
    if (anyFoam) { fa.getContext('2d')!.putImageData(fad, 0, 0); fb.getContext('2d')!.putImageData(fbd, 0, 0); out.foamA = fa; out.foamB = fb; }
  }
}

function drawRocks(g: CanvasRenderingContext2D, x: number, y: number) {
  const rng = new RNG(x * 31 + y * 977);
  const n = 2 + Math.floor(rng.range(0, 2));
  for (let i = 0; i < n; i++) {
    const cx = x * TILE + rng.range(8, 24), cy = y * TILE + rng.range(10, 24), r = rng.range(7, 12) * (i === 0 ? 1.2 : 0.8);
    g.fillStyle = 'rgba(5,20,30,0.45)'; g.beginPath(); g.ellipse(cx + 3, cy + 4, r * 1.05, r * 0.7, 0, 0, 7); g.fill();
    g.fillStyle = '#4b4f50'; g.beginPath(); g.ellipse(cx, cy, r, r * 0.78, rng.range(-0.4, 0.4), 0, 7); g.fill();
    g.fillStyle = '#6c706f'; g.beginPath(); g.ellipse(cx - r * 0.18, cy - r * 0.2, r * 0.75, r * 0.52, rng.range(-0.4, 0.4), 0, 7); g.fill();
    g.fillStyle = '#878a86'; g.beginPath(); g.ellipse(cx - r * 0.3, cy - r * 0.35, r * 0.35, r * 0.22, -0.3, 0, 7); g.fill();
    g.fillStyle = 'rgba(40,60,40,0.35)'; g.beginPath(); g.ellipse(cx + r * 0.2, cy + r * 0.45, r * 0.6, r * 0.2, 0, 0, 7); g.fill();
  }
}

/** smooth polyline through points (tile units) */
function smoothPath(g: CanvasRenderingContext2D, pts: number[]) {
  g.beginPath(); g.moveTo(pts[0] * TILE, pts[1] * TILE);
  if (pts.length === 4) { g.lineTo(pts[2] * TILE, pts[3] * TILE); return; }
  for (let i = 2; i < pts.length - 2; i += 2) {
    const mx = (pts[i] + pts[i + 2]) / 2, my = (pts[i + 1] + pts[i + 3]) / 2;
    g.quadraticCurveTo(pts[i] * TILE, pts[i + 1] * TILE, mx * TILE, my * TILE);
  }
  g.lineTo(pts[pts.length - 2] * TILE, pts[pts.length - 1] * TILE);
}
function blob(g: CanvasRenderingContext2D, cx: number, cy: number, rx: number, ry: number, rng: RNG, n = 4) {
  // union of ellipses filled once, so overlaps don't darken
  g.beginPath();
  for (let i = 0; i < n; i++) { const ex = cx + rng.range(-rx, rx) * 0.45, ey = cy + rng.range(-ry, ry) * 0.45, a = rx * rng.range(0.45, 0.75), b = ry * rng.range(0.45, 0.75), r = rng.range(0, 3); g.moveTo(ex + a * Math.cos(r), ey + a * Math.sin(r)); g.ellipse(ex, ey, a, b, r, 0, Math.PI * 2); }
  g.fill('nonzero');
}

export function drawFlatDeco(g: CanvasRenderingContext2D, d: Deco, m: WorldMap) {
  const x = d.x * TILE, y = d.y * TILE, w = d.w * TILE, h = d.h * TILE;
  const rng = new RNG(d.seed * 7 + 3);
  g.save();
  switch (d.kind) {
    case 'rug': {
      const col = d.color || '#5c4a2e';
      g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(x + 1, y + 1.5, w, h);
      g.fillStyle = col; g.fillRect(x, y, w, h);
      g.strokeStyle = shade(col, 0.35); g.lineWidth = 2; g.strokeRect(x + 4, y + 4, w - 8, h - 8);
      g.strokeStyle = shade(col, -0.3); g.lineWidth = 1; g.strokeRect(x + 7, y + 7, w - 14, h - 14);
      const cx = x + w / 2, cy = y + h / 2;
      g.strokeStyle = shade(col, 0.3); g.lineWidth = 1.2; g.globalAlpha = 0.7;
      g.beginPath(); g.ellipse(cx, cy, w * 0.18, h * 0.2, 0, 0, 7); g.stroke();
      g.fillStyle = shade(col, -0.2); g.beginPath(); g.ellipse(cx, cy, w * 0.12, h * 0.13, 0, 0, 7); g.fill();
      g.fillStyle = shade(col, 0.3); for (const [dx, dy] of [[0.18, 0.2], [0.82, 0.2], [0.18, 0.8], [0.82, 0.8]]) { g.beginPath(); g.arc(x + w * dx, y + h * dy, 3, 0, 7); g.fill(); }
      g.globalAlpha = 1;
      g.strokeStyle = shade(col, 0.45); g.lineWidth = 0.6;
      for (let yy = y + 2; yy < y + h - 1; yy += 2) { g.beginPath(); g.moveTo(x - 2, yy); g.lineTo(x, yy); g.moveTo(x + w, yy); g.lineTo(x + w + 2, yy); g.stroke(); }
      for (let i = 0; i < 160; i++) { g.fillStyle = `rgba(0,0,0,${rng.range(0.03, 0.08)})`; g.fillRect(x + rng.range(0, w), y + rng.range(0, h), 0.8, 0.8); }
      break;
    }
    case 'puddle': {
      // dark wet patch with a sky-coloured sheen and a bright specular edge
      g.fillStyle = 'rgba(30,38,46,0.16)'; blob(g, x + w / 2, y + h / 2, w / 2, h / 2, rng, 6);
      g.fillStyle = 'rgba(170,190,205,0.10)'; blob(g, x + w / 2 - 1.5, y + h / 2 - 1, w * 0.34, h * 0.3, new RNG(d.seed * 7 + 3), 4);
      g.strokeStyle = 'rgba(240,248,255,0.30)'; g.lineWidth = 0.7; g.lineCap = 'round';
      g.beginPath(); g.moveTo(x + w * 0.28, y + h * 0.38); g.lineTo(x + w * 0.48, y + h * 0.33); g.stroke();
      g.beginPath(); g.moveTo(x + w * 0.56, y + h * 0.36); g.lineTo(x + w * 0.62, y + h * 0.35); g.stroke();
      break;
    }
    case 'stain': g.fillStyle = 'rgba(55,45,30,0.06)'; blob(g, x + w / 2, y + h / 2, w / 2, h / 2, rng, 7); g.fillStyle = 'rgba(55,45,30,0.05)'; blob(g, x + w / 2 + 2, y + h / 2, w / 3, h / 3, rng, 3); break;
    case 'oil': g.fillStyle = 'rgba(12,12,16,0.16)'; blob(g, x + w / 2, y + h / 2, w / 2, h / 2, rng, 6); g.fillStyle = 'rgba(12,12,16,0.14)'; blob(g, x + w / 2, y + h / 2, w / 4, h / 4, rng, 3); g.strokeStyle = 'rgba(130,90,170,0.12)'; g.lineWidth = 1; g.beginPath(); g.ellipse(x + w / 2, y + h / 2, w * 0.25, h * 0.2, 0, 0, 7); g.stroke(); break;
    case 'crack': {
      g.strokeStyle = 'rgba(25,22,20,0.45)'; g.lineWidth = 0.6;
      g.beginPath(); let px = x, py = y + h / 2; g.moveTo(px, py);
      for (let i = 0; i < 6; i++) { px += w / 6; py += rng.range(-4, 4); g.lineTo(px, py); if (rng.chance(0.3)) { g.moveTo(px, py); g.lineTo(px + rng.range(-5, 5), py + rng.range(3, 7)); g.moveTo(px, py); } }
      g.stroke(); break;
    }
    case 'line': {
      const pts = d.pts!;
      g.strokeStyle = d.color || '#d9b44a'; g.lineWidth = d.size || 2; g.globalAlpha = 0.62; g.lineCap = 'butt';
      if (d.dash) g.setLineDash([10, 8]);
      g.beginPath(); g.moveTo(pts[0] * TILE, pts[1] * TILE); for (let i = 2; i < pts.length; i += 2) g.lineTo(pts[i] * TILE, pts[i + 1] * TILE); g.stroke();
      g.setLineDash([]); g.globalAlpha = 1;
      wear(g, rng, pts[0] * TILE, pts[1] * TILE, pts[pts.length - 2] * TILE, pts[pts.length - 1] * TILE, d.size || 2);
      break;
    }
    case 'text': {
      g.font = `600 ${d.size || 10}px Oswald, Impact, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
      try { (g as any).letterSpacing = `${(d.size || 10) * 0.18}px`; } catch { /* older browsers */ }
      g.fillStyle = d.color || '#e6e1d3'; g.globalAlpha = 0.55; g.fillText(d.text || '', x, y);
      g.globalAlpha = 1;
      for (let i = 0; i < 40; i++) { g.fillStyle = `rgba(90,85,78,${rng.range(0.2, 0.5)})`; g.fillRect(x + rng.range(-40, 40), y + rng.range(-6, 6), rng.range(0.5, 1.6), 0.7); }
      break;
    }
    case 'arrow': {
      g.translate(x, y); g.rotate(d.rot || 0); g.fillStyle = d.color || '#e6e1d3'; g.globalAlpha = 0.5;
      g.beginPath(); g.moveTo(-10, -3); g.lineTo(3, -3); g.lineTo(3, -8); g.lineTo(12, 0); g.lineTo(3, 8); g.lineTo(3, 3); g.lineTo(-10, 3); g.closePath(); g.fill();
      break;
    }
    case 'hatch': {
      g.beginPath(); g.rect(x, y, w, h); g.clip();
      g.fillStyle = d.color || '#d9b44a'; g.globalAlpha = 0.6;
      for (let i = -h; i < w + h; i += 8) { g.beginPath(); g.moveTo(x + i, y + h); g.lineTo(x + i + h, y); g.lineTo(x + i + h + 4, y); g.lineTo(x + i + 4, y + h); g.closePath(); g.fill(); }
      g.strokeStyle = d.color || '#d9b44a'; g.lineWidth = 1.5; g.strokeRect(x + 0.75, y + 0.75, w - 1.5, h - 1.5);
      break;
    }
    case 'rect': {
      if (d.dash) { g.strokeStyle = d.color || '#d9b44a'; g.globalAlpha = 0.55; g.lineWidth = 1.8; g.setLineDash([7, 5]); g.strokeRect(x, y, w, h); }
      else if (d.color && d.color.startsWith('rgba')) { g.fillStyle = d.color; g.fillRect(x, y, w, h); }
      else { g.strokeStyle = d.color || '#fff'; g.globalAlpha = 0.5; g.lineWidth = 1.6; g.strokeRect(x, y, w, h); }
      break;
    }
    case 'sawdust': {
      for (let i = 0; i < 70; i++) { g.fillStyle = rng.chance(0.5) ? 'rgba(214,184,128,0.55)' : 'rgba(180,150,100,0.5)'; const a = rng.range(0, 6.28), r = Math.sqrt(rng.next()); g.fillRect(x + w / 2 + Math.cos(a) * r * w / 2, y + h / 2 + Math.sin(a) * r * h / 2, rng.range(0.6, 1.6), 0.7); }
      g.strokeStyle = 'rgba(214,184,128,0.6)'; g.lineWidth = 0.5; for (let i = 0; i < 5; i++) { g.beginPath(); g.arc(x + rng.range(0, w), y + rng.range(0, h), 1.3, 0, 4); g.stroke(); }
      break;
    }
    case 'path': {
      const sz = (d.size || 0.8) * TILE;
      g.lineCap = 'round'; g.lineJoin = 'round';
      // worn grass: thinned, browner turf with bare dirt down the middle
      g.strokeStyle = 'rgba(105,100,60,0.22)'; g.lineWidth = sz * 1.5; smoothPath(g, d.pts!); g.stroke();
      g.strokeStyle = 'rgba(118,98,68,0.32)'; g.lineWidth = sz * 0.9; smoothPath(g, d.pts!); g.stroke();
      g.strokeStyle = 'rgba(128,106,76,0.35)'; g.lineWidth = sz * 0.45; smoothPath(g, d.pts!); g.stroke();
      const pts = d.pts!;
      for (let i = 0; i < pts.length - 2; i += 2) {
        const ax = pts[i] * TILE, ay = pts[i + 1] * TILE, bx = pts[i + 2] * TILE, by = pts[i + 3] * TILE, n = Math.hypot(bx - ax, by - ay) / 2;
        for (let k = 0; k < n; k++) { const tt = rng.next(), o = rng.range(-sz * 0.6, sz * 0.6); g.fillStyle = rng.chance(0.5) ? 'rgba(95,116,70,0.55)' : 'rgba(150,128,96,0.5)'; g.fillRect(ax + (bx - ax) * tt + o * 0.7, ay + (by - ay) * tt + o * 0.7, 1.3, 1.3); }
      }
      break;
    }
    case 'flowers': {
      for (let i = 0; i < 6 * d.w * d.h; i++) {
        const fx = x + rng.range(2, w - 2), fy = y + rng.range(2, h - 2);
        g.fillStyle = 'rgba(60,85,40,0.7)'; g.beginPath(); g.ellipse(fx, fy + 1, 2.2, 1.2, 0, 0, 7); g.fill();
        g.fillStyle = rng.pick(['#e9e4d2', '#e2cf72', '#b9a3c9', '#e9e4d2']); g.beginPath(); g.arc(fx, fy, 1.05, 0, 7); g.fill();
      }
      break;
    }
    case 'clover': {
      for (let i = 0; i < 14 * d.w * d.h; i++) { g.fillStyle = rng.chance(0.5) ? 'rgba(70,100,50,0.45)' : 'rgba(110,135,80,0.35)'; g.beginPath(); g.arc(x + rng.range(0, w), y + rng.range(0, h), rng.range(1, 2.4), 0, 7); g.fill(); }
      break;
    }
    case 'pebbles': {
      for (let i = 0; i < 10 * d.w * d.h; i++) { const px = x + rng.range(0, w), py = y + rng.range(0, h); g.fillStyle = 'rgba(40,40,35,0.3)'; g.beginPath(); g.ellipse(px + 0.5, py + 0.6, 1.3, 0.9, 0, 0, 7); g.fill(); g.fillStyle = rng.pick(['#a39d90', '#8e897e', '#b8b2a5']); g.beginPath(); g.ellipse(px, py, 1.2, 0.85, 0, 0, 7); g.fill(); }
      break;
    }
    case 'floordrain': {
      g.fillStyle = 'rgba(0,0,0,0.25)'; g.beginPath(); g.arc(x, y, 6.5, 0, 7); g.fill();
      g.fillStyle = '#7d8286'; g.beginPath(); g.arc(x, y, 5.5, 0, 7); g.fill();
      g.fillStyle = '#2a2d30'; g.beginPath(); g.arc(x, y, 4.3, 0, 7); g.fill();
      g.fillStyle = '#7d8286'; for (let i = -3; i <= 3; i += 1.5) g.fillRect(x + i - 0.35, y - 3.8, 0.7, 7.6);
      g.strokeStyle = 'rgba(255,255,255,0.25)'; g.lineWidth = 0.6; g.beginPath(); g.arc(x, y, 5.5, Math.PI, Math.PI * 1.6); g.stroke();
      break;
    }
    case 'mat': {
      g.fillStyle = 'rgba(0,0,0,0.2)'; g.fillRect(x + 1, y + 1, w, h);
      g.fillStyle = '#3a3c3d'; g.fillRect(x, y, w, h); g.fillStyle = '#2c2e2f'; for (let i = 3; i < w - 2; i += 3) g.fillRect(x + i, y + 2, 1.2, h - 4);
      break;
    }
    case 'tiremarks': {
      g.strokeStyle = 'rgba(20,20,22,0.18)'; g.lineWidth = 3.5;
      for (const off of [0, 22]) { g.beginPath(); g.moveTo(x, y + off * 0.3 + 6); g.bezierCurveTo(x + w * 0.3, y + off + 4, x + w * 0.6, y + off - 2, x + w, y + off + 8); g.stroke(); }
      break;
    }
    case 'rope': {
      g.strokeStyle = 'rgba(0,0,0,0.25)'; g.lineWidth = 2.2; g.beginPath(); for (let a = 0; a < 6 * Math.PI; a += 0.2) { const r = 2 + a * 0.55; g.lineTo(x + 16 + Math.cos(a) * r + 1, y + 16 + Math.sin(a) * r * 0.75 + 1.5); } g.stroke();
      g.strokeStyle = '#b59a6a'; g.lineWidth = 1.8; g.beginPath(); for (let a = 0; a < 6 * Math.PI; a += 0.2) { const r = 2 + a * 0.55; g.lineTo(x + 16 + Math.cos(a) * r, y + 16 + Math.sin(a) * r * 0.75); } g.stroke();
      break;
    }
    case 'gravel': {
      for (let ty = d.y; ty < d.y + d.h; ty++) for (let tx = d.x; tx < d.x + d.w; tx++) {
        if (m.get(tx, ty) !== T.GRASS) continue;
        const r2 = new RNG(tx * 131 + ty * 7);
        const bx = tx * TILE, by = ty * TILE;
        g.fillStyle = '#8a867c'; g.fillRect(bx, by, TILE, TILE);
        for (let i = 0; i < 70; i++) { g.fillStyle = r2.pick(['#a29d92', '#77736a', '#b5b0a4', '#6a665e']); g.globalAlpha = r2.range(0.5, 0.9); g.beginPath(); g.ellipse(bx + r2.range(0, 32), by + r2.range(0, 32), r2.range(0.6, 1.4), r2.range(0.5, 1), r2.range(0, 3), 0, 7); g.fill(); }
        g.globalAlpha = 1;
        // ragged edge into the grass
        for (const [dx, dy] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) {
          if (m.get(tx + dx, ty + dy) !== T.GRASS) continue;
          const inside = tx + dx >= d.x && tx + dx < d.x + d.w && ty + dy >= d.y && ty + dy < d.y + d.h;
          if (inside) continue;
          for (let i = 0; i < 10; i++) { const p = r2.range(0, 32); g.fillStyle = '#5f7446'; g.globalAlpha = 0.8; g.beginPath(); g.arc(dy ? bx + p : bx + (dx > 0 ? 32 : 0), dy ? by + (dy > 0 ? 32 : 0) : by + p, r2.range(1, 2.6), 0, 7); g.fill(); }
          g.globalAlpha = 1;
        }
      }
      break;
    }
    case 'court': {
      const X0 = x + 10, Y0 = y + 10, X1 = x + w - 10, Y1 = y + h - 10, cy = (Y0 + Y1) / 2, cx = (X0 + X1) / 2;
      g.fillStyle = '#4f7377'; g.fillRect(X0, Y0, X1 - X0, Y1 - Y0);
      for (let i = 0; i < 400; i++) { g.fillStyle = `rgba(${rng.chance(0.5) ? '255,255,255' : '0,0,0'},0.035)`; g.fillRect(X0 + rng.range(0, X1 - X0), Y0 + rng.range(0, Y1 - Y0), 1.4, 1.4); }
      const keyW = 84, keyD = 92;
      g.fillStyle = '#7a4c3d';
      g.fillRect(X0, cy - keyW / 2, keyD, keyW); g.fillRect(X1 - keyD, cy - keyW / 2, keyD, keyW);
      g.beginPath(); g.arc(cx, cy, 30, 0, 7); g.fill();
      g.strokeStyle = 'rgba(235,230,215,0.85)'; g.lineWidth = 2;
      g.strokeRect(X0, Y0, X1 - X0, Y1 - Y0);
      g.beginPath(); g.moveTo(cx, Y0); g.lineTo(cx, Y1); g.stroke();
      g.beginPath(); g.arc(cx, cy, 30, 0, 7); g.stroke();
      g.strokeRect(X0, cy - keyW / 2, keyD, keyW); g.strokeRect(X1 - keyD, cy - keyW / 2, keyD, keyW);
      g.beginPath(); g.arc(X0 + keyD, cy, 28, -Math.PI / 2, Math.PI / 2); g.stroke();
      g.beginPath(); g.arc(X1 - keyD, cy, 28, Math.PI / 2, Math.PI * 1.5); g.stroke();
      g.setLineDash([5, 5]);
      g.beginPath(); g.arc(X0 + keyD, cy, 28, Math.PI / 2, Math.PI * 1.5); g.stroke();
      g.beginPath(); g.arc(X1 - keyD, cy, 28, -Math.PI / 2, Math.PI / 2); g.stroke();
      g.setLineDash([]);
      const r3 = (Y1 - Y0) / 2 - 12;
      g.beginPath(); g.moveTo(X0, cy - r3); g.lineTo(X0 + 24, cy - r3); g.arc(X0 + 24, cy, r3, -Math.PI / 2, Math.PI / 2); g.lineTo(X0, cy + r3); g.stroke();
      g.beginPath(); g.moveTo(X1, cy - r3); g.lineTo(X1 - 24, cy - r3); g.arc(X1 - 24, cy, r3, -Math.PI / 2, Math.PI / 2, true); g.lineTo(X1, cy + r3); g.stroke();
      // scuffs from play
      for (let i = 0; i < 12; i++) { g.strokeStyle = `rgba(20,25,25,${rng.range(0.06, 0.14)})`; g.lineWidth = rng.range(1, 2.5); const sx = rng.range(X0 + 20, X1 - 20), sy = rng.range(Y0 + 10, Y1 - 10); g.beginPath(); g.moveTo(sx, sy); g.quadraticCurveTo(sx + rng.range(-8, 8), sy + rng.range(-6, 6), sx + rng.range(-14, 14), sy + rng.range(-4, 4)); g.stroke(); }
      break;
    }
    case 'track': {
      const X0 = x + 16, Y0 = y + 16, X1 = x + w - 16, Y1 = y + h - 16, r = 34;
      const rr = (off: number) => { g.beginPath(); g.roundRect(X0 - off, Y0 - off, X1 - X0 + off * 2, Y1 - Y0 + off * 2, Math.max(2, r + off)); };
      g.lineJoin = 'round';
      g.strokeStyle = 'rgba(40,30,20,0.25)'; g.lineWidth = 32; rr(0); g.stroke();
      g.strokeStyle = '#94604d'; g.lineWidth = 29; rr(0); g.stroke();
      // texture: speckle along the ring
      const per = 2 * (X1 - X0 + Y1 - Y0);
      for (let i = 0; i < 1600; i++) {
        let s = rng.range(0, per), px: number, py: number;
        if (s < X1 - X0) { px = X0 + s; py = Y0; } else if ((s -= X1 - X0) < Y1 - Y0) { px = X1; py = Y0 + s; } else if ((s -= Y1 - Y0) < X1 - X0) { px = X1 - s; py = Y1; } else { s -= X1 - X0; px = X0; py = Y1 - s; }
        const o = rng.range(-13, 13);
        if (py === Y0 || py === Y1) py += o; else px += o;
        if ((px < X0 + r && py < Y0 + r) || (px > X1 - r && py < Y0 + r) || (px < X0 + r && py > Y1 - r) || (px > X1 - r && py > Y1 - r)) continue;
        g.fillStyle = rng.chance(0.5) ? 'rgba(255,220,190,0.12)' : 'rgba(60,30,20,0.14)'; g.fillRect(px, py, 1.2, 1.2);
      }
      g.strokeStyle = 'rgba(240,235,222,0.75)'; g.lineWidth = 1.2; rr(-13); g.stroke(); rr(13); g.stroke();
      g.setLineDash([8, 7]); g.strokeStyle = 'rgba(240,235,222,0.55)'; rr(0); g.stroke(); g.setLineDash([]);
      // start line + lane numbers
      g.fillStyle = 'rgba(240,235,222,0.8)'; g.fillRect(X0 + 150, Y1 - 14, 2, 28);
      g.font = '600 7px Oswald, sans-serif'; g.textAlign = 'center'; g.fillText('1', X0 + 160, Y1 - 4); g.fillText('2', X0 + 160, Y1 + 10);
      break;
    }
  }
  g.restore();
}
function wear(g: CanvasRenderingContext2D, rng: RNG, ax: number, ay: number, bx: number, by: number, size: number) {
  const n = Math.hypot(bx - ax, by - ay) / 3;
  for (let i = 0; i < n; i++) { const t = rng.next(); g.fillStyle = `rgba(110,105,96,${rng.range(0.2, 0.55)})`; g.fillRect(ax + (bx - ax) * t + rng.range(-size, size) * 0.5, ay + (by - ay) * t + rng.range(-size, size) * 0.5, rng.range(0.6, 2), 0.8); }
}
