// Greywater — the cigarette economy: daily contraband prices, loans and the card table.
import type { Underworld } from './underworld';
import { FIDS, FID } from '../data/factions';
import { ITEMS } from '../data/items';
import { hash2 } from '../core/util';
import { openMarket, openGamble } from '../ui/factionsui';

export interface MarketDef { fid: FID; title: string; keeper: string; items: { id: string; base: number; need?: number }[]; fence: number; note: string }
export const MARKETS: Partial<Record<FID, MarketDef>> = {
  table: { fid: 'table', title: 'The Back Table', keeper: 'Clerk', fence: 0.55, note: 'Viktor\'s stock. Fair, steady, and he remembers who pays.',
    items: [{ id: 'cigs', base: 14 }, { id: 'chocolate', base: 8 }, { id: 'coffee', base: 6 }, { id: 'cards', base: 7 }, { id: 'magazine', base: 14 }, { id: 'hooch', base: 20 }, { id: 'meds', base: 24 }, { id: 'tape', base: 15 }, { id: 'wire', base: 11 }, { id: 'file', base: 34, need: 10 }, { id: 'lockpick', base: 55, need: 25 }] },
  pier: { fid: 'pier', title: 'The Docks', keeper: 'Gaff', fence: 0.75, note: 'Stolen, fenced, or brewed in a toilet tank. The Dock Boys pay better for hot goods than anyone.',
    items: [{ id: 'hooch', base: 16 }, { id: 'meds', base: 22 }, { id: 'scrap', base: 10 }, { id: 'wire', base: 9 }, { id: 'magazine', base: 12 }, { id: 'pliers', base: 36, need: 5 }, { id: 'file', base: 30, need: 5 }, { id: 'lockpick', base: 48, need: 20 }] },
};

export class Economy {
  constructor(public uw: Underworld) {}
  get g() { return this.uw.g; }

  // ── cigarettes ──
  packs() { return this.g.count('cigs'); }
  takePacks(n: number) { for (let i = 0; i < n; i++) this.g.take('cigs'); }
  cigPrice(day = this.g.day) { return 12 + Math.floor(hash2(day, 7, 3) * 5); }

  // ── market prices ──
  mult(f: FID, id: string, day = this.g.day) {
    const k = id.length * 31 + id.charCodeAt(0) * 7 + id.charCodeAt(id.length - 1);
    return 0.8 + hash2(day, k, FIDS.indexOf(f) + 1) * 0.45 + (day === this.g.day ? this.uw.s.shock[f] : 0);
  }
  discount(f: FID) {
    const s = this.uw.s;
    let d = s.joined === f ? 0.8 : s.stand[f] >= 40 ? 0.9 : 1;
    if (this.g.profile.backstory === 'grifter') d *= 0.9;
    return d;
  }
  buyPrice(f: FID, id: string, base: number) { return Math.max(1, Math.round(base * this.mult(f, id) * this.discount(f))); }
  trend(f: FID, id: string) { const a = this.mult(f, id), b = this.mult(f, id, this.g.day - 1); return a > b + 0.06 ? 'up' : a < b - 0.06 ? 'down' : 'flat'; }
  sellPrice(f: FID, id: string) {
    const m = MARKETS[f]!;
    if (id === 'cigs') return Math.round(this.cigPrice() * 0.8);
    const it = ITEMS[id];
    if (!it || it.story || it.value < 3) return 0;
    return Math.max(1, Math.round(it.value * (it.contraband ? m.fence : 0.4) * this.mult(f, id)));
  }
  refuses(f: FID) { return this.uw.s.stand[f] < -20 && this.uw.s.joined !== f; }
  /** pay a cash price, using packs at today's rate if asked */
  pay(cash: number, withPacks: boolean) {
    const g = this.g;
    if (withPacks) { const n = Math.ceil(cash / this.cigPrice()); if (this.packs() < n) return false; this.takePacks(n); return true; }
    if (g.money < cash) return false;
    g.money -= cash; return true;
  }
  packCost(cash: number) { return Math.ceil(cash / this.cigPrice()); }

  onMorning() {
    const s = this.uw.s;
    for (const f of FIDS) s.shock[f] *= 0.4;
    this.debtMorning();
  }

