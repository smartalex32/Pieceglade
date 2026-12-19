import type { PieceGroup } from "./piece-groups";

type GroupShape = readonly [
  anchor: number,
  position: PieceGroup["position"],
  rotation: PieceGroup["rotation"],
  status: PieceGroup["status"],
];

export type Sides<T> = readonly [before: T, after: T];
export type Side = 0 | 1;

export type GroupDelta = readonly [
  shapes: readonly Sides<GroupShape | null>[],
  membership: readonly (readonly [piece: number, from: number, to: number])[],
];

const shelf = -1;
const anchor = (group: PieceGroup) => group.members[0];

function shape(group: PieceGroup): GroupShape {
  return [anchor(group), group.position, group.rotation, group.status];
}

function sameShape(a: GroupShape, b: GroupShape) {
  return (
    a[0] === b[0] &&
    a[1][0] === b[1][0] &&
    a[1][1] === b[1][1] &&
    a[2] === b[2] &&
    a[3] === b[3]
  );
}

export function groupDelta(
  before: readonly PieceGroup[],
  after: readonly PieceGroup[],
  count: number,
): GroupDelta {
  if (before === after || (!before.length && !after.length)) return [[], []];

  function ownerOf(groups: readonly PieceGroup[]) {
    const owners = Array<number>(count).fill(shelf);
    groups.forEach((group, index) => {
      for (const piece of group.members) owners[piece] = index;
    });
    return owners;
  }

  const from = ownerOf(before);
  const to = ownerOf(after);
  const overlaps = before.map(() => new Map<number, number>());
  for (let piece = 0; piece < count; piece++) {
    if (from[piece] === shelf || to[piece] === shelf) continue;
    const row = overlaps[from[piece]];
    row.set(to[piece], (row.get(to[piece]) ?? 0) + 1);
  }

  // Pair the largest overlaps first. A binary merge keeps the larger
  // group's members implicit even if the smaller group supplied the anchor.
  const candidates = overlaps.flatMap((row, left) =>
    Array.from(row, ([right, size]) => ({ left, right, size })),
  );
  candidates.sort(
    (a, b) => b.size - a.size || a.left - b.left || a.right - b.right,
  );
  const leftSlots = before.map(() => shelf);
  const rightSlots = after.map(() => shelf);
  const shapes: Sides<GroupShape | null>[] = [];
  for (const { left, right } of candidates) {
    if (leftSlots[left] !== shelf || rightSlots[right] !== shelf) continue;
    leftSlots[left] = rightSlots[right] = shapes.length;
    shapes.push([shape(before[left]), shape(after[right])]);
  }
  before.forEach((group, index) => {
    if (leftSlots[index] !== shelf) return;
    leftSlots[index] = shapes.length;
    shapes.push([shape(group), null]);
  });
  after.forEach((group, index) => {
    if (rightSlots[index] !== shelf) return;
    rightSlots[index] = shapes.length;
    shapes.push([null, shape(group)]);
  });

  const touched = new Set<number>();
  for (let piece = 0; piece < count; piece++) {
    const left = leftSlots[from[piece]] ?? shelf;
    const right = rightSlots[to[piece]] ?? shelf;
    if (left === right) continue;
    touched.add(left);
    touched.add(right);
  }

  const changed: typeof shapes = [];
  const remap = new Map([[shelf, shelf]]);
  shapes.forEach(([left, right], slot) => {
    if (left && right && sameShape(left, right) && !touched.has(slot)) return;
    remap.set(slot, changed.length);
    changed.push([left, right]);
  });
  const membership: GroupDelta[1][number][] = [];
  for (let piece = 0; piece < count; piece++) {
    const left = leftSlots[from[piece]] ?? shelf;
    const right = rightSlots[to[piece]] ?? shelf;
    if (left !== right)
      membership.push([piece, remap.get(left)!, remap.get(right)!]);
  }
  return [changed, membership];
}

export function applyGroupDelta(
  groups: readonly PieceGroup[],
  [shapes, membership]: GroupDelta,
  source: Side,
): readonly PieceGroup[] | null {
  if (!shapes.length) return groups;
  const target = source === 0 ? 1 : 0;
  const byAnchor = new Map(groups.map((group) => [anchor(group), group]));
  const removed = shapes.map(() => new Set<number>());
  const added = shapes.map(() => [] as number[]);
  for (const [piece, left, right] of membership) {
    const [from, to] = source === 0 ? [left, right] : [right, left];
    if (from !== shelf) removed[from].add(piece);
    if (to !== shelf) added[to].push(piece);
  }

  const changed: PieceGroup[] = [];
  for (const [slot, pair] of shapes.entries()) {
    const from = pair[source];
    const to = pair[target];
    const group = from && byAnchor.get(from[0]);
    if (from && (!group || !sameShape(shape(group), from))) return null;
    if (from) byAnchor.delete(from[0]);

    const original = group ? group.members : [];
    const leaving = removed[slot];
    const arriving = added[slot];
    let members = original;
    if (leaving.size || arriving.length) {
      const nextMembers: number[] = [];
      let insert = 0;
      let removedCount = 0;
      for (const piece of original) {
        if (leaving.has(piece)) {
          removedCount++;
          continue;
        }
        while (arriving[insert] < piece) nextMembers.push(arriving[insert++]);
        if (arriving[insert] === piece) return null;
        nextMembers.push(piece);
      }
      if (removedCount !== leaving.size) return null;
      for (; insert < arriving.length; insert++)
        nextMembers.push(arriving[insert]);
      members = nextMembers;
    }
    if (!to) {
      if (members.length) return null;
      continue;
    }
    const [nextAnchor, position, rotation, status] = to;
    if (members[0] !== nextAnchor) return null;
    changed.push({ members, position, rotation, status });
  }
  for (const group of changed) {
    if (byAnchor.has(anchor(group))) return null;
    byAnchor.set(anchor(group), group);
  }
  return Array.from(byAnchor.values()).sort((a, b) => anchor(a) - anchor(b));
}
