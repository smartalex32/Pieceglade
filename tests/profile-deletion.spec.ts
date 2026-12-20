import { openHomeSettings } from "./home-settings";
import { pbkdf2Sync } from "node:crypto";
import { readFile } from "node:fs/promises";
import {
  expect,
  test,
  type Page,
  type Browser,
  type BrowserContext,
  type TestInfo,
} from "@playwright/test";
import { playSetup } from "./seeded-helpers";

const leo = "a".repeat(32);
const mia = "b".repeat(32);
const personal = `photo-${"c".repeat(32)}`;
const family = `photo-${"d".repeat(32)}`;
const photoKey = `photo-puzzles:${leo}`;
const journalKey = "pieceglade:update-journal";
const safetyKey = "backup-merge-safety";
const leoTable = `table:${leo}`;
const leoFavourite = `favourites:player:${leo}`;
const householdPin = (pin: string, revision: number) => {
  const salt = "e".repeat(32);
  return {
    version: 1,
    revision,
    hash: {
      salt,
      digest: pbkdf2Sync(pin, salt, 100_000, 32, "sha256").toString("hex"),
    },
  };
};

function records(page: Page, changes?: Record<string, unknown>) {
  return page.evaluate(
    async ({ changes, photoKey }) => {
      const jpeg = () => {
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = 160;
        const ctx = canvas.getContext("2d")!;
        ctx.fillStyle = "seagreen";
        ctx.fillRect(0, 0, 160, 160);
        ctx.fillStyle = "orange";
        ctx.fillRect(30, 30, 70, 70);
        const bytes = Uint8Array.from(
          atob(canvas.toDataURL("image/jpeg").split(",")[1]),
          (byte) => byte.charCodeAt(0),
        ).buffer;
        return { type: "image/jpeg", bytes };
      };
      const request = indexedDB.open("pieceglade");
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      try {
        return await new Promise<Record<string, unknown>>((resolve, reject) => {
          const tx = db.transaction(
            "guest",
            changes ? "readwrite" : "readonly",
          );
          const store = tx.objectStore("guest");
          for (const [key, value] of Object.entries(changes ?? {})) {
            if (key === photoKey) {
              const image = jpeg();
              store.put(
                (
                  value as { id: string; visibility: string; number: number }[]
                ).map((row) => ({
                  ...row,
                  crop: { x: 0, y: 0, width: 160, height: 160 },
                  source: { width: 160, height: 160 },
                  grid: "2x2",
                  turns: 0,
                  master: image,
                  thumbnails: [image, image],
                  original: image,
                })),
                key,
              );
            } else store.put(value, key);
          }
          const keys = store.getAllKeys();
          const values = store.getAll();
          tx.oncomplete = () =>
            resolve(
              Object.fromEntries(
                keys.result.map((key, index) => [key, values.result[index]]),
              ),
            );
          tx.onabort = () => reject(tx.error);
        });
      } finally {
        db.close();
      }
    },
    { changes, photoKey },
  );
}

function button(page: Page, name: string) {
  return page.getByRole("button", { name, exact: true });
}

async function enterPIN(page: Page, value: string) {
  const gate = page.getByRole("dialog", { name: "Parent PIN" });
  await gate.getByLabel("Four-digit PIN").fill(value);
  await gate.getByRole("button", { name: "Continue" }).click();
}

