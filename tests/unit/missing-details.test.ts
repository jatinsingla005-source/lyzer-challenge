import { describe, expect, it } from "vitest";
import { expectedFacts } from "@/domain/case-truth";
import { missingDetails } from "@/domain/missing-details";
import { loadCases, loadReportDetails } from "../../scripts/data/load";
import { factsWith } from "../support/facts";

const list = loadReportDetails();
const demo = loadCases("demo");
const kessler = demo.find(({ id }) => id === "demo-07-kessler")!;
const delmar = demo.find(({ id }) => id === "demo-02-delmar")!;
const without = (truth: typeof kessler, ...keys: string[]) => missingDetails(expectedFacts({ ...truth, leftOut: keys }), list);

describe("smaller details a report needs", () => {
  it.each(demo.map((truth) => [truth.id, truth] as const))("are all in %s", (_id, truth) => expect(missingDetails(expectedFacts(truth), list)).toEqual([]));

  it.each([
    ["premium.target", "Target premium", "The premium the client hopes to pay."],
    ["terms.deductible", "Deductible", "The deductible the client wants."],
    ["risk.catastrophe", "Flood or earthquake zone", "Whether any building is in a flood zone or an earthquake zone."],
    ["locations.1.roofYear", "Roof year for Saginaw", "The year the roof was last replaced, for 3390 Holland Works Rd, Saginaw, MI 48601."],
    ["locations.1.wiring", "Wiring year for Saginaw", "The year the wiring was last replaced, for 3390 Holland Works Rd, Saginaw, MI 48601."],
    ["locations.1.alarms", "Alarms for Saginaw", "What fire and burglar alarms there are, for 3390 Holland Works Rd, Saginaw, MI 48601."],
  ])("asks for %s in one plain sentence", (key, text, ask) => expect(without(kessler, key)).toEqual([{ key, text, ask }]));

  it("asks once when several locations miss the same thing", () => {
    const details = without(delmar, "locations.1.roofYear", "locations.2.roofYear", "locations.3.roofYear", "locations.2.alarms");
    expect(details.map(({ text }) => text)).toEqual(["Roof year for Columbus, Akron and Toledo", "Alarms for Akron"]);
  });

  it("doesn't list every address when all of many locations miss the same thing", () => {
    const benning = demo.find(({ id }) => id === "demo-05-benning")!;
    const details = without(benning, ...[1, 2, 3, 4, 5].map((number) => `locations.${number}.alarms`));
    expect(details).toEqual([{ key: "locations.1.alarms", text: "Alarms for all 5 locations", ask: "What fire and burglar alarms there are, for all 5 locations." }]);
  });

  it("asks for premiums when some or all are missing", () => {
    const premium = (number: number) => `policies.${number}.premium`;
    expect(without(kessler, premium(2), premium(4))).toEqual([
      { key: premium(2), text: "Premiums for 2 of the last 5 years", ask: "The premium for each of the last 5 policy years." },
    ]);
    const all = [1, 2, 3, 4, 5].flatMap((number) => ["start", "end", "insurer", "premium"].map((field) => `policies.${number}.${field}`));
    expect(without(kessler, ...all)).toEqual([{ key: "policies.1.premium", text: "Premiums for the last 5 years", ask: "The premium for each of the last 5 policy years." }]);
  });

  it("doesn't ask a young business for years before it started", () => {
    const young = [1, 2].flatMap((number) => [
      { key: `policies.${number}.start`, values: [{ value: `${2027 - number}-02-05`, sources: ["D1-P1-L1"] }] },
      { key: `policies.${number}.premium`, values: [{ value: 9_000, sources: ["D1-P1-L1"] }] },
    ]);
    const texts = (started: number) => missingDetails([...factsWith({ "insured.startedYear": started }), ...young], list).map(({ text }) => text);
    expect(texts(2025).join()).not.toMatch(/Premiums/);
    expect(texts(1990).join()).toMatch(/Premiums for 3 of the last 5 years/);
  });

  it("doesn't call a fact missing when the papers disagree about it", () => {
    const facts = expectedFacts(kessler).map((fact) => (fact.key === "terms.deductible" ? { ...fact, values: [...fact.values, { value: 25_000, sources: ["email"] }] } : fact));
    expect(missingDetails(facts, list)).toEqual([]);
  });

  it("leaves the location details out when there's no list of locations, because the whole list is asked for", () => {
    const facts = expectedFacts(kessler).filter(({ key }) => !key.startsWith("locations."));
    expect(missingDetails(facts, list)).toEqual([]);
  });
});
