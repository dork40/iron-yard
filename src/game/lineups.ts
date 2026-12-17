// Grenade lineups: fixed stand spots + targets per map. The aim for each one is SOLVED at load time with the same
// throw/bounce physics the game uses (ironyard.ts updateNades / server game.ts), so a lineup always lands where it says
// as long as you stand on the spot, stand still and match the aim marker. Lineups whose solve misses are dropped.
import type { ArenaMapId, Box } from "./map-data";
import type { NadeKind } from "./weapons";

export type LineupDef = { map: ArenaMapId; kind: NadeKind; name: string; stand: [number, number]; target: [number, number]; side?: "attack" | "defend" };
export type Lineup = LineupDef & { yaw: number; pitch: number; lands: [number, number, number]; error: number };

export const LINEUP_DEFS: LineupDef[] = [
  // Sandstone (T spawn south, CT north; A north-east via long, B north-west via tunnels)
  { map: "sandstone", kind: "smoke", name: "Xbox (cross to catwalk)", stand: [1, 26], target: [3, 8], side: "attack" },
  { map: "sandstone", kind: "smoke", name: "CT mid", stand: [0, 4], target: [0, -20], side: "attack" },
  { map: "sandstone", kind: "flash", name: "Pop flash over long doors", stand: [24, 34], target: [24, 22], side: "attack" },
  { map: "sandstone", kind: "smoke", name: "Long cross", stand: [40, 12], target: [40, -24], side: "attack" },
  { map: "sandstone", kind: "molotov", name: "A car", stand: [40, -6], target: [41, -21], side: "attack" },
  { map: "sandstone", kind: "he", name: "A site boxes", stand: [24, -28], target: [34, -40], side: "attack" },
  { map: "sandstone", kind: "smoke", name: "B site cross (from tunnels)", stand: [-33, -14], target: [-33, -38], side: "attack" },
  { map: "sandstone", kind: "molotov", name: "B back plat", stand: [-33, -24], target: [-42, -44], side: "attack" },
  { map: "sandstone", kind: "flash", name: "B site entry", stand: [-33, -12], target: [-33, -34], side: "attack" },
  { map: "sandstone", kind: "molotov", name: "Upper tunnels (retake)", stand: [-33, -40], target: [-33, -22], side: "defend" },
  { map: "sandstone", kind: "smoke", name: "Mid doors (from CT)", stand: [0, -42], target: [0, -16], side: "defend" },
  { map: "sandstone", kind: "molotov", name: "Long push (from A ramp)", stand: [40, -28], target: [40, -6], side: "defend" },
  // Iron Yard (container lanes)
  { map: "iron-yard", kind: "smoke", name: "Crane mid", stand: [-18, 18], target: [0, 4] },
  { map: "iron-yard", kind: "molotov", name: "B site default", stand: [-2, -8], target: [20, -20] },
  { map: "iron-yard", kind: "flash", name: "A pop", stand: [-12, 16], target: [-4, 4] },
];

const STEP = 1 / 60, G = 9, SPEED = 17, EYE = 1.62;
const fuse = (k: NadeKind) => (k === "smoke" ? 2200 : k === "molotov" ? 2000 : 1600);
/** Same integration as the game: launch from the eye along aimDir(yaw, pitch + .12) at 17 m/s, gravity 16, bounces. */
export function simulateThrow(boxes: Box[], from: [number, number, number], yaw: number, pitch: number, kind: NadeKind): [number, number, number] {
  const p0 = pitch + .12, dx = -Math.sin(yaw) * Math.cos(p0), dy = Math.sin(p0), dz = -Math.cos(yaw) * Math.cos(p0);
  let x = from[0] + dx * .5, y = from[1] + dy * .5, z = from[2] + dz * .5, vx = dx * SPEED, vy = dy * SPEED, vz = dz * SPEED;
  for (let t = 0; t < fuse(kind); t += STEP * 1000) {
    vy -= G * STEP; let nx = x + vx * STEP, ny = y + vy * STEP, nz = z + vz * STEP;
    if (ny < .05) { ny = .05; vy *= -.35; vx *= .6; vz *= .6; }
    let hitTop = false, same = false;
    for (const b of boxes) if (nx > b.minX && nx < b.maxX && nz > b.minZ && nz < b.maxZ && ny > b.minY && ny < b.maxY) {
      if (x <= b.minX || x >= b.maxX) vx *= -.45; else if (z <= b.minZ || z >= b.maxZ) vz *= -.45; else { vy *= -.35; ny = b.maxY + .05; hitTop = true; }
      nx = x; ny = hitTop ? y : y; nz = z; same = true; break;
    }
    const landed = kind === "molotov" && (y <= .06 || ny <= .06 || (same && vy >= 0 && Math.abs(vy) < 6));
    x = nx; y = ny; z = nz;
    if (landed) break;
  }
  return [x, y, z];
}

/** Solve every lineup for a map against its solid boxes. Pure and deterministic (cache per map). */
const cache = new Map<string, Lineup[]>();
export function lineupsFor(map: ArenaMapId, boxes: Box[], maxError = 1.6): Lineup[] {
  const hit = cache.get(map); if (hit) return hit;
  const out: Lineup[] = [];
  for (const d of LINEUP_DEFS) {
    if (d.map !== map) continue;
    let floor = 0; for (const b of boxes) if (b.walk && d.stand[0] > b.minX && d.stand[0] < b.maxX && d.stand[1] > b.minZ && d.stand[1] < b.maxZ) floor = Math.max(floor, b.maxY);
    const from: [number, number, number] = [d.stand[0], floor + EYE, d.stand[1]];
    const yaw0 = Math.atan2(-(d.target[0] - d.stand[0]), -(d.target[1] - d.stand[1]));
    let best = { yaw: yaw0, pitch: 0, lands: [0, 0, 0] as [number, number, number], error: Infinity };
    const tryAim = (yaw: number, pitch: number) => { const l = simulateThrow(boxes, from, yaw, pitch, d.kind), e = Math.hypot(l[0] - d.target[0], l[2] - d.target[1]); if (e < best.error) best = { yaw, pitch, lands: l, error: e }; };
    for (let pitch = -.4; pitch <= 1.3; pitch += .02) for (let dy = -.08; dy <= .081; dy += .02) tryAim(yaw0 + dy, pitch);
    const c = { ...best }; // refine around the best coarse aim
    for (let pitch = c.pitch - .02; pitch <= c.pitch + .02; pitch += .002) for (let dy = -.02; dy <= .0201; dy += .002) tryAim(c.yaw + dy, pitch);
    if (best.error <= maxError) out.push({ ...d, ...best, yaw: +best.yaw.toFixed(4), pitch: +best.pitch.toFixed(4), error: +best.error.toFixed(2) });
  }
  cache.set(map, out); return out;
}
