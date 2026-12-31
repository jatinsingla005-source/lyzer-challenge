import { type CaseDocument, type CaseTruth, shownFacts } from "../../../src/domain/case-truth";
import type { FactValue } from "../../../src/domain/facts";

/** Where a fact is printed. `line` is the whole printed line, `printed` the value within it. */
export type Place =
  | { page: number; line: string; printed: string }
  /** A description that runs over several lines. */
  | { page: number; lines: string[]; printed: string }
  | { line: string; printed: string }
  | { sheet: string; cell: string };

export interface PrintedFact {
  document: CaseDocument;
  key: string;
  value: FactValue;
  place: Place;
}

/** Hands out the facts one document should show, and remembers where each was printed. */
export class Ledger {
  readonly printed: PrintedFact[] = [];
  private readonly shown: Map<string, FactValue>;

  constructor(
    private readonly truth: CaseTruth,
    private readonly document: CaseDocument,
  ) {
    this.shown = shownFacts(truth, document);
  }

  value(key: string): FactValue | undefined {
    return this.shown.get(key);
  }

  record(key: string, place: Place) {
    const value = this.shown.get(key);
    if (value === undefined) throw new Error(`${this.truth.id}: the ${this.document} printed ${key}, which it shouldn't show.`);
    this.printed.push({ document: this.document, key, value, place });
  }

  /** Every fact must be printed exactly once, or the answer key would be wrong. */
  finish(): PrintedFact[] {
    const keys = this.printed.map(({ key }) => key);
    const missed = [...this.shown.keys()].filter((key) => !keys.includes(key));
    const repeated = keys.filter((key, index) => keys.indexOf(key) !== index);
    if (missed.length || repeated.length) {
      throw new Error(`${this.truth.id}: the ${this.document} missed [${missed}] and repeated [${repeated}].`);
    }
    return this.printed;
  }
}
