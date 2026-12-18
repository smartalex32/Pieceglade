import { showUpdateOnHome } from "./app-update";
import { holdPlayLock, releasePlayLock } from "./update-lock";
import { SaveUpdateError } from "./update-storage";
import "@fontsource/nunito/latin-400.css";
import "@fontsource/nunito/latin-700.css";
import "@fontsource/nunito/latin-900.css";
import "./style.css";
import "./appearance.css";
import "./library.css";
import { defaultLook, nubbin, resolveLook } from "./appearance";
import { navigation, type Destination } from "./appearance-shell";
import { appearanceSettings } from "./appearance-settings";
import {
  changeDownload,
  isDownloaded,
  offlineCollections,
  refreshCollections,
  renderDownloads,
} from "./offline-collections";
import { addOfflineHelp } from "./offline-help";
import {
  collections,
  findArtwork,
  pictureImage,
  pictureCredit,
  starter,
  type Artwork,
} from "./catalogue";
import {
  availablePictures,
  collectionButton,
  library,
  defaultFilters,
  hasFilters,
  libraryResults,
  progressText,
  watchThumbnails,
} from "./library";
import {
  TableConflict,
  ProfileError,
  createProfile,
  loadPlayers,
  loadActiveTable,
  profileLimit,
  newId,
  pieceCount,
  type TableCut,
  selectPlayer,
  savePlayerPreferences,
  writeTable,
  type Profile,
  type TableAttempt,
} from "./guest-save";
import { favouriteButton, loadFavourites, saveFavourite } from "./favourites";
import { grownUpGate } from "./grown-up-gate";
import { PinChanged } from "./household-pin";
import { playerPicker } from "./player-picker";
import {
  boardHeight,
  boardWidth,
  engineVersion,
  home,
  pieceHeight,
  pieces,
  piecePath,
  pieceWidth,
  place,
  fitsDrop,
} from "./puzzle";

import { defaultGrid, findGrid, gridPresets } from "./puzzle-grids";
import { chooseCut, gridLabel } from "./puzzle-setup";
import { seededEngineVersion } from "./seeded-cut";
import { mixLooseOrder, mixUpButton } from "./loose-pieces";
import { seededTable } from "./seeded-table";

const app = document.querySelector<HTMLElement>("#app")!;
const mark = `<svg aria-hidden="true" viewBox="0 0 48 48"><circle cx="24" cy="9" r="4.1" fill="#f47b3b" stroke="#1e2440" stroke-width="2.5"/><rect x="5" y="15" width="38" height="28" rx="8" fill="#1e2440"/><path fill="#6cbca5" d="M5 33q11-10 23-3 8 5 15 0v5a8 8 0 0 1-8 8H13a8 8 0 0 1-8-8Z"/><path fill="#157669" d="M5 38q11-8 23-3 8 4 15 1a8 8 0 0 1-8 7H13a8 8 0 0 1-8-5Z"/></svg>`;
const brand = `<div class="brand">${mark}<span>Piece<span class="wordmark-end">glade</span></span></div>`;
let profiles: Profile[] = [];
let activePlayer: Profile | null = null;
let guestLook = defaultLook;
let destination: Destination = 0;
let collection = collections[0];
let filters = { ...defaultFilters };
let favourites = new Set<string>();
let favouriteRead = 0;
const favouriteChannel = new BroadcastChannel("pieceglade-favourites");
const favouriteWrites = new Set<string>();
const playerId = () => activePlayer?.id ?? null;

const favouriteMessage = document.createElement("p");
favouriteMessage.className = "visually-hidden";
favouriteMessage.setAttribute("role", "status");
favouriteMessage.setAttribute("aria-label", "Favourites status");
function announceFavourite(message: string, visible = false) {
  favouriteMessage.classList.toggle("visually-hidden", !visible);
  favouriteMessage.classList.toggle("favourites-error", visible);
  favouriteMessage.textContent = message;
}
let pictureRequest = 0;
const look = () =>
  activePlayer ? (activePlayer.look ?? defaultLook) : guestLook;
const voice = () => resolveLook(look());
const tableLabel = () => (activePlayer ? "puzzle" : "Guest table");
let placed: ReadonlySet<number>;
let selected: number | undefined;
const starterOrder = [2, 0, 3, 1];
const fixedCut = { engineVersion, grid: "2x2" } as const;

function openingOrder(count: number) {
  const random = crypto.getRandomValues(new Uint32Array(count));
  const order = Array.from({ length: count }, (_, piece) => piece);
  for (let index = count - 1; index > 0; index--) {
    const swap = random[index] % (index + 1);
    [order[index], order[swap]] = [order[swap], order[index]];
  }
  return order;
}
let currentAttempt: TableAttempt | null = null;
const artOf = (attempt: TableAttempt | null) =>
  attempt ? findArtwork(attempt.artwork)! : starter;
let earlierAttempt: TableAttempt | null = null;
let revision: number | undefined;
let saving = false;
let notice = "";
let hasUnsavedChanges = false;
let needsClear = false;
let gesture:
  { id: number; x: number; y: number; proxy?: HTMLElement } | undefined;

const status = document.createElement("div");
status.className = "visually-hidden";
status.setAttribute("role", "status");
status.setAttribute("aria-label", "Puzzle progress");
const saveAnnouncements = document.createElement("div");
saveAnnouncements.className = "visually-hidden";
saveAnnouncements.setAttribute("role", "status");
saveAnnouncements.setAttribute("aria-label", "Guest save status");
app.before(status, saveAnnouncements, favouriteMessage);

function progressDots() {
  return `<div class="dots" aria-hidden="true">${pieces.map((_, index) => `<span class="${index < placed.size ? "filled" : ""}"></span>`).join("")}</div>`;
}

function clearGesture() {
  gesture?.proxy?.remove();
  gesture = undefined;
}

function boardPoint(event: MouseEvent, offset = 0) {
  const transform = app
    .querySelector<SVGSVGElement>(".board-image")
    ?.getScreenCTM();
  return (
    transform &&
    new DOMPoint(event.clientX, event.clientY - offset).matrixTransform(
      transform.inverse(),
    )
  );
}

function saveStatus() {
  if (saveAnnouncements.textContent !== notice)
    saveAnnouncements.textContent = notice;
  return `<p class="save-note">${saveMessage()}</p>`;
}

function saveMessage() {
  return (
    notice ||
    (currentAttempt && !hasUnsavedChanges
      ? `${activePlayer || look().appearance !== "playful" ? voice().saved : "Guest table saved."}`
      : "")
  );
}

