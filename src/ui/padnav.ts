/**
 * Controller support glue: gameplay bindings, a spatial focus system for every DOM screen,
 * an on-screen keyboard, a pad-friendly confirm dialog, rumble, and the disconnect banner.
 *
 * Runs its own requestAnimationFrame loop so menus (which have no game loop) work too.
 * In gameplay it only writes into Input (padKeys / padPressed / move / wheel); the game reads
 * those exactly like keyboard keys. Whenever a UI screen is on top it drives that screen instead
 * and writes nothing into Input, so presses never leak between UI and game.
 */
import { focusMoved } from './uisound';
import { pads, B } from '../core/gamepad';
import type { Input } from '../core/input';
import { setDevice, usingPad, pt, glyphCss, setGlyphPref, GlyphPref, onDeviceChange } from './glyphs';

export interface PadSettings { padRumble?: boolean; padDeadzone?: number; padGlyphs?: GlyphPref }
export interface PadHost {
  ui: HTMLElement;
  input: Input;
  settings: PadSettings & Record<string, any>;
  /** the running game, if any */
  running: () => { game: any; hud: any; renderer: any } | null;
  /** open the pause menu (used when the controller disconnects mid-game) */
  pause: () => void;
}

type Dir = 'up' | 'down' | 'left' | 'right';
let host: PadHost;

// ───────────────────────── focus system ─────────────────────────
const SEL = 'button, input, select, textarea, a[href], [data-pad], .card, .bs, .sw, .slot, .tab';
const CLICKY = 'div, span, li, img, canvas, label';
let scopeEl: HTMLElement | null = null;
let focusEl: HTMLElement | null = null;
let focusSig = '';
let focusIdx = 0;
let refocusDefault = false;

function visible(e: HTMLElement) {
  if (!e.isConnected) return false;
  const r = e.getBoundingClientRect();
  if (r.width < 2 || r.height < 2) return false;
  if (r.bottom < 0 || r.top > window.innerHeight || r.right < 0 || r.left > window.innerWidth) {
    // off-screen items inside a scroll box are still reachable
    if (!scrollParent(e)) return false;
  }
  const cs = getComputedStyle(e);
  return cs.visibility !== 'hidden' && cs.display !== 'none' && cs.pointerEvents !== 'none';
}

function currentScope(): HTMLElement | null {
  const kids = Array.from(host.ui.children) as HTMLElement[];
  for (let i = kids.length - 1; i >= 0; i--) {
    const k = kids[i];
    if (k.matches('.hud, .chapter, .scn')) continue;
    const cs = getComputedStyle(k);
    if (cs.display === 'none' || cs.visibility === 'hidden') continue;
    return k;
  }
  return null;
}

function focusables(scope: HTMLElement): HTMLElement[] {
  const set = new Set<HTMLElement>();
  if (scope.matches(SEL)) set.add(scope);
  scope.querySelectorAll<HTMLElement>(SEL).forEach((e) => set.add(e));
  scope.querySelectorAll<HTMLElement>(CLICKY).forEach((e) => { if (e.onclick) set.add(e); });
  const out: HTMLElement[] = [];
  for (const e of set) {
    if ((e as HTMLButtonElement).disabled) continue;
    if (e.matches('.slot') && !e.onclick) continue;
    if (e.matches('.dlg .txt, [data-pad-skip]')) continue;
    if (e instanceof HTMLInputElement && e.type === 'hidden') continue;
    if (!visible(e)) continue;
    out.push(e);
  }
  // keep document order
  out.sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
  return out;
}

const sig = (e: HTMLElement) => `${e.tagName}.${e.className.replace(/\bpadfocus\b/, '').trim()}|${(e.textContent || '').trim().slice(0, 40)}`;

function defaultFocus(list: HTMLElement[]): HTMLElement | null {
  return list.find((e) => e.hasAttribute('data-pad-default'))
    || list.find((e) => !e.matches('.close-x, .tab'))
    || list.find((e) => e.matches('.tab.on'))
    || list[0] || null;
}

function setFocus(e: HTMLElement | null, scroll = true) {
  if (focusEl && focusEl !== e) focusEl.classList.remove('padfocus');
  if (e && e !== focusEl) focusMoved(e);
  focusEl = e;
  if (!e) { tooltip(null); return; }
  e.classList.add('padfocus');
  focusSig = sig(e);
  if (scroll) e.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  tooltip(e);
}

