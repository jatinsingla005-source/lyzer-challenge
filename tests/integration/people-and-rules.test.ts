import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { and, eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Person } from "@/domain/people";
import { auditTrail } from "@/server/audit";
import type { Database } from "@/server/database/client";
import { decisions, emails, guideVersions, sessions, submissions, users } from "@/server/database/schema";
import { createWorkerQueue, PREPARE_FILE, webQueue } from "@/server/jobs/queues";
import { deactivate, handOver, listPeople, reactivate, requestAccessChange, resolveAccessChange } from "@/server/people/manage";
import { teamResults } from "@/server/results";
import { advanceRules, draftRules, listRules, previewRules, type RuleStep } from "@/server/rules/versions";
import { startWorker } from "@/worker/run";
import { readerWith, recordedReplies, scripted } from "../support/reader";
import { act, asPerson, newWorkspace, openTestDatabase, prepare, readyFile, reload, sentFile } from "../support/workspace";

let test: Awaited<ReturnType<typeof openTestDatabase>>;
let db: Database;
beforeAll(async () => {
  test = await openTestDatabase();
  db = test.db;
});
afterAll(() => test.close());

const id = () => randomUUID();

/** A second person in the same role as somebody else. */
async function colleagueOf(person: Person, name = "Sam Lee"): Promise<Person> {
  const { workspaceId, role, authorityLimit } = person;
  const [user] = await db.insert(users).values({ workspaceId, name, email: `${id()}@tarnfield.example.com`, role, authorityLimit }).returning();
  return asPerson(user!);
}

describe("people", () => {
  it("S47 signs a leaver out and gives their open files to a colleague", async () => {
    const { workspace, people, file } = await newWorkspace(db);
    const daniel = people.underwriter;
    await sentFile(db, people.assistant, file);
    const sam = await colleagueOf(daniel);
    await db.insert(sessions).values({ workspaceId: workspace.id, userId: daniel.id, token: id(), expiresAt: new Date(Date.now() + 60_000) });

    expect(await deactivate(db, people.operations_head, daniel.id, id())).toEqual({ filesMoved: 1 });
    expect(await reload(db, file)).toMatchObject({ status: "with_underwriter", underwriterId: sam.id });
    expect(await db.select().from(sessions).where(eq(sessions.userId, daniel.id))).toHaveLength(0);
    const audit = await auditTrail(db, workspace.id);
    expect(audit.map(({ event }) => event).slice(-2)).toEqual(["file.reassigned", "person.deactivated"]);

    await expect(deactivate(db, people.operations_head, sam.id, id())).rejects.toThrow(/last active underwriter/);
    await reactivate(db, people.operations_head, daniel.id, id());
    await deactivate(db, people.operations_head, sam.id, id());
    expect(await reload(db, file)).toMatchObject({ underwriterId: daniel.id });
  });

  it("S47 passes on a decided file when its reply hasn't been sent, so the broker still hears", async () => {
    const { people, file } = await newWorkspace(db);
    const daniel = people.underwriter;
    const sam = await colleagueOf(daniel);
    await sentFile(db, people.assistant, file);
    await act(db, people.operations_head, "reassign", file, { role: "underwriter", personId: daniel.id });
    await act(db, daniel, "decline", file, { reason: "Too old" });
    expect(await deactivate(db, people.operations_head, daniel.id, id())).toEqual({ filesMoved: 1 });
    await act(db, sam, "send_decision_email", file, { subject: "Our answer", text: "No" });
    await reactivate(db, people.operations_head, daniel.id, id());
    expect(await deactivate(db, people.operations_head, sam.id, id())).toEqual({ filesMoved: 0 });
  });

  it("hands over all of someone's files while they're away", async () => {
    const { people, files } = await newWorkspace(db, ["demo-01-lakefront", "demo-05-benning"]);
    const { assistant: maya, operations_head: dana } = people;
    await expect(handOver(db, dana, maya.id, id())).rejects.toThrow(/nowhere to go/);
    const sam = await colleagueOf(maya);
    expect(await handOver(db, dana, maya.id, id())).toEqual({ filesMoved: 2 });
    for (const file of files) expect(await reload(db, file)).toMatchObject({ assistantId: sam.id });
    await expect(handOver(db, maya, sam.id, id())).rejects.toMatchObject({ why: "role" });
  });

  it("moves a file to another person only when they hold the role", async () => {
    const { people, file } = await newWorkspace(db);
    await sentFile(db, people.assistant, file);
    const sam = await colleagueOf(people.underwriter);
    const move = (personId: string) => act(db, people.operations_head, "reassign", file, { role: "underwriter", personId });
    await expect(move(people.assistant.id)).rejects.toThrow();
    expect(await move(sam.id)).toMatchObject({ underwriterId: sam.id, status: "with_underwriter" });
  });

  it("changes a limit only after somebody else approves it", async () => {
    const { people } = await newWorkspace(db);
    const daniel = people.underwriter;
    const change = { role: "underwriter", authorityLimit: 40_000_000, reason: "Two years here" } as const;
    const request = await requestAccessChange(db, people.operations_head, daniel.id, change, id());
    const limit = async () => (await db.select().from(users).where(eq(users.id, daniel.id)))[0]!.authorityLimit;
    expect(await limit()).toBe(25_000_000);
    await expect(resolveAccessChange(db, people.operations_head, request.id, "approve", id())).rejects.toMatchObject({ why: "role" });
    await expect(requestAccessChange(db, people.operations_head, daniel.id, change, id())).rejects.toThrow(/already waiting/);
    await resolveAccessChange(db, people.chief_underwriting_officer, request.id, "approve", id());
    expect(await limit()).toBe(40_000_000);
    await expect(resolveAccessChange(db, people.chief_underwriting_officer, request.id, "reject", id())).rejects.toThrow(/already been answered/);
    expect(await listPeople(db, people.chief_underwriting_officer)).toMatchObject({ changes: [{ person: daniel.name, status: "approved" }] });
  });

  it("S48 won't let a role change leave a role empty", async () => {
    const { people } = await newWorkspace(db);
    const change = { role: "assistant", authorityLimit: null, reason: "Moving teams" } as const;
    const request = await requestAccessChange(db, people.operations_head, people.senior_underwriter.id, change, id());
    await expect(resolveAccessChange(db, people.chief_underwriting_officer, request.id, "approve", id())).rejects.toThrow(/last active senior/);
    expect(await listPeople(db, people.operations_head)).toMatchObject({ changes: [{ status: "waiting" }] });
  });
});

