/** DOM overlay for in-engine cutscenes: letterbox bars, subtitles, fades, title and document cards. */
import { typeTick } from './uisound';
import { pt } from './glyphs';
import { clean } from '../core/profanity';

const CSS = `
.scn { position: absolute; inset: 0; pointer-events: none; z-index: 40; }
.scn .bar { position: absolute; left: 0; right: 0; height: 0; background: #020304; transition: height .7s cubic-bezier(.4,0,.2,1); }
.scn .bar.top { top: 0; } .scn .bar.bot { bottom: 0; }
.scn.bars .bar { height: 11vh; }
.scn .fade { position: absolute; inset: 0; background: #000; opacity: 0; transition-property: opacity; transition-timing-function: linear; }
.scn .sub { position: absolute; left: 50%; bottom: 3.2vh; transform: translateX(-50%); width: min(1100px, 86vw); text-align: center; min-height: 4.6vh;
  font-family: var(--body); font-size: clamp(17px, 1.45vw, 23px); line-height: 1.45; color: #efe8d6; text-shadow: 0 2px 6px #000; opacity: 0; transition: opacity .25s; }
.scn .sub.on { opacity: 1; }
.scn .sub b { display: block; font-family: var(--head); font-weight: 500; letter-spacing: .22em; text-transform: uppercase; color: var(--amber); font-size: 13px; margin-bottom: 4px; }
.scn .sub.narr { font-family: var(--type); color: #cfc8b6; font-style: normal; }
.scn .ttl { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; opacity: 0; transition: opacity .8s; }
.scn .ttl.on { opacity: 1; }
.scn .ttl h2 { font-family: var(--head); font-weight: 500; letter-spacing: .35em; text-transform: uppercase; color: var(--amber); font-size: 22px; margin: 0; }
.scn .ttl div { font-family: var(--type); color: var(--ink-dim); font-size: 17px; margin-top: 10px; }
.scn .doc { position: absolute; left: 50%; top: 46%; transform: translate(-50%, -50%) rotate(-1.2deg); width: min(560px, 80vw); padding: 26px 34px 30px;
  background: #d9ccae; color: #2a2116; box-shadow: 0 30px 80px rgba(0,0,0,.75), inset 0 0 60px rgba(120,90,40,.35); opacity: 0; transition: opacity .5s; }
.scn .doc.on { opacity: 1; }
.scn .doc h3 { margin: 0 0 14px; font-family: var(--head); font-weight: 500; letter-spacing: .2em; font-size: 13px; text-transform: uppercase; color: #6b5a3e; border-bottom: 1px solid #a8977a; padding-bottom: 8px; }
.scn .doc p { font-family: 'Segoe Script', 'Bradley Hand', 'Comic Sans MS', cursive; font-size: 19px; line-height: 1.5; margin: 6px 0; opacity: 0; animation: fadein .9s forwards; }
.scn .doc p.pencil { color: #6d6a66; font-style: italic; }
.scn .doc p.gap { font-family: var(--type); font-size: 14px; color: #7a6a52; text-align: center; }
.scn .skip { position: absolute; right: 22px; bottom: calc(11vh + 10px); font-family: var(--head); letter-spacing: .18em; text-transform: uppercase; font-size: 11px; color: rgba(236,228,210,.38); opacity: 0; transition: opacity .6s; }
.scn.bars .skip.can { opacity: 1; }
body.cinematic .hud > * { opacity: 0 !important; transition: opacity .4s; }
.scn .alarm { position: absolute; inset: 0; opacity: 0; background: radial-gradient(ellipse at center, transparent 45%, rgba(210,24,18,.55)); }
.scn .alarm.on { animation: scnAlarm .9s ease-in-out infinite; }
@keyframes scnAlarm { 0%,100% { opacity: .15 } 50% { opacity: .9 } }
`;

let styled = false;
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');

export class SceneUI {
  private root: HTMLElement | null = null;
  private fadeEl!: HTMLElement; private subEl!: HTMLElement; private ttlEl!: HTMLElement; private docEl!: HTMLElement; private skipEl!: HTMLElement;
  private typer = 0;
  private fadeLevel = 0;

