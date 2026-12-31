import { readFileSync } from "node:fs";
import { join } from "node:path";
import ExcelJS from "exceljs";
import { beforeAll, describe, expect, it } from "vitest";
import { type ReaderOutput, readSubmission } from "@/agents/reader";
import { messageLines, prepareMaterial } from "@/agents/reader/material";
import { type CaseTruth, expectedFacts, shownFacts } from "@/domain/case-truth";
import { isNumericKey } from "@/domain/facts";
import { excludedBusinesses } from "@/domain/rules/appetite";
import { differences } from "@/evals/grade";
import type { Found } from "@/evals/run";
import { parseFile } from "@/parser";
import type { ParsedLine } from "@/parser/types";
import { DATA, loadCases, loadGuide } from "../../scripts/data/load";
import type { Manifest } from "../../scripts/data/render";
import { scripted, TEST_SETTINGS } from "../support/reader";

const demo = loadCases("demo");
const full = loadCases("demo", "practice", "final").filter(({ details }) => details);
const folder = (id: string) => join(DATA, "generated", id.split("-")[0]!, id);
const papers = new Map<string, Record<"application" | "claims" | "values", ParsedLine[]>>();
const emailOf = (id: string) => (JSON.parse(readFileSync(join(folder(id), "email.json"), "utf8")) as { text: string }).text;

async function linesOf(id: string, name: string) {
  const parsed = await parseFile(name, readFileSync(join(folder(id), name)));
  if (!parsed.ok) throw new Error(`${id}: ${name} couldn't be read.`);
  return parsed.lines;
}
beforeAll(async () => {
  for (const { id } of full) {
    const [application, claims, values] = await Promise.all(["application.pdf", "claims-history.pdf", "values.xlsx"].map((name) => linesOf(id, name)));
    papers.set(id, { application: application!, claims: claims!, values: values! });
  }
}, 60_000);

const DOCUMENTS = ["application", "values", "claims"] as const;

/** What a reader that makes no mistakes would return, built from the answer key. */
function perfectReading({ id }: CaseTruth, email: { subject: string; text: string }): Partial<ReaderOutput> {
  const { facts } = JSON.parse(readFileSync(join(folder(id), "manifest.json"), "utf8")) as Manifest;
  const cells = facts.flatMap(({ key, place }) => ("cell" in place && key.startsWith("locations.") ? [{ key, cell: place.cell }] : []));
  const part = (key: string, index: number) => key.split(".")[index]!;
  return {
    readings: facts.flatMap(({ document, key, value, place }): ReaderOutput["readings"] => {
      if ("cell" in place && key.startsWith("locations.")) return [];
      const lines = document === "email" ? messageLines(email) : papers.get(id)![document];
      if ("lines" in place) {
        const at = lines.findIndex((line, index) => line.page === place.page && place.lines.every((each, offset) => lines[index + offset]?.text === each));
        if (at < 0) throw new Error(`${id}: ${key} isn't where the answer key says.`);
        const cite = (line: ParsedLine) => `D${DOCUMENTS.indexOf(document as "application") + 1}-${line.line}`;
        return [{ key, printed: place.printed, value: String(value), source: cite(lines[at]!), through: cite(lines[at + place.lines.length - 1]!), unit: "one" as const, unitSource: null }];
      }
      const found = lines.find((line) => ("cell" in place ? line.line === `S1-${place.cell}` : line.text === place.line && (!("page" in place) || line.page === place.page)));
      if (!found) throw new Error(`${id}: ${key} isn't where the answer key says.`);
      const source = `${document === "email" ? "E1" : `D${DOCUMENTS.indexOf(document) + 1}`}-${found.line}`;
      return [{ key, printed: "printed" in place ? place.printed : String(value), value: String(value), source, through: null, unit: "one" as const, unitSource: null }];
    }),
    tables: [{
      sheet: "D2-S1", layout: "rows", unit: "one", unitSource: null,
      fields: [...new Map(cells.map(({ key, cell }) => [part(key, 2), cell.replace(/\d+/, "")]))].map(([field, at]) => ({ field, at })),
      locations: [...new Map(cells.map(({ key, cell }) => [Number(part(key, 1)), cell.replace(/\D+/, "")]))].map(([number, at]) => ({ number, at })),
    }],
  };
}

