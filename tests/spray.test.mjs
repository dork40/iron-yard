// Spray patterns must be fixed (same path every spray) and recover when you stop firing.
import { build } from "esbuild";
import assert from "node:assert/strict";
const out = await build({ entryPoints: ["src/game/weapons.ts"], bundle: true, format: "esm", write: false, platform: "neutral" });
globalThis.window = { setTimeout, clearTimeout };
globalThis.performance ??= { now: () => 0 };
const { WeaponState, weapons, sprayOffset } = await import("data:text/javascript," + encodeURIComponent(out.outputFiles[0].text));
const spray = (id, n, t0 = 10000) => { const w = new WeaponState(id); w.drawnAt = -1e9; const offs = []; for (let i = 0; i < n; i++) offs.push(w.fired(t0 + i * w.spec.fireMs)); return { w, offs }; };
for (const id of ["ak", "m4", "mx10", "mp9", "p18", "k12"]) {
  const a = spray(id, weapons[id].magazine).offs, b = spray(id, weapons[id].magazine, 55555).offs;
  assert.deepEqual(a, b, `${id}: identical pattern on every spray`);
  assert.deepEqual(a[0], [0, 0], `${id}: first bullet goes where you aim`);
  assert.ok(a[Math.min(8, a.length - 1)][0] > a[1][0], `${id}: climbs`);
}
const ak = spray("ak", 30).offs.map(([u, r]) => [u * 180 / Math.PI, r * 180 / Math.PI]);
assert.ok(ak[9][0] > 5 && ak[9][0] < 5.8, "AK: ~5.4 deg up after 10 shots");
assert.ok(ak[15][1] < -1.8, "AK: hooks left around shots 13-17");
assert.ok(ak[23][1] > 1.8, "AK: swings right around shots 21-25");
// recovery: a 10-shot burst, a pause, and the next bullet is back near centre
const { w } = spray("ak", 10); const t = 10000 + 9 * 100;
assert.ok(w.sprayHeat(t + 100) === 10, "no recovery between shots at full rate");
assert.ok(w.sprayHeat(t + 800) < 1, "recovers within ~0.8 s");
assert.deepEqual(w.fired(t + 2000), [0, 0], "fresh first shot after a pause");
assert.deepEqual(sprayOffset(weapons.ak, 0), [0, 0]);
console.log("spray patterns: ok");
