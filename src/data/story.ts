import type { Game } from '../game/game';

export interface Period { from: number; to: number; id: 'lockdown' | 'rollcall' | 'meal' | 'work' | 'yard' | 'shower' | 'free'; name: string }
export const SCHEDULE: Period[] = [
  { from: 0, to: 360, id: 'lockdown', name: 'Lights Out' },
  { from: 360, to: 420, id: 'rollcall', name: 'Morning Roll Call' },
  { from: 420, to: 480, id: 'meal', name: 'Breakfast' },
  { from: 480, to: 720, id: 'work', name: 'Work Period' },
  { from: 720, to: 780, id: 'meal', name: 'Lunch' },
  { from: 780, to: 1020, id: 'yard', name: 'Yard Time' },
  { from: 1020, to: 1080, id: 'shower', name: 'Showers' },
  { from: 1080, to: 1140, id: 'meal', name: 'Dinner' },
  { from: 1140, to: 1290, id: 'free', name: 'Free Time' },
  { from: 1290, to: 1320, id: 'rollcall', name: 'Evening Roll Call' },
  { from: 1320, to: 1440, id: 'lockdown', name: 'Lights Out' },
];
export const periodAt = (t: number) => SCHEDULE.find((p) => t % 1440 >= p.from && t % 1440 < p.to)!;
export const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export interface Objective { id: string; text: string | ((g: Game) => string); done: (g: Game) => boolean; optional?: boolean; hidden?: (g: Game) => boolean }
export interface Chapter { n: number; title: string; subtitle: string; objectives: Objective[]; complete: (g: Game) => boolean }

export const CHAPTERS: Chapter[] = [
  { n: 1, title: 'Fresh Fish', subtitle: 'Every man is new once. The rock makes sure it\'s only once.',
    objectives: [
      { id: 'jonah', text: 'Talk to your cellmate', done: (g) => !!g.flags.met_jonah },
      { id: 'eat', text: 'Get a meal at the Canteen', done: (g) => !!g.flags.ate },
      { id: 'moss', text: 'Find Moss in the Library', done: (g) => !!g.flags.met_moss },
      { id: 'job', text: 'Ask Officer Pell for a job', done: (g) => !!g.player.job },
      { id: 'viktor', text: 'Meet Viktor in the Yard (13:00–17:00)', done: (g) => !!g.flags.met_viktor },
      { id: 'wrench', text: 'Visit Wrench in the Workshop', done: (g) => !!g.flags.met_wrench, optional: true },
    ],
    complete: (g) => !!(g.flags.met_jonah && g.flags.ate && g.flags.met_moss && g.player.job && g.flags.met_viktor) },
  { n: 2, title: 'The Weight of Days', subtitle: 'Rent is due. In here it\'s paid in cash, in favours, or in blood.',
    objectives: [
      { id: 'viktor', text: (g) => g.flags.viktor_deal === 'accepted' ? (g.has('package') ? 'Deliver the package to Viktor' : 'Take Viktor\'s package from the Laundry cart') : g.flags.viktor_deal === 'refused' ? 'Settle things with Brick' : 'Deal with Viktor', done: (g) => g.flags.viktor_deal === 'done' || !!g.flags.brick_settled },
      { id: 'moss', text: 'Earn Moss\'s trust and ask about Greywater (bring him books)', done: (g) => !!g.flags.moss_ferry },
      { id: 'jonah', text: 'Check on Jonah (from Day 3)', done: (g) => !!g.flags.asked_jonah, hidden: (g) => g.day < 3 },
    ],
    complete: (g) => !!((g.flags.viktor_deal === 'done' || g.flags.brick_settled) && g.flags.moss_ferry && g.flags.asked_jonah) },
  { n: 3, title: 'The Night Ferry', subtitle: 'Some boats only leave in the dark, and nobody on them writes home.',
    objectives: [
      { id: 'list', text: 'Find out what the "transfers" are (Nurse Okafor... or the Guard Room duty desk)', done: (g) => !!g.flags.got_list },
      { id: 'warn', text: 'Warn Jonah', done: (g) => !!g.flags.warned_jonah },
      { id: 'night', text: 'Survive the night', done: (g) => !!g.flags.jonah_taken, hidden: (g) => !g.flags.warned_jonah },
    ],
    complete: (g) => !!g.flags.jonah_taken },
  { n: 4, title: 'The Ledger', subtitle: 'Sentimental men keep receipts. Even for people.',
    objectives: [
      { id: 'moss', text: 'Talk to Moss', done: (g) => !!g.flags.moss_after },
      { id: 'photo', text: 'Search the old archive in the Library', done: (g) => g.has('photo') || !!g.flags.ledger },
      { id: 'office', text: 'Get into the Warden\'s Office (key copy, lockpick at INT 35, or a well-timed door)', done: (g) => !!g.flags.entered_office || !!g.flags.ledger },
      { id: 'ledger', text: 'Open the safe and take the ledger', done: (g) => !!g.flags.ledger },
    ],
    complete: (g) => !!g.flags.ledger },
  { n: 5, title: 'Greywater Breaks', subtitle: 'The walls are newer than the bones. Time to find out which breaks first.',
    objectives: [
      { id: 'choice', text: 'Get the ledger off the island — escape with it, or trust Officer Pell (relationship 25+)', done: (g) => !!g.flags.letter_given },
      { id: 'wait', text: 'Keep your head down while Pell gets it to the mainland', done: () => false, hidden: (g) => !g.flags.letter_given },
    ],
    complete: () => false },
];

