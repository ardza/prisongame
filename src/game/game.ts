import { cue } from '../ui/uisound';
import { world } from '../audio/world';
import { writeSave, SlotId } from './saves';
import { WorldMap, TILE, MAP_W, MAP_H, T, Door, Obj, Room, PERIM } from '../world/map';
import { findPath } from '../world/pathfind';
import { makePerson, Person } from './person';
import { NAMED, FIRST, LAST, NICKS, GUARD_NAMES, INMATE_BARKS, GUARD_BARKS } from '../data/characters';
import { ITEMS, RECIPES, BACKSTORIES, SKIN_TONES, HAIR_COLORS, Recipe } from '../data/items';
import { CHAPTERS, periodAt, Period, DAYS, ENDINGS, PLANS } from '../data/story';
import { DIALOGUE, genericLine } from '../data/dialogue';
import type { Appearance } from '../render/people';
import { RNG, clamp, dist, angleDiff } from '../core/util';
import { Input } from '../core/input';
import { Cutscene } from './cutscene';
import { jonahNightScene, ledgerScene, daylightScene, getawayScene } from './scenes';
import { Underworld } from './underworld';
import { Ambient } from './ambient';
import { Guide } from './guide';
import { RiotSystem } from './riot';
import { Hoops } from './hoops';
import { Pecking } from './pecking';
import { Population } from './population';

export interface Profile { name: string; number: string; backstory: string; ap: Appearance }
export type Notice = 'info' | 'good' | 'warn' | 'bad';

export interface UIHooks {
  notify(msg: string, kind: Notice): void;
  dialogue(g: Game, npc: Person, treeKey: string | null): void;
  shop(g: Game, key: string): void;
  stash(g: Game): void;
  card(title: string, lines: string[], onDone?: () => void): void;
  ending(g: Game, id: string): void;
  chapter(n: number, title: string, subtitle: string): void;
  busy(label: string, t: number, onDone: () => void): void;
  choice(title: string, options: { text: string; do: () => void }[]): void;
  gameOver(g: Game, cause: string): void;
}

const INV_SIZE = 8;
const TIME_SCALE = 1.2; // game minutes per real second
const R = 8; // person radius

export class Game {
  map = new WorldMap().build();
  people: Person[] = [];
  player!: Person;
  rng = new RNG(Date.now() & 0xffff);
  seed = 0;
  day = 1; time = 360 + 5; warp = 1;
  money = 0;
  stats = { str: 10, fit: 10, int: 10, cha: 10 };
  needs = { hunger: 80, energy: 90, hygiene: 85, mood: 60 };
  heat = 0; sentence = 30; infractions = 0;
  inv: (string | null)[] = new Array(INV_SIZE).fill(null);
  /** items lying on the floor (dropped by the player); somebody pockets anything left more than a day */
  ground: { id: string; x: number; y: number; day: number }[] = [];
  stash: string[] = [];
  flags: Record<string, any> = { ch: 1 };
  rels: Record<string, number> = {};
  plans = new Set<string>();
  dig = 0;
  disguised = false;
  busyT = 0;
  paused = false; inMenu = false;
  dayLog = { morning: false, evening: false, worked: false, clean: true };
  period: Period = periodAt(this.time);
  ended = false;
  hitFlash = 0; shake = 0;
  cutFence = new Set<number>();
  searchlights: { x: number; y: number; cx: number; cy: number; r: number; a: number; spd: number }[] = [];
  story = { refresh: () => this.checkStory() };
  private lastMinute = -1;
  private frisked = new Map<number, number>();
  alarm = 0;
  lastInteract: { label: string; fn: () => void } | null = null;
  /** in-engine cutscenes (story beats); while active, player input is off */
  scene = new Cutscene(this);
  uw!: Underworld;
  riot!: RiotSystem;
  amb = new Ambient(this);
  /** onboarding: objective pointer, first-time tips, roll-call nudges */
  guide = new Guide(this);
  /** yard basketball + the respect / pecking-order system (src/game/hoops.ts, src/game/pecking.ts) */
  peck!: Pecking; hoops!: Hoops;
  /** Block B, extra officers, sim level-of-detail and turnover (deaths, releases, the ferry) */
  pop!: Population;

  constructor(public profile: Profile, public ui: UIHooks, save?: any) {
    if (save?.seed) this.rng = new RNG(save.seed); // same generic inmates (names, cells, gangs) as when saved
    this.seed = this.rng.seed;
    const bs = BACKSTORIES.find((b) => b.id === profile.backstory) || BACKSTORIES[0];
    this.stats = { ...bs.stats }; this.money = bs.money; this.sentence = bs.days;
    this.spawnAll();
    this.uw = new Underworld(this);
    this.riot = new RiotSystem(this);
    this.peck = new Pecking(this); this.hoops = new Hoops(this);
    this.hoops.onBet((cash) => { const cut = this.uw.crew.courtCut(); if (cut && cash > 0) this.uw.crew.s.take += Math.round(cash * cut); }); // your crew runs the court book: a cut of every stake
    this.pop = new Population(this);
    this.inv[0] = 'toothbrush'; this.inv[1] = 'soap';
    for (const [x, y] of [[9.5, 8.5], [85.5, 8.5], [9.5, 64.5], [85.5, 64.5]]) {
      this.searchlights.push({ x: x * TILE + 16, y: y * TILE + 16, cx: 0, cy: 0, r: 2.6 * TILE, a: this.rng.range(0, 6.28), spd: this.rng.range(0.25, 0.4) });
    }
    if (save) this.load(save);
    this.applySchedule(true);
  }

  // ───────────────────────── setup ─────────────────────────
  private spawnAll() {
    const m = this.map;
    const cellPos = (c: number, slot = 0) => { const cell = m.cells[c - 1]; return { x: (cell.x + 1 + slot) * TILE + 16, y: (cell.y + 1) * TILE + 16 }; };
    const p = cellPos(3, 1);
    this.player = makePerson({ name: this.profile.name, kind: 'player', ap: { ...this.profile.ap, outfit: 'inmate', number: this.profile.number }, x: p.x, y: p.y, cell: 3, speed: 92 });
    this.people.push(this.player);
    for (const n of NAMED) {
      let pos = n.post ? { x: n.post.x * TILE + 16, y: n.post.y * TILE + 16 } : n.cell ? cellPos(n.cell) : { x: 50 * TILE, y: 24 * TILE };
      if (n.key === 'rourke') pos = { x: 30 * TILE, y: 24 * TILE };
      const per = makePerson({ key: n.key, name: n.name, nick: n.nick, kind: n.kind, ap: n.ap, x: pos.x, y: pos.y, cell: n.cell, job: n.job, speed: n.speed || (n.kind === 'guard' ? 68 : 62), post: n.post });
      if (n.kind === 'guard') { per.gstate = n.key === 'pell' ? 'post' : 'patrol'; per.route = this.patrolRoute(n.key === 'rourke' ? 0 : 1); }
      this.people.push(per);
    }
    // generic inmates: fill cells (2 per cell) except where named already live
    const occupied: Record<number, number> = {};
    for (const per of this.people) if (per.cell) occupied[per.cell] = (occupied[per.cell] || 0) + 1;
    const jobs = ['laundry', 'kitchen', 'workshop', undefined, undefined];
    const aCells = this.map.cells.filter((c) => c.block === 'A').length; // Block B is filled by Population (its own seed, so old saves keep their faces)
    for (let c = 1; c <= aCells; c++) {
      while ((occupied[c] || 0) < 2) {
        const slot = occupied[c] || 0;
        occupied[c] = slot + 1;
        const pos = cellPos(c, slot);
        const ap: Appearance = {
          skin: this.rng.pick(SKIN_TONES), hairStyle: this.rng.int(0, 8), hairColor: this.rng.pick(HAIR_COLORS.slice(0, 7)), facial: this.rng.int(0, 4),
          build: this.rng.int(0, 3), mark: this.rng.chance(0.3) ? this.rng.int(1, 4) : 0, outfit: 'inmate', number: String(this.rng.int(10000, 99999)),
        };
        this.people.push(makePerson({ name: `${this.rng.pick(FIRST)} ${this.rng.pick(LAST)}`, nick: this.rng.chance(0.4) ? this.rng.pick(NICKS) : undefined, kind: 'inmate', ap, x: pos.x, y: pos.y, cell: c, job: this.rng.pick(jobs), speed: this.rng.range(55, 70) }));
      }
    }
    // generic guards
    for (let i = 0; i < 6; i++) {
      const ap: Appearance = { skin: this.rng.pick(SKIN_TONES), hairStyle: this.rng.int(0, 2), hairColor: this.rng.pick(HAIR_COLORS), facial: this.rng.int(0, 4), build: this.rng.int(1, 3), mark: 0, outfit: 'guard' };
      const g = makePerson({ name: GUARD_NAMES[i], kind: 'guard', ap, x: (20 + i * 9) * TILE, y: 24 * TILE, speed: 66, gstate: 'patrol' });
      g.route = this.patrolRoute(i + 2);
      this.people.push(g);
    }
    // Hank — appears on delivery days
    this.people.push(makePerson({ key: 'hank', name: 'Hank Duggan', kind: 'staff', ap: { skin: '#d29b6c', hairStyle: 1, hairColor: '#3b2516', facial: 2, build: 2, mark: 0, outfit: 'civilian' }, x: 19 * TILE, y: 38 * TILE, hidden: true, post: { x: 19, y: 38 } })); // in the Laundry by the cart: the loading bay is staff-only, so nobody could reach him
  }

  private patrolRoute(i: number) {
    const routes = [
      [[15, 24], [40, 24], [55, 24], [80, 24], [55, 24], [28, 24], [28, 16], [40, 16], [15, 16], [28, 16], [28, 24]], // rourke: block + hall
      [[50, 24], [50, 24]],
      [[15, 16], [41, 16], [15, 16]], // block A corridor
      [[14, 24], [82, 24], [14, 24]], // hall
      [[45, 14], [57, 20], [45, 20], [57, 14]], // canteen
      [[30, 49], [52, 47], [70, 57], [45, 57], [30, 49]], // yard ([30,47] is a weight bench: the yard officer used to freeze in the hall all day)
      [[25, 31], [38, 33], [48, 33], [62, 33], [25, 31]].map(([x, y]) => [x, y]), // row B through doors (pathfinding handles)
      [[72, 15], [72, 19], [70, 24], [76, 33]], // admin
    ];
    return (routes[i] || routes[3]).map(([x, y]) => ({ x, y }));
  }

