import { shade, clamp, angleDiff } from '../core/util';
import type { Person, Anim } from '../game/person';
import type { Game } from '../game/game';
import { TILE } from '../world/map';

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
const PI = Math.PI;
const isUniform = (o: Outfit) => o === 'guard' || o === 'captain' || o === 'disguised';

// ───────────────────────── colour helpers (cached) ─────────────────────────
const shadeCache = new Map<string, string>();
function sh(c: string, amt: number) {
  const k = c + amt;
  let v = shadeCache.get(k);
  if (!v) { v = shade(c, amt); shadeCache.set(k, v); }
  return C(v);
}
function rgbOf(c: string): [number, number, number] {
  if (c[0] === '#') { const n = parseInt(c.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
  const m = c.match(/[\d.]+/g);
  return m ? [+m[0], +m[1], +m[2]] : [128, 128, 128];
}
/** Hit tint: while drawing a struck character every colour is pushed toward white (impact frame) or red. */
let TINT = 0, TINT_W = false;
const tintCache = new Map<string, string>();
function C(c: string) {
  if (TINT <= 0.02) return c;
  const q = Math.round(TINT * 10);
  const k = c + '|' + q + (TINT_W ? 'w' : 'r');
  let v = tintCache.get(k);
  if (!v) {
    const [r, g, b] = rgbOf(c), f = q / 10;
    const [tr, tg, tb] = TINT_W ? [255, 255, 255] : [255, 70, 55];
    v = `rgb(${(r + (tr - r) * f) | 0},${(g + (tg - g) * f) | 0},${(b + (tb - b) * f) | 0})`;
    if (tintCache.size > 4000) tintCache.clear();
    tintCache.set(k, v);
  }
  return v;
}

// ───────────────────────── easing ─────────────────────────
const ease = (t: number) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
const easeOut = (t: number) => { t = clamp(t, 0, 1); return 1 - (1 - t) * (1 - t); };
const easeIn = (t: number) => { t = clamp(t, 0, 1); return t * t * t; };
function bounceOut(t: number) {
  t = clamp(t, 0, 1);
  if (t < 0.6) return (t / 0.6) * (t / 0.6);
  const u = (t - 0.8) / 0.2;
  return 1 - 0.09 * (1 - u * u);
}

/**
 * Body-space vector: [forward, screenY (negative = up), side (+ = character's right)].
 * The rig is posed in body space and projected per facing, so one pose works in all four views.
 */
type V3 = [number, number, number];
const v3 = (f: number, y: number, s: number): V3 => [f, y, s];
const lerpV = (a: V3, b: V3, t: number): V3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

type Face = 0 | 1 | 2 | 3; // 0 down, 1 up, 2 left, 3 right (same convention as drawHairTop)
type Proj = (v: V3) => [number, number];
type PropFn = (ctx: CanvasRenderingContext2D, P: Pose, pr: Proj) => void;

interface Pose {
  face: Face; t: number; seed: number;
  amp: number; run: number;
  crouch: number; lean: number; bob: number; breath: number; sway: number; jump: number;
  hands: [V3, V3]; feet: [V3, V3];
  headF: number; headDy: number; look: number;
  eyes: 'open' | 'closed' | 'squint' | 'x'; mouth: number;
  fist: [number, number];
  prop: PropFn | null; propBack?: boolean; propTop?: boolean;
  seated: boolean; noShadow?: boolean;
}

// ───────────────────────── action vocabulary ─────────────────────────
/** Map a timed-action label (from Game.action) to an animation. */
export function actionKind(label: string, job?: string): string {
  const l = label.toLowerCase();
  if (l.startsWith('dig')) return 'dig';
  if (l.startsWith('lifting a tool')) return 'search';
  if (l.startsWith('lift')) return 'lift';
  if (l.startsWith('working')) return job === 'workshop' ? 'hammer' : job === 'laundry' ? 'fold' : job === 'kitchen' ? 'stir' : job === 'library' ? 'shelve' : 'search';
  if (l.startsWith('eat')) return 'eat';
  if (l.startsWith('reading') || l.includes('archive')) return 'read';
  if (l.startsWith('craft')) return 'craft';
  if (l.startsWith('search') || l.startsWith('rummag') || l.startsWith('grab') || l.startsWith('rifle')) return 'search';
  if (l.includes('lock') || l.includes('dial') || l.includes('impression')) return 'pick';
  if (l.startsWith('shower')) return 'shower';
  if (l.includes('fence')) return 'cut';
  if (l.includes('hook')) return 'throw';
  if (l.includes('hoops')) return 'hoops';
  if (l.startsWith('garden')) return 'garden';
  if (l.includes('phone')) return 'phone';
  if (l.includes('pills')) return 'pills';
  if (l.includes('tv')) return 'crossed';
  if (l.startsWith('resting')) return 'rest';
  return '';
}
/** What an NPC standing at a schedule spot is doing. */
function stationKind(tag: string, p: Person): string {
  switch (tag) {
    case 'canteenSeat': return 'sit';
    case 'servingLine': return 'tray';
    case 'weights': return p.id % 3 === 0 ? 'crossed' : 'lift';
    case 'job_workshop': return 'hammer';
    case 'job_laundry': return 'fold';
    case 'job_kitchen': return 'stir';
    case 'library': return 'read';
    case 'shower': return 'shower';
    default: return '';
  }
}
/** Cycle length (s) and the moment in the cycle that produces an effect (impact, splash...). */
const CYCLE: Record<string, [number, number]> = {
  dig: [0.85, 0.66], garden: [1.3, 0.62], hammer: [0.62, 0.58], lift: [2.0, 0.36], cut: [0.9, 0.5],
  search: [0.7, 0.4], stir: [1.4, 0.5], fold: [1.8, 0.55], pick: [1.3, 0.5], craft: [0.62, 0.58], eat: [1.7, 0.55], sit: [1.9, 0.55],
};
/** Objects an animation turns toward. */
const FACES_OBJ: Record<string, string[]> = {
  hammer: ['workbench'], craft: ['workbench'], fold: ['washer', 'dryer', 'table'], stir: ['stove', 'counter'], shelve: ['shelf'],
  sit: ['table'], eat: ['counter', 'table'], search: ['locker', 'shelf', 'desk', 'crate', 'cabinet', 'barrel', 'counter', 'workbench'], pick: [], read: ['shelf', 'table'],
};

export type Emit = (kind: string, x: number, y: number, a?: number, p?: Person) => void;

function newAnim(p: Person): Anim {
  return {
    face: -1, fdir: p.dir, spd: 0, px: p.x, py: p.y, phase: 0, punchT: 0, punchSide: 0, prevCd: 0,
    hitT: 0, prevFlash: 0, ox: 0, oy: 0, freeze: 0, koT: -1, riseT: 0, wasKo: false, koSide: 1,
    act: '', actT: 0, actK: 0, actDir: null, radioT: 0, prevG: p.gstate, alertDisp: 0, popT: 9,
    fidget: 0, fidgetT: 3 + (p.id % 7), idleT: 0, barkAge: 9, prevBark: p.bark, bed: null, hx: p.x, hy: p.y - 30,
  };
}

function pickFace(dir: number, cur: number): Face {
  const centers = [PI / 2, -PI / 2, PI, 0];
  if (cur >= 0 && Math.abs(angleDiff(dir, centers[cur])) < PI / 4 + 0.22) return cur as Face;
  const c = Math.cos(dir), s = Math.sin(dir);
  return Math.abs(c) > Math.abs(s) ? (c > 0 ? 3 : 2) : s > 0 ? 0 : 1;
}
const FACE_DIR = [PI / 2, -PI / 2, PI, 0];

function nearestObjDir(g: Game, p: Person, kinds: string[]): number | null {
  if (!kinds.length) return null;
  let best = 56, dir: number | null = null;
  for (const o of g.map.objs) {
    if (!kinds.includes(o.kind)) continue;
    const cx = clamp(p.x, o.x * TILE, (o.x + o.w) * TILE), cy = clamp(p.y - 6, o.y * TILE, (o.y + o.h) * TILE);
    const d = Math.hypot(cx - p.x, cy - (p.y - 6));
    if (d < best) { best = d; dir = Math.atan2(cy - (p.y - 6), cx - p.x); }
  }
  return dir;
}

function findBed(g: Game, p: Person): Anim['bed'] {
  let best = 70, bed: Anim['bed'] = null;
  for (const o of g.map.objs) {
    if (o.kind !== 'bunk' && o.kind !== 'bed' && o.kind !== 'medbed') continue;
    const cx = (o.x + o.w / 2) * TILE, cy = (o.y + o.h / 2) * TILE;
    const d = Math.hypot(cx - p.x, cy - p.y);
    if (d < best) {
      best = d;
      // two sleepers share a bunk: the player always takes the top so they stay visible
      const upper = o.kind === 'bunk' && (p.kind === 'player' || (p.cell !== g.player.cell && p.id % 2 === 0));
      bed = { x: o.x, y: o.y, w: o.w, h: o.h, upper };
    }
  }
  return bed;
}

/** Advance per-character animation state. Called once per rendered frame for every person. */
export function updateAnim(p: Person, g: Game, dt: number, emit: Emit) {
  let a = p.anim;
  if (!a) a = p.anim = newAnim(p);
  // the player's `flash` is never decayed by the sim; do it here (visual only)
  const hitSig = p === g.player ? Math.max(p.flash, g.hitFlash) : p.flash;
  let dx = p.x - a.px, dy = p.y - a.py, d = Math.hypot(dx, dy);
  a.px = p.x; a.py = p.y;
  if (d > 48) { d = 0; a.ox = a.oy = 0; a.spd = 0; } // teleport

  // got hit: flinch, short freeze (hit-stop) and turn the instant knockback into a visible slide
  if (hitSig > a.prevFlash + 0.3) {
    a.hitT = 1; a.freeze = 0.07;
    if (d > 3) { a.ox -= dx * 0.9; a.oy -= dy * 0.9; d = 0; }
    emit('hurt', p.x, p.y - 16, 0, p);
  }
  a.prevFlash = hitSig;
  if (p === g.player) p.flash = Math.max(0, p.flash - dt * 3);

  const adt = a.freeze > 0 ? 0 : dt;
  a.freeze = Math.max(0, a.freeze - dt);
  const k = Math.exp(-dt * 16);
  a.ox *= k; a.oy *= k;
  a.hitT = Math.max(0, a.hitT - adt * 3.2);

  // speed & stride phase from real displacement (no foot-sliding, smooth start/stop)
  const inst = dt > 0 ? Math.min(320, d / dt) : 0;
  a.spd += (inst - a.spd) * Math.min(1, dt * 11);
  const run = clamp((a.spd - 95) / 40, 0, 1);
  const prevStep = Math.floor(a.phase / PI);
  a.phase += d * PI / (21 + run * 9);
  if (Math.floor(a.phase / PI) !== prevStep && a.spd > 40) emit(run > 0.3 ? 'run' : 'step', p.x, p.y, p.dir, p);

  // punches: attackCd jumps up when a punch is thrown
  if (p.attackCd > a.prevCd + 0.2) { a.punchT = 0.0001; a.punchSide ^= 1; emit('swing', p.x, p.y, p.dir, p); }
  a.prevCd = p.attackCd;
  if (a.punchT > 0) { a.punchT += adt; if (a.punchT > 0.34) a.punchT = 0; }

  // knock-out fall / get-up
  if (p.ko > 0) {
    if (!a.wasKo) { a.wasKo = true; a.koT = 0; a.koSide = a.ox > 0.5 ? -1 : a.ox < -0.5 ? 1 : (p.id % 2 ? 1 : -1); emit('ko', p.x, p.y, a.koSide, p); }
    a.koT += adt;
  } else if (a.wasKo) { a.wasKo = false; a.koT = -1; a.riseT = 0.45; }
  a.riseT = Math.max(0, a.riseT - adt);

  // current activity
  let act = '';
  if (p === g.player) { if (g.busyT > 0 && p.act) act = actionKind(p.act, p.job); }
  else if (p.kind === 'inmate' && !p.moving && !p.hostile && !p.sleeping && p.goalTag && p.goal && a.spd < 12
    && Math.floor(p.x / TILE) === p.goal.x && Math.floor(p.y / TILE) === p.goal.y) act = stationKind(p.goalTag, p);
  if (act !== a.act) {
    a.act = act; a.actT = p === g.player ? 0 : (p.id * 0.618) % 1 * 2; a.actDir = null;
    if (act === 'dig' || act === 'garden') { a.actDir = Math.cos(p.dir) >= 0 ? 0 : PI; }
    else if (act === 'lift' || act === 'shower' || act === 'tray') a.actDir = act === 'shower' ? null : PI / 2;
    else if (act === 'sit') {
      const tx = Math.floor(p.x / TILE), ty = Math.floor(p.y / TILE);
      const below = g.map.objs.some((o) => o.kind === 'table' && tx >= o.x && tx < o.x + o.w && ty + 1 === o.y);
      a.actDir = below ? PI / 2 : -PI / 2;
    } else if (act && p !== g.player) a.actDir = nearestObjDir(g, p, FACES_OBJ[act] || []);
    else if (act === 'craft') { const dir = nearestObjDir(g, p, ['workbench']); if (dir !== null) { a.act = 'hammer'; a.actDir = dir; } }
  }
  if (a.act) {
    const prevT = a.actT;
    a.actT += adt;
    const cy = CYCLE[a.act];
    if (cy) {
      const k0 = (prevT / cy[0]) % 1, k1 = (a.actT / cy[0]) % 1;
      const hit = k0 < cy[1] ? k1 >= cy[1] || k1 < k0 : k1 < k0 && cy[1] <= k1;
      if (hit) {
        const fd = a.actDir ?? a.fdir;
        emit('act:' + a.act, p.x + Math.cos(fd) * 13, p.y + Math.sin(fd) * 8, fd, p);
      }
    }
    if (a.act === 'shower' || a.act === 'stir') emit('cont:' + a.act, p.x, p.y, dt, p);
  }

  // facing (smoothed turn + hysteresis so diagonals don't flicker)
  const want = a.actDir ?? p.dir;
  a.fdir += angleDiff(a.fdir, want) * Math.min(1, dt * 15);
  a.face = pickFace(a.fdir, a.face);

  // guards: radio call when they start a chase, and the alert meter display value
  if (p.kind === 'guard') {
    if (p.gstate === 'chase' && a.prevG !== 'chase') { a.radioT = 1.8; a.popT = 0; emit('chase', p.x, p.y - 50, 0, p); }
    else if (p.gstate === 'investigate' && a.prevG !== 'investigate' && a.prevG !== 'chase') { a.radioT = 1.1; emit('suspect', p.x, p.y - 50, 0, p); }
    a.prevG = p.gstate;
  }
  a.radioT = Math.max(0, a.radioT - dt);
  a.popT += dt;
  a.alertDisp += (p.alert - a.alertDisp) * Math.min(1, dt * 7);

  // barks: track age for the pop-in animation
  if (p.bark !== a.prevBark && p.barkT > 0) a.barkAge = 0;
  a.prevBark = p.bark; a.barkAge += dt;

  // idle fidgets
  if (a.spd < 8 && !a.act) {
    a.idleT += dt; a.fidgetT -= dt;
    if (a.fidgetT <= 0) {
      if (a.fidget) { a.fidget = 0; a.fidgetT = 4 + ((p.id * 7.3 + a.idleT) % 8); }
      else { a.fidget = 1 + Math.floor((p.id + a.idleT * 3) % 3); a.fidgetT = a.fidget === 2 ? 2.4 : 1.4; }
    }
  } else { a.idleT = 0; a.fidget = 0; }

  // beds
  const lying = p.sleeping || a.act === 'rest';
  if (lying && !a.bed) a.bed = findBed(g, p);
  else if (!lying) a.bed = null;
}

/** Depth-sort key for the renderer's drawable list. */
export function personSortKey(p: Person) {
  const b = p.anim?.bed;
  if (b && (p.sleeping || p.anim?.act === 'rest')) return (b.y + b.h) * TILE - 1.5;
  return p.y + (p.ko > 0 ? 6 : 0);
}

// ───────────────────────── pose building ─────────────────────────
function basePose(face: Face, t: number, seed: number, bw: number, amp: number, run: number, phase: number): Pose {
  const sR = Math.sin(phase), cR = Math.cos(phase);
  const legA = 4.2 + run * 2.6, lift = (2 + run * 1.6) * amp;
  const armA = 3.4 + run * 2.8;
  const tw = 16 * bw;
  return {
    face, t, seed, amp, run,
    crouch: 0, lean: amp * 0.05 + run * 0.17, bob: -(1 - Math.abs(sR)) * (1 + run * 0.9) * amp, breath: 0, sway: sR * 0.7 * amp, jump: 0,
    hands: [v3(-sR * armA * amp + run * 2.5, -5.6 - run * 3.6, tw / 2 + 0.6), v3(sR * armA * amp + run * 2.5, -5.6 - run * 3.6, -tw / 2 - 0.6)],
    feet: [v3(sR * legA * amp, -1.5 - Math.max(0, cR) * lift, 3 * bw), v3(-sR * legA * amp, -1.5 - Math.max(0, -cR) * lift, -3 * bw)],
    headF: run * 1.2, headDy: 0, look: 0, eyes: 'open', mouth: 0, fist: [1, 1], prop: null, seated: false,
  };
}

function buildPose(p: Person, a: Anim, g: Game, t: number): Pose {
  const bw = BUILD_W[p.ap.build] ?? 1;
  const amp = clamp(a.spd / 45, 0, 1), run = clamp((a.spd - 95) / 40, 0, 1);
  const seed = (p.id * 1.731) % 6.28;
  const P = basePose(a.face as Face, t, seed, bw, amp, run, a.phase);
  const tw = 16 * bw, H = P.hands;
  const still = amp < 0.2;
  P.breath = (Math.sin(t * 2.1 + seed) * 0.5 + 0.5) * (1 - amp);
  if (((t + seed * 3.1) % 3.9) < 0.12) P.eyes = 'closed';

  // idle personality
  if (still && !a.act) {
    P.sway += Math.sin(t * 0.55 + seed) * 0.5;
    const idleType = p.kind === 'guard' ? 3 : p === g.player ? 0 : p.id % 3;
    if (idleType === 1) { H[0] = v3(4, -13, -3.5); H[1] = v3(4.5, -12, 3.5); }
    else if (idleType === 2) { H[0] = v3(0.5, -8, tw / 2 - 0.5); H[1] = v3(0.5, -8, -tw / 2 + 0.5); P.fist = [0.7, 0.7]; }
    else if (idleType === 3 && !p.flashlight) { H[0] = v3(-3.5, -9, 2.5); H[1] = v3(-3.5, -9, -2.5); }
    if (a.fidget === 1) { H[0] = v3(1, -31 + Math.sin(t * 22) * 0.7, 4); P.headDy = 0.6; }
    else if (a.fidget === 2) P.look = Math.sin(a.fidgetT * 2.6);
    else if (a.fidget === 3) { const u = Math.sin(clamp(1.4 - a.fidgetT, 0, 1.4) / 1.4 * PI); H[0] = lerpV(H[0], v3(0, -37, 6), u); H[1] = lerpV(H[1], v3(0, -37, -6), u); P.eyes = u > 0.4 ? 'closed' : P.eyes; P.breath += u; }
  }

  // timed activities
  if (a.act) applyAction(P, a.act, a.actT, p, bw);

  // guards
  if (p.kind === 'guard') {
    if (p.flashlight) { H[0] = v3(7.5, -13.5 + P.bob * 0.3, 3); P.prop = torch; }
    if (a.radioT > 0) {
      const u = ease(Math.min(1, a.radioT * 4)) * ease(Math.min(1, (1.8 - a.radioT) * 6 + 0.2));
      H[1] = lerpV(H[1], v3(2.5, -23, -2.5), u);
      P.mouth = Math.sin(t * 18) > 0 ? 1 : 0.4;
      const prev = P.prop;
      P.prop = (ctx, PP, pr) => { prev?.(ctx, PP, pr); radio(ctx, PP, pr); };
    }
    if (p.gstate === 'chase' && !still) P.mouth = Math.max(P.mouth, 0.6);
  }

  // fighting stance (hostile inmates, anyone who just threw a punch)
  const fighting = (p.hostile && still) || (p.attackCd > 0 && a.punchT === 0 && still);
  if (fighting) {
    const bounce = Math.sin(t * 9 + seed) * 0.8;
    H[0] = v3(5, -18 + bounce, 3.2); H[1] = v3(4, -19.5 + bounce, -3.2); P.fist = [1.15, 1.15];
    P.crouch = 1.2 + bounce * 0.3; P.lean = 0.12;
    if (P.feet) { P.feet[0][0] += 1.5; P.feet[1][0] -= 2; P.feet[0][2] += 0.8; P.feet[1][2] -= 0.8; }
  }
  // punch: wind-up → strike → recover
  if (a.punchT > 0) {
    const k = a.punchT, i = a.punchSide, sgn = i === 0 ? 1 : -1;
    const guard = v3(5, -18.5, 3.2 * sgn), back = v3(-2, -16.5, 3.8 * sgn), hit = v3(13.5, -17.5, 0.8 * sgn);
    let h: V3, strike = 0;
    if (k < 0.07) h = lerpV(guard, back, easeOut(k / 0.07));
    else if (k < 0.13) { strike = easeOut((k - 0.07) / 0.06); h = lerpV(back, hit, strike); }
    else if (k < 0.19) { strike = 1; h = hit; }
    else { strike = 1 - ease((k - 0.19) / 0.15); h = lerpV(guard, hit, strike); }
    H[i] = h; H[1 - i] = v3(4.5, -19.5, -3.2 * sgn);
    P.fist[i] = 1 + strike * 0.4;
    P.lean = 0.1 + strike * 0.22 - (k < 0.07 ? 0.08 : 0);
    P.eyes = 'squint'; P.mouth = strike > 0.5 ? 0.7 : 0;
    P.prop = null;
  }
  // flinch
  if (a.hitT > 0) {
    const h = easeOut(a.hitT);
    P.lean -= 0.32 * h; P.headF -= 2 * h; P.headDy += 1 * h; P.crouch += 1.4 * h;
    P.eyes = 'squint'; P.mouth = 0.6 * h;
    H[0] = lerpV(H[0], v3(3, -20, 4), h * 0.6); H[1] = lerpV(H[1], v3(3, -20, -4), h * 0.6);
  }
  if (p.carry) { H[0] = v3(6, -13, 5); H[1] = v3(6, -13, -5); P.prop = box; }
  return P;
}

function applyAction(P: Pose, act: string, T: number, p: Person, bw: number) {
  const H = P.hands, F = P.feet;
  const cy = CYCLE[act];
  const k = cy ? (T / cy[0]) % 1 : 0;
  switch (act) {
    case 'dig': case 'garden': {
      const g = act === 'garden';
      const up = v3(g ? 5 : 3, g ? -15 : -22, 2), down = v3(g ? 10 : 10, g ? -4 : -5, 2);
      let h: V3;
      if (k < 0.55) h = lerpV(down, up, ease(k / 0.55));
      else if (k < 0.66) h = lerpV(up, down, easeIn((k - 0.55) / 0.11));
      else h = [down[0] - Math.sin((k - 0.66) * 30) * 0.8, down[1], down[2]];
      H[0] = h; H[1] = [h[0] - 3, h[1] - 3.5, -2];
      P.crouch = g ? 5 : 3; P.lean = (g ? 0.45 : 0.3) + (k > 0.55 && k < 0.75 ? 0.12 : 0);
      F[0] = v3(3, -1.5, 3 * bw); F[1] = v3(-3, -1.5, -3 * bw);
      P.eyes = k > 0.55 && k < 0.8 ? 'squint' : P.eyes;
      P.prop = g ? trowel : digTool;
      break;
    }
    case 'lift': {
      let y: number;
      if (k < 0.36) y = -13 - 24 * easeOut(k / 0.36);
      else if (k < 0.56) y = -37 + Math.sin(T * 40) * 0.5;
      else if (k < 0.86) y = -37 + 24 * ease((k - 0.56) / 0.3);
      else y = -13;
      H[0] = v3(1.5, y, 9); H[1] = v3(1.5, y, -9);
      F[0] = v3(0, -1.5, 4.6 * bw); F[1] = v3(0, -1.5, -4.6 * bw);
      P.crouch = k < 0.08 || k > 0.9 ? 1.5 : 0;
      P.eyes = y < -30 ? 'squint' : P.eyes; P.mouth = y < -33 ? 0.5 : 0;
      P.breath = 0.5 + Math.sin(T * 3) * 0.5;
      P.prop = barbell; P.propTop = true;
      break;
    }
    case 'hammer': case 'craft': {
      const up = v3(1.5, -29, 5.5), down = v3(9.5, -11, 3);
      let h: V3;
      if (k < 0.45) h = lerpV(down, up, easeOut(k / 0.45));
      else if (k < 0.58) h = lerpV(up, down, easeIn((k - 0.45) / 0.13));
      else h = down;
      H[0] = h; H[1] = v3(9, -10.5, -3);
      P.lean = 0.15; P.headDy = 0.8;
      P.prop = act === 'craft' ? tinker : hammerProp;
      if (act === 'craft') { H[0] = v3(8 + Math.sin(T * 9) * 1.2, -13 + Math.cos(T * 11), 2.5); H[1] = v3(8, -12.5, -2.5); }
      break;
    }
    case 'fold': {
      const s = Math.sin(k * PI * 2) * 0.5 + 0.5; // spread 0..1
      H[0] = v3(6, -14 - s * 6, 2 + s * 8); H[1] = v3(6, -14 - s * 6, -2 - s * 8);
      P.prop = sheet; P.headDy = 0.6;
      break;
    }
    case 'stir': {
      const w = T * 5;
      H[0] = v3(8 + Math.cos(w) * 2.4, -11, 1.5 + Math.sin(w) * 2); H[1] = v3(8.5, -9.5, -4.5);
      P.prop = pot; P.headDy = 0.8; P.lean = 0.1;
      break;
    }
    case 'shelve': {
      const u = Math.sin((T / 2.4) * PI * 2) * 0.5 + 0.5;
      H[0] = lerpV(v3(5, -13, 3), v3(6, -31, 3), ease(u)); H[1] = v3(5, -12, -3);
      P.prop = books; P.look = 0;
      break;
    }
    case 'eat': case 'sit': {
      let sp: V3;
      const bowl = v3(7, -11, -2.5), mouth = v3(3.5, -22, 0);
      if (k < 0.3) sp = lerpV(v3(7, -12, 0.5), v3(6.5, -11.5, 0.5), Math.sin(k * 30) * 0.5 + 0.5);
      else if (k < 0.5) sp = lerpV(v3(7, -12, 0.5), mouth, ease((k - 0.3) / 0.2));
      else if (k < 0.7) sp = mouth;
      else sp = lerpV(mouth, v3(7, -12, 0.5), ease((k - 0.7) / 0.3));
      H[0] = sp; H[1] = bowl;
      if (k > 0.5 && k < 0.75) { P.headDy = Math.sin(T * 16) * 0.4; P.mouth = 0.3; }
      P.prop = bowlSpoon;
      if (act === 'sit') {
        P.seated = true; P.crouch = 4; P.sway = 0;
        F[0] = v3(5.5, -1.5, 3 * bw); F[1] = v3(5.5, -1.5, -3 * bw);
      }
      break;
    }
    case 'tray': {
      H[0] = v3(7, -12, 5); H[1] = v3(7, -12, -5);
      P.prop = tray; P.look = Math.sin(T * 0.7 + P.seed) * 0.8;
      break;
    }
    case 'read': {
      const flip = (T % 5.5) > 5 ? Math.sin(((T % 5.5) - 5) / 0.5 * PI) : 0;
      H[0] = v3(7, -15 - flip * 3, 4 - flip * 3); H[1] = v3(7, -15, -4);
      P.headDy = 1.2; P.prop = openBook;
      if (P.eyes === 'open' && Math.sin(T * 1.3) > 0.2) P.look = Math.sin(T * 3.2) * 0.6;
      break;
    }
    case 'search': {
      const w = T * 10;
      H[0] = v3(10 + Math.sin(w) * 2, -9 + Math.cos(w) * 2, 2); H[1] = v3(10 - Math.sin(w + 1.3) * 2, -9 - Math.cos(w + 1.3) * 1.5, -2.5);
      P.lean = 0.35; P.crouch = 2; P.look = Math.sin(T * 0.9) > 0.85 ? Math.sin(T * 7) : 0;
      break;
    }
    case 'pick': {
      const jig = (T % 1.3) > 1 ? Math.sin(T * 40) * 0.8 : Math.sin(T * 25) * 0.25;
      H[0] = v3(8.5, -15.5 + jig, 1); H[1] = v3(8, -14, -1.5);
      P.lean = 0.22; P.crouch = 3; P.headF = 1; P.headDy = 1; P.eyes = 'squint';
      P.prop = lockpick;
      break;
    }
    case 'shower': {
      const w = T * 9;
      H[0] = v3(1.5, -31 + Math.sin(w) * 1.5, 4.5); H[1] = v3(1.5, -31 + Math.cos(w) * 1.5, -4.5);
      P.eyes = 'closed'; P.headDy = Math.sin(w) * 0.3;
      break;
    }
    case 'cut': {
      const sq = Math.sin(k * PI * 2) * 0.5 + 0.5;
      H[0] = v3(9, -15 - sq * 2, 2 - sq * 1.5); H[1] = v3(9, -13 + sq * 2, -2 + sq * 1.5);
      P.crouch = 2; P.lean = 0.2; P.eyes = sq > 0.7 ? 'squint' : P.eyes; P.prop = cutters;
      break;
    }
    case 'throw': {
      const w = T * 9;
      H[0] = v3(Math.cos(w) * 3, -34 + Math.sin(w) * 1.5, 4); H[1] = v3(3, -12, -4);
      P.prop = (ctx, PP, pr) => grapple(ctx, PP, pr, w); P.propTop = true;
      break;
    }
    case 'hoops': {
      const kk = (T / 1.3) % 1;
      if (kk < 0.5) { const j = Math.sin(kk / 0.5 * PI); P.jump = j * 7; H[0] = v3(3, -24 - j * 12, 2.5); H[1] = v3(3, -24 - j * 12, -2.5); P.crouch = kk < 0.08 ? 2 : 0; }
      else { const b = Math.abs(Math.sin((kk - 0.5) * 2 * PI * 2)); H[0] = v3(6, -9 - b * 0.5, 3.5); H[1] = v3(1, -6, -tw(bw) / 2 - 0.5); P.crouch = 1; }
      P.prop = (ctx, PP, pr) => ball(ctx, PP, pr, kk); P.propTop = true;
      break;
    }
    case 'phone': {
      H[0] = v3(0.5, -24.5, 6.5); H[1] = v3(-1, -9.5, -tw(bw) / 2 - 1.5);
      P.prop = handset; P.propTop = true; P.mouth = Math.sin(T * 7) > 0.3 ? 0.4 : 0; P.look = Math.sin(T * 0.6) * 0.7;
      break;
    }
    case 'pills': {
      const kk = (T / 1.5) % 1;
      H[0] = kk > 0.4 && kk < 0.75 ? v3(3.5, -22, 0) : v3(6, -12, 2);
      break;
    }
    case 'crossed': { H[0] = v3(4, -13, -3.5); H[1] = v3(4.5, -12, 3.5); P.look = Math.sin(T * 0.5 + P.seed) * 0.8; break; }
  }
}
const tw = (bw: number) => 16 * bw;

// ───────────────────────── props ─────────────────────────
function line(ctx: CanvasRenderingContext2D, a: [number, number], b: [number, number], w: number, c: string) {
  ctx.strokeStyle = C(c); ctx.lineWidth = w; ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke();
}
function dot(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, c: string) { ctx.fillStyle = C(c); ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill(); }
const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];

const digTool: PropFn = (ctx, P, pr) => {
  const R = P.hands[0], L = P.hands[1];
  const dx = R[0] - L[0], dy = R[1] - L[1], n = Math.hypot(dx, dy) || 1;
  const tip: V3 = [R[0] + dx / n * 7, R[1] + dy / n * 7, R[2]];
  line(ctx, pr(L), pr(tip), 1.6, '#8a8f94');
  const t = pr(tip); ctx.fillStyle = C('#b9c0c5'); ctx.beginPath(); ctx.ellipse(t[0], t[1], 2.2, 1.5, Math.atan2(dy, dx), 0, 7); ctx.fill();
};
const trowel: PropFn = (ctx, P, pr) => {
  const R = P.hands[0];
  const tip: V3 = [R[0] + 3, R[1] + 3, R[2]];
  line(ctx, pr(R), pr(tip), 1.4, '#7a5a3a'); const t = pr(tip); dot(ctx, t[0], t[1], 1.6, '#9aa2a8');
};
const barbell: PropFn = (ctx, P, pr) => {
  const r = pr(P.hands[0]), l = pr(P.hands[1]);
  const y = (r[1] + l[1]) / 2, x0 = Math.min(r[0], l[0]) - 7, x1 = Math.max(r[0], l[0]) + 7;
  line(ctx, [x0, y], [x1, y], 1.6, '#9aa3a8');
  ctx.fillStyle = C('#1d1f21');
  ctx.beginPath(); ctx.roundRect(x0 - 1, y - 5.5, 3.4, 11, 1); ctx.roundRect(x1 - 2.4, y - 5.5, 3.4, 11, 1); ctx.fill();
  ctx.fillStyle = C('#3a3f44'); ctx.fillRect(x0 + 2.4, y - 3.5, 1.6, 7); ctx.fillRect(x1 - 4, y - 3.5, 1.6, 7);
};
const hammerProp: PropFn = (ctx, P, pr) => {
  const R = P.hands[0];
  const u = clamp((R[0] - 1.5) / 8, 0, 1); // 0 raised .. 1 struck
  const ang = -2.1 + u * 2.3;
  const head: V3 = [R[0] + Math.cos(ang) * 6.5, R[1] + Math.sin(ang) * 6.5, R[2]];
  const a = pr(R), b = pr(head);
  line(ctx, a, b, 1.7, '#7a5a3a');
  ctx.save(); ctx.translate(b[0], b[1]); ctx.rotate(Math.atan2(b[1] - a[1], b[0] - a[0]) + PI / 2);
  ctx.fillStyle = C('#5a6066'); ctx.fillRect(-2.6, -1.6, 5.2, 3.2); ctx.fillStyle = C('#8b9499'); ctx.fillRect(-2.6, -1.6, 5.2, 1);
  ctx.restore();
  const w = pr(P.hands[1]); ctx.fillStyle = C('#7f878c'); ctx.fillRect(w[0] - 3, w[1] - 1, 6, 2);
};
const tinker: PropFn = (ctx, P, pr) => {
  const r = pr(P.hands[0]), l = pr(P.hands[1]);
  const cx = (r[0] + l[0]) / 2, cy = (r[1] + l[1]) / 2;
  ctx.fillStyle = C('#6b7378'); ctx.fillRect(cx - 3, cy - 1.5, 6, 3);
  line(ctx, [cx - 2, cy], [cx + 3, cy - 3], 0.8, '#c9873a');
};
const sheet: PropFn = (ctx, P, pr) => {
  const r = pr(P.hands[0]), l = pr(P.hands[1]);
  const span = Math.abs(r[0] - l[0]), droop = 4 + span * 0.35;
  ctx.fillStyle = C('#e6e8ea');
  ctx.beginPath(); ctx.moveTo(l[0], l[1]); ctx.lineTo(r[0], r[1]);
  ctx.lineTo(r[0], r[1] + droop); ctx.quadraticCurveTo((l[0] + r[0]) / 2, r[1] + droop + 3, l[0], l[1] + droop); ctx.closePath(); ctx.fill();
  ctx.fillStyle = C('#c5cbd0'); ctx.fillRect(Math.min(l[0], r[0]), Math.min(l[1], r[1]) + droop * 0.5, span, 1);
};
const pot: PropFn = (ctx, P, pr) => {
  const c = pr(v3(9, -8.5, -1));
  ctx.fillStyle = C('#2f3336'); ctx.beginPath(); ctx.roundRect(c[0] - 6.5, c[1] - 1, 13, 5, [0, 0, 3, 3]); ctx.fill();
  ctx.fillStyle = C('#4a5055'); ctx.beginPath(); ctx.ellipse(c[0], c[1] - 1, 6.5, 3, 0, 0, 7); ctx.fill();
  ctx.fillStyle = C('#c29a55'); ctx.beginPath(); ctx.ellipse(c[0], c[1] - 1.2, 5.2, 2.2, 0, 0, 7); ctx.fill();
  line(ctx, pr(P.hands[0]), [c[0] + (pr(P.hands[0])[0] - c[0]) * 0.3, c[1]], 1.3, '#9aa2a8');
};
const books: PropFn = (ctx, P, pr) => {
  const r = pr(P.hands[0]), l = pr(P.hands[1]);
  const hue = ['#8f3b2e', '#2e5a8f', '#3f7a3a', '#7a5a2e'][Math.floor(P.seed * 3) % 4];
  ctx.fillStyle = C(hue); ctx.fillRect(r[0] - 1.5, r[1] - 4, 3, 5);
  ctx.fillStyle = C('#5a3a2a'); ctx.fillRect(l[0] - 3, l[1] - 2, 6, 2); ctx.fillStyle = C('#2e4a6a'); ctx.fillRect(l[0] - 3, l[1] - 4, 6, 2);
};
const bowlSpoon: PropFn = (ctx, P, pr) => {
  const b = pr(P.hands[1]), s = pr(P.hands[0]);
  ctx.fillStyle = C('#c3c9cc'); ctx.beginPath(); ctx.ellipse(b[0], b[1] + 0.5, 3.6, 2.1, 0, 0, 7); ctx.fill();
  ctx.fillStyle = C('#b9854a'); ctx.beginPath(); ctx.ellipse(b[0], b[1], 2.6, 1.2, 0, 0, 7); ctx.fill();
  line(ctx, [s[0] - 0.5, s[1] + 1.5], [s[0] + 1.2, s[1] - 1.8], 0.9, '#d8dde0');
};
const tray: PropFn = (ctx, P, pr) => {
  const r = pr(P.hands[0]), l = pr(P.hands[1]);
  const x0 = Math.min(r[0], l[0]) - 1, w = Math.abs(r[0] - l[0]) + 2, y = (r[1] + l[1]) / 2;
  ctx.fillStyle = C('#9aa3a8'); ctx.fillRect(x0, y - 3, w, 5);
  ctx.fillStyle = C('#c2924c'); ctx.beginPath(); ctx.arc(x0 + w * 0.3, y - 0.5, 1.6, 0, 7); ctx.fill();
  ctx.fillStyle = C('#e6e0cc'); ctx.fillRect(x0 + w * 0.55, y - 2, 3, 2.5);
};
const openBook: PropFn = (ctx, P, pr) => {
  const r = pr(P.hands[1]), l = pr(P.hands[0]);
  const cx = (r[0] + l[0]) / 2, cy = (r[1] + l[1]) / 2;
  const cover = ['#7a2e2a', '#2a4a7a', '#3a5a2a', '#5a3a6a'][Math.floor(P.seed * 3) % 4];
  if (P.face >= 2) { ctx.save(); ctx.translate(cx, cy); ctx.rotate(-0.5); ctx.fillStyle = C(cover); ctx.fillRect(-1.5, -4, 3, 8); ctx.fillStyle = C('#ece6d6'); ctx.fillRect(-0.5, -3.5, 2, 7); ctx.restore(); return; }
  ctx.fillStyle = C(cover); ctx.fillRect(cx - 6.5, cy - 3.8, 13, 7.6);
  ctx.fillStyle = C('#ece6d6'); ctx.fillRect(cx - 6, cy - 3.3, 5.6, 6.6); ctx.fillRect(cx + 0.4, cy - 3.3, 5.6, 6.6);
  ctx.fillStyle = C('rgba(60,50,40,0.35)'); for (let i = 0; i < 3; i++) { ctx.fillRect(cx - 5, cy - 2 + i * 1.8, 4, 0.6); ctx.fillRect(cx + 1.2, cy - 2 + i * 1.8, 4, 0.6); }
};
const lockpick: PropFn = (ctx, P, pr) => {
  const R = P.hands[0], L = P.hands[1];
  line(ctx, pr(R), pr(add(R, v3(4.5, -0.5, 0))), 0.8, '#d5dbe0');
  line(ctx, pr(L), pr(add(L, v3(3.5, 1, 0))), 0.9, '#aab2b8');
};
const cutters: PropFn = (ctx, P, pr) => {
  const jaw = pr(v3(15, -14, 0));
  line(ctx, pr(P.hands[0]), jaw, 1.6, '#b0392b'); line(ctx, pr(P.hands[1]), jaw, 1.6, '#b0392b');
  dot(ctx, jaw[0], jaw[1], 1.6, '#8b9499');
};
function grapple(ctx: CanvasRenderingContext2D, P: Pose, pr: Proj, w: number) {
  const R = P.hands[0];
  const hook: V3 = [R[0] + Math.cos(w) * 10, R[1] - 3, R[2] + Math.sin(w) * 10];
  const a = pr(R), b = pr(hook);
  line(ctx, a, b, 0.9, '#c8b48a');
  ctx.strokeStyle = C('#9aa2a8'); ctx.lineWidth = 1.3; ctx.beginPath(); ctx.arc(b[0], b[1], 2, 0.3, PI * 1.4); ctx.stroke();
}
function ball(ctx: CanvasRenderingContext2D, P: Pose, pr: Proj, kk: number) {
  let b: [number, number];
  if (kk < 0.5) { const r = pr(P.hands[0]), l = pr(P.hands[1]); b = [(r[0] + l[0]) / 2, (r[1] + l[1]) / 2 - 3]; }
  else { const r = pr(P.hands[0]); const u = Math.abs(Math.sin((kk - 0.5) * 2 * PI * 2)); b = [r[0], r[1] + 3 + (1 - u) * 6]; }
  dot(ctx, b[0], b[1], 3.2, '#d9692b');
  ctx.strokeStyle = C('#5a2a10'); ctx.lineWidth = 0.5; ctx.beginPath(); ctx.moveTo(b[0] - 3, b[1]); ctx.lineTo(b[0] + 3, b[1]); ctx.moveTo(b[0], b[1] - 3); ctx.lineTo(b[0], b[1] + 3); ctx.stroke();
}
const handset: PropFn = (ctx, P, pr) => { const r = pr(P.hands[0]); ctx.fillStyle = C('#202326'); ctx.beginPath(); ctx.roundRect(r[0] - 1.4, r[1] - 4, 2.8, 7, 1.2); ctx.fill(); };
const torch: PropFn = (ctx, P, pr) => {
  const R = P.hands[0];
  const a = pr(R), b = pr(add(R, v3(5.5, -0.5, 0)));
  line(ctx, a, b, 2.4, '#2a2d30');
  ctx.fillStyle = '#fff6c8'; ctx.beginPath(); ctx.arc(b[0], b[1], 1.5, 0, 7); ctx.fill();
};
function radio(ctx: CanvasRenderingContext2D, P: Pose, pr: Proj) {
  const l = pr(P.hands[1]);
  ctx.fillStyle = C('#15181b'); ctx.fillRect(l[0] - 1.5, l[1] - 3.5, 3, 5);
  line(ctx, [l[0] + 1, l[1] - 3.5], [l[0] + 1, l[1] - 6.5], 0.7, '#15181b');
  if (Math.sin(P.t * 14) > 0) { ctx.fillStyle = '#ff3b2f'; ctx.fillRect(l[0] - 0.8, l[1] - 3, 1, 1); }
}
const box: PropFn = (ctx, P, pr) => { const r = pr(P.hands[0]), l = pr(P.hands[1]); const x = Math.min(r[0], l[0]); ctx.fillStyle = C('#d5d9dc'); ctx.beginPath(); ctx.roundRect(x - 1, Math.min(r[1], l[1]) - 5, Math.abs(r[0] - l[0]) + 2, 8, 2); ctx.fill(); };

// ───────────────────────── rig drawing ─────────────────────────
/** Two-bone limb with a simple analytic IK joint. */
function limb(ctx: CanvasRenderingContext2D, a: [number, number], b: [number, number], seg: number, hx: number, hy: number, w: number, color: string) {
  const dx = b[0] - a[0], dy = b[1] - a[1], d = Math.hypot(dx, dy);
  ctx.strokeStyle = color; ctx.lineWidth = w;
  ctx.beginPath(); ctx.moveTo(a[0], a[1]);
  if (d < seg * 2 - 0.3 && d > 0.01) {
    const h = Math.sqrt(seg * seg - (d / 2) * (d / 2));
    let px = -dy / d, py = dx / d;
    if (px * hx + py * hy < 0) { px = -px; py = -py; }
    ctx.lineTo(a[0] + dx / 2 + px * h, a[1] + dy / 2 + py * h);
  }
  ctx.lineTo(b[0], b[1]); ctx.stroke();
}

function drawRig(ctx: CanvasRenderingContext2D, ap: Appearance, x: number, y: number, P: Pose) {
  const o = OUTFIT[ap.outfit];
  const bw = BUILD_W[ap.build] ?? 1;
  const face = P.face, side = face >= 2, mir = face === 2 ? -1 : 1;
  const pr: Proj = side ? (v) => [v[0], v[1] + v[2] * mir * 0.22] : face === 0 ? (v) => [-v[2] + P.sway, v[1] + v[0] * 0.5] : (v) => [v[2] + P.sway, v[1] - v[0] * 0.5];
  ctx.save();
  ctx.translate(x, y);
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  if (!P.noShadow) {
    const js = 1 - Math.min(0.35, P.jump / 20);
    ctx.fillStyle = 'rgba(0,0,0,0.3)'; ctx.beginPath(); ctx.ellipse(0, 0, 10 * bw * js, 4.5 * js, 0, 0, 7); ctx.fill();
  }
  if (P.jump) ctx.translate(0, -P.jump);
  if (mir < 0) ctx.scale(-1, 1);
  const legC = C(o.legs), legFar = sh(o.legs, -0.2);
  const hipY = -7 + P.crouch + P.bob * 0.5;
  if (P.seated) { // stool
    ctx.fillStyle = C('#4a3526'); ctx.fillRect(-6, hipY + 1, 12, 2.6);
    ctx.fillStyle = C('#33251a'); ctx.fillRect(-5, hipY + 3.6, 1.6, 4); ctx.fillRect(3.4, hipY + 3.6, 1.6, 4);
  }
  // legs
  const legs: [V3, V3, boolean][] = [[v3(0, hipY, 3 * bw), P.feet[0], true], [v3(0, hipY, -3 * bw), P.feet[1], false]];
  if (side) legs.sort((A, B) => A[0][2] * mir - B[0][2] * mir); // far leg first
  const kneeH: [number, number] = side ? [1, -0.3] : face === 0 ? [0, 1] : [0, -1];
  for (const [hip, foot] of legs) {
    const far = side && hip[2] * mir < 0;
    const a = pr(hip), b = pr(foot);
    limb(ctx, a, b, 3.3, kneeH[0], kneeH[1], 5 * Math.min(1.1, bw), far ? legFar : legC);
    ctx.fillStyle = C('#1d1b1a');
    if (side) { ctx.beginPath(); ctx.roundRect(b[0] - 2.4, b[1] - 0.6, 6, 2.8, 1); ctx.fill(); }
    else { ctx.beginPath(); ctx.roundRect(b[0] - 2.6, b[1] - 0.6, 5.2, 2.6, 1); ctx.fill(); }
  }

  // upper body
  ctx.save();
  const tW = (side ? 12.5 : 16) * bw, th = 14 + P.breath * 0.35;
  const ty = -19 + P.crouch + P.bob - P.breath * 0.35;
  if (side) { ctx.translate(0, hipY); ctx.rotate(P.lean); ctx.translate(0, -hipY); }
  else ctx.translate(0, P.lean * (face === 0 ? 2.5 : 1.5));
  const shY = ty + 3.5;
  const sx = side ? 1.5 : tW / 2 - 2;
  const shoulders: V3[] = [v3(0, shY, sx), v3(0, shY, -sx)];
  const armC = sh(o.body, -0.12), armFar = sh(o.body, -0.28);
  const skin = C(ap.skin);
  type Layer = 0 | 1 | 2; // behind torso, over torso, over head
  const layerOf = (h: V3, s: number): Layer => {
    if (side) return s * mir < 0 ? 0 : h[1] < ty - 1 && h[0] > 1 ? 2 : 1;
    if (face === 0) return h[0] < -1.5 ? 0 : h[1] < ty - 1 && Math.abs(h[2]) < 7 ? 2 : 1;
    return h[0] > 1.5 && h[1] > ty - 6 ? 0 : 1;
  };
  const layers = [layerOf(P.hands[0], 1), layerOf(P.hands[1], -1)];
  const propLayer: Layer = P.propBack ? 0 : P.propTop ? (face === 1 ? 1 : 2) : layers[0] === 0 && face !== 0 ? 0 : layers[0];
  const drawArm = (i: number) => {
    const s = shoulders[i], h = P.hands[i];
    const a = pr(s), b = pr(h);
    const far = side ? s[2] * mir < 0 : layers[i] === 0;
    const hint: [number, number] = side ? [-1, 0.45] : [Math.sign(a[0] - P.sway) || 1, 0.5];
    limb(ctx, a, b, 6.2, hint[0], hint[1], 4.5, far ? armFar : armC);
    dot(ctx, b[0], b[1], 2.3 * P.fist[i], ap.skin);
  };
  const pass = (L: Layer) => {
    for (let i = 0; i < 2; i++) if (layers[i] === L) drawArm(i);
    if (P.prop && propLayer === L) P.prop(ctx, P, pr);
  };
  pass(0);
  // torso
  const tx = side ? -tW / 2 + 0.5 : -tW / 2 + P.sway;
  ctx.fillStyle = C(o.body); ctx.beginPath(); ctx.roundRect(tx, ty, tW, th, 5); ctx.fill();
  ctx.fillStyle = 'rgba(0,0,0,0.16)'; ctx.beginPath(); ctx.roundRect(tx, ty + th * 0.58, tW, th * 0.42, [0, 0, 5, 5]); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.13)'; ctx.fillRect(tx + 3, ty + 1, tW - 6, 1.5);
  drawOutfit(ctx, ap, o, face, tx, ty, tW, th);
  pass(1);
  // head
  const hc = pr(v3(P.headF + (side ? 0.6 : 0), ty - 7 + P.headDy, 0));
  const hx = hc[0], hy = hc[1], hr = 7.5;
  ctx.fillStyle = sh(ap.skin, -0.1); ctx.fillRect(hx - 2.5, ty - 2, 5, 3);
  drawHead(ctx, ap, face, hx, hy, hr, P);
  pass(2);
  ctx.restore();
  ctx.restore();
}

