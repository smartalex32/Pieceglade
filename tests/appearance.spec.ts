import { startJustPlay } from "./seeded-helpers";
import { openPreferenceSection, openHomeSettings } from "./home-settings";
import { expect, test, type Page } from "./layout-test";

const nav = (page: Page) =>
  page.getByRole("navigation", { name: "Main navigation" });
const preferences = (page: Page) =>
  page.getByRole("dialog", { name: "Player preferences" });

async function chooseAppearance(
  page: Page,
  name: "Classic" | "Playful" | "Adventure",
) {
  await page.getByRole("dialog").getByText(name, { exact: true }).click();
  await expect(
    page.getByRole("radio", { name: new RegExp(`^${name}`) }),
  ).toBeChecked();
}

async function savePreferences(page: Page) {
  await preferences(page)
    .getByRole("button", { name: "Save preferences" })
    .click();
  await expect(preferences(page)).toBeHidden();
  await expect(page.locator(".home-settings > summary")).toBeFocused();
}

async function place(page: Page, name: string, count: number) {
  await page.getByRole("button", { name: `${name} piece` }).press("Enter");
  await page.getByRole("button", { name: `${name} space` }).press("Enter");
  await expect(
    page.getByRole("status", { name: "Puzzle progress" }),
  ).toHaveText(`${count} of 4 pieces placed`);
}

