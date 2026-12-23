import {
  answerConfirmation,
  captureConfirmation,
  confirmation,
} from "./confirm-helpers";
import { startJustPlay } from "./seeded-helpers";
import { saveRecords, seedSaveRecord } from "./save-fixtures";
import { playersKey } from "../src/save-keys";
import { openHomeSettings } from "./home-settings";
import { expect, test, type Locator, type Page } from "./layout-test";
import type { Profile } from "../src/guest-save";

const picker = (page: Page) => page.getByRole("dialog");
const switchButton = (page: Page) =>
  page.getByRole("button", { name: /^Switch player/ });

async function newPlayer(page: Page) {
  await expect(picker(page)).toBeHidden();
  await switchButton(page).click();
  await picker(page).getByRole("button", { name: "Add a player" }).click();
}

async function namePlayer(page: Page, name: string, submit = "Create player") {
  await picker(page).getByRole("textbox", { name: "Name" }).fill(name);
  await picker(page).getByRole("button", { name: submit }).click();
}

async function switchTo(page: Page, name: string) {
  await switchButton(page).click();
  await picker(page)
    .getByRole("button", { name: new RegExp(`^${name}\\b`) })
    .click();
  await expect(switchButton(page)).toHaveAccessibleName(
    `Switch player, current player ${name}`,
  );
}

async function place(page: Page, piece: string, count: number) {
  await page.getByRole("button", { name: `${piece} piece` }).click();
  await page.getByRole("button", { name: `${piece} space` }).click();
  await progress(page, count);
}

async function progress(page: Page, count: number) {
  await expect(
    page.getByRole("status", { name: "Puzzle progress" }),
  ).toHaveText(`${count} of 4 pieces placed`);
}

const pickerProfiles = [
  { name: "Aleksandra Marianna Wiśniewska-Kowalczyk", avatar: "Dinosaur" },
  { name: "Christopher Alexander Montgomery III", avatar: "Rocket" },
  { name: "Ame\u0301lie", avatar: "Rabbit" },
  { name: "👩🏽‍💻 Priya", avatar: "Fox" },
  { name: "王秀英", avatar: "Turtle" },
  { name: "نور الهدى عبد الرحمن", avatar: "Butterfly" },
  { name: "Đặng Thị Ngọc Hân", avatar: "Dinosaur" },
  { name: "J", avatar: "Rabbit" },
] satisfies Omit<Profile, "id">[];

async function openFullRoster(page: Page, textSize = "100%") {
  await page.goto("/");
  await expect(switchButton(page)).toHaveAccessibleName(
    "Switch player, current player Guest",
  );
  await seedSaveRecord(page, playersKey, {
    schema: 1,
    profiles: pickerProfiles.map((profile, index) => ({
      ...profile,
      id: `picker-player-${index}`,
    })),
    active: "picker-player-0",
  });
  await page.reload();
  await page.evaluate((size) => {
    document.documentElement.style.fontSize = size;
  }, textSize);
  await switchButton(page).press("Enter");
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
}

function nameGeometry(card: Locator) {
  return card.locator("strong").evaluate((node) => {
    const cardBounds = node.parentElement!.getBoundingClientRect();
    const text = node.firstChild!;
    const range = document.createRange();
    range.selectNodeContents(node);
    const lines = Array.from(range.getClientRects());
    const fits =
      lines.length > 0 &&
      lines.every(
        (line) =>
          line.left >= cardBounds.left &&
          line.right <= cardBounds.right &&
          line.top >= cardBounds.top &&
          line.bottom <= cardBounds.bottom,
      );
    range.setStart(text, 0);
    range.setEnd(text, node.textContent!.split(" ")[0].length);
    return { fits, firstWordLines: range.getClientRects().length };
  });
}

