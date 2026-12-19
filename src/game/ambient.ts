// Greywater — ambient life: what inmates and guards do between story beats.
//
// The schedule (game.ts goalFor) says WHERE a period happens; this module decides what each
// person is DOING there: queueing for food and eating at a table, lifting, pickup basketball,
// laps, bleachers, dice, cards, talking through the bars, working a station. It hands Game a
// goal tile per inmate, then poses and turns people once they arrive, runs small talk between
// neighbours, and gives patrolling guards micro-behaviours (pauses, door checks, chats, breaks,
// rattling bars at night).
//
// Hooks into Game (all one-liners): goal(p) from goalFor, update(dt) after the NPC loop,
// guard(g, dt) at the top of the patrol branch. Poses are applied render-side by ambientPose()
// (called from fx.ts right after updateAnim) using pose names render/people.ts already draws.
import type { Game } from './game';
import type { Person } from './person';
import { TILE, Deco } from '../world/map';
import { FACTIONS, FID } from '../data/factions';
import { dist, clamp, angleDiff } from '../core/util';
import { bleacherSeats } from '../render/props';
import { CREW_TALK } from '../data/crewdata';

const UP = -Math.PI / 2, DOWN = Math.PI / 2, LEFT = Math.PI, RIGHT = 0;
type Pt = { x: number; y: number };

/** One thing a person is doing: where to stand (tile + exact pixel), which way to face, which pose. */
interface Slot {
  x: number; y: number; px: number; py: number;
  dir?: number; look?: Pt; pose?: string; ctx?: string; grp?: string;
  /** placed exactly (ignores collision); snapped back to the tile centre when the act ends */
  free?: boolean;
}
interface Act extends Slot { kind: string; tag: string; fast?: boolean; venue?: string; si?: number; out?: boolean }
interface Venue { id: string; slots: Slot[]; used: (number | 0)[] }
interface Group { key: string; ctx: string; members: Person[]; next: number; script: string[] | null; si: number; last: Person | null }
type MealState = 'queue' | 'seat' | 'eat' | 'bus' | 'loiter' | 'serve';
interface Diner { st: MealState; seat?: number; t: number; join: number }
interface GuardMode { ox?: number; oy?: number; mode: '' | 'pause' | 'door' | 'bars' | 'chat' | 'break' | 'return'; t: number; cd: number; tx?: number; ty?: number; face?: number; base?: number; partner?: Person; until?: number; last: number; spot?: number }

// ───────────────────────── small talk ─────────────────────────
/** Exchanges are spoken in turn by different members of a group; singles by one. */
const TALK: Record<string, string[][]> = {
  meal: [
    ['What is this?', 'Tuesday.'], ['You gonna eat that?', 'Touch my tray, lose the hand.'], ['Salt\'s gone again.', 'Kitchen sells it by the pinch.'],
    ['Beans again.', 'Beans is a promise. They keep it.'], ['Coffee\'s cold.', 'Coffee\'s brown. Be grateful.'], ['Rourke\'s on nights this week.', 'Good. Rourke sleeps on nights.'],
    ['Who\'s the new face?', 'Fish. Give him a week.'], ['Mail come?', 'Not for you.'], ['Pass the bread.', 'That\'s not bread. That\'s a fucking brick with ambition.'],
    ['Eleven years of this gravy.', 'Twelve for me.', 'Nobody asked.'], ['Chew quiet.'], ['Don\'t sit there. That\'s Deacon\'s seat.'], ['Tastes like the boat smelled. Like diesel and somebody else\'s piss.'],
  ],
  queue: [['Move it up!'], ['Come on, it\'s getting cold.'], ['Extra scoop. Come on, man.'], ['Same shit, different day.'], ['Hurry up, I got a seat to keep.'], ['They\'re out of spoons again.']],
  serve: [['Next!'], ['Tray. Keep moving.'], ['One scoop. Rules.'], ['You want it or not?'], ['Don\'t look at me, I just ladle the shit.']],
  yard: [
    ['Wind\'s off the water today.', 'Smells like freedom. And fish.'], ['How long you got left?', 'Don\'t ask a man that.'], ['Saw a gull take a sandwich off Pell.', 'Smartest thing on this rock.'],
    ['Hear the ferry horn last night?', 'Every night. Never for us.'], ['My lawyer says spring.', 'Your lawyer\'s a lying piece of shit. Said that last spring.'], ['Sun\'s out.', 'Enjoy it. Gone by four.'],
    ['Four towers.', 'Still four. I check.'], ['Who\'s got stamps?', 'Who\'s asking?'], ['Tide\'s coming in.'], ['Keep your back to the wall, kid.'],
  ],
  weights: [['Two more.', '...Easy for you to say.'], ['Lock your elbows.', 'I know how to lift.'], ['Spot me.', 'Got you. Push.'], ['That\'s light weight.', 'Then you lift it.'], ['Breathe. Breathe.'], ['Last rep.'], ['Viktor\'s watching. Make it pretty.']],
  hoops: [['Ball!'], ['Foul! That\'s a foul!', 'Ain\'t no fouls on Greywater.'], ['Check it.'], ['Nothing but net.'], ['You travel every time.'], ['Pass it!'], ['Ball don\'t lie.'], ['Mine!'], ['Box out!']],
  bleachers: [['Five on the skinny one.', 'Five what?', 'Five smokes.'], ['Gaff\'s got no left hand.', 'Gaff\'s got no left anything. Fucking bum.'], ['Shoot it!'], ['Brick!'], ['Air ball!'], ['Ref\'s blind.', 'There\'s no ref.', 'That\'s what I said.']],
  smoke: [['Last one.', 'You said that Tuesday.'], ['Light?', 'Cup your hands. Wind.'], ['Menthol? Who smokes menthol?', 'Man who pays in menthol.'], ['These taste like the boat.'], ['Screw\'s looking.', 'Screw\'s always looking.']],
  dice: [['Seven! Pay up.', 'Dice are loaded.', 'Dice are plastic. You\'re a sore-ass loser.'], ['Snake eyes.', 'Story of my life.'], ['Double or nothing.', 'You got nothing.'], ['Come on, come on...'], ['Roll \'em.'], ['Keep it low, screw\'s looking.']],
  garden: [['Tomatoes are coming in.', 'Count \'em. Someone will steal one.'], ['Pull from the root.', 'I know, Brother.'], ['Rain tonight.', 'Good. Saves the carrying.'], ['Dirt don\'t lie.'], ['Easy with the beans.']],
  cards: [['Gin.', 'You don\'t even know what gin is.', 'I know I won.'], ['Your deal.', 'Deck\'s short a queen.', 'Story of Greywater.'], ['Raise you two stamps.', 'Two stamps. Big man.'], ['Cut.'], ['Hit me.'], ['Read \'em and weep.'], ['You\'re counting cards.', 'I\'m counting days. Cards are easier.']],
  bars: [['Jonah draws birds on our wall.', 'Better than what\'s on mine.'], ['You up for chow tomorrow?', 'Where else would I be.'], ['Got any stamps?', 'For you? Maybe one.'], ['Lights out in an hour.', 'Then shut up for an hour.'], ['Letter from home?', 'From my sister. She\'s mad.'], ['Toss me that book.'], ['Keep it down, I\'m counting.']],
  tv: [['Change it.', 'Remote\'s been gone since \'09.'], ['That guy\'s guilty.', 'Everyone on that show\'s guilty.'], ['Turn it up.', 'Can\'t. Rules.'], ['Shh.'], ['Weather again.'], ['He\'s gonna get caught. Watch.']],
  block: [['Who took my soap?', 'Ask the drain.'], ['They tossed nine this morning.', 'Find anything?', 'Found nothing. Took it anyway. Thieving pigs.'], ['Hear the pipes at night?', 'That\'s the tide in the walls.'], ['Quiet tonight.', 'Don\'t say that.']],
  library: [['Shh.', 'I didn\'t say nothing.'], ['This one\'s missing the last page.', 'Then make one up.'], ['Got anything with boats?', 'Everything here\'s got boats.'], ['Moss says return it Friday.']],
  laundry: [['Who\'s bleeding on these sheets?', 'Don\'t ask.'], ['Dryer four eats socks.', 'Dryer four eats everything.'], ['Hot one, watch it.'], ['Fold it like you mean it.']],
  kitchen: [['More salt.', 'There is no more salt.'], ['What\'s for dinner?', 'Same as lunch. Later.'], ['Hot pan!'], ['Stir it, don\'t stare at it.'], ['Behind!']],
  workshop: [['Hand me the eight.', 'Eight\'s gone. Use the nine.'], ['Count the tools.', 'Rourke counts \'em twice.'], ['Measure twice.'], ['Mind your fingers.'], ['That\'s crooked.', 'That\'s character.']],
  loiter: [['Full?', 'Never.'], ['Back to it.'], ['That sat like a stone.'], ['Same again tonight.', 'Don\'t.']],
  table: [['Viktor wants the books by Friday.', 'Clerk has the books.', 'Clerk is the books.'], ['Dock boys are loud today.', 'Children are always loud. Then they get quiet, all at once, in the showers.'], ['Polite. Always polite.'], ['Nobody owes Viktor long.']],
  pier: [['Landlord\'s lifting again.', 'Let him. Old men need hobbies.'], ['Gaff says we own the court.', 'Gaff says a lot.'], ['Dock Boys, baby.'], ['Tide\'s ours.']],
  count: [['What day you on?', 'Two thousand and twelve.', 'Keep counting.'], ['Brother Sol says patience.', 'Sol\'s got thirty years of it.'], ['One day. Then the next one.']],
  crew: CREW_TALK,
  guard: [['Coffee machine\'s down again.', 'Warden\'s got a machine. Works fine.'], ['You on doubles?', 'Always on doubles.'], ['Rourke wants the count early.', 'Rourke wants everything early.'], ['That new fish is trouble.', 'They\'re all trouble. Some hide it.'], ['Ferry\'s late.', 'Fog.'], ['Quiet today.', 'Don\'t jinx it.'], ['Four more hours.', 'Four more years. Fuck me.']],
};
const NIGHT_BARS = ['Lights out.', 'Bunks. Now.', 'Sleep, gentlemen.', 'Feet off the bars, shitbird.', 'I hear that radio, it\'s mine.', 'Count\'s at six. Be in it.'];
const DOOR_LINES = ['Locked.', 'Still locked.', 'Good.'];

