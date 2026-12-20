import { openHomeSettings } from "./home-settings";
import { expect, test, type Page } from "@playwright/test";
import { placeSeeded, showMore } from "./seeded-helpers";

const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });

async function dinoSetup(page: Page, title = "Dino Valley") {
  await button(page, "See all 12 collections").click();
  await page
    .getByRole("navigation", { name: "Collections" })
    .getByRole("button", { name: /^Dinosaurs/ })
    .click();
  await button(page, `Play ${title}`).click();
}

async function chooseSize(page: Page, count: number) {
  const choice = page.getByRole("button", {
    name: new RegExp(`^${count.toLocaleString("en-US")} pieces,`),
  });
  if (!(await choice.isVisible()))
    await page.getByText("More options", { exact: true }).click();
  await choice.click();
}

async function expectNoScroll(page: Page) {
  await expect
    .poll(() =>
      page.evaluate(() => [
        document.documentElement.scrollWidth - innerWidth,
        document.documentElement.scrollHeight - innerHeight,
      ]),
    )
    .toEqual([0, 0]);
}

test("compact Playroom keeps Just play and 24-piece play above the fold", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "tablet");
  await page.setViewportSize({ width: 1133, height: 702 });
  await page.goto("/");
  await button(page, "Just play").click();

  const helpers = button(page, "Helpers");
  const panel = page.getByRole("region", { name: "Helpers", exact: true });
  const shots = (name: string) =>
    page.screenshot({ path: info.outputPath(name), scale: "css" });
  await expect(page.getByRole("group", { name: "Puzzle board" })).toBeVisible();
  await expect(button(page, "Home")).toBeInViewport();
  await expect(button(page, "Peek")).toBeInViewport();
  await expect(button(page, "Hint")).toBeInViewport();
  await expect(button(page, "Player preferences")).toBeHidden();
  await expectNoScroll(page);
  await page.evaluate(() => document.fonts.ready);
  await shots("just-play.png");
  await helpers.click();
  await expect(
    panel.getByRole("button", { name: "Player preferences" }),
  ).toBeInViewport({ ratio: 1 });
  for (const name of ["Undo", "Redo", "Table sound", "Listen"])
    await expect(
      panel.getByRole("button", { name, exact: true }),
    ).toBeInViewport({
      ratio: 1,
    });
  const snap = panel.getByRole("combobox", { name: "Snap", exact: true });
  const helpSettings = panel.getByText("Help settings", { exact: true });
  await expect(snap).toBeHidden();
  await expect(button(page, "Close Helpers")).toBeFocused();
  await expectNoScroll(page);
  await shots("just-play-helpers.png");
  await helpSettings.click();
  await snap.scrollIntoViewIfNeeded();
  await expect(snap).toBeInViewport({ ratio: 1 });
  await helpSettings.click();
  await button(page, "Close Helpers").focus();
  await page.setViewportSize({ width: 702, height: 1133 });
  await expect(button(page, "Home")).toBeFocused();
  await page.setViewportSize({ width: 1133, height: 702 });
  await expect(helpers).toHaveAttribute("aria-expanded", "false");
  await helpers.click();
  await button(page, "Close Helpers").press("Escape");
  await expect(helpers).toBeFocused();
  await page.setViewportSize({ width: 1080, height: 810 });
  await expect(button(page, "Home")).toBeFocused();
  await expect(helpers).toBeHidden();
  await expect(
    page.getByRole("button", { name: /^Switch player/ }),
  ).toBeVisible();
  await page.setViewportSize({ width: 1133, height: 702 });
  await expect(helpers).toBeInViewport();
  await button(page, "Top left piece").press("Enter");
  await button(page, "Top left space").press("Enter");
  await expect(button(page, "Top left space")).toBeDisabled();
  await button(page, "Home").click();

  await dinoSetup(page, "Fern Creek");
  await page.getByText("More options", { exact: true }).click();
  await chooseSize(page, 24);
  await button(page, "Play 24 pieces").click();
  await expect(button(page, "Puzzle board")).toBeEnabled();
  const pieces = page.locator(".seeded-shelf-pieces button");
  await expect(pieces).toHaveCount(24);
  await expect(pieces.first()).toBeInViewport({ ratio: 1 });
  await expect(pieces.last()).toBeInViewport({ ratio: 1 });
  await expectNoScroll(page);
  await shots("24-playroom.png");
  await helpers.click();
  await expect(
    panel.getByText("Explore and place by cell", { exact: true }),
  ).toBeVisible();
  await expectNoScroll(page);
  await shots("24-helpers.png");
  await button(page, "Close Helpers").click();
  await page.setViewportSize({ width: 1133, height: 606 });
  await expect(pieces.first()).toBeInViewport({ ratio: 1 });
  await expect(pieces.last()).toBeInViewport({ ratio: 1 });
  await expect(button(page, "Home")).toBeInViewport({ ratio: 1 });
  await expect(button(page, "Peek")).toBeInViewport({ ratio: 1 });
  await expect(button(page, "Hint")).toBeInViewport({ ratio: 1 });
  await expect(helpers).toBeInViewport({ ratio: 1 });
  await expectNoScroll(page);
  await shots("24-short-landscape.png");
  await helpers.click();
  for (const name of [
    "Undo",
    "Work area",
    "Scan pieces",
    "Table sound",
    "Listen",
  ])
    await expect(
      panel.getByRole("button", { name, exact: true }),
    ).toBeInViewport({
      ratio: 1,
    });
  await expect(
    panel.getByText("Explore and place by cell", { exact: true }),
  ).toBeInViewport({ ratio: 1 });
  await expectNoScroll(page);
  await shots("24-short-helpers.png");
  await button(page, "Close Helpers").click();
  await page.setViewportSize({ width: 702, height: 1133 });
  await expect(helpers).toBeHidden();
  await expect(button(page, "More")).toBeVisible();
  await shots("24-portrait.png");
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(button(page, "Peek")).toBeVisible();
  await shots("24-phone.png");
});