function drawOutfit(ctx: CanvasRenderingContext2D, ap: Appearance, o: { body: string; legs: string; trim: string }, face: Face, tx: number, ty: number, tW: number, th: number) {
  const side = face >= 2;
  if (ap.outfit === 'inmate') {
    if (face === 0) {
      ctx.fillStyle = sh(o.body, -0.2); ctx.beginPath(); ctx.moveTo(tx + tW / 2 - 3, ty); ctx.lineTo(tx + tW / 2, ty + 3.5); ctx.lineTo(tx + tW / 2 + 3, ty); ctx.fill();
      ctx.fillStyle = C(o.trim); ctx.fillRect(tx + 3, ty + 4.5, 5, 3);
    }
    else if (face === 1) { ctx.fillStyle = 'rgba(255,255,255,0.22)'; ctx.fillRect(tx + tW / 2 - 4, ty + 3, 8, 5); }
    else { ctx.fillStyle = sh(o.body, -0.2); ctx.fillRect(tx + tW - 3, ty + 1, 2, 4); }
  } else if (isUniform(ap.outfit)) {
    ctx.fillStyle = C('#111'); ctx.fillRect(tx, ty + th - 4, tW, 2.5);
    if (face !== 1) { ctx.fillStyle = C(o.trim); ctx.beginPath(); ctx.arc(side ? tx + tW - 3.5 : tx + tW / 2 + 3, ty + 5, 1.8, 0, 7); ctx.fill(); }
    if (face === 0) { ctx.fillStyle = C('#d8dde4'); ctx.beginPath(); ctx.moveTo(tx + tW / 2 - 2.5, ty); ctx.lineTo(tx + tW / 2, ty + 3); ctx.lineTo(tx + tW / 2 + 2.5, ty); ctx.fill(); }
    if (side) { ctx.fillStyle = C('#15181b'); ctx.fillRect(tx + 1, ty + th - 6, 3, 4); } // holster/radio pouch
  } else if (ap.outfit === 'nurse') {
    if (face === 0) { ctx.fillStyle = C('#c0392b'); ctx.fillRect(tx + tW / 2 - 1, ty + 3, 2, 6); ctx.fillRect(tx + tW / 2 - 3, ty + 5, 6, 2); }
  } else if (ap.outfit === 'warden') {
    if (face === 0) { const cx = tx + tW / 2; ctx.fillStyle = C('#ddd'); ctx.beginPath(); ctx.moveTo(cx - 3, ty); ctx.lineTo(cx, ty + 6); ctx.lineTo(cx + 3, ty); ctx.fill(); ctx.fillStyle = C(o.trim); ctx.fillRect(cx - 1, ty + 2, 2, 8); }
  }
}

