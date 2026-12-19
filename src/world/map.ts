// Greywater Penitentiary — world layout.
export const TILE = 32;
export const MAP_W = 96;
export const MAP_H = 110; // was 80: the island grew south for the residential blocks B, C, D (y 66..92) — every older tile keeps its coordinates
/** Outer perimeter wall (inclusive tile rect). Anything outside it counts as escaped. */
export const PERIM = { x0: 8, y0: 7, x1: 87, y1: 94 };
/** How far everything south of the original perimeter (y 66: roads, dock, ferry, shore rocks) moved down. */
export const SOUTH_SHIFT = 28;

export type BlockId = 'A' | 'B' | 'C' | 'D';
/** A residential block south of the yard (B, C, D): geometry plus the furniture points other systems hang off. */
export interface BlockInfo {
  id: BlockId; room: string; x0: number; y0: number; x1: number; y1: number; cy: number;
  /** gate tile(s) on the block's north wall; walkGates are the matching tiles in the yard's south fence */
  gates: number[]; gateY: number; walkGates: number[];
  /** true when the block's "outer" end (TV corner) is its west end */
  tvWest: boolean;
  tv: { x: number; y: number }; cards: { x: number; y: number }; talkNear: { x: number; y: number }; talkFar: { x: number; y: number };
  post: { x: number; y: number };
}

export enum T {
  WATER, SAND, GRASS, DIRT, ASPHALT, CONCRETE, TILEFLOOR, WOOD, CARPET, LINO, CELLFLOOR,
  WALL, PERIMETER, FENCE, BARS, ROCK, DOCK, ROAD, COURT, DRAIN,
}

export const SOLID = new Set([T.WATER, T.WALL, T.PERIMETER, T.FENCE, T.BARS, T.ROCK]);
export const OPAQUE = new Set([T.WALL, T.PERIMETER, T.ROCK]);
export const OUTDOOR = new Set([T.WATER, T.SAND, T.GRASS, T.DIRT, T.ASPHALT, T.ROCK, T.DOCK, T.ROAD, T.COURT, T.DRAIN, T.FENCE, T.PERIMETER]);

export type LockKind = 'cell' | 'staff' | 'admin' | 'yard' | 'gate' | 'solitary' | 'none';
export interface Door {
  id: number; x: number; y: number; horizontal: boolean;
  lock: LockKind; open: number; // 0..1 animation
  locked: boolean; barred: boolean; label?: string; forcedOpen?: number; tag?: string;
}

export type ObjKind =
  | 'bed' | 'bunk' | 'toilet' | 'sink' | 'desk' | 'table' | 'bench' | 'stove' | 'counter' | 'shelf'
  | 'washer' | 'dryer' | 'workbench' | 'weights' | 'hoop' | 'locker' | 'cabinet' | 'shower' | 'medbed'
  | 'lamppost' | 'plant' | 'crate' | 'tower' | 'tray' | 'cart' | 'phone' | 'drain' | 'safe' | 'chair'
  | 'tv' | 'boat' | 'truck' | 'pullup' | 'garden' | 'barrel' | 'mailbox';

export interface Obj {
  id: number; kind: ObjKind; x: number; y: number; w: number; h: number;
  solid: boolean; room?: string; label?: string; owner?: string; rot?: number; tag?: string;
}

export interface Room {
  id: string; name: string; x: number; y: number; w: number; h: number; // interior rect
  floor: T; indoor: boolean; lightColor?: string; restricted?: boolean;
}

/** Purely visual decoration (never affects collision, pathing or interaction). Units are tiles. */
export interface Deco {
  kind: string; x: number; y: number; w: number; h: number; flat: boolean;
  text?: string; color?: string; pts?: number[]; seed: number; size?: number; rot?: number; dash?: boolean;
}
/** Decoration mounted on a wall tile (signs, vents, windows...). x,y = wall tile; w = width in tiles. */
export interface WallDeco { kind: string; x: number; y: number; w: number; text?: string; color?: string; seed: number; cross?: boolean }
const FLAT_DECOS = new Set(['rug', 'puddle', 'stain', 'oil', 'crack', 'line', 'text', 'hatch', 'sawdust', 'path', 'flowers', 'clover', 'leaves', 'floordrain', 'court', 'track', 'gravel', 'tiremarks', 'mat', 'rect', 'arrow', 'pebbles', 'rope']);

export interface Light { x: number; y: number; r: number; color: string; intensity: number; room?: string; flicker?: number; kind?: 'ceiling' | 'lamp' | 'flood' | 'window' }

export class WorldMap {
  tiles = new Uint8Array(MAP_W * MAP_H);
  roomAt = new Int16Array(MAP_W * MAP_H).fill(-1);
  rooms: Room[] = [];
  doors: Door[] = [];
  objs: Obj[] = [];
  lights: Light[] = [];
  decos: Deco[] = [];
  wallDecos: WallDeco[] = [];
  objGrid: (Obj | null)[] = new Array(MAP_W * MAP_H).fill(null);
  cells: { id: number; x: number; y: number; w: number; h: number; door: Door; bed: { x: number; y: number }; block: BlockId; top: boolean }[] = [];
  blocks: Partial<Record<BlockId, BlockInfo>> = {};
  spots: Record<string, { x: number; y: number }[]> = {};
  digSpot = { x: 0, y: 0 };
  private nid = 1;

