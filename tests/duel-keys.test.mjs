// The space bar in the duels: it shoots and starts the next round. With the focus on another button it presses that one,
// a button that was only clicked with the mouse does not keep it, and in a live game that is played with a word, a line
// or a sign it never takes the player's turn. Supabase is a stand-in on this computer (harness/duel-room.mjs).
// Usage: node tests/duel-keys.test.mjs
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import puppeteer from "puppeteer-core";
import { build } from "vite";
import { duelRoom, RIVAL } from "./harness/duel-room.mjs";
import { listen } from "./harness/local-game.mjs";

const sleep = ms => new Promise(ok => setTimeout(ok, ms));
const town = await duelRoom();
process.env.VITE_SUPABASE_URL = town.url; process.env.VITE_SUPABASE_PUBLISHABLE_KEY = "test-key";
const outDir = await mkdtemp(join(tmpdir(), "hn-keys-"));
await build({ logLevel: "error", build: { outDir, emptyOutDir: true } });
const TYPES = { html: "text/html", js: "text/javascript", css: "text/css", svg: "image/svg+xml", webp: "image/webp" };
const site = createServer(async (q, r) => {
  const path = decodeURI(q.url.split("?")[0]).replace(/^\/games\/$/, "/index.html");
  try { const data = await readFile(join(outDir, path)); r.writeHead(200, { "content-type": TYPES[path.split(".").pop()] ?? "application/octet-stream" }).end(data); } catch { r.writeHead(404).end(); }
});
const origin = `http://127.0.0.1:${await listen(site)}`;
const browser = await puppeteer.launch({ executablePath: process.env.CHROME ?? "/usr/bin/google-chrome-stable", defaultViewport: { width: 1280, height: 900 }, args: ["--no-sandbox", "--mute-audio"] });
const errors = [];
let fails = 0, p;
const check = async (name, run) => {
  const context = await browser.createBrowserContext();
  p = await context.newPage(); p.on("pageerror", e => errors.push(String(e)));
  await p.evaluateOnNewDocument(() => { delete window.RTCPeerConnection; }); // the rival has no browser
  try { await p.goto(`${origin}/games/`, { waitUntil: "load" }); await run(); console.log("PASS", name); } catch (e) { fails++; console.log("FAIL", name, "-", e.message.split("\n").slice(0, 4).join(" ")); }
  await context.close();
};
const text = selector => p.$eval(selector, e => e.textContent);
const at = () => p.evaluate(() => document.activeElement.id || document.activeElement.className || document.activeElement.tagName);
const muted = () => p.$eval("#sound-toggle", e => e.getAttribute("aria-pressed") === "true");
const full = () => p.evaluate(() => Boolean(document.fullscreenElement));
const nowhere = () => p.evaluate(() => document.activeElement.blur());
const round = () => town.room.round_state.round;
async function tabTo(selector) {
  for (let i = 0; i < 60; i++) { await p.keyboard.press("Tab"); if (await p.evaluate(s => document.activeElement.matches(s), selector)) return; }
  assert.fail(`Tab never reached ${selector}`);
}
async function ash(mode) {
  await p.click('nav [data-page="mode-select"], [data-page="mode-select"]'); await p.waitForSelector(`[data-mode="${mode}"]`);
  await p.evaluate(m => { document.querySelector(`[data-mode="${m}"]`).click(); document.querySelector('[data-ai-difficulty="easy"]').click(); document.querySelector("#start-ai-duel").click(); }, mode);
  await p.waitForSelector("#shot-button");
}
// The player opens a room, the rival joins and is ready, and the first round is dealt.
async function live(mode) {
  await p.click('[data-page="multiplayer"]'); await p.select("#room-mode", mode); await p.click("#create-room");
  await p.waitForSelector("#ready-room:not([disabled])"); await sleep(500);
  town.change({ guest_id: RIVAL, round_state: { ...town.room.round_state, guestReady: true, guestName: "Rival" } });
  await p.waitForFunction(() => /READY/.test(document.querySelectorAll(".slots small")[1].textContent)); await p.click("#ready-room");
  await p.waitForFunction(() => document.querySelector(".page-game"), { timeout: 10000 });
}
// The rival acts, and the host's page decides the round.
const rivalActs = action => town.change({ round_state: { ...town.room.round_state, round: { ...round(), guestAction: { at: new Date().toISOString(), reactionMs: 0, ...action } } } });
const signal = selector => p.waitForSelector(selector, { timeout: 20000 });

