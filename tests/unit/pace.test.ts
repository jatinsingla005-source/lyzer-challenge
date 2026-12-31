import { describe, expect, it } from "vitest";
import { ago, daysBetween, timeTaken, usualReply } from "@/domain/pace";

const received = "2026-12-28T10:00:00Z";
const after = (hours: number) => new Date(Date.parse(received) + hours * 3_600_000).toISOString();

it("counts days on the calendar", () => {
  expect(daysBetween("2026-12-31", "2026-12-31")).toBe(0);
  expect(daysBetween("2026-12-31", "2027-01-02")).toBe(2);
  // A clock that runs behind never makes a case arrive tomorrow.
  expect(daysBetween("2027-01-01", "2026-12-31")).toBe(0);
});

it.each([
  [0, "Today"],
  [1, "1 day ago"],
  [4, "4 days ago"],
])("says that a case from %i days back came %s", (days, text) => expect(ago(days)).toBe(text));

it.each([
  [0.4, "Under an hour"],
  [1, "1 hour"],
  [23.9, "23 hours"],
  [24, "1 day"],
  [71, "2 days"],
])("says that %d hours is %s", (hours, text) => expect(timeTaken(received, after(hours))).toBe(text));

describe("the usual time to reply", () => {
  const replied = (hours: number | null) => ({ receivedAt: received, repliedAt: hours === null ? null : after(hours) });

  it("is the middle one, so a single slow case doesn't hide how fast we are", () => {
    expect(usualReply([replied(2), replied(300), replied(5), replied(null)])).toEqual({ text: "5 hours", replies: 3, withinADay: 2 });
    expect(usualReply([replied(2), replied(4)])).toMatchObject({ text: "3 hours" });
  });

  it("isn't known before the first reply", () => expect(usualReply([replied(null)])).toBeNull());
});
