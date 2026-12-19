import {
  areaContains,
  validSortingAreas,
  type SortingArea,
} from "./sorting-areas";
import {
  createGroupOperations,
  isPlaced,
  type GroupLayout,
  type GroupPoint,
  type GroupRotation,
  type PieceGroup,
  type SnapStrength,
} from "./piece-groups";
import type { GridPreset } from "./puzzle-grids";
import {
  boardHeight,
  boardWidth,
  createCut,
  units,
  type SeededCutInputs,
} from "./seeded-cut";

export const snapStrengths = ["Gentle", "Normal", "Precise"] as const;

export type AttemptLayout = GroupLayout & {
  readonly areas?: readonly SortingArea[];
  readonly turning: boolean;
  readonly snap: SnapStrength;
  readonly shelfTurns: readonly (readonly [number, GroupRotation])[];
};

export function defaultSnap(grid: Pick<GridPreset, "mode">): SnapStrength {
  return grid.mode === "Playroom" ? "Gentle" : "Normal";
}

export function emptyLayout(
  turning: boolean,
  snap: SnapStrength,
): AttemptLayout {
  return { version: 1, turning, snap, groups: [], shelfTurns: [] };
}

export function openingRotation(seed: number, piece: number): GroupRotation {
  const mixed = Math.imul(seed ^ Math.imul(piece + 1, 0x9e3779b1), 0x85ebca6b);
  return ((mixed ^ (mixed >>> 16)) & 3) as GroupRotation;
}

export function layoutPayload(layout: AttemptLayout) {
  return [
    layout.version,
    layout.turning,
    layout.snap,
    layout.shelfTurns,
    layout.groups.map(({ members, position, rotation, status }) => [
      members,
      position,
      rotation,
      status,
    ]),
    ...(layout.areas?.length ? [layout.areas] : []),
  ];
}

export function validAttemptLayout(
  value: unknown,
  cut: SeededCutInputs,
  grid: GridPreset,
  placed: readonly number[],
  mode = grid.mode,
): value is AttemptLayout {
  if (!value || typeof value !== "object") return false;
  const layout = value as AttemptLayout;
  if (
    Object.keys(layout).length !== (layout.areas === undefined ? 5 : 6) ||
    layout.version !== 1 ||
    typeof layout.turning !== "boolean" ||
    !snapStrengths.includes(layout.snap) ||
    !Array.isArray(layout.groups) ||
    !Array.isArray(layout.shelfTurns) ||
    layout.shelfTurns.length > grid.count ||
    (!layout.turning && layout.shelfTurns.length)
  )
    return false;

  if (layout.groups.some((group) => !group || Object.keys(group).length !== 4))
    return false;
  const groups = layout.groups.length
    ? createGroupOperations(createCut(grid, cut), layout.turning).readLayout(
        layout,
      )?.groups
    : [];
  if (!groups) return false;
  if (layout.areas !== undefined) {
    if (mode !== "Workshop" || !validSortingAreas(layout.areas, grid.count))
      return false;
    const anchors = new Map(
      groups
        .filter((group) => group.status === "unplaced")
        .map((group) => [group.members[0], group.position]),
    );
    if (
      layout.areas.some((area) =>
        area.anchors.some((anchor) => {
          const position = anchors.get(anchor);
          return !position || !areaContains(area, position);
        }),
      )
    )
      return false;
  }
  const onBoard = new Set(placed);
  const staged = new Set<number>();
  for (const group of groups) {
    if (
      group.status === "tray" &&
      (group.position[1] !== 0 || mode !== "Workshop")
    )
      return false;
    if (group.status === "unplaced" && !validWorkspaceGroup(group))
      return false;
    if (
      group.status === "locked" &&
      grid.mode === "Playroom" &&
      mode === "Playroom"
    )
      return false;
    for (const member of group.members) {
      if (!isPlaced(group)) staged.add(member);
      else if (!onBoard.delete(member)) return false;
    }
  }
  if (onBoard.size) return false;
  const seenPlaced = new Set(placed);
  let previous = -1;
  for (const entry of layout.shelfTurns) {
    if (!Array.isArray(entry) || entry.length !== 2) return false;
    const [piece, rotation] = entry;
    if (
      !Number.isInteger(piece) ||
      piece <= previous ||
      piece >= grid.count ||
      staged.has(piece) ||
      seenPlaced.has(piece) ||
      (rotation !== 0 && rotation !== 1 && rotation !== 2 && rotation !== 3) ||
      rotation === openingRotation(cut.seed, piece)
    )
      return false;
    previous = piece;
  }
  return true;
}

// The visible workspace can expand around a group as it turns. Bound the
// anchor so corrupted saves and repeated moves cannot grow it without limit.
export function clampWorkspaceAnchor([x, y]: GroupPoint): GroupPoint {
  return [
    Math.max(-boardWidth * units, Math.min(2 * boardWidth * units, x)),
    Math.max(-boardHeight * units, Math.min(2 * boardHeight * units, y)),
  ];
}

export function validWorkspaceGroup(group: PieceGroup) {
  const [x, y] = clampWorkspaceAnchor(group.position);
  return x === group.position[0] && y === group.position[1];
}
