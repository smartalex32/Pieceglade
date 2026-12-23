import nubbin from "./nubbin-celebration.svg?raw";
import {
  attemptStartError,
  createAttempt,
  fixedCut,
  openingOrder,
  replayOrder,
  seededAttemptCut,
  type AttemptCut,
} from "./attempt-start";
import { achievementProgress } from "./achievements";
import type { PlayActivity } from "./active-play";
import { bindTableActivity } from "./table-activity";
import { emptyLayout } from "./attempt-layout";
import { showUpdateOnHome } from "./app-update";
import { holdPlayLock, releasePlayLock } from "./update-lock";
import { SaveUpdateError } from "./update-storage";
import "@fontsource/nunito/latin-400.css";
import "@fontsource/nunito/latin-700.css";
import "@fontsource/nunito/latin-800.css";
import "@fontsource/nunito/latin-900.css";
import "./style.css";
import "./appearance.css";
import "./sticker-album.css";
import { mountStickerAlbum } from "./sticker-album";
import "./library.css";
import "./attempt-library.css";
import "./play-controls.css";
import {
  bindCompactPlayroom,
  applyTableColor,
  bindLiveHelp,
  boardChoices,
  boardException,
  boardHelpSnapshot,
  boardMode,
  liveHelpMarkup,
  puzzleSettingsButton,
} from "./play-controls";
import {
  isPhotoId,
  photoPuzzle,
  photoPuzzles,
  setPhotoPuzzles,
  type ListedPhoto,
} from "./photo-puzzles";
import { renderPhoto } from "./photo-render";
import type { PhotoOutput } from "./photo-import-worker";
import {
  deletePhotoPuzzle,
  mountPhotoImport,
  renderPhotoLists,
} from "./photo-import";
import { mountPuzzleOffline } from "./puzzle-offline";
import { editPlayPermissions } from "./play-permissions";
import {
  effectiveLiveHelp,
  newPlayDefaults,
  permittedGrids,
  quickPlayGrid,
  type PlayOwner,
  type PlayPreferences,
} from "./play-rules";
import {
  attemptCards,
  attemptHistory,
  boardPreview,
  isFinished,
  isPaused,
  paintPreviews,
} from "./attempt-library";
import { appearanceChoices } from "./appearance-form";
import { defaultLook, resolveLook } from "./appearance";
import { navigation, type Destination } from "./appearance-shell";
import { appearanceSettings } from "./appearance-settings";
import { confirmAction } from "./confirm-dialog";
import {
  changeDownload,
  confirmCollectionRemoval,
  isDownloaded,
  offlineCollections,
  refreshCollections,
  renderDownloads,
  downloadAllCollections,
  stopDownloadingAll,
} from "./offline-collections";
import { addOfflineHelp } from "./offline-help";
import {
  collections,
  achievementCatalogue,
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
  showsResults,
  viewTitle,
  libraryResults,
  progressText,
  watchThumbnails,
  type LibraryFilters,
} from "./library";
import {
  checkpointPlayActivity,
  TableConflict,
  createProfile,
  loadPlayers,
  loadActiveTable,
  photoChangeKey,
  journalChangeKey,
  readPhotoChange,
  readPhotoLibraryState,
  restoreClearedBoard,
  storageUndoMs,
  profileLimit,
  type SavedAttempt,
  newId,
  pieceCount,
  selectPlayer,
  savePlayerPreferences,
  stepTable,
  resumeTable,
  writeTable,
  type Profile,
  type TableAttempt,
} from "./guest-save";
import {
  TableSave,
  changePlayer,
  type SavedTableState,
} from "./table-save-lifecycle";
import type { Completion } from "./completions";
import { finishActivity } from "./finish-activity";
import { mountJournal } from "./journal";
import { finishReward, pictureRewards } from "./picture-rewards";
import { favouriteButton, loadFavourites, saveFavourite } from "./favourites";
import { grownUpGate } from "./grown-up-gate";
import { isGrownUpAge } from "./player-roster";
import { readPin } from "./household-pin";
import { pinKey } from "./save-keys";
import { readOrWrite } from "./save-transaction";
import {
  avatar,
  dismissPlayerMenu,
  guestAvatar,
  playerPicker,
} from "./player-picker";
import { makeSteps } from "./make-view";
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

import {
  currentGrid,
  defaultGrid,
  findGrid,
  type GridPreset,
} from "./puzzle-grids";
import { chooseCut } from "./puzzle-setup";
import { seededEngineVersion } from "./seeded-cut";
import { addToolbarIcons, seededTable } from "./seeded-table";
import {
  accessibilityFields,
  applyTableAccessibility,
  readAccessibilityFields,
  readTableAccessibility,
  type TableAccessibility,
} from "./table-accessibility";
import { studioView, tableViewFields } from "./studio-tools";
import "./table-accessibility.css";
import { requirePlayWidth } from "./orientation";
import { openBackupRestore } from "./backup-restore";
import { openStoragePanel } from "./storage-panel";
import {
  bindHistoryControls,
  historyControls,
  type HistoryDirection,
} from "./history-controls";

const app = document.querySelector<HTMLElement>("#app")!;
document.addEventListener(
  "pointerdown",
  () => document.documentElement.setAttribute("data-pointer-input", ""),
  { capture: true, passive: true },
);
document.addEventListener(
  "keydown",
  () => document.documentElement.removeAttribute("data-pointer-input"),
  { capture: true },
);
function backdropDialog({ target, clientX, clientY }: MouseEvent) {
  if (
    !(target instanceof HTMLDialogElement) ||
    !target.matches("[data-dismiss-outside]:modal")
  )
    return;
  const { left, top, right, bottom } = target.getBoundingClientRect();
  if (clientX < left || clientX > right || clientY < top || clientY > bottom)
    return target;
}

let pressedBackdrop: HTMLDialogElement | undefined;
document.addEventListener(
  "pointerdown",
  (event) => {
    if (event.isPrimary) pressedBackdrop = backdropDialog(event);
  },
  { capture: true, passive: true },
);
document.addEventListener(
  "pointercancel",
  () => {
    pressedBackdrop = undefined;
  },
  { capture: true, passive: true },
);
document.addEventListener(
  "click",
  (event) => {
    const startedOn = pressedBackdrop;
    pressedBackdrop = undefined;
    if (!(event.target instanceof Element)) return;
    const modalOpen = Boolean(document.querySelector("dialog:modal"));
    const players = app.querySelector<HTMLDialogElement>(".player-menu[open]");
    if (
      !modalOpen &&
      players &&
      !players.parentElement!.contains(event.target) &&
      !dismissPlayerMenu(players)
    ) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    if (event.detail === 0) return;

    if (modalOpen) {
      const dialog = backdropDialog(event);
      if (
        dialog &&
        dialog === startedOn &&
        dialog.dispatchEvent(new Event("cancel", { cancelable: true }))
      )
        dialog.close();
      return;
    }

    for (const menu of app.querySelectorAll<HTMLDetailsElement>(
      ".home-disclosure[open]",
    ))
      if (!menu.contains(event.target)) menu.open = false;

    if (
      filtersOpen &&
      app.querySelector(".library") &&
      !event.target.closest(
        ".library-filters, [data-toggle-filters], .library-active-filters",
      )
    )
      toggleLibraryFilters(false);
  },
  { capture: true },
);

const brand = `<div class="brand"><span aria-hidden="true">${nubbin}</span><span>Piece<span class="wordmark-end">glade</span></span></div>`;
let profiles: Profile[] = [];
let activePlayer: Profile | null = null;
let guestLook = defaultLook;
let guestPlay: PlayPreferences | undefined;
let guestRecentGrids: string[] | undefined;
let refreshOpenHelp: (() => void) | undefined;
const playChannel = new BroadcastChannel("pieceglade-play-settings");
let guestAccessibility: TableAccessibility | undefined;
const playerAccessibility = () =>
  activePlayer ? activePlayer.accessibility : guestAccessibility;
const tableAccessibility = () => readTableAccessibility(playerAccessibility());
let destination: Destination = 0;
let libraryView = "";
let filters = { ...defaultFilters };
let filtersOpen = false;
type LibraryPosition = { scroll: number; focus?: string };
let libraryPosition: LibraryPosition = { scroll: 0 };
let gridPosition: LibraryPosition = { scroll: 0 };
let beforeResults: LibraryPosition = { scroll: 0 };
let libraryFocus: string | undefined;

let favourites = new Set<string>();
let favouriteRead = 0;
const favouriteChannel = new BroadcastChannel("pieceglade-favourites");
const favouriteWrites = new Set<string>();
const playerId = () => activePlayer?.id ?? null;
const owner = (): PlayOwner =>
  activePlayer
    ? {
        kind: "named",
        preferences: activePlayer,
        permissions: activePlayer.permissions,
      }
    : { kind: "guest", preferences: guestPlay };
let playRead = 0;

async function refreshPlaySettings() {
  const id = playerId();
  const analytics = owner().preferences?.performanceAnalytics !== false;
  const rewards = voice().rewards;
  const request = ++playRead;
  const roster = await loadPlayers();
  if (request !== playRead || id !== playerId()) return;
  profiles = roster.profiles;
  if (id === null) {
    guestPlay = roster.guestPlay;
    guestRecentGrids = roster.guestRecentGrids;
  } else {
    const player = profiles.find((profile) => profile.id === id);
    if (player && activePlayer) {
      activePlayer = { ...player, look: activePlayer.look };
    }
  }
  if (app.querySelector(".board-help")) refreshOpenHelp?.();
  tableActivity?.update();
  if (
    app.querySelector(".journal") &&
    (analytics !== (owner().preferences?.performanceAnalytics !== false) ||
      rewards !== voice().rewards)
  )
    renderJournal();
}

function syncPlaySettings() {
  void refreshPlaySettings().catch(() => {});
}
playChannel.addEventListener("message", syncPlaySettings);
window.addEventListener("focus", syncPlaySettings);
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) syncPlaySettings();
});

function acceptProfile(player: Profile) {
  ++playRead;
  if (activePlayer?.id === player.id) activePlayer = player;
  profiles = profiles.map((profile) =>
    profile.id === player.id ? player : profile,
  );
  playChannel.postMessage("changed");
  if (app.querySelector(".board-help")) refreshOpenHelp?.();
  tableActivity?.update();
}

async function saveTimer(visible: boolean) {
  const initial = { ...owner().preferences, look: look() };
  const result = await savePlayerPreferences(playerId(), initial, {
    ...initial,
    showTimer: visible,
  });
  if (result.player) acceptProfile(result.player);
  else {
    ++playRead;
    guestPlay = result.guestPlay;
    playChannel.postMessage("changed");
  }
}

const exceptionLabel = (attempt: TableAttempt) =>
  boardException(owner(), attempt);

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
const randomWords = (count: number) =>
  crypto.getRandomValues(new Uint32Array(count));

const artOf = (attempt: TableAttempt | null) =>
  (attempt && findArtwork(attempt.artwork)) || starter;
const tableSave = new TableSave(playerId, retryQuotaSave, {
  stepTable,
  resumeTable,
  writeTable,
});
let viewingPaused = false;
const savedBoards = () =>
  tableSave.currentAttempt
    ? [
        {
          attempt: tableSave.currentAttempt,
          touched: tableSave.touched,
          created: tableSave.created,
        },
        ...tableSave.archived,
      ]
    : tableSave.archived;
const isOnHold = (entry: SavedAttempt) =>
  !isFinished(entry.attempt) && isPaused(entry);

async function retryQuotaSave() {
  if (!tableSave.pendingMove || !tableSave.currentAttempt) return;
  if (tableSave.saving) {
    tableSave.scheduleQuotaRetry();
    return;
  }
  const saved = await persist(tableSave.pendingMove);
  if (saved && app.querySelector(".finish")) finish(saved.newFinish);
  else {
    syncSaveStatus();
    refreshTableHistory?.();
  }
}

let gesture:
  | {
      id: number;
      x: number;
      y: number;
      source: HTMLButtonElement;
      proxy?: HTMLElement;
    }
  | undefined;

const status = document.createElement("div");
status.className = "visually-hidden";
status.setAttribute("role", "status");
status.setAttribute("aria-label", "Puzzle progress");
const saveAnnouncements = document.createElement("div");
saveAnnouncements.className = "visually-hidden";
saveAnnouncements.setAttribute("role", "status");
saveAnnouncements.setAttribute("aria-label", "Guest save status");
const historyAnnouncements = document.createElement("div");
historyAnnouncements.className = "visually-hidden";
historyAnnouncements.setAttribute("role", "status");
historyAnnouncements.setAttribute("aria-label", "Move history status");
const rewardAnnouncements = document.createElement("div");
rewardAnnouncements.className = "visually-hidden";
rewardAnnouncements.setAttribute("role", "status");
rewardAnnouncements.setAttribute("aria-label", "New picture rewards");
app.before(
  status,
  saveAnnouncements,
  historyAnnouncements,
  rewardAnnouncements,
  favouriteMessage,
);

