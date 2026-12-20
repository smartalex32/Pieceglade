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
      <button type="button" class="secondary piece-hint" aria-keyshortcuts="H">Hint</button>
    </div>
    <div id="board-reference" class="board-reference" hidden>${pictureImage(art, "picture", false, art.title)}${mode === "Workshop" ? '<span class="board-reference-marker" aria-hidden="true"></span>' : ""}</div>
    <p class="board-hint" role="status"></p>
    <label class="snap-control">Snap <select name="snap">${snapStrengths.map((snap) => `<option>${snap}</option>`).join("")}</select></label>
    <p class="effective-help" role="status"></p>
    <details><summary>Help settings</summary>
      <div class="board-help-options">
        <label>Ghost <select name="ghost" aria-keyshortcuts="G">${ghostLevels.map((ghost) => `<option>${ghost}</option>`).join("")}</select></label>
        <label><input type="checkbox" name="outlines"> Outlines</label>
        <label><input type="checkbox" name="hints"> Hints</label>
        <label><input type="checkbox" name="peek"> ${pictureLabel} available</label>
        <label><input type="checkbox" name="showTimer"> Show timer</label>
      </div>
    </details>
    <p class="rule-exception" hidden></p>
  </section>`;
}

export function bindCompactPlayroom(table: HTMLElement) {
  const starter = table.querySelector(".starter-table-tools");
  const more = table.querySelector<HTMLElement>("#table-more");
  if (!starter && (!more || !table.classList.contains("seeded-playroom")))
    return;

  const header = table.querySelector<HTMLElement>(".table-header")!;
  const layout = matchMedia(
    "(pointer: coarse) and (min-aspect-ratio: 3/2) and (min-width: 1050px) and (min-height: 600px)",
  );
  const panel = more ?? document.createElement("div");
  const toggle =
    table.querySelector<HTMLButtonElement>(".table-more-toggle") ??
    document.createElement("button");
  if (starter) {
    panel.id = "table-more";
    panel.className = "table-more";
    panel.setAttribute("role", "region");
    panel.hidden = true;
    panel.innerHTML =
      '<button type="button" class="secondary table-more-close">Close Helpers</button>';
    table.append(panel);
    toggle.type = "button";
    toggle.className = "secondary table-more-toggle";
    toggle.setAttribute("aria-controls", panel.id);
    toggle.setAttribute("aria-expanded", "false");
    toggle.hidden = true;
  }
  const close = panel.querySelector<HTMLButtonElement>(".table-more-close")!;
  const title = document.createElement("h2");
  title.textContent = "Helpers";
  panel.prepend(title);
  const help = document.createElement("div");
  help.className = "playroom-messages";
  const actions = document.createElement("div");
  actions.className = "playroom-helper-actions";
  const settings = document.createElement("div");
  settings.className = "playroom-helper-settings";
  const moves: { node: Element; position: Comment; target: Element }[] = [];
  const move = (selector: string, target: Element) => {
    const node = table.querySelector(selector);
    if (node)
      moves.push({ node, position: document.createComment(""), target });
  };
  move(".board-help-actions", header);
  move(".table-more-toggle", header);
  move("#board-reference", help);
  move(".board-hint", help);
  move(".group-tools, .starter-table-tools .history-controls", actions);
  move(".cell-placement-region", actions);
  move(".table-sound", actions);
  move(".playroom-listen", actions);
  move(".player-switch", settings);
  move(".table-tools", settings);
  move(".board-help", settings);
  const helpOptions = table.querySelector(".board-help-options")!;
  const snap = table.querySelector(".snap-control")!;
  move(".snap-control", helpOptions);
  move(".effective-help", helpOptions);
  if (starter) {
    move(".mix-up", header);
    move(".save-note", header);
    move(".starter-table-tools", panel);
  }
  for (const { node, position } of moves) node.before(position);

  if (starter) {
    const setOpen = (open: boolean) => {
      panel.hidden = !open;
      toggle.setAttribute("aria-expanded", String(open));
      (open ? close : toggle).focus({ preventScroll: true });
    };
    toggle.addEventListener("click", () =>
      setOpen(panel.hasAttribute("hidden")),
    );
    close.addEventListener("click", () => setOpen(false));
    table.addEventListener("keydown", (event) => {
      if (
        event.key === "Escape" &&
        !panel.hidden &&
        event.target instanceof Element &&
        (panel.contains(event.target) || toggle === event.target) &&
        !event.target.closest("dialog[open]")
      ) {
        event.preventDefault();
        setOpen(false);
      }
    });
  }

  let compact: boolean | undefined;
  const update = () => {
    const next = layout.matches && !table.hasAttribute("data-table-scaled");
    if (compact === next) return;
    compact = next;
    const focused = document.activeElement;
    table.classList.toggle("playroom-compact", next);
    title.hidden = !next;
    toggle.textContent = next ? "Helpers" : "More";
    close.textContent = next ? "Close Helpers" : "Close More";
    panel.setAttribute("aria-label", next ? "Helpers" : "More table tools");
    if (next) {
      header.after(help);
      close.after(actions, settings);
      for (const { node, target } of moves) target.append(node);
      helpOptions.prepend(snap);
      if (starter) header.append(toggle);
    } else {
      for (const { node, position } of moves) position.after(node);
      help.remove();
      actions.remove();
      settings.remove();
      if (starter) {
        panel.hidden = true;
        toggle.setAttribute("aria-expanded", "false");
      }
    }
    if (starter) toggle.hidden = !next;
    if (focused instanceof HTMLElement && table.contains(focused)) {
      const target = focused.getClientRects().length
        ? focused
        : header.querySelector<HTMLElement>(".home");
      target?.focus({ preventScroll: true });
    }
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
  function showHint(focused?: Element) {
    if (!effective().hints) return;
    const message = hint(focused);
    if (message) activity?.hint();
    hintText.textContent = message ?? "All pieces are in place.";
  }
  hintButton.addEventListener("click", () => showHint());
  let lastGhost: LiveHelp["ghost"] = "Faint";
  async function saveChoice(name: string, choice: string | boolean) {
    if (pending) return;
    const before = effective();
    pending = true;
    try {
      if (name === "showTimer") await saveTimer(Boolean(choice));
      else await commit({ ...boardChoices(attempt()), [name]: choice });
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
      (name === "ghost" &&
        active.ghost !== "Off" &&
        active.ghost !== before.ghost) ||
      (name === "outlines" && active.outlines && !before.outlines)
    )
      activity?.showAid(active);
  }
  panel.addEventListener("change", (event) => {
    const input = event.target;
    if (input instanceof HTMLInputElement)
      void saveChoice(input.name, input.checked);
    else if (input instanceof HTMLSelectElement)
      void saveChoice(input.name, input.value);
  });
  panel.closest(".table")?.addEventListener("keydown", (input) => {
    const event = input as KeyboardEvent;
    if (
      event.defaultPrevented ||
      event.ctrlKey ||
      event.metaKey ||
      event.altKey ||
      !(event.target instanceof Element) ||
      event.target.closest("input, select, textarea, [contenteditable], dialog")
    )
      return;
    const key = event.key.toLowerCase();
    if (key !== "g" && key !== "h") return;
    event.preventDefault();
    if (event.repeat) return;
    if (key === "h") showHint(event.target);
    else {
      const ghost = boardChoices(attempt()).ghost;
      if (ghost !== "Off") lastGhost = ghost;
      void saveChoice("ghost", ghost === "Off" ? lastGhost : "Off");
    }
  });
  refresh();
  return refresh;
}
