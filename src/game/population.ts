// Greywater — the wider population: Cell Blocks B, C and D, the extra officers, the block timetable,
// simulation level of detail, and turnover (deaths, releases, the morning ferry, men who come back).
//
// ── Layout ──  A (main building, cells 1..11, the story cast) · B (cells 12..23) and C (24..35) mirrored
//   either side of the spine south of the yard · D (36..47) at the spine's south end. See map.buildSouthBlocks.
//   ~70 prisoners, player included: Block A full (22), the south blocks 15–16 each, a few bunks spare.
//
// ── Timetable ──  Staggered calls for the 54-seat canteen (see timetable()): B and D, the longest walks, are
//   called first (06:36 after the count, 11:40, and out of an early shower for dinner); C at 11:50 / 17:50
//   and last at breakfast; A a quarter hour into lunch and dinner. Each man eats POP.eatMins, then leaves.
//   Showers: B/D 17:00–17:30, A/C 17:30–18:00.
//
// ── Turnover ──  Releases are not replaced one for one. Each NPC death adds one to `replaceOwed`; every ferry
//   day brings 1–2 of what is owed. Separately, a newcomer (or a man coming back) arrives about once every
//   7–14 days (`nextFreshDay`), skipped and rescheduled when the prison is at capacity. So the count drifts a
//   little under target over a long sentence and refills slowly after a bad week.
//
// ── Public API (other systems call these) ──
//   pop.kill(p, cause, by?, opts?)  An inmate dies. Never the player; never a named (story) character
//                                   unless opts.allowNamed. Handles the body, the crowd, the guard call,
//                                   the stretcher, an investigation for violent deaths (soft lockdown,
//                                   yard closed, shakedown, heat on witnesses), the stripped bunk, his
//                                   crew's reaction (mourning, or a grudge / revenge hit), the journal
//                                   Record and the Old Heads' memorial tally. Returns true if he died.
//                                   cause: 'beating' | 'shanked' | 'riot' | 'heart' | 'age' | 'illness' |
//                                   'overdose' | any string. Violent causes: beating, shanked, riot, stabbed, killed.
//   pop.isDead(p)                   true once kill() has run (body may still be on the floor).
//   pop.release(p)                  walks a generic inmate out of the gate now (time served).
//   pop.living()                    living inmates, player included (hidden story fish count once landed).
//   pop.blockOf(p)                  'A' | 'B' | 'C' | 'D' | null (by cell).
//   pop.floor(p)                    the spot list for loitering on his own block's floor ('blockFloor' for A).
//   pop.replaceOwed / nextFreshDay  turnover state (see above); POP.replacePerFerry / POP.freshDays tune it.
//   pop.memorial                    names on the Old Heads' tally (newest last).
//
// ── Hooks into Game (one-liners) ──
//   constructor: after Underworld · goalFor: pop.goal(p) first · update: pop.update(dt) after the NPC loop,
//   NPC loop: pop.lodDt(p, dt) · knockout: pop.onKO(p, by) · onMinute: pop.onMinute(t) · canPass: pop.canPass(p, d)
//   walkTo: pop.pathOK() · serialize/load: pop.save() / pop.load(s.pop) · goalFor work/free: pop.floor(p)
import type { Game } from './game';
import type { Person } from './person';
import type { Door, BlockId } from '../world/map';
import { makePerson } from './person';
import { TILE } from '../world/map';
import { RNG, dist } from '../core/util';
import { world } from '../audio/world';
import { SKIN_TONES, HAIR_COLORS } from '../data/items';
import { FACTIONS, FID } from '../data/factions';
import type { Appearance } from '../render/people';
import {
  FIRST2, LAST2, NICKS2, PERSONAS, DEATH_BARKS, GUARD_DOWN_BARKS, MOURN_BARKS, MEMORIAL_BARKS, RETURN_BARKS, RETURNEE_LINES,
  GOODBYE_LINES, FAREWELL_BARKS, ARRIVAL_LINES, EXTRA_GUARDS,
} from '../data/population_data';

/** Tuning: everything that sets the pace of turnover lives here. */
export const POP = {
  target: 70,                 // prisoners, player included (what the blocks are filled to at the start)
  capacity: 70,               // the fortnightly newcomer is skipped (and rescheduled) at or above this many
  ferryDays: [1, 3, 5],       // Mon, Wed, Fri (g.day % 7)
  ferryAt: 580,               // 09:40
  replacePerFerry: [1, 2],    // deaths are replaced: each ferry day brings this many (min..max) of what is owed
  freshDays: [7, 14],         // and one new face arrives every this-many days, deaths or not
  returnChance: 0.4,          // an arrival is a returning prisoner (if someone has been out 4+ days)
  gangShare: 0.37,            // crews stay a minority: about 35–40% of inmates
  lifers: 0.22,               // share of generic inmates with no release date
  sentence: [20, 480],        // days left for the rest: ~one release every 10 days on average, matching the fresh-arrival rate so the count holds near target
  koDeath: 0.008,             // chance a knockout kills (plus frailty)
  koDeathFrail: 0.05,
  koDeathAgain: 0.06,         // second knockout the same day ("beaten while already hurt")
  playerKoDeathAgain: 0.12,   // the player only kills a man he already put down once today
  overdose: 0.005,            // per day, whole prison
  natural: 0.00025,           // per day per year over 58 …
  naturalFrail: 0.0008,       // … plus this × frailty
  lodFar: { x: 1100, y: 680 },// off-screen distance (px) beyond which inmates tick at 1/3 rate
  pathBudget: 8,              // A* runs per frame
  lockMinutes: 45,            // soft lockdown after a violent death: cell doors locked this long…
  lockGrace: 12,              // …once the men have had this many minutes to walk home (stragglers are walked in by the guards)
  deskMins: 25,               // minutes in each hour a block officer spends at his desk
  eatMins: 22,                // how long a man sits over a meal once he reaches the canteen
};

const VIOLENT = new Set(['beating', 'shanked', 'riot', 'stabbed', 'killed']);
const CAUSE_TEXT: Record<string, string> = {
  beating: 'beaten to death', shanked: 'stabbed', stabbed: 'stabbed', riot: 'killed in the riot', killed: 'killed',
  heart: 'heart attack', age: 'died in his sleep', illness: 'illness', overdose: 'overdose',
};

interface Info { gid: string; age: number; frail: number; sentence: number; persona?: string; rep: number; koDay?: number; kos?: number; arrival?: boolean; returned?: number }
interface DeadRec { gid: string; name: string; number: string; cause: string; day: number; by?: string; fid?: FID | null; violent: boolean }
interface RosterRec { gid: string; name: string; nick?: string; ap: Appearance; fid: FID | null; rel: number; rep: number; age: number; frail: number; persona?: string; day: number; times: number }
interface ArrivalRec { gid: string; name: string; nick?: string; ap: Appearance; fid: FID | null; rel: number; rep: number; age: number; frail: number; persona?: string; sentence: number; cell: number; speed: number; returned?: number }
interface Death { p: Person; cause: string; by?: Person; violent: boolean; t: number; stage: 'down' | 'fetch' | 'carry' | 'return'; crowd: Person[]; carriers: Person[]; called: boolean; tStage: number; seen: boolean }
interface Leaving { p: Person; t: number; said: boolean }

