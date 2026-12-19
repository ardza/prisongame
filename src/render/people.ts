import { shade } from '../core/util';

export type Outfit = 'inmate' | 'guard' | 'captain' | 'nurse' | 'warden' | 'civilian' | 'disguised';
export interface Appearance {
  skin: string; hairStyle: number; hairColor: string; facial: number; build: number; mark: number;
  outfit: Outfit; number?: string; accent?: string;
}

const OUTFIT: Record<Outfit, { body: string; legs: string; trim: string }> = {
  inmate: { body: '#5d7f99', legs: '#4c6a82', trim: '#e8e2cf' },
  guard: { body: '#26334d', legs: '#1b2438', trim: '#c9a54a' },
  disguised: { body: '#26334d', legs: '#1b2438', trim: '#c9a54a' },
  captain: { body: '#1d2333', legs: '#141926', trim: '#e0c060' },
  nurse: { body: '#e9eef2', legs: '#a9c3d1', trim: '#5fa3c7' },
  warden: { body: '#3a3433', legs: '#2a2524', trim: '#8f1d1d' },
  civilian: { body: '#7a5a3a', legs: '#3a4a5a', trim: '#e0d6c0' },
};

const BUILD_W = [0.9, 1, 1.15, 1.12];

/** Draw a person in the world. (x,y) = feet position in world units. dir: radians, 0 = right. */
export function drawPerson(ctx: CanvasRenderingContext2D, ap: Appearance, x: number, y: number, dir: number, walk: number, opts: { sleeping?: boolean; ko?: boolean; flash?: number; carry?: boolean } = {}) {
  const o = OUTFIT[ap.outfit];
  const bw = BUILD_W[ap.build] ?? 1;
  ctx.save();
  ctx.translate(x, y);
  if (opts.sleeping || opts.ko) {
    // lying down
    ctx.rotate(-Math.PI / 2);
    ctx.globalAlpha = 1;
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    ctx.beginPath(); ctx.ellipse(0, 0, 16, 9, 0, 0, Math.PI * 2); ctx.fill();
    roundRect(ctx, -12, -7 * bw, 20, 14 * bw, 5, o.body);
    ctx.fillStyle = ap.skin;
    ctx.beginPath(); ctx.arc(12, 0, 6.5, 0, Math.PI * 2); ctx.fill();
    drawHairTop(ctx, ap, 12, 0, 6.5, 0);
    ctx.restore();
    return;
  }
  // facing
  const c = Math.cos(dir), s = Math.sin(dir);
  const face = Math.abs(c) > Math.abs(s) ? (c > 0 ? 'r' : 'l') : s > 0 ? 'd' : 'u';
  const sw = Math.sin(walk) * (walk ? 1 : 0);

  // shadow
  ctx.fillStyle = 'rgba(0,0,0,0.32)';
  ctx.beginPath(); ctx.ellipse(0, 0, 10 * bw, 4.5, 0, 0, Math.PI * 2); ctx.fill();

  // legs
  const legY = -7;
  ctx.fillStyle = o.legs;
  if (face === 'l' || face === 'r') {
    roundRect(ctx, -3 + sw * 3, legY, 5, 8, 2, shade(o.legs, -0.15));
    roundRect(ctx, -2 - sw * 3, legY, 5, 8, 2, o.legs);
  } else {
    roundRect(ctx, -6 * bw, legY - sw * 1.5, 5, 8 + sw * 1.5, 2, o.legs);
    roundRect(ctx, 1 * bw, legY + sw * 1.5, 5, 8 - sw * 1.5, 2, o.legs);
  }
  // shoes
  ctx.fillStyle = '#1d1b1a';
  if (face === 'l' || face === 'r') {
    const fx = face === 'r' ? 2 : -2;
    ctx.fillRect(-3 + sw * 3 + fx, -1.5, 5, 2.5); ctx.fillRect(-2 - sw * 3 + fx, -1.5, 5, 2.5);
  } else { ctx.fillRect(-6 * bw, -1.5, 5, 2.5); ctx.fillRect(1 * bw, -1.5, 5, 2.5); }

  // torso
  const tw = 16 * bw, th = 14;
  const ty = -19;
  // arms behind (when side-on, far arm)
  const armSwing = sw * 3.5;
  const armColor = shade(o.body, -0.12);
  if (face === 'l' || face === 'r') {
    roundRect(ctx, -2.5 - armSwing, ty + 2, 5, 11, 2.5, shade(o.body, -0.25));
  }
  roundRect(ctx, -tw / 2, ty, tw, th, 5, o.body);
  // torso shading
  const g = ctx.createLinearGradient(-tw / 2, ty, tw / 2, ty + th);
  g.addColorStop(0, 'rgba(255,255,255,0.14)'); g.addColorStop(1, 'rgba(0,0,0,0.18)');
  ctx.fillStyle = g; rr(ctx, -tw / 2, ty, tw, th, 5); ctx.fill();
  // outfit details
  if (ap.outfit === 'inmate') {
    if (face === 'd') { ctx.fillStyle = o.trim; ctx.fillRect(-tw / 2 + 3, ty + 4, 5, 3); }
    if (face === 'u') { ctx.fillStyle = 'rgba(255,255,255,0.25)'; ctx.fillRect(-4, ty + 3, 8, 5); }
  } else if (ap.outfit === 'guard' || ap.outfit === 'captain' || ap.outfit === 'disguised') {
    ctx.fillStyle = '#111'; ctx.fillRect(-tw / 2, ty + th - 4, tw, 2.5); // belt
    if (face !== 'u') { ctx.fillStyle = o.trim; ctx.beginPath(); ctx.arc(face === 'l' ? -3 : 3, ty + 5, 1.8, 0, 7); ctx.fill(); }
  } else if (ap.outfit === 'nurse') {
    if (face === 'd') { ctx.fillStyle = '#c0392b'; ctx.fillRect(-1, ty + 3, 2, 6); ctx.fillRect(-3, ty + 5, 6, 2); }
  } else if (ap.outfit === 'warden') {
    if (face === 'd') { ctx.fillStyle = '#ddd'; ctx.beginPath(); ctx.moveTo(-3, ty); ctx.lineTo(0, ty + 6); ctx.lineTo(3, ty); ctx.fill(); ctx.fillStyle = o.trim; ctx.fillRect(-1, ty + 2, 2, 8); }
  }
  // arms
  if (face === 'd' || face === 'u') {
    roundRect(ctx, -tw / 2 - 3.5, ty + 2 + armSwing * 0.4, 5, 11, 2.5, armColor);
    roundRect(ctx, tw / 2 - 1.5, ty + 2 - armSwing * 0.4, 5, 11, 2.5, armColor);
    ctx.fillStyle = ap.skin;
    ctx.beginPath(); ctx.arc(-tw / 2 - 1, ty + 13 + armSwing * 0.4, 2.3, 0, 7); ctx.fill();
    ctx.beginPath(); ctx.arc(tw / 2 + 1, ty + 13 - armSwing * 0.4, 2.3, 0, 7); ctx.fill();
  } else {
    roundRect(ctx, -2.5 + armSwing, ty + 2, 5, 11, 2.5, armColor);
    ctx.fillStyle = ap.skin; ctx.beginPath(); ctx.arc(armSwing, ty + 13, 2.3, 0, 7); ctx.fill();
  }
  if (opts.carry) { ctx.fillStyle = '#d5d9dc'; roundRect(ctx, -6, ty + 4, 12, 8, 2, '#d5d9dc'); }

  // head
  const hy = ty - 7, hr = 7.5;
  ctx.fillStyle = shade(ap.skin, -0.1);
  ctx.fillRect(-2.5, ty - 2, 5, 3); // neck
  ctx.fillStyle = ap.skin;
  ctx.beginPath(); ctx.arc(0, hy, hr, 0, Math.PI * 2); ctx.fill();
  // face
  if (face !== 'u') {
    const ex = face === 'd' ? 0 : face === 'r' ? 3 : -3;
    ctx.fillStyle = '#1b1411';
    if (face === 'd') { ctx.fillRect(-3.2, hy + 0.5, 1.8, 2); ctx.fillRect(1.4, hy + 0.5, 1.8, 2); }
    else { ctx.fillRect(ex + (face === 'r' ? 0.5 : -2.3), hy + 0.5, 1.8, 2); }
    if (ap.facial === 2) { ctx.fillStyle = ap.hairColor; ctx.beginPath(); ctx.arc(ex * 0.6, hy + 3.5, 5, 0, Math.PI); ctx.fill(); }
    else if (ap.facial === 1) { ctx.fillStyle = 'rgba(40,30,25,0.25)'; ctx.beginPath(); ctx.arc(ex * 0.6, hy + 3, 5.5, 0.1, Math.PI - 0.1); ctx.fill(); }
    else if (ap.facial === 3) { ctx.fillStyle = ap.hairColor; ctx.fillRect(ex * 0.6 - 3, hy + 3.6, 6, 1.5); }
    else if (ap.facial === 4) { ctx.fillStyle = ap.hairColor; ctx.fillRect(ex * 0.6 - 1.5, hy + 4.5, 3, 3); }
    if (ap.mark === 4) { ctx.strokeStyle = '#222'; ctx.lineWidth = 0.9; if (face === 'd') { ctx.strokeRect(-4.2, hy - 0.2, 3.4, 3); ctx.strokeRect(0.8, hy - 0.2, 3.4, 3); } else ctx.strokeRect(ex - 1.7, hy - 0.2, 3.4, 3); }
  }
  // headwear / hair
  if (ap.outfit === 'guard' || ap.outfit === 'captain' || ap.outfit === 'disguised') {
    ctx.fillStyle = ap.outfit === 'captain' ? '#14192a' : '#1b2438';
    ctx.beginPath(); ctx.arc(0, hy - 1.5, hr + 0.6, Math.PI, 0); ctx.fill();
    ctx.fillStyle = '#0d1220';
    if (face === 'd') ctx.fillRect(-7, hy - 2, 14, 2.5);
    else if (face === 'l') ctx.fillRect(-10, hy - 2, 8, 2.5);
    else if (face === 'r') ctx.fillRect(2, hy - 2, 8, 2.5);
    ctx.fillStyle = OUTFIT[ap.outfit].trim; ctx.fillRect(-1.5, hy - 6, 3, 2);
  } else {
    drawHairTop(ctx, ap, 0, hy, hr, face === 'u' ? 1 : face === 'd' ? 0 : face === 'l' ? 2 : 3);
  }
  if (opts.flash) { ctx.globalCompositeOperation = 'lighter'; ctx.fillStyle = `rgba(255,60,60,${opts.flash * 0.5})`; ctx.beginPath(); ctx.arc(0, -16, 16, 0, 7); ctx.fill(); }
  ctx.restore();
}

