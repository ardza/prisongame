/**
 * Greywater in-world sound: positional one-shots and loops for everything that happens on the island.
 *
 *   world.play(name, x?, y?, opts?)   one-shot at a world position (pixels); no position = "in your head"
 *   world.update(g, dt, cam)          once per frame from the main loop, after the render: listener,
 *                                     state-change hooks (doors, schedule, alarms, riot, hoops, money,
 *                                     health, sleep) and loops (fire, gas, searchlights, showers)
 *   world.emit(kind, x, y, a, who)    animation events from render/fx.ts (steps, swings, hits, KOs,
 *                                     tool strikes) so sound lands on the exact animation frame
 *
 * Position: stereo pan and distance roll-off from the camera centre, cut entirely past each sound's
 * reach. Occlusion: a low-pass and a level drop for every wall (or shut door) between the camera and
 * the source, from the map's opaque tiles. Crowds: a cap on voices at once (lowest priority and oldest
 * go first), a per-sound cap, per-sound and per-source cooldowns. Variation: every play gets its own
 * pitch, level and random seed.
 *
 * Recipes and levels live in ./worldRecipes.ts (calibrated by scripts/world-calibrate.mjs). All voices
 * run through one world filter (`setMuffle`) before the sfx bus: death, knockouts and sleep close it
 * down. The mixer agent can later move that filter onto the master.
 */
import type { Game } from '../game/game';
import type { Person } from '../game/person';
import { TILE, T, MAP_W } from '../world/map';
import { RIM } from '../game/hoops';
import { ctx as audioCtx, sfxBus, listenerPos, setListener } from './audioctx';
import { WORLD_DEFS, renderWorld, startLoop, bufs, type LoopHandle } from './worldRecipes';

export interface PlayOpts {
  /** linear level multiplier (1 = calibrated level) */
  vol?: number;
  /** pitch multiplier before variation */
  rate?: number;
  /** start this many seconds from now */
  delay?: number;
  /** intensity 0..1.5 for recipes that use it (running, hard hits) */
  inten?: number;
  /** per-source cooldown key (a person id, a door id) */
  key?: string | number;
  /** per-source cooldown in seconds (default 0.12) */
  keyGap?: number;
  /** far away and muffled (ferry horn across the water) */
  distant?: boolean;
  /** no pitch / level variation */
  exact?: boolean;
}

interface Voice { name: string; prio: number; start: number; end: number; out: GainNode; chain: AudioNode[] }
interface LoopV { name: string; h: LoopHandle; out: GainNode; lp: BiquadFilterNode; pan: StereoPannerNode; send: GainNode; seen: boolean; dying: boolean }

const MAX_VOICES = 24;
const REF = 90; // px: full level inside this
const OCC_LP = [18000, 1500, 760, 430];
const OCC_G = [1, 0.56, 0.4, 0.3];
const DB = (x: number) => Math.pow(10, x / 20);

/** Footstep surface from the floor tile. */
function surface(t: T): string {
  switch (t) {
    case T.GRASS: case T.DIRT: case T.SAND: case T.CARPET: return 'step.soft';
    case T.DRAIN: case T.DOCK: return 'step.metal';
    case T.WOOD: return 'step.wood';
    default: return 'step.concrete';
  }
}

class World {
  private c: AudioContext | null = null;
  private input: GainNode | null = null;
  private muffle: BiquadFilterNode | null = null;
  private outG: GainNode | null = null;
  private verbIn: GainNode | null = null;
  voices: Voice[] = [];
  private loops = new Map<string, LoopV>();
  private lastName = new Map<string, number>();
  private lastKey = new Map<string, number>();
  /** hook counters for tests: how often each sound was asked for / actually started / culled */
  counts: Record<string, number> = {};
  played: Record<string, number> = {};
  culled = 0; stolen = 0; capped = 0;
  /** last reason each sound was dropped (debug / tests) */
  why: Record<string, string> = {};
  /** CPU: cumulative ms spent in update() / play() and frames counted */
  perf = { updMs: 0, playMs: 0, frames: 0, maxVoices: 0 };

  // game-state tracking
  private g: Game | null = null;
  private first = true;
  private indoor = true;
  private prevPeriod = '';
  private dOpen: number[] = []; private dLocked: boolean[] = [];
  private prevAlarm = false; private alarmAge = 0; private alarmOff = 0; private klaxT = 0; private sirenT = 0;
  private prevRiot = false; private prevPhase = ''; private seen = new WeakSet<object>(); private loots = new Map<number, number>();
  private prevTied = false; private prevGate = false; private shieldT = 0;
  private prevSpank = 0;
  private prevAct = ''; private pageT = 0;
  private prevMoney = 0;
  private prevArc = false; private prevBallH = 0; private prevBallVh = 0; private prevBet = false; private dribT = new Map<number, number>();
  private hbT = 0; private prevDead = false; private prevSleep = false; private prevKO = false;
  private radioT = 6;
  private ppx = 0; private ppy = 0;
  private swings: { p: Person; t: number }[] = [];
  private hurts: Person[] = [];
  private showers: { x: number; y: number }[] = [];
  private stepN = new Map<number, number>();
  private horns: { x: number; y: number }[] = [];
  private muffleTarget = 20000;

