// Greywater — UI for initiations and your own crew: the jump-in count overlay, HUD chips, the crew section of the
// Factions journal tab, and the founding screen (name, initials, colour, ink). Every control is a real <button>
// or <input>, so padnav can drive it with a controller (text inputs open its on-screen keyboard).
import type { Game } from '../game/game';
import type { Person } from '../game/person';
import { el } from '../core/util';
import { FACTIONS, FIDS } from '../data/factions';
import { drawPortrait, drawCrewMark } from '../render/people';
import { pt } from './glyphs';
import {
  CREW_COLORS, DESIGNS, Design, NAME_A, NAME_B, initialsOf, TURFS, TurfId, RACKETS, RacketId, NEED_NAME, TRAIT_NAME, ROLE_NAME, JUMP_SECS,
} from '../data/crewdata';

const CSS = `
.cr-count { position:absolute; top:84px; left:50%; transform:translateX(-50%); text-align:center; pointer-events:none; font-family:var(--head); letter-spacing:.12em; text-shadow:0 2px 12px rgba(0,0,0,.8); }
.cr-count b { display:block; font-size:84px; line-height:1; color:#f4efe2; font-weight:600; }
.cr-count small { display:inline-block; margin-top:6px; padding:4px 12px; border-radius:3px; background:rgba(12,12,14,.72); font-size:15px; color:var(--amber); text-transform:uppercase; }
.cr-count.warn small { color:var(--red); }
.cr-sec { border:1px solid var(--line); border-left:4px solid var(--c,#d9b93a); background:rgba(0,0,0,.22); padding:12px 14px; margin:10px 0 14px; }
.cr-sec h4 { margin:0 0 4px; font-family:var(--head); font-size:20px; letter-spacing:.08em; text-transform:uppercase; }
.cr-sec p { margin:4px 0; font-size:13px; color:var(--ink-dim); line-height:1.45; }
.cr-paths { display:grid; grid-template-columns:repeat(3,1fr); gap:8px; margin:8px 0; }
.cr-paths div { border:1px solid var(--line); padding:8px 10px; font-size:12.5px; color:var(--ink-dim); line-height:1.45; border-radius:2px; }
.cr-paths div.on { border-color:var(--amber); }
.cr-paths b { display:block; font-family:var(--head); letter-spacing:.08em; color:var(--ink); font-weight:500; font-size:14px; text-transform:uppercase; margin-bottom:2px; }
.cr-men { display:grid; grid-template-columns:repeat(auto-fill,minmax(220px,1fr)); gap:8px; margin:8px 0; }
.cr-man { display:grid; grid-template-columns:56px 1fr; gap:10px; border:1px solid var(--line); padding:7px; border-radius:2px; background:rgba(0,0,0,.15); font-size:12.5px; color:var(--ink-dim); line-height:1.4; }
.cr-man canvas { width:56px; height:56px; border-radius:2px; }
.cr-man b { color:var(--ink); font-family:var(--head); letter-spacing:.05em; font-weight:500; font-size:14px; }
.cr-bar { height:5px; background:rgba(255,255,255,.08); border-radius:3px; margin:4px 0 2px; }
.cr-bar i { display:block; height:100%; border-radius:3px; }
.cr-row { display:flex; flex-wrap:wrap; gap:6px; align-items:center; margin:6px 0; }
.cr-row .btn.on { border-color:var(--amber); color:var(--amber); }
.cr-row .lbl { font-family:var(--head); letter-spacing:.08em; font-size:12px; color:var(--ink-dim); text-transform:uppercase; min-width:84px; }
.cr-found { width:min(900px,96vw); max-height:92vh; overflow:auto; }
.cr-found .grid { display:grid; grid-template-columns:220px 1fr; gap:22px; }
.cr-found canvas.pv { width:220px; height:220px; border-radius:3px; border:1px solid var(--line); }
.cr-found input[type=text] { background:rgba(0,0,0,.35); border:1px solid var(--line); color:var(--ink); font-family:var(--head); font-size:20px; letter-spacing:.06em; padding:8px 10px; width:100%; box-sizing:border-box; }
.cr-found input.ini { width:110px; text-transform:uppercase; text-align:center; }
.cr-found .sw { width:40px; height:30px; border:2px solid var(--line); border-radius:3px; cursor:pointer; }
.cr-found .sw.on { border-color:#fff; box-shadow:0 0 0 2px var(--amber); }
.cr-found .ds { display:flex; flex-direction:column; align-items:center; gap:3px; padding:6px 8px; min-width:86px; }
.cr-found .ds canvas { width:44px; height:44px; }
.cr-found .ds.on { border-color:var(--amber); color:var(--amber); }
.cr-found .note { font-size:13px; color:var(--ink-dim); line-height:1.45; margin:6px 0 0; }
.cr-found h5 { margin:14px 0 4px; font-family:var(--head); letter-spacing:.1em; font-size:13px; text-transform:uppercase; color:var(--ink-dim); font-weight:500; }
`;
function css() { if (document.getElementById('cr-css')) return; const s = document.createElement('style'); s.id = 'cr-css'; s.textContent = CSS; document.head.appendChild(s); }

