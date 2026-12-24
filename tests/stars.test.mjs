// The star counts on the project site follow GitHub without a reload: up, down, to zero, new order, and when
// GitHub says "too many requests". GitHub is replaced here, and the page's clock runs 200 times faster.
// Usage: node tests/stars.test.mjs
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import puppeteer from "puppeteer-core";

const TYPES = { html: "text/html", js: "text/javascript", css: "text/css" };
const server = createServer(async (q, r) => {
  const path = q.url.split("?")[0].replace(/\/$/, "/index.html");
  try {
    const data = await readFile(`site${path}`);
    r.writeHead(200, { "content-type": TYPES[path.split(".").pop()] || "application/octet-stream" }).end(data);
  } catch { r.writeHead(404).end(); }
}).listen(0, "127.0.0.1");
await new Promise(ok => server.once("listening", ok));

const browser = await puppeteer.launch({ executablePath: process.env.CHROME || "/usr/bin/google-chrome-stable", args: ["--no-sandbox"] });
const page = await browser.newPage();
const errors = [];
page.on("pageerror", e => errors.push(e.message));
let counts = { "dork40/mural": 2, "dork40/wire": 5 }, limited = 0, asked = 0;
await page.setRequestInterception(true);
page.on("request", q => {
  if (!q.url().startsWith("https://api.github.com/")) return q.continue();
  asked++;
  const headers = { "access-control-allow-origin": "*", "access-control-expose-headers": "x-ratelimit-reset", "x-ratelimit-reset": String(limited) };
  if (limited) return q.respond({ status: 403, headers, body: "{}" });
  q.respond({ status: 200, headers, contentType: "application/json", body: JSON.stringify(Object.entries(counts).map(([full_name, stargazers_count]) => ({ full_name, stargazers_count }))) });
});
await page.evaluateOnNewDocument(() => {
  const start = Date.now(), real = Date.now.bind(Date), later = window.setTimeout.bind(window);
  Date.now = () => start + (real() - start) * 200;
  window.setTimeout = (f, ms, ...a) => later(f, ms >= 1000 ? ms / 200 : ms, ...a);
});
await page.goto(`http://127.0.0.1:${server.address().port}/`);
const star = repo => page.$eval(`.star[data-repo="${repo}"]`, e => e.textContent);
const first = () => page.$eval(".row", e => e.dataset.id);
const until = async (what, f) => {
  for (let i = 0; i < 60; i++) { if (await f()) return; await new Promise(ok => setTimeout(ok, 50)); }
  assert.fail(what);
};

await until("the first numbers show", async () => await star("dork40/wire") === "★ 5" && await star("dork40/mural") === "★ 2");
const top = await first();
await page.$eval(".row", e => { e.dataset.same = "1"; });
counts = { ...counts, "dork40/wire": 6 };
await until("a new star shows without a reload", async () => await star("dork40/wire") === "★ 6");
assert(await page.$eval(".row", e => e.dataset.same === "1"), "with the same order the rows aren't built again");
counts = { ...counts, "dork40/wire": 1 };
await until("a removed star shows, and the order follows", async () => await star("dork40/wire") === "★ 1" && await first() !== top);

await page.click('.row:has(.star[data-repo="dork40/wire"])');
counts = { ...counts, "dork40/wire": 3 };
await until("the open project follows too", async () => await page.$eval("#sheet-star", e => e.textContent) === "★ 3");
counts = { ...counts, "dork40/wire": 0 };
await until("the last star can go away", async () => await star("dork40/wire") === "" && await page.$eval("#sheet-star", e => e.textContent) === "");

limited = Math.floor(await page.evaluate(() => Date.now()) / 1000) + 600; // 3 s here
counts = { ...counts, "dork40/wire": 9 };
await new Promise(ok => setTimeout(ok, 800));
const before = asked;
await new Promise(ok => setTimeout(ok, 1000));
assert.equal(asked, before, "told to wait, it waits");
assert.equal(await star("dork40/mural"), "★ 2", "and keeps the last numbers");
limited = 0;
await until("afterwards it goes on", async () => await star("dork40/wire") === "★ 9");
assert.deepEqual(errors, []);
await browser.close();
server.close();
console.log("star checks passed");
