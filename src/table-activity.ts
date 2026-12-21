import {
  activeMilliseconds,
  activePlay,
  activeTimeLabel,
  type PlayActivity,
} from "./active-play";
import type { TableAttempt } from "./guest-save";
import { boardChoices, boardMode } from "./play-controls";
import {
  effectiveLiveHelp,
  timerVisible,
  type LiveHelp,
  type PlayOwner,
} from "./play-rules";

const boardInput =
  ".play-area, .seeded-play-area, .group-tools button, .work-details";
const navigationInput =
  "[data-studio-view], .work-toggle, .staged-picker, .seeded-shelf-controls, .workshop-tools, .workshop-selection-tools, [data-history], .playroom-listen";
const referenceInput = ".board-reference, .picture-peek, .table-navigator";
const visibleReference = [
  ".board-reference:not([hidden])",
  '.table-navigator:not([hidden]):not(.navigator-obscured) [data-navigator-mode="Picture"][aria-pressed="true"]',
].join(",");
const now = Date.now;

export function bindTableActivity(
  app: HTMLElement,
  attempt: TableAttempt,
  current: () => TableAttempt | null,
  owner: () => PlayOwner,
  checkpoint: () => Promise<boolean>,
  saveForBreak: () => Promise<boolean>,
  canTakeBreak: () => boolean,
) {
  const tracker = activePlay(
    owner().preferences?.trackTime !== false,
    attempt.activity,
    attempt.placed.length > 0 || attempt.timingErased === true,
  );
  const listeners = new AbortController();
  const options = { signal: listeners.signal, capture: true };
  const timer = document.createElement("p");
  timer.className = "table-timer";
  const timerLabel = document.createElement("span");
  timerLabel.className = "visually-hidden";
  timerLabel.textContent = "Active time: ";
  const timerValue = document.createElement("span");
  timer.append(timerLabel, timerValue);
  const navigatorTimer = timer.cloneNode(true) as HTMLElement;
  navigatorTimer.className = "navigator-timer";
  const navigatorTimerValue = navigatorTimer.lastElementChild!;
  let lastTick = now();
  let timeTrackingRevision = owner().preferences?.timeTrackingRevision ?? 0;
  let savedActivity = attempt.activity;
  let lastCheckpoint = lastTick;
  let background = false;
  let paused = false;
  let moreWasOpen = false;
  let takingBreak = false;
  let retryBreakAt = 0;

  function sync(at: number, hidden = document.hidden) {
    const gap = at - lastTick;
    if (gap < 0) {
      tracker.shiftClock(gap);
      lastCheckpoint += gap;
      retryBreakAt += gap;
    }
    // A sleeping or frozen page may deliver no blur or visibility event.
    if (gap > 5_000) {
      if (!paused) tracker.pause(lastTick);
      if (gap > 15 * 60_000) tracker.end(lastTick);
    }
    lastTick = at;
    const moreOpen = Boolean(
      app.querySelector(
        '.table-more-toggle[aria-expanded="true"]:not([hidden])',
      ),
    );
    const openedMore = moreOpen && !moreWasOpen;
    moreWasOpen = moreOpen;
    const away = hidden || !document.hasFocus() || takingBreak;
    const dialog = Boolean(
      document.querySelector("dialog[open]:not(.scan-dialog)"),
    );
    const unavailable = away || dialog;
    if (unavailable || openedMore) tracker.pause(at, hidden);
    if (!unavailable) tracker.resume(at);
    const leaving = (unavailable && !paused) || (hidden && !background);
    paused = unavailable;
    background = hidden;
    const preferences = owner().preferences;
    const latestRevision = preferences?.timeTrackingRevision ?? 0;
    if (latestRevision !== timeTrackingRevision) {
      tracker.reconcileTiming(
        at,
        savedActivity,
        preferences?.trackTime !== false,
      );
      timeTrackingRevision = latestRevision;
    }
    if ((leaving || openedMore) && !takingBreak)
      queueMicrotask(() => void checkpoint());
  }

  function record(kind: "board" | "reference" | "hint" | "snap") {
    const at = now();
    sync(at);
    const board = current();
    if (!board || board.id !== attempt.id) return;
    const help = effectiveLiveHelp(
      owner(),
      boardMode(board),
      boardChoices(board),
    );
    tracker.input(
      at,
      kind === "board" || kind === "snap"
        ? { ...help, snap: kind === "snap" ? help.snap : "Normal" }
        : undefined,
      {
        hint: kind === "hint",
        studyingReference: Boolean(app.querySelector(visibleReference)),
      },
    );
  }

  function input(event: Event) {
    if (!(event.target instanceof Element)) return;
    const target = event.target;
    if (
      event.type === "pointermove" &&
      event instanceof PointerEvent &&
      !event.buttons
    )
      return;
    if (target.closest("button:disabled, [aria-disabled=true]")) return;
    if (
      event instanceof KeyboardEvent &&
      ![
        "Enter",
        " ",
        "ArrowLeft",
        "ArrowRight",
        "ArrowUp",
        "ArrowDown",
        "Home",
        "End",
        "r",
        "l",
      ].includes(event.key)
    )
      return;
    if (
      target.closest(
        ".picture-peek, .piece-hint, .table-more-toggle, .table-more-close",
      )
    )
      return;
    const reference = target.closest(referenceInput);
    if (
      (!reference &&
        target.closest(".board-help, .studio-felts, .table-sound")) ||
      (event.type === "wheel" && target.closest("#table-more"))
    ) {
      const at = now();
      sync(at);
      tracker.pause(at);
      return;
    }
    if (event.type === "change") return;
    if (reference || target.closest(navigationInput)) record("reference");
    else if (target.closest(boardInput)) {
      const navigation =
        event.type === "wheel" ||
        (!(event instanceof KeyboardEvent) &&
          target.closest(
            ".studio-table .seeded-board, .advanced-table .seeded-board",
          )) ||
        (event instanceof KeyboardEvent &&
          ["Arrow", "Home", "End"].some((key) => event.key.startsWith(key)));
      record(navigation ? "reference" : "board");
    }
  }

  async function takeBreak() {
    takingBreak = true;
    sync(now());
    const focused = document.activeElement;
    app.inert = true;
    const saved = await saveForBreak();
    app.inert = false;
    if (listeners.signal.aborted) return;
    if (!saved) {
      takingBreak = false;
      retryBreakAt = now() + 5000;
      if (focused instanceof HTMLElement && focused.isConnected)
        focused.focus({ preventScroll: true });
      return;
    }
    const dialog = document.createElement("dialog");
    dialog.className = "player-dialog table-break";
    dialog.setAttribute("aria-labelledby", "break-title");
    dialog.setAttribute("aria-describedby", "break-message");
    dialog.innerHTML = `<h2 id="break-title">Time for a break</h2>
      <p id="break-message">Your puzzle is saved.</p>
      <form method="dialog"><button class="primary">Keep playing</button></form>`;
    dialog.addEventListener(
      "close",
      () => {
        dialog.remove();
        if (focused instanceof HTMLElement && focused.isConnected)
          focused.focus({ preventScroll: true });
        sync(now());
      },
      { once: true },
    );
    document.body.append(dialog);
    dialog.showModal();
    takingBreak = false;
    tracker.resetBreak();
  }

  function tick() {
    const at = now();
    sync(at);
    const player = owner();
    timer.hidden = navigatorTimer.hidden = !timerVisible(player);
    if (!timer.hidden) {
      const activity = tracker.snapshot(at);
      const total = activeMilliseconds(activity);
      const label =
        total === undefined && player.preferences?.trackTime === false
          ? "Time tracking is off"
          : total === undefined && !activity.fullyTimed
            ? "Not fully timed"
            : `${activeTimeLabel(total ?? 0)}${activity.fullyTimed ? "" : " · not fully timed"}`;
      if (timerValue.textContent !== label) {
        timerValue.textContent = label;
        navigatorTimerValue.textContent = label;
      }
    }
    const minutes =
      player.kind === "named" && player.permissions?.breakAfterMinutes;
    if (
      !paused &&
      minutes &&
      canTakeBreak() &&
      at >= retryBreakAt &&
      tracker.minutesUntilBreak(at, minutes) <= 0
    )
      void takeBreak();
    else if (!paused && at - lastCheckpoint >= 15_000) {
      lastCheckpoint = at;
      void checkpoint();
    }
  }

  const status = () => sync(now());
  for (const type of [
    "pointerdown",
    "pointermove",
    "pointerup",
    "click",
    "keydown",
    "change",
    "wheel",
  ])
    app.addEventListener(type, input, options);
  document.addEventListener("visibilitychange", status, options);
  window.addEventListener("focus", status, options);
  window.addEventListener("blur", status, options);
  window.addEventListener(
    "pagehide",
    () => {
      tracker.end(now());
      void checkpoint();
    },
    options,
  );
  const observer = new MutationObserver(status);
  observer.observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["open", "aria-expanded"],
  });
  const heartbeat = window.setInterval(tick, 1000);

  return {
    id: attempt.id,
    mount() {
      app.querySelector(".table-player")?.append(timer);
      app
        .querySelector(".table-navigator header strong")
        ?.after(navigatorTimer);
      tick();
    },
    reference: () => record("reference"),
    board: () => record("board"),
    showAid(help: Pick<LiveHelp, "ghost" | "outlines">) {
      if (current()?.id !== attempt.id) return;
      tracker.showAid(help);
      void checkpoint();
    },
    hint: () => record("hint"),
    snap: () => record("snap"),
    update: tick,
    accepted(activity: PlayActivity | undefined) {
      savedActivity = activity;
    },
    trackingRevision: () => timeTrackingRevision,
    snapshot(end = false): PlayActivity {
      const at = now();
      sync(at);
      if (end) tracker.end(at);
      return tracker.snapshot(at);
    },
    dispose() {
      listeners.abort();
      observer.disconnect();
      window.clearInterval(heartbeat);
    },
  };
}
