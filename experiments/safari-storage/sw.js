const cacheName = "pieceglade-safari-storage-shell-v1";
const shell = [
  "./",
  "./index.html",
  "./trial.js",
  "./storage.js",
  "./style.css",
  "./manifest.webmanifest",
  "./icon-192.png",
  "./icon-512.png",
  "./recovery-fixture.json",
];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(cacheName).then((cache) => cache.addAll(shell)));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== "GET" || !url.href.startsWith(self.registration.scope))
    return;
  const relative = "./" + url.href.slice(self.registration.scope.length);
  if (!shell.includes(relative)) return;
  event.respondWith(
    caches
      .open(cacheName)
      .then(async (cache) => (await cache.match(request)) ?? fetch(request)),
  );
});
