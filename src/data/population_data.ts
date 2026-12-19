// Greywater — data for the wider population (Block B, turnover, extra officers). Pure data.
// The original pools in characters.ts are left untouched on purpose: Block A's generic inmates are
// drawn from them with the save's seed, and changing them would rename everybody in old saves.
import { GUARD_PROFILES } from './factions';

export const FIRST2 = [
  'Marcus', 'Dale', 'Ray', 'Luis', 'Terrence', 'Sam', 'Earl', 'Andre', 'Cody', 'Wes', 'Omar', 'Pete', 'Glenn', 'Hector', 'Ike', 'Nate', 'Rudy', 'Shawn',
  'Tomas', 'Abe', 'Curtis', 'Benny', 'Lou', 'Darnell', 'Floyd', 'Jesse', 'Malik', 'Ronnie', 'Virgil', 'Arturo', 'Bobby', 'Clint', 'Desmond', 'Eli', 'Frankie',
  'Gus', 'Harlan', 'Ivan', 'Jamal', 'Kenny', 'Lonnie', 'Manny', 'Nico', 'Otis', 'Percy', 'Quentin', 'Reggie', 'Stan', 'Tyrell', 'Ulises', 'Vern', 'Walt',
  'Xavier', 'Yusuf', 'Zeke', 'Alonzo', 'Boyd', 'Cecil', 'Dwayne', 'Emilio', 'Ferris', 'Garland', 'Hollis', 'Isaiah', 'Jody', 'Kurt', 'Lyle', 'Mickey', 'Ned',
  'Orlando', 'Pablo', 'Royce', 'Silas', 'Thad', 'Uriel', 'Vince', 'Wendell', 'Augie', 'Buck', 'Chester', 'Deshawn', 'Elroy', 'Fermin', 'Gil', 'Hank', 'Jimmy',
  'Kwame', 'Leon', 'Mateo', 'Nolan', 'Oscar', 'Rafael', 'Sonny', 'Travis', 'Vic', 'Wyatt', 'Ezra', 'Calvin', 'Duane', 'Lamar', 'Mitch', 'Russ', 'Sal', 'Tito',
];
export const LAST2 = [
  'Haines', 'Ortega', 'Bishop', 'Kowalski', 'Reyes', 'Doyle', 'Fitch', 'Mabry', 'Quinn', 'Sato', 'Tully', 'Wade', 'Yates', 'Booker', 'Crane', 'Delgado', 'Ennis',
  'Graves', 'Holt', 'Abernathy', 'Baptiste', 'Cassidy', 'Dunleavy', 'Echols', 'Farrow', 'Gaines', 'Hargrove', 'Ibarra', 'Jessup', 'Kincaid', 'Larkin', 'Mendez',
  'Novak', 'Okafor', 'Pruitt', 'Quarles', 'Ramsey', 'Stroud', 'Tibbs', 'Underwood', 'Varga', 'Whitlock', 'Yeager', 'Zamora', 'Atwood', 'Bruno', 'Coffey',
  'Dacosta', 'Embry', 'Fontaine', 'Gentry', 'Hollins', 'Iverson', 'Jarrett', 'Kessler', 'Lomax', 'McBride', 'Nunez', 'Oakes', 'Pickett', 'Riordan', 'Sizemore',
  'Truax', 'Vance', 'Wallace', 'Xiong', 'Young', 'Zeller', 'Amos', 'Becker', 'Calhoun', 'Driscoll', 'Esposito', 'Flagg', 'Grady', 'Hutchins', 'Irwin', 'Judd',
  'Kaminski', 'Lusk', 'Marsh', 'Nyberg', 'Ozuna', 'Pena', 'Rourke', 'Shea', 'Toomey', 'Villalobos', 'Weems', 'Yoder',
].filter((n) => n !== 'Rourke' && n !== 'Vance' && n !== 'Okafor'); // no accidental namesakes of the staff
export const NICKS2 = [
  'Smokes', 'Deacon', 'Tiny', 'Spider', 'Lucky', 'Preacher', 'Cuffs', 'Shy', 'Domino', 'Mouse', 'Two-Step', 'Rooster', 'Slim', 'Bones', 'Tex', 'Junior', 'Pops',
  'Hambone', 'Sleepy', 'Chief', 'Gravy', 'Biscuit', 'Lefty', 'Hollywood', 'Book', 'Sarge', 'Moon', 'Ghost', 'Knuckles', 'Professor', 'Whisper', 'Catfish',
  'Bird', 'Sugar', 'Stretch', 'Zero', 'Diesel', 'Peaches', 'Scratch', 'Termite', 'Uncle', 'Rabbit', 'Boogie', 'Nickel', 'Saint', 'Ducky', 'Flaco', 'Goose',
];

