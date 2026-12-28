import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { FactValue, RuleInput } from "@/domain/facts";
import { ruleIds, type RuleId } from "@/domain/guide";
import { runRules, type Outcome } from "@/domain/rules";
import { claim, fileWith, guide } from "./file";

const outcomeOf = (id: RuleId, input: RuleInput) => runRules(input, guide).find((result) => result.ruleId === id);

type Row = [id: RuleId, situation: string, outcome: Outcome, input: RuleInput];
const other = (key: string, value: FactValue, source = "values") => ({ readings: [{ key, value, source }] });
const count = (number: number) => ({ "application.claimCount": number });
const earlier = (receivedOn: string, brokerId = "another", insuredName = "Sample Works, Inc") => ({
  otherSubmissions: [{ insuredName, brokerId, receivedOn }],
});

const rows: Row[] = [
  ["C01", "name and business given", "pass", fileWith()],
  ["C01", "no name", "missing", fileWith({ "insured.name": null })],
  ["C01", "no business", "missing", fileWith({ "insured.business": null })],
  ["C02", "cover starts later", "pass", fileWith()],
  ["C02", "cover starts today", "pass", fileWith({ "cover.startDate": "2026-12-29" })],
  ["C02", "cover started yesterday", "fail", fileWith({ "cover.startDate": "2026-12-28" })],
  ["C02", "no start date", "missing", fileWith({ "cover.startDate": null })],
  ["C03", "sales given", "pass", fileWith()],
  ["C03", "no sales", "missing", fileWith({ "sales.annual": null })],
  ["C04", "every detail given", "pass", fileWith()],
  ["C04", "sprinklers stated as none", "pass", fileWith({ "location.1.sprinklers": false })],
  ["C04", "no year built", "missing", fileWith({ "location.1.yearBuilt": null })],
  ["C04", "no contents value", "missing", fileWith({ "location.1.contentsValue": null })],
  ["C04", "second location has only an address", "missing", fileWith({ "location.2.address": "2 Sample Road" })],
  ["C05", "recent, five years", "pass", fileWith()],
  ["C05", "dated exactly 90 days ago", "pass", fileWith({ "history.date": "2026-09-30", "history.from": "2021-09-30" })],
  ["C05", "dated 91 days ago", "fail", fileWith({ "history.date": "2026-09-29", "history.from": "2021-09-29" })],
  ["C05", "a day short of five years", "fail", fileWith({ "history.from": "2021-12-02" })],
  ["C05", "no claims history", "missing", fileWith({ "history.date": null, "history.from": null })],

  ["X01", "adds up", "pass", fileWith()],
  ["X01", "a dollar out", "fail", fileWith({ "values.total": 3_000_001 })],
  ["X01", "no stated total", "missing", fileWith({ "values.total": null })],
  ["X01", "broker corrects the total", "settled",
    fileWith({ "values.total": 9 }, { resolutions: [{ key: "values.total", value: 3_000_000 }] })],
  ["X01", "broker corrects the total, but it is still wrong", "fail",
    fileWith({ "values.total": 9 }, { resolutions: [{ key: "values.total", value: 10 }] })],
  ["X02", "no claims in either", "pass", fileWith()],
  ["X02", "the same claim in both", "pass", fileWith({ ...count(1), ...claim(1, 10_000) })],
  ["X02", "a claim left off the application", "fail",
    fileWith({ ...claim(1, 10_000), "application.claim.1.date": null, "application.claim.1.amount": null })],
  ["X02", "a different amount", "fail", fileWith({ ...count(1), ...claim(1, 10_000), "application.claim.1.amount": 9_000 })],
  ["X02", "application doesn't mention claims", "missing", fileWith({ "application.claimCount": null })],
  ["X02", "broker confirms the claims history is right", "settled",
    fileWith({ "history.claim.1.date": "2025-01-01", "history.claim.1.amount": 5 },
      { resolutions: [{ key: "application.claims", value: "The claims history is right" }] })],
  ["X03", "one name", "pass", fileWith()],
  ["X03", "only punctuation differs", "pass", fileWith({}, other("insured.name", "SAMPLE WORKS, INC"))],
  ["X03", "a different name", "fail", fileWith({}, other("insured.name", "Sample Walks Inc."))],
  ["X03", "no name", "missing", fileWith({ "insured.name": null })],
  ["X03", "broker confirms the name", "settled",
    fileWith({}, { ...other("insured.name", "Sample Walks Inc."), resolutions: [{ key: "insured.name", value: "Sample Works Inc." }] })],
  ["X04", "documents agree", "pass", fileWith({}, other("location.1.yearBuilt", 2005))],
  ["X04", "two building ages", "fail", fileWith({}, other("location.1.yearBuilt", 1985))],
  ["X04", "two ages, now settled", "settled",
    fileWith({}, { ...other("location.1.yearBuilt", 1985), resolutions: [{ key: "location.1.yearBuilt", value: 2005 }] })],

  ["A01", "covered state", "pass", fileWith()],
  ["A01", "state outside the list", "fail", fileWith({ "location.1.state": "TX" })],
  ["A01", "no state", "missing", fileWith({ "location.1.state": null })],
  ["A02", "allowed business", "pass", fileWith()],
  ["A02", "makes foam", "fail", fileWith({ "insured.business": "Manufacture of foam cushions" })],
  ["A02", "sells sofas but makes nothing", "pass", fileWith({ "insured.business": "Retail sale of upholstered sofas" })],
  ["A02", "nightclub", "fail", fileWith({ "insured.business": "Nightclub and bar" })],
  ["A02", "no business", "missing", fileWith({ "insured.business": null })],
  ["A03", "exactly $100m", "pass", fileWith({ "location.1.buildingValue": 99_000_000 })],
  ["A03", "a dollar over $100m", "fail", fileWith({ "location.1.buildingValue": 99_000_001 })],
  ["A03", "a value is missing", "missing", fileWith({ "location.1.buildingValue": null })],
  ["A03", "over the limit even with a value missing", "fail",
    fileWith({ "location.1.buildingValue": 100_000_001, "location.1.contentsValue": null })],

  ["R01", "exactly $25m", "pass", fileWith({ "location.1.buildingValue": 24_000_000 })],
  ["R01", "a dollar over $25m", "fail", fileWith({ "location.1.buildingValue": 24_000_001 })],
  ["R01", "a value is missing", "missing", fileWith({ "location.1.contentsValue": null })],
  ["R02", "exactly $15m", "pass", fileWith({ "location.1.buildingValue": 14_000_000 })],
  ["R02", "a dollar over $15m", "fail", fileWith({ "location.1.buildingValue": 14_000_001 })],
  ["R02", "a value is missing", "missing", fileWith({ "location.1.contentsValue": null })],
  ["R03", "open claim of exactly $100,000", "pass", fileWith({ ...count(1), ...claim(1, 100_000, undefined, "open") })],
  ["R03", "open claim a dollar over", "fail", fileWith({ ...count(1), ...claim(1, 100_001, undefined, "open") })],
  ["R03", "closed claim over the limit", "pass", fileWith({ ...count(1), ...claim(1, 100_001) })],
  ["R03", "no claims history", "missing", fileWith({ "history.date": null })],
  ["R03", "large claim with no status", "missing", fileWith({ ...count(1), ...claim(1, 100_001), "history.claim.1.status": null })],

  ["J01", "exactly 40 years old", "pass", fileWith({ "location.1.yearBuilt": 1986 })],
  ["J01", "41 years old, never updated", "fail", fileWith({ "location.1.yearBuilt": 1985 })],
  ["J01", "old, updated exactly 20 years ago", "pass",
    fileWith({ "location.1.yearBuilt": 1950, "location.1.lastMajorUpdate": 2006 })],
  ["J01", "old, updated 21 years ago", "fail",
    fileWith({ "location.1.yearBuilt": 1950, "location.1.lastMajorUpdate": 2005 })],
  ["J01", "no year built", "missing", fileWith({ "location.1.yearBuilt": null })],
  ["J02", "two claims", "pass", fileWith({ ...count(2), ...claim(1, 10), ...claim(2, 20) })],
  ["J02", "three claims", "fail", fileWith({ ...count(3), ...claim(1, 10), ...claim(2, 20), ...claim(3, 30) })],
  ["J02", "a dollar under $250,000", "pass", fileWith({ ...count(1), ...claim(1, 249_999) })],
  ["J02", "exactly $250,000", "fail", fileWith({ ...count(1), ...claim(1, 250_000) })],
  ["J02", "a claim exactly five years old counts", "fail", fileWith({ ...count(1), ...claim(1, 250_000, "2021-12-29") })],
  ["J02", "a claim over five years old doesn't", "pass", fileWith({ ...count(1), ...claim(1, 250_000, "2021-12-28") })],
  ["J02", "no claims history", "missing", fileWith({ "history.date": null })],
  ["J03", "large building with sprinklers", "pass", fileWith({ "location.1.buildingValue": 9_000_000 })],
  ["J03", "exactly $5m without sprinklers", "pass",
    fileWith({ "location.1.buildingValue": 5_000_000, "location.1.sprinklers": false })],
  ["J03", "a dollar over $5m without sprinklers", "fail",
    fileWith({ "location.1.buildingValue": 5_000_001, "location.1.sprinklers": false })],
  ["J03", "large building, sprinklers unknown", "missing",
    fileWith({ "location.1.buildingValue": 5_000_001, "location.1.sprinklers": null })],
  ["J04", "exactly $90 a square foot", "pass", fileWith({ "location.1.buildingValue": 1_800_000 })],
  ["J04", "just under $90 a square foot", "fail", fileWith({ "location.1.buildingValue": 1_799_999 })],
  ["J04", "no floor area", "missing", fileWith({ "location.1.floorArea": null })],

  ["K01", "nobody else sent it", "pass", fileWith()],
  ["K01", "another broker, exactly 90 days ago", "fail", fileWith({}, earlier("2026-09-30"))],
  ["K01", "another broker, 91 days ago", "pass", fileWith({}, earlier("2026-09-29"))],
  ["K01", "the same broker again", "pass", fileWith({}, earlier("2026-12-20", "sample"))],
  ["K01", "a different business", "pass", fileWith({}, earlier("2026-12-20", "another", "Other Works Inc"))],
  ["K01", "no name to compare", "missing", fileWith({ "insured.name": null })],
  ["K02", "authorised broker", "pass", fileWith()],
  ["K02", "broker no longer authorised", "fail", fileWith({}, { broker: { id: "sample", authorised: false } })],
  ["K02", "sender isn't on the register", "fail", fileWith({}, { broker: null })],
  ["K03", "no match", "pass", fileWith()],
  ["K03", "the business matches", "fail", fileWith({ "insured.name": "BLOCKED HOLDINGS LLC" })],
  ["K03", "the owner matches", "fail", fileWith({}, { sanctionedNames: ["jo sample"] })],
  ["K03", "no name to check", "missing", fileWith({ "insured.name": null })],
];

