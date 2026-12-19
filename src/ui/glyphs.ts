/**
 * Button prompts that follow the last-used device.
 * Every hint is rendered once with all three variants (keyboard / PlayStation / Xbox) and CSS shows
 * the right one from a class on <body>, so switching device is instant and needs no re-render.
 */

export type Device = 'kb' | 'ps' | 'xbox';
export type GlyphPref = 'auto' | 'ps' | 'xbox';

let device: Device = 'kb';
let padFamily: 'ps' | 'xbox' = 'ps';
let pref: GlyphPref = 'auto';
const listeners: ((d: Device) => void)[] = [];

export const currentDevice = () => device;
export const usingPad = () => device !== 'kb';
export const onDeviceChange = (f: (d: Device) => void) => listeners.push(f);
export function setGlyphPref(p: GlyphPref) { pref = p; if (device !== 'kb') setDevice('pad', padFamily); }

/** kind 'pad' uses the detected family unless the player forced a glyph style in Settings. */
export function setDevice(kind: 'kb' | 'pad', family: 'ps' | 'xbox' = padFamily) {
  padFamily = family;
  const d: Device = kind === 'kb' ? 'kb' : pref === 'auto' ? family : pref;
  if (d === device) return;
  device = d;
  const b = document.body.classList;
  b.toggle('dev-pad', d !== 'kb'); b.toggle('dev-ps', d === 'ps'); b.toggle('dev-xb', d === 'xbox');
  for (const f of listeners) f(d);
}

// ───────── glyph art ─────────
const face = (inner: string, t: string) => `<svg class="pg" viewBox="0 0 20 20" aria-label="${t}"><circle cx="10" cy="10" r="9.1" fill="#14171c" stroke="#454b55" stroke-width="1.1"/>${inner}</svg>`;
const PS: Record<string, string> = {
  cross: face('<path d="M6.4 6.4L13.6 13.6M13.6 6.4L6.4 13.6" stroke="#7ba8ff" stroke-width="2.1" stroke-linecap="round"/>', 'Cross'),
  circle: face('<circle cx="10" cy="10" r="4.3" fill="none" stroke="#ff6464" stroke-width="2"/>', 'Circle'),
  square: face('<rect x="6.1" y="6.1" width="7.8" height="7.8" rx=".6" fill="none" stroke="#f28fd2" stroke-width="1.9"/>', 'Square'),
  triangle: face('<path d="M10 5.2L14.8 13.6H5.2Z" fill="none" stroke="#3fd6a8" stroke-width="1.9" stroke-linejoin="round"/>', 'Triangle'),
};
const XB: Record<string, string> = {
  A: face('<text x="10" y="14.2" text-anchor="middle" font-size="11.5" font-weight="700" fill="#6cc24a" font-family="Arial,sans-serif">A</text>', 'A'),
  B: face('<text x="10" y="14.2" text-anchor="middle" font-size="11.5" font-weight="700" fill="#ef4b3f" font-family="Arial,sans-serif">B</text>', 'B'),
  X: face('<text x="10" y="14.2" text-anchor="middle" font-size="11.5" font-weight="700" fill="#3f8fef" font-family="Arial,sans-serif">X</text>', 'X'),
  Y: face('<text x="10" y="14.2" text-anchor="middle" font-size="11.5" font-weight="700" fill="#f3c43a" font-family="Arial,sans-serif">Y</text>', 'Y'),
};
const pill = (t: string, cls = '') => `<span class="gpill${cls ? ' ' + cls : ''}">${t}</span>`;
const dpad = (dir: 'u' | 'd' | 'l' | 'r' | '') => {
  const arm = (d: string, path: string) => `<path d="${path}" fill="${d === dir ? '#e0a43a' : '#5a606a'}"/>`;
  return `<svg class="pg" viewBox="0 0 20 20" aria-label="D-pad">${arm('u', 'M7.5 2h5v5.5L10 10 7.5 7.5Z')}${arm('d', 'M7.5 18h5v-5.5L10 10l-2.5 2.5Z')}${arm('l', 'M2 7.5v5h5.5L10 10 7.5 7.5Z')}${arm('r', 'M18 7.5v5h-5.5L10 10l2.5-2.5Z')}</svg>`;
};
const stick = (s: string) => `<svg class="pg" viewBox="0 0 20 20" aria-label="${s} stick"><circle cx="10" cy="10" r="9.1" fill="#14171c" stroke="#5a606a" stroke-width="1.1"/><circle cx="10" cy="10" r="5.4" fill="#2a2f37" stroke="#7b818c" stroke-width="1"/><text x="10" y="13" text-anchor="middle" font-size="7.5" font-weight="700" fill="#cfd3da" font-family="Arial,sans-serif">${s}</text></svg>`;
const touchpad = `<svg class="pg wide" viewBox="0 0 30 20" aria-label="Touchpad"><rect x="1" y="3" width="28" height="14" rx="4" fill="#14171c" stroke="#6a717c" stroke-width="1.2"/><circle cx="15" cy="10" r="2.2" fill="#9aa3b0"/></svg>`;

