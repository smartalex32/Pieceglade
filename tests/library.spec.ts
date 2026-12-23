import { openPreferenceSection, openHomeSettings } from "./home-settings";
import { expect, test, type Page } from "./layout-test";
import pictures from "../src/picture-lists";
import { readdir } from "node:fs/promises";
import {
  chooseSetupSize,
  startJustPlay,
  placeSeeded,
  playSetup,
} from "./seeded-helpers";

const collection = (page: Page, name: RegExp) =>
  page
    .getByRole("navigation", { name: "Collections" })
    .getByRole("button", { name });

const picturesNav = (page: Page, name = "Puzzles") =>
  page
    .getByRole("navigation", { name: "Main navigation" })
    .getByRole("button", { name, exact: true });

const fern = "/pictures/fern-creek-1.webp";

for (const height of [606, 654]) {
  test(`Home offers all collections in the iPad mini landscape viewport at ${height}px`, async ({
    page,
  }, info) => {
    test.skip(info.project.name !== "tablet", "iPad landscape layout");
    await page.setViewportSize({ width: 1133, height });
    await page.goto("/");
    const browse = page.getByRole("button", {
      name: "See all 12 collections",
    });
    const navigation = page.getByRole("navigation", {
      name: "Main navigation",
    });
    await expect(navigation.getByRole("img")).toHaveCount(0);
    await expect(page.locator(".welcome .brand")).toBeVisible();
    await expect(browse).toBeInViewport({ ratio: 1 });
    const settings = page.locator(".home-settings > summary");
    const firstWorld = page
      .getByRole("region", { name: "Puzzle collections" })
      .getByRole("button", { name: /^Dinosaurs/ });
    await expect(firstWorld).toBeInViewport({ ratio: 1 });
    await expect(settings).toBeInViewport({ ratio: 1 });
    await expect(settings).toHaveAccessibleName("Settings & recovery");
    const dimensions = () =>
      page.evaluate(() => ({
        width: document.documentElement.scrollWidth,
        height: document.documentElement.scrollHeight,
      }));
    expect(await dimensions()).toEqual({ width: 1133, height });
    await expect(
      page.getByRole("button", { name: "Just play", exact: true }),
    ).toBeInViewport({ ratio: 1 });
    await expect(
      page.getByRole("button", { name: "Restore from a backup" }),
    ).toBeHidden();
    await page.screenshot({
      path: info.outputPath("landscape-fresh-home.png"),
      scale: "css",
    });
    await settings.press("Enter");
    await expect(
      page.getByRole("button", { name: "Restore from a backup" }),
    ).toBeVisible();
    await page.screenshot({
      path: info.outputPath("landscape-home-settings.png"),
      scale: "css",
    });
    await expect(page.locator(".welcome .image-credit")).toHaveCount(0);
    await page
      .getByRole("button", { name: "Player preferences" })
      .press("Escape");
    await expect(settings).toBeFocused();

    await startJustPlay(page);
    await page.getByRole("button", { name: "Home", exact: true }).click();
    await page.reload();
    await expect(
      page.getByRole("button", { name: "Continue Guest table" }),
    ).toBeInViewport({ ratio: 1 });
    await expect(firstWorld).toBeInViewport({ ratio: 1 });
    await expect(browse).toBeInViewport({ ratio: 1 });
    expect(await dimensions()).toEqual({ width: 1133, height });
    await page.screenshot({
      path: info.outputPath("landscape-saved-home.png"),
      scale: "css",
    });
    await page.clock.setFixedTime(new Date(Date.now() + 91 * 86_400_000));
    await page.reload();
    await page.getByRole("button", { name: "Paused (1)", exact: true }).click();
    await expect(
      page
        .getByRole("region", { name: "Paused puzzles" })
        .getByRole("button", { name: /Dino Valley/ }),
    ).toBeInViewport({ ratio: 1 });
    await expect(
      page.getByRole("heading", { name: "Paused", exact: true }),
    ).toBeVisible();
    await expect(settings).toBeInViewport({ ratio: 1 });
    expect(await dimensions()).toEqual({ width: 1133, height });
    await page.screenshot({
      path: info.outputPath("landscape-paused-home.png"),
      scale: "css",
    });
    await page.getByRole("button", { name: "Back to Home" }).click();
    await browse.press("Enter");
    await expect(picturesNav(page)).toHaveAttribute("aria-current", "page");
    await expect(page.getByRole("heading", { name: "Puzzles" })).toBeFocused();
  });
}

