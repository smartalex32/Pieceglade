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

// Every open window must understand the handover. Older builds and browsers
// without Web Locks use the browser's normal waiting lifecycle.
function canReload(client) {
  return new Promise((resolve) => {
    const channel = new MessageChannel();
    const timeout = setTimeout(() => finish(false), 3000);
    function finish(ready) {
      clearTimeout(timeout);
      channel.port1.close();
      resolve(ready);
    }
    channel.port1.onmessage = ({ data }) => finish(data === true);
    try {
      client.postMessage("ready-for-pieceglade-update", [channel.port2]);
    } catch {
      finish(false);
    }
  });
}

self.addEventListener("message", (event) => {
  if (event.data !== "apply-pieceglade-update" || !event.ports[0]) return;
  event.waitUntil(
    (async () => {
      try {
        const windows = (
          await self.clients.matchAll({
            type: "window",
            includeUncontrolled: true,
          })
        ).filter(({ url }) => url.startsWith(scope.href));
        if (
          !windows.some(({ id }) => id === event.source?.id) ||
          !(await Promise.all(windows.map(canReload))).every(Boolean)
        ) {
          event.ports[0].postMessage(false);
          return;
        }
        await self.skipWaiting();
        event.ports[0].postMessage(true);
      } catch {
        event.ports[0].postMessage(false);
      }
    })(),
  );
});

self.addEventListener("activate", (event) => {
  // Use the normal waiting phase so an update cannot swap assets under an open table.
  event.waitUntil(
    caches.keys().then(async (names) => {
      const currentCollections = new Set(
        [...packs.values()].map(({ name }) => name),
      );
      await Promise.all(
        names
          .filter(
            (name) =>
              (name.startsWith(cachePrefix) && name !== cacheName) ||
              (name.startsWith(collectionPrefix) &&
                !currentCollections.has(name)),
          )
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
  const artCache = artCaches.get(url.href);
  if (artCache) {
    event.respondWith(
      caches.match(url.href, { cacheName: artCache }).then(
        (cached) =>
          cached ??
          fetch(url.href, {
            cache: "no-store",
            credentials: "omit",
            redirect: "error",
          }),
      ),
    );
    return;
  }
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

const collectionPrefix = "pieceglade-collection-";
const packs = new Map(
  Object.entries(build.collections).map(([id, { revision, files }]) => [
    id,
    {
      name: collectionPrefix + id + "-" + revision,
      files: files.map((file) => ({
        ...file,
        url: new URL(file.path, scope).href,
      })),
    },
  ]),
);
const artCaches = new Map(
  [...packs.values()].flatMap(({ name, files }) =>
    files.map(({ url }) => [url, name]),
  ),
);
const operations = new Map();
const failures = new Set();

async function notifyCollections() {
  for (const client of await self.clients.matchAll()) {
    client.postMessage("collections-changed");
  }
}

async function storedFiles(pack) {
  // CacheStorage.match also handles eviction without recreating empty caches.
  return Promise.all(
    pack.files.map(({ url }) => caches.match(url, { cacheName: pack.name })),
  );
}

async function collectionStatus(id, pack, names) {
  const stored = names.includes(pack.name) ? await storedFiles(pack) : [];
  const operation = operations.get(id);
  const count = stored.filter(Boolean).length;
  const state =
    operation?.state ??
    (count === pack.files.length
      ? "ready"
      : names.includes(pack.name) || failures.has(id)
        ? "incomplete"
        : "empty");
  const bytes = pack.files.reduce(
    (sum, file, index) => sum + (stored[index] ? file.bytes : 0),
    0,
  );
  const percent = Math.floor(
    (100 * bytes) / pack.files.reduce((sum, file) => sum + file.bytes, 0),
  );
  const pictures = [];
  for (let index = 0; index < pack.files.length; index += 2) {
    if (stored[index] && stored[index + 1])
      pictures.push(pack.files[index].path);
  }
  return [
    id,
    { state, percent, bytes, pictures: state === "removing" ? [] : pictures },
  ];
}

async function downloadCollection(pack, signal) {
  const cache = await caches.open(pack.name);
  for (const { url, integrity } of pack.files) {
    if (signal.aborted) return;
    if (await cache.match(url)) continue;
    const response = await fetch(url, {
      cache: "no-store",
      credentials: "omit",
      redirect: "error",
      integrity,
      signal,
    });
    if (
      !response.ok ||
      !response.headers.get("content-type")?.startsWith("image/webp")
    ) {
      throw new Error("Picture unavailable");
    }
    await cache.put(url, response);
    await notifyCollections();
  }
  if (!(await storedFiles(pack)).every(Boolean))
    throw new Error("Collection incomplete");
}

function changeCollection(id, pack, action) {
  const previous = operations.get(id);
  if (action === "download" && previous) return previous.done;
  if (action === "remove" && previous?.state === "removing")
    return previous.done;

  const controller = new AbortController();
  previous?.controller.abort();
  const operation = {
    controller,
    state: action === "download" ? "downloading" : "removing",
    done: (async () => {
      try {
        await notifyCollections();
        if (action === "download") {
          await downloadCollection(pack, controller.signal);
        } else {
          // Wait for any cache put already in flight before deleting the cache.
          await previous?.done;
          await caches.delete(pack.name);
        }
        if (!controller.signal.aborted) failures.delete(id);
        return true;
      } catch {
        if (controller.signal.aborted) return true;
        failures.add(id);
        return false;
      } finally {
        if (operations.get(id) === operation) operations.delete(id);
        await notifyCollections();
      }
    })(),
  };
  operations.set(id, operation);
  return operation.done;
}

self.addEventListener("message", (event) => {
  const reply = event.ports[0];
  if (!reply) return;
  const { action, id } = event.data ?? {};
  if (action === "collection-status") {
    event.waitUntil(
      caches
        .keys()
        .then((names) =>
          Promise.all(
            [...packs].map(([id, pack]) => collectionStatus(id, pack, names)),
          ),
        )
        .then(
          (rows) => reply.postMessage(Object.fromEntries(rows)),
          () => reply.postMessage(null),
        ),
    );
    return;
  }
  const pack = packs.get(id);
  if (!pack || (action !== "download" && action !== "remove")) return;
  event.waitUntil(
    changeCollection(id, pack, action).then((ok) => reply.postMessage(ok)),
  );
});
