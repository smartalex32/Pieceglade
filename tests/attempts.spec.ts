import { openPreferenceSection, openHomeSettings } from "./home-settings";
import { expect, test, type Page } from "./layout-test";
import { startJustPlay, placeSeeded, playSetup } from "./seeded-helpers";

const day = 86_400_000;
const openedAt = Date.parse("2026-12-18T18:00:00Z");
const home = (page: Page) =>
  page.getByRole("button", { name: "Home", exact: true });
const progress = (page: Page) =>
  page.getByRole("status", { name: "Puzzle progress" });
const dialog = (page: Page) => page.getByRole("dialog");
const details = (page: Page) =>
  page.getByRole("button", { name: "Puzzle details" });
const resume = (page: Page, index: number) =>
  dialog(page).getByRole("button", { name: `Resume attempt ${index}` });
const switchPlayer = (page: Page) =>
  page.getByRole("button", { name: /^Switch player/ });

const legacy = {
  id: "release-build-attempt",
  artwork: "dino-valley-1",
  engineVersion: 1,
  grid: "2x2",
  order: [2, 0, 3, 1],
};
const v1Current = { ...legacy, placed: [0], checksum: "c4db1b0a" };
const v1Previous = { ...legacy, placed: [], checksum: "55610586" };

const v2 = {
  ...legacy,
  id: "frozen-v2",
  engineVersion: 2,
  grid: "3x2",
  artworkVersion: legacy.artwork,
  seed: 0xffffffff,
  order: [5, 1, 2, 0, 4, 3],
  placed: [2],
  checksum: "4226f537",
};

async function storage(page: Page, params: { key: string; value?: unknown }) {
  return page.evaluate(async ({ key, value }) => {
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open("pieceglade", 1);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    try {
      return await new Promise<unknown>((resolve, reject) => {
        const tx = database.transaction(
          "guest",
          value === undefined ? "readonly" : "readwrite",
        );
        const store = tx.objectStore("guest");
        const request =
          value === undefined ? store.get(key) : store.put(value, key);
        tx.oncomplete = () => resolve(request.result);
        tx.onabort = () => reject(tx.error);
      });
    } finally {
      database.close();
    }
  }, params);
}

async function select(page: Page, name: string) {
  await switchPlayer(page).click();
  await dialog(page)
    .getByRole("button", { name: new RegExp(`^${name}\\b`) })
    .click();
  await expect(switchPlayer(page)).toHaveAccessibleName(
    `Switch player, current player ${name}`,
  );
}

async function fixture(page: Page, touched?: number) {
  await page.clock.setFixedTime(openedAt);
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Just play" })).toBeVisible();
  await storage(page, {
    key: "table",
    value: {
      schema: 1,
      revision: 10,
      current: v1Current,
      previous: v1Previous,
      touched,
    },
  });
  await page.reload();
}

async function capture(
  page: Page,
  name: string,
  path: (name: string) => string,
) {
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({
    path: path(`${name}.png`),
    fullPage: name !== "history",
    scale: "css",
  });
  await page.evaluate(() => {
    document.documentElement.style.fontSize = "200%";
  });
  const width = await page.evaluate(() => {
    const modal = document.querySelector("dialog[open]");
    return {
      page: document.documentElement.scrollWidth,
      viewport: window.innerWidth,
      modal: modal?.scrollWidth ?? 0,
      dialog: modal?.clientWidth ?? 0,
    };
  });
  expect(width.page).toBeLessThanOrEqual(width.viewport);
  expect(width.modal).toBeLessThanOrEqual(width.dialog);
  await page.screenshot({
    path: path(`${name}-200.png`),
    fullPage: name !== "history",
    scale: "css",
  });
  if (name === "history") {
    for (const action of ["New shuffle", "Change size"]) {
      const button = dialog(page).getByRole("button", { name: action });
      await button.focus();
      await expect(button).toBeFocused();
      await expect(button).toBeInViewport();
    }
    await page.screenshot({
      path: path("history-actions-200.png"),
      scale: "css",
    });
  }
  await page.evaluate(() => {
    document.documentElement.style.fontSize = "";
  });
}

