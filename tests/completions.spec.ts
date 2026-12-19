import { expect, test, type Page } from "@playwright/test";
import {
  completionHistory,
  completionTotals,
  decodeCompletions,
  type Completion,
} from "../src/completions";
import type { AttemptHistory } from "../src/attempt-history";
import type { TableAttempt } from "../src/guest-save";
import { placeSeeded, playSetup } from "./seeded-helpers";

const positions = ["Top left", "Top right", "Bottom left", "Bottom right"];
const progress = (page: Page) =>
  page.getByRole("status", { name: "Puzzle progress" });
const home = (page: Page) =>
  page
    .getByRole("navigation")
    .getByRole("button", { name: "Home", exact: true });
const finish = (page: Page) => page.locator(".finish");

async function place(page: Page, index: number) {
  const position = positions[index];
  await page.getByRole("button", { name: `${position} piece` }).press("Enter");
  await page.getByRole("button", { name: `${position} space` }).press("Enter");
  await expect(progress(page)).toHaveText(`${index + 1} of 4 pieces placed`);
}

async function solve(page: Page) {
  for (let index = 0; index < 4; index++) await place(page, index);
  await expect(finish(page)).toBeVisible();
}

async function openGuestBoard(page: Page) {
  await page.getByRole("button", { name: "Continue Guest table" }).click();
}

async function clear(page: Page, label = "Guest table") {
  await page
    .getByRole("button", { name: `Clear ${label}`, exact: true })
    .click();
  const dialog = page.getByRole("dialog", { name: `Clear ${label}?` });
  await dialog.getByRole("button", { name: "Clear table" }).click();
  await expect(dialog).toBeHidden();
}

type Snapshot = TableAttempt & { checksum: string; history?: AttemptHistory };
type TestShape = {
  table: {
    current: Snapshot | null;
    previous: Snapshot | null;
    revision: number;
    touched: number;
  };
  "attempts:table": { pairs: { current: TableAttempt }[] };
  "completions:table": { schema: number; records: Record<string, Completion> };
  players: { profiles: { id: string }[] };
};

async function read<K extends keyof TestShape>(
  page: Page,
  key: K,
): Promise<TestShape[K]>;
async function read(page: Page, key: string): Promise<unknown>;
async function read(page: Page, key: string) {
  return page.evaluate(async (key) => {
    const open = indexedDB.open("pieceglade");
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
    });
    try {
      const request = db.transaction("guest").objectStore("guest").get(key);
      return await new Promise((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
    } finally {
      db.close();
    }
  }, key);
}

async function replaceStorage(page: Page, key: string, value?: unknown) {
  await page.evaluate(
    async ({ key, value }) => {
      const open = indexedDB.open("pieceglade");
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        open.onsuccess = () => resolve(open.result);
        open.onerror = () => reject(open.error);
      });
      try {
        const transaction = db.transaction("guest", "readwrite");
        const store = transaction.objectStore("guest");
        if (value === undefined) store.delete(key);
        else store.put(value, key);
        await new Promise<void>((resolve, reject) => {
          transaction.oncomplete = () => resolve();
          transaction.onabort = () => reject(transaction.error);
        });
      } finally {
        db.close();
      }
    },
    { key, value },
  );
}

const replaceHistory = (page: Page, value?: unknown) =>
  replaceStorage(page, "completions:table", value);

