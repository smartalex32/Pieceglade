import assert from "node:assert/strict";
import { test } from "@playwright/test";
import {
  attemptHistoryLimit,
  readAttemptHistory,
  recordAttemptMove,
  stepAttemptHistory,
  type AttemptHistory,
} from "../src/attempt-history";
import {
  emptyLayout,
  openingRotation,
  validAttemptLayout,
} from "../src/attempt-layout";
import {
  createGroupOperations,
  groupProgress,
  type GroupRotation,
  type PieceGroup,
} from "../src/piece-groups";
import type { TableAttempt } from "../src/guest-save";
import { findGrid } from "../src/puzzle-grids";
import { boardWidth, createCut, hashText, units } from "../src/seeded-cut";
import { createTableGroups, type SeededAttempt } from "../src/table-groups";

test.beforeEach(({}, info) => {
  test.skip(info.project.name !== "desktop", "Pure Node history operations");
});

function fresh(gridId = "7x5", turning = true): SeededAttempt {
  const grid = findGrid(gridId)!;
  return {
    id: "one",
    artwork: "dino-valley-1",
    artworkVersion: "dino-valley-1",
    engineVersion: 2,
    grid: grid.id,
    seed: 7315,
    placed: [],
    order: Array.from({ length: grid.count }, (_, index) => index),
    layout: emptyLayout(turning, "Normal"),
  };
}

function record(before: TableAttempt, after: TableAttempt, history?: unknown) {
  const result = recordAttemptMove(before, after, history);
  assert.equal(result.kind, "recorded");
  return result.history;
}

function step<T extends TableAttempt>(
  attempt: T,
  history: unknown,
  direction: "undo" | "redo",
) {
  const result = stepAttemptHistory(attempt, history, direction);
  assert.equal(result.kind, "applied");
  return result;
}

function restored(history: AttemptHistory): unknown {
  return JSON.parse(JSON.stringify(history));
}