  // ───────────────────────── helpers for data / ui ─────────────────────────
  pick<T>(a: T[]): T { return this.rng.pick(a); }
  has(id: string) { return this.inv.includes(id); }
  count(id: string) { return this.inv.filter((x) => x === id).length; }
  give(id: string): boolean {
    let i = this.inv.indexOf(null);
    // story items always land in your pockets (the ledger / list / photo in the desk could stall a chapter)
    if (i < 0 && ITEMS[id]?.story && this.stash.length < 12) {
      const k = this.inv.findIndex((x) => x && !ITEMS[x].story);
      if (k >= 0) { this.stash.push(this.inv[k]!); this.notify(`${ITEMS[this.inv[k]!].name} moved to your cell desk to make room.`); this.inv[k] = null; i = k; }
    }
    if (i < 0) { if (this.stash.length < 12) { this.stash.push(id); this.notify(`${ITEMS[id].name} sent to your cell desk (pockets full).`); return true; } this.notify('Your pockets are full.', 'warn'); return false; }
    this.inv[i] = id; if (!this.quietGive) cue('pickup'); return true;
  }
  private quietGive = false;
  /** drop the item in pocket slot i onto the floor in front of you */
  dropSlot(i: number) {
    const id = this.inv[i]; if (!id) return;
    if (this.scene.active || this.player.sleeping || this.player.ko > 0) return;
    if (ITEMS[id].story) { this.notify('You can\'t get rid of that. You need it.', 'warn'); return; }
    if (id === 'uniform' && this.disguised) this.useSlot(i);
    const p = this.player;
    this.inv[i] = null;
    this.ground.push({ id, x: p.x + Math.cos(p.dir) * 12, y: p.y + 4 + Math.sin(p.dir) * 8, day: this.day });
    if (this.ground.length > 40) this.ground.shift();
    this.notify(`Dropped ${ITEMS[id].name}.${ITEMS[id].contraband ? ' Don\'t leave it where a screw will find it.' : ''}`);
    cue('close');
  }
  pickUpGround(gi: { id: string; x: number; y: number; day: number }) {
    const k = this.ground.indexOf(gi); if (k < 0) return;
    if (!this.inv.includes(null)) { this.notify('Your pockets are full. Drop something first (hold G and press 1–8).', 'warn'); return; }
    this.ground.splice(k, 1); this.give(gi.id);
  }
  take(id: string) { const i = this.inv.indexOf(id); if (i >= 0) { this.inv[i] = null; return true; } return false; }
  notify(msg: string, kind: Notice = 'info') { this.ui.notify(msg, kind); }
  relOf(k: string) { return this.rels[k] || 0; }
  addRel(k: string, d: number) { this.rels[k] = clamp(this.relOf(k) + d * (this.profile.backstory === 'grifter' && d > 0 ? 1.25 : 1), -100, 100); }
  npc(k: string) { return this.people.find((p) => p.key === k); }
  mood(d: number) { this.needs.mood = clamp(this.needs.mood + d, 0, 100); }
  heal(v: number) { this.player.hp = clamp(this.player.hp + v, 0, 100); }
  addHeat(v: number) { this.heat = clamp(this.heat + v, 0, 100); }
  trainCha(v: number) { this.stats.cha = clamp(this.stats.cha + v, 0, 100); }
  unlockPlan(id: string) { if (!this.plans.has(id)) { this.plans.add(id); const p = PLANS.find((x) => x.id === id)!; this.notify(`New escape plan: ${p.name} (see Journal)`, 'good'); } }
  makeHostile(k: string) { const p = this.npc(k); if (p) { p.hostile = true; p.bark = 'Hey! You!'; p.barkT = 3; } }
  calm(k: string) { const p = this.npc(k); if (p) p.hostile = false; }
  openShop(k: string) { this.ui.shop(this, k); }
  setJob(j: string) { this.player.job = j; this.notify(`Job assigned: ${j[0].toUpperCase() + j.slice(1)}. Shifts 08:00–12:00.`, 'good'); }
  scheduleNow() { return this.period; }
  isLockdown() { return this.period.id === 'lockdown' || !!this.riot?.locked(); }
  weekday() { return DAYS[this.day % 7]; }
  isDeliveryDay() { const d = this.day % 7; return d === 2 || d === 5; }
  tile(p: { x: number; y: number }) { return { x: Math.floor(p.x / TILE), y: Math.floor(p.y / TILE) }; }
  roomOf(p: Person): Room | null { return this.map.roomIdAt(p.x, p.y); }
  inOwnCell(p: Person) { const r = this.roomOf(p); return !!r && r.id === `cell${p.cell}`; }

  // ───────────────────────── schedule ─────────────────────────
  applySchedule(initial = false) {
    const t = this.time % 1440;
    const lockdown = t >= 1320 || t < 360;
    const yard = t >= 780 && t < 1020;
    for (const d of this.map.doors) {
      if (d.lock === 'cell') d.locked = lockdown || (this.flags.jonah_night && d.tag === 'blockgate');
      else if (d.lock === 'yard') d.locked = !yard;
      else if (d.lock === 'none') d.locked = false;
      else d.locked = true;
    }
    this.uw?.afterSchedule();
    this.riot?.afterSchedule();
    this.pop?.afterSchedule();
    if (initial) return;
  }

  private onNewPeriod(p: Period) {
    if (this.riot?.locked() || this.pop?.cellsLocked()) return; // locked in: the timetable means nothing until it lifts
    if (p.id === 'lockdown' && p.from === 1320) this.notify('Lights out. Cell doors locked.', 'warn');
    else this.notify(`${p.name} — ${this.periodHint(p)}`);
  }
  periodHint(p: Period) {
    return { lockdown: 'Stay in your cell.', rollcall: 'Be in your cell for the count.', meal: 'Canteen is serving.', work: 'Report to your job.', yard: 'Yard is open.', shower: 'Showers open.', free: 'Free time.' }[p.id];
  }

  private onMinute(m: number) {
    const t = m % 1440;
    // roll call checks
    if (t === 395 || t === 1310) {
      const ok = this.inOwnCell(this.player);
      if (ok) { if (t === 395) this.dayLog.morning = true; else this.dayLog.evening = true; this.notify('Counted at roll call.', 'good'); }
      else if (!this.flags.escaping) { this.infraction('Missed roll call', 8); }
    }
    if (t === 0) this.newDay();
    if (t === 360) this.morning();
    if (t === 120 && this.flags.warned_jonah && !this.flags.jonah_taken && this.day > (this.flags.warn_day || 0)) this.jonahNight();
    if (t === 480 && this.flags.letter_given && !this.ended && !this.scene.active && this.day >= this.flags.letter_day + 2) this.scene.play(daylightScene(this));
    // the warden goes home at night (so his office is empty for a break-in), back at 07:00
    const cw = this.npc('calloway');
    if (cw && !this.scene.owns(cw)) {
      const away = t >= 1290 || t < 420;
      if (away && !cw.hidden) cw.hidden = true;
      else if (!away && cw.hidden) { cw.hidden = false; cw.x = 78 * TILE + 16; cw.y = 36 * TILE + 20; cw.path = []; }
    }
    // Hank's delivery
    const hank = this.npc('hank');
    if (hank && !this.scene.owns(hank)) hank.hidden = !(this.isDeliveryDay() && t >= 780 && t < 900);
    // wardens walk
    // needs decay per minute
    const n = this.needs;
    n.hunger = clamp(n.hunger - 0.055, 0, 100);
    n.energy = clamp(n.energy - (this.player.sleeping ? -0.35 : 0.045), 0, 100);
    n.hygiene = clamp(n.hygiene - 0.035, 0, 100);
    const target = (n.hunger + n.energy + n.hygiene) / 3;
    n.mood = clamp(n.mood + (target - n.mood) * 0.004, 0, 100);
    if (n.hunger <= 0 && !this.ended) {
      this.player.hp = clamp(this.player.hp - 0.05, 0, 100);
      if (this.player.hp < 30 && this.flags.starve_warn !== this.day) { this.flags.starve_warn = this.day; this.notify('You\'re starving. Your body is eating itself — get food, now, any food, even the grey shit.', 'bad'); }
      if (this.player.hp <= 0) { this.die('starvation'); return; }
    }
    this.heat = clamp(this.heat - 0.01, 0, 100);
    if (this.player.hp < 100 && !this.player.sleeping) this.player.hp = clamp(this.player.hp + 0.01, 0, 100);
    this.uw.onMinute(t);
    this.riot.onMinute(t);
    this.peck.onMinute(t);
    this.pop.onMinute(t);
    this.guide.onMinute(t);
  }

  private newDay() {
    this.day++;
    this.ground = this.ground.filter((it) => it.day >= this.day - 1); // left out more than a day: somebody pocketed it
    if (this.flags.injury) this.flags.injury = Math.max(0, this.flags.injury - 1);
  }

  private morning() {
    this.uw.onMorning();
    this.peck.onMorning();
    // sentence credit
    const good = this.dayLog.morning && this.dayLog.evening && this.dayLog.clean && (!this.player.job || this.dayLog.worked);
    // pacing: a served day counts once; a good day (both counts, shift worked, clean) counts three times
    const credit = this.day > 1 ? 1 + (good ? 2 : 0) : 0;
    this.sentence = Math.max(0, this.sentence - credit);
    if (this.day > 1) this.notify(good ? `Good behaviour logged. Sentence: ${this.sentence} days left (−${credit}).` : `Sentence: ${this.sentence} days left (−1). ${this.goodDayMissing()}`, good ? 'good' : 'info');
    if (this.day > 1) this.guide.onMorning(good, credit);
    this.dayLog = { morning: false, evening: false, worked: false, clean: true };
    if (this.day > 1) this.shakedown();
    if (this.day === 3 && !this.flags.jonah_bruised) { this.flags.jonah_bruised = true; }
    if (this.sentence <= 0 && !this.ended) { this.end('timeserved'); return; }
    if (this.flags.jonah_night) { this.flags.jonah_night = false; }
    this.autosave(`Morning, day ${this.day}`);
  }

  /** why yesterday wasn't a good-behaviour day (read before dayLog resets) */
  private goodDayMissing() {
    const d = this.dayLog, miss: string[] = [];
    if (!d.morning) miss.push('missed the morning count'); if (!d.evening) miss.push('missed the evening count');
    if (this.player.job && !d.worked) miss.push('skipped your shift'); if (!d.clean) miss.push('got written up');
    return miss.length ? `No good-behaviour credit: you ${miss.join(', ')}.` : '';
  }

  private shakedown() {
    const chance = 0.1 + this.heat / 200;
    const plan = this.uw.guards.shakedownPlan();
    if (plan === false || (plan === null && !this.rng.chance(chance))) return;
    // a fake panel already laid over a tunnel is part of the floor, not desk contraband
    const seized = (i: string) => ITEMS[i].contraband && !ITEMS[i].story && !(i === 'panel' && this.dig > 0);
    const found = this.stash.filter(seized);
    let msg = 'Cell shakedown this morning. They dumped your mattress in the toilet for fun.';
    if (found.length) {
      this.stash = this.stash.filter((i) => !seized(i));
      msg += ` Guards confiscated: ${found.map((i) => ITEMS[i].name).join(', ')}.`;
      this.infraction('Contraband in cell', 10, true);
    }
    if (this.dig > 0) {
      const hidden = this.stash.includes('panel');
      if (!hidden && this.rng.chance(0.6)) { this.dig = 0; msg += ' They found your tunnel and filled it with concrete.'; this.infraction('Tunnel discovered', 25, true); }
      else if (hidden) msg += ' The fake panel held. They didn\'t find the hole.';
    }
    this.notify(msg, found.length ? 'bad' : 'warn');
  }

