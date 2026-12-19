// Greywater — playable yard basketball on the east half of the court.
//
// Modes: pickup (2-on-2 to 11, ones and twos), H-O-R-S-E (you vs one), 21 (cutthroat, three of you, make-it-take-it,
// twos and threes) and a solo shoot-around at the hoop. Your jump shot is a hold-and-release timing meter: Fitness
// widens the sweet spot, a deep shot, low energy, a hand in your face or a guard watching shrink it (and make the
// needle shake). The Dock Boys run a book on every game: stake cash, cigarettes or contraband, get offered a
// "run it up" double when you're losing (the hustle), and settle up — or welsh — at the end.
//
// The ambient pickup game (ambient.ts) yields while you play: the men on court become your teammates and
// opponents (Hoops.owns() keeps the NPC AI and ambient poses off them) and go back to it when you're done.
// Hooks (game.ts): hoops.update(dt), hoops.control(dt, input), hoops.interact(best), hoops.hoopPrompt(), hoops.owns(p).
// For a player-owned crew with the court racket: hoops.betVolume / hoops.onBet(fn) (fires with the cash value staked).
import type { Game } from './game';
import type { Person } from './person';
import type { Input } from '../core/input';
import { TILE } from '../world/map';
import { clamp, dist } from '../core/util';
import { ITEMS } from '../data/items';
import { COURT, CROWD, BOOK } from '../data/dialogue_yard';
import { openCourt, openRunItUp, openSettle } from '../ui/hoopsui';
import { pads } from '../core/gamepad';

export type Mode = 'pickup' | 'horse' | '21' | 'shoot';
/** ground point under the east rim, and the rim's height above it (pixels) */
export const RIM = { x: 75 * TILE + 15, y: 51 * TILE, h: 54 };
export const COURT_RECT = { x0: 68 * TILE, x1: 75 * TILE - 2, y0: 47 * TILE - 4, y1: 55 * TILE - 4 };
/** radius of the three-point arc painted on the court (render/props.ts 'court' deco) */
export const DEEP = 141;
const SPOTS: [number, number][] = [[73, 49], [73, 52], [72, 50], [74, 48], [74, 53], [72, 51], [71, 50], [69, 49], [69, 52], [68, 50], [70, 47], [70, 54], [72, 47], [72, 54]];
const FILL = 0.9; // seconds for the meter to reach the top
const SWEET = 0.8; // where the sweet spot sits on the meter
const NEED: Record<Mode, number> = { pickup: 3, horse: 1, '21': 2, shoot: 0 };
const TARGET: Record<Mode, number> = { pickup: 11, horse: 5, '21': 21, shoot: 0 };

export interface Hooper { p: Person; me: boolean; team: number; pts: number; letters: number; skill: number; tx: number; ty: number; man?: Hooper }
export interface Bet { kind: 'cash' | 'packs' | 'item'; amt: number; item?: string; theirItem?: string; mult: number; offered: boolean; pre: [number, number]; post: [number, number]; book: string }
type Phase = 'set' | 'aim' | 'npcMove' | 'npcWind' | 'pass' | 'flight' | 'after' | 'over';
export type Outcome = 'swish' | 'make' | 'rimin' | 'rimout' | 'brick' | 'airball';
export interface Ball {
  on: boolean; x: number; y: number; h: number; vx: number; vy: number; vh: number;
  arc: { sx: number; sy: number; sh: number; ex: number; ey: number; eh: number; apex: number; t: number; dur: number } | null;
  outcome: Outcome | null; spin: number; net: number; fade: number;
}
export interface Popup { text: string; c: string; t: number; x: number; y: number }

let mouseHeld = false;
let mouseBound = false;
function bindMouse() {
  if (mouseBound || typeof window === 'undefined') return;
  mouseBound = true;
  window.addEventListener('mousedown', (e) => { if (e.button === 0 && (e.target as HTMLElement)?.tagName === 'CANVAS') mouseHeld = true; });
  window.addEventListener('mouseup', (e) => { if (e.button === 0) mouseHeld = false; });
  window.addEventListener('blur', () => { mouseHeld = false; });
}

export class Hoops {
  active = false;
  mode: Mode = 'pickup';
  players: Hooper[] = [];
  watchers: Person[] = [];
  phase: Phase = 'set';
  phaseT = 0;
  handler: Hooper | null = null;
  shooter: Hooper | null = null;
  ball: Ball = { on: false, x: 0, y: 0, h: 0, vx: 0, vy: 0, vh: 0, arc: null, outcome: null, spin: 0, net: 0, fade: 0 };
  /** meter: null when not charging */
  charge: number | null = null;
  meter = { c: SWEET, w: 0.08, shake: 0, shown: 0, deep: false, contested: false, watched: false, result: '' as string, resultT: 0, release: 0 };
  shotClock = 0;
  horse: { spot: { x: number; y: number } | null; setter: Hooper | null; matching: Hooper | null } = { spot: null, setter: null, matching: null };
  contest = { pressed: false, good: false };
  bet: Bet | null = null;
  popups: Popup[] = [];
  banner = { text: '', sub: '', t: 0 };
  streak = 0;
  outside = 0;
  practice = { shots: 0, makes: 0, best: 0 };
  /** persistent */
  s = { volume: 0, games: 0, wins: 0, welshUntil: 0, lastDay: 0, gamesToday: 0, swishes: 0 };
  private hooks: ((cash: number, info: { mode: Mode; won: boolean }) => void)[] = [];
  private passTo: Hooper | null = null;
  private passFrom: { x: number; y: number } | null = null;
  private stats = { mine: 0, makes: 0 };
  private nextAfter: (() => void) | null = null;
  private overThen: (() => void) | null = null;

  constructor(public g: Game) { bindMouse(); }

  // ───────────────────────── crew hook ─────────────────────────
  get betVolume() { return this.s.volume; }
  /** register a listener for every bet placed on the court (cash value of the stake). */
  onBet(fn: (cash: number, info: { mode: Mode; won: boolean }) => void) { this.hooks.push(fn); }