// ───────────────────────── per-frame overlay ─────────────────────────
const overlays = new WeakMap<object, HTMLElement>();
export function crewFrame(hud: any, g: Game) {
  css();
  let o = overlays.get(hud);
  if (!o) { o = el('div', 'cr-count'); o.style.display = 'none'; hud.hud.appendChild(o); overlays.set(hud, o); }
  const j = g.uw.ini.jump, b = g.uw.ini.beat;
  let html = '', warn = false;
  if (j?.live && !g.scene.active) {
    const d = Math.hypot(g.player.x - j.cx, g.player.y - j.cy) / 32;
    warn = d > 3.5;
    html = `<b>${Math.min(JUMP_SECS, j.n)}</b><small>${warn ? 'Get back in there — running is quitting' : `of ${JUMP_SECS} · take it · don't run`}</small>`;
  } else if (b && b.failed === undefined) {
    html = `<b>${b.hits}</b><small>hands at your sides · ${pt('don\'t press Space', 'don\'t swing')}</small>`;
  }
  o.style.display = html && !hud.modal ? 'block' : 'none';
  o.classList.toggle('warn', warn);
  if (html && o.innerHTML !== html) o.innerHTML = html;
}

/** HUD status chips for your crew */
export function crewChips(g: Game): { c: string; h: string; sub: string }[] {
  const C = g.uw.crew, s = C.s, out: { c: string; h: string; sub: string }[] = [];
  if (s.founded) {
    const ms = C.members();
    out.push({ c: s.color, h: `${s.name} · ${ms.length} men`, sub: `${s.turf ? TURFS[s.turf].name : 'no turf yet'} · ${s.racket ? RACKETS[s.racket].name : 'no racket yet'}${s.take >= 1 ? ` · take $${Math.round(s.take)}` : ''}` });
    const war = FIDS.filter((f) => s.stage[f] >= 3 && !s.truce[f]);
    if (war.length) out.push({ c: '#d4503f', h: `At war with ${war.map((f) => FACTIONS[f].short).join(' and ')}`, sub: s.revenge ? `Hit back: drop one of ${FACTIONS[s.revenge.fid].short} by Day ${s.revenge.until}` : 'Or sit down with their leader.' });
    if (s.shake) out.push({ c: FACTIONS[s.shake].accent, h: `${FACTIONS[s.shake].name} want rent`, sub: 'Somebody will come and ask.' });
  } else if (!g.uw.s.joined && !g.uw.s.init) {
    const n = C.circle().length;
    if (n) out.push({ c: '#d9b93a', h: `${n} ${n === 1 ? 'man rides' : 'men ride'} with you`, sub: n >= 3 ? 'Enough to found a crew — Journal › Factions.' : `${3 - n} more to found a crew.` });
  }
  return out;
}

// ───────────────────────── Factions tab ─────────────────────────
const portrait = (p: Person, size = 112) => { const cv = document.createElement('canvas'); cv.width = size; cv.height = size; drawPortrait(cv.getContext('2d')!, p.ap, size); return cv; };
const bar = (v: number, c: string) => `<div class="cr-bar"><i style="width:${Math.max(2, v)}%;background:${c}"></i></div>`;

