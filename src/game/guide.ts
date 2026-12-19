// Greywater — light, diegetic onboarding: where to go next (objective pointer), first-time tips,
// and the small daily nudges (roll call, work shift) that keep a new player on the good-behaviour track.
// Game owns one `Guide`; it is called from three one-line hooks (constructor, onMinute, update).
import type { Game } from './game';
import type { Person } from './person';
import { TILE } from '../world/map';
import { ITEMS } from '../data/items';
import { dist } from '../core/util';

export interface GuideTarget {
  /** world-space point (px) */
  x: number; y: number;
  /** short label shown by the marker */
  label: string;
  /** a person to follow (marker rides above their head) */
  who?: Person;
  /** 'story' = chapter objective, 'routine' = schedule duty (roll call, work) */
  kind: 'story' | 'routine';
  /** HUD hint: where / when */
  hint?: string;
  /** time-gated (e.g. "yard opens at 13:00") — today's duties come first */
  wait?: boolean;
}

const T = (x: number, y: number) => ({ x: x * TILE + 16, y: y * TILE + 16 });

export class Guide {
  target: GuideTarget | null = null;
  private recalc = 0;
  private lastRoom = '';
  constructor(public g: Game) {}

  get seen(): Record<string, boolean> { return (this.g.flags.tips ||= {}); }

  /** show a tip once per save */
  tip(id: string, text: string) {
    if (this.seen[id] || this.g.scene.active) return false;
    this.seen[id] = true;
    this.g.notify(`Tip: ${text}`, 'info');
    return true;
  }

  private person(key: string, label: string, hint?: string): GuideTarget | null {
    const p = this.g.npc(key);
    if (!p || p.hidden || p.x < 0) return null;
    return { x: p.x, y: p.y, who: p, label, kind: 'story', hint: hint || this.where(p) };
  }
  private spot(x: number, y: number, label: string, hint?: string, kind: GuideTarget['kind'] = 'story'): GuideTarget {
    const p = T(x, y);
    return { ...p, label, kind, hint: hint || this.whereXY(p.x, p.y) };
  }
  where(p: Person) { const r = this.g.roomOf(p); return r ? (r.id.startsWith('cell') ? r.name : r.name) : ''; }
  whereXY(x: number, y: number) { const r = this.g.map.roomIdAt(x, y); return r ? r.name : ''; }

  /** The current objective's location. Schedule duties (roll call) take precedence while they matter. */
  compute(): GuideTarget | null {
    const g = this.g, f = g.flags, pr = g.period.id, t = g.time % 1440;
    if (g.ended || f.escaping) return null;
    const cell = g.map.cells[(g.player.cell || 3) - 1];
    const inCell = g.inOwnCell(g.player);
    // ── routine: roll call / lights out ──
    const beforeCount = t < 395 || (t >= 720 && t < 1310);
    if (pr === 'rollcall' && !inCell && beforeCount) return this.spot(cell.x + 2, cell.y + 1, `Roll call — back to Cell ${cell.id}`, `Count at ${t < 720 ? '06:35' : '21:50'}`, 'routine');
    if (pr === 'lockdown' && !inCell && t >= 1320 && t < 1340 && !f.night_plan) return this.spot(cell.x + 2, cell.y + 1, `Lights out — Cell ${cell.id}`, 'Out after lights-out is an infraction', 'routine');
    // ── chapter objectives, then today's shift, then whatever the story is waiting on ──
    const u = g.uw.guideTarget(); // crew initiations: time windows first, otherwise after the story
    if (u?.urgent) return u;
    const s = this.story();
    if (s && !s.wait) return s;
    if (pr === 'work' && g.player.job && !g.dayLog.worked && (g.flags[`shifts_${g.day}`] || 0) < 1) return this.jobSpot();
    return s || u;
  }

  jobSpot(): GuideTarget | null {
    const j = this.g.player.job;
    // a tile right in front of a work station
    const at: Record<string, [number, number, string]> = { laundry: [14, 28, 'Laundry'], kitchen: [62, 12, 'Kitchen'], workshop: [25, 30, 'Workshop'], library: [40, 37, 'Library desk'] };
    const a = j && at[j];
    if (!a) return null;
    return this.spot(a[0], a[1], `Work shift — ${a[2]}`, 'E at a work station · 08:00–12:00', 'routine');
  }