  // ───────────────────────── queries ─────────────────────────
  owns(p: Person) { return this.active && p !== this.g.player && (this.players.some((h) => h.p === p) || this.watchers.includes(p)); }
  me() { return this.players.find((h) => h.me)!; }
  onCourt(x = this.g.player.x, y = this.g.player.y, m = 0) { const r = COURT_RECT; return x > r.x0 - 40 - m && x < r.x1 + 24 + m && y > r.y0 - 16 - m && y < r.y1 + 12 + m; }
  private open() {
    const g = this.g;
    return g.period.id === 'yard' && !g.uw.yardClosed && !(g.uw.brawl && !g.uw.brawl.over) && !g.scene.active && g.time % 1440 < 1005;
  }
  private cash(b: Bet) { return b.kind === 'cash' ? b.amt : b.kind === 'packs' ? b.amt * this.g.uw.eco.cigPrice() : ITEMS[b.item!]?.value || 10; }
  welsher() { return this.s.welshUntil >= this.g.day; }
  deepAt(x: number, y: number) { return dist(x, y, RIM.x, RIM.y) > DEEP; }
  private nm(p: Person) { return p === this.g.player ? 'You' : p.nick || p.name.split(' ')[0]; }
  pool(): Person[] {
    const g = this.g;
    const r = COURT_RECT;
    const free = (p: Person) => p.kind === 'inmate' && !p.hidden && g.uw.available(p) && !p.key?.match(/^(moss|wrench|sol|viktor|clerk|jonah)$/) && !g.scene.owns(p) && !(g.uw.approach?.pid === p.id);
    const onC = g.people.filter((p) => free(p) && p.x > r.x0 - 70 && p.x < r.x1 + 30 && p.y > r.y0 - 40 && p.y < r.y1 + 30);
    const near = g.people.filter((p) => free(p) && !onC.includes(p) && dist(p.x, p.y, 69 * TILE, 50 * TILE) < 11 * TILE);
    near.sort((a, b) => dist(a.x, a.y, 69 * TILE, 50 * TILE) - dist(b.x, b.y, 69 * TILE, 50 * TILE));
    return onC.concat(near);
  }

  // ───────────────────────── prompts (game.ts hooks) ─────────────────────────
  /** computeInteract: on the court in yard time, the court beats chatting to a generic hooper. */
  interact(best: Person | null): { label: string; fn: () => void } | null {
    const g = this.g;
    const pl = g.player;
    if (this.active || !this.open() || pl.x < 60 * TILE || pl.x > 76 * TILE || pl.y < 46 * TILE || pl.y > 55.5 * TILE) return null;
    // standing on the court itself, the game wins E over whoever's beside you (Gaff hangs about the baseline) unless the objective wants him
    const r = COURT_RECT, onCourt = pl.x > r.x0 && pl.x < r.x1 && pl.y > r.y0 && pl.y < r.y1;
    if (best && !(onCourt && best.kind === 'inmate' && best !== g.guide.target?.who) && (best.key || best.kind !== 'inmate' || dist(best.x, best.y, g.player.x, g.player.y) < 22 && !this.pool().includes(best))) return null;
    if (this.pool().length < 1) return null;
    return { label: 'Get in the game (pickup · H-O-R-S-E · 21)', fn: () => openCourt(g) };
  }
  /** the hoop object itself */
  hoopPrompt(): { label: string; fn: () => void } | null {
    const g = this.g;
    if (this.active) return null;
    if (this.open() && this.pool().length >= 1) return { label: 'Get in the game (pickup · H-O-R-S-E · 21)', fn: () => openCourt(g) };
    if (g.period.id !== 'yard') return { label: 'Basketball hoop', fn: () => g.notify('The yard\'s closed. The ball\'s locked in the shed with everything else fun.') };
    return { label: 'Shoot around (practice)', fn: () => this.start('shoot', null, []) };
  }

  // ───────────────────────── start / stop ─────────────────────────
  start(mode: Mode, bet: Bet | null, picks: Person[]) {
    const g = this.g, pl = g.player;
    this.mode = mode; this.active = true; this.bet = bet; this.popups = []; this.streak = 0; this.outside = 0;
    this.stats = { mine: 0, makes: 0 };
    const mk = (p: Person, me: boolean, team: number): Hooper => ({ p, me, team, pts: 0, letters: 0, skill: me ? 0 : this.skill(p), tx: p.x, ty: p.y });
    this.players = [mk(pl, true, 0)];
    const others = picks.slice(0, NEED[mode]);
    if (mode === 'pickup') { this.players.push(mk(others[0], false, 0), mk(others[1], false, 1), mk(others[2], false, 1)); this.players[0].man = this.players[2]; this.players[1].man = this.players[3]; this.players[2].man = this.players[0]; this.players[3].man = this.players[1]; }
    else others.forEach((p, i) => this.players.push(mk(p, false, i + 1)));
    // everyone else on the court steps off and watches
    const r = COURT_RECT;
    this.watchers = mode === 'shoot' ? [] : g.people.filter((p) => p.kind === 'inmate' && !p.hidden && !this.players.some((h) => h.p === p) && g.uw.available(p) && p.x > r.x0 - 10 && p.x < r.x1 + 10 && p.y > r.y0 - 10 && p.y < r.y1 + 10);
    this.watchers.forEach((p, i) => { p.x = (64 + (i % 2) * 0.5) * TILE + 8; p.y = (47 + i * 2) * TILE + 16; p.path = []; p.act = 'crossed'; p.dir = 0; });
    for (const h of this.players) if (!h.me) { h.p.path = []; h.p.hostile = false; h.p.act = undefined; }
    // the stake only counts (book volume, your crew's cut) once the game is decided: see finish(). A game that's
    // called off hands the money back and never touches the book.
    this.horse = { spot: null, setter: null, matching: null };
    this.s.lastDay !== g.day && (this.s.gamesToday = 0, this.s.lastDay = g.day);
    if (mode === 'shoot') { this.practice = { shots: 0, makes: 0, best: 0 }; this.give(this.me()); this.say('Shoot-around', 'Walk off the court to stop'); }
    else {
      const opp = this.players.find((h) => !h.me && h.team !== 0)!;
      this.bark(opp.p, g.pick(COURT.checkBall));
      this.say({ pickup: 'Pickup · 2 on 2 · to 11', horse: 'H-O-R-S-E', '21': '21 · cutthroat · make it, take it' }[mode as 'pickup'], mode === 'pickup' ? 'Inside = 1 · beyond the line = 2' : mode === '21' ? 'Inside = 2 · beyond the line = 3 · first to 21' : 'Make it and he has to match it. Miss a match, take a letter.');
      if (mode === 'horse') { this.horse.setter = this.me(); this.give(this.me()); }
      else this.give(g.rng.chance(0.5) ? this.me() : opp);
    }
    g.guide.tip('hoops', `Hold ${'Space'} / left mouse / Square to rise and release in the green. Fitness widens the window; low energy and a guard watching make it shake. Walk off the court to quit.`);
  }

