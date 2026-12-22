import { expect, test } from "@playwright/test";
import {
  achievementProgress,
  type AchievementCatalogue,
} from "../src/achievements";
import type { Completion } from "../src/completions";
import { findGrid, gridPresets } from "../src/puzzle-grids";
import { seededEngineVersion } from "../src/seeded-cut";

const library: AchievementCatalogue = Array.from(
  { length: 18 },
  (_, index) => ({
    id: `collection-${index}`,
    kind:
      index < 6
        ? "art"
        : (["landscape", "architecture", "geography"] as const)[index % 3],
    pictures: Array.from({ length: 3 }, (_, picture) => ({
      id: `picture-${index}-${picture}`,
    })),
  }),
);
const recordGrids = [
  ...gridPresets,
  findGrid("40x25")!,
  findGrid("80x50")!,
].sort((a, b) => a.count - b.count);

const gridFor = (size: number) =>
  recordGrids.find(({ count }) => count === size)!;
function finish(
  index: number,
  pieces = 4,
  extra: Partial<
    Pick<Completion, "artwork" | "rules" | "activity" | "recordsEnabled">
  > = {},
): Completion {
  return {
    engineVersion: seededEngineVersion,
    seed: 1,
    artworkVersion: "v1",
    grid: gridFor(pieces).id,
    pieces,
    artwork: "picture",
    attemptId: `attempt-${index}`,
    finishedAt: index,
    rules: { turning: true },
    activity: {
      highestHelp: "Unassisted",
      fullyTimed: true,
      sessions: [],
    },
    ...extra,
  };
}
const calculate = (history: Completion[], catalogue = library) =>
  achievementProgress(history, [], undefined, catalogue);
const family = (progress: ReturnType<typeof calculate>, name: string) =>
  progress.families.find(({ id }) => id === name)!;

test("size achievements use the largest eligible single finish at each threshold", () => {
  const checks = {
    mastery: [24, 108, 300, 500, 1000, 2000, 4000],
    rotation: [48, 300, 1000, 4000],
    traditional: [108, 500, 1000, 2000, 4000],
  };
  for (const [name, thresholds] of Object.entries(checks)) {
    const at = (pieces: number, target: number) =>
      family(calculate([finish(1, pieces)]), name).tiers.find(
        (tier) => tier.target === target,
      )!;
    for (const target of thresholds) {
      const index = recordGrids.indexOf(gridFor(target));
      expect(at(recordGrids[index - 1].count, target).earned).toBeUndefined();
      expect(at(target, target).earned).toMatchObject({
        id: "attempt-1",
        date: 1,
      });
      if (recordGrids[index + 1])
        expect(at(recordGrids[index + 1].count, target).earned).toBeDefined();
    }
  }
  const assisted = finish(1, 4000, {
    activity: {
      highestHelp: "Assisted",
      aids: ["Hint"],
      fullyTimed: false,
      sessions: [],
    },
  });
  const progress = calculate([
    assisted,
    finish(2, 4000, { rules: { turning: false } }),
  ]);
  expect(family(progress, "traditional").tiers[0].earned?.id).toBe("attempt-2");
  expect(family(progress, "mastery").tiers[0].earned?.id).toBe("attempt-1");
  expect(family(progress, "rotation").tiers[0].earned?.id).toBe("attempt-1");
});

test("lifetime and attempt tiers count replays once per durable attempt", () => {
  const history = Array.from({ length: 501 }, (_, index) =>
    finish(index, 2000),
  );
  const progress = calculate([...history, history[0]]);
  for (const [index, target] of [
    500, 5000, 25000, 100000, 250000, 1000000,
  ].entries())
    expect(family(progress, "lifetime").tiers[index].earned?.date).toBe(
      Math.ceil(target / 2000) - 1,
    );
  for (const [index, target] of [1, 10, 25, 50, 100, 250, 500].entries())
    expect(family(progress, "collector").tiers[index].earned?.date).toBe(
      target - 1,
    );
  expect(family(progress, "collector").tiers[0].requirement).toBe(
    "1 completed attempt",
  );
  expect(family(progress, "persistence").tiers[0].requirement).toBe(
    "1 finish of 1,000+ pieces across at least three sessions",
  );
  const close = calculate([finish(0, 300), finish(1, 192), finish(2, 4)]);
  expect(family(close, "lifetime").tiers[0]).toMatchObject({
    progress: 496,
    earned: undefined,
  });
  expect(
    family(
      calculate([finish(0, 300), finish(1, 192), finish(2, 4), finish(3)]),
      "lifetime",
    ).tiers[0].earned?.date,
  ).toBe(3);
});

