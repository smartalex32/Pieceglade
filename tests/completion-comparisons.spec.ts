import { expect, test } from "@playwright/test";
import {
  comparableTime,
  completionComparison,
} from "../src/completion-comparisons";
import type { Completion } from "../src/completions";

function finish(
  attemptId: string,
  minutes: number,
  overrides: Partial<Omit<Completion, "engineVersion">> = {},
): Completion {
  return {
    attemptId,
    artwork: "first picture",
    engineVersion: 2,
    artworkVersion: "1",
    seed: 1,
    grid: "6x4",
    pieces: 24,
    finishedAt: 2,
    rules: { turning: false },
    activity: {
      fullyTimed: true,
      highestHelp: "Light",
      sessions: [
        {
          startedAt: 1,
          activeMs: minutes * 60_000,
          days: { "2026-12-20": minutes * 60_000 },
        },
      ],
    },
    ...overrides,
  };
}

test("compares this player's earlier fully timed finishes by grid, turning, tier and picture", () => {
  const replay = finish("replay", 8);
  const first = finish("first", 12);
  const otherPicture = finish("other picture", 10, {
    artwork: "second picture",
  });
  const quicker = finish("quick", 1);
  const history = [
    finish("different grid", 1, { grid: "2x2", pieces: 4 }),
    finish("turning", 1, { rules: { turning: true } }),
    finish("assisted", 1, {
      activity: { ...quicker.activity!, highestHelp: "Assisted" },
    }),
    finish("partial", 1, {
      activity: { ...quicker.activity!, fullyTimed: false },
    }),
    finish("untimed", 1, { activity: undefined }),
    finish("undated", 1, { finishedAt: null }),
    finish("zero", 0, {
      activity: {
        ...quicker.activity!,
        sessions: [{ startedAt: 1, activeMs: 0, days: {} }],
      },
    }),
    first,
    otherPicture,
    replay,
    quicker,
  ];

  // 24 pieces in 8 minutes, 4 minutes faster on this picture and 2 across pictures.
  expect(completionComparison(replay, history, true)).toEqual({
    pace: 3,
    pictureRecord: { improvementMs: 240_000 },
    comparableRecord: { improvementMs: 120_000 },
  });
  expect(completionComparison(replay, history, false)).toBeUndefined();
  expect(comparableTime(history[3])).toBeUndefined();
  expect(comparableTime(history[6])).toBeUndefined();
  expect(
    completionComparison(
      replay,
      history.filter((row) => row !== otherPicture),
      true,
    ),
  ).toMatchObject({ comparableRecord: { improvementMs: 240_000 } });

  const tied = finish("tie", 8);
  expect(completionComparison(tied, [first, replay, tied], true)).toEqual({
    pace: 3,
    pictureRecord: undefined,
    comparableRecord: undefined,
  });
  expect(completionComparison(replay, [replay], true)).toEqual({
    pace: 3,
    pictureRecord: { improvementMs: undefined },
    comparableRecord: { improvementMs: undefined },
  });
});
