// Greywater — starting your own crew.
// Unaffiliated inmates each carry a hidden personality and a need. Learn it, meet it, and they'll ride
// with you; with three loyal men you can found a crew: name, colour, initials, ink. Then hold a piece of
// the yard, run a racket, keep your people paid and protected — while the three old crews warn, squeeze,
// go to war and, eventually, sit down with you. Loyal members can help an escape (`helpers()`).
// Owned by Underworld (`uw.crew`); state lives in `uw.s.crew` so it saves with everything else.
import type { Underworld } from './underworld';
import type { Person } from './person';
import { TILE } from '../world/map';
import { dist, clamp } from '../core/util';
import { FACTIONS, FIDS, FID } from '../data/factions';
import {
  NEEDS, TRAITS, ROLE_OF, Need, Trait, Role, TurfId, RacketId, TURFS, RACKETS, CREW_BARKS, CREW_COLORS, Design,
} from '../data/crewdata';
import '../data/dialogue_crew';

export const pkey = (p: Person) => `${p.name}#${p.cell ?? 0}`;
const hash = (s: string) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };

/** per-inmate relationship with you */
export interface Rec {
  lo: number; known?: boolean; fav?: boolean; in?: boolean;
  /** last day you talked / tried a check / gave a smoke */
  day?: number; chk?: number; smoke?: number;
  /** respect talks passed, habit feeds, last fed day */
  resp?: number; feeds?: number; fed?: number;
  /** day he walked out (can't re-recruit for a while) */
  out?: number;
}
export interface CrewState {
  rec: Record<string, Rec>;
  founded: boolean; name: string; initials: string; color: string; design: string; day: number;
  /** the ink you carry (stays after you disband) */
  ink: string;
  turf: TurfId | null; racket: RacketId | null;
  take: number; lastTake: number; total: number; payDay: number;
  tension: Record<FID, number>; stage: Record<FID, number>; truce: Partial<Record<FID, boolean>>; paidUntil: Partial<Record<FID, number>>;
  tribute: number; shake: FID | null;
  revenge: { fid: FID; until: number } | null;
  gone: string[];
  distractDay: number;
}
export const freshCrew = (): CrewState => ({
  rec: {}, founded: false, name: '', initials: '', color: '', design: '', day: 0, ink: '',
  turf: null, racket: null, take: 0, lastTake: 0, total: 0, payDay: 0,
  tension: { table: 0, pier: 0, count: 0 }, stage: { table: 0, pier: 0, count: 0 }, truce: {}, paidUntil: {},
  tribute: 0, shake: null, revenge: null, gone: [], distractDay: 0,
});

export interface Profile { need: Need; trait: Trait; role: Role; owed: number; bully: Person | null }
export interface Helper { p: Person; name: string; role: Role; lo: number }

export const MAX_CREW = 6;
export const LOYAL = 50;

export class Crew {
  private protectT = 0;
  private lights: { until: number; r: number[] } | null = null;
  constructor(public uw: Underworld) {}
  get g() { return this.uw.g; }
  get s(): CrewState { return this.uw.s.crew; }
  get founded() { return !!this.s.founded; }

