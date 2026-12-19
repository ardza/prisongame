// Greywater — yard UI: the court menu and the Dock Boys' book, run-it-up and settle-up screens, the Respect
// journal tab, yard status chips (owned / punk / markers), and the canvas side of basketball (ball, rim, net,
// the shot meter, scoreboard). Buttons are plain DOM so padnav.ts focuses them for the controller.
import type { Game } from '../game/game';
import type { Person } from '../game/person';
import type { Bet, Hooper, Mode } from '../game/hoops';
import { RIM, DEEP, COURT_RECT } from '../game/hoops';
import { el, clamp } from '../core/util';
import { ITEMS } from '../data/items';
import { FACTIONS } from '../data/factions';
import { clean } from '../core/profanity';
import { JAW, BOOK, POSTGAME, RANKS, PREDATORS, CHORES, poss } from '../data/dialogue_yard';
import { pt } from './glyphs';
import { TILE } from '../world/map';

const CSS = `
.yd-row { display:flex; flex-wrap:wrap; gap:6px; margin:6px 0 10px; }
.yd-row .btn { flex:1 1 auto; min-width:120px; text-align:left; padding:9px 12px; }
.yd-row .btn small { display:block; font-family:var(--body); text-transform:none; letter-spacing:0; color:var(--ink-dim); font-size:12px; margin-top:3px; }
.yd-row .btn.on { border-color:var(--amber); color:var(--amber); box-shadow:inset 0 0 0 1px var(--amber); }
.yd-row .btn.on small { color:var(--amber); }
.yd-lbl { font-family:var(--head); letter-spacing:.12em; text-transform:uppercase; font-size:12px; color:var(--ink-faint); margin-top:8px; }
.yd-quote { font-family:var(--type); color:var(--ink); font-size:15px; margin:6px 0; line-height:1.45; }
.yd-go { display:flex; gap:8px; margin-top:14px; }
.yd-go .btn { flex:1; padding:12px; }
.yd-chips { position:absolute; left:16px; width:250px; display:flex; flex-direction:column; gap:4px; pointer-events:none; }
.yd-rank { display:grid; grid-template-columns:1fr 240px; gap:18px; padding:14px; border-left:4px solid var(--amber); background:rgba(0,0,0,.18); margin-bottom:10px; }
.yd-rank h4 { margin:0; font-family:var(--head); font-size:28px; letter-spacing:.1em; text-transform:uppercase; color:var(--amber); }
.yd-ladder { display:flex; gap:3px; margin:10px 0 4px; }
.yd-ladder div { flex:1; height:8px; background:rgba(255,255,255,.08); border-radius:2px; position:relative; }
.yd-ladder div.on { background:var(--amber); }
.yd-ladder span { position:absolute; top:11px; left:0; font-family:var(--head); font-size:10px; letter-spacing:.08em; text-transform:uppercase; color:var(--ink-faint); white-space:nowrap; }
.yd-wolf { border:1px solid var(--line); padding:10px 12px; border-radius:3px; background:rgba(0,0,0,.18); margin-bottom:8px; font-size:13px; color:var(--ink-dim); line-height:1.45; }
.yd-wolf b { font-family:var(--head); letter-spacing:.06em; color:var(--ink); font-weight:500; font-size:15px; }
.yd-two { display:grid; grid-template-columns:1fr 1fr; gap:14px; }
`;
function css() { if (document.getElementById('yd-css')) return; const s = document.createElement('style'); s.id = 'yd-css'; s.textContent = CSS; document.head.appendChild(s); }
const hudOf = (g: Game) => g.ui as any;
const name = (p: Person) => p.nick || p.name.split(' ')[0];

// ───────────────────────── court menu & the book ─────────────────────────
type Stake = { kind: 'none' | 'cash' | 'packs' | 'item'; amt: number; item?: string };
const THEIR_ITEMS = ['hooch', 'meds', 'magazine', 'file', 'chocolate', 'tape'];

