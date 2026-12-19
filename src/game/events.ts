// Greywater — the living prison: one or two things happen every day.
import type { Underworld } from './underworld';
import type { Person } from './person';
import { FACTIONS, FID, LETTERS, VISITORS } from '../data/factions';
import { ITEMS } from '../data/items';
import { TILE } from '../world/map';
import { dist } from '../core/util';

export type EventId = 'brawl' | 'drop' | 'mail' | 'visit' | 'fish' | 'toss' | 'blackout';
export const EVENT_NAMES: Record<EventId, string> = {
  brawl: 'Gang fight in the yard', drop: 'Contraband drop over the fence', mail: 'Mail call', visit: 'Visiting day',
  fish: 'New fish on the ferry', toss: 'Surprise shakedown of the block', blackout: 'Power failure',
};

export class Events {
  private tossAt = 0;
  private blackoutUntil = 0;
  private savedLights: number[] = [];
  private pending: (() => void)[] = [];
  private fishBarkT = 0;
  constructor(public uw: Underworld) {}
  get g() { return this.uw.g; }

  planDay() {
    const g = this.g, s = this.uw.s, r = g.rng;
    const list: { id: EventId; at: number }[] = [];
    if (g.day % 7 === 0) list.push({ id: 'visit', at: 600 });
    const pool: { id: EventId; w: number; at: () => number }[] = [
      { id: 'mail', w: g.day - s.lastMail >= 2 && s.letterI < 3 ? 3 : 0, at: () => 760 },
      { id: 'brawl', w: g.day >= 2 && g.day - ((g.flags.lastBrawl as number) || -9) >= 2 ? 2.2 : 0, at: () => r.int(830, 930) },
      { id: 'drop', w: 1.5, at: () => r.int(800, 950) },
      { id: 'fish', w: s.fish < 2 && g.day >= 3 ? 1.3 : 0, at: () => 570 },
      { id: 'toss', w: g.day >= 3 ? 1 : 0, at: () => r.int(1150, 1240) },
      { id: 'blackout', w: g.day >= 2 ? 1.2 : 0, at: () => r.int(1345, 1420) },
    ];
    const want = Math.min(2, list.length + (r.chance(0.45) ? 2 : 1));
    while (list.length < want) {
      const avail = pool.filter((p) => p.w > 0 && !list.some((l) => l.id === p.id));
      const tot = avail.reduce((a, p) => a + p.w, 0);
      if (!tot) break;
      let x = r.next() * tot;
      const pick = avail.find((p) => (x -= p.w) <= 0) || avail[0];
      list.push({ id: pick.id, at: pick.at() });
    }
    s.events = { day: g.day, list };
  }

  onMinute(t: number) {
    const g = this.g, s = this.uw.s;
    if (s.events.day === g.day) {
      for (const e of s.events.list) {
        if (e.done) continue;
        if (e.id === 'toss' && t === e.at - 50) {
          const tipper = this.uw.guards.guardList().find((p) => g.time < this.uw.guards.st(p).tipUntil);
          if (tipper) g.notify(`${tipper.name} catches your eye in the hall: "Rourke's coming through the block tonight. Clean up."`, 'warn');
        }
        if (t >= e.at) this.fire(e as { id: EventId; at: number; done?: boolean });
      }
    }
    if (this.tossAt && g.time >= this.tossAt) { this.tossAt = 0; this.resolveToss(); }
    if (this.uw.blackout && g.time >= this.blackoutUntil) this.endBlackout();
  }