test("age suggestions and appearance are editable without replacing a player’s table", async ({
  page,
}, info) => {
  await page.goto("/");
  await expect(nav(page).getByRole("button")).toHaveText([
    "Home",
    "Pictures",
    "Make",
    "Stickers",
    "Journal",
  ]);
  await page
    .getByRole("button", { name: "Switch player, current player Guest" })
    .click();
  await page.getByRole("button", { name: "Add a player" }).click();
  const newPlayer = page.getByRole("dialog", { name: "New player" });
  await expect(newPlayer.getByRole("radio", { name: "Skip" })).toBeChecked();
  await newPlayer.getByRole("textbox", { name: "Name" }).fill("Rosie");
  await newPlayer.getByText("5", { exact: true }).click();
  await expect(newPlayer.getByText(/Suggested for age 5/)).toContainText(
    "Playful",
  );
  await expect(
    newPlayer.getByRole("checkbox", { name: "Show Nubbin" }),
  ).toHaveCount(0);
  await newPlayer.getByRole("heading").scrollIntoViewIfNeeded();
  await page.screenshot({
    path: info.outputPath("new-player.png"),
  });
  await newPlayer.getByRole("button", { name: "Create player" }).click();
  await nav(page).getByRole("button", { name: "Pictures" }).click();
  await page
    .getByRole("navigation", { name: "Collections" })
    .getByRole("button", { name: /^Dinosaurs/ })
    .click();
  await expect(page.getByText("4 pieces · Offline starter")).toBeVisible();
  await page.screenshot({
    path: info.outputPath("playful-pictures.png"),
    fullPage: true,
  });
  await nav(page).getByRole("button", { name: "Home", exact: true }).click();
  await page.getByRole("button", { name: "Play Dino Valley" }).click();
  await expect(page.getByRole("dialog", { name: "Dino Valley" })).toBeVisible();
  await page.screenshot({
    path: info.outputPath("named-starter-size-picker.png"),
    scale: "css",
  });
  await page
    .getByRole("button", { name: "Play 4 pieces", exact: true })
    .click();
  await expect(
    page.getByRole("status", { name: "Puzzle progress" }),
  ).toHaveText("0 of 4 pieces placed");
  const saveNote = page.locator('[data-table-mode="Playroom"] .save-note');
  await expect(saveNote).toHaveAttribute("data-save-idle", "");
  await expect(saveNote).toBeHidden();
  const app = page.locator("#app");
  await app.evaluate((root) => {
    new MutationObserver((records) => {
      if (
        records.some(
          (record) =>
            record.target instanceof HTMLElement &&
            record.target.matches(".save-note") &&
            Array.from(record.addedNodes).some((node) =>
              node.textContent?.startsWith("Saving "),
            ),
        )
      )
        root.dataset.showedSaveMessage = "true";
    }).observe(root, { subtree: true, childList: true });
  });
  await place(page, "Top left", 1);
  expect(await app.getAttribute("data-showed-save-message")).toBeNull();
  await expect(saveNote).toBeHidden();
  const placement = page.locator(".placement-cue");
  await expect(placement).toHaveText("Nice fit! 1 of 4 pieces placed.");
  await expect(placement).toHaveCSS("position", "absolute");
  await expect(placement).toHaveCSS("clip-path", "inset(50%)");
  await page.screenshot({
    path: info.outputPath("playroom-after-placement.png"),
  });
  await page.getByRole("button", { name: "Home", exact: true }).click();
  await page.reload();
  await expect(
    page.getByRole("button", { name: "Keep going", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText("Continue from your last saved move."),
  ).toHaveCount(0);
  await page.screenshot({
    path: info.outputPath("home-with-saved-table.png"),
    fullPage: true,
  });
  await openHomeSettings(page);
  await page.getByRole("button", { name: "Player preferences" }).click();
  await expect(
    preferences(page).getByRole("heading", { name: "Player preferences" }),
  ).toBeFocused();
  await openPreferenceSection(page, "Age suggestions");
  await page.screenshot({ path: info.outputPath("named-preferences.png") });
  await preferences(page).getByText("8–12", { exact: true }).click();
  await expect(
    preferences(page).getByText(/Suggested for age 8–12/),
  ).toContainText("Adventure");
  await page.screenshot({
    path: info.outputPath("named-age-suggestions.png"),
    scale: "css",
  });

  await expect(
    preferences(page).getByRole("switch", { name: "Forgiving snap" }),
  ).toHaveCount(0);
  await openPreferenceSection(page, "Look and feel");
  await expect(
    preferences(page).getByRole("radio", { name: /^Playful/ }),
  ).toBeChecked();
  await chooseAppearance(page, "Classic");
  await savePreferences(page);

  await page.reload();
  await expect(nav(page).getByRole("button")).toHaveText([
    "Home",
    "Library",
    "Create",
    "Profile",
    "Journal",
  ]);
  const homeTitle = await page
    .getByRole("heading", { name: "Your puzzles" })
    .boundingBox();
  const homePreview = await page
    .getByRole("img", { name: "Dino Valley", exact: true })
    .boundingBox();
  expect(homeTitle!.y + homeTitle!.height).toBeLessThan(homePreview!.y);
  await page.screenshot({
    path: info.outputPath("classic-home.png"),
    fullPage: true,
  });
  await nav(page).getByRole("button", { name: "Profile" }).click();
  await expect(
    page.getByText("1 of 4 pieces placed", { exact: true }),
  ).toBeVisible();
  await nav(page).getByRole("button", { name: "Home" }).click();
  await openHomeSettings(page);
  await page.getByRole("button", { name: "Player preferences" }).click();
  await openPreferenceSection(page, "Age suggestions");
  await expect(
    preferences(page).getByRole("radio", { name: "8–12" }),
  ).toBeChecked();
  await expect(
    preferences(page).getByRole("switch", { name: "Forgiving snap" }),
  ).toHaveCount(0);
  await expect(
    preferences(page).getByRole("checkbox", { name: "Show rewards" }),
  ).toHaveCount(0);
  await preferences(page).getByRole("button", { name: "Cancel" }).click();

  await nav(page).getByRole("button", { name: "Create" }).click();
  await expect(
    page.getByRole("heading", { name: "Create a puzzle" }),
  ).toBeVisible();
  await nav(page).getByRole("button", { name: "Library" }).click();
  await expect(page.getByRole("heading", { name: "Library" })).toBeFocused();
  await page
    .getByRole("navigation", { name: "Collections" })
    .getByRole("button", { name: /^Dinosaurs/ })
    .click();
  await page.getByRole("button", { name: "Continue Dino Valley" }).click();
  await page.getByRole("button", { name: "Resume attempt 1" }).click();
  await expect(
    page.getByRole("button", { name: "Top left space" }),
  ).toBeDisabled();
  await page.screenshot({
    path: info.outputPath("classic-table.png"),
    fullPage: true,
  });
  await place(page, "Top right", 2);
  await place(page, "Bottom left", 3);
  await place(page, "Bottom right", 4);
  await expect(
    page.getByRole("heading", { name: "Dino Valley" }),
  ).toBeVisible();
  await expect(
    page.locator(".finish-copy").getByText("4 pieces", { exact: true }),
  ).toBeVisible();
  await expect(
    page.locator(".finish").getByRole("img", { name: "Nubbin" }),
  ).toBeVisible();
  await expect(page.locator(".reward-stamp")).toContainText(
    "New picture award",
  );
  const earnedDate = await page.evaluate(() =>
    new Date().toLocaleDateString(undefined, {
      day: "numeric",
      month: "short",
    }),
  );
  await expect(page.locator(".download-finished-picture")).toHaveAttribute(
    "download",
    "dino-valley.svg",
  );
  await page.screenshot({
    path: info.outputPath("classic-finish.png"),
    fullPage: true,
  });

  await page.locator(".finish").getByRole("button", { name: "Home" }).click();
  await openHomeSettings(page);
  await page.getByRole("button", { name: "Player preferences" }).click();
  await openPreferenceSection(page, "Look and feel");
  await chooseAppearance(page, "Adventure");
  await expect(
    preferences(page).getByRole("checkbox", { name: "Show badges" }),
  ).toHaveCount(0);
  await savePreferences(page);
  await nav(page).getByRole("button", { name: "Badges" }).click();
  const dinoReward = page.getByRole("button", {
    name: "Dino Valley badge, found",
  });
  const expectEarnedBadge = async () => {
    await dinoReward.click();
    const detail = page.getByRole("dialog", { name: "Dino Valley" });
    await expect(
      detail.getByText(`Found ${earnedDate} · finished 1 time`),
    ).toBeVisible();
    await detail.getByRole("button", { name: "Close" }).click();
  };
  await expectEarnedBadge();
  await page.screenshot({
    path: info.outputPath("adventure-badges.png"),
    fullPage: true,
  });
  await page.getByRole("button", { name: /^Switch player/ }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: /^Guest/ })
    .click();
  await expect(
    nav(page).getByRole("button", { name: "Stickers" }),
  ).toBeVisible();
  await page.getByRole("button", { name: /^Switch player/ }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: /^Rosie/ })
    .click();
  await nav(page).getByRole("button", { name: "Badges" }).click();
  await expectEarnedBadge();
});

