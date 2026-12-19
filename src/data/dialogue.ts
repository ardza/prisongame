import type { Game } from '../game/game';

export interface DOpt { text: string | ((g: Game) => string); if?: (g: Game) => boolean; do?: (g: Game) => void; next?: string | null; check?: { stat: 'cha' | 'int' | 'str'; dc: number; pass: string; fail: string } }
export interface DNode { text: string | ((g: Game) => string); mood?: 'neutral' | 'angry' | 'happy' | 'sad'; speaker?: string; options?: DOpt[]; do?: (g: Game) => void }
export interface DTree { start: (g: Game) => string; nodes: Record<string, DNode> }

const bye = (t = 'Leave.'): DOpt => ({ text: t, next: null });
const pname = (g: Game) => g.profile.name.split(' ')[0];
const bs = (g: Game) => g.profile.backstory;
/** pick one line from a pool; falsy entries (failed conditions) are dropped */
const amb = (g: Game, lines: (string | false | null | undefined | 0)[]) => g.pick(lines.filter(Boolean) as string[]);
/** Moss's letter to Ruth Hale — a side thread that rides on Pell or Hank */
const carryingLetter = (g: Game) => g.flags.moss_letter === 'carrying';
const sendLetter = (g: Game) => { g.flags.moss_letter = 'sent'; g.flags.moss_letter_day = g.day; g.notify('Moss\'s letter is on its way to Ruth Hale. Off the island, past Rourke\'s desk.', 'good'); };