/** Small personalities for generic inmates: a share of them talk to the yard in their own voice. */
export const PERSONAS: Record<string, string[]> = {
  talker: ['You know what my problem is? I trust people.', 'I was THIS close. This close.', 'Ask me about my case. Go on.', 'My cousin knows a guy on the ferry.', 'I\'m not even supposed to be here. Paperwork.', 'Public defender fell asleep. Twice. In my fucking trial.'],
  preacher: ['Repent, gentlemen. Or at least wash.', 'The Lord sees you. So does Rourke.', 'Psalm twenty-three, son. Every morning.', 'Blessed are the meek. They get the top bunk.'],
  hustler: ['Stamps, soups, smokes. Talk to me.', 'I got what you need. I always got what you need.', 'Two for one, today only.', 'Credit? Do I look like the Clerk?', 'Pills, pruno, porn. The three Ps, baby.'],
  vet: ['Twenty-two years. They\'ve changed the paint three times.', 'Used to be worse. Believe it or not.', 'Don\'t learn names, kid. Learn faces.', 'I remember when this was all one block.', '\'91 riot, they hung a screw off the C tier by his belt. Didn\'t kill him. Wish they had.'],
  joker: ['Knock knock. Nobody. It\'s solitary.', 'Warden walks into a bar. Bars. Get it?', 'I\'d escape but I\'d miss the food. Ha.', 'You hear the one about the guy who dug out with a spoon? Me neither.', 'What\'s the difference between Rourke and a bucket of shit? The bucket.'],
  quiet: ['...', 'Mm.', 'Leave it.', 'Not today.', 'Fuck off.'],
  homesick: ['My girl\'s birthday Friday.', 'You can see the mainland from the yard if it\'s clear.', 'Mama sends cornbread. The screws eat it at the gate. Fat motherfuckers.', 'Three hundred and nine days.'],
  fitness: ['Two hundred push-ups. Every day.', 'Body\'s the only thing they can\'t take.', 'You call that a rep?', 'Yard\'s my gym. Cell\'s my sauna.'],
};

export const DEATH_BARKS = ['He\'s not breathing!', 'Get a screw! Get somebody!', 'Back up, back up, give him air.', 'Oh hell. Oh hell.', 'Don\'t touch him, man.', 'Somebody call it!', 'Jesus Christ, his head — his fucking head—', 'There\'s so much blood, man. Where\'s it all coming from?'];
export const GUARD_DOWN_BARKS = ['Man down! Medical!', 'Everybody back! Against the wall!', 'Clear it! Nobody move!', 'Control, I need medical.'];
export const MOURN_BARKS = ['He was alright. He was alright.', 'Somebody should tell his mother.', 'Not like that. Nobody should go like that.', 'I owed him a soup.', 'Same bunk six years.', 'Whoever did him, I\'m gonna find out. And then I\'m gonna do life.'];
export const MEMORIAL_BARKS = ['Sol cut another notch on the shed door last night.', 'We count the living. We count the dead too.', 'One more on the tally. Say his name.', 'Every day is a day. He ran out of them.'];
export const RETURN_BARKS = ['Look who\'s back.', 'Couldn\'t stay away, huh?', 'Told you he\'d be back. Pay up.', 'Welcome home, man.', 'Revolving door.', 'Dumb motherfucker. Welcome back.'];
export const RETURNEE_LINES = ['Missed me?', 'Don\'t say it.', 'Lasted four months. Four.', 'Same bunk open? No? Figures.'];
export const GOODBYE_LINES = ['That\'s it. That\'s the time.', 'Don\'t wait up, fellas.', 'Tell the kitchen I said nothing nice.', 'I\'m not coming back. I mean it this time.', 'Somebody take my soups.'];
export const FAREWELL_BARKS = ['Don\'t come back, man.', 'Go home.', 'See you in six months.', 'Lucky bastard.', 'Get some pussy for me! ...Kidding. Go see your kids.'];
export const ARRIVAL_LINES = ['...Which block?', 'Where do I go?', 'Nobody said it\'d smell like this.', 'This is a mistake.', 'Oh, fuck me.'];

