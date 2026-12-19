// Greywater — riot visuals: riot-team gear, graffiti, fires, smoke, tear gas, and the Warden's
// office inset. Hooks (renderer.ts): pushRiotDrawables before the y-sort, drawRiotLit after the
// lighting pass, drawRiotScreen after fx.drawScreen.
import type { Game } from '../game/game';
import type { Person } from '../game/person';
import type { FxView } from './fx';
import { personSortKey } from './people';
import { TILE } from '../world/map';
import { clamp, fmtTime, shade } from '../core/util';

const PI = Math.PI;
const ease = (t: number) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
const easeOut = (t: number) => { t = clamp(t, 0, 1); return 1 - (1 - t) * (1 - t); };
const easeOutBack = (t: number) => { t = clamp(t, 0, 1); const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2); };

// ───────────────────────── smoke / ember particles (own small pool) ─────────────────────────
interface Puff { on: boolean; x: number; y: number; vx: number; vy: number; age: number; life: number; r: number; c: string; a: number; ember: boolean }
const PUFFS: Puff[] = Array.from({ length: 260 }, () => ({ on: false, x: 0, y: 0, vx: 0, vy: 0, age: 0, life: 1, r: 1, c: '#333', a: 1, ember: false }));
let pc = 0;
function puff(x: number, y: number, vx: number, vy: number, life: number, r: number, c: string, a: number, ember = false) {
  const p = PUFFS[pc]; pc = (pc + 1) % PUFFS.length;
  Object.assign(p, { on: true, x, y, vx, vy, age: 0, life, r, c, a, ember });
}
let lastT = 0;
let worldM: DOMMatrix | null = null;

// ───────────────────────── riot gear ─────────────────────────
function gear(ctx: CanvasRenderingContext2D, p: Person, front: boolean) {
  const a = p.anim;
  if (!a || p.ko > 0 || p.hidden) return;
  const f = a.face, hx = a.hx, hy = a.hy;
  const side = f === 3 ? 1 : f === 2 ? -1 : 0;
  // the shield: polycarbonate, held on the left arm
  const shield = () => {
    ctx.save();
    if (side === 0) {
      const sx = hx - (f === 0 ? 10 : -2), sy = hy + 5;
      ctx.fillStyle = 'rgba(160,195,215,0.42)'; ctx.strokeStyle = '#0c0e11'; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.roundRect(sx, sy, 13, 22, 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = 'rgba(20,24,30,0.85)'; ctx.fillRect(sx + 0.6, sy + 4.5, 11.8, 3.2);
      ctx.fillStyle = '#e8edf2'; ctx.font = 'bold 2.6px sans-serif'; ctx.textAlign = 'center'; ctx.fillText('RIOT', sx + 6.5, sy + 7);
      ctx.fillStyle = 'rgba(255,255,255,0.35)'; ctx.fillRect(sx + 1.5, sy + 1.2, 1, 19);
    } else {
      const sx = hx + side * 7, sy = hy + 4;
      ctx.fillStyle = 'rgba(150,185,205,0.6)'; ctx.strokeStyle = '#0c0e11'; ctx.lineWidth = 1.1;
      ctx.beginPath(); ctx.roundRect(sx - 2, sy, 4, 24, 1.5); ctx.fill(); ctx.stroke();
    }
    ctx.restore();
  };
  if (!front) { if (f === 1) shield(); return; }
  // shoulder armour
  ctx.fillStyle = '#16191d';
  if (side === 0) { ctx.beginPath(); ctx.ellipse(hx - 7.5, hy + 8.5, 3.6, 2.4, 0, 0, 7); ctx.ellipse(hx + 7.5, hy + 8.5, 3.6, 2.4, 0, 0, 7); ctx.fill(); }
  // helmet
  ctx.fillStyle = '#1a1e24'; ctx.strokeStyle = '#06070a'; ctx.lineWidth = 0.7;
  ctx.beginPath(); ctx.ellipse(hx, hy - 2.6, 7.6, 6.9, 0, PI, PI * 2); ctx.lineTo(hx + 7.9, hy + 1.2); ctx.lineTo(hx - 7.9, hy + 1.2); ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,0.18)'; ctx.beginPath(); ctx.ellipse(hx - 2.4, hy - 6.6, 3, 1.4, -0.3, 0, 7); ctx.fill();
  ctx.fillStyle = '#2b3038'; ctx.fillRect(hx - 8, hy + 0.2, 16, 1.6);
  // visor
  if (f === 0) {
    ctx.fillStyle = 'rgba(110,150,180,0.42)'; ctx.beginPath(); ctx.roundRect(hx - 6.6, hy + 1.6, 13.2, 6.4, 1.6); ctx.fill();
    ctx.strokeStyle = 'rgba(220,240,255,0.55)'; ctx.lineWidth = 0.5; ctx.beginPath(); ctx.moveTo(hx - 5, hy + 2.6); ctx.lineTo(hx + 1, hy + 2.6); ctx.stroke();
  } else if (side) {
    ctx.fillStyle = 'rgba(110,150,180,0.45)'; ctx.beginPath(); ctx.roundRect(hx + (side > 0 ? 0.5 : -7.4), hy + 1.4, 6.9, 6, 1.4); ctx.fill();
  } else {
    ctx.fillStyle = '#e6e9ec'; ctx.fillRect(hx - 3, hy - 4, 6, 1.4);
  }
  if (f !== 1) shield();
}

