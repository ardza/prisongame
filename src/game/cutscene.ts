/**
 * Lightweight in-engine cutscene runner.
 *
 * A scene is a list of steps executed in order while the world keeps simulating and rendering.
 * Player input is disabled while a scene is active (Game.updatePlayer checks `scene.active`).
 * Actors that a scene touches are "claimed" and skip their normal AI until the scene ends.
 * Every scene can be skipped: remaining steps run instantly (moves teleport, `do` steps still run),
 * then `onEnd` fires — put anything the story depends on in `do` steps or `onEnd`.
 */
import { TILE } from '../world/map';
import { findPath } from '../world/pathfind';
import { makePerson, Person } from './person';
import type { Appearance } from '../render/people';
import type { Game } from './game';
import { SceneUI } from '../ui/sceneui';
import { world } from '../audio/world';

/** An actor reference: 'player', a named NPC key ('rourke'), or an id given to a `spawn` step. */
export type Who = string;
/** A world point in TILE units (fractions allowed), or an actor to look at / follow. */
export type At = [number, number] | Who;

export type Step =
  | { t: 'wait'; s: number }
  | { t: 'move'; who: Who; to: [number, number] | [number, number][]; speed?: number; wait?: boolean }
  | { t: 'waitMoves' }
  | { t: 'face'; who: Who; at: At | number }
  | { t: 'place'; who: Who; at: [number, number]; dir?: number; sleeping?: boolean }
  | { t: 'say'; who?: Who; name?: string; text: string; s?: number; bubble?: boolean; hold?: boolean }
  | { t: 'narrate'; text: string; s?: number }
  | { t: 'bubble'; who: Who; text: string; s?: number }
  | { t: 'cam'; at: At | null; speed?: number; snap?: boolean }
  | { t: 'fade'; to: number; s: number; wait?: boolean }
  | { t: 'bars'; on: boolean }
  | { t: 'title'; text: string; sub?: string; s: number }
  | { t: 'doc'; title: string; lines: string[]; s: number }
  | { t: 'do'; fn: (g: Game, sc: Cutscene) => void }
  | { t: 'spawn'; id: string; name: string; kind?: 'guard' | 'staff' | 'inmate'; ap: Appearance; at: [number, number]; dir?: number; flashlight?: boolean }
  | { t: 'hide'; who: Who }
  | { t: 'door'; at: [number, number]; s: number }
  | { t: 'dialogue'; who: Who; tree: string }
  /** a world sound (src/audio/worldRecipes.ts) at a tile, an actor, or in your head; skipped scenes stay silent */
  | { t: 'sfx'; name: string; at?: At; vol?: number; delay?: number; distant?: boolean };

export interface Scene {
  id: string;
  steps: Step[];
  skippable?: boolean;
  /** called every frame while the scene runs (alarms, searchlights, flashlights...) */
  tick?: (g: Game, dt: number, sc: Cutscene) => void;
  /** always called exactly once, whether the scene finished or was skipped */
  onEnd?: (g: Game) => void;
  /** keep the screen black when the scene ends (used before ending screens) */
  endBlack?: boolean;
}

interface Mover { p: Person; pts: { x: number; y: number }[]; speed: number }

const SHORT: Record<string, string> = { jonah: 'Jonah', moss: 'Moss', wrench: 'Wrench', viktor: 'Viktor', brick: 'Brick', pell: 'Officer Pell', rourke: 'Captain Rourke', calloway: 'Warden Calloway', okafor: 'Nurse Okafor', hank: 'Hank' };
const px = (t: number) => t * TILE + 16;
const py = (t: number) => t * TILE + 20;
/** reading time for a line of text */
export const readTime = (s: string) => Math.max(2.2, Math.min(7, 1.3 + s.length * 0.05));

export class Cutscene {
  active = false;
  /** world-space camera focus (pixels) while a scene holds the camera; null = follow player */
  focus: { x: number; y: number } | null = null;
  private target: At | null = null;
  private camSpeed = 2.5;
  private scene: Scene | null = null;
  private i = 0;
  private timer = 0;
  private waiting: 'time' | 'moves' | 'menu' | null = null;
  private claimed = new Set<Person>();
  private spawned = new Map<string, Person>();
  private movers: Mover[] = [];
  private queue: Scene[] = [];
  private skipping = false;
  ui = new SceneUI();

  constructor(private g: Game) {}

  /** Start a scene now (or queue it behind the one that is playing). */
  play(scene: Scene) {
    if (this.active) { this.queue.push(scene); return; }
    this.scene = scene; this.i = 0; this.timer = 0; this.waiting = null; this.active = true; this.skipping = false;
    this.claim(this.g.player);
    this.g.player.moving = false;
    this.ui.open(scene.skippable !== false);
    this.runUntilBlocked();
  }

  owns(p: Person) { return this.active && this.claimed.has(p); }
  get id() { return this.scene?.id || ''; }

