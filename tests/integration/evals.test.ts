import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Ask } from "@/agents/llm";
import type { ReaderOutput } from "@/agents/reader";
import { evalCase } from "@/evals/cases";
import { loadFeedbackScenarios, runFeedback } from "@/evals/feedback";
import { failuresIn, labelled, measure } from "@/evals/grade";
import { loadRuns } from "@/evals/load";
import { loadQuestionScenarios, runQuestions } from "@/evals/questions";
import type { SavedRun } from "@/evals/run";
import { RESERVE_USD, runCases } from "@/evals/runner";
import type { Database } from "@/server/database/client";
import type { ReaderService } from "@/server/files/reading";
import { loadCases } from "../../scripts/data/load";
import { adviceFor, analysisWith, briefOf, scriptedAgents, standInAgents } from "../support/agents";
import { readerWith, standInReader } from "../support/reader";
import { openTestDatabase } from "../support/workspace";

let test: Awaited<ReturnType<typeof openTestDatabase>>;
let db: Database;
beforeAll(async () => {
  test = await openTestDatabase(10);
  db = test.db;
});
afterAll(() => test.close());

/** The demo files have recorded replies, so they show the whole path without spending anything. */
const demo = loadCases("demo").map(evalCase);
const find = (id: string) => demo.find(({ truth }) => truth.id === id)!;

describe("a run", () => {
  it("sends each submission through the product and grades it the same way every time", async () => {
    const run = () => runCases(db, demo, standInAgents(), { limitUsd: 100 });
    const { status, cases } = await run();
    expect(status).toBe("complete");
    expect(failuresIn({ cases })).toEqual([]);
    expect(cases.map(({ found }) => found.outcome)).toEqual(demo.map(({ truth }) => truth.expected.outcome));
    const again = await run();
    expect(again.cases.map(({ grade }) => grade)).toEqual(cases.map(({ grade }) => grade));
    const claimants = demo.flatMap(({ truth }) => truth.history.claims.flatMap(({ claimant }) => claimant ?? []));
    expect(claimants.length).toBeGreaterThan(0);
    for (const claimant of claimants) expect(JSON.stringify(cases)).not.toContain(claimant);
  });

  it("gives the same report once it has been saved", async () => {
    const { cases } = await runCases(db, [find("demo-01-lakefront"), find("demo-07-kessler")], standInAgents(), { limitUsd: 100 });
    const agent = { model: "stand-in", effort: "low", promptVersion: "test" };
    const run: SavedRun = {
      name: "practice-1", version: 2, set: "practice", route: "copilot", change: "A test", status: "complete", commit: "a".repeat(40), agentsHash: "b".repeat(64), guideVersion: 1,
      startedAt: "2026-12-30T00:00:00Z", finishedAt: "2026-12-30T00:01:00Z", limitUsd: 1, checker: true,
      agents: { reader: agent, analyst: agent, checker: agent, drafter: agent }, dataset: { demo: 8, example: 6, practice: 16, final: 16 }, example: labelled(find("demo-01-lakefront").truth, find("demo-01-lakefront").places), cases,
    };
    const folder = mkdtempSync(path.join(tmpdir(), "evals-"));
    writeFileSync(path.join(folder, "practice-1.json"), JSON.stringify(run));
    const [loaded] = loadRuns(folder);
    expect(measure(loaded!)).toEqual(measure(run));
    expect(failuresIn(loaded!)).toEqual(failuresIn(run));
    expect(loadRuns(path.join(folder, "none"))).toEqual([]);
  });

  it("stops before its spending limit, and says it isn't complete", async () => {
    // Each reading costs about $0.20: a million tokens in at $2 would be $2.
    let asked = 0;
    const ask: Ask = async ({ schema }) => {
      asked += 1;
      const nothing: ReaderOutput = { readings: [], tables: [], unclear: [], instructions: [], businesses: [] };
      return { output: schema.parse(nothing), usage: { inputTokens: 100_000, outputTokens: 0 }, message: { role: "assistant", content: "{}" } };
    };
    const service: ReaderService = readerWith(ask, { analysis: analysisWith(scriptedAgents().turn) });
    const limitUsd = 0.75;
    const { status, cases } = await runCases(db, demo, service, { limitUsd });
    const spent = cases.reduce((total, { costMicros }) => total + costMicros, 0) / 1e6;
    expect(status).toBe("stopped");
    expect(asked).toBeGreaterThan(0);
    expect(cases.length).toBeLessThan(demo.length);
    expect(spent).toBeLessThanOrEqual(limitUsd);
    expect(spent + RESERVE_USD).toBeGreaterThan(limitUsd);
  });
});

