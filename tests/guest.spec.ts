import { expect, test } from "./layout-test";
import { startJustPlay, reshuffleFinishedPicture } from "./seeded-helpers";

test("a guest solves a puzzle by drag and tap, then plays again", async ({
  page,
  isMobile,
  browserName,
}, info) => {
  await page.goto("/");
  await expect(page.getByText("Pieceglade", { exact: true })).toBeVisible();
  await page.screenshot({ path: info.outputPath("welcome.png") });
  await startJustPlay(page);

  const progress = page.getByRole("status", { name: "Puzzle progress" });
  const board = page.getByRole("group", { name: "Puzzle board" });
  const boardBox = (await board.boundingBox())!;
  expect(boardBox.width / boardBox.height).toBeCloseTo(4 / 3, 1);
  await expect(progress).toHaveText("0 of 4 pieces placed");
  await page.screenshot({ path: info.outputPath("table.png") });

  const piece = (name: string) =>
    page.getByRole("button", { name: `${name} piece`, exact: true });
  const space = (name: string) =>
    board.getByRole("button", { name: `${name} space` });

  const tap = (target: ReturnType<typeof piece>) =>
    isMobile ? target.tap() : target.click();

  await tap(piece("Top left"));
  await tap(space("Top right"));
  await tap(piece("Top right"));
  await board.scrollIntoViewIfNeeded();
  const tabBoard = (await board.boundingBox())!;
  const tab = {
    x: tabBoard.x + tabBoard.width * (630 / 1200),
    y: tabBoard.y + tabBoard.height * (225 / 900),
  };
  if (isMobile) await page.touchscreen.tap(tab.x, tab.y);
  else await page.mouse.click(tab.x, tab.y);
  await expect(progress).toHaveText("0 of 4 pieces placed");

  const touch =
    isMobile && browserName === "chromium"
      ? await page.context().newCDPSession(page)
      : undefined;
  const source = piece("Top left");
  if (touch) {
    const box = (await source.boundingBox())!;
    const start = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    const destination = (await space("Top left").boundingBox())!;
    const end = {
      x: destination.x + destination.width / 2,
      y: destination.y + destination.height / 2 + 24,
    };
    await touch.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [start],
    });
    await touch.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [end],
    });
    await touch.send("Input.dispatchTouchEvent", {
      type: "touchCancel",
      touchPoints: [],
    });
    await expect(progress).toHaveText("0 of 4 pieces placed");

    await touch.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [start],
    });
    await touch.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [{ x: boardBox.x + 4, y: boardBox.y + 28 }],
    });
    await touch.send("Input.dispatchTouchEvent", {
      type: "touchEnd",
      touchPoints: [],
    });
    await expect(progress).toHaveText("0 of 4 pieces placed");

    await touch.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [start],
    });
    await touch.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [end],
    });
    await touch.send("Input.dispatchTouchEvent", {
      type: "touchEnd",
      touchPoints: [],
    });
  } else {
    await source.dragTo(space("Bottom left"));
    await expect(progress).toHaveText("0 of 4 pieces placed");
    await source.dragTo(space("Top left"), { targetPosition: { x: 4, y: 4 } });
    await expect(progress).toHaveText("0 of 4 pieces placed");
    await source.dragTo(space("Top left"));
  }
  await expect(progress).toHaveText("1 of 4 pieces placed");
  await expect(piece("Top left")).toHaveCount(0);

  for (const [index, name] of [
    "Top right",
    "Bottom left",
    "Bottom right",
  ].entries()) {
    await tap(piece(name));
    await expect(piece(name)).toHaveAttribute("aria-pressed", "true");
    await tap(space(name));
    await expect(progress).toHaveText(`${index + 2} of 4 pieces placed`);
  }

  await expect(
    page.getByRole("heading", { name: "You did it!" }),
  ).toBeVisible();
  await expect(progress).toHaveText("4 of 4 pieces placed");
  await expect(page.getByRole("img", { name: "Dino Valley" })).toHaveCount(1);
  await page.screenshot({ path: info.outputPath("finish.png") });
  await reshuffleFinishedPicture(page);
  await expect(progress).toHaveText("0 of 4 pieces placed");
  await expect(
    page.getByRole("group", { name: "Loose pieces" }).getByRole("button"),
  ).toHaveCount(4);
  if (touch) {
    const box = (await piece("Top left").boundingBox())!;
    const start = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    await touch.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [start],
    });
    await touch.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [{ x: start.x - 32, y: start.y }],
    });
    const heldArtwork = page.locator(".held-piece");
    await expect(heldArtwork).toBeVisible();
    await page.getByRole("button", { name: "Home" }).press("Enter");
    await touch.send("Input.dispatchTouchEvent", {
      type: "touchEnd",
      touchPoints: [],
    });
    await expect(
      page.getByRole("button", { name: "Continue Guest table" }),
    ).toBeVisible();
    await expect(heldArtwork).toHaveCount(0);
  }
});

