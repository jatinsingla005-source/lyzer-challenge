import { createReadStream, createWriteStream } from "node:fs";
import { createInterface } from "node:readline";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { createGunzip, createGzip } from "node:zlib";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { Client, escapeIdentifier } from "pg";
import { z } from "zod";
import { checkChain } from "@/server/audit";
import { migrateDatabase } from "@/server/database/migrate";
import * as schema from "@/server/database/schema";
import { ANSWER_QUESTION, createWorkerQueue, PREPARE_FILE, UPDATE_REPORT } from "@/server/jobs/queues";

/**
 * A backup is a compressed text file: one line that describes it, one line for each row, and a last
 * line with the totals. It needs no Postgres tools, so the worker can write one wherever it runs.
 */
const headerSchema = z.object({
  format: z.literal(1),
  takenAt: z.iso.datetime(),
  migrations: z.int(),
  tables: z.array(z.object({ name: z.string(), columns: z.array(z.string()) })),
});
const rowSchema = z.object({ table: z.string(), row: z.record(z.string(), z.unknown()) });
const endSchema = z.object({ end: z.record(z.string(), z.int()) });

/** Sign-ins aren't kept, so an old backup can't be used to become someone. Heartbeats describe this moment only. */
const LEFT_OUT = ["sessions", "service_heartbeats"];
/** A document can be 10 MB, so those are fetched one at a time. */
const rowsAtOnce = (table: string) => (table === "documents" ? 1 : 500);
const LARGEST_INSERT = 5_000_000;

const migrationsIn = async (client: Client) =>
  (await client.query<{ count: number }>("select count(*)::int as count from drizzle.__drizzle_migrations")).rows[0]!.count;

const tablesIn = async (client: Client) =>
  (
    await client.query<{ name: string; columns: string[] }>(
      `select c.table_name as name, array_agg(c.column_name::text order by c.ordinal_position) as columns
       from information_schema.columns c join information_schema.tables t using (table_schema, table_name)
       where c.table_schema = 'public' and t.table_type = 'BASE TABLE' and c.table_name <> all($1)
       group by c.table_name order by c.table_name`,
      [LEFT_OUT],
    )
  ).rows;

async function* linesOf(client: Client): AsyncGenerator<string> {
  const tables = await tablesIn(client);
  yield `${JSON.stringify({ format: 1, takenAt: new Date().toISOString(), migrations: await migrationsIn(client), tables })}\n`;
  const totals: Record<string, number> = {};
  for (const { name } of tables) {
    totals[name] = 0;
    await client.query(`declare backup_rows no scroll cursor for select to_jsonb(t)::text as row from public.${escapeIdentifier(name)} t`);
    for (;;) {
      const { rows } = await client.query<{ row: string }>(`fetch ${rowsAtOnce(name)} from backup_rows`);
      if (!rows.length) break;
      totals[name] += rows.length;
      for (const { row } of rows) yield `{"table":${JSON.stringify(name)},"row":${row}}\n`;
    }
    await client.query("close backup_rows");
  }
  yield `${JSON.stringify({ end: totals })}\n`;
}

/** Copies everything as it was at one moment, while people carry on working. */
export async function writeBackup(connectionString: string, file: string): Promise<void> {
  const client = new Client({ connectionString });
  await client.connect();
  try {
    await client.query("begin isolation level repeatable read, read only");
    await pipeline(Readable.from(linesOf(client)), createGzip(), createWriteStream(file));
    await client.query("commit");
  } finally {
    await client.end();
  }
}

export interface Restored {
  takenAt: string;
  rows: number;
  workspaces: number;
  auditEvents: number;
  /** Files that were being prepared at the time. Their jobs aren't in a backup, so they were added again. */
  restarted: number;
}

