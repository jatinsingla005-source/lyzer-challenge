import { describe, expect, it } from "vitest";
import { expectedFacts, receivedOn } from "@/domain/case-truth";
import { type Fact, openFacts } from "@/domain/facts";
import { claimsToPremium, policyYears, roofAge, valuePerSquareFoot, worstCaseLoss } from "@/domain/report-figures";
import { loadCases } from "../../scripts/data/load";
import { factsWith } from "../support/facts";

const demo = loadCases("demo");
const asOf = "2026-12-29";
const policy = (number: number, year: number, premium: number | null) => ({
  [`policies.${number}.start`]: `${year}-02-05`,
  [`policies.${number}.end`]: `${year + 1}-02-05`,
  [`policies.${number}.premium`]: premium,
});
const book = (changes: Parameters<typeof factsWith>[0] = {}) => openFacts(factsWith(changes));
const two = { ...policy(1, 2026, 50_000), ...policy(2, 2025, 40_000) };

describe("claims to premium", () => {
  it("is right for all eight samples", () => {
    const figures = demo.map((truth) => claimsToPremium(openFacts(expectedFacts(truth)), receivedOn(truth))?.value);
    expect(figures).toEqual([17, 11, 0, 166, 20, 22, 73, 8]);
  });

  it("names every fact it was worked out from", () => {
    const figure = claimsToPremium(book({ ...two, "history.claims.1.date": "2025-06-01" }), asOf);
    expect(figure).toEqual({ value: 22, from: ["policies.1.premium", "policies.2.premium", "history.claims.1.amount"] });
  });

  it.each([
    ["a premium is missing", { ...two, "policies.2.premium": null }],
    ["there are no policies", {}],
    ["a premium is disputed", { ...two, "policies.2.premium": [40_000, 41_000] }],
    ["a claim's amount is missing", { ...two, "history.claims.1.date": "2025-06-01", "history.claims.1.amount": null }],
    ["a claim's date is missing", { ...two, "history.claims.1.date": null }],
    ["there's no claims history", { ...two, "history.claims.count": null }],
    ["every premium is zero", { ...policy(1, 2026, 0) }],
  ])("isn't worked out when %s", (_why, changes) => expect(claimsToPremium(book(changes), asOf)).toBeNull());
});

describe("each policy year", () => {
  it("goes from the oldest to the one running now", () => {
    expect(policyYears(book({ ...two, "history.claims.1.date": "2025-06-01" }), asOf)).toEqual([
      { year: 2025, start: "2025-02-05", premium: 40_000, claims: 20_000, running: false },
      { year: 2026, start: "2026-02-05", premium: 50_000, claims: 0, running: true },
    ]);
  });

  it("counts a claim on the first day in that year, and one on the last day in the next", () => {
    const claimsOn = (date: string) => policyYears(book({ ...two, "history.claims.1.date": date }), asOf).map(({ claims }) => claims);
    expect(claimsOn("2025-02-05")).toEqual([20_000, 0]);
    expect(claimsOn("2026-02-05")).toEqual([0, 20_000]);
  });

  it("leaves a missing premium empty, and is empty without policies", () => {
    expect(policyYears(book({ ...two, "policies.2.premium": null }), asOf)[0]).toMatchObject({ premium: null });
    expect(policyYears(book(), asOf)).toEqual([]);
  });

  it("doesn't call claims zero when the claims history is missing", () => {
    expect(policyYears(book({ ...two, "history.claims.count": null }), asOf).map(({ claims }) => claims)).toEqual([null, null]);
  });

  it("ends a year where the next one starts when its end isn't written", () => {
    const years = policyYears(book({ ...two, "policies.2.end": null, "history.claims.1.date": "2026-03-01" }), asOf);
    expect(years.map(({ claims }) => claims)).toEqual([0, 20_000]);
  });
});

describe("worst-case loss", () => {
  it("is the full value of the largest location", () => {
    expect(worstCaseLoss(book({ "locations.2.address": "20 Alder Way, Dayton", "locations.2.buildingValue": 5_000_000 }))).toEqual({
      value: 6_000_000, locations: [2], from: ["locations.2.buildingValue", "locations.2.contentsValue"],
    });
  });

  it("adds up buildings at one address, however it's written", () => {
    // Both locations in the test file are at the same address.
    expect(worstCaseLoss(book({ "locations.2.address": "18 ALDER WAY, Dayton." }))).toMatchObject({ value: 8_000_000, locations: [1, 2] });
    expect(worstCaseLoss(book({ "locations.2.address": "20 Alder Way, Dayton" }))).toMatchObject({ value: 4_000_000, locations: [1] });
  });

  it("isn't worked out when any value is missing or disputed, because that building could be the largest", () => {
    expect(worstCaseLoss(book({ "locations.2.address": "20 Alder Way", "locations.2.buildingValue": null }))).toBeNull();
    expect(worstCaseLoss(book({ "locations.2.contentsValue": [1, 2] }))).toBeNull();
    expect(worstCaseLoss(openFacts([] as Fact[]))).toBeNull();
  });
});

describe("a building's roof and value", () => {
  it("counts a roof's age from its replacement, or from the building when it's original", () => {
    expect(roofAge(book({ "locations.1.roofYear": 1998 }), 1, asOf)).toEqual({ value: 28, from: ["locations.1.roofYear"] });
    expect(roofAge(book({ "locations.1.roofYear": "Original" }), 1, asOf)).toEqual({ value: 16, from: ["locations.1.roofYear", "locations.1.yearBuilt"] });
  });

  it.each([
    ["nothing is known", {}],
    ["it's original and the year built is missing", { "locations.1.roofYear": "Original", "locations.1.yearBuilt": null }],
    ["the year is in the future", { "locations.1.roofYear": 2031 }],
  ])("has no roof age when %s", (_why, changes) => expect(roofAge(book(changes), 1, asOf)).toBeNull());

  it("works out the building value for each square foot", () => {
    expect(valuePerSquareFoot(book(), 1)).toEqual({ value: 150, from: ["locations.1.buildingValue", "locations.1.floorArea"] });
    expect(valuePerSquareFoot(book({ "locations.1.floorArea": 0 }), 1)).toBeNull();
    expect(valuePerSquareFoot(book({ "locations.1.floorArea": null }), 1)).toBeNull();
  });
});
