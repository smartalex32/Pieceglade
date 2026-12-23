import { readFile } from "node:fs/promises";
import { allowCompactLayout, expect, test, type Page } from "./layout-test";
import { openHomeSettings } from "./home-settings";
import { saveRecords, seedSaveRecord, readSaveRecord } from "./save-fixtures";
import { placeSeeded, reshuffleFinishedPicture } from "./seeded-helpers";
import { storagePanel } from "./storage-gate";
import { createAttempt, seededAttemptCut } from "../src/attempt-start";
import { completionFor, samePuzzle, validCompletion } from "../src/completions";
import { findGrid, gridPresets } from "../src/puzzle-grids";
import * as geometry from "../src/seeded-cut";

const { units, handCutRanges } = geometry;
type Point = geometry.Point;

function sample(sides: geometry.Segment[][], steps: number) {
  return sides.flatMap((segments, side) =>
    segments.flatMap((segment) =>
      Array.from({ length: steps }, (_, step) => {
        const t = step / steps;
        const at = (axis: 0 | 1) => {
          let values = segment.map((point) => point[axis]);
          while (values.length > 1)
            values = values
              .slice(1)
              .map((value, index) => values[index] * (1 - t) + value * t);
          return values[0];
        };
        return { x: at(0), y: at(1), side };
      }),
    ),
  );
}

function crosses(points: { x: number; y: number }[]) {
  const turn = (a: number, b: number, c: number) =>
    (points[b].x - points[a].x) * (points[c].y - points[a].y) -
    (points[b].y - points[a].y) * (points[c].x - points[a].x);
  const count = points.length;
  for (let a = 0; a < count; a++)
    for (let c = a + 2; c < count; c++) {
      const [b, d] = [a + 1, (c + 1) % count];
      if (d === a) continue;
      if (
        turn(a, b, c) * turn(a, b, d) < 0 &&
        turn(c, d, a) * turn(c, d, b) < 0
      )
        return true;
    }
  return false;
}

test("Hand-cut walls stay at least a tenth of a piece at every range limit", ({}, info) => {
  test.skip(info.project.name !== "desktop", "Pure Node geometry check");
  test.setTimeout(120_000);
  const names = Object.keys(handCutRanges) as (keyof geometry.EdgeShape)[];
  const extremes = Array.from(
    { length: 2 ** names.length },
    (_, bits) =>
      Object.fromEntries(
        names.map((name, index) => [
          name,
          handCutRanges[name][(bits >> index) & 1],
        ]),
      ) as geometry.EdgeShape,
  );
  let thinnest = Infinity;
  // The widest and tallest cells of each tab size, with the deepest tabs.
  for (const id of ["2x2", "3x2", "5x4", "7x5", "30x25-tabs", "73x55-tabs"]) {
    const grid = findGrid(id)!;
    const width = Math.floor((1200 * units) / grid.columns);
    const height = Math.floor((900 * units) / grid.rows);
    const shorter = Math.min(width, height);
    const depth = Math.floor((shorter * (grid.largerTabs ? 360 : 240)) / 1000);
    const corners: Point[] = [
      [0, 0],
      [width, 0],
      [width, height],
      [0, height],
    ];
    const clear = (point: { x: number; y: number }) =>
      corners.every(
        ([x, y]) => Math.hypot(point.x - x, point.y - y) > shorter * 0.15,
      );
    // Two sockets facing each other across a corner, then across the piece.
    for (const [first, second] of [
      [0, 3],
      [0, 1],
      [0, 2],
      [1, 3],
    ]) {
      const socket = (side: number, shape: geometry.EdgeShape) => {
        const across = side % 2 === 0;
        const [from, to] = across
          ? [corners[side === 0 ? 0 : 3], corners[side === 0 ? 1 : 2]]
          : [corners[side === 3 ? 0 : 1], corners[side === 3 ? 3 : 2]];
        // Positive depth bulges up or right, so choose the inward sign.
        const inward = side === 0 || side === 1 ? -depth : depth;
        return sample(
          [
            geometry.handCutCurve(
              from,
              to,
              inward,
              shorter,
              !!grid.largerTabs,
              shape,
            ),
          ],
          6,
        ).filter(clear);
      };
      const others = extremes.map((shape) => socket(second, shape));
      for (const shape of extremes) {
        const points = socket(first, shape);
        for (const other of others)
          for (const a of points)
            for (const b of other) {
              const dx = a.x - b.x;
              const dy = a.y - b.y;
              const gap = (dx * dx + dy * dy) / (shorter * shorter);
              if (gap < thinnest) thinnest = gap;
            }
      }
    }
  }
  info.annotations.push({
    type: "thinnest wall",
    description: Math.sqrt(thinnest).toFixed(3),
  });
  console.log("thinnest wall", Math.sqrt(thinnest).toFixed(3));
  expect(Math.sqrt(thinnest)).toBeGreaterThanOrEqual(0.1);
});

