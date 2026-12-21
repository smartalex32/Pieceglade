import type { BoardHelp } from "../src/guest-save";
import { pinKey } from "../src/save-keys";
import {
  readSaveRecord as readRecord,
  resetPinRecord,
  seedSaveRecord,
} from "./save-fixtures";
import { expandPreferenceFields, openHomeSettings } from "./home-settings";
import { expect, test, type Locator, type Page } from "@playwright/test";
import type { PlayActivity } from "../src/active-play";
import type { Completion } from "../src/completions";
import {
  layoutPayload,
  openingRotation,
  type AttemptLayout,
} from "../src/attempt-layout";
import {
  createCut,
  hashText,
  seededEngineVersion,
  units,
} from "../src/seeded-cut";
import { createGroupOperations } from "../src/piece-groups";
import { hideMore, showMore } from "./seeded-helpers";
import { findGrid } from "../src/puzzle-grids";

type Snapshot = {
  id: string;
  artwork: string;
  grid: string;
  engineVersion: typeof seededEngineVersion;
  placed: number[];
  order: number[];
  artworkVersion: string;
  seed: number;
  layout?: AttemptLayout;
  checksum: string;
  boardHelp?: BoardHelp;
  activity?: PlayActivity;
};
type Record = {
  schema: number;
  revision: number;
  current: Snapshot;
  previous: Snapshot;
};
const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });
const combobox = (scope: Page | Locator, name: string) =>
  scope.getByRole("combobox", { name, exact: true });
const board = (page: Page) => button(page, "Puzzle board");
const work = (page: Page) => button(page, "Work surface");
const picker = (page: Page) => page.getByLabel("Piece in work area");
const placed = (page: Page) =>
  page.getByRole("status", { name: "Puzzle progress" });

const current = async (page: Page) =>
  (await readRecord<Record>(page, "table")).current;

async function setup(page: Page, picture = "Fern Creek") {
  await button(page, "See all 12 collections").click();
  await page
    .getByRole("navigation", { name: "Collections" })
    .getByRole("button", { name: /^Dinosaurs/ })
    .click();
  await button(page, `Play ${picture}`).click();
}

function checksum(snapshot: Snapshot) {
  const payload: unknown[] = [
    snapshot.id,
    snapshot.artwork,
    snapshot.grid,
    snapshot.engineVersion,
    snapshot.placed,
    snapshot.order,
    snapshot.artworkVersion,
    snapshot.seed,
    layoutPayload(snapshot.layout!),
  ];
  if (snapshot.boardHelp) {
    const { mode, snap, ghost, outlines, hints, peek } = snapshot.boardHelp;
    payload.push([mode, snap, ghost, outlines, hints, peek]);
  }
  return hashText(JSON.stringify(payload)).toString(16);
}

// Pin a Studio rules snapshot on the existing 3×2 fixture so work-surface
// geometry tests can keep their exact logical coordinates.
async function resumeAsStudio(page: Page) {
  const record = await readRecord<Record>(page, "table");
  const current = {
    ...record.current,
    boardHelp: { ...record.current.boardHelp!, mode: "Studio" as const },
  };
  current.checksum = checksum(current);
  await seedSaveRecord(page, "table", { ...record, current });
  await page.reload();
  await button(page, "Continue Guest table").click();
}

async function startTurning(page: Page, studio = false) {
  await page.goto("/");
  await setup(page);
  await button(page, "6 pieces, 3 columns by 2 rows").click();
  await page.getByText("More options", { exact: true }).click();
  await expect(
    page.getByRole("checkbox", { name: /Turn pieces/ }),
  ).not.toBeChecked();
  await page.getByRole("checkbox", { name: /Turn pieces/ }).check();
  await button(page, "Play 6 pieces").click();
  await expect(board(page)).toBeEnabled();
  if (studio) await resumeAsStudio(page);
  await showMore(page);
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
    await target.press("e");
    await expect(target).toHaveAccessibleName(new RegExp(`· ${next}°$`));
  }
}

