import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import {
  achievementProgress,
  readAchievementEvidence,
} from "../src/achievements";
import { completionComparison } from "../src/completion-comparisons";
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
      await page.getByRole("button", { name: "Clear Guest table" }).click();
      await page
        .getByRole("dialog", { name: "Clear Guest table?" })
        .getByRole("button", { name: "Clear table", exact: true })
        .click();
    } else {
      page.on("dialog", (dialog) => dialog.accept());
      await panel.getByRole("button", { name: "Clear board" }).click();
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

test("downloads deterministic scoped backups with only permitted photo data", async ({
  page,
}, info) => {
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
  expect(outbound).toEqual([]);
});
