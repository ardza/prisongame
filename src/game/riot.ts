// Greywater — riots, riot guards, the hidden tension meter, and the warden's one-time lesson.
//
// One facade (`RiotSystem`, g.riot) is constructed by Game and called from one-line hooks:
//   update(dt) after the NPC loop · onMinute(t) · npc(p, dt) near the top of updateNPC ·
//   onHit(att, target) in punch · preBust(by) at the top of bust · objInteract/interact in
//   computeInteract · afterSchedule() · locked() from isLockdown · save()/load() for the save.
// Rendering lives in render/riotfx.ts, HUD bits in ui/riotui.ts, the cutscene in scenes.ts.
import type { Game } from './game';
import type { Person } from './person';
import { makePerson } from './person';
import { TILE } from '../world/map';
import { findPath } from '../world/pathfind';
import { FACTIONS, FID } from '../data/factions';
import { ITEMS } from '../data/items';
import { dist, clamp } from '../core/util';
import { pads } from '../core/gamepad';
import { Keister, KState } from './keister';
import { wardenSpankScene } from './scenes';

export type RiotKind = 'gang' | 'prison';
type Role = 'fight' | 'loot' | 'burn' | 'hide' | 'watch';
interface Rioter { p: Person; role: Role; fid: FID | null; foe: Person | null; foeT: number; spot: { x: number; y: number } | null; actT: number; gas: number; down: boolean; cuffed: boolean; hits: number; attacker?: boolean; loots: number }
export interface Fire { x: number; y: number; t: number; life: number }
export interface Gas { x: number; y: number; t: number; life: number }
export interface Canister { sx: number; sy: number; tx: number; ty: number; t: number; dur: number }
interface Victim { p: Person; nurse: boolean; guardT: number; saved: boolean; lost: boolean; lostT: number; announced: boolean }

export interface RiotRun {
  kind: RiotKind; sides: FID[]; t: number; phase: 'riot' | 'response' | 'ending';
  rioters: Map<number, Rioter>; team: Person[]; perim: Person[]; slots: Map<number, number>;
  fires: Fire[]; gas: Gas[]; cans: Canister[];
  victim: Victim | null;
  center: { x: number; y: number } | null; cpath: { x: number; y: number }[]; cgoal: string; cT: number;
  part: number; seen: boolean; lastHit: number; looted: number; arrested: boolean; tied: boolean; hitGuard: boolean; hitRival: number;
  gasCd: number; barkT: number; endT: number; gateOpen: boolean; roomsHot: Set<string>;
  speeds: Map<number, number>; lootSpots: { x: number; y: number; kind: string }[]; looted_: Set<string>;
  gasOnPlayer: number; coordinated: boolean; rally?: { x: number; y: number }; casualty?: Person; stall?: number; gassed?: boolean;
}

export interface RiotState {
  tension: number; lastRiot: number; riots: number;
  plan: { day: number; a: FID; b: FID; at: number; id: string; heard?: boolean } | null;
  aft: { until: number; kind: RiotKind; day: number } | null;
  badFood: boolean; foodDay: number; seen: Record<string, boolean>;
  active: RiotKind | null; protects: number; ringleader: number;
  keister?: KState;
}
const fresh = (): RiotState => ({ tension: 15, lastRiot: -99, riots: 0, plan: null, aft: null, badFood: false, foodDay: 0, seen: {}, active: null, protects: 0, ringleader: 0 });

const STORY_SAFE = new Set(['jonah', 'moss', 'wrench', 'viktor', 'sol', 'clerk']);
const BARKS = {
  start: ['THIS IS IT!', 'Whose yard? OUR YARD!', 'Get the fucking screws!', 'Tear it down!', 'Burn this bitch down!', 'No more grey loaf!'],
  mid: ['Hit the canteen!', 'Pudding cups! PUDDING CUPS!', 'Somebody grab the keys!', 'Where\'s Rourke?! WHERE\'S ROURKE?!', 'Burn it! Burn it all!', 'Twenty years! TWENTY YEARS!'],
  response: ['RIOT TEAM!', 'Shields! They got shields!', 'Gas! GAS!', 'Hold the line, boys!', 'They\'re coming through the hall!'],
  gas: ['*cough* My eyes!', 'Okay! OKAY! *cough*', 'I can\'t see! I can\'t—', 'I give, I give!', '*hack* Jesus fucking Christ...'],
  hide: ['Not my riot.', 'I got eleven months left. No.', 'Wake me when it\'s over.', 'Keep your head down, fish.'],
  watch: ['Oh, here we go.', 'Hit him! HIT HIM! Stomp that motherfucker!', 'Five smokes on the big one!', 'This is better than TV.'],
  team: ['RIOT TEAM! ON THE GROUND!', 'Shields! Advance!', 'Step! Step! Step!', 'Get on the goddamn ground! Down! DOWN!', 'Hands! Show me hands!', 'Stay down!', 'Zip-tie, next!'],
  cuff: ['Zip-tie! Next!', 'This one\'s done.', 'Face in the dirt. Good boy.', 'One more for the bus.'],
  guardsBack: ['Fall back! FALL BACK!', 'Seal it! Seal the doors!', 'Not worth it — move!'],
  victim: ['Help! HELP!', 'Get off me—', 'I got kids, man! I got fucking kids!', 'Somebody!'],
  nurse: ['Get out of my infirmary!', 'Take the aspirin and go!', 'Don\'t you dare.'],
  chatter: ['One more cold tray, I swear to God.', 'Somebody\'s gonna get hurt.', 'Feels like a storm in here.', 'They keep squeezing, something\'s gonna pop.', 'You hear what Mercer did to that kid on C? Broke both his hands in the door.', 'Block\'s too full. Too many bodies.'],
};

const GANG_BARKS = (f: FID) => { const F = FACTIONS[f]; return [`${F.initials}! ${F.initials}!`, `${F.initials} up! Get some!`, `This is ${F.initials} yard now!`, 'Run up then! RUN UP!', 'Fuck around and find out!', 'Hold the bench! Hold it!']; };

const RIOT_AP = (seed: number) => ({ skin: ['#e8b994', '#b07a4f', '#d29b6c', '#5e3b25', '#f3d2b3'][seed % 5], hairStyle: 0, hairColor: '#141210', facial: seed % 3, build: 2 + (seed % 2), mark: 0, outfit: 'riot' as const });

export class RiotSystem {
  s: RiotState = fresh();
  keister: Keister;
  cur: RiotRun | null = null;
  /** warden cutscene state (render/riotfx.ts draws the panel from this) */
  spank = { on: false, t: 0, trig: -9, n: 0, hit: -9 };
  /** tear-gas intensity on the player 0..1 (drives the blurred edge overlay) */
  gasI = 0;
  private brawlSeen: object | null = null;
  private escalateAt = -1;
  private walkers = new Map<number, number>();
  private lastMeal = '';

  constructor(public g: Game) {
    this.keister = new Keister(g);
    // freshness affects what the markets pay (wrapped here so economy.ts stays untouched)
    const eco = g.uw.eco, orig = eco.sellPrice.bind(eco);
    eco.sellPrice = (f, id) => Math.round(orig(f, id) * this.keister.priceMul(id));
  }

  // ───────────────────────── queries ─────────────────────────
  active() { return !!this.cur; }
  locked() { return !!this.s.aft && this.g.time < this.s.aft.until; }
  owns(p: Person) {
    const c = this.cur;
    if (c) return c.rioters.has(p.id) || c.team.includes(p) || c.perim.includes(p) || c.victim?.p === p || (p.kind === 'guard' && !p.hidden);
    if (this.locked() && p.kind === 'inmate' && !p.hidden && !this.g.uw.solitary.has(p.id)) return true;
    return false;
  }
  /** riot officers don't take bribes or chat */
  noTalk(p: Person) { const r = this.cur?.rioters.get(p.id); return p.ap.outfit === 'riot' || (!!this.cur && p.kind === 'guard') || (!!r && r.role !== 'hide'); }
  tensionWord() { const t = this.s.tension; return t >= 85 ? 'Something is about to give.' : t >= 70 ? 'The block feels wrong today. Men are watching the guards.' : ''; }
  addTension(v: number) { this.s.tension = clamp(this.s.tension + v, 0, 100); }

  // ───────────────────────── hooks ─────────────────────────
  afterSchedule() {
    if (!this.locked()) return;
    for (const d of this.g.map.doors) if (d.lock === 'cell' || d.lock === 'yard') d.locked = true;
    if (this.g.uw) this.g.uw.yardClosed = true;
  }

  onHit(att: Person, t: Person) {
    const c = this.cur, g = this.g;
    if (!c || att !== g.player) return;
    c.lastHit = performance.now();
    const r = c.rioters.get(t.id);
    c.part += t.kind === 'guard' ? 3 : 1;
    if (t.kind === 'guard') c.hitGuard = true;
    if (r) {
      r.foe = g.player; r.foeT = 4;
      const j = g.uw.s.joined;
      if (j && r.fid && r.fid !== j) c.hitRival++;
      if (c.victim && r.attacker && !c.victim.saved) { r.attacker = false; }
    }
    if (this.seenBy(g.player)) c.seen = true;
    g.addHeat(t.kind === 'guard' ? 6 : 2);
  }

