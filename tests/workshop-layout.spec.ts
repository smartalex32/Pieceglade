import { startJustPlay } from "./seeded-helpers";
import { findGrid } from "../src/puzzle-grids";
import { tabPadding } from "../src/seeded-cut";
import { openHomeSettings } from "./home-settings";
import {
  expect,
  test,
  type Locator,
  type Page,
  type TestInfo,
} from "./layout-test";

const button = (page: Page | Locator, name: string) =>
  page.getByRole("button", { name, exact: true });
const idle = (page: Page) =>
  expect(page.locator("#app")).not.toHaveAttribute("aria-busy", "true");
const board = (page: Page) => button(page, "Puzzle board");

async function start(page: Page, count = 750, picture = "Dino Valley") {
  await page.goto("/");
  await button(page, "See all 12 collections").click();
  await page
    .getByRole("navigation", { name: "Collections" })
    .getByRole("button", {
      name: picture === "Cosmic Cliffs" ? /^Space/ : /^Dinosaurs/,
    })
    .click();
  await button(page, `Play ${picture}`).click();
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
  ["Workshop", 1008],
  ["Workshop", 1200],
  ["Workshop", 1530],
  ["Workshop", 2000],
  ["Workshop", 3024],
  ["Workshop", 4015],
] as const) {
  test(`${mode} ${count} shares the puzzle header and starts without a preview`, async ({
    page,
  }, info) => {
    if (info.project.name === "tablet")
      await page.setViewportSize({ width: 1133, height: 654 });
    if (mode !== "Playroom")
      await page.addInitScript(() => {
        const stroke = CanvasRenderingContext2D.prototype.stroke;
        CanvasRenderingContext2D.prototype.stroke = function (
          ...paths: [] | [Path2D]
        ) {
          if (this.canvas.parentElement?.hasAttribute("data-piece")) {
            const { a, b } = this.getTransform();
            this.canvas.dataset.outlineRatio = String(
              (this.lineWidth * Math.hypot(a, b)) / this.canvas.width,
            );
          }
          Reflect.apply(stroke, this, paths);
        };
      });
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
      await expect(tray.locator(".studio-tray-heading")).toHaveCount(0);
      await expect(button(tray, "All")).toHaveText(`All · ${count}`);
      const zoom = tray.getByRole("button", { name: "Zoom in tray" });
      await expect(zoom).toBeVisible();
      const columns = await tray
        .locator(".seeded-shelf-pieces")
        .evaluate(
          (element) =>
            getComputedStyle(element).gridTemplateColumns.split(" ").length,
        );
      expect(columns).toBe(
        info.project.name === "tablet"
          ? mode === "Workshop"
            ? 5
            : 4
          : info.project.name === "desktop" &&
              (count <= 48 || mode === "Workshop")
            ? 4
            : 3,
      );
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
        await expect(grip).toBeVisible();
        await expect(grip).toHaveAttribute("aria-valuenow", "28");
        await expect(
          tray.getByRole("slider", { name: "Tray width" }),
        ).toHaveCount(0);
      }
      const pager = tray.getByRole("group", { name: "Tray pages" });
      await expect(
        pager.getByRole("button", { name: "Next tray page" }).locator("svg"),
      ).toHaveCSS("width", "24px");
      await tray.screenshot({ path: info.outputPath("tray-pages.png") });
      await pager.getByRole("button", { name: "Next tray page" }).click();
      await expect(pager).toContainText("2 of ");
      await pager.getByRole("button", { name: "Previous tray page" }).click();
      await expect(pager).toContainText("1 of ");
      // Compare with the three-pixel outline of a 138-pixel Studio tile.
      const tile = tray.locator("[data-piece] canvas").first();
      await expect
        .poll(async () => Number(await tile.getAttribute("data-outline-ratio")))
        .toBeCloseTo(3 / 138, 5);
      if (info.project.name === "tablet") {
        const card = await tray
          .locator(".studio-tray-card")
          .evaluate((el) => el.getBoundingClientRect());
        expect(card.top).toBeGreaterThanOrEqual(0);
        expect(card.bottom).toBeLessThanOrEqual(654);
        if (mode === "Workshop") {
          const tiles = tray.locator(".seeded-shelf-pieces");
          await expect(tiles).toHaveCSS("gap", "2px");
          expect(await tiles.locator("button").count()).toBeGreaterThan(16);
          const toggle = (await tray
            .getByRole("group", { name: "Tray filter" })
            .boundingBox())!;
          const pieces = (await tray.locator(".shelf-viewport").boundingBox())!;
          expect(toggle.y - card.top).toBeLessThanOrEqual(12);
          expect(pieces.y).toBeGreaterThanOrEqual(toggle.y + toggle.height - 1);

          const surface = (await page
            .locator(".seeded-board-frame")
            .boundingBox())!;
          const picture = (await board(page).boundingBox())!;
          const available = Math.min(
            surface.width - 10,
            ((card.height - 10) * 4) / 3,
          );
          // The tray card and board can round the fitted height independently.
          expect(Math.abs(picture.width - available)).toBeLessThanOrEqual(4);
          expect(picture.height).toBeCloseTo((picture.width * 3) / 4, 0);
        }
      }
    }
    await page.evaluate(() => window.scrollTo(0, 0));
    await capture(page, info, `${mode.toLowerCase()}-${count}-shared-header`);
    await expect(button(page, "Work area")).toHaveCount(0);
    const returnLoose = button(page, "Return loose pieces to tray");
    if (mode === "Playroom") await expect(returnLoose).toHaveCount(0);
    else await expect(returnLoose).toBeDisabled();
    if (mode === "Studio") {
      await toolbar.getByRole("button", { name: "Reference picture" }).click();
      await expect(page.locator("#board-reference")).toBeVisible();
      await capture(page, info, `studio-${count}-shared-preview-open`);
    }
  });
}

