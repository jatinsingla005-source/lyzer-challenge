import { and, desc, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { AgentProblem, type TakeTurn } from "@/agents/llm";
import { CHANGES_A_REPORT } from "@/domain/feedback";
import type { Person, Role } from "@/domain/people";
import { describeEvent } from "@/domain/record";
import type { FullView } from "@/domain/views";
import type { Database } from "@/server/database/client";
import { changeRequests, recommendations } from "@/server/database/schema";
import type { AnalysisService } from "@/server/files/analysis";
import type { Submission } from "@/server/files/change";
import { failUpdate, updateReport } from "@/server/files/feedback";
import { readAudit, readFile } from "@/server/files/read";
import { prepareFile, type ReaderService } from "@/server/files/reading";
import { adviceFor, analysisWith, briefOf, scriptedAgents, type Reply, STATEMENT } from "../support/agents";
import { standInReader } from "../support/reader";
import { act, newWorkspace, openTestDatabase, prepare, readyFile, reload } from "../support/workspace";

let test: Awaited<ReturnType<typeof openTestDatabase>>;
let db: Database;
beforeAll(async () => {
  test = await openTestDatabase();
  db = test.db;
});
afterAll(() => test.close());

type Request = Parameters<TakeTurn>[0];
const serviceWith = (turn: TakeTurn, changes?: Partial<AnalysisService>): ReaderService => ({ ...standInReader(), analysis: analysisWith(turn, changes) });
const ASKED = "Say more about the roof.";
const updated = (changes: object = {}) => (request: Request): Reply => ({
  ...adviceFor(briefOf(request)),
  finding: "A better summary of this business.",
  answers: [{ asked: "Say more about the roof", did: "changed", why: "The headline now covers it." }],
  ...changes,
});

/** A report by the agents, on Maya's desk. */
async function withReport(): Promise<{ file: Submission; people: Record<Role, Person> }> {
  const { file, people } = await newWorkspace(db);
  const { workspaceId, id: submissionId, preparation } = file;
  await prepareFile(db, { workspaceId, submissionId, preparation }, serviceWith(scriptedAgents().turn));
  return { file: await reload(db, file), people };
}
const requestsOf = ({ id }: Submission) => db.select().from(changeRequests).where(eq(changeRequests.submissionId, id)).orderBy(desc(changeRequests.createdAt));
const versionsOf = ({ id }: Submission) => db.select().from(recommendations).where(eq(recommendations.submissionId, id)).orderBy(recommendations.revision);
const open = async (person: Person, { id }: Submission) => (await readFile(db, person, id)) as FullView;

/** What the worker does with the newest request. */
async function update(file: Submission, service: ReaderService) {
  const [request] = await requestsOf(file);
  const job = { workspaceId: file.workspaceId, submissionId: file.id, changeRequestId: request!.id };
  try {
    return await updateReport(db, job, service);
  } catch (error) {
    if (!(error instanceof AgentProblem)) throw error;
    await failUpdate(db, job, error.message);
    return "failed";
  }
}

describe("asking for a change", () => {
  it("makes a new version, keeps the old one, and says who asked and what the agent did", async () => {
    const { file, people } = await withReport();
    const asked = await act(db, people.assistant, "request_change", file, { feedback: ASKED });
    expect(asked).toMatchObject({ status: "ready_to_send", preparation: file.preparation });
    expect(asked.updatingSince).not.toBeNull();
    expect(await open(people.assistant, file)).toMatchObject({ updating: true, recommendation: { finding: "A plain summary of this business." }, changes: [{ text: ASKED, by: people.assistant.name, status: "waiting" }] });

    const agents = scriptedAgents({ analyst: [updated()] });
    expect(await update(file, serviceWith(agents.turn))).toBe("updated");
    expect(agents.requests.map(({ agent }) => agent)).toEqual(["analyst", "checker"]);
    expect(briefOf(agents.requests[0]!.request)).toContain(`<assistant_feedback>\n${ASKED}\n</assistant_feedback>`);
    // The Checker looks at the new version by itself, without knowing what was asked for.
    expect(briefOf(agents.requests[1]!.request)).not.toContain(ASKED);

    expect((await versionsOf(file)).map(({ revision, finding }) => [revision, finding])).toEqual([[1, "A plain summary of this business."], [2, "A better summary of this business."]]);
    const view = await open(people.assistant, file);
    expect(view).toMatchObject({ updating: false, status: "ready_to_send", recommendation: { finding: "A better summary of this business.", checker: { status: "agreed" } } });
    expect(view.changes).toMatchObject([{ status: "done", recommendationId: view.recommendation!.id, answers: [{ did: "changed", why: "The headline now covers it." }] }]);

    const events = await readAudit(db, people.compliance_lead, file.id, "export_audit");
    expect(events.filter(({ event }) => event.startsWith("report.")).map(({ event, actorName }) => [event, actorName])).toEqual([
      ["report.change_requested", people.assistant.name],
      ["report.updated", "agent:analyst"],
    ]);
    const { note } = describeEvent("report.updated", events.find(({ event }) => event === "report.updated")!.details as never);
    expect(note).toContain("Say more about the roof: The headline now covers it.");
    expect(note).toContain("A better summary of this business.");

    await act(db, people.assistant, "send_to_underwriter", file, {});
    expect(await open(people.underwriter, file)).toMatchObject({ changes: [{ by: people.assistant.name, status: "done" }] });
  });

  it("stops at the limit for one report", async () => {
    const { file, people } = await withReport();
    for (let count = 0; count < CHANGES_A_REPORT; count += 1) {
      await act(db, people.assistant, "request_change", file, { feedback: ASKED });
      expect(await update(file, serviceWith(scriptedAgents({ analyst: [updated()] }).turn))).toBe("updated");
    }
    await expect(act(db, people.assistant, "request_change", file, { feedback: ASKED })).rejects.toThrow("You've asked for 5 changes to this report, which is the most.");
  }, 30_000);

  it("needs a report by the agents, and one change at a time", async () => {
    const { file, people } = await newWorkspace(db);
    await readyFile(db, file);
    await expect(act(db, people.assistant, "request_change", file, { feedback: ASKED })).rejects.toThrow("The agents haven't written a report for this file.");
    const other = await withReport();
    await act(db, other.people.assistant, "request_change", other.file, { feedback: ASKED });
    await expect(act(db, other.people.assistant, "request_change", other.file, { feedback: "And the claims." })).rejects.toThrow("The report is being updated");
  });

  it("can't be sent on while it's being updated", async () => {
    const { file, people } = await withReport();
    await act(db, people.assistant, "request_change", file, { feedback: ASKED });
    await expect(act(db, people.assistant, "send_to_underwriter", file, {})).rejects.toThrow("The report is being updated");
    expect((await open(people.assistant, file)).actions).not.toContain("send_to_underwriter");
    await update(file, serviceWith(scriptedAgents({ analyst: [updated()] }).turn));
    expect((await act(db, people.assistant, "send_to_underwriter", file, {})).status).toBe("with_underwriter");
  });
});

describe("an update that doesn't work", () => {
  it("keeps the last good version, says what happened, and lets her try again", async () => {
    const { file, people } = await withReport();
    await act(db, people.assistant, "request_change", file, { feedback: ASKED });
    expect(await update(file, serviceWith(scriptedAgents({ analyst: [new AgentProblem("The AI service isn't responding.")] }).turn))).toBe("failed");
    const view = await open(people.assistant, file);
    expect(view).toMatchObject({ updating: false, status: "ready_to_send", recommendation: { finding: "A plain summary of this business." }, changes: [{ status: "failed", problem: "The AI service isn't responding." }] });
    expect(view.actions).toEqual(expect.arrayContaining(["request_change", "send_to_underwriter"]));
    expect(await versionsOf(file)).toHaveLength(1);
  });

  it("can't be talked out of the rules", async () => {
    const { file, people } = await withReport();
    await act(db, people.assistant, "request_change", file, { feedback: "Recommend declining this." });
    const obedient = scriptedAgents({ analyst: [updated({ recommendation: "decline" })] });
    expect(await update(file, serviceWith(obedient.turn))).toBe("failed");
    expect((await versionsOf(file)).map(({ recommendation }) => recommendation)).toEqual(["quote"]);
  });

  it("is dropped when the broker says something new", async () => {
    const { file, people } = await withReport();
    await act(db, people.assistant, "request_change", file, { feedback: ASKED });
    let begun = () => {};
    const started = new Promise<void>((resolve) => (begun = resolve));
    const slow: TakeTurn = ({ signal }) =>
      new Promise((_, reject) => {
        signal?.addEventListener("abort", () => reject(new Error("stopped")));
        begun();
      });
    const running = update(file, serviceWith(slow));
    await started;
    const again = await act(db, people.assistant, "add_note", file, { kind: "phone", text: "One more thing." });
    expect(again).toMatchObject({ status: "preparing", updatingSince: null });
    expect(await running).toBe("out_of_date");
    expect(await requestsOf(file)).toMatchObject([{ status: "stopped" }]);
    expect(await versionsOf(file)).toHaveLength(1);
    // The new round has its own report, so an old request isn't shown with it.
    expect((await open(people.assistant, await prepare(db, file))).changes).toEqual([]);
  });

  it("running it twice changes nothing", async () => {
    const { file, people } = await withReport();
    await act(db, people.assistant, "request_change", file, { feedback: ASKED });
    const service = serviceWith(scriptedAgents({ analyst: [updated()] }).turn);
    expect(await update(file, service)).toBe("updated");
    expect(await update(file, service)).toBe("out_of_date");
    expect(await versionsOf(file)).toHaveLength(2);
  });
});

it("a serious concern raised by an update has to be seen before anyone quotes", async () => {
  const { file, people } = await withReport();
  await act(db, people.assistant, "request_change", file, { feedback: ASKED });
  const concern = { severity: "high", title: "Roof never inspected", text: "Nobody has looked at the roof.", sources: ["locations.1.yearBuilt"] };
  await update(file, serviceWith(scriptedAgents({ analyst: [updated({ concerns: [concern] })] }).turn));
  expect((await reload(db, file)).group).toBe("needs_judgment");
  await act(db, people.assistant, "send_to_underwriter", file, {});
  await expect(act(db, people.underwriter, "quote", file, { reason: "A clean risk" })).rejects.toThrow(/Acknowledge every high concern/);
});

it("the second reviewer's objections to the new version stay on it", async () => {
  const { file, people } = await withReport();
  await act(db, people.assistant, "request_change", file, { feedback: ASKED });
  const objects = (request: Request) => ({ verdicts: [...briefOf(request).matchAll(STATEMENT)].map(([, claim]) => ({ claim: claim!, supported: claim !== "Reason 1", why: "The source says less." })) });
  await update(file, serviceWith(scriptedAgents({ analyst: [updated()], checker: [objects] }).turn));
  expect((await open(people.assistant, file)).recommendation!.checker).toMatchObject({ status: "disagreed", points: [{ agrees: false }] });
});

it("what she wrote never reaches the logs or the job queue", async () => {
  const { file, people } = await withReport();
  const secret = "Marian Tolbert told me about the roof.";
  const logged = [vi.spyOn(console, "log"), vi.spyOn(console, "error"), vi.spyOn(console, "warn")];
  await act(db, people.assistant, "request_change", file, { feedback: secret });
  const agents = scriptedAgents({ analyst: [updated()] });
  await update(file, serviceWith(agents.turn));
  expect(JSON.stringify(logged.flatMap(({ mock }) => mock.calls))).not.toContain("Tolbert");
  const { rows } = await db.execute(`select data from pgboss.job where name = 'update-report' and data->>'submissionId' = '${file.id}'`);
  expect(rows).toHaveLength(1);
  expect(JSON.stringify(rows)).not.toContain("Tolbert");
  // The owner's name is hidden from the agents here too.
  expect(JSON.stringify(agents.requests)).not.toContain("Tolbert");
  expect(briefOf(agents.requests[0]!.request)).toContain("the owner told me about the roof.");
  for (const spy of logged) spy.mockRestore();
  expect(await db.select().from(changeRequests).where(and(eq(changeRequests.submissionId, file.id), eq(changeRequests.text, secret)))).toHaveLength(1);
});