  private skill(p: Person) {
    const g = this.g;
    let s = 0.38 + g.peck.npcRep(p) / 260;
    if (p.key === 'gaff') s += 0.18;
    if (g.uw.fidOf(p) === 'pier') s += 0.06;
    if (g.uw.fishP.includes(p)) s -= 0.1;
    return clamp(s, 0.25, 0.8);
  }

  stop() {
    const g = this.g;
    for (const h of this.players) if (!h.me) { h.p.act = undefined; (h.p as any).hb = false; (h.p as any).shotK = 0; h.p.path = []; h.p.repath = 0; }
    for (const p of this.watchers) { p.act = undefined; p.path = []; }
    g.player.act = undefined; (g.player as any).hb = false;
    this.active = false; this.players = []; this.watchers = []; this.charge = null; this.ball.on = false; this.handler = null; this.shooter = null;
  }

  /** the game can't go on (yard closes, a fight, a scene): no result, the book refunds */
  private abort(why: string) {
    if (!this.active) return;
    if (this.mode !== 'shoot') this.g.notify(`Game's off — ${why}. The book hands back the stakes.`, 'warn');
    this.stop();
  }

  // ───────────────────────── per-frame ─────────────────────────
  /** a modal was waiting on an answer and got closed with Esc: take the default */
  offerPending = false;
  pendingSettle: (() => void) | null = null;

  update(dt: number) {
    if (this.pendingSettle && !this.g.inMenu) { const f = this.pendingSettle; this.pendingSettle = null; f(); }
    if (!this.active) return;
    const g = this.g;
    if (this.offerPending) { this.runItUp(1); return; }
    if (!this.open() || g.player.ko > 0 || g.player.sleeping) return this.abort(g.uw.yardClosed ? 'the screws closed the yard' : g.period.id !== 'yard' ? 'yard time\'s over' : 'trouble in the yard');
    if (this.players.some((h) => !h.me && (h.p.hostile || h.p.ko > 0 || h.p.hidden || g.uw.solitary.has(h.p.id)))) return this.abort('somebody\'s not playing anymore');
    if (g.people.some((p) => p.hostile && dist(p.x, p.y, g.player.x, g.player.y) < 160)) return this.abort('somebody wants a different kind of game');
    this.phaseT += dt;
    this.meter.resultT = Math.max(0, this.meter.resultT - dt);
    this.banner.t = Math.max(0, this.banner.t - dt);
    for (const pu of this.popups) pu.t += dt;
    this.popups = this.popups.filter((p) => p.t < 1.6);
    this.ballTick(dt);
    this.npcTick(dt);
    switch (this.phase) {
      case 'aim':
        if (this.mode !== 'shoot' && this.mode !== 'horse' && this.charge === null) {
          this.shotClock -= dt;
          if (this.shotClock <= 0) { this.pop('SHOT CLOCK', '#e0a43a', g.player); this.bark(this.players.find((h) => !h.me && h.team !== 0)!.p, g.pick(COURT.shotClock)); this.turnover(); }
        }
        break;
      case 'npcMove': {
        const h = this.handler!;
        if (this.phaseT > 1.3 || dist(h.p.x, h.p.y, h.tx, h.ty) < 6) {
          // a teammate with the ball may give it up to you
          if (this.mode === 'pickup' && h.team === 0 && (this.callFor || this.g.rng.chance(0.3))) { this.callFor = false; this.startPass(h, this.me()); break; }
          this.phase = 'npcWind'; this.phaseT = 0; this.contest = { pressed: false, good: false };
          h.p.act = 'jumper'; (h.p as any).shotK = 0;
        }
        break;
      }
      case 'npcWind': {
        const h = this.handler!;
        (h.p as any).shotK = clamp(this.phaseT / 0.7 * 0.55, 0, 0.55);
        if (this.phaseT >= 0.7) this.npcShoot(h);
        break;
      }
      case 'pass':
        if (this.phaseT >= 0.35) { const to = this.passTo!; this.passTo = null; this.give(to); }
        break;
      case 'after':
        if (this.phaseT >= 1.05 && this.nextAfter) { const f = this.nextAfter; this.nextAfter = null; f(); }
        break;
      case 'over':
        if (this.phaseT >= 1.3 && this.overThen) { const f = this.overThen; this.overThen = null; f(); return; }
        break;
    }
    // poses
    for (const h of this.players) {
      if (h.me) continue;
      if (h === this.handler && (this.phase === 'npcMove' || this.phase === 'set')) { h.p.act = 'dribble'; (h.p as any).hb = true; }
      else if (h === this.shooter && (this.phase === 'npcWind' || this.phase === 'flight') && !h.me) { h.p.act = 'jumper'; (h.p as any).hb = this.phase === 'npcWind'; }
      else if (this.mode !== 'horse' && this.handler && h.team !== this.handler.team && this.phase !== 'after') { h.p.act = 'defend'; (h.p as any).hb = false; }
      else { h.p.act = undefined; (h.p as any).hb = false; }
      if (this.phase === 'flight' && h !== this.shooter) h.p.dir = Math.atan2(this.ball.y - this.ball.h - h.p.y, this.ball.x - h.p.x);
    }
    const pl = g.player;
    if (this.charge === null) {
      if (this.handler?.me && (this.phase === 'aim')) { pl.act = 'dribble'; (pl as any).hb = true; }
      else if (this.handler && !this.handler.me && this.handler.team !== 0 && this.mode !== 'horse' && this.mode !== 'shoot') { pl.act = 'defend'; (pl as any).hb = false; }
      else if (this.phase !== 'flight' || this.shooter?.me !== true) { pl.act = undefined; (pl as any).hb = false; }
    }
  }
  callFor = false;

