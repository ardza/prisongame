// Greywater — respect and the pecking order.
//
// Every inmate has a respect value (rep); the player's rises with public wins, standing up to extortion, keeping
// quiet for the guards and winning on the court, and falls with lost fights, backing down, snitching and breaking in
// solitary. Rep sets a rank (fish → nobody → solid → respected → feared) shown in the Journal, colours how inmates
// talk to you, and decides who can be owned:
//   • a weak, unprotected player can be claimed by a wolf (Dutch: weakness; Nickels: an unpaid marker) and made his
//     punk — chores, tribute, holding his pruno, taking his falls — until he fights his way out, buys out, gets
//     crew protection, snitches, or a new fish takes his place. There is always a way out; nothing soft-locks.
//   • a strong player can claim a weak inmate himself: tribute, cleaning, a mule for contraband, a lookout.
//     Push him too hard and he snitches, jumps you, or the Old Heads take him off you.
// Hooks into Game are one-liners (see game.ts: peck.*). Writing lives in src/data/dialogue_yard.ts.
import type { Game } from './game';
import type { Person } from './person';
import { TILE } from '../world/map';
import { clamp, dist, hash2 } from '../core/util';
import { ITEMS } from '../data/items';
import { FACTIONS } from '../data/factions';
import { DIALOGUE } from '../data/dialogue';
import { RANKS, PREDATORS, PECK_BARKS, CHORES, SNITCH_OPT, poss, LONER } from '../data/dialogue_yard';

export interface Punk { name: string; since: number; loyalty: number; strain: number; held: string | null; lookoutUntil: number; how: string }
export interface PeckState {
  rep: number; weak: number; weakDay: number;
  owner: string | null; ownedDay: number; ownedFish: number; strikes: number; punish: boolean;
  chores: { id: string; done: boolean }[]; choreDay: number;
  cooldown: Record<string, number>; bluffed: number;
  marker: { owed: number; due: number } | null;
  transferred: string[];
  punk: Punk | null;
  beat: Record<string, number>;
  npc: Record<string, number>;
  snitchSeen: number;
  stats: { owned: number; freed: number; punks: number; fightsWon: number; fightsLost: number };
  log: { day: number; text: string }[];
}
const fresh = (): PeckState => ({
  rep: 8, weak: 0, weakDay: 0, owner: null, ownedDay: 0, ownedFish: 0, strikes: 0, punish: false, chores: [], choreDay: 0,
  cooldown: {}, bluffed: 0, marker: null, transferred: [], punk: null, beat: {}, npc: {}, snitchSeen: 0,
  stats: { owned: 0, freed: 0, punks: 0, fightsWon: 0, fightsLost: 0 }, log: [],
});

const BUYOFF: Record<string, { cash: number; packs: number }> = { dutch: { cash: 40, packs: 3 }, nickels: { cash: 30, packs: 2 } };
const FREEDOM: Record<string, { cash: number; packs: number }> = { dutch: { cash: 60, packs: 5 }, nickels: { cash: 45, packs: 3 } };
const KEY_REP: Record<string, number> = { viktor: 95, sol: 88, gaff: 80, brick: 76, moss: 62, clerk: 56, wrench: 50, jonah: 6 };

export class Pecking {
  s: PeckState = fresh();
  cur: Person | null = null;
  lastChoreLine = '';
  /** runtime: a wolf walking over to claim the player (or to punish him) */
  private hunt: { key: string; t: number; close: number; why: 'claim' | 'punish' } | null = null;
  private fight: string | null = null;
  private pendingBust = false;
  private barkT = 8; private peckT = 20; private secT = 0;
  /** the yard answering one of Kroll's sermons, a beat after he says it */
  private heckle: { p: Person; t: number } | null = null;
  private whistled = new Map<number, number>();

  constructor(public g: Game) {
    this.setupPredators();
    // backing down to the Dock Boys' tax costs face (wrapped so underworld.ts stays untouched)
    const uw = g.uw, pay = uw.payTax.bind(uw);
    uw.payTax = () => { pay(); this.backDown('you paid the Dock Boys\' tax without a word'); };
    // any guard will listen if you want to rat out the man who owns you
    const hi = DIALOGUE.fx_guard?.nodes?.hi;
    if (hi?.options && !hi.options.some((o) => (o as any).__yd)) {
      const opt = SNITCH_OPT(() => (this.s.owner ? this.ownerName() : null), (gg) => gg.peck.snitchOwner(gg.uw.cur));
      (opt as any).__yd = true;
      hi.options.splice(Math.max(0, hi.options.length - 1), 0, opt);
    }
  }

  // ───────────────────────── setup & queries ─────────────────────────
  /** Two wolves live among the unaffiliated men: the same two inmates every run (by cell), renamed. */
  private setupPredators() {
    const g = this.g;
    for (const d of PREDATORS) {
      const inCell = g.people.filter((p) => p.kind === 'inmate' && !p.key && p.cell === d.cell);
      const p = inCell.filter((q) => !g.uw.fidOf(q))[Math.min(d.slot, inCell.length - 1)] || inCell.find((q) => !g.uw.fidOf(q));
      if (!p) continue;
      p.key = d.key; p.name = d.name; p.nick = d.nick;
      p.ap = { ...p.ap, build: d.build, mark: d.key === 'dutch' ? 0 : 2, facial: d.key === 'dutch' ? 2 : 0 };
    }
    // Kroll: an unaffiliated white-power lifer who preaches on the yard and whom everybody despises (atmosphere only;
    // his lines and dialogue live in dialogue_yard.ts). Same man every run: the first unaffiliated inmate in his cell.
    const k = g.people.find((p) => p.kind === 'inmate' && !p.key && p.cell === LONER.cell && !g.uw.fidOf(p));
    if (k) { k.key = LONER.key; k.name = LONER.name; k.nick = LONER.nick; k.ap = { ...k.ap, skin: LONER.skin, hairStyle: 7, facial: 2, build: 2, mark: 2 }; }
  }
  pred(key: string) { return this.g.npc(key); }
  ownerName() { return this.s.owner ? PREDATORS.find((d) => d.key === this.s.owner)!.nick : ''; }
  get rep() { return this.s.rep; }
  rank(v = this.s.rep) { let r = RANKS[0]; for (const k of RANKS) if (v >= k.min) r = k; return r; }
  rankName() { return this.s.owner ? `${poss(this.ownerName())} punk` : this.rank().name; }
  isPredator(p: Person | null | undefined) { return !!p && (p.key === 'dutch' || p.key === 'nickels'); }
  private nm(p: Person) { return p.nick || p.name.split(' ')[0]; }
  log(text: string) { this.s.log.unshift({ day: this.g.day, text }); if (this.s.log.length > 24) this.s.log.length = 24; }

