import * as THREE from "three";
import { GLTFLoader, type GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import { clone as cloneSkinned } from "three/examples/jsm/utils/SkeletonUtils.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { maps, solidBoxes, type ArenaMapId, type Block, type Box, type MapData, type PropId } from "./map-data";
import { plainProp } from "./plain";

const loader = new GLTFLoader();
const cache = new Map<string, Promise<GLTF>>();
export function loadModel(name: string) {
  let p = cache.get(name);
  if (!p) { p = loader.loadAsync(`/models/${name}.glb`); cache.set(name, p); p.catch(() => cache.delete(name)); } // offline: ask again next time
  return p;
}
/** A fresh copy of a model's scene (skinned meshes get their own skeleton). */
export async function instance(name: string) {
  const gltf = await loadModel(name);
  return { scene: cloneSkinned(gltf.scene) as THREE.Group, animations: gltf.animations };
}
export function preload(names: string[]) { return Promise.allSettled(names.map(loadModel)); }

const tex = new THREE.TextureLoader();
function tiled(path: string, repeat: number, color: boolean, loaded: (t: THREE.Texture) => void) {
  const t = tex.load(path, loaded, undefined, () => undefined); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat, repeat);
  t.anisotropy = 8; if (color) t.colorSpace = THREE.SRGBColorSpace;
}
/** One pixel in the average colour of a texture, until that is loaded (without any it would be drawn black). */
function average(r: number, g: number, b: number, color: boolean) {
  const t = new THREE.DataTexture(new Uint8Array([r, g, b, 255]), 1, 1); if (color) t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true; return t;
}