  private fire(e: { id: EventId; at: number; done?: boolean }) {
    const g = this.g, s = this.uw.s, t = g.time % 1440;
    switch (e.id) {
      case 'brawl': {
        if (g.period.id !== 'yard' || this.uw.yardClosed) { if (t > 990) e.done = true; return; }
        const pair: [FID, FID] = g.rng.chance(0.8) ? ['pier', 'table'] : ['pier', 'count'];
        if (this.uw.startBrawl(pair[0], pair[1])) { e.done = true; g.flags.lastBrawl = g.day; } else if (t > 990) e.done = true;
        return;
      }
      case 'drop': {
        if (g.period.id !== 'yard' || this.uw.yardClosed) { if (t > 990) e.done = true; return; }
        e.done = true;
        const x = (g.rng.int(58, 74)) * TILE + 16, y = 60 * TILE + 16;
        this.uw.drop = { x, y, land: g.time + 1, fid: g.rng.chance(0.5) ? 'pier' : 'table', seenAt: g.time + 9, t: 0 };
        g.notify('Something just came sailing over the south fence. A bundle, landing in the grass.', 'warn');
        this.uw.log('A drop came over the south fence.');
        return;
      }
      case 'mail': {
        e.done = true;
        const L = (LETTERS[g.profile.backstory] || LETTERS.accountant)[s.letterI % 3];
        s.letterI++; s.lastMail = g.day;
        g.notify(`Mail call. A letter from ${L.from}.`, 'info');
        this.pending.push(() => g.ui.card(`Letter — ${L.from}`, L.lines, () => {
          g.mood(L.mood);
          if (L.money) { g.money += L.money; g.notify(`$${L.money} added to your commissary.`, 'good'); }
          g.notify(`Mood ${L.mood > 0 ? '+' : ''}${L.mood}`, L.mood > 0 ? 'good' : 'warn');
        }));
        return;
      }
      case 'visit': {
        e.done = true;
        const V = VISITORS[g.profile.backstory] || VISITORS.accountant;
        g.notify(`Visiting day. "${g.profile.number}, you have a visitor" — ${V.who}. Report to the Intake door in the Main Hallway before 11:30.`, 'good');
        return;
      }
      case 'fish': {
        e.done = true;
        const f = this.uw.fishP[s.fish];
        if (!f) return;
        s.fish++;
        this.landFish(f, false);
        g.notify(`New fish off the morning ferry: ${f.name}, GW-${f.ap.number}. Twenty-two years old and already shaking. The Dock Boys are watching him the way gulls watch a dropped sandwich.`, 'info');
        this.uw.log(`${f.name} arrived on the ferry.`);
        return;
      }
      case 'toss': {
        e.done = true;
        this.startToss();
        return;
      }
      case 'blackout': {
        e.done = true;
        this.startBlackout();
        return;
      }
    }
  }

  update(dt: number) {
    const g = this.g;
    if (this.pending.length && !g.inMenu && g.busyT <= 0 && !g.player.sleeping) this.pending.shift()!();
    // The Dock Boys size up the new fish
    this.fishBarkT -= dt;
    if (this.fishBarkT <= 0) {
      this.fishBarkT = 7;
      for (const f of this.uw.fishP) {
        if (f.hidden || g.day > this.uw.s.events.day + 1) continue;
        const pier = this.uw.memberList('pier').find((m) => this.uw.available(m) && dist(m.x, m.y, f.x, f.y) < 180 && m.barkT <= 0);
        if (pier && g.rng.chance(0.5)) { pier.bark = this.uw.fishBark(); pier.barkT = 3; pier.dir = Math.atan2(f.y - pier.y, f.x - pier.x); }
      }
    }
  }

  landFish(p: Person, quiet: boolean) {
    p.hidden = false;
    const g = this.g;
    if (quiet) { const c = g.map.cells[(p.cell || 6) - 1]; p.x = (c.x + 2) * TILE + 16; p.y = (c.y + 1) * TILE + 16; }
    else { p.x = 74 * TILE + 16; p.y = 24 * TILE + 16; p.bark = '...Which way is Block B?'; p.barkT = 4; }
  }