type Fam = 'ps' | 'xbox';
const TOK: Record<string, (f: Fam) => string> = {
  cross: (f) => (f === 'ps' ? PS.cross : XB.A),
  circle: (f) => (f === 'ps' ? PS.circle : XB.B),
  square: (f) => (f === 'ps' ? PS.square : XB.X),
  triangle: (f) => (f === 'ps' ? PS.triangle : XB.Y),
  L1: (f) => pill(f === 'ps' ? 'L1' : 'LB'), R1: (f) => pill(f === 'ps' ? 'R1' : 'RB'),
  L2: (f) => pill(f === 'ps' ? 'L2' : 'LT'), R2: (f) => pill(f === 'ps' ? 'R2' : 'RT'),
  L3: (f) => pill(f === 'ps' ? 'L3' : 'LS'), R3: (f) => pill(f === 'ps' ? 'R3' : 'RS'),
  options: (f) => pill(f === 'ps' ? 'OPTIONS' : '☰ MENU', 'sm'),
  create: (f) => pill(f === 'ps' ? 'CREATE' : '⧉ VIEW', 'sm'),
  touchpad: (f) => (f === 'ps' ? touchpad : dpad('d')),
  dpad: () => dpad(''), dup: () => dpad('u'), ddown: () => dpad('d'), dleft: () => dpad('l'), dright: () => dpad('r'),
  ls: () => stick('L'), rs: () => stick('R'),
};
const fill = (tpl: string, f: Fam) => tpl.replace(/\{(\w+)\}/g, (_, k) => (TOK[k] ? TOK[k](f) : k));

/** Device-switching hint: keyboard/mouse HTML, and a pad template using {cross} {circle} {L1} … tokens. */
export function pt(kb: string, pad: string) {
  return `<span class="gsw"><span class="g-kb">${kb}</span><span class="g-ps">${fill(pad, 'ps')}</span><span class="g-xb">${fill(pad, 'xbox')}</span></span>`;
}

const ACTIONS: Record<string, [string, string]> = {
  interact: ['<kbd>E</kbd>', '{cross}'],
  punch: ['<kbd>Space</kbd>', '{square}'],
  back: ['<kbd>Esc</kbd>', '{circle}'],
  confirm: ['<kbd>Enter</kbd>', '{cross}'],
  inventory: ['<kbd>I</kbd>', '{triangle}'],
  journal: ['<kbd>J</kbd>', '{create}'],
  map: ['<kbd>M</kbd>', '{touchpad}'],
  pause: ['<kbd>Esc</kbd>', '{options}'],
  run: ['<kbd>Shift</kbd>', '{R2}'],
};
/** A single action's prompt, e.g. glyph('interact') → E / ✕ / A. */
export const glyph = (a: keyof typeof ACTIONS | string) => pt(...(ACTIONS[a] || [a, a]));

/** Bottom-left controls hint for gameplay. */
export function controlsHint() {
  return pt(
    '<b>WASD</b> move · <b>Shift</b> run · <b>E</b> interact · <b>Space</b> punch · <b>1-8</b> use item · <b>G</b>+<b>1-8</b> drop<br><b>I</b> inventory & crafting · <b>J</b> journal · <b>M</b> map · <b>O</b> missions · <b>Esc</b> pause · <b>Wheel</b> zoom',
    '{ls} move · {R2} run · {cross} interact · {square} punch · {L1}{R1} pick item · {dup} use it · {circle} drop<br>{triangle} inventory & crafting · {create} journal · {touchpad} map · {ddown} missions · {options} pause · {rs} zoom',
  );
}

let styled = false;
export function glyphCss() {
  if (styled) return; styled = true;
  const st = document.createElement('style');
  st.textContent = `
body:not(.dev-pad) .g-ps, body:not(.dev-pad) .g-xb, body.dev-pad .g-kb, body.dev-ps .g-xb, body.dev-xb .g-ps { display: none !important; }
.gsw { display: inline; }
.pg { width: 1.45em; height: 1.45em; vertical-align: -0.38em; margin: 0 .12em; display: inline-block; filter: drop-shadow(0 1px 1px rgba(0,0,0,.5)); }
.pg.wide { width: 2.1em; }
.gpill { display: inline-block; font-family: var(--head); font-weight: 600; font-size: .82em; letter-spacing: .06em; line-height: 1; padding: .22em .45em; margin: 0 .12em;
  border-radius: .55em; background: #14171c; border: 1px solid #5a606a; color: #e6e9ee; vertical-align: .05em; text-transform: uppercase; }
.gpill.sm { font-size: .68em; padding: .3em .5em; }
.prompt .pg { width: 22px; height: 22px; margin: 0 8px 0 0; vertical-align: -6px; }
.keys .pg { width: 17px; height: 17px; vertical-align: -4px; }
.keys .gpill { color: var(--ink-dim); }
.keys .pg.wide { width: 25px; }
body.dev-pad .keys { background: rgba(8,10,13,.78); border: 1px solid var(--line); border-radius: 3px; padding: 5px 10px; color: var(--ink-dim); }
`;
  document.head.appendChild(st);
}