// ── procedural wall textures (no downloads): masonry courses, grime, chipped edges ─────────────────
const painted = new Map<string, THREE.CanvasTexture>();
function wallTexture(kind: Block["m"] | "sandfloor") {
  const hit = painted.get(kind); if (hit) return hit;
  const S = 512, c = document.createElement("canvas"); c.width = c.height = S; const g = c.getContext("2d")!;
  let seed = kind.length * 977; const r = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  // warm desert-town palette: pale limestone, ochre plaster, terracotta, blue-painted planks
  const pal: Record<string, [string, string, string]> = {
    sand: ["#d8c39a", "#c8b086", "#9c8460"], plaster: ["#d9b679", "#c9a266", "#94733f"], stone: ["#cdbb96", "#bba783", "#8f7d5e"],
    brick: ["#b86a45", "#a35a39", "#6e3a24"], wood: ["#3f74a8", "#356392", "#203e5c"], sandfloor: ["#d3bd94", "#c4ab80", "#9e8760"],
    metal: ["#6d7378", "#5b6166", "#34393d"],
  };
  const [base, mid, dark] = pal[kind];
  g.fillStyle = base; g.fillRect(0, 0, S, S);
  // low-frequency mottling (sun bleaching / dust), then fine grain
  for (let i = 0; i < 60; i++) { const x = r() * S, y = r() * S, rad = 30 + r() * 90, gr = g.createRadialGradient(x, y, 0, x, y, rad);
    gr.addColorStop(0, r() < .5 ? "rgba(255,245,220,.10)" : "rgba(90,60,30,.07)"); gr.addColorStop(1, "rgba(0,0,0,0)"); g.fillStyle = gr; g.fillRect(x - rad, y - rad, rad * 2, rad * 2); }
  for (let i = 0; i < 7000; i++) { g.fillStyle = r() < .5 ? mid : (r() < .5 ? dark : "#fff6e2"); g.globalAlpha = .04 + r() * .08; const sz = 1 + r() * 2.5; g.fillRect(r() * S, r() * S, sz, sz); }
  g.globalAlpha = 1;
  const crack = (x: number, y: number, len: number) => { g.strokeStyle = dark; g.globalAlpha = .45; g.lineWidth = 1.2; g.beginPath(); g.moveTo(x, y);
    let a = r() * Math.PI * 2; for (let k = 0; k < len; k++) { a += (r() - .5) * .9; x += Math.cos(a) * 7; y += Math.sin(a) * 7; g.lineTo(x, y); } g.stroke(); g.globalAlpha = 1; };
  if (kind === "sand" || kind === "stone" || kind === "brick" || kind === "sandfloor") {
    // large clean ashlar courses (limestone), smaller terracotta bricks, big floor flagstones
    const rows = kind === "brick" ? 14 : kind === "sandfloor" ? 4 : kind === "stone" ? 4 : 5, rh = S / rows;
    for (let y = 0; y < rows; y++) {
      const cols = kind === "brick" ? 5 : kind === "sandfloor" ? 4 : 2 + Math.floor(r() * 2), off = kind === "sandfloor" ? 0 : (y % 2) * (S / cols / 2);
      for (let x = -1; x < cols; x++) {
        const bx = x * S / cols + off, bw = S / cols, shade = r();
        g.fillStyle = shade < .33 ? mid : shade < .66 ? base : "#e6d3ad"; g.globalAlpha = kind === "brick" ? .55 : .3; g.fillRect(bx + 2, y * rh + 2, bw - 4, rh - 4);
        // bevel: light top edge, dark bottom edge (reads as relief under the sun)
        g.globalAlpha = .35; g.fillStyle = "#fff4dc"; g.fillRect(bx + 2, y * rh + 2, bw - 4, 3); g.fillStyle = dark; g.fillRect(bx + 2, y * rh + rh - 5, bw - 4, 3);
        g.globalAlpha = .7; g.strokeStyle = dark; g.lineWidth = kind === "brick" ? 3 : 2.5; g.strokeRect(bx + 1, y * rh + 1, bw - 2, rh - 2); g.globalAlpha = 1;
        if (kind !== "brick" && r() < .18) { const cx = bx + 6 + r() * (bw - 20), cy = y * rh + rh - 6; g.fillStyle = dark; g.globalAlpha = .3;
          g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + 8 + r() * 10, cy); g.lineTo(cx + 4, cy - 5 - r() * 6); g.fill(); g.globalAlpha = 1; } // chipped corner
      }
    }
    for (let i = 0; i < 3; i++) crack(r() * S, r() * S, 6 + r() * 10);
  }
  if (kind === "plaster") {
    for (let i = 0; i < 5; i++) { // chipped patches showing the brick underneath
      const x = r() * S, y = S * .45 + r() * S * .5, w = 40 + r() * 70, h = 18 + r() * 30;
      g.save(); g.beginPath(); for (let k = 0; k < 9; k++) { const a = k / 9 * Math.PI * 2, rr = .7 + r() * .45; g.lineTo(x + Math.cos(a) * w / 2 * rr, y + Math.sin(a) * h / 2 * rr); } g.closePath(); g.clip();
      g.fillStyle = "#b5714c"; g.fillRect(x - w, y - h, w * 2, h * 2); g.strokeStyle = "#7a4a30"; g.lineWidth = 2;
      for (let by = y - h; by < y + h; by += 9) { g.beginPath(); g.moveTo(x - w, by); g.lineTo(x + w, by); g.stroke(); for (let bx = x - w + ((by / 9) % 2) * 9; bx < x + w; bx += 18) { g.beginPath(); g.moveTo(bx, by); g.lineTo(bx, by + 9); g.stroke(); } }
      g.restore();
    }
    for (let i = 0; i < 4; i++) crack(r() * S, r() * S * .6, 8 + r() * 12);
    // a faded painted band near the base and a weathered paper poster (original, text-free)
    g.fillStyle = "#8a5a3a"; g.globalAlpha = .25; g.fillRect(0, S * .86, S, S * .03); g.globalAlpha = 1;
    const px = 60 + r() * 300, py = 90 + r() * 120;
    g.save(); g.translate(px, py); g.rotate((r() - .5) * .08); g.globalAlpha = .8;
    g.fillStyle = "#e9dcc0"; g.fillRect(0, 0, 70, 96); g.fillStyle = "#b0442c"; g.fillRect(6, 6, 58, 30);
    g.fillStyle = "#3a3a3a"; for (let k = 0; k < 5; k++) g.fillRect(8, 46 + k * 9, 30 + r() * 24, 4);
    g.globalAlpha = .5; g.fillStyle = base; g.beginPath(); g.moveTo(70, 70); g.lineTo(70, 96); g.lineTo(44, 96); g.fill(); g.restore(); g.globalAlpha = 1;
  }
  if (kind === "wood") { // blue-painted vertical planks, paint worn to bare wood in places
    for (let x = 0; x < S; x += 64) { g.fillStyle = dark; g.fillRect(x, 0, 4, S); g.fillStyle = "#6f9cc8"; g.globalAlpha = .25; g.fillRect(x + 4, 0, 3, S); g.globalAlpha = 1; }
    for (let i = 0; i < 26; i++) { g.fillStyle = "#8a6440"; g.globalAlpha = .55; g.fillRect(r() * S, r() * S, 6 + r() * 40, 2 + r() * 5); }
    g.globalAlpha = 1; g.fillStyle = "#2b2622"; for (const y of [S * .18, S * .78]) g.fillRect(0, y, S, 14); // iron straps
  }
  if (kind === "metal") { // corrugated steel sheet: ribs, rivet lines, rust bloom and streaks
    for (let x = 0; x < S; x += 32) { const gr = g.createLinearGradient(x, 0, x + 32, 0); gr.addColorStop(0, "rgba(255,255,255,.10)"); gr.addColorStop(.45, "rgba(0,0,0,0)"); gr.addColorStop(.55, "rgba(0,0,0,.22)"); gr.addColorStop(1, "rgba(255,255,255,.06)"); g.fillStyle = gr; g.fillRect(x, 0, 32, S); }
    g.fillStyle = dark; for (const y of [10, S / 2, S - 12]) { g.globalAlpha = .6; g.fillRect(0, y, S, 2); for (let x = 8; x < S; x += 32) { g.globalAlpha = .8; g.beginPath(); g.arc(x, y + 6, 2.2, 0, 7); g.fill(); } }
    for (let i = 0; i < 14; i++) { const x = r() * S, y = r() * S, rad = 10 + r() * 40, gr = g.createRadialGradient(x, y, 0, x, y, rad); gr.addColorStop(0, "rgba(130,70,30,.55)"); gr.addColorStop(1, "rgba(130,70,30,0)"); g.globalAlpha = 1; g.fillStyle = gr; g.fillRect(x - rad, y - rad, rad * 2, rad * 2); }
    for (let i = 0; i < 20; i++) { g.fillStyle = "#7a4a26"; g.globalAlpha = .18 + r() * .2; g.fillRect(r() * S, r() * S * .7, 2 + r() * 3, 30 + r() * 120); }
    g.globalAlpha = 1;
  }
  // grime toward the bottom (texture v = 0 is the wall base) — skip on floors
  if (kind !== "sandfloor") { const grad = g.createLinearGradient(0, S, 0, S * .6); grad.addColorStop(0, "rgba(90,60,30,.35)"); grad.addColorStop(1, "rgba(90,60,30,0)");
    g.fillStyle = grad; g.fillRect(0, 0, S, S); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
  painted.set(kind, t); return t;
}
const TEX_M = 4; // one texture repeat per 4 m of wall
/** Box with UVs in world meters, so every wall has the same texel density. */
function blockGeometry(b: Block) {
  const w = b.x1 - b.x0, d = b.z1 - b.z0, h = b.h, geo = new THREE.BoxGeometry(w, h, d), uv = geo.getAttribute("uv") as THREE.BufferAttribute;
  const dims: [number, number][] = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let f = 0; f < 6; f++) for (let v = 0; v < 4; v++) { const i = f * 4 + v; uv.setXY(i, uv.getX(i) * dims[f][0] / TEX_M, uv.getY(i) * dims[f][1] / TEX_M); }
  geo.translate((b.x0 + b.x1) / 2, (b.y ?? 0) + h / 2, (b.z0 + b.z1) / 2);
  return geo;
}

