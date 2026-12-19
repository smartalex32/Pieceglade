import { navigatorState, type NavigatorState } from "./navigator-state";

import { workshopFocus, type WorkshopFocus } from "./workshop-focus";

const filters = ["All", "Edges", "Middle"] as const;
const felts = ["Sand", "Sage", "Mist", "Tan", "Slate", "Night"] as const;

export type StudioView = {
  filter: (typeof filters)[number];
  felt: (typeof felts)[number];
  boardZoom: number;
  trayZoom: number;
  trayWidth: number;
  x: number;
  y: number;
  fit: boolean;
  workOpen?: boolean;
  referenceOpen?: boolean;
  navigator?: NavigatorState;
  focus?: WorkshopFocus;
  trayPage: number;
  trayScroll: number;
};

const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value));

export function studioView(
  saved?: Partial<StudioView>,
  minimumBoardZoom = 75,
): StudioView {
  const number = (value: number | undefined, fallback: number) =>
    value !== undefined && Number.isFinite(value) ? value : fallback;
  const boardZoom = number(saved?.boardZoom, 100);
  const belowFit = boardZoom < minimumBoardZoom && minimumBoardZoom === 100;
  return {
    filter: filters.find((value) => value === saved?.filter) ?? "All",
    felt: felts.find((value) => value === saved?.felt) ?? "Sand",
    boardZoom: clamp(boardZoom, minimumBoardZoom, 250),
    trayZoom: clamp(number(saved?.trayZoom, 100), 75, 250),
    trayWidth: clamp(number(saved?.trayWidth, 28), 24, 48),
    x: belowFit ? 0 : clamp(number(saved?.x, 0), -8, 8),
    y: belowFit ? 0 : clamp(number(saved?.y, 0), -8, 8),
    fit: saved?.fit === true,
    workOpen: typeof saved?.workOpen === "boolean" ? saved.workOpen : undefined,
    referenceOpen:
      typeof saved?.referenceOpen === "boolean"
        ? saved.referenceOpen
        : undefined,
    navigator: saved?.navigator ? navigatorState(saved.navigator) : undefined,
    focus: saved?.focus ? workshopFocus(saved.focus) : undefined,
    trayScroll: clamp(number(saved?.trayScroll, 0), 0, 5000),
    trayPage: Math.floor(
      clamp(number(saved?.trayPage, 0), 0, Number.MAX_SAFE_INTEGER),
    ),
  };
}

export function studioChoices(area: "board" | "tray") {
  const name = `${area}Zoom`;
  const label = area === "board" ? "Board zoom" : "Tray zoom";
  const zoom = `<div class="studio-zoom" role="group" aria-label="${label}">
    ${area === "tray" ? '<span class="studio-tray-zoom-label">Tray zoom</span>' : ""}
    <button type="button" data-studio-view data-zoom="${name}" data-step="-25" aria-label="Zoom out ${area}">−</button>
    <output aria-label="${label}" data-zoom-value="${name}"></output>
    <button type="button" data-studio-view data-zoom="${name}" data-step="25" aria-label="Zoom in ${area}">+</button>
    ${area === "board" ? '<button type="button" class="studio-fit" data-studio-view>Fit board</button>' : ""}
  </div>`;
  return `<div class="studio-controls">${
    area === "board"
      ? zoom +
        `<div class="studio-felts" role="group" aria-label="Table colour"><span>Table</span>${felts
          .map(
            (felt) =>
              `<button type="button" data-studio-view data-felt-choice="${felt}" aria-pressed="false" aria-label="${felt}" title="${felt}"></button>`,
          )
          .join("")}</div>`
      : `<div class="studio-tray-heading"><strong>Pieces</strong><span class="studio-tray-count"></span></div>${zoom}
        <div class="studio-filters" role="group" aria-label="Tray filter">${filters
          .map(
            (filter) =>
              `<button type="button" data-studio-view data-filter="${filter}" aria-pressed="false" aria-label="${filter}">${filter}</button>`,
          )
          .join("")}</div>
        <span class="studio-tray-grip" aria-hidden="true"></span><label class="studio-resize"><span>Tray width</span><input aria-label="Tray width" name="trayWidth" type="range" min="24" max="48" step="1"></label>`
  }</div>`;
}

export function isEdge(piece: number, columns: number, rows: number) {
  const row = Math.floor(piece / columns);
  const column = piece % columns;
  return (
    row === 0 || row === rows - 1 || column === 0 || column === columns - 1
  );
}
