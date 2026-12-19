import { el } from '../core/util';
import { BACKSTORIES, SKIN_TONES, HAIR_COLORS, HAIR_STYLES, FACIAL, BUILDS, MARKS } from '../data/items';
import { drawPortrait, drawPerson, Appearance } from '../render/people';
import type { Profile } from '../game/game';
import { padConfirm } from './padnav';

const NAMES = ['Sam Rourke', 'Alex Mercer', 'Jordan Vale', 'Casey Ward', 'Riley Stone', 'Morgan Hale', 'Quinn Archer', 'Drew Kessler', 'Avery Cole', 'Rowan Price'];

export function showCreator(root: HTMLElement, onDone: (p: Profile) => void, onBack: () => void) {
  const ap: Appearance = { skin: SKIN_TONES[2], hairStyle: 1, hairColor: HAIR_COLORS[1], facial: 1, build: 1, mark: 0, outfit: 'inmate', number: String(Math.floor(40000 + Math.random() * 9999)) };
  let name = 'Sam Doyle'.replace('Doyle', ['Doyle', 'Keller', 'Navarro', 'Brooks', 'Okoye'][Math.floor(Math.random() * 5)]);
  let bs = BACKSTORIES[0].id;
  /** Anything the player has touched; Back asks before throwing it away. */
  let dirty = false, asking = false;
  const wrap = el('div', 'creator');
  root.appendChild(wrap);

  const left = el('div', 'cr-left');
  const board = el('div', 'mugboard');
  const pc = document.createElement('canvas'); pc.width = 640; pc.height = 640; pc.style.width = '320px'; pc.style.height = '320px';
  const plate = el('div', 'mugplate');
  board.append(pc, plate);
  const sprites = el('div', 'sprite-row');
  const sc: HTMLCanvasElement[] = [];
  for (let i = 0; i < 4; i++) { const c = document.createElement('canvas'); c.width = 144; c.height = 168; c.style.width = '72px'; c.style.height = '84px'; sprites.appendChild(c); sc.push(c); }
  left.append(board, sprites, el('div', 'cr-sub', 'In-game appearance'));

  const right = el('div', 'cr-right');
  wrap.append(left, right);

  const render = () => {
    const g = pc.getContext('2d')!; g.setTransform(1, 0, 0, 1, 0, 0); drawPortrait(g, ap, 640);
    plate.innerHTML = `<span>${name.toUpperCase() || '—'}</span><span>GW-${ap.number}</span>`;
    sc.forEach((c, i) => { const g2 = c.getContext('2d')!; g2.setTransform(1, 0, 0, 1, 0, 0); g2.clearRect(0, 0, 144, 168); g2.setTransform(3, 0, 0, 3, 0, 0); drawPerson(g2, ap, 24, 48, [Math.PI / 2, 0, -Math.PI / 2, Math.PI][i], walkT, {}); });
  };
  let walkT = 0;
  const anim = setInterval(() => { walkT += 0.35; render(); }, 60);

  const build = () => {
    right.innerHTML = '';
    right.appendChild(el('h1', '', 'Intake Processing'));
    right.appendChild(el('div', 'cr-sub', 'Greywater State Penitentiary — Inmate Registration Form 7-B'));
    // name
    const f = el('div', 'field'); f.appendChild(el('label', '', 'Name'));
    const inp = document.createElement('input'); inp.type = 'text'; inp.value = name; inp.maxLength = 24;
    inp.oninput = () => { name = inp.value; dirty = true; render(); };
    f.appendChild(inp); right.appendChild(f);
    // backstory
    const fb = el('div', 'field'); fb.appendChild(el('label', '', 'Conviction'));
    const grid = el('div', 'bs-grid');
    for (const b of BACKSTORIES) {
      const c = el('div', 'bs' + (b.id === bs ? ' on' : ''));
      c.innerHTML = `<div class="crime">${b.crime} · ${b.days} days</div><h4>${b.name}</h4><p>${b.blurb}</p><div class="perk">★ ${b.perk}</div>
        <div class="statline">STR <b>${b.stats.str}</b> FIT <b>${b.stats.fit}</b> INT <b>${b.stats.int}</b> CHA <b>${b.stats.cha}</b> · $<b>${b.money}</b></div>`;
      c.onclick = () => { if (bs !== b.id) dirty = true; bs = b.id; build(); };
      grid.appendChild(c);
    }
    fb.appendChild(grid); right.appendChild(fb);
    // appearance
    right.appendChild(el('h3', '', 'Appearance'));
    const ag = el('div', 'app-grid');
    const swatchField = (label: string, list: string[], get: () => string, set: (v: string) => void) => {
      const ff = el('div', 'field'); ff.appendChild(el('label', '', label));
      const row = el('div', 'swatches');
      for (const c of list) { const s = el('div', 'sw' + (get() === c ? ' on' : '')); s.style.background = c; s.onclick = () => { if (get() !== c) dirty = true; set(c); build(); render(); }; row.appendChild(s); }
      ff.appendChild(row); return ff;
    };
    const stepField = (label: string, list: string[], get: () => number, set: (v: number) => void) => {
      const ff = el('div', 'field'); ff.appendChild(el('label', '', label));
      const st = el('div', 'stepper');
      const a = el('button', '', '‹'), b = el('button', '', '›'), s = el('span', '', list[get()]);
      a.onclick = () => { dirty = true; set((get() + list.length - 1) % list.length); s.textContent = list[get()]; render(); };
      b.onclick = () => { dirty = true; set((get() + 1) % list.length); s.textContent = list[get()]; render(); };
      st.append(a, s, b); ff.appendChild(st); return ff;
    };
    ag.append(
      swatchField('Skin tone', SKIN_TONES, () => ap.skin, (v) => (ap.skin = v)),
      swatchField('Hair colour', HAIR_COLORS, () => ap.hairColor, (v) => (ap.hairColor = v)),
      stepField('Hair style', HAIR_STYLES, () => ap.hairStyle, (v) => (ap.hairStyle = v)),
      stepField('Facial hair', FACIAL, () => ap.facial, (v) => (ap.facial = v)),
      stepField('Build', BUILDS, () => ap.build, (v) => (ap.build = v)),
      stepField('Distinguishing mark', MARKS, () => ap.mark, (v) => (ap.mark = v)),
    );
    right.appendChild(ag);
    const act = el('div', 'cr-actions');
    const back = el('button', 'btn', 'Back');
    const rnd = el('button', 'btn', 'Randomize');
    const go = el('button', 'btn primary', 'Begin Sentence');
    back.onclick = () => { void leave(); };
    rnd.onclick = () => {
      dirty = true;
      ap.skin = pick(SKIN_TONES); ap.hairColor = pick(HAIR_COLORS); ap.hairStyle = ri(HAIR_STYLES.length); ap.facial = ri(FACIAL.length); ap.build = ri(BUILDS.length); ap.mark = ri(MARKS.length);
      name = pick(NAMES).split(' ')[0] + ' ' + pick(['Doyle', 'Keller', 'Navarro', 'Brooks', 'Okoye', 'Lindqvist', 'Park', 'Mendez', 'Shaw']);
      bs = pick(BACKSTORIES).id; build(); render();
    };
    go.onclick = () => { close(); onDone({ name: name.trim() || 'John Doe', number: ap.number!, backstory: bs, ap: { ...ap } }); };
    act.append(back, rnd, go);
    right.appendChild(act);
  };
  const close = () => { clearInterval(anim); window.removeEventListener('keydown', esc); wrap.remove(); };
  const leave = async () => {
    if (asking) return;
    if (dirty) { asking = true; const ok = await padConfirm('Discard this inmate?', 'Discard', 'Keep editing'); asking = false; if (!ok) return; }
    close(); onBack();
  };
  // Esc backs out like the Back button (and like Circle on a pad), unless a dialog or the on-screen keyboard has it
  const esc = (e: KeyboardEvent) => { if (e.key === 'Escape' && !asking && !document.querySelector('.modal-back')) { e.preventDefault(); void leave(); } };
  window.addEventListener('keydown', esc);
  build(); render();
}
const pick = <T,>(a: T[]) => a[Math.floor(Math.random() * a.length)];
const ri = (n: number) => Math.floor(Math.random() * n);