test("drag joins at the stationary transform and carries a whole group to its board cells", async ({
  page,
}, info) => {
  // Keep the whole Studio tray and workspace in view for coordinate drags.
  if (info.project.name !== "desktop")
    await page.setViewportSize({ width: 820, height: 1180 });
  await startTurning(page, true);
  await combobox(page, "Snap").selectOption("Precise");
  await turnShelfTo(page, 1, 0);
  await button(page, "Work area").click();
  await at(work(page), 750, 450);
  await expect(picker(page).locator('option[value="1"]')).toHaveCount(1);
  const stationary = (await current(page)).layout!.groups[0];
  await turnShelfTo(page, 0, 0);
  await page.locator('[data-piece="0"]').press("Escape");
  await page.evaluate(() => window.scrollTo(0, 0));

  const workPoint = async (x: number, y: number) => {
    const box = (await work(page).locator("canvas").boundingBox())!;
    return {
      x: box.x + (x * box.width) / 1200,
      y: box.y + (y * box.height) / 900,
    };
  };
  const boardPoint = async () => {
    const box = (await board(page).locator("canvas").boundingBox())!;
    return { x: box.x + box.width / 2, y: box.y + box.height / 4 };
  };
  const held = page.locator(".seeded-held-piece");
  const grab = async (
    from: { x: number; y: number },
    to: { x: number; y: number },
  ) => {
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y);
    await expect(held).toBeVisible();
  };

  const shelfBox = (await page.locator('[data-piece="0"]').boundingBox())!;
  await grab(
    { x: shelfBox.x + shelfBox.width / 2, y: shelfBox.y + shelfBox.height / 2 },
    await workPoint(363, 458),
  );
  await page.mouse.up();
  await expect(page.locator(".connected-count")).toHaveText(
    "2 connected off the board",
  );
  await expect(page.locator(".group-feedback")).toHaveText("");
  const joined = (await current(page)).layout!.groups[0];
  const saved = await current(page);
  const ops = createGroupOperations(
    createCut(findGrid(saved.grid)!, saved),
    true,
  );
  expect(joined.members).toEqual([0, 1]);
  expect(ops.memberPosition(joined, 1)).toEqual(stationary.position);
  expect(joined.rotation).toBe(stationary.rotation);

  const [x, y] = stationary.position.map((value) => value / units);
  const anchor = await workPoint(x, y);
  // Off-centre grabs retain their offset from the touched member.
  await grab(
    { x: anchor.x + 5, y: anchor.y },
    { x: anchor.x + 25, y: anchor.y },
  );
  expect(
    await held.evaluate((canvas: HTMLCanvasElement) => {
      const ctx = canvas.getContext("2d")!;
      const y = Math.floor(canvas.height / 2);
      return [canvas.width / 4, (canvas.width * 3) / 4].every(
        (x) => ctx.getImageData(Math.floor(x), y, 1, 1).data[3] > 0,
      );
    }),
  ).toBe(true);
  expect(
    parseFloat(await held.evaluate((canvas) => canvas.style.left)),
  ).toBeCloseTo(anchor.x + 20, 0);
  await page.screenshot({
    path: info.outputPath("connected-group-carry.png"),
    scale: "css",
  });
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect(held).toHaveCount(0);
  expect((await current(page)).layout!.groups).toEqual([joined]);

  // A slow press and release selects the touched member rather than moving it.
  const refreshed = await workPoint(x, y);
  await page.mouse.click(refreshed.x, refreshed.y, { delay: 150 });
  await expect(picker(page)).toHaveValue("1");
  await work(page).press("e");
  await expect(picker(page).locator('option[value="1"]')).toHaveText(/90°/);
  const turned = (await current(page)).layout!.groups[0];
  expect(ops.memberPosition(turned, 1)).toEqual(stationary.position);
  await button(page, "Undo").press("Enter");
  await expect(picker(page).locator('option[value="1"]')).toHaveText(/0°/);
  await expect
    .poll(async () => (await current(page)).layout!.groups)
    .toEqual([joined]);
  await expect(button(page, "Undo")).toBeFocused();
  await button(page, "Redo").click();
  await expect(picker(page).locator('option[value="1"]')).toHaveText(/90°/);
  await expect
    .poll(async () => (await current(page)).layout!.groups)
    .toEqual([turned]);
  await picker(page).selectOption("1");

  await page.evaluate(() => window.scrollTo(0, 0));
  const cursor = await work(page)
    .locator(".work-cursor")
    .evaluate((marker) => ({
      x: parseFloat((marker as HTMLElement).style.left),
      y: parseFloat((marker as HTMLElement).style.top),
    }));
  await grab(await workPoint(cursor.x * 12, cursor.y * 9), await boardPoint());
  await page.mouse.up();
  expect((await current(page)).layout!.groups).toEqual([turned]);
  await expect(placed(page)).toHaveText("0 of 6 pieces placed");

  await picker(page).selectOption("1");
  await work(page).press("Shift+E");
  await expect(picker(page).locator('option[value="1"]')).toHaveText(/270°/);
  expect(
    ops.memberPosition((await current(page)).layout!.groups[0], 1),
  ).toEqual(stationary.position);
  await work(page).press("e");
  await expect(picker(page).locator('option[value="1"]')).toHaveText(/0°/);
  await expect
    .poll(async () => (await current(page)).layout!.groups)
    .toEqual([joined]);
  await page.reload();
  await button(page, "Continue Guest table").click();
  await expect(board(page)).toBeEnabled();
  await showMore(page);
  await expect(picker(page).locator('option[value="1"]')).toHaveText(/0°/);
  await expect
    .poll(async () => (await current(page)).layout!.groups)
    .toEqual([joined]);

  await page.evaluate(() => window.scrollTo(0, 0));
  await grab(await workPoint(x, y), await workPoint(x, y + 100));
  await page.mouse.up();
  await expect
    .poll(async () => (await current(page)).layout!.groups[0].position[1])
    .toBeGreaterThan(joined.position[1] + 90 * units);
  const moved = (await current(page)).layout!.groups[0];
  expect(moved.members).toEqual(joined.members);
  const [movedX, movedY] = ops
    .memberPosition(moved, 1)!
    .map((value) => value / units);

  await page.reload();
  await button(page, "Continue Guest table").click();
  await expect(board(page)).toBeEnabled();
  await showMore(page);
  await expect
    .poll(async () => (await current(page)).layout!.groups)
    .toEqual([moved]);
  const checkpoint = await readRecord<Record>(page, "table");
  await page.evaluate(() => window.scrollTo(0, 0));
  const start = await workPoint(movedX, movedY);
  const end = await boardPoint();
  if (info.project.name === "compact-touch") {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [start],
    });
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [{ x: end.x, y: end.y + 24 }],
    });
    await expect(held).toBeVisible();
    expect(
      parseFloat(await held.evaluate((canvas) => canvas.style.top)),
    ).toBeCloseTo(end.y, 0);
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchEnd",
      touchPoints: [],
    });
    await cdp.detach();
  } else {
    await grab(start, end);
    await page.screenshot({
      path: info.outputPath("connected-group-over-board.png"),
      scale: "css",
    });
    await page.mouse.up();
  }
  await expect(placed(page)).toHaveText("2 of 6 pieces placed");
  await expect.poll(async () => (await current(page)).placed).toEqual([0, 1]);
  const { activity: dragActivity, ...byDrag } = await current(page);
  expect(dragActivity?.highestHelp).toBeDefined();
  await button(page, "Undo").press("Enter");
  await expect(placed(page)).toHaveText("0 of 6 pieces placed");
  await expect(page.locator(".connected-count")).toHaveText(
    "2 connected off the board",
  );
  await expect
    .poll(async () => (await current(page)).layout!.groups)
    .toEqual([moved]);
  await button(page, "Redo").press("Enter");
  await expect(placed(page)).toHaveText("2 of 6 pieces placed");
  await expect
    .poll(async () => {
      const { activity: _, ...boardState } = await current(page);
      return boardState;
    })
    .toEqual(byDrag);
  await page.screenshot({
    path: info.outputPath("connected-group-placed.png"),
    scale: "css",
  });

  await seedSaveRecord(page, "table", checkpoint);
  await page.reload();
  await button(page, "Continue Guest table").click();
  await expect(board(page)).toBeEnabled();
  await showMore(page);
  await picker(page).selectOption("1");
  await at(board(page), 600, 225);
  await expect(placed(page)).toHaveText("2 of 6 pieces placed");
  await expect
    .poll(async () => {
      const { activity: _, ...boardState } = await current(page);
      return boardState;
    })
    .toEqual(byDrag);

  for (let piece = 2; piece < 6; piece++) {
    await turnShelfTo(page, piece, 0);
    await at(
      board(page),
      200 + (piece % 3) * 400,
      225 + Math.floor(piece / 3) * 450,
    );
    await expect(placed(page)).toHaveText(`${piece + 1} of 6 pieces placed`);
  }
  await expect(page.locator(".finish")).toBeVisible();
  const finishes = await readRecord<{ records: { [id: string]: Completion } }>(
    page,
    "completions:table",
  );
  expect(Object.values(finishes.records)).toEqual([
    expect.objectContaining({
      attemptId: byDrag.id,
      pieces: 6,
      rules: { turning: true },
    }),
  ]);
});

