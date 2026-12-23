import { answerConfirmation } from "./confirm-helpers";
import { readSaveRecord, seedSaveRecord } from "./save-fixtures";
import { expect, test, type Locator, type Page } from "./layout-test";
import type { TestInfo } from "@playwright/test";
import { chooseSetupSize, playSetup, startJustPlay } from "./seeded-helpers";

// The whole-app audit states (#208–#222) at the iPad landscape heights.
test.beforeEach(({}, info) => {
  test.skip(info.project.name !== "tablet", "iPad landscape geometry checks.");
});

const playerId = "00000000-0000-4000-8000-000000000001";
const button = (page: Page, name: string | RegExp) =>
  page.getByRole("button", { name, exact: typeof name === "string" });
const nav = (page: Page, name: string) =>
  page.getByRole("navigation").getByRole("button", { name, exact: true });
const textSize = (page: Page, size: string) =>
  page.evaluate((size) => {
    document.documentElement.style.fontSize = size;
  }, size);

async function asPlayer(
  page: Page,
  appearance: string,
  details: Record<string, unknown> = {},
) {
  await page.goto("/");
  await expect(button(page, /^Switch player/)).toBeVisible();
  await seedSaveRecord(page, "players", {
    schema: 1,
    active: playerId,
    profiles: [
      {
        id: playerId,
        name: "Mia",
        avatar: "Rabbit",
        look: { appearance },
        ...details,
      },
    ],
  });
  await page.reload();
  await expect(
    button(page, /^Switch player, current player Mia/),
  ).toBeVisible();
}

/** The four-piece starter has a named space for each piece. */
async function placePiece(page: Page, index: number) {
  const position = ["Top left", "Top right", "Bottom left", "Bottom right"];
  await button(page, `${position[index]} piece`).press("Enter");
  await button(page, `${position[index]} space`).press("Enter");
  await expect(
    page.getByRole("status", { name: "Puzzle progress" }),
  ).toHaveText(`${index + 1} of 4 pieces placed`);
}

/** Fully on screen and on top, not merely inside a clipped scroller. */
async function reachable(control: Locator) {
  await expect(control).toBeInViewport({ ratio: 1 });
  expect(
    await control.evaluate((node) => {
      const { left, right, top, bottom } = node.getBoundingClientRect();
      return [top + 2, bottom - 2].every((y) =>
        node.contains(document.elementFromPoint((left + right) / 2, y)),
      );
    }),
  ).toBe(true);
}

const pageFits = (page: Page) =>
  page.evaluate(
    () => document.documentElement.scrollHeight - window.innerHeight,
  );

/** Where everything sits, for the message of a failed fit assertion. */
const layout = (page: Page) =>
  page.evaluate(() => {
    const box = (node: Element) => {
      const { left, top, width, height } = node.getBoundingClientRect();
      const name = `${node.tagName.toLowerCase()}.${node.getAttribute("class") ?? ""}`;
      return `${name} ${getComputedStyle(node).position} ${[left, top, width, height].map(Math.round).join(",")}`;
    };
    const containers = document.querySelectorAll(
      ".seeded-table, .seeded-play-area, .destination.journal, .journal-privacy",
    );
    return [
      `window ${innerWidth}x${innerHeight}, page ${document.documentElement.scrollHeight}`,
      ...Array.from(containers, (node) => {
        const { rowGap, paddingBottom, gridTemplateRows } =
          getComputedStyle(node);
        return [
          `${box(node)} gap ${rowGap} pad ${paddingBottom} rows ${gridTemplateRows}`,
          ...Array.from(node.children, (child) => `  ${box(child)}`),
        ].join("\n");
      }),
      ...Array.from(
        document.querySelectorAll(".seeded-board, .seeded-shelf-pieces button"),
        box,
      ),
    ].join("\n");
  });

