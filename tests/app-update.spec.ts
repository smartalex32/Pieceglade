import { openHomeSettings } from "./home-settings";
import { expect, test, type Page } from "@playwright/test";
import { createHash } from "node:crypto";
import { createServer, type Server } from "node:http";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import { extname, resolve } from "node:path";
import fixtures from "./fixtures/pre-update-saves.json" with { type: "json" };
import { updateJournalKey } from "../src/update-storage";

let server: Server;
let origin: string;
let release: number;
let legacy: string | undefined;

const types: Record<string, string> = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
};

test.beforeEach(async () => {
  release = 1;
  legacy = undefined;
  const shell = await readFile("dist/index.html", "utf8");
  const worker = await readFile("dist/sw.js", "utf8");
  const newline = worker.indexOf("\n");
  const settings = JSON.parse(
    worker.slice("const build = ".length, newline - 1),
  );
  server = createServer(async (request, response) => {
    const path = new URL(request.url!, "http://localhost").pathname;
    const html = shell.replace(
      "<head>",
      `<head><meta name="test-release" content="${release}">`,
    );
    const digest = createHash("sha256").update(html);
    response.setHeader("Cache-Control", "no-store");
    try {
      const body =
        legacy && release === 1
          ? await readFile(
              resolve(legacy, path === "/" ? "index.html" : "." + path),
            )
          : path === "/sw.js"
            ? `const build = ${JSON.stringify({
                ...settings,
                version: digest.copy().digest("hex"),
                integrity: settings.integrity.map(
                  (value: string, index: number) =>
                    settings.files[index] === "index.html"
                      ? "sha256-" + digest.digest("base64")
                      : value,
                ),
              })};${worker.slice(newline)}`
            : path === "/" || path === "/index.html"
              ? html
              : path === "/seed.html"
                ? "<!doctype html><title>Seed old saves</title>"
                : await readFile(resolve("dist", "." + path));
      response.setHeader(
        "Content-Type",
        types[extname(path || ".html")] ??
          (path === "/" ? "text/html" : "application/octet-stream"),
      );
      response.end(body);
    } catch {
      response.writeHead(404).end();
    }
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

test.afterEach(async () => {
  await new Promise<void>((done) => {
    server.close(() => done());
    server.closeAllConnections();
  });
});

async function records(page: Page, writes: Record<string, unknown> = {}) {
  return page.evaluate(async (writes) => {
    const request = indexedDB.open("pieceglade", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("guest");
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    try {
      const transaction = database.transaction(
        "guest",
        Object.keys(writes).length ? "readwrite" : "readonly",
      );
      const store = transaction.objectStore("guest");
      for (const [key, value] of Object.entries(writes)) store.put(value, key);
      const keys = store.getAllKeys();
      const values = store.getAll();
      return await new Promise<Record<string, unknown>>((resolve, reject) => {
        transaction.oncomplete = () =>
          resolve(
            Object.fromEntries(
              keys.result.map((key, index) => [key, values.result[index]]),
            ),
          );
        transaction.onabort = () => reject(transaction.error);
      });
    } finally {
      database.close();
    }
  }, writes);
}

async function control(page: Page) {
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
}

async function deploy(page: Page) {
  release++;
  await page.evaluate(async () => {
    const registration = await navigator.serviceWorker.ready;
    await registration.update();
  });
  await page.waitForFunction(
    async () => !!(await navigator.serviceWorker.ready).waiting,
  );
}

async function capture(page: Page, name: string) {
  const folder = process.env.PIECEGLADE_UPDATE_EVIDENCE;
  if (!folder) return;
  await mkdir(folder, { recursive: true });
  await page.screenshot({ path: resolve(folder, name + ".png") });
}

function releaseMarker(page: Page) {
  return page.locator('meta[name="test-release"]');
}

async function seed(page: Page) {
  await page.goto(origin + "/seed.html");
  const original = {
    table: fixtures.rawKeyValueExamples.table,
    "attempts:table":
      fixtures.rawKeyValueExamples["attempts:tableAfterArchiveAssertion"],
    "future-data": { nested: [1, 2] },
    players: { schema: 1, profiles: [], active: null },
    "household-pin": { version: 1, revision: 1, hash: null },
    "favourites:guest": ["dino-valley-1"],
  };
  await records(page, original);
  await page.goto(origin);
  await control(page);
  await expect(
    page.getByRole("button", { name: "Continue Guest table" }),
  ).toBeVisible();
  return original;
}

test("waits for play and pending writes across tabs, then preserves the exact table through repeated updates", async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== "desktop", "Cross-tab lifecycle in Chromium");
  await seed(page);
  await page.getByRole("button", { name: "Pictures", exact: true }).click();
  await page
    .getByRole("button", { name: "Offline collections", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Download Space", exact: true })
    .click();
  await expect(page.locator('[data-pack="space"]')).toContainText(
    "On this device",
  );
  await page.getByRole("button", { name: "Home", exact: true }).click();
  const other = await context.newPage();
  await other.goto(origin);
  await control(other);
  await page.getByRole("button", { name: "Continue Guest table" }).click();
  const board = page.getByRole("button", { name: "Puzzle board", exact: true });
  const shelf = () =>
    page
      .locator("[data-piece]")
      .evaluateAll((pieces) =>
        pieces.map((piece) => Number(piece.getAttribute("data-piece"))),
      );
  await expect(board).toBeEnabled();
  const cut = await board.getAttribute("data-cut");
  const order = await shelf();
  expect(cut).toBe("68bc055f");
  expect(createHash("sha256").update(JSON.stringify(order)).digest("hex")).toBe(
    "b5ea2d5c307fca9dcce090364d5065cc198afe8b325c1ee89ed3f670a9e17f79",
  );

  await deploy(other);
  await expect(page.getByRole("button", { name: "Update now" })).toHaveCount(0);
  await other.getByRole("button", { name: "Update now" }).click();
  await expect(other.getByRole("region", { name: "App update" })).toContainText(
    "return to Home",
  );
  await page.getByRole("button", { name: "Home", exact: true }).click();

  await page.evaluate(() => {
    void navigator.locks.request(
      "pieceglade:app-update",
      { mode: "shared" },
      () =>
        new Promise<void>((resolve) =>
          window.addEventListener("release-test-write", () => resolve(), {
            once: true,
          }),
        ),
    );
  });
  await page.waitForFunction(async () =>
    (await navigator.locks.query()).held?.some(
      (lock) => lock.name === "pieceglade:app-update",
    ),
  );
  await other.getByRole("button", { name: "Update now" }).click();
  await expect(other.getByRole("region", { name: "App update" })).toContainText(
    "return to Home",
  );
  await page.evaluate(() =>
    window.dispatchEvent(new Event("release-test-write")),
  );

  const { [updateJournalKey]: _firstJournal, ...beforeUpdate } =
    await records(page);
  await other.getByRole("button", { name: "Update now" }).click();
  await expect(releaseMarker(other)).toHaveAttribute("content", "2");
  await expect(releaseMarker(page)).toHaveAttribute("content", "2");
  expect(await records(page)).toEqual({
    ...beforeUpdate,
    [updateJournalKey]: {
      migration: 1,
      snapshot: expect.arrayContaining(Object.entries(beforeUpdate)),
    },
  });
  await page.getByRole("button", { name: "Continue Guest table" }).click();
  await expect(board).toHaveAttribute("data-cut", cut!);
  expect(await shelf()).toEqual(order);

  await page.getByRole("button", { name: "Home", exact: true }).click();
  const { [updateJournalKey]: _secondJournal, ...beforeRepeatedUpdate } =
    await records(page);
  await deploy(page);
  await page.getByRole("button", { name: "Update now" }).click();
  await expect(releaseMarker(page)).toHaveAttribute("content", "3");
  expect(await records(page)).toEqual({
    ...beforeRepeatedUpdate,
    [updateJournalKey]: {
      migration: 1,
      snapshot: expect.arrayContaining(Object.entries(beforeRepeatedUpdate)),
    },
  });
  await context.setOffline(true);
  await page.reload();
  await page.getByRole("button", { name: "Pictures", exact: true }).click();
  await page
    .getByRole("button", { name: "Offline collections", exact: true })
    .click();
  await expect(page.locator('[data-pack="space"]')).toContainText(
    "On this device",
  );
});

test("a failed new attempt releases its play lock on Home", async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== "desktop", "Cross-tab lifecycle in Chromium");
  await seed(page);
  const other = await context.newPage();
  await other.goto(origin);
  await control(other);
  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (value, key) {
      if (key === "table")
        throw new DOMException("Injected save fault", "QuotaExceededError");
      return put.call(this, value, key);
    };
  });
  await page.getByRole("button", { name: "Puzzle details" }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "New shuffle" })
    .click();
  await expect(
    page.getByText(/Couldn’t start the new attempt/).first(),
  ).toBeVisible();
  await deploy(other);
  await other.getByRole("button", { name: "Update now" }).click();
  await expect(releaseMarker(other)).toHaveAttribute("content", "2");
  await expect(releaseMarker(page)).toHaveAttribute("content", "2");
});