  // ───────────────────────── who's who ─────────────────────────
  rec(p: Person): Rec { const k = pkey(p); return (this.s.rec[k] ||= { lo: 0 }); }
  peek(p: Person): Rec | undefined { return this.s.rec[pkey(p)]; }
  profile(p: Person): Profile {
    const h = hash(pkey(p));
    const trait = TRAITS[(h >>> 3) % TRAITS.length], need = NEEDS[h % NEEDS.length];
    const bullies = this.g.people.filter((q) => q.kind === 'inmate' && !q.key && this.uw.fidOf(q) && q !== p);
    return { need, trait, role: ROLE_OF[trait], owed: 15 + ((h >>> 7) % 4) * 10, bully: need === 'protection' && bullies.length ? bullies[(h >>> 11) % bullies.length] : null };
  }
  /** could ever ride with you: an ordinary, unaffiliated man */
  recruitable(p: Person) {
    return p.kind === 'inmate' && !p.key && !p.hidden && !this.uw.fidOf(p) && !this.uw.fishP.includes(p) && !this.s.gone.includes(pkey(p));
  }
  inCircle(p: Person) { return !!this.peek(p)?.in && this.recruitable(p); }
  isMember(p: Person) { return this.founded && this.inCircle(p); }
  circle() { return this.g.people.filter((p) => this.inCircle(p)); }
  members() { return this.founded ? this.circle() : []; }
  canRecruit() { return !this.uw.s.joined && !this.uw.s.init; }
  canFound() { return !this.founded && this.canRecruit() && this.circle().length >= 3; }
  needMet(p: Person) { return !!this.peek(p)?.fav; }
  word(lo: number) { return lo >= 75 ? 'Ride or die' : lo >= LOYAL ? 'Loyal' : lo >= 30 ? 'Wavering' : lo >= 15 ? 'Bitter' : 'Done with you'; }
  name(p: Person | null) { return p ? this.uw.nameOf(p) : 'him'; }
  get color() { return this.s.color || '#d9b93a'; }

  /** add loyalty (clamped) and say so if it's worth saying */
  bond(p: Person, d: number, why = '') {
    const r = this.rec(p);
    r.lo = clamp(r.lo + d, 0, 100);
    if (why && Math.abs(d) >= 5) this.g.notify(`${this.name(p)} ${d > 0 ? '+' : ''}${Math.round(d)} loyalty — ${why}`, d > 0 ? 'good' : 'warn');
  }
  /** first chat of the day is worth a little */
  greet(p: Person) {
    const r = this.rec(p);
    if (r.day === this.g.day) return;
    r.day = this.g.day;
    if (r.lo < 40 || this.isMember(p)) r.lo = clamp(r.lo + 3, 0, 100);
    if (this.g.rng.chance(0.3)) this.g.trainCha(0.5);
  }
  /** "Ride with me" */
  enlist(p: Person) {
    const r = this.rec(p);
    r.in = true;
    this.g.notify(this.founded ? `${this.name(p)} is in ${this.s.name}.` : `${this.name(p)} will ride with you. (${this.circle().length}/3 to found a crew — Journal › Factions)`, 'good');
    this.uw.log(`${this.name(p)} threw in with you.`);
    if (this.founded) this.dress(p);
  }

