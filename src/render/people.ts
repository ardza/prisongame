import { shade, clamp, angleDiff } from '../core/util';
import type { Person, Anim } from '../game/person';
import type { Game } from '../game/game';
import { TILE } from '../world/map';
import { kitOf, ramp, isAged, isFem, signature, seedOf, rng, hex, css, mix, mute, path, fill, strokeL, blob, OUTL } from './grit';
import type { Kit, Ramp, Pt } from './grit';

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
  /** stride counter-rotation, -1..1 (shoulders turn against the hips while walking) */
  twist: number;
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
  if (l.startsWith('keister') || l.startsWith('retriev')) return 'keister';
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
      bed = Object.assign({ x: o.x, y: o.y, w: o.w, h: o.h, upper }, { single: o.kind !== 'bunk' });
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
    else if (act === 'keister') a.actDir = -PI / 2;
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
  const legA = 4.2 + run * 2.6, lift = (0.9 + run * 2.6) * amp;
  const armA = 4.6 + run * 2.2;
  const tw = 16 * bw;
  // arms counter-swing the legs; the arm swinging forward bends at the elbow and drifts in toward the body
  const f0 = -sR * amp, f1 = sR * amp, up0 = Math.max(0, f0) * (0.9 + run * 0.6), up1 = Math.max(0, f1) * (0.9 + run * 0.6);
  return {
    face, t, seed, amp, run,
    crouch: 0, lean: amp * 0.05 + run * 0.17, bob: -(1 - Math.abs(sR)) * (1.35 + run * 0.8) * amp, breath: 0, sway: sR * 0.55 * amp, jump: 0, twist: sR * amp,
    hands: [v3(f0 * armA + run * 2.5, -5.6 - run * 3.6 - up0, tw / 2 - 0.4 - up0 * 0.6), v3(f1 * armA + run * 2.5, -5.6 - run * 3.6 - up1, -tw / 2 + 0.4 + up1 * 0.6)],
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
  if (p.ap.outfit === 'riot' && !a.act && !p.carry) riotGear(P);
  if (isCuffed(p, g)) applyAction(P, 'cuffed', t, p, bw);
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
    case 'cuffed': { // zip-tied on his knees in the dirt, hands behind his back
      P.seated = false; P.bench = false; P.prop = null; P.crouch = 4.6; P.lean = 0.12; P.headDy = 1.1; P.sway = 0;
      H[0] = v3(-3.5, -6.5, 2.2); H[1] = v3(-3.5, -6.5, -2.2); P.fist = [0.9, 0.9];
      F[0] = v3(-5.5, -1.5, 3.2 * bw); F[1] = v3(-5.5, -1.5, -3.2 * bw);
      P.eyes = Math.sin(T * 0.7 + P.seed) > 0.6 ? 'closed' : 'squint'; P.look = Math.sin(T * 0.4 + P.seed) * 0.5;
      break;
    }
    case 'keister': { // turned to the wall, crouched, doing something nobody wants to watch
      const jig = Math.sin(T * 7) * 0.6;
      P.crouch = 3; P.lean = 0.18; P.headDy = 0.6;
      H[0] = v3(-3.2, -6 + jig, 1.6); H[1] = v3(-2.6, -7.5, -2.4);
      F[0] = v3(0.5, -1.5, 4 * bw); F[1] = v3(0.5, -1.5, -4 * bw);
      P.eyes = 'squint'; P.expr = 1;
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

/** Riot team: shield up on the left arm, the right hand free for the baton. */
function riotGear(P: Pose) {
  P.hands[1] = v3(6.5, -12.5, -3.2);
  P.fist[1] = 1.1;
  const prev = P.prop;
  P.prop = (ctx, PP, pr) => { prev?.(ctx, PP, pr); riotShield(ctx, PP, pr); };
  if (P.face === 1) P.propBack = true; else P.propTop = true;
}
/** zip-tied after a riot (render/riotfx.ts tags them) */
function isCuffed(p: Person, g: Game) { return !!g.riot?.cur?.rioters.get(p.id)?.cuffed; }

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
const riotShield: PropFn = (ctx, P, pr) => {
  const l = pr(P.hands[1]);
  ctx.save();
  if (P.face >= 2) { // edge-on: a thick slab held in front
    const sx = l[0] + 2.2;
    ctx.beginPath(); ctx.rect(sx - 1.4, l[1] - 15, 2.8, 25);
    ctx.strokeStyle = OUTL; ctx.lineWidth = 1; ctx.stroke(); ctx.fillStyle = C('rgba(120,152,172,0.7)'); ctx.fill();
    ctx.fillStyle = C('rgba(230,240,248,0.4)'); ctx.fillRect(sx - 1.1, l[1] - 14, 0.7, 22);
  } else {
    const sx = l[0] - 6.5, sy = l[1] - 14;
    ctx.beginPath(); ctx.roundRect(sx, sy, 13, 25, 1.6);
    ctx.strokeStyle = OUTL; ctx.lineWidth = 1.1; ctx.stroke(); ctx.fillStyle = C('rgba(118,150,170,0.42)'); ctx.fill();
    ctx.fillStyle = C('rgba(18,22,26,0.88)'); ctx.fillRect(sx + 0.6, sy + 5, 11.8, 3.4);
    ctx.fillStyle = C('#dfe5ea'); ctx.font = 'bold 2.6px sans-serif'; ctx.textAlign = 'center'; ctx.fillText('RIOT', sx + 6.5, sy + 7.6);
    ctx.fillStyle = C('rgba(230,240,248,0.32)'); ctx.fillRect(sx + 1.4, sy + 1, 1, 22);
    ctx.strokeStyle = C('rgba(20,24,28,0.5)'); ctx.lineWidth = 0.4; ctx.beginPath(); ctx.moveTo(sx + 2, sy + 18); ctx.lineTo(sx + 9, sy + 21); ctx.stroke(); // scuff
  }
  ctx.restore();
};
const box: PropFn = (ctx, P, pr) => {
  const r = pr(P.hands[0]), l = pr(P.hands[1]);
  const w = Math.max(7, Math.abs(r[0] - l[0]) + 2), x = (r[0] + l[0]) / 2 - w / 2, y = Math.min(r[1], l[1]) - 6;
  ctx.fillStyle = OUTL; ctx.fillRect(x - 0.6, y - 0.6, w + 1.2, 10.2);
  ctx.fillStyle = C('#8a6b45'); ctx.fillRect(x, y, w, 9);
  ctx.fillStyle = C('#a7865a'); ctx.fillRect(x, y, w, 2.2);
  ctx.fillStyle = C('#5f4a30'); ctx.fillRect(x, y + 6.8, w, 2.2);
  ctx.fillStyle = C('#c9bd9a'); ctx.fillRect(x + w / 2 - 0.9, y, 1.8, 5.5);
  ctx.fillStyle = C('#2a2622'); ctx.fillRect(x + 1.5, y + 3.6, Math.min(5, w * 0.35), 0.8);
};



// ───────────────────────── proportions ─────────────────────────
/**
 * Poses (hands, feet, props) are authored in a compact skeleton: hip -7, shoulder -15.5, head -26.
 * The drawn figure is an adult: 38 units from sole to crown (a tile is 32), head about a fifth of that.
 * Y() remaps authored heights onto it so every pose still lines up.
 */
function Y(y: number) {
  if (y >= -1.5) return y;
  if (y >= -7) return -1.5 + (y + 1.5) * 2.818;
  if (y >= -15.5) return -17 + (y + 7) * 1.4706;
  if (y >= -26) return -29.5 + (y + 15.5) * 0.4667;
  return -34.4 + (y + 26);
}
/** Standard figure: hips at -17, shoulder line at -29.5, head centre 4.7 above that, crown at about -38. */
export const FIG = { HIP: -17, SH: -29.5, NECK: 4.7, HEAD_R: 3.9, TALL: 38 };
const HIP0 = FIG.HIP, SH0 = FIG.SH, NECK = FIG.NECK;
/** authored crouch → world units (the legs are longer than the authored skeleton's) */
const CR = 1.7;
const ARM_SEG = 7.7, LEG_SEG = 7.5;

/** Half-widths per build. lift: how much taller (+) or shorter the frame stands; headW scales the skull. */
interface Body { sh: number; waist: number; hip: number; belly: number; arm: number; fore: number; leg: number; depth: number; headW: number; neck: number; lift: number }
const BODY: Body[] = [
  { sh: 6.4, waist: 4.4, hip: 4.5, belly: 0, arm: 1.75, fore: 1.45, leg: 2.3, depth: 4.0, headW: 0.95, neck: 1.75, lift: 0.5 }, // lean
  { sh: 7.3, waist: 5.3, hip: 5.1, belly: 0, arm: 2.05, fore: 1.7, leg: 2.6, depth: 4.7, headW: 1, neck: 2.1, lift: 0 }, // average
  { sh: 8.0, waist: 7.3, hip: 6.5, belly: 1.8, arm: 2.5, fore: 2.05, leg: 3.05, depth: 6.4, headW: 1.08, neck: 2.65, lift: -0.4 }, // heavy
  { sh: 9.3, waist: 5.8, hip: 5.6, belly: 0, arm: 2.85, fore: 2.3, leg: 2.95, depth: 5.6, headW: 1.03, neck: 2.95, lift: 0.3 }, // muscular
];
const femCache = new Map<number, Body>();
function bodyOf(ap: Appearance): Body {
  const b = BODY[ap.build] ?? BODY[1];
  if (!isFem(ap)) return b;
  let f = femCache.get(ap.build);
  if (!f) {
    f = { ...b, sh: b.sh * 0.84, waist: b.waist * 0.86, hip: b.hip * 1.02, belly: 0, arm: b.arm * 0.8, fore: b.fore * 0.8, leg: b.leg * 0.88, depth: b.depth * 0.9, headW: b.headW * 0.92, neck: b.neck * 0.72, lift: b.lift - 1.2 };
    femCache.set(ap.build, f);
  }
  return f;
}

function joint(a: Pt, b: Pt, seg: number, hx: number, hy: number, squash = 1): Pt {
  const dx = b[0] - a[0], dy = b[1] - a[1], d = Math.hypot(dx, dy);
  if (d >= seg * 2 - 0.05 || d < 0.01) return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const h = Math.sqrt(seg * seg - (d / 2) * (d / 2)) * squash;
  let px = -dy / d, py = dx / d;
  if (px * hx + py * hy < 0) { px = -px; py = -py; }
  return [a[0] + dx / 2 + px * h, a[1] + dy / 2 + py * h];
}
const lerpP = (a: Pt, b: Pt, t: number): Pt => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
function ell(ctx: CanvasRenderingContext2D, c: string, x: number, y: number, rx: number, ry: number, rot = 0) {
  ctx.fillStyle = c; ctx.beginPath(); ctx.ellipse(x, y, Math.max(0.05, rx), Math.max(0.05, ry), rot, 0, PI * 2); ctx.fill();
}
function segL(ctx: CanvasRenderingContext2D, w: number, c: string, a: Pt, b: Pt) {
  ctx.strokeStyle = c; ctx.lineWidth = w; ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke();
}
/** Quad with a consistent (clockwise) winding so an added round cap never punches a hole under the non-zero rule. */
function quad(ctx: CanvasRenderingContext2D, p: number[]) {
  const area = (p[0] * p[3] - p[2] * p[1]) + (p[2] * p[5] - p[4] * p[3]) + (p[4] * p[7] - p[6] * p[5]) + (p[6] * p[1] - p[0] * p[7]);
  if (area >= 0) { ctx.moveTo(p[0], p[1]); ctx.lineTo(p[2], p[3]); ctx.lineTo(p[4], p[5]); ctx.lineTo(p[6], p[7]); }
  else { ctx.moveTo(p[6], p[7]); ctx.lineTo(p[4], p[5]); ctx.lineTo(p[2], p[3]); ctx.lineTo(p[0], p[1]); }
  ctx.closePath();
}
const OUT = OUTL;
/** detail level of the live figure: 0 far zoom (skip the light strips), 1 normal */
let DET = 1;

/**
 * A tapered limb lit in hard steps: near-black outline, base, the half turned from the key light in shadow,
 * and a thin key-lit strip on the other edge. cap: round the start (deltoid, knee).
 */
function limb(ctx: CanvasRenderingContext2D, a: Pt, b: Pt, wa: number, wb: number, base: string, shadow: string, light: string | null, lit: number, cap: boolean, wm = 0, fm = 0.35) {
  const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) || 1;
  let nx = -dy / L, ny = dx / L;
  if (nx * lit - ny > 0) { nx = -nx; ny = -ny; } // n points away from the light (upper left, or upper right when lit = 1)
  // optional belly (bicep, forearm, calf): a third station at fm along the bone with half-width wm
  const mx = a[0] + dx * fm, my = a[1] + dy * fm, mid = wm > 0;
  ctx.beginPath();
  if (mid) {
    const p = [a[0] + nx * wa, a[1] + ny * wa, mx + nx * wm, my + ny * wm, b[0] + nx * wb, b[1] + ny * wb, b[0] - nx * wb, b[1] - ny * wb, mx - nx * wm, my - ny * wm, a[0] - nx * wa, a[1] - ny * wa];
    let ar = 0; for (let i = 0; i < 12; i += 2) { const j = (i + 2) % 12; ar += p[i] * p[j + 1] - p[j] * p[i + 1]; }
    if (ar >= 0) { ctx.moveTo(p[0], p[1]); for (let i = 2; i < 12; i += 2) ctx.lineTo(p[i], p[i + 1]); }
    else { ctx.moveTo(p[10], p[11]); for (let i = 8; i >= 0; i -= 2) ctx.lineTo(p[i], p[i + 1]); }
    ctx.closePath();
  } else quad(ctx, [a[0] + nx * wa, a[1] + ny * wa, b[0] + nx * wb, b[1] + ny * wb, b[0] - nx * wb, b[1] - ny * wb, a[0] - nx * wa, a[1] - ny * wa]);
  if (cap) { ctx.moveTo(a[0] + wa, a[1]); ctx.arc(a[0], a[1], wa, 0, PI * 2); }
  ctx.strokeStyle = OUT; ctx.lineWidth = 1.05; ctx.stroke();
  ctx.fillStyle = base; ctx.fill();
  ctx.fillStyle = shadow; ctx.beginPath();
  ctx.moveTo(a[0] + nx * wa * 0.12, a[1] + ny * wa * 0.12); ctx.lineTo(b[0] + nx * wb * 0.12, b[1] + ny * wb * 0.12); ctx.lineTo(b[0] + nx * wb, b[1] + ny * wb);
  if (mid) ctx.lineTo(mx + nx * wm, my + ny * wm);
  ctx.lineTo(a[0] + nx * wa, a[1] + ny * wa);
  ctx.fill();
  if (light && DET) {
    ctx.fillStyle = light; ctx.beginPath();
    ctx.moveTo(a[0] - nx * wa * 0.92, a[1] - ny * wa * 0.92);
    if (mid) ctx.lineTo(mx - nx * wm * 0.92, my - ny * wm * 0.92);
    ctx.lineTo(b[0] - nx * wb * 0.92, b[1] - ny * wb * 0.92); ctx.lineTo(b[0] - nx * wb * 0.5, b[1] - ny * wb * 0.5);
    if (mid) ctx.lineTo(mx - nx * wm * 0.42, my - ny * wm * 0.42);
    ctx.lineTo(a[0] - nx * wa * 0.5, a[1] - ny * wa * 0.5);
    ctx.fill();
  }
}

/**
 * A hand at p, pointing along d (unit, from the elbow). Not a knob: a squared mitt with a knuckle ridge, a thumb
 * on the lit side and the knuckles catching the key light. fist > 1 clenches (wider, blunter).
 */
function hand(ctx: CanvasRenderingContext2D, p: Pt, d: Pt, w: number, fist: number, S: Ramp, far: boolean, lit: number) {
  const ux = d[0], uy = d[1];
  let vx = -uy, vy = ux;
  if (vx * lit - vy > 0) { vx = -vx; vy = -vy; } // v away from the light
  const clench = fist > 1.05, hw = w * (clench ? 0.36 : 0.3) * Math.min(1.25, fist), len = clench ? w * 0.85 : w * 1.0;
  const b = -len * 0.45, e = len * 0.55;
  const P = (u: number, v: number): [number, number] => [p[0] + ux * u + vx * v, p[1] + uy * u + vy * v];
  const pts = [P(b, -hw * 0.82), P(e - hw * 0.35, -hw), P(e, -hw * 0.55), P(e, hw * 0.55), P(e - hw * 0.35, hw), P(b, hw * 0.82)];
  ctx.beginPath(); ctx.moveTo(pts[0][0], pts[0][1]); for (let i = 1; i < 6; i++) ctx.lineTo(pts[i][0], pts[i][1]); ctx.closePath();
  ctx.strokeStyle = OUT; ctx.lineWidth = 0.95; ctx.stroke();
  ctx.fillStyle = C(far ? S.deep : S.shadow); ctx.fill();
  if (far || !DET) return;
  // back of the hand / knuckles toward the light
  const k = [P(b + len * 0.15, -hw * 0.78), P(e - hw * 0.35, -hw * 0.95), P(e - 0.05, -hw * 0.5), P(e - 0.15, hw * 0.05), P(b + len * 0.2, -hw * 0.1)];
  ctx.fillStyle = C(S.base); ctx.beginPath(); ctx.moveTo(k[0][0], k[0][1]); for (let i = 1; i < 5; i++) ctx.lineTo(k[i][0], k[i][1]); ctx.closePath(); ctx.fill();
  // knuckle ridge
  const r0 = P(e - len * 0.3, -hw * 0.9), r1 = P(e - len * 0.3, hw * 0.9);
  ctx.strokeStyle = C(S.deep); ctx.lineWidth = 0.32; ctx.beginPath(); ctx.moveTo(r0[0], r0[1]); ctx.lineTo(r1[0], r1[1]); ctx.stroke();
  // thumb
  const t0 = P(b + len * 0.25, -hw * 0.95), t1 = P(e - len * 0.25, -hw * 1.12);
  ctx.strokeStyle = C(S.light); ctx.lineWidth = 0.55; ctx.beginPath(); ctx.moveTo(t0[0], t0[1]); ctx.lineTo(t1[0], t1[1]); ctx.stroke();
}

// ───────────────────────── the figure ─────────────────────────
/** Draws the posed figure with its feet at (x, y). Returns the head centre in world space (for overheads and gear). */
function drawRig(ctx: CanvasRenderingContext2D, ap: Appearance, x: number, y: number, P: Pose): Pt {
  const K = kitOf(ap), B = bodyOf(ap), o = OUTFIT[ap.outfit] || OUTFIT.inmate;
  const face = P.face, side = face >= 2, mir = face === 2 ? -1 : 1;
  const lit = side ? -mir : -1; // local x direction that faces the light (upper left of the screen)
  const pr: Proj = side ? (v) => [v[0], Y(v[1]) + v[2] * mir * 0.22] : face === 0 ? (v) => [-v[2] + P.sway, Y(v[1]) + v[0] * 0.5] : (v) => [v[2] + P.sway, Y(v[1]) - v[0] * 0.5];
  const aged = isAged(ap);
  ctx.save();
  ctx.translate(x, y);
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  if (!P.noShadow) { // contact shadow cast toward the lower right, like the props'
    const js = 1 - Math.min(0.35, P.jump / 20), w = (side ? B.depth + 4 : B.sh + 1.5) * js;
    if (TINT > 0.02) { ell(ctx, 'rgba(8,10,16,0.14)', 2.2, 1.3, w + 3, 4.6 * js); ell(ctx, 'rgba(8,10,16,0.34)', 0.8, 0.4, w, 3.1 * js); }
    else if (P.jump) { const k = w / 10, im = shadowSprite(10); ctx.drawImage(im, -14 * k, -5.4 * js, 30 * k, 12 * js); }
    else { const w0 = Math.round((side ? B.depth + 4 : B.sh + 1.5) * 2) / 2; blit(ctx, shadowSprite(w0), -(w0 + 4), -5.4); }
  }
  if (P.jump) ctx.translate(0, -P.jump);
  if (mir < 0) ctx.scale(-1, 1);
  const cr = P.crouch * CR;
  const hipY = HIP0 + cr + P.bob * 0.5;
  const shRef = SH0 - B.lift + (aged ? 0.6 : 0);
  const shY = shRef + cr + P.bob - P.breath * 0.35;
  if (P.seated && !P.bench) { // stool
    ctx.fillStyle = C('#3c2c20'); ctx.fillRect(-4.6, hipY + 4.2, 1.5, -hipY - 4.2); ctx.fillRect(3.1, hipY + 4.2, 1.5, -hipY - 4.2);
    ctx.fillStyle = C('#1a130e'); ctx.fillRect(-6.4, hipY + 1.4, 12.8, 3.2);
    ctx.fillStyle = C('#56402d'); ctx.fillRect(-6, hipY + 1.6, 12, 2.3);
  }
  // ── legs ──
  const legSep = Math.max(2, B.hip * 0.55);
  const legs: [Pt, Pt, boolean][] = [];
  for (let i = 0; i < 2; i++) {
    const s = i === 0 ? legSep : -legSep;
    const tw = i === 0 ? P.twist : -P.twist; // the hip rides forward with its leg; seen from the front it rises on the swing side
    const hip: Pt = side ? [tw * 0.55, hipY + s * mir * 0.22] : [face === 0 ? -s + P.sway : s + P.sway, hipY - tw * 0.35];
    legs.push([hip, pr(P.feet[i]), side && s * mir < 0]);
  }
  const kneeH: Pt = side ? [1, -0.3] : face === 0 ? [0, 1] : [0, -1];
  drawLegs(ctx, legs, B, K, side, lit, kneeH, face, ap.build === 3 ? 1 : 0);

  // ── upper body ──
  ctx.save();
  if (side) { ctx.translate(0, hipY); ctx.rotate(P.lean + (aged ? 0.05 : 0)); ctx.translate(0, -hipY); }
  else {
    ctx.translate(0, P.lean * (face === 0 ? 2.5 : 1.5));
    // shoulder roll against the hips: the shoulder over the forward-swinging arm dips a touch
    if (P.twist) { const roll = P.twist * (face === 0 ? 0.045 : -0.045); ctx.translate(P.sway, hipY); ctx.rotate(roll); ctx.translate(-P.sway, -hipY); }
  }
  const sx = side ? 1.0 : B.sh - B.arm * 0.75, stw = P.twist * 0.75;
  const shoulders: Pt[] = side ? [[-stw, shY + 1.6 + sx * mir * 0.22], [stw, shY + 1.6 - sx * mir * 0.22]]
    : face === 0 ? [[-sx + P.sway, shY + 1.4], [sx + P.sway, shY + 1.4]] : [[sx + P.sway, shY + 1.4], [-sx + P.sway, shY + 1.4]];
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
    for (let i = 0; i < 2; i++) if (layers[i] === L) {
      const a = shoulders[i], h = pr(P.hands[i]);
      // a hanging arm (hand well below the chest) is nearly straight: the elbow sits back and tucks in to the ribs instead of bowing out
      const hang = h[1] > a[1] + 8, out = Math.sign(a[0] - P.sway) || 1;
      const hint: Pt = side ? [-1, 0.45] : hang ? [-out * 0.55, 1] : [out * 0.55, 1];
      drawArm(ctx, ap, K, o, B, a, h, hint, P.fist[i], i === band, L === 0, lit, side ? (hang ? 0.55 : 1) : hang ? 0.35 : 0.5);
    }
    if (P.prop && propLayer === L) P.prop(ctx, P, pr);
  };
  pass(0);
  // head position: above the shoulders, carried forward when leaning or old
  const hf = pr(v3(P.headF + (side ? 0.5 : 0) + (aged ? 0.7 : 0), 0, 0));
  const hx = hf[0] + (side ? 0.4 : 0), hy = shY - NECK + P.headDy + hf[1] + (aged && side ? 0.4 : 0);
  drawNeck(ctx, ap, K, B, face, side ? hx - 0.9 : hx, hy, shY, lit);
  drawTorso(ctx, ap, K, B, face, side ? 0 : P.sway, shY, hipY, shRef, lit);
  pass(1);
  ctx.save(); ctx.translate(hx, hy); if (mir < 0) ctx.scale(-1, 1);
  drawHead(ctx, ap, face, P);
  ctx.restore();
  pass(2);
  ctx.restore();
  ctx.restore();
  // world-space head centre (approximate under rotation, exact upright)
  const lean = side ? 0 : P.lean * (face === 0 ? 2.5 : 1.5);
  return [x + (mir < 0 ? -hx : hx), y + hy + lean - P.jump];
}

