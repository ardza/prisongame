import { el, fmtTime, clamp } from '../core/util';
import { clean } from '../core/profanity';
import { cue, cuedRecently, typeTick } from './uisound';
import type { Game, UIHooks, Notice } from '../game/game';
import type { Person } from '../game/person';
import { ITEMS, RECIPES, BACKSTORIES } from '../data/items';
import { FACTIONS } from '../data/factions';
import { DIALOGUE, DNode, DOpt } from '../data/dialogue';
import { CHAPTERS, PLANS, DAYS } from '../data/story';
import { NAMED } from '../data/characters';
import { drawPortrait } from '../render/people';
import { itemIcon, cashIcon, itemCategory } from './icons';
import { latestSave, slotPicker, describe, SlotId } from '../game/saves';
import { padConfirm } from './padnav';
import { MAP_W, MAP_H, T, TILE } from '../world/map';
import { FLOOR_COLORS } from '../render/textures';
import { fxFrame, renderFactionsTab, shopPacksButton } from './factionsui';
import { controlsHint, glyph, pt } from './glyphs';
import { riotHud, keisterSection } from './riotui';
import { renderRespectTab, yardFrame } from './hoopsui';

const SHOPS: Record<string, { title: string; items: { id: string; price: number; need?: (g: Game) => boolean }[]; buys?: boolean }> = {
  wrench: { title: 'Wrench\'s Workshop Stock', items: [
    { id: 'tape', price: 15 }, { id: 'wire', price: 10 }, { id: 'scrap', price: 12 }, { id: 'coffee', price: 6 }, { id: 'toothbrush', price: 4 },
    { id: 'file', price: 35, need: (g) => g.relOf('wrench') >= 10 }, { id: 'pliers', price: 40, need: (g) => g.relOf('wrench') >= 15 }] },
  viktor: { title: 'Viktor\'s Under-the-Counter', buys: true, items: [
    { id: 'cigs', price: 15 }, { id: 'chocolate', price: 8 }, { id: 'coffee', price: 6 }, { id: 'meds', price: 25 }, { id: 'paint', price: 10 },
    { id: 'uniform', price: 150, need: (g) => g.relOf('viktor') >= 20 }, { id: 'lockpick', price: 60, need: (g) => g.relOf('viktor') >= 10 }] },
};

export class HUD implements UIHooks {
  root: HTMLElement; hud: HTMLElement;
  clock = el('div', 'clock'); vitals = el('div', 'vitals'); objectives = el('div', 'objectives');
  hotbar = el('div', 'hotbar'); prompt = el('div', 'prompt hidden'); notes = el('div', 'notes');
  busyEl = el('div', 'busy hidden'); keys = el('div', 'keys'); heat = el('div', 'heat'); sleepfx = el('div', 'sleepfx hidden', 'Sleeping…');
  modal: HTMLElement | null = null;
  game!: Game;
  onQuit: () => void = () => {};
  onLoad: (slot: SlotId) => void = () => {};
  private lastHot = '';
  missionsOpen = false;
  private lastGoal = '';
  private goalFlash = 0;
  private busyTimer = 0;
  private dlgKeys: ((k: string) => void) | null = null;
  /** Seconds of play left before the controls line fades (day 1 keeps it up regardless; the pause menu shows its own copy). */
  private keysLeft = 60;
  private lastUpd = performance.now();

  constructor(root: HTMLElement) {
    this.root = root;
    document.documentElement.style.setProperty('--cash-ico', `url(${cashIcon()})`);
    this.hud = el('div', 'hud');
    this.keys.innerHTML = controlsHint();
    this.objectives.classList.add('clickable');
    this.hotbar.classList.add('clickable'); // click a slot to use it, right-click to drop it
    this.objectives.addEventListener('click', () => this.toggleMissions());
    this.hud.append(this.sleepfx, this.vitals, this.objectives, this.heat, this.hotbar, this.prompt, this.notes, this.busyEl, this.keys);
    root.appendChild(this.hud);
    window.addEventListener('keydown', (e) => { if (this.dlgKeys) this.dlgKeys(e.key); });
  }
  destroy() { this.hud.remove(); this.closeModal(); }