  infraction(reason: string, heat: number, silent = false) {
    this.infractions++; this.dayLog.clean = false; this.addHeat(heat);
    // after Pell takes the ledger, trouble delays the State Police (it used to cancel the ending outright — a soft-lock)
    if (this.flags.letter_given && !this.flags[`letter_slip_${this.day}`] && !this.ended) {
      this.flags[`letter_slip_${this.day}`] = true; this.flags.letter_day = Math.max(this.flags.letter_day + 1, this.day - 1);
      this.notify('Pell, tight-lipped in the hall: "Rourke is watching you now. He\'s watching me too. I have to wait. Please — stay out of trouble." Word from the mainland is delayed.', 'warn');
    }
    if (!silent) this.notify(`Infraction: ${reason}. Heat +${heat}.`, 'bad');
  }

  private jonahNight() {
    this.flags.jonah_night = true;
    // in-engine scene: Rourke and two officers take Jonah; onEnd sets jonah_taken, hides him and calls checkStory()
    this.scene.play(jonahNightScene(this));
  }

  // ───────────────────────── story ─────────────────────────
  checkStory() {
    const ch = CHAPTERS.find((c) => c.n === this.flags.ch);
    if (ch && ch.complete(this) && this.flags.ch < 5) {
      this.flags.ch++;
      const next = CHAPTERS.find((c) => c.n === this.flags.ch)!;
      if (next.n === 3) this.flags.ch3_day = this.day;
      this.ui.chapter(next.n, next.title, next.subtitle);
    }
    if (this.flags.got_list && !this.flags.warn_day) this.flags.warn_day = this.day;
    if (this.flags.warned_jonah && !this.flags.warn_day) this.flags.warn_day = this.day;
  }

  // ───────────────────────── doors & collision ─────────────────────────
  /** staff/admin doors swing shut a moment after a guard walks through — a quick player can slip in behind */
  private tailgate = new Map<Door, number>();
  /** doors whose current tailgate window has already rolled 'did the guard notice you' */
  private tailgateRolled = new Set<Door>();
  /** lock skill needed to pick staff (guard room, kitchen...) and admin (Warden's Office) doors */
  static readonly PICK_INT = { staff: 40, admin: 50 };
  /** slipping through behind a guard: he may hear the door twice and turn round */
  private tailgateCheck(d: Door, cx: number, cy: number) {
    const pl = this.player;
    if (this.tailgateRolled.has(d) || this.disguised || pl.hidden) return;
    if (Math.abs(pl.x - cx) > 18 || Math.abs(pl.y - 4 - cy) > 18) return;
    this.tailgateRolled.add(d);
    const g = this.people.filter((p) => p.kind === 'guard' && !p.hidden && !this.uw.guards.blind(p)).sort((a, b) => dist(a.x, a.y, cx, cy) - dist(b.x, b.y, cx, cy))[0];
    if (!g || dist(g.x, g.y, cx, cy) > 4 * TILE) return;
    const chance = clamp(0.55 - this.stats.cha / 250 - this.stats.fit / 400, 0.25, 0.55);
    if (!this.rng.chance(chance)) return;
    g.dir = Math.atan2(pl.y - g.y, pl.x - g.x);
    g.alert = Math.max(g.alert, 0.7); g.gstate = 'investigate'; g.lastSeen = { x: pl.x, y: pl.y }; g.lostT = 0;
    g.bark = this.rng.pick(['Hey — where do you think you\'re going?', 'Did that door just close twice?', 'Hold it. You don\'t work here.']); g.barkT = 2.4;
  }
  /** the Warden (and any staff) at a desk in a restricted room hits the panic button if he sees you in there */
  private staffWitness(p: Person) {
    const pl = this.player;
    if (p.key !== 'calloway' || this.scene.active || this.flags.busting || pl.ko > 0 || this.disguised) return;
    const r = this.roomOf(pl);
    if (!r?.restricted || this.roomOf(p) !== r) return;
    if (!this.canSee(p, pl.x, pl.y)) return;
    if ((this.flags.wardenPanicT || 0) > this.time) return;
    this.flags.wardenPanicT = this.time + 30;
    p.dir = Math.atan2(pl.y - p.y, pl.x - p.x); p.bark = 'GUARDS! In my office!'; p.barkT = 3;
    this.alarm = 4;
    this.notify('The Warden saw you. Guards are coming!', 'bad');
    const gs = this.people.filter((q) => q.kind === 'guard' && !q.hidden).sort((a, b) => dist(a.x, a.y, pl.x, pl.y) - dist(b.x, b.y, pl.x, pl.y)).slice(0, 3);
    for (const q of gs) { q.gstate = 'chase'; q.alert = 1; q.idle = 0.4; q.lastSeen = { x: pl.x, y: pl.y }; q.lostT = 0; }
  }
  canPass(p: Person, d: Door) {
    if (d.forcedOpen && d.forcedOpen > 0) return true;
    if (p.kind === 'player' && d.lock !== 'admin' && (this.tailgate.get(d) || 0) > 0) return true; // the Warden's door has a closer and a deadbolt: no slipping in behind
    if (p.kind === 'guard' || p.kind === 'staff') return !(d.lock === 'cell' && d.locked && p.kind === 'staff');
    if (d.tag === 'kitchenDoor' && p.job === 'kitchen' && this.time % 1440 >= 420 && this.time % 1440 < 1140) return true;
    if (!d.locked) return true;
    if (d.lock === 'yard' && p.y > d.y * TILE - 8) return true; // you can always come back inside from the yard
    if (this.pop?.canPass(p, d)) return true;
    if (p.kind === 'player') {
      if (this.has('keycopy') && d.lock !== 'cell' && d.lock !== 'yard') return true;
      // staff doors open from the inside (push bar): once you're in, you can always get out
      if ((d.lock === 'staff' || d.lock === 'admin') && this.roomOf(p)?.restricted && this.exitSide(p, d)) return true;
    }
    return false;
  }
  /** true when the far side of door d (from p) is unrestricted ground — i.e. p is on the way out */
  private exitSide(p: Person, d: Door) {
    const here = this.roomOf(p);
    const sides = d.horizontal ? [[d.x, d.y - 1], [d.x, d.y + 1]] : [[d.x - 1, d.y], [d.x + 1, d.y]];
    for (const [x, y] of sides) { const r = this.map.roomIdAt(x * TILE + 16, y * TILE + 16); if (r !== here) return !r?.restricted; }
    return false;
  }
  blocked(p: Person, tx: number, ty: number) {
    if (tx < 0 || ty < 0 || tx >= MAP_W || ty >= MAP_H) return true;
    const k = ty * MAP_W + tx;
    if (this.map.solidAt(tx, ty) && !this.cutFence.has(k)) return true;
    const d = this.map.doorAt(tx, ty);
    if (d && !this.canPass(p, d)) return true;
    return false;
  }
  private passableFor(p: Person) {
    return (x: number, y: number) => !this.blocked(p, x, y);
  }

  moveBy(p: Person, dx: number, dy: number) {
    const tryAxis = (nx: number, ny: number) => {
      const x0 = Math.floor((nx - R) / TILE), x1 = Math.floor((nx + R) / TILE);
      const y0 = Math.floor((ny - R * 0.6) / TILE), y1 = Math.floor((ny + R * 0.4) / TILE);
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (this.blocked(p, x, y)) return false;
      return true;
    };
    if (dx && tryAxis(p.x + dx, p.y)) p.x += dx;
    if (dy && tryAxis(p.x, p.y + dy)) p.y += dy;
  }

  // ───────────────────────── lighting query (for stealth) ─────────────────────────
  daylight() {
    const t = (this.time % 1440) / 60;
    if (t < 5 || t > 21) return 0;
    if (t < 7) return (t - 5) / 2;
    if (t > 19) return (21 - t) / 2;
    return 1;
  }
  roomLightsOn(r: Room | null) {
    if (!r || !r.indoor) return false;
    if (this.uw?.blackout) return false;
    const t = this.time % 1440;
    const night = t >= 1320 || t < 360;
    if (!night) return true;
    return ['guardroom', 'hall', 'infirmary', 'visitation'].includes(r.id);
  }
  lightAt(x: number, y: number) {
    const r = this.map.roomIdAt(x, y);
    let L = 0;
    if (!r || !r.indoor) L = this.daylight() * 0.95;
    else L = this.roomLightsOn(r) ? 0.75 : 0.06 + this.daylight() * 0.15;
    for (const l of this.map.lights) {
      if (l.kind === 'flood' && this.daylight() > 0.5) continue;
      if (l.room) { if (!r || l.room !== r.id || !this.roomLightsOn(r)) continue; }
      const d = dist(x, y, l.x, l.y);
      if (d < l.r) L += (1 - d / l.r) * l.intensity * 0.6;
    }
    if (this.daylight() < 0.4) for (const s of this.searchlights) if (dist(x, y, s.cx, s.cy) < s.r) L += 1;
    for (const g of this.people) if (g.flashlight && !g.hidden) {
      const d = dist(x, y, g.x, g.y - 12);
      if (d < 6 * TILE && Math.abs(angleDiff(g.dir, Math.atan2(y - g.y, x - g.x))) < 0.5) L += 0.8 * (1 - d / (6 * TILE));
    }
    return clamp(L, 0, 1);
  }

  los(ax: number, ay: number, bx: number, by: number) {
    const steps = Math.ceil(dist(ax, ay, bx, by) / (TILE / 3));
    for (let i = 1; i < steps; i++) {
      const x = ax + ((bx - ax) * i) / steps, y = ay + ((by - ay) * i) / steps;
      if (this.map.opaqueAt(Math.floor(x / TILE), Math.floor(y / TILE))) return false;
    }
    return true;
  }

