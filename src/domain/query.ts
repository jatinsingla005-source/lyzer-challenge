import { factLabel, fullDollars, LOCATION_FIELDS, showValue } from "./labels";
import { type Fact, type FactBook, openFacts, sameValue } from "./facts";
import { formatDate, type IsoDate } from "./dates";
import type { RuleResult } from "./rules";
import { sumOf, valueKeys } from "./rules/shared";

export interface QuerySource {
  /** The number in its source IDs, such as 2 in "D2-P1-L14". */
  number: number;
  name: string;
  /** Why it couldn't be opened, if it couldn't. */
  problem?: string;
}

export interface QueryInput {
  facts: readonly Fact[];
  /** The checks that didn't pass and that the broker can help with. */
  questions: readonly RuleResult[];
  documents: readonly QuerySource[];
  historyYears: number;
  asOf: IsoDate;
}

/** What a missing fact is called inside a sentence. */
const PHRASES: Record<string, string> = {
  "insured.name": "the full name of the business",
  "insured.operations": "a short description of what the business does",
  "insured.annualSales": "its annual sales",
  "cover.start": "the date cover should start",
  address: "the address",
  state: "the state",
  construction: "the construction type",
  yearBuilt: "the year built",
  floorArea: "the floor area in square feet",
  use: "what the building is used for",
  sprinklers: "whether it has sprinklers (yes, partial or no)",
  buildingValue: "the building value",
  contentsValue: "the contents value",
};

export const listed = (items: readonly string[]) =>
  items.length < 2 ? (items[0] ?? "") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;
const sentence = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** "values.xlsx", "your email" or "our phone note", for telling the broker where something was written. */
export function sourceName(source: string, documents: readonly Pick<QuerySource, "number" | "name">[]): string {
  const [, kind, number] = /^([DEN])(\d+)-/.exec(source) ?? [];
  if (kind === "D") return documents.find((document) => document.number === Number(number))?.name ?? "a document";
  return kind === "E" ? "your email" : kind === "N" ? "our phone note" : "our own correction";
}

function whoSays(fact: Fact, documents: readonly QuerySource[]): string {
  const versions = fact.values.map(({ value, sources }) => {
    const names = [...new Set(sources.map((source) => sourceName(source, documents)))];
    return `${listed(names)} ${names.length > 1 ? "say" : "says"} ${showValue(fact.key, value)}`;
  });
  return versions.length > 1 ? `${versions.slice(0, -1).join(", ")}, but ${versions.at(-1)}` : versions[0]!;
}

/** The address, so the broker knows which building we mean. */
export const placeName = (book: FactBook, location: number) => String(book.observed(`locations.${location}.address`)[0] ?? `location ${location}`);