// ───────────────────────── fixed places ─────────────────────────
const C = (x: number, y: number): Pt => ({ x: x * TILE + 16, y: y * TILE + 20 });
const STATIONS: Record<string, [number, number, string, number][]> = {
  laundry: [[14, 28, 'search', LEFT], [16, 29, 'fold', DOWN], [20, 31, 'search', RIGHT], [17, 32, 'fold', UP], [14, 34, 'search', LEFT], [18, 29, 'fold', DOWN], [17, 35, 'search', DOWN], [20, 37, 'search', RIGHT], [15, 31, 'fold', RIGHT]],
  kitchen: [[61, 12, 'stir', UP], [62, 14, 'craft', DOWN], [64, 12, 'stir', UP], [66, 13, 'craft', RIGHT], [63, 16, 'craft', UP], [65, 12, 'stir', UP], [61, 19, 'search', DOWN], [64, 14, 'craft', DOWN], [66, 16, 'search', RIGHT]],
  workshop: [[25, 30, 'hammer', UP], [30, 30, 'hammer', UP], [25, 35, 'craft', UP], [30, 35, 'hammer', UP], [24, 28, 'craft', DOWN], [31, 28, 'hammer', DOWN], [26, 33, 'craft', DOWN], [31, 33, 'hammer', DOWN], [24, 39, 'search', DOWN], [32, 39, 'search', DOWN]],
  library: [[36, 29, 'shelve', UP], [39, 30, 'read', RIGHT], [42, 31, 'read', LEFT], [36, 32, 'shelve', UP], [40, 32, 'read', UP], [39, 31, 'read', RIGHT], [42, 30, 'read', LEFT], [36, 35, 'shelve', UP], [41, 29, 'read', DOWN], [36, 38, 'shelve', UP]],
};
/** canteen queue, head first: along the counter, then along the south wall */
const QUEUE: [number, number][] = [[57, 13], [57, 14], [57, 15], [57, 16], [57, 17], [57, 18], [57, 19], [57, 20], [57, 21], [56, 21], [55, 21], [54, 21], [53, 21], [51, 21], [50, 21], [49, 21], [48, 21], [47, 21], [46, 21], [45, 21]];
const SERVERS: [number, number][] = [[59, 13], [59, 16], [59, 18]];
const BUS: [number, number, number][] = [[45, 20, LEFT], [44, 18, DOWN]];
const LOITER: [number, number][] = [[47, 20], [48, 20], [49, 20], [50, 20], [54, 20], [55, 20]];
const GANG_TABLE: Record<FID, number> = { table: 0, count: 4, pier: 8 };
const JOG: [number, number][] = [[38, 45], [56, 45], [56, 59], [38, 59]];
const HOOP = { x: 75 * TILE + 16, y: 50 * TILE + 12 };

export class Ambient {
  private acts = new Map<number, Act>();
  private venues = new Map<string, Venue>();
  private groups = new Map<string, Group>();
  private diners = new Map<number, Diner>();
  private gmodes = new Map<number, GuardMode>();
  private base = new Map<number, number>();
  private key = '';
  private groupT = 0;
  private serveAt = 0;
  private recent: string[] = [];
  private court = { shooter: 0, t: 0, move: 0 };
  private seatsCache: { x: number; y: number; table: number; dir: number }[] | null = null;
  private bleachers: { south: Slot[]; north: Slot[] } | null = null;
  private tried = new Map<number, number>();

  constructor(public g: Game) {}

  // ───────────────────────── hooks ─────────────────────────
  /** Goal tile for an inmate, or null to fall back to the base schedule (game.ts / underworld.ts). */
  goal(p: Person): { x: number; y: number; tag: string } | null {
    if (p.kind !== 'inmate' || this.busy(p)) return null;
    const a = this.acts.get(p.id);
    return a ? { x: a.x, y: a.y, tag: a.tag } : null;
  }

