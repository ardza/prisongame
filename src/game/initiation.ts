// Greywater — crew initiations that play out in the world.
//   Dock Boys: jumped in behind the south bleachers — 13 seconds, Gaff counts, you can swing but you can't run.
//   Syndicate: a collection that turns into a hit in the showers (or the parcel, if you flinch).
//   Old Heads: three clean days, then a quiet test from Sol — take a beating that isn't yours, or give something up.
// Owned by Underworld (`uw.ini`) and driven from its hooks; no Game edits.
import type { Underworld } from './underworld';
import type { Person } from './person';
import type { Scene, Step } from './cutscene';
import type { GuideTarget } from './guide';
import { TILE } from '../world/map';
import { dist } from '../core/util';
import { FACTIONS, FID } from '../data/factions';
import { JUMP_SPOT, JUMP_AT, JUMP_SECS, JUMP_COUNT, JOKE_BARKS, GIVE_STORIES } from '../data/crewdata';
import { pkey } from './crew';

export interface InitState {
  fid: FID; day: number; clean: number; ready?: boolean;
  /** pier: 'jump' · table: 'collect' → 'report' → 'shank' → 'done' (or the parcel: no stage, alt) · count: clean days → 'test' → 'beat' | 'give' → 'done' */
  stage?: string;
  /** day of the jump-in / deadline day for the Syndicate */
  aday?: number; miss?: number;
  /** pkey of the debtor (table) or the man who needs help (count) */
  who?: string; story?: number;
  /** the squeamish route (parcel) — Viktor respects you less */
  alt?: boolean; ownBlade?: boolean; paidFor?: boolean;
  caught?: boolean; brag?: boolean; dropped?: boolean; given?: number;
}

interface Jump { atk: Person[]; gaff: Person | null; t: number; n: number; cx: number; cy: number; hp: number; cd: Map<number, number>; live: boolean; given: number; taken: number }
interface Beat { p: Person; hp: number; hits: number; cd: number; failed?: number }

const RIGHT = 0, LEFT = Math.PI;
const tileOf = (x: number, y: number) => ({ x: Math.floor(x), y: Math.floor(y) });

export class Initiations {
  jump: Jump | null = null;
  beat: Beat | null = null;
  /** NPCs held at a scripted spot (tile goals); Ambient treats them as busy */
  holds = new Map<number, { x: number; y: number; tag: string }>();
  private jokeT = 8;
  /** share of each jump-in punch handed back (plus STR/400): tuned so a man who just takes it stays up about 60% of the time */
  soften = 0.4;
  constructor(public uw: Underworld) {}
  get g() { return this.uw.g; }
  get s() { return this.uw.s.init as InitState | null; }
  byKey(k?: string) { return k ? this.g.people.find((p) => pkey(p) === k && !p.hidden) || null : null; }
  private name(p: Person | null) { return p ? this.uw.nameOf(p) : 'him'; }

  // ───────────────────────── starting ─────────────────────────
  /** mode: table 'hit' (collection) or 'parcel' (squeamish alternative) */
  start(f: FID, mode?: string) {
    const g = this.g, uw = this.uw;
    uw.s.init = { fid: f, day: g.day, clean: 0 };
    const s = this.s!;
    if (f === 'pier') {
      const today = uw.tod() < JUMP_AT - 50;
      s.stage = 'jump'; s.aday = today ? g.day : g.day + 1; s.miss = 0;
      g.notify(`Initiation: get jumped in. ${today ? 'Today' : 'Tomorrow'}, 15:00, behind the south bleachers. Take thirteen seconds. Don't run.`, 'warn');
    } else if (f === 'table') {
      if (mode === 'parcel') { s.alt = true; g.give('parcel'); g.notify('Initiation: hold the Clerk\'s parcel for two nights. Desk or pockets — just don\'t lose it. (Viktor will remember you took the easy road.)', 'warn'); }
      else {
        const d = this.pickMan();
        if (!d) { s.alt = true; g.give('parcel'); g.notify('Initiation: hold the Clerk\'s parcel for two nights.', 'warn'); }
        else { s.stage = 'collect'; s.who = pkey(d); s.aday = g.day + 2; g.notify(`Initiation: ${this.name(d)} (Cell ${d.cell}) owes the Clerk forty dollars. Collect it.`, 'warn'); }
      }
    } else g.notify('Initiation: three clean days. Both roll calls, no infractions, no fights.', 'warn');
    uw.log(`Started the ${FACTIONS[f].name} initiation.`);
  }