  /** Respect of any inmate: a stable base (who he is, his crew) plus what's happened to him. */
  npcRep(p: Person) {
    const g = this.g;
    if (p === g.player) return this.s.rep;
    let base: number;
    const pd = PREDATORS.find((d) => d.key === p.key);
    if (pd) base = pd.rep;
    else if (p.key && KEY_REP[p.key] !== undefined) base = KEY_REP[p.key];
    else if (g.uw.fishP.includes(p)) base = 3;
    else base = 12 + Math.floor(hash2(p.name.length * 13, p.name.charCodeAt(0) + p.name.charCodeAt(p.name.length - 1), 5) * 40) + (g.uw.fidOf(p) ? 15 : 0);
    return clamp(base + (this.s.npc[p.name] || 0), 0, 100);
  }
  bumpNpc(p: Person, d: number) { if (p.kind === 'inmate' && p !== this.g.player) this.s.npc[p.name] = (this.s.npc[p.name] || 0) + d; }

  addRep(d: number, why = '', quiet = false) {
    const before = this.rank().id;
    const cap = this.s.owner ? 20 : 100; // nobody respects a punk, whatever he does
    this.s.rep = clamp(this.s.rep + d, 0, Math.max(cap, Math.min(this.s.rep, 100)));
    if (!quiet && Math.abs(d) >= 2) this.g.notify(`Respect ${d > 0 ? '+' : ''}${Math.round(d)}${why ? ` — ${why}` : ''}`, d > 0 ? 'good' : 'warn');
    const after = this.rank();
    if (after.id !== before && !this.s.owner) {
      const up = RANKS.findIndex((r) => r.id === after.id) > RANKS.findIndex((r) => r.id === before);
      this.g.notify(up ? `The yard has you down as ${after.name.toUpperCase()} now.` : `You've slipped to ${after.name.toUpperCase()}. People noticed.`, up ? 'good' : 'bad');
      this.log(`Became ${after.name}.`);
    }
  }
  /** a loss of face; enough of them and a wolf starts circling */
  backDown(why: string) {
    this.addRep(-3, why);
    this.s.weak++; this.s.weakDay = this.g.day;
  }
  witnesses(x: number, y: number, ...not: Person[]) {
    const g = this.g;
    return g.people.filter((p) => p.kind === 'inmate' && !not.includes(p) && p !== g.player && g.uw.available(p) && dist(p.x, p.y, x, y) < 230 && g.los(p.x, p.y - 12, x, y - 12)).length;
  }

  // ───────────────────────── hooks from Game ─────────────────────────
  /** Game.knockout, before anything else runs. */
  onKO(p: Person, by: Person) {
    const g = this.g, pl = g.player;
    const pub = this.witnesses(p.x, p.y, p, by) >= 2;
    if (p === pl && by.kind === 'inmate') {
      this.s.stats.fightsLost++;
      this.bumpNpc(by, 3);
      if (this.isPredator(by) && !this.s.owner && (this.fight === by.key || this.hunt?.key === by.key)) { this.fight = null; this.hunt = null; this.becomeOwned(by.key!, 'beaten'); return; }
      if (this.s.owner === by.key) { this.s.punish = false; this.s.strikes = 0; this.fight = null; this.addRep(-4, `${this.nm(by)} put you down in front of everyone`); return; }
      this.addRep(pub ? -5 : -2, pub ? 'you got dropped in front of people' : 'you got dropped');
      this.s.weak++; this.s.weakDay = g.day;
      return;
    }
    if (by === pl && p.kind === 'inmate') {
      this.s.stats.fightsWon++;
      this.s.beat[p.name] = g.day;
      const theirs = this.npcRep(p);
      this.bumpNpc(p, -5);
      if (this.s.owner && p.key === this.s.owner) { this.free(pub ? 'fight' : 'fight_private'); return; }
      if (this.isPredator(p) && (this.fight === p.key || this.hunt?.key === p.key)) {
        this.fight = null; this.hunt = null; this.s.cooldown[p.key!] = 9999; this.s.weak = 0;
        this.addRep(pub ? 18 : 10, `you put ${this.nm(p)} on the floor${pub ? ' and the yard saw it' : ''}`);
        this.log(`Dropped ${this.nm(p)} when he came to claim you.`);
        return;
      }
      if (this.s.punk?.name === p.name) { this.s.punk.strain += 12; this.s.punk.loyalty -= 10; }
      if (g.uw.approach?.pid === p.id) { this.addRep(6, 'you don\'t pay — you hit back'); this.s.weak = Math.max(0, this.s.weak - 1); return; }
      const gain = Math.round((pub ? 4 : 1.5) + clamp((theirs - this.s.rep) / 6, 0, pub ? 10 : 4));
      this.addRep(gain, pub ? `${this.nm(p)} went down where people could see` : '');
      return;
    }
    if (p.kind === 'inmate' && by.kind === 'inmate') { this.bumpNpc(by, 2); this.bumpNpc(p, -3); }
  }
  /** Game.bust: questions and the box come after the solitary card closes. */
  onBust() { this.pendingBust = true; }