test("a failed checkpoint leaves the worker waiting and newer data intact", async ({
  page,
}, info) => {
  test.skip(
    info.project.name !== "desktop",
    "Update fault injection in Chromium",
  );
  await seed(page);
  await deploy(page);
  await page.evaluate((key) => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (value, recordKey) {
      if (recordKey === key)
        throw new DOMException("Injected quota fault", "QuotaExceededError");
      return put.call(this, value, recordKey);
    };
  }, updateJournalKey);
  const before = await records(page, { "future-data": { newer: true } });
  await page.getByRole("button", { name: "Update now" }).click();
  await expect(page.getByRole("region", { name: "App update" })).toContainText(
    "couldn’t prepare",
  );
  await expect(releaseMarker(page)).toHaveAttribute("content", "1");
  await expect(page.getByRole("button", { name: "Update now" })).toBeFocused();
  await capture(page, "desktop-snapshot-failed");
  expect(await records(page)).toEqual(before);
  await page.reload();
  await page.getByRole("button", { name: "Update now" }).click();
  await expect(releaseMarker(page)).toHaveAttribute("content", "2");
  expect((await records(page))["future-data"]).toEqual({ newer: true });
});

test("retry resumes an interrupted migration without replacing post-checkpoint saves", async ({
  page,
}, info) => {
  const original = await seed(page);
  const previous = await records(page);
  const journal = previous[updateJournalKey] as {
    migration: number;
    snapshot: unknown[];
  };
  await records(page, {
    [updateJournalKey]: { ...journal, migration: 0 },
    "future-data": { newer: true },
  });
  await page.addInitScript((key) => {
    if (sessionStorage.getItem("migration-failed")) return;
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (value, recordKey) {
      if (recordKey === key && value.migration === 1) {
        sessionStorage.setItem("migration-failed", "true");
        this.transaction.abort();
        throw new DOMException("Injected termination", "AbortError");
      }
      return put.call(this, value, recordKey);
    };
  }, updateJournalKey);
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "Saved puzzles couldn’t be opened" }),
  ).toBeFocused();
  await capture(page, info.project.name + "-recovery");
  expect((await records(page))[updateJournalKey]).toEqual({
    ...journal,
    migration: 0,
  });
  await page.getByRole("button", { name: "Reload and try again" }).click();
  await expect(
    page.getByRole("button", { name: "Continue Guest table" }),
  ).toBeVisible();
  expect(await records(page)).toEqual({
    ...original,
    "future-data": { newer: true },
    [updateJournalKey]: journal,
  });
});

