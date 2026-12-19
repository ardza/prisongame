import { textScale } from '../ui/textscale';
import type { Game } from '../game/game';
import { clean } from '../core/profanity';
import type { Person } from '../game/person';
import { updateAnim } from './people';
import { TILE, T } from '../world/map';
import { clamp } from '../core/util';
import { world } from '../audio/world';

/** What fx needs from the renderer (structural, to avoid a hard dependency). */
export interface FxView { cam: { x: number; y: number; zoom: number }; W: number; H: number; dpr: number }

const PI = Math.PI;
const enum K { DUST, CHUNK, SPARK, DROP, STEAM, RING, STAR, ARC, GLINT, SWEAT }

class Particle {
  on = false; k = K.DUST; x = 0; y = 0; z = 0; vx = 0; vy = 0; vz = 0;
  age = 0; life = 1; size = 1; grow = 0; c = '#fff'; g = 0; a = 1; delay = 0; ang = 0;
}
interface FloatText { on: boolean; x: number; y: number; text: string; c: string; age: number; life: number; dy: number }

const MAX_P = 900;
const STAT_C: Record<string, [string, string]> = { str: ['STR', '#ff8a5c'], fit: ['FIT', '#7fdc7a'], int: ['INT', '#79b8ff'], cha: ['CHA', '#d59cff'] };
const easeOutBack = (t: number) => { t = clamp(t, 0, 1); const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2); };
const ease = (t: number) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };

class Fx {
  private g: Game | null = null;
  private P: Particle[] = Array.from({ length: MAX_P }, () => new Particle());
  private cursor = 0;
  private texts: FloatText[] = Array.from({ length: 24 }, () => ({ on: false, x: 0, y: 0, text: '', c: '', age: 0, life: 1, dy: 0 }));
  private t = 0;
  private shx = 0; private shy = 0;
  // camera
  private lpx = 0; private lpy = 0; private vx = 0; private vy = 0; private lax = 0; private lay = 0;
  private zLast = 0; private zTarget = 0; private zKick = 0;
  // screen states
  private chaseI = 0; private fade = 0; private hurtI = 0;
  private prev = { money: 0, str: 0, fit: 0, int: 0, cha: 0, dig: 0 };
  private view: FxView | null = null;

  private reset(g: Game, v: FxView) {
    this.g = g;
    for (const p of this.P) p.on = false;
    for (const t of this.texts) t.on = false;
    this.lpx = g.player.x; this.lpy = g.player.y; this.vx = this.vy = this.lax = this.lay = 0;
    this.zLast = this.zTarget = v.cam.zoom; this.zKick = 0;
    this.chaseI = 0; this.fade = 0;
    this.snapshot(g);
  }
  private snapshot(g: Game) { this.prev = { money: g.money, str: g.stats.str, fit: g.stats.fit, int: g.stats.int, cha: g.stats.cha, dig: g.dig }; }

  // ───────────── particles ─────────────
  private spawn(k: K, x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, size: number, c: string, g = 0, a = 1): Particle {
    // ring buffer: oldest particle is recycled when the pool is full
    const p = this.P[this.cursor]; this.cursor = (this.cursor + 1) % MAX_P;
    p.on = true; p.k = k; p.x = x; p.y = y; p.z = z; p.vx = vx; p.vy = vy; p.vz = vz;
    p.age = 0; p.life = life; p.size = size; p.grow = 0; p.c = c; p.g = g; p.a = a; p.delay = 0; p.ang = 0;
    return p;
  }
  private visible(x: number, y: number) {
    const v = this.view; if (!v) return false;
    const hw = v.W / v.cam.zoom / 2 + 80, hh = v.H / v.cam.zoom / 2 + 80;
    return Math.abs(x - v.cam.x) < hw && Math.abs(y - v.cam.y) < hh;
  }
  private floorAt(x: number, y: number) { return this.g ? this.g.map.get(Math.floor(x / TILE), Math.floor(y / TILE)) : T.CONCRETE; }

