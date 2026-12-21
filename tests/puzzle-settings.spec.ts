import { expect, test, type Page } from "@playwright/test";
import { chooseSetupSize, playSetup } from "./seeded-helpers";

const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });

async function start(page: Page, pieces: number, picture = "Dino Valley") {
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await button(page, "See all 12 collections").click();
  await page
    .getByRole("navigation", { name: "Collections" })
    .getByRole("button", {
      name: picture === "Dino Valley" ? /^Dinosaurs/ : /^Space\b/,
    })
    .click();
  await button(page, `Play ${picture}`).click();
  await chooseSetupSize(page, pieces);
  await playSetup(page);
  await expect(button(page, "Puzzle board")).toBeEnabled({ timeout: 20_000 });
}

test("Playroom jumps to the hinted piece and keeps a simple toolbar", async ({
  page,
}, info) => {
  await start(page, 24);
  await expect(button(page, "Faint ghost")).toHaveCount(0);
  await expect(button(page, "Outlines")).toHaveCount(0);
  await button(page, "Next tray page").click();
  const tray = page.getByRole("group", { name: "Tray pages" });
  await expect(tray).toContainText("2 of");
  const hint = button(page, "Hint");
  await expect(hint.locator("svg")).toBeVisible();
  await expect(hint.getByText("Hint")).toBeHidden();
  const board = page.locator(".seeded-board .board-layer > canvas").first();
  const cellColors = () =>
    board.evaluate((node: HTMLCanvasElement) => {
      const ctx = node.getContext("2d")!;
      return Array.from({ length: 24 }, (_, index) => {
        const x = (((index % 6) + 0.5) * node.width) / 6;
        const y = ((Math.floor(index / 6) + 0.5) * node.height) / 4;
        return [...ctx.getImageData(x, y, 1, 1).data].join(",");
      });
    });
  const beforeHint = await cellColors();
  await hint.click();
  await expect(tray).toContainText("1 of");
  const hintedPiece = page.locator("[data-hint-target]");
  await expect(hintedPiece).toHaveCount(1);
  await expect(hintedPiece.locator("canvas")).toHaveCSS(
    "filter",
    /drop-shadow/,
  );
  await expect(hintedPiece).toHaveCSS("outline-style", "none");
  const target = Number(await hintedPiece.getAttribute("data-piece"));
  const afterHint = await cellColors();
  expect(
    afterHint.flatMap((color, index) =>
      color === beforeHint[index] ? [] : [index],
    ),
  ).toEqual([target]);
  await expect(page.locator(".table-progress + .table-timer")).toBeVisible();
  await page.screenshot({
    path: info.outputPath("playroom-hint.png"),
    scale: "css",
  });
  await button(page, "Settings").click();
  const settings = page.getByRole("dialog", { name: "Settings" });
  await expect(
    settings.getByRole("switch", { name: "Forgiving snap" }),
  ).toHaveCount(0);
  await page.screenshot({
    path: info.outputPath("settings-playroom.png"),
    scale: "css",
  });
  const timerSwitch = settings.getByRole("switch", { name: "Show timer" });
  await expect(timerSwitch).toBeVisible();
  if (!(await timerSwitch.isChecked())) await timerSwitch.click();
  await expect(timerSwitch).toBeChecked();
  await settings.locator(".puzzle-look summary").click();
  await settings.getByLabel("Table color").fill("#151620");
  await button(page, "Done").click();
  await expect(page.locator(".table")).toHaveCSS(
    "background-color",
    "rgb(21, 22, 32)",
  );
  await expect(page.locator(".table-timer")).toHaveCSS(
    "background-color",
    "rgb(255, 250, 241)",
  );
  await page.screenshot({
    path: info.outputPath("playroom-hint-and-timer.png"),
    scale: "css",
  });
});

