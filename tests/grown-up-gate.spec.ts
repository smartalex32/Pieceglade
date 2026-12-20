import { openHomeSettings } from "./home-settings";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { writeFile } from "node:fs/promises";

const gate = (page: Page) => page.locator(".grown-up-dialog");
const picker = (page: Page) => page.locator(".player-dialog");
const hold = (page: Page) =>
  gate(page).getByRole("button", { name: "Hold for two seconds" });
const switcher = (page: Page) =>
  page.getByRole("button", { name: /^(Set up players|Switch player)/ });

async function readCheck(page: Page, wrong = false) {
  const options = { two: "2", four: "4", seven: "7", nine: "9" };
  const word = await gate(page).locator("#gate-question strong").textContent();
  const digits = Object.values(options);
  const right = options[word as keyof typeof options];
  await gate(page)
    .getByRole("button", {
      name: wrong ? digits.find((digit) => digit !== right) : right,
      exact: true,
    })
    .click();
}

async function holdWithKeyboard(page: Page) {
  await expect(hold(page)).toBeFocused();
  // Real held input, with extra margin for browser timer resolution.
  await hold(page).press("Space", { delay: 2100 });
}

async function settings(page: Page) {
  await switcher(page).click();
  await picker(page).getByRole("button", { name: "Grown-ups" }).click();
}

async function enterPin(page: Page, pin: string) {
  await gate(page).getByLabel("Four-digit PIN", { exact: true }).fill(pin);
  await gate(page)
    .getByRole("button", { name: "Continue", exact: true })
    .click();
}

async function savePin(page: Page, pin: string, reset = false) {
  await gate(page).getByLabel("New four-digit PIN").fill(pin);
  await gate(page).getByLabel("Repeat PIN").fill(pin);
  await gate(page)
    .getByRole("button", { name: reset ? "Reset PIN" : "Save PIN" })
    .click();
  await expect(gate(page).getByRole("status")).toHaveText("Parent PIN saved.");
}

async function lock(page: Page) {
  await gate(page).getByRole("button", { name: "Lock and go back" }).click();
  await expect(gate(page)).toHaveCount(0);
}