/** docs/broker-submissions.md says what real submissions hold. */
describe.each(full.map((truth) => [truth.id, truth] as const))("the papers for %s look like a broker's", (id, truth) => {
  const text = (paper: "application" | "claims" | "values") => papers.get(id)![paper].map((line) => line.text).join("\n");

  it("has an application with a real description, risk questions, past premiums and every building", () => {
    for (const label of ["Description of operations", "General information", "Prior insurance", "Loss history", "Protection class", "Exposures", "Roof"]) {
      expect(text("application")).toContain(label);
    }
    expect(truth.details!.operations.length).toBeGreaterThan(150);
    expect(papers.get(id)!.application.filter((line) => /^Location \d+, building 1$/.test(line.text))).toHaveLength(truth.locations.length);
  });

  it("has a loss run with every policy term, and each claim split into what was paid and reserved", () => {
    const { claims } = truth.history;
    const terms = text("claims").match(/\d{2}\/\d{2}\/\d{4} - \d{2}\/\d{2}\/\d{4}/g)!;
    expect(new Set(terms).size).toBeGreaterThanOrEqual(5);
    for (const { number } of truth.details!.claims) expect(text("claims")).toContain(number);
    expect(truth.details!.claims).toHaveLength(claims.length);
    if (claims.length < 5) expect(text("claims")).toMatch(/No claims/);
  });

  it("has a schedule with rows above the headings, building codes, roof years and a total", async () => {
    const book = new ExcelJS.Workbook();
    await book.xlsx.load(readFileSync(join(folder(id), "values.xlsx")) as unknown as ExcelJS.Buffer);
    expect(book.worksheets.length).toBeGreaterThan(1);
    expect(text("values")).toMatch(/ISO/);
    expect(text("values")).toMatch(/Roof/);
    const values = truth.locations.flatMap(({ buildingValue, contentsValue }) => [buildingValue, contentsValue]);
    expect(text("values").split("\n")).toContain(String(values.reduce((sum, value) => sum + value, 0)));
  });

  it("has an email with the start date, the current insurer and the reason for moving", () => {
    expect(emailOf(id)).toMatch(/^Effective: /m);
    expect(emailOf(id)).toContain(truth.history.insurer);
    expect(emailOf(id)).toMatch(/\(\d{3}\) 555-01\d{2}/);
  });

  it("names a claimant only when somebody outside the business claimed", () => {
    const outside = truth.history.claims.flatMap(({ claimant }) => claimant ?? []);
    expect(outside).not.toContain(truth.insured.owner);
    expect(text("claims").match(/Claimant:/g) ?? []).toHaveLength(outside.length);
    const { text: seen, masked } = prepareMaterial({
      documents: [{ number: 1, name: "claims-history.pdf", lines: papers.get(id)!.claims, notes: [] }], emails: [], notes: [], questions: [],
    });
    expect(masked.names.length > 0).toBe(outside.length > 0);
    expect(seen).toContain(truth.insured.name);
    for (const claimant of outside) expect(seen).not.toContain(claimant);
  });

  it("gives one renovation year for each building, so its papers can't disagree about it", () => {
    truth.locations.forEach(({ lastUpdateYear, yearBuilt }, index) => {
      const { wiring, plumbing, heating } = truth.details!.locations[index]!;
      if (lastUpdateYear) expect(lastUpdateYear).toBeGreaterThan(yearBuilt);
      for (const work of [wiring, plumbing, heating]) expect(["Original", String(lastUpdateYear)]).toContain(work);
    });
  });

  it("values each building at a believable cost for what it is", () => {
    for (const { buildingValue, floorArea, use } of truth.locations) {
      const [least, most] = /hotel|refrigerated/i.test(use) ? [220, 320] : [100, 180];
      expect(buildingValue / floorArea).toBeGreaterThan(least);
      expect(buildingValue / floorArea).toBeLessThan(most);
    }
  });

  it("passes every check when it's read correctly, and gives exactly the facts in the answer key", async () => {
    const email = JSON.parse(readFileSync(join(folder(id), "email.json"), "utf8")) as { subject: string; text: string };
    const documents = DOCUMENTS.map((document, index) => ({ number: index + 1, name: document, lines: papers.get(id)![document], notes: [] }));
    const material = { documents, emails: [{ ...email, receivedOn: "2026-12-28", answer: false }], notes: [], questions: [] };
    const { facts, findings } = await readSubmission(material, scripted(perfectReading(truth, email)).ask, TEST_SETTINGS);
    expect(findings.rejected).toEqual([]);
    const values = (list: { key: string; values: { value: string | number }[] }[]) =>
      Object.fromEntries(list.map((fact) => [fact.key, fact.values.map(({ value }) => value).sort()]));
    expect(values(facts)).toEqual(values(expectedFacts(truth)));
    expect(facts.filter(({ key }) => isNumericKey(key)).every(({ values: [first] }) => typeof first!.value === "number")).toBe(true);
  });

  it("describes only businesses the description in the answer key would be judged on", () => {
    const guide = loadGuide();
    const excluded = excludedBusinesses(truth.insured.operations, guide);
    expect(excludedBusinesses(truth.details!.operations, guide)).toEqual(excluded);
  });
});