async function persist(next: TableAttempt | null, pinRevision?: number) {
  if (revision === undefined) return false;
  saving = true;
  const openDialog = document.querySelector("dialog[open]");
  if (!openDialog) app.setAttribute("aria-busy", "true");
  const controls = app.querySelectorAll<HTMLButtonElement>(
    "button:not(:disabled)",
  );
  controls.forEach((button) => {
    button.disabled = true;
  });
  const pendingMessage = next
    ? `Saving ${tableLabel()}…`
    : `Clearing ${tableLabel()}…`;
  const saveNote =
    openDialog?.querySelector(".dialog-pending") ??
    app.querySelector(".save-note");
  if (saveNote) saveNote.textContent = pendingMessage;
  saveAnnouncements.textContent = pendingMessage;
  try {
    const saved = await writeTable(
      activePlayer?.id ?? null,
      revision,
      next,
      pinRevision,
    );
    revision = saved.revision;
    earlierAttempt = saved.earlier;
    notice = "";
    hasUnsavedChanges = false;
    needsClear = false;
    return true;
  } catch (error) {
    if (error instanceof TableConflict) {
      revision = undefined;
      notice = `The ${tableLabel()} changed in another tab. Reload to reopen the saved table.`;
    } else if (error instanceof PinChanged) {
      notice = error.message;
    } else {
      notice = next
        ? `The latest ${tableLabel()} changes are only in this tab. Keep it open to continue.`
        : `The ${tableLabel()} could not be cleared. Your saved progress is still available.`;
    }
    return false;
  } finally {
    saving = false;
    app.removeAttribute("aria-busy");
    controls.forEach((button) => {
      button.disabled = false;
    });
    window.setTimeout(reconcileLibraryAvailability, 0);
  }
}

function openDestination(next: Destination) {
  if (saving) return;
  destination = next;
  if (next === 0) welcome();
  else renderDestination();
  app.querySelector("h1")?.focus({ preventScroll: true });
  window.scrollTo(0, 0);
}

function shell(content: string, active: Destination | null) {
  if (active !== null && !hasUnsavedChanges) releasePlayLock();
  app.classList.add("appearance-shell");
  app.innerHTML = `${navigation(look(), active)}<div class="appearance-page">${content}</div>`;
  app
    .querySelectorAll<HTMLButtonElement>("[data-destination]")
    .forEach((button) => {
      button.addEventListener("click", () =>
        openDestination(Number(button.dataset.destination) as Destination),
      );
    });
}

function preferencesButton() {
  return '<button type="button" class="secondary preferences-button">Player preferences</button>';
}

function bindPreferencesButton() {
  const button = app.querySelector<HTMLButtonElement>(".preferences-button")!;
  button.addEventListener("click", () => {
    if (saving || document.querySelector("dialog[open]")) return;
    const initial = {
      age: activePlayer?.age,
      look: look(),
      help: activePlayer?.help,
    };
    appearanceSettings(
      initial,
      Boolean(activePlayer),
      async (preferences) => {
        const result = await changePlayer(() =>
          savePlayerPreferences(activePlayer?.id ?? null, initial, preferences),
        );
        activePlayer = result.player;
        profiles = result.profiles;
        guestLook = result.guestLook ?? defaultLook;
      },
      () => {
        applyAppearance();
        openDestination(destination);
        app.querySelector<HTMLButtonElement>(".preferences-button")?.focus();
      },
    );
  });
}

function applyAppearance() {
  document.documentElement.dataset.appearance = look().appearance;
}

function replacementDialog(art: Artwork) {
  return `<dialog class="replace-dialog" aria-labelledby="replace-title">
          <form method="dialog">
            <h2 id="replace-title">Start a different picture?</h2>
            <p>There is one table for this player. Starting <strong class="replacement-picture"></strong> replaces your ${art.title} table. Continuing on the new table can permanently remove the previous picture’s saved progress.</p>
            <button type="submit" class="secondary" autofocus>Keep current table</button>
            <button type="submit" class="primary" value="replace">Start new picture</button>
          </form>
        </dialog>`;
}

function renderDestination(manageOffline = false) {
  clearGesture();
  status.textContent = "";
  const style = voice();
  const art = artOf(currentAttempt);
  const finished =
    currentAttempt &&
    currentAttempt.placed.length === pieceCount(currentAttempt);
  const profile = destination === 3;
  const content = manageOffline
    ? offlineCollections()
    : destination === 1
      ? `${library(collection, filters)}
        ${replacementDialog(art)}`
      : destination === 2
        ? '<section class="destination-panel"><h2>Photo puzzles</h2><p>Making a puzzle from your photos is unavailable in this build.</p><button type="button" class="secondary browse-puzzles">Browse puzzles</button></section>'
        : `<section class="destination-panel">
          <h2>${look().appearance === "classic" ? "Current table" : style.rewards && currentAttempt ? art.title : style.rewards ? "Your rewards" : "Rewards are off"}</h2>
          <p>${currentAttempt ? (style.rewards && finished ? "Your current table is complete." : progressText(currentAttempt)) : style.rewards ? "Finish a picture to earn a reward." : look().appearance === "classic" ? "No puzzle started." : "You can turn rewards on in Player preferences."}</p>
          ${finished && style.rewards ? rewardStamp() : ""}
          ${finished ? '<button type="button" class="secondary catalog-play">See finished puzzle</button>' : '<button type="button" class="secondary browse-puzzles">Browse puzzles</button>'}
          <p class="picture-feedback" role="status"></p>
        </section>`;
  shell(
    `<section class="destination">
    <header class="destination-header"><h1 tabindex="-1">${manageOffline ? "Offline collections" : style.destinations[destination]}</h1>${playerButton()}</header>
    ${profile ? `<p class="profile-name"></p>${preferencesButton()}` : ""}
    ${content}
    ${saveStatus()}
  </section>`,
    destination,
  );
  bindPlayerButton();
  if (profile) {
    app.querySelector(".profile-name")!.textContent =
      activePlayer?.name ?? "Guest";
    bindPreferencesButton();
  }
  app
    .querySelector(".browse-puzzles")
    ?.addEventListener("click", () => openDestination(1));
  app
    .querySelector<HTMLButtonElement>(".catalog-play")
    ?.addEventListener("click", (event) => {
      void openPicture(art, event.detail === 0);
    });
  if (manageOffline) {
    const panel = app.querySelector<HTMLElement>(".offline-collections")!;
    renderDownloads(panel);
    void refreshCollections();
    panel
      .querySelector("[data-back-to-library]")!
      .addEventListener("click", () => {
        renderDestination();
        app.querySelector<HTMLButtonElement>("[data-manage-offline]")?.focus();
      });
    panel.addEventListener("click", (event) => {
      if (!(event.target instanceof Element)) return;
      const button = event.target.closest<HTMLButtonElement>(
        "[data-download-action]",
      );
      const id = button?.closest<HTMLElement>("[data-pack]")?.dataset.pack;
      if (id)
        void changeDownload(
          id,
          button?.dataset.downloadAction === "download" ? "download" : "remove",
        );
    });
  } else if (destination === 1) bindLibrary();
}