  /** Space / Esc: run the rest of the scene instantly. */
  skip() {
    if (!this.active || !this.scene || this.scene.skippable === false) return;
    this.skipping = true;
    for (const m of this.movers) this.finishMover(m);
    this.movers = [];
    this.waiting = null;
    while (this.active && this.scene && this.i < this.scene.steps.length) this.exec(this.scene.steps[this.i++]);
    if (this.active) this.finish();
  }

  /** E / Enter / click: cut the current line short. */
  advance() { if (this.active && this.waiting === 'time') this.timer = Math.min(this.timer, 0.05); }

  update(dt: number) {
    if (!this.active || !this.scene) return;
    this.scene.tick?.(this.g, dt, this);
    // claimed NPCs skip their AI, so tick their speech bubbles here
    for (const p of this.claimed) if (p !== this.g.player) { p.barkT = Math.max(0, p.barkT - dt); p.flash = Math.max(0, p.flash - dt * 3); }
    // movers
    for (const m of this.movers) this.stepMover(m, dt);
    this.movers = this.movers.filter((m) => m.pts.length);
    // camera
    const t = this.resolve(this.target);
    if (t) {
      if (!this.focus) this.focus = { x: this.g.player.x, y: this.g.player.y - 16 };
      const k = Math.min(1, dt * this.camSpeed);
      this.focus.x += (t.x - this.focus.x) * k; this.focus.y += (t.y - this.focus.y) * k;
    }
    // blocking
    if (this.waiting === 'time') { this.timer -= dt; if (this.timer <= 0) this.waiting = null; }
    else if (this.waiting === 'moves') { if (!this.movers.length) this.waiting = null; }
    else if (this.waiting === 'menu') { if (!this.g.inMenu) this.waiting = null; }
    if (!this.waiting) this.runUntilBlocked();
  }

  // ───────────────────────── internals ─────────────────────────
  private runUntilBlocked() {
    while (this.active && this.scene && !this.waiting) {
      if (this.i >= this.scene.steps.length) { this.finish(); return; }
      this.exec(this.scene.steps[this.i++]);
    }
  }

  private wait(s: number) { if (!this.skipping && s > 0) { this.waiting = 'time'; this.timer = s; } }

  actor(who: Who): Person | null {
    if (who === 'player') return this.g.player;
    const sp = this.spawned.get(who);
    if (sp) return sp;
    const p = this.g.npc(who) || null;
    if (p) this.claim(p);
    return p;
  }

  private claim(p: Person) {
    if (this.claimed.has(p)) return;
    this.claimed.add(p);
    p.path = []; p.goal = undefined; p.moving = false; p.talkCd = 0;
    if (p.kind === 'guard') { p.alert = 0; p.seesPlayer = false; }
  }

  private resolve(a: At | null): { x: number; y: number } | null {
    if (!a) return null;
    if (typeof a === 'string') { const p = this.actor(a); return p ? { x: p.x, y: p.y - 16 } : null; }
    return { x: px(a[0]), y: py(a[1]) - 16 };
  }

