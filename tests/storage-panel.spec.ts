import { answerConfirmation, captureConfirmation } from "./confirm-helpers";
import { startJustPlay } from "./seeded-helpers";
import { openHomeSettings } from "./home-settings";
import { readFile } from "node:fs/promises";
import {
  allowCompactLayout,
  expect,
  test,
  type Locator,
  type Page,
} from "./layout-test";
import {
  achievementProgress,
  readAchievementEvidence,
} from "../src/achievements";
import { completionComparison } from "../src/completion-comparisons";
import { layoutPayload, type AttemptLayout } from "../src/attempt-layout";
import type { TableAttempt } from "../src/guest-save";
import { hashText } from "../src/seeded-cut";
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

// Inline in Storage and backup, or a dialog from first launch.
const restoreView = (page: Page) =>
  page.locator(
    '.restore-dialog, section[aria-labelledby="storage-restore-title"]',
  );

const manageGuest = (panel: Locator) =>
  panel.getByRole("button", { name: "Manage Guest’s saved data" }).click();

test("full storage keeps playing and retries two moves with undo after reload", async ({
  page,
}, info) => {
  await page.clock.install();
  await page.goto("/");
  await startJustPlay(page);
  await expect(
    page.getByRole("button", { name: "Top left piece" }),
  ).toBeEnabled();
  await expect
    .poll(() => getRecord(page, "table"))
    .toMatchObject({
      current: { placed: [] },
    });
  await place(page, 0);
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
  await place(page, 1);
  await place(page, 2);
  await expect(
    page.getByRole("status", { name: "Guest save status" }),
  ).toContainText("2 unsaved moves");
  await expect(page.locator("html")).toHaveAttribute("data-test-attempts", "1");
  expect(await getRecord(page, "table")).toMatchObject({
    current: { placed: [0] },
    previous: { placed: [] },
  });
  const warning = page.locator(".table-header .quota-warning");
  await expect(warning).toContainText("2 unsaved moves");
  await expect(warning).toContainText("retries every minute");
  await expect(warning).toBeInViewport({ ratio: 1 });
  await expect(
    page.getByRole("button", { name: "Free up space" }),
  ).toBeInViewport({ ratio: 1 });
  await page
    .getByRole("button", { name: "Free up space" })
    .click({ trial: true });
  await expect(
    page.getByRole("button", { name: "Bottom right space" }),
  ).toBeInViewport();
  const quotaImage = info.outputPath("quota-recovery.png");
  await page.screenshot({ path: quotaImage });
  await info.attach("Quota recovery", {
    path: quotaImage,
    contentType: "image/png",
  });
  const panel = await storagePanel(page, "Free up space");
  await expect(
    panel.getByText("No backup download requested yet."),
  ).toBeVisible();
  await expect(panel.getByRole("button", { name: "Clear board" })).toHaveCount(
    0,
  );
  await panel.getByRole("button", { name: "Lock and go back" }).click();
  await page.getByRole("button", { name: "Home", exact: true }).click();
  await page.getByRole("button", { name: "Use earlier Guest save" }).click();
  const earlier = page.getByRole("dialog", {
    name: "Use the earlier Guest save?",
  });
  await earlier.getByRole("button", { name: "Use earlier save" }).click();
  await expect(earlier.getByRole("status")).toContainText(
    "Save the recent moves",
  );
  await earlier.getByRole("button", { name: "Keep current table" }).click();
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
  await expect(progress(page)).toHaveText("3 of 4 pieces placed");
  for (const count of [2, 1, 0]) {
    await page
      .getByRole("button", { name: "Undo", exact: true })
      .press("Enter");
    await expect(progress(page)).toHaveText(`${count} of 4 pieces placed`);
  }
});

test("clear keeps the finish, deletion keeps the sticker, and undo expires", async ({
  page,
}, info) => {
  await page.clock.install();
  await page.goto("/");
  await startJustPlay(page);
  for (let index = 0; index < 4; index++) await place(page, index);
  await expect(page.locator(".finish")).toBeVisible();
  const finishes = async () =>
    decodeCompletions(await getRecord(page, "completions:table"));
  const nav = page.getByRole("navigation");
  await page
    .locator(".finish")
    .getByRole("button", { name: "Home", exact: true })
    .click();
  const panel = await storagePanel(page, "Storage and backup");
  await manageGuest(panel);
  const inventoryImage = info.outputPath("storage-inventory.png");
  await page.screenshot({ path: inventoryImage });
  await info.attach("Storage inventory", {
    path: inventoryImage,
    contentType: "image/png",
  });
  const clear = panel.getByRole("button", { name: "Clear board" });
  const remove = panel.getByRole("button", { name: "Delete attempt" });
  const undo = panel.getByRole("button", { name: "Undo", exact: true });
  await clear.click();
  await captureConfirmation(page, info, "clear-board");
  await answerConfirmation(page, "Cancel");
  await expect(clear).toBeFocused();
  await clear.click();
  await answerConfirmation(page, "Clear board");
  await expect(clear).toBeHidden();
  expect(completionHistory(await finishes(), [])).toHaveLength(1);
  await undo.click();
  await expect(clear).toBeVisible();
  await clear.click();
  await answerConfirmation(page, "Clear board");
  await expect(clear).toBeHidden();
  await remove.click();
  await captureConfirmation(page, info, "delete-attempt");
  await answerConfirmation(page, "Delete attempt");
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
  await answerConfirmation(page, "Delete attempt");
  await expect(undo).toBeVisible();
  await page.clock.fastForward(10_001);
  await expect(undo).toBeHidden();
  await panel.getByRole("button", { name: "Lock and go back" }).click();
  await page.reload();
  await nav.getByRole("button", { name: "Stickers" }).click();
  await expect(page.locator(".album-count")).toContainText("1 of 60 found");
});

test("a cleared board offers Undo beside the Home action for ten seconds", async ({
  page,
}, info) => {
  await page.clock.install();
  await page.goto("/");
  await startJustPlay(page);
  await place(page, 0);
  await page.getByRole("button", { name: "Home", exact: true }).last().click();
  const play = page.locator(".welcome-play");
  const notice = page.locator(".clear-undo");
  const undo = page.getByRole("button", { name: "Undo board clear" });
  async function clearBoard() {
    await openHomeSettings(page);
    await page.getByRole("button", { name: "Clear Guest table" }).click();
    await page
      .getByRole("button", { name: "Clear table", exact: true })
      .click();
    await expect(notice.getByRole("status")).toHaveText("Board cleared");
  }

  await clearBoard();
  await undo.click();
  await expect(
    page.getByRole("button", { name: "Continue Guest table" }),
  ).toBeVisible();
  await expect(notice).toHaveCount(0);

  await clearBoard();
  // Hold the window open while the layout is measured.
  await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 1000);
  await expect(play).toHaveText("Just play");
  await expect(undo).toHaveText("Undo");
  await expect(undo).toHaveCSS("text-decoration-line", "underline");
  const action = (await play.boundingBox())!;
  const beside = (await notice.boundingBox())!;
  const target = (await undo.boundingBox())!;
  expect(target.height).toBeGreaterThanOrEqual(44);
  expect(target.width).toBeGreaterThanOrEqual(44);
  expect(target.height).toBeLessThanOrEqual(action.height);
  const sameRow = beside.y < action.y + action.height;
  // Narrow screens may wrap the pair below the action.
  if (["desktop", "tablet"].includes(info.project.name))
    expect(sameRow).toBe(true);
  if (sameRow) expect(beside.x).toBeGreaterThanOrEqual(action.x + action.width);
  await page.screenshot({ path: info.outputPath("board-cleared.png") });

  await page.evaluate(() => (document.documentElement.style.fontSize = "150%"));
  await undo.scrollIntoViewIfNeeded();
  await expect(undo).toBeInViewport({ ratio: 1 });
  expect(
    await page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    ),
  ).toBeLessThanOrEqual(0);
  await page.screenshot({ path: info.outputPath("board-cleared-150.png") });

  await page.clock.fastForward(5_000);
  await expect(undo).toBeVisible();
  await page.clock.fastForward(5_000);
  await expect(notice).toHaveCount(0);
  await expect(page.getByText("Board cleared")).toHaveCount(0);
});