test("a generated action stream agrees with a full snapshot oracle through reloads and branches", () => {
  let attempt = fresh();
  let history: AttemptHistory | undefined;
  let snapshots = [structuredClone(attempt)];
  let pointer = 0;
  let random = 90210;
  const sample = (limit: number) => {
    random = (Math.imul(random, 1664525) + 1013904223) >>> 0;
    return Math.floor((random * limit) / 2 ** 32);
  };

  const grid = findGrid(attempt.grid)!;
  const cut = createCut(grid, attempt);
  const ops = createGroupOperations(cut, true);
  const center = createTableGroups(cut, attempt).center;
  const single = (piece: number) => ops.singleton(piece, center(piece))!;
  const joined = ops.join(single(0), 0, single(1), 1, "Normal")!;
  const positioned = (action: number) => {
    const moved = ops.move(joined, 1, [
      12000 + sample(1200),
      21000 + sample(1700),
    ])!;
    return ops.turn(moved, 1, action % 2 === 0 ? 1 : 2)!;
  };
  const lockable = (piece: number, locked: boolean) =>
    ops.setLocked(ops.placeAtCell(single(piece), piece, piece)!, locked)!;

  for (let action = 0; action < 850; action++) {
    // Start with enough edits to force eviction. Then mix writes, undo and redo.
    const choice = action < 245 ? 0 : sample(8);
    if (choice < 4) {
      const addPair = action % 3 !== 0;
      const addSingle = action % 2 === 0;
      const placed = [...(addPair ? [8, 9] : []), ...(addSingle ? [4] : [])];
      const groups: PieceGroup[] = [
        ...(action % 5 === 0
          ? [single(0), ops.move(single(1), 1, [-9000, sample(990)])!]
          : [positioned(action)]),
        ...(addSingle ? [lockable(4, action % 4 === 0)] : []),
      ];
      if (addPair) {
        const pair = ops.join(single(8), 8, single(9), 9, "Normal")!;
        groups.push(ops.placeAtCell(pair, 8, 8)!);
      }
      const piece = 16 + sample(10);
      const turn = ((openingRotation(attempt.seed, piece) + 1 + sample(3)) %
        4) as GroupRotation;
      const next: SeededAttempt = {
        ...attempt,
        placed,
        layout: { ...attempt.layout!, groups, shelfTurns: [[piece, turn]] },
      };
      history = record(attempt, next, history);
      snapshots = [
        ...snapshots.slice(0, pointer + 1),
        structuredClone(next),
      ].slice(-201);
      pointer = snapshots.length - 1;
      attempt = next;
    } else {
      const direction = choice < 7 ? "undo" : "redo";
      const next = pointer + (direction === "undo" ? -1 : 1);
      const result = stepAttemptHistory(attempt, history, direction);
      if (next < 0 || next >= snapshots.length) {
        assert.equal(result.kind, "unavailable");
      } else {
        assert.equal(result.kind, "applied");
        pointer = next;
        attempt = result.attempt;
        history = result.history;
      }
    }

    if (action % 23 === 0) {
      attempt = JSON.parse(JSON.stringify(attempt)) as SeededAttempt;
      history = readAttemptHistory(attempt, restored(history!))!;
      assert.ok(history);
    }
    assert.deepEqual(attempt, snapshots[pointer]);
    assert.deepEqual(
      groupProgress(attempt.layout!.groups),
      groupProgress(snapshots[pointer].layout!.groups),
    );
    assert.equal(history!.cursor, pointer);
    assert.equal(history!.moves.length, snapshots.length - 1);
    if (action === 244)
      assert.equal(history!.moves.length, attemptHistoryLimit);
  }

  const first = snapshots[0];
  for (let remaining = pointer; remaining > 0; remaining--) {
    ({ attempt, history } = step(attempt, history, "undo"));
  }
  assert.deepEqual(attempt, first);
  assert.equal(
    stepAttemptHistory(attempt, history, "undo").kind,
    "unavailable",
  );
  for (let index = 1; index < snapshots.length; index++) {
    ({ attempt, history } = step(attempt, history, "redo"));
    assert.deepEqual(attempt, snapshots[index]);
  }
  assert.equal(
    stepAttemptHistory(attempt, history, "redo").kind,
    "unavailable",
  );
});

test("only Forgiving snap accepts the wider small-puzzle overlap", () => {
  const base = fresh("7x5", false);
  const cut = createCut(findGrid(base.grid)!, base);
  const normal = createTableGroups(cut, base, () => "Normal", true);
  const forgiving = createTableGroups(cut, base, () => "Gentle");
  const [x, y] = normal.center(0);
  const width = cut.x[1] - cut.x[0];
  const target = [x + Math.round(width * 0.38), y] as const;
  assert.equal(normal.place(0, target, true), undefined);
  assert.deepEqual(forgiving.place(0, target, true)?.placed, [0]);
});

for (const gridId of ["4x3", "7x5", "30x25", "80x50"]) {
  test(`${gridId} board drags snap with 60% coverage`, () => {
    const base = fresh(gridId, false);
    const grid = findGrid(gridId)!;
    const playroom = grid.mode === "Playroom";
    const cut = createCut(grid, base);
    const table = createTableGroups(
      cut,
      base,
      () => (playroom ? "Gentle" : "Normal"),
      !playroom,
      playroom,
      true,
    );
    const [x, y] = table.center(0);
    const width = cut.x[1] - cut.x[0];
    const height = cut.y[1] - cut.y[0];
    const near = [
      x + Math.round(width * 0.2),
      y + Math.round(height * 0.24),
    ] as const;
    const miss = [x + Math.round(width * 0.41), y] as const;
    assert.deepEqual(table.dropOnBoard(0, near, true)?.attempt.placed, [0]);
    const loose = table.dropOnBoard(0, miss, true);
    if (playroom) {
      assert.equal(loose, undefined);
    } else {
      assert.equal(loose?.finalized, false);
      const [nextX, nextY] = table.center(1);
      const offset = (boardWidth * units) / 3;
      table.update(table.dropOnBoard(0, [x + offset, y], true)!.attempt);
      const joined = table.dropOnBoard(1, [nextX + offset, nextY], true)!;
      assert.equal(joined.connected, 2);
      table.update(joined.attempt);
      assert.deepEqual(
        table.dropOnBoard(0, near, true)?.attempt.placed,
        [0, 1],
      );
    }
  });
}

