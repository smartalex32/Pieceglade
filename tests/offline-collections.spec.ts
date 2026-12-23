import { openHomeSettings } from "./home-settings";
import {
  answerOfflineCheck,
  grownUps,
  manageSpace as manage,
  offlineBack,
  offlineEntry,
  offlineList,
  offlineTitle,
} from "./offline-helpers";
import { startJustPlay, placeSeeded, playSetup } from "./seeded-helpers";
import { writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import {
  expect as baseExpect,
  test,
  type Page,
  type TestInfo,
} from "./layout-test";

const expect = baseExpect.configure({ timeout: 15_000 });

test.describe.configure({ timeout: 120_000 });

const navigation = (page: Page) =>
  page.getByRole("navigation").getByRole("button", { name: /^(Puzzles)$/ });
const space = (page: Page) => page.locator('[data-pack="space"]');
const download = (page: Page) =>
  space(page).getByRole("button", {
    name: "Download all Space pictures",
    exact: true,
  });
const remove = (page: Page) =>
  space(page).getByRole("button", {
    name: "Remove all Space pictures",
    exact: true,
  });

async function removeSpace(page: Page, accept = true) {
  page.once("dialog", async (dialog) => {
    expect(dialog.message()).toMatch(
      /Remove all downloaded Space pictures and free [\d.]+ KB/,
    );
    if (accept) await dialog.accept();
    else await dialog.dismiss();
  });
  await remove(page).click();
}

async function captureOffline(page: Page, info: TestInfo, name: string) {
  const path = info.outputPath(`${name}.png`);
  await page.screenshot({ path, scale: "css" });
  await info.attach(name, { path, contentType: "image/png" });
}

async function returnToPictures(page: Page) {
  await offlineBack(page).click();
  await offlineBack(page).click();
  await expect(offlineEntry(page)).toBeFocused();
  await navigation(page).click();
}

test("offline collections fit at 200% text and preserve a removed picture’s table and favourite", async ({
  page,
  context,
  baseURL,
}, info) => {
  const requests: { url: string; method: string; body: string | null }[] = [];
  context.on("request", (request) =>
    requests.push({
      url: request.url(),
      method: request.method(),
      body: request.postData(),
    }),
  );
  await page.goto("/");
  await manage(page);
  await expect(space(page)).toContainText(/Not downloaded · [\d.]+ KB/);
  await download(page).click();
  await expect(space(page)).toContainText("On this device");
  await context.setOffline(true);
  await expect(page.getByText(/You’re offline/)).toBeVisible();
  await page.screenshot({
    path: info.outputPath("offline-collections.png"),
    fullPage: true,
    scale: "css",
  });
  const textLayout = await page.evaluate(() => {
    const root = document.documentElement;
    const original = parseFloat(getComputedStyle(root).fontSize);
    root.style.fontSize = "200%";
    return {
      scale: parseFloat(getComputedStyle(root).fontSize) / original,
      overflow: root.scrollWidth - root.clientWidth,
    };
  });
  expect(textLayout.scale).toBe(2);
  expect(textLayout.overflow).toBeLessThanOrEqual(0);
  await expect(remove(page)).toBeVisible();
  await page.screenshot({
    path: info.outputPath("offline-collections-200.png"),
    fullPage: true,
    scale: "css",
  });
  if (info.project.name !== "desktop") return;
  await page.evaluate(() =>
    document.documentElement.style.removeProperty("font-size"),
  );

  await returnToPictures(page);
  const query = page.getByRole("searchbox", { name: "Search puzzles" });
  await page.getByRole("button", { name: "Filters", exact: true }).click();
  await page.getByRole("checkbox", { name: "Downloaded" }).check();
  await query.fill("Cosmic Cliffs");
  const art = page.getByRole("button", { name: "Play Cosmic Cliffs" });
  await expect(art).toBeEnabled();
  expect(
    await art
      .getByRole("img")
      .evaluate((image: HTMLImageElement) =>
        image.decode().then(() => image.naturalWidth),
      ),
  ).toBeGreaterThan(0);
  await page
    .getByRole("button", { name: "Favourite Cosmic Cliffs", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Favourite Cosmic Cliffs", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await art.click();
  await playSetup(page);
  await expect(
    page.getByRole("heading", { name: "Cosmic Cliffs" }),
  ).toBeVisible();
  await placeSeeded(page, 0);
  await expect(
    page.getByRole("status", { name: "Puzzle progress" }),
  ).toHaveText("1 of 4 pieces placed");
  await expect(page.locator(".save-note[data-save-idle]")).toHaveText(
    "Guest table saved.",
  );
  await page.reload();
  const resume = page.getByRole("button", { name: "Continue Guest table" });
  await resume.click();
  await expect(
    page.getByRole("status", { name: "Puzzle progress" }),
  ).toHaveText("1 of 4 pieces placed");
  await page.getByRole("button", { name: "Home", exact: true }).click();
  await manage(page);
  await removeSpace(page, false);
  await expect(space(page)).toContainText("On this device");
  await removeSpace(page);
  await expect(space(page)).toContainText("Needs a connection");
  await page.reload();
  await resume.click();
  await expect(
    page.getByText(
      /Couldn’t open Cosmic Cliffs.*Your saved table is still here/,
    ),
  ).toBeVisible();
  await navigation(page).click();
  await page.getByRole("button", { name: "Filters", exact: true }).click();
  await page.getByRole("checkbox", { name: "Downloaded" }).check();
  await query.fill("Cosmic Cliffs");
  await expect(
    page.getByRole("heading", { name: /No puzzles match/ }),
  ).toBeVisible();
  await page.getByRole("checkbox", { name: "Downloaded" }).uncheck();
  await expect(
    page.getByRole("button", { name: "Continue Cosmic Cliffs" }),
  ).toBeDisabled();
  await expect(
    page.getByRole("button", { name: "Favourite Cosmic Cliffs", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await query.fill("Dino Valley");
  await expect(
    page.getByRole("button", { name: "Play Dino Valley" }),
  ).toBeEnabled();

  const networkPath = info.outputPath("collection-network.json");
  await writeFile(networkPath, JSON.stringify(requests, null, 2));
  await info.attach("collection-network", {
    path: networkPath,
    contentType: "application/json",
  });
  for (const { url, method, body } of requests) {
    const request = new URL(url);
    expect(request.origin).toBe(new URL(baseURL!).origin);
    expect(request.search).toBe("");
    expect(request.pathname).toMatch(
      /^\/(?:$|index\.html$|sw\.js$|manifest\.webmanifest$|icons\/pieceglade-(?:wave-(?:16|32|180|192|512)|\d+)\.png$|assets\/[\w.-]+$|pictures\/[\w-]+\.webp$)/,
    );
    expect(method).toBe("GET");
    expect(body).toBeNull();
  }
});

test("progress survives interruption and retry, and another tab can remove a running download", async ({
  page,
  context,
}, info) => {
  test.skip(
    info.project.name !== "desktop",
    "One worker race and interruption check",
  );
  let release: (() => void) | undefined;
  let attempts = 0;
  await context.route(
    "**/pictures/pillars-of-creation-1.webp",
    async (route) => {
      if (!route.request().serviceWorker()) return route.continue();
      attempts++;
      if (attempts === 1) {
        await new Promise<void>((resolve) => {
          release = resolve;
        });
        await route.abort().catch(() => {});
      } else if (attempts === 2) {
        await new Promise<void>((resolve) => {
          release = resolve;
        });
        await route.continue().catch(() => {});
      } else await route.continue();
    },
  );
  try {
    await page.goto("/");
    await manage(page);
    await download(page).click();
    await expect(space(page).getByRole("progressbar")).toBeVisible();
    await expect(space(page)).toContainText(/Downloading · [1-9]\d?%/);
    await page.screenshot({
      path: info.outputPath("download-progress.png"),
      fullPage: true,
    });
    await expect.poll(() => attempts).toBe(1);
    await context.setOffline(true);
    release?.();
    await expect(space(page)).toContainText(
      "Download incomplete · Needs a connection",
    );
    await page.reload();
    await manage(page);
    await expect(space(page)).toContainText(
      "Download incomplete · Needs a connection",
    );
    await context.setOffline(false);
    const second = await context.newPage();
    await second.goto("/");
    await manage(second);
    await space(page)
      .getByRole("button", { name: "Retry download Space" })
      .click();
    await expect.poll(() => attempts).toBe(2);
    await space(second)
      .getByRole("button", { name: "Cancel and remove all Space pictures" })
      .click();
    release?.();
    await expect(download(page)).toBeEnabled();
    await expect(download(second)).toBeEnabled();
    await page.reload();
    await manage(page);
    await expect(download(page)).toBeEnabled();
    await download(page).click();
    await expect(remove(second)).toBeEnabled();
  } finally {
    release?.();
  }
});

test("a successful retry in another tab clears the previous download error", async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== "desktop", "One cross-tab retry check");
  const picture = "**/pictures/pillars-of-creation-1.webp";
  await context.route(picture, (route) =>
    route.request().serviceWorker() ? route.abort() : route.continue(),
  );
  await page.goto("/");
  await manage(page);
  await download(page).click();
  await expect(space(page).getByRole("alert")).toContainText(
    "Download did not finish",
  );
  await context.unroute(picture);

  const second = await context.newPage();
  await second.goto("/");
  await manage(second);
  await space(second)
    .getByRole("button", { name: "Retry download Space" })
    .click();
  await expect(space(page)).toContainText("On this device");
  await expect(space(page).getByRole("alert")).toHaveCount(0);
});

test("closing the size picker reconciles a collection removed in another tab", async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== "desktop", "One cross-tab dialog check");
  await page.goto("/");
  await startJustPlay(page);
  await page.getByRole("button", { name: "Home", exact: true }).click();
  await manage(page);
  await download(page).click();
  await expect(remove(page)).toBeEnabled();
  await returnToPictures(page);
  await page.getByRole("button", { name: "Filters", exact: true }).click();
  await page.getByRole("checkbox", { name: "Downloaded" }).check();
  await page.getByRole("button", { name: "Play Cosmic Cliffs" }).click();
  const dialog = page.getByRole("dialog", { name: "Cosmic Cliffs" });
  await expect(dialog).toBeVisible();

  await page.evaluate(() => {
    window.addEventListener(
      "offline-pictures-change",
      () => {
        document.documentElement.dataset.cacheChanged = "true";
      },
      { once: true },
    );
  });
  const second = await context.newPage();
  await second.goto("/");
  await manage(second);
  await removeSpace(second);
  await expect(download(second)).toBeEnabled();
  await expect(page.locator("html")).toHaveAttribute(
    "data-cache-changed",
    "true",
  );
  await dialog.getByRole("button", { name: "Back", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Play Cosmic Cliffs" }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Continue Dino Valley" }),
  ).toBeVisible();

  await page.getByRole("button", { name: "Filters", exact: true }).click();
  await page.getByRole("checkbox", { name: "Downloaded" }).uncheck();
  await page
    .getByRole("navigation", { name: "Collections" })
    .getByRole("button", { name: /^Space/ })
    .click();
  const card = page.getByRole("button", { name: "Play Cosmic Cliffs" });
  await expect(card).not.toContainText("On this device");
  await download(second).click();
  await expect(card).toContainText("On this device");
  await removeSpace(second);
  await expect(card).not.toContainText("On this device");
});

test("a shell upgrade retains downloaded art and detects an evicted entry", async ({
  context,
  page,
  baseURL,
}, info) => {
  test.skip(
    info.project.name !== "desktop",
    "One service worker upgrade check",
  );
  let upgraded = false;
  const server = createServer(async (request, response) => {
    try {
      const upstream = await fetch(new URL(request.url!, baseURL));
      if (request.url === "/sw.js") {
        const worker = await upstream.text();
        response.setHeader("Content-Type", "text/javascript");
        response.setHeader("Cache-Control", "no-store");
        response.end(
          upgraded
            ? worker.replace(/"version":"(\w+)"/, '"version":"upgrade-$1"')
            : worker,
        );
        return;
      }
      response.statusCode = upstream.status;
      const contentType = upstream.headers.get("content-type");
      if (contentType) response.setHeader("Content-Type", contentType);
      response.end(Buffer.from(await upstream.arrayBuffer()));
    } catch {
      response.writeHead(502).end();
    }
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string")
    throw new Error("Expected a local server address");
  const origin = `http://127.0.0.1:${address.port}`;
  try {
    await page.goto(origin);
    await manage(page);
    await download(page).click();
    await expect(remove(page)).toBeVisible();
    upgraded = true;
    await page.evaluate(async () =>
      (await navigator.serviceWorker.ready).update(),
    );
    await expect
      .poll(() =>
        page.evaluate(
          async () => (await navigator.serviceWorker.ready).waiting?.state,
        ),
      )
      .toBe("installed");
    await page.close();
    const next = await context.newPage();
    await next.goto(origin);
    await expect
      .poll(() =>
        next.evaluate(async () =>
          (await caches.keys()).filter((name) =>
            name.startsWith("pieceglade-shell-"),
          ),
        ),
      )
      .toEqual([expect.stringMatching(/^pieceglade-shell-upgrade-/)]);
    await context.setOffline(true);
    await next.reload();
    await manage(next);
    await expect(remove(next)).toBeVisible();
    await next.evaluate(async () => {
      const name = (await caches.keys()).find((entry) =>
        entry.startsWith("pieceglade-collection-space-"),
      )!;
      await (await caches.open(name)).delete("/pictures/cosmic-cliffs-1.webp");
    });
    await next.reload();
    await manage(next);
    await expect(space(next)).toContainText(
      "Download incomplete · Needs a connection",
    );
    await expect(
      space(next).locator("[data-download-row=cosmic-cliffs-1]"),
    ).not.toContainText("On this device");
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test("gates Offline collections with the reading check and configured Parent PIN", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "desktop", "One gate journey");
  await page.goto("/");
  await navigation(page).click();
  await expect(offlineEntry(page)).toHaveCount(0);
  await page
    .getByRole("navigation")
    .getByRole("button", { name: "Home", exact: true })
    .click();
  await openHomeSettings(page);
  await offlineEntry(page).click();
  await answerOfflineCheck(page, true);
  const gate = grownUps(page);
  await expect(gate.getByRole("status")).toContainText(
    "Try the hold and reading check again",
  );
  await gate.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(page.locator(".home-settings")).toHaveAttribute("open", "");
  await expect(offlineEntry(page)).toBeFocused();
  await expect(offlineTitle(page)).toHaveCount(0);

  await page
    .getByRole("button", { name: "Switch player, current player Guest" })
    .click();
  const picker = page.locator(".player-dialog");
  await picker.getByRole("button", { name: "Grown-ups" }).click();
  await answerOfflineCheck(page);
  await gate.getByRole("button", { name: "Set PIN", exact: true }).click();
  await gate.getByLabel("New four-digit PIN").fill("4926");
  await gate.getByLabel("Repeat PIN").fill("4926");
  await gate.getByRole("button", { name: "Save PIN" }).click();
  await expect(gate.getByRole("status")).toHaveText("Parent PIN saved.");
  await gate.getByRole("button", { name: "Lock and go back" }).click();
  await picker.getByRole("button", { name: "Close" }).click();
  await openHomeSettings(page);
  await offlineEntry(page).focus();

  await expect(
    page.getByRole("button", { name: "Restore from a backup" }),
  ).toHaveAccessibleDescription("Requires a grown-up check");
  await offlineEntry(page).click();
  await expect(gate).toHaveAccessibleName("Parent PIN");
  const enter = async (pin: string) => {
    await gate.getByLabel("Four-digit PIN", { exact: true }).fill(pin);
    await gate.getByRole("button", { name: "Continue", exact: true }).click();
  };
  await enter("1111");
  await expect(gate.getByRole("status")).toContainText("PIN didn’t match");
  await gate.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(offlineTitle(page)).toHaveCount(0);
  await expect(page.locator(".home-settings")).toHaveAttribute("open", "");
  await expect(offlineEntry(page)).toBeFocused();
  await offlineEntry(page).click();
  await enter("4926");
  await expect(offlineTitle(page)).toBeFocused();
  await offlineBack(page).click();
  await expect(page.locator(".home-settings")).toHaveAttribute("open", "");
  await expect(offlineEntry(page)).toBeFocused();
});

test("individual downloads cache the exact pair, survive a failed thumbnail and play offline", async ({
  page,
  context,
}, info) => {
  test.skip(
    info.project.name !== "desktop",
    "One exact-cache and offline playback check",
  );
  const thumbnail = "**/pictures/cosmic-cliffs-1-thumb.webp";
  await context.route(thumbnail, (route) =>
    route.request().serviceWorker() ? route.abort() : route.continue(),
  );
  await page.goto("/");
  await manage(page);
  const downloadPicture = page.getByRole("button", {
    name: "Download Cosmic Cliffs",
    exact: true,
  });
  const picture = page.locator("[data-download-row=cosmic-cliffs-1]");
  await downloadPicture.click();
  await expect(picture).toContainText("Download incomplete");
  const second = await context.newPage();
  await second.goto("/");
  await manage(second);
  await context.unroute(thumbnail);
  await second
    .getByRole("button", { name: "Retry download Cosmic Cliffs" })
    .click();
  const removePicture = (tab: Page) =>
    tab.getByRole("button", { name: "Remove Cosmic Cliffs", exact: true });
  await expect(removePicture(page)).toBeVisible();
  const cachedPaths = () =>
    page.evaluate(async () => {
      const name = (await caches.keys()).find((key) =>
        key.startsWith("pieceglade-collection-space-"),
      );
      return name
        ? (await (await caches.open(name)).keys())
            .map(({ url }) => new URL(url).pathname)
            .sort()
        : [];
    });
  expect(await cachedPaths()).toEqual([
    "/pictures/cosmic-cliffs-1-thumb.webp",
    "/pictures/cosmic-cliffs-1.webp",
  ]);
  await offlineBack(page).click();
  const partial = page.getByRole("button", { name: /^Space / });
  await expect(partial).toHaveText(/1 of 5 downloaded/);
  await expect(partial).toBeFocused();
  await context.setOffline(true);
  await offlineBack(page).click();
  await navigation(page).click();
  await page.getByRole("searchbox").fill("Cosmic Cliffs");
  const play = page.getByRole("button", { name: "Play Cosmic Cliffs" });
  await expect(play).toBeEnabled();
  await play.click();
  await playSetup(page);
  await expect(
    page.getByRole("heading", { name: "Cosmic Cliffs" }),
  ).toBeVisible();
  await removePicture(second).click();
  await expect(removePicture(second)).toHaveCount(0);
  expect(await cachedPaths()).toEqual([]);
});

test("shows the unavailable state when offline downloads are unsupported", async ({
  page,
}, info) => {
  const landscape = info.project.name === "tablet";
  test.skip(
    !landscape && info.project.name !== "desktop",
    "Unsupported state on desktop and iPad landscape",
  );
  if (landscape) await page.setViewportSize({ width: 1133, height: 606 });
  await page.addInitScript(() => {
    Reflect.deleteProperty(Navigator.prototype, "serviceWorker");
  });
  await page.goto("/");
  await manage(page);
  await expect(
    page.getByText(/Offline downloads aren’t supported here/),
  ).toBeVisible();
  await expect(download(page)).toHaveCount(0);
  await expect(page.locator(".collection-banner")).toBeVisible();
  await expect(space(page)).toContainText("678.7 KB");
  await expect(space(page)).not.toContainText("Status unavailable");
  await captureOffline(page, info, "offline-unsupported");
});

test("captures clean collection list and per-picture management", async ({
  page,
}, info) => {
  const landscape = info.project.name === "tablet";
  test.skip(
    info.project.name === "compact-touch",
    "Uses the four review layouts",
  );
  if (landscape) await page.setViewportSize({ width: 1133, height: 606 });
  await page.goto("/");
  if (landscape) {
    const browse = page.getByRole("button", { name: "See all 12 collections" });
    await expect(browse).toBeInViewport({ ratio: 1 });
    await expect(offlineEntry(page)).toBeHidden();
    await captureOffline(page, info, "offline-home-closed");
    const browseBefore = await browse.boundingBox();
    await openHomeSettings(page);
    await expect(offlineEntry(page)).toHaveAccessibleDescription(
      "Requires a grown-up check",
    );
    await expect(
      page.getByRole("button", { name: "Home Screen & storage help" }),
    ).toBeInViewport({ ratio: 1 });
    await expect(offlineEntry(page)).toBeInViewport({ ratio: 1 });
    await expect(browse).toBeInViewport({ ratio: 1 });
    expect(await browse.boundingBox()).toEqual(browseBefore);
    await captureOffline(page, info, "offline-home-launcher");
    await page.setViewportSize({ width: 1133, height: 654 });
    await captureOffline(page, info, "offline-home-launcher-654");
    await page.setViewportSize({ width: 1133, height: 606 });
    await offlineEntry(page).click();
    await expect(
      grownUps(page).getByRole("button", { name: "Hold for two seconds" }),
    ).toBeVisible();
    await captureOffline(page, info, "offline-gate");
    await grownUps(page)
      .getByRole("button", { name: "Cancel", exact: true })
      .click();
    await expect(offlineEntry(page)).toBeFocused();
    await expect(page.locator(".home-settings")).toHaveAttribute("open", "");
    expect(await browse.boundingBox()).toEqual(browseBefore);
    await expect(offlineTitle(page)).toHaveCount(0);
    await captureOffline(page, info, "offline-gate-cancelled");
  }
  await offlineList(page);
  const spaceEntry = page.getByRole("button", { name: /^Space / });
  await expect(spaceEntry).toContainText("Not downloaded · 678.7 KB");
  await expect(offlineTitle(page)).toBeFocused();
  await expect(offlineTitle(page)).toHaveCSS("outline-style", "none");
  await expect(offlineBack(page)).toHaveAccessibleDescription("Return to Home");
  const heading = await offlineTitle(page).boundingBox();
  const back = await offlineBack(page).boundingBox();
  // The title starts the header like the other pages; Back sits opposite.
  expect(back!.x).toBeGreaterThan(heading!.x + heading!.width);
  expect(back!.y + back!.height / 2).toBeGreaterThan(heading!.y);
  expect(back!.y + back!.height / 2).toBeLessThan(heading!.y + heading!.height);
  const capture = (name: string) => captureOffline(page, info, name);
  await capture("offline-list");
  if (landscape) {
    await page.setViewportSize({ width: 1133, height: 654 });
    await capture("offline-list-654");
    await page.setViewportSize({ width: 1133, height: 606 });
  }
  await spaceEntry.click();
  await expect(offlineBack(page)).toHaveAccessibleDescription(
    "Return to the collection list",
  );
  await expect(download(page)).toHaveClass("primary");
  await expect(download(page)).toHaveAccessibleDescription("678.7 KB download");
  await page
    .getByRole("button", { name: "Download Cosmic Cliffs", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Remove Cosmic Cliffs", exact: true }),
  ).toBeVisible();
  await expect(space(page)).toContainText("1 of 5 downloaded");
  await expect(download(page)).toHaveAccessibleDescription(/KB remaining/);
  await expect(remove(page)).toBeVisible();
  const downloadBox = await download(page).boundingBox();
  const removeBox = await remove(page).boundingBox();
  expect(removeBox!.y).toBeGreaterThan(downloadBox!.y + downloadBox!.height);
  for (const target of [
    removeBox,
    await page
      .getByRole("button", { name: "Remove Cosmic Cliffs", exact: true })
      .boundingBox(),
  ]) {
    expect(target!.height).toBeGreaterThanOrEqual(44);
    expect(target!.width).toBeGreaterThanOrEqual(44);
  }
  await offlineTitle(page).focus();
  await capture("offline-detail");
  if (landscape) {
    await page.setViewportSize({ width: 1133, height: 654 });
    await capture("offline-detail-654");
  }
  await offlineBack(page).press("Enter");
  await expect(spaceEntry).toBeFocused();
  await expect(spaceEntry).toContainText("1 of 5 downloaded · 678.7 KB");
  await capture("offline-list-partial");
  await offlineBack(page).press("Enter");
  await expect(offlineEntry(page)).toBeFocused();
  await expect(page.locator(".home-settings")).toHaveAttribute("open", "");
  if (landscape) {
    await expect(
      page.getByRole("button", { name: "See all 12 collections" }),
    ).toBeInViewport({ ratio: 1 });
    await capture("offline-home-back-focus");
  }
});

test("another tab can cancel one picture without deleting other offline art", async ({
  page,
  context,
}, info) => {
  test.skip(
    info.project.name !== "desktop",
    "One cross-tab individual cancellation check",
  );
  let release: (() => void) | undefined;
  await context.route(
    "**/pictures/pillars-of-creation-1-thumb.webp",
    async (route) => {
      if (!route.request().serviceWorker()) return route.continue();
      await new Promise<void>((resolve) => {
        release = resolve;
      });
      await route.continue().catch(() => {});
    },
  );
  try {
    await page.goto("/");
    await manage(page);
    await page
      .getByRole("button", { name: "Download Cosmic Cliffs", exact: true })
      .click();
    await expect(
      page.getByRole("button", { name: "Remove Cosmic Cliffs", exact: true }),
    ).toBeVisible();
    const second = await context.newPage();
    await second.goto("/");
    await manage(second);
    const title = "Star Pillars";
    const start = page.getByRole("button", {
      name: `Download ${title}`,
      exact: true,
    });
    await start.click();
    await expect.poll(() => Boolean(release)).toBe(true);
    await second
      .getByRole("button", { name: `Cancel and remove ${title}` })
      .click();
    release?.();
    await expect(start).toBeVisible();
    await expect(
      second.getByRole("button", { name: "Remove Cosmic Cliffs", exact: true }),
    ).toBeVisible();
    expect(
      await page.evaluate(async () => {
        const name = (await caches.keys()).find((key) =>
          key.startsWith("pieceglade-collection-space-"),
        )!;
        return (await (await caches.open(name)).keys()).length;
      }),
    ).toBe(2);
  } finally {
    release?.();
  }
});

test("captures individual download progress on iPad landscape", async ({
  page,
  baseURL,
}, info) => {
  test.skip(info.project.name !== "tablet", "iPad landscape capture");
  let release: (() => void) | undefined;
  const server = createServer(async (request, response) => {
    try {
      const upstream = await fetch(new URL(request.url!, baseURL));
      const bytes = Buffer.from(await upstream.arrayBuffer());
      if (request.url === "/pictures/pillars-of-creation-1-thumb.webp") {
        await new Promise<void>((resolve) => {
          release = resolve;
        });
      }
      response.statusCode = upstream.status;
      const contentType = upstream.headers.get("content-type");
      if (contentType) response.setHeader("Content-Type", contentType);
      response.end(bytes);
    } catch {
      response.writeHead(502).end();
    }
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string")
    throw new Error("Expected a local server address");
  try {
    await page.setViewportSize({ width: 1133, height: 606 });
    await page.goto(`http://127.0.0.1:${address.port}`);
    await manage(page);
    await page
      .getByRole("button", { name: "Download Star Pillars", exact: true })
      .click();
    await expect.poll(() => Boolean(release)).toBe(true);
    const progress = page.getByRole("progressbar", {
      name: "Star Pillars download progress",
    });
    await expect(progress).toBeVisible();
    await expect(progress).not.toHaveAttribute("value");
    await captureOffline(page, info, "offline-picture-progress");
    await page.setViewportSize({ width: 1133, height: 654 });
    await captureOffline(page, info, "offline-picture-progress-654");
    release?.();
    await expect(
      page.getByRole("button", { name: "Remove Star Pillars", exact: true }),
    ).toBeVisible();
  } finally {
    release?.();
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test("downloads and removes one picture from its puzzle screen", async ({
  page,
}, info) => {
  await page.goto("/");
  await page.evaluate(() =>
    navigator.serviceWorker.ready.then(() => undefined),
  );
  await page.reload();
  await navigation(page).click();
  await page.locator('[data-collection="space"]').click();
  await page.locator(".library button[data-picture]").first().click();
  const panel = page.locator(".puzzle-setup[open] .puzzle-offline");
  await expect(panel.locator(".puzzle-offline-state")).toHaveText(
    "Not downloaded",
  );
  await captureOffline(page, info, "puzzle-not-downloaded");
  // The expanded size list keeps its room; the action returns with Fewer.
  const more = page.locator(".puzzle-setup[open] .setup-more");
  await more.press("Enter");
  await expect(panel).toBeHidden();
  await more.press("Enter");
  await expect(panel).toBeVisible();
  await panel.getByRole("button", { name: "Download for offline" }).click();
  await expect(panel.locator(".puzzle-offline-state")).toHaveText("Downloaded");
  await captureOffline(page, info, "puzzle-downloaded");
  const trash = panel.getByRole("button", { name: /^Remove downloaded / });
  await trash.click();
  await grownUps(page).getByRole("button", { name: "Cancel" }).click();
  await expect(panel.locator(".puzzle-offline-state")).toHaveText("Downloaded");
  await trash.click();
  await answerOfflineCheck(page);
  await expect(
    panel.getByRole("button", { name: "Download for offline" }),
  ).toBeVisible();
});

test("keyboard focus stays on the summary when the bulk control goes away", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "desktop", "Keyboard check in Chromium");
  await page.goto("/");
  await offlineList(page);
  const summary = page.locator(".offline-all");
  const all = page.getByRole("button", { name: /^Download all collections/ });
  await all.press("Enter");
  const stop = page.getByRole("button", { name: "Stop after this one" });
  await expect(stop).toBeFocused();
  // Progress redraws replace the button, so press on whatever holds focus.
  await page.keyboard.press("Enter");
  await expect(summary).toBeFocused();
  await expect(all).toBeVisible();
  await expect(summary).toBeFocused();
  await all.press("Enter");
  await expect(summary).toContainText(/(\d+) of \1 collections/, {
    timeout: 60_000,
  });
  await expect(summary).toBeFocused();
});

test("installs the shell behind a host that redirects index.html to the root", async ({
  page,
  baseURL,
}, info) => {
  test.skip(
    info.project.name !== "desktop",
    "Service worker check in Chromium",
  );
  // Cloudflare's static assets answer /index.html with a 307 to /.
  const server = createServer(async (request, response) => {
    try {
      if (request.url === "/index.html") {
        response.writeHead(307, { Location: "/" }).end();
        return;
      }
      const upstream = await fetch(new URL(request.url!, baseURL));
      response.statusCode = upstream.status;
      const contentType = upstream.headers.get("content-type");
      if (contentType) response.setHeader("Content-Type", contentType);
      response.end(Buffer.from(await upstream.arrayBuffer()));
    } catch {
      response.writeHead(502).end();
    }
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const address = server.address();
  if (!address || typeof address === "string")
    throw new Error("Expected a local server address");
  const origin = `http://127.0.0.1:${address.port}`;
  try {
    await page.goto(origin);
    await manage(page);
    await expect(download(page)).toBeVisible();
  } finally {
    await new Promise<void>((done) => {
      server.close(() => done());
      server.closeAllConnections();
    });
  }
  // With the host gone, both shell addresses come from the cache.
  for (const path of ["/", "/index.html"]) {
    await page.goto(origin + path);
    await expect(page.getByRole("button", { name: "Just play" })).toBeVisible();
  }
});

test("offline Home offers every playable picture world and follows the connection", async ({
  page,
  context,
}, info) => {
  await page.goto("/");
  await offlineList(page);
  // Storybook is outside the featured worlds that Home shows online.
  await page.getByRole("button", { name: /^Storybook / }).click();
  await page
    .getByRole("button", { name: /^Download (?!all)/ })
    .first()
    .click();
  await expect(
    page.getByRole("button", { name: /^Remove (?!all)/ }),
  ).toBeVisible();
  await offlineBack(page).click();
  await offlineBack(page).click();

  const worlds = page.getByRole("region", { name: "Puzzle collections" });
  const tiles = worlds.locator(".collection-choice");
  const dinosaurs = worlds.getByRole("button", { name: /^Dinosaurs/ });
  const storybook = worlds.getByRole("button", { name: /^Storybook/ });
  const seeAll = (count: string) =>
    worlds.getByRole("button", { name: `See all ${count}`, exact: true });
  await expect(tiles).toHaveCount(5);
  await expect(seeAll("12 collections")).toBeVisible();

  await dinosaurs.focus();
  await context.setOffline(true);
  await expect(tiles).toHaveCount(2);
  await expect(seeAll("2 collections")).toBeVisible();
  await expect(dinosaurs).toContainText("1 puzzle");
  await expect(storybook).toContainText("1 puzzle");
  await expect(dinosaurs).toBeFocused();
  await page.screenshot({
    path: info.outputPath("offline-home.png"),
    scale: "css",
  });
  // WebKit in Playwright cannot reload a controlled page while offline.
  if (info.project.name === "desktop") {
    await page.reload();
    await expect(tiles).toHaveCount(2);
    await expect(seeAll("2 collections")).toBeVisible();
  }
  await context.setOffline(false);
  await expect(tiles).toHaveCount(5);
  await expect(storybook).toHaveCount(0);
  await expect(seeAll("12 collections")).toBeVisible();
});
