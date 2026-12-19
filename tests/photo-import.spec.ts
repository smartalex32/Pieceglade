import { readFileSync, writeFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });
const sourceNames = ["Choose a photo", "Take a photo", "From files"];
const sourceInput = (page: Page) =>
  page.locator(".photo-import input[type=file]");

async function openCreate(page: Page) {
  await page
    .getByRole("navigation")
    .getByRole("button", { name: "Make", exact: true })
    .click();
}

async function openPicker(page: Page, source: string) {
  await button(page, source).click();
  await expect(page.getByText("Ready to open the picker.")).toBeVisible();
  const [picker] = await Promise.all([
    page.waitForEvent("filechooser"),
    button(page, "Open picker").click(),
  ]);
  return picker;
}

async function readingCheck(page: Page) {
  await button(page, "Start two-second wait").click();
  await button(page, "Continue to reading check").click();
  const word = await page.locator("#gate-question strong").textContent();
  const digits = { two: "2", four: "4", seven: "7", nine: "9" };
  await button(page, digits[word as keyof typeof digits]).press("Enter");
}

async function databaseRecords(page: Page) {
  return page.evaluate(
    () =>
      new Promise<unknown[]>((resolve, reject) => {
        const open = indexedDB.open("pieceglade");
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const db = open.result;
          const read = db.transaction("guest").objectStore("guest").getAll();
          read.onsuccess = () => {
            db.close();
            resolve(read.result);
          };
          read.onerror = () => {
            db.close();
            reject(read.error);
          };
        };
      }),
  );
}

async function taggedPortrait(page: Page) {
  const jpeg = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 240;
    canvas.height = 120;
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "#0035f0";
    ctx.fillRect(0, 0, 150, 120);
    // EXIF rotation puts this high-detail section at the bottom of the portrait.
    for (let x = 150; x < 240; x += 4) {
      ctx.fillStyle = x % 8 === 0 ? "#b02000" : "#ffdd00";
      ctx.fillRect(x, 0, 4, 120);
    }
    return canvas.toDataURL("image/jpeg", 0.95).split(",")[1];
  });
  const pixels = Buffer.from(jpeg, "base64");
  const exif = Buffer.from(
    "45786966000049492a0008000000010012010300010000000600000000000000",
    "hex",
  );
  const xmp = Buffer.from(
    "http://ns.adobe.com/xap/1.0/\0<private>portrait-fixture</private>",
  );
  const segment = (data: Buffer) =>
    Buffer.concat([
      Buffer.from([
        0xff,
        0xe1,
        (data.length + 2) >> 8,
        (data.length + 2) & 255,
      ]),
      data,
    ]);
  return {
    name: "private-portrait.jpg",
    mimeType: "image/jpeg",
    buffer: Buffer.concat([
      pixels.subarray(0, 2),
      segment(exif),
      segment(xmp),
      pixels.subarray(2),
      Buffer.alloc(16),
    ]),
  };
}

async function cropSample(page: Page, hold = false) {
  if (hold)
    await page.evaluate(() => Object.assign(window, { holdCrop: true }));
  await button(page, "Preview crop").click();
  if (hold) {
    await expect(page.locator(".photo-editor")).toHaveAttribute(
      "aria-busy",
      "true",
    );
    await expect(page.locator(".photo-editor")).toHaveJSProperty("inert", true);
    await expect(page.getByText("Preparing the crop.")).toBeVisible();
    const canvas = page.locator(".photo-canvas");
    await canvas.dispatchEvent("wheel", { deltaY: -100 });
    await expect(page.getByText("4:3 · 120 × 90 pixels")).toBeVisible();
    await page.evaluate(() => {
      const held = window as Window & { releaseCrop?: () => void };
      held.releaseCrop?.();
    });
  }
  const image = page.getByRole("img", { name: "Your cropped photo" });
  await expect(image).toBeVisible();
  const result = await image.evaluate(async (img: HTMLImageElement) => {
    await img.decode();
    const { lastCrop } = window as Window & { lastCrop?: Blob };
    if (!lastCrop) throw new Error("Encoded crop was not created.");
    const encoded = new Uint8Array(await lastCrop.arrayBuffer());
    const canvas = document.createElement("canvas");
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    const ctx = canvas.getContext("2d")!;
    ctx.drawImage(img, 0, 0);
    const markers = [];
    for (let offset = 2; offset < encoded.length && encoded[offset] === 255;) {
      const marker = encoded[offset + 1];
      if (marker === 0xda || marker === 0xd9) break;
      markers.push(marker);
      offset += 2 + encoded[offset + 2] * 256 + encoded[offset + 3];
    }
    return {
      width: canvas.width,
      height: canvas.height,
      head: Array.from(encoded.slice(0, 2)),
      markers,
      top: Array.from(ctx.getImageData(12, 12, 1, 1).data),
      bottom: Array.from(ctx.getImageData(12, canvas.height - 12, 1, 1).data),
    };
  });
  await button(page, "Back to crop").click();
  return result;
}