function ensureFocus(scope: HTMLElement) {
  const list = focusables(scope);
  if (scope !== scopeEl) { scopeEl = scope; setFocus(defaultFocus(list)); refocusDefault = false; }
  else if (refocusDefault) { refocusDefault = false; setFocus(defaultFocus(list)); }
  else if (!focusEl || !list.includes(focusEl)) {
    // screen re-rendered: find the same control again, else the one at the same position
    const same = list.find((e) => sig(e) === focusSig);
    setFocus(same || list[Math.min(focusIdx, list.length - 1)] || null, !!same);
  } else if (!focusEl.classList.contains('padfocus')) focusEl.classList.add('padfocus');
  if (focusEl) focusIdx = Math.max(0, list.indexOf(focusEl));
  return list;
}

function move(dir: Dir) {
  if (!scopeEl) return;
  const list = focusables(scopeEl);
  if (!focusEl || !list.includes(focusEl)) { setFocus(defaultFocus(list)); return; }
  // sliders take left/right
  if (focusEl instanceof HTMLInputElement && focusEl.type === 'range' && (dir === 'left' || dir === 'right')) { nudgeRange(focusEl, dir === 'right' ? 1 : -1); return; }
  const r = focusEl.getBoundingClientRect();
  const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
  let best: HTMLElement | null = null, bestScore = Infinity;
  for (const e of list) {
    if (e === focusEl) continue;
    const q = e.getBoundingClientRect();
    const qx = q.left + q.width / 2, qy = q.top + q.height / 2;
    let main: number, cross: number, off: number;
    if (dir === 'down' || dir === 'up') {
      main = dir === 'down' ? qy - cy : cy - qy;
      if (main <= 3 || (dir === 'down' ? q.bottom <= r.top + 2 : q.top >= r.bottom - 2)) continue;
      // prefer things that actually sit below/above (not overlapping rows)
      if (dir === 'down' ? q.top < r.bottom - 6 : q.bottom > r.top + 6) main += 40;
      cross = Math.max(0, q.left - r.right, r.left - q.right); off = Math.abs(qx - cx);
    } else {
      main = dir === 'right' ? qx - cx : cx - qx;
      if (main <= 3 || (dir === 'right' ? q.right <= r.left + 2 : q.left >= r.right - 2)) continue;
      cross = Math.max(0, q.top - r.bottom, r.top - q.bottom); off = Math.abs(qy - cy);
    }
    const score = main + cross * 3 + off * 0.12;
    if (score < bestScore) { bestScore = score; best = e; }
  }
  if (!best && (dir === 'down' || dir === 'up') && list.length > 1) best = dir === 'down' ? list[0] : list[list.length - 1];
  if (best) setFocus(best);
}

function nudgeRange(inp: HTMLInputElement, s: number) {
  const step = parseFloat(inp.step) || 1, min = parseFloat(inp.min) || 0, max = parseFloat(inp.max) || 100;
  const v = Math.max(min, Math.min(max, (parseFloat(inp.value) || 0) + s * step));
  inp.value = String(Math.round(v / step) * step);
  inp.dispatchEvent(new Event('input', { bubbles: true }));
  inp.dispatchEvent(new Event('change', { bubbles: true }));
}

function activate() {
  if (!scopeEl) return;
  const h = (scopeEl as any).__pad as PadHandlers | undefined;
  if (h?.confirm && h.confirm()) return;
  const e = focusEl;
  if (!e) return;
  if (e instanceof HTMLInputElement) {
    if (e.type === 'range') return;
    if (['text', 'search', ''].includes(e.type)) { openOSK(e); return; }
  }
  if (e instanceof HTMLTextAreaElement) { openOSK(e); return; }
  e.click();
}

function syntheticKey(key: string) {
  window.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
  window.dispatchEvent(new KeyboardEvent('keyup', { key, bubbles: true }));
}

const BACK_RX = /^(back|close|done|cancel|resume|no)$/i;
function back() {
  if (!scopeEl) return;
  const h = (scopeEl as any).__pad as PadHandlers | undefined;
  if (h?.back) { h.back(); return; }
  const x = scopeEl.querySelector<HTMLElement>('.close-x');
  if (x && visible(x)) { x.click(); return; }
  const b = Array.from(scopeEl.querySelectorAll<HTMLButtonElement>('button')).find((b) => !b.disabled && BACK_RX.test((b.textContent || '').trim()) && visible(b));
  if (b) { b.click(); return; }
  syntheticKey('Escape');
}

/** The screen's single dialog-level primary button (Begin, Done, Resume…), never one inside a list of actions. */
function primaryBtn(scope: HTMLElement) {
  const ps = Array.from(scope.querySelectorAll<HTMLButtonElement>('button.primary')).filter((b) => !b.disabled && !b.closest('.content, .recipe, .shop-row, .ending') && visible(b));
  return ps.length === 1 ? ps[0] : null;
}

