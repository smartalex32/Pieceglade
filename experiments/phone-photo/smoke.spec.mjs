import { expect, test } from "@playwright/test";
import { columns, count, cutRow, rows, stride } from "./cut.js";
import { fixture } from "./fixture.mjs";

const photoFile = {
  name: "synthetic-12mp.png",
  mimeType: "image/png",
  buffer: fixture(),
};

test("the cut covers the crop with complementary edges and a flat perimeter", () => {
  const width = 3996;
  const height = 2997;
  const pieces = new Int32Array(count * stride);
  for (let row = 0; row < rows; row++) cutRow(pieces, row, width, height);
  expect(count).toBe(4000);
  let area = 0;
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      const offset = (row * columns + column) * stride;
      const [x, y, w, h, top, right, bottom, left] = pieces.subarray(
        offset,
        offset + stride,
      );
      area += w * h;
      if (row === 0 && (y !== 0 || top !== 0))
        throw new Error("Invalid top perimeter");
      if (column === 0 && (x !== 0 || left !== 0))
        throw new Error("Invalid left perimeter");
      if (column === columns - 1) {
        if (x + w !== width || right !== 0)
          throw new Error("Invalid right perimeter");
      } else if (
        pieces[offset + stride] !== x + w ||
        pieces[offset + stride + 7] !== -right ||
        !right
      ) {
        throw new Error("Horizontal neighbours disagree");
      }
      if (row === rows - 1) {
        if (y + h !== height || bottom !== 0)
          throw new Error("Invalid bottom perimeter");
      } else if (
        pieces[offset + columns * stride + 1] !== y + h ||
        pieces[offset + columns * stride + 4] !== -bottom ||
        !bottom
      ) {
        throw new Error("Vertical neighbours disagree");
      }
    }
  }
  expect(area).toBe(width * height);
});

test("cancel after decode, retry successfully, and load only static worker code", async ({
  page,
}) => {
  await page.goto("/");
  const requests = [];
  const workerPolicies = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    // WebKit exposes its local blob read for createImageBitmap as a request event.
    if (url.protocol !== "blob:") {
      requests.push({
        method: request.method(),
        url,
        body: request.postData(),
      });
    }
  });
  page.on("response", (response) => {
    if (response.url().endsWith("/photo-worker.js")) {
      workerPolicies.push(response.headers()["content-security-policy"]);
    }
  });

  await page.getByLabel("Choose a still").setInputFiles(photoFile);
  await page.getByLabel("Pause after decode").check();
  await page.getByRole("button", { name: "Generate" }).click();
  await expect(page.locator("#status")).toHaveText(
    /Paused for the cancel drill/,
  );
  await expect(page.locator("#progress")).toHaveJSProperty("value", 25);
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(page.locator("#status")).toHaveText(/Cancelled/);
  await expect(page.locator("#result")).toBeHidden();
  await page.getByLabel("Pause after decode").uncheck();
  await page.getByRole("button", { name: "Retry", exact: true }).click();
  await expect(page.locator("#status")).toHaveText("Generation complete.");
  await expect(page.locator("#stats")).toContainText(
    "4000 × 3000 source · 4000 × 3000 crop · 4000 pieces",
  );
  await expect(page.locator("#elapsed")).toHaveText(/^[1-9]\d* ms$/);
  await expect(page.locator("#progress")).toHaveJSProperty("value", 100);
  const origin = new URL(page.url()).origin;
  expect(requests.some(({ url }) => url.pathname === "/photo-worker.js")).toBe(
    true,
  );
  for (const { method, url, body } of requests) {
    expect(method).toBe("GET");
    expect(url.origin).toBe(origin);
    expect(["/photo-worker.js", "/cut.js"]).toContain(url.pathname);
    expect(url.search).toBe("");
    expect(body).toBeNull();
  }
  expect(workerPolicies.length).toBeGreaterThan(0);
  for (const policy of workerPolicies)
    expect(policy).toContain("connect-src 'none'");
});

test("simulated budget rejects the full crop and keeps the file for a smaller crop", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByLabel("Choose a still").setInputFiles(photoFile);
  await page.getByLabel("Simulate a 72 MiB").check();
  await page.getByRole("button", { name: "Generate" }).click();
  await expect(page.locator("#status")).toHaveText(/selected budget is 72 MiB/);
  await expect(page.locator("#result")).toBeHidden();
  await page.getByRole("button", { name: "Retry at lower resolution" }).click();
  await expect(page.locator("#status")).toHaveText("Generation complete.");
  await expect(page.locator("#stats")).toContainText(
    "4000 × 3000 source · 2000 × 1500 crop · 4000 pieces",
  );
  await page.getByRole("checkbox", { name: /72 MiB/ }).uncheck();
  await page.getByRole("button", { name: "Retry", exact: true }).click();
  await expect(page.locator("#stats")).toContainText(
    "4000 × 3000 source · 4000 × 3000 crop · 4000 pieces",
  );
});

test("an unreadable photo offers a retry and selecting a valid file recovers", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByLabel("Choose a still").setInputFiles({
    name: "bad.png",
    mimeType: "image/png",
    buffer: Buffer.from("This is not an image."),
  });
  await page.getByRole("button", { name: "Generate" }).click();
  await expect(page.locator("#status")).toHaveText(/could not be decoded/);
  await expect(
    page.getByRole("button", { name: "Retry", exact: true }),
  ).toBeEnabled();
  await page.getByLabel("Choose a still").setInputFiles(photoFile);
  await page.getByRole("button", { name: "Generate" }).click();
  await expect(page.locator("#status")).toHaveText("Generation complete.");
});
