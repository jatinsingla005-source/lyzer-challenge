import type { FactBook } from "./facts";
import { fullDollars } from "./labels";
import { historyClaims, locationKey, sumOf, valueKeys } from "./rules/shared";
import { words } from "./names";

export interface PastCase {
  label: string;
  insuredName: string;
  operations: string;
  states: string[];
  totalValue: number | null;
  oldestBuilding: number | null;
  claimsCount: number | null;
  claimsTotal: number | null;
  issue: string;
  decision: "quote" | "decline" | "refer";
  conditions: string | null;
  reason: string;
  decidedOn: string;
  whatHappenedNext: string | null;
}

export interface SimilarCase {
  label: string;
  insuredName: string;
  operations: string;
  decision: PastCase["decision"];
  decidedOn: string;
  reason: string;
  conditions: string | null;
  whatHappenedNext: string | null;
  /** Out of 100. */
  score: number;
  matches: string[];
  differences: string[];
}

/** The part of a file that can be compared with a past case. Nothing here says who anyone is. */
export interface CaseShape {
  operations: string;
  states: string[];
  totalValue: number | undefined;
  oldestBuilding: number | undefined;
  /** False when any building has no sprinklers. */
  sprinklers: boolean | undefined;
  claimsCount: number | undefined;
  claimsTotal: number | undefined;
}

export const WEIGHTS = { business: 30, value: 20, age: 15, claims: 15, state: 10, protection: 10 } as const;
/** Below this, two cases have too little in common to be worth showing. */
export const LEAST_SCORE = 50;

const KINDS: Record<string, string[]> = {
  metalwork: ["machine", "machining", "metal", "gears", "steel", "forging", "aluminum", "tooling", "welding", "stamps"],
  "cold storage": ["cold", "refrigerated", "ice", "frozen"],
  storage: ["storage", "warehouse", "warehousing", "warehouses", "distributor", "distribution", "wholesaler", "wholesale", "importer"],
  "printing or paper": ["printing", "printer", "print", "bookbinding", "cardboard", "paper", "packaging"],
  "hotels or housing": ["hotel", "hotels", "apartments", "homes", "living", "motel"],
  "food or drink": ["food", "bakery", "cheese", "dairy", "brewery", "grocery", "taproom"],
  textiles: ["laundry", "knits", "sewing", "textile", "textiles", "uniforms", "fabric"],
  "plastics or foam": ["plastic", "plastics", "foam", "rubber"],
  woodwork: ["wood", "wooden", "pallets", "furniture", "cabinets", "lumber", "cabinet"],
  chemicals: ["chemical", "chemicals", "solvent", "solvents", "fireworks", "paint"],
  "shops or offices": ["store", "stores", "office", "offices", "showroom", "retail", "theater", "centers", "studio"],
};
/** What comes after "for" is who the customers are, not what the business does. */
const kindsOf = (operations: string) => {
  const found = new Set(words(operations.split(/\bfor\b/i)[0]!));
  return Object.entries(KINDS).flatMap(([kind, names]) => (names.some((name) => found.has(name)) ? [kind] : []));
};

export function shapeOf(book: FactBook): CaseShape {
  const at = (field: string) => book.locations.map((location) => locationKey(location, field));
  const years = at("yearBuilt").flatMap((key) => book.number(key) ?? []);
  const protection = at("sprinklers").flatMap((key) => book.text(key) ?? []);
  const claims = historyClaims(book);
  return {
    operations: book.text("insured.operations") ?? "",
    states: [...new Set(at("state").flatMap((key) => book.text(key) ?? []))],
    totalValue: sumOf(book, book.locations.flatMap(valueKeys)).exact,
    oldestBuilding: years.length ? Math.min(...years) : undefined,
    sprinklers: protection.length ? !protection.includes("no") : undefined,
    claimsCount: claims?.length,
    claimsTotal: claims && claims.every(({ amount }) => amount !== undefined) ? claims.reduce((total, { amount }) => total + amount!, 0) : undefined,
  };
}

const claimsText = (count: number, total: number | null | undefined) =>
  count === 0 ? "no claims" : `${count} ${count === 1 ? "claim" : "claims"}${total == null ? "" : ` totaling ${fullDollars(total)}`}`;