test("a stale clear leaves another tab's newer save intact", async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== "desktop", "Cross-tab check in Chromium");
  await page.clock.install();
  await page.goto("/");
  await startJustPlay(page);
  await place(page, 0);
  await page.getByRole("button", { name: "Home", exact: true }).last().click();
  const panel = await storagePanel(page, "Storage and backup");
  await manageGuest(panel);
  const other = await context.newPage();
  await other.goto("/");
  await other.getByRole("button", { name: "Continue Guest table" }).click();
  const second = places[1];
  await other.getByRole("button", { name: `${second} piece` }).press("Enter");
  await other.getByRole("button", { name: `${second} space` }).press("Enter");
  await expect(progress(other)).toHaveText("2 of 4 pieces placed");
  await panel.getByRole("button", { name: "Clear board" }).click();
  await answerConfirmation(page, "Clear board");
  await expect(panel.locator(".storage-status")).toContainText(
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
  await manageGuest(panel);
  const buttons = panel.getByRole("button", { name: "Delete attempt" });
  await expect(buttons).toHaveCount(3);
  await buttons.first().click();
  await answerConfirmation(page, "Delete attempt");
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
    achievementProgress(live, [], earned, []).families.find(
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

for (const source of ["Home", "Storage and backup"]) {
  test(`${source} undo refuses a photo board removed in another tab`, async ({
    page,
    context,
  }, info) => {
    test.skip(
      info.project.name !== "desktop",
      "Cross-tab storage transaction in Chromium",
    );
    await page.clock.install();
    await page.goto("/");
    await expect(page.getByRole("button", { name: "Just play" })).toBeVisible();
    const artwork = "photo-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
    const board = {
      id: "photo-board",
      artwork,
      grid: "2x2",
      engineVersion: 1,
      placed: [0],
      order: [0, 1, 2, 3],
    };
    const checksum = hashText(
      JSON.stringify([
        board.id,
        board.artwork,
        board.grid,
        board.engineVersion,
        board.placed,
        board.order,
      ]),
    ).toString(16);
    await page.evaluate(
      async (current) => {
        const canvas = document.createElement("canvas");
        canvas.width = 48;
        canvas.height = 36;
        const jpeg = await new Promise<Blob>((resolve) =>
          canvas.toBlob((blob) => resolve(blob!), "image/jpeg"),
        );
        const image = { bytes: await jpeg.arrayBuffer(), type: jpeg.type };
        const open = indexedDB.open("pieceglade");
        const db = await new Promise<IDBDatabase>((resolve, reject) => {
          open.onsuccess = () => resolve(open.result);
          open.onerror = () => reject(open.error);
        });
        try {
          const transaction = db.transaction("guest", "readwrite");
          const store = transaction.objectStore("guest");
          store.put(
            { schema: 1, revision: 1, current, previous: null },
            "table",
          );
          store.put(
            [
              {
                id: current.artwork,
                grid: "2x2",
                turns: 0,
                source: { width: 48, height: 36 },
                crop: { x: 0, y: 0, width: 48, height: 36 },
                master: image,
                thumbnails: [image, image],
              },
            ],
            "photo-puzzles:guest",
          );
          await new Promise<void>((resolve, reject) => {
            transaction.oncomplete = () => resolve();
            transaction.onabort = () => reject(transaction.error);
          });
        } finally {
          db.close();
        }
      },
      { ...board, checksum },
    );
    await page.reload();
    const other = await context.newPage();
    await other.goto("/");
    const home = source === "Home";
    const panel = home ? page : await storagePanel(page, source);
    if (home) {
      await openHomeSettings(page);
      await page.getByRole("button", { name: "Clear Guest table" }).click();
      await page
        .getByRole("dialog", { name: "Clear Guest table?" })
        .getByRole("button", { name: "Clear table", exact: true })
        .click();
    } else {
      await manageGuest(panel as Locator);
      await panel.getByRole("button", { name: "Clear board" }).click();
      await answerConfirmation(page, "Clear board");
    }
    const undo = panel.getByRole("button", {
      name: home ? "Undo board clear" : "Undo",
      exact: true,
    });
    await expect(undo).toBeVisible();
    const cleared = await getRecord(page, "table");
    expect(cleared).toMatchObject({ current: null, previous: null });
    // Model a registry deletion landing before the other tab receives a notification.
    await other.evaluate(async () => {
      const open = indexedDB.open("pieceglade");
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        open.onsuccess = () => resolve(open.result);
        open.onerror = () => reject(open.error);
      });
      try {
        const transaction = db.transaction("guest", "readwrite");
        transaction.objectStore("guest").delete("photo-puzzles:guest");
        await new Promise<void>((resolve, reject) => {
          transaction.oncomplete = () => resolve();
          transaction.onabort = () => reject(transaction.error);
        });
      } finally {
        db.close();
      }
    });
    await undo.click();
    await expect(
      panel.getByText(
        home ? /Could not restore this board/ : /This saved item changed/,
      ),
    ).toBeVisible();
    expect(await getRecord(page, "table")).toEqual(cleared);
    expect(await getRecord(page, "photo-puzzles:guest")).toBeUndefined();
  });
}

