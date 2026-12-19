import { expect, test } from "@playwright/test";
import { emptyLayout, layoutPayload } from "../src/attempt-layout";
import { mixLooseOrder } from "../src/loose-pieces";
import {
  checkNewAttempt,
  effectiveLiveHelp,
  existingPlayExceptions,
  justPlayGrid,
  newPlayDefaults,
  permittedGrids,
  quickPlayGrid,
  timerVisible,
  type LiveHelp,
  type PlayOwner,
  type PlayPermissions,
} from "../src/play-rules";
import { findGrid } from "../src/puzzle-grids";

test.beforeEach(({}, info) => {
  test.skip(info.project.name !== "desktop", "Pure Node play rules");
});

const guest = { kind: "guest" } as const;
const named = (permissions?: PlayPermissions): PlayOwner => ({
  kind: "named",
  permissions,
});

const exactGrids = [
  ["2x2", 4],
  ["3x2", 6],
  ["4x3", 12],
  ["5x4", 20],
  ["6x4", 24],
  ["7x5", 35],
  ["8x6", 48],
  ["10x7", 70],
  ["12x9", 108],
  ["15x10", 150],
  ["16x12", 192],
  ["20x15", 300],
  ["25x20", 500],
  ["30x25", 750],
  ["40x25", 1000],
  ["40x30", 1200],
  ["50x30", 1500],
  ["50x40", 2000],
  ["60x50", 3000],
  ["80x50", 4000],
] as const;

test("Guest and legacy named players can start every exact grid", () => {
  for (const owner of [guest, named()]) {
    expect(permittedGrids(owner).map(({ id, count }) => [id, count])).toEqual(
      exactGrids,
    );
    for (const [grid] of exactGrids) {
      expect(checkNewAttempt(owner, { grid, turning: true }).ok).toBe(true);
      expect(quickPlayGrid(owner, grid)?.id).toBe(grid);
    }
  }
  expect(checkNewAttempt(guest, { grid: "2x3", turning: false })).toEqual({
    ok: false,
    reasons: ["unknown-grid"],
  });
});

test("named limits are inclusive and quick Play clamps to an exact permitted grid", () => {
  for (const [index, [id, count]] of exactGrids.entries()) {
    const atLimit = named({ maxPieces: count });
    const belowLimit = named({ maxPieces: count - 1 });
    expect(permittedGrids(atLimit).map(({ id }) => id)).toEqual(
      exactGrids.slice(0, index + 1).map(([grid]) => grid),
    );
    expect(checkNewAttempt(atLimit, { grid: id, turning: false }).ok).toBe(
      true,
    );
    expect(checkNewAttempt(belowLimit, { grid: id, turning: false })).toEqual({
      ok: false,
      reasons: ["piece-limit"],
    });
    expect(quickPlayGrid(belowLimit, id)?.id).toBe(exactGrids[index - 1]?.[0]);
  }
  expect(quickPlayGrid(named({ maxPieces: 47 }), "3x2")?.id).toBe("3x2");
  expect(quickPlayGrid(named({ maxPieces: 47 }), "8x6")?.id).toBe("7x5");
  expect(quickPlayGrid(named(), "missing")?.id).toBe("2x2");
});

test("three table defaults work without saved preferences or permissions", () => {
  expect(newPlayDefaults(named(), findGrid("2x2")!)).toEqual({
    mode: "Playroom",
    turning: false,
    choices: {
      snap: "Gentle",
      ghost: "Faint",
      outlines: true,
      hints: true,
      peek: true,
    },
  });
  expect(newPlayDefaults(named(), findGrid("7x5")!)).toEqual({
    mode: "Studio",
    turning: false,
    choices: {
      snap: "Normal",
      ghost: "Faint",
      outlines: true,
      hints: true,
      peek: false,
    },
  });
  expect(newPlayDefaults(named(), findGrid("30x25")!)).toEqual({
    mode: "Workshop",
    turning: false,
    choices: {
      snap: "Normal",
      ghost: "Off",
      outlines: false,
      hints: true,
      peek: false,
    },
  });
});

test("Guest can save defaults and a table pin while Just play still starts at four", () => {
  const owner: PlayOwner = {
    kind: "guest",
    preferences: {
      pinnedMode: "Studio",
      help: { pieces: 750, snap: "Precise", ghost: "Clear", turning: true },
    },
  };
  const grid = quickPlayGrid(owner)!;
  expect(grid.id).toBe("30x25");
  expect(newPlayDefaults(owner, grid)).toEqual({
    mode: "Studio",
    turning: true,
    choices: {
      snap: "Precise",
      ghost: "Clear",
      outlines: true,
      hints: true,
      peek: false,
    },
  });
  expect(justPlayGrid.id).toBe("2x2");
  expect(justPlayGrid.count).toBe(4);
  expect(
    quickPlayGrid({
      kind: "named",
      preferences: owner.preferences,
      permissions: { maxPieces: 75 },
    })?.id,
  ).toBe("10x7");
});