  // ───────── per-frame ─────────
  update(g: Game) {
    const t = g.time % 1440;
    const p = g.period;
    const pct = ((t - p.from) / (p.to - p.from)) * 100;
    const lowc = (v: number, c: string) => (v < 25 ? '#d4503f' : c);
    const sent = g.sentence > 0 ? `${g.sentence}d left` : 'Release due';
    this.vitals.innerHTML = `<div class="hrow"><div class="time">${fmtTime(t)}</div><div class="when"><div class="day">${DAYS[g.day % 7].slice(0, 3)} · Day ${g.day}</div><div class="period">${p.name}</div></div></div><div class="pbar"><i style="width:${pct}%"></i></div>${(() => { const r = g.roomOf(g.player); const restricted = !!(r as any)?.restricted; return r ? `<div class="where${restricted ? ' off' : ''}">${r.name}${restricted ? ' · off-limits' : ''}</div>` : ''; })()}`
      + `<div class="dials">${dial('Health', g.player.hp, lowc(g.player.hp, '#c75b5b'), ICON.health)}${dial('Hunger', g.needs.hunger, lowc(g.needs.hunger, '#d9a24a'), ICON.hunger)}${dial('Energy', g.needs.energy, lowc(g.needs.energy, '#6fa6c9'), ICON.energy)}${dial('Hygiene', g.needs.hygiene, lowc(g.needs.hygiene, '#7fbfb0'), ICON.hygiene)}${dial('Mood', g.needs.mood, lowc(g.needs.mood, '#b38fd6'), ICON.mood)}</div>`
      + `<div class="money"><span><i class="cash-ico"></i>$${g.money}</span><span class="stats">${sent} · ${pt('<kbd>C</kbd>', '{create}')} file</span></div>`;
    this.heat.innerHTML = g.heat > 1 ? `<span style="color:${g.heat > 50 ? '#d4503f' : '#e0a43a'}">Guard heat</span><div class="tr"><i style="width:${g.heat}%"></i></div>` : '';
    // objectives
    const ch = CHAPTERS.find((c) => c.n === g.flags.ch)!;
    let oh = `<div class="ch">Chapter ${ch.n} · ${ch.title}</div>`;
    for (const o of ch.objectives) {
      if (o.hidden && o.hidden(g)) continue;
      const done = o.done(g);
      const txt = typeof o.text === 'function' ? o.text(g) : o.text;
      oh += `<div class="obj ${done ? 'done' : ''} ${o.optional ? 'opt' : ''}">${txt}</div>`;
    }
    if (g.flags.ch === 5 && g.flags.letter_given) oh += `<div class="obj">Day ${g.flags.letter_day + 2}, 08:00 — word from the mainland</div>`;
    const tg = g.guide.target;
    if (tg) oh += `<div class="goal ${tg.kind}"><span>➜ ${tg.label}</span>${tg.hint ? `<small>${tg.hint}</small>` : ''}</div>`;
    // good-behaviour checklist for today — the slow road out is always on screen
    const L = g.dayLog, tt = g.time % 1440, ck = (ok: boolean, due: boolean, s: string) => `<i class="${ok ? 'ok' : due ? 'miss' : ''}">${ok ? '✓' : due ? '✗' : '○'} ${s}</i>`;
    oh += `<div class="today"><b>Good day</b>${ck(L.morning, tt > 395, 'count')}${g.player.job ? ck(L.worked, tt >= 720, 'shift') : ''}${ck(L.clean, !L.clean, 'clean')}${ck(L.evening, false, 'count')}</div>`;
    if (g.flags.ch === 1 && g.day === 1) oh += `<div class="obj opt">You can also just serve your time — each good day takes 3 days off your sentence.</div>`;
    // collapsed by default: a small MISSIONS bar. A new goal flashes on the bar for a few seconds.
    const goalTxt = tg ? tg.label : '';
    if (goalTxt && goalTxt !== this.lastGoal) this.goalFlash = performance.now() + 6000;
    this.lastGoal = goalTxt;
    const bar = `<div class="mbar"><b>Missions</b>${!this.missionsOpen && this.goalFlash > performance.now() && goalTxt ? `<span class="mnew">➜ ${goalTxt}</span>` : ''}<span class="mkey">${pt('<kbd>O</kbd>', '{ddown}')} ${this.missionsOpen ? '▴' : '▾'}</span></div>`;
    const full = bar + (this.missionsOpen ? `<div class="mlist">${oh}</div>` : '');
    this.objectives.classList.toggle('open', this.missionsOpen);
    this.objectives.classList.toggle('flash', !this.missionsOpen && this.goalFlash > performance.now());
    if (this.objectives.innerHTML !== full) this.objectives.innerHTML = full;
    // hotbar
    const key = g.inv.join(',') + g.disguised;
    if (key !== this.lastHot) {
      this.lastHot = key;
      this.hotbar.innerHTML = '';
      g.inv.forEach((id, i) => {
        const s = el('div', 'slot' + (id && ITEMS[id].contraband ? ' contra' : '') + (id === 'uniform' && g.disguised ? ' worn' : ''));
        s.innerHTML = `<span class="k">${i + 1}</span>` + (id ? `<img src="${itemIcon(id)}" title="${ITEMS[id].name} (click: use · right-click: drop)">` : '');
        if (id) { s.onclick = () => g.useSlot(i); s.oncontextmenu = (e) => { e.preventDefault(); g.dropSlot(i); }; }
        this.hotbar.appendChild(s);
      });
    }
    // prompt
    const it = g.computeInteract();
    if (it && !this.modal) { this.prompt.classList.remove('hidden'); this.prompt.innerHTML = `${glyph('interact')}${it.label}`; }
    else this.prompt.classList.add('hidden');
    this.sleepfx.classList.toggle('hidden', !g.player.sleeping);
    // controls line: up all of day 1 and for the first minute after a load, then out of the way
    const now = performance.now();
    if (!g.inMenu && !g.paused && !g.scene.active) this.keysLeft -= Math.min(0.25, (now - this.lastUpd) / 1000);
    this.lastUpd = now;
    this.keys.classList.toggle('faded', g.day > 1 && this.keysLeft <= 0);
    fxFrame(this, g);
    riotHud(this, g);
    yardFrame(this, g);
  }

  toggleMissions() { this.missionsOpen = !this.missionsOpen; }

