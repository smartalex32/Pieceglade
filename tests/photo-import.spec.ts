import { openHomeSettings } from "./home-settings";
import { readFileSync, writeFileSync } from "node:fs";
import { expect, test, type Page } from "./layout-test";
import { completionComparison } from "../src/completion-comparisons";
import { decodeCompletions, type Completion } from "../src/completions";
import { chooseSetupSize, placeSeeded, playSetup } from "./seeded-helpers";

const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });
const sourceNames = ["Photos", "Camera", "Files"];
const approvedPicker = (page: Page) => page.locator(".photo-open");
const sourceInput = (page: Page) =>
  page.locator(".photo-import input[type=file]");

async function openCreate(page: Page) {
  await page
    .getByRole("navigation")
    .getByRole("button", { name: "Make", exact: true })
    .click();
}

async function openAchievements(page: Page) {
  await button(page, "Journal").click();
  await page
    .locator(".journal-tabs")
    .getByRole("button", { name: "Achievements" })
    .click();
}

async function openPicker(page: Page, source: string) {
  const [picker] = await Promise.all([
    page.waitForEvent("filechooser"),
    button(page, source).click(),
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

async function createPuzzle(page: Page) {
  await button(page, "Create puzzle").click();
  await expect(
    page.getByRole("heading", { name: "Your puzzle is ready" }),
  ).toBeVisible();
}

async function storedPhotos(page: Page) {
  return page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve) => {
      const open = indexedDB.open("pieceglade");
      open.onsuccess = () => resolve(open.result);
    });
    const records = await new Promise<
      import("../src/photo-puzzles").StoredPhoto[]
    >((resolve) => {
      const read = db
        .transaction("guest")
        .objectStore("guest")
        .get("photo-puzzles:guest");
      read.onsuccess = () => resolve(read.result ?? []);
    });
    db.close();
    return Promise.all(
      records.map(async (record) => ({
        grid: record.grid,
        original: Boolean(record.original),
        images: await Promise.all(
          [record.master, ...record.thumbnails].map(async (image) => {
            const bitmap = await createImageBitmap(
              new Blob([image.bytes], { type: image.type }),
            );
            const size = [bitmap.width, bitmap.height];
            bitmap.close();
            return size;
          }),
        ),
      })),
    );
  });
}

// How many stored values are exactly as large as the saved master.
async function masterCopies(page: Page) {
  return page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve) => {
      const open = indexedDB.open("pieceglade");
      open.onsuccess = () => resolve(open.result);
    });
    const all = () =>
      new Promise<unknown[]>((resolve) => {
        const read = db.transaction("guest").objectStore("guest").getAll();
        read.onsuccess = () => resolve(read.result);
      });
    const values = await all();
    const [photo] = await new Promise<
      import("../src/photo-puzzles").StoredPhoto[]
    >((resolve) => {
      const read = db
        .transaction("guest")
        .objectStore("guest")
        .get("photo-puzzles:guest");
      read.onsuccess = () => resolve(read.result);
    });
    db.close();
    const sizeOf = (value: unknown): number =>
      value instanceof ArrayBuffer || value instanceof Blob
        ? Number(
            (value instanceof Blob ? value.size : value.byteLength) ===
              photo.master.bytes.byteLength,
          )
        : value && typeof value === "object"
          ? Object.values(value).reduce<number>(
              (sum, item) => sum + sizeOf(item),
              0,
            )
          : 0;
    return sizeOf(values);
  });
}

