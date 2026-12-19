import { drawArt } from "./cut-canvas";
import {
  boardHeight,
  boardWidth,
  pieceEdges,
  type SeededCut,
} from "./seeded-cut";
import type { TablePoint } from "./table-gesture";

const palette = [
  { label: "Deep blue", glyph: "◆", color: "#31568d", rgb: [49, 86, 141] },
  { label: "Sky blue", glyph: "≋", color: "#65c6e4", rgb: [101, 198, 228] },
  { label: "Leaf green", glyph: "▥", color: "#67a858", rgb: [103, 168, 88] },
  { label: "Sand", glyph: "⠿", color: "#e9d5ac", rgb: [233, 213, 172] },
  { label: "Golden yellow", glyph: "✹", color: "#fac447", rgb: [250, 196, 71] },
  { label: "Coral orange", glyph: "▲", color: "#ec8453", rgb: [236, 132, 83] },
  { label: "Rose pink", glyph: "✿", color: "#cf677e", rgb: [207, 103, 126] },
  { label: "Slate", glyph: "✚", color: "#53515d", rgb: [83, 81, 93] },
] as const;

export const workshopOptions = {
  Colour: palette.map(({ label, glyph, color }) => ({ label, glyph, color })),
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
  ].map((label, index) => ({
    label,
    glyph: ["□", "⊔", "↔", "⌞", "⊞", "✚"][index],
  })),
  Status: ["Loose", "In a group", "In an area", "Placed"].map((label) => ({
    label,
    glyph: "",
  })),
};

export type WorkshopCategory = keyof typeof workshopOptions;
export const workshopCategories = Object.keys(
  workshopOptions,
) as WorkshopCategory[];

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
  return Array.from({ length: count }, (_, piece) => {
    const start =
      3 * (Math.floor(piece / columns) * sample.width + (piece % columns));
    const votes = palette.map(() => 0);
    for (let row = 0; row < 3; row++) {
      for (let column = 0; column < 3; column++) {
        const at = 4 * (start + row * sample.width + column);
        let closest = 0;
        let best = Infinity;
        palette.forEach(({ rgb: [r, g, b] }, index) => {
          const distance =
            2 * (data[at] - r) ** 2 +
            4 * (data[at + 1] - g) ** 2 +
            3 * (data[at + 2] - b) ** 2;
          if (distance >= best) return;
          best = distance;
          closest = index;
        });
        votes[closest]++;
      }
    }
    return votes.indexOf(Math.max(...votes));
  });
}

export function insideLoop({ x, y }: TablePoint, loop: readonly TablePoint[]) {
  let inside = false;
  for (let i = 0, previous = loop.length - 1; i < loop.length; previous = i++) {
    const a = loop[i];
    const b = loop[previous];
    if (
      a.y > y !== b.y > y &&
      x < a.x + ((b.x - a.x) * (y - a.y)) / (b.y - a.y)
    )
      inside = !inside;
  }
  return inside;
}

export function workshopSelection(
  count: number,
  members: (piece: number) => readonly number[],
  status: (piece: number) => readonly number[],
  shape: (piece: number) => ReturnType<typeof workshopShapes>,
) {
  const selected = new Set<number>();
  const filters = Object.fromEntries(
    workshopCategories.map((key) => [key, new Set<number>()]),
  ) as Record<WorkshopCategory, Set<number>>;
  const pieces = Array.from({ length: count }, (_, piece) => piece);
  const shapes = pieces.map(shape);
  let colours: number[] = [];
  let matches = new Set<number>();
  function refresh() {
    matches = new Set(
      pieces.filter((piece) => {
        const states = status(piece);
        if (!filters.Status.size && states.includes(3)) return false;
        const values = {
          Colour: [colours[piece]],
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
  function choose(pieces: Iterable<number>, add: boolean) {
    if (!add) selected.clear();
    for (const piece of pieces) {
      if (selected.has(piece)) continue;
      for (const member of members(piece)) selected.add(member);
    }
  }
  return {
    filters,
    selected,
    matches: () => matches,
    refresh,
    setColours(values: number[]) {
      colours = values;
      refresh();
    },
    choose,
    toggle(piece: number, add: boolean) {
      if (!add) choose([piece], false);
      else if (selected.has(piece)) {
        for (const member of members(piece)) selected.delete(member);
      } else choose([piece], true);
    },
    reconcile() {
      choose([...selected], false);
      refresh();
    },
  };
}