  // ───────────────────────── main update ─────────────────────────
  update(dt: number, input: Input) {
    if (this.ended) return;
    dt = Math.min(dt, 0.05);
    this.hitFlash = Math.max(0, this.hitFlash - dt * 2);
    this.shake = Math.max(0, this.shake - dt * 3);
    if (this.paused || this.inMenu) return;

    // time
    const sleeping = this.player.sleeping;
    const w = sleeping ? 40 : this.busyT > 0 ? this.warp : 1;
    this.time += dt * TIME_SCALE * w;
    const minute = Math.floor(this.time);
    if (this.lastMinute < 0) this.lastMinute = minute;
    while (this.lastMinute < minute) {
      this.lastMinute++;
      this.onMinute(this.lastMinute);
      const p = periodAt(this.lastMinute);
      if (p !== this.period) { this.period = p; this.applySchedule(); if (!sleeping) this.onNewPeriod(p); }
      if (this.ended) return;
    }
    if (sleeping) {
      const t = this.time % 1440;
      const wakeAt = this.flags.sleepUntil ?? 360;
      if ((t >= wakeAt && t < wakeAt + 30) || (this.needs.energy >= 100 && !this.isLockdown())) this.wake();
    }

    // cutscene
    this.scene.update(dt);
    // player
    this.updatePlayer(dt, input);
    // npcs
    for (const p of [...this.people]) if (p !== this.player && !p.hidden && !this.scene.owns(p) && !this.hoops.owns(p)) { const ndt = this.pop.lodDt(p, dt); if (ndt > 0) this.updateNPC(p, ndt); }
    this.uw.update(dt);
    this.amb.update(dt);
    this.riot.update(dt);
    this.hoops.update(dt); this.peck.update(dt);
    this.pop.update(dt);
    // doors
    for (const d of this.map.doors) {
      if (d.forcedOpen) d.forcedOpen = Math.max(0, d.forcedOpen - dt);
      let want = 0;
      const cx = d.x * TILE + 16, cy = d.y * TILE + 16;
      for (const p of this.people) {
        if (p.hidden || p.sleeping) continue;
        if (Math.abs(p.x - cx) < 40 && Math.abs(p.y - 4 - cy) < 44 && this.canPass(p, d)) { want = 1; break; }
      }
      if ((d.lock === 'staff' || d.lock === 'admin') && d.locked) {
        const tg = Math.max(0, (this.tailgate.get(d) || 0) - dt);
        const through = this.people.some((p) => (p.kind === 'guard' || p.kind === 'staff') && !p.hidden && Math.abs(p.x - cx) < 20 && Math.abs(p.y - 4 - cy) < 20);
        this.tailgate.set(d, through ? 1.0 : tg);
        if (!through && tg <= 0) this.tailgateRolled.delete(d);
        if (d.lock !== 'admin' && (tg > 0 || through)) {
          want = Math.max(want, 0.8);
          this.tailgateCheck(d, cx, cy);
        }
      }
      d.open += (want - d.open) * Math.min(1, dt * 8);
    }
    // searchlights
    for (const s of this.searchlights) {
      s.a += dt * s.spd;
      const ox = s.x < 48 * TILE ? 1 : -1, oy = s.y < 38 * TILE ? 1 : -1;
      s.cx = s.x + ox * (3 + Math.sin(s.a) * 2.5) * TILE + ox * Math.cos(s.a * 0.7) * 4 * TILE;
      s.cy = s.y + oy * (4 + Math.cos(s.a * 1.3) * 3) * TILE;
    }
    this.alarm = Math.max(0, this.alarm - dt);
    this.guide.update(dt);
    this.checkStory();
  }

  private wake() {
    this.player.sleeping = false; this.flags.sleepUntil = undefined;
    this.notify(`${this.weekday()}, Day ${this.day}. ${this.period.name}.`);
  }

  private updatePlayer(dt: number, input: Input) {
    const p = this.player;
    // the player is skipped by updateNPC, so his own timers tick here (a punch used to leave attackCd stuck > 0: no second punch, frozen in a guard pose)
    p.attackCd = Math.max(0, p.attackCd - dt);
    p.flash = Math.max(0, p.flash - dt * 3);
    p.barkT = Math.max(0, p.barkT - dt);
    if (this.scene.active) { p.moving = false; return; }
    if (p.ko > 0) { p.ko -= dt; if (p.ko <= 0) this.wakeFromKO(); return; }
    if (p.sleeping) { if (input.hit('e', ' ', 'escape') && !this.isLockdown()) this.wake(); return; }
    if (this.busyT > 0) { this.busyT -= dt; return; }
    if (this.hoops.control(dt, input)) { this.updateFrisk(dt); return; }
    let mx = 0, my = 0;
    if (input.down('w', 'arrowup')) my -= 1;
    if (input.down('s', 'arrowdown')) my += 1;
    if (input.down('a', 'arrowleft')) mx -= 1;
    if (input.down('d', 'arrowright')) mx += 1;
    if (input.move.x || input.move.y) { mx = input.move.x; my = input.move.y; } // analog stick, length 0..1
    const run = input.down('shift') && this.needs.energy > 5;
    const len = Math.hypot(mx, my);
    p.moving = len > 0;
    if (len) {
      mx /= Math.max(1, len); my /= Math.max(1, len);
      const fitBonus = 1 + this.stats.fit / 250 + (this.profile.backstory === 'driver' ? 0.08 : 0);
      const spd = p.speed * (run ? 1.55 : 1) * fitBonus * (this.needs.energy < 15 ? 0.75 : 1);
      this.moveBy(p, mx * spd * dt, my * spd * dt);
      p.dir = Math.atan2(my, mx);
      p.walk += dt * (run ? 14 : 9) * Math.max(0.45, Math.min(1, len));
      if (run) {
        this.needs.energy = clamp(this.needs.energy - dt * 0.5, 0, 100);
        const t = this.map.get(Math.floor(p.x / TILE), Math.floor(p.y / TILE));
        if (t === T.DIRT && this.roomOf(p)?.id === 'yard') { this.flags.runAcc = (this.flags.runAcc || 0) + dt; if (this.flags.runAcc > 12) { this.flags.runAcc = 0; this.stats.fit = clamp(this.stats.fit + 1, 0, 100); this.notify('Fitness +1 (running laps)', 'good'); } }
      }
    } else p.walk = 0;
    if (input.hit(' ')) this.punch(p);
    if (input.hit('e') && this.lastInteract) this.lastInteract.fn();
    // number keys use an item; hold G with a number to drop it instead
    for (let i = 0; i < INV_SIZE; i++) if (input.hit(String(i + 1))) { if (input.down('g')) this.dropSlot(i); else this.useSlot(i); }

    // escape check: outside perimeter
    const tx = Math.floor(p.x / TILE), ty = Math.floor(p.y / TILE);
    if (!this.ended && (tx < PERIM.x0 || tx > PERIM.x1 || ty < PERIM.y0 || ty > PERIM.y1)) {
      const route = this.disguised ? 'disguise' : 'wall';
      this.escape(route);
    }
    // restricted / frisk
    this.updateFrisk(dt);
  }

  private updateFrisk(dt: number) {
    if (this.heat < this.uw.guards.friskFloor() || this.disguised) return;
    for (const g of this.people) {
      if (g.kind !== 'guard' || g.hidden || g.gstate === 'chase') continue;
      if (dist(g.x, g.y, this.player.x, this.player.y) > 40) continue;
      if (this.uw.guards.friskSkip(g)) continue;
      const last = this.frisked.get(g.id) || -999;
      if (this.time - last < 120) continue;
      this.frisked.set(g.id, this.time);
      const chance = (this.heat / 100) * (this.profile.backstory === 'grifter' ? 0.35 : 0.6) * this.uw.guards.friskMul(g);
      if (!this.rng.chance(chance)) continue;
      const contra = this.inv.filter((i) => i && ITEMS[i].contraband) as string[];
      g.bark = 'Hold it. Arms out. Spread \'em.'; g.barkT = 2.5; world.play('cloth', this.player.x, this.player.y);
      if (contra.length) {
        for (const c of contra) this.take(c);
        this.infraction('Contraband found in frisk', 10, true);
        this.notify(`${g.name} frisked you and confiscated: ${contra.map((c) => ITEMS[c].name).join(', ')}.`, 'bad');
      } else { this.notify(`${g.name} frisked you. Clean.`); this.addHeat(-5); }
      break;
    }
  }

  // ───────────────────────── interactions ─────────────────────────
  /** Find the best interaction for the player; stores in lastInteract */
  computeInteract(): { label: string; fn: () => void } | null {
    const p = this.player;
    if (p.sleeping || p.ko > 0 || this.busyT > 0 || this.scene.active) return (this.lastInteract = null);
    const fx = p.x + Math.cos(p.dir) * 18, fy = p.y - 8 + Math.sin(p.dir) * 18;
    // people — story characters and whoever the objective points at win ties; a station right in
    // front of you beats a bystander loitering beside it (crowded work spots used to eat every E press)
    let best: Person | null = null, bd = 40;
    const want = this.guide.target?.who;
    for (const o of this.people) {
      if (o === p || o.hidden || o.ko > 0 || o.sleeping || this.riot.noTalk(o)) continue; // a sleeping cellmate used to block your own bunk all night
      const d = dist(fx, fy, o.x, o.y - 10) - (o === want ? 14 : o.key ? 6 : 0);
      if (d < bd) { bd = d; best = o; }
    }
    const yx = this.hoops.interact(best); if (yx) return (this.lastInteract = yx);
    if (best && !best.key && best !== want && bd > 16) {
      const tx = Math.floor(fx / TILE), ty = Math.floor((fy + 8) / TILE);
      const o = this.map.objGrid[ty * MAP_W + tx];
      const it = o && this.objInteract(o);
      if (it) return (this.lastInteract = it);
    }
    // something on the floor right in front of you (or under your feet) beats a bystander a step away
    {
      let gb: (typeof this.ground)[number] | null = null, gd = 22;
      for (const it of this.ground) { const d = Math.min(dist(fx, fy + 8, it.x, it.y), dist(p.x, p.y + 4, it.x, it.y)); if (d < gd) { gd = d; gb = it; } }
      if (gb && (!best || gd < 14 || bd > 10)) { const it = gb; return (this.lastInteract = { label: `Pick up ${ITEMS[it.id].name}`, fn: () => this.pickUpGround(it) }); }
    }
    if (best) {
      const who = best;
      const name = who.nick ? `${who.nick}` : who.name;
      return (this.lastInteract = { label: `Talk to ${name}${this.uw.tag(who)}`, fn: () => this.talk(who) });
    }
    // objects & doors around facing tile
    const tx = Math.floor(fx / TILE), ty = Math.floor((fy + 8) / TILE);
    const cand: { x: number; y: number }[] = [{ x: tx, y: ty }, { x: Math.floor(p.x / TILE), y: Math.floor(p.y / TILE) }];
    for (const c of cand) { const ux = this.uw.interact(c.x, c.y) || this.riot.interact(c.x, c.y); if (ux) return (this.lastInteract = ux); }
    for (const c of cand) {
      const o = this.map.objGrid[c.y * MAP_W + c.x];
      if (o) { const it = this.objInteract(o); if (it) return (this.lastInteract = it); }
      const d = this.map.doorAt(c.x, c.y);
      if (d) { const it = this.doorInteract(d); if (it) return (this.lastInteract = it); }
      const t = this.map.get(c.x, c.y);
      if (t === T.FENCE && !this.cutFence.has(c.y * MAP_W + c.x) && this.has('cutters')) return (this.lastInteract = { label: 'Cut the fence', fn: () => this.action('Cutting the fence', 3, () => { this.cutFence.add(c.y * MAP_W + c.x); world.play('fence.twang', c.x * TILE + 16, c.y * TILE + 16); this.unlockPlan('wall'); this.notify('The fence parts with a twang.', 'good'); }, true) });
      if (t === T.PERIMETER && this.has('grapple')) return (this.lastInteract = { label: 'Throw the grappling hook', fn: () => this.grapple(c.x, c.y) });
    }
    return (this.lastInteract = null);
  }

