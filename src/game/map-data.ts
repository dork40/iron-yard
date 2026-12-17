// Iron Yard map layouts as plain data (no three.js), shared by the client and the online server.
// Coordinates are three.js world meters: x right, z toward the camera at yaw 0, y up. Rotation is in quarter turns.
// `server/src/map-data.ts` is a generated copy (npm run sync:maps) so the authority uses the same walls.

export type ArenaMapId = "sandstone" | "iron-yard" | "freight-terminal" | "foundry" | "aim-range" | "cistern" | "aim-yard" | "kasbah" | "hop-yard";
export type PropId =
  | "container_blue" | "container_red" | "container_green" | "container_orange" | "crate" | "crate_small"
  | "barrel_red" | "barrel_blue" | "barrier" | "sandbags" | "pallets" | "lightpole" | "crane" | "forklift" | "wall"
  | "car_sedan" | "car_wreck" | "wood_door_open" | "awning" | "pot_large" | "barrel_wood" | "crate_stack";
export type Placement = { p: PropId; x: number; z: number; r?: 0 | 1 | 2 | 3; y?: number };
/** walk: a floor/stair/platform you can stand on (bots path over it; the step-up system handles the climb). */
export type Box = { minX: number; maxX: number; minY: number; maxY: number; minZ: number; maxZ: number; walk?: boolean };
export type Atmosphere = {
  skyTop: string; skyHorizon: string; fog: string; fogNear: number; fogFar: number; sun: string; sunIntensity: number;
  sunDir: [number, number, number]; ambient: string; ground: string; lampColor: string; exposure: number; night?: boolean;
};
export type Block = { x0: number; x1: number; z0: number; z1: number; h: number; y?: number; m: "sand" | "plaster" | "stone" | "brick" | "wood" | "metal"; walk?: boolean };
export type Rect = [number, number, number, number]; // minX, maxX, minZ, maxZ
export type MapData = {
  id: ArenaMapId; name: string; description: string; size: [number, number]; ground: "concrete" | "asphalt" | "sand";
  props: Placement[]; blocks?: Block[];
  /** attackers spawn here (and may buy here), defenders there */
  playerSpawns: [number, number, number][]; botSpawns: [number, number, number][];
  sites: { name: "A" | "B"; rect: Rect }[]; buyZones: { attack: Rect; defend: Rect };
  atmosphere: Atmosphere;
};

/** Half sizes (x, y, z) of each prop's solid footprint, matching the Blender models (assets/build_assets.py). */
export const footprints: Record<PropId, [number, number, number]> = {
  container_blue: [1.22, 1.3, 3.03], container_red: [1.22, 1.3, 3.03], container_green: [1.22, 1.3, 3.03], container_orange: [1.22, 1.3, 3.03],
  crate: [.6, .6, .6], crate_small: [.4, .4, .4], barrel_red: [.3, .44, .3], barrel_blue: [.3, .44, .3], barrier: [.3, .41, 1.5],
  sandbags: [.36, .36, 1.2], pallets: [.6, .7, .5], lightpole: [.25, 3.5, .25], crane: [.45, 4, 1.6], forklift: [.62, .9, 1.15], wall: [.2, 2.5, 3],
  car_sedan: [.9, .7, 2.24], car_wreck: [.9, .7, 2.24], wood_door_open: [.8, 1.6, .11], awning: [1.5, .3, .95], pot_large: [.38, .5, .38],
  barrel_wood: [.32, .45, .32], crate_stack: [1.1, .95, .55],
};
const CONTAINER_H = 2.59;

