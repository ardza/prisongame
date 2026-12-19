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
import { setProfanityFilter, clean } from './core/profanity';
import { sfx, DEFAULT_SFX_VOLUME } from './core/sfx';
import { installUISound } from './ui/uisound';
import { installTextScale, setTextSize, TEXT_SIZES, DEFAULT_TEXT_SIZE } from './ui/textscale';
import { playStudioIntro, shouldPlayStudioIntro, introSettingRow, onCue } from './ui/intro';
import { mixer, DEFAULT_VOLUMES } from './audio/mixer';
import { music } from './audio/music';
import { ambience } from './audio/ambience';
import { world } from './audio/world';

const ui = document.getElementById('ui')!;
const bgCanvas = document.getElementById('bg') as HTMLCanvasElement;
const gameCanvas = document.getElementById('game') as HTMLCanvasElement;
const input = new Input(gameCanvas);
const settings = { zoom: 2, ...JSON.parse(localStorage.getItem('greywater_settings') || '{}') };
const saveSettings = () => localStorage.setItem('greywater_settings', JSON.stringify(settings));
if (typeof settings.profanityFilter !== 'boolean') settings.profanityFilter = false; // OFF by default
setProfanityFilter(settings.profanityFilter);
if (typeof settings.sfxVolume !== 'number') settings.sfxVolume = DEFAULT_SFX_VOLUME;
if (typeof settings.textSize !== 'number') settings.textSize = DEFAULT_TEXT_SIZE;
installTextScale(settings.textSize);
for (const k of ['master', 'music', 'ambience'] as const) {
  const key = `${k}Volume`;
  if (typeof settings[key] !== 'number') settings[key] = DEFAULT_VOLUMES[k];
  mixer.setVolume(k, settings[key]);
}
sfx.setVolume(settings.sfxVolume);
installUISound(); (window as any).__sfx = sfx; (window as any).__world = world; (window as any).__audio = { mixer, music, ambience }; // test hooks
mixer.installUnlock();
music.prepare(); // renders the theme's instruments off the main thread while the studio intro plays
// the menu theme rises under the end of the studio intro (or at once if it is skipped)
onCue((c, info) => { if (c === 'clear' || (c === 'end' && info.skipped)) music.menu(); });
const ADVISORY_KEY = 'greywater_advisory_seen';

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
  music.menu(); ambience.prewarm();
  const last = latestSave();
  const hasSave = !!last;
  const m = el('div', 'menu');
  m.innerHTML = `<h1 class="title">GREY<span>WATER</span></h1><div class="tagline">Nobody on this rock is innocent. Some of them are just less guilty.</div>`;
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
  m.appendChild(el('div', 'menu-foot', '<span>v0.1 · Pre-alpha build</span><span>Ardza Studios</span>'));
  ui.appendChild(m);
}

