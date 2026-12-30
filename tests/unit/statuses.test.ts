import { expect, it } from "vitest";
import { FINISHED, MOVE_NAMES, nextStatus, STATUSES, type Status } from "@/domain/statuses";

/** Copied by hand from the diagram in section 6 of the plan. */
const DIAGRAM: Record<Status, Status[]> = {
  received: ["preparing"],
  preparing: ["needs_information", "ready_to_send", "compliance_hold", "failed", "closed"],
  needs_information: ["waiting_for_broker", "preparing", "closed"],
  waiting_for_broker: ["preparing", "closed"],
  ready_to_send: ["with_underwriter", "preparing", "closed"],
  with_underwriter: ["decided", "with_senior", "needs_information", "preparing", "closed"],
  with_senior: ["decided", "needs_information", "preparing", "closed"],
  compliance_hold: ["ready_to_send", "closed"],
  failed: ["preparing", "needs_information", "closed"],
  decided: ["with_underwriter", "with_senior"],
  closed: ["preparing"],
};

const reachable = (from: Status) => new Set(MOVE_NAMES.map((move) => nextStatus(from, move)).filter((to) => to !== undefined));

it.each(STATUSES)("a file that is %s can move only where the plan says", (from) => {
  expect([...reachable(from)].sort()).toEqual([...DIAGRAM[from]].sort());
});

it("no status is a dead end except decided and closed", () => {
  const canFinish = (from: Status, seen = new Set<Status>()): boolean =>
    FINISHED.includes(from) || (!seen.has(from) && [...reachable(from)].some((to) => canFinish(to, new Set([...seen, from]))));
  expect(STATUSES.filter((status) => !canFinish(status))).toEqual([]);
});
