import { plainName } from "../facts";
import { everyLocation, fail, locationKey, missing, pass, type Rule } from "./outcomes";
import { sumOfValues, within } from "./values";

export const A01: Rule<"A01"> = (facts, { states }) =>
  everyLocation(facts, (number) => {
    const key = locationKey(number, "state");
    const state = facts.text(key);
    if (!state) return missing(key);
    return states.includes(state.toUpperCase()) ? pass : fail(key);
  });

export const A02: Rule<"A02"> = (facts, { excluded }) => {
  const descriptions = facts.every("insured.business").map((business) => ` ${plainName(String(business))}`);
  if (descriptions.length === 0) return missing("insured.business");
  const isExcluded = descriptions.some((description) =>
    excluded.some(({ words }) =>
      words.every((alternatives) => alternatives.some((word) => description.includes(` ${word}`))),
    ),
  );
  return isExcluded ? fail("insured.business") : pass;
};

export const A03: Rule<"A03"> = (facts, { max }) => within(sumOfValues(facts), max, "values.total");
