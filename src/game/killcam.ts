// Killcam + round replay. A 20 Hz ring buffer of every actor's pose and every shot (last ~9 s).
//  - killcam: when you die, replay the last 4 s through the killer's eyes with ghost actors, then hand back.
//  - round replay: orbit camera around the round's final kill, replaying the last 8 s.
import * as THREE from "three";
import { aimDir, type Actor } from "./combat";

type Pose = { id: number; x: number; y: number; z: number; eye: number; yaw: number; pitch: number; alive: boolean; team: string; crouch: number };
type Snap = { t: number; poses: Pose[] };
type Shot = { t: number; from: THREE.Vector3; to: THREE.Vector3; by: number };
export type ReplayKind = "killcam" | "replay";

const HZ = 20, KEEP_MS = 9000;
const GHOST_COLORS: Record<string, string> = { attack: "#e0a646", defend: "#6fb4e8" };

export class KillCam {
  private snaps: Snap[] = []; private shots: Shot[] = []; private lastRec = -1e9;
  private group = new THREE.Group(); private ghosts = new Map<number, THREE.Group>(); private tracers: THREE.Line[] = [];
  active?: { kind: ReplayKind; from: number; to: number; started: number; povId?: number; focus?: THREE.Vector3; victimId?: number; label: string; onEnd?: () => void };
  lastKill?: { pos: THREE.Vector3; at: number; killerId: number; victimId: number };
  constructor(private readonly scene: THREE.Scene) { this.group.visible = false; scene.add(this.group); }

  reset() { this.snaps = []; this.shots = []; this.lastKill = undefined; this.stop(); }
  /** call every frame; samples at 20 Hz */
  record(now: number, actors: Actor[]) {
    if (this.active || now - this.lastRec < 1000 / HZ) return; this.lastRec = now;
    this.snaps.push({ t: now, poses: actors.map(a => ({ id: a.id, x: a.body.pos.x, y: a.body.pos.y, z: a.body.pos.z, eye: a.body.eye, yaw: a.yaw, pitch: a.pitch, alive: a.alive, team: a.team, crouch: a.body.crouch })) });
    while (this.snaps.length && now - this.snaps[0].t > KEEP_MS) this.snaps.shift();
    while (this.shots.length && now - this.shots[0].t > KEEP_MS) this.shots.shift();
  }
  shot(now: number, by: Actor, from: THREE.Vector3, to: THREE.Vector3) { if (!this.active) this.shots.push({ t: now, from: from.clone(), to: to.clone(), by: by.id }); }
  kill(now: number, killer: Actor, victim: Actor) { if (!this.active) this.lastKill = { pos: victim.body.pos.clone(), at: now, killerId: killer.id, victimId: victim.id }; }
  get buffered() { return this.snaps.length ? this.snaps[this.snaps.length - 1].t - this.snaps[0].t : 0; }

  /** Start a killcam from the killer's eyes covering the `ms` before now. */
  startKillcam(now: number, killer: Actor, victim: Actor, ms = 4000, onEnd?: () => void) {
    if (!this.snaps.length) return false;
    this.active = { kind: "killcam", from: now - ms, to: now, started: now, povId: killer.id, victimId: victim.id, label: killer.name, onEnd };
    this.show(true); return true;
  }
  startReplay(now: number, ms = 8000, onEnd?: () => void) {
    if (!this.snaps.length) return false;
    const k = this.lastKill, end = k ? Math.min(this.snaps[this.snaps.length - 1].t, k.at + 1200) : now;
    this.active = { kind: "replay", from: end - ms, to: end, started: now, focus: k?.pos.clone() ?? new THREE.Vector3(), victimId: k?.victimId, label: "ROUND REPLAY", onEnd };
    this.show(true); return true;
  }
  stop() { const a = this.active; this.active = undefined; this.show(false); a?.onEnd?.(); }
  private show(v: boolean) { this.group.visible = v; if (!v) { for (const t of this.tracers) this.group.remove(t); this.tracers = []; } }

