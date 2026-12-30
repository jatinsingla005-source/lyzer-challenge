import { z } from "zod";

/** A calendar date with no time, such as "2027-01-06". These sort correctly as text. */
export const isoDate = z.iso.date();
export type IsoDate = z.infer<typeof isoDate>;

const DAY = 86_400_000;
const toDate = (date: IsoDate) => new Date(`${date}T00:00:00Z`);
const toIso = (date: Date): IsoDate => date.toISOString().slice(0, 10);

export const yearOf = (date: IsoDate) => toDate(date).getUTCFullYear();

/** Whole days from the first date to the second. Negative if the second is earlier. */
export const daysBetween = (from: IsoDate, to: IsoDate) =>
  Math.round((toDate(to).getTime() - toDate(from).getTime()) / DAY);

/** The same day some years earlier. 29 February becomes 28 February when needed. */
export function yearsBefore(date: IsoDate, years: number): IsoDate {
  const start = toDate(date);
  const result = toDate(date);
  result.setUTCFullYear(start.getUTCFullYear() - years);
  if (result.getUTCMonth() !== start.getUTCMonth()) result.setUTCDate(0);
  return toIso(result);
}

/** "February 1, 2027". */
export const formatDate = (date: IsoDate) =>
  toDate(date).toLocaleDateString("en-US", { timeZone: "UTC", year: "numeric", month: "long", day: "numeric" });
