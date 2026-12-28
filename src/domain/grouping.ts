import { ruleKind, type RuleId, type RuleKind } from "./guide";
import type { RuleResult } from "./rules";

export const groups = ["likely_decline", "needs_referral", "needs_judgment", "strong_fit"] as const;
export type Group = (typeof groups)[number];

export type Severity = "low" | "medium" | "high";

export type Grouping = {
  /** Null while the broker still has to answer something. */
  group: Group | null;
  /** The rules that a broker's answer would settle. */
  gaps: RuleId[];
  complianceHold: boolean;
};

/**
 * Sorts a file by its rule results. The first match wins, and a concern can only
 * move a file to a less favourable group.
 */
export function groupFile(
  results: readonly RuleResult[],
  concerns: readonly { severity: Severity }[],
): Grouping {
  const failed = (...wanted: RuleKind[]) =>
    results.some(({ ruleId, outcome }) => outcome === "fail" && wanted.includes(ruleKind(ruleId)));
  const gaps = results
    .filter(({ ruleId, outcome }) => {
      const asksBroker = ["completeness", "contradiction"].includes(ruleKind(ruleId));
      return outcome === "missing" || (outcome === "fail" && asksBroker);
    })
    .map(({ ruleId }) => ruleId);

  return { group: chooseGroup(), gaps, complianceHold: results.some((r) => r.ruleId === "K03" && r.outcome === "fail") };

  function chooseGroup(): Group | null {
    if (failed("appetite")) return "likely_decline";
    if (gaps.length > 0) return null;
    if (failed("referral")) return "needs_referral";
    if (failed("judgment", "clearance") || concerns.some(({ severity }) => severity === "high")) return "needs_judgment";
    return "strong_fit";
  }
}
