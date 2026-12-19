import type { Appearance } from '../render/people';

export interface NamedNPC {
  key: string; name: string; nick?: string; title: string; kind: 'inmate' | 'guard' | 'staff';
  ap: Appearance; cell?: number; job?: string; bio: string;
  /** where they like to be during free periods (spot name) */
  haunt?: string; post?: { x: number; y: number }; speed?: number;
}

export const NAMED: NamedNPC[] = [
  { key: 'jonah', name: 'Jonah Pryor', nick: 'Kid', title: 'Your cellmate', kind: 'inmate', cell: 3, haunt: 'blockFloor',
    bio: '19. Boosted one car too many — the last one belonged to a county judge. Talks too fast when he\'s scared, which is always. Draws birds on the cell wall. Nobody visits.',
    ap: { skin: '#e8b994', hairStyle: 3, hairColor: '#a0693a', facial: 0, build: 0, mark: 3, outfit: 'inmate', number: '40917' } },
  { key: 'moss', name: 'Augustus Mosley', nick: 'Moss', title: 'Librarian, lifer', kind: 'inmate', cell: 1, job: 'library', haunt: 'library',
    bio: '68. Thirty-nine years inside. Knows every pipe, every guard, every lie Greywater ever told. Moves slow. Thinks fast.',
    ap: { skin: '#5e3b25', hairStyle: 0, hairColor: '#e9e4da', facial: 2, build: 1, mark: 4, outfit: 'inmate', number: '07731' }, speed: 45 },
  { key: 'wrench', name: 'Teodoro Alvarez', nick: 'Wrench', title: 'Workshop fixer', kind: 'inmate', cell: 5, job: 'workshop', haunt: 'workshop',
    bio: 'Mechanic. Can make a radio out of a toaster and a toaster out of a radio. Laughs at his own jokes before he finishes them. Put a man in a coma with a torque wrench in 2011 and won\'t talk about it.',
    ap: { skin: '#b07a4f', hairStyle: 2, hairColor: '#141210', facial: 3, build: 2, mark: 0, outfit: 'inmate', number: '31158' } },
  { key: 'viktor', name: 'Viktor Sorel', title: 'Runs the yard', kind: 'inmate', cell: 11, haunt: 'weights',
    bio: 'Quiet. Polite. Owns half the contraband in Greywater and most of the people. Never raises his voice; never needs to. Doing three life terms for men who were found in pieces in a Riverside cold store.',
    ap: { skin: '#f3d2b3', hairStyle: 7, hairColor: '#8d8d8d', facial: 1, build: 3, mark: 2, outfit: 'inmate', number: '11002' } },
  { key: 'brick', name: 'Dmitri Kask', nick: 'Brick', title: 'Viktor\'s muscle', kind: 'inmate', cell: 10, haunt: 'weights',
    bio: 'Big. Loyal. Not much else going on upstairs. Beat two men to death in a bar fight with a cinder block, which is how he got the name. Loves snack cakes.',
    ap: { skin: '#e8b994', hairStyle: 6, hairColor: '#3b2516', facial: 2, build: 3, mark: 1, outfit: 'inmate', number: '11871' } },
  { key: 'pell', name: 'Dana Pell', title: 'Corrections Officer', kind: 'guard', post: { x: 50, y: 24 },
    bio: 'Two years on the job. Still says "please". Still looks people in the eye. Greywater hasn\'t finished with her yet.',
    ap: { skin: '#d29b6c', hairStyle: 5, hairColor: '#141210', facial: 0, build: 0, mark: 0, outfit: 'guard' } },
  { key: 'rourke', name: 'Hal Rourke', title: 'Captain of the Guard', kind: 'guard', speed: 80,
    bio: 'Twenty-two years at Greywater. Believes in order the way some men believe in God, and in race the way some men believe in weather. Keeps a list. Signs out the night boat.',
    ap: { skin: '#f3d2b3', hairStyle: 0, hairColor: '#b33a1e', facial: 3, build: 2, mark: 1, outfit: 'captain' } },
  { key: 'calloway', name: 'Ezra Calloway', title: 'Warden', kind: 'staff', post: { x: 79, y: 14 },
    bio: 'Soft-spoken. Quotes scripture and shipping law. Greywater\'s numbers have never looked better.',
    ap: { skin: '#f3d2b3', hairStyle: 2, hairColor: '#8d8d8d', facial: 0, build: 1, mark: 4, outfit: 'warden' }, speed: 55 },
  { key: 'okafor', name: 'Ines Okafor', title: 'Prison Nurse', kind: 'staff', post: { x: 51, y: 36 },
    bio: 'Sews people up and doesn\'t ask how. Keeps copies of everything she signs. Born in Baltimore; Rourke calls her "the African" anyway.',
    ap: { skin: '#5e3b25', hairStyle: 8, hairColor: '#141210', facial: 0, build: 1, mark: 0, outfit: 'nurse' } },
];

