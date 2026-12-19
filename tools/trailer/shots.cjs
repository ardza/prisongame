// Trailer shot definitions (real in-engine footage, staged through window.__T from session.cjs).
// Setup / frame / camFn functions are serialised and run in the page, so they must be self-contained.
// cam: keyframes [t (s), x (tiles), y (tiles), zoom], smoothstep-eased. camFn(t) may return [x, y, zoom] instead.
// pre: seconds simulated (no rendering) after setup, before frame 0. hud: show the game HUD (gameplay shots).
// Captured at 1920x804 (2.39:1); the edit adds the letterbox.

const SHOTS = {
  // ───────── Act I: the night ferry ─────────
  ferry_bg: {
    dur: 5.4, ferry: true,
    frame(t, dur) { const c = document.getElementById('bg'); c.style.transformOrigin = '22% 78%'; c.style.transform = `scale(${1.0 + 0.07 * (t / dur)})`; },
  },

  dock: {
    dur: 8.4, pre: 0.6,
    cam: [[0, 80.5, 104.2, 1.7], [2.2, 80.2, 103.2, 1.9], [8.4, 81.6, 100.9, 3.3]],
    setup() {
      const T = window.__T, g = T.g;
      T.setTime(1415); T.calm(); g.escape = () => {};
      for (const p of g.people) if (p.kind !== 'player') p.hidden = true;
      const pl = T.place(g.player, 76.2, 103.3, 0);
      const j = T.place(g.npc('jonah'), 75.0, 103.8, 0);
      const r = T.place(g.npc('rourke'), 79.6, 102.4, Math.PI); r.flashlight = true;
      const cw = T.place(g.npc('calloway'), 82.6, 100.8, Math.PI);
      const gs = g.people.filter((p) => p.kind === 'guard' && !p.key).slice(0, 2);
      T.place(gs[0], 78.2, 101.3, Math.PI / 2); gs[0].flashlight = true;
      T.place(gs[1], 83.4, 101.9, Math.PI); gs[1].flashlight = true;
      T.walk(pl, [[78.0, 102.7], [80.6, 101.2]], 22, 0);
      T.walk(j, [[77.0, 103.2], [79.5, 101.7]], 20, 0);
      T.walk(r, [[80.8, 102.6]], 18, Math.PI);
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
    dur: 3.8, pre: 0.3,
    cam: [[0, 47.6, 50.6, 2.4], [3.8, 47.6, 50.4, 2.95]],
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
    dur: 2.8, pre: 2.5,
    cam: [[0, 73.0, 51.0, 2.9], [2.8, 73.6, 51.0, 3.2]],
    setup() {
      const T = window.__T, g = T.g;
      T.setTime(880, 1); T.calm();
      const pool = T.inmates().slice(0, 3); const gf = g.npc('gaff');
      const picks = [pool[0], gf, pool[1]];
      for (const p of picks) { p.x = 72 * 32; p.y = 51 * 32; }
      g.player.x = 70.5 * 32; g.player.y = 49 * 32;
      g.hoops.start('pickup', { kind: 'cash', amt: 20, mult: 1, offered: false, pre: [0, 0], post: [0, 0], book: 'Gaff' }, picks);
      const opp = g.hoops.players.find((h) => h.p === gf); if (opp) g.hoops.give(opp);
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
    dur: 2.8, pre: 0.6,
    cam: [[0, 60, 63.2, 2.2], [2.8, 54.5, 63.2, 2.45]],
    setup() {
      const T = window.__T, g = T.g;
      T.setTime(70, 1);
      T.place(g.player, 60, 63.4, Math.PI);
      T.walk(g.player, [[50, 63.4]], 110, Math.PI);
      const gs = T.guards().slice(0, 3);
      gs.forEach((q, i) => { T.place(q, 64.5 + i * 1.3, 62.8 + i * 0.6, Math.PI); q.flashlight = true; T.walk(q, [[52 + i, 63.0 + i * 0.4]], 100); });
      let t = 0; T.tickers.push((dt) => { t += dt; g.alarm = 2; if (t > 0.3 && t - dt <= 0.3) T.bark(gs[0], 'Runner! Wall side!', 2.4); });
    },
  },

  escape_wall: {
    dur: 3.2, pre: 0.6,
    cam: [[0, 50, 64, 2.2], [3.2, 50, 64, 2.8]],
    setup() {
      const T = window.__T, g = T.g;
      T.setTime(60, 1); g.flags.grappled = true; g.player.x = 50 * 32 + 16; g.player.y = 64 * 32 + 26;
      g.escape('wall');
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
