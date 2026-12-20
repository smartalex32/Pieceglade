import {
  overlapsSmallDrop,
  snapPercent,
  type SnapStrength,
} from "./piece-groups";
import { boardWidth, boardHeight } from "./seeded-cut";
export { boardWidth, boardHeight };
export const pieceWidth = boardWidth / 2;
export const pieceHeight = boardHeight / 2;
export const engineVersion = 1;

export const pieces = ["Top left", "Top right", "Bottom left", "Bottom right"];
export const home = (piece: number) => ({
  x: (piece % 2) * pieceWidth,
  y: Math.floor(piece / 2) * pieceHeight,
});

function edge(x: number, y: number, dx: number, dy: number, tab: number) {
  const point = (along: number, depth = 0) =>
    `${x + along * dx + Math.sign(dy) * depth * tab} ${y + along * dy - Math.sign(dx) * depth * tab}`;
  if (!tab) return `L ${point(1)}`;

  return `L ${point(0.42)} C ${point(0.49)} ${point(0.38, 70)} ${point(0.5, 70)}
    C ${point(0.62, 70)} ${point(0.51)} ${point(0.58)} L ${point(1)}`;
}

export function piecePath(piece: number) {
  const { x, y } = home(piece);
  const right = x + pieceWidth;
  const bottom = y + pieceHeight;
  return [
    `M ${x} ${y}`,
    edge(x, y, pieceWidth, 0, y ? -1 : 0),
    edge(right, y, 0, pieceHeight, x ? 0 : 1),
    edge(right, bottom, -pieceWidth, 0, y ? 0 : 1),
    edge(x, bottom, 0, -pieceHeight, x ? -1 : 0),
    "Z",
  ].join(" ");
}

export function fitsDrop(
  piece: number,
  x: number,
  y: number,
  snap: SnapStrength = "Gentle",
) {
  const target = home(piece);
  const tolerance = snapPercent[snap] / 100;
  const dx = x - (target.x + pieceWidth / 2);
  const dy = y - (target.y + pieceHeight / 2);
  return (
    (snap !== "Precise" &&
      overlapsSmallDrop(dx, dy, pieceWidth, pieceHeight)) ||
    (Math.abs(dx) <= pieceWidth * tolerance &&
      Math.abs(dy) <= pieceHeight * tolerance)
  );
}

export function place(
  placed: ReadonlySet<number>,
  piece: number,
  slot: number,
) {
  if (!pieces[piece] || piece !== slot || placed.has(piece)) return placed;
  return new Set([...placed, piece]);
}
