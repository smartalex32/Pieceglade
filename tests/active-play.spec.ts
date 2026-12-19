import { expect, test } from "@playwright/test";
import { activePlay } from "../src/active-play";

const unaided = { snap: "Normal", ghost: "Off", outlines: false } as const;
const light = { ...unaided, outlines: true };

test("counts input and reference windows across midnight and excludes breaks", () => {
  const tracker = activePlay(true);
  const start = new Date(2026, 11, 20, 23, 59, 50).getTime();
  expect(tracker.snapshot(start).sessions).toEqual([]);
  tracker.input(start, unaided);
  tracker.pause(start + 25_000);
  tracker.resume(start + 40_000);
  tracker.input(start + 50_000, light);
  tracker.input(start + 120_000, unaided, { studyingReference: true });
  tracker.end(start + 310_000);

  expect(tracker.snapshot(start + 400_000)).toEqual({
    fullyTimed: true,
    highestHelp: "Light",
    aids: ["Outlines"],
    sessions: [
      {
        startedAt: start,
        activeMs: 265_000,
        days: { "2026-12-20": 10_000, "2026-12-21": 255_000 },
      },
    ],
  });
});

test("starts a new session after the background and idle boundaries", () => {
  const tracker = activePlay(true);
  tracker.input(0, unaided);
  tracker.pause(5_000, true);
  tracker.resume(905_000);
  tracker.input(905_000, unaided);
  tracker.pause(910_000, true);
  tracker.resume(1_810_001);
  tracker.input(1_810_001, unaided);
  tracker.input(3_610_001, unaided, { hint: true });

  const result = tracker.snapshot(3_612_001);
  expect(result.highestHelp).toBe("Assisted");
  expect(
    result.sessions.map(({ startedAt, activeMs }) => [startedAt, activeMs]),
  ).toEqual([
    [0, 10_000],
    [1_810_001, 60_000],
    [3_610_001, 2_000],
  ]);
});

test("keeps prior time and help evidence when tracking is paused by preference", () => {
  const tracker = activePlay(false);
  tracker.input(0, { ...unaided, ghost: "Clear" });
  expect(tracker.snapshot(10_000)).toEqual({
    sessions: [],
    fullyTimed: false,
    highestHelp: "Assisted",
    aids: ["Clear ghost"],
  });

  tracker.setTracking(20_000, true);
  tracker.input(30_000, unaided);
  tracker.setTracking(40_000, false);
  tracker.input(42_000, unaided);
  tracker.setTracking(45_000, true);
  tracker.input(50_000, unaided);

  const result = tracker.snapshot(65_000);
  expect(result.fullyTimed).toBe(false);
  expect(result.highestHelp).toBe("Assisted");
  expect(result.sessions.map(({ activeMs }) => activeMs)).toEqual([25_000]);
});