  // ───────── hooks ─────────
  notify(msg: string, kind: Notice = 'info') {
    msg = clean(msg);
    const tip = msg.startsWith('Tip: ');
    if (!cuedRecently()) cue(kind === 'warn' ? 'error' : kind);
    const n = el('div', `note ${kind}${tip ? ' tip' : ''}`, tip ? `<b>TIP</b>${msg.slice(5)}` : msg);
    // the same line twice in a row (e.g. two quick period changes) just refreshes the old one
    const last = this.notes.lastElementChild as HTMLElement | null;
    if (last && last.innerHTML === n.innerHTML && !last.classList.contains('fade')) last.remove();
    this.notes.appendChild(n);
    while (this.notes.children.length > 6) this.notes.firstChild!.remove();
    const life = tip ? 11000 : 5200;
    setTimeout(() => n.classList.add('fade'), life);
    setTimeout(() => n.remove(), life + 800);
  }

  busy(label: string, secs: number, done: () => void) {
    this.busyEl.classList.remove('hidden');
    const start = performance.now();
    const tick = () => {
      const f = (performance.now() - start) / (secs * 1000);
      this.busyEl.innerHTML = `${label}<div class="tr"><i style="width:${Math.min(100, f * 100)}%"></i></div>`;
      if (f >= 1) { this.busyEl.classList.add('hidden'); done(); return; }
      if (this.game.paused || this.game.inMenu) { this.busyEl.classList.add('hidden'); this.game.busyT = 0; this.game.warp = 1; return; }
      this.busyTimer = requestAnimationFrame(tick);
    };
    cancelAnimationFrame(this.busyTimer);
    tick();
  }

  onClose: () => void = () => {};
  private modalSfx: 'panel' | 'pause' | null = null;
  closeModal() {
    if (this.modal && this.modalSfx) { cue(this.modalSfx === 'pause' ? 'pauseOut' : 'close'); }
    this.modalSfx = null;
    if (this.modal) { this.modal.remove(); this.modal = null; this.onClose(); } this.dlgKeys = null; if (this.game) this.game.inMenu = false; }
  private openModal(node: HTMLElement, back = true, sound: 'panel' | 'pause' | null = null) {
    this.modalSfx = null; // replacing a modal is not a close
    this.closeModal();
    if (sound) { cue(sound === 'pause' ? 'pauseIn' : 'open'); this.modalSfx = sound; }
    const wrap = back ? el('div', 'modal-back') : el('div', '');
    if (!back) wrap.style.cssText = 'position:absolute;inset:0;';
    wrap.appendChild(node);
    if (back) wrap.addEventListener('mousedown', (e) => { if (e.target === wrap) this.closeModal(); });
    this.root.appendChild(wrap);
    this.modal = wrap; this.game.inMenu = true;
    return wrap;
  }

  // ───────── dialogue ─────────
  dialogue(g: Game, npc: Person, treeKey: string | null) {
    const box = el('div', 'dlg');
    const pc = document.createElement('canvas'); pc.width = 340; pc.height = 340;
    const body = el('div', 'body');
    box.append(pc, body);
    const wrap = this.openModal(box, false);
    wrap.style.background = 'linear-gradient(transparent 50%, rgba(0,0,0,.55))';
    const named = NAMED.find((n) => n.key === npc.key);
    const title = named ? named.title : npc.kind === 'guard' ? 'Corrections Officer' : npc.kind === 'inmate' ? `Inmate #${npc.ap.number || ''}` : '';
    const nm = npc.nick ? `${npc.name.split(' ')[0]} "${npc.nick}" ${npc.name.split(' ').slice(1).join(' ')}` : npc.name;
    const show = (node: DNode) => {
      node.do?.(g);
      drawPortrait(pc.getContext('2d')!, npc.ap, 340, node.mood || 'neutral');
      const text = clean(typeof node.text === 'function' ? node.text(g) : node.text);
      body.innerHTML = `<div class="who">${nm}<small>${title}</small></div>`;
      const tx = el('div', 'txt'); body.appendChild(tx);
      let i = 0; const typer = setInterval(() => { i += 2; tx.textContent = text.slice(0, i); typeTick(text, i); if (i >= text.length) clearInterval(typer); }, 12);
      tx.onclick = () => { i = text.length; tx.textContent = text; clearInterval(typer); };
      const opts = el('div', 'opts'); body.appendChild(opts);
      const list = (node.options || [{ text: 'Leave.', next: null }]).filter((o) => !o.if || o.if(g));
      const choose = (o: DOpt) => {
        clearInterval(typer);
        o.do?.(g);
        let next = o.next;
        if (o.check) { const v = g.stats[o.check.stat]; const pass = v + Math.random() * 20 >= o.check.dc; next = pass ? o.check.pass : o.check.fail; if (o.check.stat === 'cha') g.trainCha(pass ? 1 : 0.5); }
        if (!next || !tree) { this.closeModal(); return; }
        show(tree.nodes[next]);
      };
      list.forEach((o, k) => {
        const b = el('button', 'opt');
        const label = clean(typeof o.text === 'function' ? o.text(g) : o.text);
        b.innerHTML = `<b>${k + 1}</b>${label}${o.check ? `<span class="chk">[${o.check.stat.toUpperCase()} check]</span>` : ''}`;
        b.onclick = () => choose(o);
        opts.appendChild(b);
      });
      this.dlgKeys = (key) => { const n = parseInt(key); if (n >= 1 && n <= list.length) choose(list[n - 1]); if (key === 'Escape') this.closeModal(); };
    };
    const tree = treeKey ? DIALOGUE[treeKey] : null;
    if (tree) show(tree.nodes[tree.start(g)]);
    else show({ text: g.generic(npc), mood: npc.kind === 'guard' ? 'angry' : 'neutral', options: [{ text: 'Leave.', next: null }] });
  }

