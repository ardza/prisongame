// Greywater — world-space drawing for Population events: the body on the floor and the stretcher.
import type { Game } from '../game/game';
import { personSortKey } from './people';

type Item = { k: number; f: () => void };

/** Push draw items for deaths in view: a dark pool under a violent death, the stretcher under a carried body. */
export function pushPopDrawables(ctx: CanvasRenderingContext2D, g: Game, list: Item[], x0: number, x1: number, y0: number, y1: number) {
  for (const d of g.pop?.deaths || []) {
    const b = d.p;
    if (b.x < (x0 - 1) * 32 || b.x > (x1 + 1) * 32 || b.y < (y0 - 1) * 32 || b.y > (y1 + 2) * 32) continue;
    if (d.stage === 'carry') { list.push({ k: personSortKey(b) - 0.5, f: () => stretcher(ctx, b.x, b.y, d.carriers[0] && d.carriers[1] ? Math.atan2(d.carriers[1].y - d.carriers[0].y, d.carriers[1].x - d.carriers[0].x) : 0) }); continue; }
    if (d.violent && b.ko > 0) list.push({ k: b.y - 40, f: () => pool(ctx, b.x, b.y, Math.min(1, d.t / 6)) });
  }
}

function pool(ctx: CanvasRenderingContext2D, x: number, y: number, k: number) {
  ctx.save();
  ctx.fillStyle = `rgba(70,8,10,${0.55 * k})`;
  ctx.beginPath(); ctx.ellipse(x + 3, y + 2, 9 + 9 * k, 5 + 4 * k, 0.2, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = `rgba(110,14,16,${0.35 * k})`;
  ctx.beginPath(); ctx.ellipse(x - 2, y + 1, 5 + 5 * k, 3 + 2 * k, -0.3, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

function stretcher(ctx: CanvasRenderingContext2D, x: number, y: number, a: number) {
  ctx.save();
  ctx.translate(x, y - 2); ctx.rotate(a);
  ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.fillRect(-21, -5, 42, 13);
  ctx.fillStyle = '#5f6a6e'; ctx.fillRect(-24, -8, 48, 2.2); ctx.fillRect(-24, 4, 48, 2.2); // poles
  ctx.fillStyle = '#c9cfc9'; ctx.fillRect(-18, -7, 36, 12); // canvas
  ctx.strokeStyle = 'rgba(0,0,0,0.25)'; ctx.lineWidth = 1; ctx.strokeRect(-18, -7, 36, 12);
  ctx.restore();
}