  private doorInteract(d: Door) {
    if (this.canPass(this.player, d)) return null;
    if (d.lock === 'cell' && this.has('lockpick')) return { label: 'Pick the lock', fn: () => this.action('Picking the lock', 3.5, () => { d.forcedOpen = 4; if (this.rng.chance(0.15)) { this.take('lockpick'); this.notify('The lockpick snapped — but the door is open.', 'warn'); } }, true) };
    if (d.lock === 'staff' && this.has('lockpick')) {
      const need = Game.PICK_INT.staff;
      if (this.stats.int < need) return { label: `Pick the lock (needs INT ${need})`, fn: () => this.notify(`Staff locks are tougher than cell doors. Study more (INT ${need}), or slip through behind a guard. He might turn round.`, 'warn') };
      return { label: 'Pick the lock', fn: () => this.action('Picking the lock', 7, () => { d.forcedOpen = 4; if (this.rng.chance(0.2)) { this.take('lockpick'); this.notify('The lockpick snapped — but the door is open.', 'warn'); } }, true) };
    }
    if (d.lock === 'admin' && this.has('lockpick')) {
      const need = Game.PICK_INT.admin;
      if (this.stats.int < need) return { label: `Pick the lock (needs INT ${need})`, fn: () => this.notify(`A deadbolt and a good lock. This is beyond you. Study more (INT ${need}), or find a key.`, 'warn') };
      return { label: 'Pick the lock', fn: () => this.action('Picking the lock', 9, () => { d.forcedOpen = 5; this.flags.entered_office = true; }, true) };
    }
    return { label: `${d.label || 'Door'} (locked)`, fn: () => { world.play('door.rattle', d.x * TILE + 16, d.y * TILE + 16); this.notify(d.lock === 'yard' ? 'The yard opens at 13:00.' : d.lock === 'cell' ? 'Locked until morning.' : d.lock === 'gate' ? 'The gate. Only a staff key opens it.' : d.lock === 'admin' ? `The Warden's door: a deadbolt and a door closer. Nobody slips in behind him. A copied key, or a lockpick and INT ${Game.PICK_INT.admin}.` : 'Staff only. It swings open when a guard walks through — you could slip in behind one. Or pick it, or copy a key.'); } };
  }

  private objInteract(o: Obj): { label: string; fn: () => void } | null {
    const pr = this.period.id;
    const ownCell = o.tag === `cell${this.player.cell}`;
    const job = this.player.job;
    const rx = this.riot.objInteract(o); if (rx) return rx;
    const ux = this.uw.objInteract(o); if (ux) return ux;
    const px = this.peck.objInteract(o); if (px) return px;
    const workHere = (j: string, label: string) => job === j && pr === 'work' ? { label, fn: () => this.work(j) } : null;
    switch (o.kind) {
      case 'bunk':
        if (ownCell) {
          if (this.dig >= 100) return { label: 'Climb into the old drain', fn: () => this.escape('drain') };
          // once you're too spent to dig, the bunk offers sleep again (carrying the tool must not lock you out of bed)
          if (this.has('digtool') && this.flags.moss_drain && this.isLockdown() && this.needs.energy >= 14) return { label: `Dig under the bunk (${Math.floor(this.dig)}%)`, fn: () => this.digAction() };
          return { label: this.isLockdown() || this.needs.energy < 35 || this.time % 1440 >= 1290 ? 'Sleep' : 'Nap (until rested)', fn: () => this.sleep() };
        }
        return null;
      case 'desk':
        if (ownCell) return { label: 'Open your desk (stash)', fn: () => { world.play('desk', o.x * TILE + 16, o.y * TILE + 16); this.ui.stash(this); } };
        if (o.tag?.startsWith('cell')) return { label: 'Search desk (stealing)', fn: () => this.action('Searching', 2, () => this.loot(['cigs', 'chocolate', 'comb', 'book', 'wire', 'coffee', 'soap', 'apple']), true) };
        if (o.tag === 'dutyDesk') {
          const opts: { label: string; fn: () => void } | null = !this.flags.got_list && this.flags.ch >= 3
            ? { label: 'Rifle through the duty desk', fn: () => this.action('Searching', 2.5, () => { this.give('transferlist'); this.flags.got_list = true; this.notify('Found: Transfer List', 'good'); }, true) }
            : this.has('soap') && !this.has('impression') && !this.has('keycopy') ? { label: 'Press the spare key into soap', fn: () => this.action('Taking an impression', 3, () => { this.take('soap'); this.give('impression'); this.unlockPlan('disguise'); this.notify('You have an impression of a staff key.', 'good'); }, true) } : null;
          return opts;
        }
        if (o.tag === 'libdesk') return workHere('library', 'Shelve returns (work)') || { label: 'Borrow art supplies', fn: () => { if (this.flags[`art_${this.day}`]) return this.notify('Moss gives you a look. One handout a day.'); this.flags[`art_${this.day}`] = true; this.give(this.rng.chance(0.5) ? 'cardboard' : 'paint'); this.notify('You take some art supplies.'); } };
        return null;
      case 'toilet': return ownCell ? { label: 'Use toilet', fn: () => this.action('...', 1, () => this.mood(2)) } : null;
      case 'counter':
        if (o.label === 'Serving counter') {
          if (pr !== 'meal') return { label: 'Counter (closed)', fn: () => this.notify('Meals: 07:00, 12:00, 18:00.') };
          return { label: 'Get food', fn: () => this.eat() };
        }
        return workHere('kitchen', 'Prep food (work)');
      case 'stove': return workHere('kitchen', 'Cook (work)');
      case 'washer': case 'dryer': return workHere('laundry', 'Run a load (work)');
      case 'table':
        if (o.label === 'Folding table') return workHere('laundry', 'Fold laundry (work)');
        if (o.label === 'Break table' && this.has('soap') === false) return null;
        return null;
      case 'workbench': return { label: job === 'workshop' && pr === 'work' ? 'Work / Craft (bench)' : 'Craft at workbench', fn: () => { if (job === 'workshop' && pr === 'work') this.ui.choice('Workbench', [{ text: 'Work a shift', do: () => this.work('workshop') }, { text: 'Craft', do: () => this.openCraft(true) }]); else this.openCraft(true); } };
      case 'cart':
        if (this.isDeliveryDay() && this.flags.hank_paid && this.time % 1440 >= 840 && this.time % 1440 < 900) return { label: 'Climb into the laundry cart', fn: () => this.escape('laundry') };
        if (this.flags.viktor_deal === 'accepted' && !this.has('package') && !this.flags.package_taken) return { label: 'Take Viktor\'s package', fn: () => { this.give('package'); this.flags.package_taken = true; this.notify('Got the package. Don\'t get frisked.'); } };
        if (job === 'laundry') return { label: 'Take a bedsheet', fn: () => { if (this.flags[`sheet_${this.day}`] >= 2) return this.notify('You\'ve taken enough for today. Someone will notice.'); this.flags[`sheet_${this.day}`] = (this.flags[`sheet_${this.day}`] || 0) + 1; this.give('bedsheet'); } };
        return { label: 'Laundry cart', fn: () => this.notify('Grey sheets, grey towels. Smells like bleach.') };
      case 'crate':
        if (o.tag === 'uniformBasket') return { label: 'Rummage in the guard uniform basket', fn: () => this.action('Rummaging', 2, () => { if (this.has('uniform')) return this.notify('You already have one.'); if (this.flags.uniform_basket && this.rng.chance(0.6)) return this.notify('Nothing your size today.'); this.flags.uniform_basket = true; this.give('uniform'); this.unlockPlan('disguise'); this.notify('Found a guard uniform. Press its number key to wear it.', 'good'); }, true) };
        if (o.tag === 'scrap') return { label: 'Dig through the scrap bin', fn: () => this.action('Rummaging', 1.5, () => this.loot(['scrap', 'scrap', 'wire', 'tape']), this.player.job !== 'workshop') };
        if (o.tag === 'shedcrate') return { label: 'Search supply crate', fn: () => this.action('Searching', 2, () => this.loot(['tape', 'wire', 'scrap', 'pliers']), true) };
        if (o.label === 'Food crate') return { label: 'Grab some food', fn: () => this.action('Grabbing', 1, () => this.loot(['apple', 'bread', 'bread', 'coffee']), job !== 'kitchen') };
        return null;
      case 'shelf':
        if (o.tag === 'toolrack') return { label: 'Steal a tool', fn: () => this.action('Lifting a tool', 2, () => this.loot(['pliers', 'file', 'file']), true) };
        if (o.tag === 'archive') return { label: 'Search the old archive', fn: () => this.archive() };
        if (o.tag === 'shedtools') return { label: 'Take tools', fn: () => this.action('Searching', 2, () => this.loot(['pliers', 'tape', 'file']), true) };
        if (o.tag === 'evidence') return { label: 'Search confiscated goods', fn: () => this.action('Searching', 2, () => this.loot(['cigs', 'tape', 'lockpick', 'meds', 'wire', 'chocolate']), true) };
        if (o.label === 'Bookshelf') return { label: 'Take a book', fn: () => { if (this.has('book')) return this.notify('Finish the one you have first.'); this.give('book'); this.notify('Took a book. Press its number to read.'); } };
        return null;
      case 'weights': case 'pullup': return { label: 'Work out (STR)', fn: () => this.train('str') };
      case 'shower': return { label: 'Shower', fn: () => this.action('Showering', 2.5, () => { this.needs.hygiene = 100; this.mood(4); }) };
      case 'medbed': return { label: 'Rest', fn: () => this.action('Resting', 3, () => { this.heal(30); this.needs.energy = clamp(this.needs.energy + 15, 0, 100); }) };
      case 'cabinet':
        if (o.tag === 'medcab') return { label: 'Take painkillers', fn: () => this.action('Taking pills', 1.5, () => this.loot(['meds']), true) };
        if (o.tag === 'files') return { label: 'Read inmate files', fn: () => this.action('Reading', 3, () => { this.notify(this.profile.backstory === 'accountant' ? 'Payments from "Meridian Salvage Ltd." to a Calloway family trust, every few weeks. Your old job made you good at this.' : 'Transfer forms, medical sign-offs, payments... "Meridian." That name again.', 'good'); this.flags.read_files = true; }, true) };
        return null;
      case 'safe':
        if (this.flags.ledger) return { label: 'The safe (empty)', fn: () => this.notify('Just a few cufflinks now.') };
        if (this.has('photo')) return { label: 'Enter code: 0-4-1-1', fn: () => this.action('Turning the dial', 3, () => { world.play('safe.open', this.player.x, this.player.y); this.give('ledger'); this.flags.ledger = true; this.notify('The safe clicks open. The Meridian Ledger.', 'good'); this.checkStory(); this.scene.play(ledgerScene(this)); }, true) };
        return { label: 'Wall safe (4-digit code)', fn: () => this.notify('A combination dial. A sentimental man would use a date...') };
      case 'tv': return o.tag === 'cctv' ? { label: 'Check CCTV', fn: () => this.notify('Grainy feeds: canteen, yard, the dock. Someone has taped over the dock camera.') } : { label: 'Watch TV', fn: () => this.action('Watching TV', 3, () => this.mood(10)) };
      case 'garden': return { label: 'Tend the garden', fn: () => this.action('Gardening', 3, () => { this.mood(8); if (this.rng.chance(0.5)) this.give('apple'); }) };
      case 'drain': return { label: 'Storm drain grate', fn: () => this.notify(this.flags.moss_drain ? 'Bolted from below. Moss was right — it runs under the yard. You can hear the sea down there.' : 'An old drain grate, rusted solid. Cold air comes up through it.') };
      case 'phone': return { label: 'Call home', fn: () => { if (this.flags[`call_${this.day}`]) return this.notify('One call a day.'); this.flags[`call_${this.day}`] = true; this.action('On the phone', 3, () => { this.mood(20); this.notify('A familiar voice. For three minutes, you\'re somewhere else.', 'good'); }, true); } };
      case 'mailbox': return { label: 'Outgoing mail', fn: () => this.notify('All outgoing mail is read by Captain Rourke. Not this way.') };
      case 'hoop': return this.hoops.hoopPrompt();
      case 'locker':
        if (o.tag === 'uniformLocker') return { label: 'Search locker', fn: () => this.action('Searching', 2, () => { if (!this.has('uniform')) { this.give('uniform'); this.unlockPlan('disguise'); this.notify('A spare uniform.', 'good'); } else this.loot(['coffee', 'cigs', 'chocolate']); }, true) };
        return { label: 'Search locker', fn: () => this.action('Searching', 2, () => this.loot(['coffee', 'cigs', 'chocolate', 'meds']), true) };
      default: return null;
    }
  }

