// Run against the URL of the static trial. See README.md.
const assert = require("node:assert/strict");
const path = require("node:path");
const { chromium, webkit } = require("playwright");

async function run() {
  const engine = process.env.ENGINE === "webkit" ? webkit : chromium;
  const browser = await engine.launch(
    engine === chromium ? { channel: "chrome" } : {},
  );
  try {
    const context = await browser.newContext({
      viewport: { width: 1180, height: 820 },
    });
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const url = process.env.TRIAL_URL ?? "http://localhost:8765/";
    const heading = page.locator("h1");
    const message = page.locator("#save-message");
    const empty = page.locator("#empty-actions");
    const detail = page.locator("#save-detail");

    await page.goto(url);
    await page
      .getByRole("heading", {
        name: "Nothing saved in this browser or app yet",
      })
      .waitFor();
    await page.getByText("Ready for offline test", { exact: true }).waitFor();
    assert.match(await page.locator("#mode").textContent(), /Browser tab/);
    const firstVisit = [
      await heading.textContent(),
      await detail.textContent(),
      await empty.innerText(),
    ];
    if (process.env.TRIAL_SCREENSHOT)
      await page.screenshot({ path: process.env.TRIAL_SCREENSHOT });

    await page.getByRole("button", { name: "Request persistence" }).click();
    await page.waitForFunction(() =>
      /^(Granted|Not granted|Unavailable|Error)/.test(
        document.getElementById("request-result").textContent,
      ),
    );
    await page.getByRole("button", { name: "Start fresh" }).click();
    await page.getByText("Test save created.", { exact: true }).waitFor();
    assert.match(await detail.textContent(), /0 test moves/);
    const secondTab = await context.newPage();
    await secondTab.goto(url);
    await secondTab.getByRole("heading", { name: "Test save found" }).waitFor();

    await Promise.all([
      page.getByRole("button", { name: "Record a test move" }).click(),
      secondTab.getByRole("button", { name: "Record a test move" }).click(),
    ]);
    await message.getByText("Test move saved.").waitFor();
    await secondTab.getByText("Test move saved.", { exact: true }).waitFor();
    await secondTab.close();

    await page.reload();
    await page.getByText(/2 test moves/).waitFor();
    const retained = await detail.textContent();
    await context.setOffline(true);
    await page.reload();
    await page.getByText(/2 test moves/).waitFor();
    assert.equal(await detail.textContent(), retained);
    await context.setOffline(false);

    // Controlled database removal. This does not simulate eviction timing.
    await page.evaluate(
      () =>
        new Promise((resolve, reject) => {
          const request = indexedDB.deleteDatabase(
            "pieceglade-safari-storage-trial",
          );
          request.onsuccess = resolve;
          request.onerror = () => reject(request.error);
          request.onblocked = () =>
            reject(new Error("Test database removal was blocked"));
        }),
    );
    await page.reload();
    await page.getByRole("heading", { name: firstVisit[0] }).waitFor();
    assert.deepEqual(
      [
        await heading.textContent(),
        await detail.textContent(),
        await empty.innerText(),
      ],
      firstVisit,
    );

    const file = page.locator("#backup");
    await file.setInputFiles({
      name: "invalid.json",
      mimeType: "application/json",
      buffer: Buffer.from('{"version":2}'),
    });
    await page
      .getByText("Choose the JSON backup fixture for this experiment.", {
        exact: true,
      })
      .waitFor();

    const fixture = path.join(__dirname, "recovery-fixture.json");
    await file.setInputFiles(fixture);
    await page.getByText(/recovery-fixture · 17 test moves/).waitFor();
    await page.getByRole("button", { name: "Cancel" }).click();
    await page.reload();
    await page.getByRole("heading", { name: firstVisit[0] }).waitFor();

    // A stale empty screen or preview must not replace data written by another tab.
    const writer = await context.newPage();
    await writer.goto(url);
    await writer.getByRole("button", { name: "Start fresh" }).click();
    await writer.getByText("Test save created.", { exact: true }).waitFor();
    await file.setInputFiles(fixture);
    await page.getByRole("button", { name: "Restore test save" }).click();
    await page.getByText(/A test save already exists/).waitFor();
    await page.getByRole("button", { name: "Check save again" }).click();
    await page.getByText(/0 test moves/).waitFor();
    assert.equal(
      await detail.textContent(),
      await writer.locator("#save-detail").textContent(),
    );

    const cleanContext = await browser.newContext();
    const recovery = await cleanContext.newPage();
    await recovery.goto(url);
    await recovery.getByRole("heading", { name: firstVisit[0] }).waitFor();
    await recovery.locator("#backup").setInputFiles(fixture);
    await recovery.getByRole("button", { name: "Restore test save" }).click();
    await recovery.getByText("Test save restored.", { exact: true }).waitFor();
    await recovery.reload();
    await recovery
      .getByText(
        /recovery-fixture · 17 test moves · Updated 2026-01-01T00:00:00.000Z/,
      )
      .waitFor();
    assert.deepEqual(errors, []);
    console.log(
      `${engine.name()} ${browser.version()}: storage trial smoke passed`,
    );
  } finally {
    await browser.close();
  }
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
