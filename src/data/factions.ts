// Greywater — factions, guard dispositions, rumours and mail. Pure data; logic lives in src/game/underworld.ts.

export type FID = 'table' | 'pier' | 'count';
export const FIDS: FID[] = ['table', 'pier', 'count'];

type Pt = [number, number];
export interface FactionDef {
  id: FID; name: string; short: string; accent: string; leader: string; leaderName: string;
  initials: string; tattoo: string;
  creed: string; blurb: string; offers: string[]; initiation: string; joinNeed: number;
  turfName: { yard: string; free: string; canteen: string };
  turf: { yard: Pt[]; free: Pt[]; canteen: Pt[] };
  rivals: FID[];
  barks: { ambient: string[]; friendly: string[]; cold: string[]; hostile: string[]; member: string[] };
}

export const FACTIONS: Record<FID, FactionDef> = {
  table: {
    id: 'table', name: 'The Northside Syndicate', short: 'the Syndicate', accent: '#b8322a', leader: 'viktor', leaderName: 'Viktor Sorel',
    initials: 'NSS', tattoo: 'A black spade on the forearm with NSS underneath. Old-school ink, done slow and done right — Viktor won\'t have scratchy work on his men.',
    creed: '"Order is cheaper than war."',
    blurb: 'Viktor\'s crew. Older, patient, profitable. They run the cigarette supply, the card table and most of the debts in Greywater. Business goes through Felix "Clerk" Rennick — Viktor doesn\'t handle small money.',
    offers: ['A line of credit with the Clerk (loans, with interest)', 'Fair prices on the Syndicate market (members −20%)', 'Steady errands that pay in cash', 'Nobody touches a man who runs with the Syndicate'],
    initiation: 'Hold a parcel for the Clerk for two nights without losing it to a frisk or a shakedown. Then bring it back.',
    joinNeed: 25,
    turfName: { yard: 'the weight benches', free: 'the card table in the Canteen', canteen: 'the north-west table' },
    turf: {
      yard: [[27, 48], [29, 48], [31, 48], [33, 48], [28, 50], [31, 50]],
      free: [[45, 11], [46, 11], [47, 11], [45, 13], [46, 13], [47, 13]],
      canteen: [[45, 11], [46, 11], [47, 11], [45, 13], [46, 13], [47, 13]],
    },
    rivals: ['pier'],
    barks: {
      ambient: ['Rent\'s due Friday. It\'s always Friday.', 'Viktor doesn\'t like noise. So we\'re quiet.', 'You want something, ask the Clerk. Not me.', 'Order is cheaper than war. He\'s usually right.', 'Dock kids think this is a playground. Playgrounds got sharp edges.', 'Everything\'s for sale. Nothing\'s free.', 'Guy on C missed Friday. Now he\'s missing a finger. Math.'],
      friendly: ['Viktor mentioned you. The good way.', 'Card table\'s open if you want a game tonight.', 'You\'re alright. Pay on time, that\'s all anybody wants.'],
      cold: ['Keep walking.', 'You\'re standing in our sun.', 'We\'re not open. Not for you.', 'See the spade on the wall? Walk around it.'],
      hostile: ['Your account\'s overdrawn, friend.', 'Brick knows your cell number.', 'You owe. Everybody knows you owe.', 'Sleep light, motherfucker.'],
      member: ['Clerk\'s been asking after you.', 'Good to have you in the Syndicate.', 'Pockets clean, head down. That\'s the job.'],
    },
  },
  pier: {
    id: 'pier', name: 'The Dock Boys', short: 'the Dock Boys', accent: '#e8812c', leader: 'gaff', leaderName: 'Cole "Gaff" Mattingly',
    initials: 'DB', tattoo: 'An anchor with a 9 through the shank, on the neck where everybody can see it. DB across the knuckles if you\'ve put in work.',
    creed: '"Nobody gave us anything."',
    blurb: 'Harbour kids from the Ninth Street docks, wearing strips cut from a dock worker\'s safety vest. Young, loud, fast with their hands, and tired of paying Viktor\'s prices. They tax new fish, fence stolen goods and want the yard by summer.',
    offers: ['A crew that answers a hit with a hit', 'The dock market: stolen tools and hooch, no questions', 'Rival Syndicate men won\'t hassle you alone', 'Work that pays in cartons — if you\'ll get your hands dirty'],
    initiation: 'Put a Syndicate man on the ground in the yard, where people can see it.',
    joinNeed: 20,
    turfName: { yard: 'the basketball court', free: 'the east end of the block', canteen: 'the south-east table' },
    turf: {
      yard: [[64, 48], [67, 49], [70, 48], [66, 52], [71, 52], [68, 50]],
      free: [[31, 16], [33, 16], [35, 16], [32, 15], [34, 17], [36, 15]],
      canteen: [[53, 17], [54, 17], [55, 17], [53, 19], [54, 19], [55, 19]],
    },
    rivals: ['table'],
    barks: {
      ambient: ['The landlord\'s getting old.', 'Nobody gave us shit.', 'Smell that? Low tide. Smells like home.', 'Gaff says the yard\'s ours by summer.', 'Fish are biting today.', 'Viktor charges what he wants because nobody says no.', 'Fuck the landlord. Fuck his spade. Fuck his fat-ass bodyguard.'],
      friendly: ['You\'re alright, for a fish.', 'The Docks got your back. Don\'t make us regret it.', 'Gaff likes you. That\'s rare. Enjoy it.'],
      cold: ['The fuck are you looking at?', 'This end of the yard\'s spoken for.', 'Tax day\'s coming, fish.'],
      hostile: ['You\'re gonna get wet.', 'Gaff knows your name now. Congratulations.', 'Walk faster, bitch.', 'DB9 runs this court. Read the wall.', 'I\'ma open you up like a fish, fish.'],
      member: ['Gaff wants to see you.', 'Orange suits you.', 'Dock Boys. Say it like you mean it.'],
    },
  },
  count: {
    id: 'count', name: 'The Old Heads', short: 'the Old Heads', accent: '#5f9e4f', leader: 'sol', leaderName: 'Solomon "Brother Sol" Fairley',
    initials: 'OH', tattoo: 'Tally marks on the inside of the forearm, one bundle of five for every year inside. They don\'t tag walls. They count.',
    creed: '"Every day is a day. Count them right."',
    blurb: 'Lifers and long-timers who keep the yard garden and the peace. Green garden twine on the wrist. They don\'t sell anything and they don\'t start anything, but they finish things, and both other crews know it.',
    offers: ['Protection: the old men step in when someone comes for you', 'Brother Sol can mediate a debt or a grudge', 'Quiet: hassle drops off, mornings feel lighter', 'Nothing to sell — but they hear everything'],
    initiation: 'Keep your hands clean for three straight days — every roll call, no infractions, no fights. Then go see Sol.',
    joinNeed: 15,
    turfName: { yard: 'the vegetable garden', free: 'the Library', canteen: 'the middle table' },
    turf: {
      yard: [[26, 54], [29, 54], [32, 55], [24, 56], [30, 58], [27, 58]],
      free: [[39, 31], [42, 31], [41, 33], [38, 33], [40, 35]],
      canteen: [[49, 14], [50, 14], [51, 14], [49, 16], [50, 16], [51, 16]],
    },
    rivals: [],
    barks: {
      ambient: ['Every day is a day.', 'Tomatoes are coming in.', 'Sit down a minute. The yard\'ll still be there.', 'Anger\'s a young man\'s luxury.', 'Sol and Moss have been playing the same chess game since \'04.', 'Day eleven thousand and something. Who\'s counting? We are.', 'Kroll\'s at the fence again. Let him bark. Old dogs die barking.'],
      friendly: ['Brother Sol asked after you.', 'You\'re keeping clean. It shows.', 'Come by the garden. There\'s always weeding.'],
      cold: ['We don\'t need trouble, son.', 'Walk on.', 'Not today.'],
      hostile: ['You brought trouble to the garden.', 'We don\'t sit with men who talk to screws.', 'Walk on, son, before these old hands remember what they used to do.'],
      member: ['Morning, brother.', 'Count your days. Nobody else\'s.', 'Sol saved you a tomato.', 'Show me your arm in five years. Then we\'ll talk.'],
    },
  },
};

