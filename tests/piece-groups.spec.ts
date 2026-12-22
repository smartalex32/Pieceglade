import assert from "node:assert/strict";
import { expect, test } from "@playwright/test";
import {
  createGroupOperations,
  groupProgress,
  type GroupPoint,
  type PieceGroup,
} from "../src/piece-groups";
import {
  defaultGrid,
  findGrid,
  gridPresets,
  type GridPreset,
} from "../src/puzzle-grids";
import { createCut, pieceBounds } from "../src/seeded-cut";

test.beforeEach(({}, info) => {
  test.skip(info.project.name !== "desktop", "Pure Node group operations");
});

const strengths = [
  ["Gentle", 40],
  ["Normal", 25],
  ["Precise", 12],
] as const;

function cutFor(grid: GridPreset, seed = 7315) {
  return createCut(grid, {
    grid: grid.id,
    artworkVersion: "dino-valley-1",
    engineVersion: 2,
    seed,
  });
}

function cell(cut: ReturnType<typeof cutFor>, piece: number) {
  const { left, right, top, bottom } = pieceBounds(cut, piece);
  return {
    center: [
      Math.floor((left + right) / 2),
      Math.floor((top + bottom) / 2),
    ] as const,
    size: Math.min(right - left, bottom - top),
  };
}

test("every preset uses exact cut offsets and inclusive snap thresholds", () => {
  for (const grid of gridPresets) {
    const cut = cutFor(grid);
    const ops = createGroupOperations(cut, true);
    // Test a horizontal and vertical seam from both ends of the grid.
    for (const [moving, stationary] of [
      [1, 0],
      [grid.columns, 0],
      [grid.count - 2, grid.count - 1],
      [grid.count - 1 - grid.columns, grid.count - 1],
    ]) {
      const from = cell(cut, moving);
      const to = cell(cut, stationary);
      const pivot = ops.singleton(stationary, to.center)!;
      let rotatedPivot = pivot;
      let rotatedFrom = ops.singleton(moving, from.center)!;
      let [dx, dy] = [
        from.center[0] - to.center[0],
        from.center[1] - to.center[1],
      ];
      for (let rotation = 0; rotation < 4; rotation++) {
        for (const [snap, percent] of strengths) {
          const radius = Math.floor(
            (Math.min(from.size, to.size) * percent) / 100,
          );
          const exact: GroupPoint = [to.center[0] + dx, to.center[1] + dy];
          const atBoundary = ops.move(rotatedFrom, moving, [
            exact[0] + radius,
            exact[1],
          ])!;
          const beyond = ops.move(rotatedFrom, moving, [
            exact[0] + radius + 1,
            exact[1],
          ])!;
          const diagonal = ops.move(rotatedFrom, moving, [
            exact[0] + radius,
            exact[1] + radius,
          ])!;
          const label = `${grid.id} ${moving}→${stationary}, rotation ${rotation}, ${snap}`;
          const merged = ops.join(
            atBoundary,
            moving,
            rotatedPivot,
            stationary,
            snap,
          );
          expect(merged, label).not.toBeNull();
          expect(ops.memberPosition(merged!, moving), label).toEqual(exact);
          expect(ops.memberPosition(merged!, stationary), label).toEqual(
            to.center,
          );
          expect(
            ops.join(beyond, moving, rotatedPivot, stationary, snap),
            label,
          ).toBeNull();
          expect(
            ops.join(diagonal, moving, rotatedPivot, stationary, snap),
            label,
          ).toBeNull();
          expect(
            ops.join(
              atBoundary,
              moving,
              ops.turn(rotatedPivot, stationary, 1)!,
              stationary,
              snap,
            ),
            label,
          ).toBeNull();

          const boardRadius = Math.floor((from.size * percent) / 100);
          const boardBoundary = ops.move(rotatedFrom, moving, [
            from.center[0],
            from.center[1] - boardRadius,
          ])!;
          const outsideBoardSnap = ops.move(rotatedFrom, moving, [
            from.center[0],
            from.center[1] - boardRadius - 1,
          ])!;
          const boardPlacement = ops.placeBySnap(boardBoundary, moving, snap);
          if (rotation === 0)
            expect(boardPlacement?.position, label).toEqual(from.center);
          else expect(boardPlacement, label).toBeNull();
          expect(
            ops.placeBySnap(outsideBoardSnap, moving, snap),
            label,
          ).toBeNull();
          expect(
            ops.placeAtCell(outsideBoardSnap, moving, moving)?.position ?? null,
            label,
          ).toEqual(rotation === 0 ? from.center : null);
          expect(
            ops.placeAtCell(boardBoundary, moving, stationary),
            label,
          ).toBeNull();
        }
        rotatedPivot = ops.turn(rotatedPivot, stationary, 1)!;
        rotatedFrom = ops.turn(rotatedFrom, moving, 1)!;
        [dx, dy] = [-dy, dx];
      }
    }
    expect(ops.neighbours(grid.columns - 1)).not.toContain(grid.columns);
  }
});