  /** Top of Game.bust: first time caught outside the walls, the warden has a word first. */
  preBust(by: Person): boolean {
    const g = this.g;
    if (g.ended || g.flags.busting || g.scene.active) return false;
    const r = g.roomOf(g.player);
    const outside = !r || r.id === 'nml' || r.id === 'outside';
    if (outside && !g.flags.warden_spanked) {
      g.flags.warden_spanked = true;
      const pos = { x: g.player.x, y: g.player.y };
      g.scene.play(wardenSpankScene(g, () => { g.player.x = pos.x; g.player.y = pos.y; g.bust(by); }));
      return true;
    }
    if (this.cur && by.ap.outfit === 'riot') this.cur.arrested = true;
    this.keister.strip(by);
    return false;
  }

  /** Riot loot: canteen, kitchen, pill cabinet. */
  objInteract(o: { kind: string; x: number; y: number; label?: string; tag?: string }): { label: string; fn: () => void } | null {
    const c = this.cur, g = this.g;
    if (!c || c.phase === 'ending') return null;
    const r = g.map.roomIdAt(o.x * TILE + 16, o.y * TILE + 16)?.id || '';
    let kind = '';
    if (r === 'infirmary' && (o.kind === 'cabinet' || o.kind === 'shelf')) kind = 'pills';
    else if ((r === 'canteen' || r === 'kitchen') && (o.kind === 'counter' || o.kind === 'crate' || o.kind === 'stove' || o.kind === 'shelf')) kind = 'food';
    else if (r === 'guardroom' && o.kind === 'locker') kind = 'locker';
    if (!kind) return null;
    const key = `${o.x},${o.y}`;
    if (c.looted_.has(key)) return { label: 'Already picked clean', fn: () => g.notify('Somebody beat you to it. Somebody always does.') };
    const label = kind === 'pills' ? 'Loot the pill cabinet' : kind === 'locker' ? 'Rifle the officers\' lockers' : 'Loot the canteen stores';
    return { label, fn: () => g.action('Looting', 2, () => {
      c.looted_.add(key); c.looted++; c.part += 1;
      if (this.seenBy(g.player)) c.seen = true;
      g.addHeat(4);
      const pool = kind === 'pills' ? ['meds', 'meds', 'hooch'] : kind === 'locker' ? ['cigs', 'uniform', 'coffee', 'keycopy'] : ['chocolate', 'cigs', 'coffee', 'chocolate'];
      const got = [g.pick(pool), g.pick(pool)];
      for (const i of got) g.give(i);
      g.notify(`Looted: ${got.map((i) => ITEMS[i].name).join(' and ')}. Somebody is going to want to know where that came from.`, 'good');
    }, true) };
  }

  /** Downed officers carry keys. */
  interact(tx: number, ty: number): { label: string; fn: () => void } | null {
    const c = this.cur, g = this.g;
    if (!c) return null;
    for (const p of g.people) {
      if (p.kind !== 'guard' || p.ko <= 0 || p.hidden || p.ap.outfit === 'riot' || (p as any)._searched) continue;
      if (Math.abs(Math.floor(p.x / TILE) - tx) > 1 || Math.abs(Math.floor(p.y / TILE) - ty) > 1) continue;
      return { label: `Search ${p.name} (out cold)`, fn: () => g.action('Going through his belt', 2.2, () => {
        (p as any)._searched = true; c.part += 2; c.looted++;
        if (this.seenBy(g.player)) c.seen = true;
        g.addHeat(8);
        g.give('keycopy'); if (g.rng.chance(0.5)) g.give('cigs');
        g.notify(`${p.name}'s key ring. Staff doors, the gates — they all answer to this. The delivery gate is on the west side, past no man's land.`, 'good');
        g.unlockPlan('disguise');
      }, true) };
    }
    return null;
  }

  // ───────────────────────── per-minute ─────────────────────────
  onMinute(t: number) {
    const g = this.g, s = this.s, uw = g.uw;
    this.keister.onMinute();
    // daily tension: an island prison built for half this many men
    if (t === 360) {
      if (s.tension > 30) this.addTension(-3);
      this.addTension(4);
      s.badFood = g.rng.chance(0.35); s.foodDay = g.day;
      if (g.heat > 60) this.addTension(2);
      this.planGang();
    }
    // bad food
    if (s.badFood && s.foodDay === g.day && (t === 720 || t === 1080)) { this.addTension(3); this.canteenGripe(); }
    if (g.flags.lastMeal && g.flags.lastMeal !== this.lastMeal) {
      const fresh = this.lastMeal !== '';
      this.lastMeal = g.flags.lastMeal;
      if (fresh && s.badFood && s.foodDay === g.day) { g.mood(-3); g.notify('Grey loaf again, with a gravy that has a skin on it. The men at your table stare at their trays like the trays owe them money. Mood −3.', 'warn'); }
    }
    // guard brutality: the sadistic ones on shift wear on everybody
    if (t % 60 === 0) {
      for (const p of uw.guards.guardList()) if (!p.hidden && uw.guards.profile(p).disp === 'sadistic') this.addTension(0.12);
      if (g.isLockdown() && !this.locked()) this.addTension(0); // night lockdown is routine
    }
    // daily events feed it (read from the underworld's event list)
    if (uw.s.events.day === g.day) for (const e of uw.s.events.list) {
      if (!e.done) continue;
      const k = `ev_${g.day}_${e.id}`;
      if (s.seen[k]) continue;
      s.seen[k] = true;
      const v = ({ toss: 5, blackout: 2, fish: 3, brawl: 3, visit: -4, mail: -1, drop: 0 } as Record<string, number>)[e.id] ?? 0;
      this.addTension(v);
    }
    if (uw.yardClosed && !this.locked() && !s.seen[`yc_${g.day}`]) { s.seen[`yc_${g.day}`] = true; this.addTension(3); }
    if (t === 0) for (const k of Object.keys(s.seen)) { const d = +k.split('_')[1]; if (d < g.day - 1) delete s.seen[k]; }
    // yard chatter as it builds
    if (s.tension >= 62 && !this.cur && g.rng.chance(1 / 45)) {
      const near = g.people.filter((p) => p.kind === 'inmate' && !p.hidden && !p.sleeping && p.ko <= 0 && p.barkT <= 0 && dist(p.x, p.y, g.player.x, g.player.y) < 220);
      if (near.length) { const p = g.pick(near); p.bark = g.pick(BARKS.chatter); p.barkT = 3.5; }
    }
    // the coordinated gang riot
    const pl = s.plan;
    if (pl && pl.day === g.day) {
      if (!pl.heard && t >= 480 && t < pl.at) this.leak(pl);
      if (t >= pl.at && !this.cur) {
        if (uw.s.usedIntel.includes(pl.id)) { s.plan = null; g.notify('Word reached the guard room. Two Dock Boys and a Syndicate soldier went to the hole before lunch, and the yard stayed quiet.', 'info'); }
        else if (g.period.id === 'yard' && !uw.yardClosed && this.canStart()) { s.plan = null; this.start('gang', [pl.a, pl.b], true); }
        else if (t > 990) s.plan = null;
      }
    }
    // the big one
    if (g.period.id === 'yard' && t >= 810 && t <= 930 && s.tension >= 85 && g.day >= 4 && g.day - s.lastRiot >= 6 && this.canStart() && g.rng.chance(1 / 25)) this.start('prison');
    // lockdown aftermath
    if (s.aft) {
      if (g.time >= s.aft.until) {
        s.aft = null; g.uw.yardClosed = false; g.applySchedule();
        g.notify('Lockdown lifted. Cell doors roll back. The block exhales, and somebody immediately asks who has cigarettes.', 'good');
      } else {
        g.dayLog.worked = true; // no shifts during a lockdown — never a strike against you
        if ((t === 420 || t === 720 || t === 1080) && g.inOwnCell(g.player)) {
          g.needs.hunger = clamp(g.needs.hunger + 45, 0, 100);
          g.notify(g.pick(['A tray slides through the slot: cold beans and a slice of something beige.', 'Lunch through the slot. A sandwich with the crusts stapled shut. Somehow.', 'Dinner in your cell. The gravy has formed a skin thick enough to sign.']), 'info');
        }
      }
    }
  }

  private canStart() {
    const g = this.g;
    return !this.cur && !this.locked() && !g.scene.active && !g.ended && !g.flags.busting && !g.inMenu && g.day >= 3;
  }

