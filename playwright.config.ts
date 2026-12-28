import { defineConfig, devices } from "@playwright/test";
import { testAppPort, testSettings } from "./tests/support/test-settings";

// These run the built app, as Railway does, so `npm run build` comes first.
export default defineConfig({
  testDir: "tests/e2e",
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  reporter: [["list"]],
  use: { baseURL: testSettings.APP_URL, trace: "retain-on-failure" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 800 } } }],
  webServer: [
    {
      name: "web",
      command: `node node_modules/next/dist/bin/next start --port ${testAppPort}`,
      url: testSettings.APP_URL,
      env: testSettings,
      gracefulShutdown: { signal: "SIGTERM", timeout: 5_000 },
    },
    {
      name: "worker",
      command: "node --import tsx src/worker/main.ts",
      env: { DATABASE_URL: testSettings.DATABASE_URL, APP_URL: testSettings.APP_URL },
      wait: { stdout: /The worker is running/ },
      gracefulShutdown: { signal: "SIGTERM", timeout: 5_000 },
    },
  ],
});
