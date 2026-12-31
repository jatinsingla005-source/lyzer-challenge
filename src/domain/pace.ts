import type { IsoDate } from "./dates";

const HOUR = 3_600_000;
const DAY_HOURS = 24;
const some = (count: number, thing: string) => `${count} ${thing}${count === 1 ? "" : "s"}`;

/** Days on the calendar, so something from last night came "1 day ago" this morning. */
export const daysBetween = (from: IsoDate, to: IsoDate): number => Math.max(0, Math.round((Date.parse(to) - Date.parse(from)) / (DAY_HOURS * HOUR)));

export const ago = (days: number): string => (days === 0 ? "Today" : `${some(days, "day")} ago`);

const inWords = (milliseconds: number): string => {
  const hours = Math.floor(milliseconds / HOUR);
  if (hours < 1) return "Under an hour";
  return hours < DAY_HOURS ? some(hours, "hour") : some(Math.floor(hours / DAY_HOURS), "day");
};

/** Around the clock, because that is how long a broker waited. */
const between = (from: string, to: string) => Date.parse(to) - Date.parse(from);
export const timeTaken = (from: string, to: string): string => inWords(between(from, to));

export interface UsualReply {
  text: string;
  replies: number;
  withinADay: number;
}

/** The middle time from receiving a case to telling the broker the decision. Null until somebody has been told. */
export function usualReply(files: readonly { receivedAt: string; repliedAt: string | null }[]): UsualReply | null {
  const times = files.flatMap(({ receivedAt, repliedAt }) => (repliedAt ? [between(receivedAt, repliedAt)] : [])).sort((a, b) => a - b);
  if (!times.length) return null;
  const middle = times.length / 2;
  return {
    text: inWords((times[Math.ceil(middle) - 1]! + times[Math.floor(middle)]!) / 2),
    replies: times.length,
    withinADay: times.filter((time) => time <= DAY_HOURS * HOUR).length,
  };
}
