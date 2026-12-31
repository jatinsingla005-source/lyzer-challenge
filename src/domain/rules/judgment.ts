import { yearOf, yearsBefore } from "../dates";
import { historyClaims, locationKey } from "./shared";
import { combine, type Rule, when } from "./types";

/** If no update is recorded for an old building, there's no evidence of one, so the rule fails. */
export const J01: Rule = (facts, { asOf, guide }) => {
  const { maxAgeYears, updateYears } = guide.rules.J01.values;
  return combine(
    facts.locations.map((location) => {
      const [built, updated] = ["yearBuilt", "lastUpdateYear"].map((field) => locationKey(location, field)) as [string, string];
      const old = when(facts.number(built), (year) => yearOf(asOf) - year > maxAgeYears);
      const recent = when(facts.number(updated), (year) => yearOf(asOf) - year <= updateYears) ?? false;
      return {
        keys: old && facts.observed(updated).length ? [built, updated] : [built],
        passes: facts.disputed(updated) && old ? undefined : when(old, (isOld) => !isOld || recent),
      };
    }),
    [locationKey(1, "yearBuilt")],
  );
};

export const J02: Rule = (facts, { asOf, guide }) => {
  const { years, claimLimit, limitDollars } = guide.rules.J02.values;
  const claims = historyClaims(facts);
  if (!claims) return combine([], ["history.claims.count"]);
  const since = yearsBefore(asOf, years);
  const inPeriod = claims.filter(({ date }) => date === undefined || date >= since);
  const certain = inPeriod.filter(({ date }) => date !== undefined);
  const total = certain.reduce((sum, { amount }) => sum + (amount ?? 0), 0);
  const failed = certain.length >= claimLimit || total >= limitDollars;
  const unsure = inPeriod.some(({ date, amount }) => date === undefined || amount === undefined);
  return combine([
    {
      keys: ["history.claims.count", ...inPeriod.flatMap(({ keys }) => [keys.date, keys.amount])],
      passes: failed ? false : unsure ? undefined : true,
    },
  ]);
};

/** Partial sprinklers don't count, because fire can start in the part without them. */
export const J03: Rule = (facts, { guide }) =>
  combine(
    facts.locations.map((location) => {
      const [value, sprinklers] = ["buildingValue", "sprinklers"].map((field) => locationKey(location, field)) as [string, string];
      const small = when(facts.number(value), (amount) => amount <= guide.rules.J03.values.limitDollars);
      const protectedThroughout = when(facts.text(sprinklers), (answer) => answer.toLowerCase() === "yes");
      const passes = small || protectedThroughout ? true : small === false && protectedThroughout === false ? false : undefined;
      return { keys: [value, sprinklers], passes };
    }),
    [locationKey(1, "sprinklers")],
  );

export const J04: Rule = (facts, { guide }) =>
  combine(
    facts.locations.map((location) => {
      const [value, area] = ["buildingValue", "floorArea"].map((field) => locationKey(location, field)) as [string, string];
      const [amount, size] = [facts.number(value), facts.number(area)];
      return {
        keys: [value, area],
        passes: amount === undefined || !size ? undefined : amount >= size * guide.rules.J04.values.minimumDollars,
      };
    }),
    [locationKey(1, "buildingValue")],
  );
