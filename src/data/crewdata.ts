// Greywater — data for initiations and for starting your own crew. Pure data; logic lives in
// src/game/initiation.ts and src/game/crew.ts.
import { ITEMS, RECIPES, ItemDef } from './items';
import { PLANS } from './story';
import type { FID } from './factions';

// ───────────────────────── the shiv (Syndicate initiation, and anybody else's bad idea) ─────────────────────────
Object.assign(ITEMS, {
  shiv: { id: 'shiv', name: 'Shiv', desc: 'A strip of scrap ground to a point, handle wrapped in tape. Made for one thing: going in under the ribs, twice, fast.', icon: 'scrap', color: '#9aa2a8', contraband: true, value: 25 },
} as Record<string, ItemDef>);
if (!RECIPES.some((r) => r.out === 'shiv')) RECIPES.push({ out: 'shiv', needs: ['scrap', 'tape'] });

// escape plans: what a loyal crew adds (wired in src/game/crew.ts)
const addStep = (id: string, s: string) => { const p = PLANS.find((x) => x.id === id); if (p && !p.steps.includes(s)) p.steps.push(s); };
addStep('wall', '(Your crew) A loyal hothead will kick off a fight in the block once it\'s dark — every screw runs, and the towers swing their lights inside for a few minutes');
addStep('disguise', '(Your crew) A forger in your crew can cut the key from your soap impression — no Wrench, no workbench');
addStep('drain', '(Your crew) A lookout hears about cell tosses before they happen — sometimes in time to hide the hole');

// ───────────────────────── recruits ─────────────────────────
export type Need = 'protection' | 'debt' | 'respect' | 'belief' | 'habit';
export type Trait = 'steady' | 'hothead' | 'sly' | 'scared';
export type Role = 'lookout' | 'distraction' | 'forger';
export const NEEDS: Need[] = ['protection', 'debt', 'respect', 'belief', 'habit'];
export const TRAITS: Trait[] = ['steady', 'hothead', 'sly', 'scared'];
export const ROLE_OF: Record<Trait, Role> = { steady: 'lookout', hothead: 'distraction', sly: 'forger', scared: 'lookout' };
export const ROLE_NAME: Record<Role, string> = { lookout: 'Lookout', distraction: 'Distraction', forger: 'Forger' };
export const ROLE_DESC: Record<Role, string> = {
  lookout: 'Watches the guards. Hears about cell tosses before they happen.',
  distraction: 'Starts trouble on cue. Will pull every screw in the yard off you for a few minutes after dark.',
  forger: 'Good hands. Can cut a working key from a soap impression.',
};
export const TRAIT_NAME: Record<Trait, string> = { steady: 'Steady', hothead: 'Hothead', sly: 'Sly', scared: 'Scared' };
export const NEED_NAME: Record<Need, string> = { protection: 'Protection', debt: 'A debt paid', respect: 'Respect', belief: 'Someone who believes in him', habit: 'A habit fed' };
/** CHA check to get him talking about himself */
export const OPEN_DC: Record<Trait, number> = { steady: 26, hothead: 30, sly: 34, scared: 22 };

export const HELLO: Record<Trait, string[]> = {
  steady: ['What can I do for you?', 'Afternoon. Or whatever it is. Clocks in here lie.', 'You\'re the one from Cell Three. Heard you keep your word. Rare.'],
  hothead: ['The fuck you looking at? ...Oh. It\'s you. Fine. What.', 'Make it quick, I got a short fuse and a long day.', 'Somebody\'s getting stomped today. Just haven\'t decided who.', 'I swear to God, one more motherfucker touches my tray.'],
  sly: ['Well, well. To what do I owe.', 'Talk soft. Walls in here have ears, and the ears have cousins.', 'Everybody wants something. What\'s yours?'],
  scared: ['Hey. Hi. I don\'t — I don\'t want trouble.', 'Is this about the — no? Okay. Okay, good.', 'You\'re not with them, are you? Gaff\'s guys? No? Okay.'],
};
export const CLOSED: Record<Trait, string[]> = {
  steady: ['I keep my business to myself. Nothing personal.', 'Ask me again when I know you better.'],
  hothead: ['That\'s none of your goddamn business.', 'You a counsellor now? Fuck off.'],
  sly: ['Ha. Nice try.', 'Information costs. You haven\'t paid.'],
  scared: ['I... I can\'t. Sorry. Sorry.', 'Please just — not today.'],
};

