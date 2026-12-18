const cachePrefix = "pieceglade-shell-";
const cacheName = cachePrefix + build.version;
const scope = new URL(self.registration.scope);
const shell = new URL("index.html", scope).href;
const assets = new Map(
  build.files.map((file, index) => [
    new URL(file, scope).href,
    build.integrity[index],
  ]),
);

let shellPreparation;
function prepareShell() {
  return (shellPreparation ??= refillShell().finally(() => {
    shellPreparation = undefined;
  }));
}

async function refillShell() {
  const cache = await caches.open(cacheName);
  const entries = await Promise.all(
    [...assets.keys()].map((url) => cache.match(url)),
  );
  if (entries.every(Boolean)) return;
  await cache.addAll(
    [...assets].map(
      ([url, integrity]) =>
        new Request(url, { cache: "reload", redirect: "error", integrity }),
    ),
  );
}

self.addEventListener("install", (event) => {
  event.waitUntil(prepareShell());
});

self.addEventListener("message", (event) => {
  const reply = event.ports[0];
  if (event.data !== "prepare-offline" || !reply) return;
  event.waitUntil(
    prepareShell().then(
      () => reply.postMessage(true),
      () => reply.postMessage(false),
    ),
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