test("without Web Locks the installed update waits for all windows to close", async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== "desktop", "Native lifecycle in Chromium");
  await context.addInitScript(() =>
    Object.defineProperty(navigator, "locks", { value: undefined }),
  );
  const original = await seed(page);
  await deploy(page);
  await expect(page.getByRole("region", { name: "App update" })).toContainText(
    "close Pieceglade in every tab",
  );
  await expect(page.getByRole("button", { name: "Update now" })).toBeHidden();
  await expect(releaseMarker(page)).toHaveAttribute("content", "1");
  await page.close();
  await expect
    .poll(async () => {
      const reopened = await context.newPage();
      try {
        await reopened.goto(origin);
        await expect(
          reopened.getByRole("button", { name: "Continue Guest table" }),
        ).toBeVisible();
        return await releaseMarker(reopened).getAttribute("content");
      } finally {
        await reopened.close();
      }
    })
    .toBe("2");
  const reopened = await context.newPage();
  await reopened.goto(origin);
  expect(await records(reopened)).toMatchObject(original);
});

for (const appearance of ["Playful", "Adventure", "Classic"]) {
  test(`update banner fits ${appearance} at default and 200% text`, async ({
    page,
  }, info) => {
    await seed(page);
    await openHomeSettings(page);
    await page.getByRole("button", { name: "Player preferences" }).click();
    const preferences = page.getByRole("dialog", {
      name: "Player preferences",
    });
    await preferences.getByText(appearance, { exact: true }).click();
    await preferences.getByRole("button", { name: "Save preferences" }).click();
    await expect(page.locator("html")).toHaveAttribute(
      "data-appearance",
      appearance.toLowerCase(),
    );
    await deploy(page);
    const banner = page.getByRole("region", { name: "App update" });
    for (const scale of [100, 200]) {
      await page.evaluate((scale) => {
        document.documentElement.style.fontSize = `${scale}%`;
        window.scrollTo(0, 0);
      }, scale);
      await expect(
        banner.getByRole("button", { name: "Update now" }),
      ).toBeVisible();
      expect(
        await banner.evaluate((node) => node.scrollWidth <= node.clientWidth),
      ).toBe(true);
      await banner.scrollIntoViewIfNeeded();
      await capture(
        page,
        `${info.project.name}-${appearance.toLowerCase()}-${scale}`,
      );
    }
  });
}

