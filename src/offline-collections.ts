import { collections, starter, type Artwork } from "./catalogue";
import "./offline-collections.css";

declare const __COLLECTION_SIZES__: Record<string, number>;

type CollectionStatus = {
  state: "ready" | "incomplete" | "empty" | "downloading" | "removing";
  percent: number;
  bytes?: number;
  pictures: string[];
  incomplete: string[];
  target?: string;
  failed: boolean;
};
type Status = Record<string, CollectionStatus>;

const artworkCollections = new Map(
  collections.flatMap(({ id, pictures }) =>
    pictures.map((art) => [art.id, id]),
  ),
);
let rows: Status | null = null;
let checking: Promise<void> | undefined;
let checkAgain = false;
const removeErrors = new Set<string>();

export function isDownloaded(art: Artwork) {
  return (
    art.id === starter.id ||
    Boolean(rows?.[artworkCollections.get(art.id)!]?.pictures.includes(art.src))
  );
}

export function pictureDownload(art: Artwork) {
  const id = artworkCollections.get(art.id)!;
  const status = rows?.[id];
  return {
    id,
    // An older worker reports no per-picture state.
    status: status?.incomplete ? status : undefined,
    removeFailed: removeErrors.has(art.src),
  };
}

function workerRequest(
  action: string,
  id?: string,
  picture?: string,
): Promise<unknown> {
  const worker = navigator.serviceWorker?.controller;
  if (!worker) return Promise.resolve(null);
  return new Promise((resolve) => {
    const channel = new MessageChannel();
    const finish = (value: unknown) => {
      window.clearTimeout(timeout);
      channel.port1.close();
      resolve(value);
    };
    const timeout = window.setTimeout(() => finish(null), id ? 120_000 : 5_000);
    channel.port1.onmessage = ({ data }) => finish(data);
    try {
      worker.postMessage({ action, id, picture }, [channel.port2]);
    } catch {
      finish(null);
    }
  });
}

function update() {
  window.dispatchEvent(new Event("offline-collections-change"));
}

export function refreshCollections() {
  checkAgain = true;
  return (checking ??= checkCollections().finally(() => {
    checking = undefined;
  }));
}

async function checkCollections() {
  do {
    checkAgain = false;
    const controller = navigator.serviceWorker?.controller;
    const next = (await workerRequest("collection-status")) as Status | null;
    if (controller !== navigator.serviceWorker?.controller) continue;
    if (JSON.stringify(rows) !== JSON.stringify(next)) {
      const previousPictures = Object.values(rows ?? {}).flatMap(
        ({ pictures }) => pictures,
      );
      const nextPictures = Object.values(next ?? {}).flatMap(
        ({ pictures }) => pictures,
      );
      rows = next;
      update();
      if (JSON.stringify(previousPictures) !== JSON.stringify(nextPictures)) {
        window.dispatchEvent(new Event("offline-pictures-change"));
      }
    }
  } while (checkAgain);
}

navigator.serviceWorker?.addEventListener("message", ({ data }) => {
  if (data === "collections-changed") void refreshCollections();
});
navigator.serviceWorker?.addEventListener(
  "controllerchange",
  refreshCollections,
);
window.addEventListener("pageshow", refreshCollections);
window.addEventListener("online", refreshCollections);
window.addEventListener("offline", refreshCollections);
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) void refreshCollections();
});

export async function changeDownload(
  id: string,
  action: "download" | "remove",
  picture?: string,
) {
  // An older worker interprets every download request as a whole collection.
  if (picture && !rows?.[id]?.incomplete) return false;
  const key = picture ?? id;
  removeErrors.delete(key);
  const result = await workerRequest(action, id, picture);
  if (action === "remove" && result === false) removeErrors.add(key);
  await refreshCollections();
  update();
  return result === true;
}

export function cachedCollections() {
  return collections.flatMap(({ id, title }) => {
    const status = rows?.[id];
    return status && (status.bytes || status.state === "ready")
      ? [{ id, title, bytes: status.bytes ?? __COLLECTION_SIZES__[id] }]
      : [];
  });
}

export function sizeText(bytes: number) {
  return (
    new Intl.NumberFormat("en", { maximumFractionDigits: 1 }).format(
      bytes >= 1_000_000 ? bytes / 1_000_000 : bytes / 1_000,
    ) + (bytes >= 1_000_000 ? " MB" : " KB")
  );
}