  /** Game.talk, before the underworld routes the conversation. True when handled here. */
  talk(npc: Person): boolean {
    const g = this.g;
    this.cur = npc;
    if (npc.kind !== 'inmate') return false;
    if (this.isPredator(npc)) return false; // keyed: DIALOGUE.dutch / DIALOGUE.nickels
    if (npc.key) return false;
    if (g.uw.approach?.pid === npc.id) return false;
    const j = g.uw.s.job; if (j && !j.done && j.target === npc.name) return false;
    if (this.s.punk?.name === npc.name) { g.ui.dialogue(g, npc, 'yd_punk'); return true; }
    if (this.markable(npc)) { g.ui.dialogue(g, npc, 'yd_mark'); return true; }
    if (g.uw.fishP.includes(npc) || g.uw.fidOf(npc)) return false;
    if (g.rng.chance(0.45)) { g.ui.dialogue(g, npc, 'yd_rep'); return true; }
    return false;
  }

  /** Game.computeInteract — nothing person-level yet (chores are objects); kept for symmetry. */
  interact(_best: Person | null): { label: string; fn: () => void } | null { return null; }

  /** Game.objInteract: owner's chores at his bunk and in the Laundry. */
  objInteract(o: { kind: string; tag?: string }): { label: string; fn: () => void } | null {
    const g = this.g;
    if (!this.s.owner) return null;
    const own = this.pred(this.s.owner), nm = this.ownerName();
    if (o.kind === 'bunk' && own && o.tag === `cell${own.cell}` && this.choreOpen('bunk')) {
      return { label: `Make ${poss(nm)} bunk`, fn: () => g.action('Making his bunk', 2.5, () => this.choreDone('bunk')) };
    }
    if ((o.kind === 'washer' || o.kind === 'cart') && this.choreOpen('laundry')) {
      return { label: `Wash ${poss(nm)} blues`, fn: () => g.action('Washing his blues', 3, () => { this.choreDone('laundry'); g.needs.hygiene = clamp(g.needs.hygiene - 4, 0, 100); }) };
    }
    return null;
  }

  /** Game.goalFor (inmates): wolves walking up to you, a punk shadowing you as a lookout. */
  goal(p: Person): { x: number; y: number; tag: string } | null {
    const g = this.g, pr = g.period.id, t = g.time % 1440;
    if (pr === 'lockdown' || pr === 'rollcall' || (pr === 'free' && t >= 1245) || p.hidden || g.uw.solitary.has(p.id)) return null;
    const pl = g.player;
    if (this.hunt && p.key === this.hunt.key) return { x: Math.floor(pl.x / TILE), y: Math.floor(pl.y / TILE), tag: 'peck' };
    if (this.s.punk && p.name === this.s.punk.name && this.lookoutOn()) {
      const a = pl.dir + Math.PI * 0.8;
      return { x: Math.floor((pl.x + Math.cos(a) * 52) / TILE), y: Math.floor((pl.y + Math.sin(a) * 52) / TILE), tag: 'peck' };
    }
    return null;
  }
  /** ambient.ts: people this module is steering are not free for ambient acts. */
  leash(p: Person) { return !!this.goal(p); }

  onMinute(t: number) {
    const g = this.g;
    // lights out: whatever chores are still open become strikes
    if (t === 1320 && this.s.owner && this.s.choreDay === g.day) {
      const open = this.s.chores.filter((c) => !c.done && c.id !== 'hold');
      if (open.length) {
        this.s.strikes += open.length;
        g.notify(`${this.ownerName()} counts what you didn't do today: ${open.length}. ${this.s.strikes >= 2 ? 'He\'s going to want a word with his hands.' : 'He\'ll remember.'}`, 'bad');
        if (this.s.strikes >= 2) this.s.punish = true;
      }
    }
    // a wolf decides it's time
    const pr = g.period.id;
    if ((pr === 'yard' || pr === 'free') && t % 1440 < 1230 && !this.hunt && !g.scene.active && g.day >= 2) {
      for (const d of PREDATORS) {
        const p = this.pred(d.key);
        if (!p || p.hidden || !g.uw.available(p)) continue;
        if (this.claimReady(d.key) && g.rng.chance(1 / 45)) { this.startHunt(d.key, 'claim'); break; }
        if (this.s.owner === d.key && this.s.punish && g.rng.chance(1 / 20)) { this.startHunt(d.key, 'punish'); break; }
      }
    }
    if (this.s.punk && this.s.punk.lookoutUntil > g.time && (pr === 'lockdown' || pr === 'rollcall')) this.s.punk.lookoutUntil = 0;
  }

  onMorning() {
    const g = this.g, s = this.s;
    // the snitch label (underworld leak) costs face once per discovery
    if (g.uw.s.snitch > s.snitchSeen) { this.addRep(-15 * (g.uw.s.snitch - s.snitchSeen), 'the yard says you talk to guards'); s.snitchSeen = g.uw.s.snitch; }
    if (s.weak > 0 && g.day - s.weakDay >= 3) { s.weak--; s.weakDay = g.day; }
    if (s.owner) this.ownedMorning();
    if (s.punk) this.punkMorning();
    if (s.marker && g.day > s.marker.due && g.uw.s.joined) {
      g.notify(`${FACTIONS[g.uw.s.joined].name} squared your marker with Nickels. They won't let a wolf own one of theirs — but they'll remember the bill.`, 'warn');
      g.uw.adjust(g.uw.s.joined, -6, '', true); s.marker = null;
    } else if (s.marker && g.day === s.marker.due + 1 && !s.owner) g.notify('Nickels\' marker came due yesterday. He\'s going to come and collect — one way or another.', 'bad');
  }

  update(dt: number) {
    const g = this.g;
    if (this.pendingBust && !g.inMenu && !g.flags.busting && !g.scene.active) { this.pendingBust = false; this.interrogation(); }
    if (g.inMenu || g.scene.active) return;
    this.secT -= dt;
    if (this.secT <= 0) {
      this.secT = 0.5;
      if (this.s.owner && g.uw.s.joined) this.free('crew');
      this.huntTick(0.5);
      this.lookoutTick();
      if (this.s.owner) this.ownerChecks();
    }
    this.barkT -= dt;
    if (this.barkT <= 0) { this.barkT = g.rng.range(9, 16); if (!this.sermon()) this.yardBark(); }
    if (this.heckle && (this.heckle.t -= dt) <= 0) { const h = this.heckle.p; this.heckle = null; if (h.barkT <= 0) { h.bark = g.pick(LONER.heckle); h.barkT = 3.2; } }
    this.peckT -= dt;
    if (this.peckT <= 0) { this.peckT = g.rng.range(18, 34); this.npcPeck(); }
  }

