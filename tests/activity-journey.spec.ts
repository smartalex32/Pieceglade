import { expandPreferenceFields, openHomeSettings } from "./home-settings";
import { expect, test, type Page } from "@playwright/test";
import type { PlayActivity } from "../src/active-play";

const date = new Date("2026-12-20T12:00:00Z");
const play = (page: Page) =>
  page.getByRole("button", { name: "Just play", exact: true });
const prefs = (page: Page) =>
  page.getByRole("button", { name: "Player preferences" });
const time = (page: Page) =>
  page.locator(".table-timer:visible, .navigator-timer:visible");
const placement = (page: Page, position: string) =>
  page.getByRole("button", { name: `${position} piece`, exact: true });
const home = (page: Page) =>
  page.locator(".table").getByRole("button", { name: "Home", exact: true });

function read<T>(page: Page, key: string): Promise<T> {
  return page.evaluate(
    (key) =>
      new Promise((resolve, reject) => {
        const open = indexedDB.open("pieceglade");
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const db = open.result;
          const request = db.transaction("guest").objectStore("guest").get(key);
          request.onsuccess = () => {
            db.close();
            resolve(request.result);
          };
          request.onerror = () => {
            db.close();
            reject(request.error);
          };
        };
      }),
    key,
  );
}

async function pauseActivityClock(page: Page) {
  // Freeze the wall date before pausing so a delayed browser command cannot overtake it.
  await page.clock.setFixedTime(date);
  await page.clock.pauseAt(date);
  await page.clock.setSystemTime(date);
}

async function open(page: Page) {
  await page.clock.install({ time: date });
  await page.goto("/");
  await play(page).press("Enter");
  await expect(page.locator(".table")).toBeVisible();
  await pauseActivityClock(page);
}

async function changePrivacy(
  page: Page,
  enabled: boolean,
  timer: boolean,
  project: string,
) {
  await prefs(page).press("Enter");
  await expandPreferenceFields(page);
  const dialog = page.getByRole("dialog", { name: "Player preferences" });
  for (const [label, checked] of [
    ["Track active play time", enabled],
    ["Show timer", timer],
  ] as const) {
    const field = dialog.getByLabel(label);
    if ((await field.isChecked()) !== checked) await field.press("Space");
  }
  await dialog.getByLabel("Track active play time").evaluate((input) => {
    input.scrollIntoView({ block: "center" });
  });
  await capture(page, project, "tracking-privacy");
  await dialog.getByRole("radio", { name: /^Classic/ }).press("Space");
  await dialog.getByRole("button", { name: "Save preferences" }).press("Enter");
  await expect(dialog).toBeHidden();
}

async function activity(page: Page) {
  return (await read<{ current: { activity?: PlayActivity } }>(page, "table"))
    .current.activity;
}