export function openCourt(g: Game) {
  css();
  const hud = hudOf(g), H = g.hoops;
  const pool = H.pool();
  const gaff = pool.find((p) => p.key === 'gaff');
  const book = g.npc('gaff') && !g.npc('gaff')!.hidden ? 'Gaff' : 'A Dock Boy with a notebook';
  const modes: { id: Mode; t: string; sub: string; need: number }[] = [
    { id: 'pickup', t: 'Pickup · 2 on 2', sub: 'First to 11 · ones and twos · ~2 min', need: 3 },
    { id: 'horse', t: 'H-O-R-S-E', sub: 'One on one · match his shots', need: 1 },
    { id: '21', t: '21', sub: 'Cutthroat, three of you · make it, take it', need: 2 },
    { id: 'shoot', t: 'Shoot around', sub: 'Just you and the rim · no book', need: 0 },
  ];
  let mode: Mode = pool.length >= 3 ? 'pickup' : pool.length >= 2 ? '21' : pool.length >= 1 ? 'horse' : 'shoot';
  let stake: Stake = { kind: 'none', amt: 0 };
  let reply = 0;
  const jaw = clean(g.pick(JAW.open));
  const refuse = H.welsher() ? `The book won't take your action until Day ${H.s.welshUntil + 1}. Welshers watch.` : g.uw.s.stand.pier < -40 && g.uw.s.joined !== 'pier' ? 'The Dock Boys won\'t book a man they hate. Play for pride.' : '';
  const picksFor = (m: Mode): Person[] => {
    if (m === 'shoot') return [];
    if (m === 'horse') return [gaff || pool[0]].filter(Boolean) as Person[];
    const ps = pool.slice(0, 3);
    if (gaff && !ps.includes(gaff)) ps[ps.length - 1] = gaff;
    // in pickup Gaff plays against you, never with you
    if (m === 'pickup' && gaff && ps[0] === gaff) [ps[0], ps[2]] = [ps[2], ps[0]];
    return ps;
  };
  const p = el('div', 'panel'); p.style.width = 'min(760px,94vw)'; p.style.borderTop = `3px solid ${FACTIONS.pier.accent}`;
  const render = () => {
    const picks = picksFor(mode);
    const lineup = mode === 'pickup' ? `You + ${name(picks[0])} vs ${name(picks[1])} + ${name(picks[2])}` : mode === '21' ? `You vs ${picks.map(name).join(' vs ')}` : mode === 'horse' ? `You vs ${name(picks[0])}` : 'Just you.';
    p.innerHTML = `<button class="close-x">✕</button><h2>The Court</h2><div class="cr-sub">Dock Boys' court. Their ball, their book. ${lineup}</div>`;
    p.querySelector('.close-x')!.addEventListener('click', () => hud.closeModal());
    p.appendChild(el('div', 'yd-lbl', 'Game'));
    const mr = el('div', 'yd-row');
    for (const m of modes) {
      const ok = pool.length >= m.need;
      const b = el('button', 'btn' + (mode === m.id ? ' on' : ''), `${m.t}<small>${ok ? m.sub : 'Not enough bodies on the court'}</small>`) as HTMLButtonElement;
      b.disabled = !ok; b.onclick = () => { mode = m.id; if (mode === 'shoot') stake = { kind: 'none', amt: 0 }; render(); };
      mr.appendChild(b);
    }
    p.appendChild(mr);
    if (mode !== 'shoot') {
      p.appendChild(el('div', 'yd-lbl', 'The book'));
      if (refuse) p.appendChild(el('div', 'desc', refuse));
      else {
        p.appendChild(el('div', 'desc', clean(BOOK.intro(book)))).style.minHeight = '0';
        const sr = el('div', 'yd-row');
        const opts: Stake[] = [{ kind: 'none', amt: 0 }, { kind: 'cash', amt: 5 }, { kind: 'cash', amt: 10 }, { kind: 'cash', amt: 20 }, { kind: 'packs', amt: 1 }, { kind: 'packs', amt: 2 }, { kind: 'packs', amt: 3 }];
        const contra = [...new Set(g.inv.filter((i) => i && ITEMS[i].contraband && !ITEMS[i].story && i !== 'cigs') as string[])];
        for (const it of contra.slice(0, 3)) opts.push({ kind: 'item', amt: 1, item: it });
        for (const o of opts) {
          const lab = o.kind === 'none' ? 'Play for pride' : o.kind === 'cash' ? `$${o.amt}` : o.kind === 'packs' ? `${o.amt} pack${o.amt > 1 ? 's' : ''}` : ITEMS[o.item!].name;
          const can = o.kind === 'none' || (o.kind === 'cash' ? g.money >= o.amt : o.kind === 'packs' ? g.uw.eco.packs() >= o.amt : true);
          const on = stake.kind === o.kind && stake.amt === o.amt && stake.item === o.item;
          const b = el('button', 'btn' + (on ? ' on' : ''), `${lab}<small>${o.kind === 'none' ? 'No money down' : o.kind === 'item' ? 'They\'ll put up something worth the same' : can ? `Win ${o.kind === 'cash' ? '$' + Math.floor(o.amt * 0.9) : Math.max(1, Math.floor(o.amt * 0.9)) + ' pk'} after the cut` : 'You don\'t have it'}</small>`) as HTMLButtonElement;
          b.disabled = !can; b.onclick = () => { stake = o; render(); };
          sr.appendChild(b);
        }
        p.appendChild(sr);
      }
      // jaw
      const opp = mode === 'pickup' ? picks[1] : picks[0];
      if (opp) {
        p.appendChild(el('div', 'yd-lbl', `${name(opp)} has something to say`));
        p.appendChild(el('div', 'yd-quote', `"${jaw}"`));
        const jr = el('div', 'yd-row');
        JAW.replies.forEach((r, i) => { const b = el('button', 'btn' + (reply === i ? ' on' : ''), clean(r.text)); b.onclick = () => { reply = i; render(); }; jr.appendChild(b); });
        p.appendChild(jr);
      }
    }
    const go = el('div', 'yd-go');
    const start = el('button', 'btn primary', mode === 'shoot' ? 'Grab a ball' : 'Check ball');
    start.onclick = () => {
      hud.closeModal();
      const picks2 = picksFor(mode);
      let bet: Bet | null = null;
      if (stake.kind !== 'none' && mode !== 'shoot' && !refuse) {
        const theirs = stake.kind === 'item' ? THEIR_ITEMS.filter((i) => ITEMS[i]).sort((a, b) => Math.abs(ITEMS[a].value - ITEMS[stake.item!].value) - Math.abs(ITEMS[b].value - ITEMS[stake.item!].value))[g.rng.int(0, 1)] : undefined;
        bet = { kind: stake.kind as Bet['kind'], amt: stake.amt, item: stake.item, theirItem: theirs, mult: 1, offered: false, pre: [0, 0], post: [0, 0], book };
      }
      if (mode !== 'shoot') {
        const r = JAW.replies[reply];
        if (r.rep) g.peck.addRep(r.rep, '', true);
        if (r.stand) g.uw.adjust('pier', r.stand, r.id === 'disrespect' ? 'you disrespected the Dock Boys on their own court' : '', r.id !== 'disrespect');
        if (r.id === 'disrespect') { const o = picks2[mode === 'pickup' ? 1 : 0]; if (o) { o.bark = g.pick(['Oh, it\'s like THAT.', 'Say that again after the game.', 'Write that down. I\'m writing that down.']); o.barkT = 3; } }
      }
      g.hoops.start(mode, bet, picks2);
    };
    const back = el('button', 'btn', 'Not today'); back.onclick = () => hud.closeModal();
    go.append(start, back); p.appendChild(go);
    p.appendChild(el('div', 'desc', `<i>${pt('Hold <b>Space</b> or the <b>left mouse button</b> to rise, let go in the green.', 'Hold {square} to rise, let go in the green.')} ${pt('<b>E</b>', '{cross}')} passes / calls for the ball in pickup. On defence, ${pt('<b>Space</b>', '{square}')} as he rises contests the shot. Walk off the court to quit.</i>`));
  };
  render();
  hud.openModal(p);
}

