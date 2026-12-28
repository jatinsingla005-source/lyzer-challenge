import { combine, everyLocation, fail, locationKey, missing, pass, type Rule } from "./outcomes";
import { sumOfValues, valueOfLocation, within } from "./values";

export const R01: Rule<"R01"> = (facts, { max }) => within(sumOfValues(facts), max, "values.total");

export const R02: Rule<"R02"> = (facts, { max }) =>
  everyLocation(facts, (number) => within(valueOfLocation(facts, number), max, locationKey(number, "buildingValue")));

export const R03: Rule<"R03"> = (facts, { max }) => {
  if (!facts.text("history.date")) return missing("history.date");
  return combine(
    facts.claims("history").map(({ number, amount, status }) => {
      const key = `history.claim.${number}`;
      if (status === "closed" || (amount !== undefined && amount <= max)) return pass;
      if (amount === undefined) return missing(`${key}.amount`);
      return status === undefined ? missing(`${key}.status`) : fail(`${key}.amount`);
    }),
  );
};
