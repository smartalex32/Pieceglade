import { expect, type Page } from "@playwright/test";
import { openHomeSettings } from "./home-settings";

export async function storagePanel(page: Page, entry: string) {
  if (entry === "Storage and backup") await openHomeSettings(page);
  await page.getByRole("button", { name: entry, exact: true }).click();
  const gate = page.locator(".grown-up-dialog");
  await gate.getByRole("button", { name: "Start two-second wait" }).click();
  await page.clock.fastForward(2100);
  await gate.getByRole("button", { name: "Continue to reading check" }).click();
  const word = (await gate.locator("#gate-question strong").textContent())!;
  const digit = { two: "2", four: "4", seven: "7", nine: "9" }[word]!;
  await gate.getByRole("button", { name: digit, exact: true }).click();
  const panel = page.getByRole("dialog", { name: "Storage and backup" });
  await expect(panel.locator(".storage-totals")).toContainText("used");
  return panel;
}
