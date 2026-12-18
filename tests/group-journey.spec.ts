import { expect, test, type Page } from "@playwright/test";
import {
  layoutPayload,
  openingRotation,
  type AttemptLayout,
} from "../src/attempt-layout";
import { hashText } from "../src/seeded-cut";

type Snapshot = {
  id: string;
  artwork: string;
  grid: string;
  engineVersion: number;
  placed: number[];
  order: number[];
  artworkVersion: string;
  seed: number;
  layout?: AttemptLayout;
  checksum: string;
};
type Record = {
  schema: number;
  revision: number;
  current: Snapshot;
  previous: Snapshot;
};
const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });
const board = (page: Page) => button(page, "Puzzle board");
const work = (page: Page) => button(page, "Work surface");
const picker = (page: Page) => page.getByLabel("Piece in work area");
const placed = (page: Page) =>
  page.getByRole("status", { name: "Puzzle progress" });

async function storage<T>(
  page: Page,
  key: string,
  value?: unknown,
): Promise<T> {
  return page.evaluate(
    async ({ key, value }) => {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open("pieceglade");
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      try {
        return await new Promise<T>((resolve, reject) => {
          const tx = db.transaction(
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
        db.close();
      }
    },
    { key, value },
  );
}

const current = async (page: Page) =>
  (await storage<Record>(page, "table")).current;

async function setup(page: Page, picture = "Fern Creek") {
  await button(page, "Browse all 12 collections").click();
  await button(page, `Play ${picture}`).click();
}

async function startTurning(page: Page) {
  await page.goto("/");
  await setup(page);
  await button(page, "6 pieces, 3 columns by 2 rows").click();
  await page.getByText("More options", { exact: true }).click();
  await expect(
    page.getByRole("checkbox", { name: /Turn pieces/ }),
  ).not.toBeChecked();
  await page.getByRole("checkbox", { name: /Turn pieces/ }).check();
  await button(page, "Start puzzle · 6 pieces").click();
  await expect(board(page)).toBeEnabled();
}

async function at(target: ReturnType<typeof work>, x: number, y: number) {
  const canvas = target.locator("canvas");
  const box = (await canvas.boundingBox())!;
  const position = { x: (x * box.width) / 1200, y: (y * box.height) / 900 };
  if (await target.evaluate(() => navigator.maxTouchPoints > 0))
    await canvas.tap({ position });
  else await canvas.click({ position });
}

async function selectShelf(page: Page, piece: number) {
  const target = page.locator(`[data-piece="${piece}"]`);
  if ((await target.getAttribute("aria-pressed")) !== "true")
    await target.click();
}

async function turnShelfTo(page: Page, piece: number, rotation: number) {
  await selectShelf(page, piece);
  const target = page.locator(`[data-piece="${piece}"]`);
  const old =
    Number((await target.getAttribute("aria-label"))!.match(/(\d+)°/)![1]) / 90;
  for (let i = 0; i < (rotation - old + 4) % 4; i++) {
    const next = ((old + i + 1) % 4) * 90;
    await button(page, "Turn right").click();
    await expect(target).toHaveAccessibleName(new RegExp(`· ${next}°$`));
  }
}

test("turned neighbours join off-board, survive archive/resume and place intact", async ({
  page,
}) => {
  await startTurning(page);
  const original = await current(page);
  for (const piece of [0, 1, 2]) {
    await expect(page.locator(`[data-piece="${piece}"]`)).toHaveAccessibleName(
      new RegExp(`· ${openingRotation(original.seed, piece) * 90}°$`),
    );
  }
  await page.getByLabel("Snap", { exact: true }).selectOption("Precise");
  await expect
    .poll(async () => (await current(page)).layout?.snap)
    .toBe("Precise");
  await turnShelfTo(page, 0, 0);
  await button(page, "Work area").click();
  await at(work(page), 340, 450);
  await expect(picker(page)).toBeVisible();
  const stationary = (await current(page)).layout!.groups[0].position;
  await turnShelfTo(page, 1, 1);
  await at(work(page), 740, 450);
  await expect(picker(page).locator("option")).toHaveCount(3);
  await expect(page.getByText("0 connected off the board")).toBeVisible();

  await picker(page).selectOption("1");
  await work(page).press("q");
  await expect(picker(page).locator('option[value="1"]')).toHaveText(/· 0°/);
  // 100 logical pixels is outside Precise range for a 400 px cell.
  await at(work(page), 740, 550);
  await expect(picker(page)).toHaveValue("");
  await expect(page.getByText("0 connected off the board")).toBeVisible();
  await picker(page).selectOption("1");
  await work(page).press("Shift+ArrowUp");
  // Smaller arrow steps stay within the exact-coordinate cursor model.
  await work(page).press("ArrowDown");
  await work(page).press("ArrowDown");
  await work(page).press("ArrowDown");
  await work(page).press("ArrowDown");
  await work(page).press("ArrowDown");
  await work(page).press("ArrowDown");
  await work(page).press("Enter");
  await expect(page.getByText("2 connected off the board")).toBeVisible();
  await expect(placed(page)).toHaveText("0 of 6 pieces placed");

  await picker(page).selectOption("1");
  await work(page).press("e");
  await expect(picker(page).locator('option[value="0"]')).toHaveText(
    /90°.*group of 2/,
  );
  const turned = (await current(page)).layout!;
  const connected = turned.groups[0];
  expect(connected.members).toEqual([0, 1]);
  expect(connected.rotation).toBe(1);
  expect(connected.position).toEqual([
    stationary[0] + 400 * 1024,
    stationary[1] - 400 * 1024,
  ]);
  await at(board(page), 600, 225);
  await expect(placed(page)).toHaveText("0 of 6 pieces placed");

  await button(page, "Home").click();
  await setup(page, "Dino Valley");
  await page.locator(".setup-play").click();
  await expect(board(page)).toBeEnabled();
  await page.reload();
  await button(page, "Browse all 12 collections").click();
  await button(page, "Continue Fern Creek").click();
  await page.getByRole("button", { name: /Resume attempt/ }).click();
  await expect(board(page)).toBeEnabled();
  await expect(page.getByLabel("Snap", { exact: true })).toHaveValue("Precise");
  await expect(picker(page).locator('option[value="1"]')).toHaveText(
    /90°.*group of 2/,
  );
  expect((await current(page)).layout).toEqual(turned);

  await picker(page).selectOption("1");
  await work(page).press("q");
  await expect(picker(page).locator('option[value="0"]')).toHaveText(
    /· 0°.*group of 2/,
  );
  const workPosition = page.locator("#work-position");
  await expect(workPosition).toHaveText("");
  await work(page).press("Shift+ArrowDown");
  await expect(workPosition).toHaveText(/Work area position/);
  await work(page).press("Enter");
  await expect(picker(page)).toHaveValue("");
  const moved = (await current(page)).layout!.groups[0];
  expect(moved.members).toEqual([0, 1]);
  expect(moved.position[1]).toBeGreaterThan(connected.position[1]);
  await picker(page).selectOption("1");
  await at(board(page), 200, 225);
  await expect(placed(page)).toHaveText("0 of 6 pieces placed");
  await board(page).press("ArrowRight");
  await board(page).press("Enter");
  await expect(placed(page)).toHaveText("2 of 6 pieces placed");
  await expect(page.getByText("0 connected off the board")).toBeVisible();
  await page.reload();
  await button(page, "Continue Guest table").click();
  await expect(placed(page)).toHaveText("2 of 6 pieces placed");

  const record = await storage<Record>(page, "table");
  const malformed = { ...record.current, placed: [] };
  malformed.checksum = hashText(
    JSON.stringify([
      malformed.id,
      malformed.artwork,
      malformed.grid,
      malformed.engineVersion,
      malformed.placed,
      malformed.order,
      malformed.artworkVersion,
      malformed.seed,
      layoutPayload(malformed.layout!),
    ]),
  ).toString(16);
  await storage(page, "table", { ...record, current: malformed });
  await page.reload();
  await button(page, "Continue Guest table").click();
  await expect(page.getByText("2 connected off the board")).toBeVisible();
  await expect(placed(page)).toHaveText("0 of 6 pieces placed");
});

test("turn buttons commit one quarter or half turn and cancel a moving hold", async ({
  page,
  browserName,
}) => {
  await startTurning(page);
  await turnShelfTo(page, 0, 0);
  const piece = page.locator('[data-piece="0"]');
  const right = button(page, "Turn right");
  if (await page.evaluate(() => navigator.maxTouchPoints > 0))
    await right.tap();
  else await right.click();
  await expect(piece).toHaveAccessibleName(/90°$/);
  if (
    browserName === "chromium" &&
    (await page.evaluate(() => navigator.maxTouchPoints > 0))
  ) {
    await right.scrollIntoViewIfNeeded();
    const rect = (await right.boundingBox())!;
    const session = await page.context().newCDPSession(page);
    const touchPoints = [
      { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 },
    ];
    await session.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints,
    });
    await page.waitForTimeout(560);
    await session.send("Input.dispatchTouchEvent", {
      type: "touchCancel",
      touchPoints: [],
    });
    await expect(piece).toHaveAccessibleName(/90°$/);
    await session.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints,
    });
    await page.waitForTimeout(560);
    await session.send("Input.dispatchTouchEvent", {
      type: "touchEnd",
      touchPoints: [],
    });
    await session.detach();
  } else await right.click({ delay: 560 });
  await expect(piece).toHaveAccessibleName(/270°$/);
  await right.scrollIntoViewIfNeeded();
  const box = (await right.boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 10, y);
  await page.waitForTimeout(520);
  await page.mouse.up();
  await expect(piece).toHaveAccessibleName(/270°$/);
  await right.press("Shift+Enter");
  await expect(piece).toHaveAccessibleName(/90°$/);
});

