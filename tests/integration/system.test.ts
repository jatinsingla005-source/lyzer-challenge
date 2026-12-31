import { execFileSync, spawnSync } from "node:child_process";
import { globSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { sql } from "drizzle-orm";
import { Client } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { connect, type Database } from "@/server/database/client";
import { migrateDatabase } from "@/server/database/migrate";
import { serviceHeartbeats } from "@/server/database/schema";
import { checkHealth } from "@/server/health";
import { createWorkerQueue, SYSTEM_CHECK } from "@/server/jobs/queues";
import { startWorker } from "@/worker/run";
import { testDatabaseUrl } from "../support/database";
import { noReader } from "../support/reader";

const url = testDatabaseUrl();
const tsx = import.meta.resolve("tsx");
let db: Database;

beforeAll(async () => {
  await migrateDatabase(url);
  db = connect(url, 2);
});
afterAll(() => db.$client.end());

describe("health", () => {
  beforeEach(() => db.delete(serviceHeartbeats));

  it("reports the worker separately from the database", async () => {
    expect(await checkHealth(db)).toEqual({ database: "ok", worker: "never-started", backup: "none" });

    const worker = await startWorker(url, noReader());
    expect(await checkHealth(db)).toEqual({ database: "ok", worker: "ok", backup: "none" });
    await worker.stop();

    await db.update(serviceHeartbeats).set({ beatAt: sql`now() - interval '2 minutes'` });
    expect(await checkHealth(db)).toEqual({ database: "ok", worker: "stopped", backup: "none" });
  });

  it("reports the database as down when it can't be reached", async () => {
    const unreachable = connect("postgres://localhost:1/nothing", 1);
    expect(await checkHealth(unreachable)).toEqual({ database: "down", worker: "unknown", backup: "unknown" });
    await unreachable.$client.end();
  });
});

it("lets both services migrate an empty database at the same moment", async () => {
  const name = `jlyzer_${process.pid}_migrate_test`;
  const fresh = Object.assign(new URL(url), { pathname: `/${name}` }).toString();
  const admin = new Client({ connectionString: url });
  await admin.connect();
  try {
    await admin.query(`create database ${name}`);
    await Promise.all([migrateDatabase(fresh), migrateDatabase(fresh)]);

    const migrated = connect(fresh, 1);
    expect(await checkHealth(migrated)).toEqual({ database: "ok", worker: "never-started", backup: "none" });
    await migrated.$client.end();
  } finally {
    await admin.query(`drop database if exists ${name} with (force)`);
    await admin.end();
  }
});

it("S57 a release can be rolled back, because no migration removes or renames what the one before it uses", () => {
  const files = globSync("drizzle/*.sql");
  expect(files.length).toBeGreaterThan(3);
  for (const file of files) {
    for (const statement of readFileSync(file, "utf8").split("--> statement-breakpoint")) {
      expect(statement, file).not.toMatch(/\b(drop (table|column|type|schema)|rename|set data type|truncate table)\b/i);
      // Otherwise the release before couldn't add a row.
      if (/add column/i.test(statement) && /not null/i.test(statement)) expect(statement, file).toMatch(/default/i);
    }
  }
});

it("keeps a job that was added while the worker was stopped", async () => {
  const queue = createWorkerQueue(url);
  await queue.start();
  const id = await queue.send(SYSTEM_CHECK, {});
  if (!id) throw new Error("The job wasn't added.");

  const worker = await startWorker(url, noReader());
  try {
    await expect
      .poll(async () => (await queue.getJobById(SYSTEM_CHECK, id))?.state, { timeout: 15_000 })
      .toBe("completed");
  } finally {
    await worker.stop();
    await queue.stop({ graceful: false });
  }
});

describe("startup and secrets", () => {
  it("the worker refuses to start without a variable it needs, and names it", () => {
    const { status, stderr } = spawnSync(process.execPath, ["--import", tsx, "src/worker/index.ts"], {
      encoding: "utf8",
      env: { PATH: process.env.PATH, APP_URL: "http://localhost:3000" } as unknown as NodeJS.ProcessEnv,
    });
    expect(status).toBe(1);
    expect(stderr).toContain("DATABASE_URL is missing");
  });

  it("env:check never prints a value", () => {
    const folder = mkdtempSync(path.join(tmpdir(), "ledger-env-"));
    const secret = "SENTINEL-VALUE";
    writeFileSync(path.join(folder, ".env.web"), `AUTH_SECRET=${secret}-${"x".repeat(32)}\nAPP_URL=${secret}\n`);
    writeFileSync(
      path.join(folder, ".env.worker"),
      `DATABASE_URL=postgres://${secret}:${secret}@localhost:1/${secret}\nANTHROPIC_API_KEY=${secret}\n`,
    );
    // Stands in for Claude, and fails in the leakiest way: an error that contains the key.
    const fakeClaude = `data:text/javascript,globalThis.fetch=async()=>{throw new Error("${secret}")}`;
    try {
      const { status, stdout, stderr } = spawnSync(
        process.execPath,
        ["--import", tsx, "--import", fakeClaude, path.resolve("scripts/env-check.ts")],
        {
          cwd: folder,
          encoding: "utf8",
          env: { PATH: process.env.PATH, TSX_TSCONFIG_PATH: path.resolve("tsconfig.json") } as unknown as NodeJS.ProcessEnv,
        },
      );
      expect(status).toBe(1);
      expect(stdout).toContain("AUTH_SECRET: set");
      expect(stdout).toContain("DATABASE_URL: set, but could not connect");
      expect(stdout).toContain("ANTHROPIC_API_KEY: set, but could not reach Claude");
      expect(stdout + stderr).not.toContain(secret);
    } finally {
      rmSync(folder, { recursive: true });
    }
  });

  it("git ignores both env files", () => {
    const ignored = execFileSync("git", ["check-ignore", ".env.web", ".env.worker"], { encoding: "utf8" });
    expect(ignored.trim().split("\n")).toEqual([".env.web", ".env.worker"]);
  });
});