  // ───────────────────────── audio graph ─────────────────────────
  private ensure(): AudioContext | null {
    const c = audioCtx(), bus = sfxBus();
    if (!c || !bus) return null;
    if (c !== this.c) {
      this.c = c;
      this.voices = []; this.loops.clear();
      this.input = c.createGain();
      this.muffle = c.createBiquadFilter(); this.muffle.type = 'lowpass'; this.muffle.frequency.value = this.muffleTarget; this.muffle.Q.value = 0.5;
      this.outG = c.createGain(); this.outG.gain.value = 1;
      this.input.connect(this.muffle); this.muffle.connect(this.outG); this.outG.connect(bus);
      const verb = c.createConvolver(); verb.normalize = false; verb.buffer = bufs(c).room;
      this.verbIn = c.createGain(); this.verbIn.gain.value = 1;
      this.verbIn.connect(verb); verb.connect(this.input);
    }
    return c;
  }

  /** World filter (death / KO / sleep). The mixer can later move this onto the master bus. */
  setMuffle(freq: number, secs = 0.6, level = 1) {
    this.muffleTarget = freq;
    const c = this.c; if (!c || !this.muffle || !this.outG) return;
    const now = c.currentTime;
    this.muffle.frequency.cancelScheduledValues(now);
    this.muffle.frequency.setTargetAtTime(freq, now, secs / 3);
    this.outG.gain.cancelScheduledValues(now);
    this.outG.gain.setTargetAtTime(level, now, secs / 3);
  }

  /** Walls between the ears and a point: 0..3 (each run of opaque tiles counts once). */
  occlusion(x: number, y: number): number {
    const g = this.g; if (!g) return 0;
    const x0 = listenerPos.x, y0 = listenerPos.y;
    const d = Math.hypot(x - x0, y - y0);
    const n = Math.ceil(d / 12);
    let walls = 0, inWall = false;
    for (let i = 1; i < n; i++) {
      const tx = Math.floor((x0 + ((x - x0) * i) / n) / TILE), ty = Math.floor((y0 + ((y - y0) * i) / n) / TILE);
      const o = g.map.opaqueAt(tx, ty);
      if (o && !inWall) { walls++; if (walls >= 3) return 3; }
      inWall = o;
    }
    return walls;
  }

  /** Spatial parameters for a source, or null when it is out of reach. */
  private spatial(name: string, x: number | undefined, y: number | undefined, distant = false) {
    const def = WORLD_DEFS[name];
    if (x === undefined || y === undefined) return { gain: distant ? 0.7 : 1, pan: 0, lp: distant ? 1100 : 20000, send: distant ? 0.5 : this.indoor ? 0.12 : 0.05 };
    const dx = x - listenerPos.x, dy = y - listenerPos.y;
    const d = Math.hypot(dx, dy);
    if (d > def.maxDist) return null;
    // big public sounds (alarms, bells, the yard gate) carry: a wider reference and a gentler roll-off
    const wide = def.cat === 'alarm' || def.cat === 'big' || def.cat === 'story';
    const ref = wide ? 480 : def.cat === 'event' ? 120 : REF;
    let gain = d <= ref ? 1 : Math.pow(ref / d, wide ? 0.8 : 1.15);
    if (def.maxDist < 50000) gain *= Math.min(1, (def.maxDist - d) / (def.maxDist * 0.3));
    const occ = d > 40 ? this.occlusion(x, y) : 0;
    gain *= wide ? Math.sqrt(OCC_G[occ]) : OCC_G[occ];
    const pan = Math.max(-1, Math.min(1, dx / 380)) * 0.85;
    const base = this.indoor ? 0.26 : 0.08;
    const send = base * (0.6 + Math.min(1, d / 500)) * (occ ? 1.3 : 1);
    let lp = OCC_LP[occ];
    if (distant) { gain *= 0.7; lp = Math.min(lp, 1100); }
    return { gain, pan, lp, send };
  }

