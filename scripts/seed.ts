import { and, asc, desc, eq } from "drizzle-orm";
import { expectedFacts } from "@/domain/case-truth";
import { connect } from "@/server/database/client";
import { migrateDatabase } from "@/server/database/migrate";
import { submissions, workspaces } from "@/server/database/schema";
import { webQueue } from "@/server/jobs/queues";
import { createWorkspace } from "@/server/workspaces/create";
import { readyFile } from "../tests/support/workspace";
import { loadCases } from "./data/load";
import { localDatabaseUrl } from "./local-database";

/**
 * Fills the newest local demo workspace with the correct facts for each sample file, so screens
 * can be worked on without paying for the agents. Sign in first, then run this.
 */
const url = localDatabaseUrl();
await migrateDatabase(url);
const db = connect(url, 2);
const [newest] = await db.select().from(workspaces).where(eq(workspaces.kind, "demo")).orderBy(desc(workspaces.createdAt)).limit(1);
const workspace = newest ?? (await createWorkspace(db));
const files = await db.select().from(submissions).where(eq(submissions.workspaceId, workspace.id)).orderBy(asc(submissions.reference));
const received = await db
  .select({ id: submissions.id })
  .from(submissions)
  .where(and(eq(submissions.workspaceId, workspace.id), eq(submissions.status, "preparing"), eq(submissions.preparation, 1)));
// A demo workspace receives the samples in this order.
for (const [index, truth] of loadCases("demo").entries()) {
  const file = files[index];
  if (!file || !received.some(({ id }) => id === file.id)) continue;
  const { reference, insuredName, status } = await readyFile(db, file, expectedFacts(truth));
  console.log(`${reference} ${insuredName}: ${status}`);
}
await (await webQueue()).stop();
await db.$client.end();
