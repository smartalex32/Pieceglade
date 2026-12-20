import type { Page } from "@playwright/test";

export async function openHomeSettings(page: Page, existingControl?: string) {
  const settings = page.locator(".home-settings > summary");
  const visibleEntry = existingControl
    ? settings.or(
        page.getByRole("button", { name: existingControl, exact: true }),
      )
    : settings;
  await visibleEntry.first().waitFor();
  const closed = page.locator(".home-settings:not([open]) > summary");
  if (await closed.isVisible()) await closed.click();
}