test("downloads and round-trips scoped backups with only permitted photo data", async ({
  page,
}, info) => {
  test.setTimeout(90_000);
  const now = Date.UTC(2026, 11, 19, 12);
  await page.clock.install({ time: now });
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Just play" })).toBeVisible();
  const [ada, ben, cam] = ["a", "b", "c"].map((letter) => letter.repeat(32));
  const [personal, shared, otherPrivate, blocked] = ["d", "e", "f", "9"].map(
    (letter) => `photo-${letter.repeat(32)}`,
  );
  const activity = {
    sessions: [
      { startedAt: now - 4000, activeMs: 4000, days: { "2026-12-19": 4000 } },
    ],
    fullyTimed: true,
  };
  const board = (id: string, artwork: string, placed: number[]) => {
    const fields = [id, artwork, "2x2", 1, placed, [0, 1, 2, 3]];
    return {
      id,
      artwork,
      grid: "2x2",
      engineVersion: 1,
      placed,
      order: [0, 1, 2, 3],
      activity,
      checksum: hashText(JSON.stringify(fields)).toString(16),
    };
  };
  const started = board("ada-shared", shared, [0]);
  const adaDino = board("ada-dino", "dino-valley-1", [0, 1, 2, 3]);
  await page.evaluate(
    async ({
      ada,
      ben,
      cam,
      personal,
      shared,
      otherPrivate,
      blocked,
      started,
      adaDino,
      stale,
      other,
      banned,
      now,
    }) => {
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 8;
      const blob = await new Promise<Blob>((resolve) =>
        canvas.toBlob((image) => resolve(image!), "image/jpeg"),
      );
      const image = { bytes: await blob.arrayBuffer(), type: blob.type };
      const photo = (id: string, number: number, visibility: string) => ({
        id,
        number,
        visibility,
        grid: "2x2",
        turns: 0,
        source: { width: 8, height: 8 },
        crop: { x: 0, y: 0, width: 8, height: 8 },
        master: image,
        thumbnails: [image, image],
        original: image,
      });
      const open = indexedDB.open("pieceglade");
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        open.onsuccess = () => resolve(open.result);
        open.onerror = () => reject(open.error);
      });
      try {
        const tx = db.transaction("guest", "readwrite");
        const store = tx.objectStore("guest");
        store.put(
          {
            schema: 1,
            active: null,
            guestPlay: { showTimer: false },
            profiles: [
              { id: ada, name: "Ada", avatar: "Rocket", showTimer: true },
              { id: ben, name: "Ben", avatar: "Dinosaur" },
              {
                id: cam,
                name: "Cam",
                avatar: "Rocket",
                permissions: { photoBackups: "never" },
              },
            ],
          },
          "players",
        );
        store.put([photo(personal, 3, "personal")], `photo-puzzles:${ada}`);
        store.put(
          [photo(shared, 1, "family"), photo(otherPrivate, 2, "personal")],
          `photo-puzzles:${ben}`,
        );
        store.put([photo(blocked, 1, "family")], `photo-puzzles:${cam}`);
        store.put(
          [shared, otherPrivate, blocked, "dino-valley-1", "cosmic-cliffs-1"],
          `favourites:player:${ada}`,
        );
        const pair = (current: unknown) => ({
          current,
          previous: null,
          touched: now,
        });
        store.put({ schema: 1, revision: 1, ...pair(started) }, `table:${ada}`);
        store.put(
          { schema: 1, pairs: [pair(adaDino), pair(stale), pair(banned)] },
          `attempts:table:${ada}`,
        );
        store.put({ schema: 1, revision: 1, ...pair(other) }, `table:${ben}`);
        const finish = (
          attemptId: string,
          artwork: string,
          awardOnly = false,
        ) => ({
          attemptId,
          artwork,
          engineVersion: 1,
          grid: "2x2",
          pieces: 4,
          rules: { turning: false },
          finishedAt: now,
          ...(awardOnly && { awardOnly }),
        });
        store.put(
          {
            schema: 1,
            records: {
              "shared-first": finish("shared-first", shared),
              "shared-second": finish("shared-second", shared),
              "personal-first": finish("personal-first", personal),
              "award-only": finish("award-only", "saturn-rings-1", true),
            },
            achievements: {
              awards: [
                [
                  "hours:days:1",
                  { id: "ada-shared", artwork: shared, date: now },
                ],
                [
                  "pieces:total:4",
                  { id: "ada-dino", artwork: "dino-valley-1", date: now },
                ],
              ],
              collections: [],
            },
          },
          `completions:table:${ada}`,
        );
        await new Promise<void>((resolve, reject) => {
          tx.oncomplete = () => resolve();
          tx.onabort = () => reject(tx.error);
        });
      } finally {
        db.close();
      }
    },
    {
      ada,
      ben,
      cam,
      personal,
      shared,
      otherPrivate,
      blocked,
      started,
      adaDino,
      stale: board("ada-stale", otherPrivate, [0]),
      other: board("ben-shared", shared, [1]),
      banned: board("ada-banned", blocked, [0]),
      now,
    },
  );

  const panel = await storagePanel(page, "Storage and backup");
  await expect(
    panel.getByText("No backup download requested yet."),
  ).toBeVisible();
  const outbound: string[] = [];
  const origin = new URL(page.url()).origin;
  page.context().on("request", (request) => {
    const url = new URL(request.url());
    if (
      (url.protocol === "http:" || url.protocol === "https:") &&
      (url.origin !== origin ||
        request.method() !== "GET" ||
        request.postData() ||
        [ada, ben, cam, personal, shared, otherPrivate, blocked].some((id) =>
          url.href.includes(id),
        ))
    )
      outbound.push(request.url());
  });
  const dialog = page.getByRole("dialog", {
    name: "What should the backup include?",
  });
  async function open() {
    await panel.getByRole("button", { name: "Make a backup file" }).click();
    await expect(
      dialog.getByText(/Anyone with this unencrypted file can read/),
    ).toBeVisible();
  }
  async function download(screenshotName?: string) {
    const event = page.waitForEvent("download");
    await dialog.getByRole("button", { name: "Save backup file" }).click();
    const file = await event;
    expect(file.suggestedFilename()).toMatch(
      /^pieceglade-.*-2026-12-19\.pgbackup$/,
    );
    const value = JSON.parse(await readFile((await file.path())!, "utf8"));
    const { format, version, createdAt, scope, entries, checksum } = value;
    expect({ format, version }).toEqual({
      format: "pieceglade-backup",
      version: 1,
    });
    const digest = (item: unknown) =>
      hashText(JSON.stringify(item)).toString(16).padStart(8, "0");
    for (const entry of entries)
      expect(entry.checksum).toBe(
        digest([entry.kind, entry.owner, entry.id, entry.data]),
      );
    expect(checksum).toBe(
      digest([
        { format, version, createdAt, scope },
        entries.map((entry: { checksum: string }) => entry.checksum),
      ]),
    );
    await expect(
      dialog.getByText(/Keep a copy on another device/),
    ).toBeVisible();
    if (screenshotName) {
      const path = info.outputPath(screenshotName);
      await page.screenshot({ path, animations: "disabled" });
      await info.attach("Backup download", { path, contentType: "image/png" });
    }
    await dialog.getByRole("button", { name: "Done" }).click();
    return value;
  }
  function ids(
    backup: { entries: { kind: string; id: string }[] },
    kind: string,
  ) {
    return backup.entries
      .filter((entry) => entry.kind === kind)
      .map(({ id }) => id);
  }

  await open();
  await expect(
    dialog.getByText(/Estimated size .*No photos included/),
  ).toBeVisible();
  const without = await download();
  expect(ids(without, "photo")).toEqual([]);
  expect(ids(without, "attempt")).toEqual(["ada-dino"]);
  expect(JSON.stringify(without)).not.toContain(shared);
  expect(JSON.stringify(without)).not.toContain(personal);
  const omitted = (id: string) =>
    without.entries.find(
      (entry: { kind: string; id: string }) =>
        entry.kind === "completion" && entry.id === id,
    ).data.artwork;
  expect(omitted("shared-first")).toMatch(/^omitted-photo:[a-f0-9]{32}$/);
  expect(omitted("shared-first")).toBe(omitted("shared-second"));
  expect(omitted("shared-first")).not.toBe(omitted("personal-first"));

  await open();
  await dialog
    .getByRole("checkbox", { name: /Include permitted photos/ })
    .check();
  await expect(
    dialog.getByRole("list", { name: "Included photos" }).locator("li"),
  ).toHaveCount(3);
  const all = await download();
  expect(all.scope).toEqual({ kind: "everything" });
  expect(ids(all, "photo").sort()).toEqual(
    [personal, shared, otherPrivate].sort(),
  );
  expect(ids(all, "attempt").sort()).toEqual([
    "ada-dino",
    "ada-shared",
    "ben-shared",
  ]);
  expect(JSON.stringify(all)).not.toContain(blocked);

  await open();
  await dialog.getByLabel("Backup scope").selectOption("player");
  await dialog
    .getByRole("combobox", { name: "Player", exact: true })
    .selectOption({ label: "Ada" });
  await dialog
    .getByRole("checkbox", { name: /Include permitted photos/ })
    .check();
  await expect(
    dialog.getByText("Photo puzzle · Ben · Puzzle crop"),
  ).toBeVisible();
  const player = await download();
  expect(player.scope).toEqual({ kind: "player", player: ada });
  expect(ids(player, "photo").sort()).toEqual([personal, shared].sort());
  expect(ids(player, "attempt").sort()).toEqual(["ada-dino", "ada-shared"]);
  expect(JSON.stringify(player)).not.toContain(otherPrivate);
  expect(JSON.stringify(player)).not.toContain("ben-shared");
  expect(
    player.entries.find((entry: { id: string }) => entry.id === shared),
  ).toMatchObject({
    owner: ben,
    data: { master: expect.stringMatching(/^data:image\/jpeg;base64,/) },
  });
  expect(
    player.entries.find((entry: { id: string }) => entry.id === shared).data
      .original,
  ).toBeUndefined();
  expect(
    player.entries.find((entry: { kind: string }) => entry.kind === "player")
      .data.profile.showTimer,
  ).toBe(true);
  expect(
    player.entries.find(
      (entry: { kind: string; id: string }) =>
        entry.kind === "completion" && entry.id === "ada-dino",
    ),
  ).toMatchObject({
    id: "ada-dino",
    data: { activity },
  });

  await open();
  await dialog.getByLabel("Backup scope").selectOption("puzzle");
  await dialog
    .getByRole("combobox", { name: "Puzzle", exact: true })
    .selectOption({ label: "Ada · Photo puzzle from Ben" });
  await dialog
    .getByRole("checkbox", { name: /Include permitted photos/ })
    .check();
  await expect(
    dialog.getByText("Photo puzzle · Ben · Puzzle crop"),
  ).toBeVisible();
  const puzzleSelect = dialog.getByRole("combobox", {
    name: "Puzzle",
    exact: true,
  });
  await expect(
    puzzleSelect.locator("option").filter({ hasText: "Ada · Cosmic Cliffs" }),
  ).toHaveCount(1);
  await expect(
    puzzleSelect.locator("option").filter({ hasText: "Ada · Saturn’s Rings" }),
  ).toHaveCount(1);
  await expect(
    puzzleSelect
      .locator("option")
      .filter({ hasText: "Ada · Photo puzzle 2 from Ben" }),
  ).toHaveCount(0);
  const screenshot = info.outputPath("backup-preview.png");
  await page.screenshot({ path: screenshot, animations: "disabled" });
  await info.attach("Backup preview", {
    path: screenshot,
    contentType: "image/png",
  });
  const puzzle = await download("backup-download.png");
  expect(puzzle.scope).toEqual({
    kind: "puzzle",
    player: ada,
    artwork: shared,
  });
  expect(ids(puzzle, "attempt")).toEqual(["ada-shared"]);
  expect(ids(puzzle, "photo")).toEqual([shared]);
  expect(ids(puzzle, "completion")).toEqual(["shared-first", "shared-second"]);
  expect(
    puzzle.entries.find((entry: { kind: string }) => entry.kind === "attempt")
      .data.current.activity,
  ).toEqual(activity);
  expect(
    puzzle.entries.find(
      (entry: { kind: string }) => entry.kind === "achievements",
    ).data.awards,
  ).toEqual([
    ["hours:days:1", { id: "ada-shared", artwork: shared, date: now }],
  ]);
  await expect(
    panel.getByText(/Last backup download requested .*One puzzle.*No changes/),
  ).toBeVisible();

  await open();
  await dialog.getByLabel("Backup scope").selectOption("puzzle");
  await puzzleSelect.selectOption({ label: "Ben · Photo puzzle 2" });
  await dialog
    .getByRole("checkbox", { name: /Include permitted photos/ })
    .check();
  const photoOnly = await download();
  expect(photoOnly.scope).toEqual({
    kind: "puzzle",
    player: ben,
    artwork: otherPrivate,
  });
  expect(ids(photoOnly, "photo")).toEqual([otherPrivate]);
  expect(ids(photoOnly, "attempt")).toEqual([]);
  expect(ids(photoOnly, "completion")).toEqual([]);

  await open();
  await dialog.getByLabel("Backup scope").selectOption("puzzle");
  await dialog
    .getByRole("combobox", { name: "Puzzle", exact: true })
    .selectOption({ label: "Ada · Photo puzzle from Ben" });
  await dialog
    .getByRole("checkbox", { name: /Include permitted photos/ })
    .check();
  await expect(
    dialog.getByText("Photo puzzle · Ben · Puzzle crop"),
  ).toBeVisible();
  let unexpectedDownloads = 0;
  page.on("download", () => ++unexpectedDownloads);
  const peer = await page.context().newPage();
  await peer.goto("/");
  await page.evaluate(() => {
    const original = FileReader.prototype.readAsDataURL;
    FileReader.prototype.readAsDataURL = function (blob) {
      FileReader.prototype.readAsDataURL = original;
      document.documentElement.dataset.encodingPaused = "true";
      document.addEventListener(
        "release-backup-encoding",
        () => original.call(this, blob),
        { once: true },
      );
    };
  });
  await dialog.getByRole("button", { name: "Save backup file" }).click();
  await expect(page.locator("html")).toHaveAttribute(
    "data-encoding-paused",
    "true",
  );
  await peer.evaluate(async (ben) => {
    const open = indexedDB.open("pieceglade");
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
    });
    try {
      const tx = db.transaction("guest", "readwrite");
      const store = tx.objectStore("guest");
      const roster = store.get("players");
      roster.onsuccess = () => {
        roster.result.profiles.find(
          ({ id }: { id: string }) => id === ben,
        ).permissions = { photoBackups: "never" };
        store.put(roster.result, "players");
      };
      await new Promise<void>((resolve, reject) => {
        tx.oncomplete = () => resolve();
        tx.onabort = () => reject(tx.error);
      });
    } finally {
      db.close();
    }
  }, ben);
  await peer.close();
  await page.evaluate(() =>
    document.dispatchEvent(new Event("release-backup-encoding")),
  );
  await expect(
    dialog.getByText(/Saved data or permissions changed/),
  ).toBeVisible();
  await expect(
    dialog.getByRole("checkbox", { name: /Include permitted photos/ }),
  ).not.toBeChecked();
  expect(unexpectedDownloads).toBe(0);
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await panel.getByRole("button", { name: "Lock and go back" }).click();
  await storagePanel(page, "Storage and backup");
  await expect(
    panel.getByText("Data in that backup scope has changed.", { exact: false }),
  ).toBeVisible();
  for (const [label, file] of [
    ["everything", all],
    ["player", player],
    ["puzzle", puzzle],
    ["omitted", without],
    ["photo only", photoOnly],
  ] as const) {
    const { viewport, isMobile, hasTouch, deviceScaleFactor } =
      info.project.use;
    const clean = await page.context().browser()!.newContext({
      viewport,
      isMobile,
      hasTouch,
      deviceScaleFactor,
    });
    try {
      await allowCompactLayout(clean);
      const restorePage = await clean.newPage();
      await restorePage.clock.install({ time: now });
      await restorePage.goto(page.url());
      const restore = restoreView(restorePage);
      const openRestore = () => storagePanel(restorePage, "Storage and backup");
      await openHomeSettings(restorePage);
      await restorePage
        .getByRole("button", { name: "Restore from a backup" })
        .click();
      await provideBackup(restorePage, file);
      const merge = restore.getByRole("button", { name: "Merge backup" });
      await expect(merge).toBeEnabled();
      expect(await getRecord(restorePage, "players")).toBeUndefined();
      if (label === "puzzle") {
        const path = info.outputPath("restore-merge-preview.png");
        await restorePage.screenshot({ path, animations: "disabled" });
        await info.attach("Restore merge preview", {
          path,
          contentType: "image/png",
        });
      }
      await merge.click();
      await expect(restore.getByText(/Backup merged/)).toBeVisible();
      await restore.getByRole("button", { name: "Done", exact: true }).click();
      await expect(restore).toHaveCount(0);
      await restorePage.reload();
      await openHomeSettings(restorePage);
      await expect(
        restorePage.getByRole("button", { name: "Storage and backup" }),
      ).toBeVisible();
      const read = (key: string) => getRecord(restorePage, key);
      const historyKey = `completions:table:${ada}`;
      const tableKey = `table:${ada}`;
      const archiveKey = `attempts:table:${ada}`;
      const history = await read(historyKey);
      const table = await read(tableKey);
      const archive = await read(archiveKey);
      type Pair = { current: TableAttempt };
      const boards = [
        ...((archive as { pairs: Pair[] } | undefined)?.pairs ?? []),
      ];
      if (table) boards.push(table as Pair);
      const totals = completionTotals(
        [...decodeCompletions(history).values()].filter(
          (row) => !row.awardOnly,
        ),
        boards.map(({ current }) => current),
      );
      expect(totals).toEqual(
        label === "photo only"
          ? { finishes: 0, piecesPlaced: 0, uniquePictures: 0 }
          : label === "puzzle"
            ? { finishes: 2, piecesPlaced: 9, uniquePictures: 1 }
            : {
                finishes: 4,
                piecesPlaced: label === "omitted" ? 16 : 17,
                uniquePictures: 3,
              },
      );
      if (label === "player" || label === "puzzle") {
        expect(await read("players")).toMatchObject({
          profiles: [{ id: ada, name: "Ada" }],
          backupPhotoOwners: [ben],
        });
        const sharedPhotos = (await read(`photo-puzzles:${ben}`)) as {
          id: string;
          original?: unknown;
        }[];
        expect(sharedPhotos.map(({ id }) => id)).toEqual([shared]);
        expect(sharedPhotos[0].original).toBeUndefined();
      }
      if (label === "photo only") {
        expect(await read(`photo-puzzles:${ben}`)).toMatchObject([
          { id: otherPrivate, original: { type: "image/jpeg" } },
        ]);
      }
      if (label === "omitted")
        expect(await read(`photo-puzzles:${ben}`)).toBeUndefined();
      if (label === "puzzle")
        expect(table).toMatchObject({
          current: { id: "ada-shared", activity },
        });
      await openRestore();
      await provideBackup(restorePage, file);
      await expect(restore.getByText("No changes to merge.")).toBeVisible();
      await expect(merge).toBeDisabled();
      expect(await read(historyKey)).toEqual(history);
      expect(await read(tableKey)).toEqual(table);
      expect(await read(archiveKey)).toEqual(archive);
      if (label === "photo only") {
        expect(await read(`photo-puzzles:${ben}`)).toMatchObject([
          { id: otherPrivate },
        ]);
      }

      if (label === "omitted") {
        await provideBackup(restorePage, all);
        await expect(merge).toBeEnabled();
        await merge.click();
        await expect(restore.getByText(/Backup merged/)).toBeVisible();
        const restored = decodeCompletions(await read(historyKey));
        expect(restored.get("shared-first")?.artwork).toBe(shared);
        expect(restored.get("shared-second")?.artwork).toBe(shared);
        expect(restored.size).toBe(5);
        await restore.getByRole("button", { name: "Undo restore" }).click();
        await expect(restore.getByText("Backup merge undone.")).toBeVisible();
        expect(await read(historyKey)).toEqual(history);
      }
    } finally {
      await clean.close();
    }
  }
  expect(outbound).toEqual([]);
});

