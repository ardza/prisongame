# Greywater

An original top-down prison story game for PC. Escape the island prison — or serve your time and walk out the front gate. Both are real endings.

## Run
- `npm install`
- `npm run dev` — play in the browser at http://localhost:5173
- `npm run build` — production build into `dist/`

Desktop (PC) packaging with Electron is planned (`electron/`).

## Sound
Everything is synthesised at runtime; no audio files ship. `src/audio/mixer.ts` owns the one AudioContext and its buses
(master, music, ambience, sfx; one slider each in Settings). `src/audio/musicRecipes.ts` holds the music (D minor menu theme
on the trailer motif, pause variant, tension stem, chapter motif, game-over sting, endings) and the ambience beds, which follow
the player's area, the clock, the weather and riots. UI sounds live in `src/core/sfxRecipes.ts`. Hear all of it in the sound lab
(`soundlab/index.html`, rebuilt by `npm run soundlab`); `scripts/music-render.mjs` renders WAVs and prints loudness.

## Controls
WASD move · Shift run · E interact · Space punch · 1–8 use item · I inventory/crafting · J journal · M map · Esc pause · mouse wheel zoom

### Controller (PS5 DualSense, also Xbox-style pads)
The whole game, from the main menu to the endings, can be played with only a controller. Plug it in over USB or pair it over
Bluetooth, then press any button. Keyboard and mouse keep working, and on-screen prompts switch to whichever device you used last
(PlayStation ✕ ○ □ △ glyphs for a DualSense or DualShock, A B X Y for other pads; you can force a style in Settings).

| Action | DualSense | Xbox-style | Keyboard |
|---|---|---|---|
| Move (analog: speed follows how far you tilt) | Left stick | Left stick | WASD |
| Run | R2 (hold) or L3 (click to toggle) | RT / LS | Shift |
| Interact / talk / next cutscene line | ✕ | A | E |
| Punch / skip cutscene | □ | X | Space |
| Inventory & crafting | △ | Y | I |
| Pick hotbar item | L1 / R1 or D-pad ← → | LB / RB or D-pad ← → | — |
| Use picked item | D-pad ↑ | D-pad ↑ | 1–8 |
| Map | Touchpad click or D-pad ↓ | D-pad ↓ | M |
| Journal | Create | View | J |
| Pause | Options | Menu | Esc |
| Zoom (R3 resets) | Right stick ↑ ↓ | Right stick ↑ ↓ | Mouse wheel |
| Skip cutscene | ○ or □ | B or X | Esc / Space |

**Menus and screens:** D-pad or left stick moves the amber focus ring (hold to repeat), ✕ selects, ○ goes back or closes,
L1/R1 switch tabs (journal, markets), the right stick scrolls long pages, ← → adjust sliders, and Options presses the screen's main
button (Begin Sentence, Done, Resume). △ / Create / touchpad close the inventory, journal and map again. Selecting the name field in
the character creator opens an on-screen keyboard (□ delete, △ space, Options done, plus a Random button); a default name is
already filled in. A hint bar in the bottom-right lists the buttons for the current screen.

**Settings → Controller:** vibration on/off, stick deadzone (5–35 %), and button prompts (Automatic / PlayStation / Xbox).
Rumble plays for punches landed and taken, being knocked out or busted, alarms and chases starting, and cutscene impacts.
If the controller disconnects during play the game pauses and shows "Controller disconnected".

Controller code lives in `src/core/gamepad.ts` (polling, deadzones, rumble), `src/ui/padnav.ts` (bindings, focus system,
on-screen keyboard) and `src/ui/glyphs.ts` (button prompts). `tests/gamepad.cjs` plays the opening with a simulated DualSense.

## Structure
- `src/world` — island map, rooms, doors, furniture, pathfinding
- `src/game` — simulation: schedule, needs, guards and stealth, inmate AI, crafting, fights, escapes, saving
- `src/render` — tiles, 3/4-view walls, characters, portraits, dynamic lighting
- `src/data` — items, recipes, cast, dialogue, chapters, escape plans, endings
- `src/ui` — main menu, character creator, HUD and panels
