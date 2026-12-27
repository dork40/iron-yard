// The online arcade games against the real game server on this computer: a gap in the connection doesn't throw the
// player out, keys or mouse buttons held while switching to another tab are let go, for the server too, and who has lost
// his connection for good is told so.
// Usage: npm ci --prefix server && npm run build --prefix server && node tests/arcade-online.test.mjs
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join, normalize } from "node:path";
import puppeteer from "puppeteer-core";
import { built, listen, localGame } from "./harness/local-game.mjs";

if (!built()) process.exit();
const sleep = ms => new Promise(ok => setTimeout(ok, ms));
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css" };
const site = createServer(async (q, r) => {
  const path = normalize(new URL(q.url, "http://x").pathname).replace(/\/$/, "/index.html");
  try { const data = await readFile(join("site", path)); r.writeHead(200, { "content-type": TYPES[extname(path)] ?? "application/octet-stream" }).end(data); } catch { r.writeHead(404).end(); }
});
const origin = `http://127.0.0.1:${await listen(site)}`, line = await localGame();
const browser = await puppeteer.launch({ executablePath: process.env.CHROME ?? "/usr/bin/google-chrome-stable", defaultViewport: { width: 900, height: 600 }, args: ["--no-sandbox", "--mute-audio", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
try {
  await line.start(origin);
  for (const [game, key] of [["brawl", "KeyS"], ["derby", "KeyW"]]) {
    const page = await browser.newPage(), errors = []; page.on("pageerror", e => errors.push(String(e)));
    await page.goto(`${origin}/arcade/${game}/?server=${encodeURIComponent(line.url)}`, { waitUntil: "load" });
    await page.click("#mp-create"); await page.waitForSelector("#mp-start", { timeout: 15000 });
    // a new round, alone in the room; where the server has the player, and whether he is still in the match
    const round = async () => { await page.click("#mp-start"); await page.waitForFunction(g => { const G = window[`__${g}`]; return G.state === "play" && G.me && G.count <= 0; }, { timeout: 20000 }, game); };
    const now = () => page.evaluate(g => { const G = window[`__${g}`], [, x, y] = (G.lastSnap.ps ?? G.lastSnap.hs).find(r => r[0] === G.you); return { x, y, state: G.state, waiting: Boolean(G.net?.waiting), error: document.querySelector(".mp-error")?.textContent ?? "" }; }, game);
    const far = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
    const stands = async when => { let a = await now(), b; for (let n = 0; n < 12; n++, a = b) { await sleep(500); b = await now(); if (far(a, b) < .5) return; } assert.fail(`${game}, ${when}: nobody holds anything any more, but the player goes on`); };
    await round();

    // three seconds without a connection, long enough for more steps than the server takes at once
    await page.keyboard.down(key); line.hold(); await sleep(3000);
    const gap = await now(); line.release(); await sleep(1500); await page.keyboard.up(key);
    const after = await now(); assert.equal(after.error, "", `${game}: still in the match after a gap`); assert.equal(after.state, "play"); assert(gap.waiting && !after.waiting, `${game}: it says that it waits for the connection, but only as long as it does`);
    await stands("after a gap");
    const from = await now(); await page.keyboard.down(game === "brawl" ? "KeyD" : key); await sleep(700); await page.keyboard.up(game === "brawl" ? "KeyD" : key); await sleep(500);
    assert(far(from, await now()) > 20, `${game}: steps count again after a gap`);

    // hold a key, or in the derby the mouse button, and go to another tab
    for (const how of game === "derby" ? ["key", "mouse button"] : ["key"]) {
      if (how === "key") await page.keyboard.down(game === "brawl" ? "KeyW" : key); else { await page.mouse.move(850, 300); await page.mouse.down(); }
      await sleep(200);
      const other = await browser.newPage(); await other.bringToFront(); assert(await page.evaluate(() => document.hidden));
      await stands(`${how} held, another tab in front`);
      await page.bringToFront(); await other.close(); await stands(`${how} held, back again`);
      if (how === "key") await page.keyboard.up(game === "brawl" ? "KeyW" : key); else await page.mouse.up();
    }
    assert.equal((await now()).error, "");

    // the connection is gone without a word (Wi-Fi out of reach): the server gives the seat away after 20 to 40 s. Both games share this part
    if (game === "brawl") {
      line.hold(); await sleep(30000); assert.equal((await now()).error, "", "he may still come back after 30 s");
      await page.waitForFunction(() => /Lost the connection/.test(document.querySelector(".mp-error")?.textContent) && !document.querySelector(".mp").hidden, { timeout: 25000 }).catch(() => assert.fail("nobody told the player that he is out of the match"));
      line.release(); await page.click("#mp-create"); await page.waitForSelector("#mp-start", { timeout: 15000 }); // and he can open a new room
    }
    assert.deepEqual(errors, []);
    await page.close();
  }
} finally { await browser.close(); line.close(); site.close(); }
console.log("online arcade checks passed"); process.exit();
