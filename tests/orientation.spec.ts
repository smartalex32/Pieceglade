import { devices, expect, test } from "@playwright/test";
import { chooseSetupSize, placeSeeded, playSetup } from "./seeded-helpers";

const title = "Turn your device sideways";

test("narrow iPad portrait cancels a drag and a wider portrait can resume", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "tablet");
  await page.setViewportSize({ width: 1133, height: 654 });
  await page.goto("/");
  await page.getByRole("button", { name: "See all 12 collections" }).click();
  await page
    .getByRole("navigation", { name: "Collections" })
    .getByRole("button", { name: /^Dinosaurs/ })
    .click();
  await page.getByRole("button", { name: "Play Dino Valley" }).click();
  await chooseSetupSize(page, 4);
  await playSetup(page);
  const board = page.getByRole("button", { name: "Puzzle board", exact: true });
  await expect(board).toBeEnabled();

  const pieces = page.locator(".seeded-shelf [data-piece]");
  const piece = Number(await pieces.first().getAttribute("data-piece"));
  await placeSeeded(page, piece);
  const progress = page.getByRole("status", { name: "Puzzle progress" });
  await expect(progress).toHaveText("1 of 4 pieces placed");
  await page.screenshot({
    path: info.outputPath("ipad-landscape.png"),
    scale: "css",
  });

  const tile = (await pieces.first().boundingBox())!;
  const box = (await board.boundingBox())!;
  await page.mouse.move(tile.x + tile.width / 2, tile.y + tile.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await expect(page.locator(".held-piece")).toBeVisible();

  await page.setViewportSize({ width: 699, height: 1010 });
  const notice = page.getByRole("dialog", { name: title });
  await expect(notice).toBeVisible();
  await expect(notice.getByRole("heading")).toBeFocused();
  await page.keyboard.press("Escape");
  await page.keyboard.press("Tab");
  await expect(notice).toBeVisible();
  await expect(page.locator(".held-piece")).toHaveCount(0);
  await board.evaluate((element) => element.focus());
  await expect(board).not.toBeFocused();
  await page.mouse.up();
  await page.screenshot({
    path: info.outputPath("ipad-narrow-portrait.png"),
    scale: "css",
  });

  await page.setViewportSize({ width: 700, height: 1010 });
  await expect(notice).toHaveCount(0);
  await expect(board).toBeEnabled();
  await expect(progress).toHaveText("1 of 4 pieces placed");
  const next = Number(await pieces.first().getAttribute("data-piece"));
  await placeSeeded(page, next);
  await expect(progress).toHaveText("2 of 4 pieces placed");
  await page.screenshot({
    path: info.outputPath("ipad-wide-portrait.png"),
    scale: "css",
  });
});

test("iPhone Safari shows a readable notice at large text and unblocks in landscape", async ({
  browser,
  baseURL,
}, info) => {
  test.skip(info.project.name !== "tablet");
  const page = await browser.newPage({ ...devices["iPhone 13"], baseURL });
  try {
    await page.goto("/");
    const notice = page.getByRole("dialog", { name: title });
    await expect(notice).toBeVisible();
    await page.screenshot({
      path: info.outputPath("iphone-portrait.png"),
      scale: "css",
    });
    await page.evaluate(() => {
      document.documentElement.style.fontSize = "200%";
    });
    expect(await notice.evaluate((el) => el.scrollWidth)).toBeLessThanOrEqual(
      390,
    );
    await page.screenshot({
      path: info.outputPath("iphone-portrait-large-text.png"),
      scale: "css",
    });
    await page.setViewportSize({ width: 844, height: 390 });
    await expect(notice).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Just play" })).toBeVisible();
  } finally {
    await page.close();
  }
});

test("Android shows the notice in portrait", async ({ page }, info) => {
  test.skip(info.project.name !== "compact-touch");
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("/");
  const notice = page.getByRole("dialog", { name: title });
  await expect(notice).toBeVisible();
  await notice.evaluate((dialog: HTMLDialogElement) => dialog.close());
  await expect(notice).toBeVisible();
  await page.screenshot({
    path: info.outputPath("android-portrait.png"),
    scale: "css",
  });
  await page.setViewportSize({ width: 568, height: 320 });
  await expect(page.getByRole("button", { name: "Just play" })).toBeVisible();
});

test("a tall desktop window still shows the app", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop");
  await page.setViewportSize({ width: 600, height: 800 });
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Just play" })).toBeVisible();
  await expect(page.getByRole("dialog", { name: title })).toHaveCount(0);
  await page.screenshot({
    path: info.outputPath("desktop-tall.png"),
    scale: "css",
  });
});
