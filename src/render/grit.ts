/**
 * Greywater's character palette: muted, desaturated colours lit in hard-edged steps.
 * Every person (in-world figure and mugshot portrait) is painted from a Kit of four-step ramps:
 * light (key-lit plane, upper left), base, shadow (turned away), deep (sockets, creases, occlusion), plus a cool rim.
 */
import type { Appearance } from './people';
import { NAMED } from '../data/characters';

export type RGB = [number, number, number];
export const hex = (c: string): RGB => { const n = parseInt(c.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
export const css = (c: RGB, a = 1) => a < 1 ? `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})` : `rgb(${c[0] | 0},${c[1] | 0},${c[2] | 0})`;
export const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
/** Desaturate toward the colour's own luminance, then darken. */
export const mute = (c: RGB, sat: number, val: number): RGB => { const L = c[0] * 0.299 + c[1] * 0.587 + c[2] * 0.114; return [(L + (c[0] - L) * sat) * val, (L + (c[1] - L) * sat) * val, (L + (c[2] - L) * sat) * val]; };

export interface Ramp { light: string; base: string; shadow: string; deep: string; rim: string }
const SHADOW_HUE: RGB = [52, 40, 48], DEEP_HUE: RGB = [22, 17, 20], KEY_HUE: RGB = [238, 220, 196], RIM: RGB = [150, 176, 196];
export function ramp(c: string, sat = 0.62, val = 0.8, sh = 0.48): Ramp {
  const b = mute(hex(c), sat, val);
  return { light: css(mix(b, KEY_HUE, 0.2)), base: css(b), shadow: css(mix(b, SHADOW_HUE, sh)), deep: css(mix(b, DEEP_HUE, 0.72)), rim: css(mix(b, RIM, 0.55)) };
}

/** Body, legs, trim per outfit. The inmate jumpsuit stays clearly blue so inmates read apart from the navy-black guards. */
export const CLOTH: Record<string, [string, string, string]> = {
  inmate: ['#4f7aa0', '#45698a', '#b4ad98'],
  guard: ['#2a3550', '#1a1f2b', '#c2a24c'], disguised: ['#2a3550', '#1a1f2b', '#c2a24c'],
  captain: ['#1f2638', '#13161e', '#cfae52'],
  nurse: ['#a9bcc4', '#8ea4ae', '#4d7e99'],
  warden: ['#3b3433', '#2b2623', '#7e2420'],
  civilian: ['#6a5139', '#38434f', '#c4b9a2'],
  riot: ['#262b31', '#191c20', '#59626b'],
};

export interface Kit { skin: Ramp; hair: Ramp; cloth: Ramp; pants: Ramp; trim: Ramp; band: Ramp | null; boot: Ramp; under: Ramp; stub: string; ink: string }
const kitCache = new Map<string, Kit>();
export function kitOf(ap: Appearance): Kit {
  const k = `${ap.skin}|${ap.hairColor}|${ap.outfit}|${ap.accent}`;
  let K = kitCache.get(k);
  if (!K) {
    const cl = CLOTH[ap.outfit] || CLOTH.inmate;
    const blue = ap.outfit === 'inmate';
    K = {
      skin: ramp(ap.skin, 0.68, 0.8, 0.42), hair: ramp(ap.hairColor, 0.55, 0.74), cloth: ramp(cl[0], blue ? 0.82 : 0.72, 0.94), pants: ramp(cl[1], blue ? 0.8 : 0.7, 0.92), trim: ramp(cl[2], 0.7, 0.95),
      band: ap.accent ? ramp(ap.accent, 0.75, 0.86) : null, boot: ramp(ap.outfit === 'nurse' ? '#c8ccc8' : '#2a2620', 0.5, 0.8), under: ramp('#c9c0aa', 0.6, 0.85),
      stub: css(mute(hex(ap.hairColor), 0.3, 0.5), 0.3), ink: 'rgba(34,52,66,0.8)',
    };
    kitCache.set(k, K);
  }
  return K;
}

/** Grey or white hair: the man has done a lot of time. Lines, a heavier brow, a slight stoop. */
export const isAged = (ap: Appearance) => ap.hairColor === '#8d8d8d' || ap.hairColor === '#e9e4da';
/** Staff with long or tied-back hair and no facial hair are women (Officer Pell, Ofc. Ruiz, Nurse Okafor). */
export const isFem = (ap: Appearance) => ap.outfit !== 'inmate' && ap.outfit !== 'riot' && ap.facial === 0 && (ap.hairStyle === 5 || ap.hairStyle === 8 || ap.hairStyle === 4);

/** A few named men get signature details (Brick's broken nose and homemade neck star). */
const sigCache = new WeakMap<Appearance, string>();
export function signature(ap: Appearance): string {
  let s = sigCache.get(ap);
  if (s === undefined) {
    const n = NAMED.find((c) => c.ap.skin === ap.skin && c.ap.hairStyle === ap.hairStyle && c.ap.hairColor === ap.hairColor && c.ap.facial === ap.facial && c.ap.outfit === ap.outfit && c.ap.build === ap.build);
    s = n ? n.key : '';
    sigCache.set(ap, s);
  }
  return s;
}

export function seedOf(ap: Appearance) { let h = 7; for (const ch of ap.skin + ap.hairColor + ap.outfit + (ap.number || '') + ap.hairStyle + ap.facial + ap.build) h = (h * 31 + ch.charCodeAt(0)) | 0; return h; }
export function rng(seed: number) { let s = seed >>> 0; return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

export type Pt = [number, number];
export function path(ctx: CanvasRenderingContext2D, p: number[], close = true) {
  ctx.beginPath(); ctx.moveTo(p[0], p[1]);
  for (let i = 2; i < p.length; i += 2) ctx.lineTo(p[i], p[i + 1]);
  if (close) ctx.closePath();
}
export function fill(ctx: CanvasRenderingContext2D, c: string, p: number[]) { path(ctx, p); ctx.fillStyle = c; ctx.fill(); }
export function strokeL(ctx: CanvasRenderingContext2D, c: string, w: number, p: number[]) { path(ctx, p, false); ctx.strokeStyle = c; ctx.lineWidth = w; ctx.stroke(); }
export function blob(ctx: CanvasRenderingContext2D, c: string, x: number, y: number, rx: number, ry: number, rot = 0) { ctx.fillStyle = c; ctx.beginPath(); ctx.ellipse(x, y, Math.max(0.01, rx), Math.max(0.01, ry), rot, 0, 7); ctx.fill(); }
export const OUTL = 'rgba(12,10,10,0.92)';
