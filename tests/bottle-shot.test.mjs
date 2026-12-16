// Bottle Shot hit-registration test (headless Chrome via puppeteer-core).
// Fires real CDP mouse/touch input at live bottles (centre, edges, shoulders, mid-wave and right at wave
// changes) across viewport sizes and DPR 1/2/3, holding each press 0-200 ms like a person does, and checks
// that every shot at a bottle counts as a hit. Also covers the party/tournament round (src/social/minigames.ts)
// through tests/harness/social-bottle.html.
// Usage: npm test  or  node tests/bottle-shot.test.mjs [baseUrl]  (without a URL it starts vite on :5197)
// Env: CHROME=/path/to/chrome, PUPPETEER=module path, SHOTS=dir to save screenshots.
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
const require = createRequire(import.meta.url);
const puppeteer = require(process.env.PUPPETEER ?? "puppeteer-core");
import { spawn } from "node:child_process";
let server;
let base = process.argv[2];
if (!base) { // no URL: start our own dev server
  server = spawn("npx", ["vite", "--port", "5197", "--strictPort", "--host", "127.0.0.1"], { stdio: "ignore", detached: true });
  base = "http://127.0.0.1:5197/";
  for (let i = 0; i < 60; i++) { try { if ((await fetch(base)).ok) break; } catch { /* starting */ } await new Promise(r => setTimeout(r, 500)); }
}
const stopServer = () => { if (server) try { process.kill(-server.pid); } catch { /* gone */ } };
const shotsDir = process.env.SHOTS; if (shotsDir) mkdirSync(shotsDir, { recursive: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const configs = [
  { name: "desktop-1440-dpr1", width: 1440, height: 900, dpr: 1, touch: false },
  { name: "laptop-1280-dpr2", width: 1280, height: 720, dpr: 2, touch: false },
  { name: "tablet-820-dpr2-touch", width: 820, height: 1180, dpr: 2, touch: true },
  { name: "phone-390-dpr3-touch", width: 390, height: 844, dpr: 3, touch: true },
  { name: "phone-360-dpr3-mouse", width: 360, height: 740, dpr: 3, touch: false },
];
// Aim points relative to the bottle's box (0..1): centre, body edges, neck, shoulders.
const aims = [[.5, .55], [.15, .7], [.85, .7], [.5, .12], [.3, .35], [.7, .35], [.5, .92], [.12, .95]];

const browser = await puppeteer.launch({ executablePath: process.env.CHROME ?? "/usr/bin/google-chrome-stable", headless: "new", args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--autoplay-policy=no-user-gesture-required"] });
let failed = 0; const report = [];

async function press(page, cdp, touch, x, y, holdMs) {
  if (touch) {
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y, id: 1, radiusX: 6, radiusY: 6 }] });
    await sleep(holdMs);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  } else {
    await cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
    await cdp.send("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", clickCount: 1 });
    await sleep(holdMs);
    await cdp.send("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", clickCount: 1 });
  }
}