function settingsPanel(back: () => void) {
  const wrap = el('div', 'modal-back');
  const p = el('div', 'panel');
  p.innerHTML = `<h2>Settings</h2>
    <div class="settings-row"><span>Camera zoom</span><input type="range" min="1.25" max="3.5" step="0.25" value="${settings.zoom}" id="zoom"></div>
    <div class="settings-row"><span>Text size</span><button class="btn" id="tsize">${(TEXT_SIZES.find((t) => t.v === settings.textSize) || TEXT_SIZES[1]).name}</button></div>
    <div class="settings-row"><span>Fullscreen</span><button class="btn" id="fs">Toggle</button></div>
    <div class="settings-row"><span>Master volume</span><input type="range" min="0" max="1" step="0.05" value="${settings.masterVolume}" id="mastervol"></div>
    <div class="settings-row"><span>Music</span><input type="range" min="0" max="1" step="0.05" value="${settings.musicVolume}" id="musicvol"></div>
    <div class="settings-row"><span>Ambience</span><input type="range" min="0" max="1" step="0.05" value="${settings.ambienceVolume}" id="ambvol"></div>
    <div class="settings-row"><span>Sound effects</span><input type="range" min="0" max="1" step="0.05" value="${settings.sfxVolume}" id="sfxvol"></div>
    <div class="settings-row"><span>Profanity filter <small style="display:block;color:var(--ink-dim);font-size:12px;letter-spacing:0">Masks swearing and slurs in everything you read</small></span><button class="btn" id="prof">${settings.profanityFilter ? 'On' : 'Off'}</button></div>
    <div class="settings-row"><span>Content advisory</span><button class="btn" id="adv">View</button></div>
    <div class="settings-row"><span>Delete all saved games</span><button class="btn" id="del">Delete</button></div>
    <div style="text-align:right;margin-top:20px"><button class="btn primary" id="done">Done</button></div>`;
  wrap.appendChild(p); ui.appendChild(wrap);
  p.querySelector('#del')!.parentElement!.before(introSettingRow(settings, saveSettings));
  p.querySelector('#done')!.parentElement!.before(padSettingsRows(saveSettings));
  (p.querySelector('#sfxvol') as HTMLInputElement).oninput = (e) => { settings.sfxVolume = parseFloat((e.target as HTMLInputElement).value); sfx.setVolume(settings.sfxVolume); saveSettings(); };
  for (const [id, k] of [['mastervol', 'master'], ['musicvol', 'music'], ['ambvol', 'ambience']] as const) {
    (p.querySelector(`#${id}`) as HTMLInputElement).oninput = (e) => { const v = parseFloat((e.target as HTMLInputElement).value); settings[`${k}Volume`] = v; mixer.setVolume(k, v); saveSettings(); };
  }
  (p.querySelector('#zoom') as HTMLInputElement).oninput = (e) => { settings.zoom = parseFloat((e.target as HTMLInputElement).value); saveSettings(); if (running) running.renderer.cam.zoom = settings.zoom; };
  const tsz = p.querySelector('#tsize') as HTMLButtonElement;
  tsz.addEventListener('click', () => { const i = TEXT_SIZES.findIndex((t) => t.v === settings.textSize); const n = TEXT_SIZES[(i + 1) % TEXT_SIZES.length]; settings.textSize = n.v; setTextSize(n.v); tsz.textContent = n.name; saveSettings(); });
  const prof = p.querySelector('#prof') as HTMLButtonElement;
  prof.addEventListener('click', () => { settings.profanityFilter = !settings.profanityFilter; prof.textContent = settings.profanityFilter ? 'On' : 'Off'; setProfanityFilter(settings.profanityFilter); saveSettings(); });
  p.querySelector('#adv')!.addEventListener('click', () => advisory(() => {}));
  p.querySelector('#fs')!.addEventListener('click', () => { if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen(); });
  p.querySelector('#del')!.addEventListener('click', async () => { if (await padConfirm('Delete the autosave and all manual save slots? This can\'t be undone.', 'Delete all')) { deleteAllSaves(); wrap.remove(); back(); } });
  p.querySelector('#done')!.addEventListener('click', () => { wrap.remove(); if (!running) back(); });
}

/** The content advisory: shown once before the main menu on first launch, and from Settings any time after. */
function advisory(onDone: () => void) {
  const wrap = el('div', 'modal-back advisory-back');
  const p = el('div', 'panel advisory');
  p.innerHTML = `<div class="rating">MATURE 17+</div><h2>Content Advisory</h2>
    <p>Greywater is a crime story set inside a state prison, written for adults. It contains:</p>
    <ul><li>Mature themes</li><li>Strong language, including slurs</li><li>Graphic violence</li><li>Drug and alcohol use</li><li>Depictions of racism</li></ul>
    <p>This is a work of fiction. The developers do not endorse the views or actions of any of its characters.</p>
    <p class="fine">You can turn on a profanity filter, or read this again, in Settings.</p>
    <div class="row"><span class="fine">${pt('Enter or click to continue', '{cross} Continue')}</span><button class="btn primary" id="adv-ok" data-pad-default>Continue</button></div>`;
  wrap.appendChild(p); ui.appendChild(wrap);
  let closed = false;
  const done = () => { if (closed) return; closed = true; window.removeEventListener('keydown', key); localStorage.setItem(ADVISORY_KEY, '1'); wrap.remove(); onDone(); };
  const key = (e: KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); done(); } };
  window.addEventListener('keydown', key);
  p.querySelector('#adv-ok')!.addEventListener('click', done);
  wrap.addEventListener('click', (e) => { if (e.target === wrap) done(); });
}

