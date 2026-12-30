import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Accuracy } from "@/components/accuracy";
import { loadRuns } from "@/evals/load";
import type { SavedRun } from "@/evals/run";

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

  it("says how each round reached the models", () => {
    const run = loadRuns().find(({ name }) => name === "practice-1")!;
    const page = renderToStaticMarkup(createElement(Accuracy, { runs: [run, { ...run, name: "practice-2", route: "copilot" }] }));
    expect(page.split("through the Claude API, as in the product")).toHaveLength(2);
    expect(page.split("through GitHub Copilot")).toHaveLength(2);
  });
});
