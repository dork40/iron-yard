// The installed game after an update (public/sw.js): a returning player gets the new version offline as well, only
// new files are downloaded, and a tab left open from before the update can still load its own Iron Yard code.
// Builds the game three times with different version numbers and serves it here. Usage: node tests/offline.test.mjs
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import puppeteer from "puppeteer-core";
import { build } from "vite";

const TYPES = { html: "text/html", js: "text/javascript", css: "text/css", svg: "image/svg+xml", png: "image/png", json: "application/json", webmanifest: "application/manifest+json" };
const tmp = await mkdtemp(join(tmpdir(), "hn-offline-"));
const release = async version => {
  const outDir = join(tmp, version);
  const stamp = { name: "test-version", transform: (code, id) => id.endsWith("/src/main.ts") ? code.replace(/appVersion = "[^"]+"/, `appVersion = "${version}"`) : undefined };
  await build({ logLevel: "error", plugins: [stamp], build: { outDir, emptyOutDir: true } });
  return outDir;
};
const versions = ["1.0.0", "2.0.0", "3.0.0"], dirs = [];
for (const v of versions) dirs.push(await release(v));

let live = dirs[0], gone = false, broken = "", asked = [];
const server = createServer(async (q, r) => {
  if (gone) return q.socket.destroy();
  const path = q.url.split("?")[0].replace(/^\/games\/(index\.html)?$/, "/index.html"); // where tools/place-site.mjs puts it
  asked.push(path);
  try {
    if (broken && path.includes(broken)) throw new Error("broken");
    const data = await readFile(join(live, path));
    r.writeHead(200, { "content-type": TYPES[path.split(".").pop()] ?? "application/octet-stream", "cache-control": "no-cache" }).end(data);
  } catch { r.writeHead(404).end(); }
}).listen(0, "127.0.0.1");
await new Promise(ok => server.once("listening", ok));
const url = `http://127.0.0.1:${server.address().port}/games/`;

const browser = await puppeteer.launch({ executablePath: process.env.CHROME ?? "/usr/bin/google-chrome-stable", args: ["--no-sandbox"] });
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
const deploy = dir => { live = dir; asked = []; };

try {
  const old = await open();
  assert.equal(await shown(old), "1.0.0");
  await until("the first visit stores the game", async () => await settled(old) && await cached(old, await arena(dirs[0])));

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
  gone = true;                               // offline, for the service worker too
  await assert.rejects(fetch(url));
  await page.reload({ waitUntil: "load" });
  assert.equal(await shown(page), "2.0.0", "offline it is the new version as well");
  assert(await loads(page, await arena(dirs[1])), "with Iron Yard");
  assert(await loads(old, await arena(dirs[0])), "a tab from before the update can still open Iron Yard");
  gone = false;

  deploy(dirs[2]);
  await page.reload({ waitUntil: "load" });
  await until("the next update is stored", async () => await settled(page) && await cached(page, await arena(dirs[2])));
  await until("versions before the last one are cleaned up", async () => !await cached(page, await main(dirs[0])));
  assert(await cached(page, await main(dirs[1])), "the last one stays for open tabs");
} finally {
  await browser.close();
  server.close();
  await rm(tmp, { recursive: true, force: true });
}
console.log("offline checks passed");
