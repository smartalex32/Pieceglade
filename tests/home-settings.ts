import type { Page } from "@playwright/test";

export async function openHomeSettings(page: Page) {
  await page.locator(".home-settings > summary").waitFor();
  const closed = page.locator(".home-settings:not([open]) > summary");
  if (await closed.isVisible()) await closed.click();
}

export async function openPreferenceSection(page: Page, title: string) {
  await page
    .getByRole("dialog", { name: "Player preferences" })
    .locator(".preference-section:not([open]) > summary")
    .getByText(title, { exact: true })
    .click();
}
