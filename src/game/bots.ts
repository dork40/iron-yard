// Bot brains for 5v5 bomb defusal. Bots use the SAME movement (Body) and weapon accuracy rules as the player,
// so they have to stop to shoot accurately, they spray with recoil, and they can't see through walls.
//
//   buy      -> spend money like a player would (rifle if affordable, armor, maybe a nade)
//   execute  -> attackers walk a nav path to the chosen site; one carries and plants the bomb
//   hold     -> defenders take an angle on a site entrance and wait
//   engage   -> enemy seen: react (difficulty), counter-strafe, track the target with human-ish aim, burst/spray
//   hunt     -> heard or lost the enemy: path to the last known position, walking (quiet) when close
//   retake / defuse, guard bomb after planting
import * as THREE from "three";
import { aimDir, canSee, eyeOf, isEnemy, modeRules, type Actor } from "./combat";
const modeRulesFfa = () => modeRules.ffa;
import type { Match } from "./match";
import type { MapData, Rect } from "./map-data";
import { NavGrid, type Vec2 } from "./nav";
import type { MovementInput } from "./player";
import { inaccuracy, NADES, weapons, type NadeKind, type WeaponId } from "./weapons";

export type BotSkill = "rookie" | "standard" | "veteran" | "elite";
type Tune = { reaction: number; aimSpeed: number; aimError: number; headChance: number; spray: number; recoilControl: number; fov: number; hearing: number };
const TUNE: Record<BotSkill, Tune> = {
  rookie:   { reaction: 520, aimSpeed: 4.5, aimError: .09, headChance: .1, spray: 4, recoilControl: .2, fov: 100, hearing: 14 },
  standard: { reaction: 330, aimSpeed: 7, aimError: .05, headChance: .25, spray: 7, recoilControl: .5, fov: 110, hearing: 22 },
  veteran:  { reaction: 230, aimSpeed: 10, aimError: .028, headChance: .45, spray: 10, recoilControl: .75, fov: 120, hearing: 30 },
  elite:    { reaction: 170, aimSpeed: 14, aimError: .016, headChance: .65, spray: 14, recoilControl: .9, fov: 130, hearing: 36 },
};

export type Brain = {
  actor: Actor; skill: BotSkill; seed: number; state: "execute" | "hold" | "engage" | "hunt" | "plant" | "defuse" | "guard";
  path: Vec2[]; goal?: Vec2; goalLook?: number; target?: Actor; seenAt: number; reactAt: number; lastKnown?: THREE.Vector3; lastKnownAt: number;
  aimYaw: number; aimPitch: number; aimOffset: THREE.Vector2; strafeDir: number; strafeUntil: number; burst: number; nextRepath: number;
  crouchUntil: number; trigger: boolean; jump: boolean; walk: boolean; crouch: boolean; moveX: number; moveZ: number; use: boolean;
  wantsReload: boolean; siteFor: "A" | "B";
  /** a teammate's radio order (offline matches): overrides the round plan until the round ends or it's cleared */
  order?: BotOrder;
};
export type BotOrder = { kind: "follow"; leader: Actor } | { kind: "hold"; at: Vec2; look: number } | { kind: "site"; site: "A" | "B" } | { kind: "push" };

/** Give an order to one bot (undefined = back to its own plan). */
export function orderBot(b: Brain, order: BotOrder | undefined, map: MapData, nav: NavGrid) {
  b.order = order; b.path = []; b.nextRepath = 0;
  if (b.state !== "engage" && b.state !== "plant" && b.state !== "defuse") { b.state = b.actor.team === "attack" ? "execute" : "hold"; b.lastKnown = undefined; }
  if (order?.kind === "site") {
    b.siteFor = order.site; const site = map.sites.find(s => s.name === order.site) ?? map.sites[0]; if (!site) return; const c = center(site.rect), r = site.rect;
    b.goal = nav.snap({ x: c.x + (rnd(b) - .5) * (r[1] - r[0]) * .6, z: c.z + (rnd(b) - .5) * (r[3] - r[2]) * .6 });
  } else if (order?.kind === "hold") b.goal = nav.snap(order.at);
}

