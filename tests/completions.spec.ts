import { expandPreferenceFields, openHomeSettings } from "./home-settings";
import { expect, test, type Page } from "./layout-test";
import {
  completionHistory,
  completionTotals,
  decodeCompletions,
  type Completion,
} from "../src/completions";
import { seedSaveRecord } from "./save-fixtures";
import type { AttemptHistory } from "../src/attempt-history";
import type { TableAttempt } from "../src/guest-save";
import { hashText, seededEngineVersion } from "../src/seeded-cut";
import {
  chooseSetupSize,
  placeSeeded,
  playSetup,
  reshuffleFinishedPicture,
  showMore,
} from "./seeded-helpers";

const positions = ["Top left", "Top right", "Bottom left", "Bottom right"];
const progress = (page: Page) =>
  page.getByRole("status", { name: "Puzzle progress" });
const home = (page: Page) =>
  page
    .locator(".finish, .appearance-nav")
    .getByRole("button", { name: "Home", exact: true });
const finish = (page: Page) => page.locator(".finish");
const celebration = (page: Page) => page.locator(".finish.just-finished");
const nav = (page: Page, name: string) =>
  page.getByRole("navigation").getByRole("button", { name, exact: true });
const reward = (page: Page) => page.locator(".reward-stamp");
const dinoCard = (page: Page) =>
  page.locator(".reward-card, .album-slot").filter({ hasText: "Dino Valley" });
const dinoDetail = (page: Page) =>
  page.getByRole("dialog", { name: "Dino Valley" });
const chip = (page: Page, label: RegExp) =>
  page
    .getByRole("navigation", { name: "Jump to collection" })
    .getByRole("link", { name: label });

async function editPreferences(
  page: Page,
  edit: (dialog: ReturnType<Page["getByRole"]>) => Promise<void>,
) {
  // Preferences live in Home settings; return to the page the test was on.
  const current = page.locator('.appearance-nav [aria-current="page"]');
  const destination = await current.getAttribute("data-destination");
  const open = (index: string) =>
    page.locator(`.appearance-nav [data-destination="${index}"]`).click();
  if (destination !== "0") await open("0");
  await openHomeSettings(page);
  await page.getByRole("button", { name: "Player preferences" }).click();
  await expandPreferenceFields(page);
  const dialog = page.getByRole("dialog", { name: "Player preferences" });
  await edit(dialog);
  await dialog.getByRole("button", { name: "Save preferences" }).click();
  await expect(dialog).toBeHidden();
  if (destination !== "0") await open(destination!);
}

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
  await openHomeSettings(page);
  await page
    .locator(".home-settings")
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
  await expect(celebration(page)).toBeVisible();
  await expect(reward(page)).toContainText("New sticker");
  await expect(
    page.getByRole("status", { name: "New picture rewards" }),
  ).toHaveText("Dino Valley. New sticker.");
  await expect(reward(page)).toContainText("Next: Bronze at 24 pieces");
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
  const save = finish(page).locator(".download-finished-picture");
  await expect(save).toHaveAttribute("download", /dino/i);

  await home(page).click();
  await page.reload();
  await openGuestBoard(page);
  await expect(favourite).toHaveAttribute("aria-pressed", "true");
  await expect(celebration(page)).toHaveCount(0);
  await expect(reward(page)).toContainText("Sticker earned");
  expect(await read(page, "completions:table")).toEqual(initial);
  await reshuffleFinishedPicture(page);
  await expect(progress(page)).toHaveText("0 of 4 pieces placed");
  await page.getByRole("button", { name: "Top left piece" }).press("Enter");
  await page.getByRole("button", { name: "Bottom right space" }).press("Enter");
  await expect(progress(page)).toHaveText("0 of 4 pieces placed");
  await page.getByRole("button", { name: "Top left piece" }).press("Enter");
  await solve(page);

  await expect(reward(page)).toContainText("Sticker earned");
  await expect(reward(page)).not.toContainText("New sticker");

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

  await openHomeSettings(page);
  await page.getByRole("button", { name: "Keep Guest as a profile" }).click();
  const keep = page.getByRole("dialog", { name: "Keep Guest as a profile" });
  await keep.getByRole("textbox", { name: "Name" }).fill("Mia");
  await keep.getByRole("button", { name: "Keep Guest table" }).click();
  await expect(keep).toBeHidden();
  await nav(page, "Stickers").click();
  await dinoCard(page).click();
  await expect(dinoDetail(page)).toContainText(
    new Date(first.finishedAt!).toLocaleDateString(undefined, {
      day: "numeric",
      month: "short",
    }),
  );
  await dinoDetail(page).getByRole("button", { name: "Close" }).click();
  await chip(page, /^Space/).click();
  await expect(
    page.getByRole("heading", { name: "Space", exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Switch player, current player Mia" })
    .click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: /^Guest Play without a profile/ })
    .click();
  await nav(page, "Stickers").click();
  await expect(
    page.getByRole("heading", { name: "Dinosaurs", exact: true }),
  ).toBeVisible();
  await expect(page.getByText(/0 of 60 found/)).toBeVisible();
  await nav(page, "Home").click();
  await openHomeSettings(page);
  await page.getByRole("button", { name: "Player preferences" }).click();
  await expandPreferenceFields(page);
  const guestPreferences = page.getByRole("dialog", {
    name: "Player preferences",
  });
  await expect(
    guestPreferences.getByRole("checkbox", { name: "Show celebrations" }),
  ).toHaveCount(0);
  await guestPreferences.getByRole("button", { name: "Cancel" }).click();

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
  await expect(celebration(page)).toHaveCount(0);
  await expect(reward(page)).toHaveCount(0);
  expect(await read(page, "completions:table")).toBeUndefined();
  expect(await read(page, "table")).toEqual(baseline);

  await finish(page)
    .getByRole("button", { name: "Retry saving finish" })
    .click();
  await expect(
    finish(page).getByRole("heading", { name: "You did it!" }),
  ).toBeVisible();
  await expect(celebration(page)).toBeVisible();
  await expect(reward(page)).toContainText("New sticker");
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
  await expect(celebration(second)).toHaveCount(0);
  await expect(reward(second)).toHaveCount(0);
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
  await expect(celebration(second)).toHaveCount(0);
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
  await reshuffleFinishedPicture(page);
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
  await nav(page, "Stickers").click();
  await expect(page.getByText(/1 of 60 found/)).toBeVisible();
  await page
    .getByRole("button", { name: "Dino Valley sticker, found" })
    .click();
  await expect(dinoDetail(page).getByText(/Date unknown/)).toBeVisible();
});

