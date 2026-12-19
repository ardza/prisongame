// Greywater — the living prison: gangs, corrupt guards, informants, the cigarette economy and daily events.
// One facade (`Underworld`) is constructed by Game and called from a handful of one-line hooks.
import type { Game } from './game';
import type { Person } from './person';
import { FACTIONS, FIDS, FID, SNITCH_BARKS, NEW_FISH_BARKS, BRAWL_BARKS, MEMBER_TALK } from '../data/factions';
import { ITEMS } from '../data/items';
import { TILE } from '../world/map';
import { makePerson } from './person';
import { FIRST, LAST, NICKS } from '../data/characters';
import { dist, clamp } from '../core/util';
import { GuardDesk, Service } from './guards';
import { Economy } from './economy';
import { Events } from './events';
import { Initiations, InitState } from './initiation';
import { Crew, CrewState, freshCrew, pkey } from './crew';
import '../data/dialogue_factions';

export type JobKind = 'deliver' | 'collect' | 'hit' | 'lookout' | 'supply';
export interface Job { fid: FID; kind: JobKind; day: number; target?: string; targetName?: string; progress: number; done?: boolean; text: string }
export interface Intel { id: string; fid: FID; kind: 'brawl' | 'stash' | 'drop' | 'pills'; text: string; day: number }

export interface UWState {
  stand: Record<FID, number>;
  joined: FID | null; joinDay: number; inked: FID[];
  init: InitState | null;
  initFail: Partial<Record<FID, number>>;
  job: Job | null; jobDay: Partial<Record<FID, number>>;
  snitch: number; informed: { fid: FID; day: number; leak: number }[]; intel: Intel[]; usedIntel: string[];
  debt: { fid: FID; owed: number; due: number; strikes: number } | null;
  hit: { fid: FID; why: string } | null;
  hassle: Partial<Record<FID, number>>; // day until which this faction leaves you alone
  guards: Record<string, { know: 'unknown' | 'rumoured' | 'known'; blindUntil: number; noFriskUntil: number; tipUntil: number; readDay: number }>;
  deliveries: { item: string; day: number; by: string }[];
  shakePlan: boolean | null;
  events: { day: number; list: { id: string; at: number; done?: boolean }[] };
  fish: number; letterI: number; lastMail: number; visitDay: number;
  shock: Record<FID, number>; prevMult: Record<string, number>;
  gamble: { day: number; hands: number; net: number };
  seen: Record<string, boolean>;
  sentenceOff: number; foughtDay: number; brickCalmDay: number;
  log: { day: number; text: string }[];
  crew: CrewState;
}

const fresh = (): UWState => ({
  stand: { table: 0, pier: -5, count: 0 }, joined: null, joinDay: 0, inked: [], init: null, initFail: {},
  job: null, jobDay: {}, snitch: 0, informed: [], intel: [], usedIntel: [], debt: null, hit: null, hassle: {}, guards: {},
  deliveries: [], shakePlan: null, events: { day: 0, list: [] }, fish: 0, letterI: 0, lastMail: 0, visitDay: 0,
  shock: { table: 0, pier: 0, count: 0 }, prevMult: {}, gamble: { day: 0, hands: 0, net: 0 }, seen: {},
  sentenceOff: 0, foughtDay: 0, brickCalmDay: 0, log: [], crew: freshCrew(),
});

/** Runtime-only world state (not saved): ongoing scenes in the yard. */
interface Approach { pid: number; fid: FID; kind: 'extort' | 'hit' | 'recruit'; t: number; waited: number; spoke?: boolean }
interface Brawl { a: FID; b: FID; fighters: Person[]; foe: Map<number, Person>; t: number; guardsSent: boolean; cx: number; cy: number; over?: boolean }
interface Drop { x: number; y: number; land: number; fid: FID; runner?: Person; guard?: Person; seenAt: number; t: number }

export class Underworld {
  s: UWState = fresh();
  members = new Map<number, FID>();
  cur: Person | null = null;
  res = ''; svc: Service | null = null; item = '';
  guards: GuardDesk; eco: Economy; ev: Events;
  /** initiations that play out in the world (src/game/initiation.ts) and your own crew (src/game/crew.ts) */
  ini: Initiations; crew: Crew;
  blackout = false; yardClosed = false;
  approach: Approach | null = null;
  brawl: Brawl | null = null;
  drop: Drop | null = null;
  solitary = new Set<number>();
  fishP: Person[] = [];
  report: { at: number; by: string } | null = null;
  private tick = 0; private barkT = 6; private lastIllegal = 0; private protectT = 0;
  private turfT = 0;
  private baseSpeed = new Map<number, number>();

  constructor(public g: Game) {
    this.guards = new GuardDesk(this);
    this.eco = new Economy(this);
    this.ev = new Events(this);
    this.ini = new Initiations(this);
    this.crew = new Crew(this);
    this.assign();
  }

  // ───────────────────────── setup ─────────────────────────
  private assign() {
    const g = this.g;
    const lead: Record<string, FID> = { viktor: 'table', brick: 'table', clerk: 'table', gaff: 'pier', sol: 'count' };
    // generic inmates by cell: the block is geographically split, like a real tier.
    // Most of the block is unaffiliated: crews are a loud minority (9 of 21 with leaders), not the whole prison.
    const plan: Record<number, (FID | null)[]> = { 2: ['count', null], 4: [null, null], 5: [null], 6: ['pier', null], 7: ['pier', null], 8: [null], 9: ['table', null], 11: [null] };
    const seen: Record<number, number> = {};
    for (const p of g.people) {
      if (p.kind !== 'inmate') continue;
      let f: FID | null = null;
      if (p.key) f = lead[p.key] || null;
      else if (p.cell) { const i = seen[p.cell] || 0; seen[p.cell] = i + 1; f = plan[p.cell]?.[i] ?? null; }
      if (f) { this.members.set(p.id, f); p.ap = { ...p.ap, accent: FACTIONS[f].accent, ink: f }; }
    }
    // two new fish wait off-island until their ferry comes in
    for (let i = 0; i < 2; i++) {
      const ap = { skin: g.pick(['#e8b994', '#b07a4f', '#d29b6c', '#5e3b25']), hairStyle: g.rng.int(0, 3), hairColor: g.pick(['#141210', '#3b2516', '#a0693a']), facial: 0, build: g.rng.int(0, 1), mark: 0, outfit: 'inmate' as const, number: String(g.rng.int(41000, 41999)) };
      const f = makePerson({ name: `${g.pick(FIRST)} ${g.pick(LAST)}`, nick: undefined, kind: 'inmate', ap, x: 74 * TILE + 16, y: 24 * TILE + 16, cell: i ? 4 : 6, speed: 58, hidden: true });
      f.x = -999; this.fishP.push(f); g.people.push(f);
    }
    for (const p of g.people) if (p.kind === 'guard') this.guards.ensure(p);
  }

