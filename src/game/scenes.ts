/** Story cutscenes, played in-engine by Cutscene (see cutscene.ts). */
import type { Game } from './game';
import type { Scene, Step } from './cutscene';
import type { Appearance } from '../render/people';

const UP = -Math.PI / 2, DOWN = Math.PI / 2, RIGHT = 0;

const guardAp = (skin: string, hair: string, hairStyle = 1, facial = 0, build = 2): Appearance => ({ skin, hairStyle, hairColor: hair, facial, build, mark: 0, outfit: 'guard' });
const lastFirst = (name: string) => { const p = name.trim().split(/\s+/); return p.length > 1 ? `${p.slice(1).join(' ')}, ${p[0]}` : name; };

// Cell 3 geometry (tiles): cell interior x 23..26, y 11..13; barred door at (24,14); corridor y 15..17; block gate (40,22).
const CELL3_DOOR: [number, number] = [24, 14];

// ───────────────────────── Day 1: arrival ─────────────────────────
export function arrivalScene(g: Game, onDone: () => void): Scene {
  const num = g.profile.number;
  return {
    id: 'arrival',
    steps: [
      { t: 'fade', to: 1, s: 0 },
      { t: 'bars', on: true },
      { t: 'place', who: 'player', at: [25, 12], dir: DOWN },
      { t: 'place', who: 'jonah', at: [23, 11.4], sleeping: true },
      { t: 'place', who: 'rourke', at: [33.5, 15.7], dir: Math.PI },
      { t: 'cam', at: [31, 14.6], snap: true },
      { t: 'sfx', name: 'ferry.horn', distant: true }, // the boat that brought you, leaving without you
      { t: 'title', text: 'Cell Block A', sub: 'Day 1 · 6:05 AM', s: 2.0 },
      { t: 'fade', to: 0, s: 1.2 },
      { t: 'move', who: 'rourke', to: [25.4, 15.7], speed: 60 },
      { t: 'cam', at: [26, 14], speed: 0.9 },
      { t: 'sfx', name: 'count.whistle' },
      { t: 'bubble', who: 'rourke', text: 'Count! On your fucking feet!', s: 2.0 },
      { t: 'sfx', name: 'lights.on' }, { t: 'sfx', name: 'lights.on', vol: 0.55, delay: 1.1 },
      { t: 'narrate', text: 'The lights come on a bank at a time, whether you are ready or not. Somewhere down the tier, a man is already crying.', s: 3.4 },
      { t: 'bubble', who: 'rourke', text: 'Four.', s: 1.2 },
      { t: 'waitMoves' },
      { t: 'face', who: 'rourke', at: 'player' },
      { t: 'say', who: 'rourke', text: `Three. Pryor. And ${num}.`, bubble: true, s: 2.0 },
      { t: 'say', who: 'rourke', text: 'Six and nine-thirty, you stand at those bars where I can see you. I don\'t count twice. Men who make me count twice go in the book, and men in the book go on the boat.', s: 5.0 },
      { t: 'bubble', who: 'rourke', text: 'Pryor. Teach the new boy the count.', s: 2.4 },
      { t: 'move', who: 'rourke', to: [[30, 15.7], [37, 15.7]], speed: 56 },
      { t: 'do', fn: (gg) => { const j = gg.npc('jonah'); if (j) j.sleeping = false; } },
      { t: 'place', who: 'jonah', at: [23.7, 12.1], dir: RIGHT },
      { t: 'cam', at: [24.6, 12.8], speed: 1.8 },
      { t: 'face', who: 'player', at: 'jonah' },
      { t: 'wait', s: 0.8 },
      { t: 'bubble', who: 'jonah', text: '...Hey.', s: 1.4 },
      { t: 'wait', s: 0.9 },
      { t: 'say', who: 'jonah', text: 'Hey. Hi. Don\'t — he\'s like that with everybody. He\'s a prick. You get used to it. I didn\'t. But you might.', s: 4.6 },
      { t: 'bars', on: false },
      { t: 'cam', at: null },
    ],
    onEnd: (gg) => {
      const j = gg.npc('jonah'); if (j) { j.sleeping = false; j.dir = RIGHT; j.talkCd = 3; }
      onDone();
    },
  };
}

