import { shade, clamp, angleDiff } from '../core/util';
import type { Person, Anim } from '../game/person';
import type { Game } from '../game/game';
import { TILE } from '../world/map';

export type Outfit = 'inmate' | 'guard' | 'captain' | 'nurse' | 'warden' | 'civilian' | 'disguised' | 'riot';
export interface Appearance {
  skin: string; hairStyle: number; hairColor: string; facial: number; build: number; mark: number;
  outfit: Outfit; number?: string; accent?: string;
  /** gang ink: 'table' (spade + NSS), 'pier' (anchor + 9 on the neck), 'count' (tally marks), or your own crew: 'c:<design>:<INITIALS>' */
  ink?: string;
}

interface Look { body: string; legs: string; trim: string; shoe: string; sleeve: 'rolled' | 'long' | 'short' }
const OUTFIT: Record<Outfit, Look> = {
  inmate: { body: '#5d7f99', legs: '#52738c', trim: '#e8e2cf', shoe: '#2b2723', sleeve: 'rolled' },
  guard: { body: '#2a3854', legs: '#171d2b', trim: '#c9a54a', shoe: '#0f1011', sleeve: 'long' },
  disguised: { body: '#2a3854', legs: '#171d2b', trim: '#c9a54a', shoe: '#0f1011', sleeve: 'long' },
  captain: { body: '#1e2436', legs: '#11151e', trim: '#e0c060', shoe: '#0c0d0e', sleeve: 'long' },
  nurse: { body: '#dfe8ee', legs: '#9fbccc', trim: '#5fa3c7', shoe: '#e6eaec', sleeve: 'short' },
  warden: { body: '#3b3536', legs: '#2c2728', trim: '#8f1d1d', shoe: '#141112', sleeve: 'long' },
  civilian: { body: '#7a5a3a', legs: '#3a4a5a', trim: '#e0d6c0', shoe: '#2a221c', sleeve: 'long' },
  riot: { body: '#23272d', legs: '#16191d', trim: '#5c636b', shoe: '#0b0c0d', sleeve: 'long' }, // riot gear: helmet & shield drawn by render/riotfx.ts
};

const BUILD_W = [0.9, 1, 1.15, 1.12];
const PI = Math.PI;
const isUniform = (o: Outfit) => o === 'guard' || o === 'captain' || o === 'disguised' || o === 'riot';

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
  /** 0 neutral, 1 tired, 2 angry, 3 hurt, 4 happy, 5 sad */
  expr: number;
  fist: [number, number];
  prop: PropFn | null; propBack?: boolean; propTop?: boolean;
  seated: boolean; bench?: boolean; noShadow?: boolean;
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
/** Pose names an NPC's `p.act` can name directly (anything else goes through actionKind). */
const POSES = new Set(['dig', 'garden', 'lift', 'hammer', 'craft', 'fold', 'stir', 'shelve', 'eat', 'sit', 'tray', 'read', 'search', 'pick', 'shower', 'cut', 'throw', 'hoops', 'phone', 'pills', 'crossed', 'rest',
  'benchsit', 'sitread', 'carryTray', 'smoke', 'cards', 'dice', 'lean', 'talk', 'pushup', 'rattle', 'dribble', 'jumper', 'defend']);
