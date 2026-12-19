/**
 * Greywater audio mixer: owns the one AudioContext the whole game shares.
 *
 * Signal flow
 *     sfx bus  (UI sounds from sfx.ts, world one-shots) ───────────────┐
 *     music bus     → duck ──┤                                           ├─ master → safety limiter → speakers
 *     ambience bus  → duck ──┘                                           │
 *
 * STABLE API (used by sfx.ts, src/audio/music.ts, src/audio/ambience.ts and
 * src/audio/world.ts; keep these signatures):
 *
 *   mixer.ctx(): AudioContext | null
 *       The shared context, or null until audio is unlocked (first user
 *       gesture in a browser; immediately in Electron). Check for null and
 *       skip the sound if so.
 *
 *   mixer.bus(name: 'sfx' | 'ambience' | 'music'): GainNode | null
 *       Connect sources here. The bus gain is the player's volume slider for
 *       that bus (times Master); do not change it yourself.
 *
 *   mixer.listener(x, y)
 *       The listener (player) position in world pixels. src/audio/ambience.ts
 *       calls it every frame with the player's position.
 *
 *   mixer.spatial(x, y, opts?) → { pan: -1..1, gain: 0..1, dist }
 *       Pan and distance gain for a sound at world position (x, y) relative
 *       to the listener. opts: { ref = 3 tiles (full volume inside), max = 22
 *       tiles (silent beyond), width = 9 tiles (full pan at this offset) }.
 *
 *   mixer.place(node, x, y, opts?) → { pan: StereoPannerNode, gain: GainNode } | null
 *       Convenience: routes `node` through a panner + distance gain into the
 *       sfx bus, set from spatial(). Returns null when there is no context.
 *
 *   mixer.onReady(fn)     fn(ctx) runs once the context exists and is running
 *                         (immediately if it already is).
 *   mixer.unlock()        create / resume the context (inside a user gesture).
 *   mixer.tryAutoUnlock() start without a gesture where allowed (Electron, or
 *                         a page that already had a gesture).
 *   mixer.installUnlock() unlock on the first pointerdown / keydown.
 *   mixer.setVolume(bus: 'master' | 'music' | 'ambience' | 'sfx', v 0..1)
 *   mixer.getVolume(bus)
 *   mixer.duck(on)        pause menu: music and ambience dip a little.
 */

export type BusName = 'sfx' | 'ambience' | 'music';
export type VolumeName = BusName | 'master';

export const DEFAULT_VOLUMES: Record<VolumeName, number> = { master: 1, music: 0.8, ambience: 0.85, sfx: 0.8 };

const TILE = 32;

class Mixer {
  private ac: AudioContext | null = null;
  private master: GainNode | null = null;
  private buses: Partial<Record<BusName, GainNode>> = {};
  private ducks: Partial<Record<'music' | 'ambience', GainNode>> = {};
  private vol: Record<VolumeName, number> = { ...DEFAULT_VOLUMES };
  private ready: ((c: AudioContext) => void)[] = [];
  private ducked = false;
  lx = 0;
  ly = 0;

  ctx(): AudioContext | null { return this.ac; }

  bus(name: BusName): GainNode | null { return this.buses[name] ?? null; }

  /** Create / resume the AudioContext. Must run inside a user gesture the first time (except in Electron). */
  unlock(): void {
    if (!this.ac) {
      const AC: typeof AudioContext | undefined = (globalThis as any).AudioContext ?? (globalThis as any).webkitAudioContext;
      if (!AC) return;
      const ac = new AC({ latencyHint: 'interactive' });
      this.ac = ac;
      const lim = ac.createDynamicsCompressor();
      // safety limiter only: nothing in the normal mix reaches it
      lim.threshold.value = -2; lim.knee.value = 0; lim.ratio.value = 20; lim.attack.value = 0.002; lim.release.value = 0.2;
      lim.connect(ac.destination);
      this.master = ac.createGain(); this.master.connect(lim);
      for (const b of ['sfx', 'music', 'ambience'] as BusName[]) {
        const g = ac.createGain();
        if (b === 'sfx') g.connect(this.master);
        else { const d = ac.createGain(); d.gain.value = this.ducked ? (b === 'music' ? 0.7 : 0.45) : 1; g.connect(d); d.connect(this.master); this.ducks[b] = d; }
        this.buses[b] = g;
      }
      this.applyVolumes(true);
      ac.addEventListener('statechange', () => this.flushReady());
    }
    if (this.ac.state === 'suspended') void this.ac.resume().then(() => this.flushReady());
    this.flushReady();
  }