  /** Per-frame: plan, meal flow, basketball, poses/facing and conversations. */
  update(dt: number) {
    const g = this.g, t = g.time % 1440;
    const key = this.planKey(t);
    if (key !== this.key) { this.key = key; this.replan(); }
    const pr = g.period.id;
    if (pr === 'lockdown') this.lateForLockup();
    if (pr === 'meal') this.mealTick();
    if (pr === 'yard') this.courtTick(dt);
    for (const p of g.people) {
      if (g.riot?.owns(p)) continue; // riots and riot lockdowns drive their own people (game/riot.ts)
      if (p.kind === 'guard') { this.guardPose(p); continue; }
      if (p.kind !== 'inmate' || p.hidden) continue;
      if (!this.base.has(p.id) && !this.inBrawl(p)) this.base.set(p.id, p.speed);
      let a = this.acts.get(p.id);
      const busy = this.busy(p);
      if (!a && !busy && this.plannable() && g.time >= (this.tried.get(p.id) ?? 0)) { this.tried.set(p.id, g.time + 2); this.assign(p); a = this.acts.get(p.id); }
      if (a && a.free && busy && !a.out) { this.release(p, a); a.out = true; }
      if (!a || busy) { p.act = undefined; this.speed(p, false); continue; }
      a.out = false;
      this.speed(p, !!a.fast);
      if (a.kind === 'jog') this.jogTick(p, a);
      this.settle(p, a, dt);
    }
    this.groupT -= dt;
    if (this.groupT <= 0) { this.groupT = 0.5; this.rebuildGroups(); }
    for (const gr of this.groups.values()) this.talkTick(gr, dt);
  }

  /** Patrol micro-behaviours. Returns true when it handled the guard this frame (skip the route). */
  guard(gd: Person, dt: number): boolean {
    const g = this.g;
    let s = this.gmodes.get(gd.id);
    if (!s) { s = { mode: '', t: 0, cd: g.rng.range(3, 10), last: g.time }; this.gmodes.set(gd.id, s); }
    if (s.mode && g.time - s.last > 3) this.endMode(gd, s);
    s.last = g.time;
    if (s.mode) return this.runMode(gd, s, dt);
    if (g.pop?.onDesk(gd)) return false; // desk duty: no wandering off
    s.cd -= dt;
    if (s.cd > 0) return false;
    s.cd = 1;
    return this.startMode(gd, s);
  }

  // ───────────────────────── planning ─────────────────────────
  private planKey(t: number) {
    const g = this.g, pr = g.period;
    switch (pr.id) {
      case 'yard': return `yard:${g.day}:${Math.floor((t - 780) / 60)}`;
      case 'work': return `work:${g.day}:${Math.floor((t - 480) / 40)}`;
      // the last stretch of free time pulls everyone back to the block so nobody is locked out at 22:00
      case 'free': return t >= 1245 ? `home:${g.day}` : `free:${g.day}:${Math.floor((t - 1140) / 53)}`;
      default: return `${pr.id}:${g.day}:${pr.from}`;
    }
  }
  private plannable() { const id = this.g.period.id; return id !== 'lockdown' && id !== 'meal' && !(id === 'yard' && this.g.uw.yardClosed); }
  private slot(i: number) { return Math.floor(this.g.time % 1440 - this.g.period.from) + i; }

  private replan() {
    const g = this.g;
    for (const [id, a] of this.acts) { const p = g.people.find((q) => q.id === id); if (p) this.release(p, a); }
    this.acts.clear(); this.venues.clear(); this.groups.clear(); this.diners.clear(); this.tried.clear();
    this.court = { shooter: 0, t: 0, move: 0 };
    const pr = g.period.id;
    if (pr === 'meal') { this.serveAt = g.time + 2; return; }
    if (!this.plannable()) return;
    this.buildVenues();
    // leaders and story characters first so they keep their haunts, then everyone else in a rotating order
    const hour = this.slot(0) / 60 | 0;
    const list = g.people.filter((p) => p.kind === 'inmate' && !p.hidden && !this.busy(p));
    const rank = (p: Person) => (p.key ? 0 : 1) * 1000 + ((p.id * 7 + hour * 5 + g.day * 3) % 97);
    list.sort((a, b) => rank(a) - rank(b));
    for (const p of list) this.assign(p);
  }

  private V(id: string, slots: Slot[]) { const ok = slots.filter((s) => this.walkable(s.x, s.y)); this.venues.set(id, { id, slots: ok, used: ok.map(() => 0) }); }
  private walkable(x: number, y: number) { return !this.g.map.solidAt(x, y); }
  private S(x: number, y: number, o: Partial<Slot> = {}): Slot { const c = C(x, y); return { x, y, px: c.x, py: c.y, ...o }; }
  /** n people standing in a loose circle around a point (pixel coords), all facing the middle. */
  private ring(cx: number, cy: number, n: number, r: number, o: Partial<Slot> = {}, a0 = 0): Slot[] {
    const out: Slot[] = [];
    for (let i = 0; i < n; i++) {
      const a = a0 + (i / n) * Math.PI * 2;
      const px = cx + Math.cos(a) * r, py = cy + Math.sin(a) * r * 0.8;
      out.push({ x: Math.floor(px / TILE), y: Math.floor((py - 4) / TILE), px, py, look: { x: cx, y: cy }, ...o });
    }
    return out;
  }