async function provideBackup(page: Page, file: unknown) {
  await page.getByLabel("Open a Pieceglade backup file").setInputFiles({
    name: "synthetic.pgbackup",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(file)),
  });
}

test("checks older backups and salvages only selected intact records", async ({
  page,
}, info) => {
  await page.clock.install();
  await page.goto("/");
  const open = async () => {
    await openHomeSettings(page);
    await page.getByRole("button", { name: "Restore from a backup" }).click();
  };
  await open();
  const restore = restoreView(page);
  const digest = (data: unknown) =>
    hashText(JSON.stringify(data)).toString(16).padStart(8, "0");
  const manifest = {
    format: "pieceglade-backup",
    version: 1,
    createdAt: "2026-12-19T12:00:00.000Z",
    scope: { kind: "player", player: null },
  };
  function entry(kind: string, id: string | null, data: unknown) {
    return {
      kind,
      owner: null,
      id,
      data,
      checksum: digest([kind, null, id, data]),
    };
  }
  function file(entries: ReturnType<typeof entry>[]) {
    return {
      ...manifest,
      entries,
      checksum: digest([manifest, entries.map(({ checksum }) => checksum)]),
    };
  }
  const player = entry("player", null, { favourites: ["dino-valley-1"] });
  const id = "salvaged-attempt";
  const current = {
    id,
    artwork: "dino-valley-1",
    engineVersion: 1,
    grid: "2x2",
    order: [0, 1, 2, 3],
    placed: [0],
    checksum: hashText(
      JSON.stringify([id, "dino-valley-1", "2x2", 1, [0], [0, 1, 2, 3]]),
    ).toString(16),
  };
  const attempt = (board: typeof current, touched: number) =>
    entry("attempt", id, {
      current: board,
      previous: null,
      onTable: true,
      touched,
    });
  const awards = (date: number) =>
    entry("achievements", null, {
      awards: [["pieces:total:4", { id, artwork: "dino-valley-1", date }]],
      collections: [],
    });
  const layout: AttemptLayout = {
    version: 1,
    turning: false,
    snap: "Normal",
    shelfTurns: [],
    groups: [
      { members: [1], position: [20, 20], rotation: 0, status: "unplaced" },
    ],
    areas: [
      {
        name: "Corners",
        band: "Blue",
        bounds: { x: 0, y: 0, width: 20, height: 20 },
        collapsed: false,
        anchors: [1],
      },
    ],
  };
  const workspace = {
    id: "workshop-archive",
    artwork: "dino-valley-1",
    grid: "30x25",
    engineVersion: 2,
    seed: 42,
    artworkVersion: "dino-valley-1",
    placed: [],
    order: Array.from({ length: 750 }, (_, index) => index),
    layout,
    studio: { boardZoom: 125, x: 0.25, y: 0.1 },
  };
  const archived = entry("attempt", workspace.id, {
    current: {
      ...workspace,
      checksum: hashText(
        JSON.stringify([
          workspace.id,
          workspace.artwork,
          workspace.grid,
          workspace.engineVersion,
          workspace.placed,
          workspace.order,
          workspace.artworkVersion,
          workspace.seed,
          layoutPayload(layout),
        ]),
      ).toString(16),
    },
    previous: null,
    onTable: false,
  });
  const valid = file([player, attempt(current, 15), awards(20), archived]);
  await provideBackup(page, { ...valid, version: 0 });
  await expect(
    restore.getByText("This backup version is unsupported."),
  ).toBeVisible();
  expect(await getRecord(page, "table")).toBeUndefined();
  await provideBackup(page, valid);
  await expect(
    restore.getByRole("button", { name: "Merge backup" }),
  ).toBeEnabled();
  await restore.getByRole("button", { name: "Cancel" }).click();
  expect(await getRecord(page, "table")).toBeUndefined();
  await open();
  const invalid = file([
    player,
    attempt(current, 15),
    awards(20),
    entry("attempt", "bad-save", {
      current: { ...current, id: "bad-save" },
      previous: null,
      onTable: false,
    }),
  ]);
  invalid.checksum = "00000000";
  await provideBackup(page, invalid);
  await expect(restore.getByText(/No saved data has changed/)).toBeVisible();
  const selected = restore.getByRole("button", {
    name: "Merge selected intact items",
  });
  await expect(selected).toBeHidden();
  const path = info.outputPath("restore-salvage.png");
  await page.screenshot({ path, animations: "disabled" });
  await info.attach("Restore salvage", { path, contentType: "image/png" });
  await restore.getByRole("checkbox", { name: /Saved board/ }).check();
  await expect(selected).toBeHidden();
  await expect(
    restore.getByText(/Select intact items and their player/),
  ).toBeVisible();
  await restore
    .getByRole("checkbox", { name: /Player and favourites/ })
    .check();
  await restore.getByRole("checkbox", { name: /Achievements/ }).check();
  await selected.click();
  await expect(restore.getByText(/Backup merged/)).toBeVisible();
  expect(await getRecord(page, "table")).toMatchObject({
    current,
    touched: 15,
  });
  await restore.getByRole("button", { name: "Done", exact: true }).click();
  await storagePanel(page, "Storage and backup");
  const next = {
    ...current,
    placed: [0, 1],
    checksum: hashText(
      JSON.stringify([id, "dino-valley-1", "2x2", 1, [0, 1], [0, 1, 2, 3]]),
    ).toString(16),
  };
  const newer = file([player, attempt(next, 30), awards(10), archived]);
  await provideBackup(page, newer);
  await expect(
    restore.getByRole("button", { name: "Merge backup" }),
  ).toBeEnabled();
  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (value, key) {
      if (key === "completions:table") {
        IDBObjectStore.prototype.put = put;
        throw new DOMException("Synthetic quota limit", "QuotaExceededError");
      }
      return put.call(this, value, key);
    };
  });
  await restore.getByRole("button", { name: "Merge backup" }).click();
  await expect(
    restore.getByText(/not enough space to merge with an undo copy/),
  ).toBeVisible();
  expect(await getRecord(page, "table")).toMatchObject({
    current,
    touched: 15,
  });
  expect(await getRecord(page, "attempts:table")).toBeUndefined();
  expect(
    readAchievementEvidence(await getRecord(page, "completions:table"))
      ?.awards[0][1].date,
  ).toBe(20);
  await restore
    .getByRole("button", { name: "Merge without an undo copy" })
    .click();
  await expect(restore.getByText(/Backup merged/)).toBeVisible();
  expect(await getRecord(page, "table")).toMatchObject({
    current: next,
    touched: 30,
  });
  expect(await getRecord(page, "attempts:table")).toMatchObject({
    pairs: [{ current: workspace, previous: null }],
  });
  expect(
    readAchievementEvidence(await getRecord(page, "completions:table"))
      ?.awards[0][1].date,
  ).toBe(10);
  await restore.getByRole("button", { name: "Done", exact: true }).click();
  await storagePanel(page, "Storage and backup");
  await provideBackup(page, valid);
  await expect(restore.getByText("No changes to merge.")).toBeVisible();
  expect(await getRecord(page, "table")).toMatchObject({
    current: next,
    touched: 30,
  });
  expect(await getRecord(page, "attempts:table")).toMatchObject({
    pairs: [{ current: workspace, previous: null }],
  });
});

async function putReplacementRecords(
  page: Page,
  values: Record<string, unknown>,
) {
  await page.evaluate(async (values) => {
    const open = indexedDB.open("pieceglade");
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
    });
    try {
      const transaction = db.transaction("guest", "readwrite");
      for (const [key, value] of Object.entries(values))
        transaction.objectStore("guest").put(value, key);
      await new Promise<void>((resolve, reject) => {
        transaction.oncomplete = () => resolve();
        transaction.onabort = () => reject(transaction.error);
      });
    } finally {
      db.close();
    }
  }, values);
}

function replacementFixture(
  scope:
    | { kind: "everything" }
    | { kind: "player"; player: string | null }
    | { kind: "puzzle"; player: null; artwork: string },
  favourites: string[],
  profile?: { id: string; name: string; avatar: string },
  extras: { kind: string; owner: string; id: string; data: unknown }[] = [],
) {
  const digest = (value: unknown) =>
    hashText(JSON.stringify(value)).toString(16).padStart(8, "0");
  const manifest = {
    format: "pieceglade-backup",
    version: 1,
    createdAt: "2026-12-19T12:00:00.000Z",
    scope,
  };
  const entries = [
    {
      kind: "player",
      owner: scope.kind === "everything" ? null : scope.player,
      id: null,
      data: { favourites, ...(profile && { profile }) },
    },
    ...(scope.kind === "everything"
      ? [
          {
            kind: "device",
            owner: null,
            id: null,
            data: { active: null },
          },
        ]
      : []),
    ...extras,
  ].map((entry) => ({
    ...entry,
    checksum: digest([entry.kind, entry.owner, entry.id, entry.data]),
  }));
  return {
    ...manifest,
    entries,
    checksum: digest([manifest, entries.map(({ checksum }) => checksum)]),
  };
}