export const SNITCH_BARKS = ['Rat.', 'Careful what you say near that one.', 'Heard you\'ve been talking to the screws.', 'Squeak.', 'Somebody\'s been writing letters to the guard room.', 'Snitches get stitches, motherfucker.', 'Fucking rat.'];
export const NEW_FISH_BARKS = ['Fresh meat.', 'Look at him. Shaking.', 'Fish on the line!', 'Give it a week.', 'Ten bucks says he cries tonight.'];
export const BRAWL_BARKS = ['Get him!', 'You don\'t walk on our side!', 'Stay down!', 'That\'s for Tuesday!', 'Come on then!', 'Stomp his fucking head!', 'Stay down, bitch!', 'Get his eyes! Get his eyes!'];

// ───────────────────────── guards ─────────────────────────
export type Disposition = 'honest' | 'corruptible' | 'sadistic';
export interface GuardProfile { disp: Disposition; wants: 'cigs' | 'money' | 'both'; greed: number; quirk: string; rumour: string; schemer?: boolean }
export const GUARD_PROFILES: Record<string, GuardProfile> = {
  'Ofc. Brandt': { disp: 'corruptible', wants: 'cigs', greed: 1, quirk: 'Six years from a pension and counting it in cartons. Takes cigarettes, not cash — cash leaves a trail.', rumour: 'Brandt? Leave a pack on the rail and he forgets your face for the afternoon. Smokes only. He doesn\'t touch cash.' },
  'Ofc. Mercer': { disp: 'sadistic', wants: 'money', greed: 1.4, quirk: 'Picks on the quiet ones, the sad ones, the ones who won\'t complain. Takes bribes when he feels like it and writes you up when he feels like that. Keeps a sap in his sock for the ones who do complain.', rumour: 'Stay off Mercer\'s walk when you\'re having a bad day. He can smell it. He likes it. Broke a man\'s hand in a door last Easter and called it an accident three times, smiling.' },
  'Ofc. Huang': { disp: 'honest', wants: 'money', greed: 1, quirk: 'By the book, and he\'s read the book twice. Can\'t be bought. Can be told things.', rumour: 'Don\'t even try Huang. Man reported his own cousin for parking in the warden\'s spot.' },
  'Ofc. Lacey': { disp: 'corruptible', wants: 'money', greed: 1.3, quirk: 'Owes a bookie on the mainland. Wants cash, and lots of it.', rumour: 'Lacey\'s into a bookie for real money. Cash talks to Lacey. Smokes don\'t pay a bookie.' },
  'Ofc. Dorsey': { disp: 'corruptible', wants: 'both', greed: 0.8, quirk: 'Would rather take a bribe than fill in a form. Cheap, lazy, and therefore reliable.', rumour: 'Dorsey\'ll take anything to get out of paperwork. I gave him half a sandwich once. Worked.' },
  'Ofc. Fenn': { disp: 'honest', wants: 'money', greed: 1, quirk: 'New. Nervous. Writes everything down in a little notebook. Bribing Fenn means bribing the notebook.', rumour: 'Fenn\'s new. Writes everything down. You bribe Fenn, you\'re bribing his notebook too.' },
  'Hal Rourke': { disp: 'sadistic', wants: 'money', greed: 9, schemer: true, quirk: 'Keeps a list. Signs out the night transfers. Calls the Black inmates "boy" and the Latino ones by whatever word he feels like that day. Cannot be bought by you — someone already owns him.', rumour: 'Rourke? Rourke\'s already bought. Not by anybody in here. And he don\'t like your kind, whatever your kind is. He don\'t like anybody\'s kind but his.' },
  'Dana Pell': { disp: 'honest', wants: 'money', greed: 1, quirk: 'Says please. Means it. Offer her money and you lose her.', rumour: 'Pell\'s straight. Don\'t insult her. She\'s the only one who\'ll listen when it matters.' },
};

