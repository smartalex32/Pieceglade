import { openPreferenceSection, openHomeSettings } from "./home-settings";
import { expect, test, type Page } from "./layout-test";
import { seedSaveRecord } from "./save-fixtures";
import {
  startJustPlay,
  chooseSetupSize,
  hideMore,
  placeSeeded,
  playSetup,
  showMore,
} from "./seeded-helpers";

async function preferences(page: Page, scene: "home" | "table" = "home") {
  if (scene === "home") await openHomeSettings(page);
  await page
    .locator(scene === "home" ? ".home-settings" : ".table")
    .getByRole("button", { name: "Player preferences", exact: true })
    .click();
  await openPreferenceSection(page, "Table accessibility");
  return page.getByRole("dialog", { name: "Player preferences" });
}

async function savePreferences(page: Page) {
  const dialog = page.getByRole("dialog", { name: "Player preferences" });
  await dialog.getByRole("button", { name: "Save preferences" }).click();
  await expect(dialog).toHaveCount(0);
}

async function seeded(page: Page, size = 4, title = "Fern Creek") {
  await page.getByRole("button", { name: "See all 12 collections" }).click();
  await page
    .getByRole("navigation", { name: "Collections" })
    .getByRole("button", {
      name: title === "Cosmic Cliffs" ? /^Space/ : /^Dinosaurs/,
    })
    .click();
  await page
    .getByRole("button", { name: `Play ${title}`, exact: true })
    .click();
  if (size !== 4) await chooseSetupSize(page, size);
  await playSetup(page);
  await expect(
    page.getByRole("button", { name: "Puzzle board", exact: true }),
  ).toBeEnabled();
}

const sound = (page: Page) => page.getByRole("button", { name: "Table sound" });
const cue = (page: Page) => page.locator(".placement-cue");

test("150 percent Playroom reflows and places at unchanged board coordinates", async ({
  page,
  browserName,
}, info) => {
  await page.goto("/");
  const dialog = await preferences(page);
  await dialog
    .getByRole("combobox", { name: "Table text size" })
    .selectOption("150");
  await dialog.getByRole("switch", { name: "High contrast" }).check();
  await dialog.getByRole("switch", { name: "Thick outlines" }).check();
  await savePreferences(page);
  await seeded(page, 6);

  const board = page.getByRole("button", { name: "Puzzle board", exact: true });
  const cut = await board.getAttribute("data-cut");
  const table = page.locator(".table");
  const result = await table.evaluate((root) => {
    const bounds = (selector: string) =>
      root.querySelector(selector)!.getBoundingClientRect();
    const width = window.innerWidth;
    const controls = [...root.querySelectorAll("button, select")].filter(
      (control) => control.getClientRects().length,
    );
    const shelf = [...root.querySelectorAll("[data-piece]")].filter(
      (piece) => piece.getClientRects().length,
    );
    const [first, second] = shelf.map((piece) => piece.getBoundingClientRect());
    return {
      overflow: document.documentElement.scrollWidth > width,
      leftHome: bounds(".home").left < bounds("h1").left,
      order: first.left < second.left,
      gap: second.left - first.right,
      type: getComputedStyle(root).fontSize,
      boardBackground: getComputedStyle(root.querySelector(".seeded-board")!)
        .backgroundColor,
      undersized: controls
        .filter((control) => {
          const rect = control.getBoundingClientRect();
          return rect.width < 72 || rect.height < 72;
        })
        .map((control) => control.className),
    };
  });
  expect(result).toMatchObject({
    overflow: false,
    leftHome: true,
    order: true,
    type: "24px",
    boardBackground: "rgb(255, 255, 255)",
    undersized: [],
  });
  expect(result.gap).toBeGreaterThanOrEqual(12);
  // WebKit uses Option-Tab to include buttons in keyboard navigation.
  const tab = browserName === "webkit" ? "Alt+Tab" : "Tab";
  await table.locator("h1").focus();
  await page.keyboard.press(`Shift+${tab}`);
  await expect(
    page.getByRole("button", { name: "Home", exact: true }),
  ).toBeFocused();
  await expect(
    page.getByRole("button", { name: "Home", exact: true }),
  ).toHaveCSS("outline-width", "3px");
  await expect(
    page.getByRole("button", { name: /^Switch player/ }),
  ).toHaveCount(0);
  await page.screenshot({
    path: info.outputPath("playroom-150.png"),
    fullPage: true,
    scale: "css",
  });
  const shelfPieces = table.locator(".seeded-shelf [data-piece]:visible");
  await shelfPieces.nth(0).focus();
  await page.keyboard.press(tab);
  await expect(shelfPieces.nth(1)).toBeFocused();
  await placeSeeded(page, 0, 3, 2);
  await expect(cue(page)).toHaveCSS("clip-path", "inset(50%)");
  await expect(cue(page)).toHaveText("Nice fit! 1 of 6 pieces placed.");
  await expect(board).toHaveAttribute("data-cut", cut!);
});