/** basketball poses the player can strike outside a timed action (src/game/hoops.ts drives them) */
const COURT_POSES = new Set(['dribble', 'jumper', 'defend']);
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
  if (p === g.player) { if (g.busyT > 0 && p.act) act = actionKind(p.act, p.job); else if (p.act && COURT_POSES.has(p.act)) act = p.act; }
  else if (p.act && !p.sleeping && p.ko <= 0 && !p.hostile && !(p.kind === 'guard' && p.gstate === 'chase')) act = POSES.has(p.act) ? p.act : actionKind(p.act, p.job);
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
    hands: [v3(-sR * armA * amp + run * 2.5, -5.6 - run * 3.6, tw / 2 - 0.4), v3(sR * armA * amp + run * 2.5, -5.6 - run * 3.6, -tw / 2 + 0.4)],
    feet: [v3(sR * legA * amp, -1.5 - Math.max(0, cR) * lift, 3 * bw), v3(-sR * legA * amp, -1.5 - Math.max(0, -cR) * lift, -3 * bw)],
    headF: run * 1.2, headDy: 0, look: 0, eyes: 'open', mouth: 0, expr: 0, fist: [1, 1], prop: null, seated: false,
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
    if (p.flashlight && !a.act) { H[0] = v3(7.5, -13.5 + P.bob * 0.3, 3); P.prop = torch; }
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
  // expression
  const tod = g.time % 1440;
  let ex = 0;
  if (p === g.player ? g.needs.energy < 28 : p.kind === 'inmate' && (tod < 360 || tod >= 1290) && p.id % 3 === 0) ex = 1;
  if (p.hp < 40) ex = 3;
  if (p.hostile || fighting || a.punchT > 0 || (p.kind === 'guard' && p.gstate === 'chase')) ex = 2;
  if (a.hitT > 0) ex = 3;
  if (a.act === 'rattle' && ex === 0) ex = 2;
  P.expr = ex;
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
    // ── playable basketball (src/game/hoops.ts): shotK 0..1 is set by the game, hb = holding the ball ──
    case 'dribble': {
      const kk = 0.5 + ((T / 0.6) % 1) * 0.5, b = Math.abs(Math.sin((kk - 0.5) * 2 * PI * 2));
      H[0] = v3(6, -9 - b * 0.5, 3.5); H[1] = v3(3, -12, -tw(bw) / 2 - 1.5); P.crouch = 1.5;
      if ((p as any).hb) { P.prop = (ctx, PP, pr) => ball(ctx, PP, pr, kk); P.propTop = true; }
      break;
    }
    case 'jumper': {
      const k = clamp((p as any).shotK ?? 0, 0, 1), j = Math.sin(Math.min(1, k / 0.9) * PI), rel = k > 0.58;
      P.jump = j * 8; P.crouch = k < 0.1 ? 2.5 : 0;
      H[0] = v3(rel ? 6 : 3, -26 - j * 9, 2); H[1] = v3(rel ? 5 : 3, -25 - j * 9, -2.5);
      if (!rel && (p as any).hb) { P.prop = (ctx, PP, pr) => ball(ctx, PP, pr, 0.25); P.propTop = true; }
      break;
    }
    case 'defend': {
      const s = Math.sin(T * 5 + P.seed);
      H[0] = v3(4, -17 - s * 1.5, 8.5); H[1] = v3(4, -17 + s * 1.5, -8.5); P.crouch = 2.5;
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
    case 'benchsit': case 'sitread': {
      P.seated = true; P.bench = true; P.crouch = 4; P.sway = 0;
      F[0] = v3(5.5, -1.5, 3 * bw); F[1] = v3(5.5, -1.5, -3 * bw);
      if (act === 'sitread') { const flip = (T % 5.5) > 5 ? Math.sin(((T % 5.5) - 5) / 0.5 * PI) : 0; H[0] = v3(7, -12.5 - flip * 3, 4 - flip * 3); H[1] = v3(7, -12.5, -4); P.headDy = 1.4; P.prop = openBook; }
      else { H[0] = v3(5, -7.5, 3.6); H[1] = v3(5, -7.5, -3.6); P.look = Math.sin(T * 0.4 + P.seed) * 0.8; }
      break;
    }
    case 'carryTray': { H[0] = v3(7, -12, 5); H[1] = v3(7, -12, -5); P.prop = tray; break; }
    case 'smoke': {
      const kk = (T / 3.2 + P.seed) % 1, up = kk < 0.32 ? Math.sin(kk / 0.32 * PI) : 0;
      H[0] = lerpV(v3(4.5, -12.5, -2.5), v3(3.2, -22, 0.6), ease(up)); H[1] = v3(4, -11.5, 3.5);
      P.eyes = up > 0.6 ? 'squint' : P.eyes; P.look = Math.sin(T * 0.3 + P.seed) * 0.6;
      P.prop = cigarette;
      break;
    }
    case 'cards': {
      const kk = (T / 2.6) % 1, play = kk > 0.8 ? Math.sin((kk - 0.8) / 0.2 * PI) : 0;
      H[1] = v3(6, -13.5, -2.5); H[0] = v3(6 + play * 4, -13 - play * 1.5, 2.5 - play);
      P.headDy = 1; P.lean = 0.1; P.look = Math.sin(T * 0.7 + P.seed) * 0.5; P.prop = cardFan;
      break;
    }
    case 'dice': {
      const kk = (T / 1.6) % 1;
      const shake = kk < 0.6 ? Math.sin(T * 30) * 1.2 : 0, out = kk >= 0.6 && kk < 0.75 ? ease((kk - 0.6) / 0.15) : kk >= 0.75 ? 1 - ease((kk - 0.75) / 0.25) : 0;
      H[0] = v3(5 + out * 6, -12 + shake - out * -4, 2); H[1] = v3(5, -10, -3);
      P.crouch = 2.5; P.lean = 0.25; P.headDy = 1; P.mouth = out > 0.5 ? 0.5 : 0; P.prop = (ctx, PP, pr) => dice(ctx, PP, pr, kk);
      break;
    }
    case 'lean': {
      H[0] = v3(-3, -9, 5.5); H[1] = v3(-3, -9, -5.5); P.lean = -0.1;
      F[0] = v3(1.5, -1.5, 2 * bw); F[1] = v3(2.5, -1.5, 3.5 * bw); P.sway = 0.6;
      P.look = Math.sin(T * 0.35 + P.seed) * 0.9;
      break;
    }
    case 'talk': {
      const w = T * 2.4 + P.seed;
      H[0] = v3(5 + Math.sin(w * 1.3) * 1.5, -12.5 + Math.sin(w * 2.1) * 2.5, 4 + Math.cos(w) * 1.2);
      H[1] = (Math.sin(w * 0.37) > 0) ? v3(4.5 + Math.cos(w * 1.7) * 1.4, -12 + Math.cos(w * 1.9) * 2, -4) : v3(0.5, -5.6, -tw(bw) / 2 + 0.4);
      P.mouth = Math.max(0, Math.sin(T * 11 + P.seed)) * 0.7; P.headDy = Math.sin(w * 1.5) * 0.4;
      break;
    }
    case 'rattle': {
      const sh = Math.sin(T * 34) * 1.2;
      H[0] = v3(7.5, -13.5, 3); P.prop = torch;
      H[1] = v3(9.5 + sh * 0.3, -15.5, -2.5 + sh); P.lean = 0.12; P.eyes = 'squint'; P.expr = 2;
      break;
    }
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
const cigarette: PropFn = (ctx, P, pr) => {
  const r = pr(P.hands[0]);
  line(ctx, [r[0] - 0.2, r[1] - 0.6], [r[0] + 2, r[1] - 1.4], 0.7, '#ece8de');
  ctx.fillStyle = '#ff8a3a'; ctx.fillRect(r[0] + 1.8, r[1] - 1.8, 0.7, 0.7);
};
const cardFan: PropFn = (ctx, P, pr) => {
  const l = pr(P.hands[1]);
  for (let i = -2; i <= 2; i++) { ctx.save(); ctx.translate(l[0], l[1]); ctx.rotate(i * 0.25); ctx.fillStyle = C(i === 0 ? '#f6f2e6' : '#ebe5d4'); ctx.fillRect(-0.9, -3.6, 1.8, 2.8); ctx.fillStyle = C(i % 2 ? '#b3261e' : '#1c1c1c'); ctx.fillRect(-0.5, -3.3, 0.5, 0.5); ctx.restore(); }
  const r = pr(P.hands[0]); ctx.fillStyle = C('#f6f2e6'); ctx.fillRect(r[0] - 0.9, r[1] - 2.6, 1.8, 2.6);
};
function dice(ctx: CanvasRenderingContext2D, P: Pose, pr: Proj, kk: number) {
  const r = pr(P.hands[0]);
  if (kk < 0.65) { ctx.fillStyle = C('#f4f1ea'); ctx.fillRect(r[0] - 0.8, r[1] - 1.6, 1.3, 1.3); return; }
  const f = pr(v3(12, -1, 0)), g = pr(v3(13.5, -1, -1.5));
  for (const d of [f, g]) { ctx.fillStyle = C('#f4f1ea'); ctx.fillRect(d[0] - 0.8, d[1] - 0.8, 1.6, 1.6); ctx.fillStyle = C('#222'); ctx.fillRect(d[0] - 0.2, d[1] - 0.2, 0.4, 0.4); }
}
const box: PropFn = (ctx, P, pr) => { const r = pr(P.hands[0]), l = pr(P.hands[1]); const x = Math.min(r[0], l[0]); ctx.fillStyle = C('#d5d9dc'); ctx.beginPath(); ctx.roundRect(x - 1, Math.min(r[1], l[1]) - 5, Math.abs(r[0] - l[0]) + 2, 8, 2); ctx.fill(); };


// ───────────────────────── proportions & materials ─────────────────────────
type Pt = [number, number];
/**
 * Poses (hands, feet, props) are authored in a compact skeleton: hip -7, shoulder -15.5, head -26.
 * The drawn figure is taller with longer legs; this remaps pose heights onto it so every pose still lines up.
 */
function Y(y: number) {
  return y >= -7 ? y * 1.5 : y >= -15.5 ? -10.5 + (y + 7) * (10.5 / 8.5) : y >= -26 ? -21 + (y + 15.5) * (8.6 / 10.5) : -29.6 + (y + 26);
}
const HIP0 = -10.5, SH0 = -21;

/** Half-widths per build: shoulders, waist, belly bulge, limb thickness, side-view depth, head width, neck. */
interface Body { sh: number; waist: number; belly: number; arm: number; leg: number; depth: number; headW: number; neck: number }
const BODY: Body[] = [
  { sh: 6.2, waist: 4.5, belly: 0, arm: 3.1, leg: 3.4, depth: 4.1, headW: 0.96, neck: 1.7 }, // lean
  { sh: 7.0, waist: 5.4, belly: 0, arm: 3.6, leg: 3.9, depth: 4.8, headW: 1, neck: 2.0 }, // average
  { sh: 7.5, waist: 7.3, belly: 1.7, arm: 4.3, leg: 4.6, depth: 6.2, headW: 1.07, neck: 2.4 }, // heavy
  { sh: 8.9, waist: 5.5, belly: 0, arm: 4.9, leg: 4.4, depth: 5.6, headW: 1.02, neck: 2.7 }, // muscular
];
const bodyOf = (ap: Appearance) => BODY[ap.build] ?? BODY[1];
const OUT = 'rgba(18,16,14,0.42)';

function joint(a: Pt, b: Pt, seg: number, hx: number, hy: number): Pt {
  const dx = b[0] - a[0], dy = b[1] - a[1], d = Math.hypot(dx, dy);
  if (d >= seg * 2 - 0.05 || d < 0.01) return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const h = Math.sqrt(seg * seg - (d / 2) * (d / 2));
  let px = -dy / d, py = dx / d;
  if (px * hx + py * hy < 0) { px = -px; py = -py; }
  return [a[0] + dx / 2 + px * h, a[1] + dy / 2 + py * h];
}
function poly(ctx: CanvasRenderingContext2D, w: number, c: string, a: Pt, m: Pt, b: Pt, ox = 0, oy = 0) {
  ctx.strokeStyle = c; ctx.lineWidth = w;
  ctx.beginPath(); ctx.moveTo(a[0] + ox, a[1] + oy); ctx.lineTo(m[0] + ox, m[1] + oy); ctx.lineTo(b[0] + ox, b[1] + oy); ctx.stroke();
}
function segL(ctx: CanvasRenderingContext2D, w: number, c: string, a: Pt, b: Pt) {
  ctx.strokeStyle = c; ctx.lineWidth = w; ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke();
}
const lerpP = (a: Pt, b: Pt, t: number): Pt => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
function ell(ctx: CanvasRenderingContext2D, c: string, x: number, y: number, rx: number, ry: number, rot = 0) {
  ctx.fillStyle = c; ctx.beginPath(); ctx.ellipse(x, y, Math.max(0.05, rx), Math.max(0.05, ry), rot, 0, PI * 2); ctx.fill();
}

// ───────────────────────── the figure ─────────────────────────
function drawRig(ctx: CanvasRenderingContext2D, ap: Appearance, x: number, y: number, P: Pose) {
  const o = OUTFIT[ap.outfit] || OUTFIT.inmate;
  const B = bodyOf(ap);
  const face = P.face, side = face >= 2, mir = face === 2 ? -1 : 1;
  const lit = side ? -mir : -1; // local x direction that faces the light (upper left of the screen)
  const pr: Proj = side ? (v) => [v[0], Y(v[1]) + v[2] * mir * 0.22] : face === 0 ? (v) => [-v[2] + P.sway, Y(v[1]) + v[0] * 0.5] : (v) => [v[2] + P.sway, Y(v[1]) - v[0] * 0.5];
  ctx.save();
  ctx.translate(x, y);
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  if (!P.noShadow) { // soft contact shadow cast toward the lower right, like the props
    const js = 1 - Math.min(0.35, P.jump / 20), w = (side ? B.depth + 4 : B.sh + 1.5) * js;
    if (TINT > 0.02) { ell(ctx, 'rgba(8,10,16,0.13)', 2.2, 1.3, w + 3, 4.6 * js); ell(ctx, 'rgba(8,10,16,0.3)', 0.8, 0.4, w, 3.1 * js); }
    else if (P.jump) { const k = w / 10, im = shadowSprite(10); ctx.drawImage(im, -14 * k, -5.4 * js, 30 * k, 12 * js); }
    else { const w0 = side ? B.depth + 4 : B.sh + 1.5; blit(ctx, shadowSprite(w0), -(w0 + 4), -5.4); }
  }
  if (P.jump) ctx.translate(0, -P.jump);
  if (mir < 0) ctx.scale(-1, 1);
  const hipY = HIP0 + P.crouch + P.bob * 0.5;
  const shY = SH0 + P.crouch + P.bob - P.breath * 0.35;
  if (P.seated && !P.bench) { // stool
    ctx.fillStyle = C('#4a3526'); ctx.fillRect(-6, hipY + 1.5, 12, 2.6);
    ctx.fillStyle = C('#33251a'); ctx.fillRect(-5, hipY + 4.1, 1.6, 5); ctx.fillRect(3.4, hipY + 4.1, 1.6, 5);
  }
  // ── legs ──
  const legSep = Math.max(2, B.waist * 0.5);
  const legs: [Pt, Pt, boolean][] = [];
  for (let i = 0; i < 2; i++) {
    const s = i === 0 ? legSep : -legSep;
    const hip: Pt = side ? [0, hipY + s * mir * 0.22] : [face === 0 ? -s + P.sway : s + P.sway, hipY];
    legs.push([hip, pr(P.feet[i]), side && s * mir < 0]);
  }
  const kneeH: Pt = side ? [1, -0.3] : face === 0 ? [0, 1] : [0, -1];
  drawLegs(ctx, legs, B, o, side, lit, kneeH, face);

  // ── upper body ──
  ctx.save();
  if (side) { ctx.translate(0, hipY); ctx.rotate(P.lean); ctx.translate(0, -hipY); }
  else ctx.translate(0, P.lean * (face === 0 ? 2.5 : 1.5));
  const sx = side ? 1.2 : B.sh - B.arm * 0.55;
  const shoulders: Pt[] = side ? [[0, shY + 1.4 + sx * mir * 0.22], [0, shY + 1.4 - sx * mir * 0.22]]
    : face === 0 ? [[-sx + P.sway, shY + 1.3], [sx + P.sway, shY + 1.3]] : [[sx + P.sway, shY + 1.3], [-sx + P.sway, shY + 1.3]];
  const oldTy = -19 + P.crouch + P.bob - P.breath * 0.35;
  type Layer = 0 | 1 | 2; // behind torso, over torso, over head
  const layerOf = (h: V3, s: number): Layer => {
    if (side) return s * mir < 0 ? 0 : h[1] < oldTy - 1 && h[0] > 1 ? 2 : 1;
    if (face === 0) return h[0] < -1.5 ? 0 : h[1] < oldTy - 1 && Math.abs(h[2]) < 7 ? 2 : 1;
    return h[0] > 1.5 && h[1] > oldTy - 6 ? 0 : 1;
  };
  const layers = [layerOf(P.hands[0], 1), layerOf(P.hands[1], -1)];
  const propLayer: Layer = P.propBack ? 0 : P.propTop ? (face === 1 ? 1 : 2) : layers[0] === 0 && face !== 0 ? 0 : layers[0];
  // gang colours go on the sleeve that faces the camera
  const band = ap.accent && ap.outfit === 'inmate' ? (side ? (mir > 0 ? 0 : 1) : 1) : -1;
  const pass = (L: Layer) => {
    const arms: ArmSpec[] = [];
    for (let i = 0; i < 2; i++) if (layers[i] === L) {
      const a = shoulders[i];
      arms.push({ a, b: pr(P.hands[i]), hint: side ? [-1, 0.45] : [Math.sign(a[0] - P.sway) || 1, 0.5], fist: P.fist[i], band: i === band });
    }
    if (arms.length) drawArms(ctx, ap, o, B, arms, L === 0, lit);
    if (P.prop && propLayer === L) P.prop(ctx, P, pr);
  };
  pass(0);
  // neck (under the collar)
  const hc = pr(v3(P.headF + (side ? 0.6 : 0), oldTy - 7 + P.headDy, 0));
  const hx = hc[0], hy = hc[1];
  drawNeck(ctx, ap, B, face, side ? hx - 0.8 : hx, hy, shY, lit);
  // torso
  drawTorso(ctx, ap, o, B, face, side ? 0 : P.sway, shY, hipY, lit);
  pass(1);
  // head (drawn in true screen orientation so its lighting stays top-left)
  ctx.save(); ctx.translate(hx, hy); if (mir < 0) ctx.scale(-1, 1);
  drawHead(ctx, ap, face, P);
  ctx.restore();
  pass(2);
  ctx.restore();
  ctx.restore();
}

/** Both legs in as few draw calls as possible (they are batched: outline, cloth, highlight, shoes). */
const shadowCache = new Map<string, HTMLCanvasElement>();
/** Contact shadow (two soft ellipses, offset toward the lower right like the props'), baked per width. */
function shadowSprite(w: number) {
  const key = `${w}|${RES}`;
  let c = shadowCache.get(key);
  if (!c) {
    c = document.createElement('canvas'); c.width = Math.ceil((w * 2 + 10) * RES); c.height = Math.ceil(12 * RES);
    const g = c.getContext('2d')!; g.setTransform(RES, 0, 0, RES, (w + 4) * RES, 5.4 * RES);
    ell(g, 'rgba(8,10,16,0.13)', 2.2, 1.3, w + 3, 4.6);
    ell(g, 'rgba(8,10,16,0.3)', 0.8, 0.4, w, 3.1);
    if (shadowCache.size > 60) shadowCache.delete(shadowCache.keys().next().value!);
    shadowCache.set(key, c);
  }
  return c;
}

function drawLegs(ctx: CanvasRenderingContext2D, legs: [Pt, Pt, boolean][], B: Body, o: Look, side: boolean, lit: number, kh: Pt, face: Face) {
  const w = B.leg;
  const K = [joint(legs[0][0], legs[0][1], 4.3, kh[0], kh[1]), joint(legs[1][0], legs[1][1], 4.3, kh[0], kh[1])];
  const path = (i: number, ox = 0, oy = 0) => {
    const [hip, foot] = legs[i], k = K[i];
    ctx.moveTo(hip[0] + ox, hip[1] + oy); ctx.lineTo(k[0] + ox, k[1] + oy); ctx.lineTo(foot[0] + ox, foot[1] - 0.4 + oy);
  };
  ctx.strokeStyle = OUT; ctx.lineWidth = w + 0.9; ctx.beginPath(); path(0); path(1); ctx.stroke();
  ctx.lineWidth = w;
  if (legs[0][2] || legs[1][2]) { // side view: far leg darker
    for (const i of legs[0][2] ? [0, 1] : [1, 0]) { ctx.strokeStyle = legs[i][2] ? sh(o.legs, -0.24) : C(o.legs); ctx.beginPath(); path(i); ctx.stroke(); }
  } else { ctx.strokeStyle = C(o.legs); ctx.beginPath(); path(0); path(1); ctx.stroke(); }
  // shoes
  ctx.fillStyle = OUT; ctx.beginPath();
  for (const [, f] of legs) {
    if (side) ctx.roundRect(f[0] - 2.1, f[1] - 1.0, 5.6, 2.9, [1.2, 1.6, 1, 1]);
    else { const fy = f[1] + (face === 0 ? 0.6 : 0.1); ctx.moveTo(f[0] + w * 0.5 + 0.9, fy); ctx.ellipse(f[0], fy, w * 0.5 + 0.9, 1.75, 0, 0, PI * 2); }
  }
  ctx.fill();
  const shoe = (f: Pt) => { if (side) ctx.roundRect(f[0] - 1.7, f[1] - 0.7, 4.9, 2.3, [1, 1.4, 0.8, 0.8]); else { const fy = f[1] + (face === 0 ? 0.6 : 0.1); ctx.moveTo(f[0] + w * 0.5 + 0.45, fy); ctx.ellipse(f[0], fy, w * 0.5 + 0.45, 1.35, 0, 0, PI * 2); } };
  if (side) for (const i of legs[0][2] ? [0, 1] : [1, 0]) { ctx.fillStyle = legs[i][2] ? sh(o.shoe, -0.2) : C(o.shoe); ctx.beginPath(); shoe(legs[i][1]); ctx.fill(); }
  else { ctx.fillStyle = C(o.shoe); ctx.beginPath(); shoe(legs[0][1]); shoe(legs[1][1]); ctx.fill(); }
  ctx.fillStyle = 'rgba(255,255,255,0.18)'; ctx.beginPath();
  for (const [, f, far] of legs) if (!far) { if (side) ctx.rect(f[0] - 1, f[1] - 0.6, 3, 0.5); else if (face === 0) ctx.rect(f[0] + lit * 0.5 - w * 0.25, f[1] + 0.1, w * 0.5, 0.45); }
  ctx.fill();
}
const isUniform0 = (o: Look) => o.sleeve === 'long' && o.legs !== OUTFIT.civilian.legs && o.legs !== OUTFIT.warden.legs;

interface ArmSpec { a: Pt; b: Pt; hint: Pt; fist: number; band: boolean }
/** Arms of one depth layer, batched by material (outline, sleeves, skin, cuffs, highlight, hands). */
function drawArms(ctx: CanvasRenderingContext2D, ap: Appearance, o: Look, B: Body, arms: ArmSpec[], far: boolean, lit: number) {
  const w = B.arm, w2 = w * 0.8;
  const E = arms.map((q) => joint(q.a, q.b, 5.8, q.hint[0], q.hint[1]));
  const M = arms.map((q, i) => lerpP(q.a, E[i], 0.55));
  const each = (f: (q: ArmSpec, e: Pt, i: number) => void) => { for (let i = 0; i < arms.length; i++) f(arms[i], E[i], i); };
  const strokeAll = (c: string, lw: number, f: (q: ArmSpec, e: Pt, i: number) => void) => { ctx.strokeStyle = c; ctx.lineWidth = lw; ctx.beginPath(); each(f); ctx.stroke(); };
  const P3 = (a: Pt, m: Pt, b: Pt, ox = 0, oy = 0) => { ctx.moveTo(a[0] + ox, a[1] + oy); ctx.lineTo(m[0] + ox, m[1] + oy); ctx.lineTo(b[0] + ox, b[1] + oy); };
  const P2 = (a: Pt, b: Pt) => { ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); };
  const cloth = far ? sh(o.body, -0.26) : sh(o.body, -0.06);
  const skin = far ? sh(ap.skin, -0.22) : C(ap.skin);
  strokeAll(OUT, w + 0.9, (q, e) => P3(q.a, e, q.b));
  if (o.sleeve === 'long') strokeAll(cloth, w, (q, e) => P3(q.a, e, q.b));
  else if (o.sleeve === 'rolled') {
    strokeAll(skin, w2, (q, e) => P2(e, q.b));
    if (ap.ink === 'table' || ap.ink === 'count' || ap.ink?.startsWith('c:')) { // forearm ink
      const INK = far ? 'rgba(22,30,52,0.45)' : 'rgba(22,30,52,0.62)';
      each((q, e) => {
        const m = lerpP(e, q.b, 0.42), dx = q.b[0] - e[0], dy = q.b[1] - e[1], L = Math.hypot(dx, dy) || 1, nx = -dy / L, ny = dx / L;
        if (ap.ink === 'table') { ctx.fillStyle = INK; ctx.beginPath(); ctx.ellipse(m[0], m[1], w2 * 0.32, w2 * 0.38, Math.atan2(dy, dx), 0, PI * 2); ctx.fill(); }
        else if (ap.ink !== 'count') { const r = w2 * 0.34; ctx.fillStyle = INK; ctx.beginPath(); ctx.moveTo(m[0] + nx * r, m[1] + ny * r); ctx.lineTo(m[0] + dx / L * r, m[1] + dy / L * r); ctx.lineTo(m[0] - nx * r, m[1] - ny * r); ctx.lineTo(m[0] - dx / L * r, m[1] - dy / L * r); ctx.fill(); } // your crew's mark
        else { ctx.strokeStyle = INK; ctx.lineWidth = 0.35; ctx.beginPath(); for (let k = 0; k < 3; k++) { const c = lerpP(e, q.b, 0.3 + k * 0.1); ctx.moveTo(c[0] - nx * w2 * 0.35, c[1] - ny * w2 * 0.35); ctx.lineTo(c[0] + nx * w2 * 0.35, c[1] + ny * w2 * 0.35); } ctx.stroke(); }
      });
    }
    strokeAll(cloth, w, (q, e) => P2(q.a, e));
    ctx.fillStyle = far ? sh(o.body, -0.2) : sh(o.body, 0.04); ctx.beginPath(); // rolled cuffs
    each((_q, e) => { ctx.moveTo(e[0] + w * 0.5, e[1]); ctx.ellipse(e[0], e[1], w * 0.5, w * 0.42, 0, 0, PI * 2); });
    ctx.fill();
  } else { // short sleeve
    strokeAll(skin, w2, (q, e, i) => P3(M[i], e, q.b));
    strokeAll(cloth, w + 0.3, (q, _e, i) => P2(q.a, M[i]));
  }

  each((q, e) => {
    if (!q.band) return;
    const p0 = lerpP(q.a, e, 0.34), p1 = lerpP(q.a, e, 0.7);
    ctx.lineCap = 'butt';
    segL(ctx, w + 0.7, OUT, p0, p1);
    segL(ctx, w + 0.4, C(ap.accent!), p0, p1);
    ctx.lineCap = 'round';
    const h = lerpP(q.a, e, 0.42);
    ctx.fillStyle = 'rgba(255,255,255,0.3)'; ctx.fillRect(h[0] - w * 0.4, h[1] - 0.3, w * 0.8, 0.5);
    const k = lerpP(p0, p1, 0.5); // knot tail
    ctx.fillStyle = C(ap.accent!); ctx.fillRect(k[0] + (far ? -1 : 0.6) * w * 0.5, k[1], 0.9, 1.7);
  });
  // hands (a clenched fist gets its own outline)
  each((q) => { if (q.fist > 1.05) { const r = (w * 0.36 + 0.2) * q.fist; ell(ctx, OUT, q.b[0], q.b[1], r + 0.45, r + 0.45); } });
  ctx.fillStyle = far ? sh(ap.skin, -0.28) : sh(ap.skin, -0.08); ctx.beginPath();
  each((q) => { const r = (w * 0.36 + 0.2) * q.fist; ctx.moveTo(q.b[0] + r, q.b[1]); ctx.ellipse(q.b[0], q.b[1], r, r, 0, 0, PI * 2); });
  ctx.fill();
}

