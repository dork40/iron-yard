// Renders the Open Graph card (1200x630) and PWA icons/screenshots from the live title screen art.
//   node tools/render-brand.mjs [url]   (needs playwright-core; run from a dir that has it, e.g. iron-yard-qa)
import { chromium } from "playwright-core";
import fs from "node:fs";
const url = process.argv[2] || "http://127.0.0.1:5199/";
const out = new URL("../public/", import.meta.url).pathname;
fs.mkdirSync(out + "icons", { recursive: true });
const browser = await chromium.launch({ executablePath: "/usr/bin/google-chrome-stable", headless: true });

async function shot(viewport, file, css, html = "") {
  const page = await browser.newPage({ viewport, deviceScaleFactor: 1 });
  await page.goto(url, { waitUntil: "networkidle" });
  if (css) await page.addStyleTag({ content: css });
  if (html) await page.evaluate(markup => document.body.insertAdjacentHTML("beforeend", markup), html);
  await page.waitForTimeout(400);
  await page.screenshot({ path: out + file });
  await page.close();
}
const hideUi = `.title-menu,.title-hint,.title-top,.title-foot,#clip-dock{display:none!important}`;
await shot({ width: 1200, height: 630 }, "og-image.png", hideUi + `.title-tag{font-size:26px!important;letter-spacing:.04em}`,
  `<div style="position:fixed;left:0;right:0;bottom:34px;text-align:center;font:700 22px/1 ui-monospace,monospace;letter-spacing:.32em;color:#c9a25a;z-index:99">GOBBAGOOSH.COM · PLAY FREE IN YOUR BROWSER</div>`);
await shot({ width: 1080, height: 1920 }, "screenshot-phone.png", "");
await shot({ width: 1920, height: 1080 }, "screenshot-wide.png", "");
// Icons: the brand star badge on the sunset, rendered as plain SVG so it is crisp at any size.
const icon = (size, pad) => `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 512 512"><defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2a1208"/><stop offset=".55" stop-color="#b8412f"/><stop offset=".8" stop-color="#e0662e"/><stop offset="1" stop-color="#f3a35a"/></linearGradient></defs><rect width="512" height="512" fill="url(#s)"/><circle cx="256" cy="330" r="${150 - pad}" fill="#ffcf7a" opacity=".9"/><path d="M0 400 L90 340 L150 360 L220 300 L300 350 L370 320 L430 350 L512 310 V512 H0Z" fill="#0c0907"/><g transform="translate(256 ${236}) scale(${(1 - pad / 200).toFixed(3)})"><polygon points="${Array.from({ length: 10 }, (_, i) => { const r = i % 2 ? 46 : 112; const a = Math.PI / 5 * i - Math.PI / 2; return `${(r * Math.cos(a)).toFixed(1)},${(r * Math.sin(a)).toFixed(1)}`; }).join(" ")}" fill="#0c0907" stroke="#ecdfc8" stroke-width="10" stroke-linejoin="round"/><text y="22" text-anchor="middle" font-family="Rockwell,Roboto Slab,DejaVu Serif,serif" font-weight="800" font-size="58" fill="#ecdfc8">HN</text></g></svg>`;
for (const [file, size, pad] of [["icons/icon-192.png", 192, 0], ["icons/icon-512.png", 512, 0], ["icons/maskable-512.png", 512, 60], ["icons/apple-touch-icon.png", 180, 20]]) {
  const page = await browser.newPage({ viewport: { width: size, height: size } });
  await page.setContent(`<style>html,body{margin:0}</style>${icon(size, pad)}`);
  await page.screenshot({ path: out + file });
  await page.close();
}
await browser.close();
console.log("rendered brand assets to", out);
