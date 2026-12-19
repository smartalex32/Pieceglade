import "./workshop-focus.css";

const options = {
  hideToolbar: "Hide toolbar",
  hideTray: "Hide tray (swipe up to peek)",
  keepNavigator: "Keep Navigator chip",
  dimFelt: "Dim table around the board",
  hideProgress: "Hide progress",
} as const;

type Option = keyof typeof options;
export type WorkshopFocus = Record<Option, boolean> & { active: boolean };
export function workshopFocus(saved?: Partial<WorkshopFocus>): WorkshopFocus {
  return {
    active: saved?.active === true,
    hideToolbar: saved?.hideToolbar !== false,
    hideTray: saved?.hideTray !== false,
    keepNavigator: saved?.keepNavigator !== false,
    dimFelt: saved?.dimFelt !== false,
    hideProgress: saved?.hideProgress === true,
  };
}

export const focusBar = `<div class="focus-bar" role="group" aria-label="Focus" hidden>
  <strong>Focus</strong><span class="focus-progress"></span>
  <button type="button" class="focus-options" data-studio-view aria-haspopup="dialog">Options</button>
  <button type="button" class="focus-exit" data-studio-view aria-keyshortcuts="F" aria-label="Exit Focus">Exit <span aria-hidden="true">· F</span></button>
</div>
<dialog class="focus-dialog" aria-labelledby="focus-heading">
  <h2 id="focus-heading">Focus options</h2>
  <div class="focus-dialog-options">
  ${Object.entries(options)
    .map(
      ([option, label]) =>
        `<label><input type="checkbox" name="${option}"> ${label}</label>`,
    )
    .join("")}
  <p>Use Exit, press F or tap the table with two fingers to leave Focus. Tap or swipe up on the tray handle to peek.</p>
  </div>
  <form method="dialog"><button data-studio-view>Done</button></form>
</dialog>`;

export function bindWorkshopFocus(
  table: HTMLElement,
  actions: {
    state: () => WorkshopFocus;
    change: (next: WorkshopFocus) => void;
    available: () => boolean;
  },
) {
  const enter = table.querySelector<HTMLButtonElement>(".focus-enter")!;
  const bar = table.querySelector<HTMLElement>(".focus-bar")!;
  const progress = bar.querySelector<HTMLElement>(".focus-progress")!;
  const exit = bar.querySelector<HTMLButtonElement>(".focus-exit")!;
  const optionsButton = bar.querySelector<HTMLButtonElement>(".focus-options")!;
  const dialog = table.querySelector<HTMLDialogElement>(".focus-dialog")!;
  const shelf = table.querySelector<HTMLElement>(".seeded-shelf")!;
  const handle = table.querySelector<HTMLButtonElement>(".focus-tray")!;
  const chip = table.querySelector<HTMLButtonElement>(".navigator-chip")!;
  const navigatorPanel = table.querySelector<HTMLElement>(".table-navigator")!;
  const headerProgress = table.querySelector<HTMLElement>(".table-player p")!;
  const inputs = [...dialog.querySelectorAll<HTMLInputElement>("input")];
  let peeking = false;
  let previousFocus: HTMLElement | undefined;

  function paint(state = actions.state()) {
    bar.hidden = !state.active;
    enter.hidden = state.active;
    table.toggleAttribute(
      "data-focus-toolbar",
      state.active && state.hideToolbar,
    );
    table.toggleAttribute("data-focus-dim", state.active && state.dimFelt);
    table.toggleAttribute("data-focus-active", state.active);
    table.toggleAttribute(
      "data-focus-progress-hidden",
      state.active && state.hideProgress,
    );
    progress.hidden = state.hideProgress || !state.hideToolbar;
    headerProgress.hidden = state.active && state.hideProgress;
    chip.hidden = state.active && !state.keepNavigator;
    const hideTray = state.active && state.hideTray;
    handle.hidden = !hideTray;
    shelf.inert = hideTray && !peeking;
    table.toggleAttribute("data-focus-tray-hidden", shelf.inert);
    table.toggleAttribute("data-focus-tray-peek", hideTray && peeking);
    handle.setAttribute("aria-expanded", String(hideTray && peeking));
    handle.textContent = peeking ? "Hide tray" : "Peek at tray";
  }

  function toggle() {
    if (!actions.available()) return;
    const state = actions.state();
    if (!state.active) {
      const current = document.activeElement;
      previousFocus =
        current instanceof HTMLElement &&
        table.contains(current) &&
        !navigatorPanel.contains(current)
          ? current
          : undefined;
    }
    peeking = false;
    actions.change({ ...state, active: !state.active });
    if (state.active) {
      const target = previousFocus?.isConnected ? previousFocus : enter;
      target.focus({ preventScroll: true });
    } else exit.focus({ preventScroll: true });
  }

  function peek(open = !peeking) {
    if (!actions.available() || handle.hidden || open === peeking) return;
    peeking = open;
    paint();
    handle.focus({ preventScroll: true });
  }

  enter.addEventListener("click", toggle);
  exit.addEventListener("click", toggle);
  handle.addEventListener("click", (event) => {
    if (event.detail === 0) peek();
  });
  optionsButton.addEventListener("click", () => {
    if (!actions.available()) return;
    const state = actions.state();
    for (const input of inputs) input.checked = state[input.name as Option];
    dialog.showModal();
  });
  dialog.addEventListener("close", () => optionsButton.focus());
  dialog.addEventListener("change", (event) => {
    const input = event.target as HTMLInputElement;
    if (input.name === "hideTray") peeking = false;
    actions.change({ ...actions.state(), [input.name]: input.checked });
  });

  return {
    paint,
    toggle,
    peek,
    handle,
    dialog,
    report: (placed: number, total: number) => {
      progress.textContent = `${placed.toLocaleString()} / ${total.toLocaleString()}`;
      progress.setAttribute(
        "aria-label",
        `${placed} of ${total} pieces placed`,
      );
    },
  };
}
