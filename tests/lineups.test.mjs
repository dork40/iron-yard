// Every lineup must solve (land within 1.6 m of its target) with the game's grenade physics.
import { build } from "esbuild";
import assert from "node:assert/strict";
const out = await build({ stdin: { contents: 'export * from "./src/game/lineups.ts"; export { maps, solidBoxes } from "./src/game/map-data.ts";', resolveDir: process.cwd(), loader: "ts" }, bundle: true, format: "esm", write: false, platform: "neutral" });
const L = await import("data:text/javascript," + encodeURIComponent(out.outputFiles[0].text));
let bad = 0;
for (const map of [...new Set(L.LINEUP_DEFS.map(d => d.map))]) {
  const solved = L.lineupsFor(map, L.solidBoxes(L.maps[map]), 99);
  for (const s of solved) { const ok = s.error <= 1.6; if (!ok) bad++; console.log(`${ok ? "ok  " : "MISS"} ${map.padEnd(10)} ${s.kind.padEnd(7)} ${s.name.padEnd(32)} err ${s.error} m  yaw ${s.yaw} pitch ${s.pitch}`); }
}
if (process.argv[2] !== "--report") assert.equal(bad, 0, `${bad} lineups miss`);
console.log("lineups: ok");
