/**
 * Game glue for the music (engine and instruments: ./musicRecipes.ts).
 *
 *   music.prepare()        start rendering the sample bank (no gesture needed; do it at boot)
 *   music.menu()           main-menu theme (starts once audio is unlocked; fades in)
 *   music.enterGame()      fade the theme out as a sentence starts
 *   music.update(g, paused) every frame in game: pause variant and the tension stem
 *   music.chapter(n)       soft motif for a new chapter
 *   music.gameOver()       short sting
 *   music.ending(id)       ending music (released or escaped)
 */
import { mixer } from './mixer';
import { MusicEngine, renderMusicBank, extendForEnding, type MusicBank } from './musicRecipes';
import type { Game } from '../game/game';

class Music {
  eng: MusicEngine | null = null;
  bank: MusicBank | null = null;
  private bankP: Promise<MusicBank> | null = null;
  private want: 'off' | 'menu' | 'game' = 'off';
  private timer = 0;
  private holdUntil = 0;
  private paused = false;
  private tension = 0;
  private pulseUntil = 0;
  private lastScan = 0;
  private rawTension = 0;
  private rawPulse = false;
  /** main-thread cost of the scheduler: total ms and calls */
  stats = { tickMs: 0, ticks: 0, maxTickMs: 0 };

  prepare(): Promise<MusicBank> {
    if (!this.bankP) {
      // while a sentence is starting, the game's ambience renders first
      const pace = () => new Promise<void>((res) => { const w = () => (performance.now() < this.holdUntil ? setTimeout(w, 250) : res()); w(); });
      this.bankP = renderMusicBank((b) => { this.bank = b; this.eng?.setBank(b); }, undefined, { pace });
      this.bankP.catch((e) => console.warn('music bank failed', e));
    }
    return this.bankP;
  }

  private now() { return mixer.ctx()?.currentTime ?? 0; }

  private ensure(): MusicEngine | null {
    if (this.eng) return this.eng;
    const ctx = mixer.ctx(), bus = mixer.bus('music');
    if (!ctx || !bus) return null;
    this.prepare();
    this.eng = new MusicEngine(ctx, bus);
    if (this.bank) this.eng.setBank(this.bank);
    this.timer = window.setInterval(() => this.tick(), 120);
    return this.eng;
  }

  private tick() {
    const e = this.eng, ctx = mixer.ctx();
    if (!e || !ctx || ctx.state !== 'running') return;
    const t0 = performance.now();
    e.tick(ctx.currentTime);
    const dt = performance.now() - t0;
    this.stats.tickMs += dt; this.stats.ticks++; this.stats.maxTickMs = Math.max(this.stats.maxTickMs, dt);
  }

  /** Main-menu theme. Safe to call repeatedly; waits for the first gesture in a plain browser. */
  menu() {
    this.want = 'menu';
    this.paused = false;
    mixer.onReady(() => {
      if (this.want !== 'menu') return;
      const e = this.ensure(); if (!e) return;
      e.stopCues(this.now(), 2);
      e.setTension(0, false, this.now());
      e.setMode('menu', this.now(), 4);
    });
  }

  /** A sentence starts: the theme fades out over a few seconds and the game's ambience takes over. */
  enterGame() {
    this.want = 'game';
    this.paused = false;
    this.holdUntil = performance.now() + 15000;
    this.tension = 0;
    this.eng?.setMode('off', this.now(), 5);
    // the ending's extra chords render later, once the game's ambience has been prepared
    if (!this.endingP) this.endingP = new Promise<void>((res) => setTimeout(() => { this.prepare().then((b) => extendForEnding(b, b.pads.Dm!.sampleRate)).then(() => res(), () => res()); }, 30000));
  }
  private endingP: Promise<void> | null = null;

  /** Back to the main menu from a game. */
  leaveGame() { this.eng?.stopAll(this.now(), 1); }

  /** Every frame while a game runs. */
  update(g: Game, dt: number, paused: boolean) {
    const e = this.eng;
    if (!e || this.want !== 'game') return;
    const now = this.now();
    if (paused !== this.paused) {
      this.paused = paused;
      // a thinned theme under the pause menu
      e.setMode(paused ? 'thin' : 'off', now, paused ? 2.5 : 1.2);
    }
    if (g.ended) return;
    // scan the game a few times a second
    this.lastScan += dt;
    if (this.lastScan >= 0.25) {
      this.lastScan = 0;
      let t = 0, pulse = false;
      if (g.riot?.active()) { t = 0.85; pulse = true; }
      if (g.alarm > 0) { t = 1; pulse = true; }
      for (const p of g.people) {
        if (p.kind !== 'guard' || p.hidden) continue;
        if (p.gstate === 'chase') { t = Math.max(t, 0.95); pulse = true; }
        else if (p.alert > 0.05) t = Math.max(t, p.alert * 0.85);
      }
      if (g.riot?.locked()) t = Math.max(t, 0.3);
      if (g.player.sleeping) t *= 0.4;
      this.rawTension = t; this.rawPulse = pulse;
      if (pulse) this.pulseUntil = now + 6;
    }
    // fast attack, slow release
    const target = this.rawTension;
    const k = target > this.tension ? 1 - Math.exp(-dt / 0.5) : 1 - Math.exp(-dt / 5);
    this.tension += (target - this.tension) * k;
    if (this.lastScan === 0) e.setTension(paused ? this.tension * 0.5 : this.tension, now < this.pulseUntil && !paused, now);
  }

  chapter(n: number) {
    const e = this.eng;
    if (!e || this.tension > 0.4) return;
    e.chapterMotif(this.now(), n);
  }

  gameOver() { this.eng?.gameOver(this.now()); }

  ending(id: string) {
    const e = this.eng;
    if (!e) return;
    e.setTension(0, false, this.now());
    void e.ending(() => this.now(), ['timeserved', 'daylight'].includes(id) ? 'released' : 'escaped');
  }
}

export const music = new Music();
