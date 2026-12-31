import { type IsoDate, yearOf, yearsBefore } from "./dates";
import { type FactBook, ORIGINAL } from "./facts";
import { sameAddress } from "./merging";
import { dateOf, historyClaims, locationKey, sumOf, valueKeys } from "./rules/shared";

/** A number worked out from facts, and the facts it came from. */
export interface Calculated {
  value: number;
  from: string[];
}

export interface PolicyYear {
  year: number;
  start: IsoDate;
  premium: number | null;
  /** The total of claims in this year. Null when it can't be known. */
  claims: number | null;
  running: boolean;
}

interface Policy extends PolicyYear {
  premiumKey: string;
  claimKeys: string[];
}

/** The most policies a submission could list. */
const MOST_POLICIES = 99;

function policiesIn(book: FactBook, asOf: IsoDate): Policy[] {
  const claims = historyClaims(book);
  // One claim without a date could belong to any year.
  const placed = claims?.every(({ date }) => date) ? claims : undefined;
  const listed = Array.from({ length: MOST_POLICIES }, (_, index) => `policies.${index + 1}`)
    .flatMap((policy) => {
      const start = dateOf(book, `${policy}.start`);
      return start ? [{ start, end: dateOf(book, `${policy}.end`), premiumKey: `${policy}.premium` }] : [];
    })
    .sort((a, b) => a.start.localeCompare(b.start));
  return listed.map(({ start, end: written, premiumKey }, index) => {
    const end = written ?? listed[index + 1]?.start ?? yearsBefore(start, -1);
    const inYear = placed?.filter(({ date }) => date! >= start && date! < end);
    const claimKeys = inYear?.map(({ keys }) => keys.amount) ?? [];
    return {
      year: yearOf(start),
      start,
      premium: book.number(premiumKey) ?? null,
      claims: !inYear ? null : inYear.length ? (sumOf(book, claimKeys).exact ?? null) : 0,
      running: start <= asOf && asOf < end,
      premiumKey,
      claimKeys,
    };
  });
}

/** Premium and claims for each past policy, oldest first. */
export const policyYears = (book: FactBook, asOf: IsoDate): PolicyYear[] =>
  policiesIn(book, asOf).map(({ year, start, premium, claims, running }) => ({ year, start, premium, claims, running }));

/** Claims in the listed policy years as a whole percentage of what was paid for them. Null unless every amount is known. */
export function claimsToPremium(book: FactBook, asOf: IsoDate): Calculated | null {
  const policies = policiesIn(book, asOf).toReversed();
  if (policies.some(({ premium, claims }) => premium === null || claims === null)) return null;
  const paid = policies.reduce((total, { premium }) => total + premium!, 0);
  if (paid === 0) return null;
  const claimed = policies.reduce((total, { claims }) => total + claims!, 0);
  return { value: Math.round((claimed / paid) * 100), from: [...policies.map(({ premiumKey }) => premiumKey), ...policies.flatMap(({ claimKeys }) => claimKeys)] };
}

/** The full value of the largest single place. Buildings at one address count together. Null unless every value is known. */
export function worstCaseLoss(book: FactBook): (Calculated & { locations: number[] }) | null {
  const places: { address: string | undefined; locations: number[] }[] = [];
  for (const location of book.locations) {
    const address = book.text(locationKey(location, "address"));
    const same = address && places.find((place) => place.address && sameAddress(place.address, address));
    if (same) same.locations.push(location);
    else places.push({ address, locations: [location] });
  }
  const totals = places.map(({ locations }) => {
    const from = locations.flatMap(valueKeys);
    return { value: sumOf(book, from).exact, from, locations };
  });
  if (!totals.length || totals.some(({ value }) => value === undefined)) return null;
  const largest = totals.reduce((most, each) => (each.value! > most.value! ? each : most));
  return { ...largest, value: largest.value! };
}

/** Whole years since the roof was replaced, or since the building went up when the roof is original. */
export function roofAge(book: FactBook, location: number, asOf: IsoDate): Calculated | null {
  const roof = locationKey(location, "roofYear");
  const built = locationKey(location, "yearBuilt");
  const original = book.text(roof) === ORIGINAL;
  const year = book.number(original ? built : roof);
  if (year === undefined || year > yearOf(asOf)) return null;
  return { value: yearOf(asOf) - year, from: original ? [roof, built] : [roof] };
}

/** What the building is insured for, for each square foot. */
export function valuePerSquareFoot(book: FactBook, location: number): Calculated | null {
  const from = [locationKey(location, "buildingValue"), locationKey(location, "floorArea")];
  const [value, area] = from.map((key) => book.number(key));
  return value !== undefined && area ? { value: Math.round(value / area), from } : null;
}
