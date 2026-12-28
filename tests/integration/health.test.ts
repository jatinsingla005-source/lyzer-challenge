import { Pool } from "pg";
import { afterAll, beforeEach, expect, test } from "vitest";
import { checkHealth } from "@/server/health/check";
import { recordHeartbeat } from "@/server/health/heartbeat";
import { testDatabaseUrl } from "../support/test-settings";

const pool = new Pool({ connectionString: testDatabaseUrl });

beforeEach(async () => {
  await pool.query("DELETE FROM worker_heartbeats");
});

afterAll(async () => {
  await pool.end();
});

test("a database with no worker is reported as exactly that", async () => {
  expect(await checkHealth(pool)).toEqual({
    status: "degraded",
    database: { status: "up" },
    worker: { status: "down", lastHeartbeatAt: null },
  });
});

test("a heartbeat brings the worker up, and a second one replaces it", async () => {
  await recordHeartbeat(pool);
  await recordHeartbeat(pool);
  const health = await checkHealth(pool);
  expect(health.status).toBe("ok");
  expect(health.worker.status).toBe("up");
  expect(health.worker.lastHeartbeatAt).toMatch(/^\d{4}-\d\d-\d\dT/);
  expect((await pool.query("SELECT 1 FROM worker_heartbeats")).rowCount).toBe(1);
});

test("an old heartbeat means the worker has stopped", async () => {
  await pool.query(
    "INSERT INTO worker_heartbeats (service, last_seen_at) VALUES ('worker', now() - interval '5 minutes')",
  );
  const health = await checkHealth(pool);
  expect(health.database.status).toBe("up");
  expect(health.worker.status).toBe("down");
  expect(health.worker.lastHeartbeatAt).not.toBeNull();
});

test("when the database is unreachable, the worker is unknown rather than down", async () => {
  const unreachable = new Pool({ connectionString: "postgres://nobody@localhost:1/nothing" });
  expect(await checkHealth(unreachable)).toEqual({
    status: "down",
    database: { status: "down" },
    worker: { status: "unknown", lastHeartbeatAt: null },
  });
  await unreachable.end();
});
