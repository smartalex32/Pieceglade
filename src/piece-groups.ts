import { pieceBounds, type SeededCut } from "./seeded-cut";

export type GroupPoint = readonly [number, number];
export type GroupRotation = 0 | 1 | 2 | 3;
export type SnapStrength = "Gentle" | "Normal" | "Precise";

export type PieceGroup = Readonly<{
  // Sorted row-major piece IDs. The first member is the anchor.
  members: readonly number[];
  // World position of the anchor in cut units, or [tray order, 0].
  // The solved pivot is the cell centre rounded down on each axis.
  position: GroupPoint;
  rotation: GroupRotation;
  status: "unplaced" | "placed" | "locked" | "tray";
}>;

// Groups are sorted by anchor and never share members. Omitted pieces
// are independent and can still be in the shelf permutation.
// The snapshot can omit this whole field to retain its legacy checksum.
export type GroupLayout = Readonly<{
  version: 1;
  groups: readonly PieceGroup[];
}>;

export function overlapsSmallDrop(
  dx: number,
  dy: number,
  width: number,
  height: number,
) {
  const overlapX = Math.max(0, 1 - Math.abs(dx) / width);
  const overlapY = Math.max(0, 1 - Math.abs(dy) / height);
  return overlapX * overlapY >= 0.6;
}

export const snapPercent = { Gentle: 40, Normal: 25, Precise: 12 } as const;

function add([x, y]: GroupPoint, [dx, dy]: GroupPoint): GroupPoint {
  return [x + dx, y + dy];
}

function difference([x, y]: GroupPoint, [dx, dy]: GroupPoint): GroupPoint {
  return [x - dx, y - dy];
}

function rotate([x, y]: GroupPoint, rotation: GroupRotation): GroupPoint {
  switch (rotation) {
    case 0:
      return [x, y];
    case 1:
      return [-y, x];
    case 2:
      return [-x, -y];
    case 3:
      return [y, -x];
  }
}

function isPoint(value: unknown): value is GroupPoint {
  return (
    Array.isArray(value) &&
    value.length === 2 &&
    Number.isSafeInteger(value[0]) &&
    Number.isSafeInteger(value[1])
  );
}

function makeGroup(
  members: readonly number[],
  [x, y]: GroupPoint,
  rotation: GroupRotation,
  status: PieceGroup["status"],
): PieceGroup {
  return { members, position: [x + 0, y + 0], rotation, status };
}

