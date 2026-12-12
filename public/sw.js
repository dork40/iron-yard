// High Noon Showdown service worker: precaches the app shell and every built chunk (listed in
// /precache-manifest.json) so duels vs Ash and Iron Yard vs bots work offline. Large 3D assets
// (models, textures, characters) are cached on first use.
const shell = ["/games/", "/games/index.html", "/manifest.webmanifest", "/icon.svg", "/favicon.svg", "/icons/icon-192.png", "/icons/icon-512.png", "/icons/maskable-512.png", "/og-image.png"];
const runtimeCache = "hn-runtime-v1";

async function manifest() {
  try { const response = await fetch("/precache-manifest.json", { cache: "no-store" }); if (response.ok) return await response.json(); } catch { /* dev or offline */ }
  return { version: "dev", files: [] };
}

self.addEventListener("install", event => event.waitUntil((async () => {
  const { version, files } = await manifest();
  const cache = await caches.open(`hn-shell-${version}`);
  await Promise.all([...new Set([...shell, ...files])].map(url => cache.add(new Request(url, { cache: "reload" })).catch(() => undefined)));
  await self.skipWaiting();
})()));

self.addEventListener("activate", event => event.waitUntil((async () => {
  const { version } = await manifest();
  const keep = new Set([`hn-shell-${version}`, runtimeCache]);
  const keys = await caches.keys();
  await Promise.all(keys.filter(key => !keep.has(key)).map(key => caches.delete(key)));
  await self.clients.claim();
})()));

self.addEventListener("fetch", event => {
  const request = event.request, url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== location.origin || url.pathname === "/precache-manifest.json") return;
  // The home page is the gobbagoosh.com project site now; only the game lives under /games/.
  if (request.mode === "navigate" && !url.pathname.startsWith("/games")) return;
  if (request.mode === "navigate") {
    // Network first so deploys show up; fall back to the cached shell offline.
    event.respondWith(fetch(request).catch(async () => (await caches.match("/games/index.html")) ?? (await caches.match("/games/")) ?? Response.error()));
    return;
  }
  event.respondWith((async () => {
    const cached = await caches.match(request, { ignoreSearch: url.pathname.startsWith("/assets/") });
    if (cached) return cached;
    const response = await fetch(request);
    if (response.ok && /^\/(assets|models|textures|characters|icons)\//.test(url.pathname)) {
      const copy = response.clone();
      caches.open(runtimeCache).then(cache => cache.put(request, copy)).catch(() => undefined);
    }
    return response;
  })());
});
