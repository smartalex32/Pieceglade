import { expect, test, type Page } from "@playwright/test";
import { placeSeeded, playSetup, showMore } from "./seeded-helpers";

async function preferences(page: Page) {
  await page.getByRole("button", { name: "Player preferences" }).click();
  return page.getByRole("dialog", { name: "Player preferences" });
}

async function savePreferences(page: Page) {
  const dialog = page.getByRole("dialog", { name: "Player preferences" });
  await dialog.getByRole("button", { name: "Save preferences" }).click();
  await expect(dialog).toHaveCount(0);
}

async function seeded(page: Page, size = 4, title = "Fern Creek") {
  await page.getByRole("button", { name: "Browse all 12 collections" }).click();
  if (title === "Cosmic Cliffs")
    await page
      .getByRole("navigation", { name: "Collections" })
      .getByRole("button", { name: /^Space/ })
      .click();
  await page
    .getByRole("button", { name: `Play ${title}`, exact: true })
    .click();
  if (size !== 4) {
    const dialog = page.getByRole("dialog");
    if (size > 24)
      await dialog.getByText("More options", { exact: true }).click();
    await dialog
      .getByRole("button", { name: new RegExp(`^${size} pieces,`) })
      .click();
  }
  if (size > 24)
    await page.getByRole("button", { name: /^Start puzzle/ }).click();
  else await playSetup(page);
  await expect(
    page.getByRole("button", { name: "Puzzle board", exact: true }),
  ).toBeEnabled();
}

const sound = (page: Page) => page.getByRole("button", { name: "Table sound" });
const cue = (page: Page) => page.locator(".placement-cue");

test("mirrored 200 percent Playroom reflows and places at unchanged board coordinates", async ({
  page,
  browserName,
}, info) => {
  await page.goto("/");
  const dialog = await preferences(page);
  await dialog.getByRole("checkbox", { name: "Mirror table controls" }).check();
  await dialog
    .getByRole("combobox", { name: "Table text size" })
    .selectOption("200");
  await dialog.getByRole("checkbox", { name: "High contrast" }).check();
  await dialog.getByRole("checkbox", { name: "Thick outlines" }).check();
  await savePreferences(page);
  await seeded(page, 6);

  const board = page.getByRole("button", { name: "Puzzle board", exact: true });
  const cut = await board.getAttribute("data-cut");
  const table = page.locator(".table");
  const result = await table.evaluate((root) => {
    const bounds = (selector: string) =>
      root.querySelector(selector)!.getBoundingClientRect();
    const width = window.innerWidth;
    const controls = [...root.querySelectorAll("button, select")].filter(
      (control) => control.getClientRects().length,
    );
    const shelf = [...root.querySelectorAll("[data-piece]")].filter(
      (piece) => piece.getClientRects().length,
    );
    const [first, second] = shelf.map((piece) => piece.getBoundingClientRect());
    return {
      overflow: document.documentElement.scrollWidth > width,
      rightHome: bounds(".home").left > bounds(".current-player").left,
      order: first.left > second.left,
      gap: first.left - second.right,
      type: getComputedStyle(root).fontSize,
      boardBackground: getComputedStyle(root.querySelector(".seeded-board")!)
        .backgroundColor,
      undersized: controls
        .filter((control) => {
          const rect = control.getBoundingClientRect();
          return rect.width < 72 || rect.height < 72;
        })
        .map((control) => control.className),
    };
  });
  expect(result).toMatchObject({
    overflow: false,
    rightHome: true,
    order: true,
    type: "32px",
    boardBackground: "rgb(255, 255, 255)",
    undersized: [],
  });
  expect(result.gap).toBeGreaterThanOrEqual(12);
  // WebKit uses Option-Tab to include buttons in keyboard navigation.
  const tab = browserName === "webkit" ? "Alt+Tab" : "Tab";
  await table.locator("h1").focus();
  await page.keyboard.press(`Shift+${tab}`);
  await expect(
    page.getByRole("button", { name: "Home", exact: true }),
  ).toBeFocused();
  await expect(
    page.getByRole("button", { name: "Home", exact: true }),
  ).toHaveCSS("outline-width", "3px");
  await page.keyboard.press(tab);
  await expect(
    page.getByRole("button", { name: /Switch player, current player Guest/ }),
  ).toBeFocused();
  await page.screenshot({
    path: info.outputPath("mirrored-playroom-200.png"),
    fullPage: true,
    scale: "css",
  });
  const shelfPieces = table.locator(".seeded-shelf [data-piece]:visible");
  await shelfPieces.nth(0).focus();
  await page.keyboard.press(tab);
  await expect(shelfPieces.nth(1)).toBeFocused();
  await placeSeeded(page, 0, 3, 2);
  await expect(cue(page)).toBeVisible();
  await expect(cue(page)).toHaveText("Nice fit! 1 of 6 pieces placed.");
  await expect(board).toHaveAttribute("data-cut", cut!);
});