test("mandatory aids apply live and reveal the original choices when lifted", () => {
  const choices: LiveHelp = {
    snap: "Precise",
    ghost: "Off",
    outlines: false,
    hints: false,
    peek: true,
  };
  const restricted = named({
    minimumSnap: "Normal",
    requireGhost: true,
    hints: "required",
  });
  expect(effectiveLiveHelp(restricted, "Studio", choices)).toEqual({
    snap: "Normal",
    ghost: "Faint",
    outlines: false,
    hints: true,
    peek: true,
  });
  expect(
    effectiveLiveHelp(restricted, "Studio", { snap: "Gentle", ghost: "Clear" }),
  ).toEqual({
    snap: "Gentle",
    ghost: "Clear",
    outlines: true,
    hints: true,
    peek: false,
  });
  expect(effectiveLiveHelp(named({ hints: "off" }), "Playroom").hints).toBe(
    false,
  );
  expect(effectiveLiveHelp(named(), "Studio", choices)).toEqual({
    snap: "Precise",
    ghost: "Off",
    outlines: false,
    hints: false,
    peek: true,
  });
});

test("legacy layout snap supplies a live choice without changing the saved payload", () => {
  const layout = emptyLayout(true, "Precise");
  const owner: PlayOwner = {
    kind: "named",
    preferences: {
      pinnedMode: "Playroom",
      help: { snap: "Gentle", ghost: "Clear" },
    },
    permissions: { minimumSnap: "Normal", allowTurning: false },
  };
  expect(effectiveLiveHelp(owner, "Workshop", undefined, layout.snap)).toEqual({
    snap: "Normal",
    ghost: "Off",
    outlines: false,
    hints: true,
    peek: false,
  });
  expect(layoutPayload(layout)).toEqual([1, true, "Precise", [], []]);
  expect(
    effectiveLiveHelp(named(), "Workshop", undefined, layout.snap).snap,
  ).toBe("Precise");
});

test("saved boards keep fixed rules and can mix up while fresh starts are checked again", () => {
  const attempt = {
    id: "saved-board",
    grid: "8x6",
    turning: true,
    order: [0, 1, 2, 3],
  };
  expect(checkNewAttempt(named(), attempt).ok).toBe(true);
  const now = named({ maxPieces: 24, allowTurning: false });
  expect(
    existingPlayExceptions(now, { grid: findGrid("8x6")!, turning: true }),
  ).toEqual(["piece-limit", "turning-forbidden"]);
  const mixed = {
    ...attempt,
    order: mixLooseOrder(attempt.order, new Set([0])),
  };
  expect(mixed).toMatchObject({
    id: "saved-board",
    grid: "8x6",
    turning: true,
  });
  expect(mixed.order?.[0]).toBe(0);
  expect(mixed.order).not.toEqual(attempt.order);
  expect(checkNewAttempt(now, attempt)).toEqual({
    ok: false,
    reasons: ["piece-limit", "turning-forbidden"],
  });
  expect(checkNewAttempt(now, { grid: "6x4", turning: true })).toEqual({
    ok: false,
    reasons: ["turning-forbidden"],
  });
  expect(checkNewAttempt(now, { grid: "6x4", turning: false }).ok).toBe(true);
  expect(
    newPlayDefaults(
      {
        kind: "named",
        preferences: { help: { turning: true } },
        permissions: { allowTurning: false },
      },
      findGrid("6x4")!,
    ).turning,
  ).toBe(false);
});

test("timer permission and player visibility are independent of turning and each other", () => {
  expect(timerVisible(guest)).toBe(false);
  expect(timerVisible(named({ allowTimer: true }))).toBe(false);
  expect(
    timerVisible({ kind: "guest", preferences: { showTimer: true } }),
  ).toBe(true);
  const player = { kind: "named", preferences: { showTimer: true } } as const;
  expect(
    timerVisible({
      ...player,
      permissions: { allowTimer: false, allowTurning: true },
    }),
  ).toBe(false);
  expect(
    timerVisible({ ...player, permissions: { allowTurning: false } }),
  ).toBe(true);
});