test("turned neighbours join off-board, survive archive/resume and place intact", async ({
  page,
}, info) => {
  if (info.project.name === "tablet")
    await page.setViewportSize({ width: 820, height: 1180 });
  await startTurning(page, true);
  const original = await current(page);
  for (const piece of [0, 1, 2]) {
    await expect(page.locator(`[data-piece="${piece}"]`)).toHaveAccessibleName(
      new RegExp(`· ${openingRotation(original.seed, piece) * 90}°$`),
    );
  }
  await combobox(page, "Snap").selectOption("Precise");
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
  await expect(page.locator(".connected-count")).toHaveText(
    "0 connected off the board",
  );

  await picker(page).selectOption("1");
  await work(page).press("q");
  await expect(picker(page).locator('option[value="1"]')).toHaveText(/· 0°/);
  // 100 logical pixels is outside Precise range for a 400 px cell.
  await at(work(page), 740, 550);
  await expect(picker(page)).toHaveValue("");
  await expect(page.locator(".connected-count")).toHaveText(
    "0 connected off the board",
  );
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
  await expect(page.locator(".connected-count")).toHaveText(
    "2 connected off the board",
  );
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
  await showMore(page);
  await page.reload();
  await button(page, "See all 12 collections").click();
  await page
    .getByRole("navigation", { name: "Collections" })
    .getByRole("button", { name: /^Dinosaurs/ })
    .click();
  await button(page, "Continue Fern Creek").click();
  await page.getByRole("button", { name: /Resume attempt/ }).click();
  await expect(board(page)).toBeEnabled();
  await showMore(page);
  await expect(combobox(page, "Snap")).toHaveValue("Precise");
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
  await expect(page.locator(".connected-count")).toHaveText(
    "0 connected off the board",
  );
  await page.reload();
  await button(page, "Continue Guest table").click();
  await expect(placed(page)).toHaveText("2 of 6 pieces placed");

  const record = await readRecord<Record>(page, "table");
  const malformed = { ...record.current, placed: [] };
  malformed.checksum = checksum(malformed);
  await seedSaveRecord(page, "table", { ...record, current: malformed });
  await page.reload();
  await button(page, "Continue Guest table").click();
  await showMore(page);
  await expect(page.locator(".connected-count")).toHaveText(
    "2 connected off the board",
  );
  await expect(placed(page)).toHaveText("0 of 6 pieces placed");
});