  /** Put an inmate in a crew (ink + accent). Used by Population for Block B and ferry arrivals. */
  enlist(p: Person, f: FID) { this.members.set(p.id, f); p.ap = { ...p.ap, accent: FACTIONS[f].accent, ink: f }; }

  // ───────────────────────── queries ─────────────────────────
  fidOf(p: Person | null | undefined): FID | null { return p ? this.members.get(p.id) || null : null; }
  stand(f: FID) { return this.s.stand[f]; }
  memberList(f: FID) { return this.g.people.filter((p) => this.members.get(p.id) === f); }
  tod() { return this.g.time % 1440; }
  nameOf(p: Person) { return p.nick || p.name.split(' ')[0]; }
  available(p: Person) { return !p.hidden && p.ko <= 0 && !p.sleeping && !this.solitary.has(p.id) && !p.hostile; }
  log(text: string) { this.s.log.unshift({ day: this.g.day, text }); if (this.s.log.length > 30) this.s.log.length = 30; }

  standingWord(f: FID) {
    const v = this.s.stand[f];
    if (this.s.joined === f) return 'Member';
    if (this.s.init?.fid === f) return 'Initiation';
    return v >= 50 ? 'Trusted' : v >= 20 ? 'Friendly' : v > -20 ? 'Neutral' : v > -50 ? 'Disliked' : 'Enemy';
  }

  adjust(f: FID, d: number, why = '', quiet = false) {
    const before = this.s.stand[f];
    this.s.stand[f] = clamp(before + d, -100, 100);
    if (this.s.joined === f && this.s.stand[f] < 0) this.leave(f, 'Your crew has had enough of you.');
    if (!quiet && Math.abs(d) >= 3) this.g.notify(`${FACTIONS[f].name} ${d > 0 ? '+' : ''}${Math.round(d)}${why ? ` — ${why}` : ''}`, d > 0 ? 'good' : 'warn');
  }

  // ───────────────────────── hooks called by Game ─────────────────────────
  tag(p: Person) {
    const f = this.fidOf(p);
    if (p.kind === 'guard') { const k = this.guards.knowWord(p); return k ? ` · ${k}` : ''; }
    if (this.approach?.pid === p.id) return ' · wants a word';
    if (this.s.job?.target && p.name === this.s.job.target) return ' · your errand';
    if (this.s.init?.who && pkey(p) === this.s.init.who) return ' · your initiation';
    if (this.crew.isMember(p)) return ` · ${this.crew.s.initials}`;
    if (this.crew.inCircle(p)) return ' · rides with you';
    return f ? ` · ${FACTIONS[f].name}` : '';
  }

  goal(p: Person): { x: number; y: number; tag: string } | null {
    const g = this.g;
    if (this.solitary.has(p.id)) { const s = g.map.spots.solitary[p.id % g.map.spots.solitary.length]; return { ...s, tag: 'solitary' }; }
    const held = this.ini.holds.get(p.id); if (held) return held;
    const pr = g.period.id;
    if (pr === 'lockdown' || pr === 'rollcall') return null;
    const tile = (o: { x: number; y: number }) => ({ x: Math.floor(o.x / TILE), y: Math.floor(o.y / TILE), tag: 'uw' });
    if (this.brawl && !this.brawl.over) {
      const foe = this.brawl.foe.get(p.id);
      // attackers charge across the yard; defenders hold their ground until the fight reaches them
      if (foe && foe.ko <= 0 && !this.solitary.has(foe.id) && (this.fidOf(p) === this.brawl.a || dist(p.x, p.y, foe.x, foe.y) < 170)) return tile(foe);
      if (foe) { p.dir = Math.atan2(foe.y - p.y, foe.x - p.x); return { x: Math.floor(p.x / TILE), y: Math.floor(p.y / TILE), tag: 'hold' }; }
    }
    if (this.approach?.pid === p.id) return tile(g.player);
    if (this.drop && this.drop.runner === p) return { x: Math.floor(this.drop.x / TILE), y: Math.floor(this.drop.y / TILE), tag: 'uw' };
    const f = this.fidOf(p);
    const t = this.tod();
    const pickT = (arr: [number, number][]) => { const s = arr[(p.id * 5 + Math.floor(g.time / 50)) % arr.length]; return { x: s[0], y: s[1], tag: 'turf' }; };
    if (pr === 'yard' && this.yardClosed) { if (f) return pickT(FACTIONS[f].turf.free); const bf = g.map.spots[g.pop ? g.pop.floor(p) : 'blockFloor']; const s = bf[p.id % bf.length]; return { ...s, tag: 'inside' }; }
    if (!f || p.key === 'moss' || p.key === 'wrench' || p.key === 'jonah') return null;
    if (pr === 'yard') return pickT(FACTIONS[f].turf.yard);
    if (pr === 'free') return pickT(FACTIONS[f].turf.free);
    if (pr === 'meal' && t % 60 >= 15) return pickT(FACTIONS[f].turf.canteen);
    return null;
  }

  afterSchedule() { if (this.yardClosed) for (const d of this.g.map.doors) if (d.lock === 'yard') d.locked = true; }