const A = (x: number, y: number) => ({ x: x * TILE + 16, y: y * TILE + 16 });
/** Patrols of the extra officers (tile coords). Corridors: B y72 x13..44 · C y72 x51..82 · D y86 x32..63; the spine is x47..48. */
const DAY_ROUTES: Record<string, [number, number][]> = {
  'Ofc. Kaplan': [[13, 72], [44, 72], [28, 68], [28, 76], [13, 72], [28, 72]],
  'Ofc. Ruiz': [[60, 24], [80, 24], [74, 24], [85, 34], [74, 24], [45, 24]],
  'Ofc. Vance': [[30, 60], [47, 61], [47, 70], [47, 61], [66, 61], [75, 58], [47, 61]],
  'Ofc. Sutter': [[28, 72], [29, 64], [29, 58], [40, 60], [29, 64], [13, 72], [44, 72]],
  'Ofc. Haskell': [[51, 72], [82, 72], [66, 68], [67, 76], [66, 72], [66, 64], [66, 58], [66, 64]],
  'Ofc. Merritt': [[32, 86], [63, 86], [47, 82], [48, 89], [47, 86], [47, 76], [47, 86]],
  'Ofc. Lynch': [[47, 64], [47, 78], [47, 84], [58, 86], [47, 84], [47, 64], [29, 61], [66, 61], [47, 61]],
};
/** Round-the-clock officers walk only their block's corridor after lights out (two waypoints = the night beat). */
const NIGHT_ROUTES: Record<string, [number, number][]> = {
  'Ofc. Sutter': [[13, 72], [44, 72]], 'Ofc. Haskell': [[51, 72], [82, 72]], 'Ofc. Merritt': [[32, 86], [63, 86]],
};
/** Desk duty: which officer staffs each block's desk, by day or by night, and when in the hour (offset staggers the blocks). */
const DESK_DUTY: Record<string, { blk: 'B' | 'C' | 'D'; when: 'day' | 'night' | 'any'; off: number }> = {
  'Ofc. Kaplan': { blk: 'B', when: 'day', off: 0 }, 'Ofc. Sutter': { blk: 'B', when: 'night', off: 0 },
  'Ofc. Haskell': { blk: 'C', when: 'any', off: 40 }, 'Ofc. Merritt': { blk: 'D', when: 'any', off: 20 },
};
const INTAKE = { x: 74, y: 24 };
const INFIRMARY = [{ x: 47, y: 31 }, { x: 47, y: 32 }];

export class Population {
  rng: RNG;
  /** the tuning table (exposed for tests and balancing) */
  tune = POP;
  info = new Map<number, Info>();
  dead: DeadRec[] = [];
  released: RosterRec[] = [];
  memorial: string[] = [];
  deaths: Death[] = [];
  leaving = new Map<number, Leaving>();
  deadIds = new Set<number>();
  lockUntil = 0;
  /** when the investigation lockdown's cell doors lock (0 = no soft lockdown) */
  lockFrom = 0;
  natural: { gid: string; at: number; cause: string; day: number } | null = null;
  pendingRelease: string[] = [];
  /** deaths not yet replaced by the ferry (1–2 come per ferry day) */
  replaceOwed = 0;
  /** the day on or after which the next unprompted newcomer comes in on the ferry */
  nextFreshDay = 0;
  private nextGid = 1;
  private frame = 0; private paths = 0;
  private lodAcc = new Map<number, number>();
  private barkT = 4; private mournUntil = 0; private mournFid: FID | null = null;
  private crowdOf = new Map<number, { x: number; y: number }>();
  private meals = new Map<number, { M: number; day: number; at: number }>();
  private stripped = new Map<number, unknown>();
  private recog: { p: Person; until: number } | null = null;

  constructor(public g: Game) {
    this.rng = new RNG(((g.seed ^ 0x51ed5eed) >>> 0) || 1);
    // Block A's generic inmates already exist (seeded by the save): give them ages, health and sentences
    let ai = 0;
    for (const p of g.people) if (p.kind === 'inmate' && !p.key && !g.uw.fishP.includes(p)) this.info.set(p.id, this.traits(`A${ai++}`));
    g.uw.fishP.forEach((p, i) => this.info.set(p.id, { ...this.traits(`F${i}`), sentence: this.rng.int(60, 300), age: this.rng.int(19, 24) }));
    this.spawnSouth();
    this.spawnGuards();
    this.nextFreshDay = g.day + this.rng.int(POP.freshDays[0], POP.freshDays[1]);
    for (const [x, y] of [[9.5, 92.5], [85.5, 92.5]]) g.searchlights.push({ x: x * TILE + 16, y: y * TILE + 16, cx: 0, cy: 0, r: 2.6 * TILE, a: this.rng.range(0, 6.28), spd: this.rng.range(0.25, 0.4) });
  }