function cutFor(grid: string, engineVersion: 2 | 3, seed = 7315) {
  return geometry.createCut(findGrid(grid)!, {
    engineVersion,
    artworkVersion: "dino-valley-1",
    grid,
    seed,
  });
}

function fingerprint(cut: geometry.SeededCut) {
  const sides = Array.from({ length: cut.grid.count }, (_, piece) =>
    geometry.pieceSides(cut, piece),
  );
  return [geometry.cutDigest(cut), geometry.hashText(JSON.stringify(sides))];
}

test("classic and Hand-cut geometry are frozen", ({}, info) => {
  test.skip(info.project.name !== "desktop", "Pure Node geometry check");
  // Saved puzzles regenerate from these. A change here needs a new version.
  const ids = ["2x2", "3x2", "30x25", "73x55-tabs"];
  expect(ids.map((id) => fingerprint(cutFor(id, 2)))).toEqual([
    ["20417c32", 3511612851],
    ["f2d4028a", 3056723503],
    ["adfe96fb", 1292563411],
    ["c85c7b3e", 2287627861],
  ]);
  expect(ids.map((id) => fingerprint(cutFor(id, 3)))).toEqual([
    ["8b3b1ab2", 1358099935],
    ["492aa365", 3910572165],
    ["df0a3230", 3016066613],
    ["06559766", 334412591],
  ]);
});

test("Hand-cut standard tabs stand nearly as tall as Workshop tabs", ({}, info) => {
  test.skip(info.project.name !== "desktop", "Pure Node geometry check");
  // Height of each horizontal knob as a share of the shorter piece side.
  const heights = (id: string) => {
    const cut = cutFor(id, 3);
    const shorter = Math.min(cut.x[1], cut.y[1]);
    return Array.from({ length: cut.grid.columns }, (_, cell) => {
      const knob = geometry.gridEdge(cut, true, 1, cell);
      return Math.abs(knob[2][3][1] - knob[0][0][1]) / shorter;
    });
  };
  for (const { id, largerTabs } of gridPresets) {
    const [least, most] = largerTabs ? [0.217, 0.27] : [0.213, 0.25];
    for (const height of heights(id)) {
      expect(height, id).toBeGreaterThanOrEqual(least);
      expect(height, id).toBeLessThanOrEqual(most);
    }
  }
});

test("Hand-cut neighbours interlock and keep corner, edge and tab classes", ({}, info) => {
  test.skip(info.project.name !== "desktop", "Pure Node geometry check");
  test.setTimeout(120_000);
  for (const grid of gridPresets) {
    for (const seed of [0, 7315, 0xffffffff]) {
      const cut = cutFor(grid.id, 3, seed);
      const { columns, count } = grid;
      for (let piece = 0; piece < count; piece++) {
        const sides = geometry.pieceSides(cut, piece);
        const edges = geometry.pieceEdges(cut, piece);
        const fail = (reason: string) => {
          throw new Error(`${reason}: ${grid.id} seed ${seed} piece ${piece}`);
        };
        sides.forEach((segments, side) => {
          const start = segments[0][0];
          const end = segments.at(-1)!.at(-1)!;
          const before = sides[(side + 3) % 4].at(-1)!.at(-1)!;
          if (String(start) !== String(before)) fail("Open corner");
          const axis = side % 2 ? 0 : 1;
          if (start[axis] !== end[axis]) fail("Moved corner");
          if (!edges[side]) {
            if (segments.length !== 1 || segments[0].length !== 2)
              fail("Bent border");
            return;
          }
          // Outward is up, right, down, left; the apex follows the tab sign.
          const outward = side === 0 || side === 3 ? -1 : 1;
          const apex = segments[2].at(-1)![axis] - start[axis];
          if (Math.sign(apex * outward) !== Math.sign(edges[side]))
            fail("Tab became socket");
          // Handles beside each corner stay on the straight side.
          if (
            segments[0][1][axis] !== start[axis] ||
            segments.at(-1)!.at(-2)![axis] !== end[axis]
          )
            fail("Rounded corner");
        });
        const same = (a: geometry.Segment[], b: geometry.Segment[]) =>
          JSON.stringify(a) === JSON.stringify(geometry.reversed(b));
        if (edges[1] && !same(sides[1], geometry.pieceSides(cut, piece + 1)[3]))
          fail("East neighbour differs");
        if (
          edges[2] &&
          !same(sides[2], geometry.pieceSides(cut, piece + columns)[0])
        )
          fail("South neighbour differs");
      }
    }
  }
});

