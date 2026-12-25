// High Noon Showdown service worker: precaches the app shell and every built chunk so duels vs Ash and
// Iron Yard vs bots work offline. 3D files (models, textures, characters) and music are cached on first use.
// The build (vite.config.ts) fills in the next line. Browsers only look for an update when this file changes.
const { version, files, media } = { version: "dev", files: [], media: {} };
const extras = ["/games/", "/manifest.webmanifest", "/icon.svg", "/favicon.svg", "/icons/icon-192.png", "/icons/icon-512.png", "/icons/maskable-512.png", "/og-image.png"];
const shellCache = `hn-shell-${version}`, runtimeCache = "hn-runtime-v1";

// Built files have a hash in their name, so one from an earlier version is still right.
async function store(cache, url) {
  const known = url.startsWith("/assets/") && await caches.match(url);
  return known ? cache.put(url, known) : cache.add(new Request(url, { cache: "reload" }));
}

// Models, textures, characters and music keep their name when they change, so they are asked for and stored with the
// hash of their content (?v=...). That also gets past older copies in the browser's own cache and at Cloudflare.
// A PNG or JPG that has become a WebP is answered with that, also for tabs from before the update.
const current = url => {
  const { pathname } = new URL(url), file = media[pathname] ? pathname : pathname.replace(/\.(png|jpg)$/, ".webp");
  return media[file] && `${file}?v=${media[file]}`;
};
async function hash(response) {
  const sum = await crypto.subtle.digest("SHA-1", await response.arrayBuffer());
  return [...new Uint8Array(sum)].map(byte => byte.toString(16).padStart(2, "0")).join("").slice(0, 10);
}
// Files this player already has: the same content is taken over, only changed ones are downloaded.
async function refresh(cache, request) {
  const { pathname } = new URL(request.url), key = current(request.url);
  if (!key || await cache.match(key)) return;
  const stored = await cache.match(request);
  await (await hash(stored.clone()) === media[pathname] ? cache.put(key, stored) : cache.add(new Request(key, { cache: "reload" })));
}

self.addEventListener("install", event => event.waitUntil((async () => {
  const cache = await caches.open(shellCache);
  try { await Promise.all(files.map(url => store(cache, url))); }
  catch (error) { await caches.delete(shellCache); throw error; } // keep the old version, the browser tries again later
  await Promise.all(extras.map(url => store(cache, url).catch(() => undefined)));
  const runtime = await caches.open(runtimeCache);
  for (const request of await runtime.keys()) await refresh(runtime, request).catch(() => undefined); // next use tries again
  await self.skipWaiting();
})()));

self.addEventListener("activate", event => event.waitUntil((async () => {
  // The version before this one stays: tabs that are still open need its files.
  const shells = (await caches.keys()).filter(key => key.startsWith("hn-shell-") && key !== shellCache);
  await Promise.all(shells.slice(0, -1).map(key => caches.delete(key)));
  const runtime = await caches.open(runtimeCache);
  await Promise.all((await runtime.keys()).map(async request => {
    const { pathname, search } = new URL(request.url), key = current(request.url);
    // An older copy stays only as long as the new one is missing.
    const old = key ? key !== pathname + search && await runtime.match(key) : /^\/(assets|audio|models|textures|characters)\//.test(pathname);
    if (old) await runtime.delete(request);
  }));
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
    const key = current(request.url);
    if (key) {
      const runtime = await caches.open(runtimeCache), stored = await runtime.match(key);
      if (stored) return stored;
      try {
        const response = await fetch(key);
        if (response.ok) event.waitUntil(runtime.put(key, response.clone()).catch(() => undefined));
        if (response.ok) return response;
      } catch { /* offline */ }
      return (await runtime.match(request, { ignoreSearch: true })) ?? Response.error();
    }
    const options = { ignoreSearch: url.pathname.startsWith("/assets/") };
    const cached = (await (await caches.open(shellCache)).match(request, options)) ?? (await caches.match(request, options));
    if (cached) return cached;
    const response = await fetch(request);
    if (response.ok && /^\/(assets|icons)\//.test(url.pathname)) {
      const copy = response.clone();
      caches.open(runtimeCache).then(cache => cache.put(request, copy)).catch(() => undefined);
    }
    return response;
  })());
});