test("legacy placement survives materialization and old snap or order edits", () => {
  const base = fresh("7x5", false);
  delete base.layout;
  const cut = createCut(findGrid(base.grid)!, base);
  const actions = createTableGroups(cut, base);
  assert.equal(actions.place(3, 5), undefined);
  const first = actions.place(3, 3)!;
  const history = record(base, first);
  const legacyUndo = step(first, history, "undo");
  assert.equal(legacyUndo.attempt.layout, undefined);
  assert.deepEqual(legacyUndo.attempt.placed, []);
  assert.deepEqual(
    step(legacyUndo.attempt, legacyUndo.history, "redo").attempt,
    first,
  );

  actions.update(first);
  const materializedMove = actions.dropOnWorkArea(0, [1234, 5678])!.attempt;
  const materialized = {
    ...first,
    layout: {
      ...materializedMove.layout!,
      groups: materializedMove.layout!.groups.filter(
        (group) => group.status === "placed",
      ),
      snap: "Gentle" as const,
    },
  };
  const settingOnly = recordAttemptMove(first, materialized, restored(history));
  assert.equal(settingOnly.kind, "unchanged");
  assert.deepEqual(settingOnly.history, history);

  const withMove = record(first, materializedMove, history);
  const current = {
    ...materializedMove,
    order: [...materializedMove.order].reverse(),
    layout: { ...materializedMove.layout!, snap: "Precise" as const },
    appearance: "Classic",
    sound: false,
    selection: [5],
    camera: { x: 3 },
  };
  const undoneMove = step(current, restored(withMove), "undo");
  assert.deepEqual(undoneMove.attempt, {
    ...current,
    layout: { ...materialized.layout!, snap: "Precise" },
  });
  const undonePlacement = step(undoneMove.attempt, undoneMove.history, "undo");
  assert.deepEqual(undonePlacement.attempt, {
    ...current,
    placed: [],
    layout: emptyLayout(false, "Precise"),
  });
  const redonePlacement = step(
    undonePlacement.attempt,
    undonePlacement.history,
    "redo",
  );
  assert.deepEqual(
    step(redonePlacement.attempt, redonePlacement.history, "redo").attempt,
    current,
  );
});

test("completion seals history and invalid candidates leave the stored board and redo intact", () => {
  const guest: TableAttempt = {
    id: "guest",
    artwork: "dino-valley-1",
    grid: "2x2",
    engineVersion: 1,
    order: [3, 1, 0, 2],
    placed: [2],
  };
  const beforeFinish = { ...guest, placed: [2, 0, 1] };
  const history = record(guest, beforeFinish);
  const finished = { ...guest, placed: [2, 0, 1, 3] };
  assert.deepEqual(recordAttemptMove(beforeFinish, finished, history), {
    kind: "sealed",
  });
  assert.equal(readAttemptHistory(finished, history), null);
  assert.equal(
    stepAttemptHistory(finished, history, "undo").kind,
    "unavailable",
  );
  assert.equal(
    recordAttemptMove(finished, beforeFinish, history).kind,
    "invalid",
  );
  const undone = step(beforeFinish, history, "undo");
  assert.equal(
    recordAttemptMove(undone.attempt, { ...guest, placed: [7] }, undone.history)
      .kind,
    "invalid",
  );
  assert.equal(
    recordAttemptMove(
      undone.attempt,
      { ...guest, placed: [2, 2] },
      undone.history,
    ).kind,
    "invalid",
  );
  assert.deepEqual(
    step(undone.attempt, undone.history, "redo").attempt,
    beforeFinish,
  );

  const seeded = fresh();
  for (const changed of [
    { ...seeded, id: "two" },
    { ...seeded, grid: "8x6" },
    { ...seeded, artwork: "other" },
    { ...seeded, artworkVersion: "other" },
    { ...seeded, seed: 999 },
    { ...seeded, layout: emptyLayout(false, "Normal") },
    { ...seeded, layout: undefined },
  ])
    assert.equal(recordAttemptMove(seeded, changed).kind, "invalid");
  assert.equal(
    recordAttemptMove(beforeFinish, { ...guest, placed: [0, 2, 1] }).kind,
    "invalid",
  );
});

