import { expect, test, type Page } from "@playwright/test";
import {
  achievementProgress,
  readAchievementEvidence,
} from "../src/achievements";
import { achievementCatalogue } from "../src/catalogue";
import { completionComparison } from "../src/completion-comparisons";
import {
  completionHistory,
  completionTotals,
  decodeCompletions,
  type Completion,
} from "../src/completions";

const places = ["Top left", "Top right", "Bottom left", "Bottom right"];
const progress = (page: Page) =>
  page.getByRole("status", { name: "Puzzle progress" });

async function place(page: Page, index: number) {
  const name = places[index];
  await page.getByRole("button", { name: `${name} piece` }).press("Enter");
  await page.getByRole("button", { name: `${name} space` }).press("Enter");
  await expect(progress(page)).toContainText(`${index + 1} of 4 pieces placed`);
}

function getRecord(page: Page, key: string) {
  return page.evaluate(async (key) => {
    const open = indexedDB.open("pieceglade");
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
    });
    try {
      const read = db.transaction("guest").objectStore("guest").get(key);
      return await new Promise((resolve, reject) => {
        read.onsuccess = () => resolve(read.result);
        read.onerror = () => reject(read.error);
      });
    } finally {
      db.close();
    }
  }, key);
}

async function storagePanel(page: Page, entry: string) {
  await page.getByRole("button", { name: entry, exact: true }).click();
  const gate = page.locator(".grown-up-dialog");
  await gate.getByRole("button", { name: "Start two-second wait" }).click();
  await page.clock.fastForward(2100);
  await gate.getByRole("button", { name: "Continue to reading check" }).click();
  const word = (await gate.locator("#gate-question strong").textContent())!;
  const digit = { two: "2", four: "4", seven: "7", nine: "9" }[word]!;
  await gate.getByRole("button", { name: digit, exact: true }).click();
  const panel = page.getByRole("dialog", { name: "Storage and backup" });
  await expect(panel.locator(".storage-totals")).toContainText(
    "Estimated item usage",
  );
  return panel;
}

test("full storage keeps playing and retries two moves with undo after reload", async ({
  page,
}, info) => {
  await page.clock.install();
  await page.goto("/");
  await page.getByRole("button", { name: "Just play" }).click();
  await expect(
    page.getByRole("button", { name: "Top left piece" }),
  ).toBeEnabled();
  await expect
    .poll(() => getRecord(page, "table"))
    .toMatchObject({
      current: { placed: [] },
    });
  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (value, key) {
      if (
        key === "table" &&
        document.documentElement.hasAttribute("data-test-quota")
      ) {
        document.documentElement.dataset.testAttempts = String(
          Number(document.documentElement.dataset.testAttempts ?? 0) + 1,
        );
        throw new DOMException(
          "Synthetic quota exhaustion",
          "QuotaExceededError",
        );
      }
      return put.call(this, value, key);
    };
    document.documentElement.setAttribute("data-test-quota", "");
  });
  await place(page, 0);
  await place(page, 1);
  await expect(
    page.getByRole("status", { name: "Guest save status" }),
  ).toContainText("2 unsaved moves");
  await expect(page.locator("html")).toHaveAttribute("data-test-attempts", "1");
  expect(await getRecord(page, "table")).toMatchObject({
    current: { placed: [] },
  });
  const quotaImage = info.outputPath("quota-recovery.png");
  await page.screenshot({ path: quotaImage });
  await info.attach("Quota recovery", {
    path: quotaImage,
    contentType: "image/png",
  });
  const panel = await storagePanel(page, "Free up space");
  await expect(
    panel.getByText("Backup status unavailable", { exact: false }),
  ).toBeVisible();
  await expect(panel.getByRole("button", { name: "Clear board" })).toHaveCount(
    0,
  );
  await panel.getByRole("button", { name: "Lock and go back" }).click();
  await page.clock.fastForward(60_000);
  await expect(page.locator("html")).toHaveAttribute("data-test-attempts", "2");
  await expect(
    page.getByRole("status", { name: "Guest save status" }),
  ).toContainText("2 unsaved moves");
  await page.evaluate(() =>
    document.documentElement.removeAttribute("data-test-quota"),
  );
  await page.clock.fastForward(60_000);
  await expect(
    page.getByRole("button", { name: "Free up space" }),
  ).toBeHidden();
  await page.reload();
  await page.getByRole("button", { name: "Continue Guest table" }).click();
  await expect(progress(page)).toHaveText("2 of 4 pieces placed");
  await page.getByRole("button", { name: "Undo", exact: true }).press("Enter");
  await expect(progress(page)).toHaveText("1 of 4 pieces placed");
  await page.getByRole("button", { name: "Undo", exact: true }).press("Enter");
  await expect(progress(page)).toHaveText("0 of 4 pieces placed");
});

