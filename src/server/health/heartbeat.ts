import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import type { Pool } from "pg";
import { workerHeartbeats } from "@/server/database/schema";

export async function recordHeartbeat(pool: Pool): Promise<void> {
  await drizzle(pool)
    .insert(workerHeartbeats)
    .values({ service: "worker" })
    .onConflictDoUpdate({ target: workerHeartbeats.service, set: { lastSeenAt: sql`now()` } });
}