function clearGesture(restoreSource = true) {
  gesture?.proxy?.remove();
  if (restoreSource) gesture?.source.classList.remove("carrying");
  gesture = undefined;
  refreshTableHistory?.();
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

let studioSave:
  { attemptId: string; timeout: number; announced?: string } | undefined;

function clearStudioSave() {
  if (!studioSave) return;
  window.clearTimeout(studioSave.timeout);
  if (saveAnnouncements.textContent === studioSave.announced)
    saveAnnouncements.textContent = "";
  studioSave = undefined;
}

function syncStudioSave() {
  if (
    !studioSave ||
    studioSave.attemptId !== tableSave.currentAttempt?.id ||
    tableSave.notice
  )
    return;
  if (studioSave.announced || !app.querySelector(".studio-fitted")) return;
  studioSave.announced = savedCopy();
  saveAnnouncements.textContent = studioSave.announced;
}

function announceSaveNotice() {
  const message = tableSave.notice || studioSave?.announced || "";
  if (saveAnnouncements.textContent !== message)
    saveAnnouncements.textContent = message;
}

function quotaStatus() {
  return `<div class="quota-warning" ${tableSave.pendingMove ? "" : "hidden"}>
    <p>${tableSave.pendingMove ? tableSave.notice : ""}</p>
    <button type="button" class="secondary storage-recovery" data-open-storage>Free up space</button>
  </div>`;
}

function saveStatus(onTable = false) {
  announceSaveNotice();
  return `<p class="save-note" ${tableSave.pendingMove ? "hidden" : ""} ${tableSave.notice ? 'data-save-warning tabindex="0"' : "data-save-idle"}>${saveMessage()}</p>
    ${onTable ? "" : quotaStatus()}`;
}

function syncSaveStatus() {
  const note = app.querySelector(".save-note");
  if (note) {
    note.textContent = saveMessage();
    note.toggleAttribute("hidden", Boolean(tableSave.pendingMove));
    note.toggleAttribute("data-save-idle", !tableSave.notice);
    note.toggleAttribute("data-save-warning", !!tableSave.notice);
    if (tableSave.notice) note.setAttribute("tabindex", "0");
    else note.removeAttribute("tabindex");
  }
  const quota = app.querySelector<HTMLElement>(".quota-warning");
  if (quota) {
    quota.hidden = !tableSave.pendingMove;
    quota.querySelector("p")!.textContent = tableSave.pendingMove
      ? tableSave.notice
      : "";
  }
  announceSaveNotice();
  syncStudioSave();
}

// Guest saving is quiet: only progress, errors and recovery speak.
function savedCopy() {
  return activePlayer ? voice().saved : "";
}

function saveMessage() {
  return (
    tableSave.notice ||
    (tableSave.currentAttempt && !tableSave.hasUnsavedChanges
      ? savedCopy()
      : "")
  );
}

let tableActivity: ReturnType<typeof bindTableActivity> | undefined;
let activityWrite: Promise<boolean> | undefined;
let savedActivity: PlayActivity | undefined;

async function saveActivity(end = false): Promise<boolean> {
  while (activityWrite) await activityWrite;
  const board = tableSave.currentAttempt;
  if (!tableActivity || !board || tableActivity.id !== board.id) return true;
  if (tableSave.revision === undefined || tableSave.saving) return false;
  if (tableSave.hasUnsavedChanges) return false;
  const activity = tableActivity.snapshot(end);
  const signature = JSON.stringify(activity);
  if (!activity.highestHelp || signature === JSON.stringify(savedActivity))
    return true;
  const tracker = tableActivity;
  activityWrite = checkpointPlayActivity(
    playerId(),
    tableSave.revision,
    board.id,
    activity,
    tracker.trackingRevision(),
  )
    .then((saved) => {
      tableSave.revision = saved.revision;
      tracker.accepted(saved.activity);
      savedActivity = saved.activity;
      if (JSON.stringify(savedActivity) !== signature) syncPlaySettings();
      return true;
    })
    .catch((error) => {
      if (error instanceof TableConflict) {
        tableSave.markActivityConflict();
      } else {
        tableSave.notice = "Couldn’t save active play. Try again.";
      }
      clearStudioSave();
      syncSaveStatus();
      return false;
    })
    .finally(() => {
      activityWrite = undefined;
    });
  return activityWrite;
}

function stopTableActivity() {
  if (
    tableSave.currentAttempt &&
    tableSave.currentAttempt.id === tableActivity?.id
  )
    tableSave.currentAttempt = {
      ...tableSave.currentAttempt,
      activity: savedActivity,
    };
  tableActivity?.dispose();
  tableActivity = undefined;
}

async function leaveTable() {
  if (tableSave.saving) return;
  tableActivity?.snapshot(true);
  await saveActivity(true);
  if (tableSave.saving) return;
  if (!tableSave.pendingMove) stopTableActivity();
  welcome();
}

function persist(
  next: TableAttempt | null,
  pinRevision?: number,
  resumeId?: string,
  history?: { direction: HistoryDirection; id: string },
  recover = false,
) {
  let controls: NodeListOf<HTMLButtonElement>;
  return tableSave.persist(
    { next, pinRevision, resumeId, history, recover },
    {
      prepare(next) {
        const tracker =
          tableActivity &&
          tableActivity.id === (history?.id ?? next?.id) &&
          !recover
            ? tableActivity
            : undefined;
        const historyActivity = history ? tracker?.snapshot() : undefined;
        if (next && tracker) {
          const activity = tracker.snapshot(isFinished(next));
          if (activity.highestHelp) next = { ...next, activity };
          if (isFinished(next) && !tableSave.pendingMove) tracker.dispose();
        }
        const trackingRevision = tracker?.trackingRevision();

        const acceptActivity =
          tracker &&
          ((saved: TableAttempt | null) => {
            tracker.accepted(saved?.activity);
            savedActivity = saved?.activity;
            if (
              JSON.stringify(savedActivity) !==
              JSON.stringify(historyActivity ?? next?.activity)
            )
              syncPlaySettings();
          });
        return {
          next,
          historyActivity,
          trackingRevision,
          activityWrite,
          acceptActivity,
        };
      },
      begin(pendingMessage) {
        app.querySelectorAll("[data-history]").forEach((button) => {
          button.setAttribute("aria-disabled", "true");
        });
        const openDialog = document.querySelector("dialog[open]");
        if (!openDialog) app.setAttribute("aria-busy", "true");
        controls = app.querySelectorAll<HTMLButtonElement>(
          "button:not(:disabled):not([data-history]):not([data-studio-view])",
        );
        controls.forEach((button) => {
          button.disabled = true;
        });
        const saveNote = app.querySelector(".save-note");
        const pendingNote =
          openDialog?.querySelector(".dialog-pending") ??
          (saveNote?.closest(".table") ? null : saveNote);
        // A quiet save leaves any failure or retry notice in place.
        if (!pendingMessage) return;
        if (pendingNote) {
          pendingNote.removeAttribute("data-save-idle");
          pendingNote.textContent = pendingMessage;
        }
        saveAnnouncements.textContent = pendingMessage;
      },
      saved(saved) {
        if (
          !resumeId &&
          !tableSave.notice &&
          saved.attempt &&
          boardMode(saved.attempt) === "Studio" &&
          !isFinished(saved.attempt)
        ) {
          clearStudioSave();
          studioSave = {
            attemptId: saved.attempt.id,
            timeout: window.setTimeout(clearStudioSave, 3000),
          };
        } else if (tableSave.notice) clearStudioSave();
      },
      failed: clearStudioSave,
      end() {
        app.removeAttribute("aria-busy");
        app
          .querySelector(".save-note")
          ?.toggleAttribute("data-save-warning", !!tableSave.notice);
        controls.forEach((button) => {
          button.disabled = false;
        });
        window.setTimeout(reconcileLibraryAvailability, 0);
      },
    },
  );
}

function openDestination(next: Destination, resetLibrary = false) {
  if (tableSave.saving) return;
  if (next === 1 && resetLibrary) resetLibraryView();
  destination = next;
  viewingPaused = false;
  if (next === 0) welcome();
  else renderDestination();
  if (next === 1) restoreLibraryPosition(libraryPosition);
  else {
    app.querySelector("h1")?.focus({ preventScroll: true });
    window.scrollTo(0, 0);
    const earned = app.querySelector<HTMLButtonElement>(
      ".sticker-album [data-earned-now]",
    );
    if (earned) {
      earned.focus({ preventScroll: true });
      const band = earned.closest(".album-band");
      if (band && band.getBoundingClientRect().bottom > window.innerHeight)
        band.scrollIntoView({ block: "start" });
    }
  }
}

let closePhotoImport: (() => void) | undefined;
let photoBoard: { id: string; grid: string; url: string } | undefined;

let photoRender: { id: string; controller: AbortController } | undefined;

async function preparePhotoBoard(photo: ListedPhoto, grid: GridPreset) {
  photoRender?.controller.abort();
  const run = { id: photo.id, controller: new AbortController() };
  photoRender = run;
  try {
    return await renderPhoto(photo.master, grid, {
      signal: run.controller.signal,
    });
  } finally {
    if (photoRender === run) photoRender = undefined;
  }
}

function clearPhotoBoard() {
  if (photoBoard) URL.revokeObjectURL(photoBoard.url);
  photoBoard = undefined;
}

let photoLibraryVersion = readPhotoChange();
let photoLibraryRead = 0;

async function syncPhotoLibrary(force = false) {
  const version = readPhotoChange();
  if (!force && version !== undefined && version === photoLibraryVersion)
    return;
  const id = playerId();
  const request = ++photoLibraryRead;
  const loaded = await readPhotoLibraryState(id);
  if (request !== photoLibraryRead || id !== playerId()) return;
  if (!loaded.playerExists) {
    stopTableActivity();
    location.reload();
    return;
  }
  photoLibraryVersion = version;
  const visible = new Set(loaded.photos.map(({ id }) => id));
  const removed = new Set(
    photoPuzzles()
      .map(({ photo }) => photo.id)
      .filter((id) => !visible.has(id)),
  );
  setPhotoPuzzles(loaded.photos);
  if (photoRender && removed.has(photoRender.id))
    photoRender.controller.abort();
  if (photoBoard && removed.has(photoBoard.id)) clearPhotoBoard();
  if (removed.size) {
    ++pictureRequest;
    const tableRemoved =
      tableSave.currentAttempt && removed.has(tableSave.currentAttempt.artwork);
    if (tableRemoved) {
      applyTable(loaded.state);
      void releasePlayLock();
    } else {
      tableSave.archived = tableSave.archived.filter(
        ({ attempt }) => !removed.has(attempt.artwork),
      );
      if (
        tableSave.earlierAttempt &&
        removed.has(tableSave.earlierAttempt.artwork)
      ) {
        tableSave.earlierAttempt = loaded.state.earlier;
      }
      tableSave.completions = loaded.state.completions;
      tableSave.rewardHistory = loaded.state.rewardHistory;
      tableSave.achievementEvidence = loaded.state.achievements;
    }
    for (const id of removed) favourites.delete(id);
    if (
      (tableRemoved || !app.querySelector(".table-header")) &&
      !app.querySelector(".offline-collections")
    ) {
      clearGesture();
      refreshOpenHelp = refreshTableHistory = undefined;
      for (const canvas of app.querySelectorAll("canvas"))
        canvas.width = canvas.height = 1;
      for (const dialog of document.querySelectorAll<HTMLDialogElement>(
        "dialog[open]",
      )) {
        if (dialog.querySelector("#manage-photo-title, #grown-up-title"))
          continue;
        dialog.close();
      }
      if (app.querySelector(".journal")) renderJournal();
      else if (app.querySelector(".destination")) renderDestination();
      else welcome();
    }
  }
  const library = app.querySelector<HTMLElement>(".library-photo-puzzles");
  if (library) showLibraryPhotos(library);
  app.querySelector(".photo-import")?.dispatchEvent(new Event(photoChangeKey));
}

const checkPhotoLibrary = () => void syncPhotoLibrary().catch(() => {});
window.addEventListener(
  photoChangeKey,
  () => void syncPhotoLibrary(true).catch(() => {}),
);
window.addEventListener("storage", (event) => {
  if (event.key === photoChangeKey) checkPhotoLibrary();
});
window.addEventListener("focus", checkPhotoLibrary);
window.addEventListener("pageshow", (event) => {
  if (event.persisted) void syncPhotoLibrary(true).catch(() => {});
});
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) checkPhotoLibrary();
});

function usePhotoBoard(id: string, grid: string, board: Blob) {
  if (photoBoard) URL.revokeObjectURL(photoBoard.url);
  photoBoard = { id, grid, url: URL.createObjectURL(board) };
}

function shell(content: string, active: Destination | null) {
  clearStudioSave();
  if (active !== null && !tableSave.hasUnsavedChanges) releasePlayLock();
  closePhotoImport?.();
  closePhotoImport = undefined;
  app.classList.add("appearance-shell");
  if (app.querySelector(".library") && active !== 1)
    libraryPosition = currentLibraryPosition();
  app.innerHTML = `${active === null ? "" : navigation(look(), active)}<div class="appearance-page">${content}</div>`;
  app
    .querySelectorAll<HTMLButtonElement>("[data-destination]")
    .forEach((button) => {
      button.addEventListener("click", () =>
        openDestination(
          Number(button.dataset.destination) as Destination,
          button.dataset.destination === "1" &&
            destination === 1 &&
            Boolean(app.querySelector(".library")),
        ),
      );
    });
}

function preferencesButton() {
  return '<button type="button" class="secondary preferences-button">Player preferences</button>';
}

const settingsLock =
  '<svg class="settings-lock" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>';

function permissionsButton(inSettings = false) {
  return activePlayer
    ? `<button class="secondary permissions-button" type="button"${inSettings ? ' aria-describedby="settings-grown-up-check"' : ""}>Play permissions${inSettings ? settingsLock : ""}</button>`
    : "";
}

// Past choosing a source, Make holds a photo and crop that a re-render would drop.
const makingPhoto = () =>
  Boolean(app.querySelector('.photo-import[data-make-phase="crop"]'));
// True when the player stays: the crop is kept, or the page moved on meanwhile.
async function keepsCrop(opener: HTMLButtonElement) {
  if (!makingPhoto()) return false;
  opener.focus({ preventScroll: true });
  const leave = await confirmAction(
    {
      title: "Leave this photo?",
      message: "Your crop will be lost.",
      action: "Leave photo",
      cancel: "Keep editing",
    },
    opener,
  );
  return !leave || !opener.isConnected;
}

function bindPreferencesButton(
  onSaved: () => void = () => openDestination(destination),
) {
  const button = app.querySelector<HTMLButtonElement>(".preferences-button");
  button?.addEventListener("click", () => {
    if (tableSave.saving || document.querySelector("dialog[open]")) return;
    const initial = {
      ...owner().preferences,
      age: activePlayer?.age,
      look: look(),
      accessibility: playerAccessibility(),
    };
    // Safari can activate a button by touch without focusing it for dialog dismissal.
    button.focus({ preventScroll: true });
    appearanceSettings(
      initial,
      Boolean(activePlayer),
      async (preferences) => {
        const id = activePlayer?.id ?? null;
        let pinRevision: number | undefined;
        if (
          activePlayer &&
          !isGrownUpAge(activePlayer.age) &&
          isGrownUpAge(preferences.age)
        ) {
          pinRevision = await grownUpGate("permissions");
          if (pinRevision === undefined)
            throw new Error(
              "A grown-up needs to check that age. Nothing was saved.",
            );
          if (id !== playerId() || tableSave.saving)
            throw new Error("The player changed. Nothing was saved.");
        }
        if (tableActivity) await saveActivity();
        const result = await changePlayer(() =>
          savePlayerPreferences(id, initial, preferences, pinRevision),
        );
        if (result.player) acceptProfile(result.player);
        else {
          ++playRead;
          guestPlay = result.guestPlay;
          playChannel.postMessage("changed");
        }
        profiles = result.profiles;
        guestLook = result.guestLook ?? defaultLook;
        guestAccessibility = result.guestAccessibility;
      },
      () => {
        const settings = button.closest<HTMLDetailsElement>(".home-settings");
        if (settings) settings.open = false;
        applyAppearance();
        onSaved();
        const next = app.querySelector<HTMLElement>(
          settings ? ".home-settings > summary" : ".preferences-button",
        );
        if (next?.closest(".playroom-compact #table-more[hidden]"))
          app.querySelector<HTMLButtonElement>(".table-more-toggle")?.click();
        next?.focus({ preventScroll: Boolean(settings) });
      },
      activePlayer?.permissions,
    );
  });
  const permissions = app.querySelector(".permissions-button");
  permissions?.addEventListener("click", () => {
    const inSettings = Boolean(permissions.closest(".home-settings"));
    void openPlayPermissions(() => {
      if (inSettings) {
        if (!makingPhoto()) refreshPage();
        app.querySelector<HTMLDetailsElement>(".home-settings")!.open = true;
      }
      app.querySelector<HTMLButtonElement>(".permissions-button")?.focus();
    });
  });
}

async function openPlayPermissions(onSaved: () => void) {
  if (
    !activePlayer ||
    tableSave.saving ||
    document.querySelector("dialog[open]")
  )
    return;
  const id = activePlayer.id;
  const pinRevision = await grownUpGate("permissions");
  if (pinRevision === undefined || id !== playerId() || tableSave.saving)
    return;
  try {
    await refreshPlaySettings();
    if (activePlayer?.id !== id || document.querySelector("dialog[open]"))
      return;
    editPlayPermissions(activePlayer, pinRevision, (player) => {
      acceptProfile(player);
      onSaved();
    });
  } catch {
    showPictureError("Could not open the latest play permissions.");
  }
}

function applyAppearance() {
  document.documentElement.dataset.appearance = look().appearance;
}

let rewardEntry: { artwork: string; earned: string } | undefined;

function deletedPhotoFinishes() {
  const rows = tableSave.completions.filter(({ photoDeleted }) => photoDeleted);
  return rows.length
    ? `<section class="deleted-photo-finishes">
    <h2>Deleted photo finishes</h2>
    <ul>${rows
      .map(
        ({ pieces, finishedAt }) =>
          `<li>Photo puzzle (deleted) · ${pieces.toLocaleString()} pieces · ${finishedAt === null ? "Date unknown" : new Date(finishedAt).toLocaleDateString()}</li>`,
      )
      .join("")}</ul></section>`
    : "";
}