  /** Animation-driven events (footsteps, impacts, tool hits, alerts). */
  emit = (kind: string, x: number, y: number, a = 0, who?: Person) => {
    const g = this.g; if (!g) return;
    world.emit(kind, x, y, a, who); // in-world sound lands on the same animation frame
    if (kind === 'chase') {
      const d = Math.hypot(x - g.player.x, y - g.player.y);
      if (d < 520) { this.zKick = 0.07; g.shake = Math.max(g.shake, 0.22); }
      return;
    }
    if (!this.visible(x, y)) return;
    const R = Math.random;
    switch (kind) {
      case 'step': case 'run': {
        const f = this.floorAt(x, y);
        const soft = f === T.DIRT || f === T.SAND || f === T.GRASS || f === T.COURT;
        if (kind === 'step' && !soft) return;
        const n = kind === 'run' ? 2 : 1;
        const col = f === T.DIRT || f === T.SAND ? '#a98b68' : f === T.GRASS ? '#8a9a6a' : '#b9bcbf';
        for (let i = 0; i < n; i++) {
          const p = this.spawn(K.DUST, x - Math.cos(a) * 5 + (R() - 0.5) * 6, y + (R() - 0.5) * 3, 1, -Math.cos(a) * 14 + (R() - 0.5) * 10, -Math.sin(a) * 6 + (R() - 0.5) * 6, 6, 0.45 + R() * 0.25, 2.2 + R(), col, 0, soft ? 0.55 : 0.3);
          p.grow = 3.2;
        }
        return;
      }
      case 'swing': {
        const p = this.spawn(K.ARC, x + Math.cos(a) * 8, y - 2 + Math.sin(a) * 5, 16, 0, 0, 0, 0.14, 12, '#ffffff', 0, 0.55);
        p.ang = a;
        return;
      }
      case 'hurt': {
        const ix = x - Math.cos(a) * 6, iy = y - Math.sin(a) * 3;
        this.spawn(K.STAR, ix, iy, 2, 0, 0, 0, 0.16, 11, '#fff3c0', 0, 1).ang = R() * PI;
        this.spawn(K.RING, ix, iy, 2, 0, 0, 0, 0.22, 4, '#ffffff', 0, 0.7).grow = 60;
        for (let i = 0; i < 6; i++) {
          const q = a + (R() - 0.5) * 1.6, s = 40 + R() * 70;
          this.spawn(K.SWEAT, ix, iy, 4 + R() * 6, Math.cos(q) * s, Math.sin(q) * s * 0.6, 30 + R() * 50, 0.35 + R() * 0.2, 1 + R() * 0.8, i % 2 ? '#e8f2ff' : '#ffffff', 260, 0.9);
        }
        if (who === g.player || Math.hypot(x - g.player.x, y - g.player.y) < 40) g.shake = Math.max(g.shake, 0.3);
        return;
      }
      case 'ko': {
        for (let i = 0; i < 10; i++) {
          const q = R() * PI * 2;
          const p = this.spawn(K.DUST, x + a * 16 + Math.cos(q) * 10, y + Math.sin(q) * 4, 1, Math.cos(q) * 30, Math.sin(q) * 12, 4, 0.7 + R() * 0.3, 2.5, '#b9b4aa', 0, 0.5);
          p.grow = 4; p.delay = 0.3;
        }
        if (Math.hypot(x - g.player.x, y - g.player.y) < 300) { g.shake = Math.max(g.shake, 0.35); }
        return;
      }
      case 'act:dig': case 'act:garden': {
        const n = kind === 'act:dig' ? 7 : 4;
        const cols = kind === 'act:dig' ? ['#5a4030', '#6b4c34', '#3e2c20', '#7a5d44'] : ['#4a3a28', '#5f7a3a', '#6b4c34'];
        for (let i = 0; i < n; i++) {
          const q = a + (R() - 0.5) * 2.2, s = 15 + R() * 35;
          this.spawn(K.CHUNK, x + (R() - 0.5) * 4, y + (R() - 0.5) * 3, 2, Math.cos(q) * s, Math.sin(q) * s * 0.5, 45 + R() * 55, 0.7 + R() * 0.4, 1.2 + R() * 1.4, cols[i % cols.length], 280, 1);
        }
        this.spawn(K.DUST, x, y, 2, 0, -4, 6, 0.6, 3, '#8a7560', 0, 0.45).grow = 4;
        return;
      }
      case 'act:hammer': case 'act:cut': {
        const n = kind === 'act:hammer' ? 5 + Math.floor(R() * 4) : 3;
        for (let i = 0; i < n; i++) {
          const q = R() * PI * 2, s = 50 + R() * 110;
          this.spawn(K.SPARK, x, y, 11, Math.cos(q) * s, Math.sin(q) * s * 0.5, 40 + R() * 80, 0.22 + R() * 0.25, 1, R() < 0.5 ? '#ffd27a' : '#ff9a3c', 340, 1);
        }
        this.spawn(K.GLINT, x, y, 11, 0, 0, 0, 0.12, 5, '#fff6d8', 0, 1);
        return;
      }
      case 'act:lift': {
        for (let i = 0; i < 2; i++) this.spawn(K.SWEAT, x + (R() - 0.5) * 8, y - 6, 34, (R() - 0.5) * 40, 6, 20 + R() * 30, 0.5, 1.1, '#cfe6ff', 240, 0.9);
        return;
      }
      case 'act:search': case 'act:fold': {
        if (R() < 0.6) this.spawn(K.DUST, x, y, 8, (R() - 0.5) * 16, -2, 10, 0.6, 1.8, kind === 'act:fold' ? '#eef0f2' : '#c8c2b6', 0, 0.4).grow = 3;
        return;
      }
      case 'act:pick': this.spawn(K.GLINT, x, y, 14, 0, 0, 0, 0.18, 3.5, '#eaf6ff', 0, 1); return;
      case 'cont:shower': {
        const dt = a;
        let n = dt * 46;
        while (n > 0) {
          if (R() < n) this.spawn(K.DROP, x + (R() - 0.5) * 18, y + (R() - 0.5) * 6, 44 + R() * 8, 0, 0, -170 - R() * 60, 0.6, 1, '#bfe0ff', 0, 0.75);
          n -= 1;
        }
        if (R() < dt * 2.5) { const p = this.spawn(K.STEAM, x + (R() - 0.5) * 20, y, 18 + R() * 18, (R() - 0.5) * 6, 0, 9, 2.6, 5, '#ffffff', 0, 0.11); p.grow = 5; }
        return;
      }
      case 'cont:stir': {
        if (R() < a * 1.6) { const fx = x + Math.cos(who?.anim?.fdir ?? 0) * 9; const p = this.spawn(K.STEAM, fx, y + 2, 14, (R() - 0.5) * 4, 0, 10, 2, 3, '#ffffff', 0, 0.14); p.grow = 4; }
        return;
      }
    }
  };