const rnd = (b: Brain) => ((b.seed = (b.seed * 1664525 + 1013904223) >>> 0) / 4294967296);
const center = (r: Rect): Vec2 => ({ x: (r[0] + r[1]) / 2, z: (r[2] + r[3]) / 2 });
const inRect = (p: { x: number; z: number }, r: Rect) => p.x > r[0] && p.x < r[1] && p.z > r[2] && p.z < r[3];
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

export function makeBrain(actor: Actor, skill: BotSkill, seed: number): Brain {
  return { actor, skill, seed, state: "execute", path: [], seenAt: 0, reactAt: 0, lastKnownAt: 0, aimYaw: actor.yaw, aimPitch: 0,
    aimOffset: new THREE.Vector2(), strafeDir: 1, strafeUntil: 0, burst: 0, nextRepath: 0, crouchUntil: 0, trigger: false, jump: false,
    walk: false, crouch: false, moveX: 0, moveZ: 0, use: false, wantsReload: false, siteFor: "A" };
}

/** Bot shopping, same prices and team restrictions as the player's buy menu. */
export function botBuy(a: Actor, buy: (id: WeaponId | "kevlar" | "helmet" | "kit" | NadeKind) => boolean, round: number) {
  const rifle: WeaponId = a.team === "attack" ? "ak" : "m4", smg: WeaponId = a.team === "attack" ? "mx10" : "mp9";
  const eco = a.money < 2000 && !a.primary && round > 1 && round !== 13;
  if (!a.primary && !eco) {
    if (a.money >= 4750 + 1000 && Math.random() < .12) buy("awp");
    else if (a.money >= weapons[rifle].price + 650) buy(rifle);
    else if (a.money >= 1700 + 650 && Math.random() < .2) buy("ssg");
    else if (a.money >= weapons[smg].price + 650) buy(smg);
  }
  if (a.money >= 1000 && !a.helmet && a.primary) buy("helmet"); else if (a.money >= 650 && !a.armor) buy("kevlar");
  if (round === 1 && a.money >= 650) buy("kevlar");
  if (!a.primary && a.money >= 700 && Math.random() < .4) buy("ranger50");
  if (a.team === "defend" && a.money >= 400 && !a.kit && Math.random() < .5) buy("kit");
  if (a.money >= 300 && Math.random() < .5) buy("smoke");
  if (a.money >= 200 && Math.random() < .5) buy("flash");
  if (a.money >= 300 && Math.random() < .35) buy("he");
}

/** Per-round orders: attackers pick one site together, defenders split 3/2. */
export function planRound(brains: Brain[], map: MapData, nav: NavGrid) {
  const attackSite: "A" | "B" = Math.random() < .5 ? "A" : "B";
  let d = 0;
  for (const b of brains) {
    b.path = []; b.target = undefined; b.lastKnown = undefined; b.trigger = false; b.burst = 0; b.order = undefined;
    if (b.actor.team === "attack") { b.state = "execute"; b.siteFor = attackSite; }
    else { b.state = "hold"; b.siteFor = d++ % 5 < 3 ? (Math.random() < .5 ? "A" : "B") : (attackSite === "A" ? "B" : "A"); }
    const site = map.sites.find(s => s.name === b.siteFor) ?? map.sites[0];
    if (!site) { b.state = "hunt"; b.goal = nav.snap({ x: 0, z: 0 }); continue; } // no bombsites (aim maps): just hunt
    b.siteFor = site.name; // one-site maps (Wingman): everyone plays A
    const c = center(site.rect), r = site.rect;
    // spread out inside the site so they don't stack on one tile
    b.goal = nav.snap({ x: c.x + (rnd(b) - .5) * (r[1] - r[0]) * .7, z: c.z + (rnd(b) - .5) * (r[3] - r[2]) * .7 });
  }
}

export type BotWorld = {
  map: MapData; nav: NavGrid; actors: Actor[]; match: Match; now: number; boxes: import("./map-data").Box[];
  /** called by the brain when it hears gunfire, etc. */
  noises: { pos: THREE.Vector3; at: number; team: string }[];
  bombPos?: THREE.Vector3; droppedBomb?: THREE.Vector3;
};

