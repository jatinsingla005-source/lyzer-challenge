import { formatDate, type IsoDate } from "./dates";
import { type Fact, type FactBook, type FactValue, openFacts, sameValue } from "./facts";
import { factLabel, fullDollars, placeOf, showValue } from "./labels";
import type { RuleResult } from "./rules";
import { sumOf, valueKeys } from "./rules/shared";

export interface Gap {
  kind: "missing" | "disagree" | "out_of_date" | "unreadable";
  text: string;
  /** The facts behind it. The first one is where a correction goes. */
  keys: string[];
  /** The values to choose between, when the documents disagree about one fact. */
  choices?: { value: FactValue; sources: string[] }[];
}

interface GapInput {
  facts: readonly Fact[];
  rules: readonly RuleResult[];
  documents: readonly { problem: string | null; replaced: boolean }[];
  asOf: IsoDate;
}

/** The town in "2210 Copley Rd, Akron, OH 44320", so people don't have to remember which location is which. */
export function townOf(book: FactBook, location: number): string | undefined {
  const parts = String(book.observed(`locations.${location}.address`)[0] ?? "").split(",").map((part) => part.trim());
  return parts.length >= 3 ? parts.at(-2) : undefined;
}

/** "Akron", or "Akron, location 2" when two locations are in the same town. */
export function locationName(book: FactBook, location: number): string {
  const town = townOf(book, location);
  if (!town) return `location ${location}`;
  return book.locations.some((other) => other !== location && townOf(book, other) === town) ? `${town}, location ${location}` : town;
}

/** Everything that stops a file from being complete, one plain sentence each. */
export function gapsIn({ facts, rules, documents, asOf }: GapInput): Gap[] {
  const book = openFacts(facts);
  const known = (key: string) => book.observed(key).length > 0 || book.value(key) !== undefined;
  const problems = (id: string) => rules.find(({ ruleId, outcome }) => ruleId === id && outcome !== "pass")?.problems ?? [];
  const nameOf = (key: string) => {
    const { group, number, label } = placeOf(key);
    return group === "location" ? `${label} for ${locationName(book, number!)}` : factLabel(key);
  };
  const missing = (key: string): Gap => {
    const { group, number, label } = placeOf(key);
    const where = group === "location" ? ` for ${locationName(book, number!)}` : group === "claim" ? ` for claim ${number}` : "";
    return { kind: "missing", text: `${label} is missing${where}.`, keys: [key] };
  };
  const gaps: Gap[] = documents
    .filter(({ problem, replaced }) => problem && !replaced)
    .map(({ problem }) => ({ kind: "unreadable", text: problem!, keys: [] }));

  const absent = ["C01", "C02", "C03"].flatMap(problems).filter((key) => !known(key));
  gaps.push(...absent.map(missing));
  const start = book.text("cover.start");
  if (start && start < asOf && problems("C02").includes("cover.start")) {
    gaps.push({ kind: "out_of_date", text: `The cover start date, ${formatDate(start)}, had already passed when this arrived.`, keys: ["cover.start"] });
  }

  const perLocation = problems("C04").filter((key) => !known(key));
  if (!book.locations.length && perLocation.length) gaps.push({ kind: "missing", text: "The list of locations and their values is missing.", keys: perLocation });
  else gaps.push(...perLocation.map(missing));

  const history = problems("C05");
  if (history.length) {
    const valued = book.text("history.valuedOn");
    if (!known("history.claims.count")) gaps.push({ kind: "missing", text: "The claims history is missing.", keys: history });
    else if (valued && history.includes("history.valuedOn")) {
      gaps.push({ kind: "out_of_date", text: `The claims history is out of date. It's correct as of ${formatDate(valued)}.`, keys: history });
    } else if (valued && known("history.from")) {
      gaps.push({ kind: "out_of_date", text: `The claims history doesn't go back far enough. It starts on ${showValue("history.from", book.observed("history.from")[0]!)}.`, keys: history });
    } else gaps.push({ kind: "missing", text: "The claims history doesn't say which dates it covers.", keys: history });
  }

  const totalKey = "values.statedTotal";
  if (problems("X01").length) {
    const { exact } = sumOf(book, book.locations.flatMap(valueKeys));
    const stated = book.observed(totalKey);
    if (!stated.length) gaps.push(missing(totalKey));
    else if (exact !== undefined && !stated.every((value) => value === exact)) {
      gaps.push({
        kind: "disagree",
        text: `The total on the application is ${stated.map((value) => showValue(totalKey, value)).join(" or ")}, but the locations add up to ${fullDollars(exact)}.`,
        keys: [totalKey],
      });
    }
  }

  const compared = problems("X02").filter((key) => key.startsWith("application."));
  for (const key of compared.filter((each) => known(each) && !book.disputed(each))) {
    const other = key.replace("application", "history");
    const count = book.number("history.claims.count");
    const inHistory = key.endsWith(".count")
      ? count
      : count === undefined
        ? undefined
        : sumOf(book, Array.from({ length: count }, (_, index) => `history.claims.${index + 1}.amount`)).exact ?? (count === 0 ? 0 : undefined);
    if (inHistory === undefined) continue;
    const what = key.endsWith(".count") ? "number of claims" : "claims total";
    gaps.push({
      kind: "disagree",
      text: `The ${what} doesn't match. The application says ${showValue(key, book.value(key)!)}, and the claims history shows ${showValue(other, inHistory)}.`,
      keys: [key],
    });
  }

  const disputed = facts.filter(({ key, values }) => book.disputed(key) && values.some(({ value }) => !sameValue(value, values[0]!.value)));
  const blocking = new Set(["X01", "X02", "X03", "X04"].flatMap(problems));
  for (const { key, values } of disputed.filter((fact) => blocking.has(fact.key))) {
    const said = values.map(({ value }) => showValue(key, value));
    gaps.push({
      kind: "disagree",
      text: `${nameOf(key)}: the documents give ${said.slice(0, -1).join(", ")} and ${said.at(-1)}.`,
      keys: [key],
      choices: values,
    });
  }

  // Some checks wait on a detail that no completeness rule asks for, such as whether a claim is closed.
  const named = new Set(gaps.flatMap(({ keys }) => keys));
  const others = rules.filter(({ ruleId, outcome }) => outcome === "missing" && !/^[CX]/.test(ruleId)).flatMap(({ problems: keys }) => keys);
  gaps.push(...[...new Set(others)].filter((key) => /^history\.claims\.\d+\./.test(key) && !known(key) && !named.has(key)).map(missing));
  return gaps;
}
