import { expect, test, type Page } from "@playwright/test";

const picker = (page: Page) => page.getByRole("dialog");
const switchButton = (page: Page) =>
  page.getByRole("button", { name: /^Switch player/ });

async function newPlayer(page: Page) {
  const setup = page.getByRole("button", { name: "Set up players" });
  await expect(picker(page)).toBeHidden();
  await setup.or(switchButton(page)).click();
  await picker(page).getByRole("button", { name: "Add a player" }).click();
}

async function namePlayer(page: Page, name: string, submit = "Create player") {
  await picker(page).getByRole("textbox", { name: "Name" }).fill(name);
  await picker(page).getByRole("button", { name: submit }).click();
}

async function switchTo(page: Page, name: string) {
  await switchButton(page).click();
  await picker(page)
    .getByRole("button", { name: new RegExp(`^${name}\\b`) })
    .click();
  await expect(switchButton(page)).toHaveAccessibleName(
    `Switch player, current player ${name}`,
  );
}

async function place(page: Page, piece: string, count: number) {
  await page.getByRole("button", { name: `${piece} piece` }).click();
  await page.getByRole("button", { name: `${piece} space` }).click();
  await progress(page, count);
}

async function progress(page: Page, count: number) {
  await expect(
    page.getByRole("status", { name: "Puzzle progress" }),
  ).toHaveText(`${count} of 4 pieces placed`);
}

