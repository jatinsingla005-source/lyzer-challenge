import { sameBusinessName } from "../names";
import { claimCount, locationKey, sumOf, valueKeys } from "./shared";
import { combine, type Rule } from "./types";

export const X01: Rule = (facts) => {
  const total = "values.statedTotal";
  const keys = facts.locations.flatMap(valueKeys);
  const { exact } = sumOf(facts, keys);
  const settled = facts.value(total);
  const stated = settled === undefined ? facts.observed(total) : [settled];
  return combine([
    {
      keys: [...keys, total],
      passes: exact === undefined || !stated.length ? undefined : stated.every((value) => value === exact),
    },
  ]);
};

/** An application that says nothing about claims can't contradict the history. */
export const X02: Rule = (facts) => {
  const count = claimCount(facts);
  const amounts = Array.from({ length: count ?? 0 }, (_, index) => `history.claims.${index + 1}.amount`);
  const historyTotal = count === 0 ? 0 : sumOf(facts, amounts).exact;
  const compare = (key: string, sources: string[], expected: number | undefined) => {
    if (!facts.observed(key).length && facts.value(key) === undefined) return [];
    const stated = facts.number(key);
    return [{ keys: [key, ...sources], passes: stated === undefined || expected === undefined ? undefined : stated === expected }];
  };
  const parts = [
    ...compare("application.claims.count", ["history.claims.count"], count),
    ...compare("application.claims.total", ["history.claims.count", ...amounts], historyTotal),
  ];
  return parts.length ? combine(parts) : { outcome: "pass", factsUsed: [], problems: [] };
};

export const X03: Rule = (facts) => {
  const key = "insured.name";
  const names = facts.settled(key) ? [] : facts.observed(key).map(String);
  const known = names.length > 0 || facts.value(key) !== undefined;
  const same = names.every((name) => names.every((other) => sameBusinessName(name, other)));
  return combine([{ keys: [key], passes: known ? same : undefined }]);
};

/** The name and the total have their own rules, X03 and X01. */
export const X04: Rule = (facts, { guide }) => {
  const { C01, C02, C03, C04 } = guide.rules;
  const keys = [
    ...[C01, C02, C03].flatMap(({ values }) => values.needed).filter((key) => key !== "insured.name"),
    ...facts.locations.flatMap((location) => C04.values.neededPerLocation.map((field) => locationKey(location, field))),
  ];
  const known = keys.filter((key) => facts.observed(key).length);
  return combine(
    known.map((key) => ({ keys: [key], passes: !facts.disputed(key) })),
    keys,
  );
};
