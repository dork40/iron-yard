// The gamepad poller must not run a requestAnimationFrame loop while no pad is connected,
// and must start/stop cleanly on connect/disconnect.
import { build } from "esbuild";
import assert from "node:assert/strict";

const out = await build({ entryPoints: ["src/input/gamepad.ts"], bundle: true, format: "esm", write: false, platform: "neutral" });
const code = out.outputFiles[0].text;

let frames = [];
let pads = [];
const listeners = {};
globalThis.window = { addEventListener: (type, fn) => { (listeners[type] ??= []).push(fn); } };
globalThis.document = { body: { dataset: {} } };
globalThis.requestAnimationFrame = fn => { frames.push(fn); return frames.length; };
Object.defineProperty(globalThis, "navigator", { value: { getGamepads: () => pads }, configurable: true });
const runFrames = n => { let ran = 0; for (let i = 0; i < n && frames.length; i++) { const batch = frames; frames = []; batch.forEach(fn => fn(i * 16)); ran++; } return ran; };

const mod = await import("data:text/javascript," + encodeURIComponent(code));
const pressed = [];
const conn = [];
mod.onPad(b => pressed.push(b));
mod.onPadConnection(c => conn.push(c));

assert.equal(frames.length, 0, "no rAF scheduled without a pad");

const button = v => ({ pressed: v > .5, value: v });
pads = [{ connected: true, axes: [0, 0, 0, 0], buttons: Array.from({ length: 16 }, () => button(0)) }];
listeners.gamepadconnected.forEach(fn => fn());
assert.equal(frames.length, 1, "loop starts on gamepadconnected");
listeners.gamepadconnected.forEach(fn => fn());
assert.equal(frames.length, 1, "a second connect event does not double the loop");
runFrames(1);
pads[0].buttons[0] = button(1);
runFrames(1);
assert.deepEqual(pressed, ["a"]);
assert.deepEqual(conn, [true]);
assert.equal(frames.length, 1, "keeps polling while connected");

pads = [];
runFrames(1);
assert.deepEqual(conn, [true, false]);
assert.equal(frames.length, 0, "loop stops after disconnect");

pads = [{ connected: true, axes: [0, 0, 0, 0], buttons: Array.from({ length: 16 }, () => button(0)) }];
listeners.gamepadconnected.forEach(fn => fn());
assert.equal(frames.length, 1, "restarts on reconnect");

// Steam Deck: an idle raw device at index 0 and the pad actually being used at index 1
pressed.length = 0; runFrames(1);
const idle = { index: 0, mapping: "", connected: true, axes: [0, 0, 0, 0, 0, 0], buttons: Array.from({ length: 11 }, () => button(0)) };
const used = { index: 1, mapping: "standard", connected: true, axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => button(0)) };
pads = [idle, used]; runFrames(1);
used.buttons[13] = button(1); runFrames(1);
assert.deepEqual(pressed, ["down"], "reads the pad with input, not index 0");
used.buttons[13] = button(0); runFrames(1); used.buttons[0] = button(1); runFrames(1);
assert.deepEqual(pressed, ["down", "a"], "keeps following the active pad");
console.log("gamepad: ok");
