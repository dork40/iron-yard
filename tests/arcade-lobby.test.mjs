// The room lobby of the online arcade games, with the real game server on this computer: what the others in the room do
// must not take a click or the place on the page away from a player, and the lobby works with the keyboard alone.
// Usage: npm ci --prefix server && npm run build --prefix server && node tests/arcade-lobby.test.mjs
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
const browser = await puppeteer.launch({ executablePath: process.env.CHROME ?? "/usr/bin/google-chrome-stable", defaultViewport: { width: 900, height: 700 }, args: ["--no-sandbox", "--mute-audio", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const errors = [], pages = [];
let fails = 0;
const check = async (name, run) => {
  try { await run(); console.log("PASS", name); } catch (e) { fails++; console.log("FAIL", name, "-", e.message.split("\n")[0]); }
  for (const p of pages.splice(0)) await p.close();
};
// each player in a window of his own, or the one behind the other would stand still
async function open(game) {
  const p = await (await browser.createBrowserContext()).newPage(); pages.push(p); p.on("pageerror", e => errors.push(String(e)));
  await p.goto(`${origin}/arcade/${game}/?server=${encodeURIComponent(line.url)}`, { waitUntil: "load" }); await sleep(300); return p;
}
const lobby = p => p.waitForSelector("#mp-roomcode", { timeout: 15000 });
const seats = (p, n) => p.waitForFunction(n => document.querySelectorAll(".mp-seats li:not(.empty)").length === n, { timeout: 5000 }, n);
const code = p => p.$eval("#mp-roomcode", e => e.textContent);
const at = p => p.evaluate(() => document.activeElement?.id);
const plays = (p, game) => p.waitForFunction(g => window[`__${g}`].state === "play", { timeout: 4000 }, game);
async function host(game) { const p = await open(game); await p.click("#mp-create"); await lobby(p); await sleep(200); return p; }
async function joins(game, room) { const p = await open(game); await p.type("#mp-code", room); await p.click("#mp-join"); await lobby(p); return p; }

try {
  await line.start(origin);
  for (const game of ["brawl", "derby"]) {
    await check(`${game}: START counts although a friend joins during the click`, async () => {
      const p = await host(game); await p.hover("#mp-start"); await p.mouse.down();
      const friend = await joins(game, await code(p)); await sleep(300); await p.mouse.up();
      await plays(p, game); await plays(friend, game);
    });
    await check(`${game}: a friend who joins during a click shows up after it`, async () => {
      const p = await host(game); await p.hover("#mp-start"); await p.mouse.down();
      await joins(game, await code(p)); await sleep(300); await p.mouse.move(5, 300); await p.mouse.up();
      await seats(p, 2); assert(await p.$("#mp-start"), "still in the lobby");
    });
    await check(`${game}: the focus stays where it is when a friend joins`, async () => {
      const p = await host(game); await p.focus("#mp-share");
      await joins(game, await code(p)); await seats(p, 2); await sleep(200);
      assert.equal(await at(p), "mp-share");
    });
    await check(`${game}: the space bar presses the button with the focus`, async () => {
      const p = await open(game); await p.focus("#mp-create"); await p.keyboard.press("Space"); await lobby(p); await sleep(200);
      assert.equal(await at(p), "mp-start"); await p.keyboard.press("Space"); await plays(p, game);
    });
    await check(`${game}: START counts although a friend joins while the space bar is down`, async () => {
      const p = await host(game); await p.focus("#mp-start"); await p.keyboard.down("Space");
      const friend = await joins(game, await code(p)); await sleep(300); await p.keyboard.up("Space");
      await plays(p, game); await plays(friend, game);
    });
    await check(`${game}: Enter on the sound button switches the sound and opens no room`, async () => {
      const p = await open(game); await p.focus(".gg-s"); await p.keyboard.press("Enter");
      await p.waitForFunction(() => document.querySelector(".gg-s").getAttribute("aria-pressed") === "false", { timeout: 5000 }); await sleep(300);
      assert(await p.$("#mp-create"), "still in the menu");
    });
    await check(`${game}: Enter on the link back leaves the page and opens no room`, async () => {
      const p = await open(game); await p.focus(".gg-back"); await p.keyboard.press("Enter");
      await p.waitForFunction(() => location.pathname === "/", { timeout: 5000 });
    });
    await check(`${game}: Enter on a button presses it once`, async () => {
      const p = await open(game); await p.focus("#mp-create"); await p.keyboard.press("Enter"); await lobby(p); await sleep(300);
      assert(await p.$("#mp-start"), "in the lobby, not in a match");
      await p.focus("#mp-leave"); await p.keyboard.press("Enter"); await p.waitForSelector("#mp-create", { timeout: 3000 }); await sleep(300);
      assert(await p.$("#mp-create"), "back in the menu");
    });
    await check(`${game}: a code with a mistake stays there to be corrected`, async () => {
      const p = await open(game); await p.type("#mp-code", "WAB"); await p.keyboard.press("Enter");
      await p.waitForSelector(".mp-error"); assert.equal(await p.$eval("#mp-code", e => e.value), "WAB"); await sleep(100); assert.equal(await at(p), "mp-code");
      await p.type("#mp-code", "C"); await p.keyboard.press("Enter");
      await p.waitForFunction(() => /No room with that code/.test(document.querySelector(".mp-error")?.textContent), { timeout: 8000 });
      assert.equal(await p.$eval("#mp-code", e => e.value), "WABC");
    });
  }
  assert.deepEqual(errors, []);
} finally { await browser.close(); line.close(); site.close(); }
console.log(fails ? `${fails} failed` : "arcade lobby checks passed"); process.exit(fails ? 1 : 0);