test("a replay counts as a second attempt, with one picture, and clear and Keep Guest preserve the finishes", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Just play" }).click();
  const firstStart = Date.now();
  await solve(page);
  const initial = await read(page, "completions:table");
  const first = Object.values(initial.records)[0];
  expect(first).toMatchObject({
    artwork: "dino-valley-1",
    engineVersion: 1,
    grid: "2x2",
    pieces: 4,
    rules: { turning: false },
  });
  expect(first.finishedAt).toBeGreaterThanOrEqual(firstStart);
  expect(first.finishedAt).toBeLessThanOrEqual(Date.now());

  const favourite = finish(page).getByRole("button", {
    name: "Favourite Dino Valley",
  });
  await favourite.click();
  await expect(favourite).toHaveAttribute("aria-pressed", "true");
  const save = finish(page).getByRole("link", { name: "Save as a picture" });
  await expect(save).toHaveAttribute("download", /dino/i);

  await home(page).click();
  await page.reload();
  await openGuestBoard(page);
  await expect(favourite).toHaveAttribute("aria-pressed", "true");
  expect(await read(page, "completions:table")).toEqual(initial);
  await finish(page).getByRole("button", { name: "Again" }).click();
  await expect(progress(page)).toHaveText("0 of 4 pieces placed");
  await page.getByRole("button", { name: "Top left piece" }).press("Enter");
  await page.getByRole("button", { name: "Bottom right space" }).press("Enter");
  await expect(progress(page)).toHaveText("0 of 4 pieces placed");
  await page.getByRole("button", { name: "Top left piece" }).press("Enter");
  await solve(page);

  const active = (await read(page, "table")).current!;
  const archived = (await read(page, "attempts:table")).pairs[0].current;
  const history = await read(page, "completions:table");
  expect(active.id).not.toEqual(archived.id);
  expect(Object.keys(history.records).sort()).toEqual(
    [active.id, archived.id].sort(),
  );
  expect(history.records[archived.id]).toEqual(first);
  expect(
    completionTotals(Object.values(history.records), [active, archived]),
  ).toEqual({
    finishes: 2,
    uniquePictures: 1,
    piecesPlaced: 8,
  });

  await home(page).click();
  await clear(page);
  expect(await read(page, "completions:table")).toEqual(history);
  expect((await read(page, "attempts:table")).pairs[0].current).toEqual(
    archived,
  );
  expect((await read(page, "table")).current).toBeNull();

  await page.getByRole("button", { name: "Keep Guest as a profile" }).click();
  const keep = page.getByRole("dialog", { name: "Keep Guest as a profile" });
  await keep.getByRole("textbox", { name: "Name" }).fill("Mia");
  await keep.getByRole("button", { name: "Keep Guest table" }).click();
  await expect(keep).toBeHidden();
  const { id } = (await read(page, "players")).profiles[0];
  expect(await read(page, "completions:table")).toBeUndefined();
  expect(await read(page, `completions:table:${id}`)).toEqual(history);
  expect(await read(page, `attempts:table:${id}`)).toEqual({
    schema: 1,
    pairs: [expect.objectContaining({ current: archived })],
  });
});

test("an aborted final transaction leaves the previous board and retry wins once across tabs", async ({
  page,
  context,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Just play" }).click();
  for (let index = 0; index < 3; index++) await place(page, index);
  const before = await read(page, "table");
  const second = await context.newPage();
  await second.goto("/");
  await openGuestBoard(second);
  await expect(
    second.getByRole("button", { name: "Bottom right piece" }),
  ).toBeVisible();
  await page.reload();
  await openGuestBoard(page);
  // Resume persists last activity before opening the table.
  await expect(
    page.getByRole("button", { name: "Bottom right piece" }),
  ).toBeVisible();
  const baseline = await read(page, "table");
  expect(baseline.current).toEqual(before.current);
  expect(baseline.current?.history?.cursor).toBe(3);
  expect(baseline.previous?.history).toBeUndefined();

  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (value, key) {
      const request = put.call(this, value, key);
      if (key === "completions:table") {
        IDBObjectStore.prototype.put = put;
        request.addEventListener("success", () => this.transaction.abort());
      }
      return request;
    };
  });
  await place(page, 3);
  await expect(
    finish(page).getByRole("heading", { name: "Finish pending" }),
  ).toBeVisible();
  expect(await read(page, "completions:table")).toBeUndefined();
  expect(await read(page, "table")).toEqual(baseline);

  await finish(page)
    .getByRole("button", { name: "Retry saving finish" })
    .click();
  await expect(
    finish(page).getByRole("heading", { name: "You did it!" }),
  ).toBeVisible();
  const history = await read(page, "completions:table");
  expect(Object.keys(history.records)).toHaveLength(1);
  const sealed = await read(page, "table");
  expect(sealed.current?.history).toBeUndefined();
  await second.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(second.locator(".save-note")).toContainText(
    "changed in another tab",
  );
  await expect(progress(second)).toHaveText("3 of 4 pieces placed");
  expect(await read(second, "table")).toEqual(sealed);
  await place(second, 3);
  await expect(finish(second)).toContainText("changed in another tab");
  await expect(finish(second)).toContainText(
    "This tab can’t save the final placement",
  );
  await expect(
    finish(second).getByRole("button", { name: "Retry saving finish" }),
  ).toHaveCount(0);
  await second.reload();
  await openGuestBoard(second);
  await expect(
    finish(second).getByRole("heading", { name: "You did it!" }),
  ).toBeVisible();
  expect(await read(second, "completions:table")).toEqual(history);

  await replaceStorage(second, "table", {
    ...sealed,
    current: {
      ...sealed.current,
      checksum: "damaged",
      history: { version: 0 },
    },
  });
  await second.reload();
  const damagedSave = await read(second, "table");
  await openGuestBoard(second);
  await expect(second.locator(".picture-feedback")).toContainText(
    "This attempt is finished.",
  );
  await expect(second.getByRole("group", { name: "Puzzle board" })).toHaveCount(
    0,
  );
  await expect(
    second.getByRole("button", { name: "Use earlier Guest save" }),
  ).toHaveCount(0);
  await expect(
    second.getByRole("button", { name: "Undo", exact: true }),
  ).toHaveCount(0);
  expect(await read(second, "table")).toEqual(damagedSave);
  expect(await read(second, "completions:table")).toEqual(history);
});