function showOfflineCollections() {
  destination = 1;
  renderDestination(true);
  app.querySelector("h1")?.focus({ preventScroll: true });
  window.scrollTo(0, 0);
}

function renderLibraryResults() {
  const results = app.querySelector<HTMLElement>(".library-results")!;
  results
    .closest(".library")!
    .toggleAttribute("data-filtering", hasFilters(filters));
  const html = document.createElement("div");
  html.innerHTML = libraryResults(
    collection,
    filters,
    currentAttempt,
    needsClear,
    favourites,
    voice().nubbin ? nubbin : "",
  );
  results.replaceChildren(html);
  const query = results.querySelector(".no-match-query");
  if (query && filters.query.trim())
    query.textContent = ` “${filters.query.trim()}”`;
  const liveCount = app.querySelector<HTMLElement>(".library-count")!;
  const count = results.querySelector(".results-count")?.textContent ?? "";
  if (liveCount.textContent !== count) liveCount.textContent = count;
  const feedback = app.querySelector<HTMLElement>(".picture-feedback")!;
  watchThumbnails(html, feedback, hasFilters(filters));
  app
    .querySelectorAll<HTMLButtonElement>(".collection-picker [data-collection]")
    .forEach((button) => {
      button.setAttribute(
        "aria-pressed",
        String(
          !hasFilters(filters) && button.dataset.collection === collection.id,
        ),
      );
    });
}

function bindLibrary() {
  const section = app.querySelector<HTMLElement>(".library")!;
  const search = section.querySelector<HTMLInputElement>(
    'input[type="search"]',
  )!;
  const category = section.querySelector<HTMLSelectElement>(
    '[data-library-filter="category"]',
  )!;
  const statusFilter = section.querySelector<HTMLSelectElement>(
    '[data-library-filter="status"]',
  )!;
  const size = section.querySelector<HTMLSelectElement>(
    '[data-library-filter="size"]',
  )!;
  const order = section.querySelector<HTMLSelectElement>(
    '[data-library-filter="order"]',
  )!;
  const onlyFavourites = section.querySelector<HTMLInputElement>(
    '[data-library-filter="favourites"]',
  )!;

  const onlyDownloaded = section.querySelector<HTMLInputElement>(
    '[data-library-filter="downloaded"]',
  )!;
  section
    .querySelector("[data-manage-offline]")!
    .addEventListener("click", showOfflineCollections);

  function syncControls() {
    search.value = filters.query;
    category.value = filters.category;
    statusFilter.value = filters.status;
    size.value = filters.size;
    order.value = filters.order;
    onlyFavourites.checked = filters.favourites;
    onlyDownloaded.checked = filters.downloaded;
  }

  function applyFilters() {
    pictureRequest++;
    section.querySelector(".picture-feedback")!.textContent = "";
    renderLibraryResults();
  }

  syncControls();
  renderLibraryResults();
  void refreshFavourites();
  void refreshCollections();
  section.addEventListener("input", (event) => {
    if (
      !(event.target instanceof HTMLElement) ||
      !event.target.matches("[data-library-filter]")
    )
      return;
    filters = {
      query: search.value,
      category: category.value,
      status: statusFilter.value,
      size: size.value,
      order: order.value,
      favourites: onlyFavourites.checked,
      downloaded: onlyDownloaded.checked,
    };
    applyFilters();
  });
  section.addEventListener("click", (event) => {
    if (!(event.target instanceof Element) || saving) return;
    const button = event.target.closest<HTMLButtonElement>("button");
    if (!button || button.disabled) return;
    if (button.hasAttribute("data-show-downloaded")) {
      filters = { ...defaultFilters, downloaded: true };
      syncControls();
      applyFilters();
      section.querySelector<HTMLElement>("#collection-title")?.focus();
    } else if (
      button.dataset.collection ||
      button.hasAttribute("data-clear-filters")
    ) {
      const next = button.dataset.collection;
      if (next) collection = collections.find((world) => world.id === next)!;
      else if (!navigator.onLine) collection = collections[0];
      filters = { ...defaultFilters };
      syncControls();
      applyFilters();
      if (next)
        section
          .querySelector<HTMLElement>("#collection-title")!
          .focus({ preventScroll: true });
      else search.focus();
    } else if (button.dataset.picture) {
      void openPicture(
        findArtwork(button.dataset.picture)!,
        event.detail === 0,
        "library",
      );
    } else if (button.classList.contains("surprise")) {
      const choices = availablePictures(collection);
      if (choices.length)
        void openPicture(
          choices[Math.floor(Math.random() * choices.length)],
          event.detail === 0,
          "library",
        );
    }
  });
}

function bindCollectionButtons() {
  app
    .querySelectorAll<HTMLButtonElement>("[data-collection]")
    .forEach((button) => {
      button.addEventListener("click", () => {
        if (saving) return;
        collection = collections.find(
          (world) => world.id === button.dataset.collection,
        )!;
        filters = { ...defaultFilters };
        openDestination(1);
      });
    });
}

async function refreshFavourites() {
  const id = playerId();
  const read = ++favouriteRead;
  try {
    const next = await loadFavourites(id);
    if (id !== playerId() || read !== favouriteRead) return;
    const changed =
      next.size !== favourites.size ||
      [...next].some((art) => !favourites.has(art));
    favourites = next;
    if (
      changed &&
      filters.favourites &&
      app.querySelector(".library-results")
    ) {
      const active = document.activeElement;
      const focused = active?.closest(".library-card");
      const control = active?.getAttribute("data-picture")
        ? "data-picture"
        : "data-favourite";
      const artwork = active?.getAttribute(control);
      renderLibraryResults();
      if (focused) {
        const replacement =
          artwork &&
          app.querySelector<HTMLElement>(
            `[${control}="${artwork}"]:not(:disabled)`,
          );
        (
          replacement || app.querySelector<HTMLElement>("#collection-title")
        )?.focus({ preventScroll: true });
      }
    }
    for (const button of app.querySelectorAll<HTMLButtonElement>(
      "[data-favourite]",
    )) {
      button.setAttribute(
        "aria-pressed",
        String(favourites.has(button.dataset.favourite!)),
      );
    }
  } catch {
    if (id === playerId() && read === favouriteRead)
      announceFavourite("Couldn’t open saved favourites. Try again.", true);
  }
}

