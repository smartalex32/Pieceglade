import { expect, test, type Locator, type Page } from "./layout-test";
import { openHomeSettings } from "./home-settings";
import { chooseSetupSize, playSetup } from "./seeded-helpers";

const button = (page: Page | Locator, name: string) =>
  page.getByRole("button", { name, exact: true });

async function tapBackdrop(page: Page, dialog: Locator, hasTouch: boolean) {
  const bounds = (await dialog.boundingBox())!;
  const { width, height } = page.viewportSize()!;
  const x =
    bounds.x > 4
      ? Math.floor(bounds.x / 2)
      : Math.floor((bounds.x + bounds.width + width) / 2);
  const y = Math.floor(height / 2);
  expect(x < bounds.x || x > bounds.x + bounds.width).toBe(true);
  if (hasTouch) await page.touchscreen.tap(x, y);
  else await page.mouse.click(x, y);
}

async function readingCheck(page: Page) {
  await button(page, "Start two-second wait").click();
  await button(page, "Continue to reading check").click();
  const word = await page.locator("#gate-question strong").textContent();
  const digits = { two: "2", four: "4", seven: "7", nine: "9" };
  await button(page, digits[word as keyof typeof digits]).press("Enter");
}

test("outside taps close menus and leave the preferences form open", async ({
  page,
  hasTouch,
}, info) => {
  await page.goto("/");
  await openHomeSettings(page);
  const homeSettings = page.locator(".home-settings");
  await page.screenshot({ path: info.outputPath("home-settings-open.png") });
  const outside = page.locator(".home-attempt-header > :first-child");
  if (hasTouch) await outside.tap();
  else await outside.click();
  await expect(homeSettings).not.toHaveAttribute("open", "");
  await page.screenshot({
    path: info.outputPath("home-settings-dismissed.png"),
  });

  await openHomeSettings(page);
  await button(page, "Player preferences").click();
  const preferences = page.getByRole("dialog", { name: "Player preferences" });
  await tapBackdrop(page, preferences, hasTouch);
  await expect(preferences).toBeVisible();
  await page.screenshot({
    path: info.outputPath("preferences-after-outside.png"),
  });
  await button(preferences, "Cancel").click();
  await page
    .getByRole("navigation")
    .getByRole("button", { name: "Puzzles", exact: true })
    .click();

  const filters = button(page, "Filters");
  await filters.click();
  const notStarted = page.getByRole("radio", { name: "Not started" });
  await notStarted.check();
  await expect(notStarted).toBeVisible();
  await page.screenshot({ path: info.outputPath("pictures-filters-open.png") });
  const search = page.getByRole("searchbox", { name: "Search puzzles" });
  if (hasTouch) await search.tap();
  else await search.click();
  await expect(filters).toHaveAttribute("aria-expanded", "false");
  await expect(button(page, "Remove filter: Not started")).toBeVisible();
  await page.screenshot({
    path: info.outputPath("pictures-filters-dismissed.png"),
  });
});

test("Home settings restores keyboard focus without a lingering tap outline", async ({
  page,
  hasTouch,
}, info) => {
  await page.goto("/");
  await openHomeSettings(page);
  const help = button(page, "Home Screen & storage help");
  const preferences = button(page, "Player preferences");
  const helpDialog = page.getByRole("dialog", {
    name: "Add to your Home Screen",
  });
  const helpTitle = helpDialog.getByRole("heading", {
    name: "Add to your Home Screen",
  });
  const preferencesDialog = page.getByRole("dialog", {
    name: "Player preferences",
  });
  const box = (await help.boundingBox())!;
  expect(box.width).toBeGreaterThanOrEqual(44);
  expect(box.height).toBe(box.width);
  await expect(help).toHaveCSS("border-radius", "50%");

  for (const { opener, dialog, close } of [
    { opener: help, dialog: helpDialog, close: "Done" },
    { opener: preferences, dialog: preferencesDialog, close: "Cancel" },
  ]) {
    await opener.press("Enter");
    await expect(dialog).toBeVisible();
    await dialog.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(opener).toBeFocused();
    await expect(opener).toHaveCSS("outline-style", "solid");

    if (hasTouch) await opener.tap();
    else await opener.click();
    if (dialog === helpDialog) {
      await expect(helpTitle).toBeFocused();
      await expect(helpTitle).toHaveCSS("outline-style", "none");
    }
    const dismiss = button(dialog, close);
    if (hasTouch) await dismiss.tap();
    else await dismiss.click();
    await expect(dialog).toBeHidden();
    await expect(opener).toHaveCSS("outline-style", "none");
    await page.screenshot({
      path: info.outputPath(`home-settings-after-${close.toLowerCase()}.png`),
      scale: "css",
    });
  }
});