function renderDestination() {
  clearGesture();
  status.textContent = "";
  if (destination === 4) return renderJournal();
  const style = voice();
  const profile = destination === 3;
  const make = destination === 2;
  const appearance = look().appearance;
  const showBook = profile && style.rewards && !tableSave.completionDamaged;
  const content =
    destination === 1
      ? library(
          style.destinations[destination],
          headerTools(),
          filtersOpen,
          saveStatus(),
        )
      : destination === 2
        ? '<section class="destination-panel photo-import" aria-label="Photo puzzles"><p class="photo-status" role="status"></p><div class="photo-body"></div></section>'
        : `<section class="destination-panel">
          ${
            tableSave.completionDamaged
              ? '<p role="status">Saved rewards could not be read. Their data is still on this device.</p>'
              : '<section class="reward-book" aria-label="Picture rewards"></section>'
          }
          ${deletedPhotoFinishes()}<p class="picture-feedback" role="status"></p>
        </section>`;
  // A redraw of the list itself keeps its place, as the page's own scroll does.
  const kept = app.querySelector(".library-scroll")?.scrollTop;
  shell(
    `<section class="destination${make ? " make-page" : ""}${showBook ? " sticker-album" : ""}">
    ${destination === 1 ? "" : `<header class="page-header destination-header"><h1 tabindex="-1">${make ? (appearance === "classic" ? "Create a puzzle" : "Make a puzzle") : style.destinations[destination]}</h1>${make ? makeSteps() : ""}${showBook ? '<span class="album-count" data-tint="butter"></span>' : ""}${headerTools()}</header>`}
    ${profile && (!showBook || appearance === "classic") ? '<p class="profile-name"></p>' : ""}
    ${content}
    ${make ? quotaStatus() : destination === 1 ? "" : saveStatus()}
  </section>`,
    destination,
  );
  const photoPanel = app.querySelector<HTMLElement>(".photo-import");
  if (photoPanel) {
    closePhotoImport = mountPhotoImport(
      photoPanel,
      playerId(),
      activePlayer?.name ?? "Guest",
      appearance === "classic",
      playChannel,
      owner,
      (id, fromKeyboard) => {
        const entry = photoPuzzle(id);
        if (entry) void openPicture(entry.artwork, fromKeyboard, "library");
      },
    );
    photoPanel.addEventListener("photo-settings", () => {
      photoPanel.querySelector<HTMLButtonElement>(".make-settings")?.focus();
      void openPlayPermissions(() => {
        if (!photoPanel.isConnected) return;
        renderDestination();
        app.querySelector<HTMLElement>(".make-page h1")?.focus();
      });
    });
  }
  bindHeaderTools();
  if (showBook) {
    const book = app.querySelector<HTMLElement>(".reward-book")!;
    mountStickerAlbum(
      book,
      app.querySelector(".album-count")!,
      style.reward,
      tableSave.rewardHistory,
      tableSave.completions,
      {
        browse: (id) => {
          if (tableSave.saving) return;
          resetLibraryView(id);
          openDestination(1);
        },
        play: (picture, fromKeyboard, replay) =>
          void openPicture(
            picture,
            fromKeyboard,
            replay ? "change-size" : "continue",
          ),
        see: (picture, fromKeyboard) =>
          void openPicture(picture, fromKeyboard, "library"),
      },
      rewardEntry,
    );
    rewardEntry = undefined;
  }
  const name = app.querySelector(".profile-name");
  if (name) name.textContent = activePlayer?.name ?? "Guest";
  if (destination === 1) {
    bindLibrary();
    if (kept) pageScroller().scrollTop = kept;
  }
}

function renderJournal() {
  // A grown-up check lasts while this player's Journal stays on screen.
  const player = playerId() ?? "";
  const checked =
    app.querySelector<HTMLElement>(".journal")?.dataset.privacy === player;
  const age = activePlayer?.age;
  shell(
    `<section class="destination journal">
      <header class="page-header destination-header"><h1 tabindex="-1">Puzzle Journal</h1>${headerTools()}</header>
      ${tableSave.completionDamaged || tableSave.archiveDamaged ? '<p role="status">Some saved puzzle history could not be read. The Journal shows the history available on this device.</p>' : ""}
      <div class="journal-body"></div>
      <p class="picture-feedback" role="status"></p>
      ${saveStatus()}
    </section>`,
    4,
  );
  bindHeaderTools();
  const section = app.querySelector<HTMLElement>(".journal")!;
  if (checked) section.dataset.privacy = player;
  mountJournal(
    app.querySelector<HTMLElement>(".journal-body")!,
    tableSave.completions,
    savedBoards().map(({ attempt }) => attempt),
    playerId(),
    owner(),
    voice().rewards && !tableSave.completionDamaged
      ? tableSave.rewardHistory
      : undefined,
    tableSave.achievementEvidence,
    tableSave.completionDamaged
      ? undefined
      : achievementProgress(
          tableSave.completions,
          photoPuzzles()
            .map(({ photo }) => photo)
            .filter(({ owner }) => owner === playerId())
            .reverse(),
          tableSave.achievementEvidence,
          achievementCatalogue,
          owner().preferences?.performanceAnalytics !== false,
        ),
    (finish, grid, fromKeyboard) =>
      void replayJournalFinish(finish, grid, fromKeyboard),
    {
      player: playerId(),
      name: activePlayer?.name ?? "Guest",
      trackTime: owner().preferences?.trackTime !== false,
      analytics: owner().preferences?.performanceAnalytics !== false,
      unlocked: checked || isGrownUpAge(age),
      unlock: async () => {
        const granted = await grownUpGate("privacy");
        if (
          granted === undefined ||
          !section.isConnected ||
          player !== (playerId() ?? "")
        )
          return false;
        section.dataset.privacy = player;
        return true;
      },
      save: saveJournalPreference,
    },
  );
}

/** The Privacy tab's switches save the same preferences as Player preferences. */
async function saveJournalPreference(
  key: "trackTime" | "performanceAnalytics",
  on: boolean,
) {
  const initial = {
    ...owner().preferences,
    age: activePlayer?.age,
    look: look(),
  };
  const result = await changePlayer(() =>
    savePlayerPreferences(playerId(), initial, { ...initial, [key]: on }),
  );
  if (result.player) acceptProfile(result.player);
  else {
    ++playRead;
    guestPlay = result.guestPlay;
    playChannel.postMessage("changed");
  }
  profiles = result.profiles;
  if (!app.querySelector(".journal")) return;
  refreshPage();
  app.querySelector<HTMLInputElement>(`.journal [name="${key}"]`)?.focus();
}

async function replayJournalFinish(
  finish: Completion,
  grid: GridPreset,
  fromKeyboard: boolean,
) {
  if (tableSave.saving || tableSave.needsClear) return;
  const page = app.firstElementChild;
  const request = ++pictureRequest;
  const isCurrent = () =>
    request === pictureRequest &&
    page === app.firstElementChild &&
    !tableSave.saving;
  try {
    await refreshPlaySettings();
    if (isPhotoId(finish.artwork)) await syncPhotoLibrary(true);
  } catch {
    if (isCurrent())
      showPictureError("Could not check current replay permissions.");
    return;
  }
  if (!isCurrent() || document.querySelector("dialog[open]")) return;
  const art = findArtwork(finish.artwork);
  if (finish.photoDeleted || !art || grid.count < finish.pieces) return;
  const playOwner = owner();
  if (!permittedGrids(playOwner).includes(grid)) {
    showPictureError("This size is above the current piece limit.");
    return;
  }
  if (
    !(await loadPicture(art, request)) ||
    !isCurrent() ||
    document.querySelector("dialog[open]")
  )
    return;
  const { choices } = newPlayDefaults(playOwner, grid);
  const cut = seededAttemptCut(art.id, grid.id, randomWords);
  await start(
    art,
    fromKeyboard,
    { ...cut, layout: emptyLayout(false, choices.snap) },
    openingOrder(cut, randomWords),
  );
}

async function showOfflineCollections(opener: HTMLButtonElement) {
  if (tableSave.saving || document.querySelector("dialog[open]")) return;
  opener.focus({ preventScroll: true });
  const scroll = pageScroller().scrollTop;
  if (
    (await grownUpGate("offline")) === undefined ||
    !opener.isConnected ||
    tableSave.saving
  )
    return;

  const origin = destination;
  // Over an unsaved crop this opens as a dialog, so Make stays as it is.
  const dialog = makingPhoto() ? document.createElement("dialog") : undefined;
  if (dialog) {
    dialog.className = "offline-dialog";
    dialog.setAttribute("aria-label", "Offline collections");
    dialog.innerHTML = offlineCollections();
    app.append(dialog);
    dialog.showModal();
  } else shell(offlineCollections(), origin);
  const returnToSettings = () => {
    app.querySelector<HTMLDetailsElement>(".home-settings")!.open = true;
    app
      .querySelector<HTMLElement>("[data-open-offline]")
      ?.focus({ preventScroll: true });
    pageScroller().scrollTo(0, scroll);
  };
  dialog?.addEventListener("close", () => {
    dialog.remove();
    returnToSettings();
  });
  const panel = app.querySelector<HTMLElement>(".offline-collections")!;
  panel.dataset.origin = voice().destinations[origin];
  const title = panel.querySelector<HTMLElement>("h1")!;
  function view(id?: string) {
    panel.dataset.selected = id ?? "";
    renderDownloads(panel);
    (panel.querySelector<HTMLElement>("#offline-pack-title") ?? title).focus({
      preventScroll: true,
    });
    if (dialog) dialog.scrollTop = 0;
    else window.scrollTo(0, 0);
  }
  panel.addEventListener("click", async (event) => {
    if (!(event.target instanceof Element)) return;
    const button = event.target.closest<HTMLButtonElement>("button");
    if (!button || button.disabled) return;
    const { pack, managePack, downloadAction, picture } = button.dataset;
    const id =
      button.closest<HTMLElement>("[data-card]")?.dataset.card ??
      panel.dataset.selected;
    if (pack || managePack) view(pack ?? managePack);
    else if (downloadAction === "download-all") void downloadAllCollections();
    else if (downloadAction === "stop-all") stopDownloadingAll();
    else if (downloadAction && id) {
      if (button.hasAttribute("data-remove-all")) {
        button.focus({ preventScroll: true });
        const confirmed = await confirmCollectionRemoval(id, button);
        // A download update can redraw the button while the question is open.
        if (!button.isConnected)
          panel
            .querySelector<HTMLElement>("[data-remove-all]")
            ?.focus({ preventScroll: true });
        if (!confirmed || !panel.isConnected) return;
      }
      void changeDownload(
        id,
        downloadAction === "download" ? "download" : "remove",
        picture,
      );
    } else if (button.hasAttribute("data-offline-back")) {
      const selected = panel.dataset.selected;
      if (selected) {
        view();
        panel
          .querySelector<HTMLElement>(`button[data-pack="${selected}"]`)
          ?.focus();
      } else if (dialog) dialog.close();
      else {
        openDestination(origin);
        returnToSettings();
      }
    }
  });
  view();
  void refreshCollections();
}

// Wide screens scroll the Puzzles list in its own box; everything else scrolls the page.
function pageScroller() {
  const list = app.querySelector(".library-scroll");
  return list && getComputedStyle(list).overflowY === "auto"
    ? list
    : document.scrollingElement!;
}

// Keys pressed on the heading above the list would otherwise scroll the still page.
document.addEventListener("keydown", (event) => {
  const list = app.querySelector(".library") && pageScroller();
  const target = event.target as Element;
  if (
    !list ||
    list === document.scrollingElement ||
    event.defaultPrevented ||
    event.ctrlKey ||
    event.metaKey ||
    event.altKey ||
    !(target === document.body || target.closest(".library-top")) ||
    target.closest(
      "a, button, input, select, textarea, summary, .home-panel, dialog",
    ) ||
    document.querySelector("dialog[open]")
  )
    return;
  const page = list.clientHeight * 0.875;
  const by = {
    PageDown: page,
    PageUp: -page,
    " ": event.shiftKey ? -page : page,
    ArrowDown: 40,
    ArrowUp: -40,
    Home: -list.scrollHeight,
    End: list.scrollHeight,
  }[event.key];
  if (by === undefined) return;
  event.preventDefault();
  list.scrollBy(0, by);
});

function currentLibraryPosition(): LibraryPosition {
  return { scroll: pageScroller().scrollTop, focus: libraryFocus };
}

function restoreLibraryPosition({ scroll, focus }: LibraryPosition) {
  const section = app.querySelector(".library")!;
  const target = focus && section.querySelector<HTMLElement>(focus);
  (
    (target && !target.matches(":disabled") ? target : null) ||
    section.querySelector<HTMLElement>("#collection-title") ||
    section.querySelector<HTMLElement>("#library-title")!
  ).focus({ preventScroll: true });
  pageScroller().scrollTo({ top: scroll, behavior: "instant" });
}

function resetLibraryView(view = "") {
  pictureRequest++;
  libraryView = view;
  filters = { ...defaultFilters };
  filtersOpen = false;
  libraryPosition = {
    scroll: 0,
    focus: view ? "#collection-title" : undefined,
  };
  gridPosition = {
    scroll: 0,
    focus: view ? `[data-collection="${view}"]` : undefined,
  };
  beforeResults = { scroll: 0 };
  libraryFocus = undefined;
}

function showLibraryPhotos(panel: HTMLElement) {
  if (showsResults(libraryView, filters) || libraryView !== "custom") {
    panel.hidden = true;
    panel.replaceChildren();
    return;
  }
  renderPhotoLists(
    panel,
    (id, fromKeyboard) => {
      const entry = photoPuzzle(id);
      if (entry) void openPicture(entry.artwork, fromKeyboard, "library");
    },
    playerId(),
    owner,
    (text) => {
      const feedback = app.querySelector(".picture-feedback");
      if (feedback) feedback.textContent = text;
    },
  );
}

function renderLibraryResults() {
  // A deleted or hidden last photo leaves nothing to list.
  if (libraryView === "custom" && !photoPuzzles().length) libraryView = "";
  const results = app.querySelector<HTMLElement>(".library-results")!;
  const filtering = showsResults(libraryView, filters);
  syncLibraryHeader();
  const html = document.createElement("div");
  html.innerHTML = libraryResults(
    libraryView,
    filters,
    savedBoards().map(({ attempt }) => attempt),
    tableSave.needsClear,
    favourites,
    voice().nubbin ? nubbin : "",
  );
  results.replaceChildren(html);
  showLibraryPhotos(app.querySelector<HTMLElement>(".library-photo-puzzles")!);
  const query = results.querySelector(".no-match-query");
  if (query && filters.query.trim())
    query.textContent = ` “${filters.query.trim()}”`;
  const liveCount = app.querySelector<HTMLElement>(".library-count")!;
  const count = results.querySelector(".results-count")?.textContent ?? "";
  if (liveCount.textContent !== count) liveCount.textContent = count;
  const feedback = app.querySelector<HTMLElement>(".library-loading")!;
  feedback.textContent = "";
  watchThumbnails(html, feedback, filtering || libraryView === "favourites");
}

function syncLibraryHeader() {
  const section = app.querySelector<HTMLElement>(".library")!;
  const results = showsResults(libraryView, filters);
  const title = section.querySelector<HTMLElement>("h1")!;
  const name = viewTitle(libraryView);
  title.textContent = name ?? voice().destinations[1];
  title.id = name && !results ? "collection-title" : "library-title";
  const back = section.querySelector<HTMLButtonElement>(".library-back")!;
  back.hidden = !libraryView && !results;
  const label = results && libraryView ? "Back" : "All collections";
  back.setAttribute("aria-label", label);
  back.title = label;
  // Custom photos have no search or filters; keep their space so nothing moves.
  section.dataset.view = libraryView;
}