test("full roster opens beneath the selector and keeps visible keyboard focus", async ({
  page,
}, testInfo) => {
  await openFullRoster(page);
  const cards = picker(page).locator(".player-card");
  await expect(cards).toHaveCount(9);
  const first = cards.nth(0);
  const second = cards.nth(1);
  await expect(first).toHaveAttribute("aria-current", "true");
  await expect(first).toBeFocused();
  expect(
    await cards.evaluateAll((nodes) =>
      nodes.every(
        (node, index) =>
          node.scrollHeight <= node.clientHeight &&
          (index === 0 ||
            node.getBoundingClientRect().top >=
              nodes[index - 1].getBoundingClientRect().bottom),
      ),
    ),
  ).toBe(true);
  const menu = picker(page);
  const position = (await menu.boundingBox())!;
  const opener = (await switchButton(page).boundingBox())!;
  expect(position.y).toBeGreaterThanOrEqual(opener.y + opener.height);
  // On narrow screens the menu also covers the gear slot beside the opener.
  const overhang = page.viewportSize()!.width <= 640 ? 60 : 0;
  expect(position.x + position.width).toBeCloseTo(
    opener.x + opener.width + overhang,
    0,
  );
  expect(await menu.evaluate((node) => node.matches(":modal"))).toBe(false);
  for (const card of [first, second]) {
    expect((await nameGeometry(card)).firstWordLines).toBe(1);
  }
  await page.keyboard.press("ArrowDown");
  await expect(second).toBeFocused();
  await expect(second).toHaveCSS("outline-style", "solid");
  await page.screenshot({ path: testInfo.outputPath("picker-regular.png") });
});

test("full roster reflows long names and keeps every player reachable at 200% text", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "320px Chromium reproduction");
  await page.setViewportSize({ width: 320, height: 720 });
  await openFullRoster(page, "200%");
  const dialog = picker(page);
  const cards = dialog.locator(".player-card");
  const names = [...pickerProfiles.map(({ name }) => name), "Guest"];
  expect(names[0]).toHaveLength(40);
  await expect(cards.locator("strong")).toHaveText(names);
  await expect(cards.first()).toHaveAttribute("aria-current", "true");
  expect(await dialog.evaluate((node) => node.scrollWidth)).toBe(
    await dialog.evaluate((node) => node.clientWidth),
  );
  await page.screenshot({ path: testInfo.outputPath("picker-320-200.png") });

  for (const [index, name] of names.entries()) {
    const card = cards.nth(index);
    if (index > 0) await page.keyboard.press("Tab");
    await expect(card).toBeFocused();
    await expect(card).toBeInViewport({ ratio: 0.99 });
    const geometry = await nameGeometry(card);
    expect(geometry.fits, name).toBe(true);
    if (index < 2) expect(geometry.firstWordLines, name).toBe(1);
    if (index === 1) {
      await page.screenshot({
        path: testInfo.outputPath("picker-320-200-second-player.png"),
      });
    }
  }

  await expect(
    dialog.getByRole("button", { name: "Add a player" }),
  ).toBeDisabled();
  for (const name of ["Grown-ups", "Close"]) {
    await page.keyboard.press("Tab");
    const action = dialog.getByRole("button", { name, exact: true });
    await expect(action).toBeFocused();
    await expect(action).toBeInViewport({ ratio: 0.99 });
  }
  await page.screenshot({
    path: testInfo.outputPath("picker-320-200-actions.png"),
  });
  await page.keyboard.press("Enter");
  await expect(dialog).toBeHidden();
  await expect(switchButton(page)).toBeFocused();
});

for (const height of [606, 654]) {
  test(`full roster stays visible to the keyboard at 1133x${height} and 150% text`, async ({
    page,
  }, testInfo) => {
    test.skip(
      !["desktop", "tablet"].includes(testInfo.project.name),
      "iPad Safari sizes",
    );
    await page.setViewportSize({ width: 1133, height });
    await openFullRoster(page, "150%");
    const cards = picker(page).locator(".player-card");
    await expect(cards).toHaveCount(9);
    for (let index = 0; index < 9; index++) {
      // WebKit needs Option+Tab to move between buttons.
      const webkit = testInfo.project.name === "tablet";
      if (index) await page.keyboard.press(webkit ? "Alt+Tab" : "Tab");
      await expect(cards.nth(index)).toBeFocused();
      await expect(cards.nth(index)).toBeInViewport({ ratio: 0.99 });
      if (!index)
        await page.screenshot({
          path: testInfo.outputPath(`picker-${height}-150.png`),
        });
    }
  });
}

