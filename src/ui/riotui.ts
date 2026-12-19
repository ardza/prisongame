// Greywater — riot HUD (options banner, lockdown notice, tension hint), the tear-gas blur and
// the prison-wallet section of the inventory. Hooks: riotHud(hud, g) from HUD.update,
// keisterSection(...) from HUD.inventory.
import type { Game } from '../game/game';
import { ITEMS } from '../data/items';
import { el, fmtTime } from '../core/util';
import { itemIcon } from './icons';
import { KEISTERABLE, freshWord, freshColor } from '../game/keister';

const CSS = `
.riot-hud { position:absolute; top:54px; left:50%; transform:translateX(-50%); z-index:6; pointer-events:none; display:flex; flex-direction:column; align-items:center; gap:6px; font-family:Oswald, sans-serif; }
.riot-hud .rb { background:rgba(24,8,6,0.86); border:1px solid #b8322a; border-left:4px solid #e0442a; padding:8px 14px 9px; min-width:340px; max-width:520px; color:#f1e6d8; box-shadow:0 4px 18px rgba(0,0,0,0.5); }
.riot-hud .rb h4 { margin:0 0 4px; font-size:17px; letter-spacing:2px; color:#ff6a3c; animation: rtPulse 1s ease-in-out infinite; }
.riot-hud .rb.lock { border-color:#4a6a8a; border-left-color:#7aa6d6; background:rgba(8,14,24,0.86); }
.riot-hud .rb.lock h4 { color:#9cc6f0; animation:none; }
.riot-hud .rb div { font-size:13px; line-height:1.45; color:#e4d8c8; font-family: 'Source Sans 3', sans-serif; }
.riot-hud .rb div b { color:#ffd36b; font-weight:600; }
.riot-hud .rb div.ok { color:#8fd18a; }
.riot-hud .rb div.dim { color:#a99c8c; }
.riot-hud .tens { font-family:'Source Sans 3', sans-serif; font-style:italic; font-size:13px; color:#e0a07a; background:rgba(20,10,6,0.55); padding:3px 10px; border-radius:3px; }
.kwallet { position:absolute; bottom:86px; left:50%; transform:translateX(-50%); font:12px 'Source Sans 3', sans-serif; color:#d8cdbd; background:rgba(14,12,10,0.72); padding:3px 9px; border-radius:3px; pointer-events:none; z-index:5; white-space:nowrap; }
.kwallet i { font-style:normal; font-weight:700; }
.gasblur { position:fixed; inset:0; pointer-events:none; z-index:4; backdrop-filter: blur(5px) saturate(0.7); -webkit-backdrop-filter: blur(5px);
  -webkit-mask-image: radial-gradient(ellipse at center, transparent 38%, black 78%); mask-image: radial-gradient(ellipse at center, transparent 38%, black 78%); opacity:0; }
.kw-box { margin-top:14px; padding:10px 12px; border:1px dashed rgba(200,170,120,0.45); border-radius:4px; background:rgba(40,30,20,0.25); }
.kw-box h3 { margin:0 0 6px !important; }
.kw-row { display:flex; align-items:center; gap:10px; }
.kw-row img { width:34px; height:34px; image-rendering:pixelated; }
.kw-bar { height:6px; width:130px; background:rgba(255,255,255,0.12); border-radius:3px; overflow:hidden; margin-top:3px; }
.kw-bar i { display:block; height:100%; }
@keyframes rtPulse { 0%,100% { opacity:1 } 50% { opacity:.55 } }
`;
let styled = false;
function ensureCss() { if (styled) return; styled = true; const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st); }

const st = new WeakMap<object, { root: HTMLElement; wallet: HTMLElement; blur: HTMLElement; t: number; last: string; lastW: string }>();