test("legacy active and archived finishes are undated and clear preserves the active finish atomically", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Just play" }).click();
  await solve(page);
  await finish(page).getByRole("button", { name: "Again" }).click();
  await solve(page);
  const active = (await read(page, "table")).current!;
  const archived = (await read(page, "attempts:table")).pairs[0].current;
  await replaceHistory(page);
  await page.reload();
  await openGuestBoard(page);
  await expect(
    finish(page).getByRole("heading", { name: "You did it!" }),
  ).toBeVisible();
  expect(await read(page, "completions:table")).toBeUndefined();

  const legacy = completionHistory(new Map(), [active, archived]);
  expect(legacy.map(({ finishedAt }) => finishedAt)).toEqual([null, null]);
  expect(completionTotals(legacy, [active, archived])).toEqual({
    finishes: 2,
    uniquePictures: 1,
    piecesPlaced: 8,
  });
  await home(page).click();
  await clear(page);
  const { records } = await read(page, "completions:table");
  expect(records).toEqual({
    [active.id]: expect.objectContaining({ finishedAt: null }),
  });
  expect(
    completionHistory(decodeCompletions({ schema: 1, records }), [archived]),
  ).toEqual(legacy);
});

test("an unreadable finish record survives ordinary saves and blocks a final save and Keep Guest", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Just play" }).click();
  const unreadable = { schema: 1, records: { broken: { pieces: 4 } } };
  await replaceHistory(page, unreadable);
  for (let index = 0; index < 3; index++) await place(page, index);
  expect((await read(page, "table")).current?.placed).toHaveLength(3);
  await place(page, 3);
  await expect(finish(page)).toContainText("finishes could not be read");
  expect(await read(page, "completions:table")).toEqual(unreadable);

  await page.reload();
  await page.getByRole("button", { name: "Keep Guest as a profile" }).click();
  const keep = page.getByRole("dialog", { name: "Keep Guest as a profile" });
  await keep.getByRole("textbox", { name: "Name" }).fill("Mia");
  await keep.getByRole("button", { name: "Keep Guest table" }).click();
  await expect(keep).toContainText("finishes could not be read");
  expect(await read(page, "players")).toBeUndefined();
  expect(await read(page, "completions:table")).toEqual(unreadable);
  expect((await read(page, "table")).current?.placed).toHaveLength(3);
});

test("seeded finishes keep their cut inputs and partial placements contribute only their current count", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Browse all 12 collections" }).click();
  const art = page.getByRole("button", {
    name: "Play Dino Valley",
    exact: true,
  });
  await art.click();
  await page
    .getByRole("button", { name: "6 pieces, 3 columns by 2 rows" })
    .click();
  await playSetup(page);
  for (let index = 0; index < 6; index++) {
    await placeSeeded(page, index, 3, 2);
    await expect(progress(page)).toHaveText(`${index + 1} of 6 pieces placed`);
  }
  const active = (await read(page, "table")).current!;
  const history = Object.values(
    (await read(page, "completions:table")).records,
  );
  expect(history).toEqual([
    expect.objectContaining({
      attemptId: active.id,
      artwork: active.artwork,
      artworkVersion: active.artwork,
      grid: "3x2",
      engineVersion: active.engineVersion,
      pieces: 6,
      rules: { turning: false },
      seed: expect.any(Number),
    }),
  ]);
  expect(history[0]).toMatchObject({
    seed: "seed" in active ? active.seed : undefined,
  });
  const partial = { ...active, id: "partial", placed: [1, 1, 2] };
  expect(completionTotals(history, [active, partial])).toEqual({
    finishes: 1,
    uniquePictures: 1,
    piecesPlaced: 8,
  });
  expect(completionTotals(history, [{ ...partial, placed: [1] }])).toEqual({
    finishes: 1,
    uniquePictures: 1,
    piecesPlaced: 7,
  });
});