export function openRunItUp(g: Game, big: boolean) {
  css();
  const hud = hudOf(g), H = g.hoops, b = H.bet!;
  const p = el('div', 'panel'); p.style.width = 'min(560px,92vw)'; p.style.borderTop = `3px solid ${FACTIONS.pier.accent}`;
  p.innerHTML = `<h2>Run it up?</h2><div class="cr-sub">${H.scoreLine()} · stake ${H.stakeText()}</div>`;
  p.appendChild(el('div', 'yd-quote', clean(`${b.book}: "${g.pick(BOOK.runItUp)}"`)));
  p.appendChild(el('div', 'desc', '<i>Behind is where the hustle lives. Take the double, then stop missing.</i>'));
  const row = el('div', 'yd-go');
  const add = (t: string, m: number, primary = false) => { const x = el('button', 'btn' + (primary ? ' primary' : ''), t); x.onclick = () => { hud.closeModal(); H.runItUp(m); }; row.appendChild(x); };
  add(`Double it (${H.stakeText(b, 2)})`, 2, true);
  if (big) add(`Triple it (${H.stakeText(b, 3)})`, 3);
  add('No. Play it out.', 1);
  p.appendChild(row);
  H.offerPending = true;
  hud.openModal(p);
}

export interface GameResult { won: boolean; forfeit: boolean; hustled: boolean; mode: Mode; opps: Person[]; makes: number; shots: number }
export function openSettle(g: Game, r: GameResult, b: Bet | null, players: Hooper[]) {
  css();
  const hud = hudOf(g), H = g.hoops;
  if (r.mode === 'shoot') return;
  let line = 0;
  const lines = r.won ? POSTGAME.win : POSTGAME.loss;
  const p = el('div', 'panel'); p.style.width = 'min(640px,94vw)'; p.style.borderTop = `3px solid ${r.won ? 'var(--green)' : 'var(--red)'}`;
  const done = (choice: 'pay' | 'collect' | 'welsh' | 'cover' | null) => {
    H.pendingSettle = null;
    hud.closeModal();
    const L = lines[line];
    if (!r.forfeit) {
      if (L.rep) g.peck.addRep(L.rep, L.id === 'disrespect' ? 'you talked loud after winning' : '', L.rep < 2);
      if (L.stand) g.uw.adjust('pier', L.stand, L.id === 'disrespect' ? 'they won\'t forget that' : '', Math.abs(L.stand) < 5);
    }
    if (b && choice) H.settle(b, r.won, choice, r.opps);
    const big = !!b && r.won && H.owed(b) >= 20;
    if (!r.forfeit && r.won && H.soreLosers(r.opps, r.hustled, big, L.fight)) g.notify(r.hustled ? 'They worked out the hustle. Somebody wants his money back the hard way.' : 'Somebody\'s a sore loser.', 'warn');
    if (r.hustled && r.won) g.peck.addRep(3, 'you hustled the Dock Boys on their own court');
  };
  H.pendingSettle = () => done(!b ? null : r.won ? 'collect' : H.canPay(b) ? 'pay' : 'cover');
  const head = r.forfeit ? 'Forfeit' : r.won ? 'You win' : 'You lose';
  p.innerHTML = `<h2>${head}</h2><div class="cr-sub">${players.length ? scoreOf(H, players) : ''}${r.shots ? ` · you shot ${r.makes}/${r.shots}` : ''}${b ? ` · stake ${H.stakeText(b)}` : ''}</div>`;
  if (r.hustled) p.appendChild(el('div', 'yd-quote', clean(`${b?.book || 'The book'}: "${g.pick(BOOK.hustled)}"`)));
  if (!r.forfeit) {
    p.appendChild(el('div', 'yd-lbl', 'Say something'));
    const lr = el('div', 'yd-row');
    const draw = () => { lr.innerHTML = ''; lines.forEach((l, i) => { const x = el('button', 'btn' + (line === i ? ' on' : ''), clean(l.text)); x.onclick = () => { line = i; draw(); }; lr.appendChild(x); }); };
    draw(); p.appendChild(lr);
  }
  const go = el('div', 'yd-go');
  const add = (t: string, c: 'pay' | 'collect' | 'welsh' | 'cover' | null, primary = false, dis = false) => { const x = el('button', 'btn' + (primary ? ' primary' : ''), t) as HTMLButtonElement; x.disabled = dis; x.onclick = () => done(c); go.appendChild(x); };
  if (!b) add('Done', null, true);
  else if (r.won) add(`Collect (${H.stakeText(b)} less the house's tenth)`, 'collect', true);
  else {
    const can = H.canPay(b);
    add(can ? `Pay the book (${H.stakeText(b)})` : 'Pay the book (you don\'t have it)', 'pay', can, !can);
    if (!can) add(`Let Nickels cover it ($${Math.ceil(H.owed(b) * 1.5)} back in 2 days)`, 'cover', true);
    add('Welsh — walk away', 'welsh');
  }
  p.appendChild(go);
  if (b && !r.won) {
    const n = el('div', 'desc', '<i>Welshing on the book costs you with the Dock Boys and the whole yard, and somebody will come to collect with his hands. Nickels covers anybody\'s marker — and owns anybody who can\'t pay him back.</i>');
    if (!H.canPay(b)) p.insertBefore(el('div', 'yd-quote', clean(BOOK.cover)), go);
    p.appendChild(n);
  }
  hud.openModal(p);
}
function scoreOf(H: any, ps: Hooper[]) {
  const nm = (h: Hooper) => (h.me ? 'You' : name(h.p));
  if (H.mode === 'pickup') return `You ${ps.find((h) => h.team === 0)!.pts} – ${ps.find((h) => h.team === 1)!.pts} Them`;
  if (H.mode === '21') return ps.map((h) => `${nm(h)} ${h.pts}`).join(' · ');
  return ps.map((h) => `${nm(h)} ${'HORSE'.slice(0, h.letters) || '—'}`).join(' · ');
}

