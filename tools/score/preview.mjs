#!/usr/bin/env node
// Make review pictures and a stand-alone preview video of a rendered score.
//
//   node tools/score/preview.mjs --in <dir with mix.wav> --edl <edl.json> [--ffmpeg /usr/bin/ffmpeg]
//
// Writes into the same folder:
//   spectrogram.png   full-length spectrogram of mix.wav (log frequency, with legend)
//   waveform.png      full-length waveform with section and hit markers
//   score_preview.mp4 black video: overview spectrogram + waveform with a playhead,
//                     a live scrolling spectrum, the timecode and the current section

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const dir = opt('--in'), edlPath = opt('--edl'), FF = opt('--ffmpeg', '/usr/bin/ffmpeg');
if (!dir || !edlPath) { console.error('usage: node tools/score/preview.mjs --in <dir> --edl <edl.json>'); process.exit(1); }
const edl = JSON.parse(fs.readFileSync(edlPath, 'utf8'));
const mix = path.join(dir, 'mix.wav');
const D = edl.duration;
const font = ['/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf', '/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf'].find((f) => fs.existsSync(f));
const ff = (a) => execFileSync(FF, ['-hide_banner', '-loglevel', 'error', '-y', ...a], { stdio: 'inherit' });
const esc = (s) => s.replace(/[:\\']/g, (c) => '\\' + c);

// Markers shared by the pictures.
function markers(W, H, y0 = 0) {
  const f = [];
  for (const s of edl.sections ?? []) {
    const x = Math.round((s.start / D) * W);
    f.push(`drawbox=x=${x}:y=${y0}:w=1:h=${H}:color=white@0.35:t=fill`);
    f.push(`drawtext=fontfile=${font}:text='${esc(s.name ?? s.mood)}':x=${x + 4}:y=${y0 + 4}:fontsize=13:fontcolor=white@0.8`);
  }
  for (const h of edl.hits ?? []) {
    const x = Math.round((h.t / D) * W);
    const col = h.kind === 'silence' ? 'red' : h.kind === 'title_slam' ? 'yellow' : 'orange';
    f.push(`drawbox=x=${x}:y=${y0 + H - 14}:w=2:h=14:color=${col}@0.9:t=fill`);
  }
  return f;
}

// 1. Full spectrogram with legend.
ff(['-i', mix, '-lavfi', 'showspectrumpic=s=1600x700:legend=1:fscale=log:scale=log:color=intensity:start=20:stop=20000', path.join(dir, 'spectrogram.png')]);
// 2. Waveform with markers (seconds grid every 5 s).
{
  const W = 1800, H = 360;
  const grid = [];
  for (let t = 0; t < D; t += 5) {
    const x = Math.round((t / D) * W);
    grid.push(`drawbox=x=${x}:y=${H - 2}:w=1:h=2:color=gray:t=fill`, `drawtext=fontfile=${font}:text='${t}s':x=${x + 2}:y=${H - 16}:fontsize=11:fontcolor=gray`);
  }
  ff(['-i', mix, '-filter_complex', `showwavespic=s=${W}x${H}:split_channels=1:colors=0x9fb8c8|0x7f98a8:scale=sqrt,${[...markers(W, H), ...grid].join(',')}`, '-frames:v', '1', path.join(dir, 'waveform.png')]);
}
// 3. Preview video.
{
  const W = 1280;
  const tmpSpec = path.join(dir, '.ov_spec.png'), tmpWave = path.join(dir, '.ov_wave.png');
  ff(['-i', mix, '-lavfi', `showspectrumpic=s=${W}x260:legend=0:fscale=log:scale=log:color=intensity`, tmpSpec]);
  ff(['-i', mix, '-filter_complex', `showwavespic=s=${W}x120:colors=0x9fb8c8:scale=sqrt`, '-frames:v', '1', tmpWave]);
  const secText = (edl.sections ?? []).map((s) => `drawtext=fontfile=${font}:text='${esc((s.name ?? s.mood).toUpperCase())}':x=(w-text_w)/2:y=660:fontsize=28:fontcolor=white@0.85:enable='between(t,${s.start},${s.end})'`);
  const intro = `drawtext=fontfile=${font}:text='(STUDIO INTRO - separate stem)':x=(w-text_w)/2:y=660:fontsize=24:fontcolor=gray:enable='lt(t,${edl.introEnd ?? 0})'`;
  const fc = [
    `color=c=black:s=${W}x720:r=30:d=${D}[bg]`,
    `[1:v]scale=${W}:260[sp]`, `[2:v]scale=${W}:120[wv]`,
    `[0:a]showspectrum=s=${W}x200:slide=scroll:mode=combined:color=intensity:scale=log:fscale=log,fps=30,format=yuv420p[live]`,
    `[bg][sp]overlay=0:50[b1]`, `[b1][wv]overlay=0:315[b2]`, `[b2][live]overlay=0:445[b3]`,
    `color=c=white:s=2x385:r=30:d=${D}[ph]`,
    `[b3][ph]overlay=x='t/${D}*${W}':y=50[b4]`,
    `[b4]${[
      `drawtext=fontfile=${font}:text='GREYWATER  -  trailer score preview':x=20:y=14:fontsize=20:fontcolor=white`,
      `drawtext=fontfile=${font}:text='%{pts\\:hms}':x=w-tw-20:y=14:fontsize=20:fontcolor=white`,
      ...markers(W, 260, 50), intro, ...secText,
    ].join(',')}[v]`,
  ].join(';');
  ff(['-i', mix, '-loop', '1', '-i', tmpSpec, '-loop', '1', '-i', tmpWave, '-filter_complex', fc, '-map', '[v]', '-map', '0:a',
    '-c:v', 'libx264', '-preset', 'medium', '-crf', '22', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '256k', '-t', String(D), '-shortest',
    path.join(dir, 'score_preview.mp4')]);
  fs.rmSync(tmpSpec); fs.rmSync(tmpWave);
}
console.log('wrote spectrogram.png, waveform.png, score_preview.mp4 in', dir);