/** What he tells you once he opens up. {bully} {owed} are filled in by the game. */
export const NEED_TALK: Record<Need, string[]> = {
  protection: [
    '{bully} takes my commissary every Friday. Every Friday. I got a calendar in my head and it\'s just Fridays now.',
    '{bully} decided I\'m his. Fetch this, give him that, stand there while he laughs. I\'m forty-one years old.',
  ],
  debt: [
    'I owe the Clerk ${owed}. Owed twenty, once. Now it\'s ${owed}. That fucking interest is the only thing in here that grows.',
    'Card table. Over, under, over, under. Now I owe the Clerk ${owed} and Brick knows my cell number.',
  ],
  respect: [
    'Nineteen years. Nobody in here knows my name. "Hey you." "Old man." I had a name. I had a business. People used to stand up when I came in.',
    'Gaff\'s kids call me "Grandpa" and throw my shoes on the roof. I used to break legs for a living. Now they throw my shoes on the fucking roof.',
  ],
  belief: [
    'I got a parole letter to write. I write like a drunk chicken walking through ink. If I send it like this they\'ll laugh and add a year.',
    'My daughter wrote me. First time in six years. I been trying to write back for a month. Every time it sounds like a guy who belongs in here.',
  ],
  habit: [
    'You holding? Pruno, pills, anything. I\'m not — I\'m fine. I just need the edges filed off. The edges are sharp in here.',
    'Painkillers. Hooch. I don\'t care. My head\'s loud at night. Shut it up for me and I\'ll owe you.',
  ],
};
export const MEMBER_LINES = {
  high: ['Whatever you need. I mean it.', 'Boys are tight. Nobody touches us.', 'Best thing that happened to me in here, swear to God.', 'Say the word.'],
  mid: ['We good, boss?', 'Holding it down.', 'Quiet day. I like quiet.', 'You need something, I\'m here.', 'Nobody\'s fucked with us all week.'],
  low: ['Funny. Thought crews looked after their own.', 'You pay the others? \'Cause I ain\'t seen shit.', 'Starting to wonder what I signed up for.', 'Don\'t "hey" me. What do you want.'],
};
/** ambient small talk at your turf (read by src/game/ambient.ts) */
export const CREW_TALK: string[][] = [
  ['Gaff\'s boys keep looking over.', 'Let \'em look. Looking\'s free.'], ['We need a sign.', 'We need a wall.', 'We need a lawyer.'],
  ['Take\'s up this week.', 'Then where\'s my cut?'], ['Screws are watching us.', 'Screws watch everybody.', 'Not like this.'],
  ['Who\'s got smokes?'], ['Hold it down.'], ['Nobody walks on us.'], ['Viktor sent somebody to count us.', 'Hope he can count that high.'],
];

// ───────────────────────── founding ─────────────────────────
export const CREW_COLORS: { id: string; name: string; hex: string }[] = [
  { id: 'gold', name: 'Gold', hex: '#d9b93a' }, { id: 'purple', name: 'Purple', hex: '#8a4fc4' }, { id: 'bone', name: 'Bone', hex: '#e6e0cf' },
  { id: 'black', name: 'Black', hex: '#1d1d22' }, { id: 'teal', name: 'Teal', hex: '#2aa198' }, { id: 'maroon', name: 'Maroon', hex: '#7a1f3d' },
];
export type Design = 'crown' | 'star' | 'dagger' | 'lock' | 'dice';
export const DESIGNS: { id: Design; name: string; desc: string }[] = [
  { id: 'crown', name: 'Three-point crown', desc: 'A three-point crown over your initials. Cocky. It\'s supposed to be.' },
  { id: 'star', name: 'Five-point star', desc: 'A hollow five-point star on the neck. Old-school, done with a guitar string and a Walkman motor.' },
  { id: 'dagger', name: 'Dagger', desc: 'A dagger through your initials. Nobody asks what it means. That\'s what it means.' },
  { id: 'lock', name: 'Padlock', desc: 'A padlock with no keyhole. Locked up, locked in, locked together.' },
  { id: 'dice', name: 'Snake eyes', desc: 'A pair of dice showing ones. Everybody in here rolled snake eyes once. You just wear it.' },
];
export const NAME_A = ['Tier Three', 'Low Tide', 'Night Count', 'Saltwater', 'Graveyard Shift', 'North Wall', 'Back Fence', 'Third Watch', 'Cell Row', 'Lockdown', 'Ferry Dock', 'Gravel Yard', 'Eleven-Eleven', 'Seawall', 'Bleacher'];
export const NAME_B = ['Crew', 'Car', 'Boys', 'Mob', 'Clique', 'Family', 'Collective', 'Outfit', 'Brothers'];
/** initials from a crew name: first letter of each word that isn't "the" (max 4) */
export function initialsOf(name: string) {
  const w = name.replace(/[^A-Za-z0-9 \-]/g, '').split(/[\s\-]+/).filter((x) => x && !/^(the|of|and)$/i.test(x));
  const s = w.map((x) => (/^\d/.test(x) ? x.replace(/\D.*/, '') : x[0])).join('').toUpperCase();
  return (s || 'XX').slice(0, 4);
}