test("an unreadable finish record survives ordinary saves and blocks a final save and Keep Guest", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Just play" }).click();
  const unreadable = { schema: 1, records: { broken: { pieces: 4 } } };
  await replaceHistory(page, unreadable);
  const roster = await read(page, "players");
  for (let index = 0; index < 3; index++) await place(page, index);
  expect((await read(page, "table")).current?.placed).toHaveLength(3);
  await place(page, 3);
  await expect(finish(page)).toContainText("finishes could not be read");
  expect(await read(page, "completions:table")).toEqual(unreadable);

  await page.reload();
  await openHomeSettings(page);
  await page.getByRole("button", { name: "Keep Guest as a profile" }).click();
  const keep = page.getByRole("dialog", { name: "Keep Guest as a profile" });
  await keep.getByRole("textbox", { name: "Name" }).fill("Mia");
  await keep.getByRole("button", { name: "Keep Guest table" }).click();
  await expect(keep).toContainText("finishes could not be read");
  expect(await read(page, "players")).toEqual(roster);
  expect(await read(page, "completions:table")).toEqual(unreadable);
  expect((await read(page, "table")).current?.placed).toHaveLength(3);
});

test("seeded finishes keep their cut inputs and partial placements contribute only their current count", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "See all 12 collections" }).click();
  await page
    .getByRole("navigation", { name: "Collections" })
    .getByRole("button", { name: /^Dinosaurs/ })
    .click();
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
    if (info.project.name === "tablet")
      await page.setViewportSize({ width: 1133, height: 654 });
    const nativeShare =
      appearance === "Playful" && info.project.name === "tablet";
    await page.addInitScript((enabled) => {
      Object.defineProperty(navigator, "canShare", {
        value: enabled ? () => true : undefined,
      });
      Object.defineProperty(navigator, "share", {
        value: enabled
          ? async ({ files }: ShareData) => {
              if (document.documentElement.dataset.rejectShare)
                throw new DOMException("Share failed", "NotAllowedError");
              const file = files?.[0];
              if (file) {
                const picture = await createImageBitmap(file);
                document.documentElement.dataset.sharedSize = `${picture.width}x${picture.height}`;
                picture.close();
              }
              document.documentElement.dataset.sharedPicture = file?.type;
              document.documentElement.dataset.shareCount = String(
                Number(document.documentElement.dataset.shareCount ?? 0) + 1,
              );
            }
          : undefined,
      });
    }, nativeShare);
    await page.goto("/");
    await openHomeSettings(page);
    await page.getByRole("button", { name: "Player preferences" }).click();
    await expandPreferenceFields(page);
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
    const goHome = home(page);
    const favourite = result.getByRole("button", {
      name: "Favourite Dino Valley",
    });
    const save = result.getByRole("button", { name: "Share picture" });
    const actions = result.locator(".finish-actions");
    await expect(actions.getByRole("button")).toHaveText(["Home", "", ""]);
    await expect(
      page.getByRole("navigation", { name: "Main navigation" }),
    ).toHaveCount(0);
    const viewport = page.viewportSize()!;
    const stage = (await result.boundingBox())!;
    expect(stage.x).toBe(0);
    expect(stage.width).toBe(viewport.width);
    expect(stage.height).toBeGreaterThanOrEqual(viewport.height);
    if (appearance === "Playful") {
      const portrait = viewport.height > viewport.width;
      await expect(result).toHaveCSS(
        "--sunburst-center",
        portrait ? "50% 32%" : "34% 50%",
      );
      await expect(result.locator(".preview")).toHaveCSS(
        "animation-name",
        "finish-picture",
      );
      expect(
        await result.evaluate(
          (node) => getComputedStyle(node, "::before").animationName,
        ),
      ).toBe("finish-burst");
      if (info.project.name === "tablet") {
        for (const [time, name] of [
          [170, "reveal-picture"],
          [670, "reveal-sunburst"],
          [980, "reveal-complete"],
        ] as const) {
          await result.evaluate((node, time) => {
            for (const motion of node.getAnimations({ subtree: true })) {
              if (
                motion instanceof CSSAnimation &&
                ["finish-picture", "finish-burst"].includes(
                  motion.animationName,
                )
              ) {
                motion.pause();
                motion.currentTime = time;
              }
            }
          }, time);
          const stage = await result.evaluate((node) => ({
            cardScale: Number(
              getComputedStyle(node.querySelector(".preview")!).scale,
            ),
            cardOpacity: Number(
              getComputedStyle(node.querySelector(".preview")!).opacity,
            ),
            rayRadius: parseFloat(
              getComputedStyle(node, "::before").clipPath.slice(
                "circle(".length,
              ),
            ),
          }));
          if (name === "reveal-picture") {
            expect(stage.cardScale).toBeLessThan(0.92);
            expect(stage.cardOpacity).toBeGreaterThanOrEqual(0.9);
            expect(stage.rayRadius).toBe(0);
          } else if (name === "reveal-sunburst") {
            expect(stage.cardScale).toBe(1);
            expect(stage.rayRadius).toBeGreaterThan(0);
            expect(stage.rayRadius).toBeLessThan(70);
          } else {
            expect(stage.rayRadius).toBe(115);
          }
          await page.screenshot({ path: info.outputPath(`${name}.png`) });
        }
        await result.evaluate((node) => {
          for (const motion of node.getAnimations({ subtree: true }))
            if (motion.playState === "paused") motion.finish();
        });
      }
    }
    await expect(actions.getByRole("link")).toHaveCount(0);
    await expect(
      result.getByRole("button", { name: /Switch player/ }),
    ).toHaveCount(0);
    await expect(result.locator(".save-note")).toBeHidden();
    const mascot = result.getByRole("img", { name: "Nubbin" });
    const heading = result.getByRole("heading", { level: 1 });
    await expect(heading).toBeFocused();
    await expect(heading).toHaveCSS("outline-style", "none");
    const [mascotBox, headingBox] = await Promise.all([
      mascot.boundingBox(),
      heading.boundingBox(),
    ]);
    expect(mascotBox!.x + mascotBox!.width).toBeLessThan(headingBox!.x);
    await expect(art).toBeVisible();
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    await page.screenshot({
      path: info.outputPath("regular.png"),
      fullPage: true,
      animations: "disabled",
    });
    await page.keyboard.press("Tab");
    await goHome.focus();
    await expect(goHome).toHaveCSS("outline-style", "none");
    await expect(goHome).toHaveCSS("background-color", "rgb(30, 36, 64)");
    if (appearance === "Playful")
      await page.screenshot({
        path: info.outputPath("keyboard-focus.png"),
        fullPage: true,
        animations: "disabled",
      });
    await save.focus();
    await expect(save).toHaveCSS("outline-style", "none");
    await expect(save).toHaveCSS("background-color", "rgb(30, 36, 64)");
    const scale = await page.evaluate(() => {
      const root = document.documentElement;
      const regular = parseFloat(getComputedStyle(root).fontSize);
      root.style.fontSize = "200%";
      return parseFloat(getComputedStyle(root).fontSize) / regular;
    });
    expect(scale).toBe(2);
    await expect(result).toBeVisible();
    if (
      appearance === "Playful" &&
      ["tablet", "desktop"].includes(info.project.name)
    ) {
      const [wideMascot, title] = await Promise.all([
        mascot.boundingBox(),
        heading.boundingBox(),
      ]);
      expect(wideMascot!.x + wideMascot!.width).toBeLessThan(title!.x);
    }
    const width = await page.evaluate(() => ({
      viewport: document.documentElement.clientWidth,
      content: document.documentElement.scrollWidth,
    }));
    expect(width.content).toBeLessThanOrEqual(width.viewport + 1);
    for (const action of [goHome, favourite, save]) {
      await action.scrollIntoViewIfNeeded();
      await expect(action).toBeInViewport();
    }
    await page.screenshot({
      path: info.outputPath("text-200.png"),
      fullPage: true,
      animations: "disabled",
    });
    if (appearance === "Classic" && info.project.name === "phone") {
      const title = "AfternoonBikeRideAcrossTheIsland";
      const previous = await heading.innerText();
      await heading.evaluate(
        (element, value) => (element.textContent = value),
        title,
      );
      expect(
        await heading.evaluate(
          (element) =>
            element.scrollWidth <= element.clientWidth + 1 &&
            element.getBoundingClientRect().right <=
              element.parentElement!.getBoundingClientRect().right + 1,
        ),
      ).toBe(true);
      await page.screenshot({
        path: info.outputPath("long-title-200.png"),
        fullPage: true,
      });
      await heading.evaluate(
        (element, value) => (element.textContent = value),
        previous,
      );
    }
    await favourite.click();
    await expect(favourite).toHaveAttribute("aria-pressed", "true");
    await page.evaluate(() =>
      document.documentElement.style.removeProperty("font-size"),
    );
    if (nativeShare) {
      await save.click();
      await expect(page.locator("html")).toHaveAttribute(
        "data-shared-picture",
        "image/png",
      );
      await expect(page.locator("html")).toHaveAttribute(
        "data-shared-size",
        "1200x900",
      );
      await expect(page.locator("html")).toHaveAttribute(
        "data-share-count",
        "1",
      );
      await page.evaluate(() => {
        document.documentElement.dataset.rejectShare = "true";
      });
      await save.click();
      const shareStatus = result.locator(".finish-share-status");
      await expect(shareStatus).toHaveText(
        "Could not share. Tap again to download the picture.",
      );
      await page.screenshot({
        path: info.outputPath("share-failed.png"),
        fullPage: true,
      });
      const [fallback] = await Promise.all([
        page.waitForEvent("download"),
        save.click(),
      ]);
      expect(fallback.suggestedFilename()).toMatch(/dino/i);
      await expect(shareStatus).toBeEmpty();
    } else if (info.project.name === "desktop") {
      const [download] = await Promise.all([
        page.waitForEvent("download"),
        save.click(),
      ]);
      expect(download.suggestedFilename()).toMatch(/dino/i);
      expect(await download.failure()).toBeNull();
    }
    await expect(result.getByRole("dialog")).toHaveCount(0);
    await goHome.click();
    await expect(result).toBeHidden();
    await openGuestBoard(page);
    await expect(result).toBeVisible();
    if (appearance === "Playful") {
      const burst = await result.evaluate((node) => {
        const style = getComputedStyle(node, "::before");
        return { image: style.backgroundImage, animation: style.animationName };
      });
      expect(burst.image).toMatch(/repeating-conic-gradient/);
      expect(burst.animation).toBe("none");
      await page.screenshot({
        path: info.outputPath("resumed.png"),
        fullPage: true,
      });
    }
    await reshuffleFinishedPicture(page);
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