// --- main game (src/main.ts) ---
async function mainGame(cfg) {
  const page = await browser.newPage();
  await page.emulate({ viewport: { width: cfg.width, height: cfg.height, deviceScaleFactor: cfg.dpr, isMobile: cfg.touch, hasTouch: cfg.touch }, userAgent: await browser.userAgent() });
  await page.evaluateOnNewDocument(() => { localStorage.setItem("hn-lang", "en"); localStorage.setItem("high-noon-muted", "true"); localStorage.setItem("hn-intro-seen", "1");
    // Timestamps for the oracle: when the bottles on screen were swapped, and when the press arrived.
    let wave = ""; new MutationObserver(() => { const w = document.querySelector(".bottle-range")?.getAttribute("data-wave") ?? ""; if (w !== wave) { wave = w; window.__swapAt = performance.now(); } }).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ["data-wave"] });
    addEventListener("pointerdown", () => { window.__downAt = performance.now(); }, true); });
  const cdp = await page.createCDPSession();
  await page.goto(base, { waitUntil: "load" });
  await page.waitForSelector("[data-page=mode-select], #mode-select", { timeout: 15000 });
  await page.evaluate(() => document.querySelector("[data-page=mode-select], #mode-select").click());
  await page.waitForSelector('[data-mode="bottle-shot"]', { timeout: 8000 });
  await page.evaluate(() => document.querySelector('[data-mode="bottle-shot"]').click());
  await sleep(300);
  await page.evaluate(() => document.querySelector("#start-ai-duel").click());
  await page.waitForSelector(".bottle-game", { timeout: 8000 });
  await page.evaluate(() => (document.querySelector("#shot-button"))?.click());
  await page.waitForSelector('.bottle-game[data-state="playing"] [data-bottle-id]', { timeout: 8000 });
  let shots = 0, hits = 0, stale = 0; const misses = [];
  const t0 = Date.now();
  while (Date.now() - t0 < 24000 && shots - stale < 40) {
    // pick a live, un-hit bottle; read its box fresh (no stale positions)
    const target = await page.evaluate(() => {
      const list = [...document.querySelectorAll('.bottle-game[data-state="playing"] [data-bottle-id]:not(.is-hit)')].filter(b => !b.closest(".gone"));
      const b = list[Math.floor(Math.random() * list.length)]; if (!b) return undefined;
      const r = b.getBoundingClientRect(); const score = Number(document.querySelector(".stat-score b")?.textContent ?? 0);
      return { swapAt: window.__swapAt, readAt: performance.now(), id: b.getAttribute("data-bottle-id"), kind: [...b.classList].find(c => c.startsWith("bottle-")), x: r.left, y: r.top, w: r.width, h: r.height, score, vw: innerWidth, vh: innerHeight };
    });
    if (!target) { await sleep(60); continue; }
    if (target.y < 0 || target.y + target.h > target.vh) { await page.evaluate(id => document.querySelector(`[data-bottle-id="${id}"]`)?.scrollIntoView({ block: "center" }), target.id); continue; }
    const [ax, ay] = aims[shots % aims.length];
    const x = target.x + target.w * ax, y = target.y + target.h * ay;
    const hold = [0, 40, 90, 140, 200][shots % 5];
    await press(page, cdp, cfg.touch, x, y, hold);
    shots++;
    await sleep(160); // past the trigger cooldown, lets the frame settle
    const after = await page.evaluate(() => ({ score: Number(document.querySelector(".stat-score b")?.textContent ?? 0), swapAt: window.__swapAt, downAt: window.__downAt }));
    // The harness is slow (swiftshader): if the bottle we aimed at had already been off screen for longer than the
    // 220 ms grace window when the press landed, that shot is not a valid test of hit registration; count it apart.
    // Also excluded: a target read in the first 150 ms of a wave (the game deliberately credits the previous
    // wave's bottle there, since no human can aim at a bottle that appeared <150 ms ago).
    const sinceSwap = after.downAt - after.swapAt;
    if (after.swapAt !== target.swapAt ? sinceSwap > 150 : target.readAt - target.swapAt < 150 && sinceSwap < 150) { stale++; continue; }
    const delta = after.score - target.score;
    const expected = target.kind === "bottle-red" ? "neg-hit" : "pos-hit";
    const ok = expected === "pos-hit" ? delta > 0 : delta < 0 && delta !== -10;
    if (ok) hits++; else misses.push({ aim: [ax, ay], hold, delta, kind: target.kind });
    if (shotsDir && shots === 6) await page.screenshot({ path: `${shotsDir}/main-${cfg.name}.png` });
  }
  await page.close();
  return { shots: shots - stale, hits, stale, misses: misses.slice(0, 5) };
}

