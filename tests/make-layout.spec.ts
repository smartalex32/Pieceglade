import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { photoKey } from "../src/photo-puzzles";
import { saveSchemaVersion } from "../src/update-storage";

const sizes = {
  tablet: { width: 1133, height: 606 },
  "tablet-portrait": { width: 744, height: 1085 },
  phone: { width: 390, height: 844 },
  desktop: { width: 1440, height: 900 },
} as const;

for (const state of ["default", "approved", "off", "classic"] as const) {
  test(`Make layout with ${state} photo access`, async ({ page }, info) => {
    const project = info.project.name as keyof typeof sizes;
    const size = sizes[project];
    test.skip(!size || (state !== "default" && project !== "tablet"));
    await page.setViewportSize(size);
    await page.goto("/");
    await page.evaluate(() =>
      navigator.serviceWorker.ready.then(() => undefined),
    );

    const player = state === "default" ? null : "a".repeat(32);
    const artwork = readFileSync("src/art/make/photos.svg", "utf8");
    await page.evaluate(
      async ({ player, key, artwork, state, schema }) => {
        // Use the same synthetic scenes as the approved mockup in genuine saved records.
        const svg = new DOMParser().parseFromString(artwork, "image/svg+xml");
        const images = Array.from(svg.querySelectorAll("svg svg"));
        const records = await Promise.all(
          [1, 0, 2].map(async (index, number) => {
            const image = new Image();
            const scene = images[index];
            scene.setAttribute("x", "0");
            scene.setAttribute("y", "0");
            scene.setAttribute("width", "120");
            scene.setAttribute("height", "90");
            const url = URL.createObjectURL(
              new Blob([new XMLSerializer().serializeToString(scene)], {
                type: "image/svg+xml",
              }),
            );
            try {
              image.src = url;
              await image.decode();
              const canvas = document.createElement("canvas");
              canvas.width = 120;
              canvas.height = 90;
              canvas.getContext("2d")!.drawImage(image, 0, 0);
              const blob = await new Promise<Blob>((resolve) =>
                canvas.toBlob((result) => resolve(result!), "image/jpeg"),
              );
              const saved = {
                type: blob.type,
                bytes: await blob.arrayBuffer(),
              };
              return {
                id: `photo-${String(number + 1).repeat(32)}`,
                owner: player,
                number: number + 1,
                grid: "2x2",
                source: { width: 120, height: 90 },
                crop: { x: 0, y: 0, width: 120, height: 90 },
                turns: 0,
                master: saved,
                thumbnails: [saved, saved],
              };
            } finally {
              URL.revokeObjectURL(url);
            }
          }),
        );
        const db = await new Promise<IDBDatabase>((resolve, reject) => {
          const request = indexedDB.open("pieceglade");
          request.onerror = () => reject(request.error);
          request.onsuccess = () => resolve(request.result);
        });
        try {
          await new Promise<void>((resolve, reject) => {
            const transaction = db.transaction("guest", "readwrite");
            transaction.oncomplete = () => resolve();
            transaction.onabort = () => reject(transaction.error);
            const store = transaction.objectStore("guest");
            store.put(records, key);
            if (player) {
              store.put(
                {
                  schema,
                  active: player,
                  profiles: [
                    {
                      id: player,
                      name: state === "classic" ? "Anna" : "Mia",
                      avatar: "Dinosaur",
                      look: {
                        appearance: state === "classic" ? "classic" : "playful",
                      },
                      permissions: {
                        photos:
                          state === "approved"
                            ? "ask"
                            : state === "off"
                              ? "off"
                              : "allow",
                      },
                    },
                  ],
                },
                "players",
              );
            }
          });
        } finally {
          db.close();
        }
      },
      {
        player,
        key: photoKey(player),
        artwork,
        state,
        schema: saveSchemaVersion,
      },
    );
    await page.reload();
    await page
      .getByRole("navigation", { name: "Main navigation" })
      .getByRole("button", { name: state === "classic" ? "Create" : "Make" })
      .click();
    await expect(page.locator(".make-count")).toHaveText(/3 saved/);
    const photos = page.getByRole("button", { name: "Photos", exact: true });
    if (state === "off") {
      await expect(
        page.getByRole("heading", { name: "Photo puzzles are resting" }),
      ).toBeVisible();
    } else {
      await expect(photos).toBeEnabled();
    }
    if (state === "approved") {
      await photos.click();
      const gate = page.getByRole("dialog", { name: "Grown-ups" });
      const hold = gate.getByRole("button", { name: "Hold for two seconds" });
      await expect(hold).toBeFocused();
      await hold.press("Space", { delay: 2100 });
      const reading = page.getByRole("dialog", { name: "Reading check" });
      await expect(reading).toBeVisible();
      const word = await reading.locator("#gate-question strong").textContent();
      const digits = { two: "2", four: "4", seven: "7", nine: "9" };
      await reading
        .getByRole("button", {
          name: digits[word as keyof typeof digits],
          exact: true,
        })
        .press("Enter");
      await expect(
        page.getByRole("dialog", { name: "Ready for your photos" }),
      ).toBeVisible();
    }
    await page.evaluate(() => document.fonts.ready);
    await page.mouse.move(size.width - 1, size.height - 1);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(size.width);
    if (project === "tablet") {
      expect(
        await page.locator("#make-saved-title").evaluate((heading) => {
          const text = document.createRange();
          text.selectNodeContents(heading);
          const button = heading
            .closest(".make-summary")!
            .querySelector(".make-more")!;
          return (
            text.getClientRects().length === 1 &&
            text.getBoundingClientRect().right <=
              button.getBoundingClientRect().left
          );
        }),
      ).toBe(true);
    }
    await page.screenshot({
      path: info.outputPath(`make-${project}-${state}.png`),
    });
    if (state === "off") {
      await page.getByRole("button", { name: "See all" }).click();
      await expect(
        page.getByRole("button", {
          name: "Photo puzzle · 4 pieces",
          exact: true,
        }),
      ).toBeVisible();
    }
  });
}
