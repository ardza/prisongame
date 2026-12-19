// UI sound wiring: one place that turns DOM interaction into the picked sfx.
// Buttons, tabs, sliders and hover/focus are handled by delegated listeners, so
// new panels get sound for free. Game-side cues (pickup, craft, save, notices)
// call `cue()` directly.
import { sfx, SfxEvent } from '../core/sfx';

let lastHover: Element | null = null;
let lastCue = 0;

/** Play a UI sound and remember when, so a notice that follows it doesn't double up. */
export function cue(ev: SfxEvent) { sfx.play(ev); lastCue = performance.now(); }
/** True if a specific sound already played in the last `ms` milliseconds. */
export function cuedRecently(ms = 160) { return performance.now() - lastCue < ms; }

const HOVERABLE = 'button, .btn, .tab, .slot, .opt, [data-sfx]';
const BACK_RE = /^\s*(back|cancel|close|leave|resume|keep editing|no\b|not now|never ?mind)/i;

function hover(t: EventTarget | null) {
  const e = (t as Element | null)?.closest?.(HOVERABLE) as HTMLElement | null;
  if (!e || e === lastHover) return;
  lastHover = e;
  if ((e as HTMLButtonElement).disabled) return;
  sfx.play('hover');
}

/** Pad focus moved (padnav). */
export function focusMoved(e: HTMLElement | null) { if (e && e !== lastHover) { lastHover = e; sfx.play('hover'); } }

export function installUISound() {
  sfx.installUnlock();
  document.addEventListener('pointerover', (ev) => hover(ev.target), true);
  document.addEventListener('pointerout', (ev) => { if (!(ev.relatedTarget as Element | null)?.closest?.(HOVERABLE)) lastHover = null; }, true);
  document.addEventListener('click', (ev) => {
    const e = (ev.target as Element | null)?.closest?.('button, .btn, .tab, .slot, .close-x, [data-sfx]') as HTMLElement | null;
    if (!e) return;
    const forced = e.dataset.sfx as SfxEvent | undefined;
    if (forced) return cue(forced);
    if ((e as HTMLButtonElement).disabled || e.classList.contains('disabled')) return cue('error');
    if (e.classList.contains('tab')) return cue('tab');
    if (e.classList.contains('close-x') || /(^|-)(back|cancel|close|no)$/i.test(e.id) || BACK_RE.test(e.textContent || '')) return cue('back');
    cue('click');
  }, true);
  // disabled buttons swallow click events, so catch the press itself
  document.addEventListener('pointerdown', (ev) => {
    const e = (ev.target as Element | null)?.closest?.('button') as HTMLButtonElement | null;
    if (e?.disabled) cue('error');
  }, true);
  document.addEventListener('input', (ev) => { if ((ev.target as HTMLInputElement).type === 'range') sfx.play('slider'); }, true);
}

/** Typewriter tick for revealed dialogue text: every few letters, never on spaces. */
export function typeTick(text: string, i: number) {
  const ch = text.charAt(i - 1);
  if (ch && ch !== ' ' && i % 8 === 0) sfx.play('type');
}
