import type { Game } from '../game/game';

export interface DOpt { text: string | ((g: Game) => string); if?: (g: Game) => boolean; do?: (g: Game) => void; next?: string | null; check?: { stat: 'cha' | 'int' | 'str'; dc: number; pass: string; fail: string } }
export interface DNode { text: string | ((g: Game) => string); mood?: 'neutral' | 'angry' | 'happy' | 'sad'; speaker?: string; options?: DOpt[]; do?: (g: Game) => void }
export interface DTree { start: (g: Game) => string; nodes: Record<string, DNode> }

const bye = (t = 'Leave.'): DOpt => ({ text: t, next: null });
const pname = (g: Game) => g.profile.name.split(' ')[0];
const bs = (g: Game) => g.profile.backstory;

export const DIALOGUE: Record<string, DTree> = {
  // ───────────────────────── JONAH ─────────────────────────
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
        text: (g) => `Oh — hey. Hey. You're awake. I'm Jonah. Everybody calls me Kid, which, fine. You're the new one, right? ${g.profile.backstory === 'brawler' ? 'You look like you can handle yourself. That\'s good. That\'s really good.' : 'Don\'t worry, first week\'s the worst. Probably. I\'m on my third week, so I\'ll let you know.'}`,
        mood: 'happy',
        options: [
          { text: (g) => `I'm ${pname(g)}. What do I need to know?`, next: 'rules', do: (g) => g.addRel('jonah', 5) },
          { text: 'Keep it down. I\'m not here to make friends.', next: 'cold', do: (g) => g.addRel('jonah', -5) },
        ],
      },
      rules: {
        text: 'Okay. Okay. Roll call at six and nine-thirty — be in the cell or Rourke writes you up. Meals in the canteen. Get a job, Officer Pell hands them out, she\'s the nice one. And stay off Viktor\'s weights. Ask me how I know.',
        options: [{ text: 'Who should I talk to first?', next: 'who' }, { text: 'Thanks, Kid.', next: null, do: (g) => { g.flags.met_jonah = true; g.addRel('jonah', 3); } }],
      },
      who: {
        text: 'Moss. Old guy, runs the library. He\'s been here since, like, the moon landing. If you want to understand this place, you ask Moss. Wrench in the workshop can get you stuff. And Viktor... Viktor will find you. He finds everybody.',
        do: (g) => { g.flags.met_jonah = true; },
        options: [bye('Got it.')],
      },
      cold: {
        text: 'Sure. Yeah. Nobody is. Just — roll call\'s at six. And nine-thirty. Don\'t be late, they take it out on the whole cell.',
        mood: 'sad', do: (g) => { g.flags.met_jonah = true; }, options: [bye()],
      },
      idle: {
        text: (g) => g.pick([
          'I drew a heron today. On the wall, by my bunk. Don\'t tell Rourke.',
          'You ever see the ocean before here? I hadn\'t. It\'s bigger than I thought. Meaner.',
          `Day ${g.day}. I'm keeping count. ${g.flags.jonah_bruised ? 'Trying to, anyway.' : 'Only a thousand and some to go.'}`,
          'Wrench says if you hum while you work, the time goes faster. I hum all day. Doesn\'t work.',
        ]),
        options: [
          { text: 'Give him a chocolate bar.', if: (g) => g.has('chocolate'), do: (g) => { g.take('chocolate'); g.addRel('jonah', 12); g.mood(6); }, next: 'thanks' },
          bye('See you, Kid.'),
        ],
      },
      thanks: { text: 'For me? Man. Thank you. Seriously. Nobody does stuff like that in here.', mood: 'happy', options: [bye()] },
      bruised: {
        text: 'What? Nothing. I fell. In the shower. It\'s slippery, you know. Really slippery.',
        mood: 'sad',
        options: [
          { text: 'Kid. Who did this?', check: { stat: 'cha', dc: 20, pass: 'bruised_truth', fail: 'bruised_lie' } },
          { text: 'Okay. Be more careful.', next: null },
        ],
      },
      bruised_lie: { text: 'Nobody! God. Just — leave it, okay? Please. It\'s better if you leave it.', mood: 'sad', do: (g) => { g.flags.asked_jonah = true; g.addRel('jonah', 2); }, options: [bye()] },
      bruised_truth: {
        text: 'They — Rourke picked me for the night crew. "Volunteer maintenance." They take you out after lights-out, down to the dock. You load crates onto a boat. Big ones. Heavy. I dropped one and he... Look, I wasn\'t supposed to see what was in it. I didn\'t. I swear I didn\'t.',
        mood: 'sad', do: (g) => { g.flags.asked_jonah = true; g.flags.jonah_truth = true; g.addRel('jonah', 10); },
        options: [{ text: 'What was in the crates?', next: 'crates' }],
      },
      crates: { text: 'Paperwork. Files, like from a doctor. And — names. Lists of names. Some of them were guys who got transferred. Guys who were in this block. I don\'t know. Maybe it\'s nothing. Talk to Moss. Moss always knows.', mood: 'sad', options: [bye('I will.')] },
      warn: {
        text: 'What\'s that paper? ...That\'s my name. Why is my name on that? Transfer to where? What\'s Meridian? I didn\'t ask for a transfer, I\'ve got family coming to visit in March, I —',
        mood: 'sad',
        options: [
          { text: 'I won\'t let them take you.', do: (g) => { g.flags.warned_jonah = true; g.addRel('jonah', 15); }, next: 'promise' },
          { text: 'I don\'t know yet. But I\'m going to find out.', do: (g) => { g.flags.warned_jonah = true; g.addRel('jonah', 8); }, next: 'promise' },
        ],
      },
      promise: { text: 'Okay. Okay. I trust you. I don\'t know why, but I do. Just... if they come at night, wake up. Please wake up.', mood: 'sad', options: [bye()] },
      gone: { text: '(Jonah\'s bunk is stripped bare. Just a heron, drawn in pencil on the wall.)', options: [bye('...')] },
    },
  },

  // ───────────────────────── MOSS ─────────────────────────
  moss: {
    start: (g) => {
      if (!g.flags.met_moss) return 'intro';
      if (g.flags.ch >= 4 && !g.flags.safe_hint) return 'safe';
      if (g.flags.jonah_taken && !g.flags.moss_after) return 'after';
      if (g.flags.ch >= 2 && !g.flags.moss_ferry && g.relOf('moss') >= 10) return 'ferry';
      if (g.flags.ch >= 2 && !g.flags.moss_ferry) return 'notyet';
      return 'idle';
    },
    nodes: {
      intro: {
        text: (g) => `Another new face. Sit, if you like — chairs are free, it's the only thing in here that is. They call me Moss. I've been at Greywater thirty-nine years. ${bs(g) === 'accountant' ? 'You\'re the bookkeeper. The one from Calloway Maritime. Interesting. The warden\'s family business, you know.' : 'I know what you\'re in for. I know what everyone\'s in for. It\'s mostly the same thing: bad luck with good lawyers on the other side.'}`,
        options: [
          { text: 'Thirty-nine years. How?', next: 'how' },
          { text: 'What can you tell me about this place?', next: 'place' },
        ],
      },
      how: { text: 'One day at a time. That\'s not wisdom, that\'s just arithmetic. You\'ll learn it too, one way or another. Either you live in here, or you live toward the door. Both are honest. Just don\'t do the third thing — don\'t stop living.', do: (g) => { g.flags.met_moss = true; g.addRel('moss', 5); }, options: [{ text: 'And the place?', next: 'place' }, bye('Thanks, Moss.')] },
      place: {
        text: 'Greywater was a quarantine station before it was a prison. 1931. Built on rock, for people nobody wanted on the mainland. The walls are newer than the bones. Remember that. The walls are newer than the bones.',
        do: (g) => { g.flags.met_moss = true; g.addRel('moss', 5); },
        options: [{ text: 'What does that mean?', next: 'bones' }, bye('I\'ll remember.')],
      },
      bones: { text: 'Means old places have old ways in and out, and new men forget to look for them. Come back and talk to me when you\'ve been here long enough to have a real question. Bring a book back, if you take one. I keep count.', options: [bye()] },
      notyet: { text: (g) => g.pick(['Reading?  Good. A mind is the one cell they can\'t search.', 'Not today. My hip is lying to me about the weather again. Come back when we know each other better.', 'Get some days under you. Then we\'ll talk.']), options: [
        { text: 'Return a book. (+rel)', if: (g) => g.has('book'), do: (g) => { g.take('book'); g.addRel('moss', 10); g.notify('Moss appreciates that.'); }, next: null },
        { text: 'Offer cigarettes.', if: (g) => g.has('cigs'), do: (g) => { g.take('cigs'); g.addRel('moss', 8); }, next: null },
        bye()] },
      ferry: {
        text: 'You\'ve been watching. Good. Then you\'ve heard the boat. Most nights it\'s supplies. Some nights it isn\'t. Men get "transferred" after midnight — no paperwork in the morning, no family told. My friend Leland Hale went in 2009. They said Fairview Correctional. I wrote to Fairview for six years. They never had a Leland Hale.',
        mood: 'sad',
        options: [{ text: 'Where do they go?', next: 'ferry2' }],
      },
      ferry2: {
        text: 'I don\'t know. That\'s the honest answer, and I am tired of it. But I know this: under Block A, there\'s an old storm drain from the quarantine days. They poured concrete over the boiler room — Cell 3, your cell — but they never filled the drain. It runs under the yard and out past the wall to the sea.',
        options: [{ text: 'You\'re telling me how to escape?', next: 'ferry3' }],
      },
      ferry3: {
        text: 'I\'m telling you what\'s true. What you do with the truth is your business. If you dig, dig under your bunk where the guards don\'t look. Wrench can make you a tool. And if you stay — stay with your eyes open. Either way, keep that boy Jonah close. Rourke\'s been watching him.',
        do: (g) => { g.flags.moss_ferry = true; g.flags.moss_drain = true; g.addRel('moss', 10); g.unlockPlan('drain'); },
        options: [bye('Thank you, Moss.')],
      },
      after: {
        text: 'They took the boy. I heard. Thirty-nine years I\'ve kept my head down and called it survival. I am done calling it that. The warden keeps a ledger — he\'s old-fashioned, doesn\'t trust computers. If there\'s proof of where they went, it\'s in his office. In his safe.',
        mood: 'angry',
        do: (g) => { g.flags.moss_after = true; },
        options: [{ text: 'How do I open a safe?', next: 'safe' }],
      },
      safe: {
        text: 'Calloway is a sentimental man. Sentimental men use birthdays. He had a daughter, Clara. She drowned off that dock in \'98 — that\'s why he took this post, they say. There was a photograph of her in the old archive here, the one by the wall. Look there.',
        do: (g) => { g.flags.safe_hint = true; },
        options: [bye('I\'ll look.')],
      },
      idle: {
        text: (g) => g.pick([
          'Thirty-nine years and the soup is still Tuesday soup. Some things are eternal.',
          'Read the books on the bottom shelf. Nobody bends down here — that\'s where the good ones hide.',
          `You're carrying yourself differently, ${pname(g)}. Prison either hardens you or sharpens you. Try to be sharpened.`,
          'The tide turns at four in the morning. Sound carries over water then. Listen and you hear things.',
          g.flags.ledger ? 'You have it, don\'t you. I can see it on your face. Be careful who else can see it.' : 'Keep your eyes open. That\'s all an old man can tell you for free.',
        ]),
        options: [
          { text: 'Return a book.', if: (g) => g.has('book'), do: (g) => { g.take('book'); g.addRel('moss', 6); g.give('cigs'); g.notify('Moss slips you a pack of cigarettes for your trouble.'); }, next: null },
          bye('Take care, Moss.'),
        ],
      },
    },
  },

  // ───────────────────────── WRENCH ─────────────────────────
  wrench: {
    start: (g) => {
      if (!g.flags.met_wrench) return 'intro';
      if (g.flags.moss_drain && !g.flags.wrench_dig) return 'dig';
      if (g.has('impression') && !g.flags.wrench_key) return 'key';
      return 'idle';
    },
    nodes: {
      intro: {
        text: 'Hey hey, new blood! Teo Alvarez. Wrench. Because I fix things — not because I hit people with wrenches. Mostly. Ha! You need something, I can probably make it. You need something I can\'t make, it doesn\'t exist. Or it\'s expensive.',
        mood: 'happy',
        options: [
          { text: 'What do you sell?', next: null, do: (g) => { g.flags.met_wrench = true; g.openShop('wrench'); } },
          { text: 'How does crafting work in here?', next: 'craft' },
          { text: 'Nice to meet you, Wrench.', next: null, do: (g) => { g.flags.met_wrench = true; g.addRel('wrench', 5); } },
        ],
      },
      craft: {
        text: 'Simple stuff you can make anywhere — bedsheets into a rope, wire and a toothbrush into a pick. Serious stuff needs a workbench, which is here, which is mine, which you can use if you\'re nice to me. Open your inventory and look at the crafting list. And don\'t let a screw see you doing it, eh?',
        do: (g) => { g.flags.met_wrench = true; g.addRel('wrench', 5); }, options: [{ text: 'Show me your stock.', next: null, do: (g) => g.openShop('wrench') }, bye()],
      },
      dig: {
        text: 'Moss talked to you, huh? I can tell. You got the look. Okay — a digging tool. Spoon from the canteen, a piece of scrap from my bin, and tape. Wrap it like this... see? Tight. Your hands will hate you. Your future self will love you.',
        do: (g) => { g.flags.wrench_dig = true; g.addRel('wrench', 5); g.notify('Recipe learned: Digging Tool', 'good'); },
        options: [{ text: 'Thanks. What else do you have?', next: null, do: (g) => g.openShop('wrench') }, bye()],
      },
      key: {
        text: 'Is that — a soap impression? Of a STAFF key? Who are you, man? Okay. Okay okay okay. Soap, plus a scrap, plus a file. Workbench only. You grind it down until the teeth match the shape. Takes a steady hand and a smart head.',
        do: (g) => { g.flags.wrench_key = true; g.addRel('wrench', 5); g.notify('Recipe learned: Copied Staff Key', 'good'); },
        options: [bye('I owe you.')],
      },
      idle: {
        text: (g) => g.pick([
          'You know what\'s funny? Nothing. Nothing in here is funny. Ha! That\'s the joke.',
          'My cousin says the ferry captain plays cards with Rourke. Big money. Prison money. Think about it.',
          'Need a hand? Literally, I have two. Selling one. Kidding. Unless...',
          `${pname(g)}! My favorite customer. Don't tell the others.`,
        ]),
        mood: 'happy',
        options: [{ text: 'Let\'s trade.', next: null, do: (g) => g.openShop('wrench') }, bye()],
      },
    },
  },

  // ───────────────────────── VIKTOR ─────────────────────────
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
        text: (g) => `You are standing in my sun. ...It's alright. New people don't know where the sun is yet. I am Viktor. ${bs(g) === 'brawler' ? 'I heard about you. Hospital, the other man. That is a useful kind of reputation.' : bs(g) === 'grifter' ? 'I heard about you. A bridge. I respect a man who sells what isn\'t his.' : ''} In here, everybody pays rent. Money, or favors. I prefer favors. Favors build relationships.`,
        options: [
          { text: 'What kind of favor?', next: 'favor' },
          { text: 'I don\'t pay rent to anybody.', next: 'refuse' },
        ],
      },
      favor: {
        text: 'Small thing. There is a package in the laundry cart. Bring it to me. Don\'t open it, don\'t get caught with it. That\'s all. You do this, you have a friend in Greywater. A friend is worth more than a key.',
        options: [
          { text: 'Fine. I\'ll get it.', do: (g) => { g.flags.met_viktor = true; g.flags.viktor_deal = 'accepted'; g.addRel('viktor', 5); }, next: null },
          { text: 'Find someone else.', next: 'refuse' },
        ],
      },
      refuse: {
        text: 'Hm. That\'s a choice. Choices are good — they tell people who you are. Brick will want to discuss your choice with you. Don\'t take it personally. It\'s just accounting.',
        mood: 'angry',
        do: (g) => { g.flags.met_viktor = true; g.flags.viktor_deal = 'refused'; g.addRel('viktor', -15); g.makeHostile('brick'); g.notify('Brick is coming for you. Win the fight — or lose it. Either way, it settles things.', 'warn'); },
        options: [bye()],
      },
      waiting: { text: 'The laundry cart. I am a patient man, but I am also a busy one.', options: [bye()] },
      deliver: {
        text: 'Good. Very good. You didn\'t open it — I can tell, the tape is still crooked. Here. For your trouble. And from now on, if you need something the commissary doesn\'t sell, you come to me.',
        mood: 'happy',
        do: (g) => { g.take('package'); g.money += 60; g.flags.viktor_deal = 'done'; g.addRel('viktor', 20); g.notify('+$60. Viktor will trade with you now.', 'good'); },
        options: [{ text: 'Let\'s see what you have.', next: null, do: (g) => g.openShop('viktor') }, bye()],
      },
      refused: { text: 'Brick is still looking for you. He is not very good at finding things, but he is very good at everything after.', options: [bye()] },
      idle: {
        text: (g) => g.flags.ledger ? 'You have something heavy on you. Not in your pockets. In your eyes. Whatever it is — I never saw you.' : g.pick(['Business is good. Business is always good in here.', 'The warden and I have an understanding. He doesn\'t see me, I don\'t see him.', 'Sun\'s out. Enjoy it. They ration that too, eventually.']),
        options: [
          { text: 'Let\'s trade.', if: (g) => g.flags.viktor_deal === 'done' || g.flags.brick_settled, do: (g) => g.openShop('viktor'), next: null },
          { text: 'What do you know about the night transfers?', if: (g) => g.flags.ch >= 3 && !g.flags.viktor_meridian, next: 'meridian' },
          bye(),
        ],
      },
      meridian: {
        text: 'Meridian Salvage. Ships out of nowhere, flies no flag. They need hands that nobody will miss. The warden sells them hands. I sell cigarettes. We both have customers. ...I don\'t like it, if you are wondering. But I am not a hero, and neither are you. Probably.',
        do: (g) => { g.flags.viktor_meridian = true; }, options: [bye()],
      },
    },
  },

  // ───────────────────────── BRICK ─────────────────────────
  brick: {
    start: (g) => (g.flags.brick_settled ? 'after' : g.flags.viktor_deal === 'refused' ? 'threat' : 'idle'),
    nodes: {
      threat: { text: 'Viktor says you got a problem with rent. I fix problems.', mood: 'angry', options: [{ text: 'Then let\'s fix it. (Fight — press SPACE to punch)', next: null }, { text: 'Fine. I\'ll do the favor.', do: (g) => { g.flags.viktor_deal = 'accepted'; g.calm('brick'); g.notify('Viktor wants a package from the laundry cart.'); }, next: null }] },
      after: { text: 'We\'re square. Don\'t make it un-square.', options: [bye()] },
      idle: { text: 'What.', options: [bye()] },
    },
  },

  // ───────────────────────── PELL ─────────────────────────
  pell: {
    start: (g) => {
      if (!g.flags.met_pell) return 'intro';
      if (g.has('ledger') && !g.flags.letter_given) return 'ledger';
      if (!g.player.job) return 'job';
      return 'idle';
    },
    nodes: {
      intro: {
        text: (g) => `${g.profile.number}? I'm Officer Pell. Look — I'm not going to give you a speech. Follow the schedule, don't make trouble, and you and I will get along fine. If you've got a problem, you can come to me. I mean that. Most of the others won't.`,
        options: [
          { text: 'I need a job.', next: 'job', do: (g) => { g.flags.met_pell = true; } },
          { text: 'Why are you different from the others?', next: 'diff', do: (g) => { g.flags.met_pell = true; } },
        ],
      },
      diff: { text: 'I\'m not. Not yet. Ask me again in five years. ...My brother did time. Not here. Somewhere better than here, and it still nearly killed him. So I say please. It costs nothing.', options: [{ text: 'I need a job.', next: 'job' }, bye('Thanks, Officer.')], do: (g) => g.addRel('pell', 8) },
      job: {
        text: 'Work keeps the days moving, and it looks good at your parole review. What\'ll it be? Laundry\'s hot, kitchen\'s greasy, the workshop\'s loud, and the library is... Moss. All pay commissary credit.',
        options: [
          { text: 'Laundry ($6/shift)', do: (g) => g.setJob('laundry'), next: 'jobok' },
          { text: 'Kitchen ($5/shift + food)', do: (g) => g.setJob('kitchen'), next: 'jobok' },
          { text: 'Workshop ($7/shift, needs STR 20)', if: (g) => g.stats.str >= 20, do: (g) => g.setJob('workshop'), next: 'jobok' },
          { text: 'Library ($4/shift, +INT)', do: (g) => g.setJob('library'), next: 'jobok' },
          bye('Not right now.'),
        ],
      },
      jobok: { text: 'Done. Shifts are eight to noon. Find a work station in your assigned area and get to it. Don\'t make me regret it.', options: [bye('Thanks.')] },
      idle: {
        text: (g) => g.relOf('pell') >= 25
          ? g.pick(['You\'re doing alright. I see it, even if the review board doesn\'t yet.', 'Rourke\'s been asking about you. I told him you\'re boring. Keep being boring.', 'I hate the night shift. You can hear the boat from the tower. I don\'t like what I hear.'])
          : g.pick(['Keep moving, ' + g.profile.number + '.', 'Everything alright?', 'Schedule\'s on the board. Stick to it.']),
        options: [
          { text: 'Ask for a different job.', next: 'job' },
          { text: 'How\'s your shift going? (+rel)', if: (g) => !g.flags[`pellchat_${g.day}`], do: (g) => { g.flags[`pellchat_${g.day}`] = true; g.addRel('pell', 4); g.trainCha(1); }, next: 'chat' },
          { text: 'Give her a coffee.', if: (g) => g.has('coffee'), do: (g) => { g.take('coffee'); g.addRel('pell', 8); }, next: 'chat' },
          { text: 'What happens to men who get "transferred"?', if: (g) => g.flags.ch >= 3 && g.relOf('pell') >= 15 && !g.flags.pell_doubt, next: 'doubt' },
          bye(),
        ],
      },
      chat: { text: (g) => g.pick(['Long. They\'re all long. Thanks for asking, though. Nobody asks.', 'Quiet, which in here means something\'s about to happen.', 'My feet hurt and the coffee tastes like the ocean. So — normal.']), options: [bye()] },
      doubt: {
        text: 'They go to... other facilities. That\'s what the paperwork says. ...It\'s Rourke who signs them out, always at night, always the same boat. I asked once. He told me to think about my pension. I\'ve been thinking about it ever since.',
        mood: 'sad', do: (g) => { g.flags.pell_doubt = true; g.addRel('pell', 6); }, options: [bye()],
      },
      ledger: {
        text: 'What is that? ...Where did you GET that? That\'s — that\'s the warden\'s handwriting. Those are names. Hale, Leland. Pryor, Jonah. "Delivered. Paid." Oh my God.',
        mood: 'sad',
        options: [
          { text: 'I need it to reach a reporter. Mara Quint at the Harbor Ledger. Will you mail it?', if: (g) => g.relOf('pell') >= 25, next: 'ledger_yes' },
          { text: 'I need your help getting this out.', if: (g) => g.relOf('pell') < 25, next: 'ledger_no' },
          bye('Forget you saw this.'),
        ],
      },
      ledger_yes: {
        text: 'If I do this, I lose my job. Maybe more. ...My brother would have died in a place like this if somebody hadn\'t talked. Give it to me. I\'ll take it off the island myself, tonight. Stay out of trouble. Please. For once, really, please.',
        do: (g) => { g.take('ledger'); g.flags.letter_given = true; g.flags.letter_day = g.day; g.notify('Pell has the ledger. Keep your head down for two days.', 'good'); g.story.refresh(); },
        options: [bye('Thank you, Dana.')],
      },
      ledger_no: { text: 'I — I can\'t. I don\'t know you well enough to bet my life on you. I\'m sorry. Put that away before someone sees it.', mood: 'sad', options: [bye()] },
    },
  },

  // ───────────────────────── ROURKE ─────────────────────────
  rourke: {
    start: () => 'idle',
    nodes: {
      idle: {
        text: (g) => g.heat > 50 ? `${g.profile.number}. I've got a list, and you're climbing it. Know what happens at the top of the list?` : g.pick([`${g.profile.number}. Move along.`, 'Something you need, inmate? No? Then we\'re done.', 'Greywater runs on order. You\'re either part of the order or you\'re in the way of it.']),
        mood: 'angry',
        options: [bye('No, Captain.')],
      },
    },
  },

  // ───────────────────────── CALLOWAY ─────────────────────────
  calloway: {
    start: (g) => (g.flags.met_calloway ? 'idle' : 'intro'),
    nodes: {
      intro: {
        text: (g) => `Ah. ${g.profile.name}. I make a point of meeting everyone eventually. ${bs(g) === 'accountant' ? 'We have a mutual acquaintance — my brother\'s firm. Small world. Smaller island.' : ''} You may have heard stories about Greywater. Islands breed stories. The truth is simpler: this place doesn't keep men. It keeps time. Serve yours well, and it will serve you.`,
        do: (g) => { g.flags.met_calloway = true; },
        options: [{ text: 'Yes, Warden.', next: null }, { text: 'What happens to the men on the night ferry?', next: 'ferry', if: (g) => g.flags.ch >= 3 }],
      },
      idle: { text: (g) => g.pick(['"Whatsoever a man soweth, that shall he also reap." Galatians. Good day.', 'Are you sleeping well? Rest is important. The sea air helps, I find.', 'Keep your numbers clean, inmate. I do.']), options: [bye(), { text: 'What happens to the men on the night ferry?', next: 'ferry', if: (g) => g.flags.ch >= 3 }] },
      ferry: { text: 'They go where the state sends them. Where they are needed. Every man has a use, inmate — even the ones the world threw away. Especially those. ...I would be careful about the questions you ask. Islands also breed accidents.', mood: 'angry', do: (g) => g.addHeat(15), options: [bye()] },
    },
  },

  // ───────────────────────── OKAFOR ─────────────────────────
  okafor: {
    start: (g) => (g.flags.met_okafor ? 'idle' : 'intro'),
    nodes: {
      intro: {
        text: 'Sit down if you\'re bleeding, stand up if you\'re not. I\'m Nurse Okafor. If you\'re hurt, come here. If you\'re faking, come here anyway — I\'ll find something wrong with you. Everyone in this place has something wrong with them.',
        do: (g) => { g.flags.met_okafor = true; },
        options: [{ text: 'Can you patch me up?', next: 'heal' }, bye('Good to know.')],
      },
      idle: {
        text: (g) => g.pick(['Back again? Show me.', 'Drink water. Nobody drinks water in here. It\'s the cheapest medicine there is.', 'I\'ve stitched up three men from the workshop this week. Mind your fingers.']),
        options: [
          { text: 'Can you patch me up?', next: 'heal' },
          { text: 'Do you know anything about the night transfers?', if: (g) => g.flags.ch >= 3 && !g.has('transferlist') && !g.flags.got_list, next: 'transfers' },
          bye(),
        ],
      },
      heal: { text: 'Hold still. ...There. You\'ll live, which in here is the best I can promise.', do: (g) => { g.heal(100); }, options: [bye('Thanks, Nurse.')] },
      transfers: {
        text: 'I sign "fit for transfer" forms. Every few weeks. Healthy young men, never the sick ones — never the ones a real prison would want to move. I kept copies. I don\'t know why I kept copies. ...Here. This one came yesterday. Take it. You didn\'t get it from me.',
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
        text: 'Hank Duggan, Bayside Linen. I don\'t talk to inmates, inmates don\'t talk to me, the sheets go in, the sheets go out. That\'s the whole poem.',
        options: [
          { text: '($200) What if one bundle of sheets was... heavier than usual?', if: (g) => g.money >= 200, do: (g) => { g.money -= 200; g.flags.hank_paid = true; g.unlockPlan('laundry'); }, next: 'deal' },
          { text: 'Sweet-talk him.', check: { stat: 'cha', dc: 55, pass: 'deal_free', fail: 'nope' } },
          bye(),
        ],
      },
      deal: { text: 'I didn\'t hear that. I also didn\'t hear that the cart sits by the truck from two to three, Tuesdays and Fridays, and I don\'t check the bottom bundle. Didn\'t hear any of it.', options: [bye()] },
      deal_free: { text: '...You remind me of my nephew. He\'s also a crook. Fine. Two to three, Tuesdays and Fridays, bottom of the cart. I never met you.', do: (g) => { g.flags.hank_paid = true; g.unlockPlan('laundry'); }, options: [bye()] },
      nope: { text: 'Nice try. I\'ve got a mortgage, pal.', options: [bye()] },
      paid: { text: 'I don\'t know you.', options: [bye()] },
    },
  },
};

export function genericLine(g: Game, kind: string): string {
  return kind === 'guard'
    ? g.pick(['Move along.', 'Problem?', 'Back to your business, inmate.', `Shouldn't you be at ${g.scheduleNow().name.toLowerCase()}?`])
    : g.pick(['What you want?', 'Heard you\'re new. Welcome to the rock.', 'Got smokes? No? Then beat it.', 'They say Moss has been here since before the walls.', 'Don\'t trust the soup.', 'You see Rourke, you walk the other way.', 'I\'m out in two years. Two. Years.', 'Tide\'s high tonight. You can hear it from the cells.']);
}