async function readCheck(page: Page) {
  const gate = page.locator(".grown-up-dialog");
  await button(page, "Hold for two seconds").press("Space", { delay: 2100 });
  const words = { two: "2", four: "4", seven: "7", nine: "9" };
  const word = (await gate
    .locator("#gate-question strong")
    .textContent()) as keyof typeof words;
  await gate.getByRole("button", { name: words[word], exact: true }).click();
}

for (const [width, height] of [
  [1133, 606],
  [1133, 654],
  [1440, 900],
]) {
  test(`Home fits ${width}×${height} with an earlier save`, async ({
    page,
  }, info) => {
    await page.setViewportSize({ width, height });
    await page.goto("/");
    test.slow();
    await expect(button(page, "Just play")).toBeVisible();
    await page.screenshot({ path: info.outputPath("home-first.png") });
    expect(await pageFits(page)).toBeLessThanOrEqual(0);

    await startJustPlay(page);
    await placePiece(page, 0);
    await button(page, "Home").click();
    await expect(page.locator(".earlier-table")).toBeVisible();
    await page.screenshot({ path: info.outputPath("home-guest.png") });
    expect(await pageFits(page)).toBeLessThanOrEqual(0);

    for (const look of ["playful", "adventure", "classic"]) {
      await asPlayer(page, look, look === "playful" ? { age: "5" } : {});
      await startJustPlayAsPlayer(page);
      await expect(page.locator(".earlier-table")).toBeVisible();
      await page.screenshot({ path: info.outputPath(`home-${look}.png`) });
      expect(await pageFits(page), look).toBeLessThanOrEqual(0);
    }
  });
}

async function startJustPlayAsPlayer(page: Page) {
  const starter = button(page, "Play Dino Valley");
  if (await starter.isVisible()) {
    await starter.click();
    await button(page, "Play 4 pieces").click();
    await placePiece(page, 0);
    await button(page, "Home").click();
  }
  await expect(page.locator(".home-collection-grid")).toBeVisible();
}

test("finished puzzles are viewed, not continued", async ({ page }, info) => {
  await asPlayer(page, "adventure");
  await button(page, "Play Dino Valley").click();
  await button(page, "Play 4 pieces").click();
  for (const piece of [0, 1, 2, 3]) await placePiece(page, piece);
  await page.locator(".finish").getByRole("button", { name: "Home" }).click();
  await expect(button(page, "View finished puzzle")).toBeVisible();
  await expect(button(page, /^Continue/)).toHaveCount(0);
  await page.screenshot({ path: info.outputPath("home-finished.png") });
  // Focus lands on the heading, and a tap's lingering hover cannot ring a tile.
  await expect(page.locator("#app h1")).toBeFocused();
  const hoverOutlines = await page.evaluate(() => {
    const media: string[] = [];
    const walk = (rules: CSSRuleList, condition: string) => {
      for (const rule of rules)
        if (rule instanceof CSSMediaRule)
          walk(rule.cssRules, rule.conditionText);
        else if (
          rule instanceof CSSStyleRule &&
          rule.selectorText.includes(
            ".home-collection-grid .collection-choice:hover",
          ) &&
          // A shorthand holding var() leaves its longhands empty.
          rule.cssText.includes("outline")
        )
          media.push(condition);
    };
    for (const sheet of document.styleSheets) walk(sheet.cssRules, "");
    return media;
  });
  expect(hoverOutlines).toEqual([expect.stringMatching(/hover:\s*hover/)]);
});