async function insertRows(client: Client, file: string): Promise<{ takenAt: string; rows: number }> {
  const lines = createInterface({ input: createReadStream(file).pipe(createGunzip()), crlfDelay: Infinity });
  let header: z.output<typeof headerSchema> | undefined;
  let end: Record<string, number> | undefined;
  const totals: Record<string, number> = {};
  let waiting: { table: string; rows: string[]; size: number } = { table: "", rows: [], size: 0 };

  const insert = async () => {
    const { table, rows } = waiting;
    waiting = { table: "", rows: [], size: 0 };
    if (!rows.length) return;
    const known = header!.tables.find(({ name }) => name === table);
    if (!known) throw new Error("This backup is damaged.");
    // Only the columns the backup has, so one from before a release still fits after it.
    const columns = known.columns.map((column) => escapeIdentifier(column)).join(", ");
    const target = `public.${escapeIdentifier(table)}`;
    await client.query(`insert into ${target} (${columns}) select ${columns} from jsonb_populate_recordset(null::${target}, $1::jsonb)`, [`[${rows.join(",")}]`]);
    totals[table] = (totals[table] ?? 0) + rows.length;
  };

  for await (const line of lines) {
    if (!header) {
      header = headerSchema.parse(JSON.parse(line));
      if (header.migrations > (await migrationsIn(client))) throw new Error("This backup comes from a newer version of the product. Use that version to restore it.");
      for (const { name } of header.tables) totals[name] = 0;
      continue;
    }
    const content: unknown = JSON.parse(line);
    const last = endSchema.safeParse(content);
    if (last.success) {
      end = last.data.end;
      continue;
    }
    const { table, row } = rowSchema.parse(content);
    if (table !== waiting.table || waiting.size > LARGEST_INSERT) await insert();
    waiting.table = table;
    waiting.rows.push(JSON.stringify(row));
    waiting.size += line.length;
  }
  await insert();
  if (!header || !end || JSON.stringify(end) !== JSON.stringify(totals)) throw new Error("This backup is incomplete.");
  return { takenAt: header.takenAt, rows: Object.values(totals).reduce((sum, count) => sum + count, 0) };
}

/** Fills an empty database from a backup, or changes nothing. It never writes over existing data. */
export async function restoreBackup(file: string, connectionString: string): Promise<Restored> {
  await migrateDatabase(connectionString);
  const client = new Client({ connectionString });
  await client.connect();
  try {
    if ((await client.query("select 1 from workspaces limit 1")).rowCount) throw new Error("This database already has data in it. Restore into an empty one.");
    await client.query("begin");
    // Rows arrive table by table, so links are switched on again only once everything is in.
    await client.query("set local session_replication_role = replica");
    const { takenAt, rows } = await insertRows(client, file);
    const { changeRequests, questions, submissions, workspaces } = schema;
    const db = drizzle(client, { schema });
    const all = await db.select({ id: workspaces.id }).from(workspaces);
    let auditEvents = 0;
    for (const { id } of all) {
      const chain = await checkChain(db, id);
      if (!chain.intact) throw new Error(`The audit record of workspace ${id} doesn't match at event ${chain.brokenAt}, so nothing was restored.`);
      auditEvents += chain.events;
    }
    await client.query("commit");

    const preparing = await db
      .select({ workspaceId: submissions.workspaceId, submissionId: submissions.id, preparation: submissions.preparation })
      .from(submissions)
      .where(eq(submissions.status, "preparing"));
    const updates = await db
      .select({ workspaceId: changeRequests.workspaceId, submissionId: changeRequests.submissionId, changeRequestId: changeRequests.id })
      .from(changeRequests)
      .where(eq(changeRequests.status, "waiting"));
    const asked = await db
      .select({ workspaceId: questions.workspaceId, submissionId: questions.submissionId, questionId: questions.id })
      .from(questions)
      .where(eq(questions.status, "waiting"));
    const queue = createWorkerQueue(connectionString);
    await queue.start();
    try {
      for (const job of preparing) await queue.send(PREPARE_FILE, job);
      for (const job of updates) await queue.send(UPDATE_REPORT, job);
      for (const job of asked) await queue.send(ANSWER_QUESTION, job);
    } finally {
      await queue.stop({ graceful: false });
    }
    return { takenAt, rows, workspaces: all.length, auditEvents, restarted: preparing.length };
  } finally {
    await client.end();
  }
}
