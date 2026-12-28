import { Pool } from "pg";
import { log } from "@/server/log";

export function createPool(connectionString: string, applicationName: string): Pool {
  const pool = new Pool({
    connectionString,
    application_name: applicationName,
    max: 5,
    connectionTimeoutMillis: 3_000,
    query_timeout: 10_000,
  });
  // An idle connection can drop when Postgres restarts. The pool replaces it.
  pool.on("error", (error) => log.error("A database connection was lost", error));
  return pool;
}