test("damaged, mismatched and inconsistent history never replaces the board", () => {
  const first = fresh();
  const actions = createTableGroups(
    createCut(findGrid(first.grid)!, first),
    first,
  );
  const second = actions.turn(3, 1)!;
  const history = record(first, second);
  const undone = step(second, history, "undo");
  assert.equal(readAttemptHistory(first, restored(history)), null);
  assert.equal(
    readAttemptHistory({ ...second, id: "other" }, restored(history)),
    null,
  );
  assert.equal(
    readAttemptHistory({ ...second, seed: second.seed + 1 }, restored(history)),
    null,
  );

  for (const damaged of [
    null,
    { ...history, version: 2 },
    { ...history, cursor: 2 },
    { ...history, cursor: 0 },
    { ...history, moves: Array(201).fill(history.moves[0]) },
    { ...history, moves: [history.moves[0], history.moves[0]] },
    { ...history, digest: history.digest + 1 },
    { ...history, moves: [[history.moves[0][0], [], null, []]] },
  ]) {
    assert.equal(readAttemptHistory(second, damaged), null);
    assert.equal(stepAttemptHistory(second, damaged, "undo").kind, "invalid");
  }

  // Even with a coherent digest and chain, a change that cannot produce the
  // expected target board is rejected before it reaches the stored snapshot.
  const original = undone.history.moves[0];
  const moves = [[original[0], original[1], original[2], [[4, null, 1]]]];
  const identity = [
    first.id,
    first.artwork,
    2,
    first.grid,
    [first.artworkVersion, first.seed],
    true,
  ];
  const digest = hashText(
    JSON.stringify([1, identity, original[0][0], 0, moves]),
  );
  const invalid = { version: 1, cursor: 0, moves, digest };
  assert.equal(stepAttemptHistory(first, invalid, "redo").kind, "invalid");
  assert.deepEqual(first.layout!.shelfTurns, []);

  actions.update(second);
  const third = actions.turn(4, 1)!;
  const replacement = record(second, third, { ...history, digest: NaN });
  assert.equal(replacement.moves.length, 1);
  assert.deepEqual(step(third, replacement, "undo").attempt, second);
});