describe("changing the rules", () => {
  const lowerLimit = { changes: { R01: { limitDollars: 7_000_000 } }, reason: "Fewer large risks" };

  async function setUp() {
    const made = await newWorkspace(db, ["demo-01-lakefront", "demo-05-benning"]);
    const { operations_head: dana, chief_underwriting_officer: victoria } = made.people;
    const step = (person: Person, version: string, name: RuleStep) => advanceRules(db, person, version, name, id());
    return { ...made, dana, victoria, step };
  }

  it("S49, S50 previews, approves and publishes a change, which leaves sent files alone", async () => {
    const { people, files, dana, victoria, step } = await setUp();
    const [ready, sent] = files as [(typeof files)[0], (typeof files)[0]];
    await readyFile(db, ready);
    const before = await sentFile(db, people.assistant, sent);
    const draft = await draftRules(db, dana, lowerLimit, id());
    expect(draft.version).toBe(2);

    const preview = await previewRules(db, dana, draft.id);
    expect(preview).toMatchObject({ differences: [{ ruleId: "R01" }], filesChecked: 2 });
    expect(preview.files).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: ready.id, after: "needs_referral", keepsItsRules: false }),
        expect.objectContaining({ id: sent.id, after: "needs_referral", keepsItsRules: true }),
      ]),
    );

    await expect(step(dana, draft.id, "approve")).rejects.toMatchObject({ why: "role" });
    await expect(step(dana, draft.id, "publish")).rejects.toThrow(/Only an approved change/);
    await expect(draftRules(db, dana, lowerLimit, id())).rejects.toThrow(/already waiting/);
    await step(victoria, draft.id, "approve");
    await step(dana, draft.id, "publish");

    expect(await reload(db, sent)).toEqual(before);
    await act(db, people.assistant, "add_note", ready, { kind: "phone", text: "They called." });
    expect(await prepare(db, ready)).toMatchObject({ group: "needs_referral", guideVersionId: draft.id });
    expect((await listRules(db, people.assistant)).guides).toMatchObject([{ version: 2, status: "published" }]);
    expect((await listRules(db, dana)).guides).toHaveLength(2);
  });

  it("goes back to an earlier version as a new one", async () => {
    const { workspace, dana, victoria, step } = await setUp();
    const [first] = await db.select().from(guideVersions).where(eq(guideVersions.workspaceId, workspace.id));
    const draft = await draftRules(db, dana, lowerLimit, id());
    await step(victoria, draft.id, "approve");
    await step(victoria, draft.id, "publish");
    const undo = await draftRules(db, dana, { copyOf: first!.id, reason: "Too strict" }, id());
    expect(await previewRules(db, victoria, undo.id)).toMatchObject({ differences: [{ ruleId: "R01" }] });
    await step(victoria, undo.id, "approve");
    await step(victoria, undo.id, "publish");
    const [published] = await db.select().from(guideVersions).where(and(eq(guideVersions.workspaceId, workspace.id), eq(guideVersions.status, "published")));
    expect(published).toMatchObject({ version: 3, content: { rules: first!.content.rules } });
  });

  it("drops a rejected change, and refuses one that changes nothing", async () => {
    const { workspace, dana, victoria, step } = await setUp();
    const [first] = await db.select().from(guideVersions).where(eq(guideVersions.workspaceId, workspace.id));
    const { limitDollars } = first!.content.rules.R01.values;
    await expect(draftRules(db, dana, { changes: { R01: { limitDollars } }, reason: "None" }, id())).rejects.toThrow(/already in use/);
    const draft = await draftRules(db, dana, lowerLimit, id());
    await step(victoria, draft.id, "reject");
    await expect(step(victoria, draft.id, "approve")).rejects.toThrow(/already been finished/);
    expect(await draftRules(db, dana, lowerLimit, id())).toMatchObject({ version: 3 });
  });
});

