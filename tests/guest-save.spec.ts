import { expect, test, type Page } from "@playwright/test";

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
    reopened.getByText("Your last move may be missing.", { exact: false }),
  ).toBeVisible();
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
  await dialog.getByRole("button", { name: "Clear table" }).click();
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
  await expect(stale.getByRole("alert")).toHaveText(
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
