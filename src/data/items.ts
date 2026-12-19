export interface ItemDef {
  id: string; name: string; desc: string; icon: string; color: string;
  contraband?: boolean; food?: number; mood?: number; energy?: number; value: number; story?: boolean;
}

export const ITEMS: Record<string, ItemDef> = {
  spoon: { id: 'spoon', name: 'Steel Spoon', desc: 'Pocketed from the canteen. Harmless... mostly. Men have lost eyes to less.', icon: 'spoon', color: '#c9d2da', value: 4 },
  toothbrush: { id: 'toothbrush', name: 'Toothbrush', desc: 'Issued at intake. Hard plastic handle. Melt it, grind it, and it\'s a shank. Everybody knows. Nobody stops issuing them.', icon: 'brush', color: '#5bb5e0', value: 2 },
  soap: { id: 'soap', name: 'Bar of Soap', desc: 'Soft enough to take an impression.', icon: 'soap', color: '#f1e6c6', value: 3 },
  comb: { id: 'comb', name: 'Plastic Comb', desc: 'Missing a few teeth.', icon: 'comb', color: '#2f2f35', value: 2 },
  tape: { id: 'tape', name: 'Duct Tape', desc: 'Holds the world together.', icon: 'tape', color: '#9aa2a8', contraband: true, value: 12 },
  scrap: { id: 'scrap', name: 'Metal Scrap', desc: 'A sharp offcut from the workshop.', icon: 'scrap', color: '#8d969c', contraband: true, value: 10 },
  wire: { id: 'wire', name: 'Copper Wire', desc: 'Stripped from an old lamp.', icon: 'wire', color: '#d98a3d', contraband: true, value: 8 },
  file: { id: 'file', name: 'Metal File', desc: 'Workshop tool. Grinds metal into shape.', icon: 'file', color: '#6f7a80', contraband: true, value: 25 },
  pliers: { id: 'pliers', name: 'Pliers', desc: 'Taken from the tool rack. Will be missed.', icon: 'pliers', color: '#c0392b', contraband: true, value: 30 },
  bedsheet: { id: 'bedsheet', name: 'Bedsheet', desc: 'Grey. Scratchy. Long. Stained in shapes you try not to think about.', icon: 'sheet', color: '#d5d9dc', value: 6 },
  cardboard: { id: 'cardboard', name: 'Cardboard', desc: 'Flattened box from the library.', icon: 'card', color: '#b98b52', value: 2 },
  paint: { id: 'paint', name: 'Grey Paint', desc: 'Art class supplies. Matches concrete.', icon: 'paint', color: '#7b8187', value: 8 },
  book: { id: 'book', name: 'Library Book', desc: 'Reading sharpens the mind. +Intellect when read.', icon: 'book', color: '#3d6ea8', value: 5 },
  cigs: { id: 'cigs', name: 'Cigarettes', desc: 'The real currency of Greywater. Men have been stabbed over a single pack.', icon: 'cigs', color: '#eeeeee', mood: 8, value: 15 },
  chocolate: { id: 'chocolate', name: 'Chocolate Bar', desc: 'Commissary luxury.', icon: 'choc', color: '#6b3b1f', food: 15, mood: 10, value: 8 },
  apple: { id: 'apple', name: 'Apple', desc: 'Slightly bruised.', icon: 'apple', color: '#c0392b', food: 10, value: 3 },
  bread: { id: 'bread', name: 'Bread Roll', desc: 'Hard as a brick, but filling. Somebody\'s knocked a tooth out on one.', icon: 'bread', color: '#d8a65a', food: 18, value: 3 },
  coffee: { id: 'coffee', name: 'Instant Coffee', desc: 'Keeps you going.', icon: 'coffee', color: '#5a3a22', energy: 20, value: 6 },
  meds: { id: 'meds', name: 'Painkillers', desc: 'Restores health. Somebody\'s script, somebody\'s habit. Doesn\'t matter whose.', icon: 'meds', color: '#e8e8e8', contraband: true, value: 20 },
  uniform: { id: 'uniform', name: 'Guard Uniform', desc: 'Navy, pressed, almost your size. Wear it to pass as staff.', icon: 'uniform', color: '#22304a', contraband: true, value: 80 },
  impression: { id: 'impression', name: 'Soap Impression', desc: 'The outline of a staff key, pressed into soap.', icon: 'soapkey', color: '#f1e6c6', contraband: true, value: 40 },
  keycopy: { id: 'keycopy', name: 'Copied Staff Key', desc: 'Opens staff doors and the gates. Rough, but it turns.', icon: 'key', color: '#d4af37', contraband: true, value: 120 },
  lockpick: { id: 'lockpick', name: 'Improvised Lockpick', desc: 'Opens cell doors. Breaks sometimes.', icon: 'pick', color: '#b0b8bf', contraband: true, value: 35 },
  digtool: { id: 'digtool', name: 'Digging Tool', desc: 'Spoon, scrap and tape. Slow, but it digs.', icon: 'dig', color: '#9aa2a8', contraband: true, value: 40 },
  cutters: { id: 'cutters', name: 'Wire Cutters', desc: 'Bites through chain-link fence.', icon: 'cutters', color: '#c0392b', contraband: true, value: 70 },
  rope: { id: 'rope', name: 'Sheet Rope', desc: 'Bedsheets knotted together.', icon: 'rope', color: '#d5d9dc', contraband: true, value: 25 },
  grapple: { id: 'grapple', name: 'Grappling Hook', desc: 'Rope with a bent-metal hook. For walls.', icon: 'grapple', color: '#8d969c', contraband: true, value: 90 },
  panel: { id: 'panel', name: 'Fake Floor Panel', desc: 'Painted cardboard. Hides a hole from a lazy search.', icon: 'panel', color: '#7b8187', contraband: true, value: 30 },
  package: { id: 'package', name: 'Viktor\'s Package', desc: 'Wrapped tight. Don\'t ask. Don\'t open. Don\'t get caught with it, or it\'s your package and your problem.', icon: 'package', color: '#8a6d3b', contraband: true, value: 0, story: true },
  transferlist: { id: 'transferlist', name: 'Transfer List', desc: '"NIGHT TRANSFER — Meridian." Six names. Jonah Pryor is the last.', icon: 'paper', color: '#f5f0e1', value: 0, story: true },
  photo: { id: 'photo', name: 'Faded Photograph', desc: 'A girl on a pier. On the back: "Clara — 4/11/91".', icon: 'photo', color: '#e6d3a8', value: 0, story: true },
  ledger: { id: 'ledger', name: 'The Meridian Ledger', desc: 'Names, dates, payments. Greywater\'s secret, in the Warden\'s own hand.', icon: 'ledger', color: '#5b1f1f', contraband: true, value: 0, story: true },
  letter: { id: 'letter', name: 'Sealed Letter', desc: 'Addressed to Mara Quint, Harbor Ledger newspaper.', icon: 'paper', color: '#f5f0e1', value: 0, story: true },
};

