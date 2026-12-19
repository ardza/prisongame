/**
 * Mugshot portraits (dialogue, Inmate File, crews, factions, the character creator).
 * A 200×200-unit bust against a stained booking wall: hard key light from the upper left, a cool rim from the right,
 * hooded eyes with no whites, planes cut in hard-edged tone steps, grime and film grain.
 */
import type { Appearance } from './people';
import { kitOf, isAged, isFem, signature, seedOf, rng, hex, css, mix, mute, path, fill, strokeL, blob } from './grit';
import type { Kit } from './grit';

type Mood = 'neutral' | 'angry' | 'happy' | 'sad';
const BUILD_SH = [0.9, 1, 1.1, 1.22];
const HEAD_W = [0.95, 1, 1.08, 1.03];

// ── cache: portraits are redrawn often (the creator refreshes its preview every frame) ──
const cache = new Map<string, HTMLCanvasElement>();
/** Bust portrait into a size × size square at the context's current origin. */
export function drawPortrait(ctx: CanvasRenderingContext2D, ap: Appearance, size: number, mood: Mood = 'neutral') {
  const key = `${ap.skin}|${ap.hairStyle}|${ap.hairColor}|${ap.facial}|${ap.build}|${ap.mark}|${ap.outfit}|${ap.number}|${ap.accent}|${ap.ink}|${mood}|${size}`;
  let c = cache.get(key);
  if (!c) {
    c = document.createElement('canvas'); c.width = size; c.height = size;
    const g = c.getContext('2d')!;
    paintPortrait(g, ap, size, mood);
    if (cache.size > 48) cache.delete(cache.keys().next().value!);
    cache.set(key, c);
  } else { cache.delete(key); cache.set(key, c); }
  ctx.drawImage(c, 0, 0, size, size);
}

// head outline (x around 100), jaw points are adjusted per face
const HEAD: number[] = [100, 41, 117, 43, 128, 51, 134, 65, 135, 80, 134, 92, 133, 104, 130, 116, 119, 127, 107, 132, 94, 132, 82, 127, 70, 116, 67, 104, 66, 92, 65, 80, 66, 65, 72, 51, 83, 43];
function headShape(fem: boolean, heavy: boolean): number[] {
  const h = HEAD.slice();
  if (fem) { // finer jaw, softer chin
    const jaw = [12, 14, 16, 18, 20, 22, 24];
    for (const i of jaw) { h[i] = 100 + (h[i] - 100) * 0.86; h[i + 1] = 92 + (h[i + 1] - 92) * 0.95; }
  } else if (heavy) { for (const i of [12, 14, 16, 18, 20, 22, 24, 26]) h[i] = 100 + (h[i] - 100) * 1.08; }
  return h;
}

