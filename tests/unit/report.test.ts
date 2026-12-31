import { describe, expect, it } from "vitest";
import { expectedFacts, receivedOn } from "@/domain/case-truth";
import type { Fact } from "@/domain/facts";
import { mayFold, type Report, type ReportFile, type ReportRow, reportOf } from "@/domain/report";
import type { Concern, Recommendation, RuleView } from "@/domain/views";
import { loadCases } from "../../scripts/data/load";

const all = [...loadCases("demo"), ...loadCases("practice"), ...loadCases("final")];
const truthOf = (id: string) => all.find((each) => each.id === id)!;
const asOf = "2026-12-29";

const rule = (ruleId: RuleView["ruleId"], factsUsed: string[], outcome: RuleView["outcome"] = "fail"): RuleView => ({
  ruleId, outcome, settled: false, factsUsed, problems: [], title: `Rule ${ruleId}`, explanation: `What ${ruleId} asks for.`,
});
const concern = (id: string, severity: Concern["severity"], sources: string[], title = `Concern ${id}`): Concern => ({ id, severity, title, text: `About ${id}.`, sources });
const advice = (changes: Partial<Recommendation> = {}): Recommendation => ({
  id: "r", finding: "Fine.", recommendation: "quote", condition: null, reasons: [], strengths: [], concerns: [], claimsPattern: null, disaster: null,
  checker: { status: "agreed", points: [] }, acknowledged: [], ...changes,
});
const file = (facts: Fact[], changes: Partial<ReportFile> = {}): ReportFile => ({ facts, rules: [], totalValue: 9_800_000, recommendation: advice(), asOf, ...changes });
const factsOf = (id: string) => expectedFacts(truthOf(id));
const kessler = factsOf("demo-07-kessler");
const without = (facts: Fact[], pattern: RegExp) => facts.filter(({ key }) => !pattern.test(key));
const rowIn = (rows: readonly ReportRow[], label: string) => rows.find((row) => row.label === label)!;
const texts = (rows: readonly ReportRow[]) => rows.map(({ label, text }) => [label, text]);

