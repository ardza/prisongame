// Greywater — the prison wallet. One small item, hidden where no frisk will ever look.
// Owned by RiotSystem (g.riot.keister); state rides in RiotSystem's save block.
import type { Game } from './game';
import type { Person } from './person';
import { ITEMS } from '../data/items';
import { TILE } from '../world/map';
import { dist, clamp, angleDiff } from '../core/util';
import { GUARD_PROFILES } from '../data/factions';
import { world } from '../audio/world';

/** What fits. Everything else gets a look. */
export const KEISTERABLE = new Set(['cigs', 'meds', 'lockpick', 'keycopy', 'chocolate', 'coffee', 'wire', 'cards', 'impression']);
const FOOD = new Set(['chocolate', 'coffee']);

const REFUSE: Record<string, string> = {
  pliers: 'You look at the pliers. You look at yourself. No.',
  file: 'A metal file. Ridged. You are brave, but you are not that brave.',
  cutters: 'Wire cutters. Absolutely not. There are limits, and that is one.',
  grapple: 'It\'s a grappling hook. Think about what you\'re asking.',
  digtool: 'A spoon taped to a blade. Your body says no. Loudly.',
  uniform: 'A whole uniform? You\'re a man, not a magician.',
  rope: 'Thirty feet of knotted bedsheet. Be serious.',
  bedsheet: 'A bedsheet. You could. You won\'t.',
  scrap: 'It\'s sharp. That\'s the whole problem.',
  book: 'Library property, and also no.',
  panel: 'It\'s a floor panel. It\'s the size of a floor panel.',
};

export interface KState {
  item: string | null; fresh: number; since: number; cash: number;
  /** freshness carried by items that came back out (per item id, one tag each) */
  tags: Record<string, number>;
  sickUntil: number; found: number; uses: number;
}
export const freshK = (): KState => ({ item: null, fresh: 100, since: 0, cash: 0, tags: {}, sickUntil: 0, found: 0, uses: 0 });

export function freshWord(f: number) { return f >= 75 ? 'Factory fresh' : f >= 45 ? 'Body temperature' : f >= 20 ? 'Ripe' : 'Condemned'; }
export function freshColor(f: number) { return f >= 75 ? '#8fd18a' : f >= 45 ? '#e0c25a' : f >= 20 ? '#e08a3a' : '#c94a3a'; }

const OUT_LINES: [number, string][] = [
  [75, 'Out it comes, practically gift-wrapped. Nobody needs to know. Nobody will.'],
  [45, 'Warm. Faintly damp. Still legal tender, technically.'],
  [20, 'That is not a smell. That is a confession.'],
  [0, 'The bag has been through things. You have been through things. Neither of you will ever speak of this.'],
];
const WADDLE_BARKS = ['Why\'s he walking like that?', 'Fish walks like he\'s carrying the family silver.', 'Somebody\'s got a secret.', 'Easy, cowboy.', 'Walk normal, man. Jesus.'];

export class Keister {
  s: KState = freshK();
  private lastMul = 1;
  private doorHit = '';
  private barkT = 30;
  constructor(public g: Game) {}

  /** Can this item go in? Returns a refusal line, or '' if it fits. */
  why(id: string): string {
    if (this.s.item) return 'The prison wallet has one slot, and it\'s occupied.';
    if (ITEMS[id]?.story) return 'Not that. That\'s too important to put... there.';
    if (KEISTERABLE.has(id)) return '';
    return REFUSE[id] || `${ITEMS[id]?.name || 'That'}? It won't fit, and you know it won't fit.`;
  }

  /** The guard who would see you do it, if any. */
  watcher(): Person | null {
    const g = this.g, pl = g.player;
    for (const p of g.people) {
      if (p.kind !== 'guard' || p.hidden || p.ko > 0 || p.sleeping) continue;
      const d = dist(p.x, p.y, pl.x, pl.y);
      if (d > 7 * TILE) continue;
      if (d > 2.5 * TILE && Math.abs(angleDiff(p.dir, Math.atan2(pl.y - p.y, pl.x - p.x))) > 1.1) continue;
      if (!g.los(p.x, p.y - 12, pl.x, pl.y - 12)) continue;
      if (g.uw.guards.blind(p)) continue;
      return p;
    }
    return null;
  }