  private planGang() {
    const g = this.g, s = this.s;
    if (s.plan || s.tension < 45 || g.day < 3 || g.day - s.lastRiot < 4 || this.locked() || !g.rng.chance(0.25)) return;
    const pair: [FID, FID] = g.rng.chance(0.75) ? ['pier', 'table'] : ['table', 'count'];
    s.plan = { day: g.day, a: pair[0], b: pair[1], at: g.rng.int(840, 900), id: `riot_${g.day}` };
  }
  private leak(pl: NonNullable<RiotState['plan']>) {
    const g = this.g, uw = g.uw;
    if (g.rng.chance(0.7)) return;
    const m = g.people.find((p) => p.kind === 'inmate' && !p.hidden && p.ko <= 0 && (uw.fidOf(p) === pl.a || uw.fidOf(p) === pl.b) && dist(p.x, p.y, g.player.x, g.player.y) < 200);
    if (!m) return;
    const f = uw.fidOf(m)!;
    if (uw.s.stand[f] < 0 && uw.s.joined !== f) return;
    pl.heard = true;
    m.bark = g.pick(['After lunch. All of us.', 'Today they pay.', 'Bring your hands to the yard.']); m.barkT = 3.5;
    uw.addIntel({ id: pl.id, fid: pl.a, kind: 'brawl', text: `${FACTIONS[pl.a].name} and ${FACTIONS[pl.b].name} are planning more than a fight in the yard this afternoon. Everybody's going. It's going to be a riot.` });
  }
  private canteenGripe() {
    const g = this.g;
    const ps = g.people.filter((p) => p.kind === 'inmate' && !p.hidden && p.barkT <= 0 && g.roomOf(p)?.id === 'canteen');
    for (let i = 0; i < Math.min(3, ps.length); i++) { const p = g.pick(ps); p.bark = g.pick(['This meat has a fucking pulse.', 'It\'s grey. Why is it grey?', 'I\'m not eating that. You eat that.', 'They\'re feeding us the boxes now.']); p.barkT = 3; }
  }

  // ───────────────────────── start ─────────────────────────
  start(kind: RiotKind, sides: FID[] = ['pier', 'table'], coordinated = false) {
    const g = this.g, uw = g.uw;
    if (this.cur) return false;
    const brawl = uw.brawl;
    const bf = brawl?.fighters.filter((f) => !f.hidden) || [];
    const rally = bf.length ? { x: Math.floor(bf.reduce((a, f) => a + f.x, 0) / bf.length / TILE), y: Math.floor(bf.reduce((a, f) => a + f.y, 0) / bf.length / TILE) } : { x: 47, y: 50 };
    if (brawl) { const bs = (uw as any).baseSpeed as Map<number, number> | undefined; for (const f of brawl.fighters) { const b = bs?.get(f.id); if (b) f.speed = b; } bs?.clear(); brawl.over = true; uw.brawl = null; }
    const c: RiotRun = {
      kind, sides, t: 0, phase: 'riot', rioters: new Map(), team: [], perim: [], slots: new Map(), fires: [], gas: [], cans: [], victim: null,
      center: null, cpath: [], cgoal: '', cT: 0, part: 0, seen: false, lastHit: -1e9, looted: 0, arrested: false, tied: false, hitGuard: false, hitRival: 0,
      gasCd: 4, barkT: 0, endT: 0, gateOpen: false, roomsHot: new Set(), speeds: new Map(), lootSpots: this.findLootSpots(), looted_: new Set(), gasOnPlayer: 0, coordinated,
    };
    c.rally = rally;
    this.s.plan = null;
    this.cur = c; this.s.active = kind;
    const yard = (p: Person) => { const r = g.roomOf(p)?.id; return r === 'yard' || r === 'yardway'; };
    for (const p of g.people) {
      if (p.kind !== 'inmate' || p.hidden || p.dead || p.sleeping || uw.solitary.has(p.id) || g.scene.owns(p)) continue;
      const fid = uw.fidOf(p);
      let role: Role;
      const R = g.rng.next();
      if (p.key && STORY_SAFE.has(p.key)) role = 'hide';
      else if ((g.roomOf(p)?.id || '').startsWith('cell') && ((kind === 'gang' && !(coordinated && fid && sides.includes(fid))) || this.locked() || g.rng.next() > (fid ? 0.65 : 0.35))) role = 'hide'; // napping in his cell when it kicked off — most stay put
      else if (uw.fishP.includes(p)) role = 'hide';
      else if (kind === 'gang') role = fid && sides.includes(fid) && (yard(p) || coordinated || g.rng.chance(0.5)) ? 'fight' : yard(p) && !fid && R < 0.3 ? 'fight' : yard(p) && R < 0.75 ? 'watch' : 'hide';
      else if (fid) role = R < 0.7 ? 'fight' : R < 0.88 ? 'loot' : 'burn';
      else role = R < 0.3 ? 'hide' : R < 0.55 ? 'loot' : R < 0.7 ? 'burn' : 'fight';
      c.rioters.set(p.id, { p, role, fid, foe: null, foeT: 0, spot: null, actT: 0, gas: 0, down: false, cuffed: false, hits: 0, loots: 0 });
      c.speeds.set(p.id, p.speed);
      if (role !== 'hide' && role !== 'watch') p.speed *= 1.35;
      p.hostile = false; p.act = undefined; p.path = []; p.goal = undefined;
      if (role !== 'hide' && g.rng.chance(0.5)) { p.bark = kind === 'gang' && fid && role === 'fight' ? g.pick(GANG_BARKS(fid)) : kind === 'gang' ? g.pick(BARKS.watch) : g.pick(BARKS.start); p.barkT = 2.5; }
    }
    // the guard who didn't get out in time / the nurse with the pill cabinet
    if (kind === 'prison') {
      const yg = g.people.filter((p) => p.kind === 'guard' && !p.key && !p.hidden && g.roomOf(p)?.id === 'yard');
      const ok = g.npc('okafor');
      const nurse = ok && !ok.hidden && (!yg.length || g.rng.chance(0.4));
      const vp = nurse ? ok! : yg[0] || g.people.find((p) => p.kind === 'guard' && !p.key && !p.hidden && p.name !== 'Ofc. Lacey');
      if (vp) {
        if (!nurse && g.roomOf(vp)?.id !== 'yard') { vp.x = 47 * TILE + 16; vp.y = 52 * TILE + 16; vp.path = []; }
        c.victim = { p: vp, nurse: !!nurse, guardT: 0, saved: false, lost: false, lostT: 0, announced: false };
        const pool = [...c.rioters.values()].filter((r) => r.role === 'fight' || (nurse && r.role === 'loot')).sort((a, b) => dist(a.p.x, a.p.y, vp.x, vp.y) - dist(b.p.x, b.p.y, vp.x, vp.y));
        for (const r of pool.slice(0, nurse ? 2 : 3)) { r.attacker = true; r.role = 'fight'; r.foe = vp; r.foeT = 99; }
      }
      // the doors the inmates care about
      for (const d of g.map.doors) if (d.tag === 'kitchenDoor') d.forcedOpen = 9999;
    }
    g.alarm = 4; g.shake = Math.max(g.shake, 0.7);
    pads.rumble(0.9, 0.7, 600);
    const title = kind === 'prison' ? 'RIOT — the whole yard has turned on the guards.' : `GANG RIOT — ${FACTIONS[sides[0]].name} and ${FACTIONS[sides[1]].name} are going to war in the yard.`;
    g.notify(title, 'bad');
    g.notify(kind === 'prison'
      ? 'Your call: fight, loot, run, or get back to your cell and keep your head down. Hiding costs you nothing.'
      : `${uw.s.joined && sides.includes(uw.s.joined) ? 'Your crew is in it. Stand with them — or don\'t.' : 'Not your war. Your cell is the safest place in Greywater right now.'}`, 'info');
    uw.log(kind === 'prison' ? 'A riot tore through Greywater.' : `${FACTIONS[sides[0]].name} and ${FACTIONS[sides[1]].name} turned a yard fight into a riot.`);
    g.guide?.tip?.('riot', 'Riot: stay in your cell and nothing happens to you. Fighting earns gang respect and heat; looting finds rare things (downed officers carry keys); protecting staff earns real sentence credit. Riot teams zip-tie anyone outside a cell.');
    return true;
  }

  private findLootSpots() {
    const g = this.g, out: { x: number; y: number; kind: string }[] = [];
    for (const o of g.map.objs) {
      const r = g.map.roomIdAt(o.x * TILE + 16, o.y * TILE + 16)?.id;
      let k = '';
      if (r === 'infirmary' && (o.kind === 'cabinet' || o.kind === 'shelf')) k = 'pills';
      if ((r === 'canteen' || r === 'kitchen') && (o.kind === 'counter' || o.kind === 'crate' || o.kind === 'stove')) k = 'food';
      if (!k) continue;
      for (const [dx, dy] of [[0, 1], [0, -1], [-1, 0], [1, 0], [0, o.h], [o.w, 0]]) {
        const x = o.x + dx, y = o.y + dy;
        if (!g.map.solidAt(x, y) && g.map.roomIdAt(x * TILE + 16, y * TILE + 16)?.id === r) { out.push({ x, y, kind: k }); break; }
      }
    }
    return out;
  }