function replacementBoard(id: string, artwork: string) {
  const current = {
    id,
    artwork,
    grid: "2x2",
    engineVersion: 1,
    placed: [0],
    order: [0, 1, 2, 3],
    checksum: hashText(
      JSON.stringify([id, artwork, "2x2", 1, [0], [0, 1, 2, 3]]),
    ).toString(16),
  };
  return { schema: 1, revision: 1, current, previous: null };
}

async function seedReplacement(page: Page) {
  await page.clock.install({ time: new Date("2026-12-19T12:00:00Z") });
  await page.goto("/");
  const board = replacementBoard("replacement-board", "dino-valley-1");
  await page.evaluate(async (board) => {
    const open = indexedDB.open("pieceglade");
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
    });
    try {
      const transaction = db.transaction("guest", "readwrite");
      const store = transaction.objectStore("guest");
      store.put(
        {
          schema: 1,
          active: null,
          profiles: [
            {
              id: "another-player",
              name: "Another Player",
              avatar: "Dinosaur",
            },
          ],
        },
        "players",
      );
      store.put(board, "table");
      store.put(["dino-valley-1", "fern-creek-1"], "favourites:guest");
      store.put(["dino-valley-1"], "favourites:player:another-player");
      await new Promise<void>((resolve, reject) => {
        transaction.oncomplete = () => resolve();
        transaction.onabort = () => reject(transaction.error);
      });
    } finally {
      db.close();
    }
  }, board);
  await page.reload();
}

async function previewReplacement(page: Page, file: unknown) {
  await storagePanel(page, "Storage and backup");
  const restore = restoreView(page);
  await provideBackup(page, file);
  await restore.getByRole("button", { name: "Replace…" }).click();
  await expect(
    restore.getByRole("heading", { name: "Replace saved data?" }),
  ).toBeVisible();
  return restore;
}

test("scoped replacement cancels safely and can be undone after Done and reopen", async ({
  page,
}, info) => {
  await seedReplacement(page);
  const file = replacementFixture(
    { kind: "puzzle", player: null, artwork: "dino-valley-1" },
    [],
  );
  const restore = await previewReplacement(page, file);
  await expect(
    restore.getByText(/Estimated space needed.*available/i),
  ).toBeVisible();
  await expect(restore.getByText(/1 saved board.*1 favourite/)).toBeVisible();
  await expect(
    restore.getByRole("button", { name: "Confirm replacement" }),
  ).toBeInViewport();
  const confirmation = info.outputPath("replacement-confirmation.png");
  await page.screenshot({ path: confirmation, animations: "disabled" });
  await info.attach("replacement-confirmation", {
    path: confirmation,
    contentType: "image/png",
  });
  await restore.getByRole("button", { name: "Cancel", exact: true }).click();
  expect(await getRecord(page, "favourites:guest")).toEqual([
    "dino-valley-1",
    "fern-creek-1",
  ]);
  expect(await getRecord(page, "backup-merge-safety")).toBeUndefined();
  await page.getByRole("button", { name: "Lock and go back" }).click();

  await previewReplacement(page, file);
  await restore.getByRole("button", { name: "Confirm replacement" }).click();
  await expect(restore.getByText(/Backup replaced saved data/)).toBeVisible();
  const outcome = info.outputPath("replacement-outcome.png");
  await page.screenshot({ path: outcome, animations: "disabled" });
  await info.attach("replacement-outcome", {
    path: outcome,
    contentType: "image/png",
  });
  expect(await getRecord(page, "favourites:guest")).toEqual(["fern-creek-1"]);
  expect(await getRecord(page, "table")).toMatchObject({
    current: null,
    revision: 2,
  });
  expect(await getRecord(page, "favourites:player:another-player")).toEqual([
    "dino-valley-1",
  ]);
  await restore.getByRole("button", { name: "Done", exact: true }).click();
  await page.reload();

  await putReplacementRecords(page, {
    "favourites:player:another-player": ["moonlit-nest-1"],
    "favourites:guest": ["fern-creek-1", "cliff-flight-1"],
    players: {
      schema: 1,
      active: null,
      profiles: [
        { id: "another-player", name: "Renamed Player", avatar: "Dinosaur" },
      ],
    },
  });
  const storage = await storagePanel(page, "Storage and backup");
  await storage
    .getByRole("button", { name: "Undo last backup restore" })
    .click();
  await captureConfirmation(page, test.info(), "undo-restore");
  await answerConfirmation(page, "Undo restore");
  await expect(storage).toHaveCount(0);
  expect(await getRecord(page, "table")).toMatchObject({
    current: { id: "replacement-board", placed: [0] },
    revision: 3,
  });
  expect(await getRecord(page, "favourites:guest")).toEqual([
    "fern-creek-1",
    "cliff-flight-1",
    "dino-valley-1",
  ]);
  expect(await getRecord(page, "favourites:player:another-player")).toEqual([
    "moonlit-nest-1",
  ]);
  expect(await getRecord(page, "players")).toMatchObject({
    profiles: [{ name: "Renamed Player" }],
  });
  expect(await getRecord(page, "backup-merge-safety")).toBeUndefined();
});

test("replacement is atomic on quota failure and verifies a reopened export before retry", async ({
  page,
}, info) => {
  await seedReplacement(page);
  const restore = await previewReplacement(
    page,
    replacementFixture({ kind: "player", player: null }, []),
  );
  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (value, key) {
      if (key === "backup-merge-safety") {
        const queued = this.get("table");
        queued.onsuccess = () => {
          if (queued.result?.current !== null)
            throw new Error(
              "Expected the destructive table write before the injected quota failure",
            );
          document.body.dataset.replacementWriteQueued = "true";
          this.transaction.abort();
        };
        const transaction = this.transaction;
        Object.defineProperty(transaction, "error", {
          value: new DOMException(
            "Synthetic quota limit",
            "QuotaExceededError",
          ),
        });
        return queued;
      }
      return put.call(this, value, key);
    };
  });
  const confirm = restore.getByRole("button", { name: "Confirm replacement" });
  await confirm.click();
  await expect(
    restore.getByText(/There was not enough space. No saved data changed/),
  ).toBeVisible();
  await expect(confirm).toBeDisabled();
  await expect(page.locator("body")).toHaveAttribute(
    "data-replacement-write-queued",
    "true",
  );
  expect(await getRecord(page, "table")).toMatchObject({
    current: { id: "replacement-board" },
    revision: 1,
  });
  expect(await getRecord(page, "favourites:guest")).toEqual([
    "dino-valley-1",
    "fern-creek-1",
  ]);
  const download = page.waitForEvent("download");
  await restore.getByRole("button", { name: "Export recovery backup" }).click();
  await expect(restore.getByText(/Download requested/)).toBeVisible();
  const path = info.outputPath("synthetic-recovery.pgbackup");
  await (await download).saveAs(path);
  await expect(confirm).toBeDisabled();
  const proof = restore.getByLabel("Reopen the saved recovery file");
  await proof.setInputFiles({
    name: "wrong.pgbackup",
    mimeType: "application/json",
    buffer: Buffer.from("{}"),
  });
  await expect(
    restore.getByText(/Choose the recovery file just exported/),
  ).toBeVisible();
  await expect(confirm).toBeDisabled();
  await proof.setInputFiles(path);
  await expect(confirm).toBeEnabled();
  await confirm.click();
  await expect(
    restore.getByText(/On-device undo is unavailable/),
  ).toBeVisible();
  await expect(
    restore.getByRole("button", { name: "Undo restore" }),
  ).toBeHidden();
  expect(await getRecord(page, "favourites:guest")).toEqual([]);
  expect(await getRecord(page, "backup-merge-safety")).toBeUndefined();
});

test("expired replacement copies are removed when Storage reopens", async ({
  page,
}) => {
  await seedReplacement(page);
  const restore = await previewReplacement(
    page,
    replacementFixture({ kind: "player", player: null }, []),
  );
  await restore.getByRole("button", { name: "Confirm replacement" }).click();
  await expect(restore.getByText(/Backup replaced saved data/)).toBeVisible();
  await restore.getByRole("button", { name: "Done", exact: true }).click();
  await page.clock.fastForward(7 * 24 * 60 * 60 * 1000 + 1000);
  await page.reload();
  const storage = await storagePanel(page, "Storage and backup");
  await expect(
    storage.getByRole("button", { name: "Undo last backup restore" }),
  ).toBeHidden();
  await expect
    .poll(() => getRecord(page, "backup-merge-safety"))
    .toBeUndefined();
  expect(await getRecord(page, "favourites:guest")).toEqual([]);
});

test("device replacement rejects confirmation after another tab changes the previewed data", async ({
  page,
  context,
}) => {
  await seedReplacement(page);
  const file = replacementFixture({ kind: "everything" }, []);
  const restore = await previewReplacement(page, file);
  await expect(restore.getByText(/1 player profile/)).toBeVisible();

  const other = await context.newPage();
  await other.goto(page.url());
  await other.evaluate(async () => {
    const open = indexedDB.open("pieceglade");
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
    });
    try {
      const transaction = db.transaction("guest", "readwrite");
      transaction
        .objectStore("guest")
        .put(["moonlit-nest-1"], "favourites:guest");
      await new Promise<void>((resolve, reject) => {
        transaction.oncomplete = () => resolve();
        transaction.onabort = () => reject(transaction.error);
      });
    } finally {
      db.close();
    }
  });
  await other.close();

  await restore.getByRole("button", { name: "Confirm replacement" }).click();
  await expect(
    restore.getByText("Saved data changed. Review the file again."),
  ).toBeVisible();
  expect(await getRecord(page, "favourites:guest")).toEqual(["moonlit-nest-1"]);
  expect(await getRecord(page, "backup-merge-safety")).toBeUndefined();
  await restore.getByRole("button", { name: "Cancel", exact: true }).click();
  await page.getByRole("button", { name: "Lock and go back" }).click();
  await previewReplacement(page, file);
  await restore.getByRole("button", { name: "Confirm replacement" }).click();
  await expect(restore.getByText(/Backup replaced saved data/)).toBeVisible();
  expect(await getRecord(page, "players")).toMatchObject({ profiles: [] });
  await restore.getByRole("button", { name: "Undo restore" }).click();
  await expect(restore.getByText("Backup replacement undone.")).toBeVisible();
  expect(await getRecord(page, "players")).toMatchObject({
    profiles: [{ id: "another-player" }],
  });
});