const GRAFFITI: { x: number; y: number; text: string; c: string; rot: number; min: number }[] = [
  { x: 33, y: 22, text: 'NO MORE GREY LOAF', c: '#d8452f', rot: -0.04, min: 55 },
  { x: 46, y: 42, text: 'GREYWATER BURNS', c: '#f0a830', rot: 0.05, min: 63 },
  { x: 20, y: 22, text: 'COUNT THIS, ROURKE', c: '#e6e1d3', rot: 0.03, min: 70 },
  { x: 30, y: 42, text: 'WE ARE NOT NUMBERS', c: '#d8452f', rot: -0.03, min: 77 },
  { x: 58, y: 22, text: 'TICK TOCK', c: '#9ad16a', rot: -0.06, min: 84 },
];

function graffiti(ctx: CanvasRenderingContext2D, gr: typeof GRAFFITI[number], a: number) {
  ctx.save();
  ctx.translate(gr.x * TILE + 16, gr.y * TILE + 13); ctx.rotate(gr.rot);
  ctx.globalAlpha = a;
  ctx.font = 'bold 9px "Permanent Marker", Oswald, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.lineWidth = 2.2; ctx.strokeStyle = 'rgba(0,0,0,0.25)'; ctx.strokeText(gr.text, 0.6, 0.8);
  ctx.fillStyle = gr.c; ctx.fillText(gr.text, 0, 0);
  // drips
  ctx.fillStyle = gr.c; const w = ctx.measureText(gr.text).width;
  for (let i = 0; i < 4; i++) { const dx = -w / 2 + ((i * 37 + gr.x * 11) % Math.max(1, w)); ctx.fillRect(dx, 3, 0.8, 2 + ((i * 13 + gr.y) % 5)); }
  ctx.restore();
}

/** Called by the renderer while building its y-sorted list (world transform active). */
export function pushRiotDrawables(list: { k: number; f: () => void }[], ctx: CanvasRenderingContext2D, g: Game) {
  worldM = ctx.getTransform();
  const R = g.riot; if (!R) return;
  for (const p of g.people) {
    if (p.hidden || p.ap.outfit !== 'riot') continue;
    const k = personSortKey(p);
    list.push({ k: k - 0.01, f: () => gear(ctx, p, false) }, { k: k + 0.01, f: () => gear(ctx, p, true) });
  }
  const t = R.s.tension, after = R.locked() || !!R.cur;
  for (const gr of GRAFFITI) {
    const a = after ? 0.85 : clamp((t - gr.min) / 6, 0, 0.85);
    if (a > 0.02) list.push({ k: (gr.y + 1) * TILE - 0.05, f: () => graffiti(ctx, gr, a) });
  }
  const c = R.cur;
  if (c) for (const f of c.fires) list.push({ k: f.y - 2, f: () => { ctx.fillStyle = 'rgba(20,14,10,0.55)'; ctx.beginPath(); ctx.ellipse(f.x, f.y + 2, 13, 5, 0, 0, 7); ctx.fill(); } });
}