test("profile access and Guest access survive independent appearance and access edits", async ({
  page,
  context,
}, info) => {
  test.skip(
    info.project.name !== "desktop",
    "Concurrent profile and Guest saves",
  );
  await page.goto("/");
  await (
    await preferences(page)
  )
    .getByRole("switch", { name: "Thick outlines" })
    .check();
  await savePreferences(page);

  await page
    .getByRole("button", { name: "Switch player, current player Guest" })
    .click();
  await page.getByRole("button", { name: "Add a player" }).click();
  const create = page.getByRole("dialog", { name: "New player" });
  await create.getByRole("textbox", { name: "Name" }).fill("Mia");
  await create.getByRole("button", { name: "Create player" }).click();
  await expect(
    page.getByRole("button", { name: "Switch player, current player Mia" }),
  ).toBeVisible();

  const other = await context.newPage();
  await other.goto("/");
  const stale = await preferences(other);
  const current = await preferences(page);
  await expect(
    current.getByRole("switch", { name: "Thick outlines" }),
  ).not.toBeChecked();
  await current.getByRole("switch", { name: "Thick outlines" }).check();
  await savePreferences(page);
  await openPreferenceSection(other, "Look and feel");
  await stale.getByText("Classic", { exact: true }).click();
  await openPreferenceSection(other, "Table accessibility");
  await stale.getByRole("switch", { name: "High contrast" }).check();
  await savePreferences(other);

  await page.reload();
  const merged = await preferences(page);
  await expect(
    merged.locator('[name="appearance"][value="classic"]'),
  ).toBeChecked();
  await expect(
    merged.getByRole("switch", { name: "Thick outlines" }),
  ).toBeChecked();
  await expect(
    merged.getByRole("switch", { name: "High contrast" }),
  ).toBeChecked();
  await merged.getByRole("button", { name: "Cancel", exact: true }).click();
  await page
    .getByRole("button", { name: "Switch player, current player Mia" })
    .click();
  await page
    .getByRole("button", { name: /Guest Play without a profile/i })
    .click();
  await expect(
    page.getByRole("button", {
      name: "Switch player, current player Guest",
      exact: true,
    }),
  ).toBeVisible();
  const guest = await preferences(page);
  await expect(
    guest.getByRole("switch", { name: "Thick outlines" }),
  ).toBeChecked();
  await expect(
    guest.getByRole("switch", { name: "High contrast" }),
  ).not.toBeChecked();
});

test("Playroom announces placement without showing a notification", async ({
  page,
}, info) => {
  if (info.project.name === "tablet")
    await page.setViewportSize({ width: 1133, height: 654 });
  await page.goto("/");
  await seeded(page, 6);
  await placeSeeded(page, 0, 3, 2);
  await expect(cue(page)).toHaveText("Nice fit! 1 of 6 pieces placed.");
  await expect(cue(page)).toHaveCSS("clip-path", "inset(50%)");
  await expect(sound(page)).toHaveCount(0);
  await page.screenshot({
    path: info.outputPath("playroom-after-placement.png"),
    fullPage: true,
  });
});

test("legacy layout and motion preferences are ignored without losing text size", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "desktop");
  await page.goto("/");
  await seedSaveRecord(page, "players", {
    schema: 1,
    profiles: [],
    guestAccessibility: { mirrored: true, reduceMotion: true, textScale: 130 },
  });
  await page.reload();
  const dialog = await preferences(page);
  await expect(
    dialog.getByText("Mirror table controls", { exact: true }),
  ).toHaveCount(0);
  await expect(dialog.getByText("Reduce motion", { exact: true })).toHaveCount(
    0,
  );
  await expect(
    dialog.getByRole("combobox", { name: "Table text size" }),
  ).toHaveValue("130");
  await savePreferences(page);
  await seeded(page, 48);
  const tray = (await page
    .getByRole("region", { name: "Loose pieces" })
    .boundingBox())!;
  const board = (await page
    .getByRole("button", { name: "Puzzle board" })
    .boundingBox())!;
  expect(tray.x).toBeGreaterThan(board.x);
});