// ───────── prison economy goods (systems pass) ─────────
Object.assign(ITEMS, {
  hooch: { id: 'hooch', name: 'Pruno', desc: 'Fermented fruit and bread in a sandwich bag, cooked under a bunk. Tastes like regret and feet. Mood +20, Energy −10.', icon: 'coffee', color: '#b8a03a', contraband: true, mood: 20, energy: -10, value: 18 },
  magazine: { id: 'magazine', name: 'Glossy Magazine', desc: 'Cars, boats, beaches, and a few pages that are stuck together. Somebody\'s already circled the boats. Mood +12.', icon: 'book', color: '#c2457a', contraband: true, mood: 12, value: 12 },
  cards: { id: 'cards', name: 'Deck of Cards', desc: 'Soft as cloth from handling. The jack of spades is a hand-drawn replacement.', icon: 'card', color: '#f1ede2', mood: 4, value: 6 },
  parcel: { id: 'parcel', name: 'The Clerk\'s Parcel', desc: 'Wrapped in a sock, taped twice. Heavier than it looks. Hold it two nights. Don\'t lose it.', icon: 'package', color: '#6e2a24', contraband: true, value: 0 },
  dropbag: { id: 'dropbag', name: 'Drop Bag', desc: 'Came over the south fence wrapped in a sweatshirt. Somebody paid for this.', icon: 'package', color: '#3a4a5a', contraband: true, value: 30 },
} as Record<string, ItemDef>);

