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
console.log("site placed: / = project site, /games/ = High Noon");