test("Guest defaults, themes and artwork work offline in the production shell", async ({
  page,
  context,
}, info) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const violations: string[] = [];
  await page.exposeFunction("recordViolation", (directive: string) =>
    violations.push(directive),
  );
  await page.addInitScript(() => {
    document.addEventListener("securitypolicyviolation", (event) => {
      void (
        window as unknown as {
          recordViolation: (directive: string) => Promise<void>;
        }
      ).recordViolation(event.violatedDirective);
    });
  });
  await page.goto("/");
  await openHomeSettings(page);
  await page.getByRole("button", { name: "Player preferences" }).click();
  await openPreferenceSection(page, "Look and feel");
  await expect(
    preferences(page).getByRole("checkbox", { name: "Show Nubbin" }),
  ).toHaveCount(0);
  await expect(
    preferences(page).getByRole("checkbox", { name: "Show stickers" }),
  ).toHaveCount(0);
  await chooseAppearance(page, "Classic");
  await expect(
    preferences(page).getByRole("checkbox", { name: "Show Nubbin" }),
  ).toHaveCount(0);
  await expect(
    preferences(page).getByRole("checkbox", { name: "Show rewards" }),
  ).toHaveCount(0);
  await chooseAppearance(page, "Adventure");
  await expect(
    preferences(page).getByRole("checkbox", { name: "Show badges" }),
  ).toHaveCount(0);
  await savePreferences(page);
  await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
  await context.setOffline(true);
  await page.reload();
  await expect(nav(page).getByRole("button")).toHaveText([
    "Home",
    "Explore",
    "Create",
    "Badges",
    "Journal",
  ]);

  for (const [theme, family] of [
    ["Classic", "Fraunces"],
    ["Playful", "Fredoka"],
  ] as const) {
    await openHomeSettings(page);
    await page.getByRole("button", { name: "Player preferences" }).click();
    await openPreferenceSection(page, "Look and feel");
    await chooseAppearance(page, theme);
    await savePreferences(page);
    expect(
      await page.evaluate(
        async (font) =>
          (await document.fonts.load(`600 24px ${font}`)).some(
            (face) => face.status === "loaded",
          ),
        family,
      ),
    ).toBe(true);
  }
  await nav(page).getByRole("button", { name: "Pictures" }).click();
  await page
    .getByRole("navigation", { name: "Collections" })
    .getByRole("button", { name: /^Dinosaurs/ })
    .click();
  const image = page.getByRole("img", { name: "Dino Valley" });
  await expect
    .poll(() =>
      image.evaluate((node) => (node as HTMLImageElement).naturalWidth),
    )
    .toBeGreaterThan(0);
  await page.evaluate(() => {
    document.documentElement.style.fontSize = "200%";
  });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await expect(
    nav(page).getByRole("button", { name: "Stickers" }),
  ).toBeVisible();
  await nav(page).getByRole("button", { name: "Home" }).click();
  await openHomeSettings(page);
  await page.getByRole("button", { name: "Player preferences" }).click();
  await expect(
    preferences(page).getByRole("button", { name: "Save preferences" }),
  ).toBeVisible();
  expect(
    await preferences(page).evaluate(
      (node) => node.scrollWidth <= node.clientWidth + 1,
    ),
  ).toBe(true);
  await preferences(page).getByRole("button", { name: "Cancel" }).click();
  const settings = page.locator(".home-settings");
  const preferencesOpener = settings.getByRole("button", {
    name: "Player preferences",
    exact: true,
  });
  await expect(preferencesOpener).toBeFocused();
  await preferencesOpener.press("Escape");
  await expect(settings.locator("summary")).toBeFocused();
  await expect(preferencesOpener).toBeHidden();
  await page.evaluate(() =>
    document.documentElement.style.removeProperty("font-size"),
  );
  await startJustPlay(page);
  for (const [index, name] of [
    "Top left",
    "Top right",
    "Bottom left",
    "Bottom right",
  ].entries()) {
    await place(page, name, index + 1);
  }
  await expect(
    page.getByRole("heading", { name: "You did it!" }),
  ).toBeVisible();
  await expect(
    page.locator(".finish").getByRole("img", { name: "Nubbin" }),
  ).toBeVisible();
  await expect(page.locator(".reward-stamp")).toContainText("New sticker");
  expect(violations).toEqual([]);
  await page.screenshot({
    path: info.outputPath("playful-finish.png"),
    fullPage: true,
  });
});