export interface Recipe { out: string; needs: string[]; bench?: boolean; minInt?: number; learned?: string; }
export const RECIPES: Recipe[] = [
  { out: 'lockpick', needs: ['wire', 'toothbrush'], minInt: 20 },
  { out: 'rope', needs: ['bedsheet', 'bedsheet', 'bedsheet'] },
  { out: 'digtool', needs: ['spoon', 'scrap', 'tape'], learned: 'wrench_dig' },
  { out: 'panel', needs: ['cardboard', 'paint', 'tape'] },
  { out: 'cutters', needs: ['pliers', 'file', 'tape'], bench: true, minInt: 30 },
  { out: 'grapple', needs: ['rope', 'scrap', 'tape'], bench: true, minInt: 25 },
  { out: 'keycopy', needs: ['impression', 'scrap', 'file'], bench: true, minInt: 40, learned: 'wrench_key' },
];

export interface Backstory {
  id: string; name: string; crime: string; days: number; blurb: string;
  stats: { str: number; fit: number; int: number; cha: number }; money: number; perk: string;
}
export const BACKSTORIES: Backstory[] = [
  { id: 'accountant', name: 'The Accountant', crime: 'Embezzlement', days: 45, money: 60,
    blurb: 'You found payments that didn\'t add up at Calloway Maritime. Two weeks later, the missing money was in your account.',
    stats: { str: 10, fit: 15, int: 45, cha: 25 }, perk: 'Learns crafting recipes faster. Reads people\'s paperwork.' },
  { id: 'driver', name: 'The Wheelman', crime: 'Armed Robbery (Driver)', days: 35, money: 30,
    blurb: 'You only drove the car. The jury didn\'t care who held the gun. Your crew never came for you.',
    stats: { str: 25, fit: 40, int: 20, cha: 20 }, perk: 'Runs faster and tires slower.' },
  { id: 'brawler', name: 'The Brawler', crime: 'Aggravated Assault', days: 30, money: 15,
    blurb: 'A man put his hands on your little sister. You put him in the hospital. You\'d do it again.',
    stats: { str: 45, fit: 30, int: 10, cha: 15 }, perk: 'Hits harder. Inmates think twice before testing you.' },
  { id: 'grifter', name: 'The Grifter', crime: 'Wire Fraud', days: 40, money: 90,
    blurb: 'You sold a bridge — a real one, to a real bank. It went great, right up until it didn\'t.',
    stats: { str: 10, fit: 20, int: 30, cha: 45 }, perk: 'Better prices, easier persuasion, fewer guard frisks.' },
];

export const SKIN_TONES = ['#f3d2b3', '#e8b994', '#d29b6c', '#b07a4f', '#8a5a3a', '#5e3b25', '#3f271a'];
export const HAIR_COLORS = ['#141210', '#3b2516', '#6b4226', '#a0693a', '#d6b26b', '#b33a1e', '#8d8d8d', '#e9e4da'];
export const HAIR_STYLES = ['Buzzed', 'Short', 'Slick', 'Curly', 'Long', 'Ponytail', 'Mohawk', 'Bald', 'Braids'];
export const FACIAL = ['None', 'Stubble', 'Beard', 'Moustache', 'Goatee'];
export const BUILDS = ['Lean', 'Average', 'Heavy', 'Muscular'];
export const MARKS = ['None', 'Scar', 'Neck tattoo', 'Freckles', 'Glasses'];