/** facing: 0 down, 1 up, 2 left, 3 right */
function drawHairTop(ctx: CanvasRenderingContext2D, ap: Appearance, x: number, y: number, r: number, facing: number) {
  const hc = ap.hairColor;
  ctx.fillStyle = hc;
  const st = ap.hairStyle;
  ctx.beginPath();
  switch (st) {
    case 7: return; // bald
    case 0: // buzzed
      ctx.globalAlpha = 0.55; ctx.arc(x, y - 1, r, Math.PI * 1.05, Math.PI * 1.95); ctx.fill(); ctx.globalAlpha = 1; return;
    case 6: // mohawk
      ctx.fillRect(x - 1.8, y - r - 2.5, 3.6, r + 2); return;
    default: break;
  }
  if (facing === 1) { ctx.arc(x, y, r + 0.4, 0, Math.PI * 2); ctx.fill(); }
  else { ctx.arc(x, y - 0.8, r + 0.6, Math.PI * 0.95, Math.PI * 2.05); ctx.fill(); }
  if (st === 3) { for (let i = 0; i < 7; i++) { ctx.beginPath(); ctx.arc(x - r + i * (r / 3), y - r * 0.55 - (i % 2) * 1.5, 2.6, 0, 7); ctx.fill(); } }
  if (st === 2) { ctx.fillStyle = shade(hc, 0.25); ctx.fillRect(x - 3, y - r + 0.5, 6, 1.2); }
  if (st === 4 || st === 8) { ctx.fillStyle = hc; ctx.fillRect(x - r, y - 1, 3, 9); ctx.fillRect(x + r - 3, y - 1, 3, 9); if (facing === 1) ctx.fillRect(x - r, y, r * 2, 9); }
  if (st === 5) { ctx.beginPath(); ctx.arc(x + (facing === 2 ? 6 : facing === 3 ? -6 : 0), y + (facing <= 1 ? (facing === 1 ? 6 : -r) : 1), 2.8, 0, 7); ctx.fill(); }
  if (st === 8 && facing === 1) { ctx.strokeStyle = shade(hc, -0.4); ctx.lineWidth = 0.8; for (let i = -2; i <= 2; i++) { ctx.beginPath(); ctx.moveTo(x + i * 2.5, y - r); ctx.lineTo(x + i * 2.5, y + 8); ctx.stroke(); } }
}