test("saving a look from a stale tab preserves another tab's age and snap edits", async ({
  page,
  context,
}) => {
  await page.goto("/");
  await page
    .getByRole("button", { name: "Switch player, current player Guest" })
    .click();
  await page.getByRole("button", { name: "Add a player" }).click();
  const create = page.getByRole("dialog", { name: "New player" });
  await create.getByRole("textbox", { name: "Name" }).fill("Mia");
  await create.getByText("5", { exact: true }).click();
  await create.getByRole("button", { name: "Create player" }).click();

  const other = await context.newPage();
  await other.goto("/");
  await openHomeSettings(other);
  await other.getByRole("button", { name: "Player preferences" }).click();
  await openPreferenceSection(other, "Look and feel");
  await expect(
    page.getByRole("button", {
      name: "Switch player, current player Mia",
      exact: true,
    }),
  ).toBeVisible();
  await openHomeSettings(page);
  await page.getByRole("button", { name: "Player preferences" }).click();
  await openPreferenceSection(page, "Age suggestions");
  await preferences(page).getByText("8–12", { exact: true }).click();
  await savePreferences(page);

  await chooseAppearance(other, "Adventure");
  await savePreferences(other);
  await other.reload();
  await expect(
    nav(other).getByRole("button", { name: "Explore" }),
  ).toBeVisible();
  await openHomeSettings(other);
  await other.getByRole("button", { name: "Player preferences" }).click();
  await openPreferenceSection(other, "Age suggestions");
  await expect(
    preferences(other).getByRole("radio", { name: "8–12" }),
  ).toBeChecked();
  await expect(
    preferences(other).getByRole("switch", { name: "Forgiving snap" }),
  ).toHaveCount(0);
  await expect(
    preferences(other).getByRole("checkbox", { name: "Show badges" }),
  ).toHaveCount(0);
});