test("natively opens browser-generated saves from the pre-update archive build", async ({
  page,
  context,
}, info) => {
  test.skip(
    info.project.name !== "desktop" || !process.env.PIECEGLADE_LEGACY_DIST,
    "Set PIECEGLADE_LEGACY_DIST to the built pre-update #15 checkout",
  );
  legacy = process.env.PIECEGLADE_LEGACY_DIST;
  await page.goto(origin);
  await control(page);
  await page.getByRole("button", { name: "Just play" }).click();
  await page.getByRole("button", { name: "Top left piece" }).press("Enter");
  await page.getByRole("button", { name: "Top left space" }).press("Enter");
  await expect(
    page.getByRole("status", { name: "Puzzle progress" }),
  ).toHaveText("1 of 4 pieces placed");
  await page.getByRole("button", { name: "Home", exact: true }).click();
  await page.getByRole("button", { name: "Choose a puzzle size" }).click();
  await page.locator(".setup-play").click();
  await expect(
    page.getByRole("button", { name: "Puzzle board", exact: true }),
  ).toBeEnabled();
  const before = await records(page);
  expect(before).toMatchObject({
    "attempts:table": {
      schema: 1,
      pairs: [{ current: { engineVersion: 1, placed: [0] } }],
    },
  });
  const folder = process.env.PIECEGLADE_UPDATE_EVIDENCE;
  if (folder) {
    await mkdir(folder, { recursive: true });
    await writeFile(
      resolve(folder, "browser-generated-93758eb.json"),
      JSON.stringify(before, null, 2),
    );
  }
  await deploy(page);
  await expect(page.getByRole("button", { name: "Update now" })).toHaveCount(0);
  await page.close();
  await expect
    .poll(async () => {
      const reopened = await context.newPage();
      try {
        await reopened.goto(origin);
        return await releaseMarker(reopened).count();
      } finally {
        await reopened.close();
      }
    })
    .toBe(1);
  const reopened = await context.newPage();
  await reopened.goto(origin);
  await expect(
    reopened.getByRole("button", { name: "Continue Guest table" }),
  ).toBeVisible();
  expect(await records(reopened)).toEqual({
    ...before,
    [updateJournalKey]: {
      migration: 1,
      snapshot: expect.arrayContaining(Object.entries(before)),
    },
  });
});