  // ───────────────────────── founding ─────────────────────────
  inkCode() { return `c:${this.s.design}:${this.s.initials}`; }
  private dress(p: Person) { p.ap = { ...p.ap, accent: this.s.color, ink: this.inkCode() }; }
  found(o: { name: string; initials: string; color: string; design: Design }) {
    const g = this.g, s = this.s;
    if (!this.canFound()) return false;
    Object.assign(s, { founded: true, name: o.name.trim() || 'The Crew', initials: (o.initials || 'XX').toUpperCase().slice(0, 4), color: o.color, design: o.design, day: g.day, take: 0, payDay: g.day });
    s.ink = this.inkCode();
    s.tension = { table: 10, pier: 12, count: 4 }; s.stage = { table: 0, pier: 0, count: 0 }; s.truce = {}; s.paidUntil = {}; s.tribute = 0;
    for (const m of this.circle()) { this.dress(m); this.bond(m, 10); }
    g.player.ap = { ...g.player.ap, accent: s.color, ink: s.ink };
    g.addHeat(10); g.mood(10);
    this.uw.log(`Founded ${s.name} (${s.initials}). ${this.circle().length} men took the ink.`);
    const cname = CREW_COLORS.find((c) => c.hex === s.color)?.name.toLowerCase() || 'your colour';
    g.scene.play({
      id: 'crewink', steps: [
        { t: 'bars', on: true }, { t: 'fade', to: 1, s: 0.8 },
        { t: 'title', text: s.name, sub: s.initials, s: 2.6 },
        { t: 'narrate', text: 'After lights-out, in the corner cell, by the light of a lighter. A Walkman motor, a guitar string, a ballpoint barrel and soot from a burnt chess piece mixed with shampoo.', s: 5 },
        { t: 'narrate', text: `${this.circle().map((m) => this.name(m)).join(', ')}. One by one. Nobody makes a sound, because a sound gets you a write-up and a write-up gets you a cell search and a cell search gets you fucked.`, s: 5.4 },
        { t: 'narrate', text: `By morning everybody's wearing a strip of ${cname} on the sleeve, and the whole block is counting how many of you there are.`, s: 4.4 },
        { t: 'fade', to: 0, s: 0.8 }, { t: 'bars', on: false },
      ],
    });
    g.notify(`${s.name} is real. The three crews have noticed — and so have the guards. Heat +10. Pick your turf and racket in Journal › Factions.`, 'warn');
    return true;
  }
  disband(why: string) {
    const g = this.g, s = this.s;
    if (!s.founded) return;
    for (const m of this.circle()) { m.ap = { ...m.ap, accent: undefined }; const r = this.rec(m); r.in = false; r.lo = Math.min(r.lo, 30); }
    s.founded = false; s.turf = null; s.racket = null; s.take = 0; s.tension = { table: 0, pier: 0, count: 0 }; s.stage = { table: 0, pier: 0, count: 0 }; s.truce = {}; s.shake = null; s.revenge = null;
    g.player.ap = { ...g.player.ap, accent: undefined };
    g.notify(`${s.name} is finished. ${why} The ink stays.`, 'bad');
    this.uw.log(`${s.name} broke up. ${why}`);
  }
  setTurf(t: TurfId) {
    const s = this.s;
    if (s.turf === t) return;
    s.turf = t; const owner = TURFS[t].owner;
    if (!s.truce[owner]) s.tension[owner] = clamp(s.tension[owner] + 12, 0, 100);
    this.g.notify(`${s.name} stands at ${TURFS[t].name} now. ${FACTIONS[owner].name} will take that personally.`, 'warn');
    this.uw.log(`${s.name} claimed ${TURFS[t].name}.`);
  }
  setRacket(r: RacketId) {
    const s = this.s;
    if (s.racket === r) return;
    s.racket = r;
    this.g.notify(`${s.name} is in the ${RACKETS[r].name.toLowerCase()} business. ${RACKETS[r].risk}`, 'info');
    this.uw.log(`${s.name} started a ${RACKETS[r].name.toLowerCase()} racket.`);
  }
  /** hook for the yard/basketball betting system */
  courtCut() { return this.founded && this.s.racket === 'court' ? 0.1 : 0; }
  /** income per day before tribute (for the Factions tab) */
  rate() {
    const s = this.s;
    if (!s.founded || !s.racket) return 0;
    const ms = this.members();
    const avg = ms.length ? ms.reduce((a, m) => a + this.rec(m).lo, 0) / ms.length : 0;
    return Math.round(RACKETS[s.racket].rate * ms.length * (0.6 + avg / 125));
  }

  /** kicked up to you by a member: share decides loyalty */
  collect(share: boolean) {
    const g = this.g, s = this.s, ms = this.members();
    const take = Math.round(s.take);
    if (take <= 0) return 0;
    const mine = share ? Math.round(take * 0.6) : take;
    g.money += mine; s.take = 0; s.total += mine;
    for (const m of ms) this.bond(m, share ? 6 : -7);
    if (share) s.payDay = g.day;
    g.notify(share ? `Took $${mine} of the $${take} take. The boys split the rest. They noticed.` : `Took all $${take}. The boys noticed that too.`, share ? 'good' : 'warn');
    return mine;
  }