  // ───────────── per-frame update (call before the camera is used) ─────────────
  frame(g: Game, v: FxView, dt: number): { shx: number; shy: number } {
    this.view = v;
    if (this.g !== g) this.reset(g, v);
    const cam0 = dt;
    dt = g.paused ? 0 : dt; // freeze animation & particles on the pause menu
    this.t += dt;
    // animation only for people on (or just off) screen: with ~65 actors most of the island is out of view
    const hw = v.W / v.cam.zoom / 2 + 160, hh = v.H / v.cam.zoom / 2 + 160;
    for (const p of g.people) if (!p.hidden && Math.abs(p.x - v.cam.x) < hw && Math.abs(p.y - v.cam.y) < hh) updateAnim(p, g, dt, this.emit);
    this.rewards(g);

    // screen states
    const chasing = g.people.some((p) => p.kind === 'guard' && p.gstate === 'chase' && !p.hidden);
    this.chaseI += ((chasing ? 1 : 0) - this.chaseI) * Math.min(1, dt * (chasing ? 5 : 1.5));
    const dark = g.flags.busting || g.player.ko > 0 ? (g.player.ko > 0 ? 0.9 : 0.94) : 0;
    this.fade += (dark - this.fade) * Math.min(1, dt * (dark ? 5 : 2.2));
    this.hurtI += ((g.player.hp < 35 && g.player.ko <= 0 ? 1 : 0) - this.hurtI) * Math.min(1, dt * 2);

    // particles
    for (const p of this.P) {
      if (!p.on) continue;
      if (p.delay > 0) { p.delay -= dt; continue; }
      p.age += dt;
      if (p.age >= p.life) { p.on = false; continue; }
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      p.vz -= p.g * dt;
      if (p.k === K.DUST || p.k === K.STEAM) { p.vx *= 1 - dt * 3; p.vy *= 1 - dt * 3; }
      if (p.z < 0) {
        if (p.k === K.DROP) { p.on = false; if (Math.random() < 0.35) { const r = this.spawn(K.RING, p.x, p.y, 0, 0, 0, 0, 0.25, 0.5, '#cfe8ff', 0, 0.5); r.grow = 14; } continue; }
        if (p.k === K.SPARK) { p.on = false; continue; }
        p.z = 0; p.vz = -p.vz * 0.35; p.vx *= 0.5; p.vy *= 0.5;
      }
    }
    for (const t of this.texts) if (t.on) { t.age += dt; if (t.age >= t.life) t.on = false; }

    return this.camera(g, v, cam0);
  }