function start() {
  if (!scopeEl) return;
  const h = (scopeEl as any).__pad as PadHandlers | undefined;
  if (h?.start) { h.start(); return; }
  const p = primaryBtn(scopeEl);
  if (p) { p.click(); return; }
  if (scopeEl.matches('.card') || scopeEl.querySelector('.card')) activate();
}

function switchTab(d: number) {
  if (!scopeEl) return;
  const tabs = Array.from(scopeEl.querySelectorAll<HTMLElement>('.tabs .tab'));
  if (!tabs.length) return;
  const i = Math.max(0, tabs.findIndex((t) => t.classList.contains('on')));
  const n = tabs[(i + d + tabs.length) % tabs.length];
  n.click();
  refocusDefault = true;
}

function scrollParent(e: HTMLElement | null): HTMLElement | null {
  for (let p = e?.parentElement; p && p !== document.body; p = p.parentElement) {
    const cs = getComputedStyle(p);
    if (/(auto|scroll)/.test(cs.overflowY) && p.scrollHeight > p.clientHeight + 2) return p;
  }
  return null;
}
function scrollUI(dy: number) {
  if (!scopeEl) return;
  let s = scrollParent(focusEl);
  if (!s) s = Array.from(scopeEl.querySelectorAll<HTMLElement>('.content, .ending, .panel')).concat(scopeEl).find((c) => c.scrollHeight > c.clientHeight + 2 && /(auto|scroll)/.test(getComputedStyle(c).overflowY)) || null;
  if (s) s.scrollTop += dy;
}

// ───────────────────────── tooltip for focused item ─────────────────────────
let tipEl: HTMLElement | null = null;
function tooltip(e: HTMLElement | null) {
  const t = e && (e.getAttribute('title') || e.querySelector('[title]')?.getAttribute('title'));
  if (!t || !e) { tipEl?.classList.add('hide'); return; }
  if (!tipEl) { tipEl = document.createElement('div'); tipEl.className = 'padtip hide'; document.body.appendChild(tipEl); }
  tipEl.textContent = t;
  const r = e.getBoundingClientRect();
  tipEl.style.left = `${r.left + r.width / 2}px`; tipEl.style.top = `${r.bottom + 6}px`;
  tipEl.classList.remove('hide');
}

// ───────────────────────── on-screen keyboard ─────────────────────────
interface PadHandlers { back?: () => void; start?: () => void; square?: () => void; triangle?: () => void; confirm?: () => boolean }
const OSK_ROWS = ['1234567890', 'QWERTYUIOP', 'ASDFGHJKL\'', 'ZXCVBNM-.'];
const RANDOM_NAMES = ['Sam', 'Alex', 'Jordan', 'Casey', 'Riley', 'Morgan', 'Quinn', 'Drew', 'Avery', 'Rowan', 'Eli', 'Jesse'];
const RANDOM_LAST = ['Doyle', 'Keller', 'Navarro', 'Brooks', 'Okoye', 'Lindqvist', 'Park', 'Mendez', 'Shaw', 'Ferro'];

