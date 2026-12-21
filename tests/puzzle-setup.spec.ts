import { expandPreferenceFields, openHomeSettings } from "./home-settings";
import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { writeFile } from "node:fs/promises";
import type { AttemptHistory } from "../src/attempt-history";
import type { AttemptLayout } from "../src/attempt-layout";
import { gridPresets } from "../src/puzzle-grids";
import { createCut, cutDigest } from "../src/seeded-cut";
import {
  chooseSetupSize,
  hideMore,
  placeSeeded,
  playSetup,
  showMore,
} from "./seeded-helpers";

const progress = (page: Page) =>
  page.getByRole("status", { name: "Puzzle progress" });
const board = (page: Page) =>
  page.getByRole("button", { name: "Puzzle board", exact: true });

async function openSetup(page: Page, title = "Fern Creek", action = "Play") {
  await page.goto("/");
  await page.getByRole("button", { name: "See all 12 collections" }).click();
  await page
    .getByRole("navigation", { name: "Collections" })
    .getByRole("button", {
      name: title === "Cosmic Cliffs" ? /^Space/ : /^Dinosaurs/,
    })
    .click();
  await page
    .getByRole("button", { name: `${action} ${title}`, exact: true })
    .click();
  await expect(page.getByRole("dialog", { name: title })).toBeVisible();
}

for (const height of [606, 654]) {
  test(`short iPad landscape keeps the selected size and start action in view at ${height}px`, async ({
    page,
  }, info) => {
    test.skip(info.project.name !== "tablet", "iPad landscape layout");
    await page.setViewportSize({ width: 1133, height });
    await openSetup(page, "Cosmic Cliffs");
    await playSetup(page);
    await expect(progress(page)).toHaveText("0 of 4 pieces placed");
    await openSetup(page, "Cosmic Cliffs", "Continue");

    const dialog = page.getByRole("dialog", { name: "Cosmic Cliffs" });
    const back = dialog.getByRole("button", { name: "Back", exact: true });
    const heading = dialog.getByRole("heading", { name: "Cosmic Cliffs" });
    const changeSize = dialog.getByRole("button", { name: "Change size" });
    const layout = async () => ({
      dialog: await dialog.boundingBox(),
      back: await back.boundingBox(),
      preview: await dialog.locator(".picture").boundingBox(),
    });
    await expect(heading).toBeFocused();
    await expect(heading).toHaveCSS("outline-style", "none");
    const credit = dialog.getByRole("link", {
      name: "NASA, ESA, CSA, and STScI",
    });
    await expect(credit).toBeInViewport({ ratio: 1 });
    const originalLayout = await layout();
    expect(originalLayout.dialog!.y).toBe(12);
    expect(originalLayout.dialog!.height).toBe(height - 24);
    await page.screenshot({
      path: info.outputPath("landscape-attempts.png"),
      scale: "css",
    });

    await changeSize.click();
    await expect(heading).toBeFocused();
    await expect(heading).toHaveCSS("outline-style", "none");
    expect(await layout()).toEqual(originalLayout);
    const more = dialog.getByRole("button", { name: "More options" });
    const fewer = dialog.getByRole("button", { name: "Fewer options" });
    const quick = dialog.getByRole("group", { name: "Quick sizes" });
    await expect(quick.getByRole("button")).toHaveText([
      /4\s*Like last time/,
      /6\s*3 × 2/,
      /12\s*4 × 3/,
    ]);
    await expect(quick.getByRole("button").first()).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await more.press("Enter");
    await expect(fewer).toBeFocused();
    await expect(
      dialog.getByRole("heading", { name: "More options" }),
    ).toBeVisible();
    const size = dialog.getByRole("button", {
      name: "48 pieces, 8 columns by 6 rows",
    });
    await size.press("Enter");
    await fewer.press("Enter");
    await expect(more).toBeFocused();
    await expect(quick.getByRole("button")).toHaveText([
      /12\s*4 × 3/,
      /24\s*6 × 4/,
      /48\s*8 × 6/,
    ]);
    await expect(
      quick.getByRole("button", { name: /^48 pieces,/ }),
    ).toHaveAttribute("aria-pressed", "true");
    const play = dialog.getByRole("button", { name: "Play 48 pieces" });
    await expect(play).toBeInViewport({ ratio: 1 });
    const playBounds = (await play.boundingBox())!;
    const moreBounds = (await more.boundingBox())!;
    expect(playBounds.y).toBeGreaterThan(moreBounds.y + moreBounds.height);
    expect(playBounds.y + playBounds.height).toBeCloseTo(
      originalLayout.dialog!.y + originalLayout.dialog!.height - 34,
      0,
    );
    expect(await layout()).toEqual(originalLayout);
    await page.screenshot({
      path: info.outputPath("landscape-quick-setup.png"),
      scale: "css",
    });

    await more.press("Enter");
    await expect(size).toHaveAttribute("aria-pressed", "true");
    expect(await layout()).toEqual(originalLayout);
    const start = dialog.getByRole("button", {
      name: "Play 48 pieces",
    });
    await expect(start).toBeInViewport({ ratio: 1 });
    await expect(credit).toBeInViewport({ ratio: 1 });
    expect(await start.boundingBox()).toEqual(playBounds);
    await expect(size).toBeInViewport({ ratio: 1 });
    const preview = await dialog.locator(".setup-preview").boundingBox();
    const title = await dialog
      .getByRole("heading", { name: "Cosmic Cliffs" })
      .boundingBox();
    expect(preview!.y + preview!.height).toBeLessThan(title!.y);
    await page.screenshot({
      path: info.outputPath("landscape-48-piece-setup.png"),
      scale: "css",
    });

    await expect(
      dialog.getByRole("checkbox", { name: /Turn pieces/ }),
    ).toBeInViewport({ ratio: 1 });
    const sizes = dialog.locator(".setup-all .size-choice");
    await expect(sizes).toHaveCount(20);
    for (const choice of await sizes.all()) {
      await expect(choice).toBeInViewport({ ratio: 1 });
    }
    expect(
      await dialog.evaluate((node) => {
        const picker = node.querySelector(".setup-choices")!;
        return {
          dialogFits: node.scrollHeight <= node.clientHeight,
          pickerFits: picker.scrollHeight <= picker.clientHeight,
          dialogScroll: node.scrollTop,
          pickerScroll: picker.scrollTop,
          pageScroll: window.scrollY,
        };
      }),
    ).toEqual({
      dialogFits: true,
      pickerFits: true,
      dialogScroll: 0,
      pickerScroll: 0,
      pageScroll: 0,
    });
    await fewer.press("Enter");
    expect(await layout()).toEqual(originalLayout);
    await back.click();
    await expect(changeSize).toBeVisible();
    expect(await layout()).toEqual(originalLayout);
    await changeSize.press("Enter");
    await expect(back).toBeFocused();
    await expect(back).toHaveCSS("outline-width", "3px");
    await page.keyboard.press("Escape");
    await expect(changeSize).toBeFocused();
    expect(await layout()).toEqual(originalLayout);
    await page.keyboard.press("Escape");
    const opener = page.getByRole("button", {
      name: "Continue Cosmic Cliffs",
      exact: true,
    });
    await expect(opener).toBeFocused();
    await opener.click();
    await changeSize.click();
    await more.press("Enter");
    await size.press("Enter");
    await start.click();
    await expect(progress(page)).toHaveText("0 of 48 pieces placed");
    await page
      .locator(".table")
      .getByRole("button", { name: "Home", exact: true })
      .click();
    const home = page.locator(".welcome");
    await expect(
      home.getByRole("heading", { name: "Cosmic Cliffs" }),
    ).toBeVisible();
    await expect(home.locator(".image-credit")).toHaveCount(0);
  });
}

async function tableRecord(page: Page) {
  return page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open("pieceglade");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    try {
      return await new Promise((resolve, reject) => {
        const request = db
          .transaction("guest")
          .objectStore("guest")
          .get("table");
        request.onerror = () => reject(request.error);
        request.onsuccess = () => resolve(request.result);
      });
    } finally {
      db.close();
    }
  }) as Promise<{
    schema: number;
    current: {
      id: string;
      grid: string;
      seed: number;
      artworkVersion: string;
      engineVersion: 2;
      placed: number[];
      order: number[];
      checksum: string;
      history?: AttemptHistory;
      layout?: AttemptLayout;
    };
  }>;
}

