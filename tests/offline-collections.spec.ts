import { placeSeeded, playSetup } from "./seeded-helpers";
import { writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { expect as baseExpect, test, type Page } from "@playwright/test";

const expect = baseExpect.configure({ timeout: 15_000 });

test.describe.configure({ timeout: 120_000 });

const navigation = (page: Page) =>
  page
    .getByRole("navigation")
    .getByRole("button", { name: /^(Pictures|Library|Explore)$/ });
const space = (page: Page) => page.locator('[data-pack="space"]');
const download = (page: Page) =>
  space(page).getByRole("button", { name: "Download Space", exact: true });
const remove = (page: Page) =>
  space(page).getByRole("button", { name: "Remove Space", exact: true });

async function manage(page: Page) {
  await navigation(page).click();
  await page
    .getByRole("button", { name: "Offline collections", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Offline collections" }),
  ).toBeFocused();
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
  await expect(page.locator('[data-pack="photography"]')).toContainText(
    "Needs a connection",
  );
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

  await page.getByRole("button", { name: "Back to pictures" }).click();
  const query = page.getByRole("searchbox", { name: "Search pictures" });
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
  await expect(page.getByText("Guest table saved.")).toBeVisible();
  await page.reload();
  const resume = page.getByRole("button", { name: "Continue Guest table" });
  await resume.click();
  await expect(
    page.getByRole("status", { name: "Puzzle progress" }),
  ).toHaveText("1 of 4 pieces placed");
  await page.getByRole("button", { name: "Home", exact: true }).click();
  await manage(page);
  await remove(page).click();
  await expect(space(page)).toContainText("Needs a connection");
  await page.reload();
  await resume.click();
  await expect(
    page.getByText(
      /Couldn’t open Cosmic Cliffs.*Your saved table is still here/,
    ),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Manage offline collections" })
    .click();
  await expect(space(page)).toContainText("Needs a connection");
  await page.getByRole("button", { name: "Back to pictures" }).click();
  await page.getByRole("button", { name: "Filters", exact: true }).click();
  await page.getByRole("checkbox", { name: "Downloaded" }).check();
  await query.fill("Cosmic Cliffs");
  await expect(
    page.getByRole("heading", { name: /No pictures match/ }),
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
      /^\/(?:$|index\.html$|sw\.js$|manifest\.webmanifest$|icons\/pieceglade-\d+\.png$|assets\/[\w.-]+$|pictures\/[\w-]+\.webp$)/,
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
      .getByRole("button", { name: "Cancel download and remove Space" })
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
  await page.getByRole("button", { name: "Just play" }).click();
  await page.getByRole("button", { name: "Home", exact: true }).click();
  await manage(page);
  await download(page).click();
  await expect(remove(page)).toBeEnabled();
  await page.getByRole("button", { name: "Back to pictures" }).click();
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
  await remove(second).click();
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

  await page.getByRole("checkbox", { name: "Downloaded" }).uncheck();
  await page
    .getByRole("navigation", { name: "Collections" })
    .getByRole("button", { name: /^Space/ })
    .click();
  const card = page.getByRole("button", { name: "Play Cosmic Cliffs" });
  await expect(card).not.toContainText("On this device");
  await download(second).click();
  await expect(card).toContainText("On this device");
  await remove(second).click();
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
    await expect(space(next)).not.toContainText("On this device");
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