  /** Player input while on court. Returns true when it consumed the frame (no punching, no talking). */
  control(dt: number, input: Input): boolean {
    if (!this.active || this.phase === 'over') return false;
    const g = this.g, pl = g.player;
    const held = input.down(' ') || mouseHeld;
    const me = this.me();
    // movement (not while rising for a shot)
    let mx = 0, my = 0;
    if (input.down('w', 'arrowup')) my -= 1;
    if (input.down('s', 'arrowdown')) my += 1;
    if (input.down('a', 'arrowleft')) mx -= 1;
    if (input.down('d', 'arrowright')) mx += 1;
    if (input.move.x || input.move.y) { mx = input.move.x; my = input.move.y; }
    const len = Math.hypot(mx, my);
    const locked = this.charge !== null || (this.mode === 'horse' && this.horse.matching?.me && this.phase === 'aim');
    pl.moving = len > 0 && !locked;
    if (len && !locked) {
      mx /= Math.max(1, len); my /= Math.max(1, len);
      const spd = pl.speed * (input.down('shift') ? 1.35 : 1) * (1 + g.stats.fit / 250) * (g.needs.energy < 15 ? 0.8 : 1);
      g.moveBy(pl, mx * spd * dt, my * spd * dt);
      pl.dir = Math.atan2(my, mx);
      pl.walk += dt * 10;
    } else if (!len) pl.walk = 0;
    // walking off the court ends the game (forfeit if there's a game on)
    if (!this.onCourt(pl.x, pl.y, 8)) {
      this.outside += dt;
      if (this.outside > 0.9) { this.walkOff(); return false; }
    } else this.outside = 0;
    // face the rim when you have the ball and aren't moving
    if (this.handler === me && !len) pl.dir = Math.atan2(RIM.y - pl.y, RIM.x - pl.x);
    // call for the ball / pass
    if (input.hit('e')) {
      if (this.handler === me && this.mode === 'pickup' && this.phase === 'aim' && this.charge === null) this.startPass(me, this.players[1]);
      else if (this.handler && this.handler.team === 0 && !this.handler.me && this.mode === 'pickup') { this.callFor = true; this.bark(pl, g.pick(COURT.callForBall)); }
    }
    // shooting
    if (this.phase === 'aim' && this.handler === me) {
      const canRise = !(this.mode === 'horse' && this.horse.matching?.me && this.horse.spot && dist(pl.x, pl.y, this.horse.spot.x, this.horse.spot.y) > 16);
      if (held && this.charge === null && canRise) this.beginCharge();
      if (this.charge !== null) {
        this.charge += dt / FILL;
        const m = this.meter;
        const jitter = m.shake ? (Math.sin(g.time * 37) * 0.6 + Math.sin(g.time * 91) * 0.4) * m.shake : 0;
        m.shown = clamp(this.charge + jitter, 0, 1.3);
        (pl as any).shotK = clamp(this.charge * 0.6, 0, 0.55);
        if (!held || this.charge >= 1.25) this.release();
      }
    } else if (this.charge !== null) this.charge = null;
    // defence: rise to contest an NPC shot
    if (this.phase === 'npcWind' && input.hit(' ') || (this.phase === 'npcWind' && mouseHeld && !this.contest.pressed)) {
      const sh = this.handler!;
      if (!this.contest.pressed && sh.team !== 0 && dist(pl.x, pl.y, sh.p.x, sh.p.y) < 54) {
        this.contest.pressed = true;
        this.contest.good = this.phaseT > 0.25 && this.phaseT < 0.66;
        pl.act = 'jumper'; (pl as any).shotK = 0.3; (pl as any).hb = false;
      }
    }
    return true;
  }

  private walkOff() {
    const g = this.g;
    if (this.mode === 'shoot') { if (this.practice.shots) g.notify(`Shoot-around: ${this.practice.makes}/${this.practice.shots}${this.practice.best > 2 ? `, best streak ${this.practice.best}` : ''}.`, 'info'); this.stop(); return; }
    // walking off mid-game is a forfeit
    const opp = this.players.find((h) => !h.me && h.team !== 0)!;
    this.bark(opp.p, g.pick(['Where you going? Game ain\'t over!', 'Forfeit! He quit!', 'Scared money, fish.']));
    this.finish(false, true);
  }

  // ───────────────────────── possession flow ─────────────────────────
  private give(h: Hooper) {
    const g = this.g;
    this.handler = h; this.shooter = null; this.phaseT = 0; this.callFor = false;
    this.ball.on = false;
    for (const o of this.players) (o.p as any).hb = o === h;
    if (h.me) {
      this.phase = 'aim'; this.shotClock = 8;
      if (this.mode === 'horse' && this.horse.matching?.me && this.horse.spot) { g.player.x = this.horse.spot.x; g.player.y = this.horse.spot.y; }
    } else {
      this.phase = 'npcMove';
      let spot: { x: number; y: number };
      if (this.mode === 'horse' && this.horse.matching === h && this.horse.spot) spot = this.horse.spot;
      else { const [x, y] = g.pick(SPOTS); spot = { x: x * TILE + 16, y: y * TILE + 16 + g.rng.range(-6, 6) }; }
      h.tx = spot.x; h.ty = spot.y;
    }
  }
  private startPass(from: Hooper, to: Hooper) {
    this.phase = 'pass'; this.phaseT = 0; this.passTo = to; this.passFrom = { x: from.p.x, y: from.p.y };
    (from.p as any).hb = false; this.handler = null;
    this.bark(from.p, this.g.pick(COURT.pass));
  }
  /** for rendering: ball position during a pass */
  passPos(): { x: number; y: number; h: number } | null {
    if (this.phase !== 'pass' || !this.passTo || !this.passFrom) return null;
    const k = clamp(this.phaseT / 0.35, 0, 1), t = this.passTo.p;
    return { x: this.passFrom.x + (t.x - this.passFrom.x) * k, y: this.passFrom.y + (t.y - this.passFrom.y) * k, h: 18 + Math.sin(k * Math.PI) * 6 };
  }
  private turnover() {
    const other = this.players.find((h) => h.team !== this.handler!.team)!;
    this.give(other.me ? other : this.players.find((h) => h.team === other.team && !h.me) || other);
  }