test("crops a tagged portrait locally and discards rejected inputs", async ({
  page,
  context,
}, info) => {
  test.setTimeout(60_000);
  await page.addInitScript(() => {
    // Safari on a plain HTTP LAN origin does not expose randomUUID.
    Object.defineProperty(crypto, "randomUUID", { value: undefined });
    const send = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function (message: unknown) {
      const held = window as Window & { holdCrop?: boolean };
      if (
        held.holdCrop &&
        message &&
        typeof message === "object" &&
        "crop" in message
      ) {
        held.holdCrop = false;
        Object.assign(window, { releaseCrop: () => send.call(this, message) });
      } else {
        send.call(this, message);
      }
    };
    const create = URL.createObjectURL;
    URL.createObjectURL = (value) => {
      if (value instanceof Blob && value.type === "image/jpeg") {
        Object.assign(window, { lastCrop: value });
      }
      return create(value);
    };
  });
  await page.goto("/");
  await openCreate(page);
  await page.evaluate(() =>
    navigator.serviceWorker.ready.then(() => undefined),
  );
  const before = await databaseRecords(page);
  const net: { url: string; method: string; body: string | null }[] = [];
  context.on("request", (request) => {
    if (request.url().startsWith("http")) {
      net.push({
        url: request.url(),
        method: request.method(),
        body: request.postData(),
      });
    }
  });

  await page.screenshot({
    path: info.outputPath("photo-01-source.png"),
    fullPage: true,
  });

  for (const [name, type, bytes, reason] of [
    ["photo.heic", "image/heic", "heic", /HEIC and HEIF/],
    ["photo.dng", "", "raw", /RAW files/],
    ["photo.gif", "image/gif", "GIF89a", /GIFs are unsupported/],
    [
      "animation.png",
      "image/png",
      "89504e470d0a1a0a0000000d4948445200000078000000f0080200000000000000000000006163544c00000000",
      /Animated images/,
    ],
    [
      "animation.webp",
      "image/webp",
      "524946460c00000057454250414e494d00000000",
      /Animated images/,
    ],
    ["broken.png", "image/png", "89504e470d0a1a0a", /could not be read/],
    [
      "huge.png",
      "image/png",
      "89504e470d0a1a0a0000000d4948445200001f4000001388080200000000000000",
      /too large/,
    ],
    [
      "huge.webp",
      "image/webp",
      "524946461600000057454250565038580a000000000000003f1f00871300",
      /too large/,
    ],
    [
      "huge.jpg",
      "image/jpeg",
      "ffd8ffc0000b0813881f4001011100ffda0008010100003f00ffd9",
      /too large/,
    ],
    [
      "truncated.jpg",
      "image/jpeg",
      "ffd8ffc0000b08007800f001011100ffda0008010100003f00ff",
      /could not be read/,
    ],
  ] as const) {
    const picker = await openPicker(page, "From files");
    await picker.setFiles({
      name,
      mimeType: type || "application/octet-stream",
      buffer:
        type === "image/png" || type === "image/webp" || type === "image/jpeg"
          ? Buffer.from(bytes, "hex")
          : Buffer.from(bytes),
    });
    await expect(
      page.getByRole("status").filter({ hasText: reason }),
    ).toBeVisible();
    await expect(sourceInput(page)).toHaveValue("");
    await expect(
      page.getByRole("heading", { name: "Crop your photo" }),
    ).toHaveCount(0);
    if (name === "photo.heic") {
      await page.screenshot({
        path: info.outputPath("photo-02-unsupported.png"),
        fullPage: true,
      });
    }
  }

  const picker = await openPicker(page, "Choose a photo");
  await picker.setFiles(await taggedPortrait(page));
  await expect(
    page.getByRole("heading", { name: "Crop your photo" }),
  ).toBeFocused();
  await expect(page.getByText("4:3 · 120 × 90 pixels")).toBeVisible();

  const suggested = await cropSample(page, true);
  expect(suggested.head).toEqual([0xff, 0xd8]);
  expect(suggested.markers).not.toContain(0xe1);
  expect(suggested.markers).not.toContain(0xed);
  expect(suggested.markers).not.toContain(0xfe);
  expect([suggested.width, suggested.height]).toEqual([120, 90]);
  expect(suggested.bottom[0]).toBeGreaterThan(120);
  expect(suggested.bottom[2]).toBeLessThan(60);
  for (let move = 0; move < 22; move++)
    await button(page, "Move crop up").press("Enter");
  const moved = await cropSample(page);
  expect(moved.top[2]).toBeGreaterThan(150);
  expect(moved.bottom[2]).toBeGreaterThan(150);

  await button(page, "Reset to suggested crop").click();
  await button(page, "Thirds").click();
  await expect(button(page, "Thirds")).toHaveAttribute("aria-pressed", "true");
  await page.screenshot({
    path: info.outputPath("photo-03-portrait-crop.png"),
    fullPage: true,
  });
  await page.getByRole("slider", { name: "Zoom" }).press("End");
  await expect(page.getByText("4:3 · 28 × 21 pixels")).toBeVisible();
  await button(page, "Turn photo 90 degrees clockwise").click();
  await expect(page.getByText("4:3 · 40 × 30 pixels")).toBeVisible();
  await button(page, "Reset to suggested crop").click();
  await expect(page.getByText("4:3 · 120 × 90 pixels")).toBeVisible();

  if (info.project.name !== "compact-touch") {
    await page.evaluate(() => {
      document.documentElement.style.fontSize = "200%";
    });
    const fits = await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    );
    expect(fits).toBe(true);
    await page.screenshot({
      path: info.outputPath("photo-04-200-percent.png"),
      fullPage: true,
    });
  }

  await button(page, "Preview crop").click();
  await expect(
    page.getByRole("img", { name: "Your cropped photo" }),
  ).toBeVisible();
  await page.screenshot({
    path: info.outputPath("photo-05-crop-preview.png"),
    fullPage: true,
  });
  await button(page, "Home").click();
  await openCreate(page);
  await expect(
    page.getByRole("heading", { name: "Choose a source" }),
  ).toBeVisible();
  expect(await databaseRecords(page)).toEqual(before);

  const requestLog = info.outputPath("photo-network.json");
  writeFileSync(requestLog, JSON.stringify(net, null, 2));
  await info.attach("photo-network.json", {
    path: requestLog,
    contentType: "application/json",
  });
  // Returning Home can fetch bundled art after the photo flow has started.
  const [manifestLine] = readFileSync("dist/sw.js", "utf8").split("\n", 1);
  const { files }: { files: string[] } = JSON.parse(
    manifestLine.slice("const build = ".length, -1),
  );
  const shellPaths = new Set(["/sw.js", ...files.map((file) => `/${file}`)]);
  for (const request of net) {
    const url = new URL(request.url);
    expect(url.origin).toBe(new URL(page.url()).origin);
    expect(url.search).toBe("");
    expect(
      shellPaths.has(url.pathname),
      `Unexpected request: ${url.href}`,
    ).toBe(true);
    expect(request.method).toBe("GET");
    expect(request.body).toBeNull();
  }
});

