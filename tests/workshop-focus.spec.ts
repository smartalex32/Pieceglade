import { expect, test, type Page, type TestInfo } from "@playwright/test";

const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });
const idle = (page: Page) =>
  expect(page.locator("#app")).not.toHaveAttribute("aria-busy", "true");
const board = (page: Page) => button(page, "Puzzle board");
const tray = (page: Page) => page.getByRole("region", { name: "Loose pieces" });
const exit = (page: Page) => button(page, "Exit Focus");

async function start(page: Page) {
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
  await expect(board(page)).toBeEnabled();
}

async function capture(page: Page, info: TestInfo, name: string) {
  const path = info.outputPath(`${name}.png`);
  await page.screenshot({ path, scale: "css" });
  await info.attach(name, { path, contentType: "image/png" });
}

async function touch(page: Page, action: "swipe" | "tap" | "pinch") {
  await page.evaluate((action) => {
    const table = document.querySelector<HTMLElement>(".seeded-table")!;
    const target = table.querySelector(
      action === "swipe" ? ".focus-tray" : ".seeded-board",
    )!;
    const box = target.getBoundingClientRect();
    const x = Math.min(innerWidth - 60, box.left + box.width / 2);
    const y = Math.min(innerHeight - 30, box.top + box.height / 2);
    const capture = table.setPointerCapture;
    table.setPointerCapture = () => {};
    const emit = (type: string, id: number, dx: number, dy: number) => {
      target.dispatchEvent(
        new PointerEvent(type, {
          bubbles: true,
          cancelable: true,
          pointerType: "touch",
          pointerId: id,
          isPrimary: id === 1,
          clientX: x + dx,
          clientY: y + dy,
          width: 10,
          height: 10,
        }),
      );
    };
    try {
      emit("pointerdown", 1, 0, 0);
      if (action === "swipe") {
        emit("pointermove", 1, 0, -45);
        emit("pointerup", 1, 0, -50);
      } else {
        emit("pointerdown", 2, 24, 0);
        const span = action === "pinch" ? 50 : 25;
        emit("pointermove", 2, span, 0);
        emit("pointerup", 1, 0, 0);
        if (target.closest("[data-focus-active]") === null)
          throw new Error("Focus exited before both fingers lifted");
        emit("pointerup", 2, span, 0);
      }
    } finally {
      table.setPointerCapture = capture;
    }
  }, action);
}

