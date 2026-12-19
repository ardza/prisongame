import { drawGuide } from './guidefx';
import { Game } from '../game/game';
import { TILE, MAP_W, MAP_H, T, Obj, Door } from '../world/map';
import { wallFace, capPattern, razorCoil, waveTexture, fenceMesh, faceStyleFor, FaceStyle, RES } from './textures';
import { FloorBaker, CH, WALL_B0, WALL_B1, PERIM_B0, PERIM_B1 } from './floorbake';
import { drawProp, drawDeco, drawWallDeco } from './props';
import { drawActor, personSortKey } from './people';
import { drawDropBag, drawDropPulse } from '../ui/factionsui';
import { itemIcon } from '../ui/icons';
import { pushHoops, drawHoopsScreen } from '../ui/hoopsui';
import { fx } from './fx';
import { pushRiotDrawables, drawRiotLit, drawRiotScreen } from './riotfx';
import { pushPopDrawables } from './popfx';
import { clamp, shade, hash2 } from '../core/util';

const WALL_H = 26;
const PERIM_H = 46;
const DEPTH_PAD = 26;
const isWallish = (t: T) => t === T.WALL || t === T.PERIMETER;

export class Renderer {
  ctx: CanvasRenderingContext2D;
  light: HTMLCanvasElement; lctx: CanvasRenderingContext2D;
  amb: HTMLCanvasElement; actx: CanvasRenderingContext2D; ambData: ImageData;
  cam = { x: 0, y: 0, zoom: 2 };
  W = 0; H = 0; dpr = 1;
  t = 0;

  constructor(public canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d')!;
    this.light = document.createElement('canvas'); this.lctx = this.light.getContext('2d')!;
    this.amb = document.createElement('canvas'); this.amb.width = MAP_W; this.amb.height = MAP_H;
    this.actx = this.amb.getContext('2d')!; this.ambData = this.actx.createImageData(MAP_W, MAP_H);
    this.resize();
    window.addEventListener('resize', () => this.resize());
  }
  resize() {
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.W = window.innerWidth; this.H = window.innerHeight;
    this.canvas.width = this.W * this.dpr; this.canvas.height = this.H * this.dpr;
    this.light.width = Math.ceil(this.W / 2); this.light.height = Math.ceil(this.H / 2);
  }

  screenToWorld(sx: number, sy: number) { return { x: (sx - this.W / 2) / this.cam.zoom + this.cam.x, y: (sy - this.H / 2) / this.cam.zoom + this.cam.y }; }

  render(g: Game, dt: number) {
    this.t += dt;
    // character animation, particles, camera follow / look-ahead / smooth zoom / shake
    const { shx, shy } = fx.frame(g, this, dt);
    const ctx = this.ctx, cam = this.cam, z = cam.zoom;

    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.fillStyle = '#0b1218'; ctx.fillRect(0, 0, this.W, this.H);
    ctx.setTransform(this.dpr * z, 0, 0, this.dpr * z, this.dpr * (this.W / 2 - cam.x * z + shx), this.dpr * (this.H / 2 - cam.y * z + shy));

    const vw = this.W / z, vh = this.H / z;
    const x0 = Math.max(0, Math.floor((cam.x - vw / 2) / TILE) - 1), x1 = Math.min(MAP_W - 1, Math.ceil((cam.x + vw / 2) / TILE) + 1);
    const y0 = Math.max(0, Math.floor((cam.y - vh / 2) / TILE) - 1), y1 = Math.min(MAP_H - 1, Math.ceil((cam.y + vh / 2) / TILE) + 2);
    const m = g.map;

    // ── floors ──
    // animated sea underneath, then the baked ground layer (floors, markings, shadows, decals)
    this.drawWater(g, x0, x1, y0, y1);
    this.drawGround(g, x0, x1, y0, y1);
    // dirt hole when digging
    if (g.dig > 0) {
      const d = m.digSpot; ctx.fillStyle = `rgba(20,14,10,${0.3 + g.dig / 200})`;
      ctx.beginPath(); ctx.ellipse(d.x * TILE + 16, d.y * TILE + 26, 6 + g.dig / 12, 4 + g.dig / 20, 0, 0, 7); ctx.fill();
    }
    // flat objects (rugs, drains, garden) drawn first
    for (const o of m.objs) if ((o.kind === 'garden' || o.kind === 'drain' || o.kind === 'shower') && this.inView(o.x, o.y, x0, x1, y0, y1)) this.drawObj(g, o);

    // vision cones (under everything tall)
    this.drawCones(g);

    // ── sorted drawables ──
    const list: { k: number; f: () => void }[] = [];
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const t = m.get(x, y);
      if (isWallish(t)) list.push({ k: (y + 1) * TILE - 0.1, f: () => this.drawWall(g, x, y, t) });
      else if (t === T.FENCE) list.push({ k: y * TILE + 17, f: () => this.drawFence(g, x, y) });
      else if (t === T.BARS) list.push({ k: y * TILE + 17, f: () => this.drawBars(x, y, 0) });
    }
    for (const d of m.doors) if (d.x >= x0 && d.x <= x1 && d.y >= y0 && d.y <= y1) list.push({ k: d.horizontal ? d.y * TILE + 17 : (d.y + 1) * TILE - 0.2, f: () => this.drawDoor(g, d) });
    for (const o of m.objs) {
      if (o.kind === 'garden' || o.kind === 'drain' || o.kind === 'shower') continue;
      if (o.x + o.w < x0 || o.x > x1 || o.y + o.h < y0 || o.y > y1 + 2) continue;
      list.push({ k: (o.y + o.h) * TILE - 2, f: () => this.drawObj(g, o) });
    }
    this.pushDecor(g, list, x0, x1, y0, y1);
    for (const per of g.people) {
      if (per.hidden) continue;
      if (per.x < (x0 - 1) * TILE || per.x > (x1 + 1) * TILE || per.y < (y0 - 1) * TILE || per.y > (y1 + 2) * TILE) continue;
      list.push({ k: personSortKey(per), f: () => drawActor(ctx, per, g, this.t) });
    }
    if (g.uw?.drop) list.push({ k: g.uw.drop.y, f: () => drawDropBag(ctx, g) });
    for (const it of g.ground) if (it.x >= x0 * TILE - 32 && it.x <= (x1 + 1) * TILE + 32 && it.y >= y0 * TILE - 32 && it.y <= (y1 + 1) * TILE + 32) list.push({ k: it.y - 6, f: () => drawGroundItem(ctx, it, this.t) });
    pushRiotDrawables(list, ctx, g);
    if (g.hoops) pushHoops(list, ctx, g);
    pushPopDrawables(ctx, g, list, x0, x1, y0, y1);
    list.sort((a, b) => a.k - b.k);
    for (const it of list) it.f();
    fx.drawWorld(ctx, this);

