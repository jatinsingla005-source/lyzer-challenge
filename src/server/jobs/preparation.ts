import { sql } from "drizzle-orm";
import { fromDrizzle } from "pg-boss";
import type { Transaction } from "@/server/database/client";
import { PREPARE_FILE, webQueue } from "./queues";

export interface PreparationJob {
  workspaceId: string;
  submissionId: string;
  /** The round this job is for. A newer round makes it out of date, and it stops. */
  preparation: number;
}

/** The job is saved in the same transaction as the status, so a file is never left preparing with no job. */
export async function enqueuePreparation(tx: Transaction, job: PreparationJob): Promise<void> {
  const queue = await webQueue();
  await queue.send(PREPARE_FILE, job, { db: fromDrizzle(tx, sql) });
}