  private rewards(g: Game) {
    const pr = this.prev, pl = g.player;
    if (g.money > pr.money) this.text(`+$${Math.round(g.money - pr.money)}`, '#ffd36b');
    for (const k of ['str', 'fit', 'int', 'cha'] as const) {
      const d = g.stats[k] - pr[k];
      if (d > 0.05) this.text(`+${Math.round(d * 10) / 10} ${STAT_C[k][0]}`, STAT_C[k][1]);
    }
    if (g.dig > pr.dig + 0.5) this.text(`Tunnel ${Math.floor(g.dig)}%`, '#d6b48a');
    this.snapshot(g);
    void pl;
  }
  private text(text: string, c: string) {
    const pl = this.g!.player;
    let stack = 0;
    for (const t of this.texts) if (t.on && t.age < 0.9) stack++;
    const slot = this.texts.find((t) => !t.on) || this.texts[0];
    Object.assign(slot, { on: true, x: pl.x, y: pl.y, text, c, age: 0, life: 1.9, dy: stack * 15 });
  }

  private camera(g: Game, v: FxView, dt: number) {
    const cam = v.cam, p = g.player;
    // look-ahead in the direction of travel
    let mvx = (p.x - this.lpx) / Math.max(dt, 1e-3), mvy = (p.y - this.lpy) / Math.max(dt, 1e-3);
    if (Math.hypot(p.x - this.lpx, p.y - this.lpy) > 48) { mvx = mvy = 0; this.lax = this.lay = 0; }
    this.lpx = p.x; this.lpy = p.y;
    this.vx += (mvx - this.vx) * Math.min(1, dt * 4); this.vy += (mvy - this.vy) * Math.min(1, dt * 4);
    const busy = g.busyT > 0 || p.sleeping || p.ko > 0;
    const tx = busy ? 0 : clamp(this.vx * 0.32, -44, 44), ty = busy ? 0 : clamp(this.vy * 0.26, -30, 30);
    this.lax += (tx - this.lax) * Math.min(1, dt * 2.2); this.lay += (ty - this.lay) * Math.min(1, dt * 2.2);
    const f = g.scene?.focus; // cutscenes steer the camera
    const fx_ = f ? f.x : p.x + this.lax, fy_ = f ? f.y : p.y - 16 + this.lay;
    cam.x += (fx_ - cam.x) * Math.min(1, dt * (f ? 3 : 6));
    cam.y += (fy_ - cam.y) * Math.min(1, dt * (f ? 3 : 6));
    // smooth zoom: anything outside (mouse wheel / settings) that sets cam.zoom becomes the target
    if (Math.abs(cam.zoom - this.zLast) > 1e-6) { this.zTarget = cam.zoom; cam.zoom = this.zLast; }
    this.zKick = Math.max(0, this.zKick - dt * 0.18);
    const want = this.zTarget * (1 + this.zKick);
    cam.zoom += (want - cam.zoom) * Math.min(1, dt * (this.zKick > 0.04 ? 14 : 8));
    if (Math.abs(cam.zoom - want) < 1e-4) cam.zoom = want;
    this.zLast = cam.zoom;
    // shake: smooth layered sines instead of per-frame white noise
    const s = g.shake, amp = 9 * s * s;
    const t = this.t;
    this.shx = amp ? (Math.sin(t * 53.1) * 0.6 + Math.sin(t * 31.7 + 1.3) * 0.4) * amp : 0;
    this.shy = amp ? (Math.sin(t * 47.3 + 2.1) * 0.6 + Math.sin(t * 27.9) * 0.4) * amp : 0;
    return { shx: this.shx, shy: this.shy };
  }

