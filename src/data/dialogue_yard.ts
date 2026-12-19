// Greywater — yard writing: court talk, crowd noise, trash talk, the betting book, and the pecking order
// (respect, the wolves who claim weak men, and the men the player claims). Lines are data; the systems live in
// src/game/hoops.ts and src/game/pecking.ts. Dialogue trees are registered into the shared DIALOGUE table at
// import time (keys: dutch, nickels, yd_rep, yd_mark, yd_punk) so the existing dialogue UI shows them.
//
// Tone: M-rated, profane, ugly and funny. Being "owned" is servitude and humiliation, never sex.
import type { Game } from '../game/game';
import { DIALOGUE, DOpt, DTree } from './dialogue';

/** possessive that reads right for names ending in s: Nickels' bunk, Dutch's bunk */
export const poss = (n: string) => (/s$/i.test(n) ? `${n}'` : `${n}'s`);
// ───────────────────────── basketball ─────────────────────────
export const COURT = {
  /** someone on court sees you walk up */
  invite: ['You got next, fish? Then get on.', 'We need one. You breathing? You\'re in.', 'You hoop or you just stand there looking pretty?', 'Court\'s Dock Boys\' court. Game\'s anybody\'s. Money\'s ours.', 'Get your ass on the court, we\'re a man short. Nico\'s in the hole again.'],
  /** an extra body peels off the fence to make up the numbers */
  fill: ['I got next. I always got next.', 'Move. I\'m playing.', 'Fine. Somebody hold my smokes.'],
  checkBall: ['Check.', 'Ball\'s in.', 'Let\'s go. Clock\'s running.', 'Shoot for it.'],
  make: ['Cash.', 'Wet.', 'Count it!', 'Ball don\'t lie.', 'Get that weak shit outta here.', 'In your eye!', 'In your fucking mouth!'],
  swish: ['Nothing but net!', 'Didn\'t even touch the iron.', 'Wet as the bay.', 'Pure!'],
  miss: ['Off the iron.', 'Rim\'s crooked. Rim\'s been crooked since \'98.', 'Damn it.', 'In and out. Story of my life.', 'Shit!'],
  brick: ['Brick!', 'That\'s a load-bearing brick.', 'You build walls in here or what?', 'Clank.'],
  airball: ['Air ball! AIR BALL!', 'That didn\'t hit nothing.', 'Seagull almost got that.'],
  contested: ['Hand in your face!', 'Not in my house.', 'Get that outta here!'],
  shotClock: ['Shoot the damn ball!', 'Shoot the fucking ball!', 'Time! Ball goes over.'],
  rebound: ['Board!', 'Mine.', 'Got it.'],
  pass: ['Here.', 'You\'re open — shoot it.', 'Ball!'],
  callForBall: ['Ball! Ball!', 'I\'m open!', 'Here! Here!'],
  /** said by NPC teammates when you miss */
  teamMiss: ['Keep shooting.', 'Next one.', 'Ball don\'t care. Shoot it.'],
};
export const CROWD = {
  make: ['Ohhh!', 'Count it!', 'There it is!', 'Buckets!', 'He can play!'],
  swish: ['WET!', 'Did you see that?!', 'Pay the man!', 'Nothing but the net!', 'Cold-blooded!'],
  miss: ['Brick!', 'Get him off the court!', 'Ha!', 'My grandma shoots better. She\'s dead.', 'Get that bum-ass shot outta here!'],
  airball: ['AIR BALL! AIR BALL!', 'Somebody call the tower, it\'s still up there!', 'HAHAHA!'],
  win: ['That\'s game!', 'Pay up, pay up!', 'Run it back!', 'Told you. Told you!', 'Pay the man, you cheap motherfuckers!'],
  bet: ['Five on the fish.', 'Two packs says he chokes.', 'Gaff\'s got the book. Put it on the book.', 'I\'ll take that action.'],
};
/** opener lines from an opponent, with the player's possible replies (pre-game trash talk) */
export const JAW = {
  open: ['Hope you shoot better than you look.', 'I\'m gonna put you in the dirt, fish.', 'Last new guy cried. Ask him. He\'s in the infirmary with his jaw wired.', 'Take your time. I got eight years.', 'Bring your money or bring your mama.', 'I\'m gonna dunk on you so hard your kids feel it.'],
  replies: [
    { id: 'quiet', text: 'Say nothing. Check the ball.', rep: 1, stand: 1 },
    { id: 'talk', text: '"Talk\'s cheap. Put it on the book."', rep: 2, stand: -1 },
    { id: 'disrespect', text: '"Tell Gaff his boys can\'t hoop. I\'ll wait."', rep: 4, stand: -5 },
  ],
};
export const BOOK = {
  intro: (book: string) => `${book} licks his thumb and opens a notebook held together with tape. "Book\'s open. Even money, the house takes a tenth off the top. You welsh, you swim."`,
  runItUp: ['You\'re getting cooked. Wanna double it, fish? Make it interesting?', 'Down like that? Run it up. Double. Unless you\'re scared.', 'I\'ll give you a chance to get it back. Double or nothing on the rest.'],
  hustled: ['Hold on. HOLD ON. You been sandbagging us, you sneaky fuck.', 'That\'s a hustle. That\'s a goddamn hustle.', 'You missed on purpose. Everybody saw it. Pay it back or bleed.'],
  welsh: ['You walking away from the book? From the BOOK?', 'Nobody welshes on Dock Boy money. Nobody.', 'Run, then. Island\'s only so big, and the showers are smaller.'],
  sore: ['Lucky. Lucky every fucking shot.', 'That money\'s cursed, fish.', 'Enjoy it. Spend it fast.'],
  pay: ['Pleasure.', 'Come back tomorrow. Bring more.', 'The book thanks you for your donation.'],
  cover: '(A wiry man pushes off the fence, chewing his cuticle.) "Easy, easy. Nobody needs to get wet. I\'ll cover the fish\'s marker. He pays me back, with a little on top. Two days." (He smiles at you. It doesn\'t go anywhere near his eyes.)',
};
/** post-game lines the player can say; effects applied in hoops.ts */
export const POSTGAME = {
  win: [
    { id: 'humble', text: '"Good run. Same time tomorrow."', rep: 1, stand: 3, fight: 0 },
    { id: 'talk', text: '"Write my name in the book. Big letters."', rep: 3, stand: -2, fight: 0.05 },
    { id: 'disrespect', text: '"Dock Boys? Dock bitches. Pay me."', rep: 5, stand: -8, fight: 0.3 },
  ],
  loss: [
    { id: 'humble', text: '"Run it back tomorrow."', rep: 0, stand: 2, fight: 0 },
    { id: 'excuse', text: '"Rim\'s bent. Everybody knows the rim\'s bent."', rep: -2, stand: 0, fight: 0 },
    { id: 'talk', text: '"You got lucky and you fucking know it."', rep: -1, stand: -2, fight: 0.1 },
  ],
};

