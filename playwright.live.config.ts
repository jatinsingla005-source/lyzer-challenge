import { defineConfig, devices } from "@playwright/test";

const baseURL = process.env.LIVE_URL;
if (!baseURL) throw new Error("Set LIVE_URL to the address of the deployed site.");

/** Checks the deployed site, with real agents. It costs a few cents each time. */
export default defineConfig({
  testDir: "tests",
  testMatch: "live/*.spec.ts",
  workers: 1,
  reporter: "list",
  use: { baseURL },
  projects: [{ name: "live", use: { ...devices["Desktop Chrome"] } }],
});