for (const height of [606, 654]) {
  test(`More options stays beside Play at ${height}`, async ({
    page,
  }, info) => {
    await page.setViewportSize({ width: 1133, height });
    for (const limit of [undefined, 48]) {
      await asPlayer(page, "playful", {
        age: "5",
        permissions: limit ? { maxPieces: limit } : {},
      });
      await nav(page, "Puzzles").click();
      await page.locator('[data-collection="space"]').click();
      await page.locator(".library button[data-picture]").first().click();
      const dialog = page.locator(".puzzle-setup[open]");
      for (const size of ["100%", "150%"]) {
        await textSize(page, size);
        const name = `size-${limit ?? "open"}-${parseInt(size)}.png`;
        await page.screenshot({ path: info.outputPath(name) });
        for (const choice of await dialog
          .locator(".setup-quick .size-choice")
          .all())
          await reachable(choice);
        await reachable(dialog.locator(".setup-more"));
        await reachable(dialog.locator(".setup-play"));
        await expect(dialog.locator(".setup-art .image-credit")).toBeInViewport(
          { ratio: 1 },
        );
      }
    }
  });

  test(`Parent PIN fits at ${height} after a wrong PIN`, async ({
    page,
  }, info) => {
    await page.setViewportSize({ width: 1133, height });
    await asPlayer(page, "playful");
    await button(page, /^Switch player/).click();
    await button(page, "Grown-ups").click();
    await readCheck(page);
    await page.screenshot({ path: info.outputPath("grown-ups.png") });
    await button(page, "Set PIN").click();
    await page.getByLabel("New four-digit PIN").fill("4926");
    await page.getByLabel("Repeat PIN").fill("4926");
    await button(page, "Save PIN").click();
    await button(page, "Edit Mia").click();
    await page.screenshot({ path: info.outputPath("edit-player.png") });
    await button(page, "Lock and go back").click();
    const gate = page.locator(".grown-up-dialog");
    for (const size of ["100%", "150%"]) {
      await textSize(page, size);
      await button(page, /^Switch player/).click();
      await button(page, "Grown-ups").click();
      await page.getByLabel("Four-digit PIN").fill("0000");
      await button(page, "Continue").click();
      await expect(gate.getByRole("status")).toContainText("didn’t match");
      await page.screenshot({
        path: info.outputPath(`pin-wrong-${parseInt(size)}.png`),
      });
      for (const control of await gate.locator("button, input").all())
        await reachable(control);
      await button(page, "Cancel").click();
    }
  });

  test(`Play permissions keep Save on screen at ${height}`, async ({
    page,
  }, info) => {
    await page.setViewportSize({ width: 1133, height });
    await asPlayer(page, "adventure");
    await page.locator(".home-settings > summary").click();
    await button(page, /^Play permissions/).click();
    await readCheck(page);
    const dialog = page.getByRole("dialog", { name: "Play permissions" });
    await page.screenshot({ path: info.outputPath("permissions.png") });
    await reachable(button(page, "Save permissions"));
    await reachable(button(page, "Cancel"));
    // Switch rows start at the edge, and Safari selects are drawn as one pill.
    await expect(dialog.locator(".puzzle-setting-switch").first()).toHaveCSS(
      "justify-content",
      "flex-start",
    );
    await expect(dialog.locator("select").first()).toHaveCSS(
      "appearance",
      "none",
    );
    for (const control of await dialog
      .locator("button, select, label:has(input)")
      .filter({ visible: true })
      .all())
      expect((await control.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  });
}

test("look names and Make titles stay whole at large text", async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 1133, height: 606 });
  await page.goto("/");
  await button(page, /^Switch player/).click();
  await button(page, "Add a player").click();
  for (const size of ["100%", "150%"]) {
    await textSize(page, size);
    await page.screenshot({
      path: info.outputPath(`new-player-${parseInt(size)}.png`),
    });
    for (const name of await page.locator(".appearance-name").all())
      expect(
        await name.evaluate((node) => {
          const card = node.closest("label")!.getBoundingClientRect();
          const text = document.createRange();
          text.selectNodeContents(node);
          const lines = text.getClientRects();
          return lines.length === 1 && lines[0].right <= card.right + 1;
        }),
      ).toBe(true);
  }
  await button(page, "Cancel").click();
  await button(page, "Close").click();
  await nav(page, "Make").click();
  for (const size of ["100%", "150%", "200%"]) {
    await textSize(page, size);
    await page.screenshot({
      path: info.outputPath(`make-${parseInt(size)}.png`),
    });
    for (const title of await page.locator(".make-source-title").all())
      expect(
        await title.evaluate((node) => {
          const text = document.createRange();
          text.selectNodeContents(node);
          return text.getClientRects().length;
        }),
      ).toBe(1);
  }
});

