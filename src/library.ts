import {
  collections,
  pictureImage,
  starter,
  type Artwork,
  type Collection,
} from "./catalogue";
import { pieceCount, type TableAttempt } from "./guest-save";
import { recordedPieceCounts } from "./puzzle-grids";
import { favouriteButton } from "./favourites";
import { isDownloaded } from "./offline-collections";
import { pictureMetadata } from "./picture-metadata";

export function progressText(attempt: TableAttempt) {
  const count = pieceCount(attempt);
  return attempt.placed.length === count
    ? `Done · ${count} of ${count} pieces`
    : `${attempt.placed.length} of ${count} pieces placed`;
}

export function collectionButton(collection: Collection) {
  const cover = collection.pictures[0];
  const showCover = navigator.onLine || isDownloaded(cover);
  return `<div class="collection-tile" data-tint="${collection.tint}"><button type="button" class="collection-choice" data-collection="${collection.id}" data-tint="${collection.tint}">
    ${showCover ? pictureImage(cover, "collection-cover", true, "") : '<span class="collection-cover" aria-hidden="true"></span>'}
    <span><strong>${collection.title}</strong><small>${collection.pictures.length} pictures</small></span>
  </button></div>`;
}

function collectionTile(
  id: string,
  title: string,
  summary: string,
  cover: string,
  tint = "",
) {
  return `<button type="button" class="collection-choice" data-collection="${id}" data-tint="${tint}">
    ${cover}
    <span class="collection-caption"><strong>${title}</strong><small>${summary}</small></span>
  </button>`;
}

export function availablePictures(collection: Collection) {
  return navigator.onLine
    ? collection.pictures
    : collection.pictures.filter(isDownloaded);
}

export const defaultFilters = {
  query: "",
  category: "",
  status: "",
  size: "",
  favourites: false,
  downloaded: false,
  order: "",
};

export type LibraryFilters = typeof defaultFilters;

export function hasFilters(filters: LibraryFilters) {
  const { query, ...options } = filters;
  return Boolean(query.trim()) || Object.values(options).some(Boolean);
}

export const collectionStatuses = [
  ["", "All"],
  ["favourites", "Favourites"],
  ["started", "In progress"],
  ["done", "Done"],
  ["other", "Not started"],
];

export function library(title: string, player: string, filtersOpen: boolean) {
  return `<div class="library" data-online="${navigator.onLine}">
    <header class="page-header library-controls">
      <h1 id="library-title" tabindex="-1">${title}</h1>
      <div class="library-search">
        <input aria-label="Search pictures" type="search" autocomplete="off" spellcheck="false" aria-describedby="local-search-note" data-library-filter="query" placeholder="Search pictures">
        <button type="button" data-clear-query aria-label="Clear search" hidden>×</button>
      </div>
      <small class="visually-hidden" id="local-search-note">Search stays on this device.</small>
      <button type="button" class="secondary" data-toggle-filters aria-expanded="${filtersOpen}" aria-controls="library-filters" aria-label="Filters" title="Filters"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M3 6h18M6.5 12h11M10 18h4"/></svg></button>
      ${player}
    </header>
      <div class="library-filters" id="library-filters" ${filtersOpen ? "" : "hidden"}>
        <label><span id="library-category-label">Category</span> <select aria-labelledby="library-category-label" data-library-filter="category"><option value="">All categories</option>${collections.map((world) => `<option value="${world.id}">${world.title}</option>`).join("")}</select></label>
        <label><span id="library-status-label">Status</span> <select aria-labelledby="library-status-label" data-library-filter="status"><option value="">Any status</option><option value="started">In progress</option><option value="done">Done</option><option value="other">Not started</option></select></label>
        <label><span id="library-size-label">Size</span> <select aria-labelledby="library-size-label" data-library-filter="size"><option value="">Any size</option>${recordedPieceCounts.map((count) => `<option value="${count}">${count.toLocaleString("en-US")} pieces</option>`).join("")}</select></label>
        <label><span id="library-order-label">Sort</span> <select aria-labelledby="library-order-label" data-library-filter="order"><option value="">Collection order</option><option value="az">Title A–Z</option><option value="za">Title Z–A</option></select></label>
        <label class="favourites-filter"><input type="checkbox" data-library-filter="favourites"> Favourites</label>
        <label class="favourites-filter"><input type="checkbox" data-library-filter="downloaded"> Downloaded</label>
      </div>
      <div class="library-active-filters" aria-label="Active filters"></div>
    <section class="collection-content" aria-label="Pictures library">
      <p class="picture-feedback" role="status"></p>
      <p class="library-count visually-hidden" role="status"></p>
      <div class="library-photo-puzzles" hidden></div>
      <div class="library-results"></div>
      <p class="library-loading" role="status"></p>
    </section>
  </div>`;
}

