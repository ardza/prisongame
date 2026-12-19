// Text size: one setting scales the whole DOM UI (HUD, panels, menus) and the in-world speech bubbles.
// The chosen size is also nudged by window height, so a 1440p or 4K screen isn't stuck with 1080p-sized text.
export const TEXT_SIZES = [
  { v: 1, name: 'Normal' },
  { v: 1.15, name: 'Large' },
  { v: 1.3, name: 'Extra large' },
] as const;
export const DEFAULT_TEXT_SIZE = 1.15;

let chosen = DEFAULT_TEXT_SIZE;
/** the scale actually in effect (chosen size × screen factor); canvas text reads this */
export let textScale = DEFAULT_TEXT_SIZE;

function apply() {
  const screen = Math.max(0.85, Math.min(1.8, window.innerHeight / 1000));
  textScale = chosen * screen;
  const ui = document.getElementById('ui');
  if (ui) (ui.style as any).zoom = String(textScale);
}

export function setTextSize(v: number) { chosen = v; apply(); }
let hooked = false;
export function installTextScale(v: number) { chosen = v; apply(); if (!hooked) { hooked = true; window.addEventListener('resize', apply); } }