test("exact size picker fits each viewport and opens a 4,000-piece cut with a bounded tray", async ({
  page,
}, info) => {
  await openSetup(page);
  const dialog = page.getByRole("dialog");
  await page.evaluate(() => document.fonts.ready);
  if (
    info.project.name === "phone" ||
    info.project.name === "tablet-portrait"
  ) {
    const play = dialog.locator(".setup-play");
    await play.scrollIntoViewIfNeeded();
    const options = (await dialog
      .getByText("More options", { exact: true })
      .boundingBox())!;
    expect(options.y + options.height).toBeLessThan(
      (await play.boundingBox())!.y,
    );
  }
  await page.screenshot({
    path: info.outputPath("quick-setup.png"),
    scale: "css",
  });
  await dialog.getByText("More options", { exact: true }).click();
  await expect(dialog.locator(".setup-all [data-grid]")).toHaveCount(20);
  if (info.project.name === "desktop") {
    for (const grid of gridPresets) {
      await dialog.locator(`.setup-all [data-grid="${grid.id}"]`).click();
      await expect(dialog.getByRole("status")).toContainText(
        `${grid.columns} columns × ${grid.rows} rows`,
      );
    }
  } else {
    await dialog
      .getByRole("button", { name: "4,000 pieces, 80 columns by 50 rows" })
      .click();
  }
  await expect(dialog.getByRole("status")).toHaveText(
    /4,000 pieces · 80 columns × 50 rows · \d+ × \d+ px at preview fit/,
  );
  await page.screenshot({
    path: info.outputPath("exact-setup.png"),
    scale: "css",
  });
  await page.evaluate(() => {
    document.documentElement.style.fontSize = "200%";
  });
  expect(
    await dialog.evaluate((node) => node.scrollWidth <= node.clientWidth),
  ).toBe(true);
  await dialog
    .getByRole("button", { name: "4,000 pieces, 80 columns by 50 rows" })
    .scrollIntoViewIfNeeded();
  await page.screenshot({
    path: info.outputPath("exact-setup-200.png"),
    scale: "css",
  });
  await expect(
    dialog.getByRole("button", { name: "Play 4,000 pieces" }),
  ).toBeInViewport({ ratio: 1 });
  const previewDigest = await dialog
    .locator(".setup-preview canvas")
    .getAttribute("data-cut");
  await dialog.getByRole("button", { name: "Play 4,000 pieces" }).click();
  await expect(board(page)).toBeEnabled();
  await expect(progress(page)).toHaveText("0 of 4000 pieces placed");
  const record = await tableRecord(page);
  expect(record.schema).toBe(1);
  expect(record.current.order).toHaveLength(4_000);
  expect(new Set(record.current.order).size).toBe(4_000);
  expect(record.current).toMatchObject({
    artworkVersion: "fern-creek-1",
    grid: "80x50",
    engineVersion: 2,
  });
  const digest = cutDigest(createCut(gridPresets.at(-1)!, record.current));
  expect(digest).toBe(previewDigest);
  await expect(board(page)).toHaveAttribute("data-cut", digest);
  await expect(page.getByRole("group", { name: "Tray pages" })).toBeVisible();
  const loadedTiles = await page.locator("[data-piece]").count();
  expect(loadedTiles).toBeGreaterThan(0);
  expect(loadedTiles).toBeLessThanOrEqual(60);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  const layout = await page.locator(".seeded-table").evaluate((table) => {
    const bounds = (selector: string) =>
      table.querySelector(selector)!.getBoundingClientRect();
    const home = bounds(".home");
    const title = bounds("h1");
    const player = bounds(".table-player");
    const board = bounds(".seeded-board-frame");
    const shelf = bounds(".seeded-shelf");
    const button = table.querySelector(".current-player")!;
    const overlaps = (a: DOMRect, b: DOMRect) =>
      a.left < b.right &&
      a.right > b.left &&
      a.top < b.bottom &&
      a.bottom > b.top;
    const available = table.querySelector(".seeded-play-area")!.clientWidth;
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
    return {
      headerOverlaps: overlaps(home, title) || overlaps(player, title),
      playerClipped: button.scrollWidth > button.clientWidth,
      narrow: available <= 40 * rem,
      shelfBelowBoard: shelf.top >= board.bottom,
    };
  });
  expect(layout.headerOverlaps).toBe(false);
  expect(layout.playerClipped).toBe(false);
  if (layout.narrow) expect(layout.shelfBelowBoard).toBe(true);
  await page.screenshot({
    path: info.outputPath("workshop-200.png"),
    fullPage: true,
    scale: "css",
  });
  await page.reload();
  await page.getByRole("button", { name: "Continue Guest table" }).click();
  await expect(board(page)).toHaveAttribute("data-cut", digest);
  const restoredTiles = await page
    .locator("[data-piece]")
    .evaluateAll((buttons) =>
      buttons.map((button) => Number((button as HTMLElement).dataset.piece)),
    );
  expect(restoredTiles.length).toBeGreaterThan(0);
  expect(restoredTiles.length).toBeLessThanOrEqual(60);
  expect(restoredTiles).toEqual(
    record.current.order.slice(0, restoredTiles.length),
  );
});

test("tap and keyboard placement persist, finish and replay the same cut locally", async ({
  page,
  context,
  baseURL,
}, info) => {
  const requests: { url: string; method: string }[] = [];
  context.on("request", (request) =>
    requests.push({ url: request.url(), method: request.method() }),
  );
  await openSetup(page);
  await page
    .getByRole("button", { name: "6 pieces, 3 columns by 2 rows" })
    .click();
  await playSetup(page);
  await expect(board(page)).toBeEnabled();
  const original = (await tableRecord(page)).current;
  const digest = cutDigest(createCut(gridPresets[1], original));
  await page.locator('[data-piece="0"]').press("Enter");
  await board(page).press("ArrowRight");
  await board(page).press("Enter");
  await expect(progress(page)).toHaveText("0 of 6 pieces placed");
  await board(page).press("ArrowLeft");
  await board(page).press("Enter");
  await expect(progress(page)).toHaveText("1 of 6 pieces placed");
  await page.reload();
  await page.getByRole("button", { name: "Continue Guest table" }).click();
  await expect(board(page)).toHaveAttribute("data-cut", digest);
  await expect(progress(page)).toHaveText("1 of 6 pieces placed");
  await expect(page.locator('[data-piece="0"]')).toHaveCount(0);
  for (let piece = 1; piece < 6; piece++) await placeSeeded(page, piece, 3, 2);
  await expect(page.getByText("Fern Creek · all 6 pieces")).toBeVisible();
  await page.getByRole("button", { name: "Again", exact: true }).click();
  await expect(board(page)).toHaveAttribute("data-cut", digest);
  await expect(progress(page)).toHaveText("0 of 6 pieces placed");
  const replay = (await tableRecord(page)).current;
  expect(replay.id).not.toBe(original.id);
  expect(replay.seed).toBe(original.seed);
  expect(replay.order).not.toEqual(original.order);
  expect(
    requests.every(
      ({ url, method }) =>
        new URL(url).origin === new URL(baseURL!).origin && method === "GET",
    ),
  ).toBe(true);
  await writeFile(
    info.outputPath("picker-network.json"),
    JSON.stringify(requests, null, 2),
  );
});

test("a beginner can finish a turning puzzle with only the keyboard", async ({
  page,
  browserName,
}, info) => {
  const tab = browserName === "webkit" ? "Alt+Tab" : "Tab";
  await page.goto("/");
  await page
    .getByRole("button", { name: "See all 12 collections" })
    .press("Enter");
  await page
    .getByRole("navigation", { name: "Collections" })
    .getByRole("button", { name: /^Dinosaurs/ })
    .press("Enter");
  await page
    .getByRole("button", { name: "Play Fern Creek", exact: true })
    .press("Enter");
  await expect(page.getByRole("dialog", { name: "Fern Creek" })).toBeVisible();
  await page
    .getByRole("button", { name: "6 pieces, 3 columns by 2 rows" })
    .press("Enter");
  await page.getByText("More options", { exact: true }).press("Enter");
  const turning = page.getByRole("checkbox", { name: /Turn pieces/ });
  await turning.press("Space");
  await expect(turning).toBeChecked();
  await page.keyboard.press(tab);
  const start = page.getByRole("button", { name: "Play 6 pieces" });
  await expect(start).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(board(page)).toBeEnabled();
  const tray = page.locator(".seeded-shelf [data-piece]:visible");
  const toolbar = page.getByRole("region", { name: "Toolbar" });
  await toolbar.getByRole("button", { name: "Helpers", exact: true }).focus();
  for (const piece of await tray.all()) {
    await page.keyboard.press(tab);
    await expect(piece).toBeFocused();
  }
  await expect(page.getByRole("button", { name: "Mix up" })).toHaveCount(0);
  await page.keyboard.press(tab);
  await expect(board(page)).toBeFocused();
  await page.keyboard.press(`Shift+${tab}`);
  await expect(tray.last()).toBeFocused();
  for (let index = 1; index < (await tray.count()); index++)
    await page.keyboard.press("ArrowLeft");
  await expect(tray.first()).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(tray.nth(1)).toBeFocused();
  await page.keyboard.press(`Shift+${tab}`);
  await expect(tray.first()).toBeFocused();
  await expect(tray.first()).toHaveCSS("outline-width", "3px");
  await page.keyboard.press("Space");
  await expect(board(page)).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(tray.first()).toBeFocused();
  await expect(tray.first()).toHaveAttribute("aria-pressed", "false");
  const hinted = Number(await tray.first().getAttribute("data-piece"));
  await page.keyboard.press("h");
  await expect(tray.first()).toHaveAttribute("data-hint-target", "");
  await expect(page.locator(".board-hint")).toHaveText(
    `Try row ${Math.floor(hinted / 3) + 1}, column ${(hinted % 3) + 1}.`,
  );
  await expect(page.locator(".board-hint")).toHaveClass(/visually-hidden/);
  await page.keyboard.press("g");
  await expect(page.locator(".effective-help")).toContainText("Faint ghost");

  let row = 0;
  let col = 0;
  for (let placed = 0; placed < 6; placed++) {
    const first = tray.first();
    await expect(first).toBeFocused();
    const piece = Number(await first.getAttribute("data-piece"));
    const targetRow = Math.floor(piece / 3);
    const targetCol = piece % 3;
    const position = `Row ${targetRow + 1}, column ${targetCol + 1}`;
    const label = (degrees: number) => `${position} piece · ${degrees}°`;
    const degrees = Number(
      (await first.getAttribute("aria-label"))?.match(/(\d+)°/)?.[1],
    );
    expect([0, 90, 180, 270]).toContain(degrees);
    await page.keyboard.press(placed % 2 ? "Enter" : "Space");
    await expect(board(page)).toBeFocused();
    await expect(first).toHaveAttribute("aria-pressed", "true");
    if (placed === 0) {
      await page.keyboard.press("e");
      await expect(first).toHaveAccessibleName(label((degrees + 90) % 360));
      await expect(board(page)).toBeFocused();
      await page.keyboard.press("q");
      await expect(first).toHaveAccessibleName(label(degrees));
      await expect(board(page)).toBeFocused();
      await page.screenshot({
        path: info.outputPath("keyboard-board-focus.png"),
        scale: "css",
      });
    }
    for (let turn = degrees; turn > 0; turn -= 90) {
      await page.keyboard.press("q");
      await expect(first).toHaveAccessibleName(label(turn - 90));
      await expect(board(page)).toBeFocused();
    }
    while (row !== targetRow) {
      await page.keyboard.press(row < targetRow ? "ArrowDown" : "ArrowUp");
      row += Math.sign(targetRow - row);
    }
    while (col !== targetCol) {
      await page.keyboard.press(col < targetCol ? "ArrowRight" : "ArrowLeft");
      col += Math.sign(targetCol - col);
    }
    await expect(page.locator("#board-position")).toHaveText(position);
    await page.keyboard.press(placed % 2 ? "Space" : "Enter");
    if (placed < 5)
      await expect(progress(page)).toHaveText(
        `${placed + 1} of 6 pieces placed`,
      );
  }
  await expect(page.getByText("Fern Creek · all 6 pieces")).toBeVisible();
  await page.screenshot({
    path: info.outputPath("keyboard-completion.png"),
    scale: "css",
  });
});

test("golden schema 1 retains both v1 snapshots and replays the fixed cut", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "desktop", "Released schema fixture");
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Just play" })).toBeVisible();
  await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve) => {
      const request = indexedDB.open("pieceglade", 1);
      request.onsuccess = () => resolve(request.result);
    });
    const record = {
      id: "release-build-attempt",
      artwork: "dino-valley-1",
      engineVersion: 1,
      grid: "2x2",
      order: [2, 0, 3, 1],
    };
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction("guest", "readwrite");
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error);
      tx.objectStore("guest").put(
        {
          schema: 1,
          revision: 2,
          current: { ...record, placed: [0], checksum: "c4db1b0a" },
          previous: { ...record, placed: [], checksum: "55610586" },
        },
        "table",
      );
    });
    db.close();
  });
  await page.reload();
  await page.getByRole("button", { name: "Continue Guest table" }).click();
  await expect(progress(page)).toHaveText("1 of 4 pieces placed");
  await expect(page.locator("svg.board-image")).toBeVisible();
  await page.getByRole("button", { name: "Home", exact: true }).click();
  await page.getByRole("button", { name: "Use earlier Guest save" }).click();
  await page
    .getByRole("button", { name: "Use earlier save", exact: true })
    .click();
  await expect(progress(page)).toHaveText("0 of 4 pieces placed");
  const positions = ["Top left", "Top right", "Bottom left", "Bottom right"];
  for (const [index, position] of positions.entries()) {
    await page
      .getByRole("button", { name: `${position} piece` })
      .press("Enter");
    await page
      .getByRole("button", { name: `${position} space` })
      .press("Enter");
    await expect(progress(page)).toHaveText(`${index + 1} of 4 pieces placed`);
  }
  await page.getByRole("button", { name: "Again", exact: true }).click();
  await expect(page.locator("svg.board-image")).toBeVisible();
  expect((await tableRecord(page)).current.engineVersion).toBe(1);
});

