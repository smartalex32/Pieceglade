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
] as const;

const workshopSizes = [
  [
    [30, 25],
    [30, 25],
  ],
  [
    [40, 25],
    [36, 28],
  ],
  [
    [40, 30],
    [40, 30],
  ],
  [
    [50, 30],
    [45, 34],
  ],
  [
    [50, 40],
    [50, 40],
  ],
  [
    [60, 50],
    [63, 48],
  ],
  [
    [80, 50],
    [73, 55],
  ],
] as const;

type TableMode = "Playroom" | "Studio" | "Workshop";

export type GridPreset = {
  id: string;
  count: number;
  columns: number;
  rows: number;
  mode: TableMode;
  largerTabs?: true;
};

function preset(
  mode: TableMode,
  [columns, rows]: readonly [number, number],
): GridPreset {
  return {
    id: `${columns}x${rows}`,
    count: columns * rows,
    columns,
    rows,
    mode,
  };
}

const legacyWorkshopGrids = workshopSizes.map(([size]) =>
  preset("Workshop", size),
);
const workshopGrids = workshopSizes.map(([, size]): GridPreset => {
  const grid = preset("Workshop", size);
  // Keep geometry changes tied to grid IDs so saved cuts regenerate unchanged.
  return { ...grid, id: `${grid.id}-tabs`, largerTabs: true };
});

export const gridPresets = [
  ...gridsByMode.flatMap(([mode, sizes]) =>
    sizes.map((size) => preset(mode, size)),
  ),
  ...workshopGrids,
];
export const tableModes = ["Playroom", "Studio", "Workshop"] as const;
export const defaultGrid = gridPresets[0];
const grids = new Map(
  [...gridPresets, ...legacyWorkshopGrids].map((grid) => [grid.id, grid]),
);
export const recordedPieceCounts = [
  ...new Set([...grids.values()].map(({ count }) => count)),
].sort((a, b) => a - b);
export const findGrid = (id: string) => grids.get(id);

export function currentGrid(grid: GridPreset) {
  const index = legacyWorkshopGrids.indexOf(grid);
  return index < 0 ? grid : workshopGrids[index];
}

export function suggestedGrid(count?: number) {
  const grid = [...gridPresets, ...legacyWorkshopGrids].find(
    (item) => item.count === count,
  );
  return grid && currentGrid(grid);
}