function searchKey(value: string) {
  return value.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();
}

function search(
  filters: LibraryFilters,
  attempts: readonly TableAttempt[],
  favourites: ReadonlySet<string>,
  scope = collections,
) {
  const terms = searchKey(filters.query.trim()).split(/\s+/).filter(Boolean);
  const matches = scope.flatMap((world) => {
    if (filters.category && filters.category !== world.id) return [];
    return world.pictures
      .filter((art) => {
        const matching = attempts.filter(({ artwork }) => artwork === art.id);
        if (filters.status === "other" && matching.length) return false;
        if (matching.length || (filters.status && filters.status !== "other")) {
          if (
            !matching.some((attempt) => {
              const count = pieceCount(attempt);
              const status =
                attempt.placed.length === count ? "done" : "started";
              return (
                (!filters.status || filters.status === status) &&
                (!filters.size || filters.size === String(count))
              );
            })
          )
            return false;
        }
        if (filters.downloaded && !isDownloaded(art)) return false;
        if (filters.favourites && !favourites.has(art.id)) return false;
        const { description, artist, place } = pictureMetadata[art.id] ?? {};
        const indexed = searchKey(
          [
            art.title,
            world.title,
            world.description,
            description,
            artist,
            place,
          ].join(" "),
        );
        return terms.every((term) => indexed.includes(term));
      })
      .map((art) => ({ art, world }));
  });
  if (filters.order) {
    const direction = filters.order === "az" ? 1 : -1;
    matches.sort(
      (a, b) => direction * a.art.title.localeCompare(b.art.title, "en"),
    );
  }
  return matches;
}

const surprise = (
  disabled: boolean,
) => `<button type="button" class="surprise" ${disabled ? "disabled" : ""}>
  <svg aria-hidden="true" viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7h3c5 0 7 10 12 10h3m-4-3 4 3-4 3M3 17h3c2 0 3-1 4-3m4-4c1-2 2-3 4-3h3m-4-3 4 3-4 3"/></svg>Surprise me
</button>`;

