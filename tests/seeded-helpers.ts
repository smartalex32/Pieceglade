import { expect, type Page } from "@playwright/test";

export async function playSetup(page: Page) {
  await page.locator(".setup-play").click();
}

export async function setHelpers(page: Page, open: boolean) {
  const toggle = page.getByRole("button", { name: "Helpers", exact: true });
  if (!(await toggle.isVisible())) return;
  const expanded = String(open);
  if ((await toggle.getAttribute("aria-expanded")) === expanded) return;
  await (
    open
      ? toggle
      : page.getByRole("button", { name: "Close Helpers", exact: true })
  ).press("Enter");
  await expect(toggle).toHaveAttribute("aria-expanded", expanded);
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

/** Open the table tools when they are collapsed. */
export async function showMore(page: Page) {
  await expect(
    page.getByRole("button", { name: "Puzzle board", exact: true }),
  ).toBeEnabled();
  const more = page.getByRole("button", { name: /^(More|Tools|Helpers)$/ });
  if (
    (await more.isVisible()) &&
    (await more.getAttribute("aria-expanded")) !== "true"
  ) {
    const scroll = await page.evaluate(() => window.scrollY);
    await more.click();
    await expect(more).toHaveAttribute("aria-expanded", "true");
    // Opening More reveals the tools; keep the table where the test left it.
    await page.evaluate((y) => window.scrollTo(0, y), scroll);
  }
}

/** Close More so the board and tray take pointer input again. */
export async function hideMore(page: Page) {
  const more = page.getByRole("button", { name: /^(More|Tools|Helpers)$/ });
  if (
    (await more.isVisible()) &&
    (await more.getAttribute("aria-expanded")) === "true"
  ) {
    await page
      .getByRole("button", { name: /^(Close More|Close tools|Close Helpers)$/ })
      .click();
    await expect(more).toHaveAttribute("aria-expanded", "false");
  }
}
