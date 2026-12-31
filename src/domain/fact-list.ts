import { type Fact, type FactValue, openFacts, sameValue } from "./facts";
import { townOf } from "./gaps";
import { BUSINESS_KEYS, CLAIM_FIELDS, type FactPlace, LOCATION_FIELDS, placeOf, POLICY_FIELDS, showValue } from "./labels";

export interface FactLine {
  key: string;
  label: string;
  value: string;
  raw: FactValue | null;
  sources: string[];
  state: "found" | "entered" | "settled" | "disputed";
  /** What the documents said, when that isn't what we use. */
  others: { value: string; sources: string[] }[];
}

export interface FactSection {
  title: string;
  lines: FactLine[];
}

const enteredByUs = (sources: readonly string[]) => sources.some((source) => source.startsWith("person:"));

/** Claimants' names are masked everywhere, and the owner is sometimes one of them. */
const shownValue = (key: string, value: FactValue) =>
  key === "insured.owner" && /^Claimant \d+$/.test(String(value)) ? `Hidden, because the owner is also ${String(value).toLowerCase()}` : showValue(key, value);

function lineFor(fact: Fact): FactLine {
  const { key, values, accepted } = fact;
  const disputed = openFacts([fact]).disputed(key);
  const used = accepted ?? values[0]!;
  const others = (disputed ? values : values.filter(({ value }) => !sameValue(value, used.value))).map(({ value, sources }) => ({
    value: shownValue(key, value),
    sources,
  }));
  return {
    key,
    label: placeOf(key).label,
    value: disputed ? "The documents disagree" : shownValue(key, used.value),
    raw: disputed ? null : used.value,
    sources: disputed ? [] : used.sources,
    state: disputed ? "disputed" : enteredByUs(used.sources) ? "entered" : accepted ? "settled" : "found",
    others,
  };
}

/** The order people read them in. */
const GROUPS: FactPlace["group"][] = ["business", "location", "terms", "policy", "claims_summary", "claim"];
const FIELDS: Partial<Record<FactPlace["group"], string[]>> = { location: LOCATION_FIELDS, policy: POLICY_FIELDS, claim: CLAIM_FIELDS };
const order = (key: string) => {
  const field = key.split(".").at(-1)!;
  return FIELDS[placeOf(key).group]?.indexOf(field) ?? BUSINESS_KEYS.indexOf(key);
};

/** Every fact in the order people read them: the business, each location, the terms, past policies, then the claims. */
export function factSections(facts: readonly Fact[]): FactSection[] {
  const book = openFacts(facts);
  const sections = new Map<string, FactSection & { rank: number }>();
  for (const fact of facts.filter(({ values }) => values.length > 0)) {
    const { group, number = 0 } = placeOf(fact.key);
    const id = `${group}-${number}`;
    if (!sections.has(id)) {
      const town = group === "location" ? townOf(book, number) : undefined;
      const title = { business: "The business", location: `Location ${number}${town ? `, ${town}` : ""}`, terms: "Terms wanted", policy: `Past policy ${number}`, claims_summary: "Claims summary", claim: `Claim ${number}` }[group];
      sections.set(id, { title, lines: [], rank: GROUPS.indexOf(group) * 1_000 + number });
    }
    sections.get(id)!.lines.push(lineFor(fact));
  }
  return [...sections.values()]
    .toSorted((a, b) => a.rank - b.rank)
    .map(({ title, lines }) => ({ title, lines: lines.toSorted((a, b) => order(a.key) - order(b.key)) }));
}
