import { openHomeSettings } from "./home-settings";
import { chromium, expect, test, type Page } from "@playwright/test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const openHelp = async (page: Page) => {
  await openHomeSettings(page);
  await page
    .getByRole("button", { name: "Home Screen & storage help" })
    .click();
  return page.getByRole("dialog", { name: "Add to your Home Screen" });
};

test("a cached first visit can start, close and resume a Guest table offline", async ({
  context,
  page,
  baseURL,
}, info) => {
  const requests: { url: string; method: string; hasBody: boolean }[] = [];
  context.on("request", (request) => {
    requests.push({
      url: request.url(),
      method: request.method(),
      hasBody: request.postData() !== null,
    });
  });

  await page.goto("/");
  await openHomeSettings(page);
  await expect(
    page.getByRole("heading", { name: "No Guest table saved in this browser" }),
  ).toBeVisible();
  await expect(page.getByText(/If you’ve played here before/)).toBeVisible();
  await page.screenshot({ path: info.outputPath("empty.png"), fullPage: true });
  const help = await openHelp(page);
  await expect(help.getByText(/ready to play offline/)).toBeVisible();
  await expect(help.getByText(/even for an installed app/)).toBeVisible();
  await expect(
    help.getByText(/Use Storage and backup to make or restore a backup file/),
  ).toBeVisible();
  await expect(help.getByRole("button")).toHaveCount(1);
  await expect(help).toHaveJSProperty("scrollTop", 0);
  await page.screenshot({ path: info.outputPath("home-screen-help.png") });
  await help.getByRole("button", { name: "Done" }).click();
  await expect(help).toBeHidden();
  await expect(
    page.getByRole("button", { name: "Home Screen & storage help" }),
  ).toBeFocused();

  await context.setOffline(true);
  await page.close();
  const offline = await context.newPage();
  await offline.goto("/");
  const icons = await offline.evaluate(async () => {
    const links = Array.from(
      document.querySelectorAll<HTMLLinkElement>(
        'link[rel="icon"], link[rel="apple-touch-icon"]',
      ),
      ({ href }) => href,
    );
    const manifest = await fetch("/manifest.webmanifest").then((response) =>
      response.json(),
    );
    const urls = [
      ...links,
      ...manifest.icons.map(({ src }: { src: string }) => src),
    ];
    return Promise.all(
      urls.map(async (url) => {
        const response = await fetch(url);
        const bitmap = await createImageBitmap(await response.blob());
        const dimensions = [bitmap.width, bitmap.height];
        bitmap.close();
        return [new URL(url, location.origin).pathname, ...dimensions];
      }),
    );
  });
  expect(icons).toEqual(
    [16, 32, 180, 192, 512].map((size) => [
      `/icons/pieceglade-wave-${size}.png`,
      size,
      size,
    ]),
  );
  await expect(offline.getByRole("img", { name: "Dino Valley" })).toBeVisible();
  expect(
    await offline
      .getByRole("img", { name: "Dino Valley" })
      .evaluate((image: HTMLImageElement) =>
        image.decode().then(() => image.naturalWidth),
      ),
  ).toBeGreaterThan(0);
  expect(
    await offline.evaluate(async () =>
      (await document.fonts.load("900 24px Nunito")).some(
        (font) => font.status === "loaded",
      ),
    ),
  ).toBe(true);
  await offline.getByRole("button", { name: "Just play" }).click();
  await offline.getByRole("button", { name: "Top left piece" }).click();
  await offline.getByRole("button", { name: "Top left space" }).click();
  await expect(
    offline.getByRole("status", { name: "Puzzle progress" }),
  ).toHaveText("1 of 4 pieces placed");
  await expect(offline.locator(".save-note[data-save-idle]")).toHaveText(
    "Guest table saved.",
  );
  await offline.close();

  const reopened = await context.newPage();
  await reopened.goto("/");
  await reopened.getByRole("button", { name: "Continue Guest table" }).click();
  await expect(
    reopened.getByRole("status", { name: "Puzzle progress" }),
  ).toHaveText("1 of 4 pieces placed");
  await reopened.getByRole("button", { name: "Home" }).click();
  await openHomeSettings(reopened);
  await reopened.getByRole("button", { name: "Clear Guest table" }).click();
  await reopened.getByRole("button", { name: "Clear table" }).click();
  await expect(
    reopened.getByRole("button", { name: "Just play", exact: true }),
  ).toBeEnabled();
  await openHomeSettings(reopened);
  await expect(
    reopened.locator(".home-settings").getByRole("heading", {
      name: "No Guest table saved in this browser",
    }),
  ).toBeVisible();

  await writeFile(
    info.outputPath("journey-requests.json"),
    JSON.stringify(requests, null, 2),
  );
  const origin = new URL(baseURL!).origin;
  for (const request of requests) {
    const url = new URL(request.url);
    expect(url.origin).toBe(origin);
    expect(url.search).toBe("");
    expect(url.pathname).toMatch(
      /^\/(?:$|index\.html$|sw\.js$|manifest\.webmanifest$|icons\/pieceglade-(?:wave-(?:16|32|180|192|512)|\d+)\.png$|assets\/[\w.-]+$|pictures\/[\w-]+-thumb\.webp$)/,
    );
    expect(request.method).toBe("GET");
    expect(request.hasBody).toBe(false);
  }
});

