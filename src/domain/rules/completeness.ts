import { addYears, daysBetween } from "../dates";
import { locationFields, type FactReader } from "../facts";
import { combine, everyLocation, fail, locationKey, missing, pass, type Rule, type Verdict } from "./outcomes";

export const requiredLocationFields = Object.keys(locationFields).filter((field) => field !== "lastMajorUpdate");

/** Two values isn't missing: the contradiction rules ask about that. */
const given = (facts: FactReader, key: string): Verdict => (facts.every(key).length > 0 ? pass : missing(key));

export const C01: Rule<"C01"> = (facts) => combine([given(facts, "insured.name"), given(facts, "insured.business")]);

export const C02: Rule<"C02"> = (facts, _settings, { asOf }) => {
  const dates = facts.every("cover.startDate").map(String);
  if (dates.length === 0) return missing("cover.startDate");
  return dates.every((date) => date >= asOf) ? pass : fail("cover.startDate");
};

export const C03: Rule<"C03"> = (facts) => given(facts, "sales.annual");

export const C04: Rule<"C04"> = (facts) =>
  everyLocation(facts, (number) =>
    combine(requiredLocationFields.map((field) => given(facts, locationKey(number, field)))),
  );

export const C05: Rule<"C05"> = (facts, { years, maxAgeDays }, { asOf }) => {
  const date = facts.text("history.date");
  const from = facts.text("history.from");
  if (!date) return missing("history.date");
  if (daysBetween(date, asOf) > maxAgeDays) return fail("history.date");
  if (!from) return missing("history.from");
  return from <= addYears(date, -years) ? pass : fail("history.from");
};