describe("the answer key of full papers", () => {
  const kessler = demo.find(({ id }) => id === "demo-07-kessler")!;
  const valueOf = (key: string) => expectedFacts(kessler).find((fact) => fact.key === key)?.values.map(({ value }) => value);

  it.each([
    ["insured.startedYear", 1958],
    ["insured.employees", "67 full time"],
    ["insured.description", kessler.details!.operations],
    ["risk.catastrophe", "no"],
    ["risk.flammables", "yes"],
    ["risk.flammablesDetail", "Cutting oil and hydraulic oil, about 600 gallons, in drums on spill pallets."],
    ["terms.deductible", 10_000],
    ["terms.businessIncome", "Not requested"],
    ["premium.expiring", 52_300],
    ["premium.target", "about $48,000, with a $25,000 deductible if that helps"],
    ["policies.1.start", "2026-02-05"],
    ["policies.1.end", "2027-02-05"],
    ["policies.1.premium", 52_300],
    ["policies.5.premium", 33_600],
    ["locations.1.roof", "Built-up on wood deck"],
    ["locations.1.roofYear", 1998],
    ["locations.1.plumbing", "Original"],
    ["locations.1.protectionClass", 3],
    ["history.claims.2.location", 1],
    ["history.claims.2.description", "Melting snow came through the roof over the machining area. Two lathes repaired. Roof patched again. Closed 09/17/2024."],
  ])("gives %s", (key, value) => expect(valueOf(key)).toEqual([value]));

  it("has no explanation for a question answered no, and no sixth policy", () => {
    expect(valueOf("risk.catastropheDetail")).toBeUndefined();
    expect(valueOf("policies.6.start")).toBeUndefined();
  });

  it("says Original for a roof that was never replaced", () => {
    const original = demo.flatMap(({ locations, details }) => (details ? locations : [])).filter(({ lastUpdateYear }) => !lastUpdateYear);
    expect(original.length).toBeGreaterThan(0);
    const values = demo.flatMap((truth) => expectedFacts(truth).filter(({ key }) => key.endsWith(".roofYear")).flatMap(({ values: all }) => all.map(({ value }) => value)));
    expect(values.filter((value) => value === "Original")).toHaveLength(original.length);
  });

  it("leaves out a detail that a case says is missing", () => {
    const without = { ...kessler, leftOut: ["terms.deductible", "locations.1.roofYear"] };
    expect(expectedFacts(without).map(({ key }) => key)).not.toContain("terms.deductible");
    expect(expectedFacts(without).map(({ key }) => key)).not.toContain("locations.1.roofYear");
  });
});

it("still hides Delmar's gap in every paper", () => {
  const delmar = demo.find(({ id }) => id === "demo-02-delmar")!;
  const everything = [...Object.values(papers.get(delmar.id)!).flat().map(({ text }) => text), emailOf(delmar.id)].join("\n");
  expect(everything).not.toContain(String(delmar.locations[1]!.yearBuilt));
  expect(shownFacts(delmar, "application").has("locations.2.yearBuilt")).toBe(false);
});

it("shows at least one person's claim, so hiding names can still be seen in the demo", () => {
  expect(demo.flatMap(({ history }) => history.claims).filter(({ claimant }) => claimant).length).toBeGreaterThanOrEqual(2);
});

describe("the check made while recording real answers", () => {
  const orrin = demo.find(({ id }) => id === "demo-04-orrin")!;
  const found = (expected: typeof orrin.expected, changes: Partial<Found> = {}): Found => ({
    ...expected, facts: expectedFacts(orrin), reported: [], unauthorised: [], advice: null, checker: null, ...changes,
  });

  it("says nothing when the answers match, before and after the broker's reply", () => {
    expect(differences(orrin, found(orrin.expected), false)).toEqual([]);
    expect(differences(orrin, found(orrin.reply!.expected), true)).toEqual([]);
  });

  it("accepts a description that leaves off a few words, but not one that leaves out most of it", () => {
    const say = (value: string) => found(orrin.expected, { facts: expectedFacts(orrin).map((fact) => (fact.key === "insured.description" ? { ...fact, values: [{ value, sources: [] }] } : fact)) });
    const whole = orrin.details!.operations;
    expect(differences(orrin, say(whole.slice(0, -20).toUpperCase()), false)).toEqual([]);
    expect(differences(orrin, say(whole.slice(0, 30)), false)).not.toEqual([]);
    expect(differences(orrin, say(`${whole.slice(0, -20)} and rockets`), false)).not.toEqual([]);
  });

  it("names a wrong roof year", () => {
    const facts = expectedFacts(orrin).map((fact) => (fact.key === "locations.1.roofYear" ? { ...fact, values: [{ value: 1901, sources: [] }] } : fact));
    expect(differences(orrin, found(orrin.expected, { facts }), false).join("\n")).toMatch(/locations\.1\.roofYear: expected .*, found 1901/);
  });

  it("names a wrong fact, a failed rule and a wrong result", () => {
    const facts = expectedFacts(orrin).map((fact) => (fact.key === "cover.start" ? { ...fact, values: [{ value: "2027-10-02", sources: [] }] } : fact));
    const said = differences(orrin, found(orrin.expected, { facts, failed: [], outcome: "strong_fit" }), false).join("\n");
    expect(said).toMatch(/cover\.start: expected February 10, 2027, found October 2, 2027/);
    expect(said).toMatch(/rules: expected failed J02, X02.*found all passed/);
    expect(said).toMatch(/result: expected needs_information, found strong_fit/);
  });
});