  private beginCharge() {
    const g = this.g, pl = g.player, m = this.meter;
    this.charge = 0;
    m.deep = this.deepAt(pl.x, pl.y);
    m.watched = g.people.some((p) => p.kind === 'guard' && !p.hidden && dist(p.x, p.y, pl.x, pl.y) < 9 * TILE && g.los(p.x, p.y - 12, pl.x, pl.y - 12));
    m.contested = this.mode !== 'horse' && this.mode !== 'shoot' && this.players.some((h) => !h.me && h.team !== 0 && dist(h.p.x, h.p.y, pl.x, pl.y) < 30);
    let w = clamp(0.045 + g.stats.fit * 0.0011, 0.05, 0.13);
    if (m.deep) w *= 0.75;
    if (g.needs.energy < 25) w *= 0.78;
    if (m.watched) w *= 0.85;
    if (m.contested) w *= 0.78;
    m.w = w; m.c = SWEET;
    m.shake = (g.needs.energy < 25 ? 0.035 : 0) + (m.watched ? 0.02 : 0) + (g.needs.mood < 20 ? 0.015 : 0);
    m.shown = 0;
    pl.act = 'jumper'; (pl as any).hb = true; (pl as any).shotK = 0;
  }
  private release() {
    const g = this.g, m = this.meter, v = m.shown;
    this.charge = null;
    m.release = v;
    const q = Math.abs(v - m.c) / m.w;
    let o: Outcome;
    if (q <= 0.35) o = 'swish';
    else if (q <= 1) o = g.rng.chance(0.5) ? 'make' : 'rimin';
    else if (q <= 1.9) o = g.rng.chance(0.28) ? 'rimin' : 'rimout';
    else o = v < m.c - m.w * 2.6 ? 'airball' : 'brick';
    m.result = q <= 0.35 ? 'PERFECT' : q <= 1 ? 'GOOD' : v < m.c ? 'EARLY' : 'LATE';
    m.resultT = 1.1;
    this.shoot(this.me(), o);
  }
  private npcShoot(h: Hooper) {
    const g = this.g, deep = this.deepAt(h.p.x, h.p.y);
    let p = (deep ? 0.36 : 0.52) * (0.65 + h.skill * 0.7);
    if (this.mode === 'horse' && this.horse.matching === h) p -= 0.05;
    const pl = g.player;
    if (this.contest.pressed) { p *= this.contest.good ? 0.55 : 0.85; if (this.contest.good) { this.pop('CONTESTED', '#8fc3e6', pl); this.bark(pl, g.pick(COURT.contested)); } }
    else if (h.team !== 0 && this.mode !== 'horse') {
      // an NPC defender (your teammate in pickup) also gets a hand up sometimes
      const d = this.players.find((o) => !o.me && o.team !== h.team && dist(o.p.x, o.p.y, h.p.x, h.p.y) < 40);
      if (d) p *= 0.85;
    }
    const make = g.rng.chance(p);
    const o: Outcome = make ? (g.rng.chance(0.45) ? 'swish' : g.rng.chance(0.5) ? 'make' : 'rimin') : (g.rng.chance(0.65) ? 'rimout' : g.rng.chance(0.8) ? 'brick' : 'airball');
    this.shoot(h, o);
  }

  /** put the ball in the air on its way to the rim */
  private shoot(h: Hooper, o: Outcome) {
    const p = h.p, b = this.ball;
    this.shooter = h; this.handler = h; this.phase = 'flight'; this.phaseT = 0;
    (p as any).hb = false; (p as any).shotK = 0.75;
    const d = dist(p.x, p.y, RIM.x, RIM.y);
    const ex = o === 'airball' ? p.x + (RIM.x - p.x) * 0.82 : RIM.x + (o === 'brick' ? 4 : 0), ey = o === 'airball' ? p.y + (RIM.y - p.y) * 0.82 : RIM.y;
    b.on = true; b.outcome = o; b.net = 0; b.fade = 0; b.spin = 0;
    b.x = p.x; b.y = p.y + 1; b.h = 36;
    b.arc = { sx: p.x, sy: p.y + 1, sh: 36, ex, ey, eh: o === 'airball' ? 0 : o === 'brick' ? RIM.h + 4 : RIM.h + 2, apex: 34 + d * 0.22, t: 0, dur: 0.62 + d / 520 };
    if (h.me) { this.stats.mine++; if (this.bet && this.bet.mult > 1) this.bet.post[0]++; else if (this.bet) this.bet.pre[0]++; }
  }

  private ballTick(dt: number) {
    const b = this.ball;
    if (!b.on) return;
    b.spin += dt * 9;
    b.net = Math.max(0, b.net - dt * 2.2);
    if (b.arc) {
      const a = b.arc;
      a.t += dt / a.dur;
      const t = Math.min(1, a.t);
      b.x = a.sx + (a.ex - a.sx) * t; b.y = a.sy + (a.ey - a.sy) * t;
      b.h = a.sh + (a.eh - a.sh) * t + a.apex * 4 * t * (1 - t);
      if (a.t >= 1) { b.arc = null; this.atRim(); }
      return;
    }
    // free ball physics: gravity, floor bounces, friction
    b.vh -= 520 * dt;
    b.x += b.vx * dt; b.y += b.vy * dt; b.h += b.vh * dt;
    if (b.h <= 0) { b.h = 0; if (Math.abs(b.vh) > 40) b.vh = -b.vh * 0.55; else b.vh = 0; b.vx *= 0.8; b.vy *= 0.8; }
    if (b.outcome && ['swish', 'make', 'rimin'].includes(b.outcome) && b.h < RIM.h - 8 && b.h > RIM.h - 30) b.net = 1;
    if (this.phase === 'after' || this.phase === 'aim' || this.phase === 'npcMove') b.fade += dt;
    if (b.fade > 1.4) b.on = false;
  }