function drawHead(ctx: CanvasRenderingContext2D, ap: Appearance, face: Face, hx: number, hy: number, hr: number, P: Pose) {
  const side = face >= 2;
  ctx.fillStyle = C(ap.skin);
  ctx.beginPath(); ctx.arc(hx, hy, hr, 0, PI * 2); ctx.fill();
  ctx.fillStyle = 'rgba(0,0,0,0.1)'; ctx.beginPath(); ctx.arc(hx, hy, hr, 0.2, PI - 0.2); ctx.fill();
  if (side) { ctx.fillStyle = sh(ap.skin, -0.14); ctx.beginPath(); ctx.ellipse(hx - 1.2, hy + 0.8, 1.6, 2.2, 0, 0, 7); ctx.fill(); }
  if (face !== 1) {
    const ex = face === 0 ? P.look * 1.1 : 3 + P.look * 0.5;
    const eye = (x: number) => {
      ctx.fillStyle = C('#1b1411');
      if (P.eyes === 'closed') ctx.fillRect(x - 0.1, hy + 1.6, 2, 0.7);
      else if (P.eyes === 'squint') ctx.fillRect(x - 0.1, hy + 1.1, 2, 1.1);
      else if (P.eyes === 'x') { ctx.strokeStyle = C('#1b1411'); ctx.lineWidth = 0.7; ctx.beginPath(); ctx.moveTo(x, hy + 0.4); ctx.lineTo(x + 2, hy + 2.4); ctx.moveTo(x + 2, hy + 0.4); ctx.lineTo(x, hy + 2.4); ctx.stroke(); }
      else ctx.fillRect(x, hy + 0.5, 1.8, 2);
    };
    if (face === 0) { eye(hx - 3.2 + ex); eye(hx + 1.4 + ex); } else eye(hx + ex + 0.5);
    const mx = face === 0 ? hx + ex * 0.5 : hx + 4.2;
    if (ap.facial === 2) { ctx.fillStyle = C(ap.hairColor); ctx.beginPath(); ctx.arc(hx + (face === 0 ? 0 : 1.8), hy + 3.5, 5, 0, PI); ctx.fill(); }
    else if (ap.facial === 1) { ctx.fillStyle = 'rgba(40,30,25,0.25)'; ctx.beginPath(); ctx.arc(hx + (face === 0 ? 0 : 1.8), hy + 3, 5.5, 0.1, PI - 0.1); ctx.fill(); }
    else if (ap.facial === 3) { ctx.fillStyle = C(ap.hairColor); ctx.fillRect(mx - (face === 0 ? 3 : 2), hy + 3.6, face === 0 ? 6 : 3.5, 1.5); }
    else if (ap.facial === 4) { ctx.fillStyle = C(ap.hairColor); ctx.fillRect(mx - 1.5, hy + 4.5, 3, 3); }
    if (P.mouth > 0.05) { ctx.fillStyle = C('#3a1c18'); ctx.beginPath(); ctx.ellipse(mx, hy + 4.6, face === 0 ? 1.4 : 0.9, 0.5 + P.mouth * 1.1, 0, 0, 7); ctx.fill(); }
    if (ap.mark === 4) { ctx.strokeStyle = C('#222'); ctx.lineWidth = 0.9; if (face === 0) { ctx.strokeRect(hx - 4.2 + ex, hy - 0.2, 3.4, 3); ctx.strokeRect(hx + 0.8 + ex, hy - 0.2, 3.4, 3); } else ctx.strokeRect(hx + ex - 1.2, hy - 0.2, 3.4, 3); }
  }
  if (isUniform(ap.outfit)) {
    ctx.fillStyle = C(ap.outfit === 'captain' ? '#14192a' : '#1b2438');
    ctx.beginPath(); ctx.arc(hx, hy - 1.5, hr + 0.6, PI, 0); ctx.fill();
    ctx.fillStyle = C('#0d1220');
    if (face === 0) ctx.fillRect(hx - 7, hy - 2, 14, 2.5);
    else if (side) ctx.fillRect(hx + 2, hy - 2, 8, 2.5);
    ctx.fillStyle = C(OUTFIT[ap.outfit].trim); ctx.fillRect(hx - 1.5 + (side ? 2 : 0), hy - 6, 3, 2);
  } else drawHairTop(ctx, ap, hx, hy, hr, side ? 3 : face);
}