test("Storage Undo stays bound to the restore displayed in that tab", async ({
  page,
  context,
}) => {
  await seedReplacement(page);
  const first = await previewReplacement(
    page,
    replacementFixture(
      { kind: "puzzle", player: null, artwork: "dino-valley-1" },
      [],
    ),
  );
  await first.getByRole("button", { name: "Confirm replacement" }).click();
  await first.getByRole("button", { name: "Done", exact: true }).click();
  const oldStorage = await storagePanel(page, "Storage and backup");
  const oldUndo = oldStorage.getByRole("button", {
    name: "Undo last backup restore",
  });
  await expect(oldUndo).toBeVisible();

  const other = await context.newPage();
  await other.clock.install({ time: new Date("2026-12-19T12:00:00Z") });
  await other.goto(page.url());
  const second = await previewReplacement(
    other,
    replacementFixture({ kind: "player", player: null }, ["cliff-flight-1"]),
  );
  await second.getByRole("button", { name: "Confirm replacement" }).click();
  await expect(second.getByText(/Backup replaced saved data/)).toBeVisible();
  const latest = await getRecord(page, "backup-merge-safety");
  await oldUndo.click();
  await answerConfirmation(page, "Undo restore");
  await expect(
    oldStorage.getByText(/undo copy expired or saved data changed/),
  ).toBeVisible();
  expect(await getRecord(page, "backup-merge-safety")).toEqual(latest);
  expect(await getRecord(page, "favourites:guest")).toEqual(["cliff-flight-1"]);
  await second.getByRole("button", { name: "Undo restore" }).click();
  await expect(second.getByText("Backup replacement undone.")).toBeVisible();
  await other.close();
});

test("scoped undo refuses a newer edit to the replaced puzzle", async ({
  page,
}) => {
  await seedReplacement(page);
  const restore = await previewReplacement(
    page,
    replacementFixture(
      { kind: "puzzle", player: null, artwork: "dino-valley-1" },
      [],
    ),
  );
  await restore.getByRole("button", { name: "Confirm replacement" }).click();
  await expect(restore.getByText(/Backup replaced saved data/)).toBeVisible();
  await putReplacementRecords(page, {
    table: { schema: 1, revision: 3, current: null, previous: null },
  });
  await restore.getByRole("button", { name: "Undo restore" }).click();
  await expect(
    restore.getByText(/undo copy expired or saved data changed/),
  ).toBeVisible();
  expect(await getRecord(page, "table")).toMatchObject({
    revision: 3,
    current: null,
  });
});

test("export-only recovery restores a permitted original to an existing shared crop", async ({
  page,
}, info) => {
  await seedReplacement(page);
  const ada = "a".repeat(32);
  const ben = "b".repeat(32);
  const shared = `photo-${"e".repeat(32)}`;
  const profiles = [
    { id: ada, name: "Ada", avatar: "Rocket" },
    { id: ben, name: "Ben", avatar: "Dinosaur" },
  ];
  const image = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 8;
    return canvas.toDataURL("image/jpeg");
  });
  const photo = {
    number: 1,
    visibility: "family",
    grid: "2x2",
    turns: 0,
    source: { width: 8, height: 8 },
    crop: { x: 0, y: 0, width: 8, height: 8 },
  };
  await putReplacementRecords(page, {
    players: { schema: 1, active: null, profiles },
    [`favourites:player:${ada}`]: [shared],
  });
  await page.evaluate(
    async ({ ben, shared, image, photo }) => {
      const payload = atob(image.split(",")[1]);
      const encoded = {
        bytes: Uint8Array.from(payload, (byte) => byte.charCodeAt(0)).buffer,
        type: "image/jpeg",
      };
      const open = indexedDB.open("pieceglade");
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        open.onsuccess = () => resolve(open.result);
        open.onerror = () => reject(open.error);
      });
      try {
        const transaction = db.transaction("guest", "readwrite");
        transaction.objectStore("guest").put(
          [
            {
              ...photo,
              id: shared,
              owner: ben,
              master: encoded,
              original: encoded,
              thumbnails: [encoded, encoded],
            },
          ],
          `photo-puzzles:${ben}`,
        );
        await new Promise<void>((resolve, reject) => {
          transaction.oncomplete = () => resolve();
          transaction.onabort = () => reject(transaction.error);
        });
      } finally {
        db.close();
      }
    },
    { ben, shared, image, photo },
  );
  const before = await getRecord(page, `photo-puzzles:${ben}`);
  await page.reload();
  const manifest = {
    format: "pieceglade-backup",
    version: 1,
    createdAt: "2026-12-19T12:00:00.000Z",
    scope: { kind: "everything" },
  };
  const digest = (value: unknown) =>
    hashText(JSON.stringify(value)).toString(16).padStart(8, "0");
  const entries = [
    { kind: "player", owner: null, id: null, data: { favourites: [] } },
    {
      kind: "player",
      owner: ada,
      id: null,
      data: { profile: profiles[0], favourites: [shared] },
    },
    { kind: "device", owner: null, id: null, data: { active: null } },
    {
      kind: "photo",
      owner: ben,
      id: shared,
      data: { ...photo, master: image, thumbnails: [image, image] },
    },
  ].map(({ kind, owner, id, data }) => ({
    kind,
    owner,
    id,
    data,
    checksum: digest([kind, owner, id, data]),
  }));
  await page.evaluate(() => {
    Object.defineProperty(
      Object.getPrototypeOf(navigator.storage),
      "estimate",
      {
        configurable: true,
        value: async () => ({ quota: 100, usage: 100 }),
      },
    );
  });
  const restore = await previewReplacement(page, {
    ...manifest,
    entries,
    checksum: digest([manifest, entries.map(({ checksum }) => checksum)]),
  });
  await expect(
    restore.getByText(/Ben · Photo puzzle 1 uncropped original/),
  ).toBeVisible();
  await expect(restore.getByText(/0 KB available/)).toBeVisible();
  await expect(
    restore.getByRole("button", { name: "Export recovery backup" }),
  ).toBeVisible();
  const download = page.waitForEvent("download");
  await restore.getByRole("button", { name: "Export recovery backup" }).click();
  await expect(restore.getByText(/Download requested/)).toBeVisible();
  const path = info.outputPath("synthetic-photo-recovery.pgbackup");
  await (await download).saveAs(path);
  await restore
    .getByLabel("Reopen the saved recovery file")
    .setInputFiles(path);
  await restore.getByRole("button", { name: "Confirm replacement" }).click();
  await expect(
    restore.getByText(/On-device undo is unavailable/),
  ).toBeVisible();
  const [retained] = (await getRecord(page, `photo-puzzles:${ben}`)) as {
    original?: unknown;
  }[];
  expect(retained.original).toBeUndefined();
  await restore.getByRole("button", { name: "Done", exact: true }).click();
  await page.reload();

  await previewReplacement(page, JSON.parse(await readFile(path, "utf-8")));
  await restore.getByRole("button", { name: "Confirm replacement" }).click();
  await expect(restore.getByText(/Backup replaced saved data/)).toBeVisible();
  expect(await getRecord(page, `photo-puzzles:${ben}`)).toEqual(before);
  expect(await getRecord(page, "players")).toMatchObject({ profiles });
});

test("named-player undo reverses that player's settings and preserves another profile edit", async ({
  page,
}) => {
  await seedReplacement(page);
  const profiles = [
    { id: "another-player", name: "Another Player", avatar: "Dinosaur" },
    { id: "unrelated-player", name: "Unrelated Player", avatar: "Rocket" },
  ];
  await putReplacementRecords(page, {
    players: { schema: 1, active: null, profiles },
  });
  const updated = { ...profiles[0], name: "Restored Player", avatar: "Turtle" };
  const restore = await previewReplacement(
    page,
    replacementFixture(
      {
        kind: "player",
        player: updated.id,
      },
      [],
      updated,
    ),
  );
  await expect(
    restore.getByText(/Replacing Another Player.*player preferences/),
  ).toBeVisible();
  await restore.getByRole("button", { name: "Confirm replacement" }).click();
  await expect(restore.getByText(/Backup replaced saved data/)).toBeVisible();
  const unrelated = { ...profiles[1], name: "Updated Separately" };
  await putReplacementRecords(page, {
    players: {
      schema: 1,
      active: unrelated.id,
      profiles: [unrelated, updated],
    },
  });
  await restore.getByRole("button", { name: "Undo restore" }).click();
  await expect(restore.getByText("Backup replacement undone.")).toBeVisible();
  expect(await getRecord(page, "players")).toMatchObject({
    active: unrelated.id,
    profiles: [unrelated, profiles[0]],
  });
});

test("undo keeps an imported settings-only player who has since saved a board", async ({
  page,
}) => {
  await seedReplacement(page);
  const profile = {
    id: "restored-player",
    name: "Restored Player",
    avatar: "Fox",
  };
  const restore = await previewReplacement(
    page,
    replacementFixture(
      {
        kind: "player",
        player: profile.id,
      },
      [],
      profile,
    ),
  );
  await restore.getByRole("button", { name: "Confirm replacement" }).click();
  await expect(restore.getByText(/Backup replaced saved data/)).toBeVisible();

  const key = `table:${profile.id}`;
  await expect.poll(() => getRecord(page, key)).toBeUndefined();
  const board = replacementBoard("new-player-board", "fern-creek-1");
  await putReplacementRecords(page, { [key]: board });

  await restore.getByRole("button", { name: "Undo restore" }).click();
  await expect(
    restore.getByText(/undo copy expired or saved data changed/),
  ).toBeVisible();
  expect(await getRecord(page, "players")).toMatchObject({
    profiles: expect.arrayContaining([profile]),
  });
  expect(await getRecord(page, key)).toEqual(board);
});

test("undo keeps an imported Family photo after another player saves a board using it", async ({
  page,
}) => {
  await seedReplacement(page);
  const owner = { id: "photo-owner", name: "Photo Owner", avatar: "Rocket" };
  const viewer = {
    id: "another-player",
    name: "Another Player",
    avatar: "Dinosaur",
  };
  const id = `photo-${"f".repeat(32)}`;
  const image = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 8;
    return canvas.toDataURL("image/jpeg");
  });
  const file = replacementFixture(
    { kind: "player", player: owner.id },
    [],
    owner,
    [
      {
        kind: "photo",
        owner: owner.id,
        id,
        data: {
          number: 1,
          visibility: "family",
          grid: "2x2",
          turns: 0,
          source: { width: 8, height: 8 },
          crop: { x: 0, y: 0, width: 8, height: 8 },
          master: image,
          thumbnails: [image, image],
        },
      },
    ],
  );
  await putReplacementRecords(page, {
    players: { schema: 1, active: null, profiles: [owner, viewer] },
  });
  const restore = await previewReplacement(page, file);
  const confirm = restore.getByRole("button", { name: "Confirm replacement" });
  await confirm.click();
  await expect(restore.getByText(/Backup replaced saved data/)).toBeVisible();
  const undo = restore.getByRole("button", { name: "Undo restore" });
  const photoKey = `photo-puzzles:${owner.id}`;
  await putReplacementRecords(page, {
    [`favourites:player:${viewer.id}`]: ["moonlit-nest-1"],
  });
  await undo.click();
  await expect(restore.getByText("Backup replacement undone.")).toBeVisible();
  expect(await getRecord(page, photoKey)).toBeUndefined();
  expect(await getRecord(page, `favourites:player:${viewer.id}`)).toEqual([
    "moonlit-nest-1",
  ]);

  await restore.getByRole("button", { name: "Done", exact: true }).click();
  await previewReplacement(page, file);
  await confirm.click();
  await expect(restore.getByText(/Backup replaced saved data/)).toBeVisible();
  const photo = await getRecord(page, photoKey);
  const boardKey = `table:${viewer.id}`;
  const board = replacementBoard("family-photo-board", id);
  await putReplacementRecords(page, { [boardKey]: board });
  await undo.click();
  await expect(
    restore.getByText(/undo copy expired or saved data changed/),
  ).toBeVisible();

  expect(photo).toMatchObject([{ id }]);
  expect(await getRecord(page, photoKey)).toEqual(photo);
  expect(await getRecord(page, boardKey)).toEqual(board);
});

