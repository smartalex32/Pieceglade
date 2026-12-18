import { defineConfig, devices } from "@playwright/test";

const baseURL = "http://127.0.0.1:4183";

export default defineConfig({
  testDir: ".",
  testMatch: "smoke.spec.mjs",
  use: { baseURL },
  webServer: { command: "node serve.mjs", url: baseURL },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] } },
    { name: "webkit-phone-profile", use: { ...devices["iPhone 13"] } },
  ],
});