test("production has a standalone manifest, local icons and a restrictive content policy", async ({
  page,
  context,
  browserName,
  baseURL,
}) => {
  await page.goto("/");
  const path = await page.locator('link[rel="manifest"]').getAttribute("href");
  const response = await context.request.get(path!);
  expect(response.ok()).toBe(true);
  const manifest = await response.json();
  expect(manifest).toMatchObject({
    name: "Pieceglade",
    display: "standalone",
    start_url: "/",
    scope: "/",
  });
  const touchIcon = await page
    .locator('link[rel="apple-touch-icon"]')
    .getAttribute("href");
  for (const [url, size] of [
    [touchIcon, 180],
    ...manifest.icons.map(({ src, sizes }: { src: string; sizes: string }) => [
      src,
      parseInt(sizes, 10),
    ]),
  ]) {
    const iconURL = new URL(url, baseURL);
    expect(iconURL.origin).toBe(new URL(baseURL!).origin);
    const image = await context.request.get(iconURL.href);
    expect(image.headers()["content-type"]).toContain("image/png");
    const bytes = await image.body();
    expect(bytes.readUInt32BE(16)).toBe(size);
    expect(bytes.readUInt32BE(20)).toBe(size);
  }

  if (browserName === "chromium") {
    const cdp = await context.newCDPSession(page);
    expect(await cdp.send("Page.getInstallabilityErrors")).toEqual({
      installabilityErrors: [],
    });
  }

  const policy = await page
    .locator('meta[http-equiv="Content-Security-Policy"]')
    .getAttribute("content");
  for (const directive of [
    "default-src 'none'",
    "connect-src 'self'",
    "img-src 'self' blob:",
    "form-action 'none'",
  ])
    expect(policy!.split("; ")).toContain(directive);

  const sent: string[] = [];
  const blockedOrigin = "http://localhost:4173";
  context.on("request", (request) => {
    if (request.url().startsWith(blockedOrigin)) sent.push(request.url());
  });
  const blocked = await page.evaluate(
    (otherOrigin) =>
      new Promise<string>((resolve, reject) => {
        document.addEventListener(
          "securitypolicyviolation",
          (event) => {
            resolve(event.effectiveDirective);
          },
          { once: true },
        );
        void fetch(otherOrigin).then(
          () => reject(new Error("Unexpected off-origin response")),
          () => {},
        );
      }),
    blockedOrigin,
  );
  expect(blocked).toBe("connect-src");
  expect(sent).toEqual([]);

  const received: string[] = [];
  context.on("response", (response) => {
    if (response.url().startsWith(blockedOrigin)) received.push(response.url());
  });
  const blockedImage = await page.evaluate(
    (otherOrigin) =>
      new Promise<string>((resolve) => {
        document.addEventListener(
          "securitypolicyviolation",
          (event) => resolve(event.effectiveDirective),
          { once: true },
        );
        const img = new Image();
        img.src = `${otherOrigin}/other-origin.png`;
      }),
    blockedOrigin,
  );
  expect(blockedImage).toBe("img-src");
  expect(received).toEqual([]);
});

test("a closed browser can relaunch and resume its Guest table offline", async ({
  baseURL,
}, info) => {
  test.skip(
    info.project.name !== "desktop",
    "One persistent Chromium profile is sufficient for the browser relaunch check.",
  );
  const profile = await mkdtemp(join(tmpdir(), "pieceglade-offline-"));
  try {
    const online = await chromium.launchPersistentContext(profile);
    try {
      const page = online.pages()[0];
      await page.goto(baseURL!);
      await expect(
        (await openHelp(page)).getByText(/ready to play offline/),
      ).toBeVisible();
      await page.getByRole("button", { name: "Done" }).click();
      await page.getByRole("button", { name: "Just play" }).click();
      await page.getByRole("button", { name: "Top left piece" }).click();
      await page.getByRole("button", { name: "Top left space" }).click();
      await expect(
        page.getByRole("status", { name: "Puzzle progress" }),
      ).toHaveText("1 of 4 pieces placed");
    } finally {
      await online.close();
    }

    const offline = await chromium.launchPersistentContext(profile, {
      offline: true,
    });
    try {
      const page = offline.pages()[0];
      await page.goto(baseURL!);
      expect(await page.evaluate(() => navigator.onLine)).toBe(false);
      await page.getByRole("button", { name: "Continue Guest table" }).click();
      await expect(
        page.getByRole("status", { name: "Puzzle progress" }),
      ).toHaveText("1 of 4 pieces placed");
    } finally {
      await offline.close();
    }
  } finally {
    await rm(profile, { recursive: true, force: true });
  }
});

test("an online visit restores a cleared offline app cache", async ({
  page,
  context,
  baseURL,
}) => {
  await page.goto(baseURL!);
  const help = page.getByRole("dialog", { name: "Add to your Home Screen" });
  await openHomeSettings(page);
  const helpButton = page.getByRole("button", {
    name: "Home Screen & storage help",
  });
  await helpButton.click();
  await expect(help.getByText(/ready to play offline/)).toBeVisible();
  await page.evaluate(async () => {
    for (const name of await caches.keys()) {
      if (name.startsWith("pieceglade-shell-")) await caches.delete(name);
    }
  });
  await context.setOffline(true);
  await help.getByRole("button", { name: "Done" }).click();
  await helpButton.click();
  await expect(help.getByText(/Offline setup did not finish/)).toBeVisible();
  await page.close();
  await context.setOffline(false);
  const reopened = await context.newPage();
  await reopened.goto(baseURL!);
  const restoredHelp = await openHelp(reopened);
  await expect(restoredHelp.getByText(/ready to play offline/)).toBeVisible();
  await context.setOffline(true);
  await reopened.reload();
  await expect(
    reopened.getByRole("button", { name: "Just play" }),
  ).toBeVisible();
});