// ───────────────────────── Chapter 3: Jonah's night ─────────────────────────
export function jonahNightScene(g: Game): Scene {
  const num = g.profile.number;
  const close = g.relOf('jonah') >= 25;
  const steps: Step[] = [
    { t: 'fade', to: 1, s: 0 },
    { t: 'bars', on: true },
    { t: 'do', fn: (gg) => { gg.player.sleeping = false; gg.flags.sleepUntil = undefined; } },
    { t: 'place', who: 'player', at: [25.2, 12.2], dir: DOWN },
    { t: 'place', who: 'jonah', at: [23, 11.4], sleeping: true },
    { t: 'place', who: 'rourke', at: [39.5, 16], dir: Math.PI },
    { t: 'spawn', id: 'mercer', name: 'Ofc. Mercer', ap: guardAp('#d29b6c', '#141210', 0, 2, 2), at: [40.5, 16.8], flashlight: true },
    { t: 'spawn', id: 'huang', name: 'Ofc. Huang', ap: guardAp('#f3d2b3', '#3b2516', 1, 0, 1), at: [41.2, 15.6], flashlight: true },
    { t: 'do', fn: (gg) => { const r = gg.npc('rourke'); if (r) r.flashlight = true; } },
    { t: 'cam', at: [31, 15], snap: true },
    { t: 'sfx', name: 'sting.low' },
    { t: 'title', text: '2:00 AM', s: 2.4 },
    { t: 'fade', to: 0, s: 1.8, wait: false },
    { t: 'narrate', text: 'Boots on concrete. Three sets, in step. Somebody down the tier says "oh, fuck" very quietly. A flashlight beam crawls across the ceiling and stops on your bunk.', s: 4.4 },
    { t: 'move', who: 'rourke', to: [25.5, 15.5], speed: 78 },
    { t: 'move', who: 'mercer', to: [24.3, 15.7], speed: 82 },
    { t: 'move', who: 'huang', to: [26.8, 16.4], speed: 76 },
    { t: 'cam', at: [25, 14], speed: 1.4 },
    { t: 'waitMoves' },
    { t: 'face', who: 'rourke', at: UP }, { t: 'face', who: 'mercer', at: UP }, { t: 'face', who: 'huang', at: UP },
    { t: 'say', who: 'rourke', text: 'Pryor. Up. Now, boy.', bubble: true, s: 2.0 },
    { t: 'door', at: CELL3_DOOR, s: 16 },
    { t: 'move', who: 'mercer', to: [[24.3, 14.2], [24.3, 13]], speed: 60, wait: true },
    { t: 'place', who: 'jonah', at: [23.7, 12.2], dir: RIGHT },
    { t: 'face', who: 'mercer', at: 'jonah' },
    { t: 'say', who: 'jonah', text: 'What — what time is it?', s: 2.0 },
    { t: 'say', who: 'mercer', name: 'Officer Mercer', text: 'Transfer. Shoes on.', bubble: true, s: 2.0 },
    { t: 'say', who: 'jonah', text: 'Transfer where? Nobody said anything about a — I didn\'t sign anything, I didn\'t —' , s: 3.0 },
    { t: 'say', who: 'mercer', name: 'Officer Mercer', text: 'Shoes, Pryor. Or we carry you, and you won\'t like how.', bubble: true, s: 2.8 },
    { t: 'face', who: 'jonah', at: 'player' },
    { t: 'face', who: 'player', at: 'jonah' },
    { t: 'wait', s: 0.8 },
    { t: 'say', who: 'jonah', text: 'I\'m awake. See? I woke up.', s: 3.0 },
    close
      ? { t: 'narrate', text: 'On his way past he presses something into your hand. A pencil stub, chewed flat at the end.', s: 3.6 }
      : { t: 'narrate', text: 'He looks at you across the dark. He doesn\'t say anything else. He doesn\'t have to.', s: 3.4 },
    { t: 'move', who: 'jonah', to: [[24.3, 14.2], [24.3, 16], [36, 16.2], [40, 18.5], [40, 23]], speed: 60 },
    { t: 'wait', s: 0.5 },
    { t: 'move', who: 'mercer', to: [[24.3, 14.4], [24.6, 16.4], [36, 16.6], [40.4, 18.7], [40.4, 23]], speed: 60 },
    { t: 'move', who: 'huang', to: [[36, 16.4], [39.6, 18.4], [39.6, 23]], speed: 62 },
    { t: 'wait', s: 1.0 },
    { t: 'face', who: 'rourke', at: 'player' },
    { t: 'cam', at: [25, 14.2], speed: 1.5 },
    { t: 'say', who: 'rourke', text: 'Don\'t.', bubble: true, s: 1.8 },
    { t: 'wait', s: 0.6 },
    { t: 'say', who: 'rourke', text: 'Not tonight. Not ever. You get off that bunk, I break both your knees and write it up as a fall.', s: 4.0 },
    { t: 'say', who: 'rourke', text: `Go to sleep, ${num}. You're not on tonight's list. Yet.`, s: 3.2 },
    { t: 'move', who: 'rourke', to: [[30, 15.7], [37, 16], [40, 19], [40, 23]], speed: 62 },
    { t: 'wait', s: 1.2 },
    { t: 'fade', to: 0.72, s: 1.8 },
    { t: 'hide', who: 'jonah' }, { t: 'hide', who: 'mercer' }, { t: 'hide', who: 'huang' },
    { t: 'sfx', name: 'ferry.engine', distant: true, delay: 1.2 },
    { t: 'narrate', text: 'The cell is very quiet. Then, somewhere under the walls, a diesel engine turns over, idles, and pulls away from the dock.', s: 4.6 },
    { t: 'narrate', text: close
      ? 'You hold the pencil until it\'s warm. On the wall above his bunk, the heron still only has one wing.'
      : 'On the wall above his bunk, in the dark, you can just make out the heron. He never finished the second wing.', s: 4.6 },
    { t: 'fade', to: 0, s: 1.2 },
  ];
  return {
    id: 'jonahNight', steps,
    tick: (gg) => { const r = gg.npc('rourke'); if (r) r.flashlight = true; },
    onEnd: (gg) => {
      gg.flags.jonah_taken = true;
      const j = gg.npc('jonah'); if (j) { j.hidden = true; j.x = -999; j.sleeping = false; }
      const r = gg.npc('rourke'); if (r) { r.x = 40 * 32 + 16; r.y = 23 * 32 + 20; }
      gg.mood(-30);
      gg.checkStory();
    },
  };
}

