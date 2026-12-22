import {
  collections,
  pictureImage,
  starter,
  type Artwork,
  type Collection,
} from "./catalogue";
import { pieceCount, type TableAttempt } from "./guest-save";
import { favouriteButton } from "./favourites";
import { isDownloaded } from "./offline-collections";
import { pictureMetadata } from "./picture-metadata";
import { photoPuzzles } from "./photo-puzzles";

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
    <span><strong>${collection.title}</strong><small>${collection.pictures.length} puzzles</small></span>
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
  status: "",
  downloaded: false,
  order: "",
};

export type LibraryFilters = typeof defaultFilters;

export function hasFilters(filters: LibraryFilters) {
  const { query, ...options } = filters;
  return Boolean(query.trim()) || Object.values(options).some(Boolean);
}

/** Typing searches everywhere; inside a view the other filters narrow it in place. */
export function showsResults(view: string, filters: LibraryFilters) {
  return Boolean(filters.query.trim()) || (!view && hasFilters(filters));
}

export function viewTitle(view: string) {
  if (view === "custom") return "Custom";
  if (view === "favourites") return "Favourites";
  return collections.find(({ id }) => id === view)?.title;
}

const statuses = [
  ["", "All"],
  ["started", "In progress"],
  ["done", "Done"],
  ["other", "Not started"],
];

const icon = (path: string) =>
  `<svg aria-hidden="true" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="${path}"/></svg>`;

export function library(
  title: string,
  tools: string,
  filtersOpen: boolean,
  footer: string,
) {
  return `<div class="library" data-online="${navigator.onLine}">
    <div class="library-top">
    <header class="page-header library-controls">
      <div class="library-heading">
        <button type="button" class="library-back" data-library-back hidden>${icon("m15 5-7 7 7 7")}</button>
        <h1 id="library-title" tabindex="-1">${title}</h1>
      </div>
      <div class="library-search">
        <input aria-label="Search puzzles" type="search" autocomplete="off" spellcheck="false" aria-describedby="local-search-note" data-library-filter="query" placeholder="Search puzzles">
        <button type="button" data-clear-query aria-label="Clear search" hidden>×</button>
      </div>
      <small class="visually-hidden" id="local-search-note">Search stays on this device.</small>
      <button type="button" class="secondary" data-toggle-filters aria-expanded="${filtersOpen}" aria-controls="library-filters" aria-label="Filters" title="Filters">${icon("M3 6h18M6.5 12h11M10 18h4")}</button>
      ${tools}
    </header>
    </div>
    <div class="library-scroll">
      <div class="library-filters" id="library-filters" ${filtersOpen ? "" : "hidden"}>
        <fieldset class="filter-status"><legend class="visually-hidden">Status</legend>${statuses.map(([value, label]) => `<label class="filter-pill"><input type="radio" name="library-status" value="${value}" data-library-filter="status"><span>${label}</span></label>`).join("")}</fieldset>
        <label class="filter-pill"><input type="checkbox" data-library-filter="downloaded"><span>Downloaded</span></label>
        <label class="filter-sort"><span id="library-order-label">Sort</span> <select aria-labelledby="library-order-label" data-library-filter="order"><option value="">Collection order</option><option value="az">Title A–Z</option><option value="za">Title Z–A</option></select></label>
      </div>
      <div class="library-active-filters" aria-label="Active filters"></div>
    <section class="collection-content" aria-label="Puzzles library">
      <p class="picture-feedback" role="status"></p>
      <p class="library-count visually-hidden" role="status"></p>
      <div class="library-photo-puzzles" hidden></div>
      <div class="library-results"></div>
      <p class="library-loading" role="status"></p>
    </section>
    ${footer}
    </div>
  </div>`;
}

function searchKey(value: string) {
  return value.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();
}

