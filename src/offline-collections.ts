import { collections, starter, type Artwork } from "./catalogue";
import "./offline-collections.css";

declare const __COLLECTION_SIZES__: Record<string, number>;

type CollectionStatus = {
  state: "ready" | "incomplete" | "empty" | "downloading" | "removing";
  percent: number;
  bytes?: number;
  pictures: string[];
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
const errors = new Map<string, "download" | "remove">();

export function isDownloaded(art: Artwork) {
  return (
    art.id === starter.id ||
    Boolean(rows?.[artworkCollections.get(art.id)!]?.pictures.includes(art.src))
  );
}

function workerRequest(action: string, id?: string): Promise<unknown> {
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
      worker.postMessage({ action, id }, [channel.port2]);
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
) {
  errors.delete(id);
  const success = (await workerRequest(action, id)) === true;
  if (!success) {
    errors.set(id, action);
  }
  await refreshCollections();
  update();
  return success;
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

export function offlineCollections() {
  return `<section class="offline-collections" aria-label="Collection downloads">
    <button type="button" class="secondary" data-back-to-library>Back to pictures</button>
    <p class="collection-banner" role="status"></p>
    <ul class="offline-collection-list">${collections.map(({ id }) => `<li data-pack="${id}"></li>`).join("")}</ul>
  </section>`;
}

export function renderDownloads(panel: HTMLElement) {
  const online = navigator.onLine;
  const banner = panel.querySelector(".collection-banner")!;
  const notice = !online
    ? "You’re offline. Downloaded pictures and Dino Valley are available to play."
    : !rows
      ? "Preparing offline collections. If downloads stay unavailable, reopen Pieceglade online."
      : "";
  if (banner.textContent !== notice) banner.textContent = notice;
  for (const { id, title } of collections) {
    const row = panel.querySelector<HTMLElement>(`[data-pack="${id}"]`)!;
    const { state, percent } = rows?.[id] ?? { state: "empty", percent: 0 };
    const label = {
      ready: "On this device",
      downloading: `Downloading · ${Math.min(percent, 99)}%`,
      removing: "Removing",
      incomplete: online
        ? "Download incomplete"
        : "Download incomplete · Needs a connection",
      empty: online ? "Not downloaded" : "Needs a connection",
    }[state];
    const failedAction = errors.get(id);
    if (
      (failedAction === "download" && state === "ready") ||
      (failedAction === "remove" && rows && state === "empty")
    )
      errors.delete(id);
    const error = errors.get(id);
    const errorText =
      error === "download"
        ? "Download did not finish. Check your connection or free up space, then try again."
        : "Couldn’t remove this download. Try again.";
    const remove =
      state === "ready" || state === "incomplete" || state === "downloading";
    const download =
      online && rows && (state === "empty" || state === "incomplete");
    const signature = JSON.stringify([
      state,
      percent,
      error,
      online,
      Boolean(rows),
    ]);
    if (row.dataset.rendered === signature) continue;
    const focused = row.contains(document.activeElement);
    const focusedAction = (document.activeElement as HTMLElement | null)
      ?.dataset.downloadAction;
    row.dataset.rendered = signature;
    row.innerHTML = `
      <div class="offline-collection-description">
        <strong>${title}</strong>
        <small role="status">${label} · ${sizeText(__COLLECTION_SIZES__[id])}</small>
        ${id === "dinosaurs" ? "<small>Dino Valley is built in. Size covers the extra pictures.</small>" : ""}
        ${error ? `<small role="alert">${errorText}</small>` : ""}
      </div>
      <div class="offline-collection-actions">
        ${state === "downloading" ? `<progress aria-label="Downloading ${title}" value="${Math.min(percent, 99)}" max="100"></progress>` : ""}
        ${download ? `<button type="button" class="secondary" data-download-action="download" aria-label="${state === "incomplete" ? "Retry download" : "Download"} ${title}">${state === "incomplete" ? "Retry" : "Download"}</button>` : ""}
        ${remove ? `<button type="button" class="secondary" data-download-action="remove" aria-label="${state === "downloading" ? "Cancel download and remove" : "Remove"} ${title}">${state === "downloading" ? "Cancel" : "Remove"}</button>` : ""}
        ${!online && !remove && state !== "removing" ? "<small>Offline</small>" : ""}
      </div>`;
    if (focused) {
      const target =
        row.querySelector<HTMLElement>(
          `[data-download-action="${focusedAction}"]`,
        ) ??
        row.querySelector<HTMLElement>("button") ??
        row;
      target.tabIndex = target === row ? -1 : 0;
      target.focus({ preventScroll: true });
    }
  }
}
