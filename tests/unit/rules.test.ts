import { describe, expect, it } from "vitest";
import type { Fact } from "@/domain/facts";
import { assess } from "@/domain/grouping";
import { explainRule, guideSchema, RULE_IDS, type RuleId } from "@/domain/guide";
import { sameBusinessName } from "@/domain/names";
import { type RuleContext, runRules } from "@/domain/rules";
import { context, factsWith, settle } from "../support/facts";

const check = (id: RuleId, facts: Fact[], changes: Partial<RuleContext> = {}) =>
  runRules(facts, { ...context, ...changes }).find(({ ruleId }) => ruleId === id)!;
type Changes = Parameters<typeof factsWith>[0];

it("passes every rule on a clean submission", () => {
  const results = runRules(factsWith(), context);
  expect(results.map(({ ruleId }) => ruleId)).toEqual(RULE_IDS);
  expect(results.filter(({ outcome }) => outcome !== "pass")).toEqual([]);
  expect(assess(results)).toEqual({ group: "strong_fit", next: "ready", questions: [] });
});

const noClaims = { "history.claims.1.date": null, "history.claims.1.amount": null, "history.claims.1.status": null };
const claims = (...amounts: number[]): Changes => ({
  "history.claims.count": amounts.length,
  ...Object.fromEntries(
    amounts.flatMap((amount, index) => [
      [`history.claims.${index + 1}.date`, "2025-05-05"],
      [`history.claims.${index + 1}.amount`, amount],
      [`history.claims.${index + 1}.status`, "closed"],
    ]),
  ),
});
const value = (building: number, contents: number, other = 0): Changes => ({
  "locations.1.buildingValue": building,
  "locations.1.contentsValue": contents,
  "locations.2.buildingValue": other,
  "locations.2.contentsValue": 0,
});

