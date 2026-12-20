import { achievementProgress, type AchievementEvidence } from "./achievements";
import { finishAchievements, mountAchievements } from "./achievement-view";
import type { PlayActivity } from "./active-play";
import { bindTableActivity } from "./table-activity";
import { defaultSnap, emptyLayout } from "./attempt-layout";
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
  bindLiveHelp,
  boardChoices,
  boardException,
  boardHelpSnapshot,
  boardMode,
  liveHelpMarkup,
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
import { mountPhotoImport, renderPhotoLists } from "./photo-import";
import { editPlayPermissions } from "./play-permissions";
import {
  checkNewAttempt,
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
import { defaultLook, nubbin, resolveLook } from "./appearance";
import { navigation, type Destination } from "./appearance-shell";
import { appearanceSettings } from "./appearance-settings";
import {
  changeDownload,
  confirmCollectionRemoval,
  isDownloaded,
  offlineCollections,
  refreshCollections,
  renderDownloads,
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
  libraryResults,
  progressText,
  watchThumbnails,
  type LibraryFilters,
} from "./library";
import {
  ArchiveError,
  checkpointPlayActivity,
  TableConflict,
  ProfileError,
  PlayRuleError,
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
  resumeTable,
  type SavedAttempt,
  type BoardHelp,
  newId,
  pieceCount,
  type TableCut,
  selectPlayer,
  savePlayerPreferences,
  writeTable,
  stepTable,
  type Profile,
  type TableAttempt,
} from "./guest-save";
import {
  CompletionError,
  completionHistory,
  type Completion,
} from "./completions";
import { finishActivity } from "./finish-activity";
import { mountJournal } from "./journal";
import {
  finishReward,
  mountRewardBook,
  pictureRewards,
} from "./picture-rewards";
import { favouriteButton, loadFavourites, saveFavourite } from "./favourites";
import { grownUpGate } from "./grown-up-gate";
import { PinChanged, readPin } from "./household-pin";
import { pinKey } from "./save-keys";
import { readOrWrite } from "./save-transaction";
import { avatar, playerPicker } from "./player-picker";
import { makeMark, makeSteps } from "./make-view";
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

import { defaultGrid, findGrid, type GridPreset } from "./puzzle-grids";
import { chooseCut, gridLabel } from "./puzzle-setup";
import { seededEngineVersion } from "./seeded-cut";
import { mixLooseOrder, mixUpButton, shelfCapacity } from "./loose-pieces";
import { seededTable } from "./seeded-table";
import {
  applyTableAccessibility,
  readTableAccessibility,
  resolveTableAccessibility,
  type TableAccessibility,
} from "./table-accessibility";
import {
  bindPlayroomListen,
  playroomListenControls,
  resolveTableSound,
  showPlacementCue,
} from "./table-feedback";
import "./table-accessibility.css";
import { openBackupRestore } from "./backup-restore";
import { openStoragePanel } from "./storage-panel";
import {
  bindHistoryControls,
  historyControls,
  type HistoryDirection,
} from "./history-controls";

const app = document.querySelector<HTMLElement>("#app")!;
const mark = `<svg aria-hidden="true" viewBox="0 0 48 48"><circle cx="24" cy="9" r="4.1" fill="#f47b3b" stroke="#1e2440" stroke-width="2.5"/><rect x="5" y="15" width="38" height="28" rx="8" fill="#1e2440"/><path fill="#6cbca5" d="M5 33q11-10 23-3 8 5 15 0v5a8 8 0 0 1-8 8H13a8 8 0 0 1-8-8Z"/><path fill="#157669" d="M5 38q11-8 23-3 8 4 15 1a8 8 0 0 1-8 7H13a8 8 0 0 1-8-5Z"/></svg>`;
const brand = `<div class="brand">${mark}<span>Piece<span class="wordmark-end">glade</span></span></div>`;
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
const systemMotion = matchMedia("(prefers-reduced-motion: reduce)");
const tableAccessibility = () =>
  resolveTableAccessibility(playerAccessibility(), systemMotion.matches);
function applyMotionPreference() {
  const reduced = tableAccessibility().reduceMotion;
  document.documentElement.toggleAttribute(
    "data-table-reduced-motion",
    reduced,
  );
  app
    .querySelector(".table")
    ?.toggleAttribute("data-table-reduced-motion", reduced);
}
systemMotion.addEventListener("change", applyMotionPreference);
const defaultSound = () =>
  readTableAccessibility(playerAccessibility()).soundDefault;
const attemptSound = () =>
  resolveTableSound(currentAttempt?.sound, defaultSound());
let soundContext: AudioContext | undefined;

function unlockTableSound() {
  if (!attemptSound()) return;
  try {
    if (typeof AudioContext !== "function") return;
    soundContext ??= new AudioContext();
    if (soundContext.state !== "running")
      void soundContext.resume().catch(() => {});
  } catch {
    // The visible placement cue also works when audio is unavailable.
  }
}
let destination: Destination = 0;
let libraryView = "";
let collectionStatus = "";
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
  (attempt && findArtwork(attempt.artwork)) || starter;
let earlierAttempt: TableAttempt | null = null;
let touched: number | undefined;
let created: number | undefined;
let archived: SavedAttempt[] = [];
let archiveDamaged = false;
let completions: Completion[] = [];
let rewardHistory: Completion[] = [];
let achievementEvidence: AchievementEvidence | undefined;
let completionDamaged = false;
let viewingPaused = false;
const savedBoards = () =>
  currentAttempt
    ? [{ attempt: currentAttempt, touched, created }, ...archived]
    : archived;
const isOnHold = (entry: SavedAttempt) =>
  !isFinished(entry.attempt) && isPaused(entry);

function nextOrder(attempt: TableAttempt) {
  return [...attempt.order.slice(1), attempt.order[0]];
}

let revision: number | undefined;
let saving = false;
let historyMoves = { undo: false, redo: false };
let sealedAttemptIds = new Set<string>();
let notice = "";
let hasUnsavedChanges = false;
const quotaMoves: TableAttempt[] = [];
let quotaRetry: number | undefined;

function resetQuotaRetry() {
  quotaMoves.length = 0;
  window.clearTimeout(quotaRetry);
  quotaRetry = undefined;
}

function scheduleQuotaRetry() {
  window.clearTimeout(quotaRetry);
  quotaRetry = window.setTimeout(() => {
    quotaRetry = undefined;
    void retryQuotaSave();
  }, 60_000);
}

async function retryQuotaSave() {
  if (!quotaMoves.length || !currentAttempt) return;
  if (saving) {
    scheduleQuotaRetry();
    return;
  }
  const saved = await persist(quotaMoves.at(-1)!);
  if (saved && app.querySelector(".finish")) finish(false, saved.newFinish);
  else {
    syncSaveStatus();
    refreshTableHistory?.();
  }
}

function queueQuotaMove(next: TableAttempt) {
  if (quotaMoves.at(-1) !== next) quotaMoves.push(next);
  notice = `This device is out of space. ${quotaMoves.length} unsaved ${quotaMoves.length === 1 ? "move" : "moves"} only in this tab. Keep playing. Pieceglade retries every minute.`;
  if (quotaRetry === undefined) scheduleQuotaRetry();
}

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

function progressDots() {
  return `<div class="dots" aria-hidden="true">${pieces.map((_, index) => `<span class="${index < placed.size ? "filled" : ""}"></span>`).join("")}</div>`;
}

function clearGesture() {
  gesture?.proxy?.remove();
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
  const titleNote = app.querySelector(".studio-save-confirmation");
  if (titleNote) titleNote.textContent = "";
  if (saveAnnouncements.textContent === studioSave.announced)
    saveAnnouncements.textContent = "";
  studioSave = undefined;
}

function syncStudioSave() {
  if (!studioSave || studioSave.attemptId !== currentAttempt?.id || notice)
    return;
  const titleNote = app.querySelector(".studio-save-confirmation");
  if (!titleNote || getComputedStyle(titleNote).display === "none") return;
  const message = savedCopy();
  if (titleNote.textContent !== message) titleNote.textContent = message;
  if (!studioSave.announced) {
    studioSave.announced = message;
    saveAnnouncements.textContent = message;
  }
}

function announceSaveNotice() {
  const message = notice || studioSave?.announced || "";
  if (saveAnnouncements.textContent !== message)
    saveAnnouncements.textContent = message;
}

function quotaStatus() {
  return `<div class="quota-warning" ${quotaMoves.length ? "" : "hidden"}>
    <p>${quotaMoves.length ? notice : ""}</p>
    <button type="button" class="secondary storage-recovery" data-open-storage>Free up space</button>
  </div>`;
}

function saveStatus(onTable = false) {
  announceSaveNotice();
  return `<p class="save-note" ${quotaMoves.length ? "hidden" : ""} ${notice ? 'data-save-warning tabindex="0"' : "data-save-idle"}>${saveMessage()}</p>
    ${onTable ? "" : quotaStatus()}`;
}

function syncSaveStatus() {
  const note = app.querySelector(".save-note");
  if (note) {
    note.textContent = saveMessage();
    note.toggleAttribute("hidden", quotaMoves.length > 0);
    note.toggleAttribute("data-save-idle", !notice);
    note.toggleAttribute("data-save-warning", !!notice);
    if (notice) note.setAttribute("tabindex", "0");
    else note.removeAttribute("tabindex");
  }
  const quota = app.querySelector<HTMLElement>(".quota-warning");
  if (quota) {
    quota.hidden = !quotaMoves.length;
    quota.querySelector("p")!.textContent = quotaMoves.length ? notice : "";
  }
  announceSaveNotice();
  syncStudioSave();
}

function savedCopy() {
  return activePlayer || look().appearance !== "playful"
    ? voice().saved
    : "Guest table saved.";
}

function saveMessage() {
  return notice || (currentAttempt && !hasUnsavedChanges ? savedCopy() : "");
}

let tableActivity: ReturnType<typeof bindTableActivity> | undefined;
let activityWrite: Promise<boolean> | undefined;
let savedActivity: PlayActivity | undefined;

async function saveActivity(end = false): Promise<boolean> {
  while (activityWrite) await activityWrite;
  const board = currentAttempt;
  if (!tableActivity || !board || tableActivity.id !== board.id) return true;
  if (revision === undefined || saving) return false;
  if (hasUnsavedChanges) return false;
  const activity = tableActivity.snapshot(end);
  const signature = JSON.stringify(activity);
  if (!activity.highestHelp || signature === JSON.stringify(savedActivity))
    return true;
  const tracker = tableActivity;
  activityWrite = checkpointPlayActivity(
    playerId(),
    revision,
    board.id,
    activity,
    tracker.trackingRevision(),
  )
    .then((saved) => {
      revision = saved.revision;
      tracker.accepted(saved.activity);
      savedActivity = saved.activity;
      if (JSON.stringify(savedActivity) !== signature) syncPlaySettings();
      return true;
    })
    .catch((error) => {
      if (error instanceof TableConflict) {
        revision = undefined;
        notice = `The ${tableLabel()} changed in another tab. Reload to reopen the saved table.`;
      } else {
        notice = "Couldn’t save active play. Try again.";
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
  if (currentAttempt && currentAttempt.id === tableActivity?.id)
    currentAttempt = { ...currentAttempt, activity: savedActivity };
  tableActivity?.dispose();
  tableActivity = undefined;
}

async function leaveTable() {
  if (saving) return;
  tableActivity?.snapshot(true);
  await saveActivity(true);
  if (saving) return;
  if (!quotaMoves.length) stopTableActivity();
  welcome();
}

async function persist(
  next: TableAttempt | null,
  pinRevision?: number,
  resumeId?: string,
  history?: { direction: HistoryDirection; id: string },
  recover = false,
) {
  if (saving || revision === undefined) return false;
  const requested = next;
  const pending = quotaMoves.at(-1);
  if (pending) {
    if (recover || resumeId || history || requested?.id !== pending.id)
      return false;
    if (requested !== pending) {
      queueQuotaMove(requested);
      return false;
    }
  }
  saving = true;
  const tracker =
    tableActivity && tableActivity.id === (history?.id ?? next?.id) && !recover
      ? tableActivity
      : undefined;
  const historyActivity = history && tracker?.snapshot();
  if (next && tracker) {
    const activity = tracker.snapshot(isFinished(next));
    if (activity.highestHelp) next = { ...next, activity };
    if (isFinished(next) && !quotaMoves.length) tracker.dispose();
  }
  const trackingRevision = tracker?.trackingRevision();
  if (activityWrite) await activityWrite;
  if (revision === undefined) {
    saving = false;
    return false;
  }
  app.querySelectorAll("[data-history]").forEach((button) => {
    button.setAttribute("aria-disabled", "true");
  });
  const openDialog = document.querySelector("dialog[open]");
  if (!openDialog) app.setAttribute("aria-busy", "true");
  const controls = app.querySelectorAll<HTMLButtonElement>(
    "button:not(:disabled):not([data-history]):not([data-studio-view])",
  );
  controls.forEach((button) => {
    button.disabled = true;
  });
  const savingFinish = next && !resumeId && isFinished(next);
  const pendingMessage = history
    ? history.direction === "undo"
      ? "Undoing move…"
      : "Redoing move…"
    : savingFinish
      ? "Saving finish…"
      : next || resumeId
        ? `Saving ${tableLabel()}…`
        : `Clearing ${tableLabel()}…`;
  const saveNote =
    openDialog?.querySelector(".dialog-pending") ??
    app.querySelector(".save-note");
  if (saveNote) {
    saveNote.removeAttribute("data-save-idle");
    saveNote.textContent = pendingMessage;
  }
  saveAnnouncements.textContent = pendingMessage;
  try {
    const saved = history
      ? await stepTable(
          playerId(),
          revision,
          history.id,
          history.direction,
          historyActivity || undefined,
          trackingRevision,
        )
      : resumeId
        ? await resumeTable(playerId(), revision, resumeId, recover)
        : await writeTable(
            playerId(),
            revision,
            next,
            pinRevision,
            recover,
            trackingRevision,
            quotaMoves.slice(0, -1),
          );
    revision = saved.revision;
    if (tracker) {
      tracker.accepted(saved.attempt?.activity);
      savedActivity = saved.attempt?.activity;
      if (
        JSON.stringify(savedActivity) !==
        JSON.stringify(historyActivity ?? next?.activity)
      )
        syncPlaySettings();
    }
    historyMoves = { undo: saved.undo, redo: saved.redo };
    if (history && saved.historyApplied && saved.attempt)
      currentAttempt = saved.attempt;
    earlierAttempt = saved.earlier;
    touched = saved.touched;
    created = saved.created;
    if (saved.archived) {
      archived = saved.archived;
      archiveDamaged = false;
    }
    if (saved.completions) {
      const attempts = archived.map(({ attempt }) => attempt);
      if (saved.attempt) attempts.push(saved.attempt);
      if (saved.earlier) attempts.push(saved.earlier);
      rewardHistory = completionHistory(saved.completions, attempts, true);
      completions = rewardHistory.filter((row) => !row.awardOnly);
      achievementEvidence = saved.achievements ?? achievementEvidence;
      sealedAttemptIds = new Set(completions.map((row) => row.attemptId));
      completionDamaged = false;
    }
    notice =
      history && !saved.historyApplied
        ? "This move is no longer available."
        : "";
    hasUnsavedChanges = false;
    resetQuotaRetry();
    needsClear = false;
    if (
      !resumeId &&
      !notice &&
      saved.attempt &&
      boardMode(saved.attempt) === "Studio" &&
      !isFinished(saved.attempt)
    ) {
      clearStudioSave();
      studioSave = {
        attemptId: saved.attempt.id,
        timeout: window.setTimeout(clearStudioSave, 3000),
      };
    } else if (notice) clearStudioSave();
    return history && !saved.historyApplied ? false : saved;
  } catch (error) {
    clearStudioSave();
    if (
      error instanceof DOMException &&
      error.name === "QuotaExceededError" &&
      requested &&
      requested.id === currentAttempt?.id &&
      !recover &&
      !resumeId
    ) {
      queueQuotaMove(requested);
    } else if (error instanceof TableConflict) {
      resetQuotaRetry();
      revision = undefined;
      notice = `The ${tableLabel()} changed in another tab. Reload to reopen the saved table.`;
    } else if (error instanceof ArchiveError) {
      resetQuotaRetry();
      archiveDamaged = true;
      notice = error.message;
    } else if (error instanceof CompletionError) {
      completionDamaged = true;
      notice = error.message;
    } else if (
      error instanceof PinChanged ||
      error instanceof PlayRuleError ||
      error instanceof ProfileError
    ) {
      notice = error.message;
    } else {
      notice = history
        ? "Couldn’t save the history change. Your saved table is still available."
        : savingFinish
          ? "Pieceglade couldn’t save the finish. Your previous saved progress is still available."
          : next
            ? `The latest ${tableLabel()} changes are only in this tab. Keep it open to continue.`
            : `The ${tableLabel()} could not be cleared. Your saved progress is still available.`;
    }
    if (quotaMoves.length && quotaRetry === undefined) scheduleQuotaRetry();
    return false;
  } finally {
    saving = false;
    app.removeAttribute("aria-busy");
    app
      .querySelector(".save-note")
      ?.toggleAttribute("data-save-warning", !!notice);
    controls.forEach((button) => {
      button.disabled = false;
    });
    window.setTimeout(reconcileLibraryAvailability, 0);
  }
}

function openDestination(next: Destination, resetLibrary = false) {
  if (saving) return;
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
    const tableRemoved = currentAttempt && removed.has(currentAttempt.artwork);
    if (tableRemoved) {
      applyTable(loaded.state);
      void releasePlayLock();
    } else {
      archived = archived.filter(
        ({ attempt }) => !removed.has(attempt.artwork),
      );
      if (earlierAttempt && removed.has(earlierAttempt.artwork)) {
        earlierAttempt = loaded.state.earlier;
      }
      completions = loaded.state.completions;
      rewardHistory = loaded.state.rewardHistory;
      achievementEvidence = loaded.state.achievements;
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

let closeStickerAlbum: (() => void) | undefined;

function shell(content: string, active: Destination | null) {
  closeStickerAlbum?.();
  closeStickerAlbum = undefined;
  clearStudioSave();
  if (active !== null && !hasUnsavedChanges) releasePlayLock();
  closePhotoImport?.();
  closePhotoImport = undefined;
  app.classList.add("appearance-shell");
  if (app.querySelector(".library") && active !== 1)
    libraryPosition = currentLibraryPosition();
  app.innerHTML = `${navigation(look(), active)}<div class="appearance-page">${content}</div>`;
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

function bindPreferencesButton(onSaved = () => openDestination(destination)) {
  const button = app.querySelector<HTMLButtonElement>(".preferences-button");
  button?.addEventListener("click", () => {
    if (saving || document.querySelector("dialog[open]")) return;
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
        if (tableActivity) await saveActivity();
        const result = await changePlayer(() =>
          savePlayerPreferences(activePlayer?.id ?? null, initial, preferences),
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
  app.querySelector(".permissions-button")?.addEventListener(
    "click",
    () =>
      void openPlayPermissions(() => {
        if (app.querySelector(".welcome")) welcome();
        app.querySelector<HTMLButtonElement>(".permissions-button")?.focus();
      }),
  );
}

async function openPlayPermissions(onSaved: () => void) {
  if (!activePlayer || saving || document.querySelector("dialog[open]")) return;
  const id = activePlayer.id;
  const pinRevision = await grownUpGate("permissions");
  if (pinRevision === undefined || id !== playerId() || saving) return;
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
  applyMotionPreference();
}

let lastRewardPage = 0;
let rewardEntry: { artwork: string; earned: string } | undefined;

function deletedPhotoFinishes() {
  const rows = completions.filter(({ photoDeleted }) => photoDeleted);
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
  const style = voice();
  const art = artOf(currentAttempt);
  const finished =
    currentAttempt &&
    currentAttempt.placed.length === pieceCount(currentAttempt);
  const profile = destination === 3;
  const make = destination === 2;
  const appearance = look().appearance;
  const showBook = profile && style.rewards && !completionDamaged;
  const illustratedBook = showBook && appearance !== "classic";
  const profileControls = profile
    ? `<button type="button" class="secondary open-journal">Puzzle Journal</button>${preferencesButton()}${permissionsButton()}`
    : "";
  const browse = finished
    ? '<button type="button" class="secondary catalog-play">See finished puzzle</button>'
    : '<button type="button" class="secondary browse-puzzles">Browse puzzles</button>';
  const content =
    destination === 1
      ? library(style.destinations[destination], playerButton(), filtersOpen)
      : destination === 2
        ? '<section class="destination-panel photo-import" aria-label="Photo puzzles"><p class="photo-status" role="status"></p><div class="photo-body"></div></section>'
        : `<section class="destination-panel">
          ${look().appearance === "classic" ? `<h2>Current table</h2><p>${currentAttempt ? progressText(currentAttempt) : "No puzzle started."}</p>` : ""}
          ${
            style.rewards
              ? completionDamaged
                ? '<p role="status">Saved rewards could not be read. Their data is still on this device.</p>'
                : '<section class="reward-book" aria-label="Picture rewards"></section>'
              : look().appearance === "classic"
                ? ""
                : "<h2>Rewards are off</h2><p>You can turn rewards on in Player preferences.</p>"
          }
          ${
            illustratedBook
              ? `<section class="album-profile" aria-label="Album and player actions">
              <div class="reward-profile-actions">${browse}${profileControls}</div>
              ${deletedPhotoFinishes()}
              <p class="picture-feedback" role="status"></p>
            </section>`
              : `${deletedPhotoFinishes()}${browse}<p class="picture-feedback" role="status"></p>`
          }
        </section>`;
  shell(
    `<section class="destination${make ? " make-page" : ""}${illustratedBook ? " sticker-album" : ""}">
    ${destination === 1 ? "" : `<header class="destination-header"><h1 tabindex="-1">${make ? (appearance === "classic" ? "Create a puzzle" : "Make a puzzle") : style.destinations[destination]}</h1>${make ? makeSteps() : ""}${illustratedBook ? '<span class="album-count" data-tint="butter"></span>' : ""}${playerButton()}</header>`}
    ${profile && !illustratedBook ? `<p class="profile-name"></p><div class="reward-profile-actions">${profileControls}</div>` : ""}
    ${content}
    ${make ? quotaStatus() : saveStatus()}
  </section>`,
    destination,
  );
  const photoPanel = app.querySelector<HTMLElement>(".photo-import");
  if (photoPanel) {
    app
      .querySelector(".appearance-nav")!
      .insertAdjacentHTML("afterbegin", makeMark);
    closePhotoImport = mountPhotoImport(
      photoPanel,
      playerId(),
      activePlayer?.name ?? "Guest",
      appearance === "classic",
      playChannel,
      owner,
      (id, fromKeyboard, grid, output) => {
        const entry = photoPuzzle(id);
        if (!entry) return;
        if (grid) {
          void start(
            entry.artwork,
            fromKeyboard,
            {
              engineVersion: seededEngineVersion,
              artworkVersion: id,
              grid: grid.id,
              seed: crypto.getRandomValues(new Uint32Array(1))[0],
            },
            openingOrder(grid.count),
            output,
          );
        } else void openPicture(entry.artwork, fromKeyboard, "library");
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
  bindPlayerButton();
  if (make)
    app
      .querySelector(".current-player")
      ?.insertAdjacentHTML(
        "afterbegin",
        activePlayer
          ? avatar(activePlayer.avatar)
          : '<span class="player-avatar" aria-hidden="true">👤</span>',
      );
  if (showBook) {
    const book = app.querySelector<HTMLElement>(".reward-book")!;
    const progress = achievementProgress(
      completions,
      photoPuzzles()
        .map(({ photo }) => photo)
        .filter(({ owner }) => owner === playerId())
        .reverse(),
      achievementEvidence,
      achievementCatalogue,
      owner().preferences?.performanceAnalytics !== false,
    );
    if (illustratedBook) {
      closeStickerAlbum = mountStickerAlbum(
        book,
        app.querySelector(".album-count")!,
        style.reward,
        rewardHistory,
        completions,
        progress,
        {
          browse: (id) => {
            if (saving) return;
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
      const families = book.querySelector<HTMLElement>(
        "#album-achievement-families",
      )!;
      const toggle = book.querySelector<HTMLButtonElement>(
        "[aria-controls=album-achievement-families]",
      )!;
      mountAchievements(families, progress, completions, false);
      toggle.addEventListener("click", () => {
        families.hidden = !families.hidden;
        toggle.setAttribute("aria-expanded", String(!families.hidden));
        toggle.textContent = families.hidden
          ? `See all ${progress.families.length} ›`
          : "Hide achievement families";
      });
    } else {
      mountRewardBook(
        book,
        rewardHistory,
        style.reward,
        lastRewardPage,
        (page) => {
          lastRewardPage = page;
        },
        rewardEntry,
      );
      const section = document.createElement("section");
      section.className = "achievement-section";
      book.after(section);
      mountAchievements(section, progress, completions);
    }
    rewardEntry = undefined;
  }
  if (profile) {
    app.querySelector(".open-journal")!.addEventListener("click", () => {
      if (saving) return;
      renderJournal();
      app.querySelector("h1")?.focus();
      window.scrollTo(0, 0);
    });
    const name = app.querySelector(".profile-name");
    if (name) name.textContent = activePlayer?.name ?? "Guest";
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
  if (destination === 1) bindLibrary();
}

function renderJournal() {
  shell(
    `<section class="destination journal">
      <header class="destination-header"><h1 tabindex="-1">Puzzle Journal</h1>${playerButton()}</header>
      ${completionDamaged || archiveDamaged ? '<p role="status">Some saved puzzle history could not be read. The Journal shows the history available on this device.</p>' : ""}
      <div class="journal-body"></div>
      <p class="picture-feedback" role="status"></p>
      ${saveStatus()}
    </section>`,
    3,
  );
  bindPlayerButton();
  mountJournal(
    app.querySelector<HTMLElement>(".journal-body")!,
    completions,
    savedBoards().map(({ attempt }) => attempt),
    playerId(),
    owner(),
    voice().rewards && !completionDamaged ? rewardHistory : undefined,
    achievementEvidence,
    (finish, grid, fromKeyboard) =>
      void replayJournalFinish(finish, grid, fromKeyboard),
  );
}

async function replayJournalFinish(
  finish: Completion,
  grid: GridPreset,
  fromKeyboard: boolean,
) {
  if (saving || needsClear) return;
  const page = app.firstElementChild;
  const request = ++pictureRequest;
  const isCurrent = () =>
    request === pictureRequest && page === app.firstElementChild && !saving;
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
  const { turning, choices } = newPlayDefaults(playOwner, grid);
  await start(
    art,
    fromKeyboard,
    {
      engineVersion: seededEngineVersion,
      artworkVersion: art.id,
      grid: grid.id,
      seed: crypto.getRandomValues(new Uint32Array(1))[0],
      layout: emptyLayout(turning, choices.snap),
    },
    openingOrder(grid.count),
  );
}

async function showOfflineCollections(opener: HTMLButtonElement) {
  if (saving || document.querySelector("dialog[open]")) return;
  opener.focus({ preventScroll: true });
  const scroll = window.scrollY;
  if (
    (await grownUpGate("offline")) === undefined ||
    !opener.isConnected ||
    saving
  )
    return;

  shell(offlineCollections(), 0);
  const panel = app.querySelector<HTMLElement>(".offline-collections")!;
  const title = panel.querySelector<HTMLElement>("h1")!;
  function view(id?: string) {
    panel.dataset.selected = id ?? "";
    renderDownloads(panel);
    (panel.querySelector<HTMLElement>("#offline-pack-title") ?? title).focus({
      preventScroll: true,
    });
    window.scrollTo(0, 0);
  }
  panel.addEventListener("click", (event) => {
    if (!(event.target instanceof Element)) return;
    const button = event.target.closest<HTMLButtonElement>("button");
    if (!button || button.disabled) return;
    const { pack, downloadAction, picture } = button.dataset;
    if (pack) view(pack);
    else if (downloadAction && panel.dataset.selected) {
      if (
        button.hasAttribute("data-remove-all") &&
        !confirmCollectionRemoval(panel.dataset.selected)
      )
        return;
      void changeDownload(
        panel.dataset.selected,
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
      } else {
        welcome(true);
        app
          .querySelector<HTMLElement>("[data-open-offline]")
          ?.focus({ preventScroll: true });
        window.scrollTo(0, scroll);
      }
    }
  });
  view();
  void refreshCollections();
}

function currentLibraryPosition(): LibraryPosition {
  return { scroll: window.scrollY, focus: libraryFocus };
}

function restoreLibraryPosition({ scroll, focus }: LibraryPosition) {
  const section = app.querySelector(".library")!;
  const target = focus && section.querySelector<HTMLElement>(focus);
  (
    (target && !target.matches(":disabled") ? target : null) ||
    section.querySelector<HTMLElement>("#collection-title") ||
    section.querySelector<HTMLElement>("#library-title")!
  ).focus({ preventScroll: true });
  window.scrollTo({ top: scroll, behavior: "instant" });
}

function resetLibraryView(view = "") {
  pictureRequest++;
  libraryView = view;
  collectionStatus = "";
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
  if (hasFilters(filters) || libraryView) {
    panel.hidden = true;
    panel.replaceChildren();
    return;
  }
  renderPhotoLists(panel, (id, fromKeyboard) => {
    const entry = photoPuzzle(id);
    if (entry) void openPicture(entry.artwork, fromKeyboard, "library");
  });
}

function renderLibraryResults() {
  const results = app.querySelector<HTMLElement>(".library-results")!;
  const filtering = hasFilters(filters);
  const html = document.createElement("div");
  html.innerHTML = libraryResults(
    libraryView,
    collectionStatus,
    filters,
    savedBoards().map(({ attempt }) => attempt),
    needsClear,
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
  const panel = section.querySelector<HTMLElement>(".library-filters")!;
  const active = section.querySelector<HTMLElement>(".library-active-filters")!;
  const controls = [
    ...section.querySelectorAll<HTMLInputElement | HTMLSelectElement>(
      "[data-library-filter]",
    ),
  ];

  function toggleFilters(open: boolean) {
    filtersOpen = open;
    disclosure.setAttribute("aria-expanded", String(open));
    panel.hidden = !open;
  }

  function syncControls() {
    active.replaceChildren();
    clearQuery.hidden = !filters.query;
    for (const control of controls) {
      const key = control.dataset.libraryFilter as keyof LibraryFilters;
      const value = filters[key];
      if (control instanceof HTMLInputElement && control.type === "checkbox")
        control.checked = Boolean(value);
      else control.value = String(value);
      if (key === "query" || !value) continue;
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
    const hadResults = hasFilters(filters);
    const hasResults = hasFilters(next);
    if (!hadResults && hasResults) {
      beforeResults = {
        scroll: window.scrollY,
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
      "data-collection-status",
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
    if (event.key === "Escape" && (filtersOpen || filters.query)) {
      event.preventDefault();
      if (filtersOpen) {
        toggleFilters(false);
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
    if (!(event.target instanceof Element) || saving) return;
    const button = event.target.closest<HTMLButtonElement>("button");
    if (!button || button.disabled) return;
    if (button === clearQuery) {
      search.focus({ preventScroll: true });
      applyFilters({ ...filters, query: "" });
    } else if (button === disclosure) {
      toggleFilters(!filtersOpen);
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
      hasFilters(filters)
    ) {
      applyFilters({ ...defaultFilters }, true);
    } else if (
      button.dataset.collection ||
      button.hasAttribute("data-library-back")
    ) {
      pictureRequest++;
      const next = button.dataset.collection ?? "";
      if (!libraryView)
        gridPosition = {
          scroll: window.scrollY,
          focus: `[data-collection="${next}"]`,
        };
      libraryView = next;
      collectionStatus = "";
      renderLibraryResults();
      restoreLibraryPosition(
        next ? { scroll: 0, focus: "#collection-title" } : gridPosition,
      );
    } else if (button.dataset.collectionStatus !== undefined) {
      pictureRequest++;
      collectionStatus = button.dataset.collectionStatus;
      const position = {
        scroll: window.scrollY,
        focus: `[data-collection-status="${collectionStatus}"]`,
      };
      renderLibraryResults();
      restoreLibraryPosition(position);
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

function bindCollectionButtons() {
  app
    .querySelectorAll<HTMLButtonElement>("[data-collection]")
    .forEach((button) => {
      button.addEventListener("click", () => {
        if (saving) return;
        resetLibraryView(button.dataset.collection);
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
      (filters.favourites ||
        libraryView === "favourites" ||
        !libraryView ||
        collectionStatus === "favourites") &&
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
  if (!(event.target instanceof Element) || saving) return;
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
      feedback.textContent = `Couldn’t open ${art.title}. Reconnect and try again.${currentAttempt ? " Your saved table is still here." : ""}`;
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
    rows.find(({ attempt }) => attempt.id === currentAttempt?.id)?.attempt ??
    rows.at(-1)?.attempt;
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
}

async function openSavedBoard(entry: SavedAttempt, fromKeyboard: boolean) {
  if (saving || needsClear || document.querySelector("dialog[open]")) return;
  const { attempt } = entry;
  if (sealedAttemptIds.has(attempt.id) && !isFinished(attempt)) {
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
    saving ||
    document.querySelector("dialog[open]")
  )
    return;

  if (attempt.id !== currentAttempt?.id || isOnHold(entry)) {
    if (
      !(await saveCurrentBoard()) ||
      !(await persist(attempt, undefined, attempt.id))
    ) {
      showPictureError(notice || "Reload to open the saved attempt.");
      return;
    }
  } else if (
    !hasUnsavedChanges &&
    revision !== undefined &&
    !isFinished(attempt)
  ) {
    // A visit counts as activity without changing either recovery snapshot.
    await persist(attempt, undefined, attempt.id);
  }
  currentAttempt = attempt;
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
    feedback.textContent = message;
  }
  const saveNote = app.querySelector(".save-note");
  if (saveNote && saveNote !== feedback) saveNote.textContent = saveMessage();
  saveAnnouncements.textContent = message;
}

async function saveCurrentBoard() {
  return (
    !hasUnsavedChanges || (await persist(quotaMoves.at(-1) ?? currentAttempt))
  );
}

async function saveBeforeNextMove() {
  if (quotaMoves.length || (await saveCurrentBoard())) return true;
  showPictureError(
    notice || "Save the previous move before making another move.",
  );
  return false;
}

async function openPicture(
  art: Artwork,
  fromKeyboard: boolean,
  entry: "continue" | "library" | "change-size" | "shuffle" = "continue",
  source?: TableAttempt,
  onCancel?: () => void,
) {
  if (saving || needsClear || document.querySelector("dialog[open]")) return;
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
  if (entry === "continue" && currentAttempt?.artwork === art.id) {
    await openSavedBoard({ attempt: currentAttempt, touched }, fromKeyboard);
    return;
  }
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
    await start(art, fromKeyboard, source, nextOrder(source));
    return;
  }
  let cut: TableCut & { layout?: TableAttempt["layout"] } = fixedCut;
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
      .map(findGrid)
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
    );
    if (!isCurrent()) return;
    if (!choice) {
      onCancel?.();
      return;
    }
    if (!navigator.onLine && !(await loadPicture(art, request))) return;
    if (!isCurrent()) return;
    cut = choice;
  }
  const order =
    cut.engineVersion === seededEngineVersion
      ? openingOrder(findGrid(cut.grid)!.count)
      : starterOrder;
  await start(art, fromKeyboard, cut, order);
}

function welcome(
  settingsOpen = Boolean(app.querySelector(".home-settings[open]")),
) {
  if (saving) return;
  clearGesture();
  status.textContent = "";
  destination = 0;
  applyAppearance();
  const boards = savedBoards();
  const recent = boards.filter((entry) => !isOnHold(entry));
  const paused = boards.filter(isOnHold);
  const hero = viewingPaused ? undefined : recent[0];
  const art = artOf(hero?.attempt ?? null);
  const keepGuest =
    !activePlayer &&
    (boards.length > 0 ||
      archiveDamaged ||
      completions.length > 0 ||
      completionDamaged);
  const settingUp =
    !activePlayer &&
    profiles.length === 0 &&
    !keepGuest &&
    !needsClear &&
    !viewingPaused;
  const canRestore =
    earlierAttempt &&
    currentAttempt &&
    (!sealedAttemptIds.has(earlierAttempt.id) || isFinished(earlierAttempt)) &&
    (!isFinished(currentAttempt) || earlierAttempt.id !== currentAttempt.id);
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
  const worlds = collections.slice(0, 5);
  shell(
    `<section class="welcome ${settingUp ? "first-launch" : hero ? "with-current saved-home" : "empty-home"} ${viewingPaused ? "paused-home" : ""}">
    <header class="home-attempt-header">
      <div>${
        settingUp
          ? brand
          : `${playerButton()}
        <h1 tabindex="-1">${viewingPaused ? "Paused" : look().appearance === "adventure" ? "Ready to explore?" : look().appearance === "classic" ? "Your puzzles" : "Let’s puzzle!"}</h1>`
      }
      </div>
      <div class="home-header-actions">
        ${!viewingPaused && recent.length > 1 ? `<details class="home-disclosure home-more-puzzles" name="home-tools"><summary class="secondary">More puzzles</summary><div class="home-panel">${attemptCards(recent.slice(1), boards, exceptionLabel)}</div></details>` : ""}
        ${settingUp ? "" : `<button class="secondary paused-toggle" type="button">${viewingPaused ? "Back to Home" : `Paused${paused.length ? ` (${paused.length})` : ""}`}</button>`}
        <details class="home-disclosure home-settings" name="home-tools" ${settingsOpen ? "open" : ""}>
          <summary class="secondary" aria-label="Settings &amp; recovery"><svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linejoin="round" aria-hidden="true"><path d="M10 2h4l1 3 2 1 3-.5 2 3.5-2 2v2l2 2-2 3.5-3-.5-2 1-1 3h-4l-1-3-2-1-3 .5L2 15l2-2v-2L2 9l2-3.5 3 .5 2-1z"/><circle cx="12" cy="12" r="3"/></svg></summary>
          <div class="home-panel">
            <div class="welcome-actions">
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
            ${revision !== undefined && (needsClear || (currentAttempt && (!activePlayer || isFinished(currentAttempt)))) ? `<button class="clear-table" type="button">Clear ${tableLabel()}<span class="settings-pin-lock" hidden>${settingsLock}</span></button>` : ""}
            </div>
            ${hero ? "<p>A piece you were moving when you left returns to the shelf.</p>" : ""}
          </div>
        </details>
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
        <button class="${viewingPaused && paused.length ? "secondary" : "primary"} welcome-play" type="button" ${needsClear ? "disabled" : ""}>${viewingPaused ? "Pick a picture" : hero ? (youngPlayer ? (isFinished(hero.attempt) ? "View finished puzzle" : "Keep going") : hero.attempt.id === currentAttempt?.id ? `Continue ${tableLabel()}` : isFinished(hero.attempt) ? "View finished puzzle" : "Resume puzzle") : settingUp ? "Just play" : "Pick a picture"}</button>
        ${hero ? puzzleActions : !settingUp && !viewingPaused && !boards.length ? `<button class="secondary starter-play" type="button" ${needsClear ? "disabled" : ""}>${activePlayer ? "Play Dino Valley" : "Just play"}</button>` : ""}
        ${settingUp ? playerButton(true) : ""}
      </div>
      <p class="picture-feedback" role="status"></p>
      ${viewingPaused ? "" : saveStatus()}
    ${
      !settingUp && !viewingPaused
        ? `<div class="home-save-controls">
      ${canRestore && revision !== undefined ? `<button class="earlier-table" type="button">Use earlier ${activePlayer ? "puzzle" : "Guest"} save</button>` : ""}
      ${archiveDamaged ? '<p role="status">Saved attempts could not be opened. Their data is still on this device.</p>' : ""}
      ${completionDamaged ? '<p role="status">Saved finishes could not be opened. Their data is still on this device.</p>' : ""}
    </div>`
        : ""
    }
    </div>
    ${hero && youngPlayer ? `<button type="button" class="preview home-history" aria-label="Puzzle details">${boardPreview(hero.attempt, boards.indexOf(hero))}</button>` : hero || settingUp ? `<div class="preview">${hero ? boardPreview(hero.attempt, boards.indexOf(hero)) : pictureImage(art, "picture")}</div>` : ""}
    <section class="home-collections" ${viewingPaused ? "hidden" : ""} aria-label="Picture collections">
      <div class="home-collections-header"><h2>${look().appearance === "playful" ? "Pick a picture world" : "Picture collections"}</h2>
        <button type="button" class="home-browse">See all 12<span class="visually-hidden"> collections</span><span aria-hidden="true"> ›</span></button></div>
      ${
        navigator.onLine
          ? `<div class="home-collection-grid">${worlds
              .map((world) => collectionButton(world))
              .join("")}</div>`
          : ""
      }
    </section>
    ${
      viewingPaused && paused.length
        ? `<section class="home-attempt-list" aria-label="Paused puzzles">${attemptCards(paused, boards, exceptionLabel)}</section>`
        : ""
    }
    <dialog class="clear-dialog" aria-labelledby="clear-title">
      <form method="dialog">
        <h2 id="clear-title">Clear ${tableLabel()}?</h2>
        <p>This removes the saved ${tableLabel()} and its earlier recovery copy.${currentAttempt && isFinished(currentAttempt) ? " Your finish will be kept." : ""}</p>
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
        <p>${artOf(earlierAttempt).title} · ${progressText(earlierAttempt)}. Your current saved board stays available as the earlier copy. The earlier copy has no undo history.</p>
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
  if (youngPlayer && !viewingPaused)
    app.querySelector(".home-attempt-header h1")!.textContent =
      `Hi, ${activePlayer!.name}!`;
  app
    .querySelectorAll<HTMLDetailsElement>(".home-disclosure")
    .forEach((disclosure) => {
      disclosure.addEventListener("keydown", (event) => {
        if (
          event.key !== "Escape" ||
          !disclosure.open ||
          document.querySelector("dialog[open]")
        )
          return;
        event.preventDefault();
        disclosure.open = false;
        disclosure.querySelector("summary")!.focus();
      });
    });
  bindPreferencesButton();
  const restore = app.querySelector<HTMLButtonElement>(".launch-restore");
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
  bindCollectionButtons();
  app
    .querySelector(".home-browse")!
    .addEventListener("click", () => openDestination(1, true));
  addOfflineHelp(
    settings.querySelector<HTMLElement>(".home-panel")!,
    revision !== undefined && !activePlayer && !boards.length && !needsClear,
  );
  bindPlayerButton();
  app
    .querySelector(".keep-guest")
    ?.addEventListener("click", () => void openPlayers(true));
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
  app
    .querySelector<HTMLButtonElement>(".welcome-play")!
    .addEventListener("click", (event) => {
      if (saving || needsClear) return;
      if (hero) void openSavedBoard(hero, event.detail === 0);
      else if (settingUp) void openPicture(starter, event.detail === 0);
      else openDestination(1);
    });
  app
    .querySelector<HTMLButtonElement>(".starter-play")
    ?.addEventListener("click", (event) => {
      void openPicture(starter, event.detail === 0);
    });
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
      if (
        quotaMoves.length &&
        !(await persist(currentAttempt, clearPinRevision))
      ) {
        dialog.querySelector(".dialog-pending")!.textContent =
          "Your recent moves are still in this tab. Use Free up space before clearing this board.";
        return;
      }
      if (
        currentAttempt &&
        isFinished(currentAttempt) &&
        hasUnsavedChanges &&
        !(await persist(currentAttempt, clearPinRevision))
      ) {
        dialog.querySelector(".dialog-pending")!.textContent =
          `Finish still pending. ${notice}`;
        return;
      }
      const id = playerId();
      const pin = clearPinRevision;
      const saved = await persist(null, pin);
      if (saved) {
        currentAttempt = null;
        notice = "";
      }
      welcome(false);
      app.querySelector<HTMLButtonElement>(".welcome-play")!.focus();
      if (saved && "clearedBoard" in saved && saved.clearedBoard) {
        const cleared = saved.clearedBoard;
        const expires = Date.now() + storageUndoMs;
        const undo = document.createElement("button");
        undo.className = "secondary";
        undo.textContent = "Undo board clear";
        const message = document.createElement("p");
        message.setAttribute("role", "status");
        message.textContent =
          "Board cleared. Undo is available for 10 seconds.";
        const deadline = window.setTimeout(() => {
          undo.remove();
          message.textContent = "Board cleared.";
        }, storageUndoMs);
        undo.addEventListener("click", async () => {
          if (saving || id !== playerId() || hasUnsavedChanges) return;
          undo.disabled = true;
          try {
            await restoreClearedBoard(id, pin, cleared, expires);
            window.clearTimeout(deadline);
            if (id !== playerId() || !undo.isConnected) return;
            const loaded = await readPhotoLibraryState(id);
            if (id !== playerId() || !undo.isConnected || hasUnsavedChanges)
              return;
            applyTable(loaded.state);
            notice = "Board restored.";
            welcome();
            app.querySelector<HTMLButtonElement>(".welcome-play")?.focus();
          } catch {
            message.textContent =
              "Could not restore this board. Your current saves are still available.";
            undo.disabled = false;
          }
        });
        app.querySelector(".welcome .welcome-copy")?.append(message, undo);
      }
    });
  const olderDialog = app.querySelector<HTMLDialogElement>(".earlier-dialog");
  app
    .querySelector(".earlier-table")
    ?.addEventListener("click", () => olderDialog?.showModal());
  app
    .querySelector<HTMLButtonElement>(".confirm-earlier")
    ?.addEventListener("click", async () => {
      if (!earlierAttempt || saving) return;
      if (quotaMoves.length) {
        olderDialog
          ?.querySelector(".dialog-pending")
          ?.replaceChildren(
            "Save the recent moves in this tab before opening the earlier save.",
          );
        return;
      }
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
      const legacyId = chosen.id !== currentAttempt?.id ? chosen.id : undefined;
      if (await persist(chosen, undefined, legacyId, undefined, true)) {
        currentAttempt = chosen;
        notice = `Earlier ${activePlayer ? "puzzle" : "Guest"} save opened. More recent moves may be missing from this board. The earlier copy has no undo history.`;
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
      !saving && (!hasUnsavedChanges || Boolean(await persist(currentAttempt))),
    () =>
      !saving && !hasUnsavedChanges && !document.querySelector("dialog[open]"),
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
  if (page !== app.firstElementChild || currentAttempt?.id !== attempt.id) {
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
        currentAttempt?.id !== attempt.id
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
    finish(fromKeyboard);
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
    !hasUnsavedChanges
  )
    void releasePlayLock();
}

async function start(
  art: Artwork,
  fromKeyboard: boolean,
  cut: TableCut & { layout?: TableAttempt["layout"]; boardHelp?: BoardHelp },
  order: number[],
  preparedPhoto?: PhotoOutput,
) {
  if (saving || needsClear) return;
  const page = app.firstElementChild;
  if (!(await holdPlayLock())) {
    showPictureError(
      "Pieceglade is preparing an update. Try again in a moment.",
    );
    return;
  }
  if (page !== app.firstElementChild || saving) {
    if (!saving) releaseIdlePlayLock();
    return;
  }
  const grid = findGrid(cut.grid) ?? defaultGrid;
  const photo = photoPuzzle(art.id)?.photo;
  if (isPhotoId(art.id) && !photo) {
    releaseIdlePlayLock();
    return;
  }
  let output = preparedPhoto;
  if (photo && !output) {
    try {
      output = await preparePhotoBoard(photo, grid);
    } catch {
      showPictureError(
        "Couldn’t prepare the photo. Try again or choose a smaller size.",
      );
      releaseIdlePlayLock();
      return;
    }
    if (page !== app.firstElementChild || saving) {
      if (!saving) releaseIdlePlayLock();
      return;
    }
  }
  const savedMode = cut.boardHelp?.mode ?? grid.mode;
  const playOwner = owner();
  const defaults = newPlayDefaults(
    "id" in cut
      ? {
          ...playOwner,
          preferences: { ...playOwner.preferences, pinnedMode: savedMode },
        }
      : playOwner,
    grid,
  );
  const definition: TableCut =
    cut.engineVersion === seededEngineVersion
      ? {
          engineVersion: cut.engineVersion,
          grid: cut.grid,
          artworkVersion: cut.artworkVersion,
          seed: cut.seed,
        }
      : fixedCut;
  const next: TableAttempt = {
    ...definition,
    id: newId(),
    artwork: art.id,
    placed: [],
    order,
    sound: defaultSound(),
  };
  if (cut.engineVersion === seededEngineVersion) {
    const snap = cut.layout?.snap ?? defaults.choices.snap;
    if (cut.layout?.turning || snap !== defaultSnap({ mode: defaults.mode })) {
      next.layout = emptyLayout(cut.layout?.turning ?? false, snap);
    }
  }
  if (output) next.photoColours = output.colours;
  next.boardHelp =
    cut.boardHelp ?? boardHelpSnapshot(next, defaults.choices, defaults.mode);
  const hadSave = Boolean(currentAttempt || archived.length || archiveDamaged);
  const writable = revision !== undefined;
  if (!writable && !hadSave) {
    const rules = checkNewAttempt(playOwner, {
      grid: next.grid,
      turning: next.layout?.turning ?? false,
    });
    if (!rules.ok) {
      showPictureError(new PlayRuleError(rules.reasons).message);
      releaseIdlePlayLock();
      return;
    }
  }
  const saved = (await saveCurrentBoard()) && (await persist(next));
  if (
    !saved &&
    ((activePlayer && writable) ||
      hadSave ||
      archiveDamaged ||
      (writable && revision === undefined))
  ) {
    showPictureError(
      `Couldn’t start the new attempt. ${notice || "Reload to reopen your saved puzzles."}`,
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
  const unavailable = currentAttempt.layout
    ? new Set([
        ...placed,
        ...currentAttempt.layout.groups.flatMap((group) => group.members),
      ])
    : placed;
  const order = mixLooseOrder(currentAttempt.order, unavailable);
  if (!order) return;
  let workshopTrayPage = 0;
  if (boardMode(currentAttempt) === "Workshop") {
    const pinned =
      currentAttempt.layout?.groups.filter((group) => group.status === "tray")
        .length ?? 0;
    const before = currentAttempt.order.filter(
      (piece) => !unavailable.has(piece),
    );
    const firstChanged = order
      .filter((piece) => !unavailable.has(piece))
      .findIndex((piece, index) => piece !== before[index]);
    if (firstChanged >= 0)
      workshopTrayPage = Math.floor((pinned + firstChanged) / shelfCapacity);
  }
  // Save the permutation with the same attempt and placement snapshot.
  const next = { ...currentAttempt, order, sound: attemptSound() };
  hasUnsavedChanges = !(await persist(next));
  currentAttempt = next;
  selected = undefined;
  renderTable(workshopTrayPage);
  if (event.detail === 0)
    app.querySelector<HTMLButtonElement>(".mix-up")!.focus();
}

function bindTableAccessibility(mode: GridPreset["mode"]) {
  const table = app.querySelector<HTMLElement>(".table")!;
  const settings = tableAccessibility();
  applyTableAccessibility(table, mode, settings);
  const tools = document.createElement("div");
  tools.className = "table-feedback";
  const cue = document.createElement("p");
  cue.className = "placement-cue";
  cue.setAttribute("role", "status");
  // Fitted tables keep the cue in reserved space so a placement never scrolls the table.
  const bar = table.querySelector(".playroom-bar");
  const status = table.querySelector(".table-status");
  if (bar) bar.after(cue);
  else if (status) status.prepend(cue);
  else table.querySelector(".seeded-play-area, .play-area")!.after(cue);
  tools.innerHTML = `<div class="table-tools">
      ${preferencesButton()}
      <button type="button" class="secondary table-control table-sound" aria-pressed="${attemptSound()}">Table sound</button>
    </div>
    ${mode === "Playroom" ? playroomListenControls() : ""}`;
  const more = table.querySelector("#table-more");
  if (more && mode === "Studio")
    tools.insertAdjacentHTML(
      "afterbegin",
      '<h3 class="studio-more-label">Player</h3>',
    );
  (more ?? table).append(tools);

  bindPreferencesButton(() => {
    selected = undefined;
    renderTable();
  });
  bindPlayroomListen(table, settings.spokenLabels);
  const sound = tools.querySelector<HTMLButtonElement>(".table-sound")!;
  sound.addEventListener("click", async () => {
    if (saving || !currentAttempt) return;
    const focused = document.activeElement === sound;
    const next = { ...currentAttempt, sound: !attemptSound() };
    currentAttempt = next;
    sound.setAttribute("aria-pressed", String(next.sound));
    unlockTableSound();
    hasUnsavedChanges = !(await persist(next));
    syncSaveStatus();
    refreshTableHistory?.();
    if (focused && document.activeElement === document.body)
      sound.focus({ preventScroll: true });
  });
  for (const type of ["pointerdown", "pointerup", "keydown"] as const)
    table.addEventListener(type, unlockTableSound);
}

function reportPlacement(saved: boolean, cell?: string) {
  const cue = app.querySelector<HTMLElement>(
    cell ? ".cell-outcome" : ".placement-cue",
  );
  if (!cue || !currentAttempt) return;
  const progress = `${placed.size} of ${pieceCount(currentAttempt)} pieces placed`;
  const result = cell ? `Placed at ${cell}. ` : "";
  const remaining = cell
    ? ` ${pieceCount(currentAttempt) - placed.size} remaining.`
    : "";
  const message = saved
    ? `${result || voice().placed + " "}${progress}.${remaining}`
    : `${result}${progress} in this tab.${remaining} Changes are unsaved.`;
  showPlacementCue(cue, message, saved && attemptSound(), soundContext);
  if (cell) status.textContent = message;
}

let refreshTableHistory: (() => void) | undefined;

function canStepHistory(direction: HistoryDirection) {
  return (
    !saving &&
    !hasUnsavedChanges &&
    !completionDamaged &&
    revision !== undefined &&
    historyMoves[direction]
  );
}

async function playHistory(direction: HistoryDirection, id: string) {
  if (!canStepHistory(direction) || currentAttempt?.id !== id) return;
  historyAnnouncements.textContent = "";
  const applied = await persist(null, undefined, undefined, { id, direction });
  syncSaveStatus();
  if (!applied || !currentAttempt) return;
  placed = new Set(currentAttempt.placed);
  selected = undefined;
  const progress = `${placed.size} of ${pieceCount(currentAttempt)} pieces placed`;
  historyAnnouncements.textContent =
    direction === "undo" ? "Move undone." : "Move redone.";
  status.textContent = progress;
  const count = app.querySelector(".table-progress");
  if (count) count.textContent = progress;
  return currentAttempt;
}

function renderTable(workshopTrayPage = 0) {
  app.classList.remove("appearance-shell");
  clearGesture();
  refreshOpenHelp = undefined;
  refreshTableHistory = undefined;
  const current = currentAttempt!;
  if (studioSave && studioSave.attemptId !== current.id) clearStudioSave();
  if (tableActivity?.id !== current.id) {
    stopTableActivity();
    savedActivity = current.activity;
    tableActivity = bindTableActivity(
      app,
      current,
      () => currentAttempt,
      owner,
      saveActivity,
      async () => {
        if (!hasUnsavedChanges) return saveActivity();
        if (quotaMoves.length) return false;
        const saved = await saveCurrentBoard();
        syncSaveStatus();
        refreshTableHistory?.();
        return Boolean(saved);
      },
      () => !saving && revision !== undefined,
    );
  }
  const activity = tableActivity!;
  const grid = findGrid(current.grid)!;
  const total = grid.count;
  status.textContent = `${placed.size} of ${total} pieces placed`;
  if (current.engineVersion === seededEngineVersion) {
    const mode = boardMode(current);
    const title = `<h1 id="table-title" tabindex="-1">${artOf(current).title}</h1>`;
    const header = `<header class="table-header" role="region" aria-label="Toolbar"><button type="button" class="secondary home">Home</button>
      ${mode === "Studio" ? `<div class="studio-title">${title}<p class="studio-save-confirmation" aria-hidden="true"></p></div>` : title}
      <div class="table-player">${playerButton()}<p class="table-progress">${status.textContent}</p></div>
      ${quotaStatus()}
    </header>`;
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
      workshopTrayPage,
      activity,
    );
    app.innerHTML = table.markup;
    bindPlayerButton();
    app.querySelector(".home")!.addEventListener("click", leaveTable);
    activity.mount();
    bindTableAccessibility(mode);
    syncStudioSave();
    const { refreshHelp, refreshHistory } = table.bind(
      app,
      async (change, fromKeyboard, cell) => {
        if (saving || currentAttempt?.id !== current.id) return false;
        if (
          hasUnsavedChanges &&
          revision !== undefined &&
          !(await saveBeforeNextMove())
        )
          return false;
        const next = { ...change, sound: attemptSound() };
        const placedMore = next.placed.length > placed.size;
        const saved = await persist(next);
        hasUnsavedChanges = !saved;
        currentAttempt = next;
        placed = new Set(change.placed);
        const progress = `${placed.size} of ${total} pieces placed`;
        if (!cell) status.textContent = progress;
        app.querySelector(".table-progress")!.textContent = progress;
        syncSaveStatus();
        if (placedMore) reportPlacement(!hasUnsavedChanges, cell);
        if (placed.size === total) {
          finish(
            fromKeyboard,
            saved ? saved.newFinish : undefined,
            saved ? saved.newAchievementIds : undefined,
          );
          if (cell)
            status.textContent = `Placed at ${cell}. All ${total} pieces placed.${saved ? "" : " The finish is unsaved."}`;
        }
        return true;
      },
      mixUp,
      {
        available: canStepHistory,
        step: async (direction) => {
          const next = await playHistory(direction, current.id);
          if (next?.engineVersion === seededEngineVersion) return next;
        },
      },
    );
    refreshOpenHelp = refreshHelp;
    refreshTableHistory = refreshHistory;
    if (mode === "Playroom") bindCompactPlayroom(app.querySelector(".table")!);
    return;
  }
  app.innerHTML = `<section class="table">
    <header class="table-header"><button type="button" class="secondary home">Home</button>
      <h1 id="table-title" tabindex="-1">${artOf(currentAttempt).title}</h1>
      <div class="table-player">${playerButton()}<div class="progress">${progressDots()}</div></div>
      ${quotaStatus()}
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
    <div class="starter-table-tools">${historyControls}${mixUpButton(total - placed.size)}<p class="instruction">${voice().nubbin ? nubbin : ""} <span>Drag a piece, or tap it and then tap its space.</span></p>
      ${liveHelpMarkup(artOf(currentAttempt), current)}
      ${saveStatus(true)}
      ${pictureCredit(artOf(currentAttempt))}
    </div>
  </section>`;
  bindPlayerButton();
  app.querySelector(".home")!.addEventListener("click", leaveTable);
  activity.mount();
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
  const image = app.querySelector<SVGSVGElement>(".board-image")!;
  let hintTarget: SVGPathElement | null = null;
  refreshOpenHelp = bindLiveHelp(
    app,
    () => currentAttempt!,
    owner,
    async (choices) => {
      if (saving || currentAttempt?.id !== current.id)
        throw new Error("Wait for the current move to save, then try again.");
      const next = {
        ...currentAttempt,
        boardHelp: boardHelpSnapshot(currentAttempt, choices),
      };
      hasUnsavedChanges = !(await persist(next));
      currentAttempt = next;
      refreshTableHistory?.();
      syncSaveStatus();
    },
    saveTimer,
    () => {
      const piece =
        selected ?? currentAttempt!.order.find((piece) => !placed.has(piece));
      hintTarget?.classList.remove("hint-target");
      if (piece === undefined) return;
      hintTarget = image.querySelector(`[data-shape="${piece}"]`);
      hintTarget?.classList.add("hint-target");
      return `Try the ${pieces[piece].toLowerCase()} space.`;
    },
    (help) => {
      image.dataset.ghost = help.ghost;
      image.dataset.outlines = String(help.outlines);
      if (!help.hints) hintTarget?.classList.remove("hint-target");
    },
    activity,
  );
  bindTableAccessibility(boardMode(current));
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
        for (const name of ["home", "mix-up", "player-switch"])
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
  if (saving || !currentAttempt) return;
  if (
    hasUnsavedChanges &&
    revision !== undefined &&
    !(await saveBeforeNextMove())
  ) {
    refreshTableHistory?.();
    return;
  }
  const next = place(placed, piece, slot);
  if (next === placed) return;
  if (snapped) tableActivity?.snap();
  const attempt = {
    ...currentAttempt,
    placed: [...next],
    sound: attemptSound(),
  };
  const saved = await persist(attempt);
  hasUnsavedChanges = !saved;
  currentAttempt = attempt;
  placed = next;
  selected = undefined;
  if (placed.size === pieceCount(attempt)) {
    reportPlacement(!hasUnsavedChanges);
    finish(
      fromKeyboard,
      saved ? saved.newFinish : undefined,
      saved ? saved.newAchievementIds : undefined,
    );
  } else {
    renderTable();
    reportPlacement(!hasUnsavedChanges);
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
      applyTableAccessibility(proxy, "Playroom", tableAccessibility());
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
    const current = currentAttempt!;
    const snap = effectiveLiveHelp(
      owner(),
      boardMode(current),
      boardChoices(current),
    ).snap;
    if (point && fitsDrop(piece, point.x, point.y, snap)) {
      attempt(piece, piece, false, true);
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

function finish(
  fromKeyboard: boolean,
  newFinish?: Completion,
  newAchievementIds: string[] = [],
) {
  clearStudioSave();
  if (!hasUnsavedChanges) stopTableActivity();
  clearGesture();
  const style = voice();
  const classic = look().appearance === "classic";
  const art = artOf(currentAttempt);
  const current = currentAttempt!;
  const grid = findGrid(current.grid)!;
  const pending = hasUnsavedChanges;
  const exception = exceptionLabel(current);
  const reward =
    !pending && style.rewards && !completionDamaged
      ? pictureRewards(rewardHistory).get(art.id)
      : undefined;
  const pictureAwardCount =
    Number(
      Boolean(reward && reward.sticker.attemptId === newFinish?.attemptId),
    ) +
    Number(
      Boolean(
        reward?.ring && reward.ring.finish.attemptId === newFinish?.attemptId,
      ),
    );
  const newAchievements =
    reward && newAchievementIds.length
      ? finishAchievements(
          achievementProgress([], [], achievementEvidence, achievementCatalogue)
            .families,
          newAchievementIds,
          3 - pictureAwardCount,
        )
      : "";
  const pictureFinishes = classic
    ? completions.filter(({ artwork }) => artwork === art.id)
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
  const browse = classic
    ? "Browse library"
    : look().appearance === "playful"
      ? "Another picture"
      : "Explore pictures";
  status.textContent = `${placed.size} of ${grid.count} pieces placed`;
  shell(
    `<section class="finish ${celebrating ? "just-finished" : ""}">
    <div class="preview">${pictureImage(art, "picture")}${pictureCredit(art)}</div>
    <div class="finish-copy">
      ${style.nubbin ? nubbin : ""}
      ${classic && !pending ? '<p class="finish-kicker">Complete</p>' : ""}
      <h1 tabindex="-1">${pending ? "Finish pending" : classic ? art.title : style.finish}</h1>
      <p>${classic ? `${grid.count} pieces · ${gridLabel(grid)}` : `${art.title} · all ${grid.count} pieces`}</p>
      ${exception ? `<p class="rule-exception">${exception}</p>` : ""}
      ${
        !pending && savedFinish
          ? finishActivity(
              savedFinish,
              completions,
              owner().preferences?.performanceAnalytics !== false &&
                !completionDamaged,
              attemptNumber,
            )
          : ""
      }
      ${classic || current.engineVersion === seededEngineVersion ? "" : `<div class="finish-progress">${progressDots()}</div>`}
      ${reward ? finishReward(art, reward, look().appearance, style.reward, newFinish) : ""}
      ${newAchievements}
      <div class="finish-actions">
        ${
          pending
            ? revision === undefined
              ? ""
              : '<button class="primary retry-finish" type="button">Retry saving finish</button>'
            : `<button class="primary finish-browse" type="button">${browse}</button>
             ${exception ? '<button class="secondary finish-size" type="button">Choose a puzzle size</button>' : `<button class="secondary again" type="button">${style.replay}</button>`}`
        }

        ${favouriteButton(art.title, art.id, favourites.has(art.id), true)}
        <a class="save-picture" href="${art.src}" download="${art.filename}">${classic ? "Save image" : "Save as a picture"}</a>
      </div>
      ${playerButton()}
      ${pending ? `<p>${revision === undefined ? "This tab can’t save the final placement. Reload to open the latest saved board." : "Your final placement is only in this tab. Keep it open until the finish is saved."}</p>` : ""}
      ${saveStatus()}
    </div>
  </section>`,
    null,
  );
  const earned = Array.from(app.querySelectorAll("[data-new-reward]"), (node) =>
    node.textContent?.trim(),
  );
  rewardAnnouncements.textContent = earned.length
    ? `${art.title}. ${earned.join(". ")}.`
    : "";
  app
    .querySelector<HTMLButtonElement>(".again")
    ?.addEventListener("click", (event) => {
      void start(art, event.detail === 0, current, nextOrder(current));
    });
  app
    .querySelector<HTMLButtonElement>(".finish-size")
    ?.addEventListener("click", (event) => {
      if (event.currentTarget instanceof HTMLElement)
        event.currentTarget.focus({ preventScroll: true });
      void openPicture(art, event.detail === 0, "change-size", current);
    });
  app
    .querySelector(".finish-browse")
    ?.addEventListener("click", () => openDestination(1));
  app.querySelector(".view-picture-rewards")?.addEventListener("click", () => {
    if (saving) return;
    const pictureAwards = Array.from(
      app.querySelectorAll(".reward-stamp [data-new-reward]"),
      (node) => node.textContent?.trim(),
    );
    rewardEntry = { artwork: art.id, earned: pictureAwards.join(" · ") };
    openDestination(3);
  });
  app
    .querySelector(".view-achievements")
    ?.addEventListener("click", (event) => {
      event.preventDefault();
      if (saving) return;
      openDestination(3);
      app
        .querySelector<HTMLButtonElement>(
          "[aria-controls=album-achievement-families][aria-expanded=false]",
        )
        ?.click();
      const heading = app.querySelector<HTMLElement>("#achievements");
      heading?.focus();
      (heading?.closest(".album-achievements") ?? heading)?.scrollIntoView({
        block: "start",
      });
    });
  app.querySelector(".retry-finish")?.addEventListener("click", async () => {
    if (saving) return;
    const saved = await persist(current);
    finish(
      true,
      saved ? saved.newFinish : undefined,
      saved ? saved.newAchievementIds : undefined,
    );
    if (!saved) app.querySelector<HTMLButtonElement>(".retry-finish")?.focus();
  });
  bindPlayerButton();
  void refreshFavourites();
  app.querySelector<HTMLElement>("h1")!.focus({ preventScroll: !fromKeyboard });
}

function playerButton(setup = false) {
  return setup
    ? '<button class="secondary player-switch" type="button">Set up players</button>'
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
  clearStudioSave();
  stopTableActivity();
  currentAttempt = loaded.attempt;
  touched = loaded.touched;
  created = loaded.created;
  archived = loaded.archived;
  archiveDamaged = loaded.archiveDamaged;
  completions = loaded.completions;
  rewardHistory = loaded.rewardHistory;
  achievementEvidence = loaded.achievements;
  completionDamaged = loaded.completionDamaged;
  historyMoves = { undo: loaded.undo, redo: loaded.redo };
  sealedAttemptIds = new Set(loaded.completions.map((row) => row.attemptId));
  viewingPaused = false;
  earlierAttempt = loaded.earlier;
  revision = loaded.revision;
  needsClear =
    loaded.revision !== undefined && loaded.damaged && !loaded.attempt;
  hasUnsavedChanges = false;
  resetQuotaRetry();
  saveAnnouncements.setAttribute(
    "aria-label",
    activePlayer ? "Puzzle save status" : "Guest save status",
  );
  notice = loaded.attempt ? "Continue from your last saved move." : "";
  if (loaded.damaged) {
    notice =
      loaded.revision === undefined
        ? `Pieceglade could not open the saved ${tableLabel()}. You can play in this tab, but changes may not be saved.`
        : loaded.attempt
          ? "The latest save could not be read. The earlier copy has no undo history. Your last move may be missing."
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
  let inheritedGuestAccessibility = guestAccessibility;
  try {
    const roster = await loadPlayers();
    profiles = roster.profiles;
    inheritedGuestLook = roster.guestLook ?? defaultLook;
    inheritedGuestAccessibility = roster.guestAccessibility;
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
        guestPlay = result.guestPlay;
        guestRecentGrids = result.guestRecentGrids;
        guestAccessibility = result.guestAccessibility;
        activePlayer = profiles.find((profile) => profile.id === id) ?? null;
        applyTable(result.state);
        returnHomeAfterSwitch();
      },
      async create(details, converting, pinRevision) {
        if (converting && revision === undefined) {
          throw new Error(
            notice || "Reload to open the saved Guest table before keeping it.",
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
    inheritedGuestAccessibility,
  );
}

async function saveBeforeSwitch(keepingGuest = false, pinRevision?: number) {
  if (!hasUnsavedChanges) {
    await saveActivity(true);
    if (keepingGuest && revision === undefined)
      throw new Error(
        "Reload to open the saved Guest table before keeping it.",
      );
    return;
  }
  const saved = await persist(quotaMoves.at(-1) ?? currentAttempt, pinRevision);
  syncSaveStatus();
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
    if (
      error instanceof ProfileError ||
      error instanceof PinChanged ||
      error instanceof ArchiveError ||
      error instanceof CompletionError
    )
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
  photoRender?.controller.abort();
  clearPhotoBoard();
  lastRewardPage = 0;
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
    !saving &&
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
    const position = currentLibraryPosition();
    const inResults = app
      .querySelector(".library-results")
      ?.contains(document.activeElement);
    renderLibraryResults();
    if (inResults) restoreLibraryPosition(position);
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
    notice = `Pieceglade could not open the saved ${tableLabel()}. You can play in this tab, but changes may not be saved.`;
  }
  await refreshFavourites();
  welcome(settingsOpen);
}

function canRestoreBackup() {
  return !saving && !hasUnsavedChanges;
}

function reloadAfterRestore() {
  stopTableActivity();
  void reopen().then(() => app.querySelector<HTMLElement>("h1")?.focus());
}

async function refreshErasedJournal(id: string | null) {
  if (id !== playerId()) return;
  if (activityWrite) await activityWrite;
  const { state } = await readPhotoLibraryState(id);
  if (id !== playerId() || saving || hasUnsavedChanges) return;
  const onJournal = app.querySelector(".journal");
  const onTable = app.querySelector(".table-header, .finish");
  ++pictureRequest;
  applyTable(state);
  if (app.querySelector(".offline-collections")) return;
  if (onTable && currentAttempt) {
    placed = new Set(currentAttempt.placed);
    selected = undefined;
    if (isFinished(currentAttempt)) finish(false);
    else renderTable();
  } else if (onJournal) {
    app.querySelector<HTMLDialogElement>(".journal dialog[open]")?.close();
    renderJournal();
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

void reopen();

app.addEventListener("click", (event) => {
  if (
    !(event.target instanceof Element) ||
    !event.target.closest("[data-open-storage]") ||
    saving
  )
    return;
  void openStoragePanel(
    (owner, board) =>
      owner.id === playerId() &&
      hasUnsavedChanges &&
      (board.onTable || board.id === currentAttempt?.id),
    async (owner, id) => {
      if (owner !== playerId()) return;
      const loaded = await readPhotoLibraryState(owner);
      if (owner !== playerId()) return;
      if (
        !hasUnsavedChanges &&
        (currentAttempt?.id === id ||
          (!currentAttempt && loaded.state.attempt?.id === id) ||
          (app.querySelector(".welcome") && loaded.state.revision !== revision))
      ) {
        applyTable(loaded.state);
        welcome();
        return;
      }
      archived = loaded.state.archived;
      completions = loaded.state.completions;
      rewardHistory = loaded.state.rewardHistory;
      achievementEvidence = loaded.state.achievements;
      sealedAttemptIds = new Set(completions.map((row) => row.attemptId));
      if (app.querySelector(".welcome") && !app.querySelector(".table"))
        welcome();
    },
    retryQuotaSave,
    canRestoreBackup,
    reloadAfterRestore,
    refreshErasedJournal,
    (id) => id !== playerId() || canRestoreBackup(),
  );
});