test("profile setup overrides and live snap changes survive replay; Just play stays fixed", async ({
  page,
}) => {
  await page.goto("/");
  await expect(button(page, "Just play")).toBeVisible();
  const profile = {
    id: "mia",
    name: "Mia",
    avatar: "Rabbit",
    help: { snap: "Precise", ghost: "Faint", turning: true, pieces: 4 },
  };
  const roster = { schema: 1, active: "mia", profiles: [profile] };
  await storage(page, "players", roster);
  await page.reload();
  await setup(page);
  await page.getByText("More options", { exact: true }).click();
  const turning = page.getByRole("checkbox", { name: /Turn pieces/ });
  await expect(turning).toBeChecked();
  await turning.uncheck();
  await button(page, "Start puzzle · 4 pieces").click();
  await expect(board(page)).toBeEnabled();
  await expect(button(page, "Turn right")).toHaveCount(0);
  await expect(page.getByLabel("Snap", { exact: true })).toHaveValue("Precise");

  await page.getByLabel("Snap", { exact: true }).selectOption("Gentle");
  await expect
    .poll(
      async () =>
        (await storage<Record>(page, "table:mia")).current.layout?.snap,
    )
    .toBe("Gentle");
  for (const [piece, x, y] of [
    [0, 300, 225],
    [1, 900, 225],
    [2, 300, 675],
    [3, 900, 675],
  ]) {
    await selectShelf(page, piece);
    await at(board(page), x, y);
    if (piece < 3)
      await expect(placed(page)).toHaveText(`${piece + 1} of 4 pieces placed`);
  }
  await button(page, "Again").click();
  await expect(board(page)).toBeEnabled();
  await expect(button(page, "Turn right")).toHaveCount(0);
  await expect(page.getByLabel("Snap", { exact: true })).toHaveValue("Gentle");

  // A fresh attempt can restore the profile's default-on rule.
  await button(page, "Home").click();
  await setup(page, "Dino Valley");
  await page.getByText("More options", { exact: true }).click();
  await expect(turning).toBeChecked();
  await button(page, "Start puzzle · 4 pieces").click();
  await expect(board(page)).toBeEnabled();
  await page.getByLabel("Snap", { exact: true }).selectOption("Normal");
  const key = "table:mia";
  await expect
    .poll(async () => (await storage<Record>(page, key)).current.layout?.snap)
    .toBe("Normal");
  await storage(page, "players", {
    ...roster,
    profiles: [
      { ...profile, help: { ...profile.help, turning: false, snap: "Gentle" } },
    ],
  });
  await page.reload();
  await button(page, "Continue puzzle").click();
  await expect(board(page)).toBeEnabled();
  await expect(button(page, "Turn right")).toBeVisible();
  await expect(page.getByLabel("Snap", { exact: true })).toHaveValue("Normal");

  // With the profile active but no current attempt, the home starter still uses v1.
  await storage(page, "players", {
    ...roster,
    profiles: [{ ...profile, id: "new" }],
    active: "new",
  });
  await page.reload();
  await button(page, "Play Dino Valley").click();
  await expect(button(page, "Top left space")).toBeVisible();
  expect((await storage<Record>(page, "table:new")).current).toMatchObject({
    engineVersion: 1,
    grid: "2x2",
  });
});