  private story(): GuideTarget | null {
    const g = this.g, f = g.flags, pr = g.period.id;
    const meal = pr === 'meal';
    switch (f.ch) {
      case 1: {
        if (!f.met_jonah) return this.person('jonah', 'Talk to Jonah', 'Your cell');
        if (!f.ate && meal) return this.spot(57, 15, 'Get food at the counter', 'Canteen · serving now');
        if (!g.player.job) return this.person('pell', 'Ask Officer Pell for a job');
        if (!f.met_moss) return this.person('moss', 'Find Moss');
        if (!f.met_viktor && pr === 'yard') return this.person('viktor', 'Meet Viktor', 'Exercise Yard · weights');
        if (!f.ate) return { ...this.spot(57, 15, 'Canteen — next meal', 'Meals 07:00 · 12:00 · 18:00'), wait: true };
        if (!f.met_viktor) return { ...this.spot(55, 41, 'Yard opens 13:00', 'Viktor holds court by the weights'), wait: true };
        return null;
      }
      case 2: {
        if (f.viktor_deal === 'accepted') {
          if (g.has('package')) return this.person('viktor', 'Deliver the package to Viktor', 'He keeps to the weights in yard time');
          if (!f.package_taken) return this.spot(17, 35, 'Viktor\'s package — laundry cart', 'Laundry');
        }
        if (f.viktor_deal === 'refused' && !f.brick_settled) return this.person('brick', 'Settle it with Brick');
        if (!f.moss_ferry) {
          if (g.relOf('moss') < 10 && !g.has('book')) return this.spot(36, 29, 'Take a book for Moss', 'Library bookshelf');
          return this.person('moss', 'Ask Moss about Greywater');
        }
        if (g.day >= 3 && !f.asked_jonah) return this.person('jonah', 'Check on Jonah');
        if (g.day < 3) return null;
        return null;
      }
      case 3: {
        if (!f.got_list) return this.person('okafor', 'Ask Nurse Okafor about transfers', 'Infirmary');
        if (!f.warned_jonah) return this.person('jonah', 'Warn Jonah');
        if (!f.jonah_taken) {
          const c = g.map.cells[(g.player.cell || 3) - 1];
          return this.spot(c.x, c.y + 1, 'Sleep — and be ready tonight', 'Your bunk');
        }
        return null;
      }
      case 4: {
        if (!f.moss_after) return this.person('moss', 'Talk to Moss');
        if (!g.has('photo') && !f.ledger) return this.spot(42, 29, 'Search the old archive', 'Library, by the wall');
        if (!f.ledger) {
          const r = g.roomOf(g.player)?.id;
          if (r === 'warden') return this.spot(81, 11, 'Open the wall safe', 'Warden\'s Office');
          if (r === 'guardroom') return this.spot(74, 17, 'Warden\'s door', 'Locked: key copy, or a pick at INT 50 — empty after lights-out');
          return this.spot(71, 23, 'Guard Room door', 'Staff only — tailgate a guard (risky), pick it (INT 40), or use a key');
        }
        return null;
      }
      case 5: {
        if (!f.letter_given) {
          if (g.has('ledger')) return this.person('pell', g.relOf('pell') >= 25 ? 'Give the ledger to Pell' : `Earn Pell's trust (${Math.round(g.relOf('pell'))}/25) — or escape`, 'Talk to her every day; coffee helps');
          return null;
        }
        return null;
      }
    }
    return null;
  }

  // ───────── hooks ─────────
  update(dt: number) {
    this.recalc -= dt;
    if (this.recalc <= 0) { this.recalc = 0.25; this.target = this.compute(); }
    else if (this.target?.who) { this.target.x = this.target.who.x; this.target.y = this.target.who.y; }
    // first time in a restricted room
    const r = this.g.roomOf(this.g.player);
    const rid = r?.id || '';
    if (rid === 'warden' && this.g.flags.ch >= 4) this.g.flags.entered_office = true; // however you got in
    if (rid !== this.lastRoom) {
      this.lastRoom = rid;
      if (r?.restricted && !this.g.disguised) this.tip('restricted', `${r.name} is restricted. Any guard who spots you here will come for you — watch the "?" meter over their heads, and get out before it turns red.`);
      if (rid === 'yard') this.tip('yard', 'The Yard: weights train Strength, running laps on the dirt track (hold Shift) trains Fitness.');
      if (rid === 'library') this.tip('library', 'Books from the shelves raise Intellect when read (press the book\'s number key). Moss counts them — bring them back.');
      if (rid === 'workshop') this.tip('workshop', 'Workbenches craft the serious stuff. Press I for your inventory and the recipe list.');
    }
  }

