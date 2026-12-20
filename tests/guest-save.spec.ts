import { expect, test, type Page } from "@playwright/test";
import { setHelpers } from "./seeded-helpers";

async function place(page: Page, name: string, count: number) {
  await setHelpers(page, false);
  await page.getByRole("button", { name: `${name} piece` }).click();
  await page.getByRole("button", { name: `${name} space` }).click();
  await expect(
    page.getByRole("status", { name: "Puzzle progress" }),
  ).toHaveText(`${count} of 4 pieces placed`);
}

test("a guest resumes the exact table, recovers an earlier save, and clears it", async ({
  page,
  context,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Just play" }).click();
  await place(page, "Top left", 1);
  await place(page, "Bottom right", 2);
  await expect(page.getByText("Guest table saved.")).toBeVisible();
  const shelf = page
    .getByRole("group", { name: "Loose pieces" })
    .getByRole("button");
  await expect(shelf).toHaveCount(2);
  const labels = await shelf.evaluateAll((buttons) =>
    buttons.map((button) => button.getAttribute("aria-label")),
  );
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
  await setHelpers(reopened, true);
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

  await reopened.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open("pieceglade");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction("guest", "readwrite");
      const store = transaction.objectStore("guest");
      const request = store.get("table");
      request.onsuccess = () => {
        const record = request.result;
        record.current.checksum = "damaged";
        store.put(record, "table");
      };
      transaction.oncomplete = () => resolve();
      transaction.onabort = () => reject(transaction.error);
    });
    db.close();
  });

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
  await reopened.getByRole("button", { name: "Clear Guest table" }).click();
  const dialog = reopened.getByRole("dialog", { name: "Clear Guest table?" });
  await reopened.evaluate(async () => {
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open("pieceglade");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const transaction = database.transaction("guest", "readwrite");
    const store = transaction.objectStore("guest");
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
      if (held) store.get("table").onsuccess = keepOpen;
    };
    keepOpen();
  });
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
  await reopened.getByRole("button", { name: "Just play" }).click();
  await expect(
    reopened.getByRole("status", { name: "Puzzle progress" }),
  ).toHaveText("0 of 4 pieces placed");
});

test("a stale Guest tab cannot overwrite the table saved in another tab", async ({
  page,
  context,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Just play" }).click();
  await expect(page.getByText("Guest table saved.")).toBeVisible();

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
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Just play" }).click();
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

  await page.getByRole("button", { name: "Clear Guest table" }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Clear table" })
    .click();
  const saveStatus = page.getByRole("status", { name: "Guest save status" });
  await expect(saveStatus).toContainText(
    "The Guest table could not be cleared.",
  );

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
  await page.getByRole("button", { name: "Just play" }).click();
  await setHelpers(page, true);
  await expect(undo).toBeDisabled();
  await place(page, "Top left", 1);
  await place(page, "Bottom right", 2);

  await setHelpers(page, true);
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
  await setHelpers(page, true);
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
  await setHelpers(page, true);
  await expect(redo).toBeDisabled();
  await expect(
    page.getByRole("button", { name: "Bottom right piece" }),
  ).toBeVisible();
});