  // ───────────────────────── escape help ─────────────────────────
  /** loyal, available members and what they're good for */
  helpers(): Helper[] {
    return this.members().filter((m) => this.rec(m).lo >= LOYAL && this.uw.available(m))
      .map((m) => ({ p: m, name: this.name(m), role: this.profile(m).role, lo: this.rec(m).lo }));
  }
  helper(role: Role) { return this.helpers().find((h) => h.role === role) || null; }

  // ───────────────────────── hooks ─────────────────────────
  talk(npc: Person) {
    const g = this.g;
    if (this.recruitable(npc)) { this.uw.cur = npc; g.ui.dialogue(g, npc, 'cr_man'); return true; }
    return false;
  }

  onKO(p: Person, by: Person) {
    const g = this.g, s = this.s;
    if (by !== g.player) return;
    // a bully you put down for a man who needed it
    for (const q of g.people) {
      if (!this.recruitable(q) || q === p) continue;
      const r = this.peek(q); if (!r?.known || r.fav) continue;
      const pr = this.profile(q);
      if (pr.need === 'protection' && pr.bully === p) { r.fav = true; this.bond(q, 32, `you put ${this.name(p)} on the ground`); this.uw.log(`Dropped ${this.name(p)} for ${this.name(q)}.`); }
    }
    const f = this.uw.fidOf(p);
    if (s.founded && s.revenge && f === s.revenge.fid && g.day <= s.revenge.until) {
      for (const m of this.members()) this.bond(m, 8);
      g.notify(`Your boys saw that. ${FACTIONS[f].name} just learned what it costs to touch ${s.name}.`, 'good');
      s.tension[f] = clamp(s.tension[f] + 8, 0, 100); s.revenge = null;
    }
  }

  /** war retaliation: the man they send for you is carrying, and he isn't there to make a point */
  private squad = new Map<number, number>();
  armed(p: Person) {
    (p as any).lethal = true; this.squad.set(p.id, this.g.time + 240);
    this.g.notify(`${this.name(p)} has something wrapped in tape up his sleeve. This isn't a beating — ${this.s.name} is at war, and he's here to end it. Hurt as you are, don't let him put you down.`, 'bad');
  }

  update(dt: number) {
    const g = this.g;
    for (const [id, until] of this.squad) {
      const p = g.people.find((q) => q.id === id);
      if (!p || p.hidden || !p.hostile || p.ko > 0 || g.time > until) { if (p) delete (p as any).lethal; this.squad.delete(id); }
    }
    if (this.lights && g.time >= this.lights.until) { g.searchlights.forEach((l, i) => (l.r = this.lights!.r[i] ?? l.r)); this.lights = null; g.notify('The tower lights swing back to the yard.', 'warn'); }
    if (!this.founded) return;
    this.protectT -= dt;
    if (this.protectT <= 0) { this.protectT = 0.4; this.protect(); }
  }

  /** your people step in when somebody comes at you */
  private protect() {
    const g = this.g, pl = g.player;
    for (const h of g.people) {
      if (!h.hostile || h.hidden || h.ko > 0 || this.isMember(h) || dist(h.x, h.y, pl.x, pl.y) > 140) continue;
      if (h.key === 'brick' && this.uw.s.brickCalmDay === g.day) continue;
      const ally = this.members().find((m) => this.rec(m).lo >= 35 && this.uw.available(m) && dist(m.x, m.y, pl.x, pl.y) < 300);
      if (!ally) continue;
      h.hostile = false; h.bark = g.pick(['Fine. Another time.', 'Yeah, yeah. Call off your dogs.', 'This ain\'t over.']); h.barkT = 3;
      ally.bark = g.pick([`He's ${this.s.initials}. You want all of us?`, 'Walk away. Walk the fuck away.', 'Not him. Not today.']); ally.barkT = 3.5;
      ally.dir = Math.atan2(h.y - ally.y, h.x - ally.x);
      if (h.key === 'brick') this.uw.s.brickCalmDay = g.day;
      this.bond(ally, 2);
      g.notify(`${this.name(ally)} stepped in. ${this.s.name} looks after its own.`, 'good');
    }
  }

