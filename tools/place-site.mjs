// After `vite build`: the game moves to /games/ and the gobbagoosh.com project site (site/) takes the root.
import { cpSync, mkdirSync, renameSync, existsSync } from "node:fs";
mkdirSync("dist/games", { recursive: true });
if (existsSync("dist/index.html")) renameSync("dist/index.html", "dist/games/index.html");
cpSync("site", "dist", { recursive: true });
console.log("site placed: / = project site, /games/ = High Noon");
