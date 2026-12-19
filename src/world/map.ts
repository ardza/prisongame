// Greywater Penitentiary — world layout.
export const TILE = 32;
export const MAP_W = 96;
export const MAP_H = 80;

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

export interface Light { x: number; y: number; r: number; color: string; intensity: number; room?: string; flicker?: number; kind?: 'ceiling' | 'lamp' | 'flood' | 'window' }

export class WorldMap {
  tiles = new Uint8Array(MAP_W * MAP_H);
  roomAt = new Int16Array(MAP_W * MAP_H).fill(-1);
  rooms: Room[] = [];
  doors: Door[] = [];
  objs: Obj[] = [];
  lights: Light[] = [];
  objGrid: (Obj | null)[] = new Array(MAP_W * MAP_H).fill(null);
  cells: { id: number; x: number; y: number; w: number; h: number; door: Door; bed: { x: number; y: number } }[] = [];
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

  build() {
    this.fill(0, 0, MAP_W, MAP_H, T.WATER);
    // --- island ---
    for (let y = 0; y < MAP_H; y++) for (let x = 0; x < MAP_W; x++) {
      const nx = (x - 48) / 49, ny = (y - 38) / 40;
      const wob = Math.sin(x * 0.37) * 0.03 + Math.cos(y * 0.41) * 0.03 + Math.sin((x + y) * 0.17) * 0.025;
      const d = Math.pow(Math.abs(nx), 4) + Math.pow(Math.abs(ny), 4);
      if (d < 0.86 + wob) this.set(x, y, T.GRASS);
      else if (d < 1.0 + wob) this.set(x, y, T.SAND);
    }
    // rocks dotted along the shore
    const rocks = [[3, 20], [4, 21], [91, 15], [92, 16], [90, 60], [5, 62], [6, 63], [30, 73], [60, 74], [88, 70]];
    for (const [x, y] of rocks) this.set(x, y, T.ROCK);

    // --- perimeter wall (8..87, 7..66) ---
    this.rect(8, 7, 80, 60, T.PERIMETER);
    this.fill(9, 8, 78, 58, T.GRASS);
    this.outdoorZone('nml', 'No Man\'s Land', 9, 8, 78, 58, true);

    // roads & dock outside
    this.fill(88, 33, 4, 2, T.ROAD);
    for (let y = 33; y < 72; y++) { this.set(90, y, T.ROAD); this.set(91, y, T.ROAD); }
    this.fill(70, 72, 22, 2, T.ROAD);
    this.fill(70, 74, 8, 6, T.DOCK);
    this.fill(2, 46, 6, 2, T.ROAD);
    for (let y = 46; y < 75; y++) { this.set(2, y, T.ROAD); this.set(3, y, T.ROAD); }
    this.fill(2, 74, 68, 2, T.ROAD);
    this.obj('boat', 78, 76, 4, 2, true, { label: 'Ferry' });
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
        this.cells.push({ id, x: cx, y: y0, w: 4, h: 3, door: d, bed: { x: cx + 1, y: bedY } });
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
    // floodlights on poles
    for (const [x, y] of [[30, 44], [50, 44], [70, 44], [30, 61], [50, 61], [70, 61], [15, 44], [85, 30], [10, 30], [48, 9], [20, 9], [76, 9], [86, 50]]) {
      this.obj('lamppost', x, y, 1, 1, true);
      this.light(x + 0.5, y + 0.5, 7, '#ffefc4', 1, { kind: 'flood' });
    }
    // outside lamps
    this.light(89.5, 34, 5, '#ffd37a', 0.9, { kind: 'lamp' });
    this.light(73, 73, 6, '#ffd37a', 0.9, { kind: 'lamp' });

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
    // doors belong to the room below/right of them for lighting purposes
    for (const d of this.doors) {
      const k = d.y * MAP_W + d.x;
      if (this.roomAt[k] < 0) this.roomAt[k] = this.roomAt[(d.horizontal ? d.y + 1 : d.y) * MAP_W + (d.horizontal ? d.x : d.x + 1)];
    }
    return this;
  }
}
