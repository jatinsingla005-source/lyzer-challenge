import type { FactBook } from "../facts";
import type { Guide } from "../guide";
import { words } from "../names";
import { historyClaims, locationKey, valueKeys, withinLimit } from "./shared";
import { combine, type Part, type Rule, when } from "./types";

const perLocation = (facts: FactBook, part: (location: number) => Part, field: string) =>
  combine(facts.locations.map(part), [locationKey(1, field)]);

const totalWithin = (facts: FactBook, limit: number) => {
  const keys = facts.locations.flatMap(valueKeys);
  return combine([{ keys: keys.length ? keys : ["values.statedTotal"], passes: withinLimit(facts, keys, limit) }]);
};

export const A01: Rule = (facts, { guide }) =>
  perLocation(
    facts,
    (location) => {
      const key = locationKey(location, "state");
      return {
        keys: [key],
        passes: when(facts.text(key), (state) => guide.rules.A01.values.states.includes(state.trim().toUpperCase())),
      };
    },
    "state",
  );

/** The excluded kinds of business that a description matches. */
export function excludedBusinesses(operations: string, guide: Guide): string[] {
  const found = words(operations);
  return guide.rules.A02.values.excluded
    .filter(({ words: groups }) => groups.every((terms) => terms.some((term) => found.some((word) => word.startsWith(term)))))
    .map(({ label }) => label);
}

export const A02: Rule = (facts, { guide }) => {
  const key = "insured.operations";
  return combine([
    { keys: [key], passes: when(facts.text(key), (operations) => !excludedBusinesses(operations, guide).length) },
  ]);
};

export const A03: Rule = (facts, { guide }) => totalWithin(facts, guide.rules.A03.values.limitDollars);
export const R01: Rule = (facts, { guide }) => totalWithin(facts, guide.rules.R01.values.limitDollars);

export const R02: Rule = (facts, { guide }) =>
  perLocation(
    facts,
    (location) => ({
      keys: valueKeys(location),
      passes: withinLimit(facts, valueKeys(location), guide.rules.R02.values.limitDollars),
    }),
    "buildingValue",
  );

export const R03: Rule = (facts, { guide }) => {
  const claims = historyClaims(facts);
  const parts = (claims ?? []).map(({ keys, amount, status }) => {
    const small = when(amount, (value) => value <= guide.rules.R03.values.limitDollars);
    const closed = when(status, (value) => value.toLowerCase() === "closed");
    return { keys: [keys.amount, keys.status], passes: small || closed ? true : small === false && closed === false ? false : undefined };
  });
  return combine([{ keys: ["history.claims.count"], passes: claims ? true : undefined }, ...parts]);
};
