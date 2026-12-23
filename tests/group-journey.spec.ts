import type { BoardHelp } from "../src/guest-save";
import { pinKey } from "../src/save-keys";
import { chooseSetupSize } from "./seeded-helpers";
import {
  readSaveRecord as readRecord,
  resetPinRecord,
  seedSaveRecord,
} from "./save-fixtures";
import { openHomeSettings } from "./home-settings";
import { expect, test, type Locator, type Page } from "./layout-test";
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
import {
  hideMore,
  showMore,
  tapPuzzleAt,
  reshuffleFinishedPicture,
} from "./seeded-helpers";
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
async function openPuzzleSettings(page: Page) {
  await button(page, "Settings").click();
  return page.getByRole("dialog", { name: "Settings" });
}

async function expectNoSnapControl(page: Page) {
  const dialog = await openPuzzleSettings(page);
  await expect(
    dialog.getByRole("switch", { name: "Forgiving snap" }),
  ).toHaveCount(0);
  await dialog.getByRole("button", { name: "Done" }).click();
}
const board = (page: Page) => button(page, "Puzzle board");
const picker = (page: Page) => page.getByLabel("Piece on board");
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
    layout: { ...record.current.layout!, snap: "Normal" as const },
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

async function at(target: ReturnType<typeof board>, x: number, y: number) {
  const canvas = target.locator(".board-layer > canvas").first();
  const fraction = { x: x / 1200, y: y / 900 };
  if (await target.evaluate(() => navigator.maxTouchPoints > 0))
    await tapPuzzleAt(canvas, fraction);
  else {
    const box = (await canvas.boundingBox())!;
    await canvas.click({
      position: { x: box.width * fraction.x, y: box.height * fraction.y },
    });
  }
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

test("pieces join on the board, move together, and finalize at their cells", async ({
  page,
}, info) => {
  if (info.project.name !== "desktop")
    await page.setViewportSize({ width: 1180, height: 820 });
  await startTurning(page, true);

  await turnShelfTo(page, 1, 0);
  await at(board(page), 750, 450);
  const staged = picker(page);
  await expect(staged.locator('option[value="1"]')).toHaveCount(1);
  const stationary = (await current(page)).layout!.groups[0];
  await turnShelfTo(page, 0, 0);
  await at(board(page), 363, 458);
  await expect(staged.locator('option[value="1"]')).toContainText("group of 2");
  await expect(placed(page)).toHaveText("0 of 6 pieces placed");
  const stored = await current(page);
  const joined = stored.layout!.groups[0];
  const ops = createGroupOperations(
    createCut(findGrid(stored.grid)!, stored),
    true,
  );
  expect(joined.members).toEqual([0, 1]);
  expect(ops.memberPosition(joined, 1)).toEqual(stationary.position);

  await staged.selectOption("1");
  await at(board(page), 750, 550);
  await expect
    .poll(async () => (await current(page)).layout!.groups[0].position[1])
    .toBeGreaterThan(joined.position[1] + 90 * units);
  const moved = (await current(page)).layout!.groups[0];
  expect(moved.members).toEqual(joined.members);

  await page.reload();
  await button(page, "Continue Guest table").click();
  await expect(board(page)).toBeEnabled();
  await expect(staged.locator('option[value="1"]')).toContainText("group of 2");
  expect((await current(page)).layout!.groups).toEqual([moved]);

  await board(page).scrollIntoViewIfNeeded();
  const box = (await board(page).boundingBox())!;
  const [x, y] = ops.memberPosition(moved, 1)!;
  const start = {
    x: box.x + ((x / units) * box.width) / 1200,
    y: box.y + ((y / units) * box.height) / 900,
  };
  await page.mouse.move(start.x + 4, start.y);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 4, box.y + box.height / 4, {
    steps: 5,
  });
  await expect(page.locator(".seeded-held-piece")).toBeVisible();
  await page.screenshot({
    path: info.outputPath("connected-group-carry.png"),
    scale: "css",
  });
  await page.mouse.up();
  await expect(placed(page)).toHaveText("2 of 6 pieces placed");
  await expect(staged).toBeHidden();
  await button(page, "Undo").click();
  await expect(placed(page)).toHaveText("0 of 6 pieces placed");
  await expect(staged.locator('option[value="1"]')).toContainText("group of 2");
  expect((await current(page)).layout!.groups).toEqual([moved]);
  await button(page, "Redo").click();
  await expect(placed(page)).toHaveText("2 of 6 pieces placed");
});