function toggleLibraryFilters(open: boolean) {
  filtersOpen = open;
  app
    .querySelector("[data-toggle-filters]")!
    .setAttribute("aria-expanded", String(open));
  app.querySelector<HTMLElement>(".library-filters")!.hidden = !open;
}

function bindLibrary() {
  const section = app.querySelector<HTMLElement>(".library")!;
  const search = section.querySelector<HTMLInputElement>(
    'input[type="search"]',
  )!;
  const clearQuery =
    section.querySelector<HTMLButtonElement>("[data-clear-query]")!;
  const disclosure = section.querySelector<HTMLButtonElement>(
    "[data-toggle-filters]",
  )!;
  const active = section.querySelector<HTMLElement>(".library-active-filters")!;
  const controls = [
    ...section.querySelectorAll<HTMLInputElement | HTMLSelectElement>(
      "[data-library-filter]",
    ),
  ];

  function syncControls() {
    active.replaceChildren();
    clearQuery.hidden = !filters.query;
    for (const control of controls) {
      const key = control.dataset.libraryFilter as keyof LibraryFilters;
      const value = filters[key];
      if (control instanceof HTMLInputElement && control.type === "checkbox")
        control.checked = Boolean(value);
      else if (control instanceof HTMLInputElement && control.type === "radio")
        control.checked = control.value === value;
      else control.value = String(value);
      if (key === "query" || !value) continue;
      if (control instanceof HTMLInputElement && control.type === "radio")
        if (!control.checked) continue;
      const label =
        control instanceof HTMLSelectElement
          ? control.selectedOptions[0].textContent!.trim()
          : control.labels![0].textContent!.trim();
      const chip = document.createElement("button");
      chip.className = "secondary";
      chip.type = "button";
      chip.dataset.removeFilter = key;
      chip.textContent = `${label} ×`;
      chip.setAttribute("aria-label", `Remove filter: ${label}`);
      active.append(chip);
    }
    if (active.childElementCount)
      active.insertAdjacentHTML(
        "beforeend",
        '<button type="button" class="secondary" data-clear-options>Clear all</button>',
      );
  }

  function applyFilters(next: LibraryFilters, returnFocus = false) {
    const hadResults = showsResults(libraryView, filters);
    const hasResults = showsResults(libraryView, next);
    if (!hadResults && hasResults) {
      beforeResults = {
        scroll: pageScroller().scrollTop,
        focus: libraryView
          ? "#collection-title"
          : "[data-library-filter=query]",
      };
    }
    pictureRequest++;
    filters = next;
    section.querySelector(".picture-feedback")!.textContent = "";
    syncControls();
    renderLibraryResults();
    if (hadResults && !hasResults) {
      restoreLibraryPosition(
        returnFocus ? beforeResults : { ...beforeResults, focus: libraryFocus },
      );
    }
  }

  libraryFocus = undefined;
  section.addEventListener("focusin", (event) => {
    const target = event.target;
    if (!(target instanceof HTMLElement)) return;
    libraryFocus = target.id ? `#${CSS.escape(target.id)}` : undefined;
    for (const key of [
      "data-library-filter",
      "data-toggle-filters",
      "data-collection",
      "data-picture",
      "data-favourite",
    ]) {
      const value = target.getAttribute(key);
      if (value !== null) {
        libraryFocus = `[${key}="${CSS.escape(value)}"]`;
        break;
      }
    }
  });
  syncControls();
  renderLibraryResults();
  void refreshFavourites();
  void refreshCollections();

  section.addEventListener("input", (event) => {
    const control = event.target;
    if (!(
      control instanceof HTMLInputElement ||
      control instanceof HTMLSelectElement
    ))
      return;
    const key = control.dataset.libraryFilter as
      keyof LibraryFilters | undefined;
    if (!key) return;
    const value =
      control instanceof HTMLInputElement && control.type === "checkbox"
        ? control.checked
        : control.value;
    applyFilters({ ...filters, [key]: value });
  });
  section.addEventListener("keydown", (event) => {
    if (
      event.key === "Escape" &&
      !event.defaultPrevented &&
      (filtersOpen || filters.query)
    ) {
      event.preventDefault();
      if (filtersOpen) {
        toggleLibraryFilters(false);
        disclosure.focus();
      } else {
        search.focus({ preventScroll: true });
        applyFilters({ ...filters, query: "" });
      }
    } else if (
      event.key === "Enter" &&
      event.target === search &&
      hasFilters(filters)
    ) {
      section.querySelector<HTMLElement>("#collection-title")?.focus();
    }
  });
  section.addEventListener("click", (event) => {
    if (!(event.target instanceof Element) || tableSave.saving) return;
    const button = event.target.closest<HTMLButtonElement>("button");
    if (!button || button.disabled) return;
    if (button === clearQuery) {
      search.focus({ preventScroll: true });
      applyFilters({ ...filters, query: "" });
    } else if (button === disclosure) {
      toggleLibraryFilters(!filtersOpen);
    } else if (
      button.dataset.removeFilter ||
      button.hasAttribute("data-clear-options")
    ) {
      const key = button.dataset.removeFilter as
        keyof LibraryFilters | undefined;
      applyFilters(
        key
          ? { ...filters, [key]: defaultFilters[key] }
          : { ...defaultFilters, query: filters.query },
      );
      (active.querySelector("button") ?? disclosure).focus({
        preventScroll: true,
      });
    } else if (button.hasAttribute("data-clear-search")) {
      search.focus({ preventScroll: true });
      applyFilters({ ...defaultFilters });
    } else if (button.hasAttribute("data-show-downloaded")) {
      applyFilters({ ...defaultFilters, downloaded: true });
      section.querySelector<HTMLElement>("#collection-title")?.focus();
    } else if (
      button.hasAttribute("data-library-back") &&
      showsResults(libraryView, filters)
    ) {
      // Back from a search keeps the filters of the view underneath.
      applyFilters(
        libraryView ? { ...filters, query: "" } : { ...defaultFilters },
        true,
      );
    } else if (
      button.dataset.collection ||
      button.hasAttribute("data-library-back")
    ) {
      pictureRequest++;
      const next = button.dataset.collection ?? "";
      if (!libraryView)
        gridPosition = {
          scroll: pageScroller().scrollTop,
          focus: `[data-collection="${next}"]`,
        };
      libraryView = next;
      filters = { ...defaultFilters };
      toggleLibraryFilters(false);
      syncControls();
      renderLibraryResults();
      restoreLibraryPosition(
        next ? { scroll: 0, focus: "#collection-title" } : gridPosition,
      );
    } else if (button.dataset.picture) {
      button.focus({ preventScroll: true });
      void openPicture(
        findArtwork(button.dataset.picture)!,
        event.detail === 0,
        "library",
      );
    } else if (button.classList.contains("surprise")) {
      const choices = availablePictures(
        collections.find(({ id }) => id === libraryView)!,
      );
      if (choices.length) {
        button.focus({ preventScroll: true });
        void openPicture(
          choices[Math.floor(Math.random() * choices.length)],
          event.detail === 0,
          "library",
        );
      }
    }
  });
}

/** Online keeps the featured five; offline shows everything playable. */
function refreshHomeCollections() {
  const section = app.querySelector<HTMLElement>(".home-collections");
  if (!section) return;
  const playable = collections.filter(
    (collection) => availablePictures(collection).length,
  );
  const shown = navigator.onLine ? playable.slice(0, 5) : playable;
  const grid = section.querySelector<HTMLElement>(".home-collection-grid")!;
  const html = shown.map(collectionButton).join("");
  section.querySelector(".home-browse")!.innerHTML =
    `See all ${playable.length}<span class="visually-hidden"> ${playable.length === 1 ? "collection" : "collections"}</span><span aria-hidden="true"> ›</span>`;
  if (grid.dataset.rendered === html) return;
  const focused = grid.contains(document.activeElement)
    ? (document.activeElement as HTMLElement).dataset.collection
    : undefined;
  grid.dataset.rendered = html;
  grid.innerHTML = html;
  grid.classList.toggle("five-across", shown.length !== 5);
  if (focused)
    (
      grid.querySelector<HTMLElement>(`[data-collection="${focused}"]`) ??
      section.querySelector<HTMLElement>(".home-browse")
    )?.focus({ preventScroll: true });
}

function openCollection(id: string | undefined) {
  if (tableSave.saving) return;
  resetLibraryView(id);
  openDestination(1);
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
      (libraryView === "favourites" || !libraryView) &&
      app.querySelector(".library-results")
    ) {
      const active = document.activeElement;
      const position = currentLibraryPosition();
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
      } else if (active && !active.isConnected)
        restoreLibraryPosition(position);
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
  if (!(event.target instanceof Element) || tableSave.saving) return;
  const button = event.target.closest<HTMLButtonElement>("[data-favourite]");
  if (!button) return;
  const art = findArtwork(button.dataset.favourite!);
  if (!art) return;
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

async function loadPicture(art: Artwork, request: number) {
  const feedback = app.querySelector<HTMLElement>(".picture-feedback");
  if (feedback) feedback.textContent = "";
  if (art.id === starter.id) return true;
  const page = app.firstElementChild;
  const isCurrent = () =>
    request === pictureRequest &&
    (!isPhotoId(art.id) || Boolean(photoPuzzle(art.id))) &&
    page === app.firstElementChild;
  const image = new Image();
  const timer = window.setTimeout(() => {
    if (feedback && isCurrent())
      feedback.textContent = `Loading ${art.title}. It will open when the picture is ready.`;
  }, 400);
  try {
    if (!navigator.onLine && !photoPuzzle(art.id)) {
      await refreshCollections();
      if (!isDownloaded(art)) throw new Error("Picture unavailable offline");
    }
    image.src = art.src;
    await image.decode();
    if (feedback && isCurrent()) feedback.textContent = "";
    return Boolean(isCurrent());
  } catch {
    if (feedback && isCurrent()) {
      feedback.textContent = `Couldn’t open ${art.title}. Reconnect and try again.${tableSave.currentAttempt ? " Your saved table is still here." : ""}`;
    }
    return false;
  } finally {
    window.clearTimeout(timer);
  }
}

function openHistory(
  art: Artwork,
  fromKeyboard: boolean,
  rows: SavedAttempt[],
  returningFromSize = false,
) {
  const wrapper = document.createElement("div");
  wrapper.innerHTML = attemptHistory(art, rows, exceptionLabel);
  const dialog = wrapper.querySelector("dialog")!;
  const initialFocus = fromKeyboard
    ? returningFromSize
      ? '[data-attempt-choice="size"]'
      : "form button"
    : "#attempt-history-title";
  dialog.querySelector(initialFocus)!.setAttribute("autofocus", "");
  const source =
    rows.find(({ attempt }) => attempt.id === tableSave.currentAttempt?.id)
      ?.attempt ?? rows.at(-1)?.attempt;
  const opener = document.activeElement;
  let selected: string | undefined;
  dialog.addEventListener("click", (event) => {
    if (!(event.target instanceof Element)) return;
    const button = event.target.closest<HTMLButtonElement>(
      "[data-attempt-choice]",
    );
    if (!button) return;
    selected = button.dataset.attemptChoice;
    fromKeyboard = event.detail === 0;
    dialog.close();
  });
  dialog.addEventListener(
    "close",
    () => {
      dialog.remove();
      if (
        (selected === undefined || selected === "size") &&
        opener instanceof HTMLElement &&
        opener.isConnected
      ) {
        opener.focus({ preventScroll: true });
      }
      if (selected === "size")
        void openPicture(art, fromKeyboard, "change-size", source, () =>
          openHistory(art, fromKeyboard, rows, true),
        );
      else if (selected === "shuffle")
        void openPicture(art, fromKeyboard, "shuffle", source);
      else if (selected !== undefined)
        void openSavedBoard(rows[Number(selected)], fromKeyboard);
    },
    { once: true },
  );
  document.body.append(dialog);
  dialog.showModal();
  mountPuzzleOffline(
    dialog,
    dialog.querySelector(".attempt-history-actions")!,
    art,
    photoDeletion(art),
  );
}

// Only the player who added a photo gets a delete action for it.
function photoDeletion(art: Artwork) {
  const photo = photoPuzzle(art.id)?.photo;
  if (!photo || photo.owner !== playerId()) return;
  return () =>
    deletePhotoPuzzle(playerId(), owner, photo, art.title, () => {
      void syncPhotoLibrary(true)
        .then(() => {
          saveAnnouncements.textContent = "Photo puzzle deleted.";
          app.querySelector<HTMLElement>("h1")?.focus();
        })
        .catch(() => {});
    });
}

async function openSavedBoard(entry: SavedAttempt, fromKeyboard: boolean) {
  if (
    tableSave.saving ||
    tableSave.needsClear ||
    document.querySelector("dialog[open]")
  )
    return;
  const { attempt } = entry;
  if (tableSave.sealedAttemptIds.has(attempt.id) && !isFinished(attempt)) {
    showPictureError(
      "This attempt is finished. Its complete board could not be read.",
    );
    return;
  }
  const page = app.firstElementChild;
  const request = ++pictureRequest;
  if (
    !(await loadPicture(artOf(attempt), request)) ||
    request !== pictureRequest ||
    page !== app.firstElementChild ||
    tableSave.saving ||
    document.querySelector("dialog[open]")
  )
    return;

  if (attempt.id !== tableSave.currentAttempt?.id || isOnHold(entry)) {
    if (
      !(await saveCurrentBoard()) ||
      !(await persist(attempt, undefined, attempt.id))
    ) {
      showPictureError(tableSave.notice || "Reload to open the saved attempt.");
      return;
    }
  } else if (
    !tableSave.hasUnsavedChanges &&
    tableSave.revision !== undefined &&
    !isFinished(attempt)
  ) {
    // A visit counts as activity without changing either recovery snapshot.
    await persist(attempt, undefined, attempt.id);
  }
  tableSave.currentAttempt = attempt;
  viewingPaused = false;
  showAttempt(attempt, fromKeyboard);
}

function showPictureError(message: string) {
  const feedback = app.querySelector(
    ".picture-feedback, .photo-status, .save-note",
  );
  clearStudioSave();
  if (feedback) {
    feedback.removeAttribute("data-save-idle");
    if (feedback.matches(".table .save-note")) {
      feedback.setAttribute("data-save-warning", "");
      feedback.setAttribute("tabindex", "0");
    }
    feedback.textContent = message;
  }
  const saveNote = app.querySelector(".save-note");
  if (saveNote && saveNote !== feedback) saveNote.textContent = saveMessage();
  saveAnnouncements.textContent = message;
}

async function saveCurrentBoard() {
  return (
    !tableSave.hasUnsavedChanges ||
    (await persist(tableSave.pendingMove ?? tableSave.currentAttempt))
  );
}

async function saveBeforeNextMove() {
  if (tableSave.pendingMove || (await saveCurrentBoard())) return true;
  showPictureError(
    tableSave.notice || "Save the previous move before making another move.",
  );
  return false;
}

