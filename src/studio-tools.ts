const filters = ["All", "Edges", "Middle"] as const;
const felts = ["Sand", "Sage", "Mist", "Tan", "Slate", "Night"] as const;
const zoomLevels = [100, 125, 150, 200] as const;
const trayWidths = ["Narrow", "Standard", "Wide"] as const;

export type StudioView = {
  filter: (typeof filters)[number];
  felt: (typeof felts)[number];
  boardZoom: (typeof zoomLevels)[number];
  trayZoom: (typeof zoomLevels)[number];
  trayWidth: (typeof trayWidths)[number];
  fit: boolean;
};

export function studioView(saved?: StudioView): StudioView {
  return {
    filter: filters.find((value) => value === saved?.filter) ?? "All",
    felt: felts.find((value) => value === saved?.felt) ?? "Sand",
    boardZoom: zoomLevels.find((value) => value === saved?.boardZoom) ?? 100,
    trayZoom: zoomLevels.find((value) => value === saved?.trayZoom) ?? 100,
    trayWidth:
      trayWidths.find((value) => value === saved?.trayWidth) ?? "Standard",
    fit: saved?.fit === true,
  };
}

export function studioChoices(area: "board" | "tray") {
  const select = (
    name: string,
    label: string,
    options: readonly (string | number)[],
  ) =>
    `<label>${label} <select name="${name}">${options
      .map(
        (value) =>
          `<option value="${value}">${value}${typeof value === "number" ? "%" : ""}</option>`,
      )
      .join("")}</select></label>`;
  return `<div class="studio-controls">${
    area === "board"
      ? select("boardZoom", "Board zoom", zoomLevels) +
        '<button type="button" class="secondary studio-fit">Fit board</button>' +
        select("felt", "Table colour", felts)
      : select("trayZoom", "Tray zoom", zoomLevels) +
        select("trayWidth", "Tray width", trayWidths) +
        select("filter", "Tray filter", filters)
  }</div>`;
}

export function matchesTray(
  filter: StudioView["filter"],
  piece: number,
  columns: number,
  rows: number,
) {
  if (filter === "All") return true;
  const row = Math.floor(piece / columns);
  const column = piece % columns;
  const edge =
    row === 0 || row === rows - 1 || column === 0 || column === columns - 1;
  return edge === (filter === "Edges");
}
