// The installed game after an update (public/sw.js): a returning player gets the new version offline as well, only
// new files are downloaded, and a tab left open from before the update can still load its own Iron Yard code.
// Models, textures and music are stored when the game first needs them; the ones that change under the same name are replaced.
// The ground textures were PNG once: who has those gets the WebP ones with the update and keeps no PNG.
// Builds the game three times with different version numbers and serves it here. Usage: node tests/offline.test.mjs, with FIREFOX=/path/to/firefox in Firefox
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtemp, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import puppeteer from "puppeteer-core";
import { build } from "vite";

const TYPES = { html: "text/html", js: "text/javascript", css: "text/css", svg: "image/svg+xml", png: "image/png", webp: "image/webp", jpg: "image/jpeg", json: "application/json", webmanifest: "application/manifest+json" };
const tmp = await mkdtemp(join(tmpdir(), "hn-offline-"));
// what a release changes: the content of a file that keeps its name
const changes = { "2.0.0": { "models/crate.glb": "crate 2", "models/barrel_red.glb": "barrel 2", "textures/gun-wood-albedo.jpg": "wood 2" }, "3.0.0": { "models/crate.glb": "crate 2", "models/barrel_red.glb": "barrel 3", "textures/gun-wood-albedo.jpg": "wood 2" } };
const release = async version => {
  const outDir = join(tmp, version);
  const stamp = { name: "test-version", transform: (code, id) => id.endsWith("/src/main.ts") ? code.replace(/appVersion = "[^"]+"/, `appVersion = "${version}"`) : undefined,
    generateBundle: async () => {
      await Promise.all(Object.entries(changes[version] ?? {}).map(([file, text]) => writeFile(join(outDir, file), text)));
      if (version === "1.0.0") for (const file of [GROUND, ROUGH]) await rename(join(outDir, `${file}.webp`), join(tmp, file.split("/").pop())); // before there was WebP
    } };
  await build({ logLevel: "error", plugins: [stamp], build: { outDir, emptyOutDir: true } });
  return outDir;
};
const GROUND = "/textures/concrete-floor-albedo", ROUGH = "/textures/concrete-floor-roughness";
const versions = ["1.0.0", "2.0.0", "3.0.0"], dirs = [];
for (const v of versions) dirs.push(await release(v));