test("Focus preserves view and selection through button, F and touch exits", async ({
  page,
  browserName,
}, info) => {
  await start(page);
  const more = button(page, "More");
  if (await more.isVisible()) {
    const morePanel = page.getByRole("region", { name: "More table tools" });
    const cells = morePanel.getByRole("region", { name: "Cell placement" });
    const scanLauncher = cells.getByRole("button", { name: "Scan pieces" });
    await more.click();
    await expect(button(page, "Close More")).toBeFocused();
    await expect(
      morePanel.getByRole("heading", { name: "More" }),
    ).toBeVisible();
    const instructions = morePanel.getByText("How to play", { exact: true });
    await expect(morePanel.locator("#board-instructions")).toBeHidden();
    await instructions.press("Enter");
    await expect(morePanel.locator("#board-instructions")).toBeVisible();
    await instructions.press("Enter");
    const trigger = (await more.boundingBox())!;
    const panel = (await morePanel.boundingBox())!;
    expect(panel.y).toBeGreaterThanOrEqual(trigger.y + trigger.height);
    expect(panel.x + panel.width).toBeCloseTo(trigger.x + trigger.width, 0);
    await scanLauncher.press("Enter");
    const scan = page.getByRole("dialog", { name: "Scan pieces" });
    await expect(scan).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(scan).toBeHidden();
    await expect(scanLauncher).toBeFocused();
    await expect(more).toHaveAttribute("aria-expanded", "true");
    await capture(page, info, "workshop-more");
    await button(page, "Enter Focus").click();
    await expect(morePanel).toBeHidden();
    await expect(more).toBeHidden();
    await exit(page).click();
    await expect(cells).toBeVisible();
    await button(page, "Close More").click();
    await expect(more).toBeFocused();
    expect(await page.evaluate(() => scrollY)).toBe(0);
    await idle(page);
  }
  // Collapse the Navigator where it starts open, then persist a panned view.
  if (await button(page, "Collapse navigator").isVisible()) {
    await button(page, "Collapse navigator").press("Enter");
    await idle(page);
  }
  await board(page).press("+");
  await idle(page);
  const box = (await board(page).boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(
    box.x + box.width / 2 + 24,
    box.y + box.height / 2 + 16,
  );
  await page.mouse.up();
  await idle(page);
  const layer = page.locator(".board-layer");
  const view = await layer.getAttribute("style");
  const piece = tray(page)
    .getByRole("button", { name: /Row .* piece/ })
    .first();
  await piece.press("Enter");
  await expect(page.locator(".workshop-selected")).toHaveText("1 selected");

  await button(page, "Enter Focus").click();
  await expect(exit(page)).toBeFocused();
  await expect(tray(page)).toBeHidden();
  await expect(button(page, "Home")).toBeHidden();
  await expect(
    page.getByRole("region", { name: "Cell placement" }),
  ).toBeHidden();
  await expect(page.locator(".navigator-chip")).toBeVisible();
  await idle(page);
  await capture(page, info, "focus");
  await page.locator(".navigator-chip").click();
  await expect(button(page, "Collapse navigator")).toBeVisible();
  await button(page, "Collapse navigator").click();
  await expect(page.locator(".navigator-chip")).toBeFocused();
  await button(page, "Peek at tray").click();
  await expect(tray(page)).toBeVisible();
  await expect(button(page, "Scan pieces")).toBeHidden();
  await expect(piece).toHaveAttribute("aria-pressed", "true");
  await capture(page, info, "focus-tray-peek");
  await page.keyboard.press(browserName === "webkit" ? "Alt+Tab" : "Tab");
  await expect(piece).toBeFocused();
  await button(page, "Hide tray").press("Enter");
  await expect(tray(page)).toBeHidden();
  await touch(page, "swipe");
  await expect(tray(page)).toBeVisible();
  await exit(page).click();
  await expect(page.locator(".workshop-selected")).toHaveText("1 selected");
  await expect(layer).toHaveAttribute("style", view!);

  await idle(page);
  await board(page).focus();
  await board(page).press("f");
  await expect(exit(page)).toBeVisible();
  await exit(page).press("f");
  await expect(exit(page)).toBeHidden();
  await expect(board(page)).toBeFocused();
  await expect(layer).toHaveAttribute("style", view!);

  await idle(page);
  await board(page).focus();
  await board(page).press("f");
  await idle(page);
  await touch(page, "tap");
  await expect(exit(page)).toBeHidden();
  await expect(page.locator(".workshop-selected")).toHaveText("1 selected");
  await expect(layer).toHaveAttribute("style", view!);

  await idle(page);
  await board(page).focus();
  await board(page).press("f");
  await idle(page);
  await touch(page, "pinch");
  await expect(exit(page)).toBeVisible();
  await expect(layer).not.toHaveAttribute("style", view!);
});

test("Focus options reflow at 200% and persist with the attempt", async ({
  page,
}, info) => {
  await start(page);
  await button(page, "Enter Focus").press("Enter");
  await button(page, "Options").click();
  const options = page.getByRole("dialog", { name: "Focus options" });
  await capture(page, info, "focus-options");
  await page.evaluate(() => {
    document.documentElement.style.fontSize = "200%";
  });
  await expect(button(page, "Done")).toBeInViewport({ ratio: 1 });
  await capture(page, info, "focus-options-defaults-200");
  await button(page, "Done").click();
  await expect(exit(page)).toBeInViewport({ ratio: 1 });
  await capture(page, info, "focus-defaults-200");
  const navigatorChip = page.locator(".navigator-chip");
  const overlapsTrayHandle = async (name: string) => {
    const chip = (await navigatorChip.boundingBox())!;
    const handle = (await button(page, name).boundingBox())!;
    return (
      chip.x < handle.x + handle.width &&
      chip.x + chip.width > handle.x &&
      chip.y < handle.y + handle.height &&
      chip.y + chip.height > handle.y
    );
  };
  expect(await overlapsTrayHandle("Peek at tray")).toBe(false);
  await button(page, "Peek at tray").press("Enter");
  await expect(tray(page)).toBeVisible();
  expect(await overlapsTrayHandle("Hide tray")).toBe(false);
  if (info.project.name === "compact-touch") {
    const bar = (await page
      .getByRole("group", { name: "Focus", exact: true })
      .boundingBox())!;
    const drawer = (await tray(page).boundingBox())!;
    expect(drawer.y).toBeGreaterThanOrEqual(bar.y + bar.height);
  }
  await capture(page, info, "focus-tray-peek-200");
  await button(page, "Hide tray").press("Enter");
  await page.evaluate(() => {
    document.documentElement.style.removeProperty("font-size");
  });
  await button(page, "Options").click();
  await options.getByLabel("Dim table around the board").check();
  await options.getByLabel("Hide progress").check();
  await options.getByLabel("Keep Navigator chip").uncheck();
  await options.getByLabel("Hide tray (swipe up to peek)").uncheck();
  await options.getByLabel("Hide toolbar").uncheck();
  await button(page, "Done").click();
  await expect(button(page, "Options")).toBeFocused();
  await expect(button(page, "Home")).toBeVisible();
  await expect(tray(page)).toBeVisible();
  const more = button(page, "More");
  if (await more.isVisible()) await more.click();
  await expect(button(page, "Scan pieces")).toBeVisible();
  if (await more.isVisible()) await button(page, "Close More").click();
  await expect(page.locator(".navigator-chip")).toBeHidden();
  await expect(page.locator(".table-progress")).toBeHidden();
  await expect(page.locator(".workshop-table")).toHaveAttribute(
    "data-focus-dim",
    "",
  );
  await idle(page);
  await page.reload();
  await button(page, "Continue Guest table").click();
  await expect(exit(page)).toBeVisible();
  await expect(page.locator(".navigator-chip")).toBeHidden();
  await expect(tray(page)).toBeVisible();

  await page.evaluate(() => {
    document.documentElement.style.fontSize = "200%";
  });
  await button(page, "Options").click();
  await expect(options.getByLabel("Hide progress")).toBeChecked();
  await expect(options.getByLabel("Dim table around the board")).toBeChecked();
  await expect(options.getByLabel("Keep Navigator chip")).not.toBeChecked();
  await expect(options.getByLabel("Hide toolbar")).not.toBeChecked();
  expect(
    await options.evaluate(
      (element) => element.scrollWidth <= element.clientWidth,
    ),
  ).toBe(true);
  await capture(page, info, "focus-options-200");
  await options.press("Escape");
  await expect(button(page, "Options")).toBeFocused();
  await exit(page).click();
  await expect(page.locator(".navigator-chip")).toBeVisible();
  await expect(page.locator(".table-progress")).toBeVisible();
});

test("a compact touch player can scroll the peek tray to its paging controls", async ({
  page,
  context,
}, info) => {
  test.skip(
    info.project.name !== "compact-touch",
    "Native touch scroll via Chromium CDP",
  );
  await page.setViewportSize({ width: 380, height: 320 });
  await start(page);
  await page.evaluate(() => {
    document.documentElement.style.fontSize = "200%";
  });
  await button(page, "Enter Focus").press("Enter");
  await idle(page);
  await button(page, "Peek at tray").tap();
  const drawer = tray(page);
  const bounds = (await drawer.boundingBox())!;
  expect(
    await drawer.evaluate(
      (element) => element.scrollHeight > element.clientHeight,
    ),
  ).toBe(true);
  const cdp = await context.newCDPSession(page);
  const x = Math.round(bounds.x + bounds.width - 28);
  const y = Math.round(bounds.y + bounds.height - 20);
  try {
    for (let swipe = 0; swipe < 4; swipe++) {
      await cdp.send("Input.dispatchTouchEvent", {
        type: "touchStart",
        touchPoints: [{ x, y }],
      });
      for (let dy = 12; dy < bounds.height - 24; dy += 12)
        await cdp.send("Input.dispatchTouchEvent", {
          type: "touchMove",
          touchPoints: [{ x, y: y - dy }],
        });
      await cdp.send("Input.dispatchTouchEvent", {
        type: "touchEnd",
        touchPoints: [],
      });
    }
    await expect
      .poll(() => drawer.evaluate((element) => element.scrollTop))
      .toBeGreaterThan(0);
    await expect(button(page, "Next tray page")).toBeInViewport();
    await button(page, "Next tray page").tap();
    await expect(
      tray(page).getByText("2 of 94", { exact: true }),
    ).toBeVisible();
  } finally {
    await cdp.detach();
  }
});

test("Workshop starts with a faint ghost and wheel zoom stops at Fit", async ({
  page,
}, info) => {
  await start(page);
  const layer = page.locator(".board-layer");
  await expect(page.locator('.board-help select[name="ghost"]')).toHaveValue(
    "Faint",
  );
  const wheel = (deltaY: number) =>
    board(page).dispatchEvent("wheel", { deltaY, clientX: 250, clientY: 250 });
  await wheel(-240);
  await expect(layer).not.toHaveCSS("transform", "matrix(1, 0, 0, 1, 0, 0)");
  await wheel(4000);
  await wheel(4000);
  await expect(layer).toHaveCSS("transform", "matrix(1, 0, 0, 1, 0, 0)");
  await capture(page, info, "workshop-faint-fit");
});