// ───────────────────────── pecking order ─────────────────────────
export const RANKS = [
  { id: 'fish', name: 'Fish', min: 0, blurb: 'Fresh off the ferry. Everyone\'s still deciding what you\'re worth, and the cheapest answer is "nothing." Fish get taxed, tested and, if they fold, owned.' },
  { id: 'nobody', name: 'Nobody', min: 15, blurb: 'You\'ve been here long enough that nobody\'s curious. That\'s safer than being a fish. It\'s not safe.' },
  { id: 'solid', name: 'Solid', min: 35, blurb: 'You pay what you owe, you don\'t run your mouth, you don\'t fold. Men nod at you in the chow line.' },
  { id: 'respected', name: 'Respected', min: 60, blurb: 'People get out of your way without being asked. Shot-callers know your name and say it carefully.' },
  { id: 'feared', name: 'Feared', min: 85, blurb: 'Conversations stop when you walk in. Nobody tests you. Nobody tells you anything, either.' },
];

export interface PredatorDef { key: string; name: string; nick: string; cell: number; slot: number; rep: number; title: string; bio: string; build: number; claimHow: string }
export const PREDATORS: PredatorDef[] = [
  {
    key: 'dutch', name: 'Royce Hollander', nick: 'Dutch', cell: 4, slot: 0, rep: 72, build: 3, title: 'Wolf, no crew',
    bio: 'Six-four, soft-spoken, reading glasses on a string round his neck. Eleven years for what he calls "a misunderstanding with a crowbar." No crew and doesn\'t want one. He collects men nobody else has claimed, the way other men collect stamps, and he takes care of his collection.',
    claimHow: 'Lose fights in public, back down, pay every tax — and keep doing it while nobody stands behind you.',
  },
  {
    key: 'nickels', name: 'Lonnie Basco', nick: 'Nickels', cell: 9, slot: 1, rep: 48, build: 0, title: 'Paper wolf',
    bio: 'Wiry, never still, chews his cuticles to the blood. He doesn\'t fight for what he owns; he buys it. Nickels covers a desperate man\'s marker with a smile, and when the man can\'t pay it back, Nickels owns the man. "Interest is just rent on your dignity."',
    claimHow: 'Let him cover a debt you can\'t pay, then miss the deadline.',
  },
];