// Reads the encoded crop without saving it, then cancels the creation.
async function cropSample(page: Page, hold = false) {
  await page.evaluate(
    (holdCrop) => Object.assign(window, { inspectCrop: true, holdCrop }),
    hold,
  );
  await button(page, "Create puzzle").click();
  if (hold) {
    await expect(page.locator(".photo-editor")).toHaveAttribute(
      "aria-busy",
      "",
    );
    await expect(page.locator(".photo-frame")).toHaveJSProperty("inert", true);
    await expect(page.getByText("Creating your puzzle.")).toBeVisible();
    const canvas = page.locator(".photo-canvas");
    await canvas.dispatchEvent("wheel", { deltaY: -100 });
    await expect(canvas).toHaveAttribute("data-crop", /120 90$/);
    await page.evaluate(() => {
      const held = window as Window & { releaseCrop?: () => void };
      held.releaseCrop?.();
    });
  }
  await page.waitForFunction(() =>
    Boolean((window as Window & { lastCrop?: Blob }).lastCrop),
  );
  const result = await page.evaluate(async () => {
    const { lastCrop } = window as Window & { lastCrop?: Blob };
    const encoded = new Uint8Array(await lastCrop!.arrayBuffer());
    const bitmap = await createImageBitmap(lastCrop!);
    const canvas = document.createElement("canvas");
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext("2d")!;
    ctx.drawImage(bitmap, 0, 0);
    bitmap.close();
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
  await button(page, "Cancel").click();
  await expect(button(page, "Create puzzle")).toBeFocused();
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
      const state = window as Window & {
        inspectCrop?: boolean;
        holdCrop?: boolean;
        lastCrop?: Blob;
        releaseCrop?: () => void;
      };
      if (message && typeof message === "object" && "crop" in message) {
        if (state.inspectCrop) {
          state.inspectCrop = false;
          state.lastCrop = undefined;
          // A mismatched id makes the app ignore this reply.
          message = { ...message, id: -1 };
          this.addEventListener("message", ({ data }) => {
            if (data.id === -1) state.lastCrop = data.jpeg;
          });
        }
        if (state.holdCrop) {
          state.holdCrop = false;
          state.releaseCrop = () => send.call(this, message);
          return;
        }
      }
      send.call(this, message);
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
      "ffd8ffc0000b0813882ee001011100ffda0008010100003f00ffd9",
      /too large/,
    ],
    [
      "truncated.jpg",
      "image/jpeg",
      "ffd8ffc0000b08007800f001011100ffda0008010100003f00ff",
      /could not be read/,
    ],
  ] as const) {
    const picker = await openPicker(page, "Files");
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

  const picker = await openPicker(page, "Photos");
  await picker.setFiles(await taggedPortrait(page));
  await expect(
    page.getByRole("heading", { name: "Crop your photo" }),
  ).toBeFocused();
  const canvas = page.getByRole("application", { name: "Crop area" });
  await expect(canvas).toHaveAttribute("data-crop", /120 90$/);

  const suggested = await cropSample(page, true);
  expect(suggested.head).toEqual([0xff, 0xd8]);
  expect(suggested.markers).not.toContain(0xe1);
  expect(suggested.markers).not.toContain(0xed);
  expect(suggested.markers).not.toContain(0xfe);
  expect([suggested.width, suggested.height]).toEqual([120, 90]);
  expect(suggested.bottom[0]).toBeGreaterThan(120);
  expect(suggested.bottom[2]).toBeLessThan(60);
  await canvas.focus();
  await canvas.press("ArrowUp");
  await expect(page.locator(".photo-crop-moved")).toHaveText("Crop moved up.");
  for (let move = 0; move < 21; move++) await canvas.press("ArrowUp");
  await expect(page.locator(".photo-crop-moved")).toContainText(
    "at the top edge",
  );
  const moved = await cropSample(page);
  expect(moved.top[2]).toBeGreaterThan(150);
  expect(moved.bottom[2]).toBeGreaterThan(150);

  await button(page, "Reset to suggested crop").click();
  await button(page, "Thirds overlay").click();
  await expect(button(page, "Thirds overlay")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.screenshot({
    path: info.outputPath("photo-03-portrait-crop.png"),
    fullPage: true,
  });
  await canvas.press("+");
  await expect(canvas).not.toHaveAttribute("data-crop", /120 90$/);
  await canvas.press("-");
  await expect(canvas).toHaveAttribute("data-crop", /120 90$/);
  await expect(page.getByRole("slider")).toHaveCount(0);
  for (let step = 0; step < 16; step++) await canvas.press("+");
  await expect(canvas).toHaveAttribute("data-crop", /30 23$/);
  await button(page, "Turn photo 90 degrees clockwise").click();
  await expect(canvas).toHaveAttribute("data-crop", /40 30$/);
  await button(page, "Reset to suggested crop").click();
  await expect(canvas).toHaveAttribute("data-crop", /120 90$/);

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

  await button(page, "Home").click();
  await openCreate(page);
  await expect(
    page.getByRole("heading", { name: "Make a puzzle" }),
  ).toBeVisible();
  expect(await databaseRecords(page)).toEqual(before);

  const requestLog = info.outputPath("photo-network.json");
  writeFileSync(requestLog, JSON.stringify(net, null, 2));
  await info.attach("photo-network.json", {
    path: requestLog,
    contentType: "application/json",
  });
  // Returning Home fetches its bundled collection covers after the photo flow.
  const [manifestLine] = readFileSync("dist/sw.js", "utf8").split("\n", 1);
  const { files }: { files: string[] } = JSON.parse(
    manifestLine.slice("const build = ".length, -1),
  );
  const allowedPaths = new Set([
    "/sw.js",
    ...files.map((file) => `/${file}`),
    "/pictures/cosmic-cliffs-1-thumb.webp",
    "/pictures/goldfish-garden-1-thumb.webp",
    "/pictures/snow-cranes-1-thumb.webp",
    "/pictures/water-lilies-1-thumb.webp",
  ]);
  for (const request of net) {
    const url = new URL(request.url);
    expect(url.origin).toBe(new URL(page.url()).origin);
    expect(url.search).toBe("");
    expect(
      allowedPaths.has(url.pathname),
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
  await button(page, "Switch player, current player Guest").click();
  await button(page, "Add a player").click();
  await page.getByRole("textbox", { name: "Name" }).fill("Mia");
  await button(page, "Create player").click();
  await expect(button(page, "Switch player, current player Mia")).toBeVisible();
  await openHomeSettings(page);
  await expect(button(page, "Play permissions")).toBeVisible();

  const setPermission = async (value: string) => {
    await openHomeSettings(page);
    await button(page, "Play permissions").click();
    await readingCheck(page);
    const photoBackups = page.getByRole("combobox", {
      name: "Backups that contain photos",
    });
    await expect(photoBackups).toHaveValue(
      value === "off" ? "grown-ups" : "never",
    );
    if (value === "off") await photoBackups.selectOption("never");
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
  await expect(
    page.getByRole("heading", { name: "Photo puzzles are resting" }),
  ).toBeVisible();
  for (const label of sourceNames)
    await expect(button(page, label)).toBeHidden();
  await button(page, "Grown-up settings").click();
  await expect(page.getByRole("dialog", { name: "Grown-ups" })).toBeVisible();
  await button(page, "Cancel").click();
  expect(opened).toEqual([]);
  await page.screenshot({
    path: info.outputPath("photo-06-off.png"),
    fullPage: true,
  });

  await button(page, "Home").click();
  await setPermission("ask");
  await openCreate(page);
  await button(page, "Photos").click();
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
    await expect(approvedPicker(page)).toBeVisible();
    expect(opened).toHaveLength(index);
    const chooser = page.waitForEvent("filechooser");
    await approvedPicker(page).click();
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
  await button(page, "Switch player, current player Guest").click();
  await button(page, "Add a player").click();
  await page.getByRole("textbox", { name: "Name" }).fill("Mia");
  await button(page, "Create player").click();
  let opened = 0;
  page.on("filechooser", () => opened++);

  const other = await context.newPage();
  await other.goto("/");
  const setPermission = async (value: "off" | "ask") => {
    await openHomeSettings(other);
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
    await expect(approvedPicker(page)).toBeVisible();
    await approvedPicker(page).click();
    await expect(
      page.getByText("Photo permission changed. Choose a source again."),
    ).toBeVisible();
    expect(opened).toBe(0);
  };

  await setPermission("ask");
  await openCreate(page);
  await button(page, "Files").click();
  await readingCheck(page);
  await expect(approvedPicker(page)).toBeVisible();
  await button(page, "Not now").click();
  await expect(approvedPicker(page)).toBeHidden();

  await button(page, "Files").click();
  await readingCheck(page);
  await expect(approvedPicker(page)).toBeVisible();
  await setPermission("off");
  await verifyRevoked();
  await expect(
    page.getByRole("heading", { name: "Photo puzzles are resting" }),
  ).toBeVisible();

  await setPermission("ask");
  await pinSettings();
  await readingCheck(other);
  await button(other, "Set PIN").click();
  await savePin("3672");
  await button(other, "Lock and go back").click();
  await button(other, "Close").click();
  await button(page, "Home").click();
  await openCreate(page);

  await button(page, "Camera").click();
  await unlock(page, "3672");
  await expect(approvedPicker(page)).toBeVisible();
  await pinSettings();
  await unlock(other, "3672");
  await button(other, "Change PIN").click();
  await savePin("5821");
  await verifyRevoked();

  await button(page, "Camera").click();
  await unlock(page, "5821");
  await expect(approvedPicker(page)).toBeVisible();
  await button(page, "Not now").click();
  await switcher(page).click();
  await page
    .getByRole("button", { name: /^Guest Play without a profile/ })
    .click();
  await openCreate(page);
  await expect(approvedPicker(page)).toBeHidden();
  expect(opened).toBe(0);
});

test("saves one crop, then plays two sizes and resumes", async ({
  page,
  context,
}, info) => {
  test.setTimeout(90_000);
  const { gridPresets } = await import("../src/puzzle-grids");
  const { sharpAt } = await import("../src/photo-puzzles");
  for (const [width, height, expected] of [
    [640, 480, 108],
    [3024, 2268, 2000],
  ]) {
    expect(
      gridPresets.filter((grid) => sharpAt({ width, height }, grid)).at(-1)
        ?.count,
    ).toBe(expected);
  }

  await page.addInitScript(() => {
    const state = window as Window & {
      photoTest?: {
        free?: number;
        hold?: boolean;
        fail?: boolean;
        boards: number[][];
      };
    };
    state.photoTest = { boards: [] };
    const estimate = navigator.storage.estimate.bind(navigator.storage);
    navigator.storage.estimate = () => {
      const quota = state.photoTest!.free;
      return quota === undefined
        ? estimate()
        : Promise.resolve({ quota, usage: 0 });
    };
    const send = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function (message, ...options: []) {
      if (message && typeof message === "object" && "crop" in message) {
        if (state.photoTest!.hold) return;
      }
      if (message && typeof message === "object" && "master" in message) {
        if (state.photoTest!.fail) {
          queueMicrotask(() => this.dispatchEvent(new Event("error")));
          return;
        }
        this.addEventListener("message", async ({ data }) => {
          if (!data.output) return;
          const board = await createImageBitmap(data.output.board);
          state.photoTest!.boards.push([board.width, board.height]);
          board.close();
        });
      }
      send.call(this, message, ...options);
    };
  });
  const controls = (settings: {
    free?: number;
    hold?: boolean;
    fail?: boolean;
  }) =>
    page.evaluate(
      (patch) => Object.assign((window as any).photoTest, patch),
      settings,
    );
  const shot = (name: string) =>
    page.screenshot({
      path: info.outputPath(`photo-replay-${name}.png`),
      fullPage: true,
    });
  const requests: { url: string; method: string; body: string | null }[] = [];
  context.on("request", (request) => {
    if (/^https?:/.test(request.url()))
      requests.push({
        url: request.url(),
        method: request.method(),
        body: request.postData(),
      });
  });
  await page.goto("/");
  await page.evaluate(() =>
    navigator.serviceWorker.ready.then(() => undefined),
  );
  await openCreate(page);
  const png = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 1600;
    canvas.height = 1200;
    const ctx = canvas.getContext("2d")!;
    const gradient = ctx.createLinearGradient(0, 0, 1600, 1200);
    gradient.addColorStop(0, "#3d6ab2");
    gradient.addColorStop(0.5, "#ffd47d");
    gradient.addColorStop(1, "#12605a");
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 1600, 1200);
    ctx.fillStyle = "#b04d2a";
    ctx.fillRect(350, 500, 450, 400);
    return canvas.toDataURL().split(",")[1];
  });
  const picker = await openPicker(page, "Files");
  await picker.setFiles({
    name: "local-replay.png",
    mimeType: "image/png",
    buffer: Buffer.from(png, "base64"),
  });
  await expect(page.getByLabel("All sizes")).toHaveCount(0);
  await expect(page.getByLabel("Also keep the uncropped photo")).toHaveCount(0);
  await controls({ free: 1 });
  await button(page, "Create puzzle").click();
  await expect(page.getByText(/There is not enough storage/)).toBeVisible();
  await shot("01-quota");
  await controls({ free: 100_000_000, hold: true });
  await button(page, "Create puzzle").click();
  await button(page, "Cancel").click();
  await expect(page.getByText(/Cancelled/)).toBeVisible();
  expect(await storedPhotos(page)).toEqual([]);
  await controls({ hold: false });
  await createPuzzle(page);
  await shot("02-ready");
  const saved = [
    {
      grid: undefined,
      original: false,
      images: [
        [1600, 1200],
        [480, 360],
        [160, 120],
      ],
    },
  ];
  expect(await storedPhotos(page)).toEqual(saved);
  expect(await page.evaluate(() => (window as any).photoTest.boards)).toEqual(
    [],
  );
  await button(page, "Later").click();
  await page.reload();
  await context.setOffline(true);
  const openCustom = async () => {
    await page
      .getByRole("navigation")
      .getByRole("button", { name: "Puzzles", exact: true })
      .click();
    // Puzzles reopens on Custom if that is where the player left it.
    const tile = page.locator('[data-collection="custom"]');
    const photo = button(page, "Photo puzzle");
    await expect(tile.or(photo)).toBeVisible();
    if (await tile.isVisible()) await tile.click();
    await photo.click();
  };
  const board = page.getByRole("button", { name: "Puzzle board" });
  const boards = () =>
    page.evaluate(() => (window as any).photoTest.boards as number[][]);

  await openCustom();
  await chooseSetupSize(page, 750);
  await shot("03-size-picker");
  await controls({ fail: true });
  await playSetup(page);
  await expect(page.locator(".picture-feedback")).toContainText(
    "Couldn’t prepare the photo",
  );
  await controls({ fail: false });
  await button(page, "Photo puzzle").click();
  await chooseSetupSize(page, 750);
  await playSetup(page);
  await expect(board).toBeEnabled();
  await expect.poll(boards).toEqual([[1600, 1200]]);
  const large = await board.getAttribute("data-cut");
  await shot("04-larger-offline");

  await button(page, "Home").click();
  await openCustom();
  await button(page, "Change size").click();
  await chooseSetupSize(page, 4);
  await playSetup(page);
  await expect(board).toBeEnabled();
  await expect.poll(boards).toEqual([
    [1600, 1200],
    [1024, 768],
  ]);
  await expect(board).not.toHaveAttribute("data-cut", large!);

  await page.reload();
  await openCustom();
  await button(page, "Resume attempt 1").click();
  await expect(board).toBeEnabled();
  await expect(board).toHaveAttribute("data-cut", large!);
  expect(await storedPhotos(page)).toEqual(saved);
  expect(await masterCopies(page)).toBe(1);
  expect(
    requests.every(
      ({ url, method, body }) =>
        new URL(url).origin === new URL(page.url()).origin &&
        method === "GET" &&
        body === null &&
        !url.includes("local-replay"),
    ),
  ).toBe(true);
});

