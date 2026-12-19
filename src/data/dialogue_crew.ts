// Greywater — dialogue for initiations (the debtor, the shower, Sol's test, Brick) and for building your own
// crew (recruits, members, rent collectors, sit-downs with the old crews' leaders).
// Registered into the shared DIALOGUE table at import time.
import type { Game } from '../game/game';
import { DIALOGUE, DTree, DOpt, DNode } from './dialogue';
import './dialogue_factions';
import { FACTIONS, FID, GUARD_PROFILES, LORE_RUMOURS } from './factions';
import { HELLO, CLOSED, NEED_TALK, MEMBER_LINES, OPEN_DC, TRAITS, ROLE_NAME, ROLE_DESC, RACKETS } from './crewdata';
import { openFound } from '../ui/crewui';

const bye = (t = 'Leave.'): DOpt => ({ text: t, next: null });
const U = (g: Game) => g.uw;
const N = (g: Game) => g.uw.cur!;
const C = (g: Game) => g.uw.crew;
const R = (g: Game) => C(g).rec(N(g));
const P = (g: Game) => C(g).profile(N(g));
const I = (g: Game) => g.uw.s.init;
const nm = (g: Game) => g.uw.nameOf(N(g));
const fill = (g: Game, s: string) => s.replace('{bully}', P(g).bully ? `${g.uw.nameOf(P(g).bully!)}` : 'Somebody').replace(/\{owed\}/g, String(P(g).owed));
const mood = (g: Game): DNode['mood'] => (P(g).trait === 'hothead' ? 'angry' : P(g).trait === 'scared' ? 'sad' : 'neutral');
const rumour = (g: Game) => {
  const u = U(g);
  const gs = u.guards.guardList().filter((p) => u.guards.st(p).know === 'unknown' && GUARD_PROFILES[p.name]);
  if (gs.length && g.rng.chance(0.6)) { const p = g.pick(gs); const pr = GUARD_PROFILES[p.name]; if (u.guards.know(p, 'rumoured')) g.notify(`Rumour about ${p.name} added to your Journal (Factions › Guards).`); return pr.rumour; }
  return g.pick(LORE_RUMOURS);
};
const outRecently = (g: Game) => (R(g).out || -99) > g.day - 5;

// ───────────────────────── favours, by need ─────────────────────────
const favourOpts: DOpt[] = [
  { text: (g) => `"I'll deal with ${P(g).bully ? U(g).nameOf(P(g).bully!) : 'him'}." (Put him on the ground)`, if: (g) => !!R(g).known && !R(g).fav && P(g).need === 'protection' && !!P(g).bully, next: 'prot' },
  { text: (g) => `Here. $${P(g).owed}. Go pay the Clerk.`, if: (g) => !!R(g).known && !R(g).fav && P(g).need === 'debt' && g.money >= P(g).owed, do: (g) => { g.money -= P(g).owed; R(g).fav = true; C(g).bond(N(g), 36, 'you paid his debt'); U(g).adjust('table', 1, '', true); }, next: 'debt_paid' },
  { text: '"You were somebody before this place. You still are."', if: (g) => !!R(g).known && !R(g).fav && P(g).need === 'respect' && R(g).chk !== g.day, do: (g) => { R(g).chk = g.day; }, check: { stat: 'cha', dc: 30, pass: 'resp_ok', fail: 'resp_no' } },
  { text: 'Show me the letter. We\'ll write it together.', if: (g) => !!R(g).known && !R(g).fav && P(g).need === 'belief' && R(g).chk !== g.day, do: (g) => { R(g).chk = g.day; }, check: { stat: 'int', dc: 26, pass: 'belief_ok', fail: 'belief_no' } },
  ...([['hooch', 'Here. Pruno. Go easy.'], ['meds', 'Painkillers. Make them last.'], ['cigs', 'Two packs. Don\'t smoke them all tonight.']] as const).map(([it, t]): DOpt => ({
    text: t, if: (g) => !!R(g).known && P(g).need === 'habit' && (R(g).fed || 0) < g.day && (it === 'cigs' ? g.count('cigs') >= 2 : g.has(it)),
    do: (g) => { g.take(it); if (it === 'cigs') g.take('cigs'); const r = R(g); r.fed = g.day; r.feeds = (r.feeds || 0) + 1; C(g).bond(N(g), 12, 'you fed the habit'); if (r.feeds >= 2 && !r.fav) r.fav = true; },
    next: 'habit_ok',
  })),
];