test("generated joins agree with an independent adjacency and distance check", () => {
  let seed = 7315;
  function sample(limit: number) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor((seed / 2 ** 32) * limit);
  }

  for (const grid of gridPresets) {
    const cut = cutFor(grid, sample(2 ** 32));
    const ops = createGroupOperations(cut, true);
    const pairs = [
      [grid.columns + 1, 0], // Diagonal.
      [grid.columns - 1, grid.columns], // Consecutive IDs across rows.
    ];
    if (grid.columns > 2) pairs.push([2, 0]);
    for (let index = 0; index < 12; index++) {
      const stationary = sample(grid.count);
      const neighbour =
        stationary % grid.columns === 0 ? stationary + 1 : stationary - 1;
      pairs.push([neighbour, stationary], [sample(grid.count), stationary]);
    }

    for (const [moving, stationary] of pairs) {
      const rowDelta =
        Math.floor(moving / grid.columns) -
        Math.floor(stationary / grid.columns);
      const columnDelta = (moving % grid.columns) - (stationary % grid.columns);
      const adjacent = Math.abs(rowDelta) + Math.abs(columnDelta) === 1;
      const from = cell(cut, moving);
      const to = cell(cut, stationary);
      const size = Math.min(from.size, to.size);
      let mover = ops.singleton(moving, from.center)!;
      let pivot = ops.singleton(stationary, to.center)!;
      let dx = from.center[0] - to.center[0];
      let dy = from.center[1] - to.center[1];

      for (let rotation = 0; rotation < 4; rotation++) {
        for (const [snap, percent] of strengths) {
          const radius = (size * percent) / 100;
          const r = Math.floor(radius);
          const offsets = [
            [0, 0],
            [-r, 0],
            [0, r],
            [0, -r],
            [-r - 1, 0],
            [0, r + 1],
            [0, -r - 1],
            [Math.floor(radius * 0.8), -Math.floor(radius * 0.5)],
            [sample(2 * r + 3) - r - 1, sample(2 * r + 3) - r - 1],
          ];
          for (const [x, y] of offsets) {
            const movingGroup = ops.move(mover, moving, [
              to.center[0] + dx + x,
              to.center[1] + dy + y,
            ])!;
            const withinRadius = Math.hypot(x, y) <= radius;
            const label = `${grid.id} ${moving}→${stationary}, ${rotation}, ${snap}, ${x},${y}`;
            assert.equal(
              ops.join(movingGroup, moving, pivot, stationary, snap) !== null,
              adjacent && withinRadius,
              label,
            );
          }
          const aligned = ops.move(mover, moving, [
            to.center[0] + dx,
            to.center[1] + dy,
          ])!;
          for (const steps of [1, 2, -1] as const) {
            assert.equal(
              ops.join(
                ops.turn(aligned, moving, steps)!,
                moving,
                pivot,
                stationary,
                snap,
              ),
              null,
            );
          }
        }
        mover = ops.turn(mover, moving, 1)!;
        pivot = ops.turn(pivot, stationary, 1)!;
        [dx, dy] = [-dy, dx];
      }
    }
  }
});

