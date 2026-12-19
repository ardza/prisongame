import { Game } from '../game/game';
import { TILE, MAP_W, MAP_H, T, Obj, Door } from '../world/map';
import { floorTex, tileVariant, wallFace } from './textures';
import { drawPerson } from './people';
import { clamp, shade, hash2 } from '../core/util';

const WALL_H = 22;
const PERIM_H = 40;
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
    const ctx = this.ctx, cam = this.cam, z = cam.zoom;
    // camera follow
    const p = g.player;
    cam.x += (p.x - cam.x) * Math.min(1, dt * 6);
    cam.y += (p.y - 16 - cam.y) * Math.min(1, dt * 6);
    const shx = g.shake ? (Math.random() - 0.5) * 8 * g.shake : 0, shy = g.shake ? (Math.random() - 0.5) * 8 * g.shake : 0;

    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.fillStyle = '#0b1218'; ctx.fillRect(0, 0, this.W, this.H);
    ctx.setTransform(this.dpr * z, 0, 0, this.dpr * z, this.dpr * (this.W / 2 - cam.x * z + shx), this.dpr * (this.H / 2 - cam.y * z + shy));

    const vw = this.W / z, vh = this.H / z;
    const x0 = Math.max(0, Math.floor((cam.x - vw / 2) / TILE) - 1), x1 = Math.min(MAP_W - 1, Math.ceil((cam.x + vw / 2) / TILE) + 1);
    const y0 = Math.max(0, Math.floor((cam.y - vh / 2) / TILE) - 1), y1 = Math.min(MAP_H - 1, Math.ceil((cam.y + vh / 2) / TILE) + 2);
    const m = g.map;

    // ── floors ──
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      let t = m.get(x, y);
      if (isWallish(t) || t === T.FENCE || t === T.BARS) t = this.floorUnder(g, x, y);
      if (t === T.WATER) continue;
      ctx.drawImage(floorTex(t, tileVariant(x, y)), x * TILE, y * TILE, TILE + 0.5, TILE + 0.5);
    }
    // water animation (drawn with waves)
    this.drawWater(g, x0, x1, y0, y1);
    // dirt hole when digging
    if (g.dig > 0) {
      const d = m.digSpot; ctx.fillStyle = `rgba(20,14,10,${0.3 + g.dig / 200})`;
      ctx.beginPath(); ctx.ellipse(d.x * TILE + 16, d.y * TILE + 26, 6 + g.dig / 12, 4 + g.dig / 20, 0, 0, 7); ctx.fill();
    }
    // floor decals: shadows at base of walls (ambient occlusion)
    ctx.fillStyle = 'rgba(0,0,0,0.18)';
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const t = m.get(x, y);
      if (isWallish(t) || t === T.WATER) continue;
      if (isWallish(m.get(x, y - 1))) ctx.fillRect(x * TILE, y * TILE, TILE, 6);
      if (isWallish(m.get(x - 1, y))) ctx.fillRect(x * TILE, y * TILE, 4, TILE);
      if (isWallish(m.get(x + 1, y))) ctx.fillRect(x * TILE + TILE - 4, y * TILE, 4, TILE);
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
    for (const per of g.people) {
      if (per.hidden) continue;
      if (per.x < (x0 - 1) * TILE || per.x > (x1 + 1) * TILE || per.y < (y0 - 1) * TILE || per.y > (y1 + 2) * TILE) continue;
      list.push({ k: per.y + (per.sleeping ? 48 : 0), f: () => drawPerson(ctx, per.ap, per.x, per.y, per.dir, per.moving ? per.walk : 0, { sleeping: per.sleeping, ko: per.ko > 0, flash: per.flash || (per === g.player ? g.hitFlash : 0) }) });
    }
    list.sort((a, b) => a.k - b.k);
    for (const it of list) it.f();

    // ── lighting ──
    this.drawLighting(g, x0, x1, y0, y1);

    // ── overhead UI in world space ──
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.drawOverheads(g);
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

  private drawWater(g: Game, x0: number, x1: number, y0: number, y1: number) {
    const ctx = this.ctx;
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      if (g.map.get(x, y) !== T.WATER) continue;
      ctx.drawImage(floorTex(T.WATER, tileVariant(x, y)), x * TILE, y * TILE, TILE + 0.5, TILE + 0.5);
      // shoreline foam
      const shore = g.map.get(x, y - 1) !== T.WATER || g.map.get(x, y + 1) !== T.WATER || g.map.get(x - 1, y) !== T.WATER || g.map.get(x + 1, y) !== T.WATER;
      const ph = this.t * 1.4 + x * 0.7 + y * 0.45;
      ctx.fillStyle = `rgba(160,200,215,${0.05 + Math.sin(ph) * 0.04})`;
      ctx.fillRect(x * TILE + ((Math.sin(ph * 0.5) + 1) * 8), y * TILE + 10 + Math.sin(ph) * 4, 10, 1.2);
      if (shore) { ctx.fillStyle = `rgba(230,240,240,${0.18 + Math.sin(ph * 1.3) * 0.1})`; ctx.fillRect(x * TILE, y * TILE, TILE, TILE); }
    }
  }

  private drawWall(g: Game, x: number, y: number, t: T) {
    const ctx = this.ctx, m = g.map;
    const H = t === T.PERIMETER ? PERIM_H : WALL_H;
    const below = m.get(x, y + 1);
    const bx = x * TILE, by = y * TILE;
    const doorBelow = m.doorAt(x, y + 1);
    if (!isWallish(below) || (doorBelow && !doorBelow.horizontal)) {
      ctx.drawImage(wallFace(t === T.PERIMETER ? 'perimeter' : 'wall', TILE, H), bx, by + TILE - H, TILE, H);
      // window slits on perimeter? no. light trim at base
      ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.fillRect(bx, by + TILE - 2, TILE, 2);
    }
    // cap
    const cy = by - H;
    ctx.fillStyle = t === T.PERIMETER ? '#5d5c58' : '#4a4640';
    ctx.fillRect(bx, cy, TILE, TILE);
    ctx.fillStyle = t === T.PERIMETER ? '#6c6b66' : '#57524b';
    ctx.fillRect(bx + 2, cy + 2, TILE - 4, TILE - 4);
    // edge highlights where no neighbour wall
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    if (!isWallish(m.get(x, y - 1))) ctx.fillRect(bx, cy, TILE, 2);
    if (!isWallish(m.get(x - 1, y))) ctx.fillRect(bx, cy, 2, TILE);
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    if (!isWallish(m.get(x + 1, y))) ctx.fillRect(bx + TILE - 2, cy, 2, TILE);
    if (t === T.PERIMETER) {
      // razor wire coil on top
      ctx.strokeStyle = 'rgba(190,195,200,0.75)'; ctx.lineWidth = 0.8;
      const vert = m.get(x - 1, y) !== T.PERIMETER && m.get(x + 1, y) !== T.PERIMETER;
      for (let i = 0; i < 4; i++) { ctx.beginPath(); if (vert) ctx.ellipse(bx + TILE / 2, cy + 4 + i * 8, 6, 4.5, 0, 0, Math.PI * 2); else ctx.ellipse(bx + 4 + i * 8, cy + TILE / 2, 4.5, 6, 0, 0, Math.PI * 2); ctx.stroke(); }
    }
  }

  private drawFence(g: Game, x: number, y: number) {
    const ctx = this.ctx, m = g.map;
    const horiz = m.get(x - 1, y) === T.FENCE || m.get(x + 1, y) === T.FENCE;
    const cut = g.cutFence.has(y * MAP_W + x);
    const bx = x * TILE, by = y * TILE;
    const H = 30;
    ctx.save();
    if (horiz) {
      const top = by + 16 - H;
      ctx.fillStyle = 'rgba(0,0,0,0.2)'; ctx.fillRect(bx, by + 16, TILE, 4);
      if (!cut) {
        ctx.strokeStyle = 'rgba(175,185,190,0.55)'; ctx.lineWidth = 0.7;
        for (let i = -H; i < TILE; i += 4) { ctx.beginPath(); ctx.moveTo(bx + i, top); ctx.lineTo(bx + i + H, top + H); ctx.moveTo(bx + i + H, top); ctx.lineTo(bx + i, top + H); ctx.stroke(); }
        ctx.clearRect; // noop
      } else { ctx.strokeStyle = 'rgba(175,185,190,0.6)'; ctx.lineWidth = 0.7; for (let i = 0; i < 6; i++) { ctx.beginPath(); ctx.moveTo(bx + i * 2, top + i * 3); ctx.lineTo(bx + 4 + i, top + H); ctx.stroke(); } }
      ctx.fillStyle = '#7d8489'; ctx.fillRect(bx, top, TILE, 1.6);
      ctx.fillStyle = '#5c6266'; ctx.fillRect(bx + TILE - 2, top - 2, 2.5, H + 2);
    } else {
      const top = by - H + TILE;
      ctx.fillStyle = 'rgba(0,0,0,0.2)'; ctx.fillRect(bx + 16, by, 4, TILE);
      if (!cut) {
        ctx.fillStyle = 'rgba(175,185,190,0.28)'; ctx.fillRect(bx + 14, top, 4, TILE + H - TILE);
        ctx.fillRect(bx + 14, by - H + 4, 4, TILE);
      }
      ctx.fillStyle = '#5c6266'; ctx.fillRect(bx + 14.5, by + TILE - H, 3, H);
    }
    ctx.restore();
  }

  private drawBars(x: number, y: number, open: number) {
    const ctx = this.ctx;
    const bx = x * TILE, by = y * TILE + 16;
    const H = 30;
    ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.fillRect(bx, by, TILE, 3);
    ctx.fillStyle = '#3c4247'; ctx.fillRect(bx, by - H, TILE, 3); ctx.fillRect(bx, by - 3, TILE, 3);
    ctx.fillStyle = '#6c757c';
    const off = open * TILE * 0.85;
    for (let i = 2; i < TILE; i += 5) { const xx = bx + i + off; if (xx < bx + TILE) { ctx.fillRect(xx, by - H, 1.8, H); ctx.fillStyle = 'rgba(255,255,255,0.25)'; ctx.fillRect(xx, by - H, 0.6, H); ctx.fillStyle = '#6c757c'; } }
  }

  private drawDoor(g: Game, d: Door) {
    const ctx = this.ctx;
    const bx = d.x * TILE, by = d.y * TILE;
    if (d.barred) { this.drawBars(d.x, d.y, d.open); if (d.locked) { ctx.fillStyle = '#b53a2e'; ctx.fillRect(bx + 13, by + 16 - 18, 6, 4); } return; }
    if (d.horizontal) {
      const H = g.map.get(d.x - 1, d.y) === T.PERIMETER ? PERIM_H : WALL_H;
      // lintel cap
      ctx.fillStyle = '#4a4640'; ctx.fillRect(bx, by - H, TILE, 8);
      // leaf
      const open = d.open;
      const w = TILE * (1 - open * 0.9);
      ctx.fillStyle = d.lock === 'admin' ? '#6b4a2f' : d.lock === 'none' ? '#7a8a95' : '#56616b';
      ctx.fillRect(bx, by + TILE - H - 8 + 8, w, H);
      ctx.fillStyle = 'rgba(255,255,255,0.12)'; ctx.fillRect(bx, by + TILE - H, w, 2);
      if (w > 10) { ctx.fillStyle = '#c9b06a'; ctx.fillRect(bx + w - 6, by + TILE - H / 2, 2.5, 2.5); }
      if (d.locked && d.lock !== 'none') { ctx.fillStyle = d.lock === 'yard' ? '#d68a1d' : '#b53a2e'; ctx.fillRect(bx + 2, by - H + 2, 4, 3); }
      else { ctx.fillStyle = '#4caf6a'; ctx.fillRect(bx + 2, by - H + 2, 4, 3); }
    } else {
      const H = g.map.get(d.x, d.y - 1) === T.PERIMETER ? PERIM_H : WALL_H;
      const open = d.open;
      ctx.fillStyle = '#4a4640'; ctx.fillRect(bx, by - H, TILE, 6);
      ctx.fillStyle = d.lock === 'gate' ? '#3e464c' : '#56616b';
      const h = (TILE + H - 6) * (1 - open * 0.92);
      ctx.fillRect(bx + 12, by - H + 6, 8, h);
      ctx.fillStyle = 'rgba(255,255,255,0.12)'; ctx.fillRect(bx + 12, by - H + 6, 2, h);
      ctx.fillStyle = d.locked ? '#b53a2e' : '#4caf6a'; ctx.fillRect(bx + 14, by - H + 1, 4, 3);
    }
  }

  // ── furniture ──
  private drawObj(g: Game, o: Obj) {
    const ctx = this.ctx;
    const x = o.x * TILE, y = o.y * TILE, w = o.w * TILE, h = o.h * TILE;
    const box = (bx: number, by: number, bw: number, bh: number, top: string, face: string, height: number) => {
      ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.fillRect(bx + 2, by + bh - 2, bw, 4);
      ctx.fillStyle = face; ctx.fillRect(bx, by + bh - height, bw, height);
      ctx.fillStyle = top; ctx.fillRect(bx, by - height, bw, bh);
      ctx.fillStyle = 'rgba(255,255,255,0.12)'; ctx.fillRect(bx, by - height, bw, 1.5);
    };
    switch (o.kind) {
      case 'bunk': case 'bed': case 'solbed' as any: {
        box(x + 3, y + 2, w - 6, h - 4, '#4b5359', '#30363b', 6);
        // mattress
        ctx.fillStyle = '#8796a3'; ctx.beginPath(); ctx.roundRect(x + 4, y - 2, w - 8, h - 8, 3); ctx.fill();
        ctx.fillStyle = '#e7e3d8'; ctx.beginPath(); ctx.roundRect(x + 6, y, w - 12, 9, 3); ctx.fill();
        ctx.fillStyle = '#5c6f86'; ctx.fillRect(x + 4, y + h * 0.45, w - 8, h * 0.35);
        if (o.kind === 'bunk') {
          // upper bunk
          ctx.fillStyle = '#30363b'; ctx.fillRect(x + 3, y - 18, 2, h - 2); ctx.fillRect(x + w - 5, y - 18, 2, h - 2);
          ctx.fillStyle = '#4b5359'; ctx.fillRect(x + 3, y - 20, w - 6, h - 12);
          ctx.fillStyle = '#93a2ae'; ctx.beginPath(); ctx.roundRect(x + 4, y - 22, w - 8, h - 14, 3); ctx.fill();
          ctx.fillStyle = '#e7e3d8'; ctx.beginPath(); ctx.roundRect(x + 6, y - 21, w - 12, 8, 3); ctx.fill();
          ctx.fillStyle = '#5c6f86'; ctx.fillRect(x + 4, y - 22 + (h - 14) * 0.5, w - 8, (h - 14) * 0.45);
        }
        break;
      }
      case 'toilet':
        ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.beginPath(); ctx.ellipse(x + 16, y + 24, 9, 4, 0, 0, 7); ctx.fill();
        ctx.fillStyle = '#b9c2c8'; ctx.fillRect(x + 9, y + 2, 14, 8);
        ctx.fillStyle = '#d5dde2'; ctx.beginPath(); ctx.ellipse(x + 16, y + 16, 8, 9, 0, 0, 7); ctx.fill();
        ctx.fillStyle = '#5d7a88'; ctx.beginPath(); ctx.ellipse(x + 16, y + 17, 4.5, 5, 0, 0, 7); ctx.fill();
        break;
      case 'sink': box(x + 6, y + 4, 20, 14, '#cfd6da', '#9aa3a8', 8); break;
      case 'desk':
        box(x + 2, y + 4, w - 4, h - 8, '#7b5a3b', '#5b402a', 10);
        if (o.tag === 'wardenDesk') { ctx.fillStyle = '#2c2a28'; ctx.fillRect(x + 10, y - 4, 14, 10); ctx.fillStyle = '#e8e0cc'; ctx.fillRect(x + 32, y - 4, 12, 9); ctx.fillStyle = '#c8a640'; ctx.fillRect(x + 60, y - 6, 4, 8); ctx.fillStyle = '#fff3c4'; ctx.beginPath(); ctx.arc(x + 62, y - 7, 5, 0, 7); ctx.fill(); }
        else { ctx.fillStyle = '#ece6d6'; ctx.fillRect(x + 8, y - 4, 8, 6); ctx.fillStyle = '#3d6ea8'; ctx.fillRect(x + 18, y - 3, 5, 6); }
        break;
      case 'table': {
        box(x + 2, y + 4, w - 4, h - 6, '#9aa3a8', '#6f777c', 9);
        if (o.label === undefined || o.label === 'Reading table') {
          for (let i = 0; i < o.w; i++) if (hash2(o.x + i, o.y) > 0.4) { ctx.fillStyle = '#c3c9cc'; ctx.fillRect(x + i * TILE + 9, y - 3, 14, 9); ctx.fillStyle = '#c2924c'; ctx.beginPath(); ctx.arc(x + i * TILE + 14, y + 1, 2.5, 0, 7); ctx.fill(); }
        }
        if (o.label === 'Folding table') { ctx.fillStyle = '#e6e8ea'; ctx.fillRect(x + 10, y - 3, 22, 12); ctx.fillRect(x + 50, y + 4, 20, 10); }
        if (o.label === 'Visitation booths') { ctx.fillStyle = 'rgba(180,210,230,0.35)'; ctx.fillRect(x + 12, y - 16, 4, h); ctx.fillStyle = '#6f777c'; for (let i = 1; i < o.h; i++) ctx.fillRect(x, y + i * TILE - 10, w, 2); }
        break;
      }
      case 'bench': box(x + 3, y + 6, w - 6, h - 10, '#7b5a3b', '#5b402a', 6); break;
      case 'chair': box(x + 8, y + 8, 16, 14, '#3a2a20', '#2a1e16', 6); break;
      case 'stove':
        box(x + 1, y + 2, w - 2, h - 4, '#3b3f43', '#2a2d30', 12);
        for (let i = 0; i < 4; i++) { ctx.strokeStyle = '#555'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(x + 10 + (i % 2) * 22 + (i > 1 ? 22 : 0) * 0, y - 6 + (i > 1 ? 9 : 0), 5, 0, 7); ctx.stroke(); }
        ctx.fillStyle = '#8a8f93'; ctx.beginPath(); ctx.ellipse(x + 44, y - 4, 9, 6, 0, 0, 7); ctx.fill();
        break;
      case 'counter':
        box(x + 1, y + 2, w - 2, h - 4, '#b7bfc4', '#868e93', 12);
        if (o.label === 'Serving counter') for (let i = 0; i < o.h; i++) { ctx.fillStyle = '#7d878c'; ctx.fillRect(x + 6, y + i * TILE - 6, 20, 12); ctx.fillStyle = ['#c9893d', '#8fa35a', '#d9c9a0'][i % 3]; ctx.fillRect(x + 8, y + i * TILE - 4, 16, 8); }
        break;
      case 'shelf': {
        const dark = o.tag === 'toolrack' ? '#4d5257' : o.tag === 'evidence' ? '#55595c' : '#5b3d27';
        box(x + 1, y + 6, w - 2, h - 8, shade(dark, 0.15), dark, 24);
        if (o.tag === 'toolrack' || o.tag === 'shedtools') { for (let i = 0; i < o.w * 3; i++) { ctx.fillStyle = ['#c0392b', '#9aa2a8', '#d98a3d', '#555'][i % 4]; ctx.fillRect(x + 6 + i * 10, y - 14, 3, 14); } }
        else if (o.tag === 'evidence') { for (let i = 0; i < o.w * 2; i++) { ctx.fillStyle = '#b98b52'; ctx.fillRect(x + 4 + i * 16, y - 14, 12, 10); ctx.fillStyle = '#fff'; ctx.fillRect(x + 7 + i * 16, y - 11, 6, 2); } }
        else {
          for (let r = 0; r < 2; r++) for (let i = 0; i < o.w * 5; i++) {
            const hh = 7 + hash2(o.x * 9 + i, o.y + r) * 3;
            ctx.fillStyle = ['#8f2f2f', '#2f5f8f', '#3f7f4f', '#b08a3a', '#5a3f7a', '#2f2f2f'][Math.floor(hash2(i, o.y + r * 3) * 6)];
            ctx.fillRect(x + 3 + i * 6, y - 18 + r * 11 + (10 - hh), 5, hh);
          }
        }
        break;
      }
      case 'washer': case 'dryer':
        box(x + 3, y + 4, 26, 22, '#e6eaec', '#c3cacd', 14);
        ctx.fillStyle = '#7f8b92'; ctx.beginPath(); ctx.arc(x + 16, y + 17, 7, 0, 7); ctx.fill();
        ctx.fillStyle = o.kind === 'washer' ? '#8fb8d0' : '#3d4448'; ctx.beginPath(); ctx.arc(x + 16, y + 17, 5, 0, 7); ctx.fill();
        if (o.kind === 'washer') { ctx.fillStyle = 'rgba(255,255,255,0.6)'; ctx.beginPath(); ctx.arc(x + 16 + Math.cos(this.t * 6) * 2, y + 17 + Math.sin(this.t * 6) * 2, 1.5, 0, 7); ctx.fill(); }
        break;
      case 'workbench':
        box(x + 1, y + 2, w - 2, h - 4, '#9a7146', '#6b4c2e', 12);
        ctx.fillStyle = '#555c61'; ctx.fillRect(x + 8, y - 12, 10, 8); ctx.fillStyle = '#c0392b'; ctx.fillRect(x + 40, y - 8, 14, 3); ctx.fillStyle = '#9aa2a8'; ctx.fillRect(x + 64, y - 10, 12, 5);
        break;
      case 'weights':
        ctx.fillStyle = '#2b2f33'; ctx.fillRect(x + 12, y + 6, 8, h - 12);
        ctx.fillStyle = '#41474c'; ctx.beginPath(); ctx.roundRect(x + 10, y + 10, 12, h - 22, 3); ctx.fill();
        ctx.fillStyle = '#8b9499'; ctx.fillRect(x - 2, y + 6, 36, 2.5);
        ctx.fillStyle = '#1d1f21'; ctx.fillRect(x - 2, y + 1, 5, 12); ctx.fillRect(x + 29, y + 1, 5, 12);
        break;
      case 'pullup': ctx.fillStyle = '#5c6266'; ctx.fillRect(x + 4, y - 24, 3, 44); ctx.fillRect(x + 25, y - 24, 3, 44); ctx.fillRect(x + 4, y - 24, 24, 3); break;
      case 'hoop':
        ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.fillRect(x + 14, y + 24, 6, 4);
        ctx.fillStyle = '#5c6266'; ctx.fillRect(x + 14, y - 30, 4, 56);
        ctx.fillStyle = '#e8e8e8'; ctx.fillRect(x + 4, y - 40, 24, 16); ctx.strokeStyle = '#c0392b'; ctx.lineWidth = 1.5; ctx.strokeRect(x + 11, y - 34, 10, 8);
        ctx.strokeStyle = '#d35400'; ctx.beginPath(); ctx.ellipse(x + 16, y - 22, 6, 2.5, 0, 0, 7); ctx.stroke();
        break;
      case 'locker': box(x + 4, y + 6, 24, 20, '#7e8a93', '#5f6b74', 34); ctx.fillStyle = '#3a444b'; for (let i = 0; i < 3; i++) ctx.fillRect(x + 8, y - 22 + i * 4, 14, 1.5); break;
      case 'cabinet': box(x + 4, y + 4, 24, h - 8, '#8a8f80', '#6b7063', 22); for (let i = 0; i < o.h * 2; i++) { ctx.fillStyle = '#4a4e44'; ctx.fillRect(x + 12, y + i * 16 - 8, 8, 2); } break;
      case 'shower':
        ctx.fillStyle = 'rgba(120,170,200,0.12)'; ctx.fillRect(x - 32, y, 64, 32);
        ctx.fillStyle = '#9aa3a8'; ctx.fillRect(x + 26, y + 6, 4, 4); ctx.fillStyle = '#3d4448'; ctx.beginPath(); ctx.arc(x, y + 16, 3, 0, 7); ctx.fill();
        break;
      case 'medbed':
        box(x + 2, y + 4, w - 4, h - 8, '#d8e2e6', '#a9b8be', 10);
        ctx.fillStyle = '#ffffff'; ctx.fillRect(x + 6, y - 4, 14, 14);
        ctx.fillStyle = '#9fc4d6'; ctx.fillRect(x + 22, y - 6, w - 28, 16);
        break;
      case 'lamppost':
        ctx.fillStyle = 'rgba(0,0,0,0.3)'; ctx.beginPath(); ctx.ellipse(x + 16, y + 26, 6, 3, 0, 0, 7); ctx.fill();
        ctx.fillStyle = '#3b3f43'; ctx.fillRect(x + 14, y - 40, 4, 66);
        ctx.fillStyle = '#2b2f33'; ctx.fillRect(x + 8, y - 44, 16, 6);
        ctx.fillStyle = g.daylight() < 0.6 ? '#fff6d8' : '#a9b0b5'; ctx.fillRect(x + 10, y - 39, 12, 2);
        break;
      case 'plant':
        ctx.fillStyle = '#7b4a2c'; ctx.fillRect(x + 10, y + 12, 12, 12);
        ctx.fillStyle = '#3f6b3a'; for (let i = 0; i < 6; i++) { ctx.beginPath(); ctx.ellipse(x + 16 + Math.cos(i) * 6, y + 4 + Math.sin(i * 2) * 4, 6, 3, i, 0, 7); ctx.fill(); }
        break;
      case 'crate': case 'barrel':
        if (o.kind === 'barrel') { ctx.fillStyle = '#4b5d4e'; ctx.beginPath(); ctx.ellipse(x + 16, y + 20, 10, 6, 0, 0, 7); ctx.fill(); ctx.fillRect(x + 6, y + 2, 20, 18); ctx.fillStyle = '#5e7562'; ctx.beginPath(); ctx.ellipse(x + 16, y + 2, 10, 6, 0, 0, 7); ctx.fill(); break; }
        box(x + 4, y + 6, 24, 20, o.tag === 'uniformBasket' ? '#7a6a52' : '#a07b4f', o.tag === 'uniformBasket' ? '#5b4f3d' : '#7a5c3a', 14);
        if (o.tag === 'uniformBasket') { ctx.fillStyle = '#26334d'; ctx.fillRect(x + 7, y - 10, 18, 8); }
        else { ctx.strokeStyle = 'rgba(0,0,0,0.25)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(x + 4, y - 8); ctx.lineTo(x + 28, y + 12); ctx.stroke(); }
        break;
      case 'tower': {
        ctx.fillStyle = 'rgba(0,0,0,0.3)'; ctx.fillRect(x + 6, y + h - 6, w - 4, 10);
        ctx.fillStyle = '#4a4d50'; ctx.fillRect(x + 8, y - 10, 6, h + 6); ctx.fillRect(x + w - 14, y - 10, 6, h + 6);
        ctx.fillStyle = '#6b6e70'; ctx.fillRect(x, y - 58, w, 42);
        ctx.fillStyle = '#1b2a33'; ctx.fillRect(x + 4, y - 52, w - 8, 14);
        ctx.fillStyle = g.daylight() < 0.5 ? 'rgba(255,230,150,0.6)' : 'rgba(150,180,200,0.4)'; ctx.fillRect(x + 6, y - 50, w - 12, 10);
        ctx.fillStyle = '#3a3c3e'; ctx.beginPath(); ctx.moveTo(x - 6, y - 58); ctx.lineTo(x + w / 2, y - 76); ctx.lineTo(x + w + 6, y - 58); ctx.closePath(); ctx.fill();
        break;
      }
      case 'cart':
        box(x + 3, y + 4, 26, 22, '#c9c3b2', '#958f80', 16);
        ctx.fillStyle = '#e6e8ea'; ctx.beginPath(); ctx.ellipse(x + 16, y - 10, 11, 6, 0, 0, 7); ctx.fill();
        ctx.fillStyle = '#222'; ctx.fillRect(x + 5, y + 24, 4, 3); ctx.fillRect(x + 23, y + 24, 4, 3);
        break;
      case 'phone': box(x + 10, y + 4, 12, 10, '#2b2f33', '#1d2023', 26); ctx.fillStyle = '#111'; ctx.fillRect(x + 12, y - 18, 8, 12); break;
      case 'mailbox': box(x + 8, y + 8, 16, 14, '#2c4f8a', '#213b66', 18); break;
      case 'safe': box(x + 4, y + 6, 24, 20, '#3a3d40', '#2a2c2e', 22); ctx.fillStyle = '#b8b8b8'; ctx.beginPath(); ctx.arc(x + 16, y + 6, 4, 0, 7); ctx.fill(); break;
      case 'tv':
        box(x + 4, y + 10, 24, 14, '#3b3f43', '#2a2d30', 8);
        ctx.fillStyle = '#111'; ctx.fillRect(x + 4, y - 14, 24, 18);
        ctx.fillStyle = `rgba(${120 + Math.sin(this.t * 7) * 40},${160 + Math.sin(this.t * 3) * 40},${200},0.85)`; ctx.fillRect(x + 6, y - 12, 20, 14);
        break;
      case 'boat': {
        ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.beginPath(); ctx.ellipse(x + w / 2, y + h / 2 + 6, w / 2 + 4, h / 2, 0, 0, 7); ctx.fill();
        ctx.fillStyle = '#e8e4da'; ctx.beginPath(); ctx.moveTo(x, y + 6); ctx.lineTo(x + w - 18, y + 6); ctx.lineTo(x + w, y + h / 2); ctx.lineTo(x + w - 18, y + h - 6); ctx.lineTo(x, y + h - 6); ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#8a2a2a'; ctx.fillRect(x, y + h - 10, w - 14, 4);
        ctx.fillStyle = '#c9c3b2'; ctx.fillRect(x + 20, y + 14, 44, h - 28);
        ctx.fillStyle = '#29414f'; ctx.fillRect(x + 24, y + 18, 36, 8);
        break;
      }
      case 'garden':
        for (let i = 0; i < o.w; i++) for (let j = 0; j < o.h; j++) {
          ctx.fillStyle = '#5a4330'; ctx.fillRect(x + i * TILE + 2, y + j * TILE + 6, TILE - 4, 20);
          ctx.fillStyle = '#4f8a3a'; for (let k = 0; k < 3; k++) { ctx.beginPath(); ctx.arc(x + i * TILE + 8 + k * 8, y + j * TILE + 14 + (k % 2) * 4, 3.5, 0, 7); ctx.fill(); }
        }
        break;
      case 'drain': break;
      default: box(x + 4, y + 4, w - 8, h - 8, '#777', '#555', 8);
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
    // ambient per tile
    const data = this.ambData.data;
    const t = g.time % 1440;
    const night = t >= 1320 || t < 360;
    for (let y = 0; y < MAP_H; y++) for (let x = 0; x < MAP_W; x++) {
      const ri = m.roomAt[y * MAP_W + x];
      const r = ri >= 0 ? m.rooms[ri] : null;
      let L: number;
      if (!r || !r.indoor) L = 0.12 + day * 0.88;
      else L = g.roomLightsOn(r) ? (night ? 0.42 : 0.62) : 0.05 + day * 0.25;
      if (r && r.id.startsWith('cell') && night) L = 0.08;
      const k = (y * MAP_W + x) * 4;
      data[k] = 6; data[k + 1] = 10; data[k + 2] = 24; data[k + 3] = Math.round((1 - L) * 255);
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
        if (!g.roomLightsOn(r)) { if (r.id === 'cellblock' && night) I *= 0.35; else continue; }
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
    ctx.globalAlpha = 0.93;
    ctx.drawImage(this.light, 0, 0, this.W, this.H);
    ctx.globalAlpha = 1;

    // colored glow (additive)
    ctx.setTransform(this.dpr * z, 0, 0, this.dpr * z, this.dpr * (this.W / 2 - cam.x * z), this.dpr * (this.H / 2 - cam.y * z));
    ctx.globalCompositeOperation = 'lighter';
    for (const gl of glows) {
      ctx.save();
      if (gl.clip) { ctx.beginPath(); ctx.rect(gl.clip[0], gl.clip[1], gl.clip[2], gl.clip[3]); ctx.clip(); }
      const grd = ctx.createRadialGradient(gl.x, gl.y, 0, gl.x, gl.y, gl.r);
      const k = 0.09 * gl.a * (1 - day * 0.6);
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
    vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,0.45)');
    ctx.fillStyle = vg; ctx.fillRect(0, 0, this.W, this.H);
    if (g.hitFlash > 0) { ctx.fillStyle = `rgba(160,0,0,${g.hitFlash * 0.25})`; ctx.fillRect(0, 0, this.W, this.H); }
    if (g.alarm > 0) { ctx.fillStyle = `rgba(200,20,20,${(Math.sin(this.t * 10) * 0.5 + 0.5) * 0.12})`; ctx.fillRect(0, 0, this.W, this.H); }
  }

  private drawOverheads(g: Game) {
    const ctx = this.ctx, z = this.cam.zoom;
    const ws = (x: number, y: number) => ({ x: (x - this.cam.x) * z + this.W / 2, y: (y - this.cam.y) * z + this.H / 2 });
    ctx.textAlign = 'center';
    for (const p of g.people) {
      if (p.hidden) continue;
      const s = ws(p.x, p.y - 44);
      if (s.x < -100 || s.x > this.W + 100 || s.y < -100 || s.y > this.H + 100) continue;
      if (p.kind === 'guard' && (p.alert > 0.05 || p.gstate === 'chase')) {
        const ch = p.gstate === 'chase' ? '!' : '?';
        ctx.font = `bold ${14 + z * 3}px Oswald, sans-serif`;
        ctx.fillStyle = p.gstate === 'chase' ? '#ff4a3d' : '#ffb02e';
        ctx.fillText(ch, s.x, s.y - 6);
        if (p.gstate !== 'chase') { ctx.fillStyle = 'rgba(0,0,0,0.5)'; ctx.fillRect(s.x - 14, s.y, 28, 4); ctx.fillStyle = '#ffb02e'; ctx.fillRect(s.x - 14, s.y, 28 * p.alert, 4); }
      }
      if (p.sleeping && p !== g.player) { ctx.font = `italic ${10 + z * 2}px Georgia, serif`; ctx.fillStyle = 'rgba(220,230,255,0.6)'; ctx.fillText('z', s.x + 10 + Math.sin(this.t * 2 + p.id) * 3, s.y + 26 - ((this.t * 8 + p.id * 5) % 14)); }
      if (p.barkT > 0 && p.bark) {
        ctx.font = `600 ${10 + z * 1.5}px "Source Sans 3", sans-serif`;
        const w = ctx.measureText(p.bark).width + 14;
        ctx.globalAlpha = clamp(p.barkT, 0, 1);
        ctx.fillStyle = 'rgba(16,20,26,0.85)'; ctx.beginPath(); ctx.roundRect(s.x - w / 2, s.y - 26, w, 20, 6); ctx.fill();
        ctx.fillStyle = '#f2ead8'; ctx.fillText(p.bark, s.x, s.y - 12);
        ctx.globalAlpha = 1;
      }
      if (p.hostile) { ctx.font = `bold ${10 + z * 2}px sans-serif`; ctx.fillStyle = '#ff6b5b'; ctx.fillText('✊', s.x, s.y - 4); }
    }
    ctx.textAlign = 'left';
  }
}

function hexA(hex: string, a: number) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}
