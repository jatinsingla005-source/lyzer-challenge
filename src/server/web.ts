import type { Pool } from "pg";
import { createPool } from "@/server/database/pool";
import { readEnv } from "@/server/env/read";
import { createJobClient, type JobClient } from "@/server/jobs/client";

// Created on first use, so building the app needs no settings and no database.
let pool: Pool | undefined;
let jobs: Promise<JobClient> | undefined;

export function webPool(): Pool {
  pool ??= createPool(readEnv("web", process.env).DATABASE_URL, "ledger-web");
  return pool;
}

async function startJobs(): Promise<JobClient> {
  const client = createJobClient(readEnv("web", process.env).DATABASE_URL);
  await client.start();
  return client;
}

export function webJobs(): Promise<JobClient> {
  jobs ??= startJobs().catch((error: unknown) => {
    // Forget the failure, so the next request tries again.
    jobs = undefined;
    throw error;
  });
  return jobs;
}