for (const appearance of ["Playful", "Adventure", "Classic"] as const) {
  test(`${appearance} setup, shelf, and work surface reflow from the existing table`, async ({
    page,
  }, info) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/");
    if (appearance !== "Playful") {
      await button(page, "Player preferences").click();
      await page
        .getByRole("dialog")
        .getByText(appearance, { exact: true })
        .click();
      await button(page, "Save preferences").click();
      await expect(page.getByRole("dialog")).toBeHidden();
    }
    await setup(page);
    await button(page, "6 pieces, 3 columns by 2 rows").click();
    await page.getByText("More options", { exact: true }).click();
    await page.getByRole("checkbox", { name: /Turn pieces/ }).check();
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({
      path: info.outputPath("turning-setup.png"),
      scale: "css",
    });
    await page.evaluate(() => {
      document.documentElement.style.fontSize = "200%";
    });
    const dialog = page.getByRole("dialog");
    expect(
      await dialog.evaluate((node) => node.scrollWidth),
    ).toBeLessThanOrEqual(await dialog.evaluate((node) => node.clientWidth));
    await page
      .getByRole("checkbox", { name: /Turn pieces/ })
      .scrollIntoViewIfNeeded();
    await page.screenshot({
      path: info.outputPath("turning-setup-200.png"),
      scale: "css",
    });
    await page.evaluate(() => {
      document.documentElement.style.fontSize = "";
    });
    await button(page, "Start puzzle · 6 pieces").click();
    await expect(board(page)).toBeEnabled();
    await page.screenshot({
      path: info.outputPath("board-and-shelf.png"),
      scale: "css",
    });
    await turnShelfTo(page, 0, 0);
    await button(page, "Work area").click();
    await at(work(page), 340, 450);
    await expect(picker(page)).toBeVisible();
    await turnShelfTo(page, 1, 0);
    await at(work(page), 740, 450);
    await expect(page.getByText("2 connected off the board")).toBeVisible();
    await picker(page).selectOption("1");
    await page.screenshot({
      path: info.outputPath("connected.png"),
      fullPage: true,
      scale: "css",
    });
    await page.evaluate(() => {
      document.documentElement.style.fontSize = "200%";
    });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(await page.evaluate(() => innerWidth));
    await button(page, "Turn right").scrollIntoViewIfNeeded();
    await expect(button(page, "Turn right")).toBeInViewport();
    await button(page, "Turn right").click();
    await expect(picker(page).locator('option[value="1"]')).toHaveText(
      /90°.*group of 2/,
    );
    await page.screenshot({
      path: info.outputPath("connected-200.png"),
      fullPage: true,
      scale: "css",
    });
  });
}