test("the new player form fits a narrow screen at 200 percent text", async ({
  page,
}, info) => {
  test.skip(
    info.project.name !== "desktop",
    "Checks a 320 pixel viewport at 200% text.",
  );
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("/");
  await page.evaluate(() => {
    document.documentElement.style.fontSize = "200%";
  });
  await page
    .getByRole("button", { name: "Switch player, current player Guest" })
    .click();
  await page.getByRole("button", { name: "Add a player" }).click();
  const form = page.getByRole("dialog", { name: "New player" });
  await form.getByText("5", { exact: true }).click();
  const widths = await form.evaluate(({ scrollWidth, clientWidth }) => ({
    scrollWidth,
    clientWidth,
  }));
  expect(widths.scrollWidth).toBeLessThanOrEqual(widths.clientWidth + 1);
  await expect(form.getByRole("radio", { name: /^Playful/ })).toBeVisible();
  await expect(
    form.getByRole("button", { name: "Create player" }),
  ).toBeVisible();
});

test("keeping Guest inherits the latest look when age is skipped", async ({
  page,
  context,
}) => {
  await page.goto("/");
  await startJustPlay(page);
  await place(page, "Top left", 1);
  await page.getByRole("button", { name: "Home", exact: true }).click();
  const other = await context.newPage();
  await other.goto("/");
  await expect(
    nav(other).getByRole("button", { name: "Pictures" }),
  ).toBeVisible();

  await openHomeSettings(page);
  await page.getByRole("button", { name: "Player preferences" }).click();
  await openPreferenceSection(page, "Look and feel");
  await chooseAppearance(page, "Classic");
  await savePreferences(page);

  await openHomeSettings(other);
  await other.getByRole("button", { name: "Keep Guest as a profile" }).click();
  const keep = other.getByRole("dialog", { name: "Keep Guest as a profile" });
  await expect(keep.getByRole("radio", { name: /^Classic/ })).toBeChecked();
  await keep.getByText("5", { exact: true }).click();
  await keep.getByText("Skip", { exact: true }).click();
  await expect(keep.getByRole("radio", { name: /^Classic/ })).toBeChecked();
  await keep.getByRole("textbox", { name: "Name" }).fill("Mia");
  await keep.getByRole("button", { name: "Keep Guest table" }).click();
  await expect(
    nav(other).getByRole("button", { name: "Library" }),
  ).toBeVisible();
  await other.getByRole("button", { name: "Continue puzzle" }).click();
  await expect(
    other.getByRole("status", { name: "Puzzle progress" }),
  ).toHaveText("1 of 4 pieces placed");
});

test("all catalog pages share the same navigation rail and active icon", async ({
  page,
}, info) => {
  if (info.project.name === "tablet")
    await page.setViewportSize({ width: 1133, height: 654 });
  await page.goto("/");
  await page.evaluate(() => document.fonts.ready);
  const rail = nav(page);
  const expectedHeight = page.viewportSize()!.width <= 640 ? 56 : 68;
  for (const destination of [
    "Home",
    "Pictures",
    "Make",
    "Stickers",
    "Journal",
  ]) {
    const active = rail.getByRole("button", { name: destination, exact: true });
    if (destination !== "Home") await active.click();
    await expect(rail.locator("img")).toHaveCount(0);
    await expect(rail.locator('[aria-current="page"]')).toHaveCount(1);
    await expect(active).toHaveAttribute("aria-current", "page");
    const links = await rail.getByRole("button").all();
    for (const link of links) {
      await expect(link).toHaveCSS("min-height", `${expectedHeight}px`);
      await expect(link).toHaveCSS("border-radius", "18px");
      const isCurrent = (await link.getAttribute("aria-current")) === "page";
      await expect(link.locator("svg")).toHaveCSS(
        "color",
        isCurrent ? "rgb(183, 72, 23)" : "rgb(30, 36, 64)",
      );
      await expect(link).toHaveCSS(
        "background-color",
        isCurrent ? "rgb(255, 253, 249)" : "rgba(0, 0, 0, 0)",
      );
    }
    await page.screenshot({
      path: info.outputPath(`catalog-${destination.toLowerCase()}.png`),
      scale: "css",
    });
    if (destination === "Pictures") {
      await page.getByRole("button", { name: /^Dinosaurs/ }).click();
      await expect(
        page.getByRole("button", { name: "Play Dino Valley" }),
      ).toBeVisible();
      await page.screenshot({
        path: info.outputPath("catalog-pictures-collection.png"),
        scale: "css",
      });
    }
  }
});

