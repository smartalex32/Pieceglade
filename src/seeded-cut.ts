import type { GridPreset } from "./puzzle-grids.ts";

export const seededEngineVersion = 2;
export const boardWidth = 1200;
export const boardHeight = 900;
export const units = 1024;

export type SeededCutInputs = {
  engineVersion: typeof seededEngineVersion;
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
  return { grid, x, y, horizontal, vertical };
}

export type SeededCut = ReturnType<typeof createCut>;

export function tabPadding(grid: GridPreset) {
  return (
    Math.min(boardWidth / grid.columns, boardHeight / grid.rows) *
    (grid.largerTabs ? 0.36 : 0.24)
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
