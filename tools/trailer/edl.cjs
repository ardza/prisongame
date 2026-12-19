// Export the edit as an EDL (JSON) for the external score renderer (tools/score/render.mjs --edl ...).
// Built from the same timing table as the picture, so hits land on the cuts.
// Usage: node tools/trailer/edl.cjs [--out file.json ...]   (default: tools/trailer/edl.json)
const fs = require('fs');
const path = require('path');
const { layout, TOTAL } = require('./timeline.cjs');

const SECTIONS = [
  // name, first segment id/kind index range is derived from start/end times below
  { name: 'ident', from: 0, mood: 'studio ident (intro stem)' },
  { name: 'cold_open', from: 1, mood: 'night, sea, dread; sparse piano over a low drone' },
  { name: 'the_rock', from: 4, mood: 'grounded, melancholy, golden-hour weight; strings build slowly' },
  { name: 'turn', from: 8, mood: 'beat of black, then tension: pulse and taiko enter' },
  { name: 'escalation', from: 9, mood: 'driving ostinato, gangs, betting, bribes; builds steadily' },
  { name: 'riot', from: 17, mood: 'full force, braams on every cut' },
  { name: 'comic_beat', from: 20, mood: 'dead stop, then a dry ticking office; cut on the smack' },
  { name: 'escape', from: 22, mood: 'heartbeat into a faster drive, alarm, rising to the crescendo' },
  { name: 'aftermath', from: 28, mood: 'hard cut to silence, then the sea at dawn: lone piano' },
  { name: 'title', from: 30, mood: 'silence, title slam, low tail under the end cards' },
];

const HIT = { braam: 'braam', hit: 'impact', taiko: 'taiko_hit', boom: 'sub_drop', swell: 'whoosh', smack: 'stinger', cut: 'silence' };
const SFX = { foghorn: 'foghorn', clang: 'cell_door', steps: 'footsteps_patrol', stomp: 'footsteps_patrol', alarm: 'alarm_siren', fire: 'fire_crackle',
  punch: 'punches', dribble: 'basketball_dribble', heartbeat: 'heartbeat', scrape: 'chain_fence', smack: 'punches' };

function build() {
  const L = layout();
  const cuts = L.slice(1).map((s) => +s.start.toFixed(3));
  const hits = [], sfx = [], dialogue = [];
  for (const s of L) {
    for (const [at, name, ...a] of s.cues || []) {
      const t = +(s.start + at).toFixed(3);
      if (name === 'riser') hits.push({ t: +(t + a[0]).toFixed(3), kind: 'riser_to' });
      else if (name === 'slam') { hits.push({ t, kind: s.kind === 'card' ? 'title_slam' : 'braam' }); if (s.kind !== 'card') hits.push({ t, kind: 'impact' }); }
      else if (name === 'cut' && (s.cues || []).some((c) => c[1] === 'slam' && c[0] === at)) hits.push({ t: +(t + 1.5).toFixed(3), kind: 'silence' }); // the slam rings out first
      else if (HIT[name]) hits.push({ t, kind: HIT[name] });
      if (SFX[name]) sfx.push({ t, name: SFX[name] });
      if (name === 'crowd' && a[0] !== 'out' && a[0] !== 'kill') sfx.push({ t, name: a[0] === 'riot' ? 'riot_crowd' : s.id === 'yard' ? 'yard_crowd' : 'crowd_murmur' });
      if ((name === 'sea' || name === 'wind') && a[0] === 'in') sfx.push({ t, name: 'gulls_wind' });
    }
    for (const [at, d, text, who] of s.subs || []) dialogue.push({ t: +(s.start + at).toFixed(3), dur: d, end: +(s.start + at + d).toFixed(3), who, text });
    // scene-specific diegetic beds the table doesn't spell out as cues
    if (s.id === 'dock') sfx.push({ t: s.start, name: 'ferry_engine' }, { t: +(s.start + 5.0).toFixed(3), name: 'keys' });
    if (s.id === 'wall') sfx.push({ t: s.start, name: 'searchlight_hum' });
    if (s.id === 'chase') sfx.push({ t: +(s.start + 0.3).toFixed(3), name: 'radio_chatter' });
    if (s.id === 'drain') sfx.push({ t: s.start, name: 'keys' });
    if (s.id === 'sea') sfx.push({ t: +(s.start + 0.2).toFixed(3), name: 'splash' });
    if (s.id === 'title') hits.push({ t: +(s.start - 1.2).toFixed(3), kind: 'silence' });
  }
  const sections = SECTIONS.map((x, k) => ({ name: x.name, start: +L[x.from].start.toFixed(3), end: +(k + 1 < SECTIONS.length ? L[SECTIONS[k + 1].from].start : TOTAL).toFixed(3), mood: x.mood }));
  const by = (a, b) => a.t - b.t;
  return { duration: +TOTAL.toFixed(3), fps: 30, introEnd: 7.9, sections, cuts, hits: hits.sort(by), sfx: sfx.sort(by), dialogue: dialogue.sort(by),
    shots: L.map((s) => ({ start: +s.start.toFixed(3), end: +(s.start + s.dur).toFixed(3), kind: s.kind, id: s.id || null })) };
}

if (require.main === module) {
  const args = process.argv.slice(2);
  const outs = args.flatMap((a, i) => (a === '--out' ? [args[i + 1]] : []));
  if (!outs.length) outs.push(path.join(__dirname, 'edl.json'));
  const edl = build();
  for (const f of outs) { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(edl, null, 1)); }
  console.log(`edl: ${edl.cuts.length} cuts, ${edl.hits.length} hits, ${edl.sfx.length} sfx, ${edl.dialogue.length} dialogue spans -> ${outs.join(', ')}`);
}
module.exports = { build };