for (const height of [606, 654]) {
  test(`crop actions fit iPad landscape at 1133×${height}`, async ({
    page,
  }, info) => {
    test.skip(info.project.name !== "tablet", "iPad landscape only");
    await page.setViewportSize({ width: 1133, height });
    await page.goto("/");
    await openCreate(page);
    await (
      await openPicker(page, "Photos")
    ).setFiles(await taggedPortrait(page));
    const canvas = page.getByRole("application", { name: "Crop area" });
    await expect(canvas).toBeVisible();
    for (const control of [
      button(page, "Reset to suggested crop"),
      button(page, "Turn photo 90 degrees clockwise"),
      button(page, "Thirds overlay"),
      button(page, "Create puzzle"),
      button(page, "Choose another photo"),
      canvas,
    ])
      await expect(control).toBeInViewport({ ratio: 1 });
    expect(
      await page.evaluate(
        () =>
          document.documentElement.scrollHeight <= innerHeight &&
          document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    expect((await canvas.boundingBox())!.height).toBeGreaterThan(250);

    const before = (await canvas.getAttribute("data-crop"))!;
    const box = (await canvas.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2, box.y, { steps: 4 });
    await page.mouse.up();
    await expect(canvas).not.toHaveAttribute("data-crop", before);
    await button(page, "Reset to suggested crop").click();
    // Dragging a corner of the bright frame resizes the crop.
    const full = (await canvas.boundingBox())!;
    const [x, y, width, frameHeight] = before.split(" ").map(Number);
    const unit = full.width / 120;
    await page.mouse.move(
      full.x + (x + width) * unit - 4,
      full.y + (y + frameHeight) * unit - 4,
    );
    await page.mouse.down();
    await page.mouse.move(
      full.x + (x + width / 2) * unit,
      full.y + (y + frameHeight / 2) * unit,
      { steps: 4 },
    );
    await page.mouse.up();
    await expect
      .poll(async () =>
        Number((await canvas.getAttribute("data-crop"))!.split(" ")[2]),
      )
      .toBeLessThan(width);
    const fits = async (name: string) => {
      for (const control of [
        button(page, "Reset to suggested crop"),
        button(page, "Create puzzle"),
        page.locator(".photo-replace"),
        canvas,
      ])
        await expect(control).toBeInViewport({ ratio: 1 });
      expect(
        await page.evaluate(
          () => document.documentElement.scrollHeight <= innerHeight,
        ),
      ).toBe(true);
      await page.screenshot({
        path: info.outputPath(`${name}-${height}.png`),
      });
    };
    await fits("normal");
    await button(page, "Thirds overlay").click();
    await canvas.focus();
    await canvas.press("ArrowDown");
    await fits("thirds-pressed");

    await page.evaluate(() => {
      const send = Worker.prototype.postMessage;
      Worker.prototype.postMessage = function (message: unknown) {
        const hold = (window as Window & { holdCrop?: boolean }).holdCrop;
        if (hold && message && typeof message === "object" && "crop" in message)
          return;
        send.call(this, message);
      };
      Object.assign(window, { holdCrop: true });
    });
    await button(page, "Create puzzle").click();
    await expect(page.getByText("Creating your puzzle.")).toBeVisible();
    await fits("creating");
    await button(page, "Cancel").click();

    // Patched on the prototype: WebKit can drop properties set on
    // navigator.storage itself.
    await page.evaluate(() => {
      const storage = StorageManager.prototype;
      Object.assign(window, {
        holdCrop: false,
        realEstimate: storage.estimate,
      });
      storage.estimate = () => Promise.resolve({ quota: 1, usage: 0 });
    });
    await button(page, "Create puzzle").click();
    await expect(page.getByText(/There is not enough storage/)).toBeInViewport({
      ratio: 1,
    });
    await fits("quota");
    await page.evaluate(() => {
      StorageManager.prototype.estimate = (window as any).realEstimate;
    });
    await createPuzzle(page);
    await page.screenshot({ path: info.outputPath(`ready-${height}.png`) });
    await button(page, "Play now").click();
    await expect(page.locator(".puzzle-setup[open]")).toBeVisible();
    await page.screenshot({ path: info.outputPath(`sizes-${height}.png`) });
  });
}

// Real devices this narrow get the rotate notice (orientation.spec.ts); this
// reaches the layout only through the test fixture's compact-layout fallback.
test("crop fits portrait and reflows with large text", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "tablet-portrait", "Tablet portrait only");
  await page.setViewportSize({ width: 810, height: 1080 });
  await page.goto("/");
  await openCreate(page);
  await (await openPicker(page, "Photos")).setFiles(await taggedPortrait(page));
  const canvas = page.getByRole("application", { name: "Crop area" });
  const actions = [
    button(page, "Turn photo 90 degrees clockwise"),
    button(page, "Create puzzle"),
    button(page, "Choose another photo"),
  ];
  for (const control of [canvas, ...actions])
    await expect(control).toBeInViewport({ ratio: 1 });
  expect((await canvas.boundingBox())!.height).toBeGreaterThan(300);
  await page.screenshot({ path: info.outputPath("portrait-810.png") });

  for (const [width, height] of [
    [810, 1080],
    [1133, 606],
  ]) {
    await page.setViewportSize({ width, height });
    await page.evaluate(() => {
      document.documentElement.style.fontSize = "200%";
    });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    for (const control of actions) {
      await control.scrollIntoViewIfNeeded();
      await expect(control).toBeInViewport({ ratio: 1 });
      await control.click({ trial: true });
    }
    await page.screenshot({
      path: info.outputPath(`large-text-${width}x${height}.png`),
      fullPage: true,
    });
  }
});