export const SADIST_LINES = ['Did I say you could look at me, boy?', 'Something funny, inmate? Smile again. I\'ll fix your teeth for free.', 'Arms out. Because I said so. Because I can.', 'You look tired. Want me to give you a reason?', 'Wall. Now. Nose on the paint.', 'Back home I\'d run your kind off my road. In here they pay me for it.', 'Go on. Swing. Make my fucking week.'];
export const SADIST_REPLIES = ['...Yes, sir.', 'Nothing funny, sir.', '(stares at the floor)', 'Just walking, Officer.', '(says nothing; his jaw works)'];

// ───────────────────────── rumours from ordinary inmates ─────────────────────────
export const LORE_RUMOURS = [
  'The Syndicate and the Dock Boys have been circling each other since Gaff got here. Somebody bleeds by summer.',
  'Clerk lends money. Twenty percent a week. Don\'t miss Friday. Brick collects Saturdays, and Brick doesn\'t take checks. He takes thumbs.',
  'The old men in the garden? Leave them be. Last guy who stepped on Sol\'s tomatoes ate through a straw for a month.',
  'Gaff\'s boys tax the new fish. Two packs a week. Some pay. Some don\'t, once. Then they pay with interest and a busted eye socket.',
  'Card game at the Canteen after dinner. Table runs it. It\'s straight — Viktor says crooked games are bad for business.',
  'Supply drops come over the south fence sometimes. Whoever gets there first, gets it.',
  'They toss the block when Rourke\'s bored. Keep your desk boring.',
  'Old man Kroll by the fence? Nazi. Killed a Black kid with a tire iron back in \'94. Nobody\'ll sit with him — not even the Syndicate will take his money. Vance lets him run his mouth, though. Think about that.',
  'Lynch and Vance are the ones to watch. Lynch\'ll call you every name your mama warned you about, then write you up when you answer.',
];