test("reward books show the highest ring and its first qualifying finish across appearances", async ({
  page,
}, info) => {
  if (info.project.name === "tablet")
    await page.setViewportSize({ width: 1133, height: 654 });
  await page.goto("/");
  await page.getByRole("button", { name: "Just play" }).click();
  await solve(page);
  await home(page).click();
  await clear(page);
  const { records } = await read(page, "completions:table");
  const sizes = [
    ["5x4", 20, "Next: Bronze at 24 pieces"],
    ["6x4", 24, "Bronze ring"],
    ["16x12", 192, "Bronze ring"],
    ["20x15", 300, "Silver ring"],
    ["30x25", 750, "Silver ring"],
    ["40x25", 1000, "Gold ring"],
    ["60x50", 3000, "Gold ring"],
    ["80x50", 4000, "Glade ring"],
    ["6x4", 24, "Glade ring"],
    ["80x50", 4000, "Glade ring"],
  ] as const;
  // Exercise each cutoff with lightweight completion rows in save format.
  for (const [index, [grid, pieces, expected]] of sizes.entries()) {
    const attemptId = `replay-${index}`;
    records[attemptId] = {
      attemptId,
      artwork: "dino-valley-1",
      artworkVersion: "dino-valley-1",
      engineVersion: 2,
      grid,
      pieces,
      seed: 1234 + index,
      rules: { turning: false },
      finishedAt: new Date(2026, 1, index + 1, 12).getTime(),
    };
    await replaceHistory(page, { schema: 1, records });
    await page.reload();
    await nav(page, "Stickers").click();
    await dinoCard(page).click();
    await expect(dinoDetail(page)).toContainText(expected);
    await dinoDetail(page).getByRole("button", { name: "Close" }).click();
    await expect(page.getByText(/1 of 60 found/)).toBeVisible();
  }
  const first = Object.values(records)[0];
  const shortDate = (stamp: number) =>
    new Date(stamp).toLocaleDateString(undefined, {
      day: "numeric",
      month: "short",
    });
  const firstGlade = new Date(2026, 1, 8, 12);
  const gladeDetails = `Glade ring · 4,000 pieces on ${shortDate(firstGlade.getTime())}`;
  const expectGladeDetail = async () => {
    await dinoCard(page).click();
    await expect(dinoDetail(page)).toContainText(
      `Found ${shortDate(first.finishedAt!)}`,
    );
    await expect(dinoDetail(page)).toContainText(gladeDetails);
    await dinoDetail(page).getByRole("button", { name: "Close" }).click();
  };
  await expectGladeDetail();
  // Hiding an attempt from live history cannot move its first-earned sticker.
  await replaceHistory(page, {
    schema: 1,
    records: { ...records, [first.attemptId]: { ...first, awardOnly: true } },
  });
  await page.reload();
  await nav(page, "Stickers").click();
  await expectGladeDetail();
  const retiredId = "retired-artwork";
  const retiredSource = records["replay-3"];
  if (retiredSource?.engineVersion !== 2)
    throw new Error(
      "Expected a seeded finish for the retired artwork fixture.",
    );
  records.retired = {
    ...retiredSource,
    attemptId: "retired",
    artwork: retiredId,
    artworkVersion: retiredId,
    finishedAt: null,
  };
  await replaceHistory(page, { schema: 1, records });
  await page.reload();
  await nav(page, "Stickers").click();
  await expect(page.getByText(/1 of 60 found/)).toBeVisible();
  await chip(page, /^Unavailable pictures/).click();
  const retired = page
    .locator(".reward-card")
    .filter({ hasText: "Unavailable picture" });
  await expect(retired).toContainText("Date unknown");
  await expect(retired).toContainText("Silver ring");
  await expect(retired.getByRole("img")).toHaveCount(0);
  await page.locator(".album-jump").screenshot({
    path: info.outputPath("reward-picker-unavailable.png"),
  });
  await page.screenshot({
    path: info.outputPath("unavailable-pictures.png"),
    fullPage: true,
  });
  await editPreferences(page, async (dialog) => {
    await dialog.getByText("Adventure", { exact: true }).click();
  });
  await expect(page.getByRole("heading", { name: "Badges" })).toBeVisible();
  await expect(retired).toContainText("Silver ring");
  await chip(page, /^Dinosaurs/).click();
  await expectGladeDetail();
  await page.screenshot({
    path: info.outputPath("badge-book.png"),
    fullPage: true,
  });
  await page.evaluate(() => {
    document.documentElement.style.fontSize = "200%";
  });
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(
    (await page.evaluate(() => document.documentElement.clientWidth)) + 1,
  );
  await page.screenshot({
    path: info.outputPath("badge-book-200.png"),
    fullPage: true,
  });
  await chip(page, /^Unavailable pictures/).click();
  await page.locator(".album-jump").screenshot({
    path: info.outputPath("reward-picker-unavailable-200.png"),
  });
  await chip(page, /^Dinosaurs/).click();
  await editPreferences(page, async (dialog) => {
    await dialog.getByText("Classic", { exact: true }).click();
  });
  await expect(page.getByRole("heading", { name: "Profile" })).toBeVisible();
  await expect(dinoCard(page)).toContainText(
    `Glade ring · ${firstGlade.toLocaleDateString()}`,
  );
  await expect(dinoCard(page).locator("img")).toHaveCount(0);
  await page.screenshot({
    path: info.outputPath("classic-rewards.png"),
    fullPage: true,
  });
  expect((await read(page, "completions:table")).records).toEqual(records);
});