const ring = (w: number, d: number): Placement[] => {
  // perimeter: 6 m wall panels on all four sides
  const out: Placement[] = [];
  for (let z = -d / 2 + 3; z < d / 2; z += 6) { out.push({ p: "wall", x: -w / 2, z, r: 2 }, { p: "wall", x: w / 2, z }); }
  for (let x = -w / 2 + 3; x < w / 2; x += 6) { out.push({ p: "wall", x, z: -d / 2, r: 1 }, { p: "wall", x, z: d / 2, r: 3 }); }
  return out;
};
// ── Sandstone: a fan-made layout homage to the classic two-site desert town (original textures/models) ──
// North is -Z. About 96 x 100 m. T spawn south, CT spawn north between the sites, A north-east up Long, B north-west via tunnels.
const SAND_OPEN: Rect[] = [
  [-6, 12, 38, 48],     // T spawn
  [12, 27, 34, 44],     // outside long
  [21, 27, 24, 34],     // long doors passage (doors at z 28)
  [21, 44, 14, 24],     // long corner (behind the doors, blue container)
  [37, 45, 24, 32],     // pit
  [35, 45, -31, 14],    // long A lane (10 m) (ramp at the top)
  [27, 45, -47, -31],   // A site (raised 2 m, 18 x 16)
  [6, 13, -49, -44],    // CT spawn -> A
  [9, 13, -44, -34],    // CT -> A, south leg
  [13, 27, -38, -34],   // CT ramp up to A
  [-6, 6, -49, -39],    // CT spawn
  [-4, 4, -39, -13],    // CT mid
  [-3, 4, -13, 30],     // mid (7 m)
  [-6, -1, 30, 38],     // suicide (T spawn -> top mid)
  [2, 8, 30, 38],       // top mid entrance
  [7, 11, -25, 4],      // catwalk (raised 1.2 m, 4 m wide)
  [3, 7, 0, 4],         // catwalk stairs from mid (by Xbox)
  [3, 7, -10, 0],       // low wall mid | catwalk (filled explicitly)
  [7, 31, -31, -25],    // A short (stairs up into A)
  [-23, -4, -28, -23],  // mid to B
  [-17, -6, -49, -44],  // CT spawn -> B
  [-23, -17, -49, -23], // CT -> B corridor
  [-27, -23, -36, -31], // B doors
  [-27, -23, -46, -43], // B window (sill + lintel explicit)
  [-46, -27, -48, -31], // B site
  [-36, -30, -31, -16], // B tunnels exit
  [-38, -26, -16, -7],  // tunnel junction
  [-26, -3, -11, -7],   // lower tunnels -> lower mid
  [-36, -30, -7, 32],   // upper tunnels (6 m)
  [-36, -6, 32, 40],    // outside tunnels
];
function sandstoneBlocks(): Block[] {
  const [minX, maxX, minZ, maxZ] = [-48, 48, -50, 50], cols = maxX - minX, rows = maxZ - minZ;
  const open = (x: number, z: number) => SAND_OPEN.some(([a, b, c, d]) => x > a && x < b && z > c && z < d);
  const solid = Array.from({ length: rows }, (_, r) => Array.from({ length: cols }, (_, c) => !open(minX + c + .5, minZ + r + .5)));
  const used = solid.map(row => row.map(() => false)), out: Block[] = [], mats: Block["m"][] = ["sand", "plaster", "sand", "stone", "plaster", "sand", "brick"];
  let s = 20261128; const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    if (!solid[r][c] || used[r][c]) continue;
    let w = 1; while (c + w < cols && solid[r][c + w] && !used[r][c + w] && w < 12) w++;
    let h = 1; grow: while (r + h < rows && h < 12) { for (let k = 0; k < w; k++) if (!solid[r + h][c + k] || used[r + h][c + k]) break grow; h++; }
    for (let rr = r; rr < r + h; rr++) for (let k = 0; k < w; k++) used[rr][c + k] = true;
    const x0 = minX + c, z0 = minZ + r, edge = x0 <= minX || z0 <= minZ || x0 + w >= maxX || z0 + h >= maxZ;
    out.push({ x0, x1: x0 + w, z0, z1: z0 + h, h: edge ? 9 : 5.5 + Math.floor(rnd() * 4), m: mats[Math.floor(rnd() * mats.length)] });
  }
  const F = (x0: number, x1: number, z0: number, z1: number, h: number, m: Block["m"] = "stone"): Block => ({ x0, x1, z0, z1, h, m, walk: true });
  /** n steps of 0.4 m rising along +x / -x / +z / -z across the rect. */
  const stairs = (x0: number, x1: number, z0: number, z1: number, dir: "+x" | "-x" | "+z" | "-z", base: number, n: number): Block[] =>
    Array.from({ length: n }, (_, i) => {
      const a = i / n, bnd = (i + 1) / n, h = base + .4 * (i + 1);
      // each step is its own tread (no overlap) so the faces never z-fight
      if (dir === "+x") return F(x0 + (x1 - x0) * a, x0 + (x1 - x0) * bnd, z0, z1, h);
      if (dir === "-x") return F(x1 - (x1 - x0) * bnd, x1 - (x1 - x0) * a, z0, z1, h);
      if (dir === "+z") return F(x0, x1, z0 + (z1 - z0) * a, z0 + (z1 - z0) * bnd, h);
      return F(x0, x1, z1 - (z1 - z0) * bnd, z1 - (z1 - z0) * a, h);
    });
  out.push(
    // A site platform (2 m) + ramp up from long (3 steps going north) + CT ramp (going east) + goose ledge
    F(27, 45, -47, -31, 2), ...stairs(35, 45, -31, -26, "-z", .8, 3), ...stairs(17, 27, -38, -34, "+x", 0, 5),
    { x0: 40, x1: 44.98, z0: -46.98, z1: -43, y: 2, h: .4, m: "sand", walk: true }, // goose ledge
    // long is a raised lane (0.8 m): two steps up behind the long doors; the pit sinks back to street level
    ...stairs(21, 27, 24, 26.6, "-z", 0, 2), F(21, 44, 14, 24, .8), F(35, 45, -26, 14, .8), F(37, 40, 24, 25.4, .4, "sand"),
    // catwalk at 1.2 m: stairs up from mid, the walkway, A short at 1.2 -> 1.6 -> 2.0 into A
    ...stairs(3, 7, 0, 4, "+x", 0, 3), F(7, 11, -25, 4, 1.2), F(7, 19, -31, -25, 1.2), F(19, 21, -31, -25, 1.6), F(21, 31, -31, -25, 2),
    { x0: 3, x1: 7, z0: -10, z1: 0, h: 1.8, m: "plaster" }, // low wall between mid and catwalk (look/drop over it)
    // B back plat (two steps)
    F(-46, -39, -48, -41, .4), { x0: -45.98, x1: -41, z0: -47.98, z1: -44, y: .4, h: .4, m: "stone", walk: true },
    // mid doors: two plank leaves with a ~2.2 m gap, stone frame and lintel
    { x0: -3, x1: -1.1, z0: -13.4, z1: -12.6, h: 3.2, m: "wood" }, { x0: 1.1, x1: 4, z0: -13.4, z1: -12.6, h: 3.2, m: "wood" },
    { x0: -4.4, x1: 4.4, z0: -14, z1: -12, y: 3.2, h: 3.1, m: "stone" },
    // long doors (z 28): leaves + lintel
    { x0: 21, x1: 22.8, z0: 27.6, z1: 28.4, h: 3.2, m: "wood" }, { x0: 25.2, x1: 27, z0: 27.6, z1: 28.4, h: 3.2, m: "wood" },
    { x0: 20.6, x1: 27.4, z0: 27, z1: 29, y: 3.2, h: 3.1, m: "stone" },
    // B doors lintel (big double doors, both leaves swung open) + B window sill and lintel
    { x0: -27.4, x1: -22.6, z0: -36.4, z1: -30.6, y: 3.8, h: 2.6, m: "stone" },
    { x0: -27, x1: -23, z0: -46, z1: -43, h: 1.1, m: "brick" }, { x0: -27, x1: -23, z0: -46, z1: -43, y: 2.5, h: 3.8, m: "brick" },
    // arches over the open connections
    { x0: -6.4, x1: -.6, z0: 37, z1: 39, y: 4, h: 3, m: "stone" },          // T spawn -> suicide
    { x0: 1.6, x1: 8.4, z0: 37, z1: 39, y: 4, h: 3, m: "stone" },           // top mid
    { x0: -4.4, x1: 4.4, z0: -40, z1: -38, y: 4.4, h: 3, m: "stone" },      // CT mid -> CT spawn
    { x0: -36.4, x1: -29.6, z0: -32, z1: -30, y: 3.4, h: 3, m: "stone" },   // B tunnels exit
    { x0: -6.6, x1: -5.4, z0: -49, z1: -44, y: 4, h: 3, m: "stone" },       // CT -> B
    { x0: 5.4, x1: 6.6, z0: -49, z1: -44, y: 4, h: 3, m: "stone" },         // CT -> A
    { x0: 11.6, x1: 27.4, z0: 33, z1: 35, y: 4.2, h: 3, m: "stone" },       // outside long
    // tunnel ceilings (upper tunnels, junction, lower tunnels)
    { x0: -36, x1: -30, z0: -7, z1: 26, y: 3.4, h: .6, m: "stone" }, { x0: -38, x1: -26, z0: -16, z1: -7, y: 3.4, h: .6, m: "stone" },
    { x0: -26, x1: -3.5, z0: -11, z1: -7, y: 3.2, h: .6, m: "stone" },
  );
  return out;
}

