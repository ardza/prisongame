import type { Appearance } from '../render/people';

export interface NamedNPC {
  key: string; name: string; nick?: string; title: string; kind: 'inmate' | 'guard' | 'staff';
  ap: Appearance; cell?: number; job?: string; bio: string;
  /** where they like to be during free periods (spot name) */
  haunt?: string; post?: { x: number; y: number }; speed?: number;
}

export const NAMED: NamedNPC[] = [
  { key: 'jonah', name: 'Jonah Pryor', nick: 'Kid', title: 'Your cellmate', kind: 'inmate', cell: 3, haunt: 'blockFloor',
    bio: '19. Boosted one car too many. Talks too fast when he\'s scared, which is always. Draws birds on the cell wall.',
    ap: { skin: '#e8b994', hairStyle: 3, hairColor: '#a0693a', facial: 0, build: 0, mark: 3, outfit: 'inmate', number: '40917' } },
  { key: 'moss', name: 'Augustus Mosley', nick: 'Moss', title: 'Librarian, lifer', kind: 'inmate', cell: 1, job: 'library', haunt: 'library',
    bio: '68. Thirty-nine years inside. Knows every pipe, every guard, every lie Greywater ever told. Moves slow. Thinks fast.',
    ap: { skin: '#5e3b25', hairStyle: 0, hairColor: '#e9e4da', facial: 2, build: 1, mark: 4, outfit: 'inmate', number: '07731' }, speed: 45 },
  { key: 'wrench', name: 'Teodoro Alvarez', nick: 'Wrench', title: 'Workshop fixer', kind: 'inmate', cell: 5, job: 'workshop', haunt: 'workshop',
    bio: 'Mechanic. Can make a radio out of a toaster and a toaster out of a radio. Laughs at his own jokes before he finishes them.',
    ap: { skin: '#b07a4f', hairStyle: 2, hairColor: '#141210', facial: 3, build: 2, mark: 0, outfit: 'inmate', number: '31158' } },
  { key: 'viktor', name: 'Viktor Sorel', title: 'Runs the yard', kind: 'inmate', cell: 11, haunt: 'weights',
    bio: 'Quiet. Polite. Owns half the contraband in Greywater and most of the people. Never raises his voice; never needs to.',
    ap: { skin: '#f3d2b3', hairStyle: 7, hairColor: '#8d8d8d', facial: 1, build: 3, mark: 2, outfit: 'inmate', number: '11002' } },
  { key: 'brick', name: 'Dmitri Kask', nick: 'Brick', title: 'Viktor\'s muscle', kind: 'inmate', cell: 10, haunt: 'weights',
    bio: 'Big. Loyal. Not much else going on upstairs.',
    ap: { skin: '#e8b994', hairStyle: 6, hairColor: '#3b2516', facial: 2, build: 3, mark: 1, outfit: 'inmate', number: '11871' } },
  { key: 'pell', name: 'Dana Pell', title: 'Corrections Officer', kind: 'guard', post: { x: 50, y: 24 },
    bio: 'Two years on the job. Still says "please". Still looks people in the eye. Greywater hasn\'t finished with her yet.',
    ap: { skin: '#d29b6c', hairStyle: 5, hairColor: '#141210', facial: 0, build: 0, mark: 0, outfit: 'guard' } },
  { key: 'rourke', name: 'Hal Rourke', title: 'Captain of the Guard', kind: 'guard', speed: 80,
    bio: 'Twenty-two years at Greywater. Believes in order the way some men believe in God. Keeps a list.',
    ap: { skin: '#f3d2b3', hairStyle: 0, hairColor: '#b33a1e', facial: 3, build: 2, mark: 1, outfit: 'captain' } },
  { key: 'calloway', name: 'Ezra Calloway', title: 'Warden', kind: 'staff', post: { x: 79, y: 14 },
    bio: 'Soft-spoken. Quotes scripture and shipping law. Greywater\'s numbers have never looked better.',
    ap: { skin: '#f3d2b3', hairStyle: 2, hairColor: '#8d8d8d', facial: 0, build: 1, mark: 4, outfit: 'warden' }, speed: 55 },
  { key: 'okafor', name: 'Ines Okafor', title: 'Prison Nurse', kind: 'staff', post: { x: 51, y: 36 },
    bio: 'Sews people up and doesn\'t ask how. Keeps copies of everything she signs.',
    ap: { skin: '#5e3b25', hairStyle: 8, hairColor: '#141210', facial: 0, build: 1, mark: 0, outfit: 'nurse' } },
];

export const FIRST = ['Marcus', 'Dale', 'Ray', 'Luis', 'Terrence', 'Sam', 'Earl', 'Victor', 'Andre', 'Cody', 'Wes', 'Omar', 'Pete', 'Glenn', 'Hector', 'Ike', 'Nate', 'Rudy', 'Shawn', 'Tomas', 'Abe', 'Curtis', 'Benny', 'Lou'];
export const LAST = ['Haines', 'Ortega', 'Bishop', 'Kowalski', 'Reyes', 'Doyle', 'Fitch', 'Mabry', 'Quinn', 'Sato', 'Tully', 'Wade', 'Yates', 'Booker', 'Crane', 'Delgado', 'Ennis', 'Graves', 'Holt', 'Lyle'];
export const NICKS = ['Smokes', 'Deacon', 'Tiny', 'Spider', 'Lucky', 'Preacher', 'Cuffs', 'Shy', 'Domino', 'Mouse', 'Two-Step', 'Rooster'];
export const GUARD_NAMES = ['Ofc. Brandt', 'Ofc. Mercer', 'Ofc. Huang', 'Ofc. Lacey', 'Ofc. Dorsey', 'Ofc. Fenn', 'Ofc. Kaplan', 'Ofc. Ruiz'];

export const INMATE_BARKS = [
  'Keep your head down, fish.', 'Food\'s worse than yesterday. Didn\'t think it could be.', 'You hear the boat last night?',
  'Got a cigarette?', 'Rourke\'s in a mood.', 'Three more years. Three.', 'Don\'t stand there.', 'Pell\'s alright. For a screw.',
  'Somebody took my socks again.', 'Moss knows things. Ask him.', 'Yard\'s the only place I can breathe.', 'Tide\'s up. Smell it?',
];
export const GUARD_BARKS = ['Move along.', 'Keep it moving.', 'Eyes front.', 'Don\'t make me write you up.', 'Where are you supposed to be?', 'Hands where I can see them.'];
