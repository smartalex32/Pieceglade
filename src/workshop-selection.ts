import { palette, pieceColours } from "./piece-colours";
import { drawArt } from "./cut-canvas";
import {
  boardHeight,
  boardWidth,
  pieceEdges,
  type SeededCut,
} from "./seeded-cut";

export const workshopOptions = {
  Colour: palette.map(({ label, glyph }) => ({ label, glyph })),
  Edge: [
    { label: "Corner", glyph: "⌜" },
    { label: "Edge", glyph: "━" },
    { label: "Middle", glyph: "□" },
  ],
  Shape: [
    "0 tabs",
    "1 tab",
    "2 opposite",
    "2 adjacent",
    "3 tabs",
    "4 tabs",
  ].map((label) => ({ label, glyph: "" })),
  Status: ["Loose", "In a group", "In an area"].map((label) => ({
    label,
    glyph: "",
  })),
};

export const workshopCategories = ["Edge", "Shape", "Status"] as const;
export type WorkshopCategory = (typeof workshopCategories)[number];

export function workshopShapes(cut: SeededCut, piece: number) {
  const edges = pieceEdges(cut, piece);
  const flat = edges.filter((edge) => edge === 0).length;
  const tabs = edges.filter((edge) => edge > 0).length;
  const opposite =
    tabs === 2 && edges.some((edge, i) => edge > 0 && edges[(i + 2) % 4] > 0);
  return {
    Edge: flat >= 2 ? 0 : flat ? 1 : 2,
    Shape: tabs === 2 ? (opposite ? 2 : 3) : tabs > 2 ? tabs + 1 : tabs,
  };
}

export function workshopColours(image: HTMLImageElement, cut: SeededCut) {
  const { columns, rows, count } = cut.grid;
  const sample = document.createElement("canvas");
  sample.width = columns * 3;
  sample.height = rows * 3;
  const context = sample.getContext("2d")!;
  context.scale(sample.width / boardWidth, sample.height / boardHeight);
  context.fillStyle = "#fbf5e8";
  context.fillRect(0, 0, boardWidth, boardHeight);
  drawArt(context, image);
  const { data } = context.getImageData(0, 0, sample.width, sample.height);
  return pieceColours(data, columns, count);
}

export function workshopFilters(
  count: number,
  status: (piece: number) => readonly number[],
  shape: (piece: number) => ReturnType<typeof workshopShapes>,
) {
  const filters = Object.fromEntries(
    workshopCategories.map((key) => [key, new Set<number>()]),
  ) as Record<WorkshopCategory, Set<number>>;
  const pieces = Array.from({ length: count }, (_, piece) => piece);
  const shapes = pieces.map(shape);
  let matches = new Set<number>();
  function refresh() {
    matches = new Set(
      pieces.filter((piece) => {
        const states = status(piece);
        if (!states.length) return false;
        const values = {
          Edge: [shapes[piece].Edge],
          Shape: [shapes[piece].Shape],
          Status: states,
        };
        return workshopCategories.every(
          (key) =>
            !filters[key].size ||
            values[key].some((value) => filters[key].has(value)),
        );
      }),
    );
  }
  return { filters, matches: () => matches, refresh };
}
