// Iron Yard online, against the real game server on this computer: the server takes the player's movement from the
// first step on, also when the match was slow to start, and again after a gap in the connection. Keys that were held while
// switching to another tab are let go.
// Usage: npm ci --prefix server && npm run build --prefix server && node tests/online.test.mjs
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer } from "node:http";
import net from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import puppeteer from "puppeteer-core";
import { build } from "vite";

if (!existsSync("server/dist/index.js") || !existsSync("server/node_modules")) {
  assert(!process.env.CI, "the game server is not built");
  console.log("online checks skipped: the game server is not built (npm ci --prefix server && npm run build --prefix server)"); process.exit();
}
const listen = async server => { server.listen(0, "127.0.0.1"); await new Promise(ok => server.once("listening", ok)); return server.address().port; };
const sleep = ms => new Promise(ok => setTimeout(ok, ms));

// the line to the game server, it can be held up for a while
let held; const later = go => held ? held.push(go) : go();
const line = net.createServer(a => {
  const b = net.connect(gamePort, "127.0.0.1");
  for (const [from, to] of [[a, b], [b, a]]) { from.on("data", d => later(() => to.write(d))); from.on("close", () => to.destroy()); from.on("error", () => {}); }
});
const free = net.createServer(), gamePort = await listen(free); await new Promise(ok => free.close(ok));
process.env.VITE_ARENA_SERVER_URL = `http://127.0.0.1:${await listen(line)}`;

const outDir = await mkdtemp(join(tmpdir(), "iy-online-"));
await build({ logLevel: "error", define: { "import.meta.env.DEV": "true" }, build: { outDir, emptyOutDir: true } }); // DEV: with window.__iy
const TYPES = { html: "text/html", js: "text/javascript", css: "text/css", svg: "image/svg+xml", webp: "image/webp" };
const server = createServer(async (q, r) => {
  const path = decodeURI(q.url.split("?")[0]).replace(/^\/games\/$/, "/index.html");
  try { const data = await readFile(join(outDir, path)); r.writeHead(200, { "content-type": TYPES[path.split(".").pop()] ?? "application/octet-stream" }).end(data); } catch { r.writeHead(404).end(); }
});
const origin = `http://127.0.0.1:${await listen(server)}`;
const game = spawn(process.execPath, ["server/dist/index.js"], { env: { ...process.env, NODE_ENV: "", PORT: String(gamePort), ALLOWED_ORIGINS: origin }, stdio: ["ignore", "ignore", "inherit"] });

const browser = await puppeteer.launch({ executablePath: process.env.CHROME ?? "/usr/bin/google-chrome-stable", defaultViewport: { width: 640, height: 360 }, args: ["--no-sandbox", "--mute-audio", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
try {
  const page = await browser.newPage(), errors = []; page.on("pageerror", e => errors.push(String(e)));
  await page.goto(`${origin}/games/`, { waitUntil: "load" });
  await page.waitForSelector("#home-iron-yard"); await page.evaluate(() => document.querySelector("#home-iron-yard").click());
  await page.waitForSelector("#iy-play", { timeout: 20000 });
  await page.evaluate(() => __iyNet.open()); await page.waitForFunction(() => __iyNet.state.status === "online", { timeout: 20000 });
  await page.evaluate(() => __iyNet.create("dm", 5, "sandstone")); await page.waitForFunction(() => __iyNet.state.room, { timeout: 10000 });
  await page.evaluate(() => __iyNet.bots({ counts: { attack: 0, defend: 0 } })); await page.waitForFunction(() => !__iyNet.state.room.cfg.fill && !__iyNet.state.room.bots.length, { timeout: 10000 }); // nobody shoots at him
  // a computer that needs two seconds for the first picture of the match
  await page.evaluate(() => { const on = new MutationObserver(() => { on.disconnect(); const t = performance.now(); while (performance.now() - t < 2000); }); on.observe(document.querySelector("#iy-hud"), { attributeFilter: ["hidden"] }); __iyNet.start(); });
  await page.waitForFunction(() => __iy.state.playing && __iy.state.phase === "live" && __iyNet.net.seq > 60, { timeout: 60000 });
  const refused = () => page.evaluate(() => __iyNet.state.stats.fixes), me = () => page.evaluate(() => __iy.state.me);
  // RESUME captures the mouse, which can fail right after it was released: then the match pauses again
  const unpause = async () => { for (let quiet = 0; quiet < 5; await sleep(100)) if (await page.evaluate(() => !document.querySelector("#iy-pause").hidden)) { quiet = 0; await page.click("#iy-resume"); } else quiet++; };
  assert(await refused() <= 1, `the server takes the player's position from the start on, but it was refused ${await refused()} times`);

  const walk = async when => {
    await unpause(); const [x, , z] = (await me()).pos, before = await refused(), away = m => Math.hypot(m.pos[0] - x, m.pos[2] - z);
    await page.keyboard.down("KeyA"); await page.waitForFunction((x, z) => { const [a, , b] = __iy.state.me.pos; return Math.hypot(a - x, b - z) > 1; }, { timeout: 15000 }, x, z); await page.keyboard.up("KeyA");
    await sleep(1500); const to = await me(); assert(to.alive);
    assert.equal(await refused(), before, `${when}: the server takes every step`);
    assert(away(to) > .9, `${when}: the player stays where he went`);
  };
  await walk("at the start");

  held = []; await sleep(2000); const waiting = held; held = undefined; for (const go of waiting) go();
  for (let n = -1, i = 0; n !== await refused() && i < 8; i++) { n = await refused(); await sleep(3000); } // it takes a few seconds
  await walk("after two seconds without a connection");

  // hold keys, let go of them in another tab, come back
  const elsewhere = async keys => {
    for (const key of keys) await page.keyboard.down(key); await sleep(300);
    const other = await browser.newPage(); await other.bringToFront(); await sleep(500); await page.bringToFront(); await other.close(); await sleep(500);
  };
  const stands = async when => {
    await unpause(); const { pos: [x, , z] } = await me(); await sleep(1500); const { pos: [a, , b], alive } = await me(); assert(alive);
    assert(Math.hypot(a - x, b - z) < .1, `${when}: nobody holds a key any more, but the player walks on`);
  };
  const shown = id => page.evaluate(id => !document.querySelector(id).hidden, id);
  await unpause(); await page.keyboard.press("KeyB"); assert(await shown("#iy-buy"), "the buy menu is open");
  await elsewhere(["KeyD"]); await stands("buy menu"); for (const key of ["KeyD", "KeyB"]) await page.keyboard.up(key);
  if (await shown("#iy-buy")) await page.keyboard.press("KeyB");
  await unpause(); await page.keyboard.down("Tab"); assert(await shown("#iy-board"), "the scoreboard is open"); await page.keyboard.up("Tab");
  await elsewhere(["KeyD", "Tab"]); assert(!await shown("#iy-board"), "the scoreboard closes with its key"); await stands("scoreboard"); for (const key of ["KeyD", "Tab"]) await page.keyboard.up(key);
  if (!await shown("#iy-pause")) await page.keyboard.press("KeyP");
  await elsewhere(["KeyD"]); await stands("pause menu"); await page.keyboard.up("KeyD");
  assert.deepEqual(errors, []);
} finally {
  await browser.close(); game.kill(); line.close(); server.close();
  await rm(outDir, { recursive: true, force: true });
}
console.log("online checks passed"); process.exit();