test("large group moves omit members and a merge stores the smaller side despite anchor changes", () => {
  const initial = fresh("80x50");
  const count = initial.order.length;
  const small: PieceGroup = {
    members: [0],
    position: [700, 900],
    rotation: 0,
    status: "unplaced",
  };
  const large: PieceGroup = {
    members: initial.order.slice(1, -1),
    position: [200, 300],
    rotation: 0,
    status: "unplaced",
  };
  const split = {
    ...initial,
    layout: { ...initial.layout!, groups: [small, large] },
  };
  const joined = {
    ...initial,
    layout: {
      ...initial.layout!,
      groups: [
        {
          ...large,
          members: initial.order.slice(0, -1),
          position: [-15160, 300] as const,
        },
      ],
    },
  };
  const merge = record(split, joined);
  assert.equal(merge.moves[0][2][1].length, 1);
  assert.deepEqual(step(joined, restored(merge), "undo").attempt, split);
  const splitHistory = record(joined, split);
  assert.deepEqual(step(split, restored(splitHistory), "undo").attempt, joined);

  let attempt: SeededAttempt = joined;
  let history: AttemptHistory | undefined;
  const start = performance.now();
  for (let index = 1; index <= attemptHistoryLimit; index++) {
    const group = {
      ...attempt.layout!.groups[0],
      position: [index, index] as const,
    };
    const next = {
      ...attempt,
      layout: { ...attempt.layout!, groups: [group] },
    };
    history = record(attempt, next, history);
    attempt = next;
  }
  const writeMs = performance.now() - start;
  const bytes = Buffer.byteLength(JSON.stringify(history));
  const snapshotEstimate =
    Buffer.byteLength(JSON.stringify(attempt)) * attemptHistoryLimit;
  assert.ok(bytes < 22000, `200 moves used ${bytes} bytes`);
  assert.ok(JSON.stringify(merge).length < 250);
  const replayStart = performance.now();
  for (let index = 0; index < attemptHistoryLimit; index++) {
    ({ attempt, history } = step(attempt, history, "undo"));
    assert.equal(
      attempt.layout!.groups[0].members,
      joined.layout.groups[0].members,
    );
  }
  assert.deepEqual(attempt, joined);
  console.log(
    `${count} pieces, ${bytes} history bytes vs ~${snapshotEstimate} snapshot bytes, ` +
      `200 records ${writeMs.toFixed(0)} ms, 200 undos ${(performance.now() - replayStart).toFixed(0)} ms`,
  );
});

for (const gridId of ["7x5", "30x25"]) {
  test(`${gridId} board drops join, move, finalize, and return loose pieces in one undo step`, () => {
    const base = fresh(gridId, false);
    const grid = findGrid(gridId)!;
    const cut = createCut(grid, base);
    const table = createTableGroups(cut, base, undefined, true);
    const [x, y] = table.center(0);
    const [nextX, nextY] = table.center(1);
    const offset = (boardWidth * units) / 3;
    const staged = table.dropOnBoard(0, [x + offset, y], true)!;
    assert.equal(staged.finalized, false);
    assert.deepEqual(staged.attempt.placed, []);
    table.update(staged.attempt);
    const joined = table.dropOnBoard(1, [nextX + offset, nextY], true)!;
    assert.equal(joined.connected, 2);
    assert.deepEqual(joined.attempt.placed, []);
    const resumed = createTableGroups(
      cut,
      structuredClone(joined.attempt),
      undefined,
      true,
    );
    assert.deepEqual(resumed.group(1)?.members, [0, 1]);
    const moved = resumed.dropOnBoard(
      1,
      [nextX + offset, nextY + offset],
      true,
    )!;
    resumed.update(moved.attempt);
    assert.deepEqual(resumed.position(resumed.group(0)!, 0), [
      x + offset,
      y + offset,
    ]);

    const loose = resumed.dropOnBoard(2, [x, y + offset], true)!;
    resumed.update(loose.attempt);
    const placed = resumed.dropOnBoard(3, resumed.center(3), true)!;
    assert.equal(placed.finalized, true);
    resumed.update(placed.attempt);
    assert.equal(resumed.dropOnBoard(3, [x, y + offset]), undefined);
    const returned = resumed.returnLooseToTray()!;
    const history = record(placed.attempt, returned);
    resumed.update(returned);
    assert.equal(resumed.onShelf(2), true);
    assert.equal(resumed.onShelf(0), false);
    assert.equal(resumed.onShelf(3), false);
    assert.equal(resumed.returnLooseToTray(), undefined);
    assert.deepEqual(resumed.group(1)?.members, [0, 1]);
    assert.deepEqual(returned.placed, [3]);
    assert.deepEqual(step(returned, history, "undo").attempt, placed.attempt);
    const finalized = resumed.dropOnBoard(1, resumed.center(1), true)!;
    assert.equal(finalized.finalized, true);
    assert.deepEqual(finalized.attempt.placed, [3, 0, 1]);
  });
}