/** Fill everything that isn't an open walkway with 1 m-grid wall blocks (same approach as Sandstone). */
function carveBlocks(bounds: [number, number, number, number], open: Rect[], seed: number, mats: Block["m"][], edgeH: number, h: [number, number]): Block[] {
  const [minX, maxX, minZ, maxZ] = bounds, cols = maxX - minX, rows = maxZ - minZ;
  const isOpen = (x: number, z: number) => open.some(([a, b, c, d]) => x > a && x < b && z > c && z < d);
  const solid = Array.from({ length: rows }, (_, r) => Array.from({ length: cols }, (_, c) => !isOpen(minX + c + .5, minZ + r + .5)));
  const used = solid.map(row => row.map(() => false)), out: Block[] = [];
  let s = seed; const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    if (!solid[r][c] || used[r][c]) continue;
    let w = 1; while (c + w < cols && solid[r][c + w] && !used[r][c + w] && w < 10) w++;
    let hh = 1; grow: while (r + hh < rows && hh < 10) { for (let k = 0; k < w; k++) if (!solid[r + hh][c + k] || used[r + hh][c + k]) break grow; hh++; }
    for (let rr = r; rr < r + hh; rr++) for (let k = 0; k < w; k++) used[rr][c + k] = true;
    const x0 = minX + c, z0 = minZ + r, edge = x0 <= minX || z0 <= minZ || x0 + w >= maxX || z0 + hh >= maxZ;
    out.push({ x0, x1: x0 + w, z0, z1: z0 + hh, h: edge ? edgeH : h[0] + Math.floor(rnd() * (h[1] - h[0] + 1)), m: mats[Math.floor(rnd() * mats.length)] });
  }
  return out;
}

// ── Cistern (Wingman, 2v2): one bombsite in a walled pumping yard. ~48 x 44 m. T spawn south, CT spawn north-west.
// Two ways onto A (the long east lane and the short mid tunnel) plus a west flank that loops to CT. Original layout.
const CISTERN_OPEN: Rect[] = [
  [-10, 10, 14, 21],   // T spawn
  [10, 20, 4, 21],     // A long (10 m) ...
  [12, 20, -7, 4],     // ... turning north into the site
  [4, 21, -21, -7],    // A site yard (17 x 14)
  [-4, 2, -2, 14],     // short / mid tunnel (6 m)
  [-4, 4, -10, -2],    // short -> site connector
  [-21, -6, -21, -10], // CT spawn
  [-6, 4, -21, -15],   // CT -> site
  [-12, -4, -10, -2],  // CT -> mid
  [-21, -10, -1, 21],  // west flank (T side)
  [-21, -14, -10, -1], // flank -> CT
];
function cisternBlocks(): Block[] {
  const out = carveBlocks([-24, 24, -22, 22], CISTERN_OPEN, 4419, ["brick", "plaster", "stone", "brick", "metal"], 8, [5, 7]);
  out.push(
    // tunnel roof over short, the pump-house (metal shed) roof on site, arches
    { x0: -4, x1: 2, z0: 2, z1: 12, y: 3.4, h: .6, m: "stone" },
    { x0: 14, x1: 21, z0: -21, z1: -15, y: 3.2, h: .4, m: "metal" }, { x0: 14, x1: 14.4, z0: -21, z1: -18, h: 3.2, m: "metal" },
    { x0: 9.6, x1: 20.4, z0: 3.02, z1: 4.98, y: 4, h: 3, m: "stone" },     // arch: long -> site turn
    { x0: -12.4, x1: -3.6, z0: -11, z1: -9, y: 3.6, h: 3, m: "stone" }, // arch: CT -> mid
    // raised metal catwalk along the site's west wall (stairs up from the connector)
    { x0: 4.02, x1: 7, z0: -18, z1: -11.5, h: 1.2, m: "metal", walk: true }, { x0: 4.02, x1: 7, z0: -11.5, z1: -10, h: .8, m: "metal", walk: true }, { x0: 4.02, x1: 7, z0: -10, z1: -8.5, h: .4, m: "metal", walk: true },
    // low walls (crouch cover) on long
    { x0: 15, x1: 18, z0: 12, z1: 12.6, h: 1.1, m: "brick" },
  );
  return out;
}
const cisternProps: Placement[] = [
  // site: containers (climbable cover), crates, the pump-house barrels
  { p: "container_orange", x: 12, z: -12, r: 1 }, { p: "crate_stack", x: 18, z: -9, r: 1 }, { p: "crate", x: 9, z: -18 }, { p: "crate", x: 9, z: -18, y: 1.2 },
  { p: "barrel_blue", x: 17, z: -19.5 }, { p: "barrel_red", x: 18.2, z: -19.6 }, { p: "barrel_blue", x: 19.4, z: -19.4 },
  // long: car wreck and pallets
  { p: "car_wreck", x: 13, z: 8 }, { p: "pallets", x: 18.6, z: -3 }, { p: "barrel_wood", x: 11, z: 19.5 },
  // T spawn / short
  { p: "crate", x: -8.5, z: 19.5 }, { p: "crate_small", x: -7.4, z: 19.8 }, { p: "forklift", x: 8, z: 19.4, r: 1 }, { p: "sandbags", x: -1, z: -4.6, r: 1 },
  // flank + CT
  { p: "container_blue", x: -15.5, z: 10 }, { p: "crate_stack", x: -18, z: -6, r: 1 }, { p: "barrel_red", x: -19.8, z: -19.5 }, { p: "crate", x: -9, z: -19.5 },
  { p: "lightpole", x: -20.5, z: 14.5 }, { p: "lightpole", x: 19.4, z: 1 },
];