test("turned neighbours join on the board, survive archive/resume and place intact", async ({
  page,
}, info) => {
  if (info.project.name === "tablet")
    await page.setViewportSize({ width: 1180, height: 820 });
  await startTurning(page, true);
  const original = await current(page);
  for (const piece of [0, 1, 2]) {
    await expect(page.locator(`[data-piece="${piece}"]`)).toHaveAccessibleName(
      new RegExp(`· ${openingRotation(original.seed, piece) * 90}°$`),
    );
  }

  await expect
    .poll(async () => (await current(page)).layout?.snap)
    .toBe("Normal");
  await turnShelfTo(page, 0, 0);
  await at(board(page), 340, 450);
  await expect(picker(page)).toBeVisible();
  const stationary = (await current(page)).layout!.groups[0].position;
  await turnShelfTo(page, 1, 1);
  await at(board(page), 740, 450);
  await expect(picker(page).locator("option")).toHaveCount(3);
  await expect(
    picker(page).getByRole("option", { name: /group of/ }),
  ).toHaveCount(0);

  await picker(page).selectOption("1");
  await board(page).press("q");
  await expect(picker(page).locator('option[value="1"]')).toHaveText(/· 0°/);
  // A 125 px offset exceeds Normal snap for a 400 px cell.
  await at(board(page), 740, 575);
  await expect(picker(page)).toHaveValue("");
  await expect(
    picker(page).getByRole("option", { name: /group of/ }),
  ).toHaveCount(0);
  await picker(page).selectOption("1");
  await at(board(page), 740, 450);
  await expect(picker(page).locator('option[value="1"]')).toContainText(
    "group of 2",
  );
  await expect(placed(page)).toHaveText("0 of 6 pieces placed");

  await picker(page).selectOption("1");
  await board(page).press("e");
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
  await expectNoSnapControl(page);
  await expect(picker(page).locator('option[value="1"]')).toHaveText(
    /90°.*group of 2/,
  );
  expect((await current(page)).layout).toEqual(turned);

  await picker(page).selectOption("1");
  await board(page).press("q");
  await expect(picker(page).locator('option[value="0"]')).toHaveText(
    /· 0°.*group of 2/,
  );
  await at(board(page), 740, 570);
  await expect(picker(page)).toHaveValue("");
  const moved = (await current(page)).layout!.groups[0];
  expect(moved.members).toEqual([0, 1]);
  expect(moved.position[1]).toBeGreaterThan(connected.position[1]);
  await picker(page).selectOption("1");
  await at(board(page), 600, 225);
  await expect(placed(page)).toHaveText("2 of 6 pieces placed");
  await expect(
    picker(page).getByRole("option", { name: /group of/ }),
  ).toHaveCount(0);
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
  await expect(picker(page).locator('option[value="1"]')).toContainText(
    "group of 2",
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

test("Playroom uses its mode snap and keeps turning rules through replay", async ({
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
  // A stored legacy Turning preference no longer pre-selects the setup control.
  await expect(turning).not.toBeChecked();
  await button(page, "Play 4 pieces").click();
  await expect(board(page)).toBeEnabled();
  await showMore(page);
  await expect(button(page, "Turn right")).toHaveCount(0);
  await expectNoSnapControl(page);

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
  await reshuffleFinishedPicture(page, "Fern Creek");
  await expect(board(page)).toBeEnabled();
  await showMore(page);
  await expect(button(page, "Turn right")).toHaveCount(0);
  await expectNoSnapControl(page);

  // A fresh attempt turns pieces when the player chooses it.
  await button(page, "Home").click();
  await setup(page, "Dino Valley");
  await page.getByText("More options", { exact: true }).click();
  await turning.check();
  await button(page, "Play 4 pieces").click();
  await expect(board(page)).toBeEnabled();
  await showMore(page);

  const key = "table:mia";
  expect((await readRecord<Record>(page, key)).current.layout?.snap).toBe(
    "Gentle",
  );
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
  await expectNoSnapControl(page);

  // The home starter uses v1 when the player selects four pieces with turning off.
  await seedSaveRecord(page, "players", {
    ...roster,
    profiles: [{ ...profile, id: "new" }],
    active: "new",
  });
  await page.reload();
  await button(page, "Play Dino Valley").click();
  await chooseSetupSize(page, 4);
  await page.getByText("More options", { exact: true }).click();
  await turning.uncheck();
  await button(page, "Play 4 pieces").click();
  await expect(button(page, "Top left space")).toBeVisible();
  expect((await readRecord<Record>(page, "table:new")).current).toMatchObject({
    engineVersion: 1,
    grid: "2x2",
  });
});

for (const appearance of ["Playful", "Adventure", "Classic"] as const) {
  test(`${appearance} setup, shelf, and loose board pieces reflow from the existing table`, async ({
    page,
  }, info) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/");
    if (appearance !== "Playful") {
      await openHomeSettings(page);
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
      document.documentElement.style.fontSize = "150%";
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
      await page.setViewportSize({ width: 1180, height: 820 });
    await resumeAsStudio(page);
    await showMore(page);
    await page.screenshot({
      path: info.outputPath("board-and-shelf.png"),
      scale: "css",
    });
    await turnShelfTo(page, 0, 0);
    await at(board(page), 340, 450);
    await expect(picker(page)).toBeVisible();
    await turnShelfTo(page, 1, 0);
    await at(board(page), 740, 450);
    await expect(picker(page).locator('option[value="1"]')).toContainText(
      "group of 2",
    );
    await picker(page).selectOption("1");
    await page.screenshot({
      path: info.outputPath("connected.png"),
      fullPage: true,
      scale: "css",
    });
    await page.evaluate(() => {
      document.documentElement.style.fontSize = "150%";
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

test("Studio and Workshop keep normal snap and placed pieces across reload", async ({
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
    await expectNoSnapControl(page);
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
    await expect(button(page, "Lock placed group")).toHaveCount(0);
    expect((await current(page)).layout?.groups[0].status).toBe("placed");

    expect((await current(page)).layout?.snap).toBe("Normal");
    await page.reload();
    await button(page, "Continue Guest table").click();
    await expect(board(page)).toBeEnabled();
    await expect(placed(page)).toHaveText(`1 of ${count} pieces placed`);
    await expectNoSnapControl(page);
    await page.evaluate(() => {
      document.documentElement.style.fontSize = "150%";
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

test("editing play permissions preserves a saved Workshop piece limit", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "desktop");
  await page.goto("/");
  await seedSaveRecord(page, "players", {
    schema: 1,
    active: "mia",
    profiles: [
      {
        id: "mia",
        name: "Mia",
        avatar: "Rabbit",
        permissions: { maxPieces: 4000 },
      },
    ],
  });
  await page.reload();
  const permissions = await openPlayPermissions(page);
  await expect(combobox(permissions, "Maximum pieces")).toHaveValue("4000");
  await permissions.getByLabel("Allow timer display").uncheck();
  await button(page, "Save permissions").click();
  await expect(permissions).toBeHidden();
  expect(await readRecord(page, "players")).toMatchObject({
    profiles: [{ permissions: { maxPieces: 4000, allowTimer: false } }],
  });
  await page.reload();
  await setup(page);
  await page.getByText("More options", { exact: true }).click();
  await expect(
    button(page, "4,015 pieces, 73 columns by 55 rows"),
  ).toBeDisabled();
});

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
  await chooseSetupSize(page, 35);
  const more = page.getByRole("button", { name: "More options", exact: true });
  if (await more.isVisible()) await more.click();
  await page.getByRole("checkbox", { name: /Turn pieces/ }).check();
  await button(page, "Play 35 pieces").click();
  await expect(board(page)).toBeEnabled();
  await showMore(page);
  await expect(button(page, "Turn right")).toBeVisible();
  await expect(button(page, "Hint")).toHaveCount(0);
  const cut = await board(page).getAttribute("data-cut");
  const key = "table:mia";
  const original = (await readRecord<Record>(page, key)).current;

  let permissions = await openPlayPermissions(parent);
  await combobox(permissions, "Maximum pieces").selectOption("4");
  await permissions.getByLabel("Allow turning on new puzzles").uncheck();
  await permissions.getByLabel("Allow timer display").uncheck();
  await expect(combobox(permissions, "Minimum snap")).toHaveCount(0);
  await permissions.getByLabel("Keep at least a Faint ghost").check();
  await combobox(permissions, "Hints").selectOption("required");
  await button(parent, "Save permissions").click();
  await expect(permissions).toBeHidden();

  await expect(
    page.getByText("Started before the piece limit.", { exact: false }),
  ).toBeVisible();
  await expect(button(page, "Faint ghost")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(button(page, "Faint ghost")).toBeDisabled();
  await expect(button(page, "Hint")).toHaveCount(0);
  expect((await readRecord<Record>(page, key)).current).toEqual(original);

  const settings = await openPuzzleSettings(page);
  await expect(
    settings.getByRole("switch", { name: "Show timer" }),
  ).toBeDisabled();
  await expect(
    settings.getByRole("switch", { name: "Forgiving snap" }),
  ).toHaveCount(0);
  await settings.getByRole("button", { name: "Done" }).click();
  await expect(button(page, "Reference picture")).toBeVisible();

  await page.reload();
  await button(page, "Continue puzzle").click();
  await expect(board(page)).toHaveAttribute("data-cut", cut!);
  await expect(button(page, "Turn right")).toBeVisible();
  await expect(button(page, "Reference picture")).toBeVisible();
  await expect(button(page, "Faint ghost")).toHaveAttribute(
    "aria-pressed",
    "true",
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

  await button(page, "Home").click();
  await page.getByRole("button", { name: /Switch player/ }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: /^Guest/ })
    .click();
  await setup(page);
  await expect(button(page, "6 pieces, 3 columns by 2 rows")).toBeEnabled();
  await button(page, "6 pieces, 3 columns by 2 rows").click();
  await button(page, "Play 6 pieces").click();
  await expectNoSnapControl(page);
  await expect(button(page, "Hint")).toBeEnabled();
  expect((await readRecord<Record>(page, "table")).current.grid).toBe("3x2");
});

test("#20 uses the grid mode and snap despite a legacy pinned preference", async ({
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
        pinnedMode: "Workshop",
        help: { pieces: 6, snap: "Gentle" },
      },
    ],
  });
  await page.reload();
  await setup(page);
  await chooseSetupSize(page, 35);
  await button(page, "Play 35 pieces").click();
  await expect(board(page)).toBeEnabled();
  await showMore(page);
  await expect(button(page, "Reference picture")).toBeVisible();
  await expectNoSnapControl(page);
  const saved = (await readRecord<Record>(page, "table:mia")).current;
  expect(saved.boardHelp?.mode).toBe("Studio");

  await page.reload();
  await button(page, "Continue puzzle").click();
  await expect(board(page)).toBeEnabled();
  await showMore(page);
  await expectNoSnapControl(page);
  const first = page.locator(".seeded-shelf [data-piece]").first();
  const piece = Number(await first.getAttribute("data-piece"));
  await selectShelf(page, piece);
  await at(
    board(page),
    ((piece % 7) + 0.5) * (1200 / 7),
    (Math.floor(piece / 7) + 0.5) * 180,
  );
  await expect(placed(page)).toHaveText("1 of 35 pieces placed");
  expect(
    (await readRecord<Record>(page, "table:mia")).current.layout?.snap,
  ).toBe("Normal");

  await button(page, "Undo").click();
  await expect(placed(page)).toHaveText("0 of 35 pieces placed");
  await expectNoSnapControl(page);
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
  test(`#20 bounds a Workshop shelf at 4,015 pieces at enlarged text size in ${appearance}`, async ({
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
          help: { pieces: 4015 },
        },
      ],
    });
    await page.reload();
    await setup(page);
    await chooseSetupSize(page, 4015);
    await button(page, "Play 4,015 pieces").click();
    await expect(board(page)).toBeEnabled();
    await showMore(page);
    await expect(page.locator(".table")).toHaveAttribute(
      "data-table-mode",
      "Workshop",
    );
    expect(await page.locator("[data-piece]").count()).toBeLessThan(100);
    await expect(button(page, "Peek")).toHaveCount(0);
    await page.evaluate(() => {
      document.documentElement.style.fontSize = "150%";
    });
    await expectNoSnapControl(page);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(await page.evaluate(() => innerWidth));
  });
}

test("#20 a finished board opens under its original rules while New shuffle obeys current limits", async ({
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
  await chooseSetupSize(page, 6);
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
  await reshuffleFinishedPicture(page, "Fern Creek");
  await expect(page.locator(".picture-feedback")).toContainText(
    "above the current piece limit",
  );
  expect((await readRecord<Record>(page, "table:mia")).current).toEqual(
    original,
  );
  await page.reload();
  await button(page, "View finished puzzle").click();
  await expect(button(page, "Choose a puzzle size")).toBeVisible();
  await expect(button(page, "Again")).toHaveCount(0);
  expect((await readRecord<Record>(page, "table:mia")).current).toEqual(
    original,
  );
});

test("a turned piece returned to the Playroom tray can be turned and placed on the board", async ({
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

  await turnShelfTo(page, 0, 0);
  await at(board(page), 200, 225);
  await expect(placed(page)).toHaveText("1 of 6 pieces placed");
  await expect.poll(async () => (await current(page)).placed).toEqual([0]);
});