// ───────────────────────── running a crew ─────────────────────────
export type TurfId = 'courtside' | 'iron' | 'gardenbench';
export const TURFS: Record<TurfId, { name: string; blurb: string; owner: FID; center: [number, number] }> = {
  courtside: { name: 'the east sideline', blurb: 'The strip past the east hoop where the Dock Boys stand and heckle. Contested by the Dock Boys.', owner: 'pier', center: [79.5, 49] },
  iron: { name: 'the end of the iron', blurb: 'The pull-up bar and the last bench — the Syndicate\'s overflow. Contested by the Syndicate.', owner: 'table', center: [36.5, 49] },
  gardenbench: { name: 'the garden fence', blurb: 'The sunny strip past the garden where the old men sit. Contested by the Old Heads.', owner: 'count', center: [35, 56.5] },
};
export type RacketId = 'hooch' | 'tattoo' | 'protection' | 'court';
export const RACKETS: Record<RacketId, { name: string; blurb: string; rate: number; vs: Partial<Record<FID, number>>; risk: string }> = {
  hooch: { name: 'Pruno', blurb: 'Bags of fermented fruit cocktail under the bunks. Sells itself. Smells like a dead dog in a fruit bowl, and so do the cells it\'s in.', rate: 7, vs: { table: 6, pier: 3 }, risk: 'A toss can find a batch: a member goes to the hole.' },
  tattoo: { name: 'Ink shop', blurb: 'A Walkman motor, a guitar string, ballpoint ink and a steady hand. Low money, low heat, everybody wants a teardrop they didn\'t earn.', rate: 4, vs: {}, risk: 'Low. Hepatitis, mostly.' },
  protection: { name: 'Protection', blurb: 'You look after the fish and the old men the crews lean on. For a fee. The Dock Boys call that stealing their customers.', rate: 8, vs: { pier: 10, count: 4 }, risk: 'The Dock Boys take it personally.' },
  court: { name: 'A cut of the court', blurb: 'Every bet on a pickup game pays the house. You make yourselves the house. The Dock Boys own the court; they won\'t love it.', rate: 5, vs: { pier: 7 }, risk: 'Only pays when there\'s action on the court.' },
};

export const CREW_BARKS = {
  warn: { table: 'Viktor has noticed your little club. He says clubs are for golf.', pier: 'Gaff says enjoy your cute little crew. While it lasts.', count: 'Sol asks that your boys keep their noise off the garden.' } as Record<FID, string>,
  war: { table: ['Viktor sends his regards.', 'Rent\'s due.', 'Nothing personal.', 'Hold him. Hold his fucking arm.'], pier: ['Ninth Street, motherfucker!', 'Your boys bleed same as anybody.', 'Get off our yard!'], count: ['Enough.', 'Put him down, son. Gently.'] } as Record<FID, string[]>,
};

// ───────────────────────── initiations ─────────────────────────
export const JUMP_SPOT: [number, number] = [65.5, 59.2]; // behind the south bleachers
export const JUMP_AT = 900; // 15:00, yard time
export const JUMP_SECS = 13;
export const JUMP_COUNT = ['One!', 'Two!', 'Three!', 'Four!', 'Five! Hands up!', 'Six!', 'Seven!', 'Eight! Don\'t you fucking run!', 'Nine!', 'Ten!', 'Eleven!', 'Twelve!', 'THIRTEEN!'];
export const JOKE_BARKS = ['Thirteen-second man!', 'Look out, it\'s Usain Bolt.', 'Hey, track star. Run me a lap.', 'Heard you\'re fast. Like, real fast.', 'Ran from a hug, man. A HUG.', 'There goes the sprinter.'];
export const GIVE_STORIES = [
  { need: 'His daughter\'s getting married Saturday. Phone time costs twenty dollars he doesn\'t have, and she won\'t ask twice.', want: 'money' },
  { need: 'Abscess under a back tooth. Okafor\'s got a waiting list and he\'s been chewing on one side for three weeks.', want: 'meds' },
  { need: 'Owes two packs to a Dock Boy who doesn\'t take IOUs. Friday\'s tomorrow.', want: 'cigs' },
];