test("checks Off, Ask each time and Allow before all three native pickers", async ({
  page,
}, info) => {
  test.setTimeout(60_000);
  await page.goto("/");
  await button(page, "Set up players").click();
  await button(page, "Add a player").click();
  await page.getByRole("textbox", { name: "Name" }).fill("Mia");
  await button(page, "Create player").click();
  await expect(button(page, "Play permissions")).toBeVisible();

  const setPermission = async (value: string) => {
    await button(page, "Play permissions").click();
    await readingCheck(page);
    await page
      .getByRole("combobox", { name: "Make photo puzzles" })
      .selectOption(value);
    await button(page, "Save permissions").click();
    await expect(
      page.getByRole("dialog", { name: "Play permissions" }),
    ).toBeHidden();
  };

  await setPermission("off");
  await openCreate(page);
  const opened: string[] = [];
  const recordPicker = () => opened.push("picker");
  page.on("filechooser", recordPicker);
  for (const label of sourceNames) {
    await button(page, label).click();
    await expect(
      page.getByText(/Photo puzzles are off for this player/),
    ).toBeVisible();
  }
  expect(opened).toEqual([]);
  await page.screenshot({
    path: info.outputPath("photo-06-off.png"),
    fullPage: true,
  });

  await button(page, "Home").click();
  await setPermission("ask");
  await openCreate(page);
  await button(page, "Choose a photo").click();
  await expect(page.getByRole("dialog", { name: "Grown-ups" })).toBeVisible();
  await page.screenshot({
    path: info.outputPath("photo-07-ask.png"),
    fullPage: true,
  });
  await button(page, "Cancel").click();
  await expect(page.getByText("Photo access was cancelled.")).toBeVisible();
  expect(opened).toEqual([]);

  for (const [index, label] of sourceNames.entries()) {
    await button(page, label).click();
    await readingCheck(page);
    await expect(page.getByText("Ready to open the picker.")).toBeVisible();
    expect(opened).toHaveLength(index);
    const chooser = page.waitForEvent("filechooser");
    const approval = page
      .locator(".photo-permission-actions")
      .getByRole("button", { name: "Open picker" });
    await approval.click();
    const picker = await chooser;
    const capture = await picker.element().getAttribute("capture");
    expect(capture).toBe(index === 1 ? "environment" : null);
    await picker.setFiles({
      name: "invalid.jpg",
      mimeType: "image/jpeg",
      buffer: Buffer.from("invalid"),
    });
    await expect(
      page.getByText("Choose a still JPEG, PNG or WebP file.", { exact: true }),
    ).toBeVisible();
  }
  expect(opened).toHaveLength(3);
  page.off("filechooser", recordPicker);

  await button(page, "Home").click();
  await setPermission("allow");
  await openCreate(page);
  for (const [index, label] of sourceNames.entries()) {
    const picker = await openPicker(page, label);
    expect(await picker.element().getAttribute("capture")).toBe(
      index === 1 ? "environment" : null,
    );
    const path =
      index === 1
        ? "public/pictures/earthrise-1.webp"
        : "public/icons/pieceglade-180.png";
    await picker.setFiles({
      name: path.split("/").at(-1)!,
      mimeType: index === 1 ? "image/webp" : "image/png",
      buffer: readFileSync(path),
    });
    await expect(
      page.getByRole("heading", { name: "Crop your photo" }),
    ).toBeVisible();
    await button(page, "Choose another photo").click();
  }
});