// ───────────────────────── lying down ─────────────────────────
function drawSleeper(ctx: CanvasRenderingContext2D, ap: Appearance, cx: number, headY: number, len: number, blanket: string, t: number, seed: number) {
  const br = Math.sin(t * 1.5 + seed) * 0.5 + 0.5;
  const o = OUTFIT[ap.outfit];
  // head on the pillow
  ctx.fillStyle = C(ap.skin); ctx.beginPath(); ctx.arc(cx, headY, 6.3, 0, 7); ctx.fill();
  drawHairTop(ctx, ap, cx, headY, 6.3, 0);
  ctx.fillStyle = C('#1b1411'); ctx.fillRect(cx - 3, headY + 1.6, 1.9, 0.7); ctx.fillRect(cx + 1.1, headY + 1.6, 1.9, 0.7);
  if (ap.facial === 2) { ctx.fillStyle = C(ap.hairColor); ctx.beginPath(); ctx.arc(cx, headY + 3.2, 4.5, 0, PI); ctx.fill(); }
  // blanket over the body, chest rising and falling
  const top = headY + 5.5;
  ctx.fillStyle = C(blanket); ctx.beginPath(); ctx.roundRect(cx - 10, top, 20, len, [3, 3, 5, 5]); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.10)'; ctx.beginPath(); ctx.ellipse(cx, top + 7, 7.5, 3.5 + br * 1.1, 0, 0, 7); ctx.fill();
  ctx.fillStyle = 'rgba(0,0,0,0.16)'; ctx.beginPath(); ctx.ellipse(cx - 2.5, top + len - 7, 2.6, 4, 0, 0, 7); ctx.ellipse(cx + 2.5, top + len - 7, 2.6, 4, 0, 0, 7); ctx.fill();
  ctx.fillStyle = 'rgba(0,0,0,0.12)'; ctx.fillRect(cx - 0.5, top + 14, 1, len - 20);
  ctx.fillStyle = C('#e7e3d8'); ctx.fillRect(cx - 10, top, 20, 3.2);
  // one arm resting over the covers
  ctx.strokeStyle = C(o.body); ctx.lineWidth = 4; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(cx + 7, top + 2); ctx.lineTo(cx + 4, top + 11 + br * 0.6); ctx.stroke();
  ctx.fillStyle = C(ap.skin); ctx.beginPath(); ctx.arc(cx + 2, top + 12.5 + br * 0.6, 2.1, 0, 7); ctx.fill();
}