test("shared player menu stays at the right and only the current page looks selected", async ({
  page,
  hasTouch,
}, info) => {
  await page.goto("/");
  const nav = page.getByRole("navigation", { name: "Main navigation" });
  const positions: number[] = [];
  async function checkMenu(header: Locator, screenshot: string) {
    const opener = header.locator(".player-switch");
    await expect(opener).toHaveCSS("border-radius", "999px");
    const headerBox = (await header.boundingBox())!;
    const openerBox = (await opener.boundingBox())!;
    // Home's gear sits in the trailing slot the other pages keep free.
    expect(openerBox.x + openerBox.width).toBeCloseTo(
      headerBox.x + headerBox.width - 60,
      0,
    );
    positions.push(openerBox.y);
    if (hasTouch) await opener.tap();
    else await opener.click();
    const menu = page.getByRole("dialog", { name: "Who’s playing?" });
    await expect(menu).toBeVisible();
    await expect(opener).toHaveAttribute("aria-expanded", "true");
    await expect(opener).toHaveCSS("background-color", "rgb(255, 255, 255)");
    const menuBox = (await menu.boundingBox())!;
    const openOpener = (await opener.boundingBox())!;
    expect(menuBox.y - openOpener.y - openOpener.height).toBeCloseTo(8, 0);
    expect(
      await menu.evaluate((element) => {
        const rect = element.getBoundingClientRect();
        return element.contains(
          document.elementFromPoint(
            rect.x + rect.width / 2,
            Math.min(rect.bottom - 8, innerHeight - 8),
          ),
        );
      }),
    ).toBe(true);
    expect(await menu.evaluate((element) => element.matches(":modal"))).toBe(
      false,
    );
    await page.screenshot({ path: info.outputPath(screenshot), scale: "css" });
    await header.locator("h1, .brand").first().click();
    await expect(menu).toBeHidden();
    await expect(opener).toHaveAttribute("aria-expanded", "false");
  }

  for (const [name, headerSelector, screenshot] of [
    ["Home", ".home-attempt-header", "player-menu-home.png"],
    ["Puzzles", ".library-controls", "player-menu-pictures.png"],
    ["Make", ".destination-header", "player-menu-make.png"],
    ["Stickers", ".destination-header", "player-menu-stickers.png"],
    ["Journal", ".destination-header", "player-menu-journal.png"],
  ] as const) {
    const active = nav.getByRole("button", { name, exact: true });
    if (name !== "Home") await active.click();
    await expect(active).toHaveAttribute("aria-current", "page");
    await expect(nav.locator('[aria-current="page"]')).toHaveCount(1);
    await expect(nav.locator("img")).toHaveCount(0);
    const inactive = nav.getByRole("button", {
      name: name === "Puzzles" ? "Make" : "Puzzles",
      exact: true,
    });
    if (!hasTouch) await inactive.hover();
    await expect(inactive).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");

    await checkMenu(page.locator(headerSelector), screenshot);
  }
  // Phone titles take their own line, so wrapped rows still match.
  for (const y of positions) expect(y).toBeCloseTo(positions[0], 0);
  await seedSaveRecord(page, playersKey, {
    schema: 1,
    profiles: [],
    active: null,
    guestLook: { appearance: "adventure" },
  });
  await page.goto("/");
  await nav.getByRole("button", { name: "Puzzles", exact: true }).click();
  await expect(
    nav.getByRole("button", { name: "Puzzles", exact: true }),
  ).toHaveAttribute("aria-current", "page");
  await expect(
    nav.getByRole("button", { name: "Create", exact: true }),
  ).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await checkMenu(
    page.locator(".library-controls"),
    "player-menu-adventure.png",
  );
});