  /** an ordinary inmate the initiation can involve (not a crew member, not story cast, not yours) */
  pickMan(exclude?: Person) {
    const g = this.g, uw = this.uw;
    const pool = g.people.filter((p) => p.kind === 'inmate' && !p.key && !p.hidden && !uw.fidOf(p) && !uw.fishP.includes(p) && p !== exclude && !uw.crew.inCircle(p));
    return pool.length ? g.pick(pool) : null;
  }

  fail(why: string, standing = -10, days = 3) {
    const g = this.g, uw = this.uw, f = this.s!.fid;
    g.notify(why, 'bad');
    uw.adjust(f, standing, 'failed initiation');
    uw.s.initFail[f] = g.day + days; uw.s.init = null;
    this.endLive();
    uw.log(`Failed the ${FACTIONS[f].name} initiation.`);
  }

  // ───────────────────────── per frame ─────────────────────────
  update(dt: number) {
    const g = this.g, s = this.s;
    this.holds.clear();
    if (this.jump) this.jumpTick(dt);
    if (this.beat) this.beatTick(dt);
    if (this.duel) this.duelTick(dt);
    if (!s) return this.jokes(dt);
    const t = this.uw.tod();
    if (s.stage === 'jump' && !this.jump && s.aday === g.day && t >= JUMP_AT - 30 && t < JUMP_AT + 45 && g.period.id === 'yard' && !this.uw.yardClosed) {
      const crew = this.jumpCrew();
      const [sx, sy] = JUMP_SPOT;
      const slots = [[sx + 2.2, sy - 0.6], [sx - 1.6, sy - 0.4], [sx + 0.4, sy - 1.6], [sx - 0.6, sy + 1.2]];
      if (crew.gaff) this.holds.set(crew.gaff.id, { ...tileOf(slots[0][0], slots[0][1]), tag: 'jump' });
      crew.atk.forEach((p, i) => this.holds.set(p.id, { ...tileOf(slots[i + 1][0], slots[i + 1][1]), tag: 'jump' }));
      const pl = g.player;
      if (crew.atk.length >= 2 && dist(pl.x, pl.y, sx * TILE + 16, sy * TILE + 16) < 2.4 * TILE && !g.scene.active && !g.inMenu && pl.ko <= 0) this.beginJump(crew);
    }
    // the debtor showers last — after the others have gone to dinner
    if (s.stage === 'shank' && g.day <= (s.aday || 0) && t >= 1015 && t < 1100) {
      const d = this.byKey(s.who);
      if (d && !this.uw.solitary.has(d.id)) this.holds.set(d.id, { x: 62, y: 36, tag: 'shower' });
    }
    if (s.stage === 'give' || s.stage === 'collect') { /* nothing to hold: they live their day */ }
  }

  private jokes(dt: number) {
    const g = this.g;
    if ((g.flags.yard_joke || 0) < g.day) return;
    this.jokeT -= dt;
    if (this.jokeT > 0) return;
    this.jokeT = g.rng.range(7, 13);
    const pl = g.player;
    const near = g.people.filter((p) => p.kind === 'inmate' && p !== pl && this.uw.available(p) && p.barkT <= 0 && dist(p.x, p.y, pl.x, pl.y) < 200 && !this.uw.crew.isMember(p));
    if (!near.length) return;
    const p = g.pick(near); p.bark = g.pick(JOKE_BARKS); p.barkT = 3; p.dir = Math.atan2(pl.y - p.y, pl.x - p.x);
  }

  // ───────────────────────── Dock Boys: jumped in ─────────────────────────
  jumpCrew() {
    const g = this.g, uw = this.uw;
    const ok = (p: Person) => uw.available(p) && !g.scene.owns(p);
    const atk = uw.memberList('pier').filter((p) => !p.key && ok(p)).slice(0, 3);
    if (atk.length < 3) { // a Ninth Street hang-around gets a swing: he wants in too
      const hang = g.people.filter((p) => p.kind === 'inmate' && !p.key && !uw.fidOf(p) && ok(p) && !uw.fishP.includes(p) && !uw.crew.inCircle(p) && !atk.includes(p))
        .sort((a, b) => dist(a.x, a.y, JUMP_SPOT[0] * TILE, JUMP_SPOT[1] * TILE) - dist(b.x, b.y, JUMP_SPOT[0] * TILE, JUMP_SPOT[1] * TILE));
      for (const h of hang) { if (atk.length >= 3) break; atk.push(h); }
    }
    const gaff = g.npc('gaff');
    return { atk, gaff: gaff && ok(gaff) ? gaff : null };
  }

