// Greywater — dialogue for gang leaders, gang members, guards (bribes & informing), extortion and the new fish.
// Registered into the shared DIALOGUE table at import time so the existing dialogue UI can show it.
import type { Game } from '../game/game';
import { DIALOGUE, DTree, DOpt, DNode } from './dialogue';
import { FACTIONS, FID, GUARD_PROFILES, LORE_RUMOURS } from './factions';
import { SERVICES, SMUGGLE, Service } from '../game/guards';
import { ITEMS } from './items';

const bye = (t = 'Leave.'): DOpt => ({ text: t, next: null });
const U = (g: Game) => g.uw;
const N = (g: Game) => g.uw.cur!;
const first = (g: Game) => g.profile.name.split(' ')[0];
const st = (g: Game, f: FID) => g.uw.s.stand[f];

// ───────── shared leader options ─────────
function jobOpts(f: FID): DOpt[] {
  return [
    { text: 'It\'s done.', if: (g) => !!U(g).s.job?.done && U(g).s.job!.fid === f, next: 'job_paid' },
    { text: 'About that errand...', if: (g) => !!U(g).s.job && !U(g).s.job!.done && U(g).s.job!.fid === f, next: 'job_wait' },
    { text: (g) => U(g).s.joined === f ? 'Got anything for me today?' : 'Got any work? I\'m good for it.', if: (g) => !U(g).s.job && (U(g).s.jobDay[f] || 0) < g.day && st(g, f) > -20, next: 'job_new' },
  ];
}
function jobNodes(f: FID, voice: { give: string; wait: string; paid: string; none: string }): Record<string, DNode> {
  return {
    job_new: {
      text: (g) => { const j = U(g).offerJob(f); return j ? `${voice.give} ${j.text}` : voice.none; },
      options: [{ text: 'On it.', next: null }, { text: 'On second thought — no.', do: (g) => { const j = U(g).s.job; if (j?.kind === 'deliver') { g.take('cigs'); g.take('cigs'); } U(g).s.job = null; U(g).adjust(f, -1, '', true); }, next: null }],
    },
    job_wait: { text: (g) => `${voice.wait} ${U(g).s.job?.text || ''}`, options: [bye('Working on it.')] },
    job_paid: {
      text: voice.paid,
      do: (g) => {
        const j = U(g).s.job; if (!j) return;
        if (j.kind === 'collect') { if (g.count('cigs') >= 2) { g.take('cigs'); g.take('cigs'); } else { U(g).adjust(f, -6, 'you came back short'); U(g).s.job = null; return; } }
        if (j.kind === 'supply') { let n = 0; for (const it of ['apple', 'bread', 'apple', 'bread']) if (n < 2 && g.take(it)) n++; if (n < 2) { g.notify('You don\'t have two pieces of fruit or bread on you.', 'warn'); return; } }
        U(g).payJob();
      },
      options: [bye()],
    },
  };
}
// solo, in a crew, or running your own: one at a time (see src/game/crew.ts)
const free = (g: Game) => !U(g).s.joined && !U(g).s.init && !U(g).crew.founded;
const ini = (g: Game, f: FID) => (U(g).s.init?.fid === f ? U(g).s.init! : null);
const joinOpts = (f: FID, ask: string): DOpt[] => [
  { text: ask, if: (g) => free(g) && (U(g).s.initFail[f] || 0) <= g.day && st(g, f) >= FACTIONS[f].joinNeed && !(f === 'count' && U(g).s.snitch > 0), next: 'join' },
  { text: ask, if: (g) => free(g) && (st(g, f) < FACTIONS[f].joinNeed || (U(g).s.initFail[f] || 0) > g.day || (f === 'count' && U(g).s.snitch > 0)), next: 'notyet' },
  { text: 'How\'s my initiation looking?', if: (g) => !!ini(g, f) && !ini(g, f)!.ready && !['report', 'test'].includes(ini(g, f)!.stage || ''), next: 'init_wait' },
  { text: (g) => (U(g).ini.s?.paidFor ? 'He paid. I paid it for him, actually.' : 'He can\'t pay. Says next week.'), if: (g) => ini(g, f)?.stage === 'report', next: 'hit_brief' },
  { text: 'Three clean days, Sol. Like you asked.', if: (g) => f === 'count' && ini(g, f)?.stage === 'test', next: 'init_test' },
  { text: (g) => (f === 'table' && ini(g, f)!.alt ? 'Here\'s your parcel. Two nights. Still taped.' : 'It\'s done.'), if: (g) => !!ini(g, f)?.ready && !(f === 'count' && ini(g, f)!.brag), next: 'init_done' },
  { text: 'It\'s done.', if: (g) => f === 'count' && !!ini(g, f)?.ready && !!ini(g, f)!.brag, next: 'init_brag' },
  { text: 'I want out.', if: (g) => U(g).s.joined === f, next: 'leave' },
];