for (const appearance of ["Playful", "Adventure", "Classic"]) {
  test(`${appearance} finish keeps artwork and actions reachable through 200% text`, async ({
    page,
  }, info) => {
    await page.goto("/");
    await page.getByRole("button", { name: "Player preferences" }).click();
    const preferences = page.getByRole("dialog", {
      name: "Player preferences",
    });
    await preferences.getByText(appearance, { exact: true }).click();
    await preferences.getByRole("button", { name: "Save preferences" }).click();
    await expect(preferences).toBeHidden();
    await page.getByRole("button", { name: "Just play" }).click();
    await solve(page);

    const result = finish(page);
    const art = result.getByRole("img", { name: "Dino Valley" });
    const browse = result.getByRole("button", {
      name: /Another picture|Explore pictures|Browse library/,
    });
    const replay = result.getByRole("button", { name: /Again|Replay/i });
    const favourite = result.getByRole("button", {
      name: "Favourite Dino Valley",
    });
    const save = result.getByRole("link", {
      name: /Save image|Save as a picture/,
    });
    await expect(art).toBeVisible();
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    await page.screenshot({
      path: info.outputPath("regular.png"),
      fullPage: true,
      animations: "disabled",
    });
    const scale = await page.evaluate(() => {
      const root = document.documentElement;
      const regular = parseFloat(getComputedStyle(root).fontSize);
      root.style.fontSize = "200%";
      return parseFloat(getComputedStyle(root).fontSize) / regular;
    });
    expect(scale).toBe(2);
    await expect(result).toBeVisible();
    const width = await page.evaluate(() => ({
      viewport: document.documentElement.clientWidth,
      content: document.documentElement.scrollWidth,
    }));
    expect(width.content).toBeLessThanOrEqual(width.viewport + 1);
    for (const action of [browse, replay, favourite, save, home(page)]) {
      await action.scrollIntoViewIfNeeded();
      await expect(action).toBeInViewport();
    }
    await page.screenshot({
      path: info.outputPath("text-200.png"),
      fullPage: true,
      animations: "disabled",
    });
    await favourite.click();
    await expect(favourite).toHaveAttribute("aria-pressed", "true");
    if (info.project.name === "desktop") {
      const [download] = await Promise.all([
        page.waitForEvent("download"),
        save.click(),
      ]);
      expect(download.suggestedFilename()).toMatch(/dino/i);
      expect(await download.failure()).toBeNull();
    }
    await browse.click();
    await expect(result).toBeHidden();
    await home(page).click();
    await openGuestBoard(page);
    await expect(result).toBeVisible();
    await replay.click();
    await expect(progress(page)).toHaveText("0 of 4 pieces placed");
  });
}

test("damaged optional move history leaves the board playable and a new move starts fresh", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Just play" }).click();
  await place(page, 0);
  const record = await read(page, "table");
  const history = record.current!.history!;
  expect(history.cursor).toBe(1);

  // The board checksum does not include the history envelope.
  await replaceStorage(page, "table", {
    ...record,
    current: { ...record.current, history: { ...history, digest: null } },
  });
  await page.reload();
  await openGuestBoard(page);
  await expect(progress(page)).toHaveText("1 of 4 pieces placed");
  const undo = page.getByRole("button", { name: "Undo", exact: true });
  await expect(undo).toBeDisabled();
  await place(page, 1);
  await undo.click();
  await expect(progress(page)).toHaveText("1 of 4 pieces placed");
  await expect(undo).toBeDisabled();
});

test("an aborted undo leaves both the board and its cursor at the saved state", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Just play" }).click();
  await place(page, 0);
  const before = await read(page, "table");
  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (value, key) {
      const request = put.call(this, value, key);
      if (key === "table") {
        IDBObjectStore.prototype.put = put;
        request.addEventListener("success", () => this.transaction.abort());
      }
      return request;
    };
  });
  const undo = page.getByRole("button", { name: "Undo", exact: true });
  await undo.click();
  await expect(page.locator(".save-note")).toContainText(
    "Couldn’t save the history change",
  );
  await expect(progress(page)).toHaveText("1 of 4 pieces placed");
  expect(await read(page, "table")).toEqual(before);
  await undo.click();
  await expect(progress(page)).toHaveText("0 of 4 pieces placed");
  expect((await read(page, "table")).current?.history?.cursor).toBe(0);
});

test("retry saves each placement as a separate undo step", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Just play" }).click();
  await expect(
    page.getByRole("button", { name: "Top left piece" }),
  ).toBeVisible();
  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (value, key) {
      const request = put.call(this, value, key);
      if (key === "table") {
        IDBObjectStore.prototype.put = put;
        request.addEventListener("success", () => this.transaction.abort());
      }
      return request;
    };
  });
  await place(page, 0);
  expect((await read(page, "table")).current?.placed).toEqual([]);
  const undo = page.getByRole("button", { name: "Undo", exact: true });
  await expect(undo).toBeDisabled();

  await place(page, 1);
  expect((await read(page, "table")).current?.history?.cursor).toBe(2);
  await undo.click();
  await expect(progress(page)).toHaveText("1 of 4 pieces placed");
  await undo.click();
  await expect(progress(page)).toHaveText("0 of 4 pieces placed");
});
