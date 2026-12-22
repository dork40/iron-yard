// gobbagoosh.com site checks (no browser): fonts are self-hosted and preloaded, every list thumbnail has a
// small 640w version, and vercel.json gives hashed /assets/ and /fonts/ a long immutable cache.
// Usage: node tests/site.test.mjs
import { readFileSync, existsSync, statSync } from "node:fs";
import assert from "node:assert/strict";

const html = readFileSync("site/index.html", "utf8");
const css = readFileSync("site/styles.css", "utf8");
const js = readFileSync("site/main.js", "utf8");

assert(!/fonts\.googleapis\.com|fonts\.gstatic\.com/.test(html + css), "no render-blocking Google Fonts request");
const faces = [...css.matchAll(/@font-face\s*\{([^}]*)\}/g)].map(m => m[1]);
assert(faces.length >= 4, "font faces declared");
for (const f of faces) {
  assert(/font-display:\s*swap/.test(f), "font-display: swap");
  const file = f.match(/url\(([^)]+)\)/)[1];
  assert(existsSync(`site/${file}`), `font file ${file} exists`);
}
for (const m of html.matchAll(/<link rel="preload" href="([^"]+)" as="font"[^>]*>/g)) {
  assert(m[0].includes("crossorigin"), "font preloads need crossorigin or they are fetched twice");
  assert(existsSync(`site/${m[1]}`), `preloaded ${m[1]} exists`);
}

const P = new Function(`${js.slice(js.indexOf("const P = "), js.indexOf("];\n") + 2)} return P;`)();
for (const p of P.filter(p => p.shots)) {
  const small = `site/img/t/${p.shots[0]}.webp`, big = `site/img/${p.shots[0]}.webp`;
  assert(existsSync(small), `${small} exists`);
  assert(statSync(small).size < statSync(big).size, `${small} is smaller than the original`);
}
for (const p of P) for (const x of p.shots || []) assert(existsSync(`site/img/${x}.webp`), `${p.id}: site/img/${x}.webp exists`);
assert(js.includes('srcset="img/t/${p.shots[0]}.webp 640w'), "list thumbnails use the small version via srcset");

const vercel = JSON.parse(readFileSync("vercel.json", "utf8"));
const rule = src => vercel.headers.find(h => h.source === src)?.headers.find(h => h.key === "Cache-Control")?.value ?? "";
assert(rule("/assets/(.*)").includes("immutable"), "hashed build assets are immutable");
assert(rule("/fonts/(.*)").includes("immutable"), "fonts are immutable");
assert(rule("/sw.js") === "no-cache", "service worker always revalidates");
console.log("site checks passed");