test("clear keeps the finish, deletion keeps the sticker, and undo expires", async ({
  page,
}, info) => {
  await page.clock.install();
  await page.goto("/");
  await page.getByRole("button", { name: "Just play" }).click();
  for (let index = 0; index < 4; index++) await place(page, index);
  await expect(page.locator(".finish")).toBeVisible();
  const finishes = async () =>
    decodeCompletions(await getRecord(page, "completions:table"));
  const nav = page.getByRole("navigation");
  await nav.getByRole("button", { name: "Home", exact: true }).click();
  const panel = await storagePanel(page, "Storage and backup");
  const inventoryImage = info.outputPath("storage-inventory.png");
  await page.screenshot({ path: inventoryImage });
  await info.attach("Storage inventory", {
    path: inventoryImage,
    contentType: "image/png",
  });
  page.on("dialog", (dialog) => dialog.accept());
  const clear = panel.getByRole("button", { name: "Clear board" });
  const remove = panel.getByRole("button", { name: "Delete attempt" });
  const undo = panel.getByRole("button", { name: "Undo", exact: true });
  await clear.click();
  await expect(clear).toBeHidden();
  expect(completionHistory(await finishes(), [])).toHaveLength(1);
  await undo.click();
  await expect(clear).toBeVisible();
  await clear.click();
  await expect(clear).toBeHidden();
  await remove.click();
  await expect(remove).toBeHidden();
  expect(
    completionTotals(completionHistory(await finishes(), []), []),
  ).toMatchObject({ finishes: 0, piecesPlaced: 0 });
  expect([...(await finishes()).values()][0]).toMatchObject({
    awardOnly: true,
  });
  await undo.click();
  await expect(remove).toBeVisible();
  expect(completionHistory(await finishes(), [])).toHaveLength(1);
  await remove.click();
  await expect(undo).toBeVisible();
  await page.clock.fastForward(10_001);
  await expect(undo).toBeHidden();
  await panel.getByRole("button", { name: "Lock and go back" }).click();
  await page.reload();
  await nav.getByRole("button", { name: "Stickers" }).click();
  await expect(page.locator(".reward-total")).toContainText("1 earned");
});

test("a stale clear leaves another tab's newer save intact", async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== "desktop", "Cross-tab check in Chromium");
  await page.clock.install();
  await page.goto("/");
  await page.getByRole("button", { name: "Just play" }).click();
  await place(page, 0);
  await page.getByRole("button", { name: "Home", exact: true }).last().click();
  const panel = await storagePanel(page, "Storage and backup");
  const other = await context.newPage();
  await other.goto("/");
  await other.getByRole("button", { name: "Continue Guest table" }).click();
  const second = places[1];
  await other.getByRole("button", { name: `${second} piece` }).press("Enter");
  await other.getByRole("button", { name: `${second} space` }).press("Enter");
  await expect(progress(other)).toHaveText("2 of 4 pieces placed");
  page.on("dialog", (dialog) => dialog.accept());
  await panel.getByRole("button", { name: "Clear board" }).click();
  await expect(panel.getByRole("status")).toContainText(
    "This saved item changed",
  );
  expect(await getRecord(page, "table")).toMatchObject({
    current: { placed: [0, 1] },
  });
});

test("deleting the qualifying finish retains its achievement and recalculates records", async ({
  page,
}) => {
  await page.clock.install();
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Just play" })).toBeVisible();
  const finishes: Completion[] = [9_000, 15_000, 10_000].map(
    (activeMs, index) => ({
      engineVersion: 2,
      grid: "6x4",
      artworkVersion: "dino-valley-1",
      seed: index,
      artwork: "dino-valley-1",
      attemptId: `fixture-${index}`,
      pieces: 24,
      rules: { turning: false },
      mode: "Playroom",
      finishedAt: index + 1,
      activity: {
        fullyTimed: true,
        highestHelp: "Unassisted",
        sessions: [
          { startedAt: index + 1, activeMs, days: { "2026-01-01": activeMs } },
        ],
      },
    }),
  );
  await page.evaluate(async (rows) => {
    const open = indexedDB.open("pieceglade");
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
    });
    try {
      const transaction = db.transaction("guest", "readwrite");
      transaction.objectStore("guest").put(
        {
          schema: 1,
          records: Object.fromEntries(rows.map((row) => [row.attemptId, row])),
        },
        "completions:table",
      );
      await new Promise<void>((resolve, reject) => {
        transaction.oncomplete = () => resolve();
        transaction.onabort = () => reject(transaction.error);
      });
    } finally {
      db.close();
    }
  }, finishes);

  expect(
    completionComparison(finishes[2], finishes, true)?.pictureRecord,
  ).toBeUndefined();
  const panel = await storagePanel(page, "Storage and backup");
  page.on("dialog", (dialog) => dialog.accept());
  const buttons = panel.getByRole("button", { name: "Delete attempt" });
  await expect(buttons).toHaveCount(3);
  await buttons.first().click();
  await expect(buttons).toHaveCount(2);
  const stored = await getRecord(page, "completions:table");
  const rows = decodeCompletions(stored);
  const live = completionHistory(rows, []);
  expect(completionTotals(live, [])).toMatchObject({
    finishes: 2,
    piecesPlaced: 48,
  });
  expect(
    completionComparison(live[1], live, true)?.pictureRecord,
  ).toMatchObject({
    improvementMs: 5_000,
    priorFinishedAt: finishes[1].finishedAt,
  });
  const earned = readAchievementEvidence(stored);
  expect(earned?.awards).toContainEqual([
    "mastery:largest:24",
    {
      id: finishes[0].attemptId,
      artwork: finishes[0].artwork,
      date: finishes[0].finishedAt,
    },
  ]);
  expect(
    achievementProgress(live, [], earned, achievementCatalogue).families.find(
      ({ id }) => id === "mastery",
    )?.tiers[0].earned?.id,
  ).toBe(finishes[0].attemptId);
  const undo = panel.getByRole("button", { name: "Undo", exact: true });
  await undo.click();
  await expect(buttons).toHaveCount(3);
  const restored = await getRecord(page, "completions:table");
  expect(readAchievementEvidence(restored)).toEqual(earned);
  expect(
    completionHistory(decodeCompletions(restored), []).map(
      ({ attemptId }) => attemptId,
    ),
  ).toEqual(finishes.map(({ attemptId }) => attemptId));
});