async function readStorage(page: Page) {
  return page.evaluate(async () => {
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open("pieceglade");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    try {
      return await new Promise<unknown[]>((resolve, reject) => {
        const request = database
          .transaction("guest")
          .objectStore("guest")
          .getAll();
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
    } finally {
      database.close();
    }
  });
}

test("short, repeated and cancelled holds cannot open the reading check", async ({
  page,
}, info) => {
  test.skip(
    info.project.name !== "desktop",
    "Desktop mouse and keyboard path.",
  );
  await page.goto("/");
  await settings(page);
  const before = await readStorage(page);
  await hold(page).click();
  await expect(hold(page)).toBeVisible();
  await hold(page).focus();
  await page.keyboard.down("Space");
  await page.keyboard.down("Space");
  await page.keyboard.press("Tab");
  await page.keyboard.up("Space");
  await expect(hold(page)).toBeVisible();

  const box = (await hold(page).boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x - 4, box.y + box.height / 2);
  await page.clock.install();
  await page.clock.fastForward(2200);
  await page.mouse.up();
  await expect(hold(page)).toBeVisible();

  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.clock.fastForward(2100);
  await page.mouse.up();
  await expect(gate(page)).toHaveAccessibleName("Reading check");
  await readCheck(page, true);
  await expect(gate(page).getByRole("status")).toContainText("Try the hold");
  await hold(page).focus();
  await page.keyboard.down("Enter");
  await page.clock.fastForward(2100);
  await page.keyboard.up("Enter");
  await readCheck(page);
  await expect(gate(page).getByText("Parent PIN is off.")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(
    picker(page).getByRole("button", { name: "Grown-ups" }),
  ).toBeFocused();
  expect(await readStorage(page)).toEqual(before);
});

test("offline household setup, wrong PIN, protected writes, reset and removal stay local", async ({
  page,
  context,
  baseURL,
}, info) => {
  const requests: { url: string; method: string; body: string | null }[] = [];
  context.on("request", (request) =>
    requests.push({
      url: request.url(),
      method: request.method(),
      body: request.postData(),
    }),
  );
  await page.goto("/");
  await openHomeSettings(page);
  await page
    .getByRole("button", { name: "Home Screen & storage help" })
    .click();
  await expect(page.getByText(/ready to play offline/)).toBeVisible();
  await page.getByRole("button", { name: "Done" }).click();
  await context.setOffline(true);
  await page.reload();
  await page.getByRole("button", { name: "Just play" }).click();
  await page.getByRole("button", { name: "Top left piece" }).click();
  await page.getByRole("button", { name: "Top left space" }).click();
  await expect(page.getByText("Guest table saved.")).toBeVisible();
  await page.getByRole("button", { name: "Home" }).click();

  await settings(page);
  await expect(hold(page)).toBeVisible();
  await page.screenshot({ path: info.outputPath("hold.png") });
  await holdWithKeyboard(page);
  await page.screenshot({ path: info.outputPath("reading.png") });
  await readCheck(page);
  await page.screenshot({ path: info.outputPath("privacy.png") });
  await gate(page)
    .getByRole("button", { name: "Set PIN", exact: true })
    .click();
  await savePin(page, "7149");
  await lock(page);
  const saved = await readStorage(page);
  expect(saved).toContainEqual(
    expect.objectContaining({
      version: 1,
      revision: 1,
      hash: {
        salt: expect.stringMatching(/^[0-9a-f]{32}$/),
        digest: expect.stringMatching(/^[0-9a-f]{64}$/),
      },
    }),
  );
  const pinRecord = saved.find(
    (item) => (item as { version?: number }).version === 1,
  )!;
  expect(JSON.stringify(pinRecord)).not.toMatch(/"7149"|"pin":/);

  await page.reload();
  await switcher(page).click();
  await expect(picker(page).getByText(/Profiles have no lock/)).toBeVisible();
  await picker(page).getByRole("button", { name: "Add a player" }).click();
  await expect(gate(page)).toHaveAccessibleName("Parent PIN");
  await page.screenshot({ path: info.outputPath("keypad.png") });
  await enterPin(page, "1111");
  await expect(gate(page).getByRole("status")).toContainText("didn’t match");
  await gate(page).getByRole("button", { name: "Cancel" }).click();
  expect(await readStorage(page)).toEqual(saved);
  await picker(page)
    .getByRole("button", { name: "Close", exact: true })
    .click();

  await openHomeSettings(page);
  await page.getByRole("button", { name: "Keep Guest as a profile" }).click();
  await gate(page).getByRole("button", { name: "Cancel" }).click();
  await expect(picker(page)).toHaveCount(0);
  expect(await readStorage(page)).toEqual(saved);

  await openHomeSettings(page);
  await page.getByRole("button", { name: "Clear Guest table" }).click();
  await enterPin(page, "1111");
  await expect(gate(page).getByRole("status")).toContainText("didn’t match");
  await gate(page).getByRole("button", { name: "Cancel" }).click();
  expect(await readStorage(page)).toEqual(saved);
  await openHomeSettings(page);
  await page.getByRole("button", { name: "Clear Guest table" }).click();
  await enterPin(page, "7149");
  await page.getByRole("button", { name: "Clear table", exact: true }).click();
  await expect(page.getByRole("button", { name: "Just play" })).toBeVisible();
  expect(await readStorage(page)).not.toEqual(saved);

  await switcher(page).click();
  await picker(page).getByRole("button", { name: "Add a player" }).click();
  for (const digit of ["7", "1", "4", "8"]) {
    await gate(page).getByRole("button", { name: digit, exact: true }).click();
  }
  await expect(gate(page).getByRole("status")).toHaveText(
    "4 of 4 digits entered.",
  );
  await gate(page).getByRole("button", { name: "Delete last digit" }).click();
  await expect(gate(page).getByRole("status")).toHaveText(
    "3 of 4 digits entered.",
  );
  await gate(page).getByRole("button", { name: "9", exact: true }).click();
  await gate(page)
    .getByRole("button", { name: "Continue", exact: true })
    .click();
  await picker(page)
    .getByRole("textbox", { name: "Name" })
    .fill("PrivatePlayerExample");
  await picker(page).getByRole("button", { name: "Create player" }).click();
  await expect(switcher(page)).toHaveAccessibleName(/PrivatePlayerExample/);
  await switcher(page).click();
  await picker(page)
    .getByRole("button", { name: /^Guest/ })
    .click();
  await expect(page.getByRole("button", { name: "Just play" })).toBeVisible();
  await switcher(page).click();
  await picker(page)
    .getByRole("button", { name: /^PrivatePlayerExample/ })
    .click();
  await expect(switcher(page)).toHaveAccessibleName(/PrivatePlayerExample/);

  await settings(page);
  await enterPin(page, "2222");
  await expect(gate(page).getByRole("status")).toContainText("didn’t match");
  await gate(page).getByRole("button", { name: "Forgot PIN?" }).click();
  await holdWithKeyboard(page);
  await readCheck(page);
  await savePin(page, "8260", true);
  await lock(page);
  await picker(page).getByRole("button", { name: "Grown-ups" }).click();
  await enterPin(page, "7149");
  await expect(gate(page).getByRole("status")).toContainText("didn’t match");
  await enterPin(page, "8260");
  await gate(page).getByRole("button", { name: "Remove PIN" }).click();
  await gate(page).getByRole("button", { name: "Remove PIN" }).click();
  await expect(gate(page).getByText("Parent PIN is off.")).toBeVisible();
  expect(await readStorage(page)).toContainEqual({
    version: 1,
    revision: 3,
    hash: null,
  });
  await lock(page);
  await picker(page).getByRole("button", { name: "Add a player" }).click();
  await expect(
    picker(page).getByRole("textbox", { name: "Name" }),
  ).toBeVisible();

  await writeFile(
    info.outputPath("gate-requests.json"),
    JSON.stringify(requests, null, 2),
  );
  for (const request of requests) {
    const url = new URL(request.url);
    expect(url.origin).toBe(new URL(baseURL!).origin);
    expect(url.search).toBe("");
    expect(url.pathname).toMatch(
      /^\/(?:$|index\.html$|sw\.js$|manifest\.webmanifest$|icons\/pieceglade-\d+\.png$|assets\/[\w.-]+$|pictures\/[\w-]+-thumb\.webp$)/,
    );
    expect(request.method).toBe("GET");
    expect(request.body).toBeNull();
  }
  expect(JSON.stringify(requests)).not.toMatch(/PrivatePlayerExample/);
});

test("a PIN change invalidates an already open player form and stale settings", async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== "desktop", "Cross-tab IndexedDB path.");
  await page.goto("/");
  const other = await context.newPage();
  await other.goto("/");
  await settings(page);
  await holdWithKeyboard(page);
  await readCheck(page);
  await settings(other);
  await holdWithKeyboard(other);
  await readCheck(other);
  await gate(other)
    .getByRole("button", { name: "Set PIN", exact: true })
    .click();

  const third = await context.newPage();
  await third.goto("/");
  await third.getByRole("button", { name: "Just play" }).click();
  const firstPiece = third.getByRole("button", { name: "Top left piece" });
  await expect(firstPiece).toBeVisible();
  await third.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (value, key) {
      if (key === "table") {
        IDBObjectStore.prototype.put = put;
        throw new DOMException("Test storage failure", "QuotaExceededError");
      }
      return put.call(this, value, key);
    };
  });
  await firstPiece.click();
  await third.getByRole("button", { name: "Top left space" }).click();
  await expect(
    third.getByRole("status", { name: "Guest save status" }),
  ).toContainText("only in this tab");
  await switcher(third).click();
  await picker(third).getByRole("button", { name: "Add a player" }).click();
  await expect(
    picker(third).getByRole("textbox", { name: "Name" }),
  ).toBeVisible();

  await gate(page)
    .getByRole("button", { name: "Set PIN", exact: true })
    .click();
  await savePin(page, "3672");
  const saved = await readStorage(page);
  await gate(other).getByLabel("New four-digit PIN").fill("4777");
  await gate(other).getByLabel("Repeat PIN").fill("4777");
  await gate(other).getByRole("button", { name: "Save PIN" }).click();
  await expect(gate(other).getByRole("status")).toContainText(
    "changed in another tab",
  );

  await picker(third)
    .getByRole("textbox", { name: "Name" })
    .fill("Stale player");
  await picker(third).getByRole("button", { name: "Create player" }).click();
  await expect(picker(third).getByRole("status")).toContainText(
    "changed in another tab",
  );
  expect(await readStorage(third)).toEqual(saved);

  const oldPrompt = await context.newPage();
  await oldPrompt.goto("/");
  await settings(oldPrompt);
  await expect(gate(oldPrompt)).toHaveAccessibleName("Parent PIN");
  await gate(page)
    .getByRole("button", { name: "Change PIN", exact: true })
    .click();
  await savePin(page, "5821");
  const changed = await readStorage(page);
  await enterPin(oldPrompt, "3672");
  await expect(gate(oldPrompt).getByRole("status")).toContainText(
    "changed in another tab",
  );
  await expect(gate(oldPrompt)).toHaveAccessibleName("Parent PIN");
  expect(await readStorage(oldPrompt)).toEqual(changed);
});