test("Guest rewards and celebrations stay enabled with legacy preferences and respect reduced motion", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Just play" })).toBeEnabled();
  await seedSaveRecord(page, "players", {
    schema: 1,
    active: null,
    profiles: [],
    guestLook: { appearance: "playful", rewards: false, celebrations: false },
  });
  await page.reload();
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.getByRole("button", { name: "Just play" }).click();
  await solve(page);
  await expect(reward(page)).toContainText("New sticker");
  await expect(celebration(page)).toBeVisible();
  await expect(finish(page).locator(".preview")).toHaveCSS(
    "animation-name",
    "none",
  );
  expect(
    await finish(page).evaluate(
      (node) => getComputedStyle(node, "::before").animationName,
    ),
  ).toBe("none");
  await expect(reward(page).locator(".picture-medal")).toHaveCSS(
    "animation-name",
    "none",
  );
});

test("finishing a larger Dino Valley replay upgrades its existing sticker", async ({
  page,
}) => {
  test.slow();
  await page.goto("/");
  await nav(page, "Stickers").click();
  await chip(page, /^Space/).click();
  await home(page).click();
  await page.getByRole("button", { name: "Just play" }).click();
  await solve(page);
  const first = Object.values(
    (await read(page, "completions:table")).records,
  )[0];

  await home(page).click();
  await nav(page, "Pictures").click();
  await page
    .getByRole("navigation", { name: "Collections" })
    .getByRole("button", { name: /^Dinosaurs/ })
    .click();
  await page
    .getByRole("button", { name: "See finished puzzle: Dino Valley" })
    .click();
  await page.getByRole("button", { name: "Change size" }).click();
  await chooseSetupSize(page, 24);
  await playSetup(page);
  for (let index = 0; index < 24; index++) {
    const first = page.locator("[data-piece]:visible").first();
    const piece = Number(await first.getAttribute("data-piece"));
    await placeSeeded(page, piece, 6, 4);
    await expect(progress(page)).toHaveText(`${index + 1} of 24 pieces placed`);
  }
  await expect(celebration(page)).toBeVisible();
  await expect(reward(page)).toContainText("Sticker earned");
  await expect(reward(page)).toContainText("New Bronze ring");
  await expect(reward(page)).toContainText("Next: Silver at 300 pieces");
  const history = Object.values(
    (await read(page, "completions:table")).records,
  );
  expect(history).toEqual([
    first,
    expect.objectContaining({ pieces: 24, artwork: first.artwork }),
  ]);
  await reward(page).getByRole("button", { name: "Sticker book" }).click();
  await expect(page.getByText(/1 of 60 found/)).toBeVisible();
  await expect(dinoCard(page)).toHaveAttribute("data-earned-now", "");
  await expect(dinoCard(page)).toContainText("New Bronze ring");
});