// ───────────────────────── Respect tab (Journal) ─────────────────────────
export function renderRespectTab(g: Game, c: HTMLElement) {
  css();
  const P = g.peck, s = P.s, r = P.rank();
  const owned = !!s.owner;
  const box = el('div', 'yd-rank');
  const ladder = RANKS.map((k, i) => `<div class="${s.rep >= k.min ? 'on' : ''}" style="${i < RANKS.length - 1 && s.rep >= k.min && s.rep < RANKS[i + 1].min ? `background:linear-gradient(90deg,var(--amber) ${clamp((s.rep - k.min) / (RANKS[i + 1].min - k.min) * 100, 4, 100)}%,rgba(255,255,255,.08) 0)` : ''}"><span>${k.name}</span></div>`).join('');
  box.innerHTML = `<div><div class="yd-lbl">Where you stand</div><h4 style="${owned ? 'color:var(--red)' : ''}">${owned ? `${poss(P.ownerName())} punk` : r.name}</h4>
    <div class="yd-ladder">${ladder}</div><p class="desc" style="margin-top:22px">${owned ? 'You belong to somebody. Inmates mock you on sight, your mood sinks every morning, and he hands out your chores. It doesn\'t have to last.' : r.blurb}</p></div>
    <div class="fx-stand"><div>Respect</div><div class="fx-big" style="color:${owned ? 'var(--red)' : 'var(--amber)'}">${Math.round(s.rep)}</div>
    <p class="desc" style="min-height:0">Fights: ${s.stats.fightsWon} won · ${s.stats.fightsLost} lost<br>Court: ${g.hoops.s.wins}/${g.hoops.s.games} games won · ${g.hoops.s.swishes} swishes${g.hoops.welsher() ? '<br><span style="color:var(--red)">Welsher — the book won\'t take your action</span>' : ''}</p></div>`;
  c.appendChild(box);
  // status
  const lines: string[] = [];
  if (owned) {
    lines.push(`<b style="color:var(--red)">Owned by ${P.ownerName()}</b> since Day ${s.ownedDay}. Strikes: ${s.strikes}/2.`);
    const left = P.choresLeft();
    lines.push(left.length ? `Today: ${left.join(' · ')}` : 'Today\'s chores are done.');
    lines.push(`<b>Ways out:</b> beat him in a fight where people can see (talk to him, or just swing) · buy yourself out (talk to him) · join a crew · snitch to any guard (he's transferred; you're labelled) · or wait for a newer fish to take your place.`);
  }
  if (s.punk) {
    const k = s.punk;
    lines.push(`<b>${k.name}</b> is your punk (since Day ${k.since}). Loyalty ${Math.round(k.loyalty)} · strain ${Math.round(k.strain)}${k.held ? ` · holding your ${ITEMS[k.held].name}` : ''}${P.lookoutOn() ? ' · on lookout' : ''}.`);
    lines.push(k.strain >= 60 ? '<span style="color:var(--red)">He\'s close to breaking. Men who break snitch, or come for you in your sleep — or the Old Heads take them off you.</span>' : k.loyalty >= 70 ? 'He\'s loyal. He hears things and he tells you.' : 'He does what he\'s told. Ease off now and then — a pack goes a long way.');
  }
  if (s.marker) lines.push(`<b>Nickels' marker:</b> you owe him $${s.marker.owed} by Day ${s.marker.due}. Miss it and he collects you.`);
  if (!owned && !s.punk && s.rep >= 40) lines.push('You carry enough weight to take a punk of your own: a weak man with no crew — a fresh fish, a man you just beat, a man who owes. Talk to him.');
  if (!owned && s.rep < 25 && s.weak >= 2 && !g.uw.s.joined) lines.push('<span style="color:var(--amber)">You\'ve backed down and lost more than you\'ve won lately. Men without a crew who look like that get claimed.</span>');
  if (lines.length) { c.appendChild(el('h3', '', 'Your situation')); c.appendChild(el('div', 'desc', lines.join('<br>'))); }
  // how it moves
  c.appendChild(el('h3', '', 'How respect moves'));
  c.appendChild(el('div', 'yd-two', `<div class="desc"><b style="color:var(--green)">Up</b><br>• Winning fights where people can see (more against bigger men)<br>• Hitting back instead of paying extortion<br>• Keeping your mouth shut when the guards ask for names<br>• Doing your time in the box quietly<br>• Winning on the court · hustling the book<br>• Breaking free of a man who owned you</div>
    <div class="desc"><b style="color:var(--red)">Down</b><br>• Getting dropped in public<br>• Paying every tax, walking away from a challenge<br>• Welshing on a bet<br>• Talking to guards — and getting found out<br>• Crying in solitary<br>• Being somebody's property (respect is capped while you are)</div>`));
  // the wolves
  c.appendChild(el('h3', '', 'Wolves'));
  for (const d of PREDATORS) {
    const p = g.npc(d.key);
    const gone = s.transferred.includes(d.key);
    const met = g.flags[`met_${d.key}`] || s.owner === d.key || (s.cooldown[d.key] || 0) > 0 || gone || (d.key === 'nickels' && s.marker);
    c.appendChild(el('div', 'yd-wolf', `<b>"${d.nick}" ${d.name}</b> <span class="fx-tag">${d.title}</span>${p ? ` <span class="fx-tag">Cell ${p.cell}</span>` : ''}${gone ? ' <span class="fx-tag" style="color:var(--red)">Transferred</span>' : (s.cooldown[d.key] || 0) >= 9999 ? ' <span class="fx-tag" style="color:var(--green)">Won\'t try you again</span>' : ''}<br>${met ? d.bio : 'Everybody on the tier knows the name. Ask around, or just stay strong.'}<br><i>How he takes a man: ${d.claimHow}</i>`));
  }
  if (s.log.length) { c.appendChild(el('h3', '', 'Lately')); c.appendChild(el('div', 'desc', s.log.slice(0, 8).map((l) => `<span style="color:var(--ink-faint)">Day ${l.day}</span> — ${l.text}`).join('<br>'))); }
}

