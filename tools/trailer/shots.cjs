// Trailer shot definitions (real in-engine footage, staged through window.__T from session.cjs).
// Setup / frame / camFn functions are serialised and run in the page, so they must be self-contained.
// cam: keyframes [t (s), x (tiles), y (tiles), zoom], smoothstep-eased. camFn(t) may return [x, y, zoom] instead.
// pre: seconds simulated (no rendering) after setup, before frame 0. hud: show the game HUD (gameplay shots).
// Captured at 1920x804 (2.39:1); the edit adds the letterbox.

const SHOTS = {
  // ───────── Act I: the night ferry ─────────
  ferry_bg: {
    // the title-screen ferry backdrop, framed tight on the ferry with the island's tower lights behind it.
    // devicePixelRatio is forced to 2 so the canvas is drawn at 2x and the CSS push-in stays sharp.
    dur: 4.8, ferry: true,
    frame(t, dur) {
      if (!window.__dpr2) { window.__dpr2 = 1; Object.defineProperty(window, 'devicePixelRatio', { get: () => 2, configurable: true }); }
      const c = document.getElementById('bg'), u = t / dur, s = 2.0 + 0.2 * u * (2 - u);
      c.style.transformOrigin = '136px 685px'; c.style.transform = `scale(${s})`;
    },
  },

  dock: {
    // off the boat in a line, up the dock in the rain, to the man waiting under the lamp
    dur: 7.6, pre: 0.2,
    cam: [[0, 77.0, 103.4, 2.05], [2.4, 76.4, 102.9, 2.3], [6.6, 73.9, 100.6, 3.6], [7.6, 73.8, 100.5, 3.68]],
    setup() {
      const T = window.__T, g = T.g;
      T.setTime(1415); T.calm(); g.escape = () => {};
      for (const p of g.people) if (p.kind !== 'player') p.hidden = true;
      const cw = T.place(g.npc('calloway'), 73.5, 100.4, Math.PI / 2 - 0.5);
      const gs = g.people.filter((p) => p.kind === 'guard' && !p.key).slice(0, 2);
      const lamp = T.place(gs[0], 75.6, 101.0, Math.PI * 0.62); lamp.flashlight = true;
      const r = T.place(g.npc('rourke'), 78.4, 104.2, Math.PI); r.flashlight = true;
      const pl = T.place(g.player, 78.4, 104.2, Math.PI);
      const j = T.place(g.npc('jonah'), 78.4, 104.2, Math.PI);
      const g2 = T.place(gs[1], 78.4, 104.2, Math.PI); g2.flashlight = true;
      // the line steps off the boat one by one (hidden under the hull until their turn)
      const line = [[r, 0.0, [[77.4, 104.0], [75.2, 102.6], [74.6, 101.7]], -Math.PI / 2 - 0.3],
        [pl, 0.7, [[77.4, 104.1], [75.6, 103.2], [74.4, 102.3]], -Math.PI / 2 - 0.5],
        [j, 1.4, [[77.4, 104.2], [76.0, 103.7], [75.2, 103.0]], -Math.PI / 2 - 0.6],
        [g2, 2.1, [[77.4, 104.3], [76.6, 104.0]], Math.PI]];
      for (const [p] of line) p.hidden = true;
      let t = 0;
      T.tickers.push((dt) => { t += dt; for (const [p, at, pts, end] of line) if (t >= at && t - dt < at) { p.hidden = false; T.walk(p, pts, 38, end); } });
      T.tickers.push(() => { r.flashlight = g2.flashlight = lamp.flashlight = true; });
      void cw;
    },
  },

  // ───────── Act II: the rock ─────────
  count: {
    dur: 4.0, pre: 3.1,
    cam: [[0, 27.8, 14.9, 2.9], [4.0, 26.6, 14.6, 3.35]],
    setup() {
      const T = window.__T, g = T.g;
      g.scene.play(T.scenes.arrivalScene(g, () => {}));
      g.scene.ui.fade(0, 0);
    },
  },

  yard: {
    dur: 6.0, pre: 7,
    cam: [[0, 50.5, 52.5, 1.05], [6.0, 47.5, 51.0, 1.3]],
    setup() {
      const T = window.__T, g = T.g;
      const S = T.story.SCHEDULE;
      S.find((p) => p.id === 'yard').to = 1200; S.splice(S.findIndex((p) => p.from === 1020), 3); // keep the yard open into golden hour
      S.find((p) => p.from === 1290).from = 1200;
      T.setTime(1142, 1); T.calm();
      for (const p of T.inmates()) { let x, y; do { x = 25 + T.rand() * 56; y = 44.5 + T.rand() * 16.5; } while (!T.free(x, y)); p.x = x * 32 + 16; p.y = y * 32 + 16; p.path = []; p.goal = undefined; }
      g.player.x = 48 * 32; g.player.y = 52 * 32;
    },
  },

  viktor: {
    dur: 4.8, pre: 1,
    cam: [[0, 29.6, 48.1, 3.2], [4.8, 29.2, 47.9, 3.8]],
    setup() {
      const T = window.__T, g = T.g;
      const S = T.story.SCHEDULE;
      S.find((p) => p.id === 'yard').to = 1200; S.splice(S.findIndex((p) => p.from === 1020), 3);
      S.find((p) => p.from === 1290).from = 1200;
      T.setTime(1150, 1); T.calm();
      for (const p of T.inmates()) { let x, y; do { x = 36 + T.rand() * 40; y = 44.5 + T.rand() * 16.5; } while (!T.free(x, y)); p.x = x * 32 + 16; p.y = y * 32 + 16; p.path = []; }
      const v = T.place(g.npc('viktor'), 29.6, 48.4, Math.PI / 2);
      const b = T.place(g.npc('brick'), 28.0, 48.6, 0);
      const c = T.place(g.npc('clerk'), 31.0, 48.9, Math.PI);
      T.place(g.player, 29.6, 50.2, -Math.PI / 2);
      T.face(b, v); T.face(c, v);
      const extra = T.inmates().slice(0, 2); T.place(extra[0], 26.9, 49.6, 0); T.place(extra[1], 32.2, 47.8, Math.PI);
    },
  },

  lightsout: {
    dur: 4.6, pre: 1.0,
    cam: [[0, 33, 15.4, 2.6], [4.6, 29.0, 15.2, 2.95]],
    setup() {
      const T = window.__T, g = T.g;
      T.setTime(1395, 1); T.calm();
      for (const p of g.people) if (p.kind === 'inmate' && p.cell && p.cell <= 11) p.sleeping = true;
      T.ff(2);
      const r = T.place(g.npc('rourke'), 37.5, 15.6, Math.PI); r.flashlight = true;
      const gs = T.guards().slice(0, 2);
      T.place(gs[0], 39.0, 16.5, Math.PI); gs[0].flashlight = true;
      T.place(gs[1], 40.2, 15.3, Math.PI); gs[1].flashlight = true;
      T.walk(r, [[26, 15.6]], 30);
      T.walk(gs[0], [[27.5, 16.5]], 30);
      T.walk(gs[1], [[29, 15.3]], 30);
      g.player.sleeping = true; T.place(g.player, 25, 12, Math.PI / 2);
      let t = 0; T.tickers.push((dt) => { t += dt; r.dir = Math.PI - 0.5 + Math.sin(t * 1.1) * 0.55; gs[1].dir = Math.PI + 0.6 + Math.sin(t * 0.9 + 1) * 0.5; });
    },
  },

  // ───────── Act III: the yard turns ─────────
  standoff: {
    dur: 4.4, pre: 0.3,
    cam: [[0, 47.6, 50.8, 2.15], [4.4, 47.6, 50.3, 3.7]],
    setup() {
      const T = window.__T, g = T.g;
      T.setTime(900, 1); T.calm();
      for (const p of T.inmates()) { let x, y; do { x = 25 + T.rand() * 56; y = 44.5 + T.rand() * 16.5; } while (!T.free(x, y) || Math.hypot(x - 47.5, y - 50.5) < 7); p.x = x * 32 + 16; p.y = y * 32 + 16; p.path = []; }
      const A = g.uw.memberList('table').filter((p) => !p.hidden && p.key !== 'clerk' && p.key !== 'viktor').slice(0, 4);
      const B = g.uw.memberList('pier').filter((p) => !p.hidden && p.key !== 'gaff').slice(0, 4);
      const a = [g.npc('viktor'), ...A], b = [g.npc('gaff'), ...B];
      const off = [0, -1.1, 1.1, -2.1, 2.1];
      a.forEach((p, i) => T.place(p, 44.6 - (i ? 0.9 + (i > 2 ? 0.7 : 0) : 0), 50.5 + off[i], 0));
      b.forEach((p, i) => T.place(p, 50.6 + (i ? 0.9 + (i > 2 ? 0.7 : 0) : 0), 50.5 + off[i], Math.PI));
      T.walk(a[0], [[46.0, 50.5]], 16, 0); T.walk(b[0], [[49.2, 50.5]], 16, Math.PI);
      let t = 0;
      T.tickers.push((dt) => { t += dt; if (t > 0.5 && t - dt <= 0.5) T.bark(b[0], 'Landlord. You\'re on our court.', 2.8); if (t > 2.0 && t - dt <= 2.0) T.bark(a[0], 'Everything is my court.', 2.6); });
      const w = T.inmates().filter((p) => !a.includes(p) && !b.includes(p));
      w.slice(0, 18).forEach((p, i) => { const an = (i / 18) * Math.PI * 2; const x = 47.6 + Math.cos(an) * 6.2, y = 50.5 + Math.sin(an) * 3.9; if (T.free(x, y)) { T.place(p, x, y); p.dir = Math.atan2(-Math.sin(an), -Math.cos(an)); } });
    },
  },

  jumpin_talk: {
    dur: 4.6, pre: 3.5,
    cam: [[0, 41.5, 57.2, 3.0], [4.6, 41.6, 57.2, 3.5]],
    setup() {
      const T = window.__T, g = T.g;
      T.setTime(898, 1); T.calm();
      g.uw.s.init = { fid: 'pier', stage: 'jump', aday: g.day, miss: 0 };
      g.player.x = 41 * 32 + 16; g.player.y = 58 * 32 + 16;
      const crew = g.uw.ini.jumpCrew();
      for (const p of crew.atk) T.frozen.add(p);
      for (const p of T.guards()) if (Math.hypot(p.x / 32 - 41, p.y / 32 - 58) < 16) p.hidden = true;
      g.uw.ini.beginJump(crew);
    },
  },

  jumpin_fight: {
    dur: 2.4, pre: 1.6,
    cam: [[0, 41, 57.7, 3.4], [2.4, 41, 57.7, 3.7]],
    setup() {
      const T = window.__T, g = T.g;
      T.setTime(898, 1); T.calm();
      g.uw.s.init = { fid: 'pier', stage: 'jump', aday: g.day, miss: 0 };
      g.player.x = 41 * 32 + 16; g.player.y = 58 * 32 + 16;
      for (const p of T.guards()) if (Math.hypot(p.x / 32 - 41, p.y / 32 - 58) < 16) p.hidden = true;
      g.uw.ini.beginJump(g.uw.ini.jumpCrew());
      g.scene.skip();
      g.player.hp = 100; T.tickers.push(() => { g.player.hp = Math.max(g.player.hp, 60); });
    },
  },

  hoops: {
    // Gaff takes it to the rim and buries it: the drive and the jumper are the game's own hoops AI,
    // only the target spot and the outcome are pinned so the shot always drops
    dur: 3.6, pre: 0.15,
    cam: [[0, 72.2, 50.3, 2.8], [3.6, 74.1, 50.7, 3.55]],
    setup() {
      const T = window.__T, g = T.g, H = g.hoops;
      T.setTime(880, 1); T.calm();
      const pool = T.inmates().slice(0, 3); const gf = g.npc('gaff');
      const picks = [pool[0], gf, pool[1]];
      for (const p of picks) { p.x = 72 * 32; p.y = 51 * 32; }
      g.player.x = 71.2 * 32; g.player.y = 51.4 * 32;
      H.start('pickup', { kind: 'cash', amt: 20, mult: 1, offered: false, pre: [0, 0], post: [0, 0], book: 'Gaff' }, picks);
      H.npcShoot = function (h) { this.shoot(h, 'swish'); };
      const opp = H.players.find((h) => h.p === gf);
      gf.speed = 92;
      T.place(gf, 69.0, 49.3, 0, false);
      H.give(opp); opp.tx = 73.7 * 32; opp.ty = 50.9 * 32; H.banner.t = 0;
      // his man and the other two start where the drive goes past them
      const others = H.players.filter((h) => !h.me && h !== opp);
      others.forEach((h, i) => { h.p.x = (71.4 + i * 1.2) * 32; h.p.y = (50.0 + i * 1.6) * 32; });
      const w = T.inmates().slice(5, 17);
      w.forEach((p, i) => T.place(p, 68.8 + i * 0.75, 46.3 + (i % 2) * 0.5, Math.PI / 2));
    },
  },

  betui: {
    dur: 2.4, pre: 1.0, hud: true,
    cam: [[0, 71.5, 51, 2.2], [2.4, 71.5, 51, 2.3]],
    async setup() {
      const T = window.__T, g = T.g;
      T.setTime(880, 1); T.calm();
      g.money = 140; g.give('cigs'); g.give('cigs');
      T.place(g.npc('gaff'), 72, 51, Math.PI);
      for (const p of T.inmates().slice(0, 4)) { p.x = (70 + T.rand() * 4) * 32; p.y = (49 + T.rand() * 4) * 32; p.path = []; }
      g.player.x = 70 * 32; g.player.y = 51 * 32;
      const m = await import('/src/ui/hoopsui.ts');
      m.openCourt(g);
      const b = [...document.querySelectorAll('.panel .btn')].find((x) => x.textContent.startsWith('$20'));
      b && b.click();
    },
  },

  bribe: {
    dur: 3.8, pre: 0.4, hud: true,
    cam: [[0, 50.2, 24.6, 2.9], [3.8, 50.2, 24.6, 3.05]],
    async setup() {
      const T = window.__T, g = T.g;
      T.setTime(620, 1); T.calm();
      const gd = g.people.find((p) => p.name === 'Ofc. Lacey') || T.guards()[0];
      T.place(gd, 51, 24.4, Math.PI);
      T.place(g.player, 49.6, 24.4, 0);
      g.money = 300; g.uw.guards.st(gd).know = 'known';
      g.uw.guards.bribe = () => 'b_ok';
      g.uw.talk(gd);
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const pick = async (txt) => { await sleep(80); const b = [...document.querySelectorAll('.dlg .opt')].find((x) => x.textContent.includes(txt)); b && b.click(); };
      await pick('help each other'); await pick('$'); await pick('Slide it across');
      await sleep(30);
      document.body.classList.add('trailer-dlgonly');
    },
  },

  craft: {
    dur: 2.4, pre: 0.5, hud: true,
    cam: [[0, 25.5, 30.5, 2.6], [2.4, 25.5, 30.5, 2.7]],
    setup() {
      const T = window.__T, g = T.g;
      T.setTime(560, 1); T.calm();
      g.inv = g.inv.map(() => null);
      for (const id of ['rope', 'scrap', 'tape', 'wire', 'toothbrush', 'file', 'pliers', 'cigs']) g.give(id);
      g.stats.int = 40;
      g.player.x = 25.5 * 32; g.player.y = 30.6 * 32; g.player.dir = -Math.PI / 2;
      g.ui.inventory(g, true);
    },
  },

  riot_start: {
    dur: 3.0, pre: 2.5,
    cam: [[0, 47.5, 51.5, 2.0], [3.0, 47.5, 51.2, 2.35]],
    setup() {
      const T = window.__T, g = T.g;
      T.setTime(900, 1);
      for (const p of T.inmates()) { let x, y; do { x = 36 + T.rand() * 24; y = 46 + T.rand() * 11; } while (!T.free(x, y)); p.x = x * 32 + 16; p.y = y * 32 + 16; p.path = []; }
      g.riot.start('prison');
    },
  },

  riot_team: {
    dur: 3.0, pre: 34,
    camFn(t) {
      const g = window.__T.g, c = g.riot.cur; const tm = (c && c.team.filter((p) => !p.hidden)) || [];
      const P = window.__rc || (window.__rc = { x: 0, y: 0, n: 0 });
      if (tm.length) { const x = tm.reduce((a, p) => a + p.x, 0) / tm.length / 32, y = tm.reduce((a, p) => a + p.y, 0) / tm.length / 32; if (!P.n) { P.x = x; P.y = y; } P.x += (x - P.x) * 0.06; P.y += (y - P.y) * 0.06; P.n++; }
      return P.n ? [P.x, P.y - 0.4, 2.5 + t * 0.08] : null;
    },
    setup() {
      const T = window.__T, g = T.g;
      T.setTime(900, 1);
      for (const p of T.inmates()) { let x, y; do { x = 36 + T.rand() * 24; y = 46 + T.rand() * 11; } while (!T.free(x, y)); p.x = x * 32 + 16; p.y = y * 32 + 16; p.path = []; }
      g.riot.start('prison');
    },
  },

  riot_fire: {
    dur: 2.6, pre: 9,
    camFn(t) {
      const c = window.__T.g.riot.cur; const f = c && c.fires[0];
      const P = window.__rf || (window.__rf = f ? { x: f.x / 32, y: f.y / 32 } : null);
      return P ? [P.x + 0.4 - t * 0.2, P.y - 0.3, 3.0 + t * 0.12] : null;
    },
    setup() {
      const T = window.__T, g = T.g;
      T.setTime(900, 1);
      for (const p of T.inmates()) { let x, y; do { x = 36 + T.rand() * 24; y = 46 + T.rand() * 11; } while (!T.free(x, y)); p.x = x * 32 + 16; p.y = y * 32 + 16; p.path = []; }
      g.riot.start('prison');
    },
  },

  spank: {
    dur: 4.4, pre: 9.0,
    cam: [[0, 79, 15, 2.5], [4.4, 79, 15, 2.65]],
    setup() {
      const T = window.__T, g = T.g;
      T.setTime(1290, 1); T.calm();
      g.scene.play(T.scenes.wardenSpankScene(g, () => {}));
    },
  },

  // ───────── Act IV: out ─────────
  wall: {
    dur: 4.6, pre: 0.5,
    cam: [[0, 79.2, 61.8, 2.0], [4.6, 81.0, 62.6, 2.45]],
    setup() {
      const T = window.__T, g = T.g;
      T.setTime(60, 1); T.calm();
      T.place(g.player, 77.4, 61.6, 0);
      T.walk(g.player, [[79.8, 62.4], [81.2, 63.0]], 22, 0);
      // slow the tower light right down so it crawls across the frame
      for (const sl of g.searchlights) sl.spd *= 0.6;
    },
  },

  disguise: {
    dur: 4.0, pre: 2.6,
    cam: [[0, 86.4, 34.0, 2.9], [4.0, 87.6, 34.0, 3.2]],
    setup() {
      const T = window.__T, g = T.g;
      T.setTime(1290, 1); g.disguised = true; g.player.ap = { ...g.player.ap, outfit: 'disguised' };
      g.escape('disguise');
    },
  },

  drain: {
    dur: 2.8, pre: 0.4,
    cam: [[0, 25, 12.5, 3.0], [2.8, 25, 12.6, 3.5]],
    setup() {
      const T = window.__T, g = T.g;
      T.setTime(120, 1);
      T.place(g.player, 25, 12.4, Math.PI / 2, false);
      g.escape('drain');
    },
  },

  chase: {
    // the run along the north wall: caught in the tower light, four screws on his heels
    dur: 2.6, pre: 0.4,
    camFn(t) {
      const p = window.__T.g.player, P = window.__cc || (window.__cc = { x: p.x / 32 + 1.2, y: p.y / 32 - 0.6 });
      P.x += (p.x / 32 + 1.2 - P.x) * 0.2; P.y += (p.y / 32 - 0.6 - P.y) * 0.2;
      return [P.x, P.y, 2.75 + t * 0.06];
    },
    setup() {
      const T = window.__T, g = T.g;
      T.setTime(70, 1);
      for (const q of T.guards()) if (Math.hypot(q.x / 32 - 70, q.y / 32 - 9) < 22) q.hidden = true;
      T.place(g.player, 64.6, 9.0, 0);
      T.walk(g.player, [[78.5, 9.0]], 150, 0);
      const gs = T.guards().slice(0, 4);
      const st = [[61.4, 8.7], [60.3, 9.2], [59.2, 8.5], [58.0, 9.1]];
      gs.forEach((q, i) => { T.place(q, st[i][0], st[i][1], 0); q.gstate = 'chase'; q.alert = 1; T.walk(q, [[76 - i * 1.3, st[i][1]]], 146 - i * 3); });
      T.tickers.push(() => { for (const q of gs) { q.flashlight = true; q.act = undefined; } });
      const sl = g.searchlights.reduce((a, b) => (Math.hypot(b.x / 32 - 85, b.y / 32 - 8) < Math.hypot(a.x / 32 - 85, a.y / 32 - 8) ? b : a));
      sl.r = 3.2 * 32; T.spot(sl, g.player, 0.2, 0.6, -0.2);
      T.redPulse(1.5, 0.36);
      let t = 0; T.tickers.push((dt) => { t += dt; g.alarm = 2; if (t > 0.45 && t - dt <= 0.45) T.bark(gs[0], 'Runner! North wall!', 2.2); });
    },
  },

  escape_wall: {
    // up and over: he hits the north wall at a run, goes up the face on the rope and drops out of the light
    dur: 3.4, pre: 0.3,
    cam: [[0, 78.6, 8.0, 2.7], [3.4, 79.3, 7.0, 3.05]],
    setup() {
      const T = window.__T, g = T.g, pl = g.player;
      T.setTime(70, 1);
      for (const q of T.guards()) if (Math.hypot(q.x / 32 - 75, q.y / 32 - 9) < 22) q.hidden = true;
      const BASE = 8.9, CLIMB = [0.9, 2.3], LIFT = 2.1 * 32;
      T.place(pl, 76.4, BASE, 0);
      T.walk(pl, [[79.0, BASE]], 130, -Math.PI / 2);
      const gs = T.guards().slice(0, 3);
      const st = [[70.8, 8.8], [69.6, 9.2], [68.3, 8.6]];
      gs.forEach((q, i) => { T.place(q, st[i][0], st[i][1], 0); q.gstate = 'chase'; q.alert = 1; T.walk(q, [[77.4 - i * 1.3, 8.8 + (i % 2) * 0.35]], 100, -Math.PI / 2 + 0.35); });
      T.tickers.push(() => { for (const q of gs) { q.flashlight = true; q.act = undefined; } });
      const sl = g.searchlights.reduce((a, b) => (Math.hypot(b.x / 32 - 85, b.y / 32 - 8) < Math.hypot(a.x / 32 - 85, a.y / 32 - 8) ? b : a));
      sl.r = 3.0 * 32; T.spot(sl, pl, 0.08, 0, -0.6);
      T.redPulse(1.5, 0.36);
      let t = 0, over = false;
      T.tickers.push((dt) => { t += dt; g.alarm = 2; if (t > 1.7 && t - dt <= 1.7) T.bark(gs[0], 'He\'s over! He\'s over the wall!', 2.0); });
      // the climb: his feet stay on the gravel line for draw order, the body rides up the wall face (anim offset,
      // pre-divided by the per-frame decay updateAnim applies), then he drops out on the far side and runs for the sea
      T.post.push((dt) => {
        if (t < CLIMB[0]) return;
        if (t < CLIMB[1]) {
          const u = (t - CLIMB[0]) / (CLIMB[1] - CLIMB[0]), e = u * u * (3 - 2 * u);
          pl.dir = -Math.PI / 2; pl.act = 'rattle'; pl.moving = true; pl.walk += dt * 5;
          if (pl.anim) pl.anim.oy = -LIFT * e / Math.exp(-dt * 16);
          return;
        }
        if (!over) { over = true; pl.act = undefined; T.place(pl, 79.0, 6.1, -Math.PI / 2); T.walk(pl, [[79.4, 5.2], [81.0, 3.6]], 150, -Math.PI / 4); }
      });
    },
  },

  sea: {
    dur: 5.0, pre: 0.5,
    cam: [[0, 38, 106.5, 1.4], [5.0, 43, 106.0, 1.6]],
    setup() {
      const T = window.__T, g = T.g;
      T.setTime(345, 1); T.calm(); g.escape = () => {};
      for (const p of g.people) if (p.kind !== 'player') p.hidden = true;
      g.player.hidden = true;
    },
  },
};

module.exports = { SHOTS };