// ───────── faction leaders (systems pass) ─────────
NAMED.push(
  { key: 'clerk', name: 'Felix Rennick', nick: 'Clerk', title: 'Keeps the Syndicate\'s books', kind: 'inmate', cell: 10, haunt: 'canteen',
    bio: 'Former pharmacist. Filled prescriptions nobody wrote. Keeps Viktor\'s books in his head because paper can be read. Lends money at twenty percent a week and calls it weather.',
    ap: { skin: '#e8b994', hairStyle: 1, hairColor: '#6b4226', facial: 0, build: 0, mark: 4, outfit: 'inmate', number: '12409', accent: '#b8322a' }, speed: 55 },
  { key: 'gaff', name: 'Cole Mattingly', nick: 'Gaff', title: 'Runs the Dock Boys', kind: 'inmate', cell: 8, haunt: 'court',
    bio: 'Twenty-six. Grew up hauling nets under the Ninth Street pier for men who never paid him on time. Smart enough to be dangerous, young enough not to know the difference. Calls Viktor "the landlord."',
    ap: { skin: '#b07a4f', hairStyle: 2, hairColor: '#d6b26b', facial: 1, build: 1, mark: 1, outfit: 'inmate', number: '38116', accent: '#e8812c' }, speed: 72 },
  { key: 'sol', name: 'Solomon Fairley', nick: 'Brother Sol', title: 'Elder of the Old Heads', kind: 'inmate', cell: 1, haunt: 'garden',
    bio: 'Sixty-one. Longshoreman, then a man who killed another man in 1989 — he says so out loud, every day, so he never gets used to it. Keeps the garden, keeps the peace, keeps count.',
    ap: { skin: '#3f271a', hairStyle: 7, hairColor: '#e9e4da', facial: 2, build: 2, mark: 0, outfit: 'inmate', number: '00918', accent: '#5f9e4f' }, speed: 48 },
);

export const FIRST = ['Marcus', 'Dale', 'Ray', 'Luis', 'Terrence', 'Sam', 'Earl', 'Victor', 'Andre', 'Cody', 'Wes', 'Omar', 'Pete', 'Glenn', 'Hector', 'Ike', 'Nate', 'Rudy', 'Shawn', 'Tomas', 'Abe', 'Curtis', 'Benny', 'Lou'];
export const LAST = ['Haines', 'Ortega', 'Bishop', 'Kowalski', 'Reyes', 'Doyle', 'Fitch', 'Mabry', 'Quinn', 'Sato', 'Tully', 'Wade', 'Yates', 'Booker', 'Crane', 'Delgado', 'Ennis', 'Graves', 'Holt', 'Lyle'];
export const NICKS = ['Smokes', 'Deacon', 'Tiny', 'Spider', 'Lucky', 'Preacher', 'Cuffs', 'Shy', 'Domino', 'Mouse', 'Two-Step', 'Rooster'];
export const GUARD_NAMES = ['Ofc. Brandt', 'Ofc. Mercer', 'Ofc. Huang', 'Ofc. Lacey', 'Ofc. Dorsey', 'Ofc. Fenn', 'Ofc. Kaplan', 'Ofc. Ruiz'];

export const INMATE_BARKS = [
  'Keep your head down, fish.', 'Food\'s worse than yesterday. Didn\'t think it could be.', 'You hear the boat last night?',
  'Got a cigarette?', 'Rourke\'s in a mood.', 'Three more years. Three.', 'Don\'t stand there.', 'Pell\'s alright. For a screw.',
  'Somebody took my socks again.', 'Moss knows things. Ask him.', 'Yard\'s the only place I can breathe.', 'Tide\'s up. Smell it?',
  'This fucking place.', 'Who shit in the shower drain? Who does that?', 'Somebody\'s getting cut tonight. I can feel it.',
];
export const GUARD_BARKS = ['Move along.', 'Keep it moving.', 'Eyes front.', 'Don\'t make me write you up.', 'Where are you supposed to be?', 'Hands where I can see them.', 'Move your ass.', 'Something funny, shitbird?'];
