/**
 * Game glue for the ambience (beds and engine: ./musicRecipes.ts).
 *
 *   ambience.start()       a sentence starts: fade the beds in
 *   ambience.stop()        back to the menu
 *   ambience.update(g)     every frame: listener position, area, time of day, weather, riots
 */
import { mixer } from './mixer';
import { AmbienceEngine, weatherAt, type AmbArea, type AmbState, type AmbPeriod } from './musicRecipes';
import type { Game } from '../game/game';

/** Which ambience area a room belongs to. */
export function areaOf(roomId: string | null | undefined, indoor: boolean | undefined): AmbArea {
  const id = roomId ?? '';
  if (!id || indoor === false) return 'outside';
  if (id.startsWith('cell')) return 'block';
  if (id === 'canteen' || id === 'kitchen') return 'canteen';
  if (id === 'showers') return 'showers';
  if (id === 'laundry') return 'laundry';
  if (id === 'workshop' || id === 'shed') return 'workshop';
  if (id === 'library' || id === 'solitary' || id === 'warden' || id === 'storage') return 'quiet';
  return 'interior';
}

class Ambience {
  eng: AmbienceEngine | null = null;
  private running = false;
  private acc = 1;
  stats = { tickMs: 0, ticks: 0, maxTickMs: 0 };

  private ensure(): AmbienceEngine | null {
    if (this.eng) return this.eng;
    const ctx = mixer.ctx(), bus = mixer.bus('ambience');
    if (!ctx || !bus) return null;
    this.eng = new AmbienceEngine(ctx, bus);
    return this.eng;
  }

  /** Pre-render the commonest beds (call from the menu once audio is unlocked). */
  prewarm() {
    mixer.onReady(() => {
      const e = this.ensure(); if (!e) return;
      const base: AmbState = { area: 'block', minute: 400, period: 'rollcall', daylight: 1, lightsOn: true, rain: 0, fog: false, riot: false, lockdown: false };
      void e.prepare([base, { ...base, area: 'outside', period: 'yard' }]);
    });
  }

  start() {
    this.running = true;
    this.acc = 1;
    mixer.onReady(() => {
      const e = this.ensure();
      if (e && this.running) e.start(mixer.ctx()!.currentTime, 4);
    });
  }

  stop() {
    this.running = false;
    const ctx = mixer.ctx();
    if (this.eng && ctx) this.eng.stop(ctx.currentTime, 1.5);
  }

  stateOf(g: Game): AmbState {
    const room = g.roomOf(g.player);
    const minute = ((g.time % 1440) + 1440) % 1440;
    const w = weatherAt(g.seed || 1, g.day, minute);
    return {
      area: areaOf(room?.id, room?.indoor),
      minute,
      period: g.period.id as AmbPeriod,
      daylight: g.daylight(),
      lightsOn: g.roomLightsOn(room),
      rain: w.rain,
      fog: w.fog,
      riot: !!g.riot?.active(),
      lockdown: !!g.riot?.locked(),
    };
  }

  update(g: Game, dt: number) {
    mixer.listener(g.player.x, g.player.y);
    const e = this.eng, ctx = mixer.ctx();
    if (!e || !ctx || !this.running || ctx.state !== 'running') return;
    this.acc += dt;
    if (this.acc < 0.1) return;
    this.acc = 0;
    const t0 = performance.now();
    e.setState(this.stateOf(g), ctx.currentTime);
    e.tick(ctx.currentTime);
    const ms = performance.now() - t0;
    this.stats.tickMs += ms; this.stats.ticks++; this.stats.maxTickMs = Math.max(this.stats.maxTickMs, ms);
  }
}

export const ambience = new Ambience();
