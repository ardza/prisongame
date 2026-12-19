// Inlines src/core/sfxRecipes.ts (as window.GreywaterSfx) and
// src/audio/musicRecipes.ts (as window.GreywaterMusic) into soundlab/index.html
// so the standalone sound board and the game always share the exact same code.
//
//   node scripts/build-soundlab.mjs          rewrite the inlined block
//   node scripts/build-soundlab.mjs --check  exit 1 if the lab is out of date
//
// Uses esbuild (installed with Vite). The compiled recipes are exposed to the
// page as `window.GreywaterSfx`.
import { build } from 'esbuild';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const labPath = resolve(root, 'soundlab/index.html');
const START = '/* @@SFX_RECIPES_START (generated from src/core/sfxRecipes.ts by scripts/build-soundlab.mjs; do not edit) */';
const END = '/* @@SFX_RECIPES_END */';

const MSTART = '/* @@MUSIC_RECIPES_START (generated from src/audio/musicRecipes.ts by scripts/build-soundlab.mjs; do not edit) */';
const MEND = '/* @@MUSIC_RECIPES_END */';
const mjs = (await build({
  entryPoints: [resolve(root, 'src/audio/musicRecipes.ts')],
  bundle: true,
  format: 'iife',
  globalName: 'GreywaterMusic',
  target: 'es2020',
  write: false,
  legalComments: 'none',
})).outputFiles[0].text.trim();

const out = await build({
  entryPoints: [resolve(root, 'src/core/sfxRecipes.ts')],
  bundle: true,
  format: 'iife',
  globalName: 'GreywaterSfx',
  target: 'es2020',
  write: false,
  legalComments: 'none',
});
const js = out.outputFiles[0].text.trim();

// The intro sound is keyed to the animation's cue sheet: both timelines must agree.
const recipes = new Function(`${js}; return GreywaterSfx;`)();
const introSrc = readFileSync(resolve(root, 'src/ui/intro.ts'), 'utf8');
const block = introSrc.slice(introSrc.indexOf('export const INTRO_TIMELINE:'), introSrc.indexOf('];', introSrc.indexOf('export const INTRO_TIMELINE:')));
const anim = Object.fromEntries([...block.matchAll(/cue: '(\w+)', t: ([\d.]+)/g)].map(m => [m[1], +m[2]]));
const mismatch = Object.keys({ ...anim, ...recipes.INTRO_TIMELINE }).filter(k => anim[k] !== recipes.INTRO_TIMELINE[k]);
if (!Object.keys(anim).length || mismatch.length) {
  console.error('INTRO_TIMELINE mismatch between src/ui/intro.ts and src/core/sfxRecipes.ts:', mismatch.map(k => `${k} ${anim[k]} vs ${recipes.INTRO_TIMELINE[k]}`).join(', '));
  process.exit(1);
}

const html = readFileSync(labPath, 'utf8');
const a = html.indexOf(START);
const b = html.indexOf(END);
if (a < 0 || b < 0) throw new Error('markers not found in soundlab/index.html');
let next = html.slice(0, a) + START + '\n' + js + '\n' + html.slice(b);
const ma = next.indexOf(MSTART), mb = next.indexOf(MEND);
if (ma < 0 || mb < 0) throw new Error('music markers not found in soundlab/index.html');
next = next.slice(0, ma) + MSTART + '\n' + mjs + '\n' + next.slice(mb);

if (process.argv.includes('--check')) {
  if (next !== html) { console.error('soundlab/index.html is out of date: run node scripts/build-soundlab.mjs'); process.exit(1); }
  console.log('soundlab in sync');
} else {
  writeFileSync(labPath, next);
  console.log(`soundlab/index.html updated (${js.length} bytes of UI recipes, ${mjs.length} bytes of music and ambience)`);
}