  private buildVenues() {
    const g = this.g, pr = g.period.id;
    const T = (x: number, y: number): Pt => ({ x: x * TILE, y: y * TILE });
    if (pr === 'yard') {
      const hour = Math.floor(this.slot(0) / 60);
      this.V('weights', [this.S(26, 48, { pose: 'lift', dir: DOWN }), this.S(30, 48, { pose: 'lift', dir: DOWN }), this.S(34, 47, { pose: 'lift', dir: DOWN }), this.S(27, 48, { pose: 'crossed', look: C(26, 48) })].map((s) => ({ ...s, ctx: 'weights', grp: 'weights' })));
      this.V('weightsChat', this.ring(T(29, 50).x + 4, T(29, 50).y + 14, 3, 20, { ctx: 'weights', grp: 'weights', pose: 'crossed' }, -0.6));
      this.V('hoops', [0, 1, 2, 3].map((i) => this.S(70 + (i % 3), 48 + i, { ctx: 'hoops', grp: 'hoops' })));
      const B = this.bleacherSlots();
      this.V('bleacherS', B.south.map((s) => ({ ...s, ctx: 'bleachers', grp: 'bleachS' })));
      this.V('bleacherN', B.north.map((s) => ({ ...s, ctx: 'bleachers', grp: 'bleachN' })));
      this.V('courtside', [64, 66, 69, 72].map((x, i) => this.S(x, 45, { dir: DOWN, pose: i % 2 ? 'crossed' : undefined, ctx: 'bleachers', grp: 'courtside' })));
      this.V('smoke', [this.S(59, 61, { pose: 'smoke', look: C(60, 61), ctx: 'smoke', grp: 'smoke' }), this.S(60, 61, { pose: 'smoke', look: C(59, 61), ctx: 'smoke', grp: 'smoke' }), this.S(82, 47, { pose: 'lean', dir: LEFT, ctx: 'smoke' })]
        .map((s, i) => (i < 2 ? { ...s, px: s.px + (i ? -7 : 7) } : s)));
      if ((g.day * 7 + hour) % 3 !== 0) this.V('dice', this.ring(T(45, 44).x + 16, T(45, 44).y + 4, 4, 19, { ctx: 'dice', grp: 'dice' }, -Math.PI / 2).map((s, i) => ({ ...s, pose: i === 0 ? 'dice' : i === 2 ? 'dice' : 'crossed' })));
      this.V('benchChat', this.ring(T(46, 52).x + 8, T(46, 52).y + 22, 4, 22, { ctx: 'yard', grp: 'bench' }, 0.4).map((s, i) => ({ ...s, pose: i === 1 ? 'crossed' : undefined })));
      this.V('garden', [this.S(27, 56, { pose: 'garden', dir: RIGHT }), this.S(30, 56, { pose: 'garden', dir: LEFT }), this.S(29, 57, { pose: 'garden', dir: RIGHT })].map((s) => ({ ...s, ctx: 'garden', grp: 'garden' })));
      this.V('gardenChat', this.ring(T(25, 53).x + 12, T(25, 53).y + 16, 3, 20, { ctx: 'garden', grp: 'garden' }, 0.3).map((s, i) => ({ ...s, pose: i === 0 ? 'crossed' : undefined })));
      this.V('jog', [0, 1, 2].map((i) => this.S(JOG[i][0], JOG[i][1], { si: i } as Partial<Slot>)));
      this.V('loose', this.ring(T(52, 47).x, T(52, 47).y + 20, 4, 22, { ctx: 'yard', grp: 'loose' }));
      const ct = g.uw.crew.turfCenter(); // your crew's spot, once you've claimed one
      if (ct) this.V('crewTurf', this.ring(ct.x, ct.y, 6, 24, { ctx: 'crew', grp: 'crew' }, 0.3).map((s, i) => ({ ...s, pose: i === 1 ? 'smoke' : i % 2 ? 'crossed' : undefined })));
    } else if (pr === 'free' || pr === 'work' || pr === 'shower' || pr === 'rollcall') {
      this.V('tv', [this.S(40, 15, { pose: 'crossed' }), this.S(40, 16), this.S(39, 17, { pose: 'crossed' })].map((s) => ({ ...s, look: { x: 42 * TILE + 16, y: 15 * TILE + 8 }, ctx: 'tv', grp: 'tv' })));
      this.V('cards', this.ring(21 * TILE + 16, 16 * TILE + 18, 4, 21, { pose: 'cards', ctx: 'cards', grp: 'cards' }, 0));
      this.V('blockEast', this.ring(33 * TILE + 16, 16 * TILE + 20, 4, 21, { ctx: 'block', grp: 'blockE' }, 0.5).map((s, i) => ({ ...s, pose: i === 2 ? 'crossed' : undefined })));
      this.V('blockWest', this.ring(16 * TILE + 16, 16 * TILE + 20, 3, 19, { ctx: 'block', grp: 'blockW' }, 0.2));
      // the south blocks' own corridors: TV at the outer end, a card game at the other, two knots of talk
      for (const b of Object.values(g.map.blocks)) {
        if (!b) continue;
        const k = b.id, sx = b.tvWest ? 1 : -1, tv = b.tv;
        this.V(`tv${k}`, [this.S(tv.x + 2 * sx, tv.y, { pose: 'crossed' }), this.S(tv.x + 2 * sx, tv.y + 1), this.S(tv.x + 3 * sx, tv.y + 2, { pose: 'crossed' })].map((s) => ({ ...s, look: { x: tv.x * TILE + 16, y: tv.y * TILE + 8 }, ctx: 'tv', grp: `tv${k}` })));
        this.V(`cards${k}`, this.ring(b.cards.x * TILE + 16, b.cards.y * TILE + 18, 4, 21, { pose: 'cards', ctx: 'cards', grp: `cards${k}` }, 0));
        this.V(`blockEast${k}`, this.ring(b.talkNear.x * TILE + 16, b.talkNear.y * TILE + 20, 4, 21, { ctx: 'block', grp: `blockE${k}` }, 0.5).map((s, i) => ({ ...s, pose: i === 2 ? 'crossed' : undefined })));
        this.V(`blockWest${k}`, this.ring(b.talkFar.x * TILE + 16, b.talkFar.y * TILE + 20, 3, 19, { ctx: 'block', grp: `blockW${k}` }, 0.2));
      }
      this.V('cardTable', [[45, 11, DOWN], [46, 11, DOWN], [47, 11, DOWN], [46, 13, UP], [45, 13, UP]].map(([x, y, d]) => this.S(x, y, { dir: d, pose: 'cards', ctx: 'cards', grp: 'cardTable' })));
      this.V('library', STATIONS.library.map(([x, y, pose, d]) => this.S(x, y, { pose, dir: d, ctx: 'library', grp: 'library' })));
      for (const job of ['laundry', 'kitchen', 'workshop'] as const) this.V(job, STATIONS[job].map(([x, y, pose, d]) => this.S(x, y, { pose, dir: d, ctx: job, grp: job })));
      this.V('mossDesk', [this.S(41, 37, { pose: 'read', dir: UP, ctx: 'library', grp: 'library' })]);
      // cells: two spots at the bars (inside) and one outside each door for a visitor
      for (const c of g.map.cells) {
        const top = c.top, iy = top ? c.y + 2 : c.y, oy = top ? c.y + 4 : c.y - 2, face = top ? DOWN : UP;
        this.V(`bars${c.id}`, [this.S(c.x + 2, iy, { dir: face, ctx: 'bars', grp: `bars${c.id}` }), this.S(c.x + 1, iy, { dir: face, ctx: 'bars', grp: `bars${c.id}` }), this.S(c.x + 2, oy, { dir: -face, ctx: 'bars', grp: `bars${c.id}` })]
          .map((s, i) => ({ ...s, py: s.py + (i === 2 ? (top ? -6 : 8) : top ? 6 : -10) })));
        this.V(`cell${c.id}`, [this.S(c.x + 1, c.y + 1, { pose: 'read', dir: top ? DOWN : UP }), this.S(c.x + 2, c.y + 1, { pose: 'read', dir: RIGHT })]);
      }
    }
  }

  private bleacherSlots() {
    if (this.bleachers) return this.bleachers;
    const ds = this.g.map.decos.filter((d) => d.kind === 'bleacher');
    const pickSeats = (d: Deco | undefined, want: number[]) => {
      if (!d) return [] as Slot[];
      const seats = bleacherSeats(d);
      return want.map((i) => seats[i]).filter(Boolean).map((s) => ({ x: Math.floor(s.x / TILE), y: Math.floor(s.y / TILE), px: s.x, py: s.y, dir: s.dir, pose: 'benchsit', free: true }));
    };
    const south = ds.find((d) => d.rot), north = ds.find((d) => !d.rot);
    // a few seats per stand, bunched toward the middle like people actually sit
    this.bleachers = { south: pickSeats(south, [3, 4, 12, 14, 5, 13, 2]), north: pickSeats(north, [24, 25, 13, 27, 15, 3]) };
    return this.bleachers;
  }

