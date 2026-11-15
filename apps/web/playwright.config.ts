import { defineConfig, devices } from "@playwright/test";

/**
 * Browser smoke tests (spec §14). The API is mocked inside each test, so only the web dev
 * server runs. Locally they use your installed Chrome; CI installs Playwright's Chromium.
 */
export default defineConfig({
  testDir: "e2e",
  timeout: 60_000,
  expect: { timeout: 15_000 },
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? "github" : "list",
  use: {
    ...devices["Desktop Chrome"],
    baseURL: "http://localhost:3000",
    viewport: { width: 1280, height: 800 },
    channel: process.env.CI ? undefined : "chrome",
    permissions: ["microphone"],
    launchOptions: {
      // A fake microphone (a test tone) instead of a real one, with no permission prompt.
      args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"],
    },
  },
  webServer: {
    command: "pnpm dev",
    url: "http://localhost:3000",
    reuseExistingServer: true,
    timeout: 180_000,
  },
});
