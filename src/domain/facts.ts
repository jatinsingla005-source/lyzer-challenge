import { isoDate } from "./dates";

export type FactValue = string | number;

export interface ObservedValue {
  value: FactValue;
  /** Where the value was found, such as line IDs or a phone note. */
  sources: string[];
}

export interface Fact {
  /** For example `insured.name` or `locations.2.yearBuilt`. */
  key: string;
  /** Every different value found. Two values mean the documents disagree. */
  values: ObservedValue[];
  /** The value to use once a contradiction is settled. The originals stay in `values`. */
  accepted?: ObservedValue;
}

export const SPRINKLERS = ["yes", "partial", "no"] as const;
export const CLAIM_STATUSES = ["open", "closed"] as const;

export const YES_OR_NO = ["yes", "no"] as const;

/** The same fact is written the same way everywhere, so each group is listed once. */
const patternOf = (...groups: string[]) => new RegExp(`^(${groups.join("|")})$`);

const NUMERIC_KEYS = patternOf(
  "insured\\.(annualSales|startedYear)",
  "values\\.statedTotal",
  "terms\\.deductible",
  "premium\\.expiring",
  "policies\\.\\d+\\.premium",
  "(application|history)\\.claims\\.(count|total)",
  "history\\.claims\\.\\d+\\.(amount|location)",
  "locations\\.\\d+\\.(yearBuilt|lastUpdateYear|floorArea|buildingValue|contentsValue|stories|protectionClass)",
);

const FACT_KEYS = patternOf(
  "insured\\.(name|owner|operations|annualSales|startedYear|employees|description)",
  "cover\\.start",
  "broker\\.answerBy",
  "values\\.statedTotal",
  "risk\\.(safety|flammables|catastrophe|declined)(Detail)?",
  "terms\\.(deductible|windAndHail|valuation|causesOfLoss|coinsurance|businessIncome)",
  "premium\\.(expiring|target)",
  "policies\\.\\d{1,2}\\.(start|end|insurer|premium)",
  "(application|history)\\.claims\\.(count|total)",
  "history\\.(valuedOn|from)",
  "history\\.claims\\.\\d{1,3}\\.(date|amount|status|cause|claimant|location|description)",
  "locations\\.\\d{1,3}\\.(address|state|construction|yearBuilt|lastUpdateYear|floorArea|use|sprinklers|buildingValue|contentsValue|stories|roof|roofYear|wiring|plumbing|heating|protectionClass|hydrant|fireStation|alarms|exposures)",
);

/** The only facts the product knows about. Nothing else can be saved. */
export const isFactKey = (key: string) => FACT_KEYS.test(key);
export const isNumericKey = (key: string) => NUMERIC_KEYS.test(key);

const DATE_KEYS = patternOf("cover\\.start", "broker\\.answerBy", "history\\.(valuedOn|from)", "history\\.claims\\.\\d+\\.date", "policies\\.\\d+\\.(start|end)");
export const isDateKey = (key: string) => DATE_KEYS.test(key);
/** A risk question answered yes or no. Its explanation is a fact of its own. */
export const isYesNoKey = (key: string) => /^risk\.(safety|flammables|catastrophe|declined)$/.test(key);

const isYear = (number: number) => Number.isInteger(number) && number >= 1700 && number <= 2100;
/** What a building part that was never replaced is called. */
export const ORIGINAL = "Original";

/** Turns what a person typed into a fact's value, or says what's wrong with it. */
export function readFactValue(key: string, typed: FactValue): { value: FactValue } | { problem: string } {
  const text = String(typed).trim();
  if (!text) return { problem: "Enter a value." };
  if (isNumericKey(key)) {
    const number = Number(text.replace(/[$,\s]/g, ""));
    if (!Number.isSafeInteger(number) || number < 0) return { problem: "Enter a whole number." };
    if (/\.(yearBuilt|lastUpdateYear|startedYear)$/.test(key) && !isYear(number)) return { problem: "Enter a four-digit year." };
    if (key.endsWith(".protectionClass") && (number < 1 || number > 10)) return { problem: "Enter a class from 1 to 10." };
    if (/\.(stories|location)$/.test(key) && number < 1) return { problem: "Enter 1 or more." };
    return { value: number };
  }
  if (key.endsWith(".roofYear")) {
    if (text.toLowerCase() === ORIGINAL.toLowerCase()) return { value: ORIGINAL };
    return isYear(Number(text)) ? { value: Number(text) } : { problem: "Enter a four-digit year, or Original." };
  }
  if (isDateKey(key) && !isoDate.safeParse(text).success) return { problem: "Enter a date, such as 2027-02-01." };
  if (key.endsWith(".sprinklers") && !SPRINKLERS.includes(text as never)) return { problem: "Choose yes, partial or no." };
  if (isYesNoKey(key) && !YES_OR_NO.includes(text as never)) return { problem: "Choose yes or no." };
  if (/^history\.claims\.\d+\.status$/.test(key) && !CLAIM_STATUSES.includes(text as never)) return { problem: "Choose open or closed." };
  if (key.endsWith(".state") && !/^[A-Z]{2}$/.test(text)) return { problem: "Enter a two-letter state code, such as OH." };
  if (text.length > 500) return { problem: "Use 500 characters or fewer." };
  return { value: text };
}

export function sameValue(a: FactValue, b: FactValue): boolean {
  if (typeof a === "number" || typeof b === "number") return a === b;
  const tidy = (text: string) => text.trim().replace(/\s+/g, " ").toLowerCase();
  return tidy(a) === tidy(b);
}

export interface FactBook {
  /** The value to rely on. Undefined when it's missing or still disputed. */
  value(key: string): FactValue | undefined;
  number(key: string): number | undefined;
  text(key: string): string | undefined;
  /** Every value the documents gave, ignoring any settlement. */
  observed(key: string): FactValue[];
  disputed(key: string): boolean;
  /** True when a person or a broker's answer replaced a value in the documents. */
  settled(key: string): boolean;
  /** The location numbers in use, in order. */
  locations: number[];
}

export function openFacts(facts: readonly Fact[]): FactBook {
  const byKey = new Map(facts.map((fact) => [fact.key, fact]));
  const observed = (key: string) => byKey.get(key)?.values.map(({ value }) => value) ?? [];
  const disputed = (key: string) => {
    const [first, ...rest] = observed(key);
    return !byKey.get(key)?.accepted && first !== undefined && rest.some((value) => !sameValue(first, value));
  };
  const value = (key: string) => (disputed(key) ? undefined : (byKey.get(key)?.accepted?.value ?? observed(key)[0]));
  const locations = facts.flatMap(({ key }) => /^locations\.(\d+)\./.exec(key)?.[1] ?? []).map(Number);

  return {
    value,
    number: (key) => {
      const found = value(key);
      return typeof found === "number" && Number.isFinite(found) ? found : undefined;
    },
    text: (key) => {
      const found = value(key);
      return typeof found === "string" && found.trim() ? found : undefined;
    },
    observed,
    disputed,
    settled: (key) => {
      const accepted = byKey.get(key)?.accepted;
      return accepted !== undefined && observed(key).some((seen) => !sameValue(seen, accepted.value));
    },
    locations: [...new Set(locations)].sort((a, b) => a - b),
  };
}