export const FX_DIALOGUE: Record<string, DTree> = {
  // ───────────────────────── GAFF (Dock Boys) ─────────────────────────
  gaff: {
    start: (g) => (!g.flags.met_gaff ? 'intro' : 'idle'),
    nodes: {
      intro: {
        text: (g) => `You're the one in Cell Three. With the Kid. ${g.flags.viktor_deal === 'refused' ? 'Heard you told the landlord no. To his face. I\'ve been here two years and I\'ve only seen that once, and it was me, and I pissed blood for a week after. Worth it.' : g.flags.viktor_deal ? 'Heard you\'re running packages for the landlord already. Fast work. Shame about who for. That old Russian fuck pays you in pennies and calls it family.' : 'Haven\'t picked a table yet. Smart. Everybody here wants to seat you. Some of them want to seat you on your face.'} I'm Gaff. These are the Dock Boys. The court's ours, the east end of the block's ours, and by summer the rest of this shithole will be too.`,
        do: (g) => { g.flags.met_gaff = true; U(g).adjust('pier', 2, '', true); },
        options: [
          { text: 'Why "Gaff"?', next: 'name' },
          { text: 'Who are the Dock Boys?', next: 'what' },
          bye('Good luck with summer.'),
        ],
      },
      name: { text: 'A gaff\'s a hook on a pole. You use it to drag the big fish onto the boat after somebody else did the hard part of catching it. ...I was twelve. Guys on the pier thought it was funny. So I took one to the next motherfucker who laughed. Nobody laughed after that.', options: [{ text: 'Who are the Dock Boys?', next: 'what' }, bye()] },
      what: {
        text: 'Ninth Street docks. Most of us grew up under the same pier, hauling nets for men who paid on Friday if they felt like it. Then we came here and found out it\'s the same fucking pier. Viktor\'s just the guy with the cash box. We tax the fish, we fence what walks out of the workshop, and nobody — nobody — lays a hand on one of us without it coming back on him twice. Last guy who tried pisses through a tube now.',
        options: [...joinOpts('pier', 'I want in.'), bye('Noted.')],
      },
      idle: {
        text: (g) => {
          const u = U(g);
          if (u.s.joined === 'pier') return g.pick(['There he is. Orange looks good on you.', 'The landlord\'s men are counting us. Let \'em count. Count the teeth on the floor while they\'re at it.', `Keep your chin up, ${first(g)}. Dock Boys don't bow.`]);
          if (st(g, 'pier') <= -30) return 'You got a lot of fucking nerve walking onto my court. Turn around before I find out how much.';
          if (u.s.joined === 'table') return 'Look who it is. The landlord\'s new tenant. What, he send you to collect? Tell him to come himself. Oh wait, his knees.';
          return g.pick(['Fish. You still breathing? Good. That means somebody\'s been paying for you.', 'You want something or you just like the view? The court\'s got the best one. You can see the boat from here at night.', 'The landlord\'s getting slow. You can see it in how he sits. Old lions sit like that right before the young ones eat them.', 'See that Nazi piece of shit by the fence? Kroll. Every time he opens his mouth I get a little closer to doing life.']);
        },
        mood: 'neutral',
        options: [
          ...jobOpts('pier'),
          ...joinOpts('pier', 'I want in.'),
          { text: 'Let\'s see what the Dock Boys are selling.', if: (g) => !U(g).eco.refuses('pier'), do: (g) => U(g).eco.openMarket('pier'), next: null },
          { text: 'Rourke\'s night boat. Your boys load it, don\'t they?', if: (g) => g.flags.ch >= 3 && !g.flags.gaff_ferry, next: 'ferry' },
          { text: 'What are the Dock Boys about?', next: 'what' },
          bye(),
        ],
      },
      notyet: { text: (g) => U(g).s.snitch > 0 ? 'I don\'t do business with rats. Get the fuck off my court.' : (g.flags.yard_joke || 0) >= g.day ? 'Look who it is. The track star. Nah, man. Come back when people stop doing the little running thing with their arms when you walk past.' : (U(g).s.initFail.pier || 0) > g.day ? 'You had a shot. Come back when people stop telling the story.' : 'In? You haven\'t done shit. Run a job for me. Pay the tax. Let people see your face on the court. Bleed a little where they can see it. Then ask.', options: [bye()] },
      join: {
        text: 'Okay. Here\'s how it works. You don\'t apply. You survive. Three of my boys stomp you behind the south bleachers for thirteen seconds, and I count. You can swing back — most do, it\'s a good look. What you can\'t do is run. A man who runs from his own brothers runs from everybody. After that you\'re Ninth Street till they bury you, and they will bury you in orange.',
        mood: 'neutral',
        options: [{ text: 'Set the time.', do: (g) => U(g).startInit('pier'), next: 'join_set' }, { text: 'Thirteen seconds of what, exactly?', next: 'join_what' }, { text: 'That\'s not a crew, that\'s an assault.', next: 'war' }],
      },
      join_what: { text: 'Of the best day of your life, fish. Fists and feet. Nobody goes for the eyes, nobody uses metal, nobody kicks you in the head once you\'re down. Those are the rules. We\'re not animals. We\'re just poor and pissed off.', options: [{ text: 'Set the time.', do: (g) => U(g).startInit('pier'), next: 'join_set' }, bye('Let me think about it.')] },
      join_set: { text: (g) => `${U(g).s.init?.aday === g.day ? 'Today. Three o\'clock.' : 'Tomorrow. Three o\'clock.'} Behind the south bleachers, where the tower can\'t see and the screws don\'t give a shit. Eat something first. Not too much — Nico threw up on the last guy.`, options: [bye('Three o\'clock.')] },
      war: { text: 'Everything in here\'s an assault. Most people just take theirs slowly, a little every day, and say thank you, sir. Door\'s open when you grow a spine.', options: [bye()] },
      init_wait: { text: (g) => (U(g).s.init?.aday === g.day ? 'Three o\'clock. South bleachers. Stop looking at me like that, it\'s a hug with extra steps.' : 'Tomorrow, three, south bleachers. Don\'t spend the night thinking about it. Everybody does. Doesn\'t help.'), options: [bye()] },
      init_done: { text: '...Yeah. I heard. Half the yard heard. You spat a tooth at Nico, man, he\'s telling everybody. Here — orange. Tie it on your arm. You\'re a Dock Boy now. Somebody touches you, they touch all of us, and then we touch their whole fucking family.', mood: 'happy', do: (g) => U(g).join('pier'), options: [bye('Ninth Street.')] },
      leave: { text: 'Out. Nobody leaves the pier dry, you know that? ...Fine. Take it off. But the next time you\'re alone in the shower with your eyes shut, don\'t expect anybody to hear you. Don\'t expect anybody to be looking.', mood: 'angry', options: [{ text: 'Take the orange off.', do: (g) => { U(g).leave('pier', 'Gaff doesn\'t forgive that.'); U(g).adjust('pier', -40, 'you walked out on the Dock Boys'); U(g).s.hit = { fid: 'pier', why: 'left' }; }, next: null }, bye('Forget I said it.')] },
      ferry: {
        text: 'Two packs a crate. Rourke picks a few of us after lights-out, walks us down to the dock, we load, we come back. Easy. Except Teddy Ruiz went down to load one night and didn\'t come back up. Rourke says he got transferred. Teddy couldn\'t spell transferred. Rourke called him "the little taco" the whole walk down. ...Don\'t look at me like that. You think I don\'t know what I\'m loading? I know. I just don\'t know what the fuck to do about it.',
        mood: 'sad', do: (g) => { g.flags.gaff_ferry = true; U(g).adjust('pier', 3, '', true); U(g).log('Gaff admitted the Dock Boys load the night boat for Rourke.'); },
        options: [{ text: 'Then help me stop it.', next: 'ferry2' }, bye('I won\'t tell anyone.')],
      },
      ferry2: { text: 'Stop it. Listen to you. Fucking hero. ...The list of who goes down to the dock is on the guard room duty desk. Clipboard. Rourke\'s handwriting. If somebody was going to do something stupid, that\'s where I\'d start. I didn\'t tell you that.', options: [bye()] },
      ...jobNodes('pier', { give: 'Yeah, I\'ve got something.', wait: 'You\'re still on it? The fuck are you waiting for?', paid: 'Nice. That\'s how you get a name on this pier.', none: 'Nothing today. Go stand somewhere and look dangerous.' }),
    },
  },

  // ───────────────────────── BROTHER SOL (Old Heads) ─────────────────────────
  sol: {
    start: (g) => (!g.flags.met_sol ? 'intro' : 'idle'),
    nodes: {
      intro: {
        text: (g) => `Mind the tomatoes. ...Thank you. My name is Solomon Fairley. In 1989 I killed a man named Curtis Bell with a cargo hook, over money I don't remember the amount of. It took him most of an hour. I held his hand for the end of it, because there was nobody else. I say that to everybody I meet, so I never get comfortable with it. ${g.flags.met_moss ? 'Augustus says you\'ve been to the library. He doesn\'t say that about many people.' : 'You should go and meet Augustus in the library. Moss. He\'s my cellmate, and the only man here who cheats at chess worse than I do.'}`,
        do: (g) => { g.flags.met_sol = true; },
        options: [{ text: 'Why tell people that?', next: 'why' }, { text: 'Who are the Old Heads?', next: 'what' }, bye('Nice to meet you, Sol.')],
      },
      why: { text: 'Because in here, the worst thing that can happen to a man isn\'t a beating. It\'s forgetting what he is. The young ones forget by the second year. Then they\'re just weather. Or worse — they get proud of it. Look at Kroll. Thirty years proud of the worst thing he ever did.', options: [{ text: 'Who are the Old Heads?', next: 'what' }, bye()] },
      what: {
        text: 'Lifers, mostly. Long-timers. Men who count years instead of days because the days got too heavy to carry. We don\'t sell anything. We don\'t start anything. We keep the garden and we keep our word. And when a boy who\'s trying to do his time right gets cornered in a stairwell, sometimes four old men happen to be walking by.',
        options: [...joinOpts('count', 'I\'d like to be counted.'), bye('Thank you.')],
      },
      idle: {
        text: (g) => {
          const u = U(g);
          if (u.s.snitch > 0 && u.s.joined !== 'count') return 'I\'ve heard what they\'re saying about you. I don\'t know if it\'s true. But I can\'t sit with you in the yard until I do.';
          if (u.s.joined === 'count') return g.pick(['Morning, brother. How many days?', 'Pull a few weeds with me. It slows the clock in the good way.', 'You\'re doing alright. I can tell by how you walk.']);
          if (g.flags.jonah_taken) return 'I heard about your cellmate. I\'m sorry, son. I\'ve counted thirty-two of them now. Thirty-two boys who left at night.';
          return g.pick(['The beans are coming up crooked this year. Like everybody.', 'Sit a minute. The yard\'ll still be there.', 'Augustus and I have been playing the same game of chess since 2004. I\'m winning. Don\'t tell him.', 'That fool Kroll was preaching at my garden fence again. Told me my people were made for picking. I told him I\'d been picking weeds like him for thirty years. Then four of my old men stood up, and he remembered somewhere else he had to be.']);
        },
        options: [
          ...jobOpts('count'),
          ...joinOpts('count', 'I\'d like to be counted.'),
          { text: 'Brick won\'t let it go. Can you talk to Viktor?', if: (g) => g.flags.viktor_deal === 'refused' && !g.flags.brick_settled && st(g, 'count') >= 30, next: 'brick' },
          { text: 'I\'m in deep with the Clerk.', if: (g) => !!U(g).s.debt && U(g).s.debt!.strikes > 0 && st(g, 'count') >= 30 && !g.flags.sol_debt, next: 'debt' },
          { text: 'The night transfers. You\'ve been counting them.', if: (g) => g.flags.ch >= 3 && !g.flags.sol_ferry, next: 'ferry' },
          { text: 'Who are the Old Heads?', next: 'what' },
          bye(),
        ],
      },
      notyet: { text: (g) => U(g).s.snitch > 0 ? 'Not while your name is in that kind of mouth. Clear it, and come back.' : (U(g).s.initFail.count || 0) > g.day ? 'Not yet. Rest first.' : 'You don\'t ask to be counted, son. You get noticed being the kind of man who should be. Do some good here first. Help an old man with his errands. Keep your hands clean.', options: [bye()] },
      join: {
        text: 'Here\'s what I ask first. Three days. Both counts, every day. No write-ups. No fists. Not because the guards care — because you do. Then come and see me. There\'s one more thing after that, and it isn\'t a thing I can explain ahead of time.',
        options: [{ text: 'Three days. I can do that.', do: (g) => U(g).startInit('count'), next: null }, bye('I\'ll think about it.')],
      },
      init_wait: { text: (g) => { const s = U(g).s.init; if (s?.stage === 'beat') return 'Brick\'s by the weights. Hands at your sides, son. That\'s the whole of it.'; if (s?.stage === 'give') return 'Have you found him? Don\'t tell me. Just — have you?'; return `${s?.clean || 0} clean days so far. The counting's the easy part, son. It's the not-hitting-anybody that gets people.`; }, options: [bye()] },
      init_test: {
        do: (g) => { if (U(g).s.init?.stage === 'test') U(g).ini.pickTest(); },
        text: (g) => {
          const s = U(g).s.init!;
          if (s.stage === 'beat') return 'Three clean days. Good. Now the part that isn\'t arithmetic. Last night somebody lifted Brick\'s commissary bag — coffee, soup, his little cakes. Brick has decided it was one of mine. It wasn\'t. It wasn\'t you either. Go to Brick and tell him it was you. And when he does what Brick does, you keep your hands at your sides. ...I know what I\'m asking. That\'s why I\'m asking it.';
          const m = U(g).ini.byKey(s.who);
          return `Three clean days. Good. Now the part that isn't arithmetic. There's a man in Cell ${m?.cell ?? '?'}, ${m ? U(g).nameOf(m) : 'a man'}. ${U(g).ini.giveStory().need} Find him. Give him something it costs you to give. Don't tell him where it came from, and don't come back and tell me what it was.`;
        },
        options: [bye('Alright, Sol.'), { text: (g) => (U(g).s.init?.stage === 'beat' ? 'Take a beating for Brick\'s snack cakes? No.' : 'I\'m not a charity, Sol.'), next: 'test_no' }],
      },
      test_no: { text: 'Then it isn\'t your season. That\'s alright. It\'s a long year, and I\'m not going anywhere.', do: (g) => U(g).ini.fail('Sol goes back to his weeding. Not angry. That\'s worse.', -5, 3), options: [bye()] },
      init_brag: { text: 'He told me. Not because you asked him to. Because you wanted him to. Then it was a purchase, son, not a gift. ...Come back next season. I mean that kindly.', mood: 'sad', do: (g) => U(g).ini.fail('Sol unties the twine he\'d already cut for you and puts it back in his pocket.', -6, 4), options: [bye()] },
      init_done: { text: (g) => `${U(g).s.init?.stage === 'done' && !U(g).s.init?.who ? 'Brick came by the garden. He said, "Your new one\'s soft." That is the nicest thing Brick has ever said about anybody. ' : ''}Hold out your wrist. ...It's garden twine. It isn't much. Neither are we, one at a time. Welcome to the Old Heads, brother.`, mood: 'happy', do: (g) => U(g).join('count'), options: [bye('Thank you, Sol.')] },
      leave: { text: 'You can take the twine off any time. We\'ll still nod at you in the yard. That\'s how it works with us.', options: [{ text: 'Take it off.', do: (g) => U(g).leave('count', 'No hard feelings. Sol means it.'), next: null }, bye('No. Not yet.')] },
      brick: {
        text: 'Viktor and I have an arrangement older than you. I don\'t ask often. ...Alright. I\'ll walk over to the weights after supper and tell him the matter\'s closed. He\'ll do it, because he likes owing me less than he likes Brick\'s knuckles. You\'ll owe me something too, someday. I\'ll know what it is when I see it.',
        do: (g) => { g.flags.brick_settled = true; g.calm('brick'); U(g).adjust('count', -10, 'Sol spent a favour on you'); g.notify('Brother Sol settled things with Viktor. Brick backs off.', 'good'); U(g).log('Sol talked Viktor into calling Brick off.'); },
        options: [bye('Thank you, Sol.')],
      },
      debt: {
        text: 'The Clerk is a careful man, and careful men can be shamed. I\'ll have a word. You\'ll pay what you borrowed and not a penny of his weather on top. And you won\'t borrow from him again.',
        do: (g) => { const d = U(g).s.debt; if (d) { d.owed = Math.max(20, Math.round(d.owed * 0.6)); d.strikes = 0; d.due = g.day + 3; } g.flags.sol_debt = true; if (U(g).s.hit?.why === 'debt') U(g).s.hit = null; U(g).adjust('count', -6, 'Sol spent a favour on you'); g.notify(`Sol talked to the Clerk. You owe $${U(g).s.debt?.owed}, due in three days.`, 'good'); },
        options: [bye('I won\'t.')],
      },
      ferry: {
        text: 'Thirty-one since the spring of \'19. Thirty-two, now. Augustus keeps the names, I keep the number. The young ones who go are always the same kind of young — nobody visiting, nobody writing. Black, brown, poor white, it doesn\'t matter to the boat. Men nobody will ask about. ...If you\'re going to do something, do it soon, and do it with your eyes open. And if you get something out of the Warden\'s office, the Count will keep the wolves off you while it travels.',
        mood: 'sad', do: (g) => { g.flags.sol_ferry = true; U(g).adjust('count', 3, '', true); U(g).log('Sol has been counting the night transfers.'); }, options: [bye()],
      },
      ...jobNodes('count', { give: 'There\'s always something.', wait: 'No hurry. Well — a little hurry.', paid: 'Bless you. The old men will eat tonight.', none: 'Not today, son. Sit with me a minute instead.' }),
    },
  },

  // ───────────────────────── CLERK (the Syndicate) ─────────────────────────
  clerk: {
    start: (g) => (!g.flags.met_clerk ? 'intro' : 'idle'),
    nodes: {
      intro: {
        text: (g) => `Rennick. People say "Clerk," which is accurate and therefore fine. I keep the Syndicate's numbers. ${g.flags.met_viktor ? 'Viktor mentioned you. He mentions very few people, so I wrote it down — figuratively.' : 'Viktor will want to see you. Everybody\'s first conversation is with Viktor. Their second is with me.'} I sell, I buy, I lend. I don't haggle. Haggling is just lying in both directions, and I only have time for one.`,
        do: (g) => { g.flags.met_clerk = true; },
        options: [{ text: 'You lend money?', next: 'loan' }, { text: 'What does the Syndicate sell?', do: (g) => U(g).eco.openMarket('table'), next: null }, bye('Good to know.')],
      },
      idle: {
        text: (g) => {
          const d = U(g).s.debt;
          if (d && d.strikes > 0) return `$${d.owed}. You're late. Being late is a choice, and the Syndicate notices choices.`;
          if (d) return `$${d.owed}, due ${U(g).eco.dueText()}. I mention it only because I mention it to everybody.`;
          if (U(g).s.joined === 'table') return g.pick(['Good afternoon. Pockets clean?', 'The dock children took a run at Brick yesterday. Brick took a run back. One of them is drinking his lunch for a while. Inventory\'s unaffected.', 'Viktor says you\'re reliable. I\'m inclined to agree, pending data.']);
          return g.pick([`Cigarettes are $${U(g).eco.cigPrice()} today. Tomorrow, who knows. That's not greed. That's weather.`, 'Buying, selling, or borrowing? I can tell which by how people stand.', 'I filled prescriptions for twelve years. Half of them were real. That\'s a better ratio than the warden\'s.', 'A man on D owed me sixty dollars and told the whole tier I was a thief. He has since revised his position. From the infirmary.']);
        },
        options: [
          { text: 'Let\'s trade.', if: (g) => !U(g).eco.refuses('table'), do: (g) => U(g).eco.openMarket('table'), next: null },
          { text: 'I need a loan.', if: (g) => !U(g).s.debt && !g.flags.sol_debt && st(g, 'table') >= -10, next: 'loan' },
          { text: (g) => `Pay what I owe ($${U(g).s.debt?.owed}).`, if: (g) => !!U(g).s.debt, next: 'repay' },
          ...jobOpts('table'),
          ...joinOpts('table', 'I\'d like a place in the Syndicate.'),
          { text: 'Does Viktor know what the warden ships at night?', if: (g) => g.flags.ch >= 3 && !g.flags.clerk_ferry, next: 'ferry' },
          bye(),
        ],
      },
      loan: {
        text: 'Twenty now, twenty-six in three days. Or fifty now, sixty-five in four. Late payments compound at twenty-five percent a day, and on the second late day, someone large comes to discuss it with your knees. I say all of this up front so nobody can call it a surprise.',
        options: [
          { text: 'Twenty. (Owe $26 in 3 days)', if: (g) => !U(g).s.debt && st(g, 'table') >= -10, do: (g) => U(g).eco.borrow(20), next: 'loan_ok' },
          { text: 'Fifty. (Owe $65 in 4 days)', if: (g) => !U(g).s.debt && st(g, 'table') >= 10, do: (g) => U(g).eco.borrow(50), next: 'loan_ok' },
          bye('Not today.'),
        ],
      },
      loan_ok: { text: 'Counted twice. Don\'t lose it at my own card table — that would be inefficient for everyone.', options: [bye()] },
      repay: {
        text: (g) => `$${U(g).s.debt?.owed}. Cash, or cigarettes at today's rate — ${U(g).eco.packCost(U(g).s.debt?.owed || 0)} packs.`,
        options: [
          { text: 'Cash.', if: (g) => g.money >= (U(g).s.debt?.owed || 0), do: (g) => U(g).eco.repay(false), next: 'paid' },
          { text: 'Cigarettes.', if: (g) => U(g).eco.packs() >= U(g).eco.packCost(U(g).s.debt?.owed || 0), do: (g) => U(g).eco.repay(true), next: 'paid' },
          bye('I don\'t have it yet.'),
        ],
      },
      paid: { text: 'And that\'s a zero. I do enjoy a zero.', mood: 'happy', options: [bye()] },
      notyet: { text: (g) => (U(g).s.initFail.table || 0) > g.day ? 'You lost my parcel. People who lose my parcels wait a while before they get another one.' : 'A place in the Syndicate is earned by being boring and reliable for long enough that we forget you\'re new. Run errands. Pay on time. Then ask.', options: [bye()] },
      join: {
        text: 'Two ways in, and I\'m obliged to describe both. One: Viktor has an account that\'s gone bad — a man who owes forty dollars and believes "next week" is a currency. Collect it. Whatever happens after that, happens, and Viktor will be watching what you do. Two: hold a parcel for me for two nights. That\'s the door for men who\'d rather not find out what they\'re capable of. Viktor shakes hands either way. He just shakes some of them harder.',
        options: [
          { text: 'Give me the collection.', do: (g) => U(g).startInit('table', 'hit'), next: null },
          { text: 'I\'ll hold the parcel.', do: (g) => U(g).startInit('table', 'parcel'), next: null },
          bye('Let me think about it.'),
        ],
      },
      init_wait: { text: (g) => { const s = U(g).s.init, m = U(g).ini.byKey(s?.who); if (s?.stage === 'collect') return `Forty dollars. ${m ? U(g).nameOf(m) : 'Him'}, Cell ${m?.cell ?? '?'}. He's not hard to find. He's just hard to get money out of.`; if (s?.stage === 'shank') return `${m ? U(g).nameOf(m) : 'He'} showers last, after everyone's gone to supper, because he thinks being alone is safe. Educate him. ${g.has('shiv') ? '' : 'And find yourself something with a point.'}`; return 'Two nights. The parcel won\'t hatch if you stare at it.'; }, options: [bye()] },
      hit_brief: {
        text: (g) => { const s = U(g).s.init!, m = U(g).ini.byKey(s.who), n = m ? U(g).nameOf(m) : 'He'; return `${s.paidFor ? 'You paid it yourself. Generous. I\'ll log it. But Viktor never wanted the forty dollars.' : 'Of course he can\'t.'} I'll be plain, because Viktor prefers it. The debt was never the point. Somebody has to be the reason the next man pays on time. ${n}, in the showers. He showers last. Not the face — Viktor isn't a savage. Low, under the ribs, in and out, twice, quick. He'll piss pink for a month and tell everyone why. A transfer to the mainland hospital, not a funeral. You understand the difference? Good. It's an important difference. Tonight or tomorrow.`; },
        options: [
          { text: 'Give me the blade.', do: (g) => { const s = U(g).s.init!; s.stage = 'shank'; s.aday = g.day + 1; g.give('shiv'); U(g).log('The Clerk handed you a sharpened toothbrush.'); }, next: 'hit_blade' },
          { text: 'I\'ll make my own.', do: (g) => { const s = U(g).s.init!; s.stage = 'shank'; s.aday = g.day + 1; s.ownBlade = true; }, next: 'hit_own' },
          { text: 'I\'m not stabbing a man over forty dollars.', next: 'hit_flinch' },
        ],
      },
      hit_blade: { text: '(He slides a toothbrush across the table. Somebody has spent a long time turning the handle into a point. There is still something brown in the grooves.) Don\'t get caught with it. If you\'re caught with it, it\'s yours. It was always yours.', options: [bye()] },
      hit_own: { text: 'Self-reliance. Viktor will like that. Scrap and tape, anywhere with a little privacy. Don\'t get caught making it, either.', mood: 'happy', options: [bye()] },
      hit_flinch: {
        text: 'No? ...No. Some men aren\'t built for it, and it\'s cheaper for everybody to learn that now. There\'s still the parcel, if you want a way in. Viktor will know which door you came through.',
        options: [
          { text: 'I\'ll hold the parcel.', do: (g) => { const s = U(g).s.init!; s.stage = undefined; s.who = undefined; s.alt = true; s.day = g.day; g.give('parcel'); g.notify('Hold the Clerk\'s parcel for two nights. Viktor will hear you flinched.', 'warn'); }, next: null },
          { text: 'Forget the whole thing.', do: (g) => U(g).ini.fail('The Clerk closes his ledger on your name. Gently. That\'s the worst part.', -6, 3), next: null },
        ],
      },
      init_done: { text: (g) => { const s = U(g).s.init; if (s?.alt) return '...Tape\'s crooked the same way I left it. Good. It was soap, by the way. Wrapped around a bolt. The weight is the point. Viktor will shake your hand. Briefly. Red thread — on the sleeve, not the wrist. The dock children do wrists.'; if (s?.caught) return 'You did it in front of a guard. Viktor says a man who does Viktor\'s work in front of the State is either brave or stupid, and he can use both, sparingly. Red thread. On the sleeve.'; return '(He writes something in his ledger and closes it.) It\'s done, and it\'s quiet. Viktor would like to shake your hand. He will shake it firmly, which from Viktor is a speech. Red thread — on the sleeve, not the wrist. The dock children do wrists.'; }, mood: 'happy', do: (g) => U(g).join('table'), options: [bye('Thanks, Clerk.')] },
      leave: { text: 'You can leave the Syndicate. The Syndicate doesn\'t leave you — your debts, your favours, your name in my head. All still there. But fine.', options: [{ text: 'Pull the red thread.', do: (g) => { U(g).leave('table', 'The Clerk crosses something out.'); U(g).adjust('table', -20, 'you walked away from the Syndicate'); }, next: null }, bye('Forget it.')] },
      ferry: { text: 'Viktor knows. I know. The warden pays in a currency we can\'t spend in here, so we don\'t compete. That\'s the whole of it. We sell vice to men who want it. He sells men. ...You want my professional opinion? The bastard keeps two sets of books. Everybody who steals keeps two sets of books. The real one is always somewhere sentimental.', do: (g) => { g.flags.clerk_ferry = true; }, options: [bye()] },
      ...jobNodes('table', { give: 'One small thing.', wait: 'Still outstanding:', paid: 'Logged. You\'re accumulating a reputation for reliability. It accrues interest too.', none: 'Nothing today. Reliability includes not asking twice.' }),
    },
  },

  // ───────────────────────── generic gang member ─────────────────────────
  fx_member: {
    start: () => 'hi',
    nodes: {
      hi: {
        text: (g) => U(g).memberLine(N(g)),
        mood: 'neutral',
        options: [
          { text: 'Heard anything?', if: (g) => !g.flags[`heard_${N(g).id}_${g.day}`], do: (g) => { g.flags[`heard_${N(g).id}_${g.day}`] = true; U(g).res = U(g).chatter(N(g)) || g.pick(['Nothing for you.', 'I hear lots. Doesn\'t mean I say shit.', 'Ask me when I know you better.']); }, next: 'heard' },
          { text: 'Here. On me. (Give a pack)', if: (g) => g.has('cigs') && !g.flags[`gift_${U(g).fidOf(N(g))}_${g.day}`], do: (g) => { const f = U(g).fidOf(N(g))!; g.take('cigs'); g.flags[`gift_${f}_${g.day}`] = true; U(g).adjust(f, 4, 'a pack goes a long way'); }, next: 'thanks' },
          { text: 'Who runs your crew?', next: 'who' },
          bye(),
        ],
      },
      heard: { text: (g) => U(g).res, options: [bye()] },
      thanks: { text: (g) => g.pick(['Appreciated. Seriously.', 'Huh. Alright. I\'ll remember that.', 'Smooth. I\'ll tell the others.', 'Damn. Okay. You\'re alright.']), mood: 'happy', options: [bye()] },
      who: { text: (g) => { const F = FACTIONS[U(g).fidOf(N(g))!]; return `${F.leaderName}. ${F.id === 'table' ? 'But you don\'t go to Viktor. You go to the Clerk — Cell Ten, usually in the Canteen.' : F.id === 'pier' ? 'He\'s on the court at yard time. Don\'t waste his time.' : 'Garden at yard time. Library after supper. He\'ll talk your ear off. It\'s worth it.'}`; }, options: [bye()] },
    },
  },

  // ───────────────────────── extortion ─────────────────────────
  fx_extort: {
    start: (g) => (U(g).s.joined && U(g).s.joined !== 'pier' ? 'flagged' : 'ask'),
    nodes: {
      ask: {
        text: (g) => `${g.pick(['Here\'s the thing, fish.', 'Relax. This is the easy version.', 'Nobody told you? Okay, I\'m telling you.', 'Hold up, fresh meat.'])} New guys pay the pier tax. Two packs or ten dollars, once a week, and nobody bothers you in the shower. Don't pay, and — well. Somebody bothers you in the shower. With a sock full of batteries.`,
        mood: 'angry',
        options: [
          { text: 'Two packs. Here.', if: (g) => U(g).eco.packs() >= 2, do: (g) => { U(g).eco.takePacks(2); U(g).payTax(); }, next: 'paid' },
          { text: 'Ten dollars. Here.', if: (g) => g.money >= 10, do: (g) => { g.money -= 10; U(g).payTax(); }, next: 'paid' },
          { text: 'Talk him down. "You really want to start this with me?"', check: { stat: 'cha', dc: 32, pass: 'talked', fail: 'fight' } },
          { text: 'Lean in close. "Try it."', check: { stat: 'str', dc: 34, pass: 'scared', fail: 'fight' } },
          { text: 'No.', next: 'fight' },
        ],
      },
      flagged: {
        text: (g) => `Wait — you're ${FACTIONS[U(g).s.joined!].short}? ...Nobody said. My mistake. Tell your people it was a mistake.`,
        do: (g) => { const a = U(g).approach; if (a) U(g).s.hassle.pier = g.day + 5; U(g).approach = null; U(g).adjust('pier', -1, '', true); },
        options: [bye('It was.')],
      },
      paid: { text: 'See? Easy. Nobody touches you this week. Tell your friends. Oh wait, you don\'t got any.', options: [bye()] },
      talked: { text: (g) => `...Huh. Gaff said you might have a mouth on you. Fine. Free week. Don't make it weird, smartass.`, do: (g) => { U(g).s.hassle.pier = g.day + 3; U(g).approach = null; U(g).adjust('pier', 2, 'you talked your way out'); }, options: [bye()] },
      scared: { text: 'Okay. Okay! Shit. Nobody said you were — okay. I\'ll tell Gaff you already paid. We\'re good. We\'re good, man.', mood: 'sad', do: (g) => { U(g).s.hassle.pier = g.day + 4; U(g).approach = null; }, options: [bye()] },
      fight: {
        text: 'Wrong answer, fish. Now I gotta make an example of your stupid ass.',
        mood: 'angry',
        do: (g) => { const p = N(g); p.hostile = true; p.bark = 'Wrong answer.'; p.barkT = 2; U(g).approach = null; U(g).adjust('pier', -3, '', true); },
        options: [bye('(Get your hands up — SPACE to punch)')],
      },
    },
  },

  // ───────────────────────── errands: deliver / collect ─────────────────────────
  fx_errand: {
    start: (g) => (U(g).s.job?.kind === 'deliver' ? 'deliver' : U(g).s.job?.progress ? 'collect_ko' : 'collect'),
    nodes: {
      deliver: {
        text: (g) => `${FACTIONS[U(g).s.job!.fid].short === 'the Old Heads' ? 'From Sol? Bless him.' : 'Oh good. I was starting to think you smoked them, you thieving bastard.'}`,
        options: [
          { text: 'Two packs. Here.', if: (g) => g.count('cigs') >= 2, do: (g) => { g.take('cigs'); g.take('cigs'); U(g).s.job!.done = true; g.notify('Delivered. Go back and get paid.', 'good'); }, next: 'thanks' },
          { text: '(Keep them. Say nothing.)', next: null, do: (g) => { const j = U(g).s.job!; U(g).adjust(j.fid, -15, 'you kept the packs'); U(g).s.job = null; } },
        ],
      },
      thanks: { text: 'Tell them thanks.', options: [bye()] },
      collect: {
        text: (g) => `${g.pick(['Oh, for fuck\'s — they sent you?', 'I know, I know. I know.', 'Look, I was going to pay. I swear to God.'])} Two packs. I don't have two packs. I have... a situation.`,
        mood: 'sad',
        options: [
          { text: 'Everybody has a situation. Find two packs. [CHA]', check: { stat: 'cha', dc: 28, pass: 'collect_ok', fail: 'collect_no' } },
          { text: 'Grab his collar. [STR]', check: { stat: 'str', dc: 32, pass: 'collect_ok', fail: 'collect_no' } },
          { text: 'Pay it for him. (Your own two packs)', if: (g) => g.count('cigs') >= 2, do: (g) => { U(g).s.job!.done = true; U(g).adjust(U(g).s.job!.fid, 0, '', true); }, next: 'collect_paid' },
          bye('I\'ll come back.'),
        ],
      },
      collect_ok: { text: 'Alright! Alright! Get off me! Here. That\'s the last of it, I swear to God.', do: (g) => { g.give('cigs'); g.give('cigs'); U(g).s.job!.done = true; g.notify('Collected. Take it back.', 'good'); }, options: [bye()] },
      collect_no: { text: 'You know what? No. Fuck you. Tell them to send somebody scary.', mood: 'angry', do: (g) => { const p = N(g); if (g.rng.chance(0.5)) { p.hostile = true; p.bark = 'Get off me!'; p.barkT = 2; } }, options: [bye()] },
      collect_paid: { text: '...You\'re paying my debt? Why? ...Okay. Okay, thank you. I owe you. Really.', mood: 'happy', options: [bye()] },
      collect_ko: { text: '(He\'s holding his jaw. There\'s blood in the creases of his teeth. He doesn\'t look at you. He holds out two crumpled packs.)', do: (g) => { g.give('cigs'); g.give('cigs'); U(g).s.job!.done = true; }, options: [bye('Take them.')] },
    },
  },

  // ───────────────────────── guards: reading, bribing, informing ─────────────────────────
  fx_guard: {
    start: () => 'hi',
    nodes: {
      hi: {
        text: (g) => {
          const p = N(g), pr = U(g).guards.profile(p), k = U(g).guards.st(p).know;
          if (k === 'known' && pr.disp === 'corruptible') return g.pick(['Something you need?', 'Make it quick.', `${g.profile.number}. You look like a man with a question.`]);
          if (k === 'known' && pr.disp === 'sadistic') return g.pick(['You again. Did I say you could talk to me?', 'Well, look who wants attention. You want attention, boy? I got plenty.']);
          return g.pick(['Move along.', 'Problem?', 'Back to your business, inmate.', `Shouldn't you be at ${g.scheduleNow().name.toLowerCase()}?`]);
        },
        mood: 'angry',
        options: [
          { text: 'Size him up. [CHA]', if: (g) => U(g).guards.st(N(g)).know !== 'known' && U(g).guards.st(N(g)).readDay !== g.day, do: (g) => { U(g).guards.st(N(g)).readDay = g.day; }, check: { stat: 'cha', dc: 34, pass: 'read_ok', fail: 'read_fail' } },
          { text: (g) => U(g).guards.st(N(g)).know === 'known' && U(g).guards.profile(N(g)).disp === 'corruptible' ? 'Maybe we can help each other.' : '(Risky) Maybe we can help each other...', if: (g) => !g.isLockdown(), next: 'b_menu' },
          { text: 'I\'ve got something you should hear.', if: (g) => U(g).s.intel.length > 0, next: 'inf_menu' },
          bye('Nothing, Officer.'),
        ],
      },
      read_ok: {
        text: (g) => { const p = N(g), pr = U(g).guards.profile(p); U(g).guards.know(p, 'known'); return pr.disp === 'corruptible' ? `(He keeps glancing at the cigarettes in other men's pockets. His shoes are new; his watch is cheap. ${pr.quirk}) — this one can be bought.` : pr.disp === 'sadistic' ? `(He's watching the weakest man in the room the way a cat watches a bird. ${pr.quirk}) — keep your mood up around this one.` : `(He meets your eyes and doesn't look away. ${pr.quirk}) — don't try to buy this one.`; },
        options: [bye('...Officer.')],
      },
      read_fail: { text: 'Something on my face, inmate? No? Then stop fucking looking at it.', options: [bye()] },
      b_menu: {
        text: (g) => { const p = N(g), pr = U(g).guards.profile(p); const known = U(g).guards.st(p).know === 'known' && pr.disp === 'corruptible'; return known ? `(${p.name} glances down the corridor, then back at you.) Talk. Quietly.${pr.wants === 'cigs' ? ' And not cash. I don\'t touch cash.' : pr.wants === 'money' ? ' Cash. Smokes don\'t pay my bills.' : ''}` : '(You lower your voice. He hasn\'t said no yet. He hasn\'t said anything.)'; },
        options: [
          ...(['look', 'writeup', 'tip'] as Service[]).map((s): DOpt => ({ text: (g) => `${SERVICES[s].label} — ${U(g).guards.priceText(N(g), s)}`, do: (g) => { U(g).svc = s; U(g).item = ''; }, next: 'b_confirm' })),
          { text: 'Bring something in for me...', next: 'b_smuggle' },
          { text: 'Put in a word for a job...', next: 'b_job' },
          bye('Forget it.'),
        ],
      },
      b_smuggle: {
        text: 'What?',
        options: [
          ...SMUGGLE.slice(0, 6).map((it): DOpt => ({ text: (g) => `${ITEMS[it].name} — ${U(g).guards.priceText(N(g), 'smuggle', it)}`, do: (g) => { U(g).svc = 'smuggle'; U(g).item = it; }, next: 'b_confirm' })),
          bye('Never mind.'),
        ],
      },
      b_job: {
        text: 'Where do you want to be?',
        options: [
          ...['laundry', 'kitchen', 'workshop', 'library'].map((j): DOpt => ({ text: (g) => `${j[0].toUpperCase() + j.slice(1)} — ${U(g).guards.priceText(N(g), 'job')}`, if: (g) => g.player.job !== j, do: (g) => { U(g).svc = 'job'; U(g).item = j; }, next: 'b_confirm' })),
          bye('Never mind.'),
        ],
      },
      b_confirm: {
        text: (g) => `${SERVICES[U(g).svc!].blurb} (${U(g).guards.priceText(N(g), U(g).svc!, U(g).svc === 'smuggle' ? U(g).item : undefined)})`,
        options: [
          { text: 'Slide it across.', if: (g) => U(g).guards.canAfford(N(g), U(g).svc!, U(g).svc === 'smuggle' ? U(g).item : undefined), do: (g) => { const u = U(g); const r = u.guards.bribe(N(g), u.svc!, u.svc === 'smuggle' ? u.item : undefined); u.res = r; if (r === 'b_ok' && u.svc === 'job') g.setJob(u.item); }, next: 'b_result' },
          { text: (g) => `(You can't cover it — ${U(g).guards.priceText(N(g), U(g).svc!, U(g).svc === 'smuggle' ? U(g).item : undefined)}.)`, if: (g) => !U(g).guards.canAfford(N(g), U(g).svc!, U(g).svc === 'smuggle' ? U(g).item : undefined), next: null },
          bye('Actually, no.'),
        ],
      },
      b_result: {
        text: (g) => {
          const r = U(g).res, p = N(g);
          if (r === 'b_honest') return GUARD_PROFILES[p.name]?.quirk.includes('notebook') ? '(He takes out a little notebook and writes something down, slowly, so you can watch.) "Attempted bribery. Date, time. Thank you, inmate."' : 'Are you — are you trying to bribe me? Hands on the wall. That\'s a write-up, and I\'m remembering your face.';
          if (r === 'b_rourke') return '(Rourke laughs, a real laugh, and takes the money out of your hand. Then he puts you face-first into the wall and leans on the back of your neck.) "Somebody already pays me, boy. More than you and your whole family will see in your lives."';
          if (r === 'b_double') return '(He pockets it, smiles, and takes out his pad.) "Bribing an officer. Tsk." He writes you up anyway. You will not get that back.';
          const s = U(g).svc;
          return s === 'look' ? '(It disappears into his jacket.) I\'m going to go look at a wall for two hours. Very interesting wall.' : s === 'writeup' ? 'Funny. I had a form here a second ago. Wind must have taken it.' : s === 'tip' ? 'Rourke tells us the night before. If I walk past your cell and say something about the weather, listen to the weather.' : s === 'job' ? 'Paperwork\'s a terrible thing. Gets lost, gets found, gets filed in a new place. You start tomorrow. Today. Whatever.' : 'I eat lunch in my car. Sometimes things fall out of my lunch. Check your desk in the morning.';
        },
        mood: 'neutral',
        options: [bye()],
      },
      inf_menu: {
        text: (g) => { const pr = U(g).guards.profile(N(g)); return pr.disp === 'honest' ? '(He looks around, then steps closer.) Go on. I\'m listening. If it\'s real, it goes in your file — the good part.' : pr.disp === 'sadistic' ? '(He grins.) Oh, I love it when you people eat each other. Go on. Feed me.' : '(He shrugs.) Information\'s worth what somebody pays for it. Go on.'; },
        options: [
          ...[0, 1, 2, 3].map((i): DOpt => ({ text: (g) => U(g).s.intel[i]?.text || '', if: (g) => !!U(g).s.intel[i], do: (g) => { const days = U(g).inform(U(g).s.intel[i], N(g)); U(g).res = String(days); }, next: 'inf_done' })),
          bye('Forget it. I didn\'t say anything.'),
        ],
      },
      inf_done: {
        text: (g) => { const pr = U(g).guards.profile(N(g)); return pr.disp === 'honest' ? `I'll pass it up. ${U(g).res === '1' ? 'And I\'ll note your cooperation. That counts for something at review — a day, maybe.' : ''} Walk away now, slow, like we talked about the weather.` : 'Interesting. Very interesting. Now get out of my sight before somebody sees you standing here.'; },
        do: (g) => { g.notify(`Heat reduced${U(g).res === '1' ? ', and a day off your sentence' : ''}. Pray nobody saw you talking to ${N(g).name}. Rats don't die of old age in here.`, 'warn'); },
        options: [bye()],
      },
    },
  },

  // ───────────────────────── ordinary inmates: rumours ─────────────────────────
  fx_rumour: {
    start: () => 'r',
    nodes: {
      r: {
        text: (g) => {
          const u = U(g);
          const gs = u.guards.guardList().filter((p) => u.guards.st(p).know === 'unknown' && GUARD_PROFILES[p.name]);
          if (gs.length && g.rng.chance(0.6)) { const p = g.pick(gs); const pr = GUARD_PROFILES[p.name]; if (u.guards.know(p, 'rumoured')) g.notify(`Rumour about ${p.name} added to your Journal (Factions › Guards).`); return pr.rumour; }
          return g.pick(LORE_RUMOURS);
        },
        options: [bye('Good to know.')],
      },
    },
  },

  // ───────────────────────── new fish ─────────────────────────
  fx_fish: {
    start: (g) => (g.flags[`fish_${N(g).id}`] ? 'again' : 'hi'),
    nodes: {
      hi: {
        text: 'Hey. Sorry. Hi. Is it — is it true they tax you? Some guy with an orange thing on his arm said I owe him two packs and I don\'t even smoke. I don\'t even smoke. He said if I don\'t pay, I\'ll be "eating through a straw." Is that, like, an expression?',
        mood: 'sad', do: (g) => { g.flags[`fish_${N(g).id}`] = true; },
        options: [
          { text: 'Pay it once. Then find people who\'ll stand next to you.', do: (g) => g.trainCha(1), next: 'advice' },
          { text: 'Don\'t pay. Make them work for it.', next: 'tough' },
          { text: 'Here. Take a pack. Hand it over and they\'ll leave you alone a week.', if: (g) => g.has('cigs'), do: (g) => { g.take('cigs'); g.mood(6); U(g).adjust('count', 4, 'the old men saw that'); }, next: 'gift' },
        ],
      },
      advice: { text: 'People who\'ll stand next to me. Right. Okay. ...Would you? No — sorry. Forget it. Thanks.', mood: 'sad', options: [bye()] },
      tough: { text: 'Make them work for it. Yeah. Yeah, okay. (He does not look like he believes it.)', mood: 'sad', options: [bye()] },
      gift: { text: '...Thank you. I\'m — thank you. I\'ll pay you back. I don\'t know how. I will.', mood: 'happy', options: [bye()] },
      again: { text: (g) => g.pick(['Still here. Still counting. Day two feels like a year.', 'Somebody stole my socks. Is that a thing? That\'s a thing, right?', 'The old men in the garden said I could help with the beans. That was nice.', 'Some old guy with swastikas on his hands told me I was "one of the good ones." Then the Black guys at my table stopped talking to me. I didn\'t say anything to him! I didn\'t say anything.']), options: [bye()] },
    },
  },
};

Object.assign(DIALOGUE, FX_DIALOGUE);
