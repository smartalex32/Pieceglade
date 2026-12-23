import { expect, type Locator, type Page } from "@playwright/test";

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

/** Start the four-piece starter puzzle used by legacy board tests. */
export async function startJustPlay(
  page: Page,
  input: "pointer" | "keyboard" = "pointer",
) {
  const button = page.getByRole("button", { name: "Just play", exact: true });
  const play = page.getByRole("button", { name: "Play 4 pieces", exact: true });
  if (input === "keyboard") await button.press("Enter");
  else await button.click();
  await expect(page.locator(".puzzle-setup[open]")).toBeVisible();
  if (!(await play.isVisible())) await chooseSetupSize(page, 4);
  if (input === "keyboard") await play.press("Enter");
  else await play.click();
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

/** Tap a puzzle target away from the viewport edges reserved for system gestures. */
export async function tapPuzzleAt(
  target: Locator,
  fraction = { x: 0.5, y: 0.5 },
) {
  await target.scrollIntoViewIfNeeded();
  const point = await target.evaluate((node, fraction) => {
    const viewport = window.visualViewport!;
    const pointOnTarget = () => {
      const rect = node.getBoundingClientRect();
      return {
        x: rect.left + rect.width * fraction.x,
        y: rect.top + rect.height * fraction.y,
      };
    };
    const { y } = pointOnTarget();
    if (
      y < viewport.offsetTop + 25 ||
      y > viewport.offsetTop + viewport.height - 25
    )
      window.scrollBy({
        top: y - viewport.offsetTop - viewport.height / 2,
        behavior: "instant",
      });
    const point = pointOnTarget();
    return {
      ...point,
      reachable:
        point.x >= viewport.offsetLeft + 24 &&
        point.x <= viewport.offsetLeft + viewport.width - 24 &&
        point.y >= viewport.offsetTop + 24 &&
        point.y <= viewport.offsetTop + viewport.height - 24,
      targetAtPoint: node.contains(document.elementFromPoint(point.x, point.y)),
    };
  }, fraction);
  expect(point, "Puzzle point should accept touch input").toMatchObject({
    reachable: true,
    targetAtPoint: true,
  });
  await target.page().touchscreen.tap(point.x, point.y);
}

/** Reuse a finished picture's cut from its attempt history. */
export async function reshuffleFinishedPicture(
  page: Page,
  title = "Dino Valley",
) {
  await page
    .locator(".finish")
    .getByRole("button", { name: "Home", exact: true })
    .click();
  await page
    .getByRole("navigation", { name: "Main navigation" })
    .getByRole("button", { name: /^(Puzzles)$/ })
    .click();
  // A second attempt at the same picture changes the card's label.
  const picture = page.getByRole("button", {
    name: new RegExp(`^(See finished puzzle|Choose an attempt): ${title}$`),
  });
  if (!(await picture.isVisible()))
    await page
      .getByRole("navigation", { name: "Collections" })
      .getByRole("button", { name: /^Dinosaurs/ })
      .click();
  await picture.click();
  await page.getByRole("button", { name: "New shuffle", exact: true }).click();
}
