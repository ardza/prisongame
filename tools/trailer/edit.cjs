// Edit: grade, letterbox, haze, subtitles and titles per segment from the timing table, then concat + mix + loudness.
// Usage: node tools/trailer/edit.cjs --work <dir> --out <dir> --intro-video <mp4> [--intro-audio <wav>] [--audio-only] [--only i,j]
//   --audio-only re-mixes and re-muxes onto the existing picture (no frame processing), e.g. for a new intro stinger.
const fs = require('fs');
const path = require('path');
const { execFileSync, spawnSync } = require('child_process');
const { layout, FPS, TOTAL } = require('./timeline.cjs');

const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const flag = (k) => args.includes(k);
const WORK = opt('--work'), OUT = opt('--out');
const INTRO_V = opt('--intro-video');
const INTRO_A = opt('--intro-audio', '');
const ONLY = opt('--only', '');
const MUSIC = opt('--music', ''); // external music+sfx mix (e.g. tools/score/render.mjs mix.wav) replaces the built-in score/sfx stems
const FF = '/usr/bin/ffmpeg';
const ff = (a) => execFileSync(FF, ['-hide_banner', '-loglevel', 'error', '-y', ...a], { stdio: ['ignore', 'inherit', 'inherit'], maxBuffer: 1 << 26 });
const ffOut = (a) => { const r = spawnSync(FF, ['-hide_banner', '-nostats', '-y', ...a], { encoding: 'utf8', maxBuffer: 1 << 26 }); return (r.stdout || '') + (r.stderr || ''); };
const segDir = path.join(WORK, 'segs'); fs.mkdirSync(segDir, { recursive: true }); fs.mkdirSync(OUT, { recursive: true });
const BAR = 138; // 2.39:1 inside 1080: picture 804 tall
const ENC = ['-c:v', 'libx264', '-preset', 'medium', '-crf', '14', '-pix_fmt', 'yuv420p', '-profile:v', 'high', '-r', String(FPS)];

// grade presets: teal shadows / amber highlights, deep blacks
const LOOKS = {
  // night: lifted mids so the action reads; the deep blacks live in the letterbox and the vignette
  night: "curves=master='0/0 0.05/0.045 0.22/0.27 0.5/0.6 0.8/0.87 1/0.98',colorbalance=rs=-0.06:gs=-0.01:bs=0.08:rm=-0.02:bm=0.02:rh=0.07:gh=0.03:bh=-0.05,eq=saturation=0.9:contrast=1.02",
  // alarm: the night lift, but the reds are left alone so the strobe and the alarm vignette read
  alarm: "curves=master='0/0 0.05/0.045 0.22/0.27 0.5/0.6 0.8/0.87 1/0.98',colorbalance=rs=-0.02:gs=-0.02:bs=0.06:rm=0.02:rh=0.08:gh=0.02:bh=-0.05,eq=saturation=0.95:contrast=1.04",
  day: "curves=master='0/0 0.08/0.03 0.5/0.48 1/0.97',colorbalance=rs=-0.05:bs=0.05:rh=0.07:gh=0.02:bh=-0.06,eq=saturation=0.8:contrast=1.08",
  gold: "curves=master='0/0 0.08/0.03 0.5/0.49 1/0.98',colorbalance=rs=-0.04:bs=0.06:rm=0.05:gm=0.01:bm=-0.04:rh=0.12:gh=0.04:bh=-0.1,eq=saturation=0.95:contrast=1.07",
  interior: "curves=master='0/0 0.09/0.035 0.5/0.48 1/0.97',colorbalance=rs=-0.05:bs=0.06:rh=0.08:gh=0.03:bh=-0.05,eq=saturation=0.85:contrast=1.06",
  riot: "curves=master='0/0 0.09/0.03 0.5/0.48 1/0.98',colorbalance=rs=-0.04:bs=0.05:rh=0.11:gh=0.03:bh=-0.08,eq=saturation=0.95:contrast=1.14",
  ui: "colorbalance=rs=-0.03:bs=0.03:rh=0.03:bh=-0.03,eq=saturation=0.95:contrast=1.03",
  dawn: "curves=master='0/0 0.1/0.04 0.5/0.49 1/0.98',colorbalance=rs=-0.07:bs=0.09:rm=-0.02:bm=0.04:rh=0.07:gh=0.03:bh=-0.03,eq=saturation=0.8:contrast=1.04",
};