test("Studio and Workshop keep live snap and placed locks on the seeded table", async ({
  page,
}, info) => {
  await page.goto("/");
  for (const [mode, count, cols, rows] of [
    ["Studio", 35, 7, 5],
    ["Workshop", 750, 30, 25],
  ] as const) {
    await setup(page, mode === "Studio" ? "Fern Creek" : "Dino Valley");
    await page.getByText("More options", { exact: true }).click();
    await button(
      page,
      `${count} pieces, ${cols} columns by ${rows} rows`,
    ).click();
    await button(page, `Start puzzle · ${count} pieces`).click();
    await expect(board(page)).toBeEnabled();
    await expect(page.getByLabel("Snap", { exact: true })).toHaveValue(
      "Normal",
    );
    const first = page.locator("[data-piece]").first();
    const piece = Number(await first.getAttribute("data-piece"));
    const x = (((piece % cols) + 0.5) * 1200) / cols;
    const y = ((Math.floor(piece / cols) + 0.5) * 900) / rows;
    await first.click();
    await at(board(page), x, y);
    await expect(placed(page)).toHaveText(`1 of ${count} pieces placed`);
    await button(page, "Lock placed group").click();
    await expect(button(page, "Unlock placed group")).toBeEnabled();
    expect((await current(page)).layout?.groups[0].status).toBe("locked");

    await page.reload();
    await button(page, "Continue Guest table").click();
    await expect(board(page)).toBeEnabled();
    await at(board(page), x, y);
    await expect(button(page, "Unlock placed group")).toBeEnabled();
    await board(page).press("l");
    await expect(button(page, "Lock placed group")).toBeEnabled();
    await page.evaluate(() => {
      document.documentElement.style.fontSize = "200%";
    });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(await page.evaluate(() => innerWidth));
    await page.screenshot({
      path: info.outputPath(`${mode.toLowerCase()}-200.png`),
      fullPage: true,
      scale: "css",
    });
    await page.evaluate(() => {
      document.documentElement.style.fontSize = "";
    });
    await button(page, "Home").click();
  }
});
