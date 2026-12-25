// Iron Yard in a browser that can't draw 3D (hardware acceleration switched off, graphics driver blocked): the menu says
// so and leads back, instead of buttons that do nothing. Usage: node tests/no-webgl.test.mjs
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import puppeteer from "puppeteer-core";
import { build } from "vite";

const outDir = await mkdtemp(join(tmpdir(), "iy-no-webgl-"));
await build({ logLevel: "error", build: { outDir, emptyOutDir: true } });
const TYPES = { html: "text/html", js: "text/javascript", css: "text/css", svg: "image/svg+xml", webp: "image/webp" };
let models = 0;
const server = createServer(async (q, r) => {
  const path = decodeURI(q.url.split("?")[0]).replace(/^\/games\/$/, "/index.html");
  if (path.startsWith("/models/")) models++;
  try { const data = await readFile(join(outDir, path)); r.writeHead(200, { "content-type": TYPES[path.split(".").pop()] ?? "application/octet-stream" }).end(data); } catch { r.writeHead(404).end(); }
}).listen(0, "127.0.0.1");
await new Promise(ok => server.once("listening", ok));

const browser = await puppeteer.launch({ executablePath: process.env.CHROME ?? "/usr/bin/google-chrome-stable", args: ["--no-sandbox", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
async function yard(webgl) {
  const page = await browser.newPage();
  if (!webgl) await page.evaluateOnNewDocument(() => { const get = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (kind, ...a) { return /webgl/.test(kind) ? null : get.call(this, kind, ...a); }; });
  await page.goto(`http://127.0.0.1:${server.address().port}/games/`, { waitUntil: "load" });
  await page.waitForSelector("#home-iron-yard"); await page.evaluate(() => document.querySelector("#home-iron-yard").click());
  await page.waitForSelector("#iy", { timeout: 20000 }); await new Promise(ok => setTimeout(ok, 500));
  return page;
}
const buttons = page => page.evaluate(() => [...document.querySelectorAll("#iy button")].filter(b => b.offsetParent).map(b => b.id));
try {
  const page = await yard(false);
  assert.match(await page.evaluate(() => document.querySelector("#iy [role=alert]")?.innerText ?? ""), /WebGL/, "it says what is missing");
  assert.deepEqual(await buttons(page), ["arena-return"], "no buttons that do nothing");
  assert.equal(models, 0, "and no models are downloaded for a game that can't start");
  await page.evaluate(() => document.querySelector("#arena-return").click());
  await page.waitForFunction(() => !document.querySelector("#iy"), { timeout: 5000 });
  assert.equal(await page.evaluate(() => document.body.dataset.iyActive), undefined, "the controller works again on the other pages");
  await page.close();

  const normal = await yard(true);
  assert((await buttons(normal)).includes("iy-play"), "with 3D graphics the menu is as always");
  assert.equal(await normal.$("#iy [role=alert]"), null);
  await normal.evaluate(() => document.querySelector("#iy-play").click());
  await normal.waitForFunction(() => !document.querySelector("#iy-hud").hidden, { timeout: 30000 });
} finally {
  await browser.close();
  server.close();
  await rm(outDir, { recursive: true, force: true });
}
console.log("no-webgl checks passed");