for (const pieces of [108, 750]) {
  test(`${pieces} pieces share toolbar controls, settings and tray zoom`, async ({
    page,
  }, info) => {
    if (info.project.name === "tablet")
      await page.setViewportSize({ width: 1133, height: 654 });
    await start(page, pieces);
    await page.screenshot({
      path: info.outputPath(`table-default-${pieces}.png`),
      scale: "css",
    });
    await expect(button(page, "Hint")).toHaveCount(0);
    await expect(button(page, "Navigator")).toHaveCount(0);
    await expect(page.locator(".table-progress + .table-timer")).toBeVisible();
    const ghost = button(page, "Faint ghost");
    await expect(ghost).toHaveAttribute("aria-pressed", "true");
    await ghost.click();
    await expect(ghost).toHaveAttribute("aria-pressed", "false", {
      timeout: 20_000,
    });
    const outlines = button(page, "Outlines");
    const active = await outlines.getAttribute("aria-pressed");
    await outlines.click();
    await expect(outlines).toHaveAttribute(
      "aria-pressed",
      active === "true" ? "false" : "true",
      { timeout: 20_000 },
    );
    const reference = button(page, "Reference picture");
    await expect(reference).toHaveAttribute("aria-expanded", "false");
    await reference.click();
    await expect(page.locator("#board-reference")).toBeVisible();
    await reference.click();
    const tray = page.getByRole("group", { name: "Tray pages" });
    await expect(tray.getByRole("button")).toHaveCount(4);
    await tray.getByRole("button", { name: "Zoom in tray" }).click();
    await expect(tray.locator("output")).toHaveText("125%");
    await page.screenshot({
      path: info.outputPath(`table-${pieces}.png`),
      scale: "css",
    });
    await button(page, "Settings").click();
    const settings = page.getByRole("dialog", { name: "Settings" });
    await expect(
      settings.getByRole("heading", { name: "Settings" }),
    ).toBeFocused();
    await page.screenshot({
      path: info.outputPath(`settings-default-${pieces}.png`),
      scale: "css",
    });
    const snap = settings.getByRole("switch", { name: "Forgiving snap" });
    await expect(snap).toHaveCount(0);
    await expect(
      settings.getByRole("switch", { name: "Show timer" }),
    ).toBeVisible();
    const sections = settings.locator(".preference-section");
    const look = sections.filter({ hasText: "Look and feel" });
    const accessibility = sections.filter({ hasText: "Table accessibility" });
    await accessibility.locator("summary").click();
    await expect(sections.locator(":scope[open]")).toHaveCount(1);
    await expect(accessibility).toHaveAttribute("open", "");
    await look.locator("summary").click();
    await expect(sections.locator(":scope[open]")).toHaveCount(1);
    await expect(look).toHaveAttribute("open", "");
    const corners = settings.getByRole("group", {
      name: "Zoom preview position",
    });
    await expect(corners.locator("legend")).toBeVisible();
    await expect(corners.getByRole("radio")).toHaveCount(4);
    const quadrantPositions = await corners
      .locator("label")
      .evaluateAll((cells) =>
        cells.map((cell) => {
          const box = cell.getBoundingClientRect();
          return { x: box.x, y: box.y };
        }),
      );
    const [topStart, topEnd, bottomStart, bottomEnd] = quadrantPositions;
    expect(topStart.y).toBe(topEnd.y);
    expect(bottomStart.y).toBe(bottomEnd.y);
    expect(topStart.x).toBe(bottomStart.x);
    expect(topEnd.x).toBe(bottomEnd.x);
    expect(topStart.y).toBeLessThan(bottomStart.y);
    const topRight = corners.getByRole("radio", { name: "Top right" });
    await expect(topRight).toBeChecked();
    const bottomLeft = corners.getByRole("radio", { name: "Bottom left" });
    await bottomLeft.check();
    await expect(bottomLeft).toBeChecked();
    await expect(topRight).not.toBeChecked();
    const color = settings.getByLabel("Table color");
    const title = page.locator("#table-title");
    const swatch = settings.locator(".puzzle-colour-current");
    await expect(swatch).toHaveCSS("background-color", "rgb(239, 230, 211)");
    await color.fill("#151620");
    await expect(title).toHaveCSS("color", "rgb(255, 255, 255)");
    await expect(page.locator(".table-timer")).toHaveCSS(
      "background-color",
      "rgb(255, 250, 241)",
    );
    await settings.getByRole("button", { name: "Done" }).click();
    await page.screenshot({
      path: info.outputPath(`table-${pieces}-dark-color.png`),
      scale: "css",
    });
    await button(page, "Settings").click();
    await expect(color).toHaveCSS("background-image", /conic-gradient/);
    await color.scrollIntoViewIfNeeded();
    await color.fill("#acdff5");
    await expect(title).toHaveCSS("color", "rgb(0, 0, 0)");
    await expect(color).toBeInViewport({ ratio: 1 });
    await expect(swatch).toHaveCSS("background-color", "rgb(172, 223, 245)");
    await expect(page.locator(".table")).toHaveCSS(
      "background-color",
      "rgb(172, 223, 245)",
    );
    await page.screenshot({
      path: info.outputPath(`settings-${pieces}.png`),
      scale: "css",
    });
    await settings.getByRole("button", { name: "Done" }).click();
    await expect(settings).toBeHidden();
    await expect(page.locator(".board-minimap")).toBeHidden();
    const board = button(page, "Puzzle board");
    const bounds = (await board.boundingBox())!;
    await board.dispatchEvent("wheel", {
      deltaY: -360,
      clientX: bounds.x + bounds.width / 2,
      clientY: bounds.y + bounds.height / 2,
      bubbles: true,
      cancelable: true,
    });
    await expect(page.locator(".board-minimap")).toBeVisible();
    await expect(page.locator(".board-minimap")).toHaveAttribute(
      "data-corner",
      "bottom-left",
    );
    await page.screenshot({
      path: info.outputPath(`zoom-preview-${pieces}.png`),
      scale: "css",
    });
  });
}