test("old work area groups are recovered intact and visible groups can join", () => {
  const base = fresh("30x25", false);
  const cut = createCut(findGrid(base.grid)!, base);
  const legacy = createTableGroups(cut, base, undefined, true);
  const offset = 300 * units;
  const [x, y] = legacy.center(0);
  const [nextX, nextY] = legacy.center(1);
  const offBoard = {
    members: [30, 31],
    position: [-300 * units, y] as const,
    rotation: 0,
    status: "unplaced",
  } satisfies PieceGroup;
  const attempt: SeededAttempt = {
    ...base,
    layout: {
      ...base.layout!,
      groups: [
        {
          members: [0],
          position: [x + offset, y],
          rotation: 0,
          status: "unplaced",
        },
        offBoard,
      ],
      areas: [
        {
          name: "Sky",
          band: "Blue",
          bounds: { x: 0, y: 0, width: 600, height: 200 },
          collapsed: true,
          anchors: [0],
        },
      ],
    },
  };
  const table = createTableGroups(cut, attempt, undefined, true, false, true);
  assert.deepEqual(table.shelfOrder().slice(0, 1), [30]);
  assert.deepEqual(table.group(31)?.members, offBoard.members);
  assert.equal(table.onShelf(31), true);
  assert.equal(table.areaOf(0), undefined);
  assert.equal(table.group(0)?.status, "unplaced");
  assert.equal(attempt.layout!.groups[1].status, "unplaced");
  const joined = table.dropOnBoard(1, [nextX + offset, nextY], true)!;
  assert.equal(joined.connected, 2);
  assert.deepEqual(joined.attempt.layout?.areas, []);
  assert.equal(joined.attempt.layout?.groups[1].status, "tray");
});

test("Playroom only keeps successful board snaps", () => {
  const base = fresh("7x5", false);
  const cut = createCut(findGrid(base.grid)!, base);
  const table = createTableGroups(cut, base);
  assert.equal(table.dropOnBoard(0, table.center(5), true), undefined);
  assert.equal(table.onShelf(0), true);
  assert.equal(table.dropOnBoard(0, table.center(0), true)?.finalized, true);
});

test("a table join, placement and lock each take one replay step, and a new move clears redo", () => {
  const base = fresh("7x5", false);
  const table = createTableGroups(createCut(findGrid(base.grid)!, base), base);
  const first = table.dropOnWorkArea(1, table.center(1))!.attempt;
  const firstHistory = record(base, first);
  table.update(first);
  const joined = table.dropOnWorkArea(0, table.center(0))!;
  assert.equal(joined.connected, 2);
  const joinedHistory = record(first, joined.attempt, firstHistory);
  table.update(joined.attempt);
  assert.equal(table.place(0, 1), undefined);
  const placed = table.place(1, 1)!;
  assert.deepEqual(placed.placed, [0, 1]);
  const placedHistory = record(joined.attempt, placed, joinedHistory);
  table.update(placed);
  const locked = table.lock(0)!;
  const lockedHistory = record(placed, locked, placedHistory);
  const undoLock = step(locked, restored(lockedHistory), "undo");
  assert.deepEqual(undoLock.attempt, placed);
  const undoPlace = step(undoLock.attempt, undoLock.history, "undo");
  assert.deepEqual(undoPlace.attempt, joined.attempt);
  const undoJoin = step(undoPlace.attempt, undoPlace.history, "undo");
  assert.deepEqual(undoJoin.attempt, first);
  assert.deepEqual(
    step(first, undoJoin.history, "redo").attempt,
    joined.attempt,
  );
  assert.deepEqual(recordAttemptMove(first, first, undoJoin.history), {
    kind: "unchanged",
    history: undoJoin.history,
  });
  table.update(first);
  const branch = table.dropOnWorkArea(1, [-10000, -10000])!.attempt;
  const newHistory = record(first, branch, undoJoin.history);
  assert.equal(newHistory.cursor, 2);
  assert.equal(newHistory.moves.length, 2);
  assert.equal(
    stepAttemptHistory(branch, newHistory, "redo").kind,
    "unavailable",
  );
  assert.deepEqual(step(branch, newHistory, "undo").attempt, first);
});