// ───────────────────────── HUD chips ─────────────────────────
const chipEls = new WeakMap<object, { box: HTMLElement; t: number }>();
/** Called every frame from HUD.update (one-line hook). */
export function yardFrame(hud: any, g: Game) {
  css();
  let st = chipEls.get(hud);
  if (!st) { const box = el('div', 'yd-chips'); hud.hud.appendChild(box); st = { box, t: 0 }; chipEls.set(hud, st); }
  st.t -= 1 / 60;
  if (st.t > 0) return;
  st.t = 0.2;
  const fx = hud.hud.querySelector('.fx-status') as HTMLElement | null;
  const vit: HTMLElement | undefined = hud.vitals;
  st.box.style.top = `${fx ? fx.offsetTop + fx.offsetHeight + 4 : vit ? vit.offsetTop + vit.offsetHeight + 8 : 340}px`;
  const P = g.peck, s = P.s, chips: string[] = [];
  const chip = (c: string, h: string, sub = '') => chips.push(`<div class="fx-chip" style="--c:${c}">${h}${sub ? `<small>${sub}</small>` : ''}</div>`);
  if (s.owner) { const left = P.choresLeft(); chip('#d4503f', `Property of ${P.ownerName()}`, left.length ? left.join('<br>') + `<br>Before lights out · strikes ${s.strikes}/2` : 'Chores done for today.'); }
  if (s.punk) chip('#b38fd6', `Your punk: ${s.punk.name.split(' ')[0]}`, `${P.lookoutOn() ? 'On lookout · ' : ''}${s.punk.held ? `holding ${ITEMS[s.punk.held].name} · ` : ''}${s.punk.strain >= 60 ? 'close to breaking' : s.punk.loyalty >= 70 ? 'loyal' : 'does as he\'s told'}`);
  if (s.marker) chip('#e0a43a', `Owe Nickels $${s.marker.owed}`, `due Day ${s.marker.due}`);
  const h = (P as any).hunt;
  if (h) chip('#d4503f', `${h.key === 'dutch' ? 'Dutch' : 'Nickels'} wants a word`, 'Talk to him, fight him, or walk away — walking is an answer too.');
  if (g.hoops.active && g.hoops.bet) chip(FACTIONS.pier.accent, `On the book: ${g.hoops.stakeText()}`, g.hoops.scoreLine());
  const html = chips.join('');
  if (st.box.innerHTML !== html) st.box.innerHTML = html;
  st.box.style.display = hud.modal ? 'none' : 'flex';
}