test("the first Just play drag shows only the held piece", async ({
  page,
}, info) => {
  await page.goto("/");
  await startJustPlay(page);
  const source = page.getByRole("button", { name: "Top left piece" });
  await source.scrollIntoViewIfNeeded();
  const from = (await source.boundingBox())!;
  const wrongSlot = page.getByRole("button", { name: "Bottom left space" });
  const to = (await wrongSlot.boundingBox())!;

  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2);
  const held = page.locator(".held-piece");
  const trayArtwork = source.locator("svg");
  await expect(held).toBeVisible();
  await expect(trayArtwork).toBeHidden();
  await page.screenshot({ path: info.outputPath("just-play-active-drag.png") });

  await page.mouse.up();
  await expect(held).toHaveCount(0);
  await expect(trayArtwork).toBeVisible();
  await expect(
    page.getByRole("status", { name: "Puzzle progress" }),
  ).toHaveText("0 of 4 pieces placed");

  await page.evaluate(async () => {
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open("pieceglade");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const transaction = database.transaction("guest", "readwrite");
    const store = transaction.objectStore("guest");
    let held = true;
    document.addEventListener(
      "release-snap-write",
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
    const home = (await page
      .getByRole("button", { name: "Top left space" })
      .boundingBox())!;
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(home.x + home.width / 2, home.y + home.height / 2);
    await page.mouse.up();
    await expect(page.locator("#app")).toHaveAttribute("aria-busy", "true");
    await expect(source).toBeAttached();
    await expect(trayArtwork).toBeHidden();
  } finally {
    await page.evaluate(() =>
      document.dispatchEvent(new Event("release-snap-write")),
    );
  }
  await expect(
    page.getByRole("status", { name: "Puzzle progress" }),
  ).toHaveText("1 of 4 pieces placed");
  await expect(source).toHaveCount(0);
});

test("the larger success Nubbin is available offline", async ({
  page,
  context,
}, info) => {
  test.skip(!["desktop", "tablet"].includes(info.project.name));
  await page.goto("/");
  await startJustPlay(page);
  await expect(
    page.getByRole("status", { name: "Puzzle progress" }),
  ).toHaveText("0 of 4 pieces placed");
  await context.setOffline(true);
  try {
    for (const name of [
      "Top left",
      "Top right",
      "Bottom left",
      "Bottom right",
    ]) {
      await page
        .getByRole("button", { name: `${name} piece`, exact: true })
        .click();
      await page
        .getByRole("button", { name: `${name} space`, exact: true })
        .click();
    }
    const mascot = page.locator(".finish").getByRole("img", { name: "Nubbin" });
    await expect(mascot).toBeVisible();
    expect(await mascot.evaluate((node) => node.tagName)).toBe("svg");
    expect((await mascot.boundingBox())!.width).toBeGreaterThan(64);
    await page.screenshot({
      path: info.outputPath("offline-finish.png"),
      animations: "disabled",
    });
  } finally {
    await context.setOffline(false);
  }
});
