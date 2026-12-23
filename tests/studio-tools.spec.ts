import { expect, test, type Page } from "./layout-test";
import { recordAttemptMove, stepAttemptHistory } from "../src/attempt-history";
import { findGrid } from "../src/puzzle-grids";
import { createCut, classicEngineVersion } from "../src/seeded-cut";
import { isEdge } from "../src/studio-tools";
import { createTableGroups, type SeededAttempt } from "../src/table-groups";
import { hideMore, showMore } from "./seeded-helpers";

const grid = findGrid("10x7")!;
const order = Array.from({ length: grid.count }, (_, piece) => piece);
const edges = order.filter((piece) => isEdge(piece, grid.columns, grid.rows));
const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });

test("the last edge locks the frame in one undoable move and one unlock releases it", () => {
  const initial: SeededAttempt = {
    id: "frame",
    artwork: "fern-creek",
    artworkVersion: "fern-creek",
    engineVersion: classicEngineVersion,
    grid: grid.id,
    seed: 23,
    order,
    placed: edges.slice(0, -1),
  };
  const cut = createCut(grid, initial);
  const table = createTableGroups(cut, initial, undefined, true);
  const last = edges.at(-1)!;
  const legacyLift = table.dropOnWorkArea(
    edges[0],
    table.center(edges[0]),
  )!.attempt;
  expect(legacyLift.placed).toEqual(initial.placed.slice(1));
  expect(recordAttemptMove(initial, legacyLift, undefined).kind).toBe(
    "recorded",
  );
  const framed = table.place(last, last)!;
  table.update(framed);
  expect(table.frameLocked()).toBe(true);
  expect(table.group(last)?.members).toEqual(edges);
  expect(table.dropOnWorkArea(last, table.center(last))).toBeUndefined();

  const recorded = recordAttemptMove(initial, framed, undefined);
  expect(recorded.kind).toBe("recorded");
  if (recorded.kind !== "recorded") throw new Error("Missing frame history");
  const undone = stepAttemptHistory(framed, recorded.history, "undo");
  expect(undone.kind).toBe("applied");
  if (undone.kind !== "applied") throw new Error("Undo failed");
  expect(undone.attempt.placed).toEqual(initial.placed);
  expect(
    undone.attempt.layout?.groups.every((group) => group.status === "placed"),
  ).toBe(true);
  const redone = stepAttemptHistory(undone.attempt, undone.history, "redo");
  expect(redone.kind).toBe("applied");

  const unlocked = table.lock(last)!;
  table.update(unlocked);
  expect(table.frameLocked()).toBe(false);
  const lifted = table.dropOnWorkArea(last, table.center(last))!.attempt;
  expect(lifted.placed).toEqual([]);
  expect(lifted.layout?.groups[0]).toMatchObject({
    members: edges,
    status: "unplaced",
  });
  expect(
    createTableGroups(cut, unlocked).dropOnWorkArea(last, table.center(last)),
  ).toBeUndefined();
});

async function startStudio(page: Page) {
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
}

test("Studio Settings opens at the heading and returns keyboard focus", async ({
  page,
}, info) => {
  await startStudio(page);
  const opener = button(page, "Settings");
  await opener.press("Enter");
  const dialog = page.getByRole("dialog", { name: "Settings" });
  const heading = dialog.getByRole("heading", { name: "Settings" });
  await expect(heading).toBeFocused();
  await expect(heading).toBeInViewport();
  await expect(heading).toHaveCSS("outline-style", "none");
  await expect(
    dialog.getByRole("switch", { name: "Forgiving snap" }),
  ).toHaveCount(0);
  await page.screenshot({ path: info.outputPath("studio-settings.png") });
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(opener).toBeFocused();
});