  // ───────── cards / chapter / ending ─────────
  card(title: string, lines: string[], onDone?: () => void) {
    const c = el('div', 'card');
    c.innerHTML = `<h1>${clean(title)}</h1>` + lines.map((l, i) => `<p style="animation-delay:${0.3 + i * 1.1}s">${clean(l)}</p>`).join('') + `<div class="cont">${pt('Click to continue', '{cross} Continue')}</div>`;
    const wrap = this.openModal(c, false);
    const done = () => { if (this.modal === wrap) this.closeModal(); onDone?.(); };
    setTimeout(() => c.addEventListener('click', done), 600);
    this.dlgKeys = (k) => { if (k === 'Enter' || k === ' ' || k === 'e') done(); };
  }
  chapter(n: number, title: string, subtitle: string) {
    const c = el('div', 'chapter', `<div class="n">Chapter ${['', 'One', 'Two', 'Three', 'Four', 'Five'][n]}</div><div class="t">${clean(title)}</div><div class="s">${clean(subtitle)}</div>`);
    this.root.appendChild(c);
    setTimeout(() => c.remove(), 4700);
    this.game.autosave(`Chapter ${n} begins`);
  }
  ending(g: Game, id: string) {
    const e = g.endingData(id);
    const c = el('div', 'ending');
    const paras = e.text(g).filter(Boolean).map((p) => clean(p));
    c.innerHTML = `<div class="in"><div class="lbl">${['timeserved', 'daylight'].includes(id) ? 'Released' : 'Escaped'}</div><h1>${e.title}</h1>${paras.map((p, i) => `<p style="animation-delay:${0.5 + i * 1.4}s">${p}</p>`).join('')}
      <div class="tally"><div><b>${g.day}</b>Days inside</div><div><b>${g.infractions}</b>Infractions</div><div><b>$${g.money}</b>Commissary</div><div><b>${Object.values(g.rels).filter((v) => v >= 25).length}</b>Real friends</div></div>
      <button class="btn primary" id="endbtn">Return to Main Menu</button></div>`;
    this.closeModal();
    this.root.appendChild(c);
    c.querySelector('#endbtn')!.addEventListener('click', () => { c.remove(); this.onQuit(); });
  }
  gameOver(g: Game, cause: string) {
    this.closeModal();
    const last = latestSave();
    const c = el('div', 'ending gameover');
    c.innerHTML = `<div class="in"><div class="lbl">Inmate ${g.profile.name} · Deceased</div><h1>You Died</h1>
      <p style="animation-delay:.6s">Cause of death: ${clean(cause)}.</p>
      <p style="animation-delay:1.8s">Greywater logs it as an "in-custody incident." Nobody is disciplined. The bunk is reassigned by Thursday.</p>
      <div class="tally"><div><b>${g.day}</b>Days inside</div><div><b>${g.infractions}</b>Infractions</div><div><b>${Math.max(0, g.sentence)}</b>Days left on sentence</div></div>
      <div class="go-btns">
        <button class="btn primary" id="go-last" ${last ? '' : 'disabled'}>Load last save${last ? `<small>${describe(last)}</small>` : ''}</button>
        <button class="btn" id="go-load" ${last ? '' : 'disabled'}>Load game…</button>
        <button class="btn" id="go-menu">Main menu</button>
      </div></div>`;
    this.root.appendChild(c);
    c.querySelector('#go-last')!.addEventListener('click', () => { if (last) { c.remove(); this.onLoad(last.slot); } });
    c.querySelector('#go-load')!.addEventListener('click', () => slotPicker(this.root, 'load', (s) => { c.remove(); this.onLoad(s); }, () => {}, async () => true));
    c.querySelector('#go-menu')!.addEventListener('click', () => { c.remove(); this.onQuit(); });
  }
  choice(title: string, options: { text: string; do: () => void }[]) {
    const p = el('div', 'panel'); p.style.minWidth = '320px';
    p.appendChild(el('h2', '', clean(title)));
    for (const o of options) { const b = el('button', 'btn', clean(o.text)); b.style.cssText = 'display:block;width:100%;margin:6px 0'; b.onclick = () => { this.closeModal(); o.do(); }; p.appendChild(b); }
    this.openModal(p);
  }

