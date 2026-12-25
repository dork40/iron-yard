// First-person viewmodel, third-person characters, and combat effects.
import * as THREE from "three";
import { plainGun, plainSoldier } from "./plain";
import { MOVE } from "./player";
import { instance } from "./world";
import type { Actor } from "./combat";
import { weapons, type WeaponId } from "./weapons";
import { applySkin } from "./skins";

// ── viewmodel ─────────────────────────────────────────────────────────────────────────────────
// The gun renders in its own scene/camera after the world (depth cleared) so it never clips into walls.
type VM = { root: THREE.Group; model: THREE.Object3D; slide?: THREE.Object3D; slideRest?: THREE.Vector3; mag?: THREE.Object3D; magRest?: THREE.Vector3;
  muzzle?: THREE.Object3D; sight?: THREE.Object3D; id: WeaponId; standIn?: boolean };

const HIP = new THREE.Vector3(.15, -.17, -.46);   // where the grip sits relative to the eye
export class ViewModel {
  readonly scene = new THREE.Scene(); readonly camera: THREE.PerspectiveCamera;
  private current?: VM; private loading?: WeaponId; private cache = new Map<WeaponId, VM>();
  private flash: THREE.Mesh; private flashLight = new THREE.PointLight("#ffc27a", 0, 3, 2);
  private sway = new THREE.Vector2(); private kick = 0; private kickRot = 0; private bob = 0; private drawFrom = 0; ads = 0; hidden = false;
  constructor(aspect: number) {
    this.camera = new THREE.PerspectiveCamera(58, aspect, .01, 10);
    this.scene.add(new THREE.HemisphereLight("#f2f4f8", "#5a5248", 2.6));
    const key = new THREE.DirectionalLight("#fff1dc", 3.2); key.position.set(.6, 1, .9); this.scene.add(key, this.flashLight);
    const fm = new THREE.MeshBasicMaterial({ map: flashTexture(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, color: "#ffd59a" });
    this.flash = new THREE.Mesh(new THREE.PlaneGeometry(.22, .22), fm); this.flash.visible = false;
  }
  setLighting(color: THREE.ColorRepresentation, intensity: number) {
    (this.scene.children[0] as THREE.HemisphereLight).color.set(color); (this.scene.children[0] as THREE.HemisphereLight).intensity = intensity;
  }
  async equip(id: WeaponId, now: number) {
    this.drawFrom = now;
    if (this.current?.id === id && !this.current.standIn) return;
    this.loading = id;
    let vm = this.cache.get(id);
    if (!vm) {
      const name = weapons[id].model;
      let standIn = false;
      const { scene } = await instance(name).catch(() => { standIn = true; return instance("pistol"); }).catch(() => ({ scene: plainGun() }));
      scene.traverse(o => { const m = o as THREE.Mesh; if (m.isMesh) { m.frustumCulled = false; m.castShadow = false; } });
      const root = new THREE.Group(); root.add(scene);
      const f = (n: string) => scene.getObjectByName(n) ?? undefined;
      vm = { root, model: scene, id, slide: f("slide"), mag: f("mag"), muzzle: f("muzzle"), sight: f("sight"), standIn };
      vm.slideRest = vm.slide?.position.clone(); vm.magRest = vm.mag?.position.clone();
      if (!standIn) this.cache.set(id, vm); // the real one next time, if it can be loaded
    }
    if (this.loading !== id) return;
    if (this.current) this.scene.remove(this.current.root);
    this.current = vm; this.scene.add(vm.root); vm.muzzle?.add(this.flash);
    applySkin(vm.model, id); // equipped weapon finish (skins.ts)
  }
  /** re-apply the equipped finish (after the inventory changed) */
  refreshSkin() { if (this.current) applySkin(this.current.model, this.current.id); }
  fire(now: number, strength: number) { this.kick = Math.min(1, this.kick + .55 * strength + .2); this.kickRot = Math.min(1, this.kickRot + .5 * strength + .2);
    this.flash.visible = true; this.flash.rotation.z = Math.random() * 6.28; this.flash.scale.setScalar(.8 + Math.random() * .6); this.flashLight.intensity = 3;
    if (this.current?.muzzle) this.current.muzzle.getWorldPosition(this.flashLight.position); setTimeout(() => { this.flash.visible = false; this.flashLight.intensity = 0; }, 45); void now; }
  look(dx: number, dy: number) { this.sway.x = THREE.MathUtils.clamp(this.sway.x + dx * .0009, -.05, .05); this.sway.y = THREE.MathUtils.clamp(this.sway.y + dy * .0009, -.05, .05); }
  update(dt: number, now: number, speed01: number, grounded: boolean, reload: number, adsTarget: number, inspect = false) {
    const vm = this.current; if (!vm) return;
    vm.root.visible = !this.hidden;
    this.ads += (adsTarget - this.ads) * Math.min(1, dt * 14);
    this.kick *= Math.exp(-dt * 16); this.kickRot *= Math.exp(-dt * 11); this.sway.multiplyScalar(Math.exp(-dt * 9));
    if (grounded) this.bob += dt * (4 + speed01 * 7) * Math.min(1, speed01 * 1.6);
    const bobA = (1 - this.ads * .85) * Math.min(1, speed01) * (grounded ? 1 : .3);
    // aim-down-sights: move so the "sight" empty sits on the view axis
    const sight = vm.sight ? vm.sight.position.clone().multiply(vm.model.scale) : new THREE.Vector3(0, .05, 0);
    const adsPos = new THREE.Vector3(-sight.x, -sight.y - .004, -.3);
    const pos = HIP.clone().lerp(adsPos, this.ads);
    pos.x += Math.sin(this.bob) * .012 * bobA - this.sway.x * (1 - this.ads * .8);
    pos.y += Math.abs(Math.cos(this.bob)) * -.01 * bobA + this.sway.y * (1 - this.ads * .8) - (grounded ? 0 : .015);
    pos.z += this.kick * .045;
    // draw (raise from below) and reload (dip + roll)
    const draw = Math.min(1, (now - this.drawFrom) / 320), dr = 1 - draw * (2 - draw);
    const rl = Math.sin(Math.min(1, reload) * Math.PI);
    pos.y -= dr * .22 + rl * .07; pos.x += rl * .02;
    vm.root.position.copy(pos);
    vm.root.rotation.set(this.kickRot * .09 + dr * -.6 + rl * .25 + this.sway.y * .5, this.sway.x * 1.2, rl * .45 + (inspect ? .9 : 0));
    // gun model axis: Blender -Y forward == three -Z already; scale guns a touch so they read on screen
    vm.model.scale.setScalar(1);
    if (vm.slide && vm.slideRest) vm.slide.position.copy(vm.slideRest).add(new THREE.Vector3(0, 0, this.kick * .03));
    if (vm.mag && vm.magRest) { vm.mag.position.copy(vm.magRest); vm.mag.position.y -= rl * .18; vm.mag.visible = rl < .8; }
  }
  render(renderer: THREE.WebGLRenderer) { renderer.clearDepth(); renderer.render(this.scene, this.camera); }
}

function flashTexture() {
  const c = document.createElement("canvas"); c.width = c.height = 128; const g = c.getContext("2d")!;
  const r = g.createRadialGradient(64, 64, 0, 64, 64, 64); r.addColorStop(0, "rgba(255,250,220,1)"); r.addColorStop(.25, "rgba(255,190,90,.9)"); r.addColorStop(1, "rgba(255,120,30,0)");
  g.fillStyle = r; g.beginPath();
  for (let i = 0; i < 10; i++) { const a = i / 10 * Math.PI * 2, rr = i % 2 ? 22 : 64; g.lineTo(64 + Math.cos(a) * rr, 64 + Math.sin(a) * rr); }
  g.fill(); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

// ── third-person characters ──────────────────────────────────────────────────────────────────
type Puppet = { tag?: THREE.Sprite; root: THREE.Group; mixer?: THREE.AnimationMixer; actions: Record<string, THREE.AnimationAction>; current?: string; gun?: THREE.Object3D; gunId?: WeaponId; dead: boolean; fallback: boolean; plain?: THREE.Group; ready?: boolean };
// CS2-style team read: attackers in sand/khaki with an orange band, defenders in strong navy blue
const TEAM_COLORS = { attack: ["#b8863f", "#5b4a30"], defend: ["#2f62c4", "#1c2b48"] } as const;
const TAG_COLOR = { attack: "#f0a030", defend: "#5aa2ff" } as const;
function tagSprite(name: string, team: "attack" | "defend") {
  const c = document.createElement("canvas"); c.width = 256; c.height = 72; const g = c.getContext("2d")!;
  g.font = "600 26px Inter, system-ui, sans-serif"; g.textAlign = "center"; g.lineWidth = 5; g.strokeStyle = "rgba(0,0,0,.75)";
  g.strokeText(name, 128, 28); g.fillStyle = TAG_COLOR[team]; g.fillText(name, 128, 28);
  g.beginPath(); g.moveTo(116, 42); g.lineTo(140, 42); g.lineTo(128, 62); g.closePath(); g.fill(); g.stroke(); g.fill();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthTest: false, depthWrite: false, transparent: true }));
  s.scale.set(.9, .25, 1); s.position.y = 2.15; s.renderOrder = 999; return s;
}

