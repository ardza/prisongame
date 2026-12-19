// Greywater — guard dispositions, bribes, tip-offs and cruelty.
import type { Person } from './person';
import type { Underworld } from './underworld';
import { GUARD_PROFILES, GuardProfile, SADIST_LINES, SADIST_REPLIES } from '../data/factions';
import { ITEMS } from '../data/items';
import { dist } from '../core/util';

export type Service = 'look' | 'writeup' | 'tip' | 'job' | 'smuggle';
export const SERVICES: Record<Service, { label: string; base: number; blurb: string }> = {
  look: { label: 'Look the other way', base: 15, blurb: 'For two hours he doesn\'t see you — restricted areas, pockets, whatever. Not after lights-out.' },
  writeup: { label: 'Lose a write-up', base: 25, blurb: 'Heat −15, and he won\'t frisk you for a day.' },
  tip: { label: 'Tip me off before shakedowns', base: 30, blurb: 'For three days, a quiet word the night before they toss your cell.' },
  job: { label: 'Put in a word for a job', base: 20, blurb: 'Pick the work assignment you want.' },
  smuggle: { label: 'Bring something in', base: 0, blurb: 'He carries it in with his lunch. It\'s in your cell desk tomorrow morning.' },
};
export const SMUGGLE = ['meds', 'chocolate', 'coffee', 'magazine', 'hooch', 'file', 'tape', 'cards'];

const DEFAULT: GuardProfile = { disp: 'honest', wants: 'money', greed: 1, quirk: 'Does the job.', rumour: '' };

export class GuardDesk {
  private harassT = 0;
  constructor(public uw: Underworld) {}
  get g() { return this.uw.g; }

  ensure(p: Person) { this.uw.s.guards[p.name] ||= { know: 'unknown', blindUntil: 0, noFriskUntil: 0, tipUntil: 0, readDay: 0 }; return this.uw.s.guards[p.name]; }
  st(p: Person) { return this.ensure(p); }
  profile(p: Person): GuardProfile { return GUARD_PROFILES[p.name] || DEFAULT; }
  know(p: Person, level: 'rumoured' | 'known') {
    const s = this.st(p);
    if (s.know === 'known' || s.know === level) return false;
    s.know = level; return true;
  }
  /** Short label of what the player knows (for prompts / journal). */
  knowWord(p: Person) {
    const s = this.st(p), pr = this.profile(p);
    if (s.know === 'unknown') return '';
    const w = pr.disp === 'corruptible' ? 'takes bribes' : pr.disp === 'sadistic' ? 'cruel' : 'straight';
    return s.know === 'rumoured' ? `rumour: ${w}` : w;
  }
  guardList() { return this.g.people.filter((p) => p.kind === 'guard'); }

  // ── frisk / suspicion hooks ──
  blind(gd: Person) {
    const g = this.g;
    if (gd.kind !== 'guard') return false;
    const s = this.st(gd);
    if (g.time >= s.blindUntil) return false;
    return !g.outsideAtNight();
  }
  friskFloor() { return 15; }
  friskSkip(gd: Person) {
    const g = this.g, s = this.st(gd), pr = this.profile(gd);
    const floor = pr.disp === 'sadistic' ? 15 : pr.disp === 'corruptible' ? 45 : 35;
    return g.heat < floor || g.time < s.noFriskUntil || this.blind(gd);
  }
  friskMul(gd: Person) {
    const pr = this.profile(gd);
    return pr.disp === 'sadistic' ? (this.g.needs.mood < 35 ? 1.8 : 1.35) : pr.disp === 'corruptible' ? 0.6 : 1;
  }

  /** A full pat-down regardless of heat. Returns confiscated item names. */
  frisk(gd: Person, reason: string) {
    const g = this.g;
    const contra = g.inv.filter((i) => i && ITEMS[i].contraband) as string[];
    gd.bark = 'Arms out. Now.'; gd.barkT = 2.5;
    if (contra.length) {
      for (const c of contra) g.take(c);
      g.infraction('Contraband found in frisk', 10, true);
      g.notify(`${gd.name} ${reason} and confiscated: ${contra.map((c) => ITEMS[c].name).join(', ')}.`, 'bad');
    } else g.notify(`${gd.name} ${reason}. You're clean.`, 'warn');
    return contra;
  }

  /** Cruel guards pick on whoever looks weakest. Called a few times a second. */
  harass() {
    const g = this.g;
    this.harassT -= 0.4;
    if (this.harassT > 0) return;
    this.harassT = g.rng.range(20, 45);
    if (g.isLockdown()) return;
    for (const gd of this.guardList()) {
      if (gd.hidden || gd.gstate === 'chase' || this.profile(gd).disp !== 'sadistic') continue;
      const pl = g.player;
      const d = dist(gd.x, gd.y, pl.x, pl.y);
      if (d < 80 && g.needs.mood < 35 && !g.flags[`picked_${gd.id}_${g.day}`] && !this.blind(gd)) {
        g.flags[`picked_${gd.id}_${g.day}`] = true;
        gd.dir = Math.atan2(pl.y - gd.y, pl.x - gd.x);
        gd.bark = g.pick(SADIST_LINES); gd.barkT = 3;
        g.mood(-4);
        if (g.rng.chance(0.45)) this.frisk(gd, 'shoved you into the wall, searched you for fun');
        else g.notify(`${gd.name} singles you out. Low days draw the wrong kind of attention. Mood −4.`, 'warn');
        if (this.know(gd, 'known')) g.notify(`You know what ${gd.name} is now. (Journal › Factions › Guards)`);
        return;
      }
      // or someone else
      const victim = g.people.find((p) => p.kind === 'inmate' && !p.hidden && !p.sleeping && p.ko <= 0 && dist(p.x, p.y, gd.x, gd.y) < 70 && dist(p.x, p.y, pl.x, pl.y) < 260);
      if (victim) {
        gd.dir = Math.atan2(victim.y - gd.y, victim.x - gd.x);
        gd.bark = g.pick(SADIST_LINES); gd.barkT = 3;
        victim.bark = g.pick(SADIST_REPLIES); victim.barkT = 3.5; victim.flash = 0.6; victim.talkCd = 3;
        return;
      }
    }
  }