  // ───────────────────────── one-shots ─────────────────────────
  play(name: string, x?: number, y?: number, o: PlayOpts = {}): boolean {
    this.counts[name] = (this.counts[name] || 0) + 1;
    const def = WORLD_DEFS[name];
    if (!def || def.loop) return false;
    const c = this.ensure();
    if (!c || c.state !== 'running' || !this.input || !this.verbIn) { this.why[name] = 'no audio'; return false; }
    const t0 = performance.now();
    const now = c.currentTime, start = now + 0.004 + Math.max(0, o.delay || 0);
    // throttling: per sound, then per source
    if (start - (this.lastName.get(name) ?? -9) < def.gap) { this.capped++; this.why[name] = 'gap'; return false; }
    if (o.key !== undefined) {
      const k = `${name}@${o.key}`;
      if (start - (this.lastKey.get(k) ?? -9) < (o.keyGap ?? 0.12)) { this.capped++; this.why[name] = 'key gap'; return false; }
      this.lastKey.set(k, start);
    }
    const sp = this.spatial(name, x, y, o.distant);
    if (!sp) { this.culled++; this.why[name] = 'out of reach'; return false; }
    let level = sp.gain * (o.vol ?? 1);
    if (level < 0.02) { this.culled++; this.why[name] = 'too quiet'; return false; }
    this.prune(now);
    // voice limits: same sound first, then the whole world by priority / age
    const same = this.voices.filter((v) => v.name === name);
    if (same.length >= def.max) this.steal(same[0], now);
    if (this.voices.length >= MAX_VOICES) {
      let victim: Voice | null = null;
      for (const v of this.voices) if (v.prio <= def.prio && (!victim || v.prio < victim.prio || (v.prio === victim.prio && v.start < victim.start))) victim = v;
      if (!victim) { this.capped++; this.why[name] = 'voice cap'; return false; }
      this.steal(victim, now);
    }
    this.lastName.set(name, start);
    // variation
    const vary = !o.exact && def.cat !== 'story';
    const pitch = (o.rate ?? 1) * (vary ? 1 + (Math.random() - 0.5) * (def.cat === 'step' || def.cat === 'tick' ? 0.1 : 0.06) : 1);
    if (vary) level *= DB((Math.random() - 0.5) * 3);
    // chain: out -> occlusion low-pass -> pan -> world input (+ reverb send)
    const out = c.createGain(); out.gain.value = level;
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = sp.lp; lp.Q.value = 0.5;
    const pan = c.createStereoPanner(); pan.pan.value = sp.pan;
    const send = c.createGain(); send.gain.value = sp.send;
    out.connect(lp); lp.connect(pan); pan.connect(this.input); pan.connect(send); send.connect(this.verbIn);
    const end = renderWorld(c, out, name, start, pitch, o.inten ?? 1);
    this.voices.push({ name, prio: def.prio, start, end, out, chain: [out, lp, pan, send] });
    this.played[name] = (this.played[name] || 0) + 1;
    this.perf.maxVoices = Math.max(this.perf.maxVoices, this.voices.length);
    this.perf.playMs += performance.now() - t0;
    return true;
  }

  private steal(v: Voice, now: number) {
    this.stolen++;
    const g = v.out.gain;
    g.cancelScheduledValues(now); g.setValueAtTime(g.value, now); g.linearRampToValueAtTime(0, now + 0.03);
    v.end = Math.min(v.end, now + 0.04);
    this.voices = this.voices.filter((x) => x !== v);
    setTimeout(() => { for (const n of v.chain) try { n.disconnect(); } catch { /* gone */ } }, 80);
  }

  private prune(now: number) {
    if (!this.voices.length) return;
    const keep: Voice[] = [];
    for (const v of this.voices) {
      if (v.end + 0.05 < now) { for (const n of v.chain) try { n.disconnect(); } catch { /* gone */ } }
      else keep.push(v);
    }
    this.voices = keep;
  }

  // ───────────────────────── loops ─────────────────────────
  /** Keep loop `name` alive at a position this frame (call every frame; unrefreshed loops fade out). */
  loop(key: string, name: string, x: number | undefined, y: number | undefined, vol = 1) {
    const c = this.ensure();
    if (!c || c.state !== 'running' || !this.input || !this.verbIn) return;
    const sp = this.spatial(name, x, y);
    let lv = this.loops.get(key);
    if (!sp) { if (lv) lv.seen = false; return; }
    const now = c.currentTime;
    if (!lv || lv.dying) {
      const out = c.createGain(); out.gain.value = 0;
      const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = sp.lp;
      const pan = c.createStereoPanner(); pan.pan.value = sp.pan;
      const send = c.createGain(); send.gain.value = sp.send;
      out.connect(lp); lp.connect(pan); pan.connect(this.input); pan.connect(send); send.connect(this.verbIn);
      const h = startLoop(c, out, name, now + 0.01);
      if (!h) return;
      lv = { name, h, out, lp, pan, send, seen: true, dying: false };
      this.loops.set(key, lv);
      this.counts[name] = (this.counts[name] || 0) + 1;
      this.played[name] = (this.played[name] || 0) + 1;
    }
    lv.seen = true;
    lv.out.gain.setTargetAtTime(sp.gain * vol, now, 0.12);
    lv.lp.frequency.setTargetAtTime(sp.lp, now, 0.1);
    lv.pan.pan.setTargetAtTime(sp.pan, now, 0.1);
    lv.send.gain.setTargetAtTime(sp.send, now, 0.2);
  }