export function confirmCollectionRemoval(id: string) {
  const title = collections.find((collection) => collection.id === id)?.title;
  const bytes = rows?.[id]?.bytes;
  return Boolean(
    title &&
    bytes &&
    window.confirm(
      `Remove all downloaded ${title} pictures and free ${sizeText(bytes)}? Saved puzzles and progress will stay.`,
    ),
  );
}

export function offlineCollections() {
  return `<section class="destination offline-collections" aria-label="Collection downloads">
    <header class="offline-heading">
      <button type="button" class="secondary" data-offline-back aria-describedby="offline-back-destination">Back</button>
      <span class="visually-hidden" id="offline-back-destination"></span>
      <h1 tabindex="-1">Offline collections</h1>
    </header>
    <p class="collection-banner" role="status"></p>
    <div class="offline-content"></div>
  </section>`;
}

export function renderDownloads(panel: HTMLElement) {
  const online = navigator.onLine;
  const supported =
    window.isSecureContext &&
    "serviceWorker" in navigator &&
    "caches" in window;
  const available =
    supported &&
    Boolean(rows && Object.values(rows).every(({ incomplete }) => incomplete));
  const banner = panel.querySelector(".collection-banner")!;
  const notice = !supported
    ? "Offline downloads aren’t supported here. Open Pieceglade in a supported browser over HTTPS."
    : !available
      ? "Offline downloads are unavailable right now. Reopen Pieceglade online to try again."
      : !online
        ? "You’re offline. Downloaded puzzles and Dino Valley are available to play."
        : "";
  if (banner.textContent !== notice) banner.textContent = notice;

  const content = panel.querySelector<HTMLElement>(".offline-content")!;
  const selected = collections.find(({ id }) => id === panel.dataset.selected);
  panel.querySelector("#offline-back-destination")!.textContent = selected
    ? "Return to the collection list"
    : `Return to ${panel.dataset.origin}`;
  const html = selected
    ? detail()
    : `<ul class="offline-collection-list">${collections
        .map(
          ({ id, title, pictures }) =>
            `<li><button type="button" class="secondary" data-pack="${id}"><strong>${title}</strong><small>${collectionDetails(id, pictures.length - (id === "dinosaurs" ? 1 : 0))}</small></button></li>`,
        )
        .join("")}</ul>`;
  if (content.dataset.rendered === html) return;
  const active = document.activeElement;
  const row = active?.closest<HTMLElement>("[data-download-row]");
  const focusedHeading = active?.id === "offline-pack-title";
  const action = (active as HTMLElement | null)?.dataset.downloadAction;
  const pack = (active as HTMLElement | null)?.dataset.pack;
  content.dataset.rendered = html;
  content.innerHTML = html;
  if (pack)
    content
      .querySelector<HTMLElement>(`[data-pack="${pack}"]`)
      ?.focus({ preventScroll: true });
  if (row) {
    const replacement = content.querySelector<HTMLElement>(
      `[data-download-row="${row.dataset.downloadRow}"]`,
    );
    (
      (focusedHeading ? replacement?.querySelector<HTMLElement>("h2") : null) ??
      replacement?.querySelector<HTMLElement>(
        `[data-download-action="${action}"]`,
      ) ??
      replacement?.querySelector<HTMLElement>("button") ??
      replacement ??
      content.querySelector<HTMLElement>("#offline-pack-title")
    )?.focus({ preventScroll: true });
  }

  function collectionDetails(id: string, total: number) {
    return [summary(id, total), sizeText(__COLLECTION_SIZES__[id])]
      .filter(Boolean)
      .join(" · ");
  }

  function summary(id: string, total: number) {
    const status = rows?.[id];
    if (!status || !available) return "";
    if (status.state === "downloading")
      return status.target
        ? "Downloading a picture"
        : `Downloading · ${Math.min(status.percent, 99)}%`;
    if (status.state === "removing") return "Removing";
    if (status.state === "ready") return "On this device";
    const count = status.pictures.length
      ? `${status.pictures.length} of ${total} downloaded`
      : "";
    if (status.failed || status.incomplete.length)
      return [count, "Download incomplete", online ? "" : "Needs a connection"]
        .filter(Boolean)
        .join(" · ");
    if (count) return count;
    return online ? "Not downloaded" : "Needs a connection";
  }

  function detail() {
    const { id, title, pictures } = selected!;
    const total = pictures.filter((art) => art !== starter).length;
    const status = rows?.[id];
    const canRemoveAll =
      available &&
      status?.bytes &&
      status.state !== "downloading" &&
      status.state !== "removing";
    return `<section data-pack="${id}" aria-labelledby="offline-pack-title">
      <div class="offline-download-row" data-download-row="${id}" tabindex="-1">
        <div class="offline-collection-description">
          <h2 id="offline-pack-title" tabindex="-1">${title}</h2>
          <small role="status">${collectionDetails(id, total)}</small>
          ${rows?.[id]?.failed ? '<small role="alert">Download did not finish. Check your connection or free up space, then try again.</small>' : ""}
          ${removeErrors.has(id) && rows?.[id]?.bytes ? '<small role="alert">Couldn’t remove this download. Try again.</small>' : ""}
        </div>
        ${actions(id, title)}
      </div>
      <ul class="offline-collection-list">
        ${pictures
          .map((art) => {
            const status = rows?.[id];
            const ready = status?.pictures.includes(art.src);
            const incomplete = status?.incomplete?.includes(art.src);
            const label =
              art === starter
                ? "Built in"
                : !available
                  ? ""
                  : status?.target === art.src && status.state === "downloading"
                    ? "Downloading"
                    : status?.state === "removing" &&
                        (!status.target || status.target === art.src)
                      ? "Removing"
                      : ready
                        ? "On this device"
                        : incomplete
                          ? "Download incomplete"
                          : online
                            ? "Not downloaded"
                            : "Needs a connection";
            return `<li class="offline-download-row" data-download-row="${art.id}" tabindex="-1">
            <div class="offline-collection-description">
              <strong>${art.title}</strong>${label ? `<small role="status">${label}</small>` : ""}
              ${removeErrors.has(art.src) && (ready || incomplete) ? '<small role="alert">Couldn’t remove this download. Try again.</small>' : ""}
            </div>
            ${art === starter ? "" : actions(id, art.title, art.src)}
          </li>`;
          })
          .join("")}
      </ul>
      ${
        canRemoveAll
          ? `<div class="offline-collection-actions offline-remove-all" data-download-row="remove-all">
        <button type="button" class="secondary" data-download-action="remove" data-remove-all aria-label="Remove all ${title} pictures">Remove all</button>
      </div>`
          : ""
      }
    </section>`;
  }

  function actions(id: string, title: string, picture?: string) {
    const status = rows?.[id];
    if (!status || !available) return "";
    const { state, target, percent } = status;
    const busy = state === "downloading" || state === "removing";
    const cancel = state === "downloading" && target === picture;
    const ready = picture
      ? status.pictures.includes(picture)
      : state === "ready";
    const retry = picture
      ? status.incomplete.includes(picture)
      : status.failed || Boolean(status.incomplete.length);
    const download = online && !busy && !ready;
    const remove = cancel || (!busy && picture && (ready || retry));
    const scope = picture ? ` data-picture="${picture}"` : "";
    const name = picture ? title : `${title} pictures`;
    const downloadLabel = retry
      ? "Retry download"
      : picture
        ? "Download"
        : "Download all";
    const removeLabel = cancel
      ? picture
        ? "Cancel and remove"
        : "Cancel and remove all"
      : picture
        ? "Remove"
        : "Remove all";
    const wholeDownload = download && !picture;
    const remaining = __COLLECTION_SIZES__[id] - (status.bytes ?? 0);
    const cost =
      remaining === __COLLECTION_SIZES__[id]
        ? `${sizeText(remaining)} download`
        : `${sizeText(remaining)} remaining`;
    return `<div class="offline-collection-actions">
      ${cancel ? `<label class="offline-progress">Download progress<progress aria-label="${title} download progress"${picture ? "" : ` value="${Math.min(percent, 99)}" max="100"`}></progress></label>` : ""}
      ${download ? `<button type="button" class="${wholeDownload ? "primary" : "secondary"}" data-download-action="download"${scope} aria-label="${downloadLabel} ${name}"${wholeDownload ? ' aria-describedby="offline-download-size"' : ""}>${downloadLabel}</button>` : ""}
      ${wholeDownload ? `<small id="offline-download-size">${cost}</small>` : ""}
      ${remove ? `<button type="button" class="secondary" data-download-action="remove"${scope} aria-label="${removeLabel} ${name}">${removeLabel}</button>` : ""}
    </div>`;
  }
}