async function openPicture(
  art: Artwork,
  fromKeyboard: boolean,
  entry:
    "continue" | "starter" | "library" | "change-size" | "shuffle" = "continue",
  source?: TableAttempt,
  onCancel?: () => void,
) {
  if (
    tableSave.saving ||
    tableSave.needsClear ||
    document.querySelector("dialog[open]")
  )
    return;
  const rows = savedBoards()
    .filter(({ attempt }) => attempt.artwork === art.id)
    .sort(
      (a, b) =>
        (a.created ?? 0) - (b.created ?? 0) ||
        a.attempt.id.localeCompare(b.attempt.id),
    );
  if (entry === "library" && rows.length) {
    openHistory(art, fromKeyboard, rows);
    return;
  }
  if (entry === "continue" && tableSave.currentAttempt?.artwork === art.id) {
    await openSavedBoard(
      { attempt: tableSave.currentAttempt, touched: tableSave.touched },
      fromKeyboard,
    );
    return;
  }
  const page = app.firstElementChild;
  const previous = tableSave.currentAttempt;
  const request = ++pictureRequest;
  const isCurrent = () =>
    request === pictureRequest &&
    page === app.firstElementChild &&
    previous === tableSave.currentAttempt &&
    !tableSave.saving;
  if (
    !(await loadPicture(art, request)) ||
    !isCurrent() ||
    document.querySelector("dialog[open]")
  )
    return;
  try {
    await refreshPlaySettings();
  } catch {
    if (activePlayer) {
      showPictureError(
        "Could not check this player’s current play permissions.",
      );
      return;
    }
  }
  if (!isCurrent() || document.querySelector("dialog[open]")) return;
  if (entry === "shuffle" && source) {
    await start(art, fromKeyboard, source, replayOrder(source));
    return;
  }
  let cut: AttemptCut = fixedCut;
  if (entry !== "continue") {
    const playOwner = owner();
    const allowed = permittedGrids(playOwner);
    const recent = activePlayer ? activePlayer.recentGrids : guestRecentGrids;
    const history = savedBoards().sort(
      (a, b) => (b.created ?? 0) - (a.created ?? 0),
    );
    const last = [
      photoPuzzle(art.id)?.photo.grid ?? "",
      ...(recent ?? []),
      ...history.map(({ attempt }) => attempt.grid),
    ]
      .map((id) => {
        const grid = findGrid(id);
        return grid && currentGrid(grid);
      })
      .find((grid) => grid && allowed.includes(grid));
    const quickGrid = quickPlayGrid(playOwner, last?.id);
    if (!quickGrid) {
      showPictureError(
        "There are no puzzle sizes within this player’s current piece limit.",
      );
      return;
    }
    const choice = await chooseCut(
      art,
      quickGrid,
      last,
      playOwner,
      fromKeyboard,
      photoDeletion(art),
    );
    if (!isCurrent()) return;
    if (!choice) {
      onCancel?.();
      return;
    }
    if (!navigator.onLine && !(await loadPicture(art, request))) return;
    if (!isCurrent()) return;
    cut =
      entry === "starter" &&
      choice.grid === fixedCut.grid &&
      !choice.layout?.turning
        ? fixedCut
        : choice;
  }
  await start(art, fromKeyboard, cut, openingOrder(cut, randomWords));
}

function canKeepGuest() {
  return (
    !activePlayer &&
    (savedBoards().length > 0 ||
      tableSave.archiveDamaged ||
      tableSave.completions.length > 0 ||
      tableSave.completionDamaged)
  );
}

function isSettingUp() {
  return (
    !activePlayer &&
    profiles.length === 0 &&
    !canKeepGuest() &&
    !tableSave.needsClear &&
    !viewingPaused
  );
}

// The player menu and Settings share one corner on every main page.
function headerTools(settingsOpen = false) {
  const keepGuest = canKeepGuest();
  const settingUp = isSettingUp();
  return `<div class="header-tools">
        ${playerButton()}
        <details class="home-disclosure home-settings" name="home-tools" ${settingsOpen ? "open" : ""}>
          <summary class="secondary" aria-label="Settings &amp; recovery"><svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linejoin="round" aria-hidden="true"><path d="M10 2h4l1 3 2 1 3-.5 2 3.5-2 2v2l2 2-2 3.5-3-.5-2 1-1 3h-4l-1-3-2-1-3 .5L2 15l2-2v-2L2 9l2-3.5 3 .5 2-1z"/><circle cx="12" cy="12" r="3"/></svg></summary>
          <div class="home-panel settings-panel">
            <div class="settings-heading">
              <h2>Settings</h2>
              <button class="secondary offline-help-trigger" type="button" aria-label="Home Screen &amp; storage help"><span aria-hidden="true">?</span></button>
            </div>
            <div class="settings-list">
              ${preferencesButton()}
              ${permissionsButton(true)}
              <button type="button" class="secondary" data-open-storage aria-describedby="settings-grown-up-check">Storage and backup${settingsLock}</button>
              <button type="button" class="secondary" data-open-offline aria-describedby="settings-grown-up-check">Offline collections${settingsLock}</button>
              ${settingUp ? `<button class="secondary launch-restore" type="button">Restore from a backup<span class="settings-pin-lock" hidden>${settingsLock}</span></button>` : ""}
              <span id="settings-grown-up-check" class="visually-hidden">Requires a grown-up check</span>
            </div>
            <div class="home-save-controls">
            ${
              keepGuest
                ? profiles.length < profileLimit
                  ? '<button class="keep-guest" type="button">Keep Guest as a profile</button>'
                  : '<p class="guest-capacity">All eight player profiles are in use. Keeping the Guest table as a profile requires a free slot.</p>'
                : ""
            }
            ${tableSave.revision !== undefined && (tableSave.needsClear || (tableSave.currentAttempt && (!activePlayer || isFinished(tableSave.currentAttempt)))) ? `<button class="clear-table" type="button">Clear ${tableLabel()}<span class="settings-pin-lock" hidden>${settingsLock}</span></button>` : ""}
            </div>
          </div>
        </details>
      </div>`;
}

function refreshPage() {
  const tab = app.querySelector<HTMLElement>(".journal-tabs [aria-current]")
    ?.dataset.tab;
  if (destination !== 1) {
    openDestination(destination);
    if (tab)
      app.querySelector<HTMLButtonElement>(`[data-tab="${tab}"]`)?.click();
    return;
  }
  const position = currentLibraryPosition();
  renderDestination();
  restoreLibraryPosition(position);
}

function bindHeaderTools() {
  bindPlayerButton();
  const settings = app.querySelector<HTMLDetailsElement>(".home-settings")!;
  const pinLocks = settings.querySelectorAll<HTMLElement>(".settings-pin-lock");
  if (pinLocks.length) {
    const refreshPinLocks = () => {
      if (!settings.open) return;
      void readOrWrite("readonly", [pinKey], ([value]) =>
        Boolean(readPin(value).hash),
      ).then(
        (hasPin) => {
          for (const lock of pinLocks) {
            lock.hidden = !hasPin;
            if (hasPin)
              lock.parentElement!.setAttribute(
                "aria-describedby",
                "settings-grown-up-check",
              );
            else lock.parentElement!.removeAttribute("aria-describedby");
          }
        },
        () => {},
      );
    };
    settings.addEventListener("toggle", refreshPinLocks);
    settings.addEventListener("focusin", (event) => {
      if (!settings.contains(event.relatedTarget as Node | null))
        refreshPinLocks();
    });
    refreshPinLocks();
  }
  settings.addEventListener("keydown", (event) => {
    if (
      event.key !== "Escape" ||
      !settings.open ||
      document.querySelector("dialog[open]")
    )
      return;
    event.preventDefault();
    settings.open = false;
    settings.querySelector("summary")!.focus();
  });
  settings.addEventListener("focusout", (event) => {
    if (
      event.relatedTarget instanceof HTMLElement &&
      !settings.contains(event.relatedTarget) &&
      !document.querySelector("dialog:modal")
    )
      settings.open = false;
  });
  bindPreferencesButton(() => {
    if (!makingPhoto()) refreshPage();
  });
  const restore = settings.querySelector<HTMLButtonElement>(".launch-restore");
  restore?.addEventListener("click", async () => {
    if (!canRestoreBackup() || document.querySelector("dialog[open]")) return;
    const pin = await grownUpGate("restore");
    if (pin !== undefined && restore.isConnected && canRestoreBackup())
      openBackupRestore(pin, restore, canRestoreBackup, reloadAfterRestore);
  });
  const offline = settings.querySelector<HTMLButtonElement>(
    "[data-open-offline]",
  )!;
  offline.addEventListener("click", () => void showOfflineCollections(offline));
  const keep = settings.querySelector<HTMLButtonElement>(".keep-guest");
  keep?.addEventListener("click", async () => {
    if (!(await keepsCrop(keep))) void openPlayers(true);
  });
  // The board and its undo live on Home, so other pages clear it from there.
  const clear = settings.querySelector<HTMLButtonElement>(".clear-table");
  if (destination !== 0)
    clear?.addEventListener("click", async () => {
      if (await keepsCrop(clear)) return;
      destination = 0;
      welcome(true);
      app.querySelector<HTMLButtonElement>(".clear-table")?.click();
    });
  addOfflineHelp(
    settings.querySelector<HTMLElement>(".home-panel")!,
    destination === 0 &&
      tableSave.revision !== undefined &&
      !activePlayer &&
      !savedBoards().length &&
      !tableSave.needsClear,
  );
}

