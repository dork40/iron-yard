// CS-style weapon roster (original names). Numbers follow the usual tactical-shooter feel:
// 4x headshots, armor penetration, accuracy that depends on movement speed, spray patterns that reset.
export type WeaponId = "knife" | "p18" | "k12" | "ranger50" | "mx10" | "mp9" | "nova" | "ak" | "m4" | "ssg" | "awp";
export type Slot = "primary" | "secondary" | "melee";
export type Team = "attack" | "defend";
export type Category = "pistol" | "smg" | "heavy" | "rifle" | "melee";

export type WeaponSpec = {
  id: WeaponId; name: string; model: string; slot: Slot; category: Category; team?: Team; price: number;
  automatic: boolean; magazine: number; reserve: number; pellets?: number;
  damage: number; armorPen: number; range: number; rangeMod: number;     // damage * rangeMod^(distance/12.7m), CS2 values
  fireMs: number; reloadMs: number; drawMs: number;
  /** inaccuracy in radians: standing, crouched, extra at full run speed, in the air */
  spreadStand: number; spreadCrouch: number; spreadMove: number; spreadAir: number;
  maxSpeed: number;                                                       // m/s while holding it
  scope?: { zoom: number[]; spreadScoped: number };                        // snipers: right-click zoom levels
  adsZoom: number;                                                         // light zoom for non-scoped guns
  killReward: number; sound: "frontier" | "modern" | "pistol";
  pattern: [number, number][];                                             // per-shot [up, right] view kick
};

// Fixed, learnable spray patterns. Each gun has a hand-authored path: the cumulative [up, right] offset in degrees of
// bullet N from where you aim (bullet 1 always goes dead centre). Same pattern every spray, so it can be learned and
// pulled down against, like CS. The spray drill in the Aim Trainer paints it on a wall.
const D2R = Math.PI / 180;
const PATTERN_SCALE = .72; // the authored paths are in "felt" degrees; this sets the real angular size
const path = (up: number[], right: number[]): [number, number][] =>
  up.map((u, i) => [(up[i + 1] ?? u) - u, (right[i + 1] ?? right[i]) - right[i]].map(v => +(v * D2R * PATTERN_SCALE).toFixed(5)) as [number, number]);
// Bramble-47: climbs hard for 9 shots, then hooks left, swings right across the top, and snakes back left.
const AK_UP = [0, .35, .95, 1.75, 2.75, 3.85, 4.95, 5.95, 6.8, 7.45, 7.9, 8.2, 8.4, 8.55, 8.65, 8.75, 8.8, 8.9, 8.95, 9.0, 9.05, 9.1, 9.15, 9.2, 9.25, 9.3, 9.3, 9.35, 9.35, 9.4];
const AK_RT = [0, 0, -.05, .1, .2, .1, -.1, .2, .4, .6, .3, -.5, -1.4, -2.2, -2.8, -3.0, -2.6, -1.8, -.8, .3, 1.4, 2.3, 2.9, 3.1, 2.8, 2.0, 1.0, .1, -.6, -1.0];
// Yardline-4: a softer climb, drifts right at the top, then a long lazy pull left.
const M4_UP = [0, .3, .8, 1.45, 2.2, 3.0, 3.8, 4.5, 5.1, 5.55, 5.85, 6.05, 6.2, 6.3, 6.4, 6.45, 6.5, 6.55, 6.6, 6.65, 6.7, 6.7, 6.75, 6.75, 6.8, 6.8, 6.85, 6.85, 6.9, 6.9];
const M4_RT = [0, 0, .05, -.05, -.15, -.05, .15, .4, .7, 1.0, 1.3, 1.45, 1.4, 1.1, .6, 0, -.6, -1.2, -1.7, -2.0, -2.1, -1.9, -1.4, -.8, -.2, .3, .6, .7, .5, .2];
// SMGs: lower climb, quick zig-zag once it tops out.
const MX_UP = [0, .25, .6, 1.05, 1.55, 2.05, 2.5, 2.9, 3.2, 3.45, 3.6, 3.7, 3.8, 3.85, 3.9, 3.95, 4.0, 4.0, 4.05, 4.05, 4.1, 4.1, 4.1, 4.15, 4.15, 4.15, 4.2, 4.2, 4.2, 4.2];
const MX_RT = [0, .05, .1, .05, -.1, -.3, -.2, .1, .5, .9, 1.0, .7, .1, -.6, -1.1, -1.2, -.8, -.1, .6, 1.1, 1.2, .8, .1, -.6, -1.0, -1.0, -.6, 0, .5, .7];
const MP_UP = MX_UP.map(v => v * .9);
const MP_RT = MX_RT.map(v => -v * .85); // mirror image: the MP-9 kicks right first
const pistol = (n: number, up: number, side: number[]): [number, number][] => path(Array.from({ length: n }, (_, i) => up * i * (1 - i / (n * 2.4))), Array.from({ length: n }, (_, i) => side[i % side.length] * Math.min(1, i / 3)));
/** Cumulative [up, right] offset (radians) for a fractional shot index: where the next bullet goes. */
export function sprayOffset(spec: WeaponSpec, index: number): [number, number] {
  let up = 0, right = 0; const p = spec.pattern, whole = Math.floor(index), frac = index - whole;
  for (let i = 0; i < whole; i++) { const k = p[Math.min(i, p.length - 1)]; up += k[0]; right += k[1]; }
  const k = p[Math.min(whole, p.length - 1)]; return [up + k[0] * frac, right + k[1] * frac];
}
const U = .0254; // one CS unit in meters (speeds below are units/s * U)