function fogTexture() {
  const f = path.join(WORK, 'fog.png');
  if (fs.existsSync(f)) return f;
  // tileable (horizontally) soft haze: blurred value noise at three scales, bluish white, alpha = density
  execFileSync('python3', ['-I', '-c', `
import numpy as np, zlib, struct, sys
W, H = 3840, 804
rng = np.random.default_rng(7)
def octave(cw, ch):
    g = rng.random((ch + 1, cw + 1)); g[:, -1] = g[:, 0]
    ys = np.linspace(0, ch, H); xs = np.linspace(0, cw, W)
    y0 = np.floor(ys).astype(int).clip(0, ch - 1); x0 = np.floor(xs).astype(int).clip(0, cw - 1)
    fy = (ys - y0)[:, None]; fx = (xs - x0)[None, :]
    fy = fy * fy * (3 - 2 * fy); fx = fx * fx * (3 - 2 * fx)
    a = g[y0][:, x0]; b = g[y0][:, x0 + 1]; c = g[y0 + 1][:, x0]; d = g[y0 + 1][:, x0 + 1]
    return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy
n = octave(6, 2) * 0.55 + octave(14, 4) * 0.3 + octave(36, 9) * 0.15
n = np.clip((n - 0.35) / 0.5, 0, 1) ** 1.6
img = np.zeros((H, W, 4), np.uint8)
img[..., 0] = 200; img[..., 1] = 214; img[..., 2] = 228; img[..., 3] = (n * 255).astype(np.uint8)
raw = b''.join(b'\\x00' + img[y].tobytes() for y in range(H))
def chunk(t, d): return struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d) & 0xffffffff)
open(sys.argv[1], 'wb').write(b'\\x89PNG\\r\\n\\x1a\\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', W, H, 8, 6, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(raw, 6)) + chunk(b'IEND', b''))
`, f]);
  return f;
}

function shotSeg(s, file) {
  const frames = path.join(WORK, 'frames', s.id);
  const n = Math.round(s.dur * FPS), start = Math.round((s.in || 0) * FPS);
  const have = fs.readdirSync(frames).length;
  if (start + n > have) console.warn(`  ! ${s.id}: needs ${start + n} frames, has ${have} (last frame held)`);
  const inputs = ['-framerate', String(FPS), '-start_number', String(start), '-i', path.join(frames, '%05d.jpg')];
  let k = 1; const fc = [];
  // picture: weave, bloom, grade, haze, grain, vignette
  let v = '[0:v]';
  fc.push(`${v}fps=${FPS},tpad=stop_mode=clone:stop_duration=2,trim=duration=${s.dur},setpts=PTS-STARTPTS,format=gbrp,` +
    `crop=w=1896:h=794:x='12+3*sin(2*PI*t*0.53)+1.1*sin(2*PI*t*1.7)':y='5+2*sin(2*PI*t*0.37+1)',scale=1920:804,split[pa][pb]`);
  fc.push(`[pb]curves=all='0/0 0.70/0 1/1',gblur=sigma=26[bl]`);
  fc.push(`[pa][bl]blend=all_mode=screen:all_opacity=${s.look === 'ui' ? 0.18 : 0.42},${LOOKS[s.look] || LOOKS.day}[g0]`);
  v = '[g0]';
  if (s.fog) {
    inputs.push('-loop', '1', '-t', String(s.dur), '-framerate', String(FPS), '-i', fogTexture());
    const fi = k++;
    fc.push(`[${fi}:v]split[fa][fb]`);
    fc.push(`[fa]crop=1920:804:x='mod(t*34+${s.i * 97},1920)':y=0,colorchannelmixer=aa=${s.fog}[f1]`);
    fc.push(`[fb]hflip,crop=1920:804:x='mod(1920-t*18+${s.i * 53},1920)':y=0,colorchannelmixer=aa=${(s.fog * 0.7).toFixed(3)}[f2]`);
    fc.push(`${v}format=yuv420p[gy];[gy][f1]overlay=format=auto[gf1];[gf1][f2]overlay=format=auto[gf]`);
    v = '[gf]';
  }
  const grain = s.look === 'ui' ? 5 : 9;
  fc.push(`${v}format=yuv420p,noise=c0s=${grain}:c0f=t+u:c1s=2:c1f=t:c2s=2:c2f=t,vignette=angle=PI/4.6,pad=1920:1080:0:${BAR}:black[pic]`);
  v = '[pic]';
  // picture fades first, so subtitles in the letterbox bar stay clean through a dip (and can carry over it)
  const fades = [];
  if (s.flashIn) fades.push('fade=in:st=0:d=0.16:color=white');
  else if (s.fadeIn) fades.push(`fade=in:st=0:d=${s.fadeIn}`);
  if (s.fadeOut) fades.push(`fade=out:st=${(s.dur - s.fadeOut).toFixed(3)}:d=${s.fadeOut}`);
  if (fades.length) { fc.push(`${v}${fades.join(',')}[fd]`); v = '[fd]'; }
  v = addOverlays(s, inputs, fc, v, k);
  fc.push(`${v}format=yuv420p[out]`);
  ff([...inputs, '-filter_complex', fc.join(';'), '-map', '[out]', '-t', String(s.dur), ...ENC, file]);
}

