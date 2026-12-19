// Greywater trailer score: the composition.
// Turns an EDL into note and hit events on a beat grid that starts at introEnd.
//
// Key: D minor. Default tempo 70 BPM (one bar = 3.43 s).
// The motif ("Greywater"):  D - A - Bb - G | A      (1.5 + 0.5 + 1.5 + 0.5 | 4 beats)
// Its answer:               D - A - Bb - C | D
// The A-Bb-A semitone is the prison sigh; the answer climbs out (the escape).

import { SR, mtof, rng } from './dsp.mjs';
import { renderSfx } from './sfx.mjs';
import {
  stringNote, braam, drum, taikoEnsemble, tick, heartbeat, piano, subDrop, riser, whoosh,
  metal, reverseSwell, cymbalSource, wind, shaker, crash, legatoLine, pizz,
} from './instruments.mjs';

export const MOTIF = { notes: [0, 7, 8, 5, 7], rhythm: [1.5, 0.5, 1.5, 0.5, 4] };
export const ANSWER = { notes: [0, 7, 8, 10, 12], rhythm: [1.5, 0.5, 1.5, 0.5, 4] };
export const NOTE_NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
const nn = (m) => NOTE_NAMES[((m % 12) + 12) % 12] + (Math.floor(m / 12) - 1);

// Chords: pitch classes, root first.
const CH = {
  Dm: [2, 5, 9], Bb: [10, 2, 5], Gm: [7, 10, 2], A: [9, 1, 4], Asus: [9, 2, 4],
  F: [5, 9, 0], C: [0, 4, 7], Eb: [3, 7, 10],
};
const PROG = {
  fog: ['Dm', 'Dm', 'Bb', 'Dm'],
  world: ['Dm', 'A', 'Bb', 'A'],
  tension: ['Dm', 'Eb', 'Dm', 'A'],
  escalation: ['Dm', 'A', 'Bb', 'C'],
  riot: ['Bb', 'C', 'Dm', 'A'],
  climax: [['Dm', 'Bb'], 'A', ['Dm', 'Bb'], ['C', 'A']],
  title: ['Dm'],
};
PROG.comic = ['Dm'];
PROG.aftermath = ['Dm'];
PROG.ident = ['Dm'];
const MOODS = Object.keys(PROG);

// Trailer section names (and older mood keywords) mapped to arrangement moods.
const NAME_MOOD = {
  ident: 'ident', intro: 'ident', cold_open: 'fog', the_rock: 'world', world_characters: 'world', turn: 'tension',
  tension_guards: 'tension', escalation: 'escalation', gangs_betting: 'escalation', riot: 'riot', comic_beat: 'comic',
  escape: 'climax', aftermath: 'aftermath', title: 'title', title_endcards: 'title',
};
const KEYWORDS = [['riot', 'riot'], ['escape', 'climax'], ['crescendo', 'climax'], ['comic', 'comic'], ['office', 'comic'],
  ['dawn', 'aftermath'], ['title', 'title'], ['ostinato', 'escalation'], ['pulse', 'tension'], ['tension', 'tension'],
  ['fog', 'fog'], ['drone', 'fog'], ['ident', 'ident']];

/** Arrangement mood for a section: an explicit mood keyword, else its name, else keywords in its mood text. */
export function sectionMood(s) {
  if (MOODS.includes(s?.mood)) return { mood: s.mood, via: 'mood' };
  if (NAME_MOOD[s?.name]) return { mood: NAME_MOOD[s.name], via: 'name' };
  if (NAME_MOOD[s?.mood]) return { mood: NAME_MOOD[s.mood], via: 'mood name' };
  const txt = String(s?.mood ?? '').toLowerCase();
  for (const [k, m] of KEYWORDS) if (txt.includes(k)) return { mood: m, via: `keyword "${k}"` };
  return { mood: 'world', via: 'default' };
}

/**
 * Silence windows [t, resume). Rules, in order:
 *  - explicit "resume" (absolute) or "dur" on the hit;
 *  - with shots[]: silence covers only the black span it falls in (contiguous blacks merged);
 *    a silence inside a picture shot covers that shot only if the shot has "silence": true,
 *    otherwise it moves to the nearest black span within 2 s, or is ignored;
 *  - without shots[] (older EDLs): until the next hit or section start.
 */