function credits() {
  const wrap = el('div', 'modal-back');
  const p = el('div', 'panel credits');
  p.innerHTML = `<h2>Greywater</h2><p>An original prison-escape story game.</p><p>Design, story, code and art direction: built together with Claude.</p><p>Every character, place and event in Greywater is fictional. The views of its characters are theirs, not ours.</p><div style="text-align:right"><button class="btn primary">Close</button></div>`;
  p.querySelector('button')!.addEventListener('click', () => wrap.remove());
  wrap.appendChild(p); ui.appendChild(wrap);
}

function intro(profile: Profile) {
  ui.innerHTML = '';
  showBG('ferry');
  const lines = [
    ['Thursday, 11:40 PM', 'The ferry to Greywater only runs at night. The paperwork calls that "operational." You\'ve been in the system long enough to know it means nobody wants to watch. The man chained next to you has pissed himself. Nobody says anything about it.'],
    ['', `"${profile.name}. ${profile.number}." Captain Rourke reads it off a clipboard without looking up. Rain runs off the brim of his cap. He makes a small tick beside your name, the way a man counts crates. "Another one," he says to nobody. "Christ, they just keep fucking sending them."`],
    ['', 'Warden Ezra Calloway meets the boat himself, in a good coat, under a good umbrella. He shakes every hand. His is warm and dry. He looks at your teeth while he does it. "Greywater doesn\'t keep men," he says. "It keeps time."'],
    ['', 'Strip. Squat. Cough. Grey jumpsuit. Toothbrush. A bar of soap that smells like a hospital. There\'s still somebody else\'s blood in the seams of the mattress. Cell 3. Somewhere below the walls the sea keeps knocking, like it wants to be let in.'],
  ];
  let i = 0;
  const card = el('div', 'card'); card.style.background = 'rgba(3,4,6,.55)';
  ui.appendChild(card);
  const show = () => {
    if (i >= lines.length) { card.remove(); startGame(profile); return; }
    const [h, t] = lines[i];
    card.innerHTML = `${h ? `<h1>${h}</h1>` : ''}<p style="animation-delay:.2s">${clean(t)}</p><div class="cont">${pt('Click to continue · Esc to skip', '{cross} continue · {circle} skip')}</div>`;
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
  // music hooks on the HUD's story beats (pause menu, chapters, death, endings)
  let pauseModal: HTMLElement | null = null;
  const hp = hud.pause.bind(hud); hud.pause = (g, s) => { hp(g, s); pauseModal = hud.modal; };
  const hc = hud.chapter.bind(hud); hud.chapter = (n, t, s) => { hc(n, t, s); music.chapter(n); };
  const hg = hud.gameOver.bind(hud); hud.gameOver = (g, c) => { hg(g, c); ambience.stop(); music.gameOver(); };
  const he = hud.ending.bind(hud); hud.ending = (g, id) => { he(g, id); music.ending(id); };
  music.enterGame(); ambience.start();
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
    const paused = !!pauseModal && hud.modal === pauseModal;
    mixer.duck(paused); music.update(game, dt, paused); ambience.update(game, dt);
    renderer.render(game, dt);
    world.update(game, dt, renderer.cam);
    if (!game.ended) hud.update(game);
    input.endFrame();
    if (running) running.raf = requestAnimationFrame(frame);
  };
  running = { game, hud, renderer, raf: requestAnimationFrame(frame) };
  const stop = () => { if (running) { cancelAnimationFrame(running.raf); running.hud.destroy(); running = null; } mixer.duck(false); ambience.stop(); music.leaveGame(); world.stopAll(); };
  if (!save) {
    game.scene.play(arrivalScene(game, () => {
      hud.chapter(1, 'Fresh Fish', 'Every man is new once. The rock makes sure it\'s only once.');
      setTimeout(() => { if (!game.flags.met_jonah) game.notify(`Your cellmate is waiting. Face him and press ${pt('E', '{cross}')} to talk.`); }, 4800);
    }));
    game.autosave('Arrival');
  }
  (window as any).__game = game; (window as any).__renderer = renderer; (window as any).__sfx = sfx; // test hooks (Playwright perf / screenshots)
}

const boot = () => { mixer.tryAutoUnlock(); mainMenu(); if (!localStorage.getItem(ADVISORY_KEY)) advisory(() => {}); };
if (shouldPlayStudioIntro(settings)) playStudioIntro(document.body).then(boot); else boot();