  /** the ball arrives: decide what the rim does, then score */
  private atRim() {
    const g = this.g, b = this.ball, o = b.outcome!, sh = this.shooter!;
    const away = Math.atan2(sh.p.y - RIM.y, sh.p.x - RIM.x) + g.rng.range(-0.9, 0.9);
    switch (o) {
      case 'swish': b.vx = 0; b.vy = 0; b.vh = -40; b.net = 1; break;
      case 'make': b.vx = g.rng.range(-8, 8); b.vy = 0; b.vh = -30; b.net = 1; break;
      case 'rimin': b.vx = g.rng.range(-14, 14); b.vy = g.rng.range(-6, 6); b.vh = 70; setTimeout(() => { if (this.ball.outcome === 'rimin') { this.ball.vx = 0; this.ball.vy = 0; this.ball.x = RIM.x; this.ball.y = RIM.y; this.ball.vh = -20; } }, 260); break;
      case 'rimout': b.vx = Math.cos(away) * 70; b.vy = Math.sin(away) * 48; b.vh = 110; break;
      case 'brick': b.vx = Math.cos(away) * 130; b.vy = Math.sin(away) * 80; b.vh = 140; g.shake = Math.max(g.shake, 0.15); break;
      case 'airball': b.vx = Math.cos(away + Math.PI) * 30; b.vy = 0; b.vh = 60; break;
    }
    this.resolve(sh, o);
  }

  private resolve(sh: Hooper, o: Outcome) {
    const g = this.g, made = o === 'swish' || o === 'make' || o === 'rimin';
    const deep = this.deepAt(sh.p.x, sh.p.y);
    this.phase = 'after'; this.phaseT = 0;
    const word = { swish: 'SWISH', make: 'BUCKET', rimin: 'ROLLS IN', rimout: 'RIM OUT', brick: 'BRICK', airball: 'AIRBALL' }[o];
    const col = made ? (o === 'swish' ? '#7fdc7a' : '#f2ead8') : o === 'airball' ? '#ff8a5c' : '#c9b9a0';
    this.pop(word, col, { x: RIM.x, y: RIM.y - RIM.h - 8 } as Person);
    if (sh.me) {
      if (made) { this.stats.makes++; this.streak++; if (this.bet) (this.bet.mult > 1 ? this.bet.post : this.bet.pre)[1]++; g.needs.energy = clamp(g.needs.energy - 0.6, 0, 100); }
      else this.streak = 0;
      if (o === 'swish') { this.s.swishes++; pads.rumble(0.15, 0.55, 140); } else if (made) pads.rumble(0.1, 0.3, 90); else if (o === 'brick') pads.rumble(0.45, 0.1, 120);
    }
    // barks: shooter / crowd
    if (Math.random() < 0.7) this.bark(sh.p, g.pick(made ? (o === 'swish' ? COURT.swish : COURT.make) : o === 'brick' ? COURT.brick : o === 'airball' ? COURT.airball : COURT.miss), sh.me);
    this.crowd(made ? (o === 'swish' ? 'swish' : 'make') : o === 'airball' ? 'airball' : 'miss', made ? (o === 'swish' ? 3 : 2) : o === 'airball' ? 3 : 1);
    if (!made && sh.me && this.mode === 'pickup' && Math.random() < 0.4) this.bark(this.players[1].p, g.pick(COURT.teamMiss));
    // score and decide what's next
    const pts = this.mode === 'pickup' ? (deep ? 2 : 1) : this.mode === '21' ? (deep ? 3 : 2) : 0;
    switch (this.mode) {
      case 'shoot':
        this.practice.shots++; if (made) { this.practice.makes++; this.practice.best = Math.max(this.practice.best, this.streak); }
        if (made && this.practice.makes % 5 === 0) { g.mood(2); g.stats.fit = clamp(g.stats.fit + 0.25, 0, 100); }
        g.needs.energy = clamp(g.needs.energy - 0.4, 0, 100);
        this.nextAfter = () => this.give(this.me());
        break;
      case 'pickup': {
        if (made) { for (const h of this.players) if (h.team === sh.team) h.pts += pts; }
        const t0 = this.teamPts(0), t1 = this.teamPts(1);
        if (made && (t0 >= TARGET.pickup || t1 >= TARGET.pickup)) { this.nextAfter = () => this.finish(t0 > t1); break; }
        this.nextAfter = () => {
          if (this.hustleCheck()) return;
          if (made) this.give(this.ballFor(1 - sh.team));
          else { const off = g.rng.chance(0.3); const team = off ? sh.team : 1 - sh.team; const rb = this.ballFor(team); this.bark(rb.p, g.pick(COURT.rebound), rb.me); this.give(rb); }
        };
        break;
      }
      case '21': {
        if (made) sh.pts += pts;
        if (sh.pts >= TARGET['21']) { this.nextAfter = () => this.finish(sh.me); break; }
        this.nextAfter = () => {
          if (this.hustleCheck()) return;
          if (made) this.give(sh);
          else { const others = this.players.filter((h) => h !== sh); const rb = g.rng.chance(0.25) ? sh : g.pick(others); this.bark(rb.p, g.pick(COURT.rebound), rb.me); this.give(rb); }
        };
        break;
      }
      case 'horse': this.horseResolve(sh, made); break;
    }
  }
  private teamPts(t: number) { return this.players.find((h) => h.team === t)?.pts || 0; }
  /** in pickup, who brings the ball up: on your team you get it more often than your teammate */
  private ballFor(team: number) {
    const ms = this.players.filter((h) => h.team === team);
    if (team === 0) return this.g.rng.chance(0.62) ? ms.find((h) => h.me)! : ms.find((h) => !h.me)!;
    return this.g.pick(ms);
  }

  private horseResolve(sh: Hooper, made: boolean) {
    const H = this.horse, me = this.me(), opp = this.players.find((h) => !h.me)!;
    const other = sh === me ? opp : me;
    if (H.matching === sh) {
      // matching a shot
      if (!made) {
        sh.letters++;
        const word = 'HORSE'.slice(0, sh.letters);
        this.pop(word.split('').join('-'), '#ff8a5c', sh.p);
        if (sh.letters >= 5) { this.nextAfter = () => this.finish(sh !== me); return; }
      }
      H.matching = null; H.spot = null;
      // the setter keeps his turn
      this.nextAfter = () => { if (this.hustleCheck()) return; H.setter = H.setter || sh; this.give(H.setter); };
      return;
    }
    // setting a shot
    if (made) {
      H.spot = { x: sh.p.x, y: sh.p.y }; H.matching = other; H.setter = sh;
      this.nextAfter = () => { this.say(`${other.me ? 'Match it' : `${this.nm(other.p)} has to match it`}`, other.me ? 'Stand on the mark and shoot' : ''); this.give(other); };
    } else {
      H.setter = other; H.spot = null;
      this.nextAfter = () => { if (this.hustleCheck()) return; this.give(other); };
    }
  }