  private poseAt(t: number, id: number): Pose | undefined {
    const s = this.snaps; if (!s.length) return;
    let i = s.findIndex(x => x.t >= t); if (i < 0) i = s.length - 1; const b = s[i], a = s[Math.max(0, i - 1)];
    const pa = a.poses.find(p => p.id === id), pb = b.poses.find(p => p.id === id); if (!pa || !pb) return pa ?? pb;
    const k = b.t === a.t ? 1 : THREE.MathUtils.clamp((t - a.t) / (b.t - a.t), 0, 1);
    const ang = (x: number, y: number) => x + Math.atan2(Math.sin(y - x), Math.cos(y - x)) * k;
    return { ...pb, x: pa.x + (pb.x - pa.x) * k, y: pa.y + (pb.y - pa.y) * k, z: pa.z + (pb.z - pa.z) * k, eye: pa.eye + (pb.eye - pa.eye) * k, yaw: ang(pa.yaw, pb.yaw), pitch: pa.pitch + (pb.pitch - pa.pitch) * k, alive: k < .5 ? pa.alive : pb.alive };
  }
  private ghost(id: number, team: string) {
    let g = this.ghosts.get(id);
    if (!g) {
      g = new THREE.Group();
      const mat = new THREE.MeshStandardMaterial({ color: GHOST_COLORS[team] ?? "#ccc", transparent: true, opacity: .8, roughness: .6, emissive: GHOST_COLORS[team] ?? "#ccc", emissiveIntensity: .25 });
      const body = new THREE.Mesh(new THREE.CapsuleGeometry(.24, 1.05, 4, 10), mat); body.position.y = .78; body.name = "body";
      const head = new THREE.Mesh(new THREE.SphereGeometry(.15, 12, 10), mat); head.position.y = 1.62; head.name = "head";
      const gun = new THREE.Mesh(new THREE.BoxGeometry(.06, .08, .6), new THREE.MeshStandardMaterial({ color: "#222" })); gun.position.set(.18, 1.35, -.3); gun.name = "gun";
      g.add(body, head, gun); this.group.add(g); this.ghosts.set(id, g);
    }
    return g;
  }
  /** Drive the camera for the active replay. Returns false when nothing is playing. */
  apply(camera: THREE.PerspectiveCamera, now: number) {
    const a = this.active; if (!a) return false;
    const t = a.from + (now - a.started);
    if (t > a.to + (a.kind === "killcam" ? 600 : 300)) { this.stop(); return false; }
    const tt = Math.min(t, a.to), last = this.snaps[this.snaps.length - 1];
    const seen = new Set<number>();
    for (const p0 of last?.poses ?? []) {
      const p = this.poseAt(tt, p0.id); if (!p) continue; seen.add(p.id);
      const g = this.ghost(p.id, p.team); g.visible = !(a.kind === "killcam" && p.id === a.povId);
      g.position.set(p.x, p.y + (p.alive ? 0 : .25), p.z); g.rotation.set(0, p.yaw, p.alive ? 0 : Math.PI / 2); g.scale.y = 1 - p.crouch * .25; // the dead lie where they fell
      if (a.kind === "killcam") { const pov = this.poseAt(tt, a.povId!); if (pov && Math.hypot(pov.x - p.x, pov.z - p.z) < .9) g.visible = false; } // don't fill the lens
      const mat = (g.getObjectByName("body") as THREE.Mesh).material as THREE.MeshStandardMaterial;
      mat.emissiveIntensity = p.id === a.victimId ? .9 : .25;
    }
    for (const [id, g] of this.ghosts) if (!seen.has(id)) g.visible = false;
    // tracers that happened in the last 90 ms of replay time
    for (const tr of this.tracers) this.group.remove(tr); this.tracers = [];
    for (const s of this.shots) if (s.t <= tt && tt - s.t < 90) {
      const l = new THREE.Line(new THREE.BufferGeometry().setFromPoints([s.from, s.to]), new THREE.LineBasicMaterial({ color: s.by === a.povId ? "#ff6a4a" : "#ffe2a6" }));
      this.group.add(l); this.tracers.push(l);
    }
    if (a.kind === "killcam") {
      const p = this.poseAt(tt, a.povId!); if (!p) return false;
      camera.position.set(p.x, p.y + p.eye, p.z); camera.rotation.set(p.pitch, p.yaw, 0);
    } else {
      const f = a.focus!, ang = (now - a.started) / 1000 * .45, r = 7;
      camera.position.set(f.x + Math.cos(ang) * r, f.y + 3.2, f.z + Math.sin(ang) * r); camera.lookAt(f.x, f.y + 1, f.z);
    }
    return true;
  }
  /** progress 0..1 for the UI */
  progress(now: number) { const a = this.active; return a ? THREE.MathUtils.clamp((now - a.started) / (a.to - a.from), 0, 1) : 0; }
  dispose() { this.scene.remove(this.group); }
}
export { aimDir };
