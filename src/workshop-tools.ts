import { areaBands } from "./sorting-areas";
import {
  workshopCategories,
  workshopOptions,
  type WorkshopCategory,
  type workshopSelection,
} from "./workshop-selection";
import "./workshop-tools.css";

function option(category: WorkshopCategory, index: number) {
  const { label, glyph } = workshopOptions[category][index];
  if (category === "Shape")
    return `<span class="workshop-shape" data-topology="${index}" aria-hidden="true"></span>${label}`;
  return `${glyph ? `<span class="workshop-glyph" aria-hidden="true">${glyph}</span>` : ""}${label}`;
}

export const workshopFilterButton = `<button type="button" class="secondary studio-icon-button workshop-filter-toggle" aria-label="Filters" aria-description="No active filters" title="Filters" aria-haspopup="dialog" aria-controls="workshop-filters">
  <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 5h18l-7 8v5l-4 2v-7z"/></svg>
  <span class="workshop-filter-count" aria-hidden="true" hidden></span>
</button>`;

export const workshopTools = (
  turnButtons: string,
) => `<div class="workshop-tools" aria-label="Workshop selection and filters" role="group">
  <p class="group-feedback visually-hidden" role="status"></p>
  <details class="workshop-selection-tools">
    <summary>Selection tools</summary>
  <div class="workshop-selection-bar">
    <span class="workshop-selected" role="status">0 selected</span>
    <div id="workshop-selection-actions" class="workshop-selection-actions">
    <button type="button" data-workshop-add aria-pressed="false">Add or remove</button>
    <button type="button" data-workshop-loop aria-pressed="false">Loop select</button>
    <button type="button" data-workshop-clear>Clear selection</button>
    </div>
  </div>
  <div class="workshop-batch" role="group" aria-label="Organise selection" hidden>
    <button type="button" data-workshop-action="extract" aria-describedby="workshop-extract-instructions">Take out</button>
    <button type="button" data-workshop-action="move">Move</button>
    <button type="button" data-workshop-action="area" aria-haspopup="dialog">Into area…</button>
    <button type="button" data-workshop-action="tray">To tray</button>
    <button type="button" data-workshop-action="spread">Spread out</button>
    <button type="button" data-workshop-action="lock">Lock</button>
    ${turnButtons}
    <span id="workshop-extract-instructions" class="visually-hidden">Choose one unlocked group and select the member to take out.</span>
  </div>
  </details>
  <dialog id="workshop-areas" aria-labelledby="workshop-area-title">
    <header><h2 id="workshop-area-title">Into area</h2><button type="button" data-area-height aria-expanded="false">Tall</button></header>
    <form>
      <div class="sorting-area-fields">
      <label>Destination <select name="destination"></select></label>
      <fieldset>
        <legend>New sorting area</legend>
        <label>Name <input name="name" maxlength="48" required></label>
        <label>Colour band <select name="band">${Object.keys(areaBands)
          .map((band) => `<option>${band}</option>`)
          .join("")}</select></label>
      </fieldset>
      <p role="status"></p>
      </div>
      <div class="sorting-area-actions">
        <button type="submit">File selection</button>
        <button type="button" data-area-cancel>Cancel</button>
      </div>
    </form>
  </dialog>
  <dialog id="workshop-filters" aria-labelledby="workshop-filter-title">
    <header>
      <h2 id="workshop-filter-title" tabindex="-1">Filter pieces</h2>
      <form method="dialog"><button class="secondary" type="submit">Done</button></form>
    </header>
    <div class="workshop-options">
      ${workshopCategories
        .map(
          (category) => `<fieldset><legend>${category}</legend>
        ${workshopOptions[category].map((_, index) => `<button class="secondary" type="button" data-category="${category}" data-option="${index}" aria-pressed="false">${option(category, index)}</button>`).join("")}
      </fieldset>`,
        )
        .join("")}
    </div>
    <footer>
      <span class="workshop-match" role="status">0 match</span>
      <button class="secondary" type="button" data-workshop-reset>Clear filters</button>
    </footer>
  </dialog>
</div>
<canvas class="workshop-loop" aria-hidden="true" hidden></canvas>`;