test("Studio keeps filter, felt, width, tray zoom, and the fitted board across reopening", async ({
  page,
}, info) => {
  // The scroll position and tray handle belong to Studio's stacked layout.
  test.skip(
    info.project.name === "tablet",
    "Covered by the stacked layout projects",
  );
  if (info.project.name === "desktop")
    await page.setViewportSize({ width: 1050, height: 720 });
  await startStudio(page);
  await expect(page.locator("#board-reference")).toBeHidden();
  const zoom = page.locator("[data-zoom-value=boardZoom]");
  const tray = page.locator("[data-zoom-value=trayZoom]");
  const width = page.getByRole("separator", { name: "Resize tray" });
  const layer = page.locator(".board-layer");
  await button(page, "Puzzle board").press("+");
  await expect(zoom).toHaveText("110%");
  await expect(tray).toHaveText("100%");
  for (let step = 0; step < 6; step++)
    await button(page, "Zoom in tray").click();
  await expect(tray).toHaveText("250%");
  await expect(zoom).toHaveText("110%");
  await width.press("End");
  await expect(width).toHaveAttribute("aria-valuenow", "48");
  // Touch tablets keep the table colour behind More.
  await showMore(page);
  await button(page, "Settings").click();
  const settings = page.getByRole("dialog", { name: "Settings" });
  await settings.locator(".puzzle-look summary").click();
  await settings.getByLabel("Table color").fill("#c8d8bc");
  await settings.getByRole("button", { name: "Done" }).click();
  await button(page, "Middle").click();
  const visiblePieces = () =>
    page
      .locator(".seeded-shelf [data-piece]")
      .evaluateAll((pieces) =>
        pieces.map((piece) => Number((piece as HTMLElement).dataset.piece)),
      );
  const trayViewport = page.locator(".shelf-viewport");
  const trayScroll = () =>
    trayViewport.evaluate((element) => element.scrollTop);
  await trayViewport.scrollIntoViewIfNeeded();
  const scrollTarget = await trayViewport.evaluate((element) => {
    const travel = 120;
    const expected = Math.min(
      travel,
      element.scrollHeight - element.clientHeight,
    );
    const table = element.closest<HTMLElement>(".seeded-table")!;
    const box = element.getBoundingClientRect();
    const x = box.right - 12;
    const y = Math.min(
      innerHeight - 30,
      Math.max(30, box.top + box.height / 2),
    );
    const capture = table.setPointerCapture;
    table.setPointerCapture = () => {};
    try {
      for (const [type, clientY] of [
        ["pointerdown", y],
        ["pointermove", y - travel],
        ["pointerup", y - travel],
      ] as const)
        element.dispatchEvent(
          new PointerEvent(type, {
            bubbles: true,
            cancelable: true,
            pointerType: "touch",
            pointerId: 22,
            isPrimary: true,
            clientX: x,
            clientY,
            width: 10,
            height: 10,
          }),
        );
    } finally {
      table.setPointerCapture = capture;
    }
    return expected;
  });
  expect(scrollTarget).toBeGreaterThan(0);
  await expect.poll(trayScroll).toBe(scrollTarget);
  const before = await visiblePieces();
  expect(before.length).toBeGreaterThan(0);
  expect(before.every((piece) => !edges.includes(piece))).toBe(true);
  await button(page, "Fit board").click();
  await expect(layer).toHaveCSS("transform", "matrix(1, 0, 0, 1, 0, 0)");
  // The camera and board stay interactive while the view saves.
  await expect
    .poll(() =>
      page.evaluate(async () => {
        const db = await new Promise<IDBDatabase>((resolve, reject) => {
          const request = indexedDB.open("pieceglade");
          request.onsuccess = () => resolve(request.result);
          request.onerror = () => reject(request.error);
        });
        try {
          return await new Promise<number | undefined>((resolve, reject) => {
            const request = db
              .transaction("guest")
              .objectStore("guest")
              .get("table");
            request.onsuccess = () =>
              resolve(request.result?.current?.studio?.boardZoom);
            request.onerror = () => reject(request.error);
          });
        } finally {
          db.close();
        }
      }),
    )
    .toBe(100);
  await page.reload();
  await button(page, "Continue Guest table").click();
  await expect(button(page, "Fit board")).toBeDisabled();
  await expect(zoom).toHaveText("100%");
  await expect(tray).toHaveText("250%");
  await expect(width).toHaveAttribute("aria-valuenow", "48");
  await showMore(page);
  await expect(page.locator(".studio-table")).toHaveCSS(
    "background-color",
    "rgb(200, 216, 188)",
  );
  await hideMore(page);
  expect(await visiblePieces()).toEqual(before);
  await expect.poll(trayScroll).toBe(scrollTarget);
  await expect(layer).toHaveCSS("transform", "matrix(1, 0, 0, 1, 0, 0)");
  await button(page, "Puzzle board").scrollIntoViewIfNeeded();
  await page.screenshot({ path: info.outputPath("studio.png"), scale: "css" });
});

