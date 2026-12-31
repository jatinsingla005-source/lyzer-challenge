import { type IsoDate, isoDate } from "./dates";

const DAY = 86_400_000;
const MINUTE = 60_000;
const OPENS_AT = 9;
const CLOSES_AT = 17;
const RESPONSE_DAYS = 3;
const URGENT_DEADLINE_DAYS = 1;
const URGENT_COVER_DAYS = 5;

export const DEFAULT_TIME_ZONE = "America/New_York";

const utc = (date: IsoDate) => new Date(`${date}T00:00:00Z`);
const shift = (date: IsoDate, days: number): IsoDate => new Date(utc(date).getTime() + days * DAY).toISOString().slice(0, 10);
const weekday = (date: IsoDate) => utc(date).getUTCDay();

/** The nth Monday (or other weekday) of a month. A negative n counts from the end. */
function nthWeekday(year: number, month: number, day: number, n: number): IsoDate {
  const first = new Date(Date.UTC(year, n > 0 ? month - 1 : month, n > 0 ? 1 : 0)).toISOString().slice(0, 10);
  return n > 0
    ? shift(first, ((day - weekday(first) + 7) % 7) + (n - 1) * 7)
    : shift(first, -((weekday(first) - day + 7) % 7) + (n + 1) * 7);
}

/** A holiday on a Saturday is taken on Friday, and one on a Sunday is taken on Monday. */
function observed(date: IsoDate): IsoDate {
  const day = weekday(date);
  return day === 6 ? shift(date, -1) : day === 0 ? shift(date, 1) : date;
}

/** US federal holidays, on the days offices actually close. */
export function federalHolidays(year: number): IsoDate[] {
  const [MONDAY, THURSDAY] = [1, 4];
  return [
    observed(`${year}-01-01`),
    nthWeekday(year, 1, MONDAY, 3),
    nthWeekday(year, 2, MONDAY, 3),
    nthWeekday(year, 5, MONDAY, -1),
    observed(`${year}-06-19`),
    observed(`${year}-07-04`),
    nthWeekday(year, 9, MONDAY, 1),
    nthWeekday(year, 10, MONDAY, 2),
    observed(`${year}-11-11`),
    nthWeekday(year, 11, THURSDAY, 4),
    observed(`${year}-12-25`),
  ];
}

export function isWorkingDay(date: IsoDate): boolean {
  const day = weekday(date);
  if (day === 0 || day === 6) return false;
  const year = utc(date).getUTCFullYear();
  // New Year's Day on a Saturday closes offices on 31 December of the year before.
  return ![...federalHolidays(year), ...federalHolidays(year + 1)].includes(date);
}

export function addWorkingDays(date: IsoDate, days: number): IsoDate {
  let current = date;
  for (let left = days; left > 0; ) {
    current = shift(current, 1);
    if (isWorkingDay(current)) left -= 1;
  }
  return current;
}

/** Working days after the first date, up to and including the second. Zero when the second date has passed. */
export function workingDaysUntil(from: IsoDate, to: IsoDate): number {
  let count = 0;
  for (let date = shift(from, 1); date <= to; date = shift(date, 1)) if (isWorkingDay(date)) count += 1;
  return count;
}

/** The calendar date at this moment in the workspace's time zone. */
export const localDate = (moment: Date, timeZone: string): IsoDate =>
  isoDate.parse(new Intl.DateTimeFormat("en-CA", { timeZone, dateStyle: "short" }).format(moment));

/** The date the broker asked for. Without one, three working days after the email arrived. */
export const deadlineFor = (receivedAt: Date, answerBy: IsoDate | null | undefined, timeZone: string): IsoDate =>
  answerBy ?? addWorkingDays(localDate(receivedAt, timeZone), RESPONSE_DAYS);

export function isUrgent(
  { deadline, coverStart }: { deadline: IsoDate; coverStart?: IsoDate | null },
  now: Date,
  timeZone: string,
): boolean {
  const today = localDate(now, timeZone);
  return (
    workingDaysUntil(today, deadline) <= URGENT_DEADLINE_DAYS ||
    (coverStart != null && workingDaysUntil(today, coverStart) <= URGENT_COVER_DAYS)
  );
}

/** The moment a clock in this time zone shows the hour on that date. */
function momentAt(date: IsoDate, hour: number, timeZone: string): number {
  const wanted = utc(date).getTime() + hour * 60 * MINUTE;
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
  }).formatToParts(wanted);
  const part = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find((each) => each.type === type)!.value);
  const shown = Date.UTC(part("year"), part("month") - 1, part("day"), part("hour"), part("minute"));
  return wanted - (shown - wanted);
}

/** Minutes between two moments, counting only 9 to 5 on working days. */
export function workingMinutesBetween(from: Date, to: Date, timeZone: string): number {
  const last = localDate(to, timeZone);
  let total = 0;
  for (let date = localDate(from, timeZone); date <= last; date = shift(date, 1)) {
    if (!isWorkingDay(date)) continue;
    const start = Math.max(from.getTime(), momentAt(date, OPENS_AT, timeZone));
    const end = Math.min(to.getTime(), momentAt(date, CLOSES_AT, timeZone));
    total += Math.max(0, end - start);
  }
  return Math.round(total / MINUTE);
}

const IDLE_LIMIT = 2 * MINUTE;

/** Time to add when a person is still active on an open file. A gap of over two minutes counts as time away. */
export function activeMilliseconds(lastSeen: Date, now: Date): number {
  const gap = now.getTime() - lastSeen.getTime();
  return gap > 0 && gap <= IDLE_LIMIT ? gap : 0;
}

/** "Dec 29, 2026, 9:05 AM EST", so nobody has to guess whose clock it is. */
export const formatMoment = (iso: string, timeZone = DEFAULT_TIME_ZONE) =>
  new Date(iso).toLocaleString("en-US", { timeZone, month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short" });
