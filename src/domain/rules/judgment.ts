import { addYears, yearOf } from "../dates";
import { everyLocation, fail, locationKey, missing, pass, type Rule } from "./outcomes";

export const J01: Rule<"J01"> = (facts, { maxAgeYears, updatedWithinYears }, { asOf }) =>
  everyLocation(facts, (number) => {
    const builtKey = locationKey(number, "yearBuilt");
    const built = facts.number(builtKey);
    if (built === undefined) return missing(builtKey);
    if (yearOf(asOf) - built <= maxAgeYears) return pass;
    const updatedKey = locationKey(number, "lastMajorUpdate");
    if (facts.isContested(updatedKey)) return missing(updatedKey);
    const updated = facts.number(updatedKey);
    return updated !== undefined && yearOf(asOf) - updated <= updatedWithinYears ? pass : fail(builtKey);
  });

export const J02: Rule<"J02"> = (facts, { years, fewerThan, totalUnder }, { asOf }) => {
  if (!facts.text("history.date")) return missing("history.date");
  const since = addYears(asOf, -years);
  const claims = facts.claims("history").filter(({ date }) => date === undefined || date >= since);
  const total = claims.reduce((sum, { amount }) => sum + (amount ?? 0), 0);
  const amounts = claims.map(({ number }) => `history.claim.${number}.amount`);
  if (claims.length >= fewerThan || total >= totalUnder) return fail(...amounts);
  const unknown = claims.filter(({ amount }) => amount === undefined);
  return unknown.length > 0 ? missing(...unknown.map(({ number }) => `history.claim.${number}.amount`)) : pass;
};

export const J03: Rule<"J03"> = (facts, { sprinklersAbove }) =>
  everyLocation(facts, (number) => {
    const valueKey = locationKey(number, "buildingValue");
    const value = facts.number(valueKey);
    if (value === undefined) return missing(valueKey);
    if (value <= sprinklersAbove) return pass;
    const sprinklersKey = locationKey(number, "sprinklers");
    const sprinklers = facts.yesNo(sprinklersKey);
    if (sprinklers === undefined) return missing(sprinklersKey);
    return sprinklers ? pass : fail(sprinklersKey);
  });

export const J04: Rule<"J04"> = (facts, { minPerSquareFoot }) =>
  everyLocation(facts, (number) => {
    const valueKey = locationKey(number, "buildingValue");
    const areaKey = locationKey(number, "floorArea");
    const value = facts.number(valueKey);
    const area = facts.number(areaKey);
    if (value === undefined) return missing(valueKey);
    if (area === undefined) return missing(areaKey);
    return value >= area * minPerSquareFoot ? pass : fail(valueKey);
  });