test("players switch from the table and Home, and reopen their own saved pieces", async ({
  page,
  context,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Just play" }).click();
  await place(page, "Top left", 1);
  await newPlayer(page);
  await picker(page).getByRole("radio", { name: "Fox" }).press("Space");
  await expect(picker(page).getByRole("radio", { name: "Fox" })).toBeChecked();
  await picker(page).getByRole("radio", { name: "6–7" }).press("Space");
  await namePlayer(page, "Mia");
  await page.getByRole("button", { name: "Play Dino Valley" }).click();
  await progress(page, 0);
  await place(page, "Bottom right", 1);

  await switchTo(page, "Guest");
  await page.getByRole("button", { name: "Continue Guest table" }).click();
  await expect(
    page.getByRole("button", { name: "Top left space" }),
  ).toBeDisabled();
  await expect(
    page.getByRole("button", { name: "Bottom right piece" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Home" }).click();
  await switchTo(page, "Mia");
  await page.close();

  const reopened = await context.newPage();
  await reopened.goto("/");
  await expect(switchButton(reopened)).toHaveAccessibleName(
    "Switch player, current player Mia",
  );
  await reopened.getByRole("button", { name: "Continue puzzle" }).click();
  await expect(
    reopened.getByRole("button", { name: "Bottom right space" }),
  ).toBeDisabled();
  await expect(
    reopened.getByRole("button", { name: "Top left piece" }),
  ).toBeVisible();

  await switchTo(reopened, "Guest");
  await reopened.getByRole("button", { name: "Clear Guest table" }).click();
  await picker(reopened).getByRole("button", { name: "Clear table" }).click();
  await expect(
    reopened.getByRole("button", { name: "Just play" }),
  ).toBeVisible();
  await switchTo(reopened, "Mia");
  await reopened.getByRole("button", { name: "Continue puzzle" }).click();
  await expect(
    reopened.getByRole("button", { name: "Bottom right space" }),
  ).toBeDisabled();
});

test("names are unique and the roster holds eight named players plus Guest", async ({
  page,
  context,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Set up players" }).click();
  await expect(
    picker(page).getByText("Profiles have no lock.", { exact: false }),
  ).toBeVisible();
  await picker(page).getByRole("button", { name: "Add a player" }).click();
  await expect(picker(page).getByRole("radio", { name: "Skip" })).toBeChecked();
  await namePlayer(page, "Mia");

  await newPlayer(page);
  await namePlayer(page, "  mIA ");
  await expect(picker(page).getByRole("status")).toHaveText(
    "That name is already in use.",
  );
  const nameField = picker(page).getByRole("textbox", { name: "Name" });
  await nameField.fill("Guest");
  await nameField.press("Enter");
  await expect(picker(page).getByRole("status")).toHaveText(
    "That name is already in use.",
  );
  await expect(nameField).toBeFocused();
  for (const name of ["Leo", "Sam", "Anna", "Dad", "Rosie", "Alex"]) {
    if (name !== "Leo") await newPlayer(page);
    await namePlayer(page, name);
  }

  const other = await context.newPage();
  await other.goto("/");
  await newPlayer(other);
  await newPlayer(page);
  await namePlayer(page, "Robin");
  await expect(switchButton(page)).toHaveAccessibleName(
    "Switch player, current player Robin",
  );
  await namePlayer(other, "Pat");
  await expect(picker(other).getByRole("status")).toHaveText(
    "All eight player profiles are in use.",
  );

  await switchButton(page).click();
  await expect(
    picker(page).getByRole("button", { name: "Add a player" }),
  ).toBeDisabled();
  await picker(page)
    .getByRole("button", { name: /^Guest\b/ })
    .click();
  await expect(page.getByRole("button", { name: "Just play" })).toBeVisible();
});

test("keeping Guest moves both saves atomically and blocks a stale Guest writer", async ({
  page,
  context,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Just play" }).click();
  await place(page, "Top left", 1);
  await place(page, "Bottom right", 2);
  const stale = await context.newPage();
  await stale.goto("/");
  await stale.getByRole("button", { name: "Continue Guest table" }).click();

  await page.getByRole("button", { name: "Home" }).click();
  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (value, key) {
      if (key === "players") {
        IDBObjectStore.prototype.put = put;
        throw new DOMException(
          "Test storage write failure",
          "QuotaExceededError",
        );
      }
      return put.call(this, value, key);
    };
  });
  await page.getByRole("button", { name: "Keep Guest as a profile" }).click();
  await namePlayer(page, "Rosie", "Keep Guest table");
  await expect(picker(page).getByRole("status")).toHaveText(
    "Pieceglade couldn’t save the player change. Try again.",
  );
  await page.reload();
  await page.getByRole("button", { name: "Continue Guest table" }).click();
  await progress(page, 2);
  await page.getByRole("button", { name: "Home" }).click();
  await page.getByRole("button", { name: "Keep Guest as a profile" }).click();
  await namePlayer(page, "Rosie", "Keep Guest table");

  await place(stale, "Top right", 3);
  await expect(
    stale.getByRole("status", { name: "Guest save status" }),
  ).toContainText("changed in another tab");

  await page.reload();
  await page.getByRole("button", { name: "Continue puzzle" }).click();
  await progress(page, 2);
  await expect(
    page.getByRole("button", { name: "Top left space" }),
  ).toBeDisabled();
  await expect(
    page.getByRole("button", { name: "Bottom right space" }),
  ).toBeDisabled();
  await page.getByRole("button", { name: "Home" }).click();
  await page.getByRole("button", { name: "Use earlier puzzle save" }).click();
  await picker(page).getByRole("button", { name: "Use earlier save" }).click();
  await progress(page, 1);
  await switchTo(page, "Guest");
  await page.getByRole("button", { name: "Just play" }).click();
  await progress(page, 0);
});

test("switching waits for unsaved moves to reach storage", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Set up players" }).waitFor();
  await newPlayer(page);
  await namePlayer(page, "Mia");
  await page.getByRole("button", { name: "Play Dino Valley" }).click();
  await progress(page, 0);
  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (value, key) {
      if (typeof key === "string" && key.startsWith("table:")) {
        throw new DOMException(
          "Test storage write failure",
          "QuotaExceededError",
        );
      }
      return put.call(this, value, key);
    };
    document.addEventListener(
      "restore-table-writes",
      () => {
        IDBObjectStore.prototype.put = put;
      },
      { once: true },
    );
  });

  await place(page, "Top left", 1);
  await switchButton(page).click();
  const guest = picker(page).getByRole("button", { name: /^Guest\b/ });
  await guest.click();
  await expect(picker(page).getByRole("status")).toContainText(
    "only in this tab",
  );
  await page.evaluate(() =>
    document.dispatchEvent(new Event("restore-table-writes")),
  );
  await guest.click();
  await expect(page.getByRole("button", { name: "Just play" })).toBeVisible();
  await switchTo(page, "Mia");
  await page.getByRole("button", { name: "Continue puzzle" }).click();
  await expect(
    page.getByRole("button", { name: "Top left space" }),
  ).toBeDisabled();
});

test("a player can reopen even when their table record cannot be read", async ({
  page,
}) => {
  await page.goto("/");
  await newPlayer(page);
  const name = "W".repeat(40);
  await namePlayer(page, name);
  await page.getByRole("button", { name: "Play Dino Valley" }).click();
  const switcher = switchButton(page);
  await expect(switcher).toHaveAccessibleName(
    `Switch player, current player ${name}`,
  );
  await place(page, "Top left", 1);
  await expect(switcher).toBeVisible();
  // The long display name still fits on one line inside the Playroom target.
  const { height } = (await switcher.boundingBox())!;
  expect(height).toBeGreaterThanOrEqual(72);
  expect(height).toBeLessThan(80);
  await switchTo(page, "Guest");

  await page.evaluate(async () => {
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open("pieceglade");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction("guest", "readwrite");
      const store = transaction.objectStore("guest");
      const roster = store.get("players");
      roster.onsuccess = () => {
        const key = `table:${roster.result.profiles[0].id}`;
        const table = store.get(key);
        table.onsuccess = () =>
          store.put({ ...table.result, revision: null }, key);
      };
      transaction.oncomplete = () => resolve();
      transaction.onabort = () => reject(transaction.error);
    });
    database.close();
  });

  await switchTo(page, name);
  await expect(
    page.getByRole("status", { name: "Puzzle save status" }),
  ).toContainText("could not open the saved puzzle");
  await page.reload();
  await expect(switchButton(page)).toHaveAccessibleName(
    `Switch player, current player ${name}`,
  );
  await expect(
    page.getByRole("status", { name: "Puzzle save status" }),
  ).toContainText("could not open the saved puzzle");

  await page.getByRole("button", { name: "Play Dino Valley" }).click();
  await place(page, "Bottom left", 1);
  await switchButton(page).click();
  const guest = picker(page).getByRole("button", { name: /^Guest\b/ });
  page.once("dialog", (dialog) => dialog.dismiss());
  await guest.click();
  await expect(picker(page).getByRole("status")).toContainText(
    "Player change cancelled",
  );
  await picker(page).getByRole("button", { name: "Close" }).click();
  await progress(page, 1);
  await switchButton(page).click();
  page.once("dialog", (dialog) => dialog.accept());
  await guest.click();
  await expect(switchButton(page)).toHaveAccessibleName(
    "Switch player, current player Guest",
  );
});