test("profile access and Guest access survive independent appearance and access edits", async ({
  page,
  context,
}, info) => {
  test.skip(
    info.project.name !== "desktop",
    "Concurrent profile and Guest saves",
  );
  await page.goto("/");
  await (
    await preferences(page)
  )
    .getByRole("checkbox", { name: "Thick outlines" })
    .check();
  await savePreferences(page);

  await page.getByRole("button", { name: "Set up players" }).click();
  await page.getByRole("button", { name: "Add a player" }).click();
  const create = page.getByRole("dialog", { name: "New player" });
  await create.getByRole("textbox", { name: "Name" }).fill("Mia");
  await create.getByRole("button", { name: "Create player" }).click();
  await expect(
    page.getByRole("button", { name: "Switch player, current player Mia" }),
  ).toBeVisible();

  const other = await context.newPage();
  await other.goto("/");
  const stale = await preferences(other);
  const current = await preferences(page);
  await expect(
    current.getByRole("checkbox", { name: "Thick outlines" }),
  ).not.toBeChecked();
  await current
    .getByRole("checkbox", { name: "Mirror table controls" })
    .check();
  await savePreferences(page);
  await stale.getByText("Classic", { exact: true }).click();
  await stale.getByRole("checkbox", { name: "High contrast" }).check();
  await savePreferences(other);

  await page.reload();
  const merged = await preferences(page);
  await expect(
    merged.locator('[name="appearance"][value="classic"]'),
  ).toBeChecked();
  await expect(
    merged.getByRole("checkbox", { name: "Mirror table controls" }),
  ).toBeChecked();
  await expect(
    merged.getByRole("checkbox", { name: "High contrast" }),
  ).toBeChecked();
  await merged.getByRole("button", { name: "Cancel", exact: true }).click();
  await page
    .getByRole("button", { name: "Switch player, current player Mia" })
    .click();
  await page
    .getByRole("button", { name: /Guest Play without a profile/i })
    .click();
  const guest = await preferences(page);
  await expect(
    guest.getByRole("checkbox", { name: "Thick outlines" }),
  ).toBeChecked();
  await expect(
    guest.getByRole("checkbox", { name: "Mirror table controls" }),
  ).not.toBeChecked();
  await expect(
    guest.getByRole("checkbox", { name: "High contrast" }),
  ).not.toBeChecked();
});

test("sound follows the attempt and always has a visible placement cue", async ({
  page,
}, info) => {
  test.skip(
    info.project.name !== "desktop",
    "Local audio playback and snapshot state",
  );
  await page.addInitScript(() => {
    const start = OscillatorNode.prototype.start;
    OscillatorNode.prototype.start = function (when) {
      document.documentElement.dataset.placementTones = String(
        Number(document.documentElement.dataset.placementTones ?? 0) + 1,
      );
      return start.call(this, when);
    };
  });
  await page.goto("/");
  await (
    await preferences(page)
  )
    .getByRole("checkbox", { name: "Play sounds on new tables" })
    .check();
  await savePreferences(page);
  await seeded(page, 6);
  await showMore(page);
  await expect(sound(page)).toHaveAttribute("aria-pressed", "true");
  await placeSeeded(page, 0, 3, 2);
  await expect(cue(page)).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute(
    "data-placement-tones",
    "1",
  );
  await (
    await preferences(page)
  )
    .getByRole("checkbox", { name: "Play sounds on new tables" })
    .uncheck();
  await savePreferences(page);
  await expect(sound(page)).toHaveAttribute("aria-pressed", "true");
  await sound(page).click();
  await expect(sound(page)).toBeEnabled();
  await expect(
    page.getByRole("button", { name: "Undo", exact: true }),
  ).toBeEnabled();
  await page.reload();
  await page.getByRole("button", { name: "Continue Guest table" }).click();
  await showMore(page);
  await expect(sound(page)).toHaveAttribute("aria-pressed", "false");
  await placeSeeded(page, 1, 3, 2);
  await expect(cue(page)).toHaveText("Nice fit! 2 of 6 pieces placed.");
  await expect(page.locator("html")).not.toHaveAttribute(
    "data-placement-tones",
  );
  await (
    await preferences(page)
  )
    .getByRole("checkbox", { name: "Play sounds on new tables" })
    .check();
  await savePreferences(page);
  await expect(sound(page)).toHaveAttribute("aria-pressed", "false");
  await page.getByRole("button", { name: "Home", exact: true }).click();
  await seeded(page, 4, "Cosmic Cliffs");
  await showMore(page);
  await expect(sound(page)).toHaveAttribute("aria-pressed", "true");
});

