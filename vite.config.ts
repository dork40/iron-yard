import { defineConfig, type Plugin } from "vite";

// Emits /precache-manifest.json listing every built JS/CSS chunk (including the lazy Iron Yard
// chunk) so the service worker can make the whole game playable offline after one visit.
function precacheManifest(): Plugin {
  return {
    name: "hn-precache-manifest",
    apply: "build",
    generateBundle(_options, bundle) {
      const files = Object.keys(bundle).filter(name => /\.(js|css|html|png|svg|webmanifest)$/.test(name)).map(name => name === "index.html" ? "/games/index.html" : `/${name}`);
      const version = Object.keys(bundle).filter(name => name.startsWith("assets/")).sort().join("|");
      let hash = 0; for (const char of version) hash = (hash * 31 + char.charCodeAt(0)) | 0;
      this.emitFile({ type: "asset", fileName: "precache-manifest.json", source: JSON.stringify({ version: (hash >>> 0).toString(36), files }) });
    },
  };
}

export default defineConfig({
  plugins: [precacheManifest()],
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
