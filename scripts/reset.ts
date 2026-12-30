import { Client } from "pg";
import { migrateDatabase } from "@/server/database/migrate";
import { localDatabaseUrl } from "./local-database";

/** Deletes everything in the local development database and builds it again. */
const url = localDatabaseUrl();
const client = new Client({ connectionString: url });
await client.connect();
const { rows } = await client.query<{ name: string }>(
  "select nspname as name from pg_namespace where nspname !~ '^pg_(catalog|toast|temp)' and nspname <> 'information_schema'",
);
for (const { name } of rows) await client.query(`drop schema ${client.escapeIdentifier(name)} cascade`);
await client.query("create schema public");
await client.end();
await migrateDatabase(url);
console.log(`${new URL(url).pathname.slice(1)} is empty and up to date.`);