favouriteChannel.addEventListener("message", ({ data }) => {
  if (data === playerId()) void refreshFavourites();
});
window.addEventListener("focus", () => void refreshFavourites());
app.addEventListener("click", async (event) => {
  if (!(event.target instanceof Element) || saving) return;
  const button = event.target.closest<HTMLButtonElement>("[data-favourite]");
  if (!button) return;
  const art = findArtwork(button.dataset.favourite!)!;
  const id = playerId();
  const key = JSON.stringify([id, art.id]);
  if (favouriteWrites.has(key)) return;
  favouriteWrites.add(key);
  button.setAttribute("aria-disabled", "true");
  announceFavourite("");
  const pressed = button.getAttribute("aria-pressed") !== "true";
  try {
    await saveFavourite(id, art.id, pressed);
    favouriteChannel.postMessage(id);
    if (id === playerId()) {
      announceFavourite(
        pressed
          ? `${art.title} added to favourites.`
          : `${art.title} removed from favourites.`,
      );
      await refreshFavourites();
    }
  } catch {
    if (id === playerId())
      announceFavourite("Couldn’t save this favourite. Try again.", true);
  } finally {
    favouriteWrites.delete(key);
    button.removeAttribute("aria-disabled");
  }
});

function rewardStamp() {
  return `<p class="reward-stamp"><span aria-hidden="true">★</span> ${artOf(currentAttempt).title} ${voice().reward}</p>`;
}

async function loadPicture(art: Artwork, request: number) {
  const feedback = app.querySelector<HTMLElement>(".picture-feedback");
  if (feedback) feedback.textContent = "";
  feedback?.parentElement?.querySelector(".picture-recovery")?.remove();
  if (art.id === starter.id) return true;
  const isCurrent = () => request === pictureRequest && feedback?.isConnected;
  const image = new Image();
  const timer = window.setTimeout(() => {
    if (feedback && isCurrent())
      feedback.textContent = `Loading ${art.title}. It will open when the picture is ready.`;
  }, 400);
  try {
    if (!navigator.onLine) {
      await refreshCollections();
      if (!isDownloaded(art)) throw new Error("Picture unavailable offline");
    }
    image.src = art.src;
    await image.decode();
    if (feedback && isCurrent()) feedback.textContent = "";
    return Boolean(isCurrent());
  } catch {
    if (feedback && isCurrent()) {
      feedback.textContent = `Couldn’t open ${art.title}. Reconnect and try again.${currentAttempt ? " Your saved table is still here." : ""}`;
      const recovery = document.createElement("div");
      recovery.className = "picture-recovery";
      const manage = document.createElement("button");
      manage.type = "button";
      manage.className = "secondary";
      manage.textContent = "Manage offline collections";
      manage.addEventListener("click", showOfflineCollections);
      recovery.append(manage);
      feedback.after(recovery);
    }
    return false;
  } finally {
    window.clearTimeout(timer);
  }
}

async function openPicture(
  art: Artwork,
  fromKeyboard: boolean,
  entry: "continue" | "library" | "change-size" = "continue",
) {
  if (saving || needsClear || document.querySelector("dialog[open]")) return;
  const page = app.firstElementChild;
  const previous = currentAttempt;
  const request = ++pictureRequest;
  const isCurrent = () =>
    request === pictureRequest &&
    page === app.firstElementChild &&
    previous === currentAttempt &&
    !saving;
  if (
    !(await loadPicture(art, request)) ||
    !isCurrent() ||
    document.querySelector("dialog[open]")
  )
    return;
  if (previous?.artwork === art.id && entry !== "change-size") {
    showAttempt(previous, fromKeyboard);
    return;
  }
  let cut: TableCut = fixedCut;
  if (entry !== "continue") {
    const last = previous ? findGrid(previous.grid) : undefined;
    const suggested = gridPresets.find(
      (grid) => grid.count === activePlayer?.help?.pieces,
    );
    const choice = await chooseCut(art, last ?? suggested ?? defaultGrid, last);
    if (!choice || !isCurrent()) return;
    if (!navigator.onLine && !(await loadPicture(art, request))) return;
    if (!isCurrent()) return;
    cut = choice;
  }
  const order =
    cut.engineVersion === seededEngineVersion
      ? openingOrder(findGrid(cut.grid)!.count)
      : starterOrder;
  if (previous) {
    const dialog = app.querySelector<HTMLDialogElement>(".replace-dialog")!;
    dialog.returnValue = "";
    dialog.querySelector(".replacement-picture")!.textContent = art.title;
    dialog.querySelector("#replace-title")!.textContent =
      previous.artwork === art.id
        ? "Start a different size?"
        : "Start a different picture?";
    dialog.addEventListener(
      "close",
      async () => {
        if (
          dialog.returnValue !== "replace" ||
          !dialog.isConnected ||
          !isCurrent()
        )
          return;
        const pinRevision = await grownUpGate("clear");
        if (
          pinRevision !== undefined &&
          isCurrent() &&
          (navigator.onLine || (await loadPicture(art, request))) &&
          isCurrent()
        )
          await start(art, fromKeyboard, cut, order, pinRevision);
      },
      { once: true },
    );
    dialog.showModal();
  } else {
    await start(art, fromKeyboard, cut, order);
  }
}