test("a carry blocks zoom until edge scrolling starts", async ({ page }) => {
  await startStudio(page);
  const board = button(page, "Puzzle board");
  await expect(page.locator("#board-reference")).toBeHidden();
  await expect(page.locator("#app")).not.toHaveAttribute("aria-busy", "true");
  await expect(board).toBeEnabled();
  const first = page.locator("[data-piece]").first();
  const piece = Number(await first.getAttribute("data-piece"));
  const parkedCell = piece === 0 ? 1 : 0;
  const column = parkedCell % grid.columns;
  const row = Math.floor(parkedCell / grid.columns);
  async function dragLoosePiece() {
    const points = await board.evaluate(
      (element, fraction) => {
        const before = element.getBoundingClientRect();
        // The board can be taller than the compact viewport. Reveal this cell.
        const cellY = before.top + fraction.y * before.height;
        if (cellY < 24 || cellY > innerHeight - 24)
          window.scrollBy({
            top: cellY - innerHeight / 2,
            behavior: "instant",
          });
        const box = element.getBoundingClientRect();
        const x = box.left + fraction.x * box.width;
        const y = box.top + fraction.y * box.height;
        const destinationX = x + (fraction.x < 0.5 ? 36 : -36);
        return {
          x,
          y,
          destinationX,
          onBoard: [x, destinationX].every((point) =>
            element.contains(document.elementFromPoint(point, y)),
          ),
        };
      },
      { x: (column + 0.5) / grid.columns, y: (row + 0.5) / grid.rows },
    );
    expect(points.onBoard).toBe(true);
    await expect(board).toBeEnabled();
    await page.mouse.move(points.x, points.y);
    await page.mouse.down();
    await page.mouse.move(points.destinationX, points.y);
    return points;
  }

  await first.press("Enter");
  await expect(board).toBeFocused();
  if (parkedCell === 1) await board.press("ArrowRight");
  await board.press("Enter");
  const progress = page.getByRole("status", { name: "Puzzle progress" });
  await expect(progress).toHaveText("0 of 70 pieces placed");
  const layer = page.locator(".board-layer");
  const matrix = () =>
    layer.evaluate((element) => getComputedStyle(element).transform);
  await expect(button(page, "Fit board")).toBeDisabled();
  await board.press("+");
  await expect(button(page, "Fit board")).toBeEnabled();
  const center = await dragLoosePiece();
  await expect(page.locator(".held-piece")).toBeVisible();
  const carrying = await matrix();
  await board.dispatchEvent("wheel", {
    ctrlKey: true,
    deltaY: -100,
    clientX: center.x,
    clientY: center.y,
    bubbles: true,
    cancelable: true,
  });
  expect(await matrix()).toBe(carrying);
  await page.mouse.move(8, center.y);
  expect(await matrix()).toBe(carrying);
  await expect.poll(matrix).not.toBe(carrying);
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect(page.locator(".held-piece")).toHaveCount(0);
  await expect(progress).toHaveText("0 of 70 pieces placed");
  // Escape saves the edge-scrolled view. The board stays enabled during that write.
  await expect(page.locator("#app")).not.toHaveAttribute("aria-busy", "true");
  await expect(board).toBeEnabled();
  const returnLoose = button(page, "Return loose pieces to tray");
  await expect(returnLoose).toBeEnabled();
  await returnLoose.click();
  await expect(returnLoose).toBeDisabled();
  await button(page, "Undo").click();
  await expect(returnLoose).toBeEnabled();
});