  hide(id: string) {
    const g = this.g;
    const w = this.why(id); if (w) return g.notify(w, 'warn');
    if (!g.has(id)) return;
    const gd = this.watcher();
    if (gd) return g.notify(`Not with ${gd.name} looking right at you. Find a corner. Or a cell.`, 'warn');
    g.action('Keistering', 3, () => {
      if (!g.take(id)) return;
      const tag = this.s.tags[id];
      this.s.item = id; this.s.fresh = tag ?? 100; this.s.since = g.time;
      if (tag !== undefined && g.count(id) === 0) delete this.s.tags[id];
      g.mood(-2);
      g.notify(`${ITEMS[id].name} is in the prison wallet. Frisks won't find it. You'll know it's there.`, 'good');
      g.guide?.tip?.('keister', 'Keistered items are invisible to frisks and cell tosses. A strip search after a bust might still find it — and it gets less fresh every hour.');
    }, true);
  }

  retrieve() {
    const g = this.g;
    if (!this.s.item && !this.s.cash) return;
    const gd = this.watcher();
    if (gd) return g.notify(`${gd.name} is watching. Now is not the moment.`, 'warn');
    if (this.s.item && g.inv.indexOf(null) < 0) return g.notify('No room in your pockets. Make some first.', 'warn');
    g.action('Retrieving', 2.5, () => {
      const id = this.s.item, f = Math.round(this.s.fresh);
      if (id) {
        this.s.item = null;
        g.give(id);
        this.s.tags[id] = f;
        const line = OUT_LINES.find(([min]) => f >= min)![1];
        g.notify(`${ITEMS[id].name} · ${f}% fresh. ${line}`, f >= 45 ? 'info' : 'warn');
      }
      if (f < 20) g.mood(-3);
    }, true);
  }

  /** Strip search after a bust / on the way into solitary. Returns true if it was found. */
  strip(by: Person) {
    const g = this.g;
    if (!this.s.item) return false;
    const disp = GUARD_PROFILES[by.name]?.disp;
    world.play('glove', g.player.x, g.player.y);
    const ch = disp === 'sadistic' ? 0.6 : disp === 'corruptible' ? 0.2 : 0.35;
    if (g.rng.chance(ch)) {
      const id = this.s.item; this.s.item = null; this.s.found++;
      g.infraction('Contraband (concealed on person)', 6, true);
      g.notify(disp === 'sadistic'
        ? `Strip search. ${by.name} takes his time with the glove and enjoys it far too much. He holds up the ${ITEMS[id].name} like a trophy. Heat +6.`
        : `Strip search. ${by.name} snaps on a glove and sighs. Found: ${ITEMS[id].name}. That's going in a report nobody wants to write. Heat +6.`, 'bad');
      return true;
    }
    g.notify(`Strip search. ${by.name} snaps on a glove, looks at you, decides life is too short. The prison wallet stays closed.`, 'good');
    return false;
  }

  /** Called before an item is used from the hotbar: keistered freshness has consequences. */
  onUse(id: string) {
    const g = this.g, f = this.s.tags[id];
    if (f === undefined || g.count(id) > 1) return;
    if (id === 'cigs') {
      if (f < 60) { g.mood(f < 25 ? -12 : -6); g.notify('This cigarette tastes like regret. And something else. Mostly regret.', 'warn'); }
      delete this.s.tags[id];
    } else if (FOOD.has(id)) {
      if (f < 70) {
        g.mood(-6); g.needs.hygiene = clamp(g.needs.hygiene - 8, 0, 100);
        if (f < 40 && g.rng.chance(0.6)) { this.s.sickUntil = g.time + 240; g.heal(-10); g.notify('Your stomach files a formal complaint, then a lawsuit. You\'re sick for the next few hours.', 'bad'); }
        else g.notify('You eat it. You knew where it had been. You ate it anyway. Mood −6.', 'warn');
      }
      delete this.s.tags[id];
    } else if (id === 'meds') {
      if (f < 30) { g.mood(-5); g.notify('The pills have partly dissolved. Half the dose, all the shame.', 'warn'); }
      delete this.s.tags[id];
    }
  }