  private flushReady() {
    const ac = this.ac;
    if (!ac || ac.state !== 'running' || !this.ready.length) return;
    const fns = this.ready; this.ready = [];
    for (const f of fns) { try { f(ac); } catch (e) { console.error(e); } }
  }

  /** Run fn once the context is running (now, if it already is). */
  onReady(fn: (c: AudioContext) => void): void {
    this.ready.push(fn);
    this.flushReady();
  }

  /** True in the Electron build, or once the page has had a user gesture. */
  canAutoStart(): boolean {
    const nav = (globalThis as any).navigator;
    return /Electron\//.test(nav?.userAgent ?? '') || !!nav?.userActivation?.hasBeenActive;
  }

  tryAutoUnlock(): void { if (this.canAutoStart()) this.unlock(); }

  installUnlock(target: EventTarget = window): void {
    const go = () => {
      this.unlock();
      if (this.ac?.state === 'running') {
        target.removeEventListener('pointerdown', go, true);
        target.removeEventListener('keydown', go, true);
      }
    };
    target.addEventListener('pointerdown', go, true);
    target.addEventListener('keydown', go, true);
  }

  private curve(v: number) { return v * v; }

  private applyVolumes(instant = false) {
    const ac = this.ac;
    if (!ac || !this.master) return;
    const set = (p: AudioParam, v: number) => { if (instant) p.value = v; else p.setTargetAtTime(v, ac.currentTime, 0.015); };
    set(this.master.gain, this.curve(this.vol.master));
    for (const b of ['sfx', 'music', 'ambience'] as BusName[]) set(this.buses[b]!.gain, this.curve(this.vol[b]));
  }

  setVolume(name: VolumeName, v: number): void {
    this.vol[name] = Math.max(0, Math.min(1, v));
    this.applyVolumes();
  }
  getVolume(name: VolumeName): number { return this.vol[name]; }

  /** Pause menu: dip music about 3 dB and ambience about 7 dB. */
  duck(on: boolean): void {
    if (on === this.ducked) return;
    this.ducked = on;
    const ac = this.ac;
    if (!ac) return;
    const t = ac.currentTime;
    this.ducks.music?.gain.setTargetAtTime(on ? 0.7 : 1, t, on ? 0.12 : 0.3);
    this.ducks.ambience?.gain.setTargetAtTime(on ? 0.45 : 1, t, on ? 0.12 : 0.3);
  }
  isDucked() { return this.ducked; }

  listener(x: number, y: number): void { this.lx = x; this.ly = y; }

  spatial(x: number, y: number, opts: { ref?: number; max?: number; width?: number } = {}): { pan: number; gain: number; dist: number } {
    const ref = opts.ref ?? 3 * TILE, max = opts.max ?? 22 * TILE, width = opts.width ?? 9 * TILE;
    const dx = x - this.lx, dy = y - this.ly;
    const dist = Math.hypot(dx, dy);
    const pan = Math.max(-1, Math.min(1, dx / width)) * 0.85;
    let gain = 1;
    if (dist > ref) {
      // inverse-distance rolloff that reaches zero smoothly at `max`
      const inv = ref / dist;
      const edge = Math.max(0, 1 - (dist - ref) / Math.max(1, max - ref));
      gain = inv * edge * edge;
    }
    return { pan, gain: dist >= max ? 0 : gain, dist };
  }

  place(node: AudioNode, x: number, y: number, opts?: { ref?: number; max?: number; width?: number }): { pan: StereoPannerNode; gain: GainNode } | null {
    const ac = this.ac, bus = this.buses.sfx;
    if (!ac || !bus) return null;
    const s = this.spatial(x, y, opts);
    const pan = ac.createStereoPanner(); pan.pan.value = s.pan;
    const gain = ac.createGain(); gain.gain.value = s.gain;
    node.connect(gain); gain.connect(pan); pan.connect(bus);
    return { pan, gain };
  }
}

export const mixer = new Mixer();