test("a changed v2 seed invalidates the latest snapshot and recovers the same cut", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "desktop", "One IndexedDB corruption check");
  await openSetup(page);
  await playSetup(page);
  await expect(board(page)).toBeEnabled();
  const cut = await board(page).getAttribute("data-cut");
  await placeSeeded(page, 0);
  await expect(progress(page)).toHaveText("1 of 4 pieces placed");
  await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open("pieceglade", 1);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction("guest", "readwrite");
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error);
      const store = tx.objectStore("guest");
      const request = store.get("table");
      request.onsuccess = () => {
        const record = request.result;
        record.current.seed = (record.current.seed + 1) >>> 0;
        store.put(record, "table");
      };
    });
    db.close();
  });
  await page.reload();
  await expect(
    page.getByRole("status", { name: "Guest save status" }),
  ).toContainText(/latest save could not be read/i);
  await page.getByRole("button", { name: "Continue Guest table" }).click();
  await expect(board(page)).toHaveAttribute("data-cut", cut!);
  await expect(progress(page)).toHaveText("0 of 4 pieces placed");
});

test("iPad mini landscape Playroom fits its shared toolbar and large tray controls", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "tablet", "iPad mini Safari landscape");
  await page.setViewportSize({ width: 1133, height: 654 });
  await openSetup(page, "Dino Valley");
  await chooseSetupSize(page, 20);
  await playSetup(page);
  await expect(board(page)).toBeEnabled();
  const toolbar = page.getByRole("region", { name: "Toolbar" });
  const helper = (name: string) =>
    toolbar.getByRole("button", { name, exact: true });
  const more = helper("Helpers");
  await expect(helper("Undo").locator("svg")).toBeVisible();
  await expect(helper("Redo").locator("svg")).toBeVisible();
  await expect(helper("Home").locator("svg")).toBeVisible();
  await expect(helper("Peek")).toHaveCount(0);
  await expect(toolbar.locator(".table-progress")).toHaveText(
    "0 of 20 pieces placed",
  );
  await expect(page.locator(".seeded-shelf [data-piece]")).toHaveCount(12);
  const pager = page.getByRole("group", { name: "Tray pages" });
  const next = pager.getByRole("button", { name: "Next tray page" });
  const pagerPosition = (await pager.boundingBox())!.y;
  const tileGrid = page.locator(".seeded-shelf-pieces");
  const gridTracks = () =>
    tileGrid.evaluate((grid) => {
      const { gridTemplateColumns, gridTemplateRows } = getComputedStyle(grid);
      return [gridTemplateColumns, gridTemplateRows];
    });
  const tracks = await gridTracks();
  expect(tracks.map((track) => track.split(" ").length)).toEqual([3, 4]);
  expect((await next.boundingBox())!.width).toBeGreaterThanOrEqual(64);
  expect((await next.boundingBox())!.height).toBeGreaterThanOrEqual(60);
  await expect(pager).toBeInViewport({ ratio: 1 });
  const table = await board(page).boundingBox();
  const tray = await page.locator(".seeded-shelf").boundingBox();
  expect(tray!.x).toBeGreaterThan(table!.x + table!.width);
  expect(table!.width).toBeGreaterThan(500);
  await page.screenshot({
    path: info.outputPath("ipad-mini-playroom-20.png"),
    scale: "css",
  });
  await next.click();
  await expect(page.locator(".seeded-shelf [data-piece]")).toHaveCount(8);
  expect((await pager.boundingBox())!.y).toBeCloseTo(pagerPosition, 0);
  expect(await gridTracks()).toEqual(tracks);
  const canvas = board(page).locator("canvas");
  const pixels = await canvas.evaluate((element: HTMLCanvasElement) =>
    element.toDataURL(),
  );
  await helper("Hint").click();
  await expect(page.locator(".seeded-shelf [data-hint-target]")).toHaveCount(1);
  expect(
    await canvas.evaluate((element: HTMLCanvasElement) => element.toDataURL()),
  ).not.toBe(pixels);
  await expect(page.locator(".board-hint")).toHaveClass(/visually-hidden/);
  await page.screenshot({
    path: info.outputPath("ipad-mini-playroom-hint.png"),
    scale: "css",
  });
  await more.click();
  const helpers = page.getByRole("region", { name: "Helpers" });
  await expect(helpers).toBeVisible();
  await expect(helper("Work area").locator("svg")).toBeVisible();
  await expect(helpers.getByRole("button", { name: "Work area" })).toHaveCount(
    0,
  );
  await expect(page.locator("select[name=ghost]")).toHaveCount(0);
  await helpers.getByRole("button", { name: "Close Helpers" }).click();
  await expect(more).toBeFocused();
});

for (const [count, columns, rows, minLandscapeBoard, minPiece] of [
  [4, 2, 2, 480, 250],
  [6, 3, 2, 650, 120],
  [12, 4, 3, 570, 95],
]) {
  test(`small Playroom gives ${count} pieces a larger iPad board`, async ({
    page,
  }, info) => {
    test.skip(info.project.name !== "tablet", "iPad Playroom layout");
    await page.setViewportSize({ width: 1133, height: 654 });
    await openSetup(page, "Dino Valley");
    await chooseSetupSize(page, count);
    await playSetup(page);
    await expect(board(page)).toBeEnabled();
    const tiles = page.locator(".seeded-shelf [data-piece]");
    const geometry = () =>
      tiles.evaluateAll((buttons) => {
        const bounds = document
          .querySelector(".seeded-board")!
          .getBoundingClientRect();
        const pieces = buttons.map((button) =>
          button.querySelector("canvas")!.getBoundingClientRect(),
        );
        return {
          boardWidth: bounds.width,
          centre: Math.abs(bounds.left + bounds.width / 2 - innerWidth / 2),
          smallest: Math.min(...pieces.map((piece) => piece.width)),
          allInView: pieces.every(
            (piece) =>
              piece.left >= 0 &&
              piece.right <= innerWidth &&
              piece.top >= 0 &&
              piece.bottom <= innerHeight,
          ),
          noOverlap: pieces.every(
            (piece) =>
              piece.right <= bounds.left ||
              piece.left >= bounds.right ||
              piece.top >= bounds.bottom ||
              piece.bottom <= bounds.top,
          ),
          fixed: document.documentElement.scrollHeight <= innerHeight + 1,
        };
      });
    await expect(tiles).toHaveCount(count);
    const landscape = await geometry();
    expect(landscape.boardWidth).toBeGreaterThan(minLandscapeBoard);
    expect(landscape.smallest).toBeGreaterThan(minPiece);
    expect(landscape.centre).toBeLessThan(2);
    expect(landscape).toMatchObject({
      allInView: true,
      noOverlap: true,
      fixed: true,
    });
    await page.screenshot({
      path: info.outputPath(`small-playroom-${count}-landscape.png`),
      scale: "css",
    });

    const piece = Number(await tiles.first().getAttribute("data-piece"));
    await placeSeeded(page, piece, columns, rows);
    await expect(progress(page)).toHaveText(`1 of ${count} pieces placed`);
    await expect(tiles).toHaveCount(count - 1);
    expect((await geometry()).boardWidth).toBeCloseTo(landscape.boardWidth, 0);

    await page.setViewportSize({ width: 810, height: 1080 });
    await expect(page.locator(".seeded-playroom")).not.toHaveClass(
      /playroom-compact/,
    );
    await expect
      .poll(async () => (await geometry()).boardWidth)
      .toBeGreaterThan(490);
    expect(await geometry()).toMatchObject({
      allInView: true,
      noOverlap: true,
      fixed: true,
    });
    await expect(progress(page)).toHaveText(`1 of ${count} pieces placed`);
    await page.screenshot({
      path: info.outputPath(`small-playroom-${count}-portrait.png`),
      scale: "css",
    });
  });
}

async function startDino108(page: Page, hasTouch = false) {
  await openSetup(page, "Dino Valley");
  await page.getByText("More options", { exact: true }).click();
  await page
    .getByRole("button", { name: "108 pieces, 12 columns by 9 rows" })
    .click();
  const start = page.getByRole("button", { name: "Play 108 pieces" });
  if (hasTouch) await start.tap();
  else await start.click();
  await expect(board(page)).toBeEnabled();
}

test("Studio focuses the static puzzle title without drawing an outline", async ({
  page,
  hasTouch,
}, info) => {
  if (info.project.name === "tablet")
    await page.setViewportSize({ width: 1133, height: 654 });
  await startDino108(page, hasTouch);

  const title = page.getByRole("heading", { name: "Dino Valley", exact: true });
  await expect(title).toBeFocused();
  await expect(title).toHaveAttribute("tabindex", "-1");
  await expect(title).toHaveCSS("outline-style", "none");
  await page.screenshot({ path: info.outputPath("studio-title-on-entry.png") });

  await page.keyboard.press("Tab");
  await board(page).focus();
  await expect(board(page)).toBeFocused();
  await expect(board(page)).toHaveCSS("outline-style", "solid");
});

async function startMini108(page: Page, info: TestInfo) {
  test.skip(info.project.name !== "tablet", "iPad mini Safari landscape");
  await page.setViewportSize({ width: 1133, height: 654 });
  const touch = await page.evaluate(
    () => matchMedia("(pointer: coarse)").matches,
  );
  info.annotations.push({
    type: "pointer",
    description: touch ? "coarse" : "fine",
  });
  await startDino108(page);
  return touch;
}

