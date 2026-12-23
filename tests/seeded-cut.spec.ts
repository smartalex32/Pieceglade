import { expect, test, webkit, type Page } from "./layout-test";
import { readFile } from "node:fs/promises";
import { stripTypeScriptTypes } from "node:module";
import { findGrid, gridPresets } from "../src/puzzle-grids";
import * as geometry from "../src/seeded-cut";

function testInputs(
  grid: string,
  index: number,
  engineVersion: geometry.SeededEngineVersion = 2,
): geometry.SeededCutInputs {
  return {
    grid,
    artworkVersion: "dino-valley-1",
    engineVersion,
    seed: Math.imul(index, 0x9e3779b1) >>> 0,
  };
}

test("20 exact grids × 1,000 seeds tile the board with complementary bounded edges", ({}, info) => {
  test.skip(info.project.name !== "desktop", "Pure Node geometry check");
  const width = geometry.boardWidth * geometry.units;
  const height = geometry.boardHeight * geometry.units;
  for (const grid of gridPresets) {
    for (let index = 0; index < 1_000; index++) {
      const cut = geometry.createCut(grid, testInputs(grid.id, index));
      const { columns, rows, count } = grid;
      if (
        cut.x[0] ||
        cut.y[0] ||
        cut.x[columns] !== width ||
        cut.y[rows] !== height ||
        cut.horizontal.length !== columns * (rows - 1) ||
        cut.vertical.length !== rows * (columns - 1)
      ) {
        throw new Error(
          `Incorrect bounds or edge count for ${grid.id} seed index ${index}`,
        );
      }
      let area = 0;
      for (let piece = 0; piece < count; piece++) {
        const { left, top, right, bottom } = geometry.pieceBounds(cut, piece);
        const [n, e, s, w] = geometry.pieceEdges(cut, piece);
        const limit =
          Math.min(right - left, bottom - top) *
          (grid.largerTabs ? 0.36 : 0.24);
        area += (right - left) * (bottom - top);
        if (
          right <= left ||
          bottom <= top ||
          Math.max(Math.abs(n), Math.abs(e), Math.abs(s), Math.abs(w)) >
            limit ||
          (top === 0
            ? n !== 0
            : n === 0 || n !== -geometry.pieceEdges(cut, piece - columns)[2]) ||
          (right === width
            ? e !== 0
            : e === 0 || e !== -geometry.pieceEdges(cut, piece + 1)[3]) ||
          (left === 0 && w !== 0) ||
          (bottom === height && s !== 0)
        ) {
          throw new Error(
            `Invalid piece ${piece} on ${grid.id} seed index ${index}`,
          );
        }
      }
      // Each signed tab transfers the same area between neighbours.
      if (area !== width * height)
        throw new Error(`Board area differs for ${grid.id}`);
    }
  }
});

test("classic and Hand-cut descriptor hashes agree between Node, Chromium and WebKit", async ({
  page,
  browserName,
  baseURL,
}, info) => {
  test.skip(info.project.name !== "desktop", "Compare installed engines once");
  test.setTimeout(90_000);
  expect(browserName).toBe("chromium");
  const source = await readFile(
    new URL("../src/seeded-cut.ts", import.meta.url),
    "utf8",
  );
  const module = stripTypeScriptTypes(source);
  const cases = gridPresets.flatMap((grid) => [
    ...Array.from(
      { length: 1_000 },
      (_, index) => [grid, testInputs(grid.id, index)] as const,
    ),
    // Hand-cut digests walk every edge shape, so sample fewer seeds.
    ...Array.from(
      { length: 20 },
      (_, index) => [grid, testInputs(grid.id, index, 3)] as const,
    ),
  ]);
  const expected = cases.map(([grid, inputs]) =>
    geometry.cutDigest(geometry.createCut(grid, inputs)),
  );
  expect(
    cases.map(([grid, inputs]) =>
      geometry.cutDigest(geometry.createCut(grid, inputs)),
    ),
  ).toEqual(expected);

  async function digests(browserPage: Page) {
    await browserPage.route("**/test-cut.html", (route) =>
      route.fulfill({
        contentType: "text/html",
        body: "<!doctype html><title>Geometry test</title>",
      }),
    );
    await browserPage.route("**/test-cut.js", (route) =>
      route.fulfill({ contentType: "text/javascript", body: module }),
    );
    await browserPage.goto(new URL("/test-cut.html", baseURL).href);
    return browserPage.evaluate(
      async ({ cases, path }) => {
        const { createCut, cutDigest }: typeof geometry = await import(path);
        return cases.map(([grid, inputs]) =>
          cutDigest(createCut(grid, inputs)),
        );
      },
      { cases, path: "/test-cut.js" },
    );
  }
  expect(await digests(page)).toEqual(expected);
  const webkitBrowser = await webkit.launch();
  try {
    expect(await digests(await webkitBrowser.newPage())).toEqual(expected);
  } finally {
    await webkitBrowser.close();
  }
});

test("legacy Workshop cuts keep their digests while fresh Workshop tabs are deeper", ({}, info) => {
  test.skip(info.project.name !== "desktop", "Pure Node geometry check");
  for (const [id, digest] of [
    ["30x25", "adfe96fb"],
    ["80x50", "d0add954"],
  ]) {
    const legacy = geometry.createCut(findGrid(id)!, {
      ...testInputs(id, 0),
      seed: 7315,
    });
    expect(geometry.cutDigest(legacy)).toBe(digest);
  }
  for (const grid of gridPresets.filter(({ mode }) => mode === "Workshop")) {
    const cut = geometry.createCut(grid, testInputs(grid.id, 0));
    const ratio = cut.x[1] / cut.y[1];
    expect(Math.max(ratio, 1 / ratio)).toBeLessThanOrEqual(1.12);
    const shorter = Math.min(cut.x[1], cut.y[1]);
    expect(Math.min(...cut.horizontal.map(Math.abs)) / shorter).toBeGreaterThan(
      0.28,
    );
  }
});