export function renderCrewSection(g: Game, c: HTMLElement) {
  css();
  const u = g.uw, C = u.crew, s = C.s;
  const path = s.founded ? 'own' : u.s.joined || u.s.init ? 'join' : 'solo';
  const box = el('div', 'cr-sec'); box.style.setProperty('--c', s.founded ? s.color : '#888');
  box.appendChild(el('div', 'cr-paths', `
    <div class="${path === 'solo' ? 'on' : ''}"><b>Solo</b>Nobody's colours, nobody's wars. Nobody steps in when somebody comes for you, either, and every crew taxes the man who stands alone.</div>
    <div class="${path === 'join' ? 'on' : ''}"><b>Join a crew</b>Protection, a market, steady work. Their enemies become yours, the initiation costs you something real, and the ink never comes off.</div>
    <div class="${path === 'own' ? 'on' : ''}"><b>Your own crew</b>Your turf, your racket, your money. Your men to pay and protect, every crew on the yard leaning on you, and the screws watching all of it.</div>`));
  if (s.founded) renderCrew(g, box);
  else renderCircle(g, box);
  c.appendChild(box);
}

function renderCircle(g: Game, box: HTMLElement) {
  const u = g.uw, C = u.crew;
  const men = g.people.filter((p) => C.recruitable(p) && (C.peek(p)?.known || C.peek(p)?.in || (C.peek(p)?.lo || 0) >= 10));
  box.appendChild(el('h4', '', 'Your people'));
  box.appendChild(el('p', '', u.s.joined || u.s.init
    ? 'You\'re spoken for. You can\'t build your own crew while you wear somebody else\'s colour — or while you\'re trying to.'
    : 'Most of Greywater runs with nobody. Every one of those men wants something — protection, a debt paid, respect, someone who believes in him, something to take the edge off. Find out what (talk to them; it takes a CHA check to get a man to open up), give it to him, and he\'ll ride with you. Three loyal men and you can found a crew.'));
  if (men.length) {
    const grid = el('div', 'cr-men');
    for (const p of men) {
      const r = C.rec(p), pr = C.profile(p);
      const card = el('div', 'cr-man');
      card.append(portrait(p), el('div', '', `<b>${u.nameOf(p)}</b> · Cell ${p.cell}<br>${r.known ? `Needs: ${NEED_NAME[pr.need]}${r.fav ? ' <span style="color:var(--green)">✓</span>' : ''}` : 'Needs: <i>you don\'t know yet</i>'}<br>${TRAIT_NAME[pr.trait]} · ${ROLE_NAME[pr.role]}${bar(r.lo, r.in ? '#d9b93a' : 'var(--ink-dim)')}${r.in ? '<span style="color:var(--amber)">Rides with you</span>' : C.word(r.lo)}`));
      grid.appendChild(card);
    }
    box.appendChild(grid);
  }
  const row = el('div', 'cr-row');
  const b = el('button', 'btn' + (C.canFound() ? ' primary' : ''), C.canFound() ? 'Found your crew' : `Found your crew (${C.circle().length}/3 men)`) as HTMLButtonElement;
  b.disabled = !C.canFound();
  b.onclick = () => openFound(g);
  row.appendChild(b);
  box.appendChild(row);
}

