import { PgBoss } from "pg-boss";
import { requireVariable } from "@/config/environment";

export const SYSTEM_CHECK = "system-check";
export const PREPARE_FILE = "prepare-file";
export const UPDATE_REPORT = "update-report";
export const ANSWER_QUESTION = "answer-question";
export const BACK_UP = "back-up";

const logQueueError = (error: Error) => console.error("Job queue error:", error.name);

/** Creates the job tables and queues. Runs with the migrations, before either service starts. */
export async function prepareQueues(connectionString: string): Promise<void> {
  const boss = new PgBoss({ connectionString, max: 2, supervise: false, schedule: false });
  boss.on("error", logQueueError);
  await boss.start();
  try {
    await boss.createQueue(SYSTEM_CHECK, { retryLimit: 2, expireInSeconds: 60 });
    await boss.createQueue(BACK_UP, { retryLimit: 3, retryDelay: 600, expireInSeconds: 1_800 });
    // Longer than the Reader and the other agents may take together. The update reaches queues made by an earlier release.
    // The heartbeat is how a job whose worker was killed starts again within two minutes, not after that whole time.
    const preparing = { retryLimit: 2, retryDelay: 5, retryBackoff: true, expireInSeconds: 900, heartbeatSeconds: 60 };
    for (const name of [PREPARE_FILE, UPDATE_REPORT, ANSWER_QUESTION]) {
      await boss.createQueue(name, preparing);
      await boss.updateQueue(name, preparing);
    }
  } finally {
    await boss.stop({ graceful: false });
  }
}

/** The worker's queue connection: it runs jobs and does the upkeep. */
export function createWorkerQueue(connectionString: string): PgBoss {
  const boss = new PgBoss({ connectionString, max: 4, migrate: false, createSchema: false });
  boss.on("error", logQueueError);
  return boss;
}

const shared = globalThis as typeof globalThis & { ledgerQueue?: Promise<PgBoss> };

/** The web app only adds jobs and reads their state. */
export function webQueue(): Promise<PgBoss> {
  shared.ledgerQueue ??= startWebQueue().catch((error: unknown) => {
    shared.ledgerQueue = undefined;
    throw error;
  });
  return shared.ledgerQueue;
}

async function startWebQueue(): Promise<PgBoss> {
  const boss = new PgBoss({
    connectionString: requireVariable("DATABASE_URL"),
    max: 2,
    supervise: false,
    schedule: false,
    migrate: false,
    createSchema: false,
  });
  boss.on("error", logQueueError);
  return boss.start();
}