describe.each<[RuleId, [string, Changes, "pass" | "fail" | "missing"][]]>([
  ["C01", [
    ["no name", { "insured.name": null }, "missing"],
    ["no description", { "insured.operations": null }, "missing"],
  ]],
  ["C02", [
    ["starts the day it arrived", { "cover.start": "2026-12-29" }, "pass"],
    ["started the day before", { "cover.start": "2026-12-28" }, "fail"],
    ["no date", { "cover.start": null }, "missing"],
    ["not a real date", { "cover.start": "2027-02-30" }, "missing"],
  ]],
  ["C03", [["no sales", { "insured.annualSales": null }, "missing"]]],
  ["C04", [
    ...["address", "state", "construction", "yearBuilt", "floorArea", "use", "sprinklers", "buildingValue", "contentsValue"].map(
      (field): [string, Changes, "missing"] => [`no ${field}`, { [`locations.2.${field}`]: null }, "missing"],
    ),
  ]],
  ["C05", [
    ["valued 90 days ago", { "history.valuedOn": "2026-09-30", "history.from": "2021-09-30" }, "pass"],
    ["valued 91 days ago", { "history.valuedOn": "2026-09-29", "history.from": "2021-09-29" }, "fail"],
    ["dated in the future", { "history.valuedOn": "2026-12-30" }, "fail"],
    ["one day short of five years", { "history.from": "2021-12-02" }, "fail"],
    ["no history", { "history.claims.count": null }, "missing"],
    ["no valuation date", { "history.valuedOn": null }, "missing"],
    ["no start date", { "history.from": null }, "missing"],
    ["an impossible number of claims", { "history.claims.count": 1e9 }, "missing"],
  ]],
  ["X01", [
    ["$1 out", { "values.statedTotal": 8_000_001 }, "fail"],
    ["two stated totals", { "values.statedTotal": [8_000_000, 8_500_000] }, "fail"],
    ["no stated total", { "values.statedTotal": null }, "missing"],
    ["one value missing", { "locations.2.contentsValue": null }, "missing"],
  ]],
  ["X02", [
    ["a claim left off", { "application.claims.count": 0, "application.claims.total": 0 }, "fail"],
    ["the same number but a different total", { "application.claims.total": 19_999 }, "fail"],
    ["both say none", { ...noClaims, "history.claims.count": 0, "application.claims.count": 0, "application.claims.total": 0 }, "pass"],
    ["the application says nothing", { "application.claims.count": null, "application.claims.total": null }, "pass"],
    ["no history to compare", { "history.claims.count": null }, "missing"],
  ]],
  ["X03", [
    ["a different name", { "insured.name": ["Fernhill Paper LLC", "Fernhall Paper LLC"] }, "fail"],
    ["a different company type", { "insured.name": ["Fernhill Paper LLC", "Fernhill Paper Inc"] }, "fail"],
    ["only punctuation and the ending differ", { "insured.name": ["Fernhill Paper, L.L.C.", "FERNHILL PAPER"] }, "pass"],
    ["no name", { "insured.name": null }, "missing"],
  ]],
  ["X04", [
    ["two building ages", { "locations.1.yearBuilt": [2010, 1974] }, "fail"],
    ["the same text in capitals", { "locations.1.construction": ["Masonry", "MASONRY"] }, "pass"],
    ["a gap isn't a contradiction", { "locations.1.yearBuilt": null }, "pass"],
  ]],
  ["A01", [
    ["a covered state in small letters", { "locations.2.state": "wv" }, "pass"],
    ["one location outside", { "locations.2.state": "TX" }, "fail"],
    ["one outside and one missing", { "locations.1.state": null, "locations.2.state": "TX" }, "fail"],
    ["a missing state", { "locations.2.state": null }, "missing"],
  ]],
  ["A02", [
    ["makes foam upholstery", { "insured.operations": "Makes foam upholstery for sofas" }, "fail"],
    ["manufactures upholstered chairs", { "insured.operations": "Upholstered chair manufacturing" }, "fail"],
    ["sells sofas", { "insured.operations": "Retailer of upholstered sofas" }, "pass"],
    ["fireworks", { "insured.operations": "Fireworks storage" }, "fail"],
    ["bulk chemicals", { "insured.operations": "Bulk storage of industrial chemicals" }, "fail"],
    ["a nightclub", { "insured.operations": "Restaurant and nightclub" }, "fail"],
    ["no description", { "insured.operations": null }, "missing"],
  ]],
  ["A03", [
    ["exactly $100m", value(60_000_000, 40_000_000), "pass"],
    ["$1 over", value(60_000_000, 40_000_001), "fail"],
    ["over even with a gap", { ...value(60_000_000, 40_000_001), "locations.2.buildingValue": null }, "fail"],
    ["under with a gap", { "locations.2.buildingValue": null }, "missing"],
  ]],
  ["R01", [
    ["exactly $25m", value(10_000_000, 5_000_000, 10_000_000), "pass"],
    ["$1 over", value(10_000_000, 5_000_000, 10_000_001), "fail"],
    ["a gap", { "locations.1.contentsValue": null }, "missing"],
  ]],
  ["R02", [
    ["exactly $15m", value(10_000_000, 5_000_000), "pass"],
    ["$1 over", value(10_000_000, 5_000_001), "fail"],
    ["a gap", { "locations.1.contentsValue": null }, "missing"],
  ]],
  ["R03", [
    ["open at $100,000", { "history.claims.1.amount": 100_000, "history.claims.1.status": "open" }, "pass"],
    ["open at $100,001", { "history.claims.1.amount": 100_001, "history.claims.1.status": "open" }, "fail"],
    ["closed at $100,001", { "history.claims.1.amount": 100_001 }, "pass"],
    ["large with no status", { "history.claims.1.amount": 100_001, "history.claims.1.status": null }, "missing"],
    ["no history", { "history.claims.count": null }, "missing"],
  ]],
  ["J01", [
    ["40 years old", { "locations.1.yearBuilt": 1986 }, "pass"],
    ["41 years old", { "locations.1.yearBuilt": 1985 }, "fail"],
    ["41 years old, updated 20 years ago", { "locations.1.yearBuilt": 1985, "locations.1.lastUpdateYear": 2006 }, "pass"],
    ["41 years old, updated 21 years ago", { "locations.1.yearBuilt": 1985, "locations.1.lastUpdateYear": 2005 }, "fail"],
    ["no year", { "locations.1.yearBuilt": null }, "missing"],
    ["old, with two update years", { "locations.1.yearBuilt": 1985, "locations.1.lastUpdateYear": [1990, 2015] }, "missing"],
  ]],
  ["J02", [
    ["two claims just under the limit", claims(125_000, 124_999), "pass"],
    ["exactly $250,000", claims(125_000, 125_000), "fail"],
    ["three small claims", claims(1, 1, 1), "fail"],
    ["a claim on the first day of the five years", { ...claims(250_000), "history.claims.1.date": "2021-12-29" }, "fail"],
    ["a claim one day too old", { ...claims(250_000), "history.claims.1.date": "2021-12-28" }, "pass"],
    ["an unknown amount", { "history.claims.1.amount": null }, "missing"],
    ["no history", { "history.claims.count": null }, "missing"],
  ]],
  ["J03", [
    ["$5m without sprinklers", { "locations.1.buildingValue": 5_000_000, "locations.1.sprinklers": "no" }, "pass"],
    ["$1 over without sprinklers", { "locations.1.buildingValue": 5_000_001, "locations.1.sprinklers": "no" }, "fail"],
    ["$1 over with partial sprinklers", { "locations.1.buildingValue": 5_000_001, "locations.1.sprinklers": "partial" }, "fail"],
    ["$1 over with sprinklers", { "locations.1.buildingValue": 5_000_001 }, "pass"],
    ["large, sprinklers unknown", { "locations.1.buildingValue": 5_000_001, "locations.1.sprinklers": null }, "missing"],
  ]],
  ["J04", [
    ["exactly $90 a square foot", { "locations.1.buildingValue": 1_800_000 }, "pass"],
    ["$1 under", { "locations.1.buildingValue": 1_799_999 }, "fail"],
    ["no floor area", { "locations.1.floorArea": null }, "missing"],
  ]],
  ["K01", [
    ["the same name", { "insured.name": "Quarry Lane Foods" }, "fail"],
    ["another name at the same address", { "locations.2.address": "4 Quarry Lane, Lima" }, "fail"],
    ["no name", { "insured.name": null }, "missing"],
  ]],
  ["K03", [
    ["a listed name", { "insured.name": "Vostrane Trading LLC" }, "fail"],
    ["an alias inside a longer name", { "insured.name": "The Vostrane Metals Group of Ohio" }, "fail"],
    ["listed under one of two names", { "insured.name": ["Fernhill Paper LLC", "Vostrane Trading"] }, "fail"],
    ["one word in common", { "insured.name": "Vostrane Bakery" }, "pass"],
    ["no name", { "insured.name": null }, "missing"],
  ]],
])("%s", (id, cases) => {
  it.each(cases)("%s", (_name, changes, outcome) => {
    expect(check(id, factsWith(changes)).outcome).toBe(outcome);
  });
});

