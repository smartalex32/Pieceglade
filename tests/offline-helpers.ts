import { expect, type Page } from "@playwright/test";
import { openHomeSettings } from "./home-settings";

export const offlineEntry = (page: Page) =>
  page
    .locator(".home-settings")
    .getByRole("button", { name: "Offline collections", exact: true });
export const offlineTitle = (page: Page) =>
  page.getByRole("heading", { name: "Offline collections", exact: true });
export const offlineBack = (page: Page) =>
  page.getByRole("button", { name: "Back", exact: true });
export const grownUps = (page: Page) => page.locator(".grown-up-dialog");

export async function answerOfflineCheck(page: Page, wrong = false) {
  const gate = grownUps(page);
  await gate
    .getByRole("button", { name: "Hold for two seconds" })
    .press("Space", { delay: 2100 });
  const words = { two: "2", four: "4", seven: "7", nine: "9" };
  const word = (await gate
    .locator("#gate-question strong")
    .textContent()) as keyof typeof words;
  const digit = wrong
    ? Object.values(words).find((value) => value !== words[word])
    : words[word];
  await gate.getByRole("button", { name: digit, exact: true }).click();
}

export async function offlineList(page: Page) {
  await page
    .getByRole("navigation")
    .getByRole("button", { name: "Home", exact: true })
    .click();
  await openHomeSettings(page);
  await offlineEntry(page).click();
  await answerOfflineCheck(page);
  await expect(offlineTitle(page)).toBeFocused();
}

export async function manageSpace(page: Page) {
  await offlineList(page);
  await page.getByRole("button", { name: /^Space / }).click();
}