function search(
  filters: LibraryFilters,
  attempts: readonly TableAttempt[],
  scope = collections,
) {
  const terms = searchKey(filters.query.trim()).split(/\s+/).filter(Boolean);
  const matches = scope.flatMap((world) => {
    return world.pictures
      .filter((art) => {
        const matching = attempts.filter(({ artwork }) => artwork === art.id);
        if (filters.status === "other" && matching.length) return false;
        if (
          filters.status &&
          filters.status !== "other" &&
          !matching.some(
            (attempt) =>
              filters.status ===
              (attempt.placed.length === pieceCount(attempt)
                ? "done"
                : "started"),
          )
        )
          return false;
        if (filters.downloaded && !isDownloaded(art)) return false;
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
  filters: LibraryFilters,
  attempts: readonly TableAttempt[],
  needsClear: boolean,
  favourites: ReadonlySet<string>,
  showNubbin: string,
) {
  const results = showsResults(view, filters);
  const clearFilters =
    '<button type="button" class="primary" data-clear-search>Clear search and filters</button>';
  if (results || view === "favourites") {
    const all = search(filters, attempts);
    const matches = results
      ? all
      : all.filter(({ art }) => favourites.has(art.id));
    const emptyFavourites = !results && !favourites.size;
    return `${results ? '<h2 id="collection-title" tabindex="-1">Search results</h2>' : ""}
      <p class="results-count${matches.length ? "" : " visually-hidden"}" aria-hidden="true">${matches.length} ${matches.length === 1 ? "puzzle" : "puzzles"} found</p>
      ${needsClear ? "<p>Open Home to clear the damaged table.</p>" : ""}
      ${
        matches.length
          ? `${!navigator.onLine ? "<p>You’re offline. Downloaded puzzles and Dino Valley are available to play.</p>" : ""}
        <div class="library-grid">${matches.map(({ art, world }) => card(art, attempts, needsClear, favourites.has(art.id), world)).join("")}</div>`
          : `<div class="destination-panel library-empty">
          ${emptyFavourites ? showNubbin : ""}
          <h3>${emptyFavourites ? "No favourites yet" : 'No puzzles match<span class="no-match-query"></span>'}</h3>
          <p>${emptyFavourites ? "Tap the heart on any puzzle to keep it here." : "Try fewer words or clear the filters to browse again."}</p>
          ${emptyFavourites ? '<button type="button" class="primary" data-library-back>Find a puzzle</button>' : clearFilters}
        </div>`
      }
    `;
  }

  if (view === "custom") return "";
  const collection = collections.find(({ id }) => id === view);
  const done = new Set(
    attempts
      .filter((attempt) => attempt.placed.length === pieceCount(attempt))
      .map(({ artwork }) => artwork),
  );
  const started = new Set(attempts.map(({ artwork }) => artwork));
  if (!collection) {
    const photos = photoPuzzles();
    return `<nav class="collection-picker" aria-label="Collections">
      <div class="collection-shortcuts">
      ${photos.length ? collectionTile("custom", "Custom", `${photos.length} photo ${photos.length === 1 ? "puzzle" : "puzzles"}`, `<img class="collection-cover custom-cover" src="${photos[0].artwork.thumb}" alt="">`) : ""}
      ${collectionTile("favourites", "Favourites", `${favourites.size} saved`, `<span class="collection-cover favourites-cover" aria-hidden="true">${favourites.size ? "♥" : "♡"}</span>`)}
      </div>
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
  const shown = search(filters, attempts, [collection]).map(({ art }) => art);
  const saved = collection.pictures.filter(({ id }) => started.has(id)).length;
  return `<p class="collection-description">${collection.description}${saved ? ` · ${saved} with saved attempts` : ""}</p>
      ${needsClear ? "<p>Open Home to clear the damaged table.</p>" : ""}
      ${!navigator.onLine && available.length ? "<p>You’re offline. Reconnect for puzzles you haven’t downloaded.</p>" : ""}
      ${
        !available.length
          ? `<div class="destination-panel"><h3>No puzzles available here offline</h3>
          <p>Reconnect to download ${collection.title}, or choose a puzzle already on this device.</p>
          <button type="button" class="secondary" data-collection="dinosaurs">Find Dino Valley</button>
          <button type="button" class="secondary" data-show-downloaded>See downloaded puzzles</button>
        </div>`
          : shown.length
            ? `<div class="library-grid">${shown.map((art) => card(art, attempts, needsClear, favourites.has(art.id))).join("")}
          ${surprise(needsClear)}</div>`
            : `<div class="destination-panel library-empty"><p role="status">No puzzles match these filters.</p>${clearFilters}</div>`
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
