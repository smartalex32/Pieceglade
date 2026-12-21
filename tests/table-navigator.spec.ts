import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { createCut, seededEngineVersion, units } from "../src/seeded-cut";
import { findGrid } from "../src/puzzle-grids";
import { createTableGroups, type SeededAttempt } from "../src/table-groups";
import {
  gatherWorkspace,
  navigatorWorkspace,
} from "../src/navigator-workspace";
import { recordAttemptMove, stepAttemptHistory } from "../src/attempt-history";
import { showMore } from "./seeded-helpers";

const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });
const idle = (page: Page) =>
  expect(page.locator("#app")).not.toHaveAttribute("aria-busy", "true");
const navigator = (page: Page) =>
  page.getByRole("region", { name: "Navigator" });

async function openNavigator(page: Page) {
  if (await button(page, "Tools").isVisible())
    await button(page, "Puzzle board").press("n");
  else await button(page, "Navigator").press("Enter");
}

async function start(page: Page, placePiece = false) {
  await page.goto("/");
  await button(page, "See all 12 collections").click();
  await page
    .getByRole("navigation", { name: "Collections" })
    .getByRole("button", { name: /^Dinosaurs/ })
    .click();
  await button(page, "Play Fern Creek").click();
  await page.getByText("More options", { exact: true }).click();
  await button(page, "70 pieces, 10 columns by 7 rows").click();
  await button(page, "Play 70 pieces").click();
  await expect(button(page, "Puzzle board")).toBeEnabled();
  await expect(page.locator("#board-reference")).toBeHidden();
  await idle(page);
  if (placePiece) {
    const board = button(page, "Puzzle board");
    const shelf = page.locator(".seeded-shelf [data-piece]").first();
    const piece = Number(await shelf.getAttribute("data-piece"));
    await shelf.press("Enter");
    for (let x = 0; x < piece % 10; x++) await board.press("ArrowRight");
    for (let y = 0; y < Math.floor(piece / 10); y++)
      await board.press("ArrowDown");
    await board.press("Enter");
    await expect(
      page.getByRole("status", { name: "Puzzle progress" }),
    ).toHaveText("1 of 70 pieces placed");
    await idle(page);
  }
  await openNavigator(page);
  await expect(navigator(page)).toBeVisible();
  await idle(page);
}

async function capture(page: Page, info: TestInfo, name: string) {
  if (info.project.name === "compact-touch") return;
  const path = info.outputPath(`${name}.png`);
  await page.screenshot({ path, scale: "css" });
  await info.attach(name, { path, contentType: "image/png" });
}

async function checkViewport(page: Page) {
  const errors = await page.evaluate(() => {
    const bounds = (selector: string) =>
      document.querySelector(selector)!.getBoundingClientRect();
    const board = bounds(".seeded-board");
    const art = bounds(".board-layer canvas");
    const map = bounds(".navigator-map");
    const marker = bounds(".navigator-viewport");
    const view = {
      x: (1200 * (board.left - art.left)) / art.width,
      y: (900 * (board.top - art.top)) / art.height,
      w: (1200 * board.width) / art.width,
      h: (900 * board.height) / art.height,
    };
    const minX = Math.min(0, view.x);
    const minY = Math.min(0, view.y);
    const maxX = Math.max(1200, view.x + view.w);
    const maxY = Math.max(900, view.y + view.h);
    const scale = Math.min(676 / (maxX - minX), 496 / (maxY - minY));
    const left = (720 - (maxX - minX) * scale) / 2 - minX * scale;
    const top = (540 - (maxY - minY) * scale) / 2 - minY * scale;
    return [
      (((marker.left - map.left) * 720) / map.width - left) / scale - view.x,
      (((marker.top - map.top) * 540) / map.height - top) / scale - view.y,
      (marker.width * 720) / map.width / scale - view.w,
      (marker.height * 540) / map.height / scale - view.h,
    ];
  });
  // A5 measures the four edges in logical board units, independent of CSS size.
  expect(Math.max(...errors.map(Math.abs))).toBeLessThanOrEqual(1);
}