export function resolveSilences(edl) {
  const notes = [];
  const shots = [...(edl.shots ?? [])].sort((a, b) => a.start - b.start);
  const blacks = [];
  for (const s of shots) {
    if (s.kind !== 'black') continue;
    const last = blacks[blacks.length - 1];
    if (last && s.start - last.end < 0.02) last.end = s.end; else blacks.push({ start: s.start, end: s.end });
  }
  const hits = [...(edl.hits ?? [])].sort((a, b) => a.t - b.t);
  const out = [];
  for (const h of hits.filter((x) => x.kind === 'silence')) {
    let t = h.t, resume;
    if (h.resume != null) resume = h.resume;
    else if (h.dur != null) resume = t + h.dur;
    else if (shots.length) {
      let b = blacks.find((x) => t >= x.start - 0.02 && t < x.end - 0.02);
      if (!b) {
        const marked = shots.find((x) => x.kind !== 'black' && x.silence && t >= x.start && t < x.end);
        if (marked) resume = marked.end;
        else {
          const near = blacks.map((x) => ({ x, d: Math.min(Math.abs(x.start - t), Math.abs(x.end - t)) })).filter((y) => y.d <= 2).sort((p, q) => p.d - q.d)[0];
          if (!near) { notes.push(`  silence@${t}: inside a shot and no black span nearby, ignored`); continue; }
          b = near.x;
          notes.push(`  silence@${t}: inside a shot, moved to the black span ${b.start}-${b.end}`);
          t = b.start;
        }
      }
      if (b) resume = b.end;
    } else {
      const next = hits.find((x) => x.t > t + 1e-6 && x.kind !== 'silence');
      const nextSec = (edl.sections ?? []).find((s) => s.start > t + 0.05);
      resume = next ? next.t : nextSec ? nextSec.start : edl.duration;
    }
    if (out.some((w) => Math.abs(w.t - t) < 1e-3)) { out.find((w) => Math.abs(w.t - t) < 1e-3).hits.push(h.t); continue; }
    out.push({ t, resume, hits: [h.t] });
  }
  out.sort((a, b) => a.t - b.t);
  for (const w of out) notes.push(`  silence ${w.t.toFixed(2)}-${w.resume.toFixed(2)} (${(w.resume - w.t).toFixed(2)} s, from hit ${w.hits.join(', ')})`);
  return { silences: out, notes };
}

/** Lowest midi note >= lo with pitch class pc. */
const at = (pc, lo) => lo + ((pc - lo) % 12 + 12) % 12;