function drawNeck(ctx: CanvasRenderingContext2D, ap: Appearance, B: Body, face: Face, hx: number, hy: number, shY: number, lit: number) {
  const top = hy + 3, bot = shY + 1.2, w = B.neck;
  ctx.fillStyle = sh(ap.skin, -0.18); ctx.fillRect(hx - w, top, w * 2, bot - top);
  if (ap.mark === 2 && face !== 1) { // neck tattoo
    ctx.strokeStyle = 'rgba(28,40,72,0.75)'; ctx.lineWidth = 0.45; ctx.beginPath();
    const tx = face >= 2 ? hx - 0.6 : hx + w * 0.3;
    ctx.moveTo(tx - 0.9, top + 1.0); ctx.quadraticCurveTo(tx + 0.9, top + 1.3, tx - 0.2, top + 2.6); ctx.moveTo(tx + 0.7, top + 0.8); ctx.lineTo(tx + 1.0, top + 2.4); ctx.stroke();
  }
  if (ap.ink === 'pier' && face !== 1) { // Dock Boys anchor on the side of the neck
    const ax = face >= 2 ? hx - 0.4 : hx - w * 0.35;
    ctx.strokeStyle = 'rgba(22,30,52,0.8)'; ctx.lineWidth = 0.45; ctx.beginPath();
    ctx.moveTo(ax, top + 0.6); ctx.lineTo(ax, top + 2.8); ctx.moveTo(ax - 0.7, top + 1.1); ctx.lineTo(ax + 0.7, top + 1.1);
    ctx.moveTo(ax - 0.9, top + 2.1); ctx.quadraticCurveTo(ax, top + 3.4, ax + 0.9, top + 2.1); ctx.stroke();
  }
}

// ── torso (pre-rendered per outfit, build and facing; stretched to the pose's torso length) ──
const TB = { x: -14, y: SH0 - 4, w: 28, h: 30 };
const torsoCache = new Map<string, HTMLCanvasElement>();
function drawTorso(ctx: CanvasRenderingContext2D, ap: Appearance, o: Look, B: Body, face: Face, cx: number, shY: number, hipY: number, lit: number) {
  const paint = (c: CanvasRenderingContext2D, x: number, s0: number, h0: number) => {
    if (face >= 2) drawTorsoSide(c, ap, o, B, s0, h0, lit); else drawTorsoFront(c, ap, o, B, face, x, s0, h0, lit);
  };
  if (TINT > 0.02) { paint(ctx, cx, shY, hipY); return; }
  const key = `${ap.outfit}|${ap.build}|${face}|${RES}`;
  let spr = torsoCache.get(key);
  if (!spr) {
    spr = document.createElement('canvas'); spr.width = Math.ceil(TB.w * RES); spr.height = Math.ceil(TB.h * RES);
    const g = spr.getContext('2d')!;
    g.setTransform(RES, 0, 0, RES, -TB.x * RES, -TB.y * RES); g.lineCap = 'round'; g.lineJoin = 'round';
    if (face === 2) g.scale(-1, 1); // stored screen-true so it can be blitted without a mirrored transform
    paint(g, 0, SH0, HIP0);
    if (torsoCache.size > 200) torsoCache.delete(torsoCache.keys().next().value!);
    torsoCache.set(key, spr);
  }
  // rigid: breathing/bob move the torso; its hem overlaps the hips enough to hide the small length change
  if (face === 2) { ctx.save(); ctx.scale(-1, 1); blit(ctx, spr, -cx + TB.x, shY + TB.y - SH0); ctx.restore(); }
  else blit(ctx, spr, cx + TB.x, shY + TB.y - SH0);
}

/** Draw a sprite rendered at RES px/unit. When the transform is an exact RES scale, snap to whole device pixels:
 *  a 1:1 integer blit is several times cheaper than a resampled one on software canvases. */
function blit(ctx: CanvasRenderingContext2D, img: HTMLCanvasElement, x: number, y: number) {
  const m = ctx.getTransform();
  if (m.b === 0 && m.c === 0 && Math.abs(m.a - RES) < 1e-4 && Math.abs(m.d - RES) < 1e-4) {
    const dx = Math.round(m.a * x + m.e), dy = Math.round(m.d * y + m.f);
    ctx.drawImage(img, (dx - m.e) / m.a, (dy - m.f) / m.d, img.width / RES, img.height / RES);
  } else ctx.drawImage(img, x, y, img.width / RES, img.height / RES);
}

// ── torso ──
function torsoPath(ctx: CanvasRenderingContext2D, cx: number, top: number, bot: number, S: number, W: number, belly: number) {
  ctx.beginPath();
  ctx.moveTo(cx - S + 2, top);
  ctx.quadraticCurveTo(cx - S, top, cx - S, top + 2.4);
  ctx.bezierCurveTo(cx - S + 0.2, top + 5.5, cx - W - belly, bot - 3.5, cx - W, bot);
  ctx.lineTo(cx + W, bot);
  ctx.bezierCurveTo(cx + W + belly, bot - 3.5, cx + S - 0.2, top + 5.5, cx + S, top + 2.4);
  ctx.quadraticCurveTo(cx + S, top, cx + S - 2, top);
  ctx.closePath();
}
function shadeBody(ctx: CanvasRenderingContext2D, cx: number, top: number, bot: number, S: number, lit: number) {
  const dark = -lit;
  const gr = ctx.createLinearGradient(cx - S * dark, 0, cx + S * dark, 0);
  gr.addColorStop(0, 'rgba(255,255,255,0.10)'); gr.addColorStop(0.38, 'rgba(0,0,0,0)'); gr.addColorStop(0.75, 'rgba(0,0,0,0.14)'); gr.addColorStop(1, 'rgba(0,0,0,0.26)');
  ctx.fillStyle = gr; ctx.fillRect(cx - S - 2, top - 1, S * 2 + 4, bot - top + 2);
  ctx.fillStyle = 'rgba(0,0,0,0.12)'; ctx.fillRect(cx - S - 2, bot - 2.6, S * 2 + 4, 3);
  ctx.fillStyle = 'rgba(255,255,255,0.15)'; ctx.fillRect(cx - S - 2, top - 1, S * 2 + 4, 1.6);
  ctx.fillStyle = 'rgba(255,255,255,0.13)';
  ctx.fillRect(dark > 0 ? cx - S - 1 : cx + S - 0.6, top, 1.6, (bot - top) * 0.7);
}

function drawTorsoFront(ctx: CanvasRenderingContext2D, ap: Appearance, o: Look, B: Body, face: Face, cx: number, shY: number, hipY: number, lit: number) {
  const top = shY - 0.6, hem = ap.outfit === 'warden' ? 2.4 : ap.outfit === 'civilian' ? 1.6 : 0;
  const bot = hipY + 1.8 + hem, S = B.sh, W = B.waist + (hem ? 0.5 : 0);
  ctx.save();
  torsoPath(ctx, cx, top, bot, S, W, B.belly);
  ctx.fillStyle = C(o.body); ctx.fill();
  ctx.strokeStyle = OUT; ctx.lineWidth = 0.6; ctx.stroke();
  ctx.clip();
  const back = face === 1;
  const dk = sh(o.body, -0.28), lt = sh(o.body, 0.14);
  const line = (w: number, c: string, ...p: number[]) => { ctx.strokeStyle = c; ctx.lineWidth = w; ctx.beginPath(); ctx.moveTo(p[0], p[1]); for (let i = 2; i < p.length; i += 2) ctx.lineTo(p[i], p[i + 1]); ctx.stroke(); };
  const fold = (x0: number, y0: number, x1: number, y1: number) => line(0.4, 'rgba(0,0,0,0.17)', x0, y0, (x0 + x1) / 2 + 0.4, (y0 + y1) / 2, x1, y1);
  const waistY = hipY - 0.6;
  switch (ap.outfit) {
    case 'inmate': {
      if (!back) {
        // collar flaps, open neck, zip placket, number patch, elastic waist
        ctx.fillStyle = dk; ctx.beginPath(); ctx.moveTo(cx - 1.8, top); ctx.lineTo(cx, top + 3.2); ctx.lineTo(cx + 1.8, top); ctx.fill();
        ctx.fillStyle = lt; ctx.beginPath(); ctx.moveTo(cx - 0.3, top + 3.2); ctx.lineTo(cx - 3.4, top - 0.2); ctx.lineTo(cx - 3.0, top + 2.2); ctx.closePath(); ctx.fill();
        ctx.beginPath(); ctx.moveTo(cx + 0.3, top + 3.2); ctx.lineTo(cx + 3.4, top - 0.2); ctx.lineTo(cx + 3.0, top + 2.2); ctx.closePath(); ctx.fill();
        line(0.45, dk, cx, top + 3.2, cx, bot);
        line(0.3, 'rgba(255,255,255,0.18)', cx - 0.5, top + 3.6, cx - 0.5, bot);
        ctx.fillStyle = C(o.trim); ctx.fillRect(cx + 1.2, top + 3.4, 3.3, 1.9);
        ctx.fillStyle = 'rgba(30,30,30,0.7)'; ctx.fillRect(cx + 1.6, top + 4.1, 0.6, 0.6); ctx.fillRect(cx + 2.5, top + 4.1, 0.6, 0.6); ctx.fillRect(cx + 3.4, top + 4.1, 0.6, 0.6);
        ctx.fillStyle = 'rgba(0,0,0,0.12)'; ctx.fillRect(cx - S * 0.8, top + 3.2, 2.8, 0.45); // pocket flap
      } else {
        line(0.45, dk, cx - S + 1, top + 2.4, cx + S - 1, top + 2.4); // yoke
        ctx.fillStyle = C(o.trim); ctx.globalAlpha = 0.85; ctx.fillRect(cx - 3.2, top + 3.6, 6.4, 2.6); ctx.globalAlpha = 1;
        ctx.fillStyle = 'rgba(40,40,40,0.65)'; ctx.fillRect(cx - 2.5, top + 4.3, 1.9, 1.2); ctx.fillRect(cx + 0.6, top + 4.3, 1.9, 1.2);
        line(0.35, 'rgba(0,0,0,0.12)', cx, top + 6.6, cx, bot);
      }
      line(0.55, dk, cx - W - 1, waistY, cx + W + 1, waistY);
      for (let i = -2; i <= 2; i++) line(0.3, 'rgba(0,0,0,0.15)', cx + i * W * 0.38, waistY - 0.8, cx + i * W * 0.38 + 0.2, waistY + 0.8);
      fold(cx - W + 0.6, waistY - 1.2, cx - W * 0.4, waistY - 3.4); fold(cx + W - 0.6, waistY - 1.2, cx + W * 0.4, waistY - 3.2);
      break;
    }
    case 'guard': case 'disguised': case 'captain': case 'riot': {
      const cap = ap.outfit === 'captain';
      // epaulettes, placket, pockets, badge, radio; belt with buckle, cuffs, pouches
      ctx.fillStyle = cap ? C(o.trim) : sh(o.body, -0.22);
      ctx.fillRect(cx - S, top - 0.6, 3.2, 1.3); ctx.fillRect(cx + S - 3.2, top - 0.6, 3.2, 1.3);
      if (!back) {
        ctx.fillStyle = sh(o.body, 0.12); ctx.beginPath(); ctx.moveTo(cx - 0.2, top + 2.4); ctx.lineTo(cx - 2.8, top - 0.3); ctx.lineTo(cx - 2.4, top + 1.6); ctx.closePath(); ctx.fill();
        ctx.beginPath(); ctx.moveTo(cx + 0.2, top + 2.4); ctx.lineTo(cx + 2.8, top - 0.3); ctx.lineTo(cx + 2.4, top + 1.6); ctx.closePath(); ctx.fill();
        ctx.fillStyle = C('#d6dbe2'); ctx.beginPath(); ctx.moveTo(cx - 1, top); ctx.lineTo(cx, top + 1.8); ctx.lineTo(cx + 1, top); ctx.fill();
        line(0.45, sh(o.body, -0.35), cx, top + 2.4, cx, bot);
        ctx.fillStyle = 'rgba(255,255,255,0.55)'; for (let i = 0; i < 3; i++) ctx.fillRect(cx - 0.25, top + 3.6 + i * 2.4, 0.5, 0.5);
        ctx.fillStyle = sh(o.body, -0.16); ctx.fillRect(cx - S * 0.72, top + 2.8, 2.8, 2.2); ctx.fillRect(cx + S * 0.72 - 2.8, top + 2.8, 2.8, 2.2);
        // badge (shield) on the left chest, name tag right
        const bx = cx + S * 0.5 - 0.2, by = top + 2.3;
        ctx.fillStyle = C(o.trim); ctx.beginPath(); ctx.moveTo(bx - 1.1, by); ctx.lineTo(bx + 1.1, by); ctx.lineTo(bx + 1.0, by + 1.4); ctx.lineTo(bx, by + 2.3); ctx.lineTo(bx - 1.0, by + 1.4); ctx.closePath(); ctx.fill();
        ctx.fillStyle = 'rgba(255,255,230,0.7)'; ctx.fillRect(bx - 0.7, by + 0.2, 0.6, 0.5);
        ctx.fillStyle = C('#cfd3d6'); ctx.fillRect(cx - S * 0.62, top + 2.0, 2.2, 0.7);
        // shoulder radio
        ctx.fillStyle = C('#101214'); ctx.fillRect(cx - S + 1.2, top + 0.6, 1.7, 2.6);
        line(0.4, C('#101214'), cx - S + 1.6, top + 0.6, cx - S + 1.6, top - 1.6);
        ctx.fillStyle = '#6cff7a'; ctx.globalAlpha = 0.7; ctx.fillRect(cx - S + 2.2, top + 1.0, 0.4, 0.4); ctx.globalAlpha = 1;
      } else {
        line(0.45, sh(o.body, -0.3), cx - S + 1, top + 2.2, cx + S - 1, top + 2.2);
        ctx.fillStyle = C(cap ? '#d9c070' : '#c9cdd2'); ctx.globalAlpha = 0.75; ctx.fillRect(cx - 3.4, top + 3.2, 6.8, 1.5); ctx.globalAlpha = 1;
        line(0.4, 'rgba(0,0,0,0.18)', cx, top + 5.2, cx, bot);
      }
      // duty belt
      ctx.fillStyle = C('#0f1012'); ctx.fillRect(cx - W - 2, waistY - 0.6, (W + 2) * 2, 2.1);
      ctx.fillStyle = 'rgba(255,255,255,0.12)'; ctx.fillRect(cx - W - 2, waistY - 0.6, (W + 2) * 2, 0.4);
      if (!back) { ctx.fillStyle = C('#b9bec4'); ctx.fillRect(cx - 0.9, waistY - 0.5, 1.8, 1.7); ctx.fillStyle = C('#0f1012'); ctx.fillRect(cx - 0.4, waistY - 0.1, 0.8, 0.9); }
      ctx.fillStyle = C('#1d2024'); ctx.fillRect(cx + W - 2.4, waistY - 0.8, 1.8, 2.6); ctx.fillRect(cx - W + 0.6, waistY - 0.8, 1.6, 2.4);
      fold(cx - W + 0.4, waistY - 1.4, cx - W * 0.3, waistY - 3.6); fold(cx + W - 0.4, waistY - 1.4, cx + W * 0.3, waistY - 3.4);
      break;
    }
    case 'warden': {
      if (!back) {
        ctx.fillStyle = C('#eeeae2'); ctx.beginPath(); ctx.moveTo(cx - 2.4, top - 0.4); ctx.lineTo(cx, top + 6.2); ctx.lineTo(cx + 2.4, top - 0.4); ctx.fill();
        ctx.fillStyle = C(o.trim); ctx.beginPath(); ctx.moveTo(cx - 0.6, top + 0.4); ctx.lineTo(cx + 0.6, top + 0.4); ctx.lineTo(cx + 0.8, top + 5.4); ctx.lineTo(cx, top + 6.3); ctx.lineTo(cx - 0.8, top + 5.4); ctx.closePath(); ctx.fill();
        ctx.fillStyle = sh(o.trim, -0.3); ctx.fillRect(cx - 0.6, top + 0.4, 1.2, 0.9);
        // lapels
        ctx.fillStyle = sh(o.body, 0.12);
        ctx.beginPath(); ctx.moveTo(cx - 2.4, top - 0.4); ctx.lineTo(cx - 3.6, top + 1.8); ctx.lineTo(cx - 2.4, top + 2.2); ctx.lineTo(cx - 0.1, top + 6.4); ctx.closePath(); ctx.fill();
        ctx.beginPath(); ctx.moveTo(cx + 2.4, top - 0.4); ctx.lineTo(cx + 3.6, top + 1.8); ctx.lineTo(cx + 2.4, top + 2.2); ctx.lineTo(cx + 0.1, top + 6.4); ctx.closePath(); ctx.fill();
        line(0.4, sh(o.body, -0.35), cx, top + 6.4, cx, bot);
        ctx.fillStyle = C('#1a1716'); ctx.fillRect(cx - 0.35, top + 7.4, 0.7, 0.7); ctx.fillRect(cx - 0.35, top + 9.4, 0.7, 0.7);
        ctx.fillStyle = C('#e9e3d0'); ctx.fillRect(cx + S * 0.45, top + 2.4, 1.8, 0.7); // pocket square
        line(0.4, 'rgba(0,0,0,0.2)', cx - S * 0.7, bot - 3.6, cx - S * 0.25, bot - 3.6);
        line(0.4, 'rgba(0,0,0,0.2)', cx + S * 0.25, bot - 3.6, cx + S * 0.7, bot - 3.6);
      } else {
        line(0.4, sh(o.body, -0.3), cx, top + 1, cx, bot); // centre vent
        ctx.fillStyle = sh(o.body, -0.2); ctx.fillRect(cx - 2.2, top - 0.6, 4.4, 1.4); // collar
      }
      break;
    }
    case 'nurse': {
      if (!back) {
        ctx.fillStyle = sh(o.body, -0.2); ctx.beginPath(); ctx.moveTo(cx - 2.2, top); ctx.lineTo(cx, top + 3.6); ctx.lineTo(cx + 2.2, top); ctx.fill();
        ctx.fillStyle = C('#c0392b'); ctx.fillRect(cx + 2.4, top + 3.2, 0.8, 2.4); ctx.fillRect(cx + 1.6, top + 4.0, 2.4, 0.8);
        ctx.fillStyle = sh(o.body, -0.1); ctx.fillRect(cx - S * 0.7, top + 4.6, 3, 2.4);
        ctx.fillStyle = C('#2b5c8a'); ctx.fillRect(cx - S * 0.7 + 0.6, top + 3.8, 0.4, 1.4); ctx.fillStyle = C('#c0392b'); ctx.fillRect(cx - S * 0.7 + 1.4, top + 4.0, 0.4, 1.2);
        // stethoscope
        ctx.strokeStyle = C('#2c3034'); ctx.lineWidth = 0.55; ctx.beginPath(); ctx.moveTo(cx - 3.2, top - 0.2); ctx.quadraticCurveTo(cx - 3.0, top + 5, cx - 0.8, top + 6.2); ctx.moveTo(cx + 3.2, top - 0.2); ctx.quadraticCurveTo(cx + 2.6, top + 3, cx + 1.2, top + 4.2); ctx.stroke();
        ell(ctx, C('#c3c9ce'), cx - 0.6, top + 6.4, 0.9, 0.9);
      } else line(0.4, sh(o.body, -0.2), cx - S + 1, top + 2.2, cx + S - 1, top + 2.2);
      line(0.4, 'rgba(0,0,0,0.12)', cx - W, waistY, cx + W, waistY);
      break;
    }
    case 'civilian': {
      if (!back) {
        ctx.fillStyle = C(o.trim); ctx.beginPath(); ctx.moveTo(cx - 2.2, top - 0.4); ctx.lineTo(cx + 2.2, top - 0.4); ctx.lineTo(cx + 1.6, bot); ctx.lineTo(cx - 1.6, bot); ctx.closePath(); ctx.fill();
        line(0.5, sh(o.body, -0.3), cx - 1.8, top, cx - 1.6, bot); line(0.5, sh(o.body, -0.3), cx + 1.8, top, cx + 1.6, bot);
        ctx.fillStyle = sh(o.body, 0.15); ctx.fillRect(cx - S + 1, top - 0.6, S - 2.4, 1.2); ctx.fillRect(cx + 1.4, top - 0.6, S - 2.4, 1.2);
      } else line(0.4, sh(o.body, -0.25), cx - S + 1, top + 2.2, cx + S - 1, top + 2.2);
      break;
    }
  }
  shadeBody(ctx, cx, top, bot, S, lit);
  ctx.restore();
  if (isUniform(ap.outfit)) { // baton hanging off the right hip, outside the torso silhouette
    const bx = face === 0 ? cx - W - 1.3 : cx + W + 1.3;
    ctx.lineCap = 'round';
    segL(ctx, 1.6, OUT, [bx, waistY], [bx - 0.5 * (face === 0 ? 1 : -1), waistY + 7]);
    segL(ctx, 1.05, C('#121315'), [bx, waistY], [bx - 0.5 * (face === 0 ? 1 : -1), waistY + 7]);
    ctx.fillStyle = 'rgba(255,255,255,0.22)'; ctx.fillRect(bx - 0.3, waistY + 0.6, 0.35, 3.6);
  }
}