/** One item for each thing we need, grouped so the broker can answer everything in one go. */
export function questionsFor({ facts, questions, documents, historyYears, asOf }: QueryInput): string[] {
  const book = openFacts(facts);
  const known = (key: string) => book.observed(key).length > 0 || book.value(key) !== undefined;
  const problems = (id: string) => questions.find(({ ruleId }) => ruleId === id)?.problems ?? [];
  const items: string[] = [];

  for (const { name, problem } of documents) {
    if (problem) items.push(`A new copy of ${name}. ${problem} A PDF with text that can be selected, or an XLSX or TXT file, works best.`);
  }

  const missing = ["C01", "C02", "C03"].flatMap(problems).filter((key) => !known(key));
  if (missing.length) items.push(`${sentence(listed(missing.map((key) => PHRASES[key] ?? factLabel(key).toLowerCase())))}.`);
  const start = book.text("cover.start");
  if (start && problems("C02").includes("cover.start") && start < asOf) {
    items.push(`A new start date for cover. The one we have, ${formatDate(start)}, had already passed when we received this.`);
  }

  const gaps = Map.groupBy(
    problems("C04").filter((key) => !known(key)),
    (key) => Number(key.split(".")[1]),
  );
  const needed = LOCATION_FIELDS.filter((field) => PHRASES[field]).length;
  if (book.locations.length === 0 && gaps.size) {
    items.push(
      `A list of locations and values. For each location we need ${listed(LOCATION_FIELDS.flatMap((field) => PHRASES[field] ?? []))}.`,
    );
  } else {
    for (const [location, keys] of gaps) {
      const phrases = keys.map((key) => PHRASES[key.split(".")[2]!]!);
      items.push(keys.length === needed ? `All the details for location ${location}: ${listed(phrases)}.` : `For ${placeName(book, location)}: ${listed(phrases)}.`);
    }
  }

  const history = problems("C05");
  if (history.length) {
    const current = `correct within the last 90 days and going back at least ${historyYears} years`;
    const valued = book.text("history.valuedOn");
    if (!known("history.claims.count")) items.push(`A claims history from the insurer, ${current}.`);
    else if (valued && history.includes("history.valuedOn")) {
      items.push(`An up-to-date claims history, ${current}. The one we have is correct as of ${formatDate(valued)}.`);
    } else if (book.text("history.from") && valued) {
      items.push(`A claims history that goes back at least ${historyYears} years. The one we have starts on ${formatDate(book.text("history.from")!)}.`);
    } else items.push(`A claims history that shows the dates it covers, ${current}.`);
  }

  const total = facts.find(({ key }) => key === "values.statedTotal");
  if (problems("X01").length) {
    const { exact } = sumOf(book, book.locations.flatMap(valueKeys));
    const wrong = total?.values.filter(({ value }) => value !== exact) ?? [];
    // Without every value there's no sum yet. The missing values are already asked for above.
    if (!total) items.push("The total value to insure across all locations.");
    else if (exact !== undefined && wrong.length) {
      items.push(
        `The correct total value. ${sentence(whoSays({ ...total, values: wrong }, documents))}, but the values for each location add up to ${fullDollars(exact)}. Which is right?`,
      );
    }
  }

  const compared = problems("X02");
  const claims = [
    ["application.claims.count", "claims"],
    ["application.claims.total", "in claims"],
  ] as const;
  const wrongClaims = claims.flatMap(([key, unit]) => {
    const stated = compared.includes(key) ? book.observed(key)[0] : undefined;
    return stated === undefined ? [] : [`${showValue(key, stated)} ${unit}`];
  });
  if (wrongClaims.length) {
    const count = book.number("history.claims.count") ?? 0;
    const amounts = sumOf(book, Array.from({ length: count }, (_, index) => `history.claims.${index + 1}.amount`));
    const shown = count === 0 ? "no claims" : `${count} ${count === 1 ? "claim" : "claims"}${amounts.exact === undefined ? "" : ` totaling ${fullDollars(amounts.exact)}`}`;
    items.push(`The correct claims record. The application shows ${listed(wrongClaims)}, but the claims history shows ${shown}. Which is right?`);
  }

  const disputed = [...new Set([...problems("X03"), ...problems("X04"), ...["values.statedTotal"].filter((key) => book.disputed(key) && !items.some((item) => item.startsWith("The correct total")))])];
  for (const key of disputed) {
    const fact = facts.find((each) => each.key === key);
    if (!fact || fact.values.length < 2 || fact.values.every(({ value }) => sameValue(value, fact.values[0]!.value))) continue;
    const [, location, field] = /^locations\.(\d+)\.(\w+)$/.exec(key) ?? [];
    const what = location ? `${PHRASES[field!] ?? factLabel(key)} for ${placeName(book, Number(location))}` : (PHRASES[key] ?? factLabel(key).toLowerCase());
    items.push(`${sentence(what)}. ${sentence(whoSays(fact, documents))}. Which is right?`);
  }

  // A check can wait on a detail that no completeness rule asks for, such as whether a claim is closed.
  const others = questions.filter(({ ruleId }) => !/^[CX]/.test(ruleId)).flatMap(({ problems: keys }) => keys);
  for (const key of new Set(others)) {
    const claim = /^history\.claims\.(\d+)\.(\w+)$/.exec(key);
    if (claim && !known(key)) items.push(`The ${claim[2]} of claim ${claim[1]} in the claims history.`);
  }
  return items;
}

export interface Draft {
  subject: string;
  text: string;
}

/** One short, polite email that asks for everything at once. It never promises cover, a price or a date. */
export function draftQuery(
  items: readonly string[],
  { contact, insured, signedBy }: { contact: string; insured: string; signedBy: string },
): Draft | undefined {
  if (!items.length) return undefined;
  const one = items.length === 1;
  return {
    subject: `${insured}: ${one ? "one question" : `${items.length} questions`} about your submission`,
    text: [
      `Hi ${contact.split(/\s+/)[0]},`,
      `Thank you for sending ${insured}. Before we can finish our review, we need ${one ? "one more thing" : "a few more things"}:`,
      items.map((item, index) => `${index + 1}. ${item}`).join("\n"),
      "You can reply to this email and attach any files.",
      `Thank you,\n${signedBy}\nTarnfield Commercial Insurance`,
    ].join("\n\n"),
  };
}
