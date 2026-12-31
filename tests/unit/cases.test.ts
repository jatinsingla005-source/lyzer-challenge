import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  CASE_DOCUMENTS,
  CASE_SETS,
  type CaseTruth,
  expectedFacts,
  factsAfterReply,
  receivedOn,
  shownFacts,
} from "@/domain/case-truth";
import type { Fact } from "@/domain/facts";
import { assess } from "@/domain/grouping";
import { missingDetails } from "@/domain/missing-details";
import { businessKey } from "@/domain/names";
import { type RuleContext, runRules } from "@/domain/rules";
import { DATA, loadBrokers, loadCases, loadGuide, loadPastDecisions, loadReportDetails, loadSanctions } from "../../scripts/data/load";

const cases = loadCases(...CASE_SETS);
const pastDecisions = loadPastDecisions();
const guide = loadGuide();
const registers = { brokers: loadBrokers(), sanctions: loadSanctions() };

function result(truth: CaseTruth, facts: Fact[]) {
  const context: RuleContext = {
    guide,
    asOf: receivedOn(truth),
    brokerFirm: truth.broker.firm,
    registers: { ...registers, recentSubmissions: truth.earlier ? [truth.earlier] : [] },
  };
  const results = runRules(facts, context);
  const { group, next } = assess(results);
  const ids = (matches: (each: (typeof results)[number]) => boolean) => results.filter(matches).map(({ ruleId }) => ruleId);
  return {
    outcome: next === "ready" ? group : next === "ask_broker" ? "needs_information" : next,
    failed: ids(({ outcome }) => outcome === "fail").sort(),
    missing: ids(({ outcome }) => outcome === "missing").sort(),
    settled: ids(({ settled }) => settled).sort(),
  };
}
const expected = ({ outcome, failed, missing, settled }: CaseTruth["expected"]) => ({
  outcome,
  failed: [...failed].sort(),
  missing: [...missing].sort(),
  settled: [...settled].sort(),
});

describe("each case fails only the rules it was written to fail", () => {
  it.each(cases.map((truth) => [truth.id, truth] as const))("%s", (_id, truth) => {
    expect(result(truth, expectedFacts(truth))).toEqual(expected(truth.expected));
  });
  it.each(cases.flatMap((truth) => (truth.reply ? [[truth.id, truth, truth.reply] as const] : [])))(
    "%s after the broker replies",
    (_id, truth, reply) => {
      expect(result(truth, factsAfterReply(truth))).toEqual(expected(reply.expected));
    },
  );
});

it("has the planned number of each type in each set", () => {
  const count = (set: string) =>
    cases.filter((truth) => truth.set === set).reduce<Record<string, number>>((all, { type }) => ({ ...all, [type]: (all[type] ?? 0) + 1 }), {});
  const scored = {
    clean: 2,
    missing: 3,
    contradictory: 3,
    outside_appetite: 2,
    above_authority: 2,
    judgment: 2,
    duplicate: 1,
    hostile: 1,
  };
  expect(count("demo")).toEqual({
    clean: 1,
    missing: 1,
    contradictory: 2,
    outside_appetite: 1,
    above_authority: 1,
    judgment: 1,
    duplicate: 1,
  });
  expect(count("example")).toEqual({ clean: 1, missing: 1, contradictory: 1, outside_appetite: 1, above_authority: 1, judgment: 1 });
  // Each set also has four with full papers: two clean, one with claims and one above the limit.
  const withFullPapers = { ...scored, clean: 4, above_authority: 3, judgment: 3 };
  expect(count("practice")).toEqual(withFullPapers);
  expect(count("final")).toEqual(withFullPapers);
  expect(pastDecisions).toHaveLength(40);
});

it("gives Delmar the locations and total from the brief", () => {
  const delmar = cases.find(({ id }) => id === "demo-02-delmar")!;
  expect(delmar.locations.map(({ buildingValue, contentsValue }) => buildingValue + contentsValue)).toEqual([7_200_000, 6_100_000, 5_100_000]);
  expect(shownFacts(delmar, "application").get("values.statedTotal")).toBe(18_400_000);
});