function drawTorsoSide(ctx: CanvasRenderingContext2D, ap: Appearance, o: Look, B: Body, shY: number, hipY: number, lit: number) {
  const top = shY - 0.6, hem = ap.outfit === 'warden' ? 2.4 : ap.outfit === 'civilian' ? 1.6 : 0;
  const bot = hipY + 1.8 + hem, D = B.depth, bel = B.belly;
  const waistY = hipY - 0.6;
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(-D * 0.85, top + 1.4);
  ctx.quadraticCurveTo(-D * 0.85, top - 0.4, 0, top - 0.4);
  ctx.quadraticCurveTo(D, top - 0.3, D, top + 3);
  ctx.bezierCurveTo(D + bel * 1.3, bot - 5.5, D + bel, bot - 1, D - 0.6, bot);
  ctx.lineTo(-D * 0.8, bot);
  ctx.bezierCurveTo(-D * 1.02, bot - 4, -D * 1.05, top + 4.5, -D * 0.85, top + 1.4);
  ctx.closePath();
  ctx.fillStyle = C(o.body); ctx.fill();
  ctx.strokeStyle = OUT; ctx.lineWidth = 0.6; ctx.stroke();
  ctx.clip();
  const dk = sh(o.body, -0.28);
  const line = (w: number, c: string, ...p: number[]) => { ctx.strokeStyle = c; ctx.lineWidth = w; ctx.beginPath(); ctx.moveTo(p[0], p[1]); for (let i = 2; i < p.length; i += 2) ctx.lineTo(p[i], p[i + 1]); ctx.stroke(); };
  line(0.4, 'rgba(0,0,0,0.16)', -0.4, top + 1, -0.2, bot); // side seam
  switch (ap.outfit) {
    case 'inmate':
      ctx.fillStyle = sh(o.body, 0.12); ctx.beginPath(); ctx.moveTo(D * 0.2, top - 0.4); ctx.lineTo(D + 0.2, top + 0.2); ctx.lineTo(D * 0.5, top + 2.2); ctx.closePath(); ctx.fill();
      line(0.55, dk, -D - 1, waistY, D + 2, waistY);
      line(0.35, 'rgba(0,0,0,0.16)', D - 1.4, waistY - 1, D - 0.4, waistY - 3.4);
      ctx.fillStyle = C(o.trim); ctx.fillRect(D - 1.1, top + 3.4, 1.1, 1.9);
      break;
    case 'guard': case 'disguised': case 'captain': case 'riot':
      ctx.fillStyle = ap.outfit === 'captain' ? C(o.trim) : sh(o.body, -0.22); ctx.fillRect(-1.8, top - 0.6, 3.6, 1.3);
      ctx.fillStyle = C(o.trim); ctx.fillRect(D - 1.5, top + 2.4, 1.3, 1.8);
      ctx.fillStyle = C('#0f1012'); ctx.fillRect(-D - 2, waistY - 0.6, D * 2 + 4, 2.1);
      ctx.fillStyle = C('#1d2024'); ctx.fillRect(-D * 0.6, waistY - 0.9, 2.2, 2.8);
      ctx.fillStyle = C('#101214'); ctx.fillRect(D - 2.0, top + 0.2, 1.6, 2.4);
      break;
    case 'warden':
      ctx.fillStyle = C('#eeeae2'); ctx.beginPath(); ctx.moveTo(D * 0.4, top - 0.4); ctx.lineTo(D + 0.3, top + 0.6); ctx.lineTo(D - 0.2, top + 5); ctx.closePath(); ctx.fill();
      ctx.fillStyle = C(o.trim); ctx.fillRect(D - 0.6, top + 1, 0.8, 4.4);
      line(0.4, sh(o.body, -0.35), D - 0.2, top + 5, D - 0.6, bot);
      break;
    case 'nurse':
      ctx.strokeStyle = C('#2c3034'); ctx.lineWidth = 0.55; ctx.beginPath(); ctx.moveTo(0.4, top - 0.2); ctx.quadraticCurveTo(D + 0.4, top + 3, D - 0.8, top + 6); ctx.stroke();
      break;
  }
  shadeBody(ctx, 0, top, bot, D, lit);
  ctx.restore();
  if (isUniform(ap.outfit)) { // baton angled back off the hip
    segL(ctx, 1.6, OUT, [-D * 0.4, waistY + 0.5], [-D - 2.4, waistY + 6.2]);
    segL(ctx, 1.05, C('#121315'), [-D * 0.4, waistY + 0.5], [-D - 2.4, waistY + 6.2]);
  }
}

// ───────────────────────── heads (pre-rendered per appearance & facing) ─────────────────────────
type Hat = '' | 'cap' | 'capt';
const hatOf = (ap: Appearance): Hat => ap.outfit === 'captain' ? 'capt' : isUniform(ap.outfit) ? 'cap' : '';
const HB = { x: -12, y: -18, w: 24, h: 29 };
/** Sprite resolution (px per world unit) matched to the current draw scale, so blits are ~1:1 (fast and sharp). */
let RES = 4;
function setRes(ctx: CanvasRenderingContext2D) {
  const m = ctx.getTransform(), sc = Math.hypot(m.a, m.b);
  RES = Math.max(1, Math.min(8, Math.round(sc * 4) / 4));
}
const headCache = new Map<string, HTMLCanvasElement>();
function headSprite(ap: Appearance, face: Face): HTMLCanvasElement {
  const key = `${ap.skin}|${ap.hairStyle}|${ap.hairColor}|${ap.facial}|${ap.mark}|${hatOf(ap)}|${ap.build}|${face}|${RES}`;
  let c = headCache.get(key);
  if (!c) {
    const SPR = RES; c = document.createElement('canvas'); c.width = Math.ceil(HB.w * SPR); c.height = Math.ceil(HB.h * SPR);
    const g = c.getContext('2d')!;
    g.setTransform(SPR, 0, 0, SPR, -HB.x * SPR, -HB.y * SPR);
    g.lineCap = 'round'; g.lineJoin = 'round';
    paintHead(g, ap, face, 0);
    if (headCache.size > 320) headCache.delete(headCache.keys().next().value!);
    headCache.set(key, c);
  }
  return c;
}

/** Head at the origin in true screen orientation: cached skin/hair/hat sprite plus live eyes, brows and mouth. */
function drawHead(ctx: CanvasRenderingContext2D, ap: Appearance, face: Face, P: Pose) {
  if (TINT > 0.02) paintHead(ctx, ap, face, 0);
  else blit(ctx, headSprite(ap, face), HB.x, HB.y);
  if (face === 1) return;
  if (face === 2) { ctx.save(); ctx.scale(-1, 1); drawFace(ctx, ap, 3, P.eyes, P.look, P.mouth, P.expr, 0); ctx.restore(); }
  else drawFace(ctx, ap, face, P.eyes, P.look, P.mouth, P.expr, 0);
}

interface HeadDims { rx: number; ry: number }
const headDims = (ap: Appearance): HeadDims => ({ rx: 5.7 * bodyOf(ap).headW, ry: 6.0 });

function headPath(ctx: CanvasRenderingContext2D, d: HeadDims, gf: number) {
  const { rx, ry } = d;
  ctx.beginPath();
  if (gf === 3) {
    ctx.ellipse(-0.5, -0.5, rx, ry, 0, 0, PI * 2);
    ctx.moveTo(rx * 0.45, -3.4);
    ctx.quadraticCurveTo(rx + 0.3, -2.6, rx + 0.1, -0.4);
    ctx.lineTo(rx + 1.3, 1.9); ctx.lineTo(rx + 0.15, 2.6);
    ctx.quadraticCurveTo(rx + 0.55, 3.6, rx + 0.1, 4.3);
    ctx.quadraticCurveTo(rx + 0.15, 5.8, rx - 1.6, 5.9);
    ctx.quadraticCurveTo(-0.6, 5.9, -1.8, 3.2);
    ctx.closePath();
  } else {
    ctx.moveTo(-rx, -0.5);
    ctx.ellipse(0, -0.5, rx, ry, 0, PI, PI * 2);
    ctx.bezierCurveTo(rx, 2.6, rx * 0.62, 5.6, 0, 5.9);
    ctx.bezierCurveTo(-rx * 0.62, 5.6, -rx, 2.6, -rx, -0.5);
    ctx.closePath();
  }
}

/** Skin, ears, nose, facial hair, marks, hair and hat. gf: geometry facing (side views painted as 3, mirrored for 2). */
function paintHead(ctx: CanvasRenderingContext2D, ap: Appearance, face: Face, detail: number) {
  ctx.save();
  if (face === 2) ctx.scale(-1, 1);
  const lx = face === 2 ? 1 : -1; // light x direction in local coords
  const gf = face === 2 ? 3 : face;
  const d = headDims(ap), { rx } = d;
  const skin = ap.skin, hat = hatOf(ap);
  hairBack(ctx, ap, gf, d, lx, hat);
  // ears
  if (gf !== 3) for (const s of [-1, 1]) { ell(ctx, OUT, s * rx, 0.6, 1.45, 1.95); ell(ctx, sh(skin, s === lx ? -0.04 : -0.18), s * rx, 0.6, 1.1, 1.6); }
  // skin with a soft terminator toward the lower right
  headPath(ctx, d, gf);
  ctx.fillStyle = sh(skin, -0.2); ctx.fill();
  ctx.strokeStyle = OUT; ctx.lineWidth = 0.5; ctx.stroke();
  ctx.save(); ctx.clip();
  ctx.translate(lx * 0.95, -0.85); headPath(ctx, d, gf); ctx.fillStyle = C(skin); ctx.fill(); ctx.translate(-lx * 0.95, 0.85);
  ell(ctx, sh(skin, 0.1), lx * 2.2 + (gf === 3 ? 0.6 : 0), -3.2, 2.4, 1.6, lx * 0.4);
  ctx.fillStyle = 'rgba(0,0,0,0.08)'; ctx.fillRect(-rx - 2, 3.4, rx * 2 + 4, 4); // under-jaw occlusion
  if (gf === 0) { // eye sockets & nose
    ell(ctx, 'rgba(60,30,20,0.09)', -2.2, 0.2, 1.7, 1.2); ell(ctx, 'rgba(60,30,20,0.09)', 2.2, 0.2, 1.7, 1.2);
    ell(ctx, sh(skin, -0.24), 0.45, 2.45, 0.95, 0.6);
    ell(ctx, sh(skin, 0.14), -0.25, 1.5, 0.42, 0.75);
    if (detail) { ell(ctx, sh(skin, -0.35), -0.55, 2.6, 0.32, 0.2); ell(ctx, sh(skin, -0.35), 0.75, 2.6, 0.32, 0.2); ell(ctx, 'rgba(200,90,80,0.10)', -3, 2.4, 1.4, 0.9); ell(ctx, 'rgba(200,90,80,0.10)', 3, 2.4, 1.4, 0.9); }
  } else if (gf === 3) {
    ell(ctx, 'rgba(60,30,20,0.1)', 3.4, 0.2, 1.5, 1.1);
    ell(ctx, sh(skin, -0.22), rx + 0.4, 2.5, 0.6, 0.35);
  } else ell(ctx, 'rgba(0,0,0,0.1)', 0, 4.5, rx, 1.8);
  // marks
  if (ap.mark === 1 && gf !== 1) { // scar across the brow and cheek
    const sx = gf === 3 ? 1.6 : 2.4;
    ctx.strokeStyle = 'rgba(150,62,62,0.75)'; ctx.lineWidth = 0.42; ctx.beginPath(); ctx.moveTo(sx, -2.6); ctx.lineTo(sx + 1.0, 1.9); ctx.stroke();
    ctx.lineWidth = 0.28; ctx.beginPath(); for (let i = 0; i < 3; i++) { const yy = -1.6 + i * 1.3, xx = sx + (yy + 2.6) * 0.22; ctx.moveTo(xx - 0.5, yy); ctx.lineTo(xx + 0.5, yy + 0.1); } ctx.stroke();
  }
  if (ap.mark === 3 && gf !== 1) { // freckles
    ctx.fillStyle = 'rgba(120,62,32,0.5)';
    const pts = gf === 3 ? [[2.2, 1.6], [3.0, 1.2], [3.6, 1.9], [2.6, 2.4], [4.2, 1.4]] : [[-3.4, 1.4], [-2.6, 2.0], [-1.8, 1.5], [-3.0, 2.5], [1.8, 1.5], [2.6, 2.0], [3.4, 1.4], [3.0, 2.5]];
    for (const [px, py] of pts) { ctx.beginPath(); ctx.arc(px, py, 0.26, 0, 7); ctx.fill(); }
  }
  ctx.restore();
  // side ear sits on top of the head
  if (gf === 3) { ell(ctx, OUT, -0.9, 0.6, 1.45, 1.95); ell(ctx, sh(skin, -0.08), -0.9, 0.6, 1.15, 1.6); ell(ctx, sh(skin, -0.28), -0.75, 0.7, 0.5, 0.85); }
  else if (detail && gf === 0) for (const s of [-1, 1]) ell(ctx, sh(skin, -0.32), s * (rx + 0.2), 0.7, 0.45, 0.9);
  facialHair(ctx, ap, gf, d, lx);
  rimLight(ctx, d, gf, lx);
  if (hat) drawCap(ctx, ap, gf, d, lx, hat);
  else hairFront(ctx, ap, gf, d, lx, detail);
  ctx.restore();
}

