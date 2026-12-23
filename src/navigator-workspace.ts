import type { BoardRect } from "./navigator-state";
import type { GroupPoint, PieceGroup } from "./piece-groups";
import {
  tabPadding,
  boardHeight,
  boardWidth,
  units,
  type SeededCut,
} from "./seeded-cut";
import type { createTableGroups } from "./table-groups";

type WorkspacePiece = {
  piece: number;
  x: number;
  y: number;
  halfWidth: number;
  halfHeight: number;
};

export function offScreen(piece: WorkspacePiece, camera: BoardRect) {
  return (
    piece.x + piece.halfWidth < camera.x ||
    piece.x - piece.halfWidth > camera.x + camera.width ||
    piece.y + piece.halfHeight < camera.y ||
    piece.y - piece.halfHeight > camera.y + camera.height
  );
}

export type NavigatorWorkspace = {
  group: PieceGroup;
  pieces: WorkspacePiece[];
  bounds: BoardRect;
};

export function navigatorWorkspace(
  cut: SeededCut,
  groups: Pick<ReturnType<typeof createTableGroups>, "positions" | "staged">,
  entries = groups.staged(),
): NavigatorWorkspace[] {
  const width = boardWidth / cut.grid.columns;
  const height = boardHeight / cut.grid.rows;
  const tabs = tabPadding(cut.grid, cut.engineVersion);
  return entries.map((group) => {
    const padX = (group.rotation % 2 ? height : width) / 2 + tabs;
    const padY = (group.rotation % 2 ? width : height) / 2 + tabs;
    const pieces = Array.from(groups.positions(group), ([piece, [x, y]]) => ({
      piece,
      x: x / units,
      y: y / units,
      halfWidth: padX,
      halfHeight: padY,
    }));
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
  selected?: ReadonlySet<PieceGroup>,
  reserved: readonly BoardRect[] = [],
) {
  const moves = new Map<PieceGroup, GroupPoint>();
  const gap =
    Math.min(boardWidth / cut.grid.columns, boardHeight / cut.grid.rows) / 8;
  const strays = workspace.filter(({ group, pieces }) =>
    selected
      ? selected.has(group)
      : pieces.some((piece) => offScreen(piece, camera)),
  );
  const straySet = new Set(strays);
  const occupied = [
    ...reserved,
    ...workspace
      .filter((entry) => !straySet.has(entry))
      .map(({ bounds }) => bounds),
  ];
  let count = 0;
  const widest = Math.max(0, ...strays.map(({ bounds }) => bounds.width));
  const patchWidth = Math.max(widest, Math.min(boardWidth, camera.width));
  const left = Math.max(
    -boardWidth,
    Math.min(2 * boardWidth - patchWidth, camera.x),
  );
  const top = Math.max(-boardHeight, Math.min(boardHeight, camera.y + gap));

  function pack(
    entries: NavigatorWorkspace[],
    left: number,
    right: number,
    top: number,
  ) {
    const remaining: NavigatorWorkspace[] = [];
    const filled: BoardRect[] = [];
    let x = left;
    let y = top;
    let nextRow = top + gap;
    for (const entry of entries) {
      const { group, bounds } = entry;
      if (
        bounds.width > right - left + 0.001 ||
        bounds.height > 2 * boardHeight - top
      ) {
        remaining.push(entry);
        continue;
      }
      while (y + bounds.height <= 2 * boardHeight) {
        if (x + bounds.width > right + 0.001) {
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
        const moved = { ...bounds, x, y };
        filled.push(moved);
        moves.set(group, [
          Math.round(group.position[0] + (x - bounds.x) * units),
          Math.round(group.position[1] + (y - bounds.y) * units),
        ]);
        count += group.members.length;
        x += bounds.width + gap;
        nextRow = Math.max(nextRow, y + bounds.height + gap);
        break;
      }
      if (!moves.has(group)) remaining.push(entry);
    }
    occupied.push(...filled);
    return { remaining, filled };
  }

  const nearby = pack(strays, left, left + patchWidth, top);
  const fallback = pack(
    nearby.remaining,
    -boardWidth,
    2 * boardWidth,
    -boardHeight,
  );
  const bounds = [...nearby.filled, ...fallback.filled];
  const x = Math.min(...bounds.map((item) => item.x));
  const y = Math.min(...bounds.map((item) => item.y));
  const area = bounds.length
    ? {
        x,
        y,
        width: Math.max(...bounds.map((item) => item.x + item.width)) - x,
        height: Math.max(...bounds.map((item) => item.y + item.height)) - y,
      }
    : undefined;
  return {
    moves,
    count,
    area,
    remaining: fallback.remaining.reduce(
      (total, { group }) => total + group.members.length,
      0,
    ),
  };
}