  /** Talk routing: returns true when this module handled the conversation. */
  talk(npc: Person): boolean {
    const g = this.g;
    this.cur = npc;
    if (npc.kind === 'guard') { if (npc.key) return false; g.ui.dialogue(g, npc, 'fx_guard'); return true; }
    if (npc.kind !== 'inmate' || npc.key) return false;
    if (this.ini.talk(npc)) return true;
    if (this.approach?.pid === npc.id) { this.approach.spoke = true; g.ui.dialogue(g, npc, this.approach.kind === 'recruit' && this.crew.s.shake ? 'cr_shake' : 'fx_extort'); return true; }
    const j = this.s.job;
    if (j && !j.done && j.target === npc.name && (j.kind === 'deliver' || j.kind === 'collect')) { g.ui.dialogue(g, npc, 'fx_errand'); return true; }
    if (this.fishP.includes(npc)) { g.ui.dialogue(g, npc, 'fx_fish'); return true; }
    if (this.fidOf(npc)) { g.ui.dialogue(g, npc, 'fx_member'); return true; }
    if (this.crew.talk(npc)) return true;
    if (g.rng.chance(0.45)) { g.ui.dialogue(g, npc, 'fx_rumour'); return true; }
    return false;
  }

  onPlayerHit(t: Person) {
    const g = this.g;
    this.s.foughtDay = g.day;
    if (this.ini.onPlayerHit(t)) return;
    const f = this.fidOf(t);
    if (!f) return;
    if (this.approach?.pid === t.id && !t.hostile) { t.hostile = true; this.approach = null; }
    if (this.brawl && this.brawl.fighters.includes(t)) {
      if (this.s.joined && this.s.joined !== f) this.adjust(this.s.joined, 1, '', true);
      this.adjust(f, -2, '', true); return;
    }
    if (!t.hostile && this.s.joined === f) this.adjust(f, -6, 'you hit your own');
    else if (!t.hostile) this.adjust(f, -4, `you hit one of theirs`);
  }

  onKO(p: Person, by: Person) {
    const g = this.g;
    if (this.ini.onKO(p, by)) return;
    this.crew.onKO(p, by);
    if (p === g.player) {
      const f = this.fidOf(by);
      if (f && this.s.debt?.fid === f && this.s.debt.strikes >= 2) { this.s.debt.owed = Math.ceil(this.s.debt.owed / 2); this.s.debt.strikes = 1; this.s.debt.due = g.day + 2; g.notify(`"Consider that the interest." Brick wipes his knuckles on your shirt. Your debt to the Clerk is now $${this.s.debt.owed}.`, 'bad'); this.log('Got beaten over the Clerk\'s money.'); }
      if (this.approach?.pid === by.id) this.approach = null;
      if (f === 'pier' && this.eco.packs() + g.money > 0) { const took = this.eco.packs() >= 2 ? (this.eco.takePacks(2), '2 packs') : (g.money = Math.max(0, g.money - 10), '$10'); g.notify(`While you were out, the Dock Boys took their tax anyway: ${took}.`, 'bad'); }
      if (this.s.hit) { this.s.hit = null; }
      return;
    }
    const f = this.fidOf(p);
    if (by === g.player && f) {
      const j = this.s.job;
      if (j && !j.done && j.kind === 'hit' && f === (j.fid === 'pier' ? 'table' : 'pier')) { j.done = true; g.notify('Job done. Go and get paid.', 'good'); }
      if (j && !j.done && j.kind === 'collect' && j.target === p.name) { j.progress = 1; g.notify(`${this.nameOf(p)} is down. Take what he owes — talk to him when he comes round.`, 'warn'); }
      if (!this.brawl?.fighters.includes(p)) {
        this.adjust(f, this.s.joined === f ? -15 : -8, `you put ${this.nameOf(p)} on the ground`);
        for (const r of FACTIONS[f].rivals) this.adjust(r, 4, '', true);
      }
      if (this.approach?.pid === p.id) { this.approach = null; this.s.hassle[f] = g.day + 4; g.notify('Word gets around: you don\'t pay, you hit back. The Dock Boys will leave you be for a while.'); }
      if (p.key === 'brick') this.adjust('table', 5, 'Viktor respects a result', true);
    }
  }

  /** A world interaction at tile (tx,ty) — returns a prompt or null. */
  interact(tx: number, ty: number): { label: string; fn: () => void } | null {
    const g = this.g;
    const d = this.drop;
    if (d && d.land <= g.time && Math.abs(Math.floor(d.x / TILE) - tx) <= 1 && Math.abs(Math.floor(d.y / TILE) - ty) <= 1) {
      return { label: 'Grab the drop bag', fn: () => g.action('Grabbing the bag', 1.4, () => this.ev.takeDrop(), true) };
    }
    if (this.ev.visitOpen() && tx >= 73 && tx <= 75 && ty >= 25 && ty <= 26) return { label: 'Report for your visit', fn: () => this.ev.visit() };
    return null;
  }

  objInteract(o: { kind: string; x: number; y: number; label?: string }): { label: string; fn: () => void } | null {
    const g = this.g;
    if (o.kind === 'table' && !o.label && o.y < 22 && o.x >= 44 && o.x < 57) {
      const pr = g.period.id;
      if (o.x === 45 && o.y === 12) {
        if (pr === 'free' || (pr === 'meal' && this.tod() >= 1080)) return { label: 'Sit in on the card game (Over/Under)', fn: () => this.eco.openGamble() };
        return { label: 'Card table', fn: () => g.notify('The Syndicate\'s card game runs after dinner — 18:00 to 21:30.') };
      }
    }
    return null;
  }

  use(id: string) {
    const g = this.g;
    if (id === 'dropbag') { g.take('dropbag'); const got = [g.pick(['cigs', 'cigs', 'hooch', 'meds']), g.pick(['magazine', 'file', 'cigs', 'chocolate', 'tape'])]; for (const i of got) g.give(i); g.notify(`Inside the sweatshirt: ${got.map((i) => ITEMS[i].name).join(' and ')}.`, 'good'); return true; }
    if (id === 'cards') { g.mood(3); g.notify('You shuffle the deck until your hands stop thinking. Mood +3.'); return true; }
    if (id === 'parcel') { g.notify('You turn it over in your hands. Heavy. Something metal. You don\'t open it.'); return true; }
    return false;
  }

