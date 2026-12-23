import type { GridPreset } from "./puzzle-grids.ts";

// Saved puzzles regenerate from their engine version, so neither may change:
// 2 is the classic tab, 3 is Hand-cut and used for every new seeded cut.
export const classicEngineVersion = 2;
export const handCutEngineVersion = 3;
export type SeededEngineVersion =
  typeof classicEngineVersion | typeof handCutEngineVersion;
export const isSeededEngine = (
  version: unknown,
): version is SeededEngineVersion =>
  version === classicEngineVersion || version === handCutEngineVersion;
export const boardWidth = 1200;
export const boardHeight = 900;
export const units = 1024;

export type SeededCutInputs = {
  engineVersion: SeededEngineVersion;
  artworkVersion: string;
  grid: string;
  seed: number;
};

export function hashText(value: string) {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index++) {
    hash = Math.imul(hash ^ value.charCodeAt(index), 16777619);
  }
  return hash >>> 0;
}

function mix(value: number) {
  value = Math.imul(value ^ (value >>> 16), 0x7feb352d);
  value = Math.imul(value ^ (value >>> 15), 0x846ca68b);
  return (value ^ (value >>> 16)) >>> 0;
}

export function createCut(grid: GridPreset, inputs: SeededCutInputs) {
  const { columns, rows } = grid;
  const x = boundaries(boardWidth, columns);
  const y = boundaries(boardHeight, rows);
  const shorter = Math.min(x[1], y[1]);
  const key = hashText(
    JSON.stringify([
      inputs.engineVersion,
      inputs.artworkVersion,
      inputs.grid,
      inputs.seed,
    ]),
  );
  const [minDepth, range] = grid.largerTabs ? [290, 71] : [160, 81];
  function edges(length: number, offset: number) {
    return Int32Array.from({ length }, (_, index) => {
      const value = mix(key ^ (offset + index));
      const depth = Math.floor(
        (shorter * (minDepth + ((value >>> 1) % range))) / 1000,
      );
      return value & 1 ? depth : -depth;
    });
  }
  const horizontal = edges(columns * (rows - 1), 0);
  const vertical = edges((columns - 1) * rows, horizontal.length);
  const { engineVersion } = inputs;
  return { grid, x, y, horizontal, vertical, engineVersion, key };
}

export type SeededCut = ReturnType<typeof createCut>;

export function tabPadding(grid: GridPreset, engineVersion: number) {
  // Hand-cut stands taller than the classic tab on the standard-tab grids.
  const standard = engineVersion === handCutEngineVersion ? 0.29 : 0.24;
  return (
    Math.min(boardWidth / grid.columns, boardHeight / grid.rows) *
    (grid.largerTabs ? 0.36 : standard)
  );
}

function boundaries(length: number, count: number) {
  return Int32Array.from({ length: count + 1 }, (_, index) =>
    Math.floor((length * units * index) / count),
  );
}

// Edges run left to right or top to bottom in storage. A piece traverses
// its perimeter clockwise, reversing the bottom and left edges.
export function pieceEdges(cut: SeededCut, piece: number) {
  const { columns, rows } = cut.grid;
  const column = piece % columns;
  const row = Math.floor(piece / columns);
  return [
    row ? cut.horizontal[(row - 1) * columns + column] : 0,
    column + 1 < columns ? cut.vertical[row * (columns - 1) + column] : 0,
    row + 1 < rows ? -cut.horizontal[row * columns + column] : 0,
    column ? -cut.vertical[row * (columns - 1) + column - 1] : 0,
  ];
}