function welcome() {
  if (saving) return;
  clearGesture();
  status.textContent = "";
  destination = 0;
  applyAppearance();
  const art = artOf(currentAttempt);
  const settingUp = !activePlayer && profiles.length === 0 && !currentAttempt;
  shell(
    `<section class="welcome ${settingUp ? "first-launch" : currentAttempt ? "with-current" : ""}">
    <div class="welcome-copy">${brand}
      ${settingUp ? "" : playerButton()}
      <h1 tabindex="-1">${settingUp ? "Jigsaw puzzles for everyone at home." : look().appearance === "adventure" ? "Ready to explore?" : look().appearance === "classic" ? "Your puzzles" : "Let’s puzzle!"}</h1>
      <p>${currentAttempt ? `${art.title} · ${progressText(currentAttempt)}` : activePlayer ? "Start Dino Valley and see what fits." : "A little puzzle with a big picture. Start a guest table and see what fits."}</p>
      ${currentAttempt ? `<progress class="home-progress" aria-label="${art.title} progress" value="${currentAttempt.placed.length}" max="${pieceCount(currentAttempt)}"></progress>` : ""}
      <div class="welcome-actions">
        ${settingUp ? playerButton(true) : ""}
        <button class="${settingUp ? "secondary" : "primary"} welcome-play" type="button" ${needsClear ? "disabled" : ""}>${currentAttempt ? `Continue ${tableLabel()}` : activePlayer ? "Play Dino Valley" : "Just play"}</button>
        ${currentAttempt ? '<button class="secondary change-size" type="button">Choose a puzzle size</button>' : ""}
      </div>
      ${
        !activePlayer && currentAttempt
          ? profiles.length < profileLimit
            ? '<button class="keep-guest" type="button">Keep Guest as a profile</button>'
            : '<p class="guest-capacity">All eight player profiles are in use. Keeping the Guest table as a profile requires a free slot.</p>'
          : ""
      }
      ${revision !== undefined && (needsClear || (!activePlayer && currentAttempt)) ? `<button class="clear-table" type="button">Clear ${tableLabel()}</button>` : ""}
      ${earlierAttempt && revision !== undefined ? `<button class="earlier-table" type="button">Use earlier ${activePlayer ? "puzzle" : "Guest"} save</button>` : ""}
      <p class="picture-feedback" role="status"></p>
      ${saveStatus()}
      ${preferencesButton()}
    </div>
    <div class="preview">${pictureImage(art, "picture")}${pictureCredit(art)}</div>
    <section class="home-collections" aria-label="Picture collections">
      <div class="home-collections-header"><h2>${look().appearance === "playful" ? "Pick a picture world" : "Picture collections"}</h2>
        <button type="button" class="secondary home-browse">Browse all 12 collections</button></div>
      ${
        !settingUp && navigator.onLine
          ? `<div class="home-collection-grid">${collections
              .slice(0, 5)
              .map((world) => collectionButton(world))
              .join("")}</div>`
          : ""
      }
    </section>
    ${replacementDialog(art)}
    <dialog class="clear-dialog" aria-labelledby="clear-title">
      <form method="dialog">
        <h2 id="clear-title">Clear ${tableLabel()}?</h2>
        <p>This removes the saved ${tableLabel()} and its earlier recovery copy.</p>
        <button class="secondary" type="submit" autofocus>Keep playing</button>
        <button class="primary confirm-clear" type="button">Clear table</button>
        <p class="dialog-pending" role="status"></p>
      </form>
    </dialog>
    ${
      earlierAttempt
        ? `<dialog class="earlier-dialog" aria-labelledby="earlier-title">
      <form method="dialog">
        <h2 id="earlier-title">Use the earlier ${activePlayer ? "puzzle" : "Guest"} save?</h2>
        <p>${artOf(earlierAttempt).title} · ${progressText(earlierAttempt)}. Your current saved board stays available as the earlier copy.</p>
        <button class="secondary" type="submit" autofocus>Keep current table</button>
        <button class="primary confirm-earlier" type="button">Use earlier save</button>
        <p class="dialog-pending" role="status"></p>
      </form>
    </dialog>`
        : ""
    }
  </section>`,
    0,
  );
  bindPreferencesButton();
  bindCollectionButtons();
  app
    .querySelector(".home-browse")!
    .addEventListener("click", () => openDestination(1));
  addOfflineHelp(
    app.querySelector<HTMLElement>(".welcome-copy")!,
    revision !== undefined && !activePlayer && !currentAttempt && !needsClear,
  );
  bindPlayerButton();
  app
    .querySelector(".keep-guest")
    ?.addEventListener("click", () => void openPlayers(true));
  app
    .querySelector<HTMLButtonElement>(".welcome-play")!
    .addEventListener("click", (event) => {
      if (saving || needsClear) return;
      void openPicture(art, event.detail === 0);
    });

  app.querySelector(".change-size")?.addEventListener("click", (event) => {
    void openPicture(art, (event as MouseEvent).detail === 0, "change-size");
  });
  app.querySelectorAll<HTMLDialogElement>("dialog").forEach((dialog) => {
    dialog.addEventListener("cancel", (event) => {
      if (saving) event.preventDefault();
    });
  });

  const dialog = app.querySelector<HTMLDialogElement>(".clear-dialog")!;
  let clearPinRevision: number | undefined;
  app.querySelector(".clear-table")?.addEventListener("click", async () => {
    clearPinRevision = await grownUpGate("clear");
    if (clearPinRevision !== undefined) dialog.showModal();
  });
  app
    .querySelector<HTMLButtonElement>(".confirm-clear")!
    .addEventListener("click", async () => {
      if (saving || clearPinRevision === undefined) return;
      if (await persist(null, clearPinRevision)) {
        currentAttempt = null;
        notice = "";
      }
      welcome();
      app.querySelector<HTMLButtonElement>(".welcome-play")!.focus();
    });
  const olderDialog = app.querySelector<HTMLDialogElement>(".earlier-dialog");
  app
    .querySelector(".earlier-table")
    ?.addEventListener("click", () => olderDialog?.showModal());
  app
    .querySelector<HTMLButtonElement>(".confirm-earlier")
    ?.addEventListener("click", async () => {
      if (!earlierAttempt || saving) return;
      const chosen = earlierAttempt;
      const request = ++pictureRequest;
      if (chosen.artwork !== starter.id) {
        olderDialog!.close();
        const page = app.firstElementChild;
        if (
          !(await loadPicture(artOf(chosen), request)) ||
          request !== pictureRequest ||
          saving ||
          page !== app.firstElementChild ||
          earlierAttempt !== chosen ||
          document.querySelector("dialog[open]")
        )
          return;
      }
      const wasUnsaved = hasUnsavedChanges;
      if (await persist(chosen)) {
        currentAttempt = chosen;
        notice = `Earlier ${activePlayer ? "puzzle" : "Guest"} save opened. More recent moves may be missing from this board.`;
        showAttempt(chosen, true);
      } else {
        if (revision !== undefined) {
          notice = wasUnsaved
            ? "Could not open the earlier save. Your recent moves are still only in this tab."
            : "Could not open the earlier save. Your current saved table is still available.";
        }
        welcome();
        app.querySelector<HTMLButtonElement>(".welcome-play")!.focus();
      }
    });
  showUpdateOnHome(
    app.querySelector<HTMLElement>(".appearance-page")!,
    async () =>
      !saving && (!hasUnsavedChanges || (await persist(currentAttempt))),
    () =>
      !saving && !hasUnsavedChanges && !document.querySelector("dialog[open]"),
  );
}