test("the sticker album fits, jumps, restores focus and shows distinct art and repeat progress", async ({
  page,
}, info) => {
  const tablet = info.project.name === "tablet";
  const viewports = {
    "tablet-portrait": { width: 744, height: 1010 },
    phone: { width: 390, height: 760 },
    desktop: { width: 1440, height: 900 },
  };
  const viewport = tablet
    ? { width: 1133, height: 606 }
    : viewports[info.project.name as keyof typeof viewports];
  if (viewport) await page.setViewportSize(viewport);
  await page.goto("/");
  await nav(page, "Stickers").click();
  await expect(page.getByText(/0 of 60 found/)).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Your sticker album is ready!" }),
  ).toBeVisible();
  await expect(page.locator(".album-empty")).toHaveCount(12);
  await expect(page.locator(".album-slot")).toHaveCount(0);
  if (info.project.name === "phone") {
    const secondCollection = page.locator(".album-empty").nth(1);
    await secondCollection.scrollIntoViewIfNeeded();
    await expect(secondCollection).toBeInViewport({ ratio: 0.99 });
    await expect(
      secondCollection.getByRole("button", { name: "Find one in Space" }),
    ).toBeInViewport({ ratio: 1 });
  }

  const capture = async (name: string) => {
    await page.evaluate(() => document.fonts.ready);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(
      (await page.evaluate(() => document.documentElement.clientWidth)) + 1,
    );
    if (viewport)
      await page.screenshot({
        path: info.outputPath(
          `album-${name}-${viewport.width}x${page.viewportSize()!.height}.png`,
        ),
      });
  };
  await capture("empty");
  const historySize = await page.evaluate(() => history.length);
  await chip(page, /^Space/).press("Enter");
  await expect(chip(page, /^Space/)).toHaveAttribute(
    "aria-current",
    "location",
  );
  await expect(
    page.getByRole("heading", { name: "Space", exact: true }),
  ).toBeFocused();
  await expect(page.locator(".album-jump")).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(() => history.length)).toBe(historySize);
  await page.getByRole("button", { name: "Find one in Space" }).click();
  await expect(page.locator("#collection-title")).toHaveText("Space");
  await expect(page.locator("#collection-title")).toBeFocused();

  const sizes = {
    "dino-valley-1": 300,
    "fern-creek-1": 24,
    "cliff-flight-1": 24,
    "moonlit-nest-1": 20,
    "river-giants-1": 24,
    "saturn-rings-1": 24,
    "earthrise-1": 20,
    "jupiter-1": 1000,
    "goldfish-garden-1": 24,
    "cat-and-goldfish-1": 20,
    "florida-jay-1": 24,
    "castle-on-a-crag-1": 24,
    "dragon-king-1": 4000,
    "clock-tower-1": 20,
    "japanese-wave-1": 300,
    "apple-basket-1": 24,
    "york-harbor-1": 24,
  };
  const rows = [
    ...Object.entries(sizes),
    ["dino-valley-1", 24],
    ["dino-valley-1", 20],
  ] as [string, number][];
  const gridFor = new Map([
    [20, "5x4"],
    [24, "6x4"],
    [300, "20x15"],
    [1000, "40x25"],
    [4000, "80x50"],
  ]);
  const records = Object.fromEntries(
    rows.map(([artwork, pieces], index) => {
      const attemptId = `album-${index}`;
      return [
        attemptId,
        {
          attemptId,
          artwork,
          artworkVersion: artwork,
          engineVersion: seededEngineVersion,
          grid: gridFor.get(pieces),
          pieces,
          seed: index + 1,
          rules: { turning: false },
          finishedAt: new Date(
            2026,
            11,
            6 + Math.floor(index / 7),
            12,
          ).getTime(),
        },
      ];
    }),
  );
  await replaceHistory(page, { schema: 1, records });
  await page.reload();
  await nav(page, "Stickers").click();
  await expect(page.getByText(/17 of 60 found/)).toBeVisible();
  await expect(page.getByText("Page complete!")).toBeVisible();
  await expect(page.getByText("Still hiding").first()).toBeVisible();
  const images = page.locator(".album-row .album-sticker img");
  await expect(images).toHaveCount(17);
  const sources = await images.evaluateAll((items) =>
    items.map((node) => (node as HTMLImageElement).src),
  );
  expect(new Set(sources).size).toBe(17);
  await expect
    .poll(() =>
      images.evaluateAll((items) =>
        items.every((node) => (node as HTMLImageElement).naturalWidth > 0),
      ),
    )
    .toBe(true);
  await capture("earned");
  if (tablet) {
    await page.setViewportSize({ width: 1133, height: 654 });
    await capture("earned");
    await page.setViewportSize({ width: 1133, height: 606 });
  }
  const dino = page.getByRole("button", {
    name: "Dino Valley sticker, Silver ring",
  });
  await dino.press("Enter");
  await expect(dinoDetail(page)).toBeVisible();
  await expect(
    dinoDetail(page).getByRole("button", { name: "Close" }),
  ).toBeFocused();
  await expect(dinoDetail(page)).toContainText("finished 3 times");
  await expect(dinoDetail(page)).toContainText("Next: Gold at 1,000 pieces");
  await expect(dinoDetail(page).locator(".album-got")).toHaveCount(2);
  await capture("detail");
  await dinoDetail(page).getByRole("button", { name: "Next sticker" }).click();
  await expect(page.getByRole("dialog", { name: "Fern Creek" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dino).toBeFocused();
  await chip(page, /^Storybook/).click();
  await expect(chip(page, /^Storybook/)).toHaveAttribute(
    "aria-current",
    "location",
  );
  await expect
    .poll(async () => {
      const active = (await chip(page, /^Storybook/).boundingBox())!;
      const bar = (await page
        .getByRole("navigation", { name: "Jump to collection" })
        .boundingBox())!;
      return active.x >= bar.x && active.x + active.width <= bar.x + bar.width;
    })
    .toBe(true);
  await capture("scrolled");
  await chip(page, /^Achievements/).click();
  await expect(
    page.getByRole("heading", { name: "Achievements", exact: true }),
  ).toBeFocused();
  await capture("achievements");
  await page.getByRole("button", { name: "See all 12" }).click();
  await expect(page.locator(".achievement-family").first()).toBeVisible();
  for (const name of ["Browse puzzles", "Player preferences"])
    await expect(page.getByRole("button", { name })).toHaveCount(0);
});