test("two touch contacts zoom only the surface where they start", async ({
  page,
}) => {
  await startStudio(page);
  const zoom = page.locator("[data-zoom-value=boardZoom]");
  const tray = page.locator("[data-zoom-value=trayZoom]");
  const board = button(page, "Puzzle board");
  async function pinch(selector: string, travel = 20) {
    const surface = page.locator(selector);
    await surface.scrollIntoViewIfNeeded();
    await expect(board).toBeEnabled();
    await surface.evaluate((node, travel) => {
      // Synthetic touch contacts exercise routing without requiring a multitouch device.
      const table = node.closest<HTMLElement>(".seeded-table")!;
      const capture = table.setPointerCapture;
      table.setPointerCapture = () => {};
      try {
        const box = node.getBoundingClientRect();
        const viewport = window.visualViewport;
        const left = Math.max(box.left, (viewport?.offsetLeft ?? 0) + 25);
        const right = Math.min(
          box.right,
          (viewport?.offsetLeft ?? 0) + (viewport?.width ?? innerWidth) - 25,
        );
        const top = Math.max(box.top, (viewport?.offsetTop ?? 0) + 25);
        const bottom = Math.min(
          box.bottom,
          (viewport?.offsetTop ?? 0) + (viewport?.height ?? innerHeight) - 25,
        );
        if (right - left < 60 || bottom <= top)
          throw new Error(
            "The pinch surface needs room for two visible contacts.",
          );
        const x = (left + right) / 2 - 10;
        const y = (top + bottom) / 2;
        const first = document.elementFromPoint(x - 20, y);
        const second = document.elementFromPoint(x + 20, y);
        if (
          !first ||
          !second ||
          !node.contains(first) ||
          !node.contains(second)
        )
          throw new Error("Both pinch contacts must hit the same surface.");
        // The real gesture captures both pointers on the table. Piece buttons
        // can be replaced when the new zoom changes the page capacity.
        function send(
          type: string,
          pointerId: number,
          clientX: number,
          target: Element = table,
        ) {
          target.dispatchEvent(
            new PointerEvent(type, {
              bubbles: true,
              cancelable: true,
              pointerType: "touch",
              pointerId,
              clientX,
              clientY: y,
              width: 10,
              height: 10,
            }),
          );
        }
        send("pointerdown", 20, x - 20, first);
        send("pointerdown", 21, x + 20, second);
        send("pointermove", 21, x + 20 + travel);
        send("pointerup", 21, x + 20 + travel);
        send("pointerup", 20, x - 20);
      } finally {
        table.setPointerCapture = capture;
      }
    }, travel);
    await expect(board).toBeEnabled();
  }
  await pinch(".shelf-viewport");
  await expect(tray).toHaveText("150%");
  await expect(zoom).toHaveText("100%");
  await pinch(".seeded-board");
  await expect(tray).toHaveText("150%");
  await expect(zoom).toHaveText("150%");
  await board.dispatchEvent("wheel", {
    deltaY: 80,
    bubbles: true,
    cancelable: true,
  });
  await expect(zoom).not.toHaveText("150%");
  await pinch(".seeded-board", -20);
  await expect(zoom).toHaveText("100%");
  await expect(page.locator(".board-layer")).toHaveCSS(
    "transform",
    "matrix(1, 0, 0, 1, 0, 0)",
  );
  await expect(tray).toHaveText("150%");
  await expect(button(page, "Zoom board")).toHaveCount(0);
  await expect(button(page, "Fit board")).toBeDisabled();
  await pinch(".seeded-board");
  await expect(zoom).toHaveText("150%");
  await button(page, "Fit board").click();
  await expect(zoom).toHaveText("100%");
  await expect(page.locator(".board-layer")).toHaveCSS(
    "transform",
    "matrix(1, 0, 0, 1, 0, 0)",
  );
  await expect(tray).toHaveText("150%");
});