function rimLight(ctx: CanvasRenderingContext2D, d: HeadDims, gf: number, lx: number) {
  ctx.strokeStyle = 'rgba(255,244,226,0.32)'; ctx.lineWidth = 0.45;
  ctx.beginPath();
  if (gf === 3) { if (lx < 0) ctx.ellipse(-0.5, -0.5, d.rx - 0.35, d.ry - 0.35, 0, PI * 1.12, PI * 1.42); else ctx.ellipse(-0.5, -0.5, d.rx - 0.35, d.ry - 0.35, 0, -PI * 0.42, -PI * 0.2); }
  else if (lx < 0) ctx.ellipse(0, -0.5, d.rx - 0.35, d.ry - 0.35, 0, PI * 0.92, PI * 1.32);
  else ctx.ellipse(0, -0.5, d.rx - 0.35, d.ry - 0.35, 0, -PI * 0.32, PI * 0.08);
  ctx.stroke();
}

function beardPath(ctx: CanvasRenderingContext2D, d: HeadDims, gf: number) {
  const { rx } = d;
  ctx.beginPath();
  if (gf === 3) {
    ctx.moveTo(-1.2, -0.2);
    ctx.quadraticCurveTo(-1.0, 3.2, 0.4, 5.0);
    ctx.quadraticCurveTo(2.2, 7.3, rx - 0.6, 6.9);
    ctx.quadraticCurveTo(rx + 0.9, 6.0, rx + 0.5, 4.3);
    ctx.lineTo(rx - 0.2, 3.3);
    ctx.quadraticCurveTo(rx - 2.4, 2.6, rx - 3.2, 0.4);
    ctx.lineTo(0.2, 0.6);
    ctx.closePath();
  } else {
    ctx.moveTo(-rx + 0.15, 0.1);
    ctx.bezierCurveTo(-rx + 0.2, 4.2, -rx * 0.55, 7.2, 0, 7.4);
    ctx.bezierCurveTo(rx * 0.55, 7.2, rx - 0.2, 4.2, rx - 0.15, 0.1);
    ctx.bezierCurveTo(rx * 0.6, 1.6, rx * 0.45, 2.9, 0, 2.95);
    ctx.bezierCurveTo(-rx * 0.45, 2.9, -rx * 0.6, 1.6, -rx + 0.15, 0.1);
    ctx.closePath();
  }
}
function facialHair(ctx: CanvasRenderingContext2D, ap: Appearance, gf: number, d: HeadDims, lx: number) {
  const f = ap.facial, hc = ap.hairColor;
  if (!f || gf === 1) return;
  const side = gf === 3, rx = d.rx;
  if (f === 1) { // stubble
    ctx.save(); headPath(ctx, d, gf); ctx.clip();
    beardPath(ctx, d, gf); ctx.fillStyle = C(hc); ctx.globalAlpha = 0.3; ctx.fill();
    ctx.globalAlpha = 0.25; ctx.fillStyle = sh(hc, -0.3);
    for (let i = 0; i < 14; i++) { const a = (i * 2.399) % 6.28, r = 1.5 + (i * 0.37) % 3.4; ctx.fillRect((side ? 2.5 : 0) + Math.cos(a) * r, 4.2 + Math.sin(a) * r * 0.5, 0.3, 0.3); }
    ctx.restore(); return;
  }
  const lobe = (x: number, y: number, w: number, h: number, rot: number) => { ctx.beginPath(); ctx.ellipse(x, y, w, h, rot, 0, PI * 2); ctx.fill(); };
  const mous = () => {
    ctx.fillStyle = sh(hc, -0.25);
    if (side) lobe(rx - 0.3, 3.25, 1.4, 0.65, 0.2);
    else { lobe(-1.15, 3.15, 1.55, 0.72, 0.25); lobe(1.15, 3.15, 1.55, 0.72, -0.25); }
    ctx.fillStyle = C(hc);
    if (side) lobe(rx - 0.5, 3.05, 1.1, 0.45, 0.2);
    else { lobe(-1.2 + lx * 0.15, 2.98, 1.2, 0.45, 0.25); lobe(1.1 + lx * 0.15, 2.98, 1.2, 0.45, -0.25); }
  };
  if (f === 2) { // full beard
    beardPath(ctx, d, gf); ctx.fillStyle = sh(hc, -0.28); ctx.fill(); ctx.strokeStyle = OUT; ctx.lineWidth = 0.4; ctx.stroke();
    ctx.save(); ctx.clip(); ctx.translate(lx * 0.7, -0.7); beardPath(ctx, d, gf); ctx.fillStyle = C(hc); ctx.fill(); ctx.translate(-lx * 0.7, 0.7);
    ctx.strokeStyle = sh(hc, -0.4); ctx.lineWidth = 0.25; ctx.beginPath();
    for (let i = -3; i <= 3; i++) { const x0 = (side ? 2.4 : 0) + i * 1.2; ctx.moveTo(x0, 4.4 + Math.abs(i) * 0.1); ctx.lineTo(x0 + i * 0.15, 6.2 - Math.abs(i) * 0.35); }
    ctx.stroke(); ctx.restore();
    mous();
  } else if (f === 3) mous();
  else if (f === 4) { // goatee
    mous();
    ctx.fillStyle = sh(hc, -0.25); if (side) lobe(rx - 0.9, 5.2, 1.2, 1.2, 0); else lobe(0, 5.3, 1.6, 1.4, 0);
    ctx.fillStyle = C(hc); if (side) lobe(rx - 1.0 + lx * 0.2, 5.0, 0.9, 0.9, 0); else lobe(lx * 0.25, 5.1, 1.2, 1.05, 0);
  }
}

// ── hair ──
interface HairSpec { v: number; hl: number; side: number; nape: number }
const HAIR: HairSpec[] = [
  { v: 0.3, hl: -2.6, side: 0.2, nape: 2.4 }, // buzzed
  { v: 1.0, hl: -2.5, side: 0.6, nape: 2.8 }, // short
  { v: 0.8, hl: -3.0, side: 0.3, nape: 3.2 }, // slick
  { v: 2.3, hl: -2.2, side: 0.8, nape: 3.0 }, // curly
  { v: 1.1, hl: -2.9, side: 5.0, nape: 8.5 }, // long
  { v: 0.6, hl: -3.0, side: 0.2, nape: 2.8 }, // ponytail
  { v: 0.2, hl: -2.8, side: 0.0, nape: 2.2 }, // mohawk
  { v: 0, hl: 0, side: 0, nape: 0 }, // bald
  { v: 0.5, hl: -3.0, side: 0.3, nape: 3.0 }, // braids
];

function hairBack(ctx: CanvasRenderingContext2D, ap: Appearance, gf: number, d: HeadDims, lx: number, hat: Hat) {
  const st = ap.hairStyle, hc = ap.hairColor, rx = d.rx;
  if (gf === 0 && (st === 4 || st === 8) && !hat) {
    if (st === 4) {
      ctx.beginPath(); ctx.roundRect(-rx - 1.5, -3.2, (rx + 1.5) * 2, 12, [2, 2, 3.5, 3.5]);
      ctx.fillStyle = sh(hc, -0.34); ctx.fill(); ctx.strokeStyle = OUT; ctx.lineWidth = 0.45; ctx.stroke();
    } else for (const s of [-1, 1]) braid(ctx, hc, s * (rx + 0.3), 0.5, s * (rx + 0.8), 9.5, lx);
  }
  if (gf === 3 && !hat) {
    if (st === 5) { // ponytail hangs behind
      ctx.beginPath(); ctx.moveTo(-rx - 0.2, -2.6); ctx.quadraticCurveTo(-rx - 3.2, 0.5, -rx - 2.2, 6.5); ctx.quadraticCurveTo(-rx - 0.6, 3, -rx + 0.8, -0.4); ctx.closePath();
      ctx.fillStyle = sh(hc, -0.22); ctx.fill(); ctx.strokeStyle = OUT; ctx.lineWidth = 0.4; ctx.stroke();
    }
    if (st === 8) braid(ctx, hc, -rx + 0.2, 0.6, -rx - 1.0, 10, lx);
  }
}
function braid(ctx: CanvasRenderingContext2D, hc: string, x0: number, y0: number, x1: number, y1: number, lx: number) {
  const n = 6;
  for (let i = 0; i <= n; i++) {
    const t = i / n, x = x0 + (x1 - x0) * t, y = y0 + (y1 - y0) * t;
    ell(ctx, OUT, x, y, 1.15, 1.0); ell(ctx, sh(hc, -0.2), x, y, 0.95, 0.85); ell(ctx, C(hc), x + lx * 0.2, y - 0.2, 0.6, 0.5);
  }
  ell(ctx, C('#d9b24a'), x1, y1 + 1, 0.55, 0.55);
}

function capPath(ctx: CanvasRenderingContext2D, ap: Appearance, gf: number, d: HeadDims) {
  const st = ap.hairStyle, H = HAIR[st] ?? HAIR[1], rx = d.rx, ry = d.ry;
  const R = rx + H.v, RY = ry + H.v * 0.9, hl = H.hl;
  ctx.beginPath();
  if (gf === 0) {
    const sideY = H.side, inner = rx - 1.0;
    ctx.moveTo(-R, sideY);
    ctx.lineTo(-R, -0.5);
    ctx.ellipse(0, -0.5, R, RY, 0, PI, PI * 2);
    ctx.lineTo(R, sideY);
    ctx.lineTo(inner, sideY);
    ctx.lineTo(inner, hl + 0.9);
    switch (st) {
      case 1: { // choppy fringe
        const n = 5;
        for (let i = 0; i < n; i++) {
          const x0 = inner - (i / n) * inner * 2, x1 = inner - ((i + 1) / n) * inner * 2;
          ctx.quadraticCurveTo((x0 + x1) / 2, hl - 0.9, x1, hl + 0.55 + (i % 2) * 0.35);
        }
        break;
      }
      case 2: ctx.quadraticCurveTo(rx * 0.25, hl - 1.6, -rx * 0.35, hl - 0.5); ctx.quadraticCurveTo(-rx * 0.7, hl - 0.1, -inner, hl + 0.6); break;
      case 4: ctx.quadraticCurveTo(1.8, hl - 0.4, 0.15, hl - 1.6); ctx.quadraticCurveTo(-1.8, hl - 0.4, -inner, hl + 0.9); break;
      case 3: { const n = 5; for (let i = 0; i < n; i++) { const x0 = inner - (i / n) * inner * 2, x1 = inner - ((i + 1) / n) * inner * 2; ctx.quadraticCurveTo((x0 + x1) / 2, hl + 1.4, x1, hl + 0.3); } break; }
      default: ctx.quadraticCurveTo(0, hl - 1.3, -inner, hl + 0.9);
    }
    ctx.lineTo(-inner, sideY);
    ctx.closePath();
  } else if (gf === 1) {
    const nape = H.nape;
    ctx.moveTo(-R, -0.5);
    ctx.ellipse(0, -0.5, R, RY, 0, PI, PI * 2);
    if (st === 4) { ctx.lineTo(R + 0.6, nape - 1); ctx.quadraticCurveTo(R + 0.2, nape + 0.6, R - 1.2, nape + 0.4); ctx.quadraticCurveTo(0, nape + 1.3, -R + 1.2, nape + 0.4); ctx.quadraticCurveTo(-R - 0.2, nape + 0.6, -R - 0.6, nape - 1); }
    else { ctx.lineTo(R - 0.2, nape - 1.2); ctx.quadraticCurveTo(R * 0.6, nape + 0.6, 0, nape + 0.5); ctx.quadraticCurveTo(-R * 0.6, nape + 0.6, -R + 0.2, nape - 1.2); }
    ctx.closePath();
  } else {
    const cx = -0.5, nape = H.nape;
    const a0 = Math.atan2((hl - 0.6) / RY, 0.83);
    ctx.moveTo(cx + Math.cos(a0) * R, -0.5 + Math.sin(a0) * RY);
    ctx.ellipse(cx, -0.5, R, RY, 0, a0, PI * 0.93, true);
    if (st === 4) {
      ctx.lineTo(-R - 1.0, nape); ctx.quadraticCurveTo(-2.8, nape + 0.9, -0.6, nape - 1.2);
      ctx.quadraticCurveTo(0.6, 3, 1.4, 1.2);
    } else {
      ctx.lineTo(-R + 0.4, nape); ctx.quadraticCurveTo(-2.4, nape + 0.5, -1.9, nape - 0.6);
      ctx.lineTo(-2.4, -0.9); ctx.quadraticCurveTo(-0.9, -1.8, 0.6, -1.0);
      ctx.lineTo(0.6, H.side + 0.4); ctx.lineTo(1.5, H.side + 0.4);
    }
    ctx.lineTo(1.8, hl + 0.2);
    ctx.quadraticCurveTo(3.4, hl - 0.6, cx + Math.cos(a0) * R, -0.5 + Math.sin(a0) * RY);
    ctx.closePath();
  }
}

