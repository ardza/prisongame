#!/usr/bin/env node
// Greywater launch trailer: one-command build.
//
//   node tools/trailer/build.mjs [--intro-audio stinger.wav] [--music mix.wav]   re-mix audio + re-mux only (no recapture)
//       --music: an external music+sfx mix locked to edl.json (e.g. from tools/score/render.mjs); without it the
//       built-in fallback score (score.html) is used. --intro-audio defaults to the chosen Ardza stinger (option D).
//   node tools/trailer/build.mjs --full [--intro-audio x.wav]              capture footage, render cards + score, edit, mix
//   node tools/trailer/build.mjs --edit                                     re-render cards + score + edit from existing frames
// Every run also writes the edit timing as tools/trailer/edl.json (+ a copy next to the deliverables).
//
// Options: --work <dir> (frames, stems, segments) --out <dir> (deliverables) --intro-video <mp4> --url <dev server>
// Needs the Vite dev server running at --url (default http://localhost:5187/: npx vite --port 5187 --strictPort)
// for --full / --edit (capture, title cards and the score all render in headless Chromium). --intro-audio alone needs only ffmpeg.
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const flag = (k) => args.includes(k);
const SCRATCH = process.env.GW_TRAILER_DIR || '/tmp/claude-0/s/144762266038/scratchpad/trailer';
const OUT = opt('--out', SCRATCH);
const WORK = opt('--work', path.join(OUT, 'work'));
const URL = opt('--url', 'http://localhost:5187/');
const INTRO_V = opt('--intro-video', '/tmp/claude-0/s/144762266038/scratchpad/shots/intro/ardza_intro.mp4');
const INTRO_A = opt('--intro-audio', '/tmp/claude-0/s/144762266038/scratchpad/shots/intro/ardza_intro_audio_D.wav');
const MUSIC = opt('--music', '');
const env = { ...process.env, NODE_PATH: process.env.NODE_PATH || execFileSync('npm', ['root', '-g'], { encoding: 'utf8' }).trim() };
const run = (script, extra) => execFileSync('node', [path.join(here, script), ...extra], { stdio: 'inherit', env });

if (flag('--full')) run('capture.cjs', ['--out', WORK, '--url', URL]);
run('edl.cjs', ['--out', path.join(here, 'edl.json'), '--out', path.join(OUT, 'edl.json')]);
if (flag('--full') || flag('--edit')) { run('cards.cjs', ['--out', WORK, '--url', URL]); run('score.cjs', ['--out', WORK, '--url', URL]); }
const edit = ['--work', WORK, '--out', OUT, '--intro-video', INTRO_V];
if (INTRO_A) edit.push('--intro-audio', INTRO_A);
if (MUSIC) edit.push('--music', MUSIC);
if (!flag('--full') && !flag('--edit')) edit.push('--audio-only');
run('edit.cjs', edit);
run('stills.cjs', ['--out', OUT]);