test("Workshop tray zoom and width use the Studio controls", async ({
  page,
  isMobile,
}, info) => {
  if (info.project.name === "tablet")
    await page.setViewportSize({ width: 1133, height: 654 });
  await start(page, 4015);
  const tray = page.getByRole("region", { name: "Loose pieces" });
  const card = tray.locator(".studio-tray-card");
  const initialWidth = (await card.boundingBox())!.width;
  const grip = tray.getByRole("separator", { name: "Resize tray" });
  for (const surface of [grip, board(page)])
    await expect(surface).toHaveCSS(
      "-webkit-tap-highlight-color",
      "rgba(0, 0, 0, 0)",
    );
  if (isMobile) await grip.tap();
  else await grip.click();
  await expect(grip).toHaveAttribute("aria-valuenow", "28");
  await grip.press("ArrowUp");
  await expect(grip).toHaveAttribute("aria-valuenow", "29");
  await expect
    .poll(async () => (await card.boundingBox())!.width)
    .toBeGreaterThan(initialWidth);
  await button(page, "Zoom in tray").click();
  await expect(page.locator("[data-zoom-value=trayZoom]")).toHaveText("125%");
  await capture(page, info, "workshop-4015-tray-zoom");
  const filter = tray.getByRole("group", { name: "Tray filter" });
  const edges = filter.getByRole("button", { name: "Edges", exact: true });
  await edges.click();
  await expect(edges).toHaveAttribute("aria-pressed", "true");
  await expect(edges).toHaveText("Edges · 252");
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
  await expect(button(filter, "Middle")).toHaveText("Middle · 3763");
  await capture(page, info, "workshop-4015-tray-filter");
  await button(filter, "Middle").press("Escape");
  await expect(button(filter, "All")).toHaveAttribute("aria-pressed", "true");
});

