import { asc, eq } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { AgentProblem } from "@/agents/llm";
import type { Person, Role } from "@/domain/people";
import { NOT_IN_PAPERS } from "@/domain/questions";
import { describeEvent } from "@/domain/record";
import type { FullView } from "@/domain/views";
import type { Database } from "@/server/database/client";
import { agentRuns, questions, recommendations } from "@/server/database/schema";
import type { Submission } from "@/server/files/change";
import { LIVE_RUNS_A_DAY, QUESTIONS_A_DAY } from "@/server/files/limits";
import { answerAsked, failQuestion } from "@/server/files/questions";
import { readAudit, readFile } from "@/server/files/read";
import { prepareFile, type ReaderService } from "@/server/files/reading";
import { analysisWith, briefOf, type Reply, scriptedAgents } from "../support/agents";
import { factsWith } from "../support/facts";
import { standInReader } from "../support/reader";
import { act, newWorkspace, openTestDatabase, readyFile, reload } from "../support/workspace";

let test: Awaited<ReturnType<typeof openTestDatabase>>;
let db: Database;
beforeAll(async () => {
  test = await openTestDatabase();
  db = test.db;
});
afterAll(() => test.close());
afterEach(() => vi.unstubAllEnvs());

const QUESTION = "What does the business do?";
const serviceWith = (...replies: Reply[]) => {
  const agents = scriptedAgents(replies.length ? { answerer: replies } : {});
  const service: ReaderService = { ...standInReader(), analysis: analysisWith(agents.turn) };
  return { ...agents, service };
};

/** A report by the agents, on Maya's desk. */
async function withReport(): Promise<{ file: Submission; people: Record<Role, Person> }> {
  const { file, people } = await newWorkspace(db);
  const { workspaceId, id: submissionId, preparation } = file;
  await prepareFile(db, { workspaceId, submissionId, preparation }, serviceWith().service);
  return { file: await reload(db, file), people };
}
const open = async (person: Person, { id }: Submission) => (await readFile(db, person, id)) as FullView;
const asked = ({ id }: Submission) => db.select().from(questions).where(eq(questions.submissionId, id)).orderBy(asc(questions.createdAt));

/** What the worker does with the newest question. */
async function answer(file: Submission, service: ReaderService) {
  const job = { workspaceId: file.workspaceId, submissionId: file.id, questionId: (await asked(file)).at(-1)!.id };
  try {
    return await answerAsked(db, job, service);
  } catch (error) {
    if (!(error instanceof AgentProblem)) throw error;
    await failQuestion(db, job, error.message);
    return "failed";
  }
}

