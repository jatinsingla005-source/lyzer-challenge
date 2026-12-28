import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, test } from "vitest";
import { testDatabaseUrl } from "../support/test-settings";

const script = path.resolve("scripts/env-check.ts");
const tsx = path.resolve("node_modules/tsx/dist/cli.mjs");

function envCheck(files: { web: string; worker: string }) {
  const directory = mkdtempSync(path.join(tmpdir(), "env-check-"));
  writeFileSync(path.join(directory, ".env.web"), files.web);
  writeFileSync(path.join(directory, ".env.worker"), files.worker);
  const result = spawnSync(process.execPath, [tsx, "--tsconfig", path.resolve("tsconfig.json"), script], {
    cwd: directory,
    encoding: "utf8",
    env: { PATH: process.env.PATH, NODE_ENV: "test" },
  });
  return { status: result.status, output: result.stdout + result.stderr };
}

test("reports works, set and missing, and never prints a value", () => {
  const secret = "secret-value-secret-value-secret-value";
  const { status, output } = envCheck({
    web: `DATABASE_URL=${testDatabaseUrl}\nAUTH_SECRET=${secret}\n`,
    worker: "DATABASE_URL=postgres://someone:wrong-password@localhost:1/nowhere\n",
  });

  expect(output).toMatch(/web\s+DATABASE_URL: works/);
  expect(output).toMatch(/AUTH_SECRET: set/);
  expect(output).toMatch(/APP_URL: missing/);
  expect(output).toMatch(/worker\s+DATABASE_URL: set, but/);
  expect(status).toBe(1);
  for (const value of [secret, testDatabaseUrl, "ledger_local", "wrong-password", "nowhere"]) {
    expect(output).not.toContain(value);
  }
});

test("succeeds when everything this phase needs is in place", () => {
  const shared = `DATABASE_URL=${testDatabaseUrl}\nAPP_URL=http://localhost:3000\n`;
  const { status } = envCheck({ web: `${shared}AUTH_SECRET=${"x".repeat(40)}\n`, worker: shared });
  expect(status).toBe(0);
});