export function openOSK(target: HTMLInputElement | HTMLTextAreaElement) {
  const wrap = document.createElement('div'); wrap.className = 'modal-back pad-osk';
  const p = document.createElement('div'); p.className = 'panel';
  const max = (target as HTMLInputElement).maxLength > 0 ? (target as HTMLInputElement).maxLength : 40;
  let text = target.value;
  let lower = text.length > 0 && !/[ \-]$/.test(text);
  p.innerHTML = `<h2>Enter name</h2><div class="osk-field"></div><div class="osk-keys"></div>
    <div class="osk-hint">${pt('', '{cross} type · {square} delete · {triangle} space · {options} done · {circle} cancel')}</div>`;
  const field = p.querySelector('.osk-field') as HTMLElement;
  const keys = p.querySelector('.osk-keys') as HTMLElement;
  const original = text;
  const commit = () => { target.value = text; target.dispatchEvent(new Event('input', { bubbles: true })); target.dispatchEvent(new Event('change', { bubbles: true })); };
  const draw = () => {
    field.innerHTML = `${esc(text)}<i class="caret"></i>`;
    keys.querySelectorAll<HTMLButtonElement>('button.k').forEach((b) => { const c = b.dataset.c!; b.textContent = /[A-Z]/.test(c) && lower ? c.toLowerCase() : c; });
  };
  const type = (c: string) => {
    if (text.length >= max) return;
    text += /[A-Z]/.test(c) && lower ? c.toLowerCase() : c;
    lower = !(c === ' ' || c === '-');
    commit(); draw();
  };
  const del = () => { text = text.slice(0, -1); lower = text.length > 0 && !/[ \-]$/.test(text); commit(); draw(); };
  const done = () => { wrap.remove(); commit(); };
  const cancel = () => { text = original; commit(); wrap.remove(); };
  for (const row of OSK_ROWS) {
    const r = document.createElement('div'); r.className = 'osk-row';
    for (const c of row) { const b = document.createElement('button'); b.className = 'btn k'; b.dataset.c = c; b.textContent = c; b.onclick = () => type(c); r.appendChild(b); }
    keys.appendChild(r);
  }
  const r = document.createElement('div'); r.className = 'osk-row';
  const mk = (label: string, fn: () => void, cls = 'btn') => { const b = document.createElement('button'); b.className = cls; b.innerHTML = label; b.onclick = fn; r.appendChild(b); return b; };
  mk('Aa', () => { lower = !lower; draw(); });
  mk('Space', () => type(' '), 'btn wide');
  mk('⌫ Delete', del);
  mk('Clear', () => { text = ''; lower = false; commit(); draw(); });
  mk('Random', () => { text = `${pick(RANDOM_NAMES)} ${pick(RANDOM_LAST)}`.slice(0, max); lower = true; commit(); draw(); });
  mk('Done', done, 'btn primary');
  keys.appendChild(r);
  (wrap as any).__pad = { back: cancel, start: done, square: del, triangle: () => type(' ') } as PadHandlers;
  // keyboard still works while it is open
  const kd = (e: KeyboardEvent) => {
    if (!wrap.isConnected) { window.removeEventListener('keydown', kd, true); return; }
    if (e.key === 'Escape') cancel(); else if (e.key === 'Enter') done(); else if (e.key === 'Backspace') del();
    else if (e.key.length === 1 && /[\w '\-.]/.test(e.key)) { if (text.length < max) { text += e.key; commit(); draw(); } } else return;
    e.preventDefault(); e.stopPropagation();
  };
  window.addEventListener('keydown', kd, true);
  wrap.appendChild(p); host.ui.appendChild(wrap);
  draw();
}
const pick = <T,>(a: T[]) => a[Math.floor(Math.random() * a.length)];
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');

// ───────────────────────── confirm dialog (replaces window.confirm, which blocks the pad) ─────────────────────────
export function padConfirm(msg: string, yes = 'Confirm', no = 'Cancel'): Promise<boolean> {
  return new Promise((res) => {
    const wrap = document.createElement('div'); wrap.className = 'modal-back';
    const p = document.createElement('div'); p.className = 'panel'; p.style.maxWidth = '460px';
    p.innerHTML = `<h2>Are you sure?</h2><p style="color:var(--ink-dim);line-height:1.5;margin:0 0 22px">${msg}</p><div style="display:flex;gap:10px;justify-content:flex-end"><button class="btn" data-pad-default>${no}</button><button class="btn primary">${yes}</button></div>`;
    const [bn, by] = Array.from(p.querySelectorAll('button'));
    const kd = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); finish(false); } else if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); finish(true); } };
    const finish = (v: boolean) => { window.removeEventListener('keydown', kd, true); wrap.remove(); res(v); };
    bn.onclick = () => finish(false); by.onclick = () => finish(true);
    window.addEventListener('keydown', kd, true);
    wrap.appendChild(p); host.ui.appendChild(wrap);
  });
}

