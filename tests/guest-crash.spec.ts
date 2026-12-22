import { startJustPlay } from "./seeded-helpers";
import { chromium, expect, test } from "./layout-test";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

test("Guest progress survives a browser process killed during a drag", async ({
  baseURL,
}) => {
  const profile = await mkdtemp(join(tmpdir(), "pieceglade-crash-"));
  const process = spawn(
    chromium.executablePath(),
    [
      "--headless",
      "--no-sandbox",
      "--no-first-run",
      "--window-size=1280,900",
      "--remote-debugging-port=0",
      `--user-data-dir=${profile}`,
      "about:blank",
    ],
    { stdio: "ignore" },
  );
  const exited = once(process, "exit");

  try {
    const portFile = join(profile, "DevToolsActivePort");
    let port = "";
    await expect
      .poll(async () => {
        port = (await readFile(portFile, "utf8").catch(() => "")).split(
          "\n",
        )[0];
        return port;
      })
      .toMatch(/^\d+$/);

    const browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
    const page = browser.contexts()[0].pages()[0];
    await page.goto(baseURL!);
    await startJustPlay(page);
    const lastPlacement = Date.now();
    await page.getByRole("button", { name: "Top left piece" }).click();
    await page.getByRole("button", { name: "Top left space" }).click();
    await expect(
      page.getByRole("status", { name: "Puzzle progress" }),
    ).toHaveText("1 of 4 pieces placed");

    const piece = page.getByRole("button", { name: "Top right piece" });
    await piece.scrollIntoViewIfNeeded();
    const box = (await piece.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + 12, box.y + 12);
    await expect(page.locator(".held-piece")).toBeVisible();
    process.kill("SIGKILL");
    expect(Date.now() - lastPlacement).toBeLessThan(2_000);
    expect((await exited)[1]).toBe("SIGKILL");

    const recovered = await chromium.launchPersistentContext(profile, {
      headless: true,
      viewport: { width: 1280, height: 900 },
    });
    try {
      const reopened = await recovered.newPage();
      await reopened.goto(baseURL!);
      await expect(
        reopened.getByRole("status", { name: "Guest save status" }),
      ).not.toContainText("Continue from your last saved move.");
      await expect(
        reopened.getByRole("button", { name: "Use earlier Guest save" }),
      ).toBeVisible();
      await reopened
        .getByRole("button", { name: "Continue Guest table" })
        .click();
      await expect(
        reopened.getByRole("status", { name: "Puzzle progress" }),
      ).toHaveText("1 of 4 pieces placed");
      await expect(
        reopened.getByRole("button", { name: "Top right piece" }),
      ).toBeVisible();
      await expect(reopened.locator(".held-piece")).toHaveCount(0);
    } finally {
      await recovered.close();
    }
  } finally {
    if (process.exitCode === null && process.signalCode === null)
      process.kill("SIGKILL");
    await exited;
    await rm(profile, { recursive: true, force: true });
  }
});