test("a cancelled touch hold must start again", async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== "compact-touch", "Chromium touch emulation.");
  await page.goto("/");
  await settings(page);
  const box = (await hold(page).boundingBox())!;
  const touchPoints = [{ x: box.x + box.width / 2, y: box.y + box.height / 2 }];
  const session = await context.newCDPSession(page);
  await page.clock.install();
  await session.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints,
  });
  await expect(hold(page)).toHaveClass(/holding/);
  await session.send("Input.dispatchTouchEvent", {
    type: "touchCancel",
    touchPoints: [],
  });
  await expect(hold(page)).not.toHaveClass(/holding/);
  await page.clock.fastForward(2200);
  await expect(hold(page)).toBeVisible();
  await session.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints,
  });
  await page.clock.fastForward(2100);
  await session.send("Input.dispatchTouchEvent", {
    type: "touchEnd",
    touchPoints: [],
  });
  await expect(gate(page)).toHaveAccessibleName("Reading check");
  await readCheck(page);
  await expect(gate(page).getByText("Parent PIN is off.")).toBeVisible();
  await session.detach();
});

test("click-only activation waits two seconds before the reading check", async ({
  page,
}, info) => {
  test.skip(
    info.project.name !== "desktop",
    "Click-only accessibility activation.",
  );
  await page.goto("/");
  await settings(page);
  await page.clock.install();
  const wait = gate(page).getByRole("button", {
    name: "Start two-second wait",
  });
  await wait.evaluate((button: HTMLButtonElement) => button.click());
  await wait.evaluate((button: HTMLButtonElement) => button.click());
  await expect(gate(page)).toHaveAccessibleName("Grown-ups");
  await page.clock.fastForward(2100);
  await gate(page)
    .getByRole("button", { name: "Continue to reading check" })
    .evaluate((button: HTMLButtonElement) => button.click());
  await expect(gate(page)).toHaveAccessibleName("Reading check");
  await readCheck(page);
  await expect(gate(page).getByText("Parent PIN is off.")).toBeVisible();
});
