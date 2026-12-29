// Iron Yard: the mouse in a match. The browser reports late that it was released or captured; that neither pauses a new
// match nor takes the cursor from a menu. Esc pauses, with the mouse captured or not, RESUME captures it again, and when
// the browser refuses that because the player hadn't pressed anything for a while, the next key gets the mouse back.
// Usage: node tests/mouse.test.mjs, with FIREFOX=/path/to/firefox in Firefox (needs a display for WebGL, e.g. xvfb-run)
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import puppeteer from "puppeteer-core";
import { build } from "vite";

const outDir = await mkdtemp(join(tmpdir(), "iy-mouse-"));
await build({ logLevel: "error", define: { "import.meta.env.DEV": "true" }, build: { outDir, emptyOutDir: true } }); // DEV: with window.__iy
const TYPES = { html: "text/html", js: "text/javascript", css: "text/css", svg: "image/svg+xml", webp: "image/webp" };
const server = createServer(async (q, r) => {
  const path = decodeURI(q.url.split("?")[0]).replace(/^\/games\/$/, "/index.html");
  try { const data = await readFile(join(outDir, path)); r.writeHead(200, { "content-type": TYPES[path.split(".").pop()] ?? "application/octet-stream" }).end(data); } catch { r.writeHead(404).end(); }
}).listen(0, "127.0.0.1");
await new Promise(ok => server.once("listening", ok));

