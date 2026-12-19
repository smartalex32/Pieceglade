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
  trayPage: number;
};

const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value));

export function studioView(saved?: Partial<StudioView>): StudioView {
  const number = (value: number | undefined, fallback: number) =>
    value !== undefined && Number.isFinite(value) ? value : fallback;
  return {
    filter: filters.find((value) => value === saved?.filter) ?? "All",
    felt: felts.find((value) => value === saved?.felt) ?? "Sand",
    boardZoom: clamp(number(saved?.boardZoom, 100), 75, 250),
    trayZoom: clamp(number(saved?.trayZoom, 100), 75, 250),
    trayWidth: clamp(number(saved?.trayWidth, 33), 24, 48),
    x: clamp(number(saved?.x, 0), -1, 1),
    y: clamp(number(saved?.y, 0), -1, 1),
    fit: saved?.fit === true,
    workOpen: typeof saved?.workOpen === "boolean" ? saved.workOpen : undefined,
    referenceOpen:
      typeof saved?.referenceOpen === "boolean"
        ? saved.referenceOpen
        : undefined,
    trayPage: Math.floor(
      clamp(number(saved?.trayPage, 0), 0, Number.MAX_SAFE_INTEGER),
    ),
  };
}

export function studioChoices(area: "board" | "tray") {
  const select = (name: string, label: string, options: readonly string[]) =>
    `<label>${label} <select name="${name}">${options.map((value) => `<option>${value}</option>`).join("")}</select></label>`;
  const zoom = (name: string, label: string) =>
    `<label>${label} <input name="${name}" type="range" min="75" max="250" step="1"><output></output></label>`;
  return `<div class="studio-controls">${
    area === "board"
      ? zoom("boardZoom", "Board zoom") +
        '<button type="button" class="secondary studio-fit">Fit board</button>' +
        select("felt", "Table colour", felts)
      : zoom("trayZoom", "Tray zoom") +
        '<label>Tray width <input name="trayWidth" type="range" min="24" max="48" step="1"></label>' +
        select("filter", "Tray filter", filters)
  }</div>`;
}

export function isEdge(piece: number, columns: number, rows: number) {
  const row = Math.floor(piece / columns);
  const column = piece % columns;
  return (
    row === 0 || row === rows - 1 || column === 0 || column === columns - 1
  );
}