function hairFront(ctx: CanvasRenderingContext2D, ap: Appearance, gf: number, d: HeadDims, lx: number, detail: number) {
  const st = ap.hairStyle, hc = ap.hairColor, rx = d.rx, ry = d.ry;
  if (st === 7) { // bald: scalp shine
    ell(ctx, 'rgba(255,255,255,0.2)', lx * 1.8 + (gf === 3 ? -0.4 : 0), -4.4, 1.9, 1.0, lx * 0.5);
    return;
  }
  const H = HAIR[st] ?? HAIR[1];
  if (st === 6) { // mohawk: shaved sides + crest
    capPath(ctx, ap, gf, d);
    ctx.fillStyle = C(hc); ctx.globalAlpha = 0.28; ctx.fill(); ctx.globalAlpha = 1;
    ctx.beginPath();
    if (gf === 3) {
      for (let i = 0; i <= 6; i++) { const a = -PI * 0.3 - (i / 6) * PI * 0.62, r = i % 2 ? rx + 2.6 : rx + 0.6; ctx.lineTo(-0.5 + Math.cos(a) * r, -0.5 + Math.sin(a) * (ry + (i % 2 ? 2.6 : 0.6))); }
      for (let i = 6; i >= 0; i--) { const a = -PI * 0.3 - (i / 6) * PI * 0.62; ctx.lineTo(-0.5 + Math.cos(a) * (rx - 0.6), -0.5 + Math.sin(a) * (ry - 0.6)); }
    } else {
      const top = -0.5 - ry, w = 1.5, bot = gf === 0 ? H.hl + 0.4 : 2.0;
      ctx.moveTo(-w, bot); ctx.lineTo(-w, top + 1);
      for (let i = 0; i < 4; i++) { ctx.lineTo(-w + (i + 0.5) * (w / 2), top - 2.6 - (i % 2) * 0.6); ctx.lineTo(-w + (i + 1) * (w / 2), top - 0.3); }
      ctx.lineTo(w, bot); ctx.closePath();
    }
    ctx.fillStyle = sh(hc, -0.25); ctx.fill(); ctx.strokeStyle = OUT; ctx.lineWidth = 0.4; ctx.stroke();
    ctx.save(); ctx.clip(); ctx.fillStyle = C(hc); ctx.fillRect(gf === 3 ? -rx - 4 : -1.5, -ry - 5, gf === 3 ? rx * 2 + 4 : 1.6, ry * 2); ctx.restore();
    return;
  }
  capPath(ctx, ap, gf, d);
  ctx.fillStyle = sh(hc, -0.32); ctx.fill();
  if (st !== 0) { ctx.strokeStyle = OUT; ctx.lineWidth = 0.45; ctx.stroke(); }
  ctx.save(); ctx.clip();
  ctx.translate(lx * 0.65, -0.75); capPath(ctx, ap, gf, d); ctx.fillStyle = C(hc); ctx.fill(); ctx.translate(-lx * 0.65, 0.75);
  if (st === 0) { // buzz: stipple
    ctx.fillStyle = sh(hc, -0.4); ctx.globalAlpha = 0.45;
    for (let i = 0; i < 40; i++) { const a = (i * 2.399) % 6.28, r = (i * 0.618 % 1) * (rx + 0.3); ctx.fillRect(Math.cos(a) * r, -2.5 + Math.sin(a) * r * 0.8 - 1.5, 0.28, 0.28); }
    ctx.globalAlpha = 1;
  }
  const R = rx + H.v, RY = ry + H.v * 0.9, cx = gf === 3 ? -0.5 : 0;
  // glossy highlight band toward the light
  ctx.strokeStyle = sh(hc, st === 2 ? 0.45 : 0.3); ctx.lineWidth = (st === 2 ? 1.1 : 0.85) * (detail ? 0.7 : 1); ctx.globalAlpha = st === 0 ? 0.4 : detail ? 0.5 : 0.85;
  ctx.beginPath();
  if (lx < 0) ctx.ellipse(cx, -0.5, Math.max(1, R - 1.5), Math.max(1, RY - 1.5), 0, PI * 1.12, PI * 1.45);
  else ctx.ellipse(cx, -0.5, Math.max(1, R - 1.5), Math.max(1, RY - 1.5), 0, PI * 1.55, PI * 1.88);
  ctx.stroke(); ctx.globalAlpha = 1;
  // strands
  if (st !== 0) {
    ctx.strokeStyle = sh(hc, -0.42); ctx.lineWidth = detail ? 0.18 : 0.26; ctx.beginPath();
    const n = detail ? 14 : 6;
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n, a = PI * (1.05 + t * 0.9);
      const x0 = cx + Math.cos(a) * (R - 0.6), y0 = -0.5 + Math.sin(a) * (RY - 0.6);
      if (gf === 0) { ctx.moveTo(x0, y0); ctx.quadraticCurveTo(x0 * 0.7, y0 + 2, x0 * 0.85 + (st === 2 ? -1.4 : 0), H.hl + 0.3); }
      else if (gf === 1) { ctx.moveTo(x0, y0); ctx.quadraticCurveTo(x0 * 0.9, 0.5, x0 * 0.8, H.nape - 0.5); }
      else { ctx.moveTo(x0, y0); ctx.quadraticCurveTo(x0 - 1.5, y0 + 1.5, x0 - 2.6, y0 + 3.2); }
    }
    ctx.stroke();
  }
  if (st === 2 && gf === 0) { ctx.strokeStyle = sh(hc, -0.5); ctx.lineWidth = 0.3; ctx.beginPath(); ctx.moveTo(-1.6, H.hl); ctx.quadraticCurveTo(-1.9, -5, -1.2, -6.6); ctx.stroke(); }
  if (st === 8) { // cornrows
    ctx.strokeStyle = sh(hc, -0.55); ctx.lineWidth = 0.32; ctx.beginPath();
    for (let i = -2; i <= 2; i++) {
      if (gf === 3) { ctx.moveTo(1.8, -3 + i * 1.1); ctx.quadraticCurveTo(-1, -4.4 + i * 1.6, -rx, -1 + i * 1.3); }
      else { ctx.moveTo(i * 1.9, gf === 0 ? H.hl : -6); ctx.quadraticCurveTo(i * 2.3, -3.5, i * 2.0, gf === 0 ? -6.2 : 2.8); }
    }
    ctx.stroke();
  }
  ctx.restore();
  if (st === 3) { // curls: bumps around the silhouette
    for (let i = 0; i < 11; i++) {
      const a = PI * (0.95 + i * 0.11);
      if (gf === 3 && a > PI * 1.75) break;
      const x = cx + Math.cos(a) * (R - 0.4), y = -0.5 + Math.sin(a) * (RY - 0.4);
      ell(ctx, sh(hc, -0.32), x, y, 1.35, 1.25); ell(ctx, C(hc), x + lx * 0.3, y - 0.35, 0.95, 0.85);
      ell(ctx, sh(hc, 0.25), x + lx * 0.5, y - 0.6, 0.35, 0.3);
    }
  }
  if (st === 5 && gf === 1) { // ponytail down the back of the head
    ctx.beginPath(); ctx.moveTo(-1.1, -1.5); ctx.quadraticCurveTo(-1.7, 3.5, -0.2, 7.5); ctx.quadraticCurveTo(1.5, 3.5, 1.1, -1.5); ctx.closePath();
    ctx.fillStyle = sh(hc, -0.2); ctx.fill(); ctx.strokeStyle = OUT; ctx.lineWidth = 0.4; ctx.stroke();
    ell(ctx, C(hc), -0.3 + lx * 0.2, 2, 0.6, 2.6);
    ctx.fillStyle = C('#2a2a2e'); ctx.fillRect(-1.1, -1.4, 2.2, 0.8);
  }
  if (st === 5 && gf === 3) { ctx.fillStyle = C('#2a2a2e'); ctx.fillRect(-rx - 0.9, -2.6, 1.0, 1.6); }
  if (st === 8 && gf === 1) { braid(ctx, hc, -2.2, 1.5, -2.6, 10, lx); braid(ctx, hc, 2.2, 1.5, 2.6, 10, lx); }
  if (st === 4 && gf === 0) { // locks falling in front of the shoulders
    for (const s of [-1, 1]) {
      ctx.beginPath(); ctx.moveTo(s * (rx + 1.4), -0.5); ctx.quadraticCurveTo(s * (rx + 1.8), 5, s * (rx + 0.6), 8.4); ctx.lineTo(s * (rx - 0.9), 6.4); ctx.quadraticCurveTo(s * (rx - 0.5), 2, s * (rx - 1.0), -1); ctx.closePath();
      ctx.fillStyle = s === lx ? C(hc) : sh(hc, -0.2); ctx.fill(); ctx.strokeStyle = OUT; ctx.lineWidth = 0.4; ctx.stroke();
    }
  }
}

function drawCap(ctx: CanvasRenderingContext2D, ap: Appearance, gf: number, d: HeadDims, lx: number, hat: Hat) {
  const rx = d.rx, capt = hat === 'capt';
  const crown = capt ? '#151a28' : '#1e2840', band = capt ? '#d4b44e' : '#0b0f19';
  // hair showing under the cap
  if (ap.hairStyle !== 7) {
    ctx.fillStyle = sh(ap.hairColor, -0.1);
    if (gf === 0) { ctx.fillRect(-rx - 0.1, -2.8, 1.3, 2.8); ctx.fillRect(rx - 1.2, -2.8, 1.3, 2.8); }
    else if (gf === 1) { ctx.beginPath(); ctx.roundRect(-rx + 0.4, -3, (rx - 0.4) * 2, 5.4, [0, 0, 2.5, 2.5]); ctx.fill(); }
    else { ctx.beginPath(); ctx.moveTo(-rx - 0.4, -2.6); ctx.lineTo(0.6, -2.6); ctx.lineTo(0.6, 0.4); ctx.lineTo(-1.6, -0.6); ctx.lineTo(-2, 2.6); ctx.lineTo(-rx + 0.4, 2.4); ctx.closePath(); ctx.fill(); }
  }
  const cx = gf === 3 ? -0.6 : 0;
  // shadow the brow under the peak
  if (gf !== 1) { ctx.save(); headPath(ctx, d, gf); ctx.clip(); ell(ctx, 'rgba(10,12,20,0.28)', gf === 3 ? 2.6 : 0, -1.3, rx + 1, 1.5); ctx.restore(); }
  // crown
  ctx.beginPath(); ctx.moveTo(cx - rx - 0.7, -2.3); ctx.bezierCurveTo(cx - rx - 1.0, -7.4, cx + rx + 1.0, -7.4, cx + rx + 0.7, -2.3); ctx.closePath();
  ctx.fillStyle = sh(crown, -0.15); ctx.fill(); ctx.strokeStyle = OUT; ctx.lineWidth = 0.5; ctx.stroke();
  ctx.save(); ctx.clip(); ell(ctx, C(crown), cx + lx * 0.8, -4.6, rx + 0.4, 2.8); ctx.restore();
  // flat top catching the light
  ell(ctx, OUT, cx, -6.3, rx + 1.65, 1.95);
  ell(ctx, sh(crown, 0.12), cx, -6.3, rx + 1.4, 1.7);
  ell(ctx, sh(crown, 0.28), cx + lx * 1.6, -6.7, rx * 0.55, 0.7);
  // band
  ctx.fillStyle = C(band); ctx.fillRect(cx - rx - 0.7, -3.4, (rx + 0.7) * 2, 1.2);
  if (capt) { ctx.fillStyle = 'rgba(255,255,255,0.35)'; ctx.fillRect(cx - rx - 0.7, -3.4, (rx + 0.7) * 2, 0.3); }
  // badge
  if (gf !== 1) {
    const bx = gf === 3 ? rx - 0.6 : 0;
    ctx.fillStyle = C(OUTFIT.guard.trim); ctx.beginPath(); ctx.moveTo(bx, -5.6); ctx.lineTo(bx + 0.9, -4.9); ctx.lineTo(bx + 0.6, -3.8); ctx.lineTo(bx - 0.6, -3.8); ctx.lineTo(bx - 0.9, -4.9); ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,230,0.6)'; ctx.fillRect(bx - 0.4, -5.2, 0.4, 0.4);
  }
  // peak
  ctx.fillStyle = C('#07090e');
  if (gf === 0) { ctx.beginPath(); ctx.ellipse(0, -2.3, rx + 0.5, 1.8, 0, 0, PI); ctx.fill(); ctx.strokeStyle = 'rgba(255,255,255,0.28)'; ctx.lineWidth = 0.35; ctx.beginPath(); ctx.ellipse(0, -2.3, rx - 0.6, 1.1, 0, PI * 0.15, PI * 0.55); ctx.stroke(); if (capt) { ctx.strokeStyle = C('#d4b44e'); ctx.lineWidth = 0.35; ctx.beginPath(); ctx.ellipse(0, -2.3, rx - 0.2, 1.4, 0, PI * 0.2, PI * 0.8); ctx.stroke(); } }
  else if (gf === 3) { ctx.beginPath(); ctx.moveTo(rx * 0.4, -2.7); ctx.quadraticCurveTo(rx + 2.4, -2.9, rx + 3.6, -1.6); ctx.quadraticCurveTo(rx + 1.2, -1.4, rx * 0.4, -1.7); ctx.closePath(); ctx.fill(); }
}