// Subtitles (lower letterbox bar) and big titles that touch this segment. A subtitle may run past its own
// segment's end (a deliberate carry-over across a cut or into a black): it is continued, unfaded, in the next one.
function overlaysFor(s) {
  const L = layout(), out = [];
  for (const o of L) {
    (o.subs || []).forEach(([at, d], j) => out.push({ g: o.start + at, d, png: path.join(WORK, 'cards', `sub_${o.i}_${j}.png`), fin: 0.25, fout: 0.35 }));
    (o.title || []).forEach(([at, d], j) => out.push({ g: o.start + at, d, png: path.join(WORK, 'cards', `big_${o.i}_${j}.png`), fin: 0.7, fout: 0.7 }));
  }
  return out.map((o) => ({ ...o, at: +(o.g - s.start).toFixed(4) })).filter((o) => o.at < s.dur - 1e-6 && o.at + o.d > 1e-6);
}
function addOverlays(s, inputs, fc, v, k) {
  for (const o of overlaysFor(s)) {
    inputs.push('-loop', '1', '-t', String(s.dur), '-framerate', String(FPS), '-i', o.png);
    const ii = k++, f = [];
    if (o.at >= 0) f.push(`fade=in:st=${o.at}:d=${o.fin}:alpha=1`);
    const fo = o.at + o.d - o.fout; // fade-out start, in this segment's time
    if (fo >= 0 && fo < s.dur) f.push(`fade=out:st=${fo.toFixed(3)}:d=${o.fout}:alpha=1`);
    else if (fo < 0) f.push(`geq=r='r(X,Y)':g='g(X,Y)':b='b(X,Y)':a='alpha(X,Y)*clip((${(o.at + o.d).toFixed(3)}-T)/${o.fout},0,1)'`); // fade-out began in the previous segment
    fc.push(`[${ii}:v]format=rgba${f.length ? ',' + f.join(',') : ''}[o${ii}]`);
    fc.push(`${v}[o${ii}]overlay=0:0:format=auto[v${ii}]`); v = `[v${ii}]`;
  }
  return v;
}
function blackSeg(s, file) {
  const inputs = ['-f', 'lavfi', '-i', `color=c=black:s=1920x1080:r=${FPS}:d=${s.dur}`], fc = [];
  if (!overlaysFor(s).length) return ff([...inputs, ...ENC, file]);
  const v = addOverlays(s, inputs, fc, '[0:v]', 1);
  fc.push(`${v}format=yuv420p[out]`);
  ff([...inputs, '-filter_complex', fc.join(';'), '-map', '[out]', '-t', String(s.dur), ...ENC, file]);
}

function buildPicture() {
  const segs = layout();
  const list = [];
  for (const s of segs) {
    const file = path.join(segDir, `seg_${String(s.i).padStart(2, '0')}.mp4`);
    list.push(file);
    if (ONLY && !ONLY.split(',').includes(String(s.i)) && fs.existsSync(file)) continue;
    process.stdout.write(`seg ${s.i} ${s.kind} ${s.id || ''} @${s.start.toFixed(2)} (${s.dur}s)\n`);
    if (s.kind === 'intro') ff(['-i', INTRO_V, '-vf', `fps=${FPS},trim=duration=${s.dur},setpts=PTS-STARTPTS,scale=1920:1080,format=yuv420p`, '-an', '-t', String(s.dur), ...ENC, file]);
    else if (s.kind === 'black') blackSeg(s, file);
    else if (s.kind === 'card') ff(['-framerate', String(FPS), '-i', path.join(WORK, 'frames', 'card_' + s.id, '%05d.jpg'), '-vf', `format=gbrp,noise=alls=4:allf=t,format=yuv420p`, '-t', String(s.dur), ...ENC, file]);
    else shotSeg(s, file);
  }
  fs.writeFileSync(path.join(segDir, 'list.txt'), list.map((f) => `file '${f}'`).join('\n'));
  ff(['-f', 'concat', '-safe', '0', '-i', path.join(segDir, 'list.txt'), '-c', 'copy', path.join(WORK, 'picture.mp4')]);
}