  // ───────── shop / stash ─────────
  shop(g: Game, key: string) {
    const s = SHOPS[key];
    const p = el('div', 'panel big'); p.style.height = 'auto'; p.style.maxHeight = '86vh'; p.style.width = 'min(720px,94vw)';
    const render = () => {
      p.innerHTML = `<button class="close-x">✕</button><h2>${s.title}</h2><div class="cr-sub">You have <b style="color:var(--amber)">$${g.money}</b></div>`;
      p.querySelector('.close-x')!.addEventListener('click', () => this.closeModal());
      const c = el('div', 'content');
      c.appendChild(el('h3', '', 'Buy'));
      for (const it of s.items) {
        const d = ITEMS[it.id];
        const locked = it.need && !it.need(g);
        const price = Math.round(it.price * (g.profile.backstory === 'grifter' ? 0.85 : 1));
        const row = el('div', 'shop-row');
        row.innerHTML = `<img src="${itemIcon(it.id)}"><div><b>${d.name}</b>${d.contraband ? ' <span style="color:var(--red);font-size:12px">CONTRABAND</span>' : ''}<div class="desc" style="min-height:0">${locked ? 'Not yet. Get to know them better.' : d.desc}</div></div><span class="price">$${price}</span>`;
        const b = el('button', 'btn', 'Buy') as HTMLButtonElement; b.disabled = !!locked || g.money < price;
        b.onclick = () => { if (g.give(it.id)) { g.money -= price; g.addRel(key, 1); render(); } };
        row.appendChild(b); c.appendChild(row);
        if (!locked) shopPacksButton(g, row, it.id, price, render);
      }
      if (s.buys) {
        c.appendChild(el('h3', '', 'Sell'));
        g.inv.forEach((id, i) => {
          if (!id || ITEMS[id].story || ITEMS[id].value < 3) return;
          const v = Math.floor(ITEMS[id].value / 2);
          const row = el('div', 'shop-row');
          row.innerHTML = `<img src="${itemIcon(id)}"><div><b>${ITEMS[id].name}</b></div><span class="price">$${v}</span>`;
          const b = el('button', 'btn', 'Sell'); b.onclick = () => { g.inv[i] = null; g.money += v; render(); };
          row.appendChild(b); c.appendChild(row);
        });
      }
      p.appendChild(c);
    };
    render();
    this.openModal(p, true, 'panel');
  }

  stash(g: Game) {
    const p = el('div', 'panel'); p.style.width = 'min(760px,94vw)';
    const render = () => {
      p.innerHTML = '<button class="close-x">✕</button><h2>Your Cell Desk</h2><div class="cr-sub">Click an item to move it. Shakedowns check this desk — a Fake Floor Panel kept here hides your tunnel.</div>';
      p.querySelector('.close-x')!.addEventListener('click', () => this.closeModal());
      const two = el('div', 'two');
      const a = el('div'), b = el('div');
      a.appendChild(el('h3', '', 'Pockets')); b.appendChild(el('h3', '', `Desk (${g.stash.length}/12)`));
      const ga = el('div', 'inv-grid'), gb = el('div', 'inv-grid');
      g.inv.forEach((id, i) => { const s = el('div', 'slot' + (id && ITEMS[id].contraband ? ' contra' : '')); if (id) { s.innerHTML = `<img src="${itemIcon(id)}" title="${ITEMS[id].name}">`; s.onclick = () => { if (g.stash.length >= 12) return; g.stash.push(id); g.inv[i] = null; render(); }; } ga.appendChild(s); });
      for (let i = 0; i < 12; i++) { const id = g.stash[i]; const s = el('div', 'slot' + (id && ITEMS[id].contraband ? ' contra' : '')); if (id) { s.innerHTML = `<img src="${itemIcon(id)}" title="${ITEMS[id].name}">`; s.onclick = () => { const k = g.inv.indexOf(null); if (k < 0) return; g.inv[k] = id; g.stash.splice(i, 1); render(); }; } gb.appendChild(s); }
      a.appendChild(ga); b.appendChild(gb); two.append(a, b); p.appendChild(two);
    };
    render();
    this.openModal(p, true, 'panel');
  }

  // ───────── inventory & crafting ─────────
  craft(g: Game, bench: boolean) { this.inventory(g, bench); }
  inventory(g: Game, bench = false) {
    const p = el('div', 'panel big');
    let sel: string | null = null;
    const render = () => {
      p.innerHTML = `<button class="close-x">✕</button><h2>Inventory & Crafting ${bench ? '<span style="color:var(--amber);font-size:14px">· at workbench</span>' : ''}</h2>`;
      p.querySelector('.close-x')!.addEventListener('click', () => this.closeModal());
      const two = el('div', 'two content');
      const a = el('div');
      a.appendChild(el('h3', '', 'Pockets'));
      const grid = el('div', 'inv-grid');
      g.inv.forEach((id, i) => {
        const s = el('div', 'slot' + (id && ITEMS[id].contraband ? ' contra' : '') + (id ? ' cat-' + itemCategory(id) : '') + (id === 'uniform' && g.disguised ? ' worn' : ''));
        s.innerHTML = `<span class="k">${i + 1}</span>` + (id ? `<img src="${itemIcon(id)}">` : '');
        if (id) s.onclick = () => { sel = id; render(); };
        grid.appendChild(s);
      });
      a.appendChild(grid);
      const d = el('div', 'desc');
      if (sel && ITEMS[sel]) {
        const it = ITEMS[sel];
        d.innerHTML = `<h3 style="margin-top:16px">${it.name}${it.contraband ? ' <span style="color:var(--red);font-size:12px">· CONTRABAND</span>' : ''}</h3>${it.desc}`;
        const row = el('div'); row.style.cssText = 'display:flex;gap:8px;margin-top:10px';
        const use = el('button', 'btn', sel === 'uniform' ? (g.disguised ? 'Take off' : 'Wear') : 'Use'); use.onclick = () => { const i = g.inv.indexOf(sel); this.closeModal(); g.useSlot(i); };
        const drop = el('button', 'btn', 'Drop on floor'); drop.onclick = () => { if (ITEMS[sel!].story) return g.notify('You can\'t throw that away.'); g.dropSlot(g.inv.indexOf(sel!)); sel = null; render(); };
        row.append(use, drop); d.appendChild(row);
      } else d.innerHTML = '<p style="margin-top:16px">Select an item. Red corners mark contraband — guards will confiscate it if they frisk you. Stash things in your cell desk.</p>';
      a.appendChild(d);
      keisterSection(g, a, sel, () => { sel = null; render(); }, () => this.closeModal());
      const b = el('div');
      b.appendChild(el('h3', '', 'Crafting'));
      for (const r of RECIPES) {
        if (r.learned && !g.flags[r.learned]) continue;
        const why = g.canCraft(r, bench);
        const row = el('div', 'recipe');
        const parts: Record<string, number> = {}; r.needs.forEach((n) => (parts[n] = (parts[n] || 0) + 1));
        row.innerHTML = `<img src="${itemIcon(r.out)}"><div><div class="nm">${ITEMS[r.out].name}</div><div class="parts">${Object.entries(parts).map(([k, v]) => `<span style="color:${g.count(k) >= v ? 'var(--ink)' : 'var(--ink-faint)'}">${v > 1 ? v + '× ' : ''}${ITEMS[k].name}</span>`).join(' + ')}${r.bench ? ' · <i>workbench</i>' : ''}</div>${why ? `<div class="why">${why}</div>` : ''}</div>`;
        const btn = el('button', 'btn' + (why ? '' : ' primary'), 'Craft') as HTMLButtonElement; btn.disabled = !!why;
        btn.onclick = () => { this.closeModal(); g.craft(r, bench); };
        row.appendChild(btn); b.appendChild(row);
      }
      b.appendChild(el('div', 'desc', '<i>Crafting contraband in view of a guard will raise the alarm. Some recipes must be taught to you first.</i>'));
      two.append(a, b); p.appendChild(two);
    };
    render();
    this.openModal(p, true, 'panel');
  }