  // ───────────────────────── NPC control ─────────────────────────
  /** Called from updateNPC (after KO handling). Returns true when the riot drives this person. */
  npc(p: Person, dt: number): boolean {
    const c = this.cur, g = this.g;
    if (!c) {
      if (!this.locked() || p.kind !== 'inmate' || g.uw.solitary.has(p.id)) return false;
      if (g.period.id === 'lockdown') return false; // night: the normal sleep logic
      // daytime lockdown: in your cell, on your bunk or at the bars
      const cell = g.map.cells[(p.cell || 1) - 1];
      p.sleeping = false; p.act = p.id % 3 === 0 ? 'crossed' : undefined;
      this.go(p, cell.x + 1 + (p.id % 2), cell.y + 1, dt);
      return true;
    }
    if (c.team.includes(p) || c.perim.includes(p)) { this.teamAI(p, dt); return true; }
    if (c.victim?.p === p) { this.victimAI(c.victim, dt); return true; }
    const r = c.rioters.get(p.id);
    if (r) { this.rioterAI(r, dt); return true; }
    if (p.kind === 'guard' && !p.hidden) { this.fallBack(p, dt); return true; }
    return false;
  }

  private fallBack(p: Person, dt: number) {
    const g = this.g, c = this.cur!;
    p.flashlight = false; p.alert = 0; p.seesPlayer = false;
    if (p.gstate !== 'post') { p.gstate = 'post'; if (c.t < 8) { p.bark = g.pick(BARKS.guardsBack); p.barkT = 2.5; } }
    const k = (p.id * 7) % 6;
    const spots = [[70, 23], [71, 24], [72, 25], [73, 23], [70, 25], [72, 24]];
    const [x, y] = spots[k];
    if (this.go(p, x, y, dt, 1.6)) { p.dir = Math.PI; p.act = undefined; }
  }

  private victimAI(v: Victim, dt: number) {
    const g = this.g, c = this.cur!, p = v.p, pl = g.player;
    p.flashlight = false; p.alert = 0;
    if (v.saved) {
      if (!v.nurse && this.go(p, 72, 23, dt, 1.4)) p.dir = Math.PI;
      if (v.nurse) { p.act = 'search'; }
      return;
    }
    if (v.lost) { if (!v.nurse) p.ko = Math.max(p.ko, 1); return; }
    if (!v.announced && c.t > 3) {
      v.announced = true;
      g.notify(v.nurse ? 'Nurse Okafor is trapped in the Infirmary with men who want the pill cabinet. She could use a body between her and them.' : `${p.name} didn't make it out of the yard. Three men have him against the fence.`, 'warn');
    }
    if (v.nurse) { const post = p.post || { x: 51, y: 36 }; this.go(p, post.x, post.y, dt); }
    else p.moving = false;
    if (p.barkT <= 0 && g.rng.chance(dt * 0.4)) { p.bark = g.pick(v.nurse ? BARKS.nurse : BARKS.victim); p.barkT = 2.5; }
    const atk = [...c.rioters.values()].filter((r) => r.attacker && this.activeR(r));
    const close = atk.filter((r) => dist(r.p.x, r.p.y, p.x, p.y) < 60);
    // protecting: stand between them, or put them down
    if (dist(pl.x, pl.y, p.x, p.y) < 50 && pl.ko <= 0) v.guardT += dt;
    if ((v.guardT >= 10 || (atk.length === 0 && v.guardT > 0.5)) && !v.saved) {
      v.saved = true;
      for (const r of atk) { r.attacker = false; r.foe = null; r.p.bark = g.pick(['Leave it. He\'s with the screws.', 'Not worth it.', 'You picked a side, fish.']); r.p.barkT = 3; }
      p.bark = v.nurse ? 'Thank you. I won\'t forget this.' : 'I owe you. I owe you.'; p.barkT = 3.5;
      g.notify(v.nurse ? 'You stood between Okafor and the men who wanted her cabinet. They backed off.' : `You got ${p.name} clear. The men who had him back off — but they saw your face.`, 'good');
      for (const r of atk) if (r.fid) g.uw.adjust(r.fid, -6, 'you sided with the screws', true);
      return;
    }
    if (v.nurse && close.length) { v.lostT += dt; if (v.lostT > 45) { v.lost = true; g.notify('They cleaned out the pill cabinet. Okafor locked herself in the supply closet and won\'t come out.', 'warn'); } }
  }

  private freeNear(x: number, y: number, p: Person) {
    for (let i = 0; i < 12; i++) { const tx = x + this.g.rng.int(-2, 2), ty = y + this.g.rng.int(-2, 2); if (!this.g.blocked(p, tx, ty)) return { x: tx, y: ty }; }
    return { x, y };
  }

  private crowd(r: Rioter): string[] {
    const c = this.cur!;
    if (c.phase === 'response') return BARKS.response;
    if (c.kind === 'gang') return r.fid && c.sides.includes(r.fid) && r.role === 'fight' ? GANG_BARKS(r.fid) : BARKS.watch;
    return c.t > 18 ? BARKS.mid : BARKS.start;
  }

  private activeR(r: Rioter) { return !r.cuffed && !r.down && r.p.ko <= 0 && !r.p.hidden; }

  private rioterAI(r: Rioter, dt: number) {
    const g = this.g, c = this.cur!, p = r.p;
    p.sleeping = false;
    if (r.cuffed) { p.moving = false; p.act = 'sit'; return; }
    if (r.down) {
      p.moving = false; p.act = 'sit';
      if (p.barkT <= 0 && r.gas > 0 && g.rng.chance(dt * 0.3)) { p.bark = g.pick(BARKS.gas); p.barkT = 2; }
      return;
    }
    if (p.hp < 22 && r.role !== 'hide') { r.down = true; p.bark = 'Okay! I\'m done! I\'m done!'; p.barkT = 2.5; return; }
    if (r.gas > 2.4) { r.down = true; p.bark = g.pick(BARKS.gas); p.barkT = 2.5; return; }
    p.act = undefined;
    // watchers sit down when the shields get close
    const nearTeam = c.team.find((m) => dist(m.x, m.y, p.x, p.y) < 150);
    if (nearTeam && (r.role === 'watch' || r.role === 'loot' || r.role === 'burn') && g.rng.chance(dt * 1.5)) { r.down = true; p.bark = 'I\'m down! I\'m down!'; p.barkT = 2; return; }
    switch (r.role) {
      case 'hide': {
        const cell = g.map.cells[(p.cell || 1) - 1];
        if (this.go(p, cell.x + 1 + (p.id % 2), cell.y + 1, dt, 1.2)) { p.dir = Math.PI / 2; if (p.barkT <= 0 && g.rng.chance(dt * 0.05)) { p.bark = g.pick(BARKS.hide); p.barkT = 3; } }
        return;
      }
      case 'watch': {
        p.moving = false;
        if (p.barkT <= 0 && g.rng.chance(dt * 0.25)) { p.bark = g.pick(BARKS.watch); p.barkT = 2.5; }
        return;
      }
      case 'loot': case 'burn': {
        if (!r.spot) {
          if (r.role === 'loot') { const sp = c.lootSpots.length ? c.lootSpots[(p.id * 13 + r.loots * 7) % c.lootSpots.length] : null; r.spot = sp ? { x: sp.x, y: sp.y } : null; }
          else { const S = g.map.spots; const arr = g.rng.chance(0.5) ? S.yard : S.canteenSeat; const sp = arr?.[(p.id * 5 + c.fires.length) % arr.length]; r.spot = sp ? { x: sp.x, y: sp.y } : null; }
          if (!r.spot) { r.role = 'fight'; return; }
        }
        if (this.go(p, r.spot.x, r.spot.y, dt, 1.2)) {
          r.actT += dt; p.act = 'search';
          if (r.actT > (r.role === 'burn' ? 3 : 7)) {
            if (r.role === 'burn' && c.fires.length < 7) { c.fires.push({ x: p.x + Math.cos(p.dir) * 12, y: p.y + 4, t: 0, life: 70 + g.rng.range(0, 30) }); p.bark = g.pick(['Burn it!', 'Let it burn!', 'Light it UP!']); p.barkT = 2; }
            else if (r.role === 'loot') { p.bark = g.pick(['Pudding cups!', 'Got the good stuff!', 'Painkillers, baby!', 'Who wants coffee?!']); p.barkT = 2; }
            r.actT = 0; r.spot = null; r.loots++;
            if (r.loots >= 2 || r.role === 'burn') r.role = g.rng.chance(0.5) ? 'fight' : 'loot';
          }
        }
        return;
      }
      case 'fight': {
        r.foeT -= dt;
        const foeOk = (f: Person | null) => !!f && !f.hidden && f.ko <= 0 && !(c.rioters.get(f.id) && !this.activeR(c.rioters.get(f.id)!)) && !(f === g.player && (g.flags.busting || g.scene.active || g.inOwnCell(f)));
        if (r.attacker && c.victim && !c.victim.saved && !c.victim.lost) r.foe = c.victim.p;
        else if (!foeOk(r.foe) || r.foeT <= 0) { r.foe = this.pickFoe(r); r.foeT = 3; }
        const f = r.foe;
        if (!f) { // rampage
          if (!r.spot || this.go(p, r.spot.x, r.spot.y, dt, 1.1)) { const S = g.map.spots.yard, inYard = ['yard', 'yardway'].includes(g.roomOf(p)?.id || ''); r.spot = c.kind === 'gang' && !inYard ? this.freeNear(c.rally!.x, c.rally!.y, p) : (c.kind === 'gang' && inYard) || !S ? { x: Math.floor(p.x / TILE) + g.rng.int(-3, 3), y: Math.floor(p.y / TILE) + g.rng.int(-3, 3) } : S[g.rng.int(0, S.length - 1)]; }
          return;
        }
        const d = dist(p.x, p.y, f.x, f.y);
        if (d > 22) { this.go(p, Math.floor(f.x / TILE), Math.floor(f.y / TILE), dt, 1.15, d < 70 ? f : undefined); return; }
        p.moving = false; p.dir = Math.atan2(f.y - p.y, f.x - p.x);
        if (p.attackCd <= 0 && g.rng.chance(dt * 2.4)) {
          if (f.ap.outfit === 'riot') { f.hp = Math.max(f.hp, 200); } // shields eat punches
          g.punch(p); r.hits++;
          if (g.rng.chance(0.15)) { p.bark = g.pick(this.crowd(r)); p.barkT = 1.8; }
        }
        return;
      }
    }
  }