test("shared Settings on Make keep an unsaved crop", async ({ page }) => {
  await page.goto("/");
  await button(page, "Switch player, current player Guest").click();
  await button(page, "Add a player").click();
  await page.getByRole("textbox", { name: "Name" }).fill("Mia");
  await button(page, "Create player").click();
  await openCreate(page);
  await (await openPicker(page, "Photos")).setFiles(await taggedPortrait(page));
  const thirds = button(page, "Thirds overlay");
  await thirds.click();

  await openHomeSettings(page);
  await page.getByRole("button", { name: /^Play permissions/ }).click();
  await readingCheck(page);
  await button(page, "Save permissions").click();
  await expect(thirds).toHaveAttribute("aria-pressed", "true");

  await openHomeSettings(page);
  await page.getByRole("button", { name: /^Offline collections/ }).click();
  await readingCheck(page);
  await button(page, "Back").click();
  await expect(thirds).toHaveAttribute("aria-pressed", "true");
  await expect(
    page.getByRole("button", { name: /^Offline collections/ }),
  ).toBeFocused();
  await createPuzzle(page);
});

test("shares only after consent and removes photo bytes across profiles and stale tabs", async ({
  page,
  context,
}, info) => {
  test.setTimeout(90_000);
  const visits: { url: string; method: string; body: string | null }[] = [];
  context.on("request", (request) => {
    if (request.url().startsWith("http"))
      visits.push({
        url: request.url(),
        method: request.method(),
        body: request.postData(),
      });
  });
  const switcher = (tab: Page) =>
    tab.getByRole("button", { name: /^Switch player/ });
  const player = (tab: Page, name: string) =>
    tab
      .getByRole("dialog")
      .getByRole("button", { name: new RegExp(`^${name} `) });
  const shot = (name: string) =>
    page.screenshot({
      path: info.outputPath(`family-photo-${name}.png`),
      fullPage: true,
    });
  const add = async (name: string) => {
    await button(page, "Add a player").click();
    await page.getByRole("textbox", { name: "Name" }).fill(name);
    await button(page, "Create player").click();
    await expect(switcher(page)).toContainText(name);
  };
  const switchTo = async (tab: Page, name: string) => {
    await switcher(tab).click();
    await player(tab, name).click();
    await expect(switcher(tab)).toContainText(name);
  };
  const photoButton = (tab: Page) => button(tab, "Photo puzzle");
  const manage = async () => {
    const seeAll = button(page, "See all");
    if (await seeAll.isVisible()) await seeAll.click();
    await page.getByRole("button", { name: /^Manage photo:/ }).click();
  };
  const startPhoto = async (tab: Page) => {
    await photoButton(tab).click();
    await playSetup(tab);
    await expect(
      tab.getByRole("button", { name: "Puzzle board" }),
    ).toBeEnabled();
  };

  await page.goto("/");
  await button(page, "Switch player, current player Guest").click();
  await add("Mia");
  await switcher(page).click();
  await add("Noah");
  await switchTo(page, "Mia");
  await openCreate(page);
  await (await openPicker(page, "Photos")).setFiles(await taggedPortrait(page));
  await shot("01-crop");
  await createPuzzle(page);
  await button(page, "Later").click();
  // Earlier versions could keep the uncropped photo; give this record one.
  await page.evaluate(async () => {
    const canvas = document.createElement("canvas");
    canvas.width = 120;
    canvas.height = 240;
    canvas.getContext("2d")!.fillRect(0, 0, 120, 120);
    const jpeg = await new Promise<Blob>((resolve) =>
      canvas.toBlob((blob) => resolve(blob!), "image/jpeg"),
    );
    const original = { bytes: await jpeg.arrayBuffer(), type: jpeg.type };
    const db = await new Promise<IDBDatabase>((resolve) => {
      const open = indexedDB.open("pieceglade");
      open.onsuccess = () => resolve(open.result);
    });
    await new Promise<void>((resolve, reject) => {
      const write = db.transaction("guest", "readwrite");
      const cursor = write.objectStore("guest").openCursor();
      cursor.onsuccess = () => {
        const row = cursor.result;
        if (!row) return;
        if (String(row.key).startsWith("photo-puzzles:"))
          row.update(
            row.value.map((photo: object) => ({ ...photo, original })),
          );
        row.continue();
      };
      write.oncomplete = () => resolve();
      write.onabort = () => reject(write.error);
    });
    db.close();
  });
  await button(page, "See all").click();
  await expect(photoButton(page)).toBeVisible();

  const stored = await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve) => {
      const open = indexedDB.open("pieceglade");
      open.onsuccess = () => resolve(open.result);
    });
    const values = await new Promise<unknown[]>((resolve) => {
      const all = db.transaction("guest").objectStore("guest").getAll();
      all.onsuccess = () => resolve(all.result);
    });
    db.close();
    const photo = values
      .filter(Array.isArray)
      .flat()
      .find((entry) => entry?.id?.startsWith("photo-"));
    const image = await createImageBitmap(
      new Blob([photo.original.bytes], { type: photo.original.type }),
    );
    // The seeded original is raw canvas output; the app wrote the master.
    const text = new TextDecoder().decode(photo.master.bytes);
    const size = [image.width, image.height];
    image.close();
    return {
      id: photo.id as string,
      size,
      containsMetadata: /Exif|portrait-fixture/.test(text),
    };
  });
  expect(stored.size).toEqual([120, 240]);
  expect(stored.containsMetadata).toBe(false);

  await switchTo(page, "Noah");
  // Mia's private photo gives Noah no Custom card.
  await page
    .getByRole("navigation")
    .getByRole("button", { name: "Puzzles", exact: true })
    .click();
  await expect(page.locator('[data-collection="favourites"]')).toBeVisible();
  await expect(page.locator('[data-collection="custom"]')).toHaveCount(0);
  await openCreate(page);
  await expect(page.getByText("No photo puzzles saved yet")).toBeVisible();
  await expect(button(page, "See all")).toBeHidden();
  await expect(photoButton(page)).toHaveCount(0);
  await switchTo(page, "Mia");
  await openCreate(page);
  await manage();
  await button(page, "Share with the family").click();
  await expect(button(page, "Cancel")).toBeFocused();
  await shot("02-share-consent");
  await button(page, "Cancel").click();
  await expect(
    page.getByRole("heading", { name: "Family photos" }),
  ).toHaveCount(0);
  await manage();
  await button(page, "Share with the family").click();
  await button(page, "Share with the family").click();
  await expect(page.getByRole("dialog", { name: "Grown-ups" })).toBeVisible();
  await readingCheck(page);
  await expect(
    page.getByRole("heading", { name: "Family photos" }),
  ).toBeVisible();
  // A shared photo offers no delete action to anyone but its owner.
  await switchTo(page, "Noah");
  await page
    .getByRole("navigation")
    .getByRole("button", { name: "Puzzles", exact: true })
    .click();
  await page.locator('[data-collection="custom"]').click();
  await photoButton(page).click();
  const offline = page.locator(".puzzle-setup[open] .puzzle-offline");
  await expect(offline).toContainText("On this device");
  await expect(offline.getByRole("button")).toHaveCount(0);
  await shot("non-owner");
  await button(page, "Back").click();
  await switchTo(page, "Mia");
  await openCreate(page);
  await button(page, "See all").click();
  await startPhoto(page);
  for (let piece = 0; piece < 4; piece++) await placeSeeded(page, piece);
  await expect(page.locator(".finish")).toBeVisible();
  await page.getByRole("button", { name: "Favourite Photo puzzle" }).click();
  await button(page, "Home").click();

  const journal = (tab: Page) => tab.locator(".journal");
  const journalMetric = (tab: Page, label: string) =>
    journal(tab)
      .locator(".journal-metrics div")
      .filter({ has: tab.getByText(label, { exact: true }) })
      .locator("dd");
  const openJournal = async (tab: Page) => {
    await button(tab, "Journal").click();
    await journal(tab)
      .getByRole("button", { name: "History", exact: true })
      .click();
    await journal(tab)
      .getByRole("button", { name: "Gallery", exact: true })
      .click();
  };
  await openJournal(page);
  await expect(journal(page).locator(".journal-gallery img")).toHaveCount(1);
  await button(page, "Overview").click();
  await expect(journalMetric(page, "Photo puzzles created")).toHaveText("1");
  await expect(journalMetric(page, "Saved photo puzzles")).toHaveText("1");
  await button(page, "Home").click();

  // The pre-feature update journal included photo assets and table snapshots.
  await page.evaluate(async (photo) => {
    const db = await new Promise<IDBDatabase>((resolve) => {
      const open = indexedDB.open("pieceglade");
      open.onsuccess = () => resolve(open.result);
    });
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction("guest", "readwrite");
      const store = transaction.objectStore("guest");
      const snapshot: [IDBValidKey, unknown][] = [];
      const cursor = store.openCursor();
      cursor.onsuccess = () => {
        const row = cursor.result;
        if (!row)
          store.put({ migration: 1, snapshot }, "pieceglade:update-journal");
        else {
          if (
            typeof row.key === "string" &&
            /^(photo-puzzles|table):/.test(row.key)
          )
            snapshot.push([row.key, row.value]);
          if (
            typeof row.key === "string" &&
            row.key.startsWith("completions:")
          ) {
            const records = row.value.records as Record<string, Completion>;
            const first = Object.values(records).find(
              ({ artwork }) => artwork === photo,
            );
            if (first) {
              const activity = (
                activeMs: number,
              ): NonNullable<Completion["activity"]> => ({
                fullyTimed: true,
                highestHelp: "Light",
                sessions: [
                  {
                    startedAt: Date.UTC(2026, 0, 1),
                    activeMs,
                    days: { "2026-01-01": activeMs },
                  },
                ],
              });
              row.update({
                ...row.value,
                records: {
                  ...records,
                  [first.attemptId]: { ...first, activity: activity(60_000) },
                  later: {
                    ...first,
                    attemptId: "later",
                    artwork: "dino-valley-1",
                    artworkVersion: "dino-valley-1",
                    finishedAt: first.finishedAt! + 120_000,
                    activity: activity(120_000),
                  },
                },
              });
            }
          }
          row.continue();
        }
      };
      transaction.oncomplete = () => resolve();
      transaction.onabort = () => reject(transaction.error);
    });
    db.close();
  }, stored.id);
  await page.reload();
  await openHomeSettings(page);
  await expect(button(page, "Play permissions")).toBeVisible();
  const checkpoint = (await databaseRecords(page)).find(
    (row) => row && typeof row === "object" && "snapshot" in row,
  );
  expect(JSON.stringify(checkpoint)).not.toContain(stored.id);

  const expectNoRecordImprovement = async () => {
    const store = (await databaseRecords(page)).find(
      (value) =>
        (value as { records?: Record<string, Completion> })?.records?.later,
    );
    const history = [...decodeCompletions(store).values()];
    expect(history.map(({ artwork }) => artwork)).toEqual([
      stored.id,
      "dino-valley-1",
    ]);
    expect(
      completionComparison(history[0], history, true)?.comparableRecord,
    ).toEqual({ improvementMs: undefined, priorFinishedAt: undefined });
    expect(
      completionComparison(history[1], history, true)?.comparableRecord,
    ).toBeUndefined();
    const best = page
      .locator(".achievement-family")
      .filter({ hasText: "Personal Best" });
    await expect(best.locator("summary")).toContainText("0 of 1");
  };
  await openAchievements(page);
  await expectNoRecordImprovement();
  const expectPictureRecordOnly = async () => {
    await button(page, "Table").click();
    const later = journal(page)
      .getByRole("row")
      .filter({ hasText: "Dino Valley" });
    await expect(
      later.getByRole("cell", { name: "Picture record", exact: true }),
    ).toBeVisible();
    await expect(later).not.toContainText("Comparable record");
  };
  await openJournal(page);
  await expectPictureRecordOnly();
  await button(page, "Stickers").click();

  const seedPhotoUndoCopies = () =>
    page.evaluate(async () => {
      const open = indexedDB.open("pieceglade");
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        open.onsuccess = () => resolve(open.result);
        open.onerror = () => reject(open.error);
      });
      try {
        await new Promise<void>((resolve, reject) => {
          const tx = db.transaction("guest", "readwrite");
          const store = tx.objectStore("guest");
          const read = store.get("players");
          read.onsuccess = () => {
            const keys = (read.result.profiles as { id: string }[]).map(
              ({ id }) => `photo-puzzles:${id}`,
            );
            const photos = store.get(`photo-puzzles:${read.result.active}`);
            photos.onsuccess = () => {
              const before = keys.map((key) => [key, photos.result]);
              const undo = { expires: Date.now() + 10_000, before };
              store.put(undo, "backup-merge-safety");
              store.put(
                {
                  migration: 1,
                  snapshot: [
                    ...before,
                    ["backup-merge-safety", undo],
                    ["unrelated", "keep-me"],
                  ],
                },
                "pieceglade:update-journal",
              );
            };
          };
          tx.oncomplete = () => resolve();
          tx.onabort = () => reject(tx.error);
        });
      } finally {
        db.close();
      }
    });
  const photoUndoRecords = async () => {
    const rows = await databaseRecords(page);
    return {
      safety: rows.find(
        (row) => row && typeof row === "object" && "before" in row,
      ),
      journal: rows.find(
        (row) => row && typeof row === "object" && "snapshot" in row,
      ),
    };
  };
  const expectCopiesPurged = async () => {
    expect(await photoUndoRecords()).toEqual({
      safety: undefined,
      journal: { migration: 1, snapshot: [["unrelated", "keep-me"]] },
    });
  };
  await seedPhotoUndoCopies();
  expect((await photoUndoRecords()).safety).toBeDefined();
  await button(page, "Home").click();
  await openHomeSettings(page);
  await button(page, "Play permissions").click();
  await readingCheck(page);
  await page.getByLabel("Make photo puzzles").selectOption("off");
  await page.getByLabel("Keep uncropped photos saved earlier").uncheck();
  await expect(
    page.getByLabel(/Remove kept uncropped photos/),
  ).not.toBeChecked();
  await shot("03-permissions");
  await button(page, "Save permissions").click();
  await expect(
    page.getByRole("dialog", { name: "Play permissions" }),
  ).toBeVisible();
  await page.getByLabel(/Remove kept uncropped photos/).check();
  await button(page, "Save permissions").click();
  await expect(
    page.getByRole("dialog", { name: "Play permissions" }),
  ).toBeHidden();
  const savedPhotos = (values: unknown[]) =>
    values
      .filter(Array.isArray)
      .flat()
      .filter((entry) => entry?.id === stored.id);
  expect(savedPhotos(await databaseRecords(page))[0].original).toBeUndefined();
  await expectCopiesPurged();
  await openCreate(page);
  await button(page, "See all").click();
  await expect(photoButton(page)).toBeVisible();
  await button(page, "Home").click();

  const other = await context.newPage();
  await other.addInitScript(() => {
    const photoUrls: string[] = [];
    Object.assign(window, { photoUrls });
    const create = URL.createObjectURL;
    URL.createObjectURL = (blob) => {
      const url = create(blob);
      if (blob instanceof Blob && blob.type.startsWith("image/"))
        photoUrls.push(url);
      return url;
    };
  });
  await other.goto("/");
  await switchTo(other, "Noah");
  await openAchievements(other);
  const noahPhotographer = other
    .locator(".achievement-family")
    .filter({ hasText: "Photographer" });
  await expect(noahPhotographer.locator("summary")).toContainText("0 of 1");
  await openJournal(other);
  await expect(
    journal(other)
      .getByRole("status")
      .filter({ hasText: "No matching finishes." }),
  ).toBeVisible();
  await expect(journal(other).locator(".journal-body img")).toHaveCount(0);
  await button(other, "Overview").click();
  await expect(journalMetric(other, "Photo puzzles created")).toHaveText("0");
  await button(other, "Puzzles").click();
  await other.locator('[data-collection="custom"]').click();
  await expect(
    other.getByRole("heading", { name: "Family photos" }),
  ).toBeVisible();
  await other.screenshot({
    path: info.outputPath("family-photo-06-library.png"),
    fullPage: true,
  });
  await startPhoto(other);
  const boardUrls = await other.evaluate(
    () => (window as Window & { photoUrls?: string[] }).photoUrls ?? [],
  );
  expect(boardUrls.length).toBeGreaterThanOrEqual(3);
  const decodedPhotoUrls = () =>
    other.evaluate(
      (urls) =>
        Promise.all(
          urls.map(async (url) => {
            const image = new Image();
            image.src = url;
            return image.decode().then(
              () => true,
              () => false,
            );
          }),
        ),
      boardUrls,
    );
  expect(await decodedPhotoUrls()).toContain(true);
  const states = await databaseRecords(page);
  const attempts = states.flatMap((row) => {
    const table = row as {
      current?: { artwork: string; id: string; placed: number[] };
    };
    return table?.current?.artwork === stored.id ? [table.current] : [];
  });
  expect(attempts.map(({ placed }) => placed.length).sort()).toEqual([0, 4]);
  expect(new Set(attempts.map(({ id }) => id)).size).toBe(2);

  // Select Mia in the owner tab while Noah keeps playing in the other tab.
  await switchTo(page, "Noah");
  await switchTo(page, "Mia");
  await openCreate(page);
  await seedPhotoUndoCopies();
  const beforeDelete = await photoUndoRecords();
  expect(beforeDelete.safety).toBeDefined();
  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (value, key) {
      const request = put.call(this, value, key);
      if (
        typeof key === "string" &&
        key.startsWith("table:") &&
        !value.current
      ) {
        IDBObjectStore.prototype.put = put;
        this.transaction.abort();
      }
      return request;
    };
  });
  await manage();
  await button(page, "Delete photo puzzle").click();
  await expect(button(page, "Cancel")).toBeFocused();
  await shot("04-delete-confirmation");
  await button(page, "Delete photo puzzle").click();
  await readingCheck(page);
  await expect(
    page
      .getByRole("dialog", { name: "Delete photo puzzle?" })
      .getByRole("status"),
  ).not.toBeEmpty();
  expect(savedPhotos(await databaseRecords(page))).toHaveLength(1);
  expect(await photoUndoRecords()).toEqual(beforeDelete);
  await expect(
    other.getByRole("button", { name: "Puzzle board" }),
  ).toBeVisible();

  await button(page, "Delete photo puzzle").click();
  await readingCheck(page);
  await expect(photoButton(page)).toHaveCount(0);
  await expect(other.getByRole("button", { name: "Puzzle board" })).toHaveCount(
    0,
  );
  expect(await decodedPhotoUrls()).not.toContain(true);
  await expectCopiesPurged();
  await page.reload();
  const forbidden = await databaseRecords(page);
  expect(savedPhotos(forbidden)).toHaveLength(0);
  const references: unknown[] = [];
  function collect(value: unknown) {
    if (value === null || typeof value !== "object") return;
    if ("artwork" in value && value.artwork === stored.id)
      references.push(value);
    for (const child of Object.values(value)) collect(child);
  }
  collect(forbidden);
  expect(references).toEqual([
    expect.objectContaining({
      photoDeleted: true,
      pieces: 4,
      finishedAt: expect.any(Number),
    }),
  ]);
  expect(references[0]).not.toHaveProperty("photoColours");
  expect(forbidden.filter(Array.isArray).flat()).not.toContain(stored.id);
  await button(page, "Stickers").click();
  await expect(
    page.getByText(/Photo puzzle \(deleted\) · 4 pieces/),
  ).toBeVisible();
  await openAchievements(page);
  const photographer = page
    .locator(".achievement-family")
    .filter({ hasText: "Photographer" });
  await photographer.locator("summary").click();
  await expect(
    photographer.getByText(/Earned.*Photo puzzle \(deleted\).*Created/),
  ).toBeVisible();
  await expect(
    photographer.getByText(/Earned.*Photo puzzle \(deleted\).*Attempt 1/),
  ).toBeVisible();
  await expectNoRecordImprovement();
  await openJournal(page);
  await journal(page).getByLabel("Photos only").check();
  await expect(journal(page).locator(".journal-text-finishes")).toContainText(
    "Photo puzzle (deleted) · 4 pieces",
  );
  await expect(
    journal(page)
      .locator(".journal-body")
      .locator("img, [data-view], .save-picture"),
  ).toHaveCount(0);
  await shot("05-text-only-finish");
  await journal(page).getByLabel("Photos only").uncheck();
  await expectPictureRecordOnly();
  await button(page, "Overview").click();
  await expect(journalMetric(page, "Photo puzzles created")).toHaveText("1");
  await expect(journalMetric(page, "Saved photo puzzles")).toHaveText("0");
  expect(
    await page.evaluate(async (id) => {
      for (const key of await caches.keys()) {
        if (
          (await (await caches.open(key)).keys()).some(
            ({ url }) => url.includes(id) || url.startsWith("blob:"),
          )
        )
          return false;
      }
      return true;
    }, stored.id),
  ).toBe(true);
  await info.attach("family-photo-network.json", {
    body: JSON.stringify(visits, null, 2),
    contentType: "application/json",
  });
  expect(
    visits.every(
      ({ url, method, body }) =>
        new URL(url).origin === new URL(page.url()).origin &&
        method === "GET" &&
        body === null &&
        !url.includes(stored.id) &&
        !url.includes("portrait-fixture"),
    ),
  ).toBe(true);
});

