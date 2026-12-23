import { expect, type Page, type TestInfo } from "@playwright/test";

export const confirmation = (page: Page) => page.locator(".confirm-dialog");

export async function captureConfirmation(
  page: Page,
  info: TestInfo,
  name: string,
) {
  await expect(confirmation(page)).toBeVisible();
  const path = info.outputPath(`confirm-${name}.png`);
  await page.screenshot({ path, scale: "css" });
  await info.attach(`confirm-${name}`, { path, contentType: "image/png" });
}

export async function answerConfirmation(page: Page, label: string) {
  await confirmation(page)
    .getByRole("button", { name: label, exact: true })
    .click();
  await expect(confirmation(page)).toHaveCount(0);
}