function drawInBed(ctx: CanvasRenderingContext2D, p: Person, b: NonNullable<Anim['bed']>, t: number) {
  const X = b.x * TILE, Y = b.y * TILE;
  ctx.save();
  if (b.w > b.h) { // infirmary bed: pillow on the left
    ctx.translate(X + 13, Y + 3); ctx.rotate(-PI / 2);
    drawSleeper(ctx, p.ap, 0, 0, 38, '#9fc4d6', t, p.id);
  } else if (b.h >= 2 && b.upper) {
    drawSleeper(ctx, p.ap, X + 16, Y - 15.5, 32, '#5c6f86', t, p.id);
  } else {
    // lower bunk: the upper frame hides the head; show the covered body below it
    const hidden = b.h >= 2 ? Y + 27.5 : -1e9;
    ctx.beginPath(); ctx.rect(X, hidden, b.w * TILE, 80); ctx.clip();
    drawSleeper(ctx, p.ap, X + 16, Y + 5, b.h * TILE - 18, '#5c6f86', t, p.id);
  }
  ctx.restore();
  if (p.anim) { p.anim.hx = X + (b.w > b.h ? 13 : 16); p.anim.hy = b.w > b.h ? Y + 3 : b.upper ? Y - 15 : Y + 22; }
}

function drawFloored(ctx: CanvasRenderingContext2D, p: Person, a: Anim, x: number, y: number, t: number, ang: number, flat: number) {
  // shadow stretches as the body hits the floor
  ctx.fillStyle = 'rgba(0,0,0,0.3)';
  ctx.beginPath(); ctx.ellipse(Math.sin(ang) * 14, 0, 10 + flat * 8, 4.5, 0, 0, 7); ctx.fill();
  const P = basePose(0, t, p.id, BUILD_W[p.ap.build] ?? 1, 0, 0, 0);
  const tw = 16 * (BUILD_W[p.ap.build] ?? 1);
  P.hands = [v3(0, -6 - flat * 6, tw / 2 + 3 * flat), v3(1, -8 - flat * 2, -tw / 2 - 2 * flat)];
  P.feet = [v3(0, -1.5, 3.8), v3(0, -1.5, -3.2)];
  P.eyes = 'x'; P.noShadow = true; P.mouth = 0.4;
  ctx.save();
  ctx.translate(x, y); ctx.rotate(ang); ctx.scale(1, 1 - flat * 0.12);
  drawRig(ctx, p.ap, 0, 0, P);
  ctx.restore();
  const hx = x + Math.sin(ang) * 26, hy = y - Math.cos(ang) * 26;
  a.hx = hx; a.hy = hy;
  if (flat > 0.95 && p.ko > 0) { // dizzy stars
    for (let i = 0; i < 3; i++) {
      const w = t * 4 + i * 2.1;
      const sx = hx + Math.cos(w) * 8, sy = hy - 6 + Math.sin(w) * 3;
      ctx.fillStyle = Math.sin(w) > 0 ? '#ffe36b' : '#c9a83a';
      ctx.beginPath();
      for (let j = 0; j < 8; j++) { const r = j % 2 ? 0.8 : 2.2, q = j * PI / 4 + t * 3; ctx.lineTo(sx + Math.cos(q) * r, sy + Math.sin(q) * r); }
      ctx.fill();
    }
  }
}