test("Workshop history restores split, move, turn, tray and lock as separate steps", () => {
  const blank = fresh("30x25");
  const grid = findGrid(blank.grid)!;
  const cut = createCut(grid, blank);
  const groups = createTableGroups(cut, blank, undefined, true);
  const initial: SeededAttempt = {
    ...blank,
    placed: [35, 36],
    layout: {
      ...blank.layout!,
      groups: [
        {
          members: [0, 1, 2, 3, 31, 61],
          position: [18000, 14000],
          rotation: 1,
          status: "unplaced",
        },
        {
          members: [35],
          position: groups.center(35),
          rotation: 0,
          status: "placed",
        },
        {
          members: [36],
          position: groups.center(36),
          rotation: 0,
          status: "locked",
        },
      ],
    },
  };
  groups.update(initial);
  let history: AttemptHistory | undefined;
  const states = [initial];
  const save = (next: SeededAttempt) => {
    history = record(states.at(-1)!, next, history);
    states.push(next);
    groups.update(next);
  };
  const oldGroup = groups.group(1)!;
  save(groups.takeOut(1, [9000, 9000])!);
  assert.deepEqual(
    groups.staged().map(({ members }) => members),
    [[0], [1], [2, 3], [31, 61]],
  );
  for (const id of [0, 2, 3, 31, 61])
    assert.deepEqual(
      groups.position(groups.group(id)!, id),
      groups.position(oldGroup, id),
    );

  const selection = new Set([2, 3, 31, 61, 36]);
  const start = groups.group(2)!.position;
  const other = groups.group(31)!.position;
  save(
    groups.translated(
      selection,
      2,
      [start[0] + 1200, start[1] + 800],
      new Map(),
    )!,
  );
  assert.deepEqual(groups.group(31)!.position, [
    other[0] + 1200,
    other[1] + 800,
  ]);
  assert.equal(groups.group(36)!.status, "locked");

  const midpoint = (id: number) => {
    const group = groups.group(id)!;
    const [, [x, y]] = [...groups.positions(group)][1];
    return [(group.position[0] + x) / 2, (group.position[1] + y) / 2];
  };
  const centres = [midpoint(2), midpoint(31)];
  save(groups.batchTurn(selection, 1)!);
  for (const [index, id] of [2, 31].entries())
    for (const [axis, value] of midpoint(id).entries())
      assert.ok(Math.abs(value - centres[index][axis]) <= 0.5);
  assert.equal(groups.rotation(2), 2);

  save(groups.sendToTray(selection)!);
  assert.deepEqual(groups.shelfOrder().slice(0, 2), [2, 31]);
  assert.deepEqual(groups.group(31)!.members, [31, 61]);
  save(groups.lockSelection(new Set([35, 2, 3]))!);
  assert.equal(groups.group(35)!.status, "locked");
  assert.equal(groups.group(2)!.status, "tray");

  let current = JSON.parse(JSON.stringify(states.at(-1))) as SeededAttempt;
  let reopened = restored(history!);
  for (const [direction, expected] of [
    ["undo", states.slice(0, -1).reverse()],
    ["redo", states.slice(1)],
  ] as const) {
    for (const state of expected) {
      const next = step(current, reopened, direction);
      assert.deepEqual(next.attempt.layout, state.layout);
      assert.deepEqual(next.attempt.placed, state.placed);
      current = next.attempt;
      reopened = restored(next.history);
    }
  }
});

