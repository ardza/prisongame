import { MAP_W, MAP_H } from './map';

const N = MAP_W * MAP_H;
const G = new Float32Array(N), CAME = new Int32Array(N), CLOSED = new Uint8Array(N), SEEN = new Int32Array(N);
let GEN = 0;

/** A* on the tile grid with 8-way movement (no corner cutting). */
export function findPath(sx: number, sy: number, tx: number, ty: number, passable: (x: number, y: number) => boolean, maxNodes = 6000): { x: number; y: number }[] | null {
  if (sx === tx && sy === ty) return [];
  // scratch buffers are reused between searches; a generation stamp marks which entries are live
  if (++GEN >= 0x7fffffff) { GEN = 1; SEEN.fill(0); }
  const g = G, came = CAME, closed = CLOSED, seen = SEEN, gen = GEN;
  const touch = (i: number) => { if (seen[i] !== gen) { seen[i] = gen; g[i] = Infinity; came[i] = -1; closed[i] = 0; } };
  const heap: number[] = []; const f: number[] = [];
  const push = (i: number, fi: number) => {
    heap.push(i); f.push(fi); let k = heap.length - 1;
    while (k > 0) { const p = (k - 1) >> 1; if (f[p] <= f[k]) break; [heap[p], heap[k]] = [heap[k], heap[p]]; [f[p], f[k]] = [f[k], f[p]]; k = p; }
  };
  const pop = () => {
    const top = heap[0]; const lh = heap.pop()!; const lf = f.pop()!;
    if (heap.length) { heap[0] = lh; f[0] = lf; let k = 0; for (;;) { const l = k * 2 + 1, r = l + 1; let m = k; if (l < heap.length && f[l] < f[m]) m = l; if (r < heap.length && f[r] < f[m]) m = r; if (m === k) break; [heap[m], heap[k]] = [heap[k], heap[m]]; [f[m], f[k]] = [f[k], f[m]]; k = m; } }
    return top;
  };
  const h = (x: number, y: number) => { const dx = Math.abs(x - tx), dy = Math.abs(y - ty); return dx + dy - 0.59 * Math.min(dx, dy); };
  const s = sy * MAP_W + sx; touch(s); g[s] = 0; push(s, h(sx, sy));
  let n = 0;
  while (heap.length && n++ < maxNodes) {
    const cur = pop(); if (closed[cur]) continue; closed[cur] = 1;
    const cx = cur % MAP_W, cy = (cur / MAP_W) | 0;
    if (cx === tx && cy === ty) {
      const out: { x: number; y: number }[] = []; let k = cur;
      while (k !== s) { out.push({ x: k % MAP_W, y: (k / MAP_W) | 0 }); k = came[k]; }
      return out.reverse();
    }
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dy) continue;
      const nx = cx + dx, ny = cy + dy;
      if (nx < 0 || ny < 0 || nx >= MAP_W || ny >= MAP_H) continue;
      if (!(nx === tx && ny === ty) && !passable(nx, ny)) continue;
      if (nx === tx && ny === ty && !passable(nx, ny)) continue;
      if (dx && dy && (!passable(cx + dx, cy) || !passable(cx, cy + dy))) continue;
      const ni = ny * MAP_W + nx; touch(ni); if (closed[ni]) continue;
      const ng = g[cur] + (dx && dy ? 1.414 : 1);
      if (ng < g[ni]) { g[ni] = ng; came[ni] = cur; push(ni, ng + h(nx, ny)); }
    }
  }
  return null;
}
