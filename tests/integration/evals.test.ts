import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Ask } from "@/agents/llm";
import type { ReaderOutput } from "@/agents/reader";
import { evalCase } from "@/evals/cases";
import { failuresIn, labelled, measure } from "@/evals/grade";
import { loadRuns } from "@/evals/load";
import type { SavedRun } from "@/evals/run";
import { RESERVE_USD, runCases } from "@/evals/runner";
import type { Database } from "@/server/database/client";
import type { ReaderService } from "@/server/files/reading";
import { loadCases } from "../../scripts/data/load";
import { analysisWith, scriptedAgents, standInAgents } from "../support/agents";
import { readerWith } from "../support/reader";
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
      name: "practice-1", set: "practice", route: "copilot", change: "A test", status: "complete", commit: "a".repeat(40), agentsHash: "b".repeat(64), guideVersion: 1,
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
