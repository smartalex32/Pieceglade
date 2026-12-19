import type { BoardRect } from "./navigator-state";
import type { GroupPoint, PieceGroup } from "./piece-groups";
import { boardHeight, boardWidth, units, type SeededCut } from "./seeded-cut";
import type { createTableGroups } from "./table-groups";

export type NavigatorWorkspace = {
  group: PieceGroup;
  pieces: { piece: number; x: number; y: number }[];
  bounds: BoardRect;
};

export function navigatorWorkspace(
  cut: SeededCut,
  groups: ReturnType<typeof createTableGroups>,
): NavigatorWorkspace[] {
  const width = boardWidth / cut.grid.columns;
  const height = boardHeight / cut.grid.rows;
  const tabs = Math.min(width, height) * 0.24;
  return groups.staged().map((group) => {
    const pieces = Array.from(groups.positions(group), ([piece, [x, y]]) => ({
      piece,
      x: x / units,
      y: y / units,
    }));
    const padX = (group.rotation % 2 ? height : width) / 2 + tabs;
    const padY = (group.rotation % 2 ? width : height) / 2 + tabs;
    const x = Math.min(...pieces.map((point) => point.x)) - padX;
    const y = Math.min(...pieces.map((point) => point.y)) - padY;
    return {
      group,
      pieces,
      bounds: {
        x,
        y,
        width: Math.max(...pieces.map((point) => point.x)) + padX - x,
        height: Math.max(...pieces.map((point) => point.y)) + padY - y,
      },
    };
  });
}

export function gatherWorkspace(
  cut: SeededCut,
  workspace: NavigatorWorkspace[],
  camera: BoardRect,
) {
  const moves = new Map<PieceGroup, GroupPoint>();
  const gap =
    Math.min(boardWidth / cut.grid.columns, boardHeight / cut.grid.rows) / 8;
  let count = 0;
  const strays = workspace.filter(({ pieces }) =>
    pieces.some(
      ({ x, y }) =>
        x < camera.x ||
        x > camera.x + camera.width ||
        y < camera.y ||
        y > camera.y + camera.height,
    ),
  );
  if (!strays.length) return { moves, count };
  const occupied = workspace
    .filter((entry) => !strays.includes(entry))
    .map(({ bounds }) => bounds);
  const widest = Math.max(...strays.map(({ bounds }) => bounds.width));
  const patchWidth = Math.max(widest, Math.min(boardWidth, camera.width));
  const left = Math.max(
    -boardWidth,
    Math.min(2 * boardWidth - patchWidth, camera.x),
  );
  const top = Math.max(-boardHeight, Math.min(boardHeight, camera.y + gap));
  let x = left;
  let y = top;
  let nextRow = top + gap;

  for (const { group, bounds } of strays) {
    // Pack whole groups beside the current board work, skipping occupied work.
    while (y + bounds.height <= 2 * boardHeight) {
      if (x + bounds.width > left + patchWidth + 0.001) {
        x = left;
        y = nextRow;
        nextRow += gap;
        continue;
      }
      const collision = occupied.find(
        (other) =>
          x < other.x + other.width + gap &&
          x + bounds.width + gap > other.x &&
          y < other.y + other.height + gap &&
          y + bounds.height + gap > other.y,
      );
      if (collision) {
        x = collision.x + collision.width + gap;
        nextRow = Math.max(nextRow, collision.y + collision.height + gap);
        continue;
      }
      break;
    }
    if (y + bounds.height > 2 * boardHeight) break;
    moves.set(group, [
      Math.round(group.position[0] + (x - bounds.x) * units),
      Math.round(group.position[1] + (y - bounds.y) * units),
    ]);
    count += group.members.length;
    x += bounds.width + gap;
    nextRow = Math.max(nextRow, y + bounds.height + gap);
  }

  return { moves, count };
}
