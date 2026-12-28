import { spawn } from "node:child_process";
import { expect, test } from "@playwright/test";
import { testAppPort, testSettings } from "../support/test-settings";

test("health reports the database and the worker separately", async ({ request }) => {
  const response = await request.get("/api/health");
  expect(response.status()).toBe(200);
  expect(response.headers()["cache-control"]).toBe("no-store");
  expect(await response.json()).toEqual({
    status: "ok",
    database: { status: "up" },
    worker: { status: "up", lastHeartbeatAt: expect.any(String) },
  });
});

test("a test job added by the web app is completed by the worker", async ({ request }) => {
  const added = await request.post("/api/test-job");
  expect(added.status()).toBe(202);
  const { id } = await added.json();
  await expect
    .poll(async () => (await request.get(`/api/test-job/${id}`)).json(), { timeout: 15_000 })
    .toEqual({ id, state: "completed" });
});

test("a test job's address is checked before it is used", async ({ request }) => {
  expect((await request.get("/api/test-job/not-an-id")).status()).toBe(400);
  expect((await request.get("/api/test-job/00000000-0000-4000-8000-000000000000")).status()).toBe(404);
});

test("the web app refuses to start when a variable is missing, and names it", async () => {
  const { PATH = "" } = process.env;
  const web = spawn(
    process.execPath,
    ["node_modules/next/dist/bin/next", "start", "--port", String(testAppPort + 1)],
    { env: { PATH, NODE_ENV: "production", DATABASE_URL: testSettings.DATABASE_URL, APP_URL: testSettings.APP_URL } },
  );
  let output = "";
  web.stdout.on("data", (chunk) => (output += String(chunk)));
  web.stderr.on("data", (chunk) => (output += String(chunk)));
  try {
    const code = await new Promise((resolve) => web.on("exit", resolve));
    expect(code).toBe(1);
    expect(output).toContain("AUTH_SECRET is missing");
    expect(output).not.toContain(testSettings.DATABASE_URL);
  } finally {
    web.kill("SIGKILL");
  }
});