function renderCrew(g: Game, box: HTMLElement) {
  const u = g.uw, C = u.crew, s = C.s, ms = C.members();
  const head = el('div', '', `<h4 style="color:${s.color === '#1d1d22' ? 'var(--ink)' : s.color}">${s.name} <span class="fx-tag">${s.initials}</span></h4>
    <p>Founded Day ${s.day} · ${ms.length} men · Income about <b style="color:var(--ink)">$${C.rate()}</b>/day${s.tribute ? ` (${Math.round(s.tribute * 100)}% goes out as tribute)` : ''} · Take waiting: <b style="color:var(--amber)">$${Math.round(s.take)}</b> (collect it from any member) · Earned so far: $${Math.round(s.total)}</p>
    <p>Keep them paid (split the take), protected (hit back when they're hit) and out of the hole. Unpaid men drift. Bitter men walk — or talk.</p>`);
  box.appendChild(head);
  const grid = el('div', 'cr-men');
  for (const p of ms) {
    const r = C.rec(p), pr = C.profile(p);
    const card = el('div', 'cr-man');
    card.append(portrait(p), el('div', '', `<b>${u.nameOf(p)}</b> · Cell ${p.cell}${u.solitary.has(p.id) ? ' · <span style="color:var(--red)">in the hole</span>' : ''}<br>${ROLE_NAME[pr.role]} · ${TRAIT_NAME[pr.trait]}${pr.need === 'habit' ? ' · habit' : ''}${bar(r.lo, r.lo >= 50 ? s.color : r.lo >= 25 ? 'var(--amber)' : 'var(--red)')}${C.word(r.lo)} (${Math.round(r.lo)})`));
    grid.appendChild(card);
  }
  box.appendChild(grid);
  // turf
  const tr = el('div', 'cr-row'); tr.appendChild(el('span', 'lbl', 'Turf'));
  for (const id of Object.keys(TURFS) as TurfId[]) {
    const b = el('button', 'btn' + (s.turf === id ? ' on' : ''), TURFS[id].name); b.title = TURFS[id].blurb;
    b.onclick = () => { C.setTurf(id); rerender(g); }; tr.appendChild(b);
  }
  box.appendChild(tr);
  if (s.turf) box.appendChild(el('p', '', TURFS[s.turf].blurb + ' Your men gather there at yard time.'));
  // racket
  const rr = el('div', 'cr-row'); rr.appendChild(el('span', 'lbl', 'Racket'));
  for (const id of Object.keys(RACKETS) as RacketId[]) {
    const b = el('button', 'btn' + (s.racket === id ? ' on' : ''), RACKETS[id].name); b.title = `${RACKETS[id].blurb} ${RACKETS[id].risk}`;
    b.onclick = () => { C.setRacket(id); rerender(g); }; rr.appendChild(b);
  }
  box.appendChild(rr);
  if (s.racket) box.appendChild(el('p', '', `${RACKETS[s.racket].blurb} <i>Risk: ${RACKETS[s.racket].risk}</i>`));
  // the old crews
  const rel = FIDS.map((f) => {
    const v = s.tension[f], st = s.truce[f] ? 'Truce' : s.stage[f] >= 3 ? 'War' : s.stage[f] >= 2 ? 'Want rent' : s.stage[f] >= 1 ? 'Warned you' : 'Watching';
    const col = s.truce[f] ? 'var(--green)' : v >= 65 ? 'var(--red)' : v >= 35 ? 'var(--amber)' : 'var(--ink-dim)';
    return `<b style="color:${FACTIONS[f].accent}">${FACTIONS[f].name}</b> — <span style="color:${col}">${st}</span> (tension ${Math.round(v)})${C.canSit(f) ? ` · <i>you can ask ${f === 'table' ? 'Viktor' : f === 'pier' ? 'Gaff' : 'Sol'} for a sit-down</i>` : ''}`;
  });
  box.appendChild(el('p', '', rel.join('<br>')));
  const help = C.helpers();
  box.appendChild(el('p', '', `<b style="color:var(--ink)">If you run:</b> ${help.length ? help.map((h) => `${h.name} (${ROLE_NAME[h.role].toLowerCase()})`).join(', ') : 'nobody loyal enough to help yet (loyalty 50+)'}. See Journal › Escape Plans.`));
  const row = el('div', 'cr-row');
  const d = el('button', 'btn', 'Disband the crew');
  d.onclick = () => { C.disband('You called it.'); rerender(g); };
  row.appendChild(d);
  box.appendChild(row);
}
function rerender(g: Game) { const hud = g.ui as any; if (hud.modal && typeof hud.journal === 'function') hud.journal(g, 'factions'); }

// ───────────────────────── founding screen ─────────────────────────
function names(n: number) {
  const out = new Set<string>();
  while (out.size < n) {
    const a = NAME_A[Math.floor(Math.random() * NAME_A.length)], b = NAME_B[Math.floor(Math.random() * NAME_B.length)];
    out.add(`${Math.random() < 0.5 ? 'The ' : ''}${a} ${b}`);
  }
  return [...out];
}