test("outside taps close puzzle Settings and Workshop filters without clearing choices", async ({
  page,
  hasTouch,
}, info) => {
  await page.goto("/");
  await button(page, "See all 12 collections").click();
  await page
    .getByRole("navigation", { name: "Collections" })
    .getByRole("button", { name: /^Dinosaurs/ })
    .click();
  await button(page, "Play Dino Valley").click();
  await chooseSetupSize(page, 750);
  await playSetup(page);
  await expect(button(page, "Puzzle board")).toBeEnabled();
  await button(page, "Settings").click();
  const settings = page.getByRole("dialog", { name: "Settings" });
  const timer = settings.getByRole("switch", { name: "Show timer" });
  const before = await timer.isChecked();
  await timer.click();
  await expect(settings).toBeVisible();
  await expect(timer).toBeChecked({ checked: !before });
  await page.screenshot({
    path: info.outputPath("puzzle-settings-before-outside.png"),
  });
  const bounds = (await settings.boundingBox())!;
  const middleY = bounds.y + bounds.height / 2;
  await page.mouse.move(bounds.x + bounds.width / 2, middleY);
  await page.mouse.down();
  await page.mouse.move(bounds.x / 2, middleY, { steps: 4 });
  await page.mouse.up();
  await expect(settings).toBeVisible();
  await tapBackdrop(page, settings, hasTouch);
  await expect(settings).toBeHidden();
  await page.screenshot({
    path: info.outputPath("puzzle-settings-dismissed.png"),
  });
  await button(page, "Settings").click();
  await expect(timer).toBeChecked({ checked: !before });
  await tapBackdrop(page, settings, hasTouch);

  const opener = button(page, "Filters");
  await opener.click();
  const filters = page.getByRole("dialog", { name: "Filter pieces" });
  await button(filters, "Loose").click();
  await expect(filters).toBeVisible();
  await page.screenshot({
    path: info.outputPath("workshop-filters-before-outside.png"),
  });
  await tapBackdrop(page, filters, hasTouch);
  await expect(filters).toBeHidden();
  await expect(opener).toHaveAccessibleDescription("1 active filter");
  await page.screenshot({
    path: info.outputPath("workshop-filters-dismissed.png"),
  });
});

test("every main page shares Home's Settings and returns to where it was opened", async ({
  page,
}) => {
  await page.goto("/");
  const settings = page.locator(".home-settings");
  for (const name of ["Puzzles", "Make", "Stickers", "Journal"]) {
    await page
      .getByRole("navigation")
      .getByRole("button", { name, exact: true })
      .click();
    await openHomeSettings(page);
    for (const action of ["Player preferences", /^Storage and backup/])
      await expect(
        settings.getByRole("button", { name: action }),
      ).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(settings.locator("summary")).toBeFocused();
    await expect(settings).not.toHaveAttribute("open", "");
  }
  const achievements = page.locator('[data-tab="Achievements"]');
  await achievements.click();
  await openHomeSettings(page);
  await button(page, "Player preferences").click();
  await button(page, "Save preferences").click();
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(achievements).toHaveAttribute("aria-current", "page");
  await openHomeSettings(page);
  await button(page, "Offline collections").click();
  await readingCheck(page);
  await button(page, "Back").click();
  await expect(page.locator(".journal")).toBeVisible();
  await expect(button(page, "Offline collections")).toBeFocused();
});