// ── Aim Yard (1v1 aim duels): a symmetric walled courtyard, crouch walls and pillars, long middle sightline.
const AIM_YARD_BLOCKS: Block[] = [
  ...[-1, 1].flatMap(s => [
    { x0: s * 6 - .4, x1: s * 6 + .4, z0: -4, z1: 4, h: 1.1, m: "brick" as const },             // crouch walls
    { x0: s * 12 - 1, x1: s * 12 + 1, z0: s * 6 - 1, z1: s * 6 + 1, h: 4, m: "stone" as const },  // pillars (staggered)
    { x0: s * 12 - 1, x1: s * 12 + 1, z0: -s * 7 - 1, z1: -s * 7 + 1, h: 4, m: "stone" as const },
    { x0: s * 17 - 3, x1: s * 17 + 3, z0: -.3, z1: .3, h: 2.2, m: "plaster" as const },          // spawn screens
  ]),
  { x0: -1.2, x1: 1.2, z0: -1.2, z1: 1.2, h: 2.6, m: "brick" },  // centre block
  { x0: -23, x1: -22, z0: -15, z1: 15, h: 6, m: "stone" }, { x0: 22, x1: 23, z0: -15, z1: 15, h: 6, m: "stone" },
  { x0: -22, x1: 22, z0: -15, z1: -14, h: 6, m: "stone" }, { x0: -22, x1: 22, z0: 14, z1: 15, h: 6, m: "stone" },
];