async function showAttempt(attempt: TableAttempt, fromKeyboard: boolean) {
  const page = app.firstElementChild;
  if (!(await holdPlayLock()) || page !== app.firstElementChild) return;
  placed = new Set(attempt.placed);
  selected = undefined;
  if (placed.size === pieceCount(attempt)) {
    finish(fromKeyboard);
    return;
  }
  renderTable();
  app.scrollIntoView({ block: "start" });
  app.querySelector<HTMLElement>("h1")!.focus({ preventScroll: !fromKeyboard });
}

async function start(
  art: Artwork,
  fromKeyboard: boolean,
  cut: TableCut,
  order: number[],
  pinRevision?: number,
) {
  if (saving) return;
  const page = app.firstElementChild;
  if (!(await holdPlayLock()) || page !== app.firstElementChild || saving)
    return;
  const next = { ...cut, id: newId(), artwork: art.id, placed: [], order };
  const saved = await persist(next, pinRevision);
  if (!saved && currentAttempt && pinRevision !== undefined) {
    notice = `Couldn’t save the new picture. Your current table was kept. ${notice}`;
    if (destination === 0) welcome();
    else renderDestination();
    app.querySelector("h1")?.focus();
    return;
  }
  hasUnsavedChanges = !saved;
  currentAttempt = next;
  showAttempt(next, fromKeyboard);
}

function artworkLayer() {
  return `<image href="${artOf(currentAttempt).src}" width="${boardWidth}" height="${boardHeight}" />`;
}

function clippedPiece(piece: number, id: string) {
  const path = piecePath(piece);
  return `<defs><clipPath id="${id}"><path d="${path}" /></clipPath></defs>
    <g clip-path="url(#${id})">${artworkLayer()}</g><path class="piece-outline" d="${path}" />`;
}

function pieceImage(piece: number, id: string) {
  const { x, y } = home(piece);
  return `<svg aria-hidden="true" viewBox="${x - 75} ${y - 75} ${pieceWidth + 150} ${pieceHeight + 150}">${clippedPiece(piece, id)}</svg>`;
}

async function mixUp(event: MouseEvent) {
  if (saving || !currentAttempt) return;
  const order = mixLooseOrder(currentAttempt.order, placed);
  if (!order) return;
  // Save the permutation with the same attempt and placement snapshot.
  const next = { ...currentAttempt, order };
  hasUnsavedChanges = !(await persist(next));
  currentAttempt = next;
  selected = undefined;
  renderTable();
  if (event.detail === 0)
    app.querySelector<HTMLButtonElement>(".mix-up")!.focus();
}

function renderTable(justPlaced = false) {
  app.classList.remove("appearance-shell");
  clearGesture();
  const current = currentAttempt!;
  const total = pieceCount(current);
  status.textContent = `${placed.size} of ${total} pieces placed`;
  if (current.engineVersion === seededEngineVersion) {
    const header = `<header class="table-header"><button type="button" class="secondary home">Home</button>
      <h1 tabindex="-1">${artOf(current).title}</h1>
      <div class="table-player">${playerButton()}<p>${status.textContent}</p></div>
    </header>`;
    const table = seededTable(
      current,
      artOf(current),
      placed,
      header,
      saveStatus(),
    );
    app.innerHTML = table.markup;
    bindPlayerButton();
    app.querySelector(".home")!.addEventListener("click", welcome);
    table.bind(app, attempt);
    app
      .querySelector<HTMLButtonElement>(".mix-up")
      ?.addEventListener("click", mixUp);
    return;
  }
  app.innerHTML = `<section class="table">
    <header class="table-header"><button type="button" class="secondary home">Home</button>
      <h1 tabindex="-1">${artOf(currentAttempt).title}</h1>
      <div class="table-player">${playerButton()}<div class="progress">${progressDots()}</div></div>
    </header>
    <div class="play-area">
      <div class="board" role="group" aria-label="Puzzle board">
        <svg class="board-image" aria-hidden="true" viewBox="0 0 ${boardWidth} ${boardHeight}">
          <g class="ghost">${artworkLayer()}</g>
          ${pieces.map((_, piece) => (placed.has(piece) ? clippedPiece(piece, `placed-${piece}`) : `<path class="guide" data-shape="${piece}" d="${piecePath(piece)}"/>`)).join("")}
        </svg>
        ${pieces.map((name, piece) => `<button class="space" type="button" data-slot="${piece}" aria-label="${name} space" ${placed.has(piece) ? "disabled" : ""}></button>`).join("")}
      </div>
      <div class="shelf" role="group" aria-label="Loose pieces">
        ${currentAttempt!.order.map((piece) => `<div class="shelf-cell">${placed.has(piece) ? "" : `<button class="piece" type="button" data-piece="${piece}" aria-label="${pieces[piece]} piece" aria-pressed="${piece === selected}">${pieceImage(piece, `loose-${piece}`)}</button>`}</div>`).join("")}
      </div>
    </div>
    <div class="starter-table-tools">${mixUpButton(total - placed.size)}<p class="instruction">${voice().nubbin ? nubbin : ""} <span>${justPlaced ? `<strong>${voice().placed}</strong> ` : ""}Drag a piece, or tap it and then tap its space.</span></p>
      ${saveStatus()}
      ${pictureCredit(artOf(currentAttempt))}
    </div>
  </section>`;
  bindPlayerButton();
  app.querySelector(".home")!.addEventListener("click", welcome);
  app
    .querySelector<HTMLButtonElement>(".mix-up")!
    .addEventListener("click", mixUp);
  app.querySelector(".board")!.addEventListener("click", (event) => {
    if (selected === undefined || !(event instanceof MouseEvent)) return;
    if (event.detail === 0) {
      if (event.target instanceof HTMLButtonElement) {
        attempt(selected, Number(event.target.dataset.slot), true);
      }
      return;
    }
    const point = boardPoint(event);
    const shape = app.querySelector<SVGPathElement>(
      `[data-shape="${selected}"]`,
    );
    if (point && shape?.isPointInFill(point)) attempt(selected, selected);
  });
  app.querySelectorAll<HTMLButtonElement>("[data-piece]").forEach(bindPiece);
}

async function attempt(piece: number, slot: number, fromKeyboard = false) {
  if (saving || !currentAttempt) return;
  const next =
    currentAttempt.engineVersion === seededEngineVersion
      ? piece === slot && !placed.has(piece)
        ? new Set([...placed, piece])
        : placed
      : place(placed, piece, slot);
  if (next === placed) return;
  const attempt = { ...currentAttempt, placed: [...next] };
  hasUnsavedChanges = !(await persist(attempt));
  currentAttempt = attempt;
  placed = next;
  selected = undefined;
  if (placed.size === pieceCount(attempt)) {
    finish(fromKeyboard, true);
  } else {
    renderTable(true);
    if (fromKeyboard)
      app.querySelector<HTMLButtonElement>("[data-piece]")!.focus();
  }
}