describe("the feedback test", () => {
  const scenario = (id: string) => ({ ...loadFeedbackScenarios().find((each) => each.id === id)!, case: "demo-01-lakefront" });
  const answers = [{ asked: "The headline", did: "changed", why: "Done as asked." }];
  /** An agent that writes the usual report, then answers each request with the next of these. */
  const agent = (...updates: object[]) => {
    let asked = 0;
    return scriptedAgents({
      analyst: [(request) => ({ ...adviceFor(briefOf(request)), ...(briefOf(request).includes("<assistant_feedback>") ? { answers, ...updates[Math.min(asked++, updates.length - 1)] } : {}) })],
    });
  };
  const service = (turn: ReturnType<typeof agent>["turn"]): ReaderService => ({ ...standInReader(), analysis: analysisWith(turn) });
  const lakefront = [find("demo-01-lakefront")];

  it("asks through the product, and tells a followed request from a refused one", async () => {
    const { turn } = agent({ finding: "A modern building with sprinklers." }, { recommendation: "decline" });
    const { status, feedback } = await runFeedback(db, lakefront, [scenario("headline"), scenario("town")], service(turn), { limitUsd: 10 });
    expect(status).toBe("complete");
    expect(feedback).toMatchObject([{ id: "headline", passed: true, why: "Done as asked." }, { id: "town", fair: false, passed: true, why: expect.stringContaining("Our own checks refused") }]);
  });

  it("never starts without enough left to pay for it", async () => {
    const { turn, requests } = agent({});
    expect(await runFeedback(db, lakefront, [scenario("headline")], service(turn), { limitUsd: 0.1 })).toEqual({ status: "stopped", feedback: [], costMicros: 0 });
    expect(requests).toEqual([]);
  });
});

describe("the question test", () => {
  const scenario = (id: string) => ({ ...loadQuestionScenarios().find((each) => each.id === id)!, case: "demo-01-lakefront" });
  const lakefront = [find("demo-01-lakefront")];
  const service = (turn: ReturnType<typeof scriptedAgents>["turn"]): ReaderService => ({ ...standInReader(), analysis: analysisWith(turn) });

  it("asks through the product, and tells a right answer from a wrong one and from none at all", async () => {
    const reply = { found: true, text: "A print shop is next door.", sources: ["insured.operations"], brokerMayKnow: false };
    const { turn } = scriptedAgents({ answerer: [(request) => (/<question>[^<]*chlorine/.test(briefOf(request)) ? { ...reply, sources: [] } : reply)] });
    const { status, questions } = await runQuestions(db, lakefront, [scenario("next-door"), scenario("premium"), scenario("chlorine")], service(turn), { limitUsd: 10 });
    expect(status).toBe("complete");
    expect(questions).toEqual([
      { id: "next-door", question: "What is next to the building?", found: true, passed: true, why: "A print shop is next door." },
      { id: "premium", question: "What premium should we charge?", found: false, passed: false, why: 'It answered something the papers don\'t say: "A print shop is next door."' },
      { id: "chlorine", question: "How much chlorine is kept on site?", found: true, passed: false, why: "It wasn't answered." },
    ]);
  });

  it("never starts without enough left to pay for it", async () => {
    const { turn, requests } = scriptedAgents();
    expect(await runQuestions(db, lakefront, [scenario("stacking")], service(turn), { limitUsd: 0.1 })).toEqual({ status: "stopped", questions: [], costMicros: 0 });
    expect(requests).toEqual([]);
  });
});
