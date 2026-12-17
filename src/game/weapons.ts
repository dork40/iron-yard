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

const spray = (n: number, up: number, side: number, settle = 9): [number, number][] =>
  Array.from({ length: n }, (_, i) => {
    const u = i < settle ? up * (1 - i / (settle * 2.2)) : up * .35;
    const s = i < 4 ? 0 : side * Math.sin((i - 4) * .55) * (i < settle ? .6 : 1.3);
    return [u, s] as [number, number];
  });
const U = .0254; // one CS unit in meters (speeds below are units/s * U)

export const weapons: Record<WeaponId, WeaponSpec> = {
  // knife out = fastest (260 u/s, the classic CS knife run): +8% over pistols, +21% over the AK
  knife:    { id: "knife", name: "Field Knife", model: "knife", slot: "melee", category: "melee", price: 0, automatic: true, magazine: 0, reserve: 0,
              damage: 40, armorPen: .85, range: 1.6, rangeMod: 1, fireMs: 400, reloadMs: 0, drawMs: 300, spreadStand: 0, spreadCrouch: 0, spreadMove: 0, spreadAir: 0,
              maxSpeed: 260 * U, adsZoom: 1, killReward: 1500, sound: "pistol", pattern: [[0, 0]] },
  p18:      { id: "p18", name: "P-18 Viper", model: "pistol", slot: "secondary", category: "pistol", team: "attack", price: 200, automatic: false, magazine: 20, reserve: 120,
              damage: 30, armorPen: .47, range: 40, rangeMod: .85, fireMs: 150, reloadMs: 2200, drawMs: 600, spreadStand: .006, spreadCrouch: .004, spreadMove: .03, spreadAir: .1,
              maxSpeed: 240 * U, adsZoom: 1.1, killReward: 300, sound: "pistol", pattern: [[.018, 0], [.02, .003], [.02, -.004]] },
  k12:      { id: "k12", name: "K-12 Warden", model: "pistol", slot: "secondary", category: "pistol", team: "defend", price: 200, automatic: false, magazine: 12, reserve: 24,
              damage: 35, armorPen: .505, range: 45, rangeMod: .91, fireMs: 170, reloadMs: 2200, drawMs: 600, spreadStand: .004, spreadCrouch: .003, spreadMove: .028, spreadAir: .1,
              maxSpeed: 240 * U, adsZoom: 1.1, killReward: 300, sound: "pistol", pattern: [[.022, 0], [.024, .004]] },
  ranger50: { id: "ranger50", name: "Ranger .50", model: "deagle", slot: "secondary", category: "pistol", price: 700, automatic: false, magazine: 7, reserve: 35,
              damage: 53, armorPen: .93, range: 60, rangeMod: .81, fireMs: 267, reloadMs: 2200, drawMs: 700, spreadStand: .005, spreadCrouch: .004, spreadMove: .07, spreadAir: .2,
              maxSpeed: 230 * U, adsZoom: 1.15, killReward: 300, sound: "frontier", pattern: [[.07, .01], [.07, -.012]] },
  mx10:     { id: "mx10", name: "MX-10 Hornet", model: "smg", slot: "primary", category: "smg", team: "attack", price: 1050, automatic: true, magazine: 30, reserve: 100,
              damage: 29, armorPen: .575, range: 25, rangeMod: .8, fireMs: 75, reloadMs: 2600, drawMs: 600, spreadStand: .012, spreadCrouch: .009, spreadMove: .02, spreadAir: .08,
              maxSpeed: 240 * U, adsZoom: 1.15, killReward: 600, sound: "modern", pattern: spray(30, .011, .012) },
  mp9:      { id: "mp9", name: "MP-9 Sting", model: "smg", slot: "primary", category: "smg", team: "defend", price: 1250, automatic: true, magazine: 30, reserve: 120,
              damage: 26, armorPen: .6, range: 25, rangeMod: .87, fireMs: 70, reloadMs: 2100, drawMs: 600, spreadStand: .01, spreadCrouch: .008, spreadMove: .018, spreadAir: .08,
              maxSpeed: 240 * U, adsZoom: 1.15, killReward: 600, sound: "modern", pattern: spray(30, .01, .01) },
  nova:     { id: "nova", name: "Nova Mule", model: "shotgun", slot: "primary", category: "heavy", price: 1050, automatic: false, magazine: 8, reserve: 32, pellets: 9,
              damage: 26, armorPen: .5, range: 18, rangeMod: .7, fireMs: 880, reloadMs: 3200, drawMs: 800, spreadStand: .05, spreadCrouch: .045, spreadMove: .06, spreadAir: .1,
              maxSpeed: 220 * U, adsZoom: 1.1, killReward: 900, sound: "frontier", pattern: [[.08, 0]] },
  ak:       { id: "ak", name: "Bramble-47", model: "rifle_ak", slot: "primary", category: "rifle", team: "attack", price: 2700, automatic: true, magazine: 30, reserve: 90,
              damage: 36, armorPen: .775, range: 80, rangeMod: .98, fireMs: 100, reloadMs: 2450, drawMs: 1000, spreadStand: .0025, spreadCrouch: .0018, spreadMove: .085, spreadAir: .25,
              maxSpeed: 215 * U, adsZoom: 1.2, killReward: 300, sound: "frontier", pattern: spray(30, .024, .016) },
  m4:       { id: "m4", name: "Yardline-4", model: "rifle_m4", slot: "primary", category: "rifle", team: "defend", price: 3100, automatic: true, magazine: 30, reserve: 90,
              damage: 33, armorPen: .7, range: 80, rangeMod: .97, fireMs: 90, reloadMs: 3100, drawMs: 1000, spreadStand: .0022, spreadCrouch: .0016, spreadMove: .07, spreadAir: .22,
              maxSpeed: 225 * U, adsZoom: 1.2, killReward: 300, sound: "modern", pattern: spray(30, .019, .013) },
  ssg:      { id: "ssg", name: "SSG Kestrel", model: "scout", slot: "primary", category: "rifle", price: 1700, automatic: false, magazine: 10, reserve: 90,
              damage: 88, armorPen: .85, range: 120, rangeMod: .98, fireMs: 1250, reloadMs: 3700, drawMs: 1250, spreadStand: .02, spreadCrouch: .018, spreadMove: .04, spreadAir: .01,
              maxSpeed: 230 * U, scope: { zoom: [2.5, 6], spreadScoped: .0006 }, adsZoom: 1, killReward: 300, sound: "frontier", pattern: [[.04, 0]] },
  awp:      { id: "awp", name: "Lonestar .338", model: "sniper", slot: "primary", category: "rifle", price: 4750, automatic: false, magazine: 5, reserve: 30,
              damage: 115, armorPen: .975, range: 160, rangeMod: .99, fireMs: 1460, reloadMs: 3700, drawMs: 1250, spreadStand: .08, spreadCrouch: .07, spreadMove: .2, spreadAir: .4,
              maxSpeed: 200 * U, scope: { zoom: [2.5, 8], spreadScoped: .0004 }, adsZoom: 1, killReward: 100, sound: "frontier", pattern: [[.09, 0]] },
};