function rr(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath(); ctx.roundRect(x, y, w, h, r);
}
function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number, fill: string) {
  ctx.fillStyle = fill; rr(ctx, x, y, w, h, r); ctx.fill();
}

/** Bust portrait for dialogue & creator. Draws into a size x size square. */
export function drawPortrait(ctx: CanvasRenderingContext2D, ap: Appearance, size: number, mood: 'neutral' | 'angry' | 'happy' | 'sad' = 'neutral') {
  const s = size / 200;
  ctx.save();
  ctx.scale(s, s);
  // backdrop
  const bg = ctx.createRadialGradient(100, 80, 10, 100, 100, 140);
  bg.addColorStop(0, '#3a434d'); bg.addColorStop(1, '#14181d');
  ctx.fillStyle = bg; ctx.fillRect(0, 0, 200, 200);
  // height chart lines (mugshot vibe)
  ctx.strokeStyle = 'rgba(255,255,255,0.06)'; ctx.lineWidth = 1;
  for (let y = 20; y < 200; y += 20) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(200, y); ctx.stroke(); }
  const o = OUTFIT[ap.outfit];
  const bw = BUILD_W[ap.build] ?? 1;
  // shoulders
  ctx.fillStyle = o.body;
  ctx.beginPath(); ctx.ellipse(100, 215, 92 * bw, 70, 0, Math.PI, 0); ctx.fill();
  const sg = ctx.createLinearGradient(0, 150, 0, 200); sg.addColorStop(0, 'rgba(255,255,255,0.08)'); sg.addColorStop(1, 'rgba(0,0,0,0.3)');
  ctx.fillStyle = sg; ctx.beginPath(); ctx.ellipse(100, 215, 92 * bw, 70, 0, Math.PI, 0); ctx.fill();
  // collar
  if (ap.outfit === 'inmate') {
    ctx.fillStyle = shade(o.body, -0.2); ctx.beginPath(); ctx.moveTo(78, 148); ctx.lineTo(100, 175); ctx.lineTo(122, 148); ctx.closePath(); ctx.fill();
    ctx.fillStyle = o.trim; ctx.fillRect(48, 168, 34, 16);
    ctx.fillStyle = '#222'; ctx.font = 'bold 10px monospace'; ctx.fillText(ap.number || '00000', 50, 180);
  } else if (ap.outfit === 'guard' || ap.outfit === 'captain' || ap.outfit === 'disguised') {
    ctx.fillStyle = '#d8dde4'; ctx.beginPath(); ctx.moveTo(84, 146); ctx.lineTo(100, 168); ctx.lineTo(116, 146); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#111'; ctx.fillRect(97, 150, 6, 40);
    ctx.fillStyle = o.trim; ctx.beginPath(); ctx.moveTo(140, 168); ctx.lineTo(146, 160); ctx.lineTo(152, 168); ctx.lineTo(146, 178); ctx.closePath(); ctx.fill();
  } else if (ap.outfit === 'warden') {
    ctx.fillStyle = '#eee'; ctx.beginPath(); ctx.moveTo(80, 146); ctx.lineTo(100, 190); ctx.lineTo(120, 146); ctx.closePath(); ctx.fill();
    ctx.fillStyle = o.trim; ctx.beginPath(); ctx.moveTo(96, 155); ctx.lineTo(104, 155); ctx.lineTo(106, 195); ctx.lineTo(94, 195); ctx.closePath(); ctx.fill();
  } else if (ap.outfit === 'nurse') {
    ctx.fillStyle = shade(o.body, -0.1); ctx.beginPath(); ctx.moveTo(82, 146); ctx.lineTo(100, 170); ctx.lineTo(118, 146); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#333'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(100, 160, 22, 0.2, Math.PI - 0.2); ctx.stroke();
  }
  // neck
  ctx.fillStyle = shade(ap.skin, -0.15); ctx.fillRect(86, 120, 28, 32);
  if (ap.mark === 2) { ctx.strokeStyle = 'rgba(30,40,70,0.7)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(90, 132); ctx.quadraticCurveTo(100, 126, 110, 140); ctx.moveTo(92, 142); ctx.lineTo(104, 136); ctx.stroke(); }
  // head
  const hx = 100, hy = 88;
  const headW = 40 * (ap.build === 2 ? 1.08 : 1), headH = 48;
  // hair back (long)
  if (ap.hairStyle === 4 || ap.hairStyle === 8) { ctx.fillStyle = ap.hairColor; ctx.beginPath(); ctx.roundRect(hx - headW - 6, hy - 30, headW * 2 + 12, 92, 20); ctx.fill(); }
  // ears
  ctx.fillStyle = shade(ap.skin, -0.06);
  ctx.beginPath(); ctx.ellipse(hx - headW, hy + 4, 7, 11, 0, 0, 7); ctx.fill();
  ctx.beginPath(); ctx.ellipse(hx + headW, hy + 4, 7, 11, 0, 0, 7); ctx.fill();
  ctx.fillStyle = ap.skin;
  ctx.beginPath(); ctx.ellipse(hx, hy, headW, headH, 0, 0, Math.PI * 2); ctx.fill();
  // shading on face
  const fg = ctx.createLinearGradient(hx - headW, 0, hx + headW, 0);
  fg.addColorStop(0, 'rgba(255,255,255,0.08)'); fg.addColorStop(0.6, 'rgba(0,0,0,0)'); fg.addColorStop(1, 'rgba(0,0,0,0.22)');
  ctx.fillStyle = fg; ctx.beginPath(); ctx.ellipse(hx, hy, headW, headH, 0, 0, Math.PI * 2); ctx.fill();
  // facial hair (stubble/beard)
  if (ap.facial === 1) { ctx.fillStyle = 'rgba(40,30,25,0.28)'; ctx.beginPath(); ctx.ellipse(hx, hy + 22, headW * 0.86, 26, 0, 0.1, Math.PI - 0.1); ctx.fill(); }
  if (ap.facial === 2) { ctx.fillStyle = ap.hairColor; ctx.beginPath(); ctx.ellipse(hx, hy + 24, headW * 0.9, 30, 0, 0.05, Math.PI - 0.05); ctx.fill(); }
  if (ap.facial === 4) { ctx.fillStyle = ap.hairColor; ctx.beginPath(); ctx.ellipse(hx, hy + 40, 11, 11, 0, 0, 7); ctx.fill(); }
  // eyes
  const browAng = mood === 'angry' ? 0.25 : mood === 'sad' ? -0.2 : 0;
  for (const side of [-1, 1]) {
    const ex = hx + side * 15, ey = hy - 2;
    ctx.fillStyle = '#f4efe6'; ctx.beginPath(); ctx.ellipse(ex, ey, 7, 4.2, 0, 0, 7); ctx.fill();
    ctx.fillStyle = '#3b2a20'; ctx.beginPath(); ctx.arc(ex, ey, 3.2, 0, 7); ctx.fill();
    ctx.fillStyle = '#000'; ctx.beginPath(); ctx.arc(ex, ey, 1.6, 0, 7); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.8)'; ctx.fillRect(ex + 0.6, ey - 2, 1.4, 1.4);
    ctx.save(); ctx.translate(ex, ey - 10); ctx.rotate(side * browAng);
    ctx.fillStyle = ap.hairStyle === 7 ? shade(ap.skin, -0.45) : shade(ap.hairColor, -0.1); ctx.fillRect(-9, -2, 18, 3.6); ctx.restore();
  }
  // nose
  ctx.strokeStyle = shade(ap.skin, -0.3); ctx.lineWidth = 2.2; ctx.beginPath(); ctx.moveTo(hx + 1, hy + 2); ctx.lineTo(hx + 4, hy + 16); ctx.lineTo(hx - 2, hy + 17); ctx.stroke();
  // mouth
  ctx.strokeStyle = shade(ap.skin, -0.45); ctx.lineWidth = 2.4; ctx.beginPath();
  if (mood === 'happy') ctx.arc(hx, hy + 22, 9, 0.2, Math.PI - 0.2);
  else if (mood === 'sad' || mood === 'angry') ctx.arc(hx, hy + 33, 9, Math.PI + 0.35, -0.35);
  else { ctx.moveTo(hx - 9, hy + 28); ctx.lineTo(hx + 9, hy + 27); }
  ctx.stroke();
  if (ap.facial === 3) { ctx.fillStyle = ap.hairColor; ctx.beginPath(); ctx.roundRect(hx - 13, hy + 19, 26, 6, 3); ctx.fill(); }
  // marks
  if (ap.mark === 1) { ctx.strokeStyle = 'rgba(150,60,60,0.7)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(hx + 22, hy - 16); ctx.lineTo(hx + 28, hy + 12); ctx.stroke(); }
  if (ap.mark === 3) { ctx.fillStyle = 'rgba(120,60,30,0.45)'; for (let i = 0; i < 14; i++) { ctx.beginPath(); ctx.arc(hx - 22 + (i % 7) * 7 + (i > 6 ? 3 : 0), hy + 8 + (i > 6 ? 5 : 0), 1.3, 0, 7); ctx.fill(); } }
  if (ap.mark === 4) { ctx.strokeStyle = '#1c1c1c'; ctx.lineWidth = 2.5; ctx.strokeRect(hx - 25, hy - 9, 19, 14); ctx.strokeRect(hx + 6, hy - 9, 19, 14); ctx.beginPath(); ctx.moveTo(hx - 6, hy - 3); ctx.lineTo(hx + 6, hy - 3); ctx.stroke(); }
  // hair / hat
  if (ap.outfit === 'guard' || ap.outfit === 'captain' || ap.outfit === 'disguised') {
    ctx.fillStyle = ap.outfit === 'captain' ? '#14192a' : '#1b2438';
    ctx.beginPath(); ctx.ellipse(hx, hy - 34, headW + 6, 22, 0, Math.PI, 0); ctx.fill();
    ctx.fillRect(hx - headW - 6, hy - 36, (headW + 6) * 2, 10);
    ctx.fillStyle = '#0d1220'; ctx.beginPath(); ctx.ellipse(hx, hy - 25, headW + 10, 7, 0, 0, Math.PI); ctx.fill();
    ctx.fillStyle = OUTFIT[ap.outfit].trim; ctx.beginPath(); ctx.arc(hx, hy - 42, 5, 0, 7); ctx.fill();
  } else drawPortraitHair(ctx, ap, hx, hy, headW, headH);
  ctx.restore();
}