  // ───────────────────────── wolves ─────────────────────────
  claimReady(key: string) {
    const g = this.g, s = this.s;
    if (s.owner || g.uw.s.joined || s.transferred.includes(key) || (s.cooldown[key] || 0) >= g.day) return false;
    if (key === 'dutch') return s.rep < 25 && s.weak >= 3;
    if (key === 'nickels') return !!s.marker && g.day > s.marker.due;
    return false;
  }
  weakText() {
    const s = this.s, bits: string[] = [];
    if (s.stats.fightsLost) bits.push(`On your back ${s.stats.fightsLost === 1 ? 'once' : s.stats.fightsLost + ' times'}.`);
    if (s.weak >= 3) bits.push('Paying whoever asks.');
    if (!this.g.uw.s.joined) bits.push('Nobody standing behind you.');
    return bits.join(' ');
  }
  private startHunt(key: string, why: 'claim' | 'punish') {
    const g = this.g, p = this.pred(key)!;
    this.hunt = { key, t: 0, close: 0, why };
    g.notify(why === 'claim' ? `${this.nm(p)} has put down whatever he was doing and is walking your way. ${key === 'dutch' ? 'He wants a word.' : 'He\'s smiling. That\'s worse.'}` : `${this.nm(p)} is coming for you. You didn't do your chores.`, 'warn');
    if (why === 'punish') { p.hostile = true; p.bark = key === 'dutch' ? 'You and me, son. Lesson time.' : 'Late fees, my friend!'; p.barkT = 3; this.hunt = null; this.s.punish = false; this.fight = key; }
  }
  private huntTick(dt: number) {
    const h = this.hunt, g = this.g;
    if (!h) return;
    const p = this.pred(h.key);
    if (!p || p.hidden || !g.uw.available(p) || g.isLockdown() || g.period.id === 'rollcall' || this.s.owner) { this.hunt = null; return; }
    h.t += dt;
    const d = dist(p.x, p.y, g.player.x, g.player.y);
    if (d < 60) {
      if (!h.close) { p.bark = g.pick(PECK_BARKS.predatorClose[h.key]); p.barkT = 3; }
      h.close += dt;
      p.dir = Math.atan2(g.player.y - p.y, g.player.x - p.x);
    }
    // walked off on him: that's an answer too
    if ((h.close > 45 && d > 120) || (h.close > 0 && d > 520) || h.t > 150) {
      this.hunt = null;
      this.s.cooldown[h.key] = g.day;
      if (h.close > 0) {
        p.bark = h.key === 'dutch' ? 'Walk, then. I\'ll find you.' : 'Rude! Very rude. Noted.'; p.barkT = 3;
        if (this.s.weak >= 5 || h.key === 'nickels') { this.becomeOwned(h.key, 'ignored'); g.notify(`You walked away from ${this.nm(p)}. In here, that's a yes.`, 'bad'); }
        else this.backDown(`you walked away from ${this.nm(p)}`);
      }
    }
  }
  fightPredator(key: string) {
    const g = this.g, p = this.pred(key);
    if (!p) return;
    this.hunt = null; this.fight = key;
    p.hostile = true; p.bark = key === 'dutch' ? '(He folds his glasses and puts them in his pocket.) Alright, son.' : 'Oh, you\'re gonna make this EXPENSIVE.'; p.barkT = 3;
    g.notify(`Put ${this.nm(p)} on the ground${this.s.owner ? ' and you\'re free' : ''}. Lose, and you're ${this.s.owner ? 'still' : ''} his.`, 'warn');
    g.guide.tip('peck_fight', 'Fight with Space / Square. Witnesses make it count: a public win buys a lot of respect.');
  }
  canBuyoff(key: string) { const b = BUYOFF[key]; return this.g.money >= b.cash || this.g.count('cigs') >= b.packs; }
  buyoffText(key: string) { const b = BUYOFF[key]; return this.g.money >= b.cash ? `$${b.cash}` : `${b.packs} packs`; }
  buyoff(key: string) {
    const g = this.g, b = BUYOFF[key];
    if (g.money >= b.cash) g.money -= b.cash; else for (let i = 0; i < b.packs; i++) g.take('cigs');
    this.hunt = null; this.s.weak = 1; this.s.cooldown[key] = g.day + 4;
    if (key === 'nickels') this.s.marker = null;
    this.addRep(-2, 'you paid a wolf to go away');
    this.log(`Paid ${PREDATORS.find((d) => d.key === key)!.nick} to leave you alone.`);
  }
  backOff(key: string, days: number) { this.hunt = null; this.s.cooldown[key] = this.g.day + days; this.s.weak = Math.max(0, this.s.weak - 2); this.addRep(2, 'you talked a wolf down'); }
  bluffFailed(key: string) { this.hunt = null; this.s.cooldown[key] = this.g.day; this.g.player.hp = Math.max(5, this.g.player.hp - 10); this.g.hitFlash = 1; this.s.weak++; this.addRep(-2, 'nobody bought it'); }

