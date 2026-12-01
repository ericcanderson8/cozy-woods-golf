// Walking routes on a hole (feature A1, scenery placement only). Scenery must never stand where players walk,
// and on some holes the way to the green leaves the playable surfaces (feature 05b's long hole: a rough ramp
// and bank up to the raised green). So: a walking-cost field to the cup over a 1 m grid (Dijkstra, the
// golfer's limits: water and chasm blocked, too steep to climb blocked, uphill and rough slower), then the
// cheapest walk to the cup from the tee and from every few metres of fairway / green / sand is traced, and the
// result is a distance field to the nearest traced cell. Visual placement only; nothing here touches physics.
const MAX_GRADE = 1.25;   // golfer-physics GOLFER_TUNING.maxGrade (a copy: art never imports physics tuning)
const UPHILL = 1.8;       // GOLFER_TUNING.uphillSlow
const SPEED = { rough: 0.85, sand: 0.55 };
const BLOCKED = new Set(['water', 'chasm']);
const PLAYABLE = new Set(['fairway', 'green', 'sand']);
const SLACK = 1.04;       // walks up to 4 % (+3 s-metres) dearer than the best one count as routes too

// 8-neighbour chamfer distance (m) from every cell to the nearest cell with seed[k] = 1
export function chamferDistance(seed, W, D) {
  const d = new Float32Array(W * D);
  for (let k = 0; k < d.length; k++) d[k] = seed[k] ? 0 : 1e6;
  const r2 = Math.SQRT2;
  for (let j = 0; j < D; j++) for (let i = 0; i < W; i++) {
    let v = d[j * W + i];
    if (i > 0) v = Math.min(v, d[j * W + i - 1] + 1);
    if (j > 0) { v = Math.min(v, d[(j - 1) * W + i] + 1); if (i > 0) v = Math.min(v, d[(j - 1) * W + i - 1] + r2); if (i < W - 1) v = Math.min(v, d[(j - 1) * W + i + 1] + r2); }
    d[j * W + i] = v;
  }
  for (let j = D - 1; j >= 0; j--) for (let i = W - 1; i >= 0; i--) {
    let v = d[j * W + i];
    if (i < W - 1) v = Math.min(v, d[j * W + i + 1] + 1);
    if (j < D - 1) { v = Math.min(v, d[(j + 1) * W + i] + 1); if (i < W - 1) v = Math.min(v, d[(j + 1) * W + i + 1] + r2); if (i > 0) v = Math.min(v, d[(j + 1) * W + i - 1] + r2); }
    d[j * W + i] = v;
  }
  return d;
}

// min-heap of cell indices keyed by cost
function heap() {
  const k = [], c = [];
  return {
    get size() { return k.length; },
    push(i, v) { k.push(i); c.push(v); let n = k.length - 1; while (n > 0) { const p = (n - 1) >> 1; if (c[p] <= c[n]) break; [k[p], k[n]] = [k[n], k[p]]; [c[p], c[n]] = [c[n], c[p]]; n = p; } },
    pop() {
      const top = k[0], tc = c[0], lk = k.pop(), lc = c.pop();
      if (k.length) { k[0] = lk; c[0] = lc; let n = 0; for (;;) { const a = 2 * n + 1, b = a + 1; let m = n; if (a < k.length && c[a] < c[m]) m = a; if (b < k.length && c[b] < c[m]) m = b; if (m === n) break; [k[m], k[n]] = [k[n], k[m]]; [c[m], c[n]] = [c[n], c[m]]; n = m; } }
      return [top, tc];
    },
  };
}