describe("asking about a report", () => {
  it("answers with a source, changes nothing else, and keeps both in History", async () => {
    const { file, people } = await withReport();
    const before = await reload(db, file);
    const versions = await db.$count(recommendations, eq(recommendations.submissionId, file.id));
    await act(db, people.assistant, "ask", file, { question: QUESTION });
    expect(await open(people.assistant, file)).toMatchObject({ questions: [{ text: QUESTION, status: "waiting", answer: null }] });

    const { requests, service } = serviceWith();
    expect(await answer(file, service)).toBe("answered");
    expect(requests.map(({ agent }) => agent)).toEqual(["answerer"]);
    expect(briefOf(requests[0]!.request)).toContain("Recommendation: quote");
    const view = await open(people.assistant, file);
    expect(view.questions).toMatchObject([{ status: "done", problem: null, answer: { found: true, text: "This is what the business does.", sources: ["insured.operations"] } }]);

    // Nobody's open copy goes out of date, and the report is as it was.
    expect(await reload(db, file)).toEqual(before);
    expect(await db.$count(recommendations, eq(recommendations.submissionId, file.id))).toBe(versions);

    const events = (await readAudit(db, people.compliance_lead, file.id, "export_audit")).filter(({ event }) => event.startsWith("question."));
    expect(events.map(({ event, actorName }) => [event, actorName])).toEqual([["question.asked", people.assistant.name], ["question.answered", "agent:answerer"]]);
    const notes = events.map(({ event, details }) => describeEvent(event, details as never).note);
    expect(notes[0]).toBe(QUESTION);
    expect(notes[1]).toContain("This is what the business does.");
  });

  it("says so when it isn't in the papers", async () => {
    const { file, people } = await withReport();
    await act(db, people.assistant, "ask", file, { question: "When was the roof last inspected?" });
    await answer(file, serviceWith({ found: false, text: "Maybe last year.", sources: [], brokerMayKnow: true }).service);
    expect((await open(people.assistant, file)).questions).toMatchObject([{ status: "done", answer: { found: false, text: NOT_IN_PAPERS, sources: [], brokerMayKnow: true } }]);
  });

  it("is for whoever has the report now, and shows each person only their own questions", async () => {
    const { file, people } = await withReport();
    await act(db, people.assistant, "ask", file, { question: QUESTION });
    await answer(file, serviceWith().service);
    expect((await open(people.assistant, file)).actions).toContain("ask");
    await act(db, people.assistant, "send_to_underwriter", file, {});
    await expect(act(db, people.assistant, "ask", file, { question: QUESTION })).rejects.toThrow();
    expect(await open(people.underwriter, file)).toMatchObject({ actions: expect.arrayContaining(["ask"]), questions: [] });
    expect(await open(people.compliance_lead, file)).toMatchObject({ actions: expect.not.arrayContaining(["ask"]), questions: [] });

    await act(db, people.underwriter, "refer", file, { reason: "A second look" });
    await expect(act(db, people.underwriter, "ask", file, { question: QUESTION })).rejects.toThrow();
    await act(db, people.senior_underwriter, "ask", file, { question: QUESTION });
    expect(await answer(file, serviceWith().service)).toBe("answered");
  });

  it("takes one question at a time from each person", async () => {
    const { file, people } = await withReport();
    await act(db, people.assistant, "ask", file, { question: QUESTION });
    await expect(act(db, people.assistant, "ask", file, { question: "And the roof?" })).rejects.toThrow("Wait for the answer to your last question.");
  });

  it("works on a file that was prepared by hand", async () => {
    const { file, people } = await newWorkspace(db);
    await readyFile(db, file);
    await act(db, people.assistant, "ask", file, { question: QUESTION });
    expect(await answer(file, serviceWith().service)).toBe("answered");
  });
});

describe("limits", () => {
  it(`stops at ${QUESTIONS_A_DAY} questions a day for each workspace, and says so before anyone types`, async () => {
    const { file, people } = await withReport();
    const old = { workspaceId: file.workspaceId, submissionId: file.id, preparation: file.preparation, askedBy: people.underwriter.id, text: "Earlier", status: "done" as const };
    await db.insert(questions).values({ ...old, createdAt: new Date(Date.now() - 25 * 60 * 60_000) });
    await db.insert(questions).values(Array.from({ length: QUESTIONS_A_DAY - 1 }, () => old));
    expect((await open(people.assistant, file)).whyNoAsk).toBeNull();
    await act(db, people.assistant, "ask", file, { question: QUESTION });
    await answer(file, serviceWith().service);
    const used = `This workspace has used its ${QUESTIONS_A_DAY} questions for today.`;
    expect((await open(people.assistant, file)).whyNoAsk).toBe(used);
    await expect(act(db, people.assistant, "ask", file, { question: QUESTION })).rejects.toThrow(used);
    // The rest of the report works as normal.
    expect((await act(db, people.assistant, "send_to_underwriter", file, {})).status).toBe("with_underwriter");
  });

  it("isn't held up by the limit on new reports, and respects the one on spending", async () => {
    const { file, people } = await withReport();
    const run = { workspaceId: file.workspaceId, submissionId: file.id, agent: "analyst" as const, model: "m", effort: "low", promptVersion: "p", status: "finished" as const, costMicros: 1 };
    await db.insert(agentRuns).values(Array.from({ length: LIVE_RUNS_A_DAY }, (_, index) => ({ ...run, preparation: 100 + index })));
    await act(db, people.assistant, "ask", file, { question: QUESTION });
    expect(await answer(file, serviceWith().service)).toBe("answered");

    await act(db, people.assistant, "ask", file, { question: QUESTION });
    const { requests, service } = serviceWith();
    expect(await answer(file, { ...service, dailyLimitUsd: 0 })).toBe("failed");
    expect(requests).toEqual([]);
    expect((await open(people.assistant, file)).questions.at(-1)).toMatchObject({ status: "failed", problem: "The AI agents have reached today's spending limit." });
  });

  it("says when the agents are switched off, and leaves the report alone", async () => {
    const { file, people } = await withReport();
    await act(db, people.assistant, "ask", file, { question: QUESTION });
    const { requests, service } = serviceWith();
    expect(await answer(file, { ...service, enabled: false })).toBe("failed");
    expect(requests).toEqual([]);
    vi.stubEnv("AGENTS_ENABLED", "false");
    expect(await open(people.assistant, file)).toMatchObject({ whyNoAsk: "The AI agents are switched off.", questions: [{ status: "failed", problem: "The AI agents are switched off." }], status: "ready_to_send" });
    await expect(act(db, people.assistant, "ask", file, { question: QUESTION })).rejects.toThrow("The AI agents are switched off.");
  });
});