function paintPortrait(ctx: CanvasRenderingContext2D, ap: Appearance, size: number, mood: Mood) {
  const K = kitOf(ap), S = K.skin, H = K.hair;
  const R = rng(seedOf(ap));
  const out = ap.outfit, fem = isFem(ap), aged = isAged(ap), sig = signature(ap);
  const uniform = out === 'guard' || out === 'captain' || out === 'disguised';
  const riot = out === 'riot', inmate = out === 'inmate';
  const hw = (HEAD_W[ap.build] ?? 1) * (fem ? 0.93 : 1);
  const bw = (BUILD_SH[ap.build] ?? 1) * (fem ? 0.86 : 1);
  const HD = headShape(fem, ap.build === 2);
  const st = ap.hairStyle;
  ctx.save();
  ctx.scale(size / 200, size / 200);
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';

  // ── wall: stained cinderblock-grey with the height chart ──
  const bg = ctx.createLinearGradient(0, 0, 0, 200);
  bg.addColorStop(0, inmate ? '#3a3f3b' : '#33383e'); bg.addColorStop(1, '#22262a');
  ctx.fillStyle = bg; ctx.fillRect(0, 0, 200, 200);
  for (let i = 0; i < 40; i++) blob(ctx, `rgba(${R() < 0.5 ? '20,22,18' : '90,88,70'},${0.05 + R() * 0.06})`, R() * 200, R() * 200, 6 + R() * 22, 4 + R() * 14, R() * 3);
  ctx.strokeStyle = 'rgba(214,208,186,0.16)';
  for (let y = 10, n = 0; y < 200; y += 10, n++) {
    ctx.lineWidth = n % 2 ? 0.6 : 1.2; ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(n % 2 ? 10 : 200, y); ctx.stroke();
    if (n % 2) { ctx.beginPath(); ctx.moveTo(190, y); ctx.lineTo(200, y); ctx.stroke(); }
  }
  ctx.fillStyle = 'rgba(214,208,186,0.3)'; ctx.font = 'bold 7px monospace'; ctx.textAlign = 'left';
  for (let y = 20, h = 78; y < 200; y += 20, h -= 2) ctx.fillText(`${Math.floor(h / 12)}'${h % 12}"`, 3, y - 2.5);
  for (let i = 0; i < 6; i++) { const x = R() * 200; ctx.fillStyle = 'rgba(30,26,18,0.12)'; ctx.fillRect(x, 0, 1 + R() * 2, 30 + R() * 90); }
  // the subject's hard cast shadow on the wall, down-right
  ctx.fillStyle = 'rgba(8,9,10,0.38)';
  ctx.save(); ctx.translate(14, 6); hx(ctx, hw, () => path(ctx, HD)); ctx.fill(); ctx.fillRect(40, 130, 170, 80); ctx.restore();

  // ── hair that hangs behind the shoulders ──
  if (!uniform && !riot) {
    if (st === 4) hx(ctx, hw, () => { const p = [62, 70, 138, 70, 146, 160, 126, 176, 74, 176, 54, 160]; fill(ctx, H.deep, p); });
  }

  // ── shoulders ──
  const C = K.cloth;
  const sx = (x: number) => 100 + (x - 100) * bw;
  const bust = [sx(-4), 200, sx(-4), 172, sx(14), 156, sx(50), 144, sx(78), 134, sx(122), 134, sx(150), 144, sx(186), 156, sx(204), 172, sx(204), 200];
  fill(ctx, C.base, bust);
  ctx.save(); path(ctx, bust); ctx.clip();
  const dark = uniform || riot || out === 'warden';
  ctx.globalAlpha = dark ? 0.55 : 1;
  fill(ctx, C.light, [sx(-4), 172, sx(14), 156, sx(50), 144, sx(78), 134, sx(84), 140, sx(52), 152, sx(20), 166, sx(6), 182]);
  ctx.globalAlpha = 1;
  fill(ctx, C.shadow, [sx(118), 136, sx(150), 144, sx(186), 156, sx(204), 172, sx(204), 200, sx(150), 200, sx(146), 176, sx(128), 160]);
  fill(ctx, C.deep, [sx(178), 200, sx(186), 168, sx(196), 166, sx(204), 176, sx(204), 200]);
  fill(ctx, C.shadow, [sx(30), 200, sx(34), 176, sx(40), 172, sx(44), 200]);
  const creases = [[22, 168, 40, 160, 58, 162], [150, 160, 168, 166, 172, 178], [40, 184, 54, 176, 66, 180], [132, 176, 150, 186], [60, 160, 72, 154]];
  for (const c of creases) { const q = c.map((v, i) => i % 2 ? v : sx(v)); strokeL(ctx, C.deep, 1.6, q); ctx.save(); ctx.translate(-0.8, -1.4); strokeL(ctx, C.light, 0.7, q); ctx.restore(); }
  for (let i = 0; i < (inmate ? 18 : 7); i++) blob(ctx, `rgba(46,38,26,${0.05 + R() * 0.08})`, R() * 200, 140 + R() * 60, 2 + R() * 9, 1.5 + R() * 5, R() * 3);
  // gang armband on the near sleeve
  if (K.band && inmate) {
    const B = K.band;
    fill(ctx, B.base, [sx(162), 176, sx(194), 170, sx(204), 196, sx(172), 204]);
    fill(ctx, B.shadow, [sx(182), 173, sx(194), 170, sx(204), 196, sx(188), 200]);
    strokeL(ctx, B.light, 1, [sx(163), 177, sx(193), 171]);
    strokeL(ctx, B.deep, 1.2, [sx(170), 190, sx(186), 186]);
  }
  if (riot) { // shoulder armour and vest
    for (const s of [-1, 1]) { const x = 100 + s * 70 * bw; blob(ctx, '#0c0d0f', x, 150, 30, 18); blob(ctx, s < 0 ? '#3a424b' : '#22272c', x, 148, 27, 15); }
  }
  if (out === 'captain') { fill(ctx, K.trim.base, [sx(20), 160, sx(52), 148, sx(54), 154, sx(22), 166]); fill(ctx, K.trim.shadow, [sx(148), 148, sx(180), 160, sx(178), 166, sx(146), 154]); }
  else if (uniform) { fill(ctx, C.deep, [sx(20), 160, sx(52), 148, sx(54), 154, sx(22), 166]); fill(ctx, C.deep, [sx(148), 148, sx(180), 160, sx(178), 166, sx(146), 154]); }
  ctx.restore();

  // ── neck: thick (or slender), with the jaw's cast shadow ──
  const nw = 24 * (fem ? 0.72 : 1) * (ap.build === 3 ? 1.18 : ap.build === 2 ? 1.1 : ap.build === 0 ? 0.9 : 1);
  const neck = [100 - nw, 108, 100 + nw, 108, 100 + nw + 2, 142, 100 + nw - 10, 156, 100 - nw + 10, 156, 100 - nw - 2, 142];
  fill(ctx, S.base, neck);
  ctx.save(); path(ctx, neck); ctx.clip();
  fill(ctx, S.light, [100 - nw - 2, 118, 100 - nw + 10, 120, 100 - nw + 12, 150, 100 - nw - 2, 142]);
  fill(ctx, S.shadow, [104, 108, 100 + nw + 2, 108, 100 + nw + 2, 152, 108, 152, 114, 132]);
  fill(ctx, S.deep, [100 - nw - 2, 108, 100 + nw + 2, 108, 124, 130, 100, 138, 78, 128]);
  if (!fem) { strokeL(ctx, S.deep, 1.4, [84, 132, 92, 148]); strokeL(ctx, S.deep, 1.4, [116, 132, 108, 148]); } // tendons
  if (aged) { ctx.globalAlpha = 0.5; for (const y of [134, 140, 146]) strokeL(ctx, S.deep, 0.8, [100 - nw + 4, y, 100, y + 1.5, 100 + nw - 4, y]); ctx.globalAlpha = 1; }
  if (!fem) for (let i = 0; i < 160; i++) blob(ctx, css(mute(hex(ap.hairColor), 0.4, 0.6), 0.35), 100 - nw + R() * nw * 2, 118 + R() * 30, 0.45, 0.45);
  neckInk(ctx, ap, nw, sig);
  ctx.restore();

  // ── collar ──
  collar(ctx, ap, K, nw, bw);

  // ── ears (Brick's left one cauliflowered) ──
  hx(ctx, hw, () => {
    for (const s of [-1, 1]) {
      const x = 100 + s * 34;
      const ear = [x, 82, x + s * 6, 84, x + s * 7, 94, x + s * 4.5, 104, x, 105];
      fill(ctx, s < 0 ? S.base : S.shadow, ear);
      blob(ctx, S.deep, x + s * 3.2, 94, 1.8, 4.5);
      if (s < 0 && sig === 'brick') { blob(ctx, S.light, x - 4.2, 88, 2.2, 2.4); blob(ctx, S.shadow, x - 3.4, 98, 2, 2.4); }
      if (fem && !uniform) { blob(ctx, '#c8b88a', x + s * 2.5, 105, 1.3, 1.3); } // a small stud
    }
  });

  // ── the head ──
  hx(ctx, hw, () => {
    fill(ctx, S.base, HD);
    ctx.save(); path(ctx, HD); ctx.clip();
    for (let i = 0; i < 90; i++) blob(ctx, R() < 0.5 ? `rgba(120,60,50,${0.04 + R() * 0.06})` : `rgba(60,70,60,${0.03 + R() * 0.05})`, 66 + R() * 70, 42 + R() * 90, 2 + R() * 7, 2 + R() * 6, R() * 3);
    fill(ctx, S.light, [72, 52, 84, 44, 100, 42, 108, 46, 104, 60, 96, 74, 84, 76, 70, 74, 67, 66]);
    fill(ctx, S.light, [68, 92, 80, 96, 92, 98, 94, 104, 84, 108, 70, 104]);
    fill(ctx, S.shadow, [112, 42, 130, 50, 136, 66, 136, 132, 104, 132, 110, 120, 118, 110, 114, 100, 108, 92, 112, 78, 118, 66, 116, 52]);
    fill(ctx, S.shadow, [66, 98, 76, 102, 84, 112, 80, 124, 66, 120]);
    fill(ctx, S.shadow, [64, 60, 70, 56, 72, 70, 64, 74]);
    fill(ctx, S.deep, [74, 83, 86, 81, 96, 84, 97, 90, 91, 94, 80, 94, 75, 91]);
    fill(ctx, S.deep, [104, 84, 116, 81, 128, 83, 130, 91, 121, 95, 109, 94, 103, 90]);
    if (!fem) fill(ctx, S.deep, [124, 100, 136, 98, 136, 118, 126, 112]);
    // cool rim down the right edge
    ctx.save(); ctx.beginPath(); ctx.rect(122, 30, 30, 96); ctx.clip(); path(ctx, HD); ctx.strokeStyle = S.rim; ctx.lineWidth = 3.4; ctx.stroke(); ctx.restore();
    // shaved scalp: blue-grey stubble
    if (st === 6 || st === 7 || st === 0) {
      const n = st === 0 ? 900 : 500, col = st === 0 ? css(mute(hex(ap.hairColor), 0.5, 0.7), 0.55) : 'rgba(34,40,46,0.22)';
      for (let i = 0; i < n; i++) { const x = 66 + R() * 68, y = 40 + R() * 26; if ((st === 6 && Math.abs(x - 100) < 11) || y > (st === 0 ? 60 : 58) + Math.abs(x - 100) * 0.25) continue; blob(ctx, col, x, y, 0.45, 0.45); }
      if (st !== 0 && !aged) { fill(ctx, 'rgba(40,48,56,0.16)', [70, 50, 90, 42, 90, 58, 70, 64]); fill(ctx, 'rgba(40,48,56,0.2)', [110, 42, 130, 50, 132, 64, 110, 58]); }
    }
    // forehead creases and the frown; deeper and more of them with age; almost none for the women
    const lines: [number, number][] = aged ? [[55, 16], [61, 18], [67, 19], [73, 14]] : fem ? [] : [[61, 15], [67, 18], [73, 14]];
    for (const [y, w] of lines) {
      const c = [100 - w, y + 1.2, 100 - w * 0.4, y - 0.8, 100 + w * 0.3, y + 0.6, 100 + w, y - 0.6];
      ctx.globalAlpha = aged ? 0.85 : 0.7; strokeL(ctx, S.deep, 1, c); ctx.globalAlpha = 0.35; ctx.save(); ctx.translate(0, 1.3); strokeL(ctx, S.light, 0.7, c); ctx.restore(); ctx.globalAlpha = 1;
    }
    if (!fem) { strokeL(ctx, S.deep, 1.2, [97, 76, 98, 84]); strokeL(ctx, S.deep, 1.2, [103.5, 76, 102.5, 84]); }
    if (aged || ap.build === 2) { strokeL(ctx, S.deep, 1.3, [92, 108, 86, 118, 87, 124]); strokeL(ctx, S.deep, 1.3, [109, 108, 115, 118, 114, 124]); } // nasolabial folds
    if (aged) { ctx.globalAlpha = 0.55; strokeL(ctx, S.deep, 1, [76, 112, 78, 122]); strokeL(ctx, S.deep, 1, [126, 112, 124, 122]); ctx.globalAlpha = 1; } // jowls
    ctx.restore();

    // ── brows: heavy, low, knitted; set by mood ──
    const ang = mood === 'angry' ? 3 : mood === 'sad' ? -2.4 : mood === 'happy' ? 0 : 1;
    const bh = fem ? 0.55 : 1;
    const brow = aged ? css(mix(mute(hex(ap.hairColor), 0.4, 0.75), [200, 200, 200], 0.2)) : H.deep;
    fill(ctx, brow, [70, 80, 80, 80 - 3.5 * bh, 94, 79 + ang, 97, 79 + ang + 3.5 * bh, 84, 81.5, 72, 83.5]);
    fill(ctx, brow, [130, 80, 120, 80 - 3.5 * bh, 106, 79 + ang, 103, 79 + ang + 3.5 * bh, 116, 81.5, 128, 83.5]);
    ctx.strokeStyle = H.base; ctx.lineWidth = 0.6;
    for (let i = 0; i < 26; i++) { const s = i < 13 ? -1 : 1, x = 100 + s * (5 + R() * 24); ctx.beginPath(); ctx.moveTo(x, 80 + R() * 2.5); ctx.lineTo(x + s * 2.5, 78.5 + R() * 2); ctx.stroke(); }

    // ── eyes: narrow, hooded, no white showing ──
    const eh = mood === 'angry' ? 0.75 : mood === 'happy' ? 0.85 : 1;
    const iris = ['#3a3a30', '#2c3a44', '#3b2c22', '#34402e'][(seedOf(ap) >>> 5) & 3];
    for (const s of [-1, 1]) {
      const x = 100 + s * 15.5, y = 89.5, o = fem ? 1.25 : 1;
      const slit = [x - 7, y, x - 3, y - 1.9 * eh * o, x + 3, y - 1.8 * eh * o, x + 7, y + 0.2, x + 2, y + 1.5 * eh, x - 3, y + 1.4 * eh];
      fill(ctx, '#5a4d45', slit);
      ctx.save(); path(ctx, slit); ctx.clip();
      blob(ctx, iris, x + 0.6 + (s < 0 ? 0.6 : -0.6), y + 0.2, 2.6, 2.6);
      blob(ctx, '#121010', x + 0.6 + (s < 0 ? 0.6 : -0.6), y + 0.2, 1.1, 1.1);
      fill(ctx, 'rgba(10,8,8,0.75)', [x - 8, y - 3, x + 8, y - 3, x + 8, y - 0.4, x - 8, y - 0.9]);
      ctx.restore();
      blob(ctx, 'rgba(230,220,200,0.55)', x + (s < 0 ? 1.8 : -0.6), y - 0.1, 0.55, 0.45);
      strokeL(ctx, '#1c1412', fem ? 1.4 : 0.9, [x - 7, y + 0.1, x - 3, y - 1.8 * eh * o, x + 3, y - 1.7 * eh * o, x + 7, y + 0.3]); // upper lid (lashes for the women)
      fill(ctx, 'rgba(20,14,14,0.45)', [x - 8, y - 6, x + 8, y - 6, x + 8, y - 1.2, x + 3, y - 1.4, x - 3, y - 1.5, x - 8, y - 0.6]);
      strokeL(ctx, S.deep, 1, [x - 6, y - 3.6, x, y - 4.2, x + 6.5, y - 3.2]);
      strokeL(ctx, S.deep, 0.8, [x - 5, y + 2.2, x + 5, y + 2]);
      strokeL(ctx, S.shadow, fem ? 0.9 : aged ? 1.8 : 1.4, [x - 5, y + 5, x, y + 6.4, x + 6, y + 4.6]); // bags
      if (!fem || aged) {
        const ox = x + s * 8;
        ctx.globalAlpha = mood === 'happy' || aged ? 0.75 : 0.5; for (const dy of [-1.8, 0.8, 3]) strokeL(ctx, S.deep, 0.7, [ox, y + dy * 0.4, ox + s * 3.6, y + dy]); ctx.globalAlpha = 1; // crow's feet
      }
    }

    // ── nose: straight, or Brick's: kinked bridge, flattened tip pushed to one side ──
    if (sig === 'brick') {
      fill(ctx, S.shadow, [101, 85, 104.5, 93, 103.5, 97, 109, 104, 110, 109, 104, 112, 100, 98]);
      fill(ctx, S.deep, [104.5, 93, 103.5, 97, 106, 99, 106, 95]);
      fill(ctx, S.light, [97.5, 86, 100.5, 86, 101.5, 92.5, 99.5, 96.5, 100.5, 103, 97.5, 103, 97, 96, 99, 92.5]);
      blob(ctx, S.light, 101, 105, 4.6, 3.4); blob(ctx, S.base, 102.5, 106.5, 3.6, 2.6);
    } else {
      const nw2 = fem ? 0.8 : 1;
      fill(ctx, S.shadow, [101, 85, 103 * nw2 + 100 * (1 - nw2) + 1, 96, 108 * nw2 + 100 * (1 - nw2), 104, 108 * nw2 + 100 * (1 - nw2), 109, 103, 111, 100, 98]);
      fill(ctx, S.light, [97.5, 86, 100.5, 86, 100.8, 96, 100.2, 103, 97.6, 103, 97.2, 95]);
      blob(ctx, S.light, 100, 105, 4.2 * nw2, 3.2); blob(ctx, S.base, 101.5, 106.5, 3.4 * nw2, 2.4);
    }
    const flare = mood === 'angry' ? 0.6 : 0;
    blob(ctx, S.deep, 96.5 - flare, 110, 2.4 + flare, 1.3, -0.3); blob(ctx, S.deep, 107 + flare, 110.2, 2.2 + flare, 1.2, 0.3);
    strokeL(ctx, S.deep, 1.1, [93, 106, 95, 110, 98, 112]); strokeL(ctx, S.deep, 1.1, [111, 106, 109, 110.5, 106, 112]);
    fill(ctx, S.deep, [95, 112, 108, 112, 106, 114, 97, 114]);

    // ── marks ──
    if (ap.mark === 1) { // a split eyebrow, raised and pale, running onto the lid
      const sc = [80, 69, 82.5, 78, 84.5, 86, 86, 98];
      fill(ctx, S.base, [79, 76, 85, 76, 85.5, 84, 80.5, 84]);
      ctx.globalAlpha = 0.6; strokeL(ctx, S.deep, 2.2, sc); ctx.globalAlpha = 1;
      strokeL(ctx, css(mix(hex('#b98478'), mute(hex(ap.skin), 0.6, 0.8), 0.3)), 1.1, sc);
      ctx.globalAlpha = 0.5; for (const t of [0.2, 0.45, 0.7]) { const y = 69 + t * 29, x = 80 + t * 6; strokeL(ctx, S.deep, 0.5, [x - 1.6, y - 0.4, x + 1.6, y + 0.4]); } ctx.globalAlpha = 1;
    }
    if (ap.mark === 3) for (let i = 0; i < 40; i++) { const s = R() < 0.5 ? -1 : 1; blob(ctx, 'rgba(110,58,32,0.35)', 100 + s * (8 + R() * 18), 96 + R() * 14, 0.7 + R() * 0.5, 0.6 + R() * 0.4); }

    // ── facial hair ──
    if (!fem) {
      const dense = ap.facial === 1 ? 0.5 : 0.28;
      const stub = css(mute(hex(ap.hairColor), 0.3, 0.5), dense);
      for (let i = 0; i < (ap.facial === 1 ? 1500 : 900); i++) { const x = 68 + R() * 64, y = 98 + R() * 34; if (Math.abs(x - 100) < 15 && y < 115) continue; blob(ctx, stub, x, y, 0.42, 0.42); }
    }
    if (ap.facial === 2) beard(ctx, K, R);
    // mouth: a flat, tight line, corners set by mood; the lower lip catches a little light
    const mDown = mood === 'happy' ? -1.2 : mood === 'sad' ? 2.6 : mood === 'angry' ? 2 : 1.4;
    const lip = fem ? css(mix(mute(hex(ap.skin), 0.6, 0.62), [120, 50, 56], 0.35)) : css(mix(mute(hex(ap.skin), 0.5, 0.5), [70, 40, 40], 0.3));
    fill(ctx, lip, [92, 121.5, 100, 122, 108, 121.5, 105, fem ? 125.5 : 124, 95, fem ? 125.5 : 124]);
    if (fem) fill(ctx, lip, [91, 120.4, 96, 118.6, 100, 119.6, 104, 118.6, 109, 120.4, 100, 121]);
    if (mood === 'happy') strokeL(ctx, '#120c0b', 1.5, [89, 120.6, 93, 120.8, 100, 121, 107, 120.1, 111.5, 117.8]); // a crooked smirk
    else strokeL(ctx, '#120c0b', 1.5, [89, 120 + mDown, 93, 120.6, 100, 121, 107, 120.4, 111, 120 + mDown]);
    if (mood === 'angry') fill(ctx, 'rgba(206,196,176,0.7)', [95, 121, 105, 121, 104.5, 122.2, 95.5, 122.2]); // bared teeth
    if (ap.facial === 3 || ap.facial === 4 || ap.facial === 2) moustache(ctx, K, R);
    if (ap.facial === 4) {
      const gt = [92, 124.5, 108, 124.5, 107, 132, 100, 135, 93, 132];
      fill(ctx, H.base, gt); ctx.save(); path(ctx, gt); ctx.clip(); fill(ctx, H.shadow, [101, 124, 110, 124, 110, 136, 101, 136]);
      ctx.lineWidth = 0.5; for (let i = 0; i < 50; i++) { const x = 92 + R() * 16, y = 125 + R() * 9; ctx.strokeStyle = R() < 0.5 ? H.deep : H.light; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + (x - 100) * 0.05, y + 2); ctx.stroke(); }
      ctx.restore();
    }
    if (ap.mark === 4) { // glasses: cheap dark frames
      ctx.strokeStyle = '#121214'; ctx.lineWidth = 1.6;
      for (const s of [-1, 1]) { ctx.beginPath(); ctx.roundRect(100 + s * 15.5 - 10, 82, 20, 14, 3); ctx.stroke(); }
      ctx.beginPath(); ctx.moveTo(95.5, 86); ctx.quadraticCurveTo(100, 84, 104.5, 86); ctx.moveTo(74, 86); ctx.lineTo(66, 85); ctx.moveTo(126, 86); ctx.lineTo(134, 85); ctx.stroke();
      ctx.fillStyle = 'rgba(200,220,240,0.12)'; for (const s of [-1, 1]) ctx.fillRect(100 + s * 15.5 - 8, 84, 6, 4);
    }

    // ── hair on top, or the cap / helmet ──
    hairTop(ctx, ap, K, R, uniform, riot);
  });

  // ── booking placard / staff ID ──
  if (inmate) {
    ctx.save(); ctx.translate(100, 186); ctx.rotate(-0.025);
    ctx.fillStyle = '#14130f'; ctx.fillRect(-42, -15, 84, 32);
    ctx.strokeStyle = '#3c3a33'; ctx.lineWidth = 1; ctx.strokeRect(-40.5, -13.5, 81, 30);
    ctx.fillStyle = '#d2cbb4'; ctx.textAlign = 'center';
    ctx.font = 'bold 6px monospace'; ctx.fillText('GREYWATER  STATE  CORR.', 0, -6);
    ctx.font = 'bold 13px monospace'; ctx.fillText(ap.number || '00000', 0, 7);
    ctx.font = '5px monospace'; ctx.fillStyle = '#9d9682'; ctx.fillText('12 · 19 · 26', 0, 14);
    ctx.restore();
  } else if (uniform) {
    fill(ctx, K.trim.base, [128, 168, 142, 168, 141, 180, 135, 188, 129, 180]); // badge
    fill(ctx, K.trim.shadow, [135, 168, 142, 168, 141, 180, 135, 188]);
    fill(ctx, K.trim.light, [128, 168, 133, 168, 133, 176, 129, 180]);
    fill(ctx, '#bfc3c4', [58, 172, 82, 170, 82, 175, 58, 177]); // name bar
    ctx.fillStyle = '#0d0f11'; ctx.beginPath(); ctx.roundRect(sx(34), 156, 12, 22, 2); ctx.fill(); ctx.fillRect(sx(34) + 4, 140, 3, 16); // shoulder radio
    ctx.fillStyle = '#5fd36a'; ctx.fillRect(sx(34) + 8, 160, 2, 2);
  } else if (out !== 'riot') { // staff ID card clipped on
    ctx.save(); ctx.translate(140, 176); ctx.rotate(0.06);
    ctx.fillStyle = '#d9d4c4'; ctx.fillRect(-12, -8, 24, 16); ctx.fillStyle = '#7e2420'; ctx.fillRect(-12, -8, 24, 4);
    ctx.fillStyle = '#5a564c'; ctx.fillRect(-9, -2, 7, 8); ctx.fillStyle = '#3a3a3a'; ctx.fillRect(0, -1, 9, 1.2); ctx.fillRect(0, 2, 7, 1.2);
    ctx.restore();
  }

  // ── grade: cold cast, vignette, film grain ──
  ctx.globalCompositeOperation = 'multiply';
  ctx.fillStyle = 'rgb(214,220,216)'; ctx.fillRect(0, 0, 200, 200);
  ctx.globalCompositeOperation = 'source-over';
  const vg = ctx.createRadialGradient(96, 92, 60, 100, 100, 150);
  vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,0.55)');
  ctx.fillStyle = vg; ctx.fillRect(0, 0, 200, 200);
  for (let i = 0; i < 2600; i++) { ctx.fillStyle = R() < 0.5 ? 'rgba(255,250,235,0.06)' : 'rgba(0,0,0,0.09)'; ctx.fillRect(R() * 200, R() * 200, 0.7, 0.7); }
  ctx.restore();
}

