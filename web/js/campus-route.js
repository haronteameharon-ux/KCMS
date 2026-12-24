// "How do I get there?": finds a walking route on the campus.
// The campus is cut into 2 m squares; roads are quick, grass is slower,
// buildings, walls, hedges and water are closed. Then A* finds the best way.
import { BOARD } from "./campus-model.js";

const CELL = 2, PACE = 1.25;                       // metres, metres a second
let grid = null;
function build(nav) {
  const W = Math.ceil((BOARD.x1 - BOARD.x0) / CELL), H = Math.ceil((BOARD.z1 - BOARD.z0) / CELL), cost = new Float32Array(W * H).fill(1.9);
  const at = (x, z) => [Math.floor((x - BOARD.x0) / CELL), Math.floor((z - BOARD.z0) / CELL)];
  const near = (x0, z0, x1, z1, fn) => { const [a, b] = at(x0, z0), [c, d] = at(x1, z1); for (let j = Math.max(0, b); j <= Math.min(H - 1, d); j++) for (let i = Math.max(0, a); i <= Math.min(W - 1, c); i++) fn(i + j * W, BOARD.x0 + (i + 0.5) * CELL, BOARD.z0 + (j + 0.5) * CELL); };
  const seg = (px, pz, ax, az, bx, bz) => { const vx = bx - ax, vz = bz - az, t = Math.max(0, Math.min(1, ((px - ax) * vx + (pz - az) * vz) / (vx * vx + vz * vz || 1))); return Math.hypot(px - ax - t * vx, pz - az - t * vz); };
  for (const r of nav.roads) for (let k = 0; k < r.P.length - 1; k += 1) { const [ax, az] = r.P[k], [bx, bz] = r.P[k + 1], w = Math.max(1.6, r.width / 2); near(Math.min(ax, bx) - w, Math.min(az, bz) - w, Math.max(ax, bx) + w, Math.max(az, bz) + w, (i, x, z) => { if (seg(x, z, ax, az, bx, bz) <= w) cost[i] = 1; }); }
  for (const [x0, z0, x1, z1] of nav.paved) near(x0, z0, x1, z1, (i) => { cost[i] = Math.min(cost[i], 1.05); });
  for (const [ax, az, bx, bz] of nav.walls) near(Math.min(ax, bx) - 1.5, Math.min(az, bz) - 1.5, Math.max(ax, bx) + 1.5, Math.max(az, bz) + 1.5, (i, x, z) => { if (seg(x, z, ax, az, bx, bz) < 1.3) cost[i] = Infinity; });
  for (const p of nav.prints) {
    const c = Math.cos((p.rot || 0) * Math.PI / 180), s = Math.sin((p.rot || 0) * Math.PI / 180), R = Math.hypot(p.w, p.d) / 2 + 3;
    near(p.x - R, p.z - R, p.x + R, p.z + R, (i, x, z) => { const dx = x - p.x, dz = z - p.z, lx = Math.abs(dx * c + dz * s) - p.w / 2, lz = Math.abs(-dx * s + dz * c) - p.d / 2, out = Math.max(lx, lz); if (out < 0.8) cost[i] = Infinity; else if (out < 2 && cost[i] < 3) cost[i] += 0.5; });
  }
  // Only squares you can really walk to: flood out from the north road. Closed
  // yards then lead to their nearest edge instead of "no way there".
  const main = new Uint8Array(W * H), q = [], [sx, sz] = at(-20, -140); main[sx + sz * W] = 1; q.push(sx + sz * W);
  while (q.length) { const k = q.pop(), x = k % W, z = (k / W) | 0; for (const [i, j] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const u = x + i, w = z + j, n = u + w * W; if (u < 0 || w < 0 || u >= W || w >= H || main[n] || cost[n] === Infinity) continue; main[n] = 1; q.push(n); } }
  return { W, H, cost, at, main };
}
// Nearest open square to a point.
function open(g, x, z) {
  const [cx, cz] = g.at(x, z); let best = -1, bd = Infinity;
  for (let r = 0; r < 26 && best < 0; r++) for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) { if (Math.max(Math.abs(i), Math.abs(j)) !== r) continue; const a = cx + i, b = cz + j; if (a < 0 || b < 0 || a >= g.W || b >= g.H) continue; const k = a + b * g.W, c = g.cost[k]; if (!g.main[k]) continue; const d = Math.hypot(i, j) + c; if (d < bd) { bd = d; best = k; } }
  return best;
}
export function findRoute(nav, from, to) {
  grid ??= build(nav);
  const { W, H, cost } = grid, a = open(grid, from.x, from.z), b = open(grid, to.x, to.z);
  if (a < 0 || b < 0) return null;
  const G = new Float32Array(W * H).fill(Infinity), came = new Int32Array(W * H).fill(-1), done = new Uint8Array(W * H), bx = b % W, bz = (b / W) | 0;
  const hk = [], hv = [];                          // a small binary heap
  const push = (k, v) => { let i = hk.length; hk.push(k); hv.push(v); while (i) { const p = (i - 1) >> 1; if (hv[p] <= v) break; hk[i] = hk[p]; hv[i] = hv[p]; i = p; } hk[i] = k; hv[i] = v; };
  const pop = () => { const top = hk[0], k = hk.pop(), v = hv.pop(), n = hk.length; if (n) { let i = 0; for (;;) { let c = 2 * i + 1; if (c >= n) break; if (c + 1 < n && hv[c + 1] < hv[c]) c++; if (hv[c] >= v) break; hk[i] = hk[c]; hv[i] = hv[c]; i = c; } hk[i] = k; hv[i] = v; } return top; };
  G[a] = 0; push(a, 0);
  while (hk.length) {
    const k = pop(); if (done[k]) continue; done[k] = 1; if (k === b) break;
    const x = k % W, z = (k / W) | 0;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      if (!i && !j) continue; const u = x + i, w = z + j; if (u < 0 || w < 0 || u >= W || w >= H) continue;
      const n = u + w * W, c = cost[n]; if (c === Infinity || done[n] || (i && j && (cost[x + w * W] === Infinity || cost[u + z * W] === Infinity))) continue;
      const g = G[k] + c * (i && j ? 1.4142 : 1); if (g < G[n]) { G[n] = g; came[n] = k; const dx = Math.abs(u - bx), dz = Math.abs(w - bz); push(n, g + Math.max(dx, dz) + 0.4142 * Math.min(dx, dz)); }
    }
  }
  if (came[b] < 0 && a !== b) return null;
  let P = []; for (let k = b; k >= 0; k = came[k]) P.push([BOARD.x0 + (k % W + 0.5) * CELL, BOARD.z0 + (((k / W) | 0) + 0.5) * CELL]); P.reverse();
  // Round the corners: average neighbours a few times, keeping both ends.
  for (let n = 0; n < 5; n++) P = P.map((p, i) => (i && i < P.length - 1 ? [(P[i - 1][0] + p[0] * 2 + P[i + 1][0]) / 4, (P[i - 1][1] + p[1] * 2 + P[i + 1][1]) / 4] : p));
  let metres = 0; for (let i = 1; i < P.length; i++) metres += Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]);
  return { points: P, metres: Math.round(metres), minutes: Math.max(1, Math.round(metres / PACE / 60)) };
}
