import { describe, expect, it } from "vitest";
import { explainRule, guideSchema, ruleIds } from "@/domain/guide";
import { guide } from "./file";

describe("appetite guide", () => {
  it("explains every rule using its own numbers", () => {
    for (const id of ruleIds) expect(explainRule(guide, id), id).not.toMatch(/[{}]|undefined/);
    expect(explainRule(guide, "R01")).toBe("Total insured value is $25,000,000 or less.");
    const changed = structuredClone(guide);
    changed.rules.R01.settings.max = 20_000_000;
    expect(explainRule(changed, "R01")).toContain("$20,000,000");
  });
  it("refuses a guide with a rule missing or a senseless limit", () => {
    const broken: Record<string, unknown> = structuredClone(guide.rules);
    delete broken.K03;
    expect(guideSchema.safeParse({ ...guide, rules: broken }).success).toBe(false);
    const negative = structuredClone(guide);
    negative.rules.R01.settings.max = -1;
    expect(guideSchema.safeParse(negative).success).toBe(false);
  });
});
