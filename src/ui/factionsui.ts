// Greywater — UI for the underworld systems: in-world gang armbands, status chips, the Factions journal tab,
// gang markets and the card table.
import type { Game } from '../game/game';
import { el, clamp } from '../core/util';
import { FACTIONS, FIDS, FID, GUARD_PROFILES } from '../data/factions';
import { ITEMS } from '../data/items';
import { NAMED } from '../data/characters';
import { drawPortrait } from '../render/people';
import { itemIcon } from './icons';
import { EVENT_NAMES, EventId } from '../game/events';
import { MARKETS } from '../game/economy';

const CSS = `
.fx-status { position:absolute; left:16px; width:250px; display:flex; flex-direction:column; gap:4px; }
.fx-chip { background:var(--panel); border:1px solid var(--line); border-left:3px solid var(--c,#888); padding:5px 10px; font-family:var(--head); font-size:12px; letter-spacing:.06em; color:var(--ink); border-radius:2px; line-height:1.35; }
.fx-chip small { display:block; color:var(--ink-dim); font-family:var(--body); letter-spacing:0; font-size:12px; }
.fx-guardhint { position:absolute; bottom:136px; left:50%; transform:translateX(-50%); background:rgba(14,18,22,.8); border:1px solid var(--line); padding:4px 12px; font-size:13px; border-radius:3px; white-space:nowrap; font-family:var(--head); letter-spacing:.05em; }
.fx-guardhint b { color:var(--amber); font-weight:500; }
.fx-overlay { position:absolute; inset:0; width:100%; height:100%; pointer-events:none; }
.fx-fac { display:grid; grid-template-columns:96px 1fr 210px; gap:16px; padding:14px 10px; border-bottom:1px solid var(--line); border-left:4px solid var(--c); margin-bottom:6px; background:rgba(0,0,0,.18); }
.fx-fac canvas { width:96px; height:96px; border-radius:2px; }
.fx-fac h4 { margin:0; font-family:var(--head); font-size:20px; letter-spacing:.08em; text-transform:uppercase; }
.fx-fac .creed { font-family:var(--type); color:var(--ink-dim); font-size:14px; margin:2px 0 6px; }
.fx-fac p { margin:4px 0; font-size:13px; color:var(--ink-dim); line-height:1.45; }
.fx-fac ul { margin:4px 0 0; padding-left:18px; font-size:13px; color:var(--ink); line-height:1.5; }
.fx-stand { font-family:var(--head); letter-spacing:.06em; font-size:13px; }
.fx-stand .fx-big { font-size:26px; color:var(--c); line-height:1.1; }
.fx-sbar { height:6px; background:rgba(255,255,255,.08); position:relative; margin:6px 0 8px; border-radius:3px; }
.fx-sbar i { position:absolute; top:0; bottom:0; border-radius:3px; }
.fx-sbar:after { content:''; position:absolute; left:50%; top:-3px; bottom:-3px; width:1px; background:rgba(255,255,255,.3); }
.fx-tag { display:inline-block; padding:1px 7px; border-radius:2px; font-size:11px; letter-spacing:.1em; text-transform:uppercase; font-family:var(--head); background:rgba(255,255,255,.08); margin:2px 4px 2px 0; }
.fx-guards { display:grid; grid-template-columns:1fr 1fr; gap:8px; }
.fx-guard { border:1px solid var(--line); padding:8px 12px; border-radius:3px; font-size:13px; color:var(--ink-dim); background:rgba(0,0,0,.18); }
.fx-guard b { font-family:var(--head); letter-spacing:.06em; color:var(--ink); font-weight:500; font-size:15px; }
.fx-card { width:120px; height:168px; border-radius:10px; background:#f4efe2; color:#1c1c1c; display:inline-flex; flex-direction:column; justify-content:space-between; padding:10px 12px; box-shadow:0 8px 24px rgba(0,0,0,.5); font-family:Georgia,serif; position:relative; }
.fx-card .r { font-size:30px; font-weight:bold; line-height:1; }
.fx-card .s { font-size:56px; text-align:center; line-height:1; }
.fx-card.red { color:#b3261e; }
.fx-card.back { background:repeating-linear-gradient(45deg,#6e2a24 0 8px,#5a211c 8px 16px); border:4px solid #f4efe2; }
.fx-felt { background:radial-gradient(ellipse at center,#24513a,#16301f); border:1px solid #0c1a11; border-radius:8px; padding:22px; display:flex; gap:26px; align-items:center; justify-content:center; min-height:200px; }
.fx-odds { display:grid; grid-template-columns:1fr 1fr; gap:10px; margin-top:14px; }
.fx-odds button { padding:12px; text-align:left; }
.fx-odds button small { display:block; font-family:var(--body); text-transform:none; letter-spacing:0; color:var(--ink-dim); font-size:13px; margin-top:4px; }
.fx-odds button.primary small { color:#3b2a0c; }
.fx-stakes { display:flex; gap:6px; align-items:center; margin-top:14px; flex-wrap:wrap; }
.fx-stakes .btn.on { border-color:var(--amber); color:var(--amber); }
.fx-hist { font-family:var(--type); font-size:14px; color:var(--ink-dim); margin-top:12px; min-height:40px; }
.fx-trend.up { color:var(--red); } .fx-trend.down { color:var(--green); } .fx-trend.flat { color:var(--ink-faint); }
`;

