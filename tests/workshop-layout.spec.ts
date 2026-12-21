import { expect, test, type Page, type TestInfo } from "@playwright/test";

const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });
const idle = (page: Page) =>
  expect(page.locator("#app")).not.toHaveAttribute("aria-busy", "true");
const board = (page: Page) => button(page, "Puzzle board");

async function start(page: Page, count = 750) {
  await page.goto("/");
  await button(page, "See all 12 collections").click();
  await page
    .getByRole("navigation", { name: "Collections" })
    .getByRole("button", { name: /^Dinosaurs/ })
    .click();
  await button(page, "Play Dino Valley").click();
  await page.getByText("More options", { exact: true }).click();
  const size = count.toLocaleString("en-US");
  await page
    .getByRole("button", { name: new RegExp(`^${size} pieces,`) })
    .click();
  await button(page, `Play ${size} pieces`).click();
  await expect(board(page)).toBeEnabled();
}

async function capture(page: Page, info: TestInfo, name: string) {
  const path = info.outputPath(`${name}.png`);
  await page.screenshot({ path, scale: "css" });
  await info.attach(name, { path, contentType: "image/png" });
}

test("Workshop keeps history, Navigator and Tools in the toolbar", async ({
  page,
}, info) => {
  if (info.project.name === "tablet")
    await page.setViewportSize({ width: 1133, height: 654 });
  await start(page);
  const toolbar = page.getByRole("region", { name: "Toolbar" });
  await expect(toolbar.locator(".connected-count")).toHaveText("0 connected");
  await expect(
    toolbar.getByRole("button", { name: "Work area" }),
  ).toBeVisible();
  await expect(
    toolbar.getByRole("button", { name: "Filters" }).locator("svg"),
  ).toBeVisible();
  await expect(page.locator(".table-status .save-note")).toBeHidden();
  await expect(page.locator(".seeded-play-area .workshop-tools")).toHaveCount(
    0,
  );
  await expect(toolbar.locator(".table-progress")).toBeVisible();
  await expect(button(page, "Mix up")).toHaveCount(0);
  if (info.project.name === "tablet")
    expect(
      await toolbar
        .locator(".table-progress")
        .evaluate((pill) => pill.scrollWidth <= pill.clientWidth),
    ).toBe(true);
  await expect(page.locator(".table-status .connected-count")).toHaveCount(0);
  await expect(
    toolbar.getByRole("button", { name: "Undo" }).locator("svg"),
  ).toBeVisible();
  await expect(
    toolbar.getByRole("button", { name: "Redo" }).locator("svg"),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Enter Focus" })).toHaveCount(
    0,
  );
  await capture(page, info, "workshop-toolbar");
  const workArea = toolbar.getByRole("button", { name: "Work area" });
  const workSurface = button(page, "Work surface");
  await workArea.click();
  await expect(workSurface).toBeVisible();
  await expect(page.locator("#work-instructions")).toHaveClass(
    /visually-hidden/,
  );
  await capture(page, info, "workshop-work-area");
  await workArea.click();
  await expect(workSurface).toBeHidden();
  const more = button(page, "Tools");
  await expect(more).toBeVisible();
  {
    const morePanel = page.getByRole("region", { name: "More table tools" });
    const cells = morePanel.getByRole("region", { name: "Cell placement" });
    const scanLauncher = cells.getByRole("button", { name: "Scan pieces" });
    await more.click();
    await expect(button(page, "Close tools")).toBeFocused();
    await expect(
      morePanel.getByRole("heading", { name: "Table tools" }),
    ).toBeVisible();
    const instructions = morePanel.getByText("How to play", { exact: true });
    await expect(morePanel.locator("#board-instructions")).toBeHidden();
    await expect(
      morePanel.locator(".workshop-selection-tools"),
    ).toHaveJSProperty("open", false);
    expect(await morePanel.evaluate((panel) => panel.scrollTop)).toBe(0);
    if (info.project.name === "tablet")
      await expect(scanLauncher).toBeInViewport();
    await capture(page, info, "workshop-more");
    await instructions.press("Enter");
    await expect(morePanel.locator("#board-instructions")).toBeVisible();
    await instructions.press("Enter");
    const trigger = (await more.boundingBox())!;
    const panel = (await morePanel.boundingBox())!;
    expect(panel.y).toBeGreaterThanOrEqual(trigger.y + trigger.height);
    expect(panel.x + panel.width).toBeCloseTo(trigger.x + trigger.width, 0);
    await scanLauncher.press("Enter");
    const scan = page.getByRole("dialog", { name: "Scan pieces" });
    await expect(scan).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(scan).toBeHidden();
    await expect(scanLauncher).toBeFocused();
    await expect(more).toHaveAttribute("aria-expanded", "true");
    await button(page, "Close tools").click();
    await expect(more).toBeFocused();
    if (info.project.name === "tablet")
      expect(await page.evaluate(() => scrollY)).toBe(0);
    await idle(page);
  }
});

test("Workshop starts with a faint ghost and wheel zoom stops at Fit", async ({
  page,
}, info) => {
  await start(page);
  const layer = page.locator(".board-layer");
  await expect(page.locator('.board-help select[name="ghost"]')).toHaveValue(
    "Faint",
  );
  const wheel = (deltaY: number) =>
    board(page).dispatchEvent("wheel", { deltaY, clientX: 250, clientY: 250 });
  await wheel(-240);
  await expect(layer).not.toHaveCSS("transform", "matrix(1, 0, 0, 1, 0, 0)");
  await wheel(4000);
  await wheel(4000);
  await expect(layer).toHaveCSS("transform", "matrix(1, 0, 0, 1, 0, 0)");
  await capture(page, info, "workshop-faint-fit");
});

test("4,000-piece Workshop keeps its tools available in a fitted iPad view", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "tablet", "Fitted iPad layout");
  await page.setViewportSize({ width: 1133, height: 654 });
  await start(page, 4000);
  const toolbar = page.getByRole("region", { name: "Toolbar" });
  const progress = toolbar.locator(".table-progress");
  await expect(progress).toContainText("4000");
  expect(
    await progress.evaluate((pill) => pill.scrollWidth <= pill.clientWidth),
  ).toBe(true);

  await expect(
    toolbar.getByRole("button", { name: "Tools", exact: true }),
  ).toBeVisible();
  await expect(
    toolbar.getByRole("button", { name: /Navigator/ }),
  ).toBeVisible();
  await capture(page, info, "workshop-4000-toolbar");
});
