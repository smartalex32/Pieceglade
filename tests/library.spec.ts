import { expect, test, type Page } from "@playwright/test";
import pictures from "../src/picture-lists";
import { readdir } from "node:fs/promises";
import { placeSeeded, playSetup } from "./seeded-helpers";

const collection = (page: Page, name: RegExp) =>
  page
    .getByRole("navigation", { name: "Collections" })
    .getByRole("button", { name });

const picturesNav = (page: Page, name = "Pictures") =>
  page
    .getByRole("navigation", { name: "Main navigation" })
    .getByRole("button", { name, exact: true });

const fern = "/pictures/fern-creek-1.webp";

test("Home offers all collections in the iPad mini landscape viewport", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "tablet", "iPad landscape layout");
  await page.setViewportSize({ width: 1133, height: 654 });
  await page.goto("/");
  const browse = page.getByRole("button", {
    name: "Browse all 12 collections",
  });
  const navigation = page.getByRole("navigation", { name: "Main navigation" });
  await expect(navigation.getByRole("img")).toHaveCount(0);
  await expect(page.locator(".welcome .brand")).toBeVisible();
  await expect(browse).toBeInViewport({ ratio: 1 });
  await page.screenshot({ path: info.outputPath("landscape-fresh-home.png") });

  await page.getByRole("button", { name: "Just play", exact: true }).click();
  await page.getByRole("button", { name: "Home", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Continue Guest table" }),
  ).toBeVisible();
  await expect(browse).toBeInViewport({ ratio: 1 });
  await page.screenshot({ path: info.outputPath("landscape-saved-home.png") });
  await browse.press("Enter");
  await expect(picturesNav(page)).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("heading", { name: "Pictures" })).toBeFocused();
});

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
  await playSetup(page);
  await expect(page.getByRole("heading", { name: "Fern Creek" })).toBeVisible();
  await expect(page.locator(".seeded-board canvas")).toBeVisible();
  await placeSeeded(page, 0);
  await expect(
    page.getByRole("status", { name: "Puzzle progress" }),
  ).toHaveText("1 of 4 pieces placed");

  await page.reload();
  await expect(page.getByRole("img", { name: "Fern Creek" })).toHaveAttribute(
    "src",
    fern,
  );
  await expect(
    page.getByText("1 of 4 pieces placed", { exact: true }),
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
  await playSetup(page);
  await expect(
    page.getByRole("heading", { name: "Dino Valley" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Home", exact: true }).click();
  await picturesNav(page).click();
  await page.getByRole("button", { name: "Continue Fern Creek" }).click();
  await page.getByRole("button", { name: "Resume attempt 1" }).click();
  await expect(page.locator('[data-piece="0"]')).toHaveCount(0);
  for (const piece of [1, 2, 3]) await placeSeeded(page, piece);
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
  await page.getByRole("button", { name: "View attempt 1" }).click();
  await page.getByRole("button", { name: "Again", exact: true }).click();
  await expect(page.locator(".seeded-board canvas")).toBeVisible();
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
    await playSetup(page);
    await expect(page.locator(".table h1")).toHaveText(
      new RegExp(`^(?:${world.map(([, title]) => title).join("|")})$`),
    );
    const playedTitle = await page.locator(".table h1").textContent();
    const id = world.find(([, title]) => title === playedTitle)?.[0];
    await expect(page.locator(".seeded-board canvas")).toBeVisible();
    expect(id).toBeDefined();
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
    await page.getByRole("button", { name: "Resume attempt 1" }).click();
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

test.describe("when picture selections overlap", () => {
  test.use({ serviceWorkers: "block" });

  test("only the latest choice can start a table", async ({
    page,
    context,
  }) => {
    await page.goto("/");
    await picturesNav(page).click();
    await page.getByRole("button", { name: "Play Cliff Flight" }).click();
    await playSetup(page);
    await expect(
      page.getByRole("heading", { name: "Cliff Flight" }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Home", exact: true }).click();
    await picturesNav(page).click();

    let release!: () => void;
    const blocked = new Promise<void>((resolve) => {
      release = resolve;
    });
    await context.route(`**${fern}`, async (route) => {
      await blocked;
      await route.continue();
    });
    await page.getByRole("button", { name: "Play Fern Creek" }).click();
    await expect(page.getByText(/Loading Fern Creek/)).toBeVisible();
    const finished = page.waitForEvent("requestfinished", (request) =>
      request.url().endsWith(fern),
    );
    try {
      await page.getByRole("button", { name: "Play Dino Valley" }).click();
      await playSetup(page);
      await expect(
        page.getByRole("heading", { name: "Dino Valley" }),
      ).toBeVisible();
      release();
      await finished;
      await expect(
        page.getByRole("heading", { name: "Dino Valley" }),
      ).toBeVisible();
      await page.getByRole("button", { name: "Home", exact: true }).click();
      await expect(
        page.getByRole("button", { name: /Cliff Flight.*Resume/ }),
      ).toBeVisible();
    } finally {
      release();
    }
  });
});

test("the library reconciles connectivity once a prompt closes", async ({
  page,
  context,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Just play" }).click();
  await page.getByRole("button", { name: "Home", exact: true }).click();
  await picturesNav(page).click();
  await collection(page, /^Space/).click();
  await page.getByRole("button", { name: "Play Cosmic Cliffs" }).click();
  const picker = page.getByRole("dialog", { name: "Cosmic Cliffs" });
  await expect(picker).toBeVisible();
  await context.setOffline(true);
  await picker.getByRole("button", { name: "Back", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "No pictures available here offline" }),
  ).toBeVisible();
  await context.setOffline(false);
  await expect(
    page.getByRole("button", { name: "Play Cosmic Cliffs" }),
  ).toBeVisible();
  await expect(
    page
      .locator(".collection-picker .collection-tile")
      .filter({ hasText: "Space" })
      .getByRole("link", { name: "NASA, ESA, CSA, and STScI" }),
  ).toHaveAttribute("href", "https://esawebb.org/images/weic2205a/");
});

test("the Parent PIN still protects Clear after starting a second board", async ({
  page,
}, info) => {
  test.skip(
    info.project.name !== "desktop",
    "Desktop keyboard hold and Clear gate.",
  );
  await page.goto("/");
  await page.getByRole("button", { name: "Just play" }).click();
  await page.getByRole("button", { name: "Top left piece" }).press("Enter");
  await page.getByRole("button", { name: "Top left space" }).press("Enter");
  await expect(
    page.getByRole("status", { name: "Puzzle progress" }),
  ).toHaveText("1 of 4 pieces placed");
  await page.getByRole("button", { name: "Home", exact: true }).click();
  await page.getByRole("button", { name: /^Switch player/ }).click();
  await page
    .locator(".player-dialog")
    .getByRole("button", { name: "Grown-ups" })
    .click();
  const gate = page.locator(".grown-up-dialog");
  await gate
    .getByRole("button", { name: "Hold for two seconds" })
    .press("Space", { delay: 2100 });
  const words = { two: "2", four: "4", seven: "7", nine: "9" };
  const word = (await gate
    .locator("#gate-question strong")
    .textContent()) as keyof typeof words;
  await gate.getByRole("button", { name: words[word], exact: true }).click();
  await gate.getByRole("button", { name: "Set PIN", exact: true }).click();
  await gate.getByLabel("New four-digit PIN").fill("4926");
  await gate.getByLabel("Repeat PIN").fill("4926");
  await gate.getByRole("button", { name: "Save PIN" }).click();
  await expect(gate.getByRole("status")).toHaveText("Parent PIN saved.");
  await gate.getByRole("button", { name: "Lock and go back" }).click();
  await page
    .locator(".player-dialog")
    .getByRole("button", { name: "Close" })
    .click();

  await picturesNav(page).click();
  const chooseFern = page.getByRole("button", { name: "Play Fern Creek" });
  await chooseFern.click();
  await playSetup(page);
  await expect(page.getByRole("heading", { name: "Fern Creek" })).toBeVisible();
  await page.getByRole("button", { name: "Home", exact: true }).click();
  const clear = page.getByRole("button", {
    name: "Clear Guest table",
    exact: true,
  });
  await clear.click();
  await gate.getByLabel("Four-digit PIN").fill("9999");
  await gate.getByRole("button", { name: "Continue", exact: true }).click();
  await expect(gate.getByRole("status")).toContainText("didn’t match");
  await gate.getByRole("button", { name: "Cancel" }).click();

  await clear.click();
  await gate.getByLabel("Four-digit PIN").fill("4926");
  await gate.getByRole("button", { name: "Continue", exact: true }).click();
  await page.getByRole("button", { name: "Clear table", exact: true }).click();
  await page
    .getByRole("button", { name: "Resume puzzle", exact: true })
    .click();
  await expect(
    page.getByRole("status", { name: "Puzzle progress" }),
  ).toHaveText("1 of 4 pieces placed");
});