test("Home settings opens compact rows and preferences start collapsed", async ({
  page,
}, info) => {
  await page.goto("/");
  await expect(page.locator(".brand svg.nubbin")).toHaveAttribute(
    "viewBox",
    "0 0 96 96",
  );
  await page.screenshot({ path: info.outputPath("home-nubbin.png") });
  await openHomeSettings(page);
  const gear = page.locator(".home-settings");
  await expect(
    gear.getByRole("heading", { name: "Settings", exact: true }),
  ).toBeVisible();
  await expect(
    gear.getByRole("button", { name: "Offline collections" }),
  ).toBeVisible();
  await page.screenshot({
    path: info.outputPath("settings-rows.png"),
    scale: "css",
  });
  await gear.getByRole("button", { name: "Player preferences" }).click();
  const dialog = preferences(page);
  await expect(dialog.locator(".preference-section summary")).toHaveText([
    "Puzzle setup",
    "Privacy",
    "Look and feel",
    "Table accessibility",
  ]);
  await expect(dialog.locator(".preference-section[open]")).toHaveCount(0);
  await page.screenshot({
    path: info.outputPath("preferences-sections.png"),
    scale: "css",
  });
  await dialog.locator("summary").getByText("Look and feel").click();
  await expect(dialog.locator(".appearance-choice")).toHaveText([
    "Playful",
    "Adventure",
    "Classic",
  ]);
  await expect(dialog.locator(".appearance-swatch:visible")).toHaveCount(3);
  await page.screenshot({
    path: info.outputPath("preferences-look.png"),
    scale: "css",
  });
  await openPreferenceSection(page, "Puzzle setup");
  const open = dialog.locator(".preference-section[open] > summary");
  await expect(open).toHaveText(["Puzzle setup"]);
  await expect(
    dialog.locator('select[name="pinnedMode"], select[name="pieces"]'),
  ).toHaveCount(0);
  await page.screenshot({
    path: info.outputPath("home-puzzle-setup-preferences.png"),
    scale: "css",
  });
  await openPreferenceSection(page, "Table accessibility");
  await expect(open).toHaveText(["Table accessibility"]);
  const homeScale = dialog.getByRole("combobox", { name: "Table text size" });
  await homeScale.scrollIntoViewIfNeeded();
  const homeScaleHeight = (await homeScale.boundingBox())!.height;
  expect(homeScaleHeight).toBeGreaterThanOrEqual(44);
  await page.screenshot({
    path: info.outputPath("home-table-accessibility.png"),
    scale: "css",
  });
  await savePreferences(page);
  await openHomeSettings(page);
  await gear.getByRole("button", { name: "Player preferences" }).click();
  await dialog.locator("summary").getByText("Look and feel").click();
  await expect(
    dialog.getByRole("checkbox", { name: "Show Nubbin" }),
  ).toHaveCount(0);
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await gear.locator("summary").click();
  await startJustPlay(page);
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  const settings = page.getByRole("dialog", { name: "Settings" });
  await settings
    .locator("summary")
    .getByText("Table accessibility", { exact: true })
    .click();
  const puzzleScale = settings.getByRole("combobox", {
    name: "Table text size",
  });
  await puzzleScale.scrollIntoViewIfNeeded();
  await expect(puzzleScale).toBeInViewport();
  expect((await puzzleScale.boundingBox())!.height).toBe(homeScaleHeight);
  await page.screenshot({
    path: info.outputPath("puzzle-table-accessibility.png"),
    scale: "css",
  });
});