  private ensure() {
    if (this.root && this.root.isConnected) return this.root;
    if (!styled) { const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st); styled = true; }
    const r = document.createElement('div'); r.className = 'scn';
    r.innerHTML = '<div class="alarm"></div><div class="bar top"></div><div class="bar bot"></div><div class="fade"></div><div class="ttl"></div><div class="doc"></div><div class="sub"></div><div class="skip">' + pt('Space · skip &nbsp; E · next line', '{square} skip &nbsp; {cross} next line') + '</div>';
    (document.getElementById('ui') || document.body).appendChild(r);
    this.root = r;
    this.fadeEl = r.querySelector('.fade')!; this.subEl = r.querySelector('.sub')!; this.ttlEl = r.querySelector('.ttl')!; this.docEl = r.querySelector('.doc')!; this.skipEl = r.querySelector('.skip')!;
    this.fadeEl.style.opacity = String(this.fadeLevel);
    return r;
  }

  open(skippable: boolean) {
    this.ensure();
    this.skipEl.classList.toggle('can', skippable);
    document.body.classList.add('cinematic');
  }

  close(keepBlack: boolean) {
    document.body.classList.remove('cinematic');
    if (!this.root) return;
    clearInterval(this.typer);
    this.root.classList.remove('bars');
    this.root.querySelector('.alarm')?.classList.remove('on');
    this.subEl.classList.remove('on'); this.ttlEl.classList.remove('on'); this.docEl.classList.remove('on');
    if (keepBlack) { this.root.remove(); this.root = null; this.fadeLevel = 0; return; }
    this.fade(0, 0.6);
    const r = this.root;
    setTimeout(() => { if (this.root === r && !document.body.classList.contains('cinematic')) { r.remove(); this.root = null; } }, 900);
  }

  alarm(on: boolean) { this.ensure().querySelector('.alarm')!.classList.toggle('on', on); }

  bars(on: boolean) { this.ensure().classList.toggle('bars', on); }

  fade(to: number, secs: number) {
    this.ensure();
    this.fadeLevel = to;
    this.fadeEl.style.transitionDuration = `${secs}s`;
    // force style flush so 0-second fades apply instantly
    void this.fadeEl.offsetWidth;
    this.fadeEl.style.opacity = String(to);
  }

  say(name: string, text: string) {
    text = clean(text);
    this.ensure();
    clearInterval(this.typer);
    this.ttlEl.classList.remove('on'); this.docEl.classList.remove('on');
    if (!text) { this.subEl.classList.remove('on'); return; }
    this.subEl.classList.toggle('narr', !name);
    this.subEl.classList.add('on');
    const head = name ? `<b>${esc(name)}</b>` : '';
    let i = 0;
    const tick = () => { i = Math.min(text.length, i + 2); this.subEl.innerHTML = head + esc(text.slice(0, i)); typeTick(text, i); if (i >= text.length) clearInterval(this.typer); };
    tick();
    this.typer = window.setInterval(tick, 18);
  }

  title(text: string, sub?: string) {
    this.ensure();
    this.subEl.classList.remove('on');
    this.ttlEl.innerHTML = `<h2>${esc(clean(text))}</h2>${sub ? `<div>${esc(clean(sub))}</div>` : ''}`;
    void this.ttlEl.offsetWidth;
    this.ttlEl.classList.add('on');
  }

  doc(title: string, lines: string[]) {
    this.ensure();
    this.subEl.classList.remove('on'); this.ttlEl.classList.remove('on');
    this.docEl.innerHTML = `<h3>${esc(title)}</h3>` + lines.map((l, k) => {
      const cls = l.startsWith('~') ? 'pencil' : l.startsWith('…') ? 'gap' : '';
      return `<p class="${cls}" style="animation-delay:${0.3 + k * 0.9}s">${esc(l.replace(/^~/, ''))}</p>`;
    }).join('');
    void this.docEl.offsetWidth;
    this.docEl.classList.add('on');
  }
}
