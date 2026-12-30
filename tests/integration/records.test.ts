import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { auditTrail, checkChain } from "@/server/audit";
import type { Database } from "@/server/database/client";
import { auditEvents, decisions, guideVersions, submissions } from "@/server/database/schema";
import { applyChange, lockFile } from "@/server/files/change";
import { act, newWorkspace, openTestDatabase, readyFile, reload, sentFile } from "../support/workspace";

let test: Awaited<ReturnType<typeof openTestDatabase>>;
let db: Database;
beforeAll(async () => {
  test = await openTestDatabase();
  db = test.db;
});
afterAll(() => test.close());

/** What Postgres itself said when it refused. */
async function refusal(work: Promise<unknown>): Promise<string> {
  const error = await work.then(
    () => undefined,
    (thrown: Error) => (thrown.cause as Error | undefined) ?? thrown,
  );
  return error?.message ?? "It was allowed.";
}

describe("audit record", () => {
  it("S60 can't be changed, deleted or emptied", async () => {
    const { workspace } = await newWorkspace(db);
    const mine = eq(auditEvents.workspaceId, workspace.id);
    expect(await refusal(db.update(auditEvents).set({ actorName: "Someone else" }).where(mine))).toMatch(/can't be changed or deleted/);
    expect(await refusal(db.delete(auditEvents).where(mine))).toMatch(/can't be changed or deleted/);
    expect(await refusal(db.execute(sql`truncate audit_events`))).toMatch(/can't be changed or deleted/);
    expect(await checkChain(db, workspace.id)).toMatchObject({ intact: true });
  });

  it("S60 shows which event was changed or removed directly in the database", async () => {
    // Only a database administrator can switch the triggers off like this.
    const tamper = (change: ReturnType<typeof sql>) =>
      db.transaction(async (tx) => {
        await tx.execute(sql`set local session_replication_role = replica`);
        await tx.execute(change);
      });
    const changed = await newWorkspace(db);
    await sentFile(db, changed.people.assistant, changed.file);
    const { events } = await checkChain(db, changed.workspace.id);
    expect(events).toBeGreaterThan(4);
    await tamper(sql`update audit_events set actor_name = 'Nobody' where workspace_id = ${changed.workspace.id} and position = 3`);
    expect(await checkChain(db, changed.workspace.id)).toEqual({ intact: false, events, brokenAt: 3 });

    const removed = await newWorkspace(db);
    await sentFile(db, removed.people.assistant, removed.file);
    await tamper(sql`delete from audit_events where workspace_id = ${removed.workspace.id} and position = 2`);
    expect(await checkChain(db, removed.workspace.id)).toMatchObject({ intact: false, brokenAt: 2 });
  });

  it("undoes the change when the audit event can't be saved", async () => {
    const { file, system } = await newWorkspace(db);
    const change = db.transaction(async (tx) =>
      applyChange(tx, system, await lockFile(tx, file.workspaceId, file.id), {
        event: "file.preparing",
        restart: true,
        details: { unsaveable: "\u0000" },
      }),
    );
    expect(await refusal(change)).toMatch(/unicode|escape/i);
    expect(await reload(db, file)).toMatchObject({ status: "preparing", version: file.version, preparation: 1 });
  });

  it("keeps its order when many things happen at once", async () => {
    const { workspace, files, people } = await newWorkspace(db, ["demo-01-lakefront", "demo-05-benning", "demo-06-tolland"]);
    await Promise.all(files.flatMap((file) => [1, 2].map(() => act(db, people.assistant, "add_note", file, { kind: "message", text: "Hello" }).catch(() => undefined))));
    expect(await checkChain(db, workspace.id)).toMatchObject({ intact: true });
    const notes = (await auditTrail(db, workspace.id)).filter(({ event }) => event === "note.added");
    expect(notes.length).toBeGreaterThanOrEqual(files.length);
  });
});

describe("decisions", () => {
  const decision = { version: 1, kind: "quote", reason: "Looks fine" } as const;

  it("can't be stored for anyone who isn't a person in the same workspace", async () => {
    const { file } = await newWorkspace(db);
    const other = await newWorkspace(db);
    const values = { ...decision, workspaceId: file.workspaceId, submissionId: file.id };
    // An agent has no row in `users`, so there's no ID it could decide with.
    expect(await refusal(db.insert(decisions).values({ ...values, decidedBy: randomUUID() }))).toMatch(/decisions_decided_by/);
    expect(await refusal(db.insert(decisions).values({ ...values, decidedBy: null as unknown as string }))).toMatch(/not-null/);
    expect(await refusal(db.insert(decisions).values({ ...values, decidedBy: other.people.underwriter.id }))).toMatch(/decisions_decided_by/);
  });

  it("can't be rewritten or deleted", async () => {
    const { file, people } = await newWorkspace(db);
    await sentFile(db, people.assistant, file);
    await act(db, people.underwriter, "decline", file, { reason: "Not for us" });
    const mine = eq(decisions.submissionId, file.id);
    expect(await refusal(db.update(decisions).set({ kind: "quote" }).where(mine))).toMatch(/can't be changed/);
    expect(await refusal(db.update(decisions).set({ reason: "Another reason" }).where(mine))).toMatch(/can't be changed/);
    expect(await refusal(db.delete(decisions).where(mine))).toMatch(/can't be changed or deleted/);
  });
});

describe("rule versions", () => {
  it("S51 can't be approved by the person who drafted them, or published without approval", async () => {
    const { workspace, people } = await newWorkspace(db);
    const [current] = await db.select().from(guideVersions).where(eq(guideVersions.workspaceId, workspace.id));
    const draftedBy = people.operations_head.id;
    const draft = { workspaceId: workspace.id, version: 2, reason: "A test", draftedBy, content: current!.content };
    expect(await refusal(db.insert(guideVersions).values({ ...draft, status: "approved", approvedBy: draftedBy }))).toMatch(/not_own_change/);
    expect(await refusal(db.insert(guideVersions).values({ ...draft, status: "retired" }))).toMatch(/needs_approval/);

    const [saved] = await db.insert(guideVersions).values({ ...draft, status: "draft" }).returning();
    const mine = eq(guideVersions.id, saved!.id);
    expect(await refusal(db.update(guideVersions).set({ approvedBy: draftedBy, status: "approved" }).where(mine))).toMatch(/not_own_change/);
    expect(await refusal(db.update(guideVersions).set({ content: { ...current!.content, name: "Changed" } }).where(mine))).toMatch(/can't be edited/);
    expect(await refusal(db.delete(guideVersions).where(mine))).toMatch(/can't be changed or deleted/);
  });
});

describe("workspaces", () => {
  it("S59 are complete and separate, and the database refuses links between them", async () => {
    const one = await newWorkspace(db);
    const two = await newWorkspace(db);
    expect(Object.keys(one.people)).toHaveLength(6);
    expect(one.file.reference).toBe(two.file.reference);
    const link = db.update(submissions).set({ underwriterId: two.people.underwriter.id }).where(eq(submissions.id, one.file.id));
    expect(await refusal(link)).toMatch(/submissions_underwriter/);
    await readyFile(db, one.file);
    expect(await reload(db, two.file)).toMatchObject({ status: "preparing", version: two.file.version });
  });
});