  // ── drop ──
  updateDrop(dt: number) {
    const d = this.uw.drop, g = this.g;
    if (!d) return;
    d.t += dt;
    if (g.time < d.land) return;
    if (g.period.id !== 'yard' || this.uw.yardClosed) {
      this.uw.drop = null; g.notify('A guard walks the yard after it empties and finds the bundle. Prices will climb tomorrow.', 'info'); this.uw.s.shock[d.fid] += 0.1; return;
    }
    if (!d.runner && g.time >= d.land + 3) {
      const cands = this.uw.memberList(d.fid).filter((m) => !m.key && this.uw.available(m) && g.roomOf(m)?.id === 'yard');
      cands.sort((a, b) => dist(a.x, a.y, d.x, d.y) - dist(b.x, b.y, d.x, d.y));
      if (cands[0]) { d.runner = cands[0]; d.runner.bark = 'That\'s ours.'; d.runner.barkT = 2.5; }
    }
    if (d.runner && (d.runner.ko > 0 || this.uw.solitary.has(d.runner.id))) d.runner = undefined;
    if (d.runner && dist(d.runner.x, d.runner.y, d.x, d.y) < 22) {
      this.uw.drop = null;
      d.runner.bark = 'Got it.'; d.runner.barkT = 2;
      this.uw.s.shock[d.fid] -= 0.12;
      g.notify(`A runner from ${FACTIONS[d.fid].name} scooped up the drop. Their market will be flush tomorrow.`, 'info');
      return;
    }
    if (!d.guard && g.time >= d.seenAt) {
      const gd = this.uw.guards.guardList().filter((p) => !p.hidden && p.gstate !== 'chase').sort((a, b) => dist(a.x, a.y, d.x, d.y) - dist(b.x, b.y, d.x, d.y))[0];
      if (gd) { d.guard = gd; gd.gstate = 'investigate'; gd.lastSeen = { x: d.x, y: d.y }; gd.lostT = 0; gd.bark = 'What\'s that in the grass?'; gd.barkT = 3; }
    }
    if (d.guard) {
      if (d.guard.gstate !== 'investigate' && d.guard.gstate !== 'chase') { d.guard.gstate = 'investigate'; d.guard.lastSeen = { x: d.x, y: d.y }; d.guard.lostT = 0; }
      if (dist(d.guard.x, d.guard.y, d.x, d.y) < 34) {
        this.uw.drop = null; this.uw.s.shock[d.fid] += 0.1;
        d.guard.bark = 'Contraband. Lovely.'; d.guard.barkT = 3;
        g.notify('A guard got to the drop first. Confiscated.', 'info');
      }
    }
  }
  takeDrop() {
    const d = this.uw.drop, g = this.g;
    if (!d) return;
    this.uw.drop = null;
    if (!g.give('dropbag')) return;
    g.notify('You got the bag. Use it (number key) somewhere quiet to see what\'s inside.', 'good');
    if (this.uw.s.joined === d.fid) { this.uw.adjust(d.fid, 3, 'you kept the drop out of a screw\'s hands'); return; }
    if (g.rng.chance(0.55)) { this.uw.adjust(d.fid, -10, 'that drop was theirs, and somebody saw'); }
    this.uw.log(`Took a ${FACTIONS[d.fid].name} drop.`);
  }

  // ── visit ──
  visitOpen() { const g = this.g, t = g.time % 1440; return g.day % 7 === 0 && t >= 600 && t < 690 && this.uw.s.visitDay !== g.day && g.day > 1; }
  visit() {
    const g = this.g, uw = this.uw;
    const V = VISITORS[g.profile.backstory] || VISITORS.accountant;
    uw.s.visitDay = g.day;
    g.ui.card(`Visitation — ${V.who}`, V.lines, () => {
      g.mood(18);
      g.time += 35;
      g.ui.choice('Before the guard calls time, a hand slides something toward the gap under the glass.', [
        { text: `Take it (${ITEMS[V.gift].name} — a guard may search you on the way out)`, do: () => {
          g.give(V.gift); if (V.gift === 'cigs') g.give('cigs');
          const covered = uw.guards.guardList().some((p) => g.time < uw.guards.st(p).noFriskUntil || g.time < uw.guards.st(p).blindUntil);
          if (!covered && g.rng.chance(0.3)) { const gd = uw.guards.guardList().find((p) => !p.key && !p.hidden) || uw.guards.guardList()[0]; uw.guards.frisk(gd, 'searched you on the way out of visitation'); }
          else g.notify('Nobody checks. You walk back to the block with your heart going like a hammer.', 'good');
          uw.log(`${V.who} visited. You took what was offered.`);
        } },
        { text: 'Shake your head. Not here, not with them watching.', do: () => { g.mood(5); g.notify('Relief crosses the face on the other side of the glass. Mood +5.', 'good'); uw.log(`${V.who} visited.`); } },
      ]);
    });
  }