const shadowCache = new Map<string, HTMLCanvasElement>();
/** Contact shadow (two soft ellipses, offset toward the lower right like the props'), baked per width. */
function shadowSprite(w: number) {
  const key = `${w}|${RES}`;
  let c = shadowCache.get(key);
  if (!c) {
    c = document.createElement('canvas'); c.width = Math.ceil((w * 2 + 10) * RES); c.height = Math.ceil(12 * RES);
    const g = c.getContext('2d')!; g.setTransform(RES, 0, 0, RES, (w + 4) * RES, 5.4 * RES);
    ell(g, 'rgba(8,10,16,0.14)', 2.2, 1.3, w + 3, 4.6);
    ell(g, 'rgba(8,10,16,0.34)', 0.8, 0.4, w, 3.1);
    if (shadowCache.size > 60) shadowCache.delete(shadowCache.keys().next().value!);
    shadowCache.set(key, c);
  }
  return c;
}

function drawLegs(ctx: CanvasRenderingContext2D, legs: [Pt, Pt, boolean][], B: Body, K: Kit, side: boolean, lit: number, kh: Pt, face: Face, mus: number) {
  const w = B.leg, Pn = K.pants;
  const order = side ? (legs[0][2] ? [0, 1] : [1, 0]) : legs[0][1][1] < legs[1][1][1] ? [0, 1] : [1, 0];
  for (const i of order) {
    const [hip, foot, far] = legs[i];
    const ank: Pt = [foot[0], foot[1] - 1.3];
    let knee: Pt;
    if (side) knee = joint(hip, ank, LEG_SEG, kh[0], kh[1]);
    else { // seen from the front a bent knee comes toward the camera: it shortens the thigh rather than splaying out
      const d = Math.hypot(ank[0] - hip[0], ank[1] - hip[1]), bend = d < LEG_SEG * 2 ? Math.sqrt(LEG_SEG * LEG_SEG - d * d / 4) : 0;
      const out = Math.sign(hip[0] - (legs[0][0][0] + legs[1][0][0]) / 2) || 1;
      knee = [(hip[0] + ank[0]) / 2 + out * bend * 0.12, (hip[1] + ank[1]) / 2 + kh[1] * bend * 0.35];
    }
    const base = C(far ? Pn.shadow : Pn.base), shd = C(far ? Pn.deep : Pn.shadow), lt = far ? null : C(Pn.light);
    limb(ctx, hip, knee, w * 1.1, w * 0.76, base, shd, lt, lit, false, w * 1.06, 0.3); // thigh: full at the hip, narrowing to the knee
    limb(ctx, knee, ank, w * 0.78, w * 0.56, base, shd, lt, lit, true, w * (0.86 + mus * 0.1), 0.34); // shin with the calf
    if (DET && !far) { // knee crease and a worn patch
      ctx.strokeStyle = C(Pn.deep); ctx.lineWidth = 0.4; ctx.beginPath(); ctx.moveTo(knee[0] - w * 0.5, knee[1] + 0.5); ctx.lineTo(knee[0] + w * 0.4, knee[1] - 0.1); ctx.stroke();
    }
    // boot
    const bt = K.boot;
    if (side) {
      ctx.beginPath(); ctx.moveTo(foot[0] - 2.2, foot[1] + 1.4); ctx.lineTo(foot[0] - 2.2, foot[1] - 1.6); ctx.lineTo(foot[0] + 1.6, foot[1] - 1.5); ctx.lineTo(foot[0] + 3.8, foot[1] - 0.2); ctx.lineTo(foot[0] + 4.0, foot[1] + 1.4); ctx.closePath();
      ctx.strokeStyle = OUT; ctx.lineWidth = 0.9; ctx.stroke(); ctx.fillStyle = C(far ? bt.deep : bt.base); ctx.fill();
      ctx.fillStyle = C('#0c0b0a'); ctx.fillRect(foot[0] - 2.2, foot[1] + 0.7, 6.2, 0.75); // sole
      if (!far) { ctx.fillStyle = C(bt.light); ctx.fillRect(foot[0] + 0.6, foot[1] - 1.2, 2.2, 0.45); }
    } else {
      const fy = foot[1] + (face === 0 ? 0.5 : 0.1), bw = w * 0.88 + 0.5;
      ctx.beginPath(); ctx.moveTo(foot[0] - bw, fy + 1.3); ctx.lineTo(foot[0] - bw, fy - 1.2); ctx.lineTo(foot[0] - bw * 0.6, fy - 2.1); ctx.lineTo(foot[0] + bw * 0.6, fy - 2.1); ctx.lineTo(foot[0] + bw, fy - 1.2); ctx.lineTo(foot[0] + bw, fy + 1.3); ctx.closePath();
      ctx.strokeStyle = OUT; ctx.lineWidth = 0.9; ctx.stroke(); ctx.fillStyle = C(bt.base); ctx.fill();
      ctx.fillStyle = C(bt.deep); ctx.fillRect(foot[0] + bw * 0.1 * -lit, fy - 2, bw * 0.9, 3.2);
      ctx.fillStyle = C('#0c0b0a'); ctx.fillRect(foot[0] - bw, fy + 0.6, bw * 2, 0.75);
      if (face === 0 && DET) { ctx.fillStyle = C(bt.light); ctx.fillRect(foot[0] + lit * bw * 0.5 - 0.6, fy - 1.3, 1.3, 0.45); }
    }
  }
}