// ───────────────────────── mail & visits ─────────────────────────
export const LETTERS: Record<string, { from: string; lines: string[]; mood: number; money?: number }[]> = {
  accountant: [
    { from: 'Ruth (your sister)', mood: 10, lines: ['The lawyer says the appeal "has merit," which he says the way a doctor says "interesting." Mom asks about you every Sunday. I tell her you\'re reading a lot. Are you?', 'I put twenty dollars on your commissary. Don\'t argue. — R.'], money: 20 },
    { from: 'D. Okonjo (former colleague)', mood: 6, lines: ['I shouldn\'t be writing this. They told us not to. But I looked at the Meridian invoices again after you left, and you were right. The numbers don\'t add up. I\'m keeping copies.', 'Burn this. Or don\'t. I don\'t know the rules in there. — D.'] },
    { from: 'Ruth (your sister)', mood: -6, lines: ['Mom had a fall. She\'s alright, mostly. She keeps asking when you\'re coming home and I keep saying "soon" like it\'s a number.', 'Write to her. Just a few lines. She reads them twice.'] },
  ],
  driver: [
    { from: 'Mom', mood: 10, lines: ['Your brother got the job at the garage. He says to tell you he\'s keeping your toolbox oiled. I made your soup on Sunday by accident. Habit.', 'Eat. I know the food is bad. Eat anyway. — Mom'] },
    { from: 'Tasha', mood: -8, lines: ['Ray and the others are back in town. Driving new cars. They asked if you were "keeping quiet." I said you were. I hope that was right.', 'I\'m sorry. I didn\'t know who else to tell.'] },
    { from: 'Danny (your brother)', mood: 8, lines: ['Fixed the Chevy\'s transmission myself. Took four days and I cried once, don\'t tell anyone. It runs. It\'ll be ready when you are.', 'Put ten on your account. It\'s all I had. — D.'], money: 10 },
  ],
  brawler: [
    { from: 'Nadia (your sister)', mood: 12, lines: ['I started the night classes. Nursing. You\'d laugh, I faint at blood. I\'m getting better at it.', 'I think about that night all the time. Not the bad part. The part where you were there. — N.'] },
    { from: 'Nadia (your sister)', mood: -6, lines: ['He got out of the hospital. He walks with a cane now. I saw him at the bus stop and he looked away first.', 'I don\'t know how I feel about that. I wanted you to know anyway.'] },
    { from: 'Coach Dimas', mood: 8, lines: ['The gym\'s still here. Your gloves are still on the hook. Nobody\'s allowed to touch them, I\'ve made that very clear.', 'Do your push-ups. Keep your hands down unless you need them up. — D.'], money: 15 },
  ],
  grifter: [
    { from: 'Celeste (your ex-wife)', mood: -4, lines: ['The bank sent another man asking questions. I told him you sold me a bridge too. He didn\'t think it was funny. I thought it was a little funny.', 'Don\'t write back unless you mean it.'] },
    { from: '"A friend"', mood: 8, lines: ['Some of us remember who kept their mouth shut. There\'s a little something in your account. Don\'t look for a return address.', '— F.'], money: 30 },
    { from: 'Mom', mood: 10, lines: ['Father Ocampo asked about you at Mass. I told him you were in Europe. You\'re in Europe, if anybody asks.', 'I love you, you idiot. — Mom'] },
  ],
};
export const VISITORS: Record<string, { who: string; lines: string[]; gift: string }> = {
  accountant: { who: 'Ruth, your sister', gift: 'meds', lines: ['Ruth sits down on the other side of the glass and puts her hand flat against it before she says anything.', '"You look thin. You look — never mind how you look." She talks about Mom, the appeal, the dog. Forty minutes goes like four.'] },
  driver: { who: 'your mother', gift: 'cigs', lines: ['Your mother has dressed up for this. Her good coat. Lipstick. She smiles the whole time like it\'s a test she can pass.', '"Danny says hello. The car is ready. Everything is ready," she says, and for a second you believe her.'] },
  brawler: { who: 'Nadia, your sister', gift: 'meds', lines: ['Nadia\'s wearing scrubs — she came straight from class. She shows you her name badge like a report card.', '"Don\'t get in fights," she says. Then: "Unless you have to." Then she laughs, and so do you.'] },
  grifter: { who: 'Celeste', gift: 'cigs', lines: ['Celeste didn\'t have to come. She makes sure you know that within the first minute.', 'Then she tells you a long, filthy joke about a bank manager, and you laugh so hard the guard taps the glass.'] },
};

