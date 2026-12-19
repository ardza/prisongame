/**
 * Greywater UI sound effects (engine side).
 *
 * All sounds are synthesised at runtime from the recipes in ./sfxRecipes.ts,
 * the same recipes the sound board (soundlab/index.html) plays, so what the
 * owner hears in the lab is exactly what the game plays.
 *
 * NOT WIRED INTO THE GAME YET. The owner first picks one option per event in
 * the sound lab and exports the picks JSON, e.g.
 *     {"hover":"B","click":"A","back":"A",...}
 * which is then passed to `sfx.setPicks(...)` (or pasted into DEFAULT_PICKS).
 *
 * Planned settings hook-up (not done yet, no gameplay files touched):
 *     settings.sfxVolume   default 0.8   ->  sfx.setVolume(settings.sfxVolume)
 *
 * Usage once wired:
 *     import { sfx } from './core/sfx';
 *     sfx.play('click');          // uses the picked variant for 'click'
 *     sfx.play('hover', 'C');     // force a specific variant
 *
 * Ardza Studios intro (also not wired yet): the intro scene calls
 *     introCue('launch' | 'trail' | 'reveal' | 'alien' | 'end', variant?)
 * at the moments its visuals hit (see INTRO_TIMELINE for the reference
 * timing). The stinger option is picked in the sound lab's intro section.
 *
 * Browsers only allow audio after a user gesture. `sfx.unlock()` is attached
 * to the first pointerdown / keydown / gamepad-driven key event automatically
 * by `sfx.installUnlock()`; calls to `play()` before that are ignored silently.
 */
import {
  EVENTS, FAMILIES, RECIPES, VARIANTS, renderRecipe,
  INTRO_CUES, INTRO_STINGERS, INTRO_TIMELINE, INTRO_LENGTH, renderIntroCue,
  type SfxEvent, type SfxVariant, type IntroCue,
} from './sfxRecipes';

export { EVENTS, FAMILIES, RECIPES, VARIANTS, INTRO_CUES, INTRO_STINGERS, INTRO_TIMELINE, INTRO_LENGTH };
export type { SfxEvent, SfxVariant, IntroCue };

export type SfxPicks = Partial<Record<SfxEvent, SfxVariant>>;

/** Default sfx volume for the settings menu (settings.sfxVolume). */
export const DEFAULT_SFX_VOLUME = 0.8;

/** Placeholder picks until the owner chooses in the sound lab. */
export const DEFAULT_PICKS: Record<SfxEvent, SfxVariant> = {
  hover: 'A', click: 'B', back: 'A', tab: 'B', open: 'A', close: 'A',
  error: 'A', info: 'A', good: 'A', bad: 'A', pickup: 'A', craft: 'A',
  type: 'B', save: 'A', slider: 'A', pauseIn: 'A', pauseOut: 'A',
};

/** Minimum gap between two plays of the same event, so a held key or a fast cursor doesn't machine-gun. */
const MIN_GAP: Partial<Record<SfxEvent, number>> = { hover: 0.035, type: 0.025, slider: 0.03 };

class Sfx {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private volume = DEFAULT_SFX_VOLUME;
  private muted = false;
  private picks: Record<SfxEvent, SfxVariant> = { ...DEFAULT_PICKS };
  private last = new Map<SfxEvent, number>();

  /** Create / resume the AudioContext. Must run inside a user gesture the first time. */
  unlock(): void {
    if (!this.ctx) {
      const AC: typeof AudioContext | undefined =
        (globalThis as any).AudioContext ?? (globalThis as any).webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC({ latencyHint: 'interactive' });
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : this.volume;
      this.master.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
  }

  /** Attach one-shot listeners that unlock audio on the first user interaction. */
  installUnlock(target: EventTarget = window): void {
    const go = () => {
      this.unlock();
      target.removeEventListener('pointerdown', go);
      target.removeEventListener('keydown', go);
    };
    target.addEventListener('pointerdown', go);
    target.addEventListener('keydown', go);
  }

  /** Play a UI sound. `variant` overrides the picked family for this one call. */
  play(event: SfxEvent, variant?: SfxVariant): void {
    const ctx = this.ctx;
    if (!ctx || !this.master || this.muted || this.volume <= 0) return;
    if (ctx.state !== 'running') { void ctx.resume(); return; }
    const now = ctx.currentTime;
    const gap = MIN_GAP[event] ?? 0.012;
    if (now - (this.last.get(event) ?? -1) < gap) return;
    this.last.set(event, now);
    renderRecipe(ctx, this.master, event, variant ?? this.picks[event], now + 0.005);
  }

  /** Stinger option for the studio intro (picked in the sound lab). */
  introVariant: SfxVariant = 'D';

  /** Play one cue of the Ardza Studios launch intro. */
  introCue(name: IntroCue, variant?: SfxVariant): void {
    const ctx = this.ctx;
    if (!ctx || !this.master || this.muted || this.volume <= 0) return;
    if (ctx.state !== 'running') { void ctx.resume(); return; }
    renderIntroCue(ctx, this.master, name, variant ?? this.introVariant, ctx.currentTime + 0.005);
  }

  /** 0..1, mapped with a gentle curve so the slider feels even. */
  setVolume(v: number): void {
    this.volume = Math.max(0, Math.min(1, v));
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(this.muted ? 0 : this.volume * this.volume, this.ctx.currentTime, 0.015);
    }
  }
  getVolume(): number { return this.volume; }

  setMuted(m: boolean): void { this.muted = m; this.setVolume(this.volume); }

  /** Apply picks exported from the sound lab (unknown keys / values are ignored). */
  setPicks(p: SfxPicks | string): void {
    const obj: Record<string, unknown> = typeof p === 'string' ? JSON.parse(p) : p;
    for (const { key } of EVENTS) {
      const v = obj[key];
      if (typeof v === 'string' && (VARIANTS as string[]).includes(v)) this.picks[key] = v as SfxVariant;
    }
    const iv = obj.intro;
    if (typeof iv === 'string' && (VARIANTS as string[]).includes(iv)) this.introVariant = iv as SfxVariant;
  }
  getPicks(): Record<SfxEvent, SfxVariant> { return { ...this.picks }; }
}

export const sfx = new Sfx();

/** Play one cue of the Ardza Studios launch intro (see sfx.introCue). */
export function introCue(name: IntroCue, variant?: SfxVariant): void {
  sfx.introCue(name, variant);
}