function mixAudio() {
  const stems = path.join(WORK, 'stems');
  const intro = INTRO_A && fs.existsSync(INTRO_A) ? INTRO_A : null;
  // the intro slot is a stem of its own: the chosen stinger, or silence
  const slot = path.join(stems, 'intro_slot.wav');
  if (intro) ff(['-i', intro, '-af', 'aresample=48000,aformat=channel_layouts=stereo,atrim=0:7.9,apad=whole_dur=7.9', '-c:a', 'pcm_s16le', slot]);
  else ff(['-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo', '-t', '7.9', '-c:a', 'pcm_s16le', slot]);
  const total = TOTAL.toFixed(3);
  const pre = path.join(WORK, 'mix_pre.wav');
  if (MUSIC) {
    if (!fs.existsSync(MUSIC)) throw new Error('--music file not found: ' + MUSIC);
    ff(['-i', slot, '-i', MUSIC, '-filter_complex', `[0]apad[i];[1]aresample=48000,aformat=channel_layouts=stereo[m];[i][m]amix=inputs=2:normalize=0:duration=longest,atrim=0:${total},apad=whole_dur=${total}`, '-ar', '48000', '-c:a', 'pcm_f32le', pre]);
  } else {
    const graph = `[0]volume=1.0,apad[i];[1]volume=0.8[m];[2]volume=0.75[x];[i][m][x]amix=inputs=3:normalize=0:duration=longest,atrim=0:${total}`;
    ff(['-i', slot, '-i', path.join(stems, 'score.wav'), '-i', path.join(stems, 'sfx.wav'), '-filter_complex', graph, '-ar', '48000', '-c:a', 'pcm_f32le', pre]);
  }
  // two-pass loudnorm to -14 LUFS / -1 dBTP
  const m = ffOut(['-i', pre, '-af', 'loudnorm=I=-13.6:TP=-1.5:LRA=14:print_format=json', '-f', 'null', '-']);
  const j = JSON.parse(m.slice(m.lastIndexOf('{'), m.lastIndexOf('}') + 1));
  const ln = `loudnorm=I=-13.6:TP=-1.5:LRA=14:measured_I=${j.input_i}:measured_TP=${j.input_tp}:measured_LRA=${j.input_lra}:measured_thresh=${j.input_thresh}:offset=${j.target_offset}:linear=true`;
  const mix = path.join(WORK, 'mix.wav');
  ff(['-i', pre, '-af', `${ln},aresample=48000,alimiter=limit=0.78:level=false`, '-ar', '48000', '-c:a', 'pcm_s24le', mix]);
  // copy stems next to the deliverable
  const sd = path.join(OUT, 'stems'); fs.mkdirSync(sd, { recursive: true });
  for (const f of ['score.wav', 'sfx.wav', 'intro_slot.wav']) fs.copyFileSync(path.join(stems, f), path.join(sd, f === 'score.wav' || f === 'sfx.wav' ? 'fallback_' + f : f));
  if (MUSIC) fs.copyFileSync(MUSIC, path.join(sd, 'external_music.wav'));
  fs.copyFileSync(mix, path.join(sd, 'mix_final.wav'));
  return mix;
}

function mux(mix) {
  const pic = path.join(WORK, 'picture.mp4'), out = path.join(OUT, 'greywater_trailer.mp4');
  ff(['-i', pic, '-i', mix, '-map', '0:v', '-map', '1:a', '-c:v', 'libx264', '-preset', 'slow', '-crf', '20', '-maxrate', '14M', '-bufsize', '28M', '-profile:v', 'high', '-pix_fmt', 'yuv420p', '-r', String(FPS),
    '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-movflags', '+faststart', '-shortest', out]);
  const r = ffOut(['-i', out, '-af', 'ebur128=peak=true', '-f', 'null', '-']);
  const sum = r.slice(r.lastIndexOf('Summary:'));
  const I = /I:\s+(-?[\d.]+) LUFS/.exec(sum), TP = /Peak:\s+(-?[\d.]+) dBFS/.exec(sum), LRA = /LRA:\s+([\d.]+) LU/.exec(sum);
  console.log(`loudness: I=${I && I[1]} LUFS, true peak=${TP && TP[1]} dBTP, LRA=${LRA && LRA[1]} LU`);
  fs.writeFileSync(path.join(OUT, 'loudness.txt'), sum);
}

const SEG = opt('--seg', '');
if (SEG) { for (const s of layout().filter((x) => SEG.split(',').includes(String(x.i)))) shotSeg(s, path.join(segDir, `test_${s.i}.mp4`)); process.exit(0); }
if (!flag('--audio-only')) buildPicture();
mux(mixAudio());
console.log('done', path.join(OUT, 'greywater_trailer.mp4'));
