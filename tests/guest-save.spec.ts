import { startJustPlay } from "./seeded-helpers";
import { readSaveRecord, seedSaveRecord } from "./save-fixtures";
import { guestKey } from "../src/save-keys";
import { saveDatabaseName, saveStoreName } from "../src/save-database";
import { openHomeSettings } from "./home-settings";
import { expect, test, type Page } from "./layout-test";

async function place(page: Page, name: string, count: number) {
  await page.getByRole("button", { name: `${name} piece` }).click();
  await page.getByRole("button", { name: `${name} space` }).click();
  await expect(
    page.getByRole("status", { name: "Puzzle progress" }),
  ).toHaveText(`${count} of 4 pieces placed`);
}

test("a guest resumes the exact table, recovers an earlier save, and clears it", async ({
  page,
  context,
}, info) => {
  // Catches messages that only flash while a write is in flight.
  await context.addInitScript(() => {
    new MutationObserver((records) => {
      for (const { addedNodes } of records)
        for (const node of addedNodes)
          if (
            /Saving Guest table|Guest table saved/.test(node.textContent ?? "")
          )
            document.documentElement.dataset.saveNoise = node.textContent!;
    }).observe(document, { childList: true, subtree: true });
  });
  const quiet = async (current: Page, name: string) => {
    await expect(
      current.getByRole("status", { name: "Guest save status" }),
    ).toBeEmpty();
    expect(
      await current.locator("html").getAttribute("data-save-noise"),
    ).toBeNull();
    await current.screenshot({
      path: info.outputPath(`guest-quiet-${name}.png`),
      scale: "css",
    });
  };
  await page.goto("/");
  await startJustPlay(page);
  await place(page, "Top left", 1);
  await place(page, "Bottom right", 2);
  await quiet(page, "after-move");
  const shelf = page
    .getByRole("group", { name: "Loose pieces" })
    .getByRole("button");
  await expect(shelf).toHaveCount(2);
  const labels = await shelf.evaluateAll((buttons) =>
    buttons.map((button) => button.getAttribute("aria-label")),
  );
  await page.getByRole("button", { name: "Home", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Continue Guest table" }),
  ).toBeVisible();
  await quiet(page, "home");
  await page.close();

  const reopened = await context.newPage();
  await reopened.goto("/");
  await reopened.getByRole("button", { name: "Continue Guest table" }).click();
  await expect(
    reopened.getByRole("status", { name: "Puzzle progress" }),
  ).toHaveText("2 of 4 pieces placed");
  expect(
    await reopened
      .getByRole("group", { name: "Loose pieces" })
      .getByRole("button")
      .evaluateAll((buttons) =>
        buttons.map((button) => button.getAttribute("aria-label")),
      ),
  ).toEqual(labels);
  await quiet(reopened, "resume");

  await reopened.getByRole("button", { name: "Home" }).click();
  await reopened
    .getByRole("button", { name: "Use earlier Guest save" })
    .click();
  const earlier = reopened.getByRole("dialog", {
    name: "Use the earlier Guest save?",
  });
  await earlier.getByRole("button", { name: "Use earlier save" }).click();
  await expect(
    reopened.getByRole("status", { name: "Puzzle progress" }),
  ).toHaveText("1 of 4 pieces placed");
  await expect(
    reopened.getByRole("button", { name: "Undo", exact: true }),
  ).toBeDisabled();
  await expect(
    reopened.getByRole("status", { name: "Guest save status" }),
  ).toContainText("no undo history");
  await place(reopened, "Bottom right", 2);
  await expect(
    reopened.getByRole("status", { name: "Guest save status" }),
  ).toBeEmpty();

  const record = await readSaveRecord<{ current: { checksum: string } }>(
    reopened,
    guestKey,
  );
  record.current.checksum = "damaged";
  await seedSaveRecord(reopened, guestKey, record);

  await reopened.reload();
  await expect(
    reopened.getByRole("status", { name: "Guest save status" }),
  ).toContainText("Your last move may be missing.");
  await reopened.getByRole("button", { name: "Continue Guest table" }).click();
  await expect(
    reopened.getByRole("status", { name: "Puzzle progress" }),
  ).toHaveText("1 of 4 pieces placed");
  await reopened.getByRole("button", { name: "Bottom right piece" }).click();
  await expect(
    reopened.getByRole("button", { name: "Bottom right piece" }),
  ).toHaveAttribute("aria-pressed", "true");

  await reopened.getByRole("button", { name: "Home" }).click();
  await openHomeSettings(reopened);
  await reopened.getByRole("button", { name: "Clear Guest table" }).click();
  const dialog = reopened.getByRole("dialog", { name: "Clear Guest table?" });
  await reopened.evaluate(
    async ({ name, storeName, key }) => {
      const database = await new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open(name);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      const transaction = database.transaction(storeName, "readwrite");
      const store = transaction.objectStore(storeName);
      let held = true;
      document.addEventListener(
        "release-guest-transaction",
        () => {
          held = false;
        },
        { once: true },
      );
      transaction.oncomplete = () => database.close();
      const keepOpen = () => {
        if (held) store.get(key).onsuccess = keepOpen;
      };
      keepOpen();
    },
    { name: saveDatabaseName, storeName: saveStoreName, key: guestKey },
  );
  await dialog.getByRole("button", { name: "Clear table" }).click();
  try {
    await expect(dialog.getByRole("status")).toHaveText(
      "Clearing Guest table…",
    );
    await expect(
      dialog.getByRole("button", { name: "Keep playing" }),
    ).toBeDisabled();
    await reopened.keyboard.press("Escape");
    await expect(dialog).toBeVisible();
  } finally {
    await reopened.evaluate(() =>
      document.dispatchEvent(new Event("release-guest-transaction")),
    );
  }
  await expect(dialog).not.toBeVisible();
  await reopened.reload();
  await startJustPlay(reopened);
  await expect(
    reopened.getByRole("status", { name: "Puzzle progress" }),
  ).toHaveText("0 of 4 pieces placed");
});

test("a stale Guest tab cannot overwrite the table saved in another tab", async ({
  page,
  context,
}) => {
  await page.goto("/");
  await startJustPlay(page);
  await expect(page.locator(".save-note[data-save-idle]")).toBeEmpty();

  const stale = await context.newPage();
  await stale.goto("/");
  await stale.getByRole("button", { name: "Continue Guest table" }).click();

  await place(page, "Top left", 1);
  await place(stale, "Bottom right", 1);
  await expect(
    stale.getByRole("status", { name: "Guest save status" }),
  ).toHaveText(
    "The Guest table changed in another tab. Reload to reopen the saved table.",
  );

  await stale.reload();
  await stale.getByRole("button", { name: "Continue Guest table" }).click();
  await expect(
    stale.getByRole("button", { name: "Top left space" }),
  ).toBeDisabled();
  await expect(
    stale.getByRole("button", { name: "Bottom right piece" }),
  ).toBeVisible();
});

test("failed clear and restore leave the last saved Guest table available", async ({
  page,
}, info) => {
  await page.goto("/");
  await startJustPlay(page);
  await place(page, "Top left", 1);
  await page.getByRole("button", { name: "Home" }).click();

  await page.evaluate(() => {
    IDBObjectStore.prototype.put = () => {
      throw new DOMException(
        "Test storage write failure",
        "QuotaExceededError",
      );
    };
  });

  await openHomeSettings(page);
  await page.getByRole("button", { name: "Clear Guest table" }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Clear table" })
    .click();
  const saveStatus = page.getByRole("status", { name: "Guest save status" });
  await expect(saveStatus).toContainText(
    "The Guest table could not be cleared.",
  );

  await expect(page.locator(".home-settings")).not.toHaveAttribute("open");
  await expect(
    page.getByRole("button", { name: "Continue Guest table" }),
  ).toBeFocused();
  if (info.project.name === "tablet") {
    const originalViewport = page.viewportSize()!;
    for (const height of [606, 654]) {
      await page.setViewportSize({ width: 1133, height });
      const name = `failed-clear-recovery-${height}`;
      const path = info.outputPath(`${name}.png`);
      await page.screenshot({ path, scale: "css" });
      await info.attach(name, { path, contentType: "image/png" });
    }
    await page.setViewportSize(originalViewport);
  }

  await page.getByRole("button", { name: "Use earlier Guest save" }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Use earlier save" })
    .click();
  await expect(saveStatus).toHaveText(
    "Could not open the earlier save. Your current saved table is still available.",
  );

  await page.reload();
  await page.getByRole("button", { name: "Continue Guest table" }).click();
  await expect(
    page.getByRole("status", { name: "Puzzle progress" }),
  ).toHaveText("1 of 4 pieces placed");
});

test("legacy placements keep their history cursor across reload and branch from undo", async ({
  page,
}) => {
  const undo = page.getByRole("button", { name: "Undo", exact: true });
  const redo = page.getByRole("button", { name: "Redo", exact: true });
  const progress = page.getByRole("status", { name: "Puzzle progress" });
  await page.goto("/");
  await startJustPlay(page);
  await expect(undo).toBeDisabled();
  await place(page, "Top left", 1);
  await place(page, "Bottom right", 2);

  await undo.focus();
  await undo.press("Control+z");
  await expect(progress).toHaveText("1 of 4 pieces placed");
  await expect(undo).toBeFocused();
  await expect(
    page.getByRole("status", { name: "Move history status" }),
  ).toHaveText("Move undone.");
  const pieces = page
    .getByRole("group", { name: "Loose pieces" })
    .getByRole("button");
  const arrangement = await pieces.evaluateAll((buttons) =>
    buttons.map((button) => button.getAttribute("aria-label")),
  );

  await page.reload();
  await page.getByRole("button", { name: "Continue Guest table" }).click();
  await expect(undo).toBeEnabled();
  await expect(redo).toBeEnabled();
  expect(
    await pieces.evaluateAll((buttons) =>
      buttons.map((button) => button.getAttribute("aria-label")),
    ),
  ).toEqual(arrangement);
  await redo.press("Enter");
  await expect(progress).toHaveText("2 of 4 pieces placed");
  await expect(redo).toBeDisabled();
  await expect(redo).toBeFocused();

  await undo.click();
  await expect(progress).toHaveText("1 of 4 pieces placed");
  await place(page, "Bottom left", 2);
  await expect(redo).toBeDisabled();
  await expect(
    page.getByRole("button", { name: "Bottom right piece" }),
  ).toBeVisible();
});