  // ───────────────────────── the book ─────────────────────────
  /** losing badly with money down: the book offers to run it up (once). Returns true if it paused for the offer. */
  private hustleCheck(): boolean {
    const b = this.bet;
    if (!b || b.offered) return false;
    const me = this.me();
    let behind = 0;
    if (this.mode === 'pickup') behind = this.teamPts(1) - this.teamPts(0);
    else if (this.mode === '21') behind = Math.max(...this.players.filter((h) => !h.me).map((h) => h.pts)) - me.pts;
    else behind = (me.letters - this.players.find((h) => !h.me)!.letters) * 3;
    const need = this.mode === '21' ? 7 : 3;
    if (behind < need) return false;
    b.offered = true;
    openRunItUp(this.g, behind >= need * 2);
    return true;
  }
  /** from the UI: the player answered the run-it-up offer */
  runItUp(mult: number) {
    const b = this.bet!;
    this.offerPending = false;
    if (!this.active) return;
    if (mult > 1) { b.mult = mult; this.crowd('bet', 3); }
    this.give(this.possessionAfterOffer());
  }
  private possessionAfterOffer() {
    if (this.mode === 'horse') return this.horse.setter || this.me();
    // the team that's behind (you) gets the ball after the offer
    if (this.mode === 'pickup') return this.ballFor(0);
    return this.me();
  }
  stakeText(b: Bet | null = this.bet, mult = b?.mult || 1) {
    if (!b) return 'no money down';
    return b.kind === 'cash' ? `$${b.amt * mult}` : b.kind === 'packs' ? `${b.amt * mult} pack${b.amt * mult === 1 ? '' : 's'}` : `your ${ITEMS[b.item!].name} vs their ${ITEMS[b.theirItem!].name}${mult > 1 ? ` (+$${(this.cash(b) * (mult - 1))} on top)` : ''}`;
  }

  // ───────────────────────── end of game ─────────────────────────
  private finish(won: boolean, forfeit = false) {
    const g = this.g, me = this.me();
    this.phase = 'over';
    this.s.games++; this.s.gamesToday++;
    if (won) this.s.wins++;
    // body and head
    const first = this.s.gamesToday <= 3;
    g.needs.energy = clamp(g.needs.energy - 8, 0, 100); g.needs.hygiene = clamp(g.needs.hygiene - 6, 0, 100);
    if (!forfeit && first) { g.stats.fit = clamp(g.stats.fit + 0.4 + this.stats.makes * 0.08, 0, 100); g.mood(won ? 12 : 5); }
    else if (!forfeit) g.mood(won ? 6 : 1);
    const repD = forfeit ? -3 : won ? ({ pickup: 4, horse: 3, '21': 5, shoot: 0 }[this.mode]) : -1;
    if (repD) g.peck.addRep(repD, forfeit ? 'you walked off a game' : won ? 'you won on the court' : '', !won && !forfeit);
    if (won && !forfeit) this.crowd('win', 4);
    // hustle: they offered you a double while you were losing, you took it, and you came back shooting lights-out
    const b = this.bet;
    const hustled = !!b && b.mult > 1 && won && b.post[0] >= 2 && b.post[1] / Math.max(1, b.post[0]) >= 0.55 && b.pre[1] / Math.max(1, b.pre[0]) <= 0.4;
    const opps = this.players.filter((h) => !h.me && h.team !== me.team).map((h) => h.p);
    const result = { won, forfeit, hustled, mode: this.mode, opps, makes: this.stats.makes, shots: this.stats.mine };
    if (b) { // settled: the whole stake (doubled or tripled if he ran it up) goes through the book
      const staked = this.cash(b) * b.mult;
      this.s.volume += staked;
      for (const f of this.hooks) { try { f(staked, { mode: this.mode, won }); } catch { /* listener errors never break the game */ } }
    }
    this.banner = { text: forfeit ? 'FORFEIT' : won ? 'YOU WIN' : 'YOU LOSE', sub: this.scoreLine(), t: 2.2 };
    const players = this.players.slice();
    this.phaseT = forfeit ? 1.1 : 0;
    this.overThen = () => { this.stop(); openSettle(g, result, b, players); };
  }

