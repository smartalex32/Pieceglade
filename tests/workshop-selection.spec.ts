import {
  expect,
  test,
  type Page,
  type Locator,
  type TestInfo,
} from "./layout-test";
import {
  emptyLayout,
  layoutPayload,
  type AttemptLayout,
} from "../src/attempt-layout";
import { findGrid } from "../src/puzzle-grids";
import {
  createCut,
  hashText,
  pieceEdges,
  classicEngineVersion,
  units,
} from "../src/seeded-cut";
import { workshopShapes } from "../src/workshop-selection";

const button = (page: Page | Locator, name: string | RegExp) =>
  page.getByRole("button", { name, exact: typeof name === "string" });
const matches = (page: Page) =>
  page.locator("#workshop-filters .workshop-match");
const work = (page: Page) => page.locator(".loose-board-pieces");
const tray = (page: Page) => page.locator(".seeded-shelf [data-piece]");
const seed = 18467;
const grid = findGrid("30x25")!;

async function table(page: Page, snapshot?: object) {
  return page.evaluate(async (snapshot) => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open("pieceglade");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    try {
      return await new Promise((resolve, reject) => {
        const tx = db.transaction("guest", snapshot ? "readwrite" : "readonly");
        const store = tx.objectStore("guest");
        const request = store.get("table");
        request.onsuccess = () => {
          if (snapshot)
            store.put({ ...request.result, current: snapshot }, "table");
        };
        tx.oncomplete = () => resolve(request.result);
        tx.onabort = () => reject(tx.error);
      });
    } finally {
      db.close();
    }
  }, snapshot);
}

async function start(page: Page, detail = false, turning = false) {
  await page.goto("/");
  await button(page, "See all 12 collections").click();
  await page
    .getByRole("navigation", { name: "Collections" })
    .getByRole("button", { name: /^Dinosaurs/ })
    .click();
  await button(page, "Play Dino Valley").click();
  await page.getByText("More options", { exact: true }).click();
  await button(page, "750 pieces, 30 columns by 25 rows").click();
  await button(page, "Play 750 pieces").click();
  await expect(button(page, "Puzzle board")).toBeEnabled();
  const { current } = (await table(page)) as {
    current: {
      id: string;
      artwork: string;
      artworkVersion: string;
      boardHelp?: {
        mode: string;
        snap: string;
        ghost: string;
        outlines: boolean;
        hints: boolean;
        peek: string;
      };
    };
  };
  const layout: AttemptLayout = {
    ...emptyLayout(turning, "Normal"),
    groups: [
      {
        members: detail ? [0, 1, 30] : [0, 1],
        position: [560 * units, 450 * units],
        rotation: turning ? 1 : 0,
        status: "unplaced",
      },
      ...(detail
        ? ([
            {
              members: [60, 61, 91],
              position: [660 * units, 460 * units],
              rotation: 0,
              status: "unplaced",
            },
            {
              members: [90],
              position: [475 * units, 460 * units],
              rotation: 0,
              status: "unplaced",
            },
            {
              members: [374],
              position: [580 * units, 450 * units],
              rotation: 0,
              status: "locked",
            },
          ] as const)
        : ([
            {
              members: [749],
              position: [1180 * units, 882 * units],
              rotation: 0,
              status: "placed",
            },
          ] as const)),
    ],
  };
  const order = Array.from({ length: grid.count }, (_, piece) => piece);
  const placed = detail ? [374] : [749];
  const studio = detail
    ? {
        boardZoom: 250,
        workOpen: true,
        navigator: { mode: "Workspace", open: false, x: 0, y: 0 },
      }
    : undefined;
  const payload: unknown[] = [
    current.id,
    current.artwork,
    grid.id,
    classicEngineVersion,
    placed,
    order,
    current.artworkVersion,
    seed,
    layoutPayload(layout),
  ];
  if (current.boardHelp) {
    const { mode, snap, ghost, outlines, hints, peek } = current.boardHelp;
    payload.push([mode, snap, ghost, outlines, hints, peek]);
  }
  // The UI starts a Hand-cut puzzle; freeze it as the classic cut these use.
  await table(page, {
    ...current,
    engineVersion: classicEngineVersion,
    grid: grid.id,
    seed,
    order,
    layout,
    placed,
    ...(studio ? { studio } : {}),
    checksum: hashText(JSON.stringify(payload)).toString(16),
  });
  await page.reload();
  await button(page, "Continue Guest table").click();
  await expect(matches(page)).toHaveText("749 match");
  const collapse = button(page, "Collapse navigator");
  if (await collapse.isVisible()) {
    await collapse.click();
    await expect(page.locator("#app")).not.toHaveAttribute("aria-busy", "true");
  }
  return createCut(grid, {
    engineVersion: classicEngineVersion,
    artworkVersion: current.artworkVersion,
    grid: grid.id,
    seed,
  });
}