  private beginJump(crew: { atk: Person[]; gaff: Person | null }) {
    const g = this.g, pl = g.player;
    const cx = pl.x, cy = pl.y;
    this.jump = { atk: crew.atk, gaff: crew.gaff, t: 0, n: 0, cx, cy, hp: pl.hp, cd: new Map(), live: false, given: 0, taken: 0 };
    const ring = (i: number) => { const a = -Math.PI / 2 + (i / crew.atk.length) * Math.PI * 2 + 0.4; return { x: cx + Math.cos(a) * 30, y: cy + Math.sin(a) * 24 }; };
    const hang = crew.atk.find((p) => !this.uw.fidOf(p));
    const steps: Step[] = [
      { t: 'bars', on: true },
      { t: 'do', fn: () => { crew.atk.forEach((p, i) => { const r = ring(i); p.x = r.x; p.y = r.y; p.path = []; p.dir = Math.atan2(cy - p.y, cx - p.x); p.talkCd = 0; }); } },
      { t: 'cam', at: 'player', speed: 3 },
    ];
    if (crew.gaff) {
      steps.push(
        { t: 'place', who: 'gaff', at: [(cx + 70 - 16) / TILE, (cy - 10 - 20) / TILE], dir: LEFT },
        { t: 'say', who: 'gaff', name: 'Gaff', text: 'Look at him. Showed up and everything. Most of \'em find a reason to be in the library.', bubble: true, s: 3.4 },
        { t: 'say', who: 'gaff', name: 'Gaff', text: 'Thirteen seconds. One for every year Ninth Street got fucked by somebody with a nicer car.', s: 4.2 },
        { t: 'say', who: 'gaff', name: 'Gaff', text: 'Hands up, hands down, I don\'t care. Swing if you want. But you run, and you\'re nothing. Not to us. Not to anybody on this yard. Ever.', s: 5 },
      );
      if (hang) steps.push({ t: 'say', who: 'gaff', name: 'Gaff', text: `${this.name(hang)} gets a swing too. He wants in next month. Practice.`, s: 3 });
      steps.push({ t: 'say', who: 'gaff', name: 'Gaff', text: '...Go.', bubble: true, s: 1.1 });
    } else steps.push({ t: 'narrate', text: 'Gaff isn\'t here. One of them counts instead. "Thirteen. You run, you\'re nothing. Go."', s: 3.6 });
    steps.push({ t: 'bars', on: false }, { t: 'cam', at: null });
    this.g.scene.play({ id: 'jumpin', steps, onEnd: () => this.goLive() });
  }

  private goLive() {
    const j = this.jump; if (!j) return;
    const g = this.g;
    j.live = true; j.t = 0; j.hp = g.player.hp;
    j.atk.forEach((p, i) => { p.hostile = true; p.attackCd = 0.5 + i * 0.9; j.cd.set(p.id, p.attackCd); p.bark = g.pick(['Ninth Street!', 'Come here!', 'Hands up, fish!']); p.barkT = 1.2; });
    g.notify('Take it. Thirteen seconds. Swing back if you want — but if you run, it\'s over.', 'warn');
  }

  private jumpTick(dt: number) {
    const j = this.jump!, g = this.g, pl = g.player;
    if (!j.live) return;
    if (g.scene.active) return;
    j.t += dt;
    // Gaff counts out loud, one a second
    const n = Math.min(JUMP_SECS, Math.floor(j.t));
    if (n > j.n) {
      j.n = n;
      const caller = j.gaff || j.atk[0];
      if (caller) { caller.bark = JUMP_COUNT[n - 1]; caller.barkT = 1.1; caller.dir = Math.atan2(pl.y - caller.y, pl.x - caller.x); }
    }
    if (j.gaff) this.holds.set(j.gaff.id, { x: Math.floor(j.gaff.x / TILE), y: Math.floor(j.gaff.y / TILE), tag: 'jump' });
    // a beating, not an execution: each man swings every few seconds, and a punch lands a bit softer than a real fight
    for (const p of j.atk) {
      const prev = j.cd.get(p.id) ?? 0;
      if (p.attackCd > prev + 0.01) { p.attackCd = g.rng.range(2.4, 3.6); if (g.rng.chance(0.3)) { p.bark = g.pick(['Ninth Street!', 'Stay up!', 'That all you got?', 'Hands UP!']); p.barkT = 1; } }
      j.cd.set(p.id, p.attackCd);
      if (p.ko <= 0 && !p.hostile && j.t < JUMP_SECS) p.hostile = true;
    }
    if (pl.hp < j.hp && pl.ko <= 0) { const lost = j.hp - pl.hp; pl.hp = Math.min(j.hp, pl.hp + lost * (this.soften + g.stats.str / 400)); j.taken++; }
    j.hp = pl.hp;
    if (pl.ko > 0) return; // onKO hook finishes it
    // ran
    if (dist(pl.x, pl.y, j.cx, j.cy) > 5.2 * TILE) { this.ran(); return; }
    // screws
    for (const gd of g.people) {
      if (gd.kind !== 'guard' || gd.hidden || g.scene.owns(gd)) continue;
      if ((gd.alert > 0.3 || gd.gstate === 'chase') && dist(gd.x, gd.y, j.cx, j.cy) < 13 * TILE) { this.brokenUp(gd); return; }
    }
    if (j.t >= JUMP_SECS) this.finishJump(false);
  }