/** One arm: sleeve, bare forearm (rolled or short sleeves), cuff, armband, ink and the hand. */
function drawArm(ctx: CanvasRenderingContext2D, ap: Appearance, K: Kit, o: Look, B: Body, a: Pt, h: Pt, hint: Pt, fist: number, band: boolean, far: boolean, lit: number, squash: number) {
  const E = joint(a, h, ARM_SEG, hint[0], hint[1], squash);
  const mus = ap.build === 3 ? 1 : 0; // the muscular build carries a visible bicep and forearm
  const dx = h[0] - E[0], dy = h[1] - E[1], dl = Math.hypot(dx, dy) || 1, d: Pt = [dx / dl, dy / dl];
  const wrist: Pt = [h[0] - d[0] * B.fore * 0.6, h[1] - d[1] * B.fore * 0.6];
  const Cl = K.cloth, Sk = K.skin;
  const cb = C(far ? Cl.shadow : Cl.base), cs = C(far ? Cl.deep : Cl.shadow), cl = far ? null : C(Cl.light);
  const bare = o.sleeve !== 'long';
  if (bare) {
    const sb = C(far ? Sk.shadow : Sk.base), ss = C(far ? Sk.deep : Sk.shadow);
    const from = o.sleeve === 'short' ? lerpP(a, E, 0.55) : E;
    if (o.sleeve === 'short') limb(ctx, from, E, B.arm * (0.86 + mus * 0.1), B.fore * 0.92, sb, ss, null, lit, false);
    limb(ctx, E, wrist, B.fore * 0.92, B.fore * 0.6, sb, ss, far ? null : C(Sk.light), lit, true, B.fore * (1.02 + mus * 0.16), 0.3); // forearm: swells below the elbow, slim wrist
    if (!far && DET) { // forearm: a vein and the ink
      ctx.strokeStyle = C(Sk.deep); ctx.lineWidth = 0.3; ctx.globalAlpha = 0.6; ctx.beginPath(); const m0 = lerpP(E, wrist, 0.25), m1 = lerpP(E, wrist, 0.8); ctx.moveTo(m0[0], m0[1]); ctx.lineTo(m1[0] + 0.2, m1[1]);
      if (mus) { // the split between the forearm's two muscle groups, curving off the swell
        const fx = wrist[0] - E[0], fy = wrist[1] - E[1], fl = Math.hypot(fx, fy) || 1, qx = -fy / fl * B.fore * 0.55, qy = fx / fl * B.fore * 0.55, q0 = lerpP(E, wrist, 0.12), q1 = lerpP(E, wrist, 0.62), qm = lerpP(E, wrist, 0.3);
        ctx.moveTo(q0[0] + qx * 0.4, q0[1] + qy * 0.4); ctx.quadraticCurveTo(qm[0] + qx, qm[1] + qy, q1[0] + qx * 0.2, q1[1] + qy * 0.2);
      }
      ctx.stroke(); ctx.globalAlpha = 1;
    }
    if (ap.ink === 'table' || ap.ink === 'count' || ap.ink?.startsWith('c:')) forearmInk(ctx, ap.ink, E, wrist, B.fore, far);
    if (o.sleeve === 'short') limb(ctx, a, from, B.arm * 1.06, B.arm * (0.94 + mus * 0.06), cb, cs, cl, lit, true);
    else limb(ctx, a, E, B.arm * 1.06, B.arm * 0.8, cb, cs, cl, lit, true, B.arm * (1.0 + mus * 0.14), 0.42); // upper arm: deltoid into the bicep, narrowing to the elbow
    // rolled cuff band
    const ce = o.sleeve === 'short' ? from : E;
    const ux = (ce[0] - a[0]), uy = (ce[1] - a[1]), ul = Math.hypot(ux, uy) || 1, nx = -uy / ul, ny = ux / ul, cw = (o.sleeve === 'short' ? B.arm * 0.95 : B.arm * 0.88) + 0.35;
    const c0: Pt = [ce[0] - ux / ul * 1.3, ce[1] - uy / ul * 1.3];
    ctx.beginPath(); quad(ctx, [c0[0] + nx * cw, c0[1] + ny * cw, ce[0] + nx * cw, ce[1] + ny * cw, ce[0] - nx * cw, ce[1] - ny * cw, c0[0] - nx * cw, c0[1] - ny * cw]);
    ctx.strokeStyle = OUT; ctx.lineWidth = 0.8; ctx.stroke(); ctx.fillStyle = far ? cs : C(Cl.light); ctx.fill();
  } else {
    limb(ctx, E, wrist, B.arm * 0.8, B.fore * 0.74, cb, cs, cl, lit, true, B.arm * (0.84 + mus * 0.06), 0.3);
    limb(ctx, a, E, B.arm * 1.06, B.arm * 0.8, cb, cs, cl, lit, true, B.arm * (0.98 + mus * 0.1), 0.42);
    if (!far && DET) { ctx.strokeStyle = C(Cl.deep); ctx.lineWidth = 0.35; ctx.beginPath(); ctx.moveTo(E[0] - 0.8, E[1] - 0.4); ctx.lineTo(E[0] + 0.9, E[1] + 0.5); ctx.stroke(); } // elbow crease
    if (ap.outfit === 'riot' && !far) { ell(ctx, OUT, E[0], E[1], B.arm * 0.95, B.arm * 0.85); ell(ctx, C('#2e343b'), E[0], E[1], B.arm * 0.8, B.arm * 0.7); } // elbow pad
  }
  if (band) {
    const ux = (E[0] - a[0]), uy = (E[1] - a[1]), ul = Math.hypot(ux, uy) || 1, nx = -uy / ul, ny = ux / ul, bw = B.arm + 0.45;
    const p0 = lerpP(a, E, 0.3), p1 = lerpP(a, E, 0.64), Bd = K.band!;
    ctx.beginPath(); quad(ctx, [p0[0] + nx * bw, p0[1] + ny * bw, p1[0] + nx * bw, p1[1] + ny * bw, p1[0] - nx * bw, p1[1] - ny * bw, p0[0] - nx * bw, p0[1] - ny * bw]);
    ctx.strokeStyle = OUT; ctx.lineWidth = 0.9; ctx.stroke(); ctx.fillStyle = C(far ? Bd.shadow : Bd.base); ctx.fill();
    if (!far) { ctx.fillStyle = C(Bd.light); ctx.beginPath(); ctx.moveTo(p0[0] - nx * bw, p0[1] - ny * bw); ctx.lineTo(p0[0] + nx * bw, p0[1] + ny * bw); ctx.lineTo(p0[0] + nx * bw + ux / ul * 0.6, p0[1] + ny * bw + uy / ul * 0.6); ctx.lineTo(p0[0] - nx * bw + ux / ul * 0.6, p0[1] - ny * bw + uy / ul * 0.6); ctx.fill(); }
  }
  hand(ctx, h, d, B.fore * 2, fist, Sk, far, lit);
}

function forearmInk(ctx: CanvasRenderingContext2D, ink: string, e: Pt, w: Pt, fw: number, far: boolean) {
  const m = lerpP(e, w, 0.45), dx = w[0] - e[0], dy = w[1] - e[1], L = Math.hypot(dx, dy) || 1, nx = -dy / L, ny = dx / L, ux = dx / L, uy = dy / L;
  const INK = far ? 'rgba(22,32,44,0.4)' : 'rgba(22,32,44,0.66)';
  ctx.fillStyle = INK; ctx.strokeStyle = INK;
  if (ink === 'table') { // spade
    const r = fw * 0.42; ctx.beginPath(); ctx.moveTo(m[0] - ux * r * 1.1, m[1] - uy * r * 1.1); ctx.lineTo(m[0] + nx * r, m[1] + ny * r); ctx.lineTo(m[0] + ux * r * 0.6, m[1] + uy * r * 0.6); ctx.lineTo(m[0] - nx * r, m[1] - ny * r); ctx.closePath(); ctx.fill();
    ctx.lineWidth = 0.3; ctx.beginPath(); ctx.moveTo(m[0], m[1]); ctx.lineTo(m[0] + ux * r * 1.3, m[1] + uy * r * 1.3); ctx.stroke();
  } else if (ink === 'count') {
    ctx.lineWidth = 0.28; ctx.beginPath();
    for (let k = 0; k < 4; k++) { const c = lerpP(e, w, 0.25 + k * 0.1); ctx.moveTo(c[0] - nx * fw * 0.45, c[1] - ny * fw * 0.45); ctx.lineTo(c[0] + nx * fw * 0.45, c[1] + ny * fw * 0.45); }
    const c0 = lerpP(e, w, 0.2), c1 = lerpP(e, w, 0.6); ctx.moveTo(c0[0] + nx * fw * 0.5, c0[1] + ny * fw * 0.5); ctx.lineTo(c1[0] - nx * fw * 0.5, c1[1] - ny * fw * 0.5); ctx.stroke();
  } else { // your crew's mark: a diamond with a bar
    const r = fw * 0.42; ctx.beginPath(); ctx.moveTo(m[0] + nx * r, m[1] + ny * r); ctx.lineTo(m[0] + ux * r, m[1] + uy * r); ctx.lineTo(m[0] - nx * r, m[1] - ny * r); ctx.lineTo(m[0] - ux * r, m[1] - uy * r); ctx.closePath(); ctx.fill();
  }
}

function drawNeck(ctx: CanvasRenderingContext2D, ap: Appearance, K: Kit, B: Body, face: Face, hx: number, hy: number, shY: number, lit: number) {
  const top = hy + 2.2, bot = shY + 1.4, w = B.neck, S = K.skin;
  ctx.beginPath(); ctx.moveTo(hx - w, top); ctx.lineTo(hx + w, top); ctx.lineTo(hx + w * 1.15, bot); ctx.lineTo(hx - w * 1.15, bot); ctx.closePath();
  ctx.strokeStyle = OUT; ctx.lineWidth = 0.8; ctx.stroke(); ctx.fillStyle = C(S.shadow); ctx.fill();
  if (face === 0 && DET) { ctx.fillStyle = C(S.base); ctx.fillRect(hx + lit * w * 0.95, top + 1.4, -lit * w * 0.7, bot - top - 1.4); }
  ctx.fillStyle = C(S.deep); ctx.fillRect(hx - w, top, w * 2, 1.3); // under the jaw
  if (face === 1) return;
  if (ap.mark === 2) { // neck tattoo: a homemade star
    const tx = face >= 2 ? hx - 0.3 : hx - lit * w * 0.35, ty = top + 2.2;
    ctx.strokeStyle = 'rgba(26,40,54,0.8)'; ctx.lineWidth = 0.3; ctx.beginPath();
    for (let i = 0; i < 8; i++) { const a = i * PI / 4 - PI / 2, r = i % 2 ? 0.45 : 1.05; const px = tx + Math.cos(a) * r, py = ty + Math.sin(a) * r; i ? ctx.lineTo(px, py) : ctx.moveTo(px, py); }
    ctx.closePath(); ctx.stroke();
  }
  if (ap.ink === 'pier') { // Dock Boys anchor
    const ax = face >= 2 ? hx - 0.2 : hx + lit * w * 0.4, ay = top + 1.5;
    ctx.strokeStyle = 'rgba(22,32,48,0.85)'; ctx.lineWidth = 0.35; ctx.beginPath();
    ctx.moveTo(ax, ay); ctx.lineTo(ax, ay + 2.2); ctx.moveTo(ax - 0.7, ay + 0.5); ctx.lineTo(ax + 0.7, ay + 0.5);
    ctx.moveTo(ax - 0.9, ay + 1.5); ctx.quadraticCurveTo(ax, ay + 2.8, ax + 0.9, ay + 1.5); ctx.stroke();
  }
}

