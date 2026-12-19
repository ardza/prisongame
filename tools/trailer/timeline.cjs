// The single timing table for the trailer: the edit (edit.cjs) and the score (score.html) are both built from it,
// so every hit lands on its cut. Times inside a segment are relative to the segment start.
//
// seg kinds: intro (the Ardza Studios ident video) · shot (captured frames: id + in offset) · black · card (rendered titles)
// fadeIn / fadeOut: seconds of dip from / to black. look: grade preset (night | day | gold | interior | ui).
// subs: [at, dur, text, who]  (who = speaker name in small caps; Sol narrates). A sub may run past its segment's
//       end as a deliberate carry-over (into a black or across a fade); the edit continues it unfaded.
// title: [at, dur, text]       (big, minimal film title over the picture)
// cues: [at, name, ...args]    (score + sound design events, see score.html)

const FPS = 30;
const SWISH = 2.3; // hoops: the ball drops through the net (segment time)

const SEGMENTS = [
  // ───────── Ident ─────────
  { kind: 'intro', dur: 7.9, cues: [[5.6, 'drone', 1]] },
  { kind: 'black', dur: 1.0, cues: [[0.25, 'foghorn'], [0.0, 'sea', 'in']] },

  // ───────── Act I: the night ferry ─────────
  { kind: 'shot', id: 'ferry_bg', in: 0.2, dur: 4.4, look: 'night', fog: 0.1, fadeIn: 0.9,
    subs: [[0.8, 3.0, 'They bring you in at night, son.', 'Sol']],
    cues: [[0.0, 'rain', 'in'], [1.0, 'piano', 'A2'], [3.4, 'piano', 'E3']] },
  { kind: 'shot', id: 'dock', in: 0.0, dur: 7.4, look: 'night', fog: 0.1, fadeIn: 0.4,
    subs: [[0.4, 3.0, 'So the mainland never sees who goes in.', 'Sol'], [3.9, 3.3, 'Greywater doesn\u2019t keep men. It keeps time.', 'Warden Calloway']],
    cues: [[0.0, 'strings', 'Am', 7.4], [1.5, 'piano', 'C3'], [3.9, 'piano', 'G2'], [6.9, 'swell']] },

  // ───────── Act II: the rock ─────────
  { kind: 'shot', id: 'count', in: 0.0, dur: 3.4, look: 'interior', fadeIn: 0,
    subs: [[0.25, 2.4, 'Count! On your fucking feet!', 'Captain Rourke']],
    cues: [[0.0, 'clang'], [0.0, 'boom', 0.8], [0.0, 'room', 'in'], [0.0, 'rain', 'out'], [0.0, 'sea', 'out']] },
  { kind: 'shot', id: 'yard', in: 0.6, dur: 5.0, look: 'gold', fog: 0.08, fadeIn: 0.3,
    title: [[0.9, 3.4, 'SEVENTY MEN. ONE ROCK.']],
    cues: [[0.0, 'crowd', 'in'], [0.0, 'room', 'out'], [0.0, 'strings', 'F', 5.0], [0.0, 'pulse', 0.25], [1.0, 'piano', 'A3'], [3.0, 'piano', 'C4']] },
  { kind: 'shot', id: 'viktor', in: 0.2, dur: 4.4, look: 'gold', fadeIn: 0.4,
    subs: [[0.05, 2.0, 'Everybody belongs to somebody.', 'Sol'], [2.1, 2.27, 'A friend is worth more than a key.', 'Viktor Sorel']],
    cues: [[0.0, 'strings', 'Dm', 4.4], [2.3, 'piano', 'D3']] },
  { kind: 'shot', id: 'lightsout', in: 0.4, dur: 3.8, look: 'night', fog: 0.08, fadeIn: 0.5, fadeOut: 0.5,
    subs: [[0.45, 2.85, 'After lights-out, the guards own the dark.', 'Sol']],
    cues: [[0.0, 'crowd', 'out'], [0.0, 'room', 'in'], [0.0, 'clang', 0.5], [0.3, 'steps', 3.2], [0.0, 'strings', 'Am', 3.8], [0.0, 'tick', 3.8]] },
  { kind: 'black', dur: 0.6, cues: [[0.0, 'room', 'out'], [0.15, 'braam', 0.6]] },

  // ───────── Act III: the yard turns (cut on the hits) ─────────
  { kind: 'shot', id: 'standoff', in: 0.6, dur: 3.8, look: 'day', fadeIn: 0.3,
    subs: [[0.5, 2.9, 'Pick a crew\u2026 or a crew picks you.', 'Sol']],
    cues: [[0.0, 'crowd', 'in'], [0.0, 'taiko', 1], [0.0, 'drive', 27.85], [0.0, 'strings', 'Am', 3.8]] },
  { kind: 'shot', id: 'jumpin_talk', in: 0.1, dur: 4.4, look: 'day',
    subs: [[0.6, 3.0, 'Getting in costs you a beating.', 'Sol']],
    cues: [[0.0, 'taiko', 0.7], [0.0, 'strings', 'F', 4.4]] },
  { kind: 'shot', id: 'jumpin_fight', in: 0.3, dur: 2.0, look: 'day',
    cues: [[0.0, 'hit', 1], [0.0, 'punch'], [0.55, 'punch'], [1.2, 'punch'], [0.0, 'strings', 'C', 2.0]] },
  { kind: 'shot', id: 'hoops', in: 0.3, dur: 3.2, look: 'day',
    subs: [[0.6, 2.5, 'Everything in here has a price.', 'Sol']],
    cues: [[0.0, 'taiko', 0.8], [0.0, 'strings', 'G', 3.2], [0.3, 'dribble'], [0.65, 'dribble'], [1.0, 'dribble'], [1.3, 'dribble'], [SWISH, 'taiko', 0.55]] },
  { kind: 'shot', id: 'betui', in: 0.2, dur: 2.0, look: 'ui',
    cues: [[0.0, 'taiko', 0.6], [0.0, 'strings', 'Am', 2.0], [0.4, 'click']] },
  { kind: 'shot', id: 'bribe', in: 0.3, dur: 3.0, look: 'ui',
    subs: [[0.6, 2.0, 'Even the guards.', 'Sol']],
    cues: [[0.0, 'taiko', 0.8], [0.0, 'strings', 'F', 3.0]] },
  { kind: 'shot', id: 'craft', in: 0.2, dur: 1.8, look: 'ui',
    subs: [[0.05, 1.95, 'So you scrounge. You plan.', 'Sol']],
    cues: [[0.0, 'taiko', 0.6], [0.0, 'strings', 'G', 1.8], [0.2, 'riser', 1.9]] },
  { kind: 'black', dur: 0.3, cues: [] },
  { kind: 'shot', id: 'riot_start', in: 0.2, dur: 2.6, look: 'riot', flashIn: true,
    cues: [[0.0, 'braam', 1.0], [0.0, 'hit', 1], [0.0, 'alarm', 2.6], [0.0, 'crowd', 'riot'], [0.0, 'strings', 'Am', 2.6]] },
  { kind: 'shot', id: 'riot_team', in: 0.1, dur: 2.6, look: 'riot', flashIn: true,
    cues: [[0.0, 'braam', 1.0], [0.0, 'hit', 1], [0.0, 'strings', 'F', 2.6], [0.1, 'stomp'], [0.6, 'stomp'], [1.1, 'stomp'], [1.6, 'stomp'], [2.1, 'stomp']] },
  { kind: 'shot', id: 'riot_fire', in: 0.2, dur: 2.2, look: 'riot', flashIn: true,
    cues: [[0.0, 'braam', 1.0], [0.0, 'hit', 1], [0.0, 'fire', 2.2], [0.0, 'strings', 'E', 2.2]] },
  { kind: 'black', dur: 0.5, cues: [[0.0, 'cut'], [0.0, 'crowd', 'kill']],
    subs: [[0.05, 2.0, 'Get caught? You meet the Warden.', 'Sol']] },

  // ───────── the Warden's lesson (comic beat, cut on the smack) ─────────
  { kind: 'shot', id: 'spank', in: 0.05, dur: 4.2, look: 'interior', fadeIn: 0.2,
    subs: [[1.6, 3.35, 'My father did this to me once. I turned out marvellous.', 'Warden Calloway']],
    cues: [[0.0, 'clock', 4.2], [0.6, 'piano', 'E4', 0.25]] },
  { kind: 'black', dur: 0.8, cues: [[0.0, 'smack'], [0.45, 'heartbeat', 0.4]] },

  // ───────── Act IV: out ─────────
  { kind: 'shot', id: 'wall', in: 0.0, dur: 4.2, look: 'night', fog: 0.06, fadeIn: 0.5,
    title: [[0.6, 3.0, 'FIND A WAY OUT.']],
    cues: [[0.0, 'heartbeat', 4.2], [0.0, 'wind', 'in'], [0.0, 'strings', 'Am', 4.2], [0.0, 'drive2', 15.2]] },
  { kind: 'shot', id: 'disguise', in: 0.0, dur: 3.4, look: 'night', fog: 0.04,
    subs: [[0.4, 2.6, 'Some walk out in a guard\u2019s uniform.', 'Sol']],
    cues: [[0.0, 'taiko', 0.7], [0.0, 'strings', 'F', 3.4]] },
  { kind: 'shot', id: 'drain', in: 0.2, dur: 2.0, look: 'night', fog: 0.0,
    subs: [[0.0, 2.0, 'Some crawl through the drains.', 'Sol']],
    cues: [[0.0, 'taiko', 0.8], [0.0, 'strings', 'G', 2.0], [0.0, 'scrape']] },
  { kind: 'shot', id: 'chase', in: 0.2, dur: 2.4, look: 'alarm', fog: 0,
    cues: [[0.0, 'hit', 1], [0.0, 'alarm', 5.6], [0.0, 'strings', 'Am', 2.4], [0.0, 'riser', 5.6]] },
  { kind: 'shot', id: 'escape_wall', in: 0.2, dur: 3.2, look: 'alarm', fog: 0, flashIn: true,
    subs: [[1.5, 1.6, 'Some just run.', 'Sol']],
    cues: [[0.0, 'braam', 1.0], [0.0, 'strings', 'Am', 3.2], [0.4, 'scrape']] },
  { kind: 'black', dur: 1.0, cues: [[0.0, 'cut'], [0.0, 'slam', 1.0], [0.0, 'wind', 'kill']] },

  // ───────── the sea (freedom beat) ─────────
  { kind: 'shot', id: 'sea', in: 0.2, dur: 4.2, look: 'dawn', fog: 0.14, fadeIn: 0.8, fadeOut: 0.8,
    subs: [[0.4, 3.0, 'Then the sea. Cold enough to stop your heart.', 'Sol'], [3.55, 1.5, 'Nobody\u2019s made it yet.', 'Sol']],
    cues: [[0.0, 'sea', 'in'], [0.5, 'piano', 'A3'], [1.9, 'piano', 'E4'], [3.0, 'piano', 'C4'], [3.6, 'sea', 'out']] },
  { kind: 'black', dur: 1.2, cues: [] },

  // ───────── title & end cards ─────────
  { kind: 'card', id: 'title', dur: 5.0, cues: [[0.0, 'slam', 1.4], [0.0, 'braam', 1.4], [0.0, 'tail', 4.8]] },
  { kind: 'card', id: 'platform', dur: 2.6, cues: [] },
  { kind: 'card', id: 'studio', dur: 4.2, cues: [] },
];

function layout() {
  let t = 0;
  return SEGMENTS.map((s, i) => { const o = { ...s, i, start: +t.toFixed(4) }; t += s.dur; return o; });
}
const TOTAL = SEGMENTS.reduce((a, s) => a + s.dur, 0);

module.exports = { FPS, SEGMENTS, layout, TOTAL };