  private pickFoe(r: Rioter): Person | null {
    const g = this.g, c = this.cur!, p = r.p, j = g.uw.s.joined;
    const B: { p: Person | null; d: number } = { p: null, d: 1e9 };
    const consider = (o: Person, max: number, bias = 0) => { const d = dist(o.x, o.y, p.x, p.y) - bias; if (d < max && d < B.d) { B.d = d; B.p = o; } };
    if (c.kind === 'prison' && r.fid && g.rng.chance(0.6)) for (const m of c.team) consider(m, 200);
    if (B.p) return B.p;
    for (const o of c.rioters.values()) {
      if (o === r || !this.activeR(o) || (o.role !== 'fight' && c.kind === 'prison')) continue;
      if (c.kind === 'gang') {
        // gang men fight the other side (and anyone who jumped in); opportunists swing at whoever's wearing colours
        if (o.role !== 'fight') continue;
        if (r.fid ? (o.fid === r.fid || (o.fid && !c.sides.includes(o.fid))) : !o.fid) continue;
      }
      else if (r.fid && o.fid === r.fid) continue;
      consider(o.p, c.kind === 'gang' ? 640 : 320);
    }
    // the player is fair game for the other side
    const pl = g.player;
    if (pl.ko <= 0 && !g.inOwnCell(pl) && r.fid) {
      const enemy = (j && j !== r.fid && (c.kind === 'prison' || c.sides.includes(j))) || g.uw.s.stand[r.fid] <= -40;
      if (enemy) consider(pl, 180, 30);
    }
    return B.p;
  }

  // ───────────────────────── riot team ─────────────────────────
  private deploy() {
    const g = this.g, c = this.cur!;
    const n = c.kind === 'prison' ? 8 : 5; // ~50 men on the block now
    for (let i = 0; i < n; i++) {
      const p = makePerson({ name: 'Riot Officer', kind: 'guard', ap: RIOT_AP(i), x: (77 + (i % 3)) * TILE + 16, y: (23 + Math.floor(i / 3) * 2) * TILE + 16, speed: 58, gstate: 'post' });
      { const tx = 77 + (i % 3), ty = 23 + Math.floor(i / 3) * 2; if (g.blocked(p, tx, ty)) { const f = this.freeNear(78, 24, p); p.x = f.x * TILE + 16; p.y = f.y * TILE + 16; } }
      p.hp = 400; p.dir = Math.PI;
      g.people.push(p); c.team.push(p); c.slots.set(p.id, i);
    }
    c.center = { x: 74 * TILE + 16, y: 24 * TILE + 16 }; c.cT = Math.PI;
    if (c.kind === 'prison') {
      for (let i = 0; i < 2; i++) {
        const p = makePerson({ name: 'Riot Officer', kind: 'guard', ap: RIOT_AP(i + 7), x: (i ? 14 : 36) * TILE + 16, y: (i ? 52 : 64) * TILE + 16, speed: 64, gstate: 'patrol' });
        p.hp = 400; p.route = i ? [{ x: 13, y: 50 }, { x: 13, y: 58 }, { x: 16, y: 64 }] : [{ x: 36, y: 64 }, { x: 26, y: 64 }, { x: 18, y: 64 }]; p.routeI = 0;
        g.people.push(p); c.perim.push(p);
      }
    }
    c.phase = 'response';
    g.alarm = 3; g.shake = Math.max(g.shake, 0.5);
    g.notify('The riot team is in. Shields, helmets, gas. They\'re taking it back room by room.', 'warn');
    c.team[0].bark = 'RIOT TEAM! EVERYBODY ON THE GROUND!'; c.team[0].barkT = 3.5;
    pads.rumble(0.6, 0.9, 400);
  }

  private teamAI(m: Person, dt: number) {
    const g = this.g, c = this.cur!, pl = g.player;
    m.gstate = c.perim.includes(m) ? m.gstate : 'post'; m.alert = 0;
    if (c.perim.includes(m)) return this.perimAI(m, dt);
    const ctr = c.center!;
    // player: zip-tied if passive, arrested if hot
    const dp = dist(m.x, m.y, pl.x, pl.y);
    if (dp < 26 && pl.ko <= 0 && !g.flags.busting && !g.scene.active && !g.inOwnCell(pl) && !c.tied && !c.arrested) {
      const hot = performance.now() - c.lastHit < 15000 || (c.part >= 3 && c.seen);
      if (hot) { c.arrested = true; m.bark = 'That\'s one of them! Cuff him!'; m.barkT = 2.5; g.bust(m); return; }
      this.tiePlayer(m); return;
    }
    // engage nearby rioters
    let tgt: Rioter | null = null, bd = 150;
    for (const r of c.rioters.values()) {
      if (r.cuffed || r.p.hidden || r.role === 'hide') continue;
      const d = dist(r.p.x, r.p.y, m.x, m.y);
      if (d < bd && dist(r.p.x, r.p.y, ctr.x, ctr.y) < 190) { bd = d; tgt = r; }
    }
    // a man already on the cuffs doesn't need two officers
    if (tgt && (tgt.down || tgt.p.ko > 0) && c.team.some((o) => o !== m && (o as any).riotTgt === tgt!.p.id && dist(o.x, o.y, tgt!.p.x, tgt!.p.y) < 30)) tgt = null;
    (m as any).riotTgt = tgt ? tgt.p.id : 0;
    if (tgt) {
      (m as any).riotBusy = c.t;
      const t = tgt.p;
      if (bd > 22) { this.go(m, Math.floor(t.x / TILE), Math.floor(t.y / TILE), dt, 1.1, bd < 70 ? t : undefined); return; }
      m.moving = false; m.dir = Math.atan2(t.y - m.y, t.x - m.x);
      if (t.ko > 0 || tgt.down) {
        tgt.actT += dt;
        if (tgt.actT > 0.9) { tgt.cuffed = true; tgt.down = true; t.ko = 0; t.hp = Math.max(t.hp, 30); t.act = 'sit'; m.bark = g.pick(BARKS.cuff); m.barkT = 1.6; }
      } else if (m.attackCd <= 0 && g.rng.chance(dt * 2)) {
        if (t.hp > 14) t.hp -= 9; // baton
        g.punch(m);
        if (g.rng.chance(0.3)) { m.bark = g.pick(BARKS.team); m.barkT = 1.6; }
      }
      return;
    }
    // hold the line on our slot
    const i = c.slots.get(m.id) || 0, n = c.team.length;
    const front = Math.min(4, n), rank = i < front ? 0 : 1, k = rank ? i - front : i, w = rank ? n - front : front;
    const hx = Math.cos(c.cT), hy = Math.sin(c.cT);
    const off = (k - (w - 1) / 2) * 22;
    let sx = ctr.x - hy * off - hx * rank * 26, sy = ctr.y + hx * off - hy * rank * 26;
    if (g.blocked(m, Math.floor(sx / TILE), Math.floor(sy / TILE))) { sx = ctr.x - hx * i * 18; sy = ctr.y - hy * i * 18; }
    const d = dist(m.x, m.y, sx, sy);
    if (d > 48) this.go(m, Math.floor(sx / TILE), Math.floor(sy / TILE), dt, 1.25);
    else if (d > 3) { const a = Math.atan2(sy - m.y, sx - m.x); g.moveBy(m, Math.cos(a) * m.speed * 1.1 * dt, Math.sin(a) * m.speed * 1.1 * dt); m.moving = true; m.walk += dt * 9; m.dir = c.cT; }
    else { m.moving = false; m.dir = c.cT; }
    if (m.barkT <= 0 && i === 0 && g.rng.chance(dt * 0.3)) { m.bark = g.pick(BARKS.team); m.barkT = 2.2; }
  }