test("joining two groups preserves the stationary transform and supports turning about a non-anchor", () => {
  const cut = cutFor(defaultGrid);
  const ops = createGroupOperations(cut, true);
  const singles = Array.from({ length: 4 }, (_, piece) =>
    ops.singleton(piece, cell(cut, piece).center)!,
  );
  const top = ops.join(singles[0], 0, singles[1], 1, "Precise")!;
  const bottom = ops.join(singles[3], 3, singles[2], 2, "Precise")!;
  const stationary = ops.move(bottom, 3, [-500_000, 7])!;
  const target = ops.memberPosition(stationary, 3)!;
  const separation = cell(cut, 3).center[1] - cell(cut, 1).center[1];
  const moving = ops.move(top, 1, [target[0] + 1, target[1] - separation])!;
  const merged = ops.join(moving, 1, stationary, 3, "Precise")!;
  expect(merged.members).toEqual([0, 1, 2, 3]);
  for (const member of stationary.members) {
    expect(ops.memberPosition(merged, member)).toEqual(
      ops.memberPosition(stationary, member),
    );
  }
  expect(ops.join(moving, 1, merged, 3, "Gentle")).toBeNull();
  // An overlapping group is rejected even at the exact relative transform.
  expect(ops.join(merged, 1, stationary, 3, "Gentle")).toBeNull();
  expect(groupProgress([merged])).toEqual({ connected: 4, placed: 0 });
  expect(groupProgress([singles[0]])).toEqual({ connected: 0, placed: 0 });
  expect(ops.move(merged, 4, [0, 0])).toBeNull();
  expect(ops.move(merged, 0, [0.5, 0])).toBeNull();
  expect(ops.move(merged, 0, [Number.MAX_SAFE_INTEGER, 0])).toBeNull();

  const quarter = ops.turn(merged, 3, 1)!;
  const [x, y] = ops.memberPosition(merged, 0)!;
  expect(ops.memberPosition(quarter, 0)).toEqual([
    target[0] - (y - target[1]),
    target[1] + (x - target[0]),
  ]);
  expect(ops.memberPosition(quarter, 3)).toEqual(target);
  expect(ops.turn(quarter, 3, -1)).toEqual(merged);
  const half = ops.turn(merged, 3, 2)!;
  expect(ops.memberPosition(half, 0)).toEqual([
    2 * target[0] - x,
    2 * target[1] - y,
  ]);
  expect(ops.turn(quarter, 3, 1)).toEqual(half);
  expect(ops.turn(half, 3, 2)).toEqual(merged);
  expect(createGroupOperations(cut).turn(merged, 3, 1)).toBeNull();

  const near = ops.move(merged, 3, [
    cell(cut, 3).center[0] + Math.floor(cell(cut, 3).size / 3),
    cell(cut, 3).center[1],
  ])!;
  expect(ops.placeBySnap(near, 3, "Normal")).toBeNull();
  const placed = ops.placeBySnap(near, 3, "Gentle")!;
  expect(placed).toEqual(ops.placeAtCell(merged, 3, 3));
  for (const member of placed.members)
    expect(ops.memberPosition(placed, member)).toEqual(
      cell(cut, member).center,
    );
  expect(ops.join(top, 1, placed, 3, "Gentle")).toBeNull();
  const locked = ops.setLocked(placed, true)!;
  expect(groupProgress([locked])).toEqual({ connected: 0, placed: 4 });
  expect(ops.move(locked, 3, [0, 0])).toBeNull();
  expect(ops.turn(placed, 3, 1)).toBeNull();
  expect(ops.move(ops.setLocked(locked, false)!, 3, target)).toEqual(merged);
});

