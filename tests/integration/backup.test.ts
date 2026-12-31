import { copyFile, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";
import { eq } from "drizzle-orm";
import { Client } from "pg";
import { afterAll, beforeAll, expect, it } from "vitest";
import { checkChain } from "@/server/audit";
import { restoreBackup, writeBackup } from "@/server/backup/copy";
import { storageFromSettings } from "@/server/backup/storage";
import { connect, type Database } from "@/server/database/client";
import { migrateDatabase } from "@/server/database/migrate";
import { auditEvents, changeRequests, questions, submissions } from "@/server/database/schema";
import { prepareFile } from "@/server/files/reading";
import { checkHealth } from "@/server/health";
import { ANSWER_QUESTION, createWorkerQueue, PREPARE_FILE, UPDATE_REPORT, webQueue } from "@/server/jobs/queues";
import { startWorker } from "@/worker/run";
import { testDatabaseUrl } from "../support/database";
import { analysisWith, scriptedAgents } from "../support/agents";
import { noReader, standInReader } from "../support/reader";
import { act, newWorkspace, readyFile, reload, sentFile } from "../support/workspace";

const testUrl = testDatabaseUrl();
const names = ["source", "copy", "damaged", "resumed"].map((name) => `jlyzer_${process.pid}_${name}_test`);
const [source, copy, damaged, resumed] = names.map((name) => Object.assign(new URL(testUrl), { pathname: `/${name}` }).toString()) as [string, string, string, string];
let admin: Client;
let folder: string;
let db: Database;

beforeAll(async () => {
  admin = new Client({ connectionString: testUrl });
  await admin.connect();
  for (const name of names) await admin.query(`create database ${name}`);
  folder = await mkdtemp(path.join(tmpdir(), "ledger-backup-test-"));
  // The queue the clicks use has to be this database's.
  process.env.DATABASE_URL = source;
  await migrateDatabase(source);
  db = connect(source, 3);
});
afterAll(async () => {
  await (await webQueue()).stop();
  await db.$client.end();
  for (const name of names) await admin.query(`drop database if exists ${name} with (force)`);
  await admin.end();
  await rm(folder, { recursive: true });
});

async function workspacesIn(url: string): Promise<number | null> {
  const client = new Client({ connectionString: url });
  await client.connect();
  try {
    return (await client.query("select 1 from workspaces")).rowCount;
  } finally {
    await client.end();
  }
}

/** A fingerprint of every row of every table, so nothing can differ unnoticed. */
async function fingerprints(url: string): Promise<Record<string, string>> {
  const client = new Client({ connectionString: url });
  await client.connect();
  try {
    const { rows } = await client.query<{ name: string }>(
      "select tablename as name from pg_tables where schemaname = 'public' and tablename not in ('sessions', 'service_heartbeats') order by 1",
    );
    const all: Record<string, string> = {};
    for (const { name } of rows) {
      const found = await client.query<{ sum: string }>(`select count(*) || ' ' || coalesce(md5(string_agg(t::text, '|' order by t::text)), '') as sum from public."${name}" t`);
      all[name] = found.rows[0]!.sum;
    }
    return all;
  } finally {
    await client.end();
  }
}

it("S58 a restored backup has every row, an intact audit record and its rules, and carries on working", async () => {
  const one = await newWorkspace(db, ["demo-01-lakefront", "demo-02-delmar"]);
  const two = await newWorkspace(db);
  await sentFile(db, one.people.assistant, one.files[0]!);
  await act(db, one.people.underwriter, "decline", one.files[0]!, { reason: "The price won't work." });
  await readyFile(db, two.file);
  const file = path.join(folder, "whole.gz");
  await writeBackup(source, file);
  const before = await fingerprints(source);

  const restored = await restoreBackup(file, copy);
  expect(restored).toMatchObject({ workspaces: 2, restarted: 1 });
  expect(await fingerprints(copy)).toEqual(before);

  const again = connect(copy, 2);
  const queue = createWorkerQueue(copy);
  await queue.start();
  try {
    expect(await checkChain(again, one.workspace.id)).toEqual(await checkChain(db, one.workspace.id));
    await expect(again.delete(auditEvents).where(eq(auditEvents.workspaceId, one.workspace.id))).rejects.toThrow();
    // Delmar was still being prepared, and its job is waiting for the worker.
    const [job] = await queue.fetch(PREPARE_FILE);
    const [delmar] = await again.select().from(submissions).where(eq(submissions.id, one.files[1]!.id));
    expect(job!.data).toMatchObject({ submissionId: delmar!.id, preparation: delmar!.preparation });
  } finally {
    await queue.stop({ graceful: false });
    await again.$client.end();
  }
  await expect(restoreBackup(file, copy)).rejects.toThrow(/already has data/);
}, 60_000);

it("a restored backup finishes the report changes and the questions that were waiting", async () => {
  const { file, people } = await newWorkspace(db);
  const { workspaceId, id: submissionId, preparation } = file;
  await prepareFile(db, { workspaceId, submissionId, preparation }, { ...standInReader(), analysis: analysisWith(scriptedAgents().turn) });
  await act(db, people.assistant, "request_change", await reload(db, file), { feedback: "Say more about the roof." });
  await act(db, people.assistant, "ask", await reload(db, file), { question: "How old is the roof?" });
  const [change] = await db.select().from(changeRequests).where(eq(changeRequests.submissionId, submissionId));
  const [question] = await db.select().from(questions).where(eq(questions.submissionId, submissionId));
  const saved = path.join(folder, "waiting.gz");
  await writeBackup(source, saved);
  await restoreBackup(saved, resumed);

  const queue = createWorkerQueue(resumed);
  await queue.start();
  try {
    const [update] = await queue.fetch(UPDATE_REPORT);
    expect(update?.data).toEqual({ workspaceId, submissionId, changeRequestId: change!.id });
    const [asked] = await queue.fetch(ANSWER_QUESTION);
    expect(asked?.data).toEqual({ workspaceId, submissionId, questionId: question!.id });
  } finally {
    await queue.stop({ graceful: false });
  }
}, 60_000);

it("restores nothing from a backup that was cut short or altered", async () => {
  await newWorkspace(db);
  const file = path.join(folder, "good.gz");
  await writeBackup(source, file);
  const lines = gunzipSync(await readFile(file)).toString().trimEnd().split("\n");
  const restoreOf = async (changed: string[]) => {
    await writeFile(path.join(folder, "bad.gz"), gzipSync(changed.join("\n")));
    return restoreBackup(path.join(folder, "bad.gz"), damaged);
  };
  await expect(restoreOf(lines.slice(0, -1))).rejects.toThrow(/incomplete/);
  await expect(restoreOf(lines.toSpliced(-2, 1))).rejects.toThrow(/incomplete/);
  expect(await workspacesIn(damaged)).toBe(0);

  // Someone who edits a decision in the file is found out by the audit record.
  const event = lines.findIndex((line) => line.startsWith('{"table":"audit_events"'));
  const { table, row } = JSON.parse(lines[event]!) as { table: string; row: Record<string, unknown> };
  const edited = JSON.stringify({ table, row: { ...row, event: "something.else" } });
  await expect(restoreOf(lines.with(event, edited))).rejects.toThrow(/audit record .* doesn't match/);
  expect(await workspacesIn(damaged)).toBe(0);
}, 60_000);

it("the worker saves a first backup straight away, and leaves no copy behind", async () => {
  const saved = path.join(folder, "nightly.gz");
  const copies = async () => (await readdir(tmpdir())).filter((name) => name.startsWith("ledger-backup-") && !name.startsWith("ledger-backup-test-"));
  const names: string[] = [];
  expect(await checkHealth(db)).toMatchObject({ backup: "none" });
  const worker = await startWorker(source, noReader(), {
    put: async (name, file) => {
      names.push(name);
      await copyFile(file, saved);
    },
    get: async () => undefined,
  });
  try {
    await expect.poll(async () => (await checkHealth(db)).backup, { timeout: 20_000 }).toBe("ok");
  } finally {
    await worker.stop();
  }
  expect(names).toEqual([expect.stringMatching(/^ledger-\d{4}-\d{2}-\d{2}\.jsonl\.gz$/)]);
  expect(gunzipSync(await readFile(saved)).toString()).toContain('"end"');
  expect(await copies()).toEqual([]);
}, 40_000);

it("storage is off with no settings, and names what's missing when half set up", () => {
  expect(storageFromSettings({} as NodeJS.ProcessEnv)).toBeUndefined();
  const half = { BACKUP_S3_ENDPOINT: "https://example.com", BACKUP_S3_SECRET: "SENTINEL" } as unknown as NodeJS.ProcessEnv;
  expect(() => storageFromSettings(half)).toThrow("Missing: BACKUP_S3_BUCKET, BACKUP_S3_KEY_ID.");
});