// ───────────────────────── canvas: ball, court, meter ─────────────────────────
interface View { cam: { x: number; y: number; zoom: number }; W: number; H: number }

/** world-space drawables (y-sorted by the renderer's list) */
export function pushHoops(list: { k: number; f: () => void }[], ctx: CanvasRenderingContext2D, g: Game) {
  const H = g.hoops;
  if (!H.active) return;
  // three-point arc and the H-O-R-S-E mark, flat on the court
  list.push({ k: COURT_RECT.y0 - 60, f: () => {
    ctx.save();
    // the painted three-point line lights up faintly while a game is on
    ctx.strokeStyle = 'rgba(224,164,58,0.22)'; ctx.lineWidth = 2.4;
    ctx.beginPath(); ctx.ellipse(RIM.x, RIM.y, DEEP, DEEP, 0, Math.PI * 0.5, Math.PI * 1.5); ctx.stroke();
    const sp = H.horse.spot;
    if (H.mode === 'horse' && sp) {
      const t = performance.now() / 400;
      ctx.strokeStyle = `rgba(224,164,58,${0.65 + Math.sin(t) * 0.25})`; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.ellipse(sp.x, sp.y + 2, 13, 6, 0, 0, 7); ctx.stroke();
    }
    ctx.restore();
  } });
  const b = H.ball, pp = H.passPos();
  const pos = pp || (b.on ? { x: b.x, y: b.y, h: b.h } : null);
  if (!pos) return;
  const nearRim = Math.abs(pos.x - RIM.x) < 14 && Math.abs(pos.y - RIM.y) < 10;
  const k = nearRim ? 51 * TILE : pos.y + 0.5;
  list.push({ k, f: () => {
    const a = clamp(1 - Math.max(0, b.fade - 0.9) / 0.5, 0, 1);
    ctx.save(); ctx.globalAlpha = pp ? 1 : a;
    // shadow on the floor
    const sh = clamp(1 - pos.h / 140, 0.35, 1);
    ctx.fillStyle = `rgba(8,10,16,${0.28 * sh})`; ctx.beginPath(); ctx.ellipse(pos.x, pos.y, 4.2 * sh + 1, 1.9 * sh + 0.5, 0, 0, 7); ctx.fill();
    // net snap on a make
    if (b.net > 0 && !pp) {
      const rx = RIM.x, ry = RIM.y - RIM.h, w = Math.sin(b.net * Math.PI) * 2.2;
      ctx.strokeStyle = 'rgba(250,250,245,0.9)'; ctx.lineWidth = 0.7;
      for (let i = -2; i <= 2; i++) { ctx.beginPath(); ctx.moveTo(rx + i * 2.6, ry + 1); ctx.quadraticCurveTo(rx + i * (1.8 + w * 0.4), ry + 6 + w, rx + i * 1.2, ry + 10 + w * 1.6); ctx.stroke(); }
    }
    // the ball
    const x = pos.x, y = pos.y - pos.h, r = 3.4;
    ctx.fillStyle = '#d9692b'; ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill();
    ctx.fillStyle = 'rgba(255,220,170,0.35)'; ctx.beginPath(); ctx.arc(x - 1.1, y - 1.2, 1.3, 0, 7); ctx.fill();
    ctx.strokeStyle = '#5a2a10'; ctx.lineWidth = 0.55;
    const sp = b.spin;
    ctx.beginPath(); ctx.moveTo(x - r * Math.cos(sp), y - r * Math.sin(sp)); ctx.lineTo(x + r * Math.cos(sp), y + r * Math.sin(sp)); ctx.stroke();
    ctx.beginPath(); ctx.ellipse(x, y, r * Math.abs(Math.cos(sp + 1.2)), r, sp * 0.2, 0, 7); ctx.stroke();
    // front of the rim drawn over a ball that's dropping through
    if (nearRim && pos.h < RIM.h + 2 && pos.h > RIM.h - 14 && !pp) {
      ctx.strokeStyle = '#d0601e'; ctx.lineWidth = 1.6; ctx.beginPath(); ctx.ellipse(RIM.x, RIM.y - RIM.h, 6, 3, 0, 0.1, Math.PI - 0.1); ctx.stroke();
    }
    ctx.restore();
  } });
}

