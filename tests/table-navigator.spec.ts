import { expect, test, type Page } from "@playwright/test";
import { createCut, seededEngineVersion, units } from "../src/seeded-cut";
import { findGrid } from "../src/puzzle-grids";
import { createTableGroups, type SeededAttempt } from "../src/table-groups";
import {
  gatherWorkspace,
  navigatorWorkspace,
} from "../src/navigator-workspace";
import { recordAttemptMove, stepAttemptHistory } from "../src/attempt-history";
import { chooseSetupSize, playSetup } from "./seeded-helpers";

const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });

test("the zoom preview shows the visible board and survives reopening", async ({
  page,
}, info) => {
  await page.goto("/");
  await button(page, "See all 12 collections").click();
  await page
    .getByRole("navigation", { name: "Collections" })
    .getByRole("button", { name: /^Dinosaurs/ })
    .click();
  await button(page, "Play Fern Creek").click();
  await chooseSetupSize(page, 70);
  await playSetup(page);

  const board = button(page, "Puzzle board");
  await expect(board).toBeEnabled();
  const map = page.locator(".board-minimap");
  await expect(map).toBeHidden();
  await board.press("+");
  await expect(map).toBeVisible();
  const layer = page.locator(".board-layer");
  const transform = await layer.evaluate(
    (node) => getComputedStyle(node).transform,
  );
  const marker = map.locator("span");
  const proportions = await marker.evaluate((node: HTMLElement) => ({
    width: parseFloat(node.style.width),
    height: parseFloat(node.style.height),
  }));
  expect(proportions.width).toBeCloseTo(100 / 1.1, 2);
  expect(proportions.height).toBeCloseTo(100 / 1.1, 2);
  await expect(page.locator(".held-piece")).toHaveCount(0);
  await page.screenshot({
    path: info.outputPath("zoom-preview.png"),
    scale: "css",
  });
  await button(page, "Home").click();
  await button(page, "Continue Guest table").click();
  await expect(board).toBeEnabled();
  await expect(layer).toHaveCSS("transform", transform);
  await expect(map).toBeVisible();
  await board.press("0");
  await expect(map).toBeHidden();
});

test("Gather keeps an off-screen group intact and undoes its relocation in one move", () => {
  const grid = findGrid("10x7")!;
  const initial: SeededAttempt = {
    id: "strays",
    artwork: "fern-creek",
    artworkVersion: "fern-creek",
    engineVersion: seededEngineVersion,
    grid: grid.id,
    seed: 23,
    order: Array.from({ length: grid.count }, (_, piece) => piece),
    placed: [],
  };
  const cut = createCut(grid, initial);
  const table = createTableGroups(cut, initial, undefined, true);
  const [x, y] = table.center(0);
  const first = table.dropOnWorkArea(0, [x - 600 * units, y])!;
  table.update(first.attempt);
  const [nextX, nextY] = table.center(1);
  const joined = table.dropOnWorkArea(1, [nextX - 600 * units, nextY])!;
  table.update(joined.attempt);
  const workspace = navigatorWorkspace(cut, table);
  const { count, moves } = gatherWorkspace(cut, workspace, {
    x: 0,
    y: 0,
    width: 1200,
    height: 900,
  });
  expect(count).toBe(2);
  const moved = table.relocate(moves)!;
  const record = recordAttemptMove(joined.attempt, moved, undefined);
  expect(record.kind).toBe("recorded");
  if (record.kind !== "recorded")
    throw new Error("Gather did not enter undo history");
  table.update(moved);
  const [entry] = navigatorWorkspace(cut, table);
  expect(entry.group.members).toEqual([0, 1]);
  expect(entry.pieces[1].x - entry.pieces[0].x).toBe(
    workspace[0].pieces[1].x - workspace[0].pieces[0].x,
  );
  expect(entry.pieces[0].x).toBeGreaterThan(0);
  const undone = stepAttemptHistory(moved, record.history, "undo");
  expect(undone.kind).toBe("applied");
  if (undone.kind !== "applied") throw new Error("Gather could not be undone");
  expect(undone.attempt.layout).toEqual(joined.attempt.layout);
});
