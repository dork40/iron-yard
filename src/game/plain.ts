// Plain shapes for when a model can't be loaded (first match offline, or a bad line). Everything that stops you
// or shoots at you has to be there to see; they are as big as what the game checks for walls and hits.
import * as THREE from "three";
import { footprints, type PropId } from "./map-data";

const mat = (color: THREE.ColorRepresentation) => new THREE.MeshStandardMaterial({ color, roughness: .9 });
const box = (w: number, h: number, d: number, x: number, y: number, z: number, m: THREE.Material) => {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); mesh.position.set(x, y, z); return mesh;
};

const PAINT: [RegExp, string][] = [[/_blue/, "#3d6286"], [/_red/, "#8c4433"], [/_green/, "#4c6b4c"], [/_orange/, "#b06a34"],
  [/wood|crate|pallets/, "#8a6a45"], [/sandbags|awning/, "#a8946c"], [/pot/, "#a5623f"], [/car|forklift|crane|lightpole/, "#5f6466"]];
export function plainProp(name: PropId) {
  const [hx, hy, hz] = footprints[name], g = new THREE.Group(), m = mat(PAINT.find(([re]) => re.test(name))?.[1] ?? "#918c82");
  for (const x of name === "crane" ? [-7, 7] : [0]) g.add(box(hx * 2, hy * 2, hz * 2, x, hy, 0, m)); // the crane: its two legs
  return g;
}

/** 1.83 m tall, looking along +Z like the soldier model. */
export function plainSoldier(primary: string, secondary: string) {
  const g = new THREE.Group(), top = mat(primary), legs = mat(secondary), socket = new THREE.Object3D();
  const head = new THREE.Mesh(new THREE.SphereGeometry(.125, 16, 12), mat("#c79a74")); head.position.y = 1.67;
  g.add(box(.15, .77, .2, -.09, .385, 0, legs), box(.15, .77, .2, .09, .385, 0, legs), box(.4, .72, .26, 0, 1.13, 0, top), head,
    box(.1, .1, .4, .2, 1.32, .2, top), box(.1, .1, .4, -.2, 1.32, .2, top));
  socket.name = "weapon_socket"; socket.position.set(.12, 1.34, .4); g.add(socket);
  return g;
}

/** Pointing along -Z like the gun models. */
export function plainGun() {
  const g = new THREE.Group(), m = mat("#33373a");
  g.add(box(.035, .055, .3, 0, 0, -.1, m), box(.032, .12, .045, 0, -.07, .02, m));
  return g;
}
