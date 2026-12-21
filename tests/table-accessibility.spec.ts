import { expandPreferenceFields, openHomeSettings } from "./home-settings";
import { expect, test, type Page } from "@playwright/test";
import {
  chooseSetupSize,
  hideMore,
  placeSeeded,
  playSetup,
  showMore,
} from "./seeded-helpers";

async function preferences(page: Page, scene: "home" | "table" = "home") {
  if (scene === "home") await openHomeSettings(page);
  await page
    .locator(scene === "home" ? ".home-settings" : ".table")
    .getByRole("button", { name: "Player preferences", exact: true })
    .click();
  await expandPreferenceFields(page);
  return page.getByRole("dialog", { name: "Player preferences" });
}

async function savePreferences(page: Page) {
  const dialog = page.getByRole("dialog", { name: "Player preferences" });
  await dialog.getByRole("button", { name: "Save preferences" }).click();
  await expect(dialog).toHaveCount(0);
}

async function seeded(page: Page, size = 4, title = "Fern Creek") {
  await page.getByRole("button", { name: "See all 12 collections" }).click();
  await page
    .getByRole("navigation", { name: "Collections" })
    .getByRole("button", {
      name: title === "Cosmic Cliffs" ? /^Space/ : /^Dinosaurs/,
    })
    .click();
  await page
    .getByRole("button", { name: `Play ${title}`, exact: true })
    .click();
  if (size !== 4) await chooseSetupSize(page, size);
  await playSetup(page);
  await expect(
    page.getByRole("button", { name: "Puzzle board", exact: true }),
  ).toBeEnabled();
}

async function leaveForPreferences(page: Page) {
  await page
    .locator(".table")
    .getByRole("button", { name: "Home", exact: true })
    .click();
  return preferences(page);
}

async function resumeGuest(page: Page) {
  await page.getByRole("button", { name: "Continue Guest table" }).click();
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
  await showMore(page);
  const scanLauncher = page.getByRole("button", { name: "Scan pieces" });
  await scanLauncher.press("Enter");
  const scan = page.getByRole("dialog", { name: "Scan pieces" });
  await scan.getByRole("button", { name: /^Tray/ }).press("Enter");
  await scan.getByRole("button", { name: /^All pieces/ }).press("Enter");
  await scan.getByRole("button", { name: /^Piece 1,/ }).press("Enter");
  await expect(
    scan.getByRole("button", { name: "Select piece" }),
  ).toBeVisible();
  await expect(
    scan.getByRole("button", { name: "Turn piece right" }),
  ).toBeHidden();
  await page.screenshot({
    path: info.outputPath("switch-control-playroom-200.png"),
    scale: "css",
  });
  const cancelScan = scan.getByRole("button", { name: "Cancel" });
  await cancelScan.scrollIntoViewIfNeeded();
  await expect(cancelScan).toBeInViewport();
  await page.screenshot({
    path: info.outputPath("switch-control-playroom-200-cancel.png"),
    scale: "css",
  });
  await cancelScan.press("Enter");
  await expect(scanLauncher).toBeFocused();
  const explore = page.getByText("Explore and place by cell", { exact: true });
  await explore.click();
  const cellForm = page.getByRole("form", { name: "Place by cell" });
  await cellForm
    .getByRole("combobox", { name: "Piece", exact: true })
    .selectOption("0");
  await cellForm
    .getByRole("combobox", { name: "Row", exact: true })
    .selectOption("1");
  await cellForm
    .getByRole("combobox", { name: "Column", exact: true })
    .selectOption("1");
  const placeCell = cellForm.getByRole("button", {
    name: "Place at this cell",
  });
  await cellForm.getByRole("combobox", { name: "Column", exact: true }).focus();
  await page.keyboard.press(tab);
  await expect(placeCell).toBeFocused();
  await expect(placeCell).toHaveCSS("outline-width", "3px");
  await expect(placeCell).toHaveCSS("outline-offset", "3px");
  await expect(explore).toHaveCSS("font-size", "36px");
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: info.outputPath("voiceover-mirrored-contrast-200.png"),
    fullPage: true,
    scale: "css",
  });
  await explore.click();
  await hideMore(page);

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
  await expect(
    page.getByRole("button", {
      name: "Switch player, current player Guest",
      exact: true,
    }),
  ).toBeVisible();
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
  await hideMore(page);
  await placeSeeded(page, 0, 3, 2);
  await expect(cue(page)).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute(
    "data-placement-tones",
    "1",
  );
  await (
    await leaveForPreferences(page)
  )
    .getByRole("checkbox", { name: "Play sounds on new tables" })
    .uncheck();
  await savePreferences(page);
  await resumeGuest(page);
  await showMore(page);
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
  await hideMore(page);
  await placeSeeded(page, 1, 3, 2);
  await expect(cue(page)).toHaveText("Nice fit! 2 of 6 pieces placed.");
  await expect(page.locator("html")).not.toHaveAttribute(
    "data-placement-tones",
  );
  await (
    await leaveForPreferences(page)
  )
    .getByRole("checkbox", { name: "Play sounds on new tables" })
    .check();
  await savePreferences(page);
  await resumeGuest(page);
  await showMore(page);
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
  await expect(
    page
      .getByRole("combobox", { name: "Control to hear" })
      .getByRole("option", { name: "Work area" }),
  ).toHaveCount(0);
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

  await hideMore(page);
  const piece = page.locator("[data-piece]").first();
  await piece.hover();
  await page.mouse.down();
  await expect(piece).toHaveClass(/carrying/);
  await expect(message).toHaveText("Home");
  await page.mouse.up();
  await (
    await leaveForPreferences(page)
  )
    .getByRole("checkbox", { name: "Reduce motion" })
    .check();
  await savePreferences(page);
  await resumeGuest(page);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await expect(page.locator(".table")).toHaveAttribute(
    "data-table-reduced-motion",
    "",
  );
  await (
    await leaveForPreferences(page)
  )
    .getByRole("checkbox", { name: "Reduce motion" })
    .uncheck();
  await savePreferences(page);
  await resumeGuest(page);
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
  const dialog = await preferences(page);
  await dialog.getByRole("checkbox", { name: "Mirror table controls" }).check();
  await dialog.getByRole("checkbox", { name: "Thick outlines" }).check();
  await dialog.getByRole("checkbox", { name: "High contrast" }).check();
  await savePreferences(page);
  await page.getByRole("button", { name: "Just play" }).click();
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