export type World = {
  data: MapData; group: THREE.Group; boxes: Box[]; colliders: THREE.Box3[]; sun: THREE.DirectionalLight;
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number }; ready: Promise<void>; dispose(): void;
};

/** Gradient sky dome with a soft sun disc. */
function sky(data: MapData) {
  const a = data.atmosphere;
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { top: { value: new THREE.Color(a.skyTop) }, horizon: { value: new THREE.Color(a.skyHorizon) },
      sunDir: { value: new THREE.Vector3(...a.sunDir).normalize() }, sunColor: { value: new THREE.Color(a.sun) } },
    vertexShader: "varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }",
    fragmentShader: `uniform vec3 top; uniform vec3 horizon; uniform vec3 sunDir; uniform vec3 sunColor; varying vec3 vDir;
      void main(){ float h = clamp(vDir.y, -0.2, 1.0); vec3 c = mix(horizon, top, pow(max(h, 0.0), 0.55));
        c = mix(c, horizon * 0.75, smoothstep(0.0, -0.2, h));
        float s = max(dot(normalize(vDir), sunDir), 0.0); c += sunColor * (pow(s, 600.0) * 3.0 + pow(s, 12.0) * 0.25);
        gl_FragColor = vec4(c, 1.0); }`,
  });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(400, 32, 16), mat); dome.renderOrder = -1; return dome;
}