/** Draw an in-world character using its animation state. */
export function drawActor(ctx: CanvasRenderingContext2D, p: Person, g: Game, t: number) {
  const a = p.anim;
  const flash = p === g.player ? Math.max(g.hitFlash, p.flash) : p.flash;
  if (!a) { drawPerson(ctx, p.ap, p.x, p.y, p.dir, p.moving ? p.walk : 0, { sleeping: p.sleeping, ko: p.ko > 0, flash }); return; }
  TINT_W = a.hitT > 0.8; TINT = TINT_W ? 0.75 : flash * 0.55;
  try {
    if ((p.sleeping || a.act === 'rest') && a.bed) { drawInBed(ctx, p, a.bed, t); return; }
    if (p.ko > 0 || a.riseT > 0) {
      const f = p.ko > 0 ? bounceOut(Math.max(0, a.koT) / 0.42) : ease(a.riseT / 0.45);
      drawFloored(ctx, p, a, p.x + a.ox, p.y + a.oy, t, a.koSide * PI / 2 * f, f);
      return;
    }
    const P = buildPose(p, a, g, t);
    let lx = 0, ly = 0;
    if (a.punchT > 0.07 && a.punchT < 0.3) { const s = a.punchT < 0.19 ? 1 : 1 - (a.punchT - 0.19) / 0.11; lx = Math.cos(p.dir) * 3.5 * s; ly = Math.sin(p.dir) * 2.5 * s; }
    if (a.act === 'sit') ly += a.face === 0 ? 7 : -9; // tuck seated diners against the table
    const x = p.x + a.ox + lx, y = p.y + a.oy + ly;
    drawRig(ctx, p.ap, x, y, P);
    a.hx = x; a.hy = y - 27 + P.crouch - P.jump;
  } finally { TINT = 0; TINT_W = false; }
}