  becomeOwned(key: string, how: string) {
    const g = this.g, s = this.s, d = PREDATORS.find((x) => x.key === key)!;
    if (s.owner) return;
    if (s.punk) { g.notify(`Word travels. ${s.punk.name.split(' ')[0]} hears you're somebody's property now and stops answering to you.`, 'warn'); s.punk = null; }
    s.owner = key; s.ownedDay = g.day; s.ownedFish = g.uw.s.fish; s.strikes = 0; s.punish = false; s.stats.owned++;
    this.hunt = null; this.fight = null;
    if (key === 'nickels') s.marker = null;
    s.rep = Math.min(s.rep, 12);
    g.mood(-15);
    this.newChores(true);
    g.notify(`You belong to ${d.nick} now. Everybody in the yard will know by dinner.`, 'bad');
    this.log(`${how === 'beaten' ? 'Lost to' : how === 'ignored' ? 'Walked away from' : how === 'submitted' ? 'Gave in to' : 'Claimed by'} ${d.nick}. Became his punk.`);
    g.guide.tip('owned', `You're ${poss(d.nick)} punk. His chores are on the left of your screen; do them before lights out or he'll come for you. Ways out: beat him in front of people, buy yourself out, join a crew, snitch to a guard — or wait for a newer fish.`);
  }
  free(how: 'fight' | 'fight_private' | 'bought' | 'crew' | 'snitch' | 'fish' | 'bored') {
    const g = this.g, s = this.s, key = s.owner!, nm = this.ownerName();
    s.owner = null; s.chores = []; s.strikes = 0; s.punish = false; s.weak = 0; s.stats.freed++;
    this.fight = null; this.hunt = null;
    s.cooldown[key] = how === 'fight' || how === 'fight_private' || how === 'crew' ? 9999 : g.day + 7;
    const own = this.pred(key);
    if (own) { own.hostile = false; own.bark = undefined; own.barkT = 0; }
    switch (how) {
      case 'fight': this.addRep(22, `you beat ${nm} in front of the whole yard`); g.mood(25); g.notify(`${nm} is on the ground and you're nobody's anything. The yard goes very quiet, then very loud.`, 'good'); break;
      case 'fight_private': this.addRep(10, `you beat ${nm}`); g.mood(18); g.notify(`${nm} is on the ground. Nobody saw it, but he knows, and he'll tell it his way. You're free.`, 'good'); break;
      case 'bought': this.addRep(2, 'you bought yourself back'); g.mood(10); break;
      case 'crew': this.addRep(5, 'a crew stands behind you now'); g.mood(15); g.notify(`Your new crew had a word with ${nm}. A short one. You're off his books.`, 'good'); break;
      case 'snitch': this.addRep(-10, 'you got a man transferred'); g.mood(8); break;
      case 'fish': g.mood(10); g.notify(`${nm} has a new fish to break in. You're yesterday's laundry. Nobody says sorry.`, 'info'); break;
      case 'bored': g.mood(8); g.notify(`${nm} has lost interest in you. That's not the same as respect, but it'll do.`, 'info'); break;
    }
    this.log(`Got free of ${nm} (${{ fight: 'beat him in public', fight_private: 'beat him', bought: 'bought out', crew: 'crew stepped in', snitch: 'snitched — he was transferred', fish: 'a new fish took my place', bored: 'he got bored' }[how]}).`);
  }
  canBuyFreedom(key: string) { const f = FREEDOM[key]; return this.g.money >= f.cash || this.g.count('cigs') >= f.packs; }
  freedomText(key: string) { const f = FREEDOM[key]; return this.g.money >= f.cash ? `$${f.cash}` : `${f.packs} packs`; }
  buyFreedom(key: string) { const g = this.g, f = FREEDOM[key]; if (g.money >= f.cash) g.money -= f.cash; else for (let i = 0; i < f.packs; i++) g.take('cigs'); this.free('bought'); }
  snitchOwner(guard: Person | null) {
    const g = this.g, key = this.s.owner; if (!key) return;
    const p = this.pred(key), nm = this.ownerName();
    this.s.transferred.push(key);
    if (p) { p.hidden = true; p.x = -999; p.hostile = false; }
    g.uw.s.snitch++; this.s.snitchSeen = g.uw.s.snitch;
    g.uw.log(`Snitched on ${nm}. He was transferred off the tier.`);
    g.notify(`${guard ? guard.name : 'The officer'} writes it down. By lights out ${nm} is in cuffs on the transfer bus. By breakfast, the whole tier knows who put him there.`, 'warn');
    this.free('snitch');
  }

  // ───────────────────────── being owned ─────────────────────────
  private newChores(first = false) {
    const g = this.g, s = this.s;
    const pool = ['tribute', 'bunk', 'laundry', 'fetch', 'tribute', 'bunk'];
    if (!first && g.rng.chance(0.4)) pool.push('hold', 'hold');
    const pick: string[] = [];
    while (pick.length < (first ? 2 : 3)) { const c = g.pick(pool); if (!pick.includes(c)) pick.push(c); }
    s.chores = pick.map((id) => ({ id, done: false })); s.choreDay = g.day;
    if (pick.includes('hold')) { g.give('hooch'); g.notify(`${this.ownerName()} presses a sandwich bag of pruno into your hand. "Keep it warm. Don't get searched."`, 'warn'); }
  }
  choreOpen(id: string) { return !!this.s.owner && this.s.choreDay === this.g.day && this.s.chores.some((c) => c.id === id && !c.done); }
  choresLeft() { const o = this.ownerName(); return this.s.chores.filter((c) => !c.done).map((c) => CHORES[c.id].text(o)); }
  private choreDone(id: string) {
    const c = this.s.chores.find((x) => x.id === id && !x.done); if (!c) return;
    c.done = true; this.lastChoreLine = CHORES[id].done(this.ownerName());
    this.g.notify(this.lastChoreLine, 'info');
    this.g.mood(-2);
  }
  payTribute(packs: boolean) { if (packs) this.g.take('cigs'); else this.g.money -= 8; this.choreDone('tribute'); }
  fetchItem() { return ['coffee', 'chocolate', 'apple', 'bread'].find((i) => this.g.has(i)) || null; }
  fetchItemName() { const i = this.fetchItem(); return i ? ITEMS[i].name.toLowerCase() : ''; }
  doFetch() { const i = this.fetchItem(); if (i) { this.g.take(i); this.choreDone('fetch'); } }
  private ownedMorning() {
    const g = this.g, s = this.s, nm = this.ownerName();
    const hold = s.chores.find((c) => c.id === 'hold');
    if (hold) {
      if (g.take('hooch') || (g.stash.includes('hooch') && g.stash.splice(g.stash.indexOf('hooch'), 1))) g.notify(CHORES.hold.done(nm), 'info');
      else { s.strikes++; g.notify(`"Where's my pruno, son?" You don't have it. That's a strike.`, 'bad'); if (s.strikes >= 2) s.punish = true; }
    }
    g.mood(-5);
    // ways out that need no heroics
    if (g.uw.s.fish > s.ownedFish && g.day > s.ownedDay + 1) { this.free('fish'); return; }
    if (g.day - s.ownedDay >= 7) { this.free('bored'); return; }
    this.newChores();
    // every few days he needs somebody to take a fall
    if ((g.day - s.ownedDay) % 3 === 2) {
      setTimeout(() => {
        if (!this.s.owner) return;
        g.ui.choice(`${nm} got caught with a shank in the shower block. He says it's yours.`, [
          { text: 'Take the fall. (Infraction, guard heat.)', do: () => { g.infraction(`Weapon — ${poss(nm)}, but you signed for it`, 12); this.s.strikes = Math.max(0, this.s.strikes - 1); this.s.punish = this.s.strikes >= 2; g.notify(`${nm}: "That's my boy." The guards look at you like you're stupid. You are, a bit.`, 'warn'); } },
          { text: 'Refuse. Let him eat it himself.', do: () => { this.s.strikes++; this.s.punish = this.s.strikes >= 2; g.addHeat(-2); g.notify(`${nm} gets two days in the hole. When he comes out he'll want to talk about loyalty.`, 'bad'); } },
        ]);
      }, 1600);
    }
  }
  private ownerChecks() {
    const own = this.pred(this.s.owner!);
    if (!own) { this.free('bored'); return; }
    // a held package that goes missing (frisk, drank it) is settled in ownedMorning
  }