  /** Sale price multiplier for an item that's been in the wallet (0 = nobody will touch it). */
  priceMul(id: string) {
    const f = this.s.tags[id];
    if (f === undefined || this.g.count(id) > 1) return 1;
    if (f < 30) return 0;
    return 0.4 + 0.6 * (f / 100);
  }

  tagText(id: string) {
    const f = this.s.tags[id];
    if (f === undefined) return '';
    const note = f < 30 ? 'Nobody will buy it. Nobody should.' : f < 70 ? 'Buyers will pay less. They can tell.' : 'Barely noticeable. Barely.';
    return `<div style="margin-top:6px;color:${freshColor(f)}"><b>Keistered</b> · ${f}% fresh (${freshWord(f)}). ${note}</div>`;
  }

  onMinute() {
    const g = this.g, s = this.s;
    if (s.item) {
      s.fresh = clamp(s.fresh - (FOOD.has(s.item) ? 0.1 : 0.065), 0, 100);
      if (g.time - s.since > 360) { g.needs.hygiene = clamp(g.needs.hygiene - 0.02, 0, 100); g.mood(-0.01); }
    }
    if (s.sickUntil > g.time) { g.needs.hunger = clamp(g.needs.hunger - 0.05, 0, 100); g.needs.energy = clamp(g.needs.energy - 0.04, 0, 100); }
    // tags stay only while you still hold that item
    for (const id of Object.keys(s.tags)) if (g.count(id) === 0 && !g.stash.includes(id)) delete s.tags[id];
  }

  waddling() { return !!this.s.item && this.g.time - this.s.since > 360; }

  update(dt: number) {
    const g = this.g, pl = g.player;
    const mul = this.waddling() ? 0.9 : 1;
    if (mul !== this.lastMul) { pl.speed = pl.speed / this.lastMul * mul; this.lastMul = mul; if (mul < 1) g.notify('You\'ve been carrying that a while. You\'re walking like it, too.', 'warn'); }
    if (mul < 1 && pl.moving) {
      this.barkT -= dt;
      if (this.barkT <= 0) {
        this.barkT = g.rng.range(25, 45);
        const near = g.people.find((p) => p.kind === 'inmate' && !p.hidden && p.ko <= 0 && !p.sleeping && p.barkT <= 0 && dist(p.x, p.y, pl.x, pl.y) < 120);
        if (near) { near.bark = g.pick(WADDLE_BARKS); near.barkT = 3; }
      }
    }
    // a lockpick or key that has been in the wallet still works; it just costs you something
    const tagged = this.s.tags.lockpick !== undefined || this.s.tags.keycopy !== undefined;
    if (tagged) {
      const act = g.busyT > 0 && pl.act ? pl.act : '';
      let key = '';
      if (act.startsWith('Picking') && this.s.tags.lockpick !== undefined) key = 'pick' + Math.floor(g.time / 5);
      const d = g.map.doorAt(Math.floor(pl.x / TILE), Math.floor((pl.y - 4) / TILE));
      if (d && d.locked && d.lock !== 'cell' && d.lock !== 'yard' && this.s.tags.keycopy !== undefined && g.has('keycopy')) key = 'door' + d.id;
      if (key && key !== this.doorHit) {
        this.doorHit = key; this.s.uses++;
        g.mood(-2);
        if (this.s.uses <= 3 || g.rng.chance(0.3)) g.notify(key.startsWith('door') ? 'The key turns. It\'s warm. You try very hard not to think about why. Mood −2.' : 'The pick works. It always works. You just wish it were drier. Mood −2.', 'info');
      }
    }
  }

  save() { return this.s; }
  load(s: any) { if (s) this.s = { ...freshK(), ...s }; this.lastMul = 1; }
}