describe("rules", () => {
  it.each(rows)("%s: %s gives %s", (id, _situation, outcome, input) => {
    expect(outcomeOf(id, input)?.outcome).toBe(outcome);
  });

  it("has a passing and a failing case for every rule", () => {
    for (const id of ruleIds) {
      const outcomes = rows.filter(([rowId]) => rowId === id).map(([, , outcome]) => outcome);
      expect(outcomes, id).toContain("pass");
      expect(outcomes.some((outcome) => outcome === "fail" || outcome === "missing"), id).toBe(true);
    }
  });

  it("runs every rule once and says which facts it used", () => {
    const results = runRules(fileWith(), guide);
    expect(results.map(({ ruleId }) => ruleId)).toEqual([...ruleIds]);
    expect(results.find(({ ruleId }) => ruleId === "J04")?.factsUsed).toEqual([
      "location.1.buildingValue",
      "location.1.floorArea",
    ]);
  });

  it("can't settle a rule while a fact it needs has two values", () => {
    const input = fileWith({}, other("location.1.yearBuilt", 1950));
    expect(outcomeOf("J01", input)?.outcome).toBe("missing");
  });

  it("follows the guide, not the code", () => {
    const stricter = structuredClone(guide);
    stricter.rules.R01.settings.max = 2_000_000;
    expect(runRules(fileWith(), stricter).find(({ ruleId }) => ruleId === "R01")?.outcome).toBe("fail");
  });

  it("has no thresholds in code", () => {
    for (const file of readdirSync("src/domain/rules")) {
      const code = readFileSync(`src/domain/rules/${file}`, "utf8").replace(/\/\*[^]*?\*\/|\/\/.*|"[^"\n]*"/g, "");
      expect(code.match(/(?<![\w.$])(?!0\b|1\b)\d[\d_.]*/g), file).toBeNull();
    }
  });
});
