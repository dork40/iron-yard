// Iron Yard online, against the real game server on this computer: the server takes the player's movement from the
// first step on, also when the match was slow to start, and again after a gap in the connection, with time to spare. Keys that were held while
// switching to another tab are let go. A gap in the connection is shown while it lasts. Who has lost his connection for good is told so.
// Usage: npm ci --prefix server && npm run build --prefix server && node tests/online.test.mjs
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import puppeteer from "puppeteer-core";
import { build } from "vite";
import { built, listen, localGame } from "./harness/local-game.mjs";

if (!built()) process.exit();
const sleep = ms => new Promise(ok => setTimeout(ok, ms));

const line = await localGame();
process.env.VITE_ARENA_SERVER_URL = line.url;

const outDir = await mkdtemp(join(tmpdir(), "iy-online-"));
await build({ logLevel: "error", define: { "import.meta.env.DEV": "true" }, build: { outDir, emptyOutDir: true } }); // DEV: with window.__iy
const TYPES = { html: "text/html", js: "text/javascript", css: "text/css", svg: "image/svg+xml", webp: "image/webp" };
const server = createServer(async (q, r) => {
  const path = decodeURI(q.url.split("?")[0]).replace(/^\/games\/$/, "/index.html");
  try { const data = await readFile(join(outDir, path)); r.writeHead(200, { "content-type": TYPES[path.split(".").pop()] ?? "application/octet-stream" }).end(data); } catch { r.writeHead(404).end(); }
});
const origin = `http://127.0.0.1:${await listen(server)}`;

const browser = await puppeteer.launch({ executablePath: process.env.CHROME ?? "/usr/bin/google-chrome-stable", defaultViewport: { width: 640, height: 360 }, args: ["--no-sandbox", "--mute-audio", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
try {
  await line.start(origin);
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

  const walk = async (when, key) => {
    await unpause(); const [x, , z] = (await me()).pos, before = await refused(), away = m => Math.hypot(m.pos[0] - x, m.pos[2] - z);
    await page.keyboard.down(key); await page.waitForFunction((x, z) => { const [a, , b] = __iy.state.me.pos; return Math.hypot(a - x, b - z) > 1; }, { timeout: 15000 }, x, z); await page.keyboard.up(key);
    await sleep(1500); const to = await me(); assert(to.alive);
    assert.equal(await refused(), before, `${when}: the server takes every step`);
    assert(away(to) > .9, `${when}: the player stays where he went`);
  };
  await walk("at the start", "KeyA");

  const settle = async () => { for (let n = -1, i = 0; n !== await refused() && i < 8; i++) { n = await refused(); await sleep(3000); } }; // it takes a few seconds
  line.hold(); await sleep(2000); line.release(); await settle();
  await walk("after two seconds without a connection", "KeyD"); // back again: he starts anywhere, and further on there may be a wall

  // The inputs are 0.95 s too early for the server, as after a gap of two seconds on a slow computer. Held back for one second
  // they fit by 50 ms; there has to be more room than that, or one that is faster than the others throws the player back.
  const early = ms => page.evaluate(ms => __iyNet.early(ms), ms);
  await unpause(); let edge = await refused(); for (let i = 0; i < 60 && await refused() === edge; i++) { await early(50); await sleep(250); }
  assert(await refused() > edge, "the server refuses inputs that come too early"); await early(920); await settle();
  await unpause(); edge = await refused(); await early(200); await sleep(1500); assert.equal(await refused(), edge, "after a gap an input may be 0.2 s faster than the others");
  await settle();

  // a short hiccup is nobody's business, a longer gap is shown until the server answers again
  const waiting = () => page.evaluate(() => { const el = document.querySelector("#iy-wait"); return !!el && !el.hidden && !!el.offsetWidth && /waiting for the connection/i.test(el.textContent); });
  await unpause(); assert(!await waiting(), "the connection is fine, there is nothing to wait for");
  line.hold(); for (let i = 0; i < 7; i++) { await sleep(100); assert(!await waiting(), "0.7 s without an answer is not worth a message"); } line.release(); await sleep(1000);
  line.hold(); for (let i = 0; i < 100 && !await waiting(); i++) await sleep(100); assert(await waiting(), "nobody told the player why everybody stands still");
  line.release(); await page.waitForFunction(() => document.querySelector("#iy-wait").hidden, { timeout: 5000 }).catch(() => assert.fail("the server answers again, but the game still says that it waits"));
  await settle();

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

  // the connection is gone without a word (Wi-Fi out of reach): the server gives the seat away after 20 to 40 s
  await unpause(); line.hold(); await sleep(30000); assert(await page.evaluate(() => __iyNet.state.active), "he may still come back after 30 s"); assert(await waiting(), "and sees that the game waits");
  await page.waitForFunction(() => !document.querySelector("#iy-online").hidden && /Connection to the server was lost/.test(document.querySelector("#iy-online").textContent), { timeout: 25000 }).catch(() => assert.fail("nobody told the player that he is out of the match"));
  assert(await page.evaluate(() => document.querySelector("#iy-wait").hidden), "out of the match there is nothing to wait for, the next one may be against bots");
  line.release(); await page.waitForFunction(() => __iyNet.state.status === "online", { timeout: 30000 }); // back in the lobby by itself
  assert.deepEqual(errors, []);
} finally {
  await browser.close(); line.close(); server.close();
  await rm(outDir, { recursive: true, force: true });
}
console.log("online checks passed"); process.exit();