  private endLoops(all = false) {
    const c = this.c; if (!c) return;
    const now = c.currentTime;
    for (const [k, lv] of this.loops) {
      if (!all && lv.seen) { lv.seen = false; continue; }
      if (lv.dying) continue;
      lv.dying = true;
      lv.out.gain.cancelScheduledValues(now); lv.out.gain.setTargetAtTime(0, now, 0.15);
      lv.h.stop(now + 0.8);
      this.loops.delete(k);
      setTimeout(() => { for (const n of [lv.out, lv.lp, lv.pan, lv.send]) try { n.disconnect(); } catch { /* gone */ } }, 1000);
    }
  }

  /** Silence everything (quit to menu). */
  stopAll() {
    this.endLoops(true);
    const c = this.c; if (c) for (const v of [...this.voices]) this.steal(v, c.currentTime);
    this.g = null;
    this.setMuffle(20000, 0.1, 1);
  }

  /** Using an item from the hotbar (eat, drink, smoke, pills, put the uniform on). */
  useItem(id: string, food: boolean, x: number, y: number) {
    const name = id === 'cigs' ? 'smoke' : id === 'coffee' || id === 'hooch' ? 'drink' : id === 'meds' ? 'pills' : id === 'uniform' ? 'cloth' : id === 'magazine' ? 'page' : food ? 'eat' : '';
    if (name) this.play(name, x, y - 8);
  }

  // ───────────────────────── animation events (render/fx.ts) ─────────────────────────
  emit(kind: string, x: number, y: number, _a: number, who?: Person) {
    const g = this.g; if (!g || g.paused) return;
    const pl = g.player, me = who === pl;
    if (kind === 'step' || kind === 'run') {
      if (!who) return;
      const run = kind === 'run';
      const n = (this.stepN.get(who.id) || 0) + 1; this.stepN.set(who.id, n);
      const boot = who.kind === 'guard' || who.ap.outfit === 'riot' || who.ap.outfit === 'captain';
      const name = boot ? 'step.boot' : surface(g.map.get(Math.floor(x / TILE), Math.floor(y / TILE)));
      const vol = (me ? 1 : boot ? 0.7 : 0.5) * (run ? 1.45 : 1);
      this.play(name, x, y, { vol, inten: run ? 1.4 : 1, key: who.id, keyGap: 0.12 });
      if (boot && (n % 2 === 0) && Math.random() < (run ? 0.8 : 0.4)) this.play('keys', x, y, { vol: run ? 1 : 0.7, key: who.id, keyGap: 0.25, delay: 0.02 });
      return;
    }
    if (kind === 'swing') {
      if (!who) return;
      this.swings.push({ p: who, t: performance.now() });
      if (this.swings.length > 12) this.swings.shift();
      this.play('swing', x, y, { vol: me ? 1 : 0.8, key: who.id });
      return;
    }
    if (kind === 'hurt') { if (who) this.hurts.push(who); return; } // resolved in update(), once every swing of the frame is in
    if (kind === 'ko') { this.play('ko.thud', x, y, { key: who?.id }); return; }
    if (kind.startsWith('act:')) {
      const a = kind.slice(4), vol = me ? 1 : 0.55, key = who?.id;
      switch (a) {
        case 'dig': this.play('dig.chisel', x, y, { vol, key }); break;
        case 'garden': this.play('dig.soft', x, y, { vol, key }); break;
        case 'hammer': case 'craft': this.play(Math.random() < 0.65 ? 'bench.hammer' : 'bench.file', x, y, { vol, key }); break;
        case 'lift': this.play('weights', x, y, { vol, key }); break;
        case 'cut': this.play('cutters.snip', x, y, { vol, key }); break;
        case 'search': this.play('rummage', x, y, { vol, key }); break;
        case 'stir': this.play('stir', x, y, { vol, key }); break;
        case 'fold': this.play('fold', x, y, { vol, key }); break;
        case 'pick': this.play(me && /dial/i.test(pl.act || '') ? 'safe.dial' : 'lockpick', x, y, { vol, key }); break;
        case 'eat': this.play('eat', x, y, { vol, key }); break;
      }
      return;
    }
    if (kind === 'cont:shower') { this.showers.push({ x, y }); return; }
    if (kind === 'chase' && who) {
      this.play('whistle', who.x, who.y - 20, { key: who.id, keyGap: 3 });
      this.play('radio', who.x, who.y - 20, { key: who.id, keyGap: 3, delay: 0.55 });
      return;
    }
    if (kind === 'suspect' && who) {
      if (who.seesPlayer) this.play('noticed');
      else if (Math.random() < 0.3) this.play('radio', who.x, who.y - 20, { key: who.id, keyGap: 4, vol: 0.7 });
    }
  }