test("revoked approval cannot open a picker before another tab's notification", async ({
  page,
  context,
}) => {
  test.setTimeout(60_000);
  await page.addInitScript(() => {
    const NativeChannel = window.BroadcastChannel;
    window.BroadcastChannel = class extends NativeChannel {
      constructor(name: string) {
        super(name);
        if (name === "pieceglade-play-settings")
          this.addEventListener("message", (event) =>
            event.stopImmediatePropagation(),
          );
      }
    };
  });
  await page.goto("/");
  await button(page, "Set up players").click();
  await button(page, "Add a player").click();
  await page.getByRole("textbox", { name: "Name" }).fill("Mia");
  await button(page, "Create player").click();
  await openCreate(page);
  let opened = 0;
  page.on("filechooser", () => opened++);

  const other = await context.newPage();
  await other.goto("/");
  const setPermission = async (value: "off" | "ask") => {
    await button(other, "Play permissions").click();
    await readingCheck(other);
    await other
      .getByRole("combobox", { name: "Make photo puzzles" })
      .selectOption(value);
    await button(other, "Save permissions").click();
    await expect(
      other.getByRole("dialog", { name: "Play permissions" }),
    ).toBeHidden();
  };
  const switcher = (tab: Page) =>
    tab.getByRole("button", { name: /^Switch player/ });
  const pinSettings = async () => {
    await switcher(other).click();
    await other
      .getByRole("dialog")
      .getByRole("button", { name: "Grown-ups" })
      .click();
  };
  const unlock = async (tab: Page, pin: string) => {
    await tab.getByLabel("Four-digit PIN", { exact: true }).fill(pin);
    await button(tab, "Continue").click();
  };
  const savePin = async (pin: string) => {
    await other.getByLabel("New four-digit PIN").fill(pin);
    await other.getByLabel("Repeat PIN").fill(pin);
    await button(other, "Save PIN").click();
    await expect(other.getByText("Parent PIN saved.")).toBeVisible();
  };
  const verifyRevoked = async () => {
    await expect(button(page, "Open picker")).toBeVisible();
    await button(page, "Open picker").click();
    await expect(
      page.getByText("Photo permission changed. Choose a source again."),
    ).toBeVisible();
    expect(opened).toBe(0);
  };

  await button(page, "From files").click();
  await expect(button(page, "Open picker")).toBeVisible();
  await button(page, "Cancel").click();
  await expect(button(page, "Open picker")).toBeHidden();

  await button(page, "From files").click();
  await expect(button(page, "Open picker")).toBeVisible();
  await setPermission("off");
  await verifyRevoked();
  await button(page, "From files").click();
  await expect(
    page.getByText(/Photo puzzles are off for this player/),
  ).toBeVisible();

  await setPermission("ask");
  await pinSettings();
  await readingCheck(other);
  await button(other, "Set PIN").click();
  await savePin("3672");
  await button(other, "Lock and go back").click();
  await button(other, "Close").click();

  await button(page, "Take a photo").click();
  await unlock(page, "3672");
  await expect(button(page, "Open picker")).toBeVisible();
  await pinSettings();
  await unlock(other, "3672");
  await button(other, "Change PIN").click();
  await savePin("5821");
  await verifyRevoked();

  await button(page, "Take a photo").click();
  await unlock(page, "5821");
  await expect(button(page, "Open picker")).toBeVisible();
  await switcher(page).click();
  await page
    .getByRole("button", { name: /^Guest Play without a profile/ })
    .click();
  await openCreate(page);
  await expect(button(page, "Open picker")).toBeHidden();
  expect(opened).toBe(0);
});
