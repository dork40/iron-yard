// High Noon Showdown service worker: precaches the app shell and every built chunk so duels vs Ash and
// Iron Yard vs bots work offline. Large 3D assets (models, textures, characters) are cached on first use.
// The build (vite.config.ts) fills in the next line. Browsers only look for an update when this file changes.
const { version, files } = { version: "dev", files: [] };
const extras = ["/games/", "/manifest.webmanifest", "/icon.svg", "/favicon.svg", "/icons/icon-192.png", "/icons/icon-512.png", "/icons/maskable-512.png", "/og-image.png"];
const shellCache = `hn-shell-${version}`, runtimeCache = "hn-runtime-v1";

// Built files have a hash in their name, so one from an earlier version is still right.
async function store(cache, url) {
  const known = url.startsWith("/assets/") && await caches.match(url);
  return known ? cache.put(url, known) : cache.add(new Request(url, { cache: "reload" }));
}

self.addEventListener("install", event => event.waitUntil((async () => {
  const cache = await caches.open(shellCache);
  try { await Promise.all(files.map(url => store(cache, url))); }
  catch (error) { await caches.delete(shellCache); throw error; } // keep the old version, the browser tries again later
  await Promise.all(extras.map(url => store(cache, url).catch(() => undefined)));
  await self.skipWaiting();
})()));

self.addEventListener("activate", event => event.waitUntil((async () => {
  // The version before this one stays: tabs that are still open need its files.
  const shells = (await caches.keys()).filter(key => key.startsWith("hn-shell-") && key !== shellCache);
  await Promise.all(shells.slice(0, -1).map(key => caches.delete(key)));
  const runtime = await caches.open(runtimeCache);
  await Promise.all((await runtime.keys()).filter(request => new URL(request.url).pathname.startsWith("/assets/")).map(request => runtime.delete(request)));
  await self.clients.claim();
})()));

self.addEventListener("fetch", event => {
  const request = event.request, url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== location.origin) return;
  // The home page is the gobbagoosh.com project site now; only the game lives under /games/.
  if (request.mode === "navigate" && !url.pathname.startsWith("/games")) return;
  if (request.mode === "navigate") {
    // Network first so deploys show up; fall back to the cached shell offline.
    event.respondWith(fetch(request).catch(async () => (await (await caches.open(shellCache)).match("/games/index.html")) ?? (await caches.match("/games/index.html")) ?? Response.error()));
    return;
  }
  event.respondWith((async () => {
    const options = { ignoreSearch: url.pathname.startsWith("/assets/") };
    const cached = (await (await caches.open(shellCache)).match(request, options)) ?? (await caches.match(request, options));
    if (cached) return cached;
    const response = await fetch(request);
    if (response.ok && /^\/(assets|models|textures|characters|icons)\//.test(url.pathname)) {
      const copy = response.clone();
      caches.open(runtimeCache).then(cache => cache.put(request, copy)).catch(() => undefined);
    }
    return response;
  })());
});
