const gridsByMode = [
  [
    "Playroom",
    [
      [2, 2],
      [3, 2],
      [4, 3],
      [5, 4],
      [6, 4],
    ],
  ],
  [
    "Studio",
    [
      [7, 5],
      [8, 6],
      [10, 7],
      [12, 9],
      [15, 10],
      [16, 12],
      [20, 15],
      [25, 20],
    ],
  ],
  [
    "Workshop",
    [
      [30, 25],
      [40, 25],
      [40, 30],
      [50, 30],
      [50, 40],
      [60, 50],
      [80, 50],
    ],
  ],
] as const;

export const gridPresets = gridsByMode.flatMap(([mode, sizes]) =>
  sizes.map(([columns, rows]) => ({
    id: `${columns}x${rows}`,
    count: columns * rows,
    columns,
    rows,
    mode,
  })),
);

export const tableModes = gridsByMode.map(([mode]) => mode);

export type GridPreset = (typeof gridPresets)[number];
export const defaultGrid = gridPresets[0];
const grids = new Map(gridPresets.map((grid) => [grid.id, grid]));
export const findGrid = (id: string) => grids.get(id);
