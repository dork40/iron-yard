// CS-style movement (Quake/Source family): friction + acceleration on the ground, tiny air acceleration that
// still lets you air-strafe, walk (Shift) and crouch speeds, 18-unit step-ups, and standing on top of boxes.
// The body is simulated at the feet; the camera sits at eye height above it.
import * as THREE from "three";
import type { Box } from "./map-data";

export type MovementInput = { moveX: number; moveZ: number; walk: boolean; crouch: boolean; jump: boolean };
const U = .0254;
export const MOVE = {
  gravity: 800 * U, jump: 301.99 * U, friction: 5.2, stopSpeed: 80 * U, accelerate: 5.5, airAccelerate: 12, airCap: 30 * U,
  walkScale: .52, crouchScale: .34, stepHeight: 18 * U, radius: 16 * U, height: 72 * U, crouchHeight: 54 * U,
  eye: 64 * U, crouchEye: 46 * U,
};

export class Body {
  pos = new THREE.Vector3(); vel = new THREE.Vector3(); grounded = true; crouch = 0; // 0 standing .. 1 crouched
  landedAt = 0; lastAir = 0; jumpHeld = false; stamina = 0;
  /** fun maps (bhop course): no landing slowdown */
  noLandSlow = false;
  constructor(readonly boxes: () => Box[]) {}
  get height() { return MOVE.height + (MOVE.crouchHeight - MOVE.height) * this.crouch; }
  get eye() { return MOVE.eye + (MOVE.crouchEye - MOVE.eye) * this.crouch; }
  speed2d() { return Math.hypot(this.vel.x, this.vel.z); }

  private hit(x: number, y: number, z: number, h = this.height) {
    const r = MOVE.radius;
    for (const b of this.boxes()) if (x + r > b.minX && x - r < b.maxX && z + r > b.minZ && z - r < b.maxZ && y + h > b.minY && y < b.maxY) return b;
    return undefined;
  }
  /** Highest box top under the feet (or the ground). */
  private floorAt(x: number, z: number, y: number) {
    let top = 0; const r = MOVE.radius * .9;
    for (const b of this.boxes()) if (x + r > b.minX && x - r < b.maxX && z + r > b.minZ && z - r < b.maxZ && b.maxY <= y + .05 && b.maxY > top) top = b.maxY;
    return top;
  }

  /** wish: world-space unit vector of where the player wants to go (or zero). maxSpeed: the held weapon's speed. */
  update(dt: number, wish: THREE.Vector3, input: MovementInput, maxSpeed: number, now: number) {
    // crouch smoothly; can't stand up under a ceiling
    const wantCrouch = input.crouch ? 1 : 0;
    if (wantCrouch < this.crouch && this.hit(this.pos.x, this.pos.y + .02, this.pos.z, MOVE.height)) { /* stay crouched */ }
    else this.crouch += Math.sign(wantCrouch - this.crouch) * Math.min(Math.abs(wantCrouch - this.crouch), dt * 8);

    const scale = this.crouch > .5 ? MOVE.crouchScale : input.walk ? MOVE.walkScale : 1;
    const wishSpeed = wish.lengthSq() > 0 ? maxSpeed * scale : 0;

    if (this.grounded) {
      // friction
      const speed = this.speed2d();
      if (speed > 0) {
        const control = Math.max(speed, MOVE.stopSpeed), drop = control * MOVE.friction * dt, k = Math.max(0, speed - drop) / speed;
        this.vel.x *= k; this.vel.z *= k;
      }
      this.accelerate(wish, wishSpeed, wishSpeed, MOVE.accelerate, dt);
      // jump (no auto-bhop: must re-press)
      if (input.jump && !this.jumpHeld && this.crouch < .9) { this.vel.y = MOVE.jump * (1 - this.stamina * .12); this.grounded = false; this.lastAir = now; }
    } else {
      this.accelerate(wish, Math.min(wishSpeed, MOVE.airCap), wishSpeed, MOVE.airAccelerate, dt);
      this.vel.y -= MOVE.gravity * dt;
    }
    this.jumpHeld = input.jump; this.stamina = Math.max(0, this.stamina - dt * .8);

    // horizontal move with sliding along walls and step-ups
    const steps = Math.max(1, Math.ceil(this.speed2d() * dt / .1));
    for (let i = 0; i < steps; i++) {
      for (const axis of ["x", "z"] as const) {
        const d = this.vel[axis] * dt / steps; if (!d) continue;
        const nx = axis === "x" ? this.pos.x + d : this.pos.x, nz = axis === "z" ? this.pos.z + d : this.pos.z;
        const b = this.hit(nx, this.pos.y, nz);
        if (!b) { this.pos[axis] += d; continue; }
        // step up onto low edges (curbs, sandbags) when grounded
        const rise = b.maxY - this.pos.y;
        if (this.grounded && rise > 0 && rise <= MOVE.stepHeight && !this.hit(nx, b.maxY + .001, nz)) { this.pos.y = b.maxY + .001; this.pos[axis] += d; continue; }
        this.vel[axis] = 0;
      }
    }
    // vertical
    const floor = this.floorAt(this.pos.x, this.pos.z, this.pos.y);
    if (!this.grounded) {
      const ny = this.pos.y + this.vel.y * dt;
      if (this.vel.y > 0 && this.hit(this.pos.x, ny, this.pos.z)) { this.vel.y = 0; } // head bonk
      else if (ny <= floor) { const impact = -this.vel.y; this.pos.y = floor; this.vel.y = 0; this.grounded = true; this.landedAt = now; if (impact > 3 && !this.noLandSlow) { const k = impact > 7 ? .6 : .8; this.vel.x *= k; this.vel.z *= k; } this.stamina = Math.min(1, this.stamina + .4); }
      else this.pos.y = ny;
    } else if (this.pos.y > floor + .02) { // walked off an edge
      if (this.pos.y - floor <= MOVE.stepHeight) this.pos.y = floor; else { this.grounded = false; this.lastAir = now; }
    }
  }
  /** Source-style: speed gained along `wish` is capped by `cap`; the rate uses the full wish speed. */
  private accelerate(wish: THREE.Vector3, cap: number, full: number, accel: number, dt: number) {
    if (full <= 0) return;
    const current = this.vel.x * wish.x + this.vel.z * wish.z, add = cap - current;
    if (add <= 0) return;
    const amount = Math.min(add, accel * full * dt);
    this.vel.x += wish.x * amount; this.vel.z += wish.z * amount;
  }
}

/** The local player: a Body plus view angles. */
export class FpsPlayer {
  body: Body; yaw = 0; pitch = 0; health = 100; armor = 0; helmet = false;
  constructor(readonly camera: THREE.PerspectiveCamera, boxes: () => Box[]) { this.body = new Body(boxes); camera.rotation.order = "YXZ"; }
  look(x: number, y: number, sensitivity: number) { this.yaw -= x * sensitivity; this.pitch = THREE.MathUtils.clamp(this.pitch - y * sensitivity, -1.53, 1.53); }
  wish(input: MovementInput) {
    const v = new THREE.Vector3(input.moveX, 0, -input.moveZ);
    if (v.lengthSq() > 1) v.normalize();
    return v.applyAxisAngle(new THREE.Vector3(0, 1, 0), this.yaw);
  }
  place(x: number, y: number, z: number, yaw: number) { this.body.pos.set(x, y, z); this.body.vel.set(0, 0, 0); this.body.grounded = true; this.yaw = yaw; this.pitch = 0; }
}
