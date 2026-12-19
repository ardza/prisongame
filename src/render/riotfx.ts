// Greywater — riot visuals: riot-team gear, graffiti, fires, smoke, tear gas, and the Warden's
// office inset. Hooks (renderer.ts): pushRiotDrawables before the y-sort, drawRiotLit after the
// lighting pass, drawRiotScreen after fx.drawScreen.
import type { Game } from '../game/game';
import { clean } from '../core/profanity';
import type { Person } from '../game/person';
import type { FxView } from './fx';
import { TILE } from '../world/map';
import { clamp, fmtTime, shade } from '../core/util';
import { fill, kitOf, OUTL, path, ramp, strokeL, type Ramp } from './grit';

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

// Riot-team gear (helmet, visor, padding, shield) is part of the figure: render/people.ts, outfit 'riot'.

const GRAFFITI: { x: number; y: number; text: string; c: string; rot: number; min: number }[] = [
  { x: 33, y: 22, text: 'NO MORE GREY LOAF', c: '#d8452f', rot: -0.04, min: 55 },
  { x: 46, y: 42, text: 'GREYWATER BURNS', c: '#f0a830', rot: 0.05, min: 63 },
  { x: 20, y: 22, text: 'COUNT THIS, ROURKE', c: '#e6e1d3', rot: 0.03, min: 70 },
  { x: 30, y: 42, text: 'WE ARE NOT NUMBERS', c: '#d8452f', rot: -0.03, min: 77 },
  { x: 58, y: 22, text: 'TICK TOCK', c: '#9ad16a', rot: -0.06, min: 84 },
];

function graffiti(ctx: CanvasRenderingContext2D, gr: typeof GRAFFITI[number], a: number) {
  const text = clean(gr.text);
  ctx.save();
  ctx.translate(gr.x * TILE + 16, gr.y * TILE + 13); ctx.rotate(gr.rot);
  ctx.globalAlpha = a;
  ctx.font = 'bold 9px "Permanent Marker", Oswald, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.lineWidth = 2.2; ctx.strokeStyle = 'rgba(0,0,0,0.25)'; ctx.strokeText(text, 0.6, 0.8);
  ctx.fillStyle = gr.c; ctx.fillText(text, 0, 0);
  // drips
  ctx.fillStyle = gr.c; const w = ctx.measureText(text).width;
  for (let i = 0; i < 4; i++) { const dx = -w / 2 + ((i * 37 + gr.x * 11) % Math.max(1, w)); ctx.fillRect(dx, 3, 0.8, 2 + ((i * 13 + gr.y) % 5)); }
  ctx.restore();
}

