import type { FactReader } from "../facts";
import { fail, locationKey, missing, pass, type Verdict } from "./outcomes";

type Sum = { total: number; unknown: string[] };

export function valueOfLocation(facts: FactReader, number: number): Sum {
  const sum: Sum = { total: 0, unknown: [] };
  for (const field of ["buildingValue", "contentsValue"]) {
    const key = locationKey(number, field);
    const value = facts.number(key);
    if (value === undefined) sum.unknown.push(key);
    else sum.total += value;
  }
  return sum;
}

/** Totals are always added up here, never taken from a document. */
export function sumOfValues(facts: FactReader): Sum {
  const locations = facts.locations().map((number) => valueOfLocation(facts, number));
  if (locations.length === 0) return { total: 0, unknown: ["location.1.buildingValue"] };
  return {
    total: locations.reduce((sum, { total }) => sum + total, 0),
    unknown: locations.flatMap(({ unknown }) => unknown),
  };
}

/** Already over the limit is a failure, even while other values are missing. */
export function within({ total, unknown }: Sum, max: number, problem: string): Verdict {
  if (total > max) return fail(problem);
  return unknown.length > 0 ? missing(...unknown) : pass;
}