export function bindWorkshopTools(
  root: HTMLElement,
  state: ReturnType<typeof workshopSelection>,
  changed: (filters: boolean) => void,
  available: () => boolean,
) {
  const dialog = root.querySelector<HTMLDialogElement>("#workshop-filters")!;
  const opener = root.querySelector<HTMLButtonElement>(
    ".workshop-filter-toggle",
  )!;
  const badge = opener.querySelector<HTMLElement>(".workshop-filter-count")!;
  const title = dialog.querySelector<HTMLElement>("h2")!;
  const done = dialog.querySelector<HTMLButtonElement>("form button")!;
  const pointerInput = () =>
    document.documentElement.hasAttribute("data-pointer-input");
  const clear = root.querySelector<HTMLButtonElement>("[data-workshop-clear]")!;
  const reset = dialog.querySelector<HTMLButtonElement>(
    "[data-workshop-reset]",
  )!;
  const add = root.querySelector<HTMLButtonElement>("[data-workshop-add]")!;
  const loop = root.querySelector<HTMLButtonElement>("[data-workshop-loop]")!;
  const count = root.querySelector(".workshop-selected")!;
  const match = dialog.querySelector(".workshop-match")!;
  const options = [
    ...dialog.querySelectorAll<HTMLButtonElement>("[data-category]"),
  ];
  const pressed = (control: HTMLButtonElement) =>
    control.getAttribute("aria-pressed") === "true";
  for (const toggle of [add, loop])
    toggle.addEventListener("click", () =>
      toggle.setAttribute("aria-pressed", String(!pressed(toggle))),
    );
  opener.addEventListener("click", (event) => {
    if (!available()) return;
    const keyboard = event.detail === 0;
    done.autofocus = keyboard;
    title.autofocus = !keyboard;
    opener.focus({ preventScroll: true });
    dialog.showModal();
  });
  dialog.addEventListener("close", () => {
    if (pointerInput()) opener.blur();
    else if (document.activeElement === document.body)
      opener.focus({ preventScroll: true });
  });
  clear.addEventListener("click", () => {
    if (!available()) return;
    state.selected.clear();
    changed(false);
  });
  function resetFilters() {
    if (!available() || reset.disabled) return false;
    for (const key of workshopCategories) state.filters[key].clear();
    state.refresh();
    changed(true);
    return true;
  }
  reset.addEventListener("click", () => {
    if (resetFilters()) (pointerInput() ? title : done).focus();
  });
  for (const control of options)
    control.addEventListener("click", () => {
      if (!available()) return;
      const category = control.dataset.category as WorkshopCategory;
      const index = Number(control.dataset.option);
      const values = state.filters[category];
      if (!values.delete(index)) values.add(index);
      state.refresh();
      changed(true);
    });
  function selectMatches(replace: boolean) {
    if (!available()) return;
    state.choose(state.matches(), !replace);
    changed(false);
  }

  function paint(filters = false) {
    const selection = `${state.selected.size} selected`;
    if (count.textContent !== selection) count.textContent = selection;
    const matches = `${state.matches().size} match`;
    if (match.textContent !== matches) match.textContent = matches;
    clear.setAttribute("aria-disabled", String(!state.selected.size));
    if (!filters) return;
    for (const control of options) {
      const category = control.dataset.category as WorkshopCategory;
      const checked = state.filters[category].has(
        Number(control.dataset.option),
      );
      control.setAttribute("aria-pressed", String(checked));
    }
    const active = workshopCategories.reduce(
      (total, key) => total + state.filters[key].size,
      0,
    );
    badge.hidden = active === 0;
    badge.textContent = String(active);
    opener.setAttribute(
      "aria-description",
      active
        ? `${active} active ${active === 1 ? "filter" : "filters"}`
        : "No active filters",
    );
    reset.disabled = !active;
  }

  return {
    dialog,
    paint,
    selectMatches,
    resetFilters,
    setEdgeFilter(filter: "All" | "Edges" | "Middle") {
      if (!available()) return;
      const types = state.filters.Edge;
      types.clear();
      if (filter === "Edges") {
        types.add(0);
        types.add(1);
      } else if (filter === "Middle") types.add(2);
      state.refresh();
      changed(true);
    },
    adding: () => pressed(add),
    looping: () => pressed(loop),
  };
}
