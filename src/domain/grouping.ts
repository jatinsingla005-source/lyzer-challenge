import { categoryOf } from "./guide";
import type { RuleResult } from "./rules";

/** From least to most favourable. The first match wins. */
export const GROUPS = ["likely_decline", "needs_referral", "needs_judgment", "strong_fit"] as const;
export type Group = (typeof GROUPS)[number];

export type NextStep = "compliance_hold" | "ask_broker" | "ready";

export interface Assessment {
  group: Group;
  next: NextStep;
  /** What to ask the broker about. */
  questions: RuleResult[];
}

/**
 * Code decides the group. The Analyst can only make it less favourable, by raising a
 * high-severity concern on a strong fit. A sanctions match that compliance has cleared
 * stays visible as a failed check, but no longer holds the file.
 */
export function assess(results: readonly RuleResult[], { highConcern = false, matchCleared = false } = {}): Assessment {
  const failed = new Set(results.filter(({ outcome }) => outcome === "fail").map(({ ruleId }) => categoryOf(ruleId)));
  const group: Group = failed.has("appetite")
    ? "likely_decline"
    : failed.has("referral")
      ? "needs_referral"
      : failed.has("judgment") || failed.has("clearance") || highConcern
        ? "needs_judgment"
        : "strong_fit";

  const questions = results.filter(({ ruleId, outcome }) => {
    const category = categoryOf(ruleId);
    return outcome !== "pass" && (category === "completeness" || category === "contradiction");
  });
  const sanctioned = !matchCleared && results.some(({ ruleId, outcome }) => ruleId === "K03" && outcome === "fail");
  const undecided = questions.length > 0 || results.some(({ outcome }) => outcome === "missing");
  const next = sanctioned ? "compliance_hold" : undecided && group !== "likely_decline" ? "ask_broker" : "ready";
  return { group, next, questions };
}