test("Workshop header keeps its height as elapsed time gains digits", async ({
  page,
}, info) => {
  if (info.project.name === "tablet")
    await page.setViewportSize({ width: 1133, height: 654 });
  await start(page, 4015);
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
  await expect(toolbar.getByRole("button", { name: "Work area" })).toHaveCount(
    0,
  );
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

for (const count of [35, 750]) {
  test(`${count} pieces use the board for loose moves and return pieces to the tray`, async ({
    page,
  }, info) => {
    if (info.project.name === "tablet")
      await page.setViewportSize({ width: 1133, height: 654 });
    await start(page, count);
    const source = page.locator(".seeded-shelf [data-piece]").first();
    const piece = Number(await source.getAttribute("data-piece"));
    const returnLoose = button(page, "Return loose pieces to tray");
    const puzzle = board(page);
    const [columns, rows] = count === 35 ? [7, 5] : [30, 25];
    const cell = (piece + Math.floor(count / 2)) % count;
    const { width, height } = (await puzzle.boundingBox())!;
    const position = {
      x: (((cell % columns) + 0.5) * width) / columns,
      y: ((Math.floor(cell / columns) + 0.5) * height) / rows,
    };
    await expect(button(page, "Work area")).toHaveCount(0);
    if (info.project.name === "desktop" || info.project.name === "tablet") {
      await source.dragTo(puzzle, { targetPosition: position });
    } else {
      await source.click();
      await expect(source).toHaveAttribute("aria-pressed", "true");
      await puzzle.click({ position });
    }
    await idle(page);
    await expect(returnLoose).toBeEnabled();
    await expect(page.locator(".group-feedback")).toHaveText(
      "Loose piece on the board.",
    );
    await expect(page.locator(".table-progress")).toHaveText(
      `0 of ${count} pieces placed`,
    );
    const keyboardPicker = page.getByLabel("Piece on board");
    await expect(
      keyboardPicker.locator(`option[value="${piece}"]`),
    ).toHaveCount(1);
    await expect(keyboardPicker.locator("..")).toHaveCSS(
      "clip-path",
      "inset(50%)",
    );
    await expect
      .poll(async () => (await puzzle.boundingBox())?.height)
      .toBeCloseTo(height, 0);
    await capture(page, info, `board-${count}-loose-piece`);
    if (info.project.name === "desktop") {
      await keyboardPicker.focus();
      await expect(keyboardPicker).toBeInViewport();
      await expect(keyboardPicker.locator("..")).toHaveCSS("clip-path", "none");
      await capture(page, info, `board-${count}-keyboard-picker`);
    }
    await page.reload();
    await button(page, "Continue Guest table").click();
    await expect(returnLoose).toBeEnabled();
    const tray = page.locator(".studio-tray-card");
    const viewportHeight = page.viewportSize()!.height;
    const fraction = { x: position.x / width, y: position.y / height };
    await puzzle.evaluate((element, fractionY) => {
      const bounds = element.getBoundingClientRect();
      const y = bounds.top + bounds.height * fractionY;
      if (y < 24 || y > innerHeight - 24)
        window.scrollBy({ top: y - innerHeight / 2, behavior: "instant" });
    }, fraction.y);
    const boardBounds = (await puzzle.boundingBox())!;
    await page.mouse.move(
      boardBounds.x + boardBounds.width * fraction.x,
      boardBounds.y + boardBounds.height * fraction.y,
    );
    await page.mouse.down();
    const trayBounds = (await tray.boundingBox())!;
    const trayX = trayBounds.x + trayBounds.width * 0.12;
    if (trayBounds.y + 64 >= viewportHeight) {
      await page.mouse.move(trayX, viewportHeight - 8, { steps: 8 });
      await expect(page.locator(".tray-scroll-hint")).toBeVisible();
      await capture(page, info, `board-${count}-tray-scroll-hint`);
      await expect
        .poll(async () => (await tray.boundingBox())!.y)
        .toBeLessThan(viewportHeight - 64);
    }
    const trayY = Math.max(28, (await tray.boundingBox())!.y + 16);
    await page.mouse.move(trayX, trayY);
    await expect(page.locator(".held-piece")).toBeVisible();
    const dropHint = tray.getByText(
      "Drop here to return the piece to the tray",
      { exact: true },
    );
    await expect(dropHint).toBeInViewport({ ratio: 1 });
    await capture(page, info, `board-${count}-tray-drop-target`);
    await page.mouse.up();
    await expect(dropHint).toBeHidden();
    await expect(returnLoose).toBeDisabled();
    await expect(
      page.locator(`.seeded-shelf [data-piece="${piece}"]`),
    ).toBeVisible();
    await capture(page, info, `board-${count}-piece-returned`);
    await button(page, "Undo").click();
    await expect(returnLoose).toBeEnabled();
    await returnLoose.click();
    await expect(returnLoose).toBeDisabled();
    if (info.project.name === "desktop" || info.project.name === "tablet") {
      const { width, height } = (await puzzle.boundingBox())!;
      await page
        .locator(`.seeded-shelf [data-piece="${piece}"]`)
        .dragTo(puzzle, {
          targetPosition: {
            x: (((piece % columns) + 0.86) * width) / columns,
            y: ((Math.floor(piece / columns) + 0.5) * height) / rows,
          },
        });
      await expect(page.locator(".table-progress")).toHaveText(
        `1 of ${count} pieces placed`,
      );
      await expect(page.locator(".placement-cue")).toHaveCSS(
        "clip-path",
        "inset(50%)",
      );
      await capture(page, info, `board-${count}-forgiving-snap`);
    }
  });
}

for (const count of [750, 4015]) {
  for (const mode of ["Default", "Thick outlines", "High contrast"]) {
    test(`Workshop ${count} outlines leave room for tabs with ${mode}`, async ({
      page,
    }, info) => {
      test.skip(
        info.project.name !== "tablet",
        "Captures Workshop in iPad landscape",
      );
      await page.setViewportSize({ width: 1133, height: 654 });
      if (mode !== "Default") {
        await page.goto("/");
        await openHomeSettings(page);
        await button(page, "Player preferences").click();
        const preferences = page.getByRole("dialog", {
          name: "Player preferences",
        });
        await preferences.getByRole("switch", { name: mode }).check();
        await button(preferences, "Save preferences").click();
        await expect(preferences).toBeHidden();
      }
      await start(page, count);
      const guide = board(page).locator(".workshop-board-guides");
      await expect(guide).toBeHidden();
      await button(page, "Outlines").click();
      await expect(guide).toBeVisible();
      await expect(guide).toHaveAttribute("viewBox", "0 0 1200 900");
      await expect(board(page).locator("canvas").first()).toHaveAttribute(
        "width",
        "2400",
      );
      const width = Number(
        await guide.locator("use").first().getAttribute("stroke-width"),
      );
      expect(width).toBeGreaterThan(0);
      if (mode === "Default") expect(width).toBeLessThan(1);
      if (mode === "Thick outlines") expect(width).toBeGreaterThanOrEqual(2);
      if (mode === "High contrast") expect(width).toBeGreaterThanOrEqual(1.5);
      await capture(page, info, `workshop-${count}-fit`);
      for (let step = 0; step < 22; step++) await board(page).press("+");
      await expect(page.locator("[data-zoom-value=boardZoom]")).toHaveText(
        "600%",
      );
      await expect(guide).toHaveAttribute("viewBox", / 200 150$/);
      await capture(page, info, `workshop-${count}-tab-detail`);
    });
  }
}

test("a Workshop piece stays at board scale and snaps during a zoomed touch drag", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "tablet", "Uses the fitted iPad layout");
  await page.setViewportSize({ width: 1133, height: 654 });
  await start(page);
  const puzzle = board(page);
  const canvas = page.locator(".board-layer canvas").first();
  const source = page.locator(".seeded-shelf [data-piece]").first();
  const piece = Number(await source.getAttribute("data-piece"));
  const columns = 30;
  const rows = 25;
  const bounds = (await canvas.boundingBox())!;
  const fraction = {
    x: ((piece % columns) + 0.5) / columns,
    y: (Math.floor(piece / columns) + 0.5) / rows,
  };
  await puzzle.dispatchEvent("wheel", {
    deltaY: -70,
    clientX: bounds.x + bounds.width * fraction.x,
    clientY: bounds.y + bounds.height * fraction.y,
  });
  const zoomed = (await canvas.boundingBox())!;
  expect(zoomed.width).toBeGreaterThan(bounds.width);

  const trayBitmap = source.locator("canvas");
  const bitmapWidth = Number(await trayBitmap.getAttribute("width"));
  const logicalWidth =
    1200 / columns + 2 * Math.ceil(tabPadding(findGrid("30x25-tabs")!, 3) + 2);
  expect(bitmapWidth).toBeGreaterThan(logicalWidth);
  const fit = button(page, "Fit board");
  await button(page, "Reference picture").click();
  const reference = page.locator("#board-reference");
  const minimap = page.locator(".board-minimap");
  await expect(reference).toBeVisible();
  await expect(minimap).toBeVisible();
  // Put Fit board over the exact snap point for this shuffled piece.
  await fit.evaluate(
    (node, position) => {
      const frame = node.parentElement!.getBoundingClientRect();
      Object.assign(node.style, {
        inset: "auto",
        left: `${position.x - frame.left - 12}px`,
        top: `${position.y - frame.top - 12}px`,
        zIndex: "4",
      });
    },
    {
      x: zoomed.x + zoomed.width * fraction.x,
      y: zoomed.y + zoomed.height * fraction.y,
    },
  );
  const tray = (await source.boundingBox())!;
  const target = {
    x: zoomed.x + zoomed.width * fraction.x,
    y: zoomed.y + zoomed.height * fraction.y + 24,
  };
  await source.evaluate((node) => {
    node.closest<HTMLElement>(".seeded-table")!.setPointerCapture = () => {};
  });
  const pointer = { pointerId: 31, pointerType: "touch", isPrimary: true };
  await source.dispatchEvent("pointerdown", {
    ...pointer,
    clientX: tray.x + tray.width / 2,
    clientY: tray.y + tray.height / 2,
    button: 0,
    buttons: 1,
  });
  const table = page.locator(".seeded-table");
  await table.dispatchEvent("pointermove", {
    ...pointer,
    clientX: target.x,
    clientY: target.y,
    buttons: 1,
  });
  const proxy = page.locator(".seeded-held-piece");
  await expect(proxy).toBeVisible();
  expect((await proxy.boundingBox())!.width).toBeCloseTo(
    (zoomed.width * logicalWidth) / 1200,
    1,
  );
  for (const overlay of [fit, minimap, reference]) {
    await expect(overlay).toHaveCSS("opacity", "0");
    await expect(overlay).toHaveCSS("pointer-events", "none");
  }
  await capture(page, info, "workshop-zoomed-drag");
  await table.dispatchEvent("pointerup", {
    ...pointer,
    clientX: target.x,
    clientY: target.y,
    button: 0,
  });
  await expect(page.locator(".table-progress")).toHaveText(
    "1 of 750 pieces placed",
  );
  for (const overlay of [fit, minimap, reference])
    await expect(overlay).toHaveCSS("opacity", "1");
  await fit.evaluate((node) => {
    for (const property of ["inset", "left", "top", "z-index"])
      node.style.removeProperty(property);
  });
  await capture(page, info, "workshop-zoomed-snap");
});