  // ── toss ──
  private startToss() {
    const g = this.g;
    const rk = g.npc('rourke');
    const crew = [rk, ...this.uw.guards.guardList().filter((p) => !p.key && !p.hidden && p.gstate !== 'chase').slice(0, 2)].filter(Boolean) as Person[];
    const spots = [[20, 16], [28, 16], [36, 16]];
    crew.forEach((gd, i) => { gd.gstate = 'investigate'; gd.lastSeen = { x: spots[i % 3][0] * TILE + 16, y: spots[i % 3][1] * TILE + 16 }; gd.lostT = -12; gd.bark = i === 0 ? 'Everybody on the rail! Hands where I can fucking see them!' : 'Shakedown! Stand by your cells!'; gd.barkT = 3.5; });
    g.notify('Shakedown! Rourke\'s crew is tossing Block A. Anything in your desk is at risk.', 'bad');
    this.tossAt = g.time + 14;
    this.uw.log('Rourke tossed the block.');
  }
  private resolveToss() {
    const g = this.g;
    const found = g.stash.filter((i) => ITEMS[i].contraband && !ITEMS[i].story && !(i === 'panel' && g.dig > 0) && g.rng.chance(0.55));
    for (const f of found) g.stash.splice(g.stash.indexOf(f), 1);
    if (found.length) { g.infraction('Contraband found in block shakedown', 8, true); g.notify(`They went through your desk. Gone: ${found.map((i) => ITEMS[i].name).join(', ')}.`, 'bad'); }
    else g.notify('They turned your cell over, stepped on your photos, and found nothing worth taking.', 'good');
    const r = g.roomOf(g.player);
    if (r && (r.id === 'cellblock' || r.id.startsWith('cell')) && !g.disguised) {
      const gd = g.npc('rourke') || this.uw.guards.guardList()[0];
      if (gd && !this.uw.guards.blind(gd)) this.uw.guards.frisk(gd, 'patted you down on the rail');
    }
    for (const f of ['table', 'pier'] as FID[]) this.uw.s.shock[f] += 0.25;
    g.notify('Everybody lost something tonight. Contraband prices will be up tomorrow.', 'info');
  }

  // ── blackout ──
  private startBlackout() {
    const g = this.g;
    this.uw.blackout = true;
    this.blackoutUntil = g.time + 40;
    this.savedLights = g.searchlights.map((s) => s.r);
    for (const s of g.searchlights) s.r = 0;
    g.notify('The lights die. Somewhere below the floor a generator coughs twice and gives up. The towers are dark.', 'warn');
    for (const p of g.people) if (p.kind === 'inmate' && !p.hidden && p.barkT <= 0 && g.rng.chance(0.15)) { p.bark = g.pick(['Ohhh shit, here we go.', 'Lights!', 'Somebody\'s getting stabbed tonight.', 'Shh. Listen.']); p.barkT = 3; }
    this.uw.log('The power failed at night.');
  }
  private endBlackout() {
    const g = this.g;
    this.uw.blackout = false;
    g.searchlights.forEach((s, i) => { s.r = this.savedLights[i] || 2.6 * TILE; });
    g.notify('The lights stutter back on. The towers sweep again.', 'info');
  }
}
