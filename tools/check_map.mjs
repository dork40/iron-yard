// Map sanity checks: node tools/check_map.mjs [mapId]
// zero-size blocks, coplanar overlapping faces (z-fight), props inside/intersecting blocks, floating/buried props,
// and nav flood fill (walk boxes as floors, step <= .46 m) from both spawns to both sites.
import { execSync } from "node:child_process";
import { writeFileSync, mkdirSync } from "node:fs";
const id = process.argv[2] ?? "sandstone";
mkdirSync(".cache", { recursive: true });
writeFileSync(".cache/md.mjs", execSync("npx esbuild src/game/map-data.ts --bundle --format=esm --platform=node --log-level=error").toString());
const { maps, solidBoxes, footprints } = await import(process.cwd() + "/.cache/md.mjs");
const m = maps[id], blocks = m.blocks ?? [], boxes = solidBoxes(m), issues = [];
const E = 1e-3;
blocks.forEach((b, i) => { if (b.x1 - b.x0 < E || b.z1 - b.z0 < E || b.h < E) issues.push(`zero-size block #${i} ${JSON.stringify(b)}`); });
// coplanar overlapping faces between blocks (same plane, overlapping area, both visible)
const bx = blocks.map(b => ({ ...b, y0: b.y ?? 0, y1: (b.y ?? 0) + b.h }));
const ov = (a0, a1, b0, b1) => Math.min(a1, b1) - Math.max(a0, b0);
for (let i = 0; i < bx.length; i++) for (let j = i + 1; j < bx.length; j++) {
  const a = bx[i], b = bx[j];
  // tops at same height overlapping in xz
  if (Math.abs(a.y1 - b.y1) < E && ov(a.x0, a.x1, b.x0, b.x1) > E && ov(a.z0, a.z1, b.z0, b.z1) > E) issues.push(`z-fight top y=${a.y1} blocks #${i} #${j}`);
  // side faces on same x plane, same facing, overlapping
  for (const [k0, k1, o0, o1] of [["x0", "x0", "z0", "z1"], ["x1", "x1", "z0", "z1"], ["z0", "z0", "x0", "x1"], ["z1", "z1", "x0", "x1"]])
    if (Math.abs(a[k0] - b[k1]) < E && ov(a[o0], a[o1], b[o0], b[o1]) > E && ov(a.y0, a.y1, b.y0, b.y1) > E) {
      // only a problem if the face is exposed (not when both are interior)
      issues.push(`z-fight side ${k0}=${a[k0]} blocks #${i} #${j}`);
    }
}
// props vs blocks
const pb = boxes.slice(blocks.length);
m.props.forEach((o, i) => {
  const p = pb[i]; let support = 0;
  for (const b of bx) {
    const ix = ov(p.minX, p.maxX, b.x0, b.x1), iz = ov(p.minZ, p.maxZ, b.z0, b.z1), iy = ov(p.minY, p.maxY, b.y0, b.y1);
    if (ix > .02 && iz > .02 && iy > .02) issues.push(`prop ${o.p}@${o.x},${o.z} y${o.y ?? 0} intersects block ${JSON.stringify(b).slice(0, 80)}`);
    if (ix > .02 && iz > .02 && Math.abs(b.y1 - p.minY) < .02) support = 1;
  }
  for (const q of pb) if (q !== p && ov(p.minX, p.maxX, q.minX, q.maxX) > .02 && ov(p.minZ, p.maxZ, q.minZ, q.maxZ) > .02 && Math.abs(q.maxY - p.minY) < .02) support = 1;
  if (p.minY > .01 && !support && o.p !== "awning") issues.push(`floating prop ${o.p}@${o.x},${o.z} y${p.minY}`);
});
for (let i = 0; i < pb.length; i++) for (let j = i + 1; j < pb.length; j++) {
  const a = pb[i], b = pb[j];
  if (ov(a.minX, a.maxX, b.minX, b.maxX) > .02 && ov(a.minZ, a.maxZ, b.minZ, b.maxZ) > .02 && ov(a.minY, a.maxY, b.minY, b.maxY) > .02) issues.push(`props overlap ${m.props[i].p}@${m.props[i].x},${m.props[i].z} & ${m.props[j].p}@${m.props[j].x},${m.props[j].z}`);
}
// 3D-ish flood fill on a .25 m grid: cell floor height = highest walk top under the player's centre; blocked if a
// non-walk box overlaps body [floor, floor+1.83] within radius .41; moves allowed if rise <= .46 (drops any height).
const C = .25, R = .41, H = 1.83, [W, D] = m.size, cols = Math.ceil(W / C), rows = Math.ceil(D / C), X0 = -W / 2, Z0 = -D / 2;
const fl = new Float32Array(cols * rows), bad = new Uint8Array(cols * rows);
for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
  const x = X0 + (c + .5) * C, z = Z0 + (r + .5) * C; let f = 0;
  // floor: highest box top whose footprint (inflated by R) contains the point and that is low enough to be stood on
  for (const b of boxes) if (b.walk && b.minY < E && x > b.minX && x < b.maxX && z > b.minZ && z < b.maxZ && b.maxY > f) f = b.maxY;
  fl[r * cols + c] = f;
  for (const b of boxes) if (x > b.minX - R && x < b.maxX + R && z > b.minZ - R && z < b.maxZ + R && b.maxY > f + .46 + E && b.minY < f + H) { bad[r * cols + c] = 1; break; }
  if (c === 0 || r === 0 || c === cols - 1 || r === rows - 1) bad[r * cols + c] = 1;
}
const cell = (x, z) => Math.floor((z - Z0) / C) * cols + Math.floor((x - X0) / C);
function flood(x, z) {
  const seen = new Uint8Array(cols * rows), q = [cell(x, z)]; if (bad[q[0]]) return seen; seen[q[0]] = 1;
  while (q.length) { const i = q.pop(), c = i % cols, r = (i - c) / cols;
    for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const j = (r + dr) * cols + c + dc; if (seen[j] || bad[j]) continue; if (fl[j] - fl[i] > .46 + E) continue; seen[j] = 1; q.push(j); } }
  return seen;
}
const reach = {};
for (const [name, sp] of [["T", m.playerSpawns], ["CT", m.botSpawns]]) {
  sp.forEach(([x, , z]) => { if (bad[cell(x, z)]) issues.push(`${name} spawn ${x},${z} is blocked`); });
  const s = flood(sp[0][0], sp[0][2]);
  for (const site of m.sites) { const [a, b, c, d] = site.rect; let n = 0, t = 0;
    for (let z = c; z < d; z += C) for (let x = a; x < b; x += C) { t++; if (s[cell(x, z)]) n++; }
    reach[`${name}->${site.name}`] = `${(100 * n / t).toFixed(0)}%`; if (n / t < .5) issues.push(`${name} spawn reaches only ${(100 * n / t).toFixed(0)}% of site ${site.name}`); }
  for (const [ox, , oz] of (name === "T" ? m.botSpawns : m.playerSpawns).slice(0, 1)) if (!s[cell(ox, oz)]) issues.push(`${name} spawn cannot reach other spawn`);
  if (name === "T") { let k = 0; for (let i = 0; i < s.length; i++) if (!bad[i] && !s[i]) k++; reach.unreachableOpenCells = k; globalThis.Treach = s; }
}
// optional: write unreachable-open-cells mask for the radar
writeFileSync(".cache/reach.json", JSON.stringify({ cols, rows, C, X0, Z0, reach: Array.from(globalThis.Treach), bad: Array.from(bad), fl: Array.from(fl, v => +v.toFixed(2)) }));
console.log(JSON.stringify(reach));
console.log(issues.length ? issues.join("\n") : "no issues");
console.log(`${issues.length} issues, ${blocks.length} blocks, ${m.props.length} props`);
