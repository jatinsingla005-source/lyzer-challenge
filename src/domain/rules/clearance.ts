import { daysBetween } from "../dates";
import type { FactBook } from "../facts";
import { businessKey, containsName, words } from "../names";
import type { RecentSubmission, SanctionsEntry } from "../registers";
import { locationKey } from "./shared";
import { combine, type Rule, type RuleContext, when } from "./types";

const addressKey = (address: string) => words(address).join(" ");

/** Every name seen is checked, including ones the documents disagree about. */
const namesOf = (facts: FactBook): string[] =>
  [...facts.observed("insured.name"), facts.value("insured.name") ?? []].flat().map(String);

/** Matches on name or address, so a slightly different name doesn't hide a repeat. */
export function duplicatesOf(facts: FactBook, { asOf, brokerFirm, guide, registers }: RuleContext): RecentSubmission[] {
  const names = new Set(namesOf(facts).map(businessKey));
  const addresses = new Set(
    facts.locations.flatMap((location) => facts.text(locationKey(location, "address")) ?? []).map(addressKey),
  );
  return registers.recentSubmissions.filter((earlier) => {
    const age = daysBetween(earlier.receivedOn, asOf);
    return (
      age >= 0 &&
      age <= guide.rules.K01.values.days &&
      businessKey(earlier.brokerFirm) !== businessKey(brokerFirm) &&
      (names.has(businessKey(earlier.insuredName)) || earlier.addresses.some((address) => addresses.has(addressKey(address))))
    );
  });
}

export const K01: Rule = (facts, context) => {
  const named = namesOf(facts).length > 0;
  const duplicate = duplicatesOf(facts, context).length > 0;
  return combine([
    {
      keys: ["insured.name", ...facts.locations.map((location) => locationKey(location, "address"))],
      passes: duplicate ? false : named ? true : undefined,
    },
  ]);
};

/** The broker comes from the email, not from a fact in the documents. */
export const K02: Rule = (_facts, { brokerFirm, registers }) => {
  const known = registers.brokers.some(({ authorised, firm }) => authorised && businessKey(firm) === businessKey(brokerFirm));
  return { outcome: known ? "pass" : "fail", factsUsed: [], problems: [] };
};

export function sanctionsMatches(names: string[], list: readonly SanctionsEntry[]): SanctionsEntry[] {
  return list.filter((entry) =>
    [entry.name, ...entry.aliases].some((listed) => names.some((name) => containsName(name, listed))),
  );
}

/** The names on the sanctions list that this file might match. */
export const matchedNames = (facts: FactBook, list: readonly SanctionsEntry[]) =>
  sanctionsMatches(namesOf(facts), list).map(({ name }) => name);

export const K03: Rule = (facts, { registers }) => {
  const names = namesOf(facts);
  return combine([
    {
      keys: ["insured.name"],
      passes: when(names.length ? names : undefined, () => !matchedNames(facts, registers.sanctions).length),
    },
  ]);
};