  // ───────────────────────── setup ─────────────────────────
  private traits(gid: string, age?: number): Info {
    const r = this.rng;
    age ??= r.chance(0.15) ? r.int(55, 72) : r.int(19, 54);
    const sick = r.chance(0.08);
    const frail = Math.min(1, r.range(0, 0.25) + Math.max(0, age - 50) / 45 + (sick ? 0.35 : 0));
    const persona = r.chance(0.35) ? r.pick(Object.keys(PERSONAS)) : undefined;
    return { gid, age, frail, sentence: r.chance(POP.lifers) || age > 64 ? -1 : r.int(POP.sentence[0], POP.sentence[1]), persona, rep: r.int(-10, 30) };
  }
  /** A fresh face from the wide pools: age shows in the hair, the beard and the walk. */
  private makeAp(age: number): Appearance {
    const r = this.rng, old = age >= 52;
    const hairColor = old ? r.pick(['#8d8d8d', '#e9e4da', '#8d8d8d', r.pick(HAIR_COLORS.slice(0, 3))]) : r.pick(HAIR_COLORS.slice(0, 7));
    const hairStyle = old && r.chance(0.35) ? 7 : r.pick([0, 0, 1, 1, 2, 3, 4, 5, 6, 7, 8]);
    return {
      skin: r.pick(SKIN_TONES), hairStyle, hairColor, facial: old ? r.int(1, 4) : r.int(0, 4),
      build: r.int(0, 3), mark: r.chance(0.3) ? r.int(1, 4) : 0, outfit: 'inmate', number: String(r.int(10000, 99999)),
    };
  }
  private nameFor() {
    const r = this.rng, taken = new Set(this.g.people.map((p) => p.name));
    for (let i = 0; i < 20; i++) { const n = `${r.pick(FIRST2)} ${r.pick(LAST2)}`; if (!taken.has(n)) return n; }
    return `${r.pick(FIRST2)} ${r.pick(LAST2)}`;
  }
  private spawnInmate(cell: number, slot: number, info: Info, o: { name?: string; nick?: string; ap?: Appearance; hidden?: boolean } = {}) {
    const g = this.g, c = g.map.cells[cell - 1];
    const ap = o.ap || this.makeAp(info.age);
    const p = makePerson({ name: o.name || this.nameFor(), nick: o.nick !== undefined ? o.nick || undefined : this.rng.chance(0.35) ? this.rng.pick(NICKS2) : undefined, kind: 'inmate', ap,
      x: (c.x + 1 + slot) * TILE + 16, y: (c.y + 1) * TILE + 16, cell, job: this.rng.pick(['laundry', 'kitchen', 'workshop', undefined, undefined, undefined]),
      speed: Math.max(46, this.rng.range(56, 70) - Math.max(0, info.age - 45) * 0.5), hidden: o.hidden });
    g.people.push(p);
    this.info.set(p.id, info);
    return p;
  }
  /** Blocks B, C, D: 46 men over 35 cells (most doubled, a few singles and empty cells for the ferry);
   *  the last Block B cell (23) is held for the two story fish off the ferry. Crews cluster by block the way
   *  real tiers do: the Syndicate on B (west, by the weights), the Dock Boys on C (east, by the court),
   *  the Old Heads on D, each with a few strays elsewhere. 17 of 46 inked (with Block A, ~37% overall). */
  private spawnSouth() {
    const g = this.g;
    const OCC: Record<string, number[]> = { B: [2, 2, 1, 2, 2, 0, 2, 1, 2, 0, 1, 0], C: [2, 2, 2, 0, 1, 2, 2, 1, 2, 2, 0, 0], D: [2, 1, 2, 2, 0, 2, 2, 2, 0, 1, 1, 0] };
    const CREW: Record<string, Record<number, (FID | null)[]>> = {
      B: { 0: ['table', 'table'], 1: ['table', null], 3: [null, 'table'], 6: [null, 'pier'], 8: ['count', null] },
      C: { 4: ['pier'], 5: ['pier', 'pier'], 8: ['pier', null], 1: [null, 'table'], 6: ['count', null] },
      D: { 2: ['count', null], 3: [null, 'count'], 7: ['count', null], 0: ['table', null], 5: [null, 'pier'] },
    };
    let bi = 0;
    for (const blk of ['B', 'C', 'D']) {
      const cells = g.map.cells.filter((c) => c.block === blk);
      cells.forEach((c, i) => {
        for (let s = 0; s < (OCC[blk][i] || 0); s++) {
          const p = this.spawnInmate(c.id, s, this.traits(`B${bi++}`));
          const f = CREW[blk][i]?.[s];
          if (f) g.uw.enlist(p, f);
        }
      });
    }
    const fishCell = g.map.cells.filter((c) => c.block === 'B').pop()!;
    g.uw.fishP.forEach((f) => { f.cell = fishCell.id; });
  }
  private spawnGuards() {
    const g = this.g, r = this.rng;
    const routes = DAY_ROUTES;
    EXTRA_GUARDS.forEach((eg, i) => {
      const ap: Appearance = { skin: r.pick(SKIN_TONES), hairStyle: eg.name === 'Ofc. Ruiz' ? 5 : r.int(0, 2), hairColor: r.pick(HAIR_COLORS), facial: eg.name === 'Ofc. Ruiz' ? 0 : r.int(0, 4), build: r.int(1, 3), mark: 0, outfit: 'guard' };
      const rt = routes[eg.name];
      const gd = makePerson({ name: eg.name, kind: 'guard', ap, x: rt[0][0] * TILE + 16, y: rt[0][1] * TILE + 16, speed: 66, gstate: 'patrol' });
      gd.route = rt.map(([x, y]) => ({ x, y })); gd.routeI = i;
      g.people.push(gd);
      g.uw.guards.ensure(gd);
    });
  }

  // ───────────────────────── queries ─────────────────────────
  blockOf(p: Person): BlockId | null { const c = p.cell ? this.g.map.cells[p.cell - 1] : null; return c ? c.block : null; }
  /** Spot list for hanging about on his own block's floor (free time, work without a job). */
  floor(p: Person) { const b = this.blockOf(p); return !b || b === 'A' ? 'blockFloor' : `blockFloor${b}`; }
  isDead(p: Person) { return this.deadIds.has(p.id); }
  living() { return this.g.people.filter((p) => (p.kind === 'inmate' || p.kind === 'player') && !this.deadIds.has(p.id) && !this.leaving.has(p.id) && !(p.hidden && p.x < -100)); }
  private occupancy() {
    const n: Record<number, number> = {};
    for (const p of this.g.people) if ((p.kind === 'inmate' || p.kind === 'player') && p.cell && !this.deadIds.has(p.id) && !this.leaving.has(p.id)) n[p.cell] = (n[p.cell] || 0) + 1;
    return n;
  }
  private near(p: { x: number; y: number }, w = 760, h = 460) { const pl = this.g.player; return Math.abs(p.x - pl.x) < w && Math.abs(p.y - pl.y) < h; }
  private gateDoors(p: Person): Door[] {
    const m = this.g.map, c = p.cell ? m.cells[p.cell - 1] : null;
    const b = c?.block;
    const tags = b && b !== 'A' ? [`blockgate${b}`, `walkgate${b}`, 'yarddoor'] : ['blockgate'];
    return [c?.door, ...m.doors.filter((d) => d.tag && tags.includes(d.tag))].filter(Boolean) as Door[];
  }
  /** Doors an inmate's block uses on the way home (for the lights-out safety net). */
  homeDoors(p: Person) { return this.gateDoors(p); }

  // ───────────────────────── hooks ─────────────────────────
  /** Men from the south blocks (B, C, D) may always pass the yard door: it is their only way between the main
   *  building and their block (their own gate and walk still lock at lights-out). The player never gets this. */
  canPass(p: Person, d: Door) {
    if (d.lock !== 'yard' || p.kind !== 'inmate') return false;
    const b = this.blockOf(p);
    return !!b && b !== 'A';
  }
  /** Path budget: false when this frame already ran its share of A* searches. */
  pathOK() { if (this.paths >= POP.pathBudget) return false; this.paths++; return true; }
  /** Level of detail: far off-screen inmates tick every third frame with the time they missed. 0 = skip. */
  lodDt(p: Person, dt: number) {
    if (p.kind !== 'inmate' || p.hostile || this.g.scene.owns(p)) return dt;
    const pl = this.g.player;
    if (Math.abs(p.x - pl.x) < POP.lodFar.x && Math.abs(p.y - pl.y) < POP.lodFar.y) { this.lodAcc.delete(p.id); return dt; }
    const acc = (this.lodAcc.get(p.id) || 0) + dt;
    if ((this.frame + p.id) % 3 !== 0 && acc < 0.15) { this.lodAcc.set(p.id, acc); return 0; }
    this.lodAcc.set(p.id, 0);
    return Math.min(acc, 0.15);
  }

  /** Goals that outrank the ambient plan: stretcher crews, the crowd round a body, men walking out,
   *  a soft lockdown, and the block timetable (two sittings; B and D are called early because their walk is long). */
  goal(p: Person): { x: number; y: number; tag: string } | null {
    const g = this.g;
    if (p.kind === 'staff' && p.name === 'Orderly') { const d = this.deaths.find((x) => x.carriers.includes(p)); return d ? this.carrierGoal(d, p) : { ...INFIRMARY[0], tag: 'pop' }; }
    if (p.kind !== 'inmate' || this.deadIds.has(p.id)) return null;
    const lv = this.leaving.get(p.id); if (lv) return { ...INTAKE, tag: 'pop' };
    const cg = this.crowdOf.get(p.id); if (cg) return { ...cg, tag: 'pop' };
    if (!p.cell) return null;
    const c = g.map.cells[p.cell - 1];
    const cell = { x: c.x + 1 + (p.id % 2), y: c.y + 1, tag: 'cell' };
    if (g.uw.solitary.has(p.id)) return null;
    if (g.time < this.lockUntil) return cell;
    if (p.key) return null;
    const t = g.time % 1440, pr = g.period.id;
    const S = g.map.spots, pick = (n: string) => { const a = S[n]; const s = a[(p.id * 7 + Math.floor(g.time / 45)) % a.length]; return { ...s, tag: n }; };
    return this.timetable(p, c.block, t, pr, pick, cell);
  }