    // ── lighting ──
    this.drawLighting(g, x0, x1, y0, y1);
    fx.drawEmissive(ctx, this);
    drawDropPulse(ctx, g);
    drawRiotLit(ctx, g, this.t);

    // ── overhead UI in world space ──
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.drawOverheads(g);
    fx.drawScreen(ctx, this, g);
    drawRiotScreen(ctx, this, g, this.t);
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0); drawGuide(ctx, this, g, dt);
    if (g.hoops) drawHoopsScreen(ctx, this, g);
  }

  private inView(x: number, y: number, x0: number, x1: number, y0: number, y1: number) { return x >= x0 - 4 && x <= x1 && y >= y0 - 4 && y <= y1; }

  private floorUnder(g: Game, x: number, y: number): T {
    const m = g.map;
    for (const [dx, dy] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) {
      const t = m.get(x + dx, y + dy);
      if (!isWallish(t) && t !== T.FENCE && t !== T.BARS && t !== T.WATER) return t;
    }
    return T.CONCRETE;
  }

  // ───────────────────────── ground & water ─────────────────────────
  private baker: FloorBaker | null = null;
  private bakerMap: unknown = null;
  private depth: HTMLCanvasElement | null = null;
  private wavePats: CanvasPattern[] = [];
  private capPats: Record<string, CanvasPattern> = {};
  private extraGlows: { x: number; y: number; r: number; c: string; a: number }[] = [];
  private getBaker(g: Game) {
    if (!this.baker || this.bakerMap !== g.map) { this.baker = new FloorBaker(g.map); this.bakerMap = g.map; this.depth = null; }
    return this.baker;
  }
  private wallAt(g: Game, x: number, y: number) { return isWallish(g.map.get(x, y)) || this.getBaker(g).pillars.has(y * MAP_W + x); }

  private drawGround(g: Game, x0: number, x1: number, y0: number, y1: number) {
    this.extraGlows.length = 0;
    const b = this.getBaker(g), ctx = this.ctx;
    const cx0 = Math.max(0, Math.floor(x0 / CH)), cx1 = Math.min(Math.ceil(MAP_W / CH) - 1, Math.floor(x1 / CH));
    const cy0 = Math.max(0, Math.floor(y0 / CH)), cy1 = Math.min(Math.ceil(MAP_H / CH) - 1, Math.floor(y1 / CH));
    for (let cy = cy0; cy <= cy1; cy++) for (let cx = cx0; cx <= cx1; cx++) ctx.drawImage(b.get(cx, cy).img, cx * CH * TILE, cy * CH * TILE, CH * TILE + 0.5, CH * TILE + 0.5);
  }

  private buildDepth(g: Game) {
    const PAD = DEPTH_PAD, CW = MAP_W + PAD * 2, CHh = MAP_H + PAD * 2;
    const c = document.createElement('canvas'); c.width = CW; c.height = CHh;
    const x = c.getContext('2d')!; const img = x.createImageData(CW, CHh);
    const m = g.map;
    const dist = new Int16Array(MAP_W * MAP_H).fill(99);
    const q: number[] = [];
    for (let i = 0; i < MAP_W * MAP_H; i++) { const t = m.tiles[i]; if (t !== T.WATER && t !== T.ROCK) { dist[i] = 0; q.push(i); } }
    for (let h = 0; h < q.length; h++) { const i = q[h], tx = i % MAP_W, ty = (i / MAP_W) | 0; for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const nx = tx + dx, ny = ty + dy; if (nx < 0 || ny < 0 || nx >= MAP_W || ny >= MAP_H) continue; const j = ny * MAP_W + nx; if (dist[j] > dist[i] + 1) { dist[j] = dist[i] + 1; q.push(j); } } }
    for (let py = 0; py < CHh; py++) for (let px = 0; px < CW; px++) {
      const tx = Math.min(MAP_W - 1, Math.max(0, px - PAD)), ty = Math.min(MAP_H - 1, Math.max(0, py - PAD));
      const out = Math.max(Math.abs(px - PAD - tx), Math.abs(py - PAD - ty));
      const d = Math.max(1, dist[ty * MAP_W + tx]) + out;
      const a = d === 1 ? 0.85 : d === 2 ? 0.5 : d === 3 ? 0.25 : d === 4 ? 0.1 : 0;
      // opaque: deep sea blended toward the shallow teal near land
      const k = (py * CW + px) * 4; img.data[k] = 24 + (46 - 24) * a; img.data[k + 1] = 50 + (104 - 50) * a; img.data[k + 2] = 63 + (112 - 63) * a; img.data[k + 3] = 255;
    }
    x.putImageData(img, 0, 0);
    return c;
  }

  private drawWater(g: Game, x0: number, x1: number, y0: number, y1: number) {
    const ctx = this.ctx, cam = this.cam, z = cam.zoom;
    const wx0 = cam.x - this.W / 2 / z - 40, wy0 = cam.y - this.H / 2 / z - 40, ww = this.W / z + 80, wh = this.H / z + 80;
    const m = g.map;
    let any = wx0 < 0 || wy0 < 0 || wx0 + ww > MAP_W * TILE || wy0 + wh > MAP_H * TILE;
    for (let y = y0; y <= y1 && !any; y++) for (let x = x0; x <= x1; x++) { const t = m.get(x, y); if (t === T.WATER || t === T.ROCK) { any = true; break; } }
    if (!any) return;
    if (!this.depth) this.depth = this.buildDepth(g);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(this.depth, -DEPTH_PAD * TILE, -DEPTH_PAD * TILE, (MAP_W + DEPTH_PAD * 2) * TILE, (MAP_H + DEPTH_PAD * 2) * TILE);
    if (!this.wavePats.length) for (const s of [1]) { const p = ctx.createPattern(waveTexture(s), 'repeat'); if (p) this.wavePats.push(p); }
    const t = this.t;
    const offs = [[t * 4 + Math.sin(t * 0.5) * 6, t * 2.2, 0.6]];
    for (let i = 0; i < this.wavePats.length; i++) {
      const p = this.wavePats[i], [ox, oy, a] = offs[i];
      p.setTransform(new DOMMatrix([0.5, 0, 0, 0.5, ox, oy]));
      ctx.globalAlpha = a; ctx.fillStyle = p; ctx.fillRect(wx0, wy0, ww, wh);
    }
    ctx.globalAlpha = 1;
    // surf: baked foam bands along the smooth shoreline; the outer ring breathes in and out
    const b = this.getBaker(g);
    const cx0 = Math.max(0, Math.floor(x0 / CH)), cx1 = Math.min(Math.ceil(MAP_W / CH) - 1, Math.floor(x1 / CH));
    const cy0 = Math.max(0, Math.floor(y0 / CH)), cy1 = Math.min(Math.ceil(MAP_H / CH) - 1, Math.floor(y1 / CH));
    const pulse = Math.sin(t * 0.9) * 0.5 + 0.5;
    for (let cy = cy0; cy <= cy1; cy++) for (let cx = cx0; cx <= cx1; cx++) {
      const ch = b.get(cx, cy);
      if (!ch.foamA || !ch.foamB) continue;
      const px = cx * CH * TILE, py = cy * CH * TILE, S = CH * TILE;
      ctx.globalAlpha = 0.25 + pulse * 0.55; ctx.drawImage(ch.foamB, px, py + (1 - pulse) * 2, S, S);
      ctx.globalAlpha = 0.55 + Math.sin(t * 1.7) * 0.12; ctx.drawImage(ch.foamA, px, py, S, S);
    }
    ctx.globalAlpha = 1;
  }

  // ───────────────────────── walls ─────────────────────────
  private capPat(kind: 'wall' | 'perimeter') {
    let p = this.capPats[kind];
    if (!p) { p = this.ctx.createPattern(capPattern(kind), 'repeat')!; p.setTransform(new DOMMatrix([0.5, 0, 0, 0.5, 0, 0])); this.capPats[kind] = p; }
    return p;
  }
  private faceStyle(g: Game, x: number, y: number, per: boolean): FaceStyle {
    let ri = g.map.roomAt[y * MAP_W + x];
    if (ri < 0 || g.map.doorAt(x, y)) { const a = g.map.roomAt[y * MAP_W + x + 1], b = g.map.roomAt[y * MAP_W + x - 1]; if (a >= 0 && g.map.rooms[a].indoor) ri = a; else if (b >= 0 && g.map.rooms[b].indoor) ri = b; }
    const r = ri >= 0 ? g.map.rooms[ri] : null;
    return faceStyleFor(r ? r.id : null, !!r && r.indoor, per, !r || r.id === 'outside');
  }
  private drawWall(g: Game, x: number, y: number, t: T) {
    const ctx = this.ctx, m = g.map;
    const per = t === T.PERIMETER;
    const H = per ? PERIM_H : WALL_H, B0 = per ? PERIM_B0 : WALL_B0, B1 = per ? PERIM_B1 : WALL_B1;
    const bx = x * TILE, by = y * TILE;
    const conn = (dx: number, dy: number) => {
      if (this.wallAt(g, x + dx, y + dy)) return true;
      const tt = m.get(x + dx, y + dy);
      if (dy === 0 && (tt === T.BARS)) return true;
      const d = m.doorAt(x + dx, y + dy);
      return !!d && dy === 0 && d.horizontal;
    };
    const N = conn(0, -1), S = conn(0, 1), Wc = conn(-1, 0), E = conn(1, 0);
    const fy = by + B1 - H, cy = by + B0 - H;
    // faces (south-facing surfaces)
    const spans: [number, number, number][] = [];
    if (Wc) spans.push([0, B0, S ? x - 1 : x]);
    if (!S) spans.push([B0, B1, x]);
    if (E) spans.push([B1, TILE, S ? x + 1 : x]);
    for (const [a, b2, rx] of spans) {
      const st = this.faceStyle(g, rx, y + 1, per);
      const variant = per ? Math.floor(x / 2) % 3 : 0;
      const tex = wallFace(st, H, variant);
      const sx = ((bx + a) % 64 + 64) % 64;
      ctx.drawImage(tex, sx * RES, 0, (b2 - a) * RES, H * RES, bx + a, fy, b2 - a, H);
    }
    if (!S) {
      if (!Wc) { ctx.fillStyle = 'rgba(255,255,255,0.10)'; ctx.fillRect(bx + B0, fy, 1, H); }
      if (!E) { ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.fillRect(bx + B1 - 1, fy, 1, H); }
    } else {
      // inner corners where a face meets a wall running south
      ctx.fillStyle = 'rgba(0,0,0,0.22)';
      if (Wc) ctx.fillRect(bx + B0 - 2, fy, 2, H);
      if (E) ctx.fillRect(bx + B1, fy, 2, H);
    }
    // cap
    ctx.fillStyle = this.capPat(per ? 'perimeter' : 'wall');
    ctx.fillRect(bx + B0, cy, B1 - B0, B1 - B0);
    if (N) ctx.fillRect(bx + B0, by - H, B1 - B0, B0);
    if (S) ctx.fillRect(bx + B0, by + B1 - H, B1 - B0, TILE - B1);
    if (Wc) ctx.fillRect(bx, cy, B0, B1 - B0);
    if (E) ctx.fillRect(bx + B1, cy, TILE - B1, B1 - B0);
    // bevels: light from the top-left
    const hi = 'rgba(255,250,240,0.20)', lo = 'rgba(0,0,0,0.30)';
    ctx.fillStyle = hi;
    if (!N) ctx.fillRect(Wc ? bx : bx + B0, cy, (E ? TILE : B1) - (Wc ? 0 : B0), 1.2);
    else { if (!Wc) ctx.fillRect(bx + B0, by - H, 1.2, B0); }
    if (!Wc) ctx.fillRect(bx + B0, cy, 1.2, B1 - B0);
    if (Wc && N) ctx.fillRect(bx, cy, B0, 1.2);
    if (E && N) ctx.fillRect(bx + B1, cy, TILE - B1, 1.2);
    if (N && !Wc) ctx.fillRect(bx + B0, by - H, 1.2, B0);
    if (S && !Wc) ctx.fillRect(bx + B0, by + B1 - H, 1.2, TILE - B1);
    ctx.fillStyle = lo;
    if (!E) ctx.fillRect(bx + B1 - 1, cy, 1, B1 - B0);
    if (N && !E) ctx.fillRect(bx + B1 - 1, by - H, 1, B0);
    if (S && !E) ctx.fillRect(bx + B1 - 1, by + B1 - H, 1, TILE - B1);
    if (!S) ctx.fillRect(Wc ? bx : bx + B0, fy - 1, (E ? TILE : B1) - (Wc ? 0 : B0), 1);
    else { if (Wc) ctx.fillRect(bx, fy - 1, B0, 1); if (E) ctx.fillRect(bx + B1, fy - 1, TILE - B1, 1); }
    if (per) {
      const horiz = Wc || E, vert = N || S;
      if (horiz || !vert) ctx.drawImage(razorCoil(false), bx, by + (B0 + B1) / 2 - 16 - H, TILE, TILE);
      if (vert) ctx.drawImage(razorCoil(true), bx, by - H + (N ? 0 : B0 - 4), TILE, N && S ? TILE : TILE - B0);
    }
  }

  private drawFence(g: Game, x: number, y: number) {
    const ctx = this.ctx, m = g.map;
    const fence = (dx: number, dy: number) => { const t = m.get(x + dx, y + dy); const d = m.doorAt(x + dx, y + dy); return t === T.FENCE || (!!d && m.get(x + dx * 2, y + dy * 2) === T.FENCE); };
    const horiz = fence(-1, 0) || fence(1, 0);
    const cut = g.cutFence.has(y * MAP_W + x);
    const bx = x * TILE, by = y * TILE, base = by + 16, H = 34;
    const post = (px: number, py: number) => { ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.fillRect(px + 1, py - 1, 3, 3); ctx.fillStyle = '#5c6469'; ctx.fillRect(px - 1.3, py - H - 5, 2.8, H + 5); ctx.fillStyle = 'rgba(255,255,255,0.25)'; ctx.fillRect(px - 1.3, py - H - 5, 0.8, H + 5); ctx.fillStyle = '#4a5156'; ctx.fillRect(px - 2, py - H - 6, 4, 2); };
    if (horiz) {
      ctx.drawImage(fenceMesh(H, cut), bx, base - H, TILE, H);
      ctx.fillStyle = '#80898f'; ctx.fillRect(bx, base - H, TILE, 1.4); ctx.fillStyle = 'rgba(255,255,255,0.3)'; ctx.fillRect(bx, base - H, TILE, 0.5);
      ctx.fillStyle = 'rgba(120,128,134,0.8)'; ctx.fillRect(bx, base - 1, TILE, 0.8);
      // barbed strands on angled arms
      ctx.strokeStyle = 'rgba(150,158,164,0.85)'; ctx.lineWidth = 0.5;
      for (const k of [3, 6]) { ctx.beginPath(); ctx.moveTo(bx, base - H - k); ctx.lineTo(bx + TILE, base - H - k); ctx.stroke(); }
      ctx.fillStyle = '#9aa2a8'; for (let i = 2; i < TILE; i += 5) { ctx.fillRect(bx + i, base - H - 3.6, 1.2, 1.2); ctx.fillRect(bx + i + 2.5, base - H - 6.6, 1.2, 1.2); }
      if (x % 2 === 0) post(bx, base);
    } else {
      const top = !fence(0, -1), bottom = !fence(0, 1);
      const sy = top ? base - H : by - H + 16 - 16, ey = bottom ? base : by + 32 - H + 16 - 16;
      if (!cut) {
        ctx.fillStyle = 'rgba(180,190,196,0.30)'; ctx.fillRect(bx + 14.6, sy, 2.8, Math.max(0, ey - sy) + (bottom ? 0 : 0));
        ctx.fillStyle = 'rgba(200,208,214,0.35)'; for (let yy = sy; yy < ey; yy += 3) ctx.fillRect(bx + 14.6, yy, 2.8, 0.6);
      }
      ctx.fillStyle = '#80898f'; ctx.fillRect(bx + 15.4, by - H + 16 - (top ? 0 : 16), 1.4, TILE + (top ? -16 : 0) + (bottom ? 16 : 0));
      ctx.strokeStyle = 'rgba(150,158,164,0.8)'; ctx.lineWidth = 0.5; ctx.beginPath(); ctx.moveTo(bx + 12.5, by - H + 12); ctx.lineTo(bx + 12.5, by - H + 44); ctx.stroke();
      if (bottom) { ctx.fillStyle = 'rgba(0,0,0,0.18)'; ctx.fillRect(bx + 16, by, 4, TILE); }
      if (y % 2 === 0) post(bx + 16, base);
    }
  }

  private drawBars(x: number, y: number, open: number) {
    const ctx = this.ctx;
    const bx = x * TILE, base = y * TILE + 16;
    const H = 32;
    // bottom track + top rail
    ctx.fillStyle = 'rgba(0,0,0,0.3)'; ctx.fillRect(bx, base, TILE, 2.5);
    ctx.fillStyle = '#2f3438'; ctx.fillRect(bx, base - 3, TILE, 3);
    ctx.fillStyle = '#4a5258'; ctx.fillRect(bx, base - H - 1, TILE, 4); ctx.fillStyle = 'rgba(255,255,255,0.22)'; ctx.fillRect(bx, base - H - 1, TILE, 0.8);
    const off = open * TILE * 0.86;
    ctx.save(); ctx.beginPath(); ctx.rect(bx, base - H, TILE, H); ctx.clip();
    if (open > 0) { ctx.strokeStyle = 'rgba(10,12,18,0.12)'; ctx.lineWidth = 1.4; for (let i = 2; i < TILE; i += 4) { const xx = bx + i + off; if (xx > bx + TILE) break; ctx.beginPath(); ctx.moveTo(xx, base); ctx.lineTo(xx + 9, base + 18); ctx.stroke(); } }
    for (let i = 2; i < TILE; i += 4) {
      const xx = bx + i + off;
      if (xx >= bx + TILE) break;
      ctx.fillStyle = '#5e676e'; ctx.fillRect(xx, base - H + 3, 1.8, H - 6);
      ctx.fillStyle = 'rgba(255,255,255,0.32)'; ctx.fillRect(xx, base - H + 3, 0.6, H - 6);
      ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.fillRect(xx + 1.3, base - H + 3, 0.5, H - 6);
    }
    ctx.fillStyle = '#4a5258'; ctx.fillRect(bx + off, base - 17, TILE, 2); ctx.fillStyle = 'rgba(255,255,255,0.2)'; ctx.fillRect(bx + off, base - 17, TILE, 0.5);
    ctx.restore();
  }

  private drawDoor(g: Game, d: Door) {
    const ctx = this.ctx, m = g.map;
    const bx = d.x * TILE, by = d.y * TILE;
    if (d.barred) {
      this.drawBars(d.x, d.y, d.open);
      const lx = bx + 3 + d.open * TILE * 0.86;
      ctx.fillStyle = '#2a2e31'; ctx.fillRect(lx, by + 16 - 21, 6, 7);
      ctx.fillStyle = d.locked ? '#d0402f' : '#5fbf6a'; ctx.fillRect(lx + 1.5, by + 16 - 19.5, 3, 1.6);
      return;
    }
    const lockCol = (d.locked && d.lock !== 'none') ? (d.lock === 'yard' ? '#e09a2a' : '#e04a3a') : '#5fd07a';
    const led = (lx: number, ly: number) => { ctx.fillStyle = '#1d2022'; ctx.fillRect(lx - 1, ly - 1, 5, 3.4); ctx.fillStyle = lockCol; ctx.fillRect(lx, ly, 3, 1.4); ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.fillStyle = lockCol; ctx.globalAlpha = 0.35; ctx.beginPath(); ctx.arc(lx + 1.5, ly + 0.7, 3.5, 0, 7); ctx.fill(); ctx.restore(); };
    if (d.horizontal) {
      if (m.get(d.x - 1, d.y) === T.FENCE || m.get(d.x + 1, d.y) === T.FENCE) {
        // chain-link gate in the yard fence
        const H = 34, base = by + 16, w = TILE * (1 - d.open * 0.85);
        ctx.fillStyle = '#5c6469'; ctx.fillRect(bx - 1, base - H - 4, 3, H + 4); ctx.fillRect(bx + TILE - 2, base - H - 4, 3, H + 4);
        ctx.drawImage(fenceMesh(H, false), bx + 1, base - H, w - 2, H);
        ctx.strokeStyle = '#6d767c'; ctx.lineWidth = 1.6; ctx.strokeRect(bx + 1.5, base - H + 0.5, w - 3, H - 1);
        ctx.beginPath(); ctx.moveTo(bx + 1.5, base - 1); ctx.lineTo(bx + w - 1.5, base - H + 1); ctx.stroke();
        led(bx + w - 8, base - H / 2);
        return;
      }
      const per = m.get(d.x - 1, d.y) === T.PERIMETER;
      const H = per ? PERIM_H : WALL_H, B0 = per ? PERIM_B0 : WALL_B0, B1 = per ? PERIM_B1 : WALL_B1;
      const fy = by + B1 - H, cy = by + B0 - H;
      const st = this.faceStyle(g, d.x, d.y + 1, per);
      // lintel cap + lintel face
      ctx.fillStyle = this.capPat(per ? 'perimeter' : 'wall'); ctx.fillRect(bx, cy, TILE, B1 - B0);
      ctx.fillStyle = 'rgba(255,250,240,0.20)'; ctx.fillRect(bx, cy, TILE, 1.2);
      const lint = 6;
      ctx.drawImage(wallFace(st, H), ((bx % 64) + 64) % 64 * RES, 0, TILE * RES, lint * RES, bx, fy, TILE, lint);
      ctx.fillStyle = 'rgba(0,0,0,0.3)'; ctx.fillRect(bx, fy - 1, TILE, 1);
      // frame
      ctx.fillStyle = '#3e454a'; ctx.fillRect(bx, fy + lint, 2.5, H - lint); ctx.fillRect(bx + TILE - 2.5, fy + lint, 2.5, H - lint); ctx.fillRect(bx, fy + lint, TILE, 1.5);
      // leaf slides into the wall
      const lw = (TILE - 5) * (1 - d.open * 0.92);
      if (lw > 0.5) {
        const lx = bx + 2.5, ly = fy + lint + 1.5, lh = H - lint - 1.5;
        const col = d.lock === 'admin' ? '#6b4a2f' : d.lock === 'none' ? '#7f8f99' : d.lock === 'yard' ? '#56606a' : d.lock === 'solitary' ? '#4a4f55' : '#5a6774';
        ctx.fillStyle = col; ctx.fillRect(lx, ly, lw, lh);
        ctx.fillStyle = 'rgba(255,255,255,0.12)'; ctx.fillRect(lx, ly, lw, 1); ctx.fillRect(lx, ly, 1, lh);
        ctx.fillStyle = 'rgba(0,0,0,0.22)'; ctx.fillRect(lx, ly + lh - 4, lw, 4);
        if (d.lock === 'admin') { ctx.strokeStyle = 'rgba(0,0,0,0.3)'; ctx.lineWidth = 0.7; ctx.strokeRect(lx + 4, ly + 2.5, Math.max(0, lw - 8), lh * 0.35); ctx.strokeRect(lx + 4, ly + lh * 0.5, Math.max(0, lw - 8), lh * 0.3); }
        else if (lw > 12) { ctx.fillStyle = '#2b3a44'; ctx.fillRect(lx + lw / 2 - 4, ly + 3, 8, 6); ctx.fillStyle = 'rgba(160,200,220,0.35)'; ctx.fillRect(lx + lw / 2 - 4, ly + 3, 8, 2); ctx.strokeStyle = 'rgba(0,0,0,0.35)'; ctx.lineWidth = 0.4; ctx.beginPath(); ctx.moveTo(lx + lw / 2 - 4, ly + 6); ctx.lineTo(lx + lw / 2 + 4, ly + 6); ctx.stroke(); }
        if (d.lock === 'yard') { ctx.fillStyle = '#d9b44a'; for (let i = 0; i < lw - 2; i += 5) ctx.fillRect(lx + i, ly + lh - 4, 2.5, 3); }
        if (lw > 8) { ctx.fillStyle = '#c9ced1'; ctx.fillRect(lx + lw - 5, ly + lh * 0.45, 1.6, 4); }
      }
      led(bx + TILE / 2 - 1.5, fy + 2);
    } else {
      const per = m.get(d.x, d.y - 1) === T.PERIMETER || d.lock === 'gate';
      const H = per ? PERIM_H : WALL_H;
      const th = d.lock === 'gate' ? 12 : 6;
      const len = TILE * (1 - d.open * 0.92);
      if (len < 0.5) return;
      const sx = bx + 16 - th / 2, h = H - 3;
      ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.fillRect(sx + 2, by + 2, th + 4, len);
      ctx.fillStyle = d.lock === 'gate' ? '#3c4348' : '#4f5b64';
      ctx.fillRect(sx, by + len - h, th, h);
      ctx.fillStyle = d.lock === 'gate' ? '#59636b' : '#6f7d88';
      ctx.fillRect(sx, by - h, th, len);
      ctx.fillStyle = 'rgba(255,255,255,0.22)'; ctx.fillRect(sx, by - h, 1, len);
      ctx.fillStyle = 'rgba(0,0,0,0.3)'; ctx.fillRect(sx + th - 1, by - h, 1, len);
      if (d.lock === 'gate') {
        ctx.save(); ctx.beginPath(); ctx.rect(sx + 1.5, by - h, th - 3, len); ctx.clip();
        ctx.fillStyle = '#d9b44a'; for (let i = -12; i < len; i += 8) { ctx.beginPath(); ctx.moveTo(sx, by - h + i); ctx.lineTo(sx + th, by - h + i + 6); ctx.lineTo(sx + th, by - h + i + 10); ctx.lineTo(sx, by - h + i + 4); ctx.closePath(); ctx.fill(); }
        ctx.restore();
        ctx.fillStyle = '#2a2e31'; for (let i = 4; i < len; i += 8) { ctx.fillRect(sx - 1, by - h + i, 1.5, 1.5); ctx.fillRect(sx + th - 0.5, by - h + i, 1.5, 1.5); }
      }
      led(sx + th / 2 - 1.5, by - h + 3);
    }
  }

  // ── furniture ──
  private drawObj(g: Game, o: Obj) { drawProp(this.ctx, o, this.t, g.daylight()); }

  /** Upright decorations, concrete pillars and wall-mounted details join the depth-sorted list. */
  private pushDecor(g: Game, list: { k: number; f: () => void }[], x0: number, x1: number, y0: number, y1: number) {
    const m = g.map, ctx = this.ctx, b = this.getBaker(g);
    const dayl = g.daylight(), minutes = g.time % 1440;
    for (const d of m.decos) {
      if (d.flat) continue;
      if (d.x + d.w < x0 - 1 || d.x > x1 + 1 || d.y + d.h < y0 || d.y > y1 + 3) continue;
      if (d.kind === 'pillar') { list.push({ k: (d.y + 1) * TILE - 0.1, f: () => this.drawWall(g, d.x, d.y, T.WALL) }); continue; }
      list.push({ k: (d.y + d.h) * TILE - 3, f: () => drawDeco(ctx, d, this.t, dayl) });
    }
    void b;
    for (const wd of m.wallDecos) {
      if (wd.x + wd.w < x0 - 1 || wd.x > x1 + 1 || wd.y < y0 - 1 || wd.y > y1 + 2) continue;
      const per = m.get(wd.x, wd.y) === T.PERIMETER;
      const H = per ? PERIM_H : WALL_H, B0 = per ? PERIM_B0 : WALL_B0, B1 = per ? PERIM_B1 : WALL_B1;
      const by = wd.y * TILE;
      const geom = { x: wd.x * TILE, y: by + B1 - H, w: wd.w * TILE, h: H, capY: by + B0 - H };
      const behind = m.roomAt[(wd.y - 1) * MAP_W + wd.x], below = m.roomAt[(wd.y + 1) * MAP_W + wd.x];
      const exterior = below < 0 || !m.rooms[below].indoor;
      const lit = exterior && behind >= 0 && m.rooms[behind].indoor && g.roomLightsOn(m.rooms[behind]);
      let active = false;
      if (wd.kind === 'showerhead') for (const p of g.people) if (!p.hidden && Math.abs(p.x - (wd.x * TILE - 40)) < 30 && Math.abs(p.y - (by + 16)) < 18) { active = true; break; }
      list.push({ k: (wd.y + 1) * TILE - 0.05, f: () => { const gl = drawWallDeco(ctx, wd, geom, this.t, minutes, lit, dayl, active); if (gl) this.extraGlows.push(gl); } });
    }
  }

  /** A few gulls wheeling over the water — cheap ambient life. */
  private drawGulls(g: Game) {
    const ctx = this.ctx, t = this.t, cam = this.cam, z = this.cam.zoom;
    const vw = this.W / z / 2 + 60, vh = this.H / z / 2 + 60;
    const day = g.daylight();
    if (day < 0.15) return;
    const orbits = [[20, 75, 7, 0.16], [88, 70, 6, -0.2], [93, 20, 5, 0.18], [4, 12, 6, -0.14], [60, 77, 8, 0.12], [45, 2, 9, -0.1], [75, 76, 4, 0.25]];
    for (let i = 0; i < orbits.length; i++) {
      const [ox, oy, r, sp] = orbits[i];
      const a = t * sp + i * 1.7;
      const x = (ox + Math.cos(a) * r) * TILE, y = (oy + Math.sin(a) * r * 0.6) * TILE;
      if (Math.abs(x - cam.x) > vw || Math.abs(y - cam.y) > vh) continue;
      const dir = Math.sign(sp) * 1;
      const flap = Math.sin(t * 7 + i * 2), wing = 5 + flap * 2.5;
      ctx.fillStyle = `rgba(8,12,18,${0.16 * day})`; ctx.beginPath(); ctx.ellipse(x + 26, y + 64, 4, 1.6, 0, 0, 7); ctx.fill();
      const hx = -Math.sin(a) * dir, hy = Math.cos(a) * dir * 0.6;
      ctx.save(); ctx.translate(x, y); ctx.rotate(Math.atan2(hy, hx));
      ctx.strokeStyle = '#e9ebe6'; ctx.lineWidth = 1.6; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(-1, -wing); ctx.quadraticCurveTo(1, -2, 0, 0); ctx.quadraticCurveTo(1, 2, -1, wing); ctx.stroke();
      ctx.strokeStyle = '#3a3f44'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(-1.6, -wing); ctx.lineTo(-0.6, -wing + 1.6); ctx.moveTo(-1.6, wing); ctx.lineTo(-0.6, wing - 1.6); ctx.stroke();
      ctx.fillStyle = '#f2f2ee'; ctx.beginPath(); ctx.ellipse(0.5, 0, 3, 1.3, 0, 0, 7); ctx.fill();
      ctx.fillStyle = '#e0a43a'; ctx.fillRect(3.2, -0.4, 1.4, 0.8);
      ctx.restore();
    }
  }

  private drawCones(g: Game) {
    const ctx = this.ctx;
    for (const p of g.people) {
      if (p.kind !== 'guard' || p.hidden || p.ko > 0) continue;
      if (Math.abs(p.x - g.player.x) > 600 || Math.abs(p.y - g.player.y) > 450) continue;
      const range = (p.flashlight ? 6.5 : 3 + 6 * 0.6) * TILE;
      const col = p.gstate === 'chase' ? '255,60,50' : p.gstate === 'investigate' ? '255,170,40' : '255,240,170';
      const a = p.gstate === 'chase' ? 0.12 : p.gstate === 'investigate' ? 0.1 : 0.05;
      const grd = ctx.createRadialGradient(p.x, p.y - 8, 4, p.x, p.y - 8, range);
      grd.addColorStop(0, `rgba(${col},${a * 1.6})`); grd.addColorStop(1, `rgba(${col},0)`);
      ctx.fillStyle = grd;
      ctx.beginPath(); ctx.moveTo(p.x, p.y - 8); ctx.arc(p.x, p.y - 8, range, p.dir - 1.0, p.dir + 1.0); ctx.closePath(); ctx.fill();
    }
  }

  private drawLighting(g: Game, x0: number, x1: number, y0: number, y1: number) {
    const m = g.map, z = this.cam.zoom, cam = this.cam;
    const day = g.daylight();
    this.drawGulls(g);
    // ambient per tile
    const data = this.ambData.data;
    const t = g.time % 1440;
    const night = t >= 1320 || t < 360;
    for (let y = 0; y < MAP_H; y++) for (let x = 0; x < MAP_W; x++) {
      const ri = m.roomAt[y * MAP_W + x];
      const r = ri >= 0 ? m.rooms[ri] : null;
      let L: number;
      if (!r || !r.indoor) L = 0.1 + day * 0.9;
      else L = g.roomLightsOn(r) ? (night ? 0.5 : 0.82) : 0.06 + day * 0.3;
      if (r && r.id.startsWith('cell') && night) L = 0.1;
      const k = (y * MAP_W + x) * 4;
      // deep blue night ambient (not black)
      data[k] = 9; data[k + 1] = 16; data[k + 2] = 40; data[k + 3] = Math.round((1 - L) * 255);
    }
    this.actx.putImageData(this.ambData, 0, 0);

    const lc = this.lctx, LW = this.light.width, LH = this.light.height;
    const s = LW / this.W; // light canvas scale relative to css px
    lc.setTransform(1, 0, 0, 1, 0, 0);
    lc.globalCompositeOperation = 'source-over';
    lc.clearRect(0, 0, LW, LH);
    lc.setTransform(s * z, 0, 0, s * z, s * (this.W / 2 - cam.x * z), s * (this.H / 2 - cam.y * z));
    lc.imageSmoothingEnabled = true;
    lc.drawImage(this.amb, 0, 0, MAP_W * TILE, MAP_H * TILE);

    // cut lights
    lc.globalCompositeOperation = 'destination-out';
    const vx0 = x0 * TILE - 300, vx1 = (x1 + 1) * TILE + 300, vy0 = y0 * TILE - 300, vy1 = (y1 + 1) * TILE + 300;
    const glows: { x: number; y: number; r: number; c: string; a: number; clip?: number[] }[] = [];
    for (const l of m.lights) {
      if (l.x < vx0 || l.x > vx1 || l.y < vy0 || l.y > vy1) continue;
      let I = l.intensity;
      let clip: number[] | undefined;
      if (l.room) {
        const r = m.rooms.find((rr) => rr.id === l.room)!;
        if (!g.roomLightsOn(r)) { if (r.id.startsWith('cellblock') && night) I *= 0.35; else continue; }
        clip = [r.x * TILE - 2, r.y * TILE - 24, r.w * TILE + 4, r.h * TILE + 26];
        if (r.id.startsWith('cell')) clip = [r.x * TILE, r.y * TILE - 22, r.w * TILE, r.h * TILE + 40];
      } else if (l.kind === 'flood') { I *= clamp(1.2 - day * 1.4, 0, 1); if (I <= 0.02) continue; }
      else { I *= clamp(1.2 - day, 0, 1); if (I <= 0.02) continue; }
      if (l.flicker) I *= 0.7 + Math.sin(this.t * 13) * 0.15 + (Math.random() < 0.05 ? -0.4 : 0);
      lc.save();
      if (clip) { lc.beginPath(); lc.rect(clip[0], clip[1], clip[2], clip[3]); lc.clip(); }
      const grd = lc.createRadialGradient(l.x, l.y, 0, l.x, l.y, l.r);
      grd.addColorStop(0, `rgba(0,0,0,${I})`); grd.addColorStop(0.55, `rgba(0,0,0,${I * 0.6})`); grd.addColorStop(1, 'rgba(0,0,0,0)');
      lc.fillStyle = grd; lc.fillRect(l.x - l.r, l.y - l.r, l.r * 2, l.r * 2);
      lc.restore();
      glows.push({ x: l.x, y: l.y, r: l.r, c: l.color, a: I, clip: clip });
    }
    // lit windows and wall lamps spill light onto the ground outside
    const nf = clamp(1.25 - day * 1.4, 0, 1);
    if (nf > 0.02) for (const gl of this.extraGlows) {
      const grd = lc.createRadialGradient(gl.x, gl.y, 0, gl.x, gl.y, gl.r);
      grd.addColorStop(0, `rgba(0,0,0,${0.7 * gl.a * nf})`); grd.addColorStop(1, 'rgba(0,0,0,0)');
      lc.fillStyle = grd; lc.fillRect(gl.x - gl.r, gl.y - gl.r, gl.r * 2, gl.r * 2);
      glows.push({ x: gl.x, y: gl.y, r: gl.r, c: gl.c, a: gl.a * nf * 1.4 });
    }
    // flashlights
    for (const p of g.people) {
      if (!p.flashlight || p.hidden) continue;
      const r = 6.5 * TILE;
      const grd = lc.createRadialGradient(p.x, p.y - 10, 0, p.x, p.y - 10, r);
      grd.addColorStop(0, 'rgba(0,0,0,0.95)'); grd.addColorStop(1, 'rgba(0,0,0,0)');
      lc.fillStyle = grd; lc.beginPath(); lc.moveTo(p.x, p.y - 10); lc.arc(p.x, p.y - 10, r, p.dir - 0.45, p.dir + 0.45); lc.closePath(); lc.fill();
      glows.push({ x: p.x + Math.cos(p.dir) * r * 0.5, y: p.y + Math.sin(p.dir) * r * 0.5, r: r * 0.5, c: '#fff4d0', a: 0.5 });
    }
    // searchlights
    if (day < 0.5) for (const sl of g.searchlights) {
      const grd = lc.createRadialGradient(sl.cx, sl.cy, 0, sl.cx, sl.cy, sl.r);
      grd.addColorStop(0, 'rgba(0,0,0,1)'); grd.addColorStop(0.7, 'rgba(0,0,0,0.9)'); grd.addColorStop(1, 'rgba(0,0,0,0)');
      lc.fillStyle = grd; lc.beginPath(); lc.arc(sl.cx, sl.cy, sl.r, 0, 7); lc.fill();
      glows.push({ x: sl.cx, y: sl.cy, r: sl.r, c: '#eef6ff', a: 0.55 });
    }
    // player's own tiny ambient so you never lose your character completely
    { const p = g.player; const grd = lc.createRadialGradient(p.x, p.y - 12, 0, p.x, p.y - 12, 40); grd.addColorStop(0, 'rgba(0,0,0,0.35)'); grd.addColorStop(1, 'rgba(0,0,0,0)'); lc.fillStyle = grd; lc.fillRect(p.x - 40, p.y - 52, 80, 80); }

    // composite darkness
    const ctx = this.ctx;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.globalAlpha = 0.92;
    ctx.drawImage(this.light, 0, 0, this.W, this.H);
    ctx.globalAlpha = 1;

    // colored glow (additive)
    ctx.setTransform(this.dpr * z, 0, 0, this.dpr * z, this.dpr * (this.W / 2 - cam.x * z), this.dpr * (this.H / 2 - cam.y * z));
    ctx.globalCompositeOperation = 'lighter';
    for (const gl of glows) {
      ctx.save();
      if (gl.clip) { ctx.beginPath(); ctx.rect(gl.clip[0], gl.clip[1], gl.clip[2], gl.clip[3]); ctx.clip(); }
      const grd = ctx.createRadialGradient(gl.x, gl.y, 0, gl.x, gl.y, gl.r);
      const k = 0.15 * gl.a * (1 - day * 0.7);
      grd.addColorStop(0, hexA(gl.c, k)); grd.addColorStop(1, hexA(gl.c, 0));
      ctx.fillStyle = grd; ctx.fillRect(gl.x - gl.r, gl.y - gl.r, gl.r * 2, gl.r * 2);
      ctx.restore();
    }
    ctx.globalCompositeOperation = 'source-over';
    // golden hour / dusk tint
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    const hr = t / 60;
    let warm = 0;
    if (hr > 5 && hr < 8) warm = 1 - Math.abs(hr - 6.5) / 1.5;
    if (hr > 17.5 && hr < 21) warm = 1 - Math.abs(hr - 19.2) / 1.7;
    if (warm > 0) { ctx.globalCompositeOperation = 'soft-light'; ctx.fillStyle = `rgba(255,140,60,${warm * 0.45})`; ctx.fillRect(0, 0, this.W, this.H); ctx.globalCompositeOperation = 'source-over'; }
    // vignette
    const vg = ctx.createRadialGradient(this.W / 2, this.H / 2, Math.min(this.W, this.H) * 0.35, this.W / 2, this.H / 2, Math.max(this.W, this.H) * 0.75);
    vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(4,8,16,0.42)');
    ctx.fillStyle = vg; ctx.fillRect(0, 0, this.W, this.H);
    if (g.hitFlash > 0) { ctx.fillStyle = `rgba(160,0,0,${g.hitFlash * 0.25})`; ctx.fillRect(0, 0, this.W, this.H); }
    // alarm feedback is handled by fx.drawScreen's chase vignette (avoids double red flash)
  }

  private drawOverheads(g: Game) {
    fx.drawOverheads(this.ctx, this, g);
  }
}

function hexA(hex: string, a: number) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

// ── items dropped on the floor: the inventory icon lying flat, with a contact shadow and a slow glint so it reads as pick-up-able
const groundImgs: Record<string, HTMLImageElement> = {};
function drawGroundItem(ctx: CanvasRenderingContext2D, it: { id: string; x: number; y: number }, t: number) {
  let img = groundImgs[it.id];
  if (!img) { img = groundImgs[it.id] = new Image(); img.src = itemIcon(it.id); }
  ctx.save();
  ctx.fillStyle = 'rgba(0,0,0,0.28)';
  ctx.beginPath(); ctx.ellipse(it.x, it.y + 3, 7, 2.6, 0, 0, Math.PI * 2); ctx.fill();
  if (img.complete && img.naturalWidth) ctx.drawImage(img, it.x - 8, it.y - 11, 16, 16);
  const a = 0.25 + 0.25 * Math.sin(t * 3 + it.x * 0.1);
  ctx.strokeStyle = `rgba(255, 214, 120, ${a})`; ctx.lineWidth = 0.8;
  ctx.beginPath(); ctx.ellipse(it.x, it.y + 3, 9, 3.4, 0, 0, Math.PI * 2); ctx.stroke();
  ctx.restore();
}