/** Run f with the head group scaled horizontally about x = 100 (skull width per build). */
function hx(ctx: CanvasRenderingContext2D, k: number, f: () => void) {
  ctx.save(); ctx.translate(100, 0); ctx.scale(k, 1); ctx.translate(-100, 0); f(); ctx.restore();
}

function collar(ctx: CanvasRenderingContext2D, ap: Appearance, K: Kit, nw: number, bw: number) {
  const C = K.cloth, U = K.under, out = ap.outfit;
  const sx = (x: number) => 100 + (x - 100) * Math.max(0.9, bw * 0.95);
  if (out === 'inmate') {
    fill(ctx, U.shadow, [86, 150, 114, 150, 112, 162, 100, 170, 88, 162]);
    fill(ctx, U.base, [86, 150, 94, 151, 96, 162, 100, 170, 88, 162]);
    blob(ctx, 'rgba(110,92,52,0.35)', 99, 158, 7, 5); // sweat stain
    strokeL(ctx, U.deep, 1.4, [86, 151, 100, 155, 114, 151]);
    fill(ctx, C.light, [sx(78), 134, 102, 176, 94, 178, sx(62), 150, sx(70), 138]);
    fill(ctx, C.shadow, [sx(122), 134, 98, 176, 106, 178, sx(140), 152, sx(130), 138]);
    strokeL(ctx, C.deep, 1.3, [sx(78), 134, 101, 176, sx(122), 134]);
    strokeL(ctx, C.deep, 1.1, [sx(62), 150, 94, 178]); strokeL(ctx, C.deep, 1.1, [sx(140), 152, 106, 178]);
    strokeL(ctx, C.deep, 0.9, [sx(70), 146, sx(80), 152, sx(78), 160]);
    ctx.setLineDash([1.6, 1.6]); strokeL(ctx, 'rgba(20,24,30,0.5)', 0.6, [sx(66), 150, 95, 174]); ctx.setLineDash([]);
  } else if (out === 'guard' || out === 'captain' || out === 'disguised') {
    fill(ctx, '#9da1a2', [84, 140, 116, 140, 100, 162]);
    fill(ctx, C.light, [sx(76), 136, 100, 164, 92, 168, sx(64), 150]); fill(ctx, C.shadow, [sx(124), 136, 100, 164, 108, 168, sx(136), 150]);
    strokeL(ctx, C.deep, 1.2, [sx(76), 136, 100, 164, sx(124), 136]);
    strokeL(ctx, C.deep, 1.4, [100, 164, 100, 200]);
    ctx.fillStyle = 'rgba(200,200,200,0.4)'; for (let i = 0; i < 2; i++) { ctx.beginPath(); ctx.arc(100, 176 + i * 16, 1.6, 0, 7); ctx.fill(); }
  } else if (out === 'warden') {
    fill(ctx, '#d8d3c8', [100 - nw - 6, 138, 100, 200, 100 + nw + 6, 138]);
    fill(ctx, K.trim.base, [96, 144, 104, 144, 108, 200, 92, 200]);
    fill(ctx, K.trim.deep, [95.5, 144, 104.5, 144, 103, 151, 97, 151]);
    fill(ctx, C.light, [100 - nw - 6, 138, sx(60), 158, sx(72), 164, 98, 200]);
    fill(ctx, C.shadow, [100 + nw + 6, 138, sx(140), 158, sx(128), 164, 102, 200]);
    fill(ctx, '#d8d3c4', [134, 176, 148, 176, 148, 181, 134, 181]); // pocket square
  } else if (out === 'nurse') {
    fill(ctx, K.skin.shadow, [100 - nw - 2, 140, 100, 170, 100 + nw + 2, 140]);
    strokeL(ctx, C.deep, 1.4, [100 - nw - 4, 138, 100, 172, 100 + nw + 4, 138]);
    fill(ctx, '#9a2e26', [130, 170, 136, 170, 136, 188, 130, 188]); fill(ctx, '#9a2e26', [124, 176, 142, 176, 142, 182, 124, 182]);
    ctx.strokeStyle = '#22262a'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(100 - nw - 12, 136); ctx.quadraticCurveTo(100 - nw - 10, 190, 96, 196); ctx.moveTo(100 + nw + 12, 136); ctx.quadraticCurveTo(100 + nw + 4, 175, 108, 182); ctx.stroke();
    blob(ctx, '#aeb4b8', 98, 197, 5, 5);
  } else if (out === 'civilian') {
    fill(ctx, K.trim.base, [100 - nw - 6, 138, 100 + nw + 6, 138, 104, 200, 96, 200]);
    strokeL(ctx, C.deep, 3, [100 - nw - 6, 140, 95, 200]); strokeL(ctx, C.deep, 3, [100 + nw + 6, 140, 105, 200]);
  } else if (out === 'riot') {
    fill(ctx, '#121417', [70, 140, 130, 140, 140, 200, 60, 200]);
    for (let i = 0; i < 3; i++) strokeL(ctx, '#050607', 1.6, [66, 160 + i * 14, 134, 160 + i * 14]);
    ctx.fillStyle = '#d9dde0'; ctx.font = 'bold 9px sans-serif'; ctx.textAlign = 'center'; ctx.fillText('DOC', 100, 172);
  }
}