export interface Plan { id: string; name: string; hint: string; steps: string[] }
export const PLANS: Plan[] = [
  { id: 'drain', name: 'The Old Drain', hint: 'Moss knows something about the bones of this place.', steps: ['Learn the recipe from Wrench', 'Craft a Digging Tool (spoon + scrap + tape)', 'Dig under your bunk after lights-out (E on your bunk)', 'Hide the hole with a Fake Floor Panel kept in your desk', 'Break through and crawl for the sea'] },
  { id: 'laundry', name: 'Clean Sheets', hint: 'Sheets come in. Sheets go out. Who drives the truck?', steps: ['Work in the Laundry', 'Pay ($200) or sweet-talk Hank, the linen driver — he\'s in the Laundry on Tuesdays and Fridays, 13:00–15:00', 'On a delivery day, 14:00–15:00, climb into the laundry cart'] },
  { id: 'disguise', name: 'A Borrowed Face', hint: 'Guards go home every night. Why not with them?', steps: ['Find a guard uniform (laundry basket or guard lockers)', 'Press a staff key into soap at the guard room duty desk', 'Have Wrench teach you to cut a copy, then make it at a workbench', 'Wear the uniform and walk out through intake and the main gate — after 20:00 the shift change is busiest'] },
  { id: 'wall', name: 'Over the Wall', hint: 'Fences can be cut. Walls can be climbed. Searchlights can be counted.', steps: ['Craft Wire Cutters (pliers + file + tape) at a workbench', 'Craft a Grappling Hook (sheet rope + scrap + tape) at a workbench', 'Stay out in the yard when it closes at 17:00, wait for dark, then cut through the yard fence', 'Dodge the searchlights and throw the hook at the perimeter wall (after about 20:30)'] },
];

export interface Ending { id: string; title: string; text: (g: Game) => string[] }
const jonahLine = (g: Game) => g.flags.ledger_out
  ? 'Three weeks later, a Coast Guard cutter stopped an unflagged barge sixty miles south. Forty-one men were aboard, chained by the ankle in a hold that stank of diesel and piss, most of them thirty pounds lighter than their intake photos. Above one of the bunks, someone had drawn a heron on the bulkhead in pencil. Both wings.'
  : g.flags.jonah_taken ? 'Jonah Pryor was never found. His mother wrote to Greywater for a year. Greywater wrote back once, on letterhead, to say he had been transferred, and spelled his name wrong. Some nights you still wake at two and listen for the boat.'
    : 'Jonah Pryor finished his sentence eleven months later and sent you a postcard with a heron on it. Both wings. On the back: "Still talking too fast. Still alive. Fuck that place."';
const mossLine = (g: Game) => g.relOf('moss') >= 30
  ? `Augustus Mosley was granted compassionate release at seventy. He opened a used bookstore on the harbor. The good ones are on the bottom shelf.${g.flags.moss_letter_done ? ' Ruth Hale comes in on Thursdays.' : ''}`
  : `Moss is still at Greywater, still counting the books, still counting the days.${g.flags.moss_letter_done ? ' Once a month a woman named Ruth Hale visits him. They talk about tomatoes.' : ''}`;