  // ── loans ──
  borrow(amount: number) {
    const g = this.g;
    const owed = amount === 20 ? 26 : 65;
    this.uw.s.debt = { fid: 'table', owed, due: g.day + (amount === 20 ? 3 : 4), strikes: 0 };
    g.money += amount;
    g.notify(`The Clerk counts out $${amount}. You owe $${owed} by ${this.dueText()}.`, 'warn');
    this.uw.log(`Borrowed $${amount} from the Clerk. Owe $${owed}.`);
  }
  dueText() { const d = this.uw.s.debt; if (!d) return ''; const left = d.due - this.g.day; return left <= 0 ? 'today' : left === 1 ? 'tomorrow' : `Day ${d.due}`; }
  repay(withPacks: boolean) {
    const d = this.uw.s.debt; if (!d) return false;
    if (!this.pay(d.owed, withPacks)) return false;
    this.g.notify('Paid in full. The Clerk draws a neat line through your name.', 'good');
    this.uw.adjust('table', d.strikes ? 2 : 5, 'paid your debt');
    this.uw.log(`Paid the Clerk $${d.owed}.`);
    this.uw.s.debt = null;
    if (this.uw.s.hit?.why === 'debt') this.uw.s.hit = null;
    return true;
  }
  private debtMorning() {
    const g = this.g, d = this.uw.s.debt;
    if (!d || g.day <= d.due) return;
    d.strikes++;
    d.owed = Math.ceil(d.owed * 1.25);
    d.due = g.day + 1;
    if (d.strikes === 1) g.notify(`You missed the Clerk's deadline. It's $${d.owed} now, due tomorrow. Syndicate men have started looking at you.`, 'bad');
    else { g.notify(`Second strike. $${d.owed}. The Syndicate has stopped asking.`, 'bad'); this.uw.s.hit = { fid: 'table', why: 'debt' }; }
    this.uw.adjust('table', -6, '', true);
    this.uw.log(`Missed a payment. Debt now $${d.owed}.`);
  }

  // ── UI entry points ──
  openMarket(f: FID) { openMarket(this.g, f); }
  openGamble() {
    const g = this.g;
    if (this.uw.s.stand.table < -30 && this.uw.s.joined !== 'table') return g.notify('The dealer covers the deck with his hand. "Not at this table."', 'warn');
    if (this.uw.s.gamble.day === g.day && this.uw.s.gamble.hands >= 10) return g.notify('"Table\'s closed for you tonight. Come back tomorrow with a fresh face."');
    openGamble(g);
  }

  // ── Over/Under — honest odds, 10% house cut ──
  deck: number[] = [];
  current = 0;
  shuffle() {
    this.deck = [];
    for (let r = 2; r <= 14; r++) for (let s = 0; s < 4; s++) this.deck.push(r * 4 + s);
    for (let i = this.deck.length - 1; i > 0; i--) { const j = Math.floor(this.g.rng.next() * (i + 1)); [this.deck[i], this.deck[j]] = [this.deck[j], this.deck[i]]; }
    this.current = this.deck.pop()!;
  }
  odds() {
    const r = this.current >> 2;
    let hi = 0, lo = 0, tie = 0;
    for (const c of this.deck) { const cr = c >> 2; if (cr > r) hi++; else if (cr < r) lo++; else tie++; }
    const n = this.deck.length || 1;
    return { hi: hi / n, lo: lo / n, tie: tie / n };
  }
  /** profit on a winning bet: fair odds minus the house's 10% */
  payout(p: number, stake: number) { return p <= 0 ? 0 : Math.floor(stake * (1 / p - 1) * 0.9); }
  burn() { this.current = this.deck.pop()!; if (this.deck.length < 8) this.shuffle(); }
  play(side: 'hi' | 'lo', stake: number, packs: boolean): { won: boolean; prev: number; next: number; delta: number } | null {
    const g = this.g, gs = this.uw.s.gamble;
    if (gs.day !== g.day) { gs.day = g.day; gs.hands = 0; gs.net = 0; }
    if (packs ? this.packs() < stake : g.money < stake) return null;
    const o = this.odds();
    const p = side === 'hi' ? o.hi : o.lo;
    const win = this.payout(p, stake);
    if (win <= 0) return null;
    const prev = this.current;
    const next = this.deck.pop()!;
    const won = side === 'hi' ? next >> 2 > prev >> 2 : next >> 2 < prev >> 2;
    const delta = won ? win : -stake;
    if (packs) { if (won) for (let i = 0; i < win; i++) g.give('cigs'); else this.takePacks(stake); }
    else g.money += delta;
    const cash = packs ? delta * this.cigPrice() : delta;
    gs.hands++; gs.net += cash;
    g.mood(won ? 3 : -2);
    this.current = next;
    if (this.deck.length < 8) this.shuffle();
    if (gs.net > 60 && !g.flags[`greedy_${g.day}`]) { g.flags[`greedy_${g.day}`] = true; this.uw.adjust('table', -3, 'you\'re taking too much off the Syndicate'); }
    if (gs.net < -40 && !g.flags[`donor_${g.day}`]) { g.flags[`donor_${g.day}`] = true; this.uw.adjust('table', 2, '', true); }
    return { won, prev, next, delta };
  }
}
