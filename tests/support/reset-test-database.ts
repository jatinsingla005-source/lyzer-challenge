import { Client } from "pg";
import { migrate } from "@/server/database/migrate";
import { testDatabaseUrl } from "./test-settings";

export async function resetTestDatabase(): Promise<void> {
  const name = new URL(testDatabaseUrl).pathname.slice(1);
  if (!name.endsWith("_test")) {
    throw new Error(`Refusing to reset "${name}": a test database's name must end in "_test".`);
  }

  const client = new Client({ connectionString: testDatabaseUrl });
  await client.connect();
  try {
    await client.query("DROP SCHEMA IF EXISTS pgboss, drizzle, public CASCADE");
    await client.query("CREATE SCHEMA public");
  } finally {
    await client.end();
  }

  await migrate(testDatabaseUrl);
}
