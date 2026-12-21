import { boardMode } from "./attempt-start";
import { pictureImage, type Artwork } from "./catalogue";
import type { TableAttempt } from "./guest-save";
import {
  effectiveLiveHelp,
  existingPlayExceptions,
  timerVisible,
  type LiveHelp,
  type PlayOwner,
} from "./play-rules";
import { findGrid } from "./puzzle-grids";

export { boardMode, boardHelpSnapshot } from "./attempt-start";

export function boardChoices(attempt: TableAttempt): LiveHelp {
  return effectiveLiveHelp(
    { kind: "guest" },
    boardMode(attempt),
    attempt.boardHelp,
  );
}

export function boardException(owner: PlayOwner, attempt: TableAttempt) {
  const exceptions = existingPlayExceptions(owner, {
    grid: findGrid(attempt.grid)!,
    turning: attempt.layout?.turning ?? false,
  });
  return [
    exceptions.includes("piece-limit") && "Started before the piece limit.",
    exceptions.includes("turning-forbidden") &&
      "Turning stays on for this attempt.",
  ]
    .filter(Boolean)
    .join(" ");
}

export function applyTableColor(table: HTMLElement, color?: string) {
  if (table.style.getPropertyValue("--puzzle-color") === (color ?? "")) return;
  table.style.setProperty("--puzzle-color", color ?? "");
  if (!color) {
    table.style.removeProperty("--puzzle-text");
    table.style.removeProperty("--puzzle-dot");
    return;
  }

  const [red, green, blue] = [1, 3, 5].map((start) => {
    const channel = Number.parseInt(color.slice(start, start + 2), 16) / 255;
    return channel <= 0.04045
      ? channel / 12.92
      : ((channel + 0.055) / 1.055) ** 2.4;
  });
  const luminance = 0.2126 * red + 0.7152 * green + 0.0722 * blue;
  const lightBackground =
    (luminance + 0.05) / 0.05 >= 1.05 / (luminance + 0.05);
  table.style.setProperty("--puzzle-text", lightBackground ? "#000" : "#fff");
  table.style.setProperty(
    "--puzzle-dot",
    lightBackground ? "#ffffff26" : "#00000026",
  );
}

export const puzzleSettingsButton =
  '<button type="button" class="secondary puzzle-settings-toggle" aria-haspopup="dialog" aria-controls="puzzle-settings">Settings</button>';

export function liveHelpMarkup(
  art: Artwork,
  attempt: TableAttempt,
  viewFields = "",
) {
  const playroom = boardMode(attempt) === "Playroom";
  return `<section class="board-help" aria-label="Puzzle help">
    <div class="board-help-actions">
      ${playroom ? '<button type="button" class="secondary piece-hint" aria-keyshortcuts="H">Hint</button>' : ""}
      <button type="button" class="secondary picture-peek" aria-expanded="false" aria-controls="board-reference">Reference picture</button>
      ${
        playroom
          ? ""
          : `<button type="button" class="secondary ghost-toggle" aria-pressed="false" aria-keyshortcuts="G">Faint ghost</button>
          <button type="button" class="secondary outlines-toggle" aria-pressed="false">Outlines</button>`
      }
    </div>
    <div id="board-reference" class="board-reference" hidden>${pictureImage(art, "picture", false, art.title)}</div>
    <p class="board-hint visually-hidden" role="status"></p>
    <p class="rule-exception" hidden></p>
    <dialog data-dismiss-outside id="puzzle-settings" class="player-dialog appearance-dialog puzzle-settings" aria-labelledby="puzzle-settings-title">
      <h2 id="puzzle-settings-title" tabindex="-1" autofocus>Settings</h2>
      <details class="preference-section" name="puzzle-settings-sections" open>
        <summary>Puzzle play</summary>
        <div class="preference-fields">
          <label class="puzzle-setting-switch"><input type="checkbox" role="switch" name="showTimer"> Show timer</label>
        </div>
      </details>
      ${viewFields}
      <p class="puzzle-settings-message" role="status" hidden></p>
      <form method="dialog"><button class="primary">Done</button></form>
    </dialog>
  </section>`;
}

export function bindCompactPlayroom(table: HTMLElement) {
  const layout = matchMedia(
    "(pointer: coarse) and (min-aspect-ratio: 3/2) and (min-width: 1050px) and (min-height: 600px)",
  );
  const update = () => {
    table.classList.toggle(
      "playroom-compact",
      layout.matches && !table.hasAttribute("data-table-scaled"),
    );
  };
  update();
  const observer = new ResizeObserver(() => {
    if (table.isConnected) update();
    else observer.disconnect();
  });
  observer.observe(table);
}