/** Legacy entry point (character creator preview, fallback). (x,y) = feet; dir: radians, 0 = right. */
export function drawPerson(ctx: CanvasRenderingContext2D, ap: Appearance, x: number, y: number, dir: number, walk: number, opts: { sleeping?: boolean; ko?: boolean; flash?: number; carry?: boolean } = {}) {
  const bw = BUILD_W[ap.build] ?? 1;
  TINT = (opts.flash || 0) * 0.55; TINT_W = false;
  try {
    if (opts.sleeping || opts.ko) {
      ctx.save(); ctx.translate(x, y);
      ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.beginPath(); ctx.ellipse(0, 0, 16, 9, 0, 0, 7); ctx.fill();
      ctx.rotate(-PI / 2); ctx.translate(-14, 0);
      drawSleeper(ctx, ap, 0, 0, 26, '#5c6f86', performance.now() / 1000, 1);
      ctx.restore();
      return;
    }
    const c = Math.cos(dir), s = Math.sin(dir);
    const face: Face = Math.abs(c) > Math.abs(s) ? (c > 0 ? 3 : 2) : s > 0 ? 0 : 1;
    const P = basePose(face, performance.now() / 1000, 1, bw, walk ? 1 : 0, 0, walk);
    if (opts.carry) { P.hands = [v3(6, -13, 5), v3(6, -13, -5)]; P.prop = box; }
    drawRig(ctx, ap, x, y, P);
  } finally { TINT = 0; }
}