/** Think one tick; fills brain.move*, brain.trigger, etc. The game applies them through the same code as the player. */
export function think(b: Brain, w: BotWorld, dt: number): MovementInput {
  const a = b.actor, t = TUNE[b.skill], now = w.now, eye = eyeOf(a);
  b.trigger = false; b.jump = false; b.use = false; b.walk = false;
  if (!a.alive) return { moveX: 0, moveZ: 0, walk: false, crouch: false, jump: false };

  // ── perception ──
  let best: Actor | undefined, bestD = Infinity;
  const fovCos = Math.cos((t.fov / 2) * Math.PI / 180), look = aimDir(a.yaw, 0);
  for (const e of w.actors) {
    if (!e.alive || !isEnemy(a, e)) continue;
    const head = eyeOf(e), to = head.clone().sub(eye), dist = to.length(); to.divideScalar(dist);
    const inFov = to.x * look.x + to.z * look.z > fovCos * Math.hypot(to.x, to.z) || dist < 2.5;
    const flashed = now < a.flashedUntil;
    if (!inFov || flashed) continue;
    const chest = head.clone(); chest.y -= .45;
    if ((canSee(eye, head, w.boxes) || canSee(eye, chest, w.boxes)) && dist < bestD) { best = e; bestD = dist; }
  }
  if (best) {
    if (b.target !== best) { b.target = best; b.seenAt = now; b.reactAt = now + t.reaction * (.75 + rnd(b) * .6); b.aimOffset.set((rnd(b) - .5) * t.aimError * 2, (rnd(b) - .5) * t.aimError * 1.4); }
    b.lastKnown = best.body.pos.clone(); b.lastKnownAt = now; b.state = "engage";
  } else if (b.state === "engage") {
    b.target = undefined; b.state = b.lastKnown ? "hunt" : (a.team === "attack" ? "execute" : "hold"); b.path = [];
  }
  // hearing: gunshots/footsteps of enemies
  if (!best) for (const n of w.noises) {
    if ((n.team === a.team && !modeRulesFfa()) || now - n.at > 300) continue;
    if (b.order?.kind === "hold" || b.order?.kind === "follow") break; // ordered to stay: turn toward it but don't leave
    if (n.pos.distanceTo(a.body.pos) < t.hearing && (!b.lastKnown || now - b.lastKnownAt > 1500)) {
      b.lastKnown = n.pos.clone(); b.lastKnownAt = now; if (b.state !== "plant" && b.state !== "defuse") { b.state = "hunt"; b.path = []; }
    }
  }

  // ── objective overrides ──
  const phase = w.match.phase;
  if (phase === "freeze") return { moveX: 0, moveZ: 0, walk: false, crouch: false, jump: false };
  if (a.team === "attack" && a.hasBomb && !best) {
    const site = w.map.sites.find(s => inRect(a.body.pos, s.rect));
    if (site && phase === "live") { b.state = "plant"; b.use = true; w.match.beginPlant(a, site.name, now); return { moveX: 0, moveZ: 0, walk: false, crouch: true, jump: false }; }
  }
  if (a.team === "attack" && w.droppedBomb && !a.hasBomb && !best && b.state !== "engage") { b.goal = { x: w.droppedBomb.x, z: w.droppedBomb.z }; if (b.state !== "hunt") b.state = "execute"; }
  if (phase === "planted" && w.bombPos && !best) {
    if (a.team === "defend") {
      const d = Math.hypot(a.body.pos.x - w.bombPos.x, a.body.pos.z - w.bombPos.z);
      if (d < 1.4) { b.state = "defuse"; b.use = true; w.match.beginDefuse(a, now); return { moveX: 0, moveZ: 0, walk: false, crouch: true, jump: false }; }
      b.goal = { x: w.bombPos.x, z: w.bombPos.z }; if (b.state !== "hunt") b.state = "execute";
    } else if (b.state !== "hunt") { b.state = "guard"; b.goal ??= w.nav.snap({ x: w.bombPos.x + (rnd(b) - .5) * 10, z: w.bombPos.z + (rnd(b) - .5) * 10 }); }
  }
  if (b.state !== "defuse" && w.match.defusing?.by === a) w.match.cancelDefuse(a);
  if (b.state !== "plant" && w.match.planting?.by === a) w.match.cancelPlant(a);

  // ── combat ──
  let moveX = 0, moveZ = 0, crouch = false;
  const spec = a.weapon.spec;
  if (b.state === "engage" && b.target) {
    const e = b.target, head = eyeOf(e); head.y -= .02;
    const aimPoint = rnd(b) < t.headChance || spec.id === "awp" ? head : head.clone().setY(e.body.pos.y + e.body.height * .66);
    const to = aimPoint.clone().sub(eye), dist = to.length();
    let wantYaw = Math.atan2(-to.x, -to.z), wantPitch = Math.asin(to.y / dist);
    // the error shrinks the longer they've been tracking (flick, then settle)
    const settle = Math.min(1, (now - b.seenAt) / (900 / t.aimSpeed * 4));
    wantYaw += b.aimOffset.x * (1 - settle * .85); wantPitch += b.aimOffset.y * (1 - settle * .85);
    // recoil compensation: pull down against the spray like a person would (imperfectly)
    wantPitch -= a.weapon.sprayHeat(now) * (spec.pattern[0]?.[0] ?? 0) * .6 * t.recoilControl;
    const dy = wrap(wantYaw - b.aimYaw), dp = wantPitch - b.aimPitch, k = Math.min(1, t.aimSpeed * dt);
    b.aimYaw += dy * k; b.aimPitch += dp * k;
    a.yaw = b.aimYaw; a.pitch = b.aimPitch;
    const onTarget = Math.abs(wrap(wantYaw - b.aimYaw)) < .045 + 1 / Math.max(4, dist) && Math.abs(wantPitch - b.aimPitch) < .05;
    // movement: counter-strafe (stop) before shooting; strafe between bursts; crouch-spray at mid range sometimes
    const speed01 = a.body.speed2d() / spec.maxSpeed;
    if (now > b.strafeUntil) { b.strafeDir = rnd(b) < .5 ? -1 : 1; b.strafeUntil = now + 350 + rnd(b) * 700; if (rnd(b) < .25 && dist > 8) b.crouchUntil = now + 1200; }
    const shooting = now >= b.reactAt && onTarget;
    if (shooting && speed01 > .3) moveX = -Math.sign(localStrafe(a)) * 1; // tap the opposite key to stop
    else if (!shooting || b.burst >= t.spray) moveX = b.strafeDir;
    crouch = now < b.crouchUntil;
    if (spec.id === "awp" || spec.id === "ssg") { moveX = shooting ? 0 : moveX; }
    if (shooting && inaccuracy(spec, speed01, crouch, !a.body.grounded, Boolean(spec.scope)) < .02 + 1 / Math.max(8, dist * 6)) {
      b.trigger = true; b.burst++;
      if (b.burst > t.spray + (spec.automatic ? 0 : 99)) { b.burst = 0; b.reactAt = now + 180 + rnd(b) * 200; }
    }
    if (dist < 2 && spec.slot === "melee") moveZ = 1;
    if (a.weapon.ammo === 0) b.wantsReload = true;
    return { moveX, moveZ, walk: false, crouch, jump: false };
  }
  if (a.weapon.ammo < a.weapon.spec.magazine * .4 && a.weapon.reserve > 0) b.wantsReload = true;

  // ── radio orders ──
  let holdLook: number | undefined;
  const o = b.order;
  if (o && b.state !== "plant" && b.state !== "defuse" && !(phase === "planted" && a.team === "defend")) {
    if (o.kind === "follow") {
      if (!o.leader.alive) b.order = undefined;
      else {
        const lp = o.leader.body.pos, d = Math.hypot(lp.x - a.body.pos.x, lp.z - a.body.pos.z);
        // trail a couple of metres behind and to the side, like a teammate would, instead of standing on your toes
        if (!b.goal || Math.hypot(b.goal.x - lp.x, b.goal.z - lp.z) > 3) {
          const side = (b.seed % 2 ? 1 : -1) * (1.2 + (b.seed % 3) * .6), back = 1.8 + (b.seed % 4) * .5, yw = o.leader.yaw;
          b.goal = w.nav.snap({ x: lp.x + Math.sin(yw) * back + Math.cos(yw) * side, z: lp.z + Math.cos(yw) * back - Math.sin(yw) * side }); b.path = []; b.nextRepath = 0;
        }
        b.state = "hold";
        if (d < 4.5 && Math.hypot(b.goal.x - a.body.pos.x, b.goal.z - a.body.pos.z) < 1.2) holdLook = o.leader.yaw; // arrived: watch where you're looking
      }
    } else if (o.kind === "hold") { b.goal = w.nav.snap(o.at); b.state = "hold"; holdLook = o.look; }
    else if (o.kind === "site") { if (b.state !== "hunt") b.state = a.team === "attack" ? "execute" : "hold"; }
    else if (o.kind === "push") {
      // go find them: head for the nearest living enemy (rough position, like a callout), re-aim every couple of seconds
      if (!b.goal || now > b.nextRepath) {
        let near: Actor | undefined, nd = Infinity;
        for (const e of w.actors) if (e.alive && isEnemy(a, e)) { const d = e.body.pos.distanceTo(a.body.pos); if (d < nd) { nd = d; near = e; } }
        if (near) b.goal = w.nav.snap({ x: near.body.pos.x, z: near.body.pos.z });
      }
      if (b.state !== "hunt") b.state = "execute";
    }
  }

  // ── navigation ──
  let goal = b.goal;
  if (b.state === "hunt" && b.lastKnown) { goal = { x: b.lastKnown.x, z: b.lastKnown.z }; if (now - b.lastKnownAt > 9000) { b.lastKnown = undefined; b.state = a.team === "attack" ? "execute" : "hold"; } }
  if (goal) {
    if (!b.path.length || now > b.nextRepath) { b.path = w.nav.path({ x: a.body.pos.x, z: a.body.pos.z }, goal); b.nextRepath = now + 1500 + rnd(b) * 1000; }
    let next = b.path[0];
    while (next && Math.hypot(next.x - a.body.pos.x, next.z - a.body.pos.z) < .6) { b.path.shift(); next = b.path[0]; }
    if (next) {
      const wantYaw = Math.atan2(-(next.x - a.body.pos.x), -(next.z - a.body.pos.z));
      b.aimYaw += wrap(wantYaw - b.aimYaw) * Math.min(1, dt * 6); b.aimPitch *= .9; a.yaw = b.aimYaw; a.pitch = b.aimPitch;
      moveZ = 1;
      // walk (silent) when closing in on a known enemy or holding a site
      const near = b.lastKnown && b.lastKnown.distanceTo(a.body.pos) < 12;
      if (o?.kind === "follow") b.walk = Boolean(o.leader.body.speed2d() < 3.2 && Math.hypot(o.leader.body.pos.x - a.body.pos.x, o.leader.body.pos.z - a.body.pos.z) < 6); // walk when you walk
      else if (o?.kind === "push") b.walk = false;
      else if (near || (b.state === "hold" && Math.hypot(goal.x - a.body.pos.x, goal.z - a.body.pos.z) < 6)) b.walk = true;
    } else if (b.state === "hold" || b.state === "guard") {
      // reached the spot: face the most likely entrance (toward the enemy spawn) and wait
      const enemySpawn = a.team === "defend" ? w.map.playerSpawns[0] : w.map.botSpawns[0];
      const want = (holdLook ?? Math.atan2(-(enemySpawn[0] - a.body.pos.x), -(enemySpawn[2] - a.body.pos.z))) + Math.sin(now / 1700 + b.seed) * (holdLook === undefined ? .6 : .35);
      b.aimYaw += wrap(want - b.aimYaw) * Math.min(1, dt * 2); a.yaw = b.aimYaw;
    } else if (b.state === "hunt") { b.lastKnown = undefined; b.state = a.team === "attack" ? "execute" : "hold"; }
  }
  return { moveX, moveZ, walk: b.walk, crouch, jump: false };
}

/** Sideways speed in the actor's own frame (+ = moving right). */
function localStrafe(a: Actor) { const r = new THREE.Vector3(Math.cos(a.yaw), 0, -Math.sin(a.yaw)); return a.body.vel.x * r.x + a.body.vel.z * r.z; }