describe("clearance depends on who sent it and when", () => {
  const repeat = factsWith({ "insured.name": "Quarry Lane Foods" });
  it.each([
    ["2027-03-17", "fail"],
    ["2027-03-18", "pass"],
  ])("K01 on %s is %s", (asOf, outcome) => {
    expect(check("K01", repeat, { asOf }).outcome).toBe(outcome);
  });
  it("K01 passes when the same broker sends it again", () => {
    expect(check("K01", repeat, { brokerFirm: "Other Brokers" }).outcome).toBe("pass");
  });
  it.each([
    ["Test Brokers", "pass"],
    ["Lapsed Brokers", "fail"],
    ["Nobody We Know", "fail"],
  ])("K02 for %s is %s", (brokerFirm, outcome) => {
    expect(check("K02", factsWith(), { brokerFirm }).outcome).toBe(outcome);
  });
});

it("names only the facts that caused the problem", () => {
  const result = check("X04", factsWith({ "locations.2.yearBuilt": [2010, 1974] }));
  expect(result.problems).toEqual(["locations.2.yearBuilt"]);
  expect(result.factsUsed).toContain("locations.1.yearBuilt");
});

it("treats a disputed fact as unknown in every other rule", () => {
  const facts = factsWith({ "locations.1.yearBuilt": [2010, 1974] });
  expect(check("X04", facts).outcome).toBe("fail");
  expect(check("C04", facts).outcome).toBe("pass");
  expect(check("J01", facts).outcome).toBe("missing");
});

