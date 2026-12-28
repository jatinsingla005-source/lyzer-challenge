import { describe, expect, it } from "vitest";
import type { RuleId } from "@/domain/guide";
import { groupFile } from "@/domain/grouping";
import { runRules, type Outcome } from "@/domain/rules";
import { fileWith, guide } from "./file";

function group(outcomes: Partial<Record<RuleId, Outcome>>, concerns: { severity: "low" | "medium" | "high" }[] = []) {
  const results = runRules(fileWith(), guide).map((result) => ({
    ...result,
    outcome: outcomes[result.ruleId] ?? result.outcome,
  }));
  return groupFile(results, concerns);
}

describe("grouping", () => {
  it("is a strong fit when everything passes", () => {
    expect(group({})).toEqual({ group: "strong_fit", gaps: [], complianceHold: false });
  });
  it("counts a settled contradiction as passed", () => {
    expect(group({ X01: "settled" }).group).toBe("strong_fit");
  });
  it.each([
    [{ A01: "fail", R01: "fail", J01: "fail" }, "likely_decline"],
    [{ R01: "fail", J01: "fail" }, "needs_referral"],
    [{ J01: "fail" }, "needs_judgment"],
    [{ K01: "fail" }, "needs_judgment"],
    [{ K02: "fail" }, "needs_judgment"],
  ] as const)("%o gives %s: the first match wins", (outcomes, expected) => {
    expect(group(outcomes).group).toBe(expected);
  });
  it("has no group while something is missing or contradictory", () => {
    expect(group({ C04: "missing", J01: "missing" })).toEqual({
      group: null,
      gaps: ["C04", "J01"],
      complianceHold: false,
    });
    expect(group({ X02: "fail", J02: "fail" })).toMatchObject({ group: null, gaps: ["X02"] });
  });
  it("doesn't wait for the rest when an appetite rule already fails", () => {
    expect(group({ A02: "fail", C04: "missing" })).toMatchObject({ group: "likely_decline", gaps: ["C04"] });
  });
  it("holds a possible sanctions match for compliance", () => {
    expect(group({ K03: "fail" }).complianceHold).toBe(true);
  });
  it("moves a strong fit to needs judgment for a high concern only", () => {
    expect(group({}, [{ severity: "high" }]).group).toBe("needs_judgment");
    expect(group({}, [{ severity: "medium" }]).group).toBe("strong_fit");
  });
  it("never lets a concern make a group more favourable", () => {
    expect(group({ A01: "fail" }, [{ severity: "high" }]).group).toBe("likely_decline");
    expect(group({ R01: "fail" }, [{ severity: "high" }]).group).toBe("needs_referral");
  });
});