  /** Where this inmate would like to be this hour, most wanted first. */
  private prefs(p: Person): string[] {
    const list = this.prefsBase(p);
    const b = this.g.pop?.blockOf(p);
    if (!b || b === 'A') return list;
    // south-block men keep to their own block in the evening (the main building's rooms are fine by day)
    const late = this.g.period.id === 'free' && this.g.time % 1440 >= 1200;
    const mine: Record<string, string> = { tv: `tv${b}`, cards: `cards${b}`, blockEast: `blockEast${b}`, blockWest: `blockWest${b}`, cardTable: `cards${b}`, library: late ? `blockWest${b}` : 'library' };
    return list.map((v) => mine[v] || v);
  }
  private prefsBase(p: Person): string[] {
    const g = this.g, pr = g.period.id, f = g.uw.fidOf(p), k = p.key;
    const rot = <T>(a: T[]) => { const n = (p.id + Math.floor(this.slot(0) / 40) + g.day) % a.length; return a.slice(n).concat(a.slice(0, n)); };
    if (pr === 'rollcall') return [`bars${p.cell}`];
    if (pr === 'shower') return p.id % 2 ? [] : [`cell${p.cell}`];
    if (pr === 'yard') {
      if (k === 'moss') return ['mossDesk'];
      if (k === 'wrench') return ['workshop'];
      if (k === 'viktor' || k === 'clerk') return ['weightsChat', 'weights'];
      if (k === 'brick') return ['weights', 'weightsChat'];
      if (k === 'gaff') return ['hoops', 'courtside'];
      if (k === 'sol') return ['garden', 'gardenChat'];
      if (g.uw.crew.isMember(p) && this.venues.has('crewTurf')) return ['crewTurf', 'crewTurf', 'loose'];
      if (f === 'table') return rot(['weights', 'weightsChat', 'dice']).concat(['weights', 'weightsChat', 'benchChat', 'loose']);
      if (f === 'pier') return rot(['hoops', 'hoops', 'bleacherS', 'hoops', 'dice']).concat(['hoops', 'bleacherS', 'courtside', 'loose']);
      if (f === 'count') return rot(['garden', 'benchChat', 'garden', 'gardenChat']).concat(['benchChat', 'loose']);
      return rot(['benchChat', 'jog', 'dice', 'bleacherN', 'benchChat', 'smoke']).concat(['benchChat', 'bleacherS', 'courtside', 'loose']);
    }
    if (k === 'moss' && !(pr === 'free' && g.time % 1440 >= 1245)) return ['mossDesk', 'library'];
    if (k === 'wrench' && !(pr === 'free' && g.time % 1440 >= 1245)) return ['workshop'];
    if (pr === 'work' && p.job && this.venues.has(p.job)) return [p.job, 'library'];
    if (pr === 'work' && p.job === 'library') return ['library'];
    const own = `bars${p.cell}`, read = `cell${p.cell}`;
    if (pr === 'free' && g.time % 1440 >= 1245) return rot([read, own, 'cards', 'tv', 'bars*', read]).concat([own, read, 'cards', 'tv', 'blockEast', 'blockWest']);
    if (f === 'table') return ['cardTable', 'cards', 'tv'];
    if (f === 'pier') return rot(['blockEast', 'blockEast', 'cards', own]).concat(['cards', 'tv']);
    if (f === 'count') return rot(['library', 'library', read]).concat(['tv']);
    return rot(['cards', 'bars*', 'cards', 'tv', own, read]).concat(['cards', 'tv', 'blockWest', 'library']);
  }

  private assign(p: Person) {
    if (this.g.period.id === 'meal') return;
    for (const vid of this.prefs(p)) {
      if (vid === 'bars*') { // visit someone standing at their bars
        for (const c of this.g.map.cells) {
          const v = this.venues.get(`bars${c.id}`);
          if (!v || c.id === p.cell || c.block !== this.g.map.cells[(p.cell || 1) - 1]?.block || v.slots.length < 3 || !v.used[0] || v.used[2]) continue;
          return this.take(p, v, 2);
        }
        continue;
      }
      const v = this.venues.get(vid);
      if (!v) continue;
      if (vid === 'jog') { const i = v.used.indexOf(0); if (i >= 0) { this.take(p, v, i); const a = this.acts.get(p.id)!; a.kind = 'jog'; a.fast = true; a.si = i; } if (i >= 0) return; continue; }
      if (vid === 'hoops') { const i = v.used.indexOf(0); if (i >= 0) { this.take(p, v, i); const a = this.acts.get(p.id)!; a.kind = 'hoops'; a.fast = true; return; } continue; }
      if (vid.startsWith('bars') && vid !== `bars${p.cell}`) continue;
      const i = vid.startsWith('bars') ? v.used.findIndex((u, j) => !u && j < 2) : v.used.indexOf(0);
      if (i >= 0) return this.take(p, v, i);
    }
  }
  private take(p: Person, v: Venue, i: number) {
    v.used[i] = p.id;
    const s = v.slots[i];
    this.acts.set(p.id, { ...s, kind: v.id, venue: v.id, tag: 'amb' });
  }
  private release(p: Person, a: Act) {
    if (a.free) { const c = C(a.x, a.y); p.x = c.x; p.y = c.y; }
    p.act = undefined;
  }
  private setAct(p: Person, a: Act | null) {
    const old = this.acts.get(p.id);
    if (old && old.free && (!a || a.x !== old.x || a.y !== old.y || !a.free)) this.release(p, old);
    if (a) this.acts.set(p.id, a); else this.acts.delete(p.id);
  }

  // ───────────────────────── state queries ─────────────────────────
  private inBrawl(p: Person) { const b = this.g.uw.brawl; return !!(b && !b.over && b.fighters.includes(p)); }
  private busy(p: Person) {
    const g = this.g, uw = g.uw;
    if (!uw) return true;
    return p.hidden || p.hostile || p.ko > 0 || p.sleeping || uw.solitary.has(p.id) || uw.approach?.pid === p.id || uw.drop?.runner === p || uw.held(p)
      || !!(uw.brawl && !uw.brawl.over && uw.brawl.foe.has(p.id)) || g.scene.owns(p) || p.talkCd > 0
      || !!g.hoops?.owns(p) || !!g.peck?.leash(p); // the player's court game / a wolf or punk on a leash (hoops.ts, pecking.ts)
  }
  private speed(p: Person, fast: boolean) {
    if (this.inBrawl(p)) return;
    const b = this.base.get(p.id); if (b === undefined) return;
    p.speed = fast ? b * 1.45 : b;
  }
  private arrived(p: Person, a: { x: number; y: number }) { return !p.moving && Math.floor(p.x / TILE) === a.x && Math.floor(p.y / TILE) === a.y; }

