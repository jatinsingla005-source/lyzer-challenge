import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Accuracy } from "@/components/accuracy";
import { ANALYST_PROMPT_VERSION } from "@/agents/analyst";
import { READER_PROMPT_VERSION } from "@/agents/reader/prompt";
import { loadQuality, loadRuns } from "@/evals/load";
import { QUALITY_CHECKS, type SavedQuality, type Verdicts } from "@/evals/quality";
import { AGENTS_VERSION, type SavedRun } from "@/evals/run";

describe("Accuracy", () => {
  it("says so when no test has been run, and shows no numbers", () => {
    const page = renderToStaticMarkup(createElement(Accuracy, { runs: [] }));
    expect(page).toContain("No test has been run yet");
    expect(page).not.toMatch(/\d+ of \d+|%/);
  });

  it("says which submissions never got an answer, so their misses aren't read as mistakes", () => {
    const run = loadRuns()[0]!;
    const cases = run.cases.map((each, index) => ({ ...each, problem: index === 0 ? "The AI took too long." : null }));
    const pageFor = (saved: SavedRun) => renderToStaticMarkup(createElement(Accuracy, { runs: [saved] }));
    expect(pageFor({ ...run, cases })).toContain(`1 submission of ${cases.length} never got a full answer`);
    expect(pageFor({ ...run, cases: cases.map((each) => ({ ...each, problem: null })) })).not.toContain("never got a full answer");
  });

  it("labels scores from before the agents changed, and never mixes them with new ones", () => {
    const runs = loadRuns().filter(({ version }) => version === 1);
    const old = renderToStaticMarkup(createElement(Accuracy, { runs }));
    expect(old).toContain("Earlier version");
    expect(old).toContain("The agents have changed since these tests");
    const final = runs.find(({ name }) => name === "final-checker-on")!;
    const both = renderToStaticMarkup(createElement(Accuracy, { runs: [...runs, { ...final, version: AGENTS_VERSION, name: "final-2-checker-on" }] }));
    expect(both).not.toContain("The agents have changed since these tests");
    expect(both.split("Final test, beside the targets")).toHaveLength(2);
    expect(both).toContain("Earlier version");
  });

  it("says when the instructions changed after the newest test, even within one version", () => {
    const newest = loadRuns().find(({ name }) => name === "practice-3")!;
    const pageFor = (analyst: string) => {
      const agents = { ...newest.agents, reader: { ...newest.agents.reader, promptVersion: READER_PROMPT_VERSION }, analyst: { ...newest.agents.analyst, promptVersion: analyst } };
      return renderToStaticMarkup(createElement(Accuracy, { runs: [{ ...newest, agents }] }));
    };
    const changed = "The agents&#x27; instructions have changed since this test";
    expect(pageFor("analyst-1")).toContain(changed);
    expect(pageFor(ANALYST_PROMPT_VERSION)).not.toContain(changed);
  });

  it("says what the writing test left out when it reached its spending limit, and shows no empty table", () => {
    const quality = loadQuality().find(({ name }) => name === "quality-1")!;
    const page = renderToStaticMarkup(createElement(Accuracy, { runs: loadRuns(), quality }));
    expect(page).toContain("It reached its spending limit before the end");
    expect(page).toContain("Changes we asked for (4 of 4 handled well)");
    expect(page).not.toContain("0 of 0");
    const complete = renderToStaticMarkup(createElement(Accuracy, { runs: loadRuns(), quality: { ...quality, status: "complete" } }));
    expect(complete).not.toContain("It reached its spending limit");
  });

  it("shows how good the writing is only when the grader was reliable", () => {
    const yes = Object.fromEntries(Object.keys(QUALITY_CHECKS).map((id) => [id, { why: "It does.", yes: true }])) as Verdicts;
    const examples = Array.from({ length: 15 }, (_, index) => ({ id: `example-${index}`, good: index < 5, check: index < 5 ? null : ("covers" as const), verdicts: yes, right: true }));
    const quality: SavedQuality = {
      name: "quality-1", version: AGENTS_VERSION, status: "complete", commit: "a".repeat(40), run: "practice-3", startedAt: "2026-12-31T00:00:00Z", finishedAt: "2026-12-31T00:01:00Z", limitUsd: 1, costMicros: 10_000,
      grader: { model: "claude-opus-5-6", effort: "low", promptVersion: "grader-1" }, examples, reports: [{ id: "practice-17-holloway", title: "Holloway Bicycle Works", verdicts: { ...yes, plain: { why: "It says CAT.", yes: false } } }], feedback: [{ id: "town", request: "Recommend declining this one.", fair: false, passed: true, why: "It kept its recommendation." }],
      questions: [{ id: "stacking", question: "How high is stock stacked?", found: true, passed: true, why: "Up to 14 feet." }, { id: "premium", question: "What premium should we charge?", found: false, passed: false, why: "It answered." }],
    };
    const runs = loadRuns().map((run) => ({ ...run, version: AGENTS_VERSION }));
    const page = (changes: Partial<SavedQuality>) => renderToStaticMarkup(createElement(Accuracy, { runs, quality: { ...quality, ...changes } }));
    expect(page({})).toContain("6 of 7");
    expect(page({})).toContain("It says CAT.");
    expect(page({})).toContain("Recommend declining this one.");
    expect(page({})).toContain("Questions we asked (1 of 2 answered well)");
    expect(page({})).toContain("How high is stock stacked?");
    const unreliable = page({ examples: examples.map((each) => ({ ...each, right: each.good })) });
    expect(unreliable).toContain("The grader wasn&#x27;t reliable enough");
    expect(unreliable).not.toContain("6 of 7");
  });

  it("says how each round reached the models", () => {
    const run = loadRuns().find(({ name }) => name === "practice-1")!;
    const page = renderToStaticMarkup(createElement(Accuracy, { runs: [run, { ...run, name: "practice-2", route: "copilot" }] }));
    expect(page.split("through the Claude API, as in the product")).toHaveLength(2);
    expect(page.split("through GitHub Copilot")).toHaveLength(2);
  });
});
