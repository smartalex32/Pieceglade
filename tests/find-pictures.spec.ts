import { startJustPlay } from "./seeded-helpers";
import { openPreferenceSection, openHomeSettings } from "./home-settings";
import { expect, test, type Page } from "./layout-test";
import pictureLists from "../src/picture-lists";

const pictures = (page: Page) =>
  page
    .getByRole("navigation")
    .getByRole("button", { name: /^(Pictures|Library|Explore)$/ });
const query = (page: Page) =>
  page.getByRole("searchbox", { name: "Search pictures" });
const filter = (page: Page) =>
  page.getByRole("checkbox", { name: "Favourites" });
const toggleFilters = (page: Page) =>
  page.getByRole("button", { name: "Filters", exact: true });
const favouritesView = (page: Page) =>
  page
    .getByRole("navigation", { name: "Collections" })
    .getByRole("button", { name: /^Favourites/ });
const heart = (page: Page, title = "Dino Valley") =>
  page.getByRole("button", { name: `Favourite ${title}`, exact: true });
const switcher = (page: Page) =>
  page.getByRole("button", { name: /^Switch player/ });
const picker = (page: Page) => page.locator(".player-dialog");

async function createPlayer(page: Page, name: string) {
  await switcher(page).click();
  await picker(page).getByRole("button", { name: "Add a player" }).click();
  await picker(page).getByRole("textbox", { name: "Name" }).fill(name);
  await picker(page).getByRole("button", { name: "Create player" }).click();
  await expect(switcher(page)).toHaveAccessibleName(
    `Switch player, current player ${name}`,
  );
}

async function switchTo(page: Page, name: string) {
  await switcher(page).click();
  await picker(page)
    .getByRole("button", { name: new RegExp(`^${name}\\b`) })
    .click();
  await expect(switcher(page)).toHaveAccessibleName(
    `Switch player, current player ${name}`,
  );
}

