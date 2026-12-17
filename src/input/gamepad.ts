// Gamepad API polling with edge-detected presses (standard / Xbox layout).
// Ignores all input while Iron Yard owns the pad (document.body.dataset.iyActive === "true").

export type PadButton = "a" | "b" | "x" | "y" | "lb" | "rb" | "lt" | "rt" | "back" | "start" | "ls" | "rs" | "up" | "down" | "left" | "right";
export interface PadState { connected: boolean; lx: number; ly: number; rx: number; ry: number; held: Set<PadButton>; lt: number; rt: number; }

const buttonOrder: (PadButton | undefined)[] = ["a", "b", "x", "y", "lb", "rb", "lt", "rt", "back", "start", "ls", "rs", "up", "down", "left", "right"];
const deadzone = .18;
const handlers = new Set<(button: PadButton, repeat: boolean) => void>();
const frameHandlers = new Set<(state: PadState, dt: number) => void>();
const connectionHandlers = new Set<(connected: boolean) => void>();
const state: PadState = { connected: false, lx: 0, ly: 0, rx: 0, ry: 0, held: new Set(), lt: 0, rt: 0 };
let previous = new Set<PadButton>();
let stickDir: PadButton | undefined;
let stickNextAt = 0;
let last = 0;
let started = false;

const dz = (value: number) => Math.abs(value) < deadzone ? 0 : (value - Math.sign(value) * deadzone) / (1 - deadzone);
const blocked = () => document.body.dataset.iyActive === "true";

export function onPad(handler: (button: PadButton, repeat: boolean) => void) { handlers.add(handler); start(); return () => handlers.delete(handler); }
export function onPadFrame(handler: (state: PadState, dt: number) => void) { frameHandlers.add(handler); start(); return () => frameHandlers.delete(handler); }
export function onPadConnection(handler: (connected: boolean) => void) { connectionHandlers.add(handler); start(); return () => connectionHandlers.delete(handler); }
export function padState(): Readonly<PadState> { return state; }

export function rumble(strong = .6, weak = .4, duration = 120) {
  try {
    const pad = firstPad() as (Gamepad & { vibrationActuator?: { playEffect?: (type: string, params: object) => Promise<unknown> } }) | null;
    void pad?.vibrationActuator?.playEffect?.("dual-rumble", { duration, strongMagnitude: strong, weakMagnitude: weak })?.catch(() => undefined);
  } catch { /* Rumble is optional. */ }
}

// Steam Deck (and some laptops) expose more than one pad, e.g. the Steam virtual gamepad plus an idle raw
// device at index 0. Follow the pad that last had a button down; otherwise prefer a "standard"-mapped one.
let activeIndex = -1;
function firstPad() {
  if (typeof navigator.getGamepads !== "function") return null;
  let pads: Gamepad[] = [];
  try { pads = [...navigator.getGamepads()].filter((pad): pad is Gamepad => Boolean(pad) && pad!.connected !== false); } catch { return null; }
  if (!pads.length) return null;
  const busy = pads.find(pad => pad.index !== activeIndex && pad.buttons.some(button => typeof button === "number" ? button > .5 : button.pressed));
  if (busy) activeIndex = busy.index;
  return pads.find(pad => pad.index === activeIndex) ?? pads.find(pad => pad.mapping === "standard") ?? pads[0];
}

function emit(button: PadButton, repeat: boolean) { handlers.forEach(handler => handler(button, repeat)); }

// The loop only runs while a pad is connected; with no pad the page does no per-frame work here.
let looping = false;
function wake() { if (!looping) { looping = true; last = 0; requestAnimationFrame(poll); } }

function poll(now: number) {
  const dt = last ? Math.min(.1, (now - last) / 1000) : 0;
  last = now;
  const pad = firstPad();
  const connected = Boolean(pad);
  if (connected !== state.connected) { state.connected = connected; connectionHandlers.forEach(handler => handler(connected)); }
  if (!pad) { previous = new Set(); state.held.clear(); looping = false; return; }
  requestAnimationFrame(poll);
  const held = new Set<PadButton>();
  pad.buttons.forEach((button, index) => {
    const name = buttonOrder[index];
    const value = typeof button === "number" ? button : button.value;
    const pressed = typeof button === "number" ? button > .5 : button.pressed || button.value > .5;
    if (name === "lt") state.lt = value;
    if (name === "rt") state.rt = value;
    if (name && pressed) held.add(name);
  });
  state.lx = dz(pad.axes[0] ?? 0); state.ly = dz(pad.axes[1] ?? 0);
  state.rx = dz(pad.axes[2] ?? 0); state.ry = dz(pad.axes[3] ?? 0);
  state.held = held;
  if (blocked()) { previous = held; stickDir = undefined; return; }
  held.forEach(name => { if (!previous.has(name)) emit(name, false); });
  previous = held;
  // Left stick acts as a D-pad with key-repeat for menu navigation.
  const dir: PadButton | undefined = Math.abs(state.lx) > .55 || Math.abs(state.ly) > .55
    ? Math.abs(state.lx) > Math.abs(state.ly) ? (state.lx > 0 ? "right" : "left") : (state.ly > 0 ? "down" : "up")
    : undefined;
  if (dir !== stickDir) { stickDir = dir; if (dir) { emit(dir, false); stickNextAt = now + 380; } }
  else if (dir && now >= stickNextAt) { emit(dir, true); stickNextAt = now + 140; }
  frameHandlers.forEach(handler => handler(state, dt));
}

function start() {
  if (started || typeof window === "undefined") return;
  started = true;
  window.addEventListener("gamepadconnected", wake);
  // A pad may already be exposed (e.g. after a reload), so check once.
  if (firstPad()) wake();
}