test("Classic records and pace use this player's saved finishes and follow analytics privacy", async ({
  page,
}, info) => {
  await page.goto("/");
  await openHomeSettings(page);
  await editPreferences(page, async (dialog) => {
    await dialog.getByText("Classic", { exact: true }).click();
  });
  await page.getByRole("button", { name: "Just play" }).click();
  await solve(page);

  const stored = await read(page, "completions:table");
  const actual = Object.values(stored.records)[0];
  const evidence = (minutes: number): NonNullable<Completion["activity"]> => ({
    fullyTimed: true,
    highestHelp: "Light",
    aids: ["Outlines"],
    sessions: [
      {
        startedAt: Date.UTC(2026, 11, 20, 12),
        activeMs: minutes * 30_000,
        days: { "2026-12-20": minutes * 30_000 },
      },
      {
        startedAt: Date.UTC(2026, 11, 23, 12),
        activeMs: minutes * 30_000,
        days: { "2026-12-23": minutes * 30_000 },
      },
    ],
  });
  const prior = {
    ...actual,
    attemptId: "prior",
    finishedAt: new Date(2026, 11, 19, 12).getTime(),
    activity: evidence(4),
  };
  const current = { ...actual, activity: evidence(2) };
  const records = { prior, [actual.attemptId]: current };
  await replaceHistory(page, { schema: 1, records });
  await replaceStorage(page, "completions:table:other-player", {
    schema: 1,
    records: { other: { ...prior, attemptId: "other", activity: evidence(1) } },
  });
  await home(page).click();
  await page.reload();
  await openGuestBoard(page);

  const metric = (name: string) =>
    finish(page)
      .locator(".finish-activity > div")
      .filter({
        has: page.locator("dt").getByText(name, { exact: true }),
      })
      .locator("dd");
  await expect(metric("Active time")).toHaveText("2 m");
  await expect(metric("Elapsed")).toHaveText("4 calendar days");
  await expect(metric("Sessions")).toHaveText("2");
  await expect(metric("Help")).toHaveText("Light · Outlines");
  await expect(metric("Pace")).toHaveText("2 pieces / min");
  const conditions = "4 pieces · 2 × 2 · Turning off · Light";
  const improvement = "2 m faster than 19 Dec 2026";
  await expect(metric("Picture record")).toContainText(improvement);
  await expect(metric("Picture record").locator("small")).toHaveText(
    `This picture · ${conditions}`,
  );
  await expect(metric("Comparable record")).toContainText(improvement);
  await expect(metric("Comparable record").locator("small")).toHaveText(
    `Any picture · ${conditions}`,
  );
  await page.screenshot({
    path: info.outputPath("classic-comparisons.png"),
    fullPage: true,
  });

  await page.evaluate(() => {
    document.documentElement.style.fontSize = "200%";
  });
  await expect(metric("Comparable record")).toBeVisible();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(
    (await page.evaluate(() => document.documentElement.clientWidth)) + 1,
  );
  await page.screenshot({
    path: info.outputPath("classic-comparisons-200.png"),
    fullPage: true,
  });
  await page.evaluate(() => {
    document.documentElement.style.fontSize = "";
  });

  await home(page).click();
  await openHomeSettings(page);
  await editPreferences(page, async (dialog) => {
    const field = dialog.getByRole("checkbox", {
      name: "Performance analytics",
    });
    await field.uncheck();
    await field.scrollIntoViewIfNeeded();
    await page.screenshot({ path: info.outputPath("performance-privacy.png") });
  });
  await page.reload();
  await openGuestBoard(page);
  await expect(metric("Pace")).toHaveCount(0);
  await expect(metric("Picture record")).toHaveCount(0);
  await expect(metric("Comparable record")).toHaveCount(0);
  await expect(metric("Active time")).toHaveText("2 m");
  await page.screenshot({
    path: info.outputPath("classic-analytics-off.png"),
    fullPage: true,
  });
  expect((await read(page, "completions:table")).records).toEqual(records);

  await finish(page)
    .getByRole("button", { name: "View picture rewards" })
    .click();
  await expect(
    page.locator(".reward-book").getByRole("heading", { level: 2 }),
  ).toHaveText("Dinosaurs");
  await expect(dinoCard(page)).toContainText("Earned:");
  await page.screenshot({
    path: info.outputPath("classic-reward-sheet.png"),
    fullPage: true,
  });

  await home(page).click();
  await openHomeSettings(page);
  await editPreferences(page, async (dialog) => {
    await dialog
      .getByRole("checkbox", { name: "Performance analytics" })
      .check();
  });
  await openGuestBoard(page);
  await expect(metric("Picture record")).toContainText(improvement);

  await replaceHistory(page, {
    schema: 1,
    records: { [actual.attemptId]: current },
  });
  await home(page).click();
  await page.reload();
  await openGuestBoard(page);
  await expect(metric("Picture record")).toContainText("First record");
  await expect(metric("Picture record").locator("small")).toHaveText(
    `This picture · ${conditions}`,
  );
  await expect(metric("Comparable record")).toContainText("First record");
  await expect(metric("Comparable record").locator("small")).toHaveText(
    `Any picture · ${conditions}`,
  );
  await page.screenshot({
    path: info.outputPath("classic-first-records.png"),
    fullPage: true,
  });
});

test("Journal filters legacy Workshop sizes and opens unfinished attempt details", async ({
  page,
}, info) => {
  test.skip(!["desktop", "tablet"].includes(info.project.name));
  await page.goto("/");
  await page.getByRole("button", { name: "Just play" }).click();
  await solve(page);
  const { records } = await read(page, "completions:table");
  const initial = Object.values(records)[0];
  const order = Array.from({ length: 1000 }, (_, index) => index);
  const attempt = {
    id: "legacy-workshop-active",
    artwork: initial.artwork,
    artworkVersion: initial.artwork,
    seed: 123,
    grid: "40x25",
    engineVersion: seededEngineVersion,
    order,
    placed: [],
    sound: false,
  };
  const checksum = hashText(
    JSON.stringify([
      attempt.id,
      attempt.artwork,
      attempt.grid,
      attempt.engineVersion,
      attempt.placed,
      order,
      attempt.artworkVersion,
      attempt.seed,
    ]),
  ).toString(16);
  await seedSaveRecord(page, "table", {
    ...(await read(page, "table")),
    current: { ...attempt, checksum },
    previous: null,
  });
  await replaceHistory(page, {
    schema: 1,
    records: {
      legacy: {
        ...initial,
        attemptId: "legacy",
        artworkVersion: attempt.artworkVersion,
        grid: attempt.grid,
        seed: attempt.seed,
        pieces: 1000,
        engineVersion: seededEngineVersion,
      },
    },
  });
  await page.reload();
  await nav(page, "Journal").click();
  const journal = page.locator(".journal");
  await journal.getByRole("button", { name: "History", exact: true }).click();
  await journal.getByLabel("Size", { exact: true }).selectOption("1000");
  await journal.getByRole("button", { name: /Dino Valley/ }).click();
  await expect(dinoDetail(page)).toContainText(
    "In progress · 0 of 1,000 pieces placed",
  );
  await page.screenshot({
    path: info.outputPath("legacy-workshop-journal.png"),
    scale: "css",
  });
});