  // ───────────────────────── owning a punk ─────────────────────────
  private punkPerson() { const n = this.s.punk?.name; return n ? this.g.people.find((p) => p.name === n && !p.hidden) || null : null; }
  /** a weak, unprotected inmate you could make your punk */
  markable(p: Person) {
    const g = this.g, s = this.s;
    if (s.owner || s.punk || s.rep < 40 || p.key || g.uw.fidOf(p) || p.kind !== 'inmate') return false;
    // the weak: a fresh fish, anybody near the bottom, or a mid-ladder man you just put on the floor
    const r = this.npcRep(p);
    return g.uw.fishP.includes(p) || r <= 30 || (r <= 40 && this.beatRecently(p));
  }
  beatRecently(p: Person | null = this.cur) { return !!p && (this.s.beat[p.name] || -99) >= this.g.day - 1; }
  coverCost() { return 15; }
  canCover() { return !!this.cur && this.g.money >= this.coverCost() && !this.beatRecently(); }
  markLine() {
    const g = this.g, p = this.cur!, beat = this.beatRecently();
    if (beat) return g.pick(['(He won\'t meet your eyes. There\'s still a split in his lip from yesterday.) What. What do you want now.', '(He flinches when you step close.) I don\'t want any more trouble, man.']);
    if (g.uw.fishP.includes(p)) return g.pick(['(He\'s holding his tray like a shield.) Hey. Hey, I don\'t — I don\'t know anybody yet. Is that bad? That\'s bad, right?', 'They took my soap. Then they took my shoes. I got my shoes back. I don\'t know what I owe for that.']);
    return g.pick(['(He\'s counting stamps that aren\'t enough.) Dock Boys want fifteen by Friday. I got six. Don\'t — don\'t tell anybody.', 'I owe. Everybody knows I owe. Go ahead. Laugh.', '(He looks at you the way men look at weather.) You need something?']);
  }
  claimPunk(how: 'covered' | 'beat') {
    const g = this.g, p = this.cur!;
    if (how === 'covered') g.money -= this.coverCost();
    this.s.punk = { name: p.name, since: g.day, loyalty: how === 'covered' ? 55 : 35, strain: how === 'covered' ? 5 : 20, held: null, lookoutUntil: 0, how };
    this.s.stats.punks++;
    this.bumpNpc(p, -6);
    this.addRep(6, `${this.nm(p)} answers to you now`);
    this.log(`Made ${this.nm(p)} my punk (${how === 'covered' ? 'covered his debt' : 'after I beat him'}).`);
    g.guide.tip('punk', `${this.nm(p)} is your punk. Each morning he pays tribute and cleans your cell. Talk to him to stash contraband on him or set him as a lookout. Squeeze him too hard and he'll turn on you; treat him decently and he'll stay loyal.`);
  }
  punkLine() {
    const g = this.g, k = this.s.punk!;
    if (k.strain >= 60) return g.pick(['(He doesn\'t look up. His hands are shaking — not from fear.) What.', 'You need something else? Course you do.', '(He says nothing at all, and that\'s louder.)']);
    if (k.loyalty >= 70) return g.pick(['Hey. Anybody bothering you, you tell me. I see everything from down here.', 'Cell\'s done. Floor\'s done. Your blues are folded. You want coffee? I can get coffee.', 'Guard rotation\'s changed on the hall. Thought you\'d want to know.']);
    return g.pick(['What do you need.', 'Yeah?', '(He waits to be told.)']);
  }
  muleItem() { return this.g.inv.find((i) => i && ITEMS[i].contraband && !ITEMS[i].story) || null; }
  muleItemName() { const i = this.muleItem(); return i ? ITEMS[i].name : ''; }
  heldName() { const h = this.s.punk?.held; return h ? ITEMS[h].name : ''; }
  giveMule() { const k = this.s.punk!, i = this.muleItem(); if (!i) return; this.g.take(i); k.held = i; k.strain += 4; this.g.notify(`${k.name.split(' ')[0]} tucks the ${ITEMS[i].name} into his waistband. If anybody gets searched, it's him.`, 'info'); }
  takeMule() { const k = this.s.punk!; if (k.held && this.g.give(k.held)) k.held = null; }
  lookoutOn() { return !!this.s.punk && this.s.punk.lookoutUntil > this.g.time; }
  startLookout() { const k = this.s.punk!; k.lookoutUntil = this.g.time + 90; k.strain += 3; this.g.notify(`${k.name.split(' ')[0]} drifts after you, eyes on the doors. He'll whistle if a guard heads your way (90 min).`, 'info'); }
  squeezePunk() {
    const g = this.g, k = this.s.punk!; g.flags[`punk_extra_${g.day}`] = true;
    k.strain += 16; k.loyalty -= 10;
    if (g.rng.chance(0.6)) { g.give('cigs'); this.lastChoreLine = '(He digs a pack out of his sock — his last, by the look on his face.) Here.'; }
    else { g.money += 4; this.lastChoreLine = '(He turns out his pockets. Four dollars and a button.) That\'s it. That\'s everything.'; }
  }
  treatPunk() { const k = this.s.punk!; this.g.take('cigs'); k.loyalty = clamp(k.loyalty + 15, 0, 100); k.strain = Math.max(0, k.strain - 18); this.g.mood(2); }
  slapPunk() {
    const g = this.g, k = this.s.punk!, p = this.punkPerson();
    k.strain += 22; k.loyalty -= 12; this.addRep(2, 'the yard saw who he belongs to');
    if (p) { p.flash = 1; p.bark = g.pick(['...', 'Okay. Okay!', '(He takes it.)']); p.barkT = 2.5; }
  }
  releasePunk() { const k = this.s.punk!; this.addRep(-1, '', true); this.g.mood(3); this.log(`Let ${k.name.split(' ')[0]} go.`); this.s.punk = null; }
  private punkMorning() {
    const g = this.g, k = this.s.punk!, p = this.punkPerson(), nm = k.name.split(' ')[0];
    if (!p) { this.s.punk = null; return; }
    k.strain += 4; k.loyalty += k.strain < 30 ? 3 : -2;
    // services
    g.needs.hygiene = clamp(g.needs.hygiene + 12, 0, 100); g.mood(4);
    const paid = k.strain < 70 ? (g.rng.chance(0.55) ? (g.give('cigs'), 'a pack of cigarettes') : (g.money += 5, '$5')) : null;
    g.notify(`${nm} cleaned your cell before the count${paid ? ` and left ${paid} on your bunk` : ''}.`, 'good');
    // the mule gets searched sometimes
    if (k.held && g.rng.chance(0.1 + g.heat / 400)) {
      const it = ITEMS[k.held].name; k.held = null;
      if (k.loyalty < 40) { g.addHeat(12); g.notify(`Guards frisked ${nm} and found your ${it}. He told them whose it was. Heat +12.`, 'bad'); k.strain += 10; }
      else g.notify(`Guards frisked ${nm} and took your ${it}. He did two days in the hole and never said your name.`, 'warn');
    }
    if (k.loyalty >= 75 && g.rng.chance(0.25)) g.notify(`${nm}, quietly: "Rourke's crew tosses the east cells tomorrow. Just saying."`, 'info');
    // push a man far enough and he pushes back
    if (k.strain >= 60) {
      const r = g.rng.next();
      if (r < 0.3) { g.addHeat(15); g.infraction('Anonymous tip', 6, true); g.notify(`${nm} asked for protective custody this morning and gave them a list. Your name is the first thing on it. Heat +15.`, 'bad'); this.s.punk = null; this.addRep(-4, 'your punk ratted you out', true); return; }
      if (r < 0.52) { g.player.hp = Math.max(10, g.player.hp - 35); g.hitFlash = 1; g.mood(-12); g.notify(`You wake up to ${poss(nm)} fists and a sock full of batteries. He's done being yours. The yard thinks that's funny.`, 'bad'); this.s.punk = null; this.addRep(-6, 'your punk jumped you in your sleep'); this.bumpNpc(p, 12); return; }
      if (r < 0.74) { g.uw.adjust('count', -8, 'the Old Heads took your punk under their wing'); g.notify(`Brother Sol sent two old men to stand either side of ${nm} at breakfast. "This one's ours now. Go and find some dignity somewhere."`, 'warn'); this.s.punk = null; return; }
      g.notify(`${nm} wouldn't look at you at the count. Something's coming if you keep this up.`, 'warn');
    }
  }
  private lookoutTick() {
    const g = this.g, k = this.s.punk;
    if (!k || !this.lookoutOn()) return;
    const p = this.punkPerson(); if (!p) return;
    const pl = g.player;
    for (const gd of g.people) {
      if (gd.kind !== 'guard' || gd.hidden) continue;
      const d = dist(gd.x, gd.y, pl.x, pl.y);
      if (d > 7 * TILE || d < 3 * TILE) continue;
      if ((this.whistled.get(gd.id) || -99) > g.time - 25) continue;
      this.whistled.set(gd.id, g.time);
      p.bark = g.pick(PECK_BARKS.whistle); p.barkT = 2.5;
      g.notify(`${k.name.split(' ')[0]} whistles — ${gd.name} is heading your way.`, 'warn');
      return;
    }
  }

