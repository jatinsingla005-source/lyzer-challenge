import { defineConfig, devices } from "@playwright/test";
import { testDatabaseUrl } from "./tests/support/database";

/** Another port lets parts of the tests run beside each other, each with its own database. */
const port = Number(process.env.E2E_PORT ?? 3100);
const baseURL = `http://localhost:${port}`;
const shared = { DATABASE_URL: testDatabaseUrl(), APP_URL: baseURL };

export default defineConfig({
  testDir: "tests/e2e",
  forbidOnly: Boolean(process.env.CI),
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL,
    trace: "retain-on-failure",
    // Railway adds this in front of the live site. Sign-in limits need it.
    extraHTTPHeaders: { "x-real-ip": "127.0.0.1" },
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: [
    {
      name: "web",
      command: `node node_modules/next/dist/bin/next start -p ${port}`,
      url: `${baseURL}/api/health`,
      env: { ...shared, INCLUDE_GALLERY: "1", AUTH_SECRET: "browser-tests-only-not-a-real-secret", DEMO_MODE: "true" },
    },
    // Every test shares one queue, and each new visitor adds eight files. Two workers keep the wait well inside the tests' limits.
    ...["worker", "second worker"].map((name) => ({
      name,
      command: "node --import tsx tests/support/worker.ts",
      wait: { stdout: /Worker started/ },
      gracefulShutdown: { signal: "SIGTERM" as const, timeout: 10_000 },
      env: shared,
    })),
  ],
});