test("Journal derives lifetime totals and keeps gallery replays separate", async ({
  page,
}, info) => {
  test.setTimeout(60_000);
  await page.goto("/");
  await page.getByRole("button", { name: "Just play" }).click();
  await solve(page);
  const { records } = await read(page, "completions:table");
  const initial = Object.values(records)[0];
  const activity = (
    minutes: number,
    fullyTimed = true,
  ): Completion["activity"] => ({
    fullyTimed,
    highestHelp: "Light",
    aids: ["Outlines"],
    sessions: [
      {
        startedAt: Date.UTC(2026, 4, 3, 12),
        activeMs: minutes * 60_000,
        days: { "2026-05-03": minutes * 60_000 },
      },
    ],
  });
  const prior = {
    ...initial,
    attemptId: "older",
    finishedAt: initial.finishedAt! - 172_800_000,
    activity: activity(5),
  };
  const current = { ...initial, activity: activity(3) };
  const other = {
    ...prior,
    artwork: "cosmic-cliffs-1",
    artworkVersion: "cosmic-cliffs-1",
    attemptId: "large",
    engineVersion: 2,
    grid: "6x4",
    pieces: 24,
    seed: 1,
    finishedAt: initial.finishedAt! - 86_400_000,
    activity: activity(2, false),
  };
  const missing = {
    ...prior,
    attemptId: "missing",
    artwork: "photo-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    activity: undefined,
  };
  const deleted = {
    ...missing,
    attemptId: "deleted",
    artwork: "photo-bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
    photoDeleted: true,
  };
  const fixture = {
    older: prior,
    [initial.attemptId]: current,
    large: other,
    missing,
    deleted,
    "retained-ring": {
      ...other,
      attemptId: "retained-ring",
      artwork: initial.artwork,
      artworkVersion: initial.artwork,
      awardOnly: true,
    },
  };
  await replaceHistory(page, {
    schema: 1,
    records: fixture,
    achievements: { awards: [], collections: [], removedPhotos: 3 },
  });
  await page.reload();
  await clear(page);
  const journal = page.locator(".journal");
  const open = async () => {
    await nav(page, "Journal").click();
  };
  const metric = (label: string) =>
    journal
      .locator(".journal-metrics div")
      .filter({ has: page.getByText(label, { exact: true }) })
      .locator("dd");

  await open();
  await expect(metric("Completed attempts")).toHaveText("5");
  await expect(metric("Unique pictures")).toHaveText("4");
  await expect(metric("Pieces placed")).toHaveText("40");
  await expect(metric("Active playtime")).toHaveText("10 m");
  await expect(metric("Largest completed")).toHaveText("24");
  await expect(metric("Average size")).toHaveText("8");
  await expect(metric("Photo puzzles created")).toHaveText("3");
  await expect(metric("Saved photo puzzles")).toHaveText("0");
  await expect(metric("Photo puzzles finished")).toHaveText("2");
  if (info.project.name === "tablet")
    await page.screenshot({
      path: info.outputPath("journal-ipad-overview.png"),
      fullPage: true,
    });

  await journal.getByRole("button", { name: "History", exact: true }).click();
  await journal.getByLabel("Records only").check();
  await expect(journal.getByRole("row")).toHaveCount(3);
  await journal.getByLabel("Records only").uncheck();
  await journal.getByLabel("Collection").selectOption("space");
  await expect(journal.getByRole("row")).toHaveCount(2);
  await expect(journal.getByText(/not fully timed/i)).toBeVisible();
  await journal.getByLabel("Collection").selectOption("");
  await journal.getByLabel("Size", { exact: true }).selectOption("4");
  await expect(journal.getByRole("row")).toHaveCount(5);
  await journal.getByLabel("Size", { exact: true }).selectOption("");
  await journal.getByLabel("Search titles").fill("dino");
  await expect(journal.getByRole("row")).toHaveCount(3);
  await journal
    .getByRole("button", { name: "Dino Valley", exact: false })
    .first()
    .click();
  const details = journal.getByRole("dialog", { name: "Dino Valley" });
  await expect(details).toContainText("2 finished · 0 in progress");
  await expect(details).toContainText("Light · Outlines");
  await details.getByRole("button", { name: "Close" }).click();
  await journal.getByLabel("Search titles").clear();
  await journal.getByRole("button", { name: "Gallery", exact: true }).click();
  const cards = journal.locator(".journal-gallery > li");
  await expect(cards).toHaveCount(2);
  await expect(cards.filter({ hasText: "Dino Valley" })).toContainText(
    "Bronze ring",
  );
  if (["phone", "compact-touch"].includes(info.project.name)) {
    for (const control of [
      journal.getByLabel("Records only"),
      journal.getByRole("button", { name: "Gallery", exact: true }),
      cards.last().getByRole("button"),
      journal.locator(".journal-text-finishes li").last(),
    ]) {
      await control.evaluate((node) =>
        node.scrollIntoView({ block: "center" }),
      );
      await expect
        .poll(
          () =>
            control.evaluate((node) => {
              const { top, bottom, left, width } = node.getBoundingClientRect();
              const y = (top + bottom) / 2;
              return (
                y >= 0 &&
                y < innerHeight &&
                node.contains(document.elementFromPoint(left + width / 2, y))
              );
            }),
          {
            message: `Journal content can receive input when scrolled into view: ${control}`,
          },
        )
        .toBe(true);
    }
    await journal
      .getByRole("heading", { name: "Puzzle Journal" })
      .scrollIntoViewIfNeeded();
  }
  if (info.project.name === "phone") {
    expect(
      await journal
        .locator(".journal-gallery")
        .evaluate(
          (node) =>
            getComputedStyle(node).gridTemplateColumns.split(" ").length,
        ),
    ).toBe(2);
    await expect(
      journal.getByRole("navigation", { name: "Journal sections" }),
    ).toBeVisible();
    await page.screenshot({
      path: info.outputPath("journal-phone-gallery.png"),
      fullPage: true,
    });
    expect(
      await journal.evaluate((node) => node.scrollWidth),
    ).toBeLessThanOrEqual(page.viewportSize()!.width);
  }
  await journal.getByLabel("Photos only").check();
  await expect(cards).toHaveCount(0);
  await expect(journal.locator(".journal-text-finishes")).toContainText(
    "Photo puzzle (deleted) · 4 pieces",
  );
  await expect(journal.locator(".journal-text-finishes")).toContainText(
    "Photo puzzle (unavailable) · 4 pieces",
  );
  await expect(
    journal.locator(".journal-results img, .journal-results [data-view]"),
  ).toHaveCount(0);
  await journal.getByLabel("Photos only").uncheck();

  await cards.first().getByRole("button", { name: "Dino Valley" }).click();
  const viewer = journal.getByRole("dialog", { name: "Completed artwork" });
  await expect(
    viewer.getByRole("link", { name: "Save image" }),
  ).toHaveAttribute("download", "dino-valley.svg");
  await expect(
    viewer.getByText("3 m · Light · Picture record · Comparable record", {
      exact: true,
    }),
  ).toBeVisible();
  if (info.project.name === "tablet")
    await page.screenshot({
      path: info.outputPath("journal-ipad-artwork.png"),
    });
  await viewer.getByRole("button", { name: "Hide details" }).click();
  await expect(viewer.getByRole("link", { name: "Save image" })).toBeHidden();
  await viewer
    .getByRole("button", { name: "Show details" })
    .press("ArrowRight");
  await expect(
    viewer.getByRole("img", { name: "Cosmic Cliffs" }),
  ).toBeVisible();
  await viewer.getByRole("button", { name: "Show details" }).click();
  await expect(
    viewer.getByText("2 m · Not fully timed · Light", { exact: true }),
  ).toBeVisible();
  await expect(
    viewer.getByRole("option", { name: "4 pieces", exact: true }),
  ).toHaveCount(0);
  await viewer.getByRole("button", { name: "Previous picture" }).click();
  await viewer.getByRole("button", { name: "Replay", exact: true }).click();
  await expect(progress(page)).toHaveText("0 of 4 pieces placed");
  const replay = (await read(page, "table")).current!;
  expect(replay.id).not.toBe(initial.attemptId);
  expect(Object.keys((await read(page, "completions:table")).records)).toEqual(
    Object.keys(fixture),
  );
  await placeSeeded(page, 0, 2, 2);
  await page.getByRole("button", { name: "Home", exact: true }).click();
  await open();
  await expect(metric("Pieces placed")).toHaveText("41");
  await home(page).click();
  await openGuestBoard(page);
  await showMore(page);
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(progress(page)).toHaveText("0 of 4 pieces placed");
  await page.getByRole("button", { name: "Home", exact: true }).click();
  await open();
  await expect(metric("Pieces placed")).toHaveText("40");
  await home(page).click();
  await clear(page);
  await nav(page, "Stickers").click();
  await editPreferences(page, async (dialog) => {
    await dialog
      .getByRole("checkbox", { name: "Performance analytics" })
      .uncheck();
  });
  await open();
  await expect(metric("Completed attempts")).toHaveText("5");
  await expect(metric("Pieces placed")).toHaveText("40");
  await expect(
    journal.getByRole("button", { name: "Records", exact: true }),
  ).toHaveCount(0);
  await journal.getByRole("button", { name: "History", exact: true }).click();
  await expect(journal.getByLabel("Records only")).toHaveCount(0);
  await expect(
    journal.getByText("Picture record", { exact: false }),
  ).toHaveCount(0);
});