const BUILD_W = [0.9, 1, 1.15, 1.12];
interface FxState { cv: HTMLCanvasElement; status: HTMLElement; hint: HTMLElement; cam: { x: number; y: number }; last: number; zoom: number; zoomT: number; chipT: number }
const states = new WeakMap<object, FxState>();

function ensureCss() {
  if (document.getElementById('fx-css')) return;
  const s = document.createElement('style'); s.id = 'fx-css'; s.textContent = CSS; document.head.appendChild(s);
}

/** Called every frame from HUD.update. */
export function fxFrame(hud: any, g: Game) {
  ensureCss();
  let st = states.get(hud);
  if (!st) {
    const cv = document.createElement('canvas'); cv.className = 'fx-overlay';
    const status = el('div', 'fx-status'); const hint = el('div', 'fx-guardhint'); hint.style.display = 'none';
    hud.hud.prepend(cv); hud.hud.append(status, hint);
    st = { cv, status, hint, cam: { x: g.player.x, y: g.player.y - 16 }, last: performance.now(), zoom: 2, zoomT: 0, chipT: 0 };
    states.set(hud, st);
  }
  const now = performance.now();
  const dt = Math.min(0.05, (now - st.last) / 1000); st.last = now;
  st.zoomT -= dt;
  if (st.zoomT <= 0) { st.zoomT = 0.25; try { st.zoom = JSON.parse(localStorage.getItem('greywater_settings') || '{}').zoom || 2; } catch { st.zoom = 2; } }
  st.cam.x += (g.player.x - st.cam.x) * Math.min(1, dt * 6);
  st.cam.y += (g.player.y - 16 - st.cam.y) * Math.min(1, dt * 6);
  drawOverlay(st, g, dt);
  st.chipT -= dt;
  if (st.chipT <= 0) { st.chipT = 0.2; updateChips(hud, st, g); }
}