export const weapons: Record<WeaponId, WeaponSpec> = {
  // knife out = fastest (260 u/s, the classic CS knife run): +8% over pistols, +21% over the AK
  knife:    { id: "knife", name: "Field Knife", model: "knife", slot: "melee", category: "melee", price: 0, automatic: true, magazine: 0, reserve: 0,
              damage: 40, armorPen: .85, range: 1.6, rangeMod: 1, fireMs: 400, reloadMs: 0, drawMs: 300, spreadStand: 0, spreadCrouch: 0, spreadMove: 0, spreadAir: 0,
              maxSpeed: 260 * U, adsZoom: 1, killReward: 1500, sound: "pistol", pattern: [[0, 0]] },
  p18:      { id: "p18", name: "P-18 Viper", model: "pistol", slot: "secondary", category: "pistol", team: "attack", price: 200, automatic: false, magazine: 20, reserve: 120,
              damage: 30, armorPen: .47, range: 40, rangeMod: .85, fireMs: 150, reloadMs: 2200, drawMs: 600, spreadStand: .006, spreadCrouch: .004, spreadMove: .03, spreadAir: .1,
              maxSpeed: 240 * U, adsZoom: 1.1, killReward: 300, sound: "pistol", pattern: pistol(20, .55, [.15, -.2, .25, -.1]) },
  k12:      { id: "k12", name: "K-12 Warden", model: "pistol", slot: "secondary", category: "pistol", team: "defend", price: 200, automatic: false, magazine: 12, reserve: 24,
              damage: 35, armorPen: .505, range: 45, rangeMod: .91, fireMs: 170, reloadMs: 2200, drawMs: 600, spreadStand: .004, spreadCrouch: .003, spreadMove: .028, spreadAir: .1,
              maxSpeed: 240 * U, adsZoom: 1.1, killReward: 300, sound: "pistol", pattern: pistol(12, .7, [-.2, .2, -.1]) },
  ranger50: { id: "ranger50", name: "Ranger .50", model: "deagle", slot: "secondary", category: "pistol", price: 700, automatic: false, magazine: 7, reserve: 35,
              damage: 53, armorPen: .93, range: 60, rangeMod: .81, fireMs: 267, reloadMs: 2200, drawMs: 700, spreadStand: .005, spreadCrouch: .004, spreadMove: .07, spreadAir: .2,
              maxSpeed: 230 * U, adsZoom: 1.15, killReward: 300, sound: "frontier", pattern: [[.07, .01], [.07, -.012]] },
  mx10:     { id: "mx10", name: "MX-10 Hornet", model: "smg", slot: "primary", category: "smg", team: "attack", price: 1050, automatic: true, magazine: 30, reserve: 100,
              damage: 29, armorPen: .575, range: 25, rangeMod: .8, fireMs: 75, reloadMs: 2600, drawMs: 600, spreadStand: .012, spreadCrouch: .009, spreadMove: .02, spreadAir: .08,
              maxSpeed: 240 * U, adsZoom: 1.15, killReward: 600, sound: "modern", pattern: path(MX_UP, MX_RT) },
  mp9:      { id: "mp9", name: "MP-9 Sting", model: "smg", slot: "primary", category: "smg", team: "defend", price: 1250, automatic: true, magazine: 30, reserve: 120,
              damage: 26, armorPen: .6, range: 25, rangeMod: .87, fireMs: 70, reloadMs: 2100, drawMs: 600, spreadStand: .01, spreadCrouch: .008, spreadMove: .018, spreadAir: .08,
              maxSpeed: 240 * U, adsZoom: 1.15, killReward: 600, sound: "modern", pattern: path(MP_UP, MP_RT) },
  nova:     { id: "nova", name: "Nova Mule", model: "shotgun", slot: "primary", category: "heavy", price: 1050, automatic: false, magazine: 8, reserve: 32, pellets: 9,
              damage: 26, armorPen: .5, range: 18, rangeMod: .7, fireMs: 880, reloadMs: 3200, drawMs: 800, spreadStand: .05, spreadCrouch: .045, spreadMove: .06, spreadAir: .1,
              maxSpeed: 220 * U, adsZoom: 1.1, killReward: 900, sound: "frontier", pattern: [[.08, 0]] },
  ak:       { id: "ak", name: "Bramble-47", model: "rifle_ak", slot: "primary", category: "rifle", team: "attack", price: 2700, automatic: true, magazine: 30, reserve: 90,
              damage: 36, armorPen: .775, range: 80, rangeMod: .98, fireMs: 100, reloadMs: 2450, drawMs: 1000, spreadStand: .0025, spreadCrouch: .0018, spreadMove: .085, spreadAir: .25,
              maxSpeed: 215 * U, adsZoom: 1.2, killReward: 300, sound: "frontier", pattern: path(AK_UP, AK_RT) },
  m4:       { id: "m4", name: "Yardline-4", model: "rifle_m4", slot: "primary", category: "rifle", team: "defend", price: 3100, automatic: true, magazine: 30, reserve: 90,
              damage: 33, armorPen: .7, range: 80, rangeMod: .97, fireMs: 90, reloadMs: 3100, drawMs: 1000, spreadStand: .0022, spreadCrouch: .0016, spreadMove: .07, spreadAir: .22,
              maxSpeed: 225 * U, adsZoom: 1.2, killReward: 300, sound: "modern", pattern: path(M4_UP, M4_RT) },
  ssg:      { id: "ssg", name: "SSG Kestrel", model: "scout", slot: "primary", category: "rifle", price: 1700, automatic: false, magazine: 10, reserve: 90,
              damage: 88, armorPen: .85, range: 120, rangeMod: .98, fireMs: 1250, reloadMs: 3700, drawMs: 1250, spreadStand: .02, spreadCrouch: .018, spreadMove: .04, spreadAir: .01,
              maxSpeed: 230 * U, scope: { zoom: [2.5, 6], spreadScoped: .0006 }, adsZoom: 1, killReward: 300, sound: "frontier", pattern: [[.04, 0]] },
  awp:      { id: "awp", name: "Lonestar .338", model: "sniper", slot: "primary", category: "rifle", price: 4750, automatic: false, magazine: 5, reserve: 30,
              damage: 115, armorPen: .975, range: 160, rangeMod: .99, fireMs: 1460, reloadMs: 3700, drawMs: 1250, spreadStand: .08, spreadCrouch: .07, spreadMove: .2, spreadAir: .4,
              maxSpeed: 200 * U, scope: { zoom: [2.5, 8], spreadScoped: .0004 }, adsZoom: 1, killReward: 100, sound: "frontier", pattern: [[.09, 0]] },
};

