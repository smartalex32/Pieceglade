import { expect, type Page } from "@playwright/test";

/** Pick an exact size in the open setup, expanding More options when it is not a quick size. */
export async function chooseSetupSize(page: Page, count: number) {
  const dialog = page.locator(".puzzle-setup[open]");
  const name = new RegExp(`^${count.toLocaleString("en-US")} pieces,`);
  await expect(dialog.locator(".setup-quick")).toBeAttached();
  if (
    !(await dialog
      .locator(".setup-quick")
      .getByRole("button", { name })
      .count())
  )
    await dialog.getByRole("button", { name: "More options" }).click();
  await dialog.getByRole("button", { name }).click();
}

export async function playSetup(page: Page) {
  await page.locator(".puzzle-setup[open] .setup-play").click();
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

/** Open the Workshop selection controls. */
export async function showMore(page: Page) {
  await expect(
    page.getByRole("button", { name: "Puzzle board", exact: true }),
  ).toBeEnabled();
  const selection = page.getByRole("button", {
    name: "Selection",
    exact: true,
  });
  if (
    (await selection.isVisible()) &&
    (await selection.getAttribute("aria-expanded")) !== "true"
  ) {
    await selection.click();
    await expect(selection).toHaveAttribute("aria-expanded", "true");
  }
}

/** Close Workshop selection so the board and tray take pointer input again. */
export async function hideMore(page: Page) {
  const selection = page.getByRole("button", {
    name: "Selection",
    exact: true,
  });
  if (
    (await selection.isVisible()) &&
    (await selection.getAttribute("aria-expanded")) === "true"
  ) {
    await page
      .getByRole("button", { name: "Close selection", exact: true })
      .click();
    await expect(selection).toHaveAttribute("aria-expanded", "false");
  }
}
