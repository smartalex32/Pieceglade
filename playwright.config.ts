import { defineConfig, devices } from "@playwright/test";

// Keep narrow-window regression coverage with desktop identity and touch input.
const desktopUserAgent = devices["Desktop Chrome"].userAgent;

export default defineConfig({
  testDir: "./tests",
  use: { baseURL: "http://127.0.0.1:4173", trace: "retain-on-failure" },
  webServer: {
    command:
      "npm run build && npm run preview -- --host 127.0.0.1 --port 4173 --strictPort",
    url: "http://127.0.0.1:4173",
  },
  projects: [
    {
      name: "compact-touch",
      testIgnore: "**/guest-crash.spec.ts",
      use: {
        ...devices["Pixel 7 landscape"],
        viewport: { width: 568, height: 320 },
      },
    },
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
    {
      name: "tablet",
      testIgnore: "**/guest-crash.spec.ts",
      use: { ...devices["iPad (gen 7) landscape"] },
    },
    {
      name: "tablet-portrait",
      testIgnore: "**/guest-crash.spec.ts",
      use: { ...devices["iPad (gen 7)"], userAgent: desktopUserAgent },
    },
    {
      name: "phone",
      testIgnore: "**/guest-crash.spec.ts",
      use: { ...devices["iPhone 13"], userAgent: desktopUserAgent },
    },
  ],
});