  private tiePlayer(m: Person) {
    const g = this.g, c = this.cur!, pl = g.player;
    c.tied = true;
    m.bark = 'ON THE GROUND! NOW!'; m.barkT = 2.5;
    g.hitFlash = 0.6; g.shake = Math.max(g.shake, 0.4);
    const cell = g.map.cells[(pl.cell || 3) - 1];
    pl.x = (cell.x + 2) * TILE + 16; pl.y = (cell.y + 1) * TILE + 16;
    g.mood(-5);
    g.notify('Face in the dirt, a knee in your back, zip-ties. Forty minutes later they march you back to your cell. You didn\'t throw a punch they could prove. No charge.', 'warn');
  }

  private perimAI(m: Person, dt: number) {
    const g = this.g, pl = g.player;
    const r = g.roomOf(pl)?.id;
    const out = r === 'nml' || r === 'loading' || !r;
    const d = dist(m.x, m.y, pl.x, pl.y);
    if (out && pl.ko <= 0 && !g.flags.busting && !g.scene.active && d < 7 * TILE && g.los(m.x, m.y - 12, pl.x, pl.y - 12)) {
      if (m.gstate !== 'chase') { m.gstate = 'chase'; m.bark = 'RUNNER! Perimeter, RUNNER!'; m.barkT = 2.5; g.alarm = 3; g.notify('The perimeter team has seen you!', 'bad'); }
      m.lastSeen = { x: pl.x, y: pl.y };
      if (d < 20) { g.bust(m); m.gstate = 'patrol'; return; }
      this.go(m, Math.floor(pl.x / TILE), Math.floor(pl.y / TILE), dt, 1.6, d < 70 ? pl : undefined);
      return;
    }
    if (m.gstate === 'chase' && m.lastSeen && d < 12 * TILE) { this.go(m, Math.floor(m.lastSeen.x / TILE), Math.floor(m.lastSeen.y / TILE), dt, 1.4); if (dist(m.x, m.y, m.lastSeen.x, m.lastSeen.y) < 20) m.gstate = 'patrol'; return; }
    m.gstate = 'patrol';
    const rt = m.route!; const wp = rt[m.routeI % rt.length];
    if (this.go(m, wp.x, wp.y, dt, 0.9)) m.routeI++;
  }

  private moveCenter(dt: number) {
    const g = this.g, c = this.cur!, ctr = c.center!;
    // goal: nearest unresolved rioter (not hiding in a cell)
    let goal: Person | null = null, bd = 1e9;
    for (const r of c.rioters.values()) {
      if (r.cuffed || r.p.hidden || r.role === 'hide') continue;
      const d = dist(r.p.x, r.p.y, ctr.x, ctr.y) - (r.down || r.p.ko > 0 ? 160 : 0); // men already on the floor are the easy ones
      if (d < bd) { bd = d; goal = r.p; }
    }
    // stop while the line is busy close by
    // stop while an officer is actually cuffing/fighting near the line (but never stall more than a few seconds)
    const engaged = c.team.some((m) => c.t - ((m as any).riotBusy ?? -99) < 0.5 && dist(m.x, m.y, ctr.x, ctr.y) < 200) || c.team.some((m) => dist(m.x, m.y, ctr.x, ctr.y) > 150);
    c.stall = engaged ? (c.stall || 0) + dt : 0;
    if (!goal || (engaged && c.stall < 6) || dist(goal.x, goal.y, ctr.x, ctr.y) < 40) return;
    const key = `${Math.floor(goal.x / TILE)},${Math.floor(goal.y / TILE)}`;
    if (key !== c.cgoal || !c.cpath.length) {
      c.cgoal = key;
      const fake = c.team[0];
      c.cpath = (findPath(Math.floor(ctr.x / TILE), Math.floor(ctr.y / TILE), Math.floor(goal.x / TILE), Math.floor(goal.y / TILE), (x, y) => !g.blocked(fake, x, y)) || []).map((n) => ({ x: n.x * TILE + 16, y: n.y * TILE + 16 }));
    }
    const n = c.cpath[0]; if (!n) return;
    const d = dist(ctr.x, ctr.y, n.x, n.y);
    if (d < 4) { c.cpath.shift(); return; }
    const a = Math.atan2(n.y - ctr.y, n.x - ctr.x);
    let da = a - c.cT; while (da > Math.PI) da -= Math.PI * 2; while (da < -Math.PI) da += Math.PI * 2;
    c.cT += da * Math.min(1, dt * 3);
    const sp = 44 * dt;
    ctr.x += Math.cos(a) * Math.min(sp, d); ctr.y += Math.sin(a) * Math.min(sp, d);
  }

  private throwGas(dt: number) {
    const g = this.g, c = this.cur!;
    c.gasCd -= dt;
    if (c.gasCd > 0 || !c.center) return;
    const ctr = c.center;
    const act = [...c.rioters.values()].filter((r) => this.activeR(r) && r.role !== 'hide' && dist(r.p.x, r.p.y, ctr.x, ctr.y) < 8 * TILE && dist(r.p.x, r.p.y, ctr.x, ctr.y) > 50);
    const need = c.gas.length || c.cans.length || c.gassed ? 2 : 1; // the first canister goes in at the first sign of trouble
    const plNear = dist(g.player.x, g.player.y, ctr.x, ctr.y) < 6 * TILE && !g.inOwnCell(g.player) && performance.now() - c.lastHit < 20000;
    if (act.length < need && !plNear) return;
    c.gassed = true;
    const pts = act.length >= need ? act.map((r) => r.p) : [g.player];
    const tx = pts.reduce((s, p) => s + p.x, 0) / pts.length, ty = pts.reduce((s, p) => s + p.y, 0) / pts.length;
    const thrower = c.team[c.team.length - 1];
    c.cans.push({ sx: thrower.x, sy: thrower.y - 20, tx, ty, t: 0, dur: 0.9 });
    thrower.bark = 'GAS OUT!'; thrower.barkT = 2;
    c.gasCd = g.rng.range(9, 13);
  }