function drawOverlay(st: FxState, g: Game, _dt: number) {
  const cv = st.cv, dpr = Math.min(window.devicePixelRatio || 1, 2);
  const W = window.innerWidth, H = window.innerHeight;
  if (cv.width !== W * dpr || cv.height !== H * dpr) { cv.width = W * dpr; cv.height = H * dpr; }
  const c = cv.getContext('2d')!;
  c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, cv.width, cv.height);
  if (g.ended || (g.ui as any).modal?.querySelector?.('.card')) return;
  const z = st.zoom;
  c.setTransform(dpr * z, 0, 0, dpr * z, dpr * (W / 2 - st.cam.x * z), dpr * (H / 2 - st.cam.y * z));
  const vw = W / z / 2 + 40, vh = H / z / 2 + 60;
  for (const p of g.people) {
    const acc = p.ap.accent;
    if (!acc || p.hidden || p.sleeping || p.ko > 0) continue;
    if (p.ap.outfit !== 'inmate') continue;
    if (Math.abs(p.x - st.cam.x) > vw || Math.abs(p.y - st.cam.y) > vh) continue;
    const light = g.lightAt(p.x, p.y - 12);
    const cx = Math.cos(p.dir), sy = Math.sin(p.dir);
    const face = Math.abs(cx) > Math.abs(sy) ? (cx > 0 ? 'r' : 'l') : sy > 0 ? 'd' : 'u';
    const walk = p.moving ? p.walk : 0;
    const sw = Math.sin(walk) * (walk ? 1 : 0), arm = sw * 3.5;
    const bw = BUILD_W[p.ap.build] ?? 1, tw = 16 * bw, ty = -19;
    let ax: number, ay: number;
    if (face === 'd') { ax = -tw / 2 - 3.5; ay = ty + 4.5 + arm * 0.4; }
    else if (face === 'u') { ax = tw / 2 - 1.5; ay = ty + 4.5 - arm * 0.4; }
    else { ax = -2.5 + arm; ay = ty + 4.5; }
    c.globalAlpha = 0.35 + 0.65 * clamp(light * 1.3, 0, 1);
    c.fillStyle = 'rgba(10,10,12,0.55)'; c.fillRect(p.x + ax - 0.6, p.y + ay - 0.6, 6.2, 4.4);
    c.fillStyle = acc; c.fillRect(p.x + ax, p.y + ay, 5, 3.2);
    c.fillStyle = 'rgba(255,255,255,0.22)'; c.fillRect(p.x + ax, p.y + ay, 5, 0.8);
    c.fillStyle = acc; c.fillRect(p.x + ax + (face === 'u' || face === 'r' ? 3.6 : 0.2), p.y + ay + 3, 1.4, 2.6); // knot tail
  }
  c.globalAlpha = 1;
  // the drop bundle
  const d = g.uw.drop;
  if (d) {
    let x = d.x, y = d.y, h = 0;
    if (g.time < d.land) { const f = clamp(d.t / 1.1, 0, 1); y = d.y + (1 - f) * 110; h = Math.sin(f * Math.PI) * 70; }
    c.fillStyle = 'rgba(0,0,0,0.3)'; c.beginPath(); c.ellipse(x, y, 7, 3, 0, 0, 7); c.fill();
    c.fillStyle = '#4a5866'; c.beginPath(); c.roundRect(x - 6, y - 8 - h, 12, 8, 3); c.fill();
    c.fillStyle = '#2f3a45'; c.fillRect(x - 1, y - 8 - h, 2, 8);
    if (g.time >= d.land) { const pu = (performance.now() / 600) % 1; c.strokeStyle = `rgba(224,164,58,${0.6 * (1 - pu)})`; c.lineWidth = 1.2; c.beginPath(); c.arc(x, y - 4, 8 + pu * 14, 0, 7); c.stroke(); }
  }
}

