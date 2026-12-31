import { createWorkerQueue, PREPARE_FILE } from "@/server/jobs/queues";

/** Drops the files that earlier tests left waiting. They would be prepared first. */
export async function dropWaitingFiles(connectionString: string) {
  const queue = createWorkerQueue(connectionString);
  await queue.start();
  await queue.deleteQueuedJobs(PREPARE_FILE);
  await queue.stop();
}
