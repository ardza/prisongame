/**
 * Tiny audio adapter for in-world sound (src/audio/world.ts).
 * World sound shares the mixer's AudioContext and plays into its "sfx" bus, so the
 * Master and Sound effects sliders (and the pause duck's master path) apply to it.
 * The listener stays world.ts's own (camera centre); the mixer's listener is fed by ambience.
 */
import { mixer } from './mixer';

export function ctx(): AudioContext | null { return mixer.ctx(); }
export function sfxBus(): AudioNode | null { return mixer.bus('sfx'); }

/** Where the ears are, in world pixels (the camera centre). */
export const listenerPos = { x: 0, y: 0 };
export function setListener(x: number, y: number) { listenerPos.x = x; listenerPos.y = y; }