  // ───────────────────────── actions ─────────────────────────
  /** timed action; if illegal, being watched turns it into an alert */
  action(label: string, secs: number, done: () => void, illegal = false) {
    if (illegal) this.flags.illegalUntil = performance.now() + secs * 1000;
    this.busyT = secs; this.warp = 6;
    this.player.act = label; // drives the player's action animation (render/people.ts)
    this.ui.busy(label, secs, () => { this.busyT = 0; this.warp = 1; done(); });
  }

  private loot(pool: string[]) {
    if (this.rng.chance(0.25)) return this.notify('Nothing useful.');
    const it = this.rng.pick(pool);
    if (this.give(it)) this.notify(`Found: ${ITEMS[it].name}`, 'good');
  }

  private eat() {
    if (this.flags.lastMeal === `${this.day}_${this.period.from}`) return this.notify('You already ate this meal.');
    this.flags.lastMeal = `${this.day}_${this.period.from}`;
    this.action('Eating', 3, () => {
      this.needs.hunger = clamp(this.needs.hunger + 55, 0, 100); this.flags.ate = true; this.mood(3);
      if (!this.has('spoon') && this.rng.chance(0.5)) { this.give('spoon'); this.notify('You pocket the spoon. Nobody counts them.'); }
    });
  }

  private work(job: string) {
    if (this.flags[`shifts_${this.day}`] >= 4) return this.notify('You\'ve done a full shift today.');
    const pay = { laundry: 6, kitchen: 5, workshop: 7, library: 4 }[job] || 4;
    this.action('Working', 4, () => {
      this.flags[`shifts_${this.day}`] = (this.flags[`shifts_${this.day}`] || 0) + 1;
      const share = pay; // matches what Pell quotes (it used to pay half)
      this.money += share; this.dayLog.worked = true;
      this.needs.energy = clamp(this.needs.energy - 5, 0, 100);
      if (job === 'library') this.stats.int = clamp(this.stats.int + 0.6, 0, 100);
      if (job === 'workshop') this.stats.str = clamp(this.stats.str + 0.3, 0, 100);
      if (job === 'kitchen') this.needs.hunger = clamp(this.needs.hunger + 8, 0, 100);
      this.notify(`Shift ${this.flags[`shifts_${this.day}`]}/4 done: +$${share}`, 'good');
      const extra: Record<string, string[]> = { laundry: ['bedsheet', 'soap'], workshop: ['scrap', 'tape', 'wire'], kitchen: ['bread', 'coffee', 'apple'], library: ['book', 'cardboard', 'paint'] };
      if (this.rng.chance(0.3)) { const it = this.rng.pick(extra[job]); this.give(it); this.notify(`Pocketed: ${ITEMS[it].name}`); }
    });
  }

  private train(stat: 'str') {
    if (this.needs.energy < 15) return this.notify('Too tired to train.', 'warn');
    const v = this.npc('viktor');
    if (v && !this.flags.met_viktor && dist(v.x, v.y, this.player.x, this.player.y) < 160 && this.flags.ch < 2) { v.bark = 'Those are my weights, friend. Put them down before Brick puts you down.'; v.barkT = 3; }
    this.action('Lifting', 4, () => {
      const gain = this.stats[stat] < 30 ? 2 : this.stats[stat] < 60 ? 1 : 0.5;
      this.stats[stat] = clamp(this.stats[stat] + gain, 0, 100);
      this.needs.energy = clamp(this.needs.energy - 12, 0, 100); this.needs.hygiene -= 8;
      this.notify(`Strength +${gain}`, 'good');
    });
  }

  private digAction() {
    if (this.needs.energy < 14) return this.notify('Too exhausted to dig. Sleep it off.', 'warn');
    this.action('Digging', 5, () => {
      const gain = 8 + this.stats.str / 10 + this.stats.fit / 20;
      this.dig = clamp(this.dig + gain, 0, 100);
      this.needs.energy = clamp(this.needs.energy - 14, 0, 100); this.needs.hygiene -= 15;
      this.notify(this.dig >= 100 ? 'Your tool breaks through into cold, empty air. The old drain.' : `Tunnel progress: ${Math.floor(this.dig)}%`, 'good');
      this.guide.tip('dig', 'Digging eats energy and leaves you filthy. When you\'re spent the bunk lets you sleep again. Keep a Fake Floor Panel in your desk or a cell toss will find the hole.');
      if (this.rng.chance(0.05)) { this.take('digtool'); this.notify('Your digging tool snapped. Make another.', 'warn'); }
    }, true);
  }

  private archive() {
    if (this.flags.safe_hint && !this.has('photo') && !this.flags.ledger) {
      this.action('Searching the archive', 3, () => { this.give('photo'); this.notify('Tucked in a 1998 newsletter: a photo. "Clara — 4/11/91." 0-4-1-1.', 'good'); }, false);
    } else this.action('Reading', 2.5, () => { this.notify('1931 blueprints: "Quarantine Station — Boiler Room B, drain access." Boiler Room B is where Block A sits now.'); this.stats.int = clamp(this.stats.int + 0.5, 0, 100); });
  }

  sleep() {
    const t = this.time % 1440;
    if (this.isLockdown() || t >= 1290) { this.flags.sleepUntil = 355; }
    else this.flags.sleepUntil = undefined;
    if (this.flags.sleepUntil && !this.player.sleeping) this.autosave(`Lights out, night ${this.day}`);
    this.player.sleeping = true;
  }

  useSlot(i: number) {
    const id = this.inv[i]; if (!id) return;
    this.riot.keister.onUse(id);
    if (this.uw.use(id)) return;
    const it = ITEMS[id];
    if (id === 'uniform' || id === 'meds' || it.food || it.energy || it.mood) world.useItem(id, !!it.food, this.player.x, this.player.y);
    if (id === 'uniform') { this.disguised = !this.disguised; this.player.ap = { ...this.player.ap, outfit: this.disguised ? 'disguised' : 'inmate' }; this.notify(this.disguised ? 'You put on the guard uniform. Don\'t let anyone get a close look.' : 'You take off the uniform.', 'warn'); if (this.disguised) this.flags.illegalUntil = performance.now() + 1500; return; }
    if (id === 'book') { if (this.flags.read_day === this.day) return this.notify('You\'ve read enough for today.'); this.action('Reading', 4, () => { this.flags.read_day = this.day; const g = this.stats.int < 40 ? 3 : 1.5; this.stats.int = clamp(this.stats.int + g * (this.profile.backstory === 'accountant' ? 1.3 : 1), 0, 100); this.mood(5); this.notify(`Intellect +${g}`, 'good'); }); return; }
    if (id === 'meds') { this.take(id); this.heal(50); this.notify('Health restored.', 'good'); return; }
    if (it.food || it.energy || it.mood) {
      this.take(id);
      if (it.food) this.needs.hunger = clamp(this.needs.hunger + it.food, 0, 100);
      if (it.energy) this.needs.energy = clamp(this.needs.energy + it.energy, 0, 100);
      if (it.mood) this.mood(it.mood);
      this.notify(`Used ${it.name}.`);
      return;
    }
    this.notify(it.desc);
  }

  openCraft(bench: boolean) { (this.ui as any).craft?.(this, bench); }
  canCraft(r: Recipe, bench: boolean) {
    if (r.bench && !bench) return 'Needs a workbench';
    if (r.learned && !this.flags[r.learned]) return 'Not learned';
    if (r.minInt && this.stats.int < r.minInt) return `Needs INT ${r.minInt}`;
    const need: Record<string, number> = {};
    for (const n of r.needs) need[n] = (need[n] || 0) + 1;
    for (const k in need) if (this.count(k) < need[k]) return 'Missing parts';
    return null;
  }
  craft(r: Recipe, bench: boolean) {
    const why = this.canCraft(r, bench); if (why) return this.notify(why, 'warn');
    this.action('Crafting', 3, () => {
      for (const n of r.needs) this.take(n);
      this.quietGive = true; this.give(r.out); this.quietGive = false;
      cue('craft');
      this.notify(`Crafted: ${ITEMS[r.out].name}`, 'good');
      if (r.out === 'cutters' || r.out === 'grapple') this.unlockPlan('wall');
      if (r.out === 'keycopy') this.unlockPlan('disguise');
    }, !!ITEMS[r.out].contraband);
  }

  // ───────────────────────── talk & fight ─────────────────────────
  talk(npc: Person) {
    if (npc.hostile) { npc.bark = 'You and me. Now, motherfucker.'; npc.barkT = 2; if (npc.key === 'brick' && !this.flags.brick_talked) { this.flags.brick_talked = true; this.ui.dialogue(this, npc, 'brick'); } return; }
    if (npc.gstate === 'chase') return;
    npc.dir = Math.atan2(this.player.y - npc.y, this.player.x - npc.x);
    npc.talkCd = 4;
    if (this.peck.talk(npc)) return;
    if (this.uw.talk(npc)) return;
    if (npc.key && DIALOGUE[npc.key]) { this.ui.dialogue(this, npc, npc.key); return; }
    this.ui.dialogue(this, npc, null);
    if (!this.flags[`chat_${npc.id}_${this.day}`]) { this.flags[`chat_${npc.id}_${this.day}`] = true; if (this.rng.chance(0.3)) this.trainCha(0.5); }
  }
  generic(npc: Person) { return genericLine(this, npc.kind); }

  punch(att: Person) {
    if (att.attackCd > 0) return;
    att.attackCd = 0.55;
    const fx = att.x + Math.cos(att.dir) * 18, fy = att.y + Math.sin(att.dir) * 18;
    let target: Person | null = null, bd = 26;
    for (const o of this.people) { if (o === att || o.hidden || o.ko > 0) continue; const d = dist(fx, fy, o.x, o.y); if (d < bd) { bd = d; target = o; } }
    att.walk += 1;
    if (!target) return;
    this.riot.onHit(att, target);
    if (att === this.player) this.uw.onPlayerHit(target);
    const str = att === this.player ? this.stats.str * (this.profile.backstory === 'brawler' ? 1.3 : 1) : att.key === 'brick' ? 40 : 25;
    const dmg = 6 + str / 5 + this.rng.range(0, 5);
    target.hp -= dmg; target.flash = 1;
    const k = Math.atan2(target.y - att.y, target.x - att.x);
    this.moveBy(target, Math.cos(k) * 10, Math.sin(k) * 10);
    if (target === this.player) { this.hitFlash = 1; this.shake = 0.6; }
    if (att === this.player) {
      this.flags.illegalUntil = performance.now() + 1500;
      if (target.kind === 'guard') { target.gstate = 'chase'; target.alert = 1; this.addHeat(20); }
      else if (!target.hostile && target.kind === 'inmate') { if (this.rng.chance(0.6)) { target.hostile = true; target.bark = 'You wanna fucking go?!'; target.barkT = 2; } }
    }
    if (target.hp <= 0) this.knockout(target, att);
  }

