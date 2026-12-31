import { sql } from "drizzle-orm";
import { fromDrizzle } from "pg-boss";
import type { Transaction } from "@/server/database/client";
import { ANSWER_QUESTION, PREPARE_FILE, UPDATE_REPORT, webQueue } from "./queues";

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

export interface UpdateJob {
  workspaceId: string;
  submissionId: string;
  changeRequestId: string;
}

/** Saved with the request itself, so a report is never left being updated with no job. */
export async function enqueueUpdate(tx: Transaction, job: UpdateJob): Promise<void> {
  const queue = await webQueue();
  await queue.send(UPDATE_REPORT, job, { db: fromDrizzle(tx, sql) });
}

export interface QuestionJob {
  workspaceId: string;
  submissionId: string;
  questionId: string;
}

/** Saved with the question itself, so nobody waits for an answer that has no job. */
export async function enqueueQuestion(tx: Transaction, job: QuestionJob): Promise<void> {
  const queue = await webQueue();
  await queue.send(ANSWER_QUESTION, job, { db: fromDrizzle(tx, sql) });
}
