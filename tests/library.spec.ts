import { expect, test, type Page } from "@playwright/test";
import pictures from "../src/picture-lists";
import { readdir } from "node:fs/promises";

const collection = (page: Page, name: RegExp) =>
  page
    .getByRole("navigation", { name: "Collections" })
    .getByRole("button", { name });

const picturesNav = (page: Page, name = "Pictures") =>
  page
    .getByRole("navigation", { name: "Main navigation" })
    .getByRole("button", { name, exact: true });

const fern = "/pictures/fern-creek-1.webp";

test("catalogue has twelve collections and a unique local file pair for each optional picture", async () => {
  const ids = Object.values(pictures)
    .flat()
    .map(([id]) => id);
  const files = await readdir("public/pictures");
  expect(Object.keys(pictures)).toHaveLength(12);
  expect(ids).toHaveLength(60);
  expect(new Set(ids).size).toBe(ids.length);
  expect(files.sort()).toEqual(
    ids
      .filter((id) => id !== "dino-valley-1")
      .flatMap((id) => [`${id}.webp`, `${id}-thumb.webp`])
      .sort(),
  );
});

test("a chosen picture stays with the board through resume, finish and replay", async ({
  page,
  context,
  baseURL,
}, info) => {
  const offOrigin: string[] = [];
  context.on("request", (request) => {
    if (new URL(request.url()).origin !== new URL(baseURL!).origin)
      offOrigin.push(request.url());
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Browse all 12 collections" }).click();
  await expect(collection(page, /^Dinosaurs/)).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(
    page.getByRole("button", { name: "Play Fern Creek" }),
  ).toBeVisible();
  await collection(page, /^Space/).click();
  await expect(
    page.getByRole("heading", { name: "Space", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("img", { name: "Cosmic Cliffs" }),
  ).toHaveJSProperty("complete", true);
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({
    path: info.outputPath("playful-library.png"),
    fullPage: true,
  });

  await page.evaluate(() => {
    document.documentElement.style.fontSize = "200%";
  });
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(await page.evaluate(() => window.innerWidth));
  await page.evaluate(() => {
    document.documentElement.style.fontSize = "";
  });
  await collection(page, /^Dinosaurs/).click();
  await page.getByRole("button", { name: "Play Fern Creek" }).click();
  await expect(page.getByRole("heading", { name: "Fern Creek" })).toBeVisible();
  await expect(page.locator(".ghost image")).toHaveAttribute("href", fern);
  await expect(page.locator(".piece image").first()).toHaveAttribute(
    "href",
    fern,
  );
  await page.getByRole("button", { name: "Top left piece" }).press("Enter");
  await page.getByRole("button", { name: "Top left space" }).press("Enter");
  await expect(
    page.getByRole("status", { name: "Puzzle progress" }),
  ).toHaveText("1 of 4 pieces placed");

  await page.reload();
  await expect(page.getByRole("img", { name: "Fern Creek" })).toHaveAttribute(
    "src",
    fern,
  );
  await expect(
    page.getByText("Fern Creek · 1 of 4 pieces placed"),
  ).toBeVisible();
  await page.screenshot({
    path: info.outputPath("playful-home.png"),
    fullPage: true,
  });
  await picturesNav(page).click();
  await expect(
    page.getByRole("button", { name: "Continue Fern Creek" }),
  ).toContainText("1 of 4 pieces placed");
  await page.getByRole("button", { name: "Play Dino Valley" }).click();
  await page.getByRole("button", { name: "Keep current table" }).click();
  await page.getByRole("button", { name: "Continue Fern Creek" }).click();
  await expect(page.locator("#placed-0")).toHaveCount(1);

  for (const name of ["Top right", "Bottom left", "Bottom right"]) {
    await page.getByRole("button", { name: `${name} piece` }).press("Enter");
    await page.getByRole("button", { name: `${name} space` }).press("Enter");
    await expect(
      page.getByRole("button", { name: `${name} piece` }),
    ).toHaveCount(0);
  }
  await expect(page.getByRole("img", { name: "Fern Creek" })).toHaveAttribute(
    "src",
    fern,
  );
  await expect(
    page.getByRole("link", { name: "Save as a picture" }),
  ).toHaveAttribute("download", "fern-creek-1.webp");
  await page.getByRole("button", { name: "Another picture" }).click();
  await expect(
    page.getByRole("button", { name: "See finished puzzle: Fern Creek" }),
  ).toContainText("Done");
  await page
    .getByRole("button", { name: "See finished puzzle: Fern Creek" })
    .click();
  await page.getByRole("button", { name: "Again", exact: true }).click();
  await expect(page.locator(".ghost image")).toHaveAttribute("href", fern);
  await expect(
    page.getByRole("status", { name: "Puzzle progress" }),
  ).toHaveText("0 of 4 pieces placed");
  expect(offOrigin).toEqual([]);
});

test("Surprise me stays in the selected collection in Adventure and Classic", async ({
  page,
}, info) => {
  await page.goto("/");
  for (const [appearance, label] of [
    ["Adventure", "Explore"],
    ["Classic", "Library"],
  ]) {
    await page.getByRole("button", { name: "Player preferences" }).click();
    await page
      .getByRole("dialog")
      .getByText(appearance, { exact: true })
      .click();
    await page.getByRole("button", { name: "Save preferences" }).click();
    await picturesNav(page, label).click();
    const world = appearance === "Adventure" ? pictures.space : pictures.birds;
    await collection(
      page,
      appearance === "Adventure" ? /^Space/ : /^Birds/,
    ).click();
    await expect(page.locator(".library-image.image-ready")).toHaveCount(
      world.length,
    );
    await page.screenshot({
      path: info.outputPath(`${appearance.toLowerCase()}-library.png`),
      fullPage: true,
    });
    await page.getByRole("button", { name: "Surprise me" }).click();
    if (appearance === "Classic")
      await page.getByRole("button", { name: "Start new picture" }).click();
    await expect(page.locator(".table h1")).toHaveText(
      new RegExp(`^(?:${world.map(([, title]) => title).join("|")})$`),
    );
    const playedTitle = await page.locator(".table h1").textContent();
    const id = world.find(([, title]) => title === playedTitle)?.[0];
    await expect(page.locator(".ghost image")).toHaveAttribute(
      "href",
      `/pictures/${id}.webp`,
    );
    await page.getByRole("button", { name: "Home", exact: true }).click();
  }
});

test.describe("when a picture request stalls", () => {
  test.use({ serviceWorkers: "block" });

  test("a slow or unavailable picture explains the wait and preserves the saved table", async ({
    page,
    context,
  }) => {
    await page.goto("/");
    await page.getByRole("button", { name: "Just play" }).click();
    await page.getByRole("button", { name: "Top left piece" }).press("Enter");
    await page.getByRole("button", { name: "Top left space" }).press("Enter");
    await expect(
      page.getByRole("status", { name: "Puzzle progress" }),
    ).toHaveText("1 of 4 pieces placed");
    await page.getByRole("button", { name: "Home", exact: true }).click();
    await picturesNav(page).click();

    let release!: () => void;
    const blocked = new Promise<void>((resolve) => {
      release = resolve;
    });
    await context.route(`**${fern}`, async (route) => {
      await blocked;
      await route.abort();
    });
    await page.getByRole("button", { name: "Play Fern Creek" }).click();
    const waiting = page.getByText(/Loading Fern Creek/);
    try {
      await expect(waiting).not.toBeAttached();
      await expect(waiting).toBeVisible();
      await expect(
        page.getByRole("dialog", { name: "Start a different picture?" }),
      ).toBeHidden();
    } finally {
      release();
    }
    await expect(page.getByText(/Couldn’t open Fern Creek/)).toBeVisible();
    await page.getByRole("button", { name: "Continue Dino Valley" }).click();
    await expect(
      page.getByRole("status", { name: "Puzzle progress" }),
    ).toHaveText("1 of 4 pieces placed");
  });
});

test("the offline library offers a useful empty state and only promises the starter", async ({
  page,
  context,
}, info) => {
  await page.goto("/");
  await page
    .getByRole("button", { name: "Home Screen & storage help" })
    .click();
  await expect(page.getByText(/is ready to play offline/)).toBeVisible();
  const precachedOptional = await page.evaluate(async () => {
    const cachesToCheck = await caches.keys();
    const keys = (
      await Promise.all(
        cachesToCheck.map(async (name) => (await caches.open(name)).keys()),
      )
    ).flat();
    return keys.filter((request) =>
      new URL(request.url).pathname.startsWith("/pictures/"),
    ).length;
  });
  expect(precachedOptional).toBe(0);
  await page.getByRole("button", { name: "Done" }).click();
  await context.setOffline(true);
  await page.reload();
  await picturesNav(page).click();
  await collection(page, /^Space/).click();
  await expect(
    page.getByRole("heading", { name: "No pictures available here offline" }),
  ).toBeVisible();
  await page.screenshot({
    path: info.outputPath("offline-collection.png"),
    fullPage: true,
  });
  await page.getByRole("button", { name: "Find Dino Valley" }).click();
  await expect(
    page.getByRole("button", { name: "Play Dino Valley" }),
  ).toBeEnabled();
  await expect(
    page.getByRole("button", { name: "Play Fern Creek" }),
  ).toHaveCount(0);
});
