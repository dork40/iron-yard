// Iron Yard when its models and textures can't be loaded (first match offline, or a bad line): walls you bump into,
// opponents and guns must still be there to see, as plain shapes, and the real ones come once they can be loaded.
// Usage: node tests/no-models.test.mjs
import { build } from "esbuild";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import puppeteer from "puppeteer-core";

const { outputFiles: [bundle] } = await build({ bundle: true, format: "esm", write: false, stdin: { resolveDir: "src/game", loader: "ts", contents: `
  export * as THREE from "three"; export { buildWorld } from "./world"; export { Characters, ViewModel } from "./render3d"; export { maps, solidBoxes } from "./map-data";` } });

let missing = true;
const server = createServer(async (q, r) => {
  const path = decodeURI(q.url.split("?")[0]);
  if (path === "/") return r.writeHead(200, { "content-type": "text/html" }).end("<!doctype html>");
  if (path === "/game.js") return r.writeHead(200, { "content-type": "text/javascript" }).end(bundle.text);
  if (missing) return q.socket.destroy();
  try { r.end(await readFile(`public${path}`)); } catch { r.writeHead(404).end(); }
}).listen(0, "127.0.0.1");
await new Promise(ok => server.once("listening", ok));
const browser = await puppeteer.launch({ executablePath: process.env.CHROME ?? "/usr/bin/google-chrome-stable", args: ["--no-sandbox"] });

try {
  const page = await browser.newPage(), errors = [];
  page.on("pageerror", e => errors.push(String(e)));
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  await page.evaluate(async () => {
    const g = window.g = await import("/game.js"), { THREE } = g;
    const sleep = ms => new Promise(ok => setTimeout(ok, ms));
    const size = o => { o.updateMatrixWorld(true); const s = new THREE.Box3().setFromObject(o).getSize(new THREE.Vector3()); return [s.x, s.y, s.z]; };
    const actor = (id, team) => ({ id, name: "Rook", team, alive: true, isBot: true, yaw: 0, slot: "secondary", secondary: "k12",
      body: { pos: new THREE.Vector3(id * 3, 0, 0), crouch: 0, height: 1.83, speed2d: () => 0 } });
    // solid boxes of the map that nothing is drawn for
    window.unseen = async id => {
      const scene = new THREE.Scene(), world = g.buildWorld(scene, id, "low");
      const floor = world.group.children.find(o => o.geometry?.type === "PlaneGeometry").material;
      const ground = () => [floor.map, floor.roughnessMap ?? floor.map].map(t => !t?.image ? "black" : t.image.width > 1 ? "texture" : "plain").join(); // a texture without a picture is drawn black
      const before = ground();
      await Promise.race([world.ready.catch(() => undefined), sleep(8000)]); await sleep(300);
      const drawn = [], m = new THREE.Matrix4();
      world.group.traverse(o => {
        if (!o.isInstancedMesh) return; o.geometry.computeBoundingBox();
        for (let i = 0; i < o.count; i++) { o.getMatrixAt(i, m); drawn.push(o.geometry.boundingBox.clone().applyMatrix4(m)); }
      });
      const props = g.solidBoxes(g.maps[id]).slice((g.maps[id].blocks ?? []).length);
      return { props: props.length, unseen: props.filter(b => { const at = new THREE.Vector3((b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2, (b.minZ + b.maxZ) / 2); return !drawn.some(d => d.clone().expandByScalar(.05).containsPoint(at)); }).length,
        before, floor: ground() };
    };
    window.people = async () => {
      const scene = new THREE.Scene(), chars = new g.Characters(scene), all = [actor(1, "attack"), actor(2, "defend")];
      for (let i = 0; i < 15; i++) { chars.sync(all, .016, 0); await sleep(100); }
      const roots = scene.children.map(root => root.children.filter(o => !o.isSprite)), standing = roots.map(r => Math.max(0, ...r.map(o => size(o)[1])));
      const looks = roots.map(r => { const out = []; r.forEach(o => o.traverse(x => x.isMesh && out.push(x.material.color.getHexString()))); return out.join(); });
      const armed = scene.children.every(root => { const guns = []; root.traverse(o => o.name === "weapon_socket" && guns.push(o.children.length)); return guns.join() === "1"; });
      all.forEach(a => { a.alive = false; }); for (let i = 0; i < 90; i++) chars.sync(all, .05, 0);
      return { armed, standing, looks, dead: roots.map(r => Math.max(0, ...r.map(o => size(o)[1]))), skinned: scene.getObjectByProperty("isSkinnedMesh", true) !== undefined };
    };
    const vm = new g.ViewModel(16 / 9);
    window.gun = async () => {
      await vm.equip("ak", 0); vm.update(.016, 1000, 0, true, 0, 0);
      const meshes = []; vm.scene.traverse(o => { if (o.isMesh && o.geometry.type !== "PlaneGeometry") meshes.push(o.name); }); return meshes;
    };
  });

  for (const id of ["sandstone", "iron-yard", "freight-terminal"]) {
    const { props, unseen, before, floor } = await page.evaluate(id => window.unseen(id), id);
    assert(props > 0); assert.equal(unseen, 0, `${id}: ${unseen} of ${props} solid things can't be seen`);
    for (const now of [before, floor]) assert.equal(now, id === "sandstone" ? "texture,texture" : "plain,plain", `${id}: the ground`);
  }
  const { armed, standing, looks, dead } = await page.evaluate(() => window.people());
  for (const h of standing) assert(h > 1.6 && h < 2, `opponents are as tall as they are (${h} m)`);
  assert.notEqual(looks[0], looks[1], "the two teams look different");
  assert(armed, "with a gun in their hands");
  for (const h of dead) assert(h < .8, `someone who is down lies on the ground (${h} m)`);
  const plain = await page.evaluate(() => window.gun());
  assert(plain.length > 0, "there is a gun in your hands");
  assert.deepEqual(errors, []);

  missing = false; // back online, next match on the same page
  const real = await page.evaluate(() => window.people());
  assert(real.skinned && real.armed, "the real soldiers are loaded");
  assert.notDeepEqual(await page.evaluate(() => window.gun()), plain, "and the real gun");
  assert.deepEqual(await page.evaluate(() => window.unseen("iron-yard")).then(r => [r.unseen, r.before, r.floor]), [0, "plain,plain", "texture,texture"], "and the yard, with a plain ground until the textures are there");
} finally {
  await browser.close();
  server.close();
}
console.log("no-models checks passed");