  // ───────────────────────── per-frame ─────────────────────────
  update(dt: number) {
    const g = this.g;
    this.tick += dt;
    this.updateBrawl(dt);
    this.updateApproach(dt);
    this.ini.update(dt);
    this.crew.update(dt);
    this.ev.updateDrop(dt);
    // protection, snitch-watch and barks a few times a second
    this.protectT -= dt;
    if (this.protectT <= 0) { this.protectT = 0.4; this.protect(); this.snitchWatch(); this.guards.harass(); this.trackTurf(0.4); }
    this.barkT -= dt;
    if (this.barkT <= 0) { this.barkT = g.rng.range(5, 10); this.ambientBark(); }
    if (this.report && g.time >= this.report.at) { g.addHeat(10); g.notify(`${this.report.by} talked to the guards about what you were doing. Heat +10.`, 'bad'); this.log(`${this.report.by} snitched on you.`); this.report = null; }
    this.ev.update(dt);
  }

  private protect() {
    const g = this.g, pl = g.player, j = this.s.joined;
    if (!j) return;
    for (const h of g.people) {
      if (!h.hostile || h.hidden || h.ko > 0) continue;
      if (this.fidOf(h) === j) { h.hostile = false; continue; }
      if (dist(h.x, h.y, pl.x, pl.y) > 140) continue;
      if (h.key === 'brick' && this.s.brickCalmDay === g.day) continue;
      const ally = this.memberList(j).find((m) => m !== h && this.available(m) && dist(m.x, m.y, pl.x, pl.y) < 300);
      if (!ally) continue;
      h.hostile = false; h.bark = g.pick(['Fine. Another time, motherfucker.', 'Yeah, yeah.', 'This isn\'t over.']); h.barkT = 3;
      ally.bark = j === 'count' ? 'Not here. Not today. Walk the fuck on.' : j === 'pier' ? 'He\'s a Dock Boy. You want all of us?' : 'He runs with the Syndicate. Think hard.'; ally.barkT = 3.5;
      ally.dir = Math.atan2(h.y - ally.y, h.x - ally.x);
      if (h.key === 'brick') this.s.brickCalmDay = g.day;
      const hf = this.fidOf(h); if (hf) this.adjust(hf, -2, '', true);
      g.notify(`${this.nameOf(ally)} stepped in. ${FACTIONS[j].name} looks after its own.`, 'good');
      this.log(`${this.nameOf(ally)} stopped ${this.nameOf(h)} from coming at you.`);
    }
  }

  private snitchWatch() {
    const g = this.g, pl = g.player;
    const ill = g.flags.illegalUntil || 0;
    if (ill <= performance.now() || ill === this.lastIllegal) return;
    this.lastIllegal = ill;
    if (this.report || g.flags[`snitched_${g.day}`]) return;
    for (const p of g.people) {
      if (p.kind !== 'inmate' || p === pl || !this.available(p) || p.key === 'jonah' || p.key === 'moss') continue;
      if (dist(p.x, p.y, pl.x, pl.y) > 170 || !g.los(p.x, p.y - 12, pl.x, pl.y - 12)) continue;
      const f = this.fidOf(p);
      let ch = f ? (this.s.joined === f ? 0 : this.s.stand[f] < -15 ? 0.3 : 0.03) : 0.05;
      if (this.s.snitch > 0 && this.s.joined !== f) ch += 0.1;
      if (!g.rng.chance(ch)) continue;
      g.flags[`snitched_${g.day}`] = true;
      this.report = { at: g.time + g.rng.range(20, 60), by: p.nick || p.name };
      p.bark = g.pick(['Hm.', '...', 'Interesting.']); p.barkT = 2;
      return;
    }
  }

  private ambientBark() {
    const g = this.g, pl = g.player;
    const near = g.people.filter((p) => p.kind === 'inmate' && this.available(p) && p.barkT <= 0 && dist(p.x, p.y, pl.x, pl.y) < 190);
    if (!near.length) return;
    const p = g.pick(near);
    const f = this.fidOf(p);
    if (this.s.snitch > 0 && this.s.joined !== f && g.rng.chance(0.35)) { p.bark = g.pick(SNITCH_BARKS); p.barkT = 3; return; }
    if (!f) return;
    const F = FACTIONS[f], v = this.s.stand[f];
    let pool = F.barks.ambient;
    if (this.s.joined === f) pool = F.barks.member.concat(F.barks.ambient);
    else if (this.s.debt?.fid === f && this.s.debt.strikes > 0) pool = F.barks.hostile;
    else if (v <= -30) pool = F.barks.hostile;
    else if (v < -5) pool = F.barks.cold.concat(F.barks.ambient);
    else if (v >= 25) pool = F.barks.friendly.concat(F.barks.ambient);
    p.bark = g.pick(pool); p.barkT = 3.5;
    p.dir = Math.atan2(pl.y - p.y, pl.x - p.x);
  }

  private trackTurf(dt: number) {
    const j = this.s.job, g = this.g;
    if (!j || j.done || j.kind !== 'lookout' || g.period.id !== 'yard') return;
    const spots = FACTIONS[j.fid].turf.yard;
    const tx = g.player.x / TILE, ty = g.player.y / TILE;
    if (spots.some(([x, y]) => Math.abs(x - tx) < 4 && Math.abs(y - ty) < 4)) {
      this.turfT += dt * 1.2; // game minutes
      j.progress = Math.min(30, this.turfT);
      if (j.progress >= 30) { j.done = true; g.notify('Lookout done. Nobody came. That\'s the point. Go and get paid.', 'good'); }
    }
  }