  // ───────── journal ─────────
  journal(g: Game, tab = 'inmate') {
    const p = el('div', 'panel big');
    const render = () => {
      p.innerHTML = '<button class="close-x">✕</button><h2>Journal</h2>';
      p.querySelector('.close-x')!.addEventListener('click', () => this.closeModal());
      const tabs = el('div', 'tabs');
      for (const [k, n] of [['inmate', 'Inmate File'], ['story', 'Story'], ['plans', 'Escape Plans'], ['people', 'People'], ['factions', 'Factions'], ['respect', 'Respect'], ['record', 'Record']]) { const b = el('button', 'tab' + (tab === k ? ' on' : ''), n); b.onclick = () => { tab = k; render(); }; tabs.appendChild(b); }
      p.appendChild(tabs);
      const c = el('div', 'content');
      if (tab === 'inmate') renderInmateFile(g, c);
      else if (tab === 'story') {
        for (const ch of CHAPTERS) {
          if (ch.n > g.flags.ch) break;
          c.appendChild(el('h3', '', `Chapter ${ch.n} — ${ch.title}`));
          c.appendChild(el('div', 'desc', `<i style="font-family:var(--type)">${ch.subtitle}</i>`));
          for (const o of ch.objectives) { if (o.hidden && o.hidden(g)) continue; c.appendChild(el('div', `obj ${o.done(g) ? 'done' : ''}`, typeof o.text === 'function' ? o.text(g) : o.text)).style.textAlign = 'left'; }
        }
        c.appendChild(el('h3', '', 'Two roads'));
        c.appendChild(el('div', 'desc', 'You can escape Greywater — or you can walk out the front door. Good behaviour (both roll calls, a worked shift, no infractions) takes extra days off your sentence every morning. Nobody will think less of you for doing your time.'));
      } else if (tab === 'plans') {
        for (const pl of PLANS) {
          const known = g.plans.has(pl.id);
          const d = el('div', 'plan' + (known ? '' : ' locked'));
          d.innerHTML = known ? `<h4>${pl.name}</h4><ol>${pl.steps.map((s) => `<li>${s}</li>`).join('')}</ol>` : `<h4>??? </h4><div class="hint">${pl.hint}</div>`;
          c.appendChild(d);
        }
        if (g.dig > 0) c.appendChild(el('div', 'desc', `Tunnel progress: <b>${Math.floor(g.dig)}%</b>`));
      } else if (tab === 'people') {
        for (const n of NAMED) {
          const met = n.key === 'jonah' ? g.flags.met_jonah : g.flags[`met_${n.key}`] || g.relOf(n.key) !== 0 || ['rourke', 'brick'].includes(n.key) && g.flags.ch > 1;
          if (!met) continue;
          const row = el('div', 'person');
          const cv = document.createElement('canvas'); cv.width = 168; cv.height = 168; drawPortrait(cv.getContext('2d')!, n.ap, 168);
          const r = g.relOf(n.key);
          const info = el('div', '', `<div class="nm">${n.nick ? `"${n.nick}" ` : ''}${n.name}</div><div class="ti">${n.title}</div><p>${clean(n.bio)}</p><div class="relbar"><i style="left:50%;width:${Math.abs(r) / 2}%;${r < 0 ? `transform:translateX(-100%);background:var(--red)` : 'background:var(--green)'}"></i></div>`);
          row.append(cv, info); c.appendChild(row);
        }
      } else if (tab === 'factions') {
        renderFactionsTab(g, c);
      } else if (tab === 'respect') {
        renderRespectTab(g, c);
      } else {
        c.innerHTML = `<div class="desc" style="font-size:16px;line-height:2">Name: <b>${g.profile.name}</b> · GW-${g.profile.number}<br>Days served: <b>${g.day}</b> · Release in <b>${g.sentence}</b> days<br>Infractions: <b>${g.infractions}</b> · Guard heat: <b>${Math.round(g.heat)}</b><br>Commissary: <b>$${g.money}</b> · Job: <b>${g.player.job || 'none'}</b></div>`;
      }
      p.appendChild(c);
    };
    render();
    this.openModal(p, true, 'panel');
  }