// ───────────────────────── Chapter 4: the ledger ─────────────────────────
export function ledgerScene(g: Game): Scene {
  const me = `${lastFirst(g.profile.name)} · ${g.profile.number} · Fit?`;
  return {
    id: 'ledger',
    steps: [
      { t: 'bars', on: true },
      { t: 'cam', at: 'player', speed: 3 },
      { t: 'narrate', text: 'Inside: cufflinks, a passport that isn\'t his, and a green clothbound book. Columns ruled by hand.', s: 3.4 },
      { t: 'sfx', name: 'sting.reveal' },
      { t: 'doc', title: 'Meridian — accounts', s: 7.5, lines: [
        '11 Sept 2009 · Hale, Leland · 07118 · Fit. Delivered. Paid.',
        '… thirty-one pages of the same hand …',
        'Pryor, Jonah · 40917 · Fit. Delivered. Paid.',
        `~${me}`,
      ] },
      { t: 'narrate', text: 'Your own name. In pencil. Pencil means not yet.', s: 3.0 },
      { t: 'sfx', name: 'radio', distant: true }, { t: 'sfx', name: 'chair.scrape', distant: true, delay: 1.3 },
      { t: 'narrate', text: 'Through the wall, in the guard room, a radio goes quiet. A chair scrapes back.', s: 3.0 },
      { t: 'bars', on: false },
    ],
    onEnd: (gg) => {
      gg.notify('Someone\'s coming from the guard room. Get out of the office.', 'warn');
      gg.addHeat(10);
      // send the nearest ordinary guard to check the office
      const office = { x: 80 * 32 + 16, y: 14 * 32 + 20 };
      const guards = gg.people.filter((p) => p.kind === 'guard' && !p.key && !p.hidden && p.gstate !== 'chase');
      guards.sort((a, b) => Math.hypot(a.x - office.x, a.y - office.y) - Math.hypot(b.x - office.x, b.y - office.y));
      const gd = guards[0];
      if (gd) {
        if (Math.hypot(gd.x - office.x, gd.y - office.y) > 12 * 32) { gd.x = 70 * 32 + 16; gd.y = 18 * 32 + 20; }
        gd.gstate = 'investigate'; gd.lastSeen = { ...office }; gd.alert = Math.max(gd.alert, 0.3); gd.lostT = -8; gd.path = []; gd.goal = undefined;
        gd.bark = 'Who\'s got the light on in there?'; gd.barkT = 3;
      }
    },
  };
}