  // ───────────────────────── approaches (extortion, hits) ─────────────────────────
  startApproach(f: FID, kind: Approach['kind']) {
    const g = this.g, pl = g.player;
    const cands = this.memberList(f).filter((m) => !m.key && this.available(m) && dist(m.x, m.y, pl.x, pl.y) < 900);
    if (!cands.length) return false;
    cands.sort((a, b) => dist(a.x, a.y, pl.x, pl.y) - dist(b.x, b.y, pl.x, pl.y));
    const p = cands[0];
    this.approach = { pid: p.id, fid: f, kind, t: 0, waited: 0 };
    if (kind === 'hit') { if (this.s.hit?.why === 'crew') this.crew.armed(p); p.hostile = true; p.bark = this.s.hit?.why === 'snitch' ? 'Rat!' : 'You know what this is. Hands up, bitch.'; p.barkT = 3; g.notify(`Someone from ${FACTIONS[f].name} is coming for you. ${this.s.joined ? 'Stay near your crew.' : 'Fight, run, or find a guard.'}`, 'bad'); this.approach = null; this.s.hit = null; }
    else g.notify(kind === 'extort' ? `One of ${FACTIONS[f].name}'s boys is heading your way.` : 'Someone\'s heading your way.', 'warn');
    return true;
  }

  private updateApproach(dt: number) {
    const a = this.approach, g = this.g;
    if (!a) return;
    const p = g.people.find((x) => x.id === a.pid);
    if (!p || !this.available(p) || g.isLockdown() || g.period.id === 'rollcall') { this.approach = null; return; }
    a.t += dt;
    const d = dist(p.x, p.y, g.player.x, g.player.y);
    if (d < 46) {
      p.talkCd = Math.max(p.talkCd, 0.5);
      p.dir = Math.atan2(g.player.y - p.y, g.player.x - p.x);
      if (!a.spoke && a.waited === 0) { p.bark = a.kind === 'extort' ? g.pick(['Hold up, fish.', 'Hey. New guy. A word.', 'Where you going? Talk to me.']) : 'Got a minute?'; p.barkT = 3; }
      a.waited += dt;
    }
    if (a.t > 70 && !a.spoke) {
      p.bark = g.pick(['Walk away, then. We\'ll remember your face. Enjoy it while it\'s still that shape.', 'Next time, fish.', 'Your choice.']); p.barkT = 3;
      this.adjust(a.fid, -2, '', true);
      this.s.hassle[a.fid] = g.day + 2;
      this.approach = null;
    }
  }

  payTax() {
    const g = this.g;
    this.s.hassle.pier = g.day + 6; this.approach = null;
    this.adjust('pier', 3, 'you paid the tax');
    this.log('Paid the Dock Boys\' tax.');
  }

  // ───────────────────────── brawls ─────────────────────────
  startBrawl(a: FID, b: FID) {
    const g = this.g;
    const pickers = (f: FID) => this.memberList(f).filter((m) => this.available(m) && g.roomOf(m)?.id === 'yard' && m.key !== 'viktor' && m.key !== 'sol' && m.key !== 'clerk').slice(0, 3);
    const A = pickers(a), B = pickers(b);
    if (A.length < 2 || B.length < 2) return false;
    const foe = new Map<number, Person>();
    A.forEach((p, i) => foe.set(p.id, B[i % B.length]));
    B.forEach((p, i) => foe.set(p.id, A[i % A.length]));
    const all = [...A, ...B];
    const cx = B.reduce((s, p) => s + p.x, 0) / B.length, cy = B.reduce((s, p) => s + p.y, 0) / B.length;
    this.brawl = { a, b, fighters: all, foe, t: 0, guardsSent: false, cx, cy };
    for (const p of all) { p.bark = g.pick(BRAWL_BARKS); p.barkT = 2.5; this.baseSpeed.set(p.id, p.speed); p.speed *= 1.7; }
    g.notify(`Fight in the yard! ${FACTIONS[a].name} just jumped ${FACTIONS[b].name} at ${FACTIONS[b].turfName.yard}.`, 'warn');
    if (this.s.joined === a || this.s.joined === b) g.notify('Your crew is in it. Help them — or keep your hands clean.', 'info');
    g.alarm = 2;
    this.log(`${FACTIONS[a].name} and ${FACTIONS[b].name} brawled in the yard.`);
    return true;
  }

  private updateBrawl(dt: number) {
    const b = this.brawl, g = this.g;
    if (!b || b.over) return;
    b.t += dt;
    let active = 0;
    for (const f of b.fighters) {
      if (f.ko > 0 || this.solitary.has(f.id)) continue;
      const foe = b.foe.get(f.id);
      if (!foe || foe.ko > 0 || this.solitary.has(foe.id)) {
        const alt = b.fighters.find((o) => this.fidOf(o) !== this.fidOf(f) && o.ko <= 0 && !this.solitary.has(o.id));
        if (alt) b.foe.set(f.id, alt); else continue;
      }
      active++;
      const o = b.foe.get(f.id)!;
      if (dist(f.x, f.y, o.x, o.y) < 24) {
        f.dir = Math.atan2(o.y - f.y, o.x - f.x);
        if (f.attackCd <= 0 && g.rng.chance(0.08)) { g.punch(f); if (g.rng.chance(0.15)) { f.bark = g.pick(BRAWL_BARKS); f.barkT = 1.5; } }
      }
    }
    // crowd
    if (Math.floor(b.t * 2) !== Math.floor((b.t - dt) * 2)) {
      const crowd = g.people.filter((p) => p.kind === 'inmate' && !b.fighters.includes(p) && this.available(p) && dist(p.x, p.y, b.cx, b.cy) < 260 && p.barkT <= 0);
      if (crowd.length && g.rng.chance(0.3)) { const c = g.pick(crowd); c.bark = g.pick(['Fight! Fight!', 'Oh, here we go.', 'Not again.', 'Screws are coming!']); c.barkT = 2; }
    }
    if (!b.guardsSent && b.t > 9) {
      b.guardsSent = true;
      const gs = g.people.filter((p) => p.kind === 'guard' && !p.hidden && p.gstate !== 'chase' && p.key !== 'pell').sort((x, y) => dist(x.x, x.y, b.cx, b.cy) - dist(y.x, y.y, b.cx, b.cy)).slice(0, 3);
      for (const gd of gs) { gd.gstate = 'investigate'; gd.lastSeen = { x: b.cx, y: b.cy }; gd.alert = Math.max(gd.alert, 0.3); gd.lostT = 0; gd.bark = 'Break it up! BREAK IT UP!'; gd.barkT = 3; }
    }
    // guards arriving drag fighters to the hole
    for (const gd of g.people) {
      if (gd.kind !== 'guard' || gd.hidden) continue;
      for (const f of b.fighters) {
        if (this.solitary.has(f.id)) continue;
        if (dist(gd.x, gd.y, f.x, f.y) < 56) { this.toSolitary(f); gd.bark = 'You. Hole. Now.'; gd.barkT = 2; if (gd.lastSeen) gd.lostT = 6; }
      }
    }
    if (active < 2 || b.t > 80) this.endBrawl();
  }

