import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import type { Fact } from "@/domain/facts";
import type { Person, Role } from "@/domain/people";
import { connect, type Database } from "@/server/database/client";
import { migrateDatabase } from "@/server/database/migrate";
import { emails, facts, submissions, users } from "@/server/database/schema";
import { ACTION_INPUTS, type ActionName, performAction, type Services } from "@/server/files/actions";
import { lockFile, type Submission } from "@/server/files/change";
import { applyRules } from "@/server/files/preparation";
import { simulateReply } from "@/server/files/sample-reply";
import { webQueue } from "@/server/jobs/queues";
import { createWorkspace } from "@/server/workspaces/create";
import type { Sample } from "@/server/workspaces/reference-data";
import { testDatabaseUrl } from "./database";
import { factsWith } from "./facts";

/** Opens a migrated test database. Records can't be deleted, so each test makes its own workspace instead. */
export async function openTestDatabase(max = 5) {
  const url = testDatabaseUrl();
  process.env.DATABASE_URL = url;
  await migrateDatabase(url);
  const db = connect(url, max);
  return {
    db,
    url,
    async close() {
      await (await webQueue()).stop();
      delete (globalThis as { ledgerQueue?: unknown }).ledgerQueue;
      await db.$client.end();
    },
  };
}

export const asPerson = ({ id, workspaceId, name, role, authorityLimit }: typeof users.$inferSelect): Person => ({
  kind: "person",
  id,
  workspaceId,
  name,
  role,
  authorityLimit,
});

export async function newWorkspace(db: Database, samples: readonly Sample[] = ["demo-01-lakefront"]) {
  const workspace = await createWorkspace(db, { samples });
  const everyone = await db.select().from(users).where(eq(users.workspaceId, workspace.id));
  const people = Object.fromEntries(everyone.map((user) => [user.role, asPerson(user)])) as Record<Role, Person>;
  const files = await db.select().from(submissions).where(eq(submissions.workspaceId, workspace.id)).orderBy(submissions.reference);
  return { workspace, people, file: files[0]!, files, system: { kind: "system", workspaceId: workspace.id } as const };
}

export async function reload(db: Database, { workspaceId, id }: Pick<Submission, "workspaceId" | "id">): Promise<Submission> {
  const [file] = await db.select().from(submissions).where(and(eq(submissions.workspaceId, workspaceId), eq(submissions.id, id)));
  return file!;
}

export const factRows = ({ workspaceId, id, preparation }: Submission, found: readonly Fact[]) =>
  found.map((fact) => ({ ...fact, workspaceId, submissionId: id, preparation, status: "verified" as const }));

/** Runs the worker's job for the file's current round. */
export async function prepare(db: Database, file: Submission): Promise<Submission> {
  const { workspaceId, id: submissionId } = file;
  const { preparation } = await reload(db, file);
  await applyRules(db, { workspaceId, submissionId, preparation });
  return reload(db, file);
}

/** Stands in for the Reader: gives a file that's being prepared these facts and lets the rules run. */
export async function readyFile(db: Database, file: Submission, found: readonly Fact[] = factsWith()): Promise<Submission> {
  await db.transaction(async (tx) => {
    const started = await lockFile(tx, file.workspaceId, file.id);
    await tx.insert(facts).values(factRows(started, found));
  });
  return prepare(db, file);
}

/** One click by one person on the newest version of a file. */
export async function act<A extends ActionName>(
  db: Database,
  person: Person,
  action: A,
  file: Pick<Submission, "workspaceId" | "id">,
  input: Parameters<typeof performAction<A>>[4],
  services?: Services,
): Promise<Submission> {
  const { version } = await reload(db, file);
  await performAction(db, person, action, { fileId: file.id, version, requestId: randomUUID() }, input, services);
  return reload(db, file);
}

/** A clean file on Daniel's desk. */
export async function sentFile(db: Database, assistant: Person, file: Submission, found?: readonly Fact[]): Promise<Submission> {
  await readyFile(db, file, found);
  return act(db, assistant, "send_to_underwriter", file, {});
}

/** Sends the drafted question unchanged and has the sample broker answer it, as the buttons do. */
export async function askAndAnswer(db: Database, assistant: Person, file: Pick<Submission, "workspaceId" | "id">): Promise<Submission> {
  const [draft] = await db
    .select({ emailId: emails.id, subject: emails.subject, text: emails.text })
    .from(emails)
    .where(and(eq(emails.submissionId, file.id), eq(emails.kind, "query"), eq(emails.status, "draft")));
  await act(db, assistant, "send_email", file, ACTION_INPUTS.send_email.parse({ kind: "query", ...draft! }));
  await simulateReply(db, assistant, file.id, randomUUID());
  return reload(db, file);
}