  // ───────────────────────── talk & yard texture ─────────────────────────
  repLine() {
    const g = this.g, p = this.cur!, mine = this.s.rep, theirs = this.npcRep(p);
    if (this.s.owner) return g.pick([`Don't talk to me. ${this.ownerName()} sees me talking to you, he'll want me doing his laundry too.`, '(He looks past you like you\'re furniture.) Run along. Somebody\'s waiting on his coffee.', 'Ain\'t you got a bunk to make?']);
    if (mine >= theirs + 30) return g.pick(['(He straightens up a little.) Hey. We good? We\'re good. I didn\'t say nothing to nobody.', 'Need something? I can get most things. For you, cheap.', '(He moves his tray so you can sit. Nobody asked him to.)']);
    if (theirs >= mine + 30) return g.pick(['Do I know you? No? Then why are you talking.', 'You\'re a fish, right? Smells like it. Go stand somewhere else.', '(He looks you up and down and decides you\'re not worth finishing the sentence for.)']);
    return g.pick(['Day\'s a day. You hanging in?', 'Watch the new screw on the hall. Writes you up for breathing.', 'You see Gaff\'s boys on the court? Somebody\'s gonna get stabbed over a free throw one of these days.', 'Food\'s worse. Didn\'t think that was possible.']);
  }
  /** Kroll preaches at whoever's in earshot; a beat later somebody nearby tells him what they think of it */
  private sermon() {
    const g = this.g, pl = g.player, k = g.npc(LONER.key);
    if (!k || k.hidden || k.hostile || k.barkT > 0 || g.period.id !== 'yard' || !g.uw.available(k) || dist(k.x, k.y, pl.x, pl.y) > 320 || !g.rng.chance(0.4)) return false;
    k.bark = g.pick(LONER.sermon); k.barkT = 3.6;
    const h = g.people.find((p) => p.kind === 'inmate' && p !== k && p !== pl && !p.hidden && g.uw.available(p) && p.barkT <= 0 && dist(p.x, p.y, k.x, k.y) < 170);
    if (h) { this.heckle = { p: h, t: 2.2 }; h.dir = Math.atan2(k.y - h.y, k.x - h.x); }
    return true;
  }
  private yardBark() {
    const g = this.g, pl = g.player, pr = g.period.id;
    if (pr === 'lockdown' || g.scene.active) return;
    const near = g.people.filter((p) => p.kind === 'inmate' && !p.key && g.uw.available(p) && p.barkT <= 0 && dist(p.x, p.y, pl.x, pl.y) < 170 && p.name !== this.s.punk?.name);
    if (!near.length) return;
    const p = g.pick(near), theirs = this.npcRep(p);
    let line: string | null = null;
    if (this.s.owner) line = g.pick(PECK_BARKS.mockOwned(this.ownerName()));
    else if (this.s.rep >= theirs + 35 && g.rng.chance(0.6)) line = g.pick(PECK_BARKS.defer);
    else if (theirs >= this.s.rep + 30 && this.s.rep < 35 && g.rng.chance(0.5)) line = g.pick(PECK_BARKS.dismiss);
    if (!line) return;
    p.bark = line; p.barkT = 3; p.dir = Math.atan2(pl.y - p.y, pl.x - p.x);
    if (this.s.owner) g.mood(-1);
  }
  /** two unaffiliated men near the player sort out who outranks whom, out loud */
  private npcPeck() {
    const g = this.g, pl = g.player;
    if (g.isLockdown() || g.scene.active) return;
    const men = g.people.filter((p) => p.kind === 'inmate' && !p.key && !g.uw.fidOf(p) && g.uw.available(p) && p.barkT <= 0 && dist(p.x, p.y, pl.x, pl.y) < 320);
    for (const a of men) for (const b of men) {
      if (a === b || dist(a.x, a.y, b.x, b.y) > 70) continue;
      if (this.npcRep(a) < this.npcRep(b) + 25) continue;
      a.bark = g.pick(PECK_BARKS.bully); a.barkT = 2.6; a.dir = Math.atan2(b.y - a.y, b.x - a.x);
      setTimeout(() => { if (b.barkT <= 0.5) { b.bark = g.pick(PECK_BARKS.cower); b.barkT = 2.4; b.dir = Math.atan2(a.y - b.y, a.x - b.x); } }, 1300);
      return;
    }
  }