  private endBrawl() {
    const b = this.brawl!, g = this.g;
    b.over = true;
    for (const f of b.fighters) { f.speed = this.baseSpeed.get(f.id) || f.speed; }
    this.baseSpeed.clear();
    for (const f of b.fighters) if (!this.solitary.has(f.id) && (f.ko > 0 || g.rng.chance(0.5))) this.toSolitary(f);
    const lostA = b.fighters.filter((f) => this.fidOf(f) === b.a && this.solitary.has(f.id)).length;
    const lostB = b.fighters.filter((f) => this.fidOf(f) === b.b && this.solitary.has(f.id)).length;
    this.brawl = null;
    if (g.period.id === 'yard') {
      this.yardClosed = true; g.applySchedule();
      g.notify('Yard closed early. Everybody inside. There\'s blood drying on the court and the block goes quiet and mean.', 'warn');
    }
    g.notify(`${lostA + lostB} men went to Solitary after the fight.`, 'info');
    g.addHeat(this.s.foughtDay === g.day ? 6 : 0);
  }

  toSolitary(p: Person) {
    const g = this.g;
    this.solitary.add(p.id);
    p.hostile = false; p.path = []; p.goal = undefined;
    const sp = g.map.spots.solitary[p.id % g.map.spots.solitary.length];
    p.x = sp.x * TILE + 16; p.y = sp.y * TILE + 16;
    if (p.ko > 0) p.ko = 0.1;
  }

  // ───────────────────────── minute & morning ─────────────────────────
  onMinute(t: number) {
    const g = this.g;
    this.storyBeats();
    this.ev.onMinute(t);
    this.guards.onMinute(t);
    this.ini.onMinute(t);
    this.crew.onMinute(t);
    if (t === 1020 && this.yardClosed) { this.yardClosed = false; g.applySchedule(); }
    // pressure: extortion & hits, only where people actually are
    const pr = g.period.id;
    if ((pr === 'yard' || pr === 'free') && !this.approach && !this.brawl && g.day >= 2) {
      if (this.s.hit && g.rng.chance(1 / 25)) this.startApproach(this.s.hit.fid, 'hit');
      else if (this.s.debt && this.s.debt.strikes >= 2 && g.rng.chance(1 / 40) && !this.s.hit) { this.s.hit = { fid: this.s.debt.fid, why: 'debt' }; }
      else if (this.s.joined !== 'pier' && (this.s.hassle.pier || 0) < g.day && this.s.stand.pier < 25 && g.rng.chance(1 / 400)) this.startApproach('pier', 'extort');
    }
  }

  onMorning() {
    const g = this.g;
    // initiation progress (reads yesterday's dayLog before Game resets it)
    const ini = this.s.init;
    if (ini && !ini.ready) {
      if (ini.fid === 'count' && !ini.stage) {
        const clean = g.dayLog.morning && g.dayLog.evening && g.dayLog.clean && this.s.foughtDay !== g.day - 1 && this.s.foughtDay !== g.day;
        ini.clean = clean ? ini.clean + 1 : 0;
        if (ini.clean >= 3) { ini.stage = 'test'; g.notify('Three clean days. Brother Sol will want to see you.', 'good'); }
        else g.notify(clean ? `Old Heads: ${ini.clean}/3 clean days.` : 'Old Heads: the count starts over. Clean days only.', clean ? 'good' : 'warn');
      }
      if (ini.fid === 'table' && ini.alt) {
        if (!g.has('parcel') && !g.stash.includes('parcel')) this.failInit('The parcel is gone. The Clerk will have heard by breakfast.');
        else if (g.day >= ini.day + 2) { ini.ready = true; g.notify('Two nights. The parcel\'s still yours. Take it back to the Clerk.', 'good'); }
      }
    }
    // smuggled deliveries
    for (const d of this.s.deliveries.filter((x) => x.day <= g.day)) {
      if (g.stash.length < 12) g.stash.push(d.item); else g.give(d.item);
      g.notify(`Something's in your cell desk that wasn't there last night: ${ITEMS[d.item].name}. (${d.by})`, 'good');
    }
    this.s.deliveries = this.s.deliveries.filter((x) => x.day > g.day);
    // leaks: did anybody find out who talked?
    for (const inf of this.s.informed.filter((i) => i.day < g.day)) {
      if (g.rng.chance(inf.leak)) {
        this.s.snitch++;
        const F = FACTIONS[inf.fid];
        g.notify(`Word got around: somebody talked to the guards about ${F.name}. They think it was you.`, 'bad');
        this.adjust(inf.fid, -35, 'they think you\'re a rat');
        for (const f of FIDS) if (f !== inf.fid) this.adjust(f, -8, '', true);
        if (this.s.joined === inf.fid) this.leave(inf.fid, 'They don\'t keep rats.');
        this.s.hit = { fid: inf.fid, why: 'snitch' };
        this.log(`${F.name} found out you informed on them.`);
      }
    }
    this.s.informed = this.s.informed.filter((i) => i.day >= g.day);
    this.eco.onMorning();
    // solitary empties at dawn
    for (const id of this.solitary) { const p = g.people.find((x) => x.id === id); if (p) { const c = g.map.cells[(p.cell || 1) - 1]; p.x = (c.x + 1) * TILE + 16; p.y = (c.y + 1) * TILE + 16; p.path = []; p.hp = Math.max(p.hp, 60); } }
    this.solitary.clear();
    this.yardClosed = false;
    // Brick's grudge resumes after a day's protection
    if (this.s.brickCalmDay && this.s.brickCalmDay < g.day && g.flags.viktor_deal === 'refused' && !g.flags.brick_settled) { const b = g.npc('brick'); if (b) b.hostile = true; this.s.brickCalmDay = 0; }
    if (this.s.job && this.s.job.day < g.day && !this.s.job.done) { g.notify(`You let ${FACTIONS[this.s.job.fid].name}'s errand slide.`, 'warn'); this.adjust(this.s.job.fid, -4, '', true); if (this.s.job.kind === 'deliver' && g.count('cigs') >= 2) { /* kept the smokes */ } this.s.job = null; }
    this.ev.planDay();
    this.crew.onMorning();
  }