describe("results", () => {
  it("counts the work and the time it took, for the roles that may see it", async () => {
    const { people, file } = await newWorkspace(db);
    await sentFile(db, people.assistant, file);
    await act(db, people.underwriter, "decline", file, { reason: "Too old" });
    await act(db, people.underwriter, "send_decision_email", file, { subject: "Our answer", text: "No" });
    const results = await teamResults(db, people.operations_head);
    expect(results).toMatchObject({ files: { decided: 1, received: 0 }, decisions: 1, differedFromAgent: 0, agentCostDollars: 0 });
    expect(results.firstResponseMinutes).toEqual(expect.any(Number));
    await expect(teamResults(db, people.underwriter)).rejects.toMatchObject({ why: "role" });
  });

  it("doesn't count \"we have everything\" as the first response", async () => {
    const { people, file } = await newWorkspace(db);
    await readyFile(db, file);
    await act(db, people.assistant, "send_to_underwriter", file, { email: { subject: "All here", text: "We have everything." } });
    expect((await teamResults(db, people.operations_head)).firstResponseMinutes).toBeNull();
  });
});

describe("the worker", () => {
  const reader = readerWith(scripted(...recordedReplies("demo-01-lakefront")).ask);
  // Other tests leave their jobs waiting, because they run them directly.
  beforeAll(async () => void (await (await webQueue()).deleteQueuedJobs(PREPARE_FILE)));

  it("prepares a file that a click put in the queue", async () => {
    const { people, file } = await newWorkspace(db);
    await readyFile(db, file);
    const worker = await startWorker(test.url, reader);
    try {
      await act(db, people.assistant, "add_note", file, { kind: "phone", text: "They called." });
      await expect.poll(async () => (await reload(db, file)).status, { timeout: 15_000, interval: 200 }).toBe("ready_to_send");
    } finally {
      await worker.stop();
    }
  });

  it("S55 starts a job again when the worker is killed in the middle, and does nothing twice", async () => {
    const { workspace, file } = await newWorkspace(db);
    const stuck = spawn(process.execPath, ["--import", import.meta.resolve("tsx"), "tests/support/stuck-worker.ts"], {
      env: { ...process.env, DATABASE_URL: test.url },
      stdio: ["ignore", "pipe", "inherit"],
    });
    await new Promise<void>((resolve) => stuck.stdout.on("data", (text) => String(text).includes("Reading.") && resolve()));
    stuck.kill("SIGKILL");
    await once(stuck, "exit");
    expect(await reload(db, file)).toMatchObject({ status: "preparing" });

    // A minute without a sign of life, without the wait.
    await db.execute(sql`update pgboss.job set heartbeat_on = heartbeat_on - interval '2 minutes' where name = ${PREPARE_FILE} and state = 'active'`);
    // The queue looks for dead workers once a minute, and an earlier test may have just made it look.
    await db.execute(sql`update pgboss.queue set monitor_claim_on = null, monitor_on = null where name = ${PREPARE_FILE}`);
    const upkeep = createWorkerQueue(test.url);
    await upkeep.start();
    await upkeep.supervise(PREPARE_FILE);
    const worker = await startWorker(test.url, reader);
    try {
      await expect.poll(async () => (await reload(db, file)).status, { timeout: 40_000, interval: 200 }).toBe("ready_to_send");
    } finally {
      await worker.stop();
      await upkeep.stop({ graceful: false });
    }
    const sent = await db.select().from(emails).where(eq(emails.submissionId, file.id));
    expect(sent.map(({ kind }) => kind)).toEqual(["submission"]);
    expect(await db.select().from(decisions).where(eq(decisions.submissionId, file.id))).toEqual([]);
    const prepared = (await auditTrail(db, workspace.id, file.id)).filter(({ event }) => event === "file.prepared");
    expect(prepared).toHaveLength(1);
  }, 90_000);

  it("S21 shows a file as failed after the last try", async () => {
    const { people, file } = await newWorkspace(db);
    // A round with no rules version can't be judged, which breaks preparation every time.
    await db.update(submissions).set({ guideVersionId: null }).where(eq(submissions.id, file.id));
    const worker = await startWorker(test.url, reader);
    try {
      await expect.poll(async () => (await reload(db, file)).status, { timeout: 60_000, interval: 500 }).toBe("failed");
      expect(await act(db, people.assistant, "retry", file, {})).toMatchObject({ status: "preparing" });
    } finally {
      await worker.stop();
    }
  }, 90_000);
});