test("Photos accepts a compact JPEG from a 48-megapixel camera", async ({
  page,
}, info) => {
  await page.goto("/");
  await openCreate(page);
  const photo = readFileSync(
    new URL("./fixtures/48mp-photo.jpg", import.meta.url),
  );
  expect(photo.length).toBeLessThan(1024 * 1024);
  const picker = await openPicker(page, "Photos");
  await picker.setFiles({
    name: "48mp-photo.jpg",
    mimeType: "image/jpeg",
    buffer: photo,
  });
  await expect(
    page.getByRole("heading", { name: "Crop your photo" }),
  ).toBeVisible({ timeout: 15_000 });
  await page.screenshot({
    path: info.outputPath("48mp-crop.png"),
    scale: "css",
  });
  await createPuzzle(page);
  expect((await storedPhotos(page))[0].images[0]).toEqual([4032, 3024]);
});

test("the owner deletes a photo and its save from the puzzle screen", async ({
  page,
}, info) => {
  await page.goto("/");
  await openCreate(page);
  await (await openPicker(page, "Photos")).setFiles(await taggedPortrait(page));
  await createPuzzle(page);
  await button(page, "Play now").click();
  await playSetup(page);
  await expect(
    page.getByRole("button", { name: "Puzzle board" }),
  ).toBeEnabled();
  await button(page, "Home").click();
  await page
    .getByRole("navigation")
    .getByRole("button", { name: "Puzzles", exact: true })
    .click();
  await page.locator('[data-collection="custom"]').click();
  await button(page, "Photo puzzle").click();
  const trash = button(page, "Delete photo puzzle: Photo puzzle");
  const confirm = page.getByRole("dialog", { name: "Delete photo puzzle?" });
  await page.screenshot({ path: info.outputPath("owner-attempts.png") });
  await trash.click();
  await expect(confirm).not.toContainText("uncropped");
  await page.screenshot({ path: info.outputPath("delete-confirm.png") });
  await confirm.getByRole("button", { name: "Cancel" }).click();
  await expect(trash).toBeFocused();
  expect(await storedPhotos(page)).toHaveLength(1);
  await trash.click();
  await confirm.getByRole("button", { name: "Delete photo puzzle" }).click();
  await readingCheck(page);
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  await expect(page.locator('[data-collection="custom"]')).toHaveCount(0);
  expect(await storedPhotos(page)).toEqual([]);
  // Only the anonymous "photo-deleted" achievement marker may remain.
  expect(JSON.stringify(await databaseRecords(page))).not.toMatch(
    /photo-[a-f0-9]{32}/,
  );
});