  private worldTransform(ctx: CanvasRenderingContext2D, v: FxView) {
    const z = v.cam.zoom, d = v.dpr;
    ctx.setTransform(d * z, 0, 0, d * z, d * (v.W / 2 - v.cam.x * z + this.shx), d * (v.H / 2 - v.cam.y * z + this.shy));
  }

  // ───────────── drawing ─────────────
  /** Lit world particles (dust, dirt, water, steam). Call after characters, before lighting. */
  drawWorld(ctx: CanvasRenderingContext2D, v: FxView) {
    this.worldTransform(ctx, v);
    for (const p of this.P) {
      if (!p.on || p.delay > 0) continue;
      const f = p.age / p.life, y = p.y - p.z;
      switch (p.k) {
        case K.DUST: case K.STEAM:
          ctx.globalAlpha = p.a * (1 - f) * (p.k === K.DUST ? Math.min(1, p.age * 12) : Math.min(1, p.age * 3));
          ctx.fillStyle = p.c; ctx.beginPath(); ctx.arc(p.x, y, p.size + p.grow * f, 0, 7); ctx.fill(); break;
        case K.CHUNK:
          ctx.globalAlpha = f > 0.7 ? (1 - f) / 0.3 : 1;
          ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.fillRect(p.x - p.size / 2, p.y - p.size / 4, p.size, p.size / 2);
          ctx.fillStyle = p.c; ctx.fillRect(p.x - p.size / 2, y - p.size / 2, p.size, p.size); break;
        case K.DROP:
          ctx.globalAlpha = p.a; ctx.fillStyle = p.c; ctx.fillRect(p.x, y - 2.5, 0.7, 3); break;
        case K.SWEAT:
          ctx.globalAlpha = p.a * (1 - f); ctx.fillStyle = p.c; ctx.beginPath(); ctx.arc(p.x, y, p.size, 0, 7); ctx.fill(); break;
        case K.RING:
          ctx.globalAlpha = p.a * (1 - f); ctx.strokeStyle = p.c; ctx.lineWidth = 0.8;
          ctx.beginPath(); ctx.ellipse(p.x, y, p.size + p.grow * f, (p.size + p.grow * f) * (p.z > 1 ? 1 : 0.45), 0, 0, 7); ctx.stroke(); break;
        case K.ARC: {
          ctx.globalAlpha = p.a * (1 - f); ctx.strokeStyle = p.c; ctx.lineWidth = 2.2 * (1 - f) + 0.5;
          ctx.save(); ctx.translate(p.x, y); ctx.scale(1, 0.7);
          ctx.beginPath(); ctx.arc(0, 0, p.size, p.ang - 0.9 + f * 0.5, p.ang + 0.6 + f * 0.6); ctx.stroke(); ctx.restore(); break;
        }
      }
    }
    ctx.globalAlpha = 1;
  }