function neckInk(ctx: CanvasRenderingContext2D, ap: Appearance, nw: number, sig: string) {
  const INK = 'rgba(34,52,66,0.82)';
  ctx.strokeStyle = INK; ctx.fillStyle = INK; ctx.lineCap = 'round';
  const x = 100 - nw * 0.38, y0 = 133;
  const star = (sx: number, sy: number) => { // a faded, homemade eight-point star with a tally beneath
    ctx.lineWidth = 1.3; ctx.beginPath();
    for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4 - Math.PI / 2, r = i % 2 ? 2 : 4.8; const px = sx + Math.cos(a) * r, py = sy + Math.sin(a) * r * 0.9; i ? ctx.lineTo(px, py) : ctx.moveTo(px, py); }
    ctx.closePath(); ctx.stroke(); ctx.globalAlpha = 0.35; ctx.lineWidth = 3; ctx.stroke(); ctx.globalAlpha = 1;
    ctx.lineWidth = 1.1; ctx.beginPath(); for (let i = 0; i < 4; i++) { ctx.moveTo(sx + 10 + i * 2.2, sy - 2); ctx.lineTo(sx + 10.6 + i * 2.2, sy + 4); } ctx.moveTo(sx + 9, sy + 3.5); ctx.lineTo(sx + 18, sy - 1.5); ctx.stroke();
  };
  if (sig === 'brick' || ap.mark === 2) star(90, 141);
  const ink = ap.ink;
  if (!ink) return;
  if (ink === 'pier') { // anchor with a 9 beside it
    ctx.lineWidth = 1.7; ctx.beginPath();
    ctx.moveTo(x, y0 + 1); ctx.lineTo(x, y0 + 13); ctx.moveTo(x - 4, y0 + 4); ctx.lineTo(x + 4, y0 + 4);
    ctx.moveTo(x - 5.5, y0 + 9); ctx.quadraticCurveTo(x, y0 + 16, x + 5.5, y0 + 9); ctx.stroke();
    ctx.font = '700 10px Oswald, sans-serif'; ctx.textAlign = 'center'; ctx.fillText('9', x + 10, y0 + 11);
  } else if (ink === 'table') { // spade with NSS beside it
    ctx.beginPath(); ctx.moveTo(x, y0); ctx.bezierCurveTo(x + 7, y0 + 5, x + 6.5, y0 + 10.5, x + 1.6, y0 + 9.6); ctx.lineTo(x + 2.5, y0 + 13.5); ctx.lineTo(x - 2.5, y0 + 13.5); ctx.lineTo(x - 1.6, y0 + 9.6); ctx.bezierCurveTo(x - 6.5, y0 + 10.5, x - 7, y0 + 5, x, y0); ctx.fill();
    ctx.font = '700 7px Oswald, sans-serif'; ctx.textAlign = 'left'; ctx.fillText('NSS', x + 7, y0 + 11);
  } else if (ink.startsWith('c:')) { // your own crew: design + initials
    const [, design, init] = ink.split(':');
    drawCrewMark(ctx, design, x, y0, 1);
    ctx.font = '700 7px Oswald, sans-serif'; ctx.textAlign = 'left'; ctx.fillText((init || '').slice(0, 4), x + 7.5, y0 + 11);
  } else if (ink === 'count') { // tally marks: years inside
    ctx.lineWidth = 1.5; ctx.beginPath();
    for (let k = 0; k < 4; k++) { ctx.moveTo(x - 6 + k * 3.4, y0 + 1); ctx.lineTo(x - 6 + k * 3.4, y0 + 13); }
    ctx.moveTo(x - 8, y0 + 11); ctx.lineTo(x + 6, y0 + 3);
    ctx.moveTo(x + 9, y0 + 3); ctx.lineTo(x + 9, y0 + 13); ctx.moveTo(x + 12.4, y0 + 3); ctx.lineTo(x + 12.4, y0 + 13); ctx.stroke();
  }
  ctx.globalAlpha = 0.3; ctx.lineWidth = 2.6; ctx.globalAlpha = 1; // (ink bleed is in the stroke alpha)
}

