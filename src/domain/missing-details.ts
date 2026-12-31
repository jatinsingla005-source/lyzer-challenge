import { z } from "zod";
import { isoDate, yearOf } from "./dates";
import { type Fact, type FactBook, isFactKey, openFacts } from "./facts";
import { locationName } from "./gaps";
import { listed, placeName } from "./query";

const words = z.string().min(1);

/** The smaller details a complete report has. A report without one is still made, and says what's missing. */
export const reportDetailsSchema = z.strictObject({
  version: z.int().positive(),
  business: z.array(z.strictObject({ key: z.string().refine(isFactKey, "Not a fact we know."), text: words, ask: words })),
  /** How many years of past premiums to ask for. */
  policyYears: z.int().positive(),
  perLocation: z.array(z.strictObject({ field: z.string().refine((field) => isFactKey(`locations.1.${field}`), "Not a fact we know."), text: words, ask: words })),
});
export type ReportDetails = z.infer<typeof reportDetailsSchema>;

export interface MissingDetail {
  /** The fact it's about, or the first of several. */
  key: string;
  /** For the page. */
  text: string;
  /** For the email to the broker. */
  ask: string;
}

/** Up to this many locations are named one by one. */
const MOST_NAMED = 3;

/** A business that started two years ago can't have five years of premiums. */
function yearsToExpect(book: FactBook, most: number): number {
  const newest = book.text("policies.1.start");
  const started = book.number("insured.startedYear");
  if (!newest || !isoDate.safeParse(newest).success || started === undefined) return most;
  return Math.min(most, Math.max(1, yearOf(newest) - started + 1));
}

export function missingDetails(facts: readonly Fact[], { business, policyYears, perLocation }: ReportDetails): MissingDetail[] {
  const book = openFacts(facts);
  const missing = (key: string) => book.observed(key).length === 0 && book.value(key) === undefined;

  const premiums = Array.from({ length: yearsToExpect(book, policyYears) }, (_, index) => `policies.${index + 1}.premium`);
  const gaps = premiums.filter(missing);
  const years = `the last ${premiums.length} years`;
  const locations = perLocation.flatMap(({ field, text, ask }): MissingDetail[] => {
    const without = book.locations.filter((location) => missing(`locations.${location}.${field}`));
    if (!without.length) return [];
    const all = without.length === book.locations.length && without.length > MOST_NAMED ? `all ${without.length} locations` : undefined;
    const named = (name: (book: FactBook, location: number) => string) => all ?? listed(without.map((location) => name(book, location)));
    return [{ key: `locations.${without[0]}.${field}`, text: `${text} for ${named(locationName)}`, ask: `${ask}, for ${named(placeName)}.` }];
  });
  return [
    ...business.filter(({ key }) => missing(key)).map(({ key, text, ask }) => ({ key, text, ask: `${ask}.` })),
    ...(gaps.length
      ? [{
          key: gaps[0]!,
          text: gaps.length === premiums.length ? `Premiums for ${years}` : `Premiums for ${gaps.length} of ${years}`,
          ask: `The premium for each of the last ${premiums.length} policy years.`,
        }]
      : []),
    ...locations,
  ];
}
