import { type IsoDate, isoDate } from "../dates";
import type { FactBook } from "../facts";

const VALUE_FIELDS = ["buildingValue", "contentsValue"] as const;

export const locationKey = (location: number, field: string) => `locations.${location}.${field}`;
export const valueKeys = (location: number) => VALUE_FIELDS.map((field) => locationKey(location, field));

export function dateOf(facts: FactBook, key: string): IsoDate | undefined {
  const text = facts.text(key);
  return text && isoDate.safeParse(text).success ? text : undefined;
}

/** `atLeast` adds up only what's known. `exact` is undefined until every value is known. */
export function sumOf(facts: FactBook, keys: string[]) {
  const known = keys.map((key) => facts.number(key));
  const atLeast = known.reduce<number>((total, value) => total + (value ?? 0), 0);
  return { atLeast, exact: keys.length && known.every((value) => value !== undefined) ? atLeast : undefined };
}

/** Over the limit is known as soon as part of the sum passes it. Under needs every value. */
export function withinLimit(facts: FactBook, keys: string[], limit: number): boolean | undefined {
  const { atLeast, exact } = sumOf(facts, keys);
  if (atLeast > limit) return false;
  return exact === undefined ? undefined : true;
}

/** A document can say anything, so an impossible count is treated as unreadable instead of being looped over. */
const MOST_CLAIMS = 1000;

export function claimCount(facts: FactBook): number | undefined {
  const count = facts.number("history.claims.count");
  return count !== undefined && Number.isInteger(count) && count >= 0 && count <= MOST_CLAIMS ? count : undefined;
}

export interface HistoryClaim {
  keys: { date: string; amount: string; status: string };
  date: IsoDate | undefined;
  amount: number | undefined;
  status: string | undefined;
}

/** Undefined when the claims history itself is missing. No claims gives an empty list. */
export function historyClaims(facts: FactBook): HistoryClaim[] | undefined {
  const count = claimCount(facts);
  if (count === undefined) return undefined;
  return Array.from({ length: count }, (_, index) => {
    const key = (field: string) => `history.claims.${index + 1}.${field}`;
    const keys = { date: key("date"), amount: key("amount"), status: key("status") };
    return {
      keys,
      date: dateOf(facts, keys.date),
      amount: facts.number(keys.amount),
      status: facts.text(keys.status),
    };
  });
}