test("Studio reference and Tools fit the table and preserve focus", async ({
  page,
  hasTouch,
}, info) => {
  test.skip(info.project.name === "compact-touch", "Covered by phone reflow");
  if (info.project.name === "tablet")
    await page.setViewportSize({ width: 1133, height: 654 });
  await startDino108(page, hasTouch);
  await page.evaluate(() => document.fonts.ready);
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  const reference = page.locator("#board-reference");
  const pictureToggle = button("Reference picture");
  const pictureClose = button("Close reference picture");
  const moreToggle = page.getByRole("button", { name: /^(More|Tools)$/ });
  const moreClose = page.getByRole("button", {
    name: /^(Close More|Close tools)$/,
  });
  const more = page.locator("#table-more");
  const capture = (name: string, fullPage = false) =>
    page.screenshot({ path: info.outputPath(name), scale: "css", fullPage });
  const checkWidth = async () =>
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(await page.evaluate(() => innerWidth));

  await expect(reference).toBeHidden();
  await pictureToggle.click();
  await expect(reference.locator("img")).toBeVisible();
  if (info.project.name !== "tablet") {
    await expect(reference).toHaveCSS("position", "relative");
    await checkWidth();
    await capture("studio-reference-in-flow.png", true);
    await pictureClose.click();
    await expect(pictureToggle).toBeFocused();
    return;
  }

  const layout = () =>
    page.evaluate(() => [
      window.scrollY,
      ...[".seeded-board-frame", ".seeded-shelf", ".table-status"].flatMap(
        (selector) => {
          const { x, y, width, height } = document
            .querySelector(selector)!
            .getBoundingClientRect();
          return [x, y, width, height];
        },
      ),
    ]);
  await expect(moreToggle).toBeInViewport({ ratio: 1 });
  const baseline = await layout();
  expect(baseline[0]).toBe(0);
  const steady = async (before: number[]) => {
    const after = await layout();
    after.forEach((value, index) =>
      expect(Math.abs(value - before[index])).toBeLessThanOrEqual(1),
    );
  };
  const anchored = async (mirrored: boolean) => {
    const trigger = (await moreToggle.boundingBox())!;
    const popup = (await more.boundingBox())!;
    expect(Math.abs(popup.y - (trigger.y + trigger.height) - 8)).toBeLessThan(
      1,
    );
    const tray = (await page
      .getByRole("region", { name: "Loose pieces" })
      .boundingBox())!;
    if (mirrored) expect(popup.x).toBeGreaterThanOrEqual(tray.x + tray.width);
    else expect(popup.x + popup.width).toBeLessThanOrEqual(tray.x);
    await expect(more).toBeInViewport({ ratio: 1 });
  };

  await expect(
    page.locator(".studio-tray-card #board-reference"),
  ).toBeVisible();
  const closeBox = (await pictureClose.boundingBox())!;
  expect(closeBox.width).toBe(56);
  expect(closeBox.height).toBe(56);
  expect(
    await reference.evaluate((element) => {
      const { x, y, width, height } = element.getBoundingClientRect();
      return Boolean(
        document
          .elementFromPoint(x + width / 2, y + height / 2)
          ?.closest(".seeded-board"),
      );
    }),
  ).toBe(false);
  await capture("01-landscape-reference.png");
  await pictureClose.click();
  await expect(pictureToggle).toBeFocused();
  await steady(baseline);

  await moreToggle.press("Enter");
  await expect(moreClose).toBeFocused();
  await anchored(false);
  const swatches = more
    .getByRole("group", { name: "Table colour" })
    .getByRole("button");
  expect(await swatches.count()).toBe(6);
  expect(
    await swatches.evaluateAll(
      (buttons) =>
        new Set(buttons.map((item) => item.getBoundingClientRect().top)).size,
    ),
  ).toBe(1);
  await capture("02-landscape-more-keyboard-focus.png");
  await page.keyboard.press("Tab");
  await expect(more.locator(":focus")).toBeVisible();
  await steady(baseline);
  await pictureToggle.click();
  await expect(reference).toBeVisible();
  const pictureBox = (await reference.boundingBox())!;
  expect(pictureBox.x).toBeGreaterThan((await board(page).boundingBox())!.x);
  await steady(baseline);
  await capture("03-landscape-both.png");
  await moreClose.press("Escape");
  await expect(more).toBeHidden();
  await expect(moreToggle).toBeFocused();
  await steady(baseline);

  await moreToggle.press("Enter");
  await button("Player preferences").click();
  await expandPreferenceFields(page);
  const settings = page.getByRole("dialog", { name: "Player preferences" });
  await settings
    .getByRole("checkbox", { name: "Mirror table controls" })
    .check();
  await settings.getByRole("button", { name: "Save preferences" }).click();
  await expect(settings).toBeHidden();
  await expect(page.locator(".studio-table")).toHaveAttribute(
    "data-table-mirrored",
    "",
  );
  await anchored(true);
  await expect(reference).toBeVisible();
  expect((await reference.boundingBox())!.x).toBeLessThan(
    (await board(page).boundingBox())!.x,
  );
  await capture("04-landscape-mirrored.png");
  const mirrored = await layout();
  await moreClose.press("Escape");
  await steady(mirrored);
  await pictureClose.click();
  await steady(mirrored);
  await pictureToggle.click();

  await page.evaluate(() => {
    document.documentElement.style.fontSize = "200%";
  });
  await expect(reference).toHaveCSS("position", "relative");
  await moreToggle.click();
  await expect(more).toHaveCSS("position", "static");
  await expect(moreClose).toBeVisible();
  await checkWidth();
  await capture("05-landscape-200-percent.png", true);
});

test("fitted Studio confirms committed saves briefly without moving the table", async ({
  page,
}, info) => {
  await page.clock.install();
  const touch = await startMini108(page, info);
  test.skip(!touch, "The fitted toolbar requires a coarse pointer");
  const control = (name: string) =>
    page.getByRole("button", { name, exact: true });
  const titleNote = page.locator(".studio-save-confirmation");
  const footerNote = page.locator(".table-status .save-note");
  const live = page.getByRole("status", { name: "Guest save status" });
  const status = page.locator(".table-status");
  const capture = (name: string) =>
    page.screenshot({
      path: info.outputPath(`studio-save-${name}.png`),
      scale: "css",
    });
  const boxes = () =>
    Promise.all([
      page.getByRole("heading", { name: "Dino Valley" }).boundingBox(),
      board(page).boundingBox(),
      page.getByRole("region", { name: "Loose pieces" }).boundingBox(),
      status.boundingBox(),
      control("Zoom board").boundingBox(),
    ]);
  const confirm = async () => {
    await expect(titleNote).toHaveText("Guest table saved.");
    await expect(titleNote).toBeVisible();
    await expect(live).toHaveText("Guest table saved.");
    await expect(footerNote).toBeHidden();
  };

  await confirm();
  await expect(page.locator("#board-reference")).toBeHidden();
  await page.evaluate(() => document.fonts.ready);
  const initial = await boxes();
  await capture("landscape-success");
  await page.clock.fastForward(3100);
  await expect(titleNote).toBeEmpty();
  expect(await boxes()).toEqual(initial);

  const piece = Number(
    await page
      .locator(".seeded-shelf [data-piece]")
      .first()
      .getAttribute("data-piece"),
  );
  await page.evaluate(async () => {
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open("pieceglade");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    // Keep the guest write queued behind a real IndexedDB transaction.
    const transaction = database.transaction("guest", "readwrite");
    const store = transaction.objectStore("guest");
    let held = true;
    document.addEventListener(
      "release-studio-write",
      () => {
        held = false;
      },
      { once: true },
    );
    transaction.oncomplete = () => database.close();
    const keepOpen = () => {
      if (held) store.get("table").onsuccess = keepOpen;
    };
    keepOpen();
  });
  try {
    await placeSeeded(page, piece, 12, 9);
    await expect(live).toHaveText("Saving Guest table…");
    expect(await boxes()).toEqual(initial);
    await page.clock.fastForward(3100);
    await expect(titleNote).toBeEmpty();
  } finally {
    await page.evaluate(() =>
      document.dispatchEvent(new Event("release-studio-write")),
    );
  }
  await confirm();
  expect((await tableRecord(page)).current.placed).toContain(piece);

  await page.clock.fastForward(2000);
  await control("Undo").click();
  await confirm();
  expect((await tableRecord(page)).current.placed).toEqual([]);
  await page.clock.fastForward(1100);
  await confirm();
  await page.clock.fastForward(2000);
  await expect(titleNote).toBeEmpty();

  await control("Redo").click();
  await confirm();
  expect((await tableRecord(page)).current.placed).toContain(piece);
  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    let fail = true;
    IDBObjectStore.prototype.put = function (value, key) {
      if (key === "table" && fail) {
        fail = false;
        throw new DOMException(
          "Test storage write failure",
          "QuotaExceededError",
        );
      }
      return put.call(this, value, key);
    };
  });
  await control("Undo").click();
  await expect(titleNote).toBeEmpty();
  await expect(footerNote).toBeVisible();
  await expect(live).toContainText("Couldn’t save the history change.");
  expect((await tableRecord(page)).current.placed).toContain(piece);
  await page.clock.fastForward(3100);
  await expect(footerNote).toHaveText(
    "Couldn’t save the history change. Your saved table is still available.",
  );
  await expect(footerNote).toBeInViewport({ ratio: 1 });
  expect(
    await footerNote.evaluate((note) => note.scrollHeight <= note.clientHeight),
  ).toBe(true);
  await capture("landscape-error");
  expect(await boxes()).toEqual(initial);
  await expect(control("Undo")).toBeInViewport({ ratio: 1 });
  await control("Tools").click();
  await control("Reference picture").click();
  expect(await boxes()).toEqual(initial);
  await control("Undo").click();
  await confirm();
  await expect(control("Tools")).toHaveAttribute("aria-expanded", "true");
  await expect(control("Reference picture")).toHaveAttribute(
    "aria-expanded",
    "true",
  );
  expect(await boxes()).toEqual(initial);
  await capture("landscape-retry-with-overlays");
  await control("Close reference picture").click();
  await control("Player preferences").click();
  await expandPreferenceFields(page);
  const preferences = page.getByRole("dialog", { name: "Player preferences" });
  await preferences
    .getByRole("checkbox", { name: "Mirror table controls" })
    .check();
  await preferences.getByRole("button", { name: "Save preferences" }).click();
  await expect(page.locator(".studio-table")).toHaveAttribute(
    "data-table-mirrored",
    "",
  );
  await control("Close tools").click();
  await control("Redo").click();
  await confirm();
  await expect(titleNote).toHaveCSS("text-align", "right");
  await capture("landscape-mirrored");

  await control("Home").click();
  await control("Continue Guest table").click();
  await expect(board(page)).toBeEnabled();
  await expect(titleNote).toBeEmpty();
  await expect(footerNote).toBeHidden();
  await capture("landscape-resume");
});

