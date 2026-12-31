import { type Fact, openFacts } from "./facts";
import type { FileRecord, RuleView } from "./views";

/** One document, email or note, and the lines in it that matter. */
export interface EvidenceDocument {
  source: string;
  label: string;
  cited: string[];
}

/** What stands behind a fact or a statement. */
export interface Evidence {
  documents: EvidenceDocument[];
  /** What can't be opened as a document: a check, a past case, or something we entered. */
  others: { title: string; text: string }[];
}

export interface EvidenceFile {
  documents: readonly Pick<FileRecord["documents"][number], "number" | "name">[];
  facts: readonly Fact[];
  rules: readonly Pick<RuleView, "ruleId" | "title" | "explanation">[];
  similarCases: readonly Pick<FileRecord["similarCases"][number], "label" | "insuredName" | "reason">[];
}

/** "application.pdf, page 1", or "Email from the broker". */
function nameOf(source: string, { documents }: Pick<EvidenceFile, "documents">, lines: readonly string[]): string {
  if (source.startsWith("E")) return "Email from the broker";
  if (source.startsWith("N")) return "Phone note";
  const name = documents.find(({ number }) => `D${number}` === source)?.name ?? "Document";
  const pages = [...new Set(lines.flatMap((line) => /-P(\d+)-/.exec(line)?.[1] ?? []))];
  return pages.length === 1 ? `${name}, page ${pages[0]}` : name;
}

/** The documents behind some lines, each named once. */
export function documentsOf(file: Pick<EvidenceFile, "documents">, lines: readonly string[]): EvidenceDocument[] {
  const byDocument = Map.groupBy(
    new Set(lines.filter((line) => /^[DEN]\d+-/.test(line))),
    (line) => line.split("-")[0]!,
  );
  return [...byDocument].map(([source, cited]) => ({ source, label: nameOf(source, file, cited), cited }));
}

/** A source may be a line, a fact, a check, a past case or a person. */
export function evidenceOf(file: EvidenceFile, sources: readonly string[]): Evidence {
  const book = openFacts(file.facts);
  const lines = sources.flatMap((source) => {
    const fact = file.facts.find(({ key }) => key === source);
    if (!fact) return [source];
    return book.disputed(source) ? fact.values.flatMap((each) => each.sources) : ((fact.accepted ?? fact.values[0])?.sources ?? []);
  });
  return {
    documents: documentsOf(file, lines),
    others: [
      ...file.rules.filter(({ ruleId }) => sources.includes(ruleId)).map(({ title, explanation }) => ({ title: `Check: ${title}`, text: explanation })),
      ...file.similarCases.filter(({ label }) => sources.includes(label)).map(({ insuredName, reason }) => ({ title: `Past case: ${insuredName}`, text: reason })),
      ...(lines.some((line) => line.startsWith("person:")) ? [{ title: "Entered by us", text: "Someone on the team entered this. History shows who, and why." }] : []),
    ],
  };
}
