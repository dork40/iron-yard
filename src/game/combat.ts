// Actors (the player and bots share this) and hit resolution.
import * as THREE from "three";
import { Body, MOVE } from "./player";
import { rayBoxes } from "./nav";
import type { Box } from "./map-data";
import { damageFor, WeaponState, type Gear, type NadeKind, type Team, type WeaponId, type WeaponSpec } from "./weapons";

export type HitGroup = "head" | "chest" | "stomach" | "legs";
export type Actor = {
  id: number; name: string; team: Team; isBot: boolean; body: Body; yaw: number; pitch: number;
  health: number; armor: number; helmet: boolean; alive: boolean; money: number;
  primary?: WeaponId; secondary: WeaponId; slot: "primary" | "secondary" | "melee" | "nade";
  weapon: WeaponState; ammo: Partial<Record<WeaponId, [number, number]>>; // saved mag/reserve per owned gun
  nades: Partial<Record<NadeKind, number>>; kit: boolean; hasBomb: boolean;
  kills: number; deaths: number; assists: number; damageThisRound: Map<number, number>;
  flashedUntil: number; lastHurt: number; model?: THREE.Group;
};

/** Mode switches (deathmatch / arms race): free-for-all targeting and spawn protection. Set by modes.ts. */
export const modeRules: { ffa: boolean; invulnerable: (a: Actor, now: number) => boolean } = { ffa: false, invulnerable: () => false };
/** true if b is a valid target for a (teams, or everyone in free-for-all) */
export const isEnemy = (a: Actor, b: Actor) => a !== b && (modeRules.ffa || a.team !== b.team);

export function makeActor(id: number, name: string, team: Team, isBot: boolean, boxes: () => Box[]): Actor {
  const secondary: WeaponId = team === "attack" ? "p18" : "k12";
  return {
    id, name, team, isBot, body: new Body(boxes), yaw: 0, pitch: 0, health: 100, armor: 0, helmet: false, alive: true, money: 800,
    secondary, slot: "secondary", weapon: new WeaponState(secondary), ammo: {}, nades: {}, kit: false, hasBomb: false,
    kills: 0, deaths: 0, assists: 0, damageThisRound: new Map(), flashedUntil: 0, lastHurt: 0,
  };
}

/** Eye position of an actor in world space. */
export const eyeOf = (a: Actor, out = new THREE.Vector3()) => out.set(a.body.pos.x, a.body.pos.y + a.body.eye, a.body.pos.z);
export const aimDir = (yaw: number, pitch: number, out = new THREE.Vector3()) =>
  out.set(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch));

/** Hitboxes, approximated: head sphere, chest/stomach/legs capsules as stacked boxes around the body. */
function hitTest(a: Actor, o: THREE.Vector3, d: THREE.Vector3, maxDist: number): { t: number; group: HitGroup } | undefined {
  const p = a.body.pos, h = a.body.height, crouchK = h / MOVE.height;
  const head = new THREE.Vector3(p.x, p.y + h - .14 * crouchK - .02, p.z);
  let best: { t: number; group: HitGroup } | undefined;
  // head: ray-sphere
  const oc = o.clone().sub(head), b = oc.dot(d), c = oc.lengthSq() - .125 * .125, disc = b * b - c;
  if (disc >= 0) { const t = -b - Math.sqrt(disc); if (t > 0 && t < maxDist) best = { t, group: "head" }; }
  const parts: [HitGroup, number, number, number][] = [ // group, y0, y1 (fraction of height), half width
    ["chest", .55, .8, .2], ["stomach", .42, .55, .18], ["legs", 0, .42, .16],
  ];
  for (const [group, y0, y1, r] of parts) {
    const t = rayBoxes(o.x, o.y, o.z, d.x, d.y, d.z, [{ minX: p.x - r, maxX: p.x + r, minY: p.y + h * y0, maxY: p.y + h * y1, minZ: p.z - r, maxZ: p.z + r }], maxDist);
    if (t < maxDist && (!best || t < best.t)) best = { t, group };
  }
  return best;
}

export type ShotResult = { victim?: Actor; group?: HitGroup; distance: number; damage: number; armorDamage: number; killed: boolean; end: THREE.Vector3; wallNormal?: THREE.Vector3 };

/** Fire one bullet (or pellet). Walls stop bullets; the nearest actor in front of the wall takes the hit. */
export function traceShot(shooter: Actor, origin: THREE.Vector3, dir: THREE.Vector3, spec: WeaponSpec, actors: Actor[], boxes: Box[], friendlyFire = false): ShotResult {
  const range = spec.slot === "melee" ? spec.range : 250;
  const wall = Math.min(range, rayBoxes(origin.x, origin.y, origin.z, dir.x, dir.y, dir.z, boxes, range), dir.y < 0 ? -origin.y / dir.y : Infinity);
  let hit: { a: Actor; t: number; group: HitGroup } | undefined;
  for (const a of actors) {
    if (a === shooter || !a.alive || (!friendlyFire && !isEnemy(shooter, a))) continue;
    const r = hitTest(a, origin, dir, wall); if (r && (!hit || r.t < hit.t)) hit = { a, t: r.t, group: r.group };
  }
  if (!hit) return { distance: wall, damage: 0, armorDamage: 0, killed: false, end: origin.clone().addScaledVector(dir, wall), wallNormal: wall < range ? new THREE.Vector3() : undefined };
  const [hp, ar] = damageFor(spec, hit.t, hit.group, hit.a.armor, hit.a.helmet);
  return { victim: hit.a, group: hit.group, distance: hit.t, damage: hp, armorDamage: ar, killed: false, end: origin.clone().addScaledVector(dir, hit.t) };
}

/** Apply damage; returns true if it killed. */
export function applyDamage(victim: Actor, attacker: Actor, hp: number, armorDmg: number, now: number) {
  if (!victim.alive || modeRules.invulnerable(victim, now)) return false;
  victim.health = Math.max(0, victim.health - hp); victim.armor = Math.max(0, victim.armor - armorDmg); victim.lastHurt = now;
  attacker.damageThisRound.set(victim.id, (attacker.damageThisRound.get(victim.id) ?? 0) + hp);
  if (victim.health > 0) return false;
  victim.alive = false; victim.deaths++;
  return true;
}

export const gearCost = (g: Gear) => ({ kevlar: 650, helmet: 1000, kit: 400, he: 300, flash: 200, smoke: 300, molotov: 400 })[g];

/** Clear line of sight between two points (only walls block; used by bots and flashes). */
export function canSee(a: THREE.Vector3, b: THREE.Vector3, boxes: Box[]) {
  const d = b.clone().sub(a), dist = d.length(); if (dist < 1e-3) return true; d.divideScalar(dist);
  return rayBoxes(a.x, a.y, a.z, d.x, d.y, d.z, boxes, dist) >= dist - .05;
}
