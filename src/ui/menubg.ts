// Animated title-screen backdrop: Greywater island at night, in the rain.
export class MenuBackground {
  ctx: CanvasRenderingContext2D; t = 0; raf = 0; drops: { x: number; y: number; l: number; s: number }[] = [];
  constructor(public canvas: HTMLCanvasElement, public variant: 'menu' | 'ferry' = 'menu') {
    this.ctx = canvas.getContext('2d')!;
    for (let i = 0; i < 380; i++) this.drops.push({ x: Math.random(), y: Math.random(), l: 8 + Math.random() * 16, s: 0.7 + Math.random() * 0.6 });
    const loop = (ts: number) => { this.draw(ts / 1000); this.raf = requestAnimationFrame(loop); };
    this.raf = requestAnimationFrame(loop);
  }
  stop() { cancelAnimationFrame(this.raf); }
  draw(t: number) {
    const c = this.canvas, dpr = Math.min(devicePixelRatio || 1, 2);
    const W = innerWidth, H = innerHeight;
    if (c.width !== W * dpr) { c.width = W * dpr; c.height = H * dpr; }
    const g = this.ctx; g.setTransform(dpr, 0, 0, dpr, 0, 0);
    // sky
    const sky = g.createLinearGradient(0, 0, 0, H * 0.62);
    sky.addColorStop(0, '#05080d'); sky.addColorStop(0.55, '#0f1a24'); sky.addColorStop(1, '#22313b');
    g.fillStyle = sky; g.fillRect(0, 0, W, H);
    // moon glow behind clouds
    const mx = W * 0.78, my = H * 0.17;
    const mg = g.createRadialGradient(mx, my, 4, mx, my, H * 0.35);
    mg.addColorStop(0, 'rgba(210,225,235,0.55)'); mg.addColorStop(0.08, 'rgba(180,200,215,0.25)'); mg.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = mg; g.fillRect(0, 0, W, H);
    g.fillStyle = '#dfe8ee'; g.beginPath(); g.arc(mx, my, 22, 0, 7); g.fill();
    // clouds
    for (let i = 0; i < 9; i++) {
      const cx = ((i * 0.23 + t * 0.006 * (1 + (i % 3) * 0.4)) % 1.4 - 0.2) * W;
      const cy = H * (0.08 + (i % 4) * 0.07);
      g.fillStyle = `rgba(${20 + i * 3},${30 + i * 3},${40 + i * 3},0.55)`;
      g.beginPath(); g.ellipse(cx, cy, W * 0.22, 26 + (i % 3) * 10, 0, 0, 7); g.fill();
    }
    const horizon = H * 0.62;
    // distant mainland lights
    for (let i = 0; i < 40; i++) {
      const x = (i * 97.3) % W, y = horizon - 4 - ((i * 13) % 5);
      g.fillStyle = `rgba(255,${190 + (i % 4) * 15},120,${0.35 + Math.sin(t * 2 + i) * 0.15})`; g.fillRect(x, y, 2, 1.5);
    }
    // sea
    const sea = g.createLinearGradient(0, horizon, 0, H);
    sea.addColorStop(0, '#1a2a33'); sea.addColorStop(1, '#070c10');
    g.fillStyle = sea; g.fillRect(0, horizon, W, H - horizon);
    // island silhouette
    const ix = this.variant === 'ferry' ? W * 0.62 : W * 0.5;
    const iw = Math.min(W * 0.9, 1100), base = horizon + H * 0.06;
    g.fillStyle = '#0b1116';
    g.beginPath(); g.moveTo(ix - iw / 2, base + 10);
    g.quadraticCurveTo(ix - iw * 0.42, base - 30, ix - iw * 0.3, base - 40);
    g.lineTo(ix + iw * 0.32, base - 42); g.quadraticCurveTo(ix + iw * 0.45, base - 30, ix + iw / 2, base + 10); g.closePath(); g.fill();
    // prison blocks
    const blocks = [[-0.28, 70, 0.12], [-0.15, 110, 0.16], [0.02, 150, 0.1], [0.13, 95, 0.14], [0.27, 60, 0.08]];
    const wallY = base - 40;
    for (const [ox, h, w] of blocks) {
      const bx = ix + ox * iw, bw = w * iw;
      g.fillStyle = '#111a21'; g.fillRect(bx, wallY - h, bw, h);
      g.fillStyle = '#16222b'; g.fillRect(bx, wallY - h, bw, 4);
      // windows
      for (let r = 0; r < Math.floor(h / 18); r++) for (let k = 0; k < Math.floor(bw / 16); k++) {
        const seed = Math.sin(r * 12.9 + k * 78.2 + ox * 100) * 43758.5; const on = seed - Math.floor(seed);
        if (on < 0.45) continue;
        const flick = on > 0.93 ? (Math.sin(t * 9 + k) > 0 ? 1 : 0.4) : 1;
        g.fillStyle = `rgba(255,${200 + Math.floor(on * 40)},120,${0.55 * flick})`;
        g.fillRect(bx + 6 + k * 16, wallY - h + 12 + r * 18, 5, 8);
        g.fillStyle = 'rgba(0,0,0,0.6)'; g.fillRect(bx + 8 + k * 16, wallY - h + 12 + r * 18, 1, 8);
      }
    }
    // smokestack
    g.fillStyle = '#111a21'; g.fillRect(ix + 0.06 * iw, wallY - 220, 18, 80);
    for (let i = 0; i < 6; i++) { const sy = wallY - 230 - ((t * 14 + i * 22) % 130); g.fillStyle = `rgba(90,100,110,${0.18 * (1 - ((t * 14 + i * 22) % 130) / 130)})`; g.beginPath(); g.arc(ix + 0.06 * iw + 9 + Math.sin(t + i) * 8 + ((t * 14 + i * 22) % 130) * 0.4, sy, 10 + i * 2, 0, 7); g.fill(); }
    // perimeter wall
    g.fillStyle = '#0e161c'; g.fillRect(ix - iw * 0.34, wallY - 26, iw * 0.68, 26);
    g.strokeStyle = 'rgba(120,130,140,0.35)'; g.lineWidth = 1;
    for (let x = ix - iw * 0.34; x < ix + iw * 0.34; x += 7) { g.beginPath(); g.arc(x, wallY - 29, 3.5, 0, 7); g.stroke(); }
    // towers + searchlights
    const towers = [ix - iw * 0.34, ix + iw * 0.34, ix - iw * 0.05];
    towers.forEach((tx, i) => {
      const th = i === 2 ? 190 : 120;
      g.fillStyle = '#0c1318'; g.fillRect(tx - 6, wallY - th, 12, th);
      g.fillRect(tx - 18, wallY - th - 26, 36, 26);
      g.beginPath(); g.moveTo(tx - 24, wallY - th - 26); g.lineTo(tx, wallY - th - 44); g.lineTo(tx + 24, wallY - th - 26); g.fill();
      g.fillStyle = 'rgba(255,230,160,0.8)'; g.fillRect(tx - 14, wallY - th - 20, 28, 8);
      const a = Math.PI / 2 + Math.sin(t * 0.45 + i * 2.1) * 0.9;
      const len = H * 0.9, sw = 0.09;
      const sx = tx, sy = wallY - th - 16;
      const beam = g.createLinearGradient(sx, sy, sx + Math.cos(a) * len, sy + Math.sin(a) * len);
      beam.addColorStop(0, 'rgba(235,240,255,0.45)'); beam.addColorStop(1, 'rgba(235,240,255,0)');
      g.save(); g.globalCompositeOperation = 'lighter'; g.fillStyle = beam;
      g.beginPath(); g.moveTo(sx, sy); g.lineTo(sx + Math.cos(a - sw) * len, sy + Math.sin(a - sw) * len); g.lineTo(sx + Math.cos(a + sw) * len, sy + Math.sin(a + sw) * len); g.closePath(); g.fill();
      // hit on water
      const hx = sx + Math.cos(a) * ((H - sy) / Math.max(0.2, Math.sin(a))) * 0.7, hy = Math.min(H - 10, sy + (H - sy) * 0.7);
      const pool = g.createRadialGradient(hx, hy, 0, hx, hy, 120); pool.addColorStop(0, 'rgba(200,220,240,0.18)'); pool.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = pool; g.fillRect(hx - 120, hy - 120, 240, 240);
      g.restore();
    });
    // ferry
    if (this.variant === 'ferry' || true) {
      const fx = this.variant === 'ferry' ? W * 0.18 + Math.sin(t * 0.3) * 6 : ((t * 8) % (W + 400)) - 200, fy = horizon + H * 0.18 + Math.sin(t * 1.3) * 2;
      g.fillStyle = '#05090c'; g.beginPath(); g.moveTo(fx - 70, fy); g.lineTo(fx + 80, fy); g.lineTo(fx + 66, fy + 16); g.lineTo(fx - 60, fy + 16); g.closePath(); g.fill();
      g.fillRect(fx - 30, fy - 22, 60, 22); g.fillRect(fx - 6, fy - 36, 8, 14);
      g.fillStyle = 'rgba(255,210,130,0.85)'; for (let i = 0; i < 5; i++) g.fillRect(fx - 24 + i * 11, fy - 15, 5, 5);
      g.fillStyle = 'rgba(255,80,60,0.9)'; if (Math.sin(t * 3) > 0) g.fillRect(fx - 3, fy - 40, 3, 3);
      const rf = g.createLinearGradient(0, fy + 16, 0, fy + 90); rf.addColorStop(0, 'rgba(255,200,120,0.25)'); rf.addColorStop(1, 'rgba(255,200,120,0)');
      g.fillStyle = rf; for (let i = 0; i < 5; i++) g.fillRect(fx - 24 + i * 11 + Math.sin(t * 3 + i) * 2, fy + 16, 4, 70);
    }
    // water reflections of windows
    g.save(); g.globalAlpha = 0.25;
    for (let i = 0; i < 60; i++) { const x = ix - iw * 0.3 + ((i * 37.7) % (iw * 0.6)); const y = base + 8 + (i % 7) * 9; g.fillStyle = 'rgba(255,210,130,0.6)'; g.fillRect(x + Math.sin(t * 2 + i) * 4, y, 10 + (i % 3) * 6, 1.5); }
    g.restore();
    // waves
    g.strokeStyle = 'rgba(140,170,185,0.08)'; g.lineWidth = 1;
    for (let i = 0; i < 26; i++) { const y = horizon + 20 + i * ((H - horizon) / 26); g.beginPath(); for (let x = 0; x <= W; x += 20) g.lineTo(x, y + Math.sin(x * 0.02 + t * 1.2 + i) * 2); g.stroke(); }
    // fog
    for (let i = 0; i < 3; i++) {
      const fx = ((t * (6 + i * 4)) % (W * 2)) - W * 0.5;
      const fg = g.createRadialGradient(fx, horizon + 10 + i * 30, 10, fx, horizon + 10 + i * 30, W * 0.5);
      fg.addColorStop(0, 'rgba(120,140,155,0.13)'); fg.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = fg; g.fillRect(0, 0, W, H);
    }
    // rain
    g.strokeStyle = 'rgba(170,190,210,0.28)'; g.lineWidth = 1;
    g.beginPath();
    for (const d of this.drops) {
      d.y += 0.012 * d.s; d.x += 0.002 * d.s; if (d.y > 1) { d.y -= 1; d.x = Math.random(); }
      const x = d.x * W, y = d.y * H; g.moveTo(x, y); g.lineTo(x + d.l * 0.25, y + d.l);
    }
    g.stroke();
    // lightning, rarely
    const fl = Math.sin(t * 0.37) > 0.995 || Math.sin(t * 0.53 + 1) > 0.997;
    if (fl) { g.fillStyle = 'rgba(200,220,255,0.12)'; g.fillRect(0, 0, W, H); }
    // vignette
    const vg = g.createRadialGradient(W / 2, H / 2, H * 0.3, W / 2, H / 2, W * 0.75);
    vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,0.75)');
    g.fillStyle = vg; g.fillRect(0, 0, W, H);
  }
}
