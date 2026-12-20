import { openHomeSettings } from "./home-settings";
import { expect, test, type Page } from "@playwright/test";
import { placeSeeded, showMore } from "./seeded-helpers";

const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });

async function dinoSetup(page: Page, title = "Dino Valley") {
  await button(page, "Browse all 12 collections").click();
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
  await expectNoScroll(page);
  await shots("48-zoomed.png");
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
  await button(page, "Start puzzle · 108 pieces").click();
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
  await button(page, "Start puzzle · 150 pieces").click();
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
  await button(page, "Start puzzle · 48 pieces").click();
  await expect(button(page, "Puzzle board")).toBeEnabled();
  await expect(page.locator(".seeded-table")).toHaveAttribute(
    "data-table-mode",
    "Playroom",
  );
  await expect(button(page, "Zoom board")).toBeHidden();
});