test("turn buttons commit one quarter or half turn and cancel a moving hold", async ({
  page,
  browserName,
}) => {
  await startTurning(page);
  await hideMore(page);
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
  await seedSaveRecord(page, "players", roster);
  await page.reload();
  await setup(page);
  await page.getByText("More options", { exact: true }).click();
  const turning = page.getByRole("checkbox", { name: /Turn pieces/ });
  await expect(turning).toBeChecked();
  await turning.uncheck();
  await button(page, "Play 4 pieces").click();
  await expect(board(page)).toBeEnabled();
  await showMore(page);
  await expect(button(page, "Turn right")).toHaveCount(0);
  await expect(combobox(page, "Snap")).toHaveValue("Precise");

  await combobox(page, "Snap").selectOption("Gentle");
  await expect
    .poll(
      async () =>
        (await readRecord<Record>(page, "table:mia")).current.layout?.snap,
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
  await showMore(page);
  await expect(button(page, "Turn right")).toHaveCount(0);
  await expect(combobox(page, "Snap")).toHaveValue("Gentle");

  // A fresh attempt can restore the profile's default-on rule.
  await button(page, "Home").click();
  await setup(page, "Dino Valley");
  await page.getByText("More options", { exact: true }).click();
  await expect(turning).toBeChecked();
  await button(page, "Play 4 pieces").click();
  await expect(board(page)).toBeEnabled();
  await showMore(page);
  await combobox(page, "Snap").selectOption("Normal");
  const key = "table:mia";
  await expect
    .poll(
      async () => (await readRecord<Record>(page, key)).current.layout?.snap,
    )
    .toBe("Normal");
  await seedSaveRecord(page, "players", {
    ...roster,
    profiles: [
      { ...profile, help: { ...profile.help, turning: false, snap: "Gentle" } },
    ],
  });
  await page.reload();
  await button(page, "Continue puzzle").click();
  await expect(board(page)).toBeEnabled();
  await showMore(page);
  await expect(button(page, "Turn right")).toBeVisible();
  await expect(combobox(page, "Snap")).toHaveValue("Normal");

  // With the profile active but no current attempt, the home starter still uses v1.
  await seedSaveRecord(page, "players", {
    ...roster,
    profiles: [{ ...profile, id: "new" }],
    active: "new",
  });
  await page.reload();
  await button(page, "Play Dino Valley").click();
  await expect(button(page, "Top left space")).toBeVisible();
  expect((await readRecord<Record>(page, "table:new")).current).toMatchObject({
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
      await openHomeSettings(page);
      await button(page, "Player preferences").click();
      await expandPreferenceFields(page);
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
    await button(page, "Play 6 pieces").click();
    await expect(board(page)).toBeEnabled();
    if (info.project.name === "tablet")
      await page.setViewportSize({ width: 820, height: 1180 });
    await resumeAsStudio(page);
    await showMore(page);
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
    await expect(page.locator(".connected-count")).toHaveText(
      "2 connected off the board",
    );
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
    await showMore(page);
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
  test.slow();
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
    await button(page, `Play ${count} pieces`).click();
    await expect(board(page)).toBeEnabled();
    await showMore(page);
    await expect(combobox(page, "Snap")).toHaveValue("Normal");
    const first = page.locator("[data-piece]").first();
    const piece = Number(await first.getAttribute("data-piece"));
    async function aimAtPiece() {
      const target = board(page);
      for (let col = 0; col < piece % cols; col++)
        await target.press("ArrowRight");
      for (let row = 0; row < Math.floor(piece / cols); row++)
        await target.press("ArrowDown");
    }
    await first.press("Enter");
    await aimAtPiece();
    await board(page).press("Enter");
    await expect(placed(page)).toHaveText(`1 of ${count} pieces placed`);
    const lock = button(
      page,
      mode === "Workshop" ? "Lock" : "Lock placed group",
    );
    const unlock = button(
      page,
      mode === "Workshop" ? "Unlock" : "Unlock placed group",
    );
    if (mode === "Workshop") await board(page).press("Enter");
    await lock.click();
    await expect(unlock).toBeEnabled();
    expect((await current(page)).layout?.groups[0].status).toBe("locked");

    await page.reload();
    await button(page, "Continue Guest table").click();
    await expect(board(page)).toBeEnabled();
    await showMore(page);
    await aimAtPiece();
    if (mode === "Workshop") await board(page).press("Enter");
    await expect(unlock).toBeEnabled();
    await board(page).press("l");
    await expect(lock).toBeEnabled();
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

async function openPlayPermissions(page: Page) {
  await openHomeSettings(page);
  await button(page, "Play permissions").click();
  await button(page, "Start two-second wait").click();
  await button(page, "Continue to reading check").click();
  const word = await page.locator("#gate-question strong").textContent();
  const digits: { [word: string]: string } = {
    two: "2",
    four: "4",
    seven: "7",
    nine: "9",
  };
  await button(page, digits[word!]).press("Enter");
  return page.getByRole("dialog", { name: "Play permissions" });
}

test("#20 applies current permission floors across tabs and keeps the open cut and choices", async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== "desktop", "Two open tabs");
  await page.goto("/");
  await expect(button(page, "Just play")).toBeVisible();
  await seedSaveRecord(page, "players", {
    schema: 1,
    active: "mia",
    profiles: [
      {
        id: "mia",
        name: "Mia",
        avatar: "Rabbit",
        pinnedMode: "Studio",
        help: {
          pieces: 6,
          turning: true,
          snap: "Precise",
          ghost: "Off",
          hints: false,
        },
      },
    ],
  });
  await page.reload();
  const parent = await context.newPage();
  await parent.goto("/");
  await setup(page);
  await button(page, "Play 6 pieces").click();
  await expect(board(page)).toBeEnabled();
  await showMore(page);
  await expect(button(page, "Turn right")).toBeVisible();
  await expect(button(page, "Hint")).toBeDisabled();
  const cut = await board(page).getAttribute("data-cut");
  const key = "table:mia";
  const original = (await readRecord<Record>(page, key)).current;

  let permissions = await openPlayPermissions(parent);
  await combobox(permissions, "Maximum pieces").selectOption("4");
  await permissions.getByLabel("Allow turning on new puzzles").uncheck();
  await permissions.getByLabel("Allow timer display").uncheck();
  await combobox(permissions, "Minimum snap").selectOption("Gentle");
  await permissions.getByLabel("Keep at least a Faint ghost").check();
  await combobox(permissions, "Hints").selectOption("required");
  await button(parent, "Save permissions").click();
  await expect(permissions).toBeHidden();

  await expect(
    page.getByText("Started before the piece limit.", { exact: false }),
  ).toBeVisible();
  await expect(page.locator(".effective-help")).toContainText(
    "Gentle snap · Faint ghost · hints on",
  );
  await expect(combobox(page, "Snap")).toHaveValue("Precise");
  await expect(button(page, "Hint")).toBeEnabled();
  await button(page, "Hint").click();
  await expect(page.locator(".board-hint")).toContainText("Try row");
  expect((await readRecord<Record>(page, key)).current).toEqual(original);

  await button(page, "Hint").focus();
  permissions = await openPlayPermissions(parent);
  await combobox(permissions, "Hints").selectOption("off");
  await button(parent, "Save permissions").click();
  await expect(button(page, "Hint")).toBeDisabled();
  await expect(page.getByText("Help settings", { exact: true })).toBeFocused();
  await expect(page.locator(".board-hint")).toBeEmpty();
  permissions = await openPlayPermissions(parent);
  await combobox(permissions, "Hints").selectOption("required");
  await button(parent, "Save permissions").click();
  await expect(button(page, "Hint")).toBeEnabled();

  await page.getByText("Help settings", { exact: true }).click();
  await expect(page.getByLabel("Show timer")).toBeDisabled();
  await expect(combobox(page, "Ghost").getByRole("option")).toHaveText([
    "Off",
    "Faint",
  ]);
  await combobox(page, "Ghost").selectOption("Faint");
  await expect(page.locator(".effective-help")).toContainText("Faint ghost");
  await page.getByLabel("Outlines", { exact: true }).uncheck();
  await page.getByLabel("Reference picture available").uncheck();
  await expect(button(page, "Reference picture")).toBeHidden();

  await page.reload();
  await button(page, "Continue puzzle").click();
  await expect(board(page)).toHaveAttribute("data-cut", cut!);
  await expect(button(page, "Turn right")).toBeVisible();
  await expect(button(page, "Reference picture")).toBeHidden();
  await expect(page.locator(".effective-help")).toContainText(
    "Gentle snap · Faint ghost · hints on",
  );
  expect((await readRecord<Record>(page, key)).current.id).toBe(original.id);

  await button(page, "Home").click();
  await button(page, "Puzzle details").click();
  await button(page, "New shuffle").click();
  await expect(page.locator(".picture-feedback")).toContainText(
    "above the current piece limit",
  );
  expect((await readRecord<Record>(page, key)).current.id).toBe(original.id);
  await button(page, "Choose a puzzle size").click();
  const setupDialog = page.getByRole("dialog");
  await expect(
    setupDialog.getByRole("button", { name: "Play 4 pieces" }),
  ).toBeEnabled();
  await setupDialog.getByText("More options").click();
  await expect(
    setupDialog.getByRole("button", { name: "6 pieces, 3 columns by 2 rows" }),
  ).toBeDisabled();
  await expect(setupDialog.getByLabel(/Turn pieces/)).toBeDisabled();
  await setupDialog
    .getByRole("button", { name: "Play 4 pieces", exact: true })
    .click();
  await expect(button(page, "Turn right")).toHaveCount(0);

  await page.getByRole("button", { name: /Switch player/ }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: /^Guest/ })
    .click();
  await setup(page);
  await expect(button(page, "6 pieces, 3 columns by 2 rows")).toBeEnabled();
  await button(page, "6 pieces, 3 columns by 2 rows").click();
  await button(page, "Play 6 pieces").click();
  await expect(page.locator(".effective-help")).toContainText(
    "Gentle snap · Faint ghost · hints on",
  );
  expect((await readRecord<Record>(page, "table")).current.grid).toBe("3x2");
});

test("#20 keeps an explicit snap when the pinned mode and grid mode differ", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "desktop", "Persists within a named profile");
  await page.goto("/");
  await expect(button(page, "Just play")).toBeVisible();
  await seedSaveRecord(page, "players", {
    schema: 1,
    active: "mia",
    profiles: [
      {
        id: "mia",
        name: "Mia",
        avatar: "Rabbit",
        pinnedMode: "Studio",
        help: { pieces: 6, snap: "Gentle" },
      },
    ],
  });
  await page.reload();
  await setup(page);
  await button(page, "Play 6 pieces").click();
  await expect(board(page)).toBeEnabled();
  await showMore(page);
  await expect(button(page, "Reference picture")).toBeVisible();
  await expect(combobox(page, "Snap")).toHaveValue("Gentle");
  const saved = (await readRecord<Record>(page, "table:mia")).current;
  expect(saved.layout?.snap).toBe("Gentle");

  await page.reload();
  await button(page, "Continue puzzle").click();
  await expect(board(page)).toBeEnabled();
  await showMore(page);
  await expect(combobox(page, "Snap")).toHaveValue("Gentle");
  await selectShelf(page, 0);
  await at(board(page), 200, 225);
  await expect(placed(page)).toHaveText("1 of 6 pieces placed");
  await combobox(page, "Snap").selectOption("Precise");
  await button(page, "Undo").click();
  await expect(placed(page)).toHaveText("0 of 6 pieces placed");
  await expect(combobox(page, "Snap")).toHaveValue("Precise");
});