test("Studio keeps footer save feedback outside the fitted toolbar", async ({
  page,
}, info) => {
  test.skip(
    !["tablet", "tablet-portrait", "phone", "desktop"].includes(
      info.project.name,
    ),
  );
  if (info.project.name === "tablet") {
    await page.setViewportSize({ width: 1133, height: 654 });
    await page.addInitScript(() => {
      document.addEventListener("DOMContentLoaded", () => {
        document.documentElement.style.fontSize = "200%";
      });
    });
  }
  await startDino108(page);
  await expect(page.locator(".studio-save-confirmation")).toBeHidden();
  await expect(page.locator(".studio-table .save-note")).toHaveText(
    "Guest table saved.",
  );
  await expect(page.locator(".studio-table .save-note")).toBeVisible();
  await page.screenshot({
    path: info.outputPath("studio-save-reflow.png"),
    fullPage: true,
    scale: "css",
  });
});

test("Studio board zoom stops at the current viewport Fit", async ({
  page,
}, info) => {
  await startMini108(page, info);
  const control = (name: string) =>
    page.getByRole("button", { name, exact: true });
  const zoom = page.locator("[data-zoom-value=boardZoom]");
  const layer = page.locator(".board-layer");
  const fit = "matrix(1, 0, 0, 1, 0, 0)";
  const capture = (name: string) =>
    page.screenshot({ path: info.outputPath(name), scale: "css" });
  const fitted = async () => {
    await expect(zoom).toHaveText("100%");
    await expect(layer).toHaveCSS("transform", fit);
    await expect(board(page)).toBeEnabled();
  };
  await expect(page.locator("#board-reference")).toBeHidden();
  await showMore(page);
  await control("Zoom out tray").click();
  await hideMore(page);
  await control("Zoom board").click();
  await expect(zoom).toHaveText("125%");
  await expect(board(page)).toBeEnabled();
  await capture("studio-108-zoomed.png");
  await control("Zoom out board").click();
  await expect(control("Zoom out board")).toBeHidden();
  await fitted();
  await expect(page.locator("[data-zoom-value=trayZoom]")).toHaveText("75%");
  await capture("studio-108-zoom-out-limit.png");

  await control("Zoom board").click();
  await control("Fit board").click();
  await fitted();
  await control("Restore view").click();
  await expect(zoom).toHaveText("125%");
  await expect(board(page)).toBeEnabled();
  const box = (await board(page).boundingBox())!;
  await board(page).dispatchEvent("wheel", {
    deltaY: 160,
    clientX: box.x + box.width / 4,
    clientY: box.y + box.height / 4,
    bubbles: true,
    cancelable: true,
  });
  await fitted();
  await showMore(page);
  await control("Navigator").click();
  await hideMore(page);
  await expect(page.getByRole("region", { name: "Navigator" })).toBeVisible();
  await expect(board(page)).toBeEnabled();
  const marker = (await page.locator(".navigator-viewport").boundingBox())!;
  const map = (await page.locator(".navigator-map").boundingBox())!;
  expect(marker.width / marker.height).toBeCloseTo(4 / 3);
  expect(
    Math.abs(marker.x + marker.width / 2 - (map.x + map.width / 2)),
  ).toBeLessThan(1);
  expect(
    Math.abs(marker.y + marker.height / 2 - (map.y + map.height / 2)),
  ).toBeLessThan(1);
  await capture("studio-108-fit-navigator.png");
  await control("Collapse navigator").click();

  await page.setViewportSize({ width: 654, height: 1133 });
  await board(page).press("+");
  await expect(zoom).toHaveText("110%");
  await board(page).press("-");
  await fitted();
  await capture("studio-108-fit-portrait.png");
  const piece = Number(
    await page
      .locator(".seeded-shelf [data-piece]")
      .first()
      .getAttribute("data-piece"),
  );
  await placeSeeded(page, piece, 12, 9);
  await expect(progress(page)).toHaveText("1 of 108 pieces placed");
  await expect(board(page)).toBeEnabled();

  // Camera preferences are outside the snapshot checksum, so this models a legacy save.
  await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open("pieceglade");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction("guest", "readwrite");
        const store = tx.objectStore("guest");
        const request = store.get("table");
        request.onsuccess = () => {
          const record = request.result;
          Object.assign(record.current.studio, {
            boardZoom: 75,
            x: 0.2,
            y: -0.1,
            fit: true,
          });
          store.put(record, "table");
        };
        tx.oncomplete = () => resolve();
        tx.onabort = () => reject(tx.error);
      });
    } finally {
      db.close();
    }
  });
  await page.reload();
  await control("Continue Guest table").click();
  await control("Restore view").click();
  await fitted();
  await expect(progress(page)).toHaveText("1 of 108 pieces placed");
  await expect(page.locator("[data-zoom-value=trayZoom]")).toHaveText("75%");
});

/** Touch tablets fit play without scrolling; tools open and close behind More. */
async function checkFittedTools(page: Page, touch: boolean) {
  const next = page.getByRole("button", { name: "Next tray page" });
  const paged = (await next.count()) > 0;
  if (paged) await expect(next).toBeInViewport();
  const studio = (await page.locator(".studio-table").count()) > 0;
  await expect(page.getByRole("button", { name: "Mix up" })).toHaveCount(0);
  if (!touch) return;
  expect(
    await page.evaluate(
      () => document.documentElement.scrollHeight <= innerHeight + 1,
    ),
  ).toBe(true);
  const more = page.getByRole("button", { name: /^(More|Tools)$/ });
  const tool = page.getByRole("button", { name: "Table sound" });
  await expect(more).toBeInViewport();
  await expect(more).toHaveAttribute("aria-expanded", "false");
  await expect(tool).toBeHidden();
  // Play controls stay in view; settings wait behind More.
  await expect(page.getByRole("button", { name: "Undo" })).toBeInViewport();
  if (studio && !(await page.locator(".studio-fitted").count()))
    await expect(
      page.getByRole("button", { name: "Work area" }),
    ).toBeInViewport();
  await more.click();
  await expect(page.getByRole("button", { name: "Work area" })).toBeVisible();
  await expect(tool).toBeVisible();
  // More opens as a bounded panel; the table itself never scrolls.
  const panel = page.getByRole("region", {
    name: /^(More table tools|Table tools)$/,
  });
  if (studio) {
    const tray = page.getByRole("region", { name: "Loose pieces" });
    const before = await tray.boundingBox();
    await panel
      .getByRole("button", { name: "Table sound" })
      .scrollIntoViewIfNeeded();
    await expect(
      panel.getByRole("button", { name: "Table sound" }),
    ).toBeInViewport();
    expect(await tray.boundingBox()).toEqual(before);
  }
  const box = (await panel.boundingBox())!;
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.y + box.height).toBeLessThanOrEqual(654);
  expect(await page.evaluate(() => scrollY)).toBe(0);
  await expect(more).toBeInViewport();
  await page
    .getByRole("button", { name: /^(Close More|Close tools)$/ })
    .click();
  await expect(more).toHaveAttribute("aria-expanded", "false");
  await expect(more).toBeFocused();
  await expect(tool).toBeHidden();
  await more.press("Enter");
  await expect(tool).toBeVisible();
  await more.press("Escape");
  await expect(tool).toBeHidden();
  await more.press("Enter");
  await tool.focus();
  await page.keyboard.press("Escape");
  await expect(more).toBeFocused();
  await expect(tool).toBeHidden();
  if (paged && (await next.isEnabled())) {
    await next.click();
    await expect(
      page.getByRole("button", { name: "Previous tray page" }),
    ).toBeEnabled();
  }
}

async function checkStudioWorkArea(page: Page, info: TestInfo, layout: string) {
  const status = page.locator(".table-status");
  const toggle = page.getByRole("button", { name: "Work area" });
  const toggleWork = async () => {
    await toggle.click();
    await expect(toggle).toBeFocused();
  };
  const work = page.getByRole("button", { name: "Work surface" });
  const tray = page.getByRole("region", { name: "Loose pieces" });
  const picker = page.getByRole("combobox", { name: "Piece in work area" });

  async function capture(state: string) {
    const footer = await status.boundingBox();
    const puzzle = await board(page).boundingBox();
    const surface = await page.locator(".work-surface").boundingBox();
    const viewport = await page.evaluate(() => ({
      height: innerHeight,
      scrollHeight: document.documentElement.scrollHeight,
      scrollY,
    }));
    await page.screenshot({
      path: info.outputPath(`studio-work-${layout}-${state}.png`),
      scale: "css",
    });
    return { footer, puzzle, surface, viewport };
  }

  const before = await capture("before");
  await toggleWork();
  await expect(board(page)).toBeInViewport({ ratio: 1 });
  await expect(work).toBeInViewport({ ratio: 1 });
  const open = await capture("open");
  await expect(
    page.getByRole("button", { name: /^(Zoom board|Restore view)$/ }),
  ).toBeInViewport({ ratio: 1 });
  await expect(status.locator(".connected-count")).toHaveCSS(
    "clip-path",
    "inset(50%)",
  );
  await expect(
    page.getByText("Drag pieces here to work on them."),
  ).toBeVisible();
  expect(open.surface!.width).toBeCloseTo(241, -1);
  expect(open.surface!.height).toBeGreaterThan(400);
  expect(open.puzzle!.width).toBeGreaterThan(450);
  const occupied = [];
  for (const [index, fraction] of [0.2, 0.5, 0.8].entries()) {
    const piece = tray.locator("[data-piece]:visible").first();
    await piece.dragTo(work, {
      targetPosition: {
        x: open.surface!.width * fraction,
        y: open.surface!.height * fraction,
      },
    });
    await expect(picker.locator("option")).toHaveCount(index + 2);
    await expect(picker.locator("..")).toHaveCSS("clip-path", "inset(50%)");
    occupied.push(await capture(`occupied-${index + 1}`));
  }
  await work.press("Tab");
  await expect(picker).toBeFocused();
  await expect(picker).toBeInViewport({ ratio: 1 });
  await picker.selectOption({ index: 1 });
  expect((await picker.boundingBox())!.y).toBeGreaterThanOrEqual(
    open.surface!.y + open.surface!.height,
  );
  await capture("picker");
  const selected = Number(await picker.inputValue());
  const position = async () =>
    (await tableRecord(page)).current.layout?.groups.find(({ members }) =>
      members.includes(selected),
    )?.position;
  const original = await position();
  expect(original).toBeDefined();
  await work.press("ArrowRight");
  await expect(page.locator("#work-position")).toHaveText(/Work area position/);
  await work.press("Enter");
  await expect.poll(position).not.toEqual(original);
  await expect(picker.locator("option")).toHaveCount(4);
  await capture("keyboard-move");
  await board(page).press("ArrowRight");
  await expect(page.locator("#board-position")).not.toBeEmpty();
  await toggleWork();
  await expect(work).toBeHidden();
  const closed = await capture("closed");

  await writeFile(
    info.outputPath(`studio-work-${layout}.json`),
    JSON.stringify({ before, open, occupied, closed }, null, 2),
  );
  for (const state of [open, ...occupied, closed]) {
    expect.soft(state.footer).toEqual(before.footer);
    expect.soft(state.viewport.scrollHeight).toBe(state.viewport.height);
    expect.soft(state.viewport.scrollY).toBe(0);
  }
  for (const state of occupied) {
    expect(state.surface).toEqual(open.surface);
    expect(state.puzzle).toEqual(open.puzzle);
  }
  for (const box of [open.puzzle!, open.surface!]) {
    expect(box.y + box.height).toBeLessThanOrEqual(open.footer!.y);
  }
  const [left, right] = [open.puzzle!, open.surface!].sort((a, b) => a.x - b.x);
  expect(left.x + left.width).toBeLessThanOrEqual(right.x);

  const grip = tray.getByRole("separator", { name: "Resize tray" });
  async function setTrayWidth(width: string) {
    await grip.press(width === "48" ? "End" : "Home");
    if (width === "28") await grip.press("Shift+ArrowUp");
    await expect(grip).toHaveAttribute("aria-valuenow", width);
    await expect(grip).toBeFocused();
  }
  const widths = [];
  for (const width of ["24", "48"]) {
    await setTrayWidth(width);
    widths.push({
      width,
      closed: await board(page).boundingBox(),
      footer: await status.boundingBox(),
    });
    const footer = await status.boundingBox();
    const height = await page.evaluate(
      () => document.documentElement.scrollHeight,
    );
    await toggleWork();
    for (const target of [board(page), work, tray.locator(".shelf-viewport")])
      await expect(target).toBeInViewport({ ratio: 1 });
    expect(await status.boundingBox()).toEqual(footer);
    expect(
      await page.evaluate(() => document.documentElement.scrollHeight),
    ).toBe(height);
    await page.screenshot({
      path: info.outputPath(`studio-work-${layout}-tray-${width}.png`),
      scale: "css",
    });
    await toggleWork();
  }
  await writeFile(
    info.outputPath(`studio-tray-widths-${layout}.json`),
    JSON.stringify(widths),
  );
  await setTrayWidth("28");
}