export const PECK_BARKS = {
  /** inmates mocking a player who is somebody's property */
  mockOwned: (o: string) => [`Look — ${poss(o)} laundry walks by itself.`, 'Fetch, boy.', `Hey punk, ${o} says his coffee's cold.`, 'Eyes on the floor, property.', `${o} let you out on your own? Brave.`, 'Somebody\'s pet got loose.', 'Make my bunk too while you\'re at it.'],
  /** said to a low-rep player by men who outrank him */
  dismiss: ['Move, fish.', 'You\'re in my light.', 'Nobody asked you.', 'Keep walking, nobody.', 'Fish smell. Smell that?', 'Get the fuck out my way.'],
  /** said to a player who outranks the speaker by a lot */
  defer: ['We\'re good. We\'re good.', 'After you.', 'Didn\'t see you there, man.', 'No problem here.', 'Respect.'],
  /** NPC-to-NPC pecking: a big man and a small one */
  bully: ['Move.', 'That\'s my spot, fish.', 'You owe me a soup. Don\'t forget.', 'Did I say you could sit?', 'Gimme that.', 'Look at me again, bitch. Do it.'],
  cower: ['Sorry. Sorry.', 'Yeah, yeah, okay.', 'I was just leaving.', '...Fine.'],
  /** a predator walking up to claim the player */
  predatorClose: { dutch: ['A word, son.', 'Don\'t walk off. It\'s rude.', 'Come here. I won\'t ask twice.'], nickels: ['Hey hey hey. My investment!', 'Where you going? We got paperwork.', 'Tick tock, fish.'] } as Record<string, string[]>,
  /** a punk acting as lookout */
  whistle: ['(whistles twice) Screw!', 'Heads up — guard!', 'Hsst! Blue shirt coming!', 'Cut it out, cut it out — screw!', 'Five-oh, five-oh!'],
};

/** the chores an owner hands out; ids are used by pecking.ts */
export const CHORES: Record<string, { text: (o: string) => string; done: (o: string) => string }> = {
  tribute: { text: (o) => `Tribute for ${o}: a pack of cigarettes or $8`, done: (o) => `${o} pockets it without looking at you. "Good boy."` },
  bunk: { text: (o) => `Make ${poss(o)} bunk (his cell)`, done: (o) => `Corners tight, blanket squared. ${o} will check. He always checks.` },
  laundry: { text: (o) => `Wash ${poss(o)} blues (a Laundry washer or cart)`, done: (o) => `${poss(o)} uniform, washed and folded. It smells of bleach and someone else's life.` },
  fetch: { text: (o) => `Bring ${o} a coffee, chocolate, apple or bread`, done: (o) => `${o} takes it and eats it in front of you, slowly.` },
  hold: { text: (o) => `Keep ${poss(o)} pruno on you until morning — don't get frisked`, done: (o) => `${o} takes his bag back and checks it's still full.` },
};

// ───────────────────────── dialogue trees ─────────────────────────
const P = (g: Game) => g.peck;
const bye = (t = 'Leave.'): DOpt => ({ text: t, next: null });