test("Workshop keeps linked picture credits below the board in view", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "tablet", "Uses the fitted iPad layout");
  await page.setViewportSize({ width: 1133, height: 606 });
  await start(page, 750, "Cosmic Cliffs");
  const credit = page.locator(".seeded-board-frame > .image-credit");
  const source = credit.getByRole("link", { name: /NASA/ });
  await expect(source).toHaveAttribute(
    "href",
    "https://esawebb.org/images/weic2205a/",
  );
  await expect(source).toBeInViewport({ ratio: 1 });
  expect((await credit.boundingBox())!.y).toBeGreaterThan(
    await board(page).evaluate((node) => node.getBoundingClientRect().bottom),
  );
  expect(
    await page.evaluate(() => document.documentElement.scrollHeight),
  ).toBeLessThanOrEqual(607);
  await capture(page, info, "workshop-picture-credit");
});

test("Workshop starts with a faint ghost and keeps pans inside the board", async ({
  page,
}, info) => {
  if (info.project.name === "tablet")
    await page.setViewportSize({ width: 1133, height: 654 });
  await start(page);
  const puzzle = board(page);
  const layer = page.locator(".board-layer");
  await expect(button(page, "Faint ghost")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  const bounds = (await puzzle.boundingBox())!;
  async function pan(direction: number) {
    await expect(page.getByLabel("Piece on board")).toBeEnabled();
    await puzzle.evaluate((node, direction) => {
      const table = node.closest<HTMLElement>(".seeded-table")!;
      const { left, top, width, height } = node.getBoundingClientRect();
      const viewport = window.visualViewport!;
      const x =
        (Math.max(left, viewport.offsetLeft + 24) +
          Math.min(left + width, viewport.offsetLeft + viewport.width - 24)) /
        2;
      const y =
        (Math.max(top, viewport.offsetTop + 24) +
          Math.min(top + height, viewport.offsetTop + viewport.height - 24)) /
        2;
      const capture = table.setPointerCapture;
      table.setPointerCapture = () => {};
      try {
        for (const type of ["pointerdown", "pointermove", "pointerup"]) {
          const starting = type === "pointerdown";
          (starting ? node : table).dispatchEvent(
            new PointerEvent(type, {
              bubbles: true,
              cancelable: true,
              pointerId: 20,
              pointerType: "touch",
              isPrimary: true,
              clientX: x + (starting ? 0 : width * 0.48 * direction),
              clientY: y + (starting ? 0 : height * 0.48 * direction),
            }),
          );
        }
      } finally {
        table.setPointerCapture = capture;
      }
    }, direction);
  }
  await pan(1);
  await expect(layer).toHaveCSS("transform", "matrix(1, 0, 0, 1, 0, 0)");
  const wheel = (deltaY: number) =>
    puzzle.dispatchEvent("wheel", { deltaY, clientX: 250, clientY: 250 });
  await wheel(-70);
  await expect(layer).not.toHaveCSS("transform", "matrix(1, 0, 0, 1, 0, 0)");
  const scrollPosition = await puzzle.evaluate((node) => {
    node.scrollLeft = node.scrollWidth;
    node.scrollTop = node.scrollHeight;
    return [node.scrollLeft, node.scrollTop];
  });
  expect(scrollPosition).toEqual([0, 0]);
  await pan(1);
  const topLeft = (await layer.boundingBox())!;
  expect(topLeft.x).toBeCloseTo(bounds.x, 0);
  expect(topLeft.y).toBeCloseTo(bounds.y, 0);
  await capture(page, info, "workshop-pan-top-left-edge");
  await pan(-1);
  const bottomRight = (await layer.boundingBox())!;
  expect(bottomRight.x + bottomRight.width).toBeCloseTo(
    bounds.x + bounds.width,
    0,
  );
  expect(bottomRight.y + bottomRight.height).toBeCloseTo(
    bounds.y + bounds.height,
    0,
  );
  await capture(page, info, "workshop-pan-bottom-right-edge");
  await wheel(4000);
  await wheel(4000);
  await expect(layer).toHaveCSS("transform", "matrix(1, 0, 0, 1, 0, 0)");
  await capture(page, info, "workshop-faint-fit");
});

test("4,015-piece Workshop keeps its tools available in a fitted iPad view", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "tablet", "Fitted iPad layout");
  await page.setViewportSize({ width: 1133, height: 654 });
  await start(page, 4015);
  const toolbar = page.getByRole("region", { name: "Toolbar" });
  const progress = toolbar.locator(".table-progress");
  await expect(progress).toContainText("4015");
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
  await capture(page, info, "workshop-4015-toolbar");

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
  await capture(page, info, "workshop-4015-board-reset");
  await fit.click();
  await expect(fit).toBeHidden();
  await expect(minimap).toBeHidden();
});

