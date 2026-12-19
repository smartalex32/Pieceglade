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

/** Playroom keeps grown-up tools behind More; open it when it is collapsed. */
export async function showMore(page: Page) {
  const more = page.getByRole("button", { name: "More", exact: true });
  if (
    (await more.count()) &&
    (await more.getAttribute("aria-expanded")) !== "true"
  )
    await more.click();
}