/** the predator: shared shape, different voices */
function predatorTree(key: 'dutch' | 'nickels'): DTree {
  const dutch = key === 'dutch';
  const nm = dutch ? 'Dutch' : 'Nickels';
  return {
    start: (g) => {
      const s = P(g).s;
      if (s.owner === key) return 'owner';
      if (P(g).claimReady(key)) return 'claim';
      if (!dutch && s.marker && s.marker.due >= g.day) return 'marker';
      return 'idle';
    },
    nodes: {
      idle: {
        text: (g) => dutch
          ? g.pick(['(He folds his reading glasses and looks at you over the top of them.) You\'re doing fine, son. For now. I keep an eye on the new ones. Somebody should.', '(He\'s sewing a button back onto a shirt that isn\'t his.) Every man in here belongs to something. A crew. A god. A bottle. Some of them belong to me. Go on.', 'Nice day. Gulls are loud. Run along.', '(He\'s cleaning under his fingernails with a folded corner of paper. What comes out is dark.) Hm? Oh. Go on, son. Grown-ups are busy.'])
          : g.pick(['Business is business, my friend. You ever need a little float — a marker, a pack, a favour — you come to Nickels. Nickels is very understanding. Up front.', '(He\'s counting stamps under his breath and loses his place.) Now look what you did. That\'s interest, that is. Kidding. Mostly.', 'You got that look. The look of a man who\'s about to owe somebody. I like that look.', 'Guy on B tried to pay me in IOUs. IOUs! I framed one. It\'s on his cell wall now, next to his teeth.']),
        mood: 'neutral',
        options: [bye('...Right.')],
      },
      marker: {
        text: (g) => `There he is. My favourite investment. You owe me ${P(g).markerText()} by Day ${P(g).s.marker!.due}. I accept cash, cigarettes, and — when those run out — you.`,
        options: [
          { text: (g) => `Pay him: ${P(g).markerText()}.`, if: (g) => P(g).canPayMarker(), do: (g) => P(g).payMarker(), next: 'marker_paid' },
          bye('I\'m good for it.'),
        ],
      },
      marker_paid: { text: 'Pleasure doing business. Pleasure. Come back any time you\'re desperate.', mood: 'happy', options: [bye()] },
      claim: {
        text: (g) => dutch
          ? `(He doesn't raise his voice. He doesn't have to.) Easy, son. Nobody's hurting anybody. I've watched you this week. ${P(g).weakText()} The yard's watched too. A man like that gets eaten in here. A man like that needs somebody. So from today you're mine. You make my bunk, you wash my blues, you bring me what I ask for, and nobody else touches you. That's the deal. That's a good deal.`
          : `Day ${P(g).s.marker?.due ?? g.day} came and went, my friend. I covered your marker. You didn't cover mine. So here's the arrangement: you work it off. My laundry, my bunk, a little tribute, carry a thing or two for me. Indefinitely. Don't look at me like that — I'm the nice one. Ask around about Dutch.`,
        mood: 'neutral',
        options: [
          { text: '"I\'m nobody\'s anything." (Fight him.)', do: (g) => P(g).fightPredator(key), next: null },
          { text: (g) => `"Here. ${P(g).buyoffText(key)}. Find somebody else."`, if: (g) => P(g).canBuyoff(key), do: (g) => P(g).buyoff(key), next: 'bought' },
          { text: '"Check the yard. Viktor\'s been asking about me. You sure you want this?" [CHA]', if: (g) => !P(g).s.bluffed, do: (g) => { P(g).s.bluffed = g.day; }, check: { stat: 'cha', dc: dutch ? 46 : 38, pass: 'bluff_ok', fail: 'bluff_fail' } },
          { text: '(Look at the floor.) "...What do you want first?"', do: (g) => P(g).becomeOwned(key, 'submitted'), next: 'owned' },
        ],
      },
      bluff_ok: { text: dutch ? '(He studies you for a long, quiet moment. Then he smiles and puts his glasses back on.) Maybe. Maybe not. I\'m a patient man. I\'ll check.' : '(He actually flinches.) Viktor? Nobody said Viktor. Okay. Okay. We\'ll call it a — a pause. A business pause.', do: (g) => P(g).backOff(key, 3), options: [bye('Do that.')] },
      bluff_fail: { text: dutch ? '(He laughs — a real laugh, warm, almost kind — and slaps you, open-handed, hard enough to make your ear ring for an hour.) Viktor doesn\'t know your name, son. I\'ll be back tomorrow. Think about the deal.' : '(He giggles.) Viktor! Viktor. That\'s good. Write that down. (He stops giggling.) Tomorrow, you lying little shit.', mood: 'angry', do: (g) => P(g).bluffFailed(key), options: [bye('...')] },
      bought: { text: dutch ? 'Smart. Expensive, but smart. Don\'t make me come back, son. The price goes up.' : 'See? Business. Everybody walks away happy. Mostly me.', options: [bye()] },
      owned: { text: dutch ? 'Good. First thing: my bunk. Corners tight. Second thing: stop looking so sad. Sad men get noticed, and you\'re mine to notice now. Anybody else lays a finger on you, you tell me, and I\'ll take the whole hand.' : 'Wonderful. Wonderful! You won\'t regret this. You will, a bit. Okay, a lot. Laundry first.', mood: 'happy', options: [bye('...')] },
      owner: {
        text: (g) => {
          const left = P(g).choresLeft();
          return dutch
            ? (left.length ? g.pick([`You've still got work, son. ${left.join(' · ')}.`, `Clock's running. ${left.join(' · ')}. Before lights out.`]) : g.pick(['All done? Good. Go sit somewhere I can see you.', 'You\'re learning. I like a man who learns.']))
            : (left.length ? `Chop chop, my asset. ${left.join(' · ')}.` : 'Look at you, all paid up for today. Interest compounds tomorrow, of course.');
        },
        options: [
          { text: 'Hand over a pack.', if: (g) => P(g).choreOpen('tribute') && g.count('cigs') > 0, do: (g) => P(g).payTribute(true), next: 'chore_ok' },
          { text: 'Hand over $8.', if: (g) => P(g).choreOpen('tribute') && g.count('cigs') === 0 && g.money >= 8, do: (g) => P(g).payTribute(false), next: 'chore_ok' },
          { text: (g) => `Give him the ${P(g).fetchItemName()}.`, if: (g) => P(g).choreOpen('fetch') && !!P(g).fetchItem(), do: (g) => P(g).doFetch(), next: 'chore_ok' },
          { text: (g) => `"I'm buying myself out." (${P(g).freedomText(key)})`, if: (g) => P(g).canBuyFreedom(key), do: (g) => P(g).buyFreedom(key), next: 'free_bought' },
          { text: '"I\'m done being yours." (Fight him — in front of everyone.)', do: (g) => P(g).fightPredator(key), next: null },
          bye('Yes. ...Yes.'),
        ],
      },
      chore_ok: { text: (g) => P(g).lastChoreLine || 'Good.', options: [bye()] },
      free_bought: { text: dutch ? '(He counts it twice, then tucks it inside his sock.) Fair\'s fair. Go on, then. Be somebody else\'s problem. Be your own, if you can manage it.' : 'Paid in full! You\'re a free man, my friend. Well. Free-er. Come back when you\'re desperate again.', mood: 'neutral', options: [bye('Don\'t come near me again.')] },
    },
  };
}