  private release() {
    const j = this.jump; if (!j) return;
    for (const p of j.atk) { p.hostile = false; p.attackCd = 0.6; p.path = []; }
  }
  endLive() { this.release(); this.jump = null; if (this.beat) { if (this.beat.failed === undefined) this.beat.p.hostile = false; this.beat = null; } }

  private ran() {
    const g = this.g, j = this.jump!;
    for (const p of j.atk) { p.bark = g.pick(['RUN, RABBIT!', 'Look at him go!', 'Ha! Nothing! You\'re NOTHING!']); p.barkT = 3; }
    if (j.gaff) { j.gaff.bark = 'Let him go. He\'s nobody.'; j.gaff.barkT = 3.5; }
    g.flags.yard_joke = g.day + 4; g.mood(-12);
    this.uw.log('Ran from a Dock Boys jump-in. The whole yard knows.');
    this.fail(`You ran at ${j.n}. By dinner the whole yard knows. "Thirteen-second man." Gaff won't say your name for a week.`, -20, 6);
  }

  private brokenUp(gd: Person) {
    const g = this.g, j = this.jump!, s = this.s!;
    gd.gstate = 'investigate'; gd.alert = 0.25; gd.lastSeen = { x: j.cx, y: j.cy }; gd.lostT = 0; gd.bark = 'HEY! Break it up! Break it UP!'; gd.barkT = 3;
    for (const p of j.atk) { p.bark = g.pick(['Screw!', 'Walk, walk, walk.', 'Nothing happening here, boss.']); p.barkT = 2; }
    this.release(); this.jump = null;
    g.addHeat(10);
    s.aday = g.day + 1;
    g.notify(`${gd.name} broke it up at ${j.n}. Heat +10. Gaff, walking away: "Tomorrow. Same place. Same time. Pick a better day to be popular."`, 'warn');
  }

  private finishJump(ko: boolean) {
    const g = this.g, j = this.jump!, uw = this.uw, s = this.s!;
    this.release(); this.jump = null;
    s.dropped = s.dropped || j.atk.some((p) => p.ko > 0);
    const tough = j.given >= 4 || s.dropped;
    const after = () => {
      uw.join('pier');
      if (s.dropped) uw.adjust('pier', 6, 'you dropped one of them in your own jump-in');
      else if (tough) uw.adjust('pier', 3, 'you swung back');
      uw.log(ko ? 'Got jumped into the Dock Boys. Went down swinging.' : 'Got jumped into the Dock Boys. Stood up for all thirteen.');
    };
    if (ko) {
      g.notify(`You went down at ${j.n}. They finished the count anyway — that's the rule. When you come round in the Infirmary there's an anchor drawn on the back of your hand in biro: "Ink tonight. Welcome home. — G"`, 'good');
      after();
      return;
    }
    const a0 = j.atk[0];
    const steps: Step[] = [
      { t: 'bars', on: true },
      { t: 'cam', at: 'player', speed: 3 },
      { t: 'do', fn: () => { for (const p of j.atk) { p.dir = Math.atan2(g.player.y - p.y, g.player.x - p.x); p.bark = g.pick(['Welcome home.', 'Ninth Street!', 'Look at his face, man!', 'You good? You good.']); p.barkT = 2.6; } } },
      ...(j.gaff ? [{ t: 'say', who: 'gaff', name: 'Gaff', text: tough ? 'THIRTEEN! Get off him — get OFF him. Jesus Christ, he swings like he owes somebody money.' : 'THIRTEEN! That\'s it, that\'s it, get off him.', bubble: true, s: 3.2 } as Step,
        { t: 'move', who: 'gaff', to: [(g.player.x + 22 - 16) / TILE, (g.player.y - 20) / TILE], speed: 70, wait: true } as Step,
        { t: 'face', who: 'gaff', at: 'player' } as Step] : []),
      { t: 'narrate', text: 'They pull you up by both arms. Somebody\'s laughing so hard he\'s crying. Somebody hugs you so hard your cracked rib sings a high note.', s: 4.2 },
      ...(j.gaff ? [{ t: 'say', who: 'gaff', name: 'Gaff', text: 'Look at that face. That\'s a Dock Boy face now. Ugly as the rest of us.', s: 3.4 } as Step] : []),
      { t: 'fade', to: 1, s: 0.9 },
      { t: 'narrate', text: `After count, ${a0 ? this.name(a0) : 'one of them'} does the anchor on your neck with a sewing needle, a guitar string and ink from a melted chess piece. The nine takes another hour. You don't make a sound. Mostly.`, s: 5.2 },
      { t: 'do', fn: () => after() },
      { t: 'fade', to: 0, s: 0.9 },
      { t: 'bars', on: false }, { t: 'cam', at: null },
    ];
    g.scene.play({ id: 'jumpin_done', steps });
  }

