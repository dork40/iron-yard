// After `vite build`: the game moves to /games/ and the gobbagoosh.com project site (site/) takes the root.
// main.js / styles.css get a content hash in their URL: Cloudflare tells browsers to keep JS/CSS for
// 4 hours, so without it visitors keep seeing the old site after a deploy.
import { cpSync, mkdirSync, renameSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
mkdirSync("dist/games", { recursive: true });
if (existsSync("dist/index.html")) renameSync("dist/index.html", "dist/games/index.html");
cpSync("site", "dist", { recursive: true });
const v = f => createHash("sha1").update(readFileSync(`dist/${f}`)).digest("hex").slice(0, 10);
let html = readFileSync("dist/index.html", "utf8");
for (const f of ["main.js", "styles.css"]) html = html.replace(`"${f}"`, `"${f}?v=${v(f)}"`);
writeFileSync("dist/index.html", html);

// /p/<id>/ share pages: each carries its own title, text and preview image for Discord, iMessage
// and the rest, then sends people on to the project on the home page.
const src = readFileSync("site/main.js", "utf8");
const P = new Function(`${src.slice(src.indexOf("const P = "), src.indexOf("];\n") + 2)} return P;`)();
const esc = s => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
for (const p of P) {
  if (!existsSync(`site/og/${p.id}.jpg`)) continue;
  const url = `https://gobbagoosh.com/p/${p.id}/`, title = `${p.name} · ${p.sub}`, to = p.cat === "game" && p.play ? p.play : `/#${p.id}`;
  mkdirSync(`dist/p/${p.id}`, { recursive: true });
  writeFileSync(`dist/p/${p.id}/index.html`, `<!doctype html><html lang="en"><head><meta charset="utf-8">
<title>${esc(title)} — gobbagoosh</title>
<meta name="description" content="${esc(p.line)}">
<meta property="og:type" content="website"><meta property="og:site_name" content="gobbagoosh">
<meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(p.line)}">
<meta property="og:url" content="${url}"><meta property="og:image" content="https://gobbagoosh.com/og/${p.id}.jpg?v=${v(`og/${p.id}.jpg`)}">
<meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image"><meta name="theme-color" content="#0c0b0a">
<link rel="canonical" href="${url}"><meta http-equiv="refresh" content="0; url=${to}">
<script>location.replace(${JSON.stringify(to)})</script></head>
<body style="background:#0c0b0a;color:#ece8df;font:16px system-ui;padding:40px"><a style="color:#ffb27a" href="${to}">${esc(p.name)}</a></body></html>
`);
}

// Arcade games (site/arcade/<id>/): same cache problem, so stamp kit.js/kit.css/game.js with content hashes.
import { readdirSync } from "node:fs";
if (existsSync("dist/arcade")) {
  const kv = v("arcade/kit.js"), cv = v("arcade/kit.css");
  for (const id of readdirSync("dist/arcade", { withFileTypes: true }).filter(d => d.isDirectory() && existsSync(`dist/arcade/${d.name}/game.js`)).map(d => d.name)) {
    const g = `dist/arcade/${id}/game.js`;
    // shared multiplayer modules (arcade/mp/) too; game.js is then hashed after rewriting so a change in any import busts it
    const src = readFileSync(g, "utf8").replace(`'../kit.js'`, `'../kit.js?v=${kv}'`).replace(/'\.\.\/mp\/([\w-]+\.js)'/g, (_m, f) => `'../mp/${f}?v=${v(`arcade/mp/${f}`)}'`);
    writeFileSync(g, src);
    const gv = createHash("sha256").update(src).digest("hex").slice(0, 10);
    const h = `dist/arcade/${id}/index.html`;
    writeFileSync(h, readFileSync(h, "utf8").replace(`"game.js"`, `"game.js?v=${gv}"`).replace(`"../kit.css"`, `"../kit.css?v=${cv}"`).replace(`"../mp/mp.css"`, `"../mp/mp.css?v=${existsSync("dist/arcade/mp/mp.css") ? v("arcade/mp/mp.css") : ""}"`));
  }
}
console.log("site placed: / = project site, /games/ = High Noon");
