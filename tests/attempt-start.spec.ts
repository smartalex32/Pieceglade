import { expect, test } from "@playwright/test";
import { emptyLayout } from "../src/attempt-layout";
import {
  attemptStartError,
  createAttempt,
  fixedCut,
  openingOrder,
  replayOrder,
  seededAttemptCut,
  withRecentGrid,
} from "../src/attempt-start";
import { playOwner, type Players } from "../src/player-roster";
import { quickPlayGrid } from "../src/play-rules";

test.beforeEach(({}, info) => {
  test.skip(info.project.name !== "desktop", "Pure Node attempt creation");
});

const guest = { kind: "guest" } as const;

test("the legacy starter keeps its fixed order without drawing randomness", () => {
  const order = openingOrder(fixedCut, () => {
    throw new Error("Legacy order should be fixed");
  });
  const attempt = createAttempt({
    id: "first",
    artwork: "dino-valley-1",
    owner: guest,
    cut: fixedCut,
    order,
    sound: true,
  });
  expect(attempt).toMatchObject({
    ...fixedCut,
    id: "first",
    order: [2, 0, 3, 1],
    placed: [],
    boardHelp: { mode: "Playroom", snap: "Gentle" },
  });
  expect(attempt.layout).toBeUndefined();
  expect(replayOrder(attempt)).toEqual([0, 3, 1, 2]);
  expect(attempt.order).toEqual([2, 0, 3, 1]);
});

test("the seed, opening shuffle, and replay preserve the cut and its rules", () => {
  const cut = seededAttemptCut("dino-valley-1", "8x6", () =>
    Uint32Array.of(123456),
  );
  const order = openingOrder(cut, (count) => new Uint32Array(count));
  expect(order).toEqual([...Array.from({ length: 47 }, (_, i) => i + 1), 0]);
  const source = createAttempt({
    id: "source",
    artwork: "dino-valley-1",
    cut: { ...cut, layout: emptyLayout(true, "Gentle") },
    owner: guest,
    order,
    sound: false,
  });
  source.placed.push(5);
  const replay = createAttempt({
    id: "replay",
    artwork: source.artwork,
    cut: { ...source, layout: emptyLayout(true, "Gentle") },
    owner: { kind: "guest", preferences: { pinnedMode: "Playroom" } },
    order: replayOrder(source),
    sound: true,
  });
  expect(replay).toMatchObject({
    ...cut,
    id: "replay",
    boardHelp: source.boardHelp,
    sound: true,
    placed: [],
    layout: emptyLayout(true, "Normal"),
  });
  expect(replay.order.at(-1)).toBe(order[0]);
  expect(attemptStartError(guest, replay)).toBeUndefined();
  expect(
    attemptStartError(
      { kind: "named", permissions: { maxPieces: 24, allowTurning: false } },
      replay,
    )?.message,
  ).toBe(
    "Choose new puzzle settings. This size is above the current piece limit. Turning is off for new puzzles.",
  );
});

test("recent grids stay with their player and feed the next quick-play choice", () => {
  const roster: Players = {
    active: "sam",
    profiles: [
      {
        id: "sam",
        name: "Sam",
        avatar: "Dinosaur",
        recentGrids: ["3x2", "8x6"],
      },
    ],
    guestRecentGrids: ["2x2"],
  };
  expect(withRecentGrid(roster, "sam", "3x2")).toBe(roster);
  const updated = withRecentGrid(roster, "sam", "8x6");
  expect(updated.profiles[0].recentGrids).toEqual(["8x6", "3x2"]);
  expect(updated.guestRecentGrids).toEqual(["2x2"]);
  expect(
    quickPlayGrid(
      playOwner(updated, "sam"),
      updated.profiles[0].recentGrids?.[0],
    )?.id,
  ).toBe("8x6");
  const guestUpdate = withRecentGrid(updated, null, "4x3");
  expect(guestUpdate.guestRecentGrids).toEqual(["4x3", "2x2"]);
  expect(guestUpdate.profiles).toBe(updated.profiles);
});
