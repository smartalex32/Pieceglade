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
  const swatch = category === "Colour" ? ` data-swatch="${index}"` : "";
  return `${glyph ? `<span class="workshop-glyph" aria-hidden="true"${swatch}>${glyph}</span>` : ""}${label}`;
}

export const workshopTools = (
  turnButtons: string,
) => `<div class="workshop-tools" aria-label="Workshop selection and filters" role="group">
  <div class="workshop-selection-bar">
    <span class="workshop-selected" role="status">0 selected</span>
    <button type="button" data-workshop-more aria-expanded="false" aria-controls="workshop-selection-actions workshop-replace">Selection tools</button>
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
  <div class="workshop-filter-bar">
    <button type="button" data-workshop-filters aria-haspopup="dialog" aria-controls="workshop-filters">Filters</button>
    <div class="workshop-chips" aria-label="Active filters" role="group"></div>
    <button type="button" data-workshop-reset hidden>Clear filters</button>
    <span class="workshop-match" role="status">0 match</span>
    <button type="button" data-workshop-matches="add">Add all matching</button>
    <button type="button" id="workshop-replace" data-workshop-matches="replace">Select only these</button>
  </div>
  <p class="group-feedback" role="status"></p>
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
      <h2 id="workshop-filter-title">Filters</h2>
      <span class="workshop-match" role="status">0 match</span>
      <button type="button" data-workshop-height aria-expanded="false" aria-controls="workshop-options">Tall</button>
      <form method="dialog"><button type="submit" autofocus>Done</button></form>
    </header>
    <div id="workshop-options" class="workshop-options">
      ${workshopCategories
        .map(
          (category) => `<fieldset><legend>${category}</legend>
        ${workshopOptions[category].map((_, index) => `<button type="button" data-category="${category}" data-option="${index}" aria-pressed="false">${option(category, index)}</button>`).join("")}
      </fieldset>`,
        )
        .join("")}
    </div>
  </dialog>
</div>
<canvas class="workshop-loop" aria-hidden="true" hidden></canvas>`;

export function bindWorkshopTools(
  root: HTMLElement,
  state: ReturnType<typeof workshopSelection>,
  changed: (filters: boolean) => void,
  available: () => boolean,
) {
  const tools = root.querySelector<HTMLElement>(".workshop-tools")!;
  const dialog = tools.querySelector<HTMLDialogElement>("#workshop-filters")!;
  const chips = tools.querySelector<HTMLElement>(".workshop-chips")!;
  const button = (name: string) =>
    tools.querySelector<HTMLButtonElement>(`[data-workshop-${name}]`)!;
  const opener = button("filters");
  const clear = button("clear");
  const reset = button("reset");
  const add = button("add");
  const loop = button("loop");
  const height = button("height");
  const more = button("more");
  const options = [
    ...dialog.querySelectorAll<HTMLButtonElement>("[data-category]"),
  ];
  const pressed = (control: HTMLButtonElement) =>
    control.getAttribute("aria-pressed") === "true";
  for (const toggle of [add, loop])
    toggle.addEventListener("click", () =>
      toggle.setAttribute("aria-pressed", String(!pressed(toggle))),
    );
  opener.addEventListener("click", () => {
    if (available()) dialog.showModal();
  });
  height.addEventListener("click", () => {
    height.setAttribute(
      "aria-expanded",
      String(dialog.classList.toggle("workshop-tall")),
    );
  });
  more.addEventListener("click", () => {
    const expanded = more.getAttribute("aria-expanded") === "true";
    more.setAttribute("aria-expanded", String(!expanded));
  });
  clear.addEventListener("click", () => {
    if (!available()) return;
    state.selected.clear();
    changed(false);
  });
  const toggleFilter = (category: WorkshopCategory, index: number) => {
    const values = state.filters[category];
    if (!values.delete(index)) values.add(index);
    state.refresh();
    changed(true);
  };
  function resetFilters() {
    if (!available() || reset.hidden) return false;
    for (const key of workshopCategories) state.filters[key].clear();
    state.refresh();
    changed(true);
    return true;
  }
  reset.addEventListener("click", () => {
    if (resetFilters()) opener.focus();
  });
  for (const control of options)
    control.addEventListener("click", () =>
      toggleFilter(
        control.dataset.category as WorkshopCategory,
        Number(control.dataset.option),
      ),
    );
  const matchButtons = Array.from(
    tools.querySelectorAll<HTMLButtonElement>("[data-workshop-matches]"),
  );
  function selectMatches(replace: boolean) {
    if (!available()) return;
    state.choose(state.matches(), !replace);
    changed(false);
  }
  for (const control of matchButtons)
    control.addEventListener("click", () =>
      selectMatches(control.dataset.workshopMatches === "replace"),
    );

  function paint(filters = false) {
    const count = tools.querySelector(".workshop-selected")!;
    const selection = `${state.selected.size} selected`;
    if (count.textContent !== selection) count.textContent = selection;
    for (const count of tools.querySelectorAll(".workshop-match")) {
      const match = `${state.matches().size} match`;
      if (count.textContent !== match) count.textContent = match;
    }
    clear.setAttribute("aria-disabled", String(!state.selected.size));
    matchButtons[0].disabled = !state.matches().size;
    matchButtons[0].textContent = state.matches().size
      ? `Add ${state.matches().size} to selection`
      : "Add matches";
    if (!filters) return;
    const focused = document.activeElement;
    const focusedIndex = [...chips.children].findIndex(
      (chip) => chip === focused,
    );
    chips.replaceChildren();
    for (const control of options) {
      const category = control.dataset.category as WorkshopCategory;
      const index = Number(control.dataset.option);
      const checked = state.filters[category].has(index);
      control.setAttribute("aria-pressed", String(checked));
      if (!checked) continue;
      const chip = document.createElement("button");
      chip.type = "button";
      chip.setAttribute(
        "aria-label",
        `Remove ${category} filter ${workshopOptions[category][index].label}`,
      );
      chip.innerHTML = `<span class="workshop-category">${category}</span> ${option(category, index)} <span aria-hidden="true">×</span>`;
      chip.addEventListener("click", () => {
        if (available()) toggleFilter(category, index);
      });
      chips.append(chip);
    }
    opener.textContent = chips.childElementCount
      ? `Filters · ${chips.childElementCount}`
      : "Filters";
    reset.hidden = !chips.childElementCount;
    if (focusedIndex >= 0)
      (
        ((chips.children[focusedIndex] ??
          chips.lastElementChild) as HTMLElement | null) ?? opener
      ).focus();
  }
  return {
    dialog,
    paint,
    selectMatches,
    resetFilters,
    adding: () => pressed(add),
    looping: () => pressed(loop),
  };
}