test("main navigation keeps whole labels at 200 percent text", async ({
  page,
}, info) => {
  if (info.project.name === "phone") {
    await page.setViewportSize({ width: 320, height: 568 });
  }
  await fixture(page, openedAt - 90 * day + 1);

  const nav = page.getByRole("navigation", { name: "Main navigation" });
  const buttons = nav.getByRole("button");
  const playful = ["Home", "Pictures", "Make", "Stickers", "Journal"];

  async function checkNav(
    state: string,
    labels: string[],
    current: string,
    scale = 200,
  ) {
    await page.evaluate((scale) => {
      document.documentElement.style.fontSize = `${scale}%`;
    }, scale);
    await page.evaluate(() => document.fonts.ready);
    await expect(buttons).toHaveText(labels);
    await expect(nav.locator('[aria-current="page"]')).toHaveText(current);
    const layout = await buttons.evaluateAll((nodes) =>
      nodes.map((button) => {
        const bounds = button.getBoundingClientRect();
        const range = document.createRange();
        range.selectNodeContents(button.querySelector("span")!);
        const text = range.getBoundingClientRect();
        return {
          top: bounds.top,
          whole: range.getClientRects().length === 1,
          fits:
            text.left >= bounds.left &&
            text.right <= bounds.right &&
            text.top >= bounds.top &&
            text.bottom <= bounds.bottom,
        };
      }),
    );
    for (const [index, label] of labels.entries()) {
      await expect(buttons.nth(index)).toBeVisible();
      expect(layout[index], label).toMatchObject({ whole: true, fits: true });
    }
    if (scale === 100 && page.viewportSize()!.width <= 640) {
      expect(new Set(layout.map(({ top }) => top)).size).toBe(1);
    }
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
    await buttons.first().focus();
    await page.keyboard.press("Tab");
    const focused = buttons.nth(1);
    await expect(focused).toBeFocused();
    await expect(focused).toHaveCSS("outline-width", "3px");
    await expect(focused).toHaveCSS("outline-style", "solid");
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({
      path: info.outputPath(`nav-${state}-${scale}.png`),
      scale: "css",
    });
    await page.evaluate(() =>
      document.documentElement.style.removeProperty("font-size"),
    );
  }

  await checkNav("playful-home", playful, "Home", 100);
  await checkNav("playful-home", playful, "Home");
  await page.clock.setFixedTime(openedAt + 1);
  await page.reload();
  await page.getByRole("button", { name: "Paused (1)" }).click();
  await expect(page.getByRole("heading", { name: "Paused" })).toBeVisible();
  await checkNav("playful-paused", playful, "Home");
  await nav.getByRole("button", { name: "Pictures" }).click();
  await expect(page.getByRole("heading", { name: "Pictures" })).toBeVisible();
  await checkNav("playful-pictures", playful, "Pictures");
  await nav.getByRole("button", { name: "Home" }).click();
  for (const [theme, labels] of [
    ["Adventure", ["Home", "Explore", "Create", "Badges", "Journal"]],
    ["Classic", ["Home", "Library", "Create", "Profile", "Journal"]],
  ] as const) {
    await openHomeSettings(page);
    await page.getByRole("button", { name: "Player preferences" }).click();
    await openPreferenceSection(page, "Look and feel");
    const preferences = page.getByRole("dialog", {
      name: "Player preferences",
    });
    await preferences.getByText(theme, { exact: true }).click();
    await preferences.getByRole("button", { name: "Save preferences" }).click();
    await expect(preferences).toBeHidden();
    await checkNav(`${theme.toLowerCase()}-home`, [...labels], "Home");
  }
});