test("navigator tracks the board through zoom and pan and resumes exactly", async ({
  page,
}, info) => {
  await start(page, true);
  const map = button(page, "Move board viewport");
  await checkViewport(page);
  await capture(page, info, "navigator-picture");
  for (const mode of ["Picture", "Progress", "Workspace"]) {
    await button(page, mode).click();
    await idle(page);
    if (mode === "Progress") await capture(page, info, "navigator-progress");
    await map.press("ArrowRight");
    await idle(page);
    await map.press("Shift+ArrowDown");
    await idle(page);
    await checkViewport(page);
    await button(page, "Zoom in board").or(button(page, "Zoom board")).click();
    await idle(page);
    await checkViewport(page);
    if (mode === "Workspace")
      await capture(page, info, `navigator-${mode.toLowerCase()}`);
  }
  const panel = navigator(page);
  const width = panel.getByRole("slider", { name: "Navigator width" });
  if (await width.isVisible()) {
    await width.press("Home");
    await idle(page);
    await expect(width).toHaveValue("200");
    await expect.poll(async () => (await panel.boundingBox())?.width).toBe(200);
    await width.press("End");
    await idle(page);
    await expect.poll(async () => (await panel.boundingBox())?.width).toBe(360);
    await button(page, "Move navigator").press("ArrowLeft");
    await idle(page);
  } else {
    await button(page, "Expand navigator drawer").press("Enter");
    await idle(page);
    await expect(button(page, "Shorten navigator drawer")).toBeFocused();
  }
  const geometry = async () =>
    page.evaluate(() => ({
      camera:
        document.querySelector<HTMLElement>(".board-layer")!.style.transform,
      state: document
        .querySelector<HTMLElement>(".table-navigator")!
        .getAttribute("style"),
      tall: document
        .querySelector(".table-navigator")!
        .classList.contains("navigator-tall"),
    }));
  const before = await geometry();
  await button(page, "Collapse navigator").click();
  await idle(page);
  await expect(button(page, "Restore navigator")).toBeFocused();
  await expect(panel).toBeHidden();
  const collapsed = button(page, "Restore navigator");
  await expect(collapsed).toHaveText("1% · Navigator");
  const chipPosition = await collapsed.boundingBox();
  const scroll = await page.evaluate(() => window.scrollY);
  expect(
    await collapsed.evaluate((chip) => {
      const pos = chip.getBoundingClientRect();
      return Array.from(
        document.querySelectorAll(
          ".table-header button, .studio-controls button",
        ),
      ).every((control) => {
        const box = control.getBoundingClientRect();
        return (
          !box.width ||
          pos.right <= box.left ||
          pos.left >= box.right ||
          pos.bottom <= box.top ||
          pos.top >= box.bottom
        );
      });
    }),
  ).toBe(true);
  await capture(page, info, "navigator-collapsed");
  await page.reload();
  await button(page, "Continue Guest table").click();
  await expect(button(page, "Puzzle board")).toBeEnabled();
  await expect(panel).toBeHidden();
  await page.evaluate((y) => window.scrollTo(0, y), scroll);
  await expect.poll(() => collapsed.boundingBox()).toEqual(chipPosition);
  await collapsed.click();
  await idle(page);
  await expect(button(page, "Workspace")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  expect(await geometry()).toEqual(before);
  await checkViewport(page);
});

test("pointer can drag the viewport without taking a table piece", async ({
  page,
}) => {
  await start(page);
  const map = button(page, "Move board viewport");
  await map.scrollIntoViewIfNeeded();
  const box = (await map.boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + Math.min(box.height / 2, 60);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 24, y + 12, { steps: 5 });
  await page.mouse.up();
  await idle(page);
  await expect(page.locator(".board-layer")).not.toHaveCSS(
    "transform",
    "matrix(1, 0, 0, 1, 0, 0)",
  );
  await expect(page.locator(".seeded-held-piece")).toHaveCount(0);
  await checkViewport(page);
});

test("Gather keeps an off-screen group intact and undoes its relocation in one move", () => {
  const grid = findGrid("10x7")!;
  const initial: SeededAttempt = {
    id: "strays",
    artwork: "fern-creek",
    artworkVersion: "fern-creek",
    engineVersion: seededEngineVersion,
    grid: grid.id,
    seed: 23,
    order: Array.from({ length: grid.count }, (_, piece) => piece),
    placed: [],
  };
  const cut = createCut(grid, initial);
  const table = createTableGroups(cut, initial, undefined, true);
  const [x, y] = table.center(0);
  const first = table.dropOnWorkArea(0, [x - 600 * units, y])!;
  table.update(first.attempt);
  const [nextX, nextY] = table.center(1);
  const joined = table.dropOnWorkArea(1, [nextX - 600 * units, nextY])!;
  table.update(joined.attempt);
  const workspace = navigatorWorkspace(cut, table);
  const { count, moves } = gatherWorkspace(cut, workspace, {
    x: 0,
    y: 0,
    width: 1200,
    height: 900,
  });
  expect(count).toBe(2);
  const moved = table.relocate(moves)!;
  const record = recordAttemptMove(joined.attempt, moved, undefined);
  expect(record.kind).toBe("recorded");
  if (record.kind !== "recorded")
    throw new Error("Gather did not enter undo history");
  table.update(moved);
  const [entry] = navigatorWorkspace(cut, table);
  expect(entry.group.members).toEqual([0, 1]);
  expect(entry.pieces[1].x - entry.pieces[0].x).toBe(
    workspace[0].pieces[1].x - workspace[0].pieces[0].x,
  );
  expect(entry.pieces[0].x).toBeGreaterThan(0);
  const undone = stepAttemptHistory(moved, record.history, "undo");
  expect(undone.kind).toBe("applied");
  if (undone.kind !== "applied") throw new Error("Gather could not be undone");
  expect(undone.attempt.layout).toEqual(joined.attempt.layout);
});

test("navigator controls remain reachable at 200 percent text", async ({
  page,
}, info) => {
  await start(page);
  await page.evaluate(() => {
    document.documentElement.style.fontSize = "200%";
  });
  await button(page, "Workspace").focus();
  await page.keyboard.press("Enter");
  await idle(page);
  await expect(button(page, "Workspace")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(navigator(page)).toBeInViewport();
  await capture(page, info, "navigator-large-text");
  await button(page, "Gather").focus();
  await expect(button(page, "Gather")).toBeInViewport();
  await page.keyboard.press("Escape");
  await expect(button(page, "Restore navigator")).toBeFocused();
});

test("find reveals off-screen work and Gather can be undone after resume", async ({
  page,
}, info) => {
  await start(page);
  await button(page, "Collapse navigator").click();
  await idle(page);
  await showMore(page);
  await button(page, "Work area").click();
  await idle(page);
  await page.locator(".seeded-shelf [data-piece]").first().press("Enter");
  await button(page, "Work surface").press("Enter");
  await idle(page);
  await expect(page.locator("#staged-piece option")).toHaveCount(2);
  await openNavigator(page);
  await idle(page);
  await button(page, "Workspace").click();
  await idle(page);
  const map = button(page, "Move board viewport");
  for (let i = 0; i < 3; i++) {
    await map.press("Shift+ArrowRight");
    await idle(page);
  }
  await expect(navigator(page).getByRole("status")).toHaveText(
    "1 off-screen piece",
  );
  await capture(page, info, "navigator-off-screen");
  if (info.project.name === "desktop" || info.project.name === "tablet") {
    await button(page, "Work surface").scrollIntoViewIfNeeded();
    await capture(page, info, "navigator-work-surface");
  }
  await button(page, "Find").press("Enter");
  await expect(button(page, "Work surface")).toBeFocused();
  await expect(page.locator(".group-feedback")).toContainText(" selected");
  await idle(page);
  await openNavigator(page);
  await idle(page);
  await expect(navigator(page).getByRole("status")).toHaveText(
    "0 off-screen pieces",
  );
  for (let i = 0; i < 3; i++) {
    await map.press("Shift+ArrowRight");
    await idle(page);
  }
  await button(page, "Gather").press("Enter");
  await idle(page);
  await expect(page.locator(".group-feedback")).toHaveText(
    "1 stray gathered in the work area.",
  );
  await capture(page, info, "navigator-gathered");
  const aimAtStaged = async () => {
    await page.locator("#staged-piece").selectOption({ index: 1 });
    return page.locator(".work-cursor").getAttribute("style");
  };
  const gathered = await aimAtStaged();
  const camera = await page.locator(".board-layer").getAttribute("style");
  await page.reload();
  await button(page, "Continue Guest table").click();
  await expect(button(page, "Puzzle board")).toBeEnabled();
  expect(await aimAtStaged()).toBe(gathered);
  await button(page, "Undo").press("Enter");
  await idle(page);
  expect(await aimAtStaged()).not.toBe(gathered);
  await expect(page.locator(".board-layer")).toHaveAttribute("style", camera!);
});

test("the card gets out of a carried piece's way while its scale stays fixed", async ({
  page,
}, info) => {
  test.skip(
    info.project.name !== "desktop" && info.project.name !== "tablet",
    "Desktop and landscape card",
  );
  await start(page);
  const panel = navigator(page);
  const source = await page
    .locator(".seeded-shelf [data-piece]")
    .evaluateAll((pieces) => {
      for (const piece of pieces) {
        const box = piece.getBoundingClientRect();
        const x = box.left + box.width / 2;
        const y = box.top + box.height / 2;
        if (piece.contains(document.elementFromPoint(x, y))) return { x, y };
      }
    });
  expect(source).toBeDefined();
  const card = (await panel.boundingBox())!;
  const carried = page.locator(".seeded-held-piece");
  await page.mouse.move(source!.x, source!.y);
  await page.mouse.down();
  await expect(carried).toBeVisible();
  const initial = (await carried.boundingBox())!;
  const camera = await page.locator(".board-layer").getAttribute("style");
  await page.mouse.move(card.x + card.width / 2, card.y + card.height / 2);
  await expect(panel).toBeHidden();
  await capture(page, info, "navigator-carrying");
  expect((await carried.boundingBox())?.width).toBe(initial.width);
  expect(await page.locator(".board-layer").getAttribute("style")).toBe(camera);
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect(panel).toBeVisible();
  await expect(carried).toHaveCount(0);
});

test("a piece can be placed on the board beneath the hidden card", async ({
  page,
}, info) => {
  test.skip(
    !["desktop", "tablet"].includes(info.project.name),
    "Floating card",
  );
  await start(page);
  const handle = button(page, "Move navigator");
  const panel = navigator(page);
  const candidate = () =>
    page.evaluate(() => {
      const board = document
        .querySelector(".seeded-board")!
        .getBoundingClientRect();
      const panel = document.querySelector(".table-navigator")!;
      for (const piece of document.querySelectorAll<HTMLElement>(
        ".seeded-shelf [data-piece]",
      )) {
        const id = Number(piece.dataset.piece);
        const box = piece.getBoundingClientRect();
        const from = {
          x: box.left + box.width / 2,
          y: box.top + box.height / 2,
        };
        const to = {
          x: board.left + (((id % 10) + 0.5) / 10) * board.width,
          y: board.top + ((Math.floor(id / 10) + 0.5) / 7) * board.height,
        };
        if (
          piece.contains(document.elementFromPoint(from.x, from.y)) &&
          panel.contains(document.elementFromPoint(to.x, to.y))
        )
          return { from, to };
      }
    });
  // The default corner depends on the pointer; try each corner over a board cell.
  let target: Awaited<ReturnType<typeof candidate>>;
  for (let page_ = 0; page_ < 2 && !target; page_++) {
    if (page_) {
      await button(page, "Next tray page").press("Enter");
      await idle(page);
    }
    for (let corner = 0; corner < 4 && !target; corner++) {
      await handle.press("Enter");
      await idle(page);
      target = await candidate();
    }
  }
  expect(target).toBeDefined();
  const { from, to } = target!;
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await expect(page.locator(".seeded-held-piece")).toBeVisible();
  await page.mouse.move(to.x, to.y);
  await expect(panel).toBeHidden();
  await page.mouse.up();
  await expect(
    page.getByRole("status", { name: "Puzzle progress" }),
  ).toHaveText("1 of 70 pieces placed");
  await expect(panel).toBeVisible();
});

test("keyboard placement on the Workspace follows the panned viewport", async ({
  page,
}) => {
  await start(page);
  await button(page, "Workspace").press("Enter");
  await idle(page);
  const map = button(page, "Move board viewport");
  for (let i = 0; i < 2; i++) {
    await map.press("Shift+ArrowRight");
    await idle(page);
  }
  await button(page, "Collapse navigator").click();
  await idle(page);
  const cursor = await page.locator(".work-cursor").evaluate((marker) => ({
    x: parseFloat((marker as HTMLElement).style.left),
    y: parseFloat((marker as HTMLElement).style.top),
  }));
  expect(cursor.x).toBeGreaterThan(0);
  expect(cursor.x).toBeLessThan(100);
  expect(cursor.y).toBeGreaterThan(0);
  expect(cursor.y).toBeLessThan(100);
  await page.locator(".seeded-shelf [data-piece]").first().press("Enter");
  await button(page, "Work surface").press("Enter");
  await idle(page);
  await expect(page.locator("#staged-piece option")).toHaveCount(2);
  await openNavigator(page);
  await expect(navigator(page).getByRole("status")).toHaveText(
    "0 off-screen pieces",
  );
});