// Generic dialogue lines for gang members who aren't leaders
export const MEMBER_TALK: Record<FID, { warm: string[]; neutral: string[]; cold: string[] }> = {
  table: {
    warm: ['Clerk says you\'re good for it. That\'s high praise from the Clerk.', 'Game tonight after dinner. Bring money, not opinions.', 'Viktor remembers favours. Both kinds.'],
    neutral: ['You want something, you talk to Clerk. Cell Ten. He\'s usually in the Canteen.', 'We\'re businessmen. Be good for business and we\'re friends.', 'Sit at the card table sometime. Straight game. Viktor insists.'],
    cold: ['We\'ve got nothing to talk about.', 'Your name came up. Not in a good way.', 'Walk on before Brick notices you.'],
  },
  pier: {
    warm: ['Dock Boys got you. Anybody leans on you, you say "Ninth Street."', 'Gaff\'s got plans. Big ones. Stick around.', 'You see that landlord on the weights? Not for long.'],
    neutral: ['You want in, you talk to Gaff. Court\'s ours at yard time.', 'Everybody pays somebody in here. Might as well be us.', 'We fence anything. Tools, pills, your grandma\'s teeth.'],
    cold: ['Beat it, fish.', 'You\'re in the wrong end of the yard.', 'Something you want? No? Then go.'],
  },
  count: {
    warm: ['Sol speaks well of you. He doesn\'t speak well of many.', 'Weeding\'s good for the hands. And the head.', 'You keep your days clean, the days get shorter. That\'s not a saying. It\'s math.'],
    neutral: ['Brother Sol\'s in the garden at yard time, the library after supper.', 'We don\'t sell nothing. We don\'t start nothing.', 'Thirty-one years. Ask me what I miss. Go on. Rain. I miss rain on a car roof.'],
    cold: ['We\'re not interested, son.', 'Find another bench.', 'Not today.'],
  },
};