export type NadeKind = "he" | "flash" | "smoke" | "molotov";
/** throw order for G / the NADE button, and keys 5-8 */
export const NADES: readonly NadeKind[] = ["he", "flash", "smoke", "molotov"];
export type Gear = "kevlar" | "helmet" | "kit" | NadeKind;
export const gear: Record<Gear, { name: string; price: number; max: number; team?: Team }> = {
  kevlar: { name: "Kevlar Vest", price: 650, max: 1 }, helmet: { name: "Kevlar + Helmet", price: 1000, max: 1 },
  kit: { name: "Defuse Kit", price: 400, max: 1, team: "defend" },
  he: { name: "Frag Grenade", price: 300, max: 1 }, flash: { name: "Flashbang", price: 200, max: 2 }, smoke: { name: "Smoke Grenade", price: 300, max: 1 },
  molotov: { name: "Firebomb", price: 400, max: 1 },
};
export const buyMenu: { title: string; items: (WeaponId | Gear)[] }[] = [
  { title: "Pistols", items: ["p18", "k12", "ranger50"] },
  { title: "SMGs", items: ["mx10", "mp9"] },
  { title: "Heavy", items: ["nova"] },
  { title: "Rifles", items: ["ak", "m4", "ssg", "awp"] },
  { title: "Gear", items: ["kevlar", "helmet", "kit"] },
  { title: "Grenades", items: ["he", "flash", "smoke", "molotov"] },
];
export const isWeapon = (id: string): id is WeaponId => id in weapons;

