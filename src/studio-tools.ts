import { navigatorState, type NavigatorState } from "./navigator-state";

const filters = ["All", "Edges", "Middle"] as const;
const felts = {
  Sand: "#efe6d3",
  Sage: "#d8e5d5",
  Mist: "#d8e8ef",
  Tan: "#dfbe94",
  Slate: "#657185",
  Night: "#272d48",
} as const;

export const previewCorners = [
  "top-left",
  "top-right",
  "bottom-left",
  "bottom-right",
] as const;
const cornerNames = [
  "Top left",
  "Top right",
  "Bottom left",
  "Bottom right",
] as const;

export function tableViewFields(preview: boolean) {
  return `<details class="preference-section puzzle-look" name="puzzle-settings-sections">
    <summary>Look and feel</summary>
    <div class="preference-fields">
      <label class="puzzle-colour">Table color <span class="puzzle-colour-controls"><input type="color" name="tableColor" value="#efe6d3"><span class="puzzle-colour-current" aria-hidden="true"></span></span></label>
      ${
        preview
          ? `<fieldset class="preview-corners">
        <legend>Zoom preview position</legend>
        <div class="preview-quadrants">
          ${previewCorners.map((corner, index) => `<label><input type="radio" name="previewCorner" value="${corner}"><span class="preview-corner-marker" aria-hidden="true"></span><span>${cornerNames[index]}</span></label>`).join("")}
        </div>
      </fieldset>`
          : ""
      }
    </div>
  </details>`;
}

export type StudioView = {
  filter: (typeof filters)[number];
  felt: keyof typeof felts;
  tableColor?: string;
  previewCorner?: (typeof previewCorners)[number];
  boardZoom: number;
  trayZoom: number;
  trayWidth: number;
  x: number;
  y: number;
  fit: boolean;
  workOpen?: boolean;
  referenceOpen?: boolean;
  navigator?: NavigatorState;
  trayPage: number;
  trayScroll: number;
};

const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value));

export function studioView(
  saved?: Partial<StudioView>,
  minimumBoardZoom = 75,
  maximumBoardZoom = 250,
): StudioView {
  const number = (value: number | undefined, fallback: number) =>
    value !== undefined && Number.isFinite(value) ? value : fallback;
  const boardZoom = clamp(
    number(saved?.boardZoom, 100),
    minimumBoardZoom,
    maximumBoardZoom,
  );
  // A centered board can shift by half the extra size added by zooming.
  const panLimit = Math.max(0, (boardZoom - 100) / 200);
  const felt =
    saved?.felt && Object.hasOwn(felts, saved.felt) ? saved.felt : "Sand";
  return {
    filter: filters.find((value) => value === saved?.filter) ?? "All",
    felt,
    tableColor:
      typeof saved?.tableColor === "string" &&
      /^#[0-9a-f]{6}$/i.test(saved.tableColor)
        ? saved.tableColor
        : felt === "Sand"
          ? undefined
          : felts[felt],
    previewCorner:
      previewCorners.find((corner) => corner === saved?.previewCorner) ??
      (saved?.navigator?.y && saved.navigator.y >= 0.5
        ? saved.navigator.x < 0.5
          ? "bottom-left"
          : "bottom-right"
        : saved?.navigator && saved.navigator.x < 0.5
          ? "top-left"
          : "top-right"),
    boardZoom,
    trayZoom: clamp(number(saved?.trayZoom, 100), 75, 250),
    trayWidth: clamp(number(saved?.trayWidth, 28), 24, 48),
    x: clamp(number(saved?.x, 0), -panLimit, panLimit),
    y: clamp(number(saved?.y, 0), -panLimit, panLimit),
    fit: saved?.fit === true,
    workOpen: typeof saved?.workOpen === "boolean" ? saved.workOpen : undefined,
    referenceOpen:
      typeof saved?.referenceOpen === "boolean"
        ? saved.referenceOpen
        : undefined,
    navigator: saved?.navigator ? navigatorState(saved.navigator) : undefined,
    trayScroll: clamp(number(saved?.trayScroll, 0), 0, 5000),
    trayPage: Math.floor(
      clamp(number(saved?.trayPage, 0), 0, Number.MAX_SAFE_INTEGER),
    ),
  };
}

export function studioTrayFilters() {
  return `<div class="studio-controls"><div class="studio-filters" role="group" aria-label="Tray filter">${filters
    .map(
      (filter) =>
        `<button type="button" data-studio-view data-filter="${filter}" aria-pressed="false" aria-label="${filter}">${filter}</button>`,
    )
    .join("")}</div></div>`;
}

export function trayPageIcon(step: -1 | 1) {
  return `<svg aria-hidden="true" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="${step < 0 ? "M20 12H4m6-6-6 6 6 6" : "M4 12h16m-6-6 6 6-6 6"}"/></svg>`;
}

export function trayZoomButton(step: -25 | 25) {
  const label = step < 0 ? "Zoom out tray" : "Zoom in tray";
  return `<button type="button" class="secondary tray-zoom-button" data-studio-view data-zoom="trayZoom" data-step="${step}" aria-label="${label}" title="${label}"><svg aria-hidden="true" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="10" cy="10" r="6"/><path d="m15 15 5 5M7.5 10h5${step > 0 ? "M10 7.5v5" : ""}"/></svg></button>`;
}

export function isEdge(piece: number, columns: number, rows: number) {
  const row = Math.floor(piece / columns);
  const column = piece % columns;
  return (
    row === 0 || row === rows - 1 || column === 0 || column === columns - 1
  );
}
