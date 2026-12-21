import type { Page } from "@playwright/test";

export async function openHomeSettings(page: Page) {
  await page.locator(".home-settings > summary").waitFor();
  const closed = page.locator(".home-settings:not([open]) > summary");
  if (await closed.isVisible()) await closed.click();
}

export async function expandPreferenceFields(page: Page) {
  await page
    .getByRole("dialog", { name: "Player preferences" })
    .evaluate((dialog) => {
      for (const section of dialog.querySelectorAll<HTMLDetailsElement>(
        ".preference-section",
      ))
        section.open = true;
    });
}