function beard(ctx: CanvasRenderingContext2D, K: Kit, R: () => number) {
  const H = K.hair;
  const bd = [66, 92, 74, 101, 84, 108, 92, 112, 100, 113, 108, 112, 116, 108, 126, 101, 134, 92, 132, 110, 127, 122, 118, 130, 108, 136, 100, 137, 92, 136, 82, 130, 72, 122, 68, 110];
  fill(ctx, H.base, bd);
  ctx.save(); path(ctx, bd); ctx.clip();
  fill(ctx, H.shadow, [104, 112, 134, 96, 134, 146, 104, 146]);
  fill(ctx, H.light, [66, 100, 78, 106, 80, 122, 70, 118]);
  fill(ctx, H.deep, [80, 130, 120, 130, 110, 140, 90, 140]);
  for (let i = 0; i < 520; i++) {
    const x = 66 + R() * 68, y = 98 + R() * 48, l = 1.6 + R() * 2.4, a = Math.PI / 2 + (x - 100) * 0.014 + (R() - 0.5) * 0.6;
    ctx.strokeStyle = R() < 0.5 ? H.deep : R() < 0.5 ? H.light : H.shadow; ctx.lineWidth = 0.55;
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); ctx.stroke();
  }
  ctx.restore();
  ctx.strokeStyle = H.base; ctx.lineWidth = 0.6;
  for (let i = 0; i < 45; i++) { const t = R(), x = 67 + t * 66, y = 92 + Math.sin(t * Math.PI) * 20; ctx.beginPath(); ctx.moveTo(x, y + 1.5); ctx.lineTo(x + (R() - 0.5) * 1.5, y - 0.5 - R() * 1.8); ctx.stroke(); }
  for (let i = 0; i < 40; i++) { const t = R(), x = 74 + t * 52, y = 128 + Math.sin(t * Math.PI) * 6; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + (R() - 0.5) * 2, y + 2 + R() * 2); ctx.stroke(); }
}
function moustache(ctx: CanvasRenderingContext2D, K: Kit, R: () => number) {
  const H = K.hair;
  const mt = [86, 118, 91, 113, 100, 113, 109, 113, 114, 118, 112, 121, 106, 117.5, 100, 117, 94, 117.5, 88, 121];
  fill(ctx, H.base, mt);
  ctx.save(); path(ctx, mt); ctx.clip(); fill(ctx, H.shadow, [101, 112, 116, 112, 116, 122, 101, 122]);
  ctx.lineWidth = 0.5; for (let i = 0; i < 60; i++) { const x = 87 + R() * 26, y = 113 + R() * 6; ctx.strokeStyle = R() < 0.5 ? H.deep : H.light; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + (x - 100) * 0.08, y + 2); ctx.stroke(); }
  ctx.restore();
}