/** Compares one past case on six plain factors. Each one either adds points and a match, or a difference. */
export function compareCase(file: CaseShape, past: PastCase): SimilarCase {
  const matches: string[] = [];
  const differences: string[] = [];
  let score = 0;
  const count = (points: number, match: string, difference: string) => {
    score += points;
    (points > 0 ? matches : differences).push(points > 0 ? match : difference);
  };

  const [ours, theirs] = [kindsOf(file.operations), kindsOf(past.operations)];
  const shared = ours.filter((kind) => theirs.includes(kind));
  const all = new Set([...ours, ...theirs]).size;
  count(shared.length ? Math.round((WEIGHTS.business * shared.length) / all) : 0, `Both are in ${shared.join(" and ")}`, `Different business: ${past.operations.toLowerCase()}`);

  if (file.totalValue && past.totalValue) {
    const ratio = Math.max(file.totalValue, past.totalValue) / Math.min(file.totalValue, past.totalValue);
    const amounts = `${fullDollars(file.totalValue)} here, ${fullDollars(past.totalValue)} then`;
    count(ratio <= 1.5 ? WEIGHTS.value : ratio <= 2.5 ? WEIGHTS.value / 2 : 0, `Similar total value: ${amounts}`, `Different total value: ${amounts}`);
  }
  if (file.oldestBuilding && past.oldestBuilding) {
    const years = Math.abs(file.oldestBuilding - past.oldestBuilding);
    const built = `${file.oldestBuilding} here, ${past.oldestBuilding} then`;
    count(years <= 10 ? WEIGHTS.age : years <= 20 ? Math.floor(WEIGHTS.age / 2) : 0, `Similar building age: ${built}`, `Different building age: ${built}`);
  }
  if (file.claimsCount !== undefined && past.claimsCount !== null) {
    const [ourTotal, theirTotal] = [file.claimsTotal ?? 0, past.claimsTotal ?? 0];
    const closeTotals = Math.max(ourTotal, theirTotal) <= Math.max(50_000, 2.5 * Math.min(ourTotal, theirTotal));
    const near = closeTotals && Math.abs(file.claimsCount - past.claimsCount) <= 1 && (file.claimsCount === 0) === (past.claimsCount === 0);
    const record = `${claimsText(file.claimsCount, file.claimsTotal)} here, ${claimsText(past.claimsCount, past.claimsTotal)} then`;
    count(near ? WEIGHTS.claims : 0, `Similar claims: ${record}`, `Different claims: ${record}`);
  }
  const states = file.states.filter((state) => past.states.includes(state));
  if (file.states.length) count(states.length ? WEIGHTS.state : 0, `Same state: ${states.join(", ")}`, `Different state: ${past.states.join(", ")}`);

  // Past cases only mention protection when it mattered to the decision.
  const about = `${past.issue} ${past.reason}`.toLowerCase();
  const theirSprinklers = /no sprinklers|no fire protection/.test(about) ? false : /sprinklers|well protected|fire protection/.test(about) ? true : undefined;
  if (file.sprinklers !== undefined && theirSprinklers !== undefined) {
    const same = file.sprinklers === theirSprinklers;
    count(same ? WEIGHTS.protection : 0, theirSprinklers ? "Both have sprinklers" : "Both have a building without sprinklers", theirSprinklers ? "It had sprinklers, and a building here doesn't" : "It had no sprinklers, and this one does");
  }
  const { label, insuredName, operations, decision, decidedOn, reason, conditions, whatHappenedNext } = past;
  return { label, insuredName, operations, decision, decidedOn, reason, conditions, whatHappenedNext, score, matches, differences };
}

/** The closest three in the same line of business, or fewer when there aren't three good ones. */
export const similarCases = (file: CaseShape, past: readonly PastCase[]): SimilarCase[] =>
  past
    .filter(({ operations }) => kindsOf(operations).some((kind) => kindsOf(file.operations).includes(kind)))
    .map((each) => compareCase(file, each))
    .filter(({ score }) => score >= LEAST_SCORE)
    .sort((a, b) => b.score - a.score || a.label.localeCompare(b.label))
    .slice(0, 3);