  onMinute(t: number) {
    const g = this.g, s = this.s;
    // the shakedown messenger
    if (s.founded && s.shake && !this.uw.approach && !this.uw.brawl && (g.period.id === 'yard' || g.period.id === 'free') && g.rng.chance(1 / 30)) {
      this.uw.startApproach(s.shake, 'recruit');
    }
    // escape support: a distraction after dark when you're hiding out in the yard
    if (s.founded && s.distractDay !== g.day && g.period.id !== 'yard' && g.roomOf(g.player)?.id === 'yard' && g.daylight() < 0.3 && !g.scene.active) {
      const h = this.helper('distraction');
      if (h) this.distraction(h);
    }
    void t;
  }

  private distraction(h: Helper) {
    const g = this.g, s = this.s;
    s.distractDay = g.day;
    this.lights = { until: g.time + 14, r: g.searchlights.map((l) => l.r) };
    for (const l of g.searchlights) l.r = 0;
    for (const gd of g.people) {
      if (gd.kind !== 'guard' || gd.hidden || gd.key === 'pell') continue;
      const r = g.roomOf(gd);
      if (r?.indoor && dist(gd.x, gd.y, g.player.x, g.player.y) > 24 * TILE) continue;
      gd.gstate = 'investigate'; gd.lastSeen = { x: 30 * TILE + 16, y: 16 * TILE + 16 }; gd.alert = 0.3; gd.lostT = 0; gd.bark = 'Fight in the block! Go, go!'; gd.barkT = 3;
    }
    g.alarm = 4;
    g.notify(`Inside the block, ${h.name} picks up a mop bucket and starts screaming. Every screw in the yard runs for the doors and the towers swing their lights inside. You've got minutes.`, 'good');
    this.uw.log(`${h.name} started a fight in the block to pull the guards off you.`);
  }

  /** a lookout hears about the morning toss (called before Game rolls the shakedown) */
  private lookout() {
    const g = this.g, uw = this.uw;
    if (uw.s.shakePlan !== null) return;
    const h = this.helper('lookout');
    if (!h) return;
    const risky = g.dig > 0 || g.stash.some((i) => i === 'panel' || i === 'shiv' || i === 'hooch' || i === 'lockpick' || i === 'digtool' || i === 'cutters' || i === 'grapple' || i === 'keycopy');
    if (!risky) return;
    const would = g.rng.chance(0.1 + g.heat / 200);
    if (would && g.rng.chance(0.55)) { uw.s.shakePlan = false; g.notify(`${h.name} heard the screws planning a toss and got word to you at the bars. By the time they came through, your desk was boring. They tossed the cell next door instead.`, 'good'); }
    else uw.s.shakePlan = would;
  }