function strands(ctx: CanvasRenderingContext2D, K: Kit, R: () => number, n: number, x0: number, x1: number, y0: number, y1: number, dir: (x: number, y: number) => [number, number]) {
  const H = K.hair; ctx.lineWidth = 0.6;
  for (let i = 0; i < n; i++) { const x = x0 + R() * (x1 - x0), y = y0 + R() * (y1 - y0), [dx, dy] = dir(x, y); ctx.strokeStyle = R() < 0.45 ? H.deep : R() < 0.5 ? H.light : H.shadow; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + dx, y + dy); ctx.stroke(); }
}
/** Light the clipped hair shape: key-lit block upper left, the right side in shadow. */
function shadeHair(ctx: CanvasRenderingContext2D, K: Kit, p: number[]) {
  const H = K.hair;
  fill(ctx, H.base, p);
  ctx.save(); path(ctx, p); ctx.clip();
  fill(ctx, H.light, [50, 20, 98, 20, 92, 52, 50, 70]);
  fill(ctx, H.shadow, [108, 20, 160, 20, 160, 200, 112, 200, 114, 60]);
}

function hairTop(ctx: CanvasRenderingContext2D, ap: Appearance, K: Kit, R: () => number, uniform: boolean, riot: boolean) {
  const H = K.hair, st = ap.hairStyle;
  if (riot) { // helmet, visor up
    const hm = [58, 84, 58, 56, 70, 36, 100, 26, 130, 36, 142, 56, 142, 84, 132, 84, 132, 62, 100, 56, 68, 62, 68, 84];
    fill(ctx, '#1d2228', hm);
    ctx.save(); path(ctx, hm); ctx.clip(); fill(ctx, '#3a424b', [50, 20, 96, 20, 86, 50, 50, 70]); fill(ctx, '#121519', [112, 20, 150, 20, 150, 90, 120, 90]); ctx.restore();
    strokeL(ctx, 'rgba(10,8,8,0.8)', 1.2, hm.concat(hm[0], hm[1]));
    fill(ctx, 'rgba(96,130,156,0.45)', [64, 40, 136, 40, 140, 58, 60, 58]); // visor, raised
    strokeL(ctx, 'rgba(220,236,250,0.5)', 1, [70, 44, 110, 44]);
    fill(ctx, 'rgba(8,8,10,0.45)', [64, 62, 136, 62, 134, 78, 66, 78]);
    return;
  }
  if (uniform) { // peaked cap pulled low
    if (st === 5 || st === 4 || st === 8) { fill(ctx, H.shadow, [64, 66, 70, 58, 72, 100, 64, 98]); fill(ctx, H.deep, [136, 66, 130, 58, 128, 100, 136, 98]); } // hair tucked under
    const C = K.cloth, T = ap.outfit === 'captain' ? K.trim : { base: '#0c0f16', light: '#c2a24c' } as unknown as typeof K.trim;
    fill(ctx, C.base, [62, 62, 64, 44, 80, 32, 100, 29, 120, 32, 136, 44, 138, 62]);
    fill(ctx, C.shadow, [104, 30, 120, 32, 136, 44, 138, 62, 108, 62]);
    fill(ctx, C.light, [66, 46, 80, 34, 92, 31, 84, 50, 70, 56]);
    fill(ctx, '#0d0f13', [58, 62, 142, 62, 132, 74, 100, 78, 68, 74]);
    strokeL(ctx, 'rgba(160,180,200,0.35)', 0.8, [66, 71, 100, 76, 132, 71]);
    fill(ctx, T.base, [64, 58, 136, 58, 137, 63, 63, 63]);
    fill(ctx, ap.outfit === 'captain' ? K.trim.light : '#c2a24c', [96, 40, 104, 40, 106, 48, 100, 53, 94, 48]);
    fill(ctx, 'rgba(10,8,8,0.55)', [64, 74, 136, 74, 134, 82, 66, 82]);
    return;
  }
  let p: number[] | null = null;
  switch (st) {
    case 0: return; // buzzed: the stubble was drawn on the scalp
    case 7: { // bald: a hard highlight on the dome
      fill(ctx, K.skin.light, [76, 50, 88, 44, 98, 43, 92, 50, 80, 56]);
      if (isAged(ap)) for (let i = 0; i < 260; i++) { const s = R() < 0.5 ? -1 : 1, x = 100 + s * (26 + R() * 9), y = 66 + R() * 24; blob(ctx, css(mute(hex(ap.hairColor), 0.3, 0.85), 0.5), x, y, 0.5, 0.5); }
      return;
    }
    case 6: { // a short, scruffy mohawk ridge
      const mh = [91, 58, 90, 44, 92, 36, 95, 31, 98, 27, 101, 29, 104, 26, 107, 31, 110, 36, 111, 44, 110, 58, 105, 54, 100, 56, 95, 54];
      fill(ctx, H.base, mh);
      ctx.save(); path(ctx, mh); ctx.clip();
      fill(ctx, H.light, [88, 60, 88, 26, 99, 26, 98, 58]); fill(ctx, H.shadow, [104, 26, 114, 26, 114, 60, 104, 58]);
      strands(ctx, K, R, 90, 90, 111, 28, 58, (x) => [(x - 100) * 0.12, -5]);
      ctx.restore();
      strokeL(ctx, 'rgba(10,8,8,0.6)', 0.8, mh.concat(mh[0], mh[1]));
      return;
    }
    case 1: p = [66, 70, 66, 56, 72, 45, 86, 38, 100, 36, 114, 38, 128, 45, 134, 56, 134, 70, 129, 59, 122, 56, 116, 51, 110, 55, 104, 50, 97, 54, 90, 50, 84, 55, 76, 54, 71, 59]; break;
    case 2: p = [66, 72, 65, 54, 74, 42, 90, 35, 106, 34, 120, 38, 130, 46, 135, 58, 134, 72, 128, 56, 118, 49, 104, 47, 86, 49, 74, 58]; break;
    case 3: { // tight curls: bumps around the silhouette
      p = [62, 74, 60, 56, 68, 40, 84, 30, 100, 27, 116, 30, 132, 40, 140, 56, 138, 74, 130, 60, 116, 54, 100, 56, 84, 54, 70, 60];
      shadeHair(ctx, K, p);
      for (let i = 0; i < 160; i++) { const x = 62 + R() * 76, y = 28 + R() * 34; ctx.strokeStyle = R() < 0.5 ? H.deep : H.light; ctx.lineWidth = 0.7; ctx.beginPath(); ctx.arc(x, y, 1.4 + R(), R() * 6, R() * 6 + 3.5); ctx.stroke(); }
      ctx.restore();
      ctx.save(); for (let i = 0; i < 16; i++) { const a = Math.PI * (1.02 + i * 0.062), x = 100 + Math.cos(a) * 39, y = 62 + Math.sin(a) * 34; blob(ctx, i < 8 ? H.base : H.shadow, x, y, 4, 3.6); } ctx.restore();
      return;
    }
    case 4: p = [64, 150, 60, 62, 68, 42, 84, 33, 100, 30, 116, 33, 132, 42, 140, 62, 136, 150, 128, 146, 132, 96, 130, 66, 120, 52, 100, 48, 86, 54, 72, 66, 70, 96, 72, 146]; break;
    case 5: p = [66, 70, 66, 54, 74, 42, 88, 35, 100, 34, 112, 35, 126, 42, 134, 54, 134, 70, 128, 56, 114, 48, 100, 47, 86, 48, 72, 56]; break;
    case 8: p = [66, 70, 66, 54, 74, 42, 88, 35, 100, 34, 112, 35, 126, 42, 134, 54, 134, 70, 128, 56, 114, 50, 100, 49, 86, 50, 72, 56]; break;
    default: return;
  }
  shadeHair(ctx, K, p);
  if (st === 2) { strands(ctx, K, R, 140, 64, 136, 34, 72, (x, y) => [(x - 100) * 0.04 + 1.5, -3 - (72 - y) * 0.03]); strokeL(ctx, H.light, 2, [76, 46, 96, 40, 118, 42]); } // slicked back, greasy shine
  else if (st === 8) { ctx.strokeStyle = H.deep; ctx.lineWidth = 1.2; for (let i = -3; i <= 3; i++) { ctx.beginPath(); ctx.moveTo(100 + i * 8, 54); ctx.quadraticCurveTo(100 + i * 9.5, 40, 100 + i * 7, 32); ctx.stroke(); } }
  else strands(ctx, K, R, st === 4 ? 260 : 140, 62, 138, 32, st === 4 ? 150 : 70, (x, y) => st === 4 && y > 70 ? [(x - 100) * 0.02, 5] : [(x - 100) * 0.06, 3.5]);
  ctx.restore();
  strokeL(ctx, 'rgba(10,8,8,0.5)', 0.8, p.concat(p[0], p[1]));
  if (st === 8) for (const s of [-1, 1]) for (let i = 0; i < 9; i++) { const x = 100 + s * (37 + i * 0.6), y = 72 + i * 8; blob(ctx, '#0c0a0a', x, y, 3.6, 4.4); blob(ctx, H.base, x, y, 3, 3.8); blob(ctx, H.light, x - 0.8, y - 1, 1.4, 1.6); }
  if (st === 5) { fill(ctx, '#1c1c1f', [128, 52, 134, 50, 136, 58, 130, 60]); } // hair tie at the back
}