/** After the lighting pass: fire, smoke, gas, canisters, cuff tags. */
export function drawRiotLit(ctx: CanvasRenderingContext2D, g: Game, t: number) {
  const R = g.riot; if (!R) return;
  const dt = Math.min(0.05, Math.max(0, t - lastT)); lastT = t;
  const c = R.cur;
  if (worldM) ctx.setTransform(worldM);
  const live = !g.paused;
  if (c && live) {
    for (const f of c.fires) {
      const k = Math.min(1, f.t / 2) * Math.min(1, (f.life - f.t) / 4);
      if (Math.random() < dt * 14 * k) puff(f.x + (Math.random() - 0.5) * 10, f.y - 16, (Math.random() - 0.5) * 8, -18 - Math.random() * 12, 2.5 + Math.random() * 1.5, 5 + Math.random() * 3, '#2a2624', 0.55);
      if (Math.random() < dt * 10 * k) puff(f.x + (Math.random() - 0.5) * 8, f.y - 8, (Math.random() - 0.5) * 30, -40 - Math.random() * 30, 0.6 + Math.random() * 0.5, 0.9, Math.random() < 0.5 ? '#ffcf5a' : '#ff7a2a', 1, true);
    }
    for (const gs of c.gas) {
      const r = R.gasR(gs);
      if (Math.random() < dt * 16 && r > 10) { const a = Math.random() * PI * 2, d = Math.random() * r * 0.8; puff(gs.x + Math.cos(a) * d, gs.y + Math.sin(a) * d * 0.6 - 6, Math.cos(a) * 6, -4, 2 + Math.random(), 10 + Math.random() * 8, '#d9e3cc', 0.28); }
    }
    for (const cn of c.cans) { const k = cn.t / cn.dur; const x = cn.sx + (cn.tx - cn.sx) * k, y = cn.sy + (cn.ty - cn.sy) * k - Math.sin(k * PI) * 46; if (Math.random() < 0.7) puff(x, y, 0, -3, 0.8, 3, '#e6eedc', 0.5); }
  }
  // particles
  for (const p of PUFFS) {
    if (!p.on) continue;
    if (live) { p.age += dt; if (p.age >= p.life) { p.on = false; continue; } p.x += p.vx * dt; p.y += p.vy * dt; if (!p.ember) { p.vx *= 1 - dt * 0.6; p.r += dt * 6; } }
    const f = p.age / p.life;
    ctx.globalAlpha = p.a * (p.ember ? 1 - f : Math.min(1, f * 4) * (1 - f));
    ctx.fillStyle = p.c; ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 7); ctx.fill();
  }
  ctx.globalAlpha = 1;
  if (!c) return;
  // fire
  for (const f of c.fires) {
    const k = Math.min(1, f.t / 2) * Math.min(1, (f.life - f.t) / 4);
    if (k <= 0) continue;
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    const gl = ctx.createRadialGradient(f.x, f.y - 8, 2, f.x, f.y - 8, 60 * k);
    gl.addColorStop(0, `rgba(255,150,60,${0.45 * k})`); gl.addColorStop(1, 'rgba(255,80,20,0)');
    ctx.fillStyle = gl; ctx.fillRect(f.x - 64, f.y - 72, 128, 128);
    ctx.restore();
    for (let i = 0; i < 5; i++) {
      const ph = t * (6 + i) + i * 1.7 + f.x;
      const w = (5 - i * 0.6) * k, h = (14 + Math.sin(ph) * 4 - i * 1.6) * k;
      const x = f.x + (i - 2) * 3.4 * k + Math.sin(ph * 0.7) * 1.2;
      ctx.fillStyle = i < 2 ? '#ff6a1a' : i < 4 ? '#ffa62a' : '#ffe27a';
      ctx.beginPath(); ctx.moveTo(x - w, f.y); ctx.quadraticCurveTo(x - w * 0.8, f.y - h * 0.6, x + Math.sin(ph) * 2, f.y - h); ctx.quadraticCurveTo(x + w * 0.8, f.y - h * 0.6, x + w, f.y); ctx.closePath(); ctx.fill();
    }
  }
  // tear gas clouds
  for (const gs of c.gas) {
    const r = R.gasR(gs);
    if (r < 2) continue;
    // base haze hugging the floor, then rolling lobes on top
    const base = ctx.createRadialGradient(gs.x, gs.y, 0, gs.x, gs.y, r * 1.15);
    base.addColorStop(0, 'rgba(214,226,190,0.42)'); base.addColorStop(0.7, 'rgba(214,226,190,0.2)'); base.addColorStop(1, 'rgba(214,226,190,0)');
    ctx.fillStyle = base; ctx.beginPath(); ctx.ellipse(gs.x, gs.y, r * 1.15, r * 0.8, 0, 0, 7); ctx.fill();
    for (let i = 0; i < 9; i++) {
      const a = i * 0.698 + gs.t * (i % 2 ? 0.22 : -0.17), d = r * (i % 3 === 0 ? 0.18 : 0.5);
      const x = gs.x + Math.cos(a) * d, y = gs.y - 10 + Math.sin(a) * d * 0.55 - (i % 3) * 4;
      const rr = r * (0.5 + (i % 3) * 0.12);
      const gr = ctx.createRadialGradient(x, y, 0, x, y, rr);
      gr.addColorStop(0, 'rgba(236,242,222,0.45)'); gr.addColorStop(0.6, 'rgba(220,230,200,0.2)'); gr.addColorStop(1, 'rgba(220,230,200,0)');
      ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(x, y, rr, 0, 7); ctx.fill();
    }
  }
  for (const cn of c.cans) {
    const k = cn.t / cn.dur; const x = cn.sx + (cn.tx - cn.sx) * k, y = cn.sy + (cn.ty - cn.sy) * k - Math.sin(k * PI) * 46;
    ctx.fillStyle = '#6d747a'; ctx.strokeStyle = '#111'; ctx.lineWidth = 0.6; ctx.save(); ctx.translate(x, y); ctx.rotate(t * 12); ctx.beginPath(); ctx.roundRect(-2.5, -1.4, 5, 2.8, 0.8); ctx.fill(); ctx.stroke(); ctx.restore();
  }
  // zip-ties & the person who needs help
  for (const r of c.rioters.values()) {
    if (!r.cuffed || r.p.hidden) continue;
    const x = r.p.x, y = r.p.y - 40;
    ctx.strokeStyle = '#ff8a1e'; ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.ellipse(x - 2.4, y, 2.6, 1.8, 0, 0, 7); ctx.ellipse(x + 2.4, y, 2.6, 1.8, 0, 0, 7); ctx.stroke();
  }
  const v = c.victim;
  if (v && !v.saved && !v.lost && v.announced) {
    const x = v.p.x, y = v.p.y - 50 + Math.sin(t * 5) * 2;
    ctx.fillStyle = '#ffd24a'; ctx.strokeStyle = '#2a1a06'; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.arc(x, y, 6, 0, 7); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#2a1a06'; ctx.font = 'bold 9px Oswald, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('!', x, y + 0.5);
    if (v.guardT > 0) { ctx.strokeStyle = '#8fe07a'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(x, y, 9, -PI / 2, -PI / 2 + PI * 2 * Math.min(1, v.guardT / 10)); ctx.stroke(); }
    ctx.textBaseline = 'alphabetic';
  }
}