// ───────────────────────── Chapter 5: Daylight ─────────────────────────
export function daylightScene(g: Game): Scene {
  return {
    id: 'daylight', endBlack: true,
    steps: [
      { t: 'fade', to: 1, s: 0.8 },
      { t: 'bars', on: true },
      { t: 'title', text: `Day ${g.day} · 8:00 AM`, sub: 'Word from the mainland', s: 2.6 },
      { t: 'do', fn: (gg) => { gg.disguised = false; gg.player.ap = { ...gg.player.ap, outfit: 'inmate' }; } },
      { t: 'place', who: 'player', at: [84.6, 36], dir: UP },
      { t: 'place', who: 'pell', at: [85.8, 36.3], dir: UP },
      { t: 'place', who: 'calloway', at: [81.5, 33.6], dir: RIGHT },
      { t: 'spawn', id: 'tA', name: 'State Trooper', ap: { skin: '#b07a4f', hairStyle: 0, hairColor: '#141210', facial: 0, build: 2, mark: 0, outfit: 'captain' }, at: [81.2, 32.7], dir: RIGHT },
      { t: 'spawn', id: 'tB', name: 'State Trooper', ap: { skin: '#f3d2b3', hairStyle: 1, hairColor: '#a0693a', facial: 3, build: 2, mark: 0, outfit: 'captain' }, at: [81.2, 34.6], dir: RIGHT },
      { t: 'cam', at: [86, 34.6], snap: true },
      { t: 'fade', to: 0, s: 1.6, wait: false },
      { t: 'sfx', name: 'ferry.horn', distant: true }, { t: 'sfx', name: 'applause', delay: 3.4 },
      { t: 'narrate', text: 'They come at eight, in four State Police boats, with the lights going and no sirens. Every man on the yard stops what he\'s doing. Somebody starts to clap. Then everybody does.', s: 5.2 },
      { t: 'move', who: 'calloway', to: [85, 33.6], speed: 36 },
      { t: 'move', who: 'tA', to: [84.5, 32.7], speed: 36 },
      { t: 'move', who: 'tB', to: [84.5, 34.6], speed: 36, wait: true },
      { t: 'face', who: 'calloway', at: 'player' },
      { t: 'face', who: 'player', at: 'calloway' },
      { t: 'say', who: 'calloway', text: '"For there is nothing covered, that shall not be revealed." Luke, twelve.', s: 4.0 },
      { t: 'say', who: 'calloway', text: 'I always took that one as a comfort.', s: 3.0 },
      { t: 'say', who: 'tA', name: 'State Trooper', text: 'Keep walking, sir.', bubble: true, s: 2.0 },
      { t: 'door', at: [87, 33], s: 14 }, { t: 'door', at: [87, 34], s: 14 },
      { t: 'move', who: 'calloway', to: [[88.5, 33.6], [90.6, 33.8], [90.6, 41]], speed: 38 },
      { t: 'move', who: 'tA', to: [[88.5, 32.9], [90.2, 33.2], [90.2, 41]], speed: 38 },
      { t: 'move', who: 'tB', to: [[88.5, 34.3], [91.2, 34.4], [91.2, 41]], speed: 38 },
      { t: 'cam', at: [87.5, 35], speed: 0.6 },
      { t: 'wait', s: 2.6 },
      { t: 'face', who: 'pell', at: 'player' },
      { t: 'face', who: 'player', at: 'pell' },
      { t: 'say', who: 'pell', text: 'It\'s done.', s: 2.0 },
      { t: 'say', who: 'pell', text: 'They kept your clothes in a paper bag at intake. Go and ask for them. They have to say yes now. ...Rourke tried to start the ferry. He cried when they cuffed him. I wish you\'d seen it.', s: 6.2 },
      { t: 'fade', to: 1, s: 1.8 },
    ],
    onEnd: (gg) => gg.end('daylight'),
  };
}

