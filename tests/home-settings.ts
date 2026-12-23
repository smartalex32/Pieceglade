import type { Page } from "@playwright/test";

export async function openHomeSettings(page: Page) {
  await page.locator(".home-settings > summary").waitFor();
  const closed = page.locator(".home-settings:not([open]) > summary");
  if (await closed.isVisible()) await closed.click();
}