describe("Kessler's report", () => {
  const report = reportOf(file(kessler));

  it("has the four figures an underwriter looks at first", () => {
    expect(texts(report.figures)).toEqual([
      ["Insured value", "$9,800,000"],
      ["Target premium", "About $48,000"],
      ["Claims, 5 years", "$146,500"],
      ["Claims to premium", "73%"],
    ]);
    expect(report.figures[1]!.note).toBe("With a $25,000 deductible if that helps");
    expect(report.figures[2]!.note).toBe("3 claims");
  });

  it("says where it is, or how many places there are", () => {
    expect(report.place).toBe("Saginaw, MI");
    expect(reportOf(file(factsOf("practice-20-copperline"))).place).toMatch(/^\d+ locations$/);
    expect(reportOf(file([])).place).toBeNull();
  });

  it("shows what a calculation was made from", () => {
    const ratio = report.figures[3]!;
    expect(ratio.inputs).toContainEqual({ label: "Premium, policy 1", text: "$52,300", sources: kessler.find(({ key }) => key === "policies.1.premium")!.values[0]!.sources });
    expect(ratio.inputs).toHaveLength(8);
    expect(ratio.how).toContain("still running");
  });

  it("describes the business and the building in short rows", () => {
    expect(texts(report.business)).toEqual([
      ["What it does", "Precision machining of steel and aluminum parts"],
      ["In business since", "1958"],
      ["Staff", "67 full time"],
      ["Annual sales", "$14,000,000"],
      ["Hazards on site", "Cutting oil and hydraulic oil, about 600 gallons, in drums on spill pallets."],
      ["Safety program", "Written program, monthly machine checks, and hot work permits."],
    ]);
    expect(report.buildings).toHaveLength(1);
    expect(texts(report.buildings[0]!.rows)).toEqual([
      ["Construction", "Joisted masonry, 1 story"],
      ["Built", "1961"],
      ["Roof", "Built-up on wood deck, replaced 1998, 28 years ago"],
      ["Systems", "Wiring 1998, plumbing original, heating 1998"],
      ["Used for", "Machine shop"],
      ["Size", "52,500 sq ft, insured at $131 for each"],
      ["Sprinklers", "Yes"],
      ["Alarms", "Central station"],
      ["Fire service", "Class 3, hydrant 200 ft, station 1.3 miles"],
      ["Neighbors", "Left: parking, 60 ft. Right: tool supplier, 50 ft. Front: road, 65 ft. Rear: rail line, 120 ft."],
    ]);
  });

  it("gives the last update beside the year it was built only when the roof doesn't already say it", () => {
    const facts = kessler.map((fact) => (fact.key === "locations.1.lastUpdateYear" ? { ...fact, values: [{ ...fact.values[0]!, value: 2015 }] } : fact));
    expect(rowIn(reportOf(file(facts)).buildings[0]!.rows, "Built").text).toBe("1961, last updated 2015");
  });

  it("puts claims beside premium for each year, newest claim first in the list", () => {
    expect(report.claims.years?.map(({ year, premium, claims }) => [year, premium, claims])).toEqual([
      [2022, 33_600, 46_300], [2023, 35_100, 0], [2024, 36_700, 61_800], [2025, 41_800, 38_400], [2026, 52_300, 0],
    ]);
    expect(report.claims.list.map(({ amount }) => amount)).toEqual(["$38,400", "$61,800", "$46,300"]);
    expect(report.claims.list[0]).toMatchObject({ date: "October 2, 2025", open: false, text: expect.stringContaining("machine control panel") });
  });

  it("shows the terms, the disaster facts and the worst case", () => {
    expect(texts(report.terms)).toEqual([["Cover starts", "February 5, 2027"], ["Deductible", "$10,000"], ["Business income", "Not requested"]]);
    expect(texts(report.disaster)).toEqual([["Flood or earthquake zone", "No, according to the application"], ["Wind and hail deductible", "2% for each location"]]);
    expect(report.worstCase).toMatchObject({ text: "$9,800,000", how: expect.stringContaining("Business income isn't included") });
    expect(report.worstCase!.inputs.map(({ text }) => text)).toEqual(["$6,900,000", "$2,900,000"]);
  });
});

describe("the amber labels", () => {
  const rows = ({ business, buildings, figures, terms, disaster }: Report) => [...figures, ...business, ...buildings.flatMap((building) => building.rows), ...terms, ...disaster];
  const flags = (changes: Partial<ReportFile>) => rows(reportOf(file(kessler, changes))).filter(({ flag }) => flag).map(({ label, flag }) => [label, flag]);

  it("appear only on the rows a failed check or a concern cites", () => {
    expect(flags({})).toEqual([]);
    expect(flags({ rules: [rule("J01", ["locations.1.yearBuilt", "locations.1.lastUpdateYear"])] })).toEqual([["Built", "Rule J01"]]);
    expect(flags({ recommendation: advice({ concerns: [concern("roof", "medium", ["locations.1.roofYear"], "Roof is 28 years old")] }) })).toEqual([["Roof", "Worth checking"]]);
  });

  it("don't appear for a check that passed, one that's waiting, or a minor point", () => {
    expect(flags({ rules: [rule("J01", ["locations.1.yearBuilt"], "pass"), rule("J02", ["history.claims.1.amount"], "missing")] })).toEqual([]);
    expect(flags({ recommendation: advice({ concerns: [concern("a", "low", ["insured.employees"])] }) })).toEqual([]);
  });

  it("show once among the four figures, on the first one they're about", () => {
    const { figures } = reportOf(file(kessler, { rules: [rule("J02", ["history.claims.1.amount"])] }));
    expect(figures.map(({ flag }) => flag)).toEqual([null, null, "Rule J02", null]);
  });

  it("never fold away a failed check, a disagreement or a serious concern", () => {
    const rows = (changes: Partial<ReportFile>) => reportOf(file(kessler, changes)).business;
    const about = (severity: Concern["severity"]) => ({ recommendation: advice({ concerns: [concern("a", severity, ["insured.employees"])] }) });
    expect(mayFold(rowIn(rows({}), "Staff"))).toBe(true);
    expect(mayFold(rowIn(rows(about("medium")), "Staff"))).toBe(true);
    expect(mayFold(rowIn(rows(about("high")), "Staff"))).toBe(false);
    expect(mayFold(rowIn(rows({ rules: [rule("J02", ["insured.employees"])] }), "Staff"))).toBe(false);
  });

  it("don't blame the size of a building for a rule about its value", () => {
    const labels = flags({ rules: [rule("R01", ["locations.1.buildingValue", "locations.1.contentsValue"])] }).map(([label]) => label);
    expect(labels).toEqual(["Insured value"]);
  });

  it("put a failed check before a concern, and the most serious concern first", () => {
    const concerns = [concern("some", "medium", ["locations.1.yearBuilt"]), concern("worst", "high", ["locations.1.yearBuilt"])];
    expect(flags({ recommendation: advice({ concerns }) })).toEqual([["Built", "Serious concern"]]);
    expect(flags({ recommendation: advice({ concerns }), rules: [rule("J01", ["locations.1.yearBuilt"])] })).toEqual([["Built", "Rule J01"]]);
  });

  it("say how much a concern matters, because its title is in the list of concerns", () => {
    const old = { ...concern("a", "high", ["locations.1.roofYear"]) };
    delete old.title;
    expect(flags({ recommendation: advice({ concerns: [old] }) })).toEqual([["Roof", "Serious concern"]]);
  });
});

