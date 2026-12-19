import { textScale } from '../ui/textscale';
// Greywater — objective pointer. A small amber chevron over the current objective; when it is
// off-screen, an arrow on the screen edge points the way, with the label and distance.
import type { Game } from '../game/game';
import { TILE } from '../world/map';

interface View { cam: { x: number; y: number; zoom: number }; W: number; H: number }

let t = 0;
export function drawGuide(ctx: CanvasRenderingContext2D, v: View, g: Game, dt: number) {
  t += dt;
  const tg = g.guide.target;
  if (!tg || g.scene.active || g.ended || g.player.sleeping) return;
  const z = v.cam.zoom;
  const lift = tg.who ? 46 : 22;
  const sx = (tg.x - v.cam.x) * z + v.W / 2, sy = (tg.y - lift - v.cam.y) * z + v.H / 2;
  const routine = tg.kind === 'routine';
  const col = routine ? '#8fc3e6' : '#e0a43a';
  const d = Math.hypot(tg.x - g.player.x, tg.y - g.player.y) / TILE;
  const M = 70;
  const on = sx > M && sx < v.W - M && sy > M && sy < v.H - M;
  ctx.save();
  ctx.font = `600 ${Math.round(13 * textScale)}px Oswald, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  if (on) {
    if (d < 1.6 && !tg.who) { ctx.restore(); return; } // you're there
    const bob = Math.sin(t * 4) * 4;
    const y = sy + bob;
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    chevron(ctx, sx + 1.5, y + 2, 9); ctx.fill();
    ctx.fillStyle = col; chevron(ctx, sx, y, 9); ctx.fill();
    ctx.strokeStyle = 'rgba(20,14,6,0.8)'; ctx.lineWidth = 1.2; ctx.stroke();
    if (d > 3) label(ctx, tg.label, sx, y - 22, col);
  } else {
    // edge arrow, pointing from screen centre toward the target
    const cx = v.W / 2, cy = v.H / 2;
    const a = Math.atan2(sy - cy, sx - cx);
    // keep clear of the HUD panels (top corners) and the hotbar / notifications (bottom)
    const hw = v.W / 2 - 90, hh = v.H / 2 - 150;
    const k = Math.min(hw / Math.abs(Math.cos(a) || 1e-6), hh / Math.abs(Math.sin(a) || 1e-6));
    const ex = cx + Math.cos(a) * k, ey = cy + Math.sin(a) * k;
    const pulse = 1 + Math.sin(t * 3) * 0.06;
    ctx.save(); ctx.translate(ex, ey); ctx.rotate(a); ctx.scale(pulse, pulse);
    ctx.fillStyle = 'rgba(0,0,0,0.4)'; arrow(ctx, 2, 2); ctx.fill();
    ctx.fillStyle = col; arrow(ctx, 0, 0); ctx.fill();
    ctx.strokeStyle = 'rgba(20,14,6,0.8)'; ctx.lineWidth = 1.2; ctx.stroke();
    ctx.restore();
    const txt = `${tg.label} · ${Math.round(d)} m`, w = ctx.measureText(txt).width + 16;
    // label sits inward of the arrow, never on top of it
    const lx = ex - Math.cos(a) * (26 + w / 2 * Math.abs(Math.cos(a))), ly = ey - Math.sin(a) * 30;
    label(ctx, txt, Math.max(w / 2 + 12, Math.min(v.W - w / 2 - 12, lx)), ly, col);
  }
  ctx.restore();
}

function chevron(ctx: CanvasRenderingContext2D, x: number, y: number, s: number) {
  ctx.beginPath(); ctx.moveTo(x - s, y - s * 0.7); ctx.lineTo(x, y + s * 0.5); ctx.lineTo(x + s, y - s * 0.7); ctx.lineTo(x + s * 0.45, y - s * 0.7); ctx.lineTo(x, y - s * 0.15); ctx.lineTo(x - s * 0.45, y - s * 0.7); ctx.closePath();
}
function arrow(ctx: CanvasRenderingContext2D, x: number, y: number) {
  ctx.beginPath(); ctx.moveTo(x + 16, y); ctx.lineTo(x - 8, y - 11); ctx.lineTo(x - 3, y); ctx.lineTo(x - 8, y + 11); ctx.closePath();
}
function label(ctx: CanvasRenderingContext2D, s: string, x: number, y: number, col: string) {
  const w = ctx.measureText(s).width + 16;
  ctx.fillStyle = 'rgba(12,15,19,0.82)';
  ctx.beginPath(); ctx.roundRect(x - w / 2, y - 11, w, 22, 3); ctx.fill();
  ctx.fillStyle = col; ctx.fillRect(x - w / 2, y - 11, 2, 22);
  ctx.fillStyle = '#f2ead8'; ctx.fillText(s, x + 1, y + 1);
}