/** generic unaffiliated inmates: a line coloured by where you each sit in the pecking order */
const repTree: DTree = {
  start: () => 'hi',
  nodes: {
    hi: { text: (g) => P(g).repLine(), mood: 'neutral', options: [bye()] },
  },
};

/** a weak inmate the player could claim */
const markTree: DTree = {
  start: () => 'hi',
  nodes: {
    hi: {
      text: (g) => P(g).markLine(),
      mood: 'sad',
      options: [
        { text: (g) => `"I'll square your debt with the Dock Boys. $${P(g).coverCost()}. After that you work for me."`, if: (g) => P(g).canCover(), do: (g) => P(g).claimPunk('covered'), next: 'claimed' },
        { text: '"You hit the ground pretty easy yesterday. From now on you work for me."', if: (g) => P(g).beatRecently(), do: (g) => P(g).claimPunk('beat'), next: 'claimed' },
        { text: '"Relax. I\'m not here for you."', next: null },
      ],
    },
    claimed: {
      text: (g) => g.pick(['(He looks at you for a long second, then at the floor.) ...Okay. Okay. What do you need?', '(His jaw works. Nobody in the yard comes to help him. Nobody ever does.) Yeah. Fine. Whatever you say.', '(He laughs, once, like something broke.) Better you than Dutch, I guess. Fuck. Okay.']),
      mood: 'sad', options: [bye('Good. I\'ll let you know.')],
    },
  },
};