test("iPad mini landscape Studio 108 fits play and keeps settings behind Tools", async ({
  page,
}, info) => {
  // The regular and mirrored runs each exercise multiple tray widths and captures.
  test.setTimeout(45_000);
  const touch = await startMini108(page, info);
  await expect(page.locator(".studio-table")).toBeAttached();
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({
    path: info.outputPath("ipad-mini-studio-108.png"),
    scale: "css",
  });
  if (touch) {
    const tray = page.getByRole("region", { name: "Loose pieces" });
    const pieces = tray.locator("[data-piece]");
    const viewport = tray.locator(".shelf-viewport");
    const next = tray.getByRole("button", { name: "Next tray page" });
    const previous = tray.getByRole("button", { name: "Previous tray page" });
    const grip = tray.getByRole("separator", { name: "Resize tray" });
    const pager = tray.locator(".tray-pages");
    const pageSize = await pieces.count();
    expect(pageSize).toBeGreaterThan(0);
    expect(
      await viewport.evaluate((node) => node.scrollHeight - node.clientHeight),
    ).toBeLessThanOrEqual(1);
    await expect(tray.getByRole("slider", { name: "Tray width" })).toHaveCount(
      0,
    );
    await expect(previous).toBeDisabled();
    const firstPagePager = await pager.boundingBox();
    await next.press("Enter");
    const anchor = await pieces.first().getAttribute("data-piece");
    await grip.press("Home");
    await expect(grip).toHaveAttribute("aria-valuetext", "24%");
    await expect(tray.locator(`[data-piece="${anchor}"]`)).toHaveCount(1);
    await page.screenshot({
      path: info.outputPath("studio-tray-narrow-divider.png"),
      scale: "css",
    });
    await grip.press("Shift+ArrowUp");
    await expect(grip).toHaveAttribute("aria-valuetext", "28%");
    await showMore(page);
    await page.getByRole("button", { name: "Zoom in tray" }).click();
    await expect(tray.locator(`[data-piece="${anchor}"]`)).toHaveCount(1);
    await page.getByRole("button", { name: "Zoom out tray" }).click();
    await hideMore(page);
    const pageCount = Math.ceil(108 / pageSize);
    for (let page = 1; page < pageCount && (await next.isEnabled()); page++)
      await next.press("Enter");
    await expect(previous).toBeFocused();
    await expect(tray.getByRole("status", { name: "Tray page" })).toHaveText(
      `Page ${pageCount} of ${pageCount}`,
    );
    expect(await pager.boundingBox()).toEqual(firstPagePager);
    await page.screenshot({
      path: info.outputPath("studio-tray-last-page.png"),
      scale: "css",
    });
    await tray.getByRole("button", { name: "Edges", exact: true }).click();
    await expect(tray.getByRole("status", { name: "Tray page" })).toHaveText(
      `Page 1 of ${Math.ceil(38 / pageSize)}`,
    );
    await tray.getByRole("button", { name: "All", exact: true }).click();
  }
  await checkFittedTools(page, touch);
  if (!touch) return;
  const { width, height } = (await board(page).boundingBox())!;
  expect(width).toBeGreaterThanOrEqual(600);
  await writeFile(
    info.outputPath("studio-board-size.json"),
    JSON.stringify({
      viewport: page.viewportSize(),
      board: { width, height },
    }),
  );

  const toolbar = page.getByRole("region", { name: "Toolbar" });
  const statusRow = page.locator(".table-status");
  for (const [region, names] of [
    [
      toolbar,
      [
        "Home",
        "Undo",
        "Redo",
        "Zoom board",
        "Tools",
        "Reference picture",
        "Work area",
      ],
    ],
  ] as const) {
    for (const name of names) {
      const control = region.getByRole("button", { name, exact: true });
      await expect(control).toBeInViewport({ ratio: 1 });
      const box = (await control.boundingBox())!;
      expect(box.width).toBeGreaterThanOrEqual(56);
      expect(box.height).toBeGreaterThanOrEqual(56);
    }
  }
  const reference = toolbar.getByRole("button", { name: "Reference picture" });
  await expect(reference).toHaveAttribute("aria-expanded", "false");
  await reference.click();
  await page.getByRole("button", { name: "Close reference picture" }).click();
  await expect(reference).toBeFocused();
  await expect(reference).toHaveAttribute("aria-expanded", "false");
  await page.screenshot({
    path: info.outputPath("ipad-mini-studio-108-board.png"),
    scale: "css",
  });
  const zoom = statusRow.locator("[data-zoom-value=boardZoom]");
  await toolbar.getByRole("button", { name: "Zoom board" }).click();
  await expect(zoom).toHaveText("125%");
  await statusRow.getByRole("button", { name: "Fit board" }).click();
  await expect(zoom).toHaveText("100%");
  await toolbar.getByRole("button", { name: "Restore view" }).click();
  await expect(zoom).toHaveText("125%");
  await statusRow.getByRole("button", { name: "Fit board" }).click();
  await checkStudioWorkArea(page, info, "normal");
  const stagedOptions = page.locator("#staged-piece option");
  for (let index = 0; index < 4 && (await stagedOptions.count()) > 1; index++)
    await toolbar.getByRole("button", { name: "Undo" }).click();
  await expect(stagedOptions).toHaveCount(1);
  await reference.click();
  // The table colour is a More setting on touch tablets.
  await page.getByRole("button", { name: "Tools", exact: true }).click();
  await page.getByRole("button", { name: "Sage" }).click();
  await expect(page.getByRole("button", { name: "Sage" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.screenshot({
    path: info.outputPath("ipad-mini-studio-108-more.png"),
    scale: "css",
  });
  await page.getByRole("button", { name: "Close tools" }).click();
  await page.getByRole("button", { name: "Tools", exact: true }).click();
  await page.getByRole("button", { name: "Player preferences" }).click();
  await expandPreferenceFields(page);
  const preferences = page.getByRole("dialog", { name: "Player preferences" });
  await preferences
    .getByRole("checkbox", { name: "Mirror table controls" })
    .check();
  await preferences.getByRole("button", { name: "Save preferences" }).click();
  await expect(page.locator(".studio-table")).toHaveAttribute(
    "data-table-mirrored",
    "",
  );
  await page.getByRole("button", { name: "Close tools" }).click();
  await expect(toolbar.getByRole("button", { name: "Home" })).toBeInViewport();
  expect(
    await board(page).evaluate(
      (element) => getComputedStyle(element).direction,
    ),
  ).toBe("ltr");
  const tray = page.getByRole("region", { name: "Loose pieces" });
  expect((await tray.boundingBox())!.x).toBeLessThan(
    (await board(page).boundingBox())!.x,
  );
  await expect(tray.locator(".studio-tray-count")).toHaveCSS(
    "direction",
    "ltr",
  );
  await expect(tray.locator(".tray-pages span")).toHaveCSS("direction", "ltr");
  await page.screenshot({
    path: info.outputPath("ipad-mini-studio-108-mirrored.png"),
    scale: "css",
  });

  await checkStudioWorkArea(page, info, "mirrored");

  await page.setViewportSize({ width: 1024, height: 600 });
  await expect(toolbar.getByRole("button", { name: "Tools" })).toBeInViewport();
  await expect(
    page.getByRole("button", { name: "Next tray page" }),
  ).toBeInViewport({ ratio: 1 });
  await expect
    .poll(() =>
      page.evaluate(() => document.documentElement.scrollHeight - innerHeight),
    )
    .toBeLessThanOrEqual(1);
  await page.setViewportSize({ width: 1133, height: 654 });

  await page.evaluate(() => {
    document.documentElement.style.fontSize = "200%";
  });
  await expect(reference).toBeVisible();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(await page.evaluate(() => innerWidth));
  await page.screenshot({
    path: info.outputPath("ipad-mini-studio-108-200.png"),
    fullPage: true,
  });
  await page
    .getByRole("button", { name: "Work area", exact: true })
    .press("Enter");
  await expect(
    page.getByRole("button", { name: "Work surface" }),
  ).toBeFocused();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(await page.evaluate(() => innerWidth));
  await page.screenshot({
    path: info.outputPath("ipad-mini-studio-108-200-work.png"),
    fullPage: true,
    scale: "css",
  });
});

test("fitted Studio keeps one pager row for single and empty filters", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "tablet", "iPad mini Safari landscape");
  await page.setViewportSize({ width: 1133, height: 654 });
  await page.goto("/");
  await openHomeSettings(page);
  await page.getByRole("button", { name: "Player preferences" }).click();
  await expandPreferenceFields(page);
  const preferences = page.getByRole("dialog", { name: "Player preferences" });
  await preferences.getByLabel("Table mode").selectOption("Studio");
  await preferences.getByRole("button", { name: "Save preferences" }).click();
  await expect(preferences).toBeHidden();
  await openSetup(page, "Dino Valley");
  await page
    .getByRole("button", { name: "6 pieces, 3 columns by 2 rows" })
    .click();
  await playSetup(page);
  await expect(board(page)).toBeEnabled();

  const tray = page.getByRole("region", { name: "Loose pieces" });
  const pager = tray.getByRole("group", { name: "Tray pages" });
  await expect(
    pager.getByRole("button", { name: "Previous tray page" }),
  ).toBeDisabled();
  await expect(
    pager.getByRole("button", { name: "Next tray page" }),
  ).toBeDisabled();
  await expect(pager).toHaveText(/1 of 1/);
  const original = await pager.boundingBox();
  const middle = tray.getByRole("button", { name: "Middle", exact: true });
  await middle.press("Enter");
  await expect(middle).toBeFocused();
  await expect(middle).toHaveAttribute("aria-pressed", "true");
  await expect(tray.getByText("No pieces match this filter.")).toBeVisible();
  await expect(tray.getByRole("status", { name: "Tray page" })).toHaveText(
    "Page 0 of 0",
  );
  expect(await pager.boundingBox()).toEqual(original);
  await page.screenshot({
    path: info.outputPath("studio-tray-empty-filter.png"),
    scale: "css",
  });
  await page.getByRole("button", { name: "Tools", exact: true }).click();
  await expect(page.getByRole("button", { name: "Mix up" })).toHaveCount(0);
  await page.getByRole("button", { name: "Close tools" }).click();
  await page.setViewportSize({ width: 702, height: 1133 });
  const range = page.getByRole("slider", { name: "Tray width" });
  await expect(range).toBeVisible();
  await range.press("End");
  await expect(range).toHaveValue("48");
  await page.setViewportSize({ width: 1133, height: 654 });
  const grip = tray.getByRole("separator", { name: "Resize tray" });
  await expect(grip).toHaveAttribute("aria-valuetext", "48%");

  await grip.evaluate((divider) => {
    const table = divider.closest<HTMLElement>(".seeded-table")!;
    const area = divider.closest<HTMLElement>(".seeded-play-area")!;
    const box = divider.getBoundingClientRect();
    const x = box.x + box.width / 2;
    const capture = table.setPointerCapture;
    table.setPointerCapture = () => {};
    try {
      for (const [type, clientX] of [
        ["pointerdown", x],
        ["pointermove", x + 0.3 * area.clientWidth],
        ["pointerup", x + 0.3 * area.clientWidth],
      ] as const)
        divider.dispatchEvent(
          new PointerEvent(type, {
            bubbles: true,
            cancelable: true,
            pointerType: "touch",
            pointerId: 22,
            isPrimary: true,
            clientX,
            clientY: box.y + box.height / 2,
            width: 10,
            height: 10,
          }),
        );
    } finally {
      table.setPointerCapture = capture;
    }
  });
  await expect(grip).toHaveAttribute("aria-valuetext", "24%");
});

test("iPad mini landscape pinned Workshop 108 keeps the tray clear of the Navigator", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "tablet", "iPad mini Safari landscape");
  await page.goto("/");
  await openHomeSettings(page);
  await page.getByRole("button", { name: "Player preferences" }).click();
  await expandPreferenceFields(page);
  const preferences = page.getByRole("dialog", { name: "Player preferences" });
  await preferences.getByLabel("Table mode").selectOption("Workshop");
  await preferences.getByRole("button", { name: "Save preferences" }).click();
  await expect(preferences).toHaveCount(0);
  const touch = await startMini108(page, info);
  await expect(page.locator(".advanced-table")).toBeAttached();
  const card = page.getByRole("region", { name: "Navigator" });
  const chip = page.getByRole("button", { name: "Navigator", exact: true });
  // Touch tablets open the card on purpose; fine pointers keep it open by default.
  if (touch) await expect(card).toBeHidden();
  await expect(chip.first()).toBeInViewport();
  await page.screenshot({
    path: info.outputPath("ipad-mini-workshop-108.png"),
  });
  await checkFittedTools(page, touch);
  const piece = page.locator(".seeded-shelf [data-piece]").first();
  await piece.press("Enter");
  await expect(piece).toHaveAttribute("aria-pressed", "true");
  const fits = () =>
    page.evaluate(
      () => document.documentElement.scrollHeight <= innerHeight + 1,
    );
  // Selection actions open inside the tools panel, not below the table.
  if (touch) expect(await fits()).toBe(true);
  if (!(await card.isVisible())) await chip.first().click();
  await expect(card).toBeVisible();
  if (touch) {
    // The open card keeps to the board side; the tray stays usable.
    const cardBox = (await card.boundingBox())!;
    const tray = (await page.locator(".seeded-shelf").boundingBox())!;
    expect(cardBox.x + cardBox.width).toBeLessThanOrEqual(tray.x);
    expect(await fits()).toBe(true);
    await expect(
      page.getByRole("button", { name: "Next tray page" }),
    ).toBeInViewport();
  }
  await page.screenshot({
    path: info.outputPath("ipad-mini-workshop-108-navigator.png"),
  });
  await page.getByRole("button", { name: "Collapse navigator" }).click();
  await expect(card).toBeHidden();
  await expect(piece).toHaveAttribute("aria-pressed", "true");
  // The card's saved right-side spot comes back collapsed in a restored session.
  await page.getByRole("button", { name: "Restore navigator" }).click();
  await expect(card).toBeVisible();
  await page.reload();
  await page.getByRole("button", { name: "Continue Guest table" }).click();
  await expect(board(page)).toBeEnabled();
  if (touch) await expect(card).toBeHidden();
  await expect(
    page.getByRole("button", { name: /Restore navigator|^Navigator$/ }).first(),
  ).toBeInViewport();
  await page.screenshot({
    path: info.outputPath("ipad-mini-workshop-108-restored.png"),
  });
  await checkFittedTools(page, touch);
});