  // ───────────────────────── questioning & the box ─────────────────────────
  private interrogation() {
    const g = this.g;
    const box = () => g.ui.choice('Solitary. Four walls, a drain, a light that never goes off.', [
      { text: 'Sit with your back to the wall. Count. Wait.', do: () => { this.addRep(3, 'you did your time in the box like a man'); g.mood(-4); } },
      { text: 'Bang on the door until somebody answers. Beg.', do: () => { this.addRep(-6, 'the whole tier heard you crying in the box'); g.mood(6); this.s.weak++; this.s.weakDay = g.day; } },
    ]);
    if (g.rng.chance(0.55) || (this.s.owner && g.rng.chance(0.8))) {
      g.ui.choice('Captain Rourke pulls up a chair. "You don\'t have to do this alone. Give me a name — who\'s moving what on the tier — and maybe this goes away."', [
        { text: 'Say nothing. Look at the wall.', do: () => { this.addRep(5, 'you kept your mouth shut for Rourke'); g.addHeat(4); setTimeout(box, 300); } },
        { text: 'Give him a name.', do: () => {
          g.addHeat(-15); this.addRep(-8, 'somebody saw you talking a long time with Rourke');
          const f = g.pick(['table', 'pier'] as const);
          g.uw.s.informed.push({ fid: f, day: g.day, leak: 0.5 });
          g.notify(`You give him a ${FACTIONS[f].short} name. He writes it down slowly, so you can watch.`, 'warn');
          setTimeout(box, 300);
        } },
        ...(this.s.owner ? [{ text: `Give him ${this.ownerName()}.`, do: () => { this.snitchOwner(g.npc('rourke') || null); setTimeout(box, 300); } }] : []),
      ]);
    } else box();
  }

  // ───────────────────────── marker (from the court) ─────────────────────────
  coverMarker(cash: number) {
    const g = this.g;
    this.s.marker = { owed: Math.ceil(cash * 1.5), due: g.day + 2 };
    this.log(`Nickels covered my $${cash} marker. I owe him $${this.s.marker.owed}.`);
    g.notify(`Nickels covered your marker. You owe him $${this.s.marker.owed} by Day ${this.s.marker.due}. Talk to him to pay.`, 'warn');
  }
  markerText() { const m = this.s.marker; if (!m) return ''; return this.g.money >= m.owed ? `$${m.owed}` : `${this.markerPacks()} packs`; }
  private markerPacks() { return Math.ceil((this.s.marker?.owed || 0) / this.g.uw.eco.cigPrice()); }
  canPayMarker() { const m = this.s.marker; return !!m && (this.g.money >= m.owed || this.g.count('cigs') >= this.markerPacks()); }
  payMarker() { const g = this.g, m = this.s.marker!; if (g.money >= m.owed) g.money -= m.owed; else for (let i = 0, n = this.markerPacks(); i < n; i++) g.take('cigs'); this.s.marker = null; this.log('Paid Nickels his marker.'); }

  // ───────────────────────── save / load ─────────────────────────
  save() { return this.s; }
  load(s: any) {
    if (!s) { this.s.snitchSeen = this.g.uw.s.snitch; return; } // pre-respect save: don't charge old snitching twice
    this.s = { ...fresh(), ...s, stats: { ...fresh().stats, ...(s.stats || {}) } };
    for (const k of this.s.transferred) { const p = this.pred(k); if (p) { p.hidden = true; p.x = -999; } }
    this.s.snitchSeen = Math.max(this.s.snitchSeen, 0);
  }
}
