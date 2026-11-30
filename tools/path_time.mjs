// Walking distance/time on the check_map nav grid: node tools/check_map.mjs [map] && node tools/path_time.mjs [map]
// 8-neighbour Dijkstra over .cache/reach.json (same step rule as check_map: rise <= .46 m, drops allowed), run speed 6.35 m/s.
import { readFileSync } from "node:fs";
const id = process.argv[2] ?? "sandstone";
const { maps } = await import(process.cwd() + "/.cache/md.mjs");
const m = maps[id], d = JSON.parse(readFileSync(".cache/reach.json", "utf8")), { cols, rows, C, X0, Z0, bad, fl } = d;
const cell = (x, z) => Math.floor((z - Z0) / C) * cols + Math.floor((x - X0) / C);
function dist(x, z) {
  const D = new Float64Array(cols * rows).fill(Infinity), s = cell(x, z); D[s] = 0;
  const heap = [[0, s]], push = e => { heap.push(e); let i = heap.length - 1; while (i) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
  const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let k = i; if (l < heap.length && heap[l][0] < heap[k][0]) k = l; if (r < heap.length && heap[r][0] < heap[k][0]) k = r; if (k === i) break; [heap[k], heap[i]] = [heap[i], heap[k]]; i = k; } } return top; };
  while (heap.length) { const [g, i] = pop(); if (g > D[i]) continue; const c = i % cols, r = (i - c) / cols;
    for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      const j = (r + dr) * cols + c + dc; if (bad[j] || fl[j] - fl[i] > .46 + 1e-3) continue;
      if (dc && dr && (bad[r * cols + c + dc] || bad[(r + dr) * cols + c])) continue;
      const ng = g + C * Math.hypot(dc, dr); if (ng < D[j]) { D[j] = ng; push([ng, j]); } } }
  return D;
}
const near = (D, [a, b, c, e]) => { let best = Infinity; for (let z = c; z < e; z += C) for (let x = a; x < b; x += C) best = Math.min(best, D[cell(x, z)]); return best; };
const out = {};
for (const [name, sp] of [["T", m.playerSpawns[0]], ["CT", m.botSpawns[0]]]) {
  const D = dist(sp[0], sp[2]);
  for (const s of m.sites) { const L = near(D, s.rect); out[`${name}->${s.name}`] = `${L.toFixed(1)} m / ${(L / 6.35).toFixed(1)} s`; }
}
console.log(JSON.stringify(out, null, 1));
