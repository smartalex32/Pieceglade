const cachePrefix = "pieceglade-shell-";
const cacheName = cachePrefix + build.version;
const scope = new URL(self.registration.scope);
const shell = new URL("index.html", scope).href;
const assets = new Set(build.files.map((file) => new URL(file, scope).href));

self.addEventListener("install", (event) => {
  const requests = [...assets].map(
    (url) => new Request(url, { cache: "reload", redirect: "error" }),
  );
  event.waitUntil(
    caches.open(cacheName).then((cache) => cache.addAll(requests)),
  );
});

self.addEventListener("activate", (event) => {
  // Use the normal waiting phase so an update cannot swap assets under an open table.
  event.waitUntil(
    caches.keys().then(async (names) => {
      await Promise.all(
        names
          .filter((name) => name.startsWith(cachePrefix) && name !== cacheName)
          .map((name) => caches.delete(name)),
      );
      await self.clients.claim();
    }),
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== scope.origin) return;
  const start = request.mode === "navigate" && url.pathname === scope.pathname;
  if (!start && !assets.has(url.href)) return;
  const asset = start ? shell : url.href;
  event.respondWith(
    caches.open(cacheName).then(async (cache) => {
      const response = await cache.match(asset);
      return response ?? fetch(asset, { redirect: "error" });
    }),
  );
});