test("Playroom text follows a custom color and the high contrast setting", async ({
  page,
}, info) => {
  await start(page, 24, "Cosmic Cliffs");
  await button(page, "Settings").click();
  const settings = page.getByRole("dialog", { name: "Settings" });
  await settings.locator(".puzzle-look summary").click();
  const color = settings.getByLabel("Table color");
  const table = page.locator(".table");
  const title = page.locator("#table-title");
  const credit = page.locator(".table .image-credit a").first();
  const board = page.locator(".seeded-board .board-layer > canvas").first();
  const trayPiece = page.locator(".seeded-shelf [data-piece] canvas").first();
  const pixels = (canvas: typeof board) =>
    canvas.evaluate((node: HTMLCanvasElement) => node.toDataURL());
  const normalBoard = await pixels(board);
  const normalPiece = await pixels(trayPiece);
  await color.fill("#000000");
  await button(page, "Done").click();
  await expect(table).toHaveCSS("background-color", "rgb(0, 0, 0)");
  await expect(title).toHaveCSS("color", "rgb(255, 255, 255)");
  await expect(credit).toHaveCSS("color", "rgb(255, 255, 255)");
  await page.screenshot({
    fullPage: true,
    path: info.outputPath("playroom-black-table.png"),
    scale: "css",
  });

  await button(page, "Settings").click();
  await page.screenshot({
    fullPage: true,
    path: info.outputPath("playroom-settings-on-black.png"),
    scale: "css",
  });
  await settings
    .locator("summary")
    .getByText("Table accessibility", { exact: true })
    .click();
  const highContrast = settings.getByRole("switch", { name: "High contrast" });
  await highContrast.check();
  await expect(table).toHaveAttribute("data-table-contrast", "");
  await button(page, "Done").click();
  await expect(table).toHaveCSS("background-color", "rgb(255, 255, 255)");
  await expect(title).toHaveCSS("color", "rgb(20, 20, 20)");
  await expect(credit).toHaveCSS("color", "rgb(20, 20, 20)");
  expect(
    (await pixels(board)) === normalBoard,
    "board repaints in high contrast",
  ).toBe(false);
  expect(
    (await pixels(trayPiece)) === normalPiece,
    "tray piece repaints in high contrast",
  ).toBe(false);
  await page.screenshot({
    fullPage: true,
    path: info.outputPath("playroom-high-contrast-override.png"),
    scale: "css",
  });

  await button(page, "Settings").click();
  await highContrast.uncheck();
  await expect(table).not.toHaveAttribute("data-table-contrast", "");
  await settings.locator(".puzzle-look summary").click();
  await color.fill("#ffffff");
  await button(page, "Done").click();
  await expect(table).toHaveCSS("background-color", "rgb(255, 255, 255)");
  await expect(title).toHaveCSS("color", "rgb(0, 0, 0)");
  await expect(credit).toHaveCSS("color", "rgb(0, 0, 0)");
  expect(
    (await pixels(board)) === normalBoard,
    "board restores normal outlines",
  ).toBe(true);
  expect(
    (await pixels(trayPiece)) === normalPiece,
    "tray piece restores normal outlines",
  ).toBe(true);
  await page.screenshot({
    fullPage: true,
    path: info.outputPath("playroom-white-table.png"),
    scale: "css",
  });
});