// ───────────────────────── settings rows ─────────────────────────
export function padSettingsRows(save: () => void): HTMLElement {
  const s = host.settings;
  const box = document.createElement('div');
  const dz = s.padDeadzone ?? 0.15;
  box.innerHTML = `<h3>Controller</h3>
    <div class="settings-row"><span>Vibration</span><button class="btn" id="pad-rumble">${s.padRumble === false ? 'Off' : 'On'}</button></div>
    <div class="settings-row"><span>Stick deadzone <b id="pad-dz-v" style="color:var(--amber);font-weight:500">${Math.round(dz * 100)}%</b></span><input type="range" min="0.05" max="0.35" step="0.01" value="${dz}" id="pad-dz"></div>
    <div class="settings-row"><span>Button prompts</span><button class="btn" id="pad-glyphs">${GLYPH_NAMES[s.padGlyphs || 'auto']}</button></div>
    <div class="settings-row"><span style="color:var(--ink-dim);font-size:13px">${pads.connected ? `Connected: ${esc(pads.id.replace(/\s*\(.*$/, '')) || 'controller'}` : 'No controller detected — press any button on it.'}</span></div>`;
  const rb = box.querySelector('#pad-rumble') as HTMLButtonElement;
  rb.onclick = () => { s.padRumble = s.padRumble === false; rb.textContent = s.padRumble ? 'On' : 'Off'; save(); applySettings(); if (s.padRumble) pads.rumble(0.6, 0.4, 220); };
  const dzi = box.querySelector('#pad-dz') as HTMLInputElement;
  dzi.oninput = () => { s.padDeadzone = parseFloat(dzi.value); (box.querySelector('#pad-dz-v') as HTMLElement).textContent = `${Math.round(s.padDeadzone! * 100)}%`; save(); applySettings(); };
  const gb = box.querySelector('#pad-glyphs') as HTMLButtonElement;
  gb.onclick = () => { const order: GlyphPref[] = ['auto', 'ps', 'xbox']; s.padGlyphs = order[(order.indexOf(s.padGlyphs || 'auto') + 1) % 3]; gb.textContent = GLYPH_NAMES[s.padGlyphs]; save(); applySettings(); };
  return box;
}
const GLYPH_NAMES: Record<GlyphPref, string> = { auto: 'Automatic', ps: 'PlayStation', xbox: 'Xbox' };
function applySettings() {
  const s = host.settings;
  pads.opts.rumble = s.padRumble !== false;
  pads.opts.deadzone = Math.max(0.03, Math.min(0.4, s.padDeadzone ?? 0.15));
  setGlyphPref(s.padGlyphs || 'auto');
}

// ───────────────────────── banner + hint bar ─────────────────────────
let banner: HTMLElement | null = null;
let bannerT = 0;
function showBanner(html: string, secs = 0) {
  if (!banner) { banner = document.createElement('div'); banner.className = 'pad-banner'; document.body.appendChild(banner); }
  banner.innerHTML = html; banner.classList.add('on');
  bannerT = secs;
}
function hideBanner() { banner?.classList.remove('on'); bannerT = 0; }

let hintBar: HTMLElement | null = null;
let hintKey = '';
function updateHintBar(scope: HTMLElement | null) {
  if (!hintBar) { hintBar = document.createElement('div'); hintBar.className = 'pad-hintbar'; document.body.appendChild(hintBar); }
  let key = '';
  if (scope && usingPad()) {
    const parts: string[] = [];
    const h = (scope as any).__pad as PadHandlers | undefined;
    if (scope.classList.contains('pad-osk')) parts.push('osk');
    else {
      parts.push('sel');
      if (focusEl instanceof HTMLInputElement && focusEl.type === 'range') parts.push('range');
      if (scope.querySelector('.tabs .tab')) parts.push('tabs');
      if (primaryBtn(scope)) parts.push('start');
      if (!scope.matches('.menu') && !scope.querySelector('.menu')) parts.push('back');
      if (h) parts.push('h');
    }
    key = parts.join(',');
  }
  if (key === hintKey) return;
  hintKey = key;
  if (!key) { hintBar.classList.remove('on'); return; }
  const tpl: Record<string, string> = {
    sel: '{cross} Select', range: '{dleft}{dright} Adjust', tabs: '{L1}{R1} Tabs', start: '{options} Confirm', back: '{circle} Back',
    osk: '{cross} Type · {square} Delete · {triangle} Space · {options} Done · {circle} Cancel', h: '',
  };
  hintBar.innerHTML = pt('', key.split(',').map((k) => tpl[k]).filter(Boolean).join(' &nbsp; '));
  hintBar.classList.add('on');
}

// ───────────────────────── gameplay bindings ─────────────────────────
let hotSel = 0;
let sprintLatch = false;
let hotLabel: HTMLElement | null = null;
let hotLabelT = 0;

function gameplay(dt: number, r: { game: any; hud: any; renderer: any }) {
  const { input } = host;
  const g = r.game;
  const P = input.padPressed, K = input.padKeys;
  // analog move
  input.move.x = pads.left.x; input.move.y = pads.left.y;
  // run: R2 held, or L3 toggles a sprint latch that drops when the stick is released
  if (pads.hit(B.L3)) sprintLatch = !sprintLatch;
  if (pads.left.mag < 0.12) sprintLatch = false;
  if (pads.down(B.R2) || sprintLatch) K.add('shift'); else K.delete('shift');

  if (pads.hit(B.SOUTH)) P.add('e');
  if (pads.hit(B.WEST)) P.add(' ');
  if (pads.down(B.WEST)) K.add(' '); else K.delete(' '); // held Square = rising for a jump shot (hoops.ts)
  if (pads.hit(B.NORTH)) P.add('i');
  if (pads.hit(B.START)) P.add('escape');
  if (pads.hit(B.SELECT)) P.add('j');
  if (pads.hit(B.TOUCHPAD)) P.add('m');
  if (pads.hit(B.DOWN)) P.add('o'); // D-pad down toggles the Missions dropdown
  let dropNow = false;
  if (pads.hit(B.EAST)) {
    if (g.scene?.active) P.add('escape'); // skip cutscene
    else if (g.player?.sleeping) P.add('e'); // wake
    else dropNow = true; // Circle drops the selected hotbar item
  }
  // hotbar: L1/R1 or D-pad left/right pick a slot, D-pad up uses it
  const inv: (string | null)[] = g.inv || [];
  const n = inv.length || 8;
  const step = (pads.hit(B.R1) || pads.hit(B.RIGHT) ? 1 : 0) - (pads.hit(B.L1) || pads.hit(B.LEFT) ? 1 : 0);
  if (step) {
    let k = hotSel;
    for (let i = 0; i < n; i++) { k = (k + step + n) % n; if (inv[k]) break; }
    hotSel = inv[k] ? k : (hotSel + step + n) % n;
    showHotLabel(r.hud, inv[hotSel]);
  }
  if (pads.hit(B.UP)) P.add(String(hotSel + 1));
  if (dropNow && inv[hotSel] && typeof g.dropSlot === 'function') { g.dropSlot(hotSel); showHotLabel(r.hud, null); }
  // right stick: zoom (y); R3 resets
  if (Math.abs(pads.right.y) > 0) input.wheel += pads.right.y * dt * 5;
  if (pads.hit(B.R3)) input.wheel += (r.renderer.cam.zoom - 2) / 0.25;
}

function showHotLabel(hud: any, id: string | null) {
  if (!hotLabel) { hotLabel = document.createElement('div'); hotLabel.className = 'pad-hotlabel'; document.body.appendChild(hotLabel); }
  const slot = hud?.hotbar?.children?.[hotSel] as HTMLElement | undefined;
  const name = slot?.querySelector('img')?.getAttribute('title') || (id ? id : 'Empty slot');
  hotLabel.innerHTML = `${name} ${pt('', id ? '· {dup} use · {circle} drop' : '')}`;
  if (slot) { const rr = slot.getBoundingClientRect(); hotLabel.style.left = `${rr.left + rr.width / 2}px`; hotLabel.style.top = `${rr.top - 30}px`; }
  hotLabel.classList.add('on'); hotLabelT = 1.6;
}

function markHotbar(hud: any) {
  const kids = hud?.hotbar?.children as HTMLCollectionOf<HTMLElement> | undefined;
  if (!kids) return;
  const on = usingPad();
  for (let i = 0; i < kids.length; i++) kids[i].classList.toggle('padsel', on && i === hotSel);
}

// ───────────────────────── rumble ─────────────────────────
const watched = new WeakSet<object>();
let prev = { hp: 100, ko: 0, busting: false, alarm: 0, shake: 0 };
function watchRumble(g: any) {
  if (!g?.player) return;
  if (!watched.has(g)) {
    watched.add(g);
    prev = { hp: g.player.hp, ko: g.player.ko, busting: !!g.flags?.busting, alarm: g.alarm || 0, shake: g.shake || 0 };
    // punches landed: wrap Game.punch and compare target health
    const orig = g.punch?.bind(g);
    if (orig) g.punch = (att: any) => {
      if (att !== g.player) return orig(att);
      const before = g.people.map((o: any) => o.hp);
      const r = orig(att);
      let dmg = 0, ko = false;
      g.people.forEach((o: any, i: number) => { if (o !== g.player && o.hp < before[i]) { dmg = Math.max(dmg, before[i] - o.hp); if (o.hp <= 0) ko = true; } });
      if (dmg) pads.rumble(ko ? 0.8 : 0.35, ko ? 0.6 : 0.55, ko ? 260 : 110);
      return r;
    };
  }
  const p = g.player;
  let strong = 0, weak = 0, ms = 0;
  const bump = (s: number, w: number, d: number) => { strong = Math.max(strong, s); weak = Math.max(weak, w); ms = Math.max(ms, d); };
  if (p.hp < prev.hp - 0.5) bump(Math.min(1, 0.35 + (prev.hp - p.hp) / 40), 0.4, 180); // punch taken
  if (p.ko > 0 && !(prev.ko > 0)) bump(1, 0.8, 650); // knocked out
  const busting = !!g.flags?.busting;
  if (busting && !prev.busting) bump(1, 1, 700); // busted
  const alarm = g.alarm || 0;
  if (alarm > prev.alarm + 0.5) bump(0.45, 0.8, 380); // alarm / chase starts
  const shake = g.shake || 0;
  if (shake > prev.shake + 0.15) bump(Math.min(1, shake), Math.min(1, shake * 0.7), 120 + shake * 300); // cutscene impacts etc.
  if (ms) pads.rumble(strong, weak, ms);
  prev = { hp: p.hp, ko: p.ko, busting, alarm, shake };
}

// ───────────────────────── main loop ─────────────────────────
type NavState = { dir: Dir | null; t: number };
const nav: NavState = { dir: null, t: 0 };

function navDir(): Dir | null {
  if (pads.down(B.UP)) return 'up';
  if (pads.down(B.DOWN)) return 'down';
  if (pads.down(B.LEFT)) return 'left';
  if (pads.down(B.RIGHT)) return 'right';
  const { x, y } = pads.left;
  if (Math.hypot(x, y) < 0.5) return null;
  return Math.abs(x) > Math.abs(y) ? (x > 0 ? 'right' : 'left') : (y > 0 ? 'down' : 'up');
}

function uiFrame(dt: number, scope: HTMLElement) {
  const r = host.running();
  ensureFocus(scope);
  const d = navDir();
  if (d && d !== nav.dir) { nav.dir = d; nav.t = 0.36; move(d); }
  else if (d) { nav.t -= dt; if (nav.t <= 0) { nav.t = 0.085; move(d); } }
  else nav.dir = null;
  const h = (scope as any).__pad as PadHandlers | undefined;
  if (pads.hit(B.SOUTH)) activate();
  else if (pads.hit(B.EAST)) back();
  else if (pads.hit(B.START)) start();
  else if (pads.hit(B.WEST) && h?.square) h.square();
  else if (pads.hit(B.NORTH) && h?.triangle) h.triangle();
  else if (pads.hit(B.L1)) { if (h?.square && scope.classList.contains('pad-osk')) h.square(); else switchTab(-1); }
  else if (pads.hit(B.R1)) { if (h?.triangle && scope.classList.contains('pad-osk')) h.triangle(); else switchTab(1); }
  else if (r && r.hud?.modal && r.hud.modal === scope && (pads.hit(B.NORTH) || pads.hit(B.SELECT) || pads.hit(B.TOUCHPAD))
    && !scope.querySelector('.dlg') && !scope.querySelector('.card')) r.hud.closeModal(); // same toggle as I / J / M
  if (pads.right.mag > 0) scrollUI(pads.right.y * dt * 1100);
}

let last = performance.now();
let wasUI = true;
let lastWasPad = false;
function tick(now: number) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  pads.poll();
  if (pads.activity) { setDevice('pad', pads.family); lastWasPad = true; }
  const r = host.running();
  if (pads.gainedThisFrame) showBanner(`Controller connected · ${pads.family === 'ps' ? 'PlayStation' : 'Xbox-style'} layout`, 2.5);
  if (pads.lostThisFrame) {
    host.input.padKeys.clear(); host.input.move.x = host.input.move.y = 0;
    if (lastWasPad) {
      showBanner('<b>Controller disconnected</b><small>Reconnect it, or carry on with keyboard and mouse.</small>');
      if (r && !r.game.ended && !r.game.inMenu && !r.game.scene?.active) host.pause();
    }
  }
  if (bannerT > 0) { bannerT -= dt; if (bannerT <= 0) hideBanner(); }
  if (hotLabelT > 0) { hotLabelT -= dt; if (hotLabelT <= 0) hotLabel?.classList.remove('on'); }

  const scope = pads.connected ? currentScope() : null;
  if (pads.connected) {
    if (scope) {
      if (!wasUI) { host.input.padKeys.clear(); host.input.move.x = host.input.move.y = 0; }
      wasUI = true;
      uiFrame(dt, scope);
    } else {
      if (wasUI) { wasUI = false; scopeEl = null; setFocus(null); }
      if (r) gameplay(dt, r);
    }
  }
  if (!scope && focusEl) { setFocus(null); scopeEl = null; }
  if (r) { markHotbar(r.hud); watchRumble(r.game); }
  updateHintBar(scope && usingPad() ? scope : null);
  requestAnimationFrame(tick);
}