for (const scope of ["timing", "journal"] as const) {
  test(`${scope} erasure preserves boards, photos, preferences and another player`, async ({
    page,
  }, info) => {
    await page.clock.install();
    await page.goto("/");
    await expect(page.getByRole("button", { name: "Just play" })).toBeVisible();

    const ada = "a".repeat(32);
    const ben = "b".repeat(32);
    const tableKey = `table:${ada}`;
    const archiveKey = `attempts:${tableKey}`;
    const finishKey = `completions:${tableKey}`;
    const photoId = `photo-${"e".repeat(32)}`;
    const photoKey = `photo-puzzles:${ada}`;
    const checkpointKey = "pieceglade:update-journal";
    const artwork = "dino-valley-1";
    const order = [0, 1, 2, 3];
    const activity: NonNullable<TableAttempt["activity"]> = {
      fullyTimed: true,
      highestHelp: "Unassisted",
      sessions: [
        { startedAt: 2, activeMs: 20_000, days: { "2026-01-01": 20_000 } },
      ],
    };
    const played = replacementBoard("unfinished", artwork);
    const table = {
      ...played,
      current: { ...played.current, activity },
      previous: { ...played.current, activity },
    };
    const completed = {
      ...replacementBoard("finished", artwork).current,
      placed: order,
      checksum: hashText(
        JSON.stringify(["finished", artwork, "2x2", 1, order, order]),
      ).toString(16),
      activity,
    };
    const archive = {
      schema: 1,
      pairs: [{ current: completed, previous: null }],
    };
    const finish = {
      attemptId: completed.id,
      engineVersion: 1,
      artwork,
      grid: "2x2",
      pieces: 4,
      rules: { turning: false },
      finishedAt: 5,
      activity,
    };
    const history = { schema: 1, records: { finished: finish } };
    const players = {
      schema: 1,
      active: ada,
      profiles: [
        { id: ada, name: "Ada", avatar: "Rocket", trackTime: true },
        {
          id: ben,
          name: "Ben",
          avatar: "Dinosaur",
          performanceAnalytics: false,
        },
      ],
    };
    const storedPhoto = await page.evaluate(
      async ({ ada, photoId, photoKey }) => {
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = 8;
        const jpeg = canvas.toDataURL("image/jpeg");
        const bytes = Uint8Array.from(atob(jpeg.split(",")[1]), (byte) =>
          byte.charCodeAt(0),
        ).buffer;
        const image = { bytes, type: "image/jpeg" };
        const photo = {
          id: photoId,
          owner: ada,
          grid: "2x2",
          turns: 0,
          source: { width: 8, height: 8 },
          crop: { x: 0, y: 0, width: 8, height: 8 },
          master: image,
          thumbnails: [image, image],
          original: image,
        };
        const open = indexedDB.open("pieceglade");
        const db = await new Promise<IDBDatabase>((resolve, reject) => {
          open.onsuccess = () => resolve(open.result);
          open.onerror = () => reject(open.error);
        });
        try {
          const transaction = db.transaction("guest", "readwrite");
          transaction.objectStore("guest").put([photo], photoKey);
          await new Promise<void>((resolve, reject) => {
            transaction.oncomplete = () => resolve();
            transaction.onabort = () => reject(transaction.error);
          });
        } finally {
          db.close();
        }
        return jpeg;
      },
      { ada, photoId, photoKey },
    );
    const seeds = {
      [tableKey]: table,
      [archiveKey]: archive,
      [finishKey]: history,
      [`table:${ben}`]: replacementBoard("ben-board", artwork),
      [`completions:table:${ben}`]: history,
      players,
    };
    await putReplacementRecords(page, {
      ...seeds,
      [checkpointKey]: {
        migration: 1,
        snapshot: Object.entries(seeds),
      },
      "backup-merge-safety": {
        id: "old-undo",
        keys: [finishKey, `completions:table:${ben}`],
        before: [
          [
            scope === "journal" ? finishKey : `completions:table:${ben}`,
            undefined,
          ],
        ],
        after: JSON.stringify([history, history]),
        expires: Number.MAX_SAFE_INTEGER,
      },
    });
    await page.reload();
    const panel = await storagePanel(page, "Storage and backup");
    const forAda = panel.locator(".storage-items li");
    const timing = forAda.getByRole("button", {
      name: "Delete time and activity",
    });
    const backupUndo = panel.getByRole("button", {
      name: "Undo last backup restore",
    });
    await expect(backupUndo).toBeVisible();
    await panel
      .getByRole("button", { name: "Manage Ada’s saved data" })
      .click();
    await expect(timing).toBeVisible();
    await expect(forAda.getByText("Finishes and awards")).toBeVisible();

    if (scope === "timing") {
      await timing.scrollIntoViewIfNeeded();
      const image = info.outputPath("journal-storage.png");
      await page.screenshot({ path: image });
      await info.attach("Storage by data type", {
        path: image,
        contentType: "image/png",
      });
      await timing.click();
      await answerConfirmation(page, "Delete time and activity");
    } else {
      await forAda.getByRole("button", { name: "Delete Journal" }).click();
      const confirm = page.getByRole("dialog", {
        name: "Delete the Journal for Ada?",
      });
      const erase = confirm.getByRole("button", { name: "Delete Journal" });
      const name = confirm.getByRole("textbox");
      await name.fill("Ben");
      await expect(erase).toBeDisabled();
      const image = info.outputPath("journal-erasure.png");
      await page.screenshot({ path: image });
      await info.attach("Journal erasure confirmation", {
        path: image,
        contentType: "image/png",
      });
      await confirm
        .getByRole("button", { name: "Back up this player first" })
        .click();
      const backup = page.getByRole("dialog", {
        name: "What should the backup include?",
      });
      await expect(backup.getByText("Backup for Ada")).toBeVisible();
      const downloadReady = page.waitForEvent("download");
      await backup.getByRole("button", { name: "Save backup file" }).click();
      const download = await downloadReady;
      const path = (await download.path())!;
      const file = JSON.parse(await readFile(path, "utf8"));
      expect(file.scope).toEqual({ kind: "player", player: ada });
      expect(
        file.entries.every(({ owner }: { owner: string }) => owner === ada),
      ).toBe(true);
      expect(file.entries).toContainEqual(
        expect.objectContaining({
          kind: "completion",
          id: "finished",
        }),
      );
      await backup.getByRole("button", { name: "Done", exact: true }).click();
      await name.fill("Ada");
      await expect(erase).toBeEnabled();
      await erase.click();
    }

    await expect(panel.locator(".storage-status")).toContainText(
      "deleted for Ada",
    );
    await panel.getByRole("button", { name: "Back", exact: true }).click();
    const undoRecord = await getRecord(page, "backup-merge-safety");
    if (scope === "journal") {
      await expect(backupUndo).toBeHidden();
      expect(undoRecord).toBeUndefined();
    } else {
      await expect(backupUndo).toBeVisible();
      expect(undoRecord).toMatchObject({
        keys: [`completions:table:${ben}`],
        after: JSON.stringify([history]),
      });
    }
    await panel.getByRole("button", { name: "Lock and go back" }).click();
    await page.reload();
    await page
      .getByRole("navigation")
      .getByRole("button", { name: "Journal" })
      .click();
    const metric = (label: string) =>
      page
        .locator(".journal-metrics div")
        .filter({ has: page.getByText(label, { exact: true }) })
        .locator("dd");
    await expect(metric("Active playtime")).toHaveText("—");
    await expect(metric("Completed attempts")).toHaveText(
      scope === "timing" ? "1" : "0",
    );
    await expect(metric("Pieces placed")).toHaveText(
      scope === "timing" ? "5" : "1",
    );
    await expect(metric("Photo puzzles created")).toHaveText(
      scope === "timing" ? "1" : "0",
    );
    await expect(metric("Saved photo puzzles")).toHaveText("1");

    const journal = await getRecord(page, finishKey);
    const rows = [...decodeCompletions(journal).values()];
    const awards = readAchievementEvidence(journal);
    const saved = (await getRecord(page, tableKey)) as typeof table;
    const savedArchive = (await getRecord(page, archiveKey)) as typeof archive;
    const checkpoint = (await getRecord(page, checkpointKey)) as {
      snapshot: [string, unknown][];
    };
    const checkpointRows = new Map(checkpoint.snapshot);
    expect(JSON.stringify(checkpointRows.get(tableKey))).not.toContain(
      "activeMs",
    );
    expect(JSON.stringify(checkpointRows.get(archiveKey))).not.toContain(
      "activeMs",
    );
    expect(JSON.stringify(checkpointRows.get(finishKey))).not.toContain(
      "activeMs",
    );
    expect(saved.current).toEqual({ ...played.current, timingErased: true });
    expect(saved.previous).toEqual({ ...played.current, timingErased: true });
    expect(savedArchive.pairs[0].current).not.toHaveProperty("activity");
    const persistedPhoto = await page.evaluate(async (key) => {
      const open = indexedDB.open("pieceglade");
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        open.onsuccess = () => resolve(open.result);
        open.onerror = () => reject(open.error);
      });
      try {
        const photo = await new Promise<IDBRequest["result"]>(
          (resolve, reject) => {
            const request = db
              .transaction("guest")
              .objectStore("guest")
              .get(key);
            request.onsuccess = () => resolve(request.result[0]);
            request.onerror = () => reject(request.error);
          },
        );
        return [photo.master, photo.original, ...photo.thumbnails].map(
          ({ bytes, type }) =>
            `data:${type};base64,${btoa(String.fromCharCode(...new Uint8Array(bytes)))}`,
        );
      } finally {
        db.close();
      }
    }, photoKey);
    expect(persistedPhoto).toEqual(Array(4).fill(storedPhoto));
    expect(await getRecord(page, "players")).toEqual(players);
    expect(await getRecord(page, `table:${ben}`)).toEqual(
      seeds[`table:${ben}`],
    );
    expect(await getRecord(page, `completions:table:${ben}`)).toEqual(history);
    const attempts = [
      saved.current,
      savedArchive.pairs[0].current,
    ] as TableAttempt[];
    const rebuilt = completionHistory(decodeCompletions(journal), attempts);
    if (scope === "timing") {
      expect(rows).toEqual([{ ...finish, activity: undefined }]);
      expect(rebuilt).toHaveLength(1);
      expect(completionComparison(rebuilt[0], rebuilt, true)).toBeUndefined();
      expect(awards?.awards.map(([id]) => id)).toContain(
        "collector:finishes:1",
      );
      expect(completionTotals(rebuilt, attempts)).toMatchObject({
        finishes: 1,
        piecesPlaced: 5,
      });
    } else {
      expect(rows).toEqual([]);
      expect(rebuilt).toEqual([]);
      expect(awards?.awards).toEqual([]);
      expect(awards?.excludedPhotos).toEqual([photoId]);
      expect(completionTotals(rebuilt, attempts)).toMatchObject({
        finishes: 0,
        piecesPlaced: 1,
      });
    }
    await page
      .getByRole("button", { name: "Switch player, current player Ada" })
      .click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: /^Ben\b/ })
      .click();
    await expect(
      page.getByRole("button", { name: "Switch player, current player Ben" }),
    ).toBeVisible();
    await page.reload();
    await page
      .getByRole("navigation")
      .getByRole("button", { name: "Journal" })
      .click();
    await expect(metric("Completed attempts")).toHaveText("1");
    await expect(metric("Active playtime")).toHaveText("20 s");
  });
}