function bindPiece(button: HTMLButtonElement) {
  const piece = Number(button.dataset.piece);

  function selectPiece() {
    selected = selected === piece ? undefined : piece;
    app.querySelectorAll<HTMLButtonElement>("[data-piece]").forEach((item) => {
      item.setAttribute(
        "aria-pressed",
        String(Number(item.dataset.piece) === selected),
      );
    });
  }

  button.addEventListener("click", (event) => {
    if (event.detail === 0) selectPiece();
  });

  button.addEventListener("pointerdown", (event) => {
    if (event.button !== 0 || !event.isPrimary || gesture || saving) return;
    gesture = { id: event.pointerId, x: event.clientX, y: event.clientY };
    button.setPointerCapture(event.pointerId);
  });

  button.addEventListener("pointermove", (event) => {
    if (!gesture || event.pointerId !== gesture.id) return;
    if (
      !gesture.proxy &&
      Math.hypot(event.clientX - gesture.x, event.clientY - gesture.y) < 8
    )
      return;
    if (!gesture.proxy) {
      const proxy = document.createElement("div");
      const board = app.querySelector(".board")!.getBoundingClientRect();
      proxy.className = "held-piece";
      proxy.style.width = `${(board.width * (pieceWidth + 150)) / boardWidth}px`;
      proxy.innerHTML = pieceImage(piece, `held-${piece}`);
      document.body.append(proxy);
      gesture.proxy = proxy;
    }
    gesture.proxy.style.left = `${event.clientX}px`;
    gesture.proxy.style.top = `${event.clientY - lift(event)}px`;
  });

  button.addEventListener("pointerup", (event) => {
    if (!gesture || event.pointerId !== gesture.id) return;
    const dragged = Boolean(gesture.proxy);
    clearGesture();
    if (!dragged) {
      const box = button.getBoundingClientRect();
      if (
        event.clientX >= box.left &&
        event.clientX <= box.right &&
        event.clientY >= box.top &&
        event.clientY <= box.bottom
      ) {
        selectPiece();
      }
      return;
    }
    const point = boardPoint(event, lift(event));
    if (point && fitsDrop(piece, point.x, point.y)) attempt(piece, piece);
  });

  for (const type of ["pointercancel", "lostpointercapture"] as const) {
    button.addEventListener(type, (event) => {
      if (gesture?.id === event.pointerId) clearGesture();
    });
  }
}

function lift(event: PointerEvent) {
  return event.pointerType === "touch" ? 24 : 0;
}

function finish(fromKeyboard: boolean, justFinished = false) {
  clearGesture();
  const style = voice();
  const classic = look().appearance === "classic";
  const art = artOf(currentAttempt);
  const current = currentAttempt!;
  const grid = findGrid(current.grid)!;
  status.textContent = `${placed.size} of ${grid.count} pieces placed`;
  shell(
    `<section class="finish ${style.rewards ? "with-reward" : ""} ${justFinished ? "just-finished" : ""}">
    <div class="preview">${pictureImage(art, "picture")}${pictureCredit(art)}</div>
    <div class="finish-copy">
      ${style.nubbin ? nubbin : ""}
      ${classic ? '<p class="finish-kicker">Complete</p>' : ""}
      <h1 tabindex="-1">${classic ? art.title : style.finish}</h1>
      <p>${classic ? `${grid.count} pieces · ${gridLabel(grid)}` : `${art.title} · all ${grid.count} pieces`}</p>
      ${classic || current.engineVersion === seededEngineVersion ? "" : `<div class="finish-progress">${progressDots()}</div>`}
      ${style.rewards ? rewardStamp() : ""}
      <div class="finish-actions">
        <button class="primary again" type="button">${style.replay}</button>
        <button class="secondary finish-browse" type="button">${classic ? "Browse library" : look().appearance === "playful" ? "Another picture" : "Explore pictures"}</button>
        ${favouriteButton(art.title, art.id, favourites.has(art.id), true)}
        <a class="save-picture" href="${art.src}" download="${art.filename}">${classic ? "Save image" : "Save as a picture"}</a>
      </div>
      ${playerButton()}
      ${saveStatus()}
    </div>
  </section>`,
    null,
  );
  app
    .querySelector<HTMLButtonElement>(".again")!
    .addEventListener("click", (event) => {
      const order = current.order;
      const cut =
        current.engineVersion === seededEngineVersion
          ? {
              engineVersion: current.engineVersion,
              grid: current.grid,
              artworkVersion: current.artworkVersion,
              seed: current.seed,
            }
          : fixedCut;
      void start(art, event.detail === 0, cut, [...order.slice(1), order[0]]);
    });
  app
    .querySelector(".finish-browse")!
    .addEventListener("click", () => openDestination(1));
  bindPlayerButton();
  void refreshFavourites();
  app.querySelector<HTMLElement>("h1")!.focus({ preventScroll: !fromKeyboard });
}

function playerButton(setup = false) {
  return setup
    ? '<button class="primary player-switch" type="button">Set up players</button>'
    : '<button class="player-switch current-player" type="button"></button>';
}

function bindPlayerButton() {
  const button = app.querySelector<HTMLButtonElement>(".player-switch")!;
  if (button.classList.contains("current-player")) {
    button.textContent = `${activePlayer?.name ?? "Guest"} ▾`;
    button.setAttribute(
      "aria-label",
      `Switch player, current player ${activePlayer?.name ?? "Guest"}`,
    );
  }
  button.addEventListener("click", () => void openPlayers());
}

function applyTable(
  loaded: Awaited<ReturnType<typeof loadActiveTable>>["state"],
) {
  currentAttempt = loaded.attempt;
  earlierAttempt = loaded.earlier;
  revision = loaded.revision;
  needsClear =
    loaded.revision !== undefined && loaded.damaged && !loaded.attempt;
  hasUnsavedChanges = false;
  saveAnnouncements.setAttribute(
    "aria-label",
    activePlayer ? "Puzzle save status" : "Guest save status",
  );
  notice = loaded.attempt
    ? "Continue from your last saved move. A piece you were moving returns to the shelf."
    : "";
  if (loaded.damaged) {
    notice =
      loaded.revision === undefined
        ? `Pieceglade could not open the saved ${tableLabel()}. You can play in this tab, but changes may not be saved.`
        : loaded.attempt
          ? "The latest save could not be read. The earlier save is ready. Your last move may be missing."
          : `The ${activePlayer ? "puzzle" : "Guest"} save could not be read. Clear the table before starting a new saved puzzle.`;
  }
}