test("saved active time matches an independently timed play and reference scenario", async ({
  page,
}) => {
  await open(page);
  await home(page).press("Enter");
  await page
    .getByRole("button", { name: "Choose a puzzle size" })
    .press("Enter");
  await page.getByText("More options", { exact: true }).press("Enter");
  await page.getByRole("button", { name: /^48 pieces,/ }).press("Enter");
  await page.getByRole("button", { name: "Play 48 pieces" }).press("Enter");
  await expect(page.locator(".seeded-board")).toBeEnabled();
  expect(await activity(page)).toBeUndefined();
  const piece = page.locator(".seeded-shelf [data-piece]").first();
  const reference = page.locator(".board-reference");
  await expect(reference).toBeHidden();
  await page.locator(".picture-peek").dispatchEvent("click");
  await expect(reference).toBeVisible();
  await reference.dispatchEvent("wheel");
  await page.clock.runFor(20_000);
  await page.locator(".preferences-button").dispatchEvent("click");
  await expandPreferenceFields(page);
  const menu = page.getByRole("dialog", { name: "Player preferences" });
  await expect(menu).toBeVisible();
  await expect
    .poll(async () => (await activity(page))?.highestHelp)
    .toBe("Unassisted");
  await page.clock.runFor(90_000);
  await menu.getByRole("button", { name: "Cancel" }).press("Enter");
  await expect(menu).toBeHidden();
  await page.clock.runFor(10_000);
  await page.locator(".board-reference").dispatchEvent("wheel");
  await page.clock.runFor(200_000);
  await page.locator(".picture-peek").dispatchEvent("click");
  await piece.press("Enter");
  await page.clock.runFor(8_000);
  await home(page).press("Enter");
  await expect(
    page.getByRole("button", { name: "Continue Guest table" }),
  ).toBeVisible();

  // 20 seconds of table input, 180 of quiet reference study, 8 after returning
  // to the pieces. The menu, post-menu idle and reference overrun are excluded.
  const observedMs = 208_000;
  await expect
    .poll(async () => (await activity(page))?.sessions[0]?.activeMs)
    .toBeGreaterThan(0);
  const saved = (await activity(page))!;
  expect(saved.sessions).toHaveLength(1);
  expect(
    Math.abs(saved.sessions[0].activeMs - observedMs) / observedMs,
  ).toBeLessThanOrEqual(0.05);
  expect(Object.values(saved.sessions[0].days)).toEqual([
    saved.sessions[0].activeMs,
  ]);
  await page
    .getByRole("button", { name: "Continue Guest table" })
    .press("Enter");
  await piece.press("Enter");
  await page.clock.runFor(3000);
  await page.clock.setSystemTime(new Date(date.getTime() + 24 * 60 * 60_000));
  await page.clock.fastForward(15_000);
  await page.evaluate(() => {
    Object.defineProperty(document, "hidden", {
      configurable: true,
      value: true,
    });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await page.clock.fastForward(15 * 60_000 + 1000);
  await page.evaluate(() => {
    Reflect.deleteProperty(document, "hidden");
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await piece.press("Enter");
  await page.clock.runFor(2000);
  await home(page).press("Enter");
  await expect
    .poll(async () =>
      (await activity(page))?.sessions.slice(1).map(({ activeMs }) => activeMs),
    )
    .toEqual([3000, 2000]);
  const sessions = (await activity(page))!.sessions;
  expect(Object.keys(sessions[2].days)[0]).not.toBe(
    Object.keys(sessions[1].days)[0],
  );
});

test("tracking privacy is independent of timer display and finish evidence survives clear", async ({
  page,
}, { project }) => {
  await open(page);
  await expect(time(page)).toBeHidden();
  await placement(page, "Top left").press("Enter");
  await page.clock.runFor(10_000);
  await changePrivacy(page, false, true, project.name);
  const before = (await activity(page))!;
  expect(before.highestHelp).toBe("Light");
  expect(before.aids).toEqual(["Outlines", "Faint ghost"]);
  await page.locator(".piece-hint").dispatchEvent("click");
  await page.clock.runFor(30_000);
  await expect(time(page)).toContainText("not fully timed");
  for (const position of [
    "Top left",
    "Top right",
    "Bottom left",
    "Bottom right",
  ]) {
    await placement(page, position).press("Enter");
    await page
      .getByRole("button", { name: `${position} space`, exact: true })
      .press("Enter");
    await expect(placement(page, position)).toHaveCount(0);
  }
  await expect(page.locator(".finish")).toBeVisible();
  await expect(page.locator(".finish")).toContainText("not fully timed");
  await expect(page.locator(".finish-activity")).toContainText("Assisted");
  await capture(page, project.name, "partly-timed-finish");
  const key = "completions:table";
  const getFinish = async () =>
    Object.values(
      (
        await read<{ records: Record<string, { activity: PlayActivity }> }>(
          page,
          key,
        )
      ).records,
    )[0];
  expect((await getFinish()).activity).toEqual({
    fullyTimed: false,
    highestHelp: "Assisted",
    aids: ["Outlines", "Faint ghost", "Hint"],
    sessions: before.sessions,
  });
  await page
    .getByRole("navigation")
    .getByRole("button", { name: "Home", exact: true })
    .press("Enter");
  await openHomeSettings(page);
  await page
    .getByRole("button", { name: "Clear Guest table", exact: true })
    .press("Enter");
  await page
    .getByRole("button", { name: "Clear table", exact: true })
    .press("Enter");
  await expect
    .poll(async () => (await read<{ current: unknown }>(page, "table")).current)
    .toBeNull();
  expect((await getFinish()).activity.sessions).toEqual(before.sessions);
  await openHomeSettings(page);
  await page
    .getByRole("button", { name: "Keep Guest as a profile" })
    .press("Enter");
  await page.getByRole("textbox", { name: "Name" }).fill("Rosie");
  await page.getByRole("button", { name: "Keep Guest table" }).press("Enter");
  await expect(
    page.getByRole("button", { name: "Switch player, current player Rosie" }),
  ).toBeVisible();
  const roster = await read<{
    active: string;
    profiles: { trackTime: boolean; showTimer: boolean }[];
  }>(page, "players");
  expect(roster.profiles[0]).toMatchObject({
    trackTime: false,
    showTimer: true,
  });
  const transferred = await read<{
    records: Record<string, { activity: PlayActivity }>;
  }>(page, `completions:table:${roster.active}`);
  expect(Object.values(transferred.records)[0].activity.sessions).toEqual(
    before.sessions,
  );
  expect(await read(page, key)).toBeUndefined();
});

async function capture(page: Page, project: string, state: string) {
  const directory = process.env.PIECEGLADE_ACTIVITY_CAPTURES;
  if (!directory && !process.env.CI) return;
  const file = `${project}-${state}.png`;
  await page.screenshot({
    path: directory ? `${directory}/${file}` : test.info().outputPath(file),
    fullPage: state !== "break",
    animations: "disabled",
  });
}

test("a grown-up break reminder saves first and the break adds no activity", async ({
  page,
}, { project }) => {
  await page.clock.install({ time: date });
  await page.goto("/");
  await page.getByRole("button", { name: "Set up players" }).press("Enter");
  await page.getByRole("button", { name: "Add a player" }).press("Enter");
  await page.getByRole("textbox", { name: "Name" }).fill("Mia");
  await page.getByRole("button", { name: "Create player" }).press("Enter");
  await expect(
    page.getByRole("button", { name: "Play Dino Valley" }),
  ).toBeVisible();
  await openHomeSettings(page);
  await page.getByRole("button", { name: "Play permissions" }).press("Enter");
  await page
    .getByRole("button", { name: "Start two-second wait" })
    .press("Enter");
  await page.clock.runFor(2100);
  await page
    .getByRole("button", { name: "Continue to reading check" })
    .press("Enter");
  const word = await page.locator("#gate-question strong").textContent();
  const digits: Record<string, string> = {
    two: "2",
    four: "4",
    seven: "7",
    nine: "9",
  };
  await page
    .getByRole("button", { name: digits[word!], exact: true })
    .press("Enter");
  const permissions = page.getByRole("dialog", { name: "Play permissions" });
  await permissions.getByLabel("Break reminder").selectOption("15");
  await capture(page, project.name, "break-setting");
  await permissions
    .getByRole("button", { name: "Save permissions" })
    .press("Enter");
  await expect(permissions).toBeHidden();
  await openHomeSettings(page);
  await prefs(page).press("Enter");
  await expandPreferenceFields(page);
  const preferences = page.getByRole("dialog", { name: "Player preferences" });
  await preferences.getByLabel("Show timer").press("Space");
  await preferences
    .getByRole("button", { name: "Save preferences" })
    .press("Enter");
  await expect(preferences).toBeHidden();
  const { active: id } = await read<{ active: string }>(page, "players");
  await page.getByRole("button", { name: "Play Dino Valley" }).press("Enter");
  await expect(page.locator(".table")).toBeVisible();
  await pauseActivityClock(page);
  for (let interval = 0; interval < 18; interval++) {
    await placement(page, "Top left").press("Enter");
    await page.clock.runFor(50_000);
  }
  await page.clock.runFor(1000);
  const dialog = page.getByRole("dialog", { name: "Time for a break" });
  await expect(dialog).toBeVisible();
  expect((await dialog.boundingBox())!.width).toBeLessThanOrEqual(448);
  const getSave = () =>
    read<{ current: { activity: PlayActivity } }>(page, `table:${id}`);
  const saved = (await getSave()).current.activity.sessions[0].activeMs;
  expect(Math.abs(saved - 900_000)).toBeLessThanOrEqual(1000);
  await capture(page, project.name, "break");
  await page.clock.runFor(95_000);
  await dialog.getByRole("button", { name: "Keep playing" }).press("Enter");
  await expect(dialog).toBeHidden();
  await capture(page, project.name, "table-timer");
  await placement(page, "Top left").press("Enter");
  await page.clock.runFor(20_000);
  await home(page).press("Enter");
  await expect
    .poll(async () => (await getSave()).current.activity.sessions[0].activeMs)
    .toBe(saved + 20_000);
});

test("Playroom keeps its faint ghost and does not treat settings as play", async ({
  page,
}, { project }) => {
  await open(page);
  await prefs(page).press("Enter");
  await expandPreferenceFields(page);
  const preferences = page.getByRole("dialog", { name: "Player preferences" });
  await preferences
    .getByRole("checkbox", { name: "Show timer" })
    .press("Space");
  await preferences
    .getByRole("button", { name: "Save preferences" })
    .press("Enter");
  await expect(preferences).toBeHidden();
  await home(page).press("Enter");
  if (project.name === "tablet")
    await page.setViewportSize({ width: 1133, height: 702 });
  await page
    .getByRole("button", { name: "Choose a puzzle size" })
    .press("Enter");
  await page
    .getByRole("button", { name: "6 pieces, 3 columns by 2 rows" })
    .press("Enter");
  await page.getByRole("button", { name: "Play 6 pieces" }).press("Enter");
  await expect(page.locator(".seeded-board")).toBeEnabled();
  const more = page.getByRole("button", { name: /^(More|Helpers)$/ });
  const fitted = (await more.count()) > 0;
  const closeMore = page.getByRole("button", {
    name: /^(Close More|Close Helpers)$/,
  });
  if (fitted) {
    await more.press("Enter");
    await expect(more).toHaveAttribute("aria-expanded", "true");
  }
  await page.getByText("Help settings", { exact: true }).press("Enter");
  const help = page.getByRole("region", { name: "Puzzle help" });
  const effective = help.locator(".effective-help");
  const snap = help.getByRole("combobox", { name: "Snap", exact: true });
  await expect(time(page)).toHaveText("Active time: 0 s");
  await snap.selectOption("Normal");
  await expect(effective).toContainText("Normal snap");
  await snap.selectOption("Gentle");
  await expect(effective).toContainText("Gentle snap");
  await expect(
    help.getByRole("combobox", { name: "Ghost", exact: true }),
  ).toHaveCount(0);
  await expect(effective).toContainText("Faint ghost");
  await page.clock.runFor(16_000);
  expect(await activity(page)).toBeUndefined();

  if (fitted) await closeMore.press("Enter");
  await home(page).press("Enter");
  const resume = page.getByRole("button", { name: "Continue Guest table" });
  await expect(resume).toBeVisible();
  await resume.press("Enter");
  await expect(
    page.getByRole("button", { name: "Peek", exact: true }),
  ).toHaveCount(0);
  await page.locator(".seeded-board").press("g");
  await expect(page.locator(".effective-help")).toContainText("Faint ghost");
  expect(await activity(page)).toBeUndefined();

  await more.press("Enter");
  await page
    .getByText("Explore and place by cell", { exact: true })
    .press("Enter");
  const form = page.getByRole("form", { name: "Place by cell" });
  await form
    .getByRole("combobox", { name: "Piece", exact: true })
    .selectOption("0");
  await form
    .getByRole("combobox", { name: "Row", exact: true })
    .selectOption("1");
  await form
    .getByRole("combobox", { name: "Column", exact: true })
    .selectOption("1");
  await form.getByRole("button", { name: "Place at this cell" }).press("Enter");
  await expect(form.locator(".cell-outcome")).toContainText(
    "Placed at row 1, column 1. 1 of 6 pieces placed.",
  );
  await page.clock.runFor(7_000);
  await expect(more).toHaveAttribute("aria-expanded", "true");
  await expect(time(page)).toHaveText("Active time: 7 s");
  await capture(page, project.name, "playroom-more-cell-timer");
  await closeMore.press("Enter");
  await home(page).press("Enter");
  await expect(resume).toBeVisible();
  expect(
    (await activity(page))?.sessions.map(({ activeMs }) => activeMs),
  ).toEqual([7_000]);
});

test("Studio's seeded table times an open reference without raising assistance", async ({
  page,
}, { project }) => {
  await page.clock.install({ time: date });
  await page.goto("/");
  await openHomeSettings(page);
  await prefs(page).press("Enter");
  await expandPreferenceFields(page);
  const preferences = page.getByRole("dialog", { name: "Player preferences" });
  await preferences.getByLabel("Table mode").selectOption("Studio");
  await preferences.getByLabel("Show timer").press("Space");
  await preferences
    .getByRole("button", { name: "Save preferences" })
    .press("Enter");
  await expect(preferences).toBeHidden();
  await play(page).press("Enter");
  await home(page).press("Enter");
  await page
    .getByRole("button", { name: "Choose a puzzle size" })
    .press("Enter");
  await page
    .getByRole("button", { name: "6 pieces, 3 columns by 2 rows" })
    .press("Enter");
  await page.getByRole("button", { name: "Play 6 pieces" }).press("Enter");
  await expect(page.locator(".seeded-board")).toBeEnabled();
  await pauseActivityClock(page);
  const reference = page.locator(".board-reference");
  await expect(reference).toBeHidden();
  if (project.name === "tablet") {
    const more = page.getByRole("button", { name: "More", exact: true });
    await more.press("Enter");
    await expect(more).toHaveAttribute("aria-expanded", "true");
    await page.clock.runFor(16_000);
    await expect(time(page)).toHaveText("Active time: 0 s");
    expect(await activity(page)).toBeUndefined();
    await expect(time(page)).toBeInViewport();
    await capture(page, project.name, "studio-more-timer");
    await page.getByRole("button", { name: "Close More" }).press("Enter");
    await expect(more).toHaveAttribute("aria-expanded", "false");
  }
  await page.locator(".picture-peek").dispatchEvent("click");
  await expect(reference).toBeVisible();
  const layer = page.locator(".board-layer");
  const fit = "matrix(1, 0, 0, 1, 0, 0)";
  await expect(layer).toHaveCSS("transform", fit);
  await reference.dispatchEvent("wheel");
  await page.clock.runFor(5_000);
  if (project.name === "tablet") {
    await page
      .getByRole("button", { name: "More", exact: true })
      .press("Enter");
    await page.clock.runFor(20_000);
    await expect(time(page)).toHaveText("Active time: 5 s");
    await page.getByRole("button", { name: "Close More" }).press("Enter");
    await reference.dispatchEvent("wheel");
  }
  await page.clock.runFor(90_000);
  if (project.name === "tablet") {
    await page.evaluate(() => {
      document.documentElement.style.fontSize = "200%";
    });
  }
  await page.clock.runFor(5_000);
  await expect(time(page)).toContainText("1 m");
  if (project.name === "tablet") {
    await expect(time(page)).toBeInViewport();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await capture(page, project.name, "studio-timer-200-percent");
    await page.evaluate(() => {
      document.documentElement.style.removeProperty("font-size");
    });
  }
  await capture(page, project.name, "studio-reference-timer");

  await page
    .getByRole("button", { name: "Close reference picture" })
    .press("Enter");
  await expect(reference).toBeHidden();
  await page.clock.runFor(65_000);
  await home(page).click();
  await expect(
    page.getByRole("button", { name: "Continue Guest table" }),
  ).toBeVisible();
  const saved = (await activity(page))!;
  expect(saved.highestHelp).toBe("Unassisted");
  expect(saved.sessions[0].activeMs).toBe(160_000);
  await page
    .getByRole("button", { name: "Continue Guest table" })
    .press("Enter");
  await expect(layer).toHaveCSS("transform", fit);
  await expect(reference).toBeHidden();

  await page.locator(".navigator-chip").press("Enter");
  const navigator = page.locator(".table-navigator");
  await expect(navigator).toBeVisible();
  await page.clock.runFor(100_000);
  await expect(time(page)).toHaveText(/4 m/);
  await expect
    .poll(async () =>
      time(page).evaluate((timer) => {
        const box = timer.getBoundingClientRect();
        const visible = document.elementFromPoint(
          box.left + box.width / 2,
          box.top + box.height / 2,
        );
        return timer.contains(visible);
      }),
    )
    .toBe(true);
  if (project.name === "tablet") {
    const tray = page.locator(".seeded-shelf [data-piece]").first();
    await expect
      .poll(async () =>
        tray.evaluate((piece) => {
          const box = piece.getBoundingClientRect();
          return piece.contains(
            document.elementFromPoint(
              box.left + box.width / 2,
              box.top + box.height / 2,
            ),
          );
        }),
      )
      .toBe(true);
  }
  if (project.name === "compact-touch") {
    await expect
      .poll(async () =>
        navigator.evaluate((panel) => {
          const map = panel
            .querySelector(".navigator-map")!
            .getBoundingClientRect();
          const drawer = panel.getBoundingClientRect();
          return (
            Math.min(map.bottom, drawer.bottom) - Math.max(map.top, drawer.top)
          );
        }),
      )
      .toBeGreaterThan(24);
  }
  await capture(page, project.name, "studio-navigator-timer");
  await navigator
    .getByRole("button", { name: "Progress", exact: true })
    .press("Enter");
  await page.clock.runFor(65_000);
  await home(page).click();
  await expect(
    page.getByRole("button", { name: "Continue Guest table" }),
  ).toBeVisible();
  const withNavigator = (await activity(page))!;
  expect(withNavigator.highestHelp).toBe("Unassisted");
  expect(withNavigator.sessions.map(({ activeMs }) => activeMs)).toEqual([
    160_000, 160_000,
  ]);
});