test("exact 90 days, Home previews, attempt history and resume after reload", async ({
  page,
}, info) => {
  const touched = openedAt - 90 * day + 1;
  await fixture(page, touched);
  await expect(
    page.getByRole("button", { name: "Continue Guest table" }),
  ).toBeVisible();
  const untouched = await storage(page, { key: "table" });
  expect(untouched).toMatchObject({
    revision: 10,
    touched,
    current: v1Current,
    previous: v1Previous,
  });
  expect(await storage(page, { key: "attempts:table" })).toBeUndefined();

  await details(page).click();
  await dialog(page).getByRole("button", { name: "Change size" }).click();
  await dialog(page)
    .getByRole("button", { name: "6 pieces, 3 columns by 2 rows" })
    .click();
  await playSetup(page);
  await expect(progress(page)).toHaveText("0 of 6 pieces placed");
  await placeSeeded(page, 3, 3, 2);
  await expect(progress(page)).toHaveText("1 of 6 pieces placed");
  const cut = await page
    .getByRole("button", { name: "Puzzle board" })
    .getAttribute("data-cut");
  const shelf = await page
    .locator("[data-piece]")
    .evaluateAll((buttons) =>
      buttons.map((button) => button.getAttribute("data-piece")),
    );
  await home(page).click();
  const morePuzzles = page.getByText("More puzzles", { exact: true });
  await morePuzzles.press("Enter");
  await expect(
    page.getByRole("button", { name: /Dino Valley.*Resume/ }),
  ).toBeVisible();
  await morePuzzles.press("Enter");
  await expect(page.locator(".preview canvas")).toHaveClass("painted");
  await capture(page, "home", (name) => info.outputPath(name));

  await page.clock.setFixedTime(openedAt + 1);
  await page.reload();
  await page.getByRole("button", { name: "Paused (1)" }).click();
  await expect(
    page.getByRole("heading", { name: "Paused", exact: true }),
  ).toBeVisible();
  await capture(page, "paused", (name) => info.outputPath(name));
  await page.getByRole("button", { name: /Dino Valley.*Resume/ }).click();
  await expect(
    page.getByRole("button", { name: "Top left space" }),
  ).toBeDisabled();
  const restored = await storage(page, { key: "table" });
  expect(restored).toMatchObject({
    current: v1Current,
    previous: v1Previous,
    touched: openedAt + 1,
  });
  await home(page).click();
  await expect(
    page.getByRole("button", { name: "Paused", exact: true }),
  ).toBeVisible();
  await details(page).click();
  await expect(
    dialog(page).getByText("1 of 6 pieces placed · 3 × 2 · Playroom"),
  ).toBeVisible();
  await capture(page, "history", (name) => info.outputPath(name));
  await page.keyboard.press("Escape");
  await expect(dialog(page)).toHaveCount(0);
  await expect(details(page)).toBeFocused();
  await details(page).click();
  await resume(page, 2).click();
  await expect(
    page.getByRole("button", { name: "Puzzle board" }),
  ).toHaveAttribute("data-cut", cut!);
  expect(
    await page
      .locator("[data-piece]")
      .evaluateAll((buttons) =>
        buttons.map((button) => button.getAttribute("data-piece")),
      ),
  ).toEqual(shelf);
});