/** Distant industrial skyline so the yard doesn't float in nothing. */
function skyline(data: MapData, rnd: () => number) {
  const g = new THREE.Group(), [w, d] = data.size, mat = new THREE.MeshStandardMaterial({ color: new THREE.Color(data.atmosphere.fog).multiplyScalar(.55), roughness: 1 });
  const R = Math.max(w, d) * .9 + 25;
  for (let i = 0; i < 46; i++) {
    const a = i / 46 * Math.PI * 2 + rnd() * .05, h = 6 + rnd() * 22, bw = 6 + rnd() * 14;
    const m = new THREE.Mesh(new THREE.BoxGeometry(bw, h, 6 + rnd() * 10), mat); m.position.set(Math.cos(a) * R, h / 2 - .5, Math.sin(a) * R);
    m.lookAt(0, h / 2, 0); g.add(m);
    if (rnd() < .25) { const s = new THREE.Mesh(new THREE.CylinderGeometry(.8, 1.1, h + 12, 10), mat); s.position.set(m.position.x * 1.04, (h + 12) / 2, m.position.z * 1.04); g.add(s); }
  }
  return g;
}

export function buildWorld(scene: THREE.Scene, id: ArenaMapId, quality: "low" | "medium" | "high"): World {
  const data = maps[id], a = data.atmosphere, group = new THREE.Group(); group.name = `iy-map-${id}`;
  let seed = 1234567; const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  const [w, d] = data.size;
  scene.background = new THREE.Color(a.skyHorizon);
  scene.fog = new THREE.Fog(a.fog, a.fogNear, a.fogFar);
  group.add(sky(data), skyline(data, rnd));

  // ground: concrete slab (or packed sand) inside, darker dirt beyond the walls
  const concrete: THREE.MeshStandardMaterial = data.ground === "sand"
    ? new THREE.MeshStandardMaterial({ map: (() => { const t = wallTexture("sandfloor").clone(); t.repeat.set(w / 6, d / 6); t.needsUpdate = true; return t; })(), roughness: 1 })
    : new THREE.MeshStandardMaterial({
      map: average(124, 114, 95, true), roughnessMap: average(132, 132, 132, false),
      color: new THREE.Color(data.ground === "asphalt" ? "#77736e" : "#bdb4a6"), roughness: .95, metalness: 0,
    });
  if (data.ground !== "sand") {
    tiled("/textures/concrete-floor-albedo.webp", w / 6, true, t => { concrete.map = t; });
    tiled("/textures/concrete-floor-roughness.webp", w / 6, false, t => { concrete.roughnessMap = t; });
  }
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(w, d), concrete); floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; group.add(floor);
  const outer = new THREE.Mesh(new THREE.PlaneGeometry(900, 900), new THREE.MeshStandardMaterial({ color: a.ground, roughness: 1 }));
  outer.rotation.x = -Math.PI / 2; outer.position.y = -.02; group.add(outer);
  // painted lane lines + spawn zones
  const paint = new THREE.MeshStandardMaterial({ color: "#d8b13a", roughness: .8, transparent: true, opacity: .75 });
  if (data.ground !== "sand") for (const z of [-d / 4, d / 4]) { const l = new THREE.Mesh(new THREE.PlaneGeometry(w * .8, .16), paint); l.rotation.x = -Math.PI / 2; l.position.set(0, .01, z); group.add(l); }
  for (const s of [data.playerSpawns[0], data.botSpawns[0]]) {
    const ringM = new THREE.Mesh(new THREE.RingGeometry(3.6, 3.85, 48), paint); ringM.rotation.x = -Math.PI / 2; ringM.position.set(s[0], .012, s[2]); group.add(ringM);
  }

  // lighting
  const hemi = new THREE.HemisphereLight(a.ambient, a.ground, a.night ? .7 : 1.1); group.add(hemi);
  const sun = new THREE.DirectionalLight(a.sun, a.sunIntensity), dir = new THREE.Vector3(...a.sunDir).normalize();
  sun.position.copy(dir.clone().multiplyScalar(60)); sun.target.position.set(0, 0, 0); group.add(sun, sun.target);
  sun.castShadow = quality !== "low";
  const size = quality === "high" ? 4096 : 2048; sun.shadow.mapSize.set(size, size);
  const half = Math.max(w, d) * .62; Object.assign(sun.shadow.camera, { left: -half, right: half, top: half, bottom: -half, near: 1, far: 160 });
  sun.shadow.bias = -.0004; sun.shadow.normalBias = .04;

  // buildings: one merged mesh per wall material, plus a darker cap ledge on top of each block
  if (data.blocks?.length) {
    const byMat = new Map<Block["m"], THREE.BufferGeometry[]>();
    const caps: THREE.BufferGeometry[] = [];
    for (const b of data.blocks) {
      const key = (b.walk && b.m !== "metal" && b.m !== "wood" ? "floor" : b.m) as Block["m"];
      byMat.set(key, [...(byMat.get(key) ?? []), blockGeometry(b)]);
      if (b.walk) continue; // no cap ledge on floors/stairs (it would z-fight with the next tread)
      caps.push(blockGeometry({ ...b, x0: b.x0 - .12, x1: b.x1 + .12, z0: b.z0 - .12, z1: b.z1 + .12, y: (b.y ?? 0) + b.h - .3, h: .3, m: "stone" }));
    }
    for (const [m, geos] of byMat) {
      const mesh = new THREE.Mesh(mergeGeometries(geos), new THREE.MeshStandardMaterial({ map: wallTexture((m as string) === "floor" ? "sandfloor" : m), roughness: .92 }));
      mesh.castShadow = mesh.receiveShadow = quality !== "low"; group.add(mesh);
    }
    const cap = new THREE.Mesh(mergeGeometries(caps), new THREE.MeshStandardMaterial({ map: wallTexture("stone"), color: "#efe4cc", roughness: .9 }));
    cap.castShadow = quality !== "low"; group.add(cap);
  }
  // bombsite markers painted on the ground
  for (const site of data.sites) {
    const [x0, x1, z0, z1] = site.rect, c = document.createElement("canvas"); c.width = c.height = 256; const g2 = c.getContext("2d")!;
    g2.strokeStyle = "rgba(200,40,30,.85)"; g2.lineWidth = 18; g2.font = "bold 170px sans-serif"; g2.textAlign = "center"; g2.textBaseline = "middle";
    g2.strokeText(site.name, 128, 136);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    const decal = new THREE.Mesh(new THREE.PlaneGeometry(4, 4), new THREE.MeshStandardMaterial({ map: t, transparent: true, roughness: 1, depthWrite: false }));
    decal.rotation.x = -Math.PI / 2; decal.position.set((x0 + x1) / 2, .02, (z0 + z1) / 2); group.add(decal);
  }

  // props
  const boxes = solidBoxes(data), colliders = boxes.map(b => new THREE.Box3(new THREE.Vector3(b.minX, b.minY, b.minZ), new THREE.Vector3(b.maxX, b.maxY, b.maxZ)));
  const byModel = new Map<PropId, typeof data.props>();
  data.props.forEach(o => byModel.set(o.p, [...(byModel.get(o.p) ?? []), o]));
  let lamps = 0;
  const ready = Promise.all([...byModel.entries()].map(async ([name, list]) => {
    const model = await loadModel(name).then(gltf => gltf.scene, () => plainProp(name));
    // one InstancedMesh per sub-mesh: every container in the map is a single draw call per material
    const meshes: THREE.Mesh[] = []; model.updateMatrixWorld(true);
    model.traverse(o => { if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh); });
    for (const m of meshes) {
      const inst = new THREE.InstancedMesh(m.geometry, m.material, list.length);
      inst.castShadow = quality !== "low"; inst.receiveShadow = true;
      list.forEach((o, i) => {
        const place = new THREE.Matrix4().compose(new THREE.Vector3(o.x, o.y ?? 0, o.z),
          new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -(o.r ?? 0) * Math.PI / 2), new THREE.Vector3(1, 1, 1));
        inst.setMatrixAt(i, place.multiply(m.matrixWorld));
      });
      inst.instanceMatrix.needsUpdate = true; inst.computeBoundingSphere(); group.add(inst);
    }
    if (name === "lightpole") for (const o of list) {
      if (lamps++ >= (quality === "high" ? 6 : 3)) break;
      const off = new THREE.Vector3(0, 6.7, 1.4).applyAxisAngle(new THREE.Vector3(0, 1, 0), -(o.r ?? 0) * Math.PI / 2);
      const l = new THREE.PointLight(a.lampColor, a.night ? 60 : 18, 22, 2); l.position.set(o.x + off.x, off.y, o.z + off.z); group.add(l);
    }
  })).then(() => undefined);

  scene.add(group);
  return {
    data, group, boxes, colliders, sun, ready,
    bounds: { minX: -w / 2 + .6, maxX: w / 2 - .6, minZ: -d / 2 + .6, maxZ: d / 2 - .6 },
    dispose() {
      scene.remove(group);
      group.traverse(o => { const m = o as THREE.Mesh; if (m.isMesh && !(m as THREE.InstancedMesh).isInstancedMesh) { m.geometry.dispose(); } if ((o as THREE.InstancedMesh).isInstancedMesh) (o as THREE.InstancedMesh).dispose(); });
    },
  };
}
