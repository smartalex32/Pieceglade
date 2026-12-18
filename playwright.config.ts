import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "./tests",
  use: { baseURL: "http://127.0.0.1:4173", trace: "retain-on-failure" },
  webServer: {
    command: "npm run dev -- --host 127.0.0.1 --port 4173 --strictPort",
    url: "http://127.0.0.1:4173",
  },
  projects: [
    {
      name: "compact-touch",
      use: {
        ...devices["Pixel 7 landscape"],
        viewport: { width: 568, height: 320 },
      },
    },
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
    { name: "tablet", use: { ...devices["iPad (gen 7) landscape"] } },
    { name: "tablet-portrait", use: { ...devices["iPad (gen 7)"] } },
    { name: "phone", use: { ...devices["iPhone 13"] } },
  ],
});