test("the narrowest Workshop tray keeps the full page count between the arrows", async ({
  page,
}, info) => {
  test.skip(!["tablet", "desktop"].includes(info.project.name));
  await page.setViewportSize(
    info.project.name === "tablet"
      ? { width: 1180, height: 746 }
      : { width: 1440, height: 900 },
  );
  await start(page, 4015);
  const grip = page.getByRole("separator", { name: "Resize tray" });
  const handle = (await grip.boundingBox())!;
  const x = handle.x + handle.width / 2;
  const y = handle.y + handle.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 160, y, { steps: 5 });
  await page.mouse.up();
  await expect(grip).toHaveAttribute("aria-valuenow", "24");
  const pager = page.getByRole("group", { name: "Tray pages" });
  const previous = button(pager, "Previous tray page");
  const next = button(pager, "Next tray page");
  const label = pager.locator(":scope > span");
  const total = (await label.innerText()).split(" of ")[1];
  const initialWidth = (await pager.boundingBox())!.width;
  const initialArrow = (await next.boundingBox())!.x;
  for (let current = 2; current <= 11; current++) {
    await next.click();
    await expect(label).toHaveText(`${current} of ${total}`);
    expect((await pager.boundingBox())!.width).toBeCloseTo(initialWidth, 0);
    expect((await next.boundingBox())!.x).toBeCloseTo(initialArrow, 0);
  }
  const [left, count, right] = await Promise.all([
    previous.boundingBox(),
    label.boundingBox(),
    next.boundingBox(),
  ]);
  expect(left!.x + left!.width).toBeLessThan(count!.x);
  expect(count!.x + count!.width).toBeLessThan(right!.x);
  expect(
    await pager.evaluate((node) => node.scrollWidth <= node.clientWidth),
  ).toBe(true);
  await capture(page, info, "workshop-4015-minimum-tray");
});