test("players switch from Home and reopen their own saved pieces", async ({
  page,
  context,
}) => {
  await page.goto("/");
  await startJustPlay(page);
  await place(page, "Top left", 1);
  await expect(switchButton(page)).toHaveCount(0);
  await page.getByRole("button", { name: "Home", exact: true }).click();
  await newPlayer(page);
  await picker(page).getByRole("radio", { name: "Fox" }).press("Space");
  await expect(picker(page).getByRole("radio", { name: "Fox" })).toBeChecked();
  await picker(page).getByRole("radio", { name: "6–7" }).press("Space");
  await namePlayer(page, "Mia");
  await page.getByRole("button", { name: "Play Dino Valley" }).click();
  await page
    .getByRole("button", { name: "Play 4 pieces", exact: true })
    .click();
  await progress(page, 0);
  await place(page, "Bottom right", 1);

  await page.getByRole("button", { name: "Home", exact: true }).click();
  await switchTo(page, "Guest");
  await page.getByRole("button", { name: "Continue Guest table" }).click();
  await expect(
    page.getByRole("button", { name: "Top left space" }),
  ).toBeDisabled();
  await expect(
    page.getByRole("button", { name: "Bottom right piece" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Home" }).click();
  await switchTo(page, "Mia");
  await page.close();

  const reopened = await context.newPage();
  await reopened.goto("/");
  await expect(switchButton(reopened)).toHaveAccessibleName(
    "Switch player, current player Mia",
  );
  await reopened.getByRole("button", { name: "Keep going" }).click();
  await expect(
    reopened.getByRole("button", { name: "Bottom right space" }),
  ).toBeDisabled();
  await expect(
    reopened.getByRole("button", { name: "Top left piece" }),
  ).toBeVisible();

  await reopened.getByRole("button", { name: "Home", exact: true }).click();
  await switchTo(reopened, "Guest");
  await openHomeSettings(reopened);
  await reopened.getByRole("button", { name: "Clear Guest table" }).click();
  await picker(reopened).getByRole("button", { name: "Clear table" }).click();
  await expect(
    reopened.getByRole("button", { name: "Just play" }),
  ).toBeVisible();
  await switchTo(reopened, "Mia");
  await reopened.getByRole("button", { name: "Keep going" }).click();
  await expect(
    reopened.getByRole("button", { name: "Bottom right space" }),
  ).toBeDisabled();
});

test("names are unique and the roster holds eight named players plus Guest", async ({
  page,
  context,
}) => {
  await page.goto("/");
  await switchButton(page).click();
  await expect(
    picker(page).getByText("Profiles have no lock.", { exact: false }),
  ).toBeVisible();
  await picker(page).getByRole("button", { name: "Add a player" }).click();
  await expect(picker(page).getByRole("radio", { name: "Skip" })).toBeChecked();
  await namePlayer(page, "Mia");

  await newPlayer(page);
  await namePlayer(page, "  mIA ");
  await expect(picker(page).getByRole("status")).toHaveText(
    "That name is already in use.",
  );
  const nameField = picker(page).getByRole("textbox", { name: "Name" });
  await nameField.fill("Guest");
  await nameField.press("Enter");
  await expect(picker(page).getByRole("status")).toHaveText(
    "That name is already in use.",
  );
  await expect(nameField).toBeFocused();
  for (const name of ["Leo", "Sam", "Anna", "Dad", "Rosie", "Alex"]) {
    if (name !== "Leo") await newPlayer(page);
    await namePlayer(page, name);
  }

  const other = await context.newPage();
  await other.goto("/");
  await newPlayer(other);
  await newPlayer(page);
  await namePlayer(page, "Robin");
  await expect(switchButton(page)).toHaveAccessibleName(
    "Switch player, current player Robin",
  );
  await namePlayer(other, "Pat");
  await expect(picker(other).getByRole("status")).toHaveText(
    "All eight player profiles are in use.",
  );

  await switchButton(page).click();
  await expect(
    picker(page).getByRole("button", { name: "Add a player" }),
  ).toBeDisabled();
  await picker(page)
    .getByRole("button", { name: /^Guest\b/ })
    .click();
  await expect(page.getByRole("button", { name: "Just play" })).toBeVisible();
});

test("keeping Guest moves both saves atomically and blocks a stale Guest writer", async ({
  page,
  context,
}) => {
  await page.goto("/");
  await startJustPlay(page);
  await place(page, "Top left", 1);
  await place(page, "Bottom right", 2);
  const stale = await context.newPage();
  await stale.goto("/");
  await stale.getByRole("button", { name: "Continue Guest table" }).click();

  await page.getByRole("button", { name: "Home" }).click();
  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (value, key) {
      if (key === "players") {
        IDBObjectStore.prototype.put = put;
        throw new DOMException(
          "Test storage write failure",
          "QuotaExceededError",
        );
      }
      return put.call(this, value, key);
    };
  });
  await openHomeSettings(page);
  await page.getByRole("button", { name: "Keep Guest as a profile" }).click();
  await namePlayer(page, "Rosie", "Keep Guest table");
  await expect(picker(page).getByRole("status")).toHaveText(
    "Pieceglade couldn’t save the player change. Try again.",
  );
  await page.reload();
  await page.getByRole("button", { name: "Continue Guest table" }).click();
  await progress(page, 2);
  await page.getByRole("button", { name: "Home" }).click();
  await openHomeSettings(page);
  await page.getByRole("button", { name: "Keep Guest as a profile" }).click();
  await namePlayer(page, "Rosie", "Keep Guest table");

  await place(stale, "Top right", 3);
  await expect(
    stale.getByRole("status", { name: "Guest save status" }),
  ).toContainText("changed in another tab");

  await page.reload();
  await page.getByRole("button", { name: "Continue puzzle" }).click();
  await progress(page, 2);
  await expect(
    page.getByRole("button", { name: "Top left space" }),
  ).toBeDisabled();
  await expect(
    page.getByRole("button", { name: "Bottom right space" }),
  ).toBeDisabled();
  await page.getByRole("button", { name: "Home" }).click();
  await page.getByRole("button", { name: "Use earlier puzzle save" }).click();
  await picker(page).getByRole("button", { name: "Use earlier save" }).click();
  await progress(page, 1);
  await page.getByRole("button", { name: "Home", exact: true }).click();
  await switchTo(page, "Guest");
  await startJustPlay(page);
  await progress(page, 0);
});

test("switching waits for unsaved moves to reach storage", async ({ page }) => {
  await page.goto("/");
  await switchButton(page).waitFor();
  await newPlayer(page);
  await namePlayer(page, "Mia");
  await page.getByRole("button", { name: "Play Dino Valley" }).click();
  await page
    .getByRole("button", { name: "Play 4 pieces", exact: true })
    .click();
  await progress(page, 0);
  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (value, key) {
      if (typeof key === "string" && key.startsWith("table:")) {
        throw new DOMException(
          "Test storage write failure",
          "QuotaExceededError",
        );
      }
      return put.call(this, value, key);
    };
    document.addEventListener(
      "restore-table-writes",
      () => {
        IDBObjectStore.prototype.put = put;
      },
      { once: true },
    );
  });

  await place(page, "Top left", 1);
  await page.getByRole("button", { name: "Home", exact: true }).click();
  await switchButton(page).click();
  const guest = picker(page).getByRole("button", { name: /^Guest\b/ });
  await guest.click();
  await expect(picker(page).getByRole("status")).toContainText(
    "only in this tab",
  );
  await page.evaluate(() =>
    document.dispatchEvent(new Event("restore-table-writes")),
  );
  await guest.click();
  await expect(page.getByRole("button", { name: "Just play" })).toBeVisible();
  await switchTo(page, "Mia");
  await page.getByRole("button", { name: "Continue puzzle" }).click();
  await expect(
    page.getByRole("button", { name: "Top left space" }),
  ).toBeDisabled();
});

