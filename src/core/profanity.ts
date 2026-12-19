// Greywater — the optional profanity filter (Settings › Profanity filter, stored as settings.profanityFilter, OFF by default).
// One function, clean(text), is applied at every place the player reads words: HUD notifications, dialogue text and
// options, cards, chapter/ending screens, choice panels, scene subtitles and the speech barks drawn in the world.
// Profanity is masked grawlix-style ("f**k"); slurs are replaced whole ("[slur]"). Matching is whole-word only, so
// "Scunthorpe", "class", "assume" or "cocktail" are never touched.

let on = false;
const cache = new Map<string, string>();

/** turn the filter on or off (main.ts calls this from the saved settings and from the Settings toggle) */
export function setProfanityFilter(v: boolean) { if (on !== !!v) { on = !!v; cache.clear(); } }
export function profanityFilterOn() { return on; }

// Slurs: replaced whole. Listed broadly on purpose, so the filter still works if the script changes.
const SLURS = [
  'nigger', 'niggers', 'nigga', 'niggas', 'spic', 'spics', 'wetback', 'wetbacks', 'beaner', 'beaners', 'chink', 'chinks', 'gook', 'gooks',
  'kike', 'kikes', 'faggot', 'faggots', 'fag', 'fags', 'raghead', 'ragheads', 'towelhead', 'towelheads', 'coon', 'coons', 'jigaboo', 'jigaboos',
  'mudperson', 'mud-people', 'race-traitor', 'race-traitors', 'tranny', 'retard', 'retards',
];
// Profanity: masked. Stems take the usual endings (fucking, fucked, shitty, bitches, assholes...).
const STEMS = [
  'motherfuck(?:er|ers|ing|in|in\'|a|as)?', 'fuck(?:er|ers|ing|in|in\'|ed|s|head|heads|face|wit|wits|off|up)?', 'shit(?:s|ty|ter|head|heads|hole|holes|bag|bags|ting|tin|ted|load)?',
  'bullshit(?:ting|ter|s)?', 'horseshit', 'apeshit', 'dipshit(?:s)?', 'chickenshit', 'cocksuck(?:er|ers|ing)?', 'cock(?:s)?', 'dick(?:s|head|heads|hole|less)?',
  'bitch(?:es|ing|in|y|ed)?', 'son-of-a-bitch', 'bastard(?:s)?', 'ass(?:es)?', 'asshole(?:s)?', 'jackass(?:es)?', 'dumbass(?:es)?', 'badass(?:es)?', 'smartass(?:es)?',
  'goddamn(?:ed|it)?', 'damn(?:ed|it)?', 'piss(?:ed|ing|es|er)?', 'cunt(?:s)?', 'prick(?:s)?', 'twat(?:s)?', 'whore(?:s)?', 'slut(?:s)?', 'pussy', 'tits', 'titty',
];
const SLUR_RX = new RegExp(`(?<![A-Za-z])(?:${SLURS.map((s) => s.replace(/-/g, '\\-')).join('|')})(?![A-Za-z])`, 'gi');
const PROF_RX = new RegExp(`(?<![A-Za-z])(?:${STEMS.join('|')})(?![A-Za-z])`, 'gi');

/** grawlix: keep the first and last letters, star everything in between ("f**k", "m**********r") */
function mask(w: string) {
  const letters = w.replace(/[^A-Za-z]/g, '');
  if (letters.length <= 2) return w[0] + '*';
  return w.replace(/[A-Za-z]/g, (c, i) => (i === 0 || i === w.length - 1 ? c : '*'));
}

/** the one chokepoint: masks profanity and replaces slurs when the filter is on; returns text untouched when it's off */
export function clean(text: string): string;
export function clean(text: string | null | undefined): string | null | undefined;
export function clean(text: string | null | undefined) {
  if (!on || !text) return text;
  const hit = cache.get(text);
  if (hit !== undefined) return hit;
  // never rewrite inside HTML tags or entities (notify() and cards carry a little markup)
  const out = text.split(/(<[^>]*>|&[a-z#0-9]+;)/i).map((part, i) => (i % 2 ? part : part.replace(SLUR_RX, '[slur]').replace(PROF_RX, (m) => mask(m)))).join('');
  if (cache.size > 2000) cache.clear();
  cache.set(text, out);
  return out;
}
