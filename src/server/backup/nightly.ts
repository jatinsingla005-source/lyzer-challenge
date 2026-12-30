import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { Database } from "@/server/database/client";
import { recordHeartbeat } from "@/server/health";
import { writeBackup } from "./copy";
import type { BackupStorage } from "./storage";

/** One for each day. Deleting old ones is the job of a rule on the bucket. */
export const backupName = (at = new Date()) => `ledger-${at.toISOString().slice(0, 10)}.jsonl.gz`;

export async function backUp(db: Database, connectionString: string, storage: BackupStorage): Promise<void> {
  const folder = await mkdtemp(path.join(tmpdir(), "ledger-backup-"));
  try {
    const name = backupName();
    const file = path.join(folder, name);
    await writeBackup(connectionString, file);
    await storage.put(name, file);
    // /api/health shows when the last one finished.
    await recordHeartbeat(db, "backup");
    console.log("The backup is saved.");
  } finally {
    await rm(folder, { recursive: true });
  }
}