test("system reduced motion is authoritative and Listen has its own stationary hold with a text fallback", async ({
  page,
}, info) => {
  test.skip(
    info.project.name !== "desktop",
    "Pointer, keyboard and speech service probes",
  );
  await page.addInitScript(() => {
    const speech = window.speechSynthesis;
    speech.getVoices = () => [
      {
        localService: false,
        lang: "en-US",
        name: "remote",
      } as SpeechSynthesisVoice,
      ...(document.documentElement.dataset.hasLocalVoice !== undefined
        ? [
            {
              localService: true,
              lang: "en-GB",
              name: "local",
            } as SpeechSynthesisVoice,
          ]
        : []),
    ];
    Object.defineProperty(window, "SpeechSynthesisUtterance", {
      value: class {},
    });
    speech.speak = (utterance) => {
      document.documentElement.dataset.spoke = utterance.voice?.name;
    };
  });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await seeded(page);
  await expect(page.locator(".table")).toHaveAttribute(
    "data-table-reduced-motion",
    "",
  );
  await showMore(page);
  const listen = page.getByRole("button", { name: "Listen", exact: true });
  const message = page.locator(".listen-message");
  await page
    .getByRole("combobox", { name: "Control to hear" })
    .selectOption("Puzzle board");
  await listen.press("Enter");
  await expect(message).toHaveText("Puzzle board");
  await expect(page.locator("html")).not.toHaveAttribute("data-spoke");
  await page
    .getByRole("combobox", { name: "Control to hear" })
    .selectOption("Work area");
  await listen.click();
  await expect(message).toHaveText("Work area");
  await page
    .getByRole("combobox", { name: "Control to hear" })
    .selectOption("Home");
  await listen.hover();
  await page.mouse.down();
  await expect(message).toHaveText("Home");
  await expect(page.locator(".carrying")).toHaveCount(0);
  await page.mouse.up();
  await page
    .locator("html")
    .evaluate((root) => root.setAttribute("data-has-local-voice", ""));
  await listen.press("Space");
  await expect(page.locator("html")).toHaveAttribute("data-spoke", "local");

  const piece = page.locator("[data-piece]").first();
  await piece.hover();
  await page.mouse.down();
  await expect(piece).toHaveClass(/carrying/);
  await expect(message).toHaveText("Home");
  await page.mouse.up();

  await (
    await preferences(page)
  )
    .getByRole("checkbox", { name: "Reduce motion" })
    .check();
  await savePreferences(page);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await expect(page.locator(".table")).toHaveAttribute(
    "data-table-reduced-motion",
    "",
  );
  await (
    await preferences(page)
  )
    .getByRole("checkbox", { name: "Reduce motion" })
    .uncheck();
  await savePreferences(page);
  await expect(page.locator(".table")).not.toHaveAttribute(
    "data-table-reduced-motion",
  );
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(page.locator(".table")).toHaveAttribute(
    "data-table-reduced-motion",
    "",
  );
});

test("legacy controls mirror without flipping board spaces", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "desktop", "Legacy SVG layout and placement");
  await page.goto("/");
  await page.getByRole("button", { name: "Just play" }).click();
  const dialog = await preferences(page);
  await dialog.getByRole("checkbox", { name: "Mirror table controls" }).check();
  await dialog.getByRole("checkbox", { name: "Thick outlines" }).check();
  await dialog.getByRole("checkbox", { name: "High contrast" }).check();
  await savePreferences(page);
  const left = page.getByRole("button", { name: "Top left space" });
  const right = page.getByRole("button", { name: "Top right space" });
  expect((await left.boundingBox())!.x).toBeLessThan(
    (await right.boundingBox())!.x,
  );
  await expect(page.locator(".guide").first()).toHaveCSS("stroke-width", "4px");
  await expect(page.locator(".guide").first()).toHaveCSS(
    "stroke",
    "rgb(20, 20, 20)",
  );
  await page.getByRole("button", { name: "Top left piece" }).press("Enter");
  await left.press("Enter");
  await expect(cue(page)).toHaveText("Nice fit! 1 of 4 pieces placed.");
});

test("Studio and Workshop retain their target sizes at 200 percent", async ({
  page,
}, info) => {
  test.skip(
    info.project.name !== "desktop",
    "Mode-specific targets at narrow width",
  );
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  const dialog = await preferences(page);
  await dialog
    .getByRole("combobox", { name: "Table text size" })
    .selectOption("200");
  await savePreferences(page);
  for (const { size, mode, target, trayCount, title } of [
    {
      size: 35,
      mode: "Studio",
      target: 56,
      trayCount: 18,
      title: "Fern Creek",
    },
    {
      size: 750,
      mode: "Workshop",
      target: 44,
      trayCount: 8,
      title: "Cosmic Cliffs",
    },
  ]) {
    await seeded(page, size, title);
    await expect(page.locator(".table")).toHaveAttribute(
      "data-table-mode",
      mode,
    );
    const metrics = await page
      .locator(".seeded-shelf-pieces")
      .evaluate((shelf) => ({
        overflow: document.documentElement.scrollWidth > innerWidth,
        gap: getComputedStyle(shelf).gap,
        targets: Array.from(shelf.querySelectorAll("button"), (button) => {
          const { width, height } = button.getBoundingClientRect();
          return Math.min(width, height);
        }),
      }));
    expect(metrics).toMatchObject({ overflow: false, gap: "12px" });
    expect(metrics.targets).toHaveLength(trayCount);
    expect(Math.min(...metrics.targets)).toBeGreaterThanOrEqual(target);
    await expect(
      page.getByRole("button", { name: "Listen", exact: true }),
    ).toHaveCount(0);
    await page.getByRole("button", { name: "Home", exact: true }).click();
  }
});