async function capture(
  page: Page,
  info: TestInfo,
  name: string,
  region?: Locator,
) {
  if (
    info.project.name === "compact-touch" &&
    name !== "workshop-filter-options" &&
    name !== "workshop-phone-landscape" &&
    name !== "sorting-area-200-percent" &&
    !name.startsWith("switch-control-")
  )
    return;
  const path = info.outputPath(`${name}.png`);
  if (region) await region.screenshot({ path, scale: "device" });
  else await page.screenshot({ path, scale: "css" });
  await info.attach(name, { path, contentType: "image/png" });
}

test("Workshop shows the active filter count and keeps focus rings for keyboard use", async ({
  page,
  hasTouch,
}, info) => {
  if (info.project.name === "tablet")
    await page.setViewportSize({ width: 1133, height: 654 });
  await start(page);
  const filter = button(page, "Filters");
  const count = filter.locator(".workshop-filter-count");
  const dialog = page.getByRole("dialog", { name: "Filter pieces" });
  const title = dialog.getByRole("heading", { name: "Filter pieces" });
  const done = button(dialog, "Done");
  const activate = (control: Locator) =>
    hasTouch ? control.tap() : control.click();

  await expect(count).toBeHidden();
  await activate(filter);
  await expect(title).toBeFocused();
  await expect(done).toHaveCSS("outline-style", "none");
  await activate(button(dialog, "Loose"));
  await activate(button(dialog, "4 tabs"));
  await capture(page, info, "workshop-filter-touch");
  await activate(done);
  await expect(dialog).toBeHidden();
  await expect(filter).not.toBeFocused();
  await expect(filter).toHaveCSS("outline-style", "none");
  await expect(count).toBeVisible();
  await expect(count).toHaveText("2");
  await expect(filter).toHaveAccessibleDescription("2 active filters");
  await capture(page, info, "workshop-filter-count");

  await activate(filter);
  await activate(button(dialog, "Clear filters"));
  await expect(title).toBeFocused();
  await activate(done);
  await expect(filter).not.toBeFocused();
  await expect(count).toBeHidden();

  await filter.press("Enter");
  await expect(done).toBeFocused();
  await expect(done).toHaveCSS("outline-style", "solid");
  await done.press("Escape");
  await expect(filter).toBeFocused();
  await expect(filter).toHaveCSS("outline-style", "solid");
});