test("legacy outlines follow board spaces and preserve keyboard placement", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "desktop", "Legacy SVG layout and placement");
  await page.goto("/");
  const dialog = await preferences(page);
  await dialog.getByRole("switch", { name: "Thick outlines" }).check();
  await dialog.getByRole("switch", { name: "High contrast" }).check();
  await savePreferences(page);
  await startJustPlay(page);
  const left = page.getByRole("button", { name: "Top left space" });
  const right = page.getByRole("button", { name: "Top right space" });
  expect((await left.boundingBox())!.x).toBeLessThan(
    (await right.boundingBox())!.x,
  );
  await expect(page.locator(".guide").first()).toHaveCSS("stroke-width", "4px");
  await expect(page.locator(".guide").first()).toHaveCSS(
    "stroke",
    "rgb(20, 20, 20)",
  );
  await page.getByRole("button", { name: "Top left piece" }).press("Enter");
  await left.press("Enter");
  await expect(cue(page)).toHaveText("Nice fit! 1 of 4 pieces placed.");
});

test("Studio and Workshop retain their target sizes at 150 percent", async ({
  page,
}, info) => {
  test.skip(
    !["desktop", "phone", "tablet", "tablet-portrait"].includes(
      info.project.name,
    ),
    "Large-text review viewports",
  );
  if (info.project.name === "desktop")
    await page.setViewportSize({ width: 390, height: 844 });
  if (info.project.name === "tablet")
    await page.setViewportSize({ width: 1133, height: 654 });
  await page.goto("/");
  await seedSaveRecord(page, "players", {
    schema: 1,
    profiles: [],
    guestAccessibility: { textScale: 200, thickOutlines: true },
  });
  await page.reload();
  const dialog = await preferences(page);
  const size = dialog.getByRole("combobox", { name: "Table text size" });
  await expect(size).toHaveValue("150");
  await expect(size.locator("option").last()).toHaveText("150%");
  await savePreferences(page);
  for (const { size, mode, target, trayCount, title } of [
    {
      size: 35,
      mode: "Studio",
      target: 56,
      trayCount: 18,
      title: "Fern Creek",
    },
    {
      size: 4015,
      mode: "Workshop",
      target: 44,
      trayCount: 18,
      title: "Cosmic Cliffs",
    },
  ]) {
    await seeded(page, size, title);
    await expect(page.locator(".table")).toHaveAttribute(
      "data-table-mode",
      mode,
    );
    const metrics = await page
      .locator(".seeded-shelf-pieces")
      .evaluate((shelf) => ({
        overflow: document.documentElement.scrollWidth > innerWidth,
        gap: getComputedStyle(shelf).gap,
        targets: Array.from(shelf.querySelectorAll("button"), (button) => {
          const { width, height } = button.getBoundingClientRect();
          return Math.min(width, height);
        }),
      }));
    expect(metrics.overflow).toBe(false);
    if (info.project.name !== "tablet") {
      expect(metrics.gap).toBe("12px");
      expect(metrics.targets).toHaveLength(trayCount);
    }
    expect(Math.min(...metrics.targets)).toBeGreaterThanOrEqual(target);
    await expect(
      page.getByRole("button", { name: "Listen", exact: true }),
    ).toHaveCount(0);
    const tray = page.getByRole("region", { name: "Loose pieces" });
    if (info.project.name === "tablet" && mode === "Studio") {
      const board = (await page
        .getByRole("button", { name: "Puzzle board" })
        .boundingBox())!;
      const card = (await tray.locator(".studio-tray-card").boundingBox())!;
      expect(board.width / board.height).toBeCloseTo(4 / 3, 2);
      expect(board.height).toBeGreaterThan(card.height - 26);
    }
    await expect(
      tray.getByRole("separator", { name: "Resize tray" }),
    ).toBeVisible();
    await expect(tray.getByRole("slider", { name: "Tray width" })).toHaveCount(
      0,
    );
    if (info.project.name === "tablet") {
      const viewport = tray.locator(".shelf-viewport");
      expect(
        await viewport.evaluate(
          (node) => node.scrollHeight - node.clientHeight,
        ),
      ).toBeLessThanOrEqual(1);
    }
    await expect(tray.locator(".studio-tray-card")).toHaveCSS(
      "outline-width",
      "4px",
    );
    const handleBorder = await tray
      .getByRole("separator", { name: "Resize tray" })
      .evaluate((handle) => {
        const tab = getComputedStyle(handle, "::before");
        return [tab.borderInlineStartWidth, tab.borderInlineEndWidth];
      });
    expect(handleBorder).toEqual(["4px", "0px"]);
    const filters = tray.getByRole("group", { name: "Tray filter" });
    await expect(filters.getByRole("button", { name: "Middle" })).toHaveCSS(
      "overflow-wrap",
      "normal",
    );
    const pager = tray.getByRole("group", { name: "Tray pages" });
    if (info.project.name === "tablet") {
      await expect(pager).toBeInViewport({ ratio: 1 });
      await page.screenshot({
        path: info.outputPath(`${mode.toLowerCase()}-landscape-large-text.png`),
      });
    }
    const label = (await pager.locator("span").boundingBox())!;
    const next = (await pager
      .getByRole("button", { name: "Next tray page" })
      .boundingBox())!;
    expect(label.y + label.height).toBeLessThanOrEqual(next.y);
    await page.screenshot({
      fullPage: true,
      path: info.outputPath(`${mode.toLowerCase()}-tray-large-text.png`),
      scale: "css",
    });
    await page.getByRole("button", { name: "Home", exact: true }).click();
  }
});