export function bindLiveHelp(
  root: HTMLElement,
  attempt: () => TableAttempt,
  owner: () => PlayOwner,
  commit: (choices: LiveHelp) => Promise<void>,
  saveTimer: (visible: boolean) => Promise<void>,
  hint: (focused?: Element) => string | undefined,
  paint: (help: LiveHelp) => void,
  activity?: {
    reference: () => void;
    hint: () => void;
    showAid: (help: LiveHelp) => void;
  },
  referenceView?: { open?: boolean; change: (open: boolean) => void },
) {
  const panel = root.querySelector<HTMLElement>(".board-help")!;
  const table = panel.closest(".table")!;
  const settings = panel.querySelector<HTMLDialogElement>("#puzzle-settings")!;
  const settingsButton = root.querySelector<HTMLButtonElement>(
    ".puzzle-settings-toggle",
  )!;
  const toggle = panel.querySelector<HTMLButtonElement>(".picture-peek");
  const ghost = panel.querySelector<HTMLButtonElement>(".ghost-toggle");
  const outlines = panel.querySelector<HTMLButtonElement>(".outlines-toggle");
  const reference = panel.querySelector<HTMLElement>(".board-reference");
  const hintButton = panel.querySelector<HTMLButtonElement>(".piece-hint");
  const hintText = panel.querySelector(".board-hint")!;
  const exception = panel.querySelector<HTMLElement>(".rule-exception")!;
  const timer = settings.querySelector<HTMLInputElement>('[name="showTimer"]')!;
  const message = settings.querySelector<HTMLElement>(
    ".puzzle-settings-message",
  )!;
  let pending = false;
  let open = referenceView?.open ?? false;
  const effective = () =>
    effectiveLiveHelp(owner(), boardMode(attempt()), boardChoices(attempt()));

  settingsButton.addEventListener("click", () => {
    settingsButton.focus({ preventScroll: true });
    refresh();
    settings.showModal();
    settings
      .querySelector<HTMLElement>("#puzzle-settings-title")!
      .focus({ preventScroll: true });
  });
  settings.addEventListener("close", () => {
    if (document.documentElement.hasAttribute("data-pointer-input"))
      settingsButton.blur();
    else if (document.activeElement === document.body)
      settingsButton.focus({ preventScroll: true });
  });

  function refresh() {
    const active = effective();
    const player = owner();
    const timerAllowed =
      player.kind !== "named" || player.permissions?.allowTimer !== false;
    timer.checked = timerVisible(player);
    timer.disabled = pending || !timerAllowed;
    ghost?.setAttribute("aria-pressed", String(active.ghost !== "Off"));
    if (ghost)
      ghost.disabled =
        pending ||
        (player.kind === "named" && player.permissions?.requireGhost === true);
    outlines?.setAttribute("aria-pressed", String(active.outlines));
    if (outlines) outlines.disabled = pending;
    if (hintButton) hintButton.disabled = !active.hints;
    if (!active.hints) hintText.textContent = "";
    if (reference) {
      reference.hidden = !open;
      toggle?.setAttribute("aria-expanded", String(open));
    }
    const note = boardException(player, attempt());
    exception.textContent = note;
    exception.hidden = !note;
    paint(active);
  }

  toggle?.addEventListener("click", () => {
    open = !open;
    refresh();
    activity?.reference();
    referenceView?.change(open);
  });
  function showHint(focused?: Element) {
    if (!effective().hints) return;
    const message = hint(focused);
    if (message) activity?.hint();
    hintText.textContent = message ?? "All pieces are in place.";
  }
  hintButton?.addEventListener("click", () => showHint());
  async function saveChoice(name: string, choice: string | boolean) {
    if (pending) return;
    const before = effective();
    message.hidden = true;
    pending = true;
    try {
      if (name === "showTimer") await saveTimer(Boolean(choice));
      else await commit({ ...boardChoices(attempt()), [name]: choice });
    } catch (error) {
      message.textContent =
        error instanceof Error ? error.message : "Could not save your choice.";
      message.hidden = !settings.open;
      if (!settings.open) hintText.textContent = message.textContent;
    } finally {
      pending = false;
      refresh();
    }
    if (!panel.isConnected) return;
    const active = effective();
    if (
      (name === "ghost" &&
        active.ghost !== "Off" &&
        active.ghost !== before.ghost) ||
      (name === "outlines" && active.outlines && !before.outlines)
    )
      activity?.showAid(active);
  }
  function toggleGhost() {
    if (ghost?.disabled) return;
    void saveChoice(
      "ghost",
      boardChoices(attempt()).ghost === "Off" ? "Faint" : "Off",
    );
  }
  ghost?.addEventListener("click", toggleGhost);
  outlines?.addEventListener(
    "click",
    () => void saveChoice("outlines", !boardChoices(attempt()).outlines),
  );
  timer.addEventListener(
    "change",
    () => void saveChoice("showTimer", timer.checked),
  );
  table.addEventListener("keydown", (input) => {
    const event = input as KeyboardEvent;
    if (
      event.defaultPrevented ||
      event.ctrlKey ||
      event.metaKey ||
      event.altKey ||
      event.repeat ||
      !(event.target instanceof Element) ||
      event.target.closest("input, select, textarea, [contenteditable], dialog")
    )
      return;
    const key = event.key.toLowerCase();
    if (key === "h" && hintButton) {
      event.preventDefault();
      showHint(event.target);
    } else if (key === "g" && ghost) {
      event.preventDefault();
      toggleGhost();
    }
  });
  refresh();
  return refresh;
}