  // ───────────────────────── Syndicate: collection → hit ─────────────────────────
  /** the debtor's shower-room situation: who would see it */
  witnesses() {
    const g = this.g, uw = this.uw, s = this.s, d = this.byKey(s?.who);
    if (!d) return { men: [] as Person[], guards: [] as Person[] };
    const room = g.roomOf(d);
    const men = g.people.filter((p) => p.kind === 'inmate' && p !== d && p !== g.player && uw.available(p) && g.roomOf(p) === room && uw.fidOf(p) !== 'table');
    const guards = g.people.filter((p) => p.kind === 'guard' && !p.hidden && !uw.guards.blind(p) && dist(p.x, p.y, d.x, d.y) < 9 * TILE && g.los(p.x, p.y - 12, d.x, d.y - 12));
    return { men, guards };
  }
  inShowers(p: Person | null) { return !!p && this.g.roomOf(p)?.id === 'showers'; }

  /** the target is ready for it: a toothbrush filed to a point, and nothing to lose */
  duel: Person | null = null;
  private duelT = 0;

  doHit() {
    const g = this.g, s = this.s!, d = this.byKey(s.who);
    if (!d) return;
    const back = g.rng.chance(Math.max(0.08, Math.min(0.3, 0.3 - g.stats.str / 250)));
    if (!back) return this.stab(d);
    const steps: Step[] = [
      { t: 'bars', on: true },
      { t: 'cam', at: [d.x / TILE - 0.5, d.y / TILE - 0.6], speed: 2.5 },
      { t: 'do', fn: () => { const pl = g.player; pl.x = d.x - 20; pl.y = d.y + 2; pl.dir = Math.atan2(d.y - pl.y, d.x - pl.x); d.dir = LEFT; } },
      { t: 'narrate', text: `${this.name(d)} has soap in his eyes. But he hears your feet on the wet tile, and he's been waiting four days for exactly this sound.`, s: 3.6 },
      { t: 'do', fn: () => { const pl = g.player; pl.flash = 1; g.shake = 0.7; g.hitFlash = 0.5; pl.hp = Math.max(8, pl.hp - 30); g.flags.injury = (g.flags.injury || 0) + 1; } },
      { t: 'narrate', text: 'A toothbrush filed to a point opens your forearm to the bone. He was sleeping on it. Of course he was.', s: 3.6 },
      { t: 'say', name: this.name(d), text: 'You think I don\'t know what the Clerk sends? COME ON THEN, FISH! COME ON!', s: 2.8 },
      { t: 'bars', on: false }, { t: 'cam', at: null },
    ];
    g.scene.play({
      id: 'showerback', steps,
      onEnd: () => {
        d.hostile = true; (d as any).lethal = true; d.attackCd = 0.6; this.duel = d; this.duelT = 0;
        g.notify('He\'s armed and he means it. Put him down — or walk away. Hurt as you are, if he drops you, you don\'t get up.', 'bad');
        this.uw.log(`${this.name(d)} saw the hit coming and opened your arm.`);
      },
    });
  }

  private duelTick(dt: number) {
    const g = this.g, d = this.duel!, pl = g.player;
    this.duelT += dt;
    const far = dist(d.x, d.y, pl.x, pl.y) > 14 * TILE;
    if (d.hidden || (!d.hostile && d.ko <= 0) || far || this.duelT > 120) {
      this.endDuel(d);
      if (this.s?.stage === 'shank') { g.addHeat(15); this.fail(`${this.name(d)} walked out of the showers alive, with a story. Now the whole block knows the Clerk sent you — and that you couldn't finish it.`, -14, 5); }
    }
  }
  private endDuel(d: Person) { delete (d as any).lethal; d.hostile = false; this.duel = null; }