test("ages 6–7 start at 48 pieces with the reference in the Studio tray", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "tablet");
  await page.setViewportSize({ width: 1133, height: 702 });
  await page.goto("/");
  await button(page, "Set up players").click();
  const players = page.getByRole("dialog");
  await players.getByRole("button", { name: "Add a player" }).click();
  await players.getByRole("textbox", { name: "Name" }).fill("Sam");
  await players
    .locator('input[name="age"][value="6–7"]')
    .check({ force: true });
  await button(page, "Use these suggestions").click();
  await button(page, "Create player").click();
  await expect(players).toBeHidden();
  await dinoSetup(page);
  await button(page, "Play 48 pieces").click();

  const board = button(page, "Puzzle board");
  const tray = page.getByRole("region", { name: "Loose pieces" });
  const reference = tray.locator("#board-reference");
  const shots = (name: string) =>
    page.screenshot({ path: info.outputPath(name), scale: "css" });
  await expect(board).toBeEnabled();
  await expect(reference).toBeVisible();
  await expect(tray.getByRole("group", { name: "Tray filter" })).toBeVisible();
  await expect(button(page, "Navigator")).toBeHidden();
  await expect(button(page, "Fit board")).toBeHidden();
  await expectNoScroll(page);
  const firstTile = tray.locator("[data-piece]").first();
  const tile = (await firstTile.boundingBox())!;
  const second = (await tray.locator("[data-piece]").nth(1).boundingBox())!;
  expect(tile.height).toBeGreaterThanOrEqual(56);
  expect(second.x - (tile.x + tile.width)).toBeCloseTo(2);
  expect(
    (await firstTile.locator("canvas").boundingBox())!.width,
  ).toBeGreaterThan(64);
  await page.evaluate(() => document.fonts.ready);
  await shots("48-reference.png");

  const boardBefore = await board.boundingBox();
  await button(page, "Next tray page").click();
  const first = tray.locator("[data-piece]").first();
  const piece = Number(await first.getAttribute("data-piece"));
  await placeSeeded(page, piece, 8, 6);
  await expect(
    page.getByRole("status", { name: "Puzzle progress" }),
  ).toHaveText("1 of 48 pieces placed");
  await expect(board).toBeEnabled();
  expect(await board.boundingBox()).toEqual(boardBefore);

  await button(page, "Close reference picture").click();
  await expect(reference).toBeHidden();
  await expectNoScroll(page);
  await shots("48-fit.png");
  await page.setViewportSize({ width: 1133, height: 654 });
  await expectNoScroll(page);
  await expect(tray.locator("[data-piece] canvas").last()).toBeInViewport({
    ratio: 1,
  });
  await expect(button(page, "Next tray page")).toBeInViewport({ ratio: 1 });
  await expect
    .poll(async () => {
      const tiles = await tray
        .locator("[data-piece]")
        .evaluateAll((pieces) =>
          pieces.slice(0, 4).map((piece) => piece.getBoundingClientRect().top),
        );
      return new Set(tiles).size;
    })
    .toBe(1);
  await shots("48-fit-short.png");
  await page.setViewportSize({ width: 1133, height: 702 });
  await showMore(page);
  const tools = page.getByRole("region", { name: "Table tools" });
  await expect(tools.getByRole("heading", { name: "Access" })).toBeVisible();
  await expect(tools.getByRole("button", { name: "Navigator" })).toBeVisible();
  await expect(button(page, "Close tools")).toBeFocused();
  await expectNoScroll(page);
  await shots("48-tools.png");
  await button(page, "Reference picture").click();
  await expect(reference).toBeVisible();
  await expect(button(page, "Next tray page")).toBeInViewport();
  await shots("48-reference-and-tools.png");
  await button(page, "Navigator").click();
  await expect(page.getByRole("region", { name: "Navigator" })).toBeVisible();
  await expect(tools).toBeHidden();
  await button(page, "Collapse navigator").press("Enter");
  await expect(page.getByRole("region", { name: "Navigator" })).toBeHidden();
  await expect(button(page, "Restore navigator")).toBeHidden();
  await expect(button(page, "Tools")).toBeFocused();
  await button(page, "Close reference picture").click();

  await button(page, "Zoom board").press("Enter");
  await expect(button(page, "Zoom in board")).toBeFocused();
  await expect(
    page.getByLabel("Board zoom", { exact: true }).last(),
  ).toHaveText("125%");
  const expectWholeTray = async () => {
    await expect
      .poll(() =>
        tray.locator(".shelf-viewport").evaluate((viewport) => {
          const frame = viewport.getBoundingClientRect();
          return Array.from(viewport.querySelectorAll("[data-piece]"))
            .map((piece) => piece.getBoundingClientRect())
            .every(
              (piece) => piece.top >= frame.top && piece.bottom <= frame.bottom,
            );
        }),
      )
      .toBe(true);
    await expect(button(page, "Next tray page")).toBeInViewport({ ratio: 1 });
    const navigator = await button(page, "Restore navigator").boundingBox();
    const boardFrame = await page.locator(".board-viewport").boundingBox();
    expect(navigator!.x).toBeGreaterThan(boardFrame!.x);
    expect(navigator!.x + navigator!.width).toBeLessThan(
      boardFrame!.x + boardFrame!.width,
    );
    expect(navigator!.y + navigator!.height).toBeLessThan(
      boardFrame!.y + boardFrame!.height,
    );
  };
  await expectWholeTray();
  await expectNoScroll(page);
  await shots("48-zoomed.png");
  await page.setViewportSize({ width: 1133, height: 654 });
  await expectWholeTray();
  await expectNoScroll(page);
  await shots("48-zoomed-short.png");
  await button(page, "Fit board").press("Enter");
  await expect(button(page, "Restore view")).toBeFocused();
});