/** Live facial features (expression, blinking, gaze, talking). In local coords facing 0 or 3. */
const EYE_COL = ['#3b2a1e', '#2e4a63', '#3d5a33', '#5a3b22', '#262626'];
function drawFace(ctx: CanvasRenderingContext2D, ap: Appearance, gf: number, eyes: Pose['eyes'], look: number, mouth: number, expr: number, detail: number) {
  const skin = ap.skin, capped = !!hatOf(ap);
  const ink = C('#1b1411');
  const browC = sh(ap.hairColor, -0.25);
  const lip = sh(skin, -0.42);
  const tired = expr === 1, angry = expr === 2, hurt = expr === 3, happy = expr === 4, sad = expr === 5;
  const side = gf === 3;
  const eyeY = 0.45;
  const eyeXs = side ? [3.2 + look * 0.35] : [-2.2 + look * 0.85, 2.2 + look * 0.85];
  const irisC = EYE_COL[(ap.skin.charCodeAt(2) + ap.hairColor.charCodeAt(3)) % EYE_COL.length];
  const brows: number[] = [];
  const quick = !detail && (eyes === 'open') && !hurt;
  if (quick) { // the common case at game zoom: batched rects
    const lid = tired ? 0.5 : happy ? 0.25 : 0, ey = eyeY + lid * 0.3, eh = 0.82 - lid * 0.55;
    ctx.fillStyle = 'rgba(248,244,236,0.6)'; ctx.beginPath();
    for (const x of eyeXs) ctx.rect(x - (side ? 0.55 : 0.9), ey - eh * 0.7, side ? 1.1 : 1.8, eh * 1.4);
    ctx.fill();
    ctx.fillStyle = ink; ctx.beginPath();
    for (const x of eyeXs) ctx.rect(x - 0.52 + (side ? 0.15 : 0), ey - eh, 1.04, eh * 2);
    ctx.fill();
    if (!lid) { ctx.fillStyle = 'rgba(255,255,255,0.75)'; ctx.beginPath(); for (const x of eyeXs) ctx.rect(x - 0.42, eyeY - 0.55, 0.42, 0.42); ctx.fill(); }
    if (tired) { ctx.strokeStyle = sh(skin, -0.5); ctx.lineWidth = 0.35; ctx.beginPath(); for (const x of eyeXs) { ctx.moveTo(x - 0.9, eyeY - 0.15); ctx.lineTo(x + 0.9, eyeY - 0.15); } ctx.stroke(); }
  }
  eyeXs.forEach((x, i) => {
    const e = hurt && i === 0 && eyes === 'open' ? 'squint' : eyes;
    const inner = side ? 1 : i === 0 ? 1 : -1; // direction toward the nose
    if (quick) { /* drawn above */ }
    else if (e === 'closed') { ctx.strokeStyle = ink; ctx.lineWidth = detail ? 0.35 : 0.42; ctx.beginPath(); ctx.moveTo(x - 0.85, eyeY + 0.2); ctx.quadraticCurveTo(x, eyeY + 0.75, x + 0.85, eyeY + 0.2); ctx.stroke(); }
    else if (e === 'squint') { ctx.strokeStyle = ink; ctx.lineWidth = 0.5; ctx.beginPath(); ctx.moveTo(x - 0.8, eyeY + 0.1); ctx.lineTo(x + 0.8, eyeY + 0.35 * inner); ctx.stroke(); }
    else if (e === 'x') { ctx.strokeStyle = ink; ctx.lineWidth = 0.4; ctx.beginPath(); ctx.moveTo(x - 0.7, eyeY - 0.7); ctx.lineTo(x + 0.7, eyeY + 0.7); ctx.moveTo(x + 0.7, eyeY - 0.7); ctx.lineTo(x - 0.7, eyeY + 0.7); ctx.stroke(); }
    else {
      const lid = tired ? 0.5 : happy ? 0.25 : 0;
      if (detail) {
        ell(ctx, '#f3eee6', x, eyeY, side ? 0.7 : 1.15, 0.78 - lid * 0.4);
        ell(ctx, irisC, x + (side ? 0.25 : look * 0.25), eyeY + 0.05, 0.6, 0.62 - lid * 0.3);
        ell(ctx, '#0c0a09', x + (side ? 0.25 : look * 0.25), eyeY + 0.05, 0.3, 0.32);
        ell(ctx, 'rgba(255,255,255,0.9)', x - 0.2, eyeY - 0.22, 0.17, 0.17);
        ctx.strokeStyle = sh(skin, -0.55); ctx.lineWidth = 0.28; ctx.beginPath(); ctx.ellipse(x, eyeY + lid * 0.5, side ? 0.75 : 1.2, 0.8 - lid * 0.4, 0, PI * 1.05, PI * 1.95); ctx.stroke();
      } else {
        const ey = eyeY + lid * 0.3, eh = 0.82 - lid * 0.55;
        ctx.fillStyle = 'rgba(248,244,236,0.6)'; ctx.fillRect(x - (side ? 0.55 : 0.9), ey - eh * 0.7, side ? 1.1 : 1.8, eh * 1.4);
        ctx.fillStyle = ink; ctx.fillRect(x - 0.52 + (side ? 0.15 : 0), ey - eh, 1.04, eh * 2);
      }
      if (tired && detail) { ctx.strokeStyle = sh(skin, -0.5); ctx.lineWidth = 0.35; ctx.beginPath(); ctx.moveTo(x - 0.9, eyeY - 0.15); ctx.lineTo(x + 0.9, eyeY - 0.15); ctx.stroke(); }
    }
    if ((tired || hurt) && detail) { ctx.strokeStyle = 'rgba(90,40,60,0.28)'; ctx.lineWidth = 0.35; ctx.beginPath(); ctx.moveTo(x - 0.7, eyeY + 1.05); ctx.quadraticCurveTo(x, eyeY + 1.35, x + 0.7, eyeY + 1.05); ctx.stroke(); }
    if (!capped || detail) {
      const by = eyeY - 1.95 + (angry ? 0.25 : 0) + (capped ? 0.3 : 0);
      const tilt = angry ? 0.75 : sad || tired || hurt ? -0.55 : happy ? -0.15 : 0.1; // + = inner end down
      brows.push(x - 1.05 * inner, by - tilt * 0.15, x, by - 0.4, x + 1.05 * inner, by + tilt * 0.6);
    }
  });
  if (brows.length) {
    ctx.strokeStyle = browC; ctx.lineWidth = detail ? 0.55 : 0.62; ctx.beginPath();
    for (let i = 0; i < brows.length; i += 6) { ctx.moveTo(brows[i], brows[i + 1]); ctx.quadraticCurveTo(brows[i + 2], brows[i + 3], brows[i + 4], brows[i + 5]); }
    ctx.stroke();
  }
  // mouth
  const mx = side ? 4.9 : look * 0.4, my = 3.75;
  if (hurt && mouth < 0.3) mouth = 0.35;
  ctx.lineCap = 'round';
  if (mouth > 0.08) {
    const w = side ? 0.55 : 1.0 + (angry ? 0.3 : 0), h = 0.35 + mouth * 0.9;
    ell(ctx, C('#3a1814'), mx, my + h * 0.3, w, h);
    if (angry || hurt) { ctx.fillStyle = 'rgba(240,236,226,0.85)'; ctx.fillRect(mx - w * 0.75, my - 0.05, w * 1.5, Math.min(0.42, h * 0.5)); }
  } else {
    ctx.strokeStyle = lip; ctx.lineWidth = detail ? 0.42 : 0.5; ctx.beginPath();
    const w = side ? 0.7 : 1.1;
    if (happy) { ctx.moveTo(mx - w - 0.2, my - 0.25); ctx.quadraticCurveTo(mx, my + 0.9, mx + w + 0.2, my - 0.25); }
    else if (sad || angry) { ctx.moveTo(mx - w, my + 0.35); ctx.quadraticCurveTo(mx, my - 0.35, mx + w, my + 0.35); }
    else if (tired) { ctx.moveTo(mx - w, my + 0.1); ctx.lineTo(mx + w, my + 0.25); }
    else { ctx.moveTo(mx - w, my); ctx.quadraticCurveTo(mx, my + 0.22, mx + w, my - 0.05); }
    ctx.stroke();
    if (detail && !side) { ell(ctx, sh(skin, -0.18), mx, my + 0.75, 0.9, 0.3); }
  }
  if (hurt) ell(ctx, 'rgba(110,40,80,0.33)', side ? 2.6 : -2.7, 1.9, 1.1, 0.8); // bruise
  // glasses
  if (ap.mark === 4) {
    ctx.strokeStyle = C('#1c1c1f'); ctx.lineWidth = detail ? 0.32 : 0.38;
    for (const x of eyeXs) { ctx.beginPath(); ctx.roundRect(x - (side ? 0.9 : 1.35), eyeY - 0.95, side ? 1.8 : 2.7, 1.9, 0.6); ctx.stroke(); }
    ctx.beginPath();
    if (side) { ctx.moveTo(eyeXs[0] - 0.9, eyeY - 0.4); ctx.lineTo(-0.6, eyeY - 0.2); }
    else { ctx.moveTo(eyeXs[0] + 1.35, eyeY - 0.3); ctx.lineTo(eyeXs[1] - 1.35, eyeY - 0.3); }
    ctx.stroke();
    ctx.fillStyle = 'rgba(220,235,255,0.22)'; for (const x of eyeXs) ctx.fillRect(x - 0.9, eyeY - 0.75, 0.6, 0.5);
  }
}

// ───────────────────────── lying down ─────────────────────────
function drawSleeper(ctx: CanvasRenderingContext2D, ap: Appearance, cx: number, headY: number, len: number, blanket: string, t: number, seed: number) {
  const br = Math.sin(t * 1.5 + seed) * 0.5 + 0.5;
  const o = OUTFIT[ap.outfit] || OUTFIT.inmate;
  const B = bodyOf(ap);
  // head on the pillow (slightly smaller: seen from above at an angle)
  ctx.save(); ctx.translate(cx, headY + 0.5);
  if (TINT > 0.02) paintHead(ctx, ap, 0, 0); else blit(ctx, headSprite(ap, 0), HB.x, HB.y);
  drawFace(ctx, ap, 0, 'closed', 0, 0, 0, 0);
  ctx.restore();
  // blanket over the body, chest rising and falling
  const top = headY + 5.5, w = 9 + (B.sh - 7) * 0.6;
  ctx.fillStyle = 'rgba(8,10,16,0.18)'; ctx.beginPath(); ctx.roundRect(cx - w + 1.2, top + 1.2, w * 2, len, [3, 3, 5, 5]); ctx.fill();
  ctx.fillStyle = C(blanket); ctx.beginPath(); ctx.roundRect(cx - w, top, w * 2, len, [3, 3, 5, 5]); ctx.fill();
  ctx.strokeStyle = OUT; ctx.lineWidth = 0.5; ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,0.10)'; ctx.beginPath(); ctx.ellipse(cx - 1, top + 7, w * 0.75, 3.5 + br * 1.1, 0, 0, 7); ctx.fill();
  ctx.fillStyle = 'rgba(0,0,0,0.16)'; ctx.beginPath(); ctx.ellipse(cx - 2.5, top + len - 7, 2.6, 4, 0, 0, 7); ctx.ellipse(cx + 2.5, top + len - 7, 2.6, 4, 0, 0, 7); ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.14)'; ctx.lineWidth = 0.5; ctx.beginPath(); ctx.moveTo(cx + 2, top + 13); ctx.quadraticCurveTo(cx + 4, top + len * 0.6, cx + 1, top + len - 4); ctx.moveTo(cx - w + 2, top + 12); ctx.quadraticCurveTo(cx - 3, top + 16, cx - 4, top + 22); ctx.stroke();
  ctx.fillStyle = 'rgba(0,0,0,0.14)'; ctx.fillRect(cx + w - 2.5, top + 2, 2.5, len - 6);
  ctx.fillStyle = C('#e7e3d8'); ctx.fillRect(cx - w, top, w * 2, 3.2);
  ctx.fillStyle = 'rgba(0,0,0,0.12)'; ctx.fillRect(cx - w, top + 2.6, w * 2, 0.6);
  // one arm resting over the covers
  const sa: Pt = [cx + w - 2.5, top + 2], ha: Pt = [cx + 2, top + 12.5 + br * 0.6];
  ctx.lineCap = 'round';
  segL(ctx, B.arm + 0.9, OUT, sa, ha);
  segL(ctx, B.arm, o.sleeve === 'long' ? C(o.body) : sh(o.body, -0.05), sa, lerpP(sa, ha, 0.5));
  segL(ctx, B.arm * 0.82, o.sleeve === 'long' ? C(o.body) : C(ap.skin), lerpP(sa, ha, 0.5), ha);
  ell(ctx, OUT, ha[0], ha[1], 2.2, 2.2); ell(ctx, C(ap.skin), ha[0], ha[1], 1.8, 1.8);
  if (ap.accent && ap.outfit === 'inmate') { ctx.lineCap = 'butt'; segL(ctx, B.arm + 0.4, C(ap.accent), lerpP(sa, ha, 0.15), lerpP(sa, ha, 0.35)); ctx.lineCap = 'round'; }
}

function drawInBed(ctx: CanvasRenderingContext2D, p: Person, b: NonNullable<Anim['bed']>, t: number) {
  const X = b.x * TILE, Y0 = b.y * TILE;
  ctx.save();
  if (b.w > b.h) { // infirmary bed: pillow on the left
    ctx.translate(X + 13, Y0 + 3); ctx.rotate(-PI / 2);
    drawSleeper(ctx, p.ap, 0, 0, 38, '#9fc4d6', t, p.id);
  } else if (b.h >= 2 && b.upper) {
    drawSleeper(ctx, p.ap, X + 16, Y0 - 15.5, 32, '#5c6f86', t, p.id);
  } else {
    // lower bunk: the upper frame hides the head; show the covered body below it
    const hidden = b.h >= 2 ? Y0 + 27.5 : -1e9;
    ctx.beginPath(); ctx.rect(X, hidden, b.w * TILE, 80); ctx.clip();
    drawSleeper(ctx, p.ap, X + 16, Y0 + 5, b.h * TILE - 18, '#5c6f86', t, p.id);
  }
  ctx.restore();
  if (p.anim) { p.anim.hx = X + (b.w > b.h ? 13 : 16); p.anim.hy = b.w > b.h ? Y0 + 3 : b.upper ? Y0 - 15 : Y0 + 22; }
}

