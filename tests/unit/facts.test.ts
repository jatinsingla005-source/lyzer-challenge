import { expect, it } from "vitest";
import { isFactKey, readFactValue } from "@/domain/facts";
import { inOwnWords, sameReading } from "@/domain/merging";
import { maskNames } from "@/domain/views";

it.each([
  ["insured.annualSales", " $14,250,000 ", 14_250_000],
  ["locations.1.yearBuilt", "1961", 1961],
  ["cover.start", "2027-02-01", "2027-02-01"],
  ["locations.12.state", "OH", "OH"],
  ["locations.1.sprinklers", "partial", "partial"],
  ["history.claims.2.status", "open", "open"],
])("reads %s typed as %s", (key, typed, value) => {
  expect(readFactValue(key, typed)).toEqual({ value });
});

it.each([
  ["insured.name", "   "],
  ["insured.annualSales", "about 14m"],
  ["insured.annualSales", "-5"],
  ["insured.annualSales", "12.5"],
  ["locations.1.yearBuilt", "61"],
  ["cover.start", "2027-02-30"],
  ["cover.start", "02/01/2027"],
  ["locations.1.state", "Ohio"],
  ["locations.1.sprinklers", "some"],
  ["history.claims.1.status", "pending"],
  ["insured.name", "x".repeat(501)],
])("refuses %s typed as %s, and says why", (key, typed) => {
  expect(readFactValue(key, typed)).toEqual({ problem: expect.any(String) });
});

it("masks a name across line breaks, in any case, and with symbols in it", () => {
  const names: [string, string][] = [
    ["J. O'Neil (Jr.)", "Claimant 1"],
    ["Ana Ruiz", "Claimant 2"],
  ];
  expect(maskNames("ANA\n  Ruiz and j. o'neil (jr.) both claimed.", names)).toBe("Claimant 2 and Claimant 1 both claimed.");
});

it("hides an initial and surname without breaking the word before it", () => {
  const names: [string, string][] = [["R Kessler", "Claimant 1"]];
  expect(maskNames("A submission for Kessler Machine Shop. Paid to R Kessler.", names)).toBe("A submission for Kessler Machine Shop. Paid to Claimant 1.");
});

it.each([
  "insured.startedYear", "insured.employees", "insured.description",
  "risk.safety", "risk.flammables", "risk.catastrophe", "risk.declined", "risk.declinedDetail",
  "terms.deductible", "terms.windAndHail", "terms.valuation", "terms.causesOfLoss", "terms.coinsurance", "terms.businessIncome",
  "premium.expiring", "premium.target",
  "policies.1.start", "policies.1.end", "policies.1.insurer", "policies.12.premium",
  "locations.1.stories", "locations.1.roof", "locations.1.roofYear", "locations.1.wiring", "locations.1.plumbing", "locations.1.heating",
  "locations.1.protectionClass", "locations.1.hydrant", "locations.1.fireStation", "locations.1.alarms", "locations.1.exposures",
  "history.claims.1.location", "history.claims.1.description",
])("knows %s", (key) => expect(isFactKey(key)).toBe(true));

it.each(["policies.1.colour", "policies.start", "risk.arson", "terms.price", "premium.suggested", "locations.1.roofColour"])("doesn't know %s", (key) =>
  expect(isFactKey(key)).toBe(false),
);

it.each([
  ["insured.startedYear", "1958", 1958],
  ["terms.deductible", "$10,000", 10_000],
  ["premium.expiring", "$52,300", 52_300],
  ["policies.2.premium", "41,800", 41_800],
  ["policies.2.start", "2025-02-05", "2025-02-05"],
  ["locations.1.stories", "2", 2],
  ["locations.1.protectionClass", "3", 3],
  ["locations.1.roofYear", "1998", 1998],
  ["locations.1.roofYear", "original", "Original"],
  ["history.claims.1.location", "2", 2],
  ["risk.flammables", "yes", "yes"],
  ["risk.flammablesDetail", "Cutting oils, kept in a metal cabinet.", "Cutting oils, kept in a metal cabinet."],
  ["premium.target", "about $48,000", "about $48,000"],
])("reads the new fact %s typed as %s", (key, typed, value) => expect(readFactValue(key, typed)).toEqual({ value }));

it.each([
  ["insured.startedYear", "1500"],
  ["locations.1.roofYear", "1500"],
  ["locations.1.roofYear", "new"],
  ["locations.1.protectionClass", "11"],
  ["locations.1.protectionClass", "0"],
  ["history.claims.1.location", "0"],
  ["risk.flammables", "maybe"],
  ["policies.1.end", "02/05/2026"],
  ["terms.deductible", "ten thousand"],
])("refuses the new fact %s typed as %s", (key, typed) => expect(readFactValue(key, typed)).toEqual({ problem: expect.any(String) }));

it.each([
  ["insured.operations", true],
  ["insured.description", true],
  ["premium.target", true],
  ["risk.flammablesDetail", true],
  ["history.claims.3.description", true],
  ["risk.flammables", false],
  ["insured.name", false],
  ["locations.1.roof", false],
  ["terms.deductible", false],
])("knows whether %s is in someone's own words", (key, expected) => expect(inOwnWords(key)).toBe(expected));

it("treats a roof year written as a number or as text as the same reading only when they match", () => {
  expect(sameReading("locations.1.roofYear", "Original", "original")).toBe(true);
  expect(sameReading("locations.1.roofYear", "Original", 1998)).toBe(false);
});
