import { sql } from "drizzle-orm";
import { backupHealth, type BackupHealth, workerHealth, type WorkerHealth } from "@/domain/health";
import type { Database } from "@/server/database/client";
import { serviceHeartbeats } from "@/server/database/schema";

export type Health = {
  database: "ok" | "down";
  worker: WorkerHealth | "unknown";
  backup: BackupHealth | "unknown";
};

export async function checkHealth(db: Database): Promise<Health> {
  try {
    const beats = await db
      .select({
        service: serviceHeartbeats.service,
        age: sql<number>`extract(epoch from now() - ${serviceHeartbeats.beatAt})`.mapWith(Number),
      })
      .from(serviceHeartbeats);
    const ageOf = (service: string) => beats.find((beat) => beat.service === service)?.age ?? null;
    return { database: "ok", worker: workerHealth(ageOf("worker")), backup: backupHealth(ageOf("backup")) };
  } catch {
    return { database: "down", worker: "unknown", backup: "unknown" };
  }
}

/** Says that something just ran: the worker every few seconds, a backup once a night. */
export async function recordHeartbeat(db: Database, service: "worker" | "backup" = "worker"): Promise<void> {
  await db
    .insert(serviceHeartbeats)
    .values({ service })
    .onConflictDoUpdate({ target: serviceHeartbeats.service, set: { beatAt: sql`now()` } });
}