const sleep = ms => new Promise(ok => setTimeout(ok, ms));
const firefox = process.env.FIREFOX, defaultViewport = { width: 640, height: 360 };
// force-enabled: when a slow computer takes too long to answer Firefox's look at the graphics, it does without WebGL otherwise
const browser = await puppeteer.launch(firefox
  ? { browser: "firefox", executablePath: firefox, defaultViewport, extraPrefsFirefox: { "webgl.force-enabled": true }, args: ["--remote-allow-system-access"], env: { ...process.env, MOZ_REMOTE_ALLOW_SYSTEM_ACCESS: "1", LIBGL_ALWAYS_SOFTWARE: "1" } }
  : { executablePath: process.env.CHROME ?? "/usr/bin/google-chrome-stable", defaultViewport, args: ["--no-sandbox", "--mute-audio", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
try {
  const page = await browser.newPage(), errors = []; page.on("pageerror", e => errors.push(String(e)));
  await page.goto(`http://127.0.0.1:${server.address().port}/games/`, { waitUntil: "load" });
  await page.evaluate(() => localStorage.setItem("iron-yard-options-v2", JSON.stringify({ map: "sandstone", teamSize: 1, length: "short" })));
  await page.waitForSelector("#home-iron-yard"); await page.evaluate(() => document.querySelector("#home-iron-yard").click());
  await page.waitForSelector("#iy-play", { timeout: 60000 }).catch(async () => assert.fail(`the Iron Yard menu doesn't open, on the screen: ${await page.evaluate(() => document.body.innerText)}`));
  const paused = () => page.evaluate(() => !document.querySelector("#iy-pause").hidden);
  const buying = () => page.evaluate(() => !document.querySelector("#iy-buy").hidden);
  const held = () => page.evaluate(() => !!document.pointerLockElement);
  const holds = what => page.waitForFunction(() => document.pointerLockElement && document.querySelector("#iy-pause").hidden, { timeout: 10000 }).catch(() => assert.fail(`the mouse isn't captured ${what}`));
  const thrice = code => page.evaluate(code => { for (let i = 0; i < 3; i++) document.dispatchEvent(new KeyboardEvent("keydown", { code })); }, code); // before the browser answers once
  // The player's own Esc never reaches the page while the mouse is captured, the browser just releases it. Firefox can be
  // given such a key from the inside; in Chrome the page releases the mouse without the game knowing, which looks the same.
  const esc = async () => {
    if (!firefox) return page.evaluate(() => document.exitPointerLock());
    const { result: { contexts: [{ context }] } } = await browser.connection.send("browsingContext.getTree", { "moz:scope": "chrome" });
    const { result } = await browser.connection.send("script.evaluate", { target: { context }, awaitPromise: false, expression: `{
      const keys = Cc["@mozilla.org/text-input-processor;1"].createInstance(Ci.nsITextInputProcessor), key = new KeyboardEvent("", { key: "Escape", code: "Escape", keyCode: 27 });
      keys.beginInputTransactionForTests(window); keys.keydown(key); keys.keyup(key); }` });
    assert.equal(result.type, "success", JSON.stringify(result));
  };

  await page.click("#iy-play");
  await page.waitForFunction(() => !document.querySelector("#iy-hud").hidden, { timeout: 60000 });
  await page.evaluate(() => { __iy.god(); });
  await sleep(1000); if (await paused()) await page.click("#iy-resume"); else if (!await held()) await page.mouse.click(320, 180);
  await holds("in a match");

  for (let i = 0; i < 3; i++) {
    await page.evaluate(() => { document.querySelector("#iy-quit").click(); document.querySelector("#iy-play").click(); }); await sleep(1000);
    assert.equal(await paused(), false, "leaving a match and starting the next one at once doesn't pause the new one");
    if (!await held()) await page.keyboard.press("KeyR"); // Firefox ESR wants a key first
    await holds("in the new match");
  }

  // the game closes the buy menu when the round begins after 8 s: not in the middle of what follows
  await page.evaluate(() => { __iy.god(); __iy.skipFreeze(); }); await page.waitForFunction(() => __iy.state.phase === "live", { timeout: 10000 });
  await thrice("KeyB"); await sleep(1000); // open, closed, open again
  assert(await buying()); assert.equal(await held(), false, "the buy menu has a cursor, however fast it was opened again");
  await page.keyboard.press("KeyB"); await holds("after the buy menu");
  await thrice("KeyP"); await sleep(1000);
  assert(await paused()); assert.equal(await held(), false, "the pause menu has a cursor, however fast it was opened again");
  await page.click("#iy-resume"); await holds("after RESUME");

  await esc(); await sleep(1000);
  assert(await paused(), "the match is paused when the player takes the mouse back"); assert.equal(await held(), false);
  await page.click("#iy-resume"); await holds("after Esc and RESUME");

  // Firefox ESR captures the mouse only within 5 s of a key or click, and Esc is none. Every browser is as strict here.
  await page.evaluate(() => {
    const ask = Element.prototype.requestPointerLock; window.idle = false;
    addEventListener("keydown", e => { if (e.isTrusted && e.code !== "Escape") window.idle = false; }, true);
    Element.prototype.requestPointerLock = function (options) { return window.idle ? Promise.reject(new DOMException("not after a key or click", "NotAllowedError")) : ask.call(this, options); };
  });
  await page.keyboard.press("KeyB"); await sleep(500); assert(await buying()); assert.equal(await held(), false);
  await page.evaluate(() => { window.idle = true; }); await page.keyboard.press("Escape"); await sleep(500);
  assert.equal(await buying(), false, "Esc closes the buy menu"); assert.equal(await paused(), false); assert.equal(await held(), false);
  await page.keyboard.press("Escape"); await sleep(500); // reaches the page now, the browser has no mouse to release
  assert(await paused(), "Esc pauses the match without the mouse being captured, too");
  await page.keyboard.press("Escape"); await sleep(500); assert(await paused(), "another Esc leaves the pause menu open");
  await page.keyboard.press("KeyP"); await holds("after a pause without it");
  await page.keyboard.press("KeyB"); await sleep(500);
  await page.evaluate(() => { window.idle = true; }); await page.keyboard.press("Escape"); await sleep(500);
  assert.equal(await buying(), false); assert.equal(await paused(), false, "one Esc closes the buy menu and doesn't pause as well");
  await page.keyboard.press("KeyW"); await holds("with the next key, after the browser had refused it");
  await page.evaluate(() => { __iy.resetBuyTime(); }); // the buy window may have closed by now
  await page.keyboard.press("KeyB"); await sleep(500);
  await page.evaluate(() => { window.idle = true; }); await page.keyboard.press("Escape"); await sleep(500); await page.keyboard.press("KeyB"); await sleep(1000);
  assert(await buying()); assert.equal(await held(), false, "the next key opens the buy menu again: it has a cursor");
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  server.close();
  await rm(outDir, { recursive: true, force: true });
}
console.log("mouse checks passed");
