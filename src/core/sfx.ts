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
 * Ardza Studios intro: src/ui/intro.ts forwards its onCue() cues
 *     'ignite' | 'launch' | 'zip' | 'reveal' | 'clear' | 'end'
 * to sfx.introCue(). The intro has its own bus so a skip can fade it out in
 * about 120 ms (sfx.stopIntro()). The stinger option is picked in the sound
 * lab's intro section ("intro" in the exported picks); default D.
 *
 * The AudioContext belongs to the shared mixer (src/audio/mixer.ts); UI
 * sounds play into its "sfx" bus, whose gain is the Sound effects slider
 * (sfx.setVolume forwards to mixer.setVolume('sfx', v)).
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
import { mixer } from '../audio/mixer';

export { EVENTS, FAMILIES, RECIPES, VARIANTS, INTRO_CUES, INTRO_STINGERS, INTRO_TIMELINE, INTRO_LENGTH };
export type { SfxEvent, SfxVariant, IntroCue };

export type SfxPicks = Partial<Record<SfxEvent, SfxVariant>>;

/** Default sfx volume for the settings menu (settings.sfxVolume). */
export const DEFAULT_SFX_VOLUME = 0.8;

/** The owner's picks from the sound lab (2026-12-19). */
export const DEFAULT_PICKS: Record<SfxEvent, SfxVariant> = {
  hover: 'B', click: 'A', back: 'A', tab: 'B', open: 'C', close: 'A',
  error: 'D', info: 'D', good: 'A', bad: 'C', pickup: 'B', craft: 'C',
  type: 'A', save: 'B', slider: 'C', pauseIn: 'A', pauseOut: 'A',
};

/** Minimum gap between two plays of the same event, so a held key or a fast cursor doesn't machine-gun. */
const MIN_GAP: Partial<Record<SfxEvent, number>> = { hover: 0.035, type: 0.025, slider: 0.03 };

class Sfx {
  private ctx: AudioContext | null = null;
  /** Unity-gain node into the mixer's sfx bus; used for mute. */
  private master: GainNode | null = null;
  private volume = DEFAULT_SFX_VOLUME;
  private muted = false;
  private picks: Record<SfxEvent, SfxVariant> = { ...DEFAULT_PICKS };
  private last = new Map<SfxEvent, number>();

  /** Pick up the mixer's context (created by whoever unlocked audio first). */
  private attach(): void {
    const ctx = mixer.ctx(), bus = mixer.bus('sfx');
    if (!ctx || !bus || this.ctx === ctx) return;
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 1;
    this.master.connect(bus);
  }

  /** Create / resume the AudioContext. Must run inside a user gesture the first time. */
  unlock(): void {
    mixer.unlock();
    this.attach();
  }

  /**
   * Start audio without a gesture where that is allowed: in the Electron build
   * (autoplayPolicy 'no-user-gesture-required') or once the page has had a user
   * gesture. In a plain browser before any gesture this does nothing, so no
   * "AudioContext was not allowed to start" warning is logged.
   */
  tryAutoUnlock(): void {
    if (mixer.canAutoStart()) this.unlock();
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
    this.attach();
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
  introVariant: SfxVariant = 'D'; // the owner's pick (2026-12-19)

  private introBus: GainNode | null = null;

  /**
   * Play one cue of the Ardza Studios launch intro. Silently does nothing if
   * audio is not running (plain browser, no gesture yet).
   */
  introCue(name: IntroCue, variant?: SfxVariant): void {
    this.attach();
    const ctx = this.ctx;
    if (!ctx || !this.master || this.muted || this.volume <= 0) return;
    if (ctx.state !== 'running') { void ctx.resume(); return; }
    if (!this.introBus) {
      this.introBus = ctx.createGain();
      this.introBus.connect(this.master);
    }
    renderIntroCue(ctx, this.introBus, name, variant ?? this.introVariant, ctx.currentTime + 0.005);
  }

  /** Fade out everything the intro scheduled (skip). Default 120 ms. */
  stopIntro(fade = 0.12): void {
    const ctx = this.ctx, bus = this.introBus;
    if (!ctx || !bus) return;
    this.introBus = null;
    const now = ctx.currentTime;
    bus.gain.cancelScheduledValues(now);
    bus.gain.setValueAtTime(bus.gain.value, now);
    bus.gain.linearRampToValueAtTime(0, now + fade);
    setTimeout(() => { try { bus.disconnect(); } catch { /* gone */ } }, fade * 1000 + 100);
  }

  /** 0..1, mapped with a gentle curve so the slider feels even. */
  setVolume(v: number): void {
    this.volume = Math.max(0, Math.min(1, v));
    mixer.setVolume('sfx', this.volume);
    if (this.master && this.ctx) this.master.gain.setTargetAtTime(this.muted ? 0 : 1, this.ctx.currentTime, 0.015);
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

  /** The shared AudioContext (null until unlocked). In-world sound (src/audio/) reuses it. */
  audioContext(): AudioContext | null { return this.ctx; }
  /** The sfx master gain (volume / mute). In-world sound plays through it until the mixer lands. */
  masterNode(): GainNode | null { return this.master; }
}

export const sfx = new Sfx();

/** Play one cue of the Ardza Studios launch intro (see sfx.introCue). */
export function introCue(name: IntroCue, variant?: SfxVariant): void {
  sfx.introCue(name, variant);
}