  private knockout(p: Person, by: Person) {
    this.peck.onKO(p, by);
    this.uw.onKO(p, by);
    p.hp = 0; p.ko = p === this.player ? 3 : 25; p.hostile = false;
    this.pop.onKO(p, by);
    if (p.dead) return;
    if (p === this.player) {
      // beatings stack: three knockouts without time to heal (or one from someone who means it) and you don't wake up
      const inj = this.flags.injury = (this.flags.injury || 0) + 1;
      if (inj >= 3 || ((by as any).lethal && inj >= 2)) { this.die(by.kind === 'guard' ? 'beaten to death by a guard' : `beaten to death${by.name ? ' by ' + by.name : ''}`); return; }
      this.notify('You blacked out.', 'bad');
      if (by.key === 'brick') { this.flags.brick_settled = true; this.flags.brick_lost = true; }
      return;
    }
    if (p.key === 'brick' && by === this.player) { this.flags.brick_settled = true; this.addRel('viktor', 15); this.notify('Brick is down. Word will spread fast.', 'good'); this.stats.str = clamp(this.stats.str + 2, 0, 100); }
    if (by === this.player) this.addHeat(8);
  }

  /** jump the clock (solitary, infirmary) without losing midnight — day used to stop counting if you were busted at night */
  private skipTime(mins: number) {
    const m0 = Math.floor(this.time);
    this.time += mins; this.lastMinute = Math.floor(this.time) - 1;
    for (let m = m0 + 1; m <= this.lastMinute; m++) { if (m % 1440 === 0) this.newDay(); if (m % 1440 === 360) this.morning(); }
  }

  private wakeFromKO() {
    const p = this.player;
    p.x = 46 * TILE + 16; p.y = 29 * TILE + 16; p.hp = 60; p.ko = 0;
    this.skipTime(180);
    this.notify(this.flags.brick_lost && !this.flags.brick_lost_msg ? 'You wake in the Infirmary with a mouth full of blood. Nurse Okafor: "Brick says you\'re square now. Men are fucking idiots."' : 'You wake up in the Infirmary, three hours later.', 'warn');
    if (this.flags.brick_lost) this.flags.brick_lost_msg = true;
    if ((this.flags.injury || 0) >= 2) setTimeout(() => this.notify('Okafor: "Cracked ribs, concussion, and you pissed blood twice. One more beating like that and you don\'t wake up. Lay low a few days."', 'bad'), 2500);
  }

  // ───────────────────────── busted / escape / end ─────────────────────────
  bust(by: Person) {
    if (this.ended || this.flags.busting || this.scene.active) return;
    if (this.riot.preBust(by)) return;
    this.flags.busting = true;
    this.peck.onBust();
    const wasEscaping = this.outsideAtNight();
    const contra = this.inv.filter((i) => i && ITEMS[i].contraband) as string[];
    for (const c of contra) this.take(c);
    if (this.disguised) { this.disguised = false; this.player.ap = { ...this.player.ap, outfit: 'inmate' }; }
    const extra = wasEscaping ? 4 : 2;
    this.sentence += extra;
    this.infraction(wasEscaping ? 'Escape attempt' : 'Caught by a guard', wasEscaping ? 30 : 15, true);
    for (const g of this.people) if (g.kind === 'guard') { g.gstate = g.key === 'pell' ? 'post' : 'patrol'; g.alert = 0; g.path = []; }
    this.ui.card('Solitary', [
      `${by.name} slams you face-first into the wall, then does it again for fun. Cuffs. A long walk.`,
      contra.length ? `Confiscated: ${contra.map((c) => ITEMS[c].name).join(', ')}.` : 'They search you and find nothing — which annoys them more. Somebody\'s boot finds your kidney on the way down the stairs.',
      `Sentence extended by ${extra} days. ${this.isLockdown() ? 'You spend the rest of the night in a concrete box.' : 'Four hours in a concrete box to think about it.'}`,
    ], () => {
      const s = this.map.spots.solitary[0];
      this.player.x = s.x * TILE + 16; this.player.y = s.y * TILE + 16;
      const tod = this.time % 1440;
      const until = tod >= 1320 ? 1440 + 355 - tod : tod < 355 ? 355 - tod : 240;
      this.skipTime(until);
      const cell = this.map.cells[(this.player.cell || 3) - 1];
      this.player.x = (cell.x + 2) * TILE + 16; this.player.y = (cell.y + 1) * TILE + 16;
      this.flags.busting = false;
      this.mood(-15);
    });
  }
  outsideAtNight() { const r = this.roomOf(this.player); return this.isLockdown() && (!r || !r.id.startsWith('cell')); }

  private grapple(tx: number, ty: number) {
    if (this.daylight() > 0.3) return this.notify('In broad daylight? The tower would see you instantly. Wait for dark.', 'warn');
    for (const s of this.searchlights) if (dist(this.player.x, this.player.y, s.cx, s.cy) < s.r * 1.3) return this.notify('The searchlight is right on you. Wait for it to sweep past.', 'warn');
    this.action('Throwing the hook', 4, () => {
      this.flags.grappled = true;
      this.escape('wall');
    }, true);
  }

  escape(route: string) {
    if (this.ended || this.scene.active) return;
    if (this.has('ledger')) this.flags.ledger_out = true;
    this.flags.escaping = true;
    // short in-engine getaway beat; its onEnd calls end(route)
    this.scene.play(getawayScene(this, route));
  }

  end(id: string) {
    if (this.ended) return;
    if (id === 'daylight') this.flags.ledger_out = true;
    this.ended = true;
    this.ui.ending(this, id);
  }
  endingData(id: string) { return ENDINGS[id]; }

  // ───────────────────────── NPC AI ─────────────────────────
  private goalFor(p: Person): { x: number; y: number; tag: string } | null {
    const t = this.time % 1440;
    const pr = this.period.id;
    const S = this.map.spots;
    const pg = this.pop.goal(p); if (pg) return pg;
    const cellSpot = () => { const c = this.map.cells[(p.cell || 1) - 1]; return { x: c.x + 1 + (p.id % 2), y: c.y + 1, tag: 'cell' }; };
    const pickSpot = (name: string) => { const arr = S[name]; if (!arr) return null; const s = arr[(p.id * 7 + Math.floor(this.time / 45)) % arr.length]; return { ...s, tag: name }; };
    if (p.kind === 'inmate') {
      const yg = this.peck.goal(p); if (yg) return yg;
      const ag = this.amb.goal(p); if (ag) return ag;
      const fg = this.uw.goal(p); if (fg) return fg;
      if (pr === 'lockdown' || pr === 'rollcall') return cellSpot();
      if (pr === 'meal') return t % 60 < 15 ? pickSpot('servingLine') : pickSpot('canteenSeat');
      if (pr === 'work') { if (p.job) return pickSpot(`job_${p.job}`) || pickSpot('library'); return pickSpot(p.id % 3 ? this.pop.floor(p) : 'library'); }
      if (pr === 'yard') { const named = NAMED.find((n) => n.key === p.key); if (named?.haunt === 'weights') return pickSpot('weights'); if (p.key === 'moss') return pickSpot('library'); if (p.key === 'wrench') return pickSpot('job_workshop'); return pickSpot(p.id % 3 === 0 ? 'track' : p.id % 3 === 1 ? 'weights' : 'yard'); }
      if (pr === 'shower') return p.id % 2 ? pickSpot('shower') : cellSpot();
      if (pr === 'free') { if (p.key === 'moss') return pickSpot('library'); if (p.key === 'wrench') return pickSpot('job_workshop'); return p.id % 2 ? pickSpot(this.pop.floor(p)) : cellSpot(); }
    }
    return null;
  }

  private updateNPC(p: Person, dt: number) {
    p.attackCd = Math.max(0, p.attackCd - dt);
    p.talkCd = Math.max(0, p.talkCd - dt);
    p.barkT = Math.max(0, p.barkT - dt);
    p.flash = Math.max(0, p.flash - dt * 3);
    if (p.ko > 0) { p.ko -= dt; if (p.ko <= 0) p.hp = 60; return; }
    if (this.riot.npc(p, dt)) return;
    if (p.talkCd > 0 && dist(p.x, p.y, this.player.x, this.player.y) < 60) { p.moving = false; return; }
    p.flashlight = p.kind === 'guard' && this.daylight() < 0.35 && (this.roomOf(p)?.indoor === false || !this.roomLightsOn(this.roomOf(p)));

    if (p.kind === 'guard') return this.updateGuard(p, dt);
    if (p.kind === 'staff') this.staffWitness(p);

    if (p.hostile) {
      const d = dist(p.x, p.y, this.player.x, this.player.y);
      if (this.player.ko > 0) { p.hostile = false; return; }
      if (d > 26) this.steer(p, this.player.x, this.player.y, dt, 1.3);
      else { p.moving = false; p.dir = Math.atan2(this.player.y - p.y, this.player.x - p.x); if (p.attackCd <= 0 && this.rng.chance(dt * 3.7)) this.punch(p); } // ~0.28 s to swing, whatever the frame rate (was 6% a frame)
      if (d > 500) { p.hostile = p.key === 'brick'; }
      return;
    }
    if (p.key === 'calloway' || p.key === 'okafor' || p.key === 'hank') {
      const post = p.post!;
      const t = this.time % 1440;
      let gx = post.x, gy = post.y;
      if (p.key === 'calloway' && t > 600 && t < 660) { gx = 50; gy = 24; }
      if (p.key === 'calloway' && (t < 420 || t > 1260)) { p.hidden = false; gx = 79; gy = 12; }
      this.walkTo(p, gx, gy, dt);
      return;
    }
    // sleep
    if (this.period.id === 'lockdown' && this.inOwnCell(p)) {
      const cell = this.map.cells[(p.cell || 1) - 1];
      const tx = cell.x, ty = cell.y + (p.id % 2);
      p.sleeping = true; p.x = tx * TILE + 16; p.y = ty * TILE + 24; p.moving = false; return;
    }
    if (p.sleeping) { // step down off the bunk: sleepers lie on the (solid) bunk tile and used to wake up wedged in it, stuck all day
      p.sleeping = false;
      const c = p.cell ? this.map.cells[p.cell - 1] : null;
      if (c) { p.x = (c.x + 1 + (p.id % 2)) * TILE + 16; p.y = (c.y + 1) * TILE + 16; p.path = []; }
    }
    const goal = this.goalFor(p);
    p.goalTag = goal?.tag; // lets the renderer pose NPCs at their schedule spot (eating, lifting, working)
    if (goal) this.walkTo(p, goal.x, goal.y, dt);
    if (!p.moving) {
      p.idle -= dt;
      if (p.idle <= 0) { p.idle = this.rng.range(3, 9); p.dir += this.rng.range(-1, 1); if (this.rng.chance(0.04) && dist(p.x, p.y, this.player.x, this.player.y) < 160) { p.bark = this.rng.pick(INMATE_BARKS); p.barkT = 3.5; } }
    }
  }