  /** Night shift: the day officer (Pell) and the yard officer go home after lights-out, back for the
   *  morning count. Before this the hall held four guards all night (two of them standing still),
   *  which made every night-time story beat (the office, the escapes) close to impossible. */
  nightShift(t: number) {
    const g = this.g;
    const night = t >= 1335 || t < 355;
    for (const p of this.guardList()) {
      const offDuty = p.key === 'pell' || p.name === 'Ofc. Lacey';
      if (!offDuty || g.scene.owns(p) || p.gstate === 'chase') continue;
      if (night && !p.hidden) { p.hidden = true; p.x = 74 * 32 + 16; p.y = 30 * 32 + 16; p.path = []; p.alert = 0; p.gstate = p.key === 'pell' ? 'post' : 'patrol'; }
      else if (!night && p.hidden) { p.hidden = false; p.x = 74 * 32 + 16; p.y = 24 * 32 + 16; p.path = []; }
    }
  }

  onMinute(t: number) {
    const g = this.g, s = this.uw.s;
    this.nightShift(t);
    if (t === 1260) {
      s.shakePlan = g.day >= 1 && g.rng.chance(0.1 + g.heat / 200);
      if (s.shakePlan) {
        const tipper = this.guardList().find((p) => g.time < this.st(p).tipUntil);
        if (tipper) { g.notify(`${tipper.name}, passing your bars: "Desk. Tonight. Make it boring." — they'll toss your cell at dawn.`, 'warn'); this.uw.log(`${tipper.name} tipped you off about a shakedown.`); }
      }
    }
  }
  shakedownPlan() { const p = this.uw.s.shakePlan; this.uw.s.shakePlan = null; return p; }

  // ── bribery ──
  price(gd: Person, svc: Service, item?: string) {
    const pr = this.profile(gd);
    const base = svc === 'smuggle' ? (ITEMS[item!]?.value || 10) + 10 : SERVICES[svc].base;
    const cash = Math.round(base * pr.greed);
    const cp = this.uw.eco.cigPrice();
    const packs = pr.wants === 'money' ? 0 : Math.max(1, Math.ceil((cash * (pr.wants === 'cigs' ? 0.8 : 1)) / cp));
    return { cash: pr.wants === 'cigs' ? 0 : cash, packs };
  }
  canAfford(gd: Person, svc: Service, item?: string) {
    const p = this.price(gd, svc, item), g = this.g;
    return (p.cash > 0 && g.money >= p.cash) || (p.packs > 0 && this.uw.eco.packs() >= p.packs);
  }
  priceText(gd: Person, svc: Service, item?: string) {
    const p = this.price(gd, svc, item);
    return [p.cash ? `$${p.cash}` : '', p.packs ? `${p.packs} pack${p.packs > 1 ? 's' : ''}` : ''].filter(Boolean).join(' or ');
  }
  /** Pay & resolve a bribe. Returns the dialogue node to show next. */
  bribe(gd: Person, svc: Service, item?: string): string {
    const g = this.g, pr = this.profile(gd), s = this.st(gd), uw = this.uw;
    const p = this.price(gd, svc, item);
    // pay — packs first if that's what he wants, otherwise cash
    const usePacks = p.packs > 0 && uw.eco.packs() >= p.packs && (pr.wants === 'cigs' || g.money < p.cash);
    const pay = () => { if (usePacks) uw.eco.takePacks(p.packs); else g.money -= p.cash; };
    if (pr.disp === 'honest') {
      s.know = 'known';
      g.infraction('Attempted bribery of an officer', 15);
      uw.log(`Tried to bribe ${gd.name}. Bad idea.`);
      return 'b_honest';
    }
    if (pr.schemer) { s.know = 'known'; g.infraction('Attempted bribery of the Captain', 20); this.frisk(gd, 'laughed, then searched you'); return 'b_rourke'; }
    pay();
    s.know = 'known';
    if (pr.disp === 'sadistic' && g.rng.chance(0.5)) {
      g.infraction('Bribery (he took it and wrote you up anyway)', 10);
      uw.log(`${gd.name} took your money and wrote you up anyway.`);
      return 'b_double';
    }
    if (svc === 'look') s.blindUntil = g.time + 120;
    if (svc === 'writeup') { g.addHeat(-15); s.noFriskUntil = g.time + 1440; }
    if (svc === 'tip') s.tipUntil = g.time + 3 * 1440;
    if (svc === 'smuggle' && item) uw.s.deliveries.push({ item, day: g.day + 1, by: gd.name });
    uw.log(`Bribed ${gd.name}: ${SERVICES[svc].label.toLowerCase()}${item ? ` (${ITEMS[item].name})` : ''}.`);
    return 'b_ok';
  }
  activeFavours() {
    const g = this.g, out: string[] = [];
    for (const p of this.guardList()) {
      const s = this.st(p);
      if (g.time < s.blindUntil) out.push(`${p.name} looking away · ${Math.ceil((s.blindUntil - g.time) / 60 * 10) / 10}h`);
      else if (g.time < s.noFriskUntil) out.push(`${p.name} won't frisk you`);
      if (g.time < s.tipUntil) out.push(`${p.name} will tip you off`);
    }
    return out;
  }
}
