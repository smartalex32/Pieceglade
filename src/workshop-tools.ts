import {
  workshopCategories,
  workshopOptions,
  type workshopFilters,
} from "./workshop-selection";
import "./workshop-tools.css";

const dialogCategories = ["Shape", "Status"] as const;
type DialogCategory = (typeof dialogCategories)[number];

function option(category: DialogCategory, label: string, index: number) {
  if (category === "Shape")
    return `<span class="workshop-shape" data-topology="${index}" aria-hidden="true"></span>${label}`;
  return label;
}

export const workshopFilterButton = `<button type="button" class="secondary studio-icon-button workshop-filter-toggle" aria-label="Filters" aria-description="No active filters" title="Filters" aria-haspopup="dialog" aria-controls="workshop-filters">
  <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 5h18l-7 8v5l-4 2v-7z"/></svg>
  <span class="workshop-filter-count" aria-hidden="true" hidden></span>
</button>`;

export const workshopFilterDialog = `  <dialog data-dismiss-outside id="workshop-filters" aria-labelledby="workshop-filter-title">
    <header>
      <h2 id="workshop-filter-title" tabindex="-1">Filter pieces</h2>
      <form method="dialog"><button class="secondary" type="submit">Done</button></form>
    </header>
    <div class="workshop-options">
      ${dialogCategories
        .map(
          (category) => `<fieldset><legend>${category}</legend>
        ${workshopOptions[category].map((label, index) => `<button class="secondary" type="button" data-category="${category}" data-option="${index}" aria-pressed="false">${option(category, label, index)}</button>`).join("")}
      </fieldset>`,
        )
        .join("")}
    </div>
    <footer>
      <span class="workshop-match" role="status">0 match</span>
      <button class="secondary" type="button" data-workshop-reset>Clear filters</button>
    </footer>
  </dialog>`;

export function bindWorkshopTools(
  root: HTMLElement,
  state: ReturnType<typeof workshopFilters>,
  changed: () => void,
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
  const reset = dialog.querySelector<HTMLButtonElement>(
    "[data-workshop-reset]",
  )!;
  const match = dialog.querySelector(".workshop-match")!;
  const options = [
    ...dialog.querySelectorAll<HTMLButtonElement>("[data-category]"),
  ];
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
  function resetFilters(includeTray = false) {
    const categories = includeTray ? workshopCategories : dialogCategories;
    if (!available() || !categories.some((key) => state.filters[key].size))
      return false;
    for (const key of categories) state.filters[key].clear();
    state.refresh();
    changed();
    return true;
  }
  reset.addEventListener("click", () => {
    if (resetFilters()) (pointerInput() ? title : done).focus();
  });
  for (const control of options)
    control.addEventListener("click", () => {
      if (!available()) return;
      const category = control.dataset.category as DialogCategory;
      const index = Number(control.dataset.option);
      const values = state.filters[category];
      if (!values.delete(index)) values.add(index);
      state.refresh();
      changed();
    });
  function paint() {
    const matches = `${state.matches().size} match`;
    if (match.textContent !== matches) match.textContent = matches;
    for (const control of options) {
      const category = control.dataset.category as DialogCategory;
      const checked = state.filters[category].has(
        Number(control.dataset.option),
      );
      control.setAttribute("aria-pressed", String(checked));
    }
    const active = dialogCategories.reduce(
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
      changed();
    },
  };
}