  private storyBeats() {
    const g = this.g, s = this.s.seen;
    const once = (k: string, cond: boolean, f: () => void) => { if (cond && !s[k]) { s[k] = true; f(); } };
    once('vk_acc', g.flags.viktor_deal === 'accepted', () => this.adjust('table', 8, 'Viktor\'s errand'));
    once('vk_done', g.flags.viktor_deal === 'done', () => this.adjust('table', 15, 'you delivered for Viktor'));
    once('vk_ref', g.flags.viktor_deal === 'refused', () => { this.adjust('table', -20, 'you refused Viktor'); this.adjust('pier', 10, 'Gaff heard you told the landlord no'); });
    once('brick', !!g.flags.brick_settled && !g.flags.brick_lost, () => this.adjust('pier', 6, '', true));
    once('jonah', !!g.flags.jonah_taken, () => { this.adjust('count', 5, '', true); });
    once('pell', !!g.flags.met_pell, () => { const p = g.npc('pell'); if (p) this.guards.know(p, 'known'); });
    once('rourke', g.flags.ch >= 2, () => { const p = g.npc('rourke'); if (p) this.guards.know(p, 'rumoured'); });
  }

  // ───────────────────────── joining ─────────────────────────
  /** mode (Syndicate): 'hit' = the collection that becomes a hit, 'parcel' = the squeamish road */
  startInit(f: FID, mode?: string) { if (!this.crew.founded) this.ini.start(f, mode); }
  failInit(why: string) { this.ini.fail(why); }
  join(f: FID) {
    const g = this.g;
    if (this.crew.founded) return;
    const ini = this.s.init?.fid === f ? this.s.init : null;
    if (this.s.init?.fid === 'table') g.take('parcel') || (g.stash.includes('parcel') && g.stash.splice(g.stash.indexOf('parcel'), 1));
    this.ini.endLive();
    this.s.init = null; this.s.joined = f; this.s.joinDay = g.day;
    // Viktor respects the man who did the work more than the man who held a parcel
    this.s.stand[f] = Math.max(this.s.stand[f], ini?.alt ? 32 : ini?.ownBlade ? 55 : 50);
    for (const r of FACTIONS[f].rivals) this.adjust(r, -20, 'you picked a side');
    for (const o of FIDS) if (o !== f && !FACTIONS[f].rivals.includes(o)) this.adjust(o, -3, '', true);
    g.player.ap = { ...g.player.ap, accent: FACTIONS[f].accent, ink: f };
    if (!this.s.inked.includes(f)) { this.s.inked.push(f); this.log(`Got the ${FACTIONS[f].initials} ink. ${FACTIONS[f].tattoo.split('.')[0]}.`); }
    if (f === 'table' && g.flags.viktor_deal === 'refused' && !g.flags.brick_settled) { g.flags.brick_settled = true; g.calm('brick'); }
    g.notify(`You're ${f === 'pier' ? 'a Dock Boy' : f === 'table' ? 'in the Syndicate' : 'counted with the Old Heads'} now. ${f === 'pier' ? 'Orange strip on your sleeve.' : f === 'table' ? 'Red thread on your sleeve.' : 'Green twine on your wrist.'}`, 'good');
    g.mood(8);
    this.log(`Joined ${FACTIONS[f].name}.`);
  }
  leave(f: FID, why: string) {
    const g = this.g;
    if (this.s.joined !== f) return;
    this.s.joined = null;
    g.player.ap = { ...g.player.ap, accent: undefined };
    g.notify(`You're out of ${FACTIONS[f].name}. ${why} The ${FACTIONS[f].initials} ink stays — everybody who sees it will remember.`, 'bad');
    this.log(`Left ${FACTIONS[f].name}. ${why}`);
  }

  // ───────────────────────── jobs (favours) ─────────────────────────
  offerJob(f: FID): Job | null {
    const g = this.g;
    if (this.s.job && !this.s.job.done) return this.s.job;
    if ((this.s.jobDay[f] || 0) >= g.day) return null;
    const kinds: Record<FID, JobKind[]> = { table: ['deliver', 'collect', 'lookout'], pier: ['hit', 'collect', 'deliver'], count: ['supply', 'lookout', 'deliver'] };
    const kind = g.pick(kinds[f]);
    const pool = (fx: (p: Person) => boolean) => g.people.filter((p) => p.kind === 'inmate' && !p.key && !this.fishP.includes(p) && fx(p));
    let target: Person | undefined;
    if (kind === 'deliver') target = g.pick(pool((p) => this.fidOf(p) === f));
    if (kind === 'collect') target = g.pick(pool((p) => this.fidOf(p) !== f));
    const nm = target ? `${this.nameOf(target)} (Cell ${target.cell})` : '';
    const rival = f === 'pier' ? 'the Syndicate' : 'the Dock Boys';
    const text = {
      deliver: `Take two packs to ${nm}. Don't smoke them.`,
      collect: `${nm} owes two packs. Collect. Talk, lean, or worse.`,
      hit: `Put a man from ${rival} on the ground. Anywhere.`,
      lookout: `Stand watch by ${FACTIONS[f].turfName.yard} for half an hour of yard time.`,
      supply: 'Bring Sol two pieces of fruit or bread for the old men. Kitchen, garden, canteen — your call.',
    }[kind];
    const j: Job = { fid: f, kind, day: g.day, target: target?.name, targetName: nm, progress: 0, text };
    if (kind === 'deliver') { g.give('cigs'); g.give('cigs'); }
    this.s.job = j; this.s.jobDay[f] = g.day; this.turfT = 0;
    this.log(`Errand for ${FACTIONS[f].name}: ${text}`);
    return j;
  }
  payJob() {
    const g = this.g, j = this.s.job!;
    const member = this.s.joined === j.fid;
    const cash = member ? (j.kind === 'hit' ? 20 : 12) : 5;
    if (j.fid === 'pier' || j.fid === 'count') { if (j.fid === 'pier') { g.give('cigs'); if (member) g.give('cigs'); } else g.mood(6); }
    g.money += cash;
    this.adjust(j.fid, member ? 5 : 8, 'errand done');
    g.notify(`Paid: $${cash}${j.fid === 'pier' ? ` and ${member ? 'two packs' : 'a pack'}` : ''}.`, 'good');
    this.log(`Finished an errand for ${FACTIONS[j.fid].name}.`);
    this.s.job = null;
  }