try {
  await check("live Word Duel: the space bar is no shot, the word is", async () => {
    await live("word-duel"); await signal("#word-input"); await sleep(100); await nowhere();
    await p.keyboard.press("Space"); await sleep(600);
    assert.equal(round().hostAction, undefined, "a shot without the word");
    await p.type("#word-input", round().word); await p.keyboard.press("Enter"); await sleep(600);
    assert(round().hostAction && !round().hostAction.falseStart, "the word counts");
  });
  for (let n = 1; n <= 3; n++) await check(`live Trail Trace: the trail opens on the bell (${n} of 3)`, async () => {
    await live("trail-trace"); await sleep(Date.parse(round().startAt) - Date.now() + 700);
    assert.match(await text(".trace-heading"), /Start at the left marker/); assert(await p.$("#trail-canvas:not([data-disabled])"), "the canvas takes no line");
  });
  await check("live Trail Trace: the space bar does nothing", async () => {
    await live("trail-trace"); await signal("#trail-canvas:not([data-disabled])"); await sleep(300); await nowhere();
    await p.evaluate(() => { window.redrawn = 0; new MutationObserver(() => redrawn++).observe(document.querySelector("#app"), { childList: true }); });
    await p.keyboard.press("Space"); await sleep(500);
    assert.equal(await p.evaluate(() => redrawn), 0, "the page was redrawn for a shot"); assert.equal(round().hostAction, undefined);
  });
  await check("live Quick Draw: the space bar shoots, not before DRAW!, also with the focus on MUTE", async () => {
    await live("original-quick-draw"); await p.focus("#sound-toggle"); await p.keyboard.press("Space"); await sleep(400);
    assert.equal(round().hostAction, undefined, "nothing before DRAW!"); assert(!await muted());
    await signal('.stage[data-phase="draw"], .duel[data-phase="draw"]'); await sleep(200); await p.focus("#sound-toggle"); await p.keyboard.press("Space"); await sleep(600);
    assert(round().hostAction && !round().hostAction.falseStart, "one shot"); assert(!await muted());
  });
  for (const key of ["Space", "Enter"]) await check(`live signs: ${key} leaves the room after the match`, async () => {
    await live("rock-paper-scissors"); await signal('[data-rps-choice="paper"]:not([disabled])');
    town.change({ round_state: { ...town.room.round_state, round: { ...round(), seriesHostWins: 2 } } });
    await sleep(300); await p.evaluate(() => document.querySelector('[data-rps-choice="paper"]').click()); await sleep(500); rivalActs({ choice: "rock" });
    await signal("#leave-duel"); await tabTo("#leave-duel"); await p.keyboard.press(key); await p.waitForSelector(".page-multiplayer", { timeout: 3000 });
  });
  await check("signs: the space bar throws the sign with the focus, also when it is held for a while", async () => {
    await ash("rock-paper-scissors"); await p.click("#shot-button"); await signal('[data-rps-choice="paper"]:not([disabled])');
    await p.focus('[data-rps-choice="paper"]'); await p.keyboard.down("Space"); await sleep(400); await p.keyboard.up("Space"); await sleep(200);
    assert.match(await text(".rps-choices .rps-card"), /PAPER/);
  });
  const finished = async () => { await ash("rock-paper-scissors"); await p.click("#shot-button"); await signal('[data-rps-choice="paper"]:not([disabled])'); await p.click('[data-rps-choice="paper"]'); await signal(".rps-game #shot-button"); await sleep(500); };
  const number = () => text(".rps-game .eyebrow");
  for (const [id, state] of [["sound-toggle", muted], ["music-toggle", () => p.$eval("#music-toggle", e => e.getAttribute("aria-pressed") === "true")]]) {
    await check(`#${id}: the space bar presses it, presses it again, and starts no round`, async () => {
      await finished(); const before = await number(), was = await state(); await tabTo(`#${id}`);
      for (const now of [!was, was]) { await p.keyboard.press("Space"); await sleep(100); assert.equal(await state(), now); assert.match(await at(), new RegExp(id)); }
      assert.equal(await number(), before);
    });
    for (const key of ["Space", "Enter"]) await check(`#${id}: pressed once while ${key} is held down`, async () => {
      await finished(); const was = await state(); await tabTo(`#${id}`);
      for (let i = 0; i < 4; i++) await p.keyboard.down(key); await p.keyboard.up(key); await sleep(100);
      assert.equal(await state(), !was);
    });
    await check(`#${id}: after a click with the mouse the space bar starts the next round`, async () => {
      await finished(); const before = await number(), was = await state(); await p.click(`#${id}`); assert.equal(await state(), !was);
      await p.keyboard.press("Space"); await sleep(200); assert.equal(await state(), !was); assert.notEqual(await number(), before);
    });
  }
  await check("FULL SCREEN: after a click with the mouse the space bar starts the duel and full screen stays", async () => {
    await ash("rock-paper-scissors"); await p.click("#fullscreen-toggle"); await p.waitForFunction(() => document.fullscreenElement); await sleep(200);
    await p.keyboard.press("Space"); await sleep(500); assert(await full(), "full screen is left"); await p.waitForSelector("[data-rps-choice]", { timeout: 2000 });
  });
  await check("FULL SCREEN: chosen with the keyboard, the space bar presses it both ways", async () => {
    await ash("trail-trace"); await tabTo("#fullscreen-toggle");
    for (const want of [true, false]) { await p.keyboard.press("Space"); await p.waitForFunction(w => Boolean(document.fullscreenElement) === w, { timeout: 3000 }, want); await sleep(200); }
    assert.equal(await text("#shot-button"), "START TRAIL");
  });
  await check("FULL SCREEN: clicked with the mouse and then reached with Tab, the space bar presses it", async () => {
    await ash("trail-trace"); await p.click("#fullscreen-toggle"); await p.waitForFunction(() => document.fullscreenElement);
    await p.keyboard.down("Shift"); await p.keyboard.press("Tab"); await p.keyboard.up("Shift"); await tabTo("#fullscreen-toggle");
    await p.keyboard.press("Space"); await p.waitForFunction(() => !document.fullscreenElement, { timeout: 3000 });
  });
  await check("the space bar opens a page of the menu", async () => {
    await ash("trail-trace"); await tabTo('nav [data-page="how-to"]'); await p.keyboard.press("Space"); await p.waitForSelector(".page-how-to", { timeout: 2000 });
  });
  await check("the space bar presses a button beside the game, such as the settings, and starts nothing", async () => {
    await ash("trail-trace"); const id = await p.evaluate(() => { const b = [...document.querySelectorAll("body > button, body > :not(#app) button")].find(b => b.getClientRects().length && /settings|accessib/i.test(b.id + b.className + b.getAttribute("aria-label"))); b.id ||= "beside"; b.focus(); return b.id; });
    assert.equal(await at(), id); await p.keyboard.press("Space"); await sleep(300);
    assert(await p.evaluate(() => Boolean(document.querySelector("dialog[open]"))), "the settings open"); assert(await p.$(".trace-game #shot-button"), "the trail has not started");
  });
  await check("a held space bar starts one round", async () => {
    await finished(); const n = Number((await number()).match(/ROUND (\d+)/)[1]); await nowhere();
    for (let i = 0; i < 5; i++) { await p.keyboard.down("Space"); await sleep(30); } await sleep(300); await p.keyboard.up("Space");
    assert.equal(Number((await number()).match(/ROUND (\d+)/)[1]), n + 1);
  });
  await check("a held space bar starts the trail and does not scroll the page", async () => {
    await p.setViewport({ width: 900, height: 420 }); await ash("trail-trace"); await nowhere(); await p.evaluate(() => scrollTo(0, 0));
    for (let i = 0; i < 5; i++) { await p.keyboard.down("Space"); await sleep(50); } await p.keyboard.up("Space"); await sleep(400);
    assert.equal(await p.$("#shot-button"), null); assert.equal(await p.evaluate(() => Math.round(scrollY)), 0);
  });
  assert.deepEqual(errors, []);
} finally { await browser.close(); town.close(); site.close(); await rm(outDir, { recursive: true, force: true }); }
console.log(fails ? `${fails} failed` : "duel key checks passed"); process.exit(fails ? 1 : 0);
