import { eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import type { Pool } from "pg";
import {
  describeHealth,
  workerStatus,
  type DatabaseStatus,
  type OverallStatus,
  type WorkerStatus,
} from "@/domain/health";
import { workerHeartbeats } from "@/server/database/schema";
import { log } from "@/server/log";

export interface Health {
  status: OverallStatus;
  database: { status: DatabaseStatus };
  worker: { status: WorkerStatus; lastHeartbeatAt: string | null };
}

export async function checkHealth(pool: Pool): Promise<Health> {
  try {
    // Postgres measures the age, so a wrong clock on either service can't distort it.
    const [heartbeat] = await drizzle(pool)
      .select({
        lastSeenAt: workerHeartbeats.lastSeenAt,
        ageSeconds: sql<number>`extract(epoch from now() - ${workerHeartbeats.lastSeenAt})::float8`,
      })
      .from(workerHeartbeats)
      .where(eq(workerHeartbeats.service, "worker"));

    const worker = workerStatus(heartbeat?.ageSeconds ?? null);
    return {
      status: describeHealth("up", worker),
      database: { status: "up" },
      worker: { status: worker, lastHeartbeatAt: heartbeat?.lastSeenAt.toISOString() ?? null },
    };
  } catch (error) {
    log.error("The health check couldn't read the database", error);
    return {
      status: describeHealth("down", "unknown"),
      database: { status: "down" },
      worker: { status: "unknown", lastHeartbeatAt: null },
    };
  }
}