  // ───────────────────────── per-frame ─────────────────────────
  update(dt: number) {
    const g = this.g;
    this.keister.update(dt);
    if (this.spank.on) this.spankTick(dt);
    // a yard brawl can boil over
    const b = g.uw.brawl;
    if (b && !b.over && !this.cur) {
      if (this.brawlSeen !== b) {
        this.brawlSeen = b; this.escalateAt = -1;
        const ok = this.canStart() && g.day - this.s.lastRiot >= 4;
        if (ok && g.rng.chance(0.1 + this.s.tension / 250)) this.escalateAt = 5 + g.rng.range(0, 3);
      }
      if (this.escalateAt > 0 && b.t >= this.escalateAt) { this.escalateAt = -1; this.start('gang', [b.a, b.b]); g.notify('It\'s not a fight anymore. Everybody wearing those colours just joined in.', 'bad'); }
    }
    const c = this.cur;
    this.gasI = Math.max(0, this.gasI - dt * 0.5);
    if (!c) return;
    c.t += dt;
    const v = c.victim;
    if (v && !v.nurse && !v.saved) {
      if (!v.lost && c.t < 40) v.p.hp = Math.max(v.p.hp, 60); // give the player a window to get there
      if (!v.lost && v.p.ko > 0) { v.lost = true; g.notify(`${v.p.name} is down. Nobody's going to help him now. His keys are still on his belt.`, 'warn'); }
      if (v.lost) v.p.ko = Math.max(v.p.ko, 2);
    }
    if (g.scene.active && g.scene.id.startsWith('getaway')) return;
    // doors: the yard gate comes off in a prison riot
    if (c.kind === 'prison' && !c.gateOpen && c.t > 8) {
      c.gateOpen = true;
      const d = g.map.doors.find((x) => x.tag === 'yardgate'); if (d) d.forcedOpen = 9999;
      g.notify('They\'ve torn the yard gate off its hinges. Beyond it: no man\'s land, the west delivery gate — and soon, the riot team\'s perimeter.', 'warn');
    }
    for (const d of g.map.doors) if (d.tag === 'yarddoor') d.forcedOpen = Math.max(d.forcedOpen || 0, 1);
    if (c.phase === 'riot' && c.t > (c.kind === 'prison' ? 28 : 24)) this.deploy();
    if (c.phase === 'response') { this.moveCenter(dt); this.throwGas(dt); }
    g.alarm = Math.max(g.alarm, 0.5);
    // fires
    for (const f of c.fires) {
      f.t += dt;
      for (const p of g.people) if (!p.hidden && p.ko <= 0 && dist(p.x, p.y, f.x, f.y) < 18) { p.hp -= 3 * dt; if (p === g.player) g.hitFlash = Math.max(g.hitFlash, 0.15); }
    }
    c.fires = c.fires.filter((f) => f.t < f.life);
    // gas
    for (const cn of c.cans) { cn.t += dt; if (cn.t >= cn.dur) { c.gas.push({ x: cn.tx, y: cn.ty, t: 0, life: 17 }); if (dist(cn.tx, cn.ty, g.player.x, g.player.y) < 400) g.shake = Math.max(g.shake, 0.3); } }
    c.cans = c.cans.filter((cn) => cn.t < cn.dur);
    for (const r of c.rioters.values()) r.gas = Math.max(0, r.gas - dt * 0.3);
    let onPl = 0;
    for (const gs of c.gas) {
      gs.t += dt;
      const rad = this.gasR(gs);
      for (const r of c.rioters.values()) if (!r.cuffed && dist(r.p.x, r.p.y, gs.x, gs.y) < rad) { r.gas += dt * 1.3; r.p.hp -= dt * 3; }
      const pl = g.player;
      if (dist(pl.x, pl.y, gs.x, gs.y) < rad) onPl = Math.max(onPl, 1 - dist(pl.x, pl.y, gs.x, gs.y) / rad * 0.5);
    }
    c.gas = c.gas.filter((gs) => gs.t < gs.life);
    if (onPl > 0) {
      const pl = g.player;
      pl.hp = Math.max(8, pl.hp - dt * 2.5 * onPl);
      g.needs.energy = clamp(g.needs.energy - dt * 4 * onPl, 0, 100);
      this.gasI = Math.min(1, this.gasI + dt * 2);
      if (!c.gasOnPlayer) { c.gasOnPlayer = 1; g.notify('Tear gas. Your eyes are on fire, snot is pouring out of your face and your lungs have filed for divorce. Get out of the cloud.', 'bad'); }
    }
    // rooms going quiet, one at a time
    if (c.phase === 'response') {
      const hot = new Set<string>();
      for (const r of c.rioters.values()) if (this.activeR(r) && !(r.role === 'hide' && g.inOwnCell(r.p))) { const id = g.roomOf(r.p)?.id; if (id && !id.startsWith('cell')) hot.add(id); }
      for (const id of c.roomsHot) if (!hot.has(id)) { const room = g.map.rooms.find((x) => x.id === id); if (room && c.center && dist(c.center.x, c.center.y, (room.x + room.w / 2) * TILE, (room.y + room.h / 2) * TILE) < 22 * TILE) g.notify(`Riot team: ${room.name} secure.`, 'info'); }
      c.roomsHot = hot;
    } else {
      c.roomsHot.clear();
      for (const r of c.rioters.values()) if (this.activeR(r)) { const id = g.roomOf(r.p)?.id; if (id && !id.startsWith('cell')) c.roomsHot.add(id); }
    }
    // crowd barks
    c.barkT -= dt;
    if (c.barkT <= 0) {
      c.barkT = 0.7;
      const pool = [...c.rioters.values()].filter((r) => this.activeR(r) && r.role !== 'hide' && r.p.barkT <= 0 && dist(r.p.x, r.p.y, g.player.x, g.player.y) < 300);
      if (pool.length && g.rng.chance(0.5)) { const r = g.pick(pool); r.p.bark = g.pick(this.crowd(r)); r.p.barkT = 2.2; }
    }
    // done?
    const left = [...c.rioters.values()].filter((r) => !r.cuffed && !r.p.hidden && r.role !== 'hide' && !(r.role === 'watch' && r.down)).length;
    const timeUp = c.t > (c.kind === 'prison' ? 170 : 130);
    if (c.phase === 'response' && (left === 0 || timeUp)) {
      c.endT += dt;
      if (c.endT > 3 && !g.inMenu && !g.flags.busting && !g.scene.active) this.finish();
    }
  }

  gasR(gs: Gas) { return Math.min(1, gs.t / 2.5) * 78 * (gs.t > gs.life - 3 ? (gs.life - gs.t) / 3 : 1); }

  // ───────────────────────── end ─────────────────────────
  private finish() {
    const g = this.g, c = this.cur!, uw = g.uw, pl = g.player;
    c.phase = 'ending';
    const cuffed = [...c.rioters.values()].filter((r) => r.cuffed).length;
    const lines: string[] = [];
    lines.push(c.kind === 'prison'
      ? `It takes the riot team ${Math.round(c.t / 60 * 72)} minutes to retake Greywater. ${cuffed} men zip-tied face-down in the yard; the rest dragged out of the canteen by their collars, leaving teeth and smears on the tile.`
      : `The riot team breaks it up the old way. ${cuffed} men from ${FACTIONS[c.sides[0]].short} and ${FACTIONS[c.sides[1]].short} sit zip-tied in the dirt, bleeding on each other.`);
    if (c.fires.length || c.kind === 'prison') lines.push(c.kind === 'prison' ? 'The canteen smells of burnt pudding, pepper spray and opened bowels. Somebody wrote GREYWATER BURNS on the hall wall in ketchup. Some of it isn\'t ketchup.' : 'Two men go to the mainland hospital, one of them with a mop handle broken off in his thigh. Nobody saw anything.');
    // you
    let punish: 'none' | 'heat' | 'ringleader' = 'none';
    const inCell = g.inOwnCell(pl);
    if (c.arrested) lines.push('You already know how your day ends: cuffs, a strip search and the hole.');
    else if (c.part >= 3 && (c.seen || g.rng.chance(0.5))) { punish = 'ringleader'; lines.push('The camera footage is grainy, but your face isn\'t. You\'re named as a ringleader.'); }
    else if (c.part > 0) { punish = 'heat'; lines.push('Your name comes up in somebody\'s report. Nothing they can hang on you — but they\'ll be watching.'); }
    else if (inCell || c.tied) lines.push('You kept your head down. The riot team walks past your cell and doesn\'t even look in. Good.');
    else lines.push('You never threw a punch. The riot team marches you back to your cell with everybody else.');
    const v = c.victim;
    if (v?.saved) { lines.push(v.nurse ? 'Nurse Okafor files a report with your name in it — the good kind. The parole clerk reads it twice.' : `${v.p.name} tells the Captain you got him out. That buys you something money doesn't: days.`); }
    const until = c.kind === 'prison' ? (Math.floor(g.time / 1440) + 2) * 1440 + 360 : (Math.floor(g.time / 1440) + 1) * 1440 + 1020;
    const dayN = Math.floor(until / 1440) + (g.day - Math.floor(g.time / 1440));
    lines.push(`LOCKDOWN until Day ${dayN}, ${c.kind === 'prison' ? '06:00' : '17:00'}. Meals through the slot. No yard. Every cell gets tossed.`);
    // a riot is not a pillow fight: now and then a man doesn't get up (rare — population.ts refills slowly)
    const pool = [...c.rioters.values()].filter((r) => !r.p.key && !r.p.dead && r.role === 'fight' && (r.down || r.p.ko > 0 || r.hits > 0));
    const dies = pool.length && g.pop && g.rng.chance(c.kind === 'prison' ? 0.3 : 0.15) ? g.pick(pool).p : null;
    if (dies) lines.push(`${dies.name} doesn't get up. His head is the wrong shape. They take him out under a sheet that goes red in the middle, and the block goes very quiet.`);
    const leaderGuard = c.team[0];
    if (dies) c.casualty = dies;
    g.ui.card(c.kind === 'prison' ? 'The Riot' : 'Gang Riot', lines, () => this.cleanup(punish, until, leaderGuard));
  }