export const DIALOGUE: Record<string, DTree> = {
  // ───────────────────────── JONAH ─────────────────────────
  // nineteen, scared, talks fast, corrects himself mid-sentence; swears like a kid trying the words on
  jonah: {
    start: (g) => {
      if (!g.flags.met_jonah) return 'intro';
      if (g.flags.jonah_taken) return 'gone';
      if (g.has('transferlist') && !g.flags.warned_jonah) return 'warn';
      if (g.flags.jonah_bruised && !g.flags.asked_jonah) return 'bruised';
      return 'idle';
    },
    nodes: {
      intro: {
        text: (g) => `Oh — shit. Hey. You're up. I'm Jonah. Everybody calls me Kid, which, fine, I'm nineteen, it's accurate, I've stopped fighting it. ${bs(g) === 'brawler' ? 'You look like you can handle yourself. That\'s good. That\'s — honestly, man, that\'s a relief. The last guy in that bunk cried every night and then he stabbed a guy with a pencil.' : 'First week\'s the worst. Probably. I\'m on week three, I\'ll let you know. So far it\'s just been the worst in different ways.'}`,
        mood: 'happy',
        options: [
          { text: (g) => `I'm ${pname(g)}. What do I need to know?`, next: 'rules', do: (g) => g.addRel('jonah', 5) },
          { text: 'Keep your voice down. I\'m not here to make friends.', next: 'cold', do: (g) => g.addRel('jonah', -5) },
        ],
      },
      rules: {
        text: 'Okay. So. Count\'s at six and nine-thirty — you\'re standing at the bars or Rourke writes up the whole cell, not just you, and then he does this smile. Food\'s in the canteen; don\'t ask what it is. Get a job — Officer Pell hands them out, she\'s the one who doesn\'t hate us. And do not touch Viktor\'s weights. Ask me how I know. Actually, don\'t. I can still feel it when it rains.',
        options: [{ text: 'Who should I talk to first?', next: 'who' }, { text: 'Thanks, Kid.', next: null, do: (g) => { g.flags.met_jonah = true; g.addRel('jonah', 3); } }],
      },
      who: {
        text: 'Moss. Old guy, runs the library. He\'s been here since, like, the moon landing. Swear to God he knows which guards cheat on their wives. Wrench in the workshop can get you stuff. And Viktor... you don\'t go find Viktor. Viktor finds you. And when he does, say yes. Or don\'t, I guess. I said yes. I\'m fine. Mostly.',
        do: (g) => { g.flags.met_jonah = true; },
        options: [bye('Got it.')],
      },
      cold: {
        text: 'Sure. Yeah. Nobody is. Just — count\'s at six. And nine-thirty. If you\'re late they take it out on both of us, and I\'m, uh. I\'m not great at getting hit.',
        mood: 'sad', do: (g) => { g.flags.met_jonah = true; }, options: [bye()],
      },
      idle: {
        text: (g) => amb(g, [
          'I drew a heron by my bunk. Don\'t tell Rourke. ...Okay, he\'s seen it. He didn\'t say anything, which is so much worse. He just looked at it like it owed him money.',
          'You ever see the ocean before here? I hadn\'t. It\'s bigger than I thought. Meaner. It just keeps hitting the wall like it\'s pissed off about something.',
          `Day ${g.day}. I'm keeping count. ${g.flags.jonah_bruised ? 'Trying to, anyway. Hard to count when your ribs are doing the counting.' : 'Only a thousand and some to go. Don\'t check my math. I failed math. That\'s, like, half of why I\'m here.'}`,
          'Wrench says if you hum while you work, time goes faster. I hum all day. It does not work. Wrench is a fucking liar. A nice one. But a liar.',
          'Guy on B row offered me a "job" yesterday. I said no. I don\'t even know what the job was. I just knew from his teeth.',
          g.flags.ch <= 2 && 'My mom\'s coming in March. Visiting day. I\'m gonna get a haircut first. They do haircuts in here, right? Somebody does. Hopefully not with a shank.',
          g.flags.jonah_truth && !g.flags.warned_jonah && 'If they pick me for night crew again I\'m saying I\'m sick. Okafor will back me. She hates Rourke. Everybody hates Rourke. That doesn\'t actually help, but.',
          g.flags.warned_jonah && 'I\'ve been sleeping with my shoes on. Is that dumb? That\'s probably dumb. I don\'t give a shit, I\'m doing it.',
          g.flags.warned_jonah && 'If they come — you\'ll wake up, right? You said. I\'m holding you to it. Sorry. But I am.',
          g.relOf('jonah') >= 25 && `${pname(g)}, you know you're the first person in here who asked me something and then actually listened to the answer? That's — anyway. Yeah. Don't make it weird.`,
          (g.flags.viktor_deal === 'accepted' || g.flags.viktor_deal === 'done') && 'You\'re running shit for Viktor now? Just... count your fingers after. That\'s a joke. Mostly a joke. Count them though.',
        ]),
        options: [
          { text: 'Give him a chocolate bar.', if: (g) => g.has('chocolate'), do: (g) => { g.take('chocolate'); g.addRel('jonah', 12); g.mood(6); }, next: 'thanks' },
          bye('See you, Kid.'),
        ],
      },
      thanks: { text: 'For me? Holy shit. Thank you. Seriously. I\'m gonna save half. ...I\'m not gonna save half.', mood: 'happy', options: [bye()] },
      bruised: {
        text: 'What? Nothing. I fell. In the shower. It\'s slippery. Really, really slippery in there. You should — be careful, is what I\'m saying. Everybody falls in there. Everybody.',
        mood: 'sad',
        options: [
          { text: 'Kid. Who did this?', check: { stat: 'cha', dc: 20, pass: 'bruised_truth', fail: 'bruised_lie' } },
          { text: 'Okay. Be more careful.', next: null },
        ],
      },
      bruised_lie: { text: 'Nobody! Jesus. Just leave it, okay? Please. It\'s better for both of us if you leave it. I mean that. Both of us.', mood: 'sad', do: (g) => { g.flags.asked_jonah = true; g.addRel('jonah', 2); }, options: [bye()] },
      bruised_truth: {
        text: 'Rourke picked me for "night crew." Volunteer maintenance, he calls it — I didn\'t fucking volunteer. They take you out after lights-out, down to the dock, and you load crates onto a boat. Big ones. I dropped one and he put me on the ground and kept going till Mercer said "Cap, the face." Like that was the problem. The face. Look — I wasn\'t supposed to see what was in it. I didn\'t. I swear to God I didn\'t.',
        mood: 'sad', do: (g) => { g.flags.asked_jonah = true; g.flags.jonah_truth = true; g.addRel('jonah', 10); },
        options: [{ text: 'What was in the crates?', next: 'crates' }],
      },
      crates: { text: 'Paper. Files, like from a doctor\'s office. Height, weight, blood type. And lists. Names. Some of them were guys who got "transferred" — guys from this block, I knew them, I owed one of them a soup. Maybe it\'s nothing. Is it nothing? Ask Moss. Moss knows.', mood: 'sad', options: [bye('I will.')] },
      warn: {
        text: 'What\'s that? ...That\'s my name. Why is my name on — transfer where? What the fuck is Meridian? I didn\'t ask for a transfer. My mom\'s coming in March, I already wrote her the visiting hours, I —',
        mood: 'sad',
        options: [
          { text: 'I won\'t let them take you.', do: (g) => { g.flags.warned_jonah = true; g.addRel('jonah', 15); }, next: 'promise' },
          { text: 'I don\'t know yet. But I\'m going to find out.', do: (g) => { g.flags.warned_jonah = true; g.addRel('jonah', 8); }, next: 'promise' },
        ],
      },
      promise: { text: 'Okay. Okay. I believe you. I don\'t know why, but I do. Just — if they come at night, wake up. Please. Wake up. Don\'t let me go out there by myself.', mood: 'sad', options: [bye()] },
      gone: { text: '(Jonah\'s bunk is stripped to the springs. His mattress is gone. His soap is gone. On the wall, a heron in pencil. One wing.)', options: [bye('...')] },
    },
  },

  // ───────────────────────── MOSS ─────────────────────────
  // dry, patient, short sentences; says the hard thing plainly; almost never swears, so it lands when he does
  moss: {
    start: (g) => {
      if (!g.flags.met_moss) return 'intro';
      if (g.flags.jonah_taken && !g.flags.moss_after) return 'after';
      if (g.flags.ch >= 4 && !g.flags.safe_hint) return 'safe';
      if (g.flags.ch >= 2 && !g.flags.moss_ferry && g.relOf('moss') >= 10) return 'ferry';
      if (g.flags.ch >= 2 && !g.flags.moss_ferry) return 'notyet';
      if (g.flags.moss_letter === 'sent' && !g.flags.moss_letter_done) return 'letter_sent';
      if (g.flags.moss_ferry && !g.flags.moss_letter && g.relOf('moss') >= 20 && !g.flags.jonah_taken) return 'letter';
      return 'idle';
    },
    nodes: {
      intro: {
        text: (g) => `Another new face. Sit, if you like — the chairs are free. Only thing in here that is. They call me Moss. Thirty-nine years. ${bs(g) === 'accountant' ? 'And you\'re the bookkeeper from Calloway Maritime. The warden\'s brother\'s firm. You found the hole in their numbers, and they buried you in it. Interesting. Most men only get buried once.' : 'I know what you\'re in for. I know what everyone\'s in for. Mostly it\'s bad luck, with good lawyers on the other side and a bad one on yours.'}`,
        options: [
          { text: 'Thirty-nine years. How?', next: 'how' },
          { text: 'What can you tell me about this place?', next: 'place' },
        ],
      },
      how: { text: 'One day at a time. That isn\'t wisdom, it\'s arithmetic. Either you live in here, or you live toward the door. Both are honest. Just don\'t do the third thing — stop living and keep breathing. Plenty of men manage it. You\'ll see them in the chow line. They\'re the ones who stopped tasting the food.', do: (g) => { g.flags.met_moss = true; g.addRel('moss', 5); }, options: [{ text: 'And the place?', next: 'place' }, bye('Thanks, Moss.')] },
      place: {
        text: 'Greywater was a quarantine station before it was a prison. 1931. Built on rock, for people the mainland didn\'t want back. Typhoid. Consumption. Poor. Foreign. The walls came later, on top. The walls are newer than the bones. Remember that.',
        do: (g) => { g.flags.met_moss = true; g.addRel('moss', 5); },
        options: [{ text: 'What does that mean?', next: 'bones' }, bye('I\'ll remember.')],
      },
      bones: { text: 'Old places have old ways in and out, and new men forget to look for them. Come back when you\'ve been here long enough to have a real question. And bring the book back if you take one. I count. I\'ve put a man in the infirmary over a Steinbeck. I was younger.', options: [bye()] },
      notyet: { text: (g) => amb(g, [
        'Reading? Good. The mind is the one cell they don\'t search.',
        'Not today. My hip is lying to me about the weather again.',
        'Get some days under you. Then we\'ll talk. Right now you still smell like the ferry.',
        'You want something from me. That\'s fine — everybody does. A book back on the shelf goes a long way with an old librarian.',
      ]), options: [
        { text: 'Return a book. (+rel)', if: (g) => g.has('book'), do: (g) => { g.take('book'); g.addRel('moss', 10); g.notify('Moss appreciates that. He checks the spine for damage anyway.'); }, next: null },
        { text: 'Offer cigarettes.', if: (g) => g.has('cigs'), do: (g) => { g.take('cigs'); g.addRel('moss', 8); }, next: null },
        bye()] },
      ferry: {
        text: 'You\'ve been listening. Good. Then you\'ve heard the boat. Most nights it\'s supplies. Some nights it isn\'t. Men get "transferred" after midnight — no paperwork in the morning, no letter home. My friend Leland Hale went in 2009. They told me Fairview. I wrote to Fairview for six years. Fairview never had a Leland Hale.',
        mood: 'sad',
        options: [{ text: 'Where do they go?', next: 'ferry2' }],
      },
      ferry2: {
        text: 'I don\'t know. That\'s the honest answer, and I am sick to death of it. But I know this: under Block A there\'s a storm drain from the quarantine days. They poured concrete over the old boiler room — your cell, Cell 3 — and never filled the drain. It runs under the yard and out past the wall to the sea.',
        options: [{ text: 'You\'re telling me how to escape?', next: 'ferry3' }],
      },
      ferry3: {
        text: 'I\'m telling you what\'s true. What you do with it is your business. If you dig, dig under your bunk, where guards don\'t like to kneel. Wrench can make you a tool. And if you stay — stay with your eyes open. Either way, keep that boy Jonah close. Rourke\'s been looking at him like a man reading a menu.',
        do: (g) => { g.flags.moss_ferry = true; g.flags.moss_drain = true; g.addRel('moss', 10); g.unlockPlan('drain'); },
        options: [bye('Thank you, Moss.')],
      },
      after: {
        text: 'They took the boy. I heard the engine. Thirty-nine years I\'ve kept my head down and called it surviving. It was cowardice with good manners. I\'m done calling it surviving. Calloway keeps a ledger — he\'s old-fashioned, doesn\'t trust anything with a plug. If there\'s proof of where they go, it\'s in his office. In the safe. Go and get the son of a bitch.',
        mood: 'angry',
        do: (g) => { g.flags.moss_after = true; },
        options: [{ text: 'How do I open a safe?', next: 'safe' }],
      },
      safe: {
        text: 'Calloway is a sentimental man, and sentimental men use birthdays. He had a daughter. Clara. She drowned off that dock in \'98 — that\'s why he asked for this post, people say. Came here to stand where she died and sell men off the same planks. There was a photograph of her in the old archive here, by the wall. Start there. And mind his habits: he walks the hall at ten every morning, and he sleeps on the mainland. After lights-out, that office is empty.',
        do: (g) => { g.flags.safe_hint = true; },
        options: [bye('I\'ll look.')],
      },
      letter: {
        text: 'Leland had a sister. Ruth. Harbor Point, last I knew. She still writes to Fairview every Christmas. I\'ve written her a letter — what I know, and what I don\'t. Mostly what I don\'t. Outgoing mail crosses Rourke\'s desk, and Rourke reads with a lighter in his other hand. This one can\'t go that way.',
        options: [
          { text: 'Give it here. I\'ll find someone who leaves the island.', do: (g) => { g.flags.moss_letter = 'carrying'; g.addRel('moss', 3); g.notify('Moss\'s letter to Ruth Hale. The mail is read — find someone who leaves the island (Officer Pell, or Hank the linen driver).', 'good'); }, next: 'letter_ok' },
          { text: 'Not now, Moss.', do: (g) => { g.flags.moss_letter = 'later'; }, next: null },
        ],
      },
      letter_ok: { text: 'Don\'t hurry. It\'s waited this long. It can be careful.', options: [bye()] },
      letter_ask: {
        text: 'The letter. You still want to carry it? No shame if not. It\'s a heavy thing to have in your sock.',
        options: [
          { text: 'Give it here.', do: (g) => { g.flags.moss_letter = 'carrying'; g.addRel('moss', 3); g.notify('Moss\'s letter to Ruth Hale. Find someone who leaves the island (Officer Pell, or Hank).', 'good'); }, next: 'letter_ok' },
          bye('Not yet.'),
        ],
      },
      letter_sent: {
        text: 'It went? ...Thank you. All those years, and the hardest part was the stamp.',
        mood: 'happy',
        do: (g) => { g.flags.moss_letter_done = true; g.addRel('moss', 12); g.mood(6); },
        options: [bye('She\'ll get it, Moss.')],
      },
      idle: {
        text: (g) => amb(g, [
          'Thirty-nine years, and Tuesday soup is still Tuesday soup. Some things are eternal. Most of them are bad.',
          'Bottom shelf. Nobody bends down in here — bending down gets you hurt. That\'s where the good ones hide.',
          `You're carrying yourself differently, ${pname(g)}. This place either hardens you or sharpens you. Try for sharp. Hard breaks.`,
          'The tide turns at four in the morning. Sound carries over the water then. You hear things you aren\'t meant to.',
          'There\'s a man on the yard preaching about blood and soil again. Kroll. Thirty years of hate and he still can\'t spell either word. Don\'t give him your ear. He\'ll keep it.',
          g.flags.ch === 3 && !g.flags.jonah_taken && 'Rourke counted the boy twice at roll call this morning. Rourke doesn\'t count anyone twice.',
          g.flags.jonah_taken && 'I keep looking at his chair in the canteen. He always sat facing the door. Smart kid. Not smart enough to get old.',
          g.flags.viktor_deal === 'done' && 'You ran a package for Viktor. Don\'t look surprised. The library is the quietest room in Greywater. Everything echoes.',
          g.flags.moss_letter_done && g.day >= (g.flags.moss_letter_day || 0) + 3 && 'Ruth wrote back. Four pages. Mostly about her tomatoes. I\'ve read it eleven times.',
          g.flags.ledger ? 'You have it, don\'t you. I can see it on your face. Be careful who else can.' : 'Keep your eyes open. That\'s all an old man can tell you for free.',
        ]),
        options: [
          { text: 'Return a book.', if: (g) => g.has('book'), do: (g) => { g.take('book'); g.addRel('moss', 6); g.give('cigs'); g.notify('Moss slips you a pack of cigarettes for your trouble.'); }, next: null },
          { text: 'About that letter for Ruth...', if: (g) => g.flags.moss_letter === 'later' && !g.flags.jonah_taken, next: 'letter_ask' },
          bye('Take care, Moss.'),
        ],
      },
    },
  },

  // ───────────────────────── WRENCH ─────────────────────────
  // jokes first, laughs before the punchline, swears in two languages, warmer than he lets on
  wrench: {
    start: (g) => {
      if (!g.flags.met_wrench) return 'intro';
      if (g.flags.moss_drain && !g.flags.wrench_dig) return 'dig';
      if (g.has('impression') && !g.flags.wrench_key) return 'key';
      return 'idle';
    },
    nodes: {
      intro: {
        text: 'Hey hey, new blood! Teo Alvarez. Wrench. Because I fix things — not because I hit people with wrenches. Mostly. Ha! One time. He had it coming, the cabrón. You need something, I can probably make it. You need something I can\'t make, it doesn\'t exist. Or it\'s expensive.',
        mood: 'happy',
        options: [
          { text: 'What do you sell?', next: null, do: (g) => { g.flags.met_wrench = true; g.openShop('wrench'); } },
          { text: 'How does crafting work in here?', next: 'craft' },
          { text: 'Nice to meet you, Wrench.', next: null, do: (g) => { g.flags.met_wrench = true; g.addRel('wrench', 5); } },
        ],
      },
      craft: {
        text: 'Small shit you make anywhere — bedsheets into a rope, wire and a toothbrush into a pick. Serious shit needs a workbench, which is here, which is mine, which you can use if you\'re nice to me. Open your inventory, look at the crafting list. And don\'t let a screw see you doing it, eh? They take the tools and then they take your teeth.',
        do: (g) => { g.flags.met_wrench = true; g.addRel('wrench', 5); }, options: [{ text: 'Show me your stock.', next: null, do: (g) => g.openShop('wrench') }, bye()],
      },
      dig: {
        text: 'Moss talked to you. I can tell — you got the look, like you swallowed a map. Okay. Digging tool: spoon from the canteen, scrap from my bin, tape. Wrap it like this... tight. Tighter, pendejo, like your life depends on it, because, you know. Your hands will hate you. Your future self sends a thank-you card.',
        do: (g) => { g.flags.wrench_dig = true; g.addRel('wrench', 5); g.notify('Recipe learned: Digging Tool', 'good'); },
        options: [{ text: 'Thanks. What else do you have?', next: null, do: (g) => g.openShop('wrench') }, bye()],
      },
      key: {
        text: 'Is that — a soap impression? Of a STAFF key? Who ARE you, man? Puta madre. Okay. Okay okay okay. Soap, plus scrap, plus a file. Workbench only. Grind slow till the teeth match the shape. Steady hand, smart head. And if it snaps in the lock, you never met me. Ha. I\'m serious. I will look you in the eye and say "who?"',
        do: (g) => { g.flags.wrench_key = true; g.addRel('wrench', 5); g.notify('Recipe learned: Copied Staff Key', 'good'); },
        options: [bye('I owe you.')],
      },
      idle: {
        text: (g) => amb(g, [
          'You know what\'s funny in here? Nothing. Nothing is funny. Ha! That\'s the joke.',
          'My cousin says the ferry captain plays cards with Rourke. Big money. Prison money. Think about it. Actually, don\'t. Bad for your health.',
          'Need a hand? I got two. Selling one. Kidding. Unless...',
          `${pname(g)}! My favorite customer. Don't tell the others. There are no others. Ha!`,
          'My daughter sent a drawing. It\'s me, with a wrench for a head. Lucía. She\'s nine. She\'s not wrong.',
          'Guy came in here yesterday wanting a blade. I said "for what?" He said "for Tuesday." I didn\'t sell him nothing. Tuesday came anyway. Some guy on C is eating soup through a straw now.',
          'That Nazi motherfucker Kroll asked me to fix his radio. Me! I said sure, I fixed it. Now it only gets the Spanish station. Ha! Customer service.',
          g.flags.ch === 3 && !g.flags.jonah_taken && 'Something\'s off this week. Rourke came in and counted my files. Who counts files? ...See, I\'m not laughing. That\'s how you know.',
          g.flags.jonah_taken && 'The kid used to sit right there and hum. Off-key. I told him it made the time go faster. I lied. I\'m sorry I lied.',
          g.flags.ch >= 5 && 'Whatever you\'re planning — and you\'re planning, I can smell it — don\'t tell me. I want to be surprised. And I want to be able to say I was.',
        ]),
        mood: 'happy',
        options: [{ text: 'Let\'s trade.', next: null, do: (g) => g.openShop('wrench') }, bye()],
      },
    },
  },

  // ───────────────────────── VIKTOR ─────────────────────────
  // never raises his voice; politeness as a weapon; describes violence like a man reading an invoice
  viktor: {
    start: (g) => {
      if (!g.flags.met_viktor) return 'intro';
      if (g.flags.viktor_deal === 'accepted' && g.has('package')) return 'deliver';
      if (g.flags.viktor_deal === 'accepted') return 'waiting';
      if (g.flags.viktor_deal === 'refused' && !g.flags.brick_settled) return 'refused';
      return 'idle';
    },
    nodes: {
      intro: {
        text: (g) => `You are standing in my sun. ...It's alright. New people don't know where the sun is yet. I am Viktor. ${bs(g) === 'brawler' ? 'I heard about you. The other man still eats through a tube. That is a useful kind of reputation, if you are careful with it.' : bs(g) === 'grifter' ? 'I heard about you. A bridge. I respect a man who sells what isn\'t his.' : ''} In here, everybody pays rent. Money, or favors. I prefer favors. Money is so... finished. A favor keeps.`,
        options: [
          { text: 'What kind of favor?', next: 'favor' },
          { text: 'I don\'t pay rent to anybody.', next: 'refuse' },
        ],
      },
      favor: {
        text: 'A small thing. There is a package in the laundry cart. Bring it to me. Don\'t open it. Don\'t get caught with it. That\'s all. Do this, and you have a friend in Greywater. A friend is worth more than a key. Keys get changed. Friends only get buried.',
        options: [
          { text: 'Fine. I\'ll get it.', do: (g) => { g.flags.met_viktor = true; g.flags.viktor_deal = 'accepted'; g.addRel('viktor', 5); }, next: null },
          { text: 'Find someone else.', next: 'refuse' },
        ],
      },
      refuse: {
        text: 'Hm. That\'s a choice. Choices are good — they tell people who you are. Brick will want to discuss your choice with you. He will start with your hands, I think, because you used your mouth, and Brick finds the mouth difficult. Don\'t take it personally. It\'s only accounting.',
        mood: 'angry',
        do: (g) => { g.flags.met_viktor = true; g.flags.viktor_deal = 'refused'; g.addRel('viktor', -15); g.makeHostile('brick'); g.notify('Brick is coming for you. Win the fight — or lose it. Either way, it settles things.', 'warn'); },
        options: [bye()],
      },
      waiting: { text: 'The laundry cart. I am a patient man. I am also a busy one. You see the problem.', options: [bye()] },
      deliver: {
        text: 'Good. You didn\'t open it — the tape is still crooked the way I left it. Here. For your trouble. And from now on, if you need something the commissary doesn\'t sell, you come to me. Only me. A man who shops in two places ends up paying in both.',
        mood: 'happy',
        do: (g) => { g.take('package'); g.money += 60; g.flags.viktor_deal = 'done'; g.addRel('viktor', 20); g.notify('+$60. Viktor will trade with you now.', 'good'); },
        options: [{ text: 'Let\'s see what you have.', next: null, do: (g) => g.openShop('viktor') }, bye()],
      },
      refused: { text: 'Brick is still looking for you. He is not good at finding things. He is very good at everything after.', options: [bye()] },
      idle: {
        text: (g) => g.flags.ledger ? 'You are carrying something heavy. Not in your pockets. In your face. Whatever it is — I never saw you, friend.' : amb(g, [
          'Business is good. Business is always good in here. Scarcity is a wonderful teacher.',
          'The warden and I have an understanding. He does not see me. I do not see him. We are both very good at it.',
          'Sun\'s out. Enjoy it. They will ration that too, eventually.',
          'A man on C row stole from the Clerk last month. He is fine. He has nine fingers now, and he is fine. Everybody learned something.',
          'You see the one by the fence, preaching? Kroll. He asked to join my table once. I don\'t sell to men like him. Not for moral reasons. Hate is bad for business — it makes men stupid, and stupid men don\'t pay.',
          g.flags.ch === 3 && !g.flags.jonah_taken && 'Your cellmate. The boy who draws birds. He is on a list, I think. I tell you this for free, which should frighten you more than it does.',
          g.flags.jonah_taken && 'I heard about the boy. ...I thought about sending something to his mother. What would I write? "Your son was polite"? He was. It is not a thing that helps.',
          g.flags.brick_settled && g.flags.viktor_deal === 'refused' && 'Brick says you are square. Brick is a simple man. I am less simple. But I respect the arithmetic.',
        ]),
        options: [
          { text: 'Let\'s trade.', if: (g) => g.flags.viktor_deal === 'done' || g.flags.brick_settled, do: (g) => g.openShop('viktor'), next: null },
          { text: 'What do you know about the night transfers?', if: (g) => g.flags.ch >= 3 && !g.flags.viktor_meridian, next: 'meridian' },
          bye(),
        ],
      },
      meridian: {
        text: 'Meridian Salvage. Ships out of nowhere, flies no flag. They need hands that nobody will miss — young, healthy, no visitors. The warden sells them hands. I sell cigarettes. We both have customers. ...I don\'t like it, if you are wondering. I have done ugly things for money. This is uglier, and he does it in a nice coat. But I am not a hero. Neither are you. Probably.',
        do: (g) => { g.flags.viktor_meridian = true; }, options: [bye()],
      },
    },
  },

  // ───────────────────────── BRICK ─────────────────────────
  // four words where one would do, blunt, profane, literal
  brick: {
    start: (g) => (g.flags.brick_settled ? 'after' : g.flags.viktor_deal === 'refused' ? 'threat' : 'idle'),
    nodes: {
      threat: { text: 'Viktor says you got a problem with rent. I fix problems. Usually with my hands. Sometimes with your head. Put your fucking hands up.', mood: 'angry', options: [{ text: 'Then let\'s fix it. (Fight — press SPACE to punch)', next: null }, { text: 'Fine. I\'ll do the favor.', do: (g) => { g.flags.viktor_deal = 'accepted'; g.calm('brick'); g.notify('Viktor wants a package from the laundry cart.'); }, next: null }] },
      after: { text: (g) => g.flags.brick_lost ? 'We\'re square. You hit like a fucking sandwich. But square.' : 'We\'re square. Don\'t make it un-square. My jaw still clicks.', options: [bye()] },
      idle: { text: (g) => g.pick(['What.', 'Move.', 'Viktor\'s busy. Fuck off.', '...', 'You\'re in my light.', 'I\'m counting reps. Now I lost count. Thanks.']), options: [bye()] },
    },
  },

  // ───────────────────────── PELL ─────────────────────────
  // decent, frightened, says please; the only officer who uses names; swears only when it gets real
  pell: {
    start: (g) => {
      if (!g.flags.met_pell) return 'intro';
      if (g.has('ledger') && !g.flags.letter_given && g.relOf('pell') >= 25) return 'ledger';
      if (!g.player.job) return 'job';
      return 'idle';
    },
    nodes: {
      intro: {
        text: (g) => `${g.profile.number}? I'm Officer Pell. Look — I'm not going to give you a speech. Follow the schedule, don't make trouble, and we'll get along fine. If you've got a problem, you can come to me. I mean that. Most of the others won't, and some of them will make it worse on purpose.`,
        options: [
          { text: 'I need a job.', next: 'job', do: (g) => { g.flags.met_pell = true; } },
          { text: 'Why are you different from the others?', next: 'diff', do: (g) => { g.flags.met_pell = true; } },
        ],
      },
      diff: { text: 'I\'m not. Not yet. Ask me again in five years. ...My brother did time. Not here — somewhere better than here, and it still nearly killed him. So I say please. It costs nothing, and it\'s the only thing in this building I get to decide. Lynch calls it my "little church voice." Lynch can go to hell.', options: [{ text: 'I need a job.', next: 'job' }, bye('Thanks, Officer.')], do: (g) => g.addRel('pell', 8) },
      job: {
        text: 'Work keeps the days moving, and it looks good at your review. Laundry\'s hot, kitchen\'s greasy, the workshop\'s loud, and the library is... Moss. It all pays in commissary credit. Not much. Enough for soap that doesn\'t burn.',
        options: [
          { text: 'Laundry ($6/shift)', do: (g) => g.setJob('laundry'), next: 'jobok' },
          { text: 'Kitchen ($5/shift + food)', do: (g) => g.setJob('kitchen'), next: 'jobok' },
          { text: 'Workshop ($7/shift, needs STR 20)', if: (g) => g.stats.str >= 20, do: (g) => g.setJob('workshop'), next: 'jobok' },
          { text: 'Library ($4/shift, +INT)', do: (g) => g.setJob('library'), next: 'jobok' },
          bye('Not right now.'),
        ],
      },
      jobok: { text: 'Done. Shifts are eight to noon. Find a station in your area and get to it. Please don\'t make me regret it.', options: [bye('Thanks.')] },
      idle: {
        text: (g) => g.relOf('pell') >= 25
          ? amb(g, [
            'You\'re doing alright. I see it, even if the review board doesn\'t yet.',
            'Rourke\'s been asking about you. I told him you\'re boring. Keep being boring. Please.',
            'I hate the night shift. You can hear the boat from the tower. I don\'t like what I hear.',
            'Vance made a man stand barefoot on the yard gravel for an hour yesterday because he "walked funny." I wrote it up. The report came back to me with coffee on it.',
            g.flags.jonah_taken && 'I was in the tower the night they took Pryor. I wrote "quiet night" in the log. I keep writing it. My hand just does it.',
            g.flags.ch >= 4 && 'If anyone asks, we\'re talking about the weather. It\'s cold. It\'s always cold. Okay.',
          ])
          : amb(g, [
            `Keep moving, ${g.profile.number}.`,
            'Everything alright?',
            'Schedule\'s on the board. Stick to it, please.',
            g.flags.ch >= 3 && 'Not now. Please. Rourke\'s watching the hall.',
          ]),
        options: [
          { text: 'Ask for a different job.', next: 'job' },
          { text: 'How\'s your shift going? (+rel)', if: (g) => !g.flags[`pellchat_${g.day}`], do: (g) => { g.flags[`pellchat_${g.day}`] = true; g.addRel('pell', 4); g.trainCha(1); }, next: 'chat' },
          { text: 'Give her a coffee.', if: (g) => g.has('coffee'), do: (g) => { g.take('coffee'); g.addRel('pell', 8); }, next: 'chat' },
          { text: 'Could you mail a letter for Moss? Not through Rourke.', if: (g) => carryingLetter(g), next: 'letter' },
          { text: 'Show her the ledger.', if: (g) => g.has('ledger') && !g.flags.letter_given, next: 'ledger' },
          { text: 'What happens to men who get "transferred"?', if: (g) => g.flags.ch >= 3 && g.relOf('pell') >= 15 && !g.flags.pell_doubt, next: 'doubt' },
          bye(),
        ],
      },
      chat: { text: (g) => amb(g, [
        'Long. They\'re all long. Thanks for asking, though. Nobody asks.',
        'Quiet. Which in here means something\'s about to happen.',
        'My feet hurt and the coffee tastes like the ocean. So — normal.',
        'Lynch told a joke in the break room. About the Ruiz family. Everybody laughed. I didn\'t, and now I\'m "not a team player." Fine. I\'m not on that team.',
        g.relOf('pell') >= 15 && 'My brother called. He got the job — forklifts. He sounded... ordinary. You don\'t know how good ordinary sounds until you\'ve heard the other thing.',
      ]), options: [bye()] },
      letter: {
        text: (g) => g.relOf('pell') >= 10
          ? 'A letter. To a... Ruth Hale. Hale, like the — no. You know what, I didn\'t read the envelope. I\'ll drop it in a box on the mainland tonight. Don\'t make this a habit. Please.'
          : 'I can\'t carry things off the island for inmates. I\'m sorry. I don\'t — I don\'t know you well enough yet. If I\'m wrong about you, I lose everything.',
        do: (g) => { if (g.relOf('pell') >= 10) { sendLetter(g); g.addRel('pell', 3); } },
        options: [bye()],
      },
      doubt: {
        text: 'They go to... other facilities. That\'s what the paperwork says. ...It\'s always Rourke who signs them out. Always at night. Always the same boat. I asked once. He told me to think about my pension. Then he told me what happened to the last officer who asked, and he smiled the whole time. I\'ve thought about it every day since.',
        mood: 'sad', do: (g) => { g.flags.pell_doubt = true; g.addRel('pell', 6); }, options: [bye()],
      },
      ledger: {
        text: 'What is that? ...Where did you GET that? That\'s the warden\'s handwriting. Those are names. Hale, Leland. Pryor, Jonah. "Delivered. Paid." Oh my God. Oh, Jesus Christ. They\'re all — every one of them —',
        mood: 'sad',
        options: [
          { text: 'I need it to reach a reporter. Mara Quint at the Harbor Ledger. Will you mail it?', if: (g) => g.relOf('pell') >= 25, next: 'ledger_yes' },
          { text: 'I need your help getting this out.', if: (g) => g.relOf('pell') < 25, next: 'ledger_no' },
          bye('Forget you saw this.'),
        ],
      },
      ledger_yes: {
        text: 'If I do this, I lose my job. Maybe more than my job. Rourke knows where I park. ...Somebody talked, once, and that\'s the only reason my brother came home. Give it to me. I\'ll take it across myself, tonight, on the staff boat. And you — stay out of trouble. Please. For once, I really, really mean please.',
        do: (g) => { g.take('ledger'); g.flags.letter_given = true; g.flags.letter_day = g.day; g.notify('Pell has the ledger. Keep your head down for two days.', 'good'); g.story.refresh(); },
        options: [bye('Thank you, Dana.')],
      },
      ledger_no: { text: 'I — I can\'t. I don\'t know you well enough to bet my life on you. I\'m sorry. Put it away before somebody sees it. Please. Put it away.', mood: 'sad', options: [bye()] },
    },
  },

  // ───────────────────────── ROURKE ─────────────────────────
  // clipped; numbers, counts, lists; contempt as a uniform; the racism is casual, and that's the point
  rourke: {
    start: () => 'idle',
    nodes: {
      idle: {
        text: (g) => g.heat > 50 ? `${g.profile.number}. I keep a list. You're climbing it. Want to know what's at the top? A boat, boy. And nobody on it ever writes home.` : amb(g, [
          `${g.profile.number}. Move.`,
          'Something you need, inmate? No? Then we\'re done.',
          'Greywater runs on order. You\'re part of the order or you\'re in the way of it. Things in the way get moved.',
          'Hands out of your pockets. Your kind always has something in their pockets.',
          'You been talking to the African? Okafor? Careful. That woman keeps paperwork the way her people keep grudges.',
          'Mattingly\'s harbor mutts think they own the court. Let them have it. Easier to count them when they\'re all in one place.',
          'Twenty-two years. You know how many of you I\'ve watched come off that ferry? Neither do I. I stopped counting faces. I count numbers.',
          g.flags.ch === 1 && 'Six and nine-thirty. Standing. At the bars. I don\'t count twice, and I don\'t ask twice.',
          g.flags.ch === 3 && !g.flags.jonah_taken && 'Count was right this morning. Keep it right.',
          g.flags.jonah_taken && 'Cell 3\'s got a spare bunk now. Don\'t get used to the room.',
          g.flags.entered_office && 'Somebody\'s been at the office door. Scratches on the lock. You wouldn\'t know anything about that. Would you, boy.',
        ]),
        mood: 'angry',
        options: [bye('No, Captain.')],
      },
    },
  },

  // ───────────────────────── CALLOWAY ─────────────────────────
  // soft voice, scripture and shipping law; never threatens directly; never swears; the coldest man on the island
  calloway: {
    start: (g) => (g.flags.met_calloway ? 'idle' : 'intro'),
    nodes: {
      intro: {
        text: (g) => `Ah. ${g.profile.name}. I make a point of meeting everyone eventually. ${bs(g) === 'accountant' ? 'We have a mutual acquaintance — my brother\'s firm. Small world. Smaller island.' : ''} You'll have heard stories about Greywater. Islands breed stories. The truth is simpler: this place doesn't keep men. It keeps time. Serve yours well, and it will serve you.`,
        do: (g) => { g.flags.met_calloway = true; },
        options: [{ text: 'Yes, Warden.', next: null }, { text: 'What happens to the men on the night ferry?', next: 'ferry', if: (g) => g.flags.ch >= 3 }],
      },
      idle: { text: (g) => amb(g, [
        '"Whatsoever a man soweth, that shall he also reap." Galatians. Good day.',
        'Are you sleeping well? Rest is important. The sea air helps, I find.',
        'Keep your numbers clean, inmate. I keep mine.',
        '"And the sea gave up the dead which were in it." Revelation. I have always found that a hopeful line. You may not.',
        'A man is a unit of labour with opinions. The opinions are the expensive part.',
        g.flags.ch >= 3 && 'Under maritime law, a carrier answers for the cargo. Not for the cargo\'s feelings. I think about that more than I should.',
        g.flags.jonah_taken && 'Pryor was a good worker, I\'m told. "Well done, thou good and faithful servant." Some men are simply needed elsewhere.',
      ]), options: [bye(), { text: 'What happens to the men on the night ferry?', next: 'ferry', if: (g) => g.flags.ch >= 3 }] },
      ferry: { text: 'They go where they are needed. Every man has a use, inmate — even the ones the world threw away. Especially those. ...I would be careful which questions I asked, on an island. Islands breed accidents, too. People slip on wet rocks. The sea keeps them.', mood: 'angry', do: (g) => g.addHeat(15), options: [bye()] },
    },
  },

  // ───────────────────────── OKAFOR ─────────────────────────
  // brisk, unsentimental, keeps copies; dark medical humour; swears clinically
  okafor: {
    start: (g) => (g.flags.met_okafor ? 'idle' : 'intro'),
    nodes: {
      intro: {
        text: 'Sit down if you\'re bleeding, stand up if you\'re not. I\'m Nurse Okafor. If you\'re hurt, come here. If you\'re faking, come here anyway — I\'ll find something wrong with you. Everyone in this building has something wrong with them. Most of it has a name. Some of it has a cell number.',
        do: (g) => { g.flags.met_okafor = true; },
        options: [{ text: 'Can you patch me up?', next: 'heal' }, { text: 'Do you know anything about the night transfers?', if: (g) => g.flags.ch >= 3 && !g.has('transferlist') && !g.flags.got_list, next: 'transfers' }, bye('Good to know.')],
      },
      idle: {
        text: (g) => amb(g, [
          'Back again? Show me.',
          'Drink water. Nobody drinks water in here. It\'s the cheapest medicine I have.',
          'Three men from the workshop this week. Mind your fingers. I\'m low on thread and lower on patience.',
          'Had a boy in here Tuesday with a toothbrush in his kidney. Somebody had sharpened it with love. I took it out. He said thank you. Then he asked for it back.',
          'Captain Rourke calls me "the African" when he thinks I can\'t hear. I was born in Baltimore. I can hear. I have very good ears and a very long memory.',
          g.flags.jonah_bruised && !g.flags.jonah_taken && 'Your cellmate came in with ribs like a xylophone. "Fell in the shower." Everybody falls in the shower here. It\'s a very dangerous shower.',
          g.flags.jonah_taken && 'I signed his form. "Fit for transfer." Nineteen, no allergies, good teeth. I keep thinking about the teeth.',
          g.flags.ch >= 4 && 'If you\'re going to do something stupid, do it rested. Sit. Five minutes.',
        ]),
        options: [
          { text: 'Can you patch me up?', next: 'heal' },
          { text: 'Do you know anything about the night transfers?', if: (g) => g.flags.ch >= 3 && !g.has('transferlist') && !g.flags.got_list, next: 'transfers' },
          bye(),
        ],
      },
      heal: { text: 'Hold still. ...Hold still, damn it. There. You\'ll live, which in here is the best I can promise.', do: (g) => { g.heal(100); }, options: [bye('Thanks, Nurse.')] },
      transfers: {
        text: 'I sign "fit for transfer" forms. Every few weeks. Young men, healthy — never the sick ones, never the ones a real prison would bother moving. Blood type, height, teeth. Like livestock papers. I kept copies. I don\'t know why I kept copies. ...Yes, I do. Here. This one came yesterday. You didn\'t get it from me.',
        mood: 'sad',
        do: (g) => { g.give('transferlist'); g.flags.got_list = true; g.notify('Received: Transfer List', 'good'); },
        options: [bye('Thank you.')],
      },
    },
  },

  // ───────────────────────── HANK (delivery driver) ─────────────────────────
  hank: {
    start: (g) => (g.flags.hank_paid ? 'paid' : 'idle'),
    nodes: {
      idle: {
        text: 'Hank Duggan, Bayside Linen. I don\'t talk to inmates, inmates don\'t talk to me. Sheets go in, sheets go out. That\'s the whole poem.',
        options: [
          { text: '($200) What if one bundle of sheets was... heavier than usual?', if: (g) => g.money >= 200, do: (g) => { g.money -= 200; g.flags.hank_paid = true; g.unlockPlan('laundry'); }, next: 'deal' },
          { text: 'Sweet-talk him.', check: { stat: 'cha', dc: 55, pass: 'deal_free', fail: 'nope' } },
          { text: 'Could you post a letter on the mainland? Just a letter.', if: (g) => carryingLetter(g), next: 'letter' },
          bye(),
        ],
      },
      deal: { text: 'I didn\'t hear that. I also didn\'t hear that the cart sits by the truck from two to three, Tuesdays and Fridays, and that I never check the bottom bundle. Didn\'t hear any of it.', options: [bye()] },
      deal_free: { text: '...You remind me of my nephew. He\'s also a crook. Fine. Two to three, Tuesdays and Fridays, bottom of the cart. I never met you.', do: (g) => { g.flags.hank_paid = true; g.unlockPlan('laundry'); }, options: [bye()] },
      nope: { text: 'Nice try. I\'ve got a mortgage, pal, and a wife who\'d kill me before the State did.', options: [bye()] },
      paid: { text: 'I don\'t know you.', options: [{ text: 'Could you post a letter on the mainland?', if: (g) => carryingLetter(g), next: 'letter' }, bye()] },
      letter: { text: 'A letter. Not a person. ...Give it here. There\'s a box outside the laundromat. If anybody asks, it fell out of a pillowcase.', do: (g) => sendLetter(g), options: [bye('Thanks, Hank.')] },
    },
  },
};