// -> { dist(x, z): metres to the nearest walking-route cell (0 on a route), routeCells, walkable }
export function walkingRoutes(hole, heightAt, surfaceAt) {
  const t = hole.terrain, [nx, nz] = t.size, s = t.spacing, [x0, z0] = t.origin;
  const W = Math.ceil(nx * s), D = Math.ceil(nz * s), N = W * D;
  const h = new Float32Array(N), surf = new Array(N), ok = new Uint8Array(N);
  for (let j = 0; j < D; j++) for (let i = 0; i < W; i++) {
    const k = j * W + i, x = x0 + i + 0.5, z = z0 + j + 0.5;
    const y = heightAt(x, z), sf = surfaceAt(x, z);
    h[k] = y == null ? NaN : y; surf[k] = sf;
    ok[k] = y != null && sf != null && !BLOCKED.has(sf) ? 1 : 0;
  }
  const cellAt = (x, z) => { const i = Math.floor(x - x0), j = Math.floor(z - z0); return i < 0 || j < 0 || i >= W || j >= D ? -1 : j * W + i; };
  const N8 = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
  // walking cost field from one cell: toCup = true gives the cost to walk FROM every cell TO it (edges reversed)
  const field = (startK, toCup) => {
    const cost = new Float64Array(N).fill(Infinity); // 64-bit: heap keys must compare equal to the stored cost
    const q = heap(); cost[startK] = 0; q.push(startK, 0);
    while (q.size) {
      const [k, c] = q.pop();
      if (c > cost[k]) continue;
      const i = k % W, j = (k / W) | 0;
      for (const [di, dj] of N8) {
        const a = i + di, b = j + dj;
        if (a < 0 || b < 0 || a >= W || b >= D) continue;
        const n = b * W + a;
        if (!ok[n]) continue;
        const len = di && dj ? Math.SQRT2 : 1;
        const grade = (toCup ? h[k] - h[n] : h[n] - h[k]) / len;   // uphill grade of the walk
        if (Math.abs(grade) > MAX_GRADE) continue;
        const step = len * (1 + UPHILL * Math.max(0, grade)) / (SPEED[surf[toCup ? n : k]] || 1);
        if (c + step < cost[n]) { cost[n] = c + step; q.push(n, c + step); }
      }
    }
    return cost;
  };
  const [cx, cz] = hole.cup, cupK = cellAt(cx, cz);
  const [tx, tz] = hole.tee, teeK = cellAt(tx, tz);
  if (cupK < 0 || teeK < 0) return null;
  const cost = field(cupK, true);
  const fromTee = field(teeK, false);
  // trace the cheapest walk from the tee and from playable cells every 3 m
  const route = new Uint8Array(N);
  const trace = (k) => {
    for (let guard = 0; k >= 0 && guard < N && k !== cupK; guard++) {
      if (!isFinite(cost[k])) return;
      route[k] = 1;
      const i = k % W, j = (k / W) | 0;
      let best = -1, bc = cost[k];
      for (const [di, dj] of N8) {
        const a = i + di, b = j + dj;
        if (a < 0 || b < 0 || a >= W || b >= D) continue;
        const n = b * W + a;
        if (cost[n] < bc) { bc = cost[n]; best = n; }
      }
      k = best;
    }
  };
  trace(teeK);
  // and every cell on a nearly-as-cheap walk from the tee to the cup (players don't all take the best line)
  const best = cost[teeK];
  if (isFinite(best)) for (let k = 0; k < N; k++) if (fromTee[k] + cost[k] <= best * SLACK + 3) route[k] = 1;
  for (let j = 1; j < D; j += 3) for (let i = 1; i < W; i += 3) { const k = j * W + i; if (ok[k] && PLAYABLE.has(surf[k])) trace(k); }
  // only the off-surface parts matter for scenery (playable cells are kept clear anyway), but keep all
  const d = chamferDistance(route, W, D);
  let routeCells = 0; for (let k = 0; k < N; k++) if (route[k] && !PLAYABLE.has(surf[k])) routeCells++;
  return {
    dist: (x, z) => { const k = cellAt(x, z); return k < 0 ? 0 : d[k]; },
    routeCells, costAt: (x, z) => { const k = cellAt(x, z); return k < 0 ? Infinity : cost[k]; },
    isRoute: (x, z) => { const k = cellAt(x, z); return k >= 0 && !!route[k]; },
  };
}