function updateChips(hud: any, st: FxState, g: Game) {
  const u = g.uw, s = u.s;
  const vit: HTMLElement | undefined = hud.vitals;
  st.status.style.top = `${vit ? vit.offsetTop + vit.offsetHeight + 8 : 340}px`;
  const chips: string[] = [];
  const chip = (c: string, h: string, sub = '') => chips.push(`<div class="fx-chip" style="--c:${c}">${h}${sub ? `<small>${sub}</small>` : ''}</div>`);
  if (s.joined) chip(FACTIONS[s.joined].accent, `${FACTIONS[s.joined].name} · member`, s.hit ? 'Somebody has a grudge. Stay near your crew.' : '');
  else if (s.init) chip(FACTIONS[s.init.fid].accent, `Initiation · ${FACTIONS[s.init.fid].name}`, s.init.ready ? `Done — see ${FACTIONS[s.init.fid].leader === 'viktor' ? 'the Clerk' : FACTIONS[s.init.fid].leaderName.split('"')[1] || 'their leader'}.` : s.init.fid === 'count' ? `${s.init.clean}/3 clean days` : s.init.fid === 'table' ? `Hold the parcel until Day ${s.init.day + 2}` : 'Drop a Table man in the yard');
  if (s.job) chip(FACTIONS[s.job.fid].accent, `Errand · ${FACTIONS[s.job.fid].short}${s.job.done ? ' · done' : ''}`, s.job.done ? 'Go back and get paid.' : s.job.kind === 'lookout' ? `${s.job.text} (${Math.floor(s.job.progress)}/30 min)` : s.job.text);
  if (s.debt) chip('#d4503f', `Owe the Clerk $${s.debt.owed}`, s.debt.strikes ? `${s.debt.strikes} missed · due ${u.eco.dueText()}` : `due ${u.eco.dueText()}`);
  if (s.snitch > 0) chip('#d4503f', 'Labelled a snitch', 'Inmates talk about you. Some want you hurt.');
  else if (s.hit && !s.joined) chip('#d4503f', `${FACTIONS[s.hit.fid].name} wants you hurt`, 'Expect it in the yard or at free time.');
  for (const f of u.guards.activeFavours()) chip('#6fa6c9', f);
  if (u.yardClosed) chip('#e0a43a', 'Yard closed after the fight');
  if (u.blackout) chip('#6fa6c9', 'Blackout', 'Towers dark, rooms dark. Guards see less.');
  if (u.ev.visitOpen()) chip('#6fbf73', 'You have a visitor', 'Intake door, Main Hallway — until 11:30');
  if (u.approach) chip('#e8812c', 'Someone wants a word', 'Talk to him — or walk away.');
  const html = chips.join('');
  if (st.status.innerHTML !== html) st.status.innerHTML = html;
  // guard hint
  let hint = '';
  let best = 130;
  for (const p of u.guards.guardList()) {
    if (p.hidden) continue;
    const d = Math.hypot(p.x - g.player.x, p.y - g.player.y);
    if (d > best) continue;
    const w = u.guards.knowWord(p);
    if (!w) continue;
    best = d;
    hint = `${p.name} — <b>${w}</b>${w === 'takes bribes' ? ` (${GUARD_PROFILES[p.name]?.wants === 'cigs' ? 'cigarettes only' : GUARD_PROFILES[p.name]?.wants === 'money' ? 'cash only' : 'cash or smokes'})` : ''}`;
  }
  st.hint.style.display = hint && !hud.modal ? 'block' : 'none';
  if (hint && st.hint.innerHTML !== hint) st.hint.innerHTML = hint;
}

