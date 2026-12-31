import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { requireVariable } from "@/config/environment";
import * as schema from "./schema";

export type Database = NodePgDatabase<typeof schema> & { $client: Pool };
export type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];
/** For reads that work the same inside or outside a transaction. */
export type Queryable = NodePgDatabase<typeof schema> | Transaction;

export function connect(connectionString: string, max = 10): Database {
  const pool = new Pool({ connectionString, max, connectionTimeoutMillis: 5_000 });
  // An idle connection can drop when Postgres restarts. The pool replaces it.
  pool.on("error", () => console.error("An idle database connection was lost."));
  return drizzle(pool, { schema });
}

const shared = globalThis as typeof globalThis & { ledgerDatabase?: Database };

/** One pool per process. Kept on globalThis so hot reload doesn't leak connections. */
export function database(): Database {
  shared.ledgerDatabase ??= connect(requireVariable("DATABASE_URL"));
  return shared.ledgerDatabase;
}