describe("an answer that can't be used", () => {
  it("never shows a figure the agent made up", async () => {
    const { file, people } = await withReport();
    await act(db, people.assistant, "ask", file, { question: "What did the roof cost?" });
    expect(await answer(file, serviceWith({ found: true, text: "The roof cost $412,000.", sources: ["locations.1.yearBuilt"], brokerMayKnow: false }).service)).toBe("failed");
    const view = await open(people.assistant, file);
    expect(view.questions).toMatchObject([{ status: "failed", answer: null, problem: "The AI's answer couldn't be used." }]);
    expect(JSON.stringify(view)).not.toContain("412,000");
    // It can be asked again.
    await act(db, people.assistant, "ask", file, { question: QUESTION });
    expect(await answer(file, serviceWith().service)).toBe("answered");
  });

  it("is dropped when the report is prepared again, and running it twice changes nothing", async () => {
    const { file, people } = await withReport();
    await act(db, people.assistant, "ask", file, { question: QUESTION });
    const { service } = serviceWith();
    expect(await answer(file, service)).toBe("answered");
    expect(await answer(file, service)).toBe("out_of_date");
    await act(db, people.assistant, "ask", file, { question: QUESTION });
    await act(db, people.assistant, "add_note", file, { kind: "phone", text: "One more thing." });
    expect(await answer(file, service)).toBe("out_of_date");
    expect((await asked(file)).map(({ status }) => status)).toEqual(["done", "stopped"]);
    expect((await open(people.assistant, file)).questions).toEqual([]);
  });
});

it("hides people's names from the agent, the logs and the job queue", async () => {
  const { file, people } = await newWorkspace(db);
  await readyFile(db, file, factsWith({ "insured.owner": "Marian Tolbert", "history.claims.1.claimant": "Harriet Oakes" }));
  const logged = [vi.spyOn(console, "log"), vi.spyOn(console, "error"), vi.spyOn(console, "warn")];
  await act(db, people.assistant, "ask", file, { question: "Did Harriet Oakes or Marian Tolbert start the fire?" });
  const { requests, service } = serviceWith();
  await answer(file, service);
  expect(briefOf(requests[0]!.request)).toContain("Did Claimant 1 or the owner start the fire?");
  expect(JSON.stringify(requests)).not.toMatch(/Oakes|Tolbert/);
  expect(JSON.stringify(logged.flatMap(({ mock }) => mock.calls))).not.toMatch(/Oakes|Tolbert/);
  for (const spy of logged) spy.mockRestore();
  const { rows } = await db.execute(`select data from pgboss.job where name = 'answer-question' and data->>'submissionId' = '${file.id}'`);
  expect(rows).toHaveLength(1);
  expect(JSON.stringify(rows)).not.toMatch(/fire/);
  expect((await open(people.assistant, file)).questions[0]!.text).toContain("Claimant 1");
});
