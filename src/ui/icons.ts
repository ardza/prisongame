import { ITEMS } from '../data/items';
const cache: Record<string, string> = {};

export function itemIcon(id: string): string {
  if (cache[id]) return cache[id];
  const it = ITEMS[id];
  const c = document.createElement('canvas'); c.width = 64; c.height = 64;
  const g = c.getContext('2d')!;
  g.translate(32, 32); g.lineCap = 'round'; g.lineJoin = 'round';
  const col = it.color;
  const stroke = (w: number, color = col) => { g.lineWidth = w; g.strokeStyle = color; };
  g.shadowColor = 'rgba(0,0,0,0.5)'; g.shadowBlur = 4; g.shadowOffsetY = 2;
  switch (it.icon) {
    case 'spoon': stroke(4); g.beginPath(); g.moveTo(-14, 16); g.lineTo(6, -4); g.stroke(); g.fillStyle = col; g.beginPath(); g.ellipse(10, -9, 7, 10, Math.PI / 4, 0, 7); g.fill(); break;
    case 'brush': stroke(5); g.beginPath(); g.moveTo(-16, 16); g.lineTo(12, -12); g.stroke(); g.fillStyle = '#fff'; g.fillRect(8, -20, 10, 6); break;
    case 'soap': g.fillStyle = col; g.beginPath(); g.roundRect(-16, -10, 32, 20, 8); g.fill(); g.fillStyle = 'rgba(255,255,255,0.5)'; g.fillRect(-10, -6, 12, 3); break;
    case 'soapkey': g.fillStyle = col; g.beginPath(); g.roundRect(-18, -12, 36, 24, 8); g.fill(); stroke(3, '#a08f6a'); g.beginPath(); g.arc(-7, 0, 5, 0, 7); g.moveTo(-2, 0); g.lineTo(12, 0); g.lineTo(12, 5); g.moveTo(8, 0); g.lineTo(8, 4); g.stroke(); break;
    case 'comb': g.fillStyle = col; g.fillRect(-16, -8, 32, 6); for (let i = 0; i < 8; i++) g.fillRect(-15 + i * 4, -2, 2, 10); break;
    case 'tape': g.fillStyle = col; g.beginPath(); g.arc(0, 0, 15, 0, 7); g.fill(); g.fillStyle = '#2a2d30'; g.beginPath(); g.arc(0, 0, 7, 0, 7); g.fill(); break;
    case 'scrap': g.fillStyle = col; g.beginPath(); g.moveTo(-14, 10); g.lineTo(-6, -14); g.lineTo(14, -6); g.lineTo(8, 14); g.closePath(); g.fill(); g.fillStyle = 'rgba(255,255,255,0.3)'; g.fillRect(-4, -8, 10, 2); break;
    case 'wire': stroke(3); g.beginPath(); for (let i = 0; i < 20; i++) { const a = i * 0.9; g.lineTo(Math.cos(a) * (6 + i * 0.5), Math.sin(a) * (6 + i * 0.5)); } g.stroke(); break;
    case 'file': stroke(6); g.beginPath(); g.moveTo(-14, 14); g.lineTo(12, -12); g.stroke(); stroke(6, '#3a2a1a'); g.beginPath(); g.moveTo(-14, 14); g.lineTo(-8, 8); g.stroke(); break;
    case 'pliers': case 'cutters': stroke(5); g.beginPath(); g.moveTo(-14, 16); g.lineTo(2, -2); g.lineTo(8, -16); g.moveTo(14, 16); g.lineTo(-2, -2); g.lineTo(-8, -16); g.stroke(); stroke(4, '#999'); g.beginPath(); g.moveTo(2, -2); g.lineTo(8, -16); g.moveTo(-2, -2); g.lineTo(-8, -16); g.stroke(); break;
    case 'sheet': g.fillStyle = col; g.beginPath(); g.moveTo(-16, -12); g.lineTo(14, -14); g.lineTo(16, 12); g.lineTo(-14, 14); g.closePath(); g.fill(); stroke(1.5, '#a9adb0'); g.beginPath(); g.moveTo(-10, -4); g.lineTo(10, -6); g.moveTo(-8, 4); g.lineTo(12, 2); g.stroke(); break;
    case 'rope': stroke(5); g.beginPath(); g.arc(0, 0, 13, 0, 7); g.stroke(); stroke(5); g.beginPath(); g.arc(0, 0, 6, 0, 7); g.stroke(); break;
    case 'grapple': stroke(4, '#d5d9dc'); g.beginPath(); g.moveTo(-14, 16); g.quadraticCurveTo(-14, -4, 2, -4); g.stroke(); stroke(4); g.beginPath(); g.moveTo(2, -4); g.lineTo(2, -16); g.moveTo(2, -10); g.quadraticCurveTo(14, -10, 12, -2); g.moveTo(2, -10); g.quadraticCurveTo(-10, -10, -8, -2); g.stroke(); break;
    case 'card': g.fillStyle = col; g.fillRect(-16, -12, 32, 24); stroke(1, '#8a6a3a'); g.strokeRect(-16, -12, 32, 24); break;
    case 'paint': g.fillStyle = '#ddd'; g.fillRect(-10, -12, 20, 26); g.fillStyle = col; g.fillRect(-10, -2, 20, 16); g.fillStyle = '#555'; g.fillRect(-11, -14, 22, 4); break;
    case 'panel': g.fillStyle = col; g.fillRect(-16, -16, 32, 32); stroke(1, '#5b6166'); g.strokeRect(-16, -16, 32, 32); g.beginPath(); g.moveTo(-16, 0); g.lineTo(16, 0); g.stroke(); break;
    case 'book': g.fillStyle = col; g.fillRect(-12, -16, 24, 30); g.fillStyle = '#e8e2cf'; g.fillRect(-12, 10, 24, 4); g.fillStyle = '#d4af37'; g.fillRect(-6, -8, 12, 2); break;
    case 'cigs': g.fillStyle = '#eee'; g.fillRect(-10, -14, 20, 28); g.fillStyle = '#b33a1e'; g.fillRect(-10, -14, 20, 10); g.fillStyle = '#f5f0e1'; g.fillRect(-6, -20, 4, 8); g.fillRect(0, -18, 4, 6); break;
    case 'choc': g.fillStyle = col; g.fillRect(-14, -10, 28, 20); g.fillStyle = '#8a1f2a'; g.fillRect(-14, -10, 12, 20); break;
    case 'apple': g.fillStyle = col; g.beginPath(); g.arc(-4, 2, 11, 0, 7); g.arc(4, 2, 11, 0, 7); g.fill(); stroke(3, '#5a3a22'); g.beginPath(); g.moveTo(0, -8); g.lineTo(2, -16); g.stroke(); break;
    case 'bread': g.fillStyle = col; g.beginPath(); g.ellipse(0, 2, 16, 11, 0, 0, 7); g.fill(); stroke(2, '#a8763a'); g.beginPath(); g.moveTo(-8, -4); g.lineTo(-4, 4); g.moveTo(0, -6); g.lineTo(4, 4); g.stroke(); break;
    case 'coffee': g.fillStyle = '#ddd'; g.fillRect(-10, -12, 20, 26); g.fillStyle = col; g.fillRect(-10, -4, 20, 10); break;
    case 'meds': g.fillStyle = '#f0f0f0'; g.fillRect(-9, -14, 18, 28); g.fillStyle = '#c0392b'; g.fillRect(-9, -2, 18, 6); g.fillStyle = '#fff'; g.fillRect(-2, -1, 4, 4); break;
    case 'uniform': g.fillStyle = col; g.beginPath(); g.moveTo(-16, -10); g.lineTo(-6, -16); g.lineTo(6, -16); g.lineTo(16, -10); g.lineTo(12, 16); g.lineTo(-12, 16); g.closePath(); g.fill(); g.fillStyle = '#c9a54a'; g.beginPath(); g.arc(-6, -4, 2.5, 0, 7); g.fill(); break;
    case 'key': stroke(4); g.beginPath(); g.arc(-8, 0, 7, 0, 7); g.moveTo(-1, 0); g.lineTo(16, 0); g.lineTo(16, 6); g.moveTo(10, 0); g.lineTo(10, 5); g.stroke(); break;
    case 'pick': stroke(3); g.beginPath(); g.moveTo(-14, 14); g.lineTo(10, -10); g.lineTo(14, -6); g.stroke(); stroke(5, '#5bb5e0'); g.beginPath(); g.moveTo(-14, 14); g.lineTo(-6, 6); g.stroke(); break;
    case 'dig': stroke(5); g.beginPath(); g.moveTo(-14, 16); g.lineTo(6, -4); g.stroke(); g.fillStyle = '#8d969c'; g.beginPath(); g.moveTo(4, -2); g.lineTo(16, -16); g.lineTo(8, -2); g.closePath(); g.fill(); stroke(5, '#5a5f63'); g.beginPath(); g.moveTo(-6, 6); g.lineTo(0, 0); g.stroke(); break;
    case 'package': g.fillStyle = col; g.fillRect(-14, -12, 28, 24); stroke(3, '#c9b48a'); g.beginPath(); g.moveTo(0, -12); g.lineTo(0, 12); g.moveTo(-14, 0); g.lineTo(14, 0); g.stroke(); break;
    case 'paper': g.fillStyle = col; g.fillRect(-12, -16, 24, 32); stroke(1.5, '#8a8270'); for (let i = 0; i < 5; i++) { g.beginPath(); g.moveTo(-8, -10 + i * 5); g.lineTo(8, -10 + i * 5); g.stroke(); } break;
    case 'photo': g.fillStyle = '#f5efe0'; g.fillRect(-14, -16, 28, 32); g.fillStyle = '#7d8f99'; g.fillRect(-11, -13, 22, 20); g.fillStyle = '#3a2a20'; g.beginPath(); g.arc(0, -4, 4, 0, 7); g.fill(); g.fillRect(-3, 0, 6, 7); break;
    case 'ledger': g.fillStyle = col; g.fillRect(-14, -16, 28, 32); g.fillStyle = '#d4af37'; g.fillRect(-8, -8, 16, 3); g.fillRect(-14, -16, 4, 32); break;
    default: g.fillStyle = col; g.beginPath(); g.arc(0, 0, 12, 0, 7); g.fill();
  }
  cache[id] = c.toDataURL();
  return cache[id];
}