  /** the hit itself — straight away, or after you've put him on the floor */
  private stab(d: Person, downed = false) {
    const g = this.g, uw = this.uw, s = this.s!;
    const w = this.witnesses();
    g.take('shiv');
    const steps: Step[] = [
      { t: 'bars', on: true },
      { t: 'cam', at: [d.x / TILE - 0.5, d.y / TILE - 0.6], speed: 2.5 },
      { t: 'do', fn: () => { const pl = g.player; pl.x = d.x - 20; pl.y = d.y + 2; pl.dir = Math.atan2(d.y - pl.y, d.x - pl.x); d.dir = RIGHT; } },
      downed
        ? { t: 'narrate', text: `${this.name(d)} is on his back in an inch of water, the toothbrush skittering away toward the drain. He looks up at you. He knows.`, s: 3.4 }
        : { t: 'narrate', text: `${this.name(d)} has soap in his eyes. He never sees your face.`, s: 2.6 },
      { t: 'do', fn: () => { d.flash = 1; g.shake = 0.5; g.hitFlash = 0.3; d.bark = 'Wh—'; d.barkT = 1; } },
      { t: 'sfx', name: 'stab', at: 'player' },
      { t: 'narrate', text: 'Three times, fast, low under the ribs — the way the Clerk showed you on his own side with two fingers. It doesn\'t feel like anything. That\'s the part you\'ll remember.', s: 5 },
      { t: 'do', fn: () => { d.ko = 9999; d.hp = 0; d.flash = 1; } },
      { t: 'narrate', text: 'The water runs pink toward the drain. Then red. Then pink again.', s: 3.2 },
    ];
    if (w.men.length) steps.push({ t: 'narrate', text: w.men.length === 1 ? `${this.name(w.men[0])} saw it. He turns to the wall and starts washing very carefully.` : `${w.men.length} men saw it. All of them find something fascinating about the tiles.`, s: 3.6 });
    if (w.guards.length) steps.push({ t: 'say', who: undefined, name: w.guards[0].name, text: 'HEY! DROP IT! ON THE FLOOR! ON THE FUCKING FLOOR!', s: 2.6 });
    steps.push(
      { t: 'fade', to: 1, s: 1 },
      { t: 'narrate', text: 'Somebody yells for the CO. Two orderlies wheel him out on a gurney, under a sheet that isn\'t over his face. Yet.', s: 4.4 },
      { t: 'do', fn: () => { uw.crew.markGone(d); } },
      { t: 'fade', to: 0, s: 1 },
      { t: 'bars', on: false }, { t: 'cam', at: null },
    );
    g.scene.play({
      id: 'showerhit', steps,
      onEnd: () => {
        s.stage = 'done'; s.ready = true;
        uw.log(`Put ${this.name(d)} in the hospital for the Syndicate. Transferred out, critical.`);
        g.notify(`By evening count ${this.name(d)}'s bunk is stripped. "Transferred," Rourke says. "Mainland hospital. Critical." Nobody asks which hospital. Go and see the Clerk.`, 'warn');
        const loud = downed ? 10 : 0;
        if (w.guards.length) { s.caught = true; g.addHeat(35); g.bust(w.guards[0]); }
        else if (w.men.length) { const h = Math.min(30, 12 * w.men.length) + loud; g.addHeat(h); g.notify(`Heat +${h}. Men saw. Some of them will talk, eventually, to somebody.`, 'bad'); if (g.rng.chance(0.4 * w.men.length)) uw.report = { at: g.time + g.rng.range(60, 180), by: w.men[0].nick || w.men[0].name }; }
        else { g.addHeat(6 + loud); g.notify(`Nobody saw. The guards ask questions anyway — loud ones, all evening. Heat +${6 + loud}.`, 'warn'); }
      },
    });
  }

  // ───────────────────────── Old Heads: Sol's test ─────────────────────────
  pickTest() {
    const g = this.g, s = this.s!;
    const brick = g.npc('brick');
    const grudge = g.flags.viktor_deal === 'refused' && !g.flags.brick_settled;
    const canBeat = !!brick && this.uw.available(brick) && !grudge;
    if (canBeat && g.rng.chance(0.5)) { s.stage = 'beat'; return 'beat'; }
    const man = this.pickMan();
    if (!man) { s.stage = canBeat ? 'beat' : 'done'; s.ready = !canBeat; return s.stage; }
    s.stage = 'give'; s.who = pkey(man); s.story = g.rng.int(0, GIVE_STORIES.length - 1);
    return 'give';
  }
  giveStory() { return GIVE_STORIES[this.s?.story ?? 0]; }