/** screen-space: meter beside the shooter, scoreboard, popups, banner */
export function drawHoopsScreen(ctx: CanvasRenderingContext2D, v: View, g: Game) {
  const H = g.hoops;
  if (!H.active || g.scene.active) return;
  const z = v.cam.zoom;
  const S = (x: number, y: number) => [(x - v.cam.x) * z + v.W / 2, (y - v.cam.y) * z + v.H / 2];
  ctx.save();
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  // scoreboard
  if (H.mode !== 'shoot' || H.practice.shots) {
    const txt = H.scoreLine();
    ctx.font = '600 17px Oswald, sans-serif';
    const w = Math.max(220, ctx.measureText(txt).width + 60);
    const x = v.W / 2, y = 70; // below the DOM guard-heat meter
    ctx.fillStyle = 'rgba(12,15,19,0.86)'; ctx.beginPath(); ctx.roundRect(x - w / 2, y - 16, w, 44, 4); ctx.fill();
    ctx.fillStyle = FACTIONS.pier.accent; ctx.fillRect(x - w / 2, y - 16, 3, 44);
    ctx.fillStyle = '#f2ead8'; ctx.fillText(txt, x, y - 1);
    ctx.font = '500 11px Oswald, sans-serif'; ctx.fillStyle = 'rgba(242,234,216,0.6)';
    const mode = { pickup: 'PICKUP · TO 11', horse: 'H-O-R-S-E', '21': '21 · MAKE IT TAKE IT', shoot: `SHOOT-AROUND${H.streak > 2 ? ` · STREAK ${H.streak}` : ''}` }[H.mode];
    ctx.fillText(`${mode}${H.bet ? ` · ON THE BOOK: ${H.stakeText().toUpperCase()}` : ''}`, x, y + 17);
  }
  // whose ball / what to do
  const me = H.me(), pl = g.player;
  let hint = '';
  if (H.phase === 'aim' && H.handler === me && H.charge === null) hint = H.mode === 'horse' && H.horse.matching?.me ? 'Match it — hold to rise' : `Your ball — hold to rise${H.mode === 'pickup' ? ' · E/✕ to pass' : ''}`;
  else if (H.phase === 'npcWind' && H.handler && H.handler.team !== 0 && H.mode !== 'horse' && Math.hypot(H.handler.p.x - pl.x, H.handler.p.y - pl.y) < 54) hint = 'He\'s rising — CONTEST!';
  else if (H.phase === 'npcMove' && H.handler && H.handler.team === 0 && !H.handler.me && H.mode === 'pickup') hint = 'Teammate\'s ball — E/✕ to call for it';
  if (hint) {
    ctx.font = '600 13px Oswald, sans-serif';
    const [hx, hy] = S(pl.x, pl.y + 18);
    const w = ctx.measureText(hint).width + 16;
    ctx.fillStyle = 'rgba(12,15,19,0.75)'; ctx.beginPath(); ctx.roundRect(hx - w / 2, hy, w, 20, 3); ctx.fill();
    ctx.fillStyle = hint.includes('CONTEST') ? '#8fc3e6' : '#e0a43a'; ctx.fillText(hint, hx, hy + 10.5);
  }
  if (H.mode === 'pickup' || H.mode === '21') {
    if (H.phase === 'aim' && H.handler === me && H.charge === null) {
      ctx.font = '600 11px Oswald, sans-serif'; ctx.fillStyle = 'rgba(242,234,216,0.7)';
      const [cx, cy] = S(pl.x + 22, pl.y - 52);
      ctx.fillText(`${Math.ceil(H.shotClock)}`, cx, cy);
    }
  }
  // the meter
  const m = H.meter;
  if (H.charge !== null || m.resultT > 0) {
    const [mx, my] = S(pl.x + 18, pl.y - 30);
    const hgt = 70, wid = 10, top = my - hgt / 2;
    ctx.fillStyle = 'rgba(10,12,16,0.82)'; ctx.beginPath(); ctx.roundRect(mx - wid / 2 - 3, top - 3, wid + 6, hgt + 6, 4); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.08)'; ctx.fillRect(mx - wid / 2, top, wid, hgt);
    const Y = (v2: number) => top + hgt - clamp(v2, 0, 1.15) / 1.15 * hgt;
    // good zone and perfect zone
    ctx.fillStyle = 'rgba(127,220,122,0.45)'; ctx.fillRect(mx - wid / 2, Y(m.c + m.w), wid, Y(m.c - m.w) - Y(m.c + m.w));
    ctx.fillStyle = '#7fdc7a'; ctx.fillRect(mx - wid / 2, Y(m.c + m.w * 0.35), wid, Math.max(1.5, Y(m.c - m.w * 0.35) - Y(m.c + m.w * 0.35)));
    // fill
    const val = H.charge !== null ? m.shown : m.release;
    ctx.fillStyle = H.charge !== null ? 'rgba(224,164,58,0.55)' : m.result === 'PERFECT' ? 'rgba(127,220,122,0.6)' : m.result === 'GOOD' ? 'rgba(242,234,216,0.5)' : 'rgba(212,80,63,0.55)';
    ctx.fillRect(mx - wid / 2, Y(val), wid, top + hgt - Y(val));
    // needle
    ctx.fillStyle = '#f2ead8'; ctx.fillRect(mx - wid / 2 - 4, Y(val) - 1, wid + 8, 2.2);
    // labels
    ctx.font = '600 10px Oswald, sans-serif';
    const tags: string[] = [];
    if (m.deep) tags.push('DEEP'); if (m.contested) tags.push('HAND UP'); if (m.watched) tags.push('SCREW WATCHING'); if (g.needs.energy < 25) tags.push('TIRED');
    tags.forEach((t, i) => { ctx.fillStyle = t === 'DEEP' ? '#e0a43a' : '#d4503f'; ctx.textAlign = 'left'; ctx.fillText(t, mx + wid / 2 + 7, top + 6 + i * 12); });
    ctx.textAlign = 'center';
    if (H.charge === null && m.resultT > 0) {
      ctx.font = '700 14px Oswald, sans-serif';
      ctx.fillStyle = m.result === 'PERFECT' ? '#7fdc7a' : m.result === 'GOOD' ? '#f2ead8' : '#ff8a5c';
      ctx.globalAlpha = clamp(m.resultT / 0.4, 0, 1);
      ctx.fillText(m.result, mx, top - 12);
      ctx.globalAlpha = 1;
    }
  }
  // popups (SWISH / BRICK / letters)
  for (const pu of H.popups) {
    const [x, y] = S(pu.x, pu.y - pu.t * 18);
    const a = clamp(1 - (pu.t - 1) / 0.6, 0, 1), sc = 1 + Math.max(0, 0.25 - pu.t) * 2;
    ctx.save(); ctx.globalAlpha = a; ctx.translate(x, y); ctx.scale(sc, sc);
    ctx.font = '700 20px Oswald, sans-serif'; ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(8,10,14,0.85)'; ctx.strokeText(pu.text, 0, 0);
    ctx.fillStyle = pu.c; ctx.fillText(pu.text, 0, 0);
    ctx.restore();
  }
  // banner
  if (H.banner.t > 0) {
    const a = clamp(H.banner.t / 0.5, 0, 1);
    ctx.globalAlpha = a;
    ctx.font = '700 34px Oswald, sans-serif'; ctx.lineWidth = 5; ctx.strokeStyle = 'rgba(8,10,14,0.85)';
    ctx.strokeText(H.banner.text, v.W / 2, v.H * 0.3); ctx.fillStyle = '#f2ead8'; ctx.fillText(H.banner.text, v.W / 2, v.H * 0.3);
    if (H.banner.sub) { ctx.font = '500 15px Oswald, sans-serif'; ctx.lineWidth = 4; ctx.strokeText(H.banner.sub, v.W / 2, v.H * 0.3 + 30); ctx.fillStyle = '#e0a43a'; ctx.fillText(H.banner.sub, v.W / 2, v.H * 0.3 + 30); }
    ctx.globalAlpha = 1;
  }
  ctx.restore();
}
