import type { JobClient } from "./client";

export const testJobQueue = "test-job";

/** Adds a job that does nothing, to prove the queue works. Returns null if one was added this minute. */
export async function addTestJob(jobs: JobClient): Promise<string | null> {
  return jobs.send(testJobQueue, {}, { singletonSeconds: 60 });
}

export interface TestJob {
  id: string;
  state: string;
}

export async function readTestJob(jobs: JobClient, id: string): Promise<TestJob | null> {
  const [job] = await jobs.findJobs(testJobQueue, { id });
  return job ? { id: job.id, state: job.state } : null;
}