  startBeat() {
    const g = this.g, b = g.npc('brick');
    if (!b) return;
    b.hostile = true; b.attackCd = 0.8; b.bark = 'Thief.'; b.barkT = 2;
    this.beat = { p: b, hp: g.player.hp, hits: 0, cd: b.attackCd };
    g.notify('Keep your hands down. Don\'t hit back. Don\'t run.', 'warn');
  }
  private beatTick(dt: number) {
    const bt = this.beat!, g = this.g, pl = g.player, b = bt.p;
    if (bt.failed !== undefined) { // he's done with you once you've hit him; calm him down after a bit
      bt.failed += dt;
      if (bt.failed > 14 && !(g.flags.viktor_deal === 'refused' && !g.flags.brick_settled)) { b.hostile = false; this.beat = null; }
      return;
    }
    if (b.attackCd > bt.cd + 0.01) b.attackCd = g.rng.range(1.4, 2.2);
    bt.cd = b.attackCd;
    if (pl.hp < bt.hp && pl.ko <= 0) { const lost = bt.hp - pl.hp; pl.hp += lost * 0.3; bt.hits++; }
    bt.hp = pl.hp;
    if (bt.hits >= 5 || pl.hp < 32) this.endBeat(true);
  }
  endBeat(pass: boolean) {
    const g = this.g, bt = this.beat, s = this.s;
    if (!bt || !s) return;
    if (pass) {
      bt.p.hostile = false; bt.p.bark = '...We\'re square. Tell the old man he\'s got a soft one.'; bt.p.barkT = 4;
      this.beat = null;
      s.stage = 'done'; s.ready = true;
      g.notify('Brick walks off flexing his hand. You didn\'t lift yours once. Go and see Sol.', 'good');
      this.uw.log('Took a beating from Brick for something somebody else did.');
    } else {
      const b = bt.p;
      this.fail('You hit back. Across the yard, Sol turns back to his tomatoes. "Next season, son."', -6, 4);
      b.hostile = true; b.bark = 'Oh, NOW he\'s a fighter.'; b.barkT = 3;
      this.beat = { p: b, hp: g.player.hp, hits: 0, cd: b.attackCd, failed: 0 };
    }
  }

  // ───────────────────────── hooks from Underworld ─────────────────────────
  /** true = handled (skip the usual standing penalties) */
  onPlayerHit(t: Person) {
    if (this.jump?.live && this.jump.atk.includes(t)) { this.jump.given++; return true; }
    if (this.beat && this.beat.failed === undefined && t === this.beat.p) { this.endBeat(false); return true; }
    return false;
  }
  onKO(p: Person, by: Person) {
    const g = this.g, j = this.jump;
    // ritual beatings hurt, but they never kill: cap the injury count so this knockout can't be the fatal one
    const ritual = p === g.player && ((j?.live && j.atk.includes(by)) || (this.beat && this.beat.failed === undefined && by === this.beat.p));
    if (ritual) g.flags.injury = Math.min(g.flags.injury || 0, 1);
    const du = this.duel;
    if (du && p === du && by === g.player) { this.endDuel(du); if (this.s?.stage === 'shank') setTimeout(() => this.stab(du, true), 0); return true; }
    if (du && p === g.player && by === du) {
      // leave him armed until the knockout lands: Game reads `lethal` after this hook (it may be the last thing you feel)
      this.duel = null; setTimeout(() => this.endDuel(du), 0);
      if (this.s?.stage === 'shank') this.fail(`You came round on the shower floor with your own blood in your mouth. ${this.name(du)} kept your shiv as a souvenir. The Clerk doesn't hire men who lose fights to accountants.`, -16, 6);
      g.take('shiv');
      return true;
    }
    if (j?.live) {
      if (p === g.player) { this.finishJump(true); return true; }
      if (j.atk.includes(p) && by === g.player) { this.s!.dropped = true; p.bark = 'Aw, fuck — he\'s actually —'; p.barkT = 2; return true; }
    }
    if (this.beat && this.beat.failed === undefined && p === g.player) { this.endBeat(true); return true; }
    return false;
  }
  /** conversation routing for initiation targets */
  talk(npc: Person) {
    const g = this.g, s = this.s;
    if (!s || !s.who || pkey(npc) !== s.who) return false;
    if (s.fid === 'table' && s.stage === 'collect') { g.ui.dialogue(g, npc, 'cr_debtor'); return true; }
    if (s.fid === 'table' && s.stage === 'shank') { g.ui.dialogue(g, npc, 'cr_shank'); return true; }
    if (s.fid === 'count' && s.stage === 'give') { g.ui.dialogue(g, npc, 'cr_give'); return true; }
    return false;
  }

