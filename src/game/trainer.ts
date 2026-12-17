// Aim Trainer drills on the 'aim-range' map: Flick, Reaction, Tracking, Spray control.
// Targets are plain three.js meshes; hits are tested against the player's real shot rays (same spread/recoil).
import * as THREE from "three";
import { aimDir, eyeOf, type ShotResult } from "./combat";
import type { ModeCtx } from "./modes";
import * as sfx from "./sfx";
import { sprayOffset, weapons, type WeaponId } from "./weapons";

export type Drill = "flick" | "reaction" | "tracking" | "spray";
export const DRILLS: { id: Drill; name: string; desc: string }[] = [
  { id: "flick", name: "Flick", desc: "Targets pop up anywhere · 30 s" },
  { id: "reaction", name: "Reaction", desc: "Shoot the moment it turns green · 5 tries" },
  { id: "tracking", name: "Tracking", desc: "Keep your crosshair on a strafing bot · 20 s" },
  { id: "spray", name: "Spray control", desc: "Hold fire at the wall, see your pattern · 30 s" },
];
export type TrainerResult = { drill: Drill; score: number; hits: number; shots: number; accuracy: number; avgReactionMs: number; bestReactionMs: number; onTargetPct?: number };

const DUR: Record<Drill, number> = { flick: 30000, reaction: 0, tracking: 20000, spray: 30000 };
const GUN: Record<Drill, WeaponId> = { flick: "ak", reaction: "k12", tracking: "mp9", spray: "ak" };
const BOARD = { z: -6, w: 3, h: 3, cy: 1.6 };

