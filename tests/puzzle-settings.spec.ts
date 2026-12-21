import { expect, test, type Page } from "@playwright/test";
import { chooseSetupSize, playSetup } from "./seeded-helpers";

const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });

async function start(page: Page, pieces: number) {
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await button(page, "See all 12 collections").click();
  await page
    .getByRole("navigation", { name: "Collections" })
    .getByRole("button", { name: /^Dinosaurs/ })
    .click();
  await button(page, "Play Dino Valley").click();
  await chooseSetupSize(page, pieces);
  await playSetup(page);
  await expect(button(page, "Puzzle board")).toBeEnabled({ timeout: 20_000 });
}

test("Playroom jumps to the hinted piece and keeps a simple toolbar", async ({
  page,
}, info) => {
  await start(page, 24);
  await expect(button(page, "Faint ghost")).toHaveCount(0);
  await expect(button(page, "Outlines")).toHaveCount(0);
  await button(page, "Next tray page").click();
  const tray = page.getByRole("group", { name: "Tray pages" });
  await expect(tray).toContainText("2 of");
  await button(page, "Hint").click();
  await expect(tray).toContainText("1 of");
  await expect(page.locator("[data-hint-target]")).toBeVisible();
  await expect(page.locator(".table-progress + .table-timer")).toBeVisible();
  await page.screenshot({
    path: info.outputPath("playroom-hint.png"),
    scale: "css",
  });
  await button(page, "Settings").click();
  const settings = page.getByRole("dialog", { name: "Settings" });
  await expect(
    settings.getByRole("switch", { name: "Forgiving snap" }),
  ).toHaveCount(0);
  await expect(
    settings.getByRole("switch", { name: "Show timer" }),
  ).toBeVisible();
  await page.screenshot({
    path: info.outputPath("settings-playroom.png"),
    scale: "css",
  });
});

for (const pieces of [108, 750]) {
  test(`${pieces} pieces share toolbar controls, settings and tray zoom`, async ({
    page,
  }, info) => {
    await start(page, pieces);
    await page.screenshot({
      path: info.outputPath(`table-default-${pieces}.png`),
      scale: "css",
    });
    await expect(button(page, "Hint")).toHaveCount(0);
    await expect(button(page, "Navigator")).toHaveCount(0);
    await expect(page.locator(".table-progress + .table-timer")).toBeVisible();
    const ghost = button(page, "Faint ghost");
    await expect(ghost).toHaveAttribute("aria-pressed", "true");
    await ghost.click();
    await expect(ghost).toHaveAttribute("aria-pressed", "false", {
      timeout: 20_000,
    });
    const outlines = button(page, "Outlines");
    const active = await outlines.getAttribute("aria-pressed");
    await outlines.click();
    await expect(outlines).toHaveAttribute(
      "aria-pressed",
      active === "true" ? "false" : "true",
      { timeout: 20_000 },
    );
    const reference = button(page, "Reference picture");
    await expect(reference).toHaveAttribute("aria-expanded", "false");
    await reference.click();
    await expect(page.locator("#board-reference")).toBeVisible();
    await reference.click();
    const tray = page.getByRole("group", { name: "Tray pages" });
    await expect(tray.getByRole("button")).toHaveCount(4);
    await tray.getByRole("button", { name: "Zoom in tray" }).click();
    await expect(tray.locator("output")).toHaveText("125%");
    await page.screenshot({
      path: info.outputPath(`table-${pieces}.png`),
      scale: "css",
    });
    await button(page, "Settings").click();
    const settings = page.getByRole("dialog", { name: "Settings" });
    await expect(
      settings.getByRole("heading", { name: "Settings" }),
    ).toBeFocused();
    await page.screenshot({
      path: info.outputPath(`settings-default-${pieces}.png`),
      scale: "css",
    });
    const snap = settings.getByRole("switch", { name: "Forgiving snap" });
    await expect(snap).toHaveCount(0);
    await expect(
      settings.getByRole("switch", { name: "Show timer" }),
    ).toBeVisible();
    await settings
      .locator("summary")
      .filter({ hasText: /^Look and feel$/ })
      .click();
    await settings.getByText("Bottom left", { exact: true }).click();
    await expect(
      settings.getByRole("radio", { name: "Bottom left" }),
    ).toBeChecked();
    await settings.getByLabel("Table color").fill("#acdff5");
    await expect(page.locator(".table")).toHaveCSS(
      "background-color",
      "rgb(172, 223, 245)",
    );
    await page.screenshot({
      path: info.outputPath(`settings-${pieces}.png`),
      scale: "css",
    });
    await settings.getByRole("button", { name: "Done" }).click();
    await expect(settings).toBeHidden();
    await expect(page.locator(".board-minimap")).toBeHidden();
    const board = button(page, "Puzzle board");
    const bounds = (await board.boundingBox())!;
    await board.dispatchEvent("wheel", {
      deltaY: -360,
      clientX: bounds.x + bounds.width / 2,
      clientY: bounds.y + bounds.height / 2,
      bubbles: true,
      cancelable: true,
    });
    await expect(page.locator(".board-minimap")).toBeVisible();
    await expect(page.locator(".board-minimap")).toHaveAttribute(
      "data-corner",
      "bottom-left",
    );
    await page.screenshot({
      path: info.outputPath(`zoom-preview-${pieces}.png`),
      scale: "css",
    });
  });
}