  // ───────────────────────── per-frame ─────────────────────────
  update(g: Game, dt: number, cam?: { x: number; y: number }) {
    const t0 = performance.now();
    if (g !== this.g) this.reset(g);
    const pl = g.player;
    setListener(cam ? cam.x : pl.x, cam ? cam.y : pl.y);
    const room = g.map.roomIdAt(listenerPos.x, listenerPos.y);
    this.indoor = !!room?.indoor;
    const c = this.ensure();
    if (c) this.prune(c.currentTime);
    if (g.paused) { this.endLoops(true); this.showers = []; this.hurts = []; this.perf.updMs += performance.now() - t0; return; }

    // death, knockout, sleep: the world filter
    const dead = !!g.flags.dead;
    if (dead && !this.prevDead) { this.play('death'); this.setMuffle(320, 1.8, 0.55); }
    this.prevDead = dead;
    if (!dead) {
      const ko = pl.ko > 0 && !g.ended;
      if (ko !== this.prevKO) this.setMuffle(ko ? 650 : this.prevSleep ? 2200 : 20000, ko ? 0.25 : 1.2, ko ? 0.7 : 1);
      this.prevKO = ko;
      if (pl.sleeping !== this.prevSleep) { if (pl.sleeping) this.play('breath'); if (!ko) this.setMuffle(pl.sleeping ? 2200 : 20000, pl.sleeping ? 2.5 : 0.8, pl.sleeping ? 0.75 : 1); }
      this.prevSleep = pl.sleeping;
    }
    if (g.ended) { this.endLoops(true); this.showers = []; this.hurts = []; this.first = false; this.perf.updMs += performance.now() - t0; return; }

    this.resolveHits();
    this.schedule(g);
    this.doors(g, dt);
    this.alarms(g, dt);
    this.riotTick(g, dt);
    this.hoopsTick(g, dt);
    this.playerTick(g, dt);
    // radio chatter from a guard on screen now and then
    this.radioT -= dt;
    if (this.radioT <= 0) {
      this.radioT = 9 + Math.random() * 13;
      const gs = g.people.filter((p) => p.kind === 'guard' && !p.hidden && Math.hypot(p.x - listenerPos.x, p.y - listenerPos.y) < 380);
      if (gs.length) { const gd = gs[(Math.random() * gs.length) | 0]; this.play('radio', gd.x, gd.y - 20, { vol: 0.8 }); }
    }
    // searchlights hum at night
    if (g.daylight() < 0.4) {
      let best: { x: number; y: number } | null = null, bd = 1e9;
      for (const s of g.searchlights) { const d = Math.hypot(s.x - listenerPos.x, s.y - listenerPos.y); if (d < bd) { bd = d; best = s; } }
      if (best) this.loop('sl', 'loop.searchlight', best.x, best.y);
    }
    // showers: one loop at the nearest running shower
    if (this.showers.length) {
      let best = this.showers[0], bd = 1e9;
      for (const s of this.showers) { const d = Math.hypot(s.x - listenerPos.x, s.y - listenerPos.y); if (d < bd) { bd = d; best = s; } }
      this.loop('shower', 'loop.shower', best.x, best.y, Math.min(1, 0.6 + this.showers.length * 0.08));
      this.showers = [];
    }
    this.endLoops();
    this.first = false;
    this.perf.frames++;
    this.perf.updMs += performance.now() - t0;
  }

  /** Who hit whom: a hurt is matched to the latest swing next to the victim (fist, baton, riot shield). */
  private resolveHits() {
    if (!this.hurts.length) return;
    const now = performance.now();
    for (const who of this.hurts) {
      let att: Person | null = null;
      for (let i = this.swings.length - 1; i >= 0; i--) { const s = this.swings[i]; if (now - s.t < 450 && s.p !== who && Math.hypot(s.p.x - who.x, s.p.y - who.y) < 52) { att = s.p; break; } }
      const hx = who.x, hy = who.y - 12;
      if (who.ap.outfit === 'riot') this.play('block.shield', hx, hy);
      else if (att && (att.ap.outfit === 'riot' || att.kind === 'guard')) this.play('baton', hx, hy);
      else if (att) this.play(Math.random() < 0.4 ? 'hit.face' : 'hit.body', hx, hy, { inten: 1.2 });
      if (who.ap.outfit !== 'riot' && Math.random() < 0.65) this.play('grunt', hx, hy, { rate: 0.85 + ((who.id * 37) % 30) / 100 - (who.ap.build || 0) * 0.04, key: who.id, keyGap: 0.5, delay: 0.03 });
    }
    this.hurts = [];
  }

