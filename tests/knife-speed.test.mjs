// Knife out = fastest run speed (CS-style): steady ground speed with the knife beats every gun.
import { build } from "esbuild";
import assert from "node:assert/strict";
const out = await build({ stdin: { contents: `export * from "./src/game/player.ts"; export { weapons } from "./src/game/weapons.ts";`, resolveDir: ".", loader: "ts" },
  bundle: true, format: "esm", write: false, platform: "neutral" });
const { Body, weapons } = await import("data:text/javascript," + encodeURIComponent(out.outputFiles[0].text));
const top = id => {
  const b = new Body(() => []); const wish = new (b.vel.constructor)(0, 0, -1);
  for (let i = 0; i < 240; i++) b.update(1 / 60, wish, { moveX: 0, moveZ: 1, walk: false, crouch: false, jump: false }, weapons[id].maxSpeed, i * 16.7);
  return b.speed2d();
};
const knife = top("knife");
for (const [id, w] of Object.entries(weapons)) if (id !== "knife" && w.maxSpeed) assert.ok(knife > top(id) * 1.03, `knife ${knife.toFixed(2)} m/s should beat ${id} ${top(id).toFixed(2)}`);
console.log(`knife-speed: knife ${knife.toFixed(2)} m/s, pistol ${top("p18").toFixed(2)}, ak ${top("ak").toFixed(2)}, awp ${top("awp").toFixed(2)}`);