// ───────────────────────── Escape getaways ─────────────────────────
export function getawayScene(g: Game, route: string): Scene {
  const ledger = !!g.flags.ledger_out;
  const end = (gg: Game) => gg.end(route);
  if (route === 'drain') return {
    id: 'getaway_drain', endBlack: true, onEnd: end,
    steps: [
      { t: 'bars', on: true },
      { t: 'cam', at: 'player', speed: 3 },
      { t: 'sfx', name: 'panel.lift' },
      { t: 'narrate', text: 'You lift the panel. The hole under the bunk breathes cold air at you, like something asleep.', s: 2.6 },
      { t: 'do', fn: (gg) => { gg.player.hidden = true; } },
      { t: 'fade', to: 1, s: 1.2 },
      { t: 'narrate', text: 'Brick. Then mud. Then brick again, older, the kind somebody made by hand in 1931.', s: 3.4 },
      ...(ledger ? [{ t: 'narrate', text: 'The ledger is in a bread bag inside your shirt. Every time you go flat on it, the corners dig in. Good.', s: 3.4 } as Step] : []),
      { t: 'narrate', text: 'You stop counting metres and count breaths. Then you lose count of those.', s: 3.0 },
      { t: 'narrate', text: 'Then the air changes. Cold, and moving, and it tastes of salt.', s: 3.0 },
    ],
  };
  if (route === 'laundry') return {
    id: 'getaway_laundry', endBlack: true, onEnd: end,
    steps: [
      { t: 'bars', on: true },
      { t: 'do', fn: (gg) => { gg.player.hidden = true; const h = gg.npc('hank'); if (h) h.hidden = false; } },
      { t: 'place', who: 'hank', at: [17.5, 37.4], dir: DOWN },
      { t: 'spawn', id: 'dorsey', name: 'Ofc. Dorsey', ap: guardAp('#8a5a3c', '#141210', 0, 3, 2), at: [15, 45.5], dir: UP },
      { t: 'door', at: [17, 42], s: 12 },
      { t: 'cam', at: 'hank', snap: true },
      { t: 'move', who: 'hank', to: [[17.5, 41], [17.5, 44], [13.5, 46.2]], speed: 44 },
      { t: 'sfx', name: 'cart.roll', at: 'hank' },
      { t: 'narrate', text: 'Under a hundred pounds of damp linen, you feel the cart tip over the lip of the loading bay.', s: 3.0 },
      { t: 'wait', s: 1.4 },
      { t: 'face', who: 'dorsey', at: 'hank' },
      { t: 'say', who: 'dorsey', name: 'Officer Dorsey', text: 'Heavy one today, Hank. What, they shitting bricks in there?', bubble: true, s: 2.2 },
      { t: 'say', who: 'hank', text: 'They\'re all heavy. Move your fat ass off my tailgate.', bubble: true, s: 2.0 },
      { t: 'waitMoves' },
      { t: 'fade', to: 1, s: 1.2 },
      { t: 'sfx', name: 'truck.door' },
      { t: 'narrate', text: 'The truck door comes down. Somebody slaps it twice. You start breathing again.', s: 3.2 },
    ],
  };
  if (route === 'disguise') return {
    id: 'getaway_disguise', endBlack: true, onEnd: end,
    steps: [
      { t: 'bars', on: true },
      { t: 'fade', to: 1, s: 0.6 },
      { t: 'place', who: 'player', at: [84.2, 33.6], dir: RIGHT },
      { t: 'spawn', id: 'gate', name: 'Gate officer', ap: guardAp('#e8b994', '#8d8d8d', 0, 3, 3), at: [86.2, 35.2], dir: UP },
      { t: 'door', at: [87, 33], s: 12 }, { t: 'door', at: [87, 34], s: 12 },
      { t: 'cam', at: [86.8, 34.2], snap: true },
      { t: 'fade', to: 0, s: 1.0 },
      { t: 'sfx', name: 'gate.buzz', at: [87, 33.5] },
      { t: 'narrate', text: 'Don\'t run. Guards don\'t run.', s: 2.0 },
      { t: 'move', who: 'player', to: [[86, 33.6], [88.4, 33.6]], speed: 54 },
      { t: 'wait', s: 1.2 },
      { t: 'face', who: 'gate', at: 'player' },
      { t: 'say', who: 'gate', name: 'Gate officer', text: 'Night.', bubble: true, s: 1.8 },
      { t: 'say', who: 'gate', name: 'Gate officer', text: 'Tell Mercer he still owes me twenty, the cheap fuck.', bubble: true, s: 2.6 },
      { t: 'move', who: 'player', to: [[90.5, 33.8], [90.5, 40]], speed: 54 },
      { t: 'cam', at: 'player', speed: 1.2 },
      ...(ledger ? [{ t: 'narrate', text: 'The ledger is buttoned inside a jacket that belongs to a man named Brandt.', s: 3.0 } as Step] : []),
      { t: 'wait', s: 1.6 },
      { t: 'fade', to: 1, s: 1.4 },
    ],
  };
  // wall (default)
  const spd = new Map<object, number>();
  return {
    id: 'getaway_wall', endBlack: true,
    tick: (gg) => {
      gg.alarm = 1.5;
      for (const s of gg.searchlights) { if (!spd.has(s)) { spd.set(s, s.spd); s.spd *= 4; } }
    },
    onEnd: (gg) => { for (const s of gg.searchlights) if (spd.has(s)) s.spd = spd.get(s)!; end(gg); },
    steps: [
      { t: 'bars', on: true },
      { t: 'cam', at: 'player', speed: 3 },
      { t: 'do', fn: (gg, sc) => { gg.shake = 0.8; sc.ui.alarm(true); } },
      ...(g.flags.grappled ? [] : [{ t: 'sfx', name: 'fence.twang', vol: 0.6 } as Step]),
      { t: 'narrate', text: g.flags.grappled ? 'The hook bites on the third throw. Your hands open up on the rope and you don\'t feel it until the top.' : 'You\'re through. Behind you the cut fence is still ringing.', s: 3.4 },
      { t: 'narrate', text: `Up in the north tower, someone is shouting a number into a radio. ${g.profile.number}. Yours.`, s: 3.2 },
      { t: 'do', fn: (gg) => { gg.shake = 0.5; } },
      { t: 'fade', to: 1, s: 1.6 },
      { t: 'sfx', name: 'splash' },
      { t: 'narrate', text: 'Then the sea. Cold enough to stop your heart.', s: 2.6 },
    ],
  };
}

