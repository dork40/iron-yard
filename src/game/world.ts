import * as THREE from "three";
import { GLTFLoader, type GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import { clone as cloneSkinned } from "three/examples/jsm/utils/SkeletonUtils.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { maps, solidBoxes, type ArenaMapId, type Block, type Box, type MapData, type PropId } from "./map-data";

const loader = new GLTFLoader();
const cache = new Map<string, Promise<GLTF>>();
export function loadModel(name: string) {
  let p = cache.get(name);
  if (!p) { p = loader.loadAsync(`/models/${name}.glb`); cache.set(name, p); }
  return p;
}
/** A fresh copy of a model's scene (skinned meshes get their own skeleton). */
export async function instance(name: string) {
  const gltf = await loadModel(name);
  return { scene: cloneSkinned(gltf.scene) as THREE.Group, animations: gltf.animations };
}
export function preload(names: string[]) { return Promise.allSettled(names.map(loadModel)); }

const tex = new THREE.TextureLoader();
function tiled(path: string, repeat: number, color = false) {
  const t = tex.load(path); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat, repeat);
  t.anisotropy = 8; if (color) t.colorSpace = THREE.SRGBColorSpace; return t;
}

// ── procedural wall textures (no downloads): masonry courses, grime, chipped edges ─────────────────
const painted = new Map<string, THREE.CanvasTexture>();
function wallTexture(kind: Block["m"] | "sandfloor") {
  const hit = painted.get(kind); if (hit) return hit;
  const S = 512, c = document.createElement("canvas"); c.width = c.height = S; const g = c.getContext("2d")!;
  let seed = kind.length * 977; const r = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  const pal: Record<string, [string, string, string]> = {
    sand: ["#c9a874", "#b08e5c", "#8a6c43"], plaster: ["#d9c7a6", "#c4ae88", "#9a8463"], stone: ["#a99a84", "#8c7f6c", "#665c4f"],
    brick: ["#9c5a3c", "#7e4630", "#4f2c20"], wood: ["#7a5534", "#5f4128", "#3b2818"], sandfloor: ["#c7a776", "#b39364", "#9a7c52"],
  };
  const [base, mid, dark] = pal[kind];
  g.fillStyle = base; g.fillRect(0, 0, S, S);
  for (let i = 0; i < 9000; i++) { g.fillStyle = r() < .5 ? mid : base; g.globalAlpha = .08 + r() * .12; const s = 1 + r() * 3; g.fillRect(r() * S, r() * S, s, s); }
  g.globalAlpha = 1;
  if (kind === "sand" || kind === "stone" || kind === "brick") {
    const rows = kind === "brick" ? 16 : 6, rh = S / rows;
    for (let y = 0; y < rows; y++) {
      const cols = kind === "brick" ? 6 : 3 + Math.floor(r() * 2), off = (y % 2) * (S / cols / 2);
      for (let x = -1; x < cols; x++) {
        const bx = x * S / cols + off, bw = S / cols;
        g.fillStyle = r() < .5 ? base : mid; g.globalAlpha = .35; g.fillRect(bx + 2, y * rh + 2, bw - 4, rh - 4); g.globalAlpha = 1;
        g.strokeStyle = dark; g.lineWidth = kind === "brick" ? 3 : 4; g.globalAlpha = .55; g.strokeRect(bx + 1, y * rh + 1, bw - 2, rh - 2); g.globalAlpha = 1;
      }
    }
  }
  if (kind === "plaster") for (let i = 0; i < 4; i++) { // a few chipped patches showing the brick underneath
    const x = r() * S, y = S * .55 + r() * S * .4, w = 40 + r() * 60, h = 18 + r() * 26;
    g.save(); g.beginPath(); for (let k = 0; k < 9; k++) { const a = k / 9 * Math.PI * 2, rr = .7 + r() * .45; g.lineTo(x + Math.cos(a) * w / 2 * rr, y + Math.sin(a) * h / 2 * rr); } g.closePath(); g.clip();
    g.fillStyle = "#a9785a"; g.fillRect(x - w, y - h, w * 2, h * 2); g.strokeStyle = "#7a5038"; g.lineWidth = 2;
    for (let by = y - h; by < y + h; by += 9) { g.beginPath(); g.moveTo(x - w, by); g.lineTo(x + w, by); g.stroke(); for (let bx = x - w + ((by / 9) % 2) * 9; bx < x + w; bx += 18) { g.beginPath(); g.moveTo(bx, by); g.lineTo(bx, by + 9); g.stroke(); } }
    g.restore();
  }
  if (kind === "wood") for (let y = 0; y < S; y += 64) { g.fillStyle = dark; g.fillRect(0, y, S, 4); }
  // grime toward the bottom (texture v = 0 is the wall base)
  const grad = g.createLinearGradient(0, S, 0, S * .55); grad.addColorStop(0, "rgba(60,40,20,.45)"); grad.addColorStop(1, "rgba(60,40,20,0)");
  g.fillStyle = grad; g.fillRect(0, 0, S, S);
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
  const concrete = data.ground === "sand"
    ? new THREE.MeshStandardMaterial({ map: (() => { const t = wallTexture("sandfloor").clone(); t.repeat.set(w / 5, d / 5); t.needsUpdate = true; return t; })(), roughness: 1 })
    : new THREE.MeshStandardMaterial({
      map: tiled("/textures/concrete-floor-albedo.png", w / 6, true), roughnessMap: tiled("/textures/concrete-floor-roughness.png", w / 6),
      color: new THREE.Color(data.ground === "asphalt" ? "#77736e" : "#bdb4a6"), roughness: .95, metalness: 0,
    });
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(w, d), concrete); floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; group.add(floor);
  const outer = new THREE.Mesh(new THREE.PlaneGeometry(900, 900), new THREE.MeshStandardMaterial({ color: a.ground, roughness: 1 }));
  outer.rotation.x = -Math.PI / 2; outer.position.y = -.02; group.add(outer);
  // painted lane lines + spawn zones
  const paint = new THREE.MeshStandardMaterial({ color: "#d8b13a", roughness: .8, transparent: true, opacity: .75 });
  for (const z of [-d / 4, d / 4]) { const l = new THREE.Mesh(new THREE.PlaneGeometry(w * .8, .16), paint); l.rotation.x = -Math.PI / 2; l.position.set(0, .01, z); group.add(l); }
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
      byMat.set(b.m, [...(byMat.get(b.m) ?? []), blockGeometry(b)]);
      caps.push(blockGeometry({ ...b, x0: b.x0 - .12, x1: b.x1 + .12, z0: b.z0 - .12, z1: b.z1 + .12, y: (b.y ?? 0) + b.h - .3, h: .3, m: "stone" }));
    }
    for (const [m, geos] of byMat) {
      const mesh = new THREE.Mesh(mergeGeometries(geos), new THREE.MeshStandardMaterial({ map: wallTexture(m), roughness: .92 }));
      mesh.castShadow = mesh.receiveShadow = quality !== "low"; group.add(mesh);
    }
    const cap = new THREE.Mesh(mergeGeometries(caps), new THREE.MeshStandardMaterial({ map: wallTexture("stone"), color: "#cdbfa8", roughness: .9 }));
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
    const gltf = await loadModel(name);
    // one InstancedMesh per sub-mesh: every container in the map is a single draw call per material
    const meshes: THREE.Mesh[] = []; gltf.scene.updateMatrixWorld(true);
    gltf.scene.traverse(o => { if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh); });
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
