import { expect, test } from "@playwright/test";
import { gridPresets } from "../src/puzzle-grids";

test("every puzzle size uses the exact board grid from the spec", () => {
  expect(
    gridPresets.map(({ count, columns, rows, mode }) => [
      count,
      columns,
      rows,
      mode,
    ]),
  ).toEqual([
    [4, 2, 2, "Playroom"],
    [6, 3, 2, "Playroom"],
    [12, 4, 3, "Playroom"],
    [20, 5, 4, "Playroom"],
    [24, 6, 4, "Playroom"],
    [35, 7, 5, "Studio"],
    [48, 8, 6, "Studio"],
    [70, 10, 7, "Studio"],
    [108, 12, 9, "Studio"],
    [150, 15, 10, "Studio"],
    [192, 16, 12, "Studio"],
    [300, 20, 15, "Studio"],
    [500, 25, 20, "Studio"],
    [750, 30, 25, "Workshop"],
    [1000, 40, 25, "Workshop"],
    [1200, 40, 30, "Workshop"],
    [1500, 50, 30, "Workshop"],
    [2000, 50, 40, "Workshop"],
    [3000, 60, 50, "Workshop"],
    [4000, 80, 50, "Workshop"],
  ]);
});