  // ───────────────────────── intel & informing ─────────────────────────
  addIntel(i: Omit<Intel, 'day'>) {
    if (this.s.intel.some((x) => x.id === i.id) || this.s.usedIntel.includes(i.id)) return;
    this.s.intel.push({ ...i, day: this.g.day });
    this.g.notify(`You heard something: ${i.text} (Journal › Factions)`, 'info');
  }
  /** Overheard gang chatter; called from member conversations. */
  chatter(npc: Person): string | null {
    const g = this.g, f = this.fidOf(npc);
    if (!f || this.s.stand[f] < 5) return null;
    const ev = this.s.events.list.find((e) => e.id === 'brawl' && !e.done);
    if (ev && g.rng.chance(0.7)) {
      const other = f === 'table' ? 'pier' : 'table';
      this.addIntel({ id: `brawl_${g.day}`, fid: f === 'count' ? 'pier' : f, kind: 'brawl', text: `${FACTIONS[f === 'count' ? 'pier' : f].name} and ${FACTIONS[f === 'count' ? 'table' : other].name} are going to settle something in the yard today.` });
      return f === 'count' ? 'Stay off the yard this afternoon. The young ones and Viktor\'s men have been sharpening their looks all morning.' : `Today's the day, after lunch. ${FACTIONS[other].short} has been asking for it. You want a piece, be at ${FACTIONS[f].turfName.yard}.`;
    }
    if (g.rng.chance(0.35)) {
      const kinds: Intel[] = [
        { id: `stash_table_${g.day}`, fid: 'table', kind: 'stash', text: 'The Syndicate keeps its cigarette stock behind a loose dryer panel in the Laundry.', day: g.day },
        { id: `pills_pier_${g.day}`, fid: 'pier', kind: 'pills', text: 'The Dock Boys are moving painkillers out of the Infirmary in a hollowed-out bible.', day: g.day },
      ];
      const k = kinds.find((x) => x.fid !== f) || kinds[0];
      if (f === this.s.joined || this.s.stand[f] >= 25) { const own = kinds.find((x) => x.fid === f); if (own) { this.addIntel(own); return f === 'table' ? 'Since you\'re family: the stock\'s behind the loose panel on the third dryer. Keep that between us.' : 'Between us — the pills come out of the Infirmary inside a hollow bible. Pretty, right?'; } }
      this.addIntel(k);
      return k.fid === 'table' ? 'You didn\'t hear it from me, but Viktor\'s smokes live in the Laundry. Behind a dryer.' : 'Dock kids got a pill thing going. Infirmary. Bible with no pages in it.';
    }
    return null;
  }
  inform(i: Intel, guard: Person) {
    const g = this.g;
    const prof = this.guards.profile(guard);
    this.s.intel = this.s.intel.filter((x) => x.id !== i.id); this.s.usedIntel.push(i.id);
    const leak = prof.disp === 'honest' ? 0.15 : prof.disp === 'sadistic' ? 0.35 : 0.45;
    this.s.informed.push({ fid: i.fid, day: g.day, leak: this.s.joined === i.fid ? leak + 0.2 : leak });
    g.addHeat(prof.disp === 'honest' ? -20 : -12);
    let days = 0;
    if (prof.disp === 'honest' && this.s.sentenceOff < 4) { days = 1; this.s.sentenceOff++; g.sentence = Math.max(1, g.sentence - 1); }
    if (i.kind === 'brawl') { const e = this.s.events.list.find((x) => x.id === 'brawl' && !x.done); if (e) e.done = true; const two = this.memberList(i.fid).filter((m) => !m.key).slice(0, 2); for (const m of two) this.toSolitary(m); }
    if (i.kind === 'stash' || i.kind === 'pills') { this.s.shock[i.fid] += 0.3; }
    if (i.kind === 'drop' && this.drop) { this.drop.seenAt = 0; }
    this.log(`Informed on ${FACTIONS[i.fid].name} to ${guard.name}.`);
    return days;
  }

  // ───────────────────────── save / load ─────────────────────────
  save() { return this.s; }
  load(s: any) {
    if (!s) return;
    this.s = { ...fresh(), ...s };
    const g = this.g;
    if (!Array.isArray(this.s.inked)) this.s.inked = this.s.joined ? [this.s.joined] : [];
    const ink = this.s.joined || this.s.inked[this.s.inked.length - 1];
    g.player.ap = { ...g.player.ap, accent: this.s.joined ? FACTIONS[this.s.joined].accent : undefined, ink };
    for (let i = 0; i < Math.min(this.s.fish, this.fishP.length); i++) this.ev.landFish(this.fishP[i], true);
    for (const p of g.people) if (p.kind === 'guard') this.guards.ensure(p);
    this.crew.load();
  }
  /** held at a scripted spot by an initiation (Ambient leaves them alone) */
  held(p: Person) { return this.ini.holds.has(p.id); }
  /** objective pointer for initiations (see Guide.compute) */
  guideTarget() { return this.ini.guide(); }

  // dialogue helpers
  memberLine(npc: Person) {
    const g = this.g, f = this.fidOf(npc)!;
    const v = this.s.stand[f];
    const T = MEMBER_TALK[f];
    return g.pick(this.s.joined === f || v >= 20 ? T.warm : v <= -15 ? T.cold : T.neutral);
  }
  fishBark() { return this.g.pick(NEW_FISH_BARKS); }
  nick() { return this.g.pick(NICKS); }
}