function drawFloored(ctx: CanvasRenderingContext2D, p: Person, a: Anim, x: number, y: number, t: number, ang: number, flat: number) {
  // shadow stretches as the body hits the floor
  ctx.fillStyle = 'rgba(8,10,16,0.3)';
  ctx.beginPath(); ctx.ellipse(Math.sin(ang) * 16 + 1, 1, 10 + flat * 10, 4.5 + flat, 0, 0, 7); ctx.fill();
  const P = basePose(0, t, p.id, BUILD_W[p.ap.build] ?? 1, 0, 0, 0);
  const tw = 16 * (BUILD_W[p.ap.build] ?? 1);
  P.hands = [v3(0, -6 - flat * 6, tw / 2 + 3 * flat), v3(1, -8 - flat * 2, -tw / 2 - 2 * flat)];
  P.feet = [v3(0, -1.5, 3.8), v3(0, -1.5, -3.2)];
  P.eyes = 'x'; P.noShadow = true; P.mouth = 0.4; P.expr = 3;
  ctx.save();
  ctx.translate(x, y); ctx.rotate(ang); ctx.scale(1, 1 - flat * 0.12);
  drawRig(ctx, p.ap, 0, 0, P);
  ctx.restore();
  const hx = x + Math.sin(ang) * 30, hy = y - Math.cos(ang) * 30;
  a.hx = hx; a.hy = hy;
  if (flat > 0.95 && p.ko > 0 && !p.dead) { // dizzy stars (not for the dead)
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

/** Push-ups: the side-view figure laid horizontal, chest to the floor, pivoting on the toes. */
function drawPushup(ctx: CanvasRenderingContext2D, p: Person, a: Anim, x: number, y: number, t: number) {
  const left = Math.cos(a.fdir) < 0, s = left ? -1 : 1;
  const k = (a.actT / 1.4) % 1, up = k < 0.45 ? ease(k / 0.45) : 1 - ease((k - 0.45) / 0.55);
  const tilt = 0.08 + up * 0.17, len = 21;
  const P = basePose(3, t, p.id, BUILD_W[p.ap.build] ?? 1, 0, 0, 0);
  const reach = len * Math.sin(tilt) + 1.2; // shoulder height above the floor = straight-arm length
  P.hands = [v3(reach, -15.5, 2.2), v3(reach - 0.4, -15.5, -2.2)];
  P.feet = [v3(0.8, -1.5, 1.6), v3(0.8, -1.5, -1.6)];
  P.noShadow = true; P.breath = 0; P.eyes = up < 0.3 ? 'squint' : 'open'; P.expr = up < 0.3 ? 1 : 0; P.mouth = up < 0.2 ? 0.3 : 0;
  ctx.fillStyle = 'rgba(8,10,16,0.26)'; ctx.beginPath(); ctx.ellipse(x + s * 3 + 1, y + 1, 19, 3.6, 0, 0, 7); ctx.fill();
  ctx.save(); ctx.translate(x - s * 13, y); if (left) ctx.scale(-1, 1);
  ctx.rotate(PI / 2 - tilt);
  drawRig(ctx, p.ap, 0, 0, P);
  ctx.restore();
  a.hx = x + s * 14; a.hy = y - 8 - up * 4;
}

/** Draw an in-world character using its animation state. */
export function drawActor(ctx: CanvasRenderingContext2D, p: Person, g: Game, t: number) {
  const a = p.anim;
  const flash = p === g.player ? Math.max(g.hitFlash, p.flash) : p.flash;
  if (!a) { drawPerson(ctx, p.ap, p.x, p.y, p.dir, p.moving ? p.walk : 0, { sleeping: p.sleeping, ko: p.ko > 0, flash }); return; }
  TINT_W = a.hitT > 0.8; TINT = TINT_W ? 0.75 : flash * 0.55;
  setRes(ctx);
  try {
    if ((p.sleeping || a.act === 'rest') && a.bed) { drawInBed(ctx, p, a.bed, t); return; }
    if (p.ko > 0 || a.riseT > 0) {
      const f = p.ko > 0 ? bounceOut(Math.max(0, a.koT) / 0.42) : ease(a.riseT / 0.45);
      drawFloored(ctx, p, a, p.x + a.ox, p.y + a.oy, t, a.koSide * PI / 2 * f, f);
      return;
    }
    if (a.act === 'pushup') { drawPushup(ctx, p, a, p.x + a.ox, p.y + a.oy, t); return; }
    const P = buildPose(p, a, g, t);
    let lx = 0, ly = 0;
    if (a.punchT > 0.07 && a.punchT < 0.3) { const s = a.punchT < 0.19 ? 1 : 1 - (a.punchT - 0.19) / 0.11; lx = Math.cos(p.dir) * 3.5 * s; ly = Math.sin(p.dir) * 2.5 * s; }
    if (a.act === 'sit') ly += a.face === 0 ? 7 : -9; // tuck seated diners against the table
    const x = p.x + a.ox + lx, y = p.y + a.oy + ly;
    drawRig(ctx, p.ap, x, y, P);
    a.hx = x; a.hy = y - 31 + P.crouch - P.jump;
  } finally { TINT = 0; TINT_W = false; }
}

/** Legacy entry point (character creator preview, fallback). (x,y) = feet; dir: radians, 0 = right. */
export function drawPerson(ctx: CanvasRenderingContext2D, ap: Appearance, x: number, y: number, dir: number, walk: number, opts: { sleeping?: boolean; ko?: boolean; flash?: number; carry?: boolean; t?: number } = {}) {
  const bw = BUILD_W[ap.build] ?? 1;
  TINT = (opts.flash || 0) * 0.55; TINT_W = false;
  setRes(ctx);
  try {
    const t = opts.t ?? performance.now() / 1000;
    if (opts.sleeping || opts.ko) {
      ctx.save(); ctx.translate(x, y);
      ctx.fillStyle = 'rgba(8,10,16,0.25)'; ctx.beginPath(); ctx.ellipse(1, 1, 16, 9, 0, 0, 7); ctx.fill();
      ctx.rotate(-PI / 2); ctx.translate(-14, 0);
      drawSleeper(ctx, ap, 0, 0, 26, '#5c6f86', t, 1);
      ctx.restore();
      return;
    }
    const c = Math.cos(dir), s = Math.sin(dir);
    const face: Face = Math.abs(c) > Math.abs(s) ? (c > 0 ? 3 : 2) : s > 0 ? 0 : 1;
    const P = basePose(face, t, 1, bw, walk ? 1 : 0, 0, walk);
    if (!walk) P.breath = Math.sin(t * 2.1) * 0.5 + 0.5;
    if (((t + 0.7) % 3.9) < 0.12) P.eyes = 'closed';
    if (opts.carry) { P.hands = [v3(6, -13, 5), v3(6, -13, -5)]; P.prop = box; }
    drawRig(ctx, ap, x, y, P);
  } finally { TINT = 0; }
}

// ───────────────────────── portraits ─────────────────────────
const MOOD_EXPR: Record<string, number> = { neutral: 0, angry: 2, happy: 4, sad: 5 };
/** Bust portrait for dialogue & creator, built from the same head as the in-world figure. Draws into a size x size square. */
export function drawPortrait(ctx: CanvasRenderingContext2D, ap: Appearance, size: number, mood: 'neutral' | 'angry' | 'happy' | 'sad' = 'neutral') {
  const s = size / 200;
  const o = OUTFIT[ap.outfit] || OUTFIT.inmate;
  const B = bodyOf(ap);
  ctx.save();
  ctx.scale(s, s);
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  // backdrop: mugshot wall with a height chart, lit from the upper left
  const bg = ctx.createRadialGradient(70, 60, 10, 100, 100, 160);
  bg.addColorStop(0, '#46505b'); bg.addColorStop(1, '#14181d');
  ctx.fillStyle = bg; ctx.fillRect(0, 0, 200, 200);
  ctx.strokeStyle = 'rgba(255,255,255,0.07)'; ctx.lineWidth = 1;
  for (let y = 20; y < 200; y += 20) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(200, y); ctx.stroke(); }
  ctx.fillStyle = 'rgba(255,255,255,0.18)'; ctx.font = '7px monospace';
  for (let y = 20, h = 6; y < 200; y += 20, h -= 0.5) ctx.fillText(`${Math.floor(h)}'${Math.round((h % 1) * 12)}"`, 4, y - 2);
  // cast shadow of the subject on the wall (down-right)
  ctx.fillStyle = 'rgba(0,0,0,0.22)'; ctx.beginPath(); ctx.ellipse(118, 98, 56, 62, 0, 0, 7); ctx.fill();
  ctx.beginPath(); ctx.ellipse(116, 220, 110 * (B.sh / 7), 70, 0, PI, 0); ctx.fill();

  // shoulders / chest
  const k = 8.4; // world units → portrait units
  const SW = Math.min(96, B.sh * k * 1.38), top = 150;
  const bust = () => { ctx.beginPath(); ctx.moveTo(100 - SW, 210); ctx.lineTo(100 - SW, 182); ctx.quadraticCurveTo(100 - SW + 2, top + 2, 100 - SW + 30, top); ctx.lineTo(100 + SW - 30, top); ctx.quadraticCurveTo(100 + SW - 2, top + 2, 100 + SW, 182); ctx.lineTo(100 + SW, 210); ctx.closePath(); };
  // neck
  const nw = B.neck * k * 0.95;
  ctx.fillStyle = shade(ap.skin, -0.16); ctx.fillRect(100 - nw, 118, nw * 2, 40);
  ctx.fillStyle = 'rgba(0,0,0,0.16)'; ctx.fillRect(100 - nw, 118, nw * 2, 12); ctx.fillRect(100 + nw * 0.35, 118, nw * 0.65, 40);
  if (ap.mark === 2) { ctx.strokeStyle = 'rgba(28,40,72,0.75)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(100 + nw * 0.1, 134); ctx.quadraticCurveTo(100 + nw * 0.8, 136, 100 + nw * 0.3, 148); ctx.moveTo(100 + nw * 0.7, 132); ctx.lineTo(100 + nw * 0.85, 146); ctx.stroke(); ctx.beginPath(); ctx.arc(100 + nw * 0.45, 140, 3, 0, 7); ctx.stroke(); }
  if (ap.ink) drawInkPortrait(ctx, ap.ink, nw);
  bust();
  ctx.fillStyle = o.body; ctx.fill();
  ctx.save(); ctx.clip();
  const sg = ctx.createLinearGradient(100 - SW, 0, 100 + SW, 0);
  sg.addColorStop(0, 'rgba(255,255,255,0.12)'); sg.addColorStop(0.45, 'rgba(0,0,0,0)'); sg.addColorStop(1, 'rgba(0,0,0,0.3)');
  ctx.fillStyle = sg; ctx.fillRect(0, top - 5, 200, 60);
  ctx.fillStyle = 'rgba(255,255,255,0.12)'; ctx.fillRect(0, top, 200, 2.5);
  // arm seams
  ctx.strokeStyle = 'rgba(0,0,0,0.25)'; ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.moveTo(100 - SW + 24, top + 2); ctx.quadraticCurveTo(100 - SW + 20, 182, 100 - SW + 24, 205); ctx.moveTo(100 + SW - 24, top + 2); ctx.quadraticCurveTo(100 + SW - 20, 182, 100 + SW - 24, 205); ctx.stroke();
  const dk = shade(o.body, -0.3), lt = shade(o.body, 0.14);
  const tri = (c: string, ...p: number[]) => { ctx.fillStyle = c; ctx.beginPath(); ctx.moveTo(p[0], p[1]); for (let i = 2; i < p.length; i += 2) ctx.lineTo(p[i], p[i + 1]); ctx.closePath(); ctx.fill(); };
  switch (ap.outfit) {
    case 'inmate':
      tri('#d9d4c6', 100 - nw - 2, top, 100, top + 22, 100 + nw + 2, top); // undershirt
      tri(dk, 100 - nw - 2, top, 100, top + 26, 100 - nw - 6, top + 6);
      tri(lt, 100, top + 26, 100 - nw - 10, top - 3, 100 - nw - 18, top + 14);
      tri(lt, 100, top + 26, 100 + nw + 10, top - 3, 100 + nw + 18, top + 14);
      ctx.strokeStyle = dk; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(100, top + 26); ctx.lineTo(100, 205); ctx.stroke();
      ctx.fillStyle = o.trim; ctx.fillRect(112, 172, 38, 17);
      ctx.fillStyle = '#222'; ctx.font = 'bold 11px monospace'; ctx.fillText(ap.number || '00000', 115, 184.5);
      ctx.strokeStyle = 'rgba(0,0,0,0.18)'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(60, 176); ctx.lineTo(88, 176); ctx.stroke();
      break;
    case 'guard': case 'captain': case 'disguised': {
      tri('#d6dbe2', 100 - nw, top, 100, top + 16, 100 + nw, top);
      tri(lt, 100, top + 18, 100 - nw - 9, top - 3, 100 - nw - 12, top + 12);
      tri(lt, 100, top + 18, 100 + nw + 9, top - 3, 100 + nw + 12, top + 12);
      ctx.fillStyle = ap.outfit === 'captain' ? o.trim : shade(o.body, -0.25);
      ctx.fillRect(100 - SW + 6, top + 1, 26, 7); ctx.fillRect(100 + SW - 32, top + 1, 26, 7);
      ctx.strokeStyle = shade(o.body, -0.35); ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(100, top + 18); ctx.lineTo(100, 205); ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.6)'; for (let i = 0; i < 2; i++) { ctx.beginPath(); ctx.arc(100, top + 28 + i * 18, 2, 0, 7); ctx.fill(); }
      // badge
      ctx.fillStyle = o.trim; ctx.beginPath(); ctx.moveTo(128, 168); ctx.lineTo(142, 168); ctx.lineTo(141, 180); ctx.lineTo(135, 188); ctx.lineTo(129, 180); ctx.closePath(); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,220,0.6)'; ctx.fillRect(131, 170, 4, 4);
      ctx.fillStyle = '#cfd3d6'; ctx.fillRect(60, 170, 22, 5);
      // shoulder radio
      ctx.fillStyle = '#0e1012'; ctx.beginPath(); ctx.roundRect(42, 158, 13, 22, 2); ctx.fill(); ctx.fillRect(47, 140, 3, 18);
      ctx.fillStyle = '#6cff7a'; ctx.fillRect(51, 162, 2, 2);
      break;
    }
    case 'warden':
      tri('#eeeae2', 100 - nw - 6, top - 2, 100, 205, 100 + nw + 6, top - 2);
      tri(o.trim, 96, top + 4, 104, top + 4, 108, 205, 92, 205);
      ctx.fillStyle = shade(o.trim, -0.3); ctx.fillRect(95.5, top + 4, 9, 7);
      tri(lt, 100 - nw - 6, top - 2, 100 - nw - 22, top + 18, 100 - nw - 10, top + 22, 98, 205);
      tri(lt, 100 + nw + 6, top - 2, 100 + nw + 22, top + 18, 100 + nw + 10, top + 22, 102, 205);
      ctx.fillStyle = '#e9e3d0'; ctx.fillRect(132, 176, 14, 5);
      break;
    case 'nurse':
      tri(shade(o.body, -0.2), 100 - nw - 4, top, 100, top + 26, 100 + nw + 4, top);
      ctx.fillStyle = '#c0392b'; ctx.fillRect(130, 170, 6, 18); ctx.fillRect(124, 176, 18, 6);
      ctx.strokeStyle = '#2c3034'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(100 - nw - 14, top - 2); ctx.quadraticCurveTo(100 - nw - 12, 190, 96, 196); ctx.moveTo(100 + nw + 14, top - 2); ctx.quadraticCurveTo(100 + nw + 6, 175, 108, 182); ctx.stroke();
      ctx.fillStyle = '#c3c9ce'; ctx.beginPath(); ctx.arc(98, 197, 5, 0, 7); ctx.fill();
      break;
    case 'civilian':
      tri(o.trim, 100 - nw - 6, top - 2, 100 + nw + 6, top - 2, 104, 205, 96, 205);
      ctx.strokeStyle = shade(o.body, -0.3); ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(100 - nw - 6, top); ctx.lineTo(95, 205); ctx.moveTo(100 + nw + 6, top); ctx.lineTo(105, 205); ctx.stroke();
      break;
  }
  if (ap.accent && ap.outfit === 'inmate') { // the armband shows on the near sleeve
    ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.fillRect(100 + SW - 24, 186, 26, 14);
    ctx.fillStyle = ap.accent; ctx.fillRect(100 + SW - 23, 187, 24, 11);
    ctx.fillStyle = 'rgba(255,255,255,0.25)'; ctx.fillRect(100 + SW - 23, 187, 24, 2.5);
  }
  ctx.restore();
  bust(); ctx.strokeStyle = 'rgba(10,10,12,0.5)'; ctx.lineWidth = 1.6; ctx.stroke();

  // head: the in-game head at portrait scale, with the detailed eye pass
  ctx.save(); ctx.translate(100, 84); ctx.scale(k, k);
  paintHead(ctx, ap, 0, 1);
  drawFace(ctx, ap, 0, 'open', 0, 0, MOOD_EXPR[mood] ?? 0, 1);
  ctx.restore();
  // soft studio rim light from the upper left
  const rim = ctx.createLinearGradient(0, 0, 200, 200);
  rim.addColorStop(0, 'rgba(255,240,220,0.06)'); rim.addColorStop(0.5, 'rgba(0,0,0,0)'); rim.addColorStop(1, 'rgba(0,0,0,0.12)');
  ctx.fillStyle = rim; ctx.fillRect(0, 0, 200, 200);
  ctx.restore();
}

/** A self-made crew's tattoo design, centred on x, top at y (≈14px tall at s=1). Also used by the founding screen. */
export function drawCrewMark(ctx: CanvasRenderingContext2D, design: string, x: number, y: number, s: number) {
  ctx.save(); ctx.translate(x, y); ctx.scale(s, s); ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.lineWidth = 1.4;
  ctx.beginPath();
  if (design === 'crown') { ctx.moveTo(-6, 12); ctx.lineTo(-6, 4); ctx.lineTo(-3, 8); ctx.lineTo(0, 1); ctx.lineTo(3, 8); ctx.lineTo(6, 4); ctx.lineTo(6, 12); ctx.closePath(); ctx.stroke(); ctx.fillRect(-6, 11, 12, 2); }
  else if (design === 'star') { for (let i = 0; i < 5; i++) { const a = -Math.PI / 2 + i * Math.PI * 4 / 5; const px = Math.cos(a) * 6.5, py = 7 + Math.sin(a) * 6.5; if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py); } ctx.closePath(); ctx.stroke(); }
  else if (design === 'dagger') { ctx.moveTo(0, 0); ctx.lineTo(1.6, 3); ctx.lineTo(1.2, 9); ctx.lineTo(-1.2, 9); ctx.lineTo(-1.6, 3); ctx.closePath(); ctx.fill(); ctx.beginPath(); ctx.moveTo(-4.5, 9.4); ctx.lineTo(4.5, 9.4); ctx.moveTo(0, 9.4); ctx.lineTo(0, 13.5); ctx.stroke(); }
  else if (design === 'lock') { ctx.arc(0, 5.5, 3.4, Math.PI, 0); ctx.stroke(); ctx.fillRect(-5, 5.5, 10, 8); }
  else { ctx.strokeRect(-6.5, 3, 6, 6); ctx.strokeRect(0.5, 5, 6, 6); ctx.fillRect(-4.2, 5.2, 1.6, 1.6); ctx.fillRect(2.7, 7.2, 1.6, 1.6); } // dice: snake eyes
  ctx.restore();
}

/** Gang ink on the neck of a portrait (the forearm isn't in frame, so every crew's mark shows here). */
function drawInkPortrait(ctx: CanvasRenderingContext2D, ink: string, nw: number) {
  ctx.save();
  const INK = 'rgba(20,28,54,0.85)';
  ctx.strokeStyle = INK; ctx.fillStyle = INK; ctx.lineCap = 'round';
  const x = 100 - nw * 0.38, y0 = 135; // the visible strip of neck between jaw and collar
  if (ink === 'pier') { // anchor with a 9 beside it
    ctx.lineWidth = 1.7; ctx.beginPath();
    ctx.moveTo(x, y0 + 1); ctx.lineTo(x, y0 + 13); ctx.moveTo(x - 4, y0 + 4); ctx.lineTo(x + 4, y0 + 4);
    ctx.moveTo(x - 5.5, y0 + 9); ctx.quadraticCurveTo(x, y0 + 16, x + 5.5, y0 + 9); ctx.stroke();
    ctx.font = '700 10px Oswald, sans-serif'; ctx.textAlign = 'center'; ctx.fillText('9', x + 10, y0 + 11);
  } else if (ink === 'table') { // spade with NSS beside it
    ctx.beginPath(); ctx.moveTo(x, y0); ctx.bezierCurveTo(x + 7, y0 + 5, x + 6.5, y0 + 10.5, x + 1.6, y0 + 9.6); ctx.lineTo(x + 2.5, y0 + 13.5); ctx.lineTo(x - 2.5, y0 + 13.5); ctx.lineTo(x - 1.6, y0 + 9.6); ctx.bezierCurveTo(x - 6.5, y0 + 10.5, x - 7, y0 + 5, x, y0); ctx.fill();
    ctx.font = '700 7px Oswald, sans-serif'; ctx.textAlign = 'left'; ctx.fillText('NSS', x + 7, y0 + 11);
  } else if (ink.startsWith('c:')) { // your own crew: design + initials
    const [, design, init] = ink.split(':');
    drawCrewMark(ctx, design, x, y0, 1);
    ctx.font = '700 7px Oswald, sans-serif'; ctx.textAlign = 'left'; ctx.fillText((init || '').slice(0, 4), x + 7.5, y0 + 11);
  } else if (ink === 'count') { // tally marks: years inside
    ctx.lineWidth = 1.5; ctx.beginPath();
    for (let k = 0; k < 4; k++) { ctx.moveTo(x - 6 + k * 3.4, y0 + 1); ctx.lineTo(x - 6 + k * 3.4, y0 + 13); }
    ctx.moveTo(x - 8, y0 + 11); ctx.lineTo(x + 6, y0 + 3);
    ctx.moveTo(x + 9, y0 + 3); ctx.lineTo(x + 9, y0 + 13); ctx.moveTo(x + 12.4, y0 + 3); ctx.lineTo(x + 12.4, y0 + 13); ctx.stroke();
  }
  ctx.restore();
}