for (const count of [48, 750, 4015]) {
  test(`desktop ${count} fits the board and tray to the window`, async ({
    page,
  }, info) => {
    test.skip(info.project.name !== "desktop");
    await page.setViewportSize({ width: 1280, height: 800 });
    await start(page, count);
    const puzzle = board(page);
    const card = page.locator(".studio-tray-card");
    const pager = page.getByRole("group", { name: "Tray pages" });
    const grip = page.getByRole("separator", { name: "Resize tray" });
    const initial = (await puzzle.boundingBox())!;
    const trayWidth = (await card.boundingBox())!.width;
    await expect(page.getByRole("slider", { name: "Tray width" })).toBeHidden();
    for (const [width, height] of [
      [1440, 900],
      [1920, 1080],
      [2560, 1080],
    ]) {
      await page.setViewportSize({ width, height });
      const tray = (await card.boundingBox())!;
      const picture = (await puzzle.boundingBox())!;
      const toolbar = (await page
        .getByRole("region", { name: "Toolbar" })
        .boundingBox())!;
      expect(toolbar.x).toBeCloseTo(24, 0);
      expect(toolbar.x + toolbar.width).toBeCloseTo(width - 24, 0);
      expect(tray.width).toBeCloseTo(trayWidth, 0);
      expect(tray.y + tray.height).toBeCloseTo(height - 24, 0);
      expect(picture.width).toBeGreaterThan(initial.width);
      expect(picture.width / picture.height).toBeCloseTo(4 / 3, 2);
      const boardColumn = (await page
        .getByRole("region", { name: "Board", exact: true })
        .boundingBox())!;
      expect(
        Math.abs(
          picture.height -
            Math.min(tray.height - 12, ((boardColumn.width - 12) * 3) / 4),
        ),
      ).toBeLessThan(1);

      await expect(pager).toBeInViewport({ ratio: 1 });
      await expect(page.locator(".save-note[data-save-idle]")).toBeHidden();
      expect(
        await page.evaluate(() => document.documentElement.scrollHeight),
      ).toBeLessThanOrEqual(height);
      await capture(page, info, `desktop-${count}-${width}`);
    }
    await grip.press("ArrowUp");
    await expect(grip).toHaveAttribute("aria-valuenow", "29");
    await idle(page);
    const handle = (await grip.boundingBox())!;
    await page.mouse.move(
      handle.x + handle.width / 2,
      handle.y + handle.height / 2,
    );
    await page.mouse.down();
    await page.mouse.move(
      handle.x + handle.width / 2 - 50,
      handle.y + handle.height / 2,
      { steps: 5 },
    );
    await page.mouse.up();
    await expect(grip).toHaveAttribute("aria-valuenow", "33");
  });
}