const openChecks: DOpt[] = TRAITS.map((t): DOpt => ({
  text: 'What\'s your story?', if: (g) => P(g).trait === t && !R(g).known && R(g).chk !== g.day,
  do: (g) => { R(g).chk = g.day; }, check: { stat: 'cha', dc: OPEN_DC[t], pass: 'open', fail: 'closed' },
}));

export const CREW_DIALOGUE: Record<string, DTree> = {
  // ───────────────────────── an ordinary man: chat, rumours, his need, recruiting ─────────────────────────
  cr_man: {
    start: (g) => { C(g).greet(N(g)); return C(g).isMember(N(g)) ? 'member' : 'hi'; },
    nodes: {
      hi: {
        text: (g) => {
          const r = R(g), p = P(g);
          if (r.in) return g.pick(['Say when. I\'m ready when you are.', 'Still with you. Just say the word.', 'We doing this or what? My knuckles are getting bored.']);
          if (r.fav && r.lo >= 40) return g.pick(['I owe you. I don\'t forget that.', 'You did right by me. Not a lot of people in here do.', 'Hey. You need anything — you ask. Anybody fucks with you, you ask twice.']);
          if (r.known) return g.pick(HELLO[p.trait]);
          return g.rng.chance(0.4) ? g.generic(N(g)) : g.pick(HELLO[p.trait]);
        },
        mood: undefined,
        options: [
          ...openChecks,
          { text: 'How are things, really?', if: (g) => !!R(g).known && !R(g).fav, next: 'need' },
          ...favourOpts,
          { text: 'Have a smoke with me. (Give a pack)', if: (g) => g.has('cigs') && R(g).smoke !== g.day, do: (g) => { g.take('cigs'); R(g).smoke = g.day; C(g).bond(N(g), 5); }, next: 'smoke' },
          { text: 'Ride with me.', if: (g) => C(g).canRecruit() && !R(g).in && !!R(g).fav && R(g).lo >= 50 && C(g).circle().length < 6 && !outRecently(g), do: (g) => C(g).enlist(N(g)), next: 'ride' },
          { text: 'Ride with me.', if: (g) => C(g).canRecruit() && !R(g).in && !!R(g).known && !(R(g).fav && R(g).lo >= 50) && !outRecently(g), next: 'notyet' },
          { text: 'It\'s time. We make it official.', if: (g) => !!R(g).in && C(g).canFound(), do: (g) => { setTimeout(() => openFound(g), 0); }, next: null },
          { text: 'Heard anything?', if: (g) => !g.flags[`rum_${N(g).id}_${g.day}`], do: (g) => { g.flags[`rum_${N(g).id}_${g.day}`] = true; U(g).res = rumour(g); }, next: 'rumour' },
          bye(),
        ],
      },
      open: {
        text: (g) => `${g.pick(['...Alright. Fuck it. You want to know?', '(He looks at you a long time.) Okay.', '(He checks who\'s listening.) Fine.'])} ${fill(g, g.pick(NEED_TALK[P(g).need]))}`,
        mood: 'sad', do: (g) => { R(g).known = true; C(g).bond(N(g), 4); U(g).log(`${nm(g)} told you what he needs.`); },
        options: [...favourOpts, bye('That\'s rough. I\'ll think about it.')],
      },
      closed: { text: (g) => g.pick(CLOSED[P(g).trait]), mood: 'angry', options: [bye()] },
      need: { text: (g) => fill(g, NEED_TALK[P(g).need][0]), mood: 'sad', options: [...favourOpts, bye()] },
      prot: { text: (g) => `You'd — you'd do that? ${P(g).bully ? U(g).nameOf(P(g).bully!) : 'He'} runs with ${P(g).bully && U(g).fidOf(P(g).bully!) ? FACTIONS[U(g).fidOf(P(g).bully!)!].short : 'nobody'}. They'll notice. ...If that motherfucker goes down where I can see it, I'll owe you. I pay what I owe.`, options: [bye('Watch.')] },
      debt_paid: { text: '...That\'s the whole thing. That\'s all of it. (He counts it twice like it might turn into less.) Nobody does this. Why are you doing this? ...Don\'t answer. I owe you. That\'s enough.', mood: 'happy', options: [bye()] },
      resp_ok: {
        text: (g) => { const r = R(g); r.resp = (r.resp || 0) + 1; C(g).bond(N(g), 12, 'you talked to him like a man'); if (r.resp >= 2) r.fav = true; return r.resp >= 2 ? '(He stands up straighter. It takes ten years off him.) Nobody\'s talked to me like that since my arraignment. And the judge didn\'t mean it.' : '...Yeah. Yeah, I was. (He almost smiles.) Come by again. Talk to me like that again.'; },
        mood: 'happy', options: [bye()],
      },
      resp_no: { text: 'Don\'t blow smoke up my ass. I got enough people pretending.', mood: 'angry', options: [bye()] },
      belief_ok: {
        text: (g) => { R(g).fav = true; C(g).bond(N(g), 34, 'you helped him write it'); return '(You work on it for an hour. Crossings-out. A few real sentences.) ...It sounds like me. Like the me before. (He folds it four times and holds it against his chest.) I won\'t forget this.'; },
        mood: 'happy', options: [bye()],
      },
      belief_no: { text: '(Forty minutes in, it still sounds like a ransom note.) Forget it. Fuck it. Maybe tomorrow. Maybe I just ain\'t got the words.', mood: 'sad', options: [bye()] },
      habit_ok: { text: (g) => (R(g).fav ? '(His hands stop shaking for the first time since you met him.) You\'re alright. You\'re really alright.' : 'Oh, thank Christ. (He\'s already looking for somewhere private.) I owe you. I owe you.'), mood: 'happy', options: [bye()] },
      smoke: { text: (g) => g.pick(['(You smoke in silence. It\'s the best conversation he\'s had all week.)', 'Appreciate it. Seriously.', '(He lights it off yours.) You\'re alright.']), mood: 'happy', options: [bye()] },
      ride: { text: (g) => (C(g).founded ? `Yeah. Yeah, I'm in. Where do I get the ink?` : 'Ride with you. ...Yeah. Yeah, alright. You get enough of us together, we stop being prey. Say when.'), mood: 'happy', options: [bye()] },
      notyet: { text: (g) => (!R(g).fav ? 'Ride with you? I don\'t know you like that. You don\'t know me. Not really.' : 'Maybe. Give it time. I been burned by men who talked like you.'), options: [bye()] },
      rumour: { text: (g) => U(g).res, options: [bye('Good to know.')] },

      // ── your crew ──
      member: {
        text: (g) => { const lo = R(g).lo; return g.pick(lo >= 65 ? MEMBER_LINES.high : lo >= 35 ? MEMBER_LINES.mid : MEMBER_LINES.low); },
        options: [
          { text: (g) => `What's the take? ($${Math.round(C(g).s.take)})`, if: (g) => C(g).s.take >= 1, next: 'take' },
          { text: 'Here. Something for you. ($5)', if: (g) => g.money >= 5 && R(g).smoke !== g.day, do: (g) => { g.money -= 5; R(g).smoke = g.day; C(g).bond(N(g), 6); }, next: 'smoke' },
          ...favourOpts.filter((o) => String(o.next) === 'habit_ok'),
          { text: 'Can you cut a key from this impression? ($10)', if: (g) => P(g).role === 'forger' && R(g).lo >= 50 && g.has('impression') && g.money >= 10 && !g.has('keycopy'), do: (g) => { g.take('impression'); g.money -= 10; U(g).s.deliveries.push({ item: 'keycopy', day: g.day + 1, by: `${nm(g)}, for ${C(g).s.initials}` }); g.unlockPlan('disguise'); U(g).log(`${nm(g)} is cutting you a staff key.`); }, next: 'forge' },
          { text: 'What are you good for, if it ever comes to it?', next: 'role' },
          { text: 'You\'re out. Cut the colour off.', do: (g) => { const r = R(g); r.in = false; r.out = g.day; r.lo = 10; N(g).ap = { ...N(g).ap, accent: undefined }; U(g).log(`Kicked ${nm(g)} out of ${C(g).s.name}.`); for (const m of C(g).members()) C(g).bond(m, -3); }, next: 'kicked' },
          { text: 'Heard anything?', if: (g) => !g.flags[`rum_${N(g).id}_${g.day}`], do: (g) => { g.flags[`rum_${N(g).id}_${g.day}`] = true; U(g).res = rumour(g); }, next: 'rumour' },
          bye(),
        ],
      },
      take: {
        text: (g) => `$${Math.round(C(g).s.take)}, all in. ${C(g).s.racket ? `${RACKETS[C(g).s.racket!].name} money.` : ''} How do you want it?`,
        options: [
          { text: 'Split it fair. The boys get forty percent.', do: (g) => { C(g).collect(true); }, next: 'take_fair' },
          { text: 'All of it. I\'m the one taking the risk.', do: (g) => { C(g).collect(false); }, next: 'take_greedy' },
          bye('Hold it for now.'),
        ],
      },
      take_fair: { text: 'That\'s how it should be. That\'s how you keep a crew. Viktor never learned that. That\'s why his boys fuck off the second he\'s not looking.', mood: 'happy', options: [bye()] },
      take_greedy: { text: '...Sure. You\'re the boss. (He doesn\'t say anything else. He doesn\'t have to.)', mood: 'angry', options: [bye()] },
      forge: { text: 'Gimme a night. Soap\'s easy, it\'s the file work that takes patience. It\'ll be in your desk in the morning. Don\'t ask where I keep the file.', options: [bye()] },
      role: { text: (g) => `${ROLE_NAME[P(g).role]}. ${ROLE_DESC[P(g).role]} ${R(g).lo >= 50 ? 'You need it, you got it.' : 'If I trusted you more, anyway.'}`, options: [bye()] },
      kicked: { text: 'Like that? After everything? (He tears the strip off his sleeve and drops it at your feet.) Fuck you. The ink don\'t come off, you know. Neither does this.', mood: 'angry', options: [bye()] },
    },
  },

  // ───────────────────────── Syndicate initiation: the debtor ─────────────────────────
  cr_debtor: {
    start: () => 'hi',
    nodes: {
      hi: {
        text: '(He sees you coming and his shoulders drop.) Forty. Right. Look — I don\'t have it. I don\'t have forty, I don\'t have four. Tell the Clerk next week. Tell him my wife\'s selling the car. That\'s even true. She\'s selling it to the guy she\'s screwing now, but it\'s true.',
        mood: 'sad',
        options: [
          { text: 'Grab him by the shirt. "Empty your pockets." [STR]', check: { stat: 'str', dc: 30, pass: 'lean', fail: 'lean_no' } },
          { text: 'Pay it for him. ($40)', if: (g) => g.money >= 40, do: (g) => { g.money -= 40; I(g)!.paidFor = true; I(g)!.stage = 'report'; }, next: 'paid' },
          { text: '"I\'ll tell him."', do: (g) => { I(g)!.stage = 'report'; }, next: 'tell' },
        ],
      },
      lean: { text: '(Six dollars, a pencil, and a photo of a woman squinting into the sun.) That\'s it. That\'s everything I own that fits in a pocket. Take the six. Leave the picture. Please.', mood: 'sad', do: (g) => { g.money += 6; I(g)!.stage = 'report'; g.notify('$6. He\'s not going to have the rest. Go tell the Clerk.', 'warn'); }, options: [bye()] },
      lean_no: { text: '(He twists free.) I DON\'T HAVE IT! You want to beat it out of me, go ahead, motherfucker, it still won\'t be in there!', mood: 'angry', do: (g) => { I(g)!.stage = 'report'; }, options: [bye()] },
      paid: { text: '...You\'re paying it? For me? (He looks at the money like it\'s a trick.) Why would — okay. Okay. God bless you. Tell the Clerk we\'re square.', mood: 'happy', options: [bye()] },
      tell: { text: 'Thank you. Thank you. Next week. Swear on my kids.', mood: 'sad', options: [bye()] },
    },
  },
  cr_shank: {
    start: (g) => (g.uw.ini.inShowers(N(g)) ? 'sh' : 'away'),
    nodes: {
      away: { text: '(He flinches when he sees you.) I said next week. What — what do you want? (Not here. Not in front of everybody. The Clerk said the showers.)', mood: 'sad', options: [bye()] },
      sh: {
        text: (g) => { const w = g.uw.ini.witnesses(); return `(He's under the last shower head with his eyes shut, rinsing his hair. ${w.men.length ? `${w.men.length === 1 ? 'One other man is' : `${w.men.length} other men are`} still in here.` : 'Nobody else. Just the water and the drip.'}${w.guards.length ? ' And a guard has a clear look at this corner.' : ''})`; },
        options: [
          { text: 'Do it.', if: (g) => g.has('shiv'), do: (g) => g.uw.ini.doHit(), next: null },
          { text: '(You\'ve got nothing in your hands. Make a shiv — scrap and tape — or ask the Clerk.)', if: (g) => !g.has('shiv'), next: null },
          { text: 'Not yet. Not with people here.', next: null },
          { text: 'I can\'t do this.', next: 'quit' },
        ],
      },
      quit: { text: '(You turn the water off on him and walk out. He never knows how close it was — how close the point got to the soft place under his ribs. Viktor will.)', do: (g) => g.uw.ini.fail('You walked out of the showers with the blade still in your pocket. The Clerk hears before you reach the hallway.', -12, 4), options: [bye()] },
    },
  },

  // ───────────────────────── Old Heads initiation: a quiet gift ─────────────────────────
  cr_give: {
    start: () => 'hi',
    nodes: {
      hi: {
        text: (g) => ['(He\'s sitting on his bunk with his head in his hands.) My girl\'s getting married Saturday. Saturday. Phone time\'s twenty bucks I don\'t have, and she said "call if you want." If. She won\'t ask twice.',
          '(He\'s holding his jaw.) Tooth. Back here. Abscess, Okafor says, and there\'s a list, and I\'m on the list, and the list don\'t move. Three weeks I been chewing on one side like a goddamn cow.',
          '(He keeps looking at the door.) I owe a Dock Boy two packs by tomorrow. He don\'t take IOUs. He takes teeth.'][I(g)?.story ?? 0],
        mood: 'sad',
        options: [
          { text: 'Here. Twenty dollars.', if: (g) => g.money >= 20, do: (g) => { g.money -= 20; I(g)!.given = 20; }, next: 'how' },
          { text: 'Here. Painkillers.', if: (g) => g.has('meds'), do: (g) => { g.take('meds'); I(g)!.given = 20; }, next: 'how' },
          { text: 'Here. Two packs.', if: (g) => g.count('cigs') >= 2, do: (g) => { g.take('cigs'); g.take('cigs'); I(g)!.given = 30; }, next: 'how' },
          bye('That\'s rough.'),
        ],
      },
      how: {
        text: '(He stares at it. Then at you.) Why? Why would you —',
        options: [
          { text: '"From a friend. Don\'t ask."', do: (g) => { const s = I(g)!; s.stage = 'done'; s.ready = true; s.brag = false; g.mood(6); }, next: 'quiet' },
          { text: '"Just remember who looked after you."', do: (g) => { const s = I(g)!; s.stage = 'done'; s.ready = true; s.brag = true; }, next: 'loud' },
        ],
      },
      quiet: { text: '(He doesn\'t say anything. He just nods, too many times.)', mood: 'happy', do: (g) => g.notify('Go and see Sol. Don\'t tell him what it was.', 'good'), options: [bye()] },
      loud: { text: 'I will. I\'ll remember. Everybody\'s gonna know what you did for me.', mood: 'happy', do: (g) => g.notify('Go and see Sol.', 'info'), options: [bye()] },
    },
  },

  // ───────────────────────── rent collectors for your crew ─────────────────────────
  cr_shake: {
    start: () => 'hi',
    nodes: {
      hi: {
        text: (g) => {
          const f = C(g).s.shake!, n = C(g).rent(f);
          return f === 'table' ? `Viktor sends his compliments on your little enterprise. Enterprises pay rent. $${n} a week, through the Clerk, and nobody from the table touches anybody wearing your colour. That's not a threat. Viktor doesn't make threats. He makes arrangements.`
            : `Gaff says you're standing on his yard selling to his people. That's $${n}, every week, or the laundry gets real slippery for your boys. Real slippery. People fall down in there all the time. Hit their heads on the dryers. Bleed out on the clean sheets. Shame.`;
        },
        mood: 'angry',
        options: [
          { text: (g) => `Pay it. ($${C(g).rent(C(g).s.shake!)})`, if: (g) => g.money >= C(g).rent(C(g).s.shake!), do: (g) => C(g).payRent(C(g).s.shake!, false), next: 'paid' },
          { text: (g) => `Pay in smokes. (${Math.ceil(C(g).rent(C(g).s.shake!) / U(g).eco.cigPrice())} packs)`, if: (g) => U(g).eco.packs() >= Math.ceil(C(g).rent(C(g).s.shake!) / U(g).eco.cigPrice()), do: (g) => C(g).payRent(C(g).s.shake!, true), next: 'paid' },
          { text: (g) => `Tell ${C(g).s.shake === 'pier' ? 'Gaff' : 'Viktor'} if he wants to talk, he can talk to me himself.`, do: (g) => C(g).refuseRent(C(g).s.shake!), next: 'refused' },
          { text: 'Go fuck yourself.', do: (g) => { const f = C(g).s.shake!; C(g).refuseRent(f); const p = N(g); if (g.rng.chance(0.5)) { p.hostile = true; p.bark = 'Wrong answer.'; p.barkT = 2; } }, next: 'refused' },
        ],
      },
      paid: { text: 'See? Business. Nobody had to bleed. This week.', options: [bye()] },
      refused: { text: (g) => g.pick(['Your funeral. Literally, maybe.', 'I\'ll pass it on. Word for word. Especially the go-fuck-yourself part.', 'Okay. Okay. Remember you said that.']), mood: 'angry', options: [bye()] },
    },
  },
};
Object.assign(DIALOGUE, CREW_DIALOGUE);