test("Workshop filters the tray and loose board pieces while keeping joins and placed pieces intact", async ({
  page,
}, info) => {
  if (info.project.name === "tablet")
    await page.setViewportSize({ width: 1133, height: 654 });
  const cut = await start(page, true);
  const snapshot = async () => {
    const { current } = (await table(page)) as {
      current: { layout: AttemptLayout; placed: number[]; order: number[] };
    };
    const { layout, placed, order } = current;
    return { layout, placed, order };
  };
  const initial = await snapshot();
  const paintedBoard = page
    .locator(".seeded-board .board-layer > canvas")
    .first();
  const paintedWork = work(page);
  const initialBoard = await paintedBoard.evaluate(
    (canvas: HTMLCanvasElement) => canvas.toDataURL(),
  );
  const initialWork = await paintedWork.evaluate((canvas: HTMLCanvasElement) =>
    canvas.toDataURL(),
  );
  const staged = page.getByLabel("Piece on board");
  await expect(staged.locator('option[value="90"]')).toHaveCount(1);
  const filter = button(page, "Filters");
  await filter.click();
  const dialog = page.getByRole("dialog", { name: "Filter pieces" });
  const choice = (name: string) => button(dialog, name);
  await expect(dialog.locator("legend")).toHaveText(["Shape", "Status"]);
  await expect(choice("Placed")).toHaveCount(0);
  await expect(choice("Clear filters")).toBeDisabled();
  await choice("In a group").click();
  await expect(staged.locator('option[value="90"]')).toHaveCount(0);
  await expect(staged.locator('option[value="0"]')).toHaveCount(1);
  await expect(staged.locator('option[value="1"]')).toHaveCount(1);
  expect(
    await paintedBoard.evaluate((canvas: HTMLCanvasElement) =>
      canvas.toDataURL(),
    ),
  ).toBe(initialBoard);
  expect(
    await paintedWork.evaluate((canvas: HTMLCanvasElement) =>
      canvas.toDataURL(),
    ),
  ).not.toBe(initialWork);
  await expect(page.locator(".seeded-shelf .studio-tray-empty")).toHaveText(
    "No tray pieces match these filters.",
  );
  await capture(page, info, "workshop-filter-options");
  await choice("Clear filters").click();
  await expect(staged.locator('option[value="90"]')).toHaveCount(1);
  await choice("Done").click();
  await button(page, "Edges").click();
  await filter.click();
  await choice("Loose").click();
  const shape = workshopShapes(cut, 29).Shape;
  await choice(
    ["0 tabs", "1 tab", "2 opposite", "2 adjacent", "3 tabs", "4 tabs"][shape],
  ).click();
  expect(await tray(page).count()).toBeGreaterThan(0);
  for (const piece of await tray(page).evaluateAll((tiles) =>
    tiles.map((tile) => Number((tile as HTMLElement).dataset.piece)),
  )) {
    expect(pieceEdges(cut, piece)).toContain(0);
    expect(workshopShapes(cut, piece).Shape).toBe(shape);
  }
  await choice("Done").click();
  await expect(dialog).toBeHidden();
  expect(await snapshot()).toEqual(initial);
  await page.evaluate(() => {
    document.documentElement.style.fontSize = "200%";
  });
  await filter.press("Enter");
  await expect(choice("Done")).toBeFocused();
  expect(
    await dialog.evaluate((panel) => panel.scrollWidth <= panel.clientWidth),
  ).toBe(true);
  await capture(page, info, "workshop-filters-200-percent");
  await choice("Clear filters").click();
  await choice("Done").click();
});

test("Workshop evidence distinguishes single pieces, joins and selection", async ({
  page,
}, info) => {
  test.skip(
    info.project.name === "compact-touch",
    "Captures cover the four review viewports",
  );
  await start(page, true);
  await capture(page, info, "workshop-zoomed-joined-and-loose", work(page));
  const board = button(page, "Puzzle board");
  await expect(button(page, "Unlock")).toHaveCount(0);
  const staged = page.getByLabel("Piece on board");
  await staged.selectOption("0");
  await expect(staged.locator("option:checked")).toContainText("group of 3");
  await capture(page, info, "workshop-zoomed-selected-group", work(page));
  await staged.selectOption("90");
  await capture(page, info, "workshop-zoomed-selected-piece", work(page));
  if (info.project.name === "tablet") {
    await board.press("0");
    await button(page, "Outlines").click();
    for (let row = 0; row < 12; row++) await board.press("ArrowDown");
    for (let column = 0; column < 14; column++) await board.press("ArrowRight");
    await expect(
      board.locator(
        ".loose-board-pieces + .workshop-board-cursor-layer .board-cursor",
      ),
    ).toBeVisible();
    await capture(page, info, "workshop-keyboard-cursor-with-outlines");
  }

  if (info.project.name === "desktop") {
    await board.press("0");
    await expect(page.locator("#app")).not.toHaveAttribute("aria-busy", "true");
    const box = (await board.boundingBox())!;
    await board.click({
      position: { x: box.width / 60, y: (3.5 * box.height) / 25 },
    });
    await expect(
      page.getByRole("status", { name: "Puzzle progress" }),
    ).toHaveText("2 of 750 pieces placed");
  }
});

