import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import ExcelJS from "exceljs";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { describe, expect, it } from "vitest";
import { CASE_SETS, type CaseTruth, shownFacts } from "@/domain/case-truth";
import type { FactValue } from "@/domain/facts";
import { DATA, loadCases } from "../../scripts/data/load";
import { type Manifest, renderCase } from "../../scripts/data/render";
import { sprinklerWords } from "../../scripts/data/render/layouts";

const cases = loadCases(...CASE_SETS);
const folder = (truth: CaseTruth) => join(DATA, "generated", truth.set, truth.id);
const saved = (truth: CaseTruth, name: string) => readFileSync(join(folder(truth), name));
const readJson = <T>(truth: CaseTruth, name: string) => JSON.parse(saved(truth, name).toString()) as T;

/** Reads the page the way a parser does: pieces of text at the same height make a line. */
async function pdfLines(bytes: Uint8Array): Promise<string[][]> {
  const pdf = await getDocument({ data: new Uint8Array(bytes), verbosity: 0 }).promise;
  const pages: string[][] = [];
  for (let number = 1; number <= pdf.numPages; number += 1) {
    const { items } = await (await pdf.getPage(number)).getTextContent();
    const lines = new Map<number, { x: number; str: string }[]>();
    for (const item of items) {
      if (!("str" in item) || !item.str.trim()) continue;
      const [, , , , x, y] = item.transform as number[];
      lines.set(Math.round(y!), [...(lines.get(Math.round(y!)) ?? []), { x: x!, str: item.str.trim() }]);
    }
    pages.push([...lines.values()].map((parts) => parts.sort((a, b) => a.x - b.x).map(({ str }) => str).join(" ")));
  }
  return pages;
}

describe.each(cases.map((truth) => [truth.id, truth] as const))("the files for %s", (_id, truth) => {
  it("match a fresh run, byte for byte", async () => {
    const [first, second] = [await renderCase(truth), await renderCase(truth)];
    expect([...first.files.keys()].sort()).toEqual(readdirSync(folder(truth)).sort());
    for (const [name, bytes] of first.files) {
      expect(Buffer.compare(bytes, second.files.get(name)!), `${name} changes between runs`).toBe(0);
      expect(Buffer.compare(bytes, saved(truth, name)), `${name} is out of date. Run npm run data:generate.`).toBe(0);
    }
  });

  it("open, and show each fact where the answer key says", async () => {
    const { files, facts, hidden } = readJson<Manifest>(truth, "manifest.json");
    const pages = new Map<string, string[][]>();
    for (const { document, name } of files) if (name.endsWith(".pdf")) pages.set(document, await pdfLines(saved(truth, name)));
    const book = new ExcelJS.Workbook();
    await book.xlsx.load(saved(truth, "values.xlsx") as unknown as ExcelJS.Buffer);
    const email = readJson<{ text: string; attachments: string[] }>(truth, "email.json");
    expect(email.attachments).toEqual(files.map(({ name }) => name));

    const places = [...facts, ...(hidden ? [{ document: hidden.document, key: "hidden", value: truth.hidden!.text, place: hidden.place }] : [])];
    for (const { document, key, value, place } of places) {
      if ("cell" in place) {
        const seen = book.getWorksheet(place.sheet)!.getCell(place.cell).value as FactValue;
        const meant = key.endsWith(".sprinklers") ? sprinklerWords(truth.layout)[value as "yes"] : value;
        expect(seen, `${key} in ${place.cell}`).toBe(meant);
        continue;
      }
      if ("lines" in place) {
        const page = pages.get(document)![place.page - 1]!;
        const at = page.indexOf(place.lines[0]!);
        expect(page.slice(at, at + place.lines.length), key).toEqual(place.lines);
        expect(place.lines.join(" "), key).toContain(place.printed);
        continue;
      }
      if ("page" in place) expect(pages.get(document)![place.page - 1], key).toContain(place.line);
      else expect(email.text, key).toContain(place.line);
      expect(place.line).toContain(place.printed);
      if (typeof value === "number") expect(Number(place.printed.replace(/, [a-z ]+$/, "").replace(/[^\d]/g, "")), key).toBe(value);
    }
    expect(facts.filter(({ document }) => document === "values")).toHaveLength(shownFacts(truth, "values").size);
  });
});

it("never prints a missing fact, not even through a total", async () => {
  const gaps = cases.filter(({ leftOut }) => leftOut.some((key) => key.endsWith("contentsValue")));
  expect(gaps.length).toBeGreaterThan(0);
  for (const truth of gaps) {
    const book = new ExcelJS.Workbook();
    await book.xlsx.load(saved(truth, "values.xlsx") as unknown as ExcelJS.Buffer);
    const seen = JSON.stringify(book.worksheets[0]!.getSheetValues());
    for (const key of truth.leftOut) {
      const [, number, field] = key.split(".");
      if (field !== "contentsValue") continue;
      const { buildingValue, contentsValue } = truth.locations[Number(number) - 1]!;
      expect(seen).not.toContain(String(contentsValue));
      expect(seen).not.toContain(String(buildingValue + contentsValue));
    }
  }
});

it("answers every question in the prepared replies", () => {
  for (const truth of cases) {
    if (!truth.reply) continue;
    const { text, attachments } = readJson<{ text: string; attachments: string[] }>(truth, "reply.json");
    expect(attachments).toEqual([]);
    for (const value of Object.values(truth.reply.answers)) {
      const words = value === 1 ? /\b(1|one)\b/i : new RegExp(typeof value === "number" ? `${value}|${value.toLocaleString("en-US")}` : value);
      expect(text, truth.id).toMatch(words);
    }
  }
});

it("keeps the final test out of the app, the agents and the training files", () => {
  const files = ["src", "agents", "prompts", "data/cases/demo", "data/cases/example", "data/cases/practice", "data/generated/example", "data/generated/practice", "data/registers", "data/guide"]
    .map((path) => join(DATA, "..", path))
    .flatMap((path) => {
      try {
        return readdirSync(path, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile()).map((entry) => join(entry.parentPath, entry.name));
      } catch {
        return [];
      }
    });
  expect(files.length).toBeGreaterThan(100);
  const secret = loadCases("final").flatMap(({ id, insured }) => [id, insured.name]);
  for (const file of files) {
    const text = readFileSync(file, "latin1");
    expect(secret.filter((name) => text.includes(name)), file).toEqual([]);
  }
});