/** Called by the renderer while building its y-sorted list (world transform active). */
export function pushRiotDrawables(list: { k: number; f: () => void }[], ctx: CanvasRenderingContext2D, g: Game) {
  worldM = ctx.getTransform();
  const R = g.riot; if (!R) return;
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
    const x = r.p.anim?.hx ?? r.p.x, y = (r.p.anim?.hy ?? r.p.y - 34) - 10;
    ctx.strokeStyle = '#ff8a1e'; ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.ellipse(x - 2.4, y, 2.6, 1.8, 0, 0, 7); ctx.ellipse(x + 2.4, y, 2.6, 1.8, 0, 0, 7); ctx.stroke();
  }
  const v = c.victim;
  if (v && !v.saved && !v.lost && v.announced) {
    const x = v.p.anim?.hx ?? v.p.x, y = (v.p.anim?.hy ?? v.p.y - 34) - 18 + Math.sin(t * 5) * 2;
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

  // Figures share the cast's hard-edged look: dark outline, four-step ramps, key light from the upper left.
  const K = kitOf({ ...ap, outfit: 'inmate' }), SK = K.skin, JS = K.cloth, HR = K.hair;
  const WS = ramp(wskin, 0.6, 0.86), SU = ramp('#3b3433', 0.7, 0.95), WD = ramp('#6b4423', 0.75, 0.9);
  const P = (c: string, pts: number[], o = 3) => { path(ctx, pts); ctx.lineJoin = 'round'; if (o) { ctx.strokeStyle = OUTL; ctx.lineWidth = o; ctx.stroke(); } ctx.fillStyle = c; ctx.fill(); };
  const limb = (a: number[], b: number[], wa: number, wb: number, R: Ramp, o = 3) => {
    const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1, nx = -dy / l, ny = dx / l;
    P(R.base, [a[0] + nx * wa, a[1] + ny * wa, b[0] + nx * wb, b[1] + ny * wb, b[0] - nx * wb, b[1] - ny * wb, a[0] - nx * wa, a[1] - ny * wa], o);
    const sgn = nx > 0 ? 1 : -1; // shade the side facing away from the key light
    fill(ctx, R.shadow, [a[0], a[1], b[0], b[1], b[0] + sgn * nx * wb, b[1] + sgn * ny * wb, a[0] + sgn * nx * wa, a[1] + sgn * ny * wa]);
  };
  const L = (c: string, w: number, pts: number[]) => { ctx.lineCap = 'round'; ctx.lineJoin = 'round'; strokeL(ctx, c, w, pts); };

  // ── chair ──
  P(WD.shadow, [322, 140, 438, 140, 438, 300, 322, 300]);
  P(WD.deep, [334, 152, 426, 152, 426, 288, 334, 288], 0);
  for (let x = 344; x < 426; x += 18) fill(ctx, 'rgba(0,0,0,0.18)', [x, 152, x + 3, 152, x + 3, 288, x, 288]);
  P(WD.base, [316, 132, 444, 132, 444, 144, 316, 144]); fill(ctx, WD.light, [316, 132, 444, 132, 444, 135, 316, 135]);
  P(WD.shadow, [318, 300, 330, 300, 330, 400, 318, 400]); P(WD.shadow, [430, 300, 442, 300, 442, 400, 430, 400]);
  P(WD.base, [306, 290, 454, 290, 454, 306, 306, 306]); fill(ctx, WD.light, [306, 290, 454, 290, 454, 293, 306, 293]);

  // ── warden: legs ──
  P(SU.deep, [336, 312, 370, 312, 368, 396, 340, 396]); P(SU.deep, [390, 312, 424, 312, 420, 396, 392, 396]);
  fill(ctx, SU.shadow, [340, 312, 352, 312, 350, 396, 342, 396]); fill(ctx, SU.shadow, [394, 312, 406, 312, 404, 396, 395, 396]);
  L('rgba(255,255,255,0.08)', 1.5, [354, 318, 354, 392]); L('rgba(255,255,255,0.08)', 1.5, [407, 318, 406, 392]);
  for (const x of [350, 410]) {
    P('#1a1617', [x - 20, 404, x - 16, 394, x + 14, 393, x + 21, 400, x + 18, 408, x - 18, 409]);
    fill(ctx, 'rgba(255,255,255,0.22)', [x - 12, 396, x + 2, 395, x - 2, 398, x - 12, 399]);
  }
  P(SU.base, [330, 286, 430, 286, 434, 316, 326, 316]); // seated thighs toward us
  fill(ctx, SU.shadow, [382, 286, 430, 286, 434, 316, 384, 316]); L(SU.deep, 2, [380, 290, 380, 316]);

  // ── warden: torso ──
  P(SU.base, [312, 198, 330, 182, 362, 175, 398, 175, 430, 182, 448, 198, 444, 250, 438, 298, 322, 298, 316, 250]);
  fill(ctx, SU.shadow, [398, 175, 430, 182, 448, 198, 444, 250, 438, 298, 392, 298, 396, 240]);
  fill(ctx, SU.light, [330, 182, 352, 177, 340, 200, 318, 206, 312, 198]);
  P('#e9e4d8', [362, 175, 398, 175, 380, 228]); fill(ctx, '#c9c2b2', [380, 228, 398, 175, 392, 176]);
  P('#7e2420', [374, 182, 386, 182, 390, 236, 380, 250, 370, 236], 2); fill(ctx, '#5a1714', [380, 182, 386, 182, 390, 236, 380, 250]);
  P(SU.light, [362, 175, 352, 196, 370, 238, 380, 228], 2); P(SU.shadow, [398, 175, 408, 196, 390, 238, 380, 228], 2); // lapels
  for (const y of [258, 278]) { ctx.fillStyle = '#1a1617'; ctx.beginPath(); ctx.arc(380, y, 3, 0, 7); ctx.fill(); }
  // the napkin he never took off
  P('#f6f4ec', [350, 180, 410, 180, 386, 248, 376, 248], 2.5);
  fill(ctx, '#d9d4c6', [380, 180, 410, 180, 386, 248]);
  ctx.globalAlpha = 0.4; for (let i = 0; i < 5; i++) L('#b84a40', 1.6, [356 + i * 12, 182, 380, 246]); ctx.globalAlpha = 1;
  ctx.fillStyle = 'rgba(120,60,24,0.75)'; ctx.beginPath(); ctx.arc(372, 212, 4, 0, 7); ctx.arc(386, 226, 2.5, 0, 7); ctx.fill(); // gravy
  // neck & head: heavy jowls, comb-over, wire glasses, a face that has signed a lot of forms
  P(WS.shadow, [362, 146, 398, 146, 400, 178, 380, 184, 360, 178]);
  fill(ctx, WS.deep, [362, 160, 398, 160, 398, 170, 362, 170]);
  P(WS.base, [340, 116, 336, 132, 342, 138, 346, 122]); P(WS.base, [420, 116, 424, 132, 418, 138, 414, 122]); // ears
  P(WS.base, [346, 94, 360, 82, 400, 82, 414, 94, 419, 114, 418, 136, 410, 154, 392, 164, 368, 164, 350, 154, 342, 136, 341, 114]);
  fill(ctx, WS.shadow, [396, 82, 400, 82, 414, 94, 419, 114, 418, 136, 410, 154, 392, 164, 386, 160, 402, 138, 404, 110]);
  fill(ctx, WS.light, [350, 98, 362, 86, 378, 84, 360, 98, 352, 120, 346, 112]);
  fill(ctx, WS.deep, [350, 150, 368, 158, 392, 158, 410, 150, 404, 158, 392, 164, 368, 164, 356, 158]); // jowl shadow
  fill(ctx, WS.shadow, [354, 112, 376, 112, 374, 118, 356, 118]); fill(ctx, WS.shadow, [386, 112, 406, 112, 404, 118, 388, 118]); // eye sockets
  ctx.globalAlpha = 0.6;
  for (let i = 0; i < 3; i++) L(WS.deep, 1.3, [362, 94 + i * 4, 380, 92 + i * 4.4, 398, 94 + i * 4]); // forehead lines
  L(WS.deep, 1.4, [372, 134, 364, 148, 366, 156]); L(WS.deep, 1.4, [390, 134, 398, 148, 396, 156]); // nasolabial
  L(WS.deep, 1.1, [358, 128, 366, 131, 374, 129]); L(WS.deep, 1.1, [388, 129, 396, 131, 404, 128]); // bags
  ctx.globalAlpha = 1;
  ctx.fillStyle = 'rgba(120,80,50,0.45)'; ctx.beginPath(); ctx.arc(404, 98, 2.4, 0, 7); ctx.arc(356, 140, 1.6, 0, 7); ctx.fill(); // liver spots
  const GR = ramp('#9a9a9a', 0.3, 1);
  P(GR.base, [342, 96, 350, 92, 354, 106, 348, 126, 342, 120], 2); P(GR.shadow, [418, 96, 410, 92, 406, 106, 412, 126, 418, 120], 2);
  for (let i = 0; i < 5; i++) L(i % 2 ? GR.shadow : GR.light, 2, [350, 96 - i * 2.4, 374, 84 - i * 2, 410, 92 - i * 1.4]); // the comb-over
  const brow = k2 < 0.5 ? 4 : 0;
  P(GR.shadow, [354, 106, 374, 107, 373, 111, 355, 111], 1.5); P(GR.shadow, [387, 108 - brow, 405, 104 - brow * 1.5, 406, 108 - brow * 1.5, 388, 112 - brow], 1.5);
  ctx.fillStyle = '#1b1614'; ctx.fillRect(359, 120, 12, 2.6); ctx.fillRect(390, 120, 12, 2.6); // half-lidded, deeply unimpressed
  fill(ctx, WS.deep, [358, 118, 372, 118, 371, 120, 359, 120]); fill(ctx, WS.deep, [389, 118, 403, 118, 402, 120, 390, 120]);
  ctx.strokeStyle = '#b39a5c'; ctx.lineWidth = 1.6; ctx.beginPath(); ctx.roundRect(353, 113, 23, 15, 3); ctx.roundRect(384, 113, 23, 15, 3); ctx.moveTo(376, 119); ctx.lineTo(384, 119); ctx.moveTo(353, 118); ctx.lineTo(343, 116); ctx.moveTo(407, 118); ctx.lineTo(417, 116); ctx.stroke();
  fill(ctx, 'rgba(255,255,255,0.3)', [356, 115, 362, 115, 358, 120, 355, 120]); fill(ctx, 'rgba(255,255,255,0.3)', [387, 115, 393, 115, 389, 120, 386, 120]);
  P(WS.base, [378, 118, 384, 118, 388, 138, 380, 141, 373, 138], 1.6); fill(ctx, WS.shadow, [381, 118, 384, 118, 388, 138, 381, 141]);
  ctx.fillStyle = WS.deep; ctx.fillRect(375, 137, 3, 2); ctx.fillRect(383, 137, 3, 2);
  P(GR.base, [366, 143, 394, 143, 396, 148, 380, 146, 364, 148], 1.6); // clipped moustache
  L('#5e2a24', 2.2, [369, 154, 380, 153, 391, 155]); L(WS.deep, 1.4, [372, 158, 388, 158]);

  // ── the player, across his knees ──
  // dangling arm
  limb([282, 280], [282, 316], 8, 7.5, JS); limb([282, 314], [290, 370], 6, 5, SK);
  P(SK.base, [284, 370, 298, 372, 300, 386, 292, 390, 284, 384]); fill(ctx, SK.shadow, [293, 372, 298, 372, 300, 386, 292, 390]);
  // legs (bunched below the seat) — kicking on every smack
  const kneeX = 548, kneeY = 270 - kick * 6, footX = 600 + kick * 4, footY = 300 - kick * 46;
  limb([470, 262], [kneeX, kneeY], 16, 13, JS); limb([kneeX, kneeY], [footX, footY], 12.5, 10, JS);
  ctx.globalAlpha = 0.7; for (let i = 0; i < 4; i++) L(JS.deep, 2.2, [474 + i * 9, 246 + (i % 2) * 3, 478 + i * 9, 262, 474 + i * 9, 280 - (i % 2) * 4]); ctx.globalAlpha = 1; // bunched folds
  ctx.save(); ctx.translate(footX, footY); ctx.rotate(Math.atan2(footY - kneeY, footX - kneeX) + 0.4);
  P('#24201c', [-6, -9, 18, -8, 26, -2, 26, 7, -6, 9]); fill(ctx, '#0f0d0c', [-6, 5, 26, 4, 26, 7, -6, 9]); fill(ctx, 'rgba(255,255,255,0.14)', [2, -7, 16, -6, 14, -4, 2, -5]);
  ctx.restore();
  // torso (back to us)
  P(JS.base, [254, 252, 268, 244, 410, 242, 424, 250, 424, 292, 412, 300, 262, 302, 252, 292]);
  fill(ctx, JS.shadow, [252, 280, 424, 276, 424, 292, 412, 300, 262, 302, 252, 292]);
  fill(ctx, JS.light, [266, 246, 410, 244, 412, 250, 264, 252]);
  ctx.globalAlpha = 0.25; for (const [x, y, r] of [[300, 262, 9], [372, 286, 7], [396, 258, 5]]) { ctx.fillStyle = JS.deep; ctx.beginPath(); ctx.ellipse(x, y, r * 1.6, r * 0.7, 0.1, 0, 7); ctx.fill(); } ctx.globalAlpha = 1; // grime
  fill(ctx, '#c9c2ad', [300, 262, 372, 262, 372, 286, 300, 286]); ctx.strokeStyle = OUTL; ctx.lineWidth = 1.2; ctx.strokeRect(300, 262, 72, 24);
  ctx.fillStyle = '#1e1c19'; ctx.font = 'bold 15px Oswald, sans-serif'; ctx.textAlign = 'center'; ctx.fillText(`GW-${ap.number || g.profile.number}`, 336, 280);
  L(JS.deep, 2, [418, 252, 418, 294]);
  // head hanging off the left, face in profile
  const hx = 224, hy = 304 + (wince ? 3 : 0);
  limb([262, 272], [hx + 14, hy - 4], 10, 9, SK);
  P(SK.base, [hx - 24, hy - 24, hx - 2, hy - 31, hx + 20, hy - 24, hx + 29, hy - 6, hx + 26, hy + 14, hx + 12, hy + 28, hx - 8, hy + 30, hx - 22, hy + 22, hx - 27, hy + 10, hx - 26, hy - 2]);
  fill(ctx, SK.shadow, [hx + 4, hy + 4, hx + 26, hy + 14, hx + 12, hy + 28, hx - 8, hy + 30, hx - 22, hy + 22, hx - 6, hy + 20]);
  fill(ctx, SK.light, [hx - 22, hy - 22, hx - 4, hy - 29, hx - 10, hy - 18, hx - 24, hy - 8]);
  if (ap.hairStyle !== 7) P(HR.base, [hx - 14, hy - 30, hx + 6, hy - 35, hx + 24, hy - 27, hx + 32, hy - 8, hx + 28, hy + 10, hx + 18, hy + 2, hx + 10, hy - 12, hx - 4, hy - 19, hx - 16, hy - 21], 2.5);
  if (ap.hairStyle !== 7) fill(ctx, HR.light, [hx - 10, hy - 30, hx + 6, hy - 34, hx + 2, hy - 28, hx - 10, hy - 25]);
  P(SK.shadow, [hx + 4, hy - 6, hx + 13, hy - 4, hx + 14, hy + 9, hx + 6, hy + 10], 2); // ear
  if (ap.facial === 1 || ap.facial === 2 || ap.facial === 4) { ctx.globalAlpha = ap.facial === 1 ? 0.35 : 0.8; fill(ctx, HR.shadow, [hx - 22, hy + 6, hx - 4, hy + 12, hx - 6, hy + 28, hx - 20, hy + 24]); ctx.globalAlpha = 1; }
  if (wince) { L('#141110', 3, [hx - 18, hy - 6, hx - 10, hy - 2, hx - 18, hy + 1]); }
  else L('#141110', 3, [hx - 19, hy - 3, hx - 11, hy - 3]);
  L(HR.deep, 3.2, [hx - 20, hy - 12 - (wince ? 3 : 0), hx - 9, hy - 10]); // brow
  if (wince) P('#3a1414', [hx - 21, hy + 10, hx - 13, hy + 9, hx - 12, hy + 18, hx - 19, hy + 21], 1.5);
  else L('#3a1414', 2.5, [hx - 22, hy + 13, hx - 12, hy + 14]);
  P(SK.base, [hx - 25, hy - 2, hx - 34, hy + 7, hx - 25, hy + 9], 1.8); fill(ctx, SK.shadow, [hx - 30, hy + 5, hx - 34, hy + 7, hx - 25, hy + 9]); // nose
  if (wince) { ctx.fillStyle = '#cfe6f6'; for (const [dx, dy] of [[-34, -14], [6, -26], [-40, 2]]) { ctx.beginPath(); ctx.moveTo(hx + dx, hy + dy - 6); ctx.lineTo(hx + dx + 3, hy + dy + 2); ctx.lineTo(hx + dx, hy + dy + 4); ctx.lineTo(hx + dx - 3, hy + dy + 2); ctx.closePath(); ctx.fill(); } }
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
  limb([326, 196], [300, 238], 12, 11, SU); limb([300, 238], [318, 262], 11, 10, SU);
  P('#e9e4d8', [308, 258, 324, 252, 330, 262, 314, 270], 2);
  P(WS.base, [318, 258, 338, 254, 346, 262, 340, 272, 322, 272], 2.2); fill(ctx, WS.shadow, [322, 266, 340, 264, 340, 272, 322, 272]);
  // the spanking arm
  const hand = { x: 452 + raise * 70, y: 248 - raise * 190 };
  const sh0 = { x: 436, y: 196 };
  const el = { x: (sh0.x + hand.x) / 2 + 36 - raise * 10, y: (sh0.y + hand.y) / 2 + 10 + raise * 20 };
  limb([sh0.x, sh0.y], [el.x, el.y], 13, 11.5, SU); limb([el.x, el.y], [hand.x, hand.y + 12], 11.5, 10, SU);
  P('#e9e4d8', [hand.x - 12, hand.y + 6, hand.x + 12, hand.y + 6, hand.x + 11, hand.y + 15, hand.x - 11, hand.y + 15], 2);
  P(WS.base, [hand.x - 15, hand.y + 6, hand.x - 16, hand.y - 8, hand.x - 9, hand.y - 17, hand.x + 9, hand.y - 18, hand.x + 16, hand.y - 9, hand.x + 15, hand.y + 6]);
  fill(ctx, WS.shadow, [hand.x + 4, hand.y - 18, hand.x + 9, hand.y - 18, hand.x + 16, hand.y - 9, hand.x + 15, hand.y + 6, hand.x + 4, hand.y + 6]);
  for (let i = -1; i <= 1; i++) L(WS.deep, 1.4, [hand.x + i * 6, hand.y - 16, hand.x + i * 6, hand.y - 5]);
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