test("Hand-cut outlines stay inside tray padding without crossing", ({}, info) => {
  test.skip(info.project.name !== "desktop", "Pure Node geometry check");
  test.setTimeout(120_000);
  for (const grid of gridPresets) {
    for (let seed = 0; seed < 8; seed++) {
      const cut = cutFor(grid.id, 3, seed);
      const padding = geometry.tabPadding(grid, 3) * units;
      const step = Math.max(1, Math.floor(grid.count / 60));
      for (let piece = 0; piece < grid.count; piece += step) {
        const points = sample(geometry.pieceSides(cut, piece), 8);
        const { left, top, right, bottom } = geometry.pieceBounds(cut, piece);
        const reach = Math.max(
          ...points.map(({ x, y }) =>
            Math.max(left - x, x - right, top - y, y - bottom),
          ),
        );
        expect(reach, `${grid.id} ${seed} ${piece}`).toBeLessThan(padding);
        expect(crosses(points), `${grid.id} ${seed} ${piece}`).toBe(false);
      }
    }
  }
});

test("new cuts are Hand-cut and same-cut paths keep their version", ({}, info) => {
  test.skip(info.project.name !== "desktop", "Pure data check");
  const fresh = seededAttemptCut("dino-valley-1", "3x2", () =>
    Uint32Array.of(7),
  );
  expect(fresh.engineVersion).toBe(3);
  const attempts = ([2, 3] as const).map((engineVersion) =>
    createAttempt({
      id: `v${engineVersion}`,
      artwork: "dino-valley-1",
      cut: { ...fresh, engineVersion },
      owner: { kind: "guest" },
      order: [0, 1, 2, 3, 4, 5],
      sound: false,
    }),
  );
  expect(attempts.map((attempt) => attempt.engineVersion)).toEqual([2, 3]);
  const [classic, handCut] = attempts.map((attempt) =>
    completionFor({ ...attempt, placed: [0, 1, 2, 3, 4, 5] }, null)!,
  );
  expect([classic.engineVersion, handCut.engineVersion]).toEqual([2, 3]);
  expect(validCompletion("v2", classic)).toBe(true);
  expect(validCompletion("v3", handCut)).toBe(true);
  expect(validCompletion("v3", { ...handCut, engineVersion: 4 })).toBe(false);
  expect(samePuzzle(handCut, { ...handCut })).toBe(true);
  expect(samePuzzle(classic, handCut)).toBe(false);
});

// Saved without layout or settings, so both versions share the released fields.
function saved(
  engineVersion: 2 | 3,
  grid: string,
  placed: number[],
  id = `cut-v${engineVersion}`,
) {
  const count = findGrid(grid)!.count;
  const attempt = {
    id,
    artwork: "dino-valley-1",
    engineVersion,
    grid,
    order: Array.from({ length: count }, (_, piece) => piece),
    placed,
    artworkVersion: "dino-valley-1",
    seed: 7315,
  };
  const checksum = geometry
    .hashText(
      JSON.stringify([
        id,
        attempt.artwork,
        grid,
        engineVersion,
        placed,
        attempt.order,
        attempt.artworkVersion,
        attempt.seed,
      ]),
    )
    .toString(16);
  return { ...attempt, checksum };
}

const board = (page: Page) =>
  page.getByRole("button", { name: "Puzzle board", exact: true });
const digest = (engineVersion: 2 | 3, grid: string) =>
  geometry.cutDigest(cutFor(grid, engineVersion));