async function checkProfileDeletion(
  {
    page,
    context,
    browser,
  }: { page: Page; context: BrowserContext; browser: Browser },
  info: TestInfo,
  photoBackups: "grown-ups" | "never",
) {
  const fixtures = JSON.parse(
    await readFile("tests/fixtures/pre-update-saves.json", "utf8"),
  );
  const board = fixtures.rawKeyValueExamples.table;
  const roster = {
    schema: 1,
    active: leo,
    profiles: [
      {
        id: leo,
        name: "Leo",
        avatar: "Dinosaur",
        permissions: { photoBackups },
      },
      { id: mia, name: "Mia", avatar: "Rabbit" },
    ],
  };
  const history = {
    schema: 1,
    records: {
      "synthetic-finish": {
        attemptId: "synthetic-finish",
        artwork: "dino-valley-1",
        grid: "2x2",
        engineVersion: 1,
        pieces: 4,
        rules: { turning: false },
        finishedAt: 1700000000000,
      },
    },
  };
  const leoHistory = `completions:table:${leo}`;
  const miaHistory = `completions:table:${mia}`;
  const marker = `journal-erasure:${leoTable}`;
  await page.goto("/");
  await openHomeSettings(page);
  await expect(button(page, "Storage and backup")).toBeVisible();
  const safety = { before: [[leoTable, board]] };
  await records(page, {
    players: roster,
    "household-pin": householdPin("1234", 1),
    [leoTable]: board,
    [leoHistory]: history,
    [miaHistory]: history,
    [leoFavourite]: ["dino-valley-1"],
    [`favourites:player:${mia}`]: ["dino-valley-1"],
    [marker]: 1,
    [photoKey]: [
      { id: personal, visibility: "personal", number: 1 },
      { id: family, visibility: "family", number: 2 },
    ],
    [journalKey]: {
      migration: 1,
      snapshot: Object.entries({
        players: roster,
        [leoTable]: board,
        [leoHistory]: history,
        [marker]: 1,
        [miaHistory]: history,
      }),
    },
  });
  await page.reload();
  const other = await context.newPage();
  await other.goto(page.url());
  await expect(
    other.getByRole("button", { name: /Switch player.*Leo/ }),
  ).toBeVisible();

  const storage = page.getByRole("dialog", { name: "Storage and backup" });
  const deletion = page.getByRole("dialog", {
    name: "Delete Leo’s profile?",
  });
  const open = async () => {
    await storage
      .getByRole("button", { name: "Delete Leo’s profile", exact: true })
      .click();
    await expect(deletion.getByText("2 saved puzzles")).toBeVisible();
    await expect(deletion.getByText(/1 finish/)).toBeVisible();
    await expect(deletion.getByText(/1 personal photo puzzle/)).toBeVisible();
  };
  const type = (name = "Leo") =>
    deletion.getByLabel("Type Leo to confirm").fill(name);
  const submit = () =>
    deletion.getByRole("button", { name: "Delete Leo", exact: true }).click();
  const cancel = () =>
    deletion.getByRole("button", { name: "Cancel", exact: true }).click();

  await openHomeSettings(page);
  await button(page, "Storage and backup").click();
  await enterPIN(page, "1234");
  await open();
  const lossImage = info.outputPath("profile-deletion-confirmation.png");
  await page.screenshot({ path: lossImage, animations: "disabled" });
  await info.attach("Profile loss and confirmation", {
    path: lossImage,
    contentType: "image/png",
  });
  await deletion.getByRole("button", { name: "Back up Leo first" }).click();
  const backup = page.getByRole("dialog", {
    name: "What should the backup include?",
  });
  await backup.getByLabel("Include permitted photos").check();
  const downloadPromise = page.waitForEvent("download");
  await backup.getByRole("button", { name: "Save backup file" }).click();
  const download = await downloadPromise;
  const file = JSON.parse(await readFile((await download.path())!, "utf8"));
  expect(file.scope).toEqual({ kind: "player", player: leo });
  expect(
    file.entries.every(({ owner }: { owner: string }) => owner === leo),
  ).toBe(true);
  expect(
    file.entries
      .filter(({ kind }: { kind: string }) => kind === "photo")
      .map(({ id }: { id: string }) => id),
  ).toEqual(photoBackups === "never" ? [] : [personal, family]);
  await backup.getByRole("button", { name: "Done" }).click();
  const original = await records(page);

  await type("Mia");
  await submit();
  await expect(deletion.getByRole("status")).toHaveText(
    "Type the player’s name to confirm.",
  );
  await cancel();
  expect(await records(page)).toEqual(original);

  await open();
  await type();
  await submit();
  await enterPIN(page, "0000");
  await expect(
    page.getByText("That PIN didn’t match. Try again."),
  ).toBeVisible();
  await page
    .getByRole("dialog", { name: "Parent PIN" })
    .getByRole("button", { name: "Cancel" })
    .click();
  await cancel();
  expect(await records(page)).toEqual(original);

  await open();
  await records(other, { [leoFavourite]: ["fern-creek-1"] });
  const changed = await records(page);
  await type();
  await submit();
  await enterPIN(page, "1234");
  await expect(deletion.getByRole("status")).toContainText(
    "saved data changed",
  );
  await cancel();
  expect(await records(page)).toEqual(changed);

  await open();
  await type();
  await submit();
  const gate = page.getByRole("dialog", { name: "Parent PIN" });
  await expect(gate.getByLabel("Four-digit PIN")).toBeVisible();
  await records(other, { "household-pin": householdPin("5678", 2) });
  const rotated = await records(page);
  await enterPIN(page, "1234");
  await expect(gate.getByRole("status")).toContainText("PIN changed");
  await gate.getByRole("button", { name: "Cancel" }).click();
  await cancel();
  await storage.getByRole("button", { name: "Lock and go back" }).click();
  expect(await records(page)).toEqual(rotated);

  await openHomeSettings(page);
  await button(page, "Storage and backup").click();
  await enterPIN(page, "5678");
  await open();
  const beforeDelete = await records(other, { [safetyKey]: safety });
  await page.evaluate((key) => {
    const remove = IDBObjectStore.prototype.delete;
    IDBObjectStore.prototype.delete = function (target) {
      if (
        target === key &&
        document.documentElement.hasAttribute("data-test-abort")
      )
        throw new DOMException("Synthetic write failure", "QuotaExceededError");
      return remove.call(this, target);
    };
    document.documentElement.setAttribute("data-test-abort", "");
  }, leoHistory);
  await type();
  await submit();
  await enterPIN(page, "5678");
  await expect(deletion.getByRole("status")).toContainText(
    "could not be deleted",
  );
  expect(await records(page)).toEqual(beforeDelete);
  await page.evaluate(() =>
    document.documentElement.removeAttribute("data-test-abort"),
  );
  await type();
  await submit();
  await enterPIN(page, "5678");
  await expect(
    other.getByRole("button", { name: /Switch player.*Guest/ }),
  ).toBeVisible();
  await page.reload();
  const after = await records(page);
  expect(after.players).toMatchObject({
    active: null,
    profiles: [roster.profiles[1]],
    backupPhotoOwners: [leo],
  });
  expect(after[photoKey]).toMatchObject([{ id: family, visibility: "family" }]);
  expect(after[photoKey]).toHaveLength(1);
  expect(
    (after[photoKey] as { original?: unknown }[])[0].original,
  ).toBeUndefined();
  for (const key of [
    leoTable,
    leoFavourite,
    leoHistory,
    marker,
    safetyKey,
    "last-backup",
  ])
    expect(after[key]).toBeUndefined();
  expect(after[miaHistory]).toEqual(history);
  expect(after[`favourites:player:${mia}`]).toEqual(["dino-valley-1"]);
  expect(after[journalKey]).toMatchObject({
    snapshot: [
      ["players", { active: null, profiles: [roster.profiles[1]] }],
      [miaHistory, history],
    ],
  });

  const exportScope = async (scope: "everything" | "player") => {
    await storage.getByRole("button", { name: "Make a backup file" }).click();
    await backup.getByLabel("Backup scope").selectOption(scope);
    if (scope === "player")
      await backup
        .getByRole("combobox", { name: "Player", exact: true })
        .selectOption({ label: "Mia" });
    await backup.getByLabel("Include permitted photos").check();
    const downloaded = page.waitForEvent("download");
    await backup.getByRole("button", { name: "Save backup file" }).click();
    const path = (await (await downloaded).path())!;
    const contents = JSON.parse(await readFile(path, "utf8"));
    await backup.getByRole("button", { name: "Done" }).click();
    return contents;
  };
  if (photoBackups === "never")
    await records(other, { [`favourites:player:${mia}`]: [family] });
  await openHomeSettings(page);
  await button(page, "Storage and backup").click();
  await enterPIN(page, "5678");
  const scoped = await exportScope("player");
  expect(scoped.scope).toEqual({ kind: "player", player: mia });
  expect(
    scoped.entries.some(({ kind }: { kind: string }) => kind === "photo"),
  ).toBe(false);
  const everything = await exportScope("everything");
  const included = everything.entries.filter(
    ({ kind }: { kind: string }) => kind === "photo",
  );
  if (photoBackups === "never") {
    expect(included).toEqual([]);
    expect(after[photoKey]).toMatchObject([{ backupExcluded: true }]);
  } else {
    expect(included).toMatchObject([{ id: family, owner: leo }]);
    expect(included).toHaveLength(1);
    expect(included[0].data.original).toBeUndefined();
    const clean = await browser.newPage();
    try {
      await clean.goto(page.url());
      await openHomeSettings(clean);
      await expect(button(clean, "Storage and backup")).toBeVisible();
      await records(clean, { "household-pin": householdPin("5678", 2) });
      await button(clean, "Storage and backup").click();
      await enterPIN(clean, "5678");
      await clean
        .getByRole("dialog", { name: "Storage and backup" })
        .getByRole("button", { name: "Restore from a backup", exact: true })
        .click();
      await clean.getByLabel("Open a Pieceglade backup file").setInputFiles({
        name: "synthetic.pgbackup",
        mimeType: "application/json",
        buffer: Buffer.from(JSON.stringify(everything)),
      });
      await button(clean, "Merge backup").click();
      await expect(clean.getByText(/^Backup merged/)).toBeVisible();
      const restored = await records(clean);
      expect(restored.players).toMatchObject({
        profiles: [roster.profiles[1]],
        backupPhotoOwners: [leo],
      });
      expect(restored[photoKey]).toMatchObject([
        { id: family, visibility: "family" },
      ]);
    } finally {
      await clean.close();
    }
  }
  await storage.getByRole("button", { name: "Lock and go back" }).click();

  await page.getByRole("button", { name: /Switch player/ }).click();
  const picker = page.getByRole("dialog");
  await expect(picker.getByRole("button", { name: /^Leo / })).toHaveCount(0);
  await picker.getByRole("button", { name: /^Mia / }).click();
  await page
    .getByRole("navigation")
    .getByRole("button", { name: "Make", exact: true })
    .click();
  await expect(page.getByText("1 saved · play again any size")).toBeVisible();
  const saved = page.getByRole("region", { name: "Your photo puzzles" });
  const seeAll = saved.getByRole("button", { name: "See all", exact: true });
  await expect(seeAll).toHaveAttribute("aria-expanded", "false");
  await seeAll.click();
  const familyPhotos = page.locator("#make-saved-list section").filter({
    has: page.getByRole("heading", { name: "Family photos", exact: true }),
  });
  await expect(familyPhotos.getByRole("heading")).toBeVisible();
  await familyPhotos
    .getByRole("button", { name: "Photo puzzle 2 · 4 pieces", exact: true })
    .click();
  await playSetup(page);
  await expect(button(page, "Puzzle board")).toBeEnabled();
  const familyImage = info.outputPath("family-puzzle-after-deletion.png");
  await page.screenshot({ path: familyImage, animations: "disabled" });
  await info.attach("Family puzzle playable after reload", {
    path: familyImage,
    contentType: "image/png",
  });
  await other.close();
}

for (const photoBackups of ["grown-ups", "never"] as const)
  test(`deletes the confirmed profile and keeps family photos playable with ${photoBackups} backups`, async ({
    page,
    context,
    browser,
  }, info) => {
    await checkProfileDeletion({ page, context, browser }, info, photoBackups);
  });