/** Damage after range falloff, hit group and armor. Returns [healthDamage, armorDamage]. */
export function damageFor(spec: WeaponSpec, distance: number, group: "head" | "chest" | "stomach" | "legs", armor: number, helmet: boolean): [number, number] {
  // CS2: range modifier applies per 500 units (12.7 m); head x4, stomach x1.25, legs x0.75
  let dmg = spec.damage * Math.pow(spec.rangeMod, distance / (500 * U));
  dmg *= group === "head" ? 4 : group === "stomach" ? 1.25 : group === "legs" ? .75 : 1;
  const armored = armor > 0 && (group === "head" ? helmet : group !== "legs");
  if (!armored) return [Math.floor(dmg), 0];
  // armor soaks (1 - armorPen) of the hit at a 2:1 rate; if the vest runs out the rest goes to health
  let health = dmg * spec.armorPen, armorDmg = (dmg - health) * .5;
  if (armorDmg > armor) { health = dmg - armor * 2; armorDmg = armor; }
  return [Math.floor(health), Math.floor(armorDmg)];
}

/** Current inaccuracy (radians) for how the shooter is moving. speed01 = speed / weapon max speed. */
export function inaccuracy(spec: WeaponSpec, speed01: number, crouched: boolean, airborne: boolean, scoped: boolean) {
  const base = scoped && spec.scope ? spec.scope.spreadScoped : crouched ? spec.spreadCrouch : spec.spreadStand;
  // standing still or walking slowly (< ~34% of max speed) keeps full accuracy, like counter-strafing
  const move = Math.max(0, (speed01 - .34) / .66);
  return base + spec.spreadMove * move * move + (airborne ? spec.spreadAir : 0);
}

export class WeaponState {
  spec: WeaponSpec = weapons.k12; ammo = this.spec.magazine; reserve = this.spec.reserve; reloading = false;
  shotIndex = 0; drawnAt = 0; private lastShot = -1e9; private reloadStartedAt = 0; private reloadTimer: number | undefined; private reloadGeneration = 0;
  constructor(id?: WeaponId) { if (id) this.select(id); }
  select(id: WeaponId, refill = true, now = performance.now()) {
    this.cancelReload(); this.spec = weapons[id];
    if (refill) { this.ammo = this.spec.magazine; this.reserve = this.spec.reserve; }
    this.shotIndex = 0; this.lastShot = -1e9; this.drawnAt = now;
  }
  canFire(now: number) { return !this.reloading && now - this.drawnAt >= this.spec.drawMs && (this.spec.slot === "melee" || this.ammo > 0) && now - this.lastShot >= this.spec.fireMs; }
  /** Fire a round. Returns the fixed spray offset [up, right] (radians) for THIS bullet: the pattern position after
   *  recovery since the last shot, so a held spray always traces the same path and tapping stays accurate. */
  fired(now: number): [number, number] {
    const heat = this.sprayHeat(now); this.shotIndex = heat;
    this.lastShot = now; if (this.spec.slot !== "melee") this.ammo--;
    const off = sprayOffset(this.spec, heat); this.shotIndex = Math.floor(heat) + 1;
    return off;
  }
  /** Spray recovers: how many shots of the pattern are still "in" (decays ~1 shot per 0.6 x fire interval once you stop). */
  sprayHeat(now: number) { const idle = now - this.lastShot - this.spec.fireMs * 1.15; return idle <= 0 ? this.shotIndex : Math.max(0, this.shotIndex - idle / Math.max(45, this.spec.fireMs * .6)); }
  /** Current spray offset if you fired right now (for the view punch). */
  sprayNow(now: number) { return sprayOffset(this.spec, this.sprayHeat(now)); }
  sinceShot(now: number) { return now - this.lastShot; }
  reloadProgress(now: number) { return this.reloading ? Math.min(1, (now - this.reloadStartedAt) / this.spec.reloadMs) : 0; }
  cancelReload() { this.reloadGeneration++; if (this.reloadTimer !== undefined) window.clearTimeout(this.reloadTimer); this.reloadTimer = undefined; this.reloading = false; this.reloadStartedAt = 0; }
  reload(done: () => void): "started" | "reloading" | "full" | "empty" {
    if (this.spec.slot === "melee") return "full";
    if (this.reloading) return "reloading";
    if (this.ammo >= this.spec.magazine) return "full";
    if (!this.reserve) return "empty";
    const generation = ++this.reloadGeneration, spec = this.spec;
    this.reloading = true; this.reloadStartedAt = performance.now();
    this.reloadTimer = window.setTimeout(() => {
      if (generation !== this.reloadGeneration || this.spec !== spec) return;
      const add = Math.min(this.spec.magazine - this.ammo, this.reserve);
      this.ammo += add; this.reserve -= add; this.reloadTimer = undefined; this.reloading = false; this.reloadStartedAt = 0; this.shotIndex = 0; done();
    }, this.spec.reloadMs);
    return "started";
  }
}