test("turning buttons use toolbar line icons", async ({ page }, info) => {
  await page.setViewportSize({ width: 1133, height: 606 });
  await page.goto("/");
  await button(page, "Just play").click();
  await button(page, "More options").click();
  await page.getByRole("checkbox", { name: /Turn pieces/ }).check();
  await page.locator('.setup-all [data-grid="2x2"]').click();
  await page.locator(".setup-play").click();
  await page.locator('[data-piece="0"]').click();
  await page.screenshot({ path: info.outputPath("turning.png") });
  for (const name of ["Turn left", "Turn right"]) {
    await expect(button(page, name).locator("svg")).toBeVisible();
    const bounds = (await button(page, name).boundingBox())!;
    expect(Math.min(bounds.width, bounds.height)).toBeGreaterThanOrEqual(44);
  }
});

/** Review evidence at the taller iPad height with large text. */
async function captureLargeText(page: Page, info: TestInfo) {
  await page.setViewportSize({ width: 1133, height: 654 });
  await textSize(page, "150%");
  for (const tab of ["Finishes", "Privacy"]) {
    await page
      .locator(".journal")
      .getByRole("button", { name: tab, exact: true })
      .click();
    await page.screenshot({ path: info.outputPath(`${tab}-654-150.png`) });
  }
  // Privacy may scroll at large text, and its last control stays reachable.
  await button(page, "Delete Journal…").scrollIntoViewIfNeeded();
  await reachable(button(page, "Delete Journal…"));
  await nav(page, "Home").click();
  await page.locator(".home-settings > summary").click();
  await button(page, /^Player preferences/).click();
  await expect(
    page.getByRole("dialog", { name: "Player preferences" }),
  ).toBeVisible();
  await page.screenshot({
    path: info.outputPath("preferences-654-150.png"),
  });
}

/**
 * The board takes the free height, or for four pieces the width that is left
 * between two columns of half-board pieces, with every loose piece on screen.
 */
async function expectFilledTable(page: Page, count: number) {
  const board = page.getByRole("button", { name: "Puzzle board", exact: true });
  const pieces = page.locator(".seeded-shelf-pieces button[data-piece]");
  await expect(board).toBeEnabled();
  await expect(pieces).toHaveCount(count);
  // puzzle-setup.spec.ts holds the minimum widths for each size.
  // Soft, so one bad size does not hide the sizes after it.
  await expect.soft
    .poll(async () => {
      const header = (await page.locator(".puzzle-header").boundingBox())!;
      const { width, height } = page.viewportSize()!;
      const bounds = (await board.boundingBox())!;
      return (
        bounds.height / (height - header.y - header.height) > 0.65 ||
        (count === 4 && bounds.width / width > 0.43)
      );
    })
    .toBe(true);
  expect.soft(await pageFits(page), await layout(page)).toBeLessThanOrEqual(0);
  await reachable(board);
  for (const piece of await pieces.all()) await reachable(piece);
}

async function openSize(
  page: Page,
  collection: string,
  index: number,
  count: number,
) {
  await nav(page, "Puzzles").click();
  // Puzzles reopens the last collection, where another tile would be saved art.
  const all = button(page, "All collections");
  const tile = page.locator(`[data-collection="${collection}"]`);
  await expect(all.or(tile).first()).toBeVisible();
  if (await all.isVisible()) await all.click();
  await tile.click();
  await page.locator(".library button[data-picture]").nth(index).click();
  await chooseSetupSize(page, count);
  await playSetup(page);
}