let live = dirs[0], gone = false, broken = "", asked = [];
const server = createServer(async (q, r) => {
  if (gone) return q.socket.destroy();
  const path = decodeURI(q.url.split("?")[0]).replace(/^\/games\/(index\.html)?$/, "/index.html"); // where tools/place-site.mjs puts it
  asked.push(path);
  try {
    if (broken && path.includes(broken)) throw new Error("broken");
    const data = await readFile(join(live, path));
    r.writeHead(200, { "content-type": TYPES[path.split(".").pop()] ?? "application/octet-stream", "cache-control": /^\/(models|textures|characters)\//.test(path) ? "public, max-age=604800" : "no-cache" }).end(data);
  } catch { r.writeHead(404).end(); }
}).listen(0, "127.0.0.1");
await new Promise(ok => server.once("listening", ok));
const url = `http://127.0.0.1:${server.address().port}/games/`;

const browser = await puppeteer.launch(process.env.FIREFOX ? { browser: "firefox", executablePath: process.env.FIREFOX } : { executablePath: process.env.CHROME ?? "/usr/bin/google-chrome-stable", args: ["--no-sandbox"] });
const until = async (what, f) => {
  for (let i = 0; i < 100; i++) { if (await f()) return; await new Promise(ok => setTimeout(ok, 100)); }
  assert.fail(what);
};
const open = async () => { const page = await browser.newPage(); await page.goto(url, { waitUntil: "load" }); return page; };
const shown = page => page.evaluate(() => document.body.innerText.match(/v(\d\.0\.0)/)?.[1]);
const arena = async dir => `/assets/${(await readdir(join(dir, "assets"))).find(f => /^arena-.*\.js$/.test(f))}`;
const main = async dir => `/assets/${(await readFile(join(dir, "index.html"), "utf8")).match(/assets\/(index-[\w-]+\.js)/)[1]}`;
const settled = page => page.evaluate(async () => {
  const r = await navigator.serviceWorker.getRegistration();
  return Boolean(r?.active?.state === "activated" && !r.installing && !r.waiting && navigator.serviceWorker.controller);
});
const cached = (page, path) => page.evaluate(async p => Boolean(await caches.match(p)), path);
const loads = (page, path) => page.evaluate(p => import(p).then(() => true, () => false), path);
const get = (page, path) => page.evaluate(p => fetch(p).then(r => r.text()).then(t => t.length > 20 ? "original" : t, () => "nothing"), path);
const CRATE = "/models/crate.glb", BARREL = "/models/barrel_red.glb", WALL = "/models/wall.glb", WOOD = "/textures/gun-wood-albedo.jpg", SOLDIER = "/models/soldier.glb";
const MUSIC = "/audio/victory.ogg", BOT = "/characters/Models/GLB%20format/character-a.glb";
const deploy = dir => { live = dir; asked = []; };

try {
  const old = await open();
  assert.equal(await shown(old), "1.0.0");
  await until("the first visit stores the game", async () => await settled(old) && await cached(old, await arena(dirs[0])));
  for (const file of [CRATE, WALL, BOT, MUSIC, `${GROUND}.png`]) assert.equal(await get(old, file), "original");
  // stored without a hash, the way the game did it up to 6.8.0; the browser's own cache has the texture too
  await old.evaluate(async files => { const cache = await caches.open("hn-runtime-v1"); for (const file of files) await cache.add(file); }, [SOLDIER, BARREL]);
  await old.evaluate(file => fetch(file, { cache: "reload" }).then(r => r.arrayBuffer()).then(() => undefined), WOOD);
  await until("models are stored on first use", () => old.evaluate(async files => (await Promise.all(files.map(f => caches.match(f, { ignoreSearch: true })))).every(Boolean), [CRATE, WALL, BOT, SOLDIER, BARREL]));

  // an update that can't be downloaded completely must not replace the one that works
  deploy(dirs[1]); broken = await main(dirs[1]);
  const half = await browser.newPage();
  await half.goto(url, { waitUntil: "load" });
  await until("the update is looked at", () => asked.includes("/sw.js"));
  await new Promise(ok => setTimeout(ok, 1500));
  assert(await cached(old, await main(dirs[0])), "the old version stays until the new one is complete");
  await half.close();

  broken = ""; asked = [];
  const page = await open();
  assert.equal(await shown(page), "2.0.0", "online the new version shows at once");
  await until("the update is stored", async () => await settled(page) && await cached(page, await arena(dirs[1])));
  assert(!asked.some(p => p.startsWith("/assets/three-")), "unchanged files are not downloaded again");
  assert.equal(await get(page, CRATE), "crate 2", "a changed model replaces the stored one");
  assert.equal(await get(page, BARREL), "barrel 2", "also one stored by an older version of the game");
  assert.equal(await get(page, WOOD), "wood 2", "and the browser's own copy of a changed texture is not used");
  for (const file of [WALL, BOT, SOLDIER, MUSIC]) assert.equal(await get(page, file), "original");
  for (const file of [WALL, BOT, SOLDIER, MUSIC]) assert(!asked.includes(decodeURI(file)), `${file} has not changed and is not downloaded again`);
  const type = (page, file) => page.evaluate(f => fetch(f).then(r => r.headers.get("content-type"), () => "nothing"), file);
  const pictures = () => page.evaluate(async () => (await (await caches.open("hn-runtime-v1")).keys()).map(r => new URL(r.url).pathname).filter(p => p.includes("concrete")));
  await until("the ground is replaced by the WebP one, nothing is kept twice", async () => (await pictures()).join() === `${GROUND}.webp`);
  assert(!asked.some(p => p.startsWith(ROUGH)), "a texture the player never needed is not downloaded");
  gone = true;                               // offline, for the service worker too
  await assert.rejects(fetch(url));
  await page.reload({ waitUntil: "load" });
  assert.equal(await shown(page), "2.0.0", "offline it is the new version as well");
  assert(await loads(page, await arena(dirs[1])), "with Iron Yard");
  for (const [file, text] of [[CRATE, "crate 2"], [BARREL, "barrel 2"], [WOOD, "wood 2"], [WALL, "original"], [SOLDIER, "original"], [BOT, "original"], [MUSIC, "original"]]) assert.equal(await get(page, file), text, `${file} offline`);
  assert.equal(await get(page, "/audio/menu.ogg"), "nothing", "music that was never played is not downloaded in advance");
  assert.equal(await type(page, `${GROUND}.webp`), "image/webp", "the new ground offline, before any match with it");
  assert.equal(await type(old, `${GROUND}.png`), "image/webp", "and a tab from before the update gets a ground too");
  assert(await loads(old, await arena(dirs[0])), "a tab from before the update can still open Iron Yard");
  gone = false;

  deploy(dirs[2]); broken = "barrel_red";     // a model that can't be downloaded doesn't hold up the update
  await page.reload({ waitUntil: "load" });
  await until("the next update is stored", async () => await settled(page) && await cached(page, await arena(dirs[2])));
  await until("versions before the last one are cleaned up", async () => !await cached(page, await main(dirs[0])));
  assert(await cached(page, await main(dirs[1])), "the last one stays for open tabs");
  assert(!asked.includes(CRATE) && !asked.includes(WOOD), "nothing is downloaded again that is the same as in the last version");
  gone = true;
  assert.equal(await get(page, BARREL), "barrel 2", "offline the older model is better than none");
  gone = false; broken = "";
  assert.equal(await get(page, BARREL), "barrel 3", "and it is replaced as soon as that works");
  const copies = () => page.evaluate(async file => (await (await caches.open("hn-runtime-v1")).keys()).filter(r => new URL(r.url).pathname === file).length, CRATE);
  assert.equal(await copies(), 1, "one copy of each is kept");
} finally {
  await browser.close();
  server.close();
  await rm(tmp, { recursive: true, force: true });
}
console.log("offline checks passed");