  private walkTo(p: Person, gx: number, gy: number, dt: number, speedMul = 1) {
    const tx = Math.floor(p.x / TILE), ty = Math.floor(p.y / TILE);
    if (tx === gx && ty === gy) { p.moving = false; p.path = []; return true; }
    p.repath -= dt;
    if (!p.goal || p.goal.x !== gx || p.goal.y !== gy || (p.path.length === 0 && p.repath <= 0) || p.stuck > 1.2) {
      if (!this.pop.pathOK()) { p.repath = 0; if (!p.path.length) { p.moving = false; return false; } } // over this frame's A* budget: keep the old path a frame longer
      else {
      p.goal = { x: gx, y: gy }; p.stuck = 0; p.repath = 1.5 + Math.random();
      p.path = findPath(tx, ty, gx, gy, this.passableFor(p)) || [];
      }
    }
    if (!p.path.length) { p.moving = false; return false; }
    const n = p.path[0];
    const nx = n.x * TILE + 16, ny = n.y * TILE + 20;
    if (dist(p.x, p.y, nx, ny) < 6) { p.path.shift(); return false; }
    this.steer(p, nx, ny, dt, speedMul);
    return false;
  }

  private steer(p: Person, x: number, y: number, dt: number, mul = 1) {
    const a = Math.atan2(y - p.y, x - p.x);
    const sp = p.speed * mul;
    const ox = p.x, oy = p.y;
    // light separation from others
    let sx = 0, sy = 0;
    for (const o of this.people) { if (o === p || o.hidden || o.sleeping) continue; const d = dist(o.x, o.y, p.x, p.y); if (d < 14 && d > 0.1) { sx += (p.x - o.x) / d; sy += (p.y - o.y) / d; } }
    this.moveBy(p, (Math.cos(a) * sp + sx * 20) * dt, (Math.sin(a) * sp + sy * 20) * dt);
    p.dir = a; p.moving = true; p.walk += dt * 9 * mul;
    const moved = dist(ox, oy, p.x, p.y);
    if (moved < sp * dt * 0.2) p.stuck += dt; else p.stuck = Math.max(0, p.stuck - dt);
  }

  /** Is the player doing something a guard would care about? 0 = no, else severity multiplier */
  suspicion(g: Person): number {
    const pl = this.player;
    if (pl.ko > 0 || this.flags.busting || this.scene.active) return 0;
    if (this.uw.guards.blind(g)) return 0;
    const d = dist(g.x, g.y, pl.x, pl.y);
    const close = d < 2.4 * TILE;
    const r = this.roomOf(pl);
    const illegal = (this.flags.illegalUntil || 0) > performance.now();
    if (illegal) return this.disguised && !close ? 0.6 : 2.5;
    if (this.disguised) return close ? 0.35 * (1 - this.stats.cha / 150) : 0;
    if (r?.restricted) return 2.4; // a man in a staff area is the first thing a screw notices
    if (this.isLockdown() && !(r && r.id === `cell${pl.cell}`)) return 1.6;
    // out of your cell during a count: the missed count is the infraction; guards shout you home rather than chase (see Guide)
    if (this.hasHostileFight()) return 0.8;
    return 0;
  }
  private hasHostileFight() { return this.people.some((p) => p.hostile && !p.hidden && dist(p.x, p.y, this.player.x, this.player.y) < 50); }

  private canSee(g: Person, x: number, y: number) {
    const d = dist(g.x, g.y - 12, x, y - 12);
    const light = this.lightAt(x, y);
    const range = (g.flashlight ? 6.5 : 3 + 6 * light) * TILE;
    if (d > range) return false;
    if (d > 30 && Math.abs(angleDiff(g.dir, Math.atan2(y - g.y, x - g.x))) > 1.0) return false;
    return this.los(g.x, g.y - 12, x, y - 12);
  }

  private updateGuard(g: Person, dt: number) {
    const pl = this.player;
    const sus = this.suspicion(g);
    const sees = sus > 0 && this.canSee(g, pl.x, pl.y);
    g.seesPlayer = sees;
    if (sees) {
      g.alert = clamp(g.alert + dt * 0.3 * sus * (dist(g.x, g.y, pl.x, pl.y) < 70 ? 1.5 : 1), 0, 1);
      g.lastSeen = { x: pl.x, y: pl.y }; g.lostT = 0;
      if (g.alert > 0.35 && g.gstate !== 'chase') { g.gstate = 'investigate'; if (g.barkT <= 0) { g.bark = this.isLockdown() ? 'Who\'s there?!' : 'Hey! You!'; g.barkT = 2; } }
      if (g.alert >= 1 && g.gstate !== 'chase') { g.gstate = 'chase'; g.idle = 1.2; g.bark = 'STOP RIGHT THERE, MOTHERFUCKER!'; g.barkT = 2.5; this.alarm = 3; this.notify(`${g.name} is chasing you!`, 'bad'); }
    } else {
      g.alert = clamp(g.alert - dt * 0.18, 0, 1);
      g.lostT += dt;
    }
    // searchlights at night detect intruders outside
    if (this.daylight() < 0.4 && this.roomOf(pl)?.indoor === false && !this.disguised) {
      for (const s of this.searchlights) if (dist(pl.x, pl.y, s.cx, s.cy) < s.r && g.gstate !== 'chase' && dist(g.x, g.y, pl.x, pl.y) < 30 * TILE) {
        g.gstate = 'investigate'; g.lastSeen = { x: pl.x, y: pl.y }; g.alert = Math.max(g.alert, 0.6);
        if (this.alarm <= 0) { this.alarm = 3; this.notify('Caught in the searchlight!', 'bad'); }
      }
    }
    const gtx = (x: number) => Math.floor(x / TILE);
    switch (g.gstate) {
      case 'chase': {
        const tgt = sees ? pl : g.lastSeen;
        if (!tgt) { g.gstate = 'patrol'; break; }
        g.idle -= dt;
        if (g.idle > 0) { g.dir = Math.atan2(pl.y - g.y, pl.x - g.x); g.moving = false; break; } // reaction time: a chance to run
        if (dist(g.x, g.y, pl.x, pl.y) < 20 && !this.flags.busting) { this.bust(g); break; }
        if (g.lostT > 7) { g.gstate = 'investigate'; break; }
        if (sees && dist(g.x, g.y, pl.x, pl.y) < 60) this.steer(g, pl.x, pl.y, dt, 1.75);
        else this.walkTo(g, gtx(tgt.x), gtx(tgt.y), dt, 1.75);
        break;
      }
      case 'investigate': {
        if (!g.lastSeen) { g.gstate = 'patrol'; break; }
        const arrived = this.walkTo(g, gtx(g.lastSeen.x), gtx(g.lastSeen.y), dt, 1.1);
        if (arrived || g.lostT > 10) { g.dir += dt * 2; if (g.lostT > 5 && g.alert < 0.3) { g.gstate = g.key === 'pell' ? 'post' : 'patrol'; g.lastSeen = undefined; } }
        break;
      }
      case 'post': {
        const post = g.post || { x: 50, y: 24 };
        if (this.walkTo(g, post.x, post.y, dt)) { g.idle -= dt; if (g.idle < 0) { g.idle = this.rng.range(2, 6); g.dir = this.rng.range(0, Math.PI * 2); } }
        break;
      }
      default: {
        if (this.amb.guard(g, dt)) break;
        const r = g.route; if (!r || !r.length) break;
        const wp = r[g.routeI % r.length];
        if (this.walkTo(g, wp.x, wp.y, dt) || (g.path.length === 0 && g.stuck > 0.5)) { g.routeI++; g.idle = this.rng.range(0.5, 2); }
        if (!g.moving && this.rng.chance(0.002) && dist(g.x, g.y, pl.x, pl.y) < 140) { g.bark = this.rng.pick(GUARD_BARKS); g.barkT = 2.5; }
      }
    }
  }

  // ───────────────────────── save / load ─────────────────────────
  serialize() {
    return {
      v: 1, seed: this.seed, profile: this.profile, day: this.day, time: this.time, money: this.money, stats: this.stats, needs: this.needs, heat: this.heat,
      sentence: this.sentence, infractions: this.infractions, inv: this.inv, stash: this.stash, flags: this.flags, rels: this.rels, ground: this.ground,
      plans: [...this.plans], dig: this.dig, job: this.player.job, px: this.player.x, py: this.player.y, cut: [...this.cutFence], hp: this.player.hp,
      fx: this.uw.save(), yd: { hoops: this.hoops.save(), peck: this.peck.save() }, pop: this.pop.save(),
      rk: this.riot.save(),
    };
  }
  private load(s: any) {
    Object.assign(this, { day: s.day, time: s.time, money: s.money, stats: s.stats, needs: s.needs, heat: s.heat, sentence: s.sentence, infractions: s.infractions, inv: s.inv, stash: s.stash, flags: s.flags, rels: s.rels, dig: s.dig });
    this.flags.busting = false; delete this.flags.dead;
    this.ground = Array.isArray(s.ground) ? s.ground : [];
    this.plans = new Set(s.plans); this.cutFence = new Set(s.cut || []);
    this.player.job = s.job; this.player.x = s.px; this.player.y = s.py; this.player.hp = s.hp ?? 100;
    this.lastMinute = Math.floor(this.time);
    this.period = periodAt(this.time);
    if (this.flags.jonah_taken) { const j = this.npc('jonah'); if (j) { j.hidden = true; j.x = -999; } }
    if (this.flags.viktor_deal === 'refused' && !this.flags.brick_settled) this.makeHostile('brick');
    this.flags.busting = false;
    this.uw.load(s.fx);
    this.riot.load(s.rk);
    this.hoops.load(s.yd?.hoops); this.peck.load(s.yd?.peck);
    this.pop.load(s.pop);
  }
  autosave(label = 'Autosave') { if (!this.ended && writeSave('auto', this.serialize(), label)) cue('save'); }
  /** why a manual save isn't allowed right now, or null if it is */
  saveBlocked(): string | null {
    if (this.ended) return 'The game is over.';
    if (this.scene.active) return 'Can\'t save during a scene.';
    if (this.riot?.active()) return 'Can\'t save during a riot.';
    if (this.alarm > 0 || this.flags.busting || this.people.some((g) => g.kind === 'guard' && g.gstate === 'chase')) return 'Can\'t save while guards are after you.';
    if (this.player.ko > 0) return 'Can\'t save while you\'re out cold.';
    return null;
  }
  saveTo(slot: SlotId): boolean { if (this.saveBlocked()) return false; const ok = writeSave(slot, this.serialize(), 'Manual save'); if (ok) cue('save'); return ok; }
  /** game over. Other systems (riots, hits, executions) call this with a short cause: "stabbed in the shower". */
  die(cause: string) {
    if (this.ended) return;
    this.ended = true; this.flags.dead = cause;
    const p = this.player; p.hp = 0; p.ko = 1e9; p.sleeping = false;
    this.ui.gameOver(this, cause);
  }
  killPlayer(cause: string) { this.die(cause); }
}