for (const height of [606, 654]) {
  test(`small boards fill ${height} at normal and 150% table text`, async ({
    page,
  }, info) => {
    test.slow();
    await page.setViewportSize({ width: 1133, height });
    await page.goto("/");
    const check = async (count: number, scale: number, name = "board") => {
      await expect(
        page.locator(".seeded-table[data-table-scaled]"),
      ).toHaveCount(scale > 100 ? 1 : 0);
      await expect(
        page.locator(".seeded-shelf-pieces button[data-piece]"),
      ).toHaveCount(count);
      await expect(
        page.getByRole("button", { name: "Puzzle board", exact: true }),
      ).toBeEnabled();
      // Taken first, so a failed size still leaves its picture.
      await page.screenshot({
        path: info.outputPath(`${name}-${count}-${scale}.png`),
      });
      await expectFilledTable(page, count);
    };
    for (const [index, count] of [12, 6, 4].entries()) {
      if (index) await button(page, "Home").click();
      await openSize(page, "space", index, count);
      await check(count, 100);
    }

    // Enlarging the text on an open table, without changing size.
    await button(page, "Settings").click();
    const settings = page.getByRole("dialog", { name: "Settings" });
    await settings
      .locator("summary")
      .filter({ hasText: /^Table accessibility$/ })
      .click();
    await settings.getByLabel("Table text size").selectOption("150");
    await settings.getByRole("button", { name: "Done" }).click();
    await expect(page.locator(".seeded-table")).toHaveAttribute(
      "data-table-scaled",
      "",
    );
    await check(4, 150, "enlarged");

    // Switching size with the larger text already on.
    for (const [index, count] of [12, 6, 4].entries()) {
      await button(page, "Home").click();
      await openSize(page, "dinosaurs", index + 1, count);
      await check(count, 150);
    }
  });
}

for (const look of ["playful", "adventure", "classic"]) {
  test(`Journal and awards in ${look}`, async ({ page }, info) => {
    test.slow();
    await page.setViewportSize({ width: 1133, height: 606 });
    await asPlayer(page, look);
    await button(page, "Play Dino Valley").click();
    await button(page, "Play 4 pieces").click();
    for (const piece of [0, 1, 2, 3]) await placePiece(page, piece);
    await page.locator(".finish").getByRole("button", { name: "Home" }).click();
    await nav(
      page,
      look === "playful"
        ? "Stickers"
        : look === "adventure"
          ? "Badges"
          : "Profile",
    ).click();
    await expect(page.locator(".album-slot").first()).toBeVisible();
    await page.screenshot({ path: info.outputPath("awards.png") });

    await nav(page, "Journal").click();
    const journal = page.locator(".journal");
    await page.screenshot({ path: info.outputPath("overview.png") });
    await journal
      .getByRole("button", { name: "Finishes", exact: true })
      .click();
    await page.screenshot({ path: info.outputPath("Finishes.png") });
    // One row of filters, each a full touch target.
    const rows = new Set<number>();
    for (const control of await journal.locator(".journal-filters > *").all()) {
      const bounds = (await control.boundingBox())!;
      expect(bounds.height).toBeGreaterThanOrEqual(44);
      rows.add(Math.round(bounds.y + bounds.height / 2));
    }
    expect(rows.size).toBe(1);
    // The text stops short of the drawn arrow.
    for (const select of await journal.locator(".journal-select select").all())
      await expect(select).toHaveCSS("padding-right", "34px");
    await journal.locator(".journal-table .journal-picture").first().click();
    await page.screenshot({ path: info.outputPath("record.png") });
    await button(page, "Close").click();
    await button(page, "Gallery").click();
    await page.screenshot({ path: info.outputPath("gallery.png") });
    await journal.locator("[data-view]").first().click();
    await page.screenshot({ path: info.outputPath("artwork.png") });
    await reachable(button(page, /^Replay at/));
    await reachable(page.getByRole("link", { name: "Save image" }));
    // The biggest size scrolls into reach while both actions stay put.
    await page.locator(".journal-size").last().click();
    await reachable(button(page, "Replay at 4,015"));
    await reachable(page.getByRole("link", { name: "Save image" }));
    await button(page, "Attempt details").click();
    await expect(
      page.getByRole("dialog", { name: "Dino Valley" }),
    ).toBeVisible();
    await button(page, "Close").click();
    await button(page, "Back to gallery").click();

    // No age chosen, so Privacy needs a grown-up.
    await journal.getByRole("button", { name: "Privacy", exact: true }).click();
    await readCheck(page);
    await expect(journal.locator(".privacy-stored")).toContainText(
      "Time and activity",
    );
    for (const height of [654, 606]) {
      await page.setViewportSize({ width: 1133, height });
      await page.screenshot({
        path: info.outputPath(`privacy-${height}.png`),
      });
      expect
        .soft(await pageFits(page), await layout(page))
        .toBeLessThanOrEqual(0);
      await reachable(button(page, "Delete Journal…"));
    }
    const tracking = journal.getByRole("switch", { name: /Time tracking/ });
    await tracking.uncheck();
    await expect(tracking).not.toBeChecked();
    await expect(tracking).toBeFocused();
    await page.reload();
    await nav(page, "Journal").click();
    await journal.getByRole("button", { name: "Privacy", exact: true }).click();
    await readCheck(page);
    await expect(tracking).not.toBeChecked();
    if (look === "playful") await captureLargeText(page, info);
    if (look !== "classic") return;
    // Erasing re-renders the Journal; the player stays on Privacy with focus.
    await button(page, "Delete time and activity").click();
    await readCheck(page);
    await answerConfirmation(page, "Delete time and activity");
    await expect(page.locator(".storage-panel")).toContainText(
      "Time and activity deleted for Mia.",
    );
    await button(page, "Lock and go back").click();
    const privacyTab = journal.getByRole("button", {
      name: "Privacy",
      exact: true,
    });
    await expect(privacyTab).toHaveAttribute("aria-current", /.+/);
    await expect(privacyTab).toBeFocused();
    await button(page, "Delete Journal…").click();
    await readCheck(page);
    await expect(
      page.getByRole("dialog", { name: "Delete the Journal for Mia?" }),
    ).toBeVisible();
  });
}

