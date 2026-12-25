// The music (src/audio/music.ts) is 1.5 MB: nobody who has it switched off downloads it, and it starts when they switch
// it on. Usage: node tests/music.test.mjs
import { build } from "esbuild";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import puppeteer from "puppeteer-core";

const { outputFiles: [bundle] } = await build({ bundle: true, format: "esm", write: false, define: { "import.meta.env.BASE_URL": '"/"' }, stdin: { resolveDir: "src/audio", loader: "ts", contents: `
  export { setMusic, startAudio, sting } from "./music"; export { setAudio, toggleMusic } from "./mixer";` } });
let asked = [];
const server = createServer(async (q, r) => {
  if (q.url === "/") return r.writeHead(200, { "content-type": "text/html" }).end("<!doctype html>");
  if (q.url === "/music.js") return r.writeHead(200, { "content-type": "text/javascript" }).end(bundle.text);
  if (q.url.startsWith("/audio/")) asked.push(q.url.slice(7, -4));
  try { r.end(await readFile(`public${q.url}`)); } catch { r.writeHead(404).end(); }
}).listen(0, "127.0.0.1");
await new Promise(ok => server.once("listening", ok));
const browser = await puppeteer.launch({ executablePath: process.env.CHROME ?? "/usr/bin/google-chrome-stable", args: ["--no-sandbox", "--mute-audio", "--autoplay-policy=no-user-gesture-required"] });
const sleep = ms => new Promise(ok => setTimeout(ok, ms));
const ALL = ["defeat", "duel", "menu", "title", "victory"];

// a player with these settings at the title screen
async function visit(settings) {
  asked = [];
  const page = await browser.newPage();
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  await page.evaluate(async settings => {
    localStorage.clear(); localStorage.setItem("hn-audio", JSON.stringify({ v: 3, ...settings }));
    window.playing = []; // pieces of music that were started, by length; the wind is a loop of 2 seconds
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...a) { if (this.buffer.duration > 2.1) playing.push(this.loop); return start.apply(this, a); };
    window.m = await import("/music.js"); m.setMusic("title"); m.startAudio();
  }, settings);
  return page;
}
const playing = page => page.evaluate(() => playing.length);
const starts = (page, n) => page.waitForFunction(n => playing.length >= n, { timeout: 15000 }, n);

try {
  const on = await visit({});
  await starts(on, 1);
  assert.deepEqual(asked.toSorted(), ALL, "with music everything is there for the next screen");
  await on.close();

  for (const [what, off, back] of [["music off", { musicOff: true }, { musicOff: false }], ["everything muted", { muted: true }, { muted: false }], ["volume at 0", { music: 0 }, { music: .3 }]]) {
    const page = await visit(off);
    await page.evaluate(() => { m.setMusic("menu"); m.sting("victory"); m.setMusic("menu"); m.startAudio(); });
    await sleep(700);
    assert.deepEqual(asked, [], `${what}: nothing is downloaded`);
    await page.evaluate(back => m.setAudio(back), back);
    await starts(page, 1);
    assert(asked.includes("menu"), `${what}: the music of this screen comes when it is switched on`);
    await page.evaluate(() => { m.toggleMusic(); m.toggleMusic(); });
    await sleep(500);
    assert.equal(await playing(page), 1, `${what}: and plays once, without the jingle from before`);
    await page.close();
  }
} finally {
  await browser.close();
  server.close();
}
console.log("music checks passed");
