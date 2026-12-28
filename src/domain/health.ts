export const heartbeatIntervalSeconds = 10;
const missedHeartbeatsAllowed = 3;

export type DatabaseStatus = "up" | "down";
export type WorkerStatus = "up" | "down" | "unknown";
export type OverallStatus = "ok" | "degraded" | "down";

export function workerStatus(secondsSinceHeartbeat: number | null): WorkerStatus {
  if (secondsSinceHeartbeat === null) return "down";
  return secondsSinceHeartbeat <= heartbeatIntervalSeconds * missedHeartbeatsAllowed ? "up" : "down";
}

export function describeHealth(database: DatabaseStatus, worker: WorkerStatus): OverallStatus {
  if (database === "down") return "down";
  return worker === "up" ? "ok" : "degraded";
}