export function libraryResults(
  view: string,
  collectionStatus: string,
  filters: LibraryFilters,
  attempts: readonly TableAttempt[],
  needsClear: boolean,
  favourites: ReadonlySet<string>,
  showNubbin: string,
) {
  const results = hasFilters(filters);
  if (results || view === "favourites") {
    const matches = search(
      results ? filters : { ...defaultFilters, favourites: true },
      attempts,
      favourites,
    );
    const title = results ? "Search results" : "Favourites";
    const emptyFavourites =
      !filters.query.trim() &&
      (view === "favourites" || filters.favourites) &&
      !favourites.size;
    return `<button type="button" class="secondary library-back" data-library-back>← ${results && view ? "Back" : "All collections"}</button>
      <h2 id="collection-title" tabindex="-1">${title}</h2>
      <p class="results-count${matches.length ? "" : " visually-hidden"}" aria-hidden="true">${matches.length} ${matches.length === 1 ? "picture" : "pictures"} found</p>
      ${needsClear ? "<p>Open Home to clear the damaged table.</p>" : ""}
      ${
        matches.length
          ? `${!navigator.onLine ? "<p>You’re offline. Downloaded pictures and Dino Valley are available to play.</p>" : ""}
        <div class="library-grid">${matches.map(({ art, world }) => card(art, attempts, needsClear, favourites.has(art.id), world)).join("")}</div>`
          : `<div class="destination-panel library-empty">
          ${emptyFavourites ? showNubbin : ""}
          <h3>${emptyFavourites ? "No favourites yet" : 'No pictures match<span class="no-match-query"></span>'}</h3>
          <p>${emptyFavourites ? "Tap the heart on any picture to keep it here." : "Try fewer words or clear the filters to browse again."}</p>
          <button type="button" class="primary" ${results ? "data-clear-search" : "data-library-back"}>${emptyFavourites ? "Find a picture" : "Clear search and filters"}</button>
        </div>`
      }
    `;
  }

  const collection = collections.find(({ id }) => id === view);
  const done = new Set(
    attempts
      .filter((attempt) => attempt.placed.length === pieceCount(attempt))
      .map(({ artwork }) => artwork),
  );
  const started = new Set(attempts.map(({ artwork }) => artwork));
  if (!collection) {
    return `<h2 class="collection-picker-title">Picture collections</h2>
    <nav class="collection-picker" aria-label="Collections">
      ${collectionTile("favourites", "Favourites", `${favourites.size} saved`, `<span class="collection-cover favourites-cover" aria-hidden="true">${favourites.size ? "♥" : "♡"}</span>`)}
      ${collections
        .map((world) => {
          const count = world.pictures.length;
          const completed = world.pictures.filter(({ id }) =>
            done.has(id),
          ).length;
          const local = world.pictures.filter(isDownloaded).length;
          const cover = world.pictures[0];
          return collectionTile(
            world.id,
            world.title,
            `${completed} of ${count} done${navigator.onLine ? "" : ` · ${local} on this device${local < count ? " · Needs a connection" : ""}`}`,
            navigator.onLine || isDownloaded(cover)
              ? `<span class="collection-cover">${pictureImage(cover, "library-image", true, "")}</span>`
              : "",
            world.tint,
          );
        })
        .join("")}
    </nav>`;
  }

  const available = availablePictures(collection);
  const shown = search(
    {
      ...defaultFilters,
      favourites: collectionStatus === "favourites",
      status: collectionStatus === "favourites" ? "" : collectionStatus,
    },
    attempts,
    favourites,
    [collection],
  ).map(({ art }) => art);
  const saved = collection.pictures.filter(({ id }) => started.has(id)).length;
  return `<div class="library-view-actions">
      <button type="button" class="secondary library-back" data-library-back>← All collections</button>
      <header class="collection-heading" data-tint="${collection.tint}">
        <h2 id="collection-title" tabindex="-1">${collection.title}</h2>
        <p>${collection.description}${saved ? ` · ${saved} with saved attempts` : ""}</p>
      </header>
      <button type="button" class="secondary" data-collection="favourites">Favourites (all collections)</button>
    </div>
      <div class="collection-statuses" role="group" aria-label="Collection status">
        ${collectionStatuses.map(([value, label]) => `<button type="button" class="secondary" data-collection-status="${value}" aria-pressed="${value === collectionStatus}">${label}</button>`).join("")}
      </div>
      ${needsClear ? "<p>Open Home to clear the damaged table.</p>" : ""}
      ${!navigator.onLine && available.length ? "<p>You’re offline. Reconnect for pictures you haven’t downloaded.</p>" : ""}
      ${
        available.length
          ? `${shown.length ? "" : '<p role="status">No pictures match this status.</p>'}<div class="library-grid">${shown.map((art) => card(art, attempts, needsClear, favourites.has(art.id))).join("")}
          ${surprise(needsClear)}</div>`
          : `<div class="destination-panel"><h3>No pictures available here offline</h3>
          <p>Reconnect to download ${collection.title}, or choose a picture already on this device.</p>
          <button type="button" class="secondary" data-collection="dinosaurs">Find Dino Valley</button>
          <button type="button" class="secondary" data-show-downloaded>See downloaded pictures</button>
        </div>`
      }
  `;
}

const thumbnailBatch = new Map<string, Promise<string | null>>();
const failedThumbnails = new Set<string>();

window.addEventListener("online", () => {
  for (const id of failedThumbnails) thumbnailBatch.delete(id);
  failedThumbnails.clear();
});