const pellLine = (g: Game) => g.flags.letter_given ? 'Dana Pell testified for nine days. Somebody slashed her tyres twice and put a dead gull on her porch. She kept going. She runs a reentry program in Harbor Point now. She still says please.' : g.relOf('pell') >= 25 ? 'Officer Pell quit Greywater the following spring. Nobody asked her why. She told them anyway, loudly, in the break room, in front of Lynch.' : '';

export const ENDINGS: Record<string, Ending> = {
  drain: { id: 'drain', title: 'The Walls Are Newer Than the Bones', text: (g) => ['You crawl three hundred metres through 1931 brick, through silt and salt and the dark, until the dark tastes like the sea.', 'At dawn a fisherman finds you on the rocks at Pelican Point, bleeding from both knees, half your fingernails gone. He doesn\'t ask. He gives you his coat and his thermos and doesn\'t watch which way you go.', g.flags.ledger_out ? 'The ledger, still in its bread bag, reaches Mara Quint at the Harbor Ledger by Friday. By Monday, Warden Calloway is in handcuffs, quoting Romans to a booking sergeant who tells him to shut the fuck up.' : 'You are free. Greywater keeps its secrets, and the boat keeps running. For now.', jonahLine(g), mossLine(g)] },
  laundry: { id: 'laundry', title: 'Clean Sheets', text: (g) => ['Forty minutes under a hundred pounds of damp linen. The truck stops twice. Nobody checks the bottom bundle.', 'Hank Duggan lets you out behind a laundromat on the mainland without once looking at your face. "Never met you," he says. "Now get the hell out of my truck." He drives off.', g.flags.ledger_out ? 'The ledger, still damp, is on Mara Quint\'s desk that night. The story runs above the fold, under a photograph of the island taken from the ferry.' : 'You walk until the sun comes up, flinching at every siren. It\'s the longest walk of your life, and the best.', jonahLine(g), mossLine(g)] },
  disguise: { id: 'disguise', title: 'A Borrowed Face', text: (g) => ['"Night," the gate officer says, and you say it back, and the gate opens.', 'You ride the staff ferry across the black water standing next to men who would have shot you an hour ago. One of them tells a joke about "the animals" in D block. Everybody laughs. You laugh too. Then he offers you gum. You take it.', g.flags.ledger_out ? 'You mail the ledger to the Harbor Ledger from the ferry terminal, in your best handwriting. Calloway is arrested nine days later.' : 'You leave the uniform folded on a bench at the terminal. It seemed polite.', jonahLine(g), pellLine(g) || mossLine(g)] },
  wall: { id: 'wall', title: 'Over the Wall', text: (g) => [g.flags.grappled ? 'The hook bit on the third throw. You don\'t remember the climb. You remember the top, and the wind.' : 'You go out through the cut fence and over the rocks, and nobody is fast enough.', 'Then the sea. Cold enough to stop your heart. It doesn\'t. You swim toward the lights of the mainland until they are close enough to be streetlights.', g.flags.ledger_out ? 'The ledger reaches the Harbor Ledger in a waterlogged envelope, half the ink run to blue. The names are still legible. It is enough. It is more than enough.' : 'Behind you, Greywater\'s sirens wail for hours. The searchlights rake the water where you were. You never hear them stop.', jonahLine(g), mossLine(g)] },
  daylight: { id: 'daylight', title: 'Daylight', text: (g) => ['On the morning of the second day, the State Police come to Greywater in four boats, with the lights going and no sirens.', 'Warden Ezra Calloway is walked out through the main gate between two troopers, past the men who used to stand up straight for him. Somebody spits. Then a lot of men spit. Captain Rourke is arrested at the dock, trying to start the ferry, and the yard cheers so loud the gulls go up off the roof.', 'Your conviction is reviewed. Your sentence is commuted for "extraordinary cooperation." You walk out the front gate in daylight, in your own clothes, and nobody chases you.', jonahLine(g), pellLine(g), mossLine(g)] },
  timeserved: { id: 'timeserved', title: 'Time Served', text: (g) => [`Day ${g.day}. They hand you a paper bag with the clothes you came in. They smell like a different person.`, 'You did it the slow way: one day at a time, no shank, no boat, no tunnel. Arithmetic, like Moss said. Nobody can take that from you. God knows they tried.', g.flags.ledger_out || g.flags.letter_given ? 'You read about Calloway\'s arrest on the ferry home. You read it twice.' : 'On the ferry you watch Greywater shrink until it\'s just a rock again. You know what\'s underneath. One day, maybe, you\'ll tell someone.', jonahLine(g), mossLine(g)] },
};