  /** Once at the spot: slide to the exact position, face the right way, strike the pose. */
  private settle(p: Person, a: Act, dt: number) {
    if (!this.arrived(p, a)) { p.act = undefined; return; }
    const dx = a.px - p.x, dy = a.py - p.y, d = Math.hypot(dx, dy);
    if (d > 0.8) {
      const step = Math.min(d, 46 * dt);
      if (a.free) { p.x += (dx / d) * step; p.y += (dy / d) * step; }
      else { const ox = p.x, oy = p.y; this.g.moveBy(p, (dx / d) * step, (dy / d) * step); if (Math.abs(p.x - ox) + Math.abs(p.y - oy) < 0.01) { a.px = p.x; a.py = p.y; } }
      if (d > 3) { p.dir = Math.atan2(dy, dx); p.act = undefined; return; }
    }
    const gr = a.grp ? this.groups.get(a.grp) : null;
    const speaking = gr && gr.last && gr.last !== p && gr.last.barkT > 0 && !a.pose ? gr.last : null;
    if (speaking) p.dir = Math.atan2(speaking.y - p.y, speaking.x - p.x);
    else if (a.look) p.dir = Math.atan2(a.look.y - p.y, a.look.x - p.x);
    else if (a.dir !== undefined) p.dir = a.dir;
    p.act = a.pose || undefined;
  }

  /** Safety net: anyone still outside their cell at lock-up gets buzzed in (or, off-screen, is simply there). */
  private lateForLockup() {
    const g = this.g, pl = g.player;
    for (const p of g.people) {
      if (p.kind !== 'inmate' || p.hidden || !p.cell || this.busy(p) || g.inOwnCell(p)) continue;
      const c = g.map.cells[p.cell - 1];
      const seen = Math.abs(p.x - pl.x) < 900 && Math.abs(p.y - pl.y) < 560;
      if (!seen) { p.x = (c.x + 1 + (p.id % 2)) * TILE + 16; p.y = (c.y + 1) * TILE + 16; p.path = []; continue; }
      for (const d of g.pop ? g.pop.homeDoors(p) : [c.door, g.map.doors.find((d) => d.tag === 'blockgate')]) {
        if (!d || !d.locked || (d.forcedOpen ?? 0) > 0) continue;
        const near = Math.abs(p.x - (d.x * TILE + 16)) < 40 && Math.abs(p.y - (d.y * TILE + 16)) < 48;
        const playerNear = Math.abs(pl.x - (d.x * TILE + 16)) < 72 && Math.abs(pl.y - (d.y * TILE + 16)) < 72;
        if (near && !playerNear) { d.forcedOpen = 0.9; p.repath = 0; p.path = []; }
      }
    }
  }

  // ───────────────────────── yard specials ─────────────────────────
  private jogTick(p: Person, a: Act) {
    // laps: when a corner is reached, head for the next one
    if (Math.floor(p.x / TILE) === a.x && Math.floor(p.y / TILE) === a.y) {
      a.si = ((a.si ?? 0) + 1) % JOG.length;
      const [x, y] = JOG[a.si];
      const c = C(x, y);
      a.x = x; a.y = y; a.px = c.x; a.py = c.y;
    }
    p.act = undefined;
  }

  private courtTick(dt: number) {
    const ids = this.venues.get('hoops')?.used.filter(Boolean) as number[] | undefined;
    if (!ids || !ids.length) return;
    const g = this.g, players = ids.map((id) => g.people.find((q) => q.id === id)!).filter((p) => p && !this.busy(p));
    if (!players.length) return;
    const c = this.court;
    c.t -= dt; c.move -= dt;
    if (c.t <= 0) {
      // ball goes to someone else; they square up and shoot (the "hoops" pose has the ball)
      c.t = g.rng.range(2.6, 3.9);
      const cur = players.findIndex((p) => p.id === c.shooter);
      const nx = players[(cur + 1 + g.rng.int(0, Math.max(0, players.length - 2))) % players.length];
      c.shooter = nx.id;
      const a = this.acts.get(nx.id);
      if (a) {
        const [x, y] = g.pick([[72, 49], [72, 51], [71, 50], [73, 48], [73, 52], [70, 49], [70, 51]]);
        Object.assign(a, this.S(x, y), { pose: 'hoops', look: HOOP, dir: undefined });
      }
      if (g.rng.chance(0.55) && nx.barkT <= 0 && this.near(nx)) { nx.bark = g.pick(TALK.hoops)[0]; nx.barkT = 1.8; }
    }
    if (c.move <= 0) {
      // everyone else cuts to a new spot on the half court and watches the ball
      c.move = g.rng.range(1.2, 2.2);
      const sh = players.find((p) => p.id === c.shooter);
      for (const p of players) {
        if (p.id === c.shooter) continue;
        const a = this.acts.get(p.id); if (!a) continue;
        if (g.rng.chance(0.6)) {
          let x = g.rng.int(67, 74), y = g.rng.int(47, 53);
          if (x === 75 || !this.walkable(x, y)) { x = 70; y = 50; }
          Object.assign(a, this.S(x, y));
        }
        a.pose = undefined; a.look = sh ? { x: sh.x, y: sh.y } : HOOP;
      }
    }
  }