function drawPortraitHair(ctx: CanvasRenderingContext2D, ap: Appearance, hx: number, hy: number, w: number, h: number) {
  const c = ap.hairColor;
  ctx.fillStyle = c;
  switch (ap.hairStyle) {
    case 7: { ctx.fillStyle = 'rgba(255,255,255,0.12)'; ctx.beginPath(); ctx.ellipse(hx - 10, hy - 32, 14, 7, -0.3, 0, 7); ctx.fill(); return; }
    case 0: { ctx.globalAlpha = 0.6; ctx.beginPath(); ctx.ellipse(hx, hy - 12, w + 1, h - 8, 0, Math.PI * 1.02, Math.PI * 1.98); ctx.fill(); ctx.globalAlpha = 1; return; }
    case 6: { ctx.beginPath(); ctx.roundRect(hx - 8, hy - h - 16, 16, 40, 6); ctx.fill(); ctx.globalAlpha = 0.4; ctx.beginPath(); ctx.ellipse(hx, hy - 12, w + 1, h - 8, 0, Math.PI * 1.02, Math.PI * 1.98); ctx.fill(); ctx.globalAlpha = 1; return; }
  }
  // base cap
  ctx.beginPath(); ctx.ellipse(hx, hy - 16, w + 4, h - 10, 0, Math.PI * 0.98, Math.PI * 2.02); ctx.fill();
  if (ap.hairStyle === 1) { ctx.beginPath(); ctx.moveTo(hx - w - 3, hy - 14); ctx.quadraticCurveTo(hx - 10, hy - 24, hx + 6, hy - 22); ctx.quadraticCurveTo(hx + 20, hy - 28, hx + w + 3, hy - 14); ctx.lineTo(hx + w + 3, hy - 30); ctx.lineTo(hx - w - 3, hy - 30); ctx.fill(); }
  if (ap.hairStyle === 2) { ctx.fillStyle = shade(c, 0.3); ctx.beginPath(); ctx.ellipse(hx - 8, hy - 44, 18, 4, -0.2, 0, 7); ctx.fill(); }
  if (ap.hairStyle === 3) { for (let i = 0; i < 11; i++) { const a = Math.PI + (i / 10) * Math.PI; ctx.beginPath(); ctx.arc(hx + Math.cos(a) * (w + 2), hy - 14 + Math.sin(a) * (h - 8), 9, 0, 7); ctx.fill(); } }
  if (ap.hairStyle === 4) { ctx.beginPath(); ctx.roundRect(hx - w - 6, hy - 22, 14, 70, 7); ctx.roundRect(hx + w - 8, hy - 22, 14, 70, 7); ctx.fill(); }
  if (ap.hairStyle === 5) { ctx.beginPath(); ctx.ellipse(hx + w + 6, hy - 18, 8, 14, 0.4, 0, 7); ctx.fill(); }
  if (ap.hairStyle === 8) { ctx.strokeStyle = shade(c, -0.45); ctx.lineWidth = 2; for (let i = -3; i <= 3; i++) { ctx.beginPath(); ctx.moveTo(hx + i * 9, hy - h + 2); ctx.lineTo(hx + i * 11, hy - 18); ctx.stroke(); } ctx.fillStyle = c; ctx.beginPath(); ctx.roundRect(hx - w - 6, hy - 22, 12, 72, 5); ctx.roundRect(hx + w - 6, hy - 22, 12, 72, 5); ctx.fill(); }
}