  /** Self-lit effects (sparks, impact flashes, glints). Call after lighting. */
  drawEmissive(ctx: CanvasRenderingContext2D, v: FxView) {
    this.worldTransform(ctx, v);
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineCap = 'round';
    for (const p of this.P) {
      if (!p.on || p.delay > 0) continue;
      const f = p.age / p.life, y = p.y - p.z;
      if (p.k === K.SPARK) {
        ctx.globalAlpha = 1 - f * f; ctx.strokeStyle = p.c; ctx.lineWidth = 1.1;
        ctx.beginPath(); ctx.moveTo(p.x, y); ctx.lineTo(p.x - p.vx * 0.025, y - p.vy * 0.025 + p.vz * 0.025); ctx.stroke();
      } else if (p.k === K.STAR) {
        ctx.globalAlpha = 1 - f; ctx.strokeStyle = p.c; ctx.lineWidth = 1.6 * (1 - f) + 0.4;
        const r0 = p.size * (0.3 + f * 0.5), r1 = p.size * (0.7 + f * 0.6);
        ctx.beginPath();
        for (let i = 0; i < 7; i++) { const q = p.ang + i * PI * 2 / 7; const rr = i % 2 ? r1 * 0.7 : r1; ctx.moveTo(p.x + Math.cos(q) * r0, y + Math.sin(q) * r0 * 0.8); ctx.lineTo(p.x + Math.cos(q) * rr, y + Math.sin(q) * rr * 0.8); }
        ctx.stroke();
        ctx.fillStyle = p.c; ctx.globalAlpha = (1 - f) * 0.8; ctx.beginPath(); ctx.arc(p.x, y, p.size * 0.32 * (1 - f), 0, 7); ctx.fill();
      } else if (p.k === K.GLINT) {
        const s = p.size * Math.sin(f * PI);
        ctx.globalAlpha = 1; ctx.strokeStyle = p.c; ctx.lineWidth = 0.7;
        ctx.beginPath(); ctx.moveTo(p.x - s, y); ctx.lineTo(p.x + s, y); ctx.moveTo(p.x, y - s); ctx.lineTo(p.x, y + s); ctx.stroke();
      }
    }
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
  }