test("Studio layout shows the reference, tray controls and finished frame at each viewport", async ({
  page,
}, info) => {
  await startStudio(page);
  const capture = (name: string) =>
    page.screenshot({
      path: info.outputPath(name),
      scale: "css",
      fullPage: true,
      animations: "disabled",
    });
  const board = button(page, "Puzzle board");
  await expect(page.locator("#board-reference")).toBeHidden();
  await button(page, "Reference picture").click();
  await expect(page.locator("#board-reference")).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  await capture("studio-default.png");
  await page.screenshot({
    path: info.outputPath("studio-viewport.png"),
    scale: "css",
  });
  await button(page, "Reference picture").click();
  await expect(page.locator("#board-reference")).toBeHidden();
  await expect(board).toBeEnabled();
  await capture("studio-reference-closed.png");
  await button(page, "Edges").click();
  await expect(board).toBeEnabled();
  const progress = page.getByRole("status", { name: "Puzzle progress" });
  for (let count = 1; count <= edges.length; count++) {
    const first = page.locator("[data-piece]").first();
    const piece = Number(await first.getAttribute("data-piece"));
    await first.click();
    const { width, height } = (await board.boundingBox())!;
    await board.click({
      position: {
        x: (((piece % grid.columns) + 0.5) * width) / grid.columns,
        y: ((Math.floor(piece / grid.columns) + 0.5) * height) / grid.rows,
      },
    });
    await expect(progress).toHaveText(`${count} of 70 pieces placed`);
    await expect(board).toBeEnabled();
  }
  await expect(page.getByText("Frame locked", { exact: true })).toHaveCount(0);
  await showMore(page);
  await button(page, "Settings").click();
  const settings = page.getByRole("dialog", { name: "Settings" });
  await settings.locator(".puzzle-look summary").click();
  await settings.getByLabel("Table color").fill("#c8d8bc");
  await settings.getByRole("button", { name: "Done" }).click();
  await button(page, "Middle").click();
  await expect(board).toBeEnabled();
  await button(page, "Reference picture").click();
  await expect(board).toBeEnabled();
  await capture("studio-frame-placed.png");
  await page.evaluate(() => {
    document.documentElement.style.fontSize = "200%";
  });
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(await page.evaluate(() => innerWidth));
  await capture("studio-frame-placed-200.png");
  await page.keyboard.press("Tab");
  await page.locator("[data-piece]").first().focus();
  await capture("studio-tray-focus-200.png");
});

test("Space-drag pans the board and the mouse wheel zooms without moving pieces", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "desktop", "Physical mouse input path");
  await startStudio(page);
  const board = button(page, "Puzzle board");
  await expect(page.locator("#board-reference")).toBeHidden();
  await expect(board).toBeEnabled();
  await board.focus();
  const camera = () =>
    page.locator(".board-layer").evaluate((layer) => {
      const { a, e, f } = new DOMMatrixReadOnly(
        getComputedStyle(layer).transform,
      );
      return { scale: a, x: e, y: f };
    });
  const before = await camera();
  const box = (await board.boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  async function pan(dx: number, dy: number) {
    await expect(page.getByLabel("Piece on board")).toBeEnabled();
    await page.mouse.move(x, y);
    await page.keyboard.down("Space");
    await page.mouse.down();
    await page.mouse.move(x + dx, y + dy, { steps: 4 });
    await page.mouse.up();
    await page.keyboard.up("Space");
  }
  await pan(45, 25);
  expect(await camera()).toEqual(before);
  await page.mouse.move(x, y);
  await page.mouse.wheel(0, -100);
  await expect
    .poll(async () => (await camera()).scale)
    .toBeGreaterThan(before.scale);
  const zoomed = await camera();
  await pan(45, 25);
  const panned = await camera();
  expect(panned.x).toBeGreaterThan(zoomed.x);
  expect(panned.y).toBeGreaterThan(zoomed.y);
  expect(panned.scale).toBe(zoomed.scale);
  await expect(board).toBeFocused();
  await expect(
    page.getByRole("status", { name: "Puzzle progress" }),
  ).toHaveText("0 of 70 pieces placed");
  await expect(page.locator("[data-piece][aria-pressed=true]")).toHaveCount(0);
  await page.screenshot({
    path: info.outputPath("studio-space-drag-camera.png"),
    scale: "css",
  });
  const layer = page.locator(".board-layer");
  await pan(box.width / 2 - 8, box.height / 2 - 8);
  const topLeft = (await layer.boundingBox())!;
  expect(topLeft.x).toBeCloseTo(box.x, 0);
  expect(topLeft.y).toBeCloseTo(box.y, 0);
  await pan(-box.width / 2 + 8, -box.height / 2 + 8);
  await pan(-box.width / 2 + 8, -box.height / 2 + 8);
  const bottomRight = (await layer.boundingBox())!;
  expect(bottomRight.x + bottomRight.width).toBeCloseTo(box.x + box.width, 0);
  expect(bottomRight.y + bottomRight.height).toBeCloseTo(box.y + box.height, 0);
  await page.keyboard.press("0");
  await expect.poll(camera).toEqual({ scale: 1, x: 0, y: 0 });
  await expect(board).toBeFocused();
  await page.keyboard.press("0");
  await expect.poll(camera).toEqual({ scale: 1, x: 0, y: 0 });
  await expect(board).toBeFocused();
  await page.keyboard.press("-");
  await expect.poll(camera).toEqual({ scale: 1, x: 0, y: 0 });
  await page.keyboard.press("+");
  await expect.poll(async () => (await camera()).scale).toBeGreaterThan(1);
  const beforeWheelOut = await camera();
  await page.mouse.move(x, y);
  await page.mouse.wheel(0, 100);
  await expect
    .poll(async () => (await camera()).scale)
    .toBeLessThan(beforeWheelOut.scale);
});

