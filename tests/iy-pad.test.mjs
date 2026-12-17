// Iron Yard's pad reader (src/game/pad.ts): late-connecting pads, multiple pads (Steam Deck exposes the Steam
// virtual pad plus an idle raw device), the Linux/xpad non-standard layout (triggers on axes, d-pad as a hat).
import { build } from "esbuild";
import assert from "node:assert/strict";

const out = await build({ entryPoints: ["src/game/pad.ts"], bundle: true, format: "esm", write: false, platform: "neutral" });
let pads = [];
Object.defineProperty(globalThis, "navigator", { value: { getGamepads: () => pads }, configurable: true });
const { Pad } = await import("data:text/javascript," + encodeURIComponent(out.outputFiles[0].text));

const btns = (n, down = []) => Array.from({ length: n }, (_, i) => ({ pressed: down.includes(i), value: down.includes(i) ? 1 : 0 }));
const std = (index, { down = [], axes = [0, 0, 0, 0] } = {}) => ({ index, id: "Steam Virtual Gamepad", mapping: "standard", connected: true, axes, buttons: btns(17, down) });
const raw = (index, { down = [], axes = [0, 0, 0, 0, 0, 0, 0, 0] } = {}) => ({ index, id: "28de-1205-Steam Deck", mapping: "", connected: true, axes, buttons: btns(11, down) });

const pad = new Pad();
// 1. nothing connected, then a pad shows up later (after its first button press) without any event
assert.equal(pad.poll().connected, false);
pads = [std(0, { down: [0] })];
let s = pad.poll(); assert.equal(s.connected, true); assert.equal(s.a, true, "late pad's first press counts");

// 2. idle raw device at index 0, the pad being used at index 1: follow the one with input
const p2 = new Pad();
pads = [raw(0), std(1)]; p2.poll();
pads = [raw(0), std(1, { axes: [0, -1, 0, 0] })]; s = p2.poll();
assert.equal(s.moveY, -1, "moves with the active (second) pad"); 
pads = [raw(0), std(1, { axes: [0, -1, 0, 0], down: [7] })]; s = p2.poll(); assert.equal(s.fire, true, "RT fires on the second pad");
pads = [raw(0), std(1, { axes: [0, -1, 0, 0] })]; s = p2.poll(); assert.equal(s.fire, false);

// 3. with no input yet, prefer the standard-mapped pad over a raw one
const p3 = new Pad(); pads = [raw(0), std(1)]; p3.poll(); assert.match(p3.label, /standard/);

// 4. xpad layout: triggers on axes 2/5 (rest -1, but 0 before first touch), right stick on 3/4, hat on 6/7
const p4 = new Pad();
pads = [raw(0, { axes: [0, 0, 0, 0, 0, 0, 0, 0] })]; s = p4.poll();
assert.equal(s.fire, false, "untouched trigger reading 0 must not fire"); assert.equal(s.ads, false);
pads = [raw(0, { axes: [0, 0, -1, .8, 0, -1, 0, 0] })]; s = p4.poll();
assert.equal(s.fire, false); assert.ok(s.lookX > .5, "right stick X from axis 3");
pads = [raw(0, { axes: [0, 0, -1, 0, 0, 1, 0, -1], down: [0, 6] })]; s = p4.poll();
assert.equal(s.fire, true, "RT pulled"); assert.equal(s.dpad.up, true, "hat up"); assert.equal(s.jump, true); assert.equal(s.buy, true, "View = buy");
pads = [raw(0, { axes: [0, 0, 1, 0, 0, -1, -1, 0] })]; s = p4.poll(); assert.equal(s.ads, true); assert.equal(s.fire, false); assert.equal(s.knife, true, "hat left = knife");

// 5. unplug
pads = []; assert.equal(p4.poll().connected, false);
console.log("iy-pad: all checks passed");