test("Playroom names pieces and announces placement", async ({ page }) => {
  await page.goto("/");
  await seeded(page, 24);
  const tile = page.locator(".seeded-shelf [data-piece]").first();
  await expect(tile).toHaveAccessibleName(/Row \d+, column \d+ piece/i);
  await placeSeeded(page, Number(await tile.getAttribute("data-piece")), 6, 4);
  await expect(cue(page)).toHaveText("Nice fit! 1 of 24 pieces placed.");
});

test("table accessibility strengthens the piece shapes and board spots", async ({
  page,
}, info) => {
  test.skip(!["desktop", "tablet"].includes(info.project.name));
  await page.goto("/");
  const home = await preferences(page);
  await expect(
    home.getByText("Mirror table controls", { exact: true }),
  ).toHaveCount(0);
  await expect(home.getByText("Reduce motion", { exact: true })).toHaveCount(0);
  const homeAccess = home.getByRole("group", { name: "Table accessibility" });
  await homeAccess.scrollIntoViewIfNeeded();
  await expect(homeAccess.getByRole("switch")).toHaveCount(2);
  await expect(
    homeAccess.getByRole("combobox", { name: "Table text size" }),
  ).toBeInViewport({ ratio: 1 });
  await page.screenshot({
    path: info.outputPath("player-accessibility-controls.png"),
  });
  await savePreferences(page);
  await startJustPlay(page);
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  const settings = page.getByRole("dialog", { name: "Settings" });
  await settings.locator(".puzzle-look summary").click();
  await expect(
    settings.getByText("Mirror table controls", { exact: true }),
  ).toHaveCount(0);
  await expect(
    settings.getByText("Reduce motion", { exact: true }),
  ).toHaveCount(0);
  await page.screenshot({ path: info.outputPath("table-look-and-feel.png") });
  await settings
    .locator("summary")
    .filter({ hasText: /^Table accessibility$/ })
    .click();
  const access = settings.getByRole("group", { name: "Table accessibility" });
  await expect(
    access.getByRole("combobox", { name: "Table text size" }),
  ).toBeVisible();
  await expect(access.getByRole("switch")).toHaveCount(2);
  await expect(
    access.getByRole("switch", { name: "High contrast" }),
  ).toBeVisible();
  await access.getByRole("switch", { name: "Thick outlines" }).check();
  await expect(page.locator(".table")).toHaveAttribute(
    "data-table-thick-outlines",
    "",
  );
  await page.screenshot({ path: info.outputPath("table-accessibility.png") });
  await settings.getByRole("button", { name: "Done", exact: true }).click();
  const source = page.getByRole("button", { name: "Top left piece" });
  await expect(source.locator(".piece-outline")).toHaveCSS(
    "stroke-width",
    "4px",
  );
  await expect(page.locator(".board .guide").first()).toHaveCSS(
    "stroke-width",
    "4px",
  );
  await expect(page.locator(".board .guide").first()).toHaveCSS(
    "stroke-opacity",
    "1",
  );
  const from = (await source.boundingBox())!;
  const to = (await page
    .getByRole("button", { name: "Top left space" })
    .boundingBox())!;
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2);
  await expect(page.locator(".held-piece .piece-outline")).toHaveCSS(
    "stroke-width",
    "4px",
  );
  await page.screenshot({
    path: info.outputPath("table-held-piece-outline.png"),
  });
  await page.mouse.up();
  await expect(page.locator(".board .piece-outline")).toHaveCSS(
    "stroke-width",
    "4px",
  );
  await page.screenshot({ path: info.outputPath("table-shape-outlines.png") });
});
