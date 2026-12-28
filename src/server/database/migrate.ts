import path from "node:path";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate as applyMigrations } from "drizzle-orm/node-postgres/migrator";
import { Client } from "pg";
import { migrateJobs } from "@/server/jobs/client";

const migrationLock = 7_301_126;

/** Brings the database up to date. Web and worker deploy together, so a lock makes the second one wait. */
export async function migrate(connectionString: string): Promise<void> {
  const client = new Client({ connectionString, connectionTimeoutMillis: 10_000 });
  await client.connect();
  try {
    await client.query("SELECT pg_advisory_lock($1)", [migrationLock]);
    await applyMigrations(drizzle(client), { migrationsFolder: path.resolve("drizzle") });
    await migrateJobs(connectionString);
  } finally {
    await client.end();
  }
}