async function openPlayers(keepGuest = false) {
  if (saving) return;
  const opener = app.querySelector(
    keepGuest ? ".keep-guest" : ".player-switch",
  );
  clearGesture();
  let inheritedGuestLook = guestLook;
  try {
    const roster = await loadPlayers();
    profiles = roster.profiles;
    inheritedGuestLook = roster.guestLook ?? defaultLook;
  } catch {
    // The picker can still show known players and report failed writes.
  }
  if (saving || !opener?.isConnected || document.querySelector("dialog[open]"))
    return;
  playerPicker(
    profiles,
    activePlayer?.id ?? null,
    {
      async select(id) {
        await saveBeforeSwitch();
        const result = await changePlayer(() => selectPlayer(id));
        profiles = result.profiles;
        guestLook = result.guestLook ?? defaultLook;
        activePlayer = profiles.find((profile) => profile.id === id) ?? null;
        applyTable(result.state);
        returnHomeAfterSwitch();
      },
      async create(details, converting, pinRevision) {
        if (converting && revision === undefined) {
          throw new Error(
            "Reload to open the saved Guest table before keeping it.",
          );
        }
        await saveBeforeSwitch(converting, pinRevision);
        const result = await changePlayer(() =>
          createProfile(
            details,
            converting ? revision : undefined,
            pinRevision,
          ),
        );
        profiles = result.profiles;
        activePlayer = result.profile;
        applyTable(result.state);
        returnHomeAfterSwitch();
      },
    },
    keepGuest,
    inheritedGuestLook,
  );
}

async function saveBeforeSwitch(keepingGuest = false, pinRevision?: number) {
  if (!hasUnsavedChanges) return;
  const saved = await persist(currentAttempt, pinRevision);
  saveAnnouncements.textContent = notice;
  app.querySelector(".save-note")!.textContent = saveMessage();
  if (saved) return;
  if (revision === undefined && !keepingGuest) {
    if (
      window.confirm(
        "This table could not be saved. Leave this player and discard changes made in this tab?",
      )
    )
      return;
    throw new Error(
      "Player change cancelled. Your current table is still open.",
    );
  }
  throw new Error(`Save this ${tableLabel()} before switching. ${notice}`);
}

async function changePlayer<T>(action: () => Promise<T>) {
  try {
    return await action();
  } catch (error) {
    if (error instanceof ProfileError || error instanceof PinChanged)
      throw error;
    if (error instanceof TableConflict) {
      throw new Error(
        "The Guest table changed in another tab. Reload before keeping it.",
      );
    }
    throw new Error("Pieceglade couldn’t save the player change. Try again.");
  }
}

function returnHomeAfterSwitch() {
  document.querySelector<HTMLDialogElement>(".player-dialog[open]")?.close();
  collection = collections[0];
  filters = { ...defaultFilters };
  favourites = new Set();
  announceFavourite("");
  void refreshFavourites();
  welcome();
  app.querySelector<HTMLButtonElement>(".welcome-play")!.focus();
}

function refreshLibraryAvailability() {
  const rendered = app.querySelector<HTMLElement>(".library");
  if (
    destination === 1 &&
    rendered &&
    rendered.dataset.online !== String(navigator.onLine) &&
    !saving &&
    !document.querySelector("dialog[open]")
  )
    renderDestination();
}

function refreshDownloadsUI() {
  const panel = app.querySelector<HTMLElement>(".offline-collections");
  if (panel) renderDownloads(panel);
  reconcileLibraryAvailability();
}

function reconcileLibraryAvailability() {
  refreshLibraryAvailability();
  refreshDownloadedPictures();
}

window.addEventListener("online", refreshDownloadsUI);
window.addEventListener("offline", refreshDownloadsUI);
window.addEventListener("offline-collections-change", () => {
  const panel = app.querySelector<HTMLElement>(".offline-collections");
  if (panel) renderDownloads(panel);
});
let downloadedPicturesChanged = false;

function refreshDownloadedPictures() {
  if (
    !downloadedPicturesChanged ||
    saving ||
    document.querySelector("dialog[open]")
  )
    return;
  downloadedPicturesChanged = false;
  if (app.querySelector(".library")) {
    const focused = document.activeElement;
    const results = app.querySelector(".library-results");
    const replacement =
      focused instanceof HTMLElement && results?.contains(focused)
        ? focused.getAttribute("aria-label")
        : null;
    if (!navigator.onLine) {
      const picker = app.querySelector(".collection-picker")!;
      const selected = (focused as HTMLElement | null)?.dataset.collection;
      picker.innerHTML = collections
        .map((world) => collectionButton(world))
        .join("");
      if (selected)
        picker
          .querySelector<HTMLButtonElement>(`[data-collection="${selected}"]`)
          ?.focus({ preventScroll: true });
    }
    renderLibraryResults();
    if (replacement) {
      const next = [
        ...app.querySelectorAll<HTMLButtonElement>(".library-results button"),
      ].find(
        (button) =>
          button.getAttribute("aria-label") === replacement && !button.disabled,
      );
      (next ?? app.querySelector<HTMLElement>("#collection-title"))?.focus({
        preventScroll: true,
      });
    }
  }
}

window.addEventListener("offline-pictures-change", () => {
  downloadedPicturesChanged = true;
  refreshDownloadedPictures();
});
document.addEventListener(
  "close",
  () => window.setTimeout(reconcileLibraryAvailability, 0),
  true,
);

async function reopen() {
  app.textContent = "Checking saved tables…";
  try {
    const loaded = await loadActiveTable();
    profiles = loaded.profiles;
    activePlayer = loaded.player;
    guestLook = loaded.guestLook ?? defaultLook;
    applyTable(loaded.state);
  } catch (error) {
    if (error instanceof SaveUpdateError) {
      app.innerHTML = `<section class="update-recovery" aria-labelledby="update-recovery-title">
        <h1 id="update-recovery-title" tabindex="-1">Saved puzzles couldn’t be opened</h1>
        <p>Pieceglade couldn’t finish checking your saves. Your saved puzzles are still on this device. Try opening them again.</p>
        <button type="button" class="primary">Try again</button>
      </section>`;
      app.querySelector("h1")!.focus();
      app
        .querySelector("button")!
        .addEventListener("click", () => location.reload());
      return;
    }
    notice = `Pieceglade could not open the saved ${tableLabel()}. You can play in this tab, but changes may not be saved.`;
  }
  await refreshFavourites();
  welcome();
}

void reopen();