// ── Kasbah: second full-size bomb map (~96 x 100 m), original three-lane layout in a walled old quarter.
// T spawn south, CT spawn north. A (north-east) via the long A main lane or mid -> connector; B (north-west) via the
// B lane or mid -> B short. Sized to the same gates as Sandstone (sites ~18 x 16, mid 7 m, T->site ~14-17 s, CT->site ~6-8 s).
const KASBAH_OPEN: Rect[] = [
  [-12, 12, 38, 48],    // T spawn
  [12, 30, 32, 42],     // T -> A main bend
  [30, 38, -24, 42],    // A main (8 m)
  [26, 45, -41, -24],   // A site (19 x 17)
  [-4, 3, -14, 38],     // mid (7 m)
  [3, 26, -21, -15],    // connector (mid -> A)
  [-6, 10, -48, -36],   // CT spawn
  [10, 26, -45, -38],   // CT -> A
  [-3, 3, -36, -14],    // CT -> mid
  [-44, -27, -41, -24], // B site (17 x 17)
  [-27, -6, -48, -44],  // CT -> B (along the north wall)
  [-31, -25, -44, -40], // B doors
  [-30, -12, 40, 47],   // T spawn -> B lane
  [-38, -30, -24, 47],  // B lane (8 m)
  [-30, -4, -12, -6],   // B short (mid -> B lane)
];
function kasbahBlocks(): Block[] {
  const out = carveBlocks([-48, 48, -50, 50], KASBAH_OPEN, 77031, ["plaster", "sand", "brick", "plaster", "stone", "sand"], 10, [6, 9]);
  const F = (x0: number, x1: number, z0: number, z1: number, h: number, m: Block["m"] = "stone", y?: number): Block => ({ x0, x1, z0, z1, h, m, walk: true, ...(y !== undefined ? { y } : {}) });
  out.push(
    // A site plateau (1.2 m) with steps up from A main (south) and from the connector (west)
    F(30.02, 44.98, -40.98, -28, 1.2), F(30.02, 37.98, -28, -26.5, .8), F(30.02, 37.98, -26.5, -25, .4),
    F(27, 29.98, -20.98, -15.02, .4, "wood"), // wooden ramp boards at the connector mouth
    // B site back platform and a wooden balcony walkway over B lane
    F(-43.98, -36, -40.98, -35, .8), { x0: -43.98, x1: -36, z0: -35, z1: -33.5, h: .4, m: "stone", walk: true },
    F(-38, -34, -6, 6, 2.6, "wood"), F(-34, -30, -6, -2, 2.2, "wood"), F(-34, -30, -2, 2, 1.8, "wood"), F(-34, -30, 2, 6, 1.4, "wood"), F(-34, -30, 6, 8, 1.0, "wood"), F(-34, -30, 8, 10, .6, "wood"), F(-34, -30, 10, 12, .2, "wood"), // balcony + stairs from B lane
    // archways (lintels) over the lane mouths
    { x0: 29.6, x1: 38.4, z0: 30.02, z1: 31.98, y: 4.2, h: 2.7, m: "stone" }, { x0: -4.4, x1: 3.4, z0: -14.98, z1: -13.02, y: 4, h: 2.7, m: "stone" },
    { x0: -38.4, x1: -29.6, z0: -24.98, z1: -23.02, y: 4.2, h: 2.7, m: "stone" }, { x0: -3.4, x1: 3.4, z0: -36.98, z1: -35.02, y: 4, h: 2.7, m: "stone" },
    // low walls and planters as cover
    { x0: -1.5, x1: 1.5, z0: 10, z1: 10.6, h: 1.1, m: "brick" }, { x0: 33, x1: 35, z0: 4, z1: 6, h: 1.0, m: "brick" }, { x0: -35, x1: -33, z0: 20, z1: 22, h: 1.0, m: "brick" },
  );
  return out;
}
const kasbahProps: Placement[] = [
  // A: site boxes, a parked car at the top of A main, awning
  { p: "crate_stack", x: 36, z: -33, y: 1.2 }, { p: "crate", x: 41, z: -37, y: 1.2 }, { p: "crate", x: 41, z: -37, y: 2.4 }, { p: "barrel_wood", x: 43.5, z: -30, y: 1.2 },
  { p: "car_sedan", x: 34, z: -12 }, { p: "awning", x: 34, z: 20, y: 2.7, r: 1 }, { p: "pot_large", x: 31, z: 28 },
  // mid + connector
  { p: "car_wreck", x: -.5, z: 22 }, { p: "crate", x: 1.8, z: -2 }, { p: "barrel_wood", x: 10, z: -16.5 }, { p: "crate_stack", x: 20, z: -19.6 },
  // CT
  { p: "crate_stack", x: -6, z: -46.5 }, { p: "container_green", x: 15, z: -41.5, r: 1 }, { p: "barrel_wood", x: -20, z: -46.8 },
  // B: site, lane, short
  { p: "car_sedan", x: -40, z: -30, r: 1 }, { p: "crate_stack", x: -31, z: -37 }, { p: "crate", x: -40, z: -26.5 }, { p: "pot_large", x: -28, z: -40.5 },
  { p: "wood_door_open", x: -30.4, z: -10.6, r: 1 }, { p: "barrel_wood", x: -36.5, z: 30 }, { p: "crate", x: -36.5, z: 14 },
  // T side
  { p: "crate_stack", x: 8, z: 46.5 }, { p: "car_wreck", x: -20, z: 44, r: 1 }, { p: "awning", x: -5, z: 39, y: 2.9 },
];

// ── Hop Yard: a bunny-hop course over a sand pit. Touch the sand and you go back to the last checkpoint pad.
// (Bhop only — the movement code has no sloped surfaces, so there is no surf ramp.)
export const HOP_PADS: { x: number; z: number; w: number; d: number; y: number; check?: boolean; finish?: boolean }[] = (() => {
  const pads: { x: number; z: number; w: number; d: number; y: number; check?: boolean; finish?: boolean }[] = [{ x: 0, z: 54, w: 10, d: 8, y: 2, check: true }];
  let z = 48, s = 9101; const r = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  for (let i = 0; i < 20; i++) {
    const gap = 1.8 + Math.min(1.1, i * .06) + r() * .4, size = Math.max(1.8, 3 - i * .06), x = Math.sin(i * .9) * 4 + (r() - .5) * 1.2;
    z -= gap + size / 2; const check = i % 6 === 5; pads.push({ x: +x.toFixed(2), z: +z.toFixed(2), w: check ? 6 : size, d: check ? 5 : size, y: 2 + (i % 3) * .3, check }); z -= size / 2;
  }
  pads.push({ x: 0, z: z - 6, w: 10, d: 8, y: 2, finish: true });
  return pads;
})();
const sandstoneProps: Placement[] = [
  // long: the blue container behind the doors, A car at the top of long, pit cover
  { p: "container_blue", x: 31, z: 18.5, r: 1, y: .8 }, { p: "car_sedan", x: 41, z: -21, y: .8 }, { p: "crate_stack", x: 42, z: 29, r: 1 },
  { p: "wood_door_open", x: 21.2, z: 29.4, r: 1 }, { p: "barrel_wood", x: 36, z: 0, y: .8 }, { p: "barrel_wood", x: 44.4, z: -8, y: .8 }, { p: "pot_large", x: 44.4, z: 10, y: .8 },
  // A site: boxes on the plat, goose barrels, A short cover
  { p: "crate_stack", x: 35, z: -40, y: 2 }, { p: "crate", x: 30, z: -44, y: 2 }, { p: "crate", x: 30, z: -44, y: 3.2 }, { p: "crate", x: 31.2, z: -44, y: 2 },
  { p: "barrel_wood", x: 38.5, z: -46.3, y: 2 }, { p: "crate", x: 43.5, z: -36, y: 2 }, { p: "pot_large", x: 28, z: -46.4, y: 2 },
  // mid: Xbox, cover at top mid, car wreck at CT mid
  { p: "crate", x: 2, z: 6 }, { p: "barrel_wood", x: -2.3, z: 26 }, { p: "car_wreck", x: -2.4, z: -30 }, { p: "pot_large", x: -2.3, z: 14 },
  { p: "awning", x: 5, z: 37, y: 2.9 }, { p: "awning", x: 24, z: 31, y: 2.6, r: 1 },
  // CT spawn
  { p: "crate_stack", x: 3, z: -47 }, { p: "barrel_wood", x: -5.4, z: -48.4 }, { p: "awning", x: -5, z: -42, y: 2.6, r: 1 },
  // B site: B car by the doors, boxes, back plat cover, tunnel exit
  { p: "car_sedan", x: -30, z: -40 }, { p: "crate_stack", x: -36, z: -42 }, { p: "crate", x: -33, z: -46 }, { p: "crate", x: -44, z: -34 },
  { p: "wood_door_open", x: -27.9, z: -36.6, r: 0 }, { p: "wood_door_open", x: -27.9, z: -31.4, r: 0 }, { p: "barrel_wood", x: -44.5, z: -46.5, y: .8 },
  { p: "pot_large", x: -29, z: -32 },
  // tunnels + T side
  { p: "barrel_wood", x: -35.4, z: 10 }, { p: "crate", x: -37.3, z: -13 }, { p: "barrel_wood", x: -24, z: -7.5 }, { p: "crate_stack", x: -20, z: 38.8 },
  { p: "car_wreck", x: 8, z: 46.5, r: 1 }, { p: "pot_large", x: -5.2, z: 47.2 }, { p: "barrel_wood", x: 25, z: 42.5 }, { p: "crate", x: 18, z: 36.5 },
];
const mirror = (list: Placement[]): Placement[] => list.flatMap(o => [o, { ...o, x: -o.x, z: -o.z, r: ((((o.r ?? 0) + 2) % 4) as 0 | 1 | 2 | 3) }]);