test("versioned layouts round-trip rotated groups at 4,000 pieces and reject invalid layouts", () => {
  const cut = cutFor(findGrid("80x50")!);
  const ops = createGroupOperations(cut, true);
  const members = Array.from(
    { length: cut.grid.count - 2 },
    (_, index) => index,
  );
  const large = {
    members,
    position: [-12_345, 67_890],
    rotation: 3,
    status: "unplaced",
  } as const satisfies PieceGroup;
  const last = cut.grid.count - 1;
  const single = ops.singleton(last, cell(cut, last).center)!;
  const placed = ops.placeAtCell(single, last, last)!;
  const locked = ops.setLocked(placed, true)!;
  const layout = { version: 1, groups: [large, locked] };
  const serialized = JSON.stringify(layout);
  const restored = ops.readLayout(JSON.parse(serialized))!;
  expect(JSON.stringify(restored)).toBe(serialized);
  expect(groupProgress(restored.groups)).toEqual({
    connected: 3998,
    placed: 1,
  });
  const turned = ops.turn(restored.groups[0], 3997, 2)!;
  expect(ops.memberPosition(turned, 3997)).toEqual(
    ops.memberPosition(large, 3997),
  );
  expect(ops.turn(turned, 3997, 2)).toEqual(large);
  const penultimate = last - 1;
  const placedLarge = ops.placeAtCell(ops.turn(large, 3997, 1)!, 3997, 3997)!;
  const penultimateGroup = ops.placeAtCell(
    ops.singleton(penultimate, [0, 0])!,
    penultimate,
    penultimate,
  )!;
  expect(groupProgress([placedLarge, penultimateGroup, locked])).toEqual({
    connected: 0,
    placed: 4000,
  });

  expect(createGroupOperations(cut).readLayout(layout)).toBeNull();
  expect(ops.readLayout({ version: 1, groups: [] })).toEqual({
    version: 1,
    groups: [],
  });
  for (const invalid of [
    null,
    { ...layout, version: 2 },
    { ...layout, groups: [locked, large] },
    { ...layout, groups: [large, large] },
    { ...layout, groups: [large, { ...single, members: [3997, 3998] }] },
    ...[
      { members: [0, 2] },
      { members: [79, 80] },
      { members: [1, 0] },
      { members: [0, 0] },
      { members: [4000] },
      { members: [] },
      { members: [0, , 2] },
      { position: [0, Infinity] },
      { position: [1.5, 0] },
      { position: [Number.MAX_SAFE_INTEGER, 0] },
      { rotation: 4 },
      { status: "placed" },
      { status: "locked", rotation: 0 },
      { status: "unknown" },
    ].map((patch) => ({ ...layout, groups: [{ ...large, ...patch }] })),
  ]) {
    expect(ops.readLayout(invalid)).toBeNull();
  }
});

test("small loose-piece drops accept substantial overlap while Precise keeps its tolerance", () => {
  const grid = gridPresets.find(({ count }) => count === 48)!;
  const cut = cutFor(grid);
  const ops = createGroupOperations(cut);
  const piece = 0;
  const { left, right, top, bottom } = pieceBounds(cut, piece);
  const drop = (x: number, y: number) =>
    ops.singleton(piece, [
      Math.floor((left + right) / 2 + x * (right - left)),
      Math.floor((top + bottom) / 2 + y * (bottom - top)),
    ])!;
  // About 62% overlap along one axis and 61% along both.
  for (const group of [drop(0.38, 0), drop(0.22, 0.22)]) {
    expect(ops.placeBySnap(group, piece, "Normal")).toBeNull();
    expect(ops.placeBySnap(group, piece, "Normal", true)).not.toBeNull();
    expect(ops.placeBySnap(group, piece, "Precise", true)).toBeNull();
  }
  expect(ops.placeBySnap(drop(0.6, 0), piece, "Normal", true)).toBeNull();
});
