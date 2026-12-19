import type { Appearance } from '../render/people';

export type Kind = 'player' | 'inmate' | 'guard' | 'staff';
export type GuardState = 'patrol' | 'investigate' | 'chase' | 'escort' | 'post' | 'break' | 'search';

export interface Person {
  id: number; key?: string; name: string; nick?: string; kind: Kind; ap: Appearance;
  x: number; y: number; dir: number; walk: number; moving: boolean; speed: number; run?: boolean;
  path: { x: number; y: number }[]; goal?: { x: number; y: number }; goalTag?: string; repath: number;
  cell?: number; job?: string; hp: number; ko: number; sleeping: boolean;
  activity?: string; idle: number; bark?: string; barkT: number; flash: number;
  // guards
  gstate?: GuardState; alert: number; seesPlayer: boolean; lastSeen?: { x: number; y: number }; lostT: number;
  route?: { x: number; y: number }[]; routeI: number; flashlight?: boolean; post?: { x: number; y: number };
  // social
  rel: number; hostile?: boolean; attackCd: number; talkCd: number; carry?: boolean; hidden?: boolean;
  stuck: number; lastX: number; lastY: number;
  /** set by Population.kill(): the body stays down until the stretcher takes it */
  dead?: boolean;
  /** label of the timed action the player is performing (valid while game.busyT > 0) */
  act?: string;
  /** render-side animation state (owned by render/people.ts) */
  anim?: Anim;
}

/** Visual-only animation state, updated each frame by the renderer. Never serialized. */
export interface Anim {
  face: number; fdir: number; spd: number; px: number; py: number; phase: number;
  punchT: number; punchSide: number; prevCd: number;
  hitT: number; prevFlash: number; ox: number; oy: number; freeze: number;
  koT: number; riseT: number; wasKo: boolean; koSide: number;
  act: string; actT: number; actK: number; actDir: number | null;
  radioT: number; prevG?: string; alertDisp: number; popT: number;
  fidget: number; fidgetT: number; idleT: number;
  barkAge: number; prevBark?: string;
  bed: { x: number; y: number; w: number; h: number; upper: boolean } | null;
  hx: number; hy: number;
}

let NEXT = 1;
export function makePerson(p: Partial<Person> & { name: string; kind: Kind; ap: Appearance; x: number; y: number }): Person {
  return {
    id: NEXT++, dir: Math.PI / 2, walk: 0, moving: false, speed: 70, path: [], repath: 0, hp: 100, ko: 0, sleeping: false,
    idle: 0, barkT: 0, flash: 0, alert: 0, seesPlayer: false, lostT: 0, routeI: 0, rel: 0, attackCd: 0, talkCd: 0,
    stuck: 0, lastX: p.x, lastY: p.y, ...p,
  };
}
