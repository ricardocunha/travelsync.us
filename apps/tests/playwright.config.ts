import { defineConfig, devices } from "@playwright/test";

// Two layers, two web servers (see apps/tests/AGENTS.md):
// - mock mode on 4173: the app answers from data held in the browser;
// - stubbed API on 4174: mock mode off, and every /api/v1 request is answered
//   in the browser by a test stub or aborted. Nothing reaches the Go API.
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
  webServer: [
    {
      command: "npm --prefix ../.. run dev:web:test",
      url: "http://127.0.0.1:4173",
      reuseExistingServer: !process.env.CI,
      env: {
        VITE_ENABLE_MOCK: "true",
        VITE_ORGANIZATION_ID: "1",
      },
    },
    {
      // Started here, not by a root script, so the command always runs with this
      // environment. The API base is same-origin: requests that escape the stubs
      // reach this Vite server, never an API on another port.
      command: "npm run dev --workspace @travelsync/web -- --host 127.0.0.1 --port 4174 --strictPort",
      cwd: "../..",
      url: "http://127.0.0.1:4174",
      // Never reused, also without CI=1: a server someone else started on this
      // port could have any API base.
      reuseExistingServer: false,
      env: {
        VITE_ENABLE_MOCK: "false",
        VITE_API_BASE_URL: "http://127.0.0.1:4174/api/v1",
        VITE_ORGANIZATION_ID: "1",
      },
    },
  ],
  projects: [
    {
      name: "chromium",
      testIgnore: "stubbed/**",
      use: { ...devices["Desktop Chrome"] },
    },
    {
      // Phone-size Chromium: viewport under 640 px wide, where the header hides "Overview" and "Plans".
      name: "mobile-chromium",
      testIgnore: "stubbed/**",
      use: { ...devices["Pixel 7"] },
    },
    {
      name: "chromium-stubbed",
      testMatch: "stubbed/**/*.spec.ts",
      use: { ...devices["Desktop Chrome"], baseURL: "http://127.0.0.1:4174" },
    },
    {
      name: "mobile-chromium-stubbed",
      testMatch: "stubbed/**/*.spec.ts",
      use: { ...devices["Pixel 7"], baseURL: "http://127.0.0.1:4174" },
    },
  ],
});