it.each<[RuleId, string, Changes, number | string]>([
  ["X01", "values.statedTotal", { "values.statedTotal": 9_000_000 }, 8_000_000],
  ["X02", "application.claims.count", { "application.claims.count": 0 }, 1],
  ["X03", "insured.name", { "insured.name": ["Fernhill Paper", "Fernhall Paper"] }, "Fernhill Paper"],
  ["X04", "locations.1.yearBuilt", { "locations.1.yearBuilt": [2010, 1974] }, 2010],
])("%s passes as settled once an answer is accepted", (id, key, changes, answer) => {
  const facts = factsWith(changes);
  expect(check(id, facts)).toMatchObject({ outcome: "fail", settled: false });
  expect(check(id, settle(facts, key, answer))).toMatchObject({ outcome: "pass", settled: true });
});

it("doesn't accept an answer that still doesn't add up", () => {
  const facts = factsWith({ "values.statedTotal": 9_000_000 });
  expect(check("X01", settle(facts, "values.statedTotal", 8_500_000)).outcome).toBe("fail");
});

describe("grouping", () => {
  const outside = { "locations.2.state": "TX" };
  const large = value(10_000_000, 5_000_000, 10_000_001);
  const old = { "locations.1.yearBuilt": 1950 };
  const group = (changes: Changes, options?: { highConcern: boolean }) =>
    assess(runRules(factsWith({ "values.statedTotal": null, ...changes }), context), options).group;

  it.each<[string, Changes, string]>([
    ["appetite comes before everything", { ...outside, ...large, ...old }, "likely_decline"],
    ["referral comes before judgment", { ...large, ...old }, "needs_referral"],
    ["judgment", old, "needs_judgment"],
    ["a repeat from another broker", { "insured.name": "Quarry Lane Foods" }, "needs_judgment"],
    ["nothing failed", {}, "strong_fit"],
  ])("%s", (_name, changes, expected) => expect(group(changes)).toBe(expected));

  it("lets a high concern move only a strong fit, and never to a better group", () => {
    const high = { highConcern: true };
    expect([group({}, high), group(old, high), group(large, high), group(outside, high)]).toEqual([
      "needs_judgment",
      "needs_judgment",
      "needs_referral",
      "likely_decline",
    ]);
  });
});

describe("next step", () => {
  const next = (changes: Changes) => assess(runRules(factsWith(changes), context));
  it("asks the broker about gaps and contradictions only", () => {
    const { next: step, questions } = next({ "locations.1.yearBuilt": null, "values.statedTotal": 1 });
    expect(step).toBe("ask_broker");
    expect(questions.map(({ ruleId }) => ruleId)).toEqual(["C04", "X01"]);
  });
  it("doesn't hold up a clear decline for a missing detail", () => {
    expect(next({ "locations.2.state": "TX", "locations.1.yearBuilt": null })).toMatchObject({
      group: "likely_decline",
      next: "ready",
    });
  });
  it("puts a sanctions match on hold before anything else", () => {
    expect(next({ "insured.name": "Vostrane Trading", "locations.2.state": "TX", "cover.start": null }).next).toBe("compliance_hold");
  });
});

it("explains each rule with the guide's own values", () => {
  for (const id of RULE_IDS) expect(explainRule(context.guide, id)).not.toMatch(/[{}]/);
  const raised = structuredClone(context.guide);
  raised.rules.R01.values.limitDollars = 30_000_000;
  expect(explainRule(raised, "R01")).toContain("$30m");
  expect(check("R01", factsWith(value(10_000_000, 5_000_000, 10_000_001)), { guide: raised }).outcome).toBe("pass");
});

it("refuses a guide with a missing or unknown rule", () => {
  const { rules } = context.guide;
  expect(guideSchema.safeParse({ ...context.guide, rules: { ...rules, K03: undefined } }).success).toBe(false);
  expect(guideSchema.safeParse({ ...context.guide, rules: { ...rules, Z01: rules.K02 } }).success).toBe(false);
});

it.each([
  ["Benning & Sons Co.", "Benning and Sons Company", true],
  ["O'Hara Foods", "OHara Foods", true],
  ["Limited", "Ltd", false],
  ["Harbor Lamp Company", "Harbor Lamp Company LLC", true],
  ["Harbor Lamp Company LLC", "Harbor Lamp", true],
  ["Harbor Lamp LLC", "Harbor Lamp Inc", false],
  ["Harbor Lamp Company LLC", "Harbor Lamp Company Inc", false],
])("compares the names %s and %s", (a, b, same) => expect(sameBusinessName(a, b)).toBe(same));