test("Home offers younger players fewer primary actions using their saved age", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "tablet", "iPad landscape layout");
  await page.setViewportSize({ width: 1133, height: 606 });
  await page.goto("/");
  await page
    .getByRole("button", { name: "Switch player, current player Guest" })
    .click();
  await page.getByRole("button", { name: "Add a player" }).click();
  const newPlayer = page.getByRole("dialog", { name: "New player" });
  await newPlayer.getByRole("textbox", { name: "Name" }).fill("Mia");
  await newPlayer.getByText("6–7", { exact: true }).click();
  await expect(newPlayer.getByText(/Suggested for age 6–7/)).toContainText(
    "Playful",
  );
  await newPlayer.getByRole("button", { name: "Create player" }).click();
  await picturesNav(page).click();
  await collection(page, /^Dinosaurs/).click();
  await page.getByRole("button", { name: "Play Dino Valley" }).click();
  const setup = page.getByRole("dialog", { name: "Dino Valley" });
  const quick = setup.getByRole("group", { name: "Quick sizes" });
  await expect(
    quick.getByRole("button", { name: /^4 pieces,/ }),
  ).toHaveAttribute("aria-pressed", "true");
  await page.screenshot({
    path: info.outputPath("young-landscape-quick-setup.png"),
    scale: "css",
  });
  await quick.getByRole("button", { name: /^12 pieces,/ }).click();
  await chooseSetupSize(page, 48);
  await setup
    .getByRole("button", { name: "Play 48 pieces", exact: true })
    .click();
  await page.getByRole("button", { name: "Home", exact: true }).click();

  const resume = page.getByRole("button", { name: "Keep going" });
  const newPuzzle = page.getByRole("button", {
    name: "New puzzle",
    exact: true,
  });
  const choices = page.getByRole("region", { name: "Puzzle collections" });
  const puzzleDetails = page.getByRole("button", {
    name: "Puzzle details",
    exact: true,
  });
  const size = page.getByRole("button", {
    name: "Choose a puzzle size",
    exact: true,
  });
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Hi, Mia!");
  await expect(
    page.getByRole("img", { name: "0 of 48 pieces placed" }),
  ).toBeVisible();
  await expect(page.locator(".home-dots i")).toHaveCount(48);
  for (const action of [resume, newPuzzle, page.locator(".home-settings")])
    await expect(action).toBeInViewport({ ratio: 1 });
  for (const world of await choices.locator(".collection-choice").all())
    await expect(world).toBeInViewport({ ratio: 1 });
  await expect(
    choices.getByRole("button", { name: "See all 12 collections" }),
  ).toBeInViewport({ ratio: 1 });
  await expect(size).toHaveCount(0);
  await page.screenshot({
    path: info.outputPath("young-landscape-home.png"),
    scale: "css",
  });
  await openHomeSettings(page);
  await page.screenshot({
    path: info.outputPath("young-landscape-home-settings.png"),
    scale: "css",
  });
  await page.locator(".home-settings > summary").click();
  await newPuzzle.click();
  const fortyEight = quick.getByRole("button", { name: /^48 pieces,/ });
  await expect(fortyEight).toHaveAttribute("aria-pressed", "true");
  await expect(fortyEight).toContainText("Like last time");
  await setup.getByRole("button", { name: "Back", exact: true }).click();
  await expect(setup).toBeHidden();
  await puzzleDetails.click();
  await expect(setup.getByRole("heading", { name: "Attempts" })).toBeVisible();
  await setup.getByRole("button", { name: "Back", exact: true }).click();
  await expect(setup).toBeHidden();

  await openHomeSettings(page);
  await page.getByRole("button", { name: "Player preferences" }).click();
  await openPreferenceSection(page, "Age suggestions");
  const preferences = page.getByRole("dialog", { name: "Player preferences" });
  await preferences.getByText("8–12", { exact: true }).click();
  await preferences.getByRole("button", { name: "Save preferences" }).click();
  await expect(preferences).toBeHidden();
  await expect(page.locator(".home-settings > summary")).toBeFocused();
  await expect(
    page.getByRole("button", { name: "Storage and backup" }),
  ).toBeHidden();
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute(
    "data-appearance",
    "playful",
  );
  await expect(puzzleDetails).toBeInViewport({ ratio: 1 });
  await expect(size).toBeInViewport({ ratio: 1 });
  await expect(
    page.getByRole("button", { name: "Continue puzzle" }),
  ).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Let’s puzzle!",
  );
  await page.screenshot({
    path: info.outputPath("older-landscape-home.png"),
    scale: "css",
  });
});