/** Call when a UI screen closes so held pad buttons do not fire into the game. */
export function padSwallow() { pads.swallow(); }

export function initPad(h: PadHost) {
  host = h;
  glyphCss(); padCss();
  applySettings();
  // last-used device: any real keyboard / mouse use switches prompts back
  let mx = 0, my = 0;
  const kb = (e: Event) => { if (!e.isTrusted) return; setDevice('kb'); lastWasPad = false; if (banner?.classList.contains('on') && !pads.connected) hideBanner(); };
  window.addEventListener('keydown', kb, true);
  window.addEventListener('mousedown', kb, true);
  window.addEventListener('wheel', kb, { capture: true, passive: true });
  window.addEventListener('mousemove', (e) => { if (Math.abs(e.clientX - mx) + Math.abs(e.clientY - my) > 40) { if (mx || my) kb(e); mx = e.clientX; my = e.clientY; } }, true);
  onDeviceChange(() => { hintKey = '?'; });
  requestAnimationFrame(tick);
}

function padCss() {
  const st = document.createElement('style');
  st.textContent = `
body.dev-pad .padfocus { outline: 2px solid var(--amber) !important; outline-offset: 3px; box-shadow: 0 0 0 5px rgba(224,164,58,.16), 0 0 22px rgba(224,164,58,.35) !important; border-radius: 3px; }
body.dev-pad .btn.primary.padfocus { outline-color: #fff1cf !important; }
body.dev-pad .mbtn.padfocus { outline: none !important; box-shadow: none !important; opacity: 1; padding-left: 30px; color: #fff; }
body.dev-pad .mbtn.padfocus::before { height: 70%; }
body.dev-pad .dlg .opt.padfocus { background: rgba(224,164,58,.16); outline-offset: 0; }
body.dev-pad .dlg .opt > b:first-child { display: none; }
body.dev-pad .dlg .opt { padding-left: 22px; position: relative; }
body.dev-pad .dlg .opt.padfocus::before { content: '›'; position: absolute; left: 8px; color: var(--amber); font-family: var(--head); font-weight: 700; }
body.dev-pad .card.padfocus, body.dev-pad .ending.padfocus { outline: none !important; box-shadow: none !important; }
body.dev-pad .tab.padfocus { outline-offset: -2px; }
body.dev-pad .sw.padfocus { outline-offset: 2px; }
body:not(.dev-pad) .padsel { box-shadow: none; }
.hotbar .slot.padsel { border-color: var(--amber); box-shadow: 0 0 0 2px var(--amber), 0 0 16px rgba(224,164,58,.45); }
.padtip { position: fixed; transform: translateX(-50%); z-index: 90; background: #0d1115; border: 1px solid var(--amber-dim); color: var(--ink); font-family: var(--head); letter-spacing: .06em;
  font-size: 13px; padding: 4px 10px; border-radius: 3px; pointer-events: none; white-space: nowrap; }
.padtip.hide, body:not(.dev-pad) .padtip { display: none; }
.pad-banner { position: fixed; top: 18px; left: 50%; transform: translate(-50%, -140%); z-index: 100; background: var(--panel-solid); border: 1px solid var(--line); border-top: 3px solid var(--amber);
  padding: 12px 22px; font-family: var(--head); letter-spacing: .1em; text-transform: uppercase; font-size: 15px; color: var(--ink); text-align: center; transition: transform .3s; pointer-events: none; box-shadow: 0 10px 40px rgba(0,0,0,.6); }
.pad-banner.on { transform: translate(-50%, 0); }
.pad-banner small { display: block; font-family: var(--body); text-transform: none; letter-spacing: .02em; color: var(--ink-dim); font-size: 13px; margin-top: 3px; }
.pad-hintbar { position: fixed; right: 18px; bottom: 14px; z-index: 95; font-family: var(--head); letter-spacing: .08em; text-transform: uppercase; font-size: 13px; color: var(--ink-dim);
  background: rgba(8,10,13,.82); border: 1px solid var(--line); border-radius: 3px; padding: 6px 12px; pointer-events: none; display: none; }
.pad-hintbar.on { display: block; }
body:not(.dev-pad) .pad-hintbar { display: none; }
.pad-hotlabel { position: fixed; transform: translateX(-50%); z-index: 60; background: rgba(8,10,13,.9); border: 1px solid var(--amber-dim); padding: 3px 10px; font-family: var(--head);
  letter-spacing: .06em; font-size: 13px; color: var(--ink); border-radius: 3px; pointer-events: none; opacity: 0; transition: opacity .2s; white-space: nowrap; }
.pad-hotlabel.on { opacity: 1; }
.pad-osk .panel { width: min(760px, 94vw); }
.osk-field { font-family: var(--type); font-size: 26px; background: #0b0e11; border: 1px solid var(--line); padding: 10px 14px; min-height: 52px; margin-bottom: 14px; letter-spacing: .04em; }
.osk-field .caret { display: inline-block; width: 2px; height: 26px; background: var(--amber); vertical-align: -4px; margin-left: 2px; animation: oskblink 1s steps(1) infinite; }
@keyframes oskblink { 50% { opacity: 0 } }
.osk-row { display: flex; gap: 6px; justify-content: center; margin: 6px 0; }
.osk-row .btn { min-width: 52px; padding: 10px 0; font-size: 17px; text-transform: none; }
.osk-row .btn.wide { min-width: 200px; }
.osk-row:last-child .btn:not(.wide) { padding: 10px 14px; font-size: 14px; text-transform: uppercase; }
.osk-hint { margin-top: 14px; font-family: var(--head); font-size: 12px; letter-spacing: .08em; text-transform: uppercase; color: var(--ink-faint); text-align: center; }
`;
  document.head.appendChild(st);
}