  onMinute(t: number) {
    const g = this.g, n = g.needs, p = g.player;
    if (g.scene.active || p.sleeping) return;
    const inCell = g.inOwnCell(p);
    // roll call reminder: ten minutes before the count, if you're not home
    if ((t === 380 || t === 1295) && !inCell && !g.flags.escaping) g.notify(`Count in ${t === 380 ? 15 : 15} minutes. Get back to Cell ${p.cell || 3} or it's an infraction.`, 'warn');
    // a guard who sees you out during a count shouts you home (no chase — the missed count is the penalty)
    if (g.period.id === 'rollcall' && !inCell && t % 4 === 0 && !g.flags.escaping && (t < 395 || (t >= 720 && t < 1310))) {
      const gd = g.people.find((o) => o.kind === 'guard' && !o.hidden && o.gstate !== 'chase' && dist(o.x, o.y, p.x, p.y) < 7 * TILE && g.los(o.x, o.y - 12, p.x, p.y - 12));
      if (gd) { gd.dir = Math.atan2(p.y - gd.y, p.x - gd.x); gd.bark = g.pick(['Count! Back to your cell!', `${g.profile.number}! Bars. Now.`, 'You deaf? Count! Get your ass in your cell!']); gd.barkT = 2.5; }
    }
    if (t === 1290) this.tip('rollcall', 'Evening roll call: be inside your cell at 21:50. Two counts a day, a worked shift and no infractions = a good day, which takes extra days off your sentence.');
    if (t === 1320) this.tip('sleep', 'Lights out. Press E on your bunk to sleep through the night — time flies while you sleep.');
    if (t === 485 && g.player.job && !g.dayLog.worked) this.tip('work', `Work period: go to the ${g.player.job} and press E at a station. Each shift pays and counts toward good behaviour.`);
    if (n.hunger < 30) this.tip('hunger', 'You\'re getting hungry. The Canteen serves at 07:00, 12:00 and 18:00. Food from the commissary works too.');
    if (n.energy < 25) this.tip('energy', 'You\'re exhausted — you move slower. Sleep in your bunk, or drink coffee.');
    if (n.hygiene < 30) this.tip('hygiene', 'You need a shower. Showers are open 17:00–18:00, just off the Main Hallway. Low hygiene drags your mood down.');
    if (n.mood < 35) this.tip('mood', 'Low mood draws the wrong kind of attention from some guards. Phone home, read, shoot hoops or watch TV to lift it.');
    if (g.heat >= 10) this.tip('heat', 'Guard heat (top left) rises with infractions. Above 15 guards start frisking you and shakedowns get likelier. It cools a little every hour.');
    if (g.inv.some((i) => i && ITEMS[i].contraband)) this.tip('contra', 'Red-marked items are contraband. Frisks only search your pockets — keep what you can in your cell desk (E on the desk).');
    const hank = g.npc('hank');
    if (hank && !hank.hidden && dist(hank.x, hank.y, p.x, p.y) < 10 * TILE) this.tip('hank', 'That\'s Hank Duggan, the linen driver from the mainland. He comes in Tuesdays and Fridays, 13:00–15:00. He leaves with a truck full of sheets.');
    if (g.plans.size) this.tip('plans', 'You have an escape plan. The Journal (J) › Escape Plans lists every step. You never have to use one.');
    if (g.money >= 40 && g.day >= 2) this.tip('money', 'Money buys from Wrench and the gangs\' markets (Journal › Factions). Corrupt guards take bribes; honest ones write you up for trying.');
    for (const o of g.people) if (o.kind === 'guard' && !o.hidden && o.seesPlayer && o.alert > 0.15 && dist(o.x, o.y, p.x, p.y) < 400) { this.tip('alert', 'A guard is getting suspicious. Break line of sight or stop what you\'re doing before the meter fills — if it does, run, and stay out of reach.'); break; }
  }

  /** called every morning after sentence credit */
  onMorning(good: boolean, credit: number) {
    if (this.g.day === 2) this.tip('credit', good ? `A good day took ${credit} days off your sentence. Keep it up and you'll walk out the front door.` : 'Yesterday wasn\'t a clean day. Make both counts (06:35 and 21:50), work your shift if you have a job, and stay out of trouble — a good day takes 3 days off your sentence.');
  }
}