describe("other shapes of report", () => {
  it("lists several locations by value, largest first, and one without a value last", () => {
    const facts = factsOf("practice-20-copperline");
    const { buildings, figures } = reportOf(file(facts));
    expect(buildings.length).toBeGreaterThan(2);
    const values = buildings.map(({ value }) => value!);
    expect(values).toEqual(values.toSorted((a, b) => b - a));
    const largest = buildings[0]!;
    const unknown = reportOf(file(without(facts, new RegExp(`^locations\\.${largest.number}\\.buildingValue$`))));
    expect(unknown.buildings.at(-1)).toMatchObject({ number: largest.number, value: null });
    expect(unknown.worstCase).toBeNull();
    expect(figures[0]!.inputs).toHaveLength(buildings.length * 2);
  });

  it("says so in one line when there are no claims, and draws no chart", () => {
    const { claims, figures } = reportOf(file(factsOf("practice-18-pennant")));
    expect(claims).toMatchObject({ list: [], years: null, none: "No claims in the history." });
    expect(rowIn(figures, "Claims, 5 years").text).toBe("None");
  });

  it("lists claims without a chart when a premium is missing", () => {
    const { claims, figures } = reportOf(file(without(kessler, /^policies\.3\.premium$/)));
    expect(claims.years).toBeNull();
    expect(claims.list).toHaveLength(3);
    expect(rowIn(figures, "Claims to premium")).toMatchObject({ text: "Not in the papers", state: "missing", inputs: [] });
  });

  it("says when the claims history itself is missing, and never calls that no claims", () => {
    const { claims, figures } = reportOf(file(without(kessler, /^history\./)));
    expect(claims).toMatchObject({ list: [], none: "The claims history isn't in the papers." });
    expect(rowIn(figures, "Claims, 5 years")).toMatchObject({ text: "Not in the papers", state: "missing" });
  });

  it("marks what's missing, and shows both values when the papers disagree", () => {
    const facts = without(kessler, /^(insured\.employees|locations\.1\.(roof|roofYear|lastUpdateYear))$/).map((fact) =>
      fact.key === "locations.1.yearBuilt" ? { ...fact, values: [...fact.values, { value: 1971, sources: ["D2-P1-L3"] }] } : fact,
    );
    const { business, buildings } = reportOf(file(facts));
    expect(rowIn(business, "Staff")).toMatchObject({ text: "Not in the papers", state: "missing", sources: [] });
    expect(rowIn(buildings[0]!.rows, "Roof")).toMatchObject({ state: "missing" });
    expect(rowIn(buildings[0]!.rows, "Built")).toMatchObject({ text: "1961 or 1971", state: "disputed", flag: "The papers disagree" });
  });

  it("keeps the facts and leaves out the advice when a person prepared it by hand", () => {
    const report = reportOf(file(kessler, { recommendation: null, rules: [rule("J01", ["locations.1.yearBuilt"])] }));
    expect(report).toMatchObject({ strengths: null, concerns: [], moreConcerns: [] });
    expect(report.checks.map(({ title }) => title)).toEqual(["Rule J01"]);
    expect(report.figures[0]!.text).toBe("$9,800,000");
  });

  it("leaves strengths out of a report made before the agents wrote them", () => {
    expect(reportOf(file(kessler, { recommendation: advice({ strengths: null }) })).strengths).toBeNull();
  });

  it("shows four concerns at most, but every serious one", () => {
    const some = ["low", "medium", "high", "medium", "low", "high"].map((severity, index) => concern(`${index}`, severity as Concern["severity"], []));
    const { concerns, moreConcerns } = reportOf(file(kessler, { recommendation: advice({ concerns: some }) }));
    expect(concerns.map(({ severity }) => severity)).toEqual(["high", "high", "medium", "medium"]);
    expect(moreConcerns).toHaveLength(2);
    const serious = Array.from({ length: 6 }, (_, index) => concern(`${index}`, "high", []));
    expect(reportOf(file(kessler, { recommendation: advice({ concerns: [...some, ...serious] }) })).concerns).toHaveLength(8);
  });

  it("keeps minor concerns out of the way, even when there's room", () => {
    const report = reportOf(file(kessler, { recommendation: advice({ concerns: [concern("a", "low", []), concern("b", "medium", [])] }) }));
    expect(report.concerns.map(({ id }) => id)).toEqual(["b"]);
    expect(report.moreConcerns.map(({ id }) => id)).toEqual(["a"]);
  });

  it("says a disaster fact once when the agent wrote about it, unless something is wrong with it", () => {
    const disaster = { text: "It isn't in a flood zone, the application says.", sources: ["risk.catastrophe"] };
    const labels = (changes: Partial<ReportFile>) => reportOf(file(kessler, { recommendation: advice({ disaster }), ...changes })).disaster.map(({ label }) => label);
    expect(labels({})).toEqual(["Wind and hail deductible"]);
    expect(labels({ facts: without(kessler, /^risk\.catastrophe/) })).toEqual(["Flood or earthquake zone", "Wind and hail deductible"]);
    const both = advice({ disaster: { ...disaster, sources: ["risk.catastrophe", "terms.windAndHail"] } });
    expect(labels({ recommendation: both })).toEqual([]);
    expect(labels({ recommendation: both, facts: without(kessler, /^terms\.windAndHail/) })).toEqual(["Wind and hail deductible"]);
  });

  it("says when cover was declined before, and only then", () => {
    expect(rowIn(reportOf(file(kessler)).business, "Declined before")).toBeUndefined();
    const declined = kessler.map((fact) => (fact.key === "risk.declined" ? { ...fact, values: [{ value: "yes", sources: [] }] } : fact));
    expect(rowIn(reportOf(file(declined)).business, "Declined before").text).toBe("Yes");
  });

  it("gives every known row a source, for every test submission", () => {
    for (const truth of all) {
      const report = reportOf({ ...file(expectedFacts(truth)), asOf: receivedOn(truth) });
      for (const row of [...report.business, ...report.buildings.flatMap(({ rows }) => rows), ...report.terms, ...report.disaster]) {
        expect(row.sources.length > 0, `${truth.id} ${row.label}`).toBe(row.state !== "missing");
        if (row.state === "missing") expect(row.text).toBe("Not in the papers");
      }
    }
  });
});