test("finish shows picture rewards and keeps achievements in the Sticker book", async ({
  page,
}, info) => {
  await page.goto("/");
  await openHomeSettings(page);
  await editPreferences(page, async (dialog) => {
    await dialog.getByLabel("Table mode").selectOption("Studio");
    await dialog.getByRole("switch", { name: "High contrast" }).check();
  });
  await page.getByRole("button", { name: "Just play" }).click();
  const sizes = [
    "20x15",
    "15x10",
    "5x4",
    "3x2",
    "2x2",
    "2x2",
    "2x2",
    "2x2",
    "2x2",
  ];
  const otherPictures = [
    "fern-creek-1",
    "cliff-flight-1",
    "moonlit-nest-1",
    "river-giants-1",
  ];
  const records = Object.fromEntries(
    sizes.map((grid, index) => {
      const attemptId = `prior-${index}`;
      const [columns, rows] = grid.split("x").map(Number);
      return [
        attemptId,
        {
          attemptId,
          artwork: otherPictures[index % otherPictures.length],
          grid,
          pieces: columns * rows,
          engineVersion: seededEngineVersion,
          seed: 1,
          artworkVersion: "v1",
          finishedAt: index,
          rules: { turning: false },
        },
      ];
    }),
  );
  await replaceHistory(page, { schema: 1, records });
  const boardImage = page.locator(".board-image");
  await expect(boardImage).toHaveAttribute("data-ghost", "Faint");
  await expect(boardImage).toHaveAttribute("data-outlines", "true");
  await expect(page.locator(".board-reference")).toBeHidden();
  await page.locator(".picture-peek").dispatchEvent("click");
  await expect(page.locator(".board-reference")).toBeVisible();
  await page.locator(".picture-peek").dispatchEvent("click");
  await solve(page);
  const actual = Object.values(
    (await read(page, "completions:table")).records,
  ).find(({ attemptId }) => !attemptId.startsWith("prior-"));
  expect(actual?.activity?.highestHelp).toBe("Light");
  expect(actual?.activity?.aids).toEqual(["Outlines", "Faint ghost"]);
  const result = finish(page);
  const book = reward(page).getByRole("button", { name: "Sticker book" });
  await expect(book).toBeVisible();
  await expect(
    result.getByText(/Lifetime Pieces|View achievements|more achievement/i),
  ).toHaveCount(0);
  await expect(result.locator("[data-new-reward]")).toHaveText(["New sticker"]);
  await page.screenshot({
    path: info.outputPath("finish-sticker-book.png"),
    fullPage: true,
  });
  await book.click();
  await page.getByRole("button", { name: "See all 12" }).click();
  await expect(page.locator(".achievement-family")).toHaveCount(12);
  const lifetime = page
    .locator(".achievement-family")
    .filter({ hasText: "Lifetime Pieces" });
  await lifetime.locator("summary").click();
  await expect(
    lifetime.getByText(/Earned.*Dino Valley.*Attempt 1/),
  ).toBeVisible();
  await page.screenshot({ path: info.outputPath("achievement-catalogue.png") });
  await page.reload();
  await nav(page, "Stickers").click();
  await expect(page.locator(".achievement-family")).toHaveCount(12);
  await expect(page.getByRole("heading", { name: "Dinosaurs" })).toBeVisible();
});