test("searches local metadata, combines filters, and recovers from no matches", async ({
  page,
  context,
  baseURL,
}, info) => {
  const requests: object[] = [];
  context.on("request", (request) =>
    requests.push({
      url: request.url(),
      method: request.method(),
      body: request.postData(),
      headers: request.headers(),
    }),
  );

  await page.goto("/");
  await openHomeSettings(page);
  await page.getByRole("button", { name: "Player preferences" }).click();
  await openPreferenceSection(page, "Look and feel");
  await page.getByRole("dialog").getByText("Classic", { exact: true }).click();
  await page.getByRole("button", { name: "Save preferences" }).click();
  await pictures(page).click();
  // Cotopaxi is not a cover. A cold, matching query must load the same
  // public thumbnail set as any search or Favourites view.
  await query(page).fill("cotopaxi");
  const thumbnails = Object.values(pictureLists)
    .flat()
    .map(([id]) => id)
    .filter((id) => id !== "dino-valley-1")
    .map((id) => `/pictures/${id}-thumb.webp`)
    .sort();
  const thumbnailRequests = () =>
    requests
      .flatMap((request) =>
        "url" in request ? [new URL(String(request.url)).pathname] : [],
      )
      .filter((path) => path.startsWith("/pictures/"));
  await expect
    .poll(() => [...new Set(thumbnailRequests())].sort())
    .toEqual(thumbnails);
  await expect(
    page.locator('[data-search-thumbnail="cotopaxi-1"]'),
  ).toHaveClass(/image-ready/);
  const warmThumbnailCount = thumbnailRequests().length;
  for (const [term, title] of [
    ["Cosmic Cliffs", "Cosmic Cliffs"],
    ["fine art", "La Grande Jatte"],
    ["fern-lined creek", "Fern Creek"],
    ["cezanne", "Vase of Tulips"],
    ["Ecuador", "Cotopaxi"],
  ]) {
    await query(page).fill(term);
    await expect(
      page.getByRole("button", { name: `Play ${title}`, exact: true }),
    ).toBeVisible();
    await expect(query(page)).toBeFocused();
  }

  await query(page).fill("monet");
  await toggleFilters(page).click();
  await page
    .getByLabel("Category", { exact: true })
    .selectOption("architecture");
  await page.getByLabel("Status", { exact: true }).selectOption("other");
  await page.getByLabel("Size", { exact: true }).selectOption("4");
  await page.getByLabel("Sort", { exact: true }).selectOption("az");
  const titles = page.locator(".library-card [data-picture] > strong");
  await expect(titles).toHaveText(["The Normandy Train", "Venetian Palace"]);
  await page.getByLabel("Sort", { exact: true }).selectOption("za");
  await expect(titles).toHaveText(["Venetian Palace", "The Normandy Train"]);
  await heart(page, "Venetian Palace").click();
  await expect(heart(page, "Venetian Palace")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(toggleFilters(page)).toHaveAttribute("aria-expanded", "false");
  await toggleFilters(page).click();
  await filter(page).check();
  await expect(titles).toHaveText(["Venetian Palace"]);
  await expect(
    page.locator('[data-search-thumbnail="venice-palace-1"]'),
  ).toHaveClass(/image-ready/);
  expect(thumbnailRequests()).toHaveLength(warmThumbnailCount);
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({
    path: info.outputPath("classic-filtered.png"),
    fullPage: true,
  });

  await page.evaluate(() => {
    document.documentElement.style.fontSize = "200%";
  });
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(await page.evaluate(() => window.innerWidth));
  await page.screenshot({
    path: info.outputPath("classic-filtered-200.png"),
    fullPage: true,
  });
  await page.evaluate(() => {
    document.documentElement.style.fontSize = "";
  });

  const privateTerm = "privateSearchQ921 <b>reef</b>";
  await query(page).fill(privateTerm);
  await expect(
    page.getByRole("heading", { name: `No pictures match “${privateTerm}”` }),
  ).toBeVisible();
  await page.screenshot({
    path: info.outputPath("classic-no-matches.png"),
    fullPage: true,
  });
  await page.evaluate(() => {
    document.documentElement.style.fontSize = "200%";
  });
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(await page.evaluate(() => window.innerWidth));
  await page.screenshot({
    path: info.outputPath("classic-no-matches-200.png"),
    fullPage: true,
  });
  await page.getByRole("button", { name: "Clear search and filters" }).click();
  await expect(query(page)).toHaveValue("");
  await expect(query(page)).toBeFocused();
  await expect(toggleFilters(page)).toHaveAttribute("aria-expanded", "false");
  await toggleFilters(page).click();
  await expect(filter(page)).not.toBeChecked();
  await expect(
    page.getByRole("navigation", { name: "Collections" }),
  ).toBeVisible();
  expect(JSON.stringify(requests)).not.toContain("privateSearchQ921");
  expect(
    requests.every(
      (request) =>
        "url" in request &&
        new URL(String(request.url)).origin === new URL(baseURL!).origin,
    ),
  ).toBe(true);
  await info.attach("online-requests", {
    body: JSON.stringify(requests, null, 2),
    contentType: "application/json",
  });
});

test("Guest and two named players can find and favourite pictures offline after reload", async ({
  page,
  context,
}, info) => {
  const requests: object[] = [];
  context.on("request", (request) =>
    requests.push({
      url: request.url(),
      method: request.method(),
      body: request.postData(),
      headers: request.headers(),
    }),
  );

  await page.goto("/");
  await openHomeSettings(page);
  await page
    .getByRole("button", { name: "Home Screen & storage help" })
    .click();
  await expect(page.getByText(/is ready to play offline/)).toBeVisible();
  await page.getByRole("button", { name: "Done" }).click();
  await context.setOffline(true);
  await page.reload();
  await pictures(page).click();
  await query(page).fill("volcano bright sun");
  await heart(page).press("Enter");
  await expect(heart(page)).toHaveAttribute("aria-pressed", "true");

  await createPlayer(page, "Mia");
  await pictures(page).click();
  await favouritesView(page).click();
  await expect(
    page.getByRole("heading", { name: "No favourites yet" }),
  ).toBeVisible();
  await page.screenshot({
    path: info.outputPath("playful-empty-favourites.png"),
    fullPage: true,
  });
  await page.getByRole("button", { name: "Find a picture" }).click();
  await query(page).fill("Hokusai");
  await expect(
    page.getByRole("button", { name: "Play The Great Wave" }),
  ).toBeDisabled();
  await heart(page, "The Great Wave").click();
  await expect(heart(page, "The Great Wave")).toHaveAttribute(
    "aria-pressed",
    "true",
  );

  await createPlayer(page, "Leo");
  await openHomeSettings(page);
  await page.getByRole("button", { name: "Player preferences" }).click();
  await openPreferenceSection(page, "Look and feel");
  await page
    .getByRole("dialog")
    .getByText("Adventure", { exact: true })
    .click();
  await page.getByRole("button", { name: "Save preferences" }).click();
  await pictures(page).click();
  await query(page).fill("Ecuador");
  await heart(page, "Cotopaxi").click();
  await expect(heart(page, "Cotopaxi")).toHaveAttribute("aria-pressed", "true");
  await page.screenshot({
    path: info.outputPath("adventure-offline-search.png"),
    fullPage: true,
  });

  for (const [name, title] of [
    ["Leo", "Cotopaxi"],
    ["Mia", "The Great Wave"],
    ["Guest", "Dino Valley"],
  ]) {
    if (name !== "Leo") await switchTo(page, name);
    await page.reload();
    await expect(switcher(page)).toHaveAccessibleName(
      `Switch player, current player ${name}`,
    );
    await pictures(page).click();
    await favouritesView(page).click();
    await expect(page.locator(".library-card")).toHaveCount(1);
    await expect(heart(page, title)).toHaveAttribute("aria-pressed", "true");
    await query(page).fill("privateOfflineQ285");
    await expect(
      page.getByRole("heading", { name: /No pictures match/ }),
    ).toBeVisible();
  }
  expect(JSON.stringify(requests)).not.toMatch(
    /privateOfflineQ285|Hokusai|Ecuador|volcano bright sun/i,
  );
  expect(
    requests.filter(
      (request) => "method" in request && request.method !== "GET",
    ),
  ).toEqual([]);
  await info.attach("offline-requests", {
    body: JSON.stringify(requests, null, 2),
    contentType: "application/json",
  });
});

test("favouriting on finish updates another tab, with status based on the current table", async ({
  page,
  context,
}, info) => {
  await page.goto("/");
  await startJustPlay(page);
  const other = await context.newPage();
  await other.goto("/");
  await pictures(other).click();
  await toggleFilters(other).click();
  await other.getByLabel("Status", { exact: true }).selectOption("started");
  await expect(
    other.getByRole("button", { name: "Continue Dino Valley" }),
  ).toBeVisible();
  await filter(other).check();
  await expect(
    other.getByRole("heading", { name: "No favourites yet" }),
  ).toBeVisible();
  for (const position of [
    "Top left",
    "Top right",
    "Bottom left",
    "Bottom right",
  ]) {
    await page
      .getByRole("button", { name: `${position} piece` })
      .press("Enter");
    await page
      .getByRole("button", { name: `${position} space` })
      .press("Enter");
    await expect(
      page.getByRole("button", { name: `${position} piece` }),
    ).toHaveCount(0);
  }
  await heart(page).click();
  await expect(heart(page)).toHaveAttribute("aria-pressed", "true");
  await expect(heart(other)).toHaveAttribute("aria-pressed", "true");
  await page.screenshot({
    path: info.outputPath("playful-finish-favourite.png"),
    fullPage: true,
    animations: "disabled",
  });
  await page
    .locator(".finish")
    .getByRole("button", { name: "Home", exact: true })
    .click();
  await pictures(page).click();
  await page
    .getByRole("navigation", { name: "Collections" })
    .getByRole("button", { name: /^Dinosaurs/ })
    .click();
  const otherPlay = other.getByRole("button", { name: "Continue Dino Valley" });
  await otherPlay.focus();
  const beforeUpdate = await otherPlay.elementHandle();
  await heart(page, "Fern Creek").click();
  await expect(heart(page, "Fern Creek")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await other.waitForFunction((button) => !button.isConnected, beforeUpdate);
  await expect(otherPlay).toBeFocused();
  await heart(page, "Fern Creek").click();
  await expect(heart(page, "Fern Creek")).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  await toggleFilters(page).click();
  await page.getByLabel("Status", { exact: true }).selectOption("done");
  await filter(page).check();
  await expect(
    page.getByRole("button", { name: "See finished puzzle: Dino Valley" }),
  ).toBeVisible();
  await heart(other).click();
  await expect(
    page.getByRole("heading", { name: "No favourites yet" }),
  ).toBeVisible();
  await expect(
    other.getByRole("heading", { name: "No favourites yet" }),
  ).toBeVisible();
});

test("a failed favourite write leaves the heart unchanged and shows an error", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (value, key) {
      if (key === "favourites:guest") {
        throw new DOMException("Storage full", "QuotaExceededError");
      }
      return put.call(this, value, key);
    };
  });
  await page.goto("/");
  await pictures(page).click();
  await page
    .getByRole("navigation", { name: "Collections" })
    .getByRole("button", { name: /^Dinosaurs/ })
    .click();
  await heart(page).click();
  await expect(
    page.getByRole("status", { name: "Favourites status" }),
  ).toBeVisible();
  await expect(
    page.getByText("Couldn’t save this favourite. Try again."),
  ).toBeVisible();
  await expect(heart(page)).toHaveAttribute("aria-pressed", "false");
});

test.describe("with controlled thumbnail routing", () => {
  test.use({ serviceWorkers: "block" });

  test("a failed search thumbnail retries when the library reconnects", async ({
    page,
    context,
  }) => {
    const thumbnail = "**/pictures/cotopaxi-1-thumb.webp";
    await context.route(thumbnail, (route) => route.abort());
    await page.goto("/");
    await pictures(page).click();
    await query(page).fill("cotopaxi");
    const photo = page.locator('[data-search-thumbnail="cotopaxi-1"]');
    await expect(
      page.locator(".preview-unavailable").filter({ has: photo }),
    ).toBeVisible();

    await context.unroute(thumbnail);
    await context.setOffline(true);
    await expect(page.locator(".library")).toHaveAttribute(
      "data-online",
      "false",
    );
    await context.setOffline(false);
    await expect(query(page)).toHaveValue("cotopaxi");
    await expect(photo).toHaveClass(/image-ready/);
  });
});