// ───────────────────────── patches into the leaders' trees ─────────────────────────
/** insert options just before a node's final "leave" option */
function addOpts(tree: string, node: string, opts: DOpt[]) {
  const n = DIALOGUE[tree]?.nodes[node];
  if (!n) return;
  const list = (n.options ||= []);
  list.splice(Math.max(0, list.length - 1), 0, ...opts);
}
const sit = (f: FID): DOpt => ({ text: 'We should talk about my crew.', if: (g) => C(g).canSit(f), next: 'cr_sit' });
const s_ = (g: Game) => C(g).s;

// Viktor: ten percent and keep your pruno off his card table
addOpts('viktor', 'idle', [sit('table')]);
Object.assign(DIALOGUE.viktor.nodes, {
  cr_sit: {
    text: (g) => `Sit. ...You have opened a little shop across the street from my shop, ${s_(g).name}. I understand. Everybody wants a shop. Here is what I propose. Ten percent of what your boys make comes to the Clerk. ${s_(g).racket === 'hooch' ? 'Your pruno stays away from my card table — drunk men don\'t pay their debts, they just argue about them.' : ''} And nobody from my table touches anybody from yours. Peace is cheaper than war. I say this to everybody. Nobody listens until it is expensive.`,
    options: [
      { text: 'Ten percent. Done.', do: (g) => C(g).truce('table', 0.1, 'Ten percent of your take goes to the Clerk.'), next: 'cr_sit_ok' },
      { text: '"Five. And you\'re getting a bargain." [CHA]', check: { stat: 'cha', dc: 42, pass: 'cr_sit_five', fail: 'cr_sit_no' } },
      { text: 'No.', do: (g) => { const s = s_(g); s.tension.table = Math.min(100, s.tension.table + 18); }, next: 'cr_sit_war' },
    ],
  },
  cr_sit_ok: { text: 'Good. Now we are two businessmen. It is a much nicer thing to be than two corpses.', mood: 'happy', options: [bye()] },
  cr_sit_five: { text: '(He laughs — actually laughs.) Five. Fine. You have a mouth. Mouths are useful. Five percent, and I will tell Brick your name is not a word he needs to know.', mood: 'happy', do: (g) => C(g).truce('table', 0.05, 'Five percent to the Clerk. Viktor laughed. That\'s new.'), options: [bye()] },
  cr_sit_no: { text: 'Hm. You mistake politeness for weakness. Many people do, once. The ones who do it twice don\'t get a third time. Ten percent remains the offer. It will not always remain.', mood: 'angry', do: (g) => { const s = s_(g); s.tension.table = Math.min(100, s.tension.table + 8); }, options: [bye()] },
  cr_sit_war: { text: 'Then we will do this the expensive way. Don\'t take it personally. It is only accounting.', mood: 'angry', options: [bye()] },
} as Record<string, DNode>);

