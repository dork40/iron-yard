import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { defineConfig, type Plugin } from "vite";

// Writes the version and every built file (including the lazy Iron Yard chunk) into sw.js, so the whole
// game is playable offline after one visit and every new build reaches players who have it installed.
function offlineFiles(): Plugin {
  return {
    name: "hn-offline-files",
    apply: "build",
    writeBundle({ dir }, bundle) {
      const files = Object.keys(bundle).map(name => name === "index.html" ? "/games/index.html" : `/${name}`).sort();
      const sw = join(dir!, "sw.js"), source = readFileSync(sw, "utf8"), blank = '{ version: "dev", files: [] }';
      const version = createHash("sha1").update(files.join()).update(source).update(readFileSync(join(dir!, "index.html"))).digest("hex").slice(0, 10);
      if (!source.includes(blank)) this.error("public/sw.js has no place for the version");
      writeFileSync(sw, source.replace(blank, JSON.stringify({ version, files })));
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