test("Home and Pictures omit cover credits and setup credits the chosen artwork", async ({
  page,
}, info) => {
  if (info.project.name === "tablet")
    await page.setViewportSize({ width: 1133, height: 654 });
  await page.goto("/");
  await startJustPlay(page);
  await page.getByRole("button", { name: "Home", exact: true }).click();
  const homeCollections = page.getByRole("region", {
    name: "Puzzle collections",
  });
  await expect(
    homeCollections.getByRole("button", { name: /^Space/ }),
  ).toBeVisible();
  await expect(page.locator(".welcome .image-credit")).toHaveCount(0);
  await homeCollections
    .locator("img")
    .evaluateAll((images) =>
      Promise.all(images.map((image) => (image as HTMLImageElement).decode())),
    );
  await homeCollections.screenshot({
    path: info.outputPath("home-collection-tiles.png"),
    scale: "css",
  });
  await page.getByRole("button", { name: "See all 12 collections" }).click();

  const tiles = collection(page, /.*/);
  const verifyTiles = async () => {
    await expect(tiles).toHaveCount(13);
    const sizes = await tiles.evaluateAll((buttons) =>
      buttons.map((button) => {
        const { width, height } = button.getBoundingClientRect();
        return [Math.round(width), Math.round(height)];
      }),
    );
    // Favourites leads as a full-width banner above the equal world tiles.
    const [banner, ...worlds] = sizes;
    expect(new Set(worlds.map(String)).size).toBe(1);
    expect(banner[0]).toBeGreaterThan(worlds[0][0] * 2);
    await expect(collection(page, /^Favourites/)).toHaveAccessibleName(
      "Favourites 0 saved",
    );
    await expect(collection(page, /^Space/)).toHaveAccessibleName(
      "Space 0 of 5 done",
    );
    await expect(page.locator(".library .image-credit")).toHaveCount(0);
  };
  await verifyTiles();
  await page.waitForFunction(() =>
    [...document.querySelectorAll(".collection-picker .library-image")].every(
      (image) => image.classList.contains("image-ready"),
    ),
  );
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({
    path: info.outputPath("pictures-collection-tiles.png"),
    fullPage: true,
  });

  if (info.project.name === "tablet") {
    await page.setViewportSize({ width: 1024, height: 640 });
    await verifyTiles();
    await page.screenshot({
      path: info.outputPath("pictures-nearby-landscape.png"),
      fullPage: true,
    });
    await page.setViewportSize({ width: 1133, height: 654 });
  }

  await collection(page, /^Favourites/).click();
  await expect(
    page.getByRole("heading", { name: "No favourites yet" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Find a puzzle" }).click();
  await collection(page, /^Space/).click();
  await expect(page.locator(".library .image-credit")).toHaveCount(0);

  await page.getByRole("button", { name: "Play Cosmic Cliffs" }).click();
  const cliffs = page.getByRole("dialog", { name: "Cosmic Cliffs" });
  const credit = cliffs.getByRole("link", {
    name: "NASA, ESA, CSA, and STScI",
  });
  await expect(credit).toHaveAttribute(
    "href",
    "https://esawebb.org/images/weic2205a/",
  );
  await expect(cliffs.getByRole("link", { name: "CC BY 4.0" })).toBeVisible();
  await cliffs
    .locator(".setup-preview img")
    .evaluate((image: HTMLImageElement) => image.decode());
  await credit.scrollIntoViewIfNeeded();
  await page.screenshot({
    path: info.outputPath("pictures-cosmic-cliffs-setup.png"),
    scale: "css",
  });
  await cliffs.getByRole("button", { name: "Back", exact: true }).click();

  const search = page.getByRole("searchbox", { name: "Search puzzles" });
  await search.fill("NASA");
  await expect(
    page.getByRole("button", { name: "Play Saturn’s Rings" }),
  ).toBeVisible();
  await expect(page.locator(".library")).not.toContainText(
    "NASA/JPL/Space Science Institute",
  );
  await page.getByRole("button", { name: "Play Saturn’s Rings" }).click();
  const saturn = page.getByRole("dialog", { name: "Saturn’s Rings" });
  await expect(
    saturn.getByRole("link", { name: "NASA/JPL/Space Science Institute" }),
  ).toHaveAttribute(
    "href",
    "https://science.nasa.gov/photojournal/across-resplendent-rings/",
  );
  await expect(saturn.getByRole("link", { name: "CC BY 4.0" })).toHaveCount(0);
});

test("first-launch Restore returns keyboard focus on short screens", async ({
  page,
}, info) => {
  test.skip(
    !["tablet", "compact-touch"].includes(info.project.name),
    "Landscape layout",
  );
  await page.setViewportSize({ width: 568, height: 320 });
  await page.goto("/");
  await page.locator(".home-settings > summary").press("Enter");
  const restore = page.getByRole("button", { name: "Restore from a backup" });
  await restore.focus();
  await expect(restore).toBeFocused();
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog", { name: "Restore from a backup" });
  await expect(dialog.getByRole("heading")).toBeFocused();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(restore).toBeFocused();
  await expect(restore).toBeInViewport({ ratio: 0.99 });
  await page.screenshot({
    path: info.outputPath("restore-return-focus.png"),
    scale: "css",
  });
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
  await page.getByRole("button", { name: "See all 12 collections" }).click();
  await expect(collection(page, /.*/)).toHaveCount(13);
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
  await page.getByRole("button", { name: "All collections" }).click();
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
  await collection(page, /^Dinosaurs/).click();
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
  await expect(page.locator(".download-finished-picture")).toHaveAttribute(
    "download",
    "fern-creek-1.webp",
  );
  await page
    .locator(".finish")
    .getByRole("button", { name: "Home", exact: true })
    .click();
  await picturesNav(page).click();
  await page.getByRole("button", { name: "All collections" }).click();
  await expect(collection(page, /^Dinosaurs/)).toHaveAccessibleName(
    "Dinosaurs 1 of 5 done",
  );
  await collection(page, /^Dinosaurs/).click();
  await expect(
    page.getByRole("button", { name: "See finished puzzle: Fern Creek" }),
  ).toContainText("Done");
  await page
    .getByRole("button", { name: "See finished puzzle: Fern Creek" })
    .click();
  await page.getByRole("button", { name: "New shuffle", exact: true }).click();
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
    ["Adventure", "Puzzles"],
    ["Classic", "Puzzles"],
  ]) {
    await openHomeSettings(page);
    await page.getByRole("button", { name: "Player preferences" }).click();
    await openPreferenceSection(page, "Look and feel");
    await page
      .getByRole("dialog")
      .getByText(appearance, { exact: true })
      .click();
    await page.getByRole("button", { name: "Save preferences" }).click();
    await page.getByRole("button", { name: "See all 12 collections" }).click();
    await expect(picturesNav(page, label)).toHaveAttribute(
      "aria-current",
      "page",
    );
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
    await startJustPlay(page);
    await page.getByRole("button", { name: "Top left piece" }).press("Enter");
    await page.getByRole("button", { name: "Top left space" }).press("Enter");
    await expect(
      page.getByRole("status", { name: "Puzzle progress" }),
    ).toHaveText("1 of 4 pieces placed");
    await page.getByRole("button", { name: "Home", exact: true }).click();
    await picturesNav(page).click();
    if (await collection(page, /^Dinosaurs/).count())
      await collection(page, /^Dinosaurs/).click();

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
  await openHomeSettings(page);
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
    page.getByRole("heading", { name: "No puzzles available here offline" }),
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
  ).toBeDisabled();
});

test.describe("when picture selections overlap", () => {
  test.use({ serviceWorkers: "block" });

  test("only the latest choice can start a table", async ({
    page,
    context,
  }) => {
    await page.goto("/");
    await picturesNav(page).click();
    await collection(page, /^Dinosaurs/).click();
    await page.getByRole("button", { name: "Play Cliff Flight" }).click();
    await playSetup(page);
    await expect(
      page.getByRole("heading", { name: "Cliff Flight" }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Home", exact: true }).click();
    await picturesNav(page).click();
    if (await collection(page, /^Dinosaurs/).count())
      await collection(page, /^Dinosaurs/).click();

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
      const morePuzzles = page.locator(".home-more-puzzles");
      await morePuzzles.getByText("More puzzles", { exact: true }).click();
      await expect(
        morePuzzles.getByRole("button", { name: /Cliff Flight.*Resume/ }),
      ).toBeVisible();
      await expect(
        morePuzzles.getByRole("button", { name: /Fern Creek.*Resume/ }),
      ).toHaveCount(0);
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
  await startJustPlay(page);
  await page.getByRole("button", { name: "Home", exact: true }).click();
  await picturesNav(page).click();
  await collection(page, /^Space/).click();
  await page.getByRole("button", { name: "Play Cosmic Cliffs" }).click();
  const picker = page.getByRole("dialog", { name: "Cosmic Cliffs" });
  await expect(picker).toBeVisible();
  await context.setOffline(true);
  await picker.getByRole("button", { name: "Back", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "No puzzles available here offline" }),
  ).toBeVisible();
  await context.setOffline(false);
  await expect(
    page.getByRole("button", { name: "Play Cosmic Cliffs" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "All collections" }).click();
  await expect(collection(page, /^Space/)).toBeVisible();
});

test("the Parent PIN still protects Clear after starting a second board", async ({
  page,
}, info) => {
  test.skip(
    info.project.name !== "desktop",
    "Desktop keyboard hold and Clear gate.",
  );
  await page.goto("/");
  await startJustPlay(page);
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
  await collection(page, /^Dinosaurs/).click();
  const chooseFern = page.getByRole("button", { name: "Play Fern Creek" });
  await chooseFern.click();
  await playSetup(page);
  await expect(page.getByRole("heading", { name: "Fern Creek" })).toBeVisible();
  await page.getByRole("button", { name: "Home", exact: true }).click();
  await openHomeSettings(page);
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

for (const [height, text] of [
  [606, "100%"],
  [654, "100%"],
  [606, "150%"],
  [654, "150%"],
] as const)
  test(`only the list scrolls at 1133x${height} and ${text} text`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1133, height });
    await page.goto("/");
    await page.evaluate(
      (size) => (document.documentElement.style.fontSize = size),
      text,
    );
    await picturesNav(page).click();
    const list = page.locator(".library-scroll");
    const fixed = () =>
      page.evaluate(() => ({
        header: document.querySelector(".library-top")!.getBoundingClientRect()
          .top,
        rail: document.querySelector(".appearance-nav")!.getBoundingClientRect()
          .top,
        document: scrollY,
        overflow: document.scrollingElement!.scrollHeight - innerHeight,
      }));
    const before = await fixed();
    expect(before.document).toBe(0);
    expect(before.overflow).toBeLessThanOrEqual(0);

    const farTile = collection(page, /^Photography/);
    await farTile.scrollIntoViewIfNeeded();
    const gridScroll = await list.evaluate((node) => node.scrollTop);
    expect(gridScroll).toBeGreaterThan(0);
    await list.evaluate((node) => node.scrollTo(0, node.scrollHeight));
    expect(await fixed()).toEqual(before);
    const [top, listBox] = await Promise.all([
      page.locator(".library-top").boundingBox(),
      list.boundingBox(),
    ]);
    expect(listBox!.y).toBeGreaterThanOrEqual(top!.y + top!.height);
    expect(listBox!.y + listBox!.height).toBeLessThanOrEqual(height + 1);

    await list.evaluate((node, y) => node.scrollTo(0, y), gridScroll);
    await farTile.press("Enter");
    await expect(
      page.getByRole("heading", { name: "Photography" }),
    ).toBeFocused();
    await page.getByRole("button", { name: "All collections" }).click();
    await expect(farTile).toBeFocused();
    expect(await list.evaluate((node) => node.scrollTop)).toBe(gridScroll);

    await page.getByRole("button", { name: "Home", exact: true }).click();
    await picturesNav(page).click();
    await expect(farTile).toBeFocused();
    expect(await list.evaluate((node) => node.scrollTop)).toBe(gridScroll);
  });

for (const [width, height] of [
  [1133, 606],
  [960, 640],
] as const)
  test(`keys on the Puzzles heading scroll the list at ${width}x${height}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await page.goto("/");
    await picturesNav(page).click();
    const list = page.locator(".library-scroll");
    const top = () => list.evaluate((node) => node.scrollTop);
    for (const view of ["overview", "collection"]) {
      if (view === "collection")
        await collection(page, /^Dinosaurs/).press("Enter");
      await expect(page.locator("#app h1")).toBeFocused();
      for (const [down, up] of [
        ["PageDown", "PageUp"],
        ["Space", "Shift+Space"],
        ["ArrowDown", "ArrowUp"],
        ["End", "Home"],
      ]) {
        await page.keyboard.press(down);
        await expect.poll(top).toBeGreaterThan(0);
        await page.keyboard.press(up);
        await expect.poll(top).toBe(0);
      }
      expect(await page.evaluate(() => scrollY)).toBe(0);
    }

    const search = page.getByRole("searchbox", { name: "Search puzzles" });
    const filters = page.getByRole("button", { name: "Filters", exact: true });
    await filters.press("Space");
    await expect(filters).toHaveAttribute("aria-expanded", "true");
    await search.press("Space");
    await expect(search).toHaveValue(" ");
    expect(await top()).toBe(0);
  });

test("returns from collection and global search with the previous scroll, focus and collection status", async ({
  page,
}) => {
  await page.setViewportSize({ width: 580, height: 390 });
  await page.goto("/");
  await picturesNav(page).click();
  await expect(collection(page, /.*/).first()).toHaveAccessibleName(
    /^Favourites/,
  );
  const farTile = collection(page, /^Photography/);
  await farTile.scrollIntoViewIfNeeded();
  const gridScroll = await page.evaluate(() => scrollY);
  expect(gridScroll).toBeGreaterThan(0);
  await farTile.press("Enter");
  const title = page.getByRole("heading", { name: "Photography" });
  await expect(title).toBeFocused();
  const filters = page.getByRole("button", { name: "Filters", exact: true });
  const untouched = page.getByRole("radio", { name: "Not started" });
  await filters.click();
  await untouched.check();
  await filters.click();
  const search = page.getByRole("searchbox", { name: "Search puzzles" });
  await search.fill("Cosmic Cliffs");
  await expect(
    page.getByRole("button", { name: "Play Cosmic Cliffs" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Back", exact: true }).click();
  await expect(title).toBeFocused();
  await expect(
    page.getByRole("button", { name: "Remove filter: Not started" }),
  ).toBeVisible();

  await page.getByRole("button", { name: "Home", exact: true }).click();
  await picturesNav(page).click();
  await expect(title).toBeFocused();
  await page.getByRole("button", { name: "All collections" }).click();
  await expect(farTile).toBeFocused();
  expect(await page.evaluate(() => scrollY)).toBe(gridScroll);

  await farTile.press("Enter");
  await picturesNav(page).click();
  await expect(farTile).toBeVisible();
  await filters.click();
  await search.fill("Fjord");
  await search.press("Escape");
  await expect(filters).toBeFocused();
  await expect(filters).toHaveAttribute("aria-expanded", "false");
  await filters.press("Escape");
  await expect(search).toBeFocused();
  await expect(search).toHaveValue("");
});

test("collection grid and Library states fit each appearance at normal and 200% text", async ({
  context,
  page,
}, info) => {
  test.skip(
    info.project.name === "compact-touch",
    "Uses the four review layouts.",
  );
  test.setTimeout(90_000);
  if (info.project.name === "tablet")
    await page.setViewportSize({ width: 1133, height: 654 });
  await page.goto("/");
  for (const [appearance, label] of [
    ["Playful", "Puzzles"],
    ["Adventure", "Puzzles"],
    ["Classic", "Puzzles"],
  ]) {
    const capture = async (state: string, fullPage = false) => {
      if (
        process.env.CI ||
        process.env.PIECEGLADE_LIBRARY_CAPTURES ||
        info.project.name === "tablet"
      )
        await page.screenshot({
          path: info.outputPath(`${appearance.toLowerCase()}-${state}.png`),
          fullPage,
          scale: "css",
        });
    };
    if (appearance !== "Playful") {
      await openHomeSettings(page);
      await page.getByRole("button", { name: "Player preferences" }).click();
      await openPreferenceSection(page, "Look and feel");
      await page
        .getByRole("dialog")
        .getByText(appearance, { exact: true })
        .click();
      await page.getByRole("button", { name: "Save preferences" }).click();
    }
    const nav = picturesNav(page, label);
    const search = page.getByRole("searchbox", { name: "Search puzzles" });
    const toggle = page.getByRole("button", { name: "Filters", exact: true });
    const favourites = collection(page, /^Favourites/);
    await nav.click();
    await expect(collection(page, /.*/)).toHaveCount(13);
    if (info.project.name === "tablet") {
      const rows = await collection(page, /.*/).evaluateAll((tiles) => [
        ...new Set(
          tiles
            .filter(
              (tile) => tile.getBoundingClientRect().bottom <= innerHeight,
            )
            .map((tile) => tile.getBoundingClientRect().top),
        ),
      ]);
      expect(rows.length).toBeGreaterThanOrEqual(2);
      const firstRow = await search.boundingBox();
      const filterBox = await toggle.boundingBox();
      expect(firstRow!.y).toBeCloseTo(filterBox!.y, 0);
    }
    await expect(
      page.locator(".collection-picker .library-image:not(.image-ready)"),
    ).toHaveCount(0);
    await capture("grid");
    await page.evaluate(() => {
      document.documentElement.style.fontSize = "200%";
    });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(await page.evaluate(() => innerWidth));
    const heading = page.locator("#library-title");
    expect(
      await heading.evaluate((element) => {
        const range = document.createRange();
        range.selectNodeContents(element);
        return range.getClientRects().length;
      }),
    ).toBe(1);
    await capture("grid-200", true);
    await page.evaluate(() => {
      document.documentElement.style.fontSize = "";
    });
    await favourites.press("Tab");
    await capture("tile-focus");
    await favourites.click();
    await expect(
      page.getByRole("heading", { name: "No favourites yet" }),
    ).toBeVisible();
    await capture("favourites-empty");
    await page.getByRole("button", { name: "Find a puzzle" }).click();
    await collection(page, /^Dinosaurs/).click();
    if (info.project.name === "phone")
      await expect(page.locator(".library-image").first()).toBeInViewport();
    const heart = page.getByRole("button", { name: "Favourite Dino Valley" });
    await heart.click();
    await expect(heart).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator(".library-image:not(.image-ready)")).toHaveCount(
      0,
    );
    await capture("collection", true);
    await page.evaluate(() => {
      document.documentElement.style.fontSize = "200%";
    });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(await page.evaluate(() => innerWidth));
    await capture("collection-200", true);
    await page.evaluate(() => {
      document.documentElement.style.fontSize = "";
    });
    await page.getByRole("button", { name: "All collections" }).click();
    await expect(favourites).toContainText("1 saved");
    await capture("grid-favourite");
    await collection(page, /^Dinosaurs/).click();
    await expect(favourites).toHaveCount(0);
    await page.getByRole("button", { name: "All collections" }).click();
    await favourites.click();
    await expect(heart).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator(".library-image:not(.image-ready)")).toHaveCount(
      0,
    );
    await capture("favourites");
    await heart.click();
    await expect(
      page.getByRole("heading", { name: "No favourites yet" }),
    ).toBeVisible();
    await search.fill("Cosmic Cliffs");
    await expect(
      page.getByRole("button", { name: "Play Cosmic Cliffs" }),
    ).toBeVisible();
    await expect(page.locator(".library-image:not(.image-ready)")).toHaveCount(
      0,
    );
    await capture("results");
    await toggle.click();
    await page.getByRole("radio", { name: "Not started" }).check();
    await expect(
      page.getByRole("button", { name: "Remove filter: Not started" }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Clear all", exact: true }),
    ).toBeVisible();
    await capture("filters", true);
    await search.fill("No such picture");
    await expect(
      page.getByRole("heading", {
        name: "No puzzles match “No such picture”",
      }),
    ).toBeVisible();
    await capture("no-results", true);
    await search.fill("Cosmic Cliffs");
    await page.evaluate(() => {
      document.documentElement.style.fontSize = "200%";
    });
    await expect(page.getByRole("radio", { name: "All" })).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Offline collections" }),
    ).toHaveCount(0);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
    await capture("filters-200", true);
    await expect(
      page.getByRole("button", { name: "Clear search", exact: true }),
    ).toBeVisible();
    await page.evaluate(() => {
      document.documentElement.style.fontSize = "";
    });
    await context.setOffline(true);
    await expect(
      page.getByRole("button", { name: "Play Cosmic Cliffs" }),
    ).toBeDisabled();
    await expect(
      page.getByRole("button", { name: "Play Cosmic Cliffs" }),
    ).toContainText("Needs a connection");
    await capture("offline", true);
    await toggle.press("Escape");
    await nav.click();
    await expect(collection(page, /^Space/)).toContainText(
      "Needs a connection",
    );
    await capture("offline-grid", true);
    await collection(page, /^Space/).click();
    await expect(
      page.getByRole("heading", { name: "No puzzles available here offline" }),
    ).toBeVisible();
    await capture("offline-collection", true);
    await context.setOffline(false);
    await page.getByRole("button", { name: "Home", exact: true }).click();
    await page.getByRole("button", { name: "See all 12 collections" }).click();
    await page.getByRole("button", { name: "Home", exact: true }).click();
  }
});

test.describe("collection loading", () => {
  test.use({ serviceWorkers: "block" });
  for (const [appearance, label] of [
    ["Playful", "Puzzles"],
    ["Adventure", "Puzzles"],
    ["Classic", "Puzzles"],
  ]) {
    test(`reserves artwork space and explains a slow thumbnail load in ${appearance}`, async ({
      page,
    }, info) => {
      if (info.project.name === "tablet")
        await page.setViewportSize({ width: 1133, height: 654 });
      await page.goto("/");
      if (appearance !== "Playful") {
        await openHomeSettings(page);
        await page.getByRole("button", { name: "Player preferences" }).click();
        await openPreferenceSection(page, "Look and feel");
        await page
          .getByRole("dialog")
          .getByText(appearance, { exact: true })
          .click();
        await page.getByRole("button", { name: "Save preferences" }).click();
      }
      await page.evaluate(() => document.fonts.ready);
      let release!: () => void;
      const stalled = new Promise<void>((resolve) => {
        release = resolve;
      });
      await page.route("**/pictures/*-thumb.webp", async (route) => {
        await stalled;
        await route.continue();
      });
      try {
        await picturesNav(page, label).click();
        await expect(
          collection(page, /^Dinosaurs/).locator(".collection-cover"),
        ).toBeVisible();
        await expect(
          page.getByText("Still loading pictures from this device."),
        ).toBeVisible();
        if (
          process.env.CI ||
          process.env.PIECEGLADE_LIBRARY_CAPTURES ||
          info.project.name === "tablet"
        )
          await page.screenshot({
            path: info.outputPath(`${appearance.toLowerCase()}-loading.png`),
            fullPage: true,
            scale: "css",
          });
      } finally {
        release();
      }
      await expect(
        page.getByText("Still loading pictures from this device."),
      ).not.toBeVisible();
    });
  }
});