test("Privacy waits for a grown-up under the teen age band", async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 1133, height: 606 });
  await asPlayer(page, "playful", { age: "8–12" });
  await nav(page, "Journal").click();
  const journal = page.locator(".journal");
  const privacy = journal.getByRole("button", { name: "Privacy", exact: true });
  const content = journal.locator(".journal-privacy");

  await privacy.click();
  const gate = page.locator(".grown-up-dialog");
  await expect(gate).toBeVisible();
  await expect(content).toHaveCount(0);
  await expect(button(page, "Hold for two seconds")).toBeVisible();
  for (const height of [654, 606]) {
    await page.setViewportSize({ width: 1133, height });
    await page.screenshot({ path: info.outputPath(`gate-${height}.png`) });
  }
  await gate.getByRole("button", { name: "Cancel" }).click();
  await expect(content).toHaveCount(0);
  await expect(privacy).toBeFocused();
  await expect(privacy).not.toHaveAttribute("aria-current", /.+/);

  await privacy.click();
  await readCheck(page);
  await expect(content).toContainText("Stored for Mia");
  await expect(privacy).toHaveAttribute("aria-current", "page");
  // The main controls fit, and a switch redraws without asking again.
  await reachable(journal.getByRole("switch", { name: /Time tracking/ }));
  await reachable(journal.getByRole("switch", { name: /Performance/ }));
  await reachable(button(page, "Delete time and activity"));
  await reachable(button(page, "Delete Journal…"));
  await page.screenshot({ path: info.outputPath("privacy-606.png") });
  expect.soft(await pageFits(page), await layout(page)).toBeLessThanOrEqual(0);
  await journal.getByRole("switch", { name: /Time tracking/ }).uncheck();
  await expect(
    journal.getByRole("switch", { name: /Time tracking/ }),
  ).toBeFocused();
  await expect(gate).toHaveCount(0);

  // Leaving the Journal ends the check.
  await nav(page, "Home").click();
  await nav(page, "Journal").click();
  await privacy.click();
  await expect(gate).toBeVisible();
  await expect(content).toHaveCount(0);
});

