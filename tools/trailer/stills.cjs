// Pull representative stills, a 2s contact sheet and the 1280x720 thumbnail from the finished trailer.
// Usage: node tools/trailer/stills.cjs --out <dir>
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { layout, TOTAL } = require('./timeline.cjs');
const args = process.argv.slice(2);
const OUT = args[args.indexOf('--out') + 1];
const MP4 = path.join(OUT, 'greywater_trailer.mp4');
const ff = (a) => execFileSync('/usr/bin/ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...a], { stdio: 'inherit' });
const L = layout(), at = (id, f = 0.5) => { const s = L.find((x) => x.id === id); return s.start + s.dur * f; };
const dir = path.join(OUT, 'stills'); fs.mkdirSync(dir, { recursive: true });
const picks = [['01_dock', at('dock', 0.75)], ['02_yard', at('yard', 0.55)], ['03_standoff', at('standoff', 0.8)], ['04_riot', at('riot_team', 0.6)], ['05_warden', at('spank', 0.55)], ['06_wall', at('wall', 0.6)]];
for (const [n, t] of picks) ff(['-ss', t.toFixed(3), '-i', MP4, '-frames:v', '1', path.join(dir, n + '.png')]);
// thumbnail: the riot under the logo
const logo = path.join(OUT, 'work', 'cards', 'thumb_logo.png');
ff(['-ss', at('riot_fire', 0.5).toFixed(3), '-i', MP4, '-i', logo, '-filter_complex',
  '[0:v]crop=1920:804:0:138,scale=-2:720,crop=1280:720,eq=brightness=-0.06:contrast=1.08,vignette=angle=PI/3.5[b];[1:v]scale=1280:720[l];[b][l]overlay=0:0', '-frames:v', '1', path.join(OUT, 'thumbnail.png')]);
ff(['-i', MP4, '-vf', `fps=1/2,scale=480:-1,tile=6x${Math.ceil(TOTAL / 2 / 6)}`, '-frames:v', '1', path.join(OUT, 'contact_sheet.jpg')]);
console.log('stills ok');