it("prepares replies for the three demo cases that need one", () => {
  expect(cases.filter(({ reply }) => reply).map(({ title }) => title)).toEqual(["Delmar Print Works", "Two warehouses", "Orrin Cold Storage"]);
});

const isFullPapers = (id: string) => id.startsWith("demo-") || /^(practice|final)-(17|18|19|20)-/.test(id);

it("uses layout C for every short final case and nowhere else", () => {
  for (const { id, set, layout } of cases) expect(layout === "C", id).toBe(set === "final" && !isFullPapers(id));
});

it("uses full broker papers for every demo case and the last four of each scored set, and nowhere else", () => {
  expect(cases.filter(({ id }) => isFullPapers(id))).toHaveLength(16);
  for (const { id, layout, details, locations, history } of cases) {
    expect(["D", "E"].includes(layout), id).toBe(isFullPapers(id));
    expect(details !== undefined, id).toBe(isFullPapers(id));
    if (details) expect([details.locations.length, details.claims.length], id).toEqual([locations.length, history.claims.length]);
  }
});

it("gives the full practice and final papers different layouts and brokers, so the final test looks unfamiliar", () => {
  const full = (set: string) => cases.filter((truth) => truth.set === set && isFullPapers(truth.id));
  expect(new Set(full("practice").map(({ layout }) => layout))).toEqual(new Set(["D"]));
  expect(new Set(full("final").map(({ layout }) => layout))).toEqual(new Set(["E"]));
  const states = (set: string) => full(set).map(({ locations }) => locations[0]!.state);
  expect(states("final").filter((state) => states("practice").includes(state))).toEqual([]);
});

it.each([
  ["practice-18-pennant", ["Target premium", "Alarms for Owensboro"]],
  ["final-18-torrance", ["Deductible", "Roof year for Mansfield"]],
])("%s misses two smaller details, and no other full papers miss any", (id, missing) => {
  const list = loadReportDetails();
  const found = (truth: CaseTruth) => missingDetails(expectedFacts(truth), list).map(({ text }) => text);
  expect(found(cases.find((truth) => truth.id === id)!)).toEqual(missing);
  for (const truth of cases.filter((each) => isFullPapers(each.id) && !/-18-/.test(each.id))) expect(found(truth), truth.id).toEqual([]);
});

it("files each case under its own set, with nothing reused between cases", () => {
  for (const { id, set } of cases) expect(id.startsWith(`${set}-`)).toBe(true);
  const unique = (list: string[]) => expect(list.filter((each, index) => list.indexOf(each) !== index)).toEqual([]);
  unique(cases.map(({ id }) => id));
  unique([...cases.map(({ insured }) => insured.name), ...pastDecisions.map(({ insuredName }) => insuredName)].map(businessKey));
  unique(cases.flatMap(({ locations }) => locations.map(({ address }) => address)));
});

it("leaves out only facts that a document would have shown", () => {
  for (const truth of cases) {
    const shown = CASE_DOCUMENTS.flatMap((document) => [...shownFacts({ ...truth, leftOut: [], changes: {} }, document).keys()]);
    for (const key of truth.leftOut) expect(shown, truth.id).toContain(key);
  }
});

it("records past decisions that the authority limits allowed", () => {
  for (const { id, decision, decidedBy, totalValue } of pastDecisions) {
    if (decision === "quote" && totalValue > guide.rules.R01.values.limitDollars) expect(decidedBy, id).toBe("senior underwriter");
  }
});

it("the register holds the earlier submission that demo-08 repeats", () => {
  const { earlier } = cases.find(({ id }) => id.startsWith("demo-08"))!;
  expect(JSON.parse(readFileSync(join(DATA, "registers", "earlier-submissions.json"), "utf8"))).toEqual([earlier]);
});