  /** The block timetable. The canteen seats 54 and the walk from the south blocks takes most of a meal, so
   *  blocks are called at different times and every man eats for POP.eatMins once he gets there, then leaves:
   *  B and D are called first (straight after the count, 20 minutes before lunch, out of an early shower),
   *  C ten minutes before the bell, A — two minutes away — a quarter of an hour after it. Breakfast is
   *  squeezed by the 06:35 count, so there A eats first (07:00), B/D next, and C is let out last (07:25)
   *  and finishes into the work period.
   *  Showers: B and D 17:00–17:30 (the rest of them go straight in to dinner), A and C 17:30–18:00.
   *  Story characters (p.key) never get here. */
  private timetable(p: Person, blk: BlockId, t: number, pr: string, pick: (n: string) => { x: number; y: number; tag: string }, cell: { x: number; y: number; tag: string }) {
    const first = blk === 'B' || blk === 'D';
    const home = () => pick(blk === 'A' ? 'blockFloor' : `blockFloor${blk}`);
    if (pr === 'shower') {
      if (first) return t < 1050 && p.id % 2 ? pick('shower') : this.eat(p, 1080, t, pick) || home();
      return t < 1050 ? cell : p.id % 2 ? pick('shower') : blk === 'C' && t >= 1070 ? this.eat(p, 1080, t, pick) || home() : cell;
    }
    if (first && ((pr === 'rollcall' && t >= 396 && t < 420) || (pr === 'work' && t >= 700))) return this.eat(p, t < 600 ? 420 : 720, t, pick) || home();
    if (blk === 'C' && pr === 'work' && t >= 710) return this.eat(p, 720, t, pick) || home();
    if (blk === 'C' && pr === 'work' && t < 520) { const e = this.eat(p, 420, t, pick); if (e) return e; } // C breakfasts last, into work time
    if (pr !== 'meal') return null;
    const M = t < 600 ? 420 : t < 900 ? 720 : 1080;
    if (blk === 'A' && M !== 420 && t < M + 15) return home(); // the first men in from the south get the seats
    if (blk === 'C' && M === 420 && t < 445) return cell;      // ...and at breakfast A eats first, C goes last
    return this.eat(p, M, t, pick) || (M === 420 && p.job ? pick(`job_${p.job}`) : home());
  }
  /** Canteen for meal M: the serving line, then a seat for POP.eatMins. null once he has eaten. */
  private eat(p: Person, M: number, t: number, pick: (n: string) => { x: number; y: number; tag: string }) {
    const g = this.g, e = this.meals.get(p.id), day = g.day;
    if (e && e.M === M && e.day === day) {
      if (t - e.at >= POP.eatMins) return null;
      return t - e.at < 5 ? pick('servingLine') : pick('canteenSeat');
    }
    if (g.roomOf(p)?.id === 'canteen') this.meals.set(p.id, { M, day, at: t });
    return pick('servingLine');
  }

  update(dt: number) {
    const g = this.g;
    this.frame++; this.paths = 0;
    for (const d of [...this.deaths]) this.deathTick(d, dt);
    for (const lv of [...this.leaving.values()]) this.leaveTick(lv, dt);
    this.barkT -= dt;
    if (this.barkT <= 0) { this.barkT = g.rng.range(4, 8); this.ambientBark(); }
    if (this.recog && g.time > this.recog.until) this.recog = null;
  }

  onMinute(t: number) {
    const g = this.g;
    this.nightShift(t);
    if (t === 360) this.morning();
    if (t === 485) for (const gid of this.pendingRelease.splice(0)) { const p = this.byGid(gid); if (p) this.release(p); }
    if (t === POP.ferryAt && POP.ferryDays.includes(g.day % 7)) this.ferry();
    if (this.natural && g.day === this.natural.day && t >= this.natural.at) this.fireNatural();
    if (this.lockFrom && g.time >= this.lockFrom && !this.herded) this.herd();
    if (this.lockUntil && g.time >= this.lockUntil) { this.lockUntil = 0; this.lockFrom = 0; this.herded = false; g.applySchedule(); g.notify('The investigation lockdown is lifted. Movement resumes.', 'info'); }
  }

  onKO(p: Person, by: Person) {
    const g = this.g, inf = this.info.get(p.id);
    if (!inf || p.kind !== 'inmate' || p.key) return;
    const again = inf.koDay === g.day;
    inf.koDay = g.day; inf.kos = again ? (inf.kos || 1) + 1 : 1;
    const chance = by === g.player ? (again ? POP.playerKoDeathAgain : 0) : POP.koDeath + inf.frail * POP.koDeathFrail + (again ? POP.koDeathAgain : 0);
    if (g.rng.chance(chance)) this.kill(p, 'beating', by);
  }