// Seven officers added for Blocks B, C, D and the bigger yard. Profiles follow the existing mix:
// some take a bribe, some are straight, some are cruel. `night` = round the clock on his block.
export const EXTRA_GUARDS = [
  { name: 'Ofc. Kaplan', role: 'Block B day officer', night: false },
  { name: 'Ofc. Ruiz', role: 'Gate, intake and hall', night: false },
  { name: 'Ofc. Vance', role: 'Yard south and the walks', night: false },
  { name: 'Ofc. Sutter', role: 'Block B, nights and days', night: true },
  { name: 'Ofc. Haskell', role: 'Block C, nights and days', night: true },
  { name: 'Ofc. Merritt', role: 'Block D, nights and days', night: true },
  { name: 'Ofc. Lynch', role: 'The spine and Block D, days', night: false },
];
Object.assign(GUARD_PROFILES, {
  'Ofc. Kaplan': { disp: 'corruptible', wants: 'both', greed: 0.9, quirk: 'Runs Block B like a corner store. Everything has a price; most prices are reasonable.', rumour: 'Kaplan on B? Leave something on the desk at count and see what happens. Soups, smokes, cash — he\'s not picky.' },
  'Ofc. Ruiz': { disp: 'honest', wants: 'money', greed: 1, quirk: 'Gate and intake. Checks every name twice and every bag three times.', rumour: 'Ruiz at the gate? Forget it. She counted the ferry rope once.' },
  'Ofc. Vance': { disp: 'sadistic', wants: 'money', greed: 1.2, quirk: 'Walks the south fence with a baton he taps on everything. Likes a man who flinches. Lets Lyle Kroll preach at the fence and never once tells him to move along.', rumour: 'Vance walks the back of the yard. Don\'t flinch when he taps the fence. He likes it when you flinch. And he don\'t touch the Nazi. Ask yourself why.' },
  'Ofc. Sutter': { disp: 'honest', wants: 'money', greed: 1, quirk: 'Block B\'s night man. Reads westerns at the desk and hears everything anyway.', rumour: 'Sutter\'s straight, but he\'s slow on nights. Reads those cowboy books.' },
  'Ofc. Haskell': { disp: 'corruptible', wants: 'cigs', greed: 1.1, quirk: 'Lives on Block C more than he lives at home. Chain-smokes other people\'s cigarettes and calls it a tax.', rumour: 'Haskell on C smokes three packs a shift and buys none of them. Keep him in smokes and your door sticks open a minute after count.' },
  'Ofc. Merritt': { disp: 'honest', wants: 'money', greed: 1, quirk: 'Block D. Ex-Navy. Counts heads twice, folds his newspaper into squares, never raises his voice and never misses a thing.', rumour: 'Merritt doesn\'t take, doesn\'t talk, doesn\'t sleep. D\'s the quietest block on the island and that\'s why.' },
  'Ofc. Lynch': { disp: 'sadistic', wants: 'money', greed: 1.3, quirk: 'Walks the spine like he owns it. Makes men stand facing the wall till their legs shake, then asks what they\'re looking at. Has a word for every race in the building and uses all of them before lunch.', rumour: 'Lynch works the spine. If he tells you to face the wall, face the fucking wall and don\'t turn round till he\'s gone. He\'ll call you every name in the book — let him. Man who answers back goes down the stairs face-first. Cash shuts him up. Sometimes.' },
});
