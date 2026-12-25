import { createHash } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { defineConfig, type Plugin } from "vite";

const sha = (data: Buffer) => createHash("sha1").update(data).digest("hex").slice(0, 10);
// The music and the 3D files the game loads, not the other formats that came with the characters.
const isMedia = (file: string) => /^(audio|models|textures|characters\/Models\/GLB format)\//.test(file);

// Writes the version and every built file (including the lazy Iron Yard chunk) into sw.js, so the whole
// game is playable offline after one visit and every new build reaches players who have it installed.
// Models, textures and music get the hash of their content there, so a changed one replaces the copy a player has.
function offlineFiles(): Plugin {
  return {
    name: "hn-offline-files",
    apply: "build",
    writeBundle({ dir }, bundle) {
      const files = Object.keys(bundle).map(name => name === "index.html" ? "/games/index.html" : `/${name}`).sort();
      const sw = join(dir!, "sw.js"), source = readFileSync(sw, "utf8"), blank = '{ version: "dev", files: [], media: {} }';
      const built = (readdirSync(dir!, { recursive: true }) as string[]).map(file => file.replaceAll("\\", "/"));
      // A picture that is there as WebP as well is only used as WebP, sw.js replaces the other one.
      const webp = (file: string) => file.replace(/\.(png|jpg)$/, ".webp"), old = (file: string) => webp(file) !== file && built.includes(webp(file));
      const media = Object.fromEntries(built.filter(file => isMedia(file) && /\.\w+$/.test(file) && !old(file)).sort()
        .map(file => [encodeURI(`/${file}`), sha(readFileSync(join(dir!, file)))]));
      const version = createHash("sha1").update(files.join()).update(JSON.stringify(media)).update(source).update(readFileSync(join(dir!, "index.html"))).digest("hex").slice(0, 10);
      if (!source.includes(blank)) this.error("public/sw.js has no place for the version");
      writeFileSync(sw, source.replace(blank, JSON.stringify({ version, files, media })));
    },
  };
}

export default defineConfig({
  plugins: [offlineFiles()],
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes("node_modules/three")) return "three";
          return undefined;
        },
      },
    },
  },
});