test("Space-drag pans from a finalized piece with focus on the page", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "desktop", "Physical mouse input path");
  await startStudio(page);
  await expect(page.locator("#board-reference")).toBeHidden();
  const board = button(page, "Puzzle board");
  const tray = page.locator(".seeded-shelf [data-piece]");
  const piece = Number(await tray.first().getAttribute("data-piece"));
  const row = Math.floor(piece / grid.columns);
  const column = piece % grid.columns;
  await tray.first().press("Enter");
  await expect(board).toBeFocused();
  for (let step = 0; step < row; step++) await page.keyboard.press("ArrowDown");
  for (let step = 0; step < column; step++)
    await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Enter");
  const progress = page.getByRole("status", { name: "Puzzle progress" });
  await expect(progress).toHaveText("1 of 70 pieces placed");
  await expect(
    page.locator(`.seeded-shelf [data-piece="${piece}"]`),
  ).toHaveCount(0);
  await expect(button(page, "Lock placed group")).toHaveCount(0);

  const layer = page.locator(".board-layer");
  const matrix = () =>
    layer.evaluate((element) => getComputedStyle(element).transform);
  const cellCenter = () =>
    layer.evaluate((element) => {
      const bounds = element.getBoundingClientRect();
      const { left, top, width, height } =
        element.querySelector<HTMLElement>(".board-cursor")!.style;
      return {
        x:
          bounds.left +
          (bounds.width * (parseFloat(left) + parseFloat(width) / 2)) / 100,
        y:
          bounds.top +
          (bounds.height * (parseFloat(top) + parseFloat(height) / 2)) / 100,
      };
    });
  await board.press("+");
  await expect(button(page, "Fit board")).toBeEnabled();
  await expect(page.getByLabel("Piece on board")).toBeEnabled();
  const { x, y } = await cellCenter();
  const box = (await board.boundingBox())!;
  const dx = x < box.x + box.width / 2 ? 45 : -45;
  await page.evaluate(() => (document.activeElement as HTMLElement).blur());
  await expect(page.locator("body")).toBeFocused();
  const before = await matrix();
  await page.keyboard.down("Space");
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx, y, { steps: 4 });
  await expect.poll(matrix).not.toBe(before);
  await expect(page.locator(".held-piece")).toHaveCount(0);
  await page.mouse.up();
  await page.keyboard.up("Space");
  await expect(progress).toHaveText("1 of 70 pieces placed");
  await expect(button(page, "Lock placed group")).toHaveCount(0);
  await page.screenshot({
    path: info.outputPath("studio-page-focus-pan.png"),
    scale: "css",
  });

  // A regular drag cannot lift a finalized piece.
  const moved = await cellCenter();
  await page.mouse.move(moved.x, moved.y);
  await page.mouse.down();
  await page.mouse.move(moved.x + dx / 2, moved.y);
  await expect(page.locator(".held-piece")).toHaveCount(0);
  await page.mouse.up();
  await expect(progress).toHaveText("1 of 70 pieces placed");
});