  onMinute(t: number) {
    const g = this.g, s = this.s;
    if (!s) return;
    if (s.stage === 'jump' && s.aday === g.day && t === JUMP_AT + 45 && !this.jump) {
      s.miss = (s.miss || 0) + 1;
      if (s.miss >= 2) this.fail('Twice you didn\'t show. Gaff: "He\'s scared of a hug. Forget him."', -8, 4);
      else { s.aday = g.day + 1; this.uw.adjust('pier', -4, 'you didn\'t show'); g.notify('You didn\'t show for your jump-in. Word from the court: "Tomorrow. Three. Last chance, fish."', 'warn'); }
    }
    if ((s.stage === 'collect' || s.stage === 'report') && g.day > (s.aday || 0)) this.fail('The Clerk crosses your name off a list. "Viktor doesn\'t wait on anybody. Especially not new people."', -8);
    if (s.stage === 'shank') {
      if (!this.byKey(s.who)) { s.stage = 'report'; s.aday = g.day + 1; s.who = undefined; }
      else if (g.day > (s.aday || 0) || (g.day === s.aday && t >= 1100)) this.fail('You let the day go. The Clerk: "Viktor asked me what kind of man you are. I told him I\'d find out. I found out."', -12, 4);
    }
    if (s.stage === 'give' && !this.byKey(s.who)) { const m = this.pickMan(); if (m) s.who = pkey(m); }
  }

  /** chip text for the HUD */
  chip() {
    const s = this.s, g = this.g;
    if (!s) return '';
    const who = this.byKey(s.who);
    const lead = s.fid === 'table' ? 'the Clerk' : s.fid === 'pier' ? 'Gaff' : 'Sol';
    if (s.ready) return `Done — see ${lead}.`;
    switch (s.stage) {
      case 'jump': return s.aday === g.day ? 'Get jumped in: 15:00, behind the south bleachers. Don\'t run.' : 'Get jumped in: tomorrow 15:00, behind the south bleachers.';
      case 'collect': return `Collect $40 from ${this.name(who)} (Cell ${who?.cell ?? '?'})`;
      case 'report': return 'Tell the Clerk he can\'t pay.';
      case 'shank': return `Viktor wants an example. ${this.name(who)}, in the showers — he showers last, 17:30 to 18:20. ${this.g.has('shiv') ? '' : 'Get a blade.'}`;
      case 'test': return 'Three clean days. Go and see Sol.';
      case 'beat': return 'Tell Brick you took his bag. Don\'t hit back.';
      case 'give': return `Help ${this.name(who)} (Cell ${who?.cell ?? '?'}) — quietly.`;
    }
    if (s.fid === 'count') return `${s.clean}/3 clean days`;
    if (s.fid === 'table') return `Hold the parcel until Day ${s.day + 2}`;
    return '';
  }

  /** objective pointer; urgent = a time window the player could miss */
  guide(): (GuideTarget & { urgent?: boolean }) | null {
    const g = this.g, s = this.s, t = this.uw.tod();
    if (!s) return null;
    const pT = (p: Person | null | undefined, label: string, hint = '', urgent = false) => (p && !p.hidden && p.x > 0 ? { x: p.x, y: p.y, who: p, label, kind: 'story' as const, hint, urgent } : null);
    if (s.ready) return pT(g.npc(s.fid === 'table' ? 'clerk' : s.fid === 'pier' ? 'gaff' : 'sol'), 'Finish your initiation');
    if (s.stage === 'jump' && s.aday === g.day && t >= JUMP_AT - 90 && t < JUMP_AT + 45) return { x: JUMP_SPOT[0] * TILE + 16, y: JUMP_SPOT[1] * TILE + 16, label: 'Jump-in — behind the south bleachers', kind: 'story', hint: '15:00 · Take it. Don\'t run.', urgent: t >= JUMP_AT - 40 };
    if (s.stage === 'collect') return pT(this.byKey(s.who), `Collect from ${this.name(this.byKey(s.who))}`);
    if (s.stage === 'report') return pT(g.npc('clerk'), 'Report to the Clerk');
    if (s.stage === 'shank') { const d = this.byKey(s.who); if (t >= 1015 && t < 1100) return pT(d, `${this.name(d)} — showers`, this.inShowers(d) ? 'He showers last' : 'On his way to the showers', true); return null; }
    if (s.stage === 'test') return pT(g.npc('sol'), 'See Brother Sol');
    if (s.stage === 'beat') return pT(g.npc('brick'), 'Tell Brick it was you');
    if (s.stage === 'give') return pT(this.byKey(s.who), `Help ${this.name(this.byKey(s.who))}`);
    return null;
  }
}