/** A self-made crew's tattoo design, centred on x, top at y (≈14px tall at s=1). Also used by the founding screen. */
export function drawCrewMark(ctx: CanvasRenderingContext2D, design: string, x: number, y: number, s: number) {
  ctx.save(); ctx.translate(x, y); ctx.scale(s, s); ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.lineWidth = 1.4;
  ctx.beginPath();
  if (design === 'crown') { ctx.moveTo(-6, 12); ctx.lineTo(-6, 4); ctx.lineTo(-3, 8); ctx.lineTo(0, 1); ctx.lineTo(3, 8); ctx.lineTo(6, 4); ctx.lineTo(6, 12); ctx.closePath(); ctx.stroke(); ctx.fillRect(-6, 11, 12, 2); }
  else if (design === 'star') { for (let i = 0; i < 5; i++) { const a = -Math.PI / 2 + i * Math.PI * 4 / 5; const px = Math.cos(a) * 6.5, py = 7 + Math.sin(a) * 6.5; if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py); } ctx.closePath(); ctx.stroke(); }
  else if (design === 'dagger') { ctx.moveTo(0, 0); ctx.lineTo(1.6, 3); ctx.lineTo(1.2, 9); ctx.lineTo(-1.2, 9); ctx.lineTo(-1.6, 3); ctx.closePath(); ctx.fill(); ctx.beginPath(); ctx.moveTo(-4.5, 9.4); ctx.lineTo(4.5, 9.4); ctx.moveTo(0, 9.4); ctx.lineTo(0, 13.5); ctx.stroke(); }
  else if (design === 'lock') { ctx.arc(0, 5.5, 3.4, Math.PI, 0); ctx.stroke(); ctx.fillRect(-5, 5.5, 10, 8); }
  else { ctx.strokeRect(-6.5, 3, 6, 6); ctx.strokeRect(0.5, 5, 6, 6); ctx.fillRect(-4.2, 5.2, 1.6, 1.6); ctx.fillRect(2.7, 7.2, 1.6, 1.6); } // dice: snake eyes
  ctx.restore();
}