  /** from the settle UI: pay the book, collect, or welsh */
  settle(b: Bet, won: boolean, choice: 'pay' | 'collect' | 'welsh' | 'cover', opps: Person[]) {
    const g = this.g, eco = g.uw.eco, mult = b.mult;
    const book = g.npc('gaff') && !g.npc('gaff')!.hidden ? g.npc('gaff')! : opps[0];
    if (won && choice === 'collect') {
      if (b.kind === 'cash') { const net = Math.floor(b.amt * mult * 0.9); g.money += net; g.notify(`The book pays out: +$${net} (the house took its tenth).`, 'good'); }
      else if (b.kind === 'packs') { const n = Math.max(1, Math.floor(b.amt * mult * 0.9)); for (let i = 0; i < n; i++) g.give('cigs'); g.notify(`The book pays out: +${n} pack${n === 1 ? '' : 's'}.`, 'good'); }
      else { g.give(b.theirItem!); if (mult > 1) g.money += Math.floor(this.cash(b) * (mult - 1) * 0.9); g.notify(`You collect their ${ITEMS[b.theirItem!].name}${mult > 1 ? ' and the cash on top' : ''}.`, 'good'); }
      return;
    }
    if (!won && choice === 'pay') {
      if (b.kind === 'cash') g.money -= b.amt * mult;
      else if (b.kind === 'packs') eco.takePacks(b.amt * mult);
      else { g.take(b.item!); if (mult > 1) g.money = Math.max(0, g.money - this.cash(b) * (mult - 1)); }
      g.uw.adjust('pier', 1, '', true);
      if (book) this.bark(book, g.pick(BOOK.pay));
      return;
    }
    if (!won && choice === 'cover') { g.peck.coverMarker(this.owed(b)); g.peck.backDown('you needed Nickels to cover your marker'); return; }
    if (!won && choice === 'welsh') {
      this.s.welshUntil = g.day + 3;
      g.uw.adjust('pier', -12, 'you welshed on the book');
      g.peck.addRep(-8, 'everybody saw you welsh');
      g.peck.s.weak++; g.peck.s.weakDay = g.day;
      const enforcer = g.uw.memberList('pier').filter((p) => !p.key && g.uw.available(p)).sort((a, c) => dist(a.x, a.y, g.player.x, g.player.y) - dist(c.x, c.y, g.player.x, g.player.y))[0] || opps[0];
      if (enforcer) { enforcer.hostile = true; enforcer.bark = g.pick(BOOK.welsh); enforcer.barkT = 3; }
      g.uw.log('Welshed on a Dock Boys bet at the court.');
    }
  }
  /** what you owe the book on a lost bet, in dollars */
  owed(b: Bet) { return Math.round(this.cash(b) * b.mult); }
  canPay(b: Bet) {
    const g = this.g;
    if (b.kind === 'cash') return g.money >= b.amt * b.mult;
    if (b.kind === 'packs') return g.uw.eco.packs() >= b.amt * b.mult;
    return g.has(b.item!) && (b.mult === 1 || g.money >= this.cash(b) * (b.mult - 1));
  }
  /** big wins and hustles make sore losers */
  soreLosers(opps: Person[], hustled: boolean, big: boolean, extra: number) {
    const g = this.g;
    const ch = (hustled ? 0.5 : big ? 0.15 : 0) + extra - g.peck.rep / 300;
    if (!opps.length || !g.rng.chance(clamp(ch, 0, 0.85))) return false;
    const p = g.pick(opps);
    p.hostile = true; p.bark = g.pick(hustled ? BOOK.hustled : BOOK.sore); p.barkT = 3;
    if (g.uw.fidOf(p) === 'pier') g.uw.adjust('pier', -4, '', true);
    return true;
  }

  // ───────────────────────── NPC movement ─────────────────────────
  private npcTick(dt: number) {
    const g = this.g;
    const r = COURT_RECT;
    for (const h of this.players) {
      if (h.me) continue;
      let tx = h.tx, ty = h.ty;
      const p = h.p;
      const handler = this.handler;
      if (this.phase === 'flight' || this.phase === 'after') {
        // crash the boards a little, or drift
        if (this.ball.on && this.ball.h < 30) { tx = this.ball.x; ty = this.ball.y; }
      } else if (h === handler) { tx = h.tx; ty = h.ty; }
      else if (this.mode === 'horse' || this.mode === 'shoot') { tx = 64 * TILE + 24 + (h.team % 2) * 20; ty = 50 * TILE + 16 + h.team * 26; }
      else if (handler && h.team !== handler.team) {
        // guard someone: in pickup your assigned man, in 21 whoever has the ball
        const man = this.mode === 'pickup' ? (h.man || handler) : handler;
        const mp = man.p;
        const a = Math.atan2(RIM.y - mp.y, RIM.x - mp.x);
        tx = mp.x + Math.cos(a) * 20; ty = mp.y + Math.sin(a) * 14;
      } else if (handler) {
        // off the ball on offence: find space
        if (this.phaseT < 0.05 || dist(p.x, p.y, h.tx, h.ty) < 6) { const [x, y] = g.pick(SPOTS); h.tx = x * TILE + 16; h.ty = y * TILE + 16; }
        tx = h.tx; ty = h.ty;
      }
      tx = clamp(tx, r.x0, r.x1); ty = clamp(ty, r.y0, r.y1);
      const d = dist(p.x, p.y, tx, ty);
      if (d > 3 && !(this.phase === 'npcWind' && h === this.handler)) {
        const sp = p.speed * 1.25 * dt;
        const k = Math.min(1, sp / d);
        g.moveBy(p, (tx - p.x) * k, (ty - p.y) * k);
        p.dir = Math.atan2(ty - p.y, tx - p.x); p.moving = true; p.walk += dt * 10;
      } else {
        p.moving = false;
        const look = this.handler && this.handler !== h ? this.handler.p : null;
        p.dir = look ? Math.atan2(look.y - p.y, look.x - p.x) : Math.atan2(RIM.y - p.y, RIM.x - p.x);
      }
    }
    for (const p of this.watchers) { p.act = 'crossed'; p.moving = false; p.dir = this.ball.on ? Math.atan2(this.ball.y - p.y, this.ball.x - p.x) : 0; }
  }

  // ───────────────────────── noise ─────────────────────────
  private bark(p: Person, line: string, force = false) { if (!force && p.barkT > 0.6) return; p.bark = line; p.barkT = 2.2; }
  /** bleachers and courtside react */
  crowd(kind: keyof typeof CROWD, n: number) {
    const g = this.g;
    const fans = g.people.filter((p) => p.kind === 'inmate' && !p.hidden && g.uw.available(p) && !this.players.some((h) => h.p === p) && dist(p.x, p.y, 68 * TILE, 50 * TILE) < 13 * TILE && p.barkT <= 0.3);
    for (let i = 0; i < n && fans.length; i++) {
      const f = fans.splice(this.g.rng.int(0, fans.length - 1), 1)[0];
      setTimeout(() => { f.bark = g.pick(CROWD[kind]); f.barkT = 2; f.flash = 0; }, 120 + i * 260);
    }
  }
  private pop(text: string, c: string, at: { x: number; y: number }) { this.popups.push({ text, c, t: 0, x: at.x, y: at.y - 40 }); }
  private say(text: string, sub = '') { this.banner = { text, sub, t: 2.6 }; }
  scoreLine() {
    const me = this.me();
    if (!me) return '';
    if (this.mode === 'pickup') return `You ${this.teamPts(0)} – ${this.teamPts(1)} Them`;
    if (this.mode === '21') return this.players.map((h) => `${this.nm(h.p)} ${h.pts}`).join(' · ');
    if (this.mode === 'horse') return this.players.map((h) => `${this.nm(h.p)} ${'HORSE'.slice(0, h.letters) || '—'}`).join(' · ');
    return `${this.practice.makes}/${this.practice.shots}`;
  }

  // ───────────────────────── save / load ─────────────────────────
  save() { return this.s; }
  load(s: any) { if (s) this.s = { ...this.s, ...s }; }
}
