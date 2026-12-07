import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "./tests",
  outputDir: "./output/playwright",
  fullyParallel: true,
  reporter: [["list"]],
  use: {
    baseURL: "http://127.0.0.1:4173",
    trace: "retain-on-failure",
    locale: "en-US",
    timezoneId: "UTC",
  },
  webServer: {
    command: "npm --prefix ../.. run dev:web:test",
    url: "http://127.0.0.1:4173",
    reuseExistingServer: !process.env.CI,
    env: {
      VITE_ENABLE_MOCK: "true",
      VITE_ORGANIZATION_ID: "1",
    },
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
    {
      // Phone-size Chromium: viewport under 640 px wide, where the header hides "Overview" and "Plans".
      name: "mobile-chromium",
      use: { ...devices["Pixel 7"] },
    },
  ],
});