test("Workshop splits a group that overhangs the workspace boundary", () => {
  const blank = fresh("30x25", false);
  const cut = createCut(findGrid(blank.grid)!, blank);
  const initial: SeededAttempt = {
    ...blank,
    layout: {
      ...blank.layout!,
      groups: [
        {
          members: [0, 1, 2],
          position: [2 * boardWidth * units, 0],
          rotation: 0,
          status: "unplaced",
        },
      ],
    },
  };
  const groups = createTableGroups(cut, initial, undefined, true);
  const split = groups.takeOut(0, [9000, 9000])!;
  const history = record(initial, split);
  assert.deepEqual(split.layout!.groups[1], {
    members: [1, 2],
    position: [2 * boardWidth * units, 0],
    rotation: 0,
    status: "unplaced",
  });
  assert.deepEqual(
    step(split, restored(history), "undo").attempt.layout,
    initial.layout,
  );
});

test("Workshop Move uses the same layout across tray pages", () => {
  const initial = fresh("30x25");
  const cut = createCut(findGrid(initial.grid)!, initial);
  const groups = createTableGroups(cut, initial, undefined, true);
  const selection = new Set([0, 730]);
  const fromFirst = groups.translated(
    selection,
    0,
    [18000, 14000],
    new Map([[0, [26000, 30000]]]),
  );
  const fromLast = groups.translated(
    selection,
    0,
    [18000, 14000],
    new Map([[730, [4000, 30000]]]),
  );
  assert.ok(fromFirst);
  assert.deepEqual(fromFirst, fromLast);
});

test("filed groups stay in their area through turns and splits, with mixed old and new history", () => {
  const initial = fresh("30x25");
  const grid = findGrid(initial.grid)!;
  const cut = createCut(grid, initial);
  const join: PieceGroup = {
    members: [0, 1, 30],
    position: [440 * units, 380 * units],
    rotation: 0,
    status: "unplaced",
  };
  const staged = { ...initial, layout: { ...initial.layout!, groups: [join] } };
  let history = record(initial, staged);
  const groups = createTableGroups(cut, staged, undefined, true);
  const { attempt: filed } = groups.fileSelection(
    new Set([0]),
    { name: "Sandy bits", band: "Sand" },
    { x: 360, y: 270, width: 480, height: 360 },
  )!;
  history = record(staged, filed, history);
  groups.update(filed);
  const turned = groups.batchTurn(new Set([0]), 1)!;
  assert.deepEqual(turned.layout.areas?.[0].anchors, [0]);
  assert.equal(turned.layout.groups[0].rotation, 1);
  history = record(filed, turned, history);
  groups.update(turned);
  const split = groups.takeOut(0)!;
  assert.deepEqual(split.layout.areas?.[0].anchors, [1, 30]);
  assert.equal(split.layout.groups[0].status, "tray");
  history = record(turned, split, history);
  groups.update(split);
  const collapsed = groups.toggleArea(groups.areas()[0]);
  history = record(split, collapsed, history);
  assert.deepEqual(history.moves.at(-1)?.[4], [[0, false, true]]);

  let current: SeededAttempt = collapsed;
  for (const expected of [split, turned, filed, staged, initial]) {
    ({ attempt: current, history } = step(current, restored(history), "undo"));
    assert.deepEqual(current, expected);
  }
  for (const expected of [staged, filed, turned, split, collapsed]) {
    ({ attempt: current, history } = step(current, restored(history), "redo"));
    assert.deepEqual(current, expected);
  }

  const area = split.layout.areas![0];
  const valid = (areas: unknown, mode: "Workshop" | "Studio" = "Workshop") =>
    validAttemptLayout(
      { ...split.layout, areas },
      split,
      grid,
      split.placed,
      mode,
    );
  assert(valid([area]));
  assert(!valid([area], "Studio"));
  assert(!valid([{ ...area, anchors: [0] }]));
  assert(!valid([{ ...area, anchors: [1, 1] }]));
  assert(!valid([{ ...area, bounds: { ...area.bounds, x: -2000 } }]));
  assert(!valid([area, { ...area, anchors: [] }]));
});