test("Workshop Alt-drag extracts just the grabbed member", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "desktop", "Mouse modifier and drag");
  await start(page);
  const canvas = work(page);
  await canvas.scrollIntoViewIfNeeded();
  const box = (await canvas.boundingBox())!;
  const x = box.x + (600 * box.width) / 1200;
  const y = box.y + box.height / 2;
  await page.keyboard.down("Alt");
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x - 35, y + 45, { steps: 5 });
  await page.mouse.up();
  await page.keyboard.up("Alt");
  await expect(page.locator(".group-feedback")).toHaveText(/piece taken out/i);
  const { current } = (await table(page)) as {
    current: { layout: AttemptLayout };
  };
  expect(
    current.layout.groups.slice(0, 2).map(({ members }) => members),
  ).toEqual([[0], [1]]);
  expect(current.layout.groups[0].position).toEqual([560 * units, 450 * units]);
  expect(current.layout.groups[1].position[1]).toBeGreaterThan(450 * units);
  await capture(page, info, "workshop-organise-after-alt-drag", work(page));
});

test("Workshop tray paging reaches pieces beyond pinned tray tiles", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "desktop", "Tray page regression");
  await start(page);
  const pinned = await tray(page).evaluateAll((tiles) =>
    tiles.map((tile) => (tile as HTMLElement).dataset.piece),
  );
  expect(pinned.length).toBeGreaterThan(8);
  const before = (await table(page)) as {
    current: { layout: AttemptLayout; order: number[] };
  };
  await expect(button(page, "Mix up")).toHaveCount(0);
  await button(page, "Next tray page").press("Enter");
  await expect(page.getByRole("group", { name: "Tray pages" })).toContainText(
    "2 of",
  );
  const visible = await tray(page).evaluateAll((tiles) =>
    tiles.map((tile) => (tile as HTMLElement).dataset.piece),
  );
  expect(visible.some((piece) => pinned.includes(piece))).toBe(false);
  const after = (await table(page)) as typeof before;
  expect(after.current.layout).toEqual(before.current.layout);
  expect(after.current.order).toEqual(before.current.order);
});

test("Workshop turning keeps the title, timer and turn hint clear of the toolbar", async ({
  page,
}, info) => {
  await start(page, false, true);
  const toolbar = page.getByRole("region", { name: "Toolbar" });
  const hint = page.locator("#turn-instructions");
  await expect(hint).toHaveText(/Tap to turn a quarter/);
  await expect(button(page, "Turn left")).toHaveAttribute(
    "aria-describedby",
    "turn-instructions",
  );
  expect((await hint.boundingBox())!.width).toBeLessThanOrEqual(1);
  await page.evaluate(() => window.scrollTo(0, 0));
  await capture(page, info, "workshop-turning-header");
  const title = toolbar.getByRole("heading", { name: "Dino Valley" });
  expect(
    await title.evaluate(
      (heading) => heading.scrollWidth <= heading.clientWidth,
    ),
  ).toBe(true);
  const timer = toolbar.locator(".table-timer");
  await expect(timer).toBeVisible();
  expect((await timer.boundingBox())!.height).toBeLessThanOrEqual(32);
  const identity = (await toolbar.locator(".puzzle-identity").boundingBox())!;
  for (const control of await toolbar
    .locator(".puzzle-actions button:visible")
    .all()) {
    const box = (await control.boundingBox())!;
    expect(
      box.x >= identity.x + identity.width ||
        box.y >= identity.y + identity.height ||
        box.y + box.height <= identity.y,
    ).toBe(true);
    expect(box.width).toBeGreaterThanOrEqual(44);
    expect(box.height).toBeGreaterThanOrEqual(44);
  }
});