test("Playroom pages, refills and finishes 24 pieces across orientation changes", async ({
  page,
}, info) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await openSetup(page);
  await chooseSetupSize(page, 24);
  await playSetup(page);
  const originalViewport = page.viewportSize()!;
  const touch = await page.evaluate(() => navigator.maxTouchPoints > 0);
  const loose = page.locator("[data-piece]:visible");
  const pager = page.getByRole("group", { name: "Tray pages" });
  const next = pager.getByRole("button", { name: "Next tray page" });
  const previous = pager.getByRole("button", { name: "Previous tray page" });

  async function checkLayout(screenshot?: string) {
    const { width, height } = page.viewportSize()!;
    const totalLoose = 24 - (await tableRecord(page)).current.placed.length;
    await expect(loose).toHaveCount(Math.min(12, totalLoose));
    await expect(pager).toBeVisible();
    const boardBounds = (await board(page).boundingBox())!;
    const shelfBounds = (await page.locator(".seeded-shelf").boundingBox())!;
    if (width >= 700 && width > height)
      expect(shelfBounds.x).toBeGreaterThanOrEqual(
        boardBounds.x + boardBounds.width,
      );
    else
      expect(shelfBounds.y).toBeGreaterThanOrEqual(
        boardBounds.y + boardBounds.height,
      );
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
    if (screenshot)
      await page.screenshot({
        path: info.outputPath(screenshot),
        scale: "css",
      });
  }

  async function placeFirstLoose() {
    const first = loose.first();
    const piece = Number(await first.getAttribute("data-piece"));
    const { width, height } = (await board(page).boundingBox())!;
    const position = {
      x: (((piece % 6) + 0.5) * width) / 6,
      y: ((Math.floor(piece / 6) + 0.5) * height) / 4,
    };
    if (touch) {
      await first.tap();
      await board(page).tap({ position });
    } else {
      await first.click();
      await board(page).click({ position });
    }
    await expect(page.locator(`[data-piece="${piece}"]`)).toHaveCount(0);
    return piece;
  }

  await expect(board(page)).toBeEnabled();
  await checkLayout("playroom-24.png");
  if (
    info.project.name === "tablet-portrait" ||
    info.project.name === "phone"
  ) {
    await page.getByRole("button", { name: "Hint", exact: true }).click();
    const hinted = page.locator(".seeded-shelf [data-hint-target]");
    await expect(hinted).toHaveCount(1);
    await hinted.scrollIntoViewIfNeeded();
    await page.screenshot({
      path: info.outputPath("playroom-24-hint.png"),
      fullPage: true,
      scale: "css",
    });
  }
  const initialPage = await loose.evaluateAll((buttons) =>
    buttons.map((button) => (button as HTMLElement).dataset.piece),
  );
  await next.press("Enter");
  await expect(pager).toContainText("2 of 2");
  expect(
    await loose.evaluateAll((buttons) =>
      buttons.map((button) => (button as HTMLElement).dataset.piece),
    ),
  ).not.toEqual(initialPage);
  await previous.press("Enter");
  await expect(pager).toContainText("1 of 2");
  await placeFirstLoose();
  const before = (await tableRecord(page)).current;
  await page.setViewportSize({
    width: originalViewport.height,
    height: originalViewport.width,
  });
  await checkLayout("playroom-rotated.png");
  expect((await tableRecord(page)).current).toEqual(before);

  await expect(page.getByRole("button", { name: "Mix up" })).toHaveCount(0);
  await page.setViewportSize(originalViewport);
  await page.reload();
  await page.getByRole("button", { name: "Continue Guest table" }).click();
  await expect(board(page)).toBeEnabled();
  expect((await tableRecord(page)).current).toEqual(before);
  await checkLayout();

  for (let index = 1; index < 24; index++) {
    await placeFirstLoose();
    if (index < 23) {
      await expect(progress(page)).toHaveText(
        `${index + 1} of 24 pieces placed`,
      );
      await checkLayout();
    }
  }
  await expect(page.getByText("Fern Creek · all 24 pieces")).toBeVisible();
});

test("Playroom keeps the board, shelf and controls reachable at 200% text", async ({
  page,
}, info) => {
  await openSetup(page);
  await chooseSetupSize(page, 24);
  await playSetup(page);
  await expect(board(page)).toBeEnabled();
  await page.evaluate(() => {
    document.documentElement.style.fontSize = "200%";
  });
  await expect(page.getByRole("button", { name: "Mix up" })).toHaveCount(0);
  await expect(
    page.locator(".seeded-shelf [data-piece]").first(),
  ).toBeVisible();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(page.viewportSize()!.width);
  await page.screenshot({
    path: info.outputPath("playroom-200.png"),
    fullPage: true,
    scale: "css",
  });
});