  /** Overhead indicators: guard alert meter / "!" pop, barks, sleeping z's. Screen space. */
  drawOverheads(ctx: CanvasRenderingContext2D, v: FxView, g: Game) {
    const z = v.cam.zoom, cam = v.cam, t = this.t;
    const ws = (x: number, y: number) => ({ x: (x - cam.x) * z + v.W / 2 + this.shx, y: (y - cam.y) * z + v.H / 2 + this.shy });
    const S = clamp(z / 2, 0.85, 1.6);
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (const p of g.people) {
      if (p.hidden) continue;
      const a = p.anim;
      const hx = a ? a.hx : p.x, hy = a ? a.hy : p.y - 27;
      const s = ws(hx, hy - 13);
      if (s.x < -120 || s.x > v.W + 120 || s.y < -120 || s.y > v.H + 120) continue;
      let top = s.y;

      if (p.kind === 'guard' && a && (a.alertDisp > 0.03 || p.gstate === 'chase')) {
        if (p.gstate === 'chase') {
          const k = a.popT;
          const sc = (k < 0.1 ? 0.3 + 1.5 * (k / 0.1) : k < 0.34 ? 1.8 - 0.8 * ease((k - 0.1) / 0.24) : 1 + Math.sin(t * 7) * 0.04) * S;
          const by = s.y - 16 * S + (k > 0.34 ? Math.sin(t * 5) * 2 : 0);
          if (k < 0.45) { ctx.strokeStyle = `rgba(255,220,200,${1 - k / 0.45})`; ctx.lineWidth = 3 * (1 - k / 0.45) + 0.5; ctx.beginPath(); ctx.arc(s.x, by, 12 * S + k * 90, 0, 7); ctx.stroke(); }
          ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.beginPath(); ctx.arc(s.x + 1.5, by + 2, 13 * sc, 0, 7); ctx.fill();
          ctx.fillStyle = '#e0352b'; ctx.beginPath(); ctx.arc(s.x, by, 13 * sc, 0, 7); ctx.fill();
          ctx.strokeStyle = '#ffd9d0'; ctx.lineWidth = 1.5 * sc; ctx.stroke();
          ctx.fillStyle = '#fff'; ctx.font = `bold ${Math.round(20 * sc)}px Oswald, sans-serif`; ctx.fillText('!', s.x, by + 1);
          top = by - 14 * sc;
        } else {
          const al = a.alertDisp, inv = p.gstate === 'investigate';
          const sc = (0.85 + al * 0.3 + (inv ? Math.sin(t * 8) * 0.05 : 0)) * S;
          const by = s.y - 14 * S;
          ctx.globalAlpha = clamp(al * 10, 0, 1);
          ctx.fillStyle = 'rgba(14,16,20,0.78)'; ctx.beginPath(); ctx.arc(s.x, by, 10 * sc, 0, 7); ctx.fill();
          ctx.strokeStyle = 'rgba(255,255,255,0.15)'; ctx.lineWidth = 2.6 * sc; ctx.beginPath(); ctx.arc(s.x, by, 10 * sc, 0, 7); ctx.stroke();
          ctx.strokeStyle = al > 0.66 ? '#ff7a2e' : '#ffb02e'; ctx.lineCap = 'round';
          ctx.beginPath(); ctx.arc(s.x, by, 10 * sc, -PI / 2, -PI / 2 + PI * 2 * al); ctx.stroke(); ctx.lineCap = 'butt';
          ctx.fillStyle = al > 0.35 ? '#ffc04a' : '#f3e6c4'; ctx.font = `bold ${Math.round(14 * sc)}px Oswald, sans-serif`; ctx.fillText('?', s.x, by + 1);
          ctx.globalAlpha = 1;
          top = by - 12 * sc;
        }
      }
      if (p.sleeping) {
        for (let i = 0; i < 3; i++) {
          const ph = (t * 0.45 + i / 3 + p.id * 0.13) % 1;
          ctx.globalAlpha = Math.sin(ph * PI) * 0.75;
          ctx.font = `italic bold ${Math.round((8 + ph * 7) * S)}px Georgia, serif`;
          ctx.fillStyle = '#dfe8ff';
          ctx.fillText('z', s.x + (8 + ph * 12 + Math.sin(t * 2 + i) * 2) * S, s.y + (8 - ph * 26) * S);
        }
        ctx.globalAlpha = 1;
      }
      if (p.hostile && p.ko <= 0) {
        // anger mark
        const ax = s.x + 9 * S, ay = s.y + 2 * S + Math.sin(t * 10) * 1, r = 4 * S * (1 + Math.max(0, Math.sin(t * 6)) * 0.15);
        ctx.strokeStyle = '#ff4b3a'; ctx.lineWidth = 1.8 * S; ctx.beginPath();
        for (let i = 0; i < 4; i++) { const q = i * PI / 2 + PI / 4; const cx = ax + Math.cos(q) * r, cy = ay + Math.sin(q) * r; ctx.moveTo(cx + Math.cos(q + PI / 2) * r * 0.6, cy + Math.sin(q + PI / 2) * r * 0.6); ctx.quadraticCurveTo(ax + Math.cos(q) * r * 0.4, ay + Math.sin(q) * r * 0.4, cx + Math.cos(q - PI / 2) * r * 0.6, cy + Math.sin(q - PI / 2) * r * 0.6); }
        ctx.stroke();
      }
      if (p.barkT > 0 && p.bark) {
        const age = a ? a.barkAge : 1;
        const sc = easeOutBack(Math.min(1, age / 0.2));
        ctx.font = `600 ${Math.round((10 + z * 1.5) * textScale)}px "Source Sans 3", sans-serif`;
        const bark = clean(p.bark);
        const w = ctx.measureText(bark).width + 16 * textScale, h = Math.round(21 * textScale);
        const bx = s.x, by = Math.min(top, s.y) - 8 - h / 2;
        const urgent = p.kind === 'guard' && p.gstate === 'chase';
        ctx.save(); ctx.translate(bx, by + h / 2); ctx.scale(sc, sc); ctx.translate(-bx, -(by + h / 2));
        ctx.globalAlpha = clamp(p.barkT * 1.5, 0, 1);
        ctx.fillStyle = urgent ? 'rgba(60,10,8,0.92)' : 'rgba(16,20,26,0.88)';
        ctx.beginPath(); ctx.roundRect(bx - w / 2, by - h / 2, w, h, 7);
        ctx.moveTo(bx - 5, by + h / 2 - 0.5); ctx.lineTo(bx, by + h / 2 + 6); ctx.lineTo(bx + 5, by + h / 2 - 0.5); ctx.fill();
        if (urgent) { ctx.strokeStyle = '#e0352b'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.roundRect(bx - w / 2, by - h / 2, w, h, 7); ctx.stroke(); }
        ctx.fillStyle = urgent ? '#ffe2dc' : '#f2ead8'; ctx.fillText(bark, bx, by + 1);
        ctx.restore();
      }
    }
    ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic'; ctx.globalAlpha = 1;
  }