test("a player can reopen even when their table record cannot be read", async ({
  page,
}) => {
  await page.goto("/");
  await newPlayer(page);
  const name = "W".repeat(40);
  await namePlayer(page, name);
  await page.getByRole("button", { name: "Play Dino Valley" }).click();
  await page
    .getByRole("button", { name: "Play 4 pieces", exact: true })
    .click();
  await expect(switchButton(page)).toHaveCount(0);
  await place(page, "Top left", 1);
  await page.getByRole("button", { name: "Home", exact: true }).click();
  await expect(switchButton(page)).toHaveAccessibleName(
    `Switch player, current player ${name}`,
  );
  await switchTo(page, "Guest");

  const damage = await page.evaluateHandle(
    (rosterKey) => (store: IDBObjectStore) => {
      const roster = store.get(rosterKey);
      roster.onsuccess = () => {
        const key = `table:${roster.result.profiles[0].id}`;
        const table = store.get(key);
        table.onsuccess = () =>
          store.put({ ...table.result, revision: null }, key);
      };
    },
    playersKey,
  );
  try {
    await saveRecords(page, damage, []);
  } finally {
    await damage.dispose();
  }

  await switchTo(page, name);
  await expect(
    page.getByRole("status", { name: "Puzzle save status" }),
  ).toContainText("could not open the saved puzzle");
  await page.reload();
  await expect(switchButton(page)).toHaveAccessibleName(
    `Switch player, current player ${name}`,
  );
  await expect(
    page.getByRole("status", { name: "Puzzle save status" }),
  ).toContainText("could not open the saved puzzle");

  await page.getByRole("button", { name: "Play Dino Valley" }).click();
  await page
    .getByRole("button", { name: "Play 4 pieces", exact: true })
    .click();
  await place(page, "Bottom left", 1);
  await page.getByRole("button", { name: "Home", exact: true }).click();
  await switchButton(page).click();
  const guest = picker(page).getByRole("button", { name: /^Guest\b/ });
  await guest.press("Enter");
  await captureConfirmation(page, test.info(), "discard-moves");
  await page.keyboard.press("Escape");
  await expect(confirmation(page)).toHaveCount(0);
  await expect(guest).toBeFocused();
  await expect(picker(page).getByRole("status")).toContainText(
    "Player change cancelled",
  );
  await expect(switchButton(page)).toHaveAccessibleName(
    `Switch player, current player ${name}`,
  );
  await guest.click();
  await answerConfirmation(page, "Discard and leave");
  await expect(switchButton(page)).toHaveAccessibleName(
    "Switch player, current player Guest",
  );
});