export function cutDigest(cut: SeededCut) {
  let hash = 2166136261;
  for (const values of [cut.x, cut.y, cut.horizontal, cut.vertical]) {
    hash = Math.imul(hash ^ values.length, 16777619);
    for (const value of values) hash = Math.imul(hash ^ value, 16777619);
  }
  if (cut.engineVersion === handCutEngineVersion) {
    const edges = cut.horizontal.length + cut.vertical.length;
    for (let index = 0; index < edges; index++)
      for (const value of Object.values(edgeShape(cut.key, index)))
        hash = Math.imul(hash ^ value, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

export type Point = [number, number];

export function edgePoints(
  start: Point,
  end: Point,
  depth: number,
  largerTabs = false,
) {
  const [x, y] = start;
  const dx = end[0] - x;
  const dy = end[1] - y;
  const point = (along: number, offset = 0): Point => [
    x + Math.floor((dx * along) / 100) + Math.sign(dy) * offset,
    y + Math.floor((dy * along) / 100) - Math.sign(dx) * offset,
  ];
  if (largerTabs)
    return [
      start,
      point(36),
      point(22, depth),
      point(78, depth),
      point(64),
      end,
    ];
  return [start, point(41), point(30, depth), point(70, depth), point(59), end];
}

// Hand-cut variation per shared edge. Positions are thousandths of the shorter
// piece side; the sways are thousandths of the tab height.
export const handCutRanges = {
  centre: [-30, 30],
  lean: [-30, 30],
  head: [126, 150],
  neck: [60, 72],
  startSway: [-330, 130],
  endSway: [-330, 130],
} as const;

export type EdgeShape = Record<keyof typeof handCutRanges, number>;

function edgeShape(key: number, index: number): EdgeShape {
  const salt = mix(key ^ 0x48616e64);
  return Object.fromEntries(
    Object.entries(handCutRanges).map(([name, [min, max]], field) => [
      name,
      min + (mix(salt ^ (index * 8 + field)) % (max - min + 1)),
    ]),
  ) as EdgeShape;
}

// A line has two points and a cubic has four, both including their start.
export type Segment = Point[];

// A round knob on a pinched neck. Widths follow the shorter piece side, and
// tests hold walls to a tenth of it across these ranges. The handles beside
// each corner lie on the straight side, so corners stay exact. Integer units
// keep every browser in agreement.
export function handCutCurve(
  start: Point,
  end: Point,
  depth: number,
  shorter: number,
  largerTabs: boolean,
  shape: EdgeShape,
): Segment[] {
  const [x, y] = start;
  const dx = Math.sign(end[0] - x);
  const dy = Math.sign(end[1] - y);
  const length = Math.abs(end[0] - x + end[1] - y);
  // Larger tabs keep the classic bulge; taller ones would thin the walls.
  // Standard tabs are shallower, so lift them most of the way to that height.
  const height = largerTabs
    ? (depth * 750) / 1000
    : (Math.sign(depth) * shorter * 142 + depth * 450) / 1000;
  const part = (value: number, of = shorter) => Math.floor((of * value) / 1000);
  const point = (along: number, rise: number): Point => {
    const offset = Math.trunc((height * rise) / 1000);
    return [x + dx * along + dy * offset, y + dy * along - dx * offset];
  };
  const centre = Math.floor(length / 2) + part(shape.centre);
  const head = part(shape.head);
  const neck = part(shape.neck);
  const crown = centre + part(shape.lean);
  const handle = part(440, head);
  const left = centre - neck;
  const right = centre + neck;
  const leftNeck = point(left, 200);
  const leftCheek = point(crown - head, 700);
  const top = point(crown, 1000);
  const rightCheek = point(crown + head, 700);
  const rightNeck = point(right, 200);
  return [
    [
      start,
      point(part(160, length), 0),
      point(left - part(100), shape.startSway),
      leftNeck,
    ],
    [
      leftNeck,
      point(left - part(30), 450),
      point(crown - head, 480),
      leftCheek,
    ],
    [leftCheek, point(crown - head, 900), point(crown - handle, 1000), top],
    [top, point(crown + handle, 1000), point(crown + head, 900), rightCheek],
    [
      rightCheek,
      point(crown + head, 480),
      point(right + part(30), 450),
      rightNeck,
    ],
    [
      rightNeck,
      point(right + part(100), shape.endSway),
      point(length - part(160, length), 0),
      end,
    ],
  ];
}

// Grid line `line` crossed with cell `cell`, stored left to right or top to
// bottom. Both neighbours use these segments, so they always interlock.
export function gridEdge(
  cut: SeededCut,
  horizontal: boolean,
  line: number,
  cell: number,
): Segment[] {
  const { columns, rows } = cut.grid;
  const start: Point = horizontal
    ? [cut.x[cell], cut.y[line]]
    : [cut.x[line], cut.y[cell]];
  const end: Point = horizontal
    ? [cut.x[cell + 1], cut.y[line]]
    : [cut.x[line], cut.y[cell + 1]];
  if (line === 0 || line === (horizontal ? rows : columns))
    return [[start, end]];
  const index = horizontal
    ? (line - 1) * columns + cell
    : cell * (columns - 1) + line - 1;
  const depth = (horizontal ? cut.horizontal : cut.vertical)[index];
  if (cut.engineVersion === classicEngineVersion) {
    const points = edgePoints(start, end, depth, cut.grid.largerTabs);
    return [points.slice(0, 2), points.slice(1, 5), points.slice(4)];
  }
  return handCutCurve(
    start,
    end,
    depth,
    Math.min(cut.x[1], cut.y[1]),
    cut.grid.largerTabs ?? false,
    edgeShape(cut.key, horizontal ? index : cut.horizontal.length + index),
  );
}

export const reversed = (segments: Segment[]) =>
  segments.map((segment) => [...segment].reverse()).reverse();

// The four sides of a piece, clockwise from its top-left corner.
export function pieceSides(cut: SeededCut, piece: number) {
  const { columns } = cut.grid;
  const column = piece % columns;
  const row = Math.floor(piece / columns);
  return [
    gridEdge(cut, true, row, column),
    gridEdge(cut, false, column + 1, row),
    reversed(gridEdge(cut, true, row + 1, column)),
    reversed(gridEdge(cut, false, column, row)),
  ];
}

export function pieceBounds(cut: SeededCut, piece: number) {
  const column = piece % cut.grid.columns;
  const row = Math.floor(piece / cut.grid.columns);
  return {
    left: cut.x[column],
    top: cut.y[row],
    right: cut.x[column + 1],
    bottom: cut.y[row + 1],
  };
}