  // ───────────────────────── death ─────────────────────────
  kill(p: Person, cause: string, by?: Person, opts: { allowNamed?: boolean; quiet?: boolean } = {}): boolean {
    const g = this.g;
    if (p === g.player || p.kind !== 'inmate' || this.deadIds.has(p.id)) return false;
    if (p.key && !opts.allowNamed) return false;
    const violent = VIOLENT.has(cause);
    this.deadIds.add(p.id);
    this.replaceOwed++; // the ferry will bring someone for his bunk, in time
    p.dead = true;
    p.hp = 0; p.ko = 1e9; p.hostile = false; p.sleeping = false; p.moving = false; p.path = []; p.act = undefined; p.bark = undefined; p.barkT = 0; p.carry = false;
    this.leaving.delete(p.id);
    const fid = g.uw.fidOf(p);
    const inf = this.info.get(p.id);
    this.dead.push({ gid: inf?.gid || `X${p.id}`, name: p.name, number: p.ap.number || '', cause, day: g.day, by: by?.name, fid, violent });
    this.memorial.push(p.nick ? `${p.name} "${p.nick}"` : p.name);
    const what = CAUSE_TEXT[cause] || cause;
    g.uw.log(`${this.nm(p)} (GW-${p.ap.number}) died: ${what}.${fid === 'count' || this.memorial.length ? ` The Old Heads' tally: ${this.memorial.length}.` : ''}`);
    if (p.hidden) { this.removePerson(p); return true; } // off the island / out of sight: just the paperwork
    const seen = this.near(p, 900, 560);
    if (!opts.quiet) g.notify(seen ? `${this.nm(p)} is down and not getting up.` : `Word travels the tiers: ${this.nm(p)} is dead (${what}).`, 'bad');
    const d: Death = { p, cause, by, violent, t: 0, stage: 'down', crowd: [], carriers: [], called: false, tStage: 0, seen };
    // a few men drift over and stand round him
    if (!g.isLockdown()) {
      const cand = g.people.filter((q) => q.kind === 'inmate' && q !== p && !q.hidden && !this.deadIds.has(q.id) && q.ko <= 0 && !q.hostile && !g.scene.owns(q) && dist(q.x, q.y, p.x, p.y) < 230)
        .sort((a, b) => dist(a.x, a.y, p.x, p.y) - dist(b.x, b.y, p.x, p.y)).slice(0, 5);
      cand.forEach((q, i) => {
        const a = (i / Math.max(1, cand.length)) * Math.PI * 2 + 0.4;
        const tx = Math.floor((p.x + Math.cos(a) * 34) / TILE), ty = Math.floor((p.y + Math.sin(a) * 28) / TILE);
        this.crowdOf.set(q.id, g.map.solidAt(tx, ty) ? { x: Math.floor(q.x / TILE), y: Math.floor(q.y / TILE) } : { x: tx, y: ty });
        d.crowd.push(q);
      });
    }
    this.deaths.push(d);
    // aftermath that doesn't wait for the stretcher
    if (fid) {
      this.mournFid = fid; this.mournUntil = g.time + 1440;
      const byF = by ? g.uw.fidOf(by) : null;
      if (violent && by === g.player) { g.uw.adjust(fid, -40, `you killed ${this.nm(p)}`); if (!g.uw.s.hit) g.uw.s.hit = { fid, why: 'revenge' }; g.uw.log(`${FACTIONS[fid].name} want blood for ${this.nm(p)}.`); }
      else if (violent && byF && byF !== fid) { g.flags.lastBrawl = -9; g.uw.s.shock[fid] = (g.uw.s.shock[fid] || 0) + 0.3; g.uw.log(`${FACTIONS[fid].name} swear to answer for ${this.nm(p)}. ${FACTIONS[byF].name} are on notice.`); }
    }
    if (violent) this.investigate(d);
    return true;
  }
  private investigate(d: Death) {
    const g = this.g, pl = g.player;
    if (!g.isLockdown() && !this.lockUntil) { this.lockFrom = g.time + POP.lockGrace; this.lockUntil = this.lockFrom + POP.lockMinutes; this.herded = false; g.notify('Lockdown: all inmates back to their cells while the guards work the scene.', 'warn'); }
    if (g.period.id === 'yard') { g.uw.yardClosed = true; for (const door of g.map.doors) if (door.lock === 'yard') door.locked = true; }
    g.uw.s.shakePlan = true;
    if (dist(pl.x, pl.y, d.p.x, d.p.y) < 8 * TILE && g.los(pl.x, pl.y - 12, d.p.x, d.p.y - 12)) {
      g.addHeat(d.by === pl ? 30 : 8);
      if (d.by === pl) g.infraction('Suspected in an inmate death', 20);
      else g.notify('Guards are taking the names of everyone who saw it. Yours is on the list. Heat +8.', 'warn');
    }
  }
  private carrierGoal(d: Death, o: Person) {
    const i = d.carriers.indexOf(o), b = d.p;
    if (d.stage === 'fetch') return { x: Math.floor(b.x / TILE) + (i ? 1 : -1), y: Math.floor(b.y / TILE), tag: 'pop' };
    if (d.stage === 'carry') { if (i === 0) return { ...INFIRMARY[0], tag: 'pop' }; const l = d.carriers[0]; return { x: Math.floor(l.x / TILE), y: Math.floor(l.y / TILE), tag: 'pop' }; }
    return { ...INFIRMARY[i % 2], tag: 'pop' };
  }
  private deathTick(d: Death, dt: number) {
    const g = this.g, b = d.p;
    d.t += dt; d.tStage += dt;
    const onScreen = this.near(b, 900, 560);
    if (d.t > 2.5 && !d.called) {
      d.called = true;
      const gd = g.people.filter((q) => q.kind === 'guard' && !q.hidden && q.gstate !== 'chase' && !g.scene.owns(q)).sort((a, c) => dist(a.x, a.y, b.x, b.y) - dist(c.x, c.y, b.x, b.y))[0];
      if (gd) { gd.gstate = 'investigate'; gd.lastSeen = { x: b.x, y: b.y }; gd.alert = Math.max(gd.alert, 0.3); gd.lostT = 0; gd.bark = g.pick(GUARD_DOWN_BARKS); gd.barkT = 3; }
    }
    if (d.stage === 'down') {
      if (d.t > 1 && d.crowd.length && g.rng.chance(dt * 0.8)) { const q = g.pick(d.crowd); if (q.barkT <= 0) { q.bark = g.pick(DEATH_BARKS); q.barkT = 2.6; q.dir = Math.atan2(b.y - q.y, b.x - q.x); } }
      if (d.t > 6) {
        if (!onScreen || d.t > 90) return this.finish(d); // nobody watching: he's already gone when you get there
        if (this.deaths.filter((x) => x.carriers.length).length >= 2) return; // two stretcher crews on the island; the rest wait their turn
        d.stage = 'fetch'; d.tStage = 0;
        for (let i = 0; i < 2; i++) {
          const ap: Appearance = { skin: g.pick(SKIN_TONES), hairStyle: g.rng.int(0, 2), hairColor: g.pick(HAIR_COLORS.slice(0, 4)), facial: 0, build: 1, mark: 0, outfit: 'nurse' };
          const o = makePerson({ name: 'Orderly', kind: 'staff', ap, x: (48 + i) * TILE + 16, y: 27 * TILE + 16, speed: 74 });
          d.carriers.push(o); g.people.push(o);
        }
      }
      return;
    }
    const [c0, c1] = d.carriers;
    if (d.stage === 'fetch') {
      for (const o of d.carriers) if (dist(o.x, o.y, b.x, b.y) < 70) o.dir = Math.atan2(b.y - o.y, b.x - o.x);
      if (dist(c0.x, c0.y, b.x, b.y) < 46 && dist(c1.x, c1.y, b.x, b.y) < 52) { d.stage = 'carry'; d.tStage = 0; this.releaseCrowd(d); }
      else if (d.tStage > 40 || (!onScreen && d.tStage > 8)) { d.stage = 'carry'; d.tStage = 0; this.releaseCrowd(d); c0.x = b.x - 18; c0.y = b.y; c1.x = b.x + 18; c1.y = b.y; }
      return;
    }
    if (d.stage === 'carry') {
      // the body rides between the two of them on the stretcher
      const mx = (c0.x + c1.x) / 2, my = (c0.y + c1.y) / 2;
      b.x += (mx - b.x) * Math.min(1, dt * 10); b.y += (my + 2 - b.y) * Math.min(1, dt * 10);
      if (dist(c1.x, c1.y, c0.x, c0.y) > 40) { const a = Math.atan2(c1.y - c0.y, c1.x - c0.x); c1.x = c0.x + Math.cos(a) * 36; c1.y = c0.y + Math.sin(a) * 36; }
      const there = Math.floor(c0.x / TILE) === INFIRMARY[0].x && Math.floor(c0.y / TILE) === INFIRMARY[0].y;
      if (there || d.tStage > 70 || (!this.near(b, 900, 560) && d.tStage > 6)) { this.finish(d, true); }
      return;
    }
    if (d.stage === 'return') {
      if (d.tStage > 6 || !this.near(c0, 900, 560)) { for (const o of d.carriers) this.removePerson(o); this.deaths.splice(this.deaths.indexOf(d), 1); }
    }
  }
  /** Investigation lockdown: every cell door locked as at night, once the men have had time to get home. The block gates
   *  stay as the timetable has them so the stretcher crew (staff can't pass a locked cell-type door) can still reach a body. */
  cellsLocked() { return !!this.lockFrom && this.g.time >= this.lockFrom && this.g.time < this.lockUntil; }
  private herded = false;
  /** Called from Game.applySchedule. */
  afterSchedule() {
    if (!this.cellsLocked()) return;
    for (const c of this.g.map.cells) c.door.locked = true;
  }
  /** The doors go: anyone still out is walked in by the guards (the player too, unless he's on the run). */
  private herd() {
    const g = this.g, pl = g.player;
    this.herded = true;
    for (const p of g.people) {
      if (p.kind !== 'inmate' || p.hidden || !p.cell || p.ko > 0 || p.hostile || this.deadIds.has(p.id) || this.leaving.has(p.id) || g.scene.owns(p) || g.uw.solitary.has(p.id) || g.inOwnCell(p)) continue;
      if (p.key && this.goal(p)?.tag !== 'cell') continue;
      const c = g.map.cells[p.cell - 1];
      this.crowdOf.delete(p.id);
      p.x = (c.x + 1 + (p.id % 2)) * TILE + 16; p.y = (c.y + 1) * TILE + 16; p.path = []; p.moving = false;
    }
    for (const d of this.deaths) d.crowd = d.crowd.filter((q) => this.crowdOf.has(q.id));
    if (!g.inOwnCell(pl) && pl.cell && !g.flags.busting && !g.flags.escaping && !g.scene.active && !g.ended && pl.ko <= 0) {
      const c = g.map.cells[pl.cell - 1];
      pl.x = (c.x + 2) * TILE + 16; pl.y = (c.y + 1) * TILE + 16; pl.path = []; pl.sleeping = false;
      g.notify('A guard walks you back to your cell. The doors lock behind you.', 'warn');
    } else g.notify('Cell doors locked for the investigation.', 'warn');
    g.applySchedule();
  }
  private releaseCrowd(d: Death) { for (const q of d.crowd) this.crowdOf.delete(q.id); d.crowd = []; }
  private finish(d: Death, carried = false) {
    this.releaseCrowd(d);
    const p = d.p, cell = p.cell;
    this.removePerson(p);
    if (cell) this.stripBunk(cell);
    if (carried && d.carriers.length) { d.stage = 'return'; d.tStage = 0; }
    else { for (const o of d.carriers) this.removePerson(o); this.deaths.splice(this.deaths.indexOf(d), 1); }
  }
  private removePerson(p: Person) {
    const g = this.g, i = g.people.indexOf(p);
    if (i >= 0) g.people.splice(i, 1);
    g.uw.members.delete(p.id);
    this.crowdOf.delete(p.id); this.lodAcc.delete(p.id);
  }
  /** His bunk is stripped to the springs: a folded pile of linen until somebody new gets the cell. */
  private stripBunk(cell: number) {
    const m = this.g.map, c = m.cells[cell - 1];
    if (this.stripped.has(cell)) return;
    const d = m.deco('linen', c.x + 1, c.top ? c.y : c.y + 2, 1, 1, { seed: cell });
    this.stripped.set(cell, d);
  }
  private unstrip(cell: number) {
    const d = this.stripped.get(cell); if (!d) return;
    const m = this.g.map, i = m.decos.indexOf(d as never); if (i >= 0) m.decos.splice(i, 1);
    this.stripped.delete(cell);
  }

  // ───────────────────────── natural causes & morning book-keeping ─────────────────────────
  private morning() {
    const g = this.g;
    // sentences tick down; release day comes after the count
    for (const p of g.people) {
      const inf = this.info.get(p.id);
      if (!inf || p.kind !== 'inmate' || p.hidden || this.deadIds.has(p.id) || inf.sentence < 0) continue;
      inf.sentence--;
      if (inf.sentence <= 0 && !g.uw.solitary.has(p.id)) this.pendingRelease.push(inf.gid);
    }
    // the reaper: frail old men, and the odd overdose
    if (!this.natural || this.natural.day < g.day) {
      this.natural = null;
      const alive = g.people.filter((p) => p.kind === 'inmate' && !p.key && !p.hidden && !this.deadIds.has(p.id) && this.info.has(p.id));
      for (const p of alive) {
        const inf = this.info.get(p.id)!;
        const ch = Math.max(0, inf.age - 58) * POP.natural + inf.frail * POP.naturalFrail;
        if (g.rng.chance(ch)) { this.natural = { gid: inf.gid, day: g.day, cause: inf.age > 62 && g.rng.chance(0.5) ? 'age' : g.rng.chance(0.6) ? 'heart' : 'illness', at: 0 }; break; }
      }
      if (!this.natural && alive.length && g.rng.chance(POP.overdose)) this.natural = { gid: this.info.get(g.pick(alive).id)!.gid, day: g.day, cause: 'overdose', at: 0 };
      if (this.natural) {
        const c = this.natural.cause;
        this.natural.at = c === 'age' ? 362 : c === 'heart' ? g.rng.int(800, 1000) : c === 'overdose' ? g.rng.int(1150, 1260) : g.rng.int(500, 1200);
      }
    }
  }
  private fireNatural() {
    const n = this.natural!, g = this.g, p = this.byGid(n.gid);
    if (!p || p.hidden || this.deadIds.has(p.id)) { this.natural = null; return; }
    if (g.scene.owns(p) || p.ko > 0 || p.hostile) { n.at += 15; return; }
    this.natural = null;
    if (n.cause === 'age') { const c = g.map.cells[(p.cell || 1) - 1]; p.x = c.x * TILE + 16; p.y = (c.y + 1) * TILE + 20; }
    this.kill(p, n.cause);
    if (n.cause === 'age') g.uw.log(`${this.nm(p)} didn't stand for the morning count. Found in his bunk.`);
    if (n.cause === 'heart') { p.bark = '...'; }
  }

  // ───────────────────────── release ─────────────────────────
  release(p: Person) {
    const g = this.g, inf = this.info.get(p.id);
    if (!inf || p.key || this.deadIds.has(p.id) || this.leaving.has(p.id) || p.hidden) return false;
    this.leaving.set(p.id, { p, t: 0, said: false });
    p.carry = true; p.bark = g.pick(GOODBYE_LINES); p.barkT = 3.5;
    const mate = g.people.find((q) => q !== p && q.cell === p.cell && q.kind === 'inmate' && !q.hidden);
    if (mate && mate.barkT <= 0) { mate.bark = g.pick(FAREWELL_BARKS); mate.barkT = 3; }
    if (g.player.cell === p.cell) g.notify(`${this.nm(p)} packs his bag. Time served. Your cell is yours for now.`, 'info');
    else if (this.near(p)) g.notify(`${this.nm(p)} walks the tier with his bag over his shoulder. Released.`, 'info');
    return true;
  }
  private leaveTick(lv: Leaving, dt: number) {
    const g = this.g, p = lv.p;
    lv.t += dt;
    const there = Math.floor(p.x / TILE) === INTAKE.x && Math.floor(p.y / TILE) === INTAKE.y;
    if (!there && lv.t < 150 && (this.near(p, 900, 560) || lv.t < 20)) return;
    const inf = this.info.get(p.id)!;
    const fid = g.uw.fidOf(p);
    this.released.push({ gid: inf.gid, name: p.name, nick: p.nick, ap: { ...p.ap }, fid, rel: p.rel, rep: inf.rep, age: inf.age, frail: inf.frail, persona: inf.persona, day: g.day, times: (inf.returned || 0) + 1 });
    if (this.released.length > 40) this.released.shift();
    g.uw.log(`${this.nm(p)} walked out the gate. Time served.`);
    this.leaving.delete(p.id);
    const cell = p.cell; this.removePerson(p); if (cell) void cell;
  }

  // ───────────────────────── the ferry ─────────────────────────
  /** Ferry day. Deaths are replaced a man or two at a time (a bad week refills over weeks, not overnight);
   *  releases are not replaced, only offset by the occasional unprompted newcomer every 7–14 days. */
  private ferry() {
    const g = this.g, r = g.rng;
    const names: string[] = [];
    let back: Person | null = null;
    const land = () => { const p = this.arrive(); if (!p) return false; names.push(this.nm(p)); if (this.info.get(p.id)?.returned) back = p; return true; };
    if (this.replaceOwed > 0) {
      const n = Math.min(this.replaceOwed, r.int(POP.replacePerFerry[0], POP.replacePerFerry[1]));
      for (let i = 0; i < n && land(); i++) this.replaceOwed--;
    }
    if (g.day >= this.nextFreshDay) {
      if (this.headcount() < POP.capacity) land();
      this.nextFreshDay = g.day + r.int(POP.freshDays[0], POP.freshDays[1]);
    }
    if (!names.length) return;
    world.play('ferry.horn', undefined, undefined, { distant: true });
    const b = back as Person | null;
    g.notify(`The morning ferry is in: ${names.join(' and ')} ${names.length > 1 ? 'are' : 'is'} being processed at Intake.${b ? ` One face is familiar — ${this.nm(b)} is back.` : ''}`, 'info');
  }
  /** Prisoners on the books: the living, plus story fish still on their way. */
  headcount() { return this.living().length + this.g.uw.fishP.filter((f) => f.hidden && !this.deadIds.has(f.id)).length; }
  /** One new (or returning) prisoner walks in from Intake and is given a free bunk. */
  arrive(): Person | null {
    const g = this.g, r = g.rng, occ = this.occupancy();
    const free = g.map.cells.filter((c) => (occ[c.id] || 0) < 2 && !g.uw.fishP.some((f) => f.hidden && f.cell === c.id));
    if (!free.length) return null;
    free.sort((a, b) => (occ[b.id] || 0) - (occ[a.id] || 0) || r.next() - 0.5); // fill half-empty cells first
    const c = free[0], slot = occ[c.id] || 0;
    const ret = this.released.filter((x) => g.day - x.day >= 4);
    let p: Person, fid: FID | null = null;
    if (ret.length && r.chance(POP.returnChance)) {
      const rec = r.pick(ret);
      this.released.splice(this.released.indexOf(rec), 1);
      p = this.spawnInmate(c.id, slot, { gid: rec.gid, age: rec.age, frail: rec.frail, sentence: r.int(20, 200), persona: rec.persona, rep: rec.rep, arrival: true, returned: rec.times }, { name: rec.name, nick: rec.nick || '', ap: { ...rec.ap } });
      p.rel = rec.rel; fid = rec.fid;
      this.recog = { p, until: g.time + 600 };
      g.uw.log(`${this.nm(p)} came back on the ferry. ${rec.times > 1 ? `That's ${rec.times + 1} times now.` : 'Lasted a few weeks outside.'}`);
    } else {
      const inf = this.traits(`N${this.nextGid++}`);
      inf.arrival = true;
      p = this.spawnInmate(c.id, slot, inf);
      const inmates = g.people.filter((q) => q.kind === 'inmate' && !q.hidden && !this.deadIds.has(q.id));
      const share = inmates.filter((q) => g.uw.fidOf(q)).length / Math.max(1, inmates.length);
      const home: Partial<Record<BlockId, FID>> = { B: 'table', C: 'pier', D: 'count' };
      if (r.chance(share < POP.gangShare ? 0.4 : 0.08)) fid = home[c.block] && r.chance(0.7) ? home[c.block]! : r.pick(['table', 'pier', 'count'] as FID[]);
      g.uw.log(`${this.nm(p)} (GW-${p.ap.number}) came in on the ferry. Cell ${c.id}.`);
    }
    if (fid) g.uw.enlist(p, fid);
    this.unstrip(c.id);
    p.x = INTAKE.x * TILE + 16; p.y = INTAKE.y * TILE + 16;
    p.bark = this.info.get(p.id)?.returned ? g.pick(RETURNEE_LINES) : g.pick(ARRIVAL_LINES); p.barkT = 4;
    return p;
  }

  // ───────────────────────── staffing ─────────────────────────
  /** Kaplan, Ruiz, Vance and Lynch are day shift; Sutter (B), Haskell (C) and Merritt (D) walk their blocks
   *  round the clock (corridor only at night). */
  private nightShift(t: number) {
    const g = this.g, night = t >= 1335 || t < 355;
    for (const p of g.people) {
      if (p.kind !== 'guard' || g.scene.owns(p) || p.gstate === 'chase') continue;
      const eg = EXTRA_GUARDS.find((e) => e.name === p.name); if (!eg) continue;
      if (!eg.night) {
        if (night && !p.hidden) { p.hidden = true; p.x = 74 * TILE + 16; p.y = 30 * TILE + 16; p.path = []; p.alert = 0; p.gstate = 'patrol'; this.routeKind.delete(p.id); continue; }
        else if (!night && p.hidden) { p.hidden = false; p.x = 74 * TILE + 16; p.y = 24 * TILE + 16; p.path = []; }
        if (p.hidden) continue;
      }
      // the block officer spends part of every hour at his desk (Kaplan has B by day, Sutter by night)
      const dk = DESK_DUTY[p.name], blk = dk && g.map.blocks[dk.blk];
      const onDesk = !!blk && (dk.when === 'any' || (dk.when === 'night') === night) && (t + dk.off) % 60 < POP.deskMins && p.gstate === 'patrol' && !g.riot?.active();
      const nr = NIGHT_ROUTES[p.name];
      const want = onDesk ? 'desk' : night && nr ? 'night' : 'day';
      if (this.routeKind.get(p.id) === want) continue;
      this.routeKind.set(p.id, want);
      p.route = want === 'desk' ? [this.deskSpot(dk.blk) || { ...blk!.post }] : (want === 'night' ? nr : DAY_ROUTES[p.name]).map(([x, y]) => ({ x, y }));
      p.routeI = 0;
    }
  }
  private routeKind = new Map<number, string>();
  /** the tile right behind (north of) the block officer's desk: he stands at it facing the room */
  private deskSpot(b: BlockId) { const d = this.g.map.objs.find((o) => o.tag === `desk${b}`); return d ? { x: d.x, y: d.y - 1 } : null; }
  /** On desk duty (the ambient guard behaviours leave him be, and he faces the desk once he's there). */
  onDesk(p: Person) {
    if (this.routeKind.get(p.id) !== 'desk') return false;
    const r = p.route?.[0];
    if (r && !p.moving && Math.abs(p.x - (r.x * TILE + 16)) < 18 && Math.abs(p.y - (r.y * TILE + 16)) < 18) p.dir = Math.PI / 2;
    return true;
  }

  // ───────────────────────── voices ─────────────────────────
  private nm(p: Person) { return p.nick ? `${p.name.split(' ')[0]} "${p.nick}" ${p.name.split(' ').slice(1).join(' ')}` : p.name; }
  private ambientBark() {
    const g = this.g;
    const pool = g.people.filter((p) => p.kind === 'inmate' && !p.hidden && !p.sleeping && p.ko <= 0 && p.barkT <= 0 && !this.deadIds.has(p.id) && this.near(p, 520, 320));
    if (!pool.length) return;
    // recognising a returnee
    if (this.recog && !this.recog.p.hidden) {
      const w = pool.find((q) => q !== this.recog!.p && dist(q.x, q.y, this.recog!.p.x, this.recog!.p.y) < 140);
      if (w) { w.bark = g.pick(RETURN_BARKS); w.barkT = 3; w.dir = Math.atan2(this.recog.p.y - w.y, this.recog.p.x - w.x); return; }
    }
    // mourning in his crew, the Old Heads' tally
    if (g.time < this.mournUntil && this.mournFid && g.rng.chance(0.5)) {
      const m = pool.find((q) => g.uw.fidOf(q) === this.mournFid);
      if (m) { m.bark = g.pick(MOURN_BARKS); m.barkT = 3.2; return; }
    }
    if (this.memorial.length && g.rng.chance(0.15)) {
      const oh = pool.find((q) => g.uw.fidOf(q) === 'count');
      if (oh) { oh.bark = g.rng.chance(0.5) ? g.pick(MEMORIAL_BARKS) : `${this.memorial.length} on the tally. Last was ${this.memorial[this.memorial.length - 1]}.`; oh.barkT = 3.4; return; }
    }
    // personalities
    const v = pool.filter((q) => this.info.get(q.id)?.persona && !q.act);
    if (v.length && g.rng.chance(0.55)) { const q = g.pick(v); q.bark = g.pick(PERSONAS[this.info.get(q.id)!.persona!]); q.barkT = 3.2; }
  }

  // ───────────────────────── save / load ─────────────────────────
  /** An older save can leave the player standing where a wall is now (the map grew): put him back in his cell. */
  private unstick() {
    const g = this.g, pl = g.player, tx = Math.floor(pl.x / TILE), ty = Math.floor(pl.y / TILE);
    if (!g.map.solidAt(tx, ty)) return;
    const c = g.map.cells[(pl.cell || 3) - 1]; pl.x = (c.x + 2) * TILE + 16; pl.y = (c.y + 1) * TILE + 16;
  }
  private byGid(gid: string) { for (const p of this.g.people) if (this.info.get(p.id)?.gid === gid) return p; return null; }
  save() {
    const g = this.g, live: Record<string, { s: number; r: number; k?: number }> = {}, arrivals: ArrivalRec[] = [];
    for (const p of g.people) {
      const inf = this.info.get(p.id);
      if (!inf || this.deadIds.has(p.id) || this.leaving.has(p.id)) continue;
      if (inf.arrival) arrivals.push({ gid: inf.gid, name: p.name, nick: p.nick, ap: p.ap, fid: g.uw.fidOf(p), rel: p.rel, rep: inf.rep, age: inf.age, frail: inf.frail, persona: inf.persona, sentence: inf.sentence, cell: p.cell || 0, speed: p.speed, returned: inf.returned });
      else live[inf.gid] = { s: inf.sentence, r: p.rel };
    }
    // anyone dead or walking out right now is gone for good in the save
    const gone = [...this.dead.map((d) => d.gid), ...[...this.leaving.values()].map((l) => this.info.get(l.p.id)!.gid)];
    const released = [...this.released, ...[...this.leaving.values()].map((l) => { const inf = this.info.get(l.p.id)!; return { gid: inf.gid, name: l.p.name, nick: l.p.nick, ap: l.p.ap, fid: g.uw.fidOf(l.p), rel: l.p.rel, rep: inf.rep, age: inf.age, frail: inf.frail, persona: inf.persona, day: g.day, times: (inf.returned || 0) + 1 }; })];
    return { v: 2, nextGid: this.nextGid, live, arrivals, dead: this.dead, gone, released, memorial: this.memorial, natural: this.natural, pendingRelease: this.pendingRelease, lockUntil: this.lockUntil, lockFrom: this.lockFrom, replaceOwed: this.replaceOwed, nextFreshDay: this.nextFreshDay };
  }
  load(s: any) {
    const g = this.g;
    this.unstick();
    this.nextFreshDay = g.day + this.rng.int(POP.freshDays[0], POP.freshDays[1]);
    if (!s) return; // a save from before Block B: the new population simply moves in
    this.replaceOwed = s.replaceOwed || 0;
    if (typeof s.nextFreshDay === 'number') this.nextFreshDay = s.nextFreshDay;
    this.nextGid = s.nextGid || 1; this.dead = s.dead || []; this.released = s.released || []; this.memorial = s.memorial || [];
    this.natural = s.natural || null; this.pendingRelease = s.pendingRelease || []; this.lockUntil = s.lockUntil || 0; this.lockFrom = s.lockFrom || 0; this.herded = !!this.lockFrom && this.g.time >= this.lockFrom;
    const gone = new Set<string>([...(s.gone || []), ...this.released.map((r: RosterRec) => r.gid)]);
    for (const p of [...g.people]) {
      const inf = this.info.get(p.id); if (!inf) continue;
      if (gone.has(inf.gid)) { const cell = p.cell; this.removePerson(p); if (cell && this.dead.some((d) => d.gid === inf.gid)) this.stripBunk(cell); continue; }
      const l = s.live?.[inf.gid]; if (l) { inf.sentence = l.s; p.rel = l.r || 0; }
    }
    for (const a of (s.arrivals || []) as ArrivalRec[]) {
      if (!a.cell || !g.map.cells[a.cell - 1]) continue;
      // saves from the two-block prison numbered Block B differently: if his old cell is full now, find him a bunk
      if ((this.occupancy()[a.cell] || 0) >= 2) { const occ = this.occupancy(); const free = g.map.cells.find((c) => c.block !== 'A' && (occ[c.id] || 0) < 2 && !g.uw.fishP.some((f) => f.cell === c.id)); if (!free) continue; a.cell = free.id; }
      const occ = this.occupancy()[a.cell] || 0;
      // a bigger prison draws more names from the pool: whoever took his name first gets another one
      for (const q of g.people) if (q.name === a.name && !q.key && !this.info.get(q.id)?.arrival) q.name = this.nameFor();
      const p = this.spawnInmate(a.cell, Math.min(1, occ), { gid: a.gid, age: a.age, frail: a.frail, sentence: a.sentence, persona: a.persona, rep: a.rep, arrival: true, returned: a.returned }, { name: a.name, nick: a.nick || '', ap: a.ap });
      p.rel = a.rel; p.speed = a.speed || p.speed;
      if (a.fid) g.uw.enlist(p, a.fid);
    }
  }
}
