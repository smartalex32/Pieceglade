import {
  expect,
  test,
  type Locator,
  type Page,
  type TestInfo,
} from "@playwright/test";

const button = (page: Page | Locator, name: string) =>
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
    const title = identity.getByRole("heading", { name: "Dino Valley" });
    const progress = identity.locator(".table-progress");
    await expect(title).toBeVisible();
    await expect(progress).toHaveText(`0 of ${count} pieces placed`);
    await expect(progress).toHaveCSS("font-size", "14px");
    await expect(progress).toHaveCSS("min-block-size", "42px");
    if (info.project.name === "tablet")
      await expect(title).toHaveCSS("font-size", "22.4px");
    expect(
      await progress.evaluate((pill) => pill.scrollWidth <= pill.clientWidth),
    ).toBe(true);
    for (const name of ["Home", "Undo", "Redo"]) {
      const icon = toolbar.getByRole("button", { name, exact: true });
      await expect(icon.locator("svg")).toBeVisible();
      await expect(icon.locator("span")).toBeHidden();
    }
    await expect(page.locator("#board-reference")).toBeHidden();
    await expect(
      toolbar.getByRole("button", { name: "Settings", exact: true }),
    ).toBeVisible();
    if (mode !== "Playroom") {
      const tray = page.getByRole("region", { name: "Loose pieces" });
      await expect(
        tray.locator(".studio-tray-card .studio-tray-heading"),
      ).toContainText("Pieces");
      await expect(tray.locator(".studio-tray-count")).toHaveText(
        `${count} left`,
      );
      const zoom = tray.getByRole("button", { name: "Zoom in tray" });
      await expect(zoom).toBeVisible();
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
        expect(card.top).toBeGreaterThanOrEqual(0);
        expect(card.bottom).toBeLessThanOrEqual(654);
        if (mode === "Workshop") {
          const heading = (await tray
            .locator(".studio-tray-heading")
            .boundingBox())!;
          const toggle = (await tray
            .getByRole("group", { name: "Tray filter" })
            .boundingBox())!;
          const pieces = (await tray.locator(".shelf-viewport").boundingBox())!;
          expect(toggle.y).toBeGreaterThanOrEqual(
            heading.y + heading.height - 1,
          );
          expect(pieces.y).toBeGreaterThanOrEqual(toggle.y + toggle.height - 1);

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
    for (const surface of [grip, board(page)])
      await expect(surface).toHaveCSS(
        "-webkit-tap-highlight-color",
        "rgba(0, 0, 0, 0)",
      );
    await grip.tap();
    await expect(grip).toHaveAttribute("aria-valuenow", "28");
    await grip.press("ArrowUp");
    await expect(grip).toHaveAttribute("aria-valuenow", "29");
  } else {
    await tray.getByRole("slider", { name: "Tray width" }).press("ArrowRight");
  }
  await expect
    .poll(async () => (await card.boundingBox())!.width)
    .toBeGreaterThan(initialWidth);
  await button(page, "Zoom in tray").click();
  await expect(page.locator("[data-zoom-value=trayZoom]")).toHaveText("125%");
  await capture(page, info, "workshop-4000-tray-zoom");
  const filter = tray.getByRole("group", { name: "Tray filter" });
  const edges = filter.getByRole("button", { name: "Edges", exact: true });
  await edges.click();
  await expect(edges).toHaveAttribute("aria-pressed", "true");
  await expect(tray.locator(".studio-tray-count")).toHaveText("256 left");
  const filterMenu = button(page, "Filters");
  await expect(filterMenu).toHaveAccessibleDescription("No active filters");
  await filterMenu.click();
  const dialog = page.getByRole("dialog", { name: "Filter pieces" });
  await expect(dialog.locator("legend")).toHaveText(["Shape", "Status"]);
  await expect(button(dialog, "Clear filters")).toBeDisabled();
  // The tray-width slider press scrolls the page; an empty tray is shorter and
  // would clamp that scroll, so compare both states from the top of the page.
  await page.evaluate(() => window.scrollTo(0, 0));
  const stripTop = (await filter.boundingBox())!.y;
  await dialog.getByRole("button", { name: "4 tabs", exact: true }).click();
  await dialog.getByRole("button", { name: "Done" }).click();
  await expect(tray.locator(".studio-tray-empty")).toBeVisible();
  expect((await filter.boundingBox())!.y).toBeCloseTo(stripTop, 0);
  await filter.getByRole("button", { name: "Middle", exact: true }).click();
  await button(page, "Filters").click();
  await expect(
    dialog.getByRole("button", { name: "4 tabs", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await button(dialog, "Clear filters").click();
  await button(dialog, "Done").click();
  await expect(
    filter.getByRole("button", { name: "Middle", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(tray.locator(".studio-tray-count")).toHaveText("3744 left");
  await capture(page, info, "workshop-4000-tray-filter");
  await button(filter, "Middle").press("Escape");
  await expect(button(filter, "All")).toHaveAttribute("aria-pressed", "true");
});

test("Workshop header keeps its height as elapsed time gains digits", async ({
  page,
}, info) => {
  if (info.project.name === "tablet")
    await page.setViewportSize({ width: 1133, height: 654 });
  await start(page, 4000);
  const timer = page.locator(".table-timer");
  const layout = () =>
    page.evaluate(() => {
      const heading = document.querySelector(".puzzle-header h1")!;
      return {
        header: document
          .querySelector(".puzzle-header")!
          .getBoundingClientRect().height,
        tray: document
          .querySelector(".studio-tray-card")!
          .getBoundingClientRect().top,
        timer: document.querySelector(".table-timer")!.getBoundingClientRect()
          .height,
        titleFits: heading.scrollWidth <= heading.clientWidth,
      };
    });
  await expect(timer).toBeVisible();
  const before = await layout();
  expect(before.titleFits).toBe(true);
  // Labels follow activeTimeLabel. A phone's one-line budget at 4000 pieces
  // holds seconds and minutes; hours may wrap there.
  const labels = ["59 s", "59 m"];
  if (info.project.name !== "phone") labels.push("12 h 59 m");
  for (const label of labels) {
    await timer.evaluate((element, text) => {
      element.lastElementChild!.textContent = text;
    }, label);
    expect({ label, ...(await layout()) }).toEqual({ label, ...before });
  }
});

test("Workshop keeps history and Settings in the toolbar", async ({
  page,
}, info) => {
  if (info.project.name === "tablet")
    await page.setViewportSize({ width: 1133, height: 654 });
  await start(page);
  const toolbar = page.getByRole("region", { name: "Toolbar" });
  await expect(toolbar.locator(".connected-count")).toHaveCount(0);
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
  const settings = button(page, "Settings");
  await expect(settings).toBeEnabled();
  await settings.press("Enter");
  const dialog = page.getByRole("dialog", { name: "Settings" });
  await expect(dialog.getByRole("heading", { name: "Settings" })).toBeFocused();
  await expect(
    dialog.getByRole("switch", { name: "Forgiving snap" }),
  ).toHaveCount(0);
  await capture(page, info, "workshop-settings");
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(settings).toBeFocused();
  await idle(page);
});

test("Workshop starts with a faint ghost and wheel zoom stops at Fit", async ({
  page,
}, info) => {
  await start(page);
  const layer = page.locator(".board-layer");
  await expect(button(page, "Faint ghost")).toHaveAttribute(
    "aria-pressed",
    "true",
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
    toolbar.getByRole("button", { name: "Settings", exact: true }),
  ).toBeVisible();
  await expect(
    toolbar.getByRole("button", { name: "Selection", exact: true }),
  ).toHaveCount(0);
  const titleBox = (await toolbar.getByRole("heading").boundingBox())!;
  const progressBox = (await progress.boundingBox())!;
  const timerBox = (await toolbar.locator(".table-timer").boundingBox())!;
  expect(titleBox.x + titleBox.width).toBeLessThan(progressBox.x);
  expect(progressBox.x + progressBox.width).toBeLessThan(timerBox.x);
  expect(
    Math.abs(
      titleBox.y + titleBox.height / 2 - (timerBox.y + timerBox.height / 2),
    ),
  ).toBeLessThan(3);
  await capture(page, info, "workshop-4000-toolbar");

  await toolbar.getByRole("button", { name: "Work area" }).click();
  const work = button(page, "Work surface");
  await expect(work).toBeVisible();
  const workBox = (await work.boundingBox())!;
  expect(workBox.height).toBeGreaterThan(460);
  expect(workBox.y + workBox.height).toBeLessThanOrEqual(654);

  const fit = button(page, "Fit board");
  const minimap = page.locator(".board-minimap");
  await expect(fit).toBeHidden();
  await board(page).press("+");
  await expect(minimap).toBeVisible();
  await expect(fit).toBeVisible();
  const mapBox = (await minimap.boundingBox())!;
  const fitBox = (await fit.boundingBox())!;
  expect(Math.abs(mapBox.x - fitBox.x)).toBeGreaterThan(100);
  expect(Math.abs(mapBox.y - fitBox.y)).toBeGreaterThan(100);
  await capture(page, info, "workshop-4000-work-area-and-reset");
  await fit.click();
  await expect(fit).toBeHidden();
  await expect(minimap).toBeHidden();
});