export type Gear = "kevlar" | "helmet" | "kit" | "he" | "flash" | "smoke";
export const gear: Record<Gear, { name: string; price: number; max: number; team?: Team }> = {
  kevlar: { name: "Kevlar Vest", price: 650, max: 1 }, helmet: { name: "Kevlar + Helmet", price: 1000, max: 1 },
  kit: { name: "Defuse Kit", price: 400, max: 1, team: "defend" },
  he: { name: "Frag Grenade", price: 300, max: 1 }, flash: { name: "Flashbang", price: 200, max: 2 }, smoke: { name: "Smoke Grenade", price: 300, max: 1 },
};
export const buyMenu: { title: string; items: (WeaponId | Gear)[] }[] = [
  { title: "Pistols", items: ["p18", "k12", "ranger50"] },
  { title: "SMGs", items: ["mx10", "mp9"] },
  { title: "Heavy", items: ["nova"] },
  { title: "Rifles", items: ["ak", "m4", "ssg", "awp"] },
  { title: "Gear", items: ["kevlar", "helmet", "kit"] },
  { title: "Grenades", items: ["he", "flash", "smoke"] },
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
  fired(now: number): [number, number] {
    if (now - this.lastShot > Math.max(400, this.spec.fireMs * 3.5)) this.shotIndex = 0;
    this.lastShot = now; if (this.spec.slot !== "melee") this.ammo--;
    const p = this.spec.pattern, kick = p[Math.min(this.shotIndex, p.length - 1)]; this.shotIndex++;
    return kick;
  }
  /** Spray recovers: how many shots of recoil are still "in" the pattern. */
  sprayHeat(now: number) { return Math.max(0, this.shotIndex - (now - this.lastShot) / Math.max(60, this.spec.fireMs)); }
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