  private reset(g: Game) {
    this.endLoops(true);
    this.g = g; this.first = true;
    this.prevPeriod = ''; this.dOpen = g.map.doors.map((d) => d.open); this.dLocked = g.map.doors.map((d) => d.locked);
    this.prevAlarm = false; this.alarmAge = 0; this.prevRiot = false; this.prevPhase = ''; this.seen = new WeakSet(); this.loots.clear();
    this.prevTied = false; this.prevGate = false; this.prevSpank = g.riot?.spank.n || 0; this.prevAct = ''; this.prevMoney = g.money;
    this.prevArc = false; this.prevBallH = 0; this.prevBet = false; this.dribT.clear(); this.prevDead = !!g.flags.dead; this.prevSleep = g.player.sleeping; this.prevKO = false;
    this.ppx = g.player.x; this.ppy = g.player.y; this.swings = []; this.hurts = []; this.stepN.clear();
    this.setMuffle(20000, 0.2, 1);
    const ids = new Set(['cellblock', 'hall', 'canteen', 'yard', 'workshop', 'laundry', 'showers']);
    for (const b of Object.values(g.map.blocks)) if (b) ids.add(b.room);
    this.horns = g.map.rooms.filter((r) => ids.has(r.id)).map((r) => ({ x: (r.x + r.w / 2) * TILE, y: (r.y + r.h / 2) * TILE }));
  }

  private nearest<P extends { x: number; y: number }>(pts: P[]): P | null {
    let best: P | null = null, bd = 1e9;
    for (const p of pts) { const d = Math.hypot(p.x - listenerPos.x, p.y - listenerPos.y); if (d < bd) { bd = d; best = p; } }
    return best;
  }

  /** Bells, buzzers, PA chimes, the count whistle and lights out. */
  private schedule(g: Game) {
    const p = g.period, key = `${p.id}${p.from}`;
    if (key === this.prevPeriod) return;
    const was = this.prevPeriod;
    this.prevPeriod = key;
    if (!was || this.first) return;
    if (g.riot?.locked() || g.pop?.cellsLocked()) return; // locked in: the timetable is suspended
    if (g.player.sleeping && p.from !== 360) return;
    if (p.id === 'rollcall' && p.from === 360) { this.play('bell'); this.play('lights.on', undefined, undefined, { delay: 1.7 }); this.play('count.whistle', undefined, undefined, { delay: 3.6 }); }
    else if (p.id === 'rollcall') { this.play('pa.chime'); this.play('count.whistle', undefined, undefined, { delay: 2.1 }); }
    else if (p.id === 'lockdown' && p.from === 1320) { this.play('pa.chime'); this.play('breaker', undefined, undefined, { delay: 2.4 }); }
    else if (p.id !== 'lockdown') { this.play('pa.chime'); if (p.id === 'yard') this.play('buzzer', undefined, undefined, { delay: 2.0 }); }
  }

  /** Door motion, locks changing (with the lockdown ripple) and bumping into locked doors and fences. */
  private doors(g: Game, _dt: number) {
    const ds = g.map.doors;
    if (this.dOpen.length !== ds.length) { this.dOpen = ds.map((d) => d.open); this.dLocked = ds.map((d) => d.locked); }
    const locking: number[] = [], unlocking: number[] = [];
    for (let i = 0; i < ds.length; i++) {
      const d = ds[i], o = d.open, po = this.dOpen[i];
      const x = d.x * TILE + 16, y = d.y * TILE + 16;
      if (!this.first) {
        const cell = d.lock === 'cell', gate = d.lock === 'gate' || d.lock === 'yard' || d.barred;
        const quiet = d.lock === 'none' ? 0.45 : cell && !d.locked ? 0.5 : 1;
        if (po < 0.12 && o >= 0.12) this.play(cell ? 'cell.slide' : gate ? 'gate.open' : 'door.open', x, y, { key: `d${d.id}`, keyGap: 0.8, vol: quiet });
        else if (po > 0.3 && o <= 0.3) this.play(cell ? 'cell.clang' : gate ? 'gate.close' : 'door.close', x, y, { key: `d${d.id}`, keyGap: 0.8, vol: quiet });
        if (d.locked !== this.dLocked[i]) (d.locked ? locking : unlocking).push(i);
      }
      this.dOpen[i] = o; this.dLocked[i] = d.locked;
    }
    const ripple = (idx: number[], name: string, other: string) => {
      const cells = idx.filter((i) => ds[i].lock === 'cell');
      const rest = idx.filter((i) => ds[i].lock !== 'cell');
      const pts = cells.map((i) => ({ i, d: Math.hypot(ds[i].x * TILE + 16 - listenerPos.x, ds[i].y * TILE + 16 - listenerPos.y) })).sort((a, b) => a.d - b.d).slice(0, 12);
      pts.forEach((p, k) => this.play(name, ds[p.i].x * TILE + 16, ds[p.i].y * TILE + 16, { delay: 0.25 + k * 0.11 + Math.random() * 0.04, vol: 1 - k * 0.04 }));
      for (const i of rest.slice(0, 4)) this.play(other, ds[i].x * TILE + 16, ds[i].y * TILE + 16, { delay: 0.1 + Math.random() * 0.2 });
    };
    if (locking.length) ripple(locking, 'cell.slam', 'gate.close');
    if (unlocking.length) ripple(unlocking, 'cell.unlock', 'gate.buzz');
  }