test("place a real 24-piece puzzle using named cells and hear the outcomes", async ({
  page,
}, info) => {
  await page.goto("/");
  await seeded(page, 24);
  await expect(page.getByRole("region", { name: "Toolbar" })).toBeVisible();
  await expect(
    page.getByRole("region", { name: "Board", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("region", { name: "Loose pieces" }),
  ).toBeVisible();
  await showMore(page);
  await page.getByText("Explore and place by cell", { exact: true }).click();
  const form = page.getByRole("form", { name: "Place by cell" });
  const piece = form.getByRole("combobox", { name: "Piece", exact: true });
  const row = form.getByRole("combobox", { name: "Row", exact: true });
  const column = form.getByRole("combobox", { name: "Column", exact: true });
  const place = form.getByRole("button", { name: "Place at this cell" });
  const capture = async (state: string) => {
    await form.scrollIntoViewIfNeeded();
    await page.screenshot({
      path: info.outputPath(`voiceover-${state}.png`),
      scale: "css",
    });
  };
  const choose = async (id: number) => {
    await piece.selectOption(String(id));
    await row.selectOption(String(Math.floor(id / 6) + 1));
    await column.selectOption(String((id % 6) + 1));
  };

  const pieceDetails = form.locator("#cell-piece-details");
  const boardDetails = form.locator("#cell-board-details");
  const outcome = form.locator(".cell-outcome");
  const announcement = form.getByRole("status");
  await choose(0);
  await expect(pieceDetails).toContainText(
    /corner piece, flat top and left.*In the tray/,
  );
  await expect(boardDetails).toContainText(
    /^Row 1, column 1: empty.*Right: empty/,
  );
  await capture("explore");

  // Return a staged piece through the same journalled move that other controls use.
  await page.getByRole("button", { name: "Work area", exact: true }).click();
  const tile = page.locator(".seeded-shelf [data-piece]:visible").first();
  const staged = Number(await tile.getAttribute("data-piece"));
  await choose(staged);
  await tile.press("Enter");
  const surface = page.getByRole("button", { name: "Work surface" });
  await surface.press("Enter");
  await expect(pieceDetails).toContainText("On the table");
  const wrongColumn = (((staged % 6) + 1) % 6) + 1;
  await column.selectOption(String(wrongColumn));
  await place.click();
  await expect(announcement).toHaveText(
    `It doesn’t fit at row ${Math.floor(staged / 6) + 1}, column ${wrongColumn}. Back in the tray.`,
  );
  await expect(pieceDetails).toContainText("In the tray");
  await capture("wrong-cell");

  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(pieceDetails).toContainText("On the table");
  await expect(outcome).toBeEmpty();

  for (let id = 0; id < 24; id++) {
    await choose(id);
    await place.click();
    if (id === 23) break;
    await expect(outcome).toContainText(
      `${id + 1} of 24 pieces placed. ${23 - id} remaining.`,
    );
    if (id === 1) {
      await expect(boardDetails).toContainText(
        /Row 1, column 2: placed.*Left: placed, [^.]+/,
      );
      await capture("placed-and-neighbours");
    }
  }
  await expect(
    page.getByRole("status", { name: "Puzzle progress" }),
  ).toHaveText("Placed at row 4, column 6. All 24 pieces placed.");
  await expect(page.getByText(/Fern Creek · all 24 pieces/)).toBeVisible();
});
