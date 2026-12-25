// Iron Yard: a paused match stands still, the clock too, and goes on properly afterwards. It pauses by itself when another
// tab or app is in front and when the graphics driver restarts and takes the 3D picture away.
// Usage: node tests/pause.test.mjs
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import puppeteer from "puppeteer-core";
import { build } from "vite";

const outDir = await mkdtemp(join(tmpdir(), "iy-pause-"));
await build({ logLevel: "error", define: { "import.meta.env.DEV": "true" }, build: { outDir, emptyOutDir: true } }); // DEV: with window.__iy
const TYPES = { html: "text/html", js: "text/javascript", css: "text/css", svg: "image/svg+xml", webp: "image/webp" };
const server = createServer(async (q, r) => {
  const path = decodeURI(q.url.split("?")[0]).replace(/^\/games\/$/, "/index.html");
  try { const data = await readFile(join(outDir, path)); r.writeHead(200, { "content-type": TYPES[path.split(".").pop()] ?? "application/octet-stream" }).end(data); } catch { r.writeHead(404).end(); }
}).listen(0, "127.0.0.1");
await new Promise(ok => server.once("listening", ok));

const sleep = ms => new Promise(ok => setTimeout(ok, ms));
const browser = await puppeteer.launch({ executablePath: process.env.CHROME ?? "/usr/bin/google-chrome-stable", defaultViewport: { width: 640, height: 360 }, args: ["--no-sandbox", "--mute-audio", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
try {
  const page = await browser.newPage(), errors = []; page.on("pageerror", e => errors.push(String(e)));
  await page.goto(`http://127.0.0.1:${server.address().port}/games/`, { waitUntil: "load" });
  await page.evaluate(() => localStorage.setItem("iron-yard-options-v2", JSON.stringify({ map: "sandstone", teamSize: 1 })));
  await page.waitForSelector("#home-iron-yard"); await page.evaluate(() => document.querySelector("#home-iron-yard").click());
  await page.waitForSelector("#iy-play", { timeout: 20000 });
  const key = code => page.evaluate(code => document.dispatchEvent(new KeyboardEvent("keydown", { code })), code);
  // a few pictures later; one can take a third of a second without a graphics card
  const drawn = () => page.evaluate(() => new Promise(ok => { const t = performance.now(); let n = 0; const next = () => ++n > 3 && performance.now() - t > 150 ? ok() : requestAnimationFrame(next); next(); }));
  const seconds = () => page.evaluate(() => { const [m, s] = document.querySelector("#iy-time").textContent.match(/\d+/g).map(Number); return m * 60 + s; });
  const paused = () => page.evaluate(() => !document.querySelector("#iy-pause").hidden);
  const note = where => page.evaluate(where => document.querySelector(`${where} [role=alert]`)?.innerText ?? "", where);
  const bots = () => page.evaluate(() => JSON.stringify(__iy.state.bots));
  const picture = on => page.evaluate(on => {
    const gl = document.querySelector("#iy-canvas canvas").getContext("webgl2"); window.lose ??= gl.getExtension("WEBGL_lose_context");
    if (on) lose.restoreContext(); else lose.loseContext();
  }, on);
  // The seconds of the round that go by during a pause. What was really played in between doesn't count: on a slow
  // computer the first pictures afterwards take seconds.
  await page.evaluate(() => { let since; window.pausedFor = 0; const panel = document.querySelector("#iy-pause");
    new MutationObserver(() => { if (!panel.hidden) since ??= performance.now(); else if (since) { pausedFor += performance.now() - since; since = undefined; } }).observe(panel, { attributeFilter: ["hidden"] }); });
  const played = () => page.evaluate(() => (performance.now() - pausedFor) / 1000);
  const passes = async during => { await drawn(); const before = await seconds(), from = await played(); await during(); await drawn(); const to = await played(); return Math.round(before - await seconds() - (to - from)); };

  // the menu without a picture
  await drawn(); await picture(false); await sleep(300);
  assert.match(await note("#iy-menu"), /graphics driver/, "the menu says why there is no picture");
  await picture(true); await sleep(300);
  assert.equal(await note("#iy-menu"), "", "and stops saying so when it is back");

  await page.evaluate(() => document.querySelector("#iy-play").click());
  await page.waitForFunction(() => !document.querySelector("#iy-hud").hidden, { timeout: 30000 });
  await page.evaluate(() => { __iy.god(); __iy.skipFreeze(); }); await page.waitForFunction(() => __iy.state.phase === "live", { timeout: 10000 });
  if (await paused()) await key("KeyP"); // no mouse to capture here

  let lost = await passes(async () => { await key("KeyP"); assert(await paused()); await sleep(9000); await key("KeyP"); });
  assert(lost <= 3, `the round goes on after a pause of 9 s, ${lost} s of it are gone`);
  assert.equal(await paused(), false);

  // everything that is timed still works after the pause
  const full = await page.evaluate(() => Number(document.querySelector("#iy-ammo").textContent));
  await page.evaluate(() => __iy.fire(true)); await page.waitForFunction(full => Number(document.querySelector("#iy-ammo").textContent) < full, { timeout: 8000 }, full);
  await page.evaluate(() => { __iy.fire(false); __iy.give("he"); __iy.throwNade("he"); });
  await page.waitForFunction(() => __iy.nadeLog.length === 1, { timeout: 20000 });

  lost = await passes(async () => { const other = await browser.newPage(); await other.bringToFront(); await sleep(9000); await other.close(); await page.bringToFront(); await sleep(300); assert(await paused(), "paused while another tab was in front"); await key("KeyP"); });
  assert(lost <= 3, `the round waits for a player who is in another tab, ${lost} s of it are gone`);

  lost = await passes(async () => {
    await picture(false); await sleep(500);
    assert(await paused(), "no picture: the match is paused");
    assert.match(await note("#iy-pause"), /graphics driver/, "and says why");
    const before = await bots();
    await page.evaluate(() => document.querySelector("#iy-resume").click()); await key("KeyP"); await sleep(8000);
    assert(await paused(), "it can't go on without a picture"); assert.equal(await bots(), before, "nobody moves meanwhile");
    await picture(true); await sleep(500);
    assert(await paused(), "the player says when to go on"); assert.equal(await note("#iy-pause"), "");
    await page.evaluate(() => document.querySelector("#iy-resume").click()); assert.equal(await paused(), false);
  });
  assert(lost <= 3, `the round waits for the picture, ${lost} s of it are gone`);

  // the picture that comes back is the one that went
  await key("KeyP"); await drawn(); const before = await page.screenshot();
  await picture(false); await sleep(300); assert.notDeepEqual(await page.screenshot(), before);
  await picture(true); await sleep(300); await drawn(); await page.evaluate(() => document.activeElement?.blur());
  assert(Buffer.compare(await page.screenshot(), before) === 0, "the picture is complete again");

  // a new match after leaving a paused one
  await page.evaluate(() => { document.querySelector("#iy-quit").click(); document.querySelector("#iy-play").click(); }); await drawn();
  assert.equal(await page.evaluate(() => __iy.state.phase), "freeze");
  await page.waitForFunction(() => __iy.state.phase === "live", { timeout: 20000 }); // its clock runs
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  server.close();
  await rm(outDir, { recursive: true, force: true });
}
console.log("pause checks passed");