// ───────────────────────── screen space ─────────────────────────
export function drawRiotScreen(ctx: CanvasRenderingContext2D, v: FxView, g: Game, t: number) {
  const R = g.riot; if (!R) return;
  const W = v.W, H = v.H;
  if (R.cur) {
    const k = 0.5 + 0.5 * Math.sin(t * 4.2);
    const vg = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.45, W / 2, H / 2, Math.max(W, H) * 0.75);
    vg.addColorStop(0, 'rgba(255,90,20,0)'); vg.addColorStop(1, `rgba(${k > 0.5 ? '210,40,20' : '230,130,20'},${0.16 + 0.12 * k})`);
    ctx.fillStyle = vg; ctx.fillRect(0, 0, W, H);
  }
  if (R.gasI > 0.01) {
    const vg = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * (0.42 - R.gasI * 0.18), W / 2, H / 2, Math.max(W, H) * 0.7);
    vg.addColorStop(0, 'rgba(230,238,215,0)'); vg.addColorStop(1, `rgba(222,232,205,${0.75 * R.gasI})`);
    ctx.fillStyle = vg; ctx.fillRect(0, 0, W, H);
  }
  if (R.spank.on) drawSpank(ctx, W, H, g, t);
}

// ───────────────────────── the Warden's lesson (comic inset) ─────────────────────────
function drawSpank(ctx: CanvasRenderingContext2D, W: number, H: number, g: Game, t: number) {
  const s = g.riot.spank;
  const PW = 760, PH = 430;
  const k = Math.min(W * 0.86 / PW, H * 0.7 / PH);
  const sh = Math.sin(t * 61) * g.shake * 7;
  const ox = (W - PW * k) / 2 + sh, oy = (H - PH * k) / 2 - H * 0.04 + Math.cos(t * 53) * g.shake * 5;
  ctx.fillStyle = 'rgba(0,0,0,0.6)'; ctx.fillRect(0, 0, W, H);
  ctx.save();
  ctx.translate(ox, oy); ctx.scale(k, k);
  ctx.fillStyle = '#111'; ctx.beginPath(); ctx.roundRect(-8, -8, PW + 16, PH + 16, 10); ctx.fill();
  ctx.fillStyle = '#f2efe6'; ctx.beginPath(); ctx.roundRect(-4, -4, PW + 8, PH + 8, 8); ctx.fill();
  ctx.beginPath(); ctx.rect(0, 0, PW, PH); ctx.clip();

  // ── the office ──
  ctx.fillStyle = '#3d2a20'; ctx.fillRect(0, 0, PW, 262);
  for (let x = 0; x < PW; x += 38) { ctx.fillStyle = 'rgba(0,0,0,0.2)'; ctx.fillRect(x, 0, 2, 262); ctx.fillStyle = 'rgba(255,220,180,0.05)'; ctx.fillRect(x + 2, 0, 3, 262); }
  ctx.fillStyle = '#2a1a12'; ctx.fillRect(0, 250, PW, 14); ctx.fillStyle = 'rgba(255,220,180,0.12)'; ctx.fillRect(0, 250, PW, 2);
  ctx.fillStyle = '#33221a'; ctx.fillRect(0, 264, PW, 70);
  for (let x = 14; x < PW; x += 96) { ctx.strokeStyle = 'rgba(0,0,0,0.3)'; ctx.lineWidth = 2; ctx.strokeRect(x, 274, 80, 50); }
  ctx.fillStyle = '#5b1e22'; ctx.fillRect(0, 334, PW, 96);
  ctx.fillStyle = 'rgba(0,0,0,0.13)'; for (let x = 0; x < PW; x += 34) for (let y = 340; y < PH; y += 22) { ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + 8, y + 6); ctx.lineTo(x, y + 12); ctx.lineTo(x - 8, y + 6); ctx.fill(); }
  ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.fillRect(0, 334, PW, 6);
  // window with blinds, the lighthouse beyond
  ctx.fillStyle = '#2a1a12'; ctx.fillRect(34, 44, 142, 162);
  ctx.fillStyle = '#132038'; ctx.fillRect(42, 52, 126, 146);
  ctx.fillStyle = '#e9e3c4'; ctx.beginPath(); ctx.arc(140, 82, 12, 0, 7); ctx.fill();
  ctx.fillStyle = '#0b1322'; ctx.fillRect(42, 160, 126, 38);
  ctx.fillStyle = '#d9d2b8'; ctx.fillRect(74, 132, 8, 30);
  const beam = (Math.sin(t * 0.9) + 1) / 2; ctx.fillStyle = `rgba(255,240,170,${0.12 + beam * 0.2})`; ctx.beginPath(); ctx.moveTo(78, 134); ctx.lineTo(42, 120 + beam * 20); ctx.lineTo(42, 140 + beam * 20); ctx.fill();
  for (let y = 56; y < 196; y += 11) { ctx.fillStyle = 'rgba(200,190,160,0.55)'; ctx.fillRect(42, y, 126, 5); }
  // clock
  ctx.fillStyle = '#e8e0c8'; ctx.beginPath(); ctx.arc(290, 70, 26, 0, 7); ctx.fill(); ctx.strokeStyle = '#2a1a12'; ctx.lineWidth = 4; ctx.stroke();
  const tm = g.time % 1440, hA = ((tm / 60) % 12) / 12 * PI * 2 - PI / 2, mA = (tm % 60) / 60 * PI * 2 - PI / 2;
  ctx.strokeStyle = '#1a1a1a'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(290, 70); ctx.lineTo(290 + Math.cos(hA) * 13, 70 + Math.sin(hA) * 13); ctx.stroke();
  ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(290, 70); ctx.lineTo(290 + Math.cos(mA) * 20, 70 + Math.sin(mA) * 20); ctx.stroke();
  // framed certificate
  ctx.fillStyle = '#b8913a'; ctx.fillRect(552, 58, 132, 96); ctx.fillStyle = '#efe6cc'; ctx.fillRect(560, 66, 116, 80);
  ctx.fillStyle = '#5b1e22'; ctx.font = 'bold 11px Georgia, serif'; ctx.textAlign = 'center'; ctx.fillText('WARDEN OF THE YEAR', 618, 88);
  ctx.fillStyle = '#6b5b3b'; ctx.font = 'italic 10px Georgia, serif'; ctx.fillText('E. Calloway · 1998', 618, 104);
  ctx.fillStyle = 'rgba(90,70,40,0.4)'; for (let i = 0; i < 3; i++) ctx.fillRect(578, 114 + i * 8, 80 - i * 14, 2);
  ctx.fillStyle = '#b8322a'; ctx.beginPath(); ctx.arc(660, 132, 7, 0, 7); ctx.fill();
  // desk & lamp
  ctx.fillStyle = '#5a3a22'; ctx.fillRect(590, 252, 190, 96); ctx.fillStyle = '#6e4a2c'; ctx.fillRect(584, 244, 196, 14);
  ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.fillRect(610, 270, 60, 60);
  ctx.fillStyle = '#c9b27a'; ctx.fillRect(696, 216, 4, 30); ctx.fillStyle = '#c9b27a'; ctx.fillRect(684, 242, 28, 5);
  ctx.fillStyle = '#1f6b44'; ctx.beginPath(); ctx.moveTo(668, 218); ctx.lineTo(728, 218); ctx.lineTo(716, 200); ctx.lineTo(680, 200); ctx.closePath(); ctx.fill();
  const lg = ctx.createRadialGradient(698, 226, 4, 698, 240, 110); lg.addColorStop(0, 'rgba(255,230,150,0.4)'); lg.addColorStop(1, 'rgba(255,230,150,0)'); ctx.fillStyle = lg; ctx.fillRect(560, 180, 220, 140);
  ctx.fillStyle = '#eee8d4'; ctx.save(); ctx.translate(630, 240); ctx.rotate(-0.08); ctx.fillRect(0, 0, 40, 6); ctx.fillRect(4, -5, 40, 6); ctx.restore();
  ctx.fillStyle = '#e8e2d0'; ctx.beginPath(); ctx.ellipse(752, 238, 14, 4, 0, 0, 7); ctx.fill(); // dinner plate he brought with him
  ctx.fillStyle = '#8a4a2a'; ctx.beginPath(); ctx.ellipse(752, 236, 7, 2.5, 0, 0, 7); ctx.fill();

  // ── timing ──
  const k2 = s.trig > 0 ? s.t - s.trig : 99;
  let raise = 0.22;
  if (k2 < 0.42) raise = 0.22 + 0.78 * easeOut(k2 / 0.42);
  else if (k2 < 0.5) raise = 1 - (k2 - 0.42) / 0.08;
  else if (k2 < 1.4) raise = 0.22 * ease((k2 - 0.8) / 0.6);
  const hitT = s.hit > 0 ? s.t - s.hit : 99;
  const wince = hitT < 0.9;
  const kick = hitT < 0.6 ? Math.sin(hitT / 0.6 * PI) : 0;
  const ap = g.player.ap, skin = ap.skin, wskin = '#f3d2b3';

  // ── chair ──
  ctx.fillStyle = '#6b4423'; ctx.fillRect(322, 140, 116, 160); ctx.fillStyle = '#5a381c'; ctx.fillRect(334, 152, 92, 136);
  ctx.fillStyle = '#7a5030'; ctx.fillRect(316, 132, 128, 12);
  ctx.fillStyle = '#5a381c'; ctx.fillRect(318, 300, 12, 100); ctx.fillRect(430, 300, 12, 100);
  ctx.fillStyle = '#7a5030'; ctx.fillRect(306, 290, 148, 16);
  // ── warden: legs ──
  const suit = '#3b3536', suitD = '#2c2728';
  ctx.fillStyle = suitD; ctx.fillRect(338, 310, 30, 88); ctx.fillRect(392, 310, 30, 88);
  ctx.fillStyle = '#141112'; ctx.beginPath(); ctx.ellipse(350, 402, 20, 9, 0, 0, 7); ctx.ellipse(410, 402, 20, 9, 0, 0, 7); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.15)'; ctx.beginPath(); ctx.ellipse(344, 398, 7, 2.5, 0, 0, 7); ctx.ellipse(404, 398, 7, 2.5, 0, 0, 7); ctx.fill();
  ctx.fillStyle = suit; ctx.beginPath(); ctx.roundRect(330, 282, 100, 40, 10); ctx.fill();
  // ── warden: torso ──
  ctx.fillStyle = suit; ctx.beginPath(); ctx.moveTo(318, 186); ctx.quadraticCurveTo(380, 168, 442, 186); ctx.lineTo(430, 296); ctx.lineTo(330, 296); ctx.closePath(); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.06)'; ctx.beginPath(); ctx.moveTo(352, 180); ctx.lineTo(374, 250); ctx.lineTo(346, 210); ctx.fill(); ctx.beginPath(); ctx.moveTo(408, 180); ctx.lineTo(386, 250); ctx.lineTo(414, 210); ctx.fill();
  ctx.fillStyle = '#f4f1ea'; ctx.beginPath(); ctx.moveTo(362, 176); ctx.lineTo(380, 226); ctx.lineTo(398, 176); ctx.fill();
  ctx.fillStyle = '#8f1d1d'; ctx.beginPath(); ctx.moveTo(374, 184); ctx.lineTo(386, 184); ctx.lineTo(390, 240); ctx.lineTo(380, 252); ctx.lineTo(370, 240); ctx.closePath(); ctx.fill();
  // the napkin he never took off
  ctx.fillStyle = '#fbfbf6'; ctx.beginPath(); ctx.moveTo(350, 180); ctx.lineTo(410, 180); ctx.lineTo(384, 248); ctx.lineTo(376, 248); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(200,60,60,0.35)'; ctx.lineWidth = 2; for (let i = 0; i < 5; i++) { ctx.beginPath(); ctx.moveTo(356 + i * 12, 182); ctx.lineTo(380, 246); ctx.stroke(); }
  ctx.fillStyle = 'rgba(150,70,30,0.6)'; ctx.beginPath(); ctx.arc(372, 212, 4, 0, 7); ctx.arc(386, 226, 2.5, 0, 7); ctx.fill(); // gravy
  // neck & head
  ctx.fillStyle = shade(wskin, -0.1); ctx.fillRect(366, 152, 28, 26);
  ctx.fillStyle = wskin; ctx.beginPath(); ctx.ellipse(380, 122, 36, 40, 0, 0, 7); ctx.fill();
  ctx.beginPath(); ctx.ellipse(343, 126, 6, 10, 0, 0, 7); ctx.ellipse(417, 126, 6, 10, 0, 0, 7); ctx.fill();
  ctx.fillStyle = '#9a9a9a'; ctx.beginPath(); ctx.ellipse(348, 106, 10, 18, -0.2, 0, 7); ctx.ellipse(412, 106, 10, 18, 0.2, 0, 7); ctx.fill();
  ctx.strokeStyle = '#a8a8a8'; ctx.lineWidth = 2.2; for (let i = 0; i < 4; i++) { ctx.beginPath(); ctx.moveTo(352, 92 - i * 3); ctx.quadraticCurveTo(380, 78 - i * 4, 410, 90 - i * 2); ctx.stroke(); } // the comb-over
  const brow = k2 < 0.5 ? 4 : 0;
  ctx.strokeStyle = '#6f6f6f'; ctx.lineWidth = 3.5; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(356, 108); ctx.lineTo(372, 109); ctx.moveTo(388, 109 - brow); ctx.lineTo(404, 106 - brow * 1.5); ctx.stroke();
  ctx.fillStyle = '#2a2a2a'; ctx.fillRect(360, 121, 10, 3); ctx.fillRect(390, 121, 10, 3); // half-lidded, deeply unimpressed
  ctx.strokeStyle = '#c9b27a'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(365, 122, 11, 0, 7); ctx.moveTo(406, 122); ctx.arc(395, 122, 11, 0, 7); ctx.moveTo(376, 120); ctx.lineTo(384, 120); ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,0.35)'; ctx.fillRect(358, 116, 5, 2); ctx.fillRect(388, 116, 5, 2);
  ctx.fillStyle = shade(wskin, -0.2); ctx.beginPath(); ctx.moveTo(380, 126); ctx.lineTo(374, 140); ctx.lineTo(384, 140); ctx.fill();
  ctx.fillStyle = '#8d8d8d'; ctx.beginPath(); ctx.roundRect(366, 143, 28, 5, 2); ctx.fill();
  ctx.strokeStyle = '#7a3a30'; ctx.lineWidth = 2.2; ctx.beginPath(); ctx.moveTo(370, 154); ctx.lineTo(390, 154); ctx.stroke();

  // ── the player, across his knees ──
  const shirt = '#5d7f99', pants = '#52738c';
  // dangling arms
  ctx.lineCap = 'round';
  ctx.strokeStyle = shade(shirt, -0.25); ctx.lineWidth = 14; ctx.beginPath(); ctx.moveTo(282, 282); ctx.lineTo(282, 316); ctx.stroke();
  ctx.strokeStyle = shade(skin, -0.2); ctx.lineWidth = 11; ctx.beginPath(); ctx.moveTo(282, 316); ctx.lineTo(290, 372); ctx.stroke();
  ctx.fillStyle = shade(skin, -0.2); ctx.beginPath(); ctx.ellipse(292, 378, 9, 6, 0, 0, 7); ctx.fill();
  // legs (pants, bunched below the seat) — kicking on every smack
  const kneeX = 548, kneeY = 270 - kick * 6, footX = 600 + kick * 4, footY = 300 - kick * 46;
  ctx.strokeStyle = pants; ctx.lineWidth = 30; ctx.beginPath(); ctx.moveTo(470, 262); ctx.lineTo(kneeX, kneeY); ctx.stroke();
  ctx.lineWidth = 24; ctx.beginPath(); ctx.moveTo(kneeX, kneeY); ctx.lineTo(footX, footY); ctx.stroke();
  ctx.strokeStyle = shade(pants, -0.3); ctx.lineWidth = 2.5;
  for (let i = 0; i < 4; i++) { ctx.beginPath(); ctx.moveTo(474 + i * 9, 246 + (i % 2) * 3); ctx.quadraticCurveTo(478 + i * 9, 262, 474 + i * 9, 280 - (i % 2) * 4); ctx.stroke(); } // bunched folds
  ctx.fillStyle = '#2b2723'; ctx.save(); ctx.translate(footX, footY); ctx.rotate(Math.atan2(footY - kneeY, footX - kneeX) + 0.4); ctx.beginPath(); ctx.ellipse(10, 0, 15, 9, 0, 0, 7); ctx.fill(); ctx.restore();
  // torso (back to us)
  ctx.fillStyle = shirt; ctx.beginPath(); ctx.roundRect(250, 246, 172, 52, 22); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.08)'; ctx.fillRect(262, 250, 150, 8);
  ctx.fillStyle = '#e8e2cf'; ctx.font = 'bold 15px Oswald, sans-serif'; ctx.textAlign = 'center'; ctx.fillText(`GW-${ap.number || g.profile.number}`, 336, 280);
  ctx.strokeStyle = shade(shirt, -0.2); ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(420, 252); ctx.lineTo(420, 294); ctx.stroke();
  // head hanging off the left, face in profile
  const hx = 224, hy = 304 + (wince ? 3 : 0);
  ctx.strokeStyle = shade(skin, -0.12); ctx.lineWidth = 20; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(262, 272); ctx.lineTo(hx + 14, hy - 4); ctx.stroke(); // neck
  ctx.fillStyle = skin; ctx.beginPath(); ctx.ellipse(hx, hy, 28, 30, 0.3, 0, 7); ctx.fill();
  ctx.fillStyle = ap.hairColor || '#2a2018'; ctx.beginPath(); ctx.ellipse(hx + 12, hy - 10, 22, 22, 0.5, PI * 0.9, PI * 2.1); ctx.fill();
  ctx.fillStyle = shade(skin, -0.15); ctx.beginPath(); ctx.ellipse(hx + 8, hy + 2, 6, 8, 0, 0, 7); ctx.fill(); // ear
  ctx.strokeStyle = '#1a1a1a'; ctx.lineWidth = 3; ctx.lineCap = 'round';
  if (wince) { ctx.beginPath(); ctx.moveTo(hx - 18, hy - 6); ctx.lineTo(hx - 10, hy - 2); ctx.lineTo(hx - 18, hy + 1); ctx.stroke(); }
  else { ctx.beginPath(); ctx.moveTo(hx - 19, hy - 3); ctx.lineTo(hx - 11, hy - 3); ctx.stroke(); }
  ctx.beginPath(); ctx.moveTo(hx - 20, hy - 12 - (wince ? 3 : 0)); ctx.lineTo(hx - 9, hy - 10); ctx.stroke(); // brow
  if (wince) { ctx.fillStyle = '#3a1414'; ctx.beginPath(); ctx.ellipse(hx - 17, hy + 14, 5, 7, 0.2, 0, 7); ctx.fill(); }
  else { ctx.strokeStyle = '#3a1414'; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.moveTo(hx - 22, hy + 13); ctx.lineTo(hx - 12, hy + 14); ctx.stroke(); }
  ctx.fillStyle = shade(skin, -0.1); ctx.beginPath(); ctx.moveTo(hx - 26, hy + 1); ctx.lineTo(hx - 33, hy + 7); ctx.lineTo(hx - 25, hy + 8); ctx.fill(); // nose
  if (wince) { ctx.fillStyle = '#bfe3ff'; for (const [dx, dy] of [[-34, -14], [6, -26], [-40, 2]]) { ctx.beginPath(); ctx.ellipse(hx + dx, hy + dy, 3, 5, 0, 0, 7); ctx.fill(); } }
  // the censored part
  const n = s.n;
  const cx = 444, cy = 254, cell = 9;
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed % 1000) / 1000; };
  for (let gx = -4; gx <= 4; gx++) for (let gy = -4; gy <= 3; gy++) {
    const x = cx + gx * cell, y = cy + gy * cell;
    if (((gx + 0.5) / 4.4) ** 2 + ((gy + 0.5) / 3.9) ** 2 > 1) { rnd(); continue; }
    const v = rnd();
    ctx.fillStyle = shade(skin, (v - 0.5) * 0.35 - 0.05);
    ctx.fillRect(x - cell / 2, y - cell / 2, cell + 0.5, cell + 0.5);
    if (n > 0) { ctx.fillStyle = `rgba(230,40,40,${Math.min(0.5, 0.13 * n) * (0.6 + v * 0.4)})`; ctx.fillRect(x - cell / 2, y - cell / 2, cell + 0.5, cell + 0.5); }
  }
  ctx.save(); ctx.translate(cx + 4, cy + 46); ctx.rotate(-0.08);
  ctx.fillStyle = '#111'; ctx.fillRect(-36, -9, 72, 18); ctx.fillStyle = '#fff'; ctx.font = 'bold 12px Oswald, sans-serif'; ctx.textBaseline = 'middle'; ctx.fillText('CENSORED', 0, 1);
  ctx.restore(); ctx.textBaseline = 'alphabetic';
  // warden's resting hand on the small of your back
  ctx.strokeStyle = suit; ctx.lineWidth = 22; ctx.beginPath(); ctx.moveTo(326, 196); ctx.quadraticCurveTo(300, 236, 318, 262); ctx.stroke();
  ctx.fillStyle = '#f4f1ea'; ctx.beginPath(); ctx.ellipse(320, 262, 11, 6, 0.3, 0, 7); ctx.fill();
  ctx.fillStyle = wskin; ctx.beginPath(); ctx.ellipse(330, 264, 14, 9, 0.2, 0, 7); ctx.fill();
  // the spanking arm
  const hand = { x: 452 + raise * 70, y: 248 - raise * 190 };
  const sh0 = { x: 436, y: 196 };
  const el = { x: (sh0.x + hand.x) / 2 + 36 - raise * 10, y: (sh0.y + hand.y) / 2 + 10 + raise * 20 };
  ctx.strokeStyle = suit; ctx.lineWidth = 22; ctx.beginPath(); ctx.moveTo(sh0.x, sh0.y); ctx.lineTo(el.x, el.y); ctx.lineTo(hand.x, hand.y + 12); ctx.stroke();
  ctx.fillStyle = '#f4f1ea'; ctx.beginPath(); ctx.ellipse(hand.x, hand.y + 10, 12, 7, 0, 0, 7); ctx.fill();
  ctx.fillStyle = wskin; ctx.beginPath(); ctx.ellipse(hand.x, hand.y - 4, 16, 13, 0, 0, 7); ctx.fill();
  ctx.strokeStyle = shade(wskin, -0.25); ctx.lineWidth = 1.5; for (let i = -1; i <= 1; i++) { ctx.beginPath(); ctx.moveTo(hand.x + i * 6, hand.y - 14); ctx.lineTo(hand.x + i * 6, hand.y - 4); ctx.stroke(); }
  if (k2 > 0.36 && k2 < 0.52) { ctx.strokeStyle = 'rgba(255,255,255,0.8)'; ctx.lineWidth = 3; for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.moveTo(hand.x + 22 + i * 7, hand.y - 30 - i * 14); ctx.lineTo(hand.x + 30 + i * 7, hand.y - 70 - i * 14); ctx.stroke(); } }
  // SMACK!
  if (hitT < 0.75) {
    const pop = easeOutBack(Math.min(1, hitT / 0.16)), fade = hitT > 0.5 ? 1 - (hitT - 0.5) / 0.25 : 1;
    ctx.save(); ctx.globalAlpha = fade; ctx.translate(520, 196); ctx.rotate(-0.15 + (n % 2) * 0.12); ctx.scale(pop, pop);
    ctx.fillStyle = '#ffe14a'; ctx.strokeStyle = '#1a1a1a'; ctx.lineWidth = 4;
    ctx.beginPath(); for (let i = 0; i < 24; i++) { const a = i / 24 * PI * 2, r = i % 2 ? 46 : 74; ctx.lineTo(Math.cos(a) * r * 1.25, Math.sin(a) * r * 0.85); } ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.font = 'bold 38px Oswald, Impact, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.lineWidth = 7; ctx.strokeStyle = '#fff'; ctx.strokeText('SMACK!', 0, 2); ctx.fillStyle = '#d8281e'; ctx.fillText('SMACK!', 0, 2);
    ctx.restore(); ctx.textBaseline = 'alphabetic';
    ctx.strokeStyle = `rgba(255,255,255,${fade})`; ctx.lineWidth = 3;
    for (let i = 0; i < 7; i++) { const a = -PI * 0.95 + i * 0.32, r0 = 50, r1 = 66 + (i % 2) * 10; ctx.beginPath(); ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0 * 0.8); ctx.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1 * 0.8); ctx.stroke(); }
  }
  // caption & tally
  ctx.fillStyle = '#f4d35e'; ctx.strokeStyle = '#111'; ctx.lineWidth = 3; ctx.beginPath(); ctx.rect(14, 14, 270, 34); ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#111'; ctx.font = 'bold 17px Oswald, sans-serif'; ctx.textAlign = 'left'; ctx.fillText(`WARDEN'S OFFICE — ${fmtTime(g.time)}`, 26, 38);
  ctx.textAlign = 'center';
  for (let i = 0; i < 3; i++) { const on = i < n; ctx.fillStyle = on ? '#d8281e' : 'rgba(255,255,255,0.25)'; ctx.strokeStyle = '#111'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(PW - 90 + i * 30, 34, 11, 0, 7); ctx.fill(); ctx.stroke(); if (on) { ctx.fillStyle = '#fff'; ctx.font = 'bold 13px Oswald, sans-serif'; ctx.textBaseline = 'middle'; ctx.fillText(String(i + 1), PW - 90 + i * 30, 35); ctx.textBaseline = 'alphabetic'; } }
  ctx.restore();
  ctx.textAlign = 'left'; ctx.lineCap = 'butt';
}