/** the player's punk */
const punkTree: DTree = {
  start: () => 'hi',
  nodes: {
    hi: {
      text: (g) => P(g).punkLine(),
      mood: 'sad',
      options: [
        { text: (g) => `"Hold this for me." (${P(g).muleItemName()})`, if: (g) => !P(g).s.punk?.held && !!P(g).muleItem(), do: (g) => P(g).giveMule(), next: 'ok' },
        { text: (g) => `"Give me back my ${P(g).heldName()}."`, if: (g) => !!P(g).s.punk?.held, do: (g) => P(g).takeMule(), next: 'ok' },
        { text: '"Keep watch for me. Whistle if a screw comes."', if: (g) => !g.isLockdown() && !P(g).lookoutOn(), do: (g) => P(g).startLookout(), next: 'ok' },
        { text: '"Extra tribute. Today. Now."', if: (g) => !g.flags[`punk_extra_${g.day}`], do: (g) => P(g).squeezePunk(), next: 'squeezed' },
        { text: '"Here — a pack. You earned it."', if: (g) => g.count('cigs') > 0, do: (g) => P(g).treatPunk(), next: 'treated' },
        { text: '(Slap him. Let the yard see who he belongs to.)', do: (g) => P(g).slapPunk(), next: null },
        { text: '"You\'re done. Go on. You don\'t owe me anything."', do: (g) => P(g).releasePunk(), next: 'released' },
        bye('Nothing. Stay close.'),
      ],
    },
    ok: { text: (g) => g.pick(['Yeah. Okay.', 'Sure. Whatever you need.', 'Got it.']), options: [bye()] },
    squeezed: { text: (g) => P(g).lastChoreLine || '...Here.', mood: 'sad', options: [bye()] },
    treated: { text: (g) => g.pick(['(He stares at the pack like it might bite.) ...Thanks. Thanks, man. Seriously.', '(He almost smiles.) Nobody\'s given me shit in here. Ever.']), mood: 'happy', options: [bye()] },
    released: { text: (g) => g.pick(['(He doesn\'t move for a second. Then he nods, fast, and goes before you change your mind.)', '...Yeah? Yeah. Okay. I won\'t forget it. Either way, I won\'t forget it.']), options: [bye()] },
  },
};

Object.assign(DIALOGUE, { dutch: predatorTree('dutch'), nickels: predatorTree('nickels'), yd_rep: repTree, yd_mark: markTree, yd_punk: punkTree });

/** an extra option for any guard: rat out the man who owns you (registered at runtime by pecking.ts) */
export const SNITCH_OPT = (owner: () => string | null, act: (g: Game) => void): DOpt => ({
  text: () => `(Low voice) "${owner()} is running men on the tier. Taking their commissary. I'll put it in writing." [Snitch]`,
  if: (g) => !!owner() && !g.isLockdown(),
  do: act,
  next: null,
});

