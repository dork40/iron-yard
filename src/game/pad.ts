// Gamepad (Xbox layout) for Iron Yard. Polled once per frame from the game loop (which always runs), so pads that
// only appear after their first button press (browsers hide pads until then) are picked up without any event.
//
// Steam Deck notes: with Steam running, the browser can see more than one pad (the Steam virtual gamepad plus the
// raw, idle Deck controller), and Firefox on Linux may report a non-"standard" mapping with triggers on axes and
// the d-pad as a hat. So: follow whichever pad was last used, and remap the common Linux (xpad) layout.
export type PadState = {
  connected: boolean; moveX: number; moveY: number; lookX: number; lookY: number;
  fire: boolean; ads: boolean; jump: boolean; crouch: boolean; reload: boolean; use: boolean; walk: boolean;
  next: boolean; prev: boolean; knife: boolean; nade: boolean; buy: boolean; pause: boolean; scores: boolean;
  dpad: { up: boolean; down: boolean; left: boolean; right: boolean }; a: boolean; b: boolean;
};
const dead = (v: number, z = .15) => (Math.abs(v) < z ? 0 : (v - Math.sign(v) * z) / (1 - z));
const empty: PadState = { connected: false, moveX: 0, moveY: 0, lookX: 0, lookY: 0, fire: false, ads: false, jump: false, crouch: false, reload: false, use: false, walk: false,
  next: false, prev: false, knife: false, nade: false, buy: false, pause: false, scores: false, dpad: { up: false, down: false, left: false, right: false }, a: false, b: false };
const NAMES = ["a", "b", "x", "y", "lb", "rb", "lt", "rt", "view", "menu", "ls", "rs", "up", "down", "left", "right"];

type Raw = { held: Set<string>; lx: number; ly: number; rx: number; ry: number };

export class Pad {
  state: PadState = { ...empty, dpad: { ...empty.dpad } };
  private prev = new Set<string>();
  private activeIndex = -1;
  private lastAxes = new Map<number, number[]>();
  /** trigger axes rest at -1 on Linux, but read 0 until first touched: only trust them once they've gone negative */
  private trigSeen = new Map<string, boolean>();
  /** true only on the frame the button went down */
  pressed = new Set<string>();
  /** id + mapping of the pad in use (shown in settings, handy for bug reports) */
  label = "";

  private pads(): Gamepad[] {
    let list: (Gamepad | null)[] = [];
    try { list = [...(navigator.getGamepads?.() ?? [])]; } catch { /* blocked by permissions policy */ }
    return list.filter((g): g is Gamepad => Boolean(g) && g!.connected !== false);
  }
  /** The pad the player is actually using: switch to any pad with a button down or a stick that moved. */
  pick(): Gamepad | null {
    const pads = this.pads(); if (!pads.length) { this.activeIndex = -1; return null; }
    for (const g of pads) {
      const before = this.lastAxes.get(g.index), axes = [...g.axes];
      const moved = before ? axes.some((v, i) => Math.abs(v - (before[i] ?? v)) > .3) : false;
      this.lastAxes.set(g.index, axes);
      if (g.index !== this.activeIndex && (moved || g.buttons.some(b => b.pressed))) this.activeIndex = g.index;
    }
    return pads.find(g => g.index === this.activeIndex) ?? pads.find(g => g.mapping === "standard") ?? pads[0];
  }
  private trig(gp: Gamepad, i: number) {
    const v = gp.axes[i] ?? 0, key = `${gp.index}:${i}`;
    if (v < -.5) this.trigSeen.set(key, true);
    return this.trigSeen.get(key) ? v > -.2 : false; // -1 rest .. +1 full pull
  }
  read(gp: Gamepad): Raw {
    const held = new Set<string>();
    const btn = (i: number) => Boolean(gp.buttons[i]?.pressed || (gp.buttons[i]?.value ?? 0) > .4);
    // the common Linux/xpad layout (Steam virtual gamepad in Firefox): 6-8 axes, ~11 buttons, no d-pad buttons
    if (gp.mapping !== "standard" && gp.axes.length >= 6 && gp.buttons.length < 15) {
      [["a", 0], ["b", 1], ["x", 2], ["y", 3], ["lb", 4], ["rb", 5], ["view", 6], ["menu", 7], ["ls", 9], ["rs", 10]].forEach(([n, i]) => { if (btn(i as number)) held.add(n as string); });
      if (this.trig(gp, 2)) held.add("lt"); if (this.trig(gp, 5)) held.add("rt");
      const hx = gp.axes[6] ?? 0, hy = gp.axes[7] ?? 0;
      if (hy < -.5) held.add("up"); if (hy > .5) held.add("down"); if (hx < -.5) held.add("left"); if (hx > .5) held.add("right");
      return { held, lx: gp.axes[0] ?? 0, ly: gp.axes[1] ?? 0, rx: gp.axes[3] ?? 0, ry: gp.axes[4] ?? 0 };
    }
    NAMES.forEach((n, i) => { if (btn(i)) held.add(n); });
    return { held, lx: gp.axes[0] ?? 0, ly: gp.axes[1] ?? 0, rx: gp.axes[2] ?? 0, ry: gp.axes[3] ?? 0 };
  }
  poll() {
    const gp = this.pick();
    this.pressed.clear();
    if (!gp) { this.state = { ...empty, dpad: { ...empty.dpad } }; this.prev = new Set(); this.label = ""; return this.state; }
    this.label = `${gp.id} (${gp.mapping || "raw"})`;
    const raw = this.read(gp), now = raw.held;
    for (const n of now) if (!this.prev.has(n)) this.pressed.add(n);
    this.prev = now;
    // radial deadzone + response curve on the look stick feels much better than linear
    const lx = dead(raw.rx), ly = dead(raw.ry), mag = Math.min(1, Math.hypot(lx, ly)), curve = mag ? Math.pow(mag, 1.8) / mag : 0;
    this.state = {
      connected: true, moveX: dead(raw.lx), moveY: dead(raw.ly), lookX: lx * curve, lookY: ly * curve,
      fire: now.has("rt"), ads: now.has("lt"), jump: now.has("a"), crouch: now.has("b") || now.has("rs"), reload: this.pressed.has("x"),
      use: now.has("x"), walk: now.has("ls"), next: this.pressed.has("y"), prev: false, knife: this.pressed.has("left"), nade: this.pressed.has("rb"),
      buy: this.pressed.has("view"), pause: this.pressed.has("menu"), scores: now.has("lb"),
      dpad: { up: this.pressed.has("up"), down: this.pressed.has("down"), left: this.pressed.has("left"), right: this.pressed.has("right") },
      a: this.pressed.has("a"), b: this.pressed.has("b"),
    };
    return this.state;
  }
  rumble(strong: number, weak: number, ms: number) {
    const gp = this.pads().find(g => g.index === this.activeIndex) ?? this.pads()[0] as (Gamepad & { vibrationActuator?: { playEffect?: (t: string, o: object) => Promise<unknown> } }) | undefined;
    try { void (gp as Gamepad & { vibrationActuator?: { playEffect?: (t: string, o: object) => Promise<unknown> } } | undefined)?.vibrationActuator?.playEffect?.("dual-rumble", { duration: ms, strongMagnitude: strong, weakMagnitude: weak })?.catch(() => undefined); } catch { /* optional */ }
  }
}