export class Characters {
  private puppets = new Map<number, Puppet>();
  /** killcam/replay hides the live puppets and draws ghosts instead */
  hidden = false;
  constructor(private readonly scene: THREE.Scene) {}
  private async make(a: Actor) {
    const root = new THREE.Group(); this.scene.add(root);
    const p: Puppet = { root, actions: {}, dead: false, fallback: false };
    p.tag = tagSprite(a.name, a.team); p.tag.visible = false; root.add(p.tag);
    this.puppets.set(a.id, p);
    try {
      const { scene, animations } = await instance("soldier");
      scene.traverse(o => {
        const m = o as THREE.Mesh; if (!m.isMesh) return; m.castShadow = true; m.frustumCulled = false;
        const mat = (m.material as THREE.MeshStandardMaterial);
        if (mat?.name === "team_primary" || mat?.name === "team_secondary") { m.material = mat.clone(); const mm = m.material as THREE.MeshStandardMaterial; mm.color.set(TEAM_COLORS[a.team][mat.name === "team_primary" ? 0 : 1]); if (mat.name === "team_primary") { mm.emissive.set(TEAM_COLORS[a.team][0]); mm.emissiveIntensity = .12; } }
      });
      root.add(scene); p.mixer = new THREE.AnimationMixer(scene);
      for (const clip of animations) p.actions[clip.name] = p.mixer.clipAction(clip);
      if (p.actions.death) { p.actions.death.setLoop(THREE.LoopOnce, 1); p.actions.death.clampWhenFinished = true; }
    } catch {
      const { scene, animations } = await instance("../characters/Models/GLB%20format/character-" + (a.team === "attack" ? "a" : "k")).catch(() => ({ scene: undefined, animations: [] }));
      if (!scene) { p.plain = plainSoldier(TEAM_COLORS[a.team][0], TEAM_COLORS[a.team][1]); root.add(p.plain); p.ready = true; return p; }
      scene.scale.setScalar(.55); root.add(scene); p.fallback = true; p.mixer = new THREE.AnimationMixer(scene);
      const map: Record<string, string> = { idle: "holding-both", walk: "walk", run: "sprint", death: "die", shoot: "holding-both-shoot" };
      for (const [ours, theirs] of Object.entries(map)) { const c = animations.find(x => x.name === theirs); if (c) p.actions[ours] = p.mixer.clipAction(c); }
      if (p.actions.death) { p.actions.death.setLoop(THREE.LoopOnce, 1); p.actions.death.clampWhenFinished = true; }
    }
    p.ready = true; return p;
  }
  private play(p: Puppet, name: string, fade = .18) {
    if (p.current === name) return; const next = p.actions[name] ?? p.actions.idle; if (!next) return;
    const prev = p.current ? p.actions[p.current] : undefined;
    next.reset().setEffectiveWeight(1).fadeIn(fade).play(); prev?.fadeOut(fade); p.current = name;
  }
  async attachGun(p: Puppet, id: WeaponId, skinned = false) {
    if (p.gunId === id) return; p.gunId = id;
    p.gun?.removeFromParent();
    const { scene } = await instance(weapons[id].model).catch(() => ({ scene: plainGun() }));
    if (p.gunId !== id) return; // switched again while it was loading
    scene.getObjectByName("arms")?.removeFromParent();
    const socket = p.root.getObjectByName("weapon_socket") ?? p.root.getObjectByName("hand.R") ?? p.root.getObjectByName("arm-right");
    scene.traverse(o => { if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).castShadow = true; });
    if (socket) { socket.add(scene); scene.rotation.set(0, Math.PI, 0); } // socket +Z is muzzle-forward; our guns point -Z
    else { p.root.add(scene); scene.position.set(.18, 1.25, -.25); }
    if (p.fallback) { scene.scale.setScalar(1 / .55); }
    if (skinned) applySkin(scene, id);
    p.gun = scene;
  }
  sync(actors: Actor[], dt: number, now: number, local?: Actor, myTeam?: Actor["team"]) {
    for (const a of actors) {
      if (a === local) continue;
      let p = this.puppets.get(a.id);
      if (!p) { void this.make(a); continue; }
      p.root.position.copy(a.body.pos); p.root.rotation.y = a.yaw + Math.PI;
      p.root.visible = !this.hidden;
      if (p.tag) p.tag.visible = a.alive && !!myTeam && a.team === myTeam; // teammates only, seen through walls like CS2
      if (!a.alive) { if (!p.dead) { p.dead = true; this.play(p, "death", .05); } }
      else {
        p.dead = false;
        const sp = a.body.speed2d();
        this.play(p, a.body.crouch > .5 ? (p.actions.crouch_idle ? "crouch_idle" : "idle") : sp > 3.8 ? "run" : sp > .6 ? "walk" : "idle");
        const gun = a.slot === "primary" && a.primary ? a.primary : a.slot === "melee" ? "knife" : a.secondary;
        if (p.ready) void this.attachGun(p, gun, !a.isBot); // before that there is no hand to put it in
      }
      if (p.plain) { p.plain.rotation.x = a.alive ? 0 : -Math.PI / 2; p.plain.position.y = a.alive ? 0 : .15; p.plain.scale.y = a.alive ? a.body.height / MOVE.height : 1; } // no animations: down or crouched
      p.mixer?.update(dt);
    }
    void now;
  }
  /** Used after a round: dead bodies vanish, everyone gets a fresh animation state. */
  reset() { for (const p of this.puppets.values()) { p.dead = false; for (const act of Object.values(p.actions)) act.stop(); p.current = undefined; } }
  remove(id: number) { const p = this.puppets.get(id); if (p) { this.scene.remove(p.root); this.puppets.delete(id); } }
}