// ───────────────────────── Lyle Kroll, the yard's one-man church of hate ─────────────────────────
// Atmosphere, not a faction: an unaffiliated white-power lifer who preaches at the fence and whom the whole yard
// despises. The game never takes his side — every crew turns its back on him, the yard heckles him, and his
// "movement" is a man alone on a bench. pecking.ts renames one Block A inmate into him and lets him preach.
export const LONER = {
  key: 'kroll', name: 'Lyle Kroll', nick: 'Reverend', cell: 7, skin: '#f3d2b3',
  /** his yard sermons (barks) */
  sermon: [
    'Look around, brothers. Count the faces. Count how few look like yours.',
    'They built this island to keep the sickness out. Now look who they let in.',
    'Every kind in this yard has a crew but ours. Ask yourself why.',
    'Blood and soil! ...Somebody say it back. Anybody.',
    'The Russian sells you poison and you thank him for it.',
    'Thirty years I been telling the truth on this yard. Thirty years they been too scared to hear it.',
    'Wake up, white man. Wake up before they eat you.',
    'They\'re breeding us out, brothers. Out there and in here.',
  ],
  /** what the yard shouts back */
  heckle: [
    'Shut the fuck up, Kroll.', 'Nobody\'s listening, old man.', 'Thirty years and still nobody sits with you. Think about why.',
    'Say that shit closer to the garden, Reverend. Go on.', 'Man beat a guy to death in a parking lot and thinks he\'s Moses.',
    'Somebody get grandpa his pills.', 'Your church got one member and he smells like piss.', 'Keep preaching. Sol\'s boys are taking notes.',
    'Even the screws think you\'re a joke, Lyle.',
  ],
};
const isWhite = (g: Game) => ['#f3d2b3', '#e8b994'].includes(g.player.ap.skin);
const krollTree: DTree = {
  start: (g) => (g.flags.met_kroll ? 'idle' : 'intro'),
  nodes: {
    intro: {
      text: (g) => isWhite(g)
        ? '(Sixty, maybe. Built like a fridge somebody left out in the rain. Faded lightning bolts on his neck. A swastika on the back of each hand, gone green and blurry, like he tried to sand them off once and lost his nerve.) Sit down, brother. Look around this yard and tell me what you see. I\'ll tell you what I see. The Russian selling poison. Gaff\'s mongrel dock rats. Sol\'s old niggers on their knees in the dirt, growing beans like they miss the plantation. And you. Clean blood, lost in the jungle. You need people. Name\'s Lyle Kroll.'
        : '(He doesn\'t get up. Faded lightning bolts on his neck, a swastika on the back of each hand. He looks you over the way a man looks at a stain on his shirt.) Keep walking, boy. This end of the bench is for white men. ...You deaf? Go on back to your own kind. Sol\'s got a garden needs picking.',
      mood: 'angry',
      do: (g) => { g.flags.met_kroll = true; },
      options: [
        { text: '"I\'m not your brother. Get away from me."', if: (g) => isWhite(g), next: 'refuse' },
        { text: '"Who else is in your church, Reverend?"', if: (g) => isWhite(g), next: 'church' },
        { text: '"Say that again. Slower."', if: (g) => !isWhite(g), next: 'again' },
        { text: 'Put him on the ground. (Fight)', do: (g) => g.makeHostile('kroll'), next: null },
        bye('(Walk away.)'),
      ],
    },
    refuse: { text: '(His face goes a dark, blotchy red, the colour of raw liver.) Race traitor. You\'ll learn. Every white man learns in here, one way or another. Usually with his teeth on the shower floor and nobody coming. Then you come crawling to Lyle. They always crawl back to Lyle.', mood: 'angry', options: [bye()] },
    church: { text: '(He waves a hand at the yard. Nobody is near him. A gull is.) It\'s a — it\'s a quiet season for the movement. Boys come in now, they join Gaff, they join the Russian, they go sit with Sol. With SOL. Soft. I had eleven men in \'96. Eleven. Teague got paroled. Dwyer hung himself with a sheet. The rest found Jesus or the Syndicate. Same thing. ...I don\'t need them. Truth don\'t need a crowd.', mood: 'sad', options: [bye('(Leave him to it.)')] },
    again: { text: '(He says it again — the word you knew was coming — slow, so you can watch his mouth make it. Then he smiles with what teeth he has left. Three men at the next table go quiet and look at you, waiting to see what you are.)', mood: 'angry', options: [{ text: 'Put him on the ground. (Fight)', do: (g) => g.makeHostile('kroll'), next: null }, bye('(He isn\'t worth the hole. Walk away.)')] },
    idle: {
      text: (g) => g.pick([
        'Nobody sits with me. That\'s how you know I\'m right.',
        'Sol\'s boys knocked out four of my teeth in \'07. Four. I picked them out of the dirt and counted them. I still got them in a sock.',
        'Vance understands. He lets me talk. A few of the screws understand, they just can\'t say it out loud. Not yet.',
        'You think I\'m a joke? Ask Raymond Ferrell what I am. You can\'t. He\'s been in the ground since \'94. I did that with a tire iron, outside the Starlite Lanes, and I\'d do it again.',
        'Parole board asked me last year if I had any regrets. I said I regret I only had the one tire iron. That\'s my fifth denial. I\'m proud of every one.',
        isWhite(g) ? 'Thought about what I said, brother? Door\'s open. It\'s a small church. Getting smaller.' : 'Still here, boy? Walk.',
      ]),
      mood: 'angry',
      options: [{ text: 'Put him on the ground. (Fight)', do: (g) => g.makeHostile('kroll'), next: null }, bye('(Walk away.)')],
    },
  },
};
Object.assign(DIALOGUE, { kroll: krollTree });
