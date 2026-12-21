import type { PlayActivity } from "../src/active-play";
import {
  expect,
  test,
  type Page,
  type Locator,
  type TestInfo,
} from "@playwright/test";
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
  seededEngineVersion,
  units,
} from "../src/seeded-cut";
import { workshopShapes } from "../src/workshop-selection";
import { hideMore, showMore } from "./seeded-helpers";

const button = (page: Page | Locator, name: string | RegExp) =>
  page.getByRole("button", { name, exact: typeof name === "string" });
const selected = (page: Page) => page.locator(".workshop-selected");
const matches = (page: Page) =>
  page.locator("#workshop-filters .workshop-match");
const work = (page: Page) => button(page, "Work surface");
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
    seededEngineVersion,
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
  await table(page, {
    ...current,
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
  await expect(page.getByText(`${detail ? 6 : 2} connected`)).toBeVisible();
  return createCut(grid, {
    engineVersion: seededEngineVersion,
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

async function openSelectionTools(page: Page) {
  await showMore(page);
  const tools = page.locator(".workshop-selection-tools");
  if (!(await tools.evaluate((details: HTMLDetailsElement) => details.open)))
    await tools.locator("summary").click();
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
  await activate(button(dialog, "Corner"));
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

test("Workshop keyboard selection filters without moving focus or pieces", async ({
  page,
}, info) => {
  await start(page);
  await button(page, "Filters").press("Enter");
  const dialog = page.getByRole("dialog", { name: "Filter pieces" });
  await dialog
    .getByRole("button", { name: "Corner", exact: true })
    .press("Space");
  await expect(matches(page)).toHaveText("3 match");
  await page.keyboard.press("Escape");
  await expect(button(page, "Filters")).toBeFocused();
  const piece = page.locator('.seeded-shelf [data-piece="29"]');
  await piece.press("a");
  await expect(piece).toBeFocused();
  await expect(selected(page)).toHaveText("1 selected");
  await page.keyboard.press("a");
  await expect(selected(page)).toHaveText("1 selected");
  await page.keyboard.press("ControlOrMeta+a");
  await expect(selected(page)).toHaveText("4 selected");
  await page.keyboard.press("Escape");
  await expect(selected(page)).toHaveText("0 selected");
  await page.keyboard.press("ControlOrMeta+Shift+a");
  await expect(selected(page)).toHaveText("4 selected");
  await expect(piece).toBeFocused();
  await expect(page.locator(".group-feedback")).toBeEmpty();
  await capture(page, info, "workshop-keyboard-selection");
  await page.keyboard.press("Escape");
  await expect(piece).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(matches(page)).toHaveText("749 match");
  await expect(
    (await piece.count()) ? piece : tray(page).first(),
  ).toBeFocused();
});

test("Workshop filters the tray and work area while keeping joins and placed pieces intact", async ({
  page,
}, info) => {
  if (info.project.name === "tablet")
    await page.setViewportSize({ width: 1133, height: 654 });
  const cut = await start(page, true);
  const snapshot = async () =>
    (
      (await table(page)) as {
        current: { layout: AttemptLayout; placed: number[] };
      }
    ).current;
  const initial = await snapshot();
  const paintedBoard = page
    .locator(".seeded-board .board-layer > canvas")
    .first();
  const paintedWork = work(page).locator("canvas");
  const initialBoard = await paintedBoard.evaluate(
    (canvas: HTMLCanvasElement) => canvas.toDataURL(),
  );
  const initialWork = await paintedWork.evaluate((canvas: HTMLCanvasElement) =>
    canvas.toDataURL(),
  );
  const staged = page.getByLabel("Piece in work area");
  await expect(staged.locator('option[value="90"]')).toHaveCount(1);
  const filter = button(page, "Filters");
  await filter.click();
  const dialog = page.getByRole("dialog", { name: "Filter pieces" });
  const choice = (name: string) => button(dialog, name);
  await expect(dialog.locator("legend")).toHaveText([
    "Edge",
    "Shape",
    "Status",
  ]);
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
  await choice("Corner").click();
  await choice("Edge").click();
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
  await expect(filter).toBeFocused();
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

test("Workshop loops select a whole group and clear on empty felt", async ({
  page,
  hasTouch,
}, info) => {
  test.skip(
    info.project.name === "compact-touch",
    "Short landscape viewport clips the scripted loop",
  );
  await start(page);
  const surface = work(page);
  const canvas = surface.locator("canvas");
  await canvas.evaluate((element) =>
    element.scrollIntoView({ block: "center" }),
  );
  const box = (await canvas.boundingBox())!;
  const points = [
    [350, 240],
    [575, 240],
    [575, 660],
    [350, 660],
    [350, 240],
  ].map(([x, y]) => ({
    x: box.x + (x * box.width) / 1200,
    y: box.y + (y * box.height) / 900,
  }));
  if (hasTouch) {
    const contact = async (type: string, { x, y }: (typeof points)[number]) => {
      await surface.evaluate(
        (target, { type, x, y }) => {
          const table = target.closest<HTMLElement>(".seeded-table")!;
          // Synthetic WebKit touch pointers have no native capture to acquire.
          const capture = table.setPointerCapture;
          table.setPointerCapture = () => {};
          try {
            target.dispatchEvent(
              new PointerEvent(type, {
                bubbles: true,
                isPrimary: true,
                pointerId: 99,
                pointerType: "touch",
                clientX: x,
                clientY: y,
              }),
            );
          } finally {
            table.setPointerCapture = capture;
          }
        },
        { type, x, y },
      );
    };
    await contact("pointerdown", points[0]);
    await expect(page.locator(".workshop-loop")).toBeVisible();
    for (const point of points.slice(1)) await contact("pointermove", point);
    await capture(page, info, "workshop-touch-loop");
    await contact("pointerup", points[0]);
  } else {
    await page.mouse.move(points[0].x, points[0].y);
    await page.mouse.down();
    for (const point of points.slice(1))
      await page.mouse.move(point.x, point.y, { steps: 3 });
    await capture(page, info, "workshop-pointer-loop");
    await page.mouse.up();
  }
  await expect(selected(page)).toHaveText("2 selected");
  await capture(page, info, "workshop-loop-result");
  const position = { x: box.width / 3, y: box.height / 3 };
  if (hasTouch) await canvas.tap({ position });
  else await canvas.click({ position });
  await expect(selected(page)).toHaveText("0 selected");
  await expect(page.getByText("2 connected")).toBeVisible();
});

test("Workshop evidence distinguishes single pieces, joins, selection and locks", async ({
  page,
}, info) => {
  test.skip(
    info.project.name === "compact-touch",
    "Captures cover the four review viewports",
  );
  await start(page, true);
  await capture(page, info, "workshop-zoomed-joined-and-loose", work(page));
  const board = button(page, "Puzzle board");
  await board.scrollIntoViewIfNeeded();
  const box = (await board.boundingBox())!;
  await board.click({
    position: { x: box.width * (0.5 - (20 * 2.5) / 1200), y: box.height / 2 },
  });
  await openSelectionTools(page);
  await expect(button(page, "Unlock")).toBeEnabled();
  await capture(page, info, "workshop-lock-control", button(page, "Unlock"));
  await hideMore(page);
  await board.press("Escape");
  const lockedPath = info.outputPath("workshop-zoomed-locked.png");
  await page.screenshot({
    path: lockedPath,
    scale: "device",
    clip: {
      x: box.x + box.width * 0.25,
      y: box.y + box.height * 0.25,
      width: box.width * 0.5,
      height: box.height * 0.5,
    },
  });
  await info.attach("workshop-zoomed-locked", {
    path: lockedPath,
    contentType: "image/png",
  });
  const staged = page.getByLabel("Piece in work area");
  await staged.selectOption("0");
  await expect(staged.locator("option:checked")).toContainText("group of 3");
  await expect(selected(page)).toHaveText("3 selected");
  await capture(page, info, "workshop-zoomed-selected-group", work(page));
  await staged.selectOption("90");
  await expect(selected(page)).toHaveText("1 selected");
  await capture(page, info, "workshop-zoomed-selected-piece", work(page));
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

test("Workshop Take out, tray, move and Spread out work with keyboard controls", async ({
  page,
}, info) => {
  await page.clock.install();
  await start(page, true);
  const snapshot = async () =>
    (
      (await table(page)) as {
        current: { layout: AttemptLayout; activity?: PlayActivity };
      }
    ).current;
  const layout = async () => (await snapshot()).layout;
  const original = await layout();
  const staged = page.getByLabel("Piece in work area");
  await staged.selectOption("0");
  await openSelectionTools(page);
  const takeOut = button(page, "Take out");
  await expect(takeOut).toBeEnabled();
  await capture(
    page,
    info,
    "workshop-organise-selected",
    page.locator(".workshop-selection-tools"),
  );
  await takeOut.press("Enter");
  await expect(page.locator(".group-feedback")).toContainText(
    "piece taken out",
  );
  await hideMore(page);
  await capture(page, info, "workshop-organise-after-split", work(page));
  const { layout: split, activity: batchActivity } = await snapshot();
  expect(batchActivity?.highestHelp).toBe("Unassisted");
  expect(batchActivity?.sessions.length).toBeGreaterThan(0);
  expect(
    split.groups.slice(0, 3).map(({ members, status }) => [members, status]),
  ).toEqual([
    [[0], "tray"],
    [[1], "unplaced"],
    [[30], "unplaced"],
  ]);

  await page.reload();
  await button(page, "Continue Guest table").click();
  await button(page, "Undo").press("Enter");
  await expect.poll(layout).toEqual(original);
  await button(page, "Redo").press("Enter");
  await expect.poll(layout).toEqual(split);
  expect((await snapshot()).activity?.sessions[0].startedAt).toBe(
    batchActivity!.sessions[0].startedAt,
  );

  await staged.selectOption("60");
  const priorSessions = (await snapshot()).activity!.sessions.length;
  const currentTime = await page.evaluate(() => Date.now());
  await page.clock.setSystemTime(currentTime + 31 * 60_000);
  await work(page).press("t");
  await expect(tray(page).first()).toHaveAccessibleName(/group of 3/);
  await capture(
    page,
    info,
    "workshop-organise-tray",
    page.getByRole("region", { name: "Loose pieces" }),
  );
  const { layout: inTray, activity: trayActivity } = await snapshot();
  expect(trayActivity?.sessions).toHaveLength(priorSessions + 1);
  expect(trayActivity?.highestHelp).toBe("Unassisted");
  expect(inTray.groups.find((group) => group.members[0] === 60)?.status).toBe(
    "tray",
  );
  await tray(page).first().press("Enter");
  await openSelectionTools(page);
  await button(page, "Move").press("Enter");
  await expect(work(page)).toBeFocused();
  await expect(button(page, "Cancel move")).toHaveCSS(
    "color",
    "rgb(35, 42, 69)",
  );
  await expect(button(page, "Cancel move")).toHaveCSS(
    "background-color",
    "rgb(255, 250, 241)",
  );
  await capture(
    page,
    info,
    "workshop-organise-move-target",
    page.getByRole("region", { name: "Work area" }),
  );
  await page.keyboard.press("Escape");
  await expect(button(page, "Tools")).toBeFocused();
  await expect(button(page, "Cancel move")).toBeHidden();
  await expect.poll(layout).toEqual(inTray);
  await openSelectionTools(page);
  await button(page, "Move").press("Enter");
  const marker = page.locator(".work-cursor");
  const startX = await marker.evaluate((element) =>
    parseFloat((element as HTMLElement).style.left),
  );
  await page.keyboard.press("ArrowRight");
  const smallStep = await marker.evaluate((element) =>
    parseFloat((element as HTMLElement).style.left),
  );
  await page.keyboard.press("Shift+ArrowRight");
  const largeStep = await marker.evaluate((element) =>
    parseFloat((element as HTMLElement).style.left),
  );
  expect(largeStep - smallStep).toBeGreaterThan(smallStep - startX);
  await page.keyboard.press("Enter");
  await expect(page.locator(".group-feedback")).toHaveText("Selection moved.");
  await capture(page, info, "workshop-organise-after-move", work(page));
  const moved = await layout();
  expect(moved.groups.find((group) => group.members[0] === 60)?.status).toBe(
    "unplaced",
  );
  await openSelectionTools(page);
  await button(page, "Spread out").press("Enter");
  await expect(page.locator(".group-feedback")).toHaveText(
    "3 pieces spread out.",
  );
  await capture(
    page,
    info,
    "workshop-organise-spread",
    page.locator(".workshop-selection-tools"),
  );
  await button(page, "Undo").press("Enter");
  await expect.poll(layout).toEqual(moved);
});

test("Workshop mixed lock selection announces skipped pieces", async ({
  page,
}, info) => {
  await start(page, true);
  const board = button(page, "Puzzle board");
  await board.scrollIntoViewIfNeeded();
  const box = (await board.boundingBox())!;
  await board.click({
    position: { x: box.width * (0.5 - (20 * 2.5) / 1200), y: box.height / 2 },
  });
  await expect(button(page, "Unlock")).toBeHidden();
  await openSelectionTools(page);
  await button(page, "Add or remove").press("Enter");
  await tray(page).first().press("Enter");
  await expect(selected(page)).toHaveText("2 selected");
  await board.press("l");
  const feedback = page.locator(".group-feedback");
  await expect(feedback).toHaveText(
    /Placed selection unlocked\. Skipped .* \(not placed\)\./,
  );
  await page.keyboard.press("l");
  await expect(feedback).toHaveText(
    /Placed selection locked\. Skipped .* \(not placed\)\./,
  );
  await openSelectionTools(page);
  await capture(
    page,
    info,
    "workshop-organise-lock",
    page.locator(".workshop-selection-tools"),
  );
  await page.evaluate(() => {
    document.documentElement.style.fontSize = "200%";
  });
  await openSelectionTools(page);
  await expect(button(page, "Take out")).toHaveAccessibleDescription(
    /Choose one unlocked group/,
  );
  await capture(
    page,
    info,
    "workshop-organise-200-percent",
    page.locator(".workshop-selection-tools"),
  );
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});

test("Workshop Alt-drag extracts just the grabbed member", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "desktop", "Mouse modifier and drag");
  await start(page);
  const canvas = work(page).locator("canvas");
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
  await expect(page.locator(".group-feedback")).toHaveText(/piece taken out/);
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
  await openSelectionTools(page);
  await button(page, "Add or remove").press("Enter");
  for (const tile of await tray(page).all()) await tile.press("Enter");
  await expect(selected(page)).toHaveText(`${pinned.length} selected`);
  await openSelectionTools(page);
  await button(page, "To tray").press("Enter");
  await expect(page.locator(".group-feedback")).toHaveText(
    "Selection sent to tray.",
  );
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

test("Workshop sorting areas restore their ordered contents and undo a transfer after reopening", async ({
  page,
  browserName,
}, info) => {
  const tab = browserName === "webkit" ? "Alt+Tab" : "Tab";
  await start(page, true, true);
  const layout = async () =>
    ((await table(page)) as { current: { layout: AttemptLayout } }).current
      .layout;
  const original = await layout();
  const staged = page.getByLabel("Piece in work area");
  const dialog = page.getByRole("dialog", { name: "Into area" });
  const submit = dialog.getByRole("button", { name: "File selection" });
  const open = async () => {
    await openSelectionTools(page);
    await button(page, "Into area…").press("Enter");
    await expect(dialog).toBeVisible();
    const tall = dialog.getByRole("button", { name: "Tall" });
    if (await tall.isVisible()) {
      await expect(tall).toHaveAttribute("aria-expanded", "false");
      await tall.click();
      await expect(tall).toHaveAttribute("aria-expanded", "true");
    }
  };
  const createArea = async (name: string, band: string, evidence = false) => {
    await open();
    await dialog.getByLabel("Name", { exact: true }).fill(name);
    await dialog.getByLabel("Colour band").selectOption(band);
    if (evidence) await capture(page, info, "sorting-area-creation");
    await submit.click();
    await expect(dialog).toBeHidden();
    await expect
      .poll(async () => (await layout()).areas?.at(-1)?.name)
      .toBe(name);
  };
  const board = button(page, "Puzzle board");
  const box = (await board.boundingBox())!;
  await board.click({
    position: { x: box.width * (0.5 - (20 * 2.5) / 1200), y: box.height / 2 },
  });
  await openSelectionTools(page);
  await button(page, "Add or remove").press("Enter");
  await staged.selectOption("0");
  await expect(selected(page)).toHaveText("4 selected");
  await openSelectionTools(page);
  const intoArea = button(page, "Into area…");
  await intoArea.press("Enter");
  await expect(dialog.getByLabel("Name", { exact: true })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(intoArea).toBeFocused();
  await expect(selected(page)).toHaveText("4 selected");
  expect(await layout()).toEqual(original);
  await createArea("Sandy bits", "Sand", true);
  await hideMore(page);
  const sortingArea = page.getByRole("region", {
    name: "Sorting areas",
    exact: true,
  });
  await expect(
    sortingArea.getByRole("button", { name: /Sandy bits, 3 pieces/ }),
  ).toBeVisible();
  await board.focus();
  await page.keyboard.press(tab);
  await expect(work(page)).toBeFocused();
  await page.keyboard.press(tab);
  await expect(button(page, /^Collapse Sandy bits/)).toBeFocused();
  await page.keyboard.press(`Shift+${tab}`);
  await expect(work(page)).toBeFocused();
  await showMore(page);
  const explore = page.getByText("Explore and place by cell", { exact: true });
  await explore.click();
  const cells = page.getByRole("form", { name: "Place by cell" });
  await expect(cells).toBeVisible();
  await cells
    .getByRole("combobox", { name: "Piece", exact: true })
    .selectOption("0");
  const members = cells.getByRole("combobox", { name: "Pieces in group" });
  await expect(members.locator("option")).toHaveCount(3);
  await expect(cells.locator("#cell-piece-details")).toContainText(
    /In Sandy bits.*Turned 90 degrees.*Group of 3.*Below: Piece/,
  );
  await members.selectOption("30");
  await expect(cells.locator("#cell-piece-details")).toContainText(
    /In Sandy bits.*Group of 3/,
  );
  await capture(page, info, "voiceover-area-group", cells);
  await explore.click();
  await hideMore(page);

  await expect(page.locator(".group-feedback")).toHaveText(
    /3 filed in Sandy bits\. Skipped .*\(locked\)/,
  );
  let saved = await layout();
  expect(saved.groups[0]).toMatchObject({
    members: [0, 1, 30],
    rotation: 1,
    status: "unplaced",
  });
  expect(saved.groups.find(({ status }) => status === "locked")).toEqual(
    original.groups.find(({ status }) => status === "locked"),
  );
  expect(saved.areas?.[0]).toMatchObject({
    anchors: [0],
    band: "Sand",
    collapsed: false,
  });

  await openSelectionTools(page);
  await button(page, "Clear selection").press("Enter");
  await staged.selectOption("60");
  await createArea("Coral", "Coral");
  await hideMore(page);
  await button(page, /^Collapse Sandy bits/).click();
  await expect
    .poll(async () => (await layout()).areas?.[0].collapsed)
    .toBe(true);
  saved = await layout();

  await page.reload();
  await button(page, "Continue Guest table").click();
  await expect(button(page, /^Expand Sandy bits/)).toBeVisible();
  expect(await layout()).toEqual(saved);

  await button(page, "Navigator").first().click();
  const find = button(page, "Find Sandy bits");
  await expect(find).toBeVisible();
  const expandNavigator = button(page, "Expand navigator drawer");
  if (await expandNavigator.isVisible()) await expandNavigator.click();
  await find.scrollIntoViewIfNeeded();
  await capture(page, info, "sorting-areas-workspace");
  await find.press("Enter");
  await expect(button(page, /^Expand Sandy bits/)).toBeFocused();
  await expect(page.locator("#app")).not.toHaveAttribute("aria-busy", "true");
  await expect(button(page, /^Expand Sandy bits/)).toBeFocused();
  await capture(
    page,
    info,
    "sorting-area-collapsed",
    page.getByRole("region", { name: "Work area", exact: true }),
  );
  await button(page, /^Expand Sandy bits/).press("Enter");
  await expect
    .poll(async () => (await layout()).areas?.[0].collapsed)
    .toBe(false);
  const beforeTransfer = await layout();
  expect(beforeTransfer.groups).toEqual(saved.groups);
  expect(beforeTransfer.areas?.[0].bounds).toEqual(saved.areas?.[0].bounds);
  await capture(
    page,
    info,
    "sorting-area-expanded",
    page.getByRole("region", { name: "Work area", exact: true }),
  );

  await staged.selectOption("0");
  await open();
  await dialog.getByLabel("Destination").selectOption({ label: "Coral" });
  await submit.click();
  await expect
    .poll(async () => (await layout()).areas?.map(({ anchors }) => anchors))
    .toEqual([[], [60, 0]]);
  const afterTransfer = await layout();
  expect(afterTransfer.groups.find(({ members }) => members[0] === 60)).toEqual(
    beforeTransfer.groups.find(({ members }) => members[0] === 60),
  );
  expect(afterTransfer.groups[0]).toMatchObject({
    members: [0, 1, 30],
    rotation: 1,
  });
  await page.reload();
  await button(page, "Continue Guest table").click();
  await button(page, "Undo").press("Enter");
  await expect.poll(layout).toEqual(beforeTransfer);
  await button(page, "Redo").press("Enter");
  await expect.poll(layout).toEqual(afterTransfer);

  await staged.selectOption("0");
  await page.evaluate(() => {
    document.documentElement.style.fontSize = "200%";
  });
  await open();
  const destination = dialog.getByLabel("Destination");
  const name = dialog.getByLabel("Name", { exact: true });
  const band = dialog.getByLabel("Colour band");
  const title = dialog.getByRole("heading", { name: "Into area" });
  const tall = dialog.getByRole("button", { name: "Tall" });
  const expectActionsInView = async () => {
    await expect(title).toBeInViewport({ ratio: 1 });
    await expect(submit).toBeInViewport({ ratio: 1 });
  };

  if (await tall.isVisible()) {
    await tall.press("Tab");
    await expect(destination).toBeFocused();
  } else {
    await destination.focus();
  }
  await expect(destination).toBeInViewport({ ratio: 1 });
  await expectActionsInView();
  await capture(page, info, "sorting-area-200-percent");
  await destination.press("Tab");
  await expect(name).toBeFocused();
  await expect(name).toBeInViewport({ ratio: 1 });
  await name.fill("Wide sky");
  await name.press("Tab");
  await expect(band).toBeFocused();
  await expect(band).toBeInViewport({ ratio: 1 });
  await band.selectOption("Blue");
  await expectActionsInView();
  await expect(submit).toBeEnabled();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});

test("scan a large tray, sort and place through explicit cell confirmation", async ({
  page,
  browserName,
}, info) => {
  await start(page, true, true);
  const snapshot = async () =>
    (
      (await table(page)) as {
        current: { layout: AttemptLayout; placed: number[]; boardHelp: object };
      }
    ).current;
  const original = await snapshot();
  await showMore(page);
  const launcher = button(page, "Scan pieces");
  const scan = page.getByRole("dialog", { name: "Scan pieces" });
  const options = scan.locator(".scan-options button");
  const heading = scan.getByRole("heading", { level: 3 });
  const pick = (name: string | RegExp) =>
    scan
      .getByRole("button", { name, exact: typeof name === "string" })
      .press("Enter");
  const open = async () => {
    await launcher.press("Enter");
    await expect(heading).toHaveText("Choose a region");
    await expect(heading).toBeFocused();
    await button(page, "Puzzle board").evaluate((board: HTMLButtonElement) =>
      board.focus(),
    );
    await expect(heading).toBeFocused();
  };
  const chooseNumber = async (number: number) => {
    for (let level = 0; level < 5; level++) {
      await expect.poll(() => options.count()).toBeLessThanOrEqual(8);
      if ((await heading.textContent()) === "Choose a piece") {
        await pick(new RegExp(`^Piece ${number},`));
        await expect(heading).toHaveText("Piece actions");
        await expect(heading).toBeFocused();
        return;
      }
      const containing = (await options.allTextContents()).find((label) => {
        const [first, last = first] = label.match(/\d+/g)!.map(Number);
        return first <= number && number <= last;
      });
      await pick(containing!);
    }
    throw new Error("Piece list did not narrow to individual pieces");
  };

  await launcher.scrollIntoViewIfNeeded();
  await capture(page, info, "switch-control-launcher");
  await open();
  await capture(page, info, "switch-control-regions");
  await pick(/^Tray \(/);
  await expect(
    scan.getByRole("button", { name: /^Middle pieces/ }),
  ).toBeVisible();
  await pick(/^All pieces \(/);
  await expect(heading).toHaveText("Choose a piece range");
  await capture(page, info, "switch-control-piece-ranges");
  await chooseNumber(750);
  await pick("Add to selection");
  await expect(scan.getByRole("status")).toHaveText("Piece selected.");
  await pick("To area…");
  const area = page.getByRole("dialog", { name: "Into area" });
  await area.getByLabel("Name", { exact: true }).fill("Coral bits");
  await capture(page, info, "switch-control-area");
  await area.getByRole("button", { name: "File selection" }).press("Enter");
  await expect(area).toBeHidden();
  await expect
    .poll(async () => (await snapshot()).layout.areas?.[0]?.anchors)
    .toEqual([749]);

  await open();
  await pick("Sorting areas");
  await pick("Coral bits (1)");
  await pick("Corner pieces (1)");
  await chooseNumber(750);
  await capture(page, info, "switch-control-actions");
  const details = scan.locator("#cell-piece-details");
  await pick("Turn piece right");
  await expect(details).toContainText("Turned 90 degrees.");
  for (const degrees of [180, 270, 0]) {
    await pick("Turn piece right");
    await expect(details).toContainText(`Turned ${degrees} degrees.`);
  }

  await pick("Place at…");
  const row = scan.getByRole("combobox", { name: "Row", exact: true });
  const column = scan.getByRole("combobox", { name: "Column", exact: true });
  const confirm = scan.getByRole("button", { name: "Place at this cell" });
  await expect(column).toBeHidden();
  await row.selectOption("25");
  await expect(scan.getByRole("status")).toHaveText("Choose a column.");
  await expect(confirm).toBeHidden();
  await column.selectOption("29");
  expect((await snapshot()).placed).toEqual(original.placed);
  const tab = browserName === "webkit" ? "Alt+Tab" : "Tab";
  await column.focus();
  await page.keyboard.press(tab);
  await expect(confirm).toBeFocused();
  await capture(page, info, "switch-control-confirm");
  await confirm.press("Enter");
  await expect(scan.getByRole("status")).toHaveText(
    "It doesn’t fit at row 25, column 29. Back in the tray.",
  );
  expect((await snapshot()).placed).toEqual(original.placed);
  await capture(page, info, "switch-control-wrong-cell");
  await column.selectOption("30");
  await confirm.press("Enter");
  await expect(scan.getByRole("status")).toHaveText(
    "Placed at row 25, column 30. 2 of 750 pieces placed. 748 remaining.",
  );
  await expect(confirm).toBeHidden();
  await expect(scan.locator(".cell-outcome")).toBeFocused();
  await capture(page, info, "switch-control-placed");
  const placed = await snapshot();
  expect(placed.placed).toContain(749);
  expect(placed.boardHelp).toEqual(original.boardHelp);
  expect(placed.layout.snap).toEqual(original.layout.snap);

  await page.keyboard.press("Escape");
  await expect(scan).toBeHidden();
  await expect(launcher).toBeFocused();
  await open();
  await pick(/^Board \(/);
  await pick("Explore cells");
  await row.selectOption("25");
  await column.selectOption("30");
  await expect(scan.locator("#cell-board-details")).toContainText(
    "Row 25, column 30: placed",
  );
  await expect(confirm).toBeHidden();
  await pick("Cancel");
  await expect(launcher).toBeFocused();
});

test("scan files an unselected group without replacing an unrelated selection", async ({
  page,
}) => {
  await start(page, true, true);
  await showMore(page);
  const scan = page.getByRole("dialog", { name: "Scan pieces" });
  const launch = () => button(page, "Scan pieces").press("Enter");
  const pick = (name: string | RegExp) =>
    scan
      .getByRole("button", { name, exact: typeof name === "string" })
      .press("Enter");

  await launch();
  await pick(/^Tray \(/);
  await pick(/^Corner pieces/);
  await pick(/^Piece 750,/);
  await pick("Add to selection");
  await pick("Cancel");
  await expect(selected(page)).toHaveText("1 selected");

  await launch();
  await pick(/^Table \(/);
  await pick(/^All pieces/);
  await pick(/^Group of 3, starting with Piece 1,/);
  await pick("To area… (3 pieces)");
  const area = page.getByRole("dialog", { name: "Into area" });
  await area.getByLabel("Name", { exact: true }).fill("Grouped pieces");
  await area.getByRole("button", { name: "File selection" }).press("Enter");
  await expect(area).toBeHidden();
  const savedArea = async () =>
    ((await table(page)) as { current: { layout: AttemptLayout } }).current
      .layout.areas?.[0];
  await expect
    .poll(savedArea)
    .toMatchObject({ name: "Grouped pieces", anchors: [0] });
  await expect(selected(page)).toHaveText("1 selected");

  await launch();
  await pick(/^Tray \(/);
  await pick(/^Corner pieces/);
  await pick(/^Piece 750,/);
  await pick("To area…");
  await area.getByRole("combobox", { name: "Destination" }).selectOption("0");
  await area.getByRole("button", { name: "File selection" }).press("Enter");
  await expect.poll(savedArea).toMatchObject({ anchors: [0, 749] });
  await expect(selected(page)).toHaveText("1 selected");
});

test("scan placement announces a failed save without losing the in-tab move", async ({
  page,
}) => {
  await start(page, true, true);
  await showMore(page);
  const sound = button(page, "Table sound");
  if ((await sound.getAttribute("aria-pressed")) === "false")
    await sound.click();
  const saved = async () => {
    const { current } = (await table(page)) as {
      current: { placed: number[]; sound: boolean };
    };
    return current;
  };
  await expect.poll(async () => (await saved()).sound).toBe(true);

  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (value, key) {
      if (this.name === "guest" && key === "table")
        throw new DOMException("Injected save fault", "QuotaExceededError");
      return put.call(this, value, key);
    };
    const start = OscillatorNode.prototype.start;
    OscillatorNode.prototype.start = function (when) {
      document.documentElement.dataset.placementTone = "played";
      return start.call(this, when);
    };
  });

  const scan = page.getByRole("dialog", { name: "Scan pieces" });
  const pick = (name: string | RegExp) => button(scan, name).press("Enter");
  await button(page, "Scan pieces").press("Enter");
  await pick(/^Tray \(/);
  await pick(/^Corner pieces/);
  await pick(/^Piece 750,/);
  await pick("Place at…");
  await scan
    .getByRole("combobox", { name: "Row", exact: true })
    .selectOption("25");
  await scan
    .getByRole("combobox", { name: "Column", exact: true })
    .selectOption("30");
  await pick("Place at this cell");

  const warning =
    "Placed at row 25, column 30. 2 of 750 pieces placed in this tab. 748 remaining. Changes are unsaved.";
  await expect(scan.getByRole("status")).toHaveText(warning);
  const outcome = scan.locator(".cell-outcome");
  await expect(outcome).toHaveText(warning);
  await expect(outcome).toBeFocused();
  await expect(button(scan, "Place at this cell")).toBeHidden();
  expect((await saved()).placed).toEqual([374]);
  await expect(page.locator("html")).not.toHaveAttribute("data-placement-tone");
});