export const maps: Record<ArenaMapId, MapData> = {
  sandstone: {
    id: "sandstone", name: "Sandstone", description: "Desert town with two bombsites: long A, mid doors, and the B tunnels.",
    size: [96, 100], ground: "sand",
    blocks: sandstoneBlocks(),
    props: sandstoneProps,
    playerSpawns: [[2, 0, 43], [4, 0, 41], [8, 0, 42], [-2, 0, 45], [0, 0, 41]],
    botSpawns: [[0, 0, -40.5], [-3, 0, -46], [3, 0, -42], [-3, 0, -42], [0, 0, -47]],
    sites: [{ name: "A", rect: [35, 44, -46, -38] }, { name: "B", rect: [-44, -35, -46, -38] }],
    buyZones: { attack: [-6, 12, 38, 48], defend: [-6, 6, -49, -39] },
    atmosphere: { skyTop: "#7fb2e3", skyHorizon: "#ece3cf", fog: "#e8dcc2", fogNear: 55, fogFar: 230, sun: "#fff1d6", sunIntensity: 4.6,
      sunDir: [-0.55, 0.6, 0.4], ambient: "#c4d2e2", ground: "#c9ab7c", lampColor: "#ffd9a0", exposure: 1.05 },
  },
  "iron-yard": {
    id: "iron-yard", name: "Iron Yard", description: "Container lanes under the gantry crane. Mid control decides it.",
    size: [56, 56], ground: "concrete",
    props: [
      ...ring(56, 56),
      // crane straddles the middle lane (its legs are the solid parts)
      { p: "crane", x: 0, z: 0 },
      ...mirror([
        { p: "container_blue", x: -14, z: 8, r: 1 }, { p: "container_red", x: -14, z: 8, r: 1, y: CONTAINER_H },
        { p: "container_green", x: -20, z: -4 }, { p: "container_orange", x: -4, z: 15, r: 1 },
        { p: "crate", x: -9, z: 4 }, { p: "crate_small", x: -9.9, z: 3.2 }, { p: "crate", x: -9, z: 4, y: 1.2 },
        { p: "barrier", x: -2, z: 6, r: 1 }, { p: "barrier", x: 3, z: 9, r: 0 },
        { p: "sandbags", x: -19, z: 17, r: 1 }, { p: "sandbags", x: -15, z: 20 },
        { p: "barrel_red", x: -12.2, z: 12.4 }, { p: "barrel_blue", x: -11.5, z: 13.1 }, { p: "barrel_red", x: -24, z: 4 },
        { p: "pallets", x: -23.5, z: 10 }, { p: "pallets", x: -23.5, z: 11.2 }, { p: "forklift", x: -6, z: 21, r: 1 },
        { p: "lightpole", x: -25, z: -12 }, { p: "crate", x: -18, z: -14 }, { p: "barrier", x: -10, z: -10, r: 1 },
      ]),
    ],
    playerSpawns: [[-21, 0, 22], [-23, 0, 18], [-18, 0, 24]], botSpawns: [[21, 0, -22], [23, 0, -18], [18, 0, -24]],
    sites: [{ name: "A", rect: [-6, 6, -6, 6] }, { name: "B", rect: [14, 26, -26, -14] }], buyZones: { attack: [-26, -14, 14, 26], defend: [14, 26, -26, -14] },
    atmosphere: { skyTop: "#5b86b8", skyHorizon: "#e8c99c", fog: "#cdb796", fogNear: 35, fogFar: 120, sun: "#ffe2b8", sunIntensity: 3.2,
      sunDir: [-0.5, 0.62, 0.35], ambient: "#9fb2c8", ground: "#5a5148", lampColor: "#ffd9a0", exposure: 1.05 },
  },
  "freight-terminal": {
    id: "freight-terminal", name: "Freight Terminal", description: "Long stacked rows and sniper sightlines. Cross carefully.",
    size: [72, 44], ground: "asphalt",
    props: [
      ...ring(72, 44),
      ...mirror([
        { p: "container_blue", x: -24, z: -9 }, { p: "container_blue", x: -24, z: -9, y: CONTAINER_H }, { p: "container_orange", x: -21.4, z: -9 },
        { p: "container_red", x: -10, z: 9 }, { p: "container_green", x: -10, z: 9, y: CONTAINER_H }, { p: "container_green", x: -7.4, z: 9 },
        { p: "container_red", x: -16, z: 0, r: 1 }, { p: "container_blue", x: -3, z: -3, r: 1 },
        { p: "barrier", x: -30, z: 4, r: 1 }, { p: "barrier", x: -20, z: 14, r: 1 }, { p: "barrier", x: -2, z: 14, r: 1 },
        { p: "crate", x: -13, z: -15 }, { p: "crate_small", x: -12, z: -15.6 }, { p: "pallets", x: -28, z: -16 },
        { p: "forklift", x: -18, z: -17, r: 1 }, { p: "barrel_blue", x: -6, z: -12 }, { p: "barrel_red", x: -5.3, z: -12.6 },
        { p: "lightpole", x: -33, z: 0 }, { p: "lightpole", x: -12, z: -20 }, { p: "sandbags", x: -31, z: 15, r: 1 },
      ]),
    ],
    playerSpawns: [[-32, 0, 18], [-30, 0, 14], [-33, 0, 10]], botSpawns: [[32, 0, -18], [30, 0, -14], [33, 0, -10]],
    sites: [{ name: "A", rect: [-6, 6, -6, 6] }, { name: "B", rect: [24, 34, -20, -10] }], buyZones: { attack: [-35, -26, 8, 20], defend: [26, 35, -20, -8] },
    atmosphere: { skyTop: "#3a5f8c", skyHorizon: "#c9d6dc", fog: "#aebdc4", fogNear: 40, fogFar: 140, sun: "#f4f6ff", sunIntensity: 2.6,
      sunDir: [0.3, 0.75, -0.4], ambient: "#a8b8c8", ground: "#3d4246", lampColor: "#e8f0ff", exposure: 1.0 },
  },
  foundry: {
    id: "foundry", name: "Foundry Lot", description: "Tight corners behind the smelter at dusk. Shotgun range.",
    size: [44, 44], ground: "asphalt",
    props: [
      ...ring(44, 44),
      ...mirror([
        { p: "container_orange", x: -6, z: 4 }, { p: "container_red", x: -13, z: -6, r: 1 },
        { p: "crate", x: -2, z: -2 }, { p: "crate", x: -2, z: -2, y: 1.2 }, { p: "crate_small", x: -1, z: -3 },
        { p: "barrier", x: -14, z: 6, r: 1 }, { p: "barrier", x: -8, z: 12 }, { p: "sandbags", x: -16, z: 14, r: 1 },
        { p: "pallets", x: -18, z: -2 }, { p: "pallets", x: -18, z: -.8 }, { p: "barrel_red", x: -11, z: 1 },
        { p: "barrel_red", x: -10.4, z: 1.6 }, { p: "barrel_blue", x: -11.6, z: 1.7 }, { p: "forklift", x: -4, z: 14, r: 1 },
        { p: "lightpole", x: -19, z: 10 }, { p: "crate", x: -8, z: -15 }, { p: "barrier", x: -1, z: 9, r: 1 },
      ]),
    ],
    playerSpawns: [[-17, 0, 18], [-14, 0, 19], [-19, 0, 15]], botSpawns: [[17, 0, -18], [14, 0, -19], [19, 0, -15]],
    sites: [{ name: "A", rect: [-6, 6, -6, 6] }, { name: "B", rect: [10, 20, -20, -10] }], buyZones: { attack: [-20, -10, 12, 20], defend: [10, 20, -20, -12] },
    atmosphere: { skyTop: "#2a2340", skyHorizon: "#e0784a", fog: "#7a4a3c", fogNear: 22, fogFar: 85, sun: "#ff9a5a", sunIntensity: 2.2,
      sunDir: [0.8, 0.22, 0.3], ambient: "#6a5a78", ground: "#3a3331", lampColor: "#ffb36b", exposure: 1.1, night: true },
  },
  cistern: {
    id: "cistern", name: "Cistern", description: "Wingman 2v2: one bombsite by the pump house. Long, short, and a flank.",
    size: [48, 44], ground: "concrete", blocks: cisternBlocks(), props: cisternProps,
    playerSpawns: [[-2, 0, 18], [2, 0, 18], [-5, 0, 16], [5, 0, 16]], botSpawns: [[-14, 0, -16], [-11, 0, -18], [-17, 0, -14], [-14, 0, -13]],
    sites: [{ name: "A", rect: [8, 20, -20, -8] }], buyZones: { attack: [-10, 10, 14, 21], defend: [-21, -6, -21, -10] },
    atmosphere: { skyTop: "#33476b", skyHorizon: "#e5a57a", fog: "#9c7c6a", fogNear: 30, fogFar: 110, sun: "#ffc08a", sunIntensity: 3.3,
      sunDir: [0.6, 0.35, 0.5], ambient: "#a3a8bd", ground: "#5a5048", lampColor: "#ffc98a", exposure: 1.22 },
  },
  "aim-yard": {
    id: "aim-yard", name: "Aim Yard", description: "1v1 aim duels: walled courtyard, crouch walls, pillars, one long lane.",
    size: [44, 28], ground: "concrete", blocks: AIM_YARD_BLOCKS,
    props: [{ p: "crate", x: -3, z: 9 }, { p: "crate", x: 3, z: -9 }, { p: "barrel_red", x: -8, z: -11 }, { p: "barrel_blue", x: 8, z: 11 }],
    playerSpawns: [[-19, 0, 4]], botSpawns: [[19, 0, -4]],
    sites: [], buyZones: { attack: [-22, -14, -14, 14], defend: [14, 22, -14, 14] },
    atmosphere: { skyTop: "#5d8fc4", skyHorizon: "#e2e6e4", fog: "#ccd4d6", fogNear: 50, fogFar: 160, sun: "#fff3dc", sunIntensity: 3.4,
      sunDir: [-0.3, 0.8, 0.5], ambient: "#b4c2d0", ground: "#5d5a55", lampColor: "#ffe2b0", exposure: 1.05 },
  },
  kasbah: {
    id: "kasbah", name: "Kasbah", description: "Walled old quarter: A main, mid to connector, the B lane and its balcony.",
    size: [96, 100], ground: "sand", blocks: kasbahBlocks(), props: kasbahProps,
    playerSpawns: [[0, 0, 43], [3, 0, 41], [-3, 0, 41], [6, 0, 45], [-6, 0, 45]], botSpawns: [[2, 0, -42], [5, 0, -45], [-1, 0, -45], [7, 0, -40], [-3, 0, -40]],
    sites: [{ name: "A", rect: [31, 44, -40, -29] }, { name: "B", rect: [-43, -28, -40, -25] }],
    buyZones: { attack: [-12, 12, 38, 48], defend: [-6, 10, -48, -36] },
    atmosphere: { skyTop: "#6fa4d8", skyHorizon: "#f0dcc0", fog: "#e6d2b2", fogNear: 60, fogFar: 240, sun: "#fff0d4", sunIntensity: 4.3,
      sunDir: [0.5, 0.65, -0.35], ambient: "#c8d0dc", ground: "#c2a073", lampColor: "#ffd9a0", exposure: 1.05 },
  },
  "hop-yard": {
    id: "hop-yard", name: "Hop Yard", description: "Bunny-hop course over the sand pit. Checkpoints every few pads; beat your best time.",
    size: [30, 130], ground: "sand",
    blocks: [
      ...HOP_PADS.map(p => ({ x0: p.x - p.w / 2, x1: p.x + p.w / 2, z0: p.z - p.d / 2, z1: p.z + p.d / 2, h: p.y, m: (p.finish || p.check ? "metal" : "wood") as Block["m"], walk: true })),
      { x0: -16, x1: -15, z0: -65, z1: 65, h: 9, m: "stone" }, { x0: 15, x1: 16, z0: -65, z1: 65, h: 9, m: "stone" },
      { x0: -15, x1: 15, z0: -66, z1: -65, h: 9, m: "stone" }, { x0: -15, x1: 15, z0: 65, z1: 66, h: 9, m: "stone" },
    ],
    props: [],
    playerSpawns: [[0, 2, 55]], botSpawns: [[0, 2, -60]],
    sites: [], buyZones: { attack: [-5, 5, 50, 58], defend: [-5, 5, -64, -56] },
    atmosphere: { skyTop: "#4f86c9", skyHorizon: "#f3d9b0", fog: "#e9cfa8", fogNear: 70, fogFar: 220, sun: "#fff2d8", sunIntensity: 4,
      sunDir: [-0.4, 0.7, 0.4], ambient: "#c4cfdc", ground: "#c9a571", lampColor: "#ffd9a0", exposure: 1.05 },
  },
  // aim trainer range (not a bomb map: the Iron Yard menu hides it from the map list)
  "aim-range": {
    id: "aim-range", name: "Aim Range", description: "Flat practice range with a back wall and a few cover boxes.",
    size: [36, 48], ground: "concrete",
    props: [
      ...ring(36, 48),
      { p: "crate", x: -7, z: -8 }, { p: "crate", x: 7, z: -8 }, { p: "crate", x: 7, z: -8, y: 1.2 },
      { p: "barrier", x: -3, z: -15, r: 1 }, { p: "barrier", x: 4, z: -18, r: 1 }, { p: "crate_small", x: -12, z: -14 },
    ],
    playerSpawns: [[0, 0, 4]], botSpawns: [[0, 0, -14]],
    sites: [], buyZones: { attack: [-4, 4, 0, 8], defend: [-4, 4, -18, -10] },
    atmosphere: { skyTop: "#5b86b8", skyHorizon: "#dfe6ea", fog: "#c9d3d8", fogNear: 60, fogFar: 160, sun: "#fff4e0", sunIntensity: 3,
      sunDir: [-0.4, 0.8, 0.45], ambient: "#b0c0d0", ground: "#5a5a58", lampColor: "#ffe2b0", exposure: 1.05 },
  },
};
export const arenaMapIds = Object.keys(maps) as ArenaMapId[];

