import { describe, expect, it } from "vitest";
import { AGENTS, leastBusy, type Person } from "@/domain/people";
import { ACTIONS, can, type FileAccess } from "@/domain/permissions";
import { STATUSES } from "@/domain/statuses";

const file: FileAccess = {
  workspaceId: "w",
  status: "with_underwriter",
  sent: true,
  referredBy: null,
  assigned: { assistant: "maya", underwriter: "daniel", senior: null },
  decidedBy: null,
  replySent: false,
  totalValue: 1_000_000,
  failedRules: [],
  closedByCompliance: false,
  updating: false,
};
const person = (id: string, role: Person["role"]): Person => ({ kind: "person", id, workspaceId: "w", name: id, role, authorityLimit: null });

describe("the agent column of the permission table", () => {
  it.each(ACTIONS)("%s", (action) => {
    for (const name of AGENTS) {
      for (const status of STATUSES) {
        const { allowed } = can({ kind: "agent", workspaceId: "w", name }, action, { ...file, status });
        expect(allowed, `${name}, ${status}`).toBe(action === "send_email" && status !== "compliance_hold" ? "hold" : false);
      }
    }
  });
});

describe("who sends the reply to the broker", () => {
  const sends = (who: Person, access: Partial<FileAccess>) =>
    can(who, "send_decision_email", { ...file, status: "decided", ...access }).allowed;

  it("is the person who takes over when the decider has left", () => {
    expect(sends(person("sam", "underwriter"), { decidedBy: "daniel", assigned: { ...file.assigned, underwriter: "sam" } })).toBe(true);
    const handedOver = { decidedBy: "ellen", referredBy: "daniel", assigned: { ...file.assigned, senior: "priya" } };
    expect(sends(person("priya", "senior_underwriter"), handedOver)).toBe(true);
    expect(sends(person("daniel", "underwriter"), handedOver)).toBe(false);
  });
});

it("gives a file to the person with the fewest, and to the first of two with the same number", () => {
  const [ann, ben, cat] = [{ openFiles: 3 }, { openFiles: 1 }, { openFiles: 1 }];
  expect(leastBusy([ann, ben, cat])).toBe(ben);
  expect(leastBusy([])).toBeUndefined();
});