// ── torso (pre-rendered per outfit, build and facing) ──
const TB = { x: -15, y: SH0 - 5, w: 30, h: 22 };
const torsoCache = new Map<string, HTMLCanvasElement>();
function drawTorso(ctx: CanvasRenderingContext2D, ap: Appearance, K: Kit, B: Body, face: Face, cx: number, shY: number, hipY: number, shRef: number, lit: number) {
  const fem = isFem(ap), aged = isAged(ap), v = (seedOf(ap) >>> 3) % 3;
  const paint = (c: CanvasRenderingContext2D, x: number, s0: number, h0: number) => {
    if (face >= 2) torsoSide(c, ap, K, B, s0, h0, lit, fem, v); else torsoFront(c, ap, K, B, face, x, s0, h0, lit, fem, v);
  };
  if (TINT > 0.02) { paint(ctx, cx, shY, hipY); return; }
  const key = `${ap.outfit}|${ap.build}|${fem}|${aged}|${face}|${v}|${RES}`;
  let spr = torsoCache.get(key);
  if (!spr) {
    spr = document.createElement('canvas'); spr.width = Math.ceil(TB.w * RES); spr.height = Math.ceil(TB.h * RES);
    const g = spr.getContext('2d')!;
    g.setTransform(RES, 0, 0, RES, -TB.x * RES, -TB.y * RES); g.lineCap = 'round'; g.lineJoin = 'round';
    if (face === 2) g.scale(-1, 1); // stored screen-true so it can be blitted without a mirrored transform
    paint(g, 0, shRef, HIP0 + (shRef - SH0) * 0.25);
    if (torsoCache.size > 300) torsoCache.delete(torsoCache.keys().next().value!);
    torsoCache.set(key, spr);
  }
  // rigid: breathing/bob/crouch move the torso; its hem overlaps the hips enough to hide the small length change
  const oy = shY - shRef;
  if (face === 2) { ctx.save(); ctx.scale(-1, 1); blit(ctx, spr, -cx + TB.x, oy + TB.y); ctx.restore(); }
  else blit(ctx, spr, cx + TB.x, oy + TB.y);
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

/** hard crease with a lit lip (cloth folds) */
function crease(ctx: CanvasRenderingContext2D, dark: string, lite: string, p: number[], w = 0.45) {
  strokeL(ctx, C(dark), w, p);
  ctx.save(); ctx.translate(-0.25, -0.35); ctx.globalAlpha = 0.6; strokeL(ctx, C(lite), w * 0.6, p); ctx.restore();
}
function grime(ctx: CanvasRenderingContext2D, seed: number, x0: number, y0: number, w: number, h: number, n: number, a = 0.2) {
  const R = rng(seed);
  for (let i = 0; i < n; i++) blob(ctx, `rgba(46,36,22,${a * (0.5 + R())})`, x0 + R() * w, y0 + R() * h, 0.5 + R() * 1.3, 0.4 + R() * 0.8, R() * 3);
}

function torsoFront(ctx: CanvasRenderingContext2D, ap: Appearance, K: Kit, B: Body, face: Face, cx: number, shY: number, hipY: number, lit: number, fem: boolean, v: number) {
  const Cl = K.cloth, back = face === 1, out = ap.outfit;
  const hem = out === 'warden' ? 2.6 : out === 'civilian' ? 1.8 : out === 'nurse' ? 1.2 : 0;
  const W = B.sh, w = B.waist + (out === 'riot' ? 0.8 : 0), hp = B.hip + (hem ? 0.4 : 0), bel = B.belly;
  const hb = hipY + 2.6 + hem;
  // silhouette: sloped traps, deltoid shoulders, lats to the waist, hips
  const T = [cx - 2.8, shY - 2.6, cx - W + 1.8, shY - 0.9, cx - W, shY + 2.0, cx - W + 0.9, shY + 6.4, cx - w - bel - 0.3, hipY - 4.2, cx - w - bel * 0.4, hipY - 0.4, cx - hp, hipY + 1.6, cx - hp + 0.5, hb, cx, hb + 0.5, cx + hp - 0.5, hb, cx + hp, hipY + 1.6, cx + w + bel * 0.4, hipY - 0.4, cx + w + bel + 0.3, hipY - 4.2, cx + W - 0.9, shY + 6.4, cx + W, shY + 2.0, cx + W - 1.8, shY - 0.9, cx + 2.8, shY - 2.6];
  path(ctx, T); ctx.strokeStyle = OUT; ctx.lineWidth = 1.05; ctx.stroke();
  ctx.fillStyle = C(Cl.base); ctx.fill();
  ctx.save(); path(ctx, T); ctx.clip();
  const L = lit, S = -lit; // L: lit side sign, S: shadow side sign
  const dark = out === 'guard' || out === 'captain' || out === 'disguised' || out === 'riot' || out === 'warden';
  // planes: key on the near trap and chest, the far side turned away, the hips in occlusion
  ctx.globalAlpha = dark ? 0.55 : 1;
  fill(ctx, C(Cl.light), [cx + L * W, shY - 3, cx + L * 0.6, shY - 3, cx + L * 1.6, shY + 2.2, cx + L * (W - 1.5), shY + 4.8, cx + L * (W + 1), shY + 3]);
  ctx.globalAlpha = 1;
  fill(ctx, C(Cl.shadow), [cx + S * 1.2, shY + 2.8, cx + S * (W + 2), shY + 0.6, cx + S * (W + 2), hb + 2, cx + S * 0.4, hb + 2, cx + S * 2.4, hipY - 4.5]);
  fill(ctx, C(Cl.shadow), [cx - hp - 2, hipY - 0.2, cx + hp + 2, hipY - 0.2, cx + hp + 2, hb + 2, cx - hp - 2, hb + 2]);
  if (bel) fill(ctx, C(Cl.deep), [cx - w - 2, hipY - 1.4, cx + w + 2, hipY - 1.4, cx + w, hipY - 0.2, cx - w, hipY - 0.2]); // belly overhang
  fill(ctx, C(Cl.deep), [cx + S * (W - 0.6), shY + 2, cx + S * (W + 2), shY + 2, cx + S * (W + 2), hb + 2, cx + S * (w + 0.4), hb + 2, cx + S * (w - 0.2), hipY - 4]); // far edge
  const D = Cl.deep, Lt = Cl.light;
  // per-outfit details
  if (out === 'inmate') {
    if (!back) {
      fill(ctx, C(K.under.shadow), [cx - 2.4, shY - 2.6, cx + 2.4, shY - 2.6, cx, shY + 2.4]); // undershirt in the V
      fill(ctx, C(K.under.base), [cx - 2.4, shY - 2.6, cx - 0.6, shY - 2.6, cx, shY + 2.4, cx - 0.6, shY + 0.6]);
      fill(ctx, C(Lt), [cx - 0.2, shY + 2.6, cx - 3.4, shY - 2.8, cx - 3.8, shY - 0.4, cx - 2.2, shY + 1.6]); // collar flaps
      fill(ctx, C(Cl.shadow), [cx + 0.2, shY + 2.6, cx + 3.4, shY - 2.8, cx + 3.8, shY - 0.4, cx + 2.2, shY + 1.6]);
      strokeL(ctx, C(D), 0.45, [cx - 3.4, shY - 2.8, cx, shY + 2.6, cx + 3.4, shY - 2.8]);
      strokeL(ctx, C(D), 0.4, [cx, shY + 2.6, cx, hipY + 1]); // zip placket
      // stencilled number patch on the chest
      fill(ctx, C(K.trim.base), [cx + 1.1, shY + 3.4, cx + 4.6, shY + 3.2, cx + 4.6, shY + 5.2, cx + 1.1, shY + 5.4]);
      ctx.fillStyle = C('rgba(30,30,30,0.75)'); for (let i = 0; i < 4; i++) ctx.fillRect(cx + 1.5 + i * 0.8, shY + 3.9, 0.5, 0.9);
      crease(ctx, D, Lt, [cx - W + 1.6, shY + 6.2, cx - 2.2, shY + 7.4, cx - 0.4, shY + 6]); // pecs
      crease(ctx, D, Lt, [cx + 0.6, shY + 6, cx + 2.4, shY + 7.4, cx + W - 1.6, shY + 6.2]);
    } else {
      strokeL(ctx, C(D), 0.45, [cx - W + 1, shY + 2.2, cx + W - 1, shY + 2.2]); // yoke
      fill(ctx, C(K.trim.base), [cx - 3.4, shY + 3.4, cx + 3.4, shY + 3.4, cx + 3.4, shY + 6.2, cx - 3.4, shY + 6.2]); // GW back patch
      ctx.fillStyle = C('rgba(30,30,30,0.7)'); ctx.fillRect(cx - 2.6, shY + 4.1, 2, 1.4); ctx.fillRect(cx + 0.6, shY + 4.1, 2, 1.4);
      crease(ctx, D, Lt, [cx - W + 2.4, shY + 7.6, cx - 1.6, shY + 8.6]); crease(ctx, D, Lt, [cx + 1.6, shY + 8.6, cx + W - 2.4, shY + 7.6]);
      strokeL(ctx, C(D), 0.35, [cx, shY + 6.6, cx, hipY - 1]);
    }
    strokeL(ctx, C(D), 0.6, [cx - w - 1, hipY - 1.6, cx + w + 1, hipY - 1.6]); // elastic waist
    for (let i = -2; i <= 2; i++) strokeL(ctx, C(D), 0.3, [cx + i * w * 0.38, hipY - 2.6, cx + i * w * 0.38 + 0.3, hipY - 0.8]);
    crease(ctx, D, Lt, [cx - w + 0.4, hipY - 3, cx - w * 0.35, hipY - 5.6]); crease(ctx, D, Lt, [cx + w - 0.4, hipY - 3, cx + w * 0.3, hipY - 5.2]);
  } else if (out === 'guard' || out === 'disguised' || out === 'captain' || out === 'riot') {
    const capt = out === 'captain', riot = out === 'riot', T2 = K.trim;
    if (riot) { // padded vest over the fatigues
      fill(ctx, C('#1c2025'), [cx - W + 1.4, shY - 0.6, cx + W - 1.4, shY - 0.6, cx + w + 0.8, hipY - 1.2, cx - w - 0.8, hipY - 1.2]);
      for (let i = 0; i < 3; i++) strokeL(ctx, C('#0b0c0e'), 0.45, [cx - w, shY + 3.6 + i * 3.2, cx + w, shY + 3.6 + i * 3.2]);
      fill(ctx, C('#30363d'), [cx + L * (W - 1.6), shY - 0.4, cx + L * 1.2, shY - 0.6, cx + L * 1.2, shY + 2.4, cx + L * (W - 2), shY + 3]);
      if (!back) { ctx.fillStyle = C('#d9dde0'); ctx.font = 'bold 2.2px sans-serif'; ctx.textAlign = 'center'; ctx.fillText('DOC', cx, shY + 6.6); }
      else { ctx.fillStyle = C('#d9dde0'); ctx.font = 'bold 2.6px sans-serif'; ctx.textAlign = 'center'; ctx.fillText('RIOT', cx, shY + 6.4); }
    } else if (!back) {
      fill(ctx, C('#b9bec2'), [cx - 1, shY - 2.6, cx + 1, shY - 2.6, cx, shY - 0.6]); // shirt collar
      fill(ctx, C(Cl.light), [cx - 0.2, shY + 1.8, cx - 2.9, shY - 2.6, cx - 2.6, shY + 0.2]);
      fill(ctx, C(Cl.shadow), [cx + 0.2, shY + 1.8, cx + 2.9, shY - 2.6, cx + 2.6, shY + 0.2]);
      strokeL(ctx, C(D), 0.45, [cx, shY + 1.8, cx, hipY - 1]);
      ctx.fillStyle = C('rgba(200,200,200,0.45)'); for (let i = 0; i < 3; i++) ctx.fillRect(cx - 0.25, shY + 3.4 + i * 2.6, 0.5, 0.5);
      fill(ctx, C(Cl.shadow), [cx - W * 0.72, shY + 2.6, cx - W * 0.72 + 2.8, shY + 2.6, cx - W * 0.72 + 2.8, shY + 4.6, cx - W * 0.72, shY + 4.6]); // pockets
      fill(ctx, C(Cl.deep), [cx + W * 0.72 - 2.8, shY + 2.6, cx + W * 0.72, shY + 2.6, cx + W * 0.72, shY + 4.6, cx + W * 0.72 - 2.8, shY + 4.6]);
      // badge (shield) and name tag
      const bx = cx + W * 0.5 - 0.2, by = shY + 1.9;
      fill(ctx, C(OUT), [bx - 1.35, by - 0.2, bx + 1.35, by - 0.2, bx + 1.25, by + 1.6, bx, by + 2.6, bx - 1.25, by + 1.6]);
      fill(ctx, C(T2.base), [bx - 1.05, by, bx + 1.05, by, bx + 0.95, by + 1.4, bx, by + 2.2, bx - 0.95, by + 1.4]);
      fill(ctx, C(T2.light), [bx - 1.05, by, bx, by, bx, by + 2.2, bx - 0.95, by + 1.4]);
      ctx.fillStyle = C('#c8ccce'); ctx.fillRect(cx - W * 0.62, shY + 1.8, 2.3, 0.7);
      // shoulder radio
      fill(ctx, C('#0d0f11'), [cx - W + 1.4, shY + 0.4, cx - W + 3.2, shY + 0.4, cx - W + 3.2, shY + 3.2, cx - W + 1.4, shY + 3.2]);
      ctx.fillStyle = '#5fd36a'; ctx.globalAlpha = 0.7; ctx.fillRect(cx - W + 2.5, shY + 0.9, 0.4, 0.4); ctx.globalAlpha = 1;
      crease(ctx, D, Lt, [cx - W + 1.6, shY + 6.4, cx - 2.2, shY + 7.2]); crease(ctx, D, Lt, [cx + 2.2, shY + 7.2, cx + W - 1.6, shY + 6.4]);
    } else {
      strokeL(ctx, C(D), 0.45, [cx - W + 1, shY + 2.2, cx + W - 1, shY + 2.2]);
      fill(ctx, C(capt ? T2.base : '#9aa0a6'), [cx - 3.6, shY + 3.2, cx + 3.6, shY + 3.2, cx + 3.6, shY + 4.6, cx - 3.6, shY + 4.6]); // CORRECTIONS
      strokeL(ctx, C(D), 0.4, [cx, shY + 5.2, cx, hipY - 1]);
    }
    // epaulettes
    if (!riot) {
      fill(ctx, C(capt ? T2.base : Cl.deep), [cx - W + 0.6, shY - 0.4, cx - W + 3.8, shY - 1.6, cx - W + 4, shY - 0.4, cx - W + 0.8, shY + 0.8]);
      fill(ctx, C(capt ? T2.shadow : Cl.deep), [cx + W - 0.6, shY - 0.4, cx + W - 3.8, shY - 1.6, cx + W - 4, shY - 0.4, cx + W - 0.8, shY + 0.8]);
    }
    // duty belt: buckle, cuffs case, pouches
    const by = hipY - 1.8;
    fill(ctx, C('#0f1012'), [cx - w - 2, by, cx + w + 2, by, cx + w + 2, by + 2.2, cx - w - 2, by + 2.2]);
    ctx.fillStyle = C('rgba(255,255,255,0.12)'); ctx.fillRect(cx - w - 2, by, (w + 2) * 2, 0.4);
    if (!back) { fill(ctx, C('#a9aeb2'), [cx - 0.9, by + 0.2, cx + 0.9, by + 0.2, cx + 0.9, by + 2, cx - 0.9, by + 2]); ctx.fillStyle = C('#0f1012'); ctx.fillRect(cx - 0.4, by + 0.6, 0.8, 1); }
    ctx.fillStyle = C('#1d2024'); ctx.fillRect(cx + w - 2.4, by - 0.2, 1.8, 2.8); ctx.fillRect(cx - w + 0.6, by - 0.2, 1.6, 2.6);
  } else if (out === 'warden') {
    if (!back) {
      fill(ctx, C('#d8d3c8'), [cx - 2.4, shY - 2.6, cx + 2.4, shY - 2.6, cx, shY + 4.6]); // shirt
      fill(ctx, C(K.trim.base), [cx - 0.6, shY - 1.8, cx + 0.6, shY - 1.8, cx + 0.8, shY + 3.6, cx, shY + 4.6, cx - 0.8, shY + 3.6]); // tie
      fill(ctx, C(K.trim.deep), [cx - 0.6, shY - 1.8, cx + 0.6, shY - 1.8, cx + 0.5, shY - 1, cx - 0.5, shY - 1]);
      fill(ctx, C(Cl.light), [cx - 2.4, shY - 2.6, cx - 3.8, shY + 0.2, cx - 2.6, shY + 0.6, cx - 0.1, shY + 5]); // lapels
      fill(ctx, C(Cl.shadow), [cx + 2.4, shY - 2.6, cx + 3.8, shY + 0.2, cx + 2.6, shY + 0.6, cx + 0.1, shY + 5]);
      strokeL(ctx, C(D), 0.45, [cx, shY + 5, cx, hb]);
      ctx.fillStyle = C('#121010'); ctx.fillRect(cx - 0.35, shY + 6.6, 0.7, 0.7); ctx.fillRect(cx - 0.35, shY + 9, 0.7, 0.7);
      ctx.fillStyle = C('#ded8c6'); ctx.fillRect(cx + W * 0.42, shY + 2, 1.8, 0.7); // pocket square
      strokeL(ctx, C(D), 0.4, [cx - W * 0.7, hipY - 2.4, cx - W * 0.25, hipY - 2.4]); strokeL(ctx, C(D), 0.4, [cx + W * 0.25, hipY - 2.4, cx + W * 0.7, hipY - 2.4]);
      // a paunch pushing the buttons
      crease(ctx, D, Lt, [cx - 1.8, hipY - 4, cx, hipY - 3.2, cx + 1.8, hipY - 4]);
    } else {
      strokeL(ctx, C(D), 0.45, [cx, shY + 1, cx, hb]);
      fill(ctx, C(Cl.deep), [cx - 2.4, shY - 2.6, cx + 2.4, shY - 2.6, cx + 2.2, shY - 1.2, cx - 2.2, shY - 1.2]);
    }
  } else if (out === 'nurse') {
    if (!back) {
      fill(ctx, C(K.skin.shadow), [cx - 2, shY - 2.6, cx + 2, shY - 2.6, cx, shY + 1.6]); // V neck
      strokeL(ctx, C(D), 0.45, [cx - 2.2, shY - 2.6, cx, shY + 1.8, cx + 2.2, shY - 2.6]);
      fill(ctx, C('#9a2e26'), [cx + 2.2, shY + 2.8, cx + 3, shY + 2.8, cx + 3, shY + 5.2, cx + 2.2, shY + 5.2]); // red cross
      fill(ctx, C('#9a2e26'), [cx + 1.4, shY + 3.6, cx + 3.8, shY + 3.6, cx + 3.8, shY + 4.4, cx + 1.4, shY + 4.4]);
      fill(ctx, C(Cl.shadow), [cx - W * 0.7, hipY - 4.6, cx - W * 0.7 + 3, hipY - 4.6, cx - W * 0.7 + 3, hipY - 2.2, cx - W * 0.7, hipY - 2.2]); // pocket
      ctx.fillStyle = C('#2b4c6e'); ctx.fillRect(cx - W * 0.7 + 0.6, hipY - 5.4, 0.4, 1.4);
      // stethoscope
      ctx.strokeStyle = C('#22262a'); ctx.lineWidth = 0.55; ctx.beginPath(); ctx.moveTo(cx - 3.0, shY - 2.2); ctx.quadraticCurveTo(cx - 3.0, shY + 3.4, cx - 0.8, shY + 4.6); ctx.moveTo(cx + 3.0, shY - 2.2); ctx.quadraticCurveTo(cx + 2.6, shY + 2, cx + 1.2, shY + 3); ctx.stroke();
      ell(ctx, C('#aeb4b8'), cx - 0.6, shY + 4.8, 0.85, 0.85);
      if (fem) { crease(ctx, D, Lt, [cx - W + 1.8, shY + 4.6, cx - 2, shY + 5.4, cx - 0.6, shY + 4.6]); crease(ctx, D, Lt, [cx + 0.6, shY + 4.6, cx + 2, shY + 5.4, cx + W - 1.8, shY + 4.6]); }
      strokeL(ctx, C(D), 0.4, [cx - w, hipY - 1.6, cx + w, hipY - 1.6]);
    } else strokeL(ctx, C(D), 0.4, [cx - W + 1, shY + 2.2, cx + W - 1, shY + 2.2]);
  } else if (out === 'civilian') {
    if (!back) {
      fill(ctx, C(K.trim.base), [cx - 2.2, shY - 2.6, cx + 2.2, shY - 2.6, cx + 1.6, hb, cx - 1.6, hb]); // shirt under the open jacket
      strokeL(ctx, C(D), 0.55, [cx - 2, shY - 2.4, cx - 1.6, hb]); strokeL(ctx, C(D), 0.55, [cx + 2, shY - 2.4, cx + 1.6, hb]);
      fill(ctx, C(Lt), [cx - W + 1, shY - 0.8, cx - 2.2, shY - 1.6, cx - 2.2, shY + 0.2, cx - W + 1, shY + 0.6]);
      crease(ctx, D, Lt, [cx - w, hipY - 3, cx - w * 0.3, hipY - 5]);
    } else strokeL(ctx, C(D), 0.45, [cx - W + 1, shY + 2.2, cx + W - 1, shY + 2.2]);
  }
  if (fem && out !== 'nurse' && !back) { crease(ctx, D, Lt, [cx - W + 1.8, shY + 4.6, cx - 2, shY + 5.4, cx - 0.6, shY + 4.6]); crease(ctx, D, Lt, [cx + 0.6, shY + 4.6, cx + 2, shY + 5.4, cx + W - 1.8, shY + 4.6]); }
  // grime and sweat (inmates and civilians wear it, staff less)
  grime(ctx, 11 + v * 7 + (back ? 3 : 0), cx - W, shY, W * 2, hipY - shY + 2, out === 'inmate' ? 9 : 3, out === 'inmate' ? 0.24 : 0.12);
  ctx.restore();
  // cool rim down the shadow edge
  strokeL(ctx, C(Cl.rim), 0.45, [cx + S * (W - 0.4), shY + 2.2, cx + S * (W - 1.1), shY + 6.4, cx + S * (w + bel), hipY - 4.2]);
  if (out === 'guard' || out === 'captain' || out === 'disguised' || out === 'riot') { // baton off the hip
    const bx = face === 0 ? cx - w - 1.6 : cx + w + 1.6, by = hipY - 1.2, dir = face === 0 ? 1 : -1;
    segL(ctx, 1.7, OUT, [bx, by], [bx - 0.6 * dir, by + 7.6]);
    segL(ctx, 1.1, C('#141517'), [bx, by], [bx - 0.6 * dir, by + 7.6]);
    ctx.fillStyle = C('rgba(255,255,255,0.2)'); ctx.fillRect(bx - 0.3, by + 0.6, 0.35, 4);
  }
  if (out === 'riot') { // shoulder armour
    for (const s of [-1, 1]) { ell(ctx, OUT, cx + s * (W - 1.6), shY + 0.8, 2.9, 2.2); ell(ctx, C(s === L ? '#3a4149' : '#22272c'), cx + s * (W - 1.6), shY + 0.6, 2.5, 1.8); }
  }
}

function torsoSide(ctx: CanvasRenderingContext2D, ap: Appearance, K: Kit, B: Body, shY: number, hipY: number, lit: number, fem: boolean, v: number) {
  const Cl = K.cloth, out = ap.outfit;
  const hem = out === 'warden' ? 2.6 : out === 'civilian' ? 1.8 : out === 'nurse' ? 1.2 : 0;
  const D = B.depth + (out === 'riot' ? 0.8 : 0), bel = B.belly, hb = hipY + 2.6 + hem;
  // profile: barrel chest forward, hunched traps, belly for the heavy
  const T = [-2.0, shY - 2.8, -D * 0.85, shY - 0.6, -D, shY + 3.4, -D * 0.92, hipY - 3, -D * 0.95, hipY + 1.4, -D * 0.7, hb, D * 0.5, hb, D * 0.8 + bel * 0.4, hipY - 0.6, D + bel * 1.2, hipY - 4.4, D + 0.3, shY + 5.6, D * 0.85, shY + 1, 2.4, shY - 2.6];
  if (fem) { T[18] = D + 0.6; } // a little more chest
  path(ctx, T); ctx.strokeStyle = OUT; ctx.lineWidth = 1.05; ctx.stroke();
  ctx.fillStyle = C(Cl.base); ctx.fill();
  ctx.save(); path(ctx, T); ctx.clip();
  const back = lit > 0 ? -1 : 1; // the side of the profile the light is NOT on (local)
  const dark = out === 'guard' || out === 'captain' || out === 'disguised' || out === 'riot' || out === 'warden';
  ctx.globalAlpha = dark ? 0.55 : 1;
  fill(ctx, C(Cl.light), [lit * (D + 2), shY - 3, -lit * 1, shY - 3, -lit * 0.4, shY + 2, lit * (D + 2), shY + 4]);
  ctx.globalAlpha = 1;
  fill(ctx, C(Cl.shadow), [back * (D + 2), shY + 2.6, back * 1.4, shY + 5.6, back * 1.0, hb + 2, back * (D + 2), hb + 2]);
  fill(ctx, C(Cl.deep), [-D - 1, hipY - 0.4, D + 3, hipY - 1, D + 3, hb + 2, -D - 1, hb + 2]);
  const Dk = Cl.deep, Lt = Cl.light;
  strokeL(ctx, C(Dk), 0.4, [-0.4, shY + 1, -0.2, hipY - 1]); // side seam
  switch (out) {
    case 'inmate':
      fill(ctx, C(Lt), [D * 0.2, shY - 2.6, D + 0.2, shY - 1.4, D * 0.5, shY + 1.4]); // collar
      strokeL(ctx, C(Dk), 0.6, [-D - 1, hipY - 1.6, D + 2, hipY - 1.6]);
      fill(ctx, C(K.trim.base), [D - 1.3, shY + 3.2, D, shY + 3.2, D, shY + 5.2, D - 1.3, shY + 5.2]);
      crease(ctx, Dk, Lt, [D - 1.6, hipY - 3, D - 0.4, hipY - 5.6]);
      break;
    case 'guard': case 'disguised': case 'captain': case 'riot': {
      if (out === 'riot') fill(ctx, C('#1c2025'), [-D * 0.85, shY - 0.6, D * 0.9, shY - 0.6, D + 0.4, hipY - 1.2, -D * 0.9, hipY - 1.2]);
      else {
        fill(ctx, C(out === 'captain' ? K.trim.base : Cl.deep), [-1.8, shY - 1.6, 1.8, shY - 1.6, 1.8, shY - 0.4, -1.8, shY - 0.4]);
        fill(ctx, C(K.trim.base), [D - 1.6, shY + 2.2, D - 0.3, shY + 2.2, D - 0.3, shY + 4, D - 1.6, shY + 4]);
        fill(ctx, C('#0d0f11'), [D - 2.2, shY - 0.2, D - 0.6, shY - 0.2, D - 0.6, shY + 2.2, D - 2.2, shY + 2.2]);
      }
      fill(ctx, C('#0f1012'), [-D - 2, hipY - 1.8, D + 2, hipY - 1.8, D + 2, hipY + 0.4, -D - 2, hipY + 0.4]);
      ctx.fillStyle = C('#1d2024'); ctx.fillRect(-D * 0.6, hipY - 2.1, 2.2, 2.8);
      break;
    }
    case 'warden':
      fill(ctx, C('#d8d3c8'), [D * 0.4, shY - 2.6, D + 0.3, shY - 1.4, D - 0.2, shY + 3.8]);
      fill(ctx, C(K.trim.base), [D - 0.6, shY - 1.2, D + 0.2, shY - 1.2, D + 0.2, shY + 3.4, D - 0.6, shY + 3.4]);
      strokeL(ctx, C(Dk), 0.45, [D - 0.2, shY + 4, D - 0.6, hb]);
      break;
    case 'nurse':
      ctx.strokeStyle = C('#22262a'); ctx.lineWidth = 0.55; ctx.beginPath(); ctx.moveTo(0.4, shY - 2.2); ctx.quadraticCurveTo(D + 0.4, shY + 2, D - 0.8, shY + 4.6); ctx.stroke();
      break;
    case 'civilian':
      strokeL(ctx, C(Dk), 0.5, [D - 0.6, shY - 1, D - 0.4, hb]);
      break;
  }
  grime(ctx, 23 + v * 5, -D, shY, D * 2, hipY - shY, out === 'inmate' ? 6 : 2, out === 'inmate' ? 0.24 : 0.12);
  ctx.restore();
  strokeL(ctx, C(Cl.rim), 0.45, [back * (D + 0.1), shY + 3.6, back * (D - 0.4), hipY - 2]);
  if (out === 'guard' || out === 'captain' || out === 'disguised' || out === 'riot') { // baton angled back off the hip
    segL(ctx, 1.7, OUT, [-D * 0.4, hipY - 1], [-D - 2.6, hipY + 5.6]);
    segL(ctx, 1.1, C('#141517'), [-D * 0.4, hipY - 1], [-D - 2.6, hipY + 5.6]);
  }
  if (out === 'riot') { ell(ctx, OUT, 0.2, shY + 1.4, 2.8, 2.4); ell(ctx, C('#30363d'), 0.2, shY + 1.2, 2.4, 2.0); }
}

// ───────────────────────── heads (pre-rendered per appearance & facing) ─────────────────────────
type Hat = '' | 'cap' | 'capt' | 'helmet';
const hatOf = (ap: Appearance): Hat => ap.outfit === 'riot' ? 'helmet' : ap.outfit === 'captain' ? 'capt' : isUniform(ap.outfit) ? 'cap' : '';
const HB = { x: -10, y: -11, w: 20, h: 22 };
/** Sprite resolution (px per world unit) matched to the current draw scale, so blits are ~1:1 (fast and sharp). */
let RES = 4;
function setRes(ctx: CanvasRenderingContext2D) {
  const m = ctx.getTransform(), sc = Math.hypot(m.a, m.b);
  RES = Math.max(1, Math.min(8, Math.round(sc * 4) / 4));
  DET = RES >= 1.4 ? 1 : 0;
}
const headCache = new Map<string, HTMLCanvasElement>();
function headSprite(ap: Appearance, face: Face): HTMLCanvasElement {
  const key = `${ap.skin}|${ap.hairStyle}|${ap.hairColor}|${ap.facial}|${ap.mark}|${hatOf(ap)}|${ap.build}|${ap.outfit === 'inmate'}|${isFem(ap)}|${signature(ap)}|${face}|${RES}`;
  let c = headCache.get(key);
  if (!c) {
    c = document.createElement('canvas'); c.width = Math.ceil(HB.w * RES); c.height = Math.ceil(HB.h * RES);
    const g = c.getContext('2d')!;
    g.setTransform(RES, 0, 0, RES, -HB.x * RES, -HB.y * RES);
    g.lineCap = 'round'; g.lineJoin = 'round';
    paintHead(g, ap, face);
    if (headCache.size > 400) headCache.delete(headCache.keys().next().value!);
    headCache.set(key, c);
  }
  return c;
}

/** Head at the origin in true screen orientation: cached skull/hair/hat sprite plus live eyes, brows and mouth. */
function drawHead(ctx: CanvasRenderingContext2D, ap: Appearance, face: Face, P: Pose) {
  if (TINT > 0.02) paintHead(ctx, ap, face);
  else blit(ctx, headSprite(ap, face), HB.x, HB.y);
  if (face === 1) return;
  if (face === 2) { ctx.save(); ctx.scale(-1, 1); drawFace(ctx, ap, 3, P.eyes, P.look, P.mouth, P.expr); ctx.restore(); }
  else drawFace(ctx, ap, face, P.eyes, P.look, P.mouth, P.expr);
}

/** Skull outlines, about 6.8 wide and 8 tall: flat crown, cheekbones, a square jaw (narrower and finer for women). */
function headPoly(ap: Appearance, gf: number): number[] {
  const hw = bodyOf(ap).headW, fem = isFem(ap), j = fem ? 0.86 : ap.build === 2 ? 1.08 : 1, ch = fem ? 3.7 : 4.0;
  if (gf === 3) return [-3.2, -3.5, 0.2, -4.2, 2.6, -3.4, 3.4, -1.6, 3.4, -0.5, 4.2, 0.9, 3.6, 1.4, 3.7, 2.4, 3.3 * j, 3.3, 2.2, ch, -0.4, ch, -2.6 * j, 2.4, -3.5, -0.4].map((v, i) => i % 2 ? v : v * hw);
  return [0, -4.1, 2.4, -3.7, 3.3, -2.1, 3.4, 0.2, 3.1 * j, 2.0, 2.2 * j, 3.3, 0.9, ch, -0.9, ch, -2.2 * j, 3.3, -3.1 * j, 2.0, -3.4, 0.2, -3.3, -2.1, -2.4, -3.7].map((v, i) => i % 2 ? v : v * hw);
}

/** Skin, ears, nose, facial hair, marks, hair and hat. gf: geometry facing (side views painted as 3, mirrored for 2). */
function paintHead(ctx: CanvasRenderingContext2D, ap: Appearance, face: Face) {
  ctx.save();
  if (face === 2) ctx.scale(-1, 1);
  const lx = face === 2 ? 1 : -1; // light x direction in local coords
  const gf = face === 2 ? 3 : face;
  const K = kitOf(ap), S = K.skin, hw = bodyOf(ap).headW, hat = hatOf(ap), aged = isAged(ap), fem = isFem(ap), sig = signature(ap);
  const R = rng(seedOf(ap) + gf);
  hairBack(ctx, ap, K, gf, hw, lx, hat);
  // ears
  if (gf !== 3) for (const s of [-1, 1]) {
    const x = s * 3.35 * hw, ear = [x, -1.0, x + s * 0.9, -1.1, x + s * 1.1, 0.4, x + s * 0.6, 1.8, x, 1.9];
    path(ctx, ear); ctx.strokeStyle = OUT; ctx.lineWidth = 0.7; ctx.stroke(); ctx.fillStyle = C(s === lx ? S.base : S.shadow); ctx.fill();
    ell(ctx, C(S.deep), x + s * 0.45, 0.4, 0.3, 0.8);
  }
  const hd = headPoly(ap, gf);
  path(ctx, hd); ctx.strokeStyle = OUT; ctx.lineWidth = 0.8; ctx.stroke();
  ctx.fillStyle = C(S.base); ctx.fill();
  ctx.save(); path(ctx, hd); ctx.clip();
  // mottled skin
  for (let i = 0; i < 10; i++) blob(ctx, R() < 0.5 ? 'rgba(120,60,50,0.07)' : 'rgba(60,70,60,0.06)', (R() - 0.5) * 7, (R() - 0.5) * 8, 0.6 + R() * 1.2, 0.5 + R());
  if (gf === 0) {
    fill(ctx, C(S.light), [-3.6, -4.4, 0.4, -4.4, -0.2, -1.8, -1.6, -1.2, -3.6, -1.4]); // forehead, key-lit
    fill(ctx, C(S.light), [-3.4, 0.2, -1.9, 0.5, -1.6, 1.6, -3.0, 1.9]); // left cheekbone
    fill(ctx, C(S.shadow), [0.9, -4.6, 4, -4.6, 4, 4.6, 0.6, 4.6, 1.5, 2.6, 1.9, 1.0, 1.2, -0.6, 1.2, -2.2]); // the turned side
    fill(ctx, C(S.shadow), [-3.6, 1.6, -2.2, 2.2, -1.2, 3.6, -3.6, 3.6]);
    // sockets under the brow ridge
    fill(ctx, C(S.deep), [-2.5, -0.9, -0.4, -1.0, -0.4, -0.1, -1.3, 0.25, -2.6, 0.0]);
    fill(ctx, C(S.deep), [2.5, -0.9, 0.4, -1.0, 0.4, -0.1, 1.3, 0.25, 2.6, 0.0]);
    fill(ctx, C(S.deep), [-3.5, 2.9, 3.5, 2.9, 3.5, 4.6, -3.5, 4.6]); // jaw underside
    // nose: lit ridge, shadowed side, dark under
    const crook = sig === 'brick' ? 0.35 : 0;
    fill(ctx, C(S.light), [-0.35, -0.5, 0.2, -0.5, 0.35 + crook, 1.0, -0.1 + crook, 1.5, -0.5 + crook, 1.4]);
    fill(ctx, C(S.shadow), [0.3, -0.4, 0.9 + crook, 1.5, 0.2 + crook, 1.6]);
    fill(ctx, C(S.deep), [-0.8 + crook, 1.55, 0.9 + crook, 1.55, 0.6 + crook, 1.95, -0.5 + crook, 1.95]);
    if (aged || fem === false && ap.build === 2) { strokeL(ctx, C(S.deep), 0.3, [-1.1, 1.4, -1.6, 2.8]); strokeL(ctx, C(S.deep), 0.3, [1.1, 1.4, 1.6, 2.8]); } // nasolabial folds
    if (aged) { ctx.globalAlpha = 0.7; strokeL(ctx, C(S.deep), 0.25, [-1.8, -2.4, 0, -2.6, 1.8, -2.4]); strokeL(ctx, C(S.deep), 0.25, [-1.4, -3.1, 0, -3.3, 1.4, -3.1]); strokeL(ctx, C(S.shadow), 0.3, [-2.2, 0.7, -1.2, 0.95]); strokeL(ctx, C(S.shadow), 0.3, [2.2, 0.7, 1.2, 0.95]); ctx.globalAlpha = 1; }
    else if (!fem) { ctx.globalAlpha = 0.45; strokeL(ctx, C(S.deep), 0.22, [-0.35, -1.6, -0.3, -0.9]); strokeL(ctx, C(S.deep), 0.22, [0.35, -1.6, 0.3, -0.9]); ctx.globalAlpha = 1; } // frown "11"
  } else if (gf === 3) {
    fill(ctx, C(S.light), lx < 0 ? [-3.8, -4.6, 0.6, -4.6, -0.6, -0.6, -3.8, 0.4] : [0, -4.6, 4.6, -4.6, 4.6, 0.4, 1.4, 0.6]);
    fill(ctx, C(S.shadow), lx < 0 ? [1.2, -1.2, 4.6, -1.6, 4.6, 4.6, 0.4, 4.6] : [-4, -1, -1.2, 0, -1.6, 4.6, -4, 4.6]);
    fill(ctx, C(S.deep), [1.4, -1.2, 3.4, -1.4, 3.3, -0.3, 1.6, 0.1]); // the eye socket under the brow
    fill(ctx, C(S.deep), [-3, 2.8, 3.6, 2.6, 3.6, 4.6, -3, 4.6]);
    fill(ctx, C(S.deep), [3.6, 1.2, 4.3, 0.9, 3.7, 1.5]);
    ell(ctx, C(S.shadow), -0.6, 0.3, 0.9, 1.3); ell(ctx, C(S.deep), -0.5, 0.35, 0.35, 0.7); // ear
    if (aged) { ctx.globalAlpha = 0.7; strokeL(ctx, C(S.deep), 0.25, [2.2, -2.6, 3.0, -2.8]); strokeL(ctx, C(S.deep), 0.3, [2.4, 1.5, 2.8, 2.8]); ctx.globalAlpha = 1; }
  } else {
    fill(ctx, C(S.shadow), [0.6, -4.6, 4, -4.6, 4, 4.6, 0.4, 4.6]);
    fill(ctx, C(S.deep), [-3.6, 2.8, 3.6, 2.8, 3.6, 4.6, -3.6, 4.6]); // nape
    if (ap.build >= 2) strokeL(ctx, C(S.deep), 0.35, [-2.2, 2.1, 0, 2.4, 2.2, 2.1]); // neck roll
  }
  // marks
  if (ap.mark === 1 && gf !== 1) { // a pale, raised scar splitting the brow and running onto the cheek
    const sx = gf === 3 ? 1.6 : -1.9, pts = [sx - 0.3, -2.6, sx, -1.2, sx + 0.3, 0.2, sx + 0.5, 1.6];
    ctx.globalAlpha = 0.6; strokeL(ctx, C(S.deep), 0.55, pts); ctx.globalAlpha = 1;
    strokeL(ctx, C('#b6877a'), 0.28, pts);
  }
  if (ap.mark === 3 && gf !== 1) { ctx.fillStyle = 'rgba(110,58,32,0.45)'; for (let i = 0; i < 9; i++) { const px = (gf === 3 ? 2.2 : (R() < 0.5 ? -2.6 : 1.6)) + R() * 1.4, py = 0.6 + R() * 1.4; ctx.fillRect(px, py, 0.28, 0.28); } }
  // stubble (and the five o'clock shadow every man inside has)
  if (!fem && gf !== 1) {
    const dense = ap.facial === 1 ? 0.5 : 0.22;
    ctx.fillStyle = C(css(mute(hex(ap.hairColor), 0.3, 0.55), dense));
    for (let i = 0; i < 70; i++) { const x = (gf === 3 ? -0.5 : -3.3) + R() * (gf === 3 ? 4.6 : 6.6), y = 0.8 + R() * 3.4; if (gf === 0 && Math.abs(x) < 1.0 && y < 1.9) continue; ctx.fillRect(x, y, 0.26, 0.26); }
  }
  ctx.restore();
  // rim light on the shadow edge
  if (gf === 0) strokeL(ctx, C(S.rim), 0.4, [3.2 * hw, -2.0, 3.3 * hw, 0.2, 3.0 * hw, 2.0]);
  else if (gf === 3 && lx < 0) strokeL(ctx, C(S.rim), 0.4, [3.3, -1.4, 3.3, -0.5]);
  facialHair(ctx, ap, K, gf, hw, lx);
  if (hat) drawHat(ctx, ap, K, gf, hw, lx, hat);
  else hairFront(ctx, ap, K, gf, hw, lx, R);
  ctx.restore();
}

function facialHair(ctx: CanvasRenderingContext2D, ap: Appearance, K: Kit, gf: number, hw: number, lx: number) {
  const f = ap.facial, H = K.hair;
  if (f < 2) return;
  const side = gf === 3;
  if (gf === 1) { if (f === 2) { fill(ctx, C(H.shadow), [-3.4 * hw, 1.2, -2.6, 2.6, -3.0, 3.2]); fill(ctx, C(H.deep), [3.4 * hw, 1.2, 2.6, 2.6, 3.0, 3.2]); } return; }
  const tache = side ? [2.4, 1.7, 3.9, 1.6, 4.1, 2.3, 2.6, 2.4] : [-1.8, 2.2, -0.6, 1.75, 0.6, 1.75, 1.8, 2.2, 1.6, 2.6, 0, 2.3, -1.6, 2.6];
  if (f === 2) { // full beard, ragged at the edges
    const bd = side ? [-1.4, 0.4, 0.8, 1.6, 2.6, 1.4, 3.9, 1.8, 4.0, 3.2, 3.0, 4.9, 0.6, 5.0, -1.8, 3.0] : [-3.4 * hw, 0.2, -2.2, 1.6, -1.1, 2.6, 1.1, 2.6, 2.2, 1.6, 3.4 * hw, 0.2, 3.2 * hw, 2.6, 2.0, 4.4, 0, 5.1, -2.0, 4.4, -3.2 * hw, 2.6];
    path(ctx, bd); ctx.strokeStyle = OUT; ctx.lineWidth = 0.6; ctx.stroke();
    ctx.fillStyle = C(H.base); ctx.fill();
    ctx.save(); path(ctx, bd); ctx.clip();
    fill(ctx, C(H.shadow), side ? (lx < 0 ? [1.6, 0, 5, 0, 5, 6, 1.6, 6] : [-2, 0, 1, 0, 1, 6, -2, 6]) : [0.6, 0, 4, 0, 4, 6, 0.6, 6]);
    fill(ctx, C(H.deep), [-4, 4.2, 4, 4.2, 4, 6, -4, 6]);
    if (!side) fill(ctx, C(H.light), [-3.6, 0.2, -2.4, 0.4, -2.8, 2.6, -3.6, 2.2]);
    ctx.strokeStyle = C(H.deep); ctx.lineWidth = 0.22; ctx.beginPath();
    for (let i = -4; i <= 4; i++) { const x0 = (side ? 1.4 : 0) + i * 0.8; ctx.moveTo(x0, 3.0 + Math.abs(i) * 0.05); ctx.lineTo(x0 + i * 0.1, 4.6 - Math.abs(i) * 0.25); }
    ctx.stroke(); ctx.restore();
  }
  if (f === 2 || f === 3 || f === 4) { // moustache
    path(ctx, tache); ctx.strokeStyle = OUT; ctx.lineWidth = 0.45; ctx.stroke(); ctx.fillStyle = C(H.base); ctx.fill();
    if (!side) fill(ctx, C(H.shadow), [0.2, 1.75, 1.8, 2.2, 1.6, 2.6, 0.2, 2.3]);
  }
  if (f === 4) { // goatee
    const gt = side ? [2.6, 3.0, 3.8, 2.9, 3.6, 4.6, 2.4, 4.4] : [-1.2, 2.9, 1.2, 2.9, 1.1, 4.5, 0, 4.9, -1.1, 4.5];
    path(ctx, gt); ctx.strokeStyle = OUT; ctx.lineWidth = 0.45; ctx.stroke(); ctx.fillStyle = C(H.base); ctx.fill();
    if (!side) fill(ctx, C(H.shadow), [0.1, 2.9, 1.2, 2.9, 1.1, 4.5, 0.1, 4.9]);
  }
}

// ── hair ──
/** Front-view hair silhouettes: [crown lift above the skull, hairline y, side length]. */
function hairBack(ctx: CanvasRenderingContext2D, ap: Appearance, K: Kit, gf: number, hw: number, lx: number, hat: Hat) {
  const st = ap.hairStyle, H = K.hair;
  if (hat === 'helmet') return;
  if (st === 4 && gf === 0) { // long hair behind the shoulders
    const p = [-3.9 * hw, -2, 3.9 * hw, -2, 4.1 * hw, 6.2, 2.6, 7.0, -2.6, 7.0, -4.1 * hw, 6.2];
    path(ctx, p); ctx.strokeStyle = OUT; ctx.lineWidth = 0.7; ctx.stroke(); ctx.fillStyle = C(H.deep); ctx.fill();
  }
  if (st === 8 && gf === 0 && !hat) for (const s of [-1, 1]) braid(ctx, H, s * 3.3 * hw, 1, s * 3.6 * hw, 7.6);
  if (gf === 3) {
    if (st === 5) { // ponytail hangs behind
      const p = [-3.2, -2.4, -5.6, -0.4, -5.4, 5.0, -4.4, 5.6, -3.6, 1.0, -2.8, -0.4];
      path(ctx, p); ctx.strokeStyle = OUT; ctx.lineWidth = 0.6; ctx.stroke(); ctx.fillStyle = C(H.base); ctx.fill();
      fill(ctx, C(H.shadow), [-4.6, -0.2, -5.4, 0.2, -5.2, 5.0, -4.4, 5.4]);
      fill(ctx, C('#1c1c1f'), [-3.6, -2.0, -2.6, -1.6, -2.8, -0.6, -3.8, -0.8]);
    }
    if (st === 8 && !hat) braid(ctx, H, -3.2, 0.6, -4.0, 7.6);
    if (st === 4 && !hat) { const p = [-3.6, -2.8, -1.0, -1.6, -1.4, 5.2, -3.4, 6.4, -4.4, 3.0]; path(ctx, p); ctx.strokeStyle = OUT; ctx.lineWidth = 0.6; ctx.stroke(); ctx.fillStyle = C(H.deep); ctx.fill(); }
  }
}
function braid(ctx: CanvasRenderingContext2D, H: Ramp, x0: number, y0: number, x1: number, y1: number) {
  const n = 6;
  for (let i = 0; i <= n; i++) {
    const t = i / n, x = x0 + (x1 - x0) * t, y = y0 + (y1 - y0) * t;
    ell(ctx, OUT, x, y, 0.85, 0.75); ell(ctx, C(H.shadow), x, y, 0.65, 0.58); ell(ctx, C(H.base), x - 0.15, y - 0.15, 0.4, 0.32);
  }
}

function hairFront(ctx: CanvasRenderingContext2D, ap: Appearance, K: Kit, gf: number, hw: number, lx: number, R: () => number) {
  const st = ap.hairStyle, H = K.hair, side = gf === 3;
  const x = (v: number) => v * hw;
  if (st === 7) { // bald: a hard scalp highlight and grey stubble at the sides for the old
    ell(ctx, C(K.skin.light), side ? 0.4 * -lx + 0.4 : x(-1.3), -3.2, 1.3, 0.6, -0.3);
    if (isAged(ap)) { ctx.fillStyle = C(css(mute(hex(ap.hairColor), 0.3, 0.8), 0.5)); for (let i = 0; i < 30; i++) { const a = R() < 0.5 ? -1 : 1, px = side ? -3.2 + R() * 2.6 : a * x(2.6 + R() * 0.8), py = -1.6 + R() * 2; ctx.fillRect(px, py, 0.25, 0.25); } }
    return;
  }
  let p: number[];
  if (gf === 0) {
    switch (st) {
      case 0: p = [x(-3.45), -0.8, x(-3.4), -2.6, x(-2.5), -3.9, 0, -4.35, x(2.5), -3.9, x(3.4), -2.6, x(3.45), -0.8, x(3.0), -2.0, x(1.8), -2.7, 0, -2.9, x(-1.8), -2.7, x(-3.0), -2.0]; break;
      case 1: p = [x(-3.6), -0.4, x(-3.6), -2.8, x(-2.8), -4.4, 0, -4.9, x(2.8), -4.4, x(3.6), -2.8, x(3.6), -0.4, x(3.1), -1.8, x(2.2), -2.7, x(1.2), -2.4, 0, -2.9, x(-1.3), -2.5, x(-2.4), -2.9, x(-3.1), -1.8]; break;
      case 2: p = [x(-3.55), -0.6, x(-3.6), -3.0, x(-2.6), -4.6, 0, -5.0, x(2.8), -4.6, x(3.6), -3.0, x(3.55), -0.6, x(3.0), -2.4, x(1.6), -3.2, x(-0.8), -3.4, x(-2.6), -3.0, x(-3.1), -2.2]; break;
      case 3: p = [x(-4.1), 0.0, x(-4.3), -2.8, x(-3.4), -4.8, x(-1.4), -5.6, x(1.4), -5.6, x(3.4), -4.8, x(4.3), -2.8, x(4.1), 0.0, x(3.2), -1.6, x(1.6), -2.4, 0, -2.2, x(-1.6), -2.4, x(-3.2), -1.6]; break;
      case 4: p = [x(-3.9), 5.6, x(-3.9), -2.8, x(-2.8), -4.6, 0, -5.0, x(2.8), -4.6, x(3.9), -2.8, x(3.9), 5.6, x(3.1), 4.8, x(3.2), -0.6, x(2.4), -2.6, x(0.4), -3.2, x(-1.8), -2.6, x(-3.1), -0.8, x(-3.1), 4.8]; break;
      case 5: p = [x(-3.5), -0.8, x(-3.5), -3.0, x(-2.6), -4.5, 0, -4.8, x(2.6), -4.5, x(3.5), -3.0, x(3.5), -0.8, x(3.0), -2.2, x(1.6), -3.0, 0, -3.2, x(-1.6), -3.0, x(-3.0), -2.2]; break;
      case 6: p = [-0.9, -2.8, -1.0, -4.6, -0.5, -5.9, 0.2, -6.3, 0.9, -5.7, 1.1, -4.6, 0.9, -2.8]; break;
      default: p = [x(-3.5), -0.8, x(-3.5), -3.0, x(-2.6), -4.5, 0, -4.8, x(2.6), -4.5, x(3.5), -3.0, x(3.5), -0.8, x(3.0), -2.4, x(1.6), -3.1, 0, -3.3, x(-1.6), -3.1, x(-3.0), -2.4]; // braids/cornrows
    }
  } else if (gf === 1) {
    switch (st) {
      case 0: p = [x(-3.4), 1.6, x(-3.45), -2.6, x(-2.5), -3.9, 0, -4.35, x(2.5), -3.9, x(3.45), -2.6, x(3.4), 1.6, 0, 2.0]; break;
      case 3: p = [x(-4.2), 2.2, x(-4.3), -2.8, x(-3.4), -4.8, 0, -5.6, x(3.4), -4.8, x(4.3), -2.8, x(4.2), 2.2, 0, 2.8]; break;
      case 4: p = [x(-4.0), 6.6, x(-3.9), -2.8, x(-2.8), -4.6, 0, -5.0, x(2.8), -4.6, x(3.9), -2.8, x(4.0), 6.6, 0, 7.2]; break;
      case 6: p = [-1.0, 2.0, -1.0, -4.6, -0.5, -5.9, 0.2, -6.3, 0.9, -5.7, 1.1, -4.6, 1.0, 2.0]; break;
      default: p = [x(-3.55), 2.2, x(-3.6), -2.8, x(-2.7), -4.5, 0, -4.9, x(2.7), -4.5, x(3.6), -2.8, x(3.55), 2.2, 0, 2.6];
    }
  } else {
    switch (st) {
      case 0: p = [-3.5, 1.2, -3.6, -2.4, -2.2, -3.9, 0.4, -4.35, 2.4, -3.7, 2.8, -2.6, 1.2, -2.8, -0.6, -1.6, -1.4, 0.8]; break;
      case 3: p = [-4.4, 1.8, -4.4, -2.8, -2.8, -5.2, 0.6, -5.6, 3.0, -4.4, 3.3, -2.6, 1.6, -2.6, 0, -1.4, -1.2, 1.2]; break;
      case 4: p = [-4.2, 5.6, -4.0, -2.8, -2.4, -4.6, 0.6, -5.0, 2.8, -4.0, 3.3, -2.4, 1.4, -2.8, -0.6, -1.4, -1.4, 3.6, -2.8, 5.0]; break;
      case 6: p = [-3.8, 0.4, -3.8, -2.4, -2.6, -4.2, -0.6, -5.6, 1.4, -5.8, 2.6, -4.8, 1.2, -4.2, -1.0, -3.8, -2.6, -2.2]; break;
      default: p = [-3.6, 1.2, -3.7, -2.6, -2.4, -4.3, 0.4, -4.8, 2.6, -4.0, 3.2, -2.6, 1.4, -3.0, -0.4, -1.8, -1.2, 0.6];
    }
  }
  if (st === 6 && gf !== 3) { // mohawk: blue-grey shaved sides
    ctx.save(); path(ctx, headPoly(ap, gf)); ctx.clip();
    fill(ctx, 'rgba(36,44,52,0.28)', [x(-3.6), -1.2, x(-3.6), -4.6, x(3.6), -4.6, x(3.6), -1.2]);
    ctx.restore();
  }
  path(ctx, p); ctx.strokeStyle = OUT; ctx.lineWidth = st === 0 ? 0.45 : 0.65; ctx.stroke();
  ctx.globalAlpha = st === 0 ? 0.88 : 1; ctx.fillStyle = C(H.base); ctx.fill(); ctx.globalAlpha = 1;
  ctx.save(); path(ctx, p); ctx.clip();
  // hard light block on the lit side, shadow on the other
  if (side) { fill(ctx, C(H.light), lx < 0 ? [-6, -7, 0, -7, -1, -2, -6, -1] : [0, -7, 6, -7, 6, -1, 1, -2]); fill(ctx, C(H.shadow), lx < 0 ? [-6, 0, 6, 0, 6, 8, -6, 8] : [-6, -1, 0, -1, 0, 8, -6, 8]); }
  else { fill(ctx, C(H.light), [-6, -7, -0.6, -7, -1.4, -3.2, -6, -2]); fill(ctx, C(H.shadow), [0.8, -7, 6, -7, 6, 8, 0.4, 8]); if (gf === 1) fill(ctx, C(H.deep), [-6, 0.6, 6, 0.6, 6, 8, -6, 8]); }
  // strands / texture
  ctx.strokeStyle = C(H.deep); ctx.lineWidth = 0.22; ctx.beginPath();
  if (st === 0) { ctx.fillStyle = C(H.deep); for (let i = 0; i < 26; i++) ctx.fillRect((R() - 0.5) * 7, -4.4 + R() * 3.4, 0.22, 0.22); }
  else if (st === 3) for (let i = 0; i < 14; i++) { const cx0 = (R() - 0.5) * 8, cy0 = -5.2 + R() * 4; ctx.moveTo(cx0 + 0.5, cy0); ctx.arc(cx0, cy0, 0.5, 0, 5); }
  else if (st === 8) for (let i = -2; i <= 2; i++) { ctx.moveTo(i * 1.4 * hw, gf === 0 ? -2.8 : -4.6); ctx.quadraticCurveTo(i * 1.7 * hw, -4, i * 1.5 * hw, gf === 0 ? -4.7 : 2.2); }
  else for (let i = 0; i < 7; i++) { const sx0 = (i / 6 - 0.5) * 6.4 * hw; if (gf === 1) { ctx.moveTo(sx0, -4.4); ctx.quadraticCurveTo(sx0 * 1.05, -1, sx0 * 0.95, st === 4 ? 6 : 1.8); } else if (gf === 0) { ctx.moveTo(sx0 * 0.4, -4.6); ctx.quadraticCurveTo(sx0 * 0.9, -4, sx0 + (st === 2 ? 0.8 : 0), -2.6); } else { ctx.moveTo(1.6 - i * 0.6, -4.6); ctx.lineTo(-0.4 - i * 0.6, -2.4 + (st === 4 ? 4 : 0)); } }
  ctx.stroke();
  if (st === 2) { ctx.strokeStyle = C(H.light); ctx.lineWidth = 0.4; ctx.beginPath(); ctx.moveTo(x(-2.2), -4.1); ctx.quadraticCurveTo(0, -4.6, x(1.8), -4.1); ctx.stroke(); } // grease shine
  ctx.restore();
  if (st === 5 && gf === 1) { // ponytail down the back
    const pt = [-0.9, -2.2, 0.9, -2.2, 1.1, 3.4, 0, 6.2, -1.1, 3.4];
    path(ctx, pt); ctx.strokeStyle = OUT; ctx.lineWidth = 0.55; ctx.stroke(); ctx.fillStyle = C(H.base); ctx.fill();
    fill(ctx, C(H.shadow), [0.1, -2.2, 0.9, -2.2, 1.1, 3.4, 0, 6.2]);
    fill(ctx, C('#1c1c1f'), [-1, -1.6, 1, -1.6, 1, -0.8, -1, -0.8]);
  }
  if (st === 8 && gf === 1) { braid(ctx, H, -1.8, 1.4, -2.2, 7.6); braid(ctx, H, 1.8, 1.4, 2.2, 7.6); }
}

/** Peaked cap (guards, the captain's with a gold band) or the riot helmet with its visor. */
function drawHat(ctx: CanvasRenderingContext2D, ap: Appearance, K: Kit, gf: number, hw: number, lx: number, hat: Hat) {
  const x = (v: number) => v * hw, H = K.hair, T2 = kitOf({ ...ap, outfit: 'captain' }).trim;
  if (hat === 'helmet') {
    const hm = gf === 3 ? [-4.4, 1.6, -4.6, -2.0, -3.4, -4.6, -0.4, -5.6, 2.6, -5.0, 4.2, -2.8, 4.6, -1.0, 4.6, 1.2, 2.0, 1.2] : [x(-4.4), 1.2, x(-4.5), -2.2, x(-3.4), -4.8, 0, -5.7, x(3.4), -4.8, x(4.5), -2.2, x(4.4), 1.2];
    path(ctx, hm); ctx.strokeStyle = OUT; ctx.lineWidth = 0.8; ctx.stroke(); ctx.fillStyle = C('#1d2228'); ctx.fill();
    ctx.save(); path(ctx, hm); ctx.clip();
    fill(ctx, C('#3a424b'), gf === 3 && lx > 0 ? [0, -7, 6, -7, 6, -2.4, 0, -3.4] : [-6, -7, 0, -7, -0.4, -3.6, -6, -2.6]);
    fill(ctx, C('#121519'), [-6, -0.2, 6, -0.2, 6, 3, -6, 3]);
    ctx.restore();
    if (gf === 0) { // visor down over the face
      const v = [x(-3.6), -1.6, x(3.6), -1.6, x(3.4), 3.6, x(2.2), 4.6, x(-2.2), 4.6, x(-3.4), 3.6];
      path(ctx, v); ctx.fillStyle = 'rgba(96,130,156,0.42)'; ctx.fill(); ctx.strokeStyle = OUT; ctx.lineWidth = 0.5; ctx.stroke();
      strokeL(ctx, 'rgba(220,236,250,0.55)', 0.35, [x(-2.6), -1.0, x(0.6), -1.0]);
    } else if (gf === 3) {
      const v = [0.6, -1.6, 4.8, -1.4, 4.6, 3.4, 2.6, 4.4]; path(ctx, v); ctx.fillStyle = 'rgba(96,130,156,0.45)'; ctx.fill(); ctx.strokeStyle = OUT; ctx.lineWidth = 0.5; ctx.stroke();
    } else { fill(ctx, C('#d6dade'), [-1.8, -3.6, 1.8, -3.6, 1.8, -2.7, -1.8, -2.7]); }
    return;
  }
  const capt = hat === 'capt', crown = K.cloth;
  // hair showing under the cap
  if (ap.hairStyle !== 7) {
    ctx.fillStyle = C(H.shadow);
    if (gf === 0) { ctx.fillRect(x(-3.45), -2.4, 0.9, 1.8); ctx.fillRect(x(3.45) - 0.9, -2.4, 0.9, 1.8); }
    else if (gf === 1) { ctx.beginPath(); ctx.roundRect(x(-3.3), -2.6, x(6.6), 4.2, [0, 0, 1.6, 1.6]); ctx.fill(); }
    else { ctx.beginPath(); ctx.moveTo(-3.7, -2.4); ctx.lineTo(0.2, -2.4); ctx.lineTo(-1.2, 0.2); ctx.lineTo(-3.4, 1.4); ctx.closePath(); ctx.fill(); }
    if (ap.hairStyle === 5 && gf === 1) { const pt = [-0.9, -1.4, 0.9, -1.4, 1.1, 3.6, 0, 6.0, -1.1, 3.6]; path(ctx, pt); ctx.strokeStyle = OUT; ctx.lineWidth = 0.5; ctx.stroke(); ctx.fillStyle = C(H.base); ctx.fill(); }
  }
  const cp = gf === 3 ? [-3.8, -1.6, -3.8, -3.6, -2.4, -5.4, 1.0, -5.8, 3.2, -4.6, 3.6, -2.4, 3.6, -1.6] : [x(-3.8), -1.6, x(-3.9), -3.6, x(-3.2), -5.4, 0, -6.0, x(3.2), -5.4, x(3.9), -3.6, x(3.8), -1.6];
  path(ctx, cp); ctx.strokeStyle = OUT; ctx.lineWidth = 0.75; ctx.stroke(); ctx.fillStyle = C(crown.base); ctx.fill();
  ctx.save(); path(ctx, cp); ctx.clip();
  fill(ctx, C(crown.light), gf === 3 && lx > 0 ? [0.4, -7, 6, -7, 6, -3.6, 0.8, -4.2] : [-6, -7, -0.4, -7, -1.2, -4.2, -6, -3.4]);
  fill(ctx, C(crown.shadow), gf === 3 && lx > 0 ? [-6, -4, 0, -4, 0, 0, -6, 0] : [0.8, -7, 6, -7, 6, 0, 0.6, 0]);
  fill(ctx, C(capt ? T2.base : '#0c0f16'), [-6, -2.7, 6, -2.7, 6, -1.6, -6, -1.6]); // band
  ctx.restore();
  if (gf !== 1) { // cap badge
    const bx = gf === 3 ? 2.6 : 0;
    fill(ctx, C(T2.light), [bx, -5.1, bx + 0.75, -4.5, bx + 0.5, -3.5, bx - 0.5, -3.5, bx - 0.75, -4.5]);
  }
  ctx.fillStyle = C('#07090d'); // peak
  if (gf === 0) { path(ctx, [x(-3.9), -1.8, x(3.9), -1.8, x(3.2), -0.6, 0, -0.2, x(-3.2), -0.6]); ctx.fill(); strokeL(ctx, 'rgba(160,180,200,0.35)', 0.3, [x(-2.8), -1.0, 0, -0.7, x(2.8), -1.0]); if (capt) strokeL(ctx, C(T2.base), 0.35, [x(-3), -1.4, x(3), -1.4]); fill(ctx, 'rgba(8,8,10,0.35)', [x(-3.4), -0.4, x(3.4), -0.4, x(3.4), 0.6, x(-3.4), 0.6]); }
  else if (gf === 3) { path(ctx, [1.6, -2.2, 3.6, -2.4, 6.0, -1.4, 5.8, -0.9, 1.6, -1.2]); ctx.fill(); fill(ctx, 'rgba(8,8,10,0.3)', [1.6, -1.2, 4.6, -1.0, 4.4, 0.2, 1.6, 0.2]); }
  else fill(ctx, C(crown.deep), [x(-3.8), -2.0, x(3.8), -2.0, x(3.8), -1.4, x(-3.8), -1.4]);
}

/** Live features (blinks, gaze, expression, talking). Hooded eyes: dark slits under a heavy brow, no whites. */
function drawFace(ctx: CanvasRenderingContext2D, ap: Appearance, gf: number, eyes: Pose['eyes'], look: number, mouth: number, expr: number) {
  if (hatOf(ap) === 'helmet' && gf === 0) return; // behind the visor
  const K = kitOf(ap), S = K.skin, hw = bodyOf(ap).headW, fem = isFem(ap);
  const tired = expr === 1, angry = expr === 2, hurt = expr === 3, happy = expr === 4, sad = expr === 5;
  const side = gf === 3;
  const eyeY = -0.4;
  const xs = side ? [2.4 + look * 0.2] : [-1.35 * hw + look * 0.35, 1.35 * hw + look * 0.35];
  const ink = C('#140e0c');
  // eyes
  ctx.fillStyle = ink; ctx.strokeStyle = ink;
  for (let i = 0; i < xs.length; i++) {
    const x = xs[i], e = hurt && i === 0 && eyes === 'open' ? 'squint' : eyes;
    const w = side ? 0.55 : fem ? 0.85 : 0.78;
    if (e === 'open') { const h = (tired ? 0.28 : happy ? 0.32 : fem ? 0.55 : 0.44) * (angry ? 0.85 : 1); ctx.fillRect(x - w, eyeY - h * 0.5, w * 2, h); }
    else if (e === 'squint') ctx.fillRect(x - w, eyeY, w * 2, 0.24);
    else if (e === 'closed') { ctx.fillStyle = C(S.shadow); ctx.fillRect(x - w, eyeY - 0.3, w * 2, 0.5); ctx.fillStyle = ink; ctx.fillRect(x - w, eyeY + 0.15, w * 2, 0.2); }
    else { ctx.lineWidth = 0.3; ctx.beginPath(); ctx.moveTo(x - 0.5, eyeY - 0.5); ctx.lineTo(x + 0.5, eyeY + 0.5); ctx.moveTo(x + 0.5, eyeY - 0.5); ctx.lineTo(x - 0.5, eyeY + 0.5); ctx.stroke(); }
  }
  // brows: heavy, low; angle by mood (a cap brim hides most of them)
  if (hatOf(ap) !== 'cap' && hatOf(ap) !== 'capt' || angry) {
    const by = eyeY - 0.95 + (angry ? 0.2 : 0), tilt = angry ? 0.55 : sad || hurt ? -0.45 : tired ? -0.2 : 0.1;
    ctx.strokeStyle = C(K.hair.deep); ctx.lineWidth = fem ? 0.38 : 0.55; ctx.beginPath();
    for (let i = 0; i < xs.length; i++) {
      const x = xs[i], inner = side ? 1 : i === 0 ? 1 : -1;
      ctx.moveTo(x - 1.0 * inner, by - tilt * 0.2); ctx.lineTo(x + 0.95 * inner, by + tilt * 0.45);
    }
    ctx.stroke();
  }
  // mouth
  const mx = side ? 3.3 : look * 0.2, my = 2.55;
  if (hurt && mouth < 0.3) mouth = 0.3;
  if (mouth > 0.08) {
    const w = side ? 0.4 : 0.75 + (angry ? 0.25 : 0), h = 0.25 + mouth * 0.65;
    ell(ctx, C('#2a100d'), mx, my + h * 0.3, w, h);
    if (angry || hurt) { ctx.fillStyle = C('rgba(200,192,176,0.8)'); ctx.fillRect(mx - w * 0.7, my - 0.05, w * 1.4, Math.min(0.28, h * 0.4)); }
  } else {
    const w = side ? 0.5 : fem ? 0.75 : 0.9, dn = happy ? -0.18 : sad || angry ? 0.3 : 0.15;
    ctx.strokeStyle = fem ? C(css(mix(mute(hex(ap.skin), 0.6, 0.55), [90, 30, 34], 0.35))) : ink; ctx.lineWidth = fem ? 0.42 : 0.34;
    ctx.beginPath(); ctx.moveTo(mx - w, my + dn); ctx.lineTo(mx - w * 0.3, my); ctx.lineTo(mx + w * 0.3, my); ctx.lineTo(mx + w, my + (happy ? dn - 0.1 : dn)); ctx.stroke();
  }
  if (hurt) { ell(ctx, 'rgba(90,30,60,0.35)', side ? 2.0 : -1.6, 0.6, 0.9, 0.7); ctx.fillStyle = 'rgba(120,14,14,0.8)'; ctx.fillRect(side ? 3.6 : 0.1, 1.9, 0.3, 0.7); } // bruise, a bloody nose
  if (ap.mark === 4) { // glasses: thin dark frames
    ctx.strokeStyle = C('#121214'); ctx.lineWidth = 0.28;
    ctx.beginPath();
    for (const x of xs) ctx.rect(x - (side ? 0.8 : 1.05), eyeY - 0.65, side ? 1.6 : 2.1, 1.3);
    if (side) { ctx.moveTo(xs[0] - 0.8, eyeY - 0.3); ctx.lineTo(-0.6, eyeY - 0.1); } else { ctx.moveTo(xs[0] + 1.05, eyeY - 0.2); ctx.lineTo(xs[1] - 1.05, eyeY - 0.2); }
    ctx.stroke();
    ctx.fillStyle = 'rgba(200,220,240,0.18)'; for (const x of xs) ctx.fillRect(x - 0.8, eyeY - 0.5, 0.5, 0.4);
  }
}

// ───────────────────────── lying down ─────────────────────────
function drawSleeper(ctx: CanvasRenderingContext2D, ap: Appearance, cx: number, headY: number, len: number, blanket: string, t: number, seed: number) {
  const br = Math.sin(t * 1.5 + seed) * 0.5 + 0.5;
  const K = kitOf(ap), B = bodyOf(ap), o = OUTFIT[ap.outfit] || OUTFIT.inmate;
  // head on the pillow
  ctx.save(); ctx.translate(cx, headY + 0.5);
  if (TINT > 0.02) paintHead(ctx, ap, 0); else blit(ctx, headSprite(ap, 0), HB.x, HB.y);
  drawFace(ctx, ap, 0, 'closed', 0, 0, 0);
  ctx.restore();
  // blanket over the body, chest rising and falling; hard-edged folds
  const top = headY + 4.6, w = 8.6 + (B.sh - 7) * 0.6;
  const bk = ramp(blanket, 0.55, 0.85);
  ctx.fillStyle = 'rgba(8,10,16,0.2)'; ctx.beginPath(); ctx.roundRect(cx - w + 1.2, top + 1.2, w * 2, len, [2, 2, 4, 4]); ctx.fill();
  ctx.beginPath(); ctx.roundRect(cx - w, top, w * 2, len, [2, 2, 4, 4]); ctx.strokeStyle = OUT; ctx.lineWidth = 0.9; ctx.stroke(); ctx.fillStyle = C(bk.base); ctx.fill();
  ctx.save(); ctx.clip();
  fill(ctx, C(bk.light), [cx - w, top + 3, cx - 1, top + 3, cx - 2, top + 9 + br, cx - w, top + 10 + br]);
  fill(ctx, C(bk.shadow), [cx + 2, top + 2, cx + w, top + 2, cx + w, top + len, cx + 3, top + len, cx + 4, top + len * 0.55]);
  fill(ctx, C(bk.shadow), [cx - 4.6, top + len - 7, cx - 0.6, top + len - 9, cx - 0.8, top + len, cx - 4.4, top + len]);
  crease(ctx, bk.deep, bk.light, [cx - w + 2, top + 12, cx - 3, top + 16, cx - 4, top + 22]);
  crease(ctx, bk.deep, bk.light, [cx + 1, top + 14, cx + 3, top + len * 0.6, cx + 1, top + len - 4]);
  ctx.restore();
  ctx.fillStyle = C('#d6d1c4'); ctx.fillRect(cx - w, top, w * 2, 2.8);
  ctx.fillStyle = C('rgba(0,0,0,0.2)'); ctx.fillRect(cx - w, top + 2.4, w * 2, 0.5);
  // one arm resting over the covers
  const sa: Pt = [cx + w - 2.5, top + 1.6], ha: Pt = [cx + 1.8, top + 12 + br * 0.6];
  const S = K.skin, Cl = K.cloth, m = lerpP(sa, ha, 0.5);
  if (o.sleeve === 'long') limb(ctx, sa, ha, B.arm * 0.9, B.fore * 0.8, C(Cl.base), C(Cl.shadow), null, -1, true);
  else { limb(ctx, m, ha, B.fore, B.fore * 0.8, C(S.base), C(S.shadow), null, -1, true); limb(ctx, sa, m, B.arm * 0.9, B.arm * 0.85, C(Cl.base), C(Cl.shadow), null, -1, true); }
  if (ap.accent && ap.outfit === 'inmate') { ctx.lineCap = 'butt'; segL(ctx, B.arm * 1.9, C(K.band!.base), lerpP(sa, ha, 0.12), lerpP(sa, ha, 0.3)); ctx.lineCap = 'round'; }
  const dx = ha[0] - sa[0], dy = ha[1] - sa[1], dl = Math.hypot(dx, dy) || 1;
  hand(ctx, ha, [dx / dl, dy / dl], B.fore * 2, 0.9, S, false, -1);
}

function drawInBed(ctx: CanvasRenderingContext2D, p: Person, b: NonNullable<Anim['bed']>, t: number) {
  const X = b.x * TILE, Y0 = b.y * TILE;
  ctx.save();
  if (b.w > b.h) { // infirmary bed: pillow on the left
    ctx.translate(X + 13, Y0 + 3); ctx.rotate(-PI / 2);
    drawSleeper(ctx, p.ap, 0, 0, 38, '#9fc4d6', t, p.id);
  } else if (b.h >= 2 && b.upper) {
    drawSleeper(ctx, p.ap, X + 16, Y0 - 29.5, b.h * TILE - 20, '#5c6f86', t, p.id);
  } else {
    // lower bunk: the upper frame hides the head; show the covered body below it
    const single = (b as { single?: boolean }).single;
    const hidden = b.h >= 2 && !single ? Y0 + 27.5 : -1e9;
    ctx.beginPath(); ctx.rect(X, hidden, b.w * TILE, 80); ctx.clip();
    drawSleeper(ctx, p.ap, X + 16, Y0 + 0.5, b.h * TILE - 18, '#5c6f86', t, p.id);
  }
  ctx.restore();
  if (p.anim) { p.anim.hx = X + (b.w > b.h ? 13 : 16); p.anim.hy = b.w > b.h ? Y0 + 3 : b.upper ? Y0 - 29 : (b as { single?: boolean }).single ? Y0 + 1 : Y0 + 22; }
}

function drawFloored(ctx: CanvasRenderingContext2D, p: Person, a: Anim, x: number, y: number, t: number, ang: number, flat: number) {
  // shadow stretches as the body hits the floor
  ctx.fillStyle = 'rgba(8,10,16,0.32)';
  ctx.beginPath(); ctx.ellipse(Math.sin(ang) * 19 + 1, 1, 12 + flat * 12, 4.5 + flat, 0, 0, 7); ctx.fill();
  const P = basePose(0, t, p.id, BUILD_W[p.ap.build] ?? 1, 0, 0, 0);
  const tw = 16 * (BUILD_W[p.ap.build] ?? 1);
  P.hands = [v3(0, -6 - flat * 6, tw / 2 + 3 * flat), v3(1, -8 - flat * 2, -tw / 2 - 2 * flat)];
  P.feet = [v3(0, -1.5, 3.8), v3(0, -1.5, -3.2)];
  P.fist = [0.85, 0.85];
  P.eyes = 'x'; P.noShadow = true; P.mouth = 0.4; P.expr = 3;
  if (p.dead) { P.eyes = 'closed'; P.mouth = 0.2; }
  ctx.save();
  ctx.translate(x, y); ctx.rotate(ang); ctx.scale(1, 1 - flat * 0.12);
  drawRig(ctx, p.ap, 0, 0, P);
  ctx.restore();
  const hx = x + Math.sin(ang) * 34, hy = y - Math.cos(ang) * 34;
  a.hx = hx; a.hy = hy;
  if (flat > 0.95 && p.ko > 0 && !p.dead) { // dizzy stars (not for the dead)
    for (let i = 0; i < 3; i++) {
      const w = t * 4 + i * 2.1;
      const sx = hx + Math.cos(w) * 8, sy = hy - 6 + Math.sin(w) * 3;
      ctx.fillStyle = Math.sin(w) > 0 ? '#e8cf68' : '#b59a3a';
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
  const tilt = 0.08 + up * 0.17, len = -SH0 - 1.4;
  const P = basePose(3, t, p.id, BUILD_W[p.ap.build] ?? 1, 0, 0, 0);
  const reach = len * Math.sin(tilt) + 1.0; // shoulder height above the floor = straight-arm length
  P.hands = [v3(reach, -15.5, 2.2), v3(reach - 0.4, -15.5, -2.2)];
  P.feet = [v3(0.8, -1.5, 1.6), v3(0.8, -1.5, -1.6)];
  P.noShadow = true; P.breath = 0; P.eyes = up < 0.3 ? 'squint' : 'open'; P.expr = up < 0.3 ? 1 : 0; P.mouth = up < 0.2 ? 0.3 : 0;
  ctx.fillStyle = 'rgba(8,10,16,0.28)'; ctx.beginPath(); ctx.ellipse(x + s * 3 + 1, y + 1, 23, 3.8, 0, 0, 7); ctx.fill();
  ctx.save(); ctx.translate(x - s * 17, y); if (left) ctx.scale(-1, 1);
  ctx.rotate(PI / 2 - tilt);
  drawRig(ctx, p.ap, 0, 0, P);
  ctx.restore();
  a.hx = x + s * 18; a.hy = y - 9 - up * 5;
}

/** A faint warm ring at the player's feet so you can find yourself in a crowd. */
function playerRing(ctx: CanvasRenderingContext2D, x: number, y: number, t: number) {
  const k = 0.5 + 0.5 * Math.sin(t * 2.4);
  ctx.strokeStyle = `rgba(236,196,104,${0.38 + k * 0.17})`; ctx.lineWidth = 1.1;
  ctx.beginPath(); ctx.ellipse(x + 0.5, y + 0.6, 10.5, 4.2, 0, 0, PI * 2); ctx.stroke();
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
    if (p === g.player) playerRing(ctx, p.x + a.ox, p.y + a.oy, t);
    if (a.act === 'pushup') { drawPushup(ctx, p, a, p.x + a.ox, p.y + a.oy, t); return; }
    const P = buildPose(p, a, g, t);
    let lx = 0, ly = 0;
    if (a.punchT > 0.07 && a.punchT < 0.3) { const s = a.punchT < 0.19 ? 1 : 1 - (a.punchT - 0.19) / 0.11; lx = Math.cos(p.dir) * 3.5 * s; ly = Math.sin(p.dir) * 2.5 * s; }
    if (a.act === 'sit' && !isCuffed(p, g)) ly += a.face === 0 ? 7 : -9; // tuck seated diners against the table
    const x = p.x + a.ox + lx, y = p.y + a.oy + ly;
    const h = drawRig(ctx, p.ap, x, y, P);
    a.hx = h[0]; a.hy = h[1];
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
    if (ap.outfit === 'riot') riotGear(P);
    drawRig(ctx, ap, x, y, P);
  } finally { TINT = 0; }
}

// ───────────────────────── portraits ─────────────────────────
export { drawPortrait, drawCrewMark } from './portrait';
