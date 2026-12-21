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
  const size = count.toLocaleString("en-US");
  const option = page.getByRole("button", {
    name: new RegExp(`^${size} pieces,`),
  });
  if (!(await option.isVisible()))
    await page.getByText("More options", { exact: true }).click();
  await option.click();
  await button(page, `Play ${size} pieces`).click();
  await expect(board(page)).toBeEnabled();
}

async function capture(page: Page, info: TestInfo, name: string) {
  const path = info.outputPath(`${name}.png`);
  await page.screenshot({ path, scale: "css" });
  await info.attach(name, { path, contentType: "image/png" });
}

for (const [mode, count] of [
  ["Playroom", 20],
  ["Studio", 35],
  ["Studio", 48],
  ["Studio", 108],
  ["Studio", 150],
  ["Studio", 500],
  ["Workshop", 750],
  ["Workshop", 1000],
  ["Workshop", 1200],
  ["Workshop", 1500],
  ["Workshop", 2000],
  ["Workshop", 3000],
  ["Workshop", 4000],
] as const) {
  test(`${mode} ${count} shares the puzzle header and starts without a preview`, async ({
    page,
  }, info) => {
    if (info.project.name === "tablet")
      await page.setViewportSize({ width: 1133, height: 654 });
    await start(page, count);
    const toolbar = page.getByRole("region", { name: "Toolbar" });
    const identity = toolbar.locator(".puzzle-identity");
    await expect(
      identity.getByRole("heading", { name: "Dino Valley" }),
    ).toBeVisible();
    const progress = identity.locator(".table-progress");
    await expect(progress).toHaveText(`0 of ${count} pieces placed`);
    expect(
      await progress.evaluate((pill) => pill.scrollWidth <= pill.clientWidth),
    ).toBe(true);
    for (const name of ["Home", "Undo", "Redo"]) {
      const icon = toolbar.getByRole("button", { name, exact: true });
      await expect(icon.locator("svg")).toBeVisible();
      await expect(icon.locator("span")).toBeHidden();
    }
    if (mode === "Workshop")
      await expect(
        toolbar.getByRole("button", { name: "Navigator", exact: true }),
      ).toHaveAttribute("aria-expanded", "false");
    else await expect(page.locator("#board-reference")).toBeHidden();
    if (mode !== "Playroom") {
      const tray = page.getByRole("region", { name: "Loose pieces" });
      await expect(
        tray.locator(".studio-tray-card .studio-tray-heading"),
      ).toContainText("Pieces");
      await expect(tray.locator(".studio-tray-count")).toHaveText(
        `${count} left`,
      );
      const zoom = page.getByRole("group", {
        name: "Tray zoom",
        includeHidden: true,
      });
      await expect(zoom).toBeAttached();
      const columns = await tray
        .locator(".seeded-shelf-pieces")
        .evaluate(
          (element) =>
            getComputedStyle(element).gridTemplateColumns.split(" ").length,
        );
      expect(columns).toBe(info.project.name === "tablet" ? 4 : 3);
      if (mode === "Workshop") {
        await expect(
          tray.getByRole("group", { name: "Tray filter" }),
        ).toBeVisible();
        await expect(
          tray.getByRole("button", { name: "All", exact: true }),
        ).toHaveAttribute("aria-pressed", "true");
        await expect(
          toolbar.getByRole("button", { name: "Filters", exact: true }),
        ).toBeVisible();
        const grip = tray.getByRole("separator", { name: "Resize tray" });
        if (info.project.name === "tablet") {
          await expect(grip).toBeVisible();
          await expect(grip).toHaveAttribute("aria-valuenow", "28");
        } else {
          await expect(
            tray.getByRole("slider", { name: "Tray width" }),
          ).toBeVisible();
          await expect(zoom).toBeVisible();
        }
      }
      const pager = tray.getByRole("group", { name: "Tray pages" });
      await expect(
        pager.getByRole("button", { name: "Next tray page" }),
      ).toHaveText("→");
      await pager.getByRole("button", { name: "Next tray page" }).click();
      await expect(pager).toContainText("2 of ");
      await pager.getByRole("button", { name: "Previous tray page" }).click();
      await expect(pager).toContainText("1 of ");
      // Tray outlines keep one screen weight at every puzzle size.
      const ink = await tray
        .locator("canvas")
        .first()
        .evaluate((canvas: HTMLCanvasElement) => {
          const { data } = canvas
            .getContext("2d")!
            .getImageData(0, 0, canvas.width, canvas.height);
          let drawn = 0;
          let dark = 0;
          for (let i = 0; i < data.length; i += 4) {
            if (data[i + 3] < 200) continue;
            drawn++;
            if (data[i] < 80 && data[i + 1] < 90 && data[i + 2] < 110) dark++;
          }
          return dark / drawn;
        });
      expect(ink).toBeGreaterThan(0.02);
      expect(ink).toBeLessThan(0.25);
      if (info.project.name === "tablet") {
        const card = await tray
          .locator(".studio-tray-card")
          .evaluate((el) => el.getBoundingClientRect());
        expect([card.top, card.bottom]).toEqual([80, 614]);
        if (mode === "Workshop") {
          const heading = (await tray
            .locator(".studio-tray-heading")
            .boundingBox())!;
          const toggle = (await tray
            .getByRole("group", { name: "Tray filter" })
            .boundingBox())!;
          const pieces = (await tray.locator(".shelf-viewport").boundingBox())!;
          expect(toggle.y - heading.y - heading.height).toBeLessThanOrEqual(5);
          expect(pieces.y - toggle.y - toggle.height).toBeLessThanOrEqual(5);

          const surface = (await page
            .locator(".seeded-board-frame")
            .boundingBox())!;
          const picture = (await board(page).boundingBox())!;
          const available = Math.min(
            surface.width - 10,
            ((card.height - 10) * 4) / 3,
          );
          expect(picture.width).toBeCloseTo(available, 0);
          expect(picture.height).toBeCloseTo((picture.width * 3) / 4, 0);
        }
      }
    }
    await page.evaluate(() => window.scrollTo(0, 0));
    await capture(page, info, `${mode.toLowerCase()}-${count}-shared-header`);
    if (mode === "Playroom") {
      await expect(button(page, "Work area")).toHaveCount(0);
      await board(page).press("w");
      await expect(button(page, "Work surface")).toBeHidden();
      return;
    }
    const work = toolbar.getByRole("button", {
      name: "Work area",
      exact: true,
    });
    await expect(work.locator("svg")).toBeVisible();
    await expect(work.locator("span")).toBeHidden();
    await work.click();
    await expect(work).toHaveAttribute("aria-expanded", "true");
    await expect(button(page, "Work surface")).toBeVisible();
    await capture(
      page,
      info,
      `${mode.toLowerCase()}-${count}-shared-work-area`,
    );
    await work.click();
    await expect(work).toHaveAttribute("aria-expanded", "false");
    await expect(button(page, "Work surface")).toBeHidden();
    if (mode === "Studio") {
      await toolbar.getByRole("button", { name: "Reference picture" }).click();
      await expect(page.locator("#board-reference")).toBeVisible();
      await capture(page, info, `studio-${count}-shared-preview-open`);
    }
  });
}