/** facing: 0 down, 1 up, 2 left, 3 right */
function drawHairTop(ctx: CanvasRenderingContext2D, ap: Appearance, x: number, y: number, r: number, facing: number) {
  const hc = C(ap.hairColor);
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
  if (st === 2) { ctx.fillStyle = sh(ap.hairColor, 0.25); ctx.fillRect(x - 3, y - r + 0.5, 6, 1.2); }
  if (st === 4 || st === 8) { ctx.fillStyle = hc; ctx.fillRect(x - r, y - 1, 3, 9); ctx.fillRect(x + r - 3, y - 1, 3, 9); if (facing === 1) ctx.fillRect(x - r, y, r * 2, 9); }
  if (st === 5) { ctx.beginPath(); ctx.arc(x + (facing === 2 ? 6 : facing === 3 ? -6 : 0), y + (facing <= 1 ? (facing === 1 ? 6 : -r) : 1), 2.8, 0, 7); ctx.fill(); }
  if (st === 8 && facing === 1) { ctx.strokeStyle = sh(ap.hairColor, -0.4); ctx.lineWidth = 0.8; for (let i = -2; i <= 2; i++) { ctx.beginPath(); ctx.moveTo(x + i * 2.5, y - r); ctx.lineTo(x + i * 2.5, y + 8); ctx.stroke(); } }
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
