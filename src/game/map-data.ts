// Iron Yard map layouts as plain data (no three.js), shared by the client and the online server.
// Coordinates are three.js world meters: x right, z toward the camera at yaw 0, y up. Rotation is in quarter turns.
// `server/src/map-data.ts` is a generated copy (npm run sync:maps) so the authority uses the same walls.

export type ArenaMapId = "sandstone" | "iron-yard" | "freight-terminal" | "foundry";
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
export type Block = { x0: number; x1: number; z0: number; z1: number; h: number; y?: number; m: "sand" | "plaster" | "stone" | "brick" | "wood"; walk?: boolean };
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
// North is -Z. About 116 x 120 m. T spawn south, CT spawn north between the sites, A north-east up Long, B north-west via tunnels.
const SAND_OPEN: Rect[] = [
  [-8, 20, 42, 57],     // T spawn
  [20, 34, 38, 52],     // outside long
  [26, 32, 26, 38],     // long doors passage (doors at z 30)
  [26, 52, 16, 26],     // long corner (behind the doors, blue container)
  [44, 54, 26, 36],     // pit
  [42, 52, -36, 16],    // long A lane (~10 m) (ramp at the top)
  [24, 54, -57, -36],   // A site (raised 2 m)
  [16, 24, -52, -42],   // CT ramp up to A
  [-8, 16, -57, -40],   // CT spawn
  [-4, 4, -40, -14],    // CT mid
  [-3, 4, -14, 34],     // mid (7 m)
  [-6, -1, 34, 42],     // suicide (T spawn -> top mid)
  [2, 8, 34, 42],       // top mid entrance
  [8, 12, -30, 4],      // catwalk (raised 1.2 m, 4 m wide)
  [4, 8, 0, 4],         // catwalk stairs from mid (by Xbox)
  [4, 8, -10, 0],       // low wall mid | catwalk (filled explicitly)
  [8, 30, -36, -30],    // A short (stairs up into A)
  [-20, -4, -26, -21],  // mid to B
  [-20, -15, -42, -26], // mid to B, north leg
  [-25, -8, -54, -42],  // B doors room / CT -> B
  [-27, -25, -48, -43], // B doors
  [-27, -25, -54, -51], // B window (sill + lintel explicit)
  [-52, -27, -57, -30], // B site
  [-40, -34, -30, -14], // B tunnels exit
  [-42, -28, -14, -4],  // tunnel junction
  [-28, -4, -9, -4],    // lower tunnels -> lower mid
  [-41, -35, -4, 38],   // upper tunnels (6 m)
  [-42, -8, 38, 48],    // outside tunnels
];
function sandstoneBlocks(): Block[] {
  const [minX, maxX, minZ, maxZ] = [-58, 58, -60, 60], cols = maxX - minX, rows = maxZ - minZ;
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
    // A site platform (2 m) + ramp up from long (5 steps going north) + CT ramp (going east) + goose ledge
    F(24, 54, -57, -36, 2), ...stairs(42, 52, -36, -31, "-z", .8, 3), ...stairs(16, 24, -52, -42, "+x", 0, 5),
    { x0: 49, x1: 53.98, z0: -56.98, z1: -52, y: 2, h: .4, m: "sand", walk: true }, // goose ledge
    // long is a raised lane (0.8 m): two steps up behind the long doors; the pit sinks back to street level
    ...stairs(26, 32, 26, 28.6, "-z", 0, 2), F(26, 52, 16, 26, .8), F(42, 52, -31, 16, .8), F(44, 47, 26, 27.4, .4, "sand"),
    // catwalk at 1.2 m: stairs up from mid, the walkway, A short at 1.2 -> 1.6 -> 2.0 into A
    ...stairs(4, 8, 0, 4, "+x", 0, 3), F(8, 12, -30, 4, 1.2), F(8, 20, -36, -30, 1.2), F(20, 22, -36, -30, 1.6), F(22, 30, -36, -30, 2),
    { x0: 4, x1: 8, z0: -10, z1: 0, h: 1.8, m: "plaster" }, // low wall between mid and catwalk (look/drop over it)
    // B back plat (two steps) and the B tunnels exit lip
    F(-52, -44, -57, -48, .4), { x0: -51.98, x1: -46, z0: -56.98, z1: -50, y: .4, h: .4, m: "stone", walk: true },
    // mid doors: two plank leaves with a ~1.6 m gap, stone frame and lintel
    { x0: -3, x1: -1.1, z0: -15.4, z1: -14.6, h: 3.2, m: "wood" }, { x0: 1.1, x1: 4, z0: -15.4, z1: -14.6, h: 3.2, m: "wood" },
    { x0: -4.4, x1: 4.4, z0: -16, z1: -14, y: 3.2, h: 3.1, m: "stone" },
    // long doors (z 30): leaves + lintel
    { x0: 26, x1: 27.8, z0: 29.6, z1: 30.4, h: 3.2, m: "wood" }, { x0: 30.2, x1: 32, z0: 29.6, z1: 30.4, h: 3.2, m: "wood" },
    { x0: 25.6, x1: 32.4, z0: 29, z1: 31, y: 3.2, h: 3.1, m: "stone" },
    // B doors lintel (big double doors, both leaves swung open) + B window sill and lintel
    { x0: -27.4, x1: -24.6, z0: -48.4, z1: -42.6, y: 3.8, h: 2.6, m: "stone" },
    { x0: -27, x1: -25, z0: -54, z1: -51, h: 1.1, m: "brick" }, { x0: -27, x1: -25, z0: -54, z1: -51, y: 2.5, h: 3.8, m: "brick" },
    // arches over the open connections
    { x0: -8.4, x1: -.6, z0: 41, z1: 43, y: 4, h: 3, m: "stone" },          // T spawn -> suicide
    { x0: 1.6, x1: 8.4, z0: 41, z1: 43, y: 4, h: 3, m: "stone" },           // top mid
    { x0: -4.4, x1: 4.4, z0: -41, z1: -39, y: 4.4, h: 3, m: "stone" },      // CT mid -> CT spawn
    { x0: -40.4, x1: -33.6, z0: -31, z1: -29, y: 3.4, h: 3, m: "stone" },   // B tunnels exit
    { x0: -8.6, x1: -7.4, z0: -54, z1: -42, y: 4, h: 3, m: "stone" },       // CT -> B
    { x0: 19.6, x1: 34.4, z0: 37, z1: 39, y: 4.2, h: 3, m: "stone" },        // outside long
    // tunnel ceilings (upper tunnels, junction, lower tunnels)
    { x0: -41, x1: -35, z0: -4, z1: 30, y: 3.4, h: .6, m: "stone" }, { x0: -42, x1: -28, z0: -14, z1: -4, y: 3.4, h: .6, m: "stone" },
    { x0: -28, x1: -4.5, z0: -9, z1: -4, y: 3.2, h: .6, m: "stone" },
  );
  return out;
}
const sandstoneProps: Placement[] = [
  // long: the blue container behind the doors, A car at the top of long, pit cover
  { p: "container_blue", x: 35, z: 19.5, r: 1, y: .8 }, { p: "car_sedan", x: 47.5, z: -26.5, y: .8 }, { p: "crate_stack", x: 50, z: 30, r: 1 },
  { p: "wood_door_open", x: 26.2, z: 31.4, r: 1 }, { p: "barrel_wood", x: 44, z: 2, y: .8 }, { p: "barrel_wood", x: 50.8, z: -8, y: .8 }, { p: "pot_large", x: 51, z: 12, y: .8 },
  // A site: boxes on the plat, goose barrels, A short cover
  { p: "crate_stack", x: 36, z: -46, y: 2 }, { p: "crate", x: 30, z: -52, y: 2 }, { p: "crate", x: 30, z: -52, y: 3.2 }, { p: "crate", x: 31.2, z: -52, y: 2 },
  { p: "barrel_wood", x: 47.5, z: -55.5, y: 2 }, { p: "crate", x: 44, z: -40, y: 2 }, { p: "pot_large", x: 26, z: -55.5, y: 2 },
  // mid: Xbox, cover at top mid, car wreck at CT mid
  { p: "crate", x: 1.8, z: 6 }, { p: "barrel_wood", x: -2.4, z: 30 }, { p: "car_wreck", x: -2.4, z: -32 }, { p: "pot_large", x: -2.4, z: 18 },
  { p: "awning", x: 5, z: 41, y: 2.9 }, { p: "awning", x: 29, z: 33, y: 2.6, r: 1 },
  // CT spawn
  { p: "crate_stack", x: 6, z: -50 }, { p: "barrel_wood", x: -6.8, z: -56 }, { p: "awning", x: -6.5, z: -48, y: 2.6, r: 1 },
  // B site: B car by the doors, boxes, back plat cover, tunnel exit
  { p: "car_sedan", x: -30, z: -40 }, { p: "crate_stack", x: -42, z: -44 }, { p: "crate", x: -36, z: -52 }, { p: "crate", x: -50, z: -38 },
  { p: "wood_door_open", x: -28.2, z: -49.2, r: 0 }, { p: "wood_door_open", x: -28.2, z: -41.8, r: 0 }, { p: "barrel_wood", x: -50.5, z: -55.5, y: .8 },
  { p: "pot_large", x: -33, z: -32 },
  // tunnels + T side
  { p: "barrel_wood", x: -40.4, z: 10 }, { p: "crate", x: -40.6, z: -12.6 }, { p: "barrel_wood", x: -29, z: -5 }, { p: "crate_stack", x: -20, z: 46 },
  { p: "car_wreck", x: 16.5, z: 55.5, r: 1 }, { p: "pot_large", x: -6.8, z: 55.6 }, { p: "barrel_wood", x: 33, z: 51 }, { p: "crate", x: 22, z: 40 },
];
const mirror = (list: Placement[]): Placement[] => list.flatMap(o => [o, { ...o, x: -o.x, z: -o.z, r: ((((o.r ?? 0) + 2) % 4) as 0 | 1 | 2 | 3) }]);

export const maps: Record<ArenaMapId, MapData> = {
  sandstone: {
    id: "sandstone", name: "Sandstone", description: "Desert town with two bombsites: long A, mid doors, and the B tunnels.",
    size: [116, 120], ground: "sand",
    blocks: sandstoneBlocks(),
    props: sandstoneProps,
    playerSpawns: [[2, 0, 50], [6, 0, 52], [10, 0, 50], [14, 0, 52], [8, 0, 54]],
    botSpawns: [[0, 0, -48], [4, 0, -52], [8, 0, -46], [12, 0, -50], [-4, 0, -52]],
    sites: [{ name: "A", rect: [27, 52, -56, -38] }, { name: "B", rect: [-50, -32, -54, -36] }],
    buyZones: { attack: [-8, 20, 42, 57], defend: [-8, 16, -57, -40] },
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
