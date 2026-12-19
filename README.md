# Greywater

An original top-down prison story game for PC. Escape the island prison — or serve your time and walk out the front gate. Both are real endings.

## Run
- `npm install`
- `npm run dev` — play in the browser at http://localhost:5173
- `npm run build` — production build into `dist/`

Desktop (PC) packaging with Electron is planned (`electron/`). Sound comes in a later phase.

## Controls
WASD move · Shift run · E interact · Space punch · 1–8 use item · I inventory/crafting · J journal · M map · Esc pause · mouse wheel zoom

## Structure
- `src/world` — island map, rooms, doors, furniture, pathfinding
- `src/game` — simulation: schedule, needs, guards and stealth, inmate AI, crafting, fights, escapes, saving
- `src/render` — tiles, 3/4-view walls, characters, portraits, dynamic lighting
- `src/data` — items, recipes, cast, dialogue, chapters, escape plans, endings
- `src/ui` — main menu, character creator, HUD and panels