  private cleanup(punish: 'none' | 'heat' | 'ringleader', until: number, by: Person | undefined) {
    const g = this.g, c = this.cur!, uw = g.uw, pl = g.player;
    // ringleaders among the NPCs go to the hole
    const worst = [...c.rioters.values()].filter((r) => !r.p.key && r.hits > 2).sort((a, b) => b.hits - a.hits).slice(0, 3);
    const dead = c.casualty;
    if (dead && !dead.dead) g.pop?.kill(dead, c.kind === 'prison' ? 'riot' : 'shanked');
    for (const r of worst) if (!r.p.dead) uw.toSolitary(r.p);
    for (const r of c.rioters.values()) {
      const p = r.p;
      if (p.dead) continue;
      p.speed = c.speeds.get(p.id) ?? p.speed;
      p.act = undefined; p.ko = 0; p.hp = Math.max(p.hp, 50); p.hostile = p.key === 'brick' && g.flags.viktor_deal === 'refused' && !g.flags.brick_settled;
      p.path = []; p.goal = undefined; p.moving = false;
      if (uw.solitary.has(p.id)) continue;
      const cell = g.map.cells[(p.cell || 1) - 1];
      p.x = (cell.x + 1 + (p.id % 2)) * TILE + 16; p.y = (cell.y + 1) * TILE + 16;
    }
    for (const m of [...c.team, ...c.perim]) { const k = g.people.indexOf(m); if (k >= 0) g.people.splice(k, 1); }
    for (const p of g.people) if (p.kind === 'guard') { p.gstate = p.key === 'pell' ? 'post' : 'patrol'; p.alert = 0; p.path = []; p.act = undefined; if (p.ko > 0) { p.ko = 0; p.hp = 60; } }
    const ok = g.npc('okafor'); if (ok) { ok.act = undefined; ok.ko = 0; ok.hp = Math.max(ok.hp, 60); }
    for (const d of g.map.doors) if (d.tag === 'yardgate' || d.tag === 'kitchenDoor' || d.tag === 'yarddoor') d.forcedOpen = 0;
    // the player
    if (!g.flags.busting && !g.inOwnCell(pl) && !g.ended) { const cell = g.map.cells[(pl.cell || 3) - 1]; pl.x = (cell.x + 2) * TILE + 16; pl.y = (cell.y + 1) * TILE + 16; }
    const v = c.victim;
    if (v?.saved) {
      this.s.protects++;
      g.sentence = Math.max(1, g.sentence - 4); g.addHeat(-30);
      if (v.nurse) { g.addRel('okafor', 25); g.notify('Sentence −4 days. Heat −30. Okafor owes you.', 'good'); }
      else { const st = uw.guards.st(v.p); st.noFriskUntil = g.time + 3 * 1440; uw.guards.know(v.p, 'known'); g.notify(`Sentence −4 days. Heat −30. ${v.p.name} won't be frisking you any time soon.`, 'good'); }
      uw.log(v.nurse ? 'Protected Nurse Okafor during the riot.' : `Got ${v.p.name} out of the riot.`);
    }
    // gang standing
    const j = uw.s.joined;
    if (c.kind === 'gang' && j && c.sides.includes(j)) {
      if (c.hitRival > 0) uw.adjust(j, 8, 'you stood with your crew in the riot');
      else if (!c.part) uw.adjust(j, -3, 'you sat out the riot while your crew bled');
    }
    if (c.kind === 'prison' && c.hitGuard) for (const f of ['table', 'pier', 'count'] as FID[]) uw.adjust(f, 3, '', true);
    if (punish === 'heat') { g.addHeat(15); g.infraction('Participating in a riot', 0, true); g.notify('Infraction: participating in a riot. Heat +15.', 'bad'); }
    // lockdown
    this.s.aft = { until, kind: c.kind, day: g.day };
    this.s.lastRiot = g.day; this.s.riots++; this.s.active = null;
    this.s.tension = c.kind === 'prison' ? 5 : Math.max(10, this.s.tension - 35);
    this.s.plan = null;
    this.cur = null; this.gasI = 0;
    g.alarm = 0;
    g.applySchedule();
    this.tossCells();
    uw.log(`Lockdown after the ${c.kind === 'prison' ? 'riot' : 'gang riot'}.`);
    if (punish === 'ringleader' && by) {
      this.s.ringleader++;
      g.sentence += 2;
      g.notify('Named as a riot ringleader: sentence +2 days, on top of what the hole costs.', 'bad');
      g.bust(by);
    }
  }

  /** Every cell gets tossed after a riot. The prison wallet is the only safe place in Greywater. */
  private tossCells() {
    const g = this.g;
    const found = g.stash.filter((i) => ITEMS[i].contraband && !ITEMS[i].story && !(i === 'panel' && g.dig > 0) && g.rng.chance(0.6));
    for (const f of found) g.stash.splice(g.stash.indexOf(f), 1);
    if (found.length) { g.infraction('Contraband found in post-riot shakedown', 6, true); g.notify(`Post-riot shakedown. They took your desk apart: ${found.map((i) => ITEMS[i].name).join(', ')}. Gone.`, 'bad'); }
    else g.notify('Post-riot shakedown. They flip your mattress, read your mail, and find nothing.', 'info');
  }

  // ───────────────────────── helpers ─────────────────────────
  /** Is anybody in uniform looking at p right now? */
  seenBy(p: Person) {
    const g = this.g;
    return g.people.some((o) => o.kind === 'guard' && !o.hidden && o.ko <= 0 && dist(o.x, o.y, p.x, p.y) < 8 * TILE && g.los(o.x, o.y - 12, p.x, p.y - 12));
  }

  /** Walk toward a tile (pathfinding + steering). Returns true on arrival. `chase` steers straight at a person when close. */
  go(p: Person, gx: number, gy: number, dt: number, mul = 1, chase?: Person): boolean {
    const g = this.g;
    let tx = Math.floor(p.x / TILE), ty = Math.floor(p.y / TILE);
    // got up off a bunk / table: step onto the nearest free tile first
    if (g.map.solidAt(tx, ty)) {
      for (const [dx, dy] of [[0, 1], [1, 0], [-1, 0], [0, -1], [1, 1], [-1, 1], [0, 2], [2, 0], [-2, 0]]) if (!g.blocked(p, tx + dx, ty + dy)) { p.x = (tx + dx) * TILE + 16; p.y = (ty + dy) * TILE + 18; tx += dx; ty += dy; p.path = []; p.goal = undefined; break; }
    }
    if (chase) { this.steer(p, chase.x, chase.y, dt, mul); return false; }
    if (tx === gx && ty === gy) { p.moving = false; p.path = []; return true; }
    p.repath -= dt;
    if (!p.goal || p.goal.x !== gx || p.goal.y !== gy || (p.path.length === 0 && p.repath <= 0) || p.stuck > 1.2) {
      p.goal = { x: gx, y: gy }; p.stuck = 0; p.repath = 1 + Math.random();
      p.path = findPath(tx, ty, gx, gy, (x, y) => !g.blocked(p, x, y)) || [];
    }
    if (!p.path.length) { p.moving = false; return false; }
    const n = p.path[0];
    const nx = n.x * TILE + 16, ny = n.y * TILE + 20;
    if (dist(p.x, p.y, nx, ny) < 6) { p.path.shift(); return false; }
    this.steer(p, nx, ny, dt, mul);
    return false;
  }
  private steer(p: Person, x: number, y: number, dt: number, mul: number) {
    const g = this.g;
    const a = Math.atan2(y - p.y, x - p.x), sp = p.speed * mul, ox = p.x, oy = p.y;
    let sx = 0, sy = 0;
    for (const o of g.people) { if (o === p || o.hidden || o.sleeping) continue; const d = dist(o.x, o.y, p.x, p.y); if (d < 14 && d > 0.1) { sx += (p.x - o.x) / d; sy += (p.y - o.y) / d; } }
    g.moveBy(p, (Math.cos(a) * sp + sx * 20) * dt, (Math.sin(a) * sp + sy * 20) * dt);
    p.dir = a; p.moving = true; p.walk += dt * 9 * mul;
    if (dist(ox, oy, p.x, p.y) < sp * dt * 0.2) p.stuck += dt; else p.stuck = Math.max(0, p.stuck - dt);
  }

  // ───────────────────────── the warden's lesson ─────────────────────────
  spankBegin() { this.spank = { on: true, t: 0, trig: -9, n: 0, hit: -9 }; }
  spankSwing() { this.spank.trig = this.spank.t; }
  spankEnd() { this.spank.on = false; }
  private spankTick(dt: number) {
    const s = this.spank, g = this.g;
    s.t += dt;
    if (s.trig > 0 && s.t - s.trig >= 0.5 && s.hit < s.trig) {
      s.hit = s.t; s.n++;
      g.shake = Math.max(g.shake, 0.45);
      pads.rumble(0.85, 0.5, 160);
    }
  }

  // ───────────────────────── save / load ─────────────────────────
  save() { return { ...this.s, keister: this.keister.save() }; }
  load(s: any) {
    if (!s) return;
    const { keister, ...rest } = s;
    this.s = { ...fresh(), ...rest };
    this.keister.load(keister);
    // saved mid-riot: it ended while you were away — straight into the lockdown
    if (this.s.active) {
      const kind = this.s.active; this.s.active = null;
      this.s.aft = { until: (Math.floor(this.g.time / 1440) + 1) * 1440 + (kind === 'prison' ? 360 : 1020), kind, day: this.g.day };
      this.s.lastRiot = this.g.day;
      const g = this.g;
      for (const p of g.people) if (p.kind === 'inmate' && !p.hidden && p.cell) { const cell = g.map.cells[p.cell - 1]; p.x = (cell.x + 1 + (p.id % 2)) * TILE + 16; p.y = (cell.y + 1) * TILE + 16; }
    }
  }
}