export function genericLine(g: Game, kind: string): string {
  return kind === 'guard'
    ? amb(g, ['Move along.', 'Problem?', 'Back to your business, inmate.', `Shouldn't you be at ${g.scheduleNow().name.toLowerCase()}?`, 'Don\'t be the reason we count twice.', 'Get the fuck out of my face.', 'You want something, or you just like looking at me?', g.flags.ch >= 3 && 'Nothing to see. Keep walking.'])
    : amb(g, [
      'What you want?', 'Heard you\'re new. Welcome to the rock.', 'Got smokes? No? Then beat it.', 'They say Moss was here before the walls.', 'Don\'t trust the soup.',
      'You see Rourke, you walk the other way.', 'I\'m out in two years. Two. Fucking. Years.', 'Tide\'s high tonight. You can hear it from the cells.',
      'Man, I don\'t know you. Keep it moving.', 'Some guy got opened up in the C showers last week. Nobody saw nothing. Including me.',
      g.flags.ch >= 2 && 'Heard the boat again last night. Didn\'t sleep after.',
      g.flags.ch >= 3 && 'Kid from B row got transferred last spring. His mom still calls. They tell her he\'s fine.',
      g.flags.jonah_taken && 'Sorry about your bunkie. He was alright.',
      g.flags.viktor_deal === 'refused' && !g.flags.brick_settled && 'Brick\'s looking for you. Just so you know. I didn\'t tell you.',
    ]);
}
