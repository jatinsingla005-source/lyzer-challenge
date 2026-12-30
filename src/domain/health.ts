export const WORKER_STALE_AFTER_SECONDS = 60;

export type WorkerHealth = "ok" | "stopped" | "never-started";

export function workerHealth(secondsSinceHeartbeat: number | null): WorkerHealth {
  if (secondsSinceHeartbeat === null) return "never-started";
  return secondsSinceHeartbeat <= WORKER_STALE_AFTER_SECONDS ? "ok" : "stopped";
}

/** A nightly backup and a few hours to spare. */
export const BACKUP_LATE_AFTER_SECONDS = 30 * 60 * 60;

export type BackupHealth = "ok" | "late" | "none";

export function backupHealth(secondsSinceBackup: number | null): BackupHealth {
  if (secondsSinceBackup === null) return "none";
  return secondsSinceBackup <= BACKUP_LATE_AFTER_SECONDS ? "ok" : "late";
}