test("Journal erasure rolls back together and rejects pre-erasure writes and archived board undo", async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== "desktop", "Cross-tab IndexedDB check");
  await page.clock.install();
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Just play" })).toBeVisible();
  const current = replacementBoard("open", "dino-valley-1");
  const archived = replacementBoard("archived", "fern-creek-1");
  const checkpointKey = "pieceglade:update-journal";
  const archiveKey = "attempts:table";
  const checkpoint = { migration: 1, snapshot: [["table", current]] };
  await putReplacementRecords(page, {
    table: current,
    [archiveKey]: { schema: 1, pairs: [archived] },
    [checkpointKey]: checkpoint,
  });
  await page.reload();

  const stale = await context.newPage();
  await stale.goto("/");
  await stale.getByRole("button", { name: "Continue Guest table" }).click();
  await expect(progress(stale)).toHaveText("1 of 4 pieces placed");

  const tableBefore = await getRecord(page, "table");
  const undoPage = await context.newPage();
  await undoPage.clock.install();
  await undoPage.goto("/");
  const undoPanel = await storagePanel(undoPage, "Storage and backup");
  await manageGuest(undoPanel);
  const clear = undoPanel
    .locator("li")
    .filter({ hasText: /Fern Creek/i })
    .getByRole("button", { name: "Clear board" });
  await clear.click();
  await answerConfirmation(undoPage, "Clear board");
  const undo = undoPanel.getByRole("button", { name: "Undo", exact: true });
  await expect(undo).toBeVisible();

  const panel = await storagePanel(page, "Storage and backup");
  await page.evaluate((checkpointKey) => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (value, key) {
      if (
        key === checkpointKey &&
        document.body.hasAttribute("data-fail-erasure")
      )
        throw new DOMException(
          "Synthetic checkpoint write failure",
          "QuotaExceededError",
        );
      return put.call(this, value, key);
    };
    document.body.setAttribute("data-fail-erasure", "");
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key === "pieceglade:journal-change")
        throw new DOMException(
          "Synthetic unavailable local storage",
          "SecurityError",
        );
      set.call(this, key, value);
    };
  }, checkpointKey);
  await manageGuest(panel);
  const erase = panel.getByRole("button", { name: "Delete time and activity" });
  await erase.click();
  await answerConfirmation(page, "Delete time and activity");
  await expect(panel.locator(".storage-status")).toContainText(
    "could not be saved",
  );
  expect(await getRecord(page, "table")).toEqual(tableBefore);
  expect(await getRecord(page, "completions:table")).toBeUndefined();
  expect(await getRecord(page, "journal-erasure:table")).toBeUndefined();
  expect(await getRecord(page, checkpointKey)).toEqual(checkpoint);

  await page.evaluate(() => document.body.removeAttribute("data-fail-erasure"));
  await erase.click();
  await answerConfirmation(page, "Delete time and activity");
  await expect(panel.locator(".storage-status")).toContainText(
    "deleted for Guest",
  );
  await undo.click();
  await expect(undoPanel.locator(".storage-status")).toContainText(
    "saved item changed",
  );
  expect(await getRecord(page, archiveKey)).toBeUndefined();

  await stale.getByRole("button", { name: "Top right piece" }).press("Enter");
  await stale.getByRole("button", { name: "Top right space" }).press("Enter");
  await expect(stale.locator(".save-note")).toContainText(
    "changed in another tab",
  );
  expect(await getRecord(page, "table")).toMatchObject({
    revision: 2,
    current: current.current,
  });
});

test("backs up and restores a photo saved without a piece count", async ({
  page,
}) => {
  await page.clock.install();
  await page.goto("/");
  await page
    .getByRole("navigation")
    .getByRole("button", { name: "Make", exact: true })
    .click();
  const png = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 640;
    canvas.height = 480;
    canvas.getContext("2d")!.fillRect(0, 0, 320, 480);
    return canvas.toDataURL().split(",")[1];
  });
  const [picker] = await Promise.all([
    page.waitForEvent("filechooser"),
    page.getByRole("button", { name: "Files", exact: true }).click(),
  ]);
  await picker.setFiles({
    name: "gridless.png",
    mimeType: "image/png",
    buffer: Buffer.from(png, "base64"),
  });
  await page.getByRole("button", { name: "Create puzzle" }).click();
  await expect(
    page.getByRole("heading", { name: "Your puzzle is ready" }),
  ).toBeVisible();
  const [saved] = (await getRecord(page, "photo-puzzles:guest")) as {
    id: string;
    grid?: string;
  }[];
  expect(saved.grid).toBeUndefined();

  await page
    .getByRole("navigation")
    .getByRole("button", { name: "Home", exact: true })
    .click();
  const panel = await storagePanel(page, "Storage and backup");
  await panel.getByRole("button", { name: "Make a backup file" }).click();
  const dialog = page.getByRole("dialog", {
    name: "What should the backup include?",
  });
  await dialog
    .getByRole("checkbox", { name: /Include permitted photos/ })
    .check();
  const download = page.waitForEvent("download");
  await dialog.getByRole("button", { name: "Save backup file" }).click();
  const file = JSON.parse(
    await readFile((await (await download).path())!, "utf8"),
  );
  const photos = file.entries.filter(
    ({ kind }: { kind: string }) => kind === "photo",
  );
  expect(photos).toHaveLength(1);
  expect(photos[0].data).not.toHaveProperty("grid");
  expect(photos[0].data).not.toHaveProperty("original");

  const clean = await page.context().browser()!.newContext();
  try {
    await allowCompactLayout(clean);
    const restorePage = await clean.newPage();
    await restorePage.goto(page.url());
    await openHomeSettings(restorePage);
    await restorePage
      .getByRole("button", { name: "Restore from a backup" })
      .click();
    await provideBackup(restorePage, file);
    const restore = restorePage.getByRole("dialog", {
      name: "Restore from a backup",
    });
    await restore.getByRole("button", { name: "Merge backup" }).click();
    await expect(restore.getByText(/Backup merged/)).toBeVisible();
    const restored = (await getRecord(
      restorePage,
      "photo-puzzles:guest",
    )) as (typeof saved)[];
    expect(restored.map(({ id }) => id)).toEqual([saved.id]);
    expect(restored[0].grid).toBeUndefined();
  } finally {
    await clean.close();
  }
});

test("the overview flags unreadable saves and keeps device details one step away", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.locator(".home-settings")).toBeVisible();
  await page.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open("pieceglade");
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const write = open.result.transaction("guest", "readwrite");
          write.objectStore("guest").put("broken", "table");
          write.oncomplete = () => {
            open.result.close();
            resolve();
          };
        };
      }),
  );
  await page.reload();
  const panel = await storagePanel(page, "Storage and backup");
  await panel
    .getByRole("button", { name: "Review Guest’s unreadable saved items" })
    .click();
  await expect(panel.getByText("They have been left unchanged")).toBeVisible();
  await panel.getByRole("button", { name: "Back", exact: true }).click();
  const details = panel.getByRole("button", { name: "Storage details" });
  await details.click();
  await expect(panel.getByText("Keeping your data")).toBeVisible();
  await expect(panel.getByText("Installed app", { exact: true })).toBeVisible();
  await panel.getByRole("button", { name: "Back", exact: true }).click();
  await expect(details).toBeFocused();
});

test("a large household starts short and can show every player", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.locator(".home-settings")).toBeVisible();
  const names = ["Mia", "Leo", "Anna", "Sam", "Dad", "Gran", "Alex", "Bo"];
  await page.evaluate(
    (names) =>
      new Promise<void>((resolve, reject) => {
        const profiles = names.map((name, index) => ({
          id: `00000000-0000-4000-8000-00000000000${index}`,
          name,
          avatar: "Rabbit",
        }));
        const open = indexedDB.open("pieceglade");
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const write = open.result.transaction("guest", "readwrite");
          write
            .objectStore("guest")
            .put(
              { schema: 1, active: profiles.at(-1)!.id, profiles },
              "players",
            );
          write.oncomplete = () => {
            open.result.close();
            resolve();
          };
        };
      }),
    names,
  );
  await page.reload();
  const panel = await storagePanel(page, "Storage and backup");
  const manage = (name: string) =>
    panel.getByRole("button", { name: `Manage ${name}’s saved data` });
  await expect(panel.locator(".storage-estimate")).toContainText("8 players");
  await expect(manage("Bo")).toBeVisible();
  await expect(manage("Anna")).toBeHidden();
  const all = panel.getByRole("button", { name: "View all players" });
  await all.press("Enter");
  for (const name of ["Guest", ...names])
    await expect(manage(name)).toBeVisible();
  await manage("Anna").click();
  await panel.getByRole("button", { name: "Back", exact: true }).click();
  await expect(manage("Anna")).toBeFocused();
  await panel.getByRole("button", { name: "Show fewer" }).click();
  await expect(manage("Anna")).toBeHidden();
});