test("a backup restores both cuts and a classic replay stays classic", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "desktop", "Data round trip");
  test.setTimeout(90_000);
  const now = Date.UTC(2026, 11, 19, 12);
  await page.clock.install({ time: now });
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Just play" })).toBeVisible();
  const handCut = saved(3, "3x2", [0, 1]);
  const classic = saved(2, "3x2", [0, 1, 2, 3, 4]);
  await saveRecords(page, {
    table: {
      schema: 1,
      revision: 1,
      current: handCut,
      previous: null,
      touched: now,
    },
    "attempts:table": {
      schema: 1,
      pairs: [{ current: classic, previous: null, touched: now - 1 }],
    },
  });
  await page.reload();
  const panel = await storagePanel(page, "Storage and backup");
  await panel.getByRole("button", { name: "Make a backup file" }).click();
  const dialog = page.getByRole("dialog", {
    name: "What should the backup include?",
  });
  const download = page.waitForEvent("download");
  await dialog.getByRole("button", { name: "Save backup file" }).click();
  const file = await readFile((await (await download).path())!);

  const context = await page.context().browser()!.newContext();
  try {
    await allowCompactLayout(context);
    const restored = await context.newPage();
    await restored.goto(page.url());
    await openHomeSettings(restored);
    await restored
      .getByRole("button", { name: "Restore from a backup" })
      .click();
    await restored.getByLabel("Open a Pieceglade backup file").setInputFiles({
      name: "cuts.pgbackup",
      mimeType: "application/json",
      buffer: file,
    });
    await restored.getByRole("button", { name: "Merge backup" }).click();
    await expect(restored.getByText(/Backup merged/)).toBeVisible();
    await restored.getByRole("button", { name: "Done", exact: true }).click();
    await restored.reload();
    expect(await readSaveRecord(restored, "table")).toMatchObject({
      current: handCut,
    });
    await restored
      .getByRole("button", { name: "Continue Guest table" })
      .click();
    await expect(board(restored)).toHaveAttribute("data-cut", digest(3, "3x2"));
    await restored.getByRole("button", { name: "Home", exact: true }).click();
    await restored.getByRole("button", { name: "Puzzle details" }).click();
    await restored
      .getByRole("dialog")
      .getByRole("listitem")
      .filter({ hasText: "5 of 6 pieces placed" })
      .getByRole("button")
      .click();
    await expect(board(restored)).toHaveAttribute("data-cut", digest(2, "3x2"));
    await placeSeeded(restored, 5, 3, 2);
    await reshuffleFinishedPicture(restored);
    await expect(board(restored)).toHaveAttribute("data-cut", digest(2, "3x2"));
    expect(await readSaveRecord(restored, "table")).toMatchObject({
      current: { engineVersion: 2, seed: 7315, placed: [] },
    });
  } finally {
    await context.close();
  }
});

// Screenshot evidence for design review: same seed, classic beside Hand-cut.
for (const grid of ["2x2", "8x6", "73x55-tabs"])
  test(`shows ${grid} classic and Hand-cut pieces in tray and board`, async ({
    page,
  }, info) => {
    await page.goto("/");
    await expect(page.getByRole("button", { name: "Just play" })).toBeVisible();
    const { columns, count } = findGrid(grid)!;
    // A corner block with a gap, so joined edges and a socket both show.
    const placed =
      count === 4
        ? [0]
        : [0, 1, 2, columns, columns + 2, 2 * columns, 2 * columns + 1];
    for (const version of [2, 3] as const) {
      await seedSaveRecord(page, "table", {
        schema: 1,
        revision: 1,
        current: {
          ...saved(version, grid, placed),
          ...(count > 100 && { studio: { boardZoom: 600, x: 0, y: 0 } }),
        },
        previous: null,
      });
      await page.reload();
      await page.getByRole("button", { name: "Continue Guest table" }).click();
      await expect(board(page)).toHaveAttribute(
        "data-cut",
        digest(version, grid),
      );
      await page.evaluate(() => document.fonts.ready);
      const path = info.outputPath(`${grid}-v${version}.png`);
      await page.screenshot({ path, animations: "disabled" });
      await info.attach(`${grid} v${version}`, {
        path,
        contentType: "image/png",
      });
    }
  });
