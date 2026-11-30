// Gamepad (Xbox layout, "standard" mapping) for Iron Yard. Polled once per frame.
export type PadState = {
  connected: boolean; moveX: number; moveY: number; lookX: number; lookY: number;
  fire: boolean; ads: boolean; jump: boolean; crouch: boolean; reload: boolean; use: boolean; walk: boolean;
  next: boolean; prev: boolean; knife: boolean; nade: boolean; buy: boolean; pause: boolean; scores: boolean;
  dpad: { up: boolean; down: boolean; left: boolean; right: boolean }; a: boolean; b: boolean;
};
const dead = (v: number, z = .15) => (Math.abs(v) < z ? 0 : (v - Math.sign(v) * z) / (1 - z));
const empty: PadState = { connected: false, moveX: 0, moveY: 0, lookX: 0, lookY: 0, fire: false, ads: false, jump: false, crouch: false, reload: false, use: false, walk: false,
  next: false, prev: false, knife: false, nade: false, buy: false, pause: false, scores: false, dpad: { up: false, down: false, left: false, right: false }, a: false, b: false };

export class Pad {
  state: PadState = { ...empty, dpad: { ...empty.dpad } };
  private prev = new Set<string>();
  /** true only on the frame the button went down */
  pressed = new Set<string>();
  poll() {
    const gp = [...(navigator.getGamepads?.() ?? [])].find(g => g && g.connected) ?? null;
    const now = new Set<string>(); this.pressed.clear();
    if (!gp) { this.state = { ...empty, dpad: { ...empty.dpad } }; this.prev = now; return this.state; }
    const b = (i: number) => Boolean(gp.buttons[i]?.pressed || (gp.buttons[i]?.value ?? 0) > .4);
    const names = ["a", "b", "x", "y", "lb", "rb", "lt", "rt", "view", "menu", "ls", "rs", "up", "down", "left", "right"];
    names.forEach((n, i) => { if (b(i)) now.add(n); });
    for (const n of now) if (!this.prev.has(n)) this.pressed.add(n);
    this.prev = now;
    // radial deadzone + response curve on the look stick feels much better than linear
    const lx = dead(gp.axes[2] ?? 0), ly = dead(gp.axes[3] ?? 0), mag = Math.min(1, Math.hypot(lx, ly)), curve = mag ? Math.pow(mag, 1.8) / mag : 0;
    this.state = {
      connected: true, moveX: dead(gp.axes[0] ?? 0), moveY: dead(gp.axes[1] ?? 0), lookX: lx * curve, lookY: ly * curve,
      fire: now.has("rt"), ads: now.has("lt"), jump: now.has("a"), crouch: now.has("b") || now.has("rs"), reload: this.pressed.has("x"),
      use: now.has("x"), walk: now.has("ls"), next: this.pressed.has("y"), prev: false, knife: this.pressed.has("left"), nade: this.pressed.has("rb"),
      buy: this.pressed.has("view"), pause: this.pressed.has("menu"), scores: now.has("lb"),
      dpad: { up: this.pressed.has("up"), down: this.pressed.has("down"), left: this.pressed.has("left"), right: this.pressed.has("right") },
      a: this.pressed.has("a"), b: this.pressed.has("b"),
    };
    return this.state;
  }
  rumble(strong: number, weak: number, ms: number) {
    const gp = [...(navigator.getGamepads?.() ?? [])].find(g => g && g.connected) as (Gamepad & { vibrationActuator?: { playEffect?: (t: string, o: object) => Promise<unknown> } }) | undefined;
    void gp?.vibrationActuator?.playEffect?.("dual-rumble", { duration: ms, strongMagnitude: strong, weakMagnitude: weak }).catch(() => undefined);
  }
}
