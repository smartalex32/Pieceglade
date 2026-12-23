import {
  answerConfirmation,
  captureConfirmation,
  confirmation,
} from "./confirm-helpers";
import { openHomeSettings } from "./home-settings";
import { expect, test, type Locator, type Page } from "./layout-test";
import {
  answerOfflineCheck,
  offlineBack,
  offlineEntry,
} from "./offline-helpers";
import { startJustPlay } from "./seeded-helpers";

const button = (scope: Page | Locator, name: string) =>
  scope.getByRole("button", { name, exact: true });
const goTo = (page: Page, name: string) =>
  page.getByRole("navigation").getByRole("button", { name, exact: true });

async function openStorage(page: Page) {
  await openHomeSettings(page);
  await button(page, "Storage and backup").click();
  await answerOfflineCheck(page);
  const panel = page.getByRole("dialog", { name: "Storage and backup" });
  await expect(panel.locator(".storage-totals")).toContainText("used");
  return panel;
}

async function tapOutside(page: Page, hasTouch: boolean) {
  const y = page.viewportSize()!.height / 2;
  if (hasTouch) await page.touchscreen.tap(5, y);
  else await page.mouse.click(5, y);
}

test("cancel, Escape and outside taps keep data and return focus inside Storage", async ({
  page,
  hasTouch,
  browserName,
}, info) => {
  const tab = browserName === "webkit" ? "Alt+Tab" : "Tab";
  await page.goto("/");
  const panel = await openStorage(page);
  await button(panel, "Manage Guest’s saved data").click();
  const erase = button(panel, "Delete time and activity");
  const status = panel.locator(".storage-status");
  const question = confirmation(page);
  const cancel = button(question, "Cancel");

  await erase.click();
  await expect(
    page.getByRole("dialog", { name: "Delete time and activity for Guest?" }),
  ).toBeVisible();
  await expect(cancel).toBeFocused();
  await captureConfirmation(page, info, "delete-time");
  for (const dismiss of [
    () => cancel.click(),
    () => page.keyboard.press("Escape"),
    () => tapOutside(page, hasTouch),
  ]) {
    if (!(await question.count())) await erase.click();
    await dismiss();
    await expect(question).toHaveCount(0);
    await expect(panel).toBeVisible();
    await expect(erase).toBeFocused();
    await expect(status).toHaveText("");
  }
  await erase.click();
  await cancel.click();
  await expect(erase).toHaveCSS("outline-style", "none");

  // Enter lands on Cancel first; the action needs a deliberate Tab.
  await erase.press("Enter");
  await expect(cancel).toBeFocused();
  await expect(cancel).toHaveCSS("outline-style", "solid");
  await page.keyboard.press("Enter");
  await expect(erase).toBeFocused();
  await expect(status).toHaveText("");

  await erase.press("Enter");
  await page.keyboard.press(tab);
  await expect(button(question, "Delete time and activity")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(status).toContainText("Time and activity deleted for Guest.");
  await expect(panel).toBeVisible();
});

test("leaving an unsaved crop and removing downloads ask first", async ({
  page,
}, info) => {
  test.setTimeout(120_000);
  await page.goto("/");
  await startJustPlay(page);
  await button(page, "Home").last().click();
  await goTo(page, "Make").click();
  const png = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 640;
    canvas.height = 480;
    canvas.getContext("2d")!.fillRect(0, 0, 320, 480);
    return canvas.toDataURL().split(",")[1];
  });
  const [picker] = await Promise.all([
    page.waitForEvent("filechooser"),
    button(page, "Files").click(),
  ]);
  await picker.setFiles({
    name: "crop.png",
    mimeType: "image/png",
    buffer: Buffer.from(png, "base64"),
  });
  const crop = page.locator('.photo-import[data-make-phase="crop"]');
  // The editor takes focus once the photo opens, which closes an open menu.
  await expect(
    page.getByRole("heading", { name: "Crop your photo" }),
  ).toBeFocused();

  await openHomeSettings(page);
  const clear = button(page, "Clear Guest table");
  await clear.click();
  await captureConfirmation(page, info, "leave-photo");
  await answerConfirmation(page, "Keep editing");
  await expect(crop).toBeVisible();
  await expect(clear).toBeFocused();

  // Offline collections is itself a dialog over the crop.
  await offlineEntry(page).click();
  await answerOfflineCheck(page);
  const offline = page.getByRole("dialog", { name: "Offline collections" });
  await offline.getByRole("button", { name: /^Space / }).click();
  await button(offline, "Download all Space pictures").click();
  const removeAll = button(offline, "Remove all Space pictures");
  await removeAll.click();
  await captureConfirmation(page, info, "remove-downloads");
  await page.keyboard.press("Escape");
  await expect(confirmation(page)).toHaveCount(0);
  await expect(offline).toBeVisible();
  await expect(removeAll).toBeFocused();
  await offlineBack(page).click();
  await offlineBack(page).click();

  await openHomeSettings(page);
  await clear.click();
  await answerConfirmation(page, "Leave photo");
  await expect(crop).toHaveCount(0);
  const clearDialog = page.getByRole("dialog", { name: "Clear Guest table?" });
  await expect(clearDialog).toBeVisible();
  await button(clearDialog, "Keep playing").click();

  const panel = await openStorage(page);
  await button(panel, "Manage downloaded pictures").click();
  const remove = button(panel, "Remove cached art");
  await remove.click();
  await captureConfirmation(page, info, "remove-cached-art");
  await answerConfirmation(page, "Cancel");
  await expect(remove).toBeFocused();
  await remove.click();
  await answerConfirmation(page, "Remove cached art");
  await expect(panel.locator(".storage-status")).toHaveText(
    "Cached artwork removed.",
  );
});