test("Keep Guest moves both attempt pairs atomically and profiles retain separate history", async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== "desktop", "Multiple local profiles");
  await fixture(page);
  await details(page).click();
  await dialog(page).getByRole("button", { name: "New shuffle" }).click();
  await expect(progress(page)).toHaveText("0 of 4 pieces placed");
  const shuffled = await storage(page, { key: "table" });
  expect(shuffled).toMatchObject({
    current: { engineVersion: 1, order: [0, 3, 1, 2] },
    previous: null,
  });
  await home(page).click();

  const stale = await context.newPage();
  await stale.goto("/");
  await details(stale).click();
  await openHomeSettings(page);
  await page.getByRole("button", { name: "Keep Guest as a profile" }).click();
  await dialog(page).getByRole("textbox", { name: "Name" }).fill("Mia");
  await dialog(page).getByRole("button", { name: "Keep Guest table" }).click();
  await expect(switchPlayer(page)).toHaveAccessibleName(
    "Switch player, current player Mia",
  );
  await resume(stale, 1).click();
  await expect(
    stale.getByRole("status", { name: "Guest save status" }),
  ).toContainText("changed in another tab");
  expect(await storage(page, { key: "attempts:table" })).toBeUndefined();

  await switchPlayer(page).click();
  await dialog(page).getByRole("button", { name: "Add a player" }).click();
  await dialog(page).getByRole("textbox", { name: "Name" }).fill("Robin");
  await dialog(page).getByRole("button", { name: "Create player" }).click();
  await page.getByRole("button", { name: "Play Dino Valley" }).click();
  await page
    .getByRole("button", { name: "Play 4 pieces", exact: true })
    .click();
  await expect(progress(page)).toHaveText("0 of 4 pieces placed");
  await home(page).click();
  await details(page).click();
  await expect(resume(page, 2)).toHaveCount(0);
  await dialog(page).getByRole("button", { name: "Back", exact: true }).click();
  await select(page, "Mia");
  await details(page).click();
  await resume(page, 1).click();
  await expect(
    page.getByRole("button", { name: "Top left space" }),
  ).toBeDisabled();
  await home(page).click();
  await page.getByRole("button", { name: "Use earlier puzzle save" }).click();
  await dialog(page)
    .getByRole("button", { name: "Use earlier save", exact: true })
    .click();
  await expect(progress(page)).toHaveText("0 of 4 pieces placed");
});

