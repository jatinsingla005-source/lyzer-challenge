import { expect, it } from "vitest";
import { readFactValue } from "@/domain/facts";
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