  private alarms(g: Game, dt: number) {
    const sc = g.scene.active ? g.scene.id : '';
    const riot = !!g.riot?.active();
    const on = (g.alarm > 0 || riot || sc === 'getaway_wall') && !g.inMenu;
    if (on) {
      this.alarmOff = 0;
      if (!this.prevAlarm) { this.klaxT = 0; this.sirenT = 0.6; }
      this.alarmAge += dt;
      const vol = this.alarmAge < 8 ? 1 : Math.max(0.45, 1 - (this.alarmAge - 8) / 30);
      this.klaxT -= dt;
      if (this.klaxT <= 0) { this.klaxT = 1.05; const h = this.nearest(this.horns); this.play('klaxon', h?.x, h?.y, { vol, exact: true }); }
      if (riot || sc === 'getaway_wall') {
        this.sirenT -= dt;
        if (this.sirenT <= 0) { this.sirenT = 2.6; const s = this.nearest(g.searchlights); this.play('siren', s?.x, s?.y, { vol: vol * 0.9, exact: true }); }
      }
    } else { this.alarmOff += dt; if (this.alarmOff > 2) this.alarmAge = 0; }
    this.prevAlarm = on;
  }

  private riotTick(g: Game, dt: number) {
    const rs = g.riot; if (!rs) return;
    if (rs.spank.n > this.prevSpank) this.play('spank');
    this.prevSpank = rs.spank.n;
    const c = rs.cur;
    if (!c) { this.prevRiot = false; return; }
    if (!this.prevRiot) { this.play('crowd.surge'); this.prevPhase = c.phase; this.prevTied = !!c.tied; this.prevGate = c.gateOpen; }
    this.prevRiot = true;
    if (c.phase !== this.prevPhase) { if (c.phase === 'response') { this.play('crowd.surge', undefined, undefined, { vol: 0.7 }); if (c.center) this.play('shield.wall', c.center.x, c.center.y); } this.prevPhase = c.phase; }
    if (c.phase === 'response' && c.center && c.team.some((m) => m.moving)) {
      this.shieldT -= dt;
      if (this.shieldT <= 0) { this.shieldT = 0.85; this.play('shield.wall', c.center.x, c.center.y, { vol: 0.7 }); }
    }
    if (c.gateOpen && !this.prevGate) { const d = g.map.doors.find((x) => x.tag === 'yardgate'); if (d) this.play('gate.tear', d.x * TILE + 16, d.y * TILE + 16); }
    this.prevGate = c.gateOpen;
    if (c.tied && !this.prevTied) { this.play('zip', g.player.x, g.player.y); this.play('ko.thud', g.player.x, g.player.y, { vol: 0.6 }); }
    this.prevTied = !!c.tied;
    for (const f of c.fires) if (!this.seen.has(f)) { this.seen.add(f); this.play('fire.whoosh', f.x, f.y); }
    for (const cn of c.cans) if (!this.seen.has(cn)) { this.seen.add(cn); this.play('gas.throw', cn.sx, cn.sy); }
    for (const gs of c.gas) if (!this.seen.has(gs)) { this.seen.add(gs); this.play('gas.pop', gs.x, gs.y); }
    for (const r of c.rioters.values()) {
      const n = this.loots.get(r.p.id) || 0;
      if (r.loots > n) this.play('smash', r.p.x, r.p.y);
      this.loots.set(r.p.id, r.loots);
    }
    // the two nearest fires and the nearest cloud of gas keep a loop going
    const fires = c.fires.map((f) => ({ x: f.x, y: f.y, d: Math.hypot(f.x - listenerPos.x, f.y - listenerPos.y) })).sort((a, b) => a.d - b.d);
    fires.slice(0, 2).forEach((f, i) => this.loop(`fire${i}`, 'loop.fire', f.x, f.y));
    const gas = this.nearest(c.gas);
    if (gas) this.loop('gas', 'loop.gas', gas.x, gas.y, Math.min(1, rs.gasR(gas) / 60));
  }

