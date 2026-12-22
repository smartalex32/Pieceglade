import { expandPreferenceFields, openHomeSettings } from "./home-settings";
import { expect, test, type Page } from "./layout-test";
import { placeSeeded } from "./seeded-helpers";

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

  const shots = (name: string) =>
    page.screenshot({ path: info.outputPath(name), scale: "css" });
  await expect(page.getByRole("group", { name: "Puzzle board" })).toBeVisible();
  await expect(button(page, "Home")).toBeInViewport();
  await expect(button(page, "Peek")).toHaveCount(0);
  await expect(button(page, "Hint")).toBeInViewport();
  await expect(button(page, "Helpers")).toHaveCount(0);
  await expect(button(page, "Player preferences")).toHaveCount(0);
  await expectNoScroll(page);
  await shots("just-play.png");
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
  await expect(pieces).toHaveCount(12);
  await expect(pieces.first()).toBeInViewport({ ratio: 1 });
  await expect(pieces.last()).toBeInViewport({ ratio: 1 });
  await expectNoScroll(page);
  await shots("24-playroom.png");
  await button(page, "Settings").press("Enter");
  const settings = page.getByRole("dialog", { name: "Settings" });
  await expect(
    settings.getByRole("switch", { name: "Forgiving snap" }),
  ).toHaveCount(0);
  await expect(
    settings.getByRole("button", { name: "Player preferences" }),
  ).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(button(page, "Settings")).toBeFocused();
  await button(page, "Hint").focus();
  await page.setViewportSize({ width: 1133, height: 606 });
  await expect(pieces.first()).toBeInViewport({ ratio: 1 });
  await expect(pieces.last()).toBeInViewport({ ratio: 1 });
  await expect(button(page, "Home")).toBeInViewport({ ratio: 1 });
  await expect(button(page, "Hint")).toBeInViewport({ ratio: 1 });
  await expectNoScroll(page);
  await shots("24-short-landscape.png");
  await page.setViewportSize({ width: 702, height: 1133 });
  await shots("24-portrait.png");
  await page.setViewportSize({ width: 1133, height: 606 });
  await expect(button(page, "Hint")).toBeVisible();
});

test("ages 6–7 start at 48 pieces with the reference closed in Studio", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "tablet");
  await page.setViewportSize({ width: 1133, height: 702 });
  await page.goto("/");
  await button(page, "Switch player, current player Guest").click();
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
  const reference = page.locator("#board-reference");
  const shots = (name: string) =>
    page.screenshot({ path: info.outputPath(name), scale: "css" });
  await expect(board).toBeEnabled();
  await expect(reference).toBeHidden();
  await button(page, "Reference picture").click();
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

  await button(page, "Reference picture").click();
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
  await button(page, "Settings").press("Enter");
  const settings = page.getByRole("dialog", { name: "Settings" });
  await expect(
    settings.getByRole("heading", { name: "Settings" }),
  ).toBeFocused();
  await expectNoScroll(page);
  await shots("48-settings.png");
  await page.keyboard.press("Escape");
  await expect(button(page, "Settings")).toBeFocused();

  await expect(page.locator(".placement-cue")).toHaveCSS(
    "clip-path",
    "inset(50%)",
  );
  await expect(button(page, "Zoom board")).toBeHidden();
  await expect(button(page, "Zoom in board")).toBeHidden();
  await expect(button(page, "Fit board")).toBeHidden();
  const layer = page.locator(".board-layer");
  await board.press("0");
  await expect(layer).toHaveCSS("transform", "matrix(1, 0, 0, 1, 0, 0)");
  await expectNoScroll(page);
});

test("108-piece Studio preserves tray controls as a narrow desktop window reflows", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "tablet-portrait");
  await page.setViewportSize({ width: 702, height: 1133 });
  await page.goto("/");
  await dinoSetup(page);
  await chooseSize(page, 108);
  await button(page, "Play 108 pieces").click();
  await expect(button(page, "Puzzle board")).toBeEnabled();
  const trayWidth = page.getByRole("slider", { name: "Tray width" });
  const expectPortraitFlow = async () => {
    await expect(button(page, "Settings")).toBeVisible();
    await expect(button(page, "Zoom in tray")).toBeVisible();
    await expect(trayWidth).toHaveCount(0);
    await expect(
      page.getByRole("separator", { name: "Resize tray" }),
    ).toBeVisible();
    await expect(page.locator(".table-status")).toHaveCSS("position", "static");
  };
  await expectPortraitFlow();
  const grip = page.getByRole("separator", { name: "Resize tray" });
  await grip.scrollIntoViewIfNeeded();
  const tray = page.locator(".studio-tray-card");
  const before = (await tray.boundingBox())!;
  const handle = (await grip.boundingBox())!;
  const area = (await page.locator(".seeded-play-area").boundingBox())!;
  const x = handle.x + handle.width / 2;
  const y = handle.y + handle.height / 2;
  const distance = area.width * 0.04;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x - distance, y);
  await page.mouse.up();
  await expect(grip).toHaveAttribute("aria-valuenow", "36");
  expect(
    Math.abs((await tray.boundingBox())!.x - (before.x - distance)),
  ).toBeLessThan(2);
  await expect(page.locator("#app")).not.toHaveAttribute("aria-busy", "true");
  await grip.press("ArrowUp");
  await expect(grip).toHaveAttribute("aria-valuenow", "37");
  await grip.press("Home");
  await expect(grip).toHaveAttribute("aria-valuenow", "24");
  await page.evaluate(() => window.scrollTo(0, 0));

  await page.screenshot({
    path: info.outputPath("108-portrait-start.png"),
    fullPage: true,
    scale: "css",
  });
  await page.setViewportSize({ width: 1133, height: 702 });
  await expect(button(page, "Settings")).toBeVisible();
  await expectNoScroll(page);
  await expect(trayWidth).toBeHidden();
  await expect(button(page, "Zoom in tray")).toBeVisible();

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
  await expect(button(page, "Settings")).toBeVisible();
  await expectPortraitFlow();
  await expect(page.locator(".board-viewport #board-reference")).toBeHidden();
  await page.screenshot({
    path: info.outputPath("108-portrait.png"),
    fullPage: true,
    scale: "css",
  });
  await page.setViewportSize({ width: 1133, height: 702 });
  await expect(button(page, "Settings")).toBeVisible();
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
  await expect(button(page, "Settings")).toBeVisible();
  await expect(button(page, "Navigator")).toBeHidden();
  await expect(page.locator("#board-reference")).toBeHidden();
  await expect(page.getByRole("group", { name: "Tray filter" })).toBeVisible();
  await expect(button(page, "All")).toHaveText("All · 150");
  await page.screenshot({
    path: info.outputPath("150-studio.png"),
    scale: "css",
  });

  await button(page, "Home").click();
  await openHomeSettings(page);
  await button(page, "Player preferences").click();
  await expandPreferenceFields(page);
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