  onMorning() {
    const g = this.g, s = this.s, uw = this.uw;
    if (!s.founded) return;
    const ms = this.members();
    if (!ms.length) { this.disband('Nobody\'s left.'); return; }
    // loyalty: unpaid, unfed and unprotected men drift
    for (const m of ms) {
      const r = this.rec(m), pr = this.profile(m);
      let d = g.day - s.payDay > 2 ? -3 : -1;
      if (pr.need === 'habit' && g.day - (r.fed || 0) > 2) d -= 3;
      r.lo = clamp(r.lo + d, 0, 100);
    }
    // income
    const gross = this.rate();
    const net = Math.round(gross * (1 - s.tribute));
    s.take += net; s.lastTake = net;
    if (gross && s.tribute) uw.log(`${s.name} made $${gross}; $${gross - net} went out as tribute.`);
    // racket risk
    if (s.racket === 'hooch' && g.rng.chance(0.18)) {
      const m = g.pick(ms); uw.toSolitary(m); this.bond(m, -12); for (const o of ms) if (o !== m) this.bond(o, -3);
      g.notify(`The screws found a pruno batch under ${this.name(m)}'s bunk. He's in the hole for a day — and he's wondering why it was his bunk.`, 'bad'); g.addHeat(6);
    }
    if (s.racket === 'hooch' && g.rng.chance(0.3)) uw.s.deliveries.push({ item: 'hooch', day: g.day, by: `${s.initials}, a bag off the top` });
    // guards watch harder
    g.addHeat(1 + Math.ceil(ms.length / 2));
    this.lookout();
    // the old crews
    for (const f of FIDS) this.pressure(f, ms);
    // defectors and snitches
    for (const m of ms) {
      const r = this.rec(m);
      if (r.lo >= 18 || !g.rng.chance(0.55)) continue;
      const pr = this.profile(m);
      r.in = false; r.out = g.day; r.lo = 5; m.ap = { ...m.ap, accent: undefined };
      if (pr.trait === 'sly' || pr.trait === 'scared') {
        g.addHeat(18); s.take = 0;
        g.notify(`${this.name(m)} talked. Somebody in a uniform now knows where ${s.name} keeps its money — the take's gone and the guards are looking at you. Heat +18.`, 'bad');
        uw.log(`${this.name(m)} snitched on ${s.name}.`);
      } else {
        g.notify(`${this.name(m)} cut the ${s.color === '#1d1d22' ? 'black' : 'coloured'} strip off his sleeve and walked. The ink stays. So does the grudge.`, 'bad');
        uw.log(`${this.name(m)} walked out on ${s.name}.`);
      }
    }
    if (this.members().length === 0) this.disband('The last man walked.');
  }

  /** daily tension with one of the old crews, and what they do about it */
  private pressure(f: FID, ms: Person[]) {
    const g = this.g, s = this.s, uw = this.uw, F = FACTIONS[f];
    if (s.truce[f]) { s.tension[f] = Math.max(0, s.tension[f] - 5); return; }
    let d = 2 + Math.ceil(ms.length / 2) + (s.turf && TURFS[s.turf].owner === f ? 9 : 0) + (s.racket ? RACKETS[s.racket].vs[f] || 0 : 0) - (f === 'count' ? 3 : 0);
    if ((s.paidUntil[f] || 0) >= g.day) d = -4;
    s.tension[f] = clamp(s.tension[f] + d, 0, 100);
    const v = s.tension[f];
    if (v >= 15 && s.stage[f] < 1) { s.stage[f] = 1; g.notify(`Word from ${F.short}: "${CREW_BARKS.warn[f]}"`, 'warn'); uw.log(`${F.name} sent ${s.name} a warning.`); }
    else if (v >= 38 && s.stage[f] < 2 && f !== 'count') { s.stage[f] = 2; s.shake = f; uw.log(`${F.name} wants rent from ${s.name}.`); }
    else if (v >= 65 && s.stage[f] < 3 && f !== 'count') { s.stage[f] = 3; g.notify(`It's war. ${F.name} is coming for your people. Hit back, or sit down with ${f === 'pier' ? 'Gaff' : 'Viktor'}.`, 'bad'); uw.log(`${F.name} went to war with ${s.name}.`); }
    if (s.stage[f] >= 3 && g.rng.chance(0.55) && ms.length) {
      const m = g.pick(ms);
      uw.toSolitary(m); m.hp = 30;
      this.bond(m, -9); for (const o of ms) if (o !== m) this.bond(o, -2);
      s.revenge = { fid: f, until: g.day + 2 };
      g.notify(`${this.name(m)} got caught slipping — ${f === 'pier' ? 'three Dock Boys in the laundry' : 'Brick, in the stairwell'}. He's in the infirmary. Your boys want to see what you do about it. (Put one of ${F.short} on the ground in the next two days.)`, 'bad');
      uw.log(`${F.name} put ${this.name(m)} in the infirmary.`);
      if (!uw.s.hit && g.rng.chance(0.5)) uw.s.hit = { fid: f, why: 'crew' };
    }
  }