  // ───────────────────────── meals ─────────────────────────
  private seats() {
    if (this.seatsCache) return this.seatsCache;
    const S = this.g.map.spots.canteenSeat || [];
    this.seatsCache = S.map((s, i) => ({ x: s.x, y: s.y, table: Math.floor(i / 6), dir: i % 2 === 0 ? DOWN : UP }));
    return this.seatsCache;
  }
  private mealTick() {
    const g = this.g, t = g.time % 1440, from = g.period.from, end = g.period.to, day0 = g.time - t;
    const queue: Person[] = [];
    let crew = 0;
    for (const p of g.people) {
      if (p.kind !== 'inmate' || p.hidden || this.busy(p)) continue;
      let d = this.diners.get(p.id);
      if (!d) {
        const serve = p.job === 'kitchen' && crew < SERVERS.length && t - from < 25;
        d = { st: serve ? 'serve' : 'queue', t: 0, join: g.time + (serve ? 0 : 999) };
        this.diners.set(p.id, d);
      }
      if (d.st === 'serve') crew++;
      if (d.st === 'queue') queue.push(p);
    }
    // queue order: who walked in first (join time is set when they enter the canteen)
    for (const p of queue) { const d = this.diners.get(p.id)!; if (d.join > g.time + 500 && this.g.roomOf(p)?.id === 'canteen') d.join = g.time; }
    queue.sort((a, b) => this.diners.get(a.id)!.join - this.diners.get(b.id)!.join);
    const inLine = queue.filter((p) => this.diners.get(p.id)!.join < g.time + 500);
    const used = new Set<number>(); for (const d of this.diners.values()) if (d.seat !== undefined && (d.st === 'seat' || d.st === 'eat')) used.add(d.seat);
    let crewI = 0;
    for (const p of g.people) {
      const d = this.diners.get(p.id);
      if (!d || p.kind !== 'inmate' || p.hidden || this.busy(p)) continue;
      switch (d.st) {
        case 'serve': {
          const [x, y] = SERVERS[crewI++ % SERVERS.length];
          this.setAct(p, { ...this.S(x, y, { pose: 'stir', dir: LEFT, ctx: 'serve', grp: 'serve' }), kind: 'serve', tag: 'amb' });
          if (t - from > 30) { d.st = 'queue'; d.join = g.time + 999; }
          break;
        }
        case 'queue': {
          const i = inLine.indexOf(p);
          const qi = i < 0 ? Math.min(inLine.length, QUEUE.length - 1) : Math.min(i, QUEUE.length - 1);
          const [x, y] = QUEUE[qi];
          const head = i === 0;
          this.setAct(p, { ...this.S(x, y, { dir: head ? RIGHT : qi < 9 ? UP : RIGHT, pose: head ? 'tray' : undefined, ctx: 'queue', grp: i >= 0 && i < 6 ? 'queue' : undefined }), kind: 'queue', tag: head ? 'servingLine' : 'amb' });
          if (head && this.arrived(p, { x, y }) && g.time >= this.serveAt) {
            if (!d.t) d.t = g.time + 0.45; // a beat at the counter while the tray is filled
            else if (g.time >= d.t) {
              this.serveAt = g.time + 0.15;
              d.seat = this.pickSeat(p, used); if (d.seat !== undefined) used.add(d.seat);
              d.st = d.seat === undefined ? 'loiter' : 'seat'; d.t = 0;
            }
          }
          break;
        }
        case 'seat': case 'eat': {
          const s = this.seats()[d.seat!];
          this.setAct(p, { ...this.S(s.x, s.y, { dir: s.dir, pose: 'sit', ctx: 'meal', grp: `table${s.table}` }), kind: 'seat', tag: 'canteenSeat' });
          if (d.st === 'seat' && this.arrived(p, s)) { d.st = 'eat'; d.t = Math.min(g.time + g.rng.range(15, 24), day0 + end - 9); }
          if (d.st === 'eat' && g.time >= d.t && t < end - 2) { d.st = 'bus'; d.t = 0; used.delete(d.seat!); }
          break;
        }
        case 'bus': {
          const [x, y, dir] = BUS[p.id % BUS.length];
          this.setAct(p, { ...this.S(x, y, { dir, pose: 'search' }), kind: 'bus', tag: 'amb' });
          if (this.arrived(p, { x, y })) { if (!d.t) d.t = g.time + 1.2; else if (g.time >= d.t) d.st = 'loiter'; }
          break;
        }
        case 'loiter': {
          const [x, y] = LOITER[p.id % LOITER.length];
          const west = x < 52;
          this.setAct(p, { ...this.S(x, y, { look: west ? C(48, 19.6) : C(54.5, 19.6), ctx: 'loiter', grp: west ? 'loiterW' : 'loiterE', pose: p.id % 3 === 0 ? 'crossed' : undefined }), kind: 'loiter', tag: 'amb' });
          break;
        }
      }
    }
  }
  /** Gang members sit with their crew; everyone else packs in next to company, away from rivals. */
  private pickSeat(p: Person, used: Set<number>): number | undefined {
    const g = this.g, f = g.uw.fidOf(p), seats = this.seats();
    const count = new Array(9).fill(0), fids: (FID | null)[][] = [...Array(9)].map(() => []);
    for (const [id, d] of this.diners) if (d.seat !== undefined && used.has(d.seat)) { const tb = seats[d.seat].table; count[tb]++; const q = g.people.find((x) => x.id === id); fids[tb].push(q ? g.uw.fidOf(q) : null); }
    let best = -1, bestS = -1e9;
    for (let tb = 0; tb < 9; tb++) {
      if (count[tb] >= 6) continue;
      let s = count[tb] * 2 + g.rng.range(0, 1.5);
      const owner = (Object.keys(GANG_TABLE) as FID[]).find((k) => GANG_TABLE[k] === tb);
      if (f && owner === f) s += 12; else if (owner) s -= f ? 9 : 4;
      if (f && fids[tb].some((x) => x && x !== f && FACTIONS[f].rivals.includes(x))) s -= 10;
      if (s > bestS) { bestS = s; best = tb; }
    }
    if (best < 0) return undefined;
    // fill a table from the middle out, alternating sides, so diners face each other
    for (const k of [2, 3, 0, 5, 1, 4]) { const i = best * 6 + k; if (!used.has(i)) return i; }
    return undefined;
  }

  // ───────────────────────── conversations ─────────────────────────
  private near(p: Person) { const pl = this.g.player; return Math.abs(p.x - pl.x) < 760 && Math.abs(p.y - pl.y) < 460; }
  private rebuildGroups() {
    const g = this.g, live = new Map<string, Person[]>();
    for (const p of g.people) {
      const a = this.acts.get(p.id);
      if (!a || !a.grp || this.busy(p) || !this.arrived(p, a)) continue;
      (live.get(a.grp) || live.set(a.grp, []).get(a.grp)!).push(p);
    }
    for (const [k, gr] of this.groups) if (!live.has(k) && !k.startsWith('#')) { gr.members = []; }
    for (const [k, ms] of live) {
      let gr = this.groups.get(k);
      const ctx = this.acts.get(ms[0].id)!.ctx || 'yard';
      if (!gr) { gr = { key: k, ctx, members: [], next: g.rng.range(0.5, 4), script: null, si: 0, last: null }; this.groups.set(k, gr); }
      gr.members = ms; gr.ctx = ctx;
    }
  }
  private talkTick(gr: Group, dt: number) {
    const g = this.g;
    const solo = gr.ctx === 'queue' || gr.ctx === 'serve' || gr.ctx === 'hoops';
    if (gr.members.length < (solo ? 1 : 2) || gr.ctx === 'hoops' || !this.near(gr.members[0])) { gr.script = null; return; }
    gr.next -= dt;
    if (gr.next > 0) return;
    if (!gr.script || gr.si >= gr.script.length) {
      let bank = TALK[gr.ctx] || TALK.yard;
      const fs = gr.members.map((m) => g.uw.fidOf(m));
      if (fs[0] && fs.every((f) => f === fs[0]) && g.rng.chance(0.4) && (gr.ctx === 'yard' || gr.ctx === 'meal' || gr.ctx === 'weights' || gr.ctx === 'block' || gr.ctx === 'garden' || gr.ctx === 'cards')) bank = TALK[fs[0]!];
      const pool = bank.filter((x) => !this.recent.includes(x[0]));
      gr.script = g.pick(pool.length ? pool : bank); gr.si = 0;
      if (solo || gr.members.length < 2) gr.script = [gr.script[0]];
      this.recent.push(gr.script[0]); if (this.recent.length > 14) this.recent.shift();
    }
    const cands = gr.members.filter((m) => m !== gr.last && m.barkT <= 0);
    if (!cands.length) { gr.next = 0.6; return; }
    const sp = g.pick(cands), line = gr.script[gr.si++];
    sp.bark = line; sp.barkT = clamp(1.5 + line.length * 0.05, 2.1, 3.4);
    gr.last = sp;
    gr.next = gr.si < gr.script.length ? sp.barkT + g.rng.range(0.15, 0.6) : sp.barkT + g.rng.range(solo ? 5 : 3.5, solo ? 11 : 8);
  }