  private exec(s: Step) {
    const g = this.g;
    switch (s.t) {
      case 'wait': this.wait(s.s); break;
      case 'move': {
        const p = this.actor(s.who); if (!p) break;
        const list = Array.isArray(s.to[0]) ? (s.to as [number, number][]) : [s.to as [number, number]];
        const pts: { x: number; y: number }[] = [];
        let cx = Math.floor(p.x / TILE), cy = Math.floor(p.y / TILE);
        for (const [tx, ty] of list) {
          const path = findPath(cx, cy, Math.floor(tx), Math.floor(ty), (x, y) => !g.map.solidAt(x, y)) || [];
          for (const n of path.slice(0, -1)) pts.push({ x: px(n.x), y: py(n.y) });
          pts.push({ x: px(tx), y: py(ty) });
          cx = Math.floor(tx); cy = Math.floor(ty);
        }
        p.sleeping = false;
        this.movers = this.movers.filter((m) => m.p !== p);
        const m: Mover = { p, pts, speed: s.speed || p.speed || 64 };
        if (this.skipping) this.finishMover(m);
        else { this.movers.push(m); if (s.wait) this.waiting = 'moves'; }
        break;
      }
      case 'waitMoves': if (this.movers.length && !this.skipping) this.waiting = 'moves'; break;
      case 'face': {
        const p = this.actor(s.who); if (!p) break;
        if (typeof s.at === 'number') { p.dir = s.at; break; }
        const t = this.resolve(s.at); if (t) p.dir = Math.atan2(t.y + 16 - p.y, t.x - p.x);
        break;
      }
      case 'place': {
        const p = this.actor(s.who); if (!p) break;
        this.movers = this.movers.filter((m) => m.p !== p);
        p.x = px(s.at[0]); p.y = py(s.at[1]); p.hidden = false; p.moving = false;
        if (s.dir !== undefined) p.dir = s.dir;
        p.sleeping = !!s.sleeping;
        break;
      }
      case 'say': {
        const p = s.who ? this.actor(s.who) : null;
        const name = s.name ?? (p ? (p === g.player ? g.profile.name.split(' ')[0] : SHORT[p.key || ''] || p.name) : '');
        const dur = s.s ?? readTime(s.text);
        if (this.skipping) break;
        this.ui.say(name, s.text);
        if (p && s.bubble) { p.bark = s.text; p.barkT = dur; }
        if (!s.hold) this.wait(dur);
        break;
      }
      case 'narrate': { if (this.skipping) break; const dur = s.s ?? readTime(s.text); this.ui.say('', s.text); this.wait(dur); break; }
      case 'bubble': { const p = this.actor(s.who); if (p && !this.skipping) { p.bark = s.text; p.barkT = s.s ?? 2.5; } break; }
      case 'cam':
        this.target = s.at; this.camSpeed = s.speed ?? 2.5;
        if (!s.at) { this.focus = null; break; }
        if (s.snap || this.skipping) { const t = this.resolve(s.at); if (t) this.focus = { ...t }; }
        break;
      case 'fade': this.ui.fade(s.to, this.skipping ? 0 : s.s); if (s.wait !== false) this.wait(s.s); break;
      case 'bars': this.ui.bars(s.on); break;
      case 'title': if (this.skipping) break; this.ui.title(s.text, s.sub); this.wait(s.s); break;
      case 'doc': if (this.skipping) break; this.ui.doc(s.title, s.lines); this.wait(s.s); break;
      case 'do': s.fn(g, this); break;
      case 'spawn': {
        const p = makePerson({ name: s.name, kind: s.kind || 'guard', ap: s.ap, x: px(s.at[0]), y: py(s.at[1]), speed: 64, gstate: 'patrol' });
        p.dir = s.dir ?? Math.PI / 2; p.flashlight = !!s.flashlight;
        g.people.push(p); this.spawned.set(s.id, p); this.claimed.add(p);
        break;
      }
      case 'hide': { const p = this.actor(s.who); if (p) { p.hidden = true; this.movers = this.movers.filter((m) => m.p !== p); } break; }
      case 'sfx': {
        if (this.skipping) break;
        const p = s.at ? this.resolve(s.at) : null;
        world.play(s.name, p?.x, p ? p.y + 16 : undefined, { vol: s.vol, delay: s.delay, distant: s.distant });
        break;
      }
      case 'door': { const d = g.map.doorAt(s.at[0], s.at[1]); if (d) d.forcedOpen = s.s; break; }
      case 'dialogue': {
        const p = this.actor(s.who); if (!p || this.skipping) break;
        this.ui.say('', '');
        g.ui.dialogue(g, p, s.tree);
        this.waiting = 'menu';
        break;
      }
    }
  }

  private stepMover(m: Mover, dt: number) {
    const p = m.p;
    let budget = m.speed * dt;
    while (budget > 0 && m.pts.length) {
      const n = m.pts[0];
      const dx = n.x - p.x, dy = n.y - p.y, d = Math.hypot(dx, dy);
      if (d > 0.01) p.dir = Math.atan2(dy, dx);
      if (d <= budget) { p.x = n.x; p.y = n.y; m.pts.shift(); budget -= d; }
      else { p.x += (dx / d) * budget; p.y += (dy / d) * budget; budget = 0; }
    }
    p.moving = m.pts.length > 0;
    p.walk += dt * 9 * (m.speed / 64);
    if (!p.moving) p.walk = 0;
  }

  private finishMover(m: Mover) {
    const last = m.pts[m.pts.length - 1];
    if (last) { if (m.pts.length > 1) { const prev = m.pts[m.pts.length - 2]; m.p.dir = Math.atan2(last.y - prev.y, last.x - prev.x); } m.p.x = last.x; m.p.y = last.y; }
    m.pts = []; m.p.moving = false; m.p.walk = 0;
  }

  private finish() {
    const sc = this.scene!;
    this.active = false; this.scene = null; this.waiting = null; this.movers = [];
    this.target = null; this.focus = null;
    // remove temporary actors, release claimed ones back to their AI
    for (const p of this.spawned.values()) { const k = this.g.people.indexOf(p); if (k >= 0) this.g.people.splice(k, 1); }
    this.spawned.clear();
    for (const p of this.claimed) { p.path = []; p.goal = undefined; p.moving = false; p.repath = 0; p.stuck = 0; p.bark = p.barkT > 0 ? p.bark : undefined; }
    this.claimed.clear();
    sc.onEnd?.(this.g);
    this.ui.close(!!sc.endBlack);
    const next = this.queue.shift();
    if (next && !this.g.ended) this.play(next);
  }
}