// --- party/tournament round (src/social/minigames.ts) ---
async function socialGame(cfg) {
  const page = await browser.newPage();
  await page.emulate({ viewport: { width: cfg.width, height: cfg.height, deviceScaleFactor: cfg.dpr, isMobile: cfg.touch, hasTouch: cfg.touch }, userAgent: await browser.userAgent() });
  const cdp = await page.createCDPSession();
  await page.goto(new URL("tests/harness/social-bottle.html", base).href, { waitUntil: "load" });
  await page.waitForSelector(".sg-bottle", { timeout: 10000 });
  let shots = 0, hits = 0, stale = 0; const misses = [];
  const t0 = Date.now();
  while (Date.now() - t0 < 18000 && shots - stale < 30) {
    const target = await page.evaluate(() => {
      const list = [...document.querySelectorAll(".sg-bottle:not(.hit)")];
      const b = list[Math.floor(Math.random() * list.length)]; if (!b) return undefined;
      const r = b.getBoundingClientRect();
      return { swapAt: window.__swapAt, readAt: performance.now(), kind: b.getAttribute("data-kind"), x: r.left, y: r.top, w: r.width, h: r.height, score: Number(document.querySelector(".sg-score")?.textContent?.match(/-?\d+/)?.[0] ?? 0) };
    });
    if (!target) { await sleep(60); continue; }
    const [ax, ay] = aims[shots % aims.length];
    await press(page, cdp, cfg.touch, target.x + target.w * ax, target.y + target.h * ay, [0, 60, 150][shots % 3]);
    shots++;
    await sleep(160);
    const score = await page.evaluate(() => Number(document.querySelector(".sg-score")?.textContent?.match(/-?\d+/)?.[0] ?? 0));
    const timing = await page.evaluate(() => ({ swapAt: window.__swapAt, downAt: window.__downAt }));
    const sinceSwap = timing.downAt - timing.swapAt;
    if (timing.swapAt !== target.swapAt ? sinceSwap > 150 : target.readAt - target.swapAt < 150 && sinceSwap < 150) { stale++; await page.evaluate(() => { window.__sgLastHit = false; }); continue; }
    const delta = score - target.score;
    // a hit marks the bottle and changes the score by the bottle's value (never by the miss penalty on top)
    const ok = target.kind === "red" ? delta < 0 && delta > -20 && await page.evaluate(() => (window).__sgLastHit === true) : delta > 0;
    await page.evaluate(() => { (window).__sgLastHit = false; });
    if (ok) hits++; else misses.push({ aim: [ax, ay], delta, kind: target.kind, sinceSwap: Math.round(sinceSwap), readAfterSwap: Math.round(target.readAt - target.swapAt), swapped: timing.swapAt !== target.swapAt });
    if (shotsDir && shots === 5) await page.screenshot({ path: `${shotsDir}/social-${cfg.name}.png` });
  }
  await page.close();
  return { shots: shots - stale, hits, stale, misses: misses.slice(0, 5) };
}

for (const cfg of configs) {
  for (const [label, fn] of [["main", mainGame], ["social", socialGame]]) {
    if (process.env.ONLY && process.env.ONLY !== label) continue;
    let r;
    try { r = await fn(cfg); } catch (e) { r = { shots: 0, hits: 0, error: String(e.message ?? e) }; }
    const pass = !r.error && r.shots >= 10 && r.hits === r.shots;
    if (!pass) failed++;
    report.push(`${pass ? "PASS" : "FAIL"} ${label.padEnd(6)} ${cfg.name.padEnd(24)} ${r.hits}/${r.shots} hits${r.stale ? ` (${r.stale} stale-aim shots excluded)` : ""}${r.error ? " ERROR " + r.error : ""}${r.misses?.length ? " lost: " + JSON.stringify(r.misses) : ""}`);
    console.log(report.at(-1));
  }
}
await browser.close();
stopServer();
console.log(failed ? `\n${failed} configuration(s) lost hits` : "\nall shots at bottles registered");
process.exit(failed ? 1 : 0);