test("Workshop tray zoom and width use the Studio controls", async ({
  page,
}, info) => {
  if (info.project.name === "tablet")
    await page.setViewportSize({ width: 1133, height: 654 });
  await start(page, 4000);
  const tray = page.getByRole("region", { name: "Loose pieces" });
  const card = tray.locator(".studio-tray-card");
  const initialWidth = (await card.boundingBox())!.width;
  const grip = tray.getByRole("separator", { name: "Resize tray" });
  if (await grip.isVisible()) {
    await grip.press("ArrowUp");
    await expect(grip).toHaveAttribute("aria-valuenow", "29");
    await button(page, "Tools").click();
  } else {
    await tray.getByRole("slider", { name: "Tray width" }).press("ArrowRight");
  }
  await expect
    .poll(async () => (await card.boundingBox())!.width)
    .toBeGreaterThan(initialWidth);
  await button(page, "Zoom in tray").click();
  await expect(page.locator("[data-zoom-value=trayZoom]")).toHaveText("125%");
  await capture(page, info, "workshop-4000-tray-zoom");
  if (await grip.isVisible()) await button(page, "Close tools").click();
  const filter = tray.getByRole("group", { name: "Tray filter" });
  const edges = filter.getByRole("button", { name: "Edges", exact: true });
  await edges.click();
  await expect(edges).toHaveAttribute("aria-pressed", "true");
  await expect(tray.locator(".studio-tray-count")).toHaveText("256 left");
  await button(page, "Filters").click();
  const dialog = page.getByRole("dialog", { name: "Filter pieces" });
  for (const name of ["Corner", "Edge"]) {
    await expect(
      dialog.getByRole("button", { name, exact: true }),
    ).toHaveAttribute("aria-pressed", "true");
  }
  await dialog.getByRole("button", { name: "4 tabs", exact: true }).click();
  await dialog.getByRole("button", { name: "Done" }).click();
  await filter.getByRole("button", { name: "Middle", exact: true }).click();
  await button(page, "Filters").click();
  await expect(
    dialog.getByRole("button", { name: "4 tabs", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(
    dialog.getByRole("button", { name: "Middle", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await dialog.getByRole("button", { name: "Done" }).click();
  await capture(page, info, "workshop-4000-tray-filter");
});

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