// ───────────────────────── Journal tab ─────────────────────────
export function renderFactionsTab(g: Game, c: HTMLElement) {
  ensureCss();
  const u = g.uw, s = u.s;
  c.appendChild(el('div', 'desc', 'Greywater runs on three crews and a lot of cigarettes. You don\'t have to join anybody — but everybody notices who you stand next to. Standing rises with favours, trade and errands; it falls when you hit their people, take what\'s theirs, or talk to guards. Members wear their colour on the sleeve.'));
  for (const f of FIDS) {
    const F = FACTIONS[f], v = s.stand[f];
    const row = el('div', 'fx-fac'); row.style.setProperty('--c', F.accent);
    const cv = document.createElement('canvas'); cv.width = 192; cv.height = 192;
    const lead = NAMED.find((n) => n.key === F.leader);
    if (lead) drawPortrait(cv.getContext('2d')!, lead.ap, 192);
    const metLeader = g.flags[`met_${F.leader}`] || (f === 'table' && g.flags.met_clerk);
    const members = u.memberList(f).filter((p) => !p.hidden).length;
    const mid = el('div', '', `<h4 style="color:${F.accent}">${F.name}</h4><div class="creed">${F.creed}</div>
      <p>${F.blurb}</p>
      <p><b style="color:var(--ink)">Leader:</b> ${metLeader ? F.leaderName : 'someone you haven\'t met yet'} · <b style="color:var(--ink)">Members:</b> ${members} · <b style="color:var(--ink)">Turf:</b> ${F.turfName.yard} (yard), ${F.turfName.free} (evenings)</p>
      <p><b style="color:var(--ink)">What they offer:</b></p><ul>${F.offers.map((o) => `<li>${o}</li>`).join('')}</ul>
      <p><b style="color:var(--ink)">To join:</b> ${F.initiation} <i>(Needs standing ${F.joinNeed}+.)</i></p>`);
    const word = u.standingWord(f);
    const right = el('div', 'fx-stand', `<div>Your standing</div><div class="fx-big">${v > 0 ? '+' : ''}${Math.round(v)}</div><div class="fx-sbar"><i style="${v >= 0 ? `left:50%;width:${v / 2}%` : `left:${50 + v / 2}%;width:${-v / 2}%`};background:${v >= 0 ? F.accent : 'var(--red)'}"></i></div>
      <span class="fx-tag" style="${s.joined === f ? `background:${F.accent};color:#111` : ''}">${word}</span>${F.rivals.length ? `<span class="fx-tag">Rivals: ${F.rivals.map((r) => FACTIONS[r].short).join(', ')}</span>` : '<span class="fx-tag">Neutral to all</span>'}
      ${MARKETS[f] ? `<p style="margin-top:10px">Market: <b style="color:var(--ink)">${MARKETS[f]!.title}</b> (via ${MARKETS[f]!.keeper})${u.eco.refuses(f) ? ' — <span style="color:var(--red)">won\'t trade with you</span>' : u.eco.discount(f) < 1 ? ` — ${Math.round((1 - u.eco.discount(f)) * 100)}% off for you` : ''}</p>` : '<p style="margin-top:10px">They don\'t sell. They remember.</p>'}`);
    row.append(cv, mid, right); c.appendChild(row);
  }
  // your business
  c.appendChild(el('h3', '', 'Your business'));
  const biz: string[] = [];
  if (s.job) biz.push(`<b>Errand for ${FACTIONS[s.job.fid].name}:</b> ${s.job.text}${s.job.done ? ' <span style="color:var(--green)">— done, go get paid</span>' : ''}`);
  if (s.debt) biz.push(`<b>Debt:</b> $${s.debt.owed} to the Clerk, due ${u.eco.dueText()}${s.debt.strikes ? ` — <span style="color:var(--red)">${s.debt.strikes} missed payment${s.debt.strikes > 1 ? 's' : ''}</span>` : ''}. Late payments grow 25% a day; the second strike sends someone large.`);
  if (s.snitch) biz.push(`<b style="color:var(--red)">Snitch label.</b> ${s.snitch} time${s.snitch > 1 ? 's' : ''} somebody worked out you talked. The Long Count won't take you. Everyone else watches their mouth.`);
  biz.push(`<b>Cigarettes:</b> ${u.eco.packs()} pack${u.eco.packs() === 1 ? '' : 's'} on you. Today a pack is worth <b>$${u.eco.cigPrice()}</b> — gangs and some guards take them instead of cash.`);
  biz.push(`<b>Card game:</b> Over/Under at the Table's card table (Canteen, north-west) after dinner. Honest odds, the house keeps 10%.`);
  c.appendChild(el('div', 'desc', biz.join('<br>')));
  if (s.intel.length) {
    c.appendChild(el('h3', '', 'Things you\'ve heard'));
    c.appendChild(el('div', 'desc', s.intel.map((i) => `• ${i.text} <i style="color:var(--ink-faint)">(${FACTIONS[i.fid].name})</i>`).join('<br>') + '<br><i>A guard would pay for this — in heat off your back, or days off your sentence if he\'s honest. Crews find out more often than you\'d think.</i>'));
  }
  // guards
  c.appendChild(el('h3', '', 'Guards'));
  const gw = el('div', 'fx-guards');
  for (const p of u.guards.guardList()) {
    const k = u.guards.st(p).know, pr = u.guards.profile(p);
    const word = u.guards.knowWord(p);
    const col = !word ? 'var(--ink-faint)' : pr.disp === 'corruptible' ? 'var(--amber)' : pr.disp === 'sadistic' ? 'var(--red)' : 'var(--blue)';
    const body = k === 'unknown' ? 'Unknown. Ask around, or size him up in conversation (CHA).' : k === 'rumoured' ? `Rumour: "${pr.rumour}"` : pr.quirk;
    gw.appendChild(el('div', 'fx-guard', `<b>${p.name}</b> <span class="fx-tag" style="color:${col}">${word || 'unknown'}</span><br>${body}`));
  }
  c.appendChild(gw);
  // today
  const today = s.events.day === g.day ? s.events.list.filter((e) => e.done).map((e) => EVENT_NAMES[e.id as EventId]) : [];
  if (s.log.length || today.length) {
    c.appendChild(el('h3', '', 'Around Greywater'));
    c.appendChild(el('div', 'desc', (today.length ? `<b>Today:</b> ${today.join(' · ')}<br>` : '') + s.log.slice(0, 8).map((l) => `<span style="color:var(--ink-faint)">Day ${l.day}</span> — ${l.text}`).join('<br>')));
  }
}

// ───────────────────────── market ─────────────────────────
export function openMarket(g: Game, f: FID) {
  ensureCss();
  const hud = g.ui as any, u = g.uw, m = MARKETS[f]!;
  if (u.eco.refuses(f)) { g.notify(`${m.keeper} looks through you. ${FACTIONS[f].name} won't trade with you.`, 'warn'); return; }
  const p = el('div', 'panel big'); p.style.height = 'auto'; p.style.maxHeight = '88vh'; p.style.width = 'min(780px,94vw)'; p.style.borderTop = `3px solid ${FACTIONS[f].accent}`;
  let tab: 'buy' | 'sell' = 'buy';
  const render = () => {
    const cp = u.eco.cigPrice();
    const disc = u.eco.discount(f);
    p.innerHTML = `<button class="close-x">✕</button><h2>${m.title}</h2><div class="cr-sub">${m.note} · You have <b style="color:var(--amber)">$${g.money}</b> and <b style="color:var(--amber)">${u.eco.packs()} packs</b> · a pack is worth $${cp} today${disc < 1 ? ` · your discount ${Math.round((1 - disc) * 100)}%` : ''}</div>`;
    p.querySelector('.close-x')!.addEventListener('click', () => hud.closeModal());
    const tabs = el('div', 'tabs');
    for (const [k, n] of [['buy', 'Buy'], ['sell', 'Sell']] as const) { const b = el('button', 'tab' + (tab === k ? ' on' : ''), n); b.onclick = () => { tab = k; render(); }; tabs.appendChild(b); }
    p.appendChild(tabs);
    const c = el('div', 'content');
    if (tab === 'buy') {
      for (const it of m.items) {
        const d = ITEMS[it.id];
        const locked = it.need !== undefined && u.s.stand[f] < it.need && u.s.joined !== f;
        const price = u.eco.buyPrice(f, it.id, it.base);
        const packs = u.eco.packCost(price);
        const tr = u.eco.trend(f, it.id);
        const row = el('div', 'shop-row'); row.style.gridTemplateColumns = '46px 1fr auto auto auto';
        row.innerHTML = `<img src="${itemIcon(it.id)}"><div><b>${d.name}</b>${d.contraband ? ' <span style="color:var(--red);font-size:12px">CONTRABAND</span>' : ''}<div class="desc" style="min-height:0">${locked ? `They don't sell this to just anybody. (Standing ${it.need}+)` : d.desc}</div></div><span class="price">$${price} <span class="fx-trend ${tr}">${tr === 'up' ? '▲' : tr === 'down' ? '▼' : '–'}</span></span>`;
        const b1 = el('button', 'btn', 'Cash') as HTMLButtonElement; b1.disabled = locked || g.money < price;
        b1.onclick = () => { if (g.give(it.id)) { g.money -= price; u.adjust(f, 1, '', true); render(); } };
        const b2 = el('button', 'btn', `${packs} pk`) as HTMLButtonElement; b2.disabled = locked || it.id === 'cigs' || u.eco.packs() < packs; b2.title = 'Pay in cigarettes';
        b2.onclick = () => { u.eco.takePacks(packs); if (!g.give(it.id)) for (let i = 0; i < packs; i++) g.give('cigs'); else u.adjust(f, 1, '', true); render(); };
        row.append(b1, b2); c.appendChild(row);
      }
      c.appendChild(el('div', 'desc', '<i>Prices move every day. A shakedown makes everything dear; a drop that gets through makes it cheap. ▲ dearer than yesterday · ▼ cheaper.</i>'));
    } else {
      let any = false;
      g.inv.forEach((id, i) => {
        if (!id) return;
        const v = u.eco.sellPrice(f, id);
        if (!v) return;
        any = true;
        const row = el('div', 'shop-row');
        row.innerHTML = `<img src="${itemIcon(id)}"><div><b>${ITEMS[id].name}</b>${ITEMS[id].contraband ? ' <span style="color:var(--red);font-size:12px">HOT</span>' : ''}</div><span class="price">$${v}</span>`;
        const b = el('button', 'btn', 'Sell'); b.onclick = () => { g.inv[i] = null; g.money += v; u.adjust(f, 1, '', true); render(); };
        row.appendChild(b); c.appendChild(row);
      });
      if (!any) c.appendChild(el('div', 'desc', 'Nothing in your pockets they\'d want.'));
      c.appendChild(el('div', 'desc', `<i>${f === 'pier' ? 'Pier Nine pays well for hot goods — tools, wire, pills.' : 'The Table buys cigarettes back at a fair rate and contraband at a cautious one.'}</i>`));
    }
    p.appendChild(c);
  };
  render();
  hud.openModal(p);
}

/** Adds a "pay in packs" button to the original shops (Wrench / Viktor). */
export function shopPacksButton(g: Game, row: HTMLElement, id: string, price: number, rerender: () => void) {
  const u = g.uw, n = u.eco.packCost(price);
  if (id === 'cigs') return;
  const b = el('button', 'btn', `${n} pk`) as HTMLButtonElement; b.title = `Pay ${n} pack${n > 1 ? 's' : ''} of cigarettes`;
  b.disabled = u.eco.packs() < n;
  b.onclick = () => { u.eco.takePacks(n); if (!g.give(id)) for (let i = 0; i < n; i++) g.give('cigs'); rerender(); };
  row.style.gridTemplateColumns = '46px 1fr auto auto auto';
  row.appendChild(b);
}

// ───────────────────────── card table ─────────────────────────
const RANKS = ['', '', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'];
const SUITS = ['♠', '♥', '♣', '♦'];
const cardHtml = (c: number, back = false) => {
  if (back) return '<div class="fx-card back"></div>';
  const r = c >> 2, s = c & 3;
  return `<div class="fx-card ${s % 2 ? 'red' : ''}"><div class="r">${RANKS[r]}</div><div class="s">${SUITS[s]}</div><div class="r" style="transform:rotate(180deg)">${RANKS[r]}</div></div>`;
};

export function openGamble(g: Game) {
  ensureCss();
  const hud = g.ui as any, u = g.uw, eco = u.eco;
  if (!eco.deck.length) eco.shuffle();
  const dealer = u.memberList('table').find((p) => !p.key && u.available(p));
  const dname = dealer ? u.nameOf(dealer) : 'The dealer';
  const p = el('div', 'panel'); p.style.width = 'min(720px,94vw)'; p.style.borderTop = `3px solid ${FACTIONS.table.accent}`;
  let usePacks = false, stake = 5;
  let hist: string[] = [`${dname} squares the deck. "Over or under. Ties go to the house. The house keeps a tenth. That's all the rules there are."`];
  let shown: { prev: number; next: number } | null = null;
  const render = () => {
    const gs = u.s.gamble.day === g.day ? u.s.gamble : { hands: 0, net: 0 };
    const o = eco.odds();
    const stakes = usePacks ? [1, 2, 3] : [2, 5, 10, 20];
    if (!stakes.includes(stake)) stake = stakes[0];
    const can = usePacks ? eco.packs() >= stake : g.money >= stake;
    const pay = (pr: number) => eco.payout(pr, stake);
    const unit = (n: number) => (usePacks ? `${n} pack${n === 1 ? '' : 's'}` : `$${n}`);
    p.innerHTML = `<button class="close-x">✕</button><h2>Over / Under</h2><div class="cr-sub">The Table's card game · ${dname} deals · hands tonight ${gs.hands}/10 · net ${gs.net >= 0 ? '+' : ''}$${Math.round(gs.net)}</div>`;
    p.querySelector('.close-x')!.addEventListener('click', () => hud.closeModal());
    const felt = el('div', 'fx-felt', shown ? `${cardHtml(shown.prev)}<div style="font-family:var(--head);letter-spacing:.2em;color:#cfe3d2">→</div>${cardHtml(shown.next)}` : `${cardHtml(eco.current)}${cardHtml(0, true)}`);
    p.appendChild(felt);
    const info = el('div', 'desc', `Showing <b style="color:var(--ink)">${RANKS[eco.current >> 2]}${SUITS[eco.current & 3]}</b>. ${eco.deck.length} cards left in the shoe. Will the next card be higher or lower? Odds are counted from the cards actually left. Ties lose. Payouts are fair odds minus 10%.`);
    info.style.minHeight = '0'; info.style.marginTop = '12px'; p.appendChild(info);
    const st = el('div', 'fx-stakes');
    st.appendChild(el('span', 'desc', 'Stake:')).style.minHeight = '0';
    for (const s of stakes) { const b = el('button', 'btn' + (s === stake ? ' on' : ''), unit(s)); b.onclick = () => { stake = s; render(); }; st.appendChild(b); }
    const tog = el('button', 'btn', usePacks ? 'Bet cash instead' : 'Bet cigarettes instead'); tog.style.marginLeft = 'auto'; tog.onclick = () => { usePacks = !usePacks; render(); }; st.appendChild(tog);
    p.appendChild(st);
    const odds = el('div', 'fx-odds');
    const closed = gs.hands >= 10;
    for (const side of ['hi', 'lo'] as const) {
      const pr = side === 'hi' ? o.hi : o.lo;
      const w = pay(pr);
      const b = el('button', 'btn' + (w > 0 && can && !closed ? ' primary' : ''), `${side === 'hi' ? 'Higher' : 'Lower'} — ${Math.round(pr * 100)}%<small>${w > 0 ? `Win +${unit(w)} · lose −${unit(stake)}` : 'Odds too short to pay on this stake'}</small>`) as HTMLButtonElement;
      b.disabled = !can || w <= 0 || closed;
      b.onclick = () => {
        const r = eco.play(side, stake, usePacks);
        if (!r) return;
        shown = { prev: r.prev, next: r.next };
        const nm = (c: number) => `${RANKS[c >> 2]}${SUITS[c & 3]}`;
        hist.unshift(`${nm(r.prev)} → ${nm(r.next)}: ${r.won ? `<span style="color:var(--green)">you win ${unit(r.delta)}</span>` : `<span style="color:var(--red)">you lose ${unit(stake)}</span>`}${r.won && r.delta >= stake * 2 ? ` · ${dname}: "${g.pick(['Lucky.', 'Hm.', 'Don\'t get used to that.'])}"` : !r.won && g.rng.chance(0.3) ? ` · ${dname}: "${g.pick(['House thanks you.', 'Next one\'s yours. Probably.', 'Unlucky.'])}"` : ''}`);
        hist = hist.slice(0, 5);
        render();
        setTimeout(() => { shown = null; if (hud.modal?.contains(p)) render(); }, 1100);
      };
      odds.appendChild(b);
    }
    p.appendChild(odds);
    const row = el('div', 'fx-stakes');
    const burn = el('button', 'btn', 'Burn a card (free)'); burn.title = 'Skip this card'; burn.onclick = () => { eco.burn(); hist.unshift(`${dname} burns the card. "Your call."`); render(); };
    row.appendChild(burn);
    row.appendChild(el('span', 'desc', `Tie chance ${Math.round(o.tie * 100)}% (house) · You have $${g.money} and ${eco.packs()} packs`)).style.minHeight = '0';
    p.appendChild(row);
    p.appendChild(el('div', 'fx-hist', (closed ? [`${dname}: "That's ten. Table's closed for you tonight."`, ...hist] : hist).join('<br>')));
  };
  render();
  hud.openModal(p);
}
