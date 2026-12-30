import { describe, expect, it } from "vitest";
import {
  activeMilliseconds,
  addWorkingDays,
  deadlineFor,
  federalHolidays,
  isUrgent,
  isWorkingDay,
  workingDaysUntil,
  workingMinutesBetween,
} from "@/domain/working-time";

const NEW_YORK = "America/New_York";

it("matches the published US federal holidays", () => {
  // Published by the Office of Personnel Management. Both years move some days off a weekend.
  expect(federalHolidays(2026)).toEqual([
    "2026-01-01", "2026-01-19", "2026-02-16", "2026-05-25", "2026-06-19", "2026-07-03",
    "2026-09-07", "2026-10-12", "2026-11-11", "2026-11-26", "2026-12-25",
  ]);
  expect(federalHolidays(2027)).toEqual([
    "2027-01-01", "2027-01-18", "2027-02-15", "2027-05-31", "2027-06-18", "2027-07-05",
    "2027-09-06", "2027-10-11", "2027-11-11", "2027-11-25", "2027-12-24",
  ]);
});

it("closes on 31 December when New Year's Day is a Saturday", () => {
  expect(isWorkingDay("2027-12-31")).toBe(false);
  expect(isWorkingDay("2026-12-31")).toBe(true);
});

describe("deadlines", () => {
  it("a deadline set on a Friday before a holiday skips the weekend and the holiday", () => {
    expect(deadlineFor(new Date("2027-01-15T15:00:00Z"), null, NEW_YORK)).toBe("2027-01-21");
  });

  it("uses the broker's date when there is one", () => {
    expect(deadlineFor(new Date("2027-01-15T15:00:00Z"), "2027-01-16", NEW_YORK)).toBe("2027-01-16");
  });

  it("counts from the date in the workspace's time zone, not the date in UTC", () => {
    const lateMonday = new Date("2027-01-12T02:00:00Z");
    expect(deadlineFor(lateMonday, null, NEW_YORK)).toBe("2027-01-14");
    expect(deadlineFor(lateMonday, null, "UTC")).toBe("2027-01-15");
  });

  it("counts from Monday when an email arrives at the weekend", () => {
    expect(addWorkingDays("2027-01-09", 3)).toBe("2027-01-13");
  });

  it("counts working days up to a date, and none once it has passed", () => {
    expect(workingDaysUntil("2027-01-15", "2027-01-19")).toBe(1);
    expect(workingDaysUntil("2027-01-19", "2027-01-15")).toBe(0);
  });
});

describe("urgent files", () => {
  const friday = new Date("2027-01-15T15:00:00Z");
  it.each([
    ["the deadline is one working day away, across a long weekend", "2027-01-19", null, true],
    ["the deadline is two working days away", "2027-01-20", null, false],
    ["the deadline has passed", "2027-01-11", null, true],
    ["cover starts in five working days", "2027-02-26", "2027-01-25", true],
    ["cover starts in six working days", "2027-02-26", "2027-01-26", false],
  ])("%s", (_, deadline, coverStart, urgent) => {
    expect(isUrgent({ deadline, coverStart }, friday, NEW_YORK)).toBe(urgent);
  });
});

describe("working hours", () => {
  it.each([
    ["the same morning", "2027-01-12T14:30:00Z", "2027-01-12T16:00:00Z", 90],
    ["overnight", "2027-01-12T21:00:00Z", "2027-01-13T15:00:00Z", 120],
    ["over a long weekend", "2027-01-15T21:30:00Z", "2027-01-19T14:15:00Z", 45],
    ["before opening", "2027-01-12T10:00:00Z", "2027-01-12T13:00:00Z", 0],
    ["across the clocks going forward", "2027-03-12T21:00:00Z", "2027-03-15T14:00:00Z", 120],
  ])("%s", (_, from, to, minutes) => {
    expect(workingMinutesBetween(new Date(from), new Date(to), NEW_YORK)).toBe(minutes);
  });
});

it("stops the decision clock after two idle minutes", () => {
  const at = (seconds: number) => new Date(Date.UTC(2027, 0, 12, 15, 0, seconds));
  expect(activeMilliseconds(at(0), at(30))).toBe(30_000);
  expect(activeMilliseconds(at(0), at(120))).toBe(120_000);
  expect(activeMilliseconds(at(0), at(121))).toBe(0);
  expect(activeMilliseconds(at(30), at(0))).toBe(0);
});