function allSearchThumbnails() {
  // Search terms and the favourites list never determine which assets we fetch.
  for (const art of collections.flatMap((world) => world.pictures)) {
    if (art.id === starter.id || thumbnailBatch.has(art.id)) continue;
    thumbnailBatch.set(
      art.id,
      fetch(art.thumb)
        .then((response) => {
          if (!response.ok) throw new Error("Thumbnail unavailable");
          return response.blob();
        })
        .then((blob) => URL.createObjectURL(blob))
        .catch(() => {
          failedThumbnails.add(art.id);
          return null;
        }),
    );
  }
  return thumbnailBatch;
}

function card(
  art: Artwork,
  attempts: readonly TableAttempt[],
  disabled: boolean,
  favourite: boolean,
  world?: Collection,
) {
  const available = navigator.onLine || isDownloaded(art);
  const { description, artist, place } = pictureMetadata[art.id] ?? {};
  const history = attempts.filter(({ artwork }) => artwork === art.id);
  const progress = history[0];
  const done = progress && progress.placed.length === pieceCount(progress);
  const thumbnail =
    world && navigator.onLine && art.id !== starter.id
      ? `<img class="library-image" data-search-thumbnail="${art.id}" alt="${art.title}" width="1200" height="900" draggable="false">`
      : pictureImage(art, "library-image", true);
  const label =
    history.length > 1
      ? `Choose an attempt: ${art.title}`
      : done
        ? `See finished puzzle: ${art.title}`
        : `${progress ? "Continue" : "Play"} ${art.title}`;
  return `<div class="library-card">
    <button type="button" data-picture="${art.id}" aria-label="${label}" aria-describedby="picture-status-${art.id}" ${disabled || !available ? "disabled" : ""}>
      <span class="card-art">${available ? thumbnail : '<span class="offline-art">Needs connection</span>'}
        ${done ? '<span class="done-mark" aria-hidden="true">✓</span>' : ""}
      </span>
      <strong>${art.title}</strong>
      <span class="card-status" id="picture-status-${art.id}">${history.length > 1 ? `${history.length} attempts · ${progressText(progress)}` : progress ? progressText(progress) : art.id === starter.id ? "4 pieces · Offline starter" : "Not started"}${art.id === starter.id ? "" : isDownloaded(art) ? " · On this device" : navigator.onLine ? "" : " · Needs a connection"}</span>
      ${progress ? `<progress aria-hidden="true" value="${progress.placed.length}" max="${pieceCount(progress)}"></progress>` : ""}
    </button>
    ${favouriteButton(art.title, art.id, favourite)}
    ${world ? `<p class="search-detail"><strong>${world.title}</strong>${description ? ` · ${description}` : ""}${artist && !art.credit ? ` · ${artist}` : ""}${place ? ` · ${place}` : ""}</p>` : ""}
  </div>`;
}

export function watchThumbnails(
  section: HTMLElement,
  feedback: HTMLElement,
  filtering: boolean,
) {
  const batch = filtering && navigator.onLine ? allSearchThumbnails() : null;
  const thumbs = Array.from(
    section.querySelectorAll<HTMLImageElement>(".library-image"),
  );
  const pending = new Set(thumbs);
  const timer = window.setTimeout(() => {
    if (section.isConnected && pending.size > 0 && !feedback.textContent)
      feedback.textContent = "Still loading pictures from this device.";
  }, 400);
  void Promise.all(
    thumbs.map(async (img) => {
      try {
        const id = img.dataset.searchThumbnail;
        if (id) {
          const src = await batch?.get(id);
          if (!section.isConnected) return;
          if (!src) throw new Error("Thumbnail unavailable");
          img.src = src;
        }
        await img.decode();
        img.classList.add("image-ready");
      } catch {
        img.parentElement?.classList.add("preview-unavailable");
      } finally {
        pending.delete(img);
      }
    }),
  ).then(() => {
    window.clearTimeout(timer);
    if (
      section.isConnected &&
      feedback.textContent.startsWith("Still loading pictures")
    )
      feedback.textContent = "";
  });
}
