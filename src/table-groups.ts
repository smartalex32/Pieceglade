import {
  defaultSnap,
  emptyLayout,
  openingRotation,
  validWorkspaceGroup,
} from "./attempt-layout";
import { isEdge } from "./studio-tools";
import type { TableAttempt } from "./guest-save";
import {
  createGroupOperations,
  type GroupPoint,
  type PieceGroup,
  type GroupRotation,
  type SnapStrength,
} from "./piece-groups";
import {
  pieceBounds,
  type SeededCut,
  type seededEngineVersion,
} from "./seeded-cut";

export type SeededAttempt = Extract<
  TableAttempt,
  { engineVersion: typeof seededEngineVersion }
>;

export function createTableGroups(
  cut: SeededCut,
  initial: SeededAttempt,
  effectiveSnap?: () => SnapStrength,
  advanced = false,
) {
  let attempt = initial;
  const turning = attempt.layout?.turning ?? false;
  let members = new Map<number, PieceGroup>();
  let shelfTurns = new Map<number, GroupRotation>();
  let placed = new Set<number>();
  let operations: ReturnType<typeof createGroupOperations> | undefined;
  const ops = () => (operations ??= createGroupOperations(cut, turning));

  function update(next: SeededAttempt) {
    attempt = next;
    placed = new Set(next.placed);
    members = new Map();
    shelfTurns = new Map(next.layout?.shelfTurns);
    for (const group of next.layout?.groups ?? []) {
      for (const piece of group.members) members.set(piece, group);
    }
  }
  update(initial);

  const onShelf = (piece: number) => !placed.has(piece) && !members.has(piece);
  const savedSnap = () => attempt.layout?.snap ?? defaultSnap(cut.grid);
  const snap = effectiveSnap ?? savedSnap;
  const shelfRotation = (piece: number) =>
    turning
      ? (shelfTurns.get(piece) ?? openingRotation(attempt.seed, piece))
      : 0;
  const rotation = (piece: number) =>
    members.get(piece)?.rotation ?? shelfRotation(piece);

  function center(piece: number): GroupPoint {
    const { left, top, right, bottom } = pieceBounds(cut, piece);
    return [Math.floor((left + right) / 2), Math.floor((top + bottom) / 2)];
  }

  function extend() {
    if (attempt.layout) return attempt.layout;
    return {
      ...emptyLayout(turning, savedSnap()),
      groups: [...placed]
        .sort((a, b) => a - b)
        .map((piece) =>
          ops().placeAtCell(
            ops().singleton(piece, center(piece))!,
            piece,
            piece,
          )!,
        ),
    };
  }

  function changeGroup(
    group: PieceGroup,
    moving = members.get(group.members[0]),
    stationary?: PieceGroup,
  ) {
    const layout = extend();
    const removed = new Set([
      moving?.members[0],
      stationary?.members[0],
      group.members[0],
    ]);
    const groups = [
      ...layout.groups.filter((entry) => !removed.has(entry.members[0])),
      group,
    ].sort((a, b) => a.members[0] - b.members[0]);
    const nextPlaced =
      group.status === "unplaced"
        ? moving && moving.status !== "unplaced"
          ? attempt.placed.filter((piece) => !moving.members.includes(piece))
          : attempt.placed
        : placed.has(group.members[0])
          ? attempt.placed
          : [...attempt.placed, ...group.members];
    return {
      ...attempt,
      placed: nextPlaced,
      layout: {
        ...layout,
        groups,
        shelfTurns: layout.shelfTurns.filter(
          ([piece]) => !group.members.includes(piece),
        ),
      },
    };
  }

  // All input methods drop the chosen member at the supplied work position.
  function dropOnWorkArea(piece: number, point: GroupPoint) {
    const existing = placed.has(piece)
      ? placedGroup(piece)
      : members.get(piece);
    if (placed.has(piece) && !advanced) return;
    const source = existing ?? {
      ...ops().singleton(piece, point)!,
      rotation: shelfRotation(piece),
    };
    const moving = ops().move(source, piece, point);
    if (!moving || !validWorkspaceGroup(moving)) return;
    for (const member of moving.members) {
      for (const neighbour of ops().neighbours(member)) {
        const stationary = members.get(neighbour);
        if (!stationary || stationary === existing) continue;
        const joined = ops().join(
          moving,
          member,
          stationary,
          neighbour,
          snap(),
        );
        if (joined && validWorkspaceGroup(joined))
          return {
            attempt: changeGroup(joined, existing, stationary),
            connected: joined.members.length,
          };
      }
    }
    return { attempt: changeGroup(moving, existing), connected: 0 };
  }

  function relocate(moves: ReadonlyMap<PieceGroup, GroupPoint>) {
    if (!moves.size) return;
    const layout = extend();
    const groups = [];
    for (const group of layout.groups) {
      const point = moves.get(group);
      if (!point) groups.push(group);
      else {
        const moved = ops().move(group, group.members[0], point);
        if (!moved || !validWorkspaceGroup(moved)) return;
        groups.push(moved);
      }
    }
    return { ...attempt, layout: { ...layout, groups } };
  }

  function turn(piece: number, steps: -1 | 1 | 2) {
    if (!turning || placed.has(piece)) return;
    const group = members.get(piece);
    if (group) {
      const turned = ops().turn(group, piece, steps);
      if (turned && validWorkspaceGroup(turned)) return changeGroup(turned);
      return;
    }
    const layout = extend();
    const turns = new Map(shelfTurns);
    const next = ((shelfRotation(piece) + steps + 4) % 4) as GroupRotation;
    if (next === openingRotation(attempt.seed, piece)) turns.delete(piece);
    else turns.set(piece, next);
    return {
      ...attempt,
      layout: { ...layout, shelfTurns: [...turns].sort(([a], [b]) => a - b) },
    };
  }

  function fit(piece: number, target: number | GroupPoint) {
    if (placed.has(piece) || rotation(piece)) return;
    const onBoard = typeof target === "number";
    if (onBoard && target !== piece) return;
    // An old tap-to-place attempt stays on its positional save path.
    if (!advanced && !attempt.layout && onBoard) {
      return { ...attempt, placed: [...attempt.placed, piece] };
    }
    if (!advanced && !attempt.layout && !onBoard) {
      const source = ops().singleton(piece, target);
      if (!source || !ops().placeBySnap(source, piece, snap())) return;
      return { ...attempt, placed: [...attempt.placed, piece] };
    }
    const source = members.get(piece) ?? ops().singleton(piece, center(piece))!;
    if (!onBoard) {
      const moved = ops().move(source, piece, target);
      const fitted = moved && ops().placeBySnap(moved, piece, snap());
      if (fitted) return changeGroup(fitted);
      return;
    }
    const fitted = ops().placeAtCell(source, piece, target);
    if (fitted) return changeGroup(fitted);
  }

  function placedGroup(piece: number) {
    return (
      members.get(piece) ??
      ops().placeAtCell(ops().singleton(piece, center(piece))!, piece, piece)!
    );
  }

  const frame = attempt.order.filter((piece) =>
    isEdge(piece, cut.grid.columns, cut.grid.rows),
  );
  const frameMembers = new Set(frame);

  function place(piece: number, target: number | GroupPoint) {
    const next = fit(piece, target);
    if (
      !next ||
      !advanced ||
      !next.layout ||
      frame.every((id) => placed.has(id))
    )
      return next;
    const nextPlaced = new Set(next.placed);
    if (!frame.every((id) => nextPlaced.has(id))) return next;

    // The rim is connected. Whole placed groups touching it stay intact.
    const groups = next.layout.groups.filter(
      (group) =>
        group.status === "unplaced" ||
        !group.members.some((id) => frameMembers.has(id)),
    );
    const members = next.layout.groups
      .filter(
        (group) =>
          group.status !== "unplaced" &&
          group.members.some((id) => frameMembers.has(id)),
      )
      .flatMap((group) => group.members)
      .sort((a, b) => a - b);
    groups.push({
      members,
      position: center(members[0]),
      rotation: 0,
      status: "locked",
    });
    groups.sort((a, b) => a.members[0] - b.members[0]);
    return { ...next, layout: { ...next.layout, groups } };
  }

  function lock(piece: number) {
    if (!placed.has(piece)) return;
    const group = placedGroup(piece);
    return changeGroup(ops().setLocked(group, group.status !== "locked")!);
  }

  return {
    update,
    onShelf,
    rotation,
    center,
    snap,
    turning,
    turn,
    dropOnWorkArea,
    relocate,
    place,
    lock,
    placedGroup,
    frameLocked: () =>
      frame.every((piece) => members.get(piece)?.status === "locked"),
    group: (piece: number) => members.get(piece),
    position: (group: PieceGroup, piece: number) =>
      ops().memberPosition(group, piece)!,
    positions: (group: PieceGroup) => ops().memberPositions(group),
    staged: () =>
      attempt.layout?.groups.filter((group) => group.status === "unplaced") ??
      [],
    setSnap: (snap: SnapStrength): SeededAttempt => ({
      ...attempt,
      layout: { ...extend(), snap },
    }),
  };
}