  // ───────── map ─────────
  map(g: Game) {
    const p = el('div', 'panel big');
    p.innerHTML = '<button class="close-x">✕</button><h2>Greywater Penitentiary</h2>';
    p.querySelector('.close-x')!.addEventListener('click', () => this.closeModal());
    const wrap = el('div', 'mapwrap');
    const S = Math.max(5, Math.min(9, Math.floor((window.innerHeight * 0.9 - 170) / MAP_H)));
    const cv = document.createElement('canvas'); cv.width = MAP_W * S * 2; cv.height = MAP_H * S * 2; cv.style.width = `${MAP_W * S}px`; cv.style.height = `${MAP_H * S}px`; cv.style.maxWidth = '100%'; cv.style.maxHeight = '100%'; cv.style.objectFit = 'contain';
    const c = cv.getContext('2d')!; c.scale(2, 2);
    const m = g.map;
    for (let y = 0; y < MAP_H; y++) for (let x = 0; x < MAP_W; x++) {
      const t = m.get(x, y);
      c.fillStyle = t === T.WALL ? '#3c3a36' : t === T.PERIMETER ? '#77756f' : t === T.FENCE ? '#5f676c' : t === T.BARS ? '#5b6167' : t === T.WATER ? '#10222e' : (FLOOR_COLORS[t] || '#666');
      c.fillRect(x * S, y * S, S, S);
    }
    c.font = '600 10px Oswald, sans-serif'; c.textAlign = 'center'; c.fillStyle = '#f2ead8';
    for (const r of m.rooms) {
      if (r.id.startsWith('cell') || ['outside', 'nml'].includes(r.id)) continue;
      if (r.id === 'yardway') continue;
      c.fillStyle = r.restricted ? '#ff9a8a' : '#f2ead8';
      c.save(); c.translate((r.x + r.w / 2) * S, (r.y + r.h / 2) * S);
      const label = r.name.toUpperCase().replace('VISITATION & INTAKE', 'INTAKE').replace('EVIDENCE STORAGE', 'EVIDENCE').replace('WARDEN\'S OFFICE', 'WARDEN');
      if (r.h > r.w * 1.4 && c.measureText(label).width > r.w * S - 4) c.rotate(-Math.PI / 2);
      c.font = `600 ${S >= 8 ? 10 : 8}px Oswald, sans-serif`;
      c.fillText(label, 0, 4); c.restore();
    }
    const pc = m.cells[(g.player.cell || 3) - 1];
    c.strokeStyle = '#e0a43a'; c.lineWidth = 2; c.strokeRect(pc.x * S, pc.y * S, pc.w * S, pc.h * S);
    c.fillStyle = '#e0a43a'; c.fillText('YOUR CELL', (pc.x + 2) * S, (pc.y - 0.5) * S);
    const tg = g.guide.target;
    if (tg) {
      const mx = (tg.x / TILE) * S, my = (tg.y / TILE) * S;
      c.strokeStyle = tg.kind === 'routine' ? '#8fc3e6' : '#e0a43a'; c.lineWidth = 2.5; c.beginPath(); c.arc(mx, my, 9, 0, 7); c.stroke();
      c.beginPath(); c.arc(mx, my, 3, 0, 7); c.fillStyle = c.strokeStyle; c.fill();
      c.font = '600 11px Oswald, sans-serif'; c.lineWidth = 3; c.strokeStyle = 'rgba(0,0,0,.85)'; c.strokeText(tg.label, mx, my - 14); c.fillStyle = '#f2ead8'; c.fillText(tg.label, mx, my - 14);
    }
    c.fillStyle = '#e0a43a'; c.beginPath(); c.arc((g.player.x / TILE) * S, (g.player.y / TILE) * S, 5, 0, 7); c.fill();
    c.strokeStyle = '#000'; c.lineWidth = 1.5; c.stroke();
    wrap.appendChild(cv); p.appendChild(wrap);
    p.appendChild(el('div', 'desc', '<span style="color:#ff9a8a">Red</span> = restricted areas. Being seen there without a disguise draws guards.'));
    this.openModal(p, true, 'panel');
  }

  // ───────── pause ─────────
  pause(g: Game, settings: () => void) {
    const p = el('div', 'panel'); p.style.minWidth = '360px';
    p.innerHTML = '<h2>Paused</h2>';
    const add = (t: string, f: () => void, primary = false) => { const b = el('button', 'btn' + (primary ? ' primary' : ''), t); b.style.cssText = 'display:block;width:100%;margin:8px 0'; b.onclick = () => { if (t !== 'Resume') this.modalSfx = null; f(); }; p.appendChild(b); };
    add('Resume', () => this.closeModal(), true);
    const why = g.saveBlocked();
    add(why ? `Save game — ${why}` : 'Save game', () => {
      if (g.saveBlocked()) return;
      this.closeModal();
      slotPicker(this.root, 'save', (s) => { const ok = g.saveTo(s); this.notify(ok ? 'Game saved.' : 'Save failed — out of storage?', ok ? 'good' : 'bad'); }, () => this.pause(g, settings), padConfirm);
    });
    if (why) (p.lastElementChild as HTMLButtonElement).disabled = true;
    add('Load game', () => { this.closeModal(); slotPicker(this.root, 'load', (s) => this.onLoad(s), () => this.pause(g, settings), padConfirm); });
    add('Settings', () => { this.closeModal(); settings(); });
    add('Quit to main menu', () => { g.autosave(); this.closeModal(); this.onQuit(); });
    this.openModal(p, true, 'pause');
    this.modal!.appendChild(el('div', 'keys', controlsHint())); // the controls are always a pause away
  }
}

