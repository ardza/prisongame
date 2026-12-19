import { latestSave, readSave, slotPicker, describe, deleteAllSaves, SlotId } from './game/saves';
import './styles.css';
import { el } from './core/util';
import { Input } from './core/input';
import { MenuBackground } from './ui/menubg';
import { showCreator } from './ui/creator';
import { HUD } from './ui/hud';
import { Game, Profile } from './game/game';
import { Renderer } from './render/renderer';
import { arrivalScene } from './game/scenes';
import { initPad, padConfirm, padSettingsRows, padSwallow } from './ui/padnav';
import { pt } from './ui/glyphs';

const ui = document.getElementById('ui')!;
const bgCanvas = document.getElementById('bg') as HTMLCanvasElement;
const gameCanvas = document.getElementById('game') as HTMLCanvasElement;
const input = new Input(gameCanvas);
const settings = { zoom: 2, ...JSON.parse(localStorage.getItem('greywater_settings') || '{}') };
const saveSettings = () => localStorage.setItem('greywater_settings', JSON.stringify(settings));

let bg: MenuBackground | null = null;
let running: { game: Game; hud: HUD; renderer: Renderer; raf: number } | null = null;
initPad({ ui, input, settings, running: () => running, pause: () => { if (running && !running.hud.modal) running.hud.pause(running.game, () => settingsPanel(() => {})); } });

function showBG(variant: 'menu' | 'ferry' = 'menu') {
  gameCanvas.style.display = 'none'; bgCanvas.style.display = 'block';
  bg?.stop(); bg = new MenuBackground(bgCanvas, variant);
}

function mainMenu() {
  ui.innerHTML = '';
  showBG('menu');
  const last = latestSave();
  const hasSave = !!last;
  const m = el('div', 'menu');
  m.innerHTML = `<h1 class="title">GREY<span>WATER</span></h1><div class="tagline">The walls are newer than the bones.</div>`;
  const btns = el('div', 'menu-btns');
  const add = (label: string, sub: string, fn: () => void, disabled = false) => {
    const b = el('button', 'mbtn', `${label}${sub ? `<small>${sub}</small>` : ''}`) as HTMLButtonElement;
    b.disabled = disabled; b.onclick = fn; btns.appendChild(b);
  };
  add('Continue', last ? describe(last) : '', () => { if (last) loadSlot(last.slot); }, !hasSave);
  add('Load Game', '', () => slotPicker(ui, 'load', loadSlot, () => {}, async () => true), !hasSave);
  add('New Sentence', '', async () => { if (hasSave && !(await padConfirm('Start a new sentence? Your autosave will be replaced once you begin. Manual save slots are kept.', 'Start new'))) return; ui.innerHTML = ''; showCreator(ui, (p) => intro(p), mainMenu); });
  add('Settings', '', () => settingsPanel(mainMenu));
  add('Credits', '', credits);
  add('Quit', '', () => { window.close(); });
  m.appendChild(btns);
  m.appendChild(el('div', 'menu-foot', '<span>v0.1 · Pre-alpha build</span><span>Sound: coming later</span>'));
  ui.appendChild(m);
}

function settingsPanel(back: () => void) {
  const wrap = el('div', 'modal-back');
  const p = el('div', 'panel');
  p.innerHTML = `<h2>Settings</h2>
    <div class="settings-row"><span>Camera zoom</span><input type="range" min="1.25" max="3.5" step="0.25" value="${settings.zoom}" id="zoom"></div>
    <div class="settings-row"><span>Fullscreen</span><button class="btn" id="fs">Toggle</button></div>
    <div class="settings-row"><span>Audio</span><span style="color:var(--ink-dim)">Coming in a later build</span></div>
    <div class="settings-row"><span>Delete all saved games</span><button class="btn" id="del">Delete</button></div>
    <div style="text-align:right;margin-top:20px"><button class="btn primary" id="done">Done</button></div>`;
  wrap.appendChild(p); ui.appendChild(wrap);
  p.querySelector('#done')!.parentElement!.before(padSettingsRows(saveSettings));
  (p.querySelector('#zoom') as HTMLInputElement).oninput = (e) => { settings.zoom = parseFloat((e.target as HTMLInputElement).value); saveSettings(); if (running) running.renderer.cam.zoom = settings.zoom; };
  p.querySelector('#fs')!.addEventListener('click', () => { if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen(); });
  p.querySelector('#del')!.addEventListener('click', async () => { if (await padConfirm('Delete the autosave and all manual save slots? This can\'t be undone.', 'Delete all')) { deleteAllSaves(); wrap.remove(); back(); } });
  p.querySelector('#done')!.addEventListener('click', () => { wrap.remove(); if (!running) back(); });
}

function credits() {
  const wrap = el('div', 'modal-back');
  const p = el('div', 'panel credits');
  p.innerHTML = `<h2>Greywater</h2><p>An original prison-escape story game.</p><p>Design, story, code and art direction: built together with Claude.</p><p>Every character, place and event in Greywater is fictional.</p><div style="text-align:right"><button class="btn primary">Close</button></div>`;
  p.querySelector('button')!.addEventListener('click', () => wrap.remove());
  wrap.appendChild(p); ui.appendChild(wrap);
}