test("108-piece Studio reflows after rotation and preserves the tray controls", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "tablet");
  await page.setViewportSize({ width: 702, height: 1133 });
  await page.goto("/");
  await dinoSetup(page);
  await chooseSize(page, 108);
  await button(page, "Play 108 pieces").click();
  await expect(button(page, "Puzzle board")).toBeEnabled();
  const trayWidth = page.getByRole("slider", { name: "Tray width" });
  const expectPortraitFlow = async () => {
    await expect(button(page, "Navigator")).toBeVisible();
    await expect(trayWidth).toBeVisible();
    const status = page.locator(".table-status");
    await expect(status).toHaveCSS("position", "static");
    const statusBounds = (await status.boundingBox())!;
    const playerBounds = (await button(
      page,
      "Player preferences",
    ).boundingBox())!;
    expect(statusBounds.y + statusBounds.height).toBeLessThanOrEqual(
      playerBounds.y,
    );
  };
  await expectPortraitFlow();
  await page.screenshot({
    path: info.outputPath("108-portrait-start.png"),
    fullPage: true,
    scale: "css",
  });
  await page.setViewportSize({ width: 1133, height: 702 });
  await expect(button(page, "Tools")).toBeVisible();
  await expectNoScroll(page);
  await showMore(page);
  await expect(trayWidth).toBeHidden();
  await expect(button(page, "Zoom in tray")).toBeVisible();
  await button(page, "Close tools").click();
  const resize = page.getByRole("separator", { name: "Resize tray" });
  await resize.press("Home");
  await expect(resize).toHaveAttribute("aria-valuenow", "24");
  await button(page, "Edges").click();
  await button(page, "Next tray page").click();
  await expect(page.getByRole("status", { name: "Tray page" })).toHaveText(
    /Page 2 of/,
  );
  await expectNoScroll(page);
  await page.screenshot({
    path: info.outputPath("108-reference.png"),
    scale: "css",
  });
  await page.setViewportSize({ width: 702, height: 1133 });
  await expect(button(page, "Tools")).toBeHidden();
  await expectPortraitFlow();
  await expect(page.locator(".board-viewport #board-reference")).toBeVisible();
  await page.screenshot({
    path: info.outputPath("108-portrait.png"),
    fullPage: true,
    scale: "css",
  });
  await page.setViewportSize({ width: 1133, height: 702 });
  await expect(button(page, "Tools")).toBeVisible();
  await expectNoScroll(page);
});

test("high-count Studio and a low-count table pinned to Playroom keep their layouts", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "tablet");
  await page.setViewportSize({ width: 1133, height: 702 });
  await page.goto("/");
  await dinoSetup(page);
  await chooseSize(page, 150);
  await button(page, "Play 150 pieces").click();
  await expect(button(page, "Puzzle board")).toBeEnabled();
  await expect(button(page, "More")).toBeVisible();
  await expect(button(page, "Navigator")).toBeVisible();
  await expect(page.locator(".board-viewport #board-reference")).toBeVisible();
  await page.screenshot({
    path: info.outputPath("150-studio.png"),
    scale: "css",
  });

  await button(page, "Home").click();
  await openHomeSettings(page);
  await button(page, "Player preferences").click();
  await page.getByLabel("Table mode").selectOption("Playroom");
  await button(page, "Save preferences").click();
  await dinoSetup(page, "Fern Creek");
  await chooseSize(page, 48);
  await button(page, "Play 48 pieces").click();
  await expect(button(page, "Puzzle board")).toBeEnabled();
  await expect(page.locator(".seeded-table")).toHaveAttribute(
    "data-table-mode",
    "Playroom",
  );
  await expect(button(page, "Zoom board")).toBeHidden();
});