export function openFound(g: Game) {
  css();
  const hud = g.ui as any, C = g.uw.crew;
  if (!C.canFound()) { g.notify('You need three men who ride with you — and no other crew\'s colours.', 'warn'); return; }
  let name = names(1)[0], initials = initialsOf(name), color = CREW_COLORS[0].hex, design: Design = 'crown', initEdited = false;
  const p = el('div', 'panel cr-found');
  p.innerHTML = `<button class="close-x">✕</button><h2>Found your crew</h2><div class="cr-sub">${C.circle().map((m) => g.uw.nameOf(m)).join(', ')} — and you. Pick a name you can say with a straight face in front of Viktor.</div>`;
  p.querySelector('.close-x')!.addEventListener('click', () => hud.closeModal());
  const grid = el('div', 'grid');
  const left = el('div', '');
  const pv = document.createElement('canvas'); pv.className = 'pv'; pv.width = 440; pv.height = 440;
  left.appendChild(pv);
  const blurb = el('div', 'note', '');
  left.appendChild(blurb);
  const right = el('div', '');
  grid.append(left, right); p.appendChild(grid);

  const stop = (i: HTMLInputElement) => i.addEventListener('keydown', (e) => { if (e.key !== 'Escape') e.stopPropagation(); });
  right.appendChild(el('h5', '', 'Name'));
  const ni = document.createElement('input'); ni.type = 'text'; ni.maxLength = 26; ni.value = name; stop(ni);
  right.appendChild(ni);
  const sug = el('div', 'cr-row');
  right.appendChild(sug);
  right.appendChild(el('h5', '', 'Initials'));
  const ir = el('div', 'cr-row');
  const ii = document.createElement('input'); ii.type = 'text'; ii.maxLength = 4; ii.className = 'ini'; ii.value = initials; stop(ii);
  const auto = el('button', 'btn', 'From the name');
  ir.append(ii, auto); right.appendChild(ir);
  right.appendChild(el('h5', '', 'Colour (armband)'));
  const cr = el('div', 'cr-row'); right.appendChild(cr);
  right.appendChild(el('h5', '', 'Ink'));
  const dr = el('div', 'cr-row'); right.appendChild(dr);
  const go = el('div', 'cr-row'); go.style.marginTop = '18px'; right.appendChild(go);

  const draw = () => {
    const ap = { ...g.player.ap, accent: color, ink: `c:${design}:${initials}` };
    drawPortrait(pv.getContext('2d')!, ap, 440, 'neutral');
    blurb.innerHTML = `<b style="color:var(--ink)">${esc(name) || '—'}</b> <span class="fx-tag">${esc(initials)}</span><br>${DESIGNS.find((d) => d.id === design)!.desc} Every man gets the ink on the neck and a strip of ${CREW_COLORS.find((c) => c.hex === color)!.name.toLowerCase()} on the sleeve.`;
    cr.querySelectorAll('.sw').forEach((b) => b.classList.toggle('on', (b as HTMLElement).dataset.c === color));
    dr.querySelectorAll('.ds').forEach((b) => b.classList.toggle('on', (b as HTMLElement).dataset.d === design));
  };
  const fillSug = () => {
    sug.innerHTML = '';
    for (const n of names(5)) { const b = el('button', 'btn', n); b.onclick = () => { name = n; ni.value = n; if (!initEdited) { initials = initialsOf(n); ii.value = initials; } draw(); }; sug.appendChild(b); }
    const more = el('button', 'btn', 'More…'); more.onclick = fillSug; sug.appendChild(more);
  };
  ni.oninput = () => { name = ni.value; if (!initEdited) { initials = initialsOf(name); ii.value = initials; } draw(); };
  ii.oninput = () => { initials = ii.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4); initEdited = true; draw(); };
  auto.onclick = () => { initEdited = false; initials = initialsOf(name); ii.value = initials; draw(); };
  for (const c of CREW_COLORS) { const b = el('button', 'btn sw'); b.dataset.c = c.hex; b.title = c.name; b.style.background = c.hex; b.onclick = () => { color = c.hex; draw(); }; cr.appendChild(b); }
  for (const d of DESIGNS) {
    const b = el('button', 'btn ds'); b.dataset.d = d.id; b.title = d.desc;
    const cv = document.createElement('canvas'); cv.width = 88; cv.height = 88;
    const x = cv.getContext('2d')!; x.fillStyle = x.strokeStyle = '#e8e2cf'; drawCrewMark(x, d.id, 44, 14, 4.2);
    b.append(cv, el('span', '', d.name));
    b.onclick = () => { design = d.id; draw(); };
    dr.appendChild(b);
  }
  const ok = el('button', 'btn primary', 'Found it') as HTMLButtonElement;
  ok.onclick = () => {
    if (!name.trim()) { ni.focus(); return; }
    hud.closeModal();
    C.found({ name: name.trim(), initials: initials || initialsOf(name), color, design });
  };
  const cancel = el('button', 'btn', 'Not yet');
  cancel.onclick = () => hud.closeModal();
  go.append(ok, cancel);
  fillSug(); draw();
  hud.openModal(p);
}
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
