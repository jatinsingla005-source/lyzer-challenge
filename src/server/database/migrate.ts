import path from "node:path";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Client } from "pg";
import { prepareQueues } from "@/server/jobs/queues";

const MIGRATION_LOCK = 7_265_001;

/** The web app and the worker both run this on deploy, so a lock makes them take turns. */
export async function migrateDatabase(connectionString: string): Promise<void> {
  const client = new Client({ connectionString });
  await client.connect();
  try {
    await client.query("select pg_advisory_lock($1)", [MIGRATION_LOCK]);
    await migrate(drizzle(client), { migrationsFolder: path.resolve("drizzle") });
    await prepareQueues(connectionString);
  } finally {
    await client.end();
  }
}