test("#20 rejects stale setup rules and a stale permissions PIN revision", async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== "desktop", "Two open tabs");
  await page.goto("/");
  await expect(button(page, "Just play")).toBeVisible();
  await seedSaveRecord(page, "players", {
    schema: 1,
    active: "mia",
    profiles: [{ id: "mia", name: "Mia", avatar: "Rabbit" }],
  });
  await page.reload();
  await setup(page);
  await button(page, "6 pieces, 3 columns by 2 rows").click();

  const parent = await context.newPage();
  await parent.goto("/");
  let permissions = await openPlayPermissions(parent);
  await combobox(permissions, "Maximum pieces").selectOption("4");
  await button(parent, "Save permissions").click();
  await expect(permissions).toBeHidden();
  await button(page, "Play 6 pieces").click();
  await expect(page.locator(".picture-feedback")).toContainText(
    "above the current piece limit",
  );
  expect(await readRecord(page, "table:mia")).toBeUndefined();

  permissions = await openPlayPermissions(parent);
  await combobox(permissions, "Maximum pieces").selectOption("12");
  await seedSaveRecord(page, pinKey, resetPinRecord);
  await button(parent, "Save permissions").click();
  await expect(permissions.locator(".player-feedback")).toContainText(
    /PIN.*changed/i,
  );
  expect(await readRecord(page, "players")).toMatchObject({
    profiles: [{ permissions: { maxPieces: 4 } }],
  });
});