  get(x: number, y: number): T { return x < 0 || y < 0 || x >= MAP_W || y >= MAP_H ? T.WATER : this.tiles[y * MAP_W + x]; }
  set(x: number, y: number, t: T) { if (x >= 0 && y >= 0 && x < MAP_W && y < MAP_H) this.tiles[y * MAP_W + x] = t; }
  fill(x: number, y: number, w: number, h: number, t: T) { for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) this.set(i, j, t); }
  rect(x: number, y: number, w: number, h: number, t: T) {
    for (let i = x; i < x + w; i++) { this.set(i, y, t); this.set(i, y + h - 1, t); }
    for (let j = y; j < y + h; j++) { this.set(x, j, t); this.set(x + w - 1, j, t); }
  }
  room(id: string, name: string, x0: number, y0: number, x1: number, y1: number, floor: T, opts: Partial<Room> = {}) {
    // x0..x1 / y0..y1 are WALL coordinates (inclusive); interior is inside.
    this.rect(x0, y0, x1 - x0 + 1, y1 - y0 + 1, T.WALL);
    this.fill(x0 + 1, y0 + 1, x1 - x0 - 1, y1 - y0 - 1, floor);
    const r: Room = { id, name, x: x0 + 1, y: y0 + 1, w: x1 - x0 - 1, h: y1 - y0 - 1, floor, indoor: true, ...opts };
    this.rooms.push(r);
    return r;
  }
  outdoorZone(id: string, name: string, x: number, y: number, w: number, h: number, restricted = false) {
    const r: Room = { id, name, x, y, w, h, floor: T.GRASS, indoor: false, restricted };
    this.rooms.push(r);
    return r;
  }
  door(x: number, y: number, lock: LockKind, horizontal: boolean, opts: Partial<Door> = {}) {
    const t = this.get(x, y);
    const d: Door = { id: this.nid++, x, y, horizontal, lock, open: 0, locked: lock !== 'none', barred: false, ...opts };
    // floor under door: copy neighbour floor
    const below = horizontal ? this.get(x, y + 1) : this.get(x + 1, y);
    this.set(x, y, SOLID.has(below) ? (horizontal ? this.get(x, y - 1) : this.get(x - 1, y)) : below);
    if (t === T.FENCE || t === T.PERIMETER) this.set(x, y, T.CONCRETE);
    this.doors.push(d);
    return d;
  }
  obj(kind: ObjKind, x: number, y: number, w = 1, h = 1, solid = true, extra: Partial<Obj> = {}) {
    const o: Obj = { id: this.nid++, kind, x, y, w, h, solid, ...extra };
    this.objs.push(o);
    for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) this.objGrid[j * MAP_W + i] = o;
    return o;
  }
  spot(name: string, x: number, y: number) { (this.spots[name] ||= []).push({ x, y }); }
  light(x: number, y: number, r: number, color: string, intensity = 1, extra: Partial<Light> = {}) {
    this.lights.push({ x: x * TILE, y: y * TILE, r: r * TILE, color, intensity, ...extra });
  }

  deco(kind: string, x: number, y: number, w = 1, h = 1, extra: Partial<Deco> = {}) {
    const d: Deco = { kind, x, y, w, h, flat: FLAT_DECOS.has(kind), seed: (this.decos.length * 7919 + x * 131 + y * 17) | 0, ...extra };
    this.decos.push(d);
    return d;
  }
  wdeco(kind: string, x: number, y: number, w = 1, extra: Partial<WallDeco> = {}) {
    this.wallDecos.push({ kind, x, y, w, seed: (this.wallDecos.length * 104729 + x * 31 + y) | 0, ...extra });
  }

  doorAt(x: number, y: number) { return this.doors.find((d) => d.x === x && d.y === y); }
  roomIdAt(px: number, py: number): Room | null {
    const tx = Math.floor(px / TILE), ty = Math.floor(py / TILE);
    if (tx < 0 || ty < 0 || tx >= MAP_W || ty >= MAP_H) return null;
    const i = this.roomAt[ty * MAP_W + tx];
    return i >= 0 ? this.rooms[i] : null;
  }

  /** Static solidity (tiles + solid furniture). Doors handled separately. */
  solidAt(tx: number, ty: number) {
    if (SOLID.has(this.get(tx, ty))) return true;
    const o = this.objGrid[ty * MAP_W + tx];
    return !!(o && o.solid);
  }
  opaqueAt(tx: number, ty: number) {
    if (OPAQUE.has(this.get(tx, ty))) return true;
    const d = this.doorAt(tx, ty);
    return !!(d && !d.barred && d.open < 0.5);
  }


  /** Visual-only dressing. Nothing here is solid, tagged or interactive. */
  private decorate() {
    const D = (k: string, x: number, y: number, w = 1, h = 1, e: Partial<Deco> = {}) => this.deco(k, x, y, w, h, e);
    const W = (k: string, x: number, y: number, w = 1, e: Partial<WallDeco> = {}) => this.wdeco(k, x, y, w, e);
    const PAINT = '#d9b44a', WHITE = '#e6e1d3';

    // ── Cell Block A ──
    for (const c of this.cells) {
      if (c.block !== 'A') continue;
      const top = c.y === 11;
      W('poster', c.x + 1, 10, 1, { seed: c.id * 13 });
      if (c.id % 2 === 0) W('calendar', c.x + 2, 10);
      else W('shelfsmall', c.x + 2, 10, 1, { seed: c.id });
      if (top) D('footlocker', c.x + 2, c.y, 1, 1, { seed: c.id });
      else D('footlocker', c.x + 2, c.y + 2, 1, 1, { seed: c.id });
      D('stain', c.x + 1.4 + (c.id % 3) * 0.4, c.y + 1.6, 0.8, 0.6, { seed: c.id * 7 });
    }
    // concrete pillars that close the notches between cell fronts
    for (const x of [17, 22, 27, 32, 37, 42]) D('pillar', x, 14);
    for (const x of [17, 22, 27, 32, 37]) D('pillar', x, 18);
    // corridor floor paint: walk lines + block stencil
    D('line', 0, 0, 0, 0, { pts: [13.1, 15.12, 42.9, 15.12], color: PAINT, size: 2.2 });
    D('line', 0, 0, 0, 0, { pts: [13.1, 17.88, 37.5, 17.88], color: PAINT, size: 2.2 });
    D('text', 40.5, 20.2, 0, 0, { text: 'BLOCK A', color: WHITE, size: 11 });
    D('hatch', 39, 21, 3, 0.75, { color: PAINT });
    D('crack', 24.5, 16.2, 2, 1, { seed: 4 }); D('stain', 31, 16.3, 1.4, 0.8, { seed: 9 }); D('puddle', 19.6, 16.4, 1.2, 0.6, { seed: 3 });
    D('floordrain', 29.5, 16.5); D('cardcrate', 21, 16);
    W('camera', 13, 18); W('vent', 39, 22);

    // ── Canteen ──
    W('menu', 50, 10, 2); W('sign', 47, 10, 2, { text: 'CANTEEN', color: '#2e4652' }); W('clock', 54, 10);
    W('poster', 56, 10, 1, { seed: 91, text: 'WASH' }); W('vent', 45, 10);
    D('trash', 44, 21); D('trash', 44, 11); D('cooler', 59, 20); D('trayrack', 44, 19.6);
    D('stain', 48.2, 14.3, 1, 0.6, { seed: 21 }); D('stain', 54.6, 17.2, 1, 0.6, { seed: 22 }); D('mat', 51.5, 21.2, 2, 0.7);
    // ── Kitchen ──
    W('hood', 61, 10, 2); W('hood', 64, 10, 2); W('pots', 63, 10); W('shelfcans', 66, 10, 2); W('pipes', 61, 22);
    D('sacks', 62, 21); D('mop', 67, 21); D('floordrain', 63.5, 18.5); D('puddle', 63, 19, 1.4, 0.7, { seed: 5 }); D('stain', 65, 13.6, 1, 0.6, { seed: 31 });
    // ── Guard room ──
    D('coffee', 72, 11, 2, 1); D('cooler', 69, 21); W('board', 72, 10, 2, { text: 'DUTY ROSTER' });
    W('sign', 73, 22, 2, { text: 'STAFF ONLY', color: '#7a2b25' }); D('rect', 70.1, 15.1, 4.8, 3.8, { color: 'rgba(40,50,70,0.10)' });
    // ── Warden ──
    D('rug', 77, 12, 5, 4.2, { color: '#5c4a2e', seed: 2 });
    D('flag', 81, 11); D('sofa', 79, 21, 3, 1); D('ctable', 80, 19.7, 1, 0.8);
    W('window', 79, 10, 2); W('diploma', 78, 10); W('photo', 81, 10);
    // ── Hallway ──
    W('sign', 41, 22, 2, { text: 'CELL BLOCK A', color: '#2e4652' });
    W('sign', 53, 22, 2, { text: 'CANTEEN', color: '#2e4652' });
    W('sign', 65, 22, 2, { text: 'KITCHEN', color: '#2e4652' });
    W('sign', 72, 22, 2, { text: 'GUARD ROOM', color: '#7a2b25' });
    W('sign', 77, 22, 3, { text: 'ADMINISTRATION', color: '#3a2f28' });
    W('board', 46, 22, 2, { text: 'NOTICES' }); W('clock', 59, 22); W('extinguisher', 35, 22); W('extinguisher', 68, 22);
    W('poster', 25, 22, 1, { seed: 5, text: 'RULES' }); W('poster', 30, 22, 1, { seed: 17 }); W('camera', 57, 22); W('camera', 20, 22);
    W('vent', 16, 22); W('vent', 62, 22); W('pipes', 33, 22); W('pipes', 82, 22);
    D('line', 0, 0, 0, 0, { pts: [13.2, 23.12, 82.8, 23.12], color: PAINT, size: 2 });
    D('line', 0, 0, 0, 0, { pts: [13.2, 25.88, 82.8, 25.88], color: PAINT, size: 2 });
    for (const [x, t] of [[17, 'LAUNDRY'], [28, 'WORKSHOP'], [39, 'LIBRARY'], [49, 'INFIRMARY'], [55, 'YARD'], [60, 'SHOWERS'], [74, 'INTAKE']] as [number, string][])
      D('text', x + 0.5, 25.1, 0, 0, { text: t, color: WHITE, size: 7 });
    D('arrow', 55.5, 24.2, 0, 0, { rot: Math.PI / 2, color: WHITE });
    D('stain', 44, 24, 1.3, 0.7, { seed: 41 }); D('crack', 67, 23.6, 2, 1, { seed: 8 }); D('puddle', 30.5, 24.3, 1, 0.5, { seed: 12 });

    // ── Laundry ──
    W('sign', 19, 26, 2, { text: 'LAUNDRY', color: '#2e4652' }); W('shelfcans', 14, 26, 2, { color: 'soap' }); W('pipes', 21, 26);
    D('linen', 14, 40); D('linen', 20, 40); D('rack', 19, 27, 2, 1);
    D('puddle', 14.2, 31.5, 1.2, 0.6, { seed: 6 }); D('puddle', 20.2, 34.4, 1.1, 0.5, { seed: 7 }); D('floordrain', 17.5, 33.5);
    // ── Workshop ──
    W('pegboard', 23, 26, 3); W('pegboard', 31, 26, 3); W('sign', 29, 26, 2, { text: 'SAFETY FIRST', color: '#8a6a18' });
    D('lumber', 32, 27, 2, 1); D('drum', 33, 37);
    D('rect', 23.5, 28.3, 9, 2.4, { color: PAINT, dash: true }); D('rect', 23.5, 33.3, 9, 2.4, { color: PAINT, dash: true });
    D('sawdust', 25.5, 30.2, 1.6, 0.8, { seed: 1 }); D('sawdust', 30, 30.3, 1.4, 0.7, { seed: 2 }); D('sawdust', 25, 35.3, 1.4, 0.7, { seed: 3 }); D('sawdust', 30.4, 35.2, 1.5, 0.8, { seed: 4 });
    D('oil', 32.6, 38.6, 1, 0.6, { seed: 9 }); D('hatch', 23, 39.2, 4, 0.6, { color: PAINT });
    // ── Library ──
    W('sign', 40, 26, 2, { text: 'LIBRARY · QUIET', color: '#3a2f28' }); W('photo', 37, 26, 1, { text: 'map' }); W('clock', 42, 26);
    D('rug', 38.8, 29.2, 4, 3.6, { color: '#4f5e45', seed: 5 }); D('bookpile', 38, 40); D('plant', 43, 41); D('bookcart', 36, 40, 1, 1);
    // ── Infirmary ──
    W('redcross', 47, 26); W('eyechart', 51, 26); W('sign', 44 + 1, 26, 1, { text: 'QUIET', color: '#3c6a6a' });
    for (const y of [30, 34]) D('curtain', 45, y, 2, 1);
    D('trolley', 53, 40); D('line', 0, 0, 0, 0, { pts: [48.2, 27.2, 48.2, 41.6], color: '#5e9c9a', size: 3 });
    // ── Showers ──
    for (let y = 28; y < 41; y += 2) W('showerhead', 64, y);
    W('towels', 58, 26, 2); W('mirror', 61, 26, 2);
    for (let y = 29; y < 41; y += 4) D('floordrain', 61.6, y + 0.4);
    D('puddle', 61.2, 31, 1.8, 1.2, { seed: 14 }); D('puddle', 60.8, 36.5, 1.6, 1, { seed: 15 }); D('puddle', 61.6, 39.2, 1.4, 0.8, { seed: 16 });
    // ── Solitary ──
    for (const y of [26, 31, 36]) W('tally', 66, y, 1, { seed: y });
    for (const y of [28, 33, 38]) { D('bucket', 65, y + 2); D('stain', 66.5, y + 1, 1.2, 0.8, { seed: y }); }
    // ── Visitation / storage ──
    W('sign', 75, 26, 2, { text: 'NO CONTACT', color: '#7a2b25' }); W('clock', 72, 26);
    D('line', 0, 0, 0, 0, { pts: [72.1, 37.2, 77.9, 37.2], color: '#c9543c', size: 2, dash: true });
    W('sign', 81, 26, 2, { text: 'EVIDENCE', color: '#3a2f28' });
    D('boxes', 79, 40); D('boxes', 81, 40); D('boxes', 82, 39);

    // ── Exterior faces of the main block (yard side / loading side) ──
    for (let x = 23; x <= 82; x++) {
      if (Math.abs(x - 55) <= 2) continue;
      if (x % 4 === 1) W('window', x, 42);
      else if (x % 8 === 3) W('walllamp', x, 42);
    }
    W('sign', 57, 42, 2, { text: 'YARD 13:00–17:00', color: '#2e4652' }); 
    // crew tags: the Syndicate marks the weights, the Dock Boys own the court (and crossed out an old NSS tag there)
    W('tag', 31, 42, 2, { text: 'NSS', color: '#b8322a' }); W('tag', 28, 42, 1, { text: '♠', color: '#1d1f24' });
    W('tag', 62, 42, 2, { text: 'DB9', color: '#e8812c' }); W('tag', 78, 42, 2, { text: 'NSS', color: '#b8322a', cross: true });
    W('tag', 36, 26, 1, { text: '||||', color: '#3e5b3a' }); W('tag', 34, 22, 1, { text: 'DB', color: '#e8812c' });
W('camera', 53, 42);
    for (const x of [13, 20]) W('window', x, 42);
    W('sign', 18, 42, 2, { text: 'DELIVERIES', color: '#8a6a18' }); W('walllamp', 15, 42);
    // perimeter wall: lamps and cameras on the inner face
    for (let x = 12; x < 86; x += 9) W(x % 2 ? 'walllamp' : 'camera', x, 7);
    for (let x = 14; x < 86; x += 11) W('stencil', x, 7, 2, { text: 'NO ENTRY' });

    // ── Yard ──
    D('court', 60, 46, 16, 9);
    D('track', 38, 45, 19, 15);
    // grandstands: d.h is tiny (or negative) so seated NPCs sort in front; depth lives in `size` (see render/props.ts bleacherGeom)
    D('bleacher', 61, 43.5, 8, -0.4, { size: 2.1, rot: 0 }); D('bleacher', 62, 55, 7, 0.05, { size: 2, rot: 1 });
    D('platerack', 24, 46, 1, 2); D('trash', 48, 50); D('trash', 37, 44); D('fountain', 36, 61);
    D('path', 0, 0, 0, 0, { pts: [56, 44.6, 57.6, 46.6, 59.6, 49.6], size: 0.9 });
    D('path', 0, 0, 0, 0, { pts: [47, 45.6, 46.6, 47.8, 46.2, 49.6], size: 0.8 });
    D('path', 0, 0, 0, 0, { pts: [46.2, 55, 46.8, 57.2, 47.2, 59.2], size: 0.7 });
    D('path', 0, 0, 0, 0, { pts: [38.2, 48, 36.4, 48.2, 34.5, 48.5], size: 0.8 });
    D('path', 0, 0, 0, 0, { pts: [38.2, 56.5, 35.5, 56.2, 33.2, 56.3], size: 0.7 });
    D('path', 0, 0, 0, 0, { pts: [56.8, 52, 59.4, 51.5], size: 0.6 });
    D('pebbles', 25, 49, 8, 2, { seed: 3 });
    for (const [x, y, w, h] of [[24, 60, 2, 1], [44, 47, 2, 1], [52, 52, 2, 1.5], [41, 56, 1.5, 1], [79, 46, 2, 2], [64, 58, 3, 1.5], [31, 44, 1.5, 0.8]]) D('flowers', x, y, w, h, { seed: x * y });
    for (const [x, y, w, h] of [[28, 51, 3, 2], [49, 47, 3, 2], [42, 52, 2, 3], [77, 51, 3, 3], [58, 58, 3, 2]]) D('clover', x, y, w, h, { seed: x + y });
    D('bush', 23, 61); D('bush', 82, 43); D('bush', 23, 43.2); D('bush', 74, 61);

    // ── No man's land: gravel dead-zone inside the perimeter ──
    D('gravel', 9, 8, 78, 1); D('gravel', 9, PERIM.y1 - 1, 78, 1); D('gravel', 9, 9, 1, PERIM.y1 - 10); D('gravel', 86, 9, 1, PERIM.y1 - 10);

    // ── Loading bay ──
    D('hatch', 15.5, 43, 4, 0.9, { color: PAINT }); D('rect', 10.6, 44.6, 6, 4, { color: WHITE });
    D('text', 13.6, 51.2, 0, 0, { text: 'LOADING', color: PAINT, size: 12 }); D('arrow', 10, 46.9, 0, 0, { rot: 0, color: WHITE });
    D('oil', 12.5, 46, 1.6, 1, { seed: 2 }); D('oil', 14.6, 47.6, 1, 0.6, { seed: 4 }); D('tiremarks', 9, 45.5, 8, 2);
    D('pallet', 19, 52); D('pallet', 20, 52); D('boxes', 20, 51); D('drum', 10, 53); D('drum', 11, 53.2); D('cone', 18, 46); D('cone', 18, 47.8);

    // ── Main gate & roads outside ──
    D('booth', 88, 31); D('lamp', 89, 32); D('lamp', 73, 71 + SOUTH_SHIFT); D('lamp', 4, 45);
    D('line', 0, 0, 0, 0, { pts: [91, 35.2, 91, 71.8 + SOUTH_SHIFT], color: '#d6b54c', size: 1.6, dash: true });
    D('line', 0, 0, 0, 0, { pts: [70.2, 73 + SOUTH_SHIFT, 89.8, 73 + SOUTH_SHIFT], color: '#d6b54c', size: 1.6, dash: true });
    D('line', 0, 0, 0, 0, { pts: [3, 48.2, 3, 73.8 + SOUTH_SHIFT], color: '#d6b54c', size: 1.6, dash: true });
    D('line', 0, 0, 0, 0, { pts: [4.2, 75 + SOUTH_SHIFT, 69.8, 75 + SOUTH_SHIFT], color: '#d6b54c', size: 1.6, dash: true });
    D('hatch', 84, 33, 0.6, 2, { color: PAINT });
    // ── Dock ──
    { const S = SOUTH_SHIFT; D('bollard', 77, 74.3 + S); D('bollard', 77, 78.4 + S); D('rope', 76, 76.6 + S, 1, 1); D('boxes', 70, 78 + S); D('crates2', 70, 76 + S); D('buoy', 75, 79 + S); }

    // ── Trees, bushes and stones on the island outside the walls ──
    const rng = (i: number) => { const v = Math.sin(i * 127.1 + 311.7) * 43758.5453; return v - Math.floor(v); };
    const nearRoad = (x: number, y: number) => { for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const t = this.get(x + i, y + j); if (t === T.ROAD || t === T.DOCK) return true; } return false; };
    let n = 0;
    for (let y = 0; y < MAP_H; y++) for (let x = 0; x < MAP_W; x++) {
      if (x >= 6 && x <= 89 && y >= 5 && y <= PERIM.y1 + 2) continue;
      if (this.get(x, y) !== T.GRASS || nearRoad(x, y)) continue;
      const r = rng(x * 97 + y * 13);
      if (r < 0.14) { this.deco('tree', x, y, 1, 1, { seed: n++ }); }
      else if (r < 0.24) this.deco('bush', x, y, 1, 1, { seed: n++ });
      else if (r < 0.28) this.deco('flowers', x, y, 1, 1, { seed: n++ });
    }
  }


  /** The residential blocks south of the yard, laid out as a "telephone pole" around a central walk:
   *  B (west) and C (east) are mirror images either side of the spine (x 47..48), D closes its south end.
   *  Every block is the same 36×13 building: 7 bays, the middle bay holds the gate vestibule (north) and the
   *  block officer's station (south), so each block has 12 two-man cells on two tiers.
   *    B: walls x 11..46, y 66..78 · cells 12..23 · gate (29,66) · walk gate (29,62)
   *    C: walls x 49..84, y 66..78 · cells 24..35 · gate (66,66) · walk gate (66,62)
   *    D: walls x 30..65, y 80..92 · cells 36..47 · double gate (47..48,80) · spine gate (47..48,62)
   *  The mirror axis is x 47.5, the centre line of the main building (x 12..83). Gates and walks lock with the cells. */
  private buildSouthBlocks() {
    this.buildCellBlock('B', 11, 66, [2], true);
    this.buildCellBlock('C', 49, 66, [1], false);
    this.buildCellBlock('D', 30, 80, [1, 2], false);
    // B and C: a short fenced walk from the yard's south fence (y 62) to the block gate
    for (const id of ['B', 'C'] as const) {
      const gx = this.blocks[id]!.gates[0];
      this.fill(gx - 1, 63, 3, 3, T.CONCRETE);
      for (let y = 63; y <= 65; y++) { this.set(gx - 2, y, T.FENCE); this.set(gx + 2, y, T.FENCE); }
      this.outdoorZone(`walk${id}`, `Block ${id} Walk`, gx - 1, 63, 3, 3);
      this.door(gx, 62, 'cell', true, { label: `Block ${id} walk`, tag: `walkgate${id}` });
    }
    // the spine: between B and C (whose walls are its sides) down to D's double gate
    this.fill(47, 63, 2, 17, T.CONCRETE);
    for (const y of [63, 64, 65, 79]) { this.set(46, y, T.FENCE); this.set(49, y, T.FENCE); }
    this.outdoorZone('walkD', 'The Spine', 47, 63, 2, 17);
    for (const x of [47, 48]) this.door(x, 62, 'cell', true, { label: 'The spine', tag: 'walkgateD' });
    // floodlights: the flanks of D, the spine, and the outside corners of B and C
    for (const [x, y] of [[20, 80], [75, 80], [20, 89], [75, 89], [10, 72], [85, 72], [50, 79], [45, 79]]) {
      this.obj('lamppost', x, y, 1, 1, true);
      this.light(x + 0.5, y + 0.5, 7, '#ffefc4', 1, { kind: 'flood' });
    }
  }

  /** One two-tier residential block. BX,BY = NW wall corner; gateOff = gate tile(s) inside the middle bay (0..3);
   *  tvWest puts the TV corner at the west end (the end away from the spine for B). */
  private buildCellBlock(id: BlockId, BX: number, BY: number, gateOff: number[], tvWest: boolean) {
    const room = `cellblock${id}`, MID = 3;
    this.room(room, `Cell Block ${id}`, BX, BY, BX + 35, BY + 12, T.CONCRETE, { lightColor: '#ffe9b8' });
    const midX = BX + 1 + MID * 5;
    for (let row = 0; row < 2; row++) {
      const top = row === 0;
      const y0 = top ? BY + 1 : BY + 9, y1 = y0 + 2, barY = top ? BY + 4 : BY + 8;
      for (let i = 0; i < 7; i++) {
        const cx = BX + 1 + i * 5;
        if (i < 6) for (let y = y0; y <= y1; y++) this.set(cx + 4, y, T.WALL);
        if (i === MID) continue; // top: gate vestibule · bottom: block officer's station
        for (let x = cx; x < cx + 4; x++) this.set(x, barY, T.BARS);
        this.fill(cx, y0, 4, 3, T.CELLFLOOR);
        const cid = this.cells.length + 1;
        const d = this.door(cx + 1, barY, 'cell', true, { barred: true, label: `Cell ${cid}` });
        this.set(cx + 1, barY, T.CELLFLOOR);
        const bedY = top ? y0 : y1;
        this.obj('bunk', cx, top ? y0 : y1 - 1, 1, 2, true, { tag: `cell${cid}` });
        this.obj('toilet', cx + 3, top ? y0 : y1, 1, 1, true, { tag: `cell${cid}` });
        this.obj('desk', cx + 3, top ? y0 + 2 : y1 - 2, 1, 1, true, { tag: `cell${cid}`, label: 'Cell desk' });
        this.spot(`cell${cid}`, cx + 1, y0 + 1);
        this.cells.push({ id: cid, x: cx, y: y0, w: 4, h: 3, door: d, bed: { x: cx + 1, y: bedY }, block: id, top });
        this.rooms.push({ id: `cell${cid}`, name: `Cell ${cid}`, x: cx, y: y0, w: 4, h: 3, floor: T.CELLFLOOR, indoor: true, lightColor: '#ffd58a' });
        this.light(cx + 2, y0 + 1.5, 3, '#ffd58a', 0.8, { room: `cell${cid}`, kind: 'ceiling' });
      }
    }
    const cy = BY + 6; // corridor rows BY+5..BY+7
    for (let x = BX + 3; x < BX + 35; x += 6) this.light(x, cy + 0.5, 5, '#ffe9b8', 0.95, { room, kind: 'ceiling' });
    this.light(midX + 2, BY + 2, 4, '#ffe9b8', 0.9, { room, kind: 'ceiling' });
    this.light(midX + 2, BY + 10, 4, '#ffe9b8', 0.9, { room, kind: 'ceiling' });
    // TV at the outer end, the card corner at the other; the officer's desk faces the corridor from the middle bay
    const tvX = tvWest ? BX + 1 : BX + 34, cardsX = tvWest ? BX + 30 : BX + 5;
    this.obj('tv', tvX, cy - 1, 1, 1, true, { label: 'Block TV' });
    const deskX = tvWest ? midX + 2 : midX, cabX = tvWest ? midX : midX + 3;
    this.obj('desk', deskX, BY + 10, 2, 1, true, { label: `Block ${id} officer's desk`, tag: `desk${id}` });
    this.obj('cabinet', cabX, BY + 9, 1, 2, true, { label: 'Count board' });
    for (let x = BX + 2; x < BX + 34; x += 3) this.spot(`blockFloor${id}`, x, cy);
    const post = { x: deskX + (tvWest ? 0 : 1), y: BY + 9 };
    this.spot(`post${id}`, post.x, post.y);
    const gates = gateOff.map((o) => midX + o);
    for (const gx of gates) this.door(gx, BY, 'cell', true, { label: `Block ${id} gate`, barred: true, tag: `blockgate${id}` });
    const near = tvWest ? BX + 24 : BX + 11, far = tvWest ? BX + 8 : BX + 27;
    this.blocks[id] = {
      id, room, x0: BX, y0: BY, x1: BX + 35, y1: BY + 12, cy, gates, gateY: BY, walkGates: id === 'D' ? [47, 48] : gates, tvWest,
      tv: { x: tvX, y: cy - 1 }, cards: { x: cardsX, y: cy }, talkNear: { x: near, y: cy }, talkFar: { x: far, y: cy }, post,
    };
  }

  private decorateSouthBlocks() {
    const D = (k: string, x: number, y: number, w = 1, h = 1, e: Partial<Deco> = {}) => this.deco(k, x, y, w, h, e);
    const W = (k: string, x: number, y: number, w = 1, e: Partial<WallDeco> = {}) => this.wdeco(k, x, y, w, e);
    const PAINT = '#d9b44a', WHITE = '#e6e1d3';
    const TAGS: Record<string, [string, string]> = { B: ['♠', '#1d1f24'], C: ['DB9', '#e8812c'], D: ['||||', '#3e5b3a'] };
    for (const b of Object.values(this.blocks)) {
      if (!b) continue;
      const BX = b.x0, BY = b.y0, midX = BX + 16, gx = (b.gates[0] + b.gates[b.gates.length - 1]) / 2 + 0.5;
      for (const c of this.cells) {
        if (c.block !== b.id) continue;
        if (c.top) { W('poster', c.x + 1, BY, 1, { seed: c.id * 13 }); if (c.id % 2) W('calendar', c.x + 2, BY); else W('shelfsmall', c.x + 2, BY, 1, { seed: c.id }); }
        if (c.top) D('footlocker', c.x + 2, c.y, 1, 1, { seed: c.id }); else D('footlocker', c.x + 2, c.y + 2, 1, 1, { seed: c.id });
        D('stain', c.x + 1.4 + (c.id % 3) * 0.4, c.y + 1.6, 0.8, 0.6, { seed: c.id * 7 });
      }
      for (let i = 0; i < 6; i++) { const x = BX + 5 + i * 5; D('pillar', x, BY + 4); D('pillar', x, BY + 8); }
      D('line', 0, 0, 0, 0, { pts: [BX + 1.1, BY + 5.12, BX + 34.9, BY + 5.12], color: PAINT, size: 2.2 });
      D('line', 0, 0, 0, 0, { pts: [BX + 1.1, BY + 7.88, BX + 34.9, BY + 7.88], color: PAINT, size: 2.2 });
      D('text', gx, BY + 2.6, 0, 0, { text: `BLOCK ${b.id}`, color: WHITE, size: 11 });
      D('hatch', gx - 1.5, BY + 1, 3, 0.75, { color: PAINT });
      if (b.gates.includes(midX + 1) && b.gates.includes(midX + 2)) W('sign', midX + 3, BY, 1, { text: b.id, color: '#2e4652' }); // D: double gate, the clock takes the west slot
      else { W('sign', midX, BY, 1, { text: b.id, color: '#2e4652' }); W('sign', midX + 3, BY, 1, { text: b.id, color: '#2e4652' }); }
      D('rect', midX + 0.1, BY + 9.1, 3.8, 2.8, { color: 'rgba(40,50,70,0.10)' });
      // wear and clutter, offset per block so the three don't read as copies
      const s = b.id.charCodeAt(0);
      D('crack', BX + 8.5 + (s % 3) * 4, BY + 6.2, 2, 1, { seed: s }); D('stain', BX + 28 - (s % 4) * 2, BY + 6.3, 1.4, 0.8, { seed: s + 5 });
      D('puddle', BX + 14.6 + (s % 2) * 6, BY + 6.4, 1.2, 0.6, { seed: s + 2 });
      D('floordrain', BX + 25.5, BY + 6.5); D('cardcrate', b.cards.x + (b.tvWest ? 2 : -2), b.cy); D('trash', b.tvWest ? BX + 33 : BX + 2, BY + 7);
      // Wall decos paint on a wall's south face, and the south wall's south face is the outside of the building, so
      // everything meant for the men inside hangs on the north wall: the clock in the gate bay (beside the gate),
      // the crew's tag over a top-tier toilet. The count board is the cabinet at the officer's station.
      const freeX = [midX + 1, midX + 2].find((x) => !b.gates.includes(x));
      if (freeX !== undefined) W('clock', freeX, BY); else W('clock', midX, BY);
      W('camera', b.tvWest ? BX + 33 : BX + 2, b.y1);
      W('vent', BX + 10, b.y1); W('pipes', BX + 25, b.y1);
      D('text', midX + 2, BY + 11.2, 0, 0, { text: 'COUNT 06:00 · 21:30', color: WHITE, size: 6 });
      const [tg, tc] = TAGS[b.id]; W('tag', b.tvWest ? BX + 4 : BX + 29, BY, 1, { text: tg, color: tc });
      // the walk: the block letter painted where it leaves the yard
      for (const wx of b.walkGates) D('hatch', wx - 0.5, 62.3, 2, 0.5, { color: PAINT });
      const wc = (b.walkGates[0] + b.walkGates[b.walkGates.length - 1]) / 2 + 0.5;
      D('text', wc, 64.4, 0, 0, { text: b.id, color: PAINT, size: 12 });
      // gravel dead-zone behind each block
      D('gravel', BX, b.y1 + 1, 36, 1);
    }
    D('line', 0, 0, 0, 0, { pts: [47.5, 66, 47.5, 79], color: PAINT, size: 1.4, dash: true }); // the spine's centre line
    D('gravel', 9, 79, 21, 1); D('gravel', 66, 79, 21, 1);
  }

  build() {
    this.fill(0, 0, MAP_W, MAP_H, T.WATER);
    // --- island ---
    for (let y = 0; y < MAP_H; y++) for (let x = 0; x < MAP_W; x++) {
      const nx = (x - 48) / 49, ny = (y - 38) / (y > 38 ? 40 + SOUTH_SHIFT : 40); // the south half stretched for the south blocks
      const wob = Math.sin(x * 0.37) * 0.03 + Math.cos(y * 0.41) * 0.03 + Math.sin((x + y) * 0.17) * 0.025;
      const d = Math.pow(Math.abs(nx), 4) + Math.pow(Math.abs(ny), 4);
      if (d < 0.86 + wob) this.set(x, y, T.GRASS);
      else if (d < 1.0 + wob) this.set(x, y, T.SAND);
    }
    // rocks dotted along the shore
    const rocks = [[3, 20], [4, 21], [91, 15], [92, 16], [90, 60], [5, 62], [6, 63], [30, 73 + SOUTH_SHIFT], [60, 74 + SOUTH_SHIFT], [88, 70 + SOUTH_SHIFT]];
    for (const [x, y] of rocks) this.set(x, y, T.ROCK);

    // --- perimeter wall (8..87, 7..94; the south wall moved from y 66 to 94 for Blocks B, C and D) ---
    this.rect(PERIM.x0, PERIM.y0, PERIM.x1 - PERIM.x0 + 1, PERIM.y1 - PERIM.y0 + 1, T.PERIMETER);
    this.fill(PERIM.x0 + 1, PERIM.y0 + 1, PERIM.x1 - PERIM.x0 - 1, PERIM.y1 - PERIM.y0 - 1, T.GRASS);
    this.outdoorZone('nml', 'No Man\'s Land', PERIM.x0 + 1, PERIM.y0 + 1, PERIM.x1 - PERIM.x0 - 1, PERIM.y1 - PERIM.y0 - 1, true);

    // roads & dock outside
    this.fill(88, 33, 4, 2, T.ROAD);
    const S = SOUTH_SHIFT;
    for (let y = 33; y < 72 + S; y++) { this.set(90, y, T.ROAD); this.set(91, y, T.ROAD); }
    this.fill(70, 72 + S, 22, 2, T.ROAD);
    this.fill(70, 74 + S, 8, 6, T.DOCK);
    this.fill(2, 46, 6, 2, T.ROAD);
    for (let y = 46; y < 75 + S; y++) { this.set(2, y, T.ROAD); this.set(3, y, T.ROAD); }
    this.fill(2, 74 + S, 68, 2, T.ROAD);
    this.obj('boat', 78, 76 + S, 4, 2, true, { label: 'Ferry' });
    this.outdoorZone('outside', 'Outside the Walls', 0, 0, MAP_W, MAP_H, false);

    // --- main building ---
    // Cell block A (walls 12..43, 10..22)
    this.room('cellblock', 'Cell Block A', 12, 10, 43, 22, T.CONCRETE, { lightColor: '#ffe9b8' });
    // cells
    for (let row = 0; row < 2; row++) {
      for (let i = 0; i < 6; i++) {
        const cx = 13 + i * 5;
        const top = row === 0;
        if (!top && i === 5) continue; // stairwell to the hallway
        const y0 = top ? 11 : 19, y1 = top ? 13 : 21;
        // cell walls
        for (let y = y0; y <= y1; y++) { this.set(cx + 4, y, T.WALL); }
        const barY = top ? 14 : 18;
        for (let x = cx; x < cx + 4; x++) this.set(x, barY, T.BARS);
        if (i === 5) for (let y = y0; y <= y1; y++) this.set(cx + 4, y, T.WALL);
        this.fill(cx, y0, 4, 3, T.CELLFLOOR);
        const id = this.cells.length + 1;
        const d = this.door(cx + 1, barY, 'cell', true, { barred: true, label: `Cell ${id}` });
        this.set(cx + 1, barY, T.CELLFLOOR);
        const bedY = top ? y0 : y1;
        this.obj('bunk', cx, top ? y0 : y1 - 1, 1, 2, true, { tag: `cell${id}` });
        this.obj('toilet', cx + 3, top ? y0 : y1, 1, 1, true, { tag: `cell${id}` });
        this.obj('desk', cx + 3, top ? y0 + 2 : y1 - 2, 1, 1, true, { tag: `cell${id}`, label: 'Cell desk' });
        this.spot(`cell${id}`, cx + 1, y0 + 1);
        this.cells.push({ id, x: cx, y: y0, w: 4, h: 3, door: d, bed: { x: cx + 1, y: bedY }, block: 'A', top });
        this.rooms.push({ id: `cell${id}`, name: `Cell ${id}`, x: cx, y: y0, w: 4, h: 3, floor: T.CELLFLOOR, indoor: true, lightColor: '#ffd58a' });
        this.light(cx + 2, y0 + 1.5, 3, '#ffd58a', 0.8, { room: `cell${id}`, kind: 'ceiling' });
      }
    }
    // corridor lights
    for (let x = 15; x < 43; x += 6) this.light(x, 16.5, 5, '#ffe9b8', 0.95, { room: 'cellblock', kind: 'ceiling' });
    this.obj('tv', 42, 15, 1, 1, true, { label: 'Block TV' });
    for (let x = 14; x < 42; x += 3) this.spot('blockFloor', x, 16);

    // Canteen 43..60, kitchen 60..68
    this.room('canteen', 'Canteen', 43, 10, 60, 22, T.TILEFLOOR, { lightColor: '#fff3d6' });
    for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) {
      const tx = 45 + c * 4, ty = 12 + r * 3;
      this.obj('table', tx, ty, 3, 1, true);
      for (let k = 0; k < 3; k++) { this.spot('canteenSeat', tx + k, ty - 1); this.spot('canteenSeat', tx + k, ty + 1); }
    }
    this.obj('counter', 58, 12, 1, 7, true, { label: 'Serving counter' });
    for (let y = 12; y < 19; y++) this.spot('servingLine', 57, y);
    this.light(47, 13, 5, '#fff3d6', 1, { room: 'canteen', kind: 'ceiling' });
    this.light(54, 13, 5, '#fff3d6', 1, { room: 'canteen', kind: 'ceiling' });
    this.light(47, 19, 5, '#fff3d6', 1, { room: 'canteen', kind: 'ceiling' });
    this.light(54, 19, 5, '#fff3d6', 1, { room: 'canteen', kind: 'ceiling' });

    this.room('kitchen', 'Kitchen', 60, 10, 68, 22, T.TILEFLOOR, { lightColor: '#e8fbff', restricted: false });
    this.obj('stove', 61, 11, 2, 1, true, { label: 'Stove' });
    this.obj('stove', 64, 11, 2, 1, true, { label: 'Stove' });
    this.obj('counter', 67, 12, 1, 6, true, { label: 'Prep counter' });
    this.obj('counter', 62, 15, 3, 1, true, { label: 'Prep table' });
    this.obj('crate', 61, 20, 1, 1, true, { label: 'Food crate' });
    this.obj('barrel', 66, 20, 1, 1, true, { label: 'Waste bin' });
    for (const p of [[62, 13], [65, 13], [63, 17], [66, 18]]) this.spot('job_kitchen', p[0], p[1]);
    this.light(64, 14, 5, '#e8fbff', 1, { room: 'kitchen', kind: 'ceiling' });
    this.light(64, 19, 4, '#e8fbff', 0.9, { room: 'kitchen', kind: 'ceiling' });
    this.door(60, 15, 'staff', false, { tag: 'kitchenDoor' });

    // Admin: guard room 68..75, warden office 75..83
    this.room('guardroom', 'Guard Room', 68, 10, 75, 22, T.CONCRETE, { lightColor: '#e4f0ff', restricted: true });
    this.obj('locker', 69, 11, 1, 1, true, { label: 'Guard locker', tag: 'uniformLocker' });
    this.obj('locker', 70, 11, 1, 1, true, { label: 'Guard locker' });
    this.obj('locker', 71, 11, 1, 1, true, { label: 'Guard locker', tag: 'keyLocker' });
    this.obj('table', 71, 16, 2, 2, true, { label: 'Break table' });
    this.obj('tv', 74, 11, 1, 1, true, { label: 'CCTV monitors', tag: 'cctv' });
    this.obj('desk', 73, 19, 2, 1, true, { label: 'Duty desk', tag: 'dutyDesk' });
    this.spot('guardBreak', 70, 16); this.spot('guardBreak', 73, 16); this.spot('guardBreak', 70, 18);
    this.light(71, 14, 5, '#e4f0ff', 1, { room: 'guardroom', kind: 'ceiling' });
    this.light(71, 19, 4, '#e4f0ff', 0.9, { room: 'guardroom', kind: 'ceiling' });

    this.room('warden', 'Warden\'s Office', 75, 10, 83, 22, T.CARPET, { lightColor: '#ffd9a0', restricted: true });
    this.obj('desk', 78, 13, 3, 1, true, { label: 'Warden\'s desk', tag: 'wardenDesk' });
    this.obj('chair', 79, 12, 1, 1, false);
    this.obj('safe', 82, 11, 1, 1, true, { label: 'Wall safe', tag: 'safe' });
    this.obj('shelf', 76, 11, 2, 1, true, { label: 'Bookshelf' });
    this.obj('cabinet', 76, 19, 1, 2, true, { label: 'Filing cabinet', tag: 'files' });
    this.obj('plant', 82, 21, 1, 1, true);
    this.obj('plant', 76, 15, 1, 1, true);
    this.light(79, 15, 5, '#ffd9a0', 0.9, { room: 'warden', kind: 'lamp' });
    this.light(79, 20, 4, '#ffd9a0', 0.7, { room: 'warden', kind: 'ceiling' });
    this.door(75, 17, 'admin', false, { label: 'Warden\'s Office' });

    // Hallway 12..83, 22..26
    this.room('hall', 'Main Hallway', 12, 22, 83, 26, T.CONCRETE, { lightColor: '#fff0cc' });
    for (let x = 15; x < 83; x += 7) this.light(x, 24, 4.5, '#fff0cc', 0.9, { room: 'hall', kind: 'ceiling' });
    this.door(40, 22, 'cell', true, { label: 'Block A gate', barred: true, tag: 'blockgate' });
    this.door(52, 22, 'none', true, { label: 'Canteen' });
    this.door(64, 22, 'staff', true, { label: 'Kitchen', tag: 'kitchenDoor' });
    this.door(71, 22, 'staff', true, { label: 'Guard Room' });

    // Row B
    this.room('laundry', 'Laundry', 12, 26, 22, 42, T.TILEFLOOR, { lightColor: '#eaf6ff' });
    for (let y = 28; y < 40; y += 3) { this.obj('washer', 13, y, 1, 1, true, { label: 'Washer' }); this.obj('dryer', 21, y, 1, 1, true, { label: 'Dryer' }); }
    this.obj('table', 16, 30, 3, 2, true, { label: 'Folding table' });
    this.obj('cart', 17, 36, 1, 1, true, { label: 'Laundry cart', tag: 'laundryCart' });
    this.obj('crate', 16, 40, 1, 1, true, { label: 'Guard uniforms basket', tag: 'uniformBasket' });
    for (const p of [[14, 29], [14, 35], [20, 32], [15, 33], [19, 38]]) this.spot('job_laundry', p[0], p[1]);
    this.light(17, 30, 5, '#eaf6ff', 1, { room: 'laundry', kind: 'ceiling' });
    this.light(17, 38, 5, '#eaf6ff', 1, { room: 'laundry', kind: 'ceiling' });
    this.door(17, 26, 'none', true, { label: 'Laundry' });
    this.door(17, 42, 'staff', true, { label: 'Loading bay', tag: 'loadingDoor' });

    this.room('workshop', 'Workshop', 22, 26, 34, 42, T.CONCRETE, { lightColor: '#fff6dd' });
    this.obj('workbench', 24, 29, 3, 1, true, { label: 'Workbench', tag: 'bench' });
    this.obj('workbench', 29, 29, 3, 1, true, { label: 'Workbench', tag: 'bench' });
    this.obj('workbench', 24, 34, 3, 1, true, { label: 'Workbench', tag: 'bench' });
    this.obj('workbench', 29, 34, 3, 1, true, { label: 'Workbench', tag: 'bench' });
    this.obj('shelf', 23, 40, 4, 1, true, { label: 'Tool rack', tag: 'toolrack' });
    this.obj('crate', 32, 40, 1, 1, true, { label: 'Scrap bin', tag: 'scrap' });
    for (const p of [[25, 30], [30, 30], [25, 35], [30, 35]]) this.spot('job_workshop', p[0], p[1]);
    this.light(28, 31, 6, '#fff6dd', 1, { room: 'workshop', kind: 'ceiling' });
    this.light(28, 38, 5, '#fff6dd', 0.9, { room: 'workshop', kind: 'ceiling' });
    this.door(28, 26, 'none', true, { label: 'Workshop' });

    this.room('library', 'Library', 34, 26, 44, 42, T.WOOD, { lightColor: '#ffdca8' });
    for (let y = 28; y < 40; y += 3) this.obj('shelf', 35, y, 3, 1, true, { label: 'Bookshelf' });
    this.obj('shelf', 43, 28, 1, 4, true, { label: 'Old archive', tag: 'archive' });
    this.obj('desk', 40, 36, 2, 1, true, { label: 'Librarian desk', tag: 'libdesk' });
    this.obj('table', 40, 30, 2, 2, true, { label: 'Reading table' });
    this.spot('library', 39, 31); this.spot('library', 42, 31); this.spot('library', 41, 33);
    this.light(39, 31, 5, '#ffdca8', 0.95, { room: 'library', kind: 'lamp' });
    this.light(40, 38, 4, '#ffdca8', 0.85, { room: 'library', kind: 'lamp' });
    this.door(39, 26, 'none', true, { label: 'Library' });

    this.room('infirmary', 'Infirmary', 44, 26, 54, 42, T.LINO, { lightColor: '#f0fbff' });
    for (let y = 28; y < 40; y += 4) this.obj('medbed', 45, y, 2, 1, true, { label: 'Infirmary bed', tag: 'medbed' });
    this.obj('cabinet', 53, 28, 1, 2, true, { label: 'Medicine cabinet', tag: 'medcab' });
    this.obj('desk', 50, 37, 2, 1, true, { label: 'Nurse station' });
    this.light(49, 31, 5, '#f0fbff', 1, { room: 'infirmary', kind: 'ceiling' });
    this.light(49, 38, 5, '#f0fbff', 1, { room: 'infirmary', kind: 'ceiling' });
    this.door(49, 26, 'none', true, { label: 'Infirmary' });

    this.room('yardway', 'Yard Corridor', 54, 26, 57, 42, T.CONCRETE, { lightColor: '#fff0cc' });
    this.light(55.5, 34, 4, '#fff0cc', 0.8, { room: 'yardway', kind: 'ceiling' });
    this.door(55, 26, 'none', true);
    this.door(55, 42, 'yard', true, { label: 'Yard door', tag: 'yarddoor' });

    this.room('showers', 'Showers', 57, 26, 64, 42, T.TILEFLOOR, { lightColor: '#e6f4ff' });
    for (let y = 28; y < 41; y += 2) { this.obj('shower', 63, y, 1, 1, false, { label: 'Shower' }); this.spot('shower', 62, y); }
    this.obj('bench', 59, 30, 1, 4, true);
    this.light(60, 33, 6, '#e6f4ff', 0.85, { room: 'showers', kind: 'ceiling' });
    this.door(60, 26, 'none', true, { label: 'Showers' });

    this.room('solitary', 'Solitary', 64, 26, 71, 42, T.CONCRETE, { lightColor: '#c8d0ff', restricted: true });
    for (let i = 0; i < 3; i++) {
      const y = 28 + i * 5;
      this.fill(65, y + 3, 6, 1, T.WALL);
      this.obj('bed', 69, y, 1, 2, true, { tag: 'solbed' });
      this.spot('solitary', 68, y + 1);
    }
    this.light(67, 34, 3, '#c8d0ff', 0.5, { room: 'solitary', kind: 'ceiling', flicker: 1 });
    this.door(67, 26, 'solitary', true, { label: 'Solitary' });

    this.room('visitation', 'Visitation & Intake', 71, 26, 78, 42, T.TILEFLOOR, { lightColor: '#fff3e0', restricted: true });
    this.obj('table', 73, 30, 1, 6, true, { label: 'Visitation booths' });
    this.obj('phone', 74, 38, 1, 1, true, { label: 'Phone', tag: 'phone' });
    this.obj('mailbox', 76, 28, 1, 1, true, { label: 'Outgoing mail', tag: 'mail' });
    this.light(74, 32, 5, '#fff3e0', 0.95, { room: 'visitation', kind: 'ceiling' });
    this.door(74, 26, 'staff', true, { label: 'Intake' });
    this.room('storage', 'Evidence Storage', 78, 26, 83, 42, T.CONCRETE, { lightColor: '#e0e0e0', restricted: true });
    this.obj('shelf', 79, 28, 3, 1, true, { label: 'Confiscated goods', tag: 'evidence' });
    this.obj('shelf', 79, 32, 3, 1, true, { label: 'Confiscated goods', tag: 'evidence' });
    this.light(80, 35, 4, '#e0e0e0', 0.7, { room: 'storage', kind: 'ceiling' });
    this.door(80, 26, 'admin', true, { label: 'Evidence' });
    // exit from intake to east grounds
    this.door(78, 37, 'staff', false, { label: 'Staff exit' });
    this.door(83, 33, 'staff', false, { label: 'East exit' });

    // --- yard (fenced 22..83, 42..62) ---
    this.fill(23, 43, 60, 19, T.GRASS);
    this.rect(22, 42, 62, 21, T.FENCE);
    this.fill(22, 42, 62, 1, T.WALL); // building wall as the yard's top edge
    this.set(55, 42, T.CONCRETE);
    this.outdoorZone('yard', 'Exercise Yard', 23, 43, 60, 19);
    this.fill(60, 46, 16, 9, T.COURT);
    this.obj('hoop', 60, 50, 1, 1, true); this.obj('hoop', 75, 50, 1, 1, true);
    for (let x = 26; x < 34; x += 2) { this.obj('weights', x, 46, 1, 2, true, { label: 'Weight bench', tag: 'weights' }); this.spot('weights', x, 48); }
    this.obj('pullup', 34, 46, 1, 1, true, { label: 'Pull-up bar', tag: 'weights' }); this.spot('weights', 34, 47);
    // running track
    for (let x = 38; x <= 56; x++) { this.set(x, 45, T.DIRT); this.set(x, 59, T.DIRT); }
    for (let y = 45; y <= 59; y++) { this.set(38, y, T.DIRT); this.set(56, y, T.DIRT); }
    for (let x = 38; x <= 56; x += 3) { this.spot('track', x, 45); this.spot('track', x, 59); }
    for (let y = 48; y <= 56; y += 3) { this.spot('track', 38, y); this.spot('track', 56, y); }
    this.fill(25, 54, 8, 5, T.DIRT);
    this.obj('garden', 25, 55, 8, 3, false, { label: 'Vegetable garden', tag: 'garden' });
    this.obj('bench', 44, 50, 4, 1, true); this.obj('bench', 44, 54, 4, 1, true);
    this.fill(55, 43, 2, 2, T.ASPHALT);
    this.set(41, 60, T.DRAIN);
    this.obj('drain', 41, 60, 1, 1, false, { label: 'Storm drain grate', tag: 'drain' });
    this.room('shed', 'Maintenance Shed', 76, 55, 82, 61, T.CONCRETE, { lightColor: '#ffeec8', restricted: true });
    this.obj('shelf', 77, 56, 3, 1, true, { label: 'Tool shelf', tag: 'shedtools' });
    this.obj('crate', 81, 59, 1, 1, true, { label: 'Supply crate', tag: 'shedcrate' });
    this.door(78, 55, 'staff', true, { label: 'Shed' });
    for (const p of [[45, 49], [47, 53], [66, 50], [70, 52], [30, 52], [50, 57]]) this.spot('yard', p[0], p[1]);
    this.door(40, 62, 'staff', true, { label: 'Yard gate', tag: 'yardgate' });

    this.buildSouthBlocks();

    // loading bay (west, inside perimeter)
    this.fill(9, 43, 13, 12, T.ASPHALT);
    this.outdoorZone('loading', 'Loading Bay', 9, 43, 13, 12, true);
    this.door(8, 46, 'gate', false, { label: 'Delivery gate', tag: 'westgate' });
    this.door(8, 47, 'gate', false, { label: 'Delivery gate', tag: 'westgate' });
    this.spot('truck', 12, 46);
    // main gate (east)
    this.door(87, 33, 'gate', false, { label: 'Main gate', tag: 'maingate' });
    this.door(87, 34, 'gate', false, { label: 'Main gate', tag: 'maingate' });
    this.fill(84, 33, 3, 2, T.ROAD);

    // guard towers
    for (const [x, y] of [[9, 8], [85, 8], [9, 64], [85, 64]]) this.obj('tower', x, y, 2, 2, true, { label: 'Guard tower' });
    // the two old south-corner towers now stand mid-wall; two new ones hold the new south corners
    for (const [x, y] of [[9, 92], [85, 92]]) this.obj('tower', x, y, 2, 2, true, { label: 'Guard tower' });
    // floodlights on poles
    for (const [x, y] of [[30, 44], [50, 44], [70, 44], [30, 61], [50, 61], [70, 61], [15, 44], [85, 30], [10, 30], [48, 9], [20, 9], [76, 9], [86, 50]]) {
      this.obj('lamppost', x, y, 1, 1, true);
      this.light(x + 0.5, y + 0.5, 7, '#ffefc4', 1, { kind: 'flood' });
    }
    // outside lamps
    this.light(89.5, 34, 5, '#ffd37a', 0.9, { kind: 'lamp' });
    this.light(73, 73 + SOUTH_SHIFT, 6, '#ffd37a', 0.9, { kind: 'lamp' });

    // dig spot: player's cell (cell 3) under the bunk — the old drain beneath
    const pc = this.cells[2];
    this.digSpot = { x: pc.x, y: pc.y + 1 };

    // index rooms
    for (let i = 0; i < this.rooms.length; i++) {
      const r = this.rooms[i];
      for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) {
        const k = y * MAP_W + x;
        const cur = this.roomAt[k];
        // smaller (more specific) rooms win
        if (cur < 0 || this.rooms[cur].w * this.rooms[cur].h > r.w * r.h) this.roomAt[k] = i;
      }
    }
    this.decorate();
    this.decorateSouthBlocks();
    // doors belong to the room below/right of them for lighting purposes
    for (const d of this.doors) {
      const k = d.y * MAP_W + d.x;
      // (No Man's Land covers the whole compound, so a doorway used to count as restricted ground)
      if (this.roomAt[k] < 0 || this.rooms[this.roomAt[k]].id === 'nml') this.roomAt[k] = this.roomAt[(d.horizontal ? d.y + 1 : d.y) * MAP_W + (d.horizontal ? d.x : d.x + 1)];
    }
    return this;
  }
}