export function compose(edl, era, halls) {
  const bpm = edl.bpm ?? 70;
  const beat = 60 / bpm, bar = beat * 4;
  const T0 = edl.introEnd ?? 0;
  const sections = [...(edl.sections ?? [])].sort((a, b) => a.start - b.start);
  const hits = [...(edl.hits ?? [])].sort((a, b) => a.t - b.t);
  const log = [];

  const gridBeat = (t) => (t - T0) / beat;
  const sectionAt = (t) => sections.find((s) => t >= s.start - 1e-6 && t < s.end - 1e-6) ?? sections[sections.length - 1];
  const moodOf = (s) => sectionMood(s).mood;
  const firstBar = (s) => Math.round(gridBeat(s.start) / 4);

  const { silences, notes: silenceNotes } = resolveSilences(edl);
  log.push(...silenceNotes);
  const silenced = (t) => silences.some((w) => t >= w.t - 1e-6 && t < w.resume - 1e-6);
  /** First audible time of a section (after any silence covering its start). */
  const liveStart = (s) => { const w = silences.find((x) => s.start >= x.t - 1e-3 && s.start < x.resume); return w ? w.resume : s.start; };
  let sfxSeed = 5000;
  /** Score-placed sound effects (room tone, smack, sea) go to the sfx stem. */
  const sfxAt = (ev) => renderSfx(era(ev.t).sfx, ev, (sfxSeed += 31));
  /** Snap to the beat grid when within 150 ms. */
  const snap = (t) => { const b = Math.round((t - T0) / beat); const g = T0 + b * beat; return Math.abs(g - t) < 0.15 ? g : t; };

  function chordAt(t) {
    const s = sectionAt(t);
    const prog = PROG[moodOf(s)];
    const b = gridBeat(t);
    const lb = Math.floor(b / 4 + 1e-6) - firstBar(s);
    const e = prog[((lb % prog.length) + prog.length) % prog.length];
    if (Array.isArray(e)) return e[(((b % 4) + 4) % 4) >= 2 - 1e-6 ? 1 : 0];
    return e;
  }

  /** Grid points in [a, b) at `sub` subdivisions per beat. */
  function grid(a, b, sub) {
    const out = [];
    const k0 = Math.ceil(gridBeat(a) * sub - 1e-6);
    for (let k = k0; ; k++) {
      const t = T0 + (k / sub) * beat;
      if (t >= b - 1e-6) break;
      const beatNo = k / sub;
      out.push({ t, k, pos: ((beatNo % 4) + 4) % 4, bar: Math.floor(beatNo / 4 + 1e-9) });
    }
    return out;
  }

  /** Chord segments of a section, merged when the chord repeats. */
  function segments(s) {
    const pts = [s.start, ...grid(s.start, s.end, 0.5).map((g) => g.t).filter((t) => t > s.start + 0.05), s.end];
    const segs = [];
    for (let i = 0; i < pts.length - 1; i++) {
      const c = chordAt(pts[i] + 0.01);
      if (segs.length && segs[segs.length - 1].chord === c) segs[segs.length - 1].t1 = pts[i + 1];
      else segs.push({ t0: pts[i], t1: pts[i + 1], chord: c });
    }
    return segs;
  }

  /** Sustained string section voicing with simple voice leading, merged ties. */
  function pad(s, roles) {
    const segs = segments(s);
    for (const role of roles) {
      if (!role) continue;
      let prev = null;
      const lines = [];
      for (const seg of segs) {
        const pcs = CH[seg.chord];
        let notes;
        if (role.bass) notes = [at(pcs[0], role.lo)];
        else if (role.line) notes = [role.line(seg)];
        else {
          const cands = [];
          for (let m = role.lo; m <= role.hi; m++) if (pcs.includes(((m % 12) + 12) % 12)) cands.push(m);
          const ref = prev ? prev.reduce((a, b) => a + b, 0) / prev.length : (role.lo + role.hi) / 2;
          cands.sort((a, b) => Math.abs(a - ref) - Math.abs(b - ref));
          notes = [];
          const used = new Set();
          for (const m of cands) { if (notes.length >= role.count) break; if (!used.has(m % 12)) { used.add(m % 12); notes.push(m); } }
        }
        prev = notes;
        lines.push({ ...seg, notes });
      }
      // Tie notes that continue into the next segment.
      const active = new Map();
      const flush = (m, end) => {
        const st = active.get(m);
        if (st === undefined) return;
        active.delete(m);
        play(m, st, end);
      };
      const play = (m, st, end) => {
        const u = (st - s.start) / Math.max(1e-3, s.end - s.start);
        stringNote(era(st).strings, {
          t: st - 0.04, dur: end - st + 0.12, midi: m, vel: role.vel * (1 + (role.ramp ?? 0) * u),
          voices: role.voices ?? 7, attack: role.attack ?? 0.6, release: role.release ?? 1.1,
          bright: role.bright ?? 1, tremolo: role.tremolo ?? 0, swell: role.swell ?? 0, send: role.send ?? 0.45,
          pan: role.pan ?? 0, detune: role.detune ?? 12, spread: role.spread ?? 0.7,
        });
      };
      for (const l of lines) {
        for (const m of [...active.keys()]) if (!l.notes.includes(m)) flush(m, l.t0);
        for (const m of l.notes) if (!active.has(m)) active.set(m, l.t0);
      }
      for (const m of [...active.keys()]) flush(m, s.end + (role.overhang ?? 0.15));
    }
  }

  /** Spiccato ostinato on the chord root. pattern: semitone offsets from the root per step (null = rest). */
  function ostinato(s, { sub = 2, lo = 38, pattern, accents, vel = 0.4, ramp = 0, octave = true, from, to }) {
    for (const g of grid(from ?? s.start, to ?? s.end, sub)) {
      if (silenced(g.t)) continue;
      const step = Math.round(g.pos * sub) % pattern.length;
      const off = pattern[step];
      if (off === null) continue;
      const root = at(CH[chordAt(g.t + 0.01)][0], lo);
      const u = (g.t - s.start) / (s.end - s.start);
      const v = vel * (1 + ramp * u) * accents[step % accents.length];
      const len = (beat / sub) * 0.8;
      stringNote(era(g.t).strings, { t: g.t, dur: len, midi: root + off, vel: v, voices: 4, detune: 9, attack: 0.006, release: 0.18, short: true, bright: 1.1, send: 0.3, pan: -0.15, spread: 0.5 });
      if (octave) stringNote(era(g.t).strings, { t: g.t + 0.004, dur: len, midi: root + off + 12, vel: v * 0.7, voices: 4, detune: 9, attack: 0.006, release: 0.16, short: true, bright: 1.2, send: 0.3, pan: 0.25, spread: 0.5 });
    }
  }

  /** Play a motif (MOTIF/ANSWER shape) from time t on a string section or piano. */
  function motif(t, base, shape, inst, opt = {}) {
    if (inst !== 'piano') {
      // Strings: one played legato phrase (glides, bow changes, humanised).
      const notes = [];
      let tt = t;
      shape.notes.forEach((off, i) => {
        const d = shape.rhythm[i] * beat * (opt.stretch ?? 1);
        const until = Math.min(opt.until ?? 1e9, ...silences.filter((w) => w.t > t).map((w) => w.t));
        if (tt < until - 0.05) notes.push({ t: tt, dur: Math.min(d, until - tt) + (i === shape.notes.length - 1 ? 0 : 0.03), midi: base + off, vel: (opt.vel ?? 0.6) * (i === 4 ? 0.95 : 1) });
        tt += d;
      });
      if (notes.length) legatoLine(era(t).strings, notes, {
        voices: opt.voices ?? 6, detune: opt.detune ?? 8, attack: opt.attack ?? 0.14, release: opt.release ?? 0.6,
        vib: opt.vib ?? 0.007, bright: opt.bright ?? 1.15, send: opt.send ?? 0.5, pan: opt.pan ?? 0, spread: 0.45,
        seed: Math.floor(t * 1000) + base,
      });
      return;
    }
    let tt = t;
    shape.notes.forEach((off, i) => {
      const d = shape.rhythm[i] * beat * (opt.stretch ?? 1);
      if (opt.until && tt >= opt.until) return;
      if (!silenced(tt)) {
        const midi = base + off;
        if (inst === 'piano') piano(era(tt).keys, { t: tt, midi, vel: opt.vel ?? 0.45, dur: Math.max(d * 1.4, 1.5), send: 0.6 });
        else {
          const dur = Math.min(d, (opt.until ?? 1e9) - tt) + 0.06;
          stringNote(era(tt).strings, {
            t: tt, dur, midi, vel: (opt.vel ?? 0.6) * (i === 4 ? 0.95 : 1), voices: opt.voices ?? 6, detune: opt.detune ?? 8,
            attack: opt.attack ?? 0.14, release: opt.release ?? 0.6, vib: opt.vib ?? 0.007, bright: opt.bright ?? 1.15,
            send: opt.send ?? 0.5, pan: opt.pan ?? 0, spread: 0.45, swell: i === 4 ? 0.25 : 0.1,
          });
        }
      }
      tt += d;
    });
  }

  // -------------------------------------------------------------------------
  // Sections
  // -------------------------------------------------------------------------

  const ARR = {
    fog(s) {
      const L = s.end - s.start;
      // Pre-swell into the end of the intro: reversed hall tail of a low D chord.
      const pre = new Float32Array(Math.floor(1.2 * SR));
      {
        const r = rng(5);
        for (const m of [38, 50, 57]) { let ph = 0; const f = mtof(m); for (let i = 0; i < pre.length; i++) { ph += 2 * Math.PI * f / SR; pre[i] += Math.sin(ph) * Math.exp(-i / SR / 0.5) * 0.3; } }
        for (let i = 0; i < pre.length; i++) pre[i] += (r() * 2 - 1) * 0.05 * Math.exp(-i / SR / 0.2);
      }
      reverseSwell(era(s.start - 0.9).fx, halls.hall, { t: s.start, len: 0.9, vel: 0.35, src: pre });
      stringNote(era(s.start).strings, { t: s.start, dur: L + 0.4, midi: 38, vel: 0.28, attack: 2.5, release: 2.0, bright: 0.45, voices: 7, send: 0.5 });
      stringNote(era(s.start).strings, { t: s.start + bar * 0.75, dur: bar * 1.35, midi: 45, vel: 0.2, attack: 2.2, release: 1.6, bright: 0.5, send: 0.5 });
      stringNote(era(s.start).strings, { t: s.start + bar * 2, dur: bar, midi: 46, vel: 0.2, attack: 1.2, release: 1.4, bright: 0.5, send: 0.5 });
      stringNote(era(s.start).strings, { t: s.start + bar * 3, dur: Math.max(0.5, L - bar * 3 + 0.2), midi: 45, vel: 0.2, attack: 1.2, release: 1.6, bright: 0.5, send: 0.5 });
      // Flautando violins: open fifth D5-A5, F5 colouring the Bb bar.
      for (const m of [74, 81]) stringNote(era(s.start).strings, { t: s.start + bar * 0.4, dur: L - bar * 0.4 + 0.3, midi: m, vel: 0.09, voices: 5, attack: 4.5, release: 2.5, bright: 0.25, send: 0.75, detune: 8, spread: 0.9 });
      stringNote(era(s.start).strings, { t: s.start + bar * 2, dur: bar, midi: 77, vel: 0.07, voices: 5, attack: 1.8, release: 1.8, bright: 0.25, send: 0.75 });
      // The motif, slowed to a whisper on felt piano.
      [[1, 74, 0.42], [3.5, 69, 0.36], [6, 70, 0.4], [8, 67, 0.36], [11, 69, 0.38]].forEach(([b, m, v]) => {
        if (s.start + b * beat < s.end) piano(era(s.start).keys, { t: s.start + b * beat, midi: m, vel: v, dur: 4, send: 0.75 });
      });
      if (s.start + 12 * beat < s.end) { piano(era(s.start).keys, { t: s.start + 12 * beat, midi: 38, vel: 0.22, dur: 4, send: 0.6 }); piano(era(s.start).keys, { t: s.start + 12 * beat, midi: 50, vel: 0.2, dur: 4, send: 0.6 }); }
      wind(era(s.start).fx, { t: s.start - 0.3, dur: L + bar * 1.2, vel: 0.5, send: 0.15 });
    },

    world(s) {
      pad(s, [
        { bass: true, lo: 33, vel: 0.42, attack: 1.2, bright: 0.5, release: 1.4 },
        { lo: 53, hi: 66, count: 2, vel: 0.24, attack: 1.0, bright: 0.6, ramp: 0.3 },
        { lo: 69, hi: 79, count: 1, vel: 0.13, attack: 1.6, bright: 0.45, voices: 6, send: 0.65 },
      ]);
      ostinato(s, { sub: 2, lo: 38, pattern: [0, 0, 12, 0, 0, 0, 12, 7], accents: [1, 0.5, 0.75, 0.5, 0.9, 0.5, 0.75, 0.55], vel: 0.34, ramp: 0.4, octave: false });
      for (const g of grid(s.start, s.end, 1)) if (!silenced(g.t)) heartbeat(era(g.t).perc, { t: g.t, vel: 0.8 + 0.2 * (g.t - s.start) / (s.end - s.start) });
      motif(snap(s.start), 50, MOTIF, 'strings', { vel: 0.7, voices: 4, detune: 6, vib: 0.0075, bright: 0.95, pan: -0.25, until: s.end });
      motif(snap(s.start) + 2 * bar, 62, MOTIF, 'piano', { vel: 0.5, until: s.end });
    },

    tension(s) {
      const sigh = [81, 82, 81, 81];
      pad(s, [
        { bass: true, lo: 33, vel: 0.5, attack: 0.8, bright: 0.55 },
        { lo: 50, hi: 62, count: 2, vel: 0.26, attack: 0.5, tremolo: 0.55, bright: 0.8, ramp: 0.6 },
        { line: (seg) => sigh[(Math.round(gridBeat(seg.t0) / 4) - firstBar(s)) % 4] ?? 81, vel: 0.15, attack: 0.9, tremolo: 0.5, bright: 0.5, voices: 6, send: 0.6, ramp: 0.8 },
      ]);
      ostinato(s, { sub: 4, lo: 38, pattern: [0, 0, 0, 12, 0, 0, 1, 0, 0, 0, 0, 12, 0, 1, 0, 0], accents: [1, 0.45, 0.6, 0.7], vel: 0.32, ramp: 0.7 });
      for (const g of grid(s.start, s.end, 4)) {
        if (silenced(g.t)) continue;
        const step = Math.round(g.pos * 4) % 4;
        const u = (g.t - s.start) / (s.end - s.start);
        tick(era(g.t).perc, { t: g.t, vel: [0.85, 0.3, 0.5, 0.35][step] * (0.55 + 0.45 * u), pitch: step % 2 ? 1.25 : 1, pan: step % 2 ? 0.4 : -0.35 });
      }
      for (const g of grid(s.start, Math.min(s.end, s.start + 2 * bar), 1)) heartbeat(era(g.t).perc, { t: g.t, vel: 0.7 * (1 - (g.t - s.start) / (2 * bar)) });
      for (const g of grid(s.start, s.end, 1 / 4)) {
        const root = at(CH[chordAt(g.t + 0.01)][0], 26);
        piano(era(g.t).keys, { t: g.t, midi: root, vel: 0.55, dur: bar, send: 0.5 });
        piano(era(g.t).keys, { t: g.t, midi: root + 12, vel: 0.45, dur: bar, send: 0.5 });
      }
      // Motif head on low strings: D - A - Bb (the Bb lands on the Eb chord).
      motif(s.start, 50, { notes: [0, 7, 8], rhythm: [1.5, 0.5, 6] }, 'strings', { vel: 0.6, voices: 6, bright: 0.9, until: Math.min(s.end, s.start + 2 * bar) });
      // Last bar: everything leans forward.
      const lastBar = Math.max(s.start, s.end - bar);
      stringNote(era(lastBar).strings, { t: lastBar, dur: s.end - lastBar, midi: 57, vel: 0.3, swell: 1.4, attack: 0.3, release: 0.3, bright: 1, tremolo: 0.4 });
      stringNote(era(lastBar).strings, { t: lastBar, dur: s.end - lastBar, midi: 69, vel: 0.22, swell: 1.4, attack: 0.3, release: 0.3, bright: 1, tremolo: 0.4 });
    },

    escalation(s) {
      pad(s, [
        { bass: true, lo: 33, vel: 0.5, attack: 0.25, bright: 0.7, ramp: 0.3 },
        { lo: 45, hi: 57, count: 2, vel: 0.3, attack: 0.25, bright: 0.85, ramp: 0.4 },
        { lo: 57, hi: 69, count: 2, vel: 0.24, attack: 0.3, bright: 0.9, ramp: 0.4 },
        { lo: 69, hi: 81, count: 2, vel: 0.18, attack: 0.5, bright: 0.85, ramp: 0.6, send: 0.55 },
      ]);
      ostinato(s, { sub: 4, lo: 38, pattern: [0, 0, 12, 0, 0, 12, 0, 7, 0, 0, 12, 0, 0, 12, 7, 12], accents: [1, 0.5, 0.75, 0.5], vel: 0.45, ramp: 0.45 });
      // Driving violin figure in bars 3-4.
      for (const g of grid(s.start + 2 * bar, s.end, 2)) {
        const pcs = CH[chordAt(g.t + 0.01)];
        const step = Math.round(g.pos * 2) % 4;
        const m = [at(pcs[0], 74), at(pcs[2], 67), at(pcs[1], 72), at(pcs[2], 67)][step];
        stringNote(era(g.t).strings, { t: g.t, dur: beat * 0.42, midi: m, vel: 0.3 + 0.12 * (step === 0), voices: 5, attack: 0.008, release: 0.15, short: true, bright: 1.1, send: 0.45, pan: 0.3 });
      }
      for (const g of grid(s.start, s.end, 4)) {
        if (silenced(g.t)) continue;
        const p = Math.round(g.pos * 4) / 4;
        const u = (g.t - s.start) / (s.end - s.start);
        const lb = g.bar - firstBar(s);
        const T = { 0: [50, 1], 1.5: [62, 0.5], 2: [50, 0.85], 3: [70, 0.45], 3.5: [62, 0.6], 3.75: [66, 0.5] }[p];
        if (T) { if (p === 0 || p === 2) taikoEnsemble(era(g.t).perc, { t: g.t, f: T[0], vel: T[1] * (0.75 + 0.3 * u), count: 2 }); else drum(era(g.t).perc, { t: g.t, f: T[0], vel: T[1] * (0.75 + 0.3 * u), decay: 0.7, pan: (p * 0.4) % 0.8 - 0.4 }); }
        if (lb === 3 && p >= 2) drum(era(g.t).perc, { t: g.t, f: 120 + 40 * (p - 2), vel: 0.3 + 0.25 * (p - 2), decay: 0.35, pan: (p * 4) % 2 ? 0.45 : -0.45 });
        if (p % 0.5 === 0) tick(era(g.t).perc, { t: g.t, vel: 0.35, pan: p % 1 ? 0.4 : -0.4 });
        shaker(era(g.t).perc, { t: g.t, vel: (0.35 + 0.4 * u) * ((p * 4) % 2 ? 0.55 : 1), pan: 0.45 });
      }
      motif(snap(s.start), 50, MOTIF, 'strings', { vel: 0.75, voices: 7, attack: 0.07, bright: 1.1, until: Math.min(s.end, s.start + 2 * bar) });
      motif(snap(s.start), 62, MOTIF, 'strings', { vel: 0.45, voices: 6, attack: 0.07, bright: 1.0, until: Math.min(s.end, s.start + 2 * bar), pan: 0.2 });
      if (s.end - s.start > 2.5 * bar) motif(snap(s.start) + 2 * bar, 62, ANSWER, 'strings', { vel: 0.6, voices: 7, attack: 0.08, bright: 1.1, until: s.end, pan: 0.15 });
    },

    riot(s) {
      pad(s, [
        { bass: true, lo: 28, vel: 0.75, attack: 0.08, bright: 0.85, swell: 0.3 },
        { bass: true, lo: 40, vel: 0.5, attack: 0.08, bright: 0.9 },
        { lo: 50, hi: 64, count: 3, vel: 0.42, attack: 0.1, bright: 1.0, swell: 0.3 },
        { lo: 69, hi: 86, count: 3, vel: 0.3, attack: 0.12, bright: 1.1, swell: 0.4, send: 0.5 },
      ]);
      ostinato(s, { sub: 4, lo: 38, pattern: [0, 0, 12, 0, 0, 12, 0, 7, 0, 0, 12, 0, 0, 12, 7, 12], accents: [1, 0.55, 0.75, 0.55], vel: 0.62, ramp: 0.2 });
      for (const g of grid(s.start, s.end, 4)) {
        if (silenced(g.t)) continue;
        const p = Math.round(g.pos * 4) / 4;
        if (p === 0 || p === 2) taikoEnsemble(era(g.t).perc, { t: g.t, f: 46, vel: 1.05, count: 3 });
        else if (p % 0.5 === 0) drum(era(g.t).perc, { t: g.t, f: 60, vel: 0.58, decay: 0.45, pan: p % 1 ? 0.35 : -0.35 });
        if (p >= 3) drum(era(g.t).perc, { t: g.t, f: 140 - 12 * (p % 1) * 4, vel: 0.32, decay: 0.3, pan: (p * 4) % 2 ? 0.5 : -0.5 });
        if (p === 1 || p === 3) metal(era(g.t).fx, { t: g.t, f: 290, vel: 0.45, decay: 0.7, send: 0.4, bright: 0.7, thud: 0.3 });
        if (p === 0) braam(era(g.t).brass, { t: g.t, root: at(CH[chordAt(g.t + 0.01)][0], 26), vel: 0.95, dur: bar * 0.9 });
        if (p === 0) crash(era(g.t).perc, { t: g.t, vel: 0.9 });
        shaker(era(g.t).perc, { t: g.t, vel: (p * 4) % 2 ? 0.55 : 0.95, pan: (p * 4) % 2 ? 0.5 : -0.3 });
      }
    },

    climax(s) {
      // Long escapes open with a bar of heartbeat and pulse before the drive.
      const drive = s.end - s.start > 3.5 * bar ? snap(s.start + bar) : s.start;
      if (drive > s.start) {
        for (const g of grid(s.start, drive, 1)) heartbeat(era(g.t).perc, { t: g.t, vel: 0.9 });
        ostinato(s, { sub: 2, lo: 38, pattern: [0, 0, 12, 0, 0, 0, 12, 7], accents: [1, 0.5, 0.75, 0.5], vel: 0.45, ramp: 0, octave: false, to: drive });
      }
      pad(s, [
        { bass: true, lo: 28, vel: 0.75, attack: 0.08, bright: 0.85 },
        { bass: true, lo: 40, vel: 0.5, attack: 0.08, bright: 0.9 },
        { lo: 52, hi: 64, count: 2, vel: 0.36, attack: 0.1, bright: 0.95 },
      ]);
      ostinato(s, { sub: 4, lo: 38, pattern: [0, 0, 12, 0, 0, 12, 0, 7, 0, 0, 12, 0, 0, 12, 7, 12], accents: [1, 0.55, 0.75, 0.55], vel: 0.6, ramp: 0.25, from: drive });
      // The motif in full on high strings, doubled an octave below.
      motif(drive, 74, MOTIF, 'strings', { vel: 0.85, voices: 9, detune: 11, attack: 0.09, bright: 1.25, send: 0.55, until: s.end });
      motif(drive, 62, MOTIF, 'strings', { vel: 0.55, voices: 7, attack: 0.09, bright: 1.1, until: s.end, pan: -0.2 });
      motif(drive + 2 * bar, 74, ANSWER, 'strings', { vel: 0.9, voices: 9, detune: 11, attack: 0.09, bright: 1.3, send: 0.55, until: s.end });
      motif(drive + 2 * bar, 62, ANSWER, 'strings', { vel: 0.58, voices: 7, attack: 0.09, bright: 1.1, until: s.end, pan: -0.2 });
      for (const g of grid(drive, s.end, 4)) {
        if (silenced(g.t)) continue;
        const p = Math.round(g.pos * 4) / 4;
        const u = (g.t - drive) / (s.end - drive);
        const roll = s.end - g.t;
        if (roll <= beat * 2 + 1e-3 && silenced(s.end + 0.01)) {
          // Into the hard cut: a rolling tom crescendo instead of the groove.
          const x = 1 - roll / (beat * 2);
          drum(era(g.t).perc, { t: g.t, f: 95 + 60 * x, vel: 0.45 + 0.65 * x, decay: 0.4, pan: (p * 4) % 2 ? 0.4 : -0.4 });
          // Last beat: 32nd notes, so the build is still rising at the cut.
          if (roll <= beat + 1e-3) drum(era(g.t).perc, { t: g.t + beat / 8, f: 100 + 60 * x, vel: 0.5 + 0.7 * x, decay: 0.3, pan: (p * 4) % 2 ? -0.4 : 0.4 });
          if (p === 0 || p === 2) taikoEnsemble(era(g.t).perc, { t: g.t, f: 48, vel: 0.9, count: 2 });
          continue;
        }
        if (p === 0 || p === 2) taikoEnsemble(era(g.t).perc, { t: g.t, f: 48, vel: 0.95, count: 3 });
        else if (p % 0.5 === 0) drum(era(g.t).perc, { t: g.t, f: 62, vel: 0.58 + 0.2 * u, decay: 0.45, pan: p % 1 ? 0.35 : -0.35 });
        else drum(era(g.t).perc, { t: g.t, f: 150, vel: 0.28 + 0.3 * u, decay: 0.25, pan: (p * 4) % 2 ? 0.5 : -0.5 });
        if (Math.abs(g.t - drive) < 1e-3) braam(era(g.t).brass, { t: g.t, root: 26, vel: 0.85, dur: bar });
        if (p === 0) crash(era(g.t).perc, { t: g.t, vel: 0.75 });
        shaker(era(g.t).perc, { t: g.t, vel: ((p * 4) % 2 ? 0.55 : 0.9) * (0.8 + 0.3 * u), pan: (p * 4) % 2 ? 0.45 : -0.35 });
      }
    },

    comic(s) {
      // Dead stop (black), then a dry office: room tone, a ticking clock, tiptoe pizzicato; the smack lands on the cut.
      const a = liveStart(s), e = s.end;
      if (e - a < 0.4) return;
      sfxAt({ t: a, name: 'room_tone', dur: e - a });
      sfxAt({ t: a + 0.2, name: 'clock_tick', dur: e - a - 0.25 });
      const tip = [50, 45, 46, 45, 50, 52, 53, 45];
      grid(a + 0.3, e - 0.5, 1).forEach((g, i) => pizz(era(g.t).strings, { t: g.t, midi: tip[i % tip.length], vel: 0.6 + 0.1 * (i % 2 === 0) }));
      if (!(edl.sfx ?? []).some((x) => ['smack', 'spank'].includes(x.name) && Math.abs(x.t - e) < 0.6)) sfxAt({ t: e - 0.07, name: 'smack' });
    },

    aftermath(s) {
      // After the hard cut: the sea at dawn and a lone piano playing the motif's sigh.
      const a = liveStart(s), e = s.end;
      if (e - a < 0.4) return;
      sfxAt({ t: a, name: 'sea_waves', dur: e - a + 0.05 });
      [[0.35, 74, 0.4], [1.25, 69, 0.34], [2.15, 70, 0.38], [3.2, 69, 0.3]].forEach(([dt, m, v]) => {
        if (a + dt < e - 0.2) piano(era(a + dt).keys, { t: a + dt, midi: m, vel: v, dur: 3, send: 0.8 });
      });
      stringNote(era(a).strings, { t: a + 0.4, dur: e - a, midi: 81, vel: 0.05, voices: 5, attack: 2.5, release: 1, bright: 0.2, send: 0.9 });
    },

    ident() {},

    title(s) {
      // Only the part after the title slam (or the section start if no slam).
      const slam = hits.find((h) => h.kind === 'title_slam' && h.t >= s.start - 0.01)?.t ?? s.start;
      const end = edl.duration;
      [[2.0, 70, 0.42], [3.1, 67, 0.36], [4.2, 69, 0.4]].forEach(([dt, m, v]) => piano(era(slam + dt).keys, { t: slam + dt, midi: m, vel: v, dur: dt === 4.2 ? 3 : 1.6, send: 0.75 }));
      const fin = slam + 7.2;
      if (fin < end - 1) for (const [m, v] of [[38, 0.22], [50, 0.24], [57, 0.2], [62, 0.23]]) piano(era(fin).keys, { t: fin + (m === 62 ? 0.03 : 0), midi: m, vel: v, dur: end - fin, send: 0.8 });
      stringNote(era(slam + 2.4).strings, { t: slam + 2.4, dur: end - slam - 4.5, midi: 38, vel: 0.24, attack: 3.5, release: 2.5, bright: 0.4, send: 0.6 });
      for (const m of [74, 81]) stringNote(era(slam + 4).strings, { t: slam + 4, dur: end - slam - 6, midi: m, vel: 0.09, voices: 5, attack: 3.5, release: 2.5, bright: 0.25, send: 0.8 });
      wind(era(slam + 3).fx, { t: slam + 3, dur: end - slam - 3, vel: 0.45, send: 0.15 });
    },
  };

  for (const s of sections) {
    const { mood, via } = sectionMood(s);
    log.push(`  section ${s.name ?? '?'} ${s.start.toFixed(2)}-${s.end.toFixed(2)} -> ${mood} (by ${via})`);
    if (s.end <= T0 + 0.01 && mood !== 'title') continue; // the studio ident owns everything before introEnd
    ARR[mood](s);
  }

  // -------------------------------------------------------------------------
  // Hits from the EDL
  // -------------------------------------------------------------------------
  const sucked = new Set();
  void sucked;
  for (const h of hits) {
    const t = h.t, v = h.gain ?? 1;
    const root = at(CH[chordAt(t + 0.01)][0], 26);
    if (h.kind !== 'silence') {
      const w = silences.find((x) => t >= x.t - 0.002 && t < x.resume - 1e-3);
      if (w && h.kind !== 'riser_to' && h.kind !== 'whoosh') {
        if (Math.abs(t - w.t) < 0.002) {
          // A hit on a cut to silence cannot ring: it becomes a reversed hit that peaks on the cut.
          if (!sucked.has(w.t)) { sucked.add(w.t); suckInto(t, v); log.push(`  ${h.kind}@${t}: on a cut to silence, rendered as a reversed hit peaking on the cut`); }
        } else log.push(`  ${h.kind}@${t}: inside silence ${w.t}-${w.resume}, skipped`);
        continue;
      }
      if (h.kind === 'braam' && hits.some((x) => x.kind === 'title_slam' && Math.abs(x.t - t) < 0.05)) { log.push(`  braam@${t}: merged into the title slam`); continue; }
    }
    switch (h.kind) {
      case 'braam':
        reverseSwell(era(t - 1.4).fx, halls.hall, { t, len: 1.4, vel: 0.55 * v, src: cymbalSource(2.5) });
        braam(era(t).brass, { t, root, vel: 1.0 * v, dur: h.dur ?? 3.2 });
        taikoEnsemble(era(t).perc, { t, f: 46, vel: 0.8 * v, count: 2 });
        subDrop(era(t).fx, { t, f0: 85, f1: 30, dur: 2.2, vel: 0.6 * v });
        break;
      case 'impact':
        taikoEnsemble(era(t).perc, { t, f: 44, vel: 1.1 * v, count: 3 });
        subDrop(era(t).fx, { t, f0: 100, f1: 28, dur: 2.4, vel: 0.85 * v });
        metal(era(t).fx, { t, f: 105, vel: 0.9 * v, decay: 2.2, send: 0.55 });
        { const c = cymbalSource(2.2); reverseSwell(era(t - 0.8).fx, halls.hall, { t, len: 0.8, vel: 0.4 * v, src: c }); }
        crash(era(t).perc, { t, vel: 0.9 * v });
        break;
      case 'taiko_hit':
        taikoEnsemble(era(t).perc, { t, f: 48, vel: 1.1 * v, count: 3 });
        break;
      case 'whoosh':
        whoosh(era(t - (h.len ?? 1.3) * 0.7).fx, { t, len: h.len ?? 1.3, vel: 0.9 * v });
        break;
      case 'riser_to': {
        const len = h.len ?? 4;
        riser(era(t - len).fx, { t, len, vel: 0.9 * v, root: 38 });
        reverseSwell(era(t - 1.6).fx, halls.hall, { t, len: 1.6, vel: 0.5 * v, src: cymbalSource(2.5) });
        break;
      }
      case 'sub_drop':
        subDrop(era(t).fx, { t, vel: 0.9 * v });
        break;
      case 'silence':
        break;
      case 'title_slam': {
        braam(era(t).brass, { t, root: 26, vel: 1.25 * v, dur: h.dur ?? 6, send: 0.75 });
        subDrop(era(t).fx, { t, f0: 110, f1: 32, dur: 5, vel: 1.0 * v });
        crash(era(t).perc, { t, vel: 0.8 * v, len: 5 });
        metal(era(t).fx, { t, f: 92, vel: 1.3 * v, decay: 5.5, send: 0.7, thud: 1.5 });
        metal(era(t).fx, { t: t + 0.01, f: 233, vel: 0.5 * v, decay: 3.0, send: 0.7, thud: 0 });
        taikoEnsemble(era(t).perc, { t, f: 42, vel: 1.2 * v, count: 3, send: 0.6 });
        break;
      }
      case 'stinger':
        for (const m of [74, 77, 81]) stringNote(era(t).strings, { t, dur: 0.35, midi: m, vel: 0.5 * v, voices: 7, attack: 0.01, release: 1.2, short: true, bright: 1.3, send: 0.8 });
        metal(era(t).fx, { t, f: 410, vel: 0.5 * v, decay: 1.4, send: 0.6, thud: 0 });
        drum(era(t).perc, { t, f: 56, vel: 0.8 * v, decay: 1.0 });
        break;
      default:
        console.warn(`  ! unknown hit kind "${h.kind}", skipped`);
    }
  }

  function suckInto(t, v) {
    // Source: a low D braam-like chord plus a crash, reversed through the big hall.
    const n = Math.floor(2.6 * SR), src = cymbalSource(2.6);
    for (const m of [26, 38, 45, 50]) {
      let ph = 0; const f = mtof(m);
      for (let i = 0; i < n; i++) { ph += f / SR; if (ph >= 1) ph -= 1; src[i] += (2 * ph - 1) * 0.25 * Math.exp(-i / SR / 0.8); }
    }
    reverseSwell(era(t - 1.4).fx, halls.big, { t, len: 1.4, vel: 1.8 * v, src });
  }

  // Beat map for the editor.
  const beats = [];
  for (let k = 0; ; k++) { const t = T0 + k * beat; if (t >= edl.duration) break; beats.push(+t.toFixed(4)); }
  const chords = [];
  for (const s of sections) for (const seg of segments(s)) chords.push({ t: +seg.t0.toFixed(3), chord: seg.chord });
  return {
    log, silences,
    meta: {
      bpm, beat, bar, introEnd: T0, beats, bars: beats.filter((_, i) => i % 4 === 0), chords,
      motif: MOTIF.notes.map((o) => nn(62 + o)), answer: ANSWER.notes.map((o) => nn(62 + o)),
    },
  };
}
