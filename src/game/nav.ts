// Grid navigation for bots: 0.5 m cells, blocked where a solid box (inflated by the body radius) stands,
// A* with diagonal moves, then string-pulled into a few straight segments.
import type { Box } from "./map-data";

const STEP = .46; // player step-up height
export type Vec2 = { x: number; z: number };

export class NavGrid {
  readonly cell = .5;
  readonly cols: number; readonly rows: number;
  private blocked: Uint8Array;
  private floor: Float32Array;
  constructor(readonly minX: number, readonly minZ: number, maxX: number, maxZ: number, readonly boxes: Box[], radius = .45) {
    this.cols = Math.ceil((maxX - minX) / this.cell); this.rows = Math.ceil((maxZ - minZ) / this.cell);
    this.blocked = new Uint8Array(this.cols * this.rows);
    this.floor = new Float32Array(this.cols * this.rows);
    for (let r = 0; r < this.rows; r++) for (let c = 0; c < this.cols; c++) {
      const x = minX + (c + .5) * this.cell, z = minZ + (r + .5) * this.cell, i = r * this.cols + c;
      if (c === 0 || r === 0 || c === this.cols - 1 || r === this.rows - 1) { this.blocked[i] = 1; continue; }
      // floor: the highest walkable surface (platform/stair tread) under the cell centre
      let f = 0;
      for (const b of boxes) if (b.walk && b.minY < .05 && x > b.minX && x < b.maxX && z > b.minZ && z < b.maxZ && b.maxY > f) f = b.maxY;
      this.floor[i] = f;
      for (const b of boxes) {
        // blocks the body if it rises more than a step above this floor and isn't overhead (walk boxes: cliff edges)
        if (b.maxY <= f + STEP || b.minY > f + 1.6) continue;
        if (x > b.minX - radius && x < b.maxX + radius && z > b.minZ - radius && z < b.maxZ + radius) { this.blocked[i] = 1; break; }
      }
    }
  }
  private idx(p: Vec2) { return { c: Math.floor((p.x - this.minX) / this.cell), r: Math.floor((p.z - this.minZ) / this.cell) }; }
  private center(c: number, r: number): Vec2 { return { x: this.minX + (c + .5) * this.cell, z: this.minZ + (r + .5) * this.cell }; }
  floorAt(p: Vec2) { const { c, r } = this.idx(p); return c >= 0 && r >= 0 && c < this.cols && r < this.rows ? this.floor[r * this.cols + c] : 0; }
  walkable(p: Vec2) { const { c, r } = this.idx(p); return c >= 0 && r >= 0 && c < this.cols && r < this.rows && !this.blocked[r * this.cols + c]; }
  /** Nearest walkable cell to a point (so a target standing against a wall is still reachable). */
  snap(p: Vec2): Vec2 {
    if (this.walkable(p)) return p;
    const { c, r } = this.idx(p);
    for (let k = 1; k < 12; k++) for (let dr = -k; dr <= k; dr++) for (let dc = -k; dc <= k; dc++) {
      const cc = c + dc, rr = r + dr;
      if (cc > 0 && rr > 0 && cc < this.cols && rr < this.rows && !this.blocked[rr * this.cols + cc]) return this.center(cc, rr);
    }
    return p;
  }
  /** Straight walk possible between two points (samples every quarter cell). */
  clear(a: Vec2, b: Vec2) {
    const dx = b.x - a.x, dz = b.z - a.z, n = Math.ceil(Math.hypot(dx, dz) / (this.cell * .5));
    let prev = this.floorAt(a);
    for (let i = 1; i <= n; i++) {
      const p = { x: a.x + dx * i / n, z: a.z + dz * i / n }; if (!this.walkable(p)) return false;
      const f = this.floorAt(p); if (Math.abs(f - prev) > STEP) return false; prev = f;
    }
    return true;
  }
  path(from: Vec2, to: Vec2, maxNodes = 6000): Vec2[] {
    const s = this.idx(this.snap(from)), g = this.idx(this.snap(to)), W = this.cols;
    const start = s.r * W + s.c, goal = g.r * W + g.c;
    if (start === goal) return [to];
    const gScore = new Float32Array(this.cols * this.rows).fill(Infinity), came = new Int32Array(this.cols * this.rows).fill(-1);
    const open: number[] = [start], f = new Float32Array(this.cols * this.rows).fill(Infinity), closed = new Uint8Array(this.cols * this.rows);
    const h = (i: number) => { const c = i % W, r = (i / W) | 0, dc = Math.abs(c - g.c), dr = Math.abs(r - g.r); return (dc + dr) + (1.414 - 2) * Math.min(dc, dr); };
    gScore[start] = 0; f[start] = h(start);
    let explored = 0;
    while (open.length && explored++ < maxNodes) {
      let bi = 0; for (let i = 1; i < open.length; i++) if (f[open[i]] < f[open[bi]]) bi = i;
      const cur = open[bi]; open[bi] = open[open.length - 1]; open.pop();
      if (cur === goal) break;
      closed[cur] = 1;
      const c = cur % W, r = (cur / W) | 0;
      for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
        if (!dr && !dc) continue;
        const nc = c + dc, nr = r + dr, ni = nr * W + nc;
        if (nc < 0 || nr < 0 || nc >= W || nr >= this.rows || this.blocked[ni] || closed[ni]) continue;
        if (dr && dc && (this.blocked[r * W + nc] || this.blocked[nr * W + c])) continue; // no corner cutting
        if (Math.abs(this.floor[ni] - this.floor[cur]) > STEP) continue; // ledges: no climbing, no blind drops
        const t = gScore[cur] + (dr && dc ? 1.414 : 1);
        if (t < gScore[ni]) { gScore[ni] = t; f[ni] = t + h(ni); came[ni] = cur; if (!open.includes(ni)) open.push(ni); }
      }
    }
    if (came[goal] < 0) return [];
    const cells: Vec2[] = [];
    for (let i = goal; i !== start && i >= 0; i = came[i]) cells.push(this.center(i % W, (i / W) | 0));
    cells.reverse();
    // string pulling: keep only the corners we can't see past
    const out: Vec2[] = []; let anchor = from;
    for (let i = 0; i < cells.length; i++) {
      const next = cells[i + 1] ?? to;
      if (!this.clear(anchor, next)) { out.push(cells[i]); anchor = cells[i]; }
    }
    out.push(to);
    return out;
  }
  /** Random walkable point (for patrols). */
  randomPoint(rnd: () => number): Vec2 {
    for (let k = 0; k < 200; k++) { const c = 1 + Math.floor(rnd() * (this.cols - 2)), r = 1 + Math.floor(rnd() * (this.rows - 2)); if (!this.blocked[r * this.cols + c]) return this.center(c, r); }
    return { x: 0, z: 0 };
  }
}

/** Ray vs boxes: distance to the first hit along a normalized direction, or Infinity. */
export function rayBoxes(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, boxes: Box[], maxDist = 200) {
  let best = maxDist;
  for (const b of boxes) {
    let t0 = 0, t1 = best;
    for (const [o, dd, lo, hi] of [[ox, dx, b.minX, b.maxX], [oy, dy, b.minY, b.maxY], [oz, dz, b.minZ, b.maxZ]] as const) {
      if (Math.abs(dd) < 1e-9) { if (o < lo || o > hi) { t0 = Infinity; break; } continue; }
      let a = (lo - o) / dd, c = (hi - o) / dd; if (a > c) [a, c] = [c, a];
      t0 = Math.max(t0, a); t1 = Math.min(t1, c); if (t0 > t1) { t0 = Infinity; break; }
    }
    if (t0 < best) best = t0;
  }
  return best;
}