test("keeping Guest never creates an empty profile when a retry finds a conflict", async ({
  page,
  context,
}) => {
  await page.goto("/");
  await startJustPlay(page);
  await place(page, "Top left", 1);
  const other = await context.newPage();
  await other.goto("/");
  await other.getByRole("button", { name: "Continue Guest table" }).click();

  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (value, key) {
      if (key === "table") {
        IDBObjectStore.prototype.put = put;
        throw new DOMException("Test write failure", "QuotaExceededError");
      }
      return put.call(this, value, key);
    };
  });
  await place(page, "Top right", 2);
  await place(other, "Bottom left", 2);
  await page.getByRole("button", { name: "Home" }).click();
  await openHomeSettings(page);
  await page.getByRole("button", { name: "Keep Guest as a profile" }).click();
  await namePlayer(page, "Mia", "Keep Guest table");
  await expect(picker(page).getByRole("status")).toContainText(
    "changed in another tab",
  );
  await page.reload();
  await switchButton(page).click();
  await expect(
    picker(page).getByRole("button", { name: /^Mia\b/ }),
  ).toHaveCount(0);
  await picker(page).getByRole("button", { name: "Close" }).click();
  await page.getByRole("button", { name: "Continue Guest table" }).click();
  await expect(
    page.getByRole("button", { name: "Bottom left space" }),
  ).toBeDisabled();
});