for (const appearance of ["playful", "adventure", "classic"] as const) {
  test(`#20 bounds a pinned Playroom shelf at 4,000 pieces at 200% text size in ${appearance}`, async ({
    page,
  }, info) => {
    test.skip(info.project.name !== "desktop", "Bounded desktop layout check");
    await page.goto("/");
    await expect(button(page, "Just play")).toBeVisible();
    await seedSaveRecord(page, "players", {
      schema: 1,
      active: "mia",
      profiles: [
        {
          id: "mia",
          name: "Mia",
          avatar: "Rabbit",
          look: { appearance },
          pinnedMode: "Playroom",
          help: { pieces: 4000 },
        },
      ],
    });
    await page.reload();
    await setup(page);
    await button(page, "Play 4,000 pieces").click();
    await expect(board(page)).toBeEnabled();
    await showMore(page);
    await expect(page.locator("[data-piece]")).toHaveCount(12);
    await expect(button(page, "Peek")).toHaveCount(0);
    await page.evaluate(() => {
      document.documentElement.style.fontSize = "200%";
    });
    await expect(page.locator(".effective-help")).toContainText("Gentle snap");
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(await page.evaluate(() => innerWidth));
  });
}

test("#20 a finished board opens under its original rules while Again obeys current limits", async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== "desktop", "Two open tabs");
  await page.goto("/");
  await expect(button(page, "Just play")).toBeVisible();
  await seedSaveRecord(page, "players", {
    schema: 1,
    active: "mia",
    profiles: [
      { id: "mia", name: "Mia", avatar: "Rabbit", help: { pieces: 6 } },
    ],
  });
  await page.reload();
  await setup(page);
  await button(page, "Play 6 pieces").click();
  await expect(board(page)).toBeEnabled();
  await showMore(page);
  for (let piece = 0; piece < 6; piece++) {
    await selectShelf(page, piece);
    await at(
      board(page),
      ((piece % 3) + 0.5) * 400,
      (Math.floor(piece / 3) + 0.5) * 450,
    );
    await expect(placed(page)).toHaveText(`${piece + 1} of 6 pieces placed`);
  }
  const original = (await readRecord<Record>(page, "table:mia")).current;
  const parent = await context.newPage();
  await parent.goto("/");
  const permissions = await openPlayPermissions(parent);
  await combobox(permissions, "Maximum pieces").selectOption("4");
  await button(parent, "Save permissions").click();
  await expect(permissions).toBeHidden();
  await button(page, "Again").click();
  await expect(page.locator(".save-note")).toContainText(
    "above the current piece limit",
  );
  expect((await readRecord<Record>(page, "table:mia")).current).toEqual(
    original,
  );
  await page.reload();
  await button(page, "Continue puzzle").click();
  await expect(button(page, "Choose a puzzle size")).toBeVisible();
  await expect(button(page, "Again")).toHaveCount(0);
  expect((await readRecord<Record>(page, "table:mia")).current).toEqual(
    original,
  );
});