  /** Full-screen overlays: chase vignette, low-health pulse, floating reward text, arrest / KO fade. */
  drawScreen(ctx: CanvasRenderingContext2D, v: FxView, g: Game) {
    const W = v.W, H = v.H, t = this.t;
    if (this.chaseI > 0.01) {
      const k = this.chaseI * (0.55 + 0.45 * (Math.sin(t * 7) * 0.5 + 0.5));
      const vg = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.42, W / 2, H / 2, Math.max(W, H) * 0.72);
      vg.addColorStop(0, 'rgba(190,10,10,0)'); vg.addColorStop(1, `rgba(190,12,10,${0.34 * k})`);
      ctx.fillStyle = vg; ctx.fillRect(0, 0, W, H);
    }
    if (this.hurtI > 0.01) {
      const beat = Math.pow(Math.max(0, Math.sin(t * 5.2)), 6);
      const vg = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.45, W / 2, H / 2, Math.max(W, H) * 0.75);
      vg.addColorStop(0, 'rgba(90,0,0,0)'); vg.addColorStop(1, `rgba(90,0,0,${(0.25 + beat * 0.25) * this.hurtI})`);
      ctx.fillStyle = vg; ctx.fillRect(0, 0, W, H);
    }
    // floating text above the player
    const z = v.cam.zoom, cam = v.cam;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (const ft of this.texts) {
      if (!ft.on) continue;
      const f = ft.age / ft.life;
      const sx = (ft.x - cam.x) * z + W / 2, sy = (ft.y - 46 - cam.y) * z + H / 2 - ft.dy - ease(f) * 34;
      const sc = easeOutBack(Math.min(1, ft.age / 0.22));
      ctx.globalAlpha = f > 0.65 ? 1 - (f - 0.65) / 0.35 : 1;
      ctx.font = `bold ${Math.round(15 * sc)}px Oswald, sans-serif`;
      ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(10,12,16,0.8)'; ctx.strokeText(ft.text, sx, sy);
      ctx.fillStyle = ft.c; ctx.fillText(ft.text, sx, sy);
    }
    ctx.globalAlpha = 1; ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
    if (this.fade > 0.01) { ctx.fillStyle = `rgba(4,5,8,${this.fade})`; ctx.fillRect(0, 0, W, H); }
    void g;
  }
}

export const fx = new Fx();