test("a seeded Playroom carry and tap share the same placement target", async ({
  page,
}, info) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await openSetup(page);
  await page
    .getByRole("button", { name: "12 pieces, 4 columns by 3 rows" })
    .click();
  await playSetup(page);
  await expect(board(page)).toBeEnabled();
  await page.evaluate(() => document.fonts.ready);
  const loose = page.locator("[data-piece]:visible");
  const source = loose.first();
  const piece = Number(await source.getAttribute("data-piece"));
  const { x, y, width, height } = (await board(page).boundingBox())!;
  const destination = (slot: number) => ({
    x: x + (((slot % 4) + 0.5) * width) / 4,
    y: y + ((Math.floor(slot / 4) + 0.5) * height) / 3,
  });
  const wrong = destination((piece + 1) % 12);
  const home = destination(piece);
  const before = await tableRecord(page);
  const held = page.locator(".seeded-held-piece");

  await source.click();
  await page.mouse.click(wrong.x, wrong.y);
  await expect(page.locator(".group-feedback")).toBeEmpty();
  expect(await tableRecord(page)).toEqual(before);
  await source.press("Escape");
  await expect(source).toHaveAttribute("aria-pressed", "false");

  async function carry() {
    await source.scrollIntoViewIfNeeded();
    const box = (await source.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
  }
  await carry();
  await page.mouse.move(wrong.x, wrong.y);
  await expect(held).toBeVisible();
  expect(await held.evaluate((canvas) => canvas.getAnimations().length)).toBe(
    0,
  );
  await page.mouse.up();
  await expect(held).toHaveCount(0);
  await expect(source.locator("canvas")).toBeVisible();
  expect(await tableRecord(page)).toEqual(before);

  await carry();
  const currentBoard = (await board(page).boundingBox())!;
  await page.mouse.move(
    home.x + currentBoard.x - x,
    home.y + currentBoard.y - y,
  );
  await expect(held).toBeVisible();
  await page.screenshot({
    path: info.outputPath("playroom-carry.png"),
    scale: "css",
  });
  await page.mouse.up();
  await expect(progress(page)).toHaveText("1 of 12 pieces placed");
  const afterDrag = (await tableRecord(page)).current;
  expect(afterDrag).toEqual({
    ...before.current,
    activity: expect.objectContaining({ highestHelp: "Assisted" }),
    placed: [piece],
    checksum: afterDrag.checksum,
    history: expect.objectContaining({ cursor: 1, moves: [expect.any(Array)] }),
  });

  const next = Number(await loose.first().getAttribute("data-piece"));
  await placeSeeded(page, next, 4, 3);
  await expect(progress(page)).toHaveText("2 of 12 pieces placed");
  const afterTap = (await tableRecord(page)).current;
  expect(afterTap).toEqual({
    ...afterDrag,
    activity: expect.objectContaining({ highestHelp: "Assisted" }),
    placed: [piece, next],
    checksum: afterTap.checksum,
    history: expect.objectContaining({
      cursor: 2,
      moves: [...afterDrag.history!.moves, expect.any(Array)],
    }),
  });
});

test("iPad Safari contact geometry allows tap and carry on a seeded puzzle", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "tablet", "iPad Safari touch metadata");
  await openSetup(page);
  await chooseSetupSize(page, 24);
  await playSetup(page);
  await expect(board(page)).toBeEnabled();
  const source = page.locator("[data-piece]:visible").first();
  const held = page.locator(".seeded-held-piece");

  const contact = (drag: boolean) =>
    source.evaluate((button, drag) => {
      const table = button.closest<HTMLElement>(".seeded-table")!;
      const box = button.getBoundingClientRect();
      const clientX = box.x + box.width / 2;
      const clientY = box.y + box.height / 2;
      const diameter = 77.2500023022294;
      const send = (type: string, x: number, size: number) =>
        button.dispatchEvent(
          new PointerEvent(type, {
            bubbles: true,
            pointerId: 99,
            pointerType: "touch",
            isPrimary: true,
            button: type === "pointermove" ? -1 : 0,
            clientX: x,
            clientY,
            width: size,
            height: size,
          }),
        );
      // Synthetic pointers cannot acquire native capture.
      const capture = table.setPointerCapture;
      table.setPointerCapture = () => {};
      try {
        send("pointerdown", clientX, diameter);
        if (drag) send("pointermove", clientX + 10, diameter);
        else send("pointerup", clientX, 0);
      } finally {
        table.setPointerCapture = capture;
      }
    }, drag);

  await contact(false);
  await expect(source).toHaveAttribute("aria-pressed", "true");
  await source.press("Escape");
  await expect(source).toHaveAttribute("aria-pressed", "false");
  await contact(true);
  await expect(held).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(held).toHaveCount(0);
});

test("touch pickup respects the hold, movement, edge, padding and ownership thresholds", async ({
  page,
}, info) => {
  test.skip(
    info.project.name !== "compact-touch",
    "Chromium touch contact emulation",
  );
  await openSetup(page);
  await page
    .getByRole("button", { name: "12 pieces, 4 columns by 3 rows" })
    .click();
  await playSetup(page);
  await expect(board(page)).toBeEnabled();
  const source = page.locator("[data-piece]:visible").first();
  const slot = Number(await source.getAttribute("data-piece"));
  const box = (await source.boundingBox())!;
  const start = {
    x: Math.round(box.x + box.width / 2),
    y: Math.round(box.y + box.height / 2),
    id: 1,
  };
  const { x, y, width, height } = (await board(page).boundingBox())!;
  const home = {
    x: x + (((slot % 4) + 0.5) * width) / 4,
    y: y + ((Math.floor(slot / 4) + 0.5) * height) / 3 + 24,
    id: 1,
  };
  const other = { x: start.x + 20, y: start.y, id: 2 };
  const held = page.locator(".seeded-held-piece");
  const cdp = await page.context().newCDPSession(page);
  const touch = (
    type: "touchStart" | "touchMove" | "touchEnd" | "touchCancel",
    ...touchPoints: Array<{
      x: number;
      y: number;
      id: number;
      radiusX?: number;
      radiusY?: number;
    }>
  ) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints });
  const clockStart = new Date("2026-01-01T00:00:00Z");
  await page.clock.install({ time: clockStart });
  await page.clock.pauseAt(new Date(clockStart.getTime() + 1000));

  for (const padding of [13, 12]) {
    await touch("touchStart", { ...start, y: Math.ceil(box.y) - padding });
    await touch("touchEnd");
    await expect(source).toHaveAttribute(
      "aria-pressed",
      String(padding === 12),
    );
  }
  await source.press("Escape");
  for (const radius of [22, 77.2500023022294 / 2]) {
    await touch("touchStart", { ...start, radiusX: radius, radiusY: radius });
    await page.clock.runFor(120);
    await touch("touchEnd");
    await expect(source).toHaveAttribute("aria-pressed", "false");
  }

  const palm = { ...other, radiusX: 22, radiusY: 22 };
  await touch("touchStart", palm);
  await touch("touchStart", palm, start);
  await page.clock.runFor(150);
  await expect(held).toBeVisible();
  await touch("touchEnd");
  await expect(held).toHaveCount(0);
  await expect(source).toHaveAttribute("aria-pressed", "true");
  await expect(progress(page)).toHaveText("0 of 12 pieces placed");
  await source.press("Escape");

  // The fixture moves a loose piece over the board. Keep the tray above it
  // so both contacts exercise the same piece at the exclusion boundary.
  await source.evaluate((button, left) => {
    button.closest<HTMLElement>(".seeded-shelf")!.style.zIndex = "1";
    button.style.transform = `translateX(${left - button.getBoundingClientRect().left}px)`;
  }, 16);
  expect(
    await source.evaluate(
      (button, y) =>
        [23, 24].every((x) => button.contains(document.elementFromPoint(x, y))),
      start.y,
    ),
  ).toBe(true);
  await touch("touchStart", { ...start, x: 23 });
  await page.clock.runFor(120);
  await expect(held).toHaveCount(0);
  await touch("touchEnd");
  await expect(source).toHaveAttribute("aria-pressed", "false");
  await touch("touchStart", { ...start, x: 24 });
  await touch("touchEnd");
  await expect(source).toHaveAttribute("aria-pressed", "true");
  await source.press("Escape");
  await source.evaluate((button) => {
    button.style.transform = "";
    button.closest<HTMLElement>(".seeded-shelf")!.style.zIndex = "";
  });

  await touch("touchStart", start);
  await page.clock.runFor(79);
  await touch("touchStart", start, other);
  await page.clock.runFor(41);
  await expect(held).toHaveCount(0);
  await touch("touchEnd");
  await expect(source).toHaveAttribute("aria-pressed", "false");

  await touch("touchStart", start);
  await page.clock.runFor(119);
  await expect(held).toHaveCount(0);
  await page.clock.runFor(1);
  await expect(held).toBeVisible();
  expect(
    Number.parseFloat(await held.evaluate((canvas) => canvas.style.top)),
  ).toBe(start.y - 24);
  await touch("touchCancel");
  await expect(held).toHaveCount(0);
  await expect(source).toHaveAttribute("aria-pressed", "false");

  const paddedStart = { ...start, y: Math.ceil(box.y) - 12 };
  await touch("touchStart", paddedStart);
  await touch("touchMove", { ...paddedStart, x: start.x + 7 });
  await expect(held).toHaveCount(0);
  const pickedUp = { ...paddedStart, x: start.x + 8 };
  await touch("touchMove", pickedUp);
  await expect(held).toBeVisible();
  await touch("touchStart", pickedUp, other);
  await expect(held).toBeVisible();
  await touch("touchMove", home, other);
  await touch("touchEnd");
  await expect(progress(page)).toHaveText("1 of 12 pieces placed");
});

test("Studio 108 Work area reflows outside compact tablet landscape", async ({
  page,
}, info) => {
  if (info.project.name === "tablet") {
    await startMini108(page, info);
    await page.getByRole("button", { name: "Tools", exact: true }).click();
    await page.getByRole("button", { name: "Player preferences" }).click();
    await expandPreferenceFields(page);
    const preferences = page.getByRole("dialog", {
      name: "Player preferences",
    });
    await preferences.getByLabel("Table text size").selectOption("200");
    await preferences.getByRole("button", { name: "Save preferences" }).click();
    await page.getByRole("button", { name: "Close More" }).click();
    await expect(page.locator(".studio-table")).toHaveAttribute(
      "data-table-scaled",
      "",
    );
  } else await startDino108(page);
  const toggle = page.getByRole("button", { name: "Work area", exact: true });
  await expect(toggle).toBeVisible();
  await page.screenshot({
    path: info.outputPath("studio-work-before.png"),
    fullPage: true,
    scale: "css",
  });
  await toggle.press("Enter");
  const work = page.getByRole("button", { name: "Work surface" });
  await expect(work).toBeFocused();
  await expect(page.locator("#work-instructions")).toHaveCSS(
    "position",
    "static",
  );
  for (const target of [board(page), work]) {
    await target.scrollIntoViewIfNeeded();
    await expect(target).toBeInViewport();
  }
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(await page.evaluate(() => innerWidth));
  await page.screenshot({
    path: info.outputPath("studio-work-open.png"),
    fullPage: true,
    scale: "css",
  });
  await toggle.press("Enter");
  await expect(work).toBeHidden();
});