// ── effects: tracers, impacts, blood, decals ──────────────────────────────────────────────────
export class Effects {
  private items: { obj: THREE.Object3D; until: number; born: number; kind: "tracer" | "puff" | "decal" | "spark" }[] = [];
  private puffMat = new THREE.SpriteMaterial({ map: puffTexture(), transparent: true, depthWrite: false, color: "#c9b79a" });
  private bloodMat = new THREE.SpriteMaterial({ map: puffTexture(), transparent: true, depthWrite: false, color: "#8a1410" });
  private decalMat = new THREE.MeshBasicMaterial({ color: "#1c1712", transparent: true, opacity: .75, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 });
  private decalGeo = new THREE.CircleGeometry(.035, 8);
  private tracerMat = new THREE.LineBasicMaterial({ color: "#ffe2a6", transparent: true, opacity: .55 });
  constructor(private readonly scene: THREE.Scene) {}
  tracer(from: THREE.Vector3, to: THREE.Vector3, now: number) {
    const dir = to.clone().sub(from), len = dir.length(), start = from.clone().addScaledVector(dir, Math.min(.6, len * .15) / len);
    const g = new THREE.BufferGeometry().setFromPoints([start, to]), line = new THREE.Line(g, this.tracerMat.clone());
    this.scene.add(line); this.items.push({ obj: line, born: now, until: now + 70, kind: "tracer" });
  }
  impact(at: THREE.Vector3, normal: THREE.Vector3 | undefined, now: number, blood = false) {
    const s = new THREE.Sprite(blood ? this.bloodMat.clone() : this.puffMat.clone()); s.position.copy(at); s.scale.setScalar(blood ? .35 : .25);
    this.scene.add(s); this.items.push({ obj: s, born: now, until: now + (blood ? 380 : 600), kind: "puff" });
    if (!blood && normal && normal.lengthSq() > 0) {
      const d = new THREE.Mesh(this.decalGeo, this.decalMat); d.position.copy(at).addScaledVector(normal, .005); d.lookAt(at.clone().add(normal));
      this.scene.add(d); this.items.push({ obj: d, born: now, until: now + 20000, kind: "decal" });
      if (this.items.filter(i => i.kind === "decal").length > 120) { const old = this.items.find(i => i.kind === "decal"); if (old) old.until = 0; }
    }
  }
  update(now: number) {
    this.items = this.items.filter(it => {
      const k = (now - it.born) / Math.max(1, it.until - it.born);
      if (now >= it.until) { this.scene.remove(it.obj); (it.obj as THREE.Line).geometry?.dispose?.(); return false; }
      if (it.kind === "puff") { const s = it.obj as THREE.Sprite; s.scale.multiplyScalar(1.025); s.material.opacity = 1 - k; s.position.y += .002; }
      if (it.kind === "tracer") ((it.obj as THREE.Line).material as THREE.LineBasicMaterial).opacity = .55 * (1 - k);
      return true;
    });
  }
  clear() { for (const it of this.items) this.scene.remove(it.obj); this.items = []; }
}
function puffTexture() {
  const c = document.createElement("canvas"); c.width = c.height = 64; const g = c.getContext("2d")!;
  const r = g.createRadialGradient(32, 32, 0, 32, 32, 32); r.addColorStop(0, "rgba(255,255,255,.9)"); r.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = r; g.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c);
}