test("a turned piece returned to the Playroom tray can be turned and placed by cell", async ({
  page,
}) => {
  await startTurning(page);
  const record = await readRecord<Record>(page, "table");
  const staged = {
    ...record.current,
    layout: {
      ...record.current.layout!,
      groups: [
        {
          members: [0],
          rotation: 1,
          position: [340 * units, 450 * units],
          status: "unplaced",
        },
      ],
    } satisfies AttemptLayout,
  };
  staged.checksum = checksum(staged);
  await seedSaveRecord(page, "table", { ...record, current: staged });
  await page.reload();
  await button(page, "Continue Guest table").click();
  await showMore(page);
  await expect(page.locator('[data-piece="0"]')).toHaveAccessibleName(/90°$/);

  await page.getByText("Explore and place by cell", { exact: true }).click();
  const cells = page.getByRole("form", { name: "Place by cell" });
  const details = cells.locator("#cell-piece-details");
  const place = cells.getByRole("button", { name: "Place at this cell" });
  await combobox(cells, "Piece").selectOption("0");
  await combobox(cells, "Row").selectOption("1");
  await combobox(cells, "Column").selectOption("1");
  await place.click();
  await expect(cells.getByRole("status")).toHaveText(
    "Turn it upright before placing at row 1, column 1. Back in the tray.",
  );
  await expect(details).toContainText("In the tray. Turned 90 degrees.");
  for (const angle of [180, 270, 0]) {
    await cells.getByRole("button", { name: "Turn piece right" }).click();
    await expect(details).toContainText(
      `In the tray. Turned ${angle} degrees.`,
    );
  }
  await place.click();
  await expect(placed(page)).toContainText("Placed at row 1, column 1.");
  await expect.poll(async () => (await current(page)).placed).toEqual([0]);
});
