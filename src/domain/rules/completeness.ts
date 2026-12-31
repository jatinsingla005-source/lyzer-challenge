import { daysBetween, yearsBefore } from "../dates";
import { claimCount, dateOf, locationKey } from "./shared";
import { combine, type Rule, when } from "./types";

/** A disputed fact isn't a gap. X03 and X04 deal with those. */
const present = (keys: string[]): Rule => (facts) =>
  combine(
    keys.map((key) => ({
      keys: [key],
      passes: facts.observed(key).length > 0 || facts.value(key) !== undefined || undefined,
    })),
  );

export const C01: Rule = (facts, context) => present(context.guide.rules.C01.values.needed)(facts, context);
export const C03: Rule = (facts, context) => present(context.guide.rules.C03.values.needed)(facts, context);

export const C02: Rule = (facts, { asOf, guide }) =>
  combine(
    guide.rules.C02.values.needed.map((key) => {
      if (facts.disputed(key)) return { keys: [key], passes: true };
      const start = dateOf(facts, key);
      return { keys: [key], passes: start === undefined ? undefined : start >= asOf };
    }),
  );

export const C04: Rule = (facts, context) => {
  const { neededPerLocation } = context.guide.rules.C04.values;
  const locations = facts.locations.length ? facts.locations : [1];
  return present(locations.flatMap((location) => neededPerLocation.map((field) => locationKey(location, field))))(
    facts,
    context,
  );
};

export const C05: Rule = (facts, { asOf, guide }) => {
  const { historyYears, maxAgeDays } = guide.rules.C05.values;
  const valuedOn = dateOf(facts, "history.valuedOn");
  const from = dateOf(facts, "history.from");
  return combine([
    { keys: ["history.claims.count"], passes: claimCount(facts) === undefined ? undefined : true },
    { keys: ["history.valuedOn"], passes: when(valuedOn, (date) => date <= asOf && daysBetween(date, asOf) <= maxAgeDays) },
    { keys: ["history.from"], passes: from && valuedOn ? from <= yearsBefore(valuedOn, historyYears) : undefined },
  ]);
};
