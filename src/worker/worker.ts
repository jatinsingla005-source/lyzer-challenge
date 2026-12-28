import { heartbeatIntervalSeconds } from "@/domain/health";
import { createPool } from "@/server/database/pool";
import { recordHeartbeat } from "@/server/health/heartbeat";
import { createWorkerJobClient } from "@/server/jobs/client";
import { testJobQueue } from "@/server/jobs/test-job";
import { log } from "@/server/log";

export interface WorkerOptions {
  databaseUrl: string;
  /** How long a stopping worker waits for its job before handing it back to the queue. */
  stopTimeoutMs?: number;
  runTestJob?: () => Promise<void>;
}

export interface RunningWorker {
  /** Safe to call more than once: a second signal waits for the first. */
  stop: () => Promise<void>;
}

async function completeTestJob(): Promise<void> {
  log.info("The test job ran");
}

export async function startWorker({
  databaseUrl,
  stopTimeoutMs = 25_000,
  runTestJob = completeTestJob,
}: WorkerOptions): Promise<RunningWorker> {
  const pool = createPool(databaseUrl, "ledger-worker");
  const jobs = createWorkerJobClient(databaseUrl);

  const beat = () =>
    recordHeartbeat(pool).catch((error: unknown) => log.error("The worker couldn't report that it is running", error));

  await jobs.start();
  await jobs.work(testJobQueue, { pollingIntervalSeconds: 1 }, () => runTestJob());
  await beat();
  const heartbeat = setInterval(beat, heartbeatIntervalSeconds * 1_000);
  log.info("The worker is running");

  let stopped: Promise<void> | undefined;
  const stopOnce = async () => {
    await jobs.stop({ graceful: true, timeout: stopTimeoutMs });
    clearInterval(heartbeat);
    await pool.end();
    log.info("The worker has stopped");
  };

  return { stop: () => (stopped ??= stopOnce()) };
}