  // ───────────────────────── sit-downs & rent ─────────────────────────
  rent(f: FID) { return 8 + this.members().length * 4; }
  payRent(f: FID, packs: boolean) {
    const g = this.g, s = this.s, n = this.rent(f);
    if (packs) this.uw.eco.takePacks(Math.ceil(n / this.uw.eco.cigPrice())); else g.money -= n;
    s.paidUntil[f] = g.day + 5; s.tension[f] = Math.max(0, s.tension[f] - 20); s.shake = null;
    if (this.uw.approach?.kind === 'recruit') this.uw.approach = null;
    for (const m of this.members()) this.bond(m, -2);
    g.notify(`Paid ${FACTIONS[f].short} their rent. Five quiet days. Your boys watched you pay.`, 'warn');
    this.uw.log(`${s.name} paid rent to ${FACTIONS[f].name}.`);
  }
  refuseRent(f: FID) {
    const s = this.s;
    s.tension[f] = clamp(s.tension[f] + 15, 0, 100); s.shake = null;
    if (this.uw.approach?.kind === 'recruit') this.uw.approach = null;
    for (const m of this.members()) this.bond(m, 3);
    this.g.notify(`You told ${FACTIONS[f].short} to go fuck themselves. Your boys liked that. ${FACTIONS[f].name} didn't.`, 'warn');
  }
  truce(f: FID, tribute: number, why: string) {
    const s = this.s;
    s.truce[f] = true; s.stage[f] = 0; s.tension[f] = 0; s.tribute = clamp(s.tribute + tribute, 0, 0.5);
    if (s.shake === f) s.shake = null;
    if (s.revenge?.fid === f) s.revenge = null;
    if (this.uw.s.hit?.fid === f && this.uw.s.hit.why === 'crew') this.uw.s.hit = null;
    this.g.notify(`Truce with ${FACTIONS[f].name}. ${why}`, 'good');
    this.uw.log(`${s.name} sat down with ${FACTIONS[f].name}: truce. ${why}`);
  }
  canSit(f: FID) { return this.founded && !this.s.truce[f] && this.s.tension[f] >= 25; }

  // ───────────────────────── save / load ─────────────────────────
  load() {
    const g = this.g, uw = this.uw;
    const s = (uw.s.crew = { ...freshCrew(), ...(uw.s.crew || {}) });
    s.tension = { ...freshCrew().tension, ...s.tension }; s.stage = { ...freshCrew().stage, ...s.stage };
    for (const k of s.gone) { const p = g.people.find((q) => pkey(q) === k); if (p) { p.hidden = true; p.x = -999; uw.members.delete(p.id); } }
    if (s.founded) { for (const m of this.circle()) this.dress(m); g.player.ap = { ...g.player.ap, accent: s.color, ink: s.ink }; }
    else if (s.ink && !uw.s.joined && !uw.s.inked.length) g.player.ap = { ...g.player.ap, ink: s.ink };
  }
  /** an initiation victim leaves the island for good */
  markGone(p: Person) {
    const k = pkey(p);
    if (!this.s.gone.includes(k)) this.s.gone.push(k);
    p.hidden = true; p.x = -999; p.ko = 0; p.hp = 100; p.hostile = false; p.path = [];
    this.uw.members.delete(p.id);
    const r = this.s.rec[k]; if (r) r.in = false;
  }

  /** ambient: where your crew hangs out in the yard */
  turfCenter() {
    const s = this.s;
    if (!s.founded || !s.turf) return null;
    const [x, y] = TURFS[s.turf].center;
    return { x: x * TILE + 16, y: y * TILE + 20 };
  }
}
