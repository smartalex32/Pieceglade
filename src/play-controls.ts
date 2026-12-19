import { engineVersion } from "./puzzle";
import { snapStrengths } from "./attempt-layout";
import { pictureImage, type Artwork } from "./catalogue";
import type { BoardHelp, TableAttempt } from "./guest-save";
import {
  effectiveLiveHelp,
  existingPlayExceptions,
  ghostLevels,
  timerVisible,
  type LiveHelp,
  type PlayOwner,
} from "./play-rules";
import { findGrid } from "./puzzle-grids";

export const boardMode = (attempt: TableAttempt) =>
  attempt.boardHelp?.mode ?? findGrid(attempt.grid)!.mode;

export function boardChoices(attempt: TableAttempt): LiveHelp {
  return effectiveLiveHelp(
    { kind: "guest" },
    boardMode(attempt),
    attempt.boardHelp,
    attempt.layout?.snap,
  );
}

export function boardHelpSnapshot(
  attempt: TableAttempt,
  choices: LiveHelp,
  mode = boardMode(attempt),
): BoardHelp {
  const { snap, ...help } = choices;
  return {
    mode,
    ...help,
    ...(attempt.engineVersion === engineVersion ? { snap } : {}),
  };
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

export function liveHelpMarkup(art: Artwork, attempt: TableAttempt) {
  const mode = boardMode(attempt);
  const pictureLabel =
    mode === "Playroom"
      ? "Peek"
      : mode === "Studio"
        ? "Reference picture"
        : "Navigator";
  return `<section class="board-help" aria-label="Puzzle help">
    <div class="board-help-actions">
      <button type="button" class="secondary picture-peek" aria-expanded="false" aria-controls="board-reference">${pictureLabel}</button>
      <button type="button" class="secondary piece-hint">Hint</button>
    </div>
    <div id="board-reference" class="board-reference" hidden>${pictureImage(art, "picture", false, art.title)}${mode === "Workshop" ? '<span class="board-reference-marker" aria-hidden="true"></span>' : ""}</div>
    <p class="board-hint" role="status"></p>
    <label class="snap-control">Snap <select name="snap">${snapStrengths.map((snap) => `<option>${snap}</option>`).join("")}</select></label>
    <p class="effective-help" role="status"></p>
    <details><summary>Help settings</summary>
      <div class="board-help-options">
        <label>Ghost <select name="ghost">${ghostLevels.map((ghost) => `<option>${ghost}</option>`).join("")}</select></label>
        <label><input type="checkbox" name="outlines"> Outlines</label>
        <label><input type="checkbox" name="hints"> Hints</label>
        <label><input type="checkbox" name="peek"> ${pictureLabel} available</label>
        <label><input type="checkbox" name="showTimer"> Show timer</label>
      </div>
    </details>
    <p class="rule-exception" hidden></p>
  </section>`;
}

export function bindLiveHelp(
  root: HTMLElement,
  attempt: () => TableAttempt,
  owner: () => PlayOwner,
  commit: (choices: LiveHelp) => Promise<void>,
  saveTimer: (visible: boolean) => Promise<void>,
  hint: () => string | undefined,
  paint: (help: LiveHelp) => void,
  activity?: {
    reference: () => void;
    hint: () => void;
    showAid: (help: LiveHelp) => void;
  },
  referenceView?: { open?: boolean; change: (open: boolean) => void },
) {
  const panel = root.querySelector<HTMLElement>(".board-help")!;
  const field = (name: string) =>
    panel.querySelector<HTMLInputElement>(`[name="${name}"]`)!;
  const toggle = panel.querySelector<HTMLButtonElement>(".picture-peek")!;
  const reference = panel.querySelector<HTMLElement>(".board-reference")!;
  const hintButton = panel.querySelector<HTMLButtonElement>(".piece-hint")!;
  const hintText = panel.querySelector(".board-hint")!;
  const exception = panel.querySelector<HTMLElement>(".rule-exception")!;
  const effectiveText = panel.querySelector(".effective-help")!;
  const summary = panel.querySelector("summary")!;
  let pending = false;
  let open = referenceView?.open ?? boardMode(attempt()) === "Studio";
  const effective = () =>
    effectiveLiveHelp(owner(), boardMode(attempt()), boardChoices(attempt()));

  function refresh() {
    const saved = boardChoices(attempt());
    const active = effective();
    const player = owner();
    const timerAllowed =
      player.kind !== "named" || player.permissions?.allowTimer !== false;
    const focused = document.activeElement;
    if (
      (focused === toggle && !active.peek) ||
      (focused === hintButton && !active.hints) ||
      (focused === field("showTimer") && !timerAllowed)
    )
      summary.focus();
    field("snap").value = saved.snap;
    field("ghost").value = saved.ghost;
    for (const key of ["outlines", "hints", "peek"] as const)
      field(key).checked = saved[key];
    field("showTimer").checked = timerVisible(player);
    field("showTimer").disabled = pending || !timerAllowed;
    toggle.hidden = !active.peek;
    hintButton.disabled = !active.hints;
    if (!active.hints) hintText.textContent = "";
    reference.hidden = !active.peek || !open;
    toggle.setAttribute("aria-expanded", String(!reference.hidden));
    const description = [
      `In use: ${active.snap} snap · ${active.ghost} ghost · hints ${active.hints ? "on" : "off"}.`,
      active.snap !== saved.snap ||
      active.ghost !== saved.ghost ||
      active.hints !== saved.hints
        ? "Grown-up settings apply. Your choices are kept."
        : "",
      timerAllowed ? "" : "A grown-up turned timer display off.",
    ]
      .filter(Boolean)
      .join(" ");
    if (effectiveText.textContent !== description)
      effectiveText.textContent = description;
    const message = boardException(player, attempt());
    exception.textContent = message;
    exception.hidden = !message;
    paint(active);
  }

  toggle.addEventListener("click", () => {
    open = !open;
    refresh();
    activity?.reference();
    referenceView?.change(open);
  });
  hintButton.addEventListener("click", () => {
    if (!effective().hints) return;
    const message = hint();
    if (message) activity?.hint();
    hintText.textContent = message ?? "All pieces are in place.";
  });
  panel.addEventListener("change", async (event) => {
    const input = event.target;
    if (!(
      input instanceof HTMLInputElement || input instanceof HTMLSelectElement
    ))
      return;
    if (pending) return;
    const choice =
      input instanceof HTMLSelectElement ? input.value : input.checked;
    const before = effective();
    pending = true;
    try {
      if (input.name === "showTimer") await saveTimer(Boolean(choice));
      else await commit({ ...boardChoices(attempt()), [input.name]: choice });
    } catch (error) {
      hintText.textContent =
        error instanceof Error ? error.message : "Could not save your choice.";
    } finally {
      pending = false;
      refresh();
    }
    if (!panel.isConnected) return;
    const active = effective();
    if (
      (input.name === "ghost" &&
        active.ghost !== "Off" &&
        active.ghost !== before.ghost) ||
      (input.name === "outlines" && active.outlines && !before.outlines)
    )
      activity?.showAid(active);
  });
  refresh();
  return refresh;
}