test("collection tiers retain their qualifying attempt when the catalogue grows", () => {
  const history = library
    .flatMap(({ pictures }) => pictures)
    .map(({ id }, index) => finish(index, 4, { artwork: id }));
  history.unshift(finish(100, 4, { artwork: history[0].artwork }));
  const first = calculate(history);
  expect(family(first, "explorer").tiers[0].requirement).toBe(
    "1 complete collection",
  );
  expect(
    family(first, "explorer").tiers.map(({ earned }) => earned?.date),
  ).toEqual([2, 8, 17, 35, 53]);
  expect(family(first, "art").tiers.map(({ earned }) => earned?.date)).toEqual([
    2, 2, 8, 17,
  ]);
  expect(
    family(first, "travel").tiers.map(({ earned }) => earned?.date),
  ).toEqual([20, 20, 26, 35, 44, 53]);

  const expanded = library.map((collection) => ({
    ...collection,
    pictures: [...collection.pictures, { id: `new-${collection.id}` }],
  }));
  const grown = achievementProgress(
    [...history, finish(101, 4, { artwork: "new-collection-0" })],
    [],
    first.evidence,
    expanded,
  );
  expect(grown.evidence.awards).toEqual(first.evidence.awards);
  expect(grown.newCollectionPictures).toBe(17);
});

test("photo, session, mode and personal record tiers use their qualifying evidence", () => {
  const photos = Array.from({ length: 21 }, (_, index) => ({
    id: `photo-${index.toString(16).padStart(32, "0")}`,
    createdAt: index,
  }));
  const play = (time: number, sessions: number, fullyTimed = true) => ({
    highestHelp: "Light" as const,
    fullyTimed,
    sessions: Array.from({ length: sessions }, (_, index) => ({
      startedAt: index,
      activeMs: time,
      days: { "2026-12-19": time },
    })),
  });
  const history = [
    ...photos.map(({ id }, index) => finish(index, 4, { artwork: id })),
    finish(21, 4, { artwork: photos[0].id }),
    ...Array.from({ length: 16 }, (_, index) =>
      finish(30 + index, 1000, { activity: play(1, index === 0 ? 2 : 3) }),
    ),
    ...Array.from({ length: 6 }, (_, index) => finish(50 + index, 48)),
    finish(60, 108, { activity: play(100, 1) }),
    finish(61, 108, { activity: play(1, 1, false) }),
    finish(62, 108, { activity: play(99, 1), recordsEnabled: false }),
    ...Array.from({ length: 11 }, (_, index) =>
      finish(63 + index, 108, { activity: play(95 - index, 1) }),
    ),
  ];
  const progress = achievementProgress(history, photos, undefined, library);
  expect(
    family(progress, "photo").tiers.map(({ earned }) => earned?.date),
  ).toEqual([0, 0, 4, 4, 19, 19]);
  expect(
    family(progress, "persistence").tiers.map(({ earned }) => earned?.date),
  ).toEqual([31, 35, 45]);
  expect(
    family(progress, "versatility").tiers.map(({ earned }) => earned?.date),
  ).toEqual([50, 54]);
  expect(
    family(progress, "best").tiers.map(({ earned }) => earned?.date),
  ).toEqual([63, 65, 72]);
  expect(
    family(
      achievementProgress(history, photos, undefined, library, false),
      "best",
    ).tiers[0].earned,
  ).toBeUndefined();
  expect(
    family(
      achievementProgress(history, photos, progress.evidence, library, false),
      "best",
    ).tiers[2].earned?.date,
  ).toBe(72);
});