// Gaff: off his court, or fight him for it
addOpts('gaff', 'idle', [sit('pier')]);
Object.assign(DIALOGUE.gaff.nodes, {
  cr_sit: {
    text: (g) => { const s = s_(g); const court = s.racket === 'court' || s.racket === 'protection'; return `${s.initials}. Cute. You know what you are? You're me, two years ago, except I had the decency to do it to somebody my own size. ${court ? `You're running ${RACKETS[s.racket!].name.toLowerCase()} on my yard. My customers. My court.` : ''}${s.turf === 'courtside' ? ' And your boys stand on my sideline like they paid for the seats.' : ''} Here's the deal. ${court ? 'You drop it. ' : ''}${s.turf === 'courtside' ? 'You get off my sideline. ' : ''}Fifteen percent of whatever you make. And we never had this conversation.`; },
    mood: 'angry',
    options: [
      { text: 'Done. Fifteen percent, and we move.', do: (g) => { const s = s_(g); if (s.racket === 'court' || s.racket === 'protection') s.racket = 'tattoo'; if (s.turf === 'courtside') s.turf = null; C(g).truce('pier', 0.15, `Fifteen percent to Gaff${s.racket === 'tattoo' ? ', and you\'re in the ink business now' : ''}.`); }, next: 'cr_sit_ok' },
      { text: '"Or I put you through that fence, and we call it even." [STR]', check: { stat: 'str', dc: 38, pass: 'cr_sit_hard', fail: 'cr_sit_no' } },
      { text: 'Fuck your court.', do: (g) => { const s = s_(g); s.tension.pier = Math.min(100, s.tension.pier + 20); }, next: 'cr_sit_war' },
    ],
  },
  cr_sit_ok: { text: 'Look at that. Diplomacy. Ninth Street\'s growing up.', options: [bye()] },
  cr_sit_hard: { text: '(He looks at you for a long time. Then he grins.) ...Fuck it. You would, too. Fine. Truce. No money. But you stay off my court, and if anybody asks, I won this conversation.', mood: 'happy', do: (g) => { const s = s_(g); if (s.turf === 'courtside') s.turf = null; C(g).truce('pier', 0, 'No tribute — Gaff respects a threat he believes.'); }, options: [bye()] },
  cr_sit_no: { text: 'Ha! Through the fence. Okay, big man. Offer\'s off the table. See you in the laundry, bitch.', mood: 'angry', do: (g) => { const s = s_(g); s.tension.pier = Math.min(100, s.tension.pier + 15); }, options: [bye()] },
  cr_sit_war: { text: 'Then it\'s war, and I\'m better at war than you. Ninth Street doesn\'t lose. We just bleed till the other guy gets bored, and then we open him up while he yawns.', mood: 'angry', options: [bye()] },
} as Record<string, DNode>);

// Sol: keep your people out of the garden and off the new fish
addOpts('sol', 'idle', [sit('count')]);
Object.assign(DIALOGUE.sol.nodes, {
  cr_sit: {
    text: (g) => { const s = s_(g); return `I don't want your money, son. I've got thirty-one years and a tomato plant; what would I buy? ${s.turf === 'gardenbench' ? 'Your boys sit on my garden fence and flick their butts into my beans. ' : ''}${s.racket === 'protection' ? 'And you\'re charging frightened men for safety. That\'s the oldest con in here. I used to run it. ' : ''}Keep your people out of my garden and off the new fish, and the old men will forget you exist. That's the best thing that can happen to a crew. Ask Viktor.`; },
    options: [
      { text: 'Alright, Sol. You have my word.', do: (g) => { const s = s_(g); if (s.turf === 'gardenbench') s.turf = null; if (s.racket === 'protection') s.racket = 'tattoo'; C(g).truce('count', 0, 'The old men will forget you exist.'); }, next: 'cr_sit_ok' },
      bye('I\'ll think about it.'),
    ],
  },
  cr_sit_ok: { text: 'Your word. Good. Words are the only thing in here they can\'t confiscate. Mind you keep it.', mood: 'happy', options: [bye()] },
} as Record<string, DNode>);

// Brick: the Old Heads' beating test
const brickStart = DIALOGUE.brick.start;
DIALOGUE.brick.start = (g) => (I(g)?.fid === 'count' && I(g)?.stage === 'beat' && !g.uw.ini.beat ? 'oh_beat' : brickStart(g));
Object.assign(DIALOGUE.brick.nodes, {
  oh_beat: {
    text: '(Brick looks at you. Then at your hands.) Somebody took my bag. Coffee. Soup. My little cakes. The good ones, with the cream. ...You got something to fucking say to me?',
    mood: 'angry',
    options: [
      { text: '"It was me. I took it."', do: (g) => g.uw.ini.startBeat(), next: null },
      bye('...No. Nothing.'),
    ],
  },
} as Record<string, DNode>);