  // ───────────────────────── guards ─────────────────────────
  private guardPose(gd: Person) {
    const s = this.gmodes.get(gd.id);
    if (s?.mode && gd.gstate !== 'patrol') this.endMode(gd, s);
    if (!s?.mode) gd.act = undefined;
  }
  private endMode(gd: Person, s: GuardMode) {
    if (s.mode === 'chat' && s.partner) this.groups.delete(`#g${Math.min(gd.id, s.partner.id)}`);
    if (s.mode === 'chat' && s.partner) { const o = this.gmodes.get(s.partner.id); if (o && o.mode === 'chat') { o.mode = ''; o.cd = this.g.rng.range(15, 30); s.partner.act = undefined; } }
    s.mode = ''; s.partner = undefined; gd.act = undefined;
    s.cd = this.g.rng.range(6, 16);
  }
  private startMode(gd: Person, s: GuardMode): boolean {
    const g = this.g, m = g.map, tx = Math.floor(gd.x / TILE), ty = Math.floor(gd.y / TILE), room = g.roomOf(gd)?.id;
    const night = g.isLockdown();
    // night round: stop at a cell, put the torch through the bars, have a word
    if (night && room?.startsWith('cellblock') && g.rng.chance(0.4)) {
      const c = m.cells.find((c) => Math.abs(c.door.x - tx) <= 1 && Math.abs(c.door.y - ty) <= 3);
      if (c) { const sy = c.top ? c.door.y + 1 : c.door.y - 1; return this.begin(gd, s, 'bars', 2.4, c.door.x, sy, Math.atan2((c.door.y - sy), 0)); }
    }
    // try a locked staff door on the way past
    if (g.rng.chance(0.25)) {
      const d = m.doors.find((d) => d.locked && d.lock !== 'cell' && d.lock !== 'yard' && Math.abs(d.x - tx) + Math.abs(d.y - ty) <= 2);
      if (d) {
        const opts = d.horizontal ? [[d.x, d.y + 1], [d.x, d.y - 1]] : [[d.x + 1, d.y], [d.x - 1, d.y]];
        const st = opts.filter(([x, y]) => this.walkable(x, y)).sort((a, b) => Math.hypot(a[0] - tx, a[1] - ty) - Math.hypot(b[0] - tx, b[1] - ty))[0];
        if (st) return this.begin(gd, s, 'door', 1.6, st[0], st[1], Math.atan2(d.y - st[1], d.x - st[0]));
      }
    }
    // two officers crossing paths stop for a word
    if (!night && g.rng.chance(0.3)) {
      const o = g.people.find((q) => q !== gd && q.kind === 'guard' && !q.hidden && q.gstate === 'patrol' && dist(q.x, q.y, gd.x, gd.y) < 80 && !(this.gmodes.get(q.id)?.mode) && (this.gmodes.get(q.id)?.cd ?? 0) <= 1);
      if (o) {
        const so = this.gmodes.get(o.id) || { mode: '' as const, t: 0, cd: 0, last: g.time };
        this.gmodes.set(o.id, so);
        const t = g.rng.range(6, 9);
        this.begin(gd, s, 'chat', t, tx, ty, 0); s.partner = o;
        this.begin(o, so, 'chat', t, Math.floor(o.x / TILE), Math.floor(o.y / TILE), 0); so.partner = gd;
        const k = `#g${Math.min(gd.id, o.id)}`;
        this.groups.set(k, { key: k, ctx: 'guard', members: [gd, o], next: 0.4, script: null, si: 0, last: null });
        return true;
      }
    }
    // coffee break in the guard room: never the captain, at most two at once, daytime only
    const pr = g.period.id;
    if (!gd.key && (pr === 'work' || pr === 'free' || pr === 'meal') && g.rng.chance(0.02)) {
      const on = [...this.gmodes.values()].filter((x) => x.mode === 'break');
      if (on.length < 2) {
        const spot = on.some((x) => x.spot === 0) ? 1 : 0;
        const [bx, by, bf] = spot === 0 ? [73, 18, DOWN] : [70, 16, RIGHT];
        s.ox = tx; s.oy = ty; // walk back here afterwards, then pick the round up again
        const ok = this.begin(gd, s, 'break', 999, bx, by, bf); s.spot = spot; s.until = g.time + g.rng.range(20, 35);
        return ok;
      }
    }
    if (g.rng.chance(0.1)) return this.begin(gd, s, 'pause', g.rng.range(2, 3.5), tx, ty, gd.dir);
    return false;
  }
  private begin(gd: Person, s: GuardMode, mode: GuardMode['mode'], t: number, x: number, y: number, face: number) {
    s.mode = mode; s.t = t; s.tx = x; s.ty = y; s.face = face; s.base = gd.dir;
    if (mode === 'bars' && gd.barkT <= 0 && this.g.rng.chance(0.45)) { gd.bark = this.g.pick(NIGHT_BARS); gd.barkT = 2.4; }
    return true;
  }
  private runMode(gd: Person, s: GuardMode, dt: number): boolean {
    const g = this.g;
    const there = s.tx === undefined || g['walkTo'](gd, s.tx, s.ty!, dt);
    if (!there) { gd.act = undefined; if (s.mode !== 'break' && s.mode !== 'return' && gd.stuck > 1) this.endMode(gd, s); return true; }
    gd.moving = false;
    switch (s.mode) {
      case 'return': this.endMode(gd, s); s.cd = g.rng.range(60, 120); return true;
      case 'pause': gd.dir = s.base! + Math.sin((s.t * 1.3)) * 0.9; gd.act = undefined; break;
      case 'door': case 'bars':
        gd.dir = s.face!; gd.act = s.mode === 'bars' ? 'rattle' : 'search';
        if (s.mode === 'door' && s.t < 0.3 && gd.barkT <= 0 && g.rng.chance(0.05)) { gd.bark = g.pick(DOOR_LINES); gd.barkT = 1.5; }
        break;
      case 'chat': if (s.partner) gd.dir = Math.atan2(s.partner.y - gd.y, s.partner.x - gd.x); gd.act = undefined; break;
      case 'break': {
        gd.dir = s.face!; gd.act = 'benchsit';
        const c = C(s.tx!, s.ty!); const dy = c.y - gd.y, dx = c.x - gd.x;
        if (Math.abs(dx) + Math.abs(dy) > 1) g.moveBy(gd, clamp(dx, -1, 1), clamp(dy, -1, 1));
        if (g.time >= (s.until ?? 0) || g.isLockdown()) { gd.act = undefined; this.begin(gd, s, 'return', 999, s.ox ?? s.tx!, s.oy ?? s.ty!, gd.dir); }
        return true;
      }
    }
    s.t -= dt;
    if (s.t <= 0) this.endMode(gd, s);
    return true;
  }
}