function intro(profile: Profile) {
  ui.innerHTML = '';
  showBG('ferry');
  const lines = [
    ['Thursday, 11:40 PM', 'The ferry to Greywater only runs at night. The paperwork calls that "operational." You\'ve been in the system long enough to know it means nobody wants to watch.'],
    ['', `"${profile.name}. ${profile.number}." Captain Rourke reads it off a clipboard without looking up. Rain runs off the brim of his cap. He makes a small tick beside your name, the way a man counts crates.`],
    ['', 'Warden Ezra Calloway meets the boat himself, in a good coat, under a good umbrella. He shakes every hand. His is warm and dry. "Greywater doesn\'t keep men," he says. "It keeps time."'],
    ['', 'Grey jumpsuit. Toothbrush. A bar of soap that smells like a hospital. Cell 3. Somewhere below the walls the sea keeps knocking, like it wants to be let in.'],
  ];
  let i = 0;
  const card = el('div', 'card'); card.style.background = 'rgba(3,4,6,.55)';
  ui.appendChild(card);
  const show = () => {
    if (i >= lines.length) { card.remove(); startGame(profile); return; }
    const [h, t] = lines[i];
    card.innerHTML = `${h ? `<h1>${h}</h1>` : ''}<p style="animation-delay:.2s">${t}</p><div class="cont">${pt('Click to continue · Esc to skip', '{cross} continue · {circle} skip')}</div>`;
    i++;
  };
  card.onclick = show;
  const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { i = lines.length; window.removeEventListener('keydown', esc); show(); } else if (e.key === 'Enter' || e.key === ' ') show(); };
  window.addEventListener('keydown', esc);
  show();
}

function loadSlot(slot: SlotId) {
  const s = readSave(slot);
  if (!s) { mainMenu(); return; }
  startGame(s.profile, s);
}

function startGame(profile: Profile, save?: any) {
  ui.innerHTML = '';
  bg?.stop(); bg = null;
  bgCanvas.style.display = 'none'; gameCanvas.style.display = 'block';
  const hud = new HUD(ui);
  const game = new Game(profile, hud, save);
  hud.game = game;
  hud.onClose = () => { input.clear(); padSwallow(); };
  (hud as any).craft = (g: Game, b: boolean) => hud.inventory(g, b);
  const renderer = new Renderer(gameCanvas);
  renderer.cam.zoom = settings.zoom; renderer.cam.x = game.player.x; renderer.cam.y = game.player.y;
  hud.onQuit = () => { stop(); mainMenu(); };
  hud.onLoad = (slot) => { stop(); loadSlot(slot); };
  input.endFrame(); input.keys.clear();
  let last = performance.now();
  const frame = (now: number) => {
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    if (game.scene.active && !game.inMenu) {
      if (input.hit('escape', ' ')) game.scene.skip();
      else if (input.hit('e', 'enter') || input.clicked) game.scene.advance();
      input.pressed.clear(); input.padPressed.clear(); input.clicked = false; // don't let the skip key also punch / interact this frame
    } else if (!game.inMenu && !game.ended) {
      if (input.hit('escape')) hud.pause(game, () => settingsPanel(() => {}));
      else if (input.hit('i', 'tab')) hud.inventory(game);
      else if (input.hit('j')) hud.journal(game);
      else if (input.hit('c')) hud.journal(game, 'inmate');
      else if (input.hit('m')) hud.map(game);
      else if (input.hit('o')) hud.toggleMissions();
    } else if (hud.modal && input.hit('i', 'j', 'm', 'c', 'tab') && !hud.modal.querySelector('.dlg') && !hud.modal.querySelector('.card')) hud.closeModal();
    else if (hud.modal && input.hit('escape') && !hud.modal.querySelector('.card')) hud.closeModal();
    if (input.wheel) { renderer.cam.zoom = Math.max(1.25, Math.min(3.5, renderer.cam.zoom - input.wheel * 0.25)); settings.zoom = renderer.cam.zoom; saveSettings(); }
    game.update(dt, input);
    renderer.render(game, dt);
    if (!game.ended) hud.update(game);
    input.endFrame();
    if (running) running.raf = requestAnimationFrame(frame);
  };
  running = { game, hud, renderer, raf: requestAnimationFrame(frame) };
  const stop = () => { if (running) { cancelAnimationFrame(running.raf); running.hud.destroy(); running = null; } };
  if (!save) {
    game.scene.play(arrivalScene(game, () => {
      hud.chapter(1, 'Fresh Fish', 'Every man is new once. Most of them only once.');
      setTimeout(() => { if (!game.flags.met_jonah) game.notify(`Your cellmate is waiting. Face him and press ${pt('E', '{cross}')} to talk.`); }, 4800);
    }));
    game.autosave('Arrival');
  }
  (window as any).__game = game; (window as any).__renderer = renderer; // test hooks (Playwright perf / screenshots)
}

mainMenu();
