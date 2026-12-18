import { expect, type Page } from "@playwright/test";

export async function playSetup(page: Page) {
  await page.locator(".setup-play").click();
}

export async function placeSeeded(
  page: Page,
  piece: number,
  columns = 2,
  rows = 2,
) {
  const board = page.getByRole("button", { name: "Puzzle board", exact: true });
  await expect(board).toBeEnabled();
  await page.locator(`[data-piece="${piece}"]`).click();
  const { width, height } = (await board.boundingBox())!;
  await board.click({
    position: {
      x: (((piece % columns) + 0.5) * width) / columns,
      y: ((Math.floor(piece / columns) + 0.5) * height) / rows,
    },
  });
}