test("stale swaps fail and unknown or damaged archives leave active progress writable", async ({
  page,
  context,
}, info) => {
  test.skip(
    info.project.name !== "desktop",
    "IndexedDB fixtures and stale tabs",
  );
  await fixture(page, openedAt + day);
  await expect(
    page.getByRole("button", { name: "Continue Guest table" }),
  ).toBeVisible();
  await details(page).click();
  await dialog(page).getByRole("button", { name: "New shuffle" }).click();
  await expect(progress(page)).toHaveText("0 of 4 pieces placed");
  await home(page).click();

  const stale = await context.newPage();
  await stale.goto("/");
  await details(stale).click();
  await details(page).click();
  await resume(page, 1).click();
  await expect(progress(page)).toHaveText("1 of 4 pieces placed");
  const active = await storage(page, { key: "table" });
  await resume(stale, 1).click();
  await expect(
    stale.getByRole("status", { name: "Guest save status" }),
  ).toContainText("changed in another tab");
  expect(await storage(page, { key: "table" })).toEqual(active);

  for (const archive of [
    { schema: 2, pairs: [] },
    {
      schema: 1,
      pairs: [
        { current: { ...v1Current, checksum: "damaged" }, previous: null },
      ],
    },
  ]) {
    await storage(page, { key: "attempts:table", value: archive });
    await page.reload();
    await expect(
      page.getByText("Saved attempts could not be opened.", { exact: false }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Continue Guest table" }).click();
    await expect(
      page.getByRole("button", { name: "Top left space" }),
    ).toBeDisabled();
    const piece = archive.schema === 2 ? "Top right" : "Bottom left";
    await page.getByRole("button", { name: `${piece} piece` }).click();
    await page.getByRole("button", { name: `${piece} space` }).click();
    await expect(
      page.getByRole("button", { name: `${piece} space` }),
    ).toBeDisabled();
    await home(page).click();
    const saved = await storage(page, { key: "table" });
    await details(page).click();
    await dialog(page).getByRole("button", { name: "New shuffle" }).click();
    await expect(
      page.getByRole("status", { name: "Guest save status" }),
    ).toContainText("The saved attempt archive could not be read.");
    expect(await storage(page, { key: "table" })).toEqual(saved);
    expect(await storage(page, { key: "attempts:table" })).toEqual(archive);
  }
  expect(await storage(page, { key: "table" })).toMatchObject({
    current: { placed: [0, 1, 2] },
  });
  const unreadable = await storage(page, { key: "attempts:table" });
  await openHomeSettings(page);
  await page.getByRole("button", { name: "Clear Guest table" }).click();
  await dialog(page)
    .getByRole("button", { name: "Clear table", exact: true })
    .click();
  await startJustPlay(page);
  await expect(progress(page)).toHaveText("0 of 4 pieces placed");
  expect(await storage(page, { key: "table" })).toMatchObject({
    current: { placed: [] },
  });
  expect(await storage(page, { key: "attempts:table" })).toEqual(unreadable);
});

test("a frozen v2 save can switch with its legacy v1 recovery copy", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "desktop", "Released snapshot fixtures");
  await fixture(page);
  await storage(page, {
    key: "table",
    value: { schema: 1, revision: 11, current: v2, previous: v1Current },
  });
  await page.reload();
  await page.getByRole("button", { name: "Continue Guest table" }).click();
  await expect(progress(page)).toHaveText("1 of 6 pieces placed");
  const cut = await page
    .getByRole("button", { name: "Puzzle board" })
    .getAttribute("data-cut");
  await home(page).click();
  await page.getByRole("button", { name: "Use earlier Guest save" }).click();
  await dialog(page)
    .getByRole("button", { name: "Use earlier save", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Top left space" }),
  ).toBeDisabled();
  await home(page).click();
  await details(page).click();
  await dialog(page)
    .getByRole("listitem")
    .filter({ hasText: "1 of 6 pieces placed" })
    .getByRole("button")
    .click();
  await expect(
    page.getByRole("button", { name: "Puzzle board" }),
  ).toHaveAttribute("data-cut", cut!);
  expect(await storage(page, { key: "table" })).toMatchObject({
    current: v2,
    previous: null,
  });
  expect(await storage(page, { key: "attempts:table" })).toMatchObject({
    pairs: [{ current: v1Current, previous: null }],
  });
});

test("the first placement archives a different-board legacy recovery copy", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "desktop", "Released snapshot fixtures");
  await fixture(page);
  await storage(page, {
    key: "table",
    value: { schema: 1, revision: 11, current: v2, previous: v1Current },
  });
  await page.reload();
  await page.getByRole("button", { name: "Continue Guest table" }).click();
  await placeSeeded(page, 3, 3, 2);
  await expect(progress(page)).toHaveText("2 of 6 pieces placed");
  expect(await storage(page, { key: "table" })).toMatchObject({
    current: { id: v2.id, placed: [2, 3] },
    previous: v2,
  });
  expect(await storage(page, { key: "attempts:table" })).toMatchObject({
    pairs: [{ current: v1Current, previous: null }],
  });
});

test("Home, Paused and attempt history retain their appearance at large text", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "desktop", "Appearance comparison captures");
  await page.setViewportSize({ width: 390, height: 720 });
  for (const appearance of ["Playful", "Adventure", "Classic"]) {
    await fixture(page, openedAt - 90 * day);
    await openHomeSettings(page);
    await page.getByRole("button", { name: "Player preferences" }).click();
    await openPreferenceSection(page, "Look and feel");
    await dialog(page).getByText(appearance, { exact: true }).click();
    await dialog(page)
      .getByRole("button", { name: "Save preferences" })
      .click();
    await expect(page.locator("html")).toHaveAttribute(
      "data-appearance",
      appearance.toLowerCase(),
    );
    const shot = (name: string) =>
      info.outputPath(`${appearance.toLowerCase()}-${name}`);
    await page.getByRole("button", { name: "Paused (1)" }).click();
    await capture(page, "paused", shot);
    await page.getByRole("button", { name: /Dino Valley.*Resume/ }).click();
    await home(page).click();
    await capture(page, "home", shot);
    await details(page).click();
    await capture(page, "history", shot);
    await page.keyboard.press("Escape");
    await expect(details(page)).toBeFocused();
    await storage(page, {
      key: "table",
      value: { schema: 1, revision: 20, current: null, previous: null },
    });
  }
});