for (const age of ["Teen", "Grown-up"])
  test(`${age} opens Privacy directly`, async ({ page }) => {
    await asPlayer(page, "playful", { age });
    await nav(page, "Journal").click();
    await button(page, "Privacy").click();
    await expect(page.locator(".journal-privacy")).toBeVisible();
    await expect(page.locator(".grown-up-dialog")).toHaveCount(0);
  });

/** The age stored for Mia. */
const savedAge = async (page: Page) =>
  (await readSaveRecord<{ profiles: { age?: string }[] }>(page, "players"))
    .profiles[0].age;

for (const [from, to] of [
  ["8–12", "Teen"],
  [undefined, "Grown-up"],
])
  test(`a grown-up checks a change from ${from ?? "no age"} to ${to}`, async ({
    page,
  }) => {
    await asPlayer(page, "playful", from ? { age: from } : {});
    await nav(page, "Journal").click();
    await page.locator(".home-settings > summary").click();
    await button(page, /^Player preferences/).click();
    const preferences = page.getByRole("dialog", {
      name: "Player preferences",
    });
    await preferences.getByText(to!, { exact: true }).click();
    const save = preferences.getByRole("button", { name: "Save preferences" });
    const gate = page.locator(".grown-up-dialog");

    await save.click();
    await gate.getByRole("button", { name: "Cancel" }).click();
    await expect(preferences).toContainText("Nothing was saved.");
    expect(await savedAge(page)).toBe(from);

    await save.click();
    await expect(gate).toBeVisible();
    expect(await savedAge(page)).toBe(from);
    await readCheck(page);
    await expect(preferences).toBeHidden();
    expect(await savedAge(page)).toBe(to);
    await button(page, "Privacy").click();
    await expect(page.locator(".journal-privacy")).toBeVisible();
    await expect(gate).toHaveCount(0);
  });

test("keeping Guest as a teen needs a grown-up", async ({ page }) => {
  await page.goto("/");
  await startJustPlay(page);
  await placePiece(page, 0);
  await button(page, "Home").click();
  await page.locator(".home-settings > summary").click();
  await button(page, "Keep Guest as a profile").click();
  const picker = page.locator(".player-dialog");
  await picker.locator("#player-name").fill("Rosie");
  await picker.getByText("Teen", { exact: true }).click();
  await button(page, "Keep Guest table").click();
  const gate = page.locator(".grown-up-dialog");
  await gate.getByRole("button", { name: "Cancel" }).click();
  await expect(picker).toContainText("Nothing was saved.");
  await button(page, "Keep Guest table").click();
  await readCheck(page);
  await expect(
    button(page, /^Switch player, current player Rosie/),
  ).toBeVisible();
});

test("long player names stay inside the shared header", async ({
  page,
}, info) => {
  const name = "Bartholomew Maximilian Featherstonehaugh";
  await page.setViewportSize({ width: 1133, height: 606 });
  await page.goto("/");
  await expect(button(page, /^Switch player/)).toBeVisible();
  await seedSaveRecord(page, "players", {
    schema: 1,
    active: playerId,
    profiles: [
      { id: playerId, name, avatar: "Rabbit", look: { appearance: "playful" } },
    ],
  });
  await page.reload();
  for (const size of ["100%", "150%"])
    for (const place of ["Home", "Puzzles", "Make", "Stickers", "Journal"]) {
      await textSize(page, "100%");
      await nav(page, place).click();
      await textSize(page, size);
      const player = button(page, `Switch player, current player ${name}`);
      await reachable(player);
      await reachable(page.locator(".home-settings > summary"));
      expect(
        await player
          .locator(".player-switch-label")
          .evaluate((label) => label.scrollWidth > label.clientWidth),
      ).toBe(true);
      await page.screenshot({
        path: info.outputPath(`long-name-${place}-${parseInt(size)}.png`),
      });
    }
});