export function riotHud(hud: { hud: HTMLElement }, g: Game) {
  ensureCss();
  let s = st.get(hud);
  if (!s) {
    const root = el('div', 'riot-hud'), wallet = el('div', 'kwallet'), blur = el('div', 'gasblur');
    hud.hud.append(root, wallet); document.body.appendChild(blur);
    s = { root, wallet, blur, t: 0, last: '', lastW: '' };
    st.set(hud, s);
  }
  const R = g.riot;
  s.blur.style.opacity = String(Math.min(1, R.gasI * 1.2));
  const now = performance.now();
  if (now - s.t < 200) return;
  s.t = now;
  let h = '';
  const c = R.cur;
  if (c) {
    const pl = g.player, inCell = g.inOwnCell(pl);
    const lines: string[] = [];
    lines.push(inCell ? '<div class="ok">✓ In your cell. Stay put and none of this is on you.</div>' : '<div>Your cell is the safe choice. <b>Hiding costs nothing.</b></div>');
    const v = c.victim;
    if (v && v.announced) {
      const where = v.nurse ? 'Infirmary' : 'Yard';
      lines.push(v.saved ? `<div class="ok">✓ ${v.nurse ? 'Okafor' : v.p.name} is safe. Sentence credit coming.</div>` : v.lost ? `<div class="dim">${v.nurse ? 'Okafor' : v.p.name} — too late.${v.nurse ? '' : ' His keys are still on his belt.'}</div>` : `<div>Protect <b>${v.nurse ? 'Nurse Okafor' : v.p.name}</b> (${where}) — stand by them or drop their attackers: <b>−4 days</b>.</div>`);
    }
    lines.push('<div>Loot the canteen, kitchen and pill cabinet — rare stock, more heat.</div>');
    if (c.kind === 'prison' && c.gateOpen) lines.push('<div>Run: the <b>yard gate</b> is down. The west delivery gate takes a staff key.</div>');
    lines.push(`<div>Fight: ${c.kind === 'gang' ? 'stand with your crew for respect' : 'respect from the yard'} — and heat if they ID you.</div>`);
    lines.push(c.phase === 'riot' ? `<div class="dim">Riot team deploying in ${Math.max(0, Math.ceil((c.kind === 'prison' ? 28 : 24) - c.t))}s.</div>` : '<div class="dim">Riot team sweeping. Anyone outside a cell gets zip-tied.</div>');
    h = `<div class="rb"><h4>${c.kind === 'prison' ? 'RIOT' : 'GANG RIOT'}</h4>${lines.join('')}</div>`;
  } else if (R.locked()) {
    const a = R.s.aft!;
    const dayN = Math.floor(a.until / 1440) + (g.day - Math.floor(g.time / 1440));
    h = `<div class="rb lock"><h4>LOCKDOWN</h4><div>Lifts Day ${dayN}, ${fmtTime(a.until)}. Meals through the slot. No yard, no shifts — and no strike against you for it.</div><div class="dim">Sleep it off in your bunk.</div></div>`;
  } else {
    const w = R.tensionWord();
    if (w) h = `<div class="tens">${w}</div>`;
  }
  if (h !== s.last) { s.last = h; s.root.innerHTML = h; }
  // the prison wallet
  const k = R.keister.s;
  const wtxt = k.item ? `Prison wallet: <i>${ITEMS[k.item].name}</i> · <i style="color:${freshColor(k.fresh)}">${Math.round(k.fresh)}% ${freshWord(k.fresh).toLowerCase()}</i>${R.keister.waddling() ? ' · waddling' : ''}` : '';
  if (wtxt !== s.lastW) { s.lastW = wtxt; s.wallet.innerHTML = wtxt; s.wallet.style.display = wtxt ? '' : 'none'; }
}

/** Inventory section: the prison wallet slot, plus "Keister it" for the selected item. */
export function keisterSection(g: Game, col: HTMLElement, sel: string | null, rerender: () => void, close: () => void) {
  ensureCss();
  const K = g.riot.keister, k = K.s;
  const box = el('div', 'kw-box');
  box.appendChild(el('h3', '', 'Prison Wallet'));
  if (sel && K.s.tags[sel] !== undefined) {
    const d = col.querySelector('.desc');
    if (d) d.insertAdjacentHTML('beforeend', K.tagText(sel));
  }
  if (k.item) {
    const f = Math.round(k.fresh);
    const row = el('div', 'kw-row');
    row.innerHTML = `<img src="${itemIcon(k.item)}"><div><b>${ITEMS[k.item].name}</b><div style="font-size:12px;color:${freshColor(f)}">${f}% fresh · ${freshWord(f)}</div><div class="kw-bar"><i style="width:${f}%;background:${freshColor(f)}"></i></div></div>`;
    const b = el('button', 'btn', 'Retrieve it') as HTMLButtonElement;
    b.onclick = () => { close(); K.retrieve(); };
    row.appendChild(b);
    box.appendChild(row);
    box.appendChild(el('div', 'desc', '<i>Invisible to frisks and cell tosses. A strip search might find it. It gets less fresh every hour, and so do you.</i>'));
  } else {
    const can = sel && KEISTERABLE.has(sel);
    box.appendChild(el('div', 'desc', sel
      ? (can ? `<i>${ITEMS[sel].name} would fit. You wish it wouldn't.</i>` : `<i>${K.why(sel)}</i>`)
      : '<i>Empty. One small item — cigarettes, pills, a lockpick, a key copy — can go where no frisk will ever look.</i>'));
    if (sel && can) {
      const b = el('button', 'btn primary', 'Keister it') as HTMLButtonElement;
      b.title = 'Takes a few seconds. Not with a guard watching.';
      b.onclick = () => { close(); K.hide(sel); };
      box.appendChild(b);
    }
  }
  col.appendChild(box);
  void rerender;
}