test("wide desktop Playroom and collection pages use the available space", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "desktop");
  await page.setViewportSize({ width: 1280, height: 800 });
  await start(page, 12);
  const initialBoard = (await board(page).boundingBox())!;
  await page.setViewportSize({ width: 1920, height: 1080 });
  expect((await board(page).boundingBox())!.width).toBeGreaterThan(
    initialBoard.width,
  );
  await expect(board(page)).toBeInViewport({ ratio: 1 });
  await expect(
    page.getByRole("region", { name: "Loose pieces" }),
  ).toBeInViewport({ ratio: 1 });
  await capture(page, info, "desktop-playroom-12");
  await button(page, "Home").click();
  await button(page, "Puzzles").click();
  expect((await page.locator(".library").boundingBox())!.width).toBeGreaterThan(
    1200,
  );
  await capture(page, info, "desktop-pictures");
  await button(page, "Stickers").click();
  const bands = page.locator(".album-collections .album-band");
  await expect(bands.first()).toBeVisible();
  const first = (await bands.nth(0).boundingBox())!;
  const second = (await bands.nth(1).boundingBox())!;
  expect(first.y).toBeCloseTo(second.y, 0);
  expect(second.x).toBeGreaterThan(first.x + first.width);
  await capture(page, info, "desktop-stickers");
});

test("the four-piece Just play layout fits a wide desktop", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "desktop");
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto("/");
  await startJustPlay(page);
  const legacy = page.getByRole("group", { name: "Puzzle board" });
  await expect(legacy).toBeInViewport({ ratio: 1 });
  await expect(
    page.getByRole("group", { name: "Loose pieces" }),
  ).toBeInViewport({ ratio: 1 });
  await capture(page, info, "desktop-playroom-4");
});
