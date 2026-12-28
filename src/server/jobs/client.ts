import { PgBoss } from "pg-boss";
import { log } from "@/server/log";
import { testJobQueue } from "./test-job";

export type JobClient = PgBoss;

/** Adds and reads jobs. It never creates tables or runs upkeep: migrations and the worker do. */
export function createJobClient(connectionString: string): JobClient {
  const jobs = new PgBoss({
    connectionString,
    application_name: "ledger-web-jobs",
    max: 2,
    migrate: false,
    createSchema: false,
    supervise: false,
    schedule: false,
  });
  jobs.on("error", (error) => log.error("The job queue reported an error", error));
  return jobs;
}

export function createWorkerJobClient(connectionString: string): JobClient {
  const jobs = new PgBoss({
    connectionString,
    application_name: "ledger-worker-jobs",
    max: 5,
    migrate: false,
    createSchema: false,
  });
  jobs.on("error", (error) => log.error("The job queue reported an error", error));
  return jobs;
}

/** Creates the queue's own tables and our queues. Run only while migrating. */
export async function migrateJobs(connectionString: string): Promise<void> {
  const jobs = new PgBoss({ connectionString, supervise: false, schedule: false, max: 2 });
  jobs.on("error", (error) => log.error("The job queue reported an error", error));
  await jobs.start();
  try {
    await jobs.createQueue(testJobQueue, { retryLimit: 3, expireInSeconds: 60 });
  } finally {
    await jobs.stop({ graceful: false });
  }
}