/** World-space solid boxes for a map (what players, bots and bullets collide with). */
export function solidBoxes(map: MapData): Box[] {
  const boxes: Box[] = (map.blocks ?? []).map(b => ({ minX: b.x0, maxX: b.x1, minY: b.y ?? 0, maxY: (b.y ?? 0) + b.h, minZ: b.z0, maxZ: b.z1, ...(b.walk ? { walk: true } : {}) }));
  for (const o of map.props) {
    const [hx, hy, hz] = footprints[o.p];
    const swap = (o.r ?? 0) % 2 === 1, ex = swap ? hz : hx, ez = swap ? hx : hz, y0 = o.y ?? 0;
    if (o.p === "crane") { // only the leg frames at each end are solid
      for (const d of [-7, 7]) {
        const [cx, cz] = swap ? [o.x, o.z + d] : [o.x + d, o.z], [sx, sz] = swap ? [1.6, .45] : [.45, 1.6];
        boxes.push({ minX: cx - sx, maxX: cx + sx, minY: 0, maxY: 8, minZ: cz - sz, maxZ: cz + sz });
      }
      continue;
    }
    if (o.p === "lightpole") { boxes.push({ minX: o.x - .25, maxX: o.x + .25, minY: 0, maxY: 7, minZ: o.z - .25, maxZ: o.z + .25 }); continue; }
    boxes.push({ minX: o.x - ex, maxX: o.x + ex, minY: y0, maxY: y0 + hy * 2, minZ: o.z - ez, maxZ: o.z + ez });
  }
  return boxes;
}