// ───────────────────────── First time caught over the wall: the Warden's lesson ─────────────────────────
// Plays once per save (flags.warden_spanked), straight after the bust and before the normal solitary flow.
// The over-the-knee tableau is a comic inset drawn by render/riotfx.ts from g.riot.spank.
export function wardenSpankScene(g: Game, onDone: () => void): Scene {
  const num = g.profile.number;
  const first = g.profile.name.split(' ')[0];
  const swing = (gg: Game) => gg.riot.spankSwing();
  const SMACK = 0.5; // the hand lands 0.5 s after the swing starts (RiotSystem.spankTick): the line comes up on the smack
  return {
    id: 'warden_spank',
    steps: [
      { t: 'fade', to: 1, s: 0.35 },
      { t: 'bars', on: true },
      { t: 'do', fn: (gg) => { gg.riot.spankBegin(); gg.disguised = false; gg.player.ap = { ...gg.player.ap, outfit: 'inmate' }; } },
      { t: 'cam', at: [79, 15], snap: true },
      { t: 'title', text: 'The Warden\'s Office', sub: 'Twenty minutes later', s: 1.8 },
      { t: 'fade', to: 0, s: 0.6 },
      { t: 'narrate', text: 'Warden Calloway was called away from a very good dinner for this. He has not taken off his napkin.', s: 3.4 },
      { t: 'say', name: 'Warden Calloway', text: `Inmate ${num}. Over my fence. On my island. In my good shoes.`, s: 3.4 },
      { t: 'say', name: 'Warden Calloway', text: 'My father did this to me once. I turned out marvellous.', s: 3.2 },
      { t: 'do', fn: swing }, { t: 'wait', s: SMACK },
      { t: 'say', name: 'Warden Calloway', text: 'One for the fence.', s: 1.9 },
      { t: 'do', fn: swing }, { t: 'wait', s: SMACK },
      { t: 'say', name: 'Warden Calloway', text: 'One for the paperwork.', s: 2.0 },
      { t: 'do', fn: swing }, { t: 'wait', s: SMACK },
      { t: 'say', name: 'Warden Calloway', text: 'And one because I had to cancel dinner.', s: 2.6 },
      { t: 'say', name: first, text: '...Is this even legal?', s: 2.0 },
      { t: 'say', name: 'Warden Calloway', text: 'Stand up straight, son. Solitary is down the hall. Mind the step.', s: 3.0 },
      { t: 'fade', to: 1, s: 0.9 },
      { t: 'do', fn: (gg) => gg.riot.spankEnd() },
    ],
    onEnd: (gg) => { gg.riot.spankEnd(); onDone(); },
  };
}