function discTexture() {
  const c = document.createElement("canvas"); c.width = c.height = 128; const g = c.getContext("2d")!;
  for (const [r, col] of [[64, "#f4f1ea"], [52, "#d8322a"], [38, "#f4f1ea"], [24, "#d8322a"], [10, "#f4f1ea"]] as [number, string][]) { g.fillStyle = col; g.beginPath(); g.arc(64, 64, r, 0, 7); g.fill(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

export class Trainer {
  drill: Drill = "flick"; running = false; startedAt = 0; endsAt = 0;
  shots = 0; hits = 0; reactions: number[] = []; score = 0; misses = 0;
  private group = new THREE.Group(); private discMat = new THREE.MeshBasicMaterial({ map: discTexture(), side: THREE.DoubleSide });
  private target?: { mesh: THREE.Object3D; pos: THREE.Vector3; r: number; born: number };
  // reaction
  private rState: "wait" | "go" | "result" = "wait"; private rAt = 0; private rTries = 0; private rMsg = "";
  // tracking
  private dummy?: THREE.Group; private dVel = 3.2; private dTurnAt = 0; private onTarget = 0; private sampled = 0;
  // spray
  private board?: { mesh: THREE.Mesh; canvas: HTMLCanvasElement; tex: THREE.CanvasTexture }; private sprayShot = 0; private lastSprayAt = 0; private sprayIn = 0;
  private hudEl: HTMLElement; private reactEl: HTMLElement;
  constructor(private readonly ctx: ModeCtx, private readonly onDone: (r: TrainerResult) => void) {
    ctx.scene.add(this.group);
    this.hudEl = document.createElement("div"); this.hudEl.className = "iy-trainer-hud"; this.hudEl.hidden = true; ctx.root.querySelector("#iy-hud")!.append(this.hudEl);
    this.reactEl = document.createElement("div"); this.reactEl.className = "iy-react"; this.reactEl.hidden = true; ctx.root.querySelector("#iy-hud")!.append(this.reactEl);
  }
  start(drill: Drill, now: number) {
    this.stop(); this.drill = drill; this.running = true; this.startedAt = now; this.endsAt = DUR[drill] ? now + DUR[drill] : Infinity;
    this.shots = this.hits = this.score = this.misses = 0; this.reactions = []; this.onTarget = this.sampled = 0; this.rTries = 0; this.sprayShot = 0; this.sprayIn = 0;
    const me = this.ctx.me(), p = this.ctx.player();
    me.body.pos.set(0, 0, 4); me.body.vel.set(0, 0, 0); p.yaw = me.yaw = 0; p.pitch = me.pitch = 0;
    me.primary = GUN[drill] === "k12" ? undefined : GUN[drill]; me.secondary = "k12"; me.ammo = {}; me.armor = 100; me.health = 100;
    this.ctx.equip(me, me.primary ? "primary" : "secondary", true);
    if (drill === "flick") this.spawnDisc(now);
    if (drill === "reaction") this.nextReaction(now);
    if (drill === "tracking") this.makeDummy(now);
    if (drill === "spray") this.makeBoard();
    this.hudEl.hidden = false;
  }
  stop() {
    this.running = false; this.target = undefined; this.dummy = undefined; this.board = undefined;
    for (const c of [...this.group.children]) this.group.remove(c);
    this.hudEl.hidden = true; this.reactEl.hidden = true;
  }
  dispose() { this.stop(); this.ctx.scene.remove(this.group); this.hudEl.remove(); this.reactEl.remove(); }

  // ── targets ──
  private spawnDisc(now: number, at?: THREE.Vector3) {
    if (this.target) this.group.remove(this.target.mesh);
    const r = this.drill === "reaction" ? .45 : .32;
    const pos = at ?? new THREE.Vector3((Math.random() - .5) * 14, .7 + Math.random() * 2.6, -6 - Math.random() * 10);
    const holder = new THREE.Group(); holder.position.copy(pos);
    const eye = eyeOf(this.ctx.me()); holder.rotation.y = Math.atan2(eye.x - pos.x, eye.z - pos.z);
    holder.add(new THREE.Mesh(new THREE.CircleGeometry(r, 32), this.discMat));
    if (this.drill === "flick") { const stand = new THREE.Mesh(new THREE.CylinderGeometry(.02, .02, pos.y), new THREE.MeshStandardMaterial({ color: "#555" })); stand.position.set(0, -pos.y / 2, -.03); holder.add(stand); }
    this.group.add(holder);
    this.target = { mesh: holder, pos, r, born: now };
  }
  private makeDummy(now: number) {
    const g = new THREE.Group(), mat = new THREE.MeshStandardMaterial({ color: "#c0392b", roughness: .5 }), headM = new THREE.MeshStandardMaterial({ color: "#f0d0b0", roughness: .6 });
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(.24, 1.0, 4, 10), mat); body.position.y = .8; body.castShadow = true;
    const head = new THREE.Mesh(new THREE.SphereGeometry(.15, 14, 10), headM); head.position.y = 1.6; head.castShadow = true;
    g.add(body, head); g.position.set(0, 0, -8); this.group.add(g); this.dummy = g; this.dTurnAt = now + 800;
  }
  private makeBoard() {
    const canvas = document.createElement("canvas"); canvas.width = canvas.height = 512; const tex = new THREE.CanvasTexture(canvas); tex.colorSpace = THREE.SRGBColorSpace;
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(BOARD.w, BOARD.h), new THREE.MeshBasicMaterial({ map: tex }));
    mesh.position.set(0, BOARD.cy, BOARD.z); this.group.add(mesh); this.board = { mesh, canvas, tex }; this.clearBoard();
  }
  private clearBoard() {
    const b = this.board; if (!b) return; const g = b.canvas.getContext("2d")!, S = 512;
    g.fillStyle = "#e9e4d8"; g.fillRect(0, 0, S, S); g.strokeStyle = "#333"; g.lineWidth = 2;
    for (const r of [.15, .35, .6]) { g.beginPath(); g.arc(S / 2, S / 2, r / BOARD.w * S, 0, 7); g.stroke(); }
    g.beginPath(); g.moveTo(S / 2, 0); g.lineTo(S / 2, S); g.moveTo(0, S / 2); g.lineTo(S, S / 2); g.globalAlpha = .25; g.stroke(); g.globalAlpha = 1;
    // the gun's fixed pattern, faint: where 30 bullets land if you don't pull down (pull the mirror image of it)
    const spec = weapons[GUN.spray], dist = 10, px = (m: number) => S / 2 + m / BOARD.w * S;
    g.fillStyle = "#8b8274"; g.font = "bold 9px ui-monospace, monospace"; g.textAlign = "center";
    for (let i = 0; i < spec.magazine; i++) { const [u, r] = sprayOffset(spec, i), x = px(Math.tan(r) * dist), y = S / 2 - Math.tan(u) * dist / BOARD.h * S;
      g.globalAlpha = .45; g.beginPath(); g.arc(x, y, 4, 0, 7); g.fill(); if (i % 5 === 4) { g.globalAlpha = .7; g.fillText(String(i + 1), x + 11, y + 3); } }
    g.globalAlpha = .75; g.textAlign = "left"; g.fillText("GREY = RAW PATTERN · PULL THE OPPOSITE WAY", 8, S - 10); g.globalAlpha = 1;
    g.fillStyle = "#333"; g.font = "bold 22px sans-serif"; g.fillText("SPRAY HERE · 10 m", 14, 30); b.tex.needsUpdate = true;
  }
  private nextReaction(now: number) {
    this.rState = "wait"; this.rAt = now + 1200 + Math.random() * 2300; this.rMsg = "WAIT FOR GREEN…";
    if (this.target) { this.group.remove(this.target.mesh); this.target = undefined; }
  }

  // ── per tick ──
  tick(now: number, dt: number) {
    if (!this.running) return;
    const me = this.ctx.me(); me.health = 100; if (me.weapon.reserve < me.weapon.spec.magazine * 2) me.weapon.reserve = me.weapon.spec.reserve; // endless reserve
    if (this.drill === "flick" && this.target && now - this.target.born > 2600) { this.misses++; this.spawnDisc(now); }
    if (this.drill === "reaction") {
      if (this.rState === "wait" && now >= this.rAt) {
        this.rState = "go"; this.rAt = now; this.rMsg = "SHOOT!"; sfx.ui("click");
        const p = this.ctx.player(); this.spawnDisc(now, eyeOf(me).addScaledVector(aimDir(p.yaw, p.pitch), 8));
      }
      if (this.rState === "result" && now >= this.rAt) { if (this.rTries >= 5) return this.finish(now); this.nextReaction(now); }
    }
    if (this.drill === "tracking" && this.dummy) {
      const d = this.dummy;
      if (now > this.dTurnAt || Math.abs(d.position.x) > 6.5) { this.dVel = -Math.sign(this.dVel || 1) * (2.2 + Math.random() * 2.4); if (Math.abs(d.position.x) > 6.5) this.dVel = -Math.sign(d.position.x) * Math.abs(this.dVel); this.dTurnAt = now + 500 + Math.random() * 1300; }
      d.position.x += this.dVel * dt;
      const p = this.ctx.player(), o = eyeOf(me), dir = aimDir(p.yaw, p.pitch);
      this.sampled++; if (this.dummyHit(o, dir) !== undefined) this.onTarget++;
    }
    if (now >= this.endsAt) this.finish(now);
  }
  private dummyHit(o: THREE.Vector3, d: THREE.Vector3): number | undefined {
    const g = this.dummy; if (!g) return;
    const head = g.position.clone().setY(1.6), body = g.position.clone().setY(.9);
    return raySphere(o, d, head, .17) ?? raySphere(o, d, body, .32) ?? raySphere(o, d, body.clone().setY(.45), .28) ?? raySphere(o, d, body.clone().setY(1.25), .28);
  }
  /** Called for each of the player's shot rays. Returns true if a trainer target was hit. */
  onShot(origin: THREE.Vector3, dir: THREE.Vector3, res: ShotResult, now: number) {
    if (!this.running) return false;
    this.shots++;
    if (this.drill === "reaction") {
      if (this.rState === "wait") { this.rMsg = "TOO SOON!"; this.rAt = now + 1500 + Math.random() * 2000; sfx.ui("deny"); return false; }
      if (this.rState === "go") { const ms = now - this.rAt; this.reactions.push(ms); this.rTries++; this.hits++; this.rState = "result"; this.rMsg = `${Math.round(ms)} ms`; this.rAt = now + 1100; return true; }
      return false;
    }
    if (this.drill === "flick" && this.target) {
      const t = raySphere(origin, dir, this.target.pos, this.target.r);
      if (t !== undefined && t < res.distance + .05) { this.hits++; this.reactions.push(now - this.target.born); this.score += 100 + Math.max(0, Math.round(80 - (now - this.target.born) / 15)); this.spawnDisc(now); return true; }
      return false;
    }
    if (this.drill === "tracking") { const t = this.dummyHit(origin, dir); if (t !== undefined && t < res.distance + .05) { this.hits++; return true; } return false; }
    if (this.drill === "spray" && this.board && dir.z < 0) {
      const t = (BOARD.z - origin.z) / dir.z, p = origin.clone().addScaledVector(dir, t);
      if (now - this.lastSprayAt > 700) { this.sprayShot = 0; this.clearBoard(); } this.lastSprayAt = now; this.sprayShot++;
      const u = (p.x + BOARD.w / 2) / BOARD.w, v = 1 - (p.y - (BOARD.cy - BOARD.h / 2)) / BOARD.h;
      if (u < 0 || u > 1 || v < 0 || v > 1) return false;
      const g = this.board.canvas.getContext("2d")!, k = Math.min(1, this.sprayShot / 30);
      g.fillStyle = `hsl(${120 - k * 120},80%,38%)`; g.beginPath(); g.arc(u * 512, v * 512, 6, 0, 7); g.fill();
      g.fillStyle = "#fff"; g.font = "bold 8px sans-serif"; g.textAlign = "center"; g.fillText(String(this.sprayShot), u * 512, v * 512 + 3); this.board.tex.needsUpdate = true;
      this.hits++; if (Math.hypot(p.x, p.y - BOARD.cy) < .35) { this.sprayIn++; this.score += 10; }
      return true;
    }
    return false;
  }
  hud(now: number) {
    if (!this.running) return;
    const left = this.endsAt === Infinity ? "" : `${Math.max(0, (this.endsAt - now) / 1000).toFixed(1)} s · `;
    const acc = this.shots ? Math.round(this.hits / this.shots * 100) : 0;
    const extra = this.drill === "tracking" ? `on target ${this.sampled ? Math.round(this.onTarget / this.sampled * 100) : 0}%` : this.drill === "reaction" ? `try ${Math.min(5, this.rTries + 1)}/5` : this.drill === "spray" ? `in ring ${this.hits ? Math.round(this.sprayIn / this.hits * 100) : 0}%` : `score ${this.score}`;
    this.hudEl.innerHTML = `<b>${DRILLS.find(d => d.id === this.drill)!.name.toUpperCase()}</b><span>${left}${this.hits} hits · ${acc}% · ${extra}</span>`;
    this.reactEl.hidden = this.drill !== "reaction";
    if (this.drill === "reaction") { this.reactEl.textContent = this.rMsg; this.reactEl.dataset.state = this.rState === "go" ? "go" : this.rMsg === "TOO SOON!" ? "bad" : this.rState; }
  }
  result(): TrainerResult {
    const r = this.reactions, avg = r.length ? r.reduce((a, b) => a + b, 0) / r.length : 0;
    const onPct = this.sampled ? this.onTarget / this.sampled * 100 : 0;
    const score = this.drill === "reaction" ? Math.max(0, Math.round(1000 - avg)) * (r.length ? 1 : 0) : this.drill === "tracking" ? Math.round(onPct * 10 + this.hits * 5) : this.drill === "spray" ? Math.round(this.hits ? this.sprayIn / this.hits * 1000 : 0) : this.score;
    return { drill: this.drill, score, hits: this.hits, shots: this.shots, accuracy: this.shots ? this.hits / this.shots : 0, avgReactionMs: Math.round(avg), bestReactionMs: Math.round(r.length ? Math.min(...r) : 0), ...(this.drill === "tracking" ? { onTargetPct: Math.round(onPct) } : {}) };
  }
  finish(now: number) { if (!this.running) return; const r = this.result(); this.stop(); void now; this.onDone(r); }
  /** QA helper: aim straight at the current target (or dummy head / board centre) */
  aimAtTarget() {
    const me = this.ctx.me(), p = this.ctx.player(), o = eyeOf(me);
    const t = this.drill === "tracking" && this.dummy ? this.dummy.position.clone().setY(1.0) : this.drill === "spray" ? new THREE.Vector3(0, BOARD.cy, BOARD.z) : this.target?.pos;
    if (!t) return false; const d = t.clone().sub(o).normalize();
    p.yaw = Math.atan2(-d.x, -d.z); p.pitch = Math.asin(d.y); return true;
  }
  get state() { return { drill: this.drill, running: this.running, shots: this.shots, hits: this.hits, reactions: this.reactions.length, rState: this.rState }; }
}

function raySphere(o: THREE.Vector3, d: THREE.Vector3, c: THREE.Vector3, r: number): number | undefined {
  const oc = o.clone().sub(c), b = oc.dot(d), cc = oc.lengthSq() - r * r, disc = b * b - cc; if (disc < 0) return;
  const t = -b - Math.sqrt(disc); return t > 0 ? t : undefined;
}
