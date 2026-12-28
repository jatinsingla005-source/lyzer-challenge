import { z } from "zod";

const dayInMs = 86_400_000;

/** A calendar date with no time or zone, such as "2027-03-01". */
export const isoDate = z.iso.date();

const toUtc = (date: string) => new Date(`${date}T00:00:00Z`);
const fromUtc = (date: Date) => date.toISOString().slice(0, 10);

export const yearOf = (date: string) => toUtc(date).getUTCFullYear();

export const daysBetween = (from: string, to: string) =>
  Math.round((toUtc(to).getTime() - toUtc(from).getTime()) / dayInMs);

export const addDays = (date: string, days: number) => fromUtc(new Date(toUtc(date).getTime() + days * dayInMs));

/** 29 February moves to 28 February when the target year has none. */
export function addYears(date: string, years: number): string {
  const moved = toUtc(date);
  const month = moved.getUTCMonth();
  moved.setUTCFullYear(moved.getUTCFullYear() + years);
  if (moved.getUTCMonth() !== month) moved.setUTCDate(0);
  return fromUtc(moved);
}