// Operations accept groups created here or restored through readLayout.
export function createGroupOperations(cut: SeededCut, turning = false) {
  const { columns, count } = cut.grid;

  function isPiece(piece: unknown): piece is number {
    return (
      typeof piece === "number" &&
      Number.isInteger(piece) &&
      piece >= 0 &&
      piece < count
    );
  }

  function neighbours(piece: number) {
    if (!isPiece(piece)) return [];
    const column = piece % columns;
    const adjacent: number[] = [];
    if (piece >= columns) adjacent.push(piece - columns);
    if (column > 0) adjacent.push(piece - 1);
    if (column < columns - 1) adjacent.push(piece + 1);
    if (piece + columns < count) adjacent.push(piece + columns);
    return adjacent;
  }

  // Array indices match row-major IDs from the immutable cut.
  const cells = Array.from({ length: count }, (_, piece) => {
    const { left, top, right, bottom } = pieceBounds(cut, piece);
    const center: GroupPoint = [
      Math.floor((left + right) / 2),
      Math.floor((top + bottom) / 2),
    ];
    return {
      center,
      width: right - left,
      height: bottom - top,
      size: Math.min(right - left, bottom - top),
    };
  });

  function offset(anchor: number, member: number, rotation: GroupRotation) {
    return rotate(
      difference(cells[member].center, cells[anchor].center),
      rotation,
    );
  }

  function memberPosition(
    group: PieceGroup,
    member: number,
  ): GroupPoint | null {
    if (!group.members.includes(member)) return null;
    return add(
      group.position,
      offset(group.members[0], member, group.rotation),
    );
  }

  function* memberPositions(group: PieceGroup) {
    for (const member of group.members) {
      yield [
        member,
        add(group.position, offset(group.members[0], member, group.rotation)),
      ] as const;
    }
  }

  function validPosition(group: PieceGroup) {
    return group.members.every((member) =>
      isPoint(
        add(group.position, offset(group.members[0], member, group.rotation)),
      ),
    );
  }

  function singleton(member: number, position: GroupPoint): PieceGroup | null {
    if (!isPiece(member) || !isPoint(position)) return null;
    return makeGroup([member + 0], position, 0, "unplaced");
  }

  function atMember(
    group: PieceGroup,
    member: number,
    position: GroupPoint,
    rotation: GroupRotation,
  ) {
    if (!group.members.includes(member) || !isPoint(position)) return null;
    const anchor = difference(
      position,
      offset(group.members[0], member, rotation),
    );
    const next = makeGroup(group.members, anchor, rotation, "unplaced");
    return isPoint(anchor) && validPosition(next) ? next : null;
  }

  // Callers gate lifting unlocked placed groups according to the table mode.
  function move(group: PieceGroup, member: number, position: GroupPoint) {
    return group.status === "locked"
      ? null
      : atMember(group, member, position, group.rotation);
  }

  function turn(group: PieceGroup, member: number, steps: -1 | 1 | 2) {
    if (!turning || group.status !== "unplaced") return null;
    if (steps !== -1 && steps !== 1 && steps !== 2) return null;
    const pivot = memberPosition(group, member);
    if (!pivot) return null;
    const rotation = ((group.rotation + steps + 4) % 4) as GroupRotation;
    return atMember(group, member, pivot, rotation);
  }

  function turnAroundCentre(group: PieceGroup, steps: -1 | 1 | 2) {
    if (!turning || isPlaced(group)) return null;
    const rotation = ((group.rotation + steps + 4) % 4) as GroupRotation;
    if (group.status === "tray") return { ...group, rotation };
    let x = 0;
    let y = 0;
    for (const [, point] of memberPositions(group)) {
      x += point[0] - group.position[0];
      y += point[1] - group.position[1];
    }
    const centre: GroupPoint = [
      x / group.members.length,
      y / group.members.length,
    ];
    const nextCentre = rotate(centre, ((steps + 4) % 4) as GroupRotation);
    return atMember(
      group,
      group.members[0],
      [
        group.position[0] + Math.round(centre[0]) - Math.round(nextCentre[0]),
        group.position[1] + Math.round(centre[1]) - Math.round(nextCentre[1]),
      ],
      rotation,
    );
  }

  function split(group: PieceGroup, member: number) {
    const remaining = new Set(group.members);
    remaining.delete(member);
    const clusters: PieceGroup[] = [];
    const positions = new Map(memberPositions(group));
    for (const anchor of remaining) {
      remaining.delete(anchor);
      const cluster = [anchor];
      for (let index = 0; index < cluster.length; index++)
        for (const next of neighbours(cluster[index]))
          if (remaining.delete(next)) cluster.push(next);
      cluster.sort((a, b) => a - b);
      clusters.push(
        makeGroup(
          cluster,
          group.status === "tray" ? group.position : positions.get(anchor)!,
          group.rotation,
          group.status === "placed" && cluster.length === 1
            ? "unplaced"
            : group.status,
        ),
      );
    }
    return clusters;
  }

  function withinSnap(error: GroupPoint, size: number, snap: SnapStrength) {
    const [dx, dy] = error;
    const radius = size * snapPercent[snap];
    // Compare the exact percentage without rounding the radius. Bound each
    // component before squaring so distant drops cannot overflow the comparison.
    if (Math.abs(dx) * 100 > radius || Math.abs(dy) * 100 > radius)
      return false;
    return (dx * dx + dy * dy) * 10_000 <= radius * radius;
  }

  function join(
    moving: PieceGroup,
    movingMember: number,
    stationary: PieceGroup,
    stationaryMember: number,
    snap: SnapStrength,
  ): PieceGroup | null {
    if (
      moving.status !== "unplaced" ||
      stationary.status !== "unplaced" ||
      moving.rotation !== stationary.rotation ||
      !neighbours(stationaryMember).includes(movingMember)
    )
      return null;
    const from = memberPosition(moving, movingMember);
    const to = memberPosition(stationary, stationaryMember);
    if (!from || !to) return null;
    const error = difference(
      difference(from, to),
      offset(stationaryMember, movingMember, stationary.rotation),
    );
    const size = Math.min(
      cells[movingMember].size,
      cells[stationaryMember].size,
    );
    if (!withinSnap(error, size, snap)) return null;

    const members = [...moving.members, ...stationary.members].sort(
      (a, b) => a - b,
    );
    if (members.some((member, index) => member === members[index - 1]))
      return null;

    const position = add(
      stationary.position,
      offset(stationary.members[0], members[0], stationary.rotation),
    );
    const merged = makeGroup(
      members,
      position,
      stationary.rotation,
      "unplaced",
    );
    return isPoint(position) && validPosition(merged) ? merged : null;
  }

  function placed(group: PieceGroup) {
    return makeGroup(
      group.members,
      cells[group.members[0]].center,
      0,
      "placed",
    );
  }

  function canPlace(group: PieceGroup) {
    return !isPlaced(group) && group.rotation === 0;
  }

  function placeBySnap(
    group: PieceGroup,
    member: number,
    snap: SnapStrength,
    forgivingDrop = false,
  ) {
    if (!canPlace(group)) return null;
    const position = memberPosition(group, member);
    if (!position) return null;
    const { center, size, width, height } = cells[member];
    const error = difference(position, center);
    return (forgivingDrop &&
      snap !== "Precise" &&
      overlapsSmallDrop(...error, width, height)) ||
      withinSnap(error, size, snap)
      ? placed(group)
      : null;
  }

  // Pass the row-major cell resolved from the player's board action.
  // Explicit cell placement does not use the group's current position.
  // At rotation zero every other member then fits its own cell by construction.
  function placeAtCell(group: PieceGroup, member: number, cell: number) {
    return canPlace(group) && member === cell && group.members.includes(member)
      ? placed(group)
      : null;
  }

  function setLocked(group: PieceGroup, locked: boolean) {
    if (!isPlaced(group)) return null;
    return makeGroup(
      group.members,
      group.position,
      0,
      locked ? "locked" : "placed",
    );
  }

  function isConnected(members: readonly number[]) {
    const remaining = new Set(members.slice(1));
    const queue = [members[0]];
    for (let index = 0; index < queue.length && remaining.size; index++) {
      for (const neighbour of neighbours(queue[index])) {
        if (remaining.delete(neighbour)) queue.push(neighbour);
      }
    }
    return remaining.size === 0;
  }

  function readLayout(value: unknown): GroupLayout | null {
    if (!value || typeof value !== "object") return null;
    const { version, groups } = value as Partial<GroupLayout>;
    if (version !== 1 || !Array.isArray(groups) || groups.length > count)
      return null;
    const seen = new Set<number>();
    const restored: PieceGroup[] = [];
    let previousAnchor = -1;
    for (const entry of groups) {
      if (!entry || typeof entry !== "object") return null;
      const { members, position, rotation, status } =
        entry as Partial<PieceGroup>;
      if (
        !Array.isArray(members) ||
        !members.length ||
        members.length > count - seen.size ||
        !isPoint(position) ||
        (rotation !== 0 &&
          rotation !== 1 &&
          rotation !== 2 &&
          rotation !== 3) ||
        (!turning && rotation !== 0) ||
        (status !== "unplaced" &&
          status !== "placed" &&
          status !== "locked" &&
          status !== "tray")
      )
        return null;

      let previous = -1;
      for (const member of members) {
        if (!isPiece(member) || member <= previous || seen.has(member))
          return null;
        seen.add(member);
        previous = member;
      }
      const anchor = members[0];
      if (anchor <= previousAnchor || !isConnected(members)) return null;
      previousAnchor = anchor;
      const group = makeGroup(
        members.map((member) => member + 0),
        position,
        rotation || 0,
        status,
      );
      if (!validPosition(group)) return null;
      if (
        isPlaced(group) &&
        (rotation !== 0 ||
          difference(position, cells[anchor].center).some(Boolean))
      )
        return null;
      restored.push(group);
    }
    return { version: 1, groups: restored };
  }

  return {
    neighbours,
    singleton,
    memberPosition,
    memberPositions,
    move,
    turn,
    turnAroundCentre,
    split,
    join,
    placeBySnap,
    placeAtCell,
    setLocked,
    readLayout,
  };
}

export function isPlaced(group: PieceGroup) {
  return group.status === "placed" || group.status === "locked";
}

export function groupProgress(groups: readonly PieceGroup[]) {
  let connected = 0;
  let placed = 0;
  for (const group of groups) {
    const { members } = group;
    if (isPlaced(group)) placed += members.length;
    else if (members.length > 1) connected += members.length;
  }
  return { connected, placed };
}