function welcome(
  settingsOpen = Boolean(app.querySelector(".welcome .home-settings[open]")),
) {
  if (tableSave.saving) return;
  clearGesture();
  status.textContent = "";
  destination = 0;
  applyAppearance();
  const boards = savedBoards();
  const recent = boards.filter((entry) => !isOnHold(entry));
  const paused = boards.filter(isOnHold);
  const hero = viewingPaused ? undefined : recent[0];
  const art = artOf(hero?.attempt ?? null);
  const settingUp = isSettingUp();
  const canRestore =
    tableSave.earlierAttempt &&
    tableSave.currentAttempt &&
    (!tableSave.sealedAttemptIds.has(tableSave.earlierAttempt.id) ||
      isFinished(tableSave.earlierAttempt)) &&
    (!isFinished(tableSave.currentAttempt) ||
      tableSave.earlierAttempt.id !== tableSave.currentAttempt.id);
  const age = activePlayer?.age;
  const youngPlayer =
    age === "2–3" || age === "4" || age === "5" || age === "6–7";
  const puzzleActions = youngPlayer
    ? '<button class="secondary change-size" type="button">New puzzle</button>'
    : '<button class="secondary home-history" type="button">Puzzle details</button><button class="secondary change-size" type="button">Choose a puzzle size</button>';
  const heroCount = hero ? pieceCount(hero.attempt) : 0;
  // Young players see one dot per piece, scaled down to 48 dots for bigger puzzles.
  const dots = Math.min(heroCount, 48);
  const placedCount = hero?.attempt.placed.length ?? 0;
  // Never show done before it is, or empty after the first piece.
  const filledDots =
    placedCount === heroCount
      ? dots
      : Math.min(
          dots - 1,
          Math.max(
            Math.round((placedCount / heroCount) * dots),
            placedCount && 1,
          ),
        );
  shell(
    `<section class="welcome ${settingUp ? "first-launch" : hero ? "with-current saved-home" : "empty-home"} ${viewingPaused ? "paused-home" : ""}">
    <header class="page-header home-attempt-header">
      <div>${
        settingUp
          ? brand
          : `<h1 tabindex="-1">${viewingPaused ? "Paused" : look().appearance === "adventure" ? "Ready to explore?" : look().appearance === "classic" ? "Your puzzles" : "Let’s puzzle!"}</h1>`
      }
      </div>
      <div class="home-header-actions">
        ${!viewingPaused && recent.length > 1 ? `<details class="home-disclosure home-more-puzzles" name="home-tools"><summary class="secondary">More puzzles</summary><div class="home-panel">${attemptCards(recent.slice(1), boards, exceptionLabel)}</div></details>` : ""}
        ${settingUp ? "" : `<button class="secondary paused-toggle" type="button">${viewingPaused ? "Back to Home" : `Paused${paused.length ? ` (${paused.length})` : ""}`}</button>`}
        ${headerTools(settingsOpen)}
      </div>
    </header>
    <div class="welcome-copy">
      ${settingUp ? '<h1 tabindex="-1">Jigsaw puzzles for everyone at home.</h1>' : ""}
      ${
        viewingPaused
          ? `<p>${paused.length ? "These puzzles have been untouched for at least 90 days. Resume one whenever you’re ready." : "No paused puzzles. Puzzles you haven’t touched for 90 days will wait here."}</p>`
          : hero
            ? `<h2>${art.title}</h2>${
                youngPlayer
                  ? `<p class="home-size">${heroCount} pieces${findGrid(hero.attempt.grid) ? ` · ${hero.attempt.boardHelp?.mode ?? findGrid(hero.attempt.grid)!.mode}` : ""}</p><p class="home-dots" role="img" aria-label="${progressText(hero.attempt)}">${Array.from({ length: dots }, (_, index) => `<i${index < filledDots ? ' class="placed"' : ""}></i>`).join("")}</p>`
                  : `<p>${progressText(hero.attempt)}</p>`
              }${exceptionLabel(hero.attempt) ? `<p class="rule-exception">${exceptionLabel(hero.attempt)}</p>` : ""}`
            : settingUp
              ? "<p>A little puzzle with a big picture. Start a guest table and see what fits.</p>"
              : `${voice().nubbin ? nubbin : ""}<h2>No puzzles on the table</h2><p>Pick a picture to start one. Puzzles you start will wait here for you.</p>`
      }
      ${hero && !youngPlayer ? `<progress class="home-progress" aria-label="${art.title} progress" value="${hero.attempt.placed.length}" max="${pieceCount(hero.attempt)}"></progress>` : ""}
      <div class="welcome-actions">
        <button class="${viewingPaused && paused.length ? "secondary" : "primary"} welcome-play" type="button" ${tableSave.needsClear ? "disabled" : ""}>${viewingPaused ? "Pick a picture" : hero ? (youngPlayer ? (isFinished(hero.attempt) ? "View finished puzzle" : "Keep going") : isFinished(hero.attempt) ? "View finished puzzle" : hero.attempt.id === tableSave.currentAttempt?.id ? `Continue ${tableLabel()}` : "Resume puzzle") : settingUp ? "Just play" : "Pick a picture"}</button>
        ${hero ? puzzleActions : !settingUp && !viewingPaused && !boards.length ? `<button class="secondary starter-play" type="button" ${tableSave.needsClear ? "disabled" : ""}>${activePlayer ? "Play Dino Valley" : "Just play"}</button>` : ""}
      </div>
      <p class="picture-feedback" role="status"></p>
      ${viewingPaused ? "" : saveStatus()}
    ${
      !settingUp && !viewingPaused
        ? `<div class="home-save-controls">
      ${canRestore && tableSave.revision !== undefined ? `<button class="earlier-table" type="button">Use earlier ${activePlayer ? "puzzle" : "Guest"} save</button>` : ""}
      ${tableSave.archiveDamaged ? '<p role="status">Saved attempts could not be opened. Their data is still on this device.</p>' : ""}
      ${tableSave.completionDamaged ? '<p role="status">Saved finishes could not be opened. Their data is still on this device.</p>' : ""}
    </div>`
        : ""
    }
    </div>
    ${hero && youngPlayer ? `<button type="button" class="preview home-history" aria-label="Puzzle details">${boardPreview(hero.attempt, boards.indexOf(hero))}</button>` : hero || settingUp ? `<div class="preview">${hero ? boardPreview(hero.attempt, boards.indexOf(hero)) : pictureImage(art, "picture")}</div>` : ""}
    <section class="home-collections" ${viewingPaused ? "hidden" : ""} aria-label="Puzzle collections">
      <div class="home-collections-header"><h2>${look().appearance === "playful" ? "Pick a picture world" : "Puzzle collections"}</h2>
        <button type="button" class="home-browse"></button></div>
      <div class="home-collection-grid"></div>
    </section>
    ${
      viewingPaused && paused.length
        ? `<section class="home-attempt-list" aria-label="Paused puzzles">${attemptCards(paused, boards, exceptionLabel)}</section>`
        : ""
    }
    <dialog class="clear-dialog" aria-labelledby="clear-title">
      <form method="dialog">
        <h2 id="clear-title">Clear ${tableLabel()}?</h2>
        <p>This removes the saved ${tableLabel()} and its earlier recovery copy.${tableSave.currentAttempt && isFinished(tableSave.currentAttempt) ? " Your finish will be kept." : ""}</p>
        <button class="secondary" type="submit" autofocus>Keep playing</button>
        <button class="primary confirm-clear" type="button">Clear table</button>
        <p class="dialog-pending" role="status"></p>
      </form>
    </dialog>
    ${
      tableSave.earlierAttempt
        ? `<dialog class="earlier-dialog" aria-labelledby="earlier-title">
      <form method="dialog">
        <h2 id="earlier-title">Use the earlier ${activePlayer ? "puzzle" : "Guest"} save?</h2>
        <p>${artOf(tableSave.earlierAttempt).title} · ${progressText(tableSave.earlierAttempt)}. Your current saved board stays available as the earlier copy. The earlier copy has no undo history.</p>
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
  if (youngPlayer && !viewingPaused)
    app.querySelector(".home-attempt-header h1")!.textContent =
      `Hi, ${activePlayer!.name}!`;
  const more = app.querySelector<HTMLDetailsElement>(".home-more-puzzles");
  more?.addEventListener("keydown", (event) => {
    if (
      event.key !== "Escape" ||
      !more.open ||
      document.querySelector("dialog[open]")
    )
      return;
    event.preventDefault();
    more.open = false;
    more.querySelector("summary")!.focus();
  });
  bindHeaderTools();
  refreshHomeCollections();
  app
    .querySelector(".home-collections")!
    .addEventListener("click", ({ target }) => {
      const tile = (target as Element).closest<HTMLElement>(
        "[data-collection]",
      );
      if (tile) openCollection(tile.dataset.collection);
    });
  app
    .querySelector(".home-browse")!
    .addEventListener("click", () => openDestination(1, true));
  paintPreviews(app, boards);
  app.querySelector(".paused-toggle")?.addEventListener("click", () => {
    viewingPaused = !viewingPaused;
    welcome();
    app.querySelector("h1")?.focus();
  });
  app
    .querySelectorAll<HTMLButtonElement>("[data-resume-index]")
    .forEach((button) => {
      button.addEventListener("click", (event) => {
        void openSavedBoard(
          boards[Number(button.dataset.resumeIndex)],
          event.detail === 0,
        );
      });
    });
  function openStarter(event: MouseEvent) {
    if (event.currentTarget instanceof HTMLElement)
      event.currentTarget.focus({ preventScroll: true });
    void openPicture(starter, event.detail === 0, "starter");
  }
  app
    .querySelector<HTMLButtonElement>(".welcome-play")!
    .addEventListener("click", (event) => {
      if (tableSave.saving || tableSave.needsClear) return;
      if (hero) void openSavedBoard(hero, event.detail === 0);
      else if (settingUp) openStarter(event);
      else openDestination(1);
    });
  app
    .querySelector<HTMLButtonElement>(".starter-play")
    ?.addEventListener("click", openStarter);
  app
    .querySelector<HTMLButtonElement>(".home-history")
    ?.addEventListener("click", (event) => {
      if (event.currentTarget instanceof HTMLElement)
        event.currentTarget.focus({ preventScroll: true });
      void openPicture(art, event.detail === 0, "library");
    });
  app
    .querySelector<HTMLButtonElement>(".change-size")
    ?.addEventListener("click", (event) => {
      if (event.currentTarget instanceof HTMLElement)
        event.currentTarget.focus({ preventScroll: true });
      void openPicture(art, event.detail === 0, "change-size", hero?.attempt);
    });
  app.querySelectorAll<HTMLDialogElement>("dialog").forEach((dialog) => {
    dialog.addEventListener("cancel", (event) => {
      if (tableSave.saving) event.preventDefault();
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
      if (tableSave.saving || clearPinRevision === undefined) return;
      if (
        tableSave.pendingMove &&
        !(await persist(tableSave.currentAttempt, clearPinRevision))
      ) {
        dialog.querySelector(".dialog-pending")!.textContent =
          "Your recent moves are still in this tab. Use Free up space before clearing this board.";
        return;
      }
      if (
        tableSave.currentAttempt &&
        isFinished(tableSave.currentAttempt) &&
        tableSave.hasUnsavedChanges &&
        !(await persist(tableSave.currentAttempt, clearPinRevision))
      ) {
        dialog.querySelector(".dialog-pending")!.textContent =
          `Finish still pending. ${tableSave.notice}`;
        return;
      }
      const id = playerId();
      const pin = clearPinRevision;
      const saved = await persist(null, pin);
      if (saved) {
        tableSave.currentAttempt = null;
        tableSave.notice = "";
      }
      welcome(false);
      app.querySelector<HTMLButtonElement>(".welcome-play")!.focus();
      if (saved && "clearedBoard" in saved && saved.clearedBoard) {
        const cleared = saved.clearedBoard;
        const expires = Date.now() + storageUndoMs;
        const notice = document.createElement("span");
        notice.className = "clear-undo";
        const message = document.createElement("span");
        message.setAttribute("role", "status");
        message.textContent = "Board cleared";
        const undo = document.createElement("button");
        undo.type = "button";
        undo.textContent = "Undo";
        undo.setAttribute("aria-label", "Undo board clear");
        notice.append(message, undo);
        const deadline = window.setTimeout(() => {
          // A restore still running reports its own result.
          if (undo.disabled) return;
          if (notice.contains(document.activeElement))
            app.querySelector<HTMLButtonElement>(".welcome-play")?.focus();
          notice.remove();
        }, storageUndoMs);
        undo.addEventListener("click", async () => {
          if (
            tableSave.saving ||
            id !== playerId() ||
            tableSave.hasUnsavedChanges
          )
            return;
          undo.disabled = true;
          try {
            await restoreClearedBoard(id, pin, cleared, expires);
            window.clearTimeout(deadline);
            if (id !== playerId() || !undo.isConnected) return;
            const loaded = await readPhotoLibraryState(id);
            if (
              id !== playerId() ||
              !undo.isConnected ||
              tableSave.hasUnsavedChanges
            )
              return notice.remove();
            applyTable(loaded.state);
            tableSave.notice = "Board restored.";
            welcome();
            app.querySelector<HTMLButtonElement>(".welcome-play")?.focus();
          } catch {
            message.textContent =
              "Could not restore this board. Your current saves are still available.";
            if (Date.now() >= expires) undo.remove();
            else undo.disabled = false;
          }
        });
        // Last in the row, so it follows the Home action it sits beside.
        app.querySelector(".welcome .welcome-actions")?.append(notice);
      }
    });
  const olderDialog = app.querySelector<HTMLDialogElement>(".earlier-dialog");
  app
    .querySelector(".earlier-table")
    ?.addEventListener("click", () => olderDialog?.showModal());
  app
    .querySelector<HTMLButtonElement>(".confirm-earlier")
    ?.addEventListener("click", async () => {
      if (!tableSave.earlierAttempt || tableSave.saving) return;
      if (tableSave.pendingMove) {
        olderDialog
          ?.querySelector(".dialog-pending")
          ?.replaceChildren(
            "Save the recent moves in this tab before opening the earlier save.",
          );
        return;
      }
      const chosen = tableSave.earlierAttempt;
      const request = ++pictureRequest;
      if (chosen.artwork !== starter.id) {
        olderDialog!.close();
        const page = app.firstElementChild;
        if (
          !(await loadPicture(artOf(chosen), request)) ||
          request !== pictureRequest ||
          tableSave.saving ||
          page !== app.firstElementChild ||
          tableSave.earlierAttempt !== chosen ||
          document.querySelector("dialog[open]")
        )
          return;
      }
      const wasUnsaved = tableSave.hasUnsavedChanges;
      const legacyId =
        chosen.id !== tableSave.currentAttempt?.id ? chosen.id : undefined;
      if (await persist(chosen, undefined, legacyId, undefined, true)) {
        tableSave.currentAttempt = chosen;
        tableSave.notice = `Earlier ${activePlayer ? "puzzle" : "Guest"} save opened. More recent moves may be missing from this board. The earlier copy has no undo history.`;
        showAttempt(chosen, true);
      } else {
        if (tableSave.revision !== undefined) {
          tableSave.notice = wasUnsaved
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
      !tableSave.saving &&
      (!tableSave.hasUnsavedChanges ||
        Boolean(await persist(tableSave.currentAttempt))),
    () =>
      !tableSave.saving &&
      !tableSave.hasUnsavedChanges &&
      !document.querySelector("dialog[open]"),
  );
}

async function showAttempt(attempt: TableAttempt, fromKeyboard: boolean) {
  const page = app.firstElementChild;
  if (!(await holdPlayLock())) {
    showPictureError(
      "Pieceglade is preparing an update. Try again in a moment.",
    );
    return;
  }
  // An older tab can resume after the permissions changed elsewhere.
  await refreshPlaySettings().catch(() => {});
  if (
    page !== app.firstElementChild ||
    tableSave.currentAttempt?.id !== attempt.id
  ) {
    releaseIdlePlayLock();
    return;
  }
  const photo = photoPuzzle(attempt.artwork)?.photo;
  if (isPhotoId(attempt.artwork) && !photo) {
    releaseIdlePlayLock();
    return;
  }
  if (
    photo &&
    (photoBoard?.id !== photo.id || photoBoard.grid !== attempt.grid)
  ) {
    try {
      const output = await preparePhotoBoard(photo, findGrid(attempt.grid)!);
      if (
        !photoPuzzle(photo.id) ||
        page !== app.firstElementChild ||
        tableSave.currentAttempt?.id !== attempt.id
      ) {
        releaseIdlePlayLock();
        return;
      }
      usePhotoBoard(photo.id, attempt.grid, output.board);
    } catch {
      showPictureError(
        "Couldn’t prepare the photo. Your saved puzzle is still here. Try again.",
      );
      releaseIdlePlayLock();
      return;
    }
  }
  closePhotoImport?.();
  closePhotoImport = undefined;
  placed = new Set(attempt.placed);
  selected = undefined;
  if (placed.size === pieceCount(attempt)) {
    finish();
    return;
  }
  renderTable();
  app.scrollIntoView({ block: "start" });
  app.querySelector<HTMLElement>("h1")!.focus({ preventScroll: !fromKeyboard });
}

function releaseIdlePlayLock() {
  if (
    app.classList.contains("appearance-shell") &&
    !app.querySelector(".finish") &&
    !tableSave.hasUnsavedChanges
  )
    void releasePlayLock();
}

async function start(
  art: Artwork,
  fromKeyboard: boolean,
  cut: AttemptCut,
  order: number[],
) {
  if (tableSave.saving || tableSave.needsClear) return;
  const page = app.firstElementChild;
  if (!(await holdPlayLock())) {
    showPictureError(
      "Pieceglade is preparing an update. Try again in a moment.",
    );
    return;
  }
  if (page !== app.firstElementChild || tableSave.saving) {
    if (!tableSave.saving) releaseIdlePlayLock();
    return;
  }
  const grid = findGrid(cut.grid) ?? defaultGrid;
  const photo = photoPuzzle(art.id)?.photo;
  if (isPhotoId(art.id) && !photo) {
    releaseIdlePlayLock();
    return;
  }
  let output: PhotoOutput | undefined;
  if (photo) {
    try {
      output = await preparePhotoBoard(photo, grid);
    } catch {
      showPictureError(
        "Couldn’t prepare the photo. Try again or choose a smaller size.",
      );
      releaseIdlePlayLock();
      return;
    }
    if (page !== app.firstElementChild || tableSave.saving) {
      if (!tableSave.saving) releaseIdlePlayLock();
      return;
    }
  }
  const playOwner = owner();
  const next = createAttempt({
    id: newId(),
    artwork: art.id,
    cut,
    owner: playOwner,
    order,
    sound: false,
    photoColours: output?.colours,
  });
  const savePolicy = tableSave.newAttemptPolicy();
  if (savePolicy.validateLocalStart) {
    const error = attemptStartError(playOwner, next);
    if (error) {
      showPictureError(error.message);
      releaseIdlePlayLock();
      return;
    }
  }
  const saved = (await saveCurrentBoard()) && (await persist(next));
  if (!savePolicy.canStart(saved)) {
    showPictureError(
      `Couldn’t start the new attempt. ${tableSave.notice || "Reload to reopen your saved puzzles."}`,
    );
    releaseIdlePlayLock();
    return;
  }
  if (photo && (!saved || !photoPuzzle(photo.id))) {
    releaseIdlePlayLock();
    return;
  }
  if (photo && output) usePhotoBoard(photo.id, grid.id, output.board);
  viewingPaused = false;
  tableSave.keepMove(next, saved);
  showAttempt(next, fromKeyboard);
}

function artworkLayer() {
  return `<image href="${artOf(tableSave.currentAttempt).src}" width="${boardWidth}" height="${boardHeight}" />`;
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

function bindTableAccessibility(mode: GridPreset["mode"]) {
  const table = app.querySelector<HTMLElement>(".table")!;
  const settings = tableAccessibility();
  applyTableAccessibility(table, mode, settings);
  const dialog = table.querySelector<HTMLDialogElement>(".puzzle-settings")!;
  const appearance = dialog.querySelector(".puzzle-look .preference-fields")!;
  appearance.insertAdjacentHTML(
    "beforeend",
    appearanceChoices(look().appearance),
  );
  dialog
    .querySelector(".puzzle-settings-message")!
    .insertAdjacentHTML(
      "beforebegin",
      `<details class="preference-section" name="puzzle-settings-sections"><summary>Table accessibility</summary><form class="preference-fields puzzle-access-settings">${accessibilityFields(playerAccessibility())}</form></details>`,
    );
  dialog
    .querySelector(".puzzle-access-settings")!
    .addEventListener("submit", (event) => event.preventDefault());
  dialog.addEventListener("change", async (event) => {
    const input = event.target;
    if (!(
      input instanceof HTMLInputElement || input instanceof HTMLSelectElement
    ))
      return;
    const access = input.closest<HTMLFormElement>(".puzzle-access-settings");
    const lookChange = input.name === "appearance";
    if (!access && !lookChange) return;
    const initial = {
      ...owner().preferences,
      look: look(),
      accessibility: playerAccessibility(),
    };
    const message = dialog.querySelector<HTMLElement>(
      ".puzzle-settings-message",
    )!;
    const fields = input.closest("fieldset")!;
    message.hidden = true;
    fields.disabled = true;
    try {
      const result = await savePlayerPreferences(playerId(), initial, {
        ...initial,
        look: lookChange
          ? {
              ...initial.look,
              appearance: input.value as typeof initial.look.appearance,
            }
          : initial.look,
        accessibility: access
          ? readAccessibilityFields(access, initial.accessibility)
          : initial.accessibility,
      });
      if (result.player) acceptProfile(result.player);
      else {
        ++playRead;
        guestLook = result.guestLook ?? defaultLook;
        guestAccessibility = result.guestAccessibility;
        playChannel.postMessage("changed");
      }
      applyAppearance();
      applyTableAccessibility(table, mode, tableAccessibility());
      if (table.isConnected) refreshOpenHelp?.();
    } catch {
      if (access) access.innerHTML = accessibilityFields(initial.accessibility);
      else
        dialog.querySelector<HTMLInputElement>(
          `[name="appearance"][value="${initial.look.appearance}"]`,
        )!.checked = true;
      message.textContent = "Could not save your settings.";
      message.hidden = false;
    } finally {
      fields.disabled = false;
    }
  });

  const cue = document.createElement("p");
  cue.className = "placement-cue visually-hidden";
  cue.setAttribute("role", "status");
  const status = table.querySelector(".table-status");
  if (status) status.prepend(cue);
  else table.querySelector(".play-area")!.after(cue);
}

function reportPlacement(saved: boolean, cell?: string) {
  const cue = app.querySelector<HTMLElement>(
    cell ? ".cell-outcome" : ".placement-cue",
  );
  if (!cue || !tableSave.currentAttempt) return;
  const progress = `${placed.size} of ${pieceCount(tableSave.currentAttempt)} pieces placed`;
  const result = cell ? `Placed at ${cell}. ` : "";
  const remaining = cell
    ? ` ${pieceCount(tableSave.currentAttempt) - placed.size} remaining.`
    : "";
  const message = saved
    ? `${result || voice().placed + " "}${progress}.${remaining}`
    : `${result}${progress} in this tab.${remaining} Changes are unsaved.`;
  cue.textContent = message;
  if (cell) status.textContent = message;
}

let refreshTableHistory: (() => void) | undefined;
let cancelTableGesture: (() => void) | undefined;

function canStepHistory(direction: HistoryDirection) {
  return (
    !tableSave.saving &&
    !tableSave.hasUnsavedChanges &&
    !tableSave.completionDamaged &&
    tableSave.revision !== undefined &&
    tableSave.historyMoves[direction]
  );
}

async function playHistory(direction: HistoryDirection, id: string) {
  if (!canStepHistory(direction) || tableSave.currentAttempt?.id !== id) return;
  historyAnnouncements.textContent = "";
  const applied = await persist(null, undefined, undefined, { id, direction });
  syncSaveStatus();
  if (!applied || !tableSave.currentAttempt) return;
  placed = new Set(tableSave.currentAttempt.placed);
  selected = undefined;
  const progress = `${placed.size} of ${pieceCount(tableSave.currentAttempt)} pieces placed`;
  historyAnnouncements.textContent =
    direction === "undo" ? "Move undone." : "Move redone.";
  status.textContent = progress;
  const count = app.querySelector(".table-progress");
  if (count) count.textContent = progress;
  return tableSave.currentAttempt;
}

function renderTable() {
  app.classList.remove("appearance-shell");
  clearGesture();
  refreshOpenHelp = undefined;
  refreshTableHistory = undefined;
  cancelTableGesture = undefined;
  const current = tableSave.currentAttempt!;
  if (studioSave && studioSave.attemptId !== current.id) clearStudioSave();
  if (tableActivity?.id !== current.id) {
    stopTableActivity();
    savedActivity = current.activity;
    tableActivity = bindTableActivity(
      app,
      current,
      () => tableSave.currentAttempt,
      owner,
      saveActivity,
      async () => {
        if (!tableSave.hasUnsavedChanges) return saveActivity();
        if (tableSave.pendingMove) return false;
        const saved = await saveCurrentBoard();
        syncSaveStatus();
        refreshTableHistory?.();
        return Boolean(saved);
      },
      () => !tableSave.saving && tableSave.revision !== undefined,
    );
  }
  const activity = tableActivity!;
  const grid = findGrid(current.grid)!;
  const total = grid.count;
  status.textContent = `${placed.size} of ${total} pieces placed`;
  const mode = boardMode(current);
  const header = `<header class="table-header puzzle-header" role="region" aria-label="Toolbar">
      <button type="button" class="secondary home">Home</button>
      <div class="puzzle-identity"><div class="puzzle-title">
        <h1 id="table-title" tabindex="-1">${artOf(current).title}</h1>
      </div><div class="puzzle-progress"><p class="table-progress">${status.textContent}</p></div></div>
      ${quotaStatus()}
    </header>`;
  if (current.engineVersion === seededEngineVersion) {
    const art = artOf(current);
    const table = seededTable(
      current,
      photoBoard?.id === current.artwork && photoBoard.grid === current.grid
        ? { ...art, src: photoBoard.url }
        : art,
      placed,
      header,
      saveStatus(true),
      owner,
      saveTimer,
      activity,
    );
    app.innerHTML = table.markup;
    app.querySelector(".home")!.addEventListener("click", leaveTable);
    activity.mount((100 * placed.size) / total);
    bindTableAccessibility(mode);
    const { refreshHelp, refreshHistory, cancelGesture } = table.bind(
      app,
      async (change, fromKeyboard, cell) => {
        if (tableSave.saving || tableSave.currentAttempt?.id !== current.id)
          return false;
        if (
          tableSave.hasUnsavedChanges &&
          tableSave.revision !== undefined &&
          !(await saveBeforeNextMove())
        )
          return false;
        const next = change;
        const placedMore = next.placed.length > placed.size;
        const saved = await persist(next);
        tableSave.keepMove(next, saved);
        placed = new Set(change.placed);
        const progress = `${placed.size} of ${total} pieces placed`;
        if (!cell) status.textContent = progress;
        app.querySelector(".table-progress")!.textContent = progress;
        syncSaveStatus();
        if (placedMore) reportPlacement(!tableSave.hasUnsavedChanges, cell);
        if (placed.size === total) {
          finish(saved ? saved.newFinish : undefined);
          if (cell)
            status.textContent = `Placed at ${cell}. All ${total} pieces placed.${saved ? "" : " The finish is unsaved."}`;
        }
        return true;
      },
      {
        available: canStepHistory,
        step: async (direction) => {
          const next = await playHistory(direction, current.id);
          if (next?.engineVersion === seededEngineVersion) return next;
        },
      },
    );
    syncStudioSave();
    refreshOpenHelp = refreshHelp;
    refreshTableHistory = refreshHistory;
    cancelTableGesture = cancelGesture;
    if (mode === "Playroom") bindCompactPlayroom(app.querySelector(".table")!);
    return;
  }
  app.innerHTML = `<section class="table legacy-playroom">
    ${header}
    <div class="play-area">
      <div class="board" role="group" aria-label="Puzzle board">
        <svg class="board-image" aria-hidden="true" viewBox="0 0 ${boardWidth} ${boardHeight}">
          <g class="ghost">${artworkLayer()}</g>
          ${pieces.map((_, piece) => (placed.has(piece) ? clippedPiece(piece, `placed-${piece}`) : `<path class="guide" data-shape="${piece}" d="${piecePath(piece)}"/>`)).join("")}
        </svg>
        ${pieces.map((name, piece) => `<button class="space" type="button" data-slot="${piece}" aria-label="${name} space" ${placed.has(piece) ? "disabled" : ""}></button>`).join("")}
      </div>
      <div class="shelf" role="group" aria-label="Loose pieces">
        ${tableSave.currentAttempt!.order.map((piece) => `<div class="shelf-cell">${placed.has(piece) ? "" : `<button class="piece" type="button" data-piece="${piece}" aria-label="${pieces[piece]} piece" aria-pressed="${piece === selected}">${pieceImage(piece, `loose-${piece}`)}</button>`}</div>`).join("")}
      </div>
    </div>
    ${historyControls}
    ${liveHelpMarkup(artOf(tableSave.currentAttempt), current, tableViewFields(false))}
    ${puzzleSettingsButton}
    ${saveStatus(true)}
    ${pictureCredit(artOf(tableSave.currentAttempt))}
  </section>`;
  app.querySelector(".home")!.addEventListener("click", leaveTable);
  activity.mount((100 * placed.size) / total);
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
  const image = app.querySelector<SVGSVGElement>(".board-image")!;
  let hintTarget: SVGPathElement | null = null;
  refreshOpenHelp = bindLiveHelp(
    app,
    () => tableSave.currentAttempt!,
    owner,
    async (choices) => {
      if (tableSave.saving || tableSave.currentAttempt?.id !== current.id)
        throw new Error("Wait for the current move to save, then try again.");
      const next = {
        ...tableSave.currentAttempt,
        boardHelp: boardHelpSnapshot(tableSave.currentAttempt, choices),
      };
      tableSave.keepMove(next, await persist(next));
      refreshTableHistory?.();
      syncSaveStatus();
    },
    saveTimer,
    () => {
      const piece =
        selected ??
        tableSave.currentAttempt!.order.find((piece) => !placed.has(piece));
      hintTarget?.classList.remove("hint-target");
      app
        .querySelector("[data-hint-target]")
        ?.removeAttribute("data-hint-target");
      if (piece === undefined) return;
      hintTarget = image.querySelector(`[data-shape="${piece}"]`);
      hintTarget?.classList.add("hint-target");
      app
        .querySelector(`[data-piece="${piece}"]`)
        ?.setAttribute("data-hint-target", "");
      return `Try the ${pieces[piece].toLowerCase()} space.`;
    },
    (help) => {
      image.dataset.ghost = help.ghost;
      image.dataset.outlines = String(help.outlines);
      if (!help.hints) {
        hintTarget?.classList.remove("hint-target");
        app
          .querySelector("[data-hint-target]")
          ?.removeAttribute("data-hint-target");
      }
    },
    activity,
  );
  bindTableAccessibility(boardMode(current));
  const legacyHeader = app.querySelector(".table-header")!;
  const legacyTools = document.createElement("div");
  legacyTools.className = "playroom-toolbar puzzle-toolbar";
  legacyTools.append(
    app.querySelector(".history-controls")!,
    ...app.querySelector(".board-help-actions")!.children,
    app.querySelector(".puzzle-settings-toggle")!,
  );
  addToolbarIcons(
    legacyHeader.querySelector(".home")!,
    legacyTools,
    legacyTools.querySelector(".picture-peek") ?? undefined,
  );
  const reference = app.querySelector("#board-reference");
  if (reference) app.querySelector(".board")!.append(reference);
  legacyHeader.append(legacyTools);
  legacyHeader.after(app.querySelector(".board-hint")!);
  const color = app.querySelector<HTMLInputElement>('[name="tableColor"]')!;
  const table = legacyHeader.closest<HTMLElement>(".table")!;
  const savedColor = studioView(current.studio).tableColor;
  color.value = savedColor ?? "#efe6d3";
  applyTableColor(table, savedColor);
  color.addEventListener("input", () => applyTableColor(table, color.value));
  color.addEventListener("change", async () => {
    if (tableSave.saving || tableSave.currentAttempt?.id !== current.id) return;
    const next = {
      ...tableSave.currentAttempt,
      studio: studioView({
        ...tableSave.currentAttempt.studio,
        tableColor: color.value,
      }),
    };
    tableSave.keepMove(next, await persist(next));
    syncSaveStatus();
    refreshTableHistory?.();
  });
  bindCompactPlayroom(app.querySelector(".table")!);
  refreshTableHistory = bindHistoryControls(
    app.querySelector<HTMLElement>(".table")!,
    (direction) => !gesture && canStepHistory(direction),
    async (direction) => {
      const focused = document.activeElement;
      let selector = "h1";
      if (focused instanceof HTMLButtonElement) {
        for (const attribute of ["data-history", "data-slot", "data-piece"]) {
          const value = focused.getAttribute(attribute);
          if (value !== null)
            selector = `[${attribute}="${value}"]:not(:disabled)`;
        }
        for (const name of ["home", "player-switch"])
          if (focused.classList.contains(name)) selector = `.${name}`;
      }
      const stepping = playHistory(direction, current.id);
      refreshTableHistory?.();
      if (await stepping) {
        renderTable();
        const target = app.querySelector<HTMLElement>(selector);
        if (target?.closest(".playroom-compact #table-more[hidden]"))
          app.querySelector<HTMLButtonElement>(".table-more-toggle")?.click();
        (target ?? app.querySelector<HTMLElement>("h1"))?.focus({
          preventScroll: true,
        });
      } else if (
        focused instanceof HTMLElement &&
        document.activeElement === document.body
      ) {
        focused.focus({ preventScroll: true });
      }
      refreshTableHistory?.();
    },
  );
}

async function attempt(
  piece: number,
  slot: number,
  fromKeyboard = false,
  snapped = false,
) {
  if (tableSave.saving || !tableSave.currentAttempt) return;
  if (
    tableSave.hasUnsavedChanges &&
    tableSave.revision !== undefined &&
    !(await saveBeforeNextMove())
  ) {
    refreshTableHistory?.();
    return;
  }
  const next = place(placed, piece, slot);
  if (next === placed) return;
  if (snapped) tableActivity?.snap();
  const attempt = {
    ...tableSave.currentAttempt,
    placed: [...next],
  };
  const saved = await persist(attempt);
  tableSave.keepMove(attempt, saved);
  placed = next;
  selected = undefined;
  if (placed.size === pieceCount(attempt)) {
    reportPlacement(!tableSave.hasUnsavedChanges);
    finish(saved ? saved.newFinish : undefined);
  } else {
    renderTable();
    reportPlacement(!tableSave.hasUnsavedChanges);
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
    if (event.button !== 0 || !event.isPrimary || gesture || tableSave.saving)
      return;
    gesture = {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      source: button,
    };
    refreshTableHistory?.();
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
      proxy.setAttribute("aria-hidden", "true");
      applyTableAccessibility(proxy, "Playroom", tableAccessibility());
      proxy.style.width = `${(board.width * (pieceWidth + 150)) / boardWidth}px`;
      proxy.innerHTML = pieceImage(piece, `held-${piece}`);
      document.body.append(proxy);
      button.classList.add("carrying");
      gesture.proxy = proxy;
    }
    gesture.proxy.style.left = `${event.clientX}px`;
    gesture.proxy.style.top = `${event.clientY - lift(event)}px`;
  });

  button.addEventListener("pointerup", (event) => {
    if (!gesture || event.pointerId !== gesture.id) return;
    if (!gesture.proxy) {
      clearGesture();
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
    const current = tableSave.currentAttempt!;
    const snap = effectiveLiveHelp(
      owner(),
      boardMode(current),
      boardChoices(current),
    ).snap;
    const snapped = Boolean(point && fitsDrop(piece, point.x, point.y, snap));
    clearGesture(!snapped);
    if (snapped) {
      void attempt(piece, piece, false, true).finally(() =>
        button.classList.remove("carrying"),
      );
    }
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

function finish(newFinish?: Completion) {
  clearStudioSave();
  if (!tableSave.hasUnsavedChanges) stopTableActivity();
  clearGesture();
  const style = voice();
  const classic = look().appearance === "classic";
  const art = artOf(tableSave.currentAttempt);
  const current = tableSave.currentAttempt!;
  const grid = findGrid(current.grid)!;
  const pending = tableSave.hasUnsavedChanges;
  const exception = exceptionLabel(current);
  const reward =
    !pending && style.rewards && !tableSave.completionDamaged
      ? pictureRewards(tableSave.rewardHistory).get(art.id)
      : undefined;
  const pictureFinishes = classic
    ? tableSave.completions.filter(({ artwork }) => artwork === art.id)
    : [];
  const finishIndex = pictureFinishes.findIndex(
    ({ attemptId, finishedAt }) =>
      attemptId === current.id && finishedAt !== null,
  );
  const savedFinish = pictureFinishes[finishIndex];
  const attemptNumber =
    savedFinish &&
    pictureFinishes.every(({ finishedAt }) => finishedAt !== null)
      ? finishIndex + 1
      : undefined;
  const celebrating = newFinish && !pending && style.celebrations;
  status.textContent = `${placed.size} of ${grid.count} pieces placed`;
  shell(
    `<section class="finish ${celebrating ? "just-finished" : ""}">
    <div class="preview">${pictureImage(art, "picture")}${pictureCredit(art)}</div>
    <div class="finish-copy">
      ${classic && !pending ? '<p class="finish-kicker">Complete</p>' : ""}
      <div class="finish-title">
        ${style.nubbin ? nubbin : ""}
        <h1 tabindex="-1">${pending ? "Finish pending" : classic ? art.title : style.finish}</h1>
      </div>
      <p>${classic ? "" : `${art.title} · `}${grid.count.toLocaleString()} pieces</p>
      ${exception ? `<p class="rule-exception">${exception}</p>` : ""}
      ${
        !pending && savedFinish
          ? finishActivity(
              savedFinish,
              tableSave.completions,
              owner().preferences?.performanceAnalytics !== false &&
                !tableSave.completionDamaged,
              attemptNumber,
            )
          : ""
      }
      ${reward ? finishReward(art, reward, look().appearance, style.reward, newFinish) : ""}
      <div class="finish-actions">
        <button class="secondary finish-home" type="button">Home</button>
        ${
          pending && tableSave.revision !== undefined
            ? '<button class="primary retry-finish" type="button">Retry saving finish</button>'
            : !pending && exception
              ? '<button class="secondary finish-size" type="button">Choose a puzzle size</button>'
              : ""
        }
        ${favouriteButton(art.title, art.id, favourites.has(art.id))}
        <button class="secondary finish-share-button" type="button" aria-label="Share picture">
          <svg aria-hidden="true" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 15V3m-4 4 4-4 4 4M7 10H5v11h14V10h-2"/></svg>
        </button>
      </div>
      <a class="download-finished-picture" href="${art.src}" download="${art.filename}" hidden></a>
      <p class="finish-share-status" role="status"></p>
      ${pending ? `<p>${tableSave.revision === undefined ? "This tab can’t save the final placement. Reload to open the latest saved board." : "Your final placement is only in this tab. Keep it open until the finish is saved."}</p>` : ""}
      ${saveStatus()}
    </div>
  </section>`,
    null,
  );
  bindFinishShare(art);
  const earned = Array.from(app.querySelectorAll("[data-new-reward]"), (node) =>
    node.textContent?.trim(),
  );
  rewardAnnouncements.textContent = earned.length
    ? `${art.title}. ${earned.join(". ")}.`
    : "";
  app
    .querySelector<HTMLButtonElement>(".finish-size")
    ?.addEventListener("click", (event) => {
      if (event.currentTarget instanceof HTMLElement)
        event.currentTarget.focus({ preventScroll: true });
      void openPicture(art, event.detail === 0, "change-size", current);
    });
  app
    .querySelector(".finish-home")
    ?.addEventListener("click", () => openDestination(0));
  app.querySelector(".view-picture-rewards")?.addEventListener("click", () => {
    if (tableSave.saving) return;
    const pictureAwards = Array.from(
      app.querySelectorAll(".reward-stamp [data-new-reward]"),
      (node) => node.textContent?.trim(),
    );
    rewardEntry = { artwork: art.id, earned: pictureAwards.join(" · ") };
    openDestination(3);
  });
  app.querySelector(".retry-finish")?.addEventListener("click", async () => {
    if (tableSave.saving) return;
    const saved = await persist(current);
    finish(saved ? saved.newFinish : undefined);
    if (!saved) app.querySelector<HTMLButtonElement>(".retry-finish")?.focus();
  });
  void refreshFavourites();
  app.querySelector<HTMLElement>("h1")!.focus({ preventScroll: true });
  window.scrollTo(0, 0);
}

function bindFinishShare(art: Artwork) {
  const trigger = app.querySelector<HTMLButtonElement>(".finish-share-button")!;
  const download = app.querySelector<HTMLAnchorElement>(
    ".download-finished-picture",
  )!;
  const message = app.querySelector(".finish-share-status")!;
  const image = app.querySelector<HTMLImageElement>(
    ".finish .preview .picture",
  )!;
  const credit = app.querySelector(".finish .image-credit");
  const attribution = credit
    ? [
        credit.textContent?.trim(),
        ...Array.from(credit.querySelectorAll("a"), (link) => link.href),
      ]
        .filter(Boolean)
        .join("\n")
    : undefined;
  let file: File | undefined;
  let sharing = false;

  trigger.addEventListener("click", async () => {
    if (sharing) return;
    if (!file) {
      message.textContent = "";
      download.click();
      return;
    }
    sharing = true;
    message.textContent = "";
    try {
      await navigator.share({ files: [file], text: attribution });
    } catch (error) {
      if (!(error instanceof DOMException && error.name === "AbortError")) {
        file = undefined;
        message.textContent =
          "Could not share. Tap again to download the picture.";
      }
    } finally {
      sharing = false;
    }
  });

  if (!navigator.share || !navigator.canShare) return;
  trigger.disabled = true;
  void (async () => {
    try {
      await image.decode();
      const canvas = document.createElement("canvas");
      const scale = Math.min(
        1,
        1600 / Math.max(image.naturalWidth, image.naturalHeight),
      );
      canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
      canvas
        .getContext("2d")!
        .drawImage(image, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve),
      );
      if (!blob) return;
      const picture = new File(
        [blob],
        art.filename.replace(/\.[^.]+$/, "") + ".png",
        { type: "image/png" },
      );
      if (navigator.canShare({ files: [picture] })) file = picture;
    } catch {
      // The original picture remains available to download.
    } finally {
      trigger.disabled = false;
    }
  })();
}

function playerButton() {
  return `<div class="player-menu-anchor"><button class="player-switch current-player" type="button" aria-haspopup="dialog" aria-expanded="false" aria-controls="player-picker">
    ${activePlayer ? avatar(activePlayer.avatar) : guestAvatar}
    <span class="player-switch-label"></span>
    <span class="player-switch-chevron" aria-hidden="true">▾</span>
  </button></div>`;
}

function bindPlayerButton() {
  const button = app.querySelector<HTMLButtonElement>(".player-switch")!;
  const name = activePlayer?.name ?? "Guest";
  button.querySelector(".player-switch-label")!.textContent = name;
  button.setAttribute("aria-label", `Switch player, current player ${name}`);
  button.addEventListener("click", () => {
    const menu =
      button.parentElement!.querySelector<HTMLDialogElement>(
        ".player-menu[open]",
      );
    if (menu) dismissPlayerMenu(menu);
    else void openPlayers();
  });
}

function applyTable(loaded: SavedTableState) {
  clearStudioSave();
  stopTableActivity();
  viewingPaused = false;
  tableSave.load(loaded);
  saveAnnouncements.setAttribute(
    "aria-label",
    activePlayer ? "Puzzle save status" : "Guest save status",
  );
}

async function openPlayers(keepGuest = false) {
  if (tableSave.saving) return;
  const opener = app.querySelector<HTMLButtonElement>(
    keepGuest ? ".keep-guest" : ".player-switch",
  );
  clearGesture();
  let inheritedGuestLook = guestLook;
  let inheritedGuestAccessibility = guestAccessibility;
  try {
    const roster = await loadPlayers();
    profiles = roster.profiles;
    inheritedGuestLook = roster.guestLook ?? defaultLook;
    inheritedGuestAccessibility = roster.guestAccessibility;
  } catch {
    // The picker can still show known players and report failed writes.
  }
  if (
    tableSave.saving ||
    !opener?.isConnected ||
    document.querySelector("dialog[open]")
  )
    return;
  playerPicker(
    opener,
    profiles,
    activePlayer?.id ?? null,
    {
      grownUps: openGrownUps,
      async select(id) {
        await saveBeforeSwitch();
        const result = await changePlayer(() => selectPlayer(id));
        profiles = result.profiles;
        guestLook = result.guestLook ?? defaultLook;
        guestPlay = result.guestPlay;
        guestRecentGrids = result.guestRecentGrids;
        guestAccessibility = result.guestAccessibility;
        activePlayer = profiles.find((profile) => profile.id === id) ?? null;
        applyTable(result.state);
        returnHomeAfterSwitch();
      },
      async create(details, converting, pinRevision) {
        if (converting && tableSave.revision === undefined) {
          throw new Error(
            tableSave.notice ||
              "Reload to open the saved Guest table before keeping it.",
          );
        }
        // Without a PIN, adding a player asks nothing. Keeping Guest as a teen
        // or grown-up would open Guest's Journal privacy, so check then.
        if (
          converting &&
          isGrownUpAge(details.age) &&
          !(await readOrWrite("readonly", [pinKey], ([value]) =>
            Boolean(readPin(value).hash),
          )) &&
          (await grownUpGate("permissions")) === undefined
        )
          throw new Error(
            "A grown-up needs to check that age. Nothing was saved.",
          );
        await saveBeforeSwitch(converting, pinRevision);
        const result = await changePlayer(() =>
          createProfile(
            details,
            converting ? tableSave.revision : undefined,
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
    inheritedGuestAccessibility,
  );
}

async function openGrownUps() {
  let renamed = false;
  await grownUpGate("settings", (player, saved) => {
    profiles = saved;
    if (activePlayer?.id === player.id) activePlayer = player;
    renamed = true;
  });
  if (!renamed || tableSave.saving || makingPhoto()) return;
  refreshPage();
  app.querySelector<HTMLButtonElement>(".player-switch")?.focus();
}

async function saveBeforeSwitch(keepingGuest = false, pinRevision?: number) {
  const decision = await tableSave.beforePlayerSwitch(
    keepingGuest,
    () => saveActivity(true),
    async (attempt) => {
      const saved = await persist(attempt, pinRevision);
      syncSaveStatus();
      return saved;
    },
  );
  if (
    decision === "confirm-discard" &&
    !(await confirmAction(
      {
        title: "Leave without saving?",
        message:
          "This table could not be saved. Leaving this player discards changes made in this tab.",
        action: "Discard and leave",
        cancel: "Stay here",
      },
      document.querySelector("#player-picker"),
    ))
  )
    throw new Error(
      "Player change cancelled. Your current table is still open.",
    );
}

function returnHomeAfterSwitch() {
  photoRender?.controller.abort();
  clearPhotoBoard();
  rewardEntry = undefined;
  document.querySelector<HTMLDialogElement>(".player-dialog[open]")?.close();
  favourites = new Set();
  announceFavourite("");
  void refreshFavourites();
  welcome(false);
  resetLibraryView();
  app.querySelector<HTMLButtonElement>(".welcome-play")!.focus();
}

function refreshLibraryAvailability() {
  const rendered = app.querySelector<HTMLElement>(".library");
  if (
    destination === 1 &&
    rendered &&
    rendered.dataset.online !== String(navigator.onLine) &&
    !tableSave.saving &&
    !document.querySelector("dialog[open]")
  ) {
    const position = currentLibraryPosition();
    renderDestination();
    restoreLibraryPosition(position);
  }
}

function refreshDownloadsUI() {
  const panel = app.querySelector<HTMLElement>(".offline-collections");
  if (panel) renderDownloads(panel);
  refreshHomeCollections();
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
    tableSave.saving ||
    document.querySelector("dialog[open]")
  )
    return;
  downloadedPicturesChanged = false;
  if (app.querySelector(".library")) {
    const position = currentLibraryPosition();
    const inResults = app
      .querySelector(".library-results")
      ?.contains(document.activeElement);
    renderLibraryResults();
    if (inResults) restoreLibraryPosition(position);
  }
}

window.addEventListener("offline-pictures-change", () => {
  refreshHomeCollections();
  downloadedPicturesChanged = true;
  refreshDownloadedPictures();
});
document.addEventListener(
  "close",
  () => window.setTimeout(reconcileLibraryAvailability, 0),
  true,
);

async function reopen() {
  const settingsOpen = Boolean(app.querySelector(".home-settings[open]"));
  app.textContent = "Checking saved tables…";
  try {
    const loaded = await loadActiveTable();
    profiles = loaded.profiles;
    activePlayer = loaded.player;
    guestLook = loaded.guestLook ?? defaultLook;
    guestPlay = loaded.guestPlay;
    guestRecentGrids = loaded.guestRecentGrids;
    guestAccessibility = loaded.guestAccessibility;
    applyTable(loaded.state);
  } catch (error) {
    if (error instanceof SaveUpdateError) {
      app.innerHTML = `<section class="update-recovery" aria-labelledby="update-recovery-title">
        <h1 id="update-recovery-title" tabindex="-1">Saved puzzles couldn’t be opened</h1>
        <p>Pieceglade couldn’t finish checking your saves. Your saved puzzles are still on this device.</p>
        <button type="button" class="primary">Reload and try again</button>
      </section>`;
      app.querySelector("h1")!.focus();
      app
        .querySelector("button")!
        .addEventListener("click", () => location.reload());
      return;
    }
    tableSave.notice = `Pieceglade could not open the saved ${tableLabel()}. You can play in this tab, but changes may not be saved.`;
  }
  await refreshFavourites();
  welcome(settingsOpen);
}

function canRestoreBackup() {
  return !tableSave.saving && !tableSave.hasUnsavedChanges;
}

function reloadAfterRestore() {
  stopTableActivity();
  void reopen().then(() => app.querySelector<HTMLElement>("h1")?.focus());
}

async function refreshErasedJournal(id: string | null) {
  if (id !== playerId()) return;
  if (activityWrite) await activityWrite;
  const { state } = await readPhotoLibraryState(id);
  if (id !== playerId() || tableSave.saving || tableSave.hasUnsavedChanges)
    return;
  const onJournal = app.querySelector(".journal");
  const onTable = app.querySelector(".table-header, .finish");
  ++pictureRequest;
  applyTable(state);
  if (app.querySelector(".offline-collections")) return;
  if (onTable && tableSave.currentAttempt) {
    placed = new Set(tableSave.currentAttempt.placed);
    selected = undefined;
    if (isFinished(tableSave.currentAttempt)) finish();
    else renderTable();
  } else if (onJournal) {
    app.querySelector<HTMLDialogElement>(".journal dialog[open]")?.close();
    refreshPage();
  } else if (app.querySelector(".destination")) renderDestination();
  else welcome();
}

window.addEventListener("storage", (event) => {
  if (event.key !== journalChangeKey || !event.newValue) return;
  try {
    const { player } = JSON.parse(event.newValue);
    void refreshErasedJournal(player).catch(() => {});
  } catch {
    // Ignore invalid change notifications.
  }
});

requirePlayWidth(() => {
  clearGesture();
  cancelTableGesture?.();
});
void reopen();

app.addEventListener("click", (event) => {
  if (!(event.target instanceof Element) || tableSave.saving) return;
  const opener = event.target.closest<HTMLElement>("[data-open-storage]");
  if (!opener) return;
  // Safari does not focus a tapped button; the panel returns focus to it.
  opener.focus({ preventScroll: true });
  void openStoragePanel(
    (owner, board) =>
      owner.id === playerId() &&
      tableSave.hasUnsavedChanges &&
      (board.onTable || board.id === tableSave.currentAttempt?.id),
    async (owner, id) => {
      if (owner !== playerId()) return;
      const loaded = await readPhotoLibraryState(owner);
      if (owner !== playerId()) return;
      if (
        !tableSave.hasUnsavedChanges &&
        (tableSave.currentAttempt?.id === id ||
          (!tableSave.currentAttempt && loaded.state.attempt?.id === id) ||
          (app.querySelector(".welcome") &&
            loaded.state.revision !== tableSave.revision))
      ) {
        applyTable(loaded.state);
        if (!makingPhoto()) welcome();
        return;
      }
      tableSave.archived = loaded.state.archived;
      tableSave.completions = loaded.state.completions;
      tableSave.rewardHistory = loaded.state.rewardHistory;
      tableSave.achievementEvidence = loaded.state.achievements;
      tableSave.sealedAttemptIds = new Set(
        tableSave.completions.map((row) => row.attemptId),
      );
      if (app.querySelector(".welcome") && !app.querySelector(".table"))
        welcome();
      else if (app.querySelector(".journal")) renderJournal();
    },
    retryQuotaSave,
    canRestoreBackup,
    reloadAfterRestore,
    refreshErasedJournal,
    (id) => id !== playerId() || canRestoreBackup(),
    playerId(),
    opener.dataset.erase as "timing" | "journal" | undefined,
  );
});