// ───────── vitals dials ─────────
const ICON: Record<string, string> = {
  health: '<path d="M12 20s-7-4.4-7-9.5A4 4 0 0 1 12 8a4 4 0 0 1 7 2.5C19 15.6 12 20 12 20z"/>',
  hunger: '<path d="M8 4v7a2 2 0 0 0 2 2v7M8 4v4M10 4v4M12 4v7a2 2 0 0 1-2 2M16 4c-1.5 1-2 3-2 6h2v10"/>',
  energy: '<path d="M13 3 6 13h5l-1 8 7-10h-5z"/>',
  hygiene: '<path d="M12 4s-5 6-5 10a5 5 0 0 0 10 0c0-4-5-10-5-10z"/>',
  mood: '<circle cx="12" cy="12" r="8"/><path d="M9 14.5c1.6 1.6 4.4 1.6 6 0M9.5 10h.01M14.5 10h.01"/>',
};
function dial(name: string, v: number, col: string, icon: string) {
  const val = clamp(v, 0, 100), R = 19, C = 2 * Math.PI * R, off = C * (1 - val / 100);
  return `<div class="dial${val < 25 ? ' low' : ''}" title="${name} ${Math.round(val)}">
    <svg viewBox="0 0 48 48"><circle class="trk" cx="24" cy="24" r="${R}"/><circle class="val" cx="24" cy="24" r="${R}" transform="rotate(-90 24 24)" style="stroke:${col};stroke-dasharray:${C.toFixed(1)};stroke-dashoffset:${off.toFixed(1)}"/>
    <g transform="translate(14 14) scale(0.833)" fill="none" stroke="${col}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${icon}</g></svg>
    <b>${Math.round(val)}</b></div>`;
}

// ───────── inmate file (player menu) ─────────
function renderInmateFile(g: Game, c: HTMLElement) {
  const pr = g.profile, bs = BACKSTORIES.find((b) => b.id === pr.backstory) || BACKSTORIES[0];
  const wrap = el('div', 'ifile');
  const cv = document.createElement('canvas'); cv.width = 220; cv.height = 220; cv.className = 'ifile-photo';
  drawPortrait(cv.getContext('2d')!, g.player.ap, 220);
  const left = el('div', 'ifile-l'); left.appendChild(cv);
  left.appendChild(el('div', 'ifile-id', `<div class="nm">${pr.name}</div><div class="no">GW-${pr.number}</div><div class="cr">${bs.name} · ${bs.crime}</div>`));
  const us = g.uw.s, fac = us.joined, F = fac ? FACTIONS[fac] : null;
  const inked = us.inked.map((f) => FACTIONS[f].initials).join(', ');
  left.appendChild(el('div', 'desc', `<b>Release:</b> ${g.sentence} days<br><b>Job:</b> ${g.player.job || 'Unemployed'}<br><b>Cash:</b> <i class="cash-ico"></i>$${g.money}<br><b>Heat:</b> ${Math.round(g.heat)}<br><b>Crew:</b> ${F ? `<span style="color:${F.accent}">${F.name} (${F.initials})</span>` : 'none'}${inked ? `<br><b>Ink:</b> ${inked}` : ''}`));
  const right = el('div', 'ifile-r');
  right.appendChild(el('h3', '', 'Condition'));
  const need = (n: string, v: number, col: string) => `<div class="statrow"><span>${n}</span><div class="tr"><i style="width:${clamp(v, 0, 100)}%;background:${col}"></i></div><b>${Math.round(v)}</b></div>`;
  right.appendChild(el('div', '', need('Health', g.player.hp, '#c75b5b') + need('Hunger', g.needs.hunger, '#d9a24a') + need('Energy', g.needs.energy, '#6fa6c9') + need('Hygiene', g.needs.hygiene, '#7fbfb0') + need('Mood', g.needs.mood, '#b38fd6')));
  right.appendChild(el('h3', '', 'Skills'));
  const sk = (n: string, v: number, how: string) => `<div class="statrow sk"><span>${n}</span><div class="tr"><i style="width:${clamp(v, 0, 100)}%"></i></div><b>${Math.floor(v)}</b><em>${how}</em></div>`;
  right.appendChild(el('div', '', sk('Strength', g.stats.str, 'Lift weights in the yard. Hits harder, wins fights.') + sk('Fitness', g.stats.fit, 'Run laps on the track. Run longer, outpace guards.') + sk('Intellect', g.stats.int, 'Read, work the library. Crafting, lockpicks, paperwork.') + sk('Charisma', g.stats.cha, 'Talk to people. Persuasion checks, better prices.')));
  right.appendChild(el('div', 'desc', `<i>${bs.perk}</i>`));
  wrap.append(left, right); c.appendChild(wrap);
}