test("keeping Guest never creates an empty profile when a retry finds a conflict", async ({
  page,
  context,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Just play" }).click();
  await place(page, "Top left", 1);
  const other = await context.newPage();
  await other.goto("/");
  await other.getByRole("button", { name: "Continue Guest table" }).click();

  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (value, key) {
      if (key === "table") {
        IDBObjectStore.prototype.put = put;
        throw new DOMException("Test write failure", "QuotaExceededError");
      }
      return put.call(this, value, key);
    };
  });
  await place(page, "Top right", 2);
  await place(other, "Bottom left", 2);
  await page.getByRole("button", { name: "Home" }).click();
  await page.getByRole("button", { name: "Keep Guest as a profile" }).click();
  await namePlayer(page, "Mia", "Keep Guest table");
  await expect(picker(page).getByRole("status")).toContainText(
    "changed in another tab",
  );
  await page.reload();
  await switchButton(page).click();
  await expect(
    picker(page).getByRole("button", { name: /^Mia\b/ }),
  ).toHaveCount(0);
  await picker(page).getByRole("button", { name: "Close" }).click();
  await page.getByRole("button", { name: "Continue Guest table" }).click();
  await expect(
    page.getByRole("button", { name: "Bottom left space" }),
  ).toBeDisabled();
});
