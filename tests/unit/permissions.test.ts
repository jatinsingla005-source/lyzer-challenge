import { describe, expect, it } from "vitest";
import { AGENTS, leastBusy, type Person } from "@/domain/people";
import { ACTIONS, can, quoteNotice, type FileAccess } from "@/domain/permissions";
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

describe("quoting", () => {
  const daniel = { ...person("daniel", "underwriter"), authorityLimit: 25_000_000 };
  const sent = { ...file, status: "with_underwriter", sent: true, totalValue: 10_000_000, failedRules: [] } as const;

  it.each([
    ["within the limit", {}, null],
    ["above the limit", { totalValue: 62_000_000, failedRules: ["R01"] }, "The total insured value of $62m is above your usual limit of $25m. You can still quote it."],
    ["without a total", { totalValue: null }, "The total insured value isn't known. You can still quote it."],
    ["when a referral rule failed", { failedRules: ["R02"] }, "The guide suggests referring this. You can still quote it."],
    ["outside the appetite guide", { failedRules: ["A01"] }, "This is outside the appetite guide. You can still quote it."],
  ] satisfies [string, Partial<FileAccess>, string | null][])("is open to the underwriter %s", (_, access, notice) => {
    expect(can(daniel, "quote", { ...sent, ...access })).toEqual({ allowed: true });
    expect(quoteNotice(daniel, { ...sent, ...access })).toBe(notice);
  });

  it("waits for compliance, and for a senior underwriter once the file is referred", () => {
    expect(can(daniel, "quote", { ...sent, status: "compliance_hold" }).allowed).toBe(false);
    expect(can(daniel, "quote", { ...sent, status: "with_senior", referredBy: "daniel" }).allowed).toBe(false);
  });

  it("says nothing extra to a senior underwriter", () => {
    expect(quoteNotice(person("ellen", "senior_underwriter"), { ...sent, failedRules: ["A01"] })).toBeNull();
  });
});
