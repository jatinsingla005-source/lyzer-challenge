import { readFileSync } from "node:fs";
import { join } from "node:path";
import ExcelJS from "exceljs";
import { beforeAll, describe, expect, it } from "vitest";
import { prepareMaterial } from "@/agents/reader/material";
import { shownFacts } from "@/domain/case-truth";
import { excludedBusinesses } from "@/domain/rules/appetite";
import { parseFile } from "@/parser";
import type { ParsedLine } from "@/parser/types";
import { DATA, loadCases, loadGuide } from "../../scripts/data/load";

const demo = loadCases("demo");
const folder = (id: string) => join(DATA, "generated", "demo", id);
const papers = new Map<string, Record<"application" | "claims" | "values", ParsedLine[]>>();
const emailOf = (id: string) => (JSON.parse(readFileSync(join(folder(id), "email.json"), "utf8")) as { text: string }).text;

async function linesOf(id: string, name: string) {
  const parsed = await parseFile(name, readFileSync(join(folder(id), name)));
  if (!parsed.ok) throw new Error(`${id}: ${name} couldn't be read.`);
  return parsed.lines;
}
beforeAll(async () => {
  for (const { id } of demo) {
    const [application, claims, values] = await Promise.all(["application.pdf", "claims-history.pdf", "values.xlsx"].map((name) => linesOf(id, name)));
    papers.set(id, { application: application!, claims: claims!, values: values! });
  }
}, 60_000);

/** docs/broker-submissions.md says what real submissions hold. */
describe.each(demo.map((truth) => [truth.id, truth] as const))("the papers for %s look like a broker's", (id, truth) => {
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

  it("describes only businesses the description in the answer key would be judged on", () => {
    const guide = loadGuide();
    const excluded = excludedBusinesses(truth.insured.operations, guide);
    expect(excludedBusinesses(truth.details!.operations, guide)).toEqual(excluded);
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
