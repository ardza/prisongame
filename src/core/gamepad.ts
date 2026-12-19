/**
 * Gamepad layer over the standard Gamepad API.
 * Polled once per animation frame; tracks the most recently used pad, hot-plugging,
 * edge-triggered presses, radial deadzones and rumble. Button indices follow the W3C
 * "standard" mapping, which Chromium/Electron gives the DualSense over USB and Bluetooth.
 */

export const B = {
  SOUTH: 0, EAST: 1, WEST: 2, NORTH: 3, // ✕ ○ □ △  /  A B X Y
  L1: 4, R1: 5, L2: 6, R2: 7,
  SELECT: 8, START: 9, // Create / Options  ·  View / Menu
  L3: 10, R3: 11,
  UP: 12, DOWN: 13, LEFT: 14, RIGHT: 15,
  HOME: 16, TOUCHPAD: 17,
} as const;

export type PadFamily = 'ps' | 'xbox';
export interface Stick { x: number; y: number; mag: number }

export interface PadOptions { deadzone: number; rumble: boolean }

/** Sony vendor id or a PlayStation product name in the id string. */
export function familyOf(id: string): PadFamily {
  if (/xbox|xinput|045e/i.test(id)) return 'xbox'; // "Xbox Wireless Controller" also says "Wireless Controller"
  return /054c|dualsense|dualshock|wireless controller|playstation|sony/i.test(id) ? 'ps' : 'xbox';
}

/** Radial deadzone + gentle response curve. Returns a vector of length 0..1. */
export function radial(x: number, y: number, dz: number, curve = 1.35): Stick {
  const m = Math.hypot(x, y);
  if (m <= dz) return { x: 0, y: 0, mag: 0 };
  const n = Math.min(1, (m - dz) / (1 - dz));
  const c = Math.pow(n, curve);
  return { x: (x / m) * c, y: (y / m) * c, mag: c };
}

const TRIGGER_ON = 0.35;
const N_BUTTONS = 18;

export class Gamepads {
  opts: PadOptions = { deadzone: 0.15, rumble: true };
  /** index of the pad we listen to (most recently active) */
  index = -1;
  id = '';
  family: PadFamily = 'ps';
  connected = false;
  /** true on the frame the active pad went away */
  lostThisFrame = false;
  gainedThisFrame = false;
  /** any button or stick moved this frame (for "last used device" switching) */
  activity = false;

  private held: boolean[] = new Array(N_BUTTONS).fill(false);
  private prev: boolean[] = new Array(N_BUTTONS).fill(false);
  /** buttons held when swallow() was called are ignored until released */
  private swallowed: boolean[] = new Array(N_BUTTONS).fill(false);
  private values: number[] = new Array(N_BUTTONS).fill(0);
  left: Stick = { x: 0, y: 0, mag: 0 };
  right: Stick = { x: 0, y: 0, mag: 0 };
  private lastStamp: number[] = [];

  constructor() {
    window.addEventListener('gamepadconnected', (e) => { if (this.index < 0) this.adopt((e as GamepadEvent).gamepad); });
    window.addEventListener('gamepaddisconnected', (e) => { if ((e as GamepadEvent).gamepad.index === this.index) this.drop(); });
  }

  private list(): (Gamepad | null)[] {
    try { return navigator.getGamepads ? Array.from(navigator.getGamepads()) : []; } catch { return []; }
  }

  private adopt(p: Gamepad) {
    const was = this.connected;
    this.index = p.index; this.id = p.id; this.family = familyOf(p.id); this.connected = true;
    if (!was) this.gainedThisFrame = true;
    // whatever is held while (re)connecting should not fire
    this.swallow();
  }
  private drop() {
    if (this.connected) this.lostThisFrame = true;
    this.index = -1; this.connected = false;
    this.held.fill(false); this.prev.fill(false); this.values.fill(0);
    this.left = { x: 0, y: 0, mag: 0 }; this.right = { x: 0, y: 0, mag: 0 };
  }

  pad(): Gamepad | null { return this.index >= 0 ? this.list()[this.index] || null : null; }

  poll() {
    this.lostThisFrame = false; this.gainedThisFrame = false; this.activity = false;
    const pads = this.list();
    // switch to whichever connected pad was touched most recently
    for (const p of pads) {
      if (!p || !p.connected) continue;
      const busy = p.buttons.some((b) => b.pressed) || p.axes.some((a) => Math.abs(a) > 0.5);
      if (p.index !== this.index && (busy || this.index < 0) && p.timestamp !== this.lastStamp[p.index]) this.adopt(p);
      this.lastStamp[p.index] = p.timestamp;
    }
    const p = this.index >= 0 ? pads[this.index] : null;
    if (this.index >= 0 && (!p || !p.connected)) { this.drop(); return; }
    if (!p) return;
    if (p.id !== this.id) { this.id = p.id; this.family = familyOf(p.id); }
    for (let i = 0; i < N_BUTTONS; i++) {
      this.prev[i] = this.held[i];
      const b = p.buttons[i];
      const v = b ? b.value : 0;
      const on = !!b && (i === B.L2 || i === B.R2 ? v > TRIGGER_ON : b.pressed || v > 0.5);
      this.values[i] = v;
      this.held[i] = on;
      if (!on) this.swallowed[i] = false;
      if (on !== this.prev[i]) this.activity = true;
    }
    const dz = this.opts.deadzone;
    this.left = radial(p.axes[0] || 0, p.axes[1] || 0, dz);
    this.right = radial(p.axes[2] || 0, p.axes[3] || 0, dz);
    if (this.left.mag > 0.25 || this.right.mag > 0.25 || this.values[B.L2] > 0.2 || this.values[B.R2] > 0.2) this.activity = true;
  }

  /** held (and not swallowed) */
  down(i: number) { return this.held[i] && !this.swallowed[i]; }
  /** pressed this frame (edge) */
  hit(i: number) { return this.held[i] && !this.prev[i] && !this.swallowed[i]; }
  value(i: number) { return this.values[i]; }
  anyDown() { return this.held.some((h, i) => h && !this.swallowed[i]); }
  /** Ignore everything currently held until it is released (stops presses leaking across UI/game). */
  swallow() { for (let i = 0; i < N_BUTTONS; i++) this.swallowed[i] = this.held[i]; }

  /** dual-rumble with feature detection; strong = low-frequency motor, weak = high-frequency. */
  rumble(strong: number, weak: number, ms: number) {
    if (!this.opts.rumble) return;
    const p = this.pad() as any;
    const act = p?.vibrationActuator;
    if (!act) return;
    try {
      const r = act.playEffect ? act.playEffect('dual-rumble', { startDelay: 0, duration: ms, strongMagnitude: Math.min(1, strong), weakMagnitude: Math.min(1, weak) })
        : act.pulse ? act.pulse(Math.max(strong, weak), ms) : null;
      if (r && typeof r.catch === 'function') r.catch(() => {});
    } catch { /* unsupported */ }
  }
}

export const pads = new Gamepads();
