import { writeFile } from "node:fs/promises";
import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { auditTime, breakUiEntries } from "./fixtures/break-ui-roster";

test.use({ serviceWorkers: "block" });

const datasets = {
  demo: "Demo data",
  worst: "Worst case",
  empty: "Empty",
  singleton: "One player",
} as const;

async function showData(page: Page, mode: keyof typeof datasets) {
  await page.clock.setFixedTime(auditTime);
  await page.route("**/__break-ui", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: `<form aria-label="Audit data">${Object.entries(datasets)
        .map(
          ([key, label]) =>
            `<label><input type="radio" name="data" value="${key}">${label}</label>`,
        )
        .join("")}</form>`,
    }),
  );
  await page.goto("/__break-ui");
  await page.getByRole("radio", { name: datasets[mode], exact: true }).check();
  const selected = await page.locator("input[name=data]:checked").inputValue();
  await page.evaluate(async (entries) => {
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open("pieceglade", 1);
      request.onupgradeneeded = () => request.result.createObjectStore("guest");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = database.transaction("guest", "readwrite");
        const store = tx.objectStore("guest");
        store.clear();
        for (const [key, value] of entries) store.put(value, key);
        tx.oncomplete = () => resolve();
        tx.onabort = () => reject(tx.error);
      });
    } finally {
      database.close();
    }
  }, breakUiEntries(mode));
  await page.goto(`/?data=${selected}`);
}

async function capture(page: Page, info: TestInfo, name: string) {
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: info.outputPath(`${name}.png`), scale: "css" });
  const layout = await page.evaluate(() => {
    const dialog = document.querySelector("dialog[open]");
    const labels = [
      ...document.querySelectorAll(".appearance-nav button span"),
    ];
    const nav = labels.map((label) => {
      const range = document.createRange();
      range.selectNodeContents(label);
      return { label: label.textContent, lines: range.getClientRects().length };
    });
    return {
      width: innerWidth,
      rootText: getComputedStyle(document.documentElement).fontSize,
      pageWidth: document.documentElement.scrollWidth,
      dialogWidth: dialog?.clientWidth,
      dialogContentWidth: dialog?.scrollWidth,
      nav,
    };
  });
  // Capture #85 and other layout measurements without interrupting the audit.
  await writeFile(
    info.outputPath(`${name}-layout.json`),
    JSON.stringify(layout, null, 2),
  );
  return layout;
}

const picker = (page: Page) =>
  page.getByRole("dialog", { name: "Who’s playing?" });
const switcher = (page: Page) =>
  page.getByRole("button", { name: /^Switch player/ });

test.beforeEach(async ({ page }, info) => {
  test.skip(
    info.project.name !== "desktop",
    "One browser worker for the temporary audit",
  );
  await page.setViewportSize({ width: 320, height: 720 });
  await page.addInitScript(() => {
    document.addEventListener("DOMContentLoaded", () => {
      document.documentElement.style.fontSize = "200%";
    });
  });
});

for (const mode of ["demo", "empty", "singleton", "worst"] as const) {
  test(`break-ui player picker — ${mode}`, async ({ page }, info) => {
    await showData(page, mode);
    if (mode === "worst") {
      await page.reload();
      await expect(page).toHaveURL(/\?data=worst/);
    }
    if (mode === "empty")
      await page.getByRole("button", { name: "Set up players" }).click();
    else await switcher(page).click();
    const dialog = picker(page);
    const cards = dialog.locator(".player-card");
    await expect(cards).toHaveCount(
      mode === "worst" ? 9 : mode === "empty" ? 1 : 2,
    );
    await capture(page, info, `picker-${mode}-320-200`);
    if (mode === "worst") {
      await expect(
        dialog.getByRole("button", { name: "Add a player" }),
      ).toBeDisabled();
      await expect(cards.first()).toContainText(
        "Aleksandra Marianna Wiśniewska-Kowalczyk",
      );
      for (const name of ["👩🏽‍💻 Priya", "王秀英", "نور الهدى عبد الرحمن", "J"]) {
        await expect(
          cards.filter({
            has: page.locator("strong").getByText(name, { exact: true }),
          }),
        ).toHaveCount(1);
      }
      const last = cards.filter({ has: page.getByText("J", { exact: true }) });
      await last.click();
      await expect(switcher(page)).toHaveAccessibleName(
        "Switch player, current player J",
      );
      await capture(page, info, "singleton-profile-no-table-320-200");
    }
  });
}

test("break-ui Home and Library with a 60-attempt archive", async ({
  page,
}, info) => {
  await page.route("**/fern-creek-1-thumb.webp", (route) =>
    route.fulfill({ status: 404 }),
  );
  await showData(page, "worst");
  await expect(
    page.getByRole("button", { name: "Continue puzzle" }),
  ).toBeVisible();
  await expect(page.locator(".home-attempt-list li")).toHaveCount(11);
  await capture(page, info, "home-60-attempts-320-200");
  await page.getByRole("button", { name: "Paused (48)" }).click();
  const paused = page.locator(".home-attempt-list li");
  await expect(paused).toHaveCount(48);
  await capture(page, info, "paused-48-attempts-320-200");
  await paused
    .last()
    .getByRole("button", { name: /Resume/ })
    .scrollIntoViewIfNeeded();
  await capture(page, info, "paused-last-attempt-320-200");
  await page.getByRole("button", { name: "Back to Home" }).click();
  await page.getByRole("button", { name: "Puzzle details" }).click();
  const history = page.getByRole("dialog", { name: "Dino Valley" });
  await expect(
    history.getByRole("button", { name: "Resume attempt 60", exact: true }),
  ).toBeAttached();
  await capture(page, info, "history-60-attempts-320-200");
  await page.keyboard.press("Escape");
  await page
    .getByRole("navigation", { name: "Main navigation" })
    .getByRole("button", { name: "Pictures" })
    .click();
  await expect(
    page.getByRole("button", { name: "Choose an attempt: Dino Valley" }),
  ).toBeVisible();
  const fern = page.getByRole("button", { name: "Play Fern Creek" });
  await fern.scrollIntoViewIfNeeded();
  await expect(fern.locator(".preview-unavailable")).toBeVisible();
  await capture(page, info, "library-missing-preview-320-200");
});