  private hoopsTick(g: Game, dt: number) {
    const h = g.hoops; if (!h) return;
    const b = h.ball, arc = !!b.arc;
    if (h.active) {
      if (arc && !this.prevArc) this.play('ball.release', b.x, b.y);
      if (!arc && this.prevArc && b.outcome) {
        const rx = RIM.x, ry = RIM.y - RIM.h;
        switch (b.outcome) {
          case 'swish': this.play('swish', rx, ry); break;
          case 'make': this.play('backboard', rx, ry, { vol: 0.5 }); this.play('swish', rx, ry, { vol: 0.7, delay: 0.08 }); break;
          case 'rimin': this.play('rim', rx, ry, { vol: 0.65 }); this.play('swish', rx, ry, { vol: 0.6, delay: 0.3 }); break;
          case 'rimout': this.play('rim', rx, ry); break;
          case 'brick': this.play('rim', rx, ry); this.play('backboard', rx, ry, { vol: 0.7 }); break;
        }
      }
      if (!arc && b.on && this.prevBallH > 0 && b.h <= 0 && Math.abs(this.prevBallVh) > 40) this.play('ball.dribble', b.x, b.y, { vol: Math.min(1.2, Math.abs(this.prevBallVh) / 160), key: 'ball', keyGap: 0.08 });
      for (const hp of h.players) {
        const p = hp.p;
        if (p.act === 'dribble' && (p as any).hb) {
          const t = (this.dribT.get(p.id) ?? 0) - dt;
          if (t <= 0) { this.play('ball.dribble', p.x + 6, p.y, { vol: hp.me ? 1 : 0.7, key: p.id, keyGap: 0.3 }); this.dribT.set(p.id, 0.44); } else this.dribT.set(p.id, t);
        } else this.dribT.delete(p.id);
      }
      if (h.bet && !this.prevBet) this.play('cash', undefined, undefined, { vol: 0.8 });
    }
    this.prevBet = !!(h.active && h.bet);
    this.prevArc = arc; this.prevBallH = b.h; this.prevBallVh = b.vh;
  }

  /** The player's own state: actions starting, money changing hands, bumping into things, heartbeat. */
  private playerTick(g: Game, dt: number) {
    const pl = g.player;
    // timed actions that have no animation strike of their own
    const act = g.busyT > 0 ? pl.act || '' : '';
    if (act && act !== this.prevAct) {
      const l = act.toLowerCase(), x = pl.x, y = pl.y;
      if (l.startsWith('keister') || l.startsWith('retriev')) this.play('keister', x, y);
      else if (l === '...') this.play('flush', x, y - 10);
      else if (l.includes('pills')) this.play('pills', x, y);
      else if (l.includes('phone')) this.play('phone', x, y);
      else if (l.includes('hook')) this.play('grapple', x, y);
      else if (l.startsWith('search') || l.startsWith('rummag') || l.startsWith('lifting a tool')) {
        const fx = Math.floor((x + Math.cos(pl.dir) * 18) / TILE), fy = Math.floor((y - 8 + Math.sin(pl.dir) * 18 + 8) / TILE);
        const o = g.map.objGrid[fy * MAP_W + fx] || g.map.objGrid[Math.floor(y / TILE) * MAP_W + Math.floor(x / TILE)];
        if (o && (o.kind === 'locker' || o.kind === 'cabinet')) this.play('locker', x, y);
        else if (o && o.kind === 'desk') this.play('desk', x, y);
      }
      if (l.startsWith('reading') || l.includes('archive')) this.pageT = 0.4;
    }
    this.prevAct = act;
    if (act && (act.startsWith('Reading') || act.includes('archive'))) { this.pageT -= dt; if (this.pageT <= 0) { this.pageT = 1.3 + Math.random() * 0.8; this.play('page', pl.x, pl.y); } }
    // money changes hands (pay, bribes, bets, purchases)
    if (Math.abs(g.money - this.prevMoney) >= 1 && !this.first) this.play('cash', undefined, undefined, { vol: 0.8 }); // your own money: in your hands, not in the room
    this.prevMoney = g.money;
    // pushing against a locked door or a fence
    const moved = Math.hypot(pl.x - this.ppx, pl.y - this.ppy);
    this.ppx = pl.x; this.ppy = pl.y;
    if (pl.moving && moved < 0.25 && !g.scene.active) {
      const tx = Math.floor((pl.x + Math.cos(pl.dir) * 14) / TILE), ty = Math.floor((pl.y + Math.sin(pl.dir) * 10) / TILE);
      const d = g.map.doorAt(tx, ty);
      if (d && d.open < 0.2 && !g.canPass(pl, d)) this.play('door.rattle', tx * TILE + 16, ty * TILE + 16, { key: 'bump', keyGap: 1.1 });
      else if (g.map.get(tx, ty) === T.FENCE) this.play('fence.rattle', tx * TILE + 16, ty * TILE + 16, { key: 'bump', keyGap: 1.1 });
    }
    // low health: a heartbeat that quickens as you fade
    if (pl.hp < 32 && pl.ko <= 0 && !pl.sleeping && !g.scene.active) {
      this.hbT -= dt;
      if (this.hbT <= 0) { this.hbT = 0.62 + Math.max(0, pl.hp) / 50; this.play('heartbeat', undefined, undefined, { vol: 0.45 + 0.55 * (32 - Math.max(0, pl.hp)) / 32, exact: true }); }
    } else this.hbT = 0;
  }
}

export const world = new World();
